'use strict';

const crypto = require('crypto');
const { approvePhone } = require('./phone-approval');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');
const QRCode = require('qrcode');

const keyStore = require('./key-store');
const { normalizeNote, normalizeTask, LocalNotesTasksStore } = require('./notes-tasks-store');
const { createWindowsShellRun, toExecResult } = require('./shell-runner');
const { isPathWithin, isSensitiveOrSystemPath, validateShellCommand } = require('./command-safety');
const { windowControl, uiAutomate, clipboardTool } = require('./windows-automation');
const { safeSend } = require('../main/shared/safe-send');
const { parseTimestamp, dedupeMessages, mergeChatRow, mergeMultipleChatsIntoTarget } = require('./chat-merge');
const {
  DEFAULT_GEMINI_MODEL,
  getSelectedGeminiModel,
  buildGeminiModelOrder,
  thinkingForGeminiModel,
  generateContentWithFallback,
} = require('./gemini-models');

const DEFAULT_BRIDGE_PORT = process.env.JASMINE_BRIDGE_PORT !== undefined
  ? Number(process.env.JASMINE_BRIDGE_PORT)
  : 18765;
const MAX_JSON_BODY_BYTES = 16 * 1024 * 1024;
const MAX_WS_PAYLOAD_BYTES = 16 * 1024 * 1024;
const MAX_UPLOAD_RAW_BYTES = 45 * 1024 * 1024; // up to 45MB file uploads
const NETWORK_CACHE_MS = 12 * 1000;
const AUTH_TIMEOUT_MS = 12000;
const MAX_CHAT_HISTORY = 24;
const MOBILE_CHAT_ID = 'jasmine-mobile-bridge';
const MOBILE_CHAT_TITLE = 'Jasmine Mobile Bridge';

const ALLOWED_AUDIO_MIMES = new Map([
  ['audio/mp4', 'audio/mp4'],
  ['audio/m4a', 'audio/mp4'],
  ['audio/x-m4a', 'audio/mp4'],
  ['audio/aac', 'audio/aac'],
  ['audio/webm', 'audio/webm'],
  ['audio/ogg', 'audio/ogg'],
  ['audio/wav', 'audio/wav'],
  ['audio/x-wav', 'audio/wav'],
  ['audio/mpeg', 'audio/mpeg'],
  ['audio/3gpp', 'audio/3gpp'],
]);

const APP_SHORTCUTS = {
  chrome: 'chrome',
  browser: 'chrome',
  edge: 'msedge',
  msedge: 'msedge',
  notepad: 'notepad',
  calculator: 'calc',
  calc: 'calc',
  explorer: 'explorer',
  files: 'explorer',
  paint: 'mspaint',
  mspaint: 'mspaint',
  vscode: 'code',
  code: 'code',
  terminal: 'wt',
  wt: 'wt',
  powershell: 'powershell',
  cmd: 'cmd',
  taskmgr: 'taskmgr',
  settings: 'ms-settings:',
  spotify: 'spotify:',
  whatsapp: 'whatsapp:',
};

const BLOCKED_PROCESS_NAMES = new Set([
  'system', 'smss', 'csrss', 'wininit', 'services', 'lsass', 'svchost', 'winlogon',
  'dwm', 'fontdrvhost', 'sihost', 'explorer', 'jasmine ai', 'jasmine-ai', 'electron',
  'cloudflared', 'cloudflared.exe', 'python', 'python.exe', 'pythonw', 'pythonw.exe',
  'claude', 'claude.exe', 'powershell', 'powershell.exe', 'conhost', 'registry', 'memory compression',
]);

const AUTH_FAIL_LIMIT = 8;
const AUTH_FAIL_WINDOW_MS = 10 * 60 * 1000;
const AUTH_LOCKOUT_MS = 15 * 60 * 1000;

function validateBridgeCommand(command) {
  const verdict = validateShellCommand(command);
  if (!verdict.ok) return { ok: false, reason: verdict.reason || verdict.error };
  return { ok: true, command: verdict.command || String(command || '').trim() };
}

function normalizeIpLiteral(rawIp) {
  let ip = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  const zone = ip.indexOf('%');
  if (zone !== -1) ip = ip.slice(0, zone);
  return ip;
}

function isLoopbackIp(rawIp) {
  const ip = normalizeIpLiteral(rawIp);
  return ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
}

function isAllowedBridgeRemote(remoteAddress) {
  if (!remoteAddress) return false;
  const ip = normalizeIpLiteral(remoteAddress);
  if (ip === '::1' || ip === '127.0.0.1' || ip === 'localhost') return true;
  if (/^(fe80:|fc00:|fd[0-9a-f]{2}:)/i.test(ip)) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (octets.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = octets;
  if (a === 127 || a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // Cloudflare WARP / Zero Trust CGNAT
  return false;
}

function isAllowedBridgeOrigin(origin, allowedTunnelHost = '') {
  try {
    const parsed = new URL(String(origin || '').trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (allowedTunnelHost && parsed.protocol === 'https:' && host === allowedTunnelHost.toLowerCase()) {
      return true;
    }
    return isAllowedBridgeRemote(host);
  } catch {
    return false;
  }
}

function derLen(len) {
  if (len < 0x80) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.concat(body);
  return Buffer.concat([Buffer.from([tag]), derLen(buf.length), buf]);
}

function derInt(bufOrNum) {
  let b = typeof bufOrNum === 'number' ? Buffer.from([bufOrNum]) : Buffer.from(bufOrNum);
  if (b.length === 0) b = Buffer.from([0]);
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0x00]), b]);
  return derTag(0x02, b);
}

function derUtcTime(date) {
  const pad = (n) => String(n).padStart(2, '0');
  const s = `${String(date.getUTCFullYear()).slice(-2)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return derTag(0x17, Buffer.from(s, 'ascii'));
}

function derOid(parts) {
  const out = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i += 1) {
    let v = parts[i];
    if (v < 128) {
      out.push(v);
      continue;
    }
    const tmp = [];
    while (v > 0) {
      tmp.unshift((v & 0x7f) | (tmp.length ? 0x80 : 0));
      v >>= 7;
    }
    out.push(...tmp);
  }
  return derTag(0x06, Buffer.from(out));
}

function ipv4Bytes(ipStr) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ipStr || '').trim());
  if (!m) return null;
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (octets.some((n) => n < 0 || n > 255)) return null;
  return Buffer.from(octets);
}

/**
 * Ensure a pinned self-signed ECDSA P-256 TLS keypair exists in `tlsDir` for LAN HTTPS/WSS.
 */
function ensureTlsIdentity(tlsDir, lanIp = '') {
  const certPath = path.join(tlsDir, 'cert.pem');
  const keyPath = path.join(tlsDir, 'key.pem');
  fs.mkdirSync(tlsDir, { recursive: true });

  const cleanLan = ipv4Bytes(lanIp) ? String(lanIp).trim() : '';
  if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
    try {
      const certPem = fs.readFileSync(certPath, 'utf8');
      const keyPem = fs.readFileSync(keyPath, 'utf8');
      const x509 = new crypto.X509Certificate(certPem);
      const validToMs = Date.parse(x509.validTo);
      const sanText = String(x509.subjectAltName || '');
      const hasLanSan = !cleanLan || sanText.includes(cleanLan);
      if (Number.isFinite(validToMs) && validToMs - Date.now() > 14 * 86400 * 1000 && hasLanSan) {
        return {
          cert: certPem,
          key: keyPem,
          fingerprint256: String(x509.fingerprint256 || '').replace(/:/g, '').toLowerCase(),
        };
      }
    } catch {}
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const serial = crypto.randomBytes(12);
  serial[0] &= 0x7f;
  serial[0] |= 0x01;

  const sigAlg = derTag(0x30, [derOid([1, 2, 840, 10045, 4, 3, 2])]); // ecdsa-with-SHA256
  const cn = derTag(0x30, [
    derTag(0x31, [
      derTag(0x30, [derOid([2, 5, 4, 3]), derTag(0x0c, Buffer.from('jasmine-bridge.local', 'utf8'))]),
    ]),
  ]);
  const now = new Date(Date.now() - 60_000);
  const exp = new Date(Date.now() + 730 * 86400 * 1000);
  const validity = derTag(0x30, [derUtcTime(now), derUtcTime(exp)]);

  const sanEntries = [
    derTag(0x82, Buffer.from('localhost', 'ascii')),
    derTag(0x87, Buffer.from([127, 0, 0, 1])),
  ];
  const lanBuf = ipv4Bytes(cleanLan);
  if (lanBuf && cleanLan !== '127.0.0.1') {
    sanEntries.push(derTag(0x87, lanBuf));
  }
  const sanExt = derTag(0x30, [derOid([2, 5, 29, 17]), derTag(0x04, derTag(0x30, sanEntries))]);
  const exts = derTag(0xa3, derTag(0x30, [sanExt]));

  const tbs = derTag(0x30, [derTag(0xa0, derInt(2)), derInt(serial), sigAlg, cn, validity, cn, spki, exts]);
  const sig = crypto.sign('sha256', tbs, privateKey);
  const certDer = derTag(0x30, [tbs, sigAlg, derTag(0x03, Buffer.concat([Buffer.from([0x00]), sig]))]);
  const certPem = `-----BEGIN CERTIFICATE-----\n${certDer.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });

  fs.writeFileSync(certPath, certPem, 'utf8');
  fs.writeFileSync(keyPath, keyPem, { encoding: 'utf8', mode: 0o600 });
  const x509 = new crypto.X509Certificate(certPem);
  return {
    cert: certPem,
    key: keyPem,
    fingerprint256: String(x509.fingerprint256 || '').replace(/:/g, '').toLowerCase(),
  };
}

function normalizeAudioMime(raw) {
  const clean = String(raw || '').split(';')[0].trim().toLowerCase();
  return ALLOWED_AUDIO_MIMES.get(clean) || 'audio/mp4';
}

function wrapPcmAsWav(pcmBuffer, sampleRate = 24000, channels = 1, bitDepth = 16) {
  const byteRate = (sampleRate * channels * bitDepth) / 8;
  const blockAlign = (channels * bitDepth) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function normalizeHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^(javascript|data|vbscript|file|ms-msdt):/i.test(s)) return null;
  const candidate = /^https?:\/\//i.test(s) ? s : (s.includes('.') && !/\s/.test(s) ? `https://${s}` : null);
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function parseTranscriptAndReply(rawText) {
  const text = String(rawText || '').trim();
  const m = /^<transcript>([\s\S]*?)<\/transcript>\s*([\s\S]*)$/i.exec(text);
  if (!m) return { transcript: '', reply: text };
  return {
    transcript: m[1].trim(),
    reply: (m[2] || '').trim() || 'Done.',
  };
}

function friendlyGeminiBridgeError(err) {
  const msg = String(err?.message || err || 'Request failed').trim();
  const low = msg.toLowerCase();
  if (low.includes('api_key_invalid') || low.includes('api key not valid')) {
    return 'Gemini API key is invalid. Check your key in Desktop Settings -> AI Engine.';
  }
  if (low.includes('429') || low.includes('quota') || low.includes('rate')) {
    return 'Gemini rate/quota limit reached right now. Try again shortly or add a backup key in Settings.';
  }
  if (low.includes('not found') || low.includes('404')) {
    return 'Selected Gemini model is unavailable on this API key. Pick another Gemini model.';
  }
  return msg.slice(0, 280);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

let _GoogleGenAI = null;
const loadGoogleGenAI = () => (_GoogleGenAI || (_GoogleGenAI = require('@google/genai').GoogleGenAI));
const loadSi = () => require('systeminformation');

function safeCompareTokens(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (!bufA.length || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function detectInterfaces() {
  const nets = os.networkInterfaces();
  let lanIp = '';
  let warpIfaceIp = '';
  for (const [name, list] of Object.entries(nets)) {
    for (const addr of list || []) {
      if (!addr || addr.family !== 'IPv4' || addr.internal) continue;
      const ip = addr.address;
      if (ip.startsWith('169.254.')) continue;
      if (/^100\./.test(ip) || /cloudflare|warp/i.test(name)) {
        if (!warpIfaceIp) warpIfaceIp = ip;
      } else if (!lanIp && !/vethernet|wsl|docker|virtualbox|vmware|loopback|tailscale/i.test(name)) {
        lanIp = ip;
      }
    }
  }
  return { lanIp, warpIfaceIp };
}

function checkCloudflaredStatus() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ running: false, state: 'Unavailable' });
      return;
    }
    execFile(
      getPsExe(),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', "$s = Get-Service -Name cloudflared -ErrorAction SilentlyContinue; if ($s) { [string]$s.Status } elseif (Get-Process -Name cloudflared -ErrorAction SilentlyContinue) { 'Running' } else { 'NotInstalled' }"],
      { timeout: 2500, windowsHide: true },
      (err, stdout) => {
        const state = err ? 'Unknown' : String(stdout || '').trim() || 'Unknown';
        resolve({ running: /^running$/i.test(state), state });
      },
    );
  });
}

function resolveApkPath() {
  // Browser PWA + Cloudflare Remote is now the primary mobile path; keep legacy APK disabled unless opted in.
  if (process.env.JASMINE_LEGACY_APK !== '1') return null;
  const res = process.resourcesPath || path.join(__dirname, '..', '..');
  const candidates = [
    path.join(res, 'mobile', 'jasmine-mobile.apk'),
    path.join(__dirname, '..', '..', '..', 'resources', 'mobile', 'jasmine-mobile.apk'),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    } catch {}
  }
  return null;
}

function sanitizeUploadFilename(name) {
  const base = path.basename(String(name || 'file').replace(/[/\\]+/g, '_')).replace(/[^\w.\- ()+]/g, '_');
  const trimmed = base.replace(/^\.+/, '').slice(0, 120);
  return trimmed || `upload-${Date.now()}.bin`;
}

function getPsExe() {
  const root = process.env.SystemRoot || 'C:\\Windows';
  const candidate = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return fs.existsSync(candidate) ? candidate : 'powershell.exe';
}

function chatTime(value) {
  if (!value) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : (Date.parse(value) || 0);
}

class MobileBridge {
  constructor({
    app,
    userDataDir,
    paths,
    getGeminiKey,
    getGeminiBackupKey,
    getVoiceBetaManager,
    getComputerManager,
    getMemoryService,
    getFileMemoryService,
    getAwarenessManager,
    getFaceLockManager,
    getReminderService,
    getChatStore,
    getOrganization,
    getMainWindow,
    getGoogleAuth,
  }) {
    this.app = app;
    this.userDataDir = userDataDir;
    this.paths = paths;
    this.getGeminiKey = getGeminiKey || (() => '');
    this.getGeminiBackupKey = getGeminiBackupKey || (() => '');
    this.getVoiceBetaManager = getVoiceBetaManager || (() => null);
    this.getComputerManager = getComputerManager || (() => null);
    this.getMemoryService = getMemoryService || (() => null);
    this.getFileMemoryService = getFileMemoryService || (() => null);
    this.getOrganization = getOrganization || (() => null);
    this.getAwarenessManager = getAwarenessManager || (() => null);
    this.getFaceLockManager = getFaceLockManager || (() => null);
    this.getReminderService = getReminderService || (() => null);
    this.getChatStore = getChatStore || (() => null);
    this.getMainWindow = getMainWindow || (() => null);
    this.getGoogleAuth = getGoogleAuth || (() => null);

    this.configPath = path.join(userDataDir, 'mobile_bridge.json');
    this.sharedDir = path.join(userDataDir, 'mobile-shared');
    let downloadsBase = '';
    try {
      downloadsBase = app?.getPath?.('downloads') || '';
    } catch {}
    if (!downloadsBase) downloadsBase = path.join(os.homedir(), 'Downloads');
    this.downloadsSharedDir = path.join(downloadsBase, 'Jasmine Mobile');
    this.tlsDir = path.join(userDataDir, 'tls');
    this.pwaDir = path.join(__dirname, '..', 'pwa');
    this.server = null;
    this.httpsServer = null;
    this.wss = null;
    this.httpsWss = null;
    this.port = 0;
    this.httpsPort = 0;
    this.certFingerprint = '';
    this.status = 'stopped';
    this.error = null;
    this._explicitSharedFiles = new Set();
    this.enabled = this._loadEnabled();
    this.tunnelUrl = this._loadTunnelUrl();
    this.boundDevices = this._loadBoundDevices();
    this.token = this._loadOrCreateToken();
    this.clients = new Map();
    this._pendingChatWrite = Promise.resolve();
    this._netCache = { at: 0, data: null };
    this._rateBuckets = new Map();
    this._authFailures = new Map();
    this._lastTimelineSig = '';
    this._chatSyncTimer = null;
    this.activeDesktopChatId = '';
    this._screenStreams = new Map();
    this._inputWorker = null;
    this._inputWorkerPending = [];
    this._inputWorkerBuf = '';
    this.laptopActivity = {
      state: 'idle',
      label: 'Idle on laptop',
      detail: '',
      source: '',
      activeApp: '',
      updatedAt: Date.now(),
    };
  }

  _isFaceLocked() {
    return Boolean(this.getFaceLockManager?.()?.isLocked?.());
  }

  _loadTunnelUrl() {
    const envUrl = String(process.env.JASMINE_TUNNEL_URL || '').trim();
    if (envUrl) return normalizeHttpUrl(envUrl) || '';
    try {
      const saved = keyStore.readObject(this.configPath, null);
      if (saved && typeof saved.tunnelUrl === 'string' && saved.tunnelUrl.trim()) {
        return normalizeHttpUrl(saved.tunnelUrl.trim()) || '';
      }
    } catch {}
    return '';
  }

  _tunnelHost() {
    if (!this.tunnelUrl) return '';
    try {
      return new URL(this.tunnelUrl).hostname.toLowerCase();
    } catch {
      return '';
    }
  }

  _extractClientContext(req) {
    const socketIp = normalizeIpLiteral(req?.socket?.remoteAddress || '');
    const cfIpRaw = String(req?.headers?.['cf-connecting-ip'] || '').split(',')[0].trim();
    const cfRay = String(req?.headers?.['cf-ray'] || '').trim();
    const xff = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
    const isProxyOnLoopback = isLoopbackIp(socketIp) && Boolean(cfIpRaw || cfRay || xff);
    const effectiveIp = isProxyOnLoopback
      ? normalizeIpLiteral(cfIpRaw || xff || socketIp) || 'cloudflare-proxy'
      : (socketIp || 'unknown');

    // Host header validation to defeat browser DNS rebinding against 127.0.0.1 / LAN IP
    const rawHostHeader = String(req?.headers?.host || '').trim();
    let hostName = '';
    if (rawHostHeader) {
      try {
        hostName = new URL(`http://${rawHostHeader}`).hostname.replace(/^\[|\]$/g, '').toLowerCase();
      } catch {
        hostName = '';
      }
    }
    const configuredTunnel = this._tunnelHost();
    const machineHost = os.hostname().toLowerCase();
    let hostAllowed = false;
    if (!rawHostHeader) {
      hostAllowed = !isProxyOnLoopback;
    } else if (isProxyOnLoopback) {
      hostAllowed = configuredTunnel
        ? hostName === configuredTunnel
        : /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(hostName);
    } else {
      hostAllowed = isAllowedBridgeRemote(hostName)
        || hostName === machineHost
        || hostName === `${machineHost}.local`
        || (configuredTunnel && hostName === configuredTunnel);
    }

    const cfAccessEmail = String(req?.headers?.['cf-access-authenticated-user-email'] || '').trim().toLowerCase();
    const cfAccessJwt = String(req?.headers?.['cf-access-jwt-assertion'] || '').trim();

    return {
      socketIp,
      effectiveIp,
      isProxyOnLoopback,
      socketAllowed: isAllowedBridgeRemote(socketIp),
      hostAllowed,
      cfAccessEmail,
      hasCfAccessJwt: Boolean(cfAccessJwt),
    };
  }

  _isCfZeroTrustAllowed(ctx) {
    if (!ctx?.isProxyOnLoopback) return true;
    const requireAccess = process.env.JASMINE_CF_ACCESS_REQUIRED === '1';
    if (requireAccess && !ctx.hasCfAccessJwt) {
      return false;
    }
    const ownerEmail = this._getOwnerEmail();
    if (ctx.cfAccessEmail && ownerEmail && ctx.cfAccessEmail !== ownerEmail) {
      return false;
    }
    return true;
  }

  _isAuthLockedOut(effectiveIp) {
    const entry = this._authFailures.get(effectiveIp);
    if (!entry) return false;
    const now = Date.now();
    if (entry.lockedUntil && now < entry.lockedUntil) return true;
    if (now - entry.firstAt > AUTH_FAIL_WINDOW_MS) {
      this._authFailures.delete(effectiveIp);
    }
    return false;
  }

  _recordAuthResult(effectiveIp, ok) {
    if (!effectiveIp) return;
    if (ok) {
      this._authFailures.delete(effectiveIp);
      return;
    }
    const now = Date.now();
    let entry = this._authFailures.get(effectiveIp);
    if (!entry || now - entry.firstAt > AUTH_FAIL_WINDOW_MS) {
      if (this._authFailures.size >= 1000) {
        const oldest = this._authFailures.keys().next().value;
        if (oldest !== undefined) this._authFailures.delete(oldest);
      }
      entry = { firstAt: now, count: 0, lockedUntil: 0 };
      this._authFailures.set(effectiveIp, entry);
    }
    entry.count += 1;
    if (entry.count >= AUTH_FAIL_LIMIT) {
      entry.lockedUntil = now + AUTH_LOCKOUT_MS;
    }
  }

  _checkRateLimit(key, limit = 180, windowMs = 60_000) {
    const now = Date.now();
    const bucket = this._rateBuckets.get(key);
    if (!bucket || now - bucket.start > windowMs) {
      if (this._rateBuckets.size >= 500) {
        for (const [k, v] of this._rateBuckets.entries()) {
          if (now - v.start > windowMs) this._rateBuckets.delete(k);
        }
        if (this._rateBuckets.size >= 1000) {
          const oldestKey = this._rateBuckets.keys().next().value;
          if (oldestKey !== undefined) this._rateBuckets.delete(oldestKey);
        }
      }
      this._rateBuckets.set(key, { start: now, count: 1 });
      return true;
    }
    bucket.count += 1;
    return bucket.count <= limit;
  }

  _allowedShareRoots() {
    const roots = [this.sharedDir];
    if (this.downloadsSharedDir && !roots.includes(this.downloadsSharedDir)) {
      roots.unshift(this.downloadsSharedDir);
    }
    return roots;
  }

  _isAllowedShareFile(targetPath) {
    const resolved = path.resolve(String(targetPath || ''));
    const base = path.basename(resolved).toLowerCase();
    if (/^(mobile_bridge|secret_.*|.*_key|face_?lock|auth|update_config|gemini_preference|google_oauth|google_account|voice_beta|chats)\.json$/i.test(base)
      || /\.(env|pem|key|pfx|p12|kdbx|db|db-wal|db-shm)$/i.test(base)) {
      return false;
    }
    const inExplicitShared = [this.downloadsSharedDir, this.sharedDir]
      .filter(Boolean)
      .some((root) => isPathWithin(path.resolve(root), resolved));
    if (isSensitiveOrSystemPath(resolved, inExplicitShared ? [] : [this.userDataDir], { allowUserAttachments: true })) {
      return false;
    }
    if (this._allowedShareRoots().some((root) => isPathWithin(root, resolved))) {
      return true;
    }
    const cmp = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    return this._explicitSharedFiles.has(cmp);
  }

  _loadEnabled() {
    try {
      const saved = keyStore.readObject(this.configPath, null);
      if (saved && typeof saved.enabled === 'boolean') return saved.enabled;
    } catch {}
    return true;
  }

  _loadOrCreateToken() {
    try {
      const saved = keyStore.readObject(this.configPath, null);
      if (saved && typeof saved.token === 'string' && saved.token.trim().length >= 24) {
        return saved.token.trim();
      }
    } catch {}
    const token = crypto.randomBytes(24).toString('hex');
    this._saveToken(token);
    return token;
  }

  _loadBoundDevices() {
    try {
      const saved = keyStore.readObject(this.configPath, null);
      if (saved && saved.boundDevices && typeof saved.boundDevices === 'object') {
        return { ...saved.boundDevices };
      }
    } catch {}
    return {};
  }

  _getOwnerEmail() {
    try {
      const email = this.getGoogleAuth?.()?.getOwnerEmail?.() || '';
      return String(email).trim().toLowerCase();
    } catch {
      return '';
    }
  }

  _hasValidDeviceSession(deviceId, sessionToken, ownerEmail) {
    const id = String(deviceId || '').trim();
    const sess = String(sessionToken || '').trim();
    const owner = String(ownerEmail || '').trim().toLowerCase();
    if (!id || !sess || !owner) return false;
    const entry = this.boundDevices?.[id];
    if (!entry || typeof entry !== 'object') return false;
    if (String(entry.email || '').trim().toLowerCase() !== owner) return false;
    if (!safeCompareTokens(sess, String(entry.sessionToken || ''))) return false;
    entry.lastSeenAt = Date.now();
    return true;
  }

  _issueDeviceSession(deviceId, ownerEmail, deviceName = 'Android Phone') {
    const id = String(deviceId || '').trim().slice(0, 80) || crypto.randomBytes(12).toString('hex');
    const owner = String(ownerEmail || '').trim().toLowerCase();
    const sessionToken = crypto.randomBytes(32).toString('hex');
    if (!this.boundDevices || typeof this.boundDevices !== 'object') {
      this.boundDevices = {};
    }
    this.boundDevices[id] = {
      email: owner,
      deviceName: String(deviceName || 'Android Phone').slice(0, 80),
      sessionToken,
      boundAt: Date.now(),
      lastSeenAt: Date.now(),
    };
    this._saveToken(this.token, this.enabled);
    return sessionToken;
  }

  revokeDevice(deviceId) {
    const id = String(deviceId || '').trim();
    if (!id || !this.boundDevices?.[id]) return { ok: false, error: 'Device not found' };
    delete this.boundDevices[id];
    this._saveToken(this.token, this.enabled);
    for (const [ws, client] of this.clients.entries()) {
      if (client?.deviceId === id) {
        try {
          ws.send(JSON.stringify({ type: 'device_revoked', reason: 'Removed from laptop.' }));
          ws.close(4003, 'Device revoked');
        } catch {}
        this.clients.delete(ws);
      }
    }
    this._emitStatus();
    return { ok: true };
  }

  revokeAllDeviceSessions(reason = 'account_signed_out') {
    this.boundDevices = {};
    this._saveToken(this.token, this.enabled);
    for (const [ws] of this.clients.entries()) {
      try {
        ws.send(JSON.stringify({ type: 'account_signed_out', reason }));
        ws.close(4003, 'Account signed out');
      } catch {}
    }
    this.clients.clear();
    this._emitStatus();
  }

  _saveToken(token, enabled = this.enabled) {
    try {
      keyStore.writeObject(this.configPath, {
        version: 2,
        updatedAt: Date.now(),
        enabled: Boolean(enabled),
        token,
        ...(this.tunnelUrl ? { tunnelUrl: this.tunnelUrl } : {}),
        boundDevices: this.boundDevices && typeof this.boundDevices === 'object' ? this.boundDevices : {},
      });
    } catch (err) {
      console.warn('[MobileBridge] Failed to persist pairing token:', err.message);
    }
  }

  async setTunnelUrl(rawUrl) {
    const clean = String(rawUrl || '').trim();
    if (!clean) {
      this.tunnelUrl = '';
    } else {
      const normalized = normalizeHttpUrl(clean);
      if (!normalized || !normalized.startsWith('https://')) {
        return { ok: false, error: 'Cloudflare Tunnel URL must use https://' };
      }
      this.tunnelUrl = normalized.replace(/\/+$/, '');
    }
    // Pairing QR and status must reflect a saved, changed or removed tunnel
    // immediately, even when the previous LAN-only snapshot is still fresh.
    this._netCache = { at: 0, data: null };
    this._saveToken(this.token, this.enabled);
    this._emitStatus();
    return await this.getStatusSnapshot({ includeQr: true });
  }

  async setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    this._saveToken(this.token, this.enabled);
    if (this.enabled) {
      return await this.start();
    }
    await this.shutdown();
    this._emitStatus();
    return await this.getStatusSnapshot({ includeQr: true });
  }

  regenerateToken() {
    this.token = crypto.randomBytes(24).toString('hex');
    this.boundDevices = {};
    this._saveToken(this.token);
    for (const [ws] of this.clients.entries()) {
      try {
        ws.send(JSON.stringify({ type: 'token_revoked' }));
        ws.close(4003, 'Token regenerated');
      } catch {}
    }
    this.clients.clear();
    this._emitStatus();
    return this.getStatusSnapshot();
  }

  async start() {
    if (this.server && this.status === 'live') return this.getStatusSnapshot();
    this.status = 'starting';
    this.error = null;

    await new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this._trackedHttp(req, res));
      const onError = (err) => {
        this.status = 'error';
        this.error = ['EADDRINUSE', 'EACCES'].includes(err?.code)
          ? 'Jasmine Remote could not use port ' + DEFAULT_BRIDGE_PORT + '. Check the port and retry.'
          : err?.message || String(err);
        reject(err);
      };

      server.on('error', onError);
      server.once('listening', () => {
        server.off('error', onError);
        server.on('error', (err) => console.error('[MobileBridge] HTTP error:', err.message));
        this.server = server;
        this.port = server.address().port;
        this.wss = this._attachWss(server);
        this.status = 'live';
        console.log(`[MobileBridge] Listening on port ${this.port}`);
        resolve();
      });
      server.listen(DEFAULT_BRIDGE_PORT, '0.0.0.0');
    });

    await this._tryStartHttps().catch((err) => {
      console.warn('[MobileBridge] Optional HTTPS server skipped:', err?.message || err);
    });
    await this.getNetworkInfo(true).catch(() => null);
    this._emitStatus();
    return this.getStatusSnapshot();
  }

  _attachWss(httpOrHttpsServer) {
    const wss = new WebSocketServer({
      server: httpOrHttpsServer,
      path: '/ws',
      maxPayload: MAX_WS_PAYLOAD_BYTES,
      verifyClient: ({ req, origin }, cb) => {
        const ctx = this._extractClientContext(req);
        if (!ctx.socketAllowed) {
          cb(false, 403, 'Forbidden client IP');
          return;
        }
        if (!ctx.hostAllowed || !this._isCfZeroTrustAllowed(ctx)) {
          cb(false, 403, 'Forbidden Host or Cloudflare Zero Trust check');
          return;
        }
        if (this._isAuthLockedOut(ctx.effectiveIp)) {
          cb(false, 429, 'Too many failed authentication attempts');
          return;
        }
        if (origin && !isAllowedBridgeOrigin(origin, this._tunnelHost())) {
          cb(false, 403, 'Forbidden origin');
          return;
        }
        cb(true);
      },
    });
    wss.on('connection', (ws, req) => this._handleWsConnection(ws, req));
    return wss;
  }

  async _tryStartHttps() {
    const { lanIp } = detectInterfaces();
    const identity = ensureTlsIdentity(this.tlsDir, lanIp);
    if (!identity?.cert || !identity?.key) return;
    this.certFingerprint = identity.fingerprint256 || '';
    const preferredHttpsPort = (this.port || DEFAULT_BRIDGE_PORT) + 2;
    const tryListen = (portToTry) => new Promise((resolve) => {
      const s = https.createServer({ cert: identity.cert, key: identity.key }, (req, res) => this._trackedHttp(req, res));
      s.once('error', () => resolve(null));
      s.listen(portToTry, '0.0.0.0', () => resolve(s));
    });
    const srv = (await tryListen(preferredHttpsPort)) || (await tryListen(0));
    if (srv) {
      this.httpsServer = srv;
      this.httpsPort = srv.address().port;
      this.httpsWss = this._attachWss(srv);
      console.log(`[MobileBridge] Pinned LAN HTTPS/WSS bridge active on port ${this.httpsPort}`);
    }
  }

  async shutdown() {
    this.status = 'stopped';
    this._stopAllScreenStreams();
    this._killInputWorker();
    for (const [ws] of this.clients.entries()) {
      try {
        ws.send(JSON.stringify({ type: 'server_shutdown' }));
        ws.close(1001, 'Server shutting down');
      } catch {}
    }
    this.clients.clear();
    try { this.wss?.close?.(); } catch {}
    try { this.httpsWss?.close?.(); } catch {}
    this.wss = null;
    this.httpsWss = null;
    const closeSrv = (srv) => new Promise((resolve) => {
      if (!srv) { resolve(); return; }
      try { srv.close(() => resolve()); } catch { resolve(); }
    });
    await Promise.all([closeSrv(this.server), closeSrv(this.httpsServer)]);
    this.server = null;
    this.httpsServer = null;
    this.httpsPort = 0;
    this.certFingerprint = '';
  }

  async getNetworkInfo(force = false) {
    const now = Date.now();
    if (!force && this._netCache.data && now - this._netCache.at < NETWORK_CACHE_MS) {
      return this._netCache.data;
    }

    const { lanIp, warpIfaceIp } = detectInterfaces();
    const cf = await checkCloudflaredStatus();
    const tunnelHost = this._tunnelHost();

    const data = {
      lanIp,
      tailscaleIp: warpIfaceIp || '',
      tailscaleDns: tunnelHost || '',
      tailscaleRunning: Boolean(cf.running || warpIfaceIp),
      cloudflareRunning: Boolean(cf.running),
      cloudflareState: cf.state,
      tunnelUrl: this.tunnelUrl || '',
      tunnelHost,
      backendState: cf.running ? 'Cloudflare Tunnel Active' : cf.state,
      peers: [],
      hostName: os.hostname(),
    };
    this._netCache = { at: now, data };
    return data;
  }

  _buildPairingUrls(netInfo) {
    const tunnelHost = netInfo.tunnelHost || '';
    const lanHost = netInfo.lanIp || '';
    const pairingHost = tunnelHost || lanHost;
    const primaryHost = lanHost || '127.0.0.1';
    const port = this.port || DEFAULT_BRIDGE_PORT;
    const query = new URLSearchParams({
      token: this.token,
      port: String(tunnelHost ? 443 : (this.httpsPort || port)),
      host: netInfo.hostName || os.hostname(),
    });
    if (lanHost) {
      query.set('lan', lanHost);
      query.set('lanPort', String(port));
    }
    if (this.httpsPort > 0 && this.certFingerprint) {
      query.set('lanTls', String(this.httpsPort));
      query.set('fp', this.certFingerprint);
    }
    if (tunnelHost) {
      query.set('cf', tunnelHost);
      query.set('tls', '1');
    }

    const base = tunnelHost
      ? `https://${tunnelHost}`
      : (this.httpsPort > 0 ? `https://${primaryHost}:${this.httpsPort}` : `http://${primaryHost}:${port}`);
    const httpsHost = tunnelHost || primaryHost;
    const httpsUrl = tunnelHost
      ? `https://${tunnelHost}/remote`
      : (this.httpsPort ? `https://${httpsHost}:${this.httpsPort}/remote` : '');
    const wsUrl = tunnelHost
      ? `wss://${tunnelHost}/ws`
      : (this.httpsPort > 0 ? `wss://${primaryHost}:${this.httpsPort}/ws` : `ws://${primaryHost}:${port}/ws`);
    const remoteEntryUrl = httpsUrl || (pairingHost ? `http://${pairingHost}:${port}/remote` : '');
    const webPayload = Buffer.from(JSON.stringify({
      v: 1,
      token: this.token,
      host: netInfo.hostName || os.hostname(),
      ...(tunnelHost ? { cf: tunnelHost } : {}),
      ...(lanHost ? { lan: lanHost, lanPort: port } : {}),
      ...(this.httpsPort > 0 ? { lanTls: this.httpsPort } : {}),
    }), 'utf8').toString('base64url');
    return {
      baseUrl: base,
      pairUrl: pairingHost ? `jasmine://pair?${query.toString()}` : '',
      webPairUrl: pairingHost && remoteEntryUrl ? `${remoteEntryUrl}#pair=${webPayload}` : '',
      apkUrl: `${base}/download/jasmine-mobile.apk`,
      wsUrl,
      httpsUrl,
    };
  }

  async getStatusSnapshot({ includeQr = true } = {}) {
    const net = await this.getNetworkInfo().catch(() => ({
      lanIp: '', tailscaleIp: '', tailscaleDns: '', tailscaleRunning: false, backendState: 'Unknown', peers: [], hostName: os.hostname(),
    }));
    const urls = this._buildPairingUrls(net);
    if (this.status !== 'live') {
      urls.pairUrl = '';
      urls.webPairUrl = '';
    }
    const apkPath = resolveApkPath();
    const phones = Array.from(this.clients.values()).map((c) => ({
      id: c.id,
      deviceName: c.deviceName,
      platform: c.platform,
      connectedAt: c.connectedAt,
      lastSeen: c.lastSeen,
      battery: c.battery,
      isCharging: c.isCharging,
      networkType: c.networkType,
      bluetoothAudio: c.bluetoothAudio,
      bluetoothDevice: c.bluetoothDevice,
    }));

    const qrTarget = urls.webPairUrl || urls.pairUrl;
    let qrDataUrl = '';
    if (includeQr && this.status === 'live' && qrTarget) {
      try {
        qrDataUrl = await QRCode.toDataURL(qrTarget, {
          width: 240,
          margin: 2,
          color: { dark: '#000000', light: '#ffffff' },
        });
      } catch {}
    }

    const pairedDevices = Object.entries(this.boundDevices || {})
      .filter(([, v]) => v && typeof v === 'object')
      .map(([id, v]) => ({
        id,
        deviceName: String(v.deviceName || 'Mobile Device'),
        boundAt: v.boundAt || 0,
        lastSeenAt: v.lastSeenAt || 0,
      }))
      .sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));

    return {
      ok: true,
      enabled: this.enabled,
      status: this.status,
      error: this.error,
      port: this.port,
      httpsPort: this.httpsPort || 0,
      certFingerprint: this.certFingerprint || '',
      hostName: net.hostName,
      lanIp: net.lanIp,
      tailscaleIp: net.tailscaleIp,
      tailscaleRunning: net.tailscaleRunning,
      cloudflareRunning: Boolean(net.cloudflareRunning),
      cloudflareState: net.cloudflareState || 'Unknown',
      tunnelUrl: net.tunnelUrl || '',
      backendState: net.backendState,
      peers: net.peers,
      token: this.token,
      ...urls,
      qrDataUrl,
      pairedDevices,
      apkAvailable: Boolean(apkPath),
      apkPath: apkPath || '',
      phoneConnected: phones.length > 0,
      connectedPhones: phones,
      activeModel: getSelectedGeminiModel({
        userDataDir: this.userDataDir,
        voiceBetaManager: this.getVoiceBetaManager(),
      }),
      voiceProfile: this._resolveDesktopVoiceProfile(),
    };
  }

  setCapabilityRegistry(registry) {
    this._capabilityRegistry = registry || null;
  }

  setPrivacyShield(shield) {
    this._privacyShield = shield || null;
  }

  setPermissionManager(manager) {
    this._permissionManager = manager || null;
  }

  _emitStatus() {
    try { this._capabilityRegistry?.invalidate?.('mobile_bridge_status'); } catch {}
    const win = this.getMainWindow();
    if (!win || win.isDestroyed()) return;
    try {
      const wc = win.webContents;
      if (!wc || wc.isDestroyed() || wc.isCrashed()) return;
      this.getStatusSnapshot({ includeQr: false }).then((snap) => {
        try {
          if (!win.isDestroyed() && !wc.isDestroyed() && !wc.isCrashed()) {
            wc.send('mobile-bridge:status', snap);
          }
        } catch {}
      }).catch(() => {});
    } catch {}
  }

  _extractToken(reqUrl, reqHeaders) {
    const auth = reqHeaders?.authorization;
    if (typeof auth === 'string' && /^Bearer\s+/i.test(auth)) {
      return auth.replace(/^Bearer\s+/i, '').trim();
    }
    const hTok = reqHeaders?.['x-jasmine-token'];
    if (typeof hTok === 'string' && hTok.trim()) return hTok.trim();
    try {
      const parsed = new URL(reqUrl || '/', 'http://127.0.0.1');
      const qTok = parsed.searchParams.get('token');
      if (qTok) return qTok.trim();
    } catch {}
    return '';
  }

  _isAuthorized(reqUrl, reqHeaders) {
    return safeCompareTokens(this._extractToken(reqUrl, reqHeaders), this.token);
  }

  async _readJsonBody(req) {
    return new Promise((resolve, reject) => {
      let total = 0;
      const chunks = [];
      req.on('data', (chunk) => {
        total += chunk.length;
        if (total > MAX_JSON_BODY_BYTES) {
          reject(new Error('Request body too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        try {
          const raw = Buffer.concat(chunks).toString('utf8').trim();
          resolve(raw ? JSON.parse(raw) : {});
        } catch {
          reject(new Error('Invalid JSON payload'));
        }
      });
      req.on('error', reject);
    });
  }

  async _readRawBody(req, maxBytes = MAX_UPLOAD_RAW_BYTES) {
    return new Promise((resolve, reject) => {
      let total = 0;
      const chunks = [];
      req.on('data', (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          reject(new Error(`File exceeds ${Math.round(maxBytes / (1024 * 1024))} MB upload limit.`));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  _sendJson(res, statusCode, body, req = null) {
    const payload = JSON.stringify(body);
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    };
    const origin = req?.headers?.origin;
    if (origin && isAllowedBridgeOrigin(origin, this._tunnelHost())) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-Jasmine-Token, X-Jasmine-Device, X-Jasmine-Session, X-File-Name';
      headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
      headers.Vary = 'Origin';
    }
    res.writeHead(statusCode, headers);
    res.end(payload);
  }

  _trackedHttp(req, res) {
    this._activeHttp = (this._activeHttp || 0)+1;
    let released=false;
    const release=()=>{if(!released){released=true;this._activeHttp--;}};
    res.once('finish',release);
    res.once('close',release);
    return this._handleHttp(req,res);
  }

  async _handleHttp(req, res) {
    const ctx = this._extractClientContext(req);
    if (!ctx.socketAllowed) {
      this._sendJson(res, 403, { ok: false, error: 'Forbidden: non-local/non-Cloudflare client blocked' }, req);
      return;
    }
    if (!ctx.hostAllowed || !this._isCfZeroTrustAllowed(ctx)) {
      this._sendJson(res, 403, { ok: false, error: 'Forbidden: invalid Host or Cloudflare Zero Trust check' }, req);
      return;
    }

    let urlObj;
    let pathname = '/';
    try {
      urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      pathname = decodeURIComponent(urlObj.pathname);
    } catch {
      this._sendJson(res, 400, { ok: false, error: 'Malformed request URL' }, req);
      return;
    }

    if (req.method === 'OPTIONS') {
      const origin = req.headers?.origin;
      const headers = {
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Jasmine-Token, X-Jasmine-Device, X-Jasmine-Session, X-File-Name',
      };
      if (origin && isAllowedBridgeOrigin(origin, this._tunnelHost())) {
        headers['Access-Control-Allow-Origin'] = origin;
        headers.Vary = 'Origin';
      }
      res.writeHead(204, headers);
      res.end();
      return;
    }

    if (pathname === '/health') {
      let version = '3.1.25';
      try { version = this.app?.getVersion?.() || require('../../package.json').version; } catch {}
      this._sendJson(res, 200, {
        ok: true,
        service: 'jasmine-mobile-bridge',
        version,
        locked: this._isFaceLocked(),
      }, req);
      return;
    }

    if (pathname.startsWith('/api/') || pathname === '/download/jasmine-mobile.apk') {
      if (!this._checkRateLimit(`http:${ctx.effectiveIp}`, 240, 60_000)) {
        this._sendJson(res, 429, { ok: false, error: 'Too many requests. Slow down.' }, req);
        return;
      }
      if (this._isAuthLockedOut(ctx.effectiveIp)) {
        this._sendJson(res, 429, { ok: false, error: 'Too many failed token attempts. Locked out temporarily.' }, req);
        return;
      }
      if (!this._isAuthorized(req.url, req.headers)) {
        this._recordAuthResult(ctx.effectiveIp, false);
        this._sendJson(res, 401, { ok: false, error: 'Unauthorized: invalid or missing pairing token' }, req);
        return;
      }
      if (pathname.startsWith('/api/')) {
        const ownerEmail = this._getOwnerEmail();
        if (this.getGoogleAuth?.()) {
          if (!ownerEmail) {
            this._sendJson(res, 401, {
              ok: false,
              code: 'desktop_signin_required',
              error: 'Sign in with Google on Desktop first.',
            }, req);
            return;
          }
          const reqDeviceId = String(req.headers['x-jasmine-device'] || '').trim();
          const reqSession = String(req.headers['x-jasmine-session'] || '').trim();
          if (!this._hasValidDeviceSession(reqDeviceId, reqSession, ownerEmail)) {
            this._sendJson(res, 401, {
              ok: false,
              code: 'google_signin_required',
              error: 'Google account verification required. Reconnect from Mobile app.',
            }, req);
            return;
          }
        }
      }
      this._recordAuthResult(ctx.effectiveIp, true);

      if (pathname === '/download/jasmine-mobile.apk') {
        const apkPath = resolveApkPath();
        if (!apkPath) {
          this._sendJson(res, 404, { ok: false, error: 'Android APK not built yet' }, req);
          return;
        }
        const stat = fs.statSync(apkPath);
        res.writeHead(200, {
          'Content-Type': 'application/vnd.android.package-archive',
          'Content-Length': stat.size,
          'Content-Disposition': 'attachment; filename="Jasmine-Mobile.apk"',
          'Cache-Control': 'no-cache',
        });
        const stream = fs.createReadStream(apkPath);
        stream.on('error', () => { try { res.destroy(); } catch {} });
        res.on('close', () => { try { stream.destroy(); } catch {} });
        stream.pipe(res);
        return;
      }

      if (this._isFaceLocked()) {
        this._sendJson(res, 423, { ok: false, error: 'Jasmine is locked on the laptop right now.', locked: true }, req);
        return;
      }

      if (pathname === '/api/info') {
        const snap = await this.getStatusSnapshot({ includeQr: false });
        const stats = await this._getLaptopStats().catch(() => null);
        this._sendJson(res, 200, {
          ok: true,
          status: snap.status,
          port: snap.port,
          hostName: snap.hostName,
          activeModel: snap.activeModel,
          activity: this._getLaptopActivitySnapshot(),
          stats,
        }, req);
        return;
      }

      if (pathname === '/api/screenshot') {
        try {
          const shot = await this._captureScreenshot();
          this._sendJson(res, 200, { ok: true, ...shot }, req);
        } catch (err) {
          this._sendJson(res, 500, { ok: false, error: err.message }, req);
        }
        return;
      }

      if (pathname === '/api/chats' && req.method === 'GET') {
        const history = await this._phoneHistory();
        this._sendJson(res, 200, { ok: true, ...history }, req);
        return;
      }

      if (pathname === '/api/notes-tasks' && req.method === 'GET') {
        this._sendJson(res, 200, {
          ok: true,
          notes: readJsonSafe(this.paths.getNotesPath(), []).slice(0, 50),
          tasks: readJsonSafe(this.paths.getTasksPath(), []).slice(0, 50),
        }, req);
        return;
      }

      if (pathname === '/api/reminders' && req.method === 'GET') {
        const svc = this.getReminderService?.();
        this._sendJson(res, 200, svc ? svc.list({ includeCompleted: false }) : { ok: true, reminders: [] }, req);
        return;
      }

      if (pathname === '/api/clipboard' && req.method === 'GET') {
        this._sendJson(res, 200, await this._runPcAction('clipboard_get', {}), req);
        return;
      }

      if (pathname === '/api/files' && req.method === 'GET') {
        const folder = urlObj.searchParams.get('folder') || 'shared';
        this._sendJson(res, 200, await this._listSharedFiles(folder), req);
        return;
      }

      if (pathname === '/api/files/download' && req.method === 'GET') {
        const filePath = urlObj.searchParams.get('path') || '';
        if (!filePath || !this._isAllowedShareFile(filePath)) {
          this._sendJson(res, 403, { ok: false, error: 'File path is outside permitted folders or restricted.' }, req);
          return;
        }
        fs.stat(filePath, (err, stat) => {
          if (err || !stat.isFile()) {
            this._sendJson(res, 404, { ok: false, error: 'File not found' }, req);
            return;
          }
          if (stat.size > 50 * 1024 * 1024) {
            this._sendJson(res, 413, { ok: false, error: 'File exceeds 50 MB download limit' }, req);
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': stat.size,
            'Content-Disposition': `attachment; filename="${sanitizeUploadFilename(path.basename(filePath))}"`,
            'Cache-Control': 'no-store',
          });
          const stream = fs.createReadStream(filePath);
          stream.on('error', () => { try { res.destroy(); } catch {} });
          res.on('close', () => { try { stream.destroy(); } catch {} });
          stream.pipe(res);
        });
        return;
      }

      if (pathname === '/api/files/upload' && req.method === 'POST') {
        try {
          const contentType = String(req.headers['content-type'] || '').toLowerCase();
          let result;
          if (contentType.includes('application/octet-stream')) {
            const rawHeaderName = String(req.headers['x-file-name'] || urlObj.searchParams.get('name') || 'upload.bin');
            let decodedName = rawHeaderName;
            try { decodedName = decodeURIComponent(rawHeaderName); } catch {}
            const buf = await this._readRawBody(req, MAX_UPLOAD_RAW_BYTES);
            result = await this._saveUploadedBuffer(decodedName, buf);
          } else {
            const body = await this._readJsonBody(req);
            result = await this._saveUploadedFile(body.name, body.base64);
          }
          this._sendJson(res, result.ok ? 200 : 400, result, req);
        } catch (err) {
          this._sendJson(res, 400, { ok: false, error: err.message }, req);
        }
        return;
      }

      if (pathname === '/api/chat' && req.method === 'POST') {
        try {
          const body = await this._readJsonBody(req);
          const expectedId = body.chatId || this.activeDesktopChatId;
          const revision = body.revision ?? (this._workspaceRevision || 0);
          const text = String(body.text || body.message || '').trim();
          const audioBase64 = String(body.audioBase64 || '').trim();
          if (!text && !audioBase64) {
            this._sendJson(res, 400, { ok: false, error: 'Message is empty' }, req);
            return;
          }
          if (audioBase64) {
            const failure = await this._checkMobileSpeaker(audioBase64, normalizeAudioMime(body.audioMimeType));
            if (failure) {
              this._sendJson(res, 403, { ok: false, error: failure }, req);
              return;
            }
          }

          const turnId = `m-${crypto.randomUUID()}`;
          const {context:history,project,chatId} = await this._beginSyncedUserTurn(turnId, audioBase64 ? '[Voice message from mobile...]' : text, expectedId, revision, body.organizationRevision);
          const reply = await this._runGeminiChat({
            text,
            audioBase64,
            audioMimeType: body.audioMimeType || 'audio/mp4',
            model: body.model || '',
            wantAudio: Boolean(body.wantAudio),
            history, project,
          });
          if (reply.ok) {
            const userLine = audioBase64 ? (reply.transcript || text || '[Voice message]') : text;
            const saved = await this._finishSyncedAssistantTurn(turnId, {
              userText: userLine, aiText: reply.text, toolsUsed: reply.toolsUsed || [],
            });
            if (!saved) {
              this._sendJson(res, 409, { ok: false, error: 'The original message is no longer available.' }, req);
              return;
            }
          }
          this._sendJson(res, 200, {...reply,chatId,messageId:turnId+'-a'}, req);
        } catch (err) {
          this._sendJson(res, 400, { ok: false, error: err.message }, req);
        }
        return;
      }

      if (pathname === '/api/pc-action' && req.method === 'POST') {
        try {
          const body = await this._readJsonBody(req);
          const result = await this._runPcAction(body.action, body.payload || {});
          this._sendJson(res, 200, result, req);
        } catch (err) {
          this._sendJson(res, 400, { ok: false, error: err.message }, req);
        }
        return;
      }

      this._sendJson(res, 404, { ok: false, error: 'Unknown API endpoint' }, req);
      return;
    }

    const rel = (pathname === '/' || pathname === '/remote' || pathname === '/remote/')
      ? 'index.html'
      : (pathname.startsWith('/remote/')
        ? pathname.slice('/remote/'.length)
        : pathname.replace(/^\/+/, ''));
    const pwaRoot = path.resolve(this.pwaDir);
    const resolved = path.resolve(pwaRoot, rel);
    if (!isPathWithin(pwaRoot, resolved)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.stat(resolved, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': resolved.endsWith('sw.js') ? 'no-cache, no-store, must-revalidate' : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Permissions-Policy': 'microphone=(self), camera=(self)',
      });
      const stream = fs.createReadStream(resolved);
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      stream.pipe(res);
    });
  }

  _handleWsConnection(ws, req) {
    const ctx = this._extractClientContext(req);
    if (!ctx.socketAllowed || !ctx.hostAllowed) {
      try { ws.close(4003, 'Forbidden client IP or Host'); } catch {}
      return;
    }
    if (this._isAuthLockedOut(ctx.effectiveIp)) {
      try { ws.close(4003, 'Too many failed auth attempts'); } catch {}
      return;
    }
    const remoteIp = ctx.effectiveIp;
    const clientId = crypto.randomBytes(8).toString('hex');
    const googleAuth = this.getGoogleAuth?.();
    const hasInitialToken = !googleAuth && Boolean(this._extractToken(req.url, req.headers));
    const urlAuthed = hasInitialToken && this._isAuthorized(req.url, req.headers);
    if (hasInitialToken) this._recordAuthResult(remoteIp, urlAuthed);

    const client = {
      id: clientId,
      deviceId: '',
      email: '',
      deviceName: 'Mobile Device',
      platform: 'android',
      connectedAt: Date.now(),
      lastSeen: Date.now(),
      battery: null,
      isCharging: null,
      networkType: 'unknown',
      bluetoothAudio: false,
      bluetoothDevice: '',
      authed: urlAuthed,
    };

    const send = (msg) => {
      if (ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify(msg)); } catch {}
      }
    };

    const registerClient = async ({ ownerEmail = '', deviceSession = '' } = {}) => {
      const synced = this._isFaceLocked() ? {} : await this._phoneHistory().catch(() => ({}));
      const locked = this._isFaceLocked();
      this.clients.set(ws, client);
      this._emitStatus();
      send({
        type: 'authenticated',
        success: true,
        clientId,
        hostName: os.hostname(),
        locked,
        ...(ownerEmail ? { ownerEmail } : {}),
        ...(deviceSession ? { deviceSession } : {}),
        model: getSelectedGeminiModel({
          userDataDir: this.userDataDir,
          voiceBetaManager: this.getVoiceBetaManager(),
        }),
        apkAvailable: Boolean(resolveApkPath()),
        ...(locked ? {} : {
          history: synced.messages || [], workspace: synced.workspace,
          activity: this._getLaptopActivitySnapshot(),
        }),
      });
    };

    if (urlAuthed) {
      registerClient();
    }

    const authTimer = !urlAuthed
      ? setTimeout(() => {
        if (!client.authed) {
          send({ type: 'authenticated', success: false, code: 'auth_timeout', error: 'Authentication timeout' });
          try { ws.close(4001, 'Auth timeout'); } catch {}
        }
      }, AUTH_TIMEOUT_MS)
      : null;
    authTimer?.unref?.();

    ws.on('message', async (raw) => {
      this._activeCommands = (this._activeCommands||0)+1;
      try {
      client.lastSeen = Date.now();
      let msg;
      try {
        msg = JSON.parse(Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw));
      } catch {
        send({ type: 'error', error: 'Malformed JSON' });
        return;
      }
      const isFastInput = msg?.type === 'pc_action' && /^screen_/.test(String(msg?.action || ''));
      const isStreamCtl = msg?.type === 'screen_stream_start' || msg?.type === 'screen_stream_stop' || msg?.type === 'screen_stream_config' || msg?.type === 'ping';
      const limit = (isFastInput || isStreamCtl) ? 2400 : 180;
      const bucketKey = (isFastInput || isStreamCtl) ? `ws-fast:${remoteIp}` : `ws:${remoteIp}`;
      if (!this._checkRateLimit(bucketKey, limit, 60_000)) {
        if (!isFastInput) send({ type: 'error', error: 'Rate limit exceeded. Please pause briefly.' });
        return;
      }

      if (!client.authed) {
        if (this._isAuthLockedOut(remoteIp)) {
          send({ type: 'authenticated', success: false, code: 'locked_out', error: 'Too many failed authentication attempts' });
          try { ws.close(4003, 'Locked out'); } catch {}
          return;
        }
        if (msg.type !== 'auth' || !safeCompareTokens(msg.token, this.token)) {
          this._recordAuthResult(remoteIp, false);
          send({ type: 'authenticated', success: false, code: 'invalid_token', error: 'Invalid pairing token' });
          try { ws.close(4001, 'Invalid token'); } catch {}
          return;
        }

        if (client.authStarted) return;
        client.authStarted = true;
        const activeGoogleAuth = this.getGoogleAuth?.();
        if (msg.pairingCode && !activeGoogleAuth) {
          send({ type: 'authenticated', success: false, code: 'desktop_signin_required',
            error: 'Unlock Jasmine and sign in on your laptop before pairing.' });
          ws.close(4002, 'Desktop sign-in required');
          return;
        }
        let ownerEmail = '';
        let issuedSession = '';

        if (activeGoogleAuth) {
          ownerEmail = this._getOwnerEmail();
          const deviceId = String(msg.deviceId || '').trim().slice(0, 80);
          const deviceSession = String(msg.deviceSession || '').trim();
          const googleIdToken = String(msg.googleIdToken || '').trim();
          const deviceName = String(msg.deviceName || (msg.platform === 'web' ? 'Mobile Browser' : 'Android Phone')).trim().slice(0, 80);

          if (!ownerEmail) {
            // Desktop is on the first-time Google Sign-In screen: support 1-tap mobile approval!
            if (googleIdToken) {
              const submitted = await activeGoogleAuth.submitMobileApprovalCandidate({
                idToken: googleIdToken,
                deviceName,
              });
              if (submitted?.ok) {
                if (authTimer) clearTimeout(authTimer);
                send({
                  type: 'authenticated',
                  success: false,
                  code: 'desktop_approval_pending',
                  pendingEmail: submitted.email,
                  error: `Check your laptop and click "Approve & Sign In" for ${submitted.email}, then tap Retry.`,
                });
                try { ws.close(4002, 'Desktop approval pending'); } catch {}
                return;
              }
              send({
                type: 'authenticated',
                success: false,
                code: 'google_signin_required',
                error: submitted?.error || 'Sign in with Google on your phone first.',
              });
              try { ws.close(4001, 'Google sign-in required'); } catch {}
              return;
            }
            send({
              type: 'authenticated',
              success: false,
              code: 'desktop_signin_required',
              error: 'Sign in with Google on your phone first, then approve on your laptop.',
            });
            try { ws.close(4002, 'Desktop sign-in required'); } catch {}
            return;
          }

          // Desktop IS signed into Google: allow either persistent deviceSession OR fresh Google ID token
          if (deviceId && deviceSession && this._hasValidDeviceSession(deviceId, deviceSession, ownerEmail)) {
            client.deviceId = deviceId;
            client.email = ownerEmail;
          } else if (msg.pairingCode && !googleIdToken && !deviceSession) {
            if (authTimer) clearTimeout(authTimer);
            const approved = await approvePhone(this, ws, deviceId, msg.pairingCode, ownerEmail, msg.token);
            if (!approved || ws.readyState !== WebSocket.OPEN ||
                this._getOwnerEmail() !== ownerEmail || this._isFaceLocked() ||
                !safeCompareTokens(msg.token, this.token)) {
              send({ type: 'authenticated', success: false, code: 'phone_not_approved',
                error: 'Laptop approval declined, busy or expired. Unlock Jasmine and try again.' });
              try { ws.close(4003, 'Phone not approved'); } catch {}
              return;
            }
            issuedSession = this._issueDeviceSession(deviceId, ownerEmail, deviceName);
            client.deviceId = deviceId;
            client.email = ownerEmail;
          } else if (googleIdToken) {
            const verified = await activeGoogleAuth.verifyGoogleIdToken(googleIdToken);
            if (!verified?.ok) {
              send({
                type: 'authenticated',
                success: false,
                code: 'google_signin_required',
                ownerEmail,
                error: verified?.error || 'Google session expired. Tap Sign in with Google.',
              });
              try { ws.close(4001, 'Google token invalid'); } catch {}
              return;
            }
            if (verified.email !== ownerEmail) {
              send({
                type: 'authenticated',
                success: false,
                code: 'account_mismatch',
                ownerEmail,
                mobileEmail: verified.email,
                error: `Google account mismatch! Laptop uses ${ownerEmail}, phone signed in with ${verified.email}. Use the same Google account.`,
              });
              try { ws.close(4003, 'Google account mismatch'); } catch {}
              return;
            }
            const resolvedDeviceId = deviceId || clientId;
            issuedSession = this._issueDeviceSession(resolvedDeviceId, ownerEmail, deviceName);
            client.deviceId = resolvedDeviceId;
            client.email = ownerEmail;
          } else {
            send({
              type: 'authenticated',
              success: false,
              code: 'google_signin_required',
              ownerEmail,
              error: `Sign in with Google (${ownerEmail}) on your phone once to link with this laptop.`,
            });
            try { ws.close(4001, 'Google sign-in required'); } catch {}
            return;
          }
        }

        this._recordAuthResult(remoteIp, true);
        client.authed = true;
        if (authTimer) clearTimeout(authTimer);
        this._applyTelemetry(client, msg);
        await registerClient({ ownerEmail, deviceSession: issuedSession });
        return;
      }

      if (msg.type !== 'ping' && msg.type !== 'phone_telemetry' && this._isFaceLocked()) {
        send({ type: 'error', id: msg.id || null, error: 'Jasmine is locked on the laptop right now.', locked: true });
        return;
      }

      try {
        switch (msg.type) {
          case 'ping':
            send({ type: 'pong', at: Date.now() });
            break;
          case 'phone_telemetry':
            this._applyTelemetry(client, msg);
            this._emitStatus();
            break;
          case 'get_history': {
            const history = await this._phoneHistory();
            if (!this._isFaceLocked()) send({ type: 'chat_history', ...history });
            break;
          }
          case 'get_activity': {
            if (!this._isFaceLocked()) send({ type: 'laptop_activity', activity: this._getLaptopActivitySnapshot() });
            break;
          }
          case 'clear_history':
            if (msg.chatId && msg.chatId !== MOBILE_CHAT_ID) throw Error('Only the mobile shared thread can be cleared.');
            await this._clearSyncedChatMessages();
            this._scheduleChatSyncPush();
            break;
          case 'chat':
            await this._handleWsChat(send, msg, ws);
            break;
          case 'voice_audio':
            await this._handleWsVoice(send, msg);
            break;
          case 'screen_stream_start':
            this._startScreenStream(ws, client, msg);
            break;
          case 'screen_stream_config':
            this._updateScreenStream(ws, msg);
            break;
          case 'screen_stream_stop':
            this._stopScreenStream(ws);
            break;
          case 'pc_action': {
            const result = await this._runPcAction(msg.action, msg.payload || {}, send);
            if (!msg.noAck) {
              send({ ...result, itemId:result?.id, type: 'pc_action_result', id: msg.id || null, action: msg.action });
            }
            break;
          }
          default:
            send({ type: 'error', id: msg.id || null, error: `Unknown message type: ${msg.type}` });
        }
      } catch (err) {
        send({ type: 'error', id: msg.id || null, error: friendlyGeminiBridgeError(err) });
      }
      } finally {this._activeCommands--;}
    });

    ws.on('close', () => {
      if (authTimer) clearTimeout(authTimer);
      this._stopScreenStream(ws);
      if (this._pendingLiveMobileTurn?.socket === ws) this.cancelLiveMobileTurn('Phone disconnected.');
      if (this.clients.delete(ws)) this._emitStatus();
    });

    ws.on('error', () => {
      if (authTimer) clearTimeout(authTimer);
      this._stopScreenStream(ws);
      if (this._pendingLiveMobileTurn?.socket === ws) this.cancelLiveMobileTurn('Phone disconnected.');
      if (this.clients.delete(ws)) this._emitStatus();
    });
  }

  _applyTelemetry(client, msg) {
    if (typeof msg.deviceName === 'string' && msg.deviceName.trim()) client.deviceName = msg.deviceName.trim().slice(0, 64);
    if (typeof msg.platform === 'string' && msg.platform.trim()) client.platform = msg.platform.trim().slice(0, 32);
    if (typeof msg.battery === 'number') client.battery = msg.battery;
    if (typeof msg.isCharging === 'boolean') client.isCharging = msg.isCharging;
    if (typeof msg.networkType === 'string') client.networkType = msg.networkType.slice(0, 32);
    if (typeof msg.bluetoothAudio === 'boolean') client.bluetoothAudio = msg.bluetoothAudio;
    if (typeof msg.bluetoothDevice === 'string') client.bluetoothDevice = msg.bluetoothDevice.trim().slice(0, 80);
  }

  pushToPhones(payload) {
    if (this._isFaceLocked()) return { ok: false, sent: 0 };
    let sent = 0;
    const raw = JSON.stringify({ ...payload, at: Date.now() });
    for (const [ws, c] of this.clients.entries()) {
      if (c.authed && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(raw);
          sent += 1;
        } catch {}
      }
    }
    return { ok: sent > 0, sent };
  }

  isMobileTaskSilent() {
    return Boolean(this._lastMobileCommandAt && Date.now() - this._lastMobileCommandAt < 5 * 60 * 1000);
  }

  cancelLiveMobileTurn(reason, turnId = this._pendingLiveMobileTurn?.turnId) {
    const pending = this._pendingLiveMobileTurn;
    if (!pending || turnId !== pending.turnId) return false;
    clearTimeout(pending.timer);
    this._pendingLiveMobileTurn = null;
    if (reason && !this._isFaceLocked()) this.pushToPhones({
      type:'chat_error', id:pending.id, chatId:pending.chatId, error:reason
    });
    return true;
  }

  async handleVoiceBetaMobileReply({ turnId, text, muted = true, aborted = false } = {}) {
    const cleanText = String(text || '').trim();
    const pending = this._pendingLiveMobileTurn;
    if (!turnId || !this.cancelLiveMobileTurn(aborted || !cleanText ? 'Live reply ended without an answer.' : '',turnId)) {
      return {ok:false,reason:'no_pending_turn'};
    }
    if (aborted || !cleanText || this._isFaceLocked()) return {ok:false,reason:'turn_ended'};
    const saved = await this._finishSyncedAssistantTurn(pending.turnId, {
      aiText: cleanText,
      toolsUsed: ['desktop_live_sync'],
    });
    if (!saved) return { ok: false, reason: 'turn_unavailable' };
    this.pushToPhones({
      type: 'task_notification',
      kind: 'mobile_reply', chatId:pending.chatId, revision:pending.revision,
      title: muted ? 'Jasmine (Silent Mode)' : 'Jasmine',
      message: cleanText.slice(0, 800),
      speak: false,
    });
    return { ok: true, muted: Boolean(muted) };
  }

  pushTaskNotification({ title = 'Laptop Task Finished', message = '', kind = 'task_done', speak = false } = {}) {
    const cleanTitle = String(title || 'Laptop Task Finished').trim().slice(0, 100);
    const cleanMsg = String(message || '').trim().slice(0, 500);
    if (!cleanMsg && !cleanTitle) return { ok: false, sent: 0 };
    const allowSpeak = Boolean(speak) && !this.isMobileTaskSilent();
    return this.pushToPhones({
      type: 'task_notification',
      kind,
      title: cleanTitle,
      message: cleanMsg || cleanTitle,
      speak: allowSpeak,
    });
  }

  async sendFileToMobile(sourcePath, note = '') {
    const resolved = path.resolve(String(sourcePath || '').trim());
    if (!resolved || !fs.existsSync(resolved)) {
      return { ok: false, error: 'Selected file does not exist.' };
    }
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) {
      return { ok: false, error: 'Selected path is not a file.' };
    }
    if (stat.size > 50 * 1024 * 1024) {
      return { ok: false, error: 'File exceeds 50 MB transfer limit.' };
    }
    if (isSensitiveOrSystemPath(resolved, [this.userDataDir])) {
      return { ok: false, error: 'Refused: restricted system or key file.' };
    }

    let sharePath = resolved;
    if (!this._isAllowedShareFile(resolved)) {
      fs.mkdirSync(this.downloadsSharedDir, { recursive: true });
      const cleanName = sanitizeUploadFilename(path.basename(resolved));
      let dest = path.join(this.downloadsSharedDir, cleanName);
      if (fs.existsSync(dest)) {
        const ext = path.extname(cleanName);
        const base = path.basename(cleanName, ext);
        dest = path.join(this.downloadsSharedDir, `${base}-${Date.now()}${ext}`);
      }
      fs.copyFileSync(resolved, dest);
      sharePath = dest;
    }
    const shareCmp = process.platform === 'win32' ? sharePath.toLowerCase() : sharePath;
    this._explicitSharedFiles.add(shareCmp);

    const fileName = path.basename(sharePath);
    const sizeKb = Math.max(1, Math.round(stat.size / 1024));
    const fileEntry = {
      name: fileName,
      path: sharePath,
      size: stat.size,
      mtime: stat.mtimeMs || Date.now(),
      folder: 'Sent from Laptop',
    };

    const pushRes = this.pushToPhones({
      type: 'file_from_desktop',
      file: fileEntry,
      note: String(note || '').trim(),
      title: 'File from Laptop',
      message: `${fileName} (${sizeKb} KB) is ready to download in Mobile Chat.`,
    });

    try {
      await this._appendSyncedTurn(
        `📤 Sent file from laptop to phone: ${fileName} (${sizeKb} KB)`,
        note ? `${note}\n\nFile: ${fileName} (${sizeKb} KB)` : `File shared to mobile (${fileName}, ${sizeKb} KB). Tap Download in Mobile Chat to save on phone.`,
        ['file_transfer'],
        { fileName, filePath: sharePath, fileSize: stat.size },
      );
      this._scheduleChatSyncPush();
    } catch {}

    return { ok: true, file: fileEntry, pushedToPhone: pushRes.sent > 0 };
  }

  _getLaptopActivitySnapshot() {
    let activeApp = '';
    try {
      const snap = this.getAwarenessManager()?.snapshot?.();
      if (snap?.active?.app) {
        activeApp = snap.active.title
          ? `${snap.active.app} — ${String(snap.active.title).slice(0, 60)}`
          : String(snap.active.app);
      }
    } catch {}
    return {
      ...this.laptopActivity,
      activeApp: activeApp || this.laptopActivity.activeApp || '',
    };
  }

  reportLaptopActivity(patch = {}) {
    const next = {
      ...this.laptopActivity,
      ...(patch && typeof patch === 'object' ? patch : {}),
      updatedAt: Date.now(),
    };
    const sameCore = next.state === this.laptopActivity.state
      && next.label === this.laptopActivity.label
      && next.detail === this.laptopActivity.detail
      && next.source === this.laptopActivity.source;
    this.laptopActivity = next;
    if (sameCore && !patch.force) return;
    if (!this._isFaceLocked() && this.clients.size > 0) {
      this.pushToPhones({ type: 'laptop_activity', activity: this._getLaptopActivitySnapshot() });
    }
  }

  _buildUnifiedMessages(chats, limit = 80) {
    const list = Array.isArray(chats) ? chats : [];
    const seen = new Set(), usedIds = new Set();
    const collected = [];
    for (const chat of list) {
      if (!chat || !Array.isArray(chat.messages) || chat.messages.length === 0) continue;
      const isMobileThread = chat.id === MOBILE_CHAT_ID;
      const chatTitle = isMobileThread ? '' : String(chat.title || 'Laptop chat').trim().slice(0, 60);
      const baseTs = chatTime(chat.updatedAt || chat.timestamp || chat.createdAt);
      const tail = [];
      for (let index = chat.messages.length - 1; index >= 0 && tail.length < limit; index--) {
        const row = chat.messages[index];
        if (row && !row.isHidden && !row.isStreaming) tail.push(row);
      }
      tail.reverse();
      for (let i = 0; i < tail.length; i++) {
        const m = tail[i];
        if (!m || typeof m !== 'object') continue;
        const stepText = Array.isArray(m.steps)
          ? m.steps.filter((st) => st && st.type === 'response' && st.content).map((st) => String(st.content).trim()).filter(Boolean).join('\n')
          : '';
        const text = [m.text,m.content,stepText].find(value=>typeof value==='string' && value.trim())?.trim();
        if (!text) continue;
        const rawTs = chatTime(m.timestamp || m.ts);
        const ts = rawTs > 0 ? rawTs : (baseTs - (tail.length - i) * 10);
        const rawId = String(m.id || `${chat.id || 'chat'}-${i}-${ts}`);
        const scoped = JSON.stringify([chat.id, rawId]);
        if (seen.has(scoped)) continue;
        seen.add(scoped);
        const id = usedIds.has(rawId) ? scoped : rawId;
        usedIds.add(id);
        const isAi = m.role === 'assistant' || m.role === 'model' || m.sender === 'ai';
        const origin = (isMobileThread || m.source === 'mobile-bridge' || /^m-.*-[ua]$/.test(id))
          ? 'mobile'
          : 'laptop';
        collected.push({
          id,
          sender: isAi ? 'ai' : 'user',
          text,
          ts,
          origin,
          chatTitle: origin === 'laptop' ? chatTitle : '',
          toolsUsed: Array.isArray(m.toolsUsed) ? m.toolsUsed : [],
          ...(m.filePath ? { fileName: m.fileName || path.basename(m.filePath), filePath: m.filePath, fileSize: Number(m.fileSize || 0) } : {}),
        });
      }
    }
    collected.sort((a, b) => a.ts - b.ts);
    return collected.slice(-limit);
  }

  _timelineSignature(messages) {
    if (!Array.isArray(messages) || !messages.length) return '0';
    return crypto.createHash('sha256').update(JSON.stringify(messages)).digest('hex');
  }

  _scheduleChatSyncPush() {
    if (this._isFaceLocked() || this.clients.size === 0) return;
    if (this._chatSyncTimer) clearTimeout(this._chatSyncTimer);
    this._chatSyncTimer = setTimeout(async () => {
      this._chatSyncTimer = null;
      if (this._isFaceLocked() || this.clients.size === 0) return;
      try {
        const {messages,chatId,workspace} = await this._phoneHistory();
        if (this._isFaceLocked()) return;
        const sig = JSON.stringify([chatId,workspace?.revision,workspace?.organizationRevision,workspace?.activeChatTitle,workspace?.activeProject,this._timelineSignature(messages)]);
        if (sig === this._lastTimelineSig) return;
        this._lastTimelineSig = sig;
        this.pushToPhones({
          type: 'chat_history',
          messages, chatId, workspace, revision:workspace?.revision,
          activity: this._getLaptopActivitySnapshot(),
        });
      } catch {}
    }, 350);
    this._chatSyncTimer.unref?.();
  }

  // ── Desktop <-> Mobile Chat History Sync ─────────────────────────────────

  async _readChatsList() {
    const store = this.getChatStore();
    if (store) return (await store.load()) || [];
    const list = readJsonSafe(this.paths.getChatsPath(), []);
    return Array.isArray(list) ? list : [];
  }

  async _writeChatsList(list) {
    const store = this.getChatStore();
    if (!store) {
      writeJsonAtomic(this.paths.getChatsPath(), list);
    } else if (!await store.save(list)) {
      throw new Error('Could not save the conversation to disk.');
    }
  }

  restoreDesktopSelection(id, revision = 0) {
    if (!id || typeof id !== 'string') return false;
    this._explicitOnly = true;
    this.activeDesktopChatId = id;
    this._desktopSelectionId = id;
    if (Number.isSafeInteger(revision) && revision > (this._selectionRevision || 0)) {
      this._selectionRevision = revision;
    }
    return true;
  }

  clearDesktopSelection(revision) {
    return this._queueChatWrite(async () => {
      this._explicitOnly = true;
      if (this._isFaceLocked()) return false;
      if (Number.isSafeInteger(revision) && revision <= (this._selectionRevision || 0)) return false;
      if (this._pendingLiveMobileTurn) return false;
      if (this.activeDesktopChatId !== '') {
        this._workspaceRevision = (this._workspaceRevision || 0) + 1;
      }
      this.activeDesktopChatId = '';
      this._desktopSelectionId = '';
      if (Number.isSafeInteger(revision)) this._selectionRevision = revision;
      this._scheduleChatSyncPush();
      return true;
    });
  }

  selectDesktopChat(id,revision) {
    return this._queueChatWrite(async()=>{
      this._explicitOnly=true;
      if (this._isFaceLocked() || !id || !Number.isSafeInteger(revision) ||
          revision <= (this._selectionRevision || 0)) return false;
      if (this._pendingLiveMobileTurn && id!==this.activeDesktopChatId) return false;
      const rows = await this._readChatsList();
      if (!rows.some(c=>c.id===id)) return false;
      if(this._isFaceLocked())return false;
      this._selectWorkspace(id, true);
      this._scheduleChatSyncPush();
      this._selectionRevision=revision;
      return true;
    });
  }

  saveDesktopChats(snapshot,selection) {
    return this._queueChatWrite(async () => {
      const store = this.getChatStore?.();
      if (!selection && store?.hasExternalDiskChangeSync?.()) {
        const ext = await store.syncFromDiskIfChanged();
        if (ext?.changed) {
          console.log('[MobileBridge] Skipped stale RAM autosave because chats.json changed externally on disk.');
          if (this._removedChatIds) {
            for (const c of (ext.chats || [])) {
              if (c?.id) this._removedChatIds.delete(c.id);
            }
          }
          return { ok: true, externalSync: true, chats: ext.chats, diskRev: ext.diskRev };
        }
      }
      const current = await this._readChatsList();
      const removed = this._removedChatIds ||= new Set();
      if (selection?.remove) {
        if (typeof selection.remove !== 'string' || (selection.id && selection.remove === selection.id) || selection.remove === MOBILE_CHAT_ID) throw Error('Invalid removal');
        snapshot = snapshot.filter(c => c.id !== selection.remove);
      }
      if (removed.size) snapshot = snapshot.filter(c => !removed.has(c.id) || (selection?.create && selection.id === c.id));
      if(selection){
        const desktopId = this._desktopSelectionId ?? this.activeDesktopChatId;
        if (desktopId && selection.from !== desktopId) throw Error('Source changed')
        if(!Number.isSafeInteger(selection.revision) || !selection.allowed() || selection.revision <= (this._selectionRevision||0))throw Error('Selection changed')
        if(!selection.create&&!selection.clear&&!current.some(c=>c.id===selection.id))throw Error('Missing target')
      }
      // Autosaves are snapshots of the renderer's view, not deletion requests.
      const seen = new Set(snapshot.map(c => c.id));
      snapshot = [...snapshot, ...current.filter(c => c.id !== selection?.remove && !seen.has(c.id))];

      const currentById = new Map(current.filter((c) => c?.id).map((c) => [c.id, c]));
      const shared = currentById.get(MOBILE_CHAT_ID);
      const next = [];
      const nextIndexById = new Map();
      let sharedChanged = false;

      for (const inc of snapshot) {
        if (!inc || !inc.id || inc.id === MOBILE_CHAT_ID) continue;
        // Skip pure transient unsaved empty drafts unless explicitly selected/created.
        if (inc._unsavedDraft && (!Array.isArray(inc.messages) || inc.messages.length === 0) &&
            !(selection?.create && selection.id === inc.id)) {
          continue;
        }
        const existingIdx = nextIndexById.get(inc.id);
        const prev = existingIdx !== undefined ? next[existingIdx] : currentById.get(inc.id);
        const merged = mergeChatRow(prev, inc, { allowExplicitDeletes: Boolean(selection?.allowDeletes) });
        if (existingIdx !== undefined) {
          next[existingIdx] = merged;
        } else {
          nextIndexById.set(inc.id, next.length);
          next.push(merged);
        }
      }

      if (shared) {
        const incoming = snapshot.find((chat) => chat?.id === MOBILE_CHAT_ID);
        if (incoming && (incoming.bridgeEpoch || '') === (shared.bridgeEpoch || '')) {
          const merged = new Map((shared.messages || []).filter((m) => m?.id).map((m) => [m.id, m]));
          for (const message of dedupeMessages(Array.isArray(incoming.messages) ? incoming.messages : [])) {
            if (typeof message?.id !== 'string') continue;
            const previous = merged.get(message.id);
            if (previous?.source === 'mobile-bridge' || /^m-.*-[ua]$/.test(message.id)) continue;
            if (JSON.stringify(previous) !== JSON.stringify(message)) {
              merged.set(message.id, message);
              sharedChanged = true;
            }
          }
          if (sharedChanged) {
            shared.messages = dedupeMessages([...merged.values()]);
            shared.timestamp = shared.updatedAt = Date.now();
          }
        }
        next.unshift(shared);
      }
      if(selection && !selection.allowed())throw Error('Switch paused')
      await this._writeChatsList(next);
      if (selection?.remove) removed.add(selection.remove);
      if(selection){
        if (selection.clear) {
          if (this.activeDesktopChatId !== '') this._workspaceRevision = (this._workspaceRevision || 0) + 1;
          this._desktopSelectionId = '';
          this.activeDesktopChatId = '';
          this._explicitOnly = true;
        } else {
          if (selection.create) removed.delete(selection.id);
          this._selectWorkspace(selection.id, true);
        }
        this._selectionRevision=selection.revision
      }
      this._scheduleChatSyncPush();
      return true;
    });
  }

  renameDesktopChat(id, cleanTitle, { autoTitle = false } = {}) {
    return this._queueChatWrite(async () => {
      const current = await this._readChatsList();
      if (!Array.isArray(current)) return { ok: false, error: 'unavailable' };
      const idx = current.findIndex((c) => c && c.id === id);
      if (idx === -1) return { ok: false, error: 'missing' };
      if (autoTitle && (current[idx].titleUpdatedAt ||
          !/^(new chat|untitled session|untitled chat)$/i.test(String(current[idx].title || '').trim()))) {
        return { ok: false, error: 'already-named' };
      }
      const next = current.map((c, i) => (i === idx ? { ...c, title: cleanTitle, titleUpdatedAt: Date.now() } : c));
      await this._writeChatsList(next);
      this._scheduleChatSyncPush();
      return { ok: true, rows: next };
    });
  }

  mergeDesktopChats(targetId, sourceIds, { archivedIds = null } = {}) {
    return this._queueChatWrite(async () => {
      const store = this.getChatStore?.();
      if (store?.hasExternalDiskChangeSync?.()) {
        await store.syncFromDiskIfChanged();
      }
      const current = await this._readChatsList();
      if (!Array.isArray(current)) return { ok: false, error: 'unavailable' };
      let merged;
      try {
        merged = mergeMultipleChatsIntoTarget(current, targetId, sourceIds, {
          archivedIds,
          mobileChatId: MOBILE_CHAT_ID,
        });
      } catch (err) {
        return { ok: false, error: err?.message || 'invalid' };
      }
      if (merged.mergedCount === 0) {
        return {
          ok: true,
          targetId,
          mergedCount: 0,
          removedIds: [],
          totalMessages: merged.totalMessages,
          rows: current,
        };
      }
      await this._writeChatsList(merged.nextChats);
      const removed = this._removedChatIds ||= new Set();
      for (const rid of merged.removedIds) removed.add(rid);
      removed.delete(targetId);
      this._selectWorkspace(targetId, true);
      this._scheduleChatSyncPush();
      return {
        ok: true,
        targetId,
        mergedCount: merged.mergedCount,
        removedIds: merged.removedIds,
        totalMessages: merged.totalMessages,
        rows: merged.nextChats,
      };
    });
  }

  _notifySharedChat(thread, activeSync = true) {
    safeSend(this.getMainWindow(), 'mobile-bridge:chat-synced', { chat: thread, activeSync });
  }

  async _getMobileWorkspaceSnapshot(rows) {
    if (this._isFaceLocked()) return { ok: false, error: 'Laptop is locked.' };
    const chats = rows || await this._readChatsList();
    const org = this.getOrganization?.();
    const orgState = org?.state?.();
    const validOrg = orgState && !orgState.error ? orgState : { projects: [], links: [] };
    const linksMap = new Map((validOrg.links || []).map((l) => [l.chatId, l]));
    const projectsMap = new Map((validOrg.projects || []).map((p) => [p.id, p]));
    const chatCounts = new Map();
    for (const l of (validOrg.links || [])) {
      if (l.projectId && !l.archivedAt) chatCounts.set(l.projectId, (chatCounts.get(l.projectId) || 0) + 1);
    }

    const toMs = chatTime;

    const targetIdx = this._resolveSyncTargetIndex(chats);
    const activeChat = chats[targetIdx] || { id: MOBILE_CHAT_ID };
    const activeLink = activeChat ? linksMap.get(activeChat.id) : null;
    const activeProjRaw = activeLink?.projectId ? projectsMap.get(activeLink.projectId) : null;

    const projects = (validOrg.projects || []).map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color || 'cyan',
      description: p.description || '',
      hasInstructions: Boolean(p.instructions && p.instructions.trim()),
      fileCount: Array.isArray(p.files) ? p.files.length : 0,
      chatCount: chatCounts.get(p.id) || 0,
    }));

    const chatRows = chats
      .filter((c) => c && c.id && !(linksMap.get(c.id)?.archivedAt))
      .map((c) => {
        const l = linksMap.get(c.id) || {};
        const proj = l.projectId ? projectsMap.get(l.projectId) : null;
        const msgs = Array.isArray(c.messages) ? c.messages.filter((m) => m && !m.isHidden) : [];
        const lastTs = msgs.length ? toMs(msgs[msgs.length - 1].timestamp) : 0;
        return {
          id: c.id,
          title: c.id === MOBILE_CHAT_ID ? 'Mobile Shared Thread' : String(c.title || 'Untitled Chat'),
          projectId: l.projectId || null,
          projectName: proj?.name || '',
          projectColor: proj?.color || '',
          pinned: Boolean(l.pinnedAt),
          updatedAt: Math.max(toMs(c.updatedAt), toMs(c.timestamp), lastTs),
          messageCount: msgs.length,
        };
      })
      .sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt))
      .slice(0, 40);

    return {
      ok: true,
      revision: this._workspaceRevision || 0,
      organizationRevision: validOrg.revision,
      activeChatId: activeChat?.id || '',
      activeChatTitle: activeChat ? (activeChat.id === MOBILE_CHAT_ID ? 'Mobile Shared Thread' : String(activeChat.title || 'Untitled Chat')) : 'Jasmine Chat',
      activeProject: activeProjRaw ? {
        id: activeProjRaw.id,
        name: activeProjRaw.name,
        color: activeProjRaw.color || 'cyan',
        hasInstructions: Boolean(activeProjRaw.instructions && activeProjRaw.instructions.trim()),
        fileCount: Array.isArray(activeProjRaw.files) ? activeProjRaw.files.length : 0,
      } : null,
      projects,
      chats: chatRows,
    };
  }

  _mobileSwitchBusy() {
    return this._pendingLiveMobileTurn || this._switchingDesktop > Date.now();
  }

  _selectWorkspace(id, desktop = false) {
    if (id !== this.activeDesktopChatId) this._workspaceRevision = (this._workspaceRevision || 0) + 1;
    if (desktop) this._desktopSelectionId = id;
    this._desktopSelectionId ??= this.activeDesktopChatId || '';
    this.activeDesktopChatId = id;
    this._explicitOnly = true;
    if (!desktop) this._scheduleChatSyncPush();
  }

  _switchMobileWorkspaceChat(chatId) {
    return this._queueChatWrite(() => this._switchMobileChatLocked(chatId));
  }

  async _switchMobileChatLocked(chatId) {
    if (this._isFaceLocked()) return { ok: false, error: 'Laptop is locked.' };
    const targetId = String(chatId || '').trim();
    if (!targetId) return { ok: false, error: 'Chat ID required.' };
    const chats = await this._readChatsList();
    const target = chats.find((c) => c && c.id === targetId);
    if (!target) return { ok: false, error: 'Chat not found on laptop.' };
    if (this._isFaceLocked() || this._mobileSwitchBusy()) return { ok: false, error: 'Finish the current turn before switching.' };
    this._selectWorkspace(target.id);
    this._notifySharedChat(target, false);
    safeSend(this.getMainWindow(), 'organization:changed');
    const messages = this._buildUnifiedMessages([target], 80);
    const workspace = await this._getMobileWorkspaceSnapshot();
    return { ok: true, chatId: target.id, messages, workspace };
  }

  async _createMobileWorkspaceChat({ projectId = '', title = '' } = {}) {
    if (this._isFaceLocked()) return { ok: false, error: 'Laptop is locked.' };
    return await this._queueChatWrite(async () => {
      const chats = await this._readChatsList();
      const org = this.getOrganization?.();
      const orgState = org?.state?.();
      const validProj = projectId && orgState && !orgState.error
        ? (orgState.projects || []).find((p) => p.id === projectId)
        : null;
      const now = Date.now();
      const cleanTitle = String(title || '').replace(/[\x00-\x1f]/g, '').trim().slice(0, 80);
      const chat = {
        id: crypto.randomUUID(),
        title: cleanTitle || (validProj ? `${validProj.name} Chat` : 'New Chat'),
        timestamp: now,
        updatedAt: now,
        messages: [],
      };
      if (this._isFaceLocked() || this._mobileSwitchBusy()) return {ok:false,error:'Chat switch unavailable.'};
      if (projectId && !validProj) return {ok:false,error:'Project unavailable. Refresh the list.'};
      if (validProj) {
        try {
          const reservation = org.mutate({ expectedRevision:orgState.revision, action:'reserve',
            payload:{ chatId:chat.id, projectId:validProj.id } });
          if (reservation?.pending?.chatId !== chat.id) throw Error('Not reserved');
        } catch { return {ok:false,error:'Could not reserve this project. Refresh the list.'}; }
      }
      try { await this._writeChatsList([chat, ...chats]); }
      catch (err) {
        if (validProj) org.cancel(chat.id);
        throw err;
      }
      if (validProj && !org.state()?.links?.some(l => l.chatId === chat.id && l.projectId === projectId)) {
        return {ok:false,chatId:chat.id,linkPending:true,error:'Chat saved. Project link pending. Reopen Jasmine before trying again.'};
      }
      if (this._isFaceLocked()) return {ok:false,error:'Chat saved. Laptop locked.'};
      this._selectWorkspace(chat.id);
      this._notifySharedChat(chat, false);
      safeSend(this.getMainWindow(), 'organization:changed');
      const workspace = await this._getMobileWorkspaceSnapshot();
      return { ok: true, chatId: chat.id, messages: [], workspace };
    });
  }

  async _phoneHistory() {
    await this._pendingChatWrite;
    const rows = await this._readChatsList();
    const workspace = await this._getMobileWorkspaceSnapshot(rows);
    const chatId = workspace.activeChatId;
    const messages = this._buildUnifiedMessages(rows.filter(row => row.id === chatId),80);
    if (this._isFaceLocked()) return {messages:[]};
    return {chatId, revision:workspace.revision, workspace, messages};
  }

  async _loadSyncedChatMessages() {
    return (await this._phoneHistory()).messages;
  }

  _threadContext(thread) {
    if (this._isFaceLocked()) throw new Error('Locked');
    if (!thread) return [];
    const visible={...thread,messages:thread.messages.filter(m=>!m.isHidden&&!m.isStreaming)};
    return this._buildUnifiedMessages([visible],MAX_CHAT_HISTORY).map(({sender,text})=>({
      role:sender==='ai'?'model':'user',text
    }));
  }

  async _loadChatContext() {
    await this._pendingChatWrite;
    const chats=await this._readChatsList();
    return this._threadContext(chats[this._resolveSyncTargetIndex(chats)]);
  }

  _queueChatWrite(write) {
    const pending = this._pendingChatWrite.then(write);
    this._pendingChatWrite = pending.catch((err) => {
      console.warn('[MobileBridge] Chat save failed:', err.message);
    });
    return pending;
  }

  _resolveSyncTargetIndex(chats, now = Date.now()) {
    const orgState = this.getOrganization?.()?.state?.();
    const archived = new Set(
      (orgState && !orgState.error && Array.isArray(orgState.links) ? orgState.links : [])
        .filter((l) => l && l.archivedAt && l.chatId)
        .map((l) => l.chatId)
    );
    if (this.activeDesktopChatId && !archived.has(this.activeDesktopChatId)) {
      const idx = chats.findIndex((c) => c && c.id === this.activeDesktopChatId);
      if (idx !== -1) return idx;
    }
    if (this._selectionRevision || this._explicitOnly) return chats.findIndex(c => c && c.id === MOBILE_CHAT_ID);
    const recentDesktop = chats.findIndex((c) => c && c.id !== MOBILE_CHAT_ID && !archived.has(c.id) && Array.isArray(c.messages) && c.messages.length > 0 && (now - chatTime(c.updatedAt || c.timestamp) < 12 * 3600 * 1000));
    if (recentDesktop !== -1) return recentDesktop;
    return chats.findIndex((c) => c && c.id === MOBILE_CHAT_ID);
  }

  _beginSyncedUserTurn(turnId, userText, expectedId = this.activeDesktopChatId, revision, organizationRevision) {
    return this._queueChatWrite(async () => {
      const chats = await this._readChatsList();
      const now = Date.now();
      let idx = this._resolveSyncTargetIndex(chats, now);
      if (idx === -1) {
        chats.unshift({
          id: MOBILE_CHAT_ID,
          title: MOBILE_CHAT_TITLE,
          characterId: 'jasmine',
          source: 'mobile',
          createdAt: now,
          updatedAt: now,
          timestamp: now,
          bridgeEpoch: crypto.randomUUID(),
          messages: [],
        });
        idx = 0;
      }
      const thread = chats[idx];
      const msgs = Array.isArray(thread.messages) ? [...thread.messages] : [];
      const org = this.getOrganization?.();
      const orgState = org?.state?.();
      if (this._isFaceLocked() || orgState?.error) throw Error('Chat unavailable');
      if ((revision !== undefined && revision !== (this._workspaceRevision || 0)) ||
          (organizationRevision !== undefined && orgState?.revision !== organizationRevision)) {
        throw Error('Chat selection changed');
      }
      if (expectedId && expectedId !== thread.id) throw Error('Chat selection changed');
      const project = structuredClone(org?.getProjectForChat?.(thread.id) || null);
      const context=this._threadContext(thread);
      if(chats.some(c=>c.messages?.some(m=>m.id===turnId+'-u'))) throw Error('Duplicate mobile turn');
      msgs.push({ id: turnId+'-u', role:'user',content:userText,text:userText,source:'mobile-bridge',timestamp:now });
      thread.messages = msgs;
      thread.timestamp = thread.updatedAt = now;
      chats[idx] = thread;
      await this._writeChatsList(chats);
      if (this._isFaceLocked()) throw Error('Laptop locked');
      this._notifySharedChat(thread, !this.activeDesktopChatId || this.activeDesktopChatId===thread.id);
      this._scheduleChatSyncPush();
      return {context,chatId:thread.id,project,revision:this._workspaceRevision || 0,organizationRevision:orgState?.revision};
    });
  }

  _finishSyncedAssistantTurn(turnId, { userText = '', aiText = '', toolsUsed = [] } = {}) {
    return this._queueChatWrite(async () => {
      if (!turnId) return false;
      const chats = await this._readChatsList();
      const now = Date.now();
      // A chat switch must not redirect a reply. Deleted/cleared turns stay deleted.
      const thread = chats.find(c => Array.isArray(c?.messages) &&
        c.messages.some(m => m?.id === `${turnId}-u` && m.source === 'mobile-bridge'));
      if (!thread || thread.messages.some(m => m?.id === `${turnId}-a`)) return false;
      const msgs = [...thread.messages];
      if (userText) {
        const uIdx = msgs.findIndex((m) => m?.id === `${turnId}-u`);
        if (uIdx !== -1) {
          msgs[uIdx] = { ...msgs[uIdx], content: userText, text: userText };
        }
      }
      if (aiText) {
        msgs.push({ id: `${turnId}-a`, role: 'assistant', content: aiText, text: aiText, source: 'mobile-bridge', timestamp: now, toolsUsed });
      }
      thread.messages = msgs;
      thread.timestamp = thread.updatedAt = now;
      await this._writeChatsList(chats);
      this._notifySharedChat(thread, !this.activeDesktopChatId || this.activeDesktopChatId === thread.id);
      this._scheduleChatSyncPush();
      return true;
    });
  }

  _appendSyncedTurn(userText, aiText, toolsUsed = [], fileMeta = null) {
    return this._queueChatWrite(async () => {
      const chats = await this._readChatsList();
      const now = Date.now();
      let idx = this._resolveSyncTargetIndex(chats, now);
      if (idx === -1) {
        chats.unshift({
          id: MOBILE_CHAT_ID,
          title: MOBILE_CHAT_TITLE,
          characterId: 'jasmine',
          source: 'mobile',
          createdAt: now,
          updatedAt: now,
          timestamp: now,
          bridgeEpoch: crypto.randomUUID(),
          messages: [],
        });
        idx = 0;
      }
      const thread = chats[idx];
      const msgs = Array.isArray(thread.messages) ? [...thread.messages] : [];
      const turnId = `m-${crypto.randomUUID()}`;
      msgs.push({ id: `${turnId}-u`, role: 'user', content: userText, text: userText, source: 'mobile-bridge', timestamp: now });
      msgs.push({
        id: `${turnId}-a`,
        role: 'assistant',
        content: aiText,
        text: aiText,
        source: 'mobile-bridge',
        timestamp: now + 1,
        toolsUsed,
        ...(fileMeta?.filePath ? fileMeta : {}),
      });
      thread.messages = msgs;
      thread.timestamp = thread.updatedAt = now;
      chats[idx] = thread;
      await this._writeChatsList(chats);
      this._notifySharedChat(thread, true);
    });
  }

  _clearSyncedChatMessages() {
    return this._queueChatWrite(async () => {
      const chats = await this._readChatsList();
      const now = Date.now();
      const thread = {
        id: MOBILE_CHAT_ID,
        title: MOBILE_CHAT_TITLE,
        bridgeEpoch: crypto.randomUUID(),
        timestamp: now,
        updatedAt: now,
        messages: [],
      };
      await this._writeChatsList([thread, ...chats.filter((chat) => chat?.id !== MOBILE_CHAT_ID)]);
      this._notifySharedChat(thread, this.activeDesktopChatId===MOBILE_CHAT_ID);
    });
  }

  async _handleWsChat(send, msg, socket = null) {
    send = this._scopeChatSend(send,msg);
    const expectedId = msg.chatId || this.activeDesktopChatId;
    const revision = msg.revision ?? (this._workspaceRevision || 0);
    const id = msg.id || crypto.randomBytes(6).toString('hex');
    const rawText = String(msg.text || msg.message || '').trim();
    let imageBase64 = String(msg.imageBase64 || '').trim();
    const rawImageMime = String(msg.imageMimeType || 'image/jpeg').trim().toLowerCase();
    let imageMimeType = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'].includes(rawImageMime)
      ? (rawImageMime === 'image/jpg' ? 'image/jpeg' : rawImageMime)
      : 'image/jpeg';
    if (imageBase64.length > 8 * 1024 * 1024) {
      send({ type: 'chat_error', id, error: 'Attachment is too large. Please try a smaller file.' });
      return;
    }

    const docBase64 = String(msg.documentBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    const docName = sanitizeUploadFilename(msg.documentName || 'document.txt');
    const docMime = String(msg.documentMimeType || '').trim().toLowerCase();
    let hasDocument = false;
    let docSummaryLabel = '';

    let text = rawText || (imageBase64 ? 'Look at this photo from my phone camera and tell me what you see or help me with it.' : '');

    if (docBase64) {
      if (docBase64.length > 8 * 1024 * 1024) {
        send({ type: 'chat_error', id, error: 'Attached file exceeds 6 MB chat limit.' });
        return;
      }
      const docBuf = Buffer.from(docBase64, 'base64');
      if (!docBuf.length) {
        send({ type: 'chat_error', id, error: 'Attached file is empty.' });
        return;
      }
      const isPdf = docMime === 'application/pdf' || /\.pdf$/i.test(docName);
      if (isPdf && docBuf.subarray(0, 5).toString('ascii') !== '%PDF-') {
        send({ type: 'chat_error', id, error: 'Invalid or corrupted PDF file.' });
        return;
      }
      let snippet;
      if (!isPdf) {
        try { snippet = new TextDecoder('utf-8', {fatal:true}).decode(docBuf).trim(); }
        catch { snippet = ''; }
        if (snippet.length > 24000 || snippet.includes('\0')) {
          send({type:'chat_error',id,error:'Use UTF-8 text up to 24,000 characters. Split longer files into parts.'});
          return;
        }
        if (!snippet) {
          send({type:'chat_error',id,error:'Use PDF or a non-empty UTF-8 text document.'});
          return;
        }
      }
      const savedDoc = await this._saveUploadedBuffer(docName, docBuf, { silent: true }).catch(() => null);
      const savedLabel = savedDoc?.name || docName;
      const savedPathNote = savedDoc?.path ? ` (saved on laptop at ${savedDoc.path})` : '';
      hasDocument = true;
      docSummaryLabel = savedLabel;

      if (isPdf) {
        imageBase64 = docBase64;
        imageMimeType = 'application/pdf';
        text = `[Attached PDF "${savedLabel}"${savedPathNote}]\n\n${rawText || 'Please read this PDF carefully and explain or summarize its key contents.'}`;
      } else {
        text = `[Attached document "${savedLabel}"${savedPathNote}]\n\nFile contents:\n${snippet}\n\nUser request: ${rawText || 'Please read this file carefully and help me with it.'}`;
      }
    }

    if (!text && !imageBase64) {
      send({ type: 'chat_error', id, error: 'Message text is empty' });
      return;
    }
    const turnId = `m-${crypto.randomUUID()}`;
    this._lastMobileCommandAt = Date.now();
    let target;
    const syncedUserLine = hasDocument
      ? (rawText ? `📄 [${docSummaryLabel}] ${rawText}` : `📄 [${docSummaryLabel}]`)
      : (imageBase64
        ? (rawText ? `📷 [Photo from phone] ${rawText}` : '📷 [Photo from phone]')
        : text);
    try {
      target=await this._beginSyncedUserTurn(turnId, syncedUserLine, expectedId, revision, msg.organizationRevision);
    } catch (err) {
      if (err.message === 'Chat selection changed') {
        this._lastTimelineSig = null;
        this._scheduleChatSyncPush();
        send({type:'chat_error',id,error:'Chat or project changed. Review the refreshed chat and retry.'});
        return;
      }
      send({ type: 'chat_error', id, error: 'Could not save this message on the laptop.' });
      return;
    }

    // One outstanding live turn. Every completion must match its originating ID.
    if (this._isFaceLocked()) return;
    if (!imageBase64 && !hasDocument && this._capabilityRegistry && typeof this._capabilityRegistry.answerLocalQuery === 'function') {
      try {
        const localCap = await this._capabilityRegistry.answerLocalQuery(text, { device: 'mobile' });
        if (localCap && localCap.handled && localCap.text) {
          await this._finishSyncedAssistantTurn(turnId, target.chatId, localCap.text, target.revision, target.organizationRevision);
          send({ type: 'chat_thinking', id, status: false });
          send({
            type: 'chat_reply',
            id,
            chatId: target.chatId,
            ok: true,
            text: localCap.text,
            model: 'local-capability-registry',
            toolsUsed: ['capability_status'],
            wantAudio: false,
            muted: true,
          });
          return;
        }
      } catch { /* fall through to normal flow */ }
    }
    const desktopAligned = !this._desktopSelectionId || this._desktopSelectionId === target.chatId;
    const currentSelection = !this.activeDesktopChatId || target.chatId === this.activeDesktopChatId;
    const canUseLive = desktopAligned && currentSelection && !this._mobileSwitchBusy() &&
      target.revision === (this._workspaceRevision || 0) && !target.project;
    if (canUseLive && text.length <= 3500 && !imageBase64 && !hasDocument) {
      const pending = { id, turnId, chatId: target.chatId, revision, socket, at: Date.now() };
      pending.timer = setTimeout(() => this.cancelLiveMobileTurn('Live reply timed out.',turnId), 90000);
      pending.timer.unref?.();
      this._pendingLiveMobileTurn = pending;
      let injected;
      try {
        injected = await this.getVoiceBetaManager?.()?.injectMobileMessage?.({ text, turnId });
      } catch { injected = null; }
      if (this._pendingLiveMobileTurn !== pending) return;
      if (injected?.delivered) {
        const isMuted = injected.muted !== false;
        pending.muted = isMuted;
        send({ type: 'chat_thinking', id, status: false });
        send({
          type: 'chat_reply',
          id, chatId: target.chatId,
          ok: true,
          text: isMuted
            ? 'Sent to Jasmine on laptop (Silent Mode — laptop speaker muted).'
            : 'Sent to Jasmine Live on your laptop.',
          model: 'live-desktop',
          toolsUsed: ['desktop_live_sync'],
          wantAudio: false,
          muted: isMuted,
        });
        return;
      }
      this.cancelLiveMobileTurn('',turnId);
    }

    send({ type: 'chat_thinking', id, status: true });
    let outboundText = text;
    if (this._privacyShield && typeof this._privacyShield.prepareOutbound === 'function') {
      const prepared = this._privacyShield.prepareOutbound({
        prompt: text,
        destination: 'Gemini API (via Mobile Bridge)',
      });
      if (prepared.blocked) {
        send({ type: 'chat_thinking', id, status: false });
        send({ type: 'chat_error', id, error: prepared.notice || 'Privacy Shield blocked sensitive content from leaving your laptop.' });
        return;
      }
      outboundText = prepared.prompt;
    }
    try {
      const res = await this._runGeminiChat({
        text: outboundText,
        imageBase64,
        imageMimeType,
        model: msg.model || '',
        wantAudio: Boolean(msg.wantAudio),
        history: target.context, project: target.project,
        onTool: (toolName, detail) => send({ type: 'tool_event', id, tool: toolName, detail }),
        onScreenshot: (shot) => send({ type: 'laptop_screenshot', id, ...shot }),
      });
      if (res.ok) {
        const saved = await this._finishSyncedAssistantTurn(turnId, { aiText: res.text, toolsUsed: res.toolsUsed || [] });
        if (!saved) {
          send({ type: 'chat_error', id, error: 'The original message is no longer available.' });
          return;
        }
        send({ type: 'chat_reply', ...res, id, chatId: target.chatId, messageId: turnId+'-a' });
      } else {
        send({ type: 'chat_error', id, error: res.error || 'AI request failed' });
      }
    } catch (err) {
      send({ type: 'chat_error', id, error: friendlyGeminiBridgeError(err) });
    } finally {
      send({ type: 'chat_thinking', id, status: false });
    }
  }

  _scopeChatSend(send,msg) {
    const chatId = msg.chatId || this.activeDesktopChatId;
    const revision = msg.revision ?? (this._workspaceRevision || 0);
    return payload => { if (!this._isFaceLocked()) send({chatId,revision,...payload}); };
  }

  async _checkMobileSpeaker(audioBase64, mimeType) {
    const manager = this.getVoiceBetaManager();
    try {
      const status = await manager?.getSpeakerIdStatus?.();
      if (!status?.ok) return 'Cannot check Owner Voice ID. Try again on the laptop.';
      if (!status.enabled) return null;
      if (!status.enrolled) return 'Finish Owner Voice setup on the laptop.';
      const check = await manager.verifySpeakerId({ audioBase64, mimeType });
      if (check?.ok && check.verified && check.reason === 'match') return null;
      if (check?.reason === 'too_short') return 'Please record a longer, clear voice message.';
      return check?.error || 'Owner voice was not verified. Message not sent.';
    } catch {
      return 'Voice verification unavailable. Message not sent.';
    }
  }

  async _handleWsVoice(send, msg) {
    const id = msg.id || crypto.randomBytes(6).toString('hex');
    const audioBase64 = String(msg.audioBase64 || '').trim();
    send = this._scopeChatSend(send,msg);
    const audioMimeType = normalizeAudioMime(msg.audioMimeType);
    if (!audioBase64) {
      send({ type: 'chat_error', id, error: 'Audio payload empty' });
      return;
    }
    const expectedId = msg.chatId || this.activeDesktopChatId;
    const revision = msg.revision ?? (this._workspaceRevision || 0);
    const failure = await this._checkMobileSpeaker(audioBase64, audioMimeType);
    if (failure) {
      send({ type: 'chat_error', id, error: failure });
      return;
    }
    const turnId = `m-${crypto.randomUUID()}`;
    this._lastMobileCommandAt = Date.now();
    send({ type: 'chat_thinking', id, status: true });
    try {
      const target = await this._beginSyncedUserTurn(turnId, '[Voice message from mobile...]', expectedId, revision, msg.organizationRevision);
      const res = await this._runGeminiChat({
        text: String(msg.hintText || ''),
        audioBase64,
        audioMimeType,
        model: msg.model || '',
        wantAudio: msg.wantAudio !== false,
        voiceChoice: String(msg.voiceChoice || ''),
        voiceEngine: String(msg.voiceEngine || ''),
        history: target.context, project: target.project,
        onTool: (toolName, detail) => send({ type: 'tool_event', id, tool: toolName, detail }),
        onScreenshot: (shot) => send({ type: 'laptop_screenshot', id, ...shot }),
      });
      if (res.ok) {
        const userLine = res.transcript || '[Voice message]';
        const saved = await this._finishSyncedAssistantTurn(turnId, { userText: userLine, aiText: res.text, toolsUsed: res.toolsUsed || [] });
        if (!saved) {
          send({ type: 'chat_error', id, error: 'The original message is no longer available.' });
          return;
        }
        send({ type: 'chat_reply', ...res, id, chatId: target.chatId, messageId: turnId+'-a' });
      } else {
        send({ type: 'chat_error', id, error: res.error || 'Voice processing failed' });
      }
    } catch (err) {
      send({ type: 'chat_error', id, error: friendlyGeminiBridgeError(err) });
    } finally {
      send({ type: 'chat_thinking', id, status: false });
    }
  }

  _toolDeclarations() {
    return [{
      functionDeclarations: [
        {
          name: 'run_laptop_command',
          description: 'Run a safe PowerShell or cmd command on the Windows laptop using Action-First automation without hijacking the mouse.',
          parameters: {
            type: 'OBJECT',
            properties: {
              command: { type: 'STRING', description: 'PowerShell command to execute on the laptop.' },
            },
            required: ['command'],
          },
        },
        {
          name: 'window_and_system_control',
          description: 'Manage open laptop windows or UI elements cleanly: list_windows, focus_window, minimize_window, maximize_window, close_window, snap_left, snap_right, ui_inspect, ui_click, ui_set_value, clipboard_get, clipboard_set.',
          parameters: {
            type: 'OBJECT',
            properties: {
              action: { type: 'STRING' },
              query: { type: 'STRING', description: 'Window title query or clipboard text.' },
              controlName: { type: 'STRING' },
              value: { type: 'STRING' },
            },
            required: ['action'],
          },
        },
        {
          name: 'manage_reminders',
          description: 'Create, list, or cancel timers, alarms, and scheduled reminders (rings on both Laptop and Phone).',
          parameters: {
            type: 'OBJECT',
            properties: {
              mode: { type: 'STRING', description: 'add | list | cancel | complete' },
              title: { type: 'STRING' },
              delaySeconds: { type: 'NUMBER', description: 'Seconds from now to fire alert' },
              id: { type: 'STRING', description: 'Reminder ID when cancelling or completing' },
            },
            required: ['mode'],
          },
        },
        {
          name: 'get_laptop_status',
          description: 'Get live laptop CPU load, RAM usage, battery percentage, charging state, active window, and hostname.',
          parameters: { type: 'OBJECT', properties: {} },
        },
        {
          name: 'capture_laptop_screenshot',
          description: 'Take a screenshot of the laptop screen and send it to the connected mobile app.',
          parameters: { type: 'OBJECT', properties: {} },
        },
        {
          name: 'manage_notes_tasks',
          description: 'Read, add, toggle, update, or delete notes and tasks stored in Desktop Jasmine AI.',
          parameters: {
            type: 'OBJECT',
            properties: {
              mode: { type: 'STRING', description: 'list | add_note | delete_note | add_task | toggle_task | delete_task' },
              title: { type: 'STRING', description: 'Title or text to save.' },
              id: { type: 'STRING', description: 'Item ID for update/toggle/delete.' },
            },
            required: ['mode'],
          },
        },
        {
          name: 'remember_memory',
          description: 'Save a lasting personal memory or preference about the user into Jasmine memory.',
          parameters: {
            type: 'OBJECT',
            properties: {
              fact: { type: 'STRING', description: 'Concise fact or preference to remember.' },
            },
            required: ['fact'],
          },
        },
        {
          name: 'search_memory',
          description: 'Search Jasmine long-term memory for past conversations, user preferences, goals, or notes.',
          parameters: {
            type: 'OBJECT',
            properties: {
              query: { type: 'STRING', description: 'Keywords to look up.' },
            },
            required: ['query'],
          },
        },
        {
          name: 'media_or_system_control',
          description: 'Control laptop media/volume/screen/apps: volume_up, volume_down, volume_mute, media_play_pause, media_next, media_prev, lock_screen, open_url, open_app.',
          parameters: {
            type: 'OBJECT',
            properties: {
              action: { type: 'STRING' },
              url: { type: 'STRING', description: 'URL when action is open_url' },
              app: { type: 'STRING', description: 'App name (chrome, notepad, calc, explorer, vscode, etc.) when action is open_app' },
            },
            required: ['action'],
          },
        },
        {
          name: 'send_file_to_mobile',
          description: 'Send a file or document from the Windows laptop back to the connected mobile phone (in Downloads, Documents, Desktop, or Jasmine Mobile).',
          parameters: {
            type: 'OBJECT',
            properties: {
              filePath: { type: 'STRING', description: 'Absolute path to the file on the Windows laptop to push to phone.' },
            },
            required: ['filePath'],
          },
        },
        {
          name: 'web_search',
          description: 'Search Google for live information, news, prices, or weather.',
          parameters: {
            type: 'OBJECT',
            properties: { query: { type: 'STRING' } },
            required: ['query'],
          },
        },
      ],
    }];
  }

  async _executeTool(name, args = {}, callbacks = {}) {
    callbacks.onTool?.(name, JSON.stringify(args).slice(0, 120));
    switch (name) {
      case 'run_laptop_command': {
        const verdict = validateBridgeCommand(args.command);
        if (!verdict.ok) return { success: false, error: verdict.reason };
        const startedAt = Date.now();
        const { promise } = createWindowsShellRun({
          command: verdict.command,
          cwd: os.homedir(),
          timeoutMs: 25000,
        });
        const res = toExecResult(await promise);
        if (Date.now() - startedAt >= 2500) {
          this.pushTaskNotification({
            title: res.success ? 'Laptop command finished' : 'Laptop command error',
            message: String(res.stdout || res.stderr || args.command || '').trim().slice(0, 180) || 'Command complete.',
            kind: res.success ? 'command_done' : 'command_error',
          });
        }
        return {
          success: res.success,
          stdout: (res.stdout || '').slice(0, 4000),
          stderr: (res.stderr || '').slice(0, 1500),
          exitCode: res.exitCode,
          error: res.error || undefined,
        };
      }
      case 'send_file_to_mobile': {
        return await this.sendFileToMobile(args.filePath);
      }
      case 'window_and_system_control': {
        const act = String(args.action || '').trim().toLowerCase();
        if (act === 'clipboard_get') return await clipboardTool({ action: 'read' });
        if (act === 'clipboard_set') return await clipboardTool({ action: 'write', text: String(args.query || args.value || '') });
        if (act.startsWith('ui_')) {
          return await uiAutomate({
            action: act.replace(/^ui_/, ''),
            windowTitle: String(args.query || ''),
            controlName: String(args.controlName || ''),
            value: String(args.value || ''),
          });
        }
        const winMap = {
          list_windows: 'list',
          active_window: 'active',
          focus_window: 'focus',
          minimize_window: 'minimize',
          maximize_window: 'maximize',
          restore_window: 'restore',
          snap_left: 'snap_left',
          snap_right: 'snap_right',
          close_window: 'close',
        };
        const mapped = winMap[act] || act;
        return await windowControl({ action: mapped, query: String(args.query || '') });
      }
      case 'manage_reminders': {
        const svc = this.getReminderService?.();
        if (!svc) return { ok: false, error: 'Reminder service unavailable.' };
        const mode = String(args.mode || 'list').trim().toLowerCase();
        if (mode === 'add') {
          return svc.add({ title: args.title, message: args.title, delaySeconds: args.delaySeconds || 60, source: 'mobile' });
        }
        if (mode === 'cancel') return svc.cancel(String(args.id || ''));
        if (mode === 'complete') return svc.complete(String(args.id || ''));
        return svc.list({ includeCompleted: false });
      }
      case 'get_laptop_status':
        return await this._getLaptopStats();
      case 'capture_laptop_screenshot': {
        const shot = await this._captureScreenshot();
        callbacks.onScreenshot?.(shot);
        return { ok: true, note: 'Screenshot captured and sent to phone screen.' };
      }
      case 'remember_memory': {
        const fact = String(args.fact || '').trim();
        if (!fact) return { ok: false, error: 'Nothing to remember.' };
        const memSvc = this.getMemoryService();
        if (memSvc?.remember) {
          return memSvc.remember({ text: fact, source: 'mobile', channel: 'mobile' });
        }
        return { ok: false, error: 'Memory service unavailable.' };
      }
      case 'search_memory': {
        const q = String(args.query || '').trim();
        const memSvc = this.getMemoryService();
        if (memSvc?.search?.recall) {
          const found = memSvc.search.recall({ query: q, queryEn: q, mind: 'voice', k: 6, purpose: 'answer' });
          return { items: (found?.items || []).map((i) => ({ text: i.text, type: i.type, ts: i.ts })) };
        }
        return { items: [] };
      }
      case 'manage_notes_tasks': {
        const mode = String(args.mode || 'list').trim().toLowerCase();
        if (mode === 'add_note') return await this._runPcAction('add_note', { text: args.title });
        if (mode === 'delete_note') return await this._runPcAction('delete_note', { id: args.id });
        if (mode === 'add_task') return await this._runPcAction('add_task', { text: args.title });
        if (mode === 'toggle_task') return await this._runPcAction('toggle_task', { id: args.id });
        if (mode === 'delete_task') return await this._runPcAction('delete_task', { id: args.id });
        return await this._runPcAction('get_notes_tasks', {});
      }
      case 'media_or_system_control':
        return await this._runPcAction(args.action, { url: args.url, app: args.app });
      case 'web_search': {
        delete process.env.GOOGLE_GENAI_USE_VERTEXAI;
        const primaryKey = String(this.getGeminiKey() || '').trim();
        const backupKey = String(this.getGeminiBackupKey() || '').trim();
        const selected = getSelectedGeminiModel({ userDataDir: this.userDataDir, voiceBetaManager: this.getVoiceBetaManager() });
        const keysToTry = [primaryKey, backupKey].filter((k, i, a) => k && a.indexOf(k) === i);
        let lastErr = null;
        for (const key of keysToTry) {
          try {
            const ai = new (loadGoogleGenAI())({ apiKey: key });
            const resp = await generateContentWithFallback(ai, {
              models: buildGeminiModelOrder(selected),
              contents: String(args.query || ''),
              config: { tools: [{ googleSearch: {} }], thinkingConfig: thinkingForGeminiModel(selected) },
            });
            return { answer: resp.text || 'No search answer.' };
          } catch (err) {
            lastErr = err;
          }
        }
        throw lastErr || new Error('Gemini API key missing.');
      }
      default:
        return { error: `Unknown tool: ${name}` };
    }
  }

  _resolveDesktopVoiceProfile(override = {}) {
    const CHARACTER_META = {
      female_soulmate: { name: 'Jasmine', gender: 'female', voiceName: 'Aoede', style: 'soft, warm, playful, emotionally expressive companion' },
      female_girlfriend: { name: 'Jasmine', gender: 'female', voiceName: 'Aoede', style: 'warm, teasing, affectionate girlfriend companion' },
      female_partner: { name: 'Jasmine', gender: 'female', voiceName: 'Aoede', style: 'warm, caring, attentive partner' },
      female_bestie: { name: 'Jasmine', gender: 'female', voiceName: 'Aoede', style: 'casual, upbeat, expressive best friend' },
      female_listener: { name: 'Jasmine', gender: 'female', voiceName: 'Aoede', style: 'calm, gentle, empathetic listener' },
      female_assistant: { name: 'Assistant', gender: 'female', voiceName: 'Aoede', style: 'crisp, poised, sharp chief-of-staff assistant' },
      male_jarvis: { name: 'Jarvis', gender: 'male', voiceName: 'Charon', style: 'calm, composed, witty Jarvis companion' },
      male_bro: { name: 'Bro', gender: 'male', voiceName: 'Charon', style: 'relaxed, street-smart buddy with warm banter' },
      male_boyfriend: { name: 'Boyfriend', gender: 'male', voiceName: 'Charon', style: 'protective, charming, affectionate partner' },
      male_mentor: { name: 'Mentor', gender: 'male', voiceName: 'Charon', style: 'wise, direct, grounded mentor' },
    };

    const vbm = this.getVoiceBetaManager?.();
    let vbConfig = {};
    let activeChar = null;
    try { vbConfig = vbm?.getConfig?.() || {}; } catch {}
    try { activeChar = vbm?.getActiveCharacter?.() || null; } catch {}

    const charId = String(activeChar?.id || vbConfig.characterId || 'female_soulmate').trim();
    const mapped = CHARACTER_META[charId] || null;
    const desktopGender = activeChar?.gender === 'male'
      ? 'male'
      : activeChar?.gender === 'female'
        ? 'female'
        : mapped?.gender || (/^male_/i.test(charId) ? 'male' : 'female');
    const desktopVoiceName = desktopGender === 'male' ? 'Charon' : 'Aoede';
    const desktopEngine = vbConfig.voice === 'tts' ? 'tts' : 'live';
    const characterName = String(activeChar?.name || mapped?.name || (desktopGender === 'male' ? 'Jarvis' : 'Jasmine')).trim();
    const style = mapped?.style || (desktopGender === 'male' ? 'calm, warm, confident companion' : 'warm, caring, natural companion');
    const characterPrompt = String(activeChar?.prompt || '').trim();

    const pref = this._mobileVoicePref || {};
    const choiceRaw = String(override.voiceChoice || pref.voiceChoice || 'auto').trim().toLowerCase();
    const engineRaw = String(override.voiceEngine || pref.voiceEngine || 'auto').trim().toLowerCase();

    let voiceName = desktopVoiceName;
    let gender = desktopGender;
    if (choiceRaw === 'charon' || choiceRaw === 'male') {
      voiceName = 'Charon';
      gender = 'male';
    } else if (choiceRaw === 'aoede' || choiceRaw === 'female' || choiceRaw === 'despina') {
      voiceName = 'Aoede';
      gender = 'female';
    }

    const engine = (engineRaw === 'live' || engineRaw === 'tts') ? engineRaw : desktopEngine;
    const liveModel = require('./gemini-models').DEFAULT_LIVE_MODEL || 'gemini-4-live';

    return {
      characterId: charId,
      characterName: choiceRaw === 'charon' ? (desktopGender === 'male' ? characterName : 'Jarvis') : (choiceRaw === 'aoede' ? (desktopGender === 'female' ? characterName : 'Jasmine') : characterName),
      gender,
      voiceName,
      engine,
      liveModel,
      ttsModel: 'gemini-3.8-flash-tts',
      style,
      characterPrompt,
      desktopEngine,
      desktopVoiceName,
      voiceChoice: choiceRaw || 'auto',
      voiceEnginePref: engineRaw || 'auto',
      syncedWithDesktop: voiceName === desktopVoiceName && engine === desktopEngine,
    };
  }

  _buildJasmineSystemPrompt({ voiceProfile = null, project } = {}) {
    const vp = voiceProfile || this._resolveDesktopVoiceProfile();
    const profile = readJsonSafe(path.join(this.userDataDir, 'user_profile.json'), {});
    const userFacts = [];
    if (profile.name) userFacts.push(`User's name: ${profile.name}`);
    if (profile.location) userFacts.push(`Location: ${profile.location}`);
    if (profile.profession) userFacts.push(`Profession: ${profile.profession}`);
    if (profile.bio) userFacts.push(`About them: ${profile.bio}`);

    let memorySnippet = '';
    try {
      const fm = this.getFileMemoryService();
      const idxPath = fm?.current?.()?.indexPath;
      if (idxPath && fs.existsSync(idxPath)) {
        memorySnippet = fs.readFileSync(idxPath, 'utf8').trim().slice(0, 1800);
      }
    } catch {}

    let activeWindow = '';
    try {
      const snap = this.getAwarenessManager()?.snapshot?.();
      if (snap?.active?.app) {
        activeWindow = `${snap.active.app}${snap.active.title ? ` (${snap.active.title})` : ''}`;
      }
    } catch {}

    const parts = [
      `You are ${vp.characterName || 'Jasmine AI'} (${vp.style}) — the user's personal companion running privately on their Windows laptop and connected securely to their phone over Cloudflare Tunnel or trusted Wi-Fi.`,
      'Reply concisely, naturally, and warmly in the language they use (Hindi, Hinglish, or English). Avoid markdown bullets/asterisks when speaking aloud. Never write robotic disclaimers.',
      'Action-First Control: When asked to perform any task on the laptop, act immediately using `window_and_system_control` (UI automation/windows/clipboard), `manage_reminders` (timers/alarms/reminders), `media_or_system_control` (apps/URLs/volume/media), or `run_laptop_command` without asking unnecessarily.',
      'Use `remember_memory` when they share something worth remembering, and `search_memory` when they ask what you remember.',
    ];
    if (vp.characterPrompt) {
      parts.push(`Desktop character persona (${vp.characterName}):\n${vp.characterPrompt.slice(0, 1400)}`);
    }
    parts.push('Desktop inventory. Distinguish desktop features from actions available on this phone. Only claim live state after verification.\n' + require('./feature-inventory')());
    parts.push('For a whole report, inspect every page in order from the first line through the last. Check overlapping lines on each small scroll and disclose any gaps. Never infer the middle from the first and last pages.');
    if (userFacts.length) parts.push(`User profile: ${userFacts.join(' | ')}`);
    if (activeWindow) parts.push(`Currently open on laptop: ${activeWindow}`);
    try {
      const proj = project !== undefined ? project : this.activeDesktopChatId ? this.getOrganization?.()?.getProjectForChat?.(this.activeDesktopChatId) : null;
      if (proj) {
        parts.push(require('./organization').projectContext(proj));
      }
    } catch {}
    if (memorySnippet) parts.push(`Memory index:\n${memorySnippet}`);
    return parts.join('\n\n');
  }

  async _runGeminiChat({ text = '', audioBase64 = '', audioMimeType = 'audio/mp4', imageBase64 = '', imageMimeType = 'image/jpeg', model = '', wantAudio = false, voiceChoice = '', voiceEngine = '', history = [], project = null, onTool, onScreenshot } = {}) {
    if (!audioBase64 && !imageBase64) {
      const quick = require('../../dist/local-recovery').localReply(text);
      if (quick) return { ok: true, text: quick, model: 'local', toolsUsed: [], audioFallback: true };
    }
    const voiceProfile = this._resolveDesktopVoiceProfile({ voiceChoice, voiceEngine });
    delete process.env.GOOGLE_GENAI_USE_VERTEXAI;
    delete process.env.VERTEXAI_PROJECT;
    delete process.env.VERTEXAI_LOCATION;
    const primaryKey = String(this.getGeminiKey() || '').trim();
    const backupKey = String(this.getGeminiBackupKey() || '').trim();
    const keysToTry = [primaryKey, backupKey].filter((k, i, a) => k && a.indexOf(k) === i);
    if (!keysToTry.length) {
      return { ok: false, error: 'Gemini API key is not configured on laptop Settings -> AI Engine.' };
    }

    const GoogleGenAI = loadGoogleGenAI();
    const selectedModel = (typeof model === 'string' && model.trim().startsWith('gemini-'))
      ? model.trim()
      : getSelectedGeminiModel({ userDataDir: this.userDataDir, voiceBetaManager: this.getVoiceBetaManager() });

    const contents = [];
    for (const h of history.slice(-10)) {
      if (h?.text) contents.push({ role: h.role === 'model' ? 'model' : 'user', parts: [{ text: h.text }] });
    }

    const userParts = [];
    const hasAudio = Boolean(audioBase64);
    const hasImage = Boolean(imageBase64);
    if (hasImage) {
      userParts.push({ inlineData: { data: imageBase64, mimeType: imageMimeType || 'image/jpeg' } });
    }
    if (hasAudio) {
      userParts.push({ inlineData: { data: audioBase64, mimeType: normalizeAudioMime(audioMimeType) } });
      userParts.push({
        text: `${text ? `${text}\n` : ''}Listen carefully, execute any requested laptop action via tools, and format your final reply starting with "<transcript>exact user speech</transcript>" on the first line followed by your concise reply.`,
      });
    } else if (text) {
      userParts.push({ text });
    }
    contents.push({ role: 'user', parts: userParts });

    const systemInstruction = this._buildJasmineSystemPrompt({project});
    const models = buildGeminiModelOrder(selectedModel, [DEFAULT_GEMINI_MODEL, 'gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    const toolsUsed = [];
    let finalRaw = '';
    let activeAi = null;

    for (let step = 0; step < 5; step++) {
      let resp = null;
      let stepErr = null;
      const { failure, fallback } = require('./recovery/control');
      for (const apiKey of keysToTry) {
        const ai = new GoogleGenAI({ apiKey });
        try {
          resp = await generateContentWithFallback(ai, {
            models,
            contents,
            config: {
              systemInstruction,
              perModelThinking: true,
              thinkingConfig: thinkingForGeminiModel(selectedModel) || undefined,
              tools: this._toolDeclarations(),
            },
          });
          activeAi = ai;
          break;
        } catch (err) {
          if (err.code === 'API_BUDGET') return { ok: false, error: err.message };
          stepErr = err;
          if (failure(err) === 'cancelled') break;
        }
      }
      if (!resp) {
        if (stepErr && ['transient', 'limited', 'cancelled'].includes(failure(stepErr))) {
          const reply = fallback(stepErr, { text, imageBase64, audioBase64, executed: step > 0 || toolsUsed.length > 0 });
          if (reply) return reply;
        }
        throw stepErr || new Error('Gemini request failed');
      }

      const candidate = resp.candidates?.[0];
      const parts = candidate?.content?.parts || [];
      const calls = parts.filter((p) => p.functionCall);
      if (!calls.length) {
        finalRaw = (resp.text || parts.map((p) => p.text || '').join('')).trim();
        break;
      }

      contents.push({ role: 'model', parts });
      const responseParts = [];
      for (const part of calls) {
        const fc = part.functionCall;
        toolsUsed.push(fc.name);
        let result;
        try {
          result = await this._executeTool(fc.name, fc.args || {}, { onTool, onScreenshot });
        } catch (toolErr) {
          result = { error: toolErr?.message || String(toolErr) };
        }
        responseParts.push({
          functionResponse: {
            ...(fc.id ? { id: fc.id } : null),
            name: fc.name,
            response: { result },
          },
        });
      }
      contents.push({ role: 'user', parts: responseParts });
    }

    if (!finalRaw && toolsUsed.length && activeAi) {
      try {
        const summaryResp = await generateContentWithFallback(activeAi, {
          models,
          contents,
          config: {
            systemInstruction,
            perModelThinking: true,
            thinkingConfig: thinkingForGeminiModel(selectedModel) || undefined,
          },
        });
        const sParts = summaryResp.candidates?.[0]?.content?.parts || [];
        finalRaw = (summaryResp.text || sParts.map((p) => p.text || '').join('')).trim();
      } catch {}
    }

    const parsed = hasAudio ? parseTranscriptAndReply(finalRaw) : { transcript: '', reply: finalRaw };
    const finalText = (parsed.reply || 'Done.').trim();

    let audioReplyBase64 = '';
    let audioReplyMime = '';
    let audioFallback = false;
    if (wantAudio && activeAi) {
      let spokenSample = finalText;
      if (spokenSample.length > 1200) {
        const cut = spokenSample.slice(0, 1100);
        const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('। '), cut.lastIndexOf('? '), cut.lastIndexOf('! '), cut.lastIndexOf('\n'));
        spokenSample = (lastStop > 400 ? cut.slice(0, lastStop + 1) : cut).trim();
      }
      const tts = spokenSample ? await this._synthesizeSpeech(activeAi, spokenSample, voiceProfile).catch(() => null) : null;
      if (tts) {
        audioReplyBase64 = tts.base64;
        audioReplyMime = tts.mimeType;
      } else {
        audioFallback = true;
      }
    }

    return {
      ok: true,
      text: finalText,
      transcript: parsed.transcript || undefined,
      model: selectedModel,
      toolsUsed,
      audioBase64: audioReplyBase64,
      audioMimeType: audioReplyMime,
      audioFallback,
    };
  }

  _cleanTextForSpeech(text) {
    return String(text || '')
      .replace(/\[[^\]]{1,48}\]/g, ' ')
      .replace(/[*_`#>]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async _synthesizeLiveSpeech(ai, spokenText, voiceProfile = {}) {
    if (!ai?.live?.connect) return null;
    const voiceName = voiceProfile.voiceName || 'Aoede';
    const liveModel = voiceProfile.liveModel || 'gemini-4-live';
    const characterName = voiceProfile.characterName || 'Jasmine';
    const style = voiceProfile.style || 'warm, natural, emotionally expressive companion';
    const chunks = [];
    let session = null;

    return await new Promise((resolve) => {
      let settled = false;
      let sentTurn = false;
      let setupDone = false;
      let setupFallbackTimer = null;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(hardTimer);
        clearTimeout(setupFallbackTimer);
        try { session?.close?.(); } catch {}
        resolve(result);
      };

      const sendPromptOnce = () => {
        if (sentTurn || settled || !session) return;
        sentTurn = true;
        clearTimeout(setupFallbackTimer);
        try {
          session.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: spokenText }] }],
            turnComplete: true,
          });
        } catch {
          finish(null);
        }
      };

      const hardTimer = setTimeout(() => {
        if (chunks.length > 0) {
          const wavBuf = wrapPcmAsWav(Buffer.concat(chunks), 24000, 1, 16);
          finish({ base64: wavBuf.toString('base64'), mimeType: 'audio/wav', voiceName, engine: 'live' });
        } else {
          finish(null);
        }
      }, 16000);

      try { require('./api-cost').reserve(liveModel, true); } catch { finish(null); return; }
      Promise.resolve(ai.live.connect({
        model: liveModel,
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          },
          systemInstruction: `You are ${characterName}'s expressive voice (${style}). Read the exact text provided by the user aloud verbatim in natural Hindi, Hinglish, or English with genuine warmth and emotion matching the Desktop app. Do not answer, comment, translate, or add/remove any word — speak the exact text.`,
        },
        callbacks: {
          onmessage: (msg) => {
            if (msg?.setupComplete) {
              setupDone = true;
              sendPromptOnce();
            }
            const parts = msg?.serverContent?.modelTurn?.parts;
            if (Array.isArray(parts)) {
              for (const p of parts) {
                if (p?.inlineData?.data) {
                  chunks.push(Buffer.from(p.inlineData.data, 'base64'));
                }
              }
            }
            if (msg?.serverContent?.turnComplete) {
              if (chunks.length > 0) {
                const wavBuf = wrapPcmAsWav(Buffer.concat(chunks), 24000, 1, 16);
                finish({ base64: wavBuf.toString('base64'), mimeType: 'audio/wav', voiceName, engine: 'live' });
              } else {
                finish(null);
              }
            }
          },
          onerror: () => finish(null),
          onclose: () => {
            if (chunks.length > 0) {
              const wavBuf = wrapPcmAsWav(Buffer.concat(chunks), 24000, 1, 16);
              finish({ base64: wavBuf.toString('base64'), mimeType: 'audio/wav', voiceName, engine: 'live' });
            } else {
              finish(null);
            }
          },
        },
      })).then((s) => {
        if (settled) {
          try { s?.close?.(); } catch {}
          return;
        }
        session = s;
        if (setupDone) {
          sendPromptOnce();
        } else {
          setupFallbackTimer = setTimeout(sendPromptOnce, 1100);
        }
      }).catch(() => finish(null));
    });
  }

  async _synthesizeClassicTts(ai, spokenText, voiceProfile = {}) {
    const voiceName = voiceProfile.voiceName || 'Aoede';
    const ttsModel = voiceProfile.ttsModel || 'gemini-3.8-flash-tts';
    require('./api-cost').reserve(ttsModel, true);
    const resp = await ai.models.generateContent({
      model: ttsModel,
      contents: [{ role: 'user', parts: [{ text: spokenText }] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName } },
        },
      },
    });
    const part = resp.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (!part?.inlineData?.data) return null;
    const rawBuf = Buffer.from(part.inlineData.data, 'base64');
    const wavBuf = wrapPcmAsWav(rawBuf);
    return {
      base64: wavBuf.toString('base64'),
      mimeType: 'audio/wav',
      voiceName,
      engine: 'tts',
    };
  }

  async _synthesizeSpeech(ai, text, voiceProfile = null) {
    const vp = voiceProfile || this._resolveDesktopVoiceProfile();
    const clean = this._cleanTextForSpeech(text);
    if (!clean || !ai) return null;
    if (vp.engine === 'live') {
      const liveOut = await this._synthesizeLiveSpeech(ai, clean, vp).catch(() => null);
      if (liveOut?.base64) return liveOut;
    }
    return await this._synthesizeClassicTts(ai, clean, vp);
  }

  async _getLaptopStats() {
    const si = loadSi();
    const [load, mem, battery] = await Promise.all([
      si.currentLoad().catch(() => ({ currentLoad: 0 })),
      si.mem().catch(() => ({ active: 0, total: 1 })),
      si.battery().catch(() => ({ hasBattery: false, percent: 100, isCharging: false })),
    ]);
    let activeApp = '';
    try {
      const snap = this.getAwarenessManager()?.snapshot?.();
      if (snap?.active?.app) activeApp = snap.active.app;
    } catch {}
    return {
      hostName: os.hostname(),
      platform: process.platform,
      uptimeMins: Math.round(os.uptime() / 60),
      cpuLoadPercent: Math.round(load.currentLoad || 0),
      ramUsedGb: Number(((mem.active || mem.used || 0) / (1024 ** 3)).toFixed(1)),
      ramTotalGb: Number(((mem.total || 1) / (1024 ** 3)).toFixed(1)),
      batteryPercent: battery.hasBattery ? Math.round(battery.percent || 0) : null,
      isCharging: Boolean(battery.isCharging),
      activeApp,
    };
  }

  _primaryScreenBounds() {
    const { screen } = require('electron');
    const display = screen.getPrimaryDisplay();
    const { x, y, width, height } = display.bounds;
    const scale = process.platform === 'win32' ? display.scaleFactor : 1;
    const origin = process.platform === 'win32' ? screen.dipToScreenPoint({ x, y }) : { x, y };
    return { id: display.id, ...origin, width: Math.round(width * scale), height: Math.round(height * scale) };
  }

  _streamPreset(qualityMode = 'balanced') {
    const q = String(qualityMode || 'balanced').toLowerCase();
    if (q === 'smooth' || q === 'fast') return { maxW: 1280, maxH: 720, jpegQ: 60, intervalMs: 90, quality: 'smooth' };
    if (q === 'crisp' || q === 'hd' || q === 'high') return { maxW: 1920, maxH: 1080, jpegQ: 86, intervalMs: 260, quality: 'crisp' };
    return { maxW: 1600, maxH: 900, jpegQ: 75, intervalMs: 150, quality: 'balanced' };
  }

  _startScreenStream(ws, client, opts = {}) {
    this._stopScreenStream(ws);
    if (!client?.authed || ws.readyState !== WebSocket.OPEN) return;
    const preset = this._streamPreset(opts.quality);
    const state = {
      active: true,
      timer: null,
      inFlight: false,
      lastHash: '',
      preset,
      sentCount: 0,
      lastFpsAt: Date.now(),
      currentFps: 0,
    };
    this._screenStreams.set(ws, state);

    const pump = async () => {
      if (!state.active || ws.readyState !== WebSocket.OPEN || !client.authed || this._isFaceLocked()) {
        this._stopScreenStream(ws);
        return;
      }
      if (state.inFlight || ws.bufferedAmount > 480 * 1024) {
        state.timer = setTimeout(pump, Math.max(80, state.preset.intervalMs));
        return;
      }
      state.inFlight = true;
      const t0 = Date.now();
      try {
        const { maxW, maxH, jpegQ, quality } = state.preset;
        const shot = await this._captureScreenshot({ maxW, maxH, jpegQ });
        if (!state.active || ws.readyState !== WebSocket.OPEN) return;
        const hash = crypto.createHash('sha1').update(shot.buffer).digest('base64url');
        if (hash !== state.lastHash) {
          state.lastHash = hash;
          state.sentCount += 1;
          const now = Date.now();
          let fps = state.currentFps;
          if (now - state.lastFpsAt >= 1000) {
            fps = Number((state.sentCount * 1000 / (now - state.lastFpsAt)).toFixed(1));
            state.currentFps = fps;
            state.sentCount = 0;
            state.lastFpsAt = now;
          }
          ws.send(JSON.stringify({
            type: 'laptop_screenshot',
            stream: true,
            quality,
            fps,
            mimeType: shot.mimeType,
            base64: shot.base64,
            width: shot.width,
            height: shot.height,
            at: now,
          }));
        }
      } catch {} finally {
        state.inFlight = false;
        if (state.active && ws.readyState === WebSocket.OPEN) {
          const elapsed = Date.now() - t0;
          const nextDelay = Math.max(25, state.preset.intervalMs - elapsed);
          state.timer = setTimeout(pump, nextDelay);
        }
      }
    };
    pump();
  }

  _updateScreenStream(ws, opts = {}) {
    const state = this._screenStreams.get(ws);
    if (!state) return;
    state.preset = this._streamPreset(opts.quality);
    state.lastHash = '';
  }

  _stopScreenStream(ws) {
    const state = this._screenStreams.get(ws);
    if (!state) return;
    state.active = false;
    if (state.timer) clearTimeout(state.timer);
    this._screenStreams.delete(ws);
  }

  _stopAllScreenStreams() {
    for (const ws of [...this._screenStreams.keys()]) {
      this._stopScreenStream(ws);
    }
  }

  async _captureScreenshot(opts = true) {
    const cfg = typeof opts === 'object' && opts !== null
      ? opts
      : (opts ? { maxW: 1920, maxH: 1080, jpegQ: 86 } : { maxW: 1280, maxH: 720, jpegQ: 74 });
    const { desktopCapturer } = require('electron');
    const bounds = this._primaryScreenBounds();
    const maxW = Number(cfg.maxW) || 1920;
    const maxH = Number(cfg.maxH) || 1080;
    const jpegQ = Math.max(40, Math.min(95, Number(cfg.jpegQ) || 84));
    const ratio = Math.min(1, maxW / bounds.width, maxH / bounds.height);
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.max(1, Math.round(bounds.width * ratio)),
        height: Math.max(1, Math.round(bounds.height * ratio)),
      },
    });
    const source = sources.find(({ display_id }) => display_id === String(bounds.id))
      || sources.find((s) => /^screen\s*1$/i.test(String(s.name || '')) || /primary/i.test(String(s.name || '')))
      || sources[0]
      || null;
    if (!source || source.thumbnail.isEmpty()) throw new Error('Primary screen preview is unavailable.');
    const { width, height } = source.thumbnail.getSize();
    this._previewBounds = bounds;
    const buffer = source.thumbnail.toJPEG(jpegQ);
    return {
      mimeType: 'image/jpeg',
      buffer,
      base64: buffer.toString('base64'),
      width,
      height,
    };
  }

  async _listSharedFiles(folder = 'shared') {
    fs.mkdirSync(this.downloadsSharedDir, { recursive: true });
    fs.mkdirSync(this.sharedDir, { recursive: true });
    const collect = (dirPath, tag) => {
      try {
        return fs.readdirSync(dirPath, { withFileTypes: true })
          .filter((d) => d.isFile())
          .slice(0, 40)
          .map((d) => {
            const full = path.join(dirPath, d.name);
            try {
              const st = fs.statSync(full);
              return { name: d.name, path: full, size: st.size, mtime: st.mtimeMs, folder: tag };
            } catch {
              return null;
            }
          })
          .filter((item) => item && this._isAllowedShareFile(item.path));
      } catch {
        return [];
      }
    };
    const key = String(folder || 'shared').toLowerCase();
    // Security (HIGH-06): only expose Jasmine's controlled shared folders to mobile clients,
    // never arbitrary user Documents / Desktop / Downloads directories.
    let items = [
      ...collect(this.downloadsSharedDir, 'Downloads/Jasmine Mobile'),
      ...collect(this.sharedDir, 'Mobile Shared'),
    ];
    items = items.sort((a, b) => b.mtime - a.mtime).slice(0, 60);
    return {
      ok: true,
      files: items,
      folder: key === 'shared' ? 'shared' : 'shared',
      controlledScope: true,
      sharedDir: this.downloadsSharedDir,
    };
  }

  _setMobileVoicePref({ voiceChoice = 'auto', voiceEngine = 'auto' } = {}) {
    const cleanChoice = ['auto', 'aoede', 'charon', 'female', 'male'].includes(String(voiceChoice || '').toLowerCase())
      ? String(voiceChoice || '').toLowerCase()
      : 'auto';
    const cleanEngine = ['auto', 'live', 'tts'].includes(String(voiceEngine || '').toLowerCase())
      ? String(voiceEngine || '').toLowerCase()
      : 'auto';
    this._mobileVoicePref = { voiceChoice: cleanChoice, voiceEngine: cleanEngine };
    return this._resolveDesktopVoiceProfile();
  }

  async _deleteSharedFile(targetPath) {
    const raw = String(targetPath || '').trim();
    if (!raw) return { ok: false, error: 'File path is required.' };
    const resolved = path.resolve(raw);
    if (!this._isAllowedShareFile(resolved)) {
      return { ok: false, error: 'This file cannot be removed from mobile sharing.' };
    }
    const cmp = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    const inSharedRoot = [this.downloadsSharedDir, this.sharedDir]
      .filter(Boolean)
      .some((root) => isPathWithin(path.resolve(root), resolved));

    if (inSharedRoot) {
      if (!fs.existsSync(resolved)) {
        this._explicitSharedFiles.delete(cmp);
        return { ok: true, deleted: true, unlinked: false, path: resolved };
      }
      const st = fs.statSync(resolved);
      if (!st.isFile()) {
        return { ok: false, error: 'Only individual shared files can be removed.' };
      }
      fs.unlinkSync(resolved);
      this._explicitSharedFiles.delete(cmp);
      safeSend(this.getMainWindow(), 'mobile-bridge:file-deleted', {
        name: path.basename(resolved),
        path: resolved,
      });
      return { ok: true, deleted: true, unlinked: true, path: resolved };
    }

    if (this._explicitSharedFiles.has(cmp)) {
      this._explicitSharedFiles.delete(cmp);
      return { ok: true, deleted: true, unlinked: false, path: resolved };
    }
    return { ok: false, error: 'Only files inside shared mobile folders can be deleted.' };
  }

  async _handlePcUploadFile(payload = {}) {
    const raw = String(payload.base64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!raw) return { ok: false, error: 'File content is empty.' };
    const buf = Buffer.from(raw, 'base64');
    return await this._saveUploadedBuffer(payload.name, buf, { silent: Boolean(payload.silent) });
  }

  async _saveUploadedBuffer(name, buf, { silent = false } = {}) {
    const cleanName = sanitizeUploadFilename(name);
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      return { ok: false, error: 'File payload is empty.' };
    }
    if (buf.length > MAX_UPLOAD_RAW_BYTES) {
      return { ok: false, error: 'File exceeds 10 MB upload limit.' };
    }
    let targetDir = this.downloadsSharedDir;
    try {
      fs.mkdirSync(targetDir, { recursive: true });
    } catch {
      targetDir = this.sharedDir;
      fs.mkdirSync(targetDir, { recursive: true });
    }
    let dest = path.join(targetDir, cleanName);
    if (fs.existsSync(dest)) {
      const ext = path.extname(cleanName);
      const base = path.basename(cleanName, ext);
      dest = path.join(targetDir, `${base}-${Date.now()}${ext}`);
    }
    fs.writeFileSync(dest, buf);
    const savedName = path.basename(dest);
    const sizeKb = Math.max(1, Math.round(buf.length / 1024));
    const folderLabel = targetDir === this.downloadsSharedDir ? 'Downloads\\Jasmine Mobile' : 'AppData\\mobile-shared';
    console.log(`[MobileBridge] File received from phone: ${savedName} (${sizeKb} KB) -> ${dest}`);

    safeSend(this.getMainWindow(), 'mobile-bridge:file-received', {
      name: savedName,
      path: dest,
      size: buf.length,
      folder: folderLabel,
    });

    // Show a native Windows desktop notification so the user immediately sees received files
    try {
      const { Notification, shell } = require('electron');
      if (Notification?.isSupported?.()) {
        const notif = new Notification({
          title: 'File received from phone',
          body: `${savedName} (${sizeKb} KB) saved in ${folderLabel}. Click to open folder.`,
        });
        notif.on('click', () => {
          try { shell.showItemInFolder(dest); } catch {}
        });
        notif.show();
      }
    } catch {}

    // Record in synced chat unless silent Files-only upload was requested
    if (!silent) {
      try {
        await this._appendSyncedTurn(
          `📎 Sent file to laptop: ${savedName} (${sizeKb} KB)`,
          `File received on laptop and saved to:\n${dest}`,
          ['file_transfer'],
        );
        if (!this._isFaceLocked() && this.clients.size > 0) {
          this._scheduleChatSyncPush();

        }
      } catch {}
    }

    return { ok: true, name: savedName, path: dest, folder: folderLabel, size: buf.length };
  }

  async _saveUploadedFile(name, base64Data) {
    const raw = String(base64Data || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!raw) return { ok: false, error: 'File payload is empty.' };
    const buf = Buffer.from(raw, 'base64');
    return await this._saveUploadedBuffer(name, buf);
  }

  _killInputWorker() {
    if (this._inputWorker) {
      try { this._inputWorker.kill(); } catch {}
      this._inputWorker = null;
    }
    while (this._inputWorkerPending.length) {
      const p = this._inputWorkerPending.shift();
      try { p.resolve({ ok: false, error: 'Input worker stopped' }); } catch {}
    }
    this._inputWorkerBuf = '';
  }

  _ensureInputWorker() {
    if (this._inputWorker && !this._inputWorker.killed && this._inputWorker.exitCode === null) {
      return this._inputWorker;
    }
    const initScript = `
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class JasmineRemoteNative {
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@
[JasmineRemoteNative]::SetProcessDPIAware() | Out-Null
$keyMap = @{
  'enter'='{ENTER}'; 'escape'='{ESC}'; 'esc'='{ESC}'; 'tab'='{TAB}';
  'backspace'='{BACKSPACE}'; 'delete'='{DELETE}'; 'space'=' ';
  'up'='{UP}'; 'down'='{DOWN}'; 'left'='{LEFT}'; 'right'='{RIGHT}';
  'home'='{HOME}'; 'end'='{END}'; 'pgup'='{PGUP}'; 'pgdn'='{PGDN}';
  'alt_tab'='%{TAB}';
  'ctrl_c'='^c'; 'ctrl_v'='^v'; 'ctrl_a'='^a'; 'ctrl_z'='^z'; 'ctrl_s'='^s'; 'ctrl_w'='^w'
}
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if (-not $line) { continue }
  try {
    $data = $line | ConvertFrom-Json
    $kind = [string]$data.kind
    if ($kind -eq 'rel_move') {
      $pt = New-Object JasmineRemoteNative+POINT
      if ([JasmineRemoteNative]::GetCursorPos([ref]$pt)) {
        $nx = [int]($pt.X + [int]$data.dx)
        $ny = [int]($pt.Y + [int]$data.dy)
        [JasmineRemoteNative]::SetCursorPos($nx, $ny) | Out-Null
      }
    } elseif ($kind -eq 'click' -or $kind -eq 'right_click' -or $kind -eq 'double_click' -or $kind -eq 'move' -or $kind -eq 'mouse_down' -or $kind -eq 'mouse_up' -or $kind -eq 'scroll' -or $kind -eq 'hscroll') {
      if ($null -ne $data.bounds -and $null -ne $data.xNorm -and $null -ne $data.yNorm) {
        $px = [int]($data.bounds.x + ([Math]::Max(0.0, [Math]::Min(1.0, [double]$data.xNorm)) * ($data.bounds.width - 1)))
        $py = [int]($data.bounds.y + ([Math]::Max(0.0, [Math]::Min(1.0, [double]$data.yNorm)) * ($data.bounds.height - 1)))
        [JasmineRemoteNative]::SetCursorPos($px, $py) | Out-Null
      }
      if ($kind -eq 'click') {
        [JasmineRemoteNative]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
        [JasmineRemoteNative]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
      } elseif ($kind -eq 'mouse_down') {
        [JasmineRemoteNative]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
      } elseif ($kind -eq 'mouse_up') {
        [JasmineRemoteNative]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
      } elseif ($kind -eq 'right_click') {
        [JasmineRemoteNative]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero)
        [JasmineRemoteNative]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)
      } elseif ($kind -eq 'double_click') {
        [JasmineRemoteNative]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero); [JasmineRemoteNative]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 35
        [JasmineRemoteNative]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero); [JasmineRemoteNative]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
      } elseif ($kind -eq 'scroll') {
        $delta = [int]$data.delta
        if ($delta -eq 0) { $delta = -180 }
        [JasmineRemoteNative]::mouse_event(0x0800, 0, 0, $delta, [UIntPtr]::Zero)
        if ($null -ne $data.hDelta -and [int]$data.hDelta -ne 0) {
          [JasmineRemoteNative]::mouse_event(0x01000, 0, 0, [int]$data.hDelta, [UIntPtr]::Zero)
        }
      } elseif ($kind -eq 'hscroll') {
        $hd = [int]$data.hDelta
        if ($hd -eq 0) { $hd = [int]$data.delta }
        [JasmineRemoteNative]::mouse_event(0x01000, 0, 0, $hd, [UIntPtr]::Zero)
      }
    } elseif ($kind -eq 'type') {
      $txt = [string]$data.text
      if ($txt) {
        $hadPrev = $false
        $prevClip = $null
        $canRestore = $true
        try {
          if ([System.Windows.Forms.Clipboard]::ContainsImage() -or [System.Windows.Forms.Clipboard]::ContainsFileDropList()) {
            $canRestore = $false
          } elseif ([System.Windows.Forms.Clipboard]::ContainsText()) {
            $prevClip = Get-Clipboard -Raw -ErrorAction SilentlyContinue
            if ($null -ne $prevClip) { $hadPrev = $true }
          }
        } catch {}
        if ($canRestore) {
          Set-Clipboard -Value $txt
          Start-Sleep -Milliseconds 30
          [System.Windows.Forms.SendKeys]::SendWait('^v')
          Start-Sleep -Milliseconds 120
          try {
            if ($hadPrev) { Set-Clipboard -Value $prevClip }
            else { [System.Windows.Forms.Clipboard]::Clear() }
          } catch {}
        } else {
          $escaped = $txt -replace '([+^%~(){}\[\]])', '{$1}'
          [System.Windows.Forms.SendKeys]::SendWait($escaped)
        }
      }
    } elseif ($kind -eq 'key') {
      $k = ([string]$data.key).ToLowerInvariant()
      if ($k -eq 'win') {
        [JasmineRemoteNative]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero)
        [JasmineRemoteNative]::keybd_event(0x5B, 0, 2, [UIntPtr]::Zero)
      } elseif ($k -eq 'win_d') {
        [JasmineRemoteNative]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero)
        [JasmineRemoteNative]::keybd_event(0x44, 0, 0, [UIntPtr]::Zero)
        [JasmineRemoteNative]::keybd_event(0x44, 0, 2, [UIntPtr]::Zero)
        [JasmineRemoteNative]::keybd_event(0x5B, 0, 2, [UIntPtr]::Zero)
      } elseif ($keyMap.ContainsKey($k)) {
        [System.Windows.Forms.SendKeys]::SendWait($keyMap[$k])
      }
    }
    [Console]::Out.WriteLine('{"ok":true}')
  } catch {
    $errJson = (@{ ok = $false; error = [string]$_.Exception.Message } | ConvertTo-Json -Compress)
    [Console]::Out.WriteLine($errJson)
  }
}
`;
    const child = spawn(getPsExe(), ['-NoProfile', '-NonInteractive', '-NoExit', '-Command', '-'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this._inputWorker = child;
    this._inputWorkerBuf = '';
    child.stderr?.resume?.();
    child.stdout.on('data', (chunk) => {
      this._inputWorkerBuf += chunk.toString('utf8');
      let nl;
      while ((nl = this._inputWorkerBuf.indexOf('\n')) !== -1) {
        const line = this._inputWorkerBuf.slice(0, nl).trim();
        this._inputWorkerBuf = this._inputWorkerBuf.slice(nl + 1);
        if (!line) continue;
        const pending = this._inputWorkerPending.shift();
        if (pending) {
          try { pending.resolve(JSON.parse(line)); } catch { pending.resolve({ ok: true }); }
        }
      }
    });
    child.on('exit', () => {
      if (this._inputWorker === child) this._inputWorker = null;
      while (this._inputWorkerPending.length) {
        const p = this._inputWorkerPending.shift();
        p.resolve({ ok: false, error: 'Input worker exited' });
      }
    });
    child.stdin.write(`${initScript}\n`);
    return child;
  }

  async _sendScreenInput(inputPayload = {}) {
    if (process.platform !== 'win32') return { ok: false, error: 'Remote input only supported on Windows.' };
    const { kind, xNorm, yNorm } = inputPayload;
    const hasCoords = xNorm != null || yNorm != null;
    const isPointerKind = ['click', 'right_click', 'double_click', 'move', 'mouse_down', 'mouse_up'].includes(kind);
    let bounds;
    if (kind === 'move' || (hasCoords && (isPointerKind || kind === 'scroll' || kind === 'hscroll'))) {
      if (!Number.isFinite(xNorm) || !Number.isFinite(yNorm)) {
        return { ok: false, error: 'Tap a point on the laptop screen.' };
      }
      bounds = this._primaryScreenBounds();
    }
    return await new Promise((resolve) => {
      const child = this._ensureInputWorker();
      const timer = setTimeout(() => {
        const idx = this._inputWorkerPending.findIndex((p) => p.resolve === done);
        if (idx !== -1) this._inputWorkerPending.splice(idx, 1);
        resolve({ ok: false, error: 'Input timeout' });
      }, 4000);
      const done = (res) => {
        clearTimeout(timer);
        resolve(res);
      };
      this._inputWorkerPending.push({ resolve: done });
      try {
        child.stdin.write(`${JSON.stringify({ ...inputPayload, bounds })}\n`);
      } catch (err) {
        const idx = this._inputWorkerPending.findIndex((p) => p.resolve === done);
        if (idx !== -1) this._inputWorkerPending.splice(idx, 1);
        clearTimeout(timer);
        this._killInputWorker();
        resolve({ ok: false, error: err?.message || 'Input write failed' });
      }
    });
  }

  async _runPcAction(action, payload = {}, send = null) {
    switch (action) {
      case 'get_status':
        return { ok: true, stats: await this._getLaptopStats() };
      case 'screenshot': {
        const preset = payload.quality ? this._streamPreset(payload.quality) : { maxW: 1920, maxH: 1080, jpegQ: 86 };
        const shot = await this._captureScreenshot(preset);
        if (send) send({ type: 'laptop_screenshot', mimeType: shot.mimeType, base64: shot.base64, width: shot.width, height: shot.height });
        return { ok: true, mimeType: shot.mimeType, base64: shot.base64, width: shot.width, height: shot.height };
      }
      case 'screen_click':
      case 'screen_right_click':
      case 'screen_double_click':
      case 'screen_move':
      case 'screen_rel_move':
      case 'screen_mouse_down':
      case 'screen_mouse_up':
      case 'screen_scroll':
      case 'screen_hscroll':
      case 'screen_type':
      case 'screen_key': {
        const kind = action.replace(/^screen_/, '');
        const res = await this._sendScreenInput({ ...payload, kind });
        if (res.ok && payload.returnShot === true) {
          await new Promise((r) => setTimeout(r, 80));
          const shot = await this._captureScreenshot(this._streamPreset(payload.quality)).catch(() => null);
          if (shot) {
            if (send) send({ type: 'laptop_screenshot', mimeType: shot.mimeType, base64: shot.base64, width: shot.width, height: shot.height });
            return { ok: true, screenshot: { mimeType: shot.mimeType, base64: shot.base64, width: shot.width, height: shot.height } };
          }
        }
        return res;
      }
      case 'get_notes_tasks':
        return {
          ok: true,
          notes: readJsonSafe(this.paths.getNotesPath(), []).slice(0, 40),
          tasks: readJsonSafe(this.paths.getTasksPath(), []).slice(0, 40),
        };
      case 'add_note': {
        const text = String(payload.text || '').trim();
        if (!text) return { ok: false, error: 'Empty note' };
        const localStore = new LocalNotesTasksStore({paths:this.paths});
        const notes = localStore.readNotes();
        const item = normalizeNote({
          id: crypto.randomUUID(),
          title: String(payload.title || text.slice(0, 80)),
          body: text,
          content: text,
          updatedAt: Date.now(),
        });
        notes.unshift(item);
        localStore.writeNotes(notes);
        safeSend(this.getMainWindow(), 'mobile-bridge:notes-tasks-synced', { notes });
        return { ok: true, item, notes: notes.slice(0, 40) };
      }
      case 'delete_note': {
        const localStore = new LocalNotesTasksStore({paths:this.paths});
        const notes = localStore.readNotes().filter((n) => n && n.id !== payload.id);
        localStore.writeNotes(notes);
        safeSend(this.getMainWindow(), 'mobile-bridge:notes-tasks-synced', { notes });
        return { ok: true, id: payload.id, notes: notes.slice(0, 40) };
      }
      case 'add_task': {
        const text = String(payload.text || '').trim();
        if (!text) return { ok: false, error: 'Empty task' };
        const localStore = new LocalNotesTasksStore({paths:this.paths});
        const tasks = localStore.readTasks();
        const item = normalizeTask({
          id: crypto.randomUUID(),
          title: text.slice(0, 200),
          text: text.slice(0, 200),
          status: 'open',
          completed: false,
          source: 'mobile',
          createdAt: Date.now(),
        });
        tasks.unshift(item);
        localStore.writeTasks(tasks);
        safeSend(this.getMainWindow(), 'mobile-bridge:notes-tasks-synced', { tasks });
        return { ok: true, item, tasks: tasks.slice(0, 40) };
      }
      case 'toggle_task': {
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const localStore = new LocalNotesTasksStore({paths:this.paths});
        const tasks = localStore.readTasks().map((t) => {
          if (!t || t.id !== payload.id) return t;
          const nextDone = typeof payload.completed === 'boolean' ? payload.completed : !(t.status === 'done' || t.completed === true);
          return normalizeTask({
            ...t,
            status: nextDone ? 'done' : 'open',
            completed: nextDone,
            completed_at: nextDone ? nowIso : null,
            updated_at: nowIso,
            updatedAt: nowMs,
          });
        });
        if (!tasks.some(t => t.id === payload.id)) return {ok:false,error:'Task not found'};
        localStore.writeTasks(tasks);
        safeSend(this.getMainWindow(), 'mobile-bridge:notes-tasks-synced', { tasks });
        return { ok: true, id: payload.id, tasks: tasks.slice(0, 40) };
      }
      case 'delete_task': {
        const localStore = new LocalNotesTasksStore({paths:this.paths});
        const tasks = localStore.readTasks().filter((t) => t && t.id !== payload.id);
        localStore.writeTasks(tasks);
        safeSend(this.getMainWindow(), 'mobile-bridge:notes-tasks-synced', { tasks });
        return { ok: true, id: payload.id, tasks: tasks.slice(0, 40) };
      }
      case 'get_reminders': {
        const svc = this.getReminderService?.();
        return svc ? svc.list({ includeCompleted: Boolean(payload.includeCompleted) }) : { ok: false, error: 'Reminder service unavailable' };
      }
      case 'add_reminder': {
        const svc = this.getReminderService?.();
        if (!svc) return { ok: false, error: 'Reminder service unavailable' };
        return svc.add({ title: payload.title, message: payload.message || payload.title, delaySeconds: payload.delaySeconds || 60, dueAt: payload.dueAt, source: 'mobile' });
      }
      case 'cancel_reminder': {
        const svc = this.getReminderService?.();
        return svc ? svc.cancel(String(payload.id || '')) : { ok: false, error: 'Reminder service unavailable' };
      }
      case 'clipboard_get':
        return await clipboardTool({ action: 'read' });
      case 'clipboard_set':
        return await clipboardTool({ action: 'write', text: String(payload.text || '') });
      case 'list_files':
        return await this._listSharedFiles(payload.folder || 'shared');
      case 'push_file':
        return await this.sendFileToMobile(payload.path);
      case 'upload_file':
        return await this._handlePcUploadFile(payload);
      case 'delete_file':
        return await this._deleteSharedFile(payload.path);
      case 'get_voice_profile':
        return { ok: true, voiceProfile: this._resolveDesktopVoiceProfile() };
      case 'set_voice_pref':
        return { ok: true, voiceProfile: this._setMobileVoicePref(payload || {}) };
      case 'list_workspace':
        return await this._getMobileWorkspaceSnapshot();
      case 'switch_chat':
        return await this._switchMobileWorkspaceChat(payload?.chatId);
      case 'new_chat':
        return await this._createMobileWorkspaceChat(payload || {});
      case 'list_windows':
        return await windowControl({ action: 'list' });
      case 'focus_window':
      case 'minimize_window':
      case 'maximize_window':
      case 'restore_window':
      case 'close_window':
      case 'snap_left':
      case 'snap_right': {
        const mapped = action.replace(/_window$/, '');
        return await windowControl({ action: mapped, query: String(payload.query || ''), pid: payload.pid });
      }
      case 'list_processes': {
        const ps = 'Get-Process | Where-Object { $_.MainWindowTitle -or $_.CPU -gt 0.5 } | Sort-Object -Property CPU -Descending | Select-Object -First 25 Id,ProcessName,@{N="MemMB";E={[math]::Round($_.WorkingSet64/1MB,1)}},MainWindowTitle | ConvertTo-Json -Compress';
        const r = await this._execQuickPs(ps);
        if (!r.ok) return r;
        try {
          const parsed = JSON.parse(String(r.stdout || '[]').trim() || '[]');
          return { ok: true, processes: Array.isArray(parsed) ? parsed : [parsed] };
        } catch {
          return { ok: true, processes: [] };
        }
      }
      case 'kill_process': {
        const pid = Number(payload.pid);
        const name = String(payload.name || '').trim().toLowerCase().replace(/\.exe$/, '');
        if (name && (BLOCKED_PROCESS_NAMES.has(name) || BLOCKED_PROCESS_NAMES.has(`${name}.exe`))) {
          return { ok: false, error: `Refused: ${name} is a protected system, Cloudflare, or Jasmine process.` };
        }
        if (Number.isInteger(pid) && pid > 4) {
          if (pid === process.pid || pid === process.ppid) {
            return { ok: false, error: 'Cannot terminate Jasmine desktop process remotely.' };
          }
          const checkRes = await this._execQuickPs(`$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if (-not $p) { 'NOT_FOUND' } else { [string]$p.ProcessName }`);
          const resolvedName = String(checkRes.stdout || '').trim().toLowerCase();
          if (!resolvedName || resolvedName === 'not_found') {
            return { ok: false, error: `Process ${pid} not found.` };
          }
          if (BLOCKED_PROCESS_NAMES.has(resolvedName) || BLOCKED_PROCESS_NAMES.has(`${resolvedName}.exe`)) {
            return { ok: false, error: `Refused: PID ${pid} (${resolvedName}) is a protected system, Cloudflare, or Jasmine process.` };
          }
          return await this._execQuickPs(`Stop-Process -Id ${pid} -Force`);
        }
        if (/^[a-z0-9._-]{2,48}$/i.test(name)) {
          return await this._execQuickPs(`Stop-Process -Name '${name}' -Force`);
        }
        return { ok: false, error: 'Valid non-system PID or process name required.' };
      }
      case 'lock_screen':
        return await this._execQuickPs('rundll32.exe user32.dll,LockWorkStation');
      case 'sleep_pc':
        return await this._execQuickPs('Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState([System.Windows.Forms.PowerState]::Suspend, $false, $false) | Out-Null');
      case 'shutdown_pc':
        return await this._execQuickPs('shutdown.exe /s /t 30 /c "Jasmine Mobile Bridge scheduled shutdown (30s)"');
      case 'shutdown_abort':
        return await this._execQuickPs('shutdown.exe /a');
      case 'volume_up':
        return await this._sendWindowsVirtualKey(175);
      case 'volume_down':
        return await this._sendWindowsVirtualKey(174);
      case 'volume_mute':
        return await this._sendWindowsVirtualKey(173);
      case 'media_play_pause':
        return await this._sendWindowsVirtualKey(179);
      case 'media_next':
        return await this._sendWindowsVirtualKey(176);
      case 'media_prev':
        return await this._sendWindowsVirtualKey(177);
      case 'open_url': {
        const target = normalizeHttpUrl(payload.url);
        if (!target) return { ok: false, error: 'Invalid URL (use a valid http/https domain like https://youtube.com)' };
        const { shell } = require('electron');
        await shell.openExternal(target);
        return { ok: true, opened: target };
      }
      case 'open_app': {
        const rawApp = String(payload.app || '').trim().toLowerCase();
        if (!rawApp) return { ok: false, error: 'App name required' };
        const mapped = APP_SHORTCUTS[rawApp];
        const safeTarget = mapped || (/^[a-z0-9._-]{1,40}$/i.test(rawApp) ? rawApp : null);
        if (!safeTarget) return { ok: false, error: 'Unsupported app name' };
        if (safeTarget.endsWith(':')) {
          const { shell } = require('electron');
          await shell.openExternal(safeTarget);
          return { ok: true, opened: safeTarget };
        }
        const ps = `Start-Process -FilePath '${safeTarget.replace(/'/g, "''")}'`;
        return await this._execQuickPs(ps);
      }
      case 'run_command': {
        const verdict = validateBridgeCommand(payload.command);
        if (!verdict.ok) return { ok: false, error: verdict.reason };
        const startedAt = Date.now();
        const res = await this._execQuickPs(verdict.command);
        if (Date.now() - startedAt >= 2500) {
          this.pushTaskNotification({
            title: res.ok ? 'Laptop command finished' : 'Laptop command error',
            message: String(res.stdout || res.stderr || payload.command || '').trim().slice(0, 180) || 'Command complete.',
            kind: res.ok ? 'command_done' : 'command_error',
          });
        }
        return res;
      }
      default:
        return { ok: false, error: `Unsupported action: ${action}` };
    }
  }

  async _sendWindowsVirtualKey(vk) {
    const code = Number(vk);
    const cmd = `$w = New-Object -ComObject WScript.Shell; $w.SendKeys([char]${code})`;
    return await this._execQuickPs(cmd);
  }

  async _execQuickPs(command) {
    const { promise } = createWindowsShellRun({
      command,
      cwd: os.homedir(),
      timeoutMs: 20000,
    });
    const res = toExecResult(await promise);
    return {
      ok: res.success,
      stdout: res.stdout || '',
      stderr: res.stderr || '',
      error: res.error || null,
      exitCode: res.exitCode,
    };
  }
}

module.exports = { MobileBridge, DEFAULT_BRIDGE_PORT };
