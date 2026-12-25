'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jasmineActions', Object.freeze({
  getState: () => ipcRenderer.invoke('actions:get-state'),
  triggerEmergencyStop: () => ipcRenderer.invoke('actions:emergency-stop'),
  clearHistory: () => ipcRenderer.invoke('actions:clear-history'),
  setUiFlag: (enabled) => ipcRenderer.invoke('actions:set-ui-flag', {
    enabled: typeof enabled === 'boolean' ? enabled : null,
  }),
  onState: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('actions:state', handler);
    return () => ipcRenderer.removeListener('actions:state', handler);
  },
}));
