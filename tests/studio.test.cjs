'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {EventEmitter}=require('node:events');
const {index,read,snapshot,stage,commit,promptFor}=require('../source/electron/services/studio/workshop');
const {quick,metrics,targets,build,verify}=require('../source/electron/services/studio/rules');
const {slots,clear}=require('../source/electron/services/studio/routine');
const {tail,codes,script,Watcher}=require('../source/electron/services/studio/watch');
const {createStudio}=require('../source/electron/services/studio/controller');
const {allowed}=require('../source/electron/services/health/system');
const {activity,suggestion}=require('../source/electron/services/studio/routine');
const {retest}=require('../source/electron/services/studio/workshop');
const edit={action:'command',kind:'reply',name:'focus',text:'One task at a time'};
function setup(t){
  const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'jasmine56-')));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const f of [...targets,'source/package.json']){
    fs.mkdirSync(path.dirname(path.join(root,f)),{recursive:true});
    fs.copyFileSync(path.resolve(__dirname,'..',f),path.join(root,f));
  }
  const project=index(root);
  return {root,project,snap:(f=quick)=>snapshot(project,f,root)};
}
function store(){
  const kv=new Map();
  return {isPaused:()=>false,getMeta:(k,d)=>kv.get(k)??d,setMeta:(k,v)=>kv.set(k,v)};
}
test('three distinct days, same slot, 21-day expiry, disable and clear',()=>{
  const s=store(),at=(day,h=11)=>new Date(2026,9,day,h);
  for(const day of [1,1,2,3])slots(s,at(day),true);
  assert.equal(slots(s,at(3)).days,3);
  assert.equal(slots(s,at(3,12)).days,0);
  assert.equal(slots(s,at(22)).days,2);
  s.setMeta('digest_enabled','0');assert.equal(slots(s,at(22),true).available,false);
  s.setMeta('digest_enabled','1');clear(s);assert.equal(slots(s,at(22)).days,0);
});
test('only issue codes leave local classifier, unknown editors are refused',t=>{
  const {root}=setup(t);
  const p=path.join(root,'sample.log');
  fs.writeFileSync(p,'TypeError Alice@example.org api-key=synthetic\nTypeError ECONNREFUSED');
  assert.deepEqual(tail(p),['TypeError','ECONNREFUSED']);
  assert.deepEqual(codes('TypeErrors user secrets'),[]);
  assert.throws(()=>script('Chrome'));
  assert.match(script('Code'),/IsPassword/);
  assert.throws(()=>new Watcher(()=>false,()=>{}).start('Code'));
});
test('project scope excludes unrelated files, private text and hard links',t=>{
  const {root,project}=setup(t);
  assert.equal(project.files.length,targets.length);
  for(const file of ['../app.js','source/electron/main.js','source/package-lock.json','source/electron/services/memory/store.js'])
    assert.throws(()=>snapshot(project,file,root));
  const f=path.join(root,quick);
  fs.appendFileSync(f,'\n// password = synthetic-credential');
  assert.throws(()=>read(root,quick));
  fs.copyFileSync(path.resolve(__dirname,'..',quick),f);
  fs.linkSync(f,path.join(root,'alias.js'));
  assert.throws(()=>read(root,quick));
});
test('local command needs explicit exact approval, has a verified backup and undo',t=>{
  const {root,snap}=setup(t);
  const s=snap(),d=stage(s,edit);
  assert.equal(fs.readFileSync(s.backup,'utf8'),s.base);
  assert.ok(d.preview.canSave);assert.match(d.preview.diff,/focus/);
  assert.throws(()=>commit(d,d.id,false));assert.throws(()=>commit(d,'stale',true));
  assert.equal(read(root,quick),s.base);
  commit(d,d.id,true);
  assert.equal(read(root,quick),d.after);
  const local=require(path.join(root,'source/dist/local-recovery.js'));
  assert.equal(local.localReply('/FOCUS'),edit.text);
  assert.equal(local.localReply('10+3'),'13');
  assert.throws(()=>commit(d,d.id,true));
  commit(d,d.id,true,true);
  assert.equal(read(root,quick),s.base);
});
test('numeric conversions and local remove use a fixed command template',t=>{
  const {snap}=setup(t);
  const s=snap();
  const change={action:'command',name:'fahr',kind:'convert',factor:1.8,offset:32,unit:'°F'};
  const d=stage(s,change);assert.ok(d.preview.canSave);
  assert.equal(build(quick,d.after,{action:'remove',name:'fahr'}),s.base);
  assert.throws(()=>stage(s,{...change,factor:Infinity}));
  assert.throws(()=>stage(s,{...edit,text:'token=synthetic-secret'}));
  assert.throws(()=>stage(s,{...edit,name:'../oops'}));
});
test('syntax errors and untrusted scripts never run and cannot be saved',t=>{
  const {snap}=setup(t);
  const s=snap();
  const rep=replace=>({action:'replace',find:"'use strict';",replace});
  assert.throws(()=>stage(s,rep('const = ;')),/Syntax/);
  const d=stage(s,rep('throw Error("must not run");'));
  assert.equal(d.preview.canSave,false);
  assert.throws(()=>commit(d,d.id,true));
  assert.throws(()=>stage(s,{action:'replace',find:' ',replace:'x'}));
});
test('changed source, changed backup and changed draft all invalidate approval',t=>{
  const {snap,root}=setup(t);
  const a=stage(snap(),edit);a.after+=' ';assert.throws(()=>commit(a,a.id,true));
  const b=stage(snap(),edit);fs.appendFileSync(b.backup,' ');assert.throws(()=>commit(b,b.id,true));
  const c=stage(snap(),edit);
  fs.appendFileSync(path.join(root,quick),'\n// concurrent work');
  assert.throws(()=>commit(c,c.id,true));
  assert.match(read(root,quick),/concurrent work/);
});
test('bounded metrics changes pass smoke tests, invalid settings blocked',t=>{
  const {snap}=setup(t);
  const s=snap(metrics);
  const change={action:'replace',find:'slice(-60)',replace:'slice(-45)'};
  assert.ok(stage(s,change).preview.canSave);
  assert.equal(stage(s,{...change,replace:'slice(-999)'}).preview.canSave,false);
  assert.equal(verify(metrics,s.base+'\nthrow new Error();'),null);
});
test('restoration of a damaged command module is testable without loading broken source',t=>{
  const {root,snap}=setup(t);
  fs.appendFileSync(path.join(root,quick),'\nconst =');
  assert.equal(index(root).files[0].status,'SyntaxError');
  const d=stage(snap(),{action:'restore'});
  assert.ok(d.preview.canSave);
});
test('model payload contains selected module only, no paths or credentials',t=>{
  const {snap,root}=setup(t);
  const s=snap();
  const p=promptFor(s,'add a short greeting',['TypeError']);
  assert.ok(!p.includes(root)&&p.includes('TypeError')&&p.includes(quick));
  assert.throws(()=>promptFor(s,'password=synthetic-key',[]));
});
test('activities count distinct days without mixing time slots or labels',()=>{
  const s=store(),at=(d,h=10)=>new Date(2026,10,d,h);
  for(const day of [1,1,2,3])activity(s,'study',at(day),true);
  assert.equal(activity(s,'study',at(3)).days,3);
  assert.equal(activity(s,'coding',at(3)).days,0);
  assert.equal(activity(s,'study',at(3,14)).days,0);
  assert.equal(activity(s,'study',at(22)).days,2);
  clear(s);assert.equal(activity(s,'study',at(22)).days,0);
});
test('routine does not store free text, paused or disabled events',()=>{
  const s=store();
  activity(s,'personal words',new Date(),true);
  assert.equal(s.getMeta('studio_activity_v1'),'[]');
  s.setMeta('digest_enabled','0');activity(s,'study',new Date(),true);
  s.setMeta('digest_enabled','1');s.isPaused=()=>true;
  activity(s,'study',new Date(),true);
  assert.equal(s.getMeta('studio_activity_v1'),'[]');
});
test('quiet suggestions require three days and share a one hour limit',()=>{
  assert.equal(suggestion('work',2,0,null),'');
  assert.ok(suggestion('work',3,0,null));
  assert.equal(suggestion('study',3,3599999,0),'');
  assert.ok(suggestion('study',3,3600000,0));
  assert.equal(suggestion('unknown',9,3600000,null),'');
});
test('build output import ignores private strings, wrong file types and linked files',t=>{
  const {root}=setup(t),p=path.join(root,'flutter.log');
  fs.writeFileSync(p,'TypeError '+'.'.repeat(66000)+' FlutterError account@example.org RenderFlex');
  assert.deepEqual(tail(p,true),['FlutterError','RenderFlex']);
  fs.copyFileSync(p,p+'.js');assert.deepEqual(tail(p+'.js',true),[]);
  fs.linkSync(p,p+'.txt');assert.deepEqual(tail(p,true),[]);
  assert.match(script('studio64'),/studio64/);
});
const threshold={action:'command',kind:'threshold',name:'score',limit:60,below:'Review',otherwise:'Continue'};
test('number check is tested in isolation and works at the exact boundary',t=>{
  const {root,snap}=setup(t),d=stage(snap(),threshold);
  assert.ok(d.preview.canSave);assert.doesNotMatch(read(root,quick),/name":"score/);
  commit(d,d.id,true);
  const run=require(path.join(root,quick));
  assert.equal(run('/score 59.99'),'Review');assert.equal(run('/score 60'),'Continue');
  assert.equal(run('/score 101'),'Continue');assert.equal(run('/score other'),null);
  commit(d,d.id,true,true);
});
test('invalid number checks cannot be saved',t=>{
  const {snap}=setup(t),s=snap();
  for(const patch of [{limit:null},{limit:Infinity},{limit:-1000001},{below:'password=sample-key'},{otherwise:''}])
    assert.throws(()=>stage(s,{...threshold,...patch}));
});
test('retest creates a new approval and binds a verified snapshot',t=>{
  const {snap}=setup(t),d=stage(snap(),edit),again=retest(d);
  const meta=JSON.parse(fs.readFileSync(d.backup+'.json'));
  assert.equal(meta.file,d.file);assert.equal(meta.contextHash,d.contextHash);
  assert.equal(again.preview.hash,d.preview.hash);assert.notEqual(again.id,d.id);
  assert.throws(()=>commit(again,d.id,true));
  fs.appendFileSync(d.backup,'x');assert.throws(()=>retest(again),/Backup/);
});
for(const file of [metrics,'source/package.json'])test('conflict blocks retest and save after another editor changes '+file,t=>{
  const {snap,root}=setup(t),d=stage(snap(),edit);
  fs.appendFileSync(path.join(root,file),' ');
  assert.throws(()=>retest(d),/conflict/);
  assert.throws(()=>commit(d,d.id,true),/conflict/);
  assert.equal(read(root,quick),d.base);
});
test('Studio gates IPC, confirmation and stale state during lock',async t=>{
  const {root}=setup(t);
  let handler,panel,unlocked=true,approved=false,keyCalls=0;
  class Window extends EventEmitter{
    constructor(){super();panel=this;this.webContents=Object.assign(new EventEmitter(),{
      mainFrame:{},setWindowOpenHandler(){},session:{setPermissionRequestHandler(){}}});}
    removeMenu(){} async loadFile(){}show(){}isDestroyed(){return this.closed;}destroy(){this.closed=true;this.emit('closed');}
  }
  const ipcMain={handle:(_,fn)=>{handler=fn;},removeHandler:()=>{handler=null;}};
  const dialog={showOpenDialog:async()=>({filePaths:[root]}),showMessageBox:async()=>({response:approved?1:0})};
  const voice={},memory={store:store(),ready:true};
  let updating=false;
  const studio=createStudio({BrowserWindow:Window,dialog,ipcMain,can:()=>unlocked,root,memory,voice,busyProject:()=>updating,
    doctor:{events:[],data:{}},getKey:()=>{keyCalls++;return '';},getModel:()=>'test'});
  studio.open();
  const event={sender:panel.webContents,senderFrame:panel.webContents.mainFrame};
  assert.ok((await handler({...event,senderFrame:{}},'state')).error);
  const call=(action,input)=>handler(event,action,input);
  await call('preferences',{delivery:true,learn:true});assert.ok(voice.personalization().delivery);
  await call('project');
  const {source}=await call('file',{file:quick});
  const prompt=await call('prepare',{file:quick,seen:source,request:'Add command'});
  assert.ok(prompt.prompt);
  assert.ok((await call('send',{id:prompt.id})).error);
  assert.equal(keyCalls,0);
  const old=await call('stage',{file:quick,seen:source,edit});
  const draft=await call('retest',{id:old.id});
  assert.ok(draft.canSave);
  assert.ok((await call('save',{id:old.id})).error);
  updating=true;assert.match((await call('save',{id:draft.id})).error,/in progress/);
  updating=false;
  assert.ok((await call('save',{id:draft.id})).error);
  approved=true;
  assert.ok((await call('save',{id:draft.id})).hash);
  assert.ok((await call('undo')).hash);
  assert.equal(read(root,quick),source);
  unlocked=false;studio.tick();
  assert.ok(panel.closed);assert.ok((await call('state')).error);
  assert.equal(allowed('studio',{signedIn:true,locked:true}),false);
  unlocked=true;assert.equal(voice.personalization().delivery,false);
  studio.close();assert.equal(handler,null);
});
test('local index reports a syntax location without executing the selected code',t=>{
  const {root}=setup(t);
  fs.writeFileSync(path.join(root,quick),'throw Error("not run");\nconst = ;');
  const p=index(root);
  assert.equal(p.files[0].errorLine,2);
  assert.ok(p.files.find(f=>f.file===metrics).imports.includes('node:os'));
  assert.ok(p.dependencies>0);
});
test('a changed backup descriptor stops approval',t=>{
  const {snap}=setup(t),d=stage(snap(),edit);
  fs.writeFileSync(d.backup+'.json','{}');
  assert.throws(()=>commit(d,d.id,true),/metadata/);
});
test('Studio markup contains the controls referenced by its script',()=>{
  const dir=path.resolve(__dirname,'../source/electron/services/studio');
  const html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
  const script=fs.readFileSync(path.join(dir,'ui.js'),'utf8');
  new (require('node:vm').Script)(script);
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const [,id] of script.matchAll(/(?:\$|click|text|show|value)\('([\w-]+)'/g))assert.ok(ids.includes(id),id);
});
