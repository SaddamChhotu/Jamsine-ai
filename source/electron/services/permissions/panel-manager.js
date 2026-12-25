'use strict';

/**
 * Isolated Desktop Window Controller for #6 Permission Manager & #5 Privacy Shield.
 *
 * Security & Lifecycle:
 *   - Sandboxed BrowserWindow (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
 *   - Trusted sender + mainFrame validation on every IPC call.
 *   - Immediately closes on FaceLock, OS lock, suspend, sign-out, or teardown.
 *   - Reversible UI flag (`permissions-panel-prefs.json`) falls back to legacy summary dialog.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PREFS_FILENAME = 'permissions-panel-prefs.json';
const CHANNELS = Object.freeze({
  GET_STATE: 'permissions:get-state',
  SET_POLICY: 'permissions:set-policy',
  REVOKE_ONE: 'permissions:revoke-one',
  REVOKE_ALL: 'permissions:revoke-all',
  UPDATE_SHIELD: 'permissions:update-shield',
  PREVIEW_TEXT: 'permissions:preview-text',
  SET_UI_FLAG: 'permissions:set-ui-flag',
  STATE_PUSH: 'permissions:state',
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

function createPermissionsPanel({
  permissionManager,
  privacyShield,
  userDataDir = '',
  getVersion = () => 'unknown',
  BrowserWindow = null,
  ipcMain = null,
  dialog = null,
  can = () => true,
  onChanged = () => {},
  logger = console,
} = {}) {
  if (!permissionManager || !privacyShield) {
    throw new TypeError('createPermissionsPanel requires permissionManager and privacyShield');
  }

  let panel = null;
  let closed = false;
  let ipcRegistered = false;
  const prefsPath = userDataDir ? path.join(userDataDir, PREFS_FILENAME) : '';

  function readUiFlag() {
    if (!prefsPath) return true;
    try {
      if (!fs.existsSync(prefsPath)) return true;
      return JSON.parse(fs.readFileSync(prefsPath, 'utf8'))?.permissionsUi !== false;
    } catch {
      return true;
    }
  }

  function writeUiFlag(enabled) {
    if (typeof enabled !== 'boolean') return { ok: false, error: 'Flag must be a strict boolean.' };
    if (!prefsPath) return { ok: true, enabled };
    try {
      writeAtomic(prefsPath, JSON.stringify({ permissionsUi: enabled, updatedAt: Date.now() }, null, 2));
      return { ok: true, enabled };
    } catch (err) {
      logger?.warn?.('[PermissionsPanel] Failed to save UI flag:', err?.code || err?.message);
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
    const perm = permissionManager.getSnapshot();
    const shield = privacyShield.getStatus();
    return {
      ok: Boolean(perm.authorized && shield.authorized),
      authorized: Boolean(perm.authorized && shield.authorized),
      appVersion: String(getVersion?.() || 'unknown'),
      permissionsUi: readUiFlag(),
      permissions: perm,
      shield,
    };
  }

  function openLegacyDialog() {
    if (!can() || !dialog?.showMessageBox) return;
    const perm = permissionManager.getSnapshot();
    const shield = privacyShield.getStatus();
    const lines = [
      `Privacy Shield: ${shield.enabled ? 'ON' : 'OFF'} (Secrets redact: ${shield.autoRedactSecrets ? 'ON' : 'OFF'}, Sensitive files block: ${shield.blockSensitiveFiles ? 'ON' : 'OFF'})`,
      `Custom Private Markers: ${shield.customMarkerCount}`,
      `Permissions — Read: ${perm.policy.read} · Save: ${perm.policy.save} · Send Online: ${perm.policy.send_online} · Install: ${perm.policy.install}`,
      `Active Session Grants: ${perm.activeGrants.length}`,
    ];
    dialog.showMessageBox({
      type: 'info',
      title: 'Jasmine Permissions & Privacy Shield',
      message: `Jasmine ${getVersion?.() || ''} — Permissions & Privacy Shield`,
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

  const unsubPerm = permissionManager.onChange(() => {
    try { onChanged('permissions'); } catch {}
    pushState();
  });
  const unsubShield = privacyShield.onChange(() => {
    try { onChanged('privacy_shield'); } catch {}
    pushState();
  });

  function registerIpc() {
    if (!ipcMain || ipcRegistered) return;
    ipcRegistered = true;

    ipcMain.handle(CHANNELS.GET_STATE, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, authorized: false, error: 'Unauthorized.' };
      return buildState();
    });

    ipcMain.handle(CHANNELS.SET_POLICY, async (event, payload) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = permissionManager.setPolicy(payload?.scope, payload?.value, { source: 'desktop' });
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.REVOKE_ONE, async (event, payload) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = permissionManager.revokeGrant(payload?.id, { source: 'desktop' });
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.REVOKE_ALL, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const count = permissionManager.revokeAll('owner_manual_revoke');
      return { ok: true, count, state: buildState() };
    });

    ipcMain.handle(CHANNELS.UPDATE_SHIELD, async (event, payload) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = privacyShield.updateConfig(payload || {}, { source: 'desktop' });
      return { ...res, state: buildState() };
    });

    ipcMain.handle(CHANNELS.PREVIEW_TEXT, async (event, payload) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const sample = typeof payload?.text === 'string' ? payload.text.slice(0, 8000) : '';
      const preview = privacyShield.prepareOutbound({
        prompt: sample,
        destination: 'Gemini API (Preview Only — Not Sent)',
      });
      return {
        ok: true,
        verdict: preview.verdict,
        blocked: preview.blocked,
        redactedCount: preview.redactedCount,
        findings: preview.findings,
        redactedPrompt: preview.prompt,
        notice: preview.notice,
        previewHi: preview.previewHi,
      };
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
        width: 880,
        height: 740,
        minWidth: 560,
        minHeight: 480,
        show: false,
        title: 'Jasmine Permissions & Privacy Shield',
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
      logger?.warn?.('[PermissionsPanel] Failed to open window; using summary dialog:', err?.message || err);
      hide();
      openLegacyDialog();
      return false;
    }
  }

  /**
   * Native trusted Desktop confirmation dialog for pre-send outbound preview
   * (silence / close / cancel = NEVER approved!).
   */
  async function confirmOutboundPreview(preview) {
    if (closed || !can() || !dialog?.showMessageBox) {
      return { approved: false, reason: 'unavailable_or_locked' };
    }
    try {
      const choice = await dialog.showMessageBox({
        type: preview.verdict === 'blocked' ? 'warning' : 'question',
        title: 'Jasmine Privacy Shield — भेजने से पहले जाँच',
        message: 'ऑनलाइन भेजने से पहले सुरक्षित सामग्री की पुष्टि करें',
        detail: preview.previewHi || 'क्या आप यह सामग्री ऑनलाइन भेजना चाहते हैं?',
        buttons: ['Cancel (न भेजें)', 'Send Safe Copy (सुरक्षित कॉपी भेजें)'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      if (!can() || closed) return { approved: false, reason: 'session_changed' };
      return { approved: choice.response === 1, reason: choice.response === 1 ? 'owner_approved' : 'owner_cancelled' };
    } catch {
      return { approved: false, reason: 'dialog_error' };
    }
  }

  function close() {
    closed = true;
    hide();
    unregisterIpc();
    try { unsubPerm(); } catch {}
    try { unsubShield(); } catch {}
  }

  return {
    CHANNELS,
    open,
    hide,
    close,
    pushState,
    openLegacyDialog,
    confirmOutboundPreview,
    isUiEnabled: readUiFlag,
    setUiEnabled: writeUiFlag,
    isOpen: () => Boolean(panel && !panel.isDestroyed()),
    isIpcRegistered: () => ipcRegistered,
  };
}

module.exports = {
  createPermissionsPanel,
  CHANNELS,
  PREFS_FILENAME,
};
