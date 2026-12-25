'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');
const original = Module._load;
Module._load = function (name,...args) {
  if (name === 'electron') return {BrowserWindow:{getFocusedWindow:()=>null}};
  return original.call(this,name,...args);
};
const {MobileBridge} = require('../source/electron/services/mobile-bridge');
const {AwarenessManager} = require('../source/electron/services/awareness-manager');
Module._load = original;
const read = file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
const pwa=read('source/electron/pwa/app.js');
function section(s, start, end) {
  const a=s.indexOf(start), b=s.indexOf(end,a+start.length);
  assert.ok(a>=0 && b>a,start);
  return s.slice(a,b);
}
function row(id) {
  return {id,title:id,updatedAt:Date.now(),messages:[{id:id+'0',role:'user',text:id,timestamp:1}]};
}
function fixture(rows=[row('A'),row('B')]) {
  let data=structuredClone(rows);
  const store={load:async()=>structuredClone(data), save:async value=>{data=structuredClone(value);return true}};
  return Object.assign(Object.create(MobileBridge.prototype),{
    userDataDir:path.join(__dirname,'no-such-test-profile'),_pendingChatWrite:Promise.resolve(),
    getChatStore:()=>store,clients:new Set(),_isFaceLocked:()=>false,
    getMainWindow:()=>null,getVoiceBetaManager:()=>null,_notifySharedChat(){},pushToPhones(){},
    _resolveDesktopVoiceProfile:()=>({style:'test'}),activeDesktopChatId:'A',
    getOrganization:()=>({state:()=>({links:[],projects:[]}), getProjectForChat:id=>({id,name:'Project-'+id})})
  });
}
test('J01 stale autosave preserves new phone chat, user turn and late reply',async()=>{
  const b=fixture([row('A')]);
  const stale=await b._readChatsList();
  const phone=await b._createMobileWorkspaceChat();
  await b._beginSyncedUserTurn('m-first','sample');
  await b.saveDesktopChats(stale);
  assert.ok(await b._finishSyncedAssistantTurn('m-first',{aiText:'answer'}));
  const saved=await b._readChatsList();
  assert.equal(saved.length,2);
  assert.deepEqual(saved.find(c=>c.id===phone.chatId).messages.map(m=>m.id),['m-first-u','m-first-a']);
});
test('J02 a delayed fallback uses the original project, never the new selection',async()=>{
  const b=fixture();
  let prompt;
  const begin=b._beginSyncedUserTurn.bind(b);
  b._beginSyncedUserTurn=async(...args)=>{const t=await begin(...args);b.activeDesktopChatId='B';return t};
  b._runGeminiChat=async opts=>{prompt=b._buildJasmineSystemPrompt(opts);return {ok:true,text:'done'}};
  await b._handleWsChat(()=>{},{id:'sample',text:'test'});
  assert.match(prompt,/Project-A/);
  assert.doesNotMatch(prompt,/Project-B/);
  assert.equal((await b._readChatsList())[0].messages.at(-1).text,'done');
});
function fakeCall() {
  const events={},sent=[],queue=[];
  let finish,clock=100;
  class MediaRecorder {
    addEventListener(k,f){events[k]=f}
    start(){this.state='recording'}
    stop(){this.state='inactive';return events.stop()}
  }
  const state={wsAuthed:true,ws:{},cfg:{},call:{active:true,muted:false,stream:{getTracks:()=>[]},handsFreeLoop:true,
    analyser:{fftSize:4,getFloatTimeDomainData(){}}}};
  const env={state,window:{MediaRecorder},MediaRecorder,Blob,Date:{now:()=>clock},
    els:{callOrb:{dataset:{},style:{setProperty(){}}},callStateText:{},callWave:{dataset:{}},callDialog:{}},
    bestRecorderMime:()=>'',stopPlayback(){},randomHex:()=>1,appendLocalMessage(){},
    updateMediaSession(){},setPocketMode(){},updateCallHeaderBadge(){},
    blobToBase64:()=>new Promise(r=>{finish=r}),sendWs:m=>{sent.push(m);return true},
    requestAnimationFrame:f=>{events.tick=f;return 1},cancelAnimationFrame(){},
    setTimeout:f=>{queue.push(f);return 1},clearTimeout(){},clearInterval(){}};
  vm.runInNewContext(section(pwa,'function setCallPhase','// ── Live Screen')+';startCallTurn()',env);
  return {env,sent,events,queue,advance:ms=>{clock+=ms},finish:()=>finish('sample')};
}
test('J07 visible call keeps sampling across numeric frame timestamps and three quiet restarts',()=>{
  const {env,events,advance,queue,sent}=fakeCall();
  const frame=(time)=>{
    const next=events.tick;
    assert.equal(typeof next,'function');
    events.tick=null;
    next(time);
  };
  for(let i=0;i<3;i++){
    frame(10.25+i*26000);
    advance(25001);
    frame(25011.25+i*26000);
    assert.equal(queue.length,1);
    queue.shift()();
    assert.equal(env.state.call.recorder.state,'recording');
  }
  assert.equal(sent.length,0);
  env.endVoiceCall();
});
test('J07 ending a call while encoding prevents stale audio delivery',async()=>{
  const {env,sent,events,finish}=fakeCall();
  events.dataavailable({data:new Blob(['x'.repeat(1024)])});
  const pending=env.state.call.recorder.stop();
  env.endVoiceCall();finish();await pending;
  assert.equal(sent.length,0);
});
function screen() {
  return Object.assign(Object.create(AwarenessManager.prototype),{
    _voiceActive:true,_liveWatch:true,_locked:false,_focus:{app:'Notes',title:'sample',since:1},
    _scheduleLiveCapture(){},_setMic(){},_grabActiveDisplayJpeg:async()=>({jpeg:Buffer.from('fake'),width:1,height:1})
  });
}
test('J10 hangup invalidates in-flight screen captures even if another session starts',async()=>{
  const m=screen();let done;
  m._grabActiveDisplayJpeg=()=>new Promise(r=>{done=r});
  const job=m._captureLiveFrame();
  m.setVoiceActive(false);m.setVoiceActive(true);
  done({jpeg:Buffer.from('fake'),width:1,height:1});
  assert.equal(await job,null);assert.equal(m._liveFrame,null);
  m.setVoiceActive(false);m._grabActiveDisplayJpeg=async()=>{throw Error('no active voice')};
  assert.equal((await m.getLiveContext()).frame,null);
});

test('J03 failed project links never masquerade as success',async()=>{
  const b=fixture();
  assert.equal((await b._createMobileWorkspaceChat({projectId:'absent'})).ok,false);
  const org={state:()=>({projects:[{id:'p',name:'P'}],links:[],revision:1}),mutate(){throw Error('stale')}};
  b.getOrganization=()=>org;
  assert.equal((await b._createMobileWorkspaceChat({projectId:'p'})).ok,false);
  assert.equal((await b._readChatsList()).length,2);
  org.mutate=({payload})=>({pending:payload});
  const res=await b._createMobileWorkspaceChat({projectId:'p'});
  assert.equal(res.linkPending,true);
  assert.equal(res.ok,false);
  assert.equal(b.activeDesktopChatId,'A');
});
test('J04 stale rows do not claim the next mobile turn',async()=>{
  const b=fixture([{...row('old'),updatedAt:5}]);b.activeDesktopChatId='';
  const workspace=await b._getMobileWorkspaceSnapshot();
  assert.equal(workspace.activeChatId,'jasmine-mobile-bridge');
  assert.equal((await b._beginSyncedUserTurn('m-new','test')).chatId,workspace.activeChatId);
});
test('J05 J06 desktop selection survives a phone switch and refresh is scoped',async()=>{
  const b=fixture();
  await b.selectDesktopChat('A',1);
  const rows=await b._readChatsList();
  await b._switchMobileWorkspaceChat('B');
  assert.deepEqual((await b._phoneHistory()).messages.map(m=>m.text),['B']);
  await assert.rejects(b._beginSyncedUserTurn('m-stale','question','A'),/selection changed/);
  await b.saveDesktopChats(rows,{from:'A',id:'A',revision:2,allowed:()=>true});
  assert.deepEqual((await b._phoneHistory()).messages.map(m=>m.text),['A']);
  assert.equal((await b._phoneHistory()).workspace.activeChatId,'A');
});
test('J05 J06 stale revision cannot send after a switch away and back',async()=>{
  const b=fixture();
  const old=await b._getMobileWorkspaceSnapshot();
  await b._switchMobileWorkspaceChat('B');
  await b._switchMobileWorkspaceChat('A');
  await assert.rejects(b._beginSyncedUserTurn('m-stale','q','A',old.revision),/selection changed/);
  assert.equal((await b._readChatsList())[0].messages.length,1);
});
test('J07 mute, replacement and disconnect invalidate late encodes',async()=>{
  for(const action of ['mute','new','close']){
    const {env,sent,events,finish}=fakeCall();
    events.dataavailable({data:new Blob(['a'.repeat(1200)])});
    const stopped=env.state.call.recorder.stop();
    if(action==='mute'){env.stopCallRecorder(true);env.state.call.muted=true}
    if(action==='new')env.startCallTurn();
    if(action==='close')env.state.ws={};
    finish();await stopped;assert.equal(sent.length,0);
  }
});
test('J08 partial startup closes microphone and audio context, including cancelled starts',async()=>{
  const {env}=fakeCall();env.endVoiceCall();
  let closed=0,stopped=0,release;
  const stream={getTracks:()=>[{stop:()=>stopped++}]};
  env.navigator={mediaDevices:{getUserMedia:async()=>stream}};
  env.setTalkStatus=()=>{};
  env.window.AudioContext=class {createAnalyser(){throw Error('denied')}close(){closed++}};
  await env.startVoiceCall();
  assert.equal(stopped,1);assert.equal(closed,1);assert.equal(env.state.call.active,false);
  env.navigator.mediaDevices.getUserMedia=()=>new Promise(r=>{release=r});
  const start=env.startVoiceCall();env.endVoiceCall();release(stream);await start;
  assert.equal(stopped,2);
});
test('J09 silence and tiny audio both resume real recording',async()=>{
  for(const silent of [true,false]){
    const {env,queue,events,advance}=fakeCall();
    const first=env.state.call.recorder;
    if(silent){advance(25001);events.tick()}else await first.stop();
    assert.equal(queue.length,1);queue.shift()();
    assert.notEqual(env.state.call.recorder,first);
    assert.equal(env.state.call.recorder.state,'recording');
  }
});
test('J11 focus change drops cached frames and in-flight frames',async()=>{
  const m=screen();await m._captureLiveFrame();
  assert.ok(m._liveFrame);
  const pending=m._captureLiveFrame();m._onFocus({app:'Editor',title:'different',pid:7});
  assert.equal(m._liveFrame,null);assert.equal(await pending,null);
  assert.equal((await m.getLiveContext()).frame,null);
});
test('J12 only successful tasks announce completion, process exit is not a task',()=>{
  const pushed=[];
  const env={mobileBridge:{reportLaptopActivity(){},pushTaskNotification:x=>pushed.push(x)}};
  vm.runInNewContext(section(read('source/electron/main.js'),'const completedScreenTasks','const origVoiceBetaOverlayEvent')+';this.emit=reportScreenEventToMobile',env);
  for(const status of ['done','error','stopped','error'])env.emit({event:'task_done',status,id:status},'computer');
  env.emit({event:'process_exit'},'computer');env.emit({event:'error',message:'failed'},'computer');
  assert.deepEqual(pushed.map(p=>p.kind),['task_done','task_error','task_stopped','task_error']);
  assert.equal(pushed.at(-1).message,'failed');
  assert.equal(pushed.filter(x=>x.speak).length,1);
});
test('J13 a missing, aborted or expired live turn frees its slot, never claims another',async()=>{
  const b=fixture();b.getOrganization=()=>null;
  b.getVoiceBetaManager=()=>({injectMobileMessage:async()=>({delivered:true})});
  await b._handleWsChat(()=>{},{text:'test'});
  const stale=b._pendingLiveMobileTurn.turnId;
  assert.equal((await b.handleVoiceBetaMobileReply({turnId:stale,text:''})).ok,false);
  assert.equal(b._pendingLiveMobileTurn,null);
  await b._handleWsChat(()=>{},{text:'another'});
  const pending=b._pendingLiveMobileTurn;
  assert.equal((await b.handleVoiceBetaMobileReply({turnId:stale,text:'late'})).ok,false);
  assert.equal(b._pendingLiveMobileTurn,pending);
  assert.equal(b.cancelLiveMobileTurn('timeout',pending.turnId),true);
  assert.equal(await b.selectDesktopChat('B',1),true);
});
test('J16 J17 full text and project tail survive regular routing with stable reply ID',async()=>{
  const b=fixture(),replies=[];
  const instructions='i'.repeat(11996)+'TAIL',excerpt='e'.repeat(3996)+'LAST';
  b.getOrganization=()=>({getProjectForChat:()=>({name:'Example',instructions,files:[{name:'readme',excerpt}]})});
  let called=0;
  b.getVoiceBetaManager=()=>({injectMobileMessage:async()=>{called++;return {delivered:true}}});
  const text='t'.repeat(8000);
  let received;
  b._runGeminiChat=async options=>{received=options;return {ok:true,text:'answer'}};
  await b._handleWsChat(x=>replies.push(x),{text});
  assert.equal(received.text,text);
  const prompt=b._buildJasmineSystemPrompt(received);
  assert.ok(prompt.includes(instructions)&&prompt.includes(excerpt));
  const last=(await b._readChatsList())[0].messages.at(-1);
  assert.equal(replies.find(x=>x.type==='chat_reply').messageId,last.id);
  b.getOrganization=()=>null;
  await b._handleWsChat(()=>{},{text});
  assert.equal(called,0);
});
test('J18 oversized and non UTF-8 text cannot silently enter the model',async()=>{
  const b=fixture();b._saveUploadedBuffer=async()=>null;
  for(const doc of [Buffer.alloc(24001,65),Buffer.from([255,254])]){
    const sent=[];
    await b._handleWsChat(x=>sent.push(x),{documentName:'doc.txt',documentBase64:doc.toString('base64')});
    assert.equal(sent[0].type,'chat_error');assert.match(sent[0].error,/24,000|UTF-8/);
  }
  assert.equal((await b._readChatsList())[0].messages.length,1);
});
function phoneEvents() {
  const output=[],states=[],spoken=[];
  const env={state:{pendingActions:new Map(),call:{},cfg:{}},clearTimeout(){},showReminder:t=>states.push(t),
    setTalkStatus(){},speakTextFallback:m=>spoken.push(m)};
  vm.runInNewContext(section(pwa,'function finishAction','function requestPcAction')+section(pwa,'function handleServerMessage','function applyVoiceProfile'),env);
  const add=id=>env.state.pendingActions.set(id,{resolve:x=>output.push(x)});
  return {env,add,output,states,spoken};
}
test('J19 successful actions, errors and disconnects resolve immediately by request ID',()=>{
  const {env,add,output}=phoneEvents();env.state.workspace={activeChatId:'A',revision:1};
  for(const id of ['req','bad','close','switch'])add(id);
  env.handleServerMessage({type:'pc_action_result',id:'switch',chatId:'B',ok:true});
  assert.equal(output.shift().chatId,'B');
  const send=msg=>env.handleServerMessage(msg);
  const block=section(read('source/electron/services/mobile-bridge.js'),"case 'pc_action': {",'default:');
  const line=block.split('\n').find(s=>s.includes('pc_action_result'));
  vm.runInNewContext(line,{send,msg:{id:'req',action:'toggle_task'},result:{id:'task',ok:true}});
  env.handleServerMessage({type:'error',id:'bad',error:'failed'});
  env.disconnectActions();
  assert.equal(output[0].itemId,'task');assert.equal(output[0].id,'req');
  assert.deepEqual(output.map(x=>x.ok),[true,false,false]);assert.equal(env.state.pendingActions.size,0);
});
test('J20 failed writes and edits while saving retain all three form drafts',async()=>{
  const els={selectRemDelay:{value:300}},handlers={},buttons={};
  const fields={note:'inputNewNote',task:'inputNewTask',reminder:'inputRemTitle'};
  for(const [name,field] of Object.entries(fields)){
    buttons[name]={disabled:false};
    els['add'+name[0].toUpperCase()+name.slice(1)+'Form']={
      querySelector:()=>buttons[name],addEventListener:(_,fn)=>{handlers[name]=fn}};
    els[field]={value:'draft'};
    els[name+'Error']={getClientRects:()=>[]};
  }
  const env={els,refreshOrg(){}};
  vm.runInNewContext(section(pwa,'function setControlError','async function refreshOrg')+
    section(pwa,'bindDraftForm(els.addNoteForm','els.inputFileUpload.addEventListener'),env);
  for(const [name,field] of Object.entries(fields)){
    const input=els[field],error=els[name+'Error'];
    const submit=()=>handlers[name]({preventDefault(){}});
    env.requestPcAction=async()=>({ok:false,error:'offline'});
    await submit();
    assert.equal(input.value,'draft');assert.equal(error.textContent,'offline');assert.equal(error.hidden,false);
    let requests=0;
    env.requestPcAction=async(action,payload)=>{
      assert.equal(action,'add_'+name);
      assert.equal(payload.text??payload.title,input.value.trim());
      if(name==='reminder')assert.equal(payload.delaySeconds,300);
      requests++;return {ok:true};
    };
    const saving=submit();assert.equal(buttons[name].disabled,true);
    const duplicate=submit();input.value='new';await Promise.all([saving,duplicate]);
    assert.equal(requests,1);assert.equal(input.value,'new');assert.equal(error.hidden,true);
    await submit();assert.equal(input.value,'');assert.equal(buttons[name].disabled,false);
  }
});
test('J21 duplicate reminders show once, auto-speak respects preferences',()=>{
  const {env,states,spoken}=phoneEvents();
  for(const id of ['1','1','2']){
    if(id==='2')env.state.cfg.autoSpeak=false;
    env.handleServerMessage({type:'reminder',message:'sample',item:{id},speak:true});
  }
  assert.equal(states.length,2);assert.deepEqual(spoken,['sample']);
});
function temp(t){
  const dir=fs.mkdtempDisposableSync(path.join(require('node:os').tmpdir(),'jasmine-audit-'));
  t.after(()=>dir.remove());return dir.path;
}
test('J22 J24 aliases merge consistently, invalid or empty mutation filters fail closed',t=>{
  const root=temp(t);
  const {LocalNotesTasksStore}=require('../source/electron/services/notes-tasks-store');
  const s=new LocalNotesTasksStore({paths:{getNotesPath:()=>path.join(root,'notes.json'),getTasksPath:()=>path.join(root,'tasks.json')}});
  for(const table of ['notes','tasks']){
    const filters=[{type:'eq',column:'id',value:'a'}];
    const q=(op,payload,f=filters)=>s.query({table,op,payload,filters:f,singleRow:true});
    assert.equal(q('insert',{id:'a',title:'before',body:'initial',completed:true},[]).error,null);
    const edit=q('update',{status:'open',content:'change',text:'after'});
    if(table==='tasks'){assert.equal(edit.data.completed,false);assert.equal(edit.data.completed_at,null);assert.equal(edit.data.title,'after');
      assert.equal(q('upsert',{id:'a',completed:true},[]).data.status,'done')}
    else assert.equal(edit.data.body,'change');
    for(const f of [[],null,[{type:'neq',column:'id',value:'x'}],[{type:'is',column:'missing',value:null}],[{}]]){
      assert.ok(q('delete',{},f).error);assert.ok(q('update',{title:'bad'},f).error);
    }
    assert.equal(q('select').data.id,'a');
  }
});
test('J23 invalid calendar rollovers and near weekday names are rejected',()=>{
  const {parseWhen}=require('../source/electron/services/memory/timefmt');
  const now=new Date(2026,0,1).getTime();
  for(const text of ['2026-02-29','2026-04-31','money','sundayish','2026-13-01'])assert.equal(parseWhen(text,now),null);
  assert.ok(parseWhen('2028-02-29',now)); assert.ok(parseWhen('Monday 5pm',now));
});
test('J31 numeric and ISO timestamps sort together without clock jitter',()=>{
  const a=row('A'),b=fixture();
  a.messages=[{id:'b',text:'after',timestamp:2000},{id:'a',text:'before',timestamp:new Date(1000).toISOString()}];
  assert.deepEqual(b._buildUnifiedMessages([a]).map(m=>m.ts),[1000,2000]);
});
test('J32 repeated words keep distinct audio by stable message ID',()=>{
  const env={state:{localMessages:['a','b'].map(id=>({id,text:'yes',hasAudio:true,audioBase64:id}))},renderChatFeed(){}};
  vm.runInNewContext(section(pwa,'function mergeSyncedHistory','function appendLocalMessage'),env);
  env.mergeSyncedHistory(['b','a','c'].map(id=>({sender:'ai',id,text:'yes'})));
  assert.deepEqual(Array.from(env.state.localMessages,m=>m.audioBase64),['b','a','']);
});
test('J33 safe integer products keep their last digit',()=>{
  assert.equal(require('../source/dist/local-recovery').localReply('90000001 * 90000001'),'8100000180000001');
});
test('J34 search includes fallback content and response steps only',()=>{
  const env={searchText:s=>s.toLowerCase()};
  const code=read('source/dist/sidebar.js');
  vm.runInNewContext(section(code,'function findMessageMatch','\n }')+'\n }',env);
  const find=m=>env.findMessageMatch({messages:[m]},'example');
  assert.ok(find({text:' ',content:'Example'}));assert.ok(find({steps:[{type:'response',content:'Example'}]}));
  assert.equal(find({isHidden:true,text:'Example'}),'');assert.equal(find({steps:[{type:'thought',content:'Example'}]}),'');
});
test('J36 cache activation preserves unrelated stores, failed install never activates',async()=>{
  const hooks={},removed=[];let activated=false,work;
  const env={self:{addEventListener:(k,f)=>{hooks[k]=f},clients:{claim(){}},skipWaiting(){activated=true}},
    caches:{keys:async()=>['other','jasmine-remote-shell-v6','jasmine-remote-shell-v7','jasmine-remote-shell-v8','jasmine-remote-shell-v9'],delete:key=>removed.push(key),
      open:async()=>({addAll:async()=>{throw Error('missing asset')}})}};
  vm.runInNewContext(read('source/electron/pwa/sw.js'),env);
  const event={waitUntil:p=>{work=p}};
  hooks.install(event);await assert.rejects(work,/missing asset/);assert.equal(activated,false);
  hooks.activate(event);await work;assert.deepEqual(removed,['jasmine-remote-shell-v6','jasmine-remote-shell-v7','jasmine-remote-shell-v8']);
});

