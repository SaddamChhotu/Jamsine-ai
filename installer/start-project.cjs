'use strict'
// The Windows install and project share a single Electron instance and profile.
const fs=require('node:fs'),path=require('node:path')
const {execFileSync,spawn}=require('node:child_process')
const root=path.resolve(__dirname,'..')
const exe=path.join(root,'Jasmine AI.exe')
const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
function shell(script,extra={}){
 return execFileSync(ps,['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';"+script],
  {cwd:root,windowsHide:true,encoding:'utf8',env:{...process.env,JASMINE_PROJECT_EXE:exe,...extra}}).trim()
}
function display(message,ask=false){
 return shell('Add-Type -AssemblyName System.Windows.Forms;[Windows.Forms.MessageBox]::Show($env:JASMINE_NOTICE,"Jasmine AI - Project test",'+(ask?'"OKCancel","Information"':'"OK","Warning"')+')',{JASMINE_NOTICE:message})
}
function identify(){
 const archive=fs.readFileSync(path.join(root,'resources','app.asar'))
 const h=JSON.parse(archive.subarray(16,16+archive.readUInt32LE(12)))
 const file=h.files['package.json'],start=8+archive.readUInt32LE(4)+Number(file.offset)
 const pkg=JSON.parse(archive.subarray(start,start+file.size))
 if(pkg.name!=='jasmine_ai'||pkg.version!=='3.20.0'||!h.files.dist.files['sidebar.js'])throw Error('Unexpected app version or missing sidebar. Run Rebuild-Project-Test-App.bat.')
 const build=require('node:crypto').createHash('sha256').update(archive).digest('hex').slice(0,8)
 return pkg.version+' / '+build
}
function status(){
 return shell('if((Get-Item -LiteralPath $env:JASMINE_PROJECT_EXE).VersionInfo.ProductVersion -notmatch "^3[.]2[.]0([.]0)?$"){throw "Unexpected EXE"};$running=[Diagnostics.Process]::GetProcessesByName("Jasmine AI") | Where-Object {$_.SessionId -eq [Diagnostics.Process]::GetCurrentProcess().SessionId};if($running){if($running | Where-Object {$_.Path -ne $env:JASMINE_PROJECT_EXE}){"installed or other"}else{"project"}}else{"idle"}')
}
function run(checkOnly,readState=status,notice=display,start=()=>spawn(exe,[],{cwd:root,detached:true,stdio:'ignore'}).unref()){
 const label=identify()
 const check=()=>{
  const state=readState()
  if(checkOnly)console.log('Project '+label+' | '+state+' | '+exe)
  else if(state!=='idle')notice('Jasmine AI ('+state+') is already running. Use Quit from the system tray, then open the project shortcut again. No app was closed.')
  return state==='idle'
 }
 if(!check()||checkOnly)return
 if(notice('Open Jasmine AI '+label+' (PROJECT TEST)?\n\n'+exe+'\n\nUses your normal Jasmine profile. No installation.',true)==='OK'&&check())start()
}
module.exports={run}
if(require.main===module){
 try{run(process.argv.includes('--check'))}
 catch(err){if(process.argv.includes('--check'))throw err;display('Cannot verify the test copy. Run Rebuild-Project-Test-App.bat.\n'+err.message.slice(0,140));process.exitCode=1}
}
