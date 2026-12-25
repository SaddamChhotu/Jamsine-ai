'use strict';
// No publisher, app bundle, patch ZIP or real profile. Exercise the transaction
// on two disposable text files, with controlled process exit codes.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const {snapshot,guarded,validate,verifyDb,shellPath}=require('../installer/protected-upgrade.cjs');
const {PersonalBackup}=require('../source/electron/services/backup/personal-backup');
const hash=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
function make(t){
  const p=fs.mkdtempSync(path.join(os.tmpdir(),'Jasmine first upgrade '));
  t.after(()=>fs.rmSync(p,{recursive:true,force:true}));
  return p;
}
test('Windows key protection, WAL snapshot, export and tamper rejection',{skip:process.platform!=='win32'},async t=>{
  let db;
  t.after(()=>db?.close());
  const profile=make(t),root=path.join(profile,'memory/local');
  fs.mkdirSync(root,{recursive:true});
  const file=path.join(root,'memory.db');
  db=new DatabaseSync(file);
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE turns(v);CREATE TABLE memories(v);INSERT INTO memories VALUES ('original')");
  fs.writeFileSync(path.join(profile,'tasks.json'),'[{"label":"test","token":"omitted"}]');
  const id=await snapshot({profile});
  const reader=new PersonalBackup({userDataDir:profile,safeStorage:{decryptString(){throw Error('wrong provider')}},verifyDb});
  db.exec("UPDATE memories SET v='newer'");
  const output=await reader.recover(id,()=>true);
  const copy=new DatabaseSync(path.join(output,'memory.db'),{readOnly:true});
  try{assert.equal(copy.prepare('SELECT v FROM memories').get().v,'original');}finally{copy.close();}
  assert.equal(db.prepare('SELECT v FROM memories').get().v,'newer');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(output,'tasks.json'))),[{label:'test'}]);
  fs.appendFileSync(path.join(reader.root,id,'0.bin'),'x');
  await assert.rejects(reader.recover(id,()=>true));
});
test('missing or invalid profile cannot create an empty replacement DB',async t=>{
  const profile=make(t);
  await assert.rejects(snapshot({profile}));assert.deepEqual(fs.readdirSync(profile),[]);
  fs.mkdirSync(path.join(profile,'memory/local'),{recursive:true});
  fs.writeFileSync(path.join(profile,'memory/local/memory.db'),'corrupt');
  await assert.rejects(snapshot({profile}));
});
for(const reason of ['busy','backup failure','no receipt','reopened','ready']){
  test('first upgrade gate: '+reason,async()=>{
    let idle=0,applied=false;
    const run=guarded({assertIdle(){idle++;if(reason==='busy'||(reason==='reopened'&&idle===2))throw Error('running')},
      async makeBackup(){if(reason==='backup failure')throw Error('failed');return reason==='no receipt'?null:'1777777777777-update-0123456789abcdef'},
      apply(){applied=true;}});
    if(reason==='ready')await run;else await assert.rejects(run);
    assert.equal(applied,reason==='ready');
  });
}
test('old format, stale candidate and previously failed release cannot be reused',()=>{
  const raw={format:2,requires:'protected-upgrade-v1',base:'3.1.27',version:'3.1.28'};
  const client={validateManifest:x=>x};
  assert.throws(()=>validate({...raw,format:1},client,''),/Expected/);
  assert.throws(()=>validate({...raw,sha256:'5630b78884f6204ce25b26f237f1aa24de7e3fcd06cffdfe5c0513189a5ab7a0'},client,''),/obsolete/);
  assert.throws(()=>validate({...raw,sha256:'a'.repeat(64)},client,'','a'.repeat(64)),/rolled-back/);
});
for(const [name,codes,rollback] of [['clean','0',false],['still running','99',false],['user cancellation','1223',false],
  ['single crash then success','1,99',false],['two crashes','1,2',true],['two launch failures','88,88',true]]){
  test('external supervisor: '+name,{skip:process.platform!=='win32'},t=>{
    const dir=make(t),base=path.join(dir,'resources'),stage=path.join(dir,'trial');
    for(const p of [base,stage])fs.mkdirSync(path.join(p,'public'),{recursive:true});
    fs.writeFileSync(path.join(base,'public/a.txt'),'old');
    fs.writeFileSync(path.join(stage,'public/a.txt'),'new');
    fs.writeFileSync(path.join(stage,'public/b.txt'),'added');
    const text=JSON.stringify({base:'old',version:'new',files:[
      {name:'public/a.txt',before:hash('old'),after:hash('new')},
      {name:'public/b.txt',before:null,after:hash('added')}]});
    fs.writeFileSync(path.join(stage,'install.json'),text);
    const script=path.resolve(__dirname,'../source/electron/services/apply-incremental.ps1');
    const fixture=path.join(dir,'simulate.ps1');
    fs.writeFileSync(fixture,`param($scriptPath,$base,$stage,$plan)
$ErrorActionPreference='Stop'
$global:codes=@(${codes})
$global:attempts=0
function Get-Process { param($Name,$ErrorAction) return $null }
function Start-Process {
  param($FilePath,$WorkingDirectory,$WindowStyle,[switch]$PassThru)
  if (!$PassThru) {return}
  $exitCode=$global:codes[$global:attempts]; $global:attempts++
  if ($exitCode -eq 88) {throw 'Launch failed'}
  $p=[PSCustomObject]@{ExitCode=$exitCode}
  $p | Add-Member ScriptMethod WaitForExit {param($ms) return $this.ExitCode -ne 99}
  return $p
}
& $scriptPath -ResourcesDir $base -StageDir $stage -PlanHash $plan -WatchStartup -RequireClosed -AppExe (Join-Path $base 'stub.exe') -ReleaseHash 'test'
if ($global:attempts -ne $global:codes.Count) {throw 'Wrong restart count'}`);
    const result=spawnSync(shellPath(),['-NoProfile','-NonInteractive','-File',fixture,script,base,stage,hash(text)],
      {encoding:'utf8',windowsHide:true,timeout:30000});
    assert.equal(result.status,0,result.stderr);
    assert.equal(fs.readFileSync(path.join(base,'public/a.txt'),'utf8'),rollback?'old':'new');
    assert.equal(fs.existsSync(path.join(base,'public/b.txt')),!rollback);
    assert.equal(fs.existsSync(path.join(dir,'Jasmine Update Backup/recovery.json')),rollback);
  });
}
