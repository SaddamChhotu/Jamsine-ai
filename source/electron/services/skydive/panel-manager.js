'use strict';

/**
 * Isolated Desktop Window Controller for Skydive Companion (Guide & Confirmed Control).
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PREFS_FILENAME = 'skydive-panel-prefs.json';
const CHANNELS = Object.freeze({
  GET_STATE: 'skydive:get-state',
  SHOW_GUIDE: 'skydive:show-guide',
  CONFIRM_CLICK: 'skydive:confirm-click',
  DRY_RUN: 'skydive:dry-run',
  FAST_PATH: 'skydive:fast-path',
  START_DRIVE: 'skydive:start-drive',
  STEER_DRIVE: 'skydive:steer-drive',
  PAUSE_DRIVE: 'skydive:pause-drive',
  RESUME_DRIVE: 'skydive:resume-drive',
  APPROVE_DRIVE: 'skydive:approve-drive',
  REJECT_DRIVE: 'skydive:reject-drive',
  SAVE_DRIVE_CONFIG: 'skydive:save-drive-config',
  OPEN_FLOATING_BAR: 'skydive:open-floating-bar',
  STOP_ALL: 'skydive:stop-all',
  SET_UI_FLAG: 'skydive:set-ui-flag',
  STATE_PUSH: 'skydive:state',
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

function createSkydivePanel({
  skydiveController,
  openFloatingBar = () => false,
  userDataDir = '',
  getVersion = () => 'unknown',
  BrowserWindow = null,
  ipcMain = null,
  dialog = null,
  can = () => true,
  onChanged = () => {},
  logger = console,
} = {}) {
  if (!skydiveController) throw new TypeError('createSkydivePanel requires skydiveController');

  let panel = null;
  let closed = false;
  let ipcRegistered = false;
  const prefsPath = userDataDir ? path.join(userDataDir, PREFS_FILENAME) : '';

  function readUiFlag() {
    if (!prefsPath) return true;
    try {
      if (!fs.existsSync(prefsPath)) return true;
      return JSON.parse(fs.readFileSync(prefsPath, 'utf8'))?.skydiveUi !== false;
    } catch {
      return true;
    }
  }

  function writeUiFlag(enabled) {
    if (typeof enabled !== 'boolean') return { ok: false, error: 'Flag must be boolean.' };
    if (!prefsPath) return { ok: true, enabled };
    try {
      writeAtomic(prefsPath, JSON.stringify({ skydiveUi: enabled, updatedAt: Date.now() }, null, 2));
      return { ok: true, enabled };
    } catch (err) {
      logger?.warn?.('[SkydivePanel] Could not save UI flag:', err?.code || err?.message);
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
    const skydive = skydiveController.getSnapshot();
    return {
      ok: Boolean(skydive.authorized),
      authorized: Boolean(skydive.authorized),
      appVersion: String(getVersion?.() || 'unknown'),
      skydiveUi: readUiFlag(),
      skydive,
    };
  }

  function openLegacyDialog() {
    if (!can() || !dialog?.showMessageBox) return;
    const snap = skydiveController.getSnapshot();
    const lines = [
      `Status: ${snap.phase}`,
      `Supported Apps: ${(snap.apps || []).map((a) => a.id).join(', ')}`,
      '',
      ...(snap.checklist || []).map((c) => `• [${c.status === 'ready' ? 'READY' : 'DEVICE TEST'}] ${c.nameHi}`),
    ];
    dialog.showMessageBox({
      type: 'info',
      title: 'Jasmine Skydive Companion',
      message: `Jasmine ${getVersion?.() || ''} — Skydive Companion`,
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

  const unsub = skydiveController.onChange(() => {
    try { onChanged('skydive'); } catch {}
    pushState();
  });

  function registerIpc() {
    if (!ipcMain || ipcRegistered) return;
    ipcRegistered = true;

    ipcMain.handle(CHANNELS.GET_STATE, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, authorized: false, error: 'Unauthorized.' };
      return buildState();
    });

    ipcMain.handle(CHANNELS.SHOW_GUIDE, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = await skydiveController.showGuide({
        appTitle: payload?.appTitle,
        controlName: payload?.controlName,
        style: payload?.style,
        hostWindow: panel,
      });
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.CONFIRM_CLICK, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = await skydiveController.confirmAndClick({
        appTitle: payload?.appTitle,
        controlName: payload?.controlName,
        parentWindow: panel,
      });
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.DRY_RUN, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.runDryRun({ command: payload?.command });
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.FAST_PATH, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = await skydiveController.runFastPath({ command: payload?.command });
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.START_DRIVE, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = await skydiveController.startDrive({
        task: payload?.task,
        maxSteps: payload?.maxSteps,
        safetyMode: payload?.safetyMode,
      });
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.STEER_DRIVE, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.steerDrive(payload?.text);
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.PAUSE_DRIVE, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.pauseDrive();
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.RESUME_DRIVE, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.resumeDrive();
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.APPROVE_DRIVE, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.approveDrive();
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.REJECT_DRIVE, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.rejectDrive(payload?.note);
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.SAVE_DRIVE_CONFIG, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.saveDriveConfig(payload || {});
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.OPEN_FLOATING_BAR, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const ok = Boolean(openFloatingBar?.());
      return { ok, state: buildState() };
    });

    ipcMain.handle(CHANNELS.STOP_ALL, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = await skydiveController.stopAll();
      return { ...res, state: buildState() };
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
    for (const ch of Object.values(CHANNELS)) {
      if (ch === CHANNELS.STATE_PUSH) continue;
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
      width: 900,
      height: 740,
      minWidth: 640,
      minHeight: 500,
      show: false,
      title: 'Jasmine • Skydive Companion',
      autoHideMenuBar: true,
      backgroundColor: '#0b1219',
      webPreferences: {
        preload: path.join(__dirname, 'panel-preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        partition: `skydive-panel-${crypto.randomUUID()}`,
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
  createSkydivePanel,
  CHANNELS,
};
