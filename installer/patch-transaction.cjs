'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function digest(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file,'r');
  const buf = Buffer.allocUnsafe(1024*1024);
  try {
    for (let n; (n=fs.readSync(fd,buf,0,buf.length,null)); ) hash.update(buf.subarray(0,n));
    return hash.digest('hex');
  } finally { fs.closeSync(fd); }
}

function inventory(root) {
  const files = [];
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
      const name = prefix + entry.name;
      if (entry.isSymbolicLink() || /[:\\]/.test(name)) throw Error('Invalid patch path');
      if (entry.isDirectory()) walk(path.join(dir,entry.name),name+'/');
      else {
        if (!entry.isFile() || !/^(app\.asar|wake_word_bg\.py|(?:app\.asar\.unpacked|jasmine-voice|jasmine-computer|mobile|public)\/.+)$/.test(name)) throw Error('Unknown patch item: '+name);
        files.push(name);
      }
    }
  };
  walk(root,'');
  if (!files.includes('app.asar')) throw Error('Incomplete patch');
  return files.sort((a,b)=>Number(a==='app.asar')-Number(b==='app.asar'));
}

function checkedPath(root,name) {
  let dest = root;
  for (const part of ['',...name.split('/')]) {
    dest = path.join(dest,part);
    const stat = fs.lstatSync(dest,{throwIfNoEntry:false});
    if (stat?.isSymbolicLink()) throw Error('Linked destination: '+name);
  }
  return dest;
}

function applyPatch(stage, resources, backups, beforeWrite=()=>{}) {
  const files = inventory(stage);
  fs.mkdirSync(backups,{recursive:true});
  let originalBytes = 0, newBytes = 0;
  for (const name of files) {
    const target = checkedPath(resources,name);
    if (fs.existsSync(target)) originalBytes += fs.statSync(target).size;
    newBytes += fs.statSync(path.join(stage,name)).size;
  }
  const sameDisk = fs.statSync(resources).dev === fs.statSync(backups).dev;
  for (const [dir,bytes] of [[backups,originalBytes+newBytes],[resources,newBytes+(sameDisk?originalBytes:0)]]) {
    const disk = fs.statfsSync(dir);
    if (disk.bavail * disk.bsize < bytes + 1024*1024) throw Error('Insufficient patch or recovery space');
  }
  const folder = fs.mkdtempSync(path.join(backups,'patch-'));
  const log = (event,data) => fs.appendFileSync(path.join(folder,'journal.jsonl'),JSON.stringify({event,data})+'\n',{flush:true});
  const plan = files.map(name=>{
    const src = path.join(stage,name);
    const dest = checkedPath(resources,name);
    const backup = path.join(folder,'original',name);
    const old = fs.existsSync(dest) ? digest(dest) : null;
    const next = digest(src);
    if (old && old !== next) {
      fs.mkdirSync(path.dirname(backup),{recursive:true});
      fs.copyFileSync(dest,backup,fs.constants.COPYFILE_EXCL);
      if (digest(backup)!==old) throw Error('Backup mismatch: '+name);
    }
    return {name,src,dest,backup,old,next};
  });
  log('prepared',plan.map(({name,old,next})=>({name,old,next})));
  const touched = [];
  try {
    for (const row of plan) {
      if (row.old===row.next) continue;
      const {name,dest,src} = row;
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      beforeWrite(name);
      if ((fs.existsSync(dest)?digest(dest):null)!==row.old) throw Error('Destination changed: '+name);
      log('writing',name);
      touched.push(row);
      fs.copyFileSync(src,dest);
      if (digest(dest)!==row.next) throw Error('Write mismatch: '+name);
    }
    for (const row of plan) if (digest(row.dest)!==row.next) throw Error('Verification mismatch: '+row.name);
    log('verified',plan.length);
    return {count:plan.length,folder};
  } catch (cause) {
    const failures = [];
    for (const {name,dest,backup,old} of touched.reverse()) {
      try {
        if (old) {
          fs.copyFileSync(backup,dest);
          if (digest(dest)!==old) throw Error('Restore mismatch');
        } else if (fs.existsSync(dest)) {
          const rejected=path.join(folder,'rejected',name);
          fs.mkdirSync(path.dirname(rejected),{recursive:true});
          fs.copyFileSync(dest,rejected,fs.constants.COPYFILE_EXCL);
          if (digest(rejected)!==digest(dest)) throw Error('Cannot preserve new item');
          fs.unlinkSync(dest);
        }
      } catch { failures.push(name); }
    }
    const outcome=failures.length?'Rollback incomplete: '+failures.join(', '):'Rolled back';
    try { log(outcome,failures); } catch {}
    throw Error(cause.message+'. '+outcome+'. Backup: '+folder,{cause});
  }
}
module.exports={applyPatch};
