'use strict';

/**
 * #51 Preview Mode
 *
 * Builds sanitized, deterministic pre-execution change previews so the owner sees:
 *   - Affected files / targets (never leaking raw host user directory paths in records)
 *   - Destination (folder label or cloud service)
 *   - Impact summary in clear Hindi & English
 *   - Explicit reversibility classification (`reversible` vs `irreversible`)
 *   - Upfront warning BEFORE any irreversible action (e.g., sending data online,
 *     permanent deletion, external shell commands) — never falsely claiming Undo.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { redactSecrets } = require('../memory/secrets');

const PREVIEW_FILENAME = 'preview-history.json';
const MAX_PREVIEWS = 80;
const MAX_TARGETS = 24;
const HOST_PATH_RE = /(?:[A-Za-z]:\\(?:Users|Documents and Settings)\\[^\\\s"'`<>|]+(?:\\[^\s"'`<>|]*)?|\/(?:Users|home)\/[^/\s"'`<>|]+(?:\/[^\s"'`<>|]*)?)/g;

const IRREVERSIBLE_KINDS = new Set([
  'send_online',
  'external_send',
  'permanent_delete',
  'shell_exec',
  'network_publish',
]);

const REVERSIBLE_KINDS = new Set([
  'file_modify',
  'file_create',
  'studio_edit',
  'document_export',
  'settings_change',
]);

function sanitizeText(raw, maxLen = 200) {
  if (raw === null || raw === undefined) return '';
  let text = String(raw).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  try { text = redactSecrets(text).text; } catch {}
  text = text.replace(HOST_PATH_RE, '[redacted local_path]');
  return text.length > maxLen ? `${text.slice(0, maxLen - 1).trimEnd()}…` : text;
}

function safeTargetLabel(rawPath) {
  const s = String(rawPath || '').trim();
  if (!s) return 'unnamed-item';
  // If absolute local path, show only parent folder name + basename (never C:\Users\<name>)
  if (/^[A-Za-z]:\\/.test(s) || s.startsWith('/')) {
    const base = path.basename(s);
    const parent = path.basename(path.dirname(s));
    const safeParent = parent && !/^(users|home)$/i.test(parent) ? `${parent}/` : '';
    return sanitizeText(`${safeParent}${base}`, 120);
  }
  return sanitizeText(s, 120);
}

function safeDestinationLabel(rawDest, kind) {
  const s = String(rawDest || '').trim();
  if (!s) {
    if (kind === 'send_online' || kind === 'external_send') return 'External Online Service (Cloud)';
    if (kind === 'permanent_delete') return 'Permanent Removal (No Recycle Bin)';
    return 'Local Folder';
  }
  if (/^[A-Za-z]:\\/.test(s) || s.startsWith('/')) {
    const dirName = path.basename(s) || 'Local Folder';
    return sanitizeText(`Local folder: ${dirName}`, 120);
  }
  return sanitizeText(s, 120);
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

function summarizeDiff(beforeText, afterText) {
  if (typeof beforeText !== 'string' || typeof afterText !== 'string') return '';
  const a = beforeText.replace(/\r\n/g, '\n').split('\n');
  const b = afterText.replace(/\r\n/g, '\n').split('\n');
  let added = 0;
  let removed = 0;
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i += 1) {
    if (a[i] === b[i]) continue;
    if (b[i] !== undefined) added += 1;
    if (a[i] !== undefined) removed += 1;
  }
  return `+${added} / -${removed} lines`;
}

class PreviewService {
  constructor({
    userDataDir = '',
    isSignedIn = () => true,
    isLocked = () => false,
    clock = () => Date.now(),
    actionHistory = null,
    logger = null,
  } = {}) {
    this._filePath = userDataDir ? path.join(userDataDir, PREVIEW_FILENAME) : '';
    this._isSignedIn = isSignedIn;
    this._isLocked = isLocked;
    this._clock = clock;
    this._actionHistory = actionHistory || null;
    this._logger = logger || null;
    this._listeners = new Set();
    this._items = this._load();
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
      return Array.isArray(parsed?.items) ? parsed.items.slice(-MAX_PREVIEWS) : [];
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
        items: this._items.slice(-MAX_PREVIEWS),
      }, null, 2));
    } catch (err) {
      this._logger?.warn?.('[PreviewService] Persist failed:', err?.code || err?.message);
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
   * Create a structured change preview BEFORE executing an action.
   */
  createPreview({
    kind = 'file_modify',
    title = '',
    destination = '',
    targets = [],
    impactHi = '',
    impactEn = '',
    reversible = undefined,
    hasVerifiedBackup = false,
    irreversibleReasonHi = '',
    irreversibleReasonEn = '',
    projectId = '',
    source = 'desktop',
  } = {}) {
    const cleanKind = sanitizeText(kind, 32).toLowerCase() || 'file_modify';
    const explicitlyIrreversible = IRREVERSIBLE_KINDS.has(cleanKind) || reversible === false;
    const isReversible = !explicitlyIrreversible && (
      reversible === true ||
      cleanKind === 'file_create' ||
      cleanKind === 'document_export' ||
      (REVERSIBLE_KINDS.has(cleanKind) && Boolean(hasVerifiedBackup))
    );

    const normalizedTargets = (Array.isArray(targets) ? targets : [])
      .slice(0, MAX_TARGETS)
      .map((t) => {
        if (typeof t === 'string') {
          return {
            displayTarget: safeTargetLabel(t),
            operation: cleanKind,
            bytes: null,
            diffSummary: '',
          };
        }
        const diff = t.diffSummary || (
          typeof t.beforeText === 'string' && typeof t.afterText === 'string'
            ? summarizeDiff(t.beforeText, t.afterText)
            : ''
        );
        return {
          displayTarget: safeTargetLabel(t.target || t.path || t.file || t.name || 'item'),
          operation: sanitizeText(t.operation || cleanKind, 28) || cleanKind,
          bytes: Number.isFinite(Number(t.bytes)) ? Math.max(0, Math.round(Number(t.bytes))) : null,
          diffSummary: sanitizeText(diff, 80),
        };
      });

    const destLabel = safeDestinationLabel(destination, cleanKind);
    const defaultImpactHi = isReversible
      ? `${normalizedTargets.length || 1} फ़ाइल/आइटम पर असर (${destLabel}) — बदलाव के बाद Undo उपलब्ध रहेगा (यदि बाद में आप फ़ाइल एडिट न करें)।`
      : `चेतावनी: यह काम (${destLabel}) वापस (Undo) नहीं किया जा सकता। आगे बढ़ने से पहले जाँच लें।`;
    const defaultImpactEn = isReversible
      ? `Affects ${normalizedTargets.length || 1} item(s) at ${destLabel} — reversible via Universal Undo unless edited later.`
      : `Warning: This action (${destLabel}) cannot be undone once executed.`;

    const irreversibleWarningHi = isReversible
      ? ''
      : sanitizeText(
          irreversibleReasonHi ||
          (cleanKind === 'send_online' || cleanKind === 'external_send'
            ? 'चेतावनी: ऑनलाइन भेजा गया डेटा वापस (Undo) नहीं लिया जा सकता।'
            : 'चेतावनी: यह बदलाव स्थायी है और इसे Undo नहीं किया जा सकता।'),
          200,
        );
    const irreversibleWarningEn = isReversible
      ? ''
      : sanitizeText(
          irreversibleReasonEn ||
          (cleanKind === 'send_online' || cleanKind === 'external_send'
            ? 'Warning: Data sent online cannot be recalled or undone.'
            : 'Warning: This action is permanent and cannot be undone.'),
          200,
        );

    const preview = {
      id: `prv_${crypto.randomBytes(5).toString('hex')}`,
      kind: cleanKind,
      title: sanitizeText(title || cleanKind, 140),
      source: ['desktop', 'studio', 'documents', 'mobile', 'voice'].includes(source) ? source : 'desktop',
      projectId: sanitizeText(projectId, 64),
      destination: destLabel,
      targets: normalizedTargets,
      impactHi: sanitizeText(impactHi || defaultImpactHi, 220),
      impactEn: sanitizeText(impactEn || defaultImpactEn, 220),
      reversibility: isReversible ? 'reversible' : 'irreversible',
      canUndoAfter: isReversible,
      requiresExplicitAck: !isReversible,
      irreversibleWarningHi,
      irreversibleWarningEn,
      status: 'pending',
      createdAt: this._clock(),
      decidedAt: 0,
      undoId: '',
    };

    this._items.push(preview);
    if (this._items.length > MAX_PREVIEWS) {
      this._items.splice(0, this._items.length - MAX_PREVIEWS);
    }
    this._persist();
    this._emit({ type: 'created', preview: { ...preview } });
    return { ...preview };
  }

  /**
   * Approve or reject a pending preview.
   * Irreversible previews REQUIRE explicit `ackIrreversible: true` to approve.
   */
  decide(previewId, { approved = false, ackIrreversible = false } = {}) {
    if (!this._isAuthorized()) {
      return { ok: false, reason: 'unauthorized', messageHi: 'प्रीव्यू मंज़ूरी के लिए Jasmine अनलॉक और साइन-इन होना चाहिए।' };
    }
    const item = this._items.find((p) => p.id === previewId);
    if (!item) return { ok: false, reason: 'not_found' };
    if (item.status !== 'pending') {
      return { ok: false, reason: 'already_decided', status: item.status };
    }
    if (approved && item.reversibility === 'irreversible' && ackIrreversible !== true) {
      return {
        ok: false,
        reason: 'irreversible_ack_required',
        warningHi: item.irreversibleWarningHi,
        warningEn: item.irreversibleWarningEn,
      };
    }
    item.status = approved ? 'approved' : 'rejected';
    item.decidedAt = this._clock();
    this._persist();
    this._emit({ type: 'decided', preview: { ...item } });

    if (!approved && this._actionHistory) {
      this._actionHistory.recordInstant({
        kind: 'preview_rejected',
        title: `Preview cancelled: ${item.title}`,
        status: 'stopped',
        alreadySent: false,
        summaryHi: 'प्रीव्यू देखने के बाद बदलाव रद्द किया गया — कोई फ़ाइल नहीं बदली।',
      });
    }
    return { ok: true, preview: { ...item } };
  }

  markApplied(previewId, { undoId = '' } = {}) {
    const item = this._items.find((p) => p.id === previewId);
    if (!item) return false;
    item.status = 'applied';
    item.decidedAt = item.decidedAt || this._clock();
    item.undoId = sanitizeText(undoId, 64);
    this._persist();
    this._emit({ type: 'applied', preview: { ...item } });
    return true;
  }

  getSnapshot({ limit = 30 } = {}) {
    if (!this._isAuthorized()) {
      return {
        authorized: false,
        total: 0,
        pendingCount: 0,
        items: [],
      };
    }
    const max = Math.max(1, Math.min(MAX_PREVIEWS, Number(limit) || 30));
    const list = this._items.slice(-max).reverse().map((p) => ({
      ...p,
      targets: p.targets.map((t) => ({ ...t })),
    }));
    return {
      authorized: true,
      total: this._items.length,
      pendingCount: this._items.filter((p) => p.status === 'pending').length,
      items: list,
    };
  }

  clearHistory() {
    if (!this._isAuthorized()) return { ok: false, reason: 'unauthorized' };
    this._items = [];
    this._persist();
    this._emit({ type: 'cleared' });
    return { ok: true };
  }

  dispose() {
    this._listeners.clear();
  }
}

module.exports = {
  PreviewService,
  IRREVERSIBLE_KINDS,
  REVERSIBLE_KINDS,
  safeTargetLabel,
  safeDestinationLabel,
  summarizeDiff,
  sanitizeText,
};
