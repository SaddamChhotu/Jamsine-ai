'use strict';

// ═══════════════════════════════════════════════════════════════
//  Chat history file (userData/chats.json)
//
//  The renderer saves the whole chat list whenever it changes. That list grows
//  without bound (MBs after a few weeks), so the old handler — a synchronous,
//  pretty-printed `writeFileSync` straight over the file — froze the main
//  process on every save and, if the app died mid-write, left a truncated file
//  that the next launch read as "no chats" and then overwrote for good.
//
//  This store:
//    - writes asynchronously and atomically (temp file + rename), so a crash
//      leaves either the old file or the new one, never half of one;
//    - coalesces: while a write is running only the NEWEST snapshot waits, so
//      bursts never queue up multi-MB writes;
//    - accepts the snapshot already serialized by the renderer (a string is
//      far cheaper to send over IPC than the object graph) or as an array;
//    - can flush synchronously at quit;
//    - never throws away an unreadable file: it is moved aside first.
// ═══════════════════════════════════════════════════════════════

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { dedupeMessages } = require('./chat-merge');

function sha256Text(text) {
  return crypto.createHash('sha256').update(Buffer.isBuffer(text) ? text : Buffer.from(String(text), 'utf8')).digest('hex');
}

const RENAME_RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RENAME_RETRIES = 4;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** True when `text` looks like a serialized JSON array (cheap check, no parse). */
function looksLikeJsonArray(text) {
  if (typeof text !== 'string') return false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    // skip whitespace / BOM
    if (ch === 0x20 || ch === 0x0a || ch === 0x0d || ch === 0x09 || ch === 0xfeff) continue;
    return ch === 0x5b; // '['
  }
  return false;
}

/**
 * Parse chat file text into an array. Handles UTF-8 BOM, double-encoded JSON
 * strings, and PowerShell ConvertTo-Json's 1-element array unwrapping
 * (`{ id, messages: [...] }` -> `[chat]`). Returns null for invalid payloads.
 */
function parseChatsText(text) {
  const clean = typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '';
  let value = JSON.parse(clean);
  if (typeof value === 'string') value = JSON.parse(value.replace(/^\uFEFF/, ''));
  if (Array.isArray(value)) return value;
  if (
    value &&
    typeof value === 'object' &&
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    Array.isArray(value.messages)
  ) {
    return [value];
  }
  return null;
}

function createChatStore({ getFilePath, logger = console } = {}) {
  if (typeof getFilePath !== 'function') throw new Error('createChatStore: getFilePath is required');

  let pending = null;   // newest serialized snapshot not yet on disk
  let pendingGen = 0;   // its sequence number
  let nextGen = 0;
  // flushSync wrote everything up to this sequence number; an async write of
  // an older snapshot that finishes later must not replace it.
  let syncFlushedGen = 0;
  let writing = null;
  let committedGen = 0;
  let inFlight = null;   // promise of the drain loop, while it runs
  let lastKnownHash = null; // SHA-256 of last chats.json bytes loaded or written by this store
  let lastKnownStat = null; // { size, mtimeMs } fast-path check
  let diskRev = 0;

  function recordDiskText(rawText, filePath = getFilePath()) {
    try {
      lastKnownHash = sha256Text(rawText);
      const st = fs.statSync(filePath);
      lastKnownStat = { size: st.size, mtimeMs: st.mtimeMs };
    } catch {
      lastKnownStat = null;
    }
  }

  function hasExternalDiskChangeSync() {
    if (lastKnownHash === null) return false;
    const file = getFilePath();
    let st;
    try {
      st = fs.statSync(file);
    } catch {
      return false;
    }
    if (lastKnownStat && st.size === lastKnownStat.size && st.mtimeMs === lastKnownStat.mtimeMs) {
      return false;
    }
    try {
      const buf = fs.readFileSync(file);
      const curHash = sha256Text(buf);
      if (curHash === lastKnownHash) {
        lastKnownStat = { size: st.size, mtimeMs: st.mtimeMs };
        return false;
      }
      // Only treat valid JSON array writes as external updates (ignore transient partial writes).
      const parsed = parseChatsText(buf.toString('utf8'));
      return Array.isArray(parsed);
    } catch {
      return false;
    }
  }

  async function renameWithRetry(from, to, gen) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        if (gen <= syncFlushedGen) {
          try { await fs.promises.rm(from, { force: true }); } catch { /* best effort */ }
          return;
        }
        await fs.promises.rename(from, to);
        return;
      } catch (err) {
        // Windows: antivirus / the search indexer can hold the target for a moment.
        if (attempt >= RENAME_RETRIES || !RENAME_RETRY_CODES.has(err && err.code)) throw err;
        await sleep(40 * (attempt + 1));
      }
    }
  }

  async function writeAtomic(file, text, gen) {
    const tmp = `${file}.tmp`;
    await fs.promises.writeFile(tmp, text, 'utf8');
    if (gen <= syncFlushedGen || hasExternalDiskChangeSync()) {
      // A newer snapshot was written synchronously or chats.json changed externally on disk.
      try { await fs.promises.rm(tmp, { force: true }); } catch { /* best effort */ }
      return false;
    }
    await renameWithRetry(tmp, file, gen);
    recordDiskText(text, file);
    diskRev += 1;
    return true;
  }

  function drain() {
    if (writing) return writing;
    writing = (async () => {
      try {
        while (pending !== null) {
          const text = pending;
          const gen = pendingGen;
          pending = null;
          inFlight = { text, gen };
          try {
            const wrote = await writeAtomic(getFilePath(), text, gen);
            if (wrote) committedGen = Math.max(committedGen, gen);
          } catch (err) {
            logger.warn('[Chats] Could not save chats:', err && err.message);
          } finally {
            inFlight = null;
          }
        }
      } finally {
        writing = null;
      }
    })();
    return writing;
  }

  function sanitizeChatsForSave(list) {
    let changed = false;
    const out = list.map((row) => {
      if (!row || typeof row !== 'object' || !Array.isArray(row.messages)) return row;
      const deduped = dedupeMessages(row.messages);
      if (deduped.length !== row.messages.length || row._unsavedDraft) {
        changed = true;
        const clean = { ...row, messages: deduped };
        delete clean._unsavedDraft;
        return clean;
      }
      return row;
    });
    return { list: changed ? out : list, changed };
  }

  /**
   * Queue a snapshot for saving. `chats` is the array or its JSON text.
   * Resolves true once the newest snapshot is on disk (false if rejected).
   */
  function save(chats) {
    let text;
    if (typeof chats === 'string') {
      if (!looksLikeJsonArray(chats)) {
        logger.warn('[Chats] Refusing to save: payload is not a JSON list.');
        return Promise.resolve(false);
      }
      let parsed;
      try {
        parsed = parseChatsText(chats);
        if (!parsed) return Promise.resolve(false);
      } catch {
        return Promise.resolve(false);
      }
      const { list, changed } = sanitizeChatsForSave(parsed);
      text = changed ? JSON.stringify(list) : chats;
    } else if (Array.isArray(chats)) {
      try {
        const { list } = sanitizeChatsForSave(chats);
        text = JSON.stringify(list);
      } catch (err) {
        logger.warn('[Chats] Could not serialize chats:', err && err.message);
        return Promise.resolve(false);
      }
    } else {
      logger.warn('[Chats] Refusing to save: payload is not a list.');
      return Promise.resolve(false);
    }
    const gen = ++nextGen;
    pending = text;
    pendingGen = gen;
    return drain().then(() => committedGen >= gen, () => false);
  }

  /** Write whatever is still waiting, synchronously. For quit / session end. */
  function flushSync() {
    const job = pending !== null ? { text: pending, gen: pendingGen } : inFlight;
    if (!job || job.gen <= committedGen) return false;
    const file = getFilePath();
    if (hasExternalDiskChangeSync()) {
      logger.warn('[Chats] Skipping flushSync: chats.json was updated externally on disk.');
      syncFlushedGen = Math.max(syncFlushedGen, job.gen);
      pending = null;
      return false;
    }
    const tmp = file + '.quit.tmp';
    try {
      fs.writeFileSync(tmp, job.text, 'utf8');
      fs.renameSync(tmp, file);
      recordDiskText(job.text, file);
      diskRev += 1;
      syncFlushedGen = job.gen;
      committedGen = job.gen;
      if (pendingGen <= job.gen) pending = null;
      return true;
    } catch (err) {
      logger.warn('[Chats] Final save failed:', err && err.message);
      return false;
    }
  }

  /**
   * Read the saved chats. Returns an array, or null when there is no file.
   * An unreadable file is moved aside (never deleted) and an interrupted
   * write's temp file is tried before giving up.
   */
  async function load() {
    const file = getFilePath();
    let text;
    try {
      text = await fs.promises.readFile(file, 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') return null;
      throw err;
    }
    try {
      const chats = parseChatsText(text);
      if (chats) {
        recordDiskText(text, file);
        return chats;
      }
      throw new Error('chat file does not contain a list');
    } catch (err) {
      const aside = `${file}.corrupt-${Date.now()}`;
      logger.warn(`[Chats] chats.json unreadable (${err.message}); keeping it as ${aside}.`);
      try { await fs.promises.rename(file, aside); } catch { /* leave it where it is */ }
      for (const candidate of [`${file}.tmp`, `${file}.quit.tmp`]) {
        try {
          const recovered = parseChatsText(await fs.promises.readFile(candidate, 'utf8'));
          if (recovered) {
            logger.warn(`[Chats] Recovered ${recovered.length} chats from ${candidate}.`);
            return recovered;
          }
        } catch { /* not there or not valid */ }
      }
      return [];
    }
  }

  /**
   * Check whether chats.json changed externally on disk since the last load/save.
   * If changed, adopts the latest disk snapshot, cancels stale pending RAM writes,
   * and returns `{ changed: true, chats, diskRev }`.
   */
  async function syncFromDiskIfChanged() {
    if (!hasExternalDiskChangeSync()) {
      return { changed: false, chats: null, diskRev };
    }
    const file = getFilePath();
    try {
      const text = await fs.promises.readFile(file, 'utf8');
      const chats = parseChatsText(text);
      if (!Array.isArray(chats)) return { changed: false, chats: null, diskRev };
      pending = null;
      recordDiskText(text, file);
      diskRev += 1;
      return { changed: true, chats, diskRev };
    } catch {
      return { changed: false, chats: null, diskRev };
    }
  }

  /**
   * Watch chats.json's parent directory for external modifications (e.g. tools or
   * scripts merging chats on disk while Desktop is running). Ignores self-writes.
   */
  function watchExternalChanges(onExternalChange, { debounceMs = 250 } = {}) {
    if (typeof onExternalChange !== 'function') return () => {};
    const file = getFilePath();
    const dir = path.dirname(file);
    const base = path.basename(file).toLowerCase();
    let timer = null;
    let closed = false;
    let watcher = null;

    const triggerCheck = () => {
      if (closed) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        timer = null;
        if (closed) return;
        if (writing) {
          try { await writing; } catch { /* ignore */ }
          if (closed) return;
        }
        try {
          const res = await syncFromDiskIfChanged();
          if (res.changed && !closed) {
            await onExternalChange(res);
          }
        } catch (err) {
          logger.warn('[Chats] External watch sync failed:', err && err.message);
        }
      }, debounceMs);
      timer.unref?.();
    };

    try {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      watcher = fs.watch(dir, { persistent: false }, (_eventType, filename) => {
        if (closed) return;
        if (filename && String(filename).toLowerCase() !== base) return;
        triggerCheck();
      });
      watcher.on?.('error', () => { /* non-fatal on transient FS errors */ });
    } catch (err) {
      logger.warn('[Chats] Could not watch chats.json directory:', err && err.message);
    }

    return () => {
      closed = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      try { watcher?.close?.(); } catch { /* ignore */ }
      watcher = null;
    };
  }

  return {
    save,
    load,
    flushSync,
    recordDiskText,
    hasExternalDiskChangeSync,
    syncFromDiskIfChanged,
    watchExternalChanges,
    getDiskRevision: () => diskRev,
    /** Resolves when no write is running (tests / shutdown diagnostics). */
    idle: () => (writing ? writing.then(() => undefined) : Promise.resolve()),
  };
}

module.exports = { createChatStore, looksLikeJsonArray, parseChatsText };
