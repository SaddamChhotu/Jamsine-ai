'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jasmineUpdateMgr', Object.freeze({
  getState: () => ipcRenderer.invoke('updateMgr:get-state'),
  reReadVersions: () => ipcRenderer.invoke('updateMgr:reread-versions'),
  setUiFlag: (enabled) => ipcRenderer.invoke('updateMgr:set-ui-flag', { enabled }),
  onState: (handler) => {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, state) => handler(state);
    ipcRenderer.on('updateMgr:state', listener);
    return () => ipcRenderer.removeListener('updateMgr:state', listener);
  },
}));
