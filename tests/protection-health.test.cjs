const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {DatabaseSync,backup}=require('node:sqlite');
const {PersonalBackup,pruneList}=require('../source/electron/services/backup/personal-backup');
const {allowed,attachSystem}=require('../source/electron/services/health/system');
const {Doctor}=require('../source/electron/services/health/doctor');
const {resources,Latency,apiState}=require('../source/electron/services/health/metrics');
const {generateContentWithFallback}=require('../source/electron/services/gemini-models');
const {EventEmitter}=require('node:events');

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'Jasmine-Protect-'));
  const db=new DatabaseSync(path.join(root,'live.db'));
  t.after(()=>{db.close();fs.rmSync(root,{force:true,recursive:true});});
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE memories(text); INSERT INTO memories VALUES ('private-memory');");
  const memory={ready:true,db:{
    prepare:sql=>db.prepare(sql),
    pragma:key=>Object.values(db.prepare('PRAGMA '+key).get())[0],
    backup:file=>backup(db,file)
  }};
  const verifyDb=file=>{
    const copy=new DatabaseSync(file,{readOnly:true});
    try{return {ok:copy.prepare('PRAGMA quick_check').get().quick_check==='ok'};}
    finally{copy.close();}
  };
  // A one-way test double for OS key custody. Never rely on real Windows keys.
  const vault=new Map();
  const safeStorage={isEncryptionAvailable:()=>true,encryptString:value=>{
    const id=String(vault.size);vault.set(id,value);return Buffer.from(id);
  },decryptString:buf=>vault.get(buf.toString())};
  const markdown=path.join(root,'md'),bootstrap=path.join(root,'docs');
  fs.mkdirSync(markdown);fs.mkdirSync(bootstrap);
  fs.writeFileSync(path.join(markdown,'memory.md'),'my preference');
  fs.writeFileSync(path.join(bootstrap,'USER.md'),'private-context');
  for(const name of ['notes','tasks','reminders','dashboard_settings','secret_key','chats','owner_voiceprint','google_oauth'])
    fs.writeFileSync(path.join(root,name+'.json'),JSON.stringify({name:'private-name',apiKey:'secret-value'}));
  const opts={userDataDir:root,markdown,bootstrap,memory,verifyDb,safeStorage};
  return {root,db,opts,manager:new PersonalBackup(opts)};
}
test('WAL snapshot, encryption, restricted export and unchanged live data',async t=>{
  const {root,db,manager}=fixture(t);
  const id=await manager.run('manual');
  const dir=path.join(manager.root,id);
  for(const name of fs.readdirSync(dir)){
    assert.match(name,/^(\d+\.bin|index\.json)$/);
    assert.doesNotMatch(fs.readFileSync(path.join(dir,name),'latin1'),/private-|secret-value|my preference|SQLite format/);
  }
  db.exec("INSERT INTO memories VALUES ('later')");
  await assert.rejects(manager.recover(id,()=>false));
  const copy=await manager.recover(id,()=>true);
  const restored=new DatabaseSync(path.join(copy,'memory.db'),{readOnly:true});
  assert.equal(restored.prepare('SELECT * FROM memories').get().text,'private-memory');
  assert.equal(restored.prepare('SELECT count(*) n FROM memories').get().n,1);restored.close();
  assert.equal(db.prepare('SELECT count(*) n FROM memories').get().n,2);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(copy,'notes.json'))),{name:'private-name'});
  assert.equal(fs.readFileSync(path.join(copy,'memory','memory.md'),'utf8'),'my preference');
  for(const key of ['secret_key','chats','owner_voiceprint','google_oauth'])
    assert.ok(!fs.existsSync(path.join(copy,key+'.json')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'notes.json'))).apiKey,'secret-value');
});
test('signed out placeholder is never archived',async t=>{
  const {manager}=fixture(t);
  Object.assign(manager.memory,{ownerProvider:()=>'',ensure:()=>false,ownerKey:'_none'});
  await assert.rejects(manager.run(),/owner/);
  assert.deepEqual(await manager.list(),[]);
});
test('tamper blocks recovery without partial output',async t=>{
  const {manager,root}=fixture(t);const id=await manager.run();
  fs.appendFileSync(path.join(manager.root,id,'0.bin'),'tamper');
  await assert.rejects(manager.recover(id,()=>true));
  await assert.rejects(manager.recover('../a',()=>true));
  assert.ok(!fs.readdirSync(root).some(n=>n.startsWith('Jasmine-Recovery-')));
});
test('failed verification, missing crypto, unavailable memory and bad input keep previous snapshot',async t=>{
  const {manager,root}=fixture(t);const id=await manager.run();
  manager.safeStorage.isEncryptionAvailable=()=>false;await assert.rejects(manager.run());
  manager.safeStorage.isEncryptionAvailable=()=>true;manager.memory.ready=false;
  await assert.rejects(manager.run());manager.memory.ready=true;
  const good=manager.verifyDb;manager.verifyDb=()=>({ok:false});
  await assert.rejects(manager.run());manager.verifyDb=good;
  fs.writeFileSync(path.join(root,'tasks.json'),'{');
  await assert.rejects(manager.run());assert.deepEqual(fs.readdirSync(manager.root),[id]);
});
test('concurrent saves and data modification during backup fail closed',async t=>{
  const {manager,db}=fixture(t);
  const previous=manager.memory.db.backup;
  manager.memory.db.backup=async f=>{await previous(f);db.exec("INSERT INTO memories VALUES ('changed')");};
  const task=manager.run();await assert.rejects(manager.run('manual'));
  await assert.rejects(task,/Data changed/);assert.deepEqual(await manager.list(),[]);
});
test('missed 2am job catches up, same-day calls do not duplicate it',async t=>{
  const {manager}=fixture(t);
  let time=new Date(2026,2,12,16);manager.now=()=>time.getTime();
  assert.equal(await manager.due(),true);await manager.run();
  assert.equal(await manager.due(),false);time=new Date(2026,2,13,1,59);
  assert.equal(await manager.due(),false);time.setMinutes(60);
  assert.equal(await manager.due(),true);
});
test('retention keeps the last week, monthly and weekly points and ignores unrelated files',()=>{
  const names=Array.from({length:400},(_,i)=>new Date(2026,11,13-i).getTime()+'-daily-0123456789abcdef');
  const pruned=pruneList([...names,'important','foo.db']);
  assert.ok(!names.slice(0,7).some(n=>pruned.includes(n)));
  assert.ok(pruned.length>=377&&pruned.length<390);
  assert.ok(!pruned.includes('important'));
});
test('permission defaults deny sensitive actions, signed-in scheduled backup allowed while locked',()=>{
  const state={signedIn:true,locked:false};
  for(const a of ['dashboard','manual','update','recover']){
    assert.ok(allowed(a,state));assert.ok(!allowed(a,{...state,locked:true}));
    assert.ok(!allowed(a,{...state,signedIn:false}));assert.ok(!allowed(a,{...state,quitting:true}));
  }
  assert.ok(allowed('scheduled',{...state,locked:true}));assert.ok(!allowed('arbitrary',state));
});
test('monitor disabled vs broken and real voice samples deduplicated',async t=>{
  const {root}=fixture(t);
  const doctor=new Doctor({root,voice:{getStatus:()=>({state:'stopped'})},bridge:{enabled:false},
    app:{getAppMetrics:()=>[]},memory:{ready:true}});
  await doctor.sample(); await doctor.voiceProbe();
  assert.equal(doctor.data.voice,'idle');assert.equal(doctor.data.bridge,'disabled');
  doctor.bridge.enabled=true;await doctor.sample();assert.equal(doctor.data.bridge,'failed');
  doctor.voice={getStatus:()=>({state:'ready',running:true}),_request:async()=>({status:200,data:{ok:true,
    sessions:[{id:'abc',turns:2,last_latency_ms:1280,last_error:'PRIVATE-CONTENT'}]}})};
  await doctor.voiceProbe();await doctor.voiceProbe();assert.equal(doctor.latency.samples.length,1);
  assert.equal(doctor.data.voice,'session warning');
  doctor.note('renderer_crash');doctor.note('renderer_crash');doctor.note('PRIVATE-CONTENT');
  await doctor.log;doctor.stop();
  assert.equal(doctor.events.filter(e=>e.code==='renderer_crash').length,1);
  assert.ok(!JSON.stringify(doctor.data).includes('PRIVATE-CONTENT'));
  const dir=path.join(root,'health-reports-v1');
  assert.doesNotMatch(fs.readFileSync(path.join(dir,fs.readdirSync(dir)[0]),'utf8'),/PRIVATE-CONTENT/);
});
test('latency expires and metrics use normalized process values',()=>{
  const lat=new Latency();lat.observe([{id:'x',turns:1,last_latency_ms:2000}],0);
  assert.equal(lat.observe([],301000),'no recent sample');
  assert.deepEqual(resources([{type:'Tab',cpu:{percentCPUUsage:40},memory:{workingSetSize:2048}}],4),{cpu:10,mb:2,busiest:'Tab'});
});
test('only real calls feed Gemini health without additional requests',async()=>{
  let count=0;
  const fake={models:{generateContent:async()=>{count++;return 123;}}};
  assert.equal(await generateContentWithFallback(fake,{models:['gemini-test']}),123);
  assert.equal(count,1);assert.match(apiState(Date.now()),/healthy/);
  fake.models.generateContent=async()=>{throw Object.assign(Error('private'),{status:401});};
  await assert.rejects(generateContentWithFallback(fake,{models:['gemini-test']}));
  assert.match(apiState(Date.now()),/access denied/);
  assert.equal(apiState(Date.now()+310000),'no recent sample');
});
test('slow probes are not stacked, and microphone visibility never opens a microphone',async t=>{
  const {root}=fixture(t);let calls=0,probe;
  const doctor=new Doctor({root,voice:{getStatus:()=>({state:'ready',running:true}),
    _request:async()=>{calls++;return new Promise(resolve=>{probe=resolve;});}},
    bridge:{enabled:false},memory:{ready:true},app:{getAppMetrics:()=>[]},
    win:()=>({isDestroyed:()=>false,webContents:{executeJavaScript:async script=>{
      assert.match(script,/enumerateDevices/);assert.doesNotMatch(script,/getUserMedia/);return false;}}})});
  doctor.tick();doctor.tick();await new Promise(r=>setImmediate(r));
  assert.equal(calls,1);assert.equal(doctor.data.mic,'not visible');
  probe({status:200,data:{ok:true,sessions:[]}});
  await new Promise(r=>setImmediate(r));await doctor.log;doctor.stop();
});
test('signout and teardown close permissions and remove background listeners',t=>{
  const {root,opts}=fixture(t);const powerMonitor=new EventEmitter();
  let signed=true;
  const system=attachSystem({...opts,root,powerMonitor,locked:()=>false,signedIn:()=>signed,quitting:()=>false});
  try{
    assert.ok(system.can('dashboard'));powerMonitor.emit('lock-screen');assert.ok(!system.can('dashboard'));
    powerMonitor.emit('unlock-screen');assert.ok(system.can('dashboard'));signed=false;
    assert.ok(!system.can('manual'));
  } finally {system.close();}
  assert.equal(powerMonitor.listenerCount('lock-screen'),0);assert.ok(!system.can('scheduled'));
});
