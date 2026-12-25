'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {createDesktopTextChatService} = require('../source/electron/services/desktop-text-chat');
const {createGeminiCatalog} = require('../source/electron/services/gemini-models');
const row = (id,methods=['generateContent'])=>({name:'models/'+id,supportedGenerationMethods:methods});
const response = body=>({ok:true,json:async()=>body});
test('Catalog paginates, separates roles, deduplicates, isolates accounts and preserves last good data',async()=>{
 let calls=0,fail=false;
 const catalog=createGeminiCatalog(async url=>{
   calls++;
   assert.equal(String(url).includes('fixture'),false);
   if(fail)throw Error('offline');
   return response(new URL(url).searchParams.has('pageToken')
     ?{models:[row('gemini-helium'),row('gemini-future'),row('gemini-4-live'),row('gemini-embedding-2')]}
     :{models:[row('gemini-helium'),row('gemini-live-1'),row('gemini-4-image'),row('gemini-tts'),row('gemini-unavailable',[])],nextPageToken:'p2'});
 });
 const [a,b]=await Promise.all([catalog.get('fixture'),catalog.get('fixture')]);
 assert.equal(calls,2);
 assert.deepEqual(a.ids,['gemini-helium','gemini-future']);
 assert.deepEqual(b.ids,a.ids);
 assert.equal((await catalog.get('fixture')).checkedAt,a.checkedAt);
 assert.equal(calls,2);
 fail=true;
 assert.deepEqual((await catalog.get('fixture',true)).ids,a.ids);
 assert.equal((await catalog.get('fixture',true)).stale,true);
 assert.equal((await catalog.get('fixture2')).ids.length,0);
});
test('Catalog preserves both custom formats and excludes unrelated providers',async()=>{
 for(const custom of [['gemini-fixture'],{gemini:[{name:'Fixture',id:'gemini-fixture'}],openai:['other']}]){
  const svc=createDesktopTextChatService({getCustomModels:()=>custom});
  const ids=svc.getModels().models.map(m=>m.id);
  assert.ok(ids.includes('gemini-fixture') && ids.includes('gemini-helium') && !ids.includes('other'));
  assert.equal(new Set(ids).size,ids.length);
 }
});
function makeService(fn,opts={}){
 return createDesktopTextChatService({getGeminiKey:()=> 'sample',getGeminiBackupKey:()=> 'sample2',
 createClient:()=>({models:{generateContent:fn}}),...opts});
}
const msg={prompt:'Explain this synthetic example',manual:true,model:'gemini-3.5-flash-lite',thinking:'high'};
test('Manual calls use exactly the requested model and level, reporting actual tokens',async()=>{
 const calls=[];
 const svc=makeService(async req=>{calls.push(req);return {text:'ok',usageMetadata:{promptTokenCount:21,candidatesTokenCount:4,thoughtsTokenCount:8,totalTokenCount:33}}});
 for(const model of ['gemini-helium','gemini-4-carbon','gemini-3.5-flash-lite']){
  for(const thinking of ['low','medium','high']){
   const result=await svc.sendStreaming({...msg,model,thinking});
   assert.equal(result.ok,true);
   assert.equal(calls.at(-1).model,model);
   assert.deepEqual(calls.at(-1).config.thinkingConfig,{thinkingLevel:thinking.toUpperCase()});
   assert.equal(result.usage.totalTokenCount,33);
  }
 }
 assert.equal(calls.length,9);
});
test('Manual failure never retries via Lite, other key, no-search or another thinking level',async()=>{
 for(const status of [400,429,503]){
  let calls=0;
  const svc=makeService(async()=>{calls++;throw Object.assign(Error('failed'),{status})});
  assert.equal((await svc.sendStreaming({...msg,webSearch:true})).ok,false);
  assert.equal(calls,1);
 }
});
test('Invalid manual choices and stale selection do not invoke the provider',async()=>{
 let calls=0;
 const svc=makeService(async()=>{calls++;return {text:'ok'}});
 for(const extra of [{thinking:'auto'},{model:'gemini-live-1'},{model:''},{model:'gemini-2.0-flash'},{model:'gemini-2.5-pro'}]){
   assert.equal((await svc.sendStreaming({...msg,...extra})).ok,false);
 }
 const stale=await svc.sendStreaming({...msg,verifySelection:true});
 assert.equal(stale.staleSelection,true);
 const title=await svc.generateAutoTitle({prompt:'सवाल',localOnly:true});
 assert.equal(title.fallback,true);
 assert.equal(calls,0);
});
test('Delayed model and thinking writes hold Send, preserve drafts, never auto-submit',async()=>{
 let ack,clears=0,requests=0;
 const w={setTimeout,clearTimeout,electronAPI:{on:()=>()=>{},invoke:async name=>{
   if(name.startsWith('chat:set-'))return new Promise(r=>ack=r);
   if(name==='chat:send-text')requests++;
   return null;
 }}};
 w.window=w;
 vm.runInNewContext(fs.readFileSync(require.resolve('../source/dist/chat-workspace.js'),'utf8'),w);
 const ui=w.JasmineChatWorkspace;
 ui.registerHandlers({getSnapshot:()=>({chatId:'test',messages:[]}),clearComposer:()=>clears++,updateChatMessages:()=>{}});
 for(const start of [()=>ui.selectModel('gemini-helium'),()=>ui.selectThinking('high')]){
  const job=start();
  assert.equal(await ui.sendSilentText({prompt:'Draft'}),false);
  assert.equal(clears,0);assert.equal(requests,0);
  ack({ok:true,selected:'gemini-helium',thinking:'high'});
  assert.equal(await job,true);
 }
 assert.equal(requests,0);
});

test('Paid desktop contract rejects mismatches and reads the last provider usage chunk',async()=>{
 const cfg={models:{gemini:'gemini-helium'},thinking:'medium'};
 let calls=0;
 const svc=createDesktopTextChatService({
  getGeminiKey:()=> 'sample',getVoiceBetaManager:()=>({getConfig:()=>cfg}),
  createClient:()=>({models:{generateContentStream:async function* (req){
    assert.equal(req.model,'gemini-helium');
    assert.equal(req.config.thinkingConfig.thinkingLevel,'MEDIUM');
    calls++;
    yield {text:'नमूना'};
    yield {usageMetadata:{totalTokenCount:34,candidatesTokenCount:4,thoughtsTokenCount:5,extra:'unneeded'}};
  }}})});
 const request={...msg,manual:true,verifySelection:true,model:'gemini-helium',thinking:'medium'};
 const r=await svc.sendStreaming(request);
 assert.deepEqual(r.usage,{totalTokenCount:34,candidatesTokenCount:4,thoughtsTokenCount:5});
 assert.equal(r.text,'नमूना');
 cfg.thinking='low';
 assert.equal((await svc.sendStreaming(request)).staleSelection,true);
 assert.equal(calls,1);
});

function stabilityHarness() {
 const events={},rows=[],cfg={models:{gemini:'gemini-4-hydrogen'},thinking:'low'};
 let key='synthetic-A', cleared=0, calls=0, epoch=0;
 const mgr={getConfig:()=>cfg,saveConfig:patch=>{Object.assign(cfg,patch);return {ok:true}}};
 const svc=createDesktopTextChatService({getGeminiKey:()=>key,getVoiceBetaManager:()=>mgr,
   createClient:()=>({models:{generateContent:async()=>{calls++;return {text:'ok'}}}})});
 const sandbox={setTimeout,clearTimeout,electronAPI:{
   on:(ch,fn)=>{events[ch]=fn;return ()=>{}},
   invoke:async(ch,p)=>{
     if(ch==='chat:get-models')return svc.getModels();
     if(ch==='chat:set-model')return svc.setModel(p.model,p.expectedRevision);
     if(ch==='chat:set-thinking')return svc.setThinking(p.thinking,p.expectedRevision);
     if(ch==='chat:send-text')return svc.sendStreaming({...p,manual:true,verifySelection:true});
   }
 }};
 sandbox.window=sandbox;
 vm.runInNewContext(fs.readFileSync(require.resolve('../source/dist/chat-workspace.js'),'utf8'),sandbox);
 const ui=sandbox.JasmineChatWorkspace;
 ui.registerHandlers({getSnapshot:()=>({chatId:'draft',messages:rows,draftStamp:epoch}),
   clearComposer:()=>{cleared++},updateChatMessages:(_,fn)=>{rows.splice(0,rows.length,...fn(rows))}});
 return {svc,events,ui,rows,change:()=>{key='synthetic-B'},type:()=>epoch++,counts:()=>[calls,cleared]};
}
for (const channel of ['chat:model-changed','chat:thinking-changed','voice-beta:config']) {
 test('Late '+channel+' cannot undo a newer confirmed choice',async()=>{
  const {ui,svc,events}=stabilityHarness();
  await ui.refreshModels();
  const before=svc.getModels();
  assert.ok(await ui.selectModel('gemini-helium'));
  assert.ok(await ui.selectThinking('high'));
  for(const revision of [before.revision,undefined]){
   events[channel]({model:before.selected,models:{gemini:before.selected},thinking:before.thinking,revision});
   assert.equal(ui.getState().selectedModel,'gemini-helium');
   assert.equal(ui.getState().thinking,'high');
  }
 });
}
test('Different account invalidates old sends and writes, without revealing credentials',async()=>{
 const {svc,change,ui,rows,counts}=stabilityHarness();
 await ui.refreshModels();
 const before=svc.getModels();
 change();
 assert.equal(await ui.sendSilentText({prompt:'Explain the seasons'}),false);
 assert.deepEqual(counts(),[0,0]);assert.equal(rows.length,0);
 assert.equal(svc.setThinking('high',before.revision).staleSelection,true);
 assert.equal(svc.setModel('gemini-helium',before.revision).staleSelection,true);
 assert.ok(svc.getModels().revision>before.revision);
 assert.doesNotMatch(JSON.stringify(svc.getModels()),/synthetic-[AB]/);
});
test('Rejected send leaves draft intact without extra history or resend',async()=>{
 const {svc,ui,counts,rows}=stabilityHarness();
 await ui.refreshModels();svc.setThinking('high');
 const input={prompt:'sample question',attachments:[{name:'test.txt'}]};
 assert.equal(await ui.sendSilentText(input),false);
 assert.deepEqual(counts(),[0,0]);assert.equal(rows.length,0);
 assert.equal(ui.getState().thinking,'high');
 assert.equal(input.attachments.length,1);
});
test('Accepted response never clears newer typing',async()=>{
 const {ui,rows,counts,type}=stabilityHarness();
 await ui.refreshModels();
 const pending=ui.sendSilentText({prompt:'Explain the seasons'});
 type();
 assert.ok(await pending);assert.equal(rows.length,2);
 assert.deepEqual(counts(),[1,0]);
});

test('Account switch during privacy preview cancels before creating a provider client',async()=>{
 let key='fixture1',clients=0,shown=0;
 const svc=createDesktopTextChatService({
  getGeminiKey:()=>key,
  getPrivacyShield:()=>({prepareOutbound:x=>x}),
  getPermissionManager:()=>({getPolicy:()=>({send_online:'always_preview'})}),
  confirmOutbound:async()=>{shown++;key='fixture2';return {approved:true}},
  createClient:()=>{clients++;throw Error('must not create client')}
 });
 const {selected,thinking,revision}=svc.getModels();
 const result=await svc.sendStreaming({prompt:'Explain the seasons',manual:true,verifySelection:true,
  model:selected,thinking,expectedRevision:revision});
 assert.equal(shown,1);assert.equal(result.staleSelection,true);assert.equal(clients,0);
});
test('Changing the selection and reverting it still invalidates the original revision',()=>{
 const {svc}=stabilityHarness();
 const old=svc.selection();
 const high=svc.setThinking('high',old.revision);
 const low=svc.setThinking('low',high.revision);
 assert.ok(low.revision>high.revision && high.revision>old.revision);
 assert.equal(svc.setThinking('medium',old.revision).staleSelection,true);
 assert.equal(svc.selection().thinking,'low');
});
test('A rejected edit keeps its text and both original messages',async()=>{
 const {svc,ui,rows}=stabilityHarness();
 await ui.refreshModels();
 rows.push({id:'u-100-a',role:'user',text:'original'},{id:'a-100-b',role:'assistant',text:'answer'});
 ui.beginEditMessage('u-100-a','original');
 ui.updateEditDraft('new draft');
 svc.setThinking('high');
 assert.equal(await ui.submitEditMessage('u-100-a'),false);
 assert.deepEqual(rows.map(r=>r.text),['original','answer']);
 assert.equal(ui.getState().editDraft,'new draft');
});
