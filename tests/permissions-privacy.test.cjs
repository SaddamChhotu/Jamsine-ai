'use strict';

/**
 * Focused automated tests for Release #2 (v3.4.0):
 *   #6 Permission Manager + #5 Privacy Shield
 * Uses strictly synthetic temp dirs and mock Electron/Gemini clients — never touches live profile.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { PermissionManager, SCOPES } = require('../source/electron/services/permissions/permission-manager');
const { PrivacyShield, isSensitiveFilenameOrPath } = require('../source/electron/services/permissions/privacy-shield');
const { createPermissionsPanel, CHANNELS } = require('../source/electron/services/permissions/panel-manager');
const { createDesktopTextChatService } = require('../source/electron/services/desktop-text-chat');
const { CapabilityRegistry } = require('../source/electron/services/capabilities/registry');

function createMockIpcMain() {
  const handlers = new Map();
  return {
    handlers,
    handle(ch, fn) { handlers.set(ch, fn); },
    removeHandler(ch) { handlers.delete(ch); },
    async invoke(ch, event, payload) {
      const fn = handlers.get(ch);
      if (!fn) throw new Error(`Missing handler: ${ch}`);
      return await fn(event, payload);
    },
  };
}

function createMockWindowClass() {
  const instances = [];
  class MockWin {
    constructor(opts) {
      this.opts = opts;
      this.destroyed = false;
      this.sent = [];
      this._once = new Map();
      this.webContents = {
        mainFrame: { id: 'main-frame' },
        send: (ch, d) => this.sent.push({ ch, d }),
        setWindowOpenHandler: () => {},
        on: () => {},
      };
      instances.push(this);
    }
    removeMenu() {}
    loadFile() { return Promise.resolve(); }
    show() {}
    focus() {}
    isDestroyed() { return this.destroyed; }
    destroy() {
      this.destroyed = true;
      const fn = this._once.get('closed');
      if (fn) fn();
    }
    once(ev, fn) { this._once.set(ev, fn); }
  }
  return { MockWin, instances };
}

test('P01: 4 separate scopes (read/save/send_online/install) never bleed into each other; install stays always_ask & one-time only', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-perm-p01-'));
  try {
    let now = 100000;
    const pm = new PermissionManager({
      userDataDir: tmp,
      getProjectId: () => 'proj-alpha',
      clock: () => now,
    });
    assert.deepEqual(SCOPES, ['read', 'save', 'send_online', 'install']);

    // Non-desktop or non-owner grant MUST fail
    assert.equal(pm.grant({ scope: 'read', resource: 'doc.txt', approvedBy: 'model_text', device: 'desktop' }).ok, false);
    assert.equal(pm.grant({ scope: 'read', resource: 'doc.txt', approvedBy: 'owner_desktop', device: 'mobile' }).ok, false);

    // Granting `read` NEVER allows `save`, `send_online`, or `install`
    const gr = pm.grant({ scope: 'read', resource: 'notes.md', mode: 'session', approvedBy: 'owner_desktop', device: 'desktop' });
    assert.equal(gr.ok, true);
    assert.equal(pm.check({ scope: 'read', resource: 'notes.md' }).allowed, true);
    assert.equal(pm.check({ scope: 'save', resource: 'notes.md' }).allowed, false);
    assert.equal(pm.check({ scope: 'send_online', resource: 'notes.md' }).allowed, false);
    assert.equal(pm.check({ scope: 'install', resource: 'notes.md' }).allowed, false);

    // `install` policy CANNOT be relaxed & `install` grant is strictly one-time (`once`)
    assert.equal(pm.setPolicy('install', 'session').ok, false);
    const instGr = pm.grant({ scope: 'install', resource: 'photo-tool-1.0', mode: 'session', approvedBy: 'owner_desktop', device: 'desktop' });
    assert.equal(instGr.ok, true);
    assert.equal(instGr.grant.mode, 'once', 'Install grant must be strictly one-time');
    assert.equal(pm.check({ scope: 'install', resource: 'photo-tool-1.0', consume: true }).allowed, true);
    assert.equal(pm.check({ scope: 'install', resource: 'photo-tool-1.0', consume: true }).allowed, false, 'One-time grant cannot replay');

    // TTL expiry revokes grant cleanly
    now += 40 * 60 * 1000;
    assert.equal(pm.check({ scope: 'read', resource: 'notes.md' }).allowed, false);
    pm.dispose();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P02: project change, FaceLock, sign-out & account switch immediately revoke all old approvals', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-perm-p02-'));
  try {
    let locked = false;
    let signedIn = true;
    let projectId = 'proj-A';
    let accountId = 'acct-1';
    const pm = new PermissionManager({
      userDataDir: tmp,
      isSignedIn: () => signedIn,
      isLocked: () => locked,
      getProjectId: () => projectId,
      getAccountId: () => accountId,
    });

    // Grant in Project A
    assert.equal(pm.grant({ scope: 'save', resource: 'draft.txt', mode: 'session', approvedBy: 'owner_desktop' }).ok, true);
    assert.equal(pm.check({ scope: 'save', resource: 'draft.txt' }).allowed, true);

    // Switch to Project B -> old approval MUST be revoked immediately (even if switching back to A!)
    projectId = 'proj-B';
    pm.onProjectChange('proj-B');
    assert.equal(pm.check({ scope: 'save', resource: 'draft.txt' }).allowed, false);
    projectId = 'proj-A';
    pm.onProjectChange('proj-A');
    assert.equal(pm.check({ scope: 'save', resource: 'draft.txt' }).allowed, false, 'Old revoked approval must never resurrect');

    // Grant again, then Lock -> revoked immediately
    assert.equal(pm.grant({ scope: 'send_online', resource: 'gemini_chat', mode: 'session', approvedBy: 'owner_desktop' }).ok, true);
    assert.equal(pm.check({ scope: 'send_online', resource: 'gemini_chat' }).allowed, true);
    locked = true;
    pm.revokeAll('locked');
    assert.equal(pm.check({ scope: 'send_online', resource: 'gemini_chat' }).allowed, false);
    locked = false;
    assert.equal(pm.check({ scope: 'send_online', resource: 'gemini_chat' }).allowed, false);

    // Grant again, then switch account -> revoked immediately
    assert.equal(pm.grant({ scope: 'read', resource: 'a.txt', mode: 'session', approvedBy: 'owner_desktop' }).ok, true);
    accountId = 'acct-2';
    assert.equal(pm.check({ scope: 'read', resource: 'a.txt' }).allowed, false);

    // Sign-out -> denied
    signedIn = false;
    assert.equal(pm.getSnapshot().authorized, false);
    pm.dispose();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P03: Privacy Shield blocks private sample, secrets, host paths & sensitive files from ever reaching Gemini API', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-shield-p03-'));
  try {
    const PRIVATE_MARKER = 'SYNTHETIC_PRIVATE_SAMPLE_9981';
    const FAKE_KEY = ['AIza', 'SyFakePrivacyShieldKey1234567890XYZ'].join('');
    const FAKE_PATH = 'C:\\Users\\SyntheticOwner\\Documents\\bank-notes.txt';

    const shield = new PrivacyShield({ userDataDir: tmp });
    assert.equal(shield.updateConfig({ customMarkers: [PRIVATE_MARKER] }).ok, true);

    // 1) Sensitive file detection
    assert.equal(isSensitiveFilenameOrPath('.env'), true);
    assert.equal(isSensitiveFilenameOrPath('prod.pem'), true);
    assert.equal(isSensitiveFilenameOrPath('google_account.json'), true);
    assert.equal(isSensitiveFilenameOrPath('notes.txt'), false);

    // 2) Outbound desktop-text-chat with secrets + private marker + .env file -> ONLY safe redacted text reaches SDK!
    const sentPayloads = [];
    const pm = new PermissionManager({ userDataDir: tmp });
    assert.equal(pm.setPolicy('send_online', 'preview_if_sensitive').ok, true);

    let previewShown = null;
    let approvePreview = false;

    const textChat = createDesktopTextChatService({
      getGeminiKey: () => 'fake-client-key',
      getPrivacyShield: () => shield,
      getPermissionManager: () => pm,
      confirmOutbound: async (preview) => {
        previewShown = preview;
        return { approved: approvePreview };
      },
      createClient: () => ({
        models: {
          generateContentStream: async (req) => {
            sentPayloads.push(JSON.stringify(req));
            return (async function* () { yield { text: 'Safe reply received.' }; })();
          },
        },
      }),
    });

    // Case A: User CANCELS pre-send preview -> 0 cloud calls!
    approvePreview = false;
    const cancelled = await textChat.sendStreaming({
      prompt: `Mera OTP 482913 hai aur marker ${PRIVATE_MARKER} file ${FAKE_PATH} key ${FAKE_KEY}`,
      attachments: [
        { name: '.env', mimeType: 'text/plain', textContent: 'SECRET=123' },
        { name: 'safe.txt', mimeType: 'text/plain', textContent: `Hello ${PRIVATE_MARKER}` },
      ],
    });
    assert.equal(cancelled.ok, false);
    assert.equal(cancelled.cancelledByPrivacyPreview, true);
    assert.equal(sentPayloads.length, 0, 'Cancelled preview must send 0 cloud requests');
    assert.ok(previewShown && previewShown.blockedFiles.includes('.env'));

    // Case B: User APPROVES safe redacted copy -> private marker, OTP, API key, path & .env MUST NEVER appear in outbound payload!
    approvePreview = true;
    const sent = await textChat.sendStreaming({
      prompt: `Mera OTP 482913 hai aur marker ${PRIVATE_MARKER} file ${FAKE_PATH} key ${FAKE_KEY}`,
      attachments: [
        { name: '.env', mimeType: 'text/plain', textContent: 'SECRET=123' },
        { name: 'safe.txt', mimeType: 'text/plain', textContent: `Hello ${PRIVATE_MARKER}` },
      ],
    });
    assert.equal(sent.ok, true);
    assert.equal(sentPayloads.length, 1);
    const wire = sentPayloads[0];
    assert.equal(wire.includes(PRIVATE_MARKER), false, 'Private sample leaked to cloud!');
    assert.equal(wire.includes('482913'), false, 'OTP leaked to cloud!');
    assert.equal(wire.includes(FAKE_KEY), false, 'API key leaked to cloud!');
    assert.equal(wire.includes('SyntheticOwner'), false, 'Host path leaked to cloud!');
    assert.equal(wire.includes('SECRET=123'), false, '.env content leaked to cloud!');
    assert.ok(wire.includes('[redacted private_marker]'));
    assert.ok(sent.notices.some((n) => n.includes('Privacy Shield')));

    // Case C: Strict-block mode hard-blocks private marker with 0 cloud calls even without prompt dialog
    assert.equal(shield.updateConfig({ strictBlockOnPrivateMarker: true }).ok, true);
    const blocked = await textChat.sendStreaming({ prompt: `Send ${PRIVATE_MARKER} please` });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.blockedByPrivacyShield, true);
    assert.equal(sentPayloads.length, 1, 'Strict-blocked request must never reach cloud');

    pm.dispose();
    shield.dispose();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P04: Capability Registry reports Privacy Shield status cleanly with zero cloud calls & panel stays isolated with reversible fallback', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-ppanel-p04-'));
  try {
    let locked = false;
    const pm = new PermissionManager({ userDataDir: tmp, isLocked: () => locked });
    const shield = new PrivacyShield({ userDataDir: tmp, isLocked: () => locked });
    const ipc = createMockIpcMain();
    const { MockWin, instances } = createMockWindowClass();
    let legacyShown = 0;

    const panel = createPermissionsPanel({
      permissionManager: pm,
      privacyShield: shield,
      userDataDir: tmp,
      getVersion: () => '3.4.0',
      BrowserWindow: MockWin,
      ipcMain: ipc,
      dialog: { showMessageBox: async () => { legacyShown += 1; return { response: 0 }; } },
      can: () => !locked,
    });

    // Capability Registry integration
    const reg = new CapabilityRegistry({
      getVersion: () => '3.4.0',
      providers: {
        permissions: () => ({
          available: true,
          shieldEnabled: shield.getStatus().enabled,
          activeGrants: pm.getSnapshot().activeGrants.length,
        }),
      },
    });
    const ans = await reg.answerLocalQuery('Privacy Shield चालू है?', { device: 'desktop' });
    assert.equal(ans.handled, true);
    assert.ok(ans.text.includes('Privacy Shield'));

    // Open isolated panel + trusted vs untrusted IPC
    assert.equal(panel.open(), true);
    const win = instances[0];
    const deniedUntrusted = await ipc.invoke(CHANNELS.REVOKE_ALL, { sender: { bad: true }, senderFrame: win.webContents.mainFrame });
    assert.equal(deniedUntrusted.ok, false);
    const deniedSubframe = await ipc.invoke(CHANNELS.REVOKE_ALL, { sender: win.webContents, senderFrame: { id: 'sub' } });
    assert.equal(deniedSubframe.ok, false);

    // Offline preview inside panel redacts secret cleanly
    const prev = await ipc.invoke(
      CHANNELS.PREVIEW_TEXT,
      { sender: win.webContents, senderFrame: win.webContents.mainFrame },
      { text: 'Mera OTP 991122 hai' }
    );
    assert.equal(prev.ok, true);
    assert.equal(prev.redactedPrompt.includes('991122'), false);
    assert.ok(prev.redactedPrompt.includes('[redacted otp]'));

    // Reversible UI flag fallback
    assert.equal(panel.setUiEnabled(false).ok, true);
    assert.equal(panel.open(), false);
    assert.equal(legacyShown, 1);

    // Close cleans up all IPC handlers & listeners
    panel.close();
    assert.equal(ipc.handlers.size, 0);
    assert.equal(pm.listenerCount(), 0);

    // Markup/CSP/preload hygiene check
    const dir = path.join(__dirname, '..', 'source', 'electron', 'services', 'permissions');
    const html = fs.readFileSync(path.join(dir, 'panel.html'), 'utf8');
    const js = fs.readFileSync(path.join(dir, 'panel.js'), 'utf8');
    const preload = fs.readFileSync(path.join(dir, 'panel-preload.js'), 'utf8');
    assert.ok(html.includes("connect-src 'none'"));
    assert.equal(/innerHTML\s*=/.test(js), false);
    assert.equal(/shell|child_process|exec|eval/.test(preload), false);
    for (const id of [
      'ps-version', 'ps-shield-badge', 'ps-revoke-all', 'ps-banner',
      'pol-read', 'pol-save', 'pol-send', 'pol-install',
      'sh-enabled', 'sh-secrets', 'sh-paths', 'sh-files', 'sh-strict',
      'ps-stats', 'ps-marker-input', 'ps-marker-add', 'ps-marker-list',
      'ps-preview-input', 'ps-preview-btn', 'ps-preview-verdict', 'ps-preview-output',
      'ps-grants-count', 'ps-grants-list', 'ps-disable-ui',
    ]) {
      assert.ok(html.includes(`id="${id}"`), `Missing panel.html id="${id}"`);
    }

    reg.dispose();
    pm.dispose();
    shield.dispose();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
