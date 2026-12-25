'use strict';
// One-time transition from the installed 3.1.27 client. Never stages from
// its auto-update feed. Requires a separately reviewed local release.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {DatabaseSync,backup}=require('node:sqlite');
const {PersonalBackup}=require('../source/electron/services/backup/personal-backup');
const safeStorage=require('../source/electron/services/backup/windows-key');
const {LocalUpdater}=require('../source/electron/services/local-updater');
const {stageDelta}=require('../source/electron/services/incremental-update');
const base='3.1.27',target='3.1.28';
const badCandidate='5630b78884f6204ce25b26f237f1aa24de7e3fcd06cffdfe5c0513189a5ab7a0';
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
function check(value,message){if(!value)throw Error(message);}
function verifyDb(file){
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    db.exec('PRAGMA trusted_schema=OFF');
    const result=db.prepare('PRAGMA integrity_check').all();
    const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('turns','memories')").all();
    return {ok:result.length===1&&result[0].integrity_check==='ok'&&tables.length===2&&!db.prepare('PRAGMA foreign_key_check').get()};
  }finally{db.close();}
}
async function snapshot({profile,markdown,bootstrap}){
  const file=path.join(profile,'memory','local','memory.db');
  check(fs.lstatSync(file).isFile()&&verifyDb(file).ok,'Local database failed verification');
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    const adapter={
      prepare:sql=>db.prepare(sql),
      pragma:name=>Object.values(db.prepare('PRAGMA '+name).get())[0],
      backup:dest=>backup(db,dest)
    };
    const manager=new PersonalBackup({userDataDir:profile,bootstrap,markdown,
      memory:{ready:true,db:adapter},safeStorage,verifyDb});
    const id=await manager.run('update');
    const folder=path.join(manager.root,id);
    await manager.read(id,folder);
    return id;
  }finally{db.close();}
}
function validate(raw,updater,dir,failed){
  check(raw.format===2&&raw.requires==='protected-upgrade-v1'&&raw.base===base&&raw.version===target,
    'Expected a protected 3.1.27 to 3.1.28 release');
  const release=updater.validateManifest(raw,{kind:'dir',feedDir:dir,base});
  check(release&&release.sha256!==badCandidate&&release.sha256!==failed,'Invalid, obsolete or rolled-back release');
  const archive=path.join(dir,release.packageFile),st=fs.lstatSync(archive);
  check(st.isFile()&&st.size===release.sizeBytes&&digest(archive)===release.sha256,'Release verification failed');
  return {...release,archive};
}
function shellPath(){
  // Prefer PowerShell 7 installed under Program Files. Do not resolve a
  // binary relative to the project or alter the user's execution policy.
  const prefix=path.resolve(process.env.ProgramFiles)+path.sep;
  const dirs=[path.join(prefix,'PowerShell','7'),...(process.env.PATH||'').split(path.delimiter)];
  for(const dir of dirs){
    if(!dir.toLowerCase().startsWith(prefix.toLowerCase()))continue;
    const bin=path.join(dir,'pwsh.exe');
    if(fs.existsSync(bin)&&fs.realpathSync.native(bin).toLowerCase().startsWith(prefix.toLowerCase()))return bin;
  }
  return path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
}
function shell(args){
  return execFileSync(shellPath(),['-NoProfile','-NonInteractive',...args],{encoding:'utf8',windowsHide:true}).trim();
}
function idle(){
  shell(['-Command',"$ErrorActionPreference='Stop'; if(Get-Process -Name 'Jasmine AI' -ErrorAction SilentlyContinue){throw 'Quit Jasmine first'}"]);
}
async function guarded({assertIdle,makeBackup,apply}){
  assertIdle();
  const id=await makeBackup();
  check(/^\d{13}-update-[a-f0-9]{16}$/.test(id),'Pre-update backup unavailable');
  assertIdle();
  return apply(id);
}
async function main(){
  check(process.platform==='win32'&&process.argv[2]==='--install-approved','Explicit local install approval required');
  const app=path.join(process.env.LOCALAPPDATA,'Programs','Jasmine AI');
  const resourcesDir=path.join(app,'resources'),exe=path.join(app,'Jasmine AI.exe');
  const profile=path.join(process.env.APPDATA,'jasmine_ai');
  const dir=path.resolve(__dirname,'../protected-upgrades/incremental',base);
  const history=path.join(app,'Jasmine Update Backup'),report=path.join(history,'recovery.json');
  const {installedVersion}=await import('./create-delta.mjs');
  check(fs.statSync(exe).isFile()&&installedVersion(resourcesDir)===base,'Unexpected installation');
  check(!fs.existsSync(path.join(history,'pending.json')),'Resolve the interrupted update first');
  const updater=new LocalUpdater({resourcesDir,userDataDir:profile});
  const release=validate(read(path.join(dir,'latest.json')),updater,dir,fs.existsSync(report)?read(report).hash:null);
  check(release.sha256==='f38e79589a184fd96f194cfb5ceacc85979f2fddc883594c2b60a146cd0d1121',
    'Expected the final 3.1.28 Document Tools and voice package');
  const docs=shell(['-Command',"[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath('MyDocuments')"]);
  check(path.isAbsolute(docs),'Documents unavailable');
  const bootstrap=path.join(docs,'Jasmine Data');
  const markdown=path.join(process.env.APPDATA,'Jasmine AI','Memory','local');
  check([bootstrap,markdown].every(p=>fs.lstatSync(p).isDirectory()),'Missing Jasmine personal folders');
  idle();
  const work=fs.mkdtempSync(path.join(profile,'first-upgrade-'));
  try{
    const plan=await stageDelta(release.archive,work,resourcesDir,base,target);
    check(digest(release.archive)===release.sha256&&installedVersion(work)===target,'Staged release changed');
    await guarded({assertIdle:idle,makeBackup:()=>snapshot({profile,bootstrap,markdown}),apply:id=>{
      console.log('Verified personal snapshot',id);
      console.log(shell(['-File',path.resolve(__dirname,'../source/electron/services/apply-incremental.ps1'),
        '-ResourcesDir',resourcesDir,'-StageDir',work,'-PlanHash',plan,'-AppExe',exe,
        '-WatchStartup','-ReleaseHash',release.sha256,'-RequireClosed']));
    }});
    check(installedVersion(resourcesDir)===target,'Upgrade rolled back. Review the recovery report.');
  }finally{fs.rmSync(work,{recursive:true,force:true});}
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={verifyDb,snapshot,guarded,validate,shellPath};
