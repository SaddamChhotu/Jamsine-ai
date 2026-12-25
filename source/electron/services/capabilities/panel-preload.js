'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED_INVOKE = Object.freeze({
  getSnapshot: 'capabilities:get-snapshot',
  refresh: 'capabilities:refresh',
  toggleSkill: 'capabilities:toggle-skill',
  setUiFlag: 'capabilities:set-ui-flag',
  openLegacy: 'capabilities:open-legacy',
  openSkillsEditor: 'capabilities:open-skills-editor',
});

contextBridge.exposeInMainWorld('jasmineFeatureManager', Object.freeze({
  getSnapshot: () => ipcRenderer.invoke(ALLOWED_INVOKE.getSnapshot),
  refresh: () => ipcRenderer.invoke(ALLOWED_INVOKE.refresh),
  toggleSkill: (id, enabled, expectedGeneration) => ipcRenderer.invoke(ALLOWED_INVOKE.toggleSkill, {
    id: typeof id === 'string' ? id : '',
    enabled: typeof enabled === 'boolean' ? enabled : null,
    expectedGeneration: Number.isFinite(Number(expectedGeneration)) ? Number(expectedGeneration) : undefined,
  }),
  setUiFlag: (enabled) => ipcRenderer.invoke(ALLOWED_INVOKE.setUiFlag, {
    enabled: typeof enabled === 'boolean' ? enabled : null,
  }),
  openLegacyHelp: () => ipcRenderer.invoke(ALLOWED_INVOKE.openLegacy),
  openSkillsEditor: () => ipcRenderer.invoke(ALLOWED_INVOKE.openSkillsEditor),
  onSnapshot: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('capabilities:snapshot', handler);
    return () => ipcRenderer.removeListener('capabilities:snapshot', handler);
  },
}));
