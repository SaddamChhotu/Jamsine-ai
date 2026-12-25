'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');
const { createDesktopTextChatService, buildGeminiContents } = require('../source/electron/services/desktop-text-chat');
const { createChatStore } = require('../source/electron/services/chat-store');
const { createWorldFeed } = require('../source/electron/services/world-feed');
const orig = Module._load;
let MobileBridge, VoiceBetaManager;
try {
  Module._load = function (name, ...rest) {
    return name === 'electron' ? {} : orig.call(this, name, ...rest);
  };
  ({ MobileBridge } = require('../source/electron/services/mobile-bridge'));
  ({ VoiceBetaManager } = require('../source/electron/services/voice-beta-manager'));
} finally { Module._load = orig; }

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'JasmineIntegration-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function desktop(invoke, title = 'My own title') {
  const handlers = {};
  const ctx = { setTimeout: () => 1, clearTimeout() {}, electronAPI: {
    invoke, on: (name, cb) => { handlers[name] = cb; return () => delete handlers[name]; },
  } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../source/dist/chat-workspace.js'), 'utf8'), ctx);
  const ws = ctx.JasmineChatWorkspace;
  const chat = { id: 'fixture', messages: [], title };
  ws.registerHandlers({
    getSnapshot: () => ({ chatId: chat.id, chatTitle: chat.title, messages: chat.messages, locked: false }),
    updateChatMessages: (_, fn) => { chat.messages = fn(chat.messages); },
    applyAutoTitle: (_, name) => { chat.title = name; },
  });
  return { ws, chat, handlers };
}
function bridge(store) {
  return Object.assign(Object.create(MobileBridge.prototype), {
    getChatStore: () => store, _pendingChatWrite: Promise.resolve(), _scheduleChatSyncPush() {},
  });
}
function service(stream) {
  return createDesktopTextChatService({
    getGeminiKey: () => 'fixture', createClient: () => ({ models: { generateContentStream: stream } }),
  });
}
test('I01: regenerate, edit, stale autosave and reload preserve only current desktop turn plus concurrent turns', async t => {
  const file = path.join(temp(t), 'fixture.json');
  const open = () => createChatStore({ getFilePath: () => file });
  const store = open();
  const b = bridge(store);
  let n = 0;
  const { ws, chat } = desktop(async ch => ch === 'chat:send-text' ? { ok: true, text: 'reply' + (++n) } : {});
  const save = () => b.saveDesktopChats([structuredClone(chat)]);
  const read = async () => (await open().load())[0].messages;
  await ws.sendSilentText({ prompt: 'original' });
  await save();
  const old = structuredClone(chat);
  assert.equal((await read()).length, 2);
  await ws.regenerateMessage(chat.messages[1].id);
  await save();
  assert.deepEqual((await read()).map(m => m.text), ['original', 'reply2']);
  const revised = structuredClone(chat);
  const question = chat.messages[0];
  ws.beginEditMessage(question.id, question.text);
  ws.updateEditDraft('revised');
  await ws.submitEditMessage(question.id);
  await save();
  assert.equal(chat.messages.length, 2);
  assert.deepEqual((await read()).map(m => m.text), ['revised', 'reply3']);
  const latest = (await store.load())[0];
  latest.messages.push({ id: 'm-late-u', source: 'mobile-bridge', text: 'mobile' },
    { id: 'voice', steps: [{ type: 'response', content: 'voice' }] });
  await store.save([latest]);
  for (const row of [old, revised, chat]) await b.saveDesktopChats([structuredClone(row)]);
  const rows = await read();
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(m => m.id).sort(), [...chat.messages.map(m => m.id), 'voice', 'm-late-u'].sort());
});
test('I02: manual titles survive a first send, delayed title callback and queued rename', async () => {
  let resolve, calls = 0;
  const { chat, ws } = desktop(async ch => {
    if (ch === 'chat:auto-title') { calls++; return new Promise(r => { resolve = r; }); }
    return { ok: true, text: 'answer' };
  });
  await ws.sendSilentText({ prompt: 'first' });
  assert.equal(calls, 0);
  chat.messages = [];
  chat.title = 'New Chat';
  await ws.sendSilentText({ prompt: 'second' });
  assert.equal(calls, 1);
  chat.title = 'Named while waiting';
  resolve({ ok: true, title: 'Late title' });
  await new Promise(r => setImmediate(r));
  assert.equal(chat.title, 'Named while waiting');
  let rows = [{ id: 'c', title: 'New Chat' }];
  const b = bridge({ load: async () => rows, save: async next => { rows = next; return true; } });
  const manual = b.renameDesktopChat('c', 'Chosen');
  const automatic = b.renameDesktopChat('c', 'Generated', { autoTitle: true });
  await manual;
  assert.equal((await automatic).ok, false);
  assert.equal(rows[0].title, 'Chosen');
});
test('I03: network failure after output preserves partial text and shows an incomplete notice', async () => {
  const svc = service(async function* () { yield { text: 'partial' }; throw new Error('disconnected'); });
  const { ws, chat } = desktop(async (ch, body) => ch === 'chat:send-text' ? svc.sendStreaming(body) : {});
  assert.equal(await ws.sendSilentText({ prompt: 'test' }), false);
  const last = chat.messages.at(-1);
  assert.equal(last.incomplete, true);
  assert.equal(last.text, 'partial');
  assert.ok(last.notices[0].includes('Regenerate'));
  assert.equal(ws.getState().streaming, false);
});
test('I04: search failure followed by plain fallback stays disclosed in message and export', async () => {
  const attempts = [];
  const svc = service(async function* ({ config }) {
    attempts.push(Boolean(config.tools));
    if (config.tools) throw Error('search unavailable');
    yield { text: 'offline response' };
  });
  const { ws, chat } = desktop(async (ch, body) => ch === 'chat:send-text' ? svc.sendStreaming(body) : {});
  ws.toggleWebSearch(true);
  await ws.sendSilentText({ prompt: 'test' });
  assert.deepEqual(attempts, [true, false]);
  assert.equal(chat.messages.at(-1).webSearch, false);
  assert.equal(ws.getState().webSearch, true);
  assert.match(ws.formatChatMarkdown(chat.messages), /बिना खोज/);
});
test('I05: errors and interrupted responses are absent from model history', () => {
  const history = [{ isError: true, text: 'error' }, { incomplete: true, text: 'partial' }];
  assert.deepEqual(buildGeminiContents(history, 'retry'), [{ role: 'user', parts: [{ text: 'retry' }] }]);
});
test('I06: 5 MiB path-only code includes bounded text and reports the excerpt', t => {
  const file = path.join(temp(t), 'script.py');
  fs.writeFileSync(file, 'sample'.repeat(900000));
  const attachment = { name: 'script.py', path: file, size: fs.statSync(file).size };
  const notices = [];
  const part = buildGeminiContents([], 'question', [attachment], notices)[0].parts[0];
  assert.equal(part.text.split('\n')[1], 'sample'.repeat(4000));
  assert.match(notices[0], /24,000/);
  const { ws } = desktop(async () => ({}));
  assert.match(ws.attachmentHint([attachment]), /24,000/);
  assert.equal(ws.attachmentHint([{ name: 'note.docx', size: 12000 }]), '');
  assert.match(ws.attachmentHint([{ name: 'archive.bin' }]), /केवल नाम/);
});
test('I07: a supported large image reaches the model, rejected files never leave a live request', async () => {
  const file = { name: 'sample.jpg', mimeType: 'image/jpeg', data: 'A'.repeat(15 * 1024 * 1024) };
  assert.equal(buildGeminiContents([], 'image', [file])[0].parts[0].inlineData.data.length, file.data.length);
  let calls = 0;
  const svc = service(async () => { calls++; });
  file.data = 'A'.repeat(21 * 1024 * 1024);
  for (const prompt of ['', 'question']) {
    const res = await svc.sendStreaming({ requestId: 'big', prompt, attachments: [file] });
    assert.equal(res.ok, false);
    assert.match(res.error, /15 MB/);
    assert.equal(svc.abort('big'), false);
  }
  assert.equal(calls, 0);
});
test('I08: rejected settings leave controls unchanged and voice config refreshes them', async () => {
  const { ws, handlers } = desktop(async () => ({ ok: false }));
  const before = ws.getState();
  assert.equal(await ws.selectModel('gemini-4-carbon'), false);
  assert.equal(await ws.selectThinking('high'), false);
  assert.equal(ws.getState().thinking, before.thinking);
  assert.equal(ws.getState().selectedModel, before.selectedModel);
  assert.ok(ws.getState().errorNote);
  handlers['voice-beta:config']({ ok: true, models: { gemini: 'gemini-4-carbon' }, thinking: 'high' });
  assert.equal(ws.getState().selectedModel, 'gemini-4-carbon');
  assert.equal(ws.getState().thinking, 'high');
});
test('I08: real voice manager persists model and thinking without changing other preferences', t => {
  const dir = temp(t);
  const voice = new VoiceBetaManager({ userDataDir: dir });
  const svc = createDesktopTextChatService({ userDataDir: dir, getVoiceBetaManager: () => voice });
  assert.equal(voice.saveConfig({ captions: false, stayQuiet: true }).ok, true);
  assert.equal(svc.setModel('gemini-4-carbon').ok, true);
  assert.equal(svc.setThinking('high').ok, true);
  const cfg = voice.getConfig();
  assert.equal(cfg.models.gemini, 'gemini-4-carbon');
  assert.equal(cfg.thinking, 'high');
  assert.equal(cfg.captions, false);
  assert.equal(cfg.stayQuiet, true);
  assert.equal(svc.setModel('invalid').ok, false);
});
test('I09: Windows verifier title cannot start another command', () => {
  const cmd = fs.readFileSync(path.join(__dirname, '../Verify-All-Tests.cmd'), 'utf8');
  assert.doesNotMatch(cmd, /^title .*?(?<!\^)&/im);
});
test('WorldFeed: 429 respects Retry-After even when a refresh is forced', async () => {
  let time = 2000000000000, calls = 0;
  const feed = createWorldFeed({
    now: () => time, timings: { forceMinGapMs: 1, backoffMs: 1000 },
    fetchImpl: async () => { calls++; return new Response('', { status: 429, headers: { 'Retry-After': '120' } }); },
  });
  await feed.get();
  await feed._whenIdle();
  assert.equal(feed._state().lastError, 'rate-limited');
  time += 119000;
  await feed.get({ force: true });
  assert.equal(calls, 1);
  time += 1000;
  await feed.get();
  await feed._whenIdle();
  assert.equal(calls, 2);
});
