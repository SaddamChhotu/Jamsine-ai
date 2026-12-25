'use strict';

// Only these local stores are part of a personal snapshot. No profiles,
// credentials, device sessions, unrestricted vaults or raw chat archives.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { createReadStream, createWriteStream } = require('node:fs');
const { Writable } = require('node:stream');
const { Readable } = require('node:stream');
const stores = ['notes','tasks','reminders','memories','dashboard_settings','history_settings',
  'voice_assistant_mode','voice_provider_preference','gemini_preference','wake_word_settings'];
const identity = ['SOUL.md','USER.md','MEMORY.md'];
const pattern = /^(\d{13})-(daily|manual|update)-[a-f0-9]{16}$/;
const day = d => [d.getFullYear(),d.getMonth()+1,d.getDate()].join('-');
function pruneList(names) {
  const seen = [new Set(),new Set(),new Set()];
  const extras = { manual:0, update:0 };
  return names.filter(n => pattern.test(n)).sort().reverse().filter(n => {
    const [,time,type] = pattern.exec(n);
    if (type !== 'daily') return ++extras[type] > 5;
    const d = new Date(+time);
    const sunday = new Date(d.getFullYear(),d.getMonth(),d.getDate()-d.getDay());
    const keys = [day(d),day(sunday),day(new Date(d.getFullYear(),d.getMonth(),1))];
    let keep = false;
    keys.forEach((k,i) => {
      if (!seen[i].has(k) && seen[i].size < [7,4,12][i]) {
        seen[i].add(k); keep = true;
      }
    });
    return !keep;
  });
}
async function checked(file, dir=false, optional=false) {
  let st;
  try { st = await fs.lstat(file); }
  catch(e) { if (optional && e.code === 'ENOENT') return null; throw e; }
  if (st.isSymbolicLink() || !(dir ? st.isDirectory() : st.isFile())) throw Error('Unexpected snapshot path');
  return st;
}
function safeName(name) {
  return name === 'memory.db' || stores.some(s => name === s+'.json') ||
    identity.some(s => name === 'personal/'+s) ||
    /^memory\/[^.\\/:*?"<>|\x00-\x1f][^\\/:*?"<>|\x00-\x1f]*\.md$/i.test(name);
}
function cipher(key,id,index,entry) {
  const iv = entry ? Buffer.from(entry.iv,'hex') : crypto.randomBytes(12);
  const stream = entry ? crypto.createDecipheriv('aes-256-gcm',key,iv,{authTagLength:16}) : crypto.createCipheriv('aes-256-gcm',key,iv);
  stream.setAAD(Buffer.from('JasmineBackup1:'+id+':'+index));
  if (entry) stream.setAuthTag(Buffer.from(entry.tag,'hex'));
  return {stream,iv:iv.toString('hex')};
}
class PersonalBackup {
  constructor({userDataDir, markdown, bootstrap, memory, safeStorage, verifyDb, now = Date.now}) {
    Object.assign(this,{userDataDir,markdown,bootstrap,memory,safeStorage,verifyDb,now});
    this.root = path.join(userDataDir,'personal-backups-v1');
    this.state = {status:'not checked'};
  }
  async list() {
    await fs.mkdir(this.root,{recursive:true});
    await checked(this.root,true);
    return (await fs.readdir(this.root,{withFileTypes:true})).filter(d=>d.isDirectory() && pattern.test(d.name))
      .map(d=>d.name).sort().reverse();
  }
  async due() {
    const now = new Date(this.now());
    const list = await this.list();
    if (list.length && !this.state.at) this.state.at = Number(list[0].split('-')[0]);
    const scheduled=new Date(now.getFullYear(),now.getMonth(),now.getDate(),2);
    if (now<scheduled) scheduled.setDate(scheduled.getDate()-1);
    return !list.some(n=>n.includes('-daily-') && +n.split('-')[0]>=scheduled.getTime());
  }
  async inputs() {
    const files = [];
    for (const s of stores) files.push([s+'.json',path.join(this.userDataDir,s+'.json')]);
    if (this.bootstrap && await checked(this.bootstrap,true,true))
      for (const s of identity) files.push(['personal/'+s,path.join(this.bootstrap,s)]);
    if (this.markdown && await checked(this.markdown,true,true)) {
      for (const f of (await fs.readdir(this.markdown)).sort()) {
        if (safeName('memory/'+f)) files.push(['memory/'+f,path.join(this.markdown,f)]);
      }
    }
    const items=[];
    for (const [name,file] of files) {
      const s=await checked(file,false,true);
      if (s) items.push({name,file,size:s.size,stamp:[s.ino,s.mtimeMs,s.size]});
    }
    return items;
  }
  run(type = 'daily') {
    if (this.busy || !['daily','update','manual'].includes(type)) return Promise.reject(Error('Backup busy or invalid'));
    this.state.status='saving';
    this.busy=this.create(type).catch(e=>{
      this.state.status='failed'; throw e;
    }).finally(()=>{ this.busy=null; });
    return this.busy;
  }
  async create(type) {
    if (!this.safeStorage.isEncryptionAvailable()) throw Error('OS encryption unavailable');
    // MemoryService starts with a placeholder database before its first owner lookup.
    // Use its own owner selection, never snapshot the signed-out placeholder.
    if (this.memory?.ownerProvider && (!this.memory.ensure() || this.memory.ownerKey!=='local'))
      throw Error('Memory owner unavailable');
    const db = this.memory?.ready && this.memory.db;
    if (!db?.backup) throw Error('Memory unavailable');
    const old = await this.list();
    // Only clean interrupted work in this tool's private, generated directories.
    for (const ent of await fs.readdir(this.root,{withFileTypes:true})) {
      const prev=ent.name.slice(9);
      if(ent.isDirectory() && ent.name.startsWith('.pending-') && pattern.test(prev)
        && this.now()-Number(prev.split('-')[0])>3600000) {
        await fs.rm(path.join(this.root,ent.name),{recursive:true,force:true});
      }
    }
    const inputs=await this.inputs();
    const free=await fs.statfs(this.root);
    const dbSize = db.pragma('page_count',{simple:true}) * db.pragma('page_size',{simple:true});
    if (free.bavail*free.bsize < dbSize*2+inputs.reduce((n,f)=>n+f.size,0)+32*1024*1024) throw Error('Low space');
    const at=this.now();
    const id=at+'-'+type+'-'+crypto.randomBytes(8).toString('hex');
    const temp=path.join(this.root,'.pending-'+id);
    const key=crypto.randomBytes(32);
    const records=[];
    const changes=()=>db.pragma('data_version',{simple:true})+':'+db.prepare('SELECT total_changes() AS n').get().n;
    const revision=changes();
    await fs.mkdir(temp,{mode:0o700});
    try {
      const wrapped=this.safeStorage.encryptString(key.toString('base64'));
      const file=path.join(temp,'online.db');
      await db.backup(file);
      if (!this.verifyDb(file).ok) throw Error('SQLite integrity check failed');
      for (const suffix of ['-wal','-shm','-journal']) await fs.rm(file+suffix,{force:true});
      for (const {name,file:src,size} of [{name:'memory.db',file},...inputs]) {
        const index=records.length;
        const {stream,iv}=cipher(key,id,index);
        let input;
        if (name.endsWith('.json')) {
          if (size > 32*1024*1024) throw Error('Oversized JSON');
          const raw=(await fs.readFile(src,'utf8')).replace(/^\uFEFF/,'');
          const data=JSON.parse(raw);
          // Do not copy nested credentials even in an otherwise allowed setting.
          const clean=JSON.stringify(data,(k,v)=>/password|api.?key|secret|credential|token|cookie|voiceprint|private.?key/i.test(k)?undefined:v);
          input=Readable.from([Buffer.from(clean)]);
        } else input=createReadStream(src);
        await pipeline(input,stream,createWriteStream(path.join(temp,index+'.bin'),{flags:'wx'}));
        records.push({name,iv,tag:stream.getAuthTag().toString('hex')});
        if (!index) await fs.unlink(file);
      }
      if (changes()!==revision || JSON.stringify(inputs)!==JSON.stringify(await this.inputs()))
        throw Error('Data changed during backup. Retry later.');
      const {stream,iv}=cipher(key,id,'index');
      const blob=Buffer.concat([stream.update(JSON.stringify(records)),stream.final()]);
      const header={version:1,wrapped:wrapped.toString('base64'),iv,tag:stream.getAuthTag().toString('hex'),data:blob.toString('base64')};
      if(this.safeStorage.mechanism==='windows-current-user-v1') header.mechanism=this.safeStorage.mechanism;
      await fs.writeFile(path.join(temp,'index.json'),JSON.stringify(header),{flag:'wx'});
      await this.read(id,temp);
      if(changes()!==revision || JSON.stringify(inputs)!==JSON.stringify(await this.inputs()))
        throw Error('Data changed during verification. Retry later.');
      await fs.rename(temp,path.join(this.root,id));
      this.state={status:'verified',at,files:records.length};
      // Only prune snapshots created by this module, after committed verification.
      for (const n of pruneList([id,...old])) {
        if (n!==id && old.includes(n)) await fs.rm(path.join(this.root,n),{recursive:true,force:true}).catch(()=>{this.state.cleanupPending=true;});
      }
      return id;
    } finally {
      key.fill(0);
      await fs.rm(temp,{recursive:true,force:true}).catch(()=>{this.state.cleanupPending=true;});
    }
  }
  async read(id,dir,output) {
    if (!pattern.test(id)) throw Error('Invalid snapshot');
    await checked(dir,true);
    const index=path.join(dir,'index.json');
    if ((await checked(index)).size>8*1024*1024) throw Error('Bad index');
    const h=JSON.parse(await fs.readFile(index,'utf8'));
    if (h.version!==1) throw Error('Unsupported backup');
    if(h.mechanism!==undefined&&h.mechanism!=='windows-current-user-v1')throw Error('Unsupported snapshot encryption');
    const storage=h.mechanism?require('./windows-key'):this.safeStorage;
    const key=Buffer.from(storage.decryptString(Buffer.from(h.wrapped,'base64')),'base64');
    try {
      const {stream}=cipher(key,id,'index',h);
      const records=JSON.parse(Buffer.concat([stream.update(Buffer.from(h.data,'base64')),stream.final()]));
      if (!Array.isArray(records) || records[0]?.name!=='memory.db') throw Error('Missing memory');
      for (const [i,r] of records.entries()) {
        if (!safeName(r.name)) throw Error('Invalid backup member');
        const src=path.join(dir,i+'.bin');
        await checked(src);
        const dest=output && path.join(output,r.name);
        if (dest) await fs.mkdir(path.dirname(dest),{recursive:true});
        await pipeline(createReadStream(src),cipher(key,id,i,r).stream,
          dest ? createWriteStream(dest,{flags:'wx'}) : new Writable({write(chunk,enc,cb){cb();}}));
      }
      if (output && !this.verifyDb(path.join(output,'memory.db')).ok) throw Error('Invalid restored DB');
      return records.length;
    } finally { key.fill(0); }
  }
  // Recovery is always into a NEW directory, never into the live profile.
  async recover(id,allowed) {
    if (!allowed() || !(await this.list()).includes(id)) throw Error('Recovery denied');
    const src=path.join(this.root,id);
    await this.read(id,src);
    if (!allowed()) throw Error('Recovery denied');
    const dir=await fs.mkdtemp(path.join(this.userDataDir,'Jasmine-Recovery-'));
    try {
      await this.read(id,src,dir);
      if (!allowed()) throw Error('Recovery cancelled');
      return dir;
    } catch(e) { await fs.rm(dir,{recursive:true,force:true}); throw e; }
  }
}
module.exports={PersonalBackup,pruneList};
