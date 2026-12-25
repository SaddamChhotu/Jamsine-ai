'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const p = require('../source/dist/task-planner');
test('manual planner keeps only an unchanged prefix and requires explicit resume',()=>{
  const first=p.plan('A then B then C');
  let state=p.progress(first);
  for(const action of ['next','next','pause']) state=p.progress(first,state,action);
  assert.equal(state.done,2);
  assert.throws(()=>p.progress(first,state,'next'));
  const revised=p.plan('A फिर D फिर C');
  assert.throws(()=>p.progress(revised,state,'resume'));
  state=p.progress(revised,state);
  assert.equal(state.done,1);
  assert.equal(state.paused,true);
  assert.equal(p.progress(p.plan('Z then D'),state).done,0);
  state=p.progress(revised,state,'resume');
  assert.equal(p.progress(revised,state,'undo').done,0);
  assert.equal(p.progress(revised,state,'next').done,2);
  assert(Object.isFrozen(state.steps));
  assert.equal(p.progress(first).done,0);
});
const {createDesktopTextChatService} = require('../source/electron/services/desktop-text-chat');
const files = names => ({kind:'files',items:names.map(name=>({name,readable:true}))});

test('#24 Hindi, English, Hinglish and numbered steps preserve order',()=>{
  for(const text of ['पहला फिर दूसरा','one then two','one aur phir two','1. one 2. two','one\ntwo']) {
    assert.equal(p.plan(text).steps.length,2);
  }
  for(const text of ['१० फ़ाइलें बनाओ','10 files','दस फाइल बनाओ','ten files','das files'])
    assert.equal(p.plan(text).count,10);
  assert.throws(()=>p.plan('501 files'));
  assert.throws(()=>p.plan('0 files'));
  assert.throws(()=>p.plan('10 files then 20 files'));
});

test('#25 verifies exact names, never substitutes an unrelated item or empty file',()=>{
  const names=Array.from({length:10},(_,i)=>'sample'+i+'.txt');
  const task=p.plan('create 10 files');
  const evidence=files([...names.slice(0,9),'other.txt']);
  evidence.items.push({name:names[9],readable:false});
  const partial=p.compare(task,names.join('\n'),evidence);
  assert.match(partial.summary,/9 पूरी, 1 बाकी/);
  assert.equal(partial.complete,false);
  assert.deepEqual(partial.rows.filter(x=>!x.hit),[{name:'sample9.txt',hit:false}]);
  assert.equal(p.compare(task,names.join('\n'),files(names)).complete,true);
  assert.equal(p.compare(task,'',files(names)).complete,false);
  assert.throws(()=>p.compare(task,'a.txt\nA.txt',files(names)));
});

test('#25 duplicate names, uncertain statements and pasted lists are not proof',()=>{
  const t=p.plan('2 files');
  assert.equal(p.compare(t,'',files(['a','A'])).matched,0);
  const r=p.compare(t,'',{kind:'list',items:[{name:'a'},{name:'A'},{name:'शायद b'}]});
  assert.equal(r.matched,1);
  assert.equal(r.complete,false);
  assert.equal(p.compare(p.plan('check a.txt then check b.txt'),'',files(['a.txt'])).remaining,1);
  assert.equal(p.compare(p.plan('maybe 1 file'),'a',files(['a'])).complete,false);
});

test('#25 claims use exact evidence and no substring or unsupported verification',()=>{
  assert.match(p.verifyFact('Version 3.16.0','3.16.0'),/^पुष्टि/);
  assert.match(p.verifyFact('Version 3.16.0','3.15.0'),/^मेल नहीं/);
  for(const x of ['शायद version 3.16.0','Version 3.16.0?','unrelated'])
    assert.match(p.verifyFact(x,'3.16.0'),/^अपुष्ट/);
  assert.match(p.matchSource('a','b\na\nc'),/पंक्ति 2/);
  assert.match(p.matchSource('a','not a'),/^अपुष्ट/);
  assert.match(p.matchSource('शायद a','शायद a'),/^अपुष्ट/);
});

test('#24 local commands never fall through to a provider, Web search or title request',async()=>{
  let calls=0;
  const forbidden=()=>{calls++;throw Error('network forbidden')};
  const svc=createDesktopTextChatService({getGeminiKey:forbidden,createClient:forbidden});
  for(const prompt of ['/plan','/plan लिखें फिर जाँचें','/verify Version 3.16.0','/verify 3 files\n---\na\nb','/plan 900 files']){
    const r=await svc.sendStreaming({prompt,manual:true,verifySelection:true,webSearch:true});
    assert.equal(r.localOnly,true);
    if(prompt.includes('---'))assert.match(r.text,/2 सूची में मिले, 1 बाकी/);
    if(prompt.includes('लिखें'))assert.match(r.text,/1\. लिखें\n2\. जाँचें/);
    assert.equal((await svc.generateAutoTitle({prompt})).fallback,true);
  }
  assert.equal((await svc.sendStreaming({prompt:'/verify',attachments:[{}]})).ok,false);
  assert.equal(calls,0);
});
