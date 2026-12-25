"""Two isolated Electron launches with the offline Chat fixture and disposable storage."""
import json
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from interface_ui import ROOT, DIST, ENTRY, MOUNT, MOCK, SAMPLE, FLAT, assets

HOST=r"""
const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path')
const filename=path.join(process.cwd(),process.env.STEP+'.txt')
const run=async ()=>{
 const pause=ms=>new Promise(r=>setTimeout(r,ms))
 const el=s=>document.querySelector(s), text=s=>el(s)?.textContent||''
 const pick=(s,t)=>[...document.querySelectorAll(s)].find(n=>n.textContent.includes(t))
 async function until(fn,why){
   for(let i=0;i<80;i++){if(fn())return;await pause(80)}
   throw Error(why+' '+text('.jrow.chosen').slice(0,48)+' '+el('textarea[placeholder*="Jasmine"]')?.value)
 }
 const input=()=>el('textarea[placeholder*="Jasmine"]')
 const choose=async name=>{
    pick('.jrow button',name).click()
    await until(()=>text('.jrow.chosen').includes(name),'select '+name)
    await pause(380)
 }
 const fill=async t=>{
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input(),t)
    input().dispatchEvent(new Event('input',{bubbles:true}))
    await until(()=>localStorage.jasmine_composer_drafts_v1?.includes(t),'save '+t)
 }
 await until(()=>input() && pick('.jrow button','Sample B'),'startup')
 await pause(600)
 if(!window.reopening){
   pick('button','Skip tour')?.click()
   await choose('Sample A');await fill('पहला उत्तर')
   input().focus()
   input().setSelectionRange(2,5)
   const dt=new DataTransfer()
   dt.items.add(new File(['fixture'],'अभ्यास.txt',{type:'text/plain'}))
   input().dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}))
   await until(()=>el('.jatt-doc-name')?.textContent==='अभ्यास.txt','draft attachment')
   await choose('Sample B')
   if(input().value||el('.jatt-doc-name'))throw Error('draft leaked from A')
   await choose('Sample A')
   await until(()=>input().value==='पहला उत्तर'&&text('.jatt-doc-name')==='अभ्यास.txt','draft file restored A')
   await choose('Sample B')
   if(input().value||el('.jatt-doc-name'))throw Error('draft leaked on return')
   await fill('दूसरी फ़ाइल')
   el('.jmodel-trigger').click();await until(()=>pick('.jmodel-opt','Helium'),'model')
   pick('.jmodel-opt','Helium').click()
   await until(()=>text('.jmodel-trigger').includes('Helium'),'chosen')
   el('.jlevel-trigger').click();await until(()=>pick('.jthink-btn','Balanced'),'levels')
   pick('.jthink-btn','Balanced').click()
 }else{
   await until(()=>text('.jrow.chosen').includes('Sample B')&&input().value==='दूसरी फ़ाइल','restore B')
   await until(()=>text('.jchat-scroll').includes('नमूना.pdf'),'visible file')
   await choose('Sample C')
   if(input().value)throw Error('draft leaked from B')
   await choose('Sample A')
   await until(()=>input().value==='पहला उत्तर','restore A')
   if(el('.jatt-doc-name'))throw Error('transient attachment survived restart')
   Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input(),'')
   input().dispatchEvent(new Event('input',{bubbles:true}))
   await until(()=>!localStorage.jasmine_composer_drafts_v1?.includes('पहला उत्तर'),'manual clear')
   await choose('Sample B')
   await until(()=>input().value==='दूसरी फ़ाइल','restore B twice')
   await choose('Sample A')
   if(input().value)throw Error('cleared draft reappeared')
 }
 await until(()=>text('.jmodel-trigger').includes('Helium')&&text('.jlevel-trigger').includes('Balanced'),'preferences')
 if(window.req) throw Error('unexpected request')
 await pause(550)
 return 'PASS '+(window.reopening?'restored B and A, C empty':'created drafts A/B')+', Helium Balanced mock, no Send'
}
app.whenReady().then(async()=>{
 if(path.dirname(app.getPath('userData'))!==process.cwd())throw Error('profile')
 const request=require('./workflow-state.js').create(app.getPath('userData'),require('electron').safeStorage,()=> 'A')
 const call=cmd=>{
   const response=request({...cmd,chatId:'A'})
   if(!response.ok)throw Error('workflow '+response.code)
   return response
 }
 if(process.env.STEP==='first'){
   const id=call({op:'save',revision:0,name:'Synthetic',steps:[
     {kind:'note',text:'Write note'},{kind:'manual',text:'Check sent'}
   ]}).selected
   const run=call({id,op:'start',revision:1}).flows[0].run.id
   call({op:'begin',revision:2,id,run,index:0})
   call({op:'confirm',revision:3,id,run,index:0,checked:true,proof:'synthetic note'})
   call({op:'begin',revision:4,id,run,index:1})
 }else{
   const restored=call({op:'list'})
   const run=restored.flows[0].run
   if(restored.revision!==5||!run.open||run.results.length!==1||run.results[0].proof!=='synthetic note')
     throw Error('workflow recovery')
 }
 const recorder=require('./automation-recorder.js').create({
   dir:app.getPath('userData'),storage:require('electron').safeStorage,
   activeChat:()=> 'A',allowed:()=>true,open:()=>{throw Error('no native window allowed')}
 })
 const rec=async (op,params={})=>{
   const result=await recorder.request({chatId:'A',owner:'fixture',op,screen:[1440,840,100],value:[17,0,0],...params})
   if(!result.ok)throw Error('recorder '+op)
   return result
 }
 if(process.env.STEP==='first'){
   const {token}=await rec('record',{app:'jasmine'})
   await rec('change',{token,index:0,next:[19,0,0]})
   await rec('stop',{token,value:[19,0,0]})
   await rec('save',{token,approved:true})
 }else{
   const {items}=await rec('list')
   if(items.length!==1||recorder.active()||items[0].steps[0][0]!==19)throw Error('saved recording')
   const preview=await rec('preview',{id:items[0].id})
   if(preview.index!==0||preview.current[0]!==17)throw Error('unexpected replay')
   recorder.cancel()
 }
 const dictionary=require('./electron/services/offline-voice.js').create({
   dir:app.getPath('userData'),storage:require('electron').safeStorage,
   allowed:id=>id==='A',detect:()=>null
 })
 const first=process.env.STEP==='first'
 const resultVoice=await dictionary.request(first?
   {op:'add',kind:'command',rev:0,heard:'गणना',value:'बारह जोड़ दो',chatId:'A'}:
   {op:'run',text:'गणना',chatId:'A'})
 if(!resultVoice.ok || (first ? resultVoice.rev!==1 : resultVoice.text!=='14'))throw Error('voice dictionary')
 const win=new BrowserWindow({width:1440,height:840,show:false,webPreferences:{backgroundThrottling:false,sandbox:true}})
 const s=win.webContents.session
 s.setPermissionRequestHandler((wc,p,cb)=>cb(false))
 s.setPermissionCheckHandler(()=>false)
 s.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')&&!d.url.startsWith('data:')}))
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 await win.loadFile(path.join(__dirname,'dist/index.html'))
 const result=await win.webContents.executeJavaScript('('+run.toString()+')()')
 const matches=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('native search timeout')),5000)
   win.webContents.on('found-in-page',(_,info)=>{
     if(info.finalUpdate){clearTimeout(timer);resolve(info.matches)}
   })
   win.webContents.findInPage('नमूना.pdf')
 })
 if(!matches)throw Error('native file name search')
 win.webContents.stopFindInPage('clearSelection')
 fs.writeFileSync(filename,result+', native find '+matches+', safeStorage workflow + recorder + dictionary '+process.env.STEP)
 s.flushStorageData()
 win.destroy()
 app.quit()
}).catch(e=>{fs.writeFileSync(filename,String(e));app.exit(1)})
"""

def run():
    read=assets()
    with tempfile.TemporaryDirectory(prefix='jasmine-reopen-') as d:
        folder=Path(d)
        for pattern in ('*.dll','*.pak','*.bin','icudtl.dat','Jasmine AI.exe'):
            for src in ROOT.glob(pattern):
                shutil.copyfile(src,folder/src.name)
        (folder/'locales').mkdir()
        shutil.copyfile(ROOT/'locales/en-US.pak',folder/'locales/en-US.pak')
        app=folder/'resources/app'
        dst=app/'dist'
        (dst/'assets').mkdir(parents=True)
        (app/'package.json').write_text(json.dumps({'name':'synthetic-reopen','main':'index.js'}))
        (app/'index.js').write_text(HOST,'utf8')
        services=app/'electron/services'
        services.mkdir(parents=True)
        for name in ('offline-voice.js','local-ai.js'):
            shutil.copyfile(ROOT/'source/electron/services'/name,services/name)
        for name in ('workflow-state.js','automation-recorder.js','command-safety.js'):
            shutil.copyfile(ROOT/'source/electron/services'/name,app/name)
        for src in [*DIST.glob('*.js'),*DIST.glob('*.css'),*DIST.glob('assets/*'),DIST/'index.html']:
            if not src.is_file():continue
            data=read(src)
            if src.name=='index-DvzbtQSu.js':
                data=data[:data.index(ENTRY)]+MOUNT
            if src.name=='index.html':
                data=data.replace(b'<head>',b'<head><script src="./fixture.js"></script>')
            (dst/src.relative_to(DIST)).write_bytes(data)
        mock=MOCK.replace("calls.push(name);","""calls.push(name);
  if(name==='organization:read')return {schemaVersion:1,revision:1,links:[],projects:[]};
  if(name==='organization:idle'||name==='organization:hold'||name==='organization:release')return true;
  if(name==='organization:select'){localStorage.mockActive=args[0].id;return {ok:true,rows:args[0].rows}}
  if(name==='organization:selection')return {ok:true,activeChatId:localStorage.mockActive||'A'};
""").replace("return [{id:'fixture',title:'Synthetic Chat'", """return ['A','B','C'].map((k,i)=>({id:k,title:'Sample '+k""").replace("id:'a'","id:'a'+k").replace("id:'b'","id:'b'+k").replace(
            'content:window.example','content:window.example+k').replace('}]}];','}]}));')
        # Model/effort belong to the simulated provider. Drafts and active ID use the real renderer.
        mock=mock.replace('window.chosen','localStorage.mockModel').replace('window.effort','localStorage.mockLevel')
        env={k:os.environ[k] for k in ('SystemRoot','WINDIR','PATH','TEMP','TMP') if k in os.environ}
        env.update(APPDATA=d,LOCALAPPDATA=d,USERPROFILE=d)
        for step in ('first','second'):
            setup='window.reopening='+json.dumps(step=='second')+';window.example='+json.dumps(SAMPLE+' नमूना.pdf ')+ ';window.flat='+json.dumps(FLAT)+';'
            (dst/'fixture.js').write_text(setup+mock,'utf8')
            result=subprocess.run([str(folder/'Jasmine AI.exe'),'--disable-gpu','--lang=en-US',
                                   '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
                                   '--user-data-dir='+str(folder/'profile')],
                                  cwd=folder,env=dict(env,STEP=step),creationflags=subprocess.CREATE_NO_WINDOW,timeout=38)
            time.sleep(0.65)  # Let isolated Electron child processes release the temporary DLLs.
            status=(folder/(step+'.txt')).read_text('utf8')
            print(status,flush=True)
            assert result.returncode==0 and status.startswith('PASS')

if __name__=='__main__':
    run()
