'use strict';

/**
 * Safely send an IPC message to an Electron BrowserWindow without throwing
 * "Render frame was disposed" or destroyed-webContents errors.
 */
function safeSend(win, channel, payload) {
  if (!win || typeof win.isDestroyed !== 'function' || win.isDestroyed()) return false;
  try {
    const wc = win.webContents;
    if (!wc || wc.isDestroyed() || wc.isCrashed()) return false;
    const frame = wc.mainFrame;
    if (frame && typeof frame.isDestroyed === 'function' && frame.isDestroyed()) return false;
    wc.send(channel, payload);
    return true;
  } catch {
    return false;
  }
}

/**
 * Broadcast an IPC message safely to all open Electron BrowserWindows.
 */
function broadcastAll(BrowserWindowCls, channel, payload) {
  if (!BrowserWindowCls || typeof BrowserWindowCls.getAllWindows !== 'function') return false;
  let delivered = false;
  for (const win of BrowserWindowCls.getAllWindows()) {
    if (safeSend(win, channel, payload)) delivered = true;
  }
  return delivered;
}

module.exports = { safeSend, broadcastAll };
