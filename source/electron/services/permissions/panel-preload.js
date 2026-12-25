'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jasminePermissions', Object.freeze({
  getState: () => ipcRenderer.invoke('permissions:get-state'),
  setPolicy: (scope, value) => ipcRenderer.invoke('permissions:set-policy', {
    scope: typeof scope === 'string' ? scope : '',
    value: typeof value === 'string' ? value : '',
  }),
  revokeOne: (id) => ipcRenderer.invoke('permissions:revoke-one', {
    id: typeof id === 'string' ? id : '',
  }),
  revokeAll: () => ipcRenderer.invoke('permissions:revoke-all'),
  updateShield: (patch) => ipcRenderer.invoke('permissions:update-shield', patch && typeof patch === 'object' ? patch : {}),
  previewText: (text) => ipcRenderer.invoke('permissions:preview-text', {
    text: typeof text === 'string' ? text : '',
  }),
  setUiFlag: (enabled) => ipcRenderer.invoke('permissions:set-ui-flag', {
    enabled: typeof enabled === 'boolean' ? enabled : null,
  }),
  onState: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('permissions:state', handler);
    return () => ipcRenderer.removeListener('permissions:state', handler);
  },
}));
