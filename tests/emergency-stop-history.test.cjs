'use strict';

/**
 * Focused automated tests for Release #3 (v3.5.0):
 *   #20 Emergency Stop + #16 Action History
 * Uses strictly synthetic temp dirs and mocks — never touches live user profile.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ActionHistory } = require('../source/electron/services/actions/action-history');
const { EmergencyStopController } = require('../source/electron/services/actions/emergency-stop');
const { createActionHistoryPanel, CHANNELS } = require('../source/electron/services/actions/panel-manager');
const { CapabilityRegistry } = require('../source/electron/services/capabilities/registry');

function createMockIpcMain() {
  const handlers = new Map();
  return {
    handlers,
    handle(ch, fn) { handlers.set(ch, fn); },
    removeHandler(ch) { handlers.delete(ch); },
    async invoke(ch, event, payload) {
      const fn = handlers.get(ch);
      if (!fn) throw new Error(`Missing handler: ${ch}`);
      return await fn(event, payload);
    },
  };
}

function createMockWindowClass() {
  const instances = [];
  class MockWin {
    constructor(opts) {
      this.opts = opts;
      this.destroyed = false;
      this.sent = [];
      this._once = new Map();
      this.webContents = {
        mainFrame: { id: 'main-frame' },
        send: (ch, d) => this.sent.push({ ch, d }),
        setWindowOpenHandler: () => {},
        on: () => {},
      };
      instances.push(this);
    }
    removeMenu() {}
    loadFile() { return Promise.resolve(); }
    show() {}
    focus() {}
    isDestroyed() { return this.destroyed; }
    destroy() {
      this.destroyed = true;
      const fn = this._once.get('closed');
      if (fn) fn();
    }
    once(ev, fn) { this._once.set(ev, fn); }
  }
  return { MockWin, instances };
}

test('E01: Emergency Stop halts next queued step & second queued job, and honestly distinguishes already-sent work', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-stop-e01-'));
  try {
    const history = new ActionHistory({ userDataDir: tmp });
    const laneLog = [];
    const controller = new EmergencyStopController({
      actionHistory: history,
      lanes: {
        desktopChat: () => { laneLog.push('desktopChat'); },
        voiceAndWork: () => { laneLog.push('voiceAndWork'); },
        computer: () => { laneLog.push('computer'); },
        mobile: () => { laneLog.push('mobile'); },
      },
    });

    const executedSteps = [];
    let releaseStep1;
    const step1Started = new Promise((r) => { releaseStep1 = r; });
    let finishStep1;
    const step1Gate = new Promise((r) => { finishStep1 = r; });

    // Job 1: Step 1 sends something online (alreadySent: true), Steps 2 & 3 MUST NOT run after Stop!
    const job1Promise = controller.enqueueJob({
      title: 'Send report & archive',
      steps: [
        {
          name: 'Send summary to Gemini',
          alreadySent: true,
          run: async () => {
            executedSteps.push('job1-step1');
            releaseStep1();
            await step1Gate;
            return { alreadySent: true, detail: 'Delivered before stop' };
          },
        },
        {
          name: 'Write local copy',
          run: async () => { executedSteps.push('job1-step2'); },
        },
        {
          name: 'Send follow-up',
          run: async () => { executedSteps.push('job1-step3'); },
        },
      ],
    });

    // Job 2: Queued behind Job 1 -> MUST NEVER execute even Step 1!
    const job2Promise = controller.enqueueJob({
      title: 'Queued cleanup job',
      steps: [
        { name: 'Queued step A', run: async () => { executedSteps.push('job2-stepA'); } },
      ],
    });

    await step1Started;
    assert.equal(controller.queuedCount, 1);

    // Fire Emergency Stop while Step 1 is finishing
    const stopRes = await controller.trigger({ reason: 'owner_test_stop', source: 'desktop' });
    finishStep1();

    const [r1, r2] = await Promise.all([job1Promise, job2Promise]);

    assert.equal(stopRes.ok, true);
    assert.equal(stopRes.cancelledQueuedJobs, 1);
    assert.deepEqual(laneLog.sort(), ['computer', 'desktopChat', 'mobile', 'voiceAndWork']);

    // STRICT ASSERTION: NO next step ran after Emergency Stop!
    assert.deepEqual(executedSteps, ['job1-step1']);
    assert.equal(r1.stopped, true);
    assert.equal(r1.completedSteps, 1);
    assert.equal(r1.cancelledSteps, 2);
    assert.equal(r1.alreadySent, true);

    assert.equal(r2.stopped, true);
    assert.equal(r2.completedSteps, 0);
    assert.equal(r2.cancelledSteps, 1);
    assert.equal(r2.alreadySent, false);

    // Action History persisted & shows honest already-sent vs cancelled breakdown
    const snap = history.getSnapshot();
    assert.equal(snap.authorized, true);
    const job1Entry = snap.entries.find((e) => e.title === 'Send report & archive');
    const job2Entry = snap.entries.find((e) => e.title === 'Queued cleanup job');
    assert.equal(job1Entry.status, 'partially_completed');
    assert.equal(job1Entry.alreadySent, true);
    assert.equal(job1Entry.stepsCompleted, 1);
    assert.equal(job1Entry.stepsCancelled, 2);
    assert.equal(job2Entry.status, 'stopped');
    assert.equal(job2Entry.alreadySent, false);

    controller.dispose();
    history.dispose();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('E02: hung lane times out cleanly without blocking Emergency Stop', async () => {
  const controller = new EmergencyStopController({
    laneTimeoutMs: 60,
    lanes: {
      fastLane: () => 'stopped',
      hungLane: () => new Promise(() => {}), // never resolves!
    },
  });
  const t0 = Date.now();
  const res = await controller.trigger({ reason: 'timeout_test' });
  const dt = Date.now() - t0;
  assert.equal(res.ok, true);
  assert.equal(res.lanes.fastLane.ok, true);
  assert.equal(res.lanes.hungLane.ok, false);
  assert.equal(res.lanes.hungLane.error, 'timeout');
  assert.ok(dt < 1000, `Emergency stop should complete rapidly, took ${dt}ms`);
  controller.dispose();
});

test('E03: Action History sanitizes secrets & host paths on disk and hides all entries when locked', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-stop-e03-'));
  try {
    let locked = false;
    const history = new ActionHistory({ userDataDir: tmp, isLocked: () => locked });
    const fakeKey = ['AIza', 'SyFakeActionHistoryKey1234567890ABCD'].join('');
    history.recordInstant({
      kind: 'desktop_chat',
      title: `Check OTP 554433 in C:\\Users\\PrivatePerson\\secret.txt key ${fakeKey}`,
      status: 'completed',
      alreadySent: true,
    });

    const rawDisk = fs.readFileSync(path.join(tmp, 'action-history.json'), 'utf8');
    assert.equal(rawDisk.includes('554433'), false, 'OTP leaked to action-history.json');
    assert.equal(rawDisk.includes('PrivatePerson'), false, 'Host path leaked to action-history.json');
    assert.equal(rawDisk.includes(fakeKey), false, 'API key leaked to action-history.json');

    // Lock hides all entries
    locked = true;
    const lockedSnap = history.getSnapshot();
    assert.equal(lockedSnap.authorized, false);
    assert.equal(lockedSnap.entries.length, 0);
    history.dispose();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('E04: Capability Registry reports Action History & isolated panel enforces CSP, sender checks & reversible fallback', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-stop-e04-'));
  try {
    const history = new ActionHistory({ userDataDir: tmp });
    const stop = new EmergencyStopController({ actionHistory: history });
    const ipc = createMockIpcMain();
    const { MockWin, instances } = createMockWindowClass();
    let legacyShown = 0;

    const panel = createActionHistoryPanel({
      actionHistory: history,
      emergencyStop: stop,
      userDataDir: tmp,
      getVersion: () => '3.5.0',
      BrowserWindow: MockWin,
      ipcMain: ipc,
      dialog: { showMessageBox: async () => { legacyShown += 1; return { response: 0 }; } },
    });

    // Capability Registry integration
    const reg = new CapabilityRegistry({
      getVersion: () => '3.5.0',
      providers: {
        actions: () => ({
          available: true,
          total: history.getSnapshot().total,
          activeCount: 0,
          queuedJobs: stop.queuedCount,
        }),
      },
    });
    const ans = await reg.answerLocalQuery('Action History dikhao', { device: 'desktop' });
    assert.equal(ans.handled, true);
    assert.ok(ans.text.includes('Emergency Stop'));

    // Panel open + untrusted/subframe IPC denied + trusted stop works
    assert.equal(panel.open(), true);
    const win = instances[0];
    assert.equal((await ipc.invoke(CHANNELS.EMERGENCY_STOP, { sender: { bad: true }, senderFrame: win.webContents.mainFrame })).ok, false);
    assert.equal((await ipc.invoke(CHANNELS.EMERGENCY_STOP, { sender: win.webContents, senderFrame: { id: 'sub' } })).ok, false);
    const trustedStop = await ipc.invoke(CHANNELS.EMERGENCY_STOP, { sender: win.webContents, senderFrame: win.webContents.mainFrame });
    assert.equal(trustedStop.ok, true);

    // Reversible UI flag fallback
    assert.equal(panel.setUiEnabled(false).ok, true);
    assert.equal(panel.open(), false);
    assert.equal(legacyShown, 1);

    // Cleanup returns handlers & listeners to 0
    panel.close();
    assert.equal(ipc.handlers.size, 0);
    assert.equal(history.listenerCount(), 0);
    assert.equal(stop.listenerCount(), 0);

    // HTML/CSP/preload hygiene
    const dir = path.join(__dirname, '..', 'source', 'electron', 'services', 'actions');
    const html = fs.readFileSync(path.join(dir, 'panel.html'), 'utf8');
    const js = fs.readFileSync(path.join(dir, 'panel.js'), 'utf8');
    const preload = fs.readFileSync(path.join(dir, 'panel-preload.js'), 'utf8');
    assert.ok(html.includes("connect-src 'none'"));
    assert.equal(/innerHTML\s*=/.test(js), false);
    assert.equal(/shell|child_process|exec|eval/.test(preload), false);
    for (const id of [
      'ah-version', 'ah-active-badge', 'ah-stop-btn', 'ah-clear-btn', 'ah-banner',
      'ah-search', 'ah-cnt-all', 'ah-cnt-sent', 'ah-cnt-stopped', 'ah-cnt-blocked',
      'ah-list', 'ah-last-stop', 'ah-disable-ui',
    ]) {
      assert.ok(html.includes(`id="${id}"`), `Missing actions panel.html id="${id}"`);
    }

    reg.dispose();
    stop.dispose();
    history.dispose();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
