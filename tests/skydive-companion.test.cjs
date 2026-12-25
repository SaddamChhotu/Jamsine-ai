'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { parseVoiceGuide } = require('../source/electron/services/computer-overlay');
const { SkydiveController, EVERYDAY_APPS } = require('../source/electron/services/skydive/skydive-controller');
const { SkydiveDriveManager, validateLocalUrl } = require('../source/electron/services/skydive/drive-manager');
const { parseFastPathCommand, validateWebUrl, planDryRun } = require('../source/electron/services/skydive/fast-path');
const { createSkydivePanel } = require('../source/electron/services/skydive/panel-manager');
const { PANEL_CHANNEL_MAP, isAllowedPanelIpc } = require('../source/electron/services/ipc-panel-guard');
const { VoiceBetaManager } = require('../source/electron/services/voice-beta-manager');
const { pathToFileURL } = require('node:url');
const { ActionHistory } = require('../source/electron/services/actions/action-history');
const { CapabilityRegistry, matchCapabilityIntent, formatCapabilityAnswer } = require('../source/electron/services/capabilities/registry');

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-skydive-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
  return dir;
}

test('SK01 Everyday Windows app spoken aliases resolve accurately in Guide Mode without allowing clicks', () => {
  assert.deepEqual(parseVoiceGuide('sirf dekho Edge mein Refresh'), { title: 'Edge', name: 'Refresh' });
  assert.deepEqual(parseVoiceGuide('सिर्फ देखो वीएस कोड में Terminal'), { title: 'VS Code', name: 'Terminal' });
  assert.deepEqual(parseVoiceGuide('point karo Microsoft Word mein Save'), { title: 'Word', name: 'Save' });
  assert.deepEqual(parseVoiceGuide('sirf dekho Excel mein Insert'), { title: 'Excel', name: 'Insert' });
  assert.deepEqual(parseVoiceGuide('sirf dekho Settings mein System'), { title: 'Settings', name: 'System' });
  assert.deepEqual(parseVoiceGuide('sirf dekho Paint mein Brushes'), { title: 'Paint', name: 'Brushes' });
  // Must still reject click/action injections
  assert.equal(parseVoiceGuide('sirf dekho Edge mein Refresh and click').invalid, true);
});

test('SK02 SkydiveController showGuide is strictly read-only and never dispatches computer actions', async (t) => {
  const dir = makeTempDir(t);
  const history = new ActionHistory({ userDataDir: dir });
  let dispatched = 0;
  let shownSpec = null;
  const cm = {
    current: null,
    guide: {
      active: null,
      stop() {},
      async display(spec) {
        shownSpec = spec;
        return { ok: true, guideShown: true, text: 'चुना हुआ कंट्रोल पाँच सेकंड तक दिखाया। कोई क्लिक नहीं किया।' };
      },
    },
    async runTask() {
      dispatched += 1;
      return { ok: true };
    },
  };
  const win = { isDestroyed: () => false };
  const ctrl = new SkydiveController({
    getComputerManager: () => cm,
    getActionHistory: () => history,
    getMainWindow: () => win,
  });

  const res = await ctrl.showGuide({ appTitle: 'Edge', controlName: 'Refresh', style: 'smart' });
  assert.equal(res.ok, true);
  assert.equal(res.guideShown, true);
  assert.deepEqual(shownSpec, { title: 'Edge', name: 'Refresh', style: 'smart' });
  assert.equal(dispatched, 0);
  assert.equal(ctrl.getSnapshot().lastGuide.name, 'Refresh');
  assert.equal(history.getSnapshot({ limit: 3 }).entries[0].kind, 'skydive_guide');
});

test('SK03 Confirmed Click requires explicit native approval, respects Stop epoch, and consumes lastGuide', async (t) => {
  const dir = makeTempDir(t);
  const history = new ActionHistory({ userDataDir: dir });
  const dispatchedTasks = [];
  let stopEpoch = 1;
  let dialogResponse = 0; // Cancel first
  const cm = {
    current: null,
    guide: {
      active: null,
      stop() {},
      async display() { return { ok: true, guideShown: true, text: 'Shown' }; },
    },
    async runTask(opts) {
      dispatchedTasks.push(opts);
      return { ok: true };
    },
  };
  const es = {
    get stopEpoch() { return stopEpoch; },
    canProceed: (ep) => ep === stopEpoch,
    async trigger() { stopEpoch += 1; },
  };
  const win = { isDestroyed: () => false };
  const dialog = {
    async showMessageBox() { return { response: dialogResponse }; },
  };

  const ctrl = new SkydiveController({
    getComputerManager: () => cm,
    getEmergencyStop: () => es,
    getActionHistory: () => history,
    getMainWindow: () => win,
    dialog,
  });

  await ctrl.showGuide({ appTitle: 'Calculator', controlName: 'Seven' });

  // 1) Cancel click -> zero dispatch
  const cancelled = await ctrl.confirmAndClick({});
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.cancelled, true);
  assert.equal(dispatchedTasks.length, 0);

  // 2) Stop epoch invalidated during dialog -> zero dispatch
  const raceCtrl = new SkydiveController({
    getComputerManager: () => cm,
    getEmergencyStop: () => es,
    getMainWindow: () => win,
    dialog: {
      async showMessageBox() {
        stopEpoch += 1; // Emergency Stop fired while dialog was open!
        return { response: 1 };
      },
    },
  });
  const stoppedDuringDialog = await raceCtrl.confirmAndClick({ appTitle: 'Calculator', controlName: 'Seven' });
  assert.equal(stoppedDuringDialog.ok, false);
  assert.equal(dispatchedTasks.length, 0);

  // 3) Explicit Click Once -> dispatches ONE verified exact button click and consumes lastGuide
  dialogResponse = 1;
  const approved = await ctrl.confirmAndClick({});
  assert.equal(approved.ok, true);
  assert.equal(dispatchedTasks.length, 1);
  assert.equal(dispatchedTasks[0].task, 'click "Seven" button');
  assert.equal(dispatchedTasks[0].maxSteps, 1);
  assert.equal(ctrl.getSnapshot().lastGuide, null);
});

test('SK04 Lock/sign-out blocks Skydive Guide & Click and clears private lastGuide', async () => {
  let locked = false;
  const cm = {
    current: null,
    guide: { async display() { return { ok: true, guideShown: true, text: 'Shown' }; }, stop() {} },
    async runTask() { return { ok: true }; },
  };
  const ctrl = new SkydiveController({
    getComputerManager: () => cm,
    getMainWindow: () => ({ isDestroyed: () => false }),
    dialog: { async showMessageBox() { return { response: 1 }; } },
    isLocked: () => locked,
  });
  await ctrl.showGuide({ appTitle: 'Notepad', controlName: 'File' });
  assert.ok(ctrl.getSnapshot().lastGuide);

  locked = true;
  ctrl.clearPrivateState();
  assert.equal(ctrl.getSnapshot().authorized, false);
  assert.equal((await ctrl.showGuide({ appTitle: 'Notepad', controlName: 'File' })).reason, 'unauthorized');
  assert.equal((await ctrl.confirmAndClick({ appTitle: 'Notepad', controlName: 'File' })).reason, 'unauthorized');
});

test('SK05 1-click stopAll stops Guide, ComputerManager, and triggers EmergencyStop', async () => {
  const calls = [];
  const ctrl = new SkydiveController({
    getComputerManager: () => ({
      current: null,
      guide: { stop() { calls.push('guide'); } },
      stop() { calls.push('computer'); },
    }),
    getEmergencyStop: () => ({
      stopEpoch: 1,
      canProceed: () => true,
      async trigger() { calls.push('emergency'); },
    }),
  });
  const res = await ctrl.stopAll();
  assert.equal(res.ok, true);
  assert.deepEqual(calls, ['guide', 'computer', 'emergency']);
});

test('SK06 Capability Registry local query and Skydive Panel reversible fallback work cleanly', async (t) => {
  const dir = makeTempDir(t);
  const ctrl = new SkydiveController({
    getComputerManager: () => ({ current: null, guide: { stop() {} }, stop() {} }),
  });

  const reg = new CapabilityRegistry({
    getVersion: () => '3.20.0',
    providers: {
      skydive: () => ({ available: true, phase: 'idle', appCount: EVERYDAY_APPS.length }),
    },
  });
  const snap = await reg.getSnapshot({ force: true });
  const item = snap.items.find((i) => i.id === 'builtin:skydive_companion');
  assert.ok(item);
  assert.equal(item.status, 'ready');

  const intent = matchCapabilityIntent('Skydive status batao');
  assert.equal(intent?.type, 'skydive');
  const answer = formatCapabilityAnswer(snap, intent);
  assert.match(answer, /Skydive Companion/);
  assert.match(answer, /9 रोज़मर्रा के Windows ऐप्स/);

  let fallbackCount = 0;
  const panelMgr = createSkydivePanel({
    skydiveController: ctrl,
    userDataDir: dir,
    getVersion: () => '3.20.0',
    dialog: { showMessageBox: async () => { fallbackCount += 1; return { response: 0 }; } },
  });
  assert.equal(panelMgr.setUiEnabled(false).ok, true);
  assert.equal(panelMgr.open(), true);
  assert.equal(fallbackCount, 1);
  assert.equal(panelMgr.setUiEnabled(true).ok, true);
  panelMgr.close();
});

test('SK07 Sub-50ms Fast-Path opens everyday apps and ANY valid http/https website while blocking unsafe schemes', async (t) => {
  const dir = makeTempDir(t);
  const history = new ActionHistory({ userDataDir: dir });
  const openedUrls = [];
  const spawnedApps = [];

  const ctrl = new SkydiveController({
    getActionHistory: () => history,
    shell: {
      async openExternal(url) {
        openedUrls.push(url);
      },
    },
    spawnFn(exe, args, opts) {
      spawnedApps.push({ exe, args, shell: opts.shell });
      return { unref() {} };
    },
  });

  // 1) Everyday Windows app in Hindi/Hinglish
  const calc = await ctrl.runFastPath({ command: 'Calculator kholo' });
  assert.equal(calc.ok, true);
  assert.equal(calc.kind, 'open_app');
  assert.equal(spawnedApps[0].exe, 'calc.exe');
  assert.equal(spawnedApps[0].shell, false);

  // 2) ANY arbitrary website domain or URL (no site whitelist restriction)
  const customSite = await ctrl.runFastPath({ command: 'drfone.wondershare.net' });
  assert.equal(customSite.ok, true);
  assert.equal(openedUrls[0], 'https://drfone.wondershare.net/');

  // 3) Direct YouTube & Google searches
  const yt = await ctrl.runFastPath({ command: 'YouTube par lofi music chalao' });
  assert.equal(yt.ok, true);
  assert.match(openedUrls[1], /^https:\/\/www\.youtube\.com\/results\?search_query=lofi/);

  const goog = await ctrl.runFastPath({ command: 'Google par Delhi weather search karo' });
  assert.equal(goog.ok, true);
  assert.match(openedUrls[2], /^https:\/\/www\.google\.com\/search\?q=Delhi/);

  // 4) Unsafe non-web schemes MUST still be blocked
  for (const bad of ['file:///C:/Windows/win.ini', 'javascript:alert(1)', 'cmd:calc', 'data:text/html,hi']) {
    assert.equal(validateWebUrl(bad), null);
    const blocked = await ctrl.runFastPath({ command: bad });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.reason, 'unsafe_scheme');
  }

  assert.equal(history.getSnapshot({ limit: 5 }).entries[0].kind, 'skydive_fast_path');
});

test('SK08 Dry-Run plans Guide, Fast-Path, and Agent S3 tasks read-only without launching or clicking', () => {
  let launches = 0;
  let clicks = 0;
  const ctrl = new SkydiveController({
    getComputerManager: () => ({
      current: null,
      guide: { async display() { clicks += 1; return { ok: true }; }, stop() {} },
      async runTask() { clicks += 1; return { ok: true }; },
    }),
    shell: { async openExternal() { launches += 1; } },
    spawnFn() { launches += 1; return { unref() {} }; },
  });

  // 1) Guide route
  const g = ctrl.runDryRun({ command: 'sirf dekho Calculator mein Seven' });
  assert.equal(g.ok, true);
  assert.equal(g.dryRun.route, 'guide');
  assert.equal(g.dryRun.reversible, true);

  // 2) Fast-Path route
  const f = ctrl.runDryRun({ command: 'YouTube kholo' });
  assert.equal(f.ok, true);
  assert.equal(f.dryRun.route, 'fast_path');
  assert.equal(f.dryRun.target, 'https://www.youtube.com');

  // 3) General Agent S3 route with sensitive keyword warning
  const s = ctrl.runDryRun({ command: 'Open bank page and make payment' });
  assert.equal(s.ok, true);
  assert.equal(s.dryRun.route, 'agent_s3');
  assert.equal(s.dryRun.sensitiveWarning, true);
  assert.equal(s.dryRun.reversible, false);

  // 4) Zero side effects during Dry-Run
  assert.equal(launches, 0);
  assert.equal(clicks, 0);
  assert.equal(ctrl.getSnapshot().lastDryRun.route, 'agent_s3');

  // 5) Unsafe scheme blocked in Dry-Run too
  assert.equal(planDryRun('javascript:alert(1)').ok, false);
});

test('SK09 Lock/sign-out blocks Dry-Run and Fast-Path and clears lastDryRun', async () => {
  let locked = false;
  let opened = 0;
  const ctrl = new SkydiveController({
    shell: { async openExternal() { opened += 1; } },
    isLocked: () => locked,
  });
  assert.equal(ctrl.runDryRun({ command: 'Google kholo' }).ok, true);
  assert.ok(ctrl.getSnapshot().lastDryRun);

  locked = true;
  ctrl.clearPrivateState();
  assert.equal(ctrl.getSnapshot().lastDryRun, null);
  assert.equal(ctrl.runDryRun({ command: 'Google kholo' }).reason, 'unauthorized');
  assert.equal((await ctrl.runFastPath({ command: 'Google kholo' })).reason, 'unauthorized');
  assert.equal(opened, 0);
});

test('SK10 Strict per-panel IPC guard allows all 8 Tray panels on their own channels and blocks cross-panel/untrusted origins', () => {
  const electronDir = path.join('C:', 'Users', 'Test User', 'AppData', 'Local', 'Programs', 'Jasmine AI', 'resources', 'app.asar', 'electron');

  // Every panel can invoke its own channels (including spaces & case-insensitive drive letters)
  for (const entry of PANEL_CHANNEL_MAP) {
    const panelPath = path.join(electronDir, 'services', entry.dir, entry.file);
    const panelUrl = pathToFileURL(panelPath).href;
    const lowerDriveUrl = panelUrl.replace(/^file:\/\/\/C:/, 'file:///c:');
    for (const ch of entry.channels) {
      assert.equal(isAllowedPanelIpc(ch, panelUrl, electronDir), true, `${entry.dir} must allow ${ch}`);
      assert.equal(isAllowedPanelIpc(ch, lowerDriveUrl, electronDir), true, `${entry.dir} lowercase drive must allow ${ch}`);
    }
  }

  // Cross-panel and untrusted origins MUST be blocked
  const skydiveUrl = pathToFileURL(path.join(electronDir, 'services', 'skydive', 'panel.html')).href;
  const actionsUrl = pathToFileURL(path.join(electronDir, 'services', 'actions', 'panel.html')).href;
  assert.equal(isAllowedPanelIpc('plugins:run', skydiveUrl, electronDir), false);
  assert.equal(isAllowedPanelIpc('actions:clear-history', skydiveUrl, electronDir), false);
  assert.equal(isAllowedPanelIpc('load-chats', skydiveUrl, electronDir), false);
  assert.equal(isAllowedPanelIpc('skydive:fast-path', actionsUrl, electronDir), false);
  assert.equal(isAllowedPanelIpc('skydive:get-state', 'https://evil.example/panel.html', electronDir), false);
  assert.equal(isAllowedPanelIpc('skydive:get-state', 'file:///C:/temp/panel.html', electronDir), false);

  // main.js must wire isAllowedPanelIpc in its global ipcMain.handle gate
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'source', 'electron', 'main.js'), 'utf8');
  assert.match(mainSrc, /isAllowedPanelIpc\(channel,\s*senderUrl,\s*__dirname\)/);
});

test('SK11 Voice Beta registers Skydive tools and dispatches Fast-Path, Dry-Run, Panel, Status, and Stop safely', async (t) => {
  const dir = makeTempDir(t);
  const openedUrls = [];
  let panelOpened = 0;
  let stopped = 0;
  let locked = false;

  const ctrl = new SkydiveController({
    shell: { async openExternal(url) { openedUrls.push(url); } },
    getComputerManager: () => ({ current: null, guide: { stop() {} }, stop() { stopped += 1; } }),
    isLocked: () => locked,
  });

  const vbm = new VoiceBetaManager({ userDataDir: dir });
  vbm.setSkydiveController(ctrl);
  const payload = vbm._agentPayload({ tools: [], user_name: 'Owner' });
  const names = payload.tools.map((tool) => tool.name);
  assert.ok(names.includes('jplugin_skydive_fast_path'));
  assert.ok(names.includes('jplugin_skydive_dry_run'));
  assert.ok(names.includes('jplugin_skydive_control'));

  const fp = await ctrl.dispatchVoiceTool({ name: 'jplugin_skydive_fast_path', text: 'drfone.wondershare.net' });
  assert.equal(fp.ok, true);
  assert.equal(openedUrls[0], 'https://drfone.wondershare.net/');

  const dr = await ctrl.dispatchVoiceTool({ name: 'jplugin_skydive_dry_run', text: 'Open bank page and make payment' });
  assert.equal(dr.ok, true);
  assert.match(dr.text, /Agent S3/);

  const op = await ctrl.dispatchVoiceTool({
    name: 'jplugin_skydive_control',
    text: 'open',
    openPanel: () => { panelOpened += 1; return true; },
  });
  assert.equal(op.ok, true);
  assert.equal(panelOpened, 1);

  const st = await ctrl.dispatchVoiceTool({ name: 'jplugin_skydive_control', text: 'stop' });
  assert.equal(st.ok, true);
  assert.equal(stopped, 1);

  // Locked blocks all voice Skydive actions
  locked = true;
  const blocked = await ctrl.dispatchVoiceTool({ name: 'jplugin_skydive_fast_path', text: 'YouTube' });
  assert.equal(blocked.ok, false);
});

test('SK12 Classic Live Voice workTask routes verified Fast-Path commands in <50ms without waking heavy work engine', async (t) => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (req, parent, isMain) {
    if (req === 'electron') {
      return {
        app: { isPackaged: false, getPath: () => os.tmpdir() },
        BrowserWindow: { getAllWindows: () => [] },
        globalShortcut: { register: () => true, unregister: () => {} },
      };
    }
    return origLoad.call(this, req, parent, isMain);
  };
  t.after(() => { Module._load = origLoad; });

  const dir = makeTempDir(t);
  const openedUrls = [];
  const workEvents = [];
  let engineWoken = 0;

  const ctrl = new SkydiveController({
    shell: { async openExternal(url) { openedUrls.push(url); } },
  });
  const vbm = new VoiceBetaManager({ userDataDir: dir });
  vbm.setSkydiveController(ctrl);
  vbm._sendWork = (ev) => workEvents.push(ev);
  vbm._ensureEngine = async () => { engineWoken += 1; };
  vbm._workRoute = () => ({ ok: true, mode: 'local' });

  const { speechKey } = require('../source/dist/chat-context-helpers');
  vbm._classicLive = true;
  vbm._classicTurn = {
    id: 'turn-fp-1',
    at: Date.now(),
    claimed: true,
    used: false,
    kind: 'task',
    transcript: speechKey('YouTube kholo'),
    valid: () => true,
  };

  const res = await vbm.workTask({
    desk: 'chat-1',
    text: 'YouTube kholo',
    intent: 'task',
    turnId: 'turn-fp-1',
  });

  assert.equal(res.ok, true);
  assert.equal(res.fastPath, true);
  assert.equal(openedUrls[0], 'https://www.youtube.com/');
  assert.equal(engineWoken, 0);
  assert.equal(workEvents.length, 2);
  assert.equal(workEvents[0].kind, 'started');
  assert.equal(workEvents[1].kind, 'done');
  assert.equal(workEvents[1].status, 'completed');
});

test('SK13 Voice Python prompt documents Skydive Fast-Path, Dry-Run, and Control tools', () => {
  const cfgPath = path.join(__dirname, '..', 'resources', 'jasmine-voice', 'jasmine_voice', 'config.py');
  const src = fs.readFileSync(cfgPath, 'utf8');
  assert.match(src, /jplugin_skydive_drive/);
  assert.match(src, /jplugin_skydive_fast_path/);
  assert.match(src, /jplugin_skydive_dry_run/);
  assert.match(src, /jplugin_skydive_control/);
});

test('SK14 SkydiveDriveManager uses owner selected Jasmine model and supports 100% local Vision URL safely', (t) => {
  const dir = makeTempDir(t);
  let selectedModel = 'gemini-4-carbon';
  const dm = new SkydiveDriveManager({
    userDataDir: dir,
    getSelectedModel: () => selectedModel,
    getGeminiKey: () => 'AIza-synthetic-test-key',
  });

  // Respects owner's active selected model dynamically
  assert.equal(dm.resolveActiveRoute().provider, 'selected');
  assert.equal(dm.resolveActiveRoute().model, 'gemini-4-carbon');
  selectedModel = 'gemini-3.8-flash';
  assert.equal(dm.resolveActiveRoute().model, 'gemini-3.8-flash');

  // Local Vision model rejects remote/non-localhost URLs and accepts 127.0.0.1 / localhost
  assert.equal(validateLocalUrl('https://evil.example/v1'), null);
  assert.equal(dm.saveConfig({ provider: 'local', localUrl: 'https://evil.example/v1' }).ok, false);

  const saved = dm.saveConfig({
    provider: 'local',
    localUrl: 'http://127.0.0.1:11434/v1',
    localModel: 'qwen2.5vl:7b',
    safetyMode: 'smart_gate',
  });
  assert.equal(saved.ok, true);
  assert.equal(dm.resolveActiveRoute().provider, 'local');
  assert.equal(dm.resolveActiveRoute().model, 'qwen2.5vl:7b');
  assert.equal(dm.resolveActiveRoute().apiKey, 'local');
  dm.dispose();
});

test('SK15 SkydiveDriveManager streams steps, Smart Gate approve, live steering, overlay events, and Voice drive dispatch', async (t) => {
  const { EventEmitter } = require('node:events');
  const { PassThrough } = require('node:stream');
  const dir = makeTempDir(t);
  const history = new ActionHistory({ userDataDir: dir });
  const overlayEvents = [];
  const sentToPy = [];

  const fakeChild = new EventEmitter();
  fakeChild.stdout = new PassThrough();
  fakeChild.stderr = new PassThrough();
  fakeChild.stdin = new PassThrough();
  fakeChild.stdin.on('data', (chunk) => {
    for (const line of chunk.toString('utf8').split('\n').filter(Boolean)) {
      sentToPy.push(JSON.parse(line));
    }
  });
  fakeChild.kill = () => {};

  const dm = new SkydiveDriveManager({
    userDataDir: dir,
    getSelectedModel: () => 'gemini-4-hydrogen',
    getGeminiKey: () => 'AIza-synthetic-test-key',
    getComputerOverlay: () => ({ event: (ev) => overlayEvents.push(ev) }),
    getActionHistory: () => history,
    runtime: {
      resolvePython: () => '/fake/python',
      resolveRunnerScript: () => path.join(__dirname, '..', 'resources', 'jasmine-computer', 'runner.py'),
    },
    spawnProcess: () => {
      setTimeout(() => fakeChild.stdout.write(JSON.stringify({ event: 'ready' }) + '\n'), 5);
      return fakeChild;
    },
  });

  const ctrl = new SkydiveController({ driveManager: dm, getActionHistory: () => history });

  // 1) Voice jplugin_skydive_drive starts Drive with owner's selected model
  const started = await ctrl.dispatchVoiceTool({ name: 'jplugin_skydive_drive', text: 'Search laptops on Flipkart' });
  assert.equal(started.ok, true);
  assert.equal(sentToPy[0].cmd, 'start');
  assert.equal(sentToPy[0].model, 'gemini-4-hydrogen');
  const taskId = sentToPy[0].id;

  // 2) Voice jplugin_skydive_drive while active steers live instead of failing
  const steered = await ctrl.dispatchVoiceTool({ name: 'jplugin_skydive_drive', text: 'Filter under 50000' });
  assert.equal(steered.ok, true);
  assert.equal(sentToPy[1].cmd, 'steer');
  assert.equal(sentToPy[1].text, 'Filter under 50000');

  // 3) Smart Gate confirm_required -> approveDrive() -> task_done
  fakeChild.stdout.write(JSON.stringify({ event: 'task_started', id: taskId, max_steps: 25 }) + '\n');
  fakeChild.stdout.write(JSON.stringify({ event: 'step', id: taskId, step: 1, thought: 'Opened Chrome', action: 'click' }) + '\n');
  fakeChild.stdout.write(JSON.stringify({ event: 'confirm_required', id: taskId, step: 2, action: 'click', reason: 'Checkout confirmation' }) + '\n');
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(ctrl.getSnapshot().phase, 'waiting_confirm');
  assert.equal(ctrl.approveDrive().ok, true);
  assert.equal(sentToPy.at(-1).cmd, 'approve');

  fakeChild.stdout.write(JSON.stringify({ event: 'task_done', id: taskId, status: 'done', steps: 2, summary: 'Laptops ready.' }) + '\n');
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(ctrl.getSnapshot().phase, 'idle');
  assert.ok(overlayEvents.some((e) => e.event === 'task_queued'));
  assert.ok(overlayEvents.some((e) => e.event === 'step'));
  assert.ok(overlayEvents.some((e) => e.event === 'task_done'));
  assert.equal(history.getSnapshot({ limit: 3 }).entries[0].kind, 'skydive_drive');
  ctrl.dispose();
});

test('SK16 Floating Skydive Bar IPC channels are strictly locked to floating-bar.html and Ctrl+Shift+Space is wired in main.js', () => {
  const electronDir = path.join('C:', 'Users', 'Test User', 'Jasmine AI', 'resources', 'app.asar', 'electron');
  const barUrl = pathToFileURL(path.join(electronDir, 'services', 'skydive', 'floating-bar.html')).href;
  const panelUrl = pathToFileURL(path.join(electronDir, 'services', 'skydive', 'panel.html')).href;

  assert.equal(isAllowedPanelIpc('skydive:bar-get-state', barUrl, electronDir), true);
  assert.equal(isAllowedPanelIpc('skydive:bar-start-drive', barUrl, electronDir), true);
  assert.equal(isAllowedPanelIpc('skydive:bar-steer', barUrl, electronDir), true);
  assert.equal(isAllowedPanelIpc('skydive:start-drive', panelUrl, electronDir), true);
  // Cross-window denial
  assert.equal(isAllowedPanelIpc('skydive:bar-start-drive', panelUrl, electronDir), false);
  assert.equal(isAllowedPanelIpc('skydive:start-drive', barUrl, electronDir), false);

  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'source', 'electron', 'main.js'), 'utf8');
  assert.match(mainSrc, /CommandOrControl\+Shift\+Space/);
  assert.match(mainSrc, /createSkydiveFloatingBar/);

  // UI regression guards: [hidden] must override flex, hasShadow: false avoids black frame, and Drive start auto-hides pill
  const barCss = fs.readFileSync(path.join(__dirname, '..', 'source', 'electron', 'services', 'skydive', 'floating-bar.css'), 'utf8');
  const panelCss = fs.readFileSync(path.join(__dirname, '..', 'source', 'electron', 'services', 'skydive', 'panel.css'), 'utf8');
  const barMgr = fs.readFileSync(path.join(__dirname, '..', 'source', 'electron', 'services', 'skydive', 'floating-bar-manager.js'), 'utf8');
  assert.match(barCss, /\[hidden\]\s*\{\s*display:\s*none\s*!important;/);
  assert.match(panelCss, /\[hidden\]\s*\{\s*display:\s*none\s*!important;/);
  assert.match(barMgr, /hasShadow:\s*false/);
  assert.match(barMgr, /if\s*\(res\?\.ok\)\s*hide\(\)/);
});
