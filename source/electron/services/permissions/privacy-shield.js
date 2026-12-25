'use strict';

/**
 * #5 Privacy Shield
 *
 * Inspects, previews, redacts, and blocks sensitive data BEFORE it ever leaves the PC
 * (Gemini text chat, mobile bridge cloud turns, or Studio model requests).
 *
 * Reuses `memory/secrets.js` (`redactSecrets`, `hasSecret`) for multilingual secret
 * detection (English + Hindi + Urdu + Devanagari digits: card, cvv, otp, password,
 * api_key, private_key, cnic, iban, bank_account) and adds:
 *   - Sensitive local file blocking (.env, .pem, .key, .p12, .pfx, .keystore, .dpapi, google_account.json)
 *   - Host user-path redaction (C:\Users\<name>\..., /Users/<name>/..., /home/<name>/...)
 *   - Owner-defined Custom Private Markers (words/tags that must NEVER leave the device)
 *   - Structured Pre-Send Preview Manifest (what will be sent, where, and what was shielded)
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { redactSecrets } = require('../memory/secrets');

const SHIELD_FILENAME = 'privacy-shield.json';
const MAX_CUSTOM_MARKERS = 40;
const MAX_MARKER_LEN = 64;
const MIN_MARKER_LEN = 3;

const SENSITIVE_FILE_RE = /(?:^\.env(?:\..+)?$|\.(?:pem|key|p12|pfx|jks|keystore|dpapi|kdbx)$|^google_account\.json$|^id_(?:rsa|ed25519|ecdsa)$|^credentials\.json$)/i;
const SENSITIVE_DIR_RE = /(?:[\\/]\.ssh[\\/]|[\\/]\.aws[\\/]|[\\/]\.gnupg[\\/]|[\\/]appdata[\\/]roaming[\\/]jasmine_ai[\\/]|[\\/]previous-updates[\\/]recovery[\\/]|[\\/]legacy-android-signing[\\/])/i;
const HOST_PATH_RE = /(?:[A-Za-z]:\\(?:Users|Documents and Settings)\\[^\\\s"'`<>|]+(?:\\[^\s"'`<>|]*)?|\/(?:Users|home)\/[^/\s"'`<>|]+(?:\/[^\s"'`<>|]*)?)/g;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\b/g;

const KIND_LABELS_HI = Object.freeze({
  private_key: 'प्राइवेट कुंजी (Private Key)',
  api_key: 'API कुंजी (API Key)',
  jwt: 'ऑथ टोकन (JWT Token)',
  password: 'पासवर्ड (Password)',
  otp: 'OTP / वेरिफिकेशन कोड',
  card: 'बैंक / कार्ड नंबर',
  cvv: 'कार्ड CVV',
  iban: 'IBAN / बैंक खाता',
  bank_account: 'बैंक खाता नंबर',
  cnic: 'पहचान पत्र नंबर',
  host_path: 'व्यक्तिगत कंप्यूटर पथ (Local Path)',
  custom_marker: 'निजी शब्द / मार्कर (Custom Private Marker)',
  sensitive_file: 'संवेदनशील निजी फ़ाइल',
});

const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  autoRedactSecrets: true,
  redactHostPaths: true,
  blockSensitiveFiles: true,
  strictBlockOnPrivateMarker: false, // false = auto-redact; true = hard-block entire outbound send
  customMarkers: [],
});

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

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isSensitiveFilenameOrPath(nameOrPath) {
  const raw = String(nameOrPath || '').trim();
  if (!raw) return false;
  const base = path.basename(raw);
  if (SENSITIVE_FILE_RE.test(base)) return true;
  if (SENSITIVE_DIR_RE.test(raw)) return true;
  return false;
}

function sanitizeTextWithShield(input, cfg) {
  if (typeof input !== 'string' || !input) {
    return { text: '', findings: [] };
  }
  const findings = [];
  let text = input;

  // 1) Custom private markers (exact case-insensitive match, never sent outside!)
  const markers = Array.isArray(cfg.customMarkers) ? cfg.customMarkers : [];
  for (const rawMarker of markers) {
    const marker = String(rawMarker || '').trim();
    if (marker.length < MIN_MARKER_LEN) continue;
    const re = new RegExp(escapeRegex(marker), 'gi');
    let count = 0;
    text = text.replace(re, () => {
      count += 1;
      return '[redacted private_marker]';
    });
    if (count > 0) {
      findings.push({ kind: 'custom_marker', count, severity: 'high' });
    }
  }

  // 2) Multilingual secrets via memory/secrets.js
  if (cfg.autoRedactSecrets !== false) {
    const sec = redactSecrets(text);
    text = sec.text;
    if (Array.isArray(sec.found) && sec.found.length > 0) {
      const byKind = new Map();
      for (const f of sec.found) {
        const k = String(f?.kind || 'secret');
        byKind.set(k, (byKind.get(k) || 0) + 1);
      }
      for (const [kind, count] of byKind.entries()) {
        findings.push({ kind, count, severity: 'high' });
      }
    }
    // 3) JWT tokens
    let jwtCount = 0;
    text = text.replace(JWT_RE, () => {
      jwtCount += 1;
      return '[redacted jwt]';
    });
    if (jwtCount > 0) {
      findings.push({ kind: 'jwt', count: jwtCount, severity: 'high' });
    }
  }

  // 4) Personal host paths (C:\Users\<name>\...)
  if (cfg.redactHostPaths !== false) {
    let pathCount = 0;
    text = text.replace(HOST_PATH_RE, () => {
      pathCount += 1;
      return '[redacted local_path]';
    });
    if (pathCount > 0) {
      findings.push({ kind: 'host_path', count: pathCount, severity: 'medium' });
    }
  }

  return { text, findings };
}

function mergeFindings(list) {
  const map = new Map();
  for (const item of list) {
    if (!item || !item.kind) continue;
    const prev = map.get(item.kind);
    if (prev) {
      prev.count += Number(item.count) || 1;
    } else {
      map.set(item.kind, {
        kind: item.kind,
        labelHi: KIND_LABELS_HI[item.kind] || item.kind,
        count: Number(item.count) || 1,
        severity: item.severity || 'medium',
      });
    }
  }
  return [...map.values()];
}

class PrivacyShield {
  constructor({
    userDataDir = '',
    isSignedIn = () => true,
    isLocked = () => false,
    logger = null,
  } = {}) {
    this._userDataDir = userDataDir || '';
    this._configPath = userDataDir ? path.join(userDataDir, SHIELD_FILENAME) : '';
    this._isSignedIn = isSignedIn;
    this._isLocked = isLocked;
    this._logger = logger || null;
    this._listeners = new Set();
    this._stats = {
      inspectedCount: 0,
      redactedCount: 0,
      blockedCount: 0,
      lastInspectedAt: 0,
    };
    this._config = this._loadConfig();
  }

  _isAuthorized() {
    try { return Boolean(this._isSignedIn?.()) && !Boolean(this._isLocked?.()); }
    catch { return false; }
  }

  _loadConfig() {
    const out = { ...DEFAULT_CONFIG, customMarkers: [] };
    if (!this._configPath) return out;
    try {
      if (!fs.existsSync(this._configPath)) return out;
      const parsed = JSON.parse(fs.readFileSync(this._configPath, 'utf8'));
      if (typeof parsed?.enabled === 'boolean') out.enabled = parsed.enabled;
      if (typeof parsed?.autoRedactSecrets === 'boolean') out.autoRedactSecrets = parsed.autoRedactSecrets;
      if (typeof parsed?.redactHostPaths === 'boolean') out.redactHostPaths = parsed.redactHostPaths;
      if (typeof parsed?.blockSensitiveFiles === 'boolean') out.blockSensitiveFiles = parsed.blockSensitiveFiles;
      if (typeof parsed?.strictBlockOnPrivateMarker === 'boolean') out.strictBlockOnPrivateMarker = parsed.strictBlockOnPrivateMarker;
      if (Array.isArray(parsed?.customMarkers)) {
        out.customMarkers = parsed.customMarkers
          .map((m) => String(m || '').trim().slice(0, MAX_MARKER_LEN))
          .filter((m) => m.length >= MIN_MARKER_LEN)
          .slice(0, MAX_CUSTOM_MARKERS);
      }
    } catch {}
    return out;
  }

  _saveConfig() {
    if (!this._configPath) return { ok: true };
    try {
      writeAtomic(this._configPath, JSON.stringify({
        version: 1,
        updatedAt: Date.now(),
        ...this._config,
      }, null, 2));
      return { ok: true };
    } catch (err) {
      this._logger?.warn?.('[PrivacyShield] Could not save config:', err?.code || err?.message);
      return { ok: false, error: 'Could not save Privacy Shield settings.' };
    }
  }

  onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    const snap = this.getStatus();
    for (const fn of [...this._listeners]) {
      try { fn(snap); } catch {}
    }
  }

  getConfig() {
    return {
      ...this._config,
      customMarkers: [...this._config.customMarkers],
    };
  }

  getStatus() {
    const authorized = this._isAuthorized();
    return {
      authorized,
      enabled: this._config.enabled,
      autoRedactSecrets: this._config.autoRedactSecrets,
      redactHostPaths: this._config.redactHostPaths,
      blockSensitiveFiles: this._config.blockSensitiveFiles,
      strictBlockOnPrivateMarker: this._config.strictBlockOnPrivateMarker,
      // Never expose custom private marker text when locked/signed-out!
      customMarkerCount: this._config.customMarkers.length,
      customMarkers: authorized ? [...this._config.customMarkers] : [],
      stats: { ...this._stats },
    };
  }

  updateConfig(patch = {}, { source = 'desktop' } = {}) {
    if (source !== 'desktop') {
      return { ok: false, code: 'desktop_only', error: 'Privacy Shield settings can only be changed on Desktop.' };
    }
    if (!this._isAuthorized()) {
      return { ok: false, code: 'unauthorized', error: 'Unlock and sign in on Desktop first.' };
    }
    const prev = this.getConfig();
    for (const key of ['enabled', 'autoRedactSecrets', 'redactHostPaths', 'blockSensitiveFiles', 'strictBlockOnPrivateMarker']) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        if (typeof patch[key] !== 'boolean') {
          return { ok: false, code: 'invalid_input', error: `${key} must be a strict boolean.` };
        }
        this._config[key] = patch[key];
      }
    }
    if (Array.isArray(patch.customMarkers)) {
      const cleaned = [];
      const seen = new Set();
      for (const raw of patch.customMarkers) {
        const val = String(raw || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, MAX_MARKER_LEN);
        if (val.length < MIN_MARKER_LEN) continue;
        const lower = val.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        cleaned.push(val);
        if (cleaned.length >= MAX_CUSTOM_MARKERS) break;
      }
      this._config.customMarkers = cleaned;
    }
    const saved = this._saveConfig();
    if (!saved.ok) {
      this._config = prev;
      return { ok: false, code: 'write_failed', error: saved.error };
    }
    this._emit();
    return { ok: true, config: this.getConfig() };
  }

  /**
   * Inspect & prepare an outbound request BEFORE sending to Gemini / web / external provider.
   * Always returns a safe Pre-Send Preview Manifest + sanitized text + allowed/blocked attachments.
   */
  prepareOutbound({
    prompt = '',
    attachments = [],
    history = [],
    projectName = '',
    destination = 'Gemini API',
    extraMarkers = [],
  } = {}) {
    this._stats.inspectedCount += 1;
    this._stats.lastInspectedAt = Date.now();

    const cfg = {
      ...this._config,
      customMarkers: [
        ...this._config.customMarkers,
        ...(Array.isArray(extraMarkers) ? extraMarkers : []),
      ],
    };

    const allFindings = [];
    let safePrompt = String(prompt || '');
    let safeHistory = Array.isArray(history) ? history.map((m) => (m && typeof m === 'object' ? { ...m } : m)) : [];
    const safeAttachments = [];
    const blockedFiles = [];
    const attachmentsSummary = [];

    if (!cfg.enabled) {
      return {
        verdict: 'clean',
        blocked: false,
        shieldEnabled: false,
        destination: String(destination || 'Gemini API'),
        projectName: String(projectName || ''),
        prompt: safePrompt,
        history: safeHistory,
        attachments: Array.isArray(attachments) ? attachments : [],
        blockedFiles: [],
        attachmentsSummary: (Array.isArray(attachments) ? attachments : []).map((a) => ({
          name: String(a?.name || 'file'),
          blocked: false,
          reason: '',
        })),
        findings: [],
        redactedCount: 0,
        notice: '',
        previewHi: `ऑनलाइन गंतव्य: ${destination} (${safePrompt.length} अक्षर)`,
      };
    }

    // 1) Scan prompt
    const promptRes = sanitizeTextWithShield(safePrompt, cfg);
    safePrompt = promptRes.text;
    allFindings.push(...promptRes.findings);

    // 2) Scan recent history messages (keep private markers/secrets from leaking via prior turns too!)
    safeHistory = safeHistory.map((turn) => {
      if (!turn || typeof turn !== 'object') return turn;
      const copy = { ...turn };
      if (typeof copy.text === 'string' && copy.text) {
        const r = sanitizeTextWithShield(copy.text, cfg);
        copy.text = r.text;
        allFindings.push(...r.findings);
      }
      if (typeof copy.content === 'string' && copy.content) {
        const r = sanitizeTextWithShield(copy.content, cfg);
        copy.content = r.text;
        allFindings.push(...r.findings);
      }
      return copy;
    });

    // 3) Inspect attachments (block sensitive credential/key files; redact text excerpts)
    for (const att of (Array.isArray(attachments) ? attachments : [])) {
      if (!att || typeof att !== 'object') continue;
      const name = String(att.name || 'file');
      const diskPath = String(att.path || '');
      const sensitive = cfg.blockSensitiveFiles && (isSensitiveFilenameOrPath(name) || isSensitiveFilenameOrPath(diskPath));
      if (sensitive) {
        blockedFiles.push(name);
        allFindings.push({ kind: 'sensitive_file', count: 1, severity: 'high' });
        attachmentsSummary.push({
          name,
          blocked: true,
          reason: 'संवेदनशील निजी फ़ाइल (.env / कुंजी / बैकअप) ऑनलाइन नहीं भेजी जा सकती।',
        });
        continue;
      }
      const nextAtt = { ...att };
      if (typeof nextAtt.textContent === 'string' && nextAtt.textContent) {
        const r = sanitizeTextWithShield(nextAtt.textContent, cfg);
        nextAtt.textContent = r.text;
        allFindings.push(...r.findings);
      }
      safeAttachments.push(nextAtt);
      attachmentsSummary.push({ name, blocked: false, reason: '' });
    }

    const findings = mergeFindings(allFindings);
    const totalRedacted = findings
      .filter((f) => f.kind !== 'sensitive_file')
      .reduce((sum, f) => sum + f.count, 0);

    const hasCustomMarker = findings.some((f) => f.kind === 'custom_marker');
    const allFilesBlocked = Array.isArray(attachments) && attachments.length > 0 && safeAttachments.length === 0 && !safePrompt.trim();
    const hardBlocked = (cfg.strictBlockOnPrivateMarker && hasCustomMarker) || allFilesBlocked;

    if (totalRedacted > 0) this._stats.redactedCount += totalRedacted;
    if (hardBlocked || blockedFiles.length > 0) this._stats.blockedCount += Math.max(1, blockedFiles.length);

    let verdict = 'clean';
    if (hardBlocked) verdict = 'blocked';
    else if (findings.length > 0) verdict = 'needs_review';

    const noticeParts = [];
    if (blockedFiles.length > 0) {
      noticeParts.push(`Privacy Shield ने संवेदनशील फ़ाइल रोकी: ${blockedFiles.join(', ')}`);
    }
    if (totalRedacted > 0) {
      const kinds = findings.filter((f) => f.kind !== 'sensitive_file').map((f) => f.labelHi).join(', ');
      noticeParts.push(`Privacy Shield ने भेजने से पहले ${totalRedacted} निजी विवरण छिपाए (${kinds})`);
    }
    if (hardBlocked && cfg.strictBlockOnPrivateMarker && hasCustomMarker) {
      noticeParts.push('Strict Private Marker नियम के कारण ऑनलाइन भेजना रोका गया।');
    }

    const previewLines = [
      `गंतव्य (Destination): ${destination}`,
      projectName ? `सक्रिय प्रोजेक्ट: ${projectName}` : '',
      `संदेश लंबाई: ${safePrompt.length} अक्षर · फ़ाइलें: ${safeAttachments.length} भेजी जाएँगी${blockedFiles.length ? `, ${blockedFiles.length} रोकी गईं` : ''}`,
      findings.length > 0
        ? `Privacy Shield जाँच: ${findings.map((f) => `${f.labelHi} ×${f.count}`).join(', ')}`
        : 'Privacy Shield जाँच: कोई निजी कुंजी या गोपनीय विवरण नहीं मिला।',
      safePrompt ? `भेजा जाने वाला सुरक्षित अंश: "${safePrompt.slice(0, 200)}${safePrompt.length > 200 ? '…' : ''}"` : '',
    ].filter(Boolean);

    return {
      verdict,
      blocked: hardBlocked,
      shieldEnabled: true,
      destination: String(destination || 'Gemini API'),
      projectName: String(projectName || ''),
      prompt: safePrompt,
      history: safeHistory,
      attachments: safeAttachments,
      blockedFiles,
      attachmentsSummary,
      findings,
      redactedCount: totalRedacted,
      notice: noticeParts.join(' · '),
      previewHi: previewLines.join('\n'),
    };
  }

  dispose() {
    this._listeners.clear();
  }
}

module.exports = {
  PrivacyShield,
  sanitizeTextWithShield,
  isSensitiveFilenameOrPath,
  DEFAULT_CONFIG,
  SHIELD_FILENAME,
  KIND_LABELS_HI,
};
