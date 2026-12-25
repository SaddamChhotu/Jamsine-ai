'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const channel = 'jasmine:documents:save';
function create({BrowserWindow, dialog, ipcMain, can, getPreviewService = () => null, getUndoService = () => null}) {
  let panel, saving = false;
  function hide() {
    if (panel && !panel.isDestroyed()) panel.destroy();
    panel = null;
  }
  ipcMain.handle(channel, async (event, ext, data) => {
    const win = panel;
    const valid = () => can() && win && panel === win && !win.isDestroyed() &&
      event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame;
    if (!valid() || saving || !['jpg','png','pdf'].includes(ext) ||
        !(data instanceof Uint8Array) || !data.length || data.length > 64000000) return 'error';
    saving = true;
    try {
      const {canceled,filePath} = await dialog.showSaveDialog(win, {
        title:'Save a new copy', defaultPath:'Jasmine-'+Date.now()+'.'+ext,
        filters:[{name:ext.toUpperCase(),extensions:[ext]}]
      });
      if (canceled || !filePath || !valid()) return 'cancel';
      const fileExt = path.extname(filePath).toLowerCase();
      const allowedExt = ext === 'jpg' ? (fileExt === '.jpg' || fileExt === '.jpeg') : fileExt === '.' + ext;
      if (!allowedExt) return 'extension';
      await fs.writeFile(filePath,data,{flag:'wx'});
      try {
        const afterSha = crypto.createHash('sha256').update(data).digest('hex');
        const ps = getPreviewService?.();
        const us = getUndoService?.();
        let previewId = '';
        if (ps) {
          const p = ps.createPreview({
            kind: 'document_export',
            source: 'documents',
            title: `Document copy saved: ${path.basename(filePath)}`,
            destination: path.dirname(filePath),
            targets: [{ target: filePath, operation: 'create', bytes: data.length }],
            impactHi: `नई ${ext.toUpperCase()} कॉपी बनाई गई (मूल फ़ाइल नहीं बदली)। यदि आप बाद में इसे एडिट न करें तो Universal Undo से हटा सकते हैं।`,
            reversible: true,
          });
          previewId = p.id;
          ps.decide(previewId, { approved: true });
        }
        let undoId = '';
        if (us) {
          const rec = us.registerFileCreate({
            title: `Document export: ${path.basename(filePath)}`,
            source: 'documents',
            filePath,
            afterSha256: afterSha,
            previewId,
          });
          undoId = rec?.id || '';
        }
        if (ps && previewId) ps.markApplied(previewId, { undoId });
      } catch {}
      return 'saved';
    } catch (e) { return e.code === 'EEXIST' ? 'exists' : 'error'; }
    finally { saving = false; }
  });
  async function open() {
    if (!can()) return;
    if (panel && !panel.isDestroyed()) { panel.show(); panel.focus(); return; }
    const win = panel = new BrowserWindow({width:1100,height:800,minWidth:850,minHeight:640,
      title:'Jasmine • Document Tools',autoHideMenuBar:true,backgroundColor:'#101921',
      webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,
        preload:path.join(__dirname,'preload.js')}});
    win.once('closed',()=>{if(panel===win)panel=null;});
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',e=>e.preventDefault());
    try { await win.loadFile(path.join(__dirname,'index.html')); }
    catch (err) { if(panel===win){hide();throw err;} }
  }
  async function command(cmd){
    if(!can() || !panel || panel.isDestroyed() || !panel.isFocused() || saving)return false;
    if(cmd.action==='pick'){
      const win=panel;
      saving=true;
      try{
        const choice=await dialog.showOpenDialog(win,{properties:['openFile'],
          filters:[{name:'Scan',extensions:['jpg','jpeg','png','webp','pdf']}]});
        if(choice.canceled||panel!==win||!can()||win.isDestroyed())return false;
        const file=choice.filePaths[0], stat=await fs.lstat(file);
        const ext=path.extname(file).toLowerCase();
        if(!stat.isFile()||stat.size>30*1024*1024||!/^\.(jpe?g|png|webp|pdf)$/.test(ext)){
          if(panel===win&&can()&&!win.isDestroyed())win.webContents.send('documents:voice',{action:'invalid'});
          return false;
        }
        const bytes=await fs.readFile(file);
        if(panel!==win||!can()||win.isDestroyed())return false;
        win.webContents.send('documents:voice',{action:'scan',ext,bytes});
        return true;
      }catch{
        if(panel===win&&can()&&!win.isDestroyed())win.webContents.send('documents:voice',{action:'invalid'});
        return false;
      }finally{saving=false;}
    }
    panel.webContents.send('documents:voice',cmd);
    return true;
  }
  return {open,hide,command,close(){hide();ipcMain.removeHandler(channel);}};
}
module.exports = {create};
