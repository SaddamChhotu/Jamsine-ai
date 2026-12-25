
'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const svc=name=>require('../source/electron/services/'+name)
test('long search leaves intact links and fits the response cap',()=>{
 const {formatResult}=svc('web-search')
 const url='https://example.org/source'
 const out=formatResult({text:'a'.repeat(6000),sources:[{title:'title',uri:url}]})
 assert.ok(out.length<=3000)
 assert.ok(out.includes(url))
 assert.ok(formatResult({text:'short',sources:[{title:'a'.repeat(8000),uri:url}]}).includes(url))
})
test('weather missing input is not mistaken for zero',()=>{
 const {cleanCoords}=svc('weather')
 for(const bad of [null,' ',false,[],NaN,Infinity,'NaN'])assert.equal(cleanCoords(bad,0),null)
 assert.deepEqual(cleanCoords('0',0),{lat:0,lon:0})
})
test('World rejects impossible dates and accepts leap day',()=>{
 const {parseSeenDate}=svc('world-feed')._internals
 assert.equal(parseSeenDate('20260230T000000Z'),null)
 assert.equal(parseSeenDate('20240229T000000Z'),Date.UTC(2024,1,29))
})
test('media duration validates minutes and seconds',()=>{
 const {durationSeconds:read}=svc('media-finder')
 assert.equal(read('02:99'),0);assert.equal(read('1:60:30'),0)
 assert.equal(read('02:05'),125);assert.equal(read('1:00:02'),3602);assert.equal(read('90:30'),5430)
})
test('Hindi skills have stable, distinct valid internal identifiers',t=>{
 const {slugify,isValidName,SkillsLibrary}=svc('skills/library')
 const name='मेरी रिपोर्ट'
 assert.ok(isValidName(slugify(name)))
 assert.notEqual(slugify(name),slugify('मेरी फ़ाइल'))
 assert.equal(slugify('Weekly report'),'weekly-report')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'JasmineSkill-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const library=new SkillsLibrary({skillsDir:()=>dir})
 const saved=library.save({name,description:'sample',body:'demo'})
 assert.ok(saved.ok,saved.error)
 assert.equal(library.read(saved.skill.name).displayName,name)
 assert.ok(library.save({name:saved.skill.name,originalName:saved.skill.name,description:'sample',body:'demo updated'}).ok)
 assert.equal(library.read(saved.skill.name).displayName,name)
})

test('Mini open waits for a ready unlocked window, expires and is consumed once',()=>{
 const Module=require('node:module'),orig=Module._load
 let DesktopPresence
 try{
  Module._load=function(id,...a){return id==='electron'?{}:id==='./desktop-presence-native'?{}:orig.call(this,id,...a)}
  DesktopPresence=svc('desktop-presence').DesktopPresence
 }finally{Module._load=orig}
 let locked=true
 const calls=[],p=Object.assign(Object.create(DesktopPresence.prototype),{
  main:{isDestroyed:()=>false},isLocked:()=>locked,openChatsUntil:Date.now()+60000,
  _sendTo:(_,channel)=>{calls.push(channel);return true}
 })
 p.deliverOpenChats();p.sidebarReady=true;p.deliverOpenChats()
 locked=false;p.systemLocked=true;p.deliverOpenChats()
 assert.equal(calls.length,0)
 p.systemLocked=false;p.deliverOpenChats();p.deliverOpenChats()
 p.openChatsUntil=Date.now()-50;p.deliverOpenChats()
 assert.deepEqual(calls,['organization:open'])
})
function sidebar(width=1440){
 const window={},state=[],refs=[],effects=[],buttons=[],pages=[]
 let i,j,rows
 class Observer{
  constructor(cb){this.cb=cb}
  observe(el){pages.push(this.cb)}
  disconnect(){}
 }
 require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname,'../source/dist/sidebar.js'),'utf8'),
  {window,innerWidth:width,Intl,IntersectionObserver:Observer,document:{},requestAnimationFrame:()=>{}})
 const panel=window.jasminePanel({
  useState(x){const k=i++;if(!(k in state))state[k]=typeof x==='function'?x():x
   return [state[k],v=>{state[k]=typeof v==='function'?v(state[k]):v}]},
  useRef(x){return refs[j++]??={current:x}},useEffect(f){effects.push(f)},useMemo:f=>f(),
  useLayoutEffect(f){effects.push(f)},
  createElement(fn,p,...children){
   if(typeof fn==='function')return fn({...p,children})
   if(p?.className?.startsWith('jrow '))rows++
   if(p?.className==='jtitle')buttons.push(p)
   if(p?.style?.display==='flow-root')p.ref.current={closest:()=>null,contains:()=>false,offsetHeight:1400}
   return {fn,p,children}
  }
 })
 return {state,buttons,pages,render(props){
  i=j=rows=buttons.length=pages.length=effects.length=0
  panel({managed:true,active:'A',width:340,...props})
  effects[0]()
  for(const f of effects.slice(1))if(String(f).includes('const el=host.current'))f()
  return rows
 }}
}
test('sidebar bounds 5000 rows and renders the last page and search result',()=>{
 const view=sidebar(),chats=Array.from({length:5000},(_,i)=>({id:'c'+i,title:'name '+i,timestamp:100000-i}))
 assert.equal(view.render({chats}),40)
 assert.equal(view.pages.length,125)
 view.pages[0]([{isIntersecting:false}]);view.pages.at(-1)([{isIntersecting:true}])
 assert.equal(view.render({chats}),40)
 assert.equal(view.buttons.at(-1).title,'name 4999')
 view.state[7]='name 4999'
 assert.equal(view.render({chats}),1)
 assert.equal(view.buttons[0].title,'name 4999')
})
test('narrow drawer waits for confirmed active chat and tolerates old timestamps',async()=>{
 const view=sidebar(900),chats=[{id:'B',timestamp:'2026-02-01T12:00:00Z'},{id:'C',timestamp:'invalid'}]
 view.state[2]={};view.state[9]=true
 view.render({chats,onSwitch:()=>{}})
 await view.buttons[0].onClick()
 view.render({chats})
 assert.equal(view.state[9],true)
 view.render({chats,active:'B'})
 assert.equal(view.state[9],false)
})
