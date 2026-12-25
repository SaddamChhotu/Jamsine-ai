'use strict';
// Isolated Electron main process. No renderer, agent, provider or desktop input.
const {app, globalShortcut} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const service = file => require(path.join(process.env.TEST_ROOT, 'source/electron/services', file));
const {ComputerManager, EMERGENCY_SHORTCUT} = service('computer-manager');
const {ComputerOverlay} = service('computer-overlay');
const m = new ComputerManager();
const hud = new ComputerOverlay({runtime:{}, spawnProcess:()=>assert.fail('unexpected spawn')});
hud._push = hud._ensureProcess = hud._scheduleHide = () => {};
m._overlay = hud;
m.child = {};
const sent = [];
m._send = msg => sent.push(msg);
function flag(name) { fs.writeFileSync(name, 'ok'); }
function receive(event, fields={}) {
  m._onLine(m.child, JSON.stringify({event, id:'sample', ...fields}));
}
function exit(code) {
  m._unregisterShortcut();
  app.exit(code);
}
function finish() {
  assert.equal(m.current.status, 'stopping');
  assert.equal(hud.state.phase, 'stopping');
  receive('task_started');
  receive('step', {step:5});
  assert.equal(m.current.status, 'stopping');
  assert.equal(hud.state.phase, 'stopping');
  assert.equal(hud.state.step, 0);
  receive('task_done', {status:'done'});
  assert.equal(m.getResult('sample').status, 'stopped');
  assert.equal(hud.state.status, 'stopped');
  assert.equal(hud.state.phase, 'done');
  assert.equal(m._shortcutOn, false);
}
function begin() {
  m.current = {id:'sample', dispatchedAt:1, status:'starting', step:0};
  m._broadcast({event:'task_queued', id:'sample', task:'Sample'});
  receive('task_started');
  assert.equal(hud.state.phase, 'running');
}
process.on('uncaughtException', () => exit(2));
app.whenReady().then(() => {
  begin();
  if (process.env.TEST_MODE === 'dry') {
    m.stop();
    finish();
    flag('dry-pass');
    return exit(0);
  }
  flag('ready');
  const until = Date.now()+300000;
  let stage = 'esc';
  setInterval(() => {
    if (fs.existsSync('quit') || Date.now() > until) return exit(3);
    if (stage === 'esc' && fs.existsSync('escape')) {
      receive('stopping');
      finish();
      begin();
      m._registerShortcut();
      assert.ok(m._shortcutOn && globalShortcut.isRegistered(EMERGENCY_SHORTCUT));
      stage = 'hotkey';
      flag('armed');
    } else if (stage === 'hotkey' && sent.length) {
      assert.deepEqual(sent, [{cmd:'stop', id:'sample'}]);
      finish();
      assert.ok(!globalShortcut.isRegistered(EMERGENCY_SHORTCUT));
      flag('passed');
      exit(0);
    }
  }, 30);
}).catch(() => exit(2));
