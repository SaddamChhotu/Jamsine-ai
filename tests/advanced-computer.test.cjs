'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

function session(electron = {}) {
  const mod = { exports: {} };
  const source = readFileSync(require.resolve('../source/electron/services/computer-manager'), 'utf8');
  runInNewContext(source, { module: mod, console, process: { env: {} }, setTimeout, clearTimeout,
    require: name => name === 'electron' ? electron : name === './computer-runtime' ? {} : name.endsWith('chat-context-helpers') ? require('../source/dist/chat-context-helpers') : require(name) });
  const m = new mod.exports.ComputerManager();
  m.child = {};
  m.current = { id: 'session', status: 'running', step: 0 };
  const events = [];
  m._broadcast = event => events.push(event);
  const send = (event, fields={}) => m._onLine(m.child, JSON.stringify({event,id:'session',...fields}));
  const finish = (extra={}) => {
    send('task_done', { status:'done', summary:'Task completed', verified:1, attempted:1, ...extra });
    return m.getResult('session');
  };
  return {m,send,events,finish, pointerRequest:mod.exports.pointerRequest};
}

test('#41 stale events do not clear the current owner, and Stop wins over delayed success', () => {
  const {m,send,finish,events}=session();
  send('task_done',{id:'old',status:'done'});
  assert.equal(m.current.id,'session');
  assert.equal(m.getResult('old'),null);
  send('step',{step:1});
  send('action_verified',{verified:1});
  send('stopping');
  send('step',{step:2});
  assert.equal(m.current.status,'stopping');
  assert.equal(finish().status,'stopped');
  assert.equal(events.at(-1).status,'stopped');
  send('task_done',{status:'done'});
  assert.equal(m.getResult('session').status,'stopped');
});

test('#41 missing proof, skipped verification numbers or partial counts are incomplete', () => {
  for (const [proof,attempted] of [[0,1],[2,1],[1,2]]) {
    const {send,finish}=session();
    send('step',{step:1});
    send('action_verified',{verified:proof});
    const result=finish({attempted});
    assert.equal(result.status,'unverified');
    assert.doesNotMatch(result.summary,/completed/);
  }
});

test('#41 two verified actions can complete in order', () => {
  const {send,finish}=session();
  for (let i=1;i<=2;i++) {
    send('step',{step:i});
    send('action_verified',{verified:i});
  }
  assert.equal(finish({attempted:2,verified:2}).status,'done');
});

test('#41 voice HUD preserves incomplete states and fails closed on unknown status', () => {
  const mod = { exports: {} };
  const source = readFileSync(require.resolve('../source/electron/services/voice-beta-manager'), 'utf8');
  runInNewContext(source, {module:mod, process:{env:{}}, console, __dirname,
    require: name => name.startsWith('.') ? {} : require(name)});
  const ended = [];
  for (const status of ['failed','unverified','interrupted','stopped','unknown','done']) {
    mod.exports.VoiceBetaManager.prototype._onScreen.call({_screen:{token:null},_endScreen: value => ended.push(value)},
      { phase:'end', status });
  }
  assert.deepEqual(ended,['failed','unverified','interrupted','stopped','unverified','done']);
});

test('#25 verified screen actions cannot certify a requested batch of output files', () => {
  const {m,send,finish}=session();
  m.current.outputCount=10;
  m.current.plan=['10 files','check results'];
  send('step',{step:1});
  send('action_verified',{verified:1});
  const result=finish();
  assert.equal(result.status,'unverified');
  assert.match(result.summary,/10 .*बाकी/);
  assert.equal(result.plan.length,2);
  assert.equal(result.notes.length,0);
});

test('S3 local Stop drops late progress including task_starting, even before stop acknowledgement', t => {
  const {m,send,events,finish}=session();
  m.current.dispatchedAt=1;
  m.current.status='starting';
  const sent=[];
  m._send=msg=>sent.push(msg.cmd);
  t.after(()=>clearTimeout(m._stopTimer));
  assert.equal(m.stop('session').ok,true);
  for(const event of ['task_started','step','task_starting','action_verified']){
    send(event,{step:1,verified:1,thought:'late'});
    assert.equal(m.current.status,'stopping');
    assert.equal(m.current.step,0);
  }
  assert.deepEqual(events.map(e=>e.event),['stopping']);
  assert.deepEqual(sent,['stop']);
  assert.equal(finish().status,'stopped');
  send('task_starting');
  assert.equal(events.at(-1).event,'task_done');
});

test('Repeated Stop is idempotent and cannot mask a failed input release', t => {
  const {m,finish} = session();
  m.current.dispatchedAt = 1;
  const sent = [];
  m._send = msg => sent.push(msg);
  t.after(()=>clearTimeout(m._stopTimer));
  m.stop('session');
  m.stop('session');
  assert.deepEqual(sent.map(msg => ({...msg})),[{cmd:'stop',id:'session'}]);
  const result = finish({releaseFailed:true});
  assert.equal(result.status,'stopped');
  assert.match(result.summary,/release/i);
  assert.equal(result.notes.length,0);
});

test('S3 HUD freezes on Stop and cannot be revived after a terminal result',()=>{
  const {ComputerOverlay}=require('../source/electron/services/computer-overlay');
  const hud=new ComputerOverlay({runtime:{},spawnProcess:()=>assert.fail('no child')});
  hud._ensureProcess=hud._push=hud._scheduleHide=()=>{};
  const send=(event,fields={})=>hud.event({event,id:'one',...fields});
  send('task_queued');
  send('stopping');
  const snapshot=hud.getState();
  for(const event of ['task_started','step','action_verified','task_starting'])
    send(event,{step:1,verified:1,thought:'late'});
  assert.deepEqual(hud.getState(),snapshot);
  send('task_done',{status:'stopped'});
  const done=hud.getState();
  for(const event of ['step','task_started','task_done','stopping'])send(event,{status:'done'});
  assert.deepEqual(hud.getState(),done);
  send('task_queued',{id:'two'});
  send('stopping');
  send('step',{id:undefined,step:99});
  assert.equal(hud.state.phase,'starting');
  send('task_started',{id:'two'});
  assert.equal(hud.state.phase,'running');
});

test('S3 emergency shortcut requests Stop once and ignores late input progress', t => {
  let shortcut, callback, released;
  const globalShortcut = {
    register(key, fn) { shortcut = key; callback = fn; return true; },
    unregister(key) { released = key; },
  };
  const {m, send, finish} = session({globalShortcut});
  t.after(() => clearTimeout(m._stopTimer));
  m.current.dispatchedAt = 1;
  const sent = [];
  m._send = msg => sent.push([msg.cmd, msg.id]);
  m._registerShortcut();
  assert.equal(shortcut, 'Control+Alt+Escape');
  callback();
  send('task_started');
  send('step', {step: 2});
  assert.equal(m.current.status, 'stopping');
  assert.equal(m.current.step, 0);
  assert.deepEqual(sent, [['stop','session']]);
  assert.equal(finish().status, 'stopped');
  assert.equal(released, shortcut);
});

test('S3 click feedback stays local and is single use for the active step',()=>{
  const {ComputerOverlay}=require('../source/electron/services/computer-overlay');
  const {m,send,events,finish}=session();
  const hud=new ComputerOverlay({runtime:{},spawnProcess:()=>assert.fail('no spawn')});
  const sent=[];
  hud._ensureProcess=hud._push=hud._scheduleHide=()=>{};
  hud.ready=true;
  hud._send=msg=>sent.push(msg);
  m.setOverlay(hud);
  m.current.overlay=true;
  m._broadcast=ev=>{events.push(ev);hud.event(ev)};
  m._broadcast({event:'task_queued',id:'session'});
  send('task_started'); send('step',{step:1});
  const click={step:1,x:42,y:27,at:Date.now()};
  for (const bad of [{id:'old'},{step:0},{step:2},{x:-2},{at:1},{y:1.5}])
    send('cursor_click',{...click,...bad});
  assert.equal(sent.length,0);
  send('cursor_click',click);
  send('cursor_click',click);
  assert.equal(sent.length,1);
  assert.equal(sent[0].cmd,'cursor_click');
  assert.equal(sent[0].id,'session');
  assert.equal(events.some(e=>e.event==='cursor_click'),false);
  send('step',{step:2});
  send('step',{step:1});
  send('cursor_click',click);
  assert.equal(m.current.step,2);
  send('stopping');
  send('cursor_click',{...click,step:2});
  finish();
  send('cursor_click',{...click,step:2});
  assert.equal(sent.length,1);
});

function spoken(voice,text){
  const id=require('node:crypto').randomBytes(16).toString('hex'),at=Math.max(Date.now(),(voice._lastClassicAt||0)+1);
  voice._classicLive=true;
  const {epoch}=voice.classicTurn({op:'transport',fresh:true},()=>true);
  assert.ok(voice.classicTurn({op:'begin',id,at,epoch},()=>true).ok);
  assert.ok(voice.classicTurn({op:'authorize',id,at,text,finished:true,call:{name:'agent_task',args:{task:text}}}).ok);
  return voice.workTask({desk:'test',text,turnId:id});
}

function voiceRoutes(pointerRequest){
  const mod={exports:{}};
  const source=readFileSync(require.resolve('../source/electron/services/voice-beta-manager'),'utf8');
  runInNewContext(source,{module:mod,process:{env:{}},console,__dirname,
    require:name=>name.endsWith('chat-context-helpers')?require('../source/dist/chat-context-helpers'):name==='./computer-manager'?{pointerRequest}:name.startsWith('.')?{}:require(name)});
  return Object.create(mod.exports.VoiceBetaManager.prototype);
}

test('Text routes only explicit local moves, not advice, history or model commands',async()=>{
  const {pointerRequest}=session();
  for(const q of ['move my mouse','mouse move karo','माउस चलाओ','/pointer click "Mock" 30 20',
    '/pointer move "Mock" -1 16','/pointer move "Mock" 21.1 5','/pointer move "Mock" 2 4 then type'])
    assert.equal(pointerRequest(q)?.help,true,q);
  assert.equal(pointerRequest('Explain how to move the mouse'),null);
  const point=pointerRequest('/pointer move "Sample window" 51 82');
  assert.deepEqual({...point},{title:'Sample window',x:51,y:82});
  const voice=voiceRoutes(pointerRequest);
  voice._read=()=>({screen:'off'});
  voice._ensureEngine=()=>assert.fail('no start');
  const result=await spoken(voice,'move the mouse');
  assert.equal(result.code,'pointer_unavailable');
});

test('manual Text uses confirmation + current access and Emergency Stop epoch before queue',async()=>{
  const src=readFileSync(require.resolve('../source/electron/main'),'utf8');
  const code=src.slice(src.indexOf('  let pendingPointer = null;'),src.indexOf("  ipcMain.handle('chat:auto-title'"));
  const routes={},win={isDestroyed:()=>false,isFocused:()=>true,webContents:{mainFrame:{}}};
  let answer=0,epoch=0,stop=false,queued=0,chats=0,cb;
  const mgr={onEvent:f=>{cb=f;return ()=>{cb=null;};},runTask:async(opts,p)=>{
    assert.equal(opts.overlay,true);assert.equal(p.x,52);queued++;
    cb({event:'task_queued',source:opts.source,id:'a'});
    cb({event:'task_done',id:'a',status:'unverified'});return {ok:true};
  }};
  runInNewContext(code,{ipcMain:{handle:(k,f)=>{routes[k]=f;}},getMainWindow:()=>win,
    googleAuth:{isSignedIn:()=>true},faceLockManager:{isLocked:()=>false},computerManager:mgr,
    emergencyStop:{get stopEpoch(){return epoch;},canProceed:v=>v===epoch},
    dialog:{showMessageBox:async(_,opts)=>{assert.equal(opts.defaultId,0);if(stop)epoch++;return {response:answer};}},
    voiceBetaManager:null,pointerRequest:session().pointerRequest,desktopTextChat:{sendStreaming:()=>++chats}});
  const send=prompt=>routes['chat:send-text']({sender:win.webContents,senderFrame:win.webContents.mainFrame},{prompt});
  await send('move mouse');const cmd='/pointer move "Window" 52 80';
  await send(cmd);answer=1;stop=true;await send(cmd);assert.equal(queued,0);
  stop=false;const end=await send(cmd);assert.equal(queued,1);assert.match(end.text,/पुष्टि नहीं/);
  assert.equal(chats,0);await send('describe a mouse');assert.equal(chats,1);
});

test('voice run token and active step isolate movement, late ends and Stop',()=>{
  const v=voiceRoutes(),log=[];v._screenRuns=0;v._overlayEvent=e=>log.push(e);
  const send=(phase,run='new',step=1)=>v._onScreen({phase,run,step,x:3,y:4,at:Date.now()});
  send('start','old');send('step','old');send('start');send('step');
  send('cursor_move','old');send('end','old');send('cursor_move','new',2);send('cursor_move');
  v._endScreen('stopped');send('cursor_move');send('cursor_click');
  assert.deepEqual(log.filter(e=>e.event.startsWith('cursor_')).map(e=>e.id),['beta-2']);
});

test('S3 cursor: actual move then click, no replay after Stop or HUD failure',()=>{
  const {ComputerOverlay}=require('../source/electron/services/computer-overlay');
  const {m,send,finish}=session();const sent=[],stopped=[];
  const hud=new ComputerOverlay({runtime:{},onStop:id=>stopped.push(id)});
  hud._ensureProcess=hud._push=hud._scheduleHide=()=>{};
  hud.ready=true;hud.child={};hud._send=msg=>sent.push(msg.cmd);
  m.setOverlay(hud);m.current.overlay=true;m._broadcast=ev=>hud.event(ev);
  hud.event({event:'task_queued',id:'session'});send('task_started');send('step',{step:1});
  const data={step:1,x:25,y:10,at:Date.now()};
  send('cursor_move',{...data,at:0});send('cursor_move',data);send('cursor_move',data);
  send('cursor_click',data);send('cursor_move',data);send('step',{step:2});
  hud._onExit(hud.child,'mock failure');
  assert.deepEqual(stopped,['session']);send('stopping');send('cursor_move',{...data,step:2});finish();
  assert.deepEqual(sent,['cursor_move','cursor_click']);
});

test('Classic agent_task gates a bare command and passes targeted work only to configured screen engine',async()=>{
  const {m,pointerRequest}=session();
  const voice=voiceRoutes(pointerRequest),calls=[];
  let aim='off';
  Object.assign(voice,{_read:()=>({screen:'claude'}),_workRoute:()=>({ok:true,mode:'local'}),
    _cancelIdleStop:()=>{},_ensureEngine:async()=>{},_enginePayload:()=>({screen:{aim}}),
    _agentPayload:()=>null,_workTasks:new Map(),_pushMouse:async()=>{},
    _request:async(_,path,payload)=>{calls.push([path,payload.text]);return {status:200,data:{ok:true}};}});
  const move=text=>spoken(voice,text);
  assert.equal((await move('mouse move karo')).code,'pointer_target_required');
  assert.equal((await move('move mouse to Sample')).code,'pointer_unavailable');
  assert.equal((await m.runTask({task:'move mouse',pointer:{title:'ignored'}})).code,'manual_pointer_required');
  assert.deepEqual(calls,[]);
  aim='claude';
  assert.equal((await move('move mouse to Sample')).ok,true);
  assert.equal((await move('open an app')).ok,true);
  assert.deepEqual(calls,[['/work/task','move mouse to Sample'],['/work/task','open an app']]);
});

test('S3 manual dispatch needs a current visible HUD, an emergency shortcut and unexpired approval',()=>{
  for (const failure of ['hidden','expired','shortcut','none']) {
    const {m}=session();let calls=0;
    m.current.status='starting';m.current.pointer={expires:Date.now()+(failure==='expired'?0:30000)};
    m._overlay={ready:true,visibleId:failure==='hidden'?'old':'session'};
    m._shortcutOn=failure!=='shortcut';m._armStartTimer=()=>{};
    m._send=msg=>{calls++;assert.ok(msg.pointer);return true;};
    m._dispatch();m._dispatch();
    assert.equal(calls, failure==='none'?1:0);
    m.current=null;
  }
});

test('S3 manager blocks display-only prompts and unbound voice before reaching the worker',async()=>{
  const {m}=session();
  m._send=()=>assert.fail('S3 dispatch');
  for(const task of require('./guide-intent.json').guide)
    assert.equal((await m.runTask({task,source:'text'})).code,'guide_local_only',task);
  for(const source of ['voice','classic','live'])
    assert.equal((await m.runTask({task:'open Calculator',source})).code,'unconfirmed_turn');
  assert.equal((await m.runTask({task:'open Calculator',source:'text'})).error,'busy');
});

test('S3 no automatic replay after missing acknowledgement or uncertain write',()=>{
  for(const reason of ['start timeout','busy','not delivered']){
    const {m,events}=session();
    Object.assign(m.current,{status:'starting',dispatchedAt:1});
    m._ensureProcess=()=>assert.fail('automatic replay');
    m._retryOrFinish(reason);
    assert.equal(m.getResult('session').status,'unverified');
    assert.equal(events.at(-1).event,'task_done');
  }
});
test('S3 pre-write closed pipe can retry once but a throw after write cannot replay',()=>{
  const {m}=session();
  m.current.status='starting';
  m.child.stdin={writable:false};
  const msg={cmd:'run',id:'session'};
  assert.equal(m._send(msg),false);
  let attempts=0;
  m._ensureProcess=()=>attempts++;
  m._retryOrFinish('not delivered');
  assert.equal(attempts,1);
  assert.equal(m.current.notWritten,undefined);
  m.child.stdin={writable:true,write(){throw Error('uncertain delivery')}};
  assert.equal(m._send(msg),false);
  m._retryOrFinish('not delivered');
  assert.equal(m.getResult('session').status,'unverified');
  assert.equal(attempts,1);
});
test('S3 stale child errors cannot interrupt a replacement, and Stop survives late busy/error and exit',()=>{
  const {m,send,events}=session();
  m._currentOwner=m.child;
  m.current.step=2;
  m._scheduleRestart=m._startLater=()=>{};
  m._killChild=()=>assert.fail('late busy killed child');
  send('error',{id:'old',message:'busy'});
  assert.equal(events.length,0);
  send('stopping');
  send('error',{message:'busy'});
  send('error',{message:'task is empty'});
  assert.equal(m.current.status,'stopping');
  m._onExit(m.child,1,null);
  assert.equal(m.getResult('session').status,'stopped');
  assert.equal(m.getResult('session').steps,2);
  assert.equal(events.filter(e=>e.event==='task_done').length,1);
});
