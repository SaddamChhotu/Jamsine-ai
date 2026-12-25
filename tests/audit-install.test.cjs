'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {applyPatch} = require('../installer/patch-transaction.cjs');
const JSZip = require('../source/node_modules/jszip');
function root(t) {
  const dir=fs.mkdtempDisposableSync(path.join(require('node:os').tmpdir(),'jasmine-check-'));
  t.after(()=>dir.remove());
  return dir.path;
}
function write(file,content){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,content);
}
test('J26 full verification runs UI and authentic setup checks and propagates failure',()=>{
  const file=fs.readFileSync(path.join(__dirname,'../Verify-All-Tests.cmd'),'utf8');
  assert.match(file,/python -B tests\\documents_ui.py\s+if errorlevel 1 goto :fail/);
  assert.match(file,/python -B tests\\mobile_notices_ui.py\s+if errorlevel 1 goto :fail/);
  assert.match(file,/node installer\\build-full-320.cjs --check\s+if errorlevel 1 goto :fail/);
});
test('J27 injected patch failure restores originals and moves new files out, successful patch retains originals',t=>{
  const base=root(t),dirs=['stage','resources','backups'].map(v=>path.join(base,v));
  const [stage,res]=dirs;
  write(path.join(stage,'app.asar'),'new');
  write(path.join(stage,'jasmine-voice/agent.py'),'updated');
  write(path.join(stage,'public/extra.txt'),'extra');
  write(path.join(res,'app.asar'),'old');
  write(path.join(res,'jasmine-voice/agent.py'),'original');
  assert.throws(()=>applyPatch(...dirs,name=>{if(name==='app.asar')throw Error('injected')}),/Rolled back/);
  assert.equal(fs.readFileSync(path.join(res,'jasmine-voice/agent.py'),'utf8'),'original');
  assert.equal(fs.readFileSync(path.join(res,'app.asar'),'utf8'),'old');
  assert.equal(fs.existsSync(path.join(res,'public/extra.txt')),false);
  const done=applyPatch(...dirs);
  assert.equal(done.count,3);
  assert.equal(fs.readFileSync(path.join(done.folder,'original/app.asar'),'utf8'),'old');
  assert.equal(fs.readFileSync(path.join(res,'app.asar'),'utf8'),'new');
  assert.equal(fs.readFileSync(path.join(res,'public/extra.txt'),'utf8'),'extra');
});
function backup(dir) {
  return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',
    path.join(__dirname,'../installer/backup-profile.ps1'),'-FixtureRoot',dir],{windowsHide:true,stdio:'pipe',encoding:'utf8'});
}
test('J28 an invalid source prevents a successful backup',{skip:process.platform!=='win32'},t=>{
  const base=root(t);
  write(path.join(base,'AppData/jasmine_ai/chats.json'),'[]');
  write(path.join(base,'AppData/Jasmine AI/Memory/local'),'invalid');
  assert.throws(()=>backup(base),/Invalid memory directory/);
  assert.equal(fs.existsSync(path.join(base,'Backups')),false);
});
test('J28 corrupt SQLite data cannot produce a completed backup',{skip:process.platform!=='win32'},t=>{
  const base=root(t);
  write(path.join(base,'AppData/jasmine_ai/memory/test/memory.db'),'invalid');
  assert.throws(()=>backup(base),/Memory database check failed/);
  assert.equal(fs.readdirSync(path.join(base,'Backups')).some(n=>n.endsWith('.zip')),false);
});
test('J29 one-click backup verifies all three locations, nested attachments and binary data',{skip:process.platform!=='win32'},async t=>{
  const base=root(t);
  const {DatabaseSync}=require('node:sqlite');
  const dbPath=path.join(base,'sample.db');
  const db=new DatabaseSync(dbPath);
  db.exec('CREATE TABLE items (id INTEGER PRIMARY KEY)');
  db.close();
  const expected={
    'jasmine_ai/chats.json':'[]','jasmine_ai/project-files/p/a.txt':'example',
    'Jasmine AI/Memory/local/MEMORY.md':'sample','Documents/Jasmine Data/MEMORY.md':'memo',
    'Documents/Jasmine Data/USER.md':'user','Documents/Jasmine Data/SOUL.md':'soul',
    'jasmine_ai/empty.txt':'','jasmine_ai/memory.db':fs.readFileSync(dbPath)};
  for(const [name,content] of Object.entries(expected))write(path.join(base,name.startsWith('Documents/')?'':'AppData',name),content);
  write(path.join(base,'AppData/jasmine_ai/Cache/temp'),'ignore');
  assert.match(backup(base),/Verified 8 files/);
  const out=path.join(base,'Backups');
  const file=path.join(out,fs.readdirSync(out).find(n=>n.endsWith('.zip')));
  const bytes=fs.readFileSync(file);
  const zip=await JSZip.loadAsync(bytes,{checkCRC32:true});
  assert.deepEqual(Object.keys(zip.files).sort(),Object.keys(expected).sort());
  for(const name in expected)assert.deepEqual(await zip.file(name).async('nodebuffer'),Buffer.from(expected[name]));
  assert.ok(fs.readFileSync(file+'.sha256','ascii').startsWith(require('node:crypto').createHash('sha256').update(bytes).digest('hex').toUpperCase()));
});
