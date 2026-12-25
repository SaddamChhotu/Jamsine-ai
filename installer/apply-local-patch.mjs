import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execSync } from 'child_process';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const JSZip = require(path.join(__dirname, '..', 'source', 'node_modules', 'jszip'));

const ROOT_DIR = path.resolve(__dirname, '..');
const LOCAL_INSTALL_DIR = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'Programs',
  'Jasmine AI',
);
const PROGRAM_FILES_INSTALL_DIR = path.join(
  process.env.ProgramFiles || 'C:\\Program Files',
  'Jasmine AI',
);
const DEFAULT_APP_DIR = fs.existsSync(path.join(LOCAL_INSTALL_DIR, 'resources')) || !fs.existsSync(path.join(PROGRAM_FILES_INSTALL_DIR, 'resources'))
  ? LOCAL_INSTALL_DIR
  : PROGRAM_FILES_INSTALL_DIR;
const DEFAULT_RESOURCES_DIR = path.join(DEFAULT_APP_DIR, 'resources');
const DEVICE_RELEASES = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'JasmineAI',
  'Releases',
);
const WORKSPACE_RELEASES = path.join(ROOT_DIR, 'releases');
const { applyPatch } = require('./patch-transaction.cjs');

function parseArgs(argv) {
  const opts = { appDir: DEFAULT_APP_DIR, stopApp: false, launch: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--stop-app') opts.stopApp = true;
    else if (a === '--launch') opts.launch = true;
    else if (a === '--app-dir' && argv[i + 1]) opts.appDir = path.resolve(argv[++i]);
  }
  return opts;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.allocUnsafe(1024 * 1024);
  try {
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex').toLowerCase();
}

function resolveFeed() {
  for (const dir of [DEVICE_RELEASES, WORKSPACE_RELEASES]) {
    const manifestPath = path.join(dir, 'latest.json');
    if (!fs.existsSync(manifestPath)) continue;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!manifest?.packageFile || path.basename(manifest.packageFile) !== manifest.packageFile) continue;
    const zipPath = path.join(dir, manifest.packageFile);
    if (fs.existsSync(zipPath)) {
      return { dir, manifest, zipPath };
    }
  }
  throw new Error(`No valid latest.json + zip found in ${DEVICE_RELEASES} or ${WORKSPACE_RELEASES}`);
}

function findRunningAppPids(appDir) {
  if (process.platform !== 'win32') return [];
  try {
    const escaped = appDir.replace(/'/g, "''");
    const cmd = `powershell -NoProfile -Command "$d='${escaped}'; Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($d, [StringComparison]::OrdinalIgnoreCase) } | Select-Object -ExpandProperty ProcessId"`;
    const out = execSync(cmd, { encoding: 'utf8' }).trim();
    if (!out) return [];
    return out.split(/\r?\n/).map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0);
  } catch {
    throw Error('Unable to confirm that the installed application is closed.');
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const resourcesDir = path.join(opts.appDir, 'resources');
  if (!fs.existsSync(resourcesDir)) {
    throw new Error(`Installed Jasmine AI resources folder not found: ${resourcesDir}`);
  }

  const running = findRunningAppPids(opts.appDir);
  if (running.length > 0) {
    if (!opts.stopApp) {
      throw new Error(
        `Jasmine AI is currently running (PIDs: ${running.join(', ')}). Close Jasmine AI first, or pass --stop-app.`,
      );
    }
    for (const pid of running) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {}
    }
    await new Promise((r) => setTimeout(r, 1200));
    const remaining = findRunningAppPids(opts.appDir);
    if (remaining.length > 0 && process.platform === 'win32') {
      execSync(`taskkill /F ${remaining.map((p) => `/PID ${p}`).join(' ')}`, { stdio: 'ignore' });
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  if (findRunningAppPids(opts.appDir).length) throw Error('Application is still running.');
  const { manifest, zipPath } = resolveFeed();
  const actualSha = sha256File(zipPath);
  if (actualSha !== String(manifest.sha256 || '').toLowerCase()) {
    throw new Error(`Checksum mismatch on ${zipPath}`);
  }

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), `jasmine-patch-${manifest.version}-`));
  try {
    console.log(`[ApplyPatch] Verifying & extracting v${manifest.version} from ${zipPath}...`);
    const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
    const entries = Object.values(zip.files).filter((e) => !e.dir);
    const resolvedRoot = path.resolve(stageDir);

    for (const entry of entries) {
      if (entry.unsafeOriginalName && entry.unsafeOriginalName !== entry.name || /[:]/.test(entry.name)) throw Error('Invalid patch entry');
      const safeRel = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
      const dest = path.resolve(resolvedRoot, safeRel);
      if (!dest.startsWith(resolvedRoot + path.sep)) {
        throw new Error(`Unsafe zip entry rejected: ${entry.name}`);
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, await entry.async('nodebuffer'));
    }

    const result = applyPatch(stageDir, resourcesDir, path.join(ROOT_DIR,'Previous-Updates','Local-Patches'));
    // Clean stale Python bytecode caches so updated .py files are always compiled fresh
    const cleanPycache = (dir) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '__pycache__') {
            try { fs.rmSync(full, { recursive: true, force: true }); } catch {}
          } else {
            cleanPycache(full);
          }
        }
      }
    };
    cleanPycache(path.join(resourcesDir, 'jasmine-voice'));
    cleanPycache(path.join(resourcesDir, 'jasmine-computer'));
    console.log(`[ApplyPatch] SHA-256 verified for all ${result.count} staged files. Recovery folder: ${result.folder}`);
    console.log(`[ApplyPatch] Successfully updated installed Jasmine AI to v${manifest.version}!`);
    if (opts.launch) {
      const exe = path.join(opts.appDir, 'Jasmine AI.exe');
      if (fs.existsSync(exe)) {
        execSync(`powershell -NoProfile -Command "Start-Process -FilePath '${exe.replace(/'/g, "''")}' -WorkingDirectory '${opts.appDir.replace(/'/g, "''")}'"`);
      }
    }
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[ApplyPatch] FAILED:', err.message);
  process.exit(1);
});
