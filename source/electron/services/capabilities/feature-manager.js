'use strict';

/**
 * #13 Feature Manager (Desktop-Only Isolated Panel & Controller)
 *
 * - Extends Tray -> "Jasmine Features & Status" with a dedicated, sandboxed local window.
 * - Controlled by a reversible local feature flag (`feature-manager-prefs.json`).
 *   When the flag is OFF or initialization fails, falls back cleanly to the legacy
 *   `dialog.showMessageBox` Features & Status dialog without touching any skill state.
 * - Exposes desktop-only switches ONLY for eligible installed custom skills via the
 *   existing `SkillsLibrary.setEnabled()` (no second settings store, no "enable everything").
 * - Enforces trusted sender + main-frame validation, strict boolean validation,
 *   generation-based optimistic concurrency, serialized per-skill writes, read-back
 *   verification, and immediate revocation across desktop/voice/mobile.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { sanitizeText } = require('./registry');

const PREFS_FILENAME = 'feature-manager-prefs.json';
const CHANNELS = Object.freeze({
  GET_SNAPSHOT: 'capabilities:get-snapshot',
  REFRESH: 'capabilities:refresh',
  TOGGLE_SKILL: 'capabilities:toggle-skill',
  SET_UI_FLAG: 'capabilities:set-ui-flag',
  OPEN_LEGACY: 'capabilities:open-legacy',
  OPEN_SKILLS_EDITOR: 'capabilities:open-skills-editor',
  SNAPSHOT_PUSH: 'capabilities:snapshot',
});

function writeAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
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

function createFeatureManager({
  registry,
  getSkillsLibrary,
  userDataDir,
  BrowserWindow = null,
  ipcMain = null,
  can = () => true,
  openLegacyDialog = () => {},
  openSkillsEditor = () => false,
  isVoiceActive = () => false,
  onSkillsChanged = () => {},
  logger = console,
} = {}) {
  if (!registry) throw new TypeError('FeatureManager requires a CapabilityRegistry instance');

  let panel = null;
  let closed = false;
  let ipcRegistered = false;
  const inFlightSkills = new Set();
  const prefsPath = userDataDir ? path.join(userDataDir, PREFS_FILENAME) : null;

  function readUiFlag() {
    if (!prefsPath) return true;
    try {
      if (!fs.existsSync(prefsPath)) return true;
      const parsed = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
      return parsed?.featureManagerUi !== false;
    } catch {
      return true;
    }
  }

  function writeUiFlag(enabled) {
    if (typeof enabled !== 'boolean') {
      return { ok: false, error: 'Feature flag must be a strict boolean.' };
    }
    if (!prefsPath) return { ok: true, enabled };
    try {
      writeAtomic(prefsPath, JSON.stringify({ featureManagerUi: enabled, updatedAt: Date.now() }, null, 2));
      return { ok: true, enabled };
    } catch (err) {
      logger?.warn?.('[FeatureManager] Could not save UI flag:', err?.code || err?.message);
      return { ok: false, error: 'Could not save Feature Manager preference.' };
    }
  }

  function isTrustedEvent(event) {
    if (!panel || panel.isDestroyed()) return false;
    if (!event || event.sender !== panel.webContents) return false;
    if (event.senderFrame && panel.webContents.mainFrame && event.senderFrame !== panel.webContents.mainFrame) {
      return false;
    }
    return true;
  }

  function hide() {
    if (panel && !panel.isDestroyed()) {
      try { panel.destroy(); } catch {}
    }
    panel = null;
  }

  async function pushSnapshot({ force = false } = {}) {
    if (closed || !panel || panel.isDestroyed()) return;
    if (!can()) {
      hide();
      return;
    }
    try {
      const snap = await registry.getSnapshot({ device: 'desktop', force });
      if (closed || !panel || panel.isDestroyed() || !can()) {
        hide();
        return;
      }
      if (!snap.authorized || snap.stale) return;
      panel.webContents.send(CHANNELS.SNAPSHOT_PUSH, {
        ...snap,
        featureManagerUi: readUiFlag(),
      });
    } catch (err) {
      logger?.warn?.('[FeatureManager] Snapshot push failed:', err?.message || err);
    }
  }

  const unsubRegistry = registry.onChange(() => {
    if (panel && !panel.isDestroyed()) {
      if (!can()) {
        hide();
      } else {
        pushSnapshot({ force: false }).catch(() => {});
      }
    }
  });

  /**
   * Strict, host-owned custom skill toggle (Desktop ONLY).
   */
  async function toggleSkill({ id, enabled, expectedGeneration, source = 'desktop' } = {}) {
    if (closed) return { ok: false, code: 'closed', error: 'Feature Manager is closed.' };
    if (source !== 'desktop') {
      return { ok: false, code: 'desktop_only', error: 'Skills can only be toggled on Desktop.' };
    }
    if (!can()) {
      return { ok: false, code: 'unauthorized', error: 'Unlock and sign in on Desktop to change skills.' };
    }
    if (typeof enabled !== 'boolean') {
      return { ok: false, code: 'invalid_input', error: 'Enabled state must be true or false.' };
    }
    const rawId = typeof id === 'string' ? id.trim() : '';
    if (!rawId.startsWith('skill:') || rawId.length <= 6 || rawId.length > 74) {
      return { ok: false, code: 'invalid_id', error: 'Only installed custom skills can be toggled here.' };
    }
    const skillName = rawId.slice(6);
    if (!skillName || /[\\/\0]/.test(skillName) || skillName === '.' || skillName === '..' || skillName.startsWith('.')) {
      return { ok: false, code: 'invalid_id', error: 'Invalid skill identifier.' };
    }

    const currentGen = registry.generation;
    if (expectedGeneration !== undefined && Number(expectedGeneration) !== currentGen) {
      return {
        ok: false,
        code: 'stale_generation',
        error: 'Status changed in another view. Refreshing latest state.',
        generation: currentGen,
      };
    }

    if (inFlightSkills.has(skillName)) {
      return {
        ok: false,
        code: 'busy',
        error: 'A change for this skill is already in progress.',
        generation: currentGen,
      };
    }

    const lib = typeof getSkillsLibrary === 'function' ? getSkillsLibrary() : null;
    if (!lib || typeof lib.snapshotReadOnly !== 'function' || typeof lib.setEnabled !== 'function') {
      return { ok: false, code: 'unavailable', error: 'Skills library is currently unavailable.' };
    }

    inFlightSkills.add(skillName);
    try {
      // Verify exact canonical skill exists (no fuzzy alias writes, no arbitrary paths).
      const beforeSnap = lib.snapshotReadOnly();
      if (!beforeSnap.ok) {
        return { ok: false, code: 'unreadable', error: 'Could not verify installed skills.' };
      }
      const existing = beforeSnap.skills.find((s) => s.name === skillName);
      if (!existing) {
        return { ok: false, code: 'not_found', error: 'That custom skill was not found.' };
      }

      // Re-check authorization & generation immediately before committing.
      if (!can()) {
        return { ok: false, code: 'unauthorized', error: 'Session locked or signed out before saving.' };
      }
      if (expectedGeneration !== undefined && Number(expectedGeneration) !== registry.generation) {
        return {
          ok: false,
          code: 'stale_generation',
          error: 'Another update happened first. Refreshing latest state.',
          generation: registry.generation,
        };
      }

      let writeResult;
      try {
        writeResult = lib.setEnabled(skillName, enabled);
      } catch (err) {
        logger?.warn?.('[FeatureManager] Skill write failed:', err?.code || err?.message);
        return { ok: false, code: 'write_failed', error: 'Could not save skill setting. Previous state preserved.' };
      }
      if (!writeResult || !writeResult.ok) {
        return {
          ok: false,
          code: 'write_failed',
          error: sanitizeText(writeResult?.error || 'Could not save skill setting.', 120),
        };
      }

      // Read back effective state before acknowledging success.
      const afterSnap = lib.snapshotReadOnly();
      const verified = afterSnap.ok ? afterSnap.skills.find((s) => s.name === skillName) : null;
      if (!verified || verified.enabled !== enabled) {
        registry.invalidate('skill_toggle_verify_failed');
        return {
          ok: false,
          code: 'verify_failed',
          error: 'Saved state could not be confirmed. Refreshed current status.',
          generation: registry.generation,
        };
      }

      const nextGen = registry.invalidate(`skill_toggle:${skillName}:${enabled ? 'on' : 'off'}`);
      const allowedNames = afterSnap.skills.filter((s) => s.usable).map((s) => s.name);

      let voiceSync = null;
      try {
        voiceSync = await Promise.resolve(onSkillsChanged({
          skillName,
          enabled,
          usable: verified.usable,
          allowedNames,
          generation: nextGen,
        }));
      } catch (err) {
        logger?.warn?.('[FeatureManager] onSkillsChanged failed:', err?.message || err);
      }

      const voiceActive = Boolean(isVoiceActive?.());
      let notice = '';
      if (enabled && !verified.usable) {
        notice = 'स्किल चालू हो गई है, लेकिन उपयोग से पहले Skills कार्ड में इसकी समस्या ठीक करके Save करें।';
      } else if (enabled && voiceActive) {
        notice = 'स्किल चालू हो गई है। चल रही लाइव वॉइस कॉल में इसे इस्तेमाल करने के लिए वॉइस रीकनेक्ट करना पड़ सकता है।';
      } else if (!enabled && voiceActive) {
        notice = 'स्किल तुरंत बंद कर दी गई है — चल रही वॉइस कॉल अब इसे नहीं चला सकेगी।';
      }

      const snapshot = await registry.getSnapshot({ device: 'desktop', force: true });
      return {
        ok: true,
        id: `skill:${skillName}`,
        skillName,
        enabled: verified.enabled,
        usable: verified.usable,
        generation: nextGen,
        notice,
        voiceSync: voiceSync || null,
        snapshot: { ...snapshot, featureManagerUi: readUiFlag() },
      };
    } finally {
      inFlightSkills.delete(skillName);
    }
  }

  function registerIpc() {
    if (!ipcMain || ipcRegistered) return;
    ipcRegistered = true;

    ipcMain.handle(CHANNELS.GET_SNAPSHOT, async (event) => {
      if (!isTrustedEvent(event) || !can()) {
        return { ok: false, authorized: false, error: 'Unauthorized request.' };
      }
      const snap = await registry.getSnapshot({ device: 'desktop', force: false });
      return { ok: Boolean(snap.authorized), ...snap, featureManagerUi: readUiFlag() };
    });

    ipcMain.handle(CHANNELS.REFRESH, async (event) => {
      if (!isTrustedEvent(event) || !can()) {
        return { ok: false, authorized: false, error: 'Unauthorized request.' };
      }
      const snap = await registry.getSnapshot({ device: 'desktop', force: true });
      return { ok: Boolean(snap.authorized), ...snap, featureManagerUi: readUiFlag() };
    });

    ipcMain.handle(CHANNELS.TOGGLE_SKILL, async (event, payload) => {
      if (!isTrustedEvent(event) || !can()) {
        return { ok: false, code: 'unauthorized', error: 'Unauthorized toggle attempt.' };
      }
      return toggleSkill({
        id: payload?.id,
        enabled: payload?.enabled,
        expectedGeneration: payload?.expectedGeneration,
        source: 'desktop',
      });
    });

    ipcMain.handle(CHANNELS.SET_UI_FLAG, async (event, payload) => {
      if (!isTrustedEvent(event) || !can()) {
        return { ok: false, error: 'Unauthorized request.' };
      }
      const res = writeUiFlag(payload?.enabled);
      if (res.ok && res.enabled === false) {
        // Reverting UI flag never touches any custom skill state; switch back to legacy dialog.
        hide();
        try { openLegacyDialog(); } catch {}
      }
      return res;
    });

    ipcMain.handle(CHANNELS.OPEN_LEGACY, async (event) => {
      if (!isTrustedEvent(event) || !can()) {
        return { ok: false, error: 'Unauthorized request.' };
      }
      try { openLegacyDialog(); return { ok: true }; } catch { return { ok: false }; }
    });

    ipcMain.handle(CHANNELS.OPEN_SKILLS_EDITOR, async (event) => {
      if (!isTrustedEvent(event) || !can()) {
        return { ok: false, error: 'Unauthorized request.' };
      }
      try {
        const opened = openSkillsEditor();
        return { ok: Boolean(opened) };
      } catch {
        return { ok: false };
      }
    });
  }

  function unregisterIpc() {
    if (!ipcMain || !ipcRegistered) return;
    ipcRegistered = false;
    for (const ch of [
      CHANNELS.GET_SNAPSHOT,
      CHANNELS.REFRESH,
      CHANNELS.TOGGLE_SKILL,
      CHANNELS.SET_UI_FLAG,
      CHANNELS.OPEN_LEGACY,
      CHANNELS.OPEN_SKILLS_EDITOR,
    ]) {
      try { ipcMain.removeHandler(ch); } catch {}
    }
  }

  function open() {
    if (closed || !can()) return false;
    if (!readUiFlag() || !BrowserWindow) {
      try { openLegacyDialog(); } catch {}
      return false;
    }
    if (panel && !panel.isDestroyed()) {
      panel.show();
      panel.focus();
      pushSnapshot({ force: true }).catch(() => {});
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
        title: 'Jasmine Features & Status',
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
        pushSnapshot({ force: true }).catch(() => {});
      }).catch(() => {
        if (panel === win) hide();
        try { openLegacyDialog(); } catch {}
      });
      return true;
    } catch (err) {
      logger?.warn?.('[FeatureManager] Failed to open window; using legacy dialog:', err?.message || err);
      hide();
      try { openLegacyDialog(); } catch {}
      return false;
    }
  }

  function close() {
    closed = true;
    hide();
    unregisterIpc();
    try { unsubRegistry(); } catch {}
    inFlightSkills.clear();
  }

  return {
    CHANNELS,
    open,
    hide,
    close,
    toggleSkill,
    pushSnapshot,
    isUiEnabled: readUiFlag,
    setUiEnabled: writeUiFlag,
    isOpen: () => Boolean(panel && !panel.isDestroyed()),
    isIpcRegistered: () => ipcRegistered,
  };
}

module.exports = {
  createFeatureManager,
  CHANNELS,
  PREFS_FILENAME,
};
