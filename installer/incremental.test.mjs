import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomBytes,createHash} from 'node:crypto';
import {createDelta} from './create-delta.mjs';
import updater from '../source/electron/services/local-updater.js';
import incremental from '../source/electron/services/incremental-update.js';

function bundle(version, common) {
  const pkg = Buffer.from(JSON.stringify({name:'jasmine_ai',version}));
  const json = Buffer.from(JSON.stringify({files:{
    'package.json':{size:pkg.length,offset:'0'},'common':{size:common.length,offset:String(pkg.length)}
  }}));
  const header = Buffer.alloc(16);
  [4,json.length+8,json.length+4,json.length].forEach((n,i)=>header.writeUInt32LE(n,i*4));
  return Buffer.concat([header,json,pkg,common]);
}

async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'Jasmine patch test '));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const base = path.join(root,'app','resources'), next=path.join(root,'next');
  const feed = path.join(root,'feed'), profile=path.join(root,'profile');
  const data=randomBytes(1024*1024);
  const asar=path.join(base,'app.asar'), voice=path.join(base,'jasmine-voice','voice.py');
  const pkg=path.join(profile,'package.json');
  fs.mkdirSync(profile);
  fs.writeFileSync(pkg,'{"version":"3.1.26"}');
  fs.writeFileSync(path.join(profile,'chats.json'),'user data');
  for(const [dir,version] of [[base,'3.1.26'],[next,'3.1.27']]) {
    fs.mkdirSync(path.join(dir,'jasmine-voice'),{recursive:true});
    fs.writeFileSync(path.join(dir,'app.asar'),bundle(version,data));
    fs.writeFileSync(path.join(dir,'jasmine-voice','voice.py'),version);
    fs.writeFileSync(path.join(dir,'wake_word_bg.py'),'unchanged');
  }
  fs.writeFileSync(path.join(next,'jasmine-voice','extra.py'),'new');
  const delta=await createDelta(base,next,path.join(next,'app.asar'),'3.1.27');
  assert.ok(delta.bytes.length < 4096);
  assert.equal(delta.plan.files.length,3);
  const dir=path.join(feed,'incremental','3.1.26');
  fs.mkdirSync(dir,{recursive:true});
  const zip=path.join(dir,'test.zip');
  fs.writeFileSync(zip,delta.bytes);
  fs.writeFileSync(path.join(dir,'latest.json'),JSON.stringify({format:1,base:'3.1.26',version:'3.1.27',
    packageFile:'test.zip',sha256:delta.sha256,sizeBytes:delta.bytes.length}));
  const client=new updater.LocalUpdater({resourcesDir:base,userDataDir:profile,packageJsonPath:pkg});
  client.getCandidateFeedDirs=()=>[feed];
  const apply=(...args)=>spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',
    path.resolve('source/electron/services/apply-incremental.ps1'),'-ResourcesDir',base,...args],{encoding:'utf8'});
  const install=()=>apply('-StageDir',client.stagedUpdate.stageDir,'-PlanHash',client.stagedUpdate.planHash);
  return {client,base,next,profile,pkg,asar,voice,zip,install,apply};
}

test('failed personal backup blocks install before starting any installer',async t=>{
  const f=await fixture(t);
  await f.client.checkForUpdates();
  const before=fs.readFileSync(f.asar);
  let called=false;
  f.client.beforeInstall=async()=>{called=true;throw Error('Backup unavailable');};
  const result=await f.client.installUpdate();
  assert.equal(result.success,false);assert.ok(called);
  assert.ok(fs.readFileSync(f.asar).equals(before));
});
for (const [scenario,exits,restore] of [['clean','0',false],['survives','99',false],['two failures','1,2',true]]) {
  test('startup supervisor with simulated process: '+scenario,async t=>{
    const f=await fixture(t);
    await f.client.checkForUpdates();
    const before=fs.readFileSync(f.asar);
    const stage=f.client.stagedUpdate;
    const helper=path.join(f.profile,'exercise.ps1');
    fs.writeFileSync(helper,[
      'param($Script,$Resources,$Stage,$Plan,$Hash)',
      '$ErrorActionPreference="Stop"',
      '$global:results=@('+exits+')',
      '$global:count=0',
      'function Start-Process { param($FilePath,$WorkingDirectory,$WindowStyle,[switch]$PassThru)',
      '  if (!$PassThru) { return }',
      '  $code=$global:results[$global:count]; $global:count++',
      '  $p=[PSCustomObject]@{ExitCode=$code}',
      '  $p | Add-Member ScriptMethod WaitForExit { param($ms) return $this.ExitCode -ne 99 }',
      '  return $p',
      '}',
      '& $Script -ResourcesDir $Resources -StageDir $Stage -PlanHash $Plan -WatchStartup -AppExe (Join-Path $Resources "test-only.exe") -ReleaseHash $Hash',
      'if ($global:count -ne $global:results.Count) {throw "Incorrect number of restarts"}'
    ].join('\r\n'));
    const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',helper,
      path.resolve('source/electron/services/apply-incremental.ps1'),f.base,stage.stageDir,stage.planHash,stage.sha256],{encoding:'utf8',timeout:30000});
    assert.equal(result.status,0,result.stderr);
    assert.equal(fs.readFileSync(f.asar).equals(before),restore);
    if(restore){
      assert.equal(await f.client.resolveLatestRelease(),null);
      assert.equal(fs.readFileSync(f.voice,'utf8'),'3.1.26');
    }
    assert.equal(fs.readFileSync(path.join(f.profile,'chats.json'),'utf8'),'user data');
  });
}
test('small patch via real updater, backup and manual rollback',async t=>{
  const f=await fixture(t);
  await f.client.checkForUpdates();
  assert.ok(f.client.stagedUpdate?.planHash);
  const before=fs.readFileSync(f.asar);
  const result=f.install();
  assert.equal(result.status,0,result.stderr);
  assert.ok(fs.readFileSync(f.asar).equals(fs.readFileSync(path.join(f.next,'app.asar'))));
  assert.equal(fs.readFileSync(f.voice,'utf8'),'3.1.27');
  const restore=f.apply('-Restore');
  assert.equal(restore.status,0,restore.stderr);
  assert.ok(fs.readFileSync(f.asar).equals(before));
  assert.equal(fs.readFileSync(f.voice,'utf8'),'3.1.26');
  assert.ok(!fs.existsSync(path.join(f.base,'jasmine-voice','extra.py')));
  assert.equal(fs.readFileSync(path.join(f.profile,'chats.json'),'utf8'),'user data');
});
test('mismatched version, corrupted download and modified base are rejected',async t=>{
  const f=await fixture(t);
  fs.writeFileSync(f.pkg,'{"version":"3.1.24"}');
  assert.equal((await f.client.checkForUpdates()).updateAvailable,false);
  fs.writeFileSync(f.pkg,'{"version":"3.1.26"}');
  const bytes=fs.readFileSync(f.zip);
  fs.appendFileSync(f.zip,'broken');
  await f.client.checkForUpdates();
  assert.match(f.client.lastStatus.message,/checksum mismatch/);
  fs.writeFileSync(f.zip,bytes);
  fs.appendFileSync(f.asar,'edited');
  await f.client.checkForUpdates();
  assert.match(f.client.lastStatus.message,/Installed file differs/);
  assert.equal(f.client.stagedUpdate,null);
});
test('post-stage modification is rejected before any change',async t=>{
  const f=await fixture(t);
  await f.client.checkForUpdates();
  fs.appendFileSync(path.join(f.client.stagedUpdate.stageDir,'app.asar'),'unexpected');
  assert.notEqual(f.install().status,0);
  assert.equal(fs.readFileSync(f.voice,'utf8'),'3.1.26');
});
test('invalid resource paths are denied',()=>{
  for(const name of ['../settings.json','public/../foo.py','public/C:/x.py','public/link.exe','public/a.py:bad.py','public/con.py','mobile/token.json']) {
    assert.equal(incremental.validResource(name),false);
  }
});

test('locked ASAR rolls back previously applied voice and added files', async t=>{
  const f=await fixture(t);
  await f.client.checkForUpdates();
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command',
    "$fd=[IO.File]::Open($env:TEST_ASAR,'Open','Read','Read'); try { & $env:TEST_SCRIPT -ResourcesDir $env:TEST_RES -StageDir $env:TEST_STAGE -PlanHash $env:TEST_HASH } finally { $fd.Dispose() }"],
    {encoding:'utf8',env:{...process.env,TEST_ASAR:f.asar,TEST_SCRIPT:path.resolve('source/electron/services/apply-incremental.ps1'),
      TEST_RES:f.base,TEST_STAGE:f.client.stagedUpdate.stageDir,TEST_HASH:f.client.stagedUpdate.planHash}});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Replace|used by another process|access.*denied/i);
  assert.equal(fs.readFileSync(f.voice,'utf8'),'3.1.26');
  assert.ok(!fs.existsSync(path.join(f.base,'jasmine-voice','extra.py')));
  assert.ok(!fs.existsSync(path.join(f.base,'..','Jasmine Update Backup','pending.json')));
});

const prepared=path.resolve('installer/prepared/app.asar');
test('reconstruct a real packaged desktop with a simulated one-line change', {skip:!fs.existsSync(prepared)},async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'Jasmine real bundle '));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const next=path.join(root,'next'), stage=path.join(root,'stage');
  fs.mkdirSync(next); fs.mkdirSync(stage);
  const data=fs.readFileSync(prepared);
  const start=8+data.readUInt32LE(4), headerSize=data.readUInt32LE(12);
  const index=JSON.parse(data.subarray(16,16+headerSize));
  const pkg=index.files['package.json'];
  const pos=start+Number(pkg.offset);
  const current=JSON.parse(data.subarray(pos,pos+pkg.size)).version;
  const target=current.slice(0,-1)+(current.endsWith('9')?'8':String(Number(current.at(-1))+1));
  const versionBytes=data.subarray(pos,pos+pkg.size);
  versionBytes.write(target,versionBytes.indexOf(current));
  pkg.integrity.hash=pkg.integrity.blocks[0]=createHash('sha256').update(versionBytes).digest('hex');
  assert.equal(Buffer.byteLength(JSON.stringify(index)),headerSize);
  data.write(JSON.stringify(index),16);
  const targetFile=path.join(next,'app.asar');
  fs.writeFileSync(targetFile,data);
  const delta=await createDelta(path.dirname(prepared),next,targetFile,target);
  const archive=path.join(root,'small.zip');
  fs.writeFileSync(archive,delta.bytes);
  await incremental.stageDelta(archive,stage,path.dirname(prepared),current,target);
  assert.ok(fs.readFileSync(path.join(stage,'app.asar')).equals(data));
  assert.ok(delta.bytes.length < data.length/20);
  console.log('Real bundle:',data.length,'bytes, simulated patch:',delta.bytes.length,'bytes');
});
