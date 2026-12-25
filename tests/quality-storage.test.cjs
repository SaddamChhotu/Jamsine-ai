'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),Module=require('node:module')
const {LocalNotesTasksStore}=require('../source/electron/services/notes-tasks-store')
const {create}=require('../source/electron/services/organization')
require('../source/dist/switch')
test('missing chats and metadata with a previous project file cannot become an empty profile',async t=>{
 const dir=temp(t),store={save:async()=>true}
 fs.writeFileSync(path.join(dir,'chat-organization.json.previous'),'{}')
 const org=create(dir,store,{})
 assert.equal(org.state().error,'HISTORY')
 assert.equal(await store.save([]),false)
})
async function voiceRetry(){
 const notices=[]
 const s={active:'A',account:'one',rows:[{id:'A'},{id:'B'}],files:[],ready:true,live:true,lane:'beta',device:1,
  api:async name=>name==='select'?{ok:true}:true,
  stop:async()=>{s.connected=s.live=false},connect:async()=>{throw Error('offline')},
  commit:(_,target)=>{s.active=target.id}}
 const c=globalThis.JasmineChatFlow.coordinator(()=>s,n=>notices.push(n),()=>new Promise(()=>{}))
 c.request({id:'B'})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(c.processing,false)
 assert.ok(notices.at(-1).retry)
 return {s,c,notices}
}
test('voice retry refuses a changed microphone even if connection succeeded',async()=>{
 const {s,c,notices}=await voiceRetry()
 s.connect=async()=>{s.device++;s.live=s.connected=true}
 await c.retry()
 assert.equal(s.live,false)
 assert.ok(notices.at(-1).retry)
})
test('voice retry cancelled by lock cannot leave a retry prompt or live mic',async()=>{
 const {s,c,notices}=await voiceRetry()
 s.connect=async()=>{s.locked=true;c.reset();s.live=s.connected=true}
 await c.retry()
 assert.equal(s.live,false)
 assert.equal(notices.at(-1).retry,false)
})
const original=Module._load
let ReminderService
try{
 Module._load=function(id,...args){return id==='electron'?{}:original.call(this,id,...args)}
 ;({ReminderService}=require('../source/electron/services/reminder-service'))
}finally{Module._load=original}
function temp(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jasmine-quality-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 return dir
}
function fault(fn){
 const rename=fs.renameSync
 try{fs.renameSync=()=>{throw Object.assign(Error('No space'),{code:'ENOSPC'})};return fn()}
 finally{fs.renameSync=rename}
}
for(const kind of ['Notes','Tasks'])test(kind+' refuses corrupted and invalid replacement data',t=>{
 const dir=temp(t),file=path.join(dir,'rows.json')
 const store=new LocalNotesTasksStore({paths:{getNotesPath:()=>file,getTasksPath:()=>file}})
 const write=x=>store['write'+kind](x)
 write([{title:'first'}])
 const saved=fs.readFileSync(file)
 assert.throws(()=>write({}))
 assert.deepEqual(fs.readFileSync(file),saved)
 assert.throws(()=>fault(()=>write([{title:'second'}])))
 assert.deepEqual(fs.readdirSync(dir),['rows.json'])
 for(const bad of ['{','{}','[null]']){
  fs.writeFileSync(file,bad)
  assert.throws(()=>write([]))
  assert.equal(fs.readFileSync(file,'utf8'),bad)
 }
})
test('reminder write failure never reports success or leaves a phantom item',t=>{
 const service=new ReminderService({userDataDir:temp(t),log:()=>{}})
 assert.equal(fault(()=>service.add({title:'first'})).ok,false)
 assert.equal(service.list().reminders.length,0)
 const r=service.add({title:'retry'})
 assert(r.ok)
 assert.equal(fault(()=>service.cancel(r.reminder.id)).ok,false)
 assert.equal(fault(()=>service.complete(r.reminder.id)).ok,false)
 assert.equal(service.list().reminders.length,1)
})
test('corrupt reminders cannot be silently replaced',t=>{
 const dir=temp(t),file=path.join(dir,'reminders.json')
 fs.writeFileSync(file,'{')
 const service=new ReminderService({userDataDir:dir,log:()=>{}})
 assert.equal(service.add({title:'first'}).ok,false)
 assert.equal(fs.readFileSync(file,'utf8'),'{')
})
test('a due reminder is retried after failed save and dispatched only once',t=>{
 const dir=temp(t),file=path.join(dir,'reminders.json')
 const events=[]
 fs.writeFileSync(file,JSON.stringify([{id:'abc',title:'demo',status:'pending',dueAt:1}]))
 const init=()=>new ReminderService({userDataDir:dir,onFire:x=>events.push(x.id),log:()=>{}})
 const service=init()
 fault(()=>service._checkDue())
 assert.deepEqual(events,[])
 service._checkDue();init()._checkDue()
 assert.deepEqual(events,['abc'])
})

for(const kind of ['Notes','Tasks'])test(kind+' merges independent rows, never overwrites concurrent edits',t=>{
 const file=path.join(temp(t),'rows.json'),paths={getNotesPath:()=>file,getTasksPath:()=>file}
 const a=new LocalNotesTasksStore({paths}),b=new LocalNotesTasksStore({paths})
 const read=s=>s['read'+kind](),write=(s,x)=>s['write'+kind](x)
 write(a,[{id:'one',title:'first'}])
 const stale=read(a)
 write(b,[...read(b),{id:'two',title:'other'}])
 write(a,[...stale,{id:'three',title:'third'}])
 assert.equal(read(a).length,3)
 const left=read(a),right=read(b)
 left[0].title='left';right[0].title='right'
 write(b,right)
 assert.throws(()=>write(a,left))
 assert.equal(read(b)[0].title,'right')
})
test('real recovery history blocks empty startup but a fresh snapshot does not',async t=>{
 const safe={isEncryptionAvailable:()=>true,encryptString:t=>Buffer.from(t),decryptString:b=>b.toString()}
 for(const used of [false,true]){
  const dir=temp(t),store={save:async()=>true}
  require('../source/electron/services/organization').snapshot(dir,safe,used?Buffer.from('[{"id":"old","messages":[]}]'):null,null)
  const org=create(dir,store,safe)
  assert.equal(org.state().error,used?'HISTORY':undefined)
  if(used)assert.equal(await store.save([]),false)
 }
})
test('explicit past reminder is rejected, failed notification retries once after recovery',t=>{
 const dir=temp(t)
 let sent=0,available=false
 const r=new ReminderService({userDataDir:dir,log:()=>{},onFire:()=>{if(!available)throw Error('offline');sent++}})
 assert.equal(r.add({title:'old',dueAt:Date.now()-50}).ok,false)
 fs.writeFileSync(path.join(dir,'reminders.json'),JSON.stringify([{id:'x',status:'pending',dueAt:1,title:'test'}]))
 r._checkDue()
 assert.equal(r.list().reminders.length,1)
 available=true
 r._checkDue();r._checkDue()
 assert.equal(sent,1)
 assert.equal(r.list().reminders.length,0)
})
test('reselecting current chat cancels an uncommitted switch',async()=>{
 let resolve
 const hold=new Promise(r=>resolve=r)
 const s={active:'A',account:'one',rows:[{id:'A'},{id:'B'}],files:[],ready:true,live:false,
  api:async n=>n==='hold'?hold:n==='select'?{ok:true}:true,
  commit:(_,target)=>{s.active=target.id}}
 const c=globalThis.JasmineChatFlow.coordinator(()=>s,()=>{})
 c.request({id:'B'});await new Promise(r=>setImmediate(r))
 c.request({id:'A'});resolve(true);await new Promise(r=>setImmediate(r))
 assert.equal(s.active,'A')
})

test('reselecting A while B is being saved restores A and its draft',async()=>{
 let resolve
 const saved=new Promise(r=>resolve=r)
 const s={active:'A',account:'one',rows:[{id:'A'},{id:'B'}],text:'draft',files:['one'],ready:true,live:false,
  api:async (n,x)=>n==='select'?(x.id==='B'?saved:{ok:true}):true,
  commit:(_,target,draft)=>Object.assign(s,{active:target.id,...draft})}
 const c=globalThis.JasmineChatFlow.coordinator(()=>s,()=>{})
 c.request({id:'B'});await new Promise(r=>setImmediate(r))
 c.request({id:'A'});resolve({ok:true});await new Promise(r=>setImmediate(r))
 assert.equal(s.active,'A')
 assert.equal(s.text,'draft');assert.deepEqual(s.files,['one'])
 assert.equal(c.processing,false)
})

test('failed simultaneous reminders beyond the finished history cap are still pending',t=>{
 const dir=temp(t),file=path.join(dir,'reminders.json')
 const rows=Array.from({length:205},(_,i)=>({id:String(i),title:'test',dueAt:1,status:'pending'}))
 fs.writeFileSync(file,JSON.stringify(rows))
 const r=new ReminderService({userDataDir:dir,log:()=>{}})
 r._dispatch=()=>false
 r._checkDue()
 assert.equal(JSON.parse(fs.readFileSync(file)).filter(x=>x.status==='pending').length,205)
 r._dispatch=()=>true
 r._checkDue()
 assert.equal(JSON.parse(fs.readFileSync(file)).length,200)
})
