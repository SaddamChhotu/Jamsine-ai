'use strict';

/**
 * Unified Floating Spotlight Command Pill (`Ctrl+Shift+Space`) for Skydive 2.0
 *
 * Clean single-line glassmorphic command pill docked at bottom-center:
 *   - ZERO black rectangular shadow box (`hasShadow: false`, tight bounds).
 *   - Auto-hides cleanly the moment AI Drive starts so ONLY the sleek top
 *     `Jasmine Agent` HUD (`overlay_hud.py`) is visible on screen (never 2 bars!).
 *   - Pops up automatically ONLY when Smart Gate needs `Approve Once / Skip`,
 *     or when the owner presses `Ctrl+Shift+Space` to Steer mid-task.
 */

const crypto = require('node:crypto');
const path = require('node:path');

const COMPACT_WIDTH = 620;
const COMPACT_HEIGHT = 76;
const EXPANDED_HEIGHT = 132;

const BAR_CHANNELS = Object.freeze({
  GET_STATE: 'skydive:bar-get-state',
  START_DRIVE: 'skydive:bar-start-drive',
  STEER: 'skydive:bar-steer',
  PAUSE: 'skydive:bar-pause',
  RESUME: 'skydive:bar-resume',
  APPROVE: 'skydive:bar-approve',
  REJECT: 'skydive:bar-reject',
  FAST_PATH: 'skydive:bar-fast-path',
  DRY_RUN: 'skydive:bar-dry-run',
  STOP_ALL: 'skydive:bar-stop-all',
  OPEN_FULL: 'skydive:bar-open-full',
  HIDE: 'skydive:bar-hide',
  STATE_PUSH: 'skydive:bar-state',
});

function createSkydiveFloatingBar({
  skydiveController,
  openFullPanel = () => false,
  getVersion = () => 'unknown',
  BrowserWindow = null,
  ipcMain = null,
  screen = null,
  can = () => true,
  logger = console,
} = {}) {
  if (!skydiveController) throw new TypeError('createSkydiveFloatingBar requires skydiveController');

  let win = null;
  let closed = false;
  let ipcRegistered = false;
  let lastHeight = COMPACT_HEIGHT;

  function isTrusted(event) {
    if (!win || win.isDestroyed()) return false;
    if (!event || event.sender !== win.webContents) return false;
    if (event.senderFrame && win.webContents.mainFrame && event.senderFrame !== win.webContents.mainFrame) {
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
      skydive,
    };
  }

  function computeBounds(height = COMPACT_HEIGHT) {
    const width = COMPACT_WIDTH;
    try {
      const work = screen?.getPrimaryDisplay?.()?.workArea;
      if (work) {
        const x = Math.round(work.x + (work.width - width) / 2);
        const y = Math.round(work.y + work.height - height - 22);
        return { width, height, x, y };
      }
    } catch {}
    return { width, height };
  }

  function resizeForState(needsExtraRow) {
    if (!win || win.isDestroyed()) return;
    const targetH = needsExtraRow ? EXPANDED_HEIGHT : COMPACT_HEIGHT;
    if (targetH === lastHeight) return;
    lastHeight = targetH;
    try {
      const b = computeBounds(targetH);
      if (typeof b.x === 'number' && typeof b.y === 'number') {
        win.setBounds(b, false);
      } else {
        win.setSize(b.width, b.height, false);
      }
    } catch {}
  }

  function hide() {
    if (win && !win.isDestroyed()) {
      try { win.hide(); } catch {}
    }
  }

  function destroyWin() {
    if (win && !win.isDestroyed()) {
      try { win.destroy(); } catch {}
    }
    win = null;
    lastHeight = COMPACT_HEIGHT;
  }

  function pushState() {
    if (closed || !win || win.isDestroyed()) return;
    if (!can()) {
      destroyWin();
      return;
    }
    try {
      const state = buildState();
      const d = state.skydive?.drive || {};
      const needsConfirm = Boolean(d.pendingConfirm);
      resizeForState(needsConfirm);
      win.webContents.send(BAR_CHANNELS.STATE_PUSH, state);
      // Pop up cleanly ONLY when Smart Gate requires owner Approve / Reject
      if (needsConfirm && !win.isVisible()) {
        win.showInactive?.();
      }
    } catch {}
  }

  const unsub = skydiveController.onChange(() => pushState());

  function registerIpc() {
    if (!ipcMain || ipcRegistered) return;
    ipcRegistered = true;

    ipcMain.handle(BAR_CHANNELS.GET_STATE, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, authorized: false, error: 'Unauthorized.' };
      return buildState();
    });

    ipcMain.handle(BAR_CHANNELS.START_DRIVE, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = await skydiveController.startDrive({
        task: payload?.task,
        maxSteps: payload?.maxSteps,
        safetyMode: payload?.safetyMode,
      });
      // Unified Single-HUD Handoff: hide command pill immediately so ONLY top Jasmine Agent HUD stays visible
      if (res?.ok) hide(); else resizeForState(true);
      return { ...res, state: buildState() };
    });

    ipcMain.handle(BAR_CHANNELS.STEER, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.steerDrive(payload?.text);
      if (res?.ok) hide();
      return { ...res, state: buildState() };
    });

    ipcMain.handle(BAR_CHANNELS.PAUSE, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.pauseDrive();
      return { ...res, state: buildState() };
    });

    ipcMain.handle(BAR_CHANNELS.RESUME, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.resumeDrive();
      if (res?.ok) hide();
      return { ...res, state: buildState() };
    });

    ipcMain.handle(BAR_CHANNELS.APPROVE, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.approveDrive();
      if (res?.ok) hide();
      return { ...res, state: buildState() };
    });

    ipcMain.handle(BAR_CHANNELS.REJECT, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.rejectDrive(payload?.note);
      if (res?.ok) hide();
      return { ...res, state: buildState() };
    });

    ipcMain.handle(BAR_CHANNELS.FAST_PATH, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = await skydiveController.runFastPath({ command: payload?.command });
      if (res?.ok) hide(); else resizeForState(true);
      return { ...res, state: buildState() };
    });

    ipcMain.handle(BAR_CHANNELS.DRY_RUN, async (event, payload = {}) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = skydiveController.runDryRun({ command: payload?.command });
      if (res?.ok) resizeForState(true);
      return { ...res, state: buildState() };
    });

    ipcMain.handle(BAR_CHANNELS.STOP_ALL, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      const res = await skydiveController.stopAll();
      hide();
      return { ...res, state: buildState() };
    });

    ipcMain.handle(BAR_CHANNELS.OPEN_FULL, async (event) => {
      if (!isTrusted(event) || !can()) return { ok: false, error: 'Unauthorized.' };
      hide();
      try { openFullPanel(); } catch {}
      return { ok: true };
    });

    ipcMain.handle(BAR_CHANNELS.HIDE, async (event) => {
      if (!isTrusted(event)) return { ok: false };
      hide();
      return { ok: true };
    });
  }

  function unregisterIpc() {
    if (!ipcMain || !ipcRegistered) return;
    ipcRegistered = false;
    for (const ch of Object.values(BAR_CHANNELS)) {
      if (ch === BAR_CHANNELS.STATE_PUSH) continue;
      try { ipcMain.removeHandler(ch); } catch {}
    }
  }

  function show() {
    if (closed || !can() || !BrowserWindow) return false;
    registerIpc();
    const snap = skydiveController.getSnapshot();
    const needsExtra = Boolean(snap?.drive?.pendingConfirm);

    if (win && !win.isDestroyed()) {
      resizeForState(needsExtra);
      win.show();
      win.focus();
      pushState();
      return true;
    }

    lastHeight = needsExtra ? EXPANDED_HEIGHT : COMPACT_HEIGHT;
    const bounds = computeBounds(lastHeight);
    const w = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
      title: 'Jasmine Skydive',
      webPreferences: {
        preload: path.join(__dirname, 'floating-bar-preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        partition: `skydive-bar-${crypto.randomUUID()}`,
        devTools: false,
        spellcheck: false,
      },
    });

    win = w;
    try { w.setAlwaysOnTop(true, 'floating'); } catch {}
    try { w.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true }); } catch {}
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    try { w.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false)); } catch {}
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.on('render-process-gone', () => { if (win === w) destroyWin(); });
    w.once('closed', () => { if (win === w) win = null; });

    w.loadFile(path.join(__dirname, 'floating-bar.html'))
      .then(() => {
        if (win !== w) return;
        if (!can()) { destroyWin(); return; }
        pushState();
        w.show();
        w.focus();
      })
      .catch((err) => {
        logger?.warn?.('[SkydiveBar] load failed:', err?.message);
        if (win === w) destroyWin();
      });
    return true;
  }

  function toggle() {
    if (win && !win.isDestroyed() && win.isVisible()) {
      hide();
      return false;
    }
    return show();
  }

  function close() {
    closed = true;
    destroyWin();
    unregisterIpc();
    try { unsub(); } catch {}
  }

  return {
    show,
    hide,
    toggle,
    close,
    refresh: pushState,
    BAR_CHANNELS,
  };
}

module.exports = {
  createSkydiveFloatingBar,
  BAR_CHANNELS,
};
