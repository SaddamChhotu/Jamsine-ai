'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pluginStore', {
  photo: request => ipcRenderer.invoke('plugins:photo', request),
  onPhoto: fn => ipcRenderer.on('plugins:photo-open', (_event, intent) => fn(intent)),
  cost: settings => ipcRenderer.invoke('plugins:cost', settings),
  plan: request => ipcRenderer.invoke('plugins:plan', request),
  list: () => ipcRenderer.invoke('plugins:list'),
  change: request => ipcRenderer.invoke('plugins:change', request),
  run: request => ipcRenderer.invoke('plugins:run', request),
  onRefresh: fn => ipcRenderer.on('plugins:refresh', () => fn()),
});
