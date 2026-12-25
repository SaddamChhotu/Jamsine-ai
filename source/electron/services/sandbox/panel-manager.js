'use strict';

/**
 * Isolated Desktop Window Controller for #18 Sandbox / Test Mode & #10 Automatic Testing.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PREFS_FILENAME = 'sandbox-panel-prefs.json';
const CHANNELS = Object.freeze({
  GET_STATE: 'sandbox:get-state',
  RUN_DEMO: 'sandbox:run-demo',
  CLEAR_REPORTS: 'sandbox:clear-reports',
  SET_UI_FLAG: 'sandbox:set-ui-flag',
  STATE_PUSH: 'sandbox:state',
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

function createSandboxPanel({
  autoTester,
  userDataDir = '',
  getVersion = () => 'unknown',
  BrowserWindow = null,
  ipcMain = null,
  dialog = null,
  can = () => true,
  onChanged = () => {},
  logger = console,
} = {}) {
  if (!autoTester) throw new TypeError('createSandboxPanel requires autoTester');

  let panel = null;
  let closed = false;
  let ipcRegistered = false;
  const prefsPath = userDataDir ? path.join(userDataDir, PREFS_FILENAME) : '';

  function readUiFlag() {
    if (!prefsPath) return true;
    try {
      if (!fs.existsSync(prefsPath)) return true;
      return JSON.parse(fs.readFileSync(prefsPath, 'utf8'))?.sandboxUi !== false;
    } catch {
      return true;
    }
  }

  function writeUiFlag(enabled) {
    if (typeof enabled !== 'boolean') return { ok: false, error: 'Flag must be boolean.' };
    if (!prefsPath) return { ok: true, enabled };
    try {
      writeAtomic(prefsPath, JSON.stringify({ sandboxUi: enabled, updatedAt: Date.now() }, null, 2));
      return { ok: true, enabled };
    } catch (err) {
      logger?.warn?.('[SandboxPanel] Could not save UI flag:', err?.code || err?.message);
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
    const snap = autoTester.getSnapshot({ limit: 25 });
    return {
      ok: Boolean(snap.authorized),
      authorized: Boolean(snap.authorized),
      appVersion: String(getVersion?.() || 'unknown'),
      sandboxUi: readUiFlag(),
      sandbox: snap,
    };
  }

  function openLegacyDialog() {
    if (!can() || !dialog?.showMessageBox) return;
    const snap = autoTester.getSnapshot({ limit: 6 });
    const lines = [
      `Sandbox Status: ${snap.availability?.available ? 'Ready (Isolated · Zero Keys · No Network)' : 'Unavailable (Install Blocked)'}`,
      `Passed Suites: ${snap.passedSuites} · Blocked Suites: ${snap.blockedSuites}`,
      '',
      ...(snap.reports.length > 0
        ? snap.reports.map((r) => `• [${r.canInstall ? 'INSTALL OK' : 'BLOCKED'}] ${r.candidateName} — ${r.passed}/${r.mandatoryTotal} pass`)
        : ['अभी कोई सैंडबॉक्स टेस्ट रिपोर्ट नहीं है।']),
    ];
    dialog.showMessageBox({
      type: 'info',
      title: 'Jasmine Sandbox & Automatic Testing',
      message: `Jasmine ${getVersion?.() || ''} — Sandbox & Testing`,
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

  const unsub = autoTester.onChange(() => {
    try { onChanged('sandbox'); } catch {}
    pushState();
  });

  function registerIpc() {
    if (!ipcMain || ipcRegistered) return;
    ipcRegistered = true;

    ipcMain.handle(CHANNELS.GET_STATE, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, authorized: false, error: 'Unauthorized.' };
      return buildState();
    });

    ipcMain.handle(CHANNELS.RUN_DEMO, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const mode = payload?.mode === 'unsafe' ? 'unsafe' : 'safe';
      const report = await autoTester.runSelfCheckDemo(mode);
      return { ok: true, report, state: buildState() };
    });

    ipcMain.handle(CHANNELS.CLEAR_REPORTS, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = autoTester.clearReports();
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
    for (const ch of [CHANNELS.GET_STATE, CHANNELS.RUN_DEMO, CHANNELS.CLEAR_REPORTS, CHANNELS.SET_UI_FLAG]) {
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
      title: 'Jasmine • Sandbox & Automatic Testing',
      autoHideMenuBar: true,
      backgroundColor: '#0b1219',
      webPreferences: {
        preload: path.join(__dirname, 'panel-preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        partition: `sandbox-panel-${crypto.randomUUID()}`,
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
  createSandboxPanel,
  CHANNELS,
};
