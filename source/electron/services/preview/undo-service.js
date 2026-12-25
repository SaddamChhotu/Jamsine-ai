'use strict';

/**
 * #17 Universal Undo
 *
 * Strictly honest, hash-verified local Undo manager:
 *   - ONLY offers Undo (`canUndo: true`) for genuinely reversible local changes
 *     (file_modify / studio_save with verified before-backup, or file_create / document_export
 *     with verified post-write SHA-256).
 *   - NEVER offers Undo for irreversible operations (send_online, permanent_delete, shell_exec)
 *     — records them honestly as `reversible: false, canUndo: false` with a clear explanation.
 *   - POST-EDIT CONFLICT PROTECTION (Owner's later edits stay 100% safe):
 *     Before restoring or deleting on Undo, computes the live SHA-256 of the target file.
 *     If the user (or another program) edited the file AFTER Jasmine's change
 *     (`liveSha256 !== afterSha256`), Undo is REFUSED and the user's newer edit is untouched!
 *   - Symlink & backup integrity checks prevent unsafe writes or tampered restores.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { redactSecrets } = require('../memory/secrets');
const { safeTargetLabel, safeDestinationLabel } = require('./preview-service');

const UNDO_FILENAME = 'universal-undo.json';
const BACKUP_DIR_NAME = 'undo-backups-v1';
const MAX_RECORDS = 80;
const MAX_BACKUP_BYTES = 16 * 1024 * 1024; // 16 MB safety cap per backup file
const HOST_PATH_RE = /(?:[A-Za-z]:\\(?:Users|Documents and Settings)\\[^\\\s"'`<>|]+(?:\\[^\s"'`<>|]*)?|\/(?:Users|home)\/[^/\s"'`<>|]+(?:\/[^\s"'`<>|]*)?)/g;

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sanitizeLine(raw, maxLen = 180) {
  if (raw === null || raw === undefined) return '';
  let text = String(raw).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  try { text = redactSecrets(text).text; } catch {}
  text = text.replace(HOST_PATH_RE, '[redacted local_path]');
  return text.length > maxLen ? `${text.slice(0, maxLen - 1).trimEnd()}…` : text;
}

function writeAtomicBytes(filePath, bytes) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, bytes);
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

class UniversalUndoService {
  constructor({
    userDataDir = '',
    isSignedIn = () => true,
    isLocked = () => false,
    clock = () => Date.now(),
    actionHistory = null,
    logger = null,
  } = {}) {
    this._userDataDir = userDataDir || '';
    this._filePath = userDataDir ? path.join(userDataDir, UNDO_FILENAME) : '';
    this._backupDir = userDataDir ? path.join(userDataDir, BACKUP_DIR_NAME) : '';
    this._isSignedIn = isSignedIn;
    this._isLocked = isLocked;
    this._clock = clock;
    this._actionHistory = actionHistory || null;
    this._logger = logger || null;
    this._listeners = new Set();
    this._records = this._load();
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
      return Array.isArray(parsed?.records) ? parsed.records.slice(-MAX_RECORDS) : [];
    } catch {
      return [];
    }
  }

  _persist() {
    if (!this._filePath) return;
    try {
      writeAtomicBytes(this._filePath, Buffer.from(JSON.stringify({
        version: 1,
        updatedAt: this._clock(),
        records: this._records.slice(-MAX_RECORDS),
      }, null, 2), 'utf8'));
    } catch (err) {
      this._logger?.warn?.('[UniversalUndo] Persist failed:', err?.code || err?.message);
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

  _writeManagedBackup(id, beforeBytes) {
    if (!this._backupDir) throw new Error('Backup storage directory unavailable.');
    if (beforeBytes.length > MAX_BACKUP_BYTES) {
      throw new Error('File exceeds Universal Undo backup size limit.');
    }
    fs.mkdirSync(this._backupDir, { recursive: true });
    const backupFile = path.join(this._backupDir, `${id}.bak`);
    writeAtomicBytes(backupFile, beforeBytes);
    return backupFile;
  }

  /**
   * Register a genuinely reversible file modification (with verified pre-change backup + post-change SHA-256).
   */
  registerFileModify({
    title = '',
    filePath = '',
    beforeBytes = null,
    existingBackupPath = '',
    beforeSha256 = '',
    afterSha256 = '',
    source = 'desktop',
    previewId = '',
  } = {}) {
    if (!filePath || !path.isAbsolute(filePath)) {
      throw new Error('Absolute target filePath is required for reversible file_modify.');
    }
    const id = `und_${crypto.randomBytes(5).toString('hex')}`;
    let backupPath = '';
    let verifiedBeforeSha = String(beforeSha256 || '').trim().toLowerCase();

    if (existingBackupPath && fs.existsSync(existingBackupPath) && !fs.lstatSync(existingBackupPath).isSymbolicLink()) {
      const bakBuf = fs.readFileSync(existingBackupPath);
      const actualSha = sha256(bakBuf);
      if (verifiedBeforeSha && verifiedBeforeSha !== actualSha) {
        throw new Error('Backup hash mismatch while registering undo record.');
      }
      verifiedBeforeSha = actualSha;
      backupPath = existingBackupPath;
    } else if (beforeBytes !== null && beforeBytes !== undefined) {
      const buf = Buffer.isBuffer(beforeBytes) ? beforeBytes : Buffer.from(String(beforeBytes), 'utf8');
      verifiedBeforeSha = sha256(buf);
      backupPath = this._writeManagedBackup(id, buf);
    } else {
      throw new Error('Verified before-change backup is required to offer Undo.');
    }

    let verifiedAfterSha = String(afterSha256 || '').trim().toLowerCase();
    if (!verifiedAfterSha) {
      if (!fs.existsSync(filePath) || fs.lstatSync(filePath).isSymbolicLink()) {
        throw new Error('Target file missing or symlink while capturing post-change SHA-256.');
      }
      verifiedAfterSha = sha256(fs.readFileSync(filePath));
    }

    const record = {
      id,
      kind: 'file_modify',
      source: ['desktop', 'studio', 'documents', 'mobile'].includes(source) ? source : 'desktop',
      title: sanitizeLine(title || `Modified ${path.basename(filePath)}`, 140),
      displayTarget: safeTargetLabel(filePath),
      destination: safeDestinationLabel(path.dirname(filePath), 'file_modify'),
      targetPath: filePath, // Kept internal only; NEVER exposed in UI snapshots!
      backupPath,
      beforeExisted: true,
      beforeSha256: verifiedBeforeSha,
      afterSha256: verifiedAfterSha,
      reversible: true,
      status: 'available',
      previewId: sanitizeLine(previewId, 64),
      nonUndoableReasonHi: '',
      createdAt: this._clock(),
      undoneAt: 0,
    };
    this._push(record);
    return this._toPublicView(record);
  }

  /**
   * Register a newly created file (e.g., Document Tools export) whose safe Undo removes
   * ONLY the untouched created file (refusing if the owner edited it afterwards).
   */
  registerFileCreate({
    title = '',
    filePath = '',
    afterSha256 = '',
    source = 'documents',
    previewId = '',
  } = {}) {
    if (!filePath || !path.isAbsolute(filePath)) {
      throw new Error('Absolute target filePath is required for reversible file_create.');
    }
    let verifiedAfterSha = String(afterSha256 || '').trim().toLowerCase();
    if (!verifiedAfterSha) {
      if (!fs.existsSync(filePath) || fs.lstatSync(filePath).isSymbolicLink()) {
        throw new Error('Created file missing or symlink while capturing SHA-256.');
      }
      verifiedAfterSha = sha256(fs.readFileSync(filePath));
    }

    const record = {
      id: `und_${crypto.randomBytes(5).toString('hex')}`,
      kind: 'file_create',
      source: ['desktop', 'studio', 'documents', 'mobile'].includes(source) ? source : 'documents',
      title: sanitizeLine(title || `Created ${path.basename(filePath)}`, 140),
      displayTarget: safeTargetLabel(filePath),
      destination: safeDestinationLabel(path.dirname(filePath), 'file_create'),
      targetPath: filePath,
      backupPath: '',
      beforeExisted: false,
      beforeSha256: '',
      afterSha256: verifiedAfterSha,
      reversible: true,
      status: 'available',
      previewId: sanitizeLine(previewId, 64),
      nonUndoableReasonHi: '',
      createdAt: this._clock(),
      undoneAt: 0,
    };
    this._push(record);
    return this._toPublicView(record);
  }

  /**
   * Record an irreversible operation honestly with `reversible: false, canUndo: false`.
   */
  recordIrreversible({
    kind = 'send_online',
    title = '',
    destination = '',
    reasonHi = 'यह काम पहले ही पूरा/भेजा जा चुका है और इसे Undo नहीं किया जा सकता।',
    source = 'desktop',
    previewId = '',
  } = {}) {
    const record = {
      id: `und_${crypto.randomBytes(5).toString('hex')}`,
      kind: sanitizeLine(kind, 32) || 'send_online',
      source: ['desktop', 'studio', 'documents', 'mobile', 'voice'].includes(source) ? source : 'desktop',
      title: sanitizeLine(title || kind, 140),
      displayTarget: safeDestinationLabel(destination, kind),
      destination: safeDestinationLabel(destination, kind),
      targetPath: '',
      backupPath: '',
      beforeExisted: false,
      beforeSha256: '',
      afterSha256: '',
      reversible: false,
      status: 'not_undoable',
      previewId: sanitizeLine(previewId, 64),
      nonUndoableReasonHi: sanitizeLine(reasonHi, 200),
      createdAt: this._clock(),
      undoneAt: 0,
    };
    this._push(record);
    return this._toPublicView(record);
  }

  _push(record) {
    this._records.push(record);
    if (this._records.length > MAX_RECORDS) {
      this._records.splice(0, this._records.length - MAX_RECORDS);
    }
    this._persist();
    this._emit({ type: 'recorded', id: record.id });
  }

  /**
   * Inspect live eligibility of a record without modifying any file.
   * Detects post-change owner edits immediately (`edited_after_change`).
   */
  inspectUndoStatus(record) {
    if (!record) return { canUndo: false, state: 'missing', reasonHi: 'रिकॉर्ड नहीं मिला।' };
    if (!record.reversible || record.status === 'not_undoable') {
      return {
        canUndo: false,
        state: 'irreversible',
        reasonHi: record.nonUndoableReasonHi || 'यह काम वापस (Undo) नहीं हो सकता।',
      };
    }
    if (record.status === 'undone') {
      return { canUndo: false, state: 'undone', reasonHi: 'यह बदलाव पहले ही वापस (Undo) किया जा चुका है।' };
    }
    if (!record.targetPath || !fs.existsSync(record.targetPath)) {
      return { canUndo: false, state: 'target_missing', reasonHi: 'लक्ष्य फ़ाइल अब उस स्थान पर मौजूद नहीं है।' };
    }
    let st;
    try { st = fs.lstatSync(record.targetPath); } catch {
      return { canUndo: false, state: 'target_unreadable', reasonHi: 'फ़ाइल की स्थिति पढ़ी नहीं जा सकी।' };
    }
    if (st.isSymbolicLink() || !st.isFile()) {
      return { canUndo: false, state: 'unsafe_target', reasonHi: 'सुरक्षा कारण से लिंक या गैर-सामान्य फ़ाइल पर Undo बंद है।' };
    }
    let liveSha;
    try { liveSha = sha256(fs.readFileSync(record.targetPath)); } catch {
      return { canUndo: false, state: 'target_unreadable', reasonHi: 'फ़ाइल पढ़ी नहीं जा सकी।' };
    }
    if (liveSha !== record.afterSha256) {
      return {
        canUndo: false,
        state: 'edited_after_change',
        reasonHi: 'बाद में इस फ़ाइल में आपका नया एडिट मिल गया है — आपका नया बदलाव सुरक्षित रखने के लिए Undo रोक दिया गया।',
      };
    }
    if (record.kind === 'file_modify') {
      if (!record.backupPath || !fs.existsSync(record.backupPath)) {
        return { canUndo: false, state: 'backup_missing', reasonHi: 'बैकअप फ़ाइल उपलब्ध नहीं है, इसलिए Undo संभव नहीं।' };
      }
      try {
        if (fs.lstatSync(record.backupPath).isSymbolicLink()) {
          return { canUndo: false, state: 'backup_unsafe', reasonHi: 'असुरक्षित बैकअप लिंक अवरुद्ध किया गया।' };
        }
        if (sha256(fs.readFileSync(record.backupPath)) !== record.beforeSha256) {
          return { canUndo: false, state: 'backup_corrupt', reasonHi: 'बैकअप फ़ाइल का हैश मेल नहीं खाता — Undo सुरक्षित नहीं है।' };
        }
      } catch {
        return { canUndo: false, state: 'backup_unreadable', reasonHi: 'बैकअप पढ़ा नहीं जा सका।' };
      }
    }
    return {
      canUndo: true,
      state: 'ready',
      reasonHi: record.kind === 'file_create'
        ? 'तैयार: बनाई गई अनछुई कॉपी सुरक्षित रूप से हटाई जा सकती है।'
        : 'तैयार: पिछला सत्यापित संस्करण सुरक्षित रूप से वापस लाया जा सकता है।',
    };
  }

  /**
   * Perform safe, verified Undo on a reversible record.
   * Refuses if the user edited the target file after Jasmine's change.
   */
  undo(recordId) {
    if (!this._isAuthorized()) {
      return { ok: false, blocked: true, reason: 'unauthorized', messageHi: 'Undo के लिए Jasmine अनलॉक और साइन-इन होना चाहिए।' };
    }
    const record = this._records.find((r) => r.id === recordId);
    if (!record) {
      return { ok: false, blocked: true, reason: 'not_found', messageHi: 'Undo रिकॉर्ड नहीं मिला।' };
    }

    const check = this.inspectUndoStatus(record);
    if (!check.canUndo) {
      return {
        ok: false,
        blocked: true,
        reason: check.state,
        messageHi: check.reasonHi,
      };
    }

    if (record.kind === 'file_modify') {
      const backupBytes = fs.readFileSync(record.backupPath);
      if (sha256(backupBytes) !== record.beforeSha256) {
        return { ok: false, blocked: true, reason: 'backup_corrupt', messageHi: 'बैकअप सत्यापन विफल — कोई फ़ाइल नहीं बदली।' };
      }
      // Re-verify live target right before atomic write
      if (sha256(fs.readFileSync(record.targetPath)) !== record.afterSha256) {
        return {
          ok: false,
          blocked: true,
          reason: 'edited_after_change',
          messageHi: 'बाद में किया गया आपका एडिट सुरक्षित रखा गया — Undo रोक दिया गया।',
        };
      }
      writeAtomicBytes(record.targetPath, backupBytes);
      if (sha256(fs.readFileSync(record.targetPath)) !== record.beforeSha256) {
        return { ok: false, blocked: false, reason: 'restore_verify_failed', messageHi: 'रिस्टोर के बाद सत्यापन विफल।' };
      }
    } else if (record.kind === 'file_create') {
      // Re-verify live target right before deleting the newly created file
      if (sha256(fs.readFileSync(record.targetPath)) !== record.afterSha256) {
        return {
          ok: false,
          blocked: true,
          reason: 'edited_after_change',
          messageHi: 'बाद में किया गया आपका एडिट सुरक्षित रखा गया — नई कॉपी नहीं हटाई गई।',
        };
      }
      fs.unlinkSync(record.targetPath);
    } else {
      return { ok: false, blocked: true, reason: 'irreversible', messageHi: 'यह काम Undo के योग्य नहीं है।' };
    }

    record.status = 'undone';
    record.undoneAt = this._clock();
    this._persist();
    this._emit({ type: 'undone', id: record.id });

    if (this._actionHistory) {
      this._actionHistory.recordInstant({
        kind: 'universal_undo',
        title: `Undo: ${record.title}`,
        status: 'completed',
        alreadySent: false,
        summaryHi: record.kind === 'file_create'
          ? `${record.displayTarget} की बनाई गई कॉपी सुरक्षित रूप से हटा दी गई।`
          : `${record.displayTarget} का पिछला सत्यापित रूप वापस आ गया।`,
      });
    }

    return {
      ok: true,
      id: record.id,
      kind: record.kind,
      displayTarget: record.displayTarget,
      messageHi: record.kind === 'file_create'
        ? `${record.displayTarget} सुरक्षित रूप से हटा दिया गया।`
        : `${record.displayTarget} का पिछला रूप वापस आ गया।`,
    };
  }

  _toPublicView(record) {
    const check = this.inspectUndoStatus(record);
    return {
      id: record.id,
      kind: record.kind,
      source: record.source,
      title: record.title,
      displayTarget: record.displayTarget,
      destination: record.destination,
      reversible: Boolean(record.reversible),
      status: record.status,
      canUndo: check.canUndo,
      liveState: check.state,
      liveReasonHi: check.reasonHi,
      previewId: record.previewId,
      createdAt: record.createdAt,
      undoneAt: record.undoneAt,
    };
  }

  getSnapshot({ limit = 30 } = {}) {
    if (!this._isAuthorized()) {
      return {
        authorized: false,
        total: 0,
        undoableCount: 0,
        items: [],
      };
    }
    const max = Math.max(1, Math.min(MAX_RECORDS, Number(limit) || 30));
    const items = this._records.slice(-max).reverse().map((r) => this._toPublicView(r));
    return {
      authorized: true,
      total: this._records.length,
      undoableCount: items.filter((i) => i.canUndo).length,
      items,
    };
  }

  dispose() {
    this._listeners.clear();
  }
}

module.exports = {
  UniversalUndoService,
  sha256,
};
