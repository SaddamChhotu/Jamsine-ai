'use strict';

/**
 * Isolated Desktop Window Controller for #19 Update Manager.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PREFS_FILENAME = 'update-manager-panel-prefs.json';
const CHANNELS = Object.freeze({
  GET_STATE: 'updateMgr:get-state',
  REREAD_VERSIONS: 'updateMgr:reread-versions',
  SET_UI_FLAG: 'updateMgr:set-ui-flag',
  STATE_PUSH: 'updateMgr:state',
});

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  try {
    fs.renameSync(tmp, filePath);
  } catch (err) {
    if (['EPERM', 'EBUSY', 'EACCES'].includes(err?.code)) {
      fs.copyFileSync(tmp, filePath);
      try { fs.unlinkSync(tmp); } catch {}
      return;
    }
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

function createUpdateManagerPanel({
  updateManager,
  userDataDir = '',
  getVersion = () => 'unknown',
  BrowserWindow = null,
  ipcMain = null,
  dialog = null,
  can = () => true,
  onChanged = () => {},
  logger = console,
} = {}) {
  if (!updateManager) throw new TypeError('createUpdateManagerPanel requires updateManager');

  let panel = null;
  let closed = false;
  let ipcRegistered = false;
  const prefsPath = userDataDir ? path.join(userDataDir, PREFS_FILENAME) : '';

  function readUiFlag() {
    if (!prefsPath) return true;
    try {
      if (!fs.existsSync(prefsPath)) return true;
      return JSON.parse(fs.readFileSync(prefsPath, 'utf8'))?.updateManagerUi !== false;
    } catch {
      return true;
    }
  }

  function writeUiFlag(enabled) {
    if (typeof enabled !== 'boolean') return { ok: false, error: 'Flag must be boolean.' };
    if (!prefsPath) return { ok: true, enabled };
    try {
      writeAtomic(prefsPath, JSON.stringify({ updateManagerUi: enabled, updatedAt: Date.now() }, null, 2));
      return { ok: true, enabled };
    } catch (err) {
      logger?.warn?.('[UpdateManagerPanel] Could not save UI flag:', err?.code || err?.message);
      return { ok: false, error: 'Could not save panel preference.' };
    }
  }

  function isTrusted(event) {
    if (!panel || panel.isDestroyed()) return false;
    if (!event || event.sender !== panel.webContents) return false;
    if (event.senderFrame && panel.webContents.mainFrame && event.senderFrame !== panel.webContents.mainFrame) {
      return false;
    }
    return true;
  }

  function buildState() {
    const snap = updateManager.getSnapshot();
    return {
      ok: Boolean(snap.authorized),
      authorized: Boolean(snap.authorized),
      appVersion: String(getVersion?.() || 'unknown'),
      updateManagerUi: readUiFlag(),
      update: snap,
    };
  }

  function openLegacyDialog() {
    if (!can() || !dialog?.showMessageBox) return;
    const snap = updateManager.getSnapshot();
    const p = snap.copies?.projectCopy;
    const i = snap.copies?.installedCopy;
    const lines = [
      `Project Test Copy: ${p?.exists ? `v${p.version} (${p.shortHash})` : 'Not found'}`,
      `Installed Desktop Copy: ${i?.exists ? `v${i.version} (${i.shortHash})` : 'Not found'}`,
      `Sync Status: ${snap.copies?.inSync ? 'MATCH=True (In Sync)' : 'MATCH=False (Separated)'}`,
      `Rollback Backups: ${snap.rollback?.count || 0} (${snap.rollback?.latest?.id || 'None'})`,
    ];
    dialog.showMessageBox({
      type: 'info',
      title: 'Jasmine Update Manager',
      message: `Jasmine ${getVersion?.() || ''} — Update Manager`,
      detail: lines.join('\n'),
      buttons: ['Close'],
    }).catch(() => {});
  }

  function hide() {
    if (panel && !panel.isDestroyed()) {
      try { panel.destroy(); } catch {}
    }
    panel = null;
  }

  function pushState() {
    if (closed || !panel || panel.isDestroyed()) return;
    if (!can()) {
      hide();
      return;
    }
    try {
      panel.webContents.send(CHANNELS.STATE_PUSH, buildState());
    } catch {}
  }

  const unsub = updateManager.onChange(() => {
    try { onChanged('update_manager'); } catch {}
    pushState();
  });

  function registerIpc() {
    if (!ipcMain || ipcRegistered) return;
    ipcRegistered = true;

    ipcMain.handle(CHANNELS.GET_STATE, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, authorized: false, error: 'Unauthorized.' };
      return buildState();
    });

    ipcMain.handle(CHANNELS.REREAD_VERSIONS, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const projectRead = updateManager.reReadRealVersion('project_test');
      const installedRead = updateManager.reReadRealVersion('installed_desktop');
      return { ok: true, projectRead, installedRead, state: buildState() };
    });

    ipcMain.handle(CHANNELS.SET_UI_FLAG, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const enabled = payload?.enabled;
      if (typeof enabled !== 'boolean') return { ok: false, error: 'Flag must be boolean.' };
      const saved = writeUiFlag(enabled);
      if (!saved.ok) return saved;
      try { onChanged('ui_flag'); } catch {}
      if (!enabled) {
        hide();
        openLegacyDialog();
      }
      return { ok: true, enabled };
    });
  }

  function unregisterIpc() {
    if (!ipcMain || !ipcRegistered) return;
    ipcRegistered = false;
    for (const ch of [CHANNELS.GET_STATE, CHANNELS.REREAD_VERSIONS, CHANNELS.SET_UI_FLAG]) {
      try { ipcMain.removeHandler(ch); } catch {}
    }
  }

  function open() {
    if (closed || !can()) return false;
    if (!readUiFlag() || !BrowserWindow) {
      openLegacyDialog();
      return true;
    }
    registerIpc();
    if (panel && !panel.isDestroyed()) {
      panel.show();
      panel.focus();
      pushState();
      return true;
    }
    const win = new BrowserWindow({
      width: 920,
      height: 740,
      minWidth: 660,
      minHeight: 500,
      show: false,
      title: 'Jasmine • Update Manager',
      autoHideMenuBar: true,
      backgroundColor: '#0b1219',
      webPreferences: {
        preload: path.join(__dirname, 'panel-preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        partition: `update-mgr-${crypto.randomUUID()}`,
        devTools: false,
        spellcheck: false,
      },
    });
    panel = win;
    try { win.removeMenu(); } catch {}
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    try { win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false)); } catch {}
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.on('render-process-gone', () => { if (panel === win) hide(); });
    win.once('closed', () => { if (panel === win) panel = null; });
    win.loadFile(path.join(__dirname, 'panel.html'))
      .then(() => {
        if (panel !== win) return;
        if (!can()) { hide(); return; }
        pushState();
        win.show();
      })
      .catch(() => {
        if (panel === win) hide();
        openLegacyDialog();
      });
    return true;
  }

  function close() {
    closed = true;
    hide();
    unregisterIpc();
    try { unsub(); } catch {}
  }

  return {
    open,
    hide,
    close,
    refresh: pushState,
    openLegacyDialog,
    isUiEnabled: readUiFlag,
    setUiEnabled: writeUiFlag,
    getState: buildState,
    CHANNELS,
  };
}

module.exports = {
  createUpdateManagerPanel,
  CHANNELS,
};
