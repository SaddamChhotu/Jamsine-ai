'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {create}=require('../source/electron/services/automation-recorder');
const storage=require('./workflow-fixture.cjs');
const mod={exports:{}};
const serviceRequire=require('node:module').createRequire(require.resolve('../source/electron/services/computer-manager'));
require('node:vm').runInNewContext(fs.readFileSync(require.resolve('../source/electron/services/computer-manager'),'utf8'),{
  module:mod,console,process:{env:{}},
  require:name=>name==='electron'||name==='./computer-runtime'?{}:serviceRequire(name)
});
const {ComputerManager}=mod.exports;

function fixture() {
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'rec-test-'));
  const f={chat:'fixture',time:1,locked:false,moves:[],closed:0,active:true,
    display:[0,0,1600,900,96],box:[10,10,640,480]};
  const engine=create({dir,storage,now:()=>f.time,activeChat:()=>f.chat,allowed:()=>!f.locked,hostWindow:()=>1,
    open:()=>({
      close:()=>f.closed++,
      async sample(before,next,display) {
        if(f.private) return {ok:false};
        if(next) {
          if(JSON.stringify(f.box)!==JSON.stringify(before) || JSON.stringify(display)!==JSON.stringify(f.display))
            return {ok:false};
          f.moves.push(next);
          f.box=next;
        }
        return {ok:true,box:f.box,display:f.display,active:f.active};
      }
    })});
  f.engine=engine;
  let token;
  f.call=async(op,more={})=>{
    const r=await engine.request({owner:'owner',chatId:f.chat,op,token,...more});
    if(r.token) token=r.token;
    return r;
  };
  return f;
}
async function capture(f) {
  const before=f.closed;
  const initial=await f.call('record',{app:'notepad'});
  assert.equal(initial.ok,true);
  f.box=[40,40,700,520];
  assert.equal((await f.call('tick')).steps.length,0);
  assert.equal((await f.call('tick')).steps.length,1);
  assert.equal((await f.call('tick')).steps.length,1);
  const draft=await f.call('stop');
  assert.equal(draft.mode,'review');
  assert.equal(f.closed,before+1);
  const saved=await f.call('save',{approved:true,text:'not recorded',next:[0,0,700,520]});
  assert.equal(saved.items.length,1);
  assert.equal(JSON.stringify(saved).includes('not recorded'),false);
  f.box=initial.start;
  return saved.items[0].id;
}

test('#46 stable window changes only, explicit save/preview/one approved step, no duplicate or arbitrary move',async()=>{
  const f=fixture();
  const id=await capture(f);
  assert.equal((await f.call('preview',{id})).index,0);
  assert.equal(f.moves.length,0);
  const cmd={index:0,approved:true,next:[30,50,600,400]};
  const [a,b]=await Promise.all([f.call('step',cmd),f.call('step',cmd)]);
  assert.equal(a.done,true);
  assert.equal(b.ok,false);
  assert.deepEqual(f.moves,[[40,40,700,520]]);
  assert.equal((await f.call('step',cmd)).ok,false);
  assert.equal(f.moves.length,1);
});
test('#46 private context, moved target, DPI, lock, chat change and expired preview all stop before movement',async()=>{
  for(const patch of [{private:true},{box:[20,20,640,480]},{display:[0,0,1600,900,144]},
    {locked:true},{chat:'different'},{time:180001}]) {
    const f=fixture();
    const id=await capture(f);
    assert.equal((await f.call('preview',{id})).ok,true);
    Object.assign(f,patch);
    assert.equal((await f.call('step',{index:0,approved:true})).ok,false);
    assert.equal(f.engine.active(),false);
    assert.equal(f.moves.length,0);
  }
});
test('#46 reject unlisted apps, discarded review, private recording, invalid settings and skipped approval',async()=>{
  const f=fixture();
  assert.equal((await f.call('record',{app:'browser'})).ok,false);
  await f.call('record',{app:'paint'});
  f.private=true;
  assert.equal((await f.call('tick')).ok,false);
  assert.equal(f.closed,1);
  const view={app:'jasmine',screen:[720,600,100],value:[17,0,0]};
  await f.call('record',view);
  assert.equal((await f.call('change',{...view,index:0,next:[19,'text',1]})).ok,false);
  await f.call('record',view);
  await f.call('change',{...view,index:0,next:[19,0,1]});
  await f.call('stop',{...view,value:[19,0,1]});
  assert.equal((await f.call('save')).ok,false);
  assert.deepEqual((await f.call('list')).items,[]);
  f.private=false;
  const id=await capture(f);
  await f.call('preview',{id});
  assert.equal((await f.call('step',{index:0})).ok,false);
  assert.equal(f.moves.length,0);
  f.chat='other';
  assert.deepEqual((await f.call('list')).items,[]);
});
test('#46 Computer Stop cancels recorder, simultaneous agent run blocked',async()=>{
  const f=fixture();
  await f.call('record',{app:'calculator'});
  const host={recorder:f.engine,current:null};
  assert.match((await ComputerManager.prototype.runTask.call(host,{task:'synthetic'})).error,/Recorder/);
  assert.equal(ComputerManager.prototype.stop.call(host).ok,true);
  assert.equal(f.engine.active(),false);
  assert.equal(f.closed,1);
});

test('#46 Windows helper uses fixed window and semantic bounds, rejects mismatches without raw input',()=>{
  const ps=fs.readFileSync(path.join(__dirname,'../source/electron/services/recorder-window.ps1'),'utf8');
  assert.doesNotMatch(ps,/SendKeys|SendInput|mouse_event|keybd_event|CopyFromScreen|GetClipboard/i);
  // Substitute every OS boundary. A real PowerShell process runs the production guard and JSON protocol.
  const stub=`
public static class RecorderWindow {
 public static bool IsCalculatorFrame(IntPtr frame,int processId){return frame.ToInt32()==4 && processId==12;}
 public struct Rect { public int Left,Top,Right,Bottom; }
 public static Rect pos=new Rect {Left=15,Top=40,Right=615,Bottom=440};
 public static IntPtr GetForegroundWindow(){return new IntPtr(5);}
 public static bool IsWindowVisible(IntPtr w){return true;}
 public static bool IsWindowEnabled(IntPtr w){return true;}
 public static bool IsIconic(IntPtr w){return false;}
 public static bool IsZoomed(IntPtr w){return false;}
 public static bool GetWindowRect(IntPtr w,out Rect r){r=pos;return true;}
 public static bool SetWindowPos(IntPtr w,IntPtr z,int x,int y,int width,int height,uint flags){
  if(w.ToInt32()!=4 || flags!=20)throw new Exception();
  pos=new Rect {Left=x,Top=y,Right=x+width,Bottom=y+height};return true;
 }
 public static int GetDpiForWindow(IntPtr w){return 96;}
 public static int SetThreadDpiAwarenessContext(IntPtr c){return 1;}
}`;
  const fixture=String.raw`
function Get-Process([string]$Name) {
    if($Name -eq 'CalculatorApp'){return [pscustomobject]@{MainWindowHandle=[intptr]0;Path="$env:ProgramFiles\WindowsApps\Microsoft.WindowsCalculator_12_x64__8wekyb3d8bbwe\CalculatorApp.exe";Id=12;StartTime=[datetime]::MinValue;HasExited=$false}}
    if($Name -notin @('notepad','ApplicationFrameHost')){throw 'name'}
    $p=[pscustomobject]@{MainWindowHandle=[intptr]4;Path="$env:SystemRoot\System32\notepad.exe";MainWindowTitle='Sample';Id=9;StartTime=[datetime]::MinValue}
    if($Name -eq 'ApplicationFrameHost'){$p.Path="$env:SystemRoot\System32\ApplicationFrameHost.exe"}
    $p | Add-Member ScriptMethod Refresh {}
    $p
}
$mock=[pscustomobject]@{Current=@{IsPassword=$false}}
$mock | Add-Member ScriptMethod FindFirst {return $null}
`;
  const script=ps.replace(/public static class RecorderWindow[\s\S]*?\}(?=\r?\n"@)/,stub)
    .replace('$bound = $null',fixture+'\n$bound = $null')
    .replace('[System.Windows.Automation.AutomationElement]::FromHandle($handle)','$mock')
    .replace('[System.Windows.Automation.AutomationElement]::FocusedElement','$mock')
    .replace('[System.Windows.Forms.Screen]::FromHandle($handle)',"@{DeviceName='sample';WorkingArea=[Drawing.Rectangle]::new(0,0,1440,900)}");
  assert.doesNotMatch(script,/DllImport|::FromHandle|::FocusedElement/);
  for(const app of ['notepad','calculator']){
  const cmd={app,hostWindow:5};
  const move={...cmd,before:[15,40,600,400],display:[0,0,1440,900,96],next:[20,55,650,440]};
  const result=require('node:child_process').spawnSync(require('../source/electron/services/command-safety').getWindowsPowerShellPath(),
    ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {input:[cmd,move,move].map(x=>JSON.stringify(x)).join('\n')+'\n',encoding:'utf8',windowsHide:true,timeout:15000});
  assert.equal(result.status,0,result.stderr);
  const rows=result.stdout.trim().split(/\r?\n/).map(JSON.parse);
  assert.deepEqual(rows.map(x=>x.ok),[true,true,false]);
  assert.deepEqual(rows[1].box,move.next);
  }
});
