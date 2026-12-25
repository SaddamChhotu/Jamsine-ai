'use strict';

/**
 * Isolated Desktop Window Controller for #20 Emergency Stop & #16 Action History.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PREFS_FILENAME = 'action-history-panel-prefs.json';
const CHANNELS = Object.freeze({
  GET_STATE: 'actions:get-state',
  EMERGENCY_STOP: 'actions:emergency-stop',
  CLEAR_HISTORY: 'actions:clear-history',
  SET_UI_FLAG: 'actions:set-ui-flag',
  STATE_PUSH: 'actions:state',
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

function createActionHistoryPanel({
  actionHistory,
  emergencyStop,
  userDataDir = '',
  getVersion = () => 'unknown',
  BrowserWindow = null,
  ipcMain = null,
  dialog = null,
  can = () => true,
  onChanged = () => {},
  logger = console,
} = {}) {
  if (!actionHistory || !emergencyStop) {
    throw new TypeError('createActionHistoryPanel requires actionHistory and emergencyStop');
  }

  let panel = null;
  let closed = false;
  let ipcRegistered = false;
  const prefsPath = userDataDir ? path.join(userDataDir, PREFS_FILENAME) : '';

  function readUiFlag() {
    if (!prefsPath) return true;
    try {
      if (!fs.existsSync(prefsPath)) return true;
      return JSON.parse(fs.readFileSync(prefsPath, 'utf8'))?.actionsUi !== false;
    } catch {
      return true;
    }
  }

  function writeUiFlag(enabled) {
    if (typeof enabled !== 'boolean') return { ok: false, error: 'Flag must be boolean.' };
    if (!prefsPath) return { ok: true, enabled };
    try {
      writeAtomic(prefsPath, JSON.stringify({ actionsUi: enabled, updatedAt: Date.now() }, null, 2));
      return { ok: true, enabled };
    } catch (err) {
      logger?.warn?.('[ActionsPanel] Could not save UI flag:', err?.code || err?.message);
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
    const history = actionHistory.getSnapshot({ limit: 80 });
    const stopStatus = emergencyStop.getStatus();
    return {
      ok: Boolean(history.authorized),
      authorized: Boolean(history.authorized),
      appVersion: String(getVersion?.() || 'unknown'),
      actionsUi: readUiFlag(),
      history,
      stop: stopStatus,
    };
  }

  function openLegacyDialog() {
    if (!can() || !dialog?.showMessageBox) return;
    const hist = actionHistory.getSnapshot({ limit: 8 });
    const stop = emergencyStop.getStatus();
    const lines = [
      `Active/Queued Jobs: ${hist.activeCount} active · ${stop.queuedJobs} queued`,
      `Last Emergency Stop: ${stop.lastStopAt ? new Date(stop.lastStopAt).toLocaleTimeString() : 'None yet'}`,
      '',
      ...(hist.entries.length > 0
        ? hist.entries.map((e) => `• [${e.status}${e.alreadySent ? ' · ALREADY SENT' : ''}] ${e.title} — ${e.summaryHi}`)
        : ['कोई हालिया एक्शन रिकॉर्ड नहीं है।']),
    ];
    dialog.showMessageBox({
      type: 'info',
      title: 'Jasmine Action History & Emergency Stop',
      message: `Jasmine ${getVersion?.() || ''} — Action History`,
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

  const unsubHist = actionHistory.onChange(() => {
    try { onChanged('history'); } catch {}
    pushState();
  });
  const unsubStop = emergencyStop.onChange(() => {
    try { onChanged('stop'); } catch {}
    pushState();
  });

  function registerIpc() {
    if (!ipcMain || ipcRegistered) return;
    ipcRegistered = true;

    ipcMain.handle(CHANNELS.GET_STATE, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, authorized: false, error: 'Unauthorized.' };
      return buildState();
    });

    ipcMain.handle(CHANNELS.EMERGENCY_STOP, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = await emergencyStop.trigger({ reason: 'owner_panel_stop', source: 'desktop' });
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.CLEAR_HISTORY, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = actionHistory.clear({ source: 'desktop' });
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.SET_UI_FLAG, async (event, payload) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = writeUiFlag(payload?.enabled);
      if (res.ok && res.enabled === false) {
        hide();
        openLegacyDialog();
      }
      return res;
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
      return false;
    }
    if (panel && !panel.isDestroyed()) {
      panel.show();
      panel.focus();
      pushState();
      return true;
    }
    try {
      registerIpc();
      const win = new BrowserWindow({
        width: 860,
        height: 700,
        minWidth: 540,
        minHeight: 460,
        show: false,
        title: 'Jasmine Action History & Emergency Stop',
        autoHideMenuBar: true,
        backgroundColor: '#071018',
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          preload: path.join(__dirname, 'panel-preload.js'),
        },
      });
      panel = win;
      win.removeMenu();
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', (e) => e.preventDefault());
      win.once('closed', () => {
        if (panel === win) panel = null;
      });
      win.loadFile(path.join(__dirname, 'panel.html')).then(() => {
        if (panel !== win) return;
        if (!can()) {
          hide();
          return;
        }
        win.show();
        pushState();
      }).catch(() => {
        if (panel === win) hide();
        openLegacyDialog();
      });
      return true;
    } catch (err) {
      logger?.warn?.('[ActionsPanel] Open failed; using summary dialog:', err?.message || err);
      hide();
      openLegacyDialog();
      return false;
    }
  }

  function close() {
    closed = true;
    hide();
    unregisterIpc();
    try { unsubHist(); } catch {}
    try { unsubStop(); } catch {}
  }

  return {
    CHANNELS,
    open,
    hide,
    close,
    pushState,
    openLegacyDialog,
    isUiEnabled: readUiFlag,
    setUiEnabled: writeUiFlag,
    isOpen: () => Boolean(panel && !panel.isDestroyed()),
    isIpcRegistered: () => ipcRegistered,
  };
}

module.exports = {
  createActionHistoryPanel,
  CHANNELS,
  PREFS_FILENAME,
};
