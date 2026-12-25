'use strict';

const dns = require('dns');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { execFile } = require('child_process');

const DANGEROUS_COMMAND_RULES = [
  {
    re: /\b(format-volume|format-partition|clear-disk|initialize-disk|diskpart|bcdedit|bootrec|cipher\s+\/w)\b/is,
    reason: 'Disk formatting, partitioning, or boot configuration edits are blocked.',
  },
  {
    re: /\b(vssadmin\s+delete\s+shadows|wbadmin\s+delete|wmic\s+shadowcopy\s+delete)\b/is,
    reason: 'Shadow copy and backup deletion commands are blocked.',
  },
  {
    re: /\b(rm\s+-rf\s+\/|del\s+\/[sfq]+.*\*|rd\s+\/s\s+\/q\s+[a-z]:\\($|windows|program files|users)|remove-item\b[\s\S]*?(-recurse|-r)[\s\S]*?([a-z]:\\($|windows|program files|users)|~\\?|%userprofile%|documents\\?$|desktop\\?$|downloads\\?$))/is,
    reason: 'Recursive deletion of root, OS, or top-level user directories is blocked.',
  },
  {
    re: /\breg\s+(delete|add)\s+HKLM\\(SAM|SECURITY|SYSTEM)\b/is,
    reason: 'Editing critical HKLM security/system registry hives is blocked.',
  },
  {
    re: /\b(invoke-expression|iex)\b[\s\S]*?(irm|iwr|invoke-webrequest|invoke-restmethod|downloadstring|frombase64string)/is,
    reason: 'Download-and-execute or obfuscated Invoke-Expression chains are blocked.',
  },
  {
    re: /\b(irm|iwr|invoke-webrequest|invoke-restmethod|curl|wget)\b[\s\S]*?\|\s*(iex|invoke-expression|powershell|pwsh|cmd|bash|sh)\b/is,
    reason: 'Piping remote downloads straight into a shell is blocked.',
  },
  {
    re: /(?:^|\s)[-/](?:e(?:n(?:c(?:o(?:d(?:e(?:d(?:c(?:o(?:m(?:m(?:a(?:n(?:d)?)?)?)?)?)?)?)?)?)?)?)?)?|ec)(?:[\s:]+)["']?[A-Za-z0-9+/=\s]{8,}/is,
    reason: 'Encoded PowerShell payloads are blocked.',
  },
  {
    re: /(secret_[\w*?-]*\.json|[\w*?-]*_key\.json|voice_beta\.json|mobile_bridge\.json|google_(?:oauth|account)\.json|face_?lock\.json|auth\.json|update_config\.json|memory\.db(?:-wal|-shm)?|(?:^|[\\/\s'"])\.env(?:\.[\w.-]+)?(?:$|[\\/\s'"])|\.ssh[\\/]|id_rsa|id_ed25519|\.(?:kdbx|pfx|p12|pem|key)\b)/is,
    reason: 'Direct shell access to encrypted credential, database, or key files is blocked.',
  },
  {
    re: /(start menu[\\/]programs[\\/]startup|\$profile\b|currentversion[\\/]run\b)/is,
    reason: 'Modifying shell profiles or Windows startup persistence entries is blocked.',
  },
  {
    re: /169\.254\.169\.254|metadata\.google\.internal/i,
    reason: 'Cloud instance metadata URLs are blocked.',
  },
];

/**
 * Validate a shell command before execution from IPC or MobileBridge.
 * @returns {{ ok: true, command: string } | { ok: false, error: string, reason: string }}
 */
function validateShellCommand(command) {
  const clean = String(command || '').trim();
  if (!clean) return { ok: false, error: 'Command is empty.', reason: 'Command is empty.' };
  if (clean.length > 4000) return { ok: false, error: 'Command is too long.', reason: 'Command is too long.' };
  for (const rule of DANGEROUS_COMMAND_RULES) {
    if (rule.re.test(clean)) {
      const msg = `Blocked for safety: ${rule.reason}`;
      return { ok: false, error: msg, reason: msg };
    }
  }
  return { ok: true, command: clean };
}

function resolveRealOrLexical(inputPath) {
  const lexical = path.resolve(String(inputPath || ''));
  const realpath = fs.realpathSync.native || fs.realpathSync;
  try {
    return realpath(lexical);
  } catch {
    const trailing = [];
    let cur = lexical;
    while (true) {
      const parent = path.dirname(cur);
      if (parent === cur) break;
      trailing.unshift(path.basename(cur));
      cur = parent;
      try {
        return path.join(realpath(cur), ...trailing);
      } catch {
        // climb until existing ancestor
      }
    }
    return lexical;
  }
}

/**
 * Check whether childPath resolves strictly inside parentDir (resolving symlinks/NTFS junctions).
 */
function isPathWithin(parentDir, childPath) {
  if (!parentDir || !childPath) return false;
  const root = resolveRealOrLexical(parentDir);
  const target = resolveRealOrLexical(childPath);
  const rootCmp = process.platform === 'win32' ? root.toLowerCase() : root;
  const targetCmp = process.platform === 'win32' ? target.toLowerCase() : target;
  const sep = rootCmp.endsWith(path.sep) ? '' : path.sep;
  return targetCmp === rootCmp || targetCmp.startsWith(rootCmp + sep);
}

const PROTECTED_JASMINE_FILES = new Set([
  'secret_key.json',
  'openrouter_key.json',
  'groq_key.json',
  'openai_key.json',
  'voice_beta.json',
  'mobile_bridge.json',
  'google_oauth.json',
  'google_account.json',
  'face_lock.json',
  'facelock.json',
  'auth.json',
  'update_config.json',
  'memory.db',
  'memory.db-wal',
  'memory.db-shm',
]);

const DANGEROUS_EXECUTABLE_EXTS = new Set([
  '.exe', '.bat', '.cmd', '.com', '.ps1', '.psm1', '.psd1',
  '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.hta',
  '.msi', '.msp', '.scr', '.pif', '.lnk', '.cpl', '.reg', '.jar', '.dll',
]);

function isDangerousExecutablePath(targetPath) {
  const ext = path.extname(String(targetPath || '').trim()).toLowerCase();
  return Boolean(ext && DANGEROUS_EXECUTABLE_EXTS.has(ext));
}

/**
 * Check whether an absolute filesystem path targets sensitive credentials or critical OS trees.
 */
function isSensitiveOrSystemPath(targetPath, appDataDirs = [], options = {}) {
  const resolved = resolveRealOrLexical(targetPath);
  const norm = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  const destructive = Boolean(options && options.destructive);
  const allowUserAttachments = Boolean(options && options.allowUserAttachments) && !destructive;

  const baseName = path.basename(norm);
  if (
    PROTECTED_JASMINE_FILES.has(baseName)
    || baseName.endsWith('_key.json')
    || /^secret_.*\.json$/i.test(baseName)
    || /^\.env(?:\..+)?$/i.test(baseName)
  ) {
    return 'Access to credential, environment, or token files is restricted.';
  }
  if (
    /([\\/]|^)\.ssh([\\/]|$)/i.test(norm)
    || /\.(kdbx|pfx|p12|pem|key)$/i.test(baseName)
    || /^(id_rsa|id_ed25519|id_ecdsa)$/i.test(baseName)
  ) {
    return 'Access to SSH/keystore/private-key files is restricted.';
  }
  if (/microsoft[\\/]windows[\\/]start menu[\\/]programs[\\/]startup/i.test(norm)) {
    return 'Access to Windows Startup persistence folder is restricted.';
  }
  const defaultAppData = process.env.APPDATA
    ? [path.join(process.env.APPDATA, 'Jasmine AI'), path.join(process.env.APPDATA, 'jasmine_ai')]
    : [];
  const attachmentSubdirs = ['project-files', 'voice-beta-attachments', 'mobile-shared'];
  for (const dir of [...appDataDirs, ...defaultAppData].filter(Boolean)) {
    const resolvedDir = resolveRealOrLexical(dir);
    if (isPathWithin(resolvedDir, resolved)) {
      const inAttachmentSubdir = allowUserAttachments && attachmentSubdirs.some((sub) => {
        const subDir = path.join(resolvedDir, sub);
        return isPathWithin(subDir, resolved) && resolved.toLowerCase() !== subDir.toLowerCase();
      });
      if (!inAttachmentSubdir) {
        return 'Direct manipulation of internal Jasmine security/database/profile files is restricted.';
      }
    }
    if (destructive && isPathWithin(resolved, resolvedDir)) {
      return 'Destructive operation on a parent directory of Jasmine application data is blocked.';
    }
  }

  if (process.platform === 'win32') {
    const winRoot = path.parse(resolved).root.toLowerCase();
    const blockedTrees = [
      winRoot,
      path.join(winRoot, 'windows').toLowerCase(),
      path.join(winRoot, 'program files').toLowerCase(),
      path.join(winRoot, 'program files (x86)').toLowerCase(),
      path.join(winRoot, 'programdata', 'microsoft').toLowerCase(),
    ];
    if (blockedTrees[0] === norm) return 'Direct filesystem operation on drive root is blocked.';
    for (const tree of blockedTrees.slice(1)) {
      if (isPathWithin(tree, resolved)) {
        return `Modification inside protected OS directory (${tree}) is blocked.`;
      }
    }
  } else if (norm === '/' || isPathWithin('/etc', resolved) || isPathWithin('/usr', resolved) || isPathWithin('/System', resolved)) {
    return 'Access inside protected OS directory is blocked.';
  }
  return null;
}

function isPrivateIpAddress(rawIp) {
  let ip = String(rawIp || '').trim().toLowerCase();
  if (!ip) return true;
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  const ver = net.isIP(ip);
  if (ver === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT / Cloudflare WARP Zero Trust
    if (a >= 224) return true; // multicast/reserved
    return false;
  }
  if (ver === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (/^(fe[89ab]|fc|fd|ff)/.test(ip)) return true;
    return false;
  }
  return true;
}

/**
 * Validate external HTTP/HTTPS URL and resolve DNS records to prevent SSRF via
 * decimal/octal IPs, IPv4-mapped IPv6, localhost aliases, or DNS rebinding.
 */
async function resolveAndVerifyPublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, error: 'Invalid URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Blocked unsupported URL protocol' };
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, error: 'Blocked private or local network URL' };
  }
  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) return { ok: false, error: 'Blocked private or local network IP' };
    return { ok: true, url: parsed.toString(), hostname: host, address: host, addresses: [host] };
  }
  try {
    const addrs = await dns.promises.lookup(host, { all: true });
    if (!addrs || !addrs.length) return { ok: false, error: 'Could not resolve host' };
    for (const entry of addrs) {
      if (isPrivateIpAddress(entry.address)) {
        return { ok: false, error: 'Blocked private or local network URL target' };
      }
    }
    const list = addrs.map((entry) => entry.address);
    return { ok: true, url: parsed.toString(), hostname: host, address: list[0], addresses: list };
  } catch (err) {
    return { ok: false, error: `DNS lookup failed: ${err.message}` };
  }
}

function escapeRegex(text) {
  return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getWindowsPowerShellPath() {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const full = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return fs.existsSync(full) ? full : 'powershell.exe';
}

/**
 * Move a file or directory to the Windows Recycle Bin safely when possible.
 */
function deleteToRecycleBin(targetPath) {
  return new Promise((resolve, reject) => {
    const resolved = path.resolve(String(targetPath || ''));
    if (!fs.existsSync(resolved)) {
      resolve({ ok: true, missing: true });
      return;
    }
    if (process.platform !== 'win32') {
      try {
        const { shell } = require('electron');
        if (shell?.trashItem) {
          shell.trashItem(resolved).then(() => resolve({ ok: true, recycled: true })).catch(reject);
          return;
        }
      } catch {
        // non-Electron fallback
      }
      reject(new Error('System trash/recycle bin is unavailable in this environment.'));
      return;
    }
    const escaped = resolved.replace(/'/g, "''");
    const script = [
      'Add-Type -AssemblyName Microsoft.VisualBasic',
      `$p = '${escaped}'`,
      'if (Test-Path -LiteralPath $p -PathType Container) {',
      "  [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin')",
      '} else {',
      "  [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin')",
      '}',
    ].join('; ');
    execFile(
      getWindowsPowerShellPath(),
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 15000 },
      (err) => {
        if (err) reject(err);
        else resolve({ ok: true, recycled: true });
      },
    );
  });
}

module.exports = {
  validateShellCommand,
  isPathWithin,
  isSensitiveOrSystemPath,
  isDangerousExecutablePath,
  isPrivateIpAddress,
  resolveAndVerifyPublicUrl,
  escapeRegex,
  getWindowsPowerShellPath,
  deleteToRecycleBin,
};
