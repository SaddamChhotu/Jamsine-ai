'use strict';
const path=require('node:path');
const fs=require('node:fs');
const {Doctor}=require('./doctor');
const {PersonalBackup}=require('../backup/personal-backup');
const {verifyBackup}=require('../memory/db');

function allowed(action,state) {
  if (!state.signedIn || state.quitting) return false;
  if (action==='scheduled') return true;
  return ['dashboard','manual','update','recover','review','privacy','repairs','studio','documents'].includes(action) && !state.locked;
}
function attachSystem({app,BrowserWindow,dialog,shell,safeStorage,powerMonitor,root,bootstrap,markdown,
    memory,bridge,voice,win,signedIn,locked,quitting,ipcMain,getKey,getModel,updating=()=>false,
    getPreviewService=()=>null,getUndoService=()=>null}) {
  let panel=null, suspended=false, closed=false, osLocked=false,checking=false, nextDue=0, recovering=false;
  function can(action) {
    return allowed(action,{signedIn:signedIn(),locked:osLocked||locked(),quitting:closed||quitting()});
  }
  const backup=new PersonalBackup({userDataDir:root,bootstrap,markdown,memory,safeStorage,verifyDb:verifyBackup});
  const doctor=new Doctor({root,app,bridge,voice,memory,win:()=>can('dashboard')?win():null});
  let repairsPaused=false;
  const canRepair=()=>!repairsPaused && !suspended && can('repairs') && !recovering && !backup.busy;
  const recovery=new (require('../recovery/control').Recovery)({doctor,voice,bridge,enabled:canRepair});
  let update='No recent rollback';
  const report=path.join(path.dirname(process.resourcesPath||root),'Jasmine Update Backup','recovery.json');
  try {
    const entry=JSON.parse(fs.readFileSync(report,'utf8'));
    if (entry.reason==='twice' && /^\d+\.\d+\.\d+$/.test(entry.base))
      update='Restored '+entry.base+' after two startup crashes';
  } catch {}
  let pendingDialog=null;
  let studio, documents;
  if(ipcMain)try{
    studio=require('../studio/controller').createStudio({BrowserWindow,dialog,ipcMain,root,memory,voice,doctor,getKey,getModel,
      busyProject:()=>updating()||recovering||backup.busy,
      getPreviewService,getUndoService,
      can:()=>!suspended && can('studio')});
  }catch{doctor.note('monitor_failed');}
  const hide=()=>{
    studio?.hide();
    documents?.hide();
    pendingDialog?.abort();
    if(panel && !panel.isDestroyed()) panel.destroy();panel=null;
  };
  async function repairs(){
    if(pendingDialog || !can('repairs'))return;
    const control=new AbortController();
    pendingDialog=control;
    try {
      const choice=await dialog.showMessageBox({title:'Jasmine',signal:control.signal,
        message:repairsPaused?'Automatic recovery is paused':'Automatic recovery is on',
        detail:'Controls new attempts to reconnect the microphone and restart an idle, unresponsive voice engine or mobile bridge. Monitoring and backups continue.',
        buttons:['Close',repairsPaused?'Resume recovery':'Pause until app restart'],defaultId:0,cancelId:0,noLink:true});
      if(choice.response===1 && !control.signal.aborted && can('repairs'))repairsPaused=!repairsPaused;
    } finally {pendingDialog=null;}
  }
  async function memoryDialog(review) {
    const action=review?'review':'privacy';
    if(pendingDialog || !can(action)||!memory.ensure())return;
    const store=memory.store, policy=require('../memory/selective');
    const paused=store.isPaused();
    const control=new AbortController();
    pendingDialog=control;
    const valid=()=>!control.signal.aborted && can(action) && memory.ready && store===memory.store;
    try {
      const ask=opts=>dialog.showMessageBox({title:'Jasmine · Memory',signal:control.signal,
        defaultId:0,cancelId:0,noLink:true,...opts});
      if(!review) {
        const enabled=store.getMeta('digest_enabled','1')==='1';
        const choice=await ask({message:paused?'Memory is paused':'Selective memory',
          detail:'Controls memory learning and recall. Chat history, manually saved files and past backups are separate.',
          buttons:['Close',paused?'Resume memory':'Pause memory',enabled?'Disable automatic review':'Enable automatic review']});
        if(!valid())return;
        if(choice.response===1)memory.setPaused(!paused);
        if(choice.response===2)memory.setDigestEnabled(!enabled);
        return;
      }
      if(paused||memory.busy||store.getMeta('digest_enabled','1')!=='1') {
        await ask({message:'Review paused. Resume memory and automatic review, or finish voice first.',buttons:['Close']});
        return;
      }
      const counts=policy.daily(store,Date.now(),true);
      if(counts?.saved)memory._changed('memories');
      const turn=policy.next(store);
      if(!turn) {
        await ask({message:'No pending memories',detail:'New preferences saved in this batch: '+(counts?.saved||0),buttons:['Close']});
        return;
      }
      const choice=await ask({message:'Save this as a separate memory?',detail:turn.text,
        buttons:['Later','Save','Skip','Never remember this']});
      if(choice.response && valid() && policy.decide(store,turn,['','save','skip','never'][choice.response],Date.now()))
        memory._changed('memories');
    } finally {pendingDialog=null;}
  }
  function refresh() {
    if (!panel || panel.isDestroyed()) return;
    if (!can('dashboard')) return hide();
    panel.webContents.send('health:view',{...doctor.data,events:doctor.events,
      backup:backup.state.status,last:backup.state.at?new Date(backup.state.at).toLocaleString():'None yet',update});
  }
  function open() {
    if(!can('dashboard')) return;
    if(panel && !panel.isDestroyed()){panel.show();panel.focus();return;}
    const window=new BrowserWindow({width:816,height:760,minWidth:510,minHeight:440,show:false,
      autoHideMenuBar:true,backgroundColor:'#0b1219',webPreferences:{contextIsolation:true,nodeIntegration:false,
        sandbox:true,preload:path.join(__dirname,'panel-preload.js')}});
    panel=window;
    window.removeMenu();
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    window.webContents.on('will-navigate',e=>e.preventDefault());
    window.once('closed',()=>{if(panel===window)panel=null;});
    window.loadFile(path.join(__dirname,'panel.html')).then(()=>{
      if(panel!==window)return;
      if(!can('dashboard'))return hide();
      refresh();window.show();
    }).catch(()=>{if(panel===window)hide();doctor.note('monitor_failed');});
  }
  async function save(kind){
    if(!can(kind==='daily'?'scheduled':kind) || recovering || backup.busy) throw Error('Backup unavailable or busy');
    try {
      const id=await backup.run(kind);
      doctor.note('backup_verified');
      return id;
    } catch(e) {doctor.note('backup_failed');throw e;}
  }
  async function schedule(){
    if(checking||backup.busy||recovering||suspended||!can('scheduled')||Date.now()<nextDue) return;
    checking=true;
    nextDue=Date.now()+60000;
    try {
      if(await backup.due() && !memory.busy && doctor.data.sessions===0 && !bridge._pendingLiveMobileTurn)
        await save('daily');
    } catch {nextDue=Date.now()+900000;doctor.note('backup_failed');}
    finally {checking=false;}
  }
  async function manual(){
    if(!can('manual'))return;
    await save('manual');
    if(can('dashboard')) open();
  }
  async function recover(){
    if(!can('recover')||recovering||backup.busy)return;
    recovering=true;
    try {
      const [id]=await backup.list();
      if(!id)throw Error('No backup');
      if(!can('recover'))return;
      const result=await dialog.showMessageBox({type:'warning',title:'Jasmine backup',
        message:'Export a decrypted copy of the latest personal backup?',
        detail:new Date(Number(id.split('-')[0])).toLocaleString()+'\nThe copy will be readable in a new local folder. Live files will stay unchanged.',
        buttons:['Cancel','Export copy'],defaultId:0,cancelId:0});
      if(result.response!==1||!can('recover'))return;
      const dir=await backup.recover(id,()=>can('recover'));
      if(can('recover'))shell.showItemInFolder(dir);
    } finally {recovering=false;}
  }
  const lock=()=>{osLocked=true;hide();};
  const unlock=()=>{osLocked=false;};
  const suspend=()=>{suspended=true;hide();};
  const resume=()=>{suspended=false;nextDue=0;};
  const hooks={'lock-screen':lock,'unlock-screen':unlock,suspend,resume};
  for(const [name,fn] of Object.entries(hooks))powerMonitor.on(name,fn);
  const interval=setInterval(()=>{
    try {
      if(!suspended && can('scheduled'))doctor.tick();
      recovery.tick().catch(()=>doctor.note('monitor_failed'));
      refresh();
      schedule().catch(()=>doctor.note('backup_failed'));
      if(suspended || !can('documents'))documents?.hide();
      studio?.tick();
    } catch {doctor.note('monitor_failed');}
  },5000);
  interval.unref();
  const crash=()=>doctor.note('main_crash');
  process.on('uncaughtExceptionMonitor',crash);
  return {hide,doctor,backup,open,manual,recover,can,canRepair,repairs,review:()=>memoryDialog(true),privacy:()=>memoryDialog(false),
    documentCommand(cmd){return documents?.command(cmd) || false;},
    documents(){
      documents ??= require('../documents/controller').create({BrowserWindow,dialog,ipcMain,
        getPreviewService,getUndoService,
        can:()=>!suspended && can('documents')});
      return documents.open();
    },
    studio(){if(!studio)throw Error('Studio unavailable');studio.open();},
    async beforeUpdate(){
      if(!can('update'))throw Error('Unlock Jasmine first');
      await save('update');
      if(!can('update'))throw Error('Session changed');
    },
    close(){
      closed=true;hide();documents?.close();studio?.close();clearInterval(interval);recovery.close();doctor.stop();
      process.off('uncaughtExceptionMonitor',crash);
      for(const [name,fn] of Object.entries(hooks))powerMonitor.off(name,fn);
    }};
}
module.exports={attachSystem,allowed};
