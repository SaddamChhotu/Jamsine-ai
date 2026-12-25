'use strict'
const {test}=require('node:test'), assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const mod=n=>require('../source/electron/services/memory/'+n)
function fixture(t){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 db.pragma=q=>Object.values(db.prepare('PRAGMA '+q).get()||{})[0]
 db.transaction=fn=>(...args)=>{db.exec('BEGIN');try{const x=fn(...args);db.exec('COMMIT');return x}catch(e){db.exec('ROLLBACK');throw e}}
 mod('schema').migrate(db)
 const s=new (mod('service').MemoryService)({baseDir:'unused',now:()=>1800000000000})
 s.store=new (mod('store').MemoryStore)(db,{now:s.now})
 s.search=new (mod('search').MemorySearch)(s.store)
 s.context=new (mod('context').MemoryContext)(s.store,s.search)
 s.agent=new (mod('recall-agent').RecallAgent)(s.store,s.search)
 s.ready=true
 return {s,db}
}
test('recall cache separates dates, usage and history filters',t=>{
 const {s}=fixture(t)
 const q={query:'atlas violet'}
 assert(s.store.addMemory({text:'Atlas violet',type:'project',actor:'user',origin:'manual'}).ok)
 assert(s.recall(q).items.length>0)
 assert(s.recall(q).cached)
 for(const filter of [{until:s.now()-1000},{since:s.now()+1000},{purpose:'proactive'},{keepNone:true},{includePast:true},{now:s.now()+86400000}]){
  const got=s.recall({...q,...filter})
  assert(!got.cached,JSON.stringify(filter))
  if(filter.until||filter.since)assert.equal(got.items.length,0)
 }
})
test('private input, forgotten turns and pause stay out of results',t=>{
 const {s}=fixture(t)
 assert.equal(s.store.appendTurns({channel:'voice',sessionId:'x',private:true,turns:[{speaker:'user',text:'violet hill'}]}).added,0)
 assert(s.store.addMemory({text:'Atlas violet',type:'project',actor:'user',origin:'manual'}).ok)
 const q={query:'Atlas violet'}
 assert(s.recall(q).items.length>0)
 s.setPaused(true)
 assert.equal(s.recall(q).items.length,0)
 assert.equal(s.recallPack({question:q.query}).reason,'paused')
})
test('latest message in 8001 turns and correct character survive SQL cap',t=>{
 const {s,db}=fixture(t)
 const addSession=db.prepare('INSERT INTO sessions(id,channel,character_id,started_at,last_turn_at) VALUES(?,?,?,?,?)')
 addSession.run('A','voice','desk',1,10000)
 addSession.run('B','voice','other',2,10001)
 const add=db.prepare("INSERT INTO turns(session_id,ts,speaker,channel,text,fold,skel,flags,created_at) VALUES(?,?,'user','voice',?,'','',?,1)")
 db.transaction(()=>{for(let i=1;i<=8001;i++)add.run('A',i,'section-'+i,0)})()
 add.run('A',8002,'hidden-turn',32)
 add.run('B',9000,'wrong-character',0)
 const stats=s.agent._newStats(),talk=s.agent._conversations('desk',new Map(),stats)
 const text=talk.blocks.join('\n')
 assert(text.includes('section-8001'))
 assert(text.indexOf('section-8000')<text.indexOf('section-8001'))
 assert(!text.includes('wrong-character')&&!text.includes('hidden-turn'))
 assert(talk.cutBefore!==null)
})
test('local exact hits do not exhaust the model recall quota',t=>{
 const {s}=fixture(t)
 s.search.recall=()=>({status:'FOUND',items:[{kind:'turn',strong:true,coverage:1}]})
 s.context.formatRecall=()=>'offline match'
 const q={channel:'voice',sessionId:'desk',question:'atlas violet'}
 for(let i=0;i<42;i++)assert.equal(s.recallPack(q).fast,true)
 assert.equal(s._askCount.size,0)
})
test('Hindi lookup, pause reset and memory removal',t=>{
 const {s}=fixture(t)
 const q={query:'नीलकमल दुकान'}
 const saved=s.store.addMemory({text:'नीलकमल दुकान',actor:'user',origin:'manual',type:'project'})
 assert(saved.ok)
 assert(s.recall(q).items.some(i=>i.id===saved.id))
 s.setPaused(true);s.setPaused(false)
 assert(s.forgetMemory(saved.id).ok)
 assert.equal(s.recall(q).items.length,0)
})
test('Hindi recall questions find the named subject without matching filler words',t=>{
 const {s}=fixture(t)
 const saved=s.store.addMemory({text:'नीलकमल दुकान',actor:'user',origin:'manual',type:'project'})
 for(const query of ['नीलकमल वाली बात बताओ','नीलकमल के बारे में याद है?']){
  const result=s.recall({query})
  assert.equal(result.status,'FOUND')
  assert.equal(result.items[0].id,saved.id)
 }
})
test('a date-limited answer excludes adjacent messages beyond both boundaries',t=>{
 const {s}=fixture(t)
 const turns=['past detail','atlas violet','future detail'].map((text,i)=>({text,ts:100+i,speaker:'user'}))
 assert.equal(s.store.appendTurns({channel:'voice',sessionId:'dates',turns}).added,3)
 const query={query:'atlas violet',kinds:['turn']}
 const hit=s.recall({...query,since:101,until:101})
 assert.equal(hit.items.length,1)
 assert.deepEqual(hit.items[0].context.map(row=>row.text),['atlas violet'])
 assert.equal(s.recall({...query,until:0}).items.length,0)
})
test('a late model reply cannot revive paused, changed or expired recall',t=>{
 const {s}=fixture(t)
 const memory=s.store.addMemory({text:'atlas violet',actor:'user',origin:'manual',type:'project'})
 const pack=()=>s.recallPack({question:'atlas violet',forceAgent:true})
 const reply=id=>s.recallFinish({id,text:JSON.stringify({status:'found',answer:'violet',sources:['m'+memory.id]})})
 assert.equal(reply(pack().id).status,'FOUND')
 const paused=pack()
 s.setPaused(true)
 s.setPaused(false)
 assert.equal(reply(paused.id).ok,false)
 const expired=pack()
 s.agent.pending.get(expired.id).at-=mod('config').AGENT.pendingTtlMs+1
 assert.equal(reply(expired.id).ok,false)
 const old=pack()
 assert.ok(s.forgetMemory(memory.id).ok)
 assert.equal(reply(old.id).ok,false)
})
test('summary requests cannot be answered by one exact keyword hit',t=>{
 const {s}=fixture(t)
 s.store.addMemory({text:'atlas violet',actor:'user',origin:'manual',type:'project'})
 for(const question of ['Summarize our discussions','पिछले हफ्ते की सारी बातें बताओ','पूरी बातचीत का सार बताओ']){
  const result=s.recallPack({question,keywords:'atlas violet'})
  assert.equal(result.agent,true,question)
 }
})
test('a spoken Hindi request can save a fact in strict mode without misreading negations or questions',t=>{
 const {s}=fixture(t)
 const {explicitRequest}=mod('selective')
 for(const line of ['याद रखना मत','जैस्मीन याद मत रखना','याद रखती हो मेरा नाम','याद रखना नहीं है','याद रखो मेरा पासवर्ड']){
  assert.equal(explicitRequest(line),false,line)
 }
 const session={channel:'voice',sessionId:'hi'}
 const text='मेरा प्रोजेक्ट नीलकमल है'
 s.store.appendTurns({...session,turns:[{text:'जास्मीन, ये बात याद रखना कि '+text,ts:s.now(),speaker:'user'}]})
 const saved=s.remember({...session,text,source:'voice',type:'project'})
 assert.equal(saved.ok,true,saved.reason)
 assert.ok(saved.id)
 assert.equal(s.recall({query:'नीलकमल',kinds:['memory']}).items[0].id,saved.id)
})
test('rejected and duplicate memories do not spend the remaining session allowance',t=>{
 const {s}=fixture(t)
 s.store.setMeta('selective_mode','legacy')
 const remember=text=>s.remember({text,source:'voice',channel:'voice',sessionId:'demo'})
 const {memoryMaxChars,rememberPerSession}=mod('config').LIMITS
 assert.equal(remember('violet '.repeat(memoryMaxChars)).reason,'too_long')
 assert.ok(remember('Neelkamal project opens at noon').ok)
 for(let i=0;i<rememberPerSession;i++)assert.equal(remember('Neelkamal project opens at noon').duplicate,true)
 assert.ok(remember('I prefer reading in Hindi').ok)
 assert.equal(s.store.listMemories().length,2)
})
test('forget by a shared name does not silently choose one of two entries',t=>{
 const {s}=fixture(t)
 for(const text of ['Neelkamal shop opens at noon','Neelkamal shop closes at night']){
  assert.ok(s.store.addMemory({text,actor:'user',origin:'manual',type:'project'}).ok)
 }
 assert.equal(s.forgetByQuery({query:'Neelkamal shop'}).ok,false)
 assert.equal(s.store.listMemories().length,2)
 assert.equal(s.forgetByQuery({query:'Neelkamal shop opens at noon'}).ok,true)
 assert.equal(s.store.listMemories().length,1)
})

test('Hindi consent distinguishes dislike, refusal and an explicit save',t=>{
 for(const [request,fact,ok] of [
 ['याद रखना मना है मेरा प्रोजेक्ट नीलकमल है','मेरा प्रोजेक्ट नीलकमल है',false],
 ['याद रखना ये सेव ना करना मेरा प्रोजेक्ट नीलकमल है','मेरा प्रोजेक्ट नीलकमल है',false],
 ['जास्मीन मेरा प्रोजेक्ट नीलकमल है याद रख लेना','मेरा प्रोजेक्ट नीलकमल है',true],
 ['मुझे चीनी पसंद नहीं है, याद रख लेना','मुझे चीनी पसंद नहीं है',true],
 ['याद रखना मुझे नीली चाय पसंद नहीं है','मुझे नीली चाय पसंद नहीं है',true]]){
  const {s}=fixture(t),session={channel:'voice',sessionId:'q'}
  s.store.appendTurns({...session,turns:[{text:request,speaker:'user',ts:s.now()}]})
  assert.equal(s.remember({...session,text:fact,source:'voice'}).ok,ok,request)
  assert.equal(s.store.listMemories().length,Number(ok))
 }
})
test('shared session does not leak adjacent character turns into search or model context',t=>{
 const {s}=fixture(t)
 for(const [characterId,text] of [['desk','atlas violet'],['other','unrelated example']])
  s.store.appendTurns({channel:'voice',sessionId:'qa',characterId,turns:[{text,speaker:'user',ts:s.now()}]})
 const q=s.recall({characterId:'desk',query:'atlas violet',kinds:['turn']})
 assert.equal(q.items[0].context.length,1)
 assert.doesNotMatch(s.agent._conversations('desk',new Map(),s.agent._newStats()).blocks.join(' '),/unrelated example/)
})
test('a new unrelated save does not cancel a pending answer',t=>{
 const {s}=fixture(t)
 const rec=s.remember({text:'violet atlas',source:'user'})
 const pack=s.recallPack({question:'violet atlas',forceAgent:true})
 s.remember({text:'garden plants',source:'user'})
 assert.equal(s.recallFinish({id:pack.id,text:JSON.stringify({status:'found',answer:'violet',sources:['m'+rec.id]})}).status,'FOUND')
})
test('updated and forgotten facts disappear from both indexes but manual notes survive and failed sync is reported',t=>{
 const {s}=fixture(t),fs=require('fs'),path=require('path')
 const {syncMemoryCoreToFiles}=require('../source/electron/services/file-memory/sync-bridge')
 const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'JasmineMem-')),boot=path.join(dir,'boot')
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 fs.mkdirSync(boot)
 const indexes=[dir,boot].map(x=>path.join(x,'MEMORY.md'))
 fs.writeFileSync(indexes[1],'- [project] handwritten')
 const sync=()=>syncMemoryCoreToFiles({memoryService:s,fileMemoryService:{current:()=>({dir})},bootstrapDir:boot})
 const id=s.remember({text:'violet atlas',source:'user',type:'project'}).id
 assert.ok(sync().ok)
 s.updateMemory(id,{text:'green atlas'})
 const write=fs.writeFileSync
 try{fs.writeFileSync=()=>{throw Error('ENOSPC')};assert.equal(sync().ok,false)}finally{fs.writeFileSync=write}
 assert.ok(sync().ok)
 for(const p of indexes){assert.doesNotMatch(fs.readFileSync(p,'utf8'),/violet/);assert.match(fs.readFileSync(p,'utf8'),/green/)}
 s.forgetMemory(id)
 assert.ok(sync().ok)
 for(const p of indexes){assert.doesNotMatch(fs.readFileSync(p,'utf8'),/atlas/);assert.match(fs.readFileSync(p,'utf8'),/handwritten/)}
})

test('an older bilingual profile retires the English index copy after edit and refuses incomplete reads',t=>{
 const {s}=fixture(t),fs=require('fs'),path=require('path')
 const {syncMemoryCoreToFiles}=require('../source/electron/services/file-memory/sync-bridge')
 const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'JasmineMem-')),boot=path.join(dir,'boot')
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 fs.mkdirSync(boot)
 const sync=()=>syncMemoryCoreToFiles({memoryService:s,fileMemoryService:{current:()=>({dir})},bootstrapDir:boot})
 fs.writeFileSync(path.join(dir,'learned-profile.md'),'---\nname: learned-profile\n---\n## Remembered Facts\n- [project] मेरा प्रोजेक्ट पुराना है (Old project)\n')
 const indexes=[dir,boot].map(x=>path.join(x,'MEMORY.md'))
 for(const p of indexes)fs.writeFileSync(p,'- [project] Old project\n- [project] personal note\n')
 s.remember({text:'New project',source:'user',type:'project'})
 assert.ok(sync().ok)
 for(const p of indexes){const text=fs.readFileSync(p,'utf8');assert.doesNotMatch(text,/Old project/);assert.match(text,/personal note/)}
 const original=fs.readFileSync(indexes[0],'utf8')
 s.listMemories=()=>({ok:false})
 assert.equal(sync().ok,false)
 assert.equal(fs.readFileSync(indexes[0],'utf8'),original)
})
