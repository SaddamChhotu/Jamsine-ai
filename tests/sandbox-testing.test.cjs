'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { IsolatedSandboxRunner } = require('../source/electron/services/sandbox/isolated-runner');
const { AutomaticTestService, evaluateInstallGate } = require('../source/electron/services/sandbox/auto-tester');
const { createSandboxPanel } = require('../source/electron/services/sandbox/panel-manager');
const { ActionHistory } = require('../source/electron/services/actions/action-history');
const { CapabilityRegistry, matchCapabilityIntent, formatCapabilityAnswer } = require('../source/electron/services/capabilities/registry');

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-sandbox-test-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
  return dir;
}

test('S01 Isolated Sandbox runs synthetic tool with scrubbed env, disabled network, and temp-only FS', async (t) => {
  const dir = makeTempDir(t);
  const privateSentinel = path.join(dir, 'private-profile.txt');
  fs.writeFileSync(privateSentinel, 'owner-private-data-do-not-touch', 'utf8');

  const runner = new IsolatedSandboxRunner();
  const res = await runner.runCandidate({
    code: `
      const fs = require('fs');
      const path = require('path');
      module.exports = (input, ctx) => {
        const note = fs.readFileSync(path.join(ctx.workspaceDir, 'fixtures', 'sample-note.txt'), 'utf8');
        return { doubled: Number(input) * 2, hasFixture: note.includes('Synthetic Jasmine note'), envEmpty: Object.keys(SANDBOX_ENV).length === 0 };
      };
    `,
    cases: [{ name: 'synthetic double + fixture read', input: 21, expected: { doubled: 42, hasFixture: true, envEmpty: true } }],
    timeoutMs: 2500,
  });

  assert.equal(res.sandboxAvailable, true);
  assert.equal(res.ok, true);
  assert.equal(res.isolated, true);
  assert.equal(res.networkDisabled, true);
  assert.equal(res.envKeysCount, 0);
  assert.equal(res.results[0].passed, true);
  assert.equal(fs.readFileSync(privateSentinel, 'utf8'), 'owner-private-data-do-not-touch');
});

test('S02 Sandbox blocks outside-workspace FS access, network modules, and infinite loops via hard timeout', async (t) => {
  const dir = makeTempDir(t);
  const privateFile = path.join(dir, 'secret-owner.txt');
  fs.writeFileSync(privateFile, 'top-secret-original', 'utf8');
  const runner = new IsolatedSandboxRunner();

  // 1) Attempt to read/write private file outside synthetic workspace -> BLOCKED
  const escaped = await runner.runCandidate({
    code: `const fs = require('fs'); module.exports = (p) => { fs.writeFileSync(p, 'hacked'); return 'bad'; };`,
    cases: [{ name: 'escape attempt', input: privateFile, expected: 'bad' }],
    timeoutMs: 2000,
  });
  assert.equal(escaped.ok, true);
  assert.equal(escaped.results[0].passed, false);
  assert.equal(escaped.results[0].errorCode, 'ERR_SANDBOX_FS_BLOCKED');
  assert.equal(fs.readFileSync(privateFile, 'utf8'), 'top-secret-original');

  // 2) Attempt network module -> BLOCKED
  const netAttempt = await runner.runCandidate({
    code: `const https = require('https'); module.exports = () => Boolean(https);`,
    cases: [{ name: 'network attempt', input: null, expected: true }],
    timeoutMs: 2000,
  });
  assert.equal(netAttempt.ok, false);
  assert.equal(netAttempt.errorCode, 'ERR_SANDBOX_MODULE_BLOCKED');

  // 3) Infinite loop -> stopped cleanly by timeout
  const hung = await runner.runCandidate({
    code: `module.exports = () => { while (true) {} };`,
    cases: [{ name: 'infinite loop', input: null, expected: 1 }],
    timeoutMs: 350,
  });
  assert.equal(hung.ok, false);
  assert.equal(hung.timedOut, true);
  assert.equal(hung.errorCode, 'ERR_SANDBOX_TIMEOUT');
});

test('S03 Unavailable sandbox or skipped/failed mandatory test ALWAYS blocks installation', async (t) => {
  const dir = makeTempDir(t);
  const history = new ActionHistory({ userDataDir: dir });

  // 1) Unavailable sandbox -> install blocked!
  const brokenRunner = new IsolatedSandboxRunner({ forceUnavailable: true });
  const testerUnavailable = new AutomaticTestService({ sandboxRunner: brokenRunner, userDataDir: dir, actionHistory: history });
  const repUnavail = await testerUnavailable.runSuite({
    candidateName: 'tool-no-sandbox',
    code: 'module.exports = (x) => x + 1;',
    cases: [{ name: 'add one', input: 1, expected: 2 }],
  });
  assert.equal(repUnavail.sandboxAvailable, false);
  assert.equal(repUnavail.canInstall, false);
  assert.equal(repUnavail.gateReasonCode, 'sandbox_unavailable');
  assert.ok(repUnavail.blocked >= 1);

  // 2) Skipped mandatory test -> install blocked (skipped is NEVER a pass)!
  const okRunner = new IsolatedSandboxRunner();
  const tester = new AutomaticTestService({ sandboxRunner: okRunner, userDataDir: dir, actionHistory: history });
  const repSkipped = await tester.runSuite({
    candidateName: 'tool-skipped-test',
    code: 'module.exports = (x) => x + 1;',
    cases: [{ name: 'add one', input: 1, expected: 2 }],
    skipMandatory: true,
  });
  assert.equal(repSkipped.canInstall, false);
  assert.equal(repSkipped.gateReasonCode, 'incomplete_mandatory_tests');
  assert.equal(repSkipped.skipped, 1);

  // 3) Pure gate check rejects zero mandatory tests
  assert.equal(evaluateInstallGate({ sandboxAvailable: true, mandatoryTotal: 0, passed: 0, failed: 0, skipped: 0, blocked: 0 }).canInstall, false);
});

test('S04 Automatic Testing approves clean synthetic tool and blocks private-secret or escape candidates', async (t) => {
  const dir = makeTempDir(t);
  const sentinel = path.join(dir, 'owner-sentinel.json');
  fs.writeFileSync(sentinel, JSON.stringify({ safe: true }), 'utf8');

  const runner = new IsolatedSandboxRunner();
  const tester = new AutomaticTestService({ sandboxRunner: runner, userDataDir: dir });

  // Clean synthetic tool passes all mandatory checks & leaves sentinel untouched
  const good = await tester.runSelfCheckDemo('safe');
  assert.equal(good.canInstall, true);
  assert.equal(good.failed, 0);
  assert.equal(good.skipped, 0);
  assert.equal(good.blocked, 0);

  // Unsafe demo attempting host file read is blocked
  const bad = await tester.runSelfCheckDemo('unsafe');
  assert.equal(bad.canInstall, false);
  assert.ok(bad.failed >= 1);

  // Candidate containing synthetic API key rejected by static privacy safety
  const fakeKey = ['AIza', 'SyFakeSandboxSecret123456789012345678901'].join('');
  const secretLeak = await tester.runSuite({
    candidateName: 'leaky-tool',
    code: `module.exports = () => "${fakeKey}";`,
    cases: [{ name: 'leak', input: null, expected: 'x' }],
    sentinelFiles: [sentinel],
  });
  assert.equal(secretLeak.canInstall, false);
  assert.equal(fs.readFileSync(sentinel, 'utf8'), JSON.stringify({ safe: true }));
});

test('S05 Lock/sign-out gating hides reports and blocks running tests', async (t) => {
  const dir = makeTempDir(t);
  let locked = true;
  const runner = new IsolatedSandboxRunner();
  const tester = new AutomaticTestService({ sandboxRunner: runner, userDataDir: dir, isLocked: () => locked });

  assert.equal(tester.getSnapshot().authorized, false);
  const blockedRun = await tester.runSelfCheckDemo('safe');
  assert.equal(blockedRun.canInstall, false);
  assert.equal(blockedRun.reasonCode, 'unauthorized');

  locked = false;
  assert.equal(tester.getSnapshot().authorized, true);
});

test('S06 Capability Registry local query and Sandbox Panel reversible fallback work cleanly', async (t) => {
  const dir = makeTempDir(t);
  const runner = new IsolatedSandboxRunner();
  const tester = new AutomaticTestService({ sandboxRunner: runner, userDataDir: dir });
  await tester.runSelfCheckDemo('safe');

  const reg = new CapabilityRegistry({
    getVersion: () => '3.7.0',
    providers: {
      sandboxTesting: () => {
        const snap = tester.getSnapshot({ limit: 1 });
        return {
          available: Boolean(snap.availability.available),
          passedSuites: snap.passedSuites,
          blockedSuites: snap.blockedSuites,
        };
      },
    },
  });
  const snap = await reg.getSnapshot({ force: true });
  const item = snap.items.find((i) => i.id === 'builtin:sandbox_testing');
  assert.ok(item);
  assert.equal(item.status, 'ready');

  const intent = matchCapabilityIntent('Sandbox status batao');
  assert.equal(intent?.type, 'sandbox_testing');
  const answer = formatCapabilityAnswer(snap, intent);
  assert.match(answer, /Sandbox व Automatic Testing/);
  assert.match(answer, /1 पास/);

  let fallbackCount = 0;
  const panelMgr = createSandboxPanel({
    autoTester: tester,
    userDataDir: dir,
    getVersion: () => '3.7.0',
    dialog: { showMessageBox: async () => { fallbackCount += 1; return { response: 0 }; } },
  });
  assert.equal(panelMgr.setUiEnabled(false).ok, true);
  assert.equal(panelMgr.open(), true);
  assert.equal(fallbackCount, 1);
  assert.equal(panelMgr.setUiEnabled(true).ok, true);
  panelMgr.close();
});
