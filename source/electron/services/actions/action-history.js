'use strict';

/**
 * #16 Action History
 *
 * Compact, local, sanitized record of actions and multi-step jobs:
 *   - Explicitly records WHICH steps completed, WHICH were already sent before a stop,
 *     and WHICH queued steps were stopped/cancelled before running.
 *   - Never falsely claims an already-sent action was reversed.
 *   - Strictly sanitizes all titles/notes through `memory/secrets.js` + path redaction
 *     so secrets, OTPs, keys, and personal host paths are never persisted.
 *   - FaceLock / Sign-out hides all entries cleanly (`authorized: false`).
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { redactSecrets } = require('../memory/secrets');

const HISTORY_FILENAME = 'action-history.json';
const MAX_ENTRIES = 150;
const MAX_STEPS_PER_ENTRY = 24;
const HOST_PATH_RE = /(?:[A-Za-z]:\\(?:Users|Documents and Settings)\\[^\\\s"'`<>|]+(?:\\[^\s"'`<>|]*)?|\/(?:Users|home)\/[^/\s"'`<>|]+(?:\/[^\s"'`<>|]*)?)/g;

const VALID_STATUSES = new Set([
  'queued',
  'running',
  'completed',
  'partially_completed',
  'stopped',
  'failed',
  'blocked',
]);

function sanitizeLine(raw, maxLen = 180) {
  if (raw === null || raw === undefined) return '';
  let text = String(raw).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  try { text = redactSecrets(text).text; } catch {}
  text = text.replace(HOST_PATH_RE, '[redacted local_path]');
  return text.length > maxLen ? `${text.slice(0, maxLen - 1).trimEnd()}…` : text;
}

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  try {
    fs.renameSync(tmp, filePath);
  } catch (err) {
    if (['EPERM', 'EBUSY', 'EACCES'].includes(err?.code)) {
      fs.copyFileSync(tmp, filePath);
      try { fs.unlinkSync(tmp); } catch {}
      return;
    }
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

class ActionHistory {
  constructor({
    userDataDir = '',
    isSignedIn = () => true,
    isLocked = () => false,
    clock = () => Date.now(),
    logger = null,
  } = {}) {
    this._filePath = userDataDir ? path.join(userDataDir, HISTORY_FILENAME) : '';
    this._isSignedIn = isSignedIn;
    this._isLocked = isLocked;
    this._clock = clock;
    this._logger = logger || null;
    this._listeners = new Set();
    this._entries = this._load();
  }

  _isAuthorized() {
    try { return Boolean(this._isSignedIn?.()) && !Boolean(this._isLocked?.()); }
    catch { return false; }
  }

  _load() {
    if (!this._filePath) return [];
    try {
      if (!fs.existsSync(this._filePath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this._filePath, 'utf8'));
      return Array.isArray(parsed?.entries) ? parsed.entries.slice(-MAX_ENTRIES) : [];
    } catch {
      return [];
    }
  }

  _persist() {
    if (!this._filePath) return;
    try {
      writeAtomic(this._filePath, JSON.stringify({
        version: 1,
        updatedAt: this._clock(),
        entries: this._entries.slice(-MAX_ENTRIES),
      }, null, 2));
    } catch (err) {
      this._logger?.warn?.('[ActionHistory] Persist failed:', err?.code || err?.message);
    }
  }

  _emit(event) {
    for (const fn of [...this._listeners]) {
      try { fn(event); } catch {}
    }
  }

  onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  listenerCount() {
    return this._listeners.size;
  }

  /**
   * Start tracking a new action or multi-step job.
   */
  begin({
    id = '',
    kind = 'action',
    title = '',
    device = 'desktop',
    projectId = '',
    stepsTotal = 1,
    alreadySent = false,
    stopEpoch = 0,
  } = {}) {
    const now = this._clock();
    const entry = {
      id: sanitizeLine(id, 48) || `act_${crypto.randomBytes(5).toString('hex')}`,
      kind: sanitizeLine(kind, 32) || 'action',
      title: sanitizeLine(title || kind, 140),
      device: ['desktop', 'mobile', 'voice'].includes(device) ? device : 'desktop',
      projectId: sanitizeLine(projectId, 64),
      status: 'running',
      alreadySent: Boolean(alreadySent),
      stepsTotal: Math.max(1, Number(stepsTotal) || 1),
      stepsCompleted: 0,
      stepsCancelled: 0,
      steps: [],
      stopEpoch: Number(stopEpoch) || 0,
      startedAt: now,
      endedAt: 0,
      summaryHi: '',
    };
    this._entries.push(entry);
    if (this._entries.length > MAX_ENTRIES) {
      this._entries.splice(0, this._entries.length - MAX_ENTRIES);
    }
    this._persist();
    this._emit({ type: 'begin', entry: { ...entry } });
    return entry.id;
  }

  /**
   * Append a single step outcome (`completed` | `already_sent` | `stopped` | `cancelled` | `failed`).
   */
  recordStep(actionId, { name = '', status = 'completed', alreadySent = false, detail = '' } = {}) {
    const entry = this._entries.find((e) => e.id === actionId);
    if (!entry) return false;
    const cleanStatus = ['completed', 'already_sent', 'stopped', 'cancelled', 'failed'].includes(status)
      ? status
      : 'completed';
    if (entry.steps.length < MAX_STEPS_PER_ENTRY) {
      entry.steps.push({
        name: sanitizeLine(name || `Step ${entry.steps.length + 1}`, 100),
        status: cleanStatus,
        alreadySent: Boolean(alreadySent || cleanStatus === 'already_sent'),
        detail: sanitizeLine(detail, 140),
        at: this._clock(),
      });
    }
    if (alreadySent || cleanStatus === 'already_sent') entry.alreadySent = true;
    if (cleanStatus === 'completed' || cleanStatus === 'already_sent') entry.stepsCompleted += 1;
    if (cleanStatus === 'cancelled' || cleanStatus === 'stopped') entry.stepsCancelled += 1;
    this._persist();
    this._emit({ type: 'step', id: actionId });
    return true;
  }

  /**
   * Mark an action finished with honest completion/stop/already-sent summary.
   */
  finish(actionId, { status = 'completed', alreadySent = undefined, summaryHi = '', stepsCancelled = undefined } = {}) {
    const entry = this._entries.find((e) => e.id === actionId);
    if (!entry) return false;
    const nextStatus = VALID_STATUSES.has(status) ? status : 'completed';
    if (typeof alreadySent === 'boolean') entry.alreadySent = alreadySent;
    if (typeof stepsCancelled === 'number' && stepsCancelled >= 0) entry.stepsCancelled = stepsCancelled;
    if (nextStatus === 'stopped' && (entry.stepsCompleted > 0 || entry.alreadySent)) {
      entry.status = 'partially_completed';
    } else {
      entry.status = nextStatus;
    }
    entry.endedAt = this._clock();
    entry.summaryHi = sanitizeLine(summaryHi || this._defaultSummary(entry), 200);
    this._persist();
    this._emit({ type: 'finish', entry: { ...entry } });
    return true;
  }

  /**
   * Convenience one-shot record (e.g. emergency_stop, blocked outbound, quick action).
   */
  recordInstant({
    kind = 'action',
    title = '',
    device = 'desktop',
    projectId = '',
    status = 'completed',
    alreadySent = false,
    stepsTotal = 1,
    stepsCompleted = 0,
    stepsCancelled = 0,
    summaryHi = '',
    steps = [],
  } = {}) {
    const now = this._clock();
    const entry = {
      id: `act_${crypto.randomBytes(5).toString('hex')}`,
      kind: sanitizeLine(kind, 32) || 'action',
      title: sanitizeLine(title || kind, 140),
      device: ['desktop', 'mobile', 'voice'].includes(device) ? device : 'desktop',
      projectId: sanitizeLine(projectId, 64),
      status: VALID_STATUSES.has(status) ? status : 'completed',
      alreadySent: Boolean(alreadySent),
      stepsTotal: Math.max(0, Number(stepsTotal) || 0),
      stepsCompleted: Math.max(0, Number(stepsCompleted) || 0),
      stepsCancelled: Math.max(0, Number(stepsCancelled) || 0),
      steps: Array.isArray(steps)
        ? steps.slice(0, MAX_STEPS_PER_ENTRY).map((s) => ({
          name: sanitizeLine(s?.name || 'Step', 100),
          status: sanitizeLine(s?.status || 'completed', 24),
          alreadySent: Boolean(s?.alreadySent),
          detail: sanitizeLine(s?.detail || '', 140),
          at: Number(s?.at) || now,
        }))
        : [],
      stopEpoch: 0,
      startedAt: now,
      endedAt: now,
      summaryHi: sanitizeLine(summaryHi, 200),
    };
    if (!entry.summaryHi) entry.summaryHi = this._defaultSummary(entry);
    this._entries.push(entry);
    if (this._entries.length > MAX_ENTRIES) {
      this._entries.splice(0, this._entries.length - MAX_ENTRIES);
    }
    this._persist();
    this._emit({ type: 'instant', entry: { ...entry } });
    return entry;
  }

  _defaultSummary(entry) {
    if (entry.status === 'blocked') return 'Privacy Shield या अनुमति नियम के कारण बाहर जाने से पहले रोका गया।';
    if (entry.status === 'partially_completed') {
      return `${entry.stepsCompleted} चरण पहले ही पूरे/भेजे जा चुके थे; ${entry.stepsCancelled} बाकी चरण Emergency Stop से रोके गए।`;
    }
    if (entry.status === 'stopped') {
      return entry.alreadySent
        ? 'पहले भेजा गया हिस्सा जा चुका था; आगे के कदम रोक दिए गए।'
        : 'चलने से पहले ही सुरक्षित रूप से रोक दिया गया।';
    }
    if (entry.status === 'completed') {
      return entry.alreadySent ? 'पूरा हुआ (ऑनलाइन भेजा जा चुका)।' : 'स्थानीय रूप से पूरा हुआ।';
    }
    if (entry.status === 'failed') return 'कार्य पूरा नहीं हो सका।';
    return 'चालू है…';
  }

  /**
   * Mark any currently running/queued actions as stopped during Emergency Stop,
   * honestly distinguishing actions that were already sent vs stopped cleanly before send.
   */
  markActiveStopped(stopReason = 'Emergency Stop') {
    const affected = [];
    for (const entry of this._entries) {
      if (entry.status !== 'running' && entry.status !== 'queued') continue;
      const remaining = Math.max(0, entry.stepsTotal - entry.stepsCompleted);
      entry.stepsCancelled = Math.max(entry.stepsCancelled, remaining);
      entry.status = (entry.alreadySent || entry.stepsCompleted > 0) ? 'partially_completed' : 'stopped';
      entry.endedAt = this._clock();
      entry.summaryHi = sanitizeLine(
        entry.alreadySent
          ? `${stopReason}: पहले भेजा जा चुका हिस्सा वापस नहीं लिया जा सकता; बाकी ${entry.stepsCancelled} कदम रोक दिए गए।`
          : `${stopReason}: ${entry.stepsCompleted} पूरे, ${entry.stepsCancelled} बाकी कदम रोक दिए गए।`,
        200
      );
      affected.push({
        id: entry.id,
        title: entry.title,
        alreadySent: entry.alreadySent,
        stepsCompleted: entry.stepsCompleted,
        stepsCancelled: entry.stepsCancelled,
        status: entry.status,
      });
    }
    if (affected.length > 0) {
      this._persist();
      this._emit({ type: 'bulk_stopped', count: affected.length });
    }
    return affected;
  }

  clear({ source = 'desktop' } = {}) {
    if (source !== 'desktop') return { ok: false, error: 'Only Desktop can clear Action History.' };
    if (!this._isAuthorized()) return { ok: false, error: 'Unlock and sign in first.' };
    this._entries = [];
    this._persist();
    this._emit({ type: 'cleared' });
    return { ok: true };
  }

  getSnapshot({ limit = 50 } = {}) {
    if (!this._isAuthorized()) {
      return { authorized: false, total: 0, activeCount: 0, entries: [] };
    }
    const max = Math.max(1, Math.min(Number(limit) || 50, MAX_ENTRIES));
    const activeCount = this._entries.filter((e) => e.status === 'running' || e.status === 'queued').length;
    const recent = this._entries.slice(-max).reverse().map((e) => ({
      ...e,
      steps: Array.isArray(e.steps) ? e.steps.map((s) => ({ ...s })) : [],
    }));
    return {
      authorized: true,
      total: this._entries.length,
      activeCount,
      entries: recent,
    };
  }

  dispose() {
    this._listeners.clear();
  }
}

module.exports = {
  ActionHistory,
  HISTORY_FILENAME,
  sanitizeLine,
};
