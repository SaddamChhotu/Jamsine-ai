'use strict';
const path=require('node:path');
const workshop=require('./workshop');
const {Watcher,apps,tail,advice}=require('./watch');
const routine=require('./routine');
const {check,quick,rows}=require('./rules');
const channel='jasmine:studio';
function trusted(event,win){
  return !!win&&!win.isDestroyed()&&event.sender===win.webContents&&event.senderFrame===win.webContents.mainFrame;
}
function createStudio({BrowserWindow,dialog,ipcMain,can,root,memory,voice,doctor,getKey,getModel,busyProject=()=>false,getPreviewService=()=>null,getUndoService=()=>null}){
  let panel=null,control=null,project=null,draft=null,undo=null,outbox=null,working=false,epoch=0;
  let delivery=false,learn=false,lastSession=null,began=0,observed=false,history=[];
  let activity='',suggestion='',lastIdea=null,buildCodes=[];
  const ready=()=>can() && panel && !panel.isDestroyed();
  const watcher=new Watcher(ready,code=>{
    history=[{code,at:Date.now()},...history].slice(0,6);
    if(ready())panel.flashFrame(true);
  });
  function counts(record=false){
    try{return memory.ready?routine.slots(memory.store,new Date(),record):{days:0,available:false};}
    catch{return {days:0,available:false};}
  }
  voice.personalization=()=>({delivery:can()&&delivery,routine:can()&&learn&&counts().days>=3});
  function tick(){
    if(!can()){if(panel||delivery||learn)hide();return;}
    if(!learn||!voice._session||!counts().available){lastSession=null;return;}
    if(lastSession!==voice._session){lastSession=voice._session;began=Date.now();observed=false;return;}
    if(!observed && Date.now()-began>=60000 && doctor.data.sessions>0){
      observed=counts(true).available;
      if(observed&&activity){
        try{routine.activity(memory.store,activity,new Date(),true);}catch{observed=false;}
      }
    }
  }
  function reset(){
    epoch++;control?.abort();control=null;
    watcher.stop();history=[];buildCodes=[];suggestion='';project=draft=undo=outbox=null;working=false;
  }
  function hide(){
    const prev=panel;panel=null;reset();
    delivery=learn=false;lastSession=null;activity='';
    if(prev&&!prev.isDestroyed())prev.destroy();
  }
  function open(){
    if(!can())return;
    if(ready()){panel.show();panel.focus();return;}
    const w=new BrowserWindow({title:'Jasmine Studio',width:990,height:840,minWidth:640,minHeight:520,
      show:false,backgroundColor:'#0a121a',autoHideMenuBar:true,webPreferences:{
        preload:path.join(__dirname,'preload.js'),sandbox:true,nodeIntegration:false,contextIsolation:true,
        partition:'studio-'+require('node:crypto').randomUUID(),devTools:false,spellcheck:false}});
    panel=w;control=new AbortController();
    w.removeMenu();
    w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    w.webContents.session.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false));
    w.webContents.on('will-navigate',e=>e.preventDefault());
    w.webContents.on('render-process-gone',()=>{if(panel===w)hide();});
    w.on('focus',()=>w.flashFrame(false));
    w.once('closed',()=>{if(panel===w){panel=null;reset();}});
    w.loadFile(path.join(__dirname,'index.html')).then(()=>{if(panel===w && can())w.show();})
      .catch(()=>{if(panel===w)hide();});
  }
  function state(){
    const c=counts();
    let activityDays=0;
    if(learn&&activity&&c.available){
      try{activityDays=routine.activity(memory.store,activity).days;}catch{}
    }
    if(activityDays<3)suggestion='';
    else if(!suggestion){
      const now=Date.now();
      suggestion=routine.suggestion(activity,activityDays,now,lastIdea);
      if(suggestion)lastIdea=now;
    }
    return {delivery,learn,activity,activityDays,suggestion,days:c.days,available:c.available,watch:watcher.state,app:watcher.app,apps,
      errors:history.map(x=>({...x,help:advice[x.code]})),
      signals:doctor.events.slice(-5).map(e=>e.code),undo:undo?.file,model:getModel()};
  }
  ipcMain.handle(channel,async(event,action,input={})=>{
    if(!ready()||!trusted(event,panel))return {error:'Unlock Jasmine Studio first.'};
    if(action==='state')return state();
    if(working)return {error:'Finish the pending request first.'};
    working=true;
    const seq=epoch,signal=control.signal;
    const guard=()=>check(seq===epoch&&!signal.aborted&&ready()&&trusted(event,panel),'Session changed.');
    const ask=async(message,detail,ok)=>{
      guard();
      const choice=await dialog.showMessageBox(panel,{message,detail,signal,buttons:['Cancel',ok],
        title:'Jasmine Studio',noLink:true,defaultId:0,cancelId:0});
      guard();check(choice.response===1,'Cancelled. No changes saved.');
    };
    try{
      if(['stage','prepare','send','retest','save','undo'].includes(action))
        check(!busyProject(),'An update or restore is in progress. Wait until it finishes.');
      switch(action){
        case 'preferences':{
          if(input.learn===true)check(counts().available,'Resume memory and automatic review first.');
          delivery=input.delivery===true;learn=input.learn===true;
          const next=learn&&Object.hasOwn(routine.ideas,input.activity)?input.activity:'';
          if(!learn||activity!==next){lastSession=null;suggestion='';}
          activity=next;
          return state();
        }
        case 'dismiss':suggestion='';return state();
        case 'forget':
          await ask('Clear local routine counts?','Removes the stored time slots. Other memories stay unchanged.','Clear');
          check(memory.ready);routine.clear(memory.store);learn=false;activity='';lastSession=null;return state();
        case 'watch':
          check(apps.includes(input.app));
          await ask('Watch '+input.app+' while Studio stays open?',
            'Reads visible accessibility labels in this foreground editor every 12 seconds. Only known error codes reach Jasmine. No screenshots or automatic cloud requests.','Start');
          history=[];watcher.start(input.app);return state();
        case 'stop':watcher.stop();history=[];return state();
        case 'buildLog':{
          const res=await dialog.showOpenDialog(panel,{title:'Inspect one local build log (last 64 KB)',properties:['openFile'],
            filters:[{name:'Build output',extensions:['log','txt']}]});
          guard();check(!res.canceled&&res.filePaths.length===1,'No log selected.');
          buildCodes=tail(res.filePaths[0],true);
          return {issues:buildCodes.map(code=>({code,help:advice[code]}))};
        }
        case 'logs':{
          const codes=tail(voice.logPath);
          return {issues:codes.map(code=>({code,help:advice[code]})),signals:state().signals};
        }
        case 'project':{
          const res=await dialog.showOpenDialog(panel,{title:'Choose the Jasmine development folder containing source',properties:['openDirectory']});
          guard();check(!res.canceled&&res.filePaths.length===1,'No folder selected.');
          project=workshop.index(res.filePaths[0]);
          draft=outbox=undo=null;
          return project;
        }
        case 'file':{
          check(project);draft=outbox=null;
          const source=workshop.read(project.root,input.file);
          let commands=[];
          if(input.file===quick){try{commands=rows(source).map(x=>'/'+x.name);}catch{}}
          return {source,commands};
        }
        case 'stage':case 'prepare':{
          check(project,'Choose a project first.');draft=outbox=null;
          const baseText=workshop.read(project.root,input.file);
          check(workshop.hash(baseText)===workshop.hash(input.seen),'File changed. Refresh the file first.');
          const snapshot=workshop.snapshot(project,input.file,root);
          const cleanupSnapshot=()=>{
            try{require('node:fs').unlinkSync(snapshot.backup);}catch{}
            try{require('node:fs').unlinkSync(snapshot.backup+'.json');}catch{}
          };
          try{
            if(action==='stage'){
              draft=workshop.stage(snapshot,input.edit);
              try{
                const ps=getPreviewService?.();
                if(ps){
                  const p=ps.createPreview({
                    kind:'studio_edit',source:'studio',title:`Studio edit: ${path.basename(input.file)}`,
                    destination:input.file,targets:[{target:input.file,operation:'modify',beforeText:snapshot.base,afterText:draft.after}],
                    impactHi:`${path.basename(input.file)} में विकास बदलाव (${draft.preview.impact})।`,
                    reversible:Boolean(draft.preview.canSave),hasVerifiedBackup:Boolean(draft.preview.canSave),
                  });
                  draft.previewRecordId=p.id;
                }
              }catch{}
              return draft.preview;
            }
            const issues=[...new Set([...history.map(e=>e.code),...(input.includeLogs?[...tail(voice.logPath),...buildCodes]:[]),
              ...doctor.events.slice(-4).map(e=>e.code)])];
            const prompt=workshop.promptFor(snapshot,input.request,issues);
            const id=require('node:crypto').randomUUID(),model=getModel();
            let previewRecordId='';
            try{
              const ps=getPreviewService?.();
              if(ps){
                previewRecordId=ps.createPreview({
                  kind:'send_online',source:'studio',title:`Studio AI prompt → ${model}`,
                  destination:`Gemini Cloud (${model})`,targets:[{target:input.file,operation:'send_online'}],
                  reversible:false,
                  irreversibleReasonHi:`चेतावनी: ${model} को ऑनलाइन भेजा गया अनुरोध वापस (Undo) नहीं हो सकता।`,
                }).id;
              }
            }catch{}
            outbox={id,prompt,model,snapshot,previewRecordId};
            return {id,prompt,model};
          }catch(err){
            cleanupSnapshot();
            throw err;
          }
        }
        case 'send':{
          check(outbox && outbox.id===input.id,'Prepare a new request first.');
          const send=outbox;outbox=null;
          await ask('Send the displayed request to Gemini?',send.model+' will receive the displayed file, request and diagnostic codes. API charges may apply. No auto-save.','Send once');
          check(!busyProject(),'The project is busy. Nothing sent.');
          workshop.assertFresh(send.snapshot);
          let change;
          const key = getKey();
          check(key, 'Set a Gemini key in Jasmine first.');
          require('../api-cost').reserve(send.model);
          try{change=await workshop.generate({key,model:send.model,prompt:send.prompt,signal});}
          catch{throw Error('No usable Gemini response. Check key, model and connection.');}
          try{
            const ps=getPreviewService?.();
            if(ps&&send.previewRecordId){ps.decide(send.previewRecordId,{approved:true,ackIrreversible:true});ps.markApplied(send.previewRecordId);}
            getUndoService?.()?.recordIrreversible?.({
              kind:'send_online',source:'studio',title:`Studio prompt sent to ${send.model}`,
              destination:`Gemini Cloud (${send.model})`,previewId:send.previewRecordId||'',
              reasonHi:'यह अनुरोध पहले ही Gemini को ऑनलाइन भेजा जा चुका है — इसे Undo नहीं किया जा सकता।',
            });
          }catch{}
          guard();
          check(!busyProject(),'The project is busy. No change prepared.');
          const reason=String(change.reason||'').slice(0,700);
          if(change.action==='explain')return {reason};
          draft=workshop.stage(send.snapshot,change);
          return {...draft.preview,reason};
        }
        case 'retest':{
          check(draft&&draft.id===input.id,'Review a draft first.');
          const old=draft;draft=null;
          draft=workshop.retest(old);
          return draft.preview;
        }
        case 'undo':case 'save':{
          const revert=action==='undo',item=revert?undo:draft;
          check(item && (revert||input.id===item.id) && item.preview.canSave,'Review a tested change first.');
          await ask(revert?'Restore the previous source?':'Save this exact source change?',
            path.join(item.root,item.file)+'\n\nSHA-256 '+workshop.hash(revert?item.base:item.after)+
            '\nOnly the development file will change. No install or publication.',revert?'Restore':'Save source');
          check(!busyProject(),'The project is busy. Nothing saved.');
          const hash=workshop.commit(item,item.id,true,revert);
          if(!revert){
            try{
              const us=getUndoService?.(),ps=getPreviewService?.();
              let undoId='';
              if(us){
                const rec=us.registerFileModify({
                  title:`Studio save: ${path.basename(item.file)}`,source:'studio',
                  filePath:path.join(item.root,item.file),existingBackupPath:item.backup,
                  beforeSha256:workshop.hash(item.base),afterSha256:hash,previewId:item.previewRecordId||'',
                });
                undoId=rec?.id||'';
              }
              if(ps&&item.previewRecordId){ps.decide(item.previewRecordId,{approved:true});ps.markApplied(item.previewRecordId,{undoId});}
            }catch{}
          }
          undo=revert?null:item;draft=outbox=null;
          return {file:item.file,hash,backup:item.backup};
        }
        case 'discard':draft=outbox=null;return {ok:true};
        default:throw Error('Unknown action.');
      }
    }catch(e){
      if(e.code==='API_BUDGET')return {error:e.message};
      return {error:e.code||e instanceof SyntaxError?'Unable to read or validate this file. Check the project and retry.':String(e.message||'Operation failed.').slice(0,250)};
    }finally{if(seq===epoch)working=false;}
  });
  return {open,hide,tick,close(){hide();ipcMain.removeHandler(channel);delete voice.personalization;}};
}
module.exports={createStudio,trusted};
