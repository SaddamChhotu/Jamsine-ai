const fs = require('fs');
let rawFs = fs;
try {
  if (process.versions?.electron) {
    rawFs = require('original-fs');
  }
} catch {
  rawFs = fs;
}
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { spawn } = require('child_process');
const JSZip = require('jszip');
const { stageDelta } = require('./incremental-update');

function withNoAsar(fn) {
  const prev = process.noAsar;
  process.noAsar = true;
  try {
    return fn();
  } finally {
    process.noAsar = prev;
  }
}

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

/** Parse semver string into comparable parts, or null if invalid. */
function parseSemver(raw) {
  const match = SEMVER_RE.exec(String(raw || '').trim().replace(/^v/i, ''));
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] || '',
  };
}

/** Compare two semver strings: returns 1 if a > b, -1 if a < b, 0 if equal. */
function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre);
}

/** Resolve active app version preferring bundled package.json (reflects patched app.asar). */
function getEffectiveAppVersion(app, fallbackPackageJsonPath) {
  const candidates = [
    fallbackPackageJsonPath,
    app && typeof app.getAppPath === 'function' ? path.join(app.getAppPath(), 'package.json') : null,
    path.join(__dirname, '..', '..', 'package.json'),
  ].filter(Boolean);

  for (const pkgPath of candidates) {
    try {
      if (!fs.existsSync(pkgPath)) continue;
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg && parseSemver(pkg.version)) return String(pkg.version).trim();
    } catch {}
  }
  try {
    return String(app?.getVersion?.() || '3.1.25');
  } catch {
    return '3.1.25';
  }
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = rawFs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
  });
}

function isAllowedUpdateUrl(urlStr) {
  try {
    const parsed = new URL(String(urlStr || '').trim());
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
    if (isLoopback) return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    if (process.env.JASMINE_ALLOW_REMOTE_UPDATE_URL === '1') return parsed.protocol === 'https:';
    return false;
  } catch {
    return false;
  }
}

function fetchBufferFromUrl(urlStr, timeoutMs = 15000, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    if (!isAllowedUpdateUrl(urlStr)) {
      reject(new Error('Blocked non-local update feed URL'));
      return;
    }
    const client = urlStr.startsWith('https:') ? https : http;
    const req = client.get(urlStr, { timeout: timeoutMs }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) {
          reject(new Error('Too many redirects'));
          return;
        }
        const nextUrl = new URL(res.headers.location, urlStr).toString();
        resolve(fetchBufferFromUrl(nextUrl, timeoutMs, redirectsLeft - 1));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Request timeout')));
    req.on('error', reject);
  });
}

function downloadUrlToFile(urlStr, destPath, onProgress, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    if (!isAllowedUpdateUrl(urlStr)) {
      reject(new Error('Blocked non-local update download URL'));
      return;
    }
    const client = urlStr.startsWith('https:') ? https : http;
    const req = client.get(urlStr, { timeout: 30000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) {
          reject(new Error('Too many redirects'));
          return;
        }
        const nextUrl = new URL(res.headers.location, urlStr).toString();
        resolve(downloadUrlToFile(nextUrl, destPath, onProgress, redirectsLeft - 1));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Download failed: HTTP ${res.statusCode}`));
        return;
      }
      const total = Number(res.headers['content-length'] || 0);
      let transferred = 0;
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      const out = fs.createWriteStream(destPath);
      res.on('data', (chunk) => {
        transferred += chunk.length;
        if (onProgress) onProgress(transferred, total);
      });
      res.on('error', (err) => {
        out.destroy();
        reject(err);
      });
      out.on('error', reject);
      out.on('finish', () => resolve({ total: total || transferred }));
      res.pipe(out);
    });
    req.on('timeout', () => req.destroy(new Error('Download timeout')));
    req.on('error', reject);
  });
}

function isDirWritable(dirPath) {
  try {
    const probe = path.join(dirPath, `.write-probe-${process.pid}-${Date.now()}.tmp`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

class LocalUpdater {
  constructor(options) {
    this.app = options.app;
    this.userDataDir = options.userDataDir;
    this.resourcesDir = options.resourcesDir || process.resourcesPath || path.join(__dirname, '..', '..', '..', 'resources');
    this.appExePath = options.appExePath || process.execPath;
    this.packageJsonPath = options.packageJsonPath || path.join(__dirname, '..', '..', 'package.json');
    this.getMainWindow = options.getMainWindow || (() => null);
    this.onRequestRestart = options.onRequestRestart;
    this.beforeInstall = options.beforeInstall;

    this.configPath = path.join(this.userDataDir, 'update_config.json');
    this.updatesWorkDir = path.join(this.userDataDir, 'updates');
    this.defaultFeedDir = path.join(
      process.env.LOCALAPPDATA || this.userDataDir,
      'JasmineAI',
      'Releases',
    );

    this.lastStatus = { status: 'idle' };
    this.pendingRelease = null;
    this.stagedUpdate = null;
    this.isChecking = false;
    this.isDownloading = false;
    this.isInstalling = false;
    this.watcher = null;
    this.pollTimer = null;
    this.startupTimer = null;
    this.watchDebounce = null;
    this.started = false;
  }

  getConfig() {
    const saved = readJsonSafe(this.configPath, {});
    return {
      autoUpdateEnabled: saved.autoUpdateEnabled !== false,
      feedDir: typeof saved.feedDir === 'string' && saved.feedDir.trim() ? saved.feedDir.trim() : null,
      feedUrl: typeof saved.feedUrl === 'string' && saved.feedUrl.trim() ? saved.feedUrl.trim() : null,
    };
  }

  isAutoUpdateEnabled() {
    return this.getConfig().autoUpdateEnabled;
  }

  setAutoUpdateEnabled(enabled) {
    const next = { ...this.getConfig(), autoUpdateEnabled: Boolean(enabled), updatedAt: Date.now() };
    writeJsonAtomic(this.configPath, next);
    if (next.autoUpdateEnabled && this.pendingRelease && !this.stagedUpdate && !this.isDownloading) {
      this.downloadUpdate().catch((err) => console.warn('[Updater] Auto download error:', err?.message || err));
    }
    return true;
  }

  getCurrentVersion() {
    return getEffectiveAppVersion(this.app, this.packageJsonPath);
  }

  getCandidateFeedDirs() {
    const cfg = this.getConfig();
    const portableMirror = path.join(path.dirname(this.resourcesDir), 'releases');
    const dirs = [
      process.env.JASMINE_UPDATE_DIR ? path.resolve(process.env.JASMINE_UPDATE_DIR) : null,
      cfg.feedDir ? path.resolve(cfg.feedDir) : null,
      this.defaultFeedDir,
      portableMirror,
    ].filter(Boolean);
    return [...new Set(dirs)];
  }

  emitStatus(payload) {
    this.lastStatus = { ...payload };
    const { safeSend } = require('../main/shared/safe-send');
    safeSend(this.getMainWindow(), 'update-status', this.lastStatus);
  }

  resolveUpdatePublicKey() {
    if (process.env.JASMINE_UPDATE_PUBLIC_KEY) return process.env.JASMINE_UPDATE_PUBLIC_KEY;
    const keyPaths = [
      path.join(this.resourcesDir, 'public', 'update-public.pem'),
      path.join(__dirname, '..', '..', 'public', 'update-public.pem'),
    ];
    for (const kp of keyPaths) {
      try {
        if (fs.existsSync(kp)) return fs.readFileSync(kp, 'utf8');
      } catch {}
    }
    return null;
  }

  validateManifest(raw, sourceInfo) {
    if (!raw || typeof raw !== 'object') return null;
    const version = String(raw.version || '').trim().replace(/^v/i, '');
    const packageFile = String(raw.packageFile || '').trim();
    const sha256 = String(raw.sha256 || '').trim().toLowerCase();
    if (!parseSemver(version)) return null;
    if (!/^[a-z0-9][a-z0-9._-]*\.zip$/i.test(packageFile)) return null;
    if (!/^[a-f0-9]{64}$/.test(sha256)) return null;

    const pubKey = this.resolveUpdatePublicKey();
    if (pubKey || sourceInfo?.kind === 'url') {
      const sigB64 = String(raw.signature || '').trim();
      if (!pubKey || !sigB64) {
        console.warn('[Updater] Rejected unsigned update manifest.');
        return null;
      }
      try {
        const canonical = `${version}:${packageFile}:${sha256}:${Number(raw.sizeBytes || 0)}`;
        const ok = crypto.verify(null, Buffer.from(canonical, 'utf8'), pubKey, Buffer.from(sigB64, 'base64'));
        if (!ok) {
          console.warn('[Updater] Rejected manifest with invalid Ed25519 signature.');
          return null;
        }
      } catch (err) {
        console.warn('[Updater] Signature verification error:', err.message);
        return null;
      }
    }

    return {
      version,
      packageFile,
      sha256,
      sizeBytes: Number(raw.sizeBytes || 0),
      notes: String(raw.notes || ''),
      releasedAt: String(raw.releasedAt || ''),
      ...sourceInfo,
    };
  }

  async resolveLatestRelease() {
    const cfg = this.getConfig();
    const candidates = [];

    for (const dir of this.getCandidateFeedDirs()) {
      // Separate feeds keep pre-delta clients from applying a partial archive.
      const base = this.getCurrentVersion();
      const deltaDir = path.join(dir, 'incremental', base);
      const delta = readJsonSafe(path.join(deltaDir, 'latest.json'), null);
      if (delta && delta.base === base && delta.format === 1) {
        const release = this.validateManifest(delta, { kind: 'dir', feedDir: deltaDir, base });
        if (release && fs.existsSync(path.join(deltaDir, release.packageFile))) candidates.push(release);
      }
      const manifestPath = path.join(dir, 'latest.json');
      try {
        if (!fs.existsSync(manifestPath)) continue;
        const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        const validated = this.validateManifest(parsed, { kind: 'dir', feedDir: dir });
        if (validated && fs.existsSync(path.join(dir, validated.packageFile))) {
          candidates.push(validated);
        }
      } catch (err) {
        console.warn(`[Updater] Manifest parse failed (${manifestPath}):`, err.message);
      }
    }

    const feedUrl = process.env.JASMINE_UPDATE_URL || cfg.feedUrl;
    if (feedUrl && isAllowedUpdateUrl(feedUrl)) {
      try {
        const base = feedUrl.replace(/\/+$/, '');
        const manifestUrl = base.endsWith('.json') ? base : `${base}/latest.json`;
        const buf = await fetchBufferFromUrl(manifestUrl, 8000);
        const parsed = JSON.parse(buf.toString('utf8'));
        const baseDirUrl = manifestUrl.slice(0, manifestUrl.lastIndexOf('/'));
        const validated = this.validateManifest(parsed, {
          kind: 'url',
          packageUrl: `${baseDirUrl}/${encodeURIComponent(parsed.packageFile)}`,
        });
        if (validated) candidates.push(validated);
      } catch (err) {
        console.warn('[Updater] URL feed check failed:', err.message);
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => compareSemver(b.version, a.version));
    const recovery = readJsonSafe(path.join(path.dirname(this.resourcesDir), 'Jasmine Update Backup', 'recovery.json'), null);
    return candidates.find(item => !(recovery?.reason === 'twice' && recovery.hash === item.sha256)) || null;
  }

  isAlreadyStaged(release) {
    if (release.base) {
      const staged = this.stagedUpdate;
      return staged?.planHash && staged.sha256 === release.sha256 && staged.version === release.version &&
        staged.base === release.base && this.hasValidStagedPayload(staged.stageDir) ? staged : null;
    }
    const stageDir = path.join(this.updatesWorkDir, `staged-${release.version}`);
    const marker = readJsonSafe(path.join(stageDir, '.ready.json'), null);
    if (!marker || marker.version !== release.version || marker.sha256 !== release.sha256) return null;
    if (!this.hasValidStagedPayload(stageDir)) return null;
    return { version: release.version, stageDir, sha256: release.sha256, notes: release.notes };
  }

  _isValidAsarFile(asarPath) {
    let fd = null;
    try {
      const stat = rawFs.statSync(asarPath);
      if (!stat.isFile() || stat.size < 24) return false;
      fd = rawFs.openSync(asarPath, 'r');
      const header = Buffer.alloc(16);
      if (rawFs.readSync(fd, header, 0, 16, 0) !== 16) return false;
      const magic = header.readUInt32LE(0);
      const headerSize = header.readUInt32LE(4);
      const jsonSize = header.readUInt32LE(12);
      if (magic !== 4 || headerSize < 12 || jsonSize < 2 || headerSize > 64 * 1024 * 1024) return false;
      if (16 + jsonSize > stat.size) return false;
      const jsonBuf = Buffer.alloc(jsonSize);
      if (rawFs.readSync(fd, jsonBuf, 0, jsonSize, 16) !== jsonSize) return false;
      const manifest = JSON.parse(jsonBuf.toString('utf8'));
      return Boolean(manifest && typeof manifest === 'object' && manifest.files && typeof manifest.files === 'object');
    } catch {
      return false;
    } finally {
      if (fd !== null) {
        try { rawFs.closeSync(fd); } catch {}
      }
    }
  }

  hasValidStagedPayload(stageDir) {
    return withNoAsar(() => {
      const stagedAsar = path.join(stageDir, 'app.asar');
      if (rawFs.existsSync(stagedAsar)) {
        return this._isValidAsarFile(stagedAsar);
      }
      return (
        rawFs.existsSync(path.join(stageDir, 'jasmine-voice')) ||
        rawFs.existsSync(path.join(stageDir, 'jasmine-computer')) ||
        rawFs.existsSync(path.join(stageDir, 'wake_word_bg.py')) ||
        rawFs.existsSync(path.join(stageDir, 'mobile', 'jasmine-mobile.apk'))
      );
    });
  }

  async checkForUpdates({ reason = 'manual' } = {}) {
    if (this.isChecking || this.isDownloading || this.isInstalling) {
      return { status: this.lastStatus.status, currentVersion: this.getCurrentVersion() };
    }
    this.isChecking = true;
    try {
      const currentVersion = this.getCurrentVersion();
      const latest = await this.resolveLatestRelease();
      if (!latest || compareSemver(latest.version, currentVersion) <= 0) {
        this.pendingRelease = null;
        this.stagedUpdate = null;
        if (reason === 'manual') {
          this.emitStatus({ status: 'not-available', version: currentVersion });
        }
        return { updateAvailable: false, currentVersion };
      }

      this.pendingRelease = latest;
      if (this.stagedUpdate && (this.stagedUpdate.version !== latest.version || this.stagedUpdate.sha256 !== latest.sha256)) {
        this.stagedUpdate = null;
      }
      const ready = this.isAlreadyStaged(latest);
      if (ready) {
        this.stagedUpdate = ready;
        this.emitStatus({ status: 'downloaded', version: latest.version, percent: 100, notes: latest.notes });
        return { updateAvailable: true, downloaded: true, currentVersion, version: latest.version };
      }

      this.emitStatus({ status: 'available', version: latest.version, notes: latest.notes });
      if (this.isAutoUpdateEnabled()) {
        await this.downloadUpdate();
      }
      return { updateAvailable: true, currentVersion, version: latest.version };
    } catch (err) {
      console.error('[Updater] Check failed:', err.message);
      this.emitStatus({ status: 'error', message: err.message });
      return { updateAvailable: false, error: err.message };
    } finally {
      this.isChecking = false;
    }
  }

  async copyLocalArchiveWithProgress(srcPath, destPath, version, totalHint) {
    const stat = rawFs.statSync(srcPath);
    const total = stat.size || totalHint || 1;
    let transferred = 0;
    let lastEmit = 0;
    rawFs.mkdirSync(path.dirname(destPath), { recursive: true });

    await new Promise((resolve, reject) => {
      const inp = rawFs.createReadStream(srcPath, { highWaterMark: 1024 * 1024 });
      const out = rawFs.createWriteStream(destPath);
      inp.on('data', (chunk) => {
        transferred += chunk.length;
        const now = Date.now();
        if (now - lastEmit > 120 || transferred >= total) {
          lastEmit = now;
          const percent = Math.min(80, Math.round((transferred / total) * 80));
          this.emitStatus({ status: 'downloading', version, percent, transferred, total });
        }
      });
      inp.on('error', reject);
      out.on('error', reject);
      out.on('finish', resolve);
      inp.pipe(out);
    });
  }

  async extractZipSafe(zipPath, stageDir, version) {
    const zipData = rawFs.readFileSync(zipPath);
    const zip = await JSZip.loadAsync(zipData);
    const entries = Object.values(zip.files).filter((entry) => !entry.dir);
    const resolvedRoot = path.resolve(stageDir);

    let done = 0;
    for (const entry of entries) {
      const safeRel = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
      const dest = path.resolve(resolvedRoot, safeRel);
      if (!dest.startsWith(resolvedRoot + path.sep)) {
        throw new Error(`Unsafe zip entry rejected: ${entry.name}`);
      }
      const content = await entry.async('nodebuffer');
      withNoAsar(() => {
        rawFs.mkdirSync(path.dirname(dest), { recursive: true });
        rawFs.writeFileSync(dest, content);
      });
      done += 1;
      if (done % 10 === 0 || done === entries.length) {
        const percent = 80 + Math.round((done / Math.max(1, entries.length)) * 20);
        this.emitStatus({ status: 'downloading', version, percent: Math.min(99, percent) });
      }
    }
  }

  async downloadUpdate() {
    if (this.isDownloading || this.isInstalling) return { success: false, reason: 'busy' };
    if (!this.pendingRelease) {
      await this.checkForUpdates({ reason: 'download' });
      if (!this.pendingRelease) return { success: false, reason: 'no-update' };
    }

    const release = this.pendingRelease;
    const already = this.isAlreadyStaged(release);
    if (already) {
      this.stagedUpdate = already;
      this.emitStatus({ status: 'downloaded', version: release.version, percent: 100, notes: release.notes });
      return { success: true, version: release.version };
    }

    this.isDownloading = true;
    const archivePath = path.join(this.updatesWorkDir, release.packageFile);
    const stageDir = path.join(this.updatesWorkDir, `staged-${release.version}`);

    try {
      this.emitStatus({ status: 'downloading', version: release.version, percent: 1 });
      if (release.kind === 'dir') {
        const srcArchive = path.join(release.feedDir, release.packageFile);
        await this.copyLocalArchiveWithProgress(srcArchive, archivePath, release.version, release.sizeBytes);
      } else {
        await downloadUrlToFile(release.packageUrl, archivePath, (transferred, total) => {
          const percent = total > 0 ? Math.min(80, Math.round((transferred / total) * 80)) : 35;
          this.emitStatus({ status: 'downloading', version: release.version, percent, transferred, total });
        });
      }

      const actualHash = await computeFileSha256(archivePath);
      if (actualHash !== release.sha256) {
        throw new Error(`Patch checksum mismatch (${actualHash.slice(0, 8)} != ${release.sha256.slice(0, 8)})`);
      }

      withNoAsar(() => {
        rawFs.rmSync(stageDir, { recursive: true, force: true });
        rawFs.mkdirSync(stageDir, { recursive: true });
      });
      let planHash;
      if (release.base) {
        if (release.base !== this.getCurrentVersion()) throw new Error('Installed version changed');
        planHash = await stageDelta(archivePath, stageDir, this.resourcesDir, release.base, release.version);
      } else {
        await this.extractZipSafe(archivePath, stageDir, release.version);
      }
      if (!this.hasValidStagedPayload(stageDir)) {
        throw new Error('Update archive does not contain valid Jasmine runtime files.');
      }

      writeJsonAtomic(path.join(stageDir, '.ready.json'), {
        version: release.version,
        sha256: release.sha256,
        stagedAt: Date.now(),
      });
      try { withNoAsar(() => rawFs.unlinkSync(archivePath)); } catch {}

      this.stagedUpdate = { version: release.version, stageDir, sha256: release.sha256, notes: release.notes,
        ...(release.base ? { base: release.base, planHash } : {}) };
      this.emitStatus({ status: 'downloaded', version: release.version, percent: 100, notes: release.notes });
      console.log(`[Updater] Patch v${release.version} staged and verified.`);
      return { success: true, version: release.version };
    } catch (err) {
      console.error('[Updater] Download/stage failed:', err.message);
      this.emitStatus({ status: 'error', message: err.message });
      return { success: false, error: err.message };
    } finally {
      this.isDownloading = false;
    }
  }

  writeApplyScript() {
    const scriptPath = path.join(this.updatesWorkDir, 'apply-update.ps1');
    const script = [
      'param(',
      '  [Parameter(Mandatory=$true)][int]$ParentPid,',
      '  [Parameter(Mandatory=$true)][string]$StageDir,',
      '  [Parameter(Mandatory=$true)][string]$ResourcesDir,',
      '  [Parameter(Mandatory=$true)][string]$AppExe,',
      '  [string]$Version = "",',
      '  [int]$NoRelaunch = 0',
      ')',
      '$ErrorActionPreference = "Stop"',
      '$logPath = Join-Path (Split-Path -Parent $StageDir) "apply-update.log"',
      'function Log([string]$msg) { Add-Content -LiteralPath $logPath -Value ("[" + (Get-Date -Format "o") + "] " + $msg) -ErrorAction SilentlyContinue }',
      'try {',
      '  Log "Starting patch apply v$Version (PID=$ParentPid)"',
      '  for ($i = 0; $i -lt 40; $i++) {',
      '    $proc = Get-Process -Id $ParentPid -ErrorAction SilentlyContinue',
      '    if (-not $proc) { break }',
      '    Start-Sleep -Milliseconds 300',
      '  }',
      '  if (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue) {',
      '    Stop-Process -Id $ParentPid -Force -ErrorAction SilentlyContinue',
      '    Start-Sleep -Milliseconds 500',
      '  }',
      '  $appDir = Split-Path -Parent $AppExe',
      '  if ($appDir) {',
      '    $lingering = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {',
      '      $_.ProcessId -ne $PID -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($appDir, [StringComparison]::OrdinalIgnoreCase)',
      '    }',
      '    foreach ($p in $lingering) {',
      '      Log ("Stopping lingering process PID=" + $p.ProcessId + " (" + $p.Name + ")")',
      '      Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue',
      '    }',
      '    if ($lingering) { Start-Sleep -Milliseconds 500 }',
      '  }',
      '  $asarSrc = Join-Path $StageDir "app.asar"',
      '  $asarDst = Join-Path $ResourcesDir "app.asar"',
      '  if (Test-Path -LiteralPath $asarSrc) {',
      '    $bak = "$asarDst.bak"',
      '    for ($try = 0; $try -lt 10; $try++) {',
      '      try {',
      '        if (Test-Path -LiteralPath $asarDst) { Copy-Item -LiteralPath $asarDst -Destination $bak -Force }',
      '        Copy-Item -LiteralPath $asarSrc -Destination $asarDst -Force',
      '        Remove-Item -LiteralPath $bak -Force -ErrorAction SilentlyContinue',
      '        Log "Updated app.asar"',
      '        break',
      '      } catch {',
      '        if ($try -eq 9) {',
      '          if (Test-Path -LiteralPath $bak) { Copy-Item -LiteralPath $bak -Destination $asarDst -Force -ErrorAction SilentlyContinue }',
      '          throw',
      '        }',
      '        Start-Sleep -Milliseconds 400',
      '      }',
      '    }',
      '  }',
      '  $wakeSrc = Join-Path $StageDir "wake_word_bg.py"',
      '  if (Test-Path -LiteralPath $wakeSrc) {',
      '    Copy-Item -LiteralPath $wakeSrc -Destination (Join-Path $ResourcesDir "wake_word_bg.py") -Force',
      '    Log "Updated wake_word_bg.py"',
      '  }',
      '  foreach ($sub in @("app.asar.unpacked", "jasmine-voice", "jasmine-computer", "mobile", "public")) {',
      '    $srcDir = Join-Path $StageDir $sub',
      '    if (Test-Path -LiteralPath $srcDir) {',
      '      $dstDir = Join-Path $ResourcesDir $sub',
      '      New-Item -ItemType Directory -Path $dstDir -Force | Out-Null',
      '      if ($sub -in @("jasmine-voice", "jasmine-computer")) {',
      '        Get-ChildItem -LiteralPath $dstDir -Recurse -Directory -Filter "__pycache__" -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue',
      '      }',
      '      if ((Get-ChildItem -LiteralPath $srcDir -Force | Measure-Object).Count -gt 0) {',
      '        Copy-Item -Path (Join-Path $srcDir "*") -Destination $dstDir -Recurse -Force',
      '      }',
      '      Log "Updated $sub"',
      '    }',
      '  }',
      '  Remove-Item -LiteralPath $StageDir -Recurse -Force -ErrorAction SilentlyContinue',
      '  Log "Completed patch v$Version cleanly."',
      '  if ($NoRelaunch -eq 0 -and (Test-Path -LiteralPath $AppExe)) {',
      '    Start-Sleep -Milliseconds 300',
      '    Start-Process -FilePath $AppExe -WorkingDirectory (Split-Path -Parent $AppExe)',
      '  }',
      '} catch {',
      '  Log ("FAILED: " + $_.Exception.Message)',
      '  throw',
      '}',
      '',
    ].join('\r\n');
    fs.mkdirSync(this.updatesWorkDir, { recursive: true });
    fs.writeFileSync(scriptPath, script, 'utf8');
    return scriptPath;
  }

  async installUpdate() {
    if (this.isInstalling) return { success: false, reason: 'installing' };
    if (!this.stagedUpdate || !this.hasValidStagedPayload(this.stagedUpdate.stageDir)) {
      if (this.pendingRelease) {
        const res = await this.downloadUpdate();
        if (!res.success) return res;
      } else {
        return { success: false, reason: 'no-staged-update' };
      }
    }

    this.isInstalling = true;
    try {
      const delta = this.stagedUpdate.base;
      if (delta && (delta !== this.getCurrentVersion() || !isDirWritable(this.resourcesDir) ||
          !isDirWritable(path.dirname(this.resourcesDir)))) {
        throw new Error('Small updates require the matching per-user Jasmine installation. Use full Setup for administrator installs.');
      }
      if (this.beforeInstall) await this.beforeInstall();
      const scriptPath = delta ? path.join(this.updatesWorkDir, 'apply-incremental.ps1') : this.writeApplyScript();
      if (delta) {
        fs.writeFileSync(scriptPath, fs.readFileSync(path.join(__dirname, 'apply-incremental.ps1')));
      }
      const args = [
        '-NoProfile',
        '-NonInteractive',
        '-WindowStyle',
        'Hidden',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
        '-ParentPid',
        String(process.pid),
        '-StageDir',
        this.stagedUpdate.stageDir,
        '-ResourcesDir',
        this.resourcesDir,
        '-AppExe',
        this.appExePath,
        ...(delta ? ['-PlanHash', this.stagedUpdate.planHash, '-WatchStartup', '-ReleaseHash', this.stagedUpdate.sha256] : ['-Version', this.stagedUpdate.version]),
      ];

      if (delta || isDirWritable(this.resourcesDir)) {
        const child = spawn('powershell.exe', args, {
          detached: true,
          windowsHide: true,
          stdio: 'ignore',
        });
        await new Promise((resolve, reject) => {
          child.once('spawn', resolve);
          child.once('error', reject);
        });
        child.unref();
      } else {
        const expectedScriptSha = await computeFileSha256(scriptPath);
        const psQuote = (val) => `'${String(val).replace(/'/g, "''")}'`;
        const argArrayLiteral = `@(${args.map(psQuote).join(', ')})`;
        const psScript = [
          `$actual = (Get-FileHash -LiteralPath ${psQuote(scriptPath)} -Algorithm SHA256).Hash.ToLowerInvariant()`,
          `if ($actual -ne ${psQuote(expectedScriptSha)}) { exit 3 }`,
          `$p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -WindowStyle Hidden -PassThru -ArgumentList ${argArrayLiteral}`,
          `if (-not $p) { exit 2 }`,
          `exit 0`,
        ].join('; ');
        const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
        const exitCode = await new Promise((resolve) => {
          const launcher = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], {
            windowsHide: true,
            stdio: 'ignore',
          });
          launcher.once('exit', (code) => resolve(code ?? 1));
          launcher.once('error', () => resolve(1));
        });
        if (exitCode !== 0) {
          this.isInstalling = false;
          const msg = 'Update cancelled: Administrator permission was not granted.';
          this.emitStatus({ status: 'error', message: msg });
          return { success: false, reason: 'uac_cancelled', error: msg };
        }
      }

      console.log(`[Updater] Applying patch v${this.stagedUpdate.version} and restarting...`);
      setTimeout(() => {
        if (typeof this.onRequestRestart === 'function') {
          this.onRequestRestart();
        } else {
          this.app?.quit?.();
        }
      }, 200);
      return { success: true, version: this.stagedUpdate.version };
    } catch (err) {
      this.isInstalling = false;
      console.error('[Updater] Install failed:', err.message);
      this.emitStatus({ status: 'error', message: err.message });
      return { success: false, error: err.message };
    }
  }

  start() {
    if (this.started) return;
    this.started = true;

    try {
      fs.mkdirSync(this.defaultFeedDir, { recursive: true });
      this.watcher = fs.watch(this.defaultFeedDir, () => {
        if (this.watchDebounce) clearTimeout(this.watchDebounce);
        this.watchDebounce = setTimeout(() => {
          this.checkForUpdates({ reason: 'watch' }).catch(() => {});
        }, 1200);
      });
      this.watcher.on('error', (watchErr) => {
        console.warn('[Updater] Release folder watcher error:', watchErr?.message || watchErr);
        try { this.watcher?.close?.(); } catch {}
        this.watcher = null;
      });
    } catch (err) {
      console.warn('[Updater] Release folder watch unavailable:', err.message);
    }

    this.startupTimer = setTimeout(() => {
      this.checkForUpdates({ reason: 'startup' }).catch(() => {});
    }, 3500);
    this.startupTimer.unref?.();

    this.pollTimer = setInterval(() => {
      this.checkForUpdates({ reason: 'poll' }).catch(() => {});
    }, 60 * 1000);
    this.pollTimer.unref?.();
  }

  stop() {
    this.started = false;
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.watchDebounce) {
      clearTimeout(this.watchDebounce);
      this.watchDebounce = null;
    }
    try {
      this.watcher?.close?.();
    } catch {}
    this.watcher = null;
  }
}

module.exports = {
  LocalUpdater,
  compareSemver,
  parseSemver,
  getEffectiveAppVersion,
  computeFileSha256,
};
