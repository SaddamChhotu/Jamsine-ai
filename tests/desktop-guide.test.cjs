'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const {DesktopGuide,parseGuide}=require('../source/electron/services/computer-overlay');
const source=readFileSync(require.resolve('../source/electron/main'),'utf8');
const code=source.slice(source.indexOf('  let pendingPointer = null;'),source.indexOf("  ipcMain.handle('chat:auto-title'"));

test('planner guide is read only, cancellation is scoped and resume uses fresh observation',async()=>{
  const h=harness(),id='plan-'+ 'a'.repeat(36),other='plan-'+ 'b'.repeat(36);
  const show={plannerGuide:'show'},cancel={plannerGuide:'cancel'};
  assert.equal((await h.send(id,{...show,prompt:'send it'})).ok,false);
  assert.equal((await h.send('bad',show)).ok,false);
  const first=h.send(id,show);
  assert.equal(h.jobs.length,1);
  assert.equal((await h.send(other,cancel)).ok,false);
  assert.equal((await h.send(other,show)).ok,false);
  assert.equal((await h.send(id,cancel)).ok,true);
  h.complete(h.jobs[0],'shown');
  assert.equal((await first).guideShown,false);
  const next=h.send(other,show);
  assert.equal(h.jobs.length,2);
  assert.equal((await h.send(id,cancel)).ok,false);
  h.complete(h.jobs[1],'shown');
  assert.equal((await next).guideShown,true);
  h.busy();
  assert.equal((await h.send(id,show)).ok,false);
});
function harness(){
  let busy=false,epoch=1,online=0;
  const jobs=[],routes={};
  const win=Object.assign(new EventEmitter(),{
    webContents:Object.assign(new EventEmitter(),{mainFrame:{}}),
    isVisible:()=>true,isMinimized:()=>false,isFocused:()=>true,isDestroyed:()=>false
  });
  const sender={sender:win.webContents,senderFrame:win.webContents.mainFrame};
  const guide=new DesktopGuide({runtime:{resolvePython:()=>'/local/python',resolveRunnerScript:()=>'/local/runner.py'},
    spawnProcess(exe,args,opts){
      assert.equal(exe,'/local/python');
      assert.ok(args.at(-1).endsWith('desktop_guide.py'));
      assert.ok(!args.join(' ').includes('Sample'));
      assert.equal(opts.windowsHide,true);
      const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough()});
      child.style=opts.env?.JASMINE_GUIDE_STYLE;
      jobs.push(child);return child;
    }});
  const voice=makeVoice();
  const mgr={guide,get current(){return busy;},runTask(){assert.fail('Action dispatched');}};
  runInNewContext(code,{ipcMain:{handle:(k,f)=>{routes[k]=f;}},getMainWindow:()=>win,
    googleAuth:{isSignedIn:()=>true},faceLockManager:{isLocked:()=>false},computerManager:mgr,
    emergencyStop:{get stopEpoch(){return epoch;},canProceed:v=>v===epoch},voiceBetaManager:voice,
    pointerRequest:s=>{assert.equal(s,'ordinary');return null;},
    desktopTextChat:{sendStreaming:()=>++online,abort:()=>assert.fail('wrong abort')}});
  const send=(id='g',payload={},from=sender)=>routes['chat:send-text'](from,
    {guideManual:true,prompt:'/guide "Window" "Sample"',requestId:id,history:['private'],...payload});
  const complete=(job,status,rc=0)=>{job.stdout.write(status);job.emit('close',rc);};
  return {voice,guide,win,jobs,routes,send,complete,sender,busy:()=>busy=true,emergency:()=>epoch++};
}

test('Only exact explicit two-name commands, never text advice or coordinates',()=>{
  for (const start of ['/guide','sirf dekho','point karo','सिर्फ़ देखो','सिर्फ देखो','पॉइंट करो'])
    assert.deepEqual(parseGuide(start+' "परीक्षण" "OK"'),{title:'परीक्षण',name:'OK'});
  for(const bad of ['/guide','/guide 11 12','/guide "A" "B" then click','/guide "a" ""',
    '/guide "abc" "b\nx"','point karo "X" " "']) assert.equal(parseGuide(bad).invalid,true);
  assert.equal(parseGuide('tell me about /guide "X" "Y"'),null);
  assert.equal(parseGuide('/pointer move "Sample" 1 2'),null);
});

test('Trusted local Text alone reaches the isolated guide. No history, model, pointer or action',async()=>{
  const {jobs,send,complete,sender}=harness();
  assert.equal((await send('x',{}, {...sender,senderFrame:{}})).ok,false);
  for (const p of [{attachments:[{}]},{guideManual:false},{prompt:'/guide "partial"'}])
    assert.equal((await send('x',p)).localOnly,true);
  assert.equal(jobs.length,0);
  const reply=send();
  assert.deepEqual(JSON.parse(jobs[0].stdin.read().toString()),{title:'Window',name:'Sample',owner:process.pid});
  complete(jobs[0],'shown\n');
  assert.match((await reply).text,/पाँच सेकंड/);
  assert.equal(await send('txt',{prompt:'ordinary'}),1);
});

test('Guide styles are local presets, never free text, commands or renderer options',async()=>{
  for(const mode of ['pointer','outline','note','smart']){
    const h=harness(), prompt='/guide '+(mode==='smart'?'':mode+' ')+'"Window" "Sample"';
    const reply=h.send('g',{prompt,style:'click',x:9,note:'fake'});
    assert.equal(h.jobs[0].style,mode);
    assert.deepEqual(JSON.parse(h.jobs[0].stdin.read()),{title:'Window',name:'Sample',owner:process.pid});
    h.complete(h.jobs[0],'shown');
    assert.match((await reply).text,/पाँच सेकंड/);
  }
  for(const prompt of ['/guide draw "X" "Y"','/guide note "X" "Y" "Click here"',
    '/guide outline "X" "Y" then press','/guide pointer 55 88']){
    const h=harness();
    assert.ok((await h.send('bad',{prompt})).localOnly);
    assert.equal(h.jobs.length,0);
  }
});

test('Fresh session wins over late events. Scoped Stop, hide, blur, navigation and new task revoke',async()=>{
  for(const signal of ['abort','hide','blur','key','nav','new','command','emergency','busy']){
    const h=harness(),old=h.send();
    assert.equal(h.guide.stop('wrong'),false);
    if(signal==='abort') assert.ok((await h.routes['chat:abort-text']({}, {requestId:'g'})).aborted);
    else if(signal==='new') {
      const next=h.send('next');
      h.complete(h.jobs[0],'shown');
      assert.equal(h.guide.active.id,'next');
      h.complete(h.jobs[1],'ambiguous');
      assert.match((await next).text,/एक से ज़्यादा/);
    } else if(signal==='command') await h.send('h',{prompt:'/guide hide'});
    else if(signal==='key') h.win.webContents.emit('before-input-event',{}, {type:'keyDown',key:'Escape'});
    else if(signal==='nav') h.win.webContents.emit('did-start-navigation');
    else if(signal==='busy'||signal==='emergency'){
      h[signal]();await new Promise(resolve=>setTimeout(resolve,125));
    } else h.win.emit(signal);
    assert.ok(h.jobs[0].stdin.destroyed,signal);
    if(signal!=='new') h.complete(h.jobs[0],'shown');
    assert.match((await old).text,/रोक/);
    assert.equal(h.guide.active,null);
    assert.equal(h.win.listenerCount('blur'),0);
  }
});

test('Unavailable, missing, stale and crashed providers cannot claim a target',async()=>{
  for(const [status,rc] of [['missing',0],['stale',0],['shown',1],['unexpected',0],['shown\nshown',0]]){
    const h=harness(),reply=h.send();
    h.complete(h.jobs[0],status,rc);
    assert.doesNotMatch((await reply).text,/पाँच सेकंड/);
  }
  const h=harness();h.busy();await h.send();assert.equal(h.jobs.length,0);
});

test('Computer Stop reaches Guide without dispatching input',()=>{
  const mod={exports:{}};
  const manager=readFileSync(require.resolve('../source/electron/services/computer-manager'),'utf8');
  runInNewContext(manager,{module:mod,console,process:{env:{}},require:k=>
    k==='electron'||k==='./computer-runtime'?{}:require(k)});
  let stopped=0;
  const m=new mod.exports.ComputerManager();
  m.guide={stop:()=>++stopped};
  m._send=()=>assert.fail('no action or agent');
  assert.ok(m.stop().ok);assert.equal(stopped,1);
});
const {parseVoiceGuide}=require('../source/electron/services/computer-overlay');
const bundle=readFileSync(require.resolve('../source/dist/assets/index-DvzbtQSu.js'),'utf8');
const classicCode=bundle.slice(bundle.indexOf('function __classicGuide('),bundle.indexOf('let __voiceRevision='));
const voiceId='aa'.repeat(16);
const openEpoch=h=>h.routes['voice-beta:guide'](h.sender,{lane:'classic',op:'transport',fresh:true}).epoch;
const voiceBegin=(h,lane='live',id=voiceId,at=Date.now())=>
  h.routes['voice-beta:guide'](h.sender,{lane,id,at,op:'begin',epoch:lane==='classic'?openEpoch(h):undefined});
const voiceCommit=(h,text,lane='live',id=voiceId)=>
  h.routes['voice-beta:guide'](h.sender,{lane,id,op:'commit',text});

test('Spoken guides require an explicit cue and a single exact target',()=>{
  for (const phrase of ['सिर्फ़ देखो कैलकुलेटर में सात।','sirf dekho Calculator Seven',
      'Calculator में ७ पर पॉइंट करो','point karo calculator mein seven button'])
    assert.deepEqual(parseVoiceGuide(phrase),{title:'Calculator',name:'Seven'});
  assert.deepEqual(parseVoiceGuide('Calculator में Eight पर point करो'),{title:'Calculator',name:'Eight'});
  assert.deepEqual(parseVoiceGuide('point karo "Sample App" "Test"'),{title:'Sample App',name:'Test'});
  assert.deepEqual(parseVoiceGuide('sirf dekho Sample App mein Test'),{title:'Sample App',name:'Test'});
  for(const text of ['Calculator Seven','point karo','click Calculator Eight','sirf dekho Calculator Seven and Eight',
      'sirf dekho Calculator mein Seven then click','point karo 300 400','/guide "X" "Y" click','not point karo Calculator Seven'])
    assert.ok(parseVoiceGuide(text).invalid);
});

test('Explicit control-first requests keep the correct window across Text, Classic and Live',async()=>{
  for(const prompt of ['point to the Seven button in Calculator','Show me the Seven button in Calculator.',
    'Where can I find the Seven button in Calculator?', 'Calculator में सात बटन दिखाओ',
    'Calculator mein Seven button dikhao']) for(const lane of ['text','classic','live']){
    const h=harness();
    if(lane!=='text')assert.ok(voiceBegin(h,lane).ok);
    const reply=lane==='text'?h.send('one',{prompt}):voiceCommit(h,prompt,lane);
    assert.equal(h.jobs.length,1,lane+' '+prompt);
    assert.deepEqual(JSON.parse(h.jobs[0].stdin.read()),{title:'Calculator',name:'Seven',owner:process.pid});
    h.complete(h.jobs[0],'shown');
    assert.equal((await reply).localOnly,true);
  }
  for(const prompt of ['point to Seven in Calculator','point to Seven or Eight button in Calculator',
    'show me the Seven button in Calculator then click','Calculator में सात या आठ बटन दिखाओ',
    'point to Seven button in Calculator in Notepad']){
    assert.ok(parseVoiceGuide(prompt).invalid,prompt);
    const h=harness();
    assert.equal((await h.send('bad',{prompt})).localOnly,true);
    assert.equal(h.jobs.length,0);
  }
});

test('Live after owner gate and Classic both share the exact Text helper, no actions or fallback',async()=>{
  for(const lane of ['live','classic']) for (const status of ['shown','ambiguous','missing','stale','unsafe']){
    const h=harness();
    assert.ok(voiceBegin(h,lane).ok);
    const result=voiceCommit(h,'सिर्फ देखो Calculator में Eight',lane);
    assert.equal(h.jobs.length,1);
    assert.deepEqual(JSON.parse(h.jobs[0].stdin.read()),{title:'Calculator',name:'Eight',owner:process.pid});
    h.complete(h.jobs[0],status);
    const reply=await result;
    assert.equal(reply.localOnly,true);
    assert.equal(reply.text.includes('पाँच सेकंड'),status==='shown');
    await voiceCommit(h,'point karo Calculator Seven',lane);
    assert.equal(h.jobs.length,1);
  }
});

test('No session, fake frame, busy, expiry, replays and cancellation cannot revive a voice guide',async()=>{
  for(const signal of ['wrong','busy','expiry','untrusted','stop','hide','esc','new','emergency','ended','ordinary','action']){
    const h=harness(),at=Date.now();
    if(signal==='busy')h.busy();
    const packet={lane:'live',op:'begin',id:voiceId,at:signal==='expiry'?at-5000:at};
    const begin=h.routes['voice-beta:guide'];
    begin(signal==='untrusted'?{...h.sender,senderFrame:{}}:h.sender,packet);
    if(signal==='stop')h.guide.stop();
    if(signal==='hide')h.win.emit('hide');
    if(signal==='esc')h.win.webContents.emit('before-input-event',{}, {type:'keyDown',key:'Escape'});
    if(signal==='new')voiceBegin(h,'live','bb'.repeat(16),at+1);
    if(signal==='emergency')h.emergency();
    if(signal==='ended')h.voice._session=null;
    if(signal==='stop')assert.equal(begin(h.sender,packet).ok,false);
    await voiceCommit(h,signal==='ordinary'?'hello':signal==='action'?'point karo Calculator Seven then click':'point karo Calculator Seven',
      signal==='wrong'?'classic':'live');
    assert.equal(h.jobs.length,0,signal);
    h.guide.stop();
  }
  const h=harness();
  h.voice._session=null;
  assert.equal(voiceBegin(h).ok,false);
  h.voice._session={};
  voiceBegin(h,'classic','dd'.repeat(16),Date.now()+2);
  const result=voiceCommit(h,'point karo Calculator Seven','classic','dd'.repeat(16));
  h.guide.stop();
  h.complete(h.jobs[0],'shown');
  assert.doesNotMatch((await result).text,/पाँच सेकंड/);
});

const policy=require('../source/dist/chat-context-helpers');
const vectors=require('./guide-intent.json');
function makeVoice(){
  const mod={exports:{}};
  runInNewContext(readFileSync(require.resolve('../source/electron/services/voice-beta-manager'),'utf8'),
    {module:mod,process:{env:{}},console,__dirname,
      require:k=>k.endsWith('chat-context-helpers')?policy:k==='./computer-manager'?{pointerRequest:()=>null}:k.startsWith('.')?{}:require(k)});
  return Object.assign(Object.create(mod.exports.VoiceBetaManager.prototype),
    {_session:{},_classicLive:true,_workTasks:new Map(),_read:()=>({}),_workRoute:()=>({ok:true,mode:'local'}),
      _cancelIdleStop(){},_ensureEngine:async()=>{},_enginePayload:()=>({}),_agentPayload:()=>null,_pushMouse:async()=>{}});
}

// Run the shipped audio processor assignment, de socket callback, y4 agent
// adapter and actual eee/uhe queue. Substitute media, UI, tool middleware,
// IPC transport and the worker. Decode the bundle's own string tables.
const part=(start,end)=>{
  const i=bundle.indexOf(start),j=bundle.indexOf(end,i);
  assert.ok(i>=0 && j>i,start);
  return bundle.slice(i,j);
};
const production=[
  part('function eu(x,t)','function Ly('),part('function W3(){','const iz=$_'),
  part('(function(x,t){const e=eu,n=x();','const O4=900'),
  part('let __guideTurn=','const __classicLinks='),part('function __classicGuide(','const qXe=async'),
  part('function q$(x,t)','let zh=lhe()'),'const '+part('Et=q$;(function','const xhe='),
  part('function d0e(x,t)','const Qye='),
  'const '+part('ohe=async x=>{const t=Et',',tee=async x=>')+';',
  'const '+part('Cye=async(x,t,e,n)',',Sye=Symbol.for')+';',
  '(async()=>{const e=eu,kt=0,ne={},'+part('Hl=async ve=>',',zn=async ve=>')+';await Hl(config);',
  part('if(t!==x[e(527)][e(592)]||z.current||__classicLinks.get(m)?.socket!==rn)',',ie.current=0')+';',
  'const '+part('guideVoice=__classicAdapter(', ',Ne=ve=>')+';',
  part('ne[e(614)]=guideVoice.audio',',ve[e(494)](ne)')+';',
  part('rn[e(367)]=de,',',rn[e(471)]')+';',
  'return {start:()=>ohe(o0),audio:ne.onaudioprocess,message:rn._onmessage,close:guideVoice.close,execute:y4.execute}})()'
].join('\n');

async function adapter({speaker=false,verify,authorize,lookup,host,resume=false,queued=false,pending=false,connect}={}){
  const h=host||harness(),authorizations=[],work=[],sent=[],calls=[],denials=[],dispatched=[],begins=[],handlers={},noop=()=>{};
  let api,now=Date.now();
  h.voice._request=async(_,path,body)=>{work.push({path,body});return {status:200,data:{ok:true,task:body.task}}};
  const electronAPI={
    on(name,fn){handlers[name]=fn;return ()=>{delete handlers[name]}},
    async invoke(name,data){
      if(name==='voice-beta:speaker-id-status')return {ok:true,enabled:speaker};
      if(name==='voice-beta:speaker-id-verify')return verify?verify():{ok:true,verified:true,reason:'match'};
      if(name==='voice-beta:work-warm')return h.voice.workWarm();
      if(name==='voice-beta:guide'){
        if(data.op==='begin')begins.push(data);
        if(data.op==='authorize')authorizations.push(data);
        const result=h.routes[name](h.sender,data);
        if(data.op==='authorize'&&authorize)await authorize();
        return result;
      }
      if(name==='voice-beta:work-task'){calls.push(data);return h.voice.workTask(data)}
      throw Error('unexpected channel '+name);
    }
  };
  const warnings=[],clients=[];
  const rn={sendClientContent:p=>clients.push(p),close:()=>{rn.closed=true},sendRealtimeInput:v=>sent.push(v),sendToolResponse:v=>denials.push(v)};
  let callbacks;
  const es={live:{connect:async opts=>{callbacks=opts.callbacks;await connect?.(opts.callbacks);return rn}}};
  // React's session ref and the module WeakMap survive a transport swap.
  h.links??=new WeakMap();
  h.ref??={current:null};
  const scope={es,fy:'local-fixture',l:noop,__classicLinks:h.links,yt:resume?'resume':null,
    K:{current:pending},ehe:noop,hx:noop,Ia:false,T:{},X:{},R:{},a:noop,h0:{},I0:true,ze:'fixture',ke:'fresh',Tt:false,Ae:0,
    oe:{current:queued?[{payload:{}}]:[]},config:resume?{sessionResumption:{handle:'resume'}}:{},
    window:{electronAPI,addEventListener:noop,dispatchEvent:noop},crypto:require('node:crypto'),
    CustomEvent:class{},Date:{now:()=>now},__ownerRecorder:false,_ue:()=>({data:'mock'}),
    JasmineChatContext:policy,x:{currentSessionIDRef:{current:'session'}},t:'session',m:h.ref,rn,
    z:{current:false},Q:{current:false},xe:{current:true},ft:{getAudioTracks:()=>[{enabled:true}]},
    Y:{current:new Set()},w:{},ge:noop,i:noop,M:{},O1:noop,h0e:"",ce:noop,s:noop,u:noop,r:noop,Ql:noop,Yn:'',se:{},Pn:false,ps:noop,le:(kind,text)=>{if(kind==="warning")warnings.push(text)},ya:new Set(),Lx:new Set(),
    Jc:c=>c.id,Qc:noop,U:{current:'answer'},tx:new Map(),ox:new Set(),AbortController,
    D:{},o0:electronAPI,JB:noop,K0:{},u0e:lookup||noop,$$:noop,jA:noop,e5:x=>x,I0e:noop,
    ...Object.fromEntries('Ue We Qe we Ee Be He be x0 L q _0 ie ZH i0e O OL On gye'.split(' ').map(k=>[k,null])),
    ove:async(list,socket,ctx,options)=>{
      for(const c of list){
        if(options.isCallCancelled(c))continue;
        dispatched.push(c.name);
        await api.execute(c.name,c.args,ctx);
      }
      return [];
    }
  };
  if(!host)h.voice._classicLive=false;
  api=await runInNewContext(production,scope,{timeout:1500});
  if(!api)return {closed:rn.closed,callbacks,work,calls,dispatched};
  assert.ok(bundle.includes('ohe(Cy)'));
  assert.equal(typeof api.audio,'function');
  assert.equal(typeof api.message,'function');
  assert.equal(h.ref.current,rn);
  api.message=callbacks.onmessage; // real Hl closure -> rn._onmessage -> de
  if(!h.voice._classicLive)await api.start();
  assert.equal(h.voice._classicLive,true);
  const frame=n=>api.audio({inputBuffer:{getChannelData:()=>new Float32Array(512).fill(n)}});
  function silence(){for(let i=0;i<16;i++)frame(0)}
  return {h,api,scope,work,sent,calls,begins,authorizations,dispatched,denials,silence,frame,warnings,clients,
    audio(){now=Math.max(now+1,Date.now(),(h.voice._lastClassicAt||0)+1,(h.voice._classicStoppedAt||0)+1);silence();frame(.08);if(speaker)silence()},
    reset:()=>handlers['voice-beta:classic-reset'](),expire:()=>{now+=21000},
    say:(text,finished)=>api.message({serverContent:{inputTranscription:{text,finished}}}),
    tool:(task,id='one',name='agent_task')=>api.message({toolCall:{functionCalls:[{name,id,args:{task}}]}})};
}

test('production Classic adapter: mic -> finalized delta(s) -> authorized queue -> one work POST',async()=>{
  for(const text of vectors.actions){
    const a=await adapter();
    a.audio();
    assert.equal(a.begins.length,1);
    assert.ok(a.sent.length);
    await a.say(text.slice(0,4),false);
    await a.tool(text,'partial');
    assert.deepEqual(a.dispatched,[]);
    await a.say(text.slice(4),true);
    await a.tool(text);
    await a.tool(text,'duplicate');
    assert.deepEqual(a.dispatched,['agent_task'],text);
    assert.equal(a.calls.length,1);
    assert.equal(a.calls[0].turnId,a.begins[0].id);
    assert.equal(a.work.length,1);
    assert.equal(a.work[0].path,'/work/task');
    assert.equal(a.work[0].body.final,true);
    assert.equal(a.work[0].body.transcript,text);
    a.api.close();
  }
});

test('Text, Classic and manager reject multilingual display-only or no interaction requests',async()=>{
  for(const text of vectors.guide){
    const h=harness();
    assert.equal(policy.guideOnly(text),true,text);
    const result=h.send('guide',{prompt:text});
    if(h.jobs.length)h.complete(h.jobs[0],'missing');
    assert.equal((await result).localOnly,true,text);
    const a=await adapter();
    a.audio();await a.say(text,true);
    await a.tool('open Calculator');
    await a.tool(text,'two');
    assert.deepEqual(a.dispatched,[],text);
    assert.equal((await a.h.voice.workTask({desk:'demo',text})).code,'guide_local_only');
    a.api.close();
  }
  for(const text of vectors.actions)assert.equal(parseGuide(text),null,text);
});

test('Classic production negatives: missing, partial, wrong, ambiguous, old, stopped, canceled, late',async()=>{
  for(const reason of ['no audio','empty','missing','partial','unknown final','different','ambiguous','stale',
    'replaced','done','stop','reset','interrupted','close','expired','emergency','duplicate','old socket','wrong tool']){
    const a=await adapter(),text='open Calculator';
    if(reason!=='no audio')a.audio();
    const speech=reason==='empty'?'':reason==='different'?'open Notepad':reason==='ambiguous'?'open Calculator or Notepad':text;
    if(reason==='duplicate')await a.tool(text);
    if(reason!=='missing')await a.say(speech,reason==='partial'?false:reason==='unknown final'?undefined:true);
    if(reason==='stale')a.audio();
    if(reason==='replaced'){a.audio();await a.say('open Notepad',true)}
    if(reason==='done')await a.api.message({serverContent:{turnComplete:true}});
    if(reason==='stop')await a.h.voice.workStop({desk:'demo'});
    if(reason==='reset'){a.reset();await a.say(text,true)}
    if(reason==='interrupted')await a.api.message({serverContent:{interrupted:true}});
    if(reason==='close')a.api.close();
    if(reason==='expired')a.expire();
    if(reason==='emergency')a.h.emergency();
    if(reason==='old socket')a.scope.m.current={};
    await a.tool(reason==='ambiguous'?speech:text,'one',reason==='wrong tool'?'clipboard_write':'agent_task');
    assert.deepEqual(a.dispatched,[],reason);
    assert.deepEqual(a.work,[],reason);
    a.api.close();
  }
});

test('Stop during authorization, user lookup or engine warmup prevents worker dispatch',async()=>{
  for(const point of ['authorize','lookup','engine']){
    let release,entered;
    const waiting=new Promise(r=>{entered=r});
    const block=()=>new Promise(r=>{release=r;entered()});
    const a=await adapter({[point]:block});
    if(point==='engine')a.h.voice._ensureEngine=block;
    a.audio();await a.say('open Calculator',true);
    const pending=a.tool('open Calculator');
    await waiting;
    a.h.voice.stopClassic();a.reset();release();
    await pending;
    await a.tool('open Calculator','late');
    assert.deepEqual(a.work,[],point);
    a.api.close();
  }
});

test('split no-action across a pause, cancellation, spoken Stop, Esc and late tool batches',async()=>{
  for(const reason of ['pause','cancel','spoken','esc','batch','tool stop']){
    const a=await adapter(),text='open Calculator';
    a.audio();
    if(reason==='pause'){await a.say("Don't touch anything; ",false);a.audio()}
    if(reason==='spoken')await a.say('stop',true);
    if(reason==='tool stop')await a.tool('','stop','agent_task_stop');
    if(reason==='esc')a.h.win.webContents.emit('before-input-event',{}, {key:'Escape'});
    await a.say(text,true);
    if(reason==='cancel')await a.api.message({toolCallCancellation:{ids:['one']}});
    if(reason==='batch')await a.api.message({toolCall:{functionCalls:['one','two'].map(id=>({name:'agent_task',id,args:{task:text}}))}});
    await a.tool(text);
    assert.deepEqual(a.dispatched,[],reason);
    assert.deepEqual(a.work,[],reason);
    a.api.close();
  }
});

test('main rejects missing, mismatched, consumed or revoked authority at work-task IPC',async()=>{
  const h=harness(),v=h.voice,id='e'.repeat(32),text='open Calculator',desk='fixture',at=Date.now();
  const request=overrides=>v.workTask({text,desk,turnId:id,...overrides});
  const auth={lane:'classic',id,at,op:'authorize',text,finished:true,call:{name:'agent_task',args:{task:text}}};
  const route=packet=>h.routes['voice-beta:guide'](h.sender,packet);
  assert.equal((await request()).ok,false);
  assert.equal(route({lane:'classic',op:'begin',id,at}).ok,false);
  assert.ok(route({lane:'classic',op:'begin',id,at,epoch:openEpoch(h)}).ok);
  for(const bad of [{finished:false},{text:''},{text:'open Notepad'},{id:'b'.repeat(32)}])
    assert.equal(route({...auth,...bad}).ok,false);
  assert.ok(route(auth).ok);
  for(const wrong of [{turnId:''},{text:'open Notepad'},{intent:'update'}])
    assert.equal((await request(wrong)).ok,false);
  let count=0;
  v._request=async()=>{count++;return {status:200,data:{ok:true}}};
  assert.ok((await request()).ok);
  assert.equal((await request()).ok,false);
  v.stopClassic();
  assert.equal((await request()).ok,false);
  assert.equal(count,1);
});

test('verified speaker begins before replay, reset discards queued verification',async()=>{
  for(const cancel of [true,false]){
    let release;
    const a=await adapter({speaker:true,verify:()=>new Promise(r=>{release=r})});
    a.audio();await new Promise(setImmediate);
    if(cancel)a.reset();
    release({ok:true,verified:true,reason:'match'});await new Promise(setImmediate);
    assert.equal(a.begins.length,cancel?0:1);
    await a.say('open Calculator',true);await a.tool('open Calculator');
    assert.equal(a.work.length,cancel?0:1);
    a.api.close();
  }
});

test('Classic fragments commit once only with final speech, never authorize substitution',()=>{
  for(const finished of [false,true]){
    const sent=[];
    const gate=runInNewContext(classicCode+';__classicGuide(send,link)',{JasmineChatContext:policy,
      link:{epoch:openEpoch(harness()),fresh:true,current:()=>true},
      crypto:require('node:crypto'),send:(lane,p)=>sent.push(p)});
    gate.audio();
    for(const text of ['sirf ','dekho Calculator ','Eight']){
      gate.accept({serverContent:{inputTranscription:{text,finished:text==='Eight'&&finished}}});
      assert.equal(gate.accept({toolCall:{functionCalls:[{id:text,name:'agent_task',args:{task:'run a script'}}]}}).deny,true);
    }
    for(let i=0;i<2;i++)gate.accept({serverContent:{turnComplete:true}});
    assert.equal(sent.filter(p=>p.op==='commit').length,Number(finished));
    if(finished)assert.equal(sent.at(-1).text,'sirf dekho Calculator Eight');
    gate.close();
  }
  assert.ok(bundle.includes('n.type==="jasmine-guide"){void __voiceGuide("live",n)'));
  assert.ok(bundle.includes('socket?.[ne(367)]?.(J0)'));
});

test('Model-supplied agent_task Guide text cannot call the screen worker',async()=>{
  const mod={exports:{}};
  const manager=readFileSync(require.resolve('../source/electron/services/voice-beta-manager'),'utf8');
  runInNewContext(manager,{module:mod,process:{env:{}},console,__dirname,
    require:k=>k.endsWith('chat-context-helpers')?policy:k.startsWith('.')?{}:require(k)});
  const voice=Object.create(mod.exports.VoiceBetaManager.prototype);
  voice._read=()=>assert.fail('Read settings for display-only task');
  voice._ensureEngine=()=>assert.fail('Tried dispatch');
  for(const text of ['point karo Calculator Seven','सिर्फ़ देखो Calculator Eight','please /guide "X" "Y"']){
    const reply=await voice.workTask({desk:'classic',text});
    assert.equal(reply.code,'guide_local_only');
  }
});

// Neither audio nor inputTranscription supplies a shared turn ID. 'call-A'
// etc. are tool request IDs only. A/B are names in this test, never fields
// on simulated provider packets. A delayed request can use a fresh call ID.
test('Classic correlation: an untagged late final cannot borrow B even when the words match',async()=>{
  const A='open Calculator',failures=[];
  for(const phase of ['no final','partial','final','completed','completion first','reset','stop','interrupted']){
    for(const B of [A,'open Notepad']){
      const a=await adapter();
      a.audio();
      if(phase==='partial')await a.say('open ',false);
      if(['final','completed'].includes(phase))await a.say(A,true);
      if(['completed','completion first'].includes(phase))await a.api.message({serverContent:{turnComplete:true}});
      if(phase==='interrupted')await a.api.message({serverContent:{interrupted:true}});
      if(phase==='stop')a.h.voice.stopClassic();
      if(['reset','stop'].includes(phase))a.reset();
      a.audio();
      assert.equal(a.sent.length,34); // two real onsets through the processor
      assert.equal(a.begins.length,1); // no second action lease
      await a.say(A,true);                         // first final AFTER B onset, actually from A
      await a.tool(A,'late-A');                    // verbatim proposal, fresh tool ID
      await a.say(B,true);                         // true B final arrives too late to disambiguate
      await a.tool(B,'call-B');
      if(a.authorizations.length || a.dispatched.length || a.calls.length || a.work.length)
        failures.push([phase,B===A?'same':'different',a.work.length]);
      assert.match(a.warnings.at(-1),/नई बातचीत/);
      assert.match(a.denials.at(-1).functionResponses[0].response.error,/No automatic retry/);
      a.api.close();
    }
  }
  assert.deepEqual(failures,[]);
});

test('Classic correlation: reordered tool, duplicate final, old transcript after B and call replay',async()=>{
  const A='open Calculator',B='open Notepad';
  for(const order of ['tool first','B first','fragments','replay','final twice']){
    const a=await adapter();
    a.audio();await a.say(A,true);
    if(order==='replay')await a.tool(A,'used');
    const count=order==='replay'?1:0;
    assert.equal(a.work.length,count);
    await a.api.message({serverContent:{turnComplete:true}});
    a.audio();
    if(order==='tool first')await a.tool(A,'old');
    if(order==='B first')await a.say(B,true);
    if(order==='fragments')await a.say('open ',false);
    await a.say(order==='fragments'?'Calculator':A,true);
    if(order==='final twice')await a.say(A,true);
    await a.tool(A,order==='replay'?'used':'old');
    await a.tool(A,'new-id');
    for(const list of [a.authorizations,a.dispatched,a.calls,a.work])assert.equal(list.length,count,order);
    a.api.close();
  }
});

test('Classic correlation: real old socket callback cannot reach replacement, clean B works exactly once',async()=>{
  const task='open Calculator';
  for(const B of [task,'open Notepad']){
    const a=await adapter();
    a.audio();await a.say('open ',false);
    const b=await adapter({host:a.h});
    assert.equal(a.scope.m.current,b.scope.rn);
    b.audio();
    await a.say(task,true);await a.tool(task,'late-old-socket');
    assert.equal(b.work.length,0);
    await b.say(B.slice(0,5),false);
    await b.say(B.slice(5),true);
    await b.tool(B,'valid-B');await b.tool(B,'valid-B');await b.tool(B,'duplicate-B');
    assert.deepEqual(a.dispatched,[]);
    assert.deepEqual(b.dispatched,['agent_task']);
    assert.equal(b.authorizations.length,1);
    assert.equal(b.work.length,1);
    assert.equal(b.work[0].body.text,B);
    assert.equal(b.work[0].body.turnId,b.begins[0].id);
    assert.notEqual(b.work[0].body.turnId,a.begins[0].id);
    a.api.close();b.api.close();
  }
});

test('Classic correlation: resume, queue, pre-speech packets or a hot microphone cannot start work',async()=>{
  const task='open Calculator';
  for(const state of ['resumed','queued','during connect','early transcript','early tool','no quiet','reset before speech','resume pending']){
    const a=await adapter({resume:state==='resumed',queued:state==='queued',pending:state==='resume pending',
      connect:state==='during connect'?cb=>cb.onmessage({serverContent:{inputTranscription:{text:task,finished:true}}}):undefined});
    if(state==='early transcript')await a.say(task,true);
    if(state==='early tool')await a.tool(task,'early');
    if(state==='reset before speech')a.reset();
    if(state==='no quiet')a.frame(.1);
    if(state==='queued'){
      a.scope.xe.current=false;
      await a.api.message({setupComplete:{}});
      assert.equal(a.scope.oe.current.length,0);
      assert.deepEqual(a.clients,[]);
    }
    a.audio();await a.say(task,true);await a.tool(task,'late');
    assert.deepEqual(a.dispatched,[],state);
    assert.deepEqual(a.work,[],state);
    assert.equal(a.authorizations.length,0,state);
    a.api.close();
  }
});

test('Classic correlation: slow old connect resolves last, cannot bind or replay, fresh B accepts only its own task',async()=>{
  const host=harness();
  let entered,release;
  const ready=new Promise(r=>{entered=r});
  const old=adapter({host,connect:()=>new Promise(r=>{release=r;entered()})});
  await ready;
  const b=await adapter({host});
  b.audio();
  release();
  const late=await old;
  assert.equal(late.closed,true);
  assert.equal(host.ref.current,b.scope.rn);
  await late.callbacks.onmessage({serverContent:{inputTranscription:{text:'open Calculator',finished:true}}});
  await late.callbacks.onmessage({toolCall:{functionCalls:[{id:'late',name:'agent_task',args:{task:'open Calculator'}}]}});
  await late.callbacks.onclose({code:1000});
  await b.say('Notepad kholo',true);
  await b.tool('open Calculator','wrong');
  assert.deepEqual(b.work,[]);
  await b.tool('Notepad kholo','ok');
  assert.equal(b.work.length,1);
  assert.equal(b.work[0].body.text,'Notepad kholo');
  assert.deepEqual(late.work,[]);
  b.api.close();
});

test('Classic correlation: replacement fences pending speaker verification, authorization, lookup and worker warmup',async()=>{
  for(const point of ['verify','authorize','lookup','engine']){
    let release,entered;
    const ready=new Promise(r=>{entered=r});
    const wait=()=>new Promise(r=>{release=r;entered()});
    const a=await adapter({speaker:point==='verify',[point]:wait});
    if(point==='engine')a.h.voice._ensureEngine=wait;
    a.audio();
    let pending;
    if(point!=='verify'){
      await a.say('open Calculator',true);
      pending=a.tool('open Calculator');
    }
    await ready;
    a.h.voice._ensureEngine=async()=>{};
    const b=await adapter({host:a.h});
    release({ok:true,verified:true,reason:'match'});
    await pending;await new Promise(setImmediate);
    assert.deepEqual(a.work,[],point);
    assert.deepEqual(b.work,[],point);
    if(point==='verify')assert.deepEqual(a.sent,[]);
    b.audio();await b.say('open Notepad',true);await b.tool('open Notepad','fresh');
    assert.deepEqual(b.work.map(w=>w.body.text),['open Notepad'],point);
    b.api.close();
  }
});

test('Classic correlation: manager consumes one local epoch, revokes on Stop and replacement even before speech',async()=>{
  const h=harness(),voice=h.voice;
  const begin=(epoch,offset)=>h.routes['voice-beta:guide'](h.sender,
    {lane:'classic',op:'begin',epoch,id:String(offset).repeat(32),at:Date.now()+offset});
  const first=openEpoch(h);
  const second=openEpoch(h);
  assert.notEqual(first,second);
  assert.equal(begin(first,1).ok,false);
  assert.equal(begin(second,2).ok,true);
  assert.equal(begin(second,3).ok,false);
  const third=openEpoch(h);
  assert.equal(voice._classicTurn,null);
  voice.stopClassic();
  assert.equal(begin(third,4).ok,false);
  const replacement=openEpoch(h);
  assert.equal(begin(replacement,5).ok,true);
  h.guide.stop();voice.stopClassic();
});

test('Classic correlation: Stop while connecting or during a worker start cannot revive queued speech',async()=>{
  for(const point of ['connect','start']){
    const host=harness();
    const a=await adapter({host,connect:point==='connect'?()=>host.voice.stopClassic():undefined});
    a.audio();
    await a.say('open Calculator',true);
    if(point==='start')host.voice.stopClassic(); // deliberately omit renderer reset
    await a.tool('open Calculator');
    assert.equal(a.work.length,0,point);
    assert.deepEqual(a.dispatched,[],point);
    const b=await adapter({host});
    assert.equal(b.work.length,0);
    b.audio();await b.say('open Calculator',true);await b.tool('open Calculator');
    assert.equal(b.work.length,1);
    b.api.close();
  }
});

test('Live server message callback and Text resolve named questions locally with no action fallback',async()=>{
  const live=[
    part('function Zae(x,t)','const gae='),
    part('function cw(){','function _Ee('),
    part('let __guideTurn=','const __classicLinks='),
    '({'+part('[c0(560)](t){','[c0(644)](t){')+'})[c0(560)]'
  ].join('\n');
  for(const [text,title,name] of [
    ['Where is the Seven button in Calculator?','Calculator','Seven'],
    ['Calculator में सात बटन कहाँ है?','Calculator','Seven'],
    ['Notepad mein Save button kahan hai?','Notepad','Save'],
    ['where is Reload in Chrome?','Chrome','Reload'],
    ['Chrome में Reload कहाँ है?','Chrome','Reload'],
    ['point karo Fixture mein Example','Fixture','Example']
  ]){
    const h=harness(),statuses=[],requests=[];
    const invoke=(channel,packet)=>{
      assert.equal(channel,'voice-beta:guide');
      assert.equal(packet.lane,'live');
      requests.push(packet.op);
      return h.routes[channel](h.sender,packet);
    };
    const receive=runInNewContext(live,{window:{electronAPI:{invoke}},setTimeout:()=>{},
      document:{createElement:()=>({style:{},setAttribute(){},remove(){}}),body:{appendChild:n=>statuses.push(n.textContent)}}},
      {timeout:1000});
    const turn={type:'jasmine-guide',id:voiceId,at:Date.now()};
    receive({...turn,op:'begin'});
    receive({...turn,op:'commit',text});
    assert.deepEqual(requests,['begin','commit']);
    assert.equal(h.jobs.length,1,text);
    assert.equal(h.jobs[0].style,'smart');
    assert.deepEqual(JSON.parse(h.jobs[0].stdin.read()),{title,name,owner:process.pid});
    h.complete(h.jobs[0],'shown');
    await new Promise(setImmediate);
    assert.match(statuses[0],/पाँच सेकंड/);
    const local=h.send('local',{prompt:text});
    assert.equal(h.jobs.length,2);
    assert.equal(h.jobs[1].style,'smart');
    assert.deepEqual(JSON.parse(h.jobs[1].stdin.read()),{title,name,owner:process.pid});
    h.complete(h.jobs[1],'ambiguous');
    assert.ok((await local).localOnly);
  }
  for(const text of ['Where is Seven or Eight in Calculator?','वहाँ क्लिक करो','open this','wahan click karo']){
    const h=harness();voiceBegin(h);
    assert.ok((await voiceCommit(h,text)).localOnly);
    assert.equal(h.jobs.length,0);
  }
});
