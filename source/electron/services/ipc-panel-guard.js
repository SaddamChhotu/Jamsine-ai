'use strict';

/**
 * Strict Per-Panel IPC Origin Allowlist.
 *
 * Each isolated Tray panel (`BrowserWindow` loading `services/<dir>/panel.html`)
 * may ONLY invoke its own declared IPC channels — never another panel's or main
 * window's privileged channels. Uses `fileURLToPath` + `path.resolve().toLowerCase()`
 * so Windows drive-letter casing, spaces in install paths ("Jasmine AI"), and
 * `app.asar` paths match reliably.
 */

const path = require('node:path');
const { fileURLToPath } = require('node:url');

const PANEL_CHANNEL_MAP = Object.freeze([
  {
    dir: 'plugins',
    file: 'panel.html',
    channels: Object.freeze([
      'plugins:list',
      'plugins:change',
      'plugins:run',
      'plugins:plan',
      'plugins:cost',
      'plugins:photo',
    ]),
  },
  {
    dir: 'skydive',
    file: 'panel.html',
    channels: Object.freeze([
      'skydive:get-state',
      'skydive:show-guide',
      'skydive:confirm-click',
      'skydive:dry-run',
      'skydive:fast-path',
      'skydive:start-drive',
      'skydive:steer-drive',
      'skydive:pause-drive',
      'skydive:resume-drive',
      'skydive:approve-drive',
      'skydive:reject-drive',
      'skydive:save-drive-config',
      'skydive:open-floating-bar',
      'skydive:stop-all',
      'skydive:set-ui-flag',
    ]),
  },
  {
    dir: 'skydive',
    file: 'floating-bar.html',
    channels: Object.freeze([
      'skydive:bar-get-state',
      'skydive:bar-start-drive',
      'skydive:bar-steer',
      'skydive:bar-pause',
      'skydive:bar-resume',
      'skydive:bar-approve',
      'skydive:bar-reject',
      'skydive:bar-fast-path',
      'skydive:bar-dry-run',
      'skydive:bar-stop-all',
      'skydive:bar-open-full',
      'skydive:bar-hide',
    ]),
  },
  {
    dir: 'capabilities',
    file: 'panel.html',
    channels: Object.freeze([
      'capabilities:get-snapshot',
      'capabilities:refresh',
      'capabilities:toggle-skill',
      'capabilities:set-ui-flag',
      'capabilities:open-legacy',
      'capabilities:open-skills-editor',
    ]),
  },
  {
    dir: 'permissions',
    file: 'panel.html',
    channels: Object.freeze([
      'permissions:get-state',
      'permissions:set-policy',
      'permissions:revoke-one',
      'permissions:revoke-all',
      'permissions:update-shield',
      'permissions:preview-text',
      'permissions:set-ui-flag',
    ]),
  },
  {
    dir: 'actions',
    file: 'panel.html',
    channels: Object.freeze([
      'actions:get-state',
      'actions:emergency-stop',
      'actions:clear-history',
      'actions:set-ui-flag',
    ]),
  },
  {
    dir: 'preview',
    file: 'panel.html',
    channels: Object.freeze([
      'previewUndo:get-state',
      'previewUndo:decide-preview',
      'previewUndo:execute-undo',
      'previewUndo:clear-previews',
      'previewUndo:set-ui-flag',
    ]),
  },
  {
    dir: 'sandbox',
    file: 'panel.html',
    channels: Object.freeze([
      'sandbox:get-state',
      'sandbox:run-demo',
      'sandbox:clear-reports',
      'sandbox:set-ui-flag',
    ]),
  },
  {
    dir: 'updater',
    file: 'panel.html',
    channels: Object.freeze([
      'updateMgr:get-state',
      'updateMgr:reread-versions',
      'updateMgr:set-ui-flag',
    ]),
  },
]);

function normalizeFileUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (parsed.protocol !== 'file:') return '';
    return path.resolve(fileURLToPath(parsed)).toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Return true iff `senderUrl` is the exact local `panel.html` that owns `channel`.
 */
function isAllowedPanelIpc(channel, senderUrl, electronDir) {
  if (typeof channel !== 'string' || !channel || !senderUrl || !electronDir) return false;
  const resolvedSender = normalizeFileUrl(senderUrl);
  if (!resolvedSender) return false;
  for (const entry of PANEL_CHANNEL_MAP) {
    if (!entry.channels.includes(channel)) continue;
    const expected = path.resolve(electronDir, 'services', entry.dir, entry.file).toLowerCase();
    return resolvedSender === expected;
  }
  return false;
}

module.exports = {
  PANEL_CHANNEL_MAP,
  isAllowedPanelIpc,
};
