'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jasmineSandbox', Object.freeze({
  getState: () => ipcRenderer.invoke('sandbox:get-state'),
  runDemo: (mode) => ipcRenderer.invoke('sandbox:run-demo', { mode }),
  clearReports: () => ipcRenderer.invoke('sandbox:clear-reports'),
  setUiFlag: (enabled) => ipcRenderer.invoke('sandbox:set-ui-flag', { enabled }),
  onState: (handler) => {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, state) => handler(state);
    ipcRenderer.on('sandbox:state', listener);
    return () => ipcRenderer.removeListener('sandbox:state', listener);
  },
}));
