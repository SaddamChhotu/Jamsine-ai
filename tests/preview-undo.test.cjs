'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const { PreviewService } = require('../source/electron/services/preview/preview-service');
const { UniversalUndoService, sha256 } = require('../source/electron/services/preview/undo-service');
const { createPreviewUndoPanel } = require('../source/electron/services/preview/panel-manager');
const { ActionHistory } = require('../source/electron/services/actions/action-history');
const { CapabilityRegistry, matchCapabilityIntent, formatCapabilityAnswer } = require('../source/electron/services/capabilities/registry');
const { create: createDocuments } = require('../source/electron/services/documents/controller');
const { index: studioIndex, snapshot: studioSnapshot, stage: studioStage } = require('../source/electron/services/studio/workshop');
const { quick: studioQuick, targets: studioTargets } = require('../source/electron/services/studio/rules');

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-preview-undo-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
  return dir;
}

test('U01 Preview Mode shows files, destination, impact, upfront irreversibility warning, and sanitizes secrets/paths', (t) => {
  const dir = makeTempDir(t);
  const history = new ActionHistory({ userDataDir: dir });
  const preview = new PreviewService({ userDataDir: dir, actionHistory: history });

  const syntheticKey = ['AIza', 'SyFakePreviewKey12345678901234567890123'].join('');
  const rev = preview.createPreview({
    kind: 'file_modify',
    title: `Update notes for C:\\Users\\SyntheticOwner\\Desktop\\secret.txt with ${syntheticKey}`,
    destination: 'C:\\Users\\SyntheticOwner\\Documents\\Notes',
    targets: [{ target: 'C:\\Users\\SyntheticOwner\\Documents\\Notes\\plan.txt', beforeText: 'line1\nline2', afterText: 'line1\nline2-edited\nline3' }],
    reversible: true,
    hasVerifiedBackup: true,
  });

  assert.equal(rev.reversibility, 'reversible');
  assert.equal(rev.canUndoAfter, true);
  assert.equal(rev.requiresExplicitAck, false);
  assert.equal(rev.targets[0].displayTarget, 'Notes/plan.txt');
  assert.match(rev.targets[0].diffSummary, /\+2 \/ -1 lines/);
  assert.doesNotMatch(rev.title, /SyntheticOwner|AIza/);
  assert.doesNotMatch(rev.destination, /SyntheticOwner/);

  // Irreversible preview MUST warn upfront and block approval without explicit acknowledgement
  const irrev = preview.createPreview({
    kind: 'send_online',
    title: 'Send report summary to Gemini Cloud',
    destination: 'Gemini Cloud API',
    targets: [{ target: 'report.txt', operation: 'send_online' }],
  });
  assert.equal(irrev.reversibility, 'irreversible');
  assert.equal(irrev.canUndoAfter, false);
  assert.equal(irrev.requiresExplicitAck, true);
  assert.ok(irrev.irreversibleWarningHi.includes('चेतावनी'));

  const blocked = preview.decide(irrev.id, { approved: true, ackIrreversible: false });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'irreversible_ack_required');

  const ok = preview.decide(irrev.id, { approved: true, ackIrreversible: true });
  assert.equal(ok.ok, true);
  assert.equal(ok.preview.status, 'approved');

  // Rejecting a pending preview records cancellation cleanly
  const rej = preview.decide(rev.id, { approved: false });
  assert.equal(rej.ok, true);
  assert.equal(rej.preview.status, 'rejected');
  assert.equal(history.getSnapshot({ limit: 5 }).entries[0].kind, 'preview_rejected');
});

test('U02 Universal Undo offers Undo ONLY for reversible actions and restores/removes untouched targets cleanly', (t) => {
  const dir = makeTempDir(t);
  const workDir = makeTempDir(t);
  const history = new ActionHistory({ userDataDir: dir });
  const undo = new UniversalUndoService({ userDataDir: dir, actionHistory: history });

  // 1) Reversible file_modify
  const fileA = path.join(workDir, 'alpha.txt');
  const beforeA = Buffer.from('original-alpha-content', 'utf8');
  const afterA = Buffer.from('jasmine-modified-alpha', 'utf8');
  fs.writeFileSync(fileA, afterA);

  const recA = undo.registerFileModify({
    title: 'Edit alpha.txt',
    filePath: fileA,
    beforeBytes: beforeA,
    afterSha256: sha256(afterA),
  });
  assert.equal(recA.canUndo, true);
  assert.equal(recA.reversible, true);

  const undoResA = undo.undo(recA.id);
  assert.equal(undoResA.ok, true);
  assert.equal(fs.readFileSync(fileA, 'utf8'), 'original-alpha-content');

  // Double-undo blocked cleanly
  const repeatA = undo.undo(recA.id);
  assert.equal(repeatA.ok, false);
  assert.equal(repeatA.reason, 'undone');

  // 2) Reversible file_create
  const fileB = path.join(workDir, 'exported.jpg');
  fs.writeFileSync(fileB, Buffer.from('synthetic-jpg-bytes'));
  const recB = undo.registerFileCreate({ title: 'Export copy', filePath: fileB });
  assert.equal(recB.canUndo, true);

  const undoResB = undo.undo(recB.id);
  assert.equal(undoResB.ok, true);
  assert.equal(fs.existsSync(fileB), false);

  // 3) Irreversible operation NEVER offers Undo
  const recC = undo.recordIrreversible({
    kind: 'send_online',
    title: 'Sent prompt online',
    destination: 'Gemini Cloud',
  });
  assert.equal(recC.reversible, false);
  assert.equal(recC.canUndo, false);
  const undoResC = undo.undo(recC.id);
  assert.equal(undoResC.ok, false);
  assert.equal(undoResC.blocked, true);
  assert.equal(undoResC.reason, 'irreversible');
});

test('U03 Post-Edit Conflict Protection keeps owner later edits 100% safe for both modified and created files', (t) => {
  const dir = makeTempDir(t);
  const workDir = makeTempDir(t);
  const undo = new UniversalUndoService({ userDataDir: dir });

  // Case A: Modified file edited later by owner
  const fileM = path.join(workDir, 'notes.md');
  fs.writeFileSync(fileM, 'jasmine-version', 'utf8');
  const recM = undo.registerFileModify({
    title: 'Update notes.md',
    filePath: fileM,
    beforeBytes: Buffer.from('before-version', 'utf8'),
  });
  assert.equal(recM.canUndo, true);

  // Owner edits file afterwards!
  fs.writeFileSync(fileM, 'owner-newer-precious-edit', 'utf8');
  const snapM = undo.getSnapshot({ limit: 10 }).items.find((i) => i.id === recM.id);
  assert.equal(snapM.canUndo, false);
  assert.equal(snapM.liveState, 'edited_after_change');

  const resM = undo.undo(recM.id);
  assert.equal(resM.ok, false);
  assert.equal(resM.blocked, true);
  assert.equal(resM.reason, 'edited_after_change');
  assert.equal(fs.readFileSync(fileM, 'utf8'), 'owner-newer-precious-edit');

  // Case B: Created file (e.g., exported document) edited later by owner -> MUST NOT be deleted
  const fileC = path.join(workDir, 'doc-export.png');
  fs.writeFileSync(fileC, Buffer.from('initial-export'));
  const recC = undo.registerFileCreate({ title: 'Export PNG', filePath: fileC });
  fs.writeFileSync(fileC, Buffer.from('owner-annotated-png'));

  const resC = undo.undo(recC.id);
  assert.equal(resC.ok, false);
  assert.equal(resC.reason, 'edited_after_change');
  assert.equal(fs.existsSync(fileC), true);
  assert.equal(fs.readFileSync(fileC, 'utf8'), 'owner-annotated-png');
});

test('U04 Documents export and Studio workshop integrate cleanly with Preview Mode & Universal Undo', async (t) => {
  const dir = makeTempDir(t);
  const outDir = makeTempDir(t);
  const preview = new PreviewService({ userDataDir: dir });
  const undo = new UniversalUndoService({ userDataDir: dir });

  // 1) Documents controller save automatically creates Preview + Universal Undo entry
  let win;
  let handler;
  class MockWindow extends EventEmitter {
    constructor() {
      super();
      win = this;
      this.webContents = { mainFrame: {}, setWindowOpenHandler() {}, on() {} };
    }
    loadFile() {}
    isDestroyed() { return Boolean(this.done); }
    destroy() { this.done = true; this.emit('closed'); }
  }
  const ipcMain = { handle(_, fn) { handler = fn; }, removeHandler() { handler = null; } };
  const targetFile = path.join(outDir, 'passport-copy.jpg');
  const dialog = { showSaveDialog: async () => ({ filePath: targetFile }) };
  const docs = createDocuments({
    BrowserWindow: MockWindow,
    dialog,
    ipcMain,
    can: () => true,
    getPreviewService: () => preview,
    getUndoService: () => undo,
  });
  await docs.open();
  const ev = { sender: win.webContents, senderFrame: win.webContents.mainFrame };
  const status = await handler(ev, 'jpg', Buffer.from('synthetic-passport-bytes'));
  assert.equal(status, 'saved');
  docs.close();

  const pSnap = preview.getSnapshot({ limit: 5 });
  const uSnap = undo.getSnapshot({ limit: 5 });
  assert.equal(pSnap.items.length, 1);
  assert.equal(pSnap.items[0].kind, 'document_export');
  assert.equal(pSnap.items[0].reversibility, 'reversible');
  assert.equal(uSnap.items.length, 1);
  assert.equal(uSnap.items[0].canUndo, true);

  // Undo safely removes untouched exported copy
  const undone = undo.undo(uSnap.items[0].id);
  assert.equal(undone.ok, true);
  assert.equal(fs.existsSync(targetFile), false);

  // 2) Studio workshop preview exposes destination, reversibility & canUndoAfter
  const studioRoot = fs.realpathSync.native(makeTempDir(t));
  for (const f of [...studioTargets, 'source/package.json']) {
    fs.mkdirSync(path.dirname(path.join(studioRoot, f)), { recursive: true });
    fs.copyFileSync(path.resolve(__dirname, '..', f), path.join(studioRoot, f));
  }
  const proj = studioIndex(studioRoot);
  const snap = studioSnapshot(proj, studioQuick, studioRoot);
  const staged = studioStage(snap, { action: 'command', kind: 'reply', name: 'hello36', text: 'Preview ready' });
  assert.equal(staged.preview.reversibility, 'reversible');
  assert.equal(staged.preview.canUndoAfter, true);
  assert.match(staged.preview.destination, /quick-replies\.js/);
});

test('U05 Lock/sign-out gating and tampered backup detection block unsafe operations', (t) => {
  const dir = makeTempDir(t);
  const workDir = makeTempDir(t);
  let locked = false;
  const preview = new PreviewService({ userDataDir: dir, isLocked: () => locked });
  const undo = new UniversalUndoService({ userDataDir: dir, isLocked: () => locked });

  const file = path.join(workDir, 'safe.txt');
  fs.writeFileSync(file, 'after-content', 'utf8');
  const rec = undo.registerFileModify({
    title: 'Edit safe.txt',
    filePath: file,
    beforeBytes: Buffer.from('before-content', 'utf8'),
  });
  const prv = preview.createPreview({ kind: 'file_modify', title: 'Pending edit', reversible: true, hasVerifiedBackup: true });

  // Lock active -> hidden & blocked
  locked = true;
  assert.equal(preview.getSnapshot().authorized, false);
  assert.equal(undo.getSnapshot().authorized, false);
  assert.equal(preview.decide(prv.id, { approved: true }).reason, 'unauthorized');
  assert.equal(undo.undo(rec.id).reason, 'unauthorized');

  // Unlock -> tamper backup -> Undo refused!
  locked = false;
  const backupFile = path.join(dir, 'undo-backups-v1', `${rec.id}.bak`);
  fs.writeFileSync(backupFile, 'tampered-backup-bytes', 'utf8');
  const tampered = undo.undo(rec.id);
  assert.equal(tampered.ok, false);
  assert.equal(tampered.reason, 'backup_corrupt');
  assert.equal(fs.readFileSync(file, 'utf8'), 'after-content');
});

test('U06 Capability Registry local query and Panel Manager reversible fallback work cleanly', async (t) => {
  const dir = makeTempDir(t);
  const preview = new PreviewService({ userDataDir: dir });
  const undo = new UniversalUndoService({ userDataDir: dir });
  preview.createPreview({ kind: 'send_online', title: 'Check online warning' });

  const reg = new CapabilityRegistry({
    getVersion: () => '3.6.0',
    providers: {
      previewUndo: () => ({
        available: true,
        pendingPreviews: preview.getSnapshot().pendingCount,
        undoableCount: undo.getSnapshot().undoableCount,
      }),
    },
  });
  const snap = await reg.getSnapshot({ force: true });
  const item = snap.items.find((i) => i.id === 'builtin:preview_undo');
  assert.ok(item);
  assert.equal(item.status, 'ready');

  const intent = matchCapabilityIntent('Universal Undo dikhao');
  assert.equal(intent?.type, 'preview_undo');
  const answer = formatCapabilityAnswer(snap, intent);
  assert.match(answer, /Preview Mode व Universal Undo/);
  assert.match(answer, /1 लंबित प्रीव्यू/);

  let fallbackOpened = 0;
  const panelMgr = createPreviewUndoPanel({
    previewService: preview,
    undoService: undo,
    userDataDir: dir,
    getVersion: () => '3.6.0',
    dialog: { showMessageBox: async () => { fallbackOpened += 1; return { response: 0 }; } },
  });
  assert.equal(panelMgr.isUiEnabled(), true);
  assert.equal(panelMgr.setUiEnabled(false).ok, true);
  assert.equal(panelMgr.isUiEnabled(), false);
  assert.equal(panelMgr.open(), true);
  assert.equal(fallbackOpened, 1);
  assert.equal(panelMgr.setUiEnabled(true).ok, true);
  panelMgr.close();
});
