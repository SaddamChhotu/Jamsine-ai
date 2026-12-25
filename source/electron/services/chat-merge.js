'use strict';

// ═══════════════════════════════════════════════════════════════
//  Safe Chat Merge, Message Deduplication & Timestamp Normalization
//
//  Shared pure helpers used by chat-store.js, mobile-bridge.js,
//  chat-selection.js, and flow-main.js so Desktop autosaves,
//  explicit switches, renames, voice turns, and Mobile Bridge
//  writes never wipe newer messages or create duplicate IDs.
// ═══════════════════════════════════════════════════════════════

const MOBILE_MSG_ID_RE = /^m-.*-[ua]$/;

/**
 * Parse numeric or ISO-8601 timestamps into finite epoch milliseconds.
 * Returns 0 when missing or invalid (never NaN).
 */
function parseTimestamp(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    const asNum = Number(trimmed);
    if (Number.isFinite(asNum) && asNum > 0) return asNum;
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

function isMobileBridgeMessage(msg) {
  if (!msg || typeof msg !== 'object') return false;
  return msg.source === 'mobile-bridge' || (typeof msg.id === 'string' && MOBILE_MSG_ID_RE.test(msg.id));
}

function messageTextLength(msg) {
  if (!msg || typeof msg !== 'object') return 0;
  const text = typeof msg.content === 'string'
    ? msg.content
    : (typeof msg.text === 'string' ? msg.text : '');
  return text.trim().length;
}

/**
 * Choose the canonical merged message when two entries share the same ID.
 */
function pickBetterMessage(prevMsg, incMsg) {
  if (!prevMsg) return incMsg;
  if (!incMsg) return prevMsg;

  // Canonical mobile-bridge turns stored on disk are never downgraded by stale renderer copies.
  if (isMobileBridgeMessage(prevMsg) && !isMobileBridgeMessage(incMsg)) {
    return prevMsg;
  }
  if (isMobileBridgeMessage(prevMsg) && isMobileBridgeMessage(incMsg)) {
    return messageTextLength(incMsg) > messageTextLength(prevMsg)
      ? { ...prevMsg, ...incMsg }
      : prevMsg;
  }

  const prevStreaming = Boolean(prevMsg.isStreaming);
  const incStreaming = Boolean(incMsg.isStreaming);
  if (!prevStreaming && incStreaming) return prevMsg;
  if (prevStreaming && !incStreaming) {
    const ts = parseTimestamp(incMsg.timestamp) || parseTimestamp(prevMsg.timestamp);
    return ts ? { ...prevMsg, ...incMsg, timestamp: ts } : { ...prevMsg, ...incMsg };
  }

  const prevLen = messageTextLength(prevMsg);
  const incLen = messageTextLength(incMsg);
  if (prevLen > 0 && incLen === 0) return prevMsg;
  if (incLen > 0 && prevLen === 0) {
    const ts = parseTimestamp(incMsg.timestamp) || parseTimestamp(prevMsg.timestamp);
    return ts ? { ...prevMsg, ...incMsg, timestamp: ts } : { ...prevMsg, ...incMsg };
  }

  const prevTs = parseTimestamp(prevMsg.timestamp);
  const incTs = parseTimestamp(incMsg.timestamp);
  if (prevTs > incTs && prevLen >= incLen) {
    return prevMsg;
  }

  const merged = { ...prevMsg, ...incMsg };
  const bestTs = Math.max(prevTs, incTs);
  if (bestTs > 0) merged.timestamp = bestTs;
  return merged;
}

/**
 * Deduplicate messages inside a single chat by non-empty string `id`.
 * - Duplicate IDs collapse into one canonical message (preserving first position).
 * - Distinct IDs with identical text are both preserved.
 * - Messages without an `id` are preserved in order.
 */
function dedupeMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  const out = [];
  const indexById = new Map();
  for (const raw of messages) {
    if (!raw || typeof raw !== 'object') continue;
    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : '';
    if (!id) {
      out.push(raw);
      continue;
    }
    const existingIdx = indexById.get(id);
    if (existingIdx === undefined) {
      indexById.set(id, out.length);
      out.push(raw);
    } else {
      out[existingIdx] = pickBetterMessage(out[existingIdx], raw);
    }
  }
  // An explicit, completed desktop revision retires only the old turn's IDs.
  // Keep the markers on the replacement so a later stale autosave cannot revive it.
  const retired = new Set();
  for (const row of out) {
    if (row.role !== 'assistant' || row.isStreaming || row.isError || row.incomplete ||
        isMobileBridgeMessage(row) || !Array.isArray(row.replacesDesktopIds) ||
        !/^a-\d+-[a-z0-9]+$/.test(row.id) || !messageTextLength(row)) continue;
    for (const id of row.replacesDesktopIds) {
      if (typeof id === 'string' && id !== row.id && /^[ua]-\d+-[a-z0-9]+$/.test(id)) retired.add(id);
    }
  }
  return retired.size ? out.filter(m => !retired.has(m.id) || isMobileBridgeMessage(m) ||
    m.isHidden || Array.isArray(m.steps)) : out;
}

/**
 * Annotate messages with a monotonic sort key inferred from valid timestamps so
 * interleaved messages without timestamps keep their relative neighborhood.
 */
function annotateOrder(list, sourceRank) {
  let carryTs = 0;
  return list.map((msg, idx) => {
    const ts = parseTimestamp(msg?.timestamp);
    if (ts > 0) carryTs = ts;
    return {
      msg,
      ts: ts || carryTs,
      hasTs: ts > 0 || carryTs > 0,
      sourceRank,
      idx,
    };
  });
}

/**
 * Merge persisted messages (`prevMsgs`) with an incoming renderer snapshot (`incMsgs`).
 * - Always deduplicates both lists by message ID.
 * - Always preserves canonical `mobile-bridge` messages from `prevMsgs`.
 * - Unless `allowExplicitDeletes` is true, preserves finalized non-streaming desktop
 *   messages present in `prevMsgs` that are missing from a stale `incMsgs` snapshot.
 */
function mergeChatMessages(prevMsgs, incMsgs, { allowExplicitDeletes = false } = {}) {
  const prev = dedupeMessages(prevMsgs);
  const inc = dedupeMessages(incMsgs);
  if (prev.length === 0) return inc;
  if (inc.length === 0) {
    if (allowExplicitDeletes) {
      return prev.filter((m) => isMobileBridgeMessage(m));
    }
    return prev.filter((m) => isMobileBridgeMessage(m) || !m.isStreaming);
  }

  const prevById = new Map();
  for (const m of prev) {
    if (typeof m.id === 'string' && m.id.trim()) prevById.set(m.id, m);
  }

  const incIds = new Set();
  const mergedInc = inc.map((m) => {
    const id = typeof m.id === 'string' && m.id.trim() ? m.id : '';
    if (id) incIds.add(id);
    const prevMatch = id ? prevById.get(id) : null;
    return prevMatch ? pickBetterMessage(prevMatch, m) : m;
  });

  const extras = [];
  for (const m of prev) {
    const id = typeof m.id === 'string' && m.id.trim() ? m.id : '';
    if (!id) continue;
    if (incIds.has(id)) continue;
    if (isMobileBridgeMessage(m)) {
      extras.push(m);
    } else if (!allowExplicitDeletes && !m.isStreaming) {
      extras.push(m);
    }
  }

  if (extras.length === 0) {
    return mergedInc;
  }

  const tagged = [
    ...annotateOrder(mergedInc, 0),
    ...annotateOrder(extras, 1),
  ];
  tagged.sort((a, b) => {
    if (a.hasTs && b.hasTs && a.ts !== b.ts) return a.ts - b.ts;
    if (a.sourceRank !== b.sourceRank) return a.sourceRank - b.sourceRank;
    return a.idx - b.idx;
  });
  return dedupeMessages(tagged.map((item) => item.msg));
}

/**
 * Compute latest valid timestamp for a chat from its metadata and messages.
 * Never fabricates Date.now().
 */
function chatLatestTimestamp(chat) {
  if (!chat || typeof chat !== 'object') return 0;
  let best = Math.max(parseTimestamp(chat.updatedAt), parseTimestamp(chat.timestamp));
  if (Array.isArray(chat.messages) && chat.messages.length > 0) {
    // Check last few messages (and full scan only if needed)
    for (let i = chat.messages.length - 1; i >= 0; i -= 1) {
      const ts = parseTimestamp(chat.messages[i]?.timestamp);
      if (ts > best) best = ts;
    }
  }
  return best;
}

/**
 * Merge a single persisted chat row with an incoming renderer chat row.
 */
function mergeChatRow(prev, inc, opts = {}) {
  if (!prev) {
    const clean = { ...inc };
    delete clean._unsavedDraft;
    clean.messages = dedupeMessages(clean.messages);
    const ts = Math.max(parseTimestamp(clean.updatedAt), parseTimestamp(clean.timestamp));
    if (ts > 0) {
      if ('timestamp' in clean) clean.timestamp = parseTimestamp(clean.timestamp) || ts;
      if ('updatedAt' in clean) clean.updatedAt = parseTimestamp(clean.updatedAt) || ts;
    }
    return clean;
  }
  if (!inc) return prev;

  const messages = mergeChatMessages(prev.messages, inc.messages, opts);
  const merged = { ...prev, ...inc, messages };
  delete merged._unsavedDraft;

  // Preserve newer server-confirmed rename against stale renderer autosaves.
  const prevTitleTs = parseTimestamp(prev.titleUpdatedAt);
  const incTitleTs = parseTimestamp(inc.titleUpdatedAt);
  const prevTitle = typeof prev.title === 'string' ? prev.title.trim() : '';
  const incTitle = typeof inc.title === 'string' ? inc.title.trim() : '';
  if (prevTitle && prevTitleTs > incTitleTs) {
    merged.title = prev.title;
    merged.titleUpdatedAt = prevTitleTs;
  } else if (prevTitle && prevTitle !== 'New Chat' && (!incTitle || incTitle === 'New Chat')) {
    merged.title = prev.title;
  }

  // Keep timestamps monotonic without inventing Date.now() or injecting missing keys.
  const prevTs = Math.max(parseTimestamp(prev.updatedAt), parseTimestamp(prev.timestamp));
  const incTs = Math.max(parseTimestamp(inc.updatedAt), parseTimestamp(inc.timestamp));
  let msgTs = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const t = parseTimestamp(messages[i]?.timestamp);
    if (t > msgTs) {
      msgTs = t;
      break;
    }
  }
  const bestTs = Math.max(prevTs, incTs, msgTs);
  if (bestTs > 0) {
    if ('updatedAt' in prev || 'updatedAt' in inc) {
      merged.updatedAt = bestTs;
    }
    if ('timestamp' in prev || 'timestamp' in inc) {
      merged.timestamp = Math.max(parseTimestamp(prev.timestamp), parseTimestamp(inc.timestamp), bestTs);
    }
  }

  return merged;
}

/**
 * Normalize an entire chats array: drop invalid rows, collapse duplicate chat IDs,
 * and deduplicate message IDs within each chat.
 */
function normalizeChatsSnapshot(rows) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  const indexById = new Map();
  for (const row of rows) {
    if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id.trim()) continue;
    const existingIdx = indexById.get(row.id);
    if (existingIdx === undefined) {
      indexById.set(row.id, out.length);
      out.push(mergeChatRow(null, row));
    } else {
      out[existingIdx] = mergeChatRow(out[existingIdx], row);
    }
  }
  return out;
}

/**
 * Atomically merge one or more source chats into `targetId`, deduplicating
 * message IDs and preserving chronological order without dropping messages.
 * Never touches `jasmine-mobile-bridge`.
 */
function mergeMultipleChatsIntoTarget(chats, targetId, sourceIds, { archivedIds = null, mobileChatId = 'jasmine-mobile-bridge' } = {}) {
  const rows = Array.isArray(chats) ? chats.filter((c) => c && typeof c.id === 'string' && c.id.trim()) : [];
  if (!targetId || typeof targetId !== 'string' || targetId === mobileChatId) {
    throw new Error('Invalid target chat');
  }
  const target = rows.find((c) => c.id === targetId);
  if (!target) throw new Error('Target chat not found');

  const archived = archivedIds instanceof Set ? archivedIds : new Set(archivedIds || []);
  const wantAll = sourceIds === 'all';
  const sourceSet = wantAll
    ? null
    : new Set((Array.isArray(sourceIds) ? sourceIds : []).filter((id) => typeof id === 'string' && id && id !== targetId && id !== mobileChatId));

  const sources = rows.filter((c) => {
    if (c.id === targetId || c.id === mobileChatId) return false;
    if (wantAll) return !archived.has(c.id);
    return sourceSet.has(c.id);
  });

  if (sources.length === 0) {
    return {
      mergedChat: target,
      nextChats: rows,
      removedIds: [],
      mergedCount: 0,
      totalMessages: Array.isArray(target.messages) ? target.messages.length : 0,
    };
  }

  const removedIds = sources.map((c) => c.id);
  const removedSet = new Set(removedIds);

  // Combine target + source messages with stable chronological ordering
  const tagged = [];
  let rank = 0;
  for (const chat of [target, ...sources]) {
    const cleanMsgs = dedupeMessages(Array.isArray(chat.messages) ? chat.messages : []);
    tagged.push(...annotateOrder(cleanMsgs, rank));
    rank += 1;
  }
  tagged.sort((a, b) => {
    if (a.hasTs && b.hasTs && a.ts !== b.ts) return a.ts - b.ts;
    if (a.sourceRank !== b.sourceRank) return a.sourceRank - b.sourceRank;
    return a.idx - b.idx;
  });
  const mergedMessages = dedupeMessages(tagged.map((item) => item.msg));

  let bestTs = chatLatestTimestamp(target);
  for (const s of sources) {
    const ts = chatLatestTimestamp(s);
    if (ts > bestTs) bestTs = ts;
  }
  if (!bestTs) bestTs = Date.now();

  const mergedChat = {
    ...target,
    messages: mergedMessages,
    timestamp: bestTs,
    updatedAt: bestTs,
  };
  delete mergedChat._unsavedDraft;

  const nextChats = rows
    .filter((c) => !removedSet.has(c.id))
    .map((c) => (c.id === targetId ? mergedChat : c));

  return {
    mergedChat,
    nextChats,
    removedIds,
    mergedCount: sources.length,
    totalMessages: mergedMessages.length,
  };
}

module.exports = {
  parseTimestamp,
  isMobileBridgeMessage,
  dedupeMessages,
  mergeChatMessages,
  mergeChatRow,
  chatLatestTimestamp,
  normalizeChatsSnapshot,
  mergeMultipleChatsIntoTarget,
};
