'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const mobile='jasmine-mobile-bridge'
const assert=(ok,msg='INVALID')=>{if(!ok)throw Error(msg)}
const id=x=>typeof x==='string'&&x.trim().length>0&&x.length<=512
const unique=a=>a.every(id)&&new Set(a).size===a.length
const hash=b=>crypto.createHash('sha256').update(b).digest('hex')
const read=p=>{try{return fs.readFileSync(p)}catch(e){if(e.code!=='ENOENT')throw e;return null}}
function atomic(p,data){
 const tmp=p+'.'+crypto.randomUUID()+'.tmp'
 const fd=fs.openSync(tmp,'wx',0o600)
 try{
  try{fs.writeFileSync(fd,data);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  fs.renameSync(tmp,p)
 }catch(error){
  try{fs.unlinkSync(tmp)}catch{}
  throw error
 }
}
function history(raw){
 let a=JSON.parse(raw.toString().replace(/^\uFEFF/,''))
 if(typeof a==='string')a=JSON.parse(a.replace(/^\uFEFF/,''))
 if(a&&typeof a==='object'&&!Array.isArray(a)&&id(a.id)&&Array.isArray(a.messages))a=[a]
 assert(Array.isArray(a)&&unique(a.map(x=>x?.id))&&a.every(x=>Array.isArray(x.messages)&&x.messages.every(m=>m&&typeof m==='object'&&!Array.isArray(m))),'HISTORY')
 return a
}
const colors=['cyan','violet','amber','green','rose']
const MAX_DESC=300,MAX_INST=12000,MAX_FILES=15,MAX_FILE_BYTES=15*1024*1024
const SAFE_STORED=/^[a-zA-Z0-9._-]{1,160}$/
const TEXT_EXT=/\.(txt|md|markdown|json|csv|tsv|xml|ya?ml|ini|cfg|conf|env|log|html?|css|scss|js|cjs|mjs|ts|tsx|jsx|py|java|kt|go|rs|rb|php|sh|bat|cmd|ps1|sql|c|cpp|h|hpp|cs|swift|dart|toml)$/i
const EXT_MIME={'.pdf':'application/pdf','.txt':'text/plain','.md':'text/markdown','.json':'application/json','.csv':'text/csv','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.doc':'application/msword'}
function name(s){
 assert(typeof s==='string'&&!/[\x00-\x1f]/.test(s),'NAME')
 const n=s.normalize('NFC').trim().replace(/\s+/gu,' ')
 assert(n&&Array.from(n).length<=80,'NAME')
 return n
}
function cleanDesc(s){
 if(s===undefined||s===null)return ''
 assert(typeof s==='string'&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s),'DESCRIPTION')
 const v=s.normalize('NFC').trim().replace(/\s+/gu,' ')
 assert(Array.from(v).length<=MAX_DESC,'DESCRIPTION')
 return v
}
function cleanInst(s){
 if(s===undefined||s===null)return ''
 assert(typeof s==='string'&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s),'INSTRUCTIONS')
 const v=s.replace(/\r\n?/g,'\n').normalize('NFC').trim()
 assert(Array.from(v).length<=MAX_INST,'INSTRUCTIONS')
 return v
}
function cleanFileName(s){
 assert(typeof s==='string'&&!/[\x00-\x1f/\\]/.test(s),'FILE_NAME')
 const n=path.basename(s.normalize('NFC').trim())
 assert(n&&n!=='.'&&n!=='..'&&Array.from(n).length<=180,'FILE_NAME')
 return n
}
function validateFile(f){
 assert(f&&typeof f==='object'&&!Array.isArray(f),'FILE')
 assert(id(f.id)&&f.id.length<=128,'FILE')
 cleanFileName(f.name)
 assert(typeof f.mimeType==='string'&&f.mimeType.length>0&&f.mimeType.length<=120,'FILE')
 assert(stamp(f.size)&&f.size<=MAX_FILE_BYTES,'FILE')
 assert(typeof f.storedName==='string'&&SAFE_STORED.test(f.storedName)&&f.storedName!=='.'&&f.storedName!=='..','FILE')
 assert(stamp(f.addedAt),'FILE')
}
const stamp=x=>Number.isSafeInteger(x)&&x>=0
function validate(d){
 assert(d?.schemaVersion===1&&stamp(d.revision)&&Array.isArray(d.projects)&&Array.isArray(d.links),'SCHEMA')
 assert(unique(d.projects.map(p=>p.id))&&unique(d.projects.map(p=>name(p.name).toLowerCase())),'DUPLICATE')
 for(const p of d.projects){
  assert(colors.includes(p.color)&&stamp(p.position)&&stamp(p.createdAt)&&stamp(p.updatedAt))
  if(p.description!==undefined)cleanDesc(p.description)
  if(p.instructions!==undefined)cleanInst(p.instructions)
  if(p.files!==undefined){
   assert(Array.isArray(p.files)&&p.files.length<=MAX_FILES,'FILES')
   for(const f of p.files)validateFile(f)
   assert(unique(p.files.map(f=>f.id))&&unique(p.files.map(f=>f.storedName)),'FILES')
  }
 }
 const ids=new Set(d.projects.map(p=>p.id))
 assert(unique(d.links.map(l=>l.chatId))&&d.links.every(l=>l.chatId!==mobile&&(l.projectId===null||ids.has(l.projectId))&&[l.archivedAt,l.pinnedAt].every(v=>v===null||stamp(v))))
 if(d.pending)assert(id(d.pending.chatId)&&id(d.pending.operationId)&&d.pending.chatId!==mobile&&ids.has(d.pending.projectId))
 return d
}
function attachmentList(org) {
 const entries=[]
 if(!org)return entries
 const doc=validate(JSON.parse(org))
 for(const p of doc.projects)for(const f of p.files||[]){
  assert(/^[a-zA-Z0-9_-]+$/.test(p.id),'PROJECT_ID')
  entries.push({projectId:p.id,storedName:f.storedName,size:f.size})
 }
 return entries
}
function attachmentSource(dir,{projectId,storedName,size}){
 let src=dir
 for(const name of ['project-files',projectId,storedName]){
  src=path.join(src,name)
  assert(!fs.lstatSync(src).isSymbolicLink(),'ATTACHMENT_LINK')
 }
 const data=fs.readFileSync(src)
 assert(data.length===size,'ATTACHMENT_CHANGED')
 return data
}
function snapshot(dir,safe,raw,org,prefs={}){
 assert(safe.isEncryptionAvailable(),'NO_ENCRYPTION')
 const saves=path.join(dir,'sidebar-recovery')
 fs.mkdirSync(saves,{recursive:true})
 const obj={version:1,prefs,files:{}}
 for(const [key,b] of Object.entries({'chats.json':raw,'chat-organization.json':org})){
  obj.files[key]=b?{sha256:hash(b),size:b.length,data:b.toString('base64')}:null
 }
 const file=path.join(saves,crypto.randomUUID()+'.bin')
 // Keep each encrypted attachment separate to bound peak memory. Publish the index last.
 obj.attachments=attachmentList(org)
 if(obj.attachments.length)fs.mkdirSync(file+'.parts',{mode:0o700})
 for(const [i,meta] of obj.attachments.entries()){
  const bytes=attachmentSource(dir,meta),part=path.join(file+'.parts',i+'.enc')
  meta.sha256=hash(bytes)
  atomic(part,safe.encryptString(bytes.toString('base64')))
  assert(hash(Buffer.from(safe.decryptString(read(part)),'base64'))===meta.sha256,'VERIFY_ATTACHMENT')
 }
 const text=JSON.stringify(obj)
 atomic(file,safe.encryptString(text))
 assert(safe.decryptString(read(file))===text,'VERIFY')
 return file
}
function restore(file,safe,emptyDir,{allowMetadataOnly=false}={}){
 const data=JSON.parse(safe.decryptString(fs.readFileSync(file)))
 assert(data.version===1)
 const checked=new Map()
 for(const key of ['chats.json','chat-organization.json']){
  const item=data.files[key]
  if(!item)continue
  const b=Buffer.from(item.data,'base64')
  assert(hash(b)===item.sha256&&b.length===item.size)
  if(key==='chats.json')history(b)
  else validate(JSON.parse(b))
  checked.set(key,b)
 }
 const expected=attachmentList(checked.get('chat-organization.json'))
 const parts=data.attachments
 if(!parts&&expected.length)assert(allowMetadataOnly,'LEGACY_METADATA_ONLY')
 if(parts)assert(Array.isArray(parts)&&parts.length===expected.length,'ATTACHMENT_COUNT')
 const decode=(meta,i)=>{
  const entry=parts[i]
  assert(entry.projectId===meta.projectId&&entry.storedName===meta.storedName&&entry.size===meta.size,'ATTACHMENT_INDEX')
  const part=path.join(file+'.parts',i+'.enc')
  assert(!fs.lstatSync(file+'.parts').isSymbolicLink()&&!fs.lstatSync(part).isSymbolicLink(),'ATTACHMENT_LINK')
  const bytes=Buffer.from(safe.decryptString(fs.readFileSync(part)),'base64')
  assert(bytes.length===meta.size&&hash(bytes)===entry.sha256,'ATTACHMENT_HASH')
  return bytes
 }
 if(parts)for(const [i,meta] of expected.entries())decode(meta,i)
 fs.mkdirSync(emptyDir,{recursive:false})
 if(parts)for(const [i,meta] of expected.entries()){
  const dest=path.join(emptyDir,'project-files',meta.projectId)
  fs.mkdirSync(dest,{recursive:true,mode:0o700})
  atomic(path.join(dest,meta.storedName),decode(meta,i))
 }
 for(const [key,b] of checked)atomic(path.join(emptyDir,key),b)
 return data.prefs
}
function create(dir,store,safe){
 const file=path.join(dir,'chat-organization.json'),src=path.join(dir,'chats.json')
 const initial={schemaVersion:1,revision:0,projects:[],links:[]}
 let d,blocked=false,broken=false,linkPending=false,seen=false,last,original,known=new Set()
 function hasRecoveryHistory(){
  const saves=path.join(dir,'sidebar-recovery')
  if(!fs.existsSync(saves))return false
  for(const entry of fs.readdirSync(saves)){
   if(!entry.endsWith('.bin'))continue
   const data=JSON.parse(safe.decryptString(read(path.join(saves,entry))))
   assert(data.version===1&&data.files,'RECOVERY')
   if(data.files['chats.json']||data.files['chat-organization.json'])return true
  }
  return false
 }
 function load(){
  const raw=read(src)
  if(!raw){
   assert(!seen&&!read(file)&&!read(file+'.previous')&&!read(src+'.tmp')&&!read(src+'.quit.tmp')&&!read(path.join(dir,'memory.db'))&&!hasRecoveryHistory(),'MISSING')
   return null
  }
  const chats=history(raw);seen=true;return chats
 }
 function commit(next){
  assert(!blocked&&!broken,'READ_ONLY')
  if(seen&&!fs.existsSync(src)){blocked=true;throw Error('MISSING')}
  validate(next)
  const prev=read(file)
  assert((prev?hash(prev):null)===last,'STALE')
  // A first folder can be created before the renderer saves its first chat.
  // Only initialize a confirmed fresh profile. Never replace existing history.
  if(!seen&&!prev){
   assert(!read(src+'.tmp')&&!read(src+'.quit.tmp')&&!read(file+'.previous'),'MISSING')
   fs.writeFileSync(src,'[]',{flag:'wx',mode:0o600,flush:true})
   seen=true
  }
  if(prev)atomic(file+'.previous',prev)
  const data=JSON.stringify(next)
  atomic(file,data);last=hash(data);d=next
 }
 try{original=load();known=new Set((original||[]).map(c=>c.id))}catch{blocked=true}
 try{
  const raw=read(src),org=read(file)
  last=org?hash(org):null
  if(!blocked){
   d=org?validate(JSON.parse(org)):initial
   if(!org){
    assert(!read(file+'.previous'),'MISSING_ORG')
    snapshot(dir,safe,raw,null)
    const again=read(src);assert((raw?hash(raw):null)===(again?hash(again):null),'CHANGED')
    // Leave a brand new profile uninitialized until its first real chat.
    if(raw)commit(initial)
   }
  }
 }catch{broken=true}
 function reconcile(rows,removed=[]){
  if(broken||blocked)return
  const n=structuredClone(d),ids=new Set(rows.map(c=>c.id)),gone=new Set(removed)
  n.links=n.links.filter(l=>!gone.has(l.chatId)||ids.has(l.chatId))
  if(n.pending&&ids.has(n.pending.chatId)){
   const {chatId,projectId}=n.pending
   n.links=n.links.filter(l=>l.chatId!==chatId)
   n.links.push({chatId,projectId,pinnedAt:null,archivedAt:null})
   delete n.pending
  }
  if(JSON.stringify(n)!==JSON.stringify(d)||!last){n.revision++;commit(n)}
 }
 if(original&&!broken)try{
  reconcile(original,d.links.map(l=>l.chatId).filter(k=>!known.has(k)))
  if(d.pending){const n=structuredClone(d);delete n.pending;n.revision++;commit(n)}
 }catch{broken=true}
 original=null
 const save=store.save.bind(store)
 store.load=async()=>{
  assert(!blocked,'HISTORY')
  try{
   const raw=await fs.promises.readFile(src)
   const rows=history(raw)
   store.recordDiskText?.(raw,src)
   return rows
  }catch(e){if(e.code==='ENOENT'&&!seen)return null;blocked=true;throw Error('HISTORY')}
 }
 store.save=async input=>{
  if(blocked)return false
  let rows
  try{rows=history(typeof input==='string'?input:JSON.stringify(input));if(seen&&!fs.existsSync(src)){blocked=true;return false}}catch{return false}
  if(!await save(input))return false
  seen=true
  try{
   const ids=new Set(rows.map(c=>c.id))
   const removed=[...known].filter(k=>!ids.has(k));known=ids
   if(d?.pending||removed.length||!last)reconcile(rows,removed)
  }catch{linkPending=!!d?.pending;broken=true}
  return true
 }
 const state=()=>blocked?{error:'HISTORY'}:broken?{error:'ORGANIZATION',...(linkPending?{linkPending:true}:{})}:structuredClone(d)
 const filesRoot=path.join(dir,'project-files')
 function safeDirFor(projectId){
  assert(id(projectId)&&!/[/\\]|\.\./.test(projectId),'PROJECT_ID')
  const p=path.resolve(filesRoot,projectId)
  assert(p.startsWith(path.resolve(filesRoot)+path.sep),'PROJECT_ID')
  return p
 }
 function safeFileFor(projectId,storedName){
  assert(typeof storedName==='string'&&SAFE_STORED.test(storedName)&&storedName!=='.'&&storedName!=='..','FILE')
  const base=safeDirFor(projectId),full=path.resolve(base,storedName)
  assert(full.startsWith(base+path.sep),'FILE')
  return full
 }
 function mutate({expectedRevision,action,payload:p={}}){
  assert(!blocked&&!broken,'READ_ONLY')
  assert(expectedRevision===d.revision,'STALE')
  const n=structuredClone(d),now=Date.now(),project=n.projects.find(x=>x.id===p.projectId)
  let cleanupPath=null,cleanupDir=null
  if(action==='create'){
   const pos=n.projects.length
   const color=p.color!==undefined?(assert(colors.includes(p.color),'COLOR'),p.color):colors[pos%colors.length]
   const entry={id:crypto.randomUUID(),name:name(p.name),createdAt:now,updatedAt:now,position:pos,color}
   const desc=cleanDesc(p.description),inst=cleanInst(p.instructions)
   if(desc)entry.description=desc
   if(inst)entry.instructions=inst
   n.projects.push(entry)
  }else if(action==='rename'){
   assert(project);project.name=name(p.name);project.updatedAt=now
  }else if(action==='update'){
   assert(project)
   if(p.name!==undefined)project.name=name(p.name)
   if(p.color!==undefined){assert(colors.includes(p.color),'COLOR');project.color=p.color}
   if(p.description!==undefined){
    const desc=cleanDesc(p.description)
    if(desc)project.description=desc;else delete project.description
   }
   if(p.instructions!==undefined){
    const inst=cleanInst(p.instructions)
    if(inst)project.instructions=inst;else delete project.instructions
   }
   project.updatedAt=now
  }else if(action==='addFiles'){
   assert(project&&Array.isArray(p.files)&&p.files.length>0,'FILES')
   const list=Array.isArray(project.files)?project.files:[]
   assert(list.length+p.files.length<=MAX_FILES,'FILES')
   for(const f of p.files){validateFile(f);list.push(f)}
   project.files=list;project.updatedAt=now
  }else if(action==='removeFile'){
   assert(project&&id(p.fileId),'FILE')
   const list=Array.isArray(project.files)?project.files:[]
   const target=list.find(f=>f.id===p.fileId)
   assert(target,'FILE')
   const nextFiles=list.filter(f=>f.id!==p.fileId)
   if(nextFiles.length)project.files=nextFiles;else delete project.files
   project.updatedAt=now
   cleanupPath=safeFileFor(project.id,target.storedName)
  }else if(action==='delete'){
   assert(project&&!n.pending)
   n.projects=n.projects.filter(x=>x!==project)
   for(const l of n.links)if(l.projectId===p.projectId)l.projectId=null
   cleanupDir=safeDirFor(project.id)
  }else{
   const rows=known
   assert(id(p.chatId)&&p.chatId!==mobile)
   const exists=rows.has(p.chatId)
   if(action==='reserve'){
    assert(!exists&&project&&!n.pending)
    n.pending={operationId:crypto.randomUUID(),chatId:p.chatId,projectId:p.projectId}
   }else{
    assert(exists,'SAVE_FIRST')
    let l=n.links.find(x=>x.chatId===p.chatId)
    if(!l)n.links.push(l={chatId:p.chatId,projectId:null,pinnedAt:null,archivedAt:null})
    if(action==='move'){assert(project||p.projectId===null);l.projectId=p.projectId}
    else if(action==='pin')l.pinnedAt=l.pinnedAt?null:now
    else if(action==='archive')l.archivedAt=l.archivedAt?null:now
    else throw Error('ACTION')
   }
  }
  n.links=n.links.filter(x=>x.projectId||x.archivedAt||x.pinnedAt)
  n.revision++;commit(n)
  if(cleanupPath){try{fs.unlinkSync(cleanupPath)}catch{}}
  if(cleanupDir){try{fs.rmSync(cleanupDir,{recursive:true,force:true})}catch{}}
  return state()
 }
 async function attachFiles(projectId,expectedRevision,sourcePaths,authorize=()=>true){
  assert(!blocked&&!broken,'READ_ONLY')
  assert(expectedRevision===d.revision,'STALE')
  const project=d.projects.find(x=>x.id===projectId)
  assert(project,'PROJECT')
  assert(Array.isArray(sourcePaths)&&sourcePaths.length>0,'FILES')
  const existing=Array.isArray(project.files)?project.files.length:0
  const room=MAX_FILES-existing
  assert(room>0,'MAX_FILES')
  const dirPath=safeDirFor(projectId)
  fs.mkdirSync(dirPath,{recursive:true,mode:0o700})
  const written=[],metas=[],now=Date.now()
  try{
   for(const rawPath of sourcePaths){
    if(metas.length>=room)break
    if(typeof rawPath!=='string'||!rawPath.trim())continue
    const st=await fs.promises.lstat(rawPath)
    if(!st.isFile()||st.size>MAX_FILE_BYTES)continue
    const display=cleanFileName(path.basename(rawPath))
    const ext=path.extname(display).toLowerCase().replace(/[^a-z0-9.]/g,'').slice(0,16)
    const fid=crypto.randomUUID()
    const storedName=`${fid}${ext}`
    const dest=safeFileFor(projectId,storedName)
    const data=await fs.promises.readFile(rawPath)
    assert(data.length===st.size,'FILE_CHANGED')
    assert(authorize(),'UNAVAILABLE')
    const handle=await fs.promises.open(dest,'wx',0o600)
    written.push(dest)
    try{await handle.writeFile(data);await handle.sync()}finally{await handle.close()}
    metas.push({id:fid,name:display,mimeType:EXT_MIME[ext]||(TEXT_EXT.test(display)?'text/plain':'application/octet-stream'),size:st.size,storedName,addedAt:now})
   }
   assert(authorize(),'UNAVAILABLE')
   assert(metas.length>0,'NO_VALID_FILES')
   return mutate({expectedRevision,action:'addFiles',payload:{projectId,files:metas}})
  }catch(err){
   for(const f of written){try{fs.unlinkSync(f)}catch{}}
   throw err
  }
 }
 function resolveFilePath(projectId,fileId){
  if(blocked||broken||!d)return null
  const project=d.projects.find(x=>x.id===projectId)
  const file=project?.files?.find(f=>f.id===fileId)
  if(!file)return null
  const full=safeFileFor(project.id,file.storedName)
  return fs.existsSync(full)?full:null
 }
 function getProjectForChat(chatId){
  if(blocked||broken||!d||!chatId)return null
  const link=d.links.find(l=>l.chatId===chatId&&l.projectId)
  if(!link)return null
  const project=d.projects.find(x=>x.id===link.projectId)
  if(!project)return null
  return {...project,description:project.description||'',instructions:project.instructions||'',files:referenceFiles(project)}
 }
 function fileStatus(projectId){
  const project=!broken&&!blocked&&d?.projects.find(x=>x.id===projectId)
  return project?referenceFiles(project).map(({id,status})=>({id,status})):[]
 }
 function referenceFiles(project){
  let excerptBudget=12000
  const files=(project.files||[]).map(f=>{
   let full=null,excerpt=''
   try{full=safeFileFor(project.id,f.storedName);if(!fs.existsSync(full))full=null}catch{full=null}
   let status=!full?'Missing':!excerptBudget?'Text budget used':'Name only'
   if(full&&excerptBudget>0&&f.size<=256*1024&&(TEXT_EXT.test(f.name)||String(f.mimeType||'').startsWith('text/'))){
    try{
     const txt=new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(full)).trim()
     if(txt.includes('\0'))throw Error('Binary')
     if(txt){
      const slice=txt.slice(0,Math.min(4000,excerptBudget)).replace(/[\uD800-\uDBFF]$/,'')
      status=slice.length===txt.length?'Full text':'Excerpt '+slice.length+' / '+txt.length
      excerptBudget-=slice.length
      excerpt=slice
     }
    }catch{}
   }
   return {id:f.id,name:f.name,mimeType:f.mimeType,size:f.size,path:full,excerpt,status}
  })
  return files
 }
 return {state,mutate,attachFiles,fileStatus,resolveFilePath,getProjectForChat,reconcileExternal(rows){if(broken||blocked||!Array.isArray(rows))return state();try{const ids=new Set(rows.filter(c=>c&&c.id).map(c=>c.id));const removed=[...known].filter(k=>!ids.has(k));known=ids;if(removed.length||d?.pending)reconcile(rows,removed)}catch{}return state()},cancel(chatId){if(!broken&&!blocked&&d?.pending?.chatId===chatId){const n=structuredClone(d);delete n.pending;n.revision++;commit(n)}return state()},backup(prefs){assert(!blocked&&!broken);return snapshot(dir,safe,read(src),read(file),prefs)}}
}
function projectContext(project,{desktop=false}={}){
 if(!project)return ''
 const lines=[(desktop?'## Active Project: ':'Active Desktop Project: ')+project.name]
 if(project.description)lines.push('Description: '+project.description)
 if(project.instructions)lines.push('Project Instructions (follow strictly):\n'+project.instructions)
 if(project.files?.length){
  lines.push('Project Reference Files:')
  for(const f of project.files){
   const filePath=desktop&&f.path?' — path: '+f.path:''
   lines.push('- '+f.name+' ('+(f.status||(f.excerpt?'Excerpt':'Name only'))+')'+filePath+(f.excerpt?'\n'+f.excerpt:''))
  }
 }
 return lines.join('\n\n')
}
module.exports={create,history,validate,snapshot,restore,projectContext}
