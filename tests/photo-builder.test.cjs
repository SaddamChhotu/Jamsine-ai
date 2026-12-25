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
const { execFileSync } = require('node:child_process');
const { photoPackage } = service('studio/workshop');
const root = path.resolve(__dirname,'../resources');
const command = 'jplugin_photo_builder';
const preset = 'photo-copies-16-q75';
const yes = async () => true;

function fixture(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'jasmine-photo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const src = path.join(dir,'a'), dst = path.join(dir,'b');
  fs.mkdirSync(src); fs.mkdirSync(dst);
  const config = { userDataDir: dir, photoRoot: root, skills: new SkillsLibrary({ skillsDir: () => path.join(dir,'skills') }),
    can: () => true, stop: new EmergencyStopController(), permissions: new PermissionManager(),
    tester: new AutomaticTestService({ sandboxRunner: new IsolatedSandboxRunner() }), ...options };
  const registry = new PluginRegistry(config);
  const photos = registry.photos;
  const send = (req, ui = {}) => photos.request({ revision: registry.snapshot().revision, ...req }, {
    active: () => true, confirm: yes, ...ui,
  });
  const demo = () => send({ action: 'demo', kib: 16, floor: 75 });
  const install = (d, confirm = yes) => send({ action: 'install', token: d.token, digest: d.digest }, { confirm });
  const run = (files, confirm = yes, target = dst) => send({ action: 'run', id: preset }, {
    pick: async folder => folder ? [target] : files, confirm,
  });
  return { dir, src, dst, config, registry, photos, send, demo, install, run };
}

test('Photo template is bounded and its digest covers parameters, tests, dependency and scopes', () => {
  for (const [size,q] of [[0,75],[4097,75],['20',75],[20,59],[20,72],[20,100],[20,'75;']])
    assert.throws(() => photoPackage(size,q,'a'));
  const p = photoPackage(16,75,'a');
  assert.equal(p.cases[0].expected.maxBytes,16384);
  assert.deepEqual(p.cases[0].expected.qualities,[95,90,85,80,75]);
  assert.notEqual(p.digest, photoPackage(16,75,'b').digest);
  assert.notEqual(p.digest, photoPackage(16,80,'a').digest);
  assert.doesNotMatch(p.code,/require|process|eval/);
});

test('Photo demo is isolated and approval cannot be forged, cancelled, changed or replayed', async t => {
  const f = fixture(t);
  assert.equal((await f.install({})).ok, false);
  const draft = await f.demo();
  assert.ok(draft.ok,draft.error);
  assert.equal(draft.quality,95);
  assert.equal(draft.before,224982);
  assert.equal(draft.after,Buffer.from(draft.preview,'base64').length);
  assert.ok(draft.after<=16384);
  assert.equal(fs.existsSync(f.photos.file),false);
  assert.equal((await f.install({...draft,digest:'changed'})).ok,false);
  assert.equal((await f.install(draft)).ok,false);
  const discarded = await f.demo();
  await f.send({action:'discard',token:discarded.token});
  assert.equal((await f.install(discarded)).ok,false);
  const next = await f.demo();
  assert.equal((await f.install(next, async (_,detail) => {
    assert.ok(detail.includes(next.digest)); return false;
  })).ok,false);
  assert.equal((await f.install(next)).ok,false);
  assert.equal(fs.existsSync(f.photos.file),false);
});

test('Photo approval is bound to project, session, Stop and available sandbox', async t => {
  let project = 'first';
  const f = fixture(t, { permissions: new PermissionManager({getProjectId:()=>project}) });
  const d = await f.demo();
  assert.ok(d.ok);
  assert.equal((await f.install(d, async () => { project='second'; return true; })).ok,false);
  const second = await f.demo();
  f.config.permissions.revokeAll('session');
  assert.equal((await f.install(second)).ok,false);
  const third = await f.demo();
  await f.config.stop.trigger();
  assert.equal((await f.install(third)).ok,false);
  assert.equal(fs.existsSync(f.photos.file),false);
  const blocked = fixture(t,{tester:new AutomaticTestService({sandboxRunner:new IsolatedSandboxRunner({forceUnavailable:true})})});
  const res = await blocked.demo();
  assert.ok(!res.ok && res.code && !res.token);
  assert.equal(fs.existsSync(blocked.photos.file),false);
});

test('Photo tool is rediscovered at next Voice registration, reused and live-revoked without sending files', async t => {
  const f = fixture(t);
  assert.equal(f.photos.route(command, '200 image path'), null);
  assert.deepEqual(f.photos.route(command, '16'), {kib:16});
  const d = await f.demo();
  assert.ok((await f.install(d)).ok);
  assert.equal((await f.demo()).existing, preset);
  assert.equal(f.registry.plan({query:'Photo Copies 16 Q75'}).status,'reuse');
  const restored = new PluginRegistry(f.config);
  assert.equal(restored.snapshot().photos[0].digest, d.digest);
  const load = Module._load;
  let mgr;
  try {
    Module._load = (id,...args) => id === 'electron' ? {} : load.call(Module,id,...args);
    const { VoiceBetaManager } = service('voice-beta-manager');
    mgr = new VoiceBetaManager({userDataDir:f.dir});
  } finally { Module._load = load; }
  mgr.setPluginRegistry(restored);
  const voice = () => mgr._agentPayload({tools:[{name:'jplugin_photo_fake',description:'forged'}]}).tools;
  const active = voice().find(x=>x.name!==command);
  assert.ok(active && active.description.includes('16 KiB'));
  assert.ok(!JSON.stringify(voice()).includes(f.dir));
  assert.deepEqual(restored.photos.route(active.name),{id:preset});
  assert.equal(restored.dispatch('voice',active.name,'photo.png').ok,false);
  assert.ok((await f.send({action:'toggle',id:preset,enabled:false})).ok);
  assert.equal(restored.photos.route(active.name),null);
  assert.deepEqual(voice().map(v=>v.name),[command]);
  assert.ok((await f.send({action:'toggle',id:preset,enabled:true})).ok);
  assert.equal(restored.photos.route(active.name),null);
  assert.ok((await f.send({action:'remove',id:preset})).ok);
  assert.equal(restored.snapshot().photos.length,0);
});

test('Photo batch preserves originals, handles duplicate names, bad input and impossible size, gives exact totals', async t => {
  const f = fixture(t);
  const d = await f.demo();
  assert.ok((await f.install(d)).ok);
  const jpg = Buffer.from(d.preview,'base64');
  const copy = path.join(f.dir,'a2'); fs.mkdirSync(copy);
  const first = path.join(f.src,'x.jpg'), second = path.join(copy,'x.jpg'), corrupt = path.join(f.src,'bad.png');
  fs.writeFileSync(first,jpg); fs.writeFileSync(second,jpg); fs.writeFileSync(corrupt,'invalid');
  const large = path.join(f.src,'noise.png');
  const png = path.join(f.src,'alpha.png');
  execFileSync(path.join(root,'voice-runtime/venv/Scripts/python.exe'), ['-I','-B','-c',
    'import random,sys;from PIL import Image;Image.frombytes("RGB",(512,512),random.Random(1).randbytes(512*512*3)).save(sys.argv[1]);Image.new("RGBA",(31,17),(0,0,0,0)).save(sys.argv[2])',
    large,png],{windowsHide:true});
  const inputs = [first,second,corrupt,large,png];
  const originals = inputs.map(p=>fs.readFileSync(p));
  assert.equal((await f.run(inputs,async()=>false)).ok,false);
  assert.equal((await f.run([first],yes,f.src)).ok,false);
  assert.equal((await f.send({action:'run',id:preset,files:inputs})).ok,false);
  assert.deepEqual(fs.readdirSync(f.dst),[]);
  fs.writeFileSync(path.join(f.dst,'x-copy.jpg'),'original');
  const result = await f.run(inputs);
  assert.ok(result.ok,result.error);
  assert.deepEqual([result.total,result.saved,result.skipped],[5,3,2]);
  assert.deepEqual(result.results.filter(r=>r.output).map(r=>r.output),['x-copy-2.jpg','x-copy-3.jpg','alpha-copy.jpg']);
  assert.match(result.results[3].error,/both size and quality/);
  assert.equal(fs.readFileSync(path.join(f.dst,'x-copy.jpg'),'utf8'),'original');
  for (const item of result.results.filter(x=>x.output)) assert.ok(item.size<=16384 && item.quality>=75);
  assert.ok((await f.send({action:'remove',id:preset})).ok);
  assert.equal(fs.readdirSync(f.dst).length,4);
  inputs.forEach((p,i)=>assert.ok(fs.readFileSync(p).equals(originals[i])));
  assert.ok(!fs.readFileSync(f.photos.file,'utf8').includes(f.dir));
});

test('Photo removal during run approval prevents writes, tampering isolates photo tools', async t => {
  const f=fixture(t);
  const d=await f.demo();
  assert.ok((await f.install(d)).ok);
  const original=fs.readFileSync(f.photos.file,'utf8');
  const input=path.join(f.src,'a.jpg'); fs.writeFileSync(input,Buffer.from(d.preview,'base64'));
  assert.equal((await f.run([input], async () => (await f.send({action:'remove',id:preset})).ok)).ok,false);
  assert.deepEqual(fs.readdirSync(f.dst),[]);
  const modified = JSON.parse(original);
  modified.tools[0].pkg.code='module.exports = () => 1';
  fs.writeFileSync(f.photos.file, JSON.stringify(modified));
  assert.equal(f.registry.snapshot().ok,true);
  assert.equal(f.registry.snapshot().photoReady,false);
  assert.equal(f.registry.voiceTools().length,0);
  assert.equal((await f.run([input])).ok,false);
});

test('Photo batch Stop before commit cancels later items and records exact counts', async t => {
  const f = fixture(t);
  const d = await f.demo();
  assert.ok((await f.install(d)).ok);
  const input = path.join(f.src,'test.jpg');
  fs.writeFileSync(input,Buffer.from(d.preview,'base64'));
  const codec = service('plugins/photo-codec');
  const convert = codec.convert;
  let started = 0;
  t.mock.method(codec,'convert',async (...args) => {
    started++;
    const result = await convert(...args);
    await f.config.stop.trigger();
    return result;
  });
  const result = await f.run([input,input]);
  assert.equal(started,1);
  assert.deepEqual([result.saved,result.skipped,result.stopped],[0,2,true]);
  assert.deepEqual(fs.readdirSync(f.dst),[]);
});

test('Photo dependency change during confirmation invalidates the reviewed draft', async t => {
  const f = fixture(t);
  const d = await f.demo();
  const codec = service('plugins/photo-codec');
  const original = codec.runtime(root);
  const response = await f.install(d,async () => {
    t.mock.method(codec,'runtime',() => ({ ...original, dependency: 'b'.repeat(64) }));
    return true;
  });
  assert.equal(response.ok,false);
  assert.equal(fs.existsSync(f.photos.file),false);
});

test('Missing Pillow blocks only photo tools, preserving Voice dispatch and local text', async t => {
  const f = fixture(t);
  const d = await f.demo();
  assert.ok((await f.install(d)).ok);
  const r = f.registry;
  const added = await r.mutate({ action:'add', revision:r.snapshot().revision, name:'My words',
    key:'words', voice:true },yes,()=>true);
  assert.ok(added.ok,added.error);
  const voice = r.voiceTools().find(x => !x.name.startsWith('jplugin_photo_'));
  const original = fs.readFileSync(f.photos.file);
  const oldRoot = f.photos.root;
  f.photos.root = f.dir;
  const bad = r.snapshot();
  assert.match(bad.photoRuntime.issue,/Pillow/);
  assert.match(bad.catalog[0].needs,/Node/);
  assert.equal(bad.photos[0].usable,false);
  assert.deepEqual(r.voiceTools().map(v=>v.name),[voice.name]);
  assert.equal(r.dispatch('voice',voice.name,'hello world').text,'2');
  assert.equal(r.dispatch('chat',bad.plugins[0].id,'one two three').text,'3');
  assert.equal(f.photos.route(command,'16'),null);
  assert.deepEqual(fs.readFileSync(f.photos.file),original);
  f.photos.root = oldRoot;
  assert.equal(r.snapshot().photos[0].usable,true);
});

test('Sample failure and malformed package isolate one preset, an explicit probe restores health', async t => {
  const f = fixture(t);
  for (const kib of [16,100]) {
    const d = await f.send({action:'demo',kib,floor:75});
    assert.ok((await f.install(d)).ok);
  }
  const codec = service('plugins/photo-codec');
  const hook=t.mock.method(codec,'convert',async()=>{throw Error('synthetic failure')});
  assert.equal((await f.send({action:'health',id:preset})).ok,false);
  assert.deepEqual(f.registry.snapshot().photos.map(p=>p.usable),[false,true]);
  assert.equal(f.photos.route(command,'16'),null);
  hook.mock.restore();
  assert.ok((await f.send({action:'health',id:preset})).ok);
  assert.ok(f.registry.snapshot().photos[0].probe.passed);
  const doc=JSON.parse(fs.readFileSync(f.photos.file));
  doc.tools[0].pkg.dependency='broken';
  fs.writeFileSync(f.photos.file, JSON.stringify(doc));
  const snap=f.registry.snapshot();
  assert.equal(snap.photoRuntime.quarantined,1);
  assert.equal(snap.photos.length,1);
  assert.ok(snap.photos[0].usable);
  assert.ok((await f.send({action:'toggle',id:snap.photos[0].id,enabled:false})).ok);
  assert.deepEqual(JSON.parse(fs.readFileSync(f.photos.file)).tools[1],doc.tools[0]);
});

test('S1: toggling cannot clear a failed photo sample or restore a stale Voice handle', async t => {
  const f = fixture(t);
  assert.ok((await f.install(await f.demo())).ok);
  const handle = () => f.registry.voiceTools().find(v => v.name !== command)?.name;
  const old = handle();
  assert.ok(old);
  const mock = t.mock.method(service('plugins/photo-codec'), 'convert', async () => { throw Error('failed'); });
  const check = () => f.send({ action: 'health', id: preset });
  const toggle = enabled => f.send({ action: 'toggle', id: preset, enabled });
  assert.equal((await check()).ok, false);
  assert.ok((await toggle(false)).ok);
  assert.equal((await toggle(true)).ok, false);
  assert.equal(f.registry.snapshot().photos[0].probe.passed, false);
  assert.equal(handle(), undefined);
  assert.equal(f.photos.route(command, '16'), null);
  let picks = 0;
  assert.equal((await f.send({ action: 'run', id: preset }, { pick: () => { picks++; } })).ok, false);
  assert.equal(picks, 0);
  mock.mock.restore();
  assert.ok((await check()).ok);
  assert.equal(handle(), undefined);
  assert.ok((await toggle(true)).ok);
  assert.ok(handle());
  assert.notEqual(handle(), old);
  assert.equal(f.photos.route(old), null);
  assert.deepEqual(f.photos.route(handle()), { id: preset });
});

test('S2: missing runtime blocks creation but preserves photo management and recovery', async t => {
  const f = fixture(t);
  assert.ok((await f.install(await f.demo())).ok);
  f.photos.root = f.dir;
  const snap = f.registry.snapshot();
  assert.equal(snap.photoReady, false);
  assert.equal(snap.photoRegistryReady, true);
  assert.ok((await f.send({ action: 'toggle', id: preset, enabled: false })).ok);
  assert.equal((await f.send({ action: 'toggle', id: preset, enabled: true })).ok, false);
  f.photos.root = root;
  assert.equal(f.registry.snapshot().photoReady, true);
  assert.ok((await f.send({ action: 'toggle', id: preset, enabled: true })).ok);
  f.photos.root = f.dir;
  assert.ok((await f.send({ action: 'remove', id: preset })).ok);
});

test('S3: damaged text or skill lists preserve existing independent photo tools without new installs', async t => {
  const f = fixture(t);
  assert.ok((await f.install(await f.demo())).ok);
  const r = f.registry;
  const old = r.voiceTools().find(v => v.name !== command).name;
  const base = fs.readFileSync(f.photos.file);
  for (const [file, empty] of [[r.skillFile, { skills: [] }], [r.file, { plugins: [] }]]) {
    const draft = await f.send({ action: 'demo', kib: 100, floor: 75 });
    assert.ok(draft.token);
    fs.writeFileSync(file, '{broken');
    const snap = r.snapshot();
    assert.ok(snap.ok);
    assert.ok(snap.registryIssue);
    assert.equal(snap.photoReady, false);
    assert.equal(snap.photos[0].usable, true);
    assert.deepEqual(r.voiceTools().map(v => v.name), [old]);
    assert.deepEqual(f.photos.route(old), { id: preset });
    assert.equal(f.photos.route(command, '100'), null);
    assert.equal((await f.install(draft)).ok, false);
    assert.equal((await f.send({ action: 'demo', kib: 100, floor: 75 })).ok, false);
    assert.ok((await f.send({ action: 'health', id: preset })).ok);
    assert.deepEqual(fs.readFileSync(f.photos.file), base);
    assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: 1, ...empty }));
    assert.equal(r.snapshot().photoReady, true);
  }
});

test('Photo upgrade checks worker freshness, changes only new copies and restores the exact original', async t=>{
  const f=fixture(t);
  const d=await f.demo();
  assert.ok((await f.install(d)).ok);
  const source=path.join(f.src,'sun.jpg');
  fs.writeFileSync(source,Buffer.from(d.preview,'base64'));
  assert.ok((await f.run([source])).saved);
  const original=fs.readFileSync(path.join(f.dst,'sun-copy.jpg'));
  const invoke=(confirm=yes)=>{
    const {revision,photos}=f.registry.snapshot();
    const {action,digest}=photos[0].offer;
    return f.registry.mutate({kind:'photo',id:preset,action,revision,digest},confirm,()=>true);
  };
  const rt=f.photos.root;
  assert.equal((await invoke(async()=>{f.photos.root=f.dir;return true})).ok,false);
  f.photos.root=rt;
  assert.equal(f.registry.snapshot().photos[0].digest,d.digest);
  const voice=f.registry.voiceTools()[0].name;
  assert.equal((await invoke()).version,'1.1.0');
  assert.equal(f.photos.route(voice),null);
  assert.equal((await f.run([source])).results[0].output,'sun-copy-16KiB.jpg');
  const newFile=path.join(f.dst,'sun-copy-16KiB.jpg');
  const ownerBytes=Buffer.from('synthetic owner edit');
  fs.writeFileSync(newFile,ownerBytes);
  assert.equal((await invoke()).version,'1.0.0');
  assert.equal(f.registry.snapshot().photos[0].digest,d.digest);
  assert.deepEqual(fs.readFileSync(newFile),ownerBytes);
  assert.deepEqual(fs.readFileSync(path.join(f.dst,'sun-copy.jpg')),original);
  assert.deepEqual(fs.readFileSync(source),Buffer.from(d.preview,'base64'));
  assert.equal((await f.run([source])).results[0].output,'sun-copy-2.jpg');
});
