'use strict';

// ═══════════════════════════════════════════════════════════════
//  Profile-Scoped Durable Active Chat Selection
//  (userData/chat-selection.json)
//
//  Replaces port-dependent localStorage as the source of truth
//  for which desktop chat was last confirmed active.
//  Stores ONLY metadata: version, activeChatId, revision,
//  updatedAt, cleared — zero messages, titles, or secrets.
// ═══════════════════════════════════════════════════════════════

const fs = require('fs');
const path = require('path');
const { chatLatestTimestamp } = require('./chat-merge');

const SELECTION_VERSION = 1;
const MOBILE_CHAT_ID = 'jasmine-mobile-bridge';
const RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

function defaultRecord(extra = {}) {
  return {
    version: SELECTION_VERSION,
    activeChatId: '',
    revision: 0,
    updatedAt: 0,
    cleared: false,
    exists: false,
    corrupt: false,
    ...extra,
  };
}

function sanitizeId(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 200 || /[\x00-\x1f]/.test(trimmed)) return '';
  return trimmed;
}

function writeAtomicSync(filePath, payload) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const text = `${JSON.stringify(payload, null, 2)}\n`;
  let fd;
  try {
    fd = fs.openSync(tmp, 'w');
    fs.writeSync(fd, text, 0, 'utf8');
    try { fs.fsyncSync(fd); } catch { /* best effort on filesystems without fsync */ }
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(tmp, filePath);
      return;
    } catch (err) {
      if (attempt >= 4 || !RETRY_CODES.has(err?.code)) {
        try { fs.unlinkSync(tmp); } catch { /* ignore */ }
        throw err;
      }
      // Brief synchronous backoff for Windows AV/indexer transient locks.
      const until = Date.now() + 25 * (attempt + 1);
      while (Date.now() < until) { /* spin */ }
    }
  }
}

function createChatSelectionStore({ userDataDir, filePath, logger = console } = {}) {
  const targetPath = filePath || (userDataDir ? path.join(userDataDir, 'chat-selection.json') : '');
  if (!targetPath) throw new Error('createChatSelectionStore: userDataDir or filePath is required');

  function load() {
    let raw;
    try {
      raw = fs.readFileSync(targetPath, 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') return defaultRecord();
      logger.warn('[ChatSelection] Could not read chat-selection.json:', err?.message || err);
      return defaultRecord();
    }
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('selection file is not a JSON object');
      }
      if (parsed.version !== undefined && parsed.version !== SELECTION_VERSION) {
        throw new Error(`unsupported selection version ${parsed.version}`);
      }
      const activeChatId = sanitizeId(parsed.activeChatId);
      const revision = Number.isSafeInteger(parsed.revision) && parsed.revision >= 0 ? parsed.revision : 0;
      const updatedAt = typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt) && parsed.updatedAt > 0
        ? parsed.updatedAt
        : 0;
      const cleared = Boolean(parsed.cleared);
      return {
        version: SELECTION_VERSION,
        activeChatId: cleared ? '' : activeChatId,
        revision,
        updatedAt,
        cleared,
        exists: true,
        corrupt: false,
      };
    } catch (err) {
      const aside = `${targetPath}.corrupt-${Date.now()}`;
      logger.warn(`[ChatSelection] chat-selection.json unreadable (${err.message}); keeping it as ${aside}.`);
      try { fs.renameSync(targetPath, aside); } catch { /* leave as is */ }
      return defaultRecord({ corrupt: true });
    }
  }

  function save({ activeChatId = '', revision, cleared = false, updatedAt = Date.now() } = {}) {
    const cleanId = cleared ? '' : sanitizeId(activeChatId);
    const prev = load();
    const nextRev = Number.isSafeInteger(revision) && revision >= 0
      ? Math.max(revision, prev.revision || 0)
      : (prev.revision || 0) + 1;
    const record = {
      version: SELECTION_VERSION,
      activeChatId: cleanId,
      revision: nextRev,
      updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now(),
      cleared: Boolean(cleared || !cleanId),
    };
    writeAtomicSync(targetPath, record);
    return { ...record, exists: true, corrupt: false };
  }

  function clear(revision) {
    return save({ activeChatId: '', revision, cleared: true });
  }

  return {
    filePath: targetPath,
    load,
    save,
    clear,
  };
}

/**
 * Resolve which chat Desktop should open on startup given:
 *  - durable `selection` from `chat-selection.json`
 *  - persisted `chats` array from `chats.json`
 *  - `archivedIds` Set/Array from `organization.json`
 *  - optional `legacyActiveId` from old localStorage (one-time migration only)
 */
function resolveStartupSelection({
  selection = null,
  chats = [],
  archivedIds = [],
  legacyActiveId = '',
  mobileChatId = MOBILE_CHAT_ID,
} = {}) {
  const archived = archivedIds instanceof Set ? archivedIds : new Set(archivedIds || []);
  const rows = Array.isArray(chats) ? chats.filter((c) => c && typeof c.id === 'string' && c.id.trim()) : [];
  const byId = new Map(rows.map((c) => [c.id, c]));

  const usable = rows
    .filter((c) => c.id !== mobileChatId && !archived.has(c.id))
    .sort((a, b) => chatLatestTimestamp(b) - chatLatestTimestamp(a));

  const fallbackId = usable[0]?.id || '';
  const isEligible = (id) => Boolean(id && id !== mobileChatId && byId.has(id) && !archived.has(id));

  if (selection && selection.exists) {
    if (!selection.cleared && selection.activeChatId) {
      if (isEligible(selection.activeChatId)) {
        return {
          activeChatId: selection.activeChatId,
          source: 'selection',
          reason: 'restored',
          migrated: false,
          needsPersist: false,
          draft: false,
        };
      }
      return {
        activeChatId: fallbackId,
        source: fallbackId ? 'fallback' : 'draft',
        reason: archived.has(selection.activeChatId) ? 'archived' : 'missing',
        migrated: false,
        needsPersist: true,
        draft: !fallbackId,
      };
    }
    // selection.cleared === true: never re-import old localStorage ID
    return {
      activeChatId: fallbackId,
      source: fallbackId ? 'fallback' : 'draft',
      reason: 'cleared',
      migrated: false,
      needsPersist: Boolean(fallbackId),
      draft: !fallbackId,
    };
  }

  // First launch without chat-selection.json: allow safe one-time migration from legacy localStorage
  const legacyClean = sanitizeId(legacyActiveId);
  if (isEligible(legacyClean)) {
    return {
      activeChatId: legacyClean,
      source: 'migrated',
      reason: 'legacy_migrated',
      migrated: true,
      needsPersist: true,
      draft: false,
    };
  }

  return {
    activeChatId: fallbackId,
    source: fallbackId ? 'fallback' : 'draft',
    reason: fallbackId ? 'most_recent' : 'empty',
    migrated: false,
    needsPersist: Boolean(fallbackId),
    draft: !fallbackId,
  };
}

module.exports = {
  SELECTION_VERSION,
  MOBILE_CHAT_ID,
  createChatSelectionStore,
  resolveStartupSelection,
};
