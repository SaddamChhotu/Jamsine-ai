'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const costs = require('../source/electron/services/api-cost');
const { createDesktopTextChatService } = require('../source/electron/services/desktop-text-chat');
const { routeChat, generateContentWithFallback } = require('../source/electron/services/gemini-models');
const web = require('../source/electron/services/web-search');
function setup(t, cap = 15) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-cost-'));
  const manager = costs.init(root);
  assert.ok(manager);
  manager.save({ ...manager.snapshot(), cap });
  t.after(() => manager.close());
  return { manager, root };
}

test('Cost: atomic cap across connections, persistence, midnight, edits preserve earlier estimates', t => {
  const { manager, root } = setup(t);
  const other = new costs.CostManager(root);
  t.after(() => other.close());
  const before = other.snapshot();
  manager.reserve('standard');
  assert.throws(() => other.reserve('standard'), /paused/);
  other.reserve('lite');
  assert.throws(() => manager.reserve('lite'), /paused/);
  assert.equal(manager.snapshot().remaining, 0);
  manager.save({ ...before, lite: 1, cap: 16 });
  assert.throws(() => other.save(before), /changed/);
  other.reserve('lite');
  assert.equal(manager.snapshot().spent, 16);
  for (const bad of [{ cap: -1 }, { cap: 1.2 }, { standard: 0 }, { smart: 2 }, { voice: Infinity }]) {
    assert.throws(() => manager.save({ ...manager.snapshot(), ...bad }));
  }
  manager.db.exec("UPDATE totals SET day='2001-01-01'");
  assert.equal(other.snapshot().calls, 0);
  assert.equal(other.snapshot().remaining, 16);
  const reopened = new costs.CostManager(root);
  assert.equal(reopened.snapshot().lite, 1);
  reopened.close();
});

test('Router: explicit opt-in only, low-thinking short first chat, matching provider and cheaper estimate', () => {
  const p = { smart: 1, standard: 15, lite: 2 };
  const args = { prompt: 'summarize this', thinking: 'low' };
  const first = (opts, policy = p) => routeChat('gemini-4-hydrogen', { ...args, ...opts }, policy)[0];
  assert.equal(first({}), 'gemini-3.5-flash-lite');
  for (const patch of [{ history: [{}] }, { attachments: true }, { webSearch: true }, { thinking: 'high' }, { prompt: 'x'.repeat(241) }])
    assert.equal(first(patch), 'gemini-4-hydrogen');
  for (const patch of [{ smart: 0 }, { lite: 15 }]) assert.equal(first({}, { ...p, ...patch }), 'gemini-4-hydrogen');
});

test('Cost: real silent chat dispatch, local requests before keys, no paid fallback or title over cap', async t => {
  const { manager, root } = setup(t, 5);
  manager.save({ ...manager.snapshot(), smart: 1 });
  const sent = [];
  let keys = 0;
  const chat = createDesktopTextChatService({
    getGeminiKey: () => { keys++; return 'fixture'; }, getGeminiBackupKey: () => 'backup',
    createClient: () => ({ models: { generateContent: async req => { sent.push(req.model); return { text: 'ok' }; } } }),
  });
  const send = prompt => chat.sendStreaming({ prompt, thinking: 'low' });
  assert.equal((await send('12 + 5')).text, '17');
  assert.ok((await send('समय बताओ')).localOnly);
  assert.ok((await send('/cost')).localOnly);
  assert.equal(keys, 0);
  assert.ok((await send('private synthetic question')).ok);
  assert.match((await send('another question')).error, /paused/);
  assert.equal((await chat.generateAutoTitle({ prompt: 'another question' })).fallback, true);
  assert.deepEqual(sent, ['gemini-3.5-flash-lite']);
  assert.equal((await send('3 * 2')).text, '6');
  assert.match((await send('/cost')).text, /₹0.00/);
  assert.equal(fs.readFileSync(costs.filename(root)).includes('private synthetic question'), false);
});

test('Cost: paid retries, search and renderer cannot bypass a cap or switch provider', async t => {
  const { manager } = setup(t, 10);
  let calls = 0;
  const ai = { models: { generateContent: async () => { calls++; throw Object.assign(Error('Denied'), { status: 401 }); } } };
  await assert.rejects(generateContentWithFallback(ai), /Denied/);
  await assert.rejects(generateContentWithFallback(ai), /paused/);
  assert.equal(calls, 1);
  const response = await web.searchWithOwnKeys({ keys: { gemini: 'primary', geminiBackup: 'backup', anthropic: 'other' },
    query: 'test', fetchImpl: async () => { calls++; } });
  assert.equal(response.code, 'api_budget');
  assert.equal(calls, 1);
  for (const url of ['https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    'wss://generativelanguage.googleapis.com/ws', 'https://us-central1-aiplatform.googleapis.com/v1/test'])
    assert.throws(() => costs.rendererRequest({ url, method: 'POST' }), /paused/);
  costs.rendererRequest({ url: 'https://generativelanguage.googleapis.com/v1beta/models', method: 'GET' });
  assert.equal(manager.snapshot().calls, 1);
});

test('Cost: missing policy or corrupt ledger fails closed without restoring unlimited defaults', t => {
  const { manager, root } = setup(t);
  manager.db.exec('DELETE FROM policy');
  assert.throws(() => manager.reserve('lite'), /paused/);
  assert.throws(() => new costs.CostManager(root));
  const file = path.join(root, 'corrupt');
  fs.mkdirSync(file);
  fs.writeFileSync(costs.filename(file), 'broken');
  assert.throws(() => new costs.CostManager(file));
  assert.equal(fs.readFileSync(costs.filename(file), 'utf8'), 'broken');
});

test('Cost: panel ties changes to an unlocked sender, live window, confirmation and revision', async t => {
  const { manager } = setup(t);
  const { createPluginPanel } = require('../source/electron/services/plugins/panel-manager');
  const handlers = new Map();
  let win, allowed = true, decide = () => 0;
  class Window {
    constructor() {
      win = this;
      this.webContents = { mainFrame: {}, on() {}, setWindowOpenHandler() {}, session: { setPermissionRequestHandler() {} } };
    }
    removeMenu() {} once() {} destroy() {} show() {} isDestroyed() { return false; } async loadFile() {}
  }
  const panel = createPluginPanel({ BrowserWindow: Window, costManager: manager, can: () => allowed,
    ipcMain: { handle: (k, f) => handlers.set(k, f), removeHandler: k => handlers.delete(k) },
    dialog: { showMessageBox: async () => ({ response: decide() }) } });
  panel.open();
  const event = { sender: win.webContents, senderFrame: win.webContents.mainFrame };
  const handler = handlers.get('plugins:cost');
  const settings = { ...manager.snapshot(), cap: null };
  assert.equal((await handler({ ...event, senderFrame: {} })).ok, false);
  assert.equal((await handler(event, settings)).ok, false);
  decide = () => { allowed = false; return 1; };
  assert.equal((await handler(event, settings)).ok, false);
  assert.equal(manager.snapshot().cap, 15);
  allowed = true;
  decide = () => { manager.save({ ...manager.snapshot(), cap: 0 }); return 1; };
  assert.equal((await handler(event, settings)).ok, false);
  assert.equal(manager.snapshot().cap, 0);
  panel.close();
});

test('Cost: mobile deterministic reply and paused live and classic speech use no provider', async t => {
  setup(t, 0);
  const Module = require('node:module');
  const load = Module._load;
  let bridge;
  try {
    Module._load = function (id, ...args) { return id === 'electron' ? {} : load.call(this, id, ...args); };
    bridge = require('../source/electron/services/mobile-bridge').MobileBridge.prototype;
  } finally { Module._load = load; }
  let calls = 0;
  const ai = { live: { connect: () => { calls++; } }, models: { generateContent: () => { calls++; } } };
  assert.equal((await bridge._runGeminiChat({ text: '120 / 2' })).text, '60');
  assert.equal(await bridge._synthesizeLiveSpeech(ai, 'synthetic'), null);
  await assert.rejects(bridge._synthesizeClassicTts(ai, 'synthetic'), /paused/);
  assert.equal(calls, 0);
});
