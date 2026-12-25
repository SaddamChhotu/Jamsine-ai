'use strict';

/**
 * Isolated Desktop Window Controller for #51 Preview Mode & #17 Universal Undo.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PREFS_FILENAME = 'preview-undo-panel-prefs.json';
const CHANNELS = Object.freeze({
  GET_STATE: 'previewUndo:get-state',
  DECIDE_PREVIEW: 'previewUndo:decide-preview',
  EXECUTE_UNDO: 'previewUndo:execute-undo',
  CLEAR_PREVIEWS: 'previewUndo:clear-previews',
  SET_UI_FLAG: 'previewUndo:set-ui-flag',
  STATE_PUSH: 'previewUndo:state',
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

function createPreviewUndoPanel({
  previewService,
  undoService,
  userDataDir = '',
  getVersion = () => 'unknown',
  BrowserWindow = null,
  ipcMain = null,
  dialog = null,
  can = () => true,
  onChanged = () => {},
  logger = console,
} = {}) {
  if (!previewService || !undoService) {
    throw new TypeError('createPreviewUndoPanel requires previewService and undoService');
  }

  let panel = null;
  let closed = false;
  let ipcRegistered = false;
  const prefsPath = userDataDir ? path.join(userDataDir, PREFS_FILENAME) : '';

  function readUiFlag() {
    if (!prefsPath) return true;
    try {
      if (!fs.existsSync(prefsPath)) return true;
      return JSON.parse(fs.readFileSync(prefsPath, 'utf8'))?.previewUndoUi !== false;
    } catch {
      return true;
    }
  }

  function writeUiFlag(enabled) {
    if (typeof enabled !== 'boolean') return { ok: false, error: 'Flag must be boolean.' };
    if (!prefsPath) return { ok: true, enabled };
    try {
      writeAtomic(prefsPath, JSON.stringify({ previewUndoUi: enabled, updatedAt: Date.now() }, null, 2));
      return { ok: true, enabled };
    } catch (err) {
      logger?.warn?.('[PreviewUndoPanel] Could not save UI flag:', err?.code || err?.message);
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
    const previews = previewService.getSnapshot({ limit: 40 });
    const undo = undoService.getSnapshot({ limit: 40 });
    return {
      ok: Boolean(previews.authorized && undo.authorized),
      authorized: Boolean(previews.authorized && undo.authorized),
      appVersion: String(getVersion?.() || 'unknown'),
      previewUndoUi: readUiFlag(),
      previews,
      undo,
    };
  }

  function openLegacyDialog() {
    if (!can() || !dialog?.showMessageBox) return;
    const previews = previewService.getSnapshot({ limit: 6 });
    const undo = undoService.getSnapshot({ limit: 6 });
    const lines = [
      `Pending Previews: ${previews.pendingCount} · Reversible Undo Ready: ${undo.undoableCount}`,
      '',
      'Recent Previews:',
      ...(previews.items.length > 0
        ? previews.items.map((p) => `• [${p.reversibility.toUpperCase()} · ${p.status}] ${p.title} → ${p.destination}`)
        : ['कोई हालिया प्रीव्यू नहीं है।']),
      '',
      'Recent Undo Records:',
      ...(undo.items.length > 0
        ? undo.items.map((u) => `• [${u.canUndo ? 'UNDO READY' : u.liveState.toUpperCase()}] ${u.title} (${u.displayTarget})`)
        : ['कोई हालिया Undo रिकॉर्ड नहीं है।']),
    ];
    dialog.showMessageBox({
      type: 'info',
      title: 'Jasmine Preview Mode & Universal Undo',
      message: `Jasmine ${getVersion?.() || ''} — Preview & Undo`,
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

  const unsubPreview = previewService.onChange(() => {
    try { onChanged('preview'); } catch {}
    pushState();
  });
  const unsubUndo = undoService.onChange(() => {
    try { onChanged('undo'); } catch {}
    pushState();
  });

  function registerIpc() {
    if (!ipcMain || ipcRegistered) return;
    ipcRegistered = true;

    ipcMain.handle(CHANNELS.GET_STATE, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, authorized: false, error: 'Unauthorized.' };
      return buildState();
    });

    ipcMain.handle(CHANNELS.DECIDE_PREVIEW, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = previewService.decide(String(payload?.id || ''), {
        approved: payload?.approved === true,
        ackIrreversible: payload?.ackIrreversible === true,
      });
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.EXECUTE_UNDO, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = undoService.undo(String(payload?.id || ''));
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.CLEAR_PREVIEWS, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = previewService.clearHistory();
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
    for (const ch of [
      CHANNELS.GET_STATE,
      CHANNELS.DECIDE_PREVIEW,
      CHANNELS.EXECUTE_UNDO,
      CHANNELS.CLEAR_PREVIEWS,
      CHANNELS.SET_UI_FLAG,
    ]) {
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
      width: 960,
      height: 760,
      minWidth: 680,
      minHeight: 520,
      show: false,
      title: 'Jasmine • Preview Mode & Universal Undo',
      autoHideMenuBar: true,
      backgroundColor: '#0b1219',
      webPreferences: {
        preload: path.join(__dirname, 'panel-preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        partition: `preview-undo-${crypto.randomUUID()}`,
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
    try { unsubPreview(); } catch {}
    try { unsubUndo(); } catch {}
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
  createPreviewUndoPanel,
  CHANNELS,
};
