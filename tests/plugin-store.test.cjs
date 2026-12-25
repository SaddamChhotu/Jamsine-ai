'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const Module = require('node:module');
const service = file => require('../source/electron/services/' + file);
const { PluginRegistry } = service('plugins/registry');
const { createPluginPanel } = service('plugins/panel-manager');
const { SkillsLibrary } = service('skills/library');
const { EmergencyStopController } = service('actions/emergency-stop');
const { PermissionManager } = service('permissions/permission-manager');
const { AutomaticTestService } = service('sandbox/auto-tester');
const { IsolatedSandboxRunner } = service('sandbox/isolated-runner');
const { CapabilityRegistry } = service('capabilities/registry');
const { createDesktopTextChatService } = service('desktop-text-chat');
const yes = async () => true;

test('Local tool exchange stays visible but skips cloud title and subsequent silent chat history', async () => {
  const calls = [];
  const win = { setTimeout, clearTimeout, electronAPI: { invoke: async (channel, payload) => {
    calls.push({ channel, payload });
    return { ok: true, localOnly: true, text: '2' };
  } } };
  win.window = win;
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../source/dist/chat-workspace.js'), 'utf8'), win);
  let messages = [];
  const ws = win.JasmineChatWorkspace;
  ws.registerHandlers({
    getSnapshot: () => ({ chatId: 'test', chatTitle: 'New Chat', messages }),
    updateChatMessages: (_, update) => { messages = update(messages); },
  });
  assert.ok(await ws.sendSilentText({ prompt: '/tool word-count private example' }));
  assert.equal(messages.length, 2);
  assert.ok(messages.every(m => m.localTool));
  assert.ok(await ws.sendSilentText({ prompt: 'Next question' }));
  assert.equal(calls.some(c => c.channel === 'chat:auto-title'), false);
  assert.equal(calls.filter(c => c.channel === 'chat:send-text').at(-1).payload.history.length, 0);
});

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-test-store-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const skills = new SkillsLibrary({ skillsDir: () => path.join(root, 'skills') });
  const permissions = new PermissionManager();
  const config = { userDataDir: root, skills, permissions, can: () => true, stop: new EmergencyStopController(),
    sessionNames: () => ['take_screenshot'],
    tester: new AutomaticTestService({ sandboxRunner: new IsolatedSandboxRunner() }) };
  const store = new PluginRegistry(config);
  skills.pluginNameTaken = name => store.hasName(name);
  const change = (request, confirm = yes) => store.mutate({ revision: store.snapshot().revision, ...request }, confirm, () => true);
  const add = (name = 'Word Count', key = 'words', voice = true, confirm) => change({ action: 'add', name, key, voice }, confirm);
  const toggle = (enabled, id = 'word-count') => change({ action: 'toggle', kind: 'plugin', id, enabled });
  return { root, skills, permissions, store, config, change, add, toggle };
}

test('Store: real sandbox on all catalog tools, approval consumed, persistence and no stored input', async t => {
  const { root, store, config, add, permissions } = fixture(t);
  assert.deepEqual(fs.readdirSync(root), []);
  const catalog = store.snapshot().catalog;
  assert.equal(catalog.length, 4);
  for (const spec of catalog) {
    const added = await add(spec.title, spec.key, spec.voice);
    assert.equal(added.ok, true, spec.title + ' ' + JSON.stringify(config.tester.getSnapshot().reports[0]));
    const record = new PluginRegistry(config).snapshot().plugins.at(-1);
    assert.equal(record.version, '1.0.0');
    assert.ok(record.permissions && record.example.includes(record.id));
    assert.equal(store.dispatch('chat', record.id, spec.sample).text, spec.expected);
  }
  assert.equal(permissions.getSnapshot().activeGrants.length, 0);
  assert.equal(store.voiceTools().length, 2);
  assert.equal(store.dispatch('chat', 'word-count', 'TEST_MARKER text').text, '2');
  assert.doesNotMatch(fs.readFileSync(store.file, 'utf8'), /TEST_MARKER|module\.exports/);
});

test('Store: canonical Hindi/English collisions preserve bytes, including disabled tools and Skills', async t => {
  const { add, skills, store, toggle } = fixture(t);
  assert.ok(skills.save({ name: 'मेरी कॉपी', description: 'Fixture', body: 'private instructions' }).ok);
  assert.ok((await add()).ok);
  assert.ok((await toggle(false)).ok);
  const original = fs.readFileSync(store.file);
  for (const name of ['word_count', ' WORD   COUNT ', 'Word-Count', 'मेरी कॉपी', 'take screenshot', '../escape', 'Web Search'])
    assert.equal((await add(name)).ok, false, name);
  assert.equal(skills.save({ name: 'Word Count', description: 'a', body: 'b' }).ok, false);
  assert.deepEqual(fs.readFileSync(store.file), original);
  assert.doesNotMatch(JSON.stringify(store.snapshot()), /private instructions|filePath/);
  const reuse = await add('शब्द गिनो');
  assert.equal(reuse.ok, false);
  assert.equal(reuse.reused, true);
  assert.deepEqual(fs.readFileSync(store.file), original);
  assert.equal((await add('शब्द   गिनो')).ok, false);
});

test('Store: disabled and removed tools cannot run through chat, voice or previously queued work', async t => {
  const { add, toggle, store, change, config } = fixture(t);
  assert.ok((await add()).ok);
  const revision = store.snapshot().revision;
  const voice = store.voiceTools()[0].name;
  const chat = createDesktopTextChatService({ getPluginRegistry: () => store, getGeminiKey: () => assert.fail('cloud') });
  const ask = () => chat.sendStreaming({ prompt: '/tool word-count one two' });
  assert.equal((await ask()).text, '2');
  assert.equal(store.dispatch('voice', voice, 'one').text, '1');
  assert.ok((await store.runQueued('word-count', 'one two', revision)).ok);
  let release;
  const wait = new Promise(done => { release = done; });
  const before = config.stop.enqueueJob({ steps: [{ run: () => wait }] });
  const queued = store.runQueued('word-count', 'one two', revision);
  assert.ok((await toggle(false)).ok);
  assert.equal((await ask()).ok, false);
  assert.equal(store.dispatch('voice', voice, 'one').ok, false);
  assert.equal(store.prepare('routine', 'word-count', 'one'), null);
  assert.deepEqual(store.voiceTools(), []);
  assert.equal((await change({ action: 'toggle', kind: 'plugin', id: 'word-count', enabled: 'true' })).ok, false);
  assert.equal((await change({ action: 'remove', kind: 'plugin', id: 'word-count', revision })).ok, false);
  assert.ok((await toggle(true)).ok);
  release();
  await before;
  assert.equal((await queued).ok, false);
  assert.equal(store.dispatch('voice', voice, 'one').ok, false);
  assert.ok((await change({ action: 'remove', kind: 'plugin', id: 'word-count' })).ok);
  assert.equal((await ask()).ok, false);
  assert.equal(store.snapshot().plugins.length, 0);
});

test('Store: no write on failed sandbox, unknown code, missing approval, changed context or damaged manifest', async t => {
  const { store, add, permissions } = fixture(t);
  assert.equal((await add('test', 'exec')).ok, false);
  assert.equal((await add('test', 'spaces', true)).ok, false);
  assert.equal((await add('test', 'words', true, () => false)).ok, false);
  assert.equal((await add('test', 'words', true, () => { permissions.revokeAll('locked'); return true; })).ok, false);
  store.tester = new AutomaticTestService({ sandboxRunner: new IsolatedSandboxRunner({ forceUnavailable: true }) });
  assert.equal((await add()).ok, false);
  assert.equal(fs.existsSync(store.file), false);
  fs.writeFileSync(store.file, '{broken');
  assert.equal(store.snapshot().ok, false);
  assert.equal((await add()).ok, false);
  assert.equal(fs.readFileSync(store.file, 'utf8'), '{broken');
});

test('S3: unreadable recipes preserve independent counters but block ambiguous writes and stale approvals', async t => {
  const { store, add, change, permissions } = fixture(t);
  assert.ok((await add()).ok);
  const before = store.snapshot();
  const voice = store.voiceTools()[0].name;
  const pending = store.prepare('chat', 'word-count', 'old');
  const bytes = fs.readFileSync(store.file);
  fs.writeFileSync(store.skillFile, '{bad');
  const snap = store.snapshot();
  assert.ok(snap.ok);
  assert.match(snap.registryIssue, /skill/i);
  assert.notEqual(snap.revision, before.revision);
  assert.equal(pending().ok, false);
  assert.equal(store.dispatch('chat', 'word-count', 'one two').text, '2');
  assert.equal(store.dispatch('voice', voice, 'one').text, '1');
  assert.equal(store.hasName('new-name'), true);
  assert.equal((await add('Chars', 'characters')).ok, false);
  assert.equal((await change({ action: 'remove', kind: 'plugin', id: 'word-count' })).ok, false);
  assert.equal((await change({ action: 'compose', ids: ['word-count'] })).ok, false);
  assert.deepEqual(fs.readFileSync(store.file), bytes);
  assert.equal(fs.readFileSync(store.skillFile, 'utf8'), '{bad');
  fs.writeFileSync(store.skillFile, JSON.stringify({ schemaVersion: 1, skills: [] }));
  assert.ok((await add('Chars', 'characters')).ok);
  fs.writeFileSync(store.file, '{"schemaVersion":9}');
  assert.equal(store.snapshot().ok, false);
  assert.equal((await add('Clean', 'spaces', false)).ok, false);
  assert.equal(fs.readFileSync(store.file, 'utf8'), '{"schemaVersion":9}');
  fs.writeFileSync(store.file, bytes);
  permissions.revokeAll('locked');
  store.can = () => false;
  assert.equal(store.snapshot().ok, false);
  assert.deepEqual(store.voiceTools(), []);
});

test('Store: voice registration uses opaque handles, status is desktop only and lock blocks late calls', async t => {
  const { store, add, root } = fixture(t);
  assert.ok((await add('My Private Name')).ok);
  const load = Module._load;
  let mgr;
  try {
    Module._load = (id, ...rest) => id === 'electron' ? {} : load.call(Module, id, ...rest);
    const { VoiceBetaManager } = service('voice-beta-manager');
    mgr = new VoiceBetaManager({ userDataDir: root });
  } finally { Module._load = load; }
  mgr.setPluginRegistry(store);
  const payload = mgr._agentPayload({ tools: [{ name: 'jplugin_fake', description: 'forged' }] });
  assert.equal(payload.tools.length, 1);
  assert.doesNotMatch(JSON.stringify(payload), /Private Name|jplugin_fake/);
  const registry = new CapabilityRegistry({ providers: { plugins: () => store.snapshot() } });
  assert.match((await registry.answerLocalQuery('Plugins dikhao', { device: 'desktop' })).text, /My Private Name/);
  for (const device of ['voice','mobile'])
    assert.doesNotMatch(JSON.stringify(await registry.getSnapshot({ device })), /My Private Name/);
  const delayed = store.prepare('voice', payload.tools[0].name, 'ok');
  store.can = () => false;
  assert.equal(delayed().ok, false);
  assert.equal(store.snapshot().ok, false);
  assert.deepEqual(store.voiceTools(), []);
});

test('Store: custom skill switch, corrupt state and unavailable trash fail safely', async t => {
  const { skills, change, store, root } = fixture(t);
  skills.save({ name: 'notes', description: 'Fixture', body: 'private' });
  const target = { id: 'notes', kind: 'skill' };
  assert.ok((await change({ ...target, action: 'toggle', enabled: false })).ok);
  assert.equal(skills.resolveCanonicalReadOnly('/jasmine:notes').skill.usable, false);
  fs.writeFileSync(path.join(root, 'skills', 'notes', '.state.json'), '{');
  assert.equal(store.snapshot().skills[0].usable, false);
  assert.equal((await change({ ...target, action: 'remove' })).ok, false);
  assert.match(skills.read('notes').body, /private/);
});

test('Store panel: only its main frame may invoke controls, closing cancels an in-flight approval', async t => {
  const { store } = fixture(t);
  let win, panel;
  const handlers = new Map();
  class Window {
    constructor(options) {
      assert.ok(options.webPreferences.sandbox && !options.webPreferences.nodeIntegration && options.webPreferences.contextIsolation);
      win = this;
      this.webContents = { mainFrame: {}, setWindowOpenHandler() {}, on() {}, session: { setPermissionRequestHandler() {} } };
    }
    isDestroyed() { return false; }
    once() {} removeMenu() {} show() {} destroy() {} async loadFile() {}
  }
  panel = createPluginPanel({ registry: store, can: () => true, BrowserWindow: Window,
    ipcMain: { handle: (k,v) => handlers.set(k,v), removeHandler: k => handlers.delete(k) },
    dialog: { showMessageBox: async () => { panel.hide(); return { response: 1 }; } } });
  assert.ok(panel.open());
  const event = { sender: win.webContents, senderFrame: win.webContents.mainFrame };
  const list = handlers.get('plugins:list');
  assert.equal(list({ ...event, sender: {} }).ok, false);
  assert.equal(list({ ...event, senderFrame: {} }).ok, false);
  const r = await handlers.get('plugins:change')(event, { revision: list(event).revision, action: 'add', key: 'words', name: 'Count', voice: false });
  assert.equal(r.ok, false);
  assert.equal(store.snapshot().plugins.length, 0);
  panel.close();
  assert.equal(handlers.size, 0);
});

test('Builder: Hindi, Hinglish and English select the same operation without new installs or writes', async t => {
  const { add, store, root, skills } = fixture(t);
  assert.equal(store.plan({ query: 'शब्द गिनो' }).status, 'missing');
  assert.deepEqual(fs.readdirSync(root), []);
  assert.ok((await add('मेरी गिनती')).ok);
  const before = fs.readFileSync(store.file);
  for (const query of ['शब्द गिनो', 'shabd gino', 'Word Count', 'count words', 'शब्दों की गिनती', 'मेरी गिनती']) {
    const plan = store.plan({ query });
    assert.equal(plan.status, 'reuse');
    assert.equal(plan.row.name, 'मेरी गिनती');
    assert.equal((await add(query)).ok, false);
  }
  assert.deepEqual(fs.readFileSync(store.file), before);
  assert.ok(skills.save({ name: 'अक्षर गिनो', body: 'private marker', description: 'Fixture' }).ok);
  const legacy = store.plan({ query: 'akshar gino' });
  assert.equal(legacy.row.kind, 'skill');
  assert.doesNotMatch(JSON.stringify(legacy), /private marker/);
  assert.equal((await add('Character Counter', 'characters')).reused, true);
  assert.equal(store.plan({ query: 'do not count words' }).status, 'unknown');
  assert.equal(store.plan({ query: 'run command + count words' }).status, 'unknown');
});

test('Builder: persisted ordered composition, read-only preview, no duplicate recipe and reversible removal', async t => {
  const { config, add, store, change, toggle } = fixture(t);
  await add('Word Count');
  await add('Unique Lines', 'unique', false);
  const query = 'duplicate lines hatao phir shabd gino';
  const plan = store.plan({ query });
  assert.equal(plan.status, 'compose');
  assert.deepEqual(plan.preview, ['Tea  time\nCoffee', '3']);
  assert.equal(fs.existsSync(store.skillFile), false);
  const ids = plan.steps.map(s => s.id);
  const save = { action: 'compose', ids, name: 'Report Count' };
  assert.equal((await change(save, () => false)).ok, false);
  assert.equal(fs.existsSync(store.skillFile), false);
  assert.ok((await change(save)).ok);
  const bytes = fs.readFileSync(store.skillFile);
  const reopened = new PluginRegistry(config);
  for (const q of [query, 'डुप्लीकेट लाइनें हटाओ फिर शब्द गिनो', 'unique lines → count words', 'Report Count']) {
    const reuse = reopened.plan({ query: q });
    assert.equal(reuse.status, 'reuse');
    assert.equal(reuse.row.id, 'report-count');
  }
  assert.equal((await change({ ...save, name: 'रिपोर्ट गिनो' })).ok, false);
  assert.deepEqual(fs.readFileSync(store.skillFile), bytes);
  assert.equal(store.snapshot().plugins.length, 2);
  assert.equal(store.snapshot().recipes.length, 1);
  const run = () => store.dispatch('chat', 'report-count', 'one two\nthree\none two');
  assert.equal(run().text, '3');
  assert.equal(store.dispatch('voice', 'report-count', 'input').ok, false);
  const delayed = store.prepare('routine', 'report-count', 'secret input');
  assert.ok((await toggle(false)).ok);
  assert.equal(run().ok, false);
  assert.equal(store.plan({ query }).status, 'blocked');
  assert.ok((await toggle(true)).ok);
  assert.equal(delayed().ok, false);
  assert.equal(run().text, '3');
  assert.equal((await change({ kind: 'plugin', action: 'remove', id: 'word-count' })).ok, false);
  const target = { kind: 'recipe', id: 'report-count' };
  assert.ok((await change({ ...target, action: 'toggle', enabled: false })).ok);
  assert.equal(run().ok, false);
  assert.ok((await change({ ...target, action: 'remove' })).ok);
  assert.equal(store.snapshot().recipes.length, 0);
  assert.equal(store.snapshot().plugins.length, 2);
  assert.equal(run().ok, false);
});

test('Builder: invalid order, stale context, damaged file and failed sandbox cannot authorize a save', async t => {
  const { store, add, change, permissions } = fixture(t);
  await add('Word Count');
  await add('Clean Spacing', 'spaces', false);
  await add('Unique Lines', 'unique', false);
  for (const ids of [['word-count','clean-spacing'], ['unique-lines','unique-lines'], ['not-found','word-count']])
    assert.equal((await change({ action: 'compose', ids, name: 'invalid' })).ok, false);
  const request = { action: 'compose', ids: ['unique-lines', 'clean-spacing', 'word-count'], name: 'Summary' };
  assert.equal(store.plan(request).expected, '3');
  assert.equal((await change(request, () => { permissions.revokeAll('profile switch'); return true; })).ok, false);
  assert.equal(fs.existsSync(store.skillFile), false);
  store.tester = new AutomaticTestService({ sandboxRunner: new IsolatedSandboxRunner({ forceUnavailable: true }) });
  assert.equal((await change(request)).ok, false);
  fs.writeFileSync(store.skillFile, '{"schemaVersion":9}');
  assert.equal(store.snapshot().ok, false);
  assert.equal((await change(request)).ok, false);
  assert.equal(fs.readFileSync(store.skillFile, 'utf8'), '{"schemaVersion":9}');
});

test('Builder: local chat selects without executing, explicit /tool uses the saved sequence, no Gemini fallback', async t => {
  const { store, add, change } = fixture(t);
  await add('Clean Spacing', 'spaces', false);
  await add('Character Count', 'characters');
  const chat = createDesktopTextChatService({ getPluginRegistry: () => store, getGeminiKey: () => assert.fail('cloud') });
  const send = prompt => chat.sendStreaming({ prompt });
  const preview = await send('/find-tool extra spaces hatao phir akshar gino');
  assert.match(preview.text, /Clean Spacing → Character Count/);
  assert.equal(preview.localOnly, true);
  assert.equal(store.snapshot().recipes.length, 0);
  assert.ok((await change({ action: 'compose', ids: ['clean-spacing','character-count'], name: 'Clean Count' })).ok);
  assert.match((await send('/find-tool स्पेस साफ करो फिर अक्षर गिनो')).text, /\/tool clean-count/);
  assert.equal((await send('/tool clean-count One    two')).text, '7');
  assert.equal((await send('/find-tool unknown')).localOnly, true);
});


function versionRequest(store,id='word-count') {
  const snap=store.snapshot();
  const {action,digest}=snap.plugins.find(p=>p.id===id).offer;
  return { kind:'plugin',id,action,digest,revision:snap.revision };
}

test('Updates: sandbox, owner, scope, Stop and version guards leave the original callable', async t=>{
  const {store,add,config,change}=fixture(t);
  assert.ok((await add()).ok);
  const req=versionRequest(store);
  const baseline=fs.readFileSync(store.file);
  assert.equal((await change({...req,digest:'x'})).ok,false);
  assert.equal((await change({...req,scope:'read'})).ok,false);
  let prompts=0;
  const stub=t.mock.method(config.tester,'runSuite',async()=>({canInstall:false}));
  assert.equal((await change(req,async()=>{prompts++;return true})).ok,false);
  assert.equal(prompts,0);
  stub.mock.restore();
  assert.equal((await change(req,async()=>false)).ok,false);
  assert.equal((await change(req,async()=>{await config.stop.trigger();return true})).ok,false);
  assert.deepEqual(fs.readFileSync(store.file),baseline);
  assert.equal(store.dispatch('chat',req.id,'one\u200btwo').text,'1');
});

test('Updates: all built-ins reviewed, persisted and reversible without changing pinned skills', async t=>{
  const {store,add,config,change}=fixture(t);
  for(const item of store.snapshot().catalog) assert.ok((await add(item.title,item.key,item.voice)).ok);
  assert.ok((await change({action:'compose',name:'Daily count',ids:['clean-spacing','word-count']})).ok);
  const stale=store.prepare('chat','word-count','a b');
  const voice=store.voiceTools()[0].name;
  for (const row of store.snapshot().plugins) {
    const req=versionRequest(store,row.id);
    const result=await change(req,async (label,detail)=>{
      assert.match(detail,/Sandbox 6\/6/);
      assert.match(detail,/Permissions unchanged/);
      assert.ok(detail.includes(req.digest));
      return true;
    });
    assert.equal(result.version,'1.1.0',row.id+' '+result.error);
    assert.equal((await change(req)).ok,false);
  }
  assert.equal(stale().ok,false);
  assert.equal(store.dispatch('voice',voice,'private').ok,false);
  const restarted=new PluginRegistry(config);
  assert.equal(restarted.dispatch('chat','word-count','one\u200btwo').text,'2');
  assert.equal(restarted.dispatch('chat','daily-count','one\u200btwo').text,'1');
  assert.equal(restarted.dispatch('chat','unique-lines','a\ra\rb').text,'a\nb');
  const rollback=versionRequest(store);
  assert.equal(rollback.action,'rollback');
  assert.equal((await change(rollback)).version,'1.0.0');
  assert.equal(restarted.dispatch('chat','word-count','one\u200btwo').text,'1');
});

test('Updates: post-write verification failure restores a working tool and a bad selector falls back', async t=>{
  const {store,add,change}=fixture(t);
  await add();
  const req=versionRequest(store);
  const snapshot=store.snapshot.bind(store);
  let glitch=true;
  t.mock.method(store,'snapshot',()=>{
    const snap=snapshot();
    if(glitch && snap.plugins?.[0]?.version==='1.1.0'){glitch=false;return {ok:false}}
    return snap;
  });
  assert.match((await change(req)).error,/restored/);
  assert.equal(store.snapshot().plugins[0].version,'1.0.0');
  assert.equal(store.dispatch('chat',req.id,'one two').text,'2');
  assert.equal((await change(req)).ok,true);
  const doc=JSON.parse(fs.readFileSync(store.file));
  doc.plugins[0].release.digest='bad';
  fs.writeFileSync(store.file,JSON.stringify(doc));
  assert.equal(store.snapshot().plugins[0].offer.fallback,true);
  assert.equal(store.dispatch('chat',req.id,'one\u200btwo').text,'1');
});

test('Updates: one bad text manifest stays isolated across a healthy tool update', async t=>{
  const {store,add,change}=fixture(t);
  assert.ok((await add()).ok);
  assert.ok((await add('My characters','characters')).ok);
  const doc=JSON.parse(fs.readFileSync(store.file));
  doc.plugins[1].version='unsupported';
  fs.writeFileSync(store.file,JSON.stringify(doc));
  const snap=store.snapshot();
  assert.equal(snap.isolatedText,1);
  assert.equal(snap.plugins.length,1);
  assert.equal(store.voiceTools().length,1);
  assert.equal(store.dispatch('chat',doc.plugins[1].id,'x').ok,false);
  assert.equal((await change(versionRequest(store))).version,'1.1.0');
  assert.equal(store.dispatch('voice',store.voiceTools()[0].name,'hello world').text,'2');
  assert.deepEqual(JSON.parse(fs.readFileSync(store.file)).plugins[1],doc.plugins[1]);
});
