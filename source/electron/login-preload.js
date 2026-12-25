'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jasmineLogin', {
  getStatus: () => ipcRenderer.invoke('desktop-google-auth:status'),
  getBridgeQr: () => ipcRenderer.invoke('desktop-google-auth:bridge-qr'),
  saveOAuthConfig: (cfg) => ipcRenderer.invoke('desktop-google-auth:save-oauth', cfg),
  startBrowserSignIn: (cfg) => ipcRenderer.invoke('desktop-google-auth:browser-signin', cfg),
  approveMobile: (id) => ipcRenderer.invoke('desktop-google-auth:approve-mobile', id),
  rejectMobile: () => ipcRenderer.invoke('desktop-google-auth:reject-mobile'),
  quitApp: () => ipcRenderer.invoke('desktop-google-auth:quit'),
  onStatusChanged: (cb) => {
    const handler = (_e, data) => { try { cb(data); } catch {} };
    ipcRenderer.on('desktop-google-auth:changed', handler);
    return () => ipcRenderer.removeListener('desktop-google-auth:changed', handler);
  },
});
