'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('documentsTool',{
  onVoice:fn=>{ipcRenderer.on('documents:voice',(_,cmd)=>fn(cmd));},
  save:(ext,data)=>ipcRenderer.invoke('jasmine:documents:save',ext,data)
});
