'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jasminePreviewUndo', Object.freeze({
  getState: () => ipcRenderer.invoke('previewUndo:get-state'),
  decidePreview: (id, approved, ackIrreversible = false) =>
    ipcRenderer.invoke('previewUndo:decide-preview', { id, approved, ackIrreversible }),
  executeUndo: (id) => ipcRenderer.invoke('previewUndo:execute-undo', { id }),
  clearPreviews: () => ipcRenderer.invoke('previewUndo:clear-previews'),
  setUiFlag: (enabled) => ipcRenderer.invoke('previewUndo:set-ui-flag', { enabled }),
  onState: (handler) => {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, state) => handler(state);
    ipcRenderer.on('previewUndo:state', listener);
    return () => ipcRenderer.removeListener('previewUndo:state', listener);
  },
}));
