'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const apps=['Code','Cursor','Antigravity','devenv','pycharm64','studio64'];
const advice=Object.freeze({
  SyntaxError:'Check the first reported line and the brackets or quotes just before it.',
  TypeError:'Check the input type and the missing or undefined value at the first failing call.',
  ReferenceError:'Check the spelling, import and declaration order of the missing name.',
  ModuleNotFoundError:'Compare the active environment and project dependencies with the failing import.',
  MODULE_NOT_FOUND:'Check the module path and the dependency list in the selected project.',
  EADDRINUSE:'Another listener may own the port. Check for duplicate app instances first.',
  ECONNREFUSED:'Check whether the expected service is running and listening.',
  ETIMEDOUT:'Check service reachability and retry limits. Avoid replaying actions.',
  ENOENT:'Check the working directory and required resource name.',
  EACCES:'Check file permissions. Keep the original access restrictions in place.',
  RangeError:'Check array bounds, limits and recursion.',
  ValueError:'Check input format and validate values before conversion.',
  AttributeError:'Check the value and type of the object before reading the attribute.',
  TS2322:'Compare the assigned value with the declared TypeScript type.',
  TS2304:'Check the missing symbol and imports.',
  TS2339:'Check the declared type and optional properties.',
  GradleException:'Look for the first failed task in the Gradle build output.',
  MissingPluginException:'Check plugin registration and whether the native app was rebuilt.',
  RenderFlex:'Check the available width or height and the constraints of the overflowing widget.',
  FlutterError:'Review the first framework error and the widget that triggered it.'
});
const pattern='\\b('+Object.keys(advice).join('|')+')\\b';
function codes(text){return [...new Set(String(text).slice(-65536).match(new RegExp(pattern,'g'))||[])].slice(-6);}
function tail(file,selected=false) {
  if(!file)return [];
  let fd;
  try{
    const stat=fs.lstatSync(file);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1)return [];
    if(selected&&(!/\.(log|txt)$/i.test(file)||!path.isAbsolute(file)||file.startsWith('\\\\')||
      fs.realpathSync.native(file)!==file))return [];
    fd=fs.openSync(file,'r');
    const buf=Buffer.alloc(Math.min(stat.size,65536));
    const n=fs.readSync(fd,buf,0,buf.length,stat.size-buf.length);
    return codes(buf.toString('utf8',0,n));
  }catch{return [];}finally{if(fd!==undefined)fs.closeSync(fd);}
}
function script(app){
  if(!apps.includes(app))throw Error('Choose a supported editor.');
  return String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class JasmineFront {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint id);
}
'@
function Read-JasmineIssue {
  $handle=[JasmineFront]::GetForegroundWindow()
  [uint32]$ownerId=0
  [void][JasmineFront]::GetWindowThreadProcessId($handle,[ref]$ownerId)
  if(!$ownerId -or (Get-Process -Id $ownerId).ProcessName -ne '${app}'){return 'idle'}
  $root=[Windows.Automation.AutomationElement]::FromHandle($handle)
  $walk=[Windows.Automation.TreeWalker]::ControlViewWalker
  $queue=New-Object System.Collections.Queue
  $queue.Enqueue($root)
  $timer=[Diagnostics.Stopwatch]::StartNew()
  $count=0
  while($queue.Count -and $count -lt 180 -and $timer.ElapsedMilliseconds -lt 900){
    if([JasmineFront]::GetForegroundWindow() -ne $handle){return 'idle'}
    $node=$queue.Dequeue()
    $count++
    $c=$node.Current
    if($c.IsOffscreen -or $c.IsPassword){continue}
    if($c.ControlType.ProgrammaticName -in 'ControlType.Text','ControlType.StatusBar','ControlType.ListItem','ControlType.TreeItem'){
      if($c.Name -cmatch '${pattern}' -and [JasmineFront]::GetForegroundWindow() -eq $handle){return $Matches[1]}
    }
    $child=$walk.GetFirstChild($node)
    while($null -ne $child -and ($count+$queue.Count) -lt 180 -and $timer.ElapsedMilliseconds -lt 900){
      $queue.Enqueue($child)
      $child=$walk.GetNextSibling($child)
    }
  }
  return 'checked'
}
while([Console]::ReadLine() -eq 'check'){
  try{[Console]::WriteLine((Read-JasmineIssue))}catch{[Console]::WriteLine('unavailable')}
}`;
}
class Watcher{
  constructor(allowed,notify){this.allowed=allowed;this.notify=notify;}
  start(app){
    this.stop();
    const cmd=script(app);
    if(!this.allowed()||process.platform!=='win32')throw Error('Watcher unavailable.');
    const sysRoot=process.env.SystemRoot||process.env.windir||'C:\\Windows';
    const bin=path.join(sysRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const child=spawn(bin,['-NoLogo','-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,stdio:['pipe','pipe','ignore']});
    this.child=child;this.app=app;this.state='Starting';
    const fail=()=>{if(this.child===child){this.stop();this.state='Unavailable';}};
    child.on('error',fail);child.on('exit',fail);child.stdin.on('error',fail);
    let buf='',firstCheck=true;
    child.stdout.on('data',chunk=>{
      if(this.child!==child||!this.allowed())return;
      buf+=chunk;
      if(buf.length>400)return fail();
      let nl;
      while((nl=buf.indexOf('\n'))!==-1){
        const word=buf.slice(0,nl).trim();
        buf=buf.slice(nl+1);
        if(!word)continue;
        clearTimeout(this.timeout);
        this.timeout=null;
        if(Object.hasOwn(advice,word)){
          this.state='Detected';
          if(this.last!==word || Date.now()-this.at>120000){
            this.last=word;this.at=Date.now();
            this.notify(word);
          }
        }else this.state=word==='idle'?'Waiting for foreground editor':word==='checked'?'Checked visible labels':'Unavailable';
      }
    });
    const check=()=>{
      if(this.child!==child)return;
      if(!this.allowed())return this.stop();
      clearTimeout(this.timeout);
      const waitMs=firstCheck?16000:9500;
      firstCheck=false;
      this.timeout=setTimeout(fail,waitMs);
      child.stdin.write('check\n');
    };
    this.interval=setInterval(check,12000);check();
  }
  stop(){
    clearInterval(this.interval);clearTimeout(this.timeout);
    const child=this.child;this.child=null;
    if(child){child.stdin.end();child.kill();}
    this.state='Off';this.app=this.last=null;
  }
}
module.exports={apps,advice,codes,tail,script,Watcher};
