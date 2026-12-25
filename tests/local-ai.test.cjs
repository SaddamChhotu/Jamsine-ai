'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {create,rank}=require('../source/electron/services/local-ai');
const MB=1048576;
const tag={name:'gemma3:1b',digest:'a'.repeat(64),size:800*MB,details:{family:'gemma3',format:'gguf'}};
const memory={freemem:()=>2000*MB,totalmem:()=>16384*MB};
const cmd={chatId:'x',op:'ask',name:tag.name,digest:tag.digest,text:'आज सोमवार है। तीन दिन बाद कौन सा दिन होगा?'};
const engine=transport=>create({allowed:id=>id==='x',transport,memory});
test('#54 RAM gating, local formats and fixed model IDs',()=>{
  const items=rank({models:[tag,{...tag,remote_host:'cloud'},{...tag,name:'remote:cloud'},{...tag,details:{}},
    {...tag,name:'gemma3:4b',size:3400*MB}]},memory.freemem(),memory.totalmem());
  assert.deepEqual(items.models.map(m=>m.ready),[true,false]);
});
test('#54 recheck local identity, isolate private input and separate calendar arithmetic',async()=>{
  const routes=[];
  const service=engine(async(route,data,signal,first)=>{
    routes.push(route);
    if(route==='/api/tags')return {models:[tag]};
    if(route==='/api/show')return {model_info:{'general.architecture':'gemma3'}};
    assert.equal(data.messages.length,2);
    assert.equal(data.messages[1].content,'एक कविता');
    assert.equal(JSON.stringify(data).includes('not copied'),false);
    first();
    return 'मंगलवार';
  });
  const answer=await service.request({...cmd,history:'not copied',key:'not copied'});
  assert.equal(answer.text,'कैलेंडर की गणना · गुरुवार');
  assert.deepEqual(routes,['/api/tags','/api/show']);
  routes.length=0;
  const ordinary=await service.request({...cmd,text:'एक कविता',history:'not copied',key:'not copied'});
  assert.equal(ordinary.text,'मंगलवार');
  assert.equal(ordinary.engine,tag.name);
  assert.deepEqual(routes,['/api/tags','/api/show','/api/chat']);
});
test('#54 unreachable, tampered, remote, low memory and changed chat stop before generation',async()=>{
  for(const model of [null,{...tag,digest:'b'.repeat(64)},{...tag,size:3000*MB},tag]){
    let calls=0;
    const service=engine(async route=>{
      calls++;
      if(!model)throw Error('offline');
      if(route==='/api/tags')return {models:[model]};
      return {model_info:{'general.architecture':'gemma3'},remote_model:'x'};
    });
    assert.equal((await service.request(cmd)).ok,false);
    assert.ok(calls<=2);
    const prior=calls;
    assert.equal((await service.request({...cmd,chatId:'wrong'})).ok,false);
    assert.equal(calls,prior);
  }
});
test('#54 offline plan and working draft with no model requests, no arbitrary execution',async()=>{
  let calls=0;
  const service=engine(()=>calls++);
  const plan=await service.request({...cmd,op:'plan',text:'सूची बनाओ फिर नाम जाँचो फिर सारांश दो'});
  assert.equal(plan.text.split('\n').length,3);
  const draft=await service.request({...cmd,op:'draft',text:'आम, नीम, आम, __proto__, __proto__'});
  assert.match(draft.text,/आम × 2/);
  assert.match(draft.text,/__proto__ × 2/);
  assert.equal(calls,0);
});
test('#54 pending request cancellation discards a late model response',async()=>{
  let finish;
  const service=engine(()=>new Promise(resolve=>{finish=resolve;}));
  const waiting=service.request(cmd);
  assert.equal((await service.request(cmd)).ok,false);
  service.cancel();
  finish({models:[tag]});
  assert.match((await waiting).error,/रोक/);
});

test('#54 exact results omit contradictory generation and leave ambiguous prompts to chosen model',async()=>{
  const service=engine(async route=>route==='/api/tags'?{models:[tag]}:route==='/api/show'?
    {model_info:{'general.architecture':'gemma3'}}:'model');
  for(const [text,expected] of [
    ['यदि आज सोमवार है, तो ३ दिन बाद कौन-सा दिन होगा?', 'गुरुवार'],
    ['रविवार से दो दिन पहले कौनसा दिन था?', 'शुक्रवार'],
    ['What day is 10 days after Monday?', 'Thursday'],
    ['1 day before Sunday','Saturday'], ['हिसाब १२ × ५','60'], ['5 / 0','शून्य से भाग नहीं कर सकते।'],
    ['12 + 5 फिर क्या?','model'],['सोमवार से तीन दिन बाद क्या होगा?','model']]){
    const r=await service.request({...cmd,text});
    assert.equal(r.text.split(' · ').at(-1),expected,text);
  }
});
