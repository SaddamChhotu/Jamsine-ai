import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFileSync, execSync } from 'child_process';
import os from 'node:os';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { createDelta, installedVersion } from './create-delta.mjs';
import { compareSemver } from '../source/electron/services/local-updater.js';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const JSZip = require(path.join(__dirname, '..', 'source', 'node_modules', 'jszip'));

const ROOT_DIR = path.resolve(__dirname, '..');
const SOURCE_DIR = path.join(ROOT_DIR, 'source');
const RESOURCES_DIR = path.join(ROOT_DIR, 'resources');
const PKG_PATH = path.join(SOURCE_DIR, 'package.json');
const ISS_PATH = path.join(ROOT_DIR, 'installer', 'jasmine-ai.iss');
const WORKSPACE_RELEASES = path.join(ROOT_DIR, 'releases');
const DEVICE_RELEASES = path.join(
  process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || ROOT_DIR, 'AppData', 'Local'),
  'JasmineAI',
  'Releases',
);

function parseArgs(argv) {
  const opts = { version: null, notes: process.env.JASMINE_RELEASE_NOTES || '', outDir: null, noBump: false, skipAsar: false, withApk: false, skipApk: false, withUnpacked: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--version' && argv[i + 1]) opts.version = argv[++i].trim();
    else if (a === '--notes' && argv[i + 1]) opts.notes = argv[++i].trim();
    else if (a === '--out-dir' && argv[i + 1]) opts.outDir = path.resolve(argv[++i].trim());
    else if (a === '--no-bump') opts.noBump = true;
    else if (a === '--skip-asar') opts.skipAsar = true;
    else if (a === '--with-apk') opts.withApk = true;
    else if (a === '--skip-apk') opts.skipApk = true;
    else if (a === '--with-unpacked') opts.withUnpacked = true;
    else if (a === '--incremental') opts.incremental = true;
    else if (a === '--prepare-only') opts.prepareOnly = true;
    else if (a === '--app-dir' && argv[i+1]) opts.appDir = path.resolve(argv[++i]);
    else throw new Error('Invalid option: ' + a);
  }
  return opts;
}

function bumpPatch(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(String(version || '').trim());
  if (!m) throw new Error(`Invalid version format: ${version}`);
  return `${m[1]}.${m[2]}.${Number(m[3]) + 1}${m[4] || ''}`;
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

function addDirToZip(zip, baseDir, zipPrefix) {
  if (!fs.existsSync(baseDir)) return 0;
  let count = 0;
  const entries = fs.readdirSync(baseDir, { withFileTypes: true });
  for (const entry of entries) {
    if (
      entry.name === '__pycache__'
      || entry.name === 'voice-lab'
      || entry.name.endsWith('.pyc')
      || entry.name.endsWith('.log')
      || entry.name.endsWith('.tmp')
    ) continue;
    const full = path.join(baseDir, entry.name);
    const rel = `${zipPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      count += addDirToZip(zip, full, rel);
    } else if (entry.isFile()) {
      zip.file(rel, fs.createReadStream(full));
      count += 1;
    }
  }
  return count;
}

function syncVersionFiles(newVersion) {
  const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
  pkg.version = newVersion;
  fs.writeFileSync(PKG_PATH, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  const lockPath = path.join(SOURCE_DIR, 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    lock.version = newVersion;
    if (lock.packages?.['']) lock.packages[''].version = newVersion;
    fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');
  }

  if (fs.existsSync(ISS_PATH)) {
    let iss = fs.readFileSync(ISS_PATH, 'utf8');
    iss = iss.replace(/^#define MyAppVersion ".*"$/m, `#define MyAppVersion "${newVersion}"`);
    iss = iss.replace(/^VersionInfoVersion=.*$/m, `VersionInfoVersion=${newVersion}.0`);
    iss = iss.replace(/^VersionInfoProductVersion=.*$/m, `VersionInfoProductVersion=${newVersion}.0`);
    fs.writeFileSync(ISS_PATH, iss, 'utf8');
  }

  const assetsDir = path.join(SOURCE_DIR, 'dist', 'assets');
  if (fs.existsSync(assetsDir)) {
    for (const file of fs.readdirSync(assetsDir)) {
      if (!/^index-.*\.js$/i.test(file)) continue;
      const bundlePath = path.join(assetsDir, file);
      const js = fs.readFileSync(bundlePath, 'utf8');
      const nextJs = js.replace(/(const\s+[A-Za-z0-9_$]+="jasmine_ai",[A-Za-z0-9_$]+=")[^"]+(")/, `$1${newVersion}$2`);
      if (nextJs !== js) fs.writeFileSync(bundlePath, nextJs, 'utf8');
    }
  }
}

function computeUnpackedHash(unpackedDir) {
  if (!fs.existsSync(unpackedDir)) return null;
  const hash = crypto.createHash('sha256');
  const walk = (dir, relBase = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(full, rel);
      else if (entry.isFile() && /\.node$/i.test(entry.name)) {
        hash.update(`${rel}:${sha256File(full)}\n`);
      }
    }
  };
  walk(unpackedDir);
  return hash.digest('hex').toLowerCase();
}

function findAsarCli() {
  if (process.env.JASMINE_ASAR_CLI) return process.env.JASMINE_ASAR_CLI;
  const rel = path.join('node_modules','@electron','asar','bin','asar.mjs');
  for (const dir of [SOURCE_DIR,ROOT_DIR]) {
    if (fs.existsSync(path.join(dir,rel))) return path.join(dir,rel);
  }
  const cache = path.join(os.homedir(),'AppData','Local','npm-cache','_npx');
  if (fs.existsSync(cache)) {
    for (const id of fs.readdirSync(cache)) {
      const cli = path.join(cache,id,rel);
      if (fs.existsSync(cli) && JSON.parse(fs.readFileSync(path.resolve(cli,'../../package.json'),'utf8')).version === '4.3.4') return cli;
    }
  }
  return null;
}

function packAppAsar(asarOut = path.join(RESOURCES_DIR, 'app.asar')) {
  console.log('[Publish] Packing source\\ -> resources\\app.asar ...');
  const cli = findAsarCli();
  const options = { cwd: ROOT_DIR, stdio: 'inherit' };
  if (cli) execFileSync(process.execPath, [cli,'pack',SOURCE_DIR,asarOut,'--unpack','*.node'],options);
  else execSync(`npx --offline --yes @electron/asar@4.3.4 pack "${SOURCE_DIR}" "${asarOut}" --unpack "*.node"`,options);
  const prebuildsDir = path.join(asarOut + '.unpacked', 'node_modules', '@jitsi', 'robotjs', 'prebuilds');
  if (fs.existsSync(prebuildsDir)) {
    for (const entry of fs.readdirSync(prebuildsDir)) {
      if (/^(darwin|linux)-/i.test(entry)) {
        fs.rmSync(path.join(prebuildsDir, entry), { recursive: true, force: true });
      }
    }
  }
}

function pruneOldPatches(dirPath, keepLatestCount = 3) {
  try {
    const zips = fs.readdirSync(dirPath)
      .filter((n) => /^jasmine-patch-.*\.zip$/i.test(n))
      .map((n) => ({ name: n, mtime: fs.statSync(path.join(dirPath, n)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    for (const stale of zips.slice(keepLatestCount)) {
      fs.unlinkSync(path.join(dirPath, stale.name));
    }
  } catch {}
}

function publishDelta(opts, delta) {
  const { plan, bytes, sha256 } = delta;
  const version = plan.version;
  const packageFile = `jasmine-patch-${version}-${sha256.slice(0,12)}.zip`;
  const manifest = { format: 1, base: plan.base, version, sha256, packageFile, sizeBytes: bytes.length,
    releasedAt: new Date().toISOString(), notes: opts.notes || 'Jasmine desktop bug fixes' };
  const key = process.env.JASMINE_UPDATE_PRIVATE_KEY || (process.env.JASMINE_UPDATE_PRIVATE_KEY_FILE &&
      fs.readFileSync(process.env.JASMINE_UPDATE_PRIVATE_KEY_FILE, 'utf8'));
  if (key) {
    const canonical = `${version}:${packageFile}:${sha256}:${bytes.length}`;
    manifest.signature = crypto.sign(null, Buffer.from(canonical), key).toString('base64');
  }
  // 3.1.27 cannot run the new backup or startup supervisor. Never expose
  // this transition to that client's automatic feed.
  const first=plan.base==='3.1.27';
  const roots=opts.outDir?[opts.outDir]:first?[path.join(ROOT_DIR,'protected-upgrades')]:[WORKSPACE_RELEASES,DEVICE_RELEASES];
  for (const root of roots) {
    const dir = path.join(root, 'incremental', plan.base);
    fs.mkdirSync(dir, {recursive:true});
    const tmp = path.join(dir, 'latest.' + process.pid + '.tmp');
    fs.writeFileSync(path.join(dir, packageFile), bytes);
    fs.writeFileSync(tmp, JSON.stringify(first?{...manifest,format:2,requires:'protected-upgrade-v1'}:manifest, null, 2));
    fs.renameSync(tmp, path.join(dir, 'latest.json'));
    console.log('[Publish] Local folder: ' + dir);
  }
  console.log(`[Publish] ${plan.base} -> ${version}, ${bytes.length} bytes. Files: ${plan.files.map(f => f.name).join(', ')}`);
  if(first)console.log('Local protected upgrade only. Do not copy to the automatic feed.');
}

async function prepareRelease(opts, current, next) {
  if (opts.skipAsar || opts.withApk || opts.skipApk || opts.withUnpacked || (opts.incremental && opts.prepareOnly)) {
    throw new Error('Use --incremental or --prepare-only without packaging overrides');
  }
  const appDir = opts.appDir || path.join(process.env.LOCALAPPDATA, 'Programs', 'Jasmine AI');
  const baseDir = path.join(appDir, 'resources');
  if (opts.incremental) {
    if (!fs.existsSync(path.join(baseDir, 'app.asar'))) throw new Error('Install Jasmine per user first, or specify --app-dir');
    if (fs.realpathSync(baseDir) === fs.realpathSync(RESOURCES_DIR)) throw new Error('Choose the installed app, separate from the development folder');
    const base = installedVersion(baseDir);
    if (!/^\d+\.\d+\.\d+$/.test(base) || compareSemver(next, base) <= 0) throw new Error('Version must be newer than the installed version');
    if (fs.existsSync(path.join(baseDir, 'public', 'update-public.pem')) &&
        !process.env.JASMINE_UPDATE_PRIVATE_KEY && !process.env.JASMINE_UPDATE_PRIVATE_KEY_FILE) throw new Error('Missing release signing key');
  }
  const assets = path.join(SOURCE_DIR, 'dist', 'assets');
  const snapshot = [PKG_PATH, ISS_PATH, path.join(SOURCE_DIR,'package-lock.json'),
    ...fs.readdirSync(assets).filter(n=>/^index-.*\.js$/i.test(n)).map(n=>path.join(assets,n))]
    .filter(f=>fs.existsSync(f)).map(f=>[f, fs.readFileSync(f)]);
  const work = fs.mkdtempSync(path.join(ROOT_DIR, 'jasmine-build-'));
  try {
    if (current !== next) syncVersionFiles(next);
    const bundle = path.join(work, 'app.asar');
    packAppAsar(bundle);
    const natives = computeUnpackedHash(bundle + '.unpacked');
    if (natives !== computeUnpackedHash(path.join(opts.incremental ? baseDir : RESOURCES_DIR, 'app.asar.unpacked'))) {
      throw new Error('Native libraries differ. Rebuild with a full Setup.');
    }
    if (opts.incremental) {
      const delta = await createDelta(baseDir, RESOURCES_DIR, bundle, next);
      publishDelta(opts, delta);
    } else {
      const prepared = path.join(__dirname, 'prepared');
      fs.mkdirSync(prepared, {recursive:true});
      fs.renameSync(bundle, path.join(prepared, 'app.asar'));
      console.log('[Build] Desktop bundle ready. No update published.');
    }
  } catch (error) {
    for (const [f, data] of snapshot) if (!fs.readFileSync(f).equals(data)) fs.writeFileSync(f, data);
    throw error;
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
  const currentVersion = pkg.version;
  const nextVersion = opts.version || (opts.noBump ? currentVersion : bumpPatch(currentVersion));
  if (!/^\d+\.\d+\.\d+$/.test(nextVersion) || compareSemver(nextVersion, currentVersion) < 0) throw new Error('Invalid release version');
  if (opts.incremental || opts.prepareOnly) return prepareRelease(opts, currentVersion, nextVersion);

  if (nextVersion !== currentVersion) {
    console.log(`[Publish] Version: ${currentVersion} -> ${nextVersion}`);
    syncVersionFiles(nextVersion);
  } else {
    console.log(`[Publish] Version unchanged: ${nextVersion}`);
  }

  if (!opts.skipAsar) {
    packAppAsar();
  }

  let prevManifest = null;
  try {
    const mPath = path.join(DEVICE_RELEASES, 'latest.json');
    if (fs.existsSync(mPath)) prevManifest = JSON.parse(fs.readFileSync(mPath, 'utf8'));
  } catch {}

  const zip = new JSZip();
  const asarPath = path.join(RESOURCES_DIR, 'app.asar');
  if (!fs.existsSync(asarPath)) throw new Error(`Missing ${asarPath}`);
  zip.file('app.asar', fs.createReadStream(asarPath));

  const wakeScript = path.join(RESOURCES_DIR, 'wake_word_bg.py');
  if (fs.existsSync(wakeScript)) {
    zip.file('wake_word_bg.py', fs.createReadStream(wakeScript));
  }

  addDirToZip(zip, path.join(RESOURCES_DIR, 'jasmine-voice'), 'jasmine-voice');
  addDirToZip(zip, path.join(RESOURCES_DIR, 'jasmine-computer'), 'jasmine-computer');
  addDirToZip(zip, path.join(RESOURCES_DIR, 'public'), 'public');
  const unpackedDir = path.join(RESOURCES_DIR, 'app.asar.unpacked');
  const unpackedSha256 = computeUnpackedHash(unpackedDir);
  const shouldIncludeUnpacked = opts.withUnpacked || (unpackedSha256 && prevManifest?.unpackedSha256 && prevManifest.unpackedSha256 !== unpackedSha256);
  if (shouldIncludeUnpacked) {
    addDirToZip(zip, unpackedDir, 'app.asar.unpacked');
    console.log('[Publish] Included updated app.asar.unpacked native modules.');
  }

  const apkPath = path.join(RESOURCES_DIR, 'mobile', 'jasmine-mobile.apk');
  let apkSha256 = null;
  if (opts.withApk && fs.existsSync(apkPath) && !opts.skipApk) {
    apkSha256 = sha256File(apkPath);
    zip.file('mobile/jasmine-mobile.apk', fs.createReadStream(apkPath));
    console.log('[Publish] Included jasmine-mobile.apk (--with-apk)');
  }

  const packageFile = `jasmine-patch-${nextVersion}.zip`;
  const targetWorkspaceDir = opts.outDir || WORKSPACE_RELEASES;
  fs.mkdirSync(targetWorkspaceDir, { recursive: true });
  if (!opts.outDir) fs.mkdirSync(DEVICE_RELEASES, { recursive: true });

  const wsZipPath = path.join(targetWorkspaceDir, packageFile);
  console.log(`[Publish] Writing ${packageFile} ...`);

  await new Promise((resolve, reject) => {
    zip.generateNodeStream({
      type: 'nodebuffer',
      streamFiles: true,
      compression: 'DEFLATE',
      compressionOptions: { level: 3 },
    })
      .pipe(fs.createWriteStream(wsZipPath))
      .on('finish', resolve)
      .on('error', reject);
  });

  const stat = fs.statSync(wsZipPath);
  const sha256 = sha256File(wsZipPath);
  let signature = null;
  const privKeySource = process.env.JASMINE_UPDATE_PRIVATE_KEY
    || (process.env.JASMINE_UPDATE_PRIVATE_KEY_FILE && fs.existsSync(process.env.JASMINE_UPDATE_PRIVATE_KEY_FILE)
      ? fs.readFileSync(process.env.JASMINE_UPDATE_PRIVATE_KEY_FILE, 'utf8')
      : null);
  if (privKeySource) {
    const canonical = `${nextVersion}:${packageFile}:${sha256}:${stat.size}`;
    signature = crypto.sign(null, Buffer.from(canonical, 'utf8'), privKeySource).toString('base64');
  }
  const manifest = {
    version: nextVersion,
    releasedAt: new Date().toISOString(),
    notes: opts.notes || `Jasmine AI v${nextVersion} local update`,
    packageFile,
    sha256,
    sizeBytes: stat.size,
    ...(apkSha256 ? { apkSha256 } : {}),
    ...(unpackedSha256 ? { unpackedSha256 } : {}),
    ...(signature ? { signature } : {}),
  };

  const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  fs.writeFileSync(path.join(targetWorkspaceDir, 'latest.json'), manifestJson, 'utf8');
  pruneOldPatches(targetWorkspaceDir, 3);

  if (!opts.outDir) {
    const devZipPath = path.join(DEVICE_RELEASES, packageFile);
    fs.copyFileSync(wsZipPath, devZipPath);
    fs.writeFileSync(path.join(DEVICE_RELEASES, 'latest.json'), manifestJson, 'utf8');
    pruneOldPatches(DEVICE_RELEASES, 3);
  }

  console.log(`[Publish] Done! v${nextVersion} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
  if (!opts.outDir) {
    console.log(`[Publish] Device feed:    ${DEVICE_RELEASES}`);
    console.log(`[Publish] Workspace feed: ${targetWorkspaceDir}`);
  } else {
    console.log(`[Publish] Isolated feed:  ${targetWorkspaceDir}`);
  }
}

main().catch((err) => {
  console.error('[Publish] Failed:', err.message);
  process.exit(1);
});
