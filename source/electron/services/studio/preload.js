'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('studio',{request:(name,input)=>ipcRenderer.invoke('jasmine:studio',name,input)});
