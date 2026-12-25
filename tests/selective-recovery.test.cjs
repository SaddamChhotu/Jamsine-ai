const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {migrate}=require('../source/electron/services/memory/schema');
const {MemoryStore}=require('../source/electron/services/memory/store');
const {MemoryDigest}=require('../source/electron/services/memory/digest');
const {syncMemoryCoreToFiles}=require('../source/electron/services/file-memory/sync-bridge');
const policy=require('../source/electron/services/memory/selective');
const {Recovery,fallback,failure}=require('../source/electron/services/recovery/control');
const {generateContentWithFallback}=require('../source/electron/services/gemini-models');
const local=require('../source/dist/local-recovery');
function database(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  let index=0;
  db.transaction=fn=>(...args)=>{
    const id='tx'+(++index);
    db.exec('SAVEPOINT '+id);
    try{const val=fn(...args);db.exec('RELEASE '+id);return val;}
    catch(e){db.exec('ROLLBACK TO '+id+';RELEASE '+id);throw e;}
  };
  db.pragma=q=>Object.values(db.prepare('PRAGMA '+q).get()||{})[0];
  migrate(db);
  const store=new MemoryStore(db);
  const add=(text,options={})=>store.appendTurns({channel:'voice',sessionId:'a',turns:[{speaker:'user',text,...options}]});
  return {store,add,db};
}
test('Hindi, Hinglish and English preference deduplication; negation is distinct',()=>{
  assert.equal(policy.key('मुझे ब्लैक कॉफी पसंद है।'),policy.key('I like black coffee.'));
  assert.equal(policy.key('Mujhe black coffee pasand hai'),policy.key('I prefer black coffee'));
  assert.notEqual(policy.key('मुझे चाय पसंद है'),policy.key('मुझे चाय पसंद नहीं है'));
});
test('daily scan ignores greetings, secrets, sensitive, temporary and non-owner statements',t=>{
  const {store,add}=database(t);
  for(const text of ['Hello','my password is elephant','मेरा ओटीपी 123456 है'])assert.equal(add(text).added,0);
  add('I like cake today');add('my salary is private');add('I like tea',{speaker:'assistant'});
  add('I like music',{flags:2});add('my name is S',{private:true});
  add('मुझे ब्लैक कॉफी पसंद है।');add('Mujhe black coffee pasand hai');add('I like black coffee');
  const result=policy.daily(store,Date.now());
  assert.equal(result.saved,1);assert.equal(result.duplicate,2);
  assert.equal(policy.daily(store,Date.now()),null);
  assert.equal(store.listMemories().length,1);assert.equal(policy.next(store),null);
});
test('review stays local, handles changed evidence, never auto-overwrites existing preference',t=>{
  const {store,add,db}=database(t);
  add('I like tea');add('I prefer coffee');add('My goal is to learn English');
  policy.daily(store,Date.now());
  assert.equal(store.listMemories().length,1);
  const change=policy.next(store);
  assert.equal(change.text,'I prefer coffee');
  db.prepare('UPDATE turns SET text=? where id=?').run('I like milk',change.id);
  assert.equal(policy.decide(store,change,'save',Date.now()),false);
  assert.ok(policy.decide(store,policy.next(store),'never',Date.now()));
  assert.equal(add('Mujhe milk pasand hai').added,0);
  const goal=policy.next(store);
  assert.ok(policy.decide(store,goal,'save',Date.now()));
  assert.equal(policy.decide(store,goal,'save',Date.now()),false);
  assert.equal(store.listMemories().length,2);
});
test('deleted facts do not reappear from a translation or either generated Markdown index',t=>{
  const {store,add}=database(t);add('I like tea');policy.daily(store,Date.now());
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'j-phase4-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const bootstrapDir=path.join(dir,'docs');fs.mkdirSync(bootstrapDir);
  const memoryService={ensure:()=>true,store,listMemories:f=>({ok:true,items:store.listMemories(f)}),
    listIntentions:()=>({items:[]}),listSessions:()=>({items:[]})};
  const sync=()=>syncMemoryCoreToFiles({memoryService,bootstrapDir,fileMemoryService:{current:()=>({dir})}});
  const b=path.join(bootstrapDir,'MEMORY.md');
  fs.writeFileSync(b,'# Memory\n- A manual entry\n');
  assert.ok(sync().ok);assert.match(fs.readFileSync(b,'utf8'),/I like tea/);
  store.forgetMemory(store.listMemories()[0].id,{hard:true});
  assert.equal(add('मुझे चाय पसंद है').added,0);
  assert.ok(sync().ok);
  for(const f of [b,path.join(dir,'MEMORY.md'),path.join(dir,'learned-profile.md')])
    assert.doesNotMatch(fs.readFileSync(f,'utf8'),/I like tea/);
  assert.match(fs.readFileSync(b,'utf8'),/A manual entry/);
});
test('paused and private turns are excluded and automatic review can be disabled',t=>{
  const {store,add}=database(t);
  store.setPaused(true);assert.equal(add('I like tea').added,0);assert.equal(policy.daily(store,Date.now(),true),null);
  store.setPaused(false);
  assert.equal(store.appendTurns({private:true,channel:'remote',sessionId:'private',turns:[{speaker:'user',text:'My name is Alex'}]}).added,0);
  add('I like water');store.setMeta('digest_enabled','0');assert.equal(policy.daily(store,Date.now(),true),null);
  assert.equal(store.listMemories().length,0);
});
test('ordinary facts are reviewed without cloud, stale model updates cannot replace a fact',async t=>{
  const {store,add}=database(t);const {sessionKey}=add('I like tea');add('I like swimming');
  policy.daily(store,Date.now());
  const digest=new MemoryDigest(store,null,{llm:async()=>{throw Error('unexpected cloud call');}});
  assert.equal((await digest.digestSession(sessionKey,Date.now())).calls,0);
  const turns=store.getTurns(sessionKey);
  const result=digest.apply(store.getSession(sessionKey),turns,{memories:[{type:'identity',text_original:'false'}],updates:[{}],intentions:[],resolved:[],episodes:[]},Date.now());
  assert.equal(result.memories,0);assert.equal(result.updates,0);
  assert.equal(store.listMemories()[0].text_original,'I like tea');
});
test('no retroactive learning when auto review is re-enabled, no third-party questions',t=>{
  const {store,add}=database(t);
  store.setMeta('digest_enabled','0');
  const {sessionKey}=add('I like purple');add('My goal is to finish this task');
  store.setMeta('digest_enabled','1');
  assert.equal(new MemoryDigest(store,null,{}).pendingTurns(store.getSession(sessionKey)).length,0);
  for(const line of ['Do I like coffee','My friend says I like milk','Mujhe kya pasand hai','मुझे क्या पसंद है','I like tea?'])
    assert.equal(policy.category(line),null);
  add('I like tea');
  assert.equal(policy.daily(store,Date.now()).saved,1);
  assert.equal(store.listMemories()[0].text_original,'I like tea');
  assert.equal(policy.next(store),null);
});
test('voice save requires a clear request and first negative preference goes to review',t=>{
  for(const s of ["Don't remember this",'क्या तुम्हें याद रखना है','I remember tea','Do you remember me','yaad mat rakhna','याद मत रखना'])
    assert.equal(policy.explicitRequest(s),false,s);
  for(const s of ['Remember that I like tea','मुझे चाय पसंद है याद रखना','Jasmine, please save this preference'])
    assert.equal(policy.explicitRequest(s),true,s);
  const {store,add}=database(t);
  add("I don't like milk");
  assert.equal(policy.daily(store,Date.now()).review,1);
  assert.equal(store.listMemories().length,0);
});
test('only a deliberate manual save can revive a blocked preference',t=>{
  const {store,add}=database(t);
  add('I like tea');policy.daily(store,Date.now());
  store.forgetMemory(store.listMemories()[0].id,{hard:true});
  const input={type:'preference',origin:'manual',actor:'user',text:'I like tea'};
  assert.equal(store.addMemory(input).ok,false);
  assert.equal(store.addMemory({...input,userRequested:true,actor:'voice'}).ok,false);
  assert.equal(store.addMemory({...input,userRequested:true}).ok,true);
  assert.equal(policy.blocked(store,'मुझे चाय पसंद है'),false);
});
test('idle voice recovery rechecks engine use, authorization and health before scheduling',async()=>{
  const {VoiceBetaManager}=require('../source/electron/services/voice-beta-manager');
  let scheduled=0;
  const engine=Object.assign(Object.create(VoiceBetaManager.prototype),{
    child:{},state:'ready',isAllowed:()=>true,_workTasks:new Map(),
    _scheduleEngineRespawn:()=>{scheduled++;return true;},
    _request:async()=>{throw Error('timeout');}
  });
  const run=()=>engine.recoverUnresponsive(()=>true);
  engine._activeEngineRequests=1;assert.equal(await run(),false);
  engine._activeEngineRequests=0;engine._lastEngineUse=Date.now();assert.equal(await run(),false);
  engine._lastEngineUse=0;
  engine._request=async()=>({status:200,data:{ok:true}});
  assert.equal(await run(),true);assert.equal(scheduled,0);
  engine._request=async()=>{engine._session={};throw Error('timeout');};
  assert.equal(await run(),false);assert.equal(scheduled,0);
  engine._session=null;engine._request=async()=>{throw Error('timeout');};
  assert.equal(await engine.recoverUnresponsive(()=>false),false);
  assert.equal(await run(),'scheduled');assert.equal(scheduled,1);assert.equal(engine.child,null);
});
test('offline panel only speaks through an installed Hindi voice, clears on exit',()=>{
  const vm=require('node:vm'),nodes={},events={};
  const dir=path.resolve(__dirname,'../source/electron/services/health');
  let played=0;
  const voices=[{localService:false,lang:'hi-IN'}];
  const win={addEventListener:(event,fn)=>{events[event]=fn;},speechSynthesis:{
    getVoices:()=>voices,cancel:()=>{},speak:utterance=>{assert.equal(utterance.voice.localService,true);played++;}
  }};
  Object.assign(win,{window:win,document:{getElementById:id=>nodes[id]??={}},
    SpeechSynthesisUtterance:class {}});
  const context=vm.createContext(win);
  const html=fs.readFileSync(path.join(dir,'panel.html'),'utf8');
  for(const [,src] of html.matchAll(/<script src="([^"]+)"/g))
    vm.runInContext(fs.readFileSync(path.resolve(dir,src),'utf8'),context);
  nodes.request.value='12 + 6';nodes.ask.onclick();
  assert.equal(nodes.result.textContent,'18');assert.equal(nodes.request.value,'');
  nodes.listen.onclick();assert.equal(played,0);
  voices.push({localService:true,lang:'hi-IN'});nodes.listen.onclick();assert.equal(played,1);
  events.pagehide();assert.equal(nodes.result.textContent,'');
});
test('offline composer replies in current conversation only while offline',()=>{
  const vm=require('node:vm'),win={navigator:{onLine:true},crypto:require('node:crypto')};
  vm.runInNewContext(fs.readFileSync(require.resolve('../source/dist/local-recovery'),'utf8'),win);
  let messages=[{text:'previous'}];
  const send=()=>win.JasmineLocal.compose('5+6',update=>{messages=update(messages);});
  assert.equal(send(),false);assert.equal(messages.length,1);
  win.navigator.onLine=false;
  assert.equal(send(),true);assert.deepEqual(Array.from(messages,m=>m.text),['previous','5+6','[Local] 11']);
});
test('local answers restricted to non-private read-only facts and arithmetic',()=>{
  assert.equal(local.localReply('12 × 4'), '48');assert.equal(local.localReply('15%4'),'3');
  assert.equal(local.localReply('1+2;open'),null);
  assert.match(local.localReply('10/0'),/शून्य/);assert.ok(local.localReply('आज की तारीख'));
  assert.equal(failure({name:'AbortError'}),'cancelled');
  for(const input of [{text:'a',executed:true},{text:'a',audioBase64:'voice'},{text:'a',imageBase64:'photo'}])
    assert.equal(fallback({status:503},input),null);
  assert.equal(fallback({status:403},{text:'4+9'}),null);
  assert.equal(fallback({status:503},{text:'4+9'}).text,'[Local] 13');
});
test('Gemini transient fallback bounded; quota failure never loops',async()=>{
  let calls=0;
  const ai={models:{generateContent:async()=>{calls++;throw Object.assign(Error('temporary'),{status:503});}}};
  await assert.rejects(generateContentWithFallback(ai,{models:['one','two','three','four']}));
  assert.equal(calls,3);
  calls=0;ai.models.generateContent=async()=>{calls++;throw Object.assign(Error('limit'),{status:429});};
  await assert.rejects(generateContentWithFallback(ai,{models:['a','b']}));assert.equal(calls,1);
});
test('bridge recovers only if enabled, idle and outside cooldown; no parallel starts',async()=>{
  let starts=0,time=10;
  const bridge={enabled:true,status:'error',clients:new Map(),start:async()=>{starts++;}};
  const r=new Recovery({voice:{},bridge,enabled:()=>true,doctor:{data:{},note(){}},now:()=>time});
  for(const flag of ['_activeHttp','_pendingLiveMobileTurn','_activeCommands']){
    bridge[flag]=1;await r.tick();bridge[flag]=0;
  }
  bridge.clients.set('phone',{});await r.tick();bridge.clients.clear();
  assert.equal(starts,0);await Promise.all([r.tick(),r.tick()]);assert.equal(starts,1);
  time+=31000;await r.tick();time+=31000;await r.tick();assert.equal(starts,2);
  time+=300000;r.close();await r.tick();assert.equal(starts,2);
});
test('three distinct voice timeouts required, active tasks never interrupted',async()=>{
  let starts=0;
  const voice={child:{},state:'ready',_workTasks:new Map(),recoverUnresponsive:async()=>{starts++;return true;}};
  const data={voice:'unresponsive',voiceCheckedAt:1};
  const r=new Recovery({voice,bridge:{enabled:false},enabled:()=>true,doctor:{data,note(){}}});
  await r.tick();await r.tick();data.voiceCheckedAt++;await r.tick();assert.equal(starts,0);
  voice._session={};data.voiceCheckedAt++;await r.tick();assert.equal(starts,0);
  voice._session=null;voice._workTasks.set('1',1);await r.tick();assert.equal(starts,0);
  voice._workTasks.clear();await r.tick();assert.equal(starts,1);
});
test('mic recovery preserves user mute, consent, device identity and cancellation during acquisition',async()=>{
  let ended,active=true,installed=0,stopped=0,requests=0;
  const settings={deviceId:'mic-A',groupId:'group-A'};
  const old={enabled:false,getSettings:()=>settings,addEventListener:(event,fn)=>{ended=fn;}};
  const next={getSettings:()=>settings,stop:()=>{stopped++;}};
  const stream={getAudioTracks:()=>[old]};
  let permission=true;
  const deps={permitted:async()=>permission,wait:async()=>{},devices:{
    enumerateDevices:async()=>[{...settings,kind:'audioinput'}],
    getUserMedia:async()=>{requests++;active=false;return {getAudioTracks:()=>[next],getTracks:()=>[next]};}}};
  local.watchMic(stream,()=>active,()=>{installed++;return true;},deps);
  await ended();assert.equal(requests,0);
  old.enabled=true;permission=false;await ended();assert.equal(requests,0);
  permission=true;await ended();assert.equal(requests,1);assert.equal(stopped,1);assert.equal(installed,0);
  active=true;deps.devices.getUserMedia=async()=>({getAudioTracks:()=>[next],getTracks:()=>[next]});
  await ended();assert.equal(installed,1);assert.equal(next.enabled,true);
});
