'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jasmineSkydive', Object.freeze({
  getState: () => ipcRenderer.invoke('skydive:get-state'),
  showGuide: (appTitle, controlName, style) =>
    ipcRenderer.invoke('skydive:show-guide', { appTitle, controlName, style }),
  confirmClick: (appTitle, controlName) =>
    ipcRenderer.invoke('skydive:confirm-click', { appTitle, controlName }),
  dryRun: (command) =>
    ipcRenderer.invoke('skydive:dry-run', { command }),
  fastPath: (command) =>
    ipcRenderer.invoke('skydive:fast-path', { command }),
  startDrive: (task, maxSteps, safetyMode) =>
    ipcRenderer.invoke('skydive:start-drive', { task, maxSteps, safetyMode }),
  steerDrive: (text) =>
    ipcRenderer.invoke('skydive:steer-drive', { text }),
  pauseDrive: () => ipcRenderer.invoke('skydive:pause-drive'),
  resumeDrive: () => ipcRenderer.invoke('skydive:resume-drive'),
  approveDrive: () => ipcRenderer.invoke('skydive:approve-drive'),
  rejectDrive: (note) => ipcRenderer.invoke('skydive:reject-drive', { note }),
  saveDriveConfig: (cfg) => ipcRenderer.invoke('skydive:save-drive-config', cfg),
  openFloatingBar: () => ipcRenderer.invoke('skydive:open-floating-bar'),
  stopAll: () => ipcRenderer.invoke('skydive:stop-all'),
  setUiFlag: (enabled) => ipcRenderer.invoke('skydive:set-ui-flag', { enabled }),
  onState: (handler) => {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, state) => handler(state);
    ipcRenderer.on('skydive:state', listener);
    return () => ipcRenderer.removeListener('skydive:state', listener);
  },
}));
