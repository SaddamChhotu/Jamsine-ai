'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const JSZip = require('../source/node_modules/jszip');

const { UpdateManagerService, inspectAsarCopy } = require('../source/electron/services/updater/update-manager');
const { createUpdateManagerPanel } = require('../source/electron/services/updater/panel-manager');
const { ActionHistory } = require('../source/electron/services/actions/action-history');
const { CapabilityRegistry, matchCapabilityIntent, formatCapabilityAnswer } = require('../source/electron/services/capabilities/registry');

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-update-mgr-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
  return dir;
}

/** Build a minimal authentic binary ASAR file containing package.json with the given version. */
function writeSyntheticAsar(targetPath, version, name = 'jasmine_ai') {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const pkgBytes = Buffer.from(JSON.stringify({ name, version }), 'utf8');
  const headerObj = { files: { 'package.json': { size: pkgBytes.length, offset: '0' } } };
  const headerJson = Buffer.from(JSON.stringify(headerObj), 'utf8');
  const paddedLen = Math.ceil(headerJson.length / 4) * 4;
  const headerBuf = Buffer.alloc(paddedLen);
  headerJson.copy(headerBuf);
  const headerSize = 8 + paddedLen;
  const pickle = Buffer.alloc(16 + paddedLen);
  pickle.writeUInt32LE(4, 0);
  pickle.writeUInt32LE(headerSize, 4);
  pickle.writeUInt32LE(headerSize - 4, 8);
  pickle.writeUInt32LE(headerJson.length, 12);
  headerBuf.copy(pickle, 16);
  const full = Buffer.concat([pickle, pkgBytes]);
  fs.writeFileSync(targetPath, full);
  return crypto.createHash('sha256').update(full).digest('hex').toLowerCase();
}

async function writeZipFile(targetPath, entries) {
  const zip = new JSZip();
  for (const [k, v] of Object.entries(entries)) zip.file(k, v);
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, buf);
  return crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
}

test('M01 Inspects Project Test vs Installed Desktop copies separately directly from disk ASAR', (t) => {
  const root = makeTempDir(t);
  const projDir = path.join(root, 'project');
  const instDir = path.join(root, 'installed');
  const hProj = writeSyntheticAsar(path.join(projDir, 'resources', 'app.asar'), '3.8.0');
  const hInst = writeSyntheticAsar(path.join(instDir, 'resources', 'app.asar'), '3.7.0');

  const mgr = new UpdateManagerService({ projectDir: projDir, installedDir: instDir });
  const copies = mgr.inspectCopies();
  assert.equal(copies.separated, true);
  assert.equal(copies.inSync, false);
  assert.equal(copies.projectCopy.version, '3.8.0');
  assert.equal(copies.projectCopy.sha256, hProj);
  assert.equal(copies.installedCopy.version, '3.7.0');
  assert.equal(copies.installedCopy.sha256, hInst);

  // When both match -> inSync becomes true
  writeSyntheticAsar(path.join(instDir, 'resources', 'app.asar'), '3.8.0');
  assert.equal(mgr.inspectCopies().inSync, true);
});

test('M02 Wrong, corrupt, or checksum-mismatched packages ALWAYS block installation', async (t) => {
  const root = makeTempDir(t);
  const pkgPath = path.join(root, 'jasmine-patch-3.8.0.zip');
  const validSha = await writeZipFile(pkgPath, { 'resources/app.asar': Buffer.from('synthetic-asar') });
  const mgr = new UpdateManagerService({ projectDir: root, installedDir: path.join(root, 'inst') });

  // 1) Wrong checksum
  const wrongSha = 'a'.repeat(64);
  const resMismatch = await mgr.verifyCandidatePackage({
    version: '3.8.0',
    expectedSha256: wrongSha,
    packagePath: pkgPath,
    verification: { passed: true, total: 10, failed: 0, skipped: 0 },
    ownerApproved: true,
  });
  assert.equal(resMismatch.canInstall, false);
  assert.equal(resMismatch.reasonCode, 'package_checksum');

  // 2) Wrong package structure (no app.asar / delta.json)
  const badStructPath = path.join(root, 'wrong-package.zip');
  const badStructSha = await writeZipFile(badStructPath, { 'readme.txt': 'not a jasmine patch' });
  const resBadStruct = await mgr.verifyCandidatePackage({
    version: '3.8.0',
    expectedSha256: badStructSha,
    packagePath: badStructPath,
    verification: { passed: true, total: 10, failed: 0, skipped: 0 },
    ownerApproved: true,
  });
  assert.equal(resBadStruct.canInstall, false);
  assert.equal(resBadStruct.reasonCode, 'package_contents');

  // 3) Valid package passes when verification & owner approval are complete
  const resGood = await mgr.verifyCandidatePackage({
    version: '3.8.0',
    expectedSha256: validSha,
    packagePath: pkgPath,
    verification: { passed: true, total: 10, failed: 0, skipped: 0 },
    ownerApproved: true,
  });
  assert.equal(resGood.canInstall, true);
  assert.equal(resGood.reasonCode, 'verified_ready');
});

test('M03 Incomplete tests, skipped checks, downgrades, or missing owner approval block installation', async (t) => {
  const root = makeTempDir(t);
  const instDir = path.join(root, 'inst');
  writeSyntheticAsar(path.join(instDir, 'resources', 'app.asar'), '3.8.0');
  const pkgPath = path.join(root, 'jasmine-patch-3.8.0.zip');
  const sha = await writeZipFile(pkgPath, { 'delta.json': JSON.stringify({ format: 1 }) });
  const mgr = new UpdateManagerService({ projectDir: path.join(root, 'proj'), installedDir: instDir });

  // Incomplete (skipped > 0)
  const skipped = await mgr.verifyCandidatePackage({
    version: '3.8.0',
    expectedSha256: sha,
    packagePath: pkgPath,
    verification: { passed: true, total: 10, failed: 0, skipped: 1 },
    ownerApproved: true,
  });
  assert.equal(skipped.canInstall, false);
  assert.equal(skipped.reasonCode, 'tests_complete');

  // Missing owner approval for Installed Desktop
  const noApproval = await mgr.verifyCandidatePackage({
    version: '3.8.0',
    expectedSha256: sha,
    packagePath: pkgPath,
    targetCopy: 'installed_desktop',
    verification: { passed: true, total: 10, failed: 0, skipped: 0 },
    ownerApproved: false,
  });
  assert.equal(noApproval.canInstall, false);
  assert.equal(noApproval.reasonCode, 'owner_approval');

  // Downgrade blocked when requireNewerOrEqual is set
  const downgrade = await mgr.verifyCandidatePackage({
    version: '3.7.0',
    expectedSha256: sha,
    packagePath: pkgPath,
    verification: { passed: true, total: 10, failed: 0, skipped: 0 },
    ownerApproved: true,
    requireNewerOrEqual: true,
  });
  assert.equal(downgrade.canInstall, false);
  assert.equal(downgrade.reasonCode, 'version_order');
});

test('M04 Post-update real version re-read detects updated disk ASAR and lists sanitized rollback backups', (t) => {
  const root = makeTempDir(t);
  const instDir = path.join(root, 'installed');
  const backupsDir = path.join(root, 'Previous-Updates', 'Local-Patches');
  fs.mkdirSync(path.join(backupsDir, 'patch-abc123'), { recursive: true });
  fs.writeFileSync(path.join(backupsDir, 'patch-abc123', 'app.asar'), 'backup');

  writeSyntheticAsar(path.join(instDir, 'resources', 'app.asar'), '3.7.0');
  const mgr = new UpdateManagerService({
    projectDir: path.join(root, 'project'),
    installedDir: instDir,
    backupsDir,
    getRunningVersion: () => '3.7.0', // stale memory version
  });

  // Simulate post-update file swap on disk -> reReadRealVersion MUST read 3.8.0 directly from disk!
  writeSyntheticAsar(path.join(instDir, 'resources', 'app.asar'), '3.8.0');
  const reread = mgr.reReadRealVersion('installed_desktop', '3.8.0');
  assert.equal(reread.ok, true);
  assert.equal(reread.actualVersion, '3.8.0');
  assert.equal(reread.matchesExpected, true);

  const rb = mgr.listRollbackPoints();
  assert.equal(rb.available, true);
  assert.equal(rb.count, 1);
  assert.equal(rb.latest.id, 'patch-abc123');
  assert.equal(rb.latest.hasAsar, true);
});

test('M05 Corrupt ASAR file fails safely without throwing', (t) => {
  const root = makeTempDir(t);
  const badAsar = path.join(root, 'app.asar');
  fs.writeFileSync(badAsar, 'not-an-asar');
  const inspected = inspectAsarCopy(badAsar, 'test');
  assert.equal(inspected.exists, true);
  assert.equal(inspected.version, 'unknown');
  assert.ok(inspected.error);
});

test('M06 Lock gating, Capability Registry local query, and Panel Manager reversible fallback work cleanly', async (t) => {
  const root = makeTempDir(t);
  const projDir = path.join(root, 'proj');
  const instDir = path.join(root, 'inst');
  writeSyntheticAsar(path.join(projDir, 'resources', 'app.asar'), '3.8.0');
  writeSyntheticAsar(path.join(instDir, 'resources', 'app.asar'), '3.7.0');

  let locked = true;
  const history = new ActionHistory({ userDataDir: root });
  const mgr = new UpdateManagerService({
    projectDir: projDir,
    installedDir: instDir,
    isLocked: () => locked,
    actionHistory: history,
  });

  assert.equal(mgr.getSnapshot().authorized, false);
  locked = false;
  const snap = mgr.getSnapshot();
  assert.equal(snap.authorized, true);
  assert.equal(snap.release.previous, '3.7.0');

  const reg = new CapabilityRegistry({
    getVersion: () => '3.8.0',
    providers: {
      updateManager: () => ({
        available: true,
        projectVersion: snap.copies.projectCopy.version,
        installedVersion: snap.copies.installedCopy.version,
        inSync: snap.copies.inSync,
        rollbackCount: snap.rollback.count,
      }),
    },
  });
  const regSnap = await reg.getSnapshot({ force: true });
  const item = regSnap.items.find((i) => i.id === 'builtin:update_manager');
  assert.ok(item);
  const intent = matchCapabilityIntent('Update Manager dikhao');
  assert.equal(intent?.type, 'update_manager');
  const answer = formatCapabilityAnswer(regSnap, intent);
  assert.match(answer, /Update Manager/);
  assert.match(answer, /3\.8\.0/);

  let fallbackOpened = 0;
  const panelMgr = createUpdateManagerPanel({
    updateManager: mgr,
    userDataDir: root,
    getVersion: () => '3.8.0',
    dialog: { showMessageBox: async () => { fallbackOpened += 1; return { response: 0 }; } },
  });
  assert.equal(panelMgr.setUiEnabled(false).ok, true);
  assert.equal(panelMgr.open(), true);
  assert.equal(fallbackOpened, 1);
  assert.equal(panelMgr.setUiEnabled(true).ok, true);
  panelMgr.close();
});
