'use strict';
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function createPluginPanel({ BrowserWindow, ipcMain, dialog, registry, costManager, can }) {
  let win = null, closed = false;
  const handlers = ['plugins:list', 'plugins:change', 'plugins:run', 'plugins:plan', 'plugins:cost', 'plugins:photo'];
  const denied = { ok: false, error: 'Access unavailable.' };
  function trusted(event) {
    return !closed && can() && win && !win.isDestroyed() && event.sender === win.webContents &&
      event.senderFrame && event.senderFrame === win.webContents.mainFrame;
  }
  function hide() {
    if (registry?.photos) registry.photos.draft = null;
    const previous = win;
    win = null;
    if (previous && !previous.isDestroyed()) previous.destroy();
  }
  function refresh() {
    if (!can()) return hide();
    if (win && !win.isDestroyed()) win.webContents.send('plugins:refresh');
  }
  ipcMain.handle(handlers[0], event => trusted(event) ? registry.snapshot() : denied);
  ipcMain.handle(handlers[3], (event, request) =>
    trusted(event) && typeof request?.revision === 'string' ? registry.plan(request) : denied);
  ipcMain.handle(handlers[1], async (event, request) => {
    if (!trusted(event)) return denied;
    const confirm = async (label, detail) => {
      if (!trusted(event)) return false;
      const choice = await dialog.showMessageBox(win, {
        type: 'question', title: 'Jasmine · Tool Manager', message: label + '?', detail,
        buttons: ['Cancel', label], defaultId: 0, cancelId: 0, noLink: true,
      });
      return choice.response === 1 && trusted(event);
    };
    return registry.mutate(request, confirm, () => trusted(event));
  });
  ipcMain.handle(handlers[2], async (event, payload) => {
    if (!trusted(event) || typeof payload?.revision !== 'string') return denied;
    const result = await registry.runQueued(payload.id, payload.text, payload.revision);
    return trusted(event) ? result : denied;
  });

  ipcMain.handle(handlers[4], async (event, settings) => {
    if (!trusted(event) || !costManager) return denied;
    try {
      const current = costManager.snapshot();
      if (settings === undefined) return current;
      if (settings?.revision !== current.revision) return { ok: false, error: 'Refresh before editing this budget.' };
      const detail = require('../api-cost').summary(settings);
      const choice = await dialog.showMessageBox(win, {
        type: 'question', title: 'Jasmine · API costs', message: 'Apply these Gemini budget settings?',
        detail, buttons: ['Cancel', 'Apply settings'], defaultId: 0, cancelId: 0, noLink: true,
      });
      if (choice.response !== 1 || !trusted(event)) return { ok: false, error: 'Settings unchanged.' };
      return costManager.save(settings);
    } catch { return { ok: false, error: 'Budget unavailable or changed. Refresh and check settings.' }; }
  });

  let pending = false;
  ipcMain.handle(handlers[5], async (event, request) => {
    if (!trusted(event) || !registry?.photos || pending || typeof request?.revision !== 'string') return denied;
    const active = () => Boolean(trusted(event));
    pending = true;
    try {
      const result = await registry.photos.request(request, {
        active,
        confirm: async (label, detail) => {
          if (!active()) return false;
          const choice = await dialog.showMessageBox(win, { type: 'question', title: 'Jasmine · AI Tool Builder',
            message: label + '?', detail, buttons: ['Cancel', label], defaultId: 0, cancelId: 0, noLink: true });
          return choice.response === 1 && active();
        },
        pick: async folder => {
          if (!active()) return null;
          const picked = await dialog.showOpenDialog(win, folder ?
            { title: 'Choose a separate folder for new JPEGs', properties: ['openDirectory'] } :
            { title: 'Choose up to 20 photos', properties: ['openFile','multiSelections'],
              filters: [{ name: 'JPEG and PNG', extensions: ['jpg','jpeg','png'] }] });
          return !picked.canceled && active() ? picked.filePaths : null;
        },
      });
      return active() ? result : denied;
    } finally { pending = false; }
  });

  function open(intent) {
    if (closed || !can()) return false;
    if (pending && intent) return false;
    if (win && !win.isDestroyed()) {
      win.show(); win.focus();
      if (intent) win.webContents.send('plugins:photo-open', intent);
      else refresh();
      return true;
    }
    const panel = new BrowserWindow({
      title: 'Jasmine · Tool Manager & Personal Plugin Store',
      width: 960, height: 750, minWidth: 540, minHeight: 460, show: false, autoHideMenuBar: true,
      backgroundColor: '#0b111a',
      webPreferences: { preload: path.join(__dirname, 'panel-preload.js'), sandbox: true,
        nodeIntegration: false, contextIsolation: true, partition: 'plugins-' + randomUUID(),
        devTools: false, spellcheck: false },
    });
    win = panel;
    panel.removeMenu();
    panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    panel.webContents.session.setPermissionRequestHandler((_wc, _permission, cb) => cb(false));
    panel.webContents.on('will-navigate', e => e.preventDefault());
    panel.webContents.on('render-process-gone', () => { if (win === panel) hide(); });
    panel.once('closed', () => { if (win === panel) { win = null; if (registry?.photos) registry.photos.draft = null; } });
    panel.loadFile(path.join(__dirname, 'panel.html')).then(() => {
      if (win !== panel) return;
      if (!can()) return hide();
      panel.show();
      if (intent) panel.webContents.send('plugins:photo-open', intent);
    }).catch(() => { if (win === panel) hide(); });
    return true;
  }
  return { open, hide, refresh, close() {
    if (closed) return;
    closed = true;
    hide();
    for (const channel of handlers) ipcMain.removeHandler(channel);
  } };
}

module.exports = { createPluginPanel };
