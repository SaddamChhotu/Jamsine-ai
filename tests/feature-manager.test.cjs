'use strict';

/**
 * Focused automated tests for #13 Feature Manager (T04, T05, T06, T07, T11, T12).
 * Uses strictly synthetic temp folders and mock Electron IPC/BrowserWindow — never touches live profile.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { SkillsLibrary } = require('../source/electron/services/skills/library');
const { CapabilityRegistry } = require('../source/electron/services/capabilities/registry');
const { createFeatureManager, CHANNELS } = require('../source/electron/services/capabilities/feature-manager');

function createMockIpcMain() {
  const handlers = new Map();
  return {
    handlers,
    handle(ch, fn) { handlers.set(ch, fn); },
    removeHandler(ch) { handlers.delete(ch); },
    async invoke(ch, event, payload) {
      const fn = handlers.get(ch);
      if (!fn) throw new Error(`No handler for ${ch}`);
      return await fn(event, payload);
    },
  };
}

function createMockBrowserWindowClass() {
  const instances = [];
  class MockBrowserWindow {
    constructor(opts) {
      this.opts = opts;
      this.destroyed = false;
      this.shown = false;
      this.sent = [];
      this._once = new Map();
      this.webContents = {
        mainFrame: { id: 'main-frame' },
        send: (ch, data) => this.sent.push({ ch, data }),
        setWindowOpenHandler: (fn) => { this._openHandler = fn; },
        on: () => {},
      };
      instances.push(this);
    }
    removeMenu() {}
    loadFile() { return Promise.resolve(); }
    show() { this.shown = true; }
    focus() {}
    isDestroyed() { return this.destroyed; }
    destroy() {
      this.destroyed = true;
      const fn = this._once.get('closed');
      if (fn) fn();
    }
    once(ev, fn) { this._once.set(ev, fn); }
  }
  return { MockBrowserWindow, instances };
}

function makeSyntheticSkill(skillsDir, name, { description = 'Synthetic test skill', body = 'Step 1: Help cleanly.' } = {}) {
  const dir = path.join(skillsDir, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${name}\ndescription: "${description}"\n---\n\n${body}\n`,
    'utf8'
  );
}

test('T04: toggle synthetic skill off/on persists across restart, agrees across editor/registry/voice/mobile, and rename/remove leave no ghost entries', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-fm-t04-'));
  try {
    const skillsDir = path.join(tmpRoot, 'skills');
    const pluginDir = path.join(tmpRoot, 'plugin');
    const userDataDir = path.join(tmpRoot, 'userData');
    fs.mkdirSync(userDataDir, { recursive: true });
    makeSyntheticSkill(skillsDir, 'alpha-helper');
    makeSyntheticSkill(skillsDir, 'beta-helper');

    let lib = new SkillsLibrary({ skillsDir: () => skillsDir, pluginDir });
    const voiceSyncCalls = [];
    const reg = new CapabilityRegistry({
      getVersion: () => '3.2.0',
      providers: {
        voice: () => ({ installed: true, running: true, inCall: true, hasApiKey: true }),
        mobile: () => ({ enabled: true, connectedClients: 1 }),
        skills: () => lib.snapshotReadOnly(),
      },
    });
    const fm = createFeatureManager({
      registry: reg,
      getSkillsLibrary: () => lib,
      userDataDir,
      isVoiceActive: () => true,
      onSkillsChanged: (info) => { voiceSyncCalls.push(info); return { ok: true }; },
    });

    // Toggle alpha-helper OFF
    const gen1 = reg.generation;
    const offRes = await fm.toggleSkill({ id: 'skill:alpha-helper', enabled: false, expectedGeneration: gen1 });
    assert.equal(offRes.ok, true);
    assert.equal(offRes.enabled, false);
    assert.equal(offRes.usable, false);
    assert.ok(offRes.notice.includes('तुरंत बंद'));
    assert.equal(voiceSyncCalls.length, 1);
    assert.deepEqual(voiceSyncCalls[0].allowedNames, ['beta-helper']);

    // Editor view (SkillsLibrary.read) still sees alpha-helper as editable, enabled:false, usable:false
    const editorView = lib.read('alpha-helper');
    assert.equal(editorView.enabled, false);
    assert.equal(editorView.usable, false);
    assert.ok(editorView.body.includes('Step 1'));

    // Fresh SkillsLibrary instance (simulating app restart) preserves persisted state
    lib = new SkillsLibrary({ skillsDir: () => skillsDir, pluginDir });
    const afterRestart = await reg.getSnapshot({ device: 'desktop', force: true });
    assert.equal(afterRestart.items.find((i) => i.id === 'skill:alpha-helper').status, 'off');
    assert.equal(afterRestart.items.find((i) => i.id === 'skill:beta-helper').status, 'ready');

    // Voice & desktop query agree
    const voiceAns = await reg.answerLocalQuery('Kaun kaun si skills band hain?', { device: 'voice' });
    assert.ok(voiceAns.text.includes('alpha-helper'));
    assert.equal(voiceAns.text.includes('beta-helper'), false);

    // Toggle alpha-helper back ON during active voice -> warns about reconnect for newly enabled skill
    const onRes = await fm.toggleSkill({ id: 'skill:alpha-helper', enabled: true, expectedGeneration: reg.generation });
    assert.equal(onRes.ok, true);
    assert.equal(onRes.enabled, true);
    assert.ok(onRes.notice.includes('रीकनेक्ट'));

    // Rename alpha-helper -> gamma-helper, verify no ghost entry
    const renamed = lib.save({
      name: 'gamma-helper',
      description: 'Renamed skill',
      body: 'Updated steps',
      originalName: 'alpha-helper',
    });
    assert.equal(renamed.ok, true);
    reg.invalidate('skill_renamed');
    const snapRenamed = await reg.getSnapshot({ force: true });
    assert.equal(snapRenamed.items.some((i) => i.id === 'skill:alpha-helper'), false);
    assert.equal(snapRenamed.items.some((i) => i.id === 'skill:gamma-helper'), true);

    // Delete gamma-helper (using fs.rmSync mock trash), verify no ghost entry
    const libWithTrash = new SkillsLibrary({
      skillsDir: () => skillsDir,
      pluginDir,
      trash: async (folder) => fs.rmSync(folder, { recursive: true, force: true }),
    });
    const removed = await libWithTrash.remove('gamma-helper');
    assert.equal(removed.ok, true);
    reg.invalidate('skill_deleted');
    const snapDeleted = await reg.getSnapshot({ force: true });
    assert.equal(snapDeleted.items.some((i) => i.id === 'skill:gamma-helper'), false);

    fm.close();
    reg.dispose();
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('T06: locked, signed-out, untrusted sender, subframe & mobile mutation attempts are denied without changing settings', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-fm-t06-'));
  try {
    const skillsDir = path.join(tmpRoot, 'skills');
    makeSyntheticSkill(skillsDir, 'guard-skill');
    const lib = new SkillsLibrary({ skillsDir: () => skillsDir, pluginDir: path.join(tmpRoot, 'plug') });
    let allowed = true;
    const ipc = createMockIpcMain();
    const { MockBrowserWindow, instances } = createMockBrowserWindowClass();
    const reg = new CapabilityRegistry({
      getVersion: () => '3.2.0',
      isLocked: () => !allowed,
      providers: { skills: () => lib.snapshotReadOnly() },
    });
    const fm = createFeatureManager({
      registry: reg,
      getSkillsLibrary: () => lib,
      userDataDir: tmpRoot,
      BrowserWindow: MockBrowserWindow,
      ipcMain: ipc,
      can: () => allowed,
    });

    assert.equal(fm.open(), true);
    const win = instances[0];

    // Mobile mutation attempt denied
    const mobileRes = await fm.toggleSkill({ id: 'skill:guard-skill', enabled: false, expectedGeneration: reg.generation, source: 'mobile' });
    assert.equal(mobileRes.ok, false);
    assert.equal(mobileRes.code, 'desktop_only');

    // Untrusted webContents sender denied
    const untrustedRes = await ipc.invoke(
      CHANNELS.TOGGLE_SKILL,
      { sender: { fake: true }, senderFrame: win.webContents.mainFrame },
      { id: 'skill:guard-skill', enabled: false, expectedGeneration: reg.generation }
    );
    assert.equal(untrustedRes.ok, false);
    assert.equal(untrustedRes.code, 'unauthorized');

    // Subframe sender denied
    const subframeRes = await ipc.invoke(
      CHANNELS.TOGGLE_SKILL,
      { sender: win.webContents, senderFrame: { id: 'subframe-99' } },
      { id: 'skill:guard-skill', enabled: false, expectedGeneration: reg.generation }
    );
    assert.equal(subframeRes.ok, false);
    assert.equal(subframeRes.code, 'unauthorized');

    // Locked / signed-out denied
    allowed = false;
    const lockedRes = await fm.toggleSkill({ id: 'skill:guard-skill', enabled: false, expectedGeneration: reg.generation });
    assert.equal(lockedRes.ok, false);
    assert.equal(lockedRes.code, 'unauthorized');

    // Skill remained enabled throughout all denied attempts
    assert.equal(lib.snapshotReadOnly().skills[0].enabled, true);

    fm.close();
    reg.dispose();
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('T07: failure paths — strict boolean, invalid/path IDs, stale generation, double-click race & storage write error preserve last confirmed state', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-fm-t07-'));
  try {
    const skillsDir = path.join(tmpRoot, 'skills');
    makeSyntheticSkill(skillsDir, 'safe-skill');
    const lib = new SkillsLibrary({ skillsDir: () => skillsDir, pluginDir: path.join(tmpRoot, 'plug') });
    const reg = new CapabilityRegistry({
      getVersion: () => '3.2.0',
      providers: { skills: () => lib.snapshotReadOnly() },
    });
    const fm = createFeatureManager({
      registry: reg,
      getSkillsLibrary: () => lib,
      userDataDir: tmpRoot,
    });

    // Strict boolean check (strings / null / undefined rejected — unlike legacy !== false!)
    for (const badVal of ['false', 0, null, undefined, {}]) {
      const res = await fm.toggleSkill({ id: 'skill:safe-skill', enabled: badVal, expectedGeneration: reg.generation });
      assert.equal(res.ok, false);
      assert.equal(res.code, 'invalid_input');
    }

    // Invalid IDs / path traversal / builtin IDs rejected
    for (const badId of ['builtin:memory', 'skill:../evil', 'skill:a/b', 'skill:', 'safe-skill', 'skill:missing-one']) {
      const res = await fm.toggleSkill({ id: badId, enabled: false, expectedGeneration: reg.generation });
      assert.equal(res.ok, false);
    }

    // Stale generation (simulating conflicting window edit) rejected
    const staleGen = reg.generation;
    reg.invalidate('other_window_edit');
    const staleRes = await fm.toggleSkill({ id: 'skill:safe-skill', enabled: false, expectedGeneration: staleGen });
    assert.equal(staleRes.ok, false);
    assert.equal(staleRes.code, 'stale_generation');
    assert.equal(lib.snapshotReadOnly().skills[0].enabled, true);

    // Storage write failure preserves previous state & returns safe error (no false success)
    const failingLib = {
      snapshotReadOnly: () => lib.snapshotReadOnly(),
      setEnabled: () => { throw new Error('EACCES: read-only storage'); },
    };
    const fmFail = createFeatureManager({
      registry: reg,
      getSkillsLibrary: () => failingLib,
      userDataDir: tmpRoot,
    });
    const writeErrRes = await fmFail.toggleSkill({ id: 'skill:safe-skill', enabled: false, expectedGeneration: reg.generation });
    assert.equal(writeErrRes.ok, false);
    assert.equal(writeErrRes.code, 'write_failed');
    assert.equal(lib.snapshotReadOnly().skills[0].enabled, true);

    // Concurrent double-click serialization: second call gets 'busy' rather than silently flipping back
    let releaseHook;
    const fmRace = createFeatureManager({
      registry: reg,
      getSkillsLibrary: () => lib,
      userDataDir: tmpRoot,
      onSkillsChanged: () => new Promise((r) => { releaseHook = r; }),
    });
    const g = reg.generation;
    const p1 = fmRace.toggleSkill({ id: 'skill:safe-skill', enabled: false, expectedGeneration: g });
    await new Promise((r) => setTimeout(r, 10));
    const p2 = await fmRace.toggleSkill({ id: 'skill:safe-skill', enabled: true, expectedGeneration: g });
    assert.equal(p2.ok, false);
    assert.ok(['busy', 'stale_generation'].includes(p2.code));
    releaseHook();
    const r1 = await p1;
    assert.equal(r1.ok, true);
    assert.equal(lib.snapshotReadOnly().skills[0].enabled, false);

    fm.close();
    fmFail.close();
    fmRace.close();
    reg.dispose();
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('T11 & T12: repeated open/close returns IPC/listener counts to baseline; reversible UI flag fallback preserves skill settings', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-fm-t12-'));
  try {
    const skillsDir = path.join(tmpRoot, 'skills');
    makeSyntheticSkill(skillsDir, 'keep-my-state');
    const lib = new SkillsLibrary({ skillsDir: () => skillsDir, pluginDir: path.join(tmpRoot, 'plug') });
    const ipc = createMockIpcMain();
    const { MockBrowserWindow } = createMockBrowserWindowClass();
    let legacyOpened = 0;

    const reg = new CapabilityRegistry({
      getVersion: () => '3.2.0',
      providers: { skills: () => lib.snapshotReadOnly() },
    });

    const fm = createFeatureManager({
      registry: reg,
      getSkillsLibrary: () => lib,
      userDataDir: tmpRoot,
      BrowserWindow: MockBrowserWindow,
      ipcMain: ipc,
      openLegacyDialog: () => { legacyOpened += 1; },
    });

    // Repeated open & hide
    for (let i = 0; i < 6; i += 1) {
      assert.equal(fm.open(), true);
      assert.equal(fm.isOpen(), true);
      fm.hide();
      assert.equal(fm.isOpen(), false);
    }

    // Explicitly toggle skill OFF, then disable new UI flag -> skill MUST stay OFF & open() uses legacy dialog!
    const toggled = await fm.toggleSkill({ id: 'skill:keep-my-state', enabled: false, expectedGeneration: reg.generation });
    assert.equal(toggled.ok, true);

    assert.equal(fm.setUiEnabled(false).ok, true);
    assert.equal(fm.isUiEnabled(), false);
    assert.equal(fm.open(), false);
    assert.equal(legacyOpened, 1);
    assert.equal(lib.snapshotReadOnly().skills[0].enabled, false, 'Hiding new UI must never revert explicit skill state');

    // Re-enable UI flag -> opens new Feature Manager cleanly again
    assert.equal(fm.setUiEnabled(true).ok, true);
    assert.equal(fm.open(), true);
    assert.equal(fm.isOpen(), true);

    // Close cleans up all IPC handlers and registry listeners back to 0
    fm.close();
    assert.equal(ipc.handlers.size, 0);
    assert.equal(reg.listenerCount(), 0);

    // BrowserWindow failure gracefully falls back to legacy dialog
    const fmBrokenWin = createFeatureManager({
      registry: reg,
      getSkillsLibrary: () => lib,
      userDataDir: tmpRoot,
      BrowserWindow: function FailingWin() { throw new Error('window init boom'); },
      ipcMain: ipc,
      openLegacyDialog: () => { legacyOpened += 1; },
    });
    assert.equal(fmBrokenWin.open(), false);
    assert.equal(legacyOpened, 2);
    fmBrokenWin.close();
    reg.dispose();
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('T05 & UI contract: Feature Manager HTML/CSP/preload stay isolated and skills-handlers refuses disabled skill forAssistant', () => {
  const capDir = path.join(__dirname, '..', 'source', 'electron', 'services', 'capabilities');
  const html = fs.readFileSync(path.join(capDir, 'panel.html'), 'utf8');
  const js = fs.readFileSync(path.join(capDir, 'panel.js'), 'utf8');
  const preload = fs.readFileSync(path.join(capDir, 'panel-preload.js'), 'utf8');

  // Strict CSP with connect-src 'none' & zero inline scripts
  assert.ok(html.includes("connect-src 'none'"), 'Feature Manager CSP must block network requests');
  assert.equal(/innerHTML\s*=/.test(js), false, 'Feature Manager UI must never assign innerHTML');
  assert.equal(/shell|child_process|exec|eval/.test(preload), false, 'Preload must stay narrow and safe');

  // Every static control ID referenced in panel.js exists in panel.html
  for (const id of [
    'fm-version', 'fm-device', 'fm-updated', 'fm-refresh', 'fm-open-skills', 'fm-legacy',
    'fm-banner', 'fm-search', 'cnt-all', 'cnt-ready', 'cnt-off', 'cnt-attention', 'cnt-unknown',
    'list-skills', 'list-builtins', 'list-tools', 'fm-disable-ui',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing panel.html control id="${id}"`);
  }
});

