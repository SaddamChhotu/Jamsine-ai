'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {fit,dimensions}=require('../source/electron/services/documents/engine');
const {create}=require('../source/electron/services/documents/controller');
const {allowed}=require('../source/electron/services/health/system');
const {parse}=require('../source/dist/document-commands');
const {frame}=require('../source/electron/services/documents/portrait');
test('voice supports explicit sizes, Hindi and English, rejects unrelated sentences',()=>{
  assert.deepEqual(parse('जास्मीन डॉक्यूमेंट टूल्स खोलो।'),{action:'open'});
  assert.deepEqual(parse('फोटो क्रॉप करो'),{action:'detect'});
  assert.deepEqual(parse('फोटो पचास केबी की कर दो'),{action:'limit',kb:50});
  assert.deepEqual(parse('200 by 230 pixels and 50 KB'),{action:'size',w:200,h:230,unit:'px',kb:50});
  assert.equal(parse('३५ बाय ४५ मिमी करो').unit,'mm');
  for(const str of ['save without asking','फोटो क्रॉप मत करो','0 KB','100000 KB','delete all'])assert.equal(parse(str),null);
});
test('portrait selection stays inside the scan and retains ratio near edges',()=>{
  for(const x of [0,420,900]){
    const box=frame({x,y:10,w:100,h:120},1000,1200,35/45);
    assert.ok(box.x>=0&&box.y>=0&&box.x+box.w<=1000&&box.y+box.h<=1200);
    assert.ok(Math.abs(box.w/box.h-35/45)<1e-6);
  }
});
const area={x:20,y:30,w:900,h:1200};
const params={unit:'px',w:0,h:0,kb:50,dpi:300};
test('crop centers without stretching, auto dimension and byte cap',()=>{
  assert.deepEqual(fit(area,3),{x:20,y:480,w:900,h:300});
  assert.deepEqual(dimensions(area,{...params,h:400}),{width:300,height:400,limit:50000});
  assert.deepEqual(dimensions(area,{...params,unit:'cm',w:3.5,h:4.5}),{width:413,height:531,limit:50000});
});
test('invalid size, oversized canvas and fractional pixels rejected',()=>{
  for(const p of [{h:-1},{w:2.1},{w:5000,h:5000},{kb:-10},{dpi:0},{w:NaN}])
    assert.throws(()=>dimensions(area,{...params,...p}));
});
test('document access follows login and session lock',()=>{
  assert.equal(allowed('documents',{signedIn:true,locked:false}),true);
  for(const p of [{locked:true},{quitting:true},{signedIn:false}])
    assert.equal(allowed('documents',{signedIn:true,...p}),false);
});
test('native copy refuses overwrite, untrusted frames, cancellation and lock during save',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'jas-doc-test-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  let win,handler,locked=false;
  class Window extends EventEmitter {
    constructor(){super();win=this;this.webContents={mainFrame:{},setWindowOpenHandler(){},on(){}};}
    loadFile(){}
    isDestroyed(){return !!this.done;}
    destroy(){this.done=true;this.emit('closed');}
  }
  const ipcMain={handle(_,fn){handler=fn;},removeHandler(){handler=null;}};
  const filePath=path.join(dir,'copy.jpg');
  const dialog={showSaveDialog:async()=>({filePath})};
  const api=create({BrowserWindow:Window,dialog,ipcMain,can:()=>!locked});
  await api.open();
  const event={sender:win.webContents,senderFrame:win.webContents.mainFrame};
  const save=(text)=>handler(event,'jpg',Buffer.from(text));
  assert.equal(await handler({...event,senderFrame:{}},'jpg',Buffer.from('x')),'error');
  assert.equal(await save('original'),'saved');
  assert.equal(await save('replacement'),'exists');
  assert.equal(await fs.readFile(filePath,'utf8'),'original');
  dialog.showSaveDialog=async()=>({canceled:true});
  assert.equal(await save('x'),'cancel');
  dialog.showSaveDialog=async()=>{locked=true;api.hide();return {filePath:path.join(dir,'later.jpg')};};
  assert.equal(await save('x'),'cancel');
  assert.deepEqual(await fs.readdir(dir),['copy.jpg']);
  assert.ok(win.done);api.close();assert.equal(handler,null);
});
