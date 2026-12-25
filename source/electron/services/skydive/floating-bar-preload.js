'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jasmineSkydiveBar', Object.freeze({
  getState: () => ipcRenderer.invoke('skydive:bar-get-state'),
  startDrive: (task, maxSteps, safetyMode) =>
    ipcRenderer.invoke('skydive:bar-start-drive', { task, maxSteps, safetyMode }),
  steer: (text) => ipcRenderer.invoke('skydive:bar-steer', { text }),
  pause: () => ipcRenderer.invoke('skydive:bar-pause'),
  resume: () => ipcRenderer.invoke('skydive:bar-resume'),
  approve: () => ipcRenderer.invoke('skydive:bar-approve'),
  reject: (note) => ipcRenderer.invoke('skydive:bar-reject', { note }),
  fastPath: (command) => ipcRenderer.invoke('skydive:bar-fast-path', { command }),
  dryRun: (command) => ipcRenderer.invoke('skydive:bar-dry-run', { command }),
  stopAll: () => ipcRenderer.invoke('skydive:bar-stop-all'),
  openFull: () => ipcRenderer.invoke('skydive:bar-open-full'),
  hide: () => ipcRenderer.invoke('skydive:bar-hide'),
  onState: (handler) => {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, state) => handler(state);
    ipcRenderer.on('skydive:bar-state', listener);
    return () => ipcRenderer.removeListener('skydive:bar-state', listener);
  },
}));
