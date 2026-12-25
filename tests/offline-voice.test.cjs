'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {create,interpret}=require('../source/electron/services/offline-voice');
const storage=require('./workflow-fixture.cjs');
const tmp=()=>fs.mkdtempSync(path.join(require('node:os').tmpdir(),'j-voice-'));
function fixture(options={}) {
  const service=create({dir:tmp(),allowed:id=>id==='a',storage,detect:()=>null,...options});
  return {cancel:service.cancel,call:(op,data={})=>service.request({op,chatId:'a',...data})};
}
test('#33 local Hindi and English commands, numbers, plans and strict rejection',()=>{
  const date=new Date(2026,11,20,9,30);
  for(const word of ['समय बताओ','टाइम','What time is it?'])assert.match(interpret(word,[],date).text,/30/);
  assert.match(interpret('आज की तारीख',[],date).text,/2026/);
  assert.equal(interpret('हिसाब १२ जोड़ पाँच',[]).text,'17');
  assert.equal(interpret('दो गुणा चार',[]).text,'8');
  assert.match(interpret('गिनो आम, नीम, आम',[]).text,/आम × 2/);
  assert.match(interpret('योजना लिखो फिर जाँचो',[]).text,/2\. जाँचो/);
  for(const text of ['send a message','/find-tool','2+3;run','', 'remove item'])assert.throws(()=>interpret(text,[]));
});
test('#29 encrypted dictionary survives restart, no command execution through a name, no nested aliases',async()=>{
  const dir=tmp();
  const f=fixture({dir});
  const add={rev:0,kind:'name',heard:'नमूना',value:'समय बताओ'};
  const saved=await f.call('add',add);
  assert.equal(saved.rev,1);
  assert.equal((await f.call('add',add)).ok,false);
  assert.equal((await f.call('add',{...add,heard:'नमूना।',rev:1})).ok,false);
  assert.equal((await f.call('add',{...add,kind:'command',heard:'test',value:'नमूना',rev:1})).ok,false);
  assert.equal((await f.call('add',{kind:'command',rev:1,heard:'मेरा हिसाब',value:'5+4'})).ok,true);
  const again=fixture({dir});
  const result=await again.call('run',{text:'नमूना'});
  assert.equal(result.kind,'name');
  assert.equal(result.text,'समय बताओ');
  assert.equal((await again.call('run',{text:'मेरा हिसाब'})).text,'9');
  const id=saved.entries[0].id;
  assert.equal((await again.call('remove',{id,rev:2})).ok,false);
  assert.equal((await again.call('remove',{id,rev:2,confirm:true})).entries.length,1);
  assert.equal((await again.call('list',{chatId:'b'})).ok,false);
  const file=path.join(dir,'voice-dictionary-v1.bin');
  fs.writeFileSync(file,'broken');
  assert.equal((await again.call('add',add)).ok,false);
  assert.equal(fs.readFileSync(file,'utf8'),'broken');
});
test('#33 missing engine, invalid audio, cancelled transcript and typed fallback',async()=>{
  const data={pcm:new Uint8Array(8000),language:'hi'};
  const off=fixture();
  assert.equal((await off.call('listen',data)).ok,false);
  assert.equal((await off.call('run',{text:'१२+१२'})).text,'24');
  let calls=0,finish;
  const f=fixture({transcribe:()=>{calls++;return new Promise(resolve=>{finish=resolve;});}});
  for(const patch of [{language:'custom'},{pcm:new Uint8Array(224001)},{pcm:new Uint8Array(3)}])
    assert.equal((await f.call('listen',{...data,...patch})).ok,false);
  const job=f.call('listen',data);
  assert.equal((await f.call('listen',data)).ok,false);
  f.cancel();
  finish({ok:true,text:'time'});
  assert.equal((await job).ok,false);
  assert.equal(calls,1);
});
test('#33 live command requires separate confirmation from recognized text',async()=>{
  const f=fixture({transcribe:async()=>({ok:true,text:'समय बताओ',loadMs:51,asrMs:16})});
  const response=await f.call('listen',{language:'hi',pcm:new Uint8Array(8000)});
  assert.deepEqual(response,{ok:true,text:'समय बताओ',ms:67});
  assert.notEqual((await f.call('run',{text:response.text})).text,response.text);
});

test('#33 local Piper requires supported language, bounded text, live chat and cancellation', async()=>{
  let end;
  const opts={detectVoice:()=>true,synthesize:async(bytes,language)=>{
    assert.equal(language,'speak-hi');
    assert.equal(bytes.toString(),'समय');
    return {ok:true,pcm:'AQACAA=='};
  }};
  const f=fixture(opts);
  const input={language:'hi',text:'समय'};
  assert.equal((await f.call('list')).hindiVoice,true);
  for(const patch of [{language:'en'},{text:'a'.repeat(321)},{chatId:'locked'}])
    assert.equal((await f.call('speak',{...input,...patch})).ok,false);
  assert.deepEqual((await f.call('speak',input)).pcm,new Uint8Array([1,0,2,0]));
  const late=fixture({...opts,synthesize:()=>new Promise(r=>{end=r;})});
  const job=late.call('speak',input);
  assert.equal((await late.call('speak',input)).ok,false);
  late.cancel();
  end({ok:true,pcm:'AQACAA=='});
  assert.equal((await job).ok,false);
});

test('#33 Hindi spoken variants are exact, preserve names and reject mixed instructions',()=>{
  const date=new Date(2026,11,20,9,30);
  for(const sample of ['कृपया मुझे बताइए, अभी कितने बजे हैं?', 'अभी कितने बज रहे हैं',
    'मुझे समय बताइए।','मुझे बताओ कि अभी कितने बजे हैं','मुझे बताओ अभी कितने बजे हैं','अभी क्या टाइम है?'])
    assert.equal(interpret(sample,[],date).text,interpret('समय',[],date).text,sample);
  for(const sample of ['आज की तारीख क्या है?', 'आज कौन-सा दिन है','आज कुन सा दिन है?','आज की तारीख़ बताइए'])
    assert.equal(interpret(sample,[],date).text,interpret('date',[],date).text);
  assert.equal(interpret('बारह जोड़ पांच कितना होगा?',[]).text,'17');
  assert.equal(interpret('बीस गुना ३',[]).text,'60');
  const alias={kind:'name',heard:'मुझे समय बताइए',value:'घड़ी'};
  assert.equal(interpret(alias.heard,[alias]).text,alias.value);
  for(const sample of ['समय बताओ और फ़ाइल खोलो','मत बताओ अभी समय क्या है','आत गुना चार','समय मत बताओ','अभी कितना पैसा है'])
    assert.throws(()=>interpret(sample,[]));
});
