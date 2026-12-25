'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {create} = require('../source/electron/services/workflow-state');
const storage = require('./workflow-fixture.cjs');
const temp = () => fs.mkdtempSync(path.join(require('node:os').tmpdir(),'jasmine-flow-'));
const template = {op:'save', name:'Weekly', steps:[
  {kind:'file',text:'weekly.txt'}, {kind:'manual',text:'Check sent'}, {kind:'note',text:'Summary'}
]};
const file = {name:'weekly.txt',size:23,readable:true};

test('#15 real process restarts preserve first unfinished step and never consume the next one on retry',()=>{
  const dir=temp();
  let revision=0;
  function call(cmd) {
    const result=spawnSync(process.execPath,[require.resolve('./workflow-fixture.cjs'),dir],
      {input:JSON.stringify({chatId:'one',revision,...cmd}), encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    const data=JSON.parse(result.stdout);
    if (data.ok) revision=data.revision;
    return data;
  }
  const id=call(template).selected;
  const run=call({op:'start',id}).flows[0].run.id;
  const first={id,run,index:0};
  assert.equal(call({op:'begin',...first}).ok,true);
  assert.equal(call({op:'list'}).flows[0].run.open,true);
  assert.equal(call({op:'begin',...first}).ok,false);
  const confirm={op:'confirm',...first,file,checked:true};
  assert.equal(call(confirm).flows[0].run.results.length,1);
  assert.equal(call({...confirm,revision:3}).code,'stale');
  assert.equal(call(confirm).ok,false);
  assert.equal(call({op:'start',id,repeat:run}).ok,false);
  assert.equal(call({...template,id}).ok,false);
  const second={id,run,index:1};
  call({op:'begin',...second});
  const resumed=call({op:'list'}).flows[0].run;
  assert.equal(resumed.open,true);
  assert.equal(resumed.results.length,1);
  assert.equal(call({op:'confirm',...second,checked:true,proof:'already sent'}).ok,true);
  const last={id,run,index:2};
  call({op:'begin',...last});
  assert.equal(call({op:'confirm',...last,checked:true,proof:'done'}).flows[0].run.results.length,3);
  assert.equal(call({op:'start',id}).ok,false);
  const next=call({op:'start',id,repeat:run}).flows[0].run;
  assert.notEqual(next.id,run);
  assert.equal(next.number,2);
  assert.equal(call({op:'begin',...first}).ok,false);
});

test('#45 validates workflow definition, exact file evidence, no implicit confirmation',()=>{
  const request=create(temp(),storage,()=>'a');
  const call=cmd=>request({chatId:'a',revision:0,...cmd});
  for(const steps of [[],Array(31).fill(template.steps[0]),[{kind:'exec',text:'test'}],
    [{kind:'file',text:'../a'}],[{kind:'manual',text:'  '}]])
    assert.equal(call({...template,steps}).code,'invalid');
  const id=call(template).selected;
  assert.equal(call({...template,revision:1}).code,'invalid');
  const run=call({op:'start',revision:1,id}).flows[0].run.id;
  const cmd={op:'confirm',revision:2,run,id,index:0,file,checked:true};
  assert.equal(call(cmd).ok,false);
  assert.equal(call({...cmd,op:'begin'}).ok,true);
  for(const patch of [{size:0},{name:'wrong'},{readable:false}])
    assert.equal(call({...cmd,file:{...file,...patch},revision:3}).ok,false);
  assert.equal(call({...cmd,revision:3,checked:false}).ok,false);
  assert.equal(call({op:'list'}).flows[0].run.results.length,0);
});

test('#15 chat isolation and fail closed on missing key, write failure or unreadable checkpoint',()=>{
  const dir=temp();
  let chat='one';
  const request=create(dir,storage,()=>chat);
  const list={op:'list',chatId:chat};
  assert.equal(request({...template,chatId:chat,revision:0}).ok,true);
  chat='two';
  assert.equal(request(list).code,'context');
  assert.deepEqual(request({...list,chatId:chat}).flows,[]);
  chat='one';
  const bad=s=>create(dir,{...storage,...s},()=>chat);
  assert.equal(bad({isEncryptionAvailable:()=>false})(list).code,'locked');
  const id=request(list).flows[0].id;
  assert.equal(bad({encryptString:()=>{throw Error()}})({op:'start',chatId:chat,revision:1,id}).code,'storage');
  assert.equal(request(list).flows[0].run,null);
  const folder=path.join(dir,'workflows');
  const f=path.join(folder,fs.readdirSync(folder)[0]);
  fs.writeFileSync(f,'broken');
  assert.equal(request({...template,chatId:chat,revision:0}).code,'storage');
  assert.equal(fs.readFileSync(f,'utf8'),'broken');
});

test('pause survives reload, changes only unfinished instructions and invalidates late proof',()=>{
  const dir=temp();
  let revision=0;
  function call(cmd){
    const r=create(dir,storage,()=> 'one')({revision,chatId:'one',...cmd});
    if(r.ok) revision=r.revision;
    return r;
  }
  const id=call(template).selected;
  const run=call({op:'start',id}).flows[0].run.id;
  const first={id,run,index:0};
  call({...first,op:'begin'});
  const proof=call({...first,op:'confirm',checked:true,file}).flows[0].run.results;
  const second={id,run,index:1};
  call({...second,op:'begin'});
  const old=revision;
  assert.ok(call({...second,op:'pause'}).ok);
  const late={...second,op:'confirm',checked:true,proof:'late'};
  assert.equal(call({...late,revision:old}).code,'stale');
  assert.equal(call(late).ok,false);
  const steps=structuredClone(template.steps);
  steps[1].text='/guide "Calculator" "Seven"';
  const update={...second,op:'resume',steps,reviewed:true};
  assert.equal(call(update).ok,false);
  update.reconciled=true;
  assert.equal(call({...update,steps:[steps[1],...steps.slice(1)]}).ok,false);
  assert.equal(call({op:'list'}).flows[0].run.paused,true);
  const f=call(update).flows[0];
  assert.notEqual(f.run.id,run);
  assert.deepEqual(f.run.results,proof);
  assert.equal(f.run.open,false);
  assert.equal(f.steps[1].text,steps[1].text);
  assert.ok(call({...second,run:f.run.id,op:'begin'}).ok);
  assert.equal(call(late).ok,false);
});
