'use strict';

const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  nativeTheme,
  powerMonitor,
  protocol,
  screen,
  session,
  shell,
} = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { LocalNotesTasksStore } = require('./services/notes-tasks-store');

try {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
} catch {
  // Optional .env in dev
}

// Clear Vertex AI overrides from Windows system env so Gemini API keys always use generativelanguage.googleapis.com
delete process.env.GOOGLE_GENAI_USE_VERTEXAI;
delete process.env.VERTEXAI_PROJECT;
delete process.env.VERTEXAI_LOCATION;

// Cap V8 old-space to keep renderer virtual commit lean on 16GB systems and avoid SpareRenderer bloat (-536870904)
try {
  app.commandLine.appendSwitch('js-flags', '--max-old-space-size=1536');
  app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess');
  app.commandLine.appendSwitch('disk-cache-size', String(50 * 1024 * 1024));
  app.commandLine.appendSwitch('media-cache-size', String(32 * 1024 * 1024));
} catch {}

const { ensureJasmineDirectories, getJasmineBootstrapDir } = require('./main/bootstrap/jasmine-bootstrap');

// Pin userData before anything else reads app.getPath('userData')
const USER_DATA_DIR_NAME = 'jasmine_ai';
try {
  const targetUserData = path.join(app.getPath('appData'), USER_DATA_DIR_NAME);
  fs.mkdirSync(targetUserData, { recursive: true });
  app.setPath('userData', targetUserData);
} catch (err) {
  console.error('[Jasmine] Could not pin userData directory:', err.message);
}

try {
  app.setAppUserModelId('com.jasmineai.desktop');
  app.setName('Jasmine AI');
} catch {
  // Non-fatal
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'jasmine-media',
    privileges: {
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

// ── File Logger (Documents/Jasmine Data/jasmine_main.log) ────────────────────
let logStream = null;
function initFileLogger() {
  try {
    const dir = ensureJasmineDirectories(app) || path.join(app.getPath('documents'), 'Jasmine Data');
    const logPath = path.join(dir, 'jasmine_main.log');
    try {
      const stat = fs.statSync(logPath);
      if (stat.size > 2 * 1024 * 1024) fs.truncateSync(logPath, 0);
    } catch {
      // Fresh log
    }
    logStream = fs.createWriteStream(logPath, { flags: 'a', encoding: 'utf8' });
    logStream.write(`\n--- JASMINE MAIN PROCESS LOG START: ${new Date().toISOString()} ---\n`);
    const wrap = (level, orig) => (...args) => {
      try {
        orig(...args);
      } catch {}
      if (!logStream || logStream.destroyed) return;
      try {
        const line = args
          .map((a) => (a instanceof Error ? `${a.message}\n${a.stack || ''}` : typeof a === 'string' ? a : JSON.stringify(a)))
          .join(' ');
        logStream.write(`[${new Date().toISOString()}] [${level}] ${line}\n`);
      } catch {}
    };
    console.log = wrap('INFO', console.log.bind(console));
    console.warn = wrap('WARN', console.warn.bind(console));
    console.error = wrap('ERROR', console.error.bind(console));
    process.on('uncaughtException', (err) => console.error('[uncaughtException]', err));
    process.on('unhandledRejection', (reason) => console.error('[unhandledRejection]', reason));
  } catch (err) {
    console.error('[Jasmine Logger] Error configuring file logging:', err.message);
  }
}

// ── Core Service Imports ─────────────────────────────────────────────────────
const { createPaths } = require('./main/shared/paths');
const { createStaticHandler } = require('./services/static-server');
const { createChatStore, parseChatsText } = require('./services/chat-store');
const { createChatSelectionStore } = require('./services/chat-selection');
const { createDesktopTextChatService } = require('./services/desktop-text-chat');
const { shouldBlockFrameNavigation } = require('./services/frame-guard');
const { getMachineId } = require('./services/machine-id');
const keyStore = require('./services/key-store');
const {
  getSelectedGeminiModel,
  buildGeminiModelOrder,
  generateContentWithFallback,
} = require('./services/gemini-models');
const {
  registerDomainHandlers,
  setMainWindow,
  getMainWindow,
  setComputerManager,
  setAwarenessManager,
  setMemoryService,
  setFaceLockManager,
  setVoiceBetaManager,
  setFileMemoryService,
  setReminderService,
} = require('./main/ipc');
const { safeSend } = require('./main/shared/safe-send');
const { isPathWithin } = require('./services/command-safety');
const { writeIfChanged: writeMemoryIndex, syncMemoryMarkdownFiles, syncMemoryCoreToFiles } = require('./services/file-memory/sync-bridge');
const { runMainProcessDigestLlm } = require('./main/ipc/memory-handlers');
const { ReminderService } = require('./services/reminder-service');
const { getSkillsLibrary, setSkillsMutationListener } = require('./main/ipc/skills-handlers');
const { registerDesktopHandlers } = require('./services/desktop-manager');
const { ComputerManager, pointerRequest } = require('./services/computer-manager');
const { ComputerOverlay, DesktopGuide } = require('./services/computer-overlay');
const { VoiceBetaManager } = require('./services/voice-beta-manager');
const { DesktopPresence } = require('./services/desktop-presence');
const { AwarenessManager } = require('./services/awareness-manager');
const { FaceLockManager } = require('./services/facelock-manager');
const { MemoryService } = require('./services/memory/service');
const { FileMemoryService, memoryRootFor } = require('./services/file-memory/service');
const { createMediaBrowser } = require('./services/media-browser');
const { MobileBridge } = require('./services/mobile-bridge');
const { DesktopGoogleAuth } = require('./services/google-auth');
const { LocalUpdater, getEffectiveAppVersion } = require('./services/local-updater');

const BLOCKED_EXTERNAL_HOSTS = [
  'c3RvbmljYWkuY29t',
  'c3RvbmljLmFp',
  'em5lZmJsdnJvaXNhemdtbmxwaWQuc3VwYWJhc2UuY28=',
  'c3RvbmljLWNsb3VkLWdhdGV3YXk=',
  'cG9sYXIuc2g=',
  'd2hhdHNhcHAuY29t',
].map((b) => Buffer.from(b, 'base64').toString('utf8'));
// Also block supabase project ref pattern dynamically without embedding third-party names
const BLOCKED_HOST_PATTERNS = [Buffer.from('em5lZmJsdnJvaXNhemdtbmxwaWQ=', 'base64').toString('utf8')];

function isBlockedUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    const host = (u.hostname || '').toLowerCase();
    return BLOCKED_EXTERNAL_HOSTS.some((b) => host === b || host.endsWith(`.${b}`) || host.includes(b))
      || BLOCKED_HOST_PATTERNS.some((p) => host.includes(p));
  } catch {
    return false;
  }
}

function isLocalAppUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (u.protocol === 'jasmine-media:') return true;
    if (u.protocol === 'file:') {
      try {
        const { fileURLToPath } = require('url');
        const resolved = path.resolve(fileURLToPath(u)).toLowerCase();
        const allowedLocalFiles = [
          path.resolve(__dirname, 'login.html').toLowerCase(),
          path.resolve(__dirname, 'services', 'studio', 'index.html').toLowerCase(),
          path.resolve(__dirname, 'services', 'documents', 'index.html').toLowerCase(),
          path.resolve(__dirname, 'services', 'health', 'panel.html').toLowerCase(),
        ];
        return allowedLocalFiles.includes(resolved);
      } catch {
        return false;
      }
    }
    if (!app.isPackaged && process.env.NODE_ENV === 'development') {
      if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1') && u.port === '5173') {
        return true;
      }
    }
    if (!serverPort) return false;
    return u.protocol === 'http:' && u.hostname === '127.0.0.1' && u.port === String(serverPort);
  } catch {
    return false;
  }
}

const LOCAL_LICENSE_ENVELOPE = {
  success: true,
  approved: true,
  active: true,
  license: {
    byok: true,
    active: true,
    tier: 'lifetime',
    plan: 'lifetime',
    key: 'JASMINE-LOCAL-PRO-PERPETUAL',
  },
  cloud: {
    active: false,
    includedWithLifetime: false,
    status: 'local',
  },
  caps: {
    lifetime_byok: true,
    computer_use: true,
    voice_beta: true,
    vision: true,
  },
};

const LOCAL_USER = {
  id: 'review-id',
  email: 'review-email',
  name: 'review-name',
  token: 'review-token',
  refreshToken: 'review-refreshToken',
  approved: true,
  avatarUrl: null,
  localOnly: true,
};

// ── Global State ─────────────────────────────────────────────────────────────
let mainWindow = null;
let infoWindow = null;
let browserWindow = null;
let httpServer = null;
let serverPort = null;
let currentVertexToken = null;
let currentInfoPanel = null;
let isQuitting = false;
let wakeWordChild = null;
let memoryTicker = null;
let syncBrainFilesTimer = null;
let revealLoginWindow = null;

let computerManager = null;
let computerOverlay = null;
let voiceBetaManager = null;
let voiceBetaOverlay = null;
let desktopPresence = null;
let awarenessManager = null;
let faceLockManager = null;
let memoryService = null;
let fileMemoryService = null;
let mediaBrowser = null;
let organization; let chatStore = null; let chatSelectionStore = null; let flowHandle = null; let stopChatsWatcher = null; let desktopTextChat = null;
let mobileBridge = null;
let capabilityRegistry = null;
let featureManager = null;
let permissionManager = null;
let privacyShield = null;
let permissionsPanel = null;
let actionHistory = null;
let emergencyStop = null;
let actionHistoryPanel = null;
let previewService = null;
let undoService = null;
let previewUndoPanel = null;
let isolatedSandboxRunner = null;
let autoTester = null;
let sandboxPanel = null;
let updateManager = null;
let updateManagerPanel = null;
let skydiveDriveManager = null;
let skydiveController = null;
let skydivePanel = null;
let skydiveFloatingBar = null;
let pluginPanel = null;
let pluginRegistry = null;

function openLegacyFeaturesDialog() {
  if (!systemHealth?.can('dashboard')) return;
  const inventory = require('./services/feature-inventory')();
  const status = [
    'Voice engine ' + (voiceBetaManager?.getStatus?.()?.running ? 'running' : 'idle'),
    'Memory ' + (memoryService?.ready ? 'ready' : 'not ready'),
    'Mobile Bridge ' + (mobileBridge?.enabled ? 'enabled' : 'off'),
  ];
  dialog.showMessageBox({
    type: 'info',
    title: 'Jasmine Features',
    message: 'Jasmine ' + app.getVersion(),
    detail: status.join('   •   ') + '\n\n' + inventory,
    buttons: ['Close'],
  }).catch(() => {});
}
let googleAuth = null;
let loginWindow = null;
let mainAppLoaded = false;
let localUpdater = null;
let systemHealth = null;
function healthAction(action) {
  if (!systemHealth?.can(action)) return;
  Promise.resolve().then(() => systemHealth[action === 'dashboard' ? 'open' : action]()).catch(() => {
    if (systemHealth?.can(action)) dialog.showErrorBox('Jasmine Health', 'Action unavailable. Check backup status, free disk space and memory health. Live data was not replaced.');
  });
}
let reminderService = null;
let appTray = null;
let hideToTrayOnClose = false;
let isSyncingMemoryFiles = false;

const jasmineLoginItem = { path: process.execPath, args: ['--hidden'] };

function refreshTrayMenu() {
  if (!appTray || appTray.isDestroyed?.()) return;
  try {
    const win = getMainWindow();
    const pendingReminders = reminderService ? reminderService.list().reminders.length : 0;
    const isSignedIn = Boolean(googleAuth?.isSignedIn?.());
    const isFaceLocked = Boolean(faceLockManager?.isLocked?.());
    const canControlApp = isSignedIn && !isFaceLocked;
    const vbConfig = voiceBetaManager?.getConfig?.();
    const screenControlOn = Boolean(vbConfig?.screen?.chosen);
    const liveWatchOn = Boolean(vbConfig?.liveScreenWatch);
    const canStartAtLogin = process.platform === 'win32' && app.isPackaged;
    const menu = Menu.buildFromTemplate([
      {
        label: !isSignedIn ? 'Sign In to Jasmine AI' : (win && win.isVisible() ? 'Hide Jasmine AI' : 'Show Jasmine AI'),
        click: () => {
          if (!googleAuth?.isSignedIn?.()) {
            try { revealLoginWindow?.(); } catch {}
            return;
          }
          if (!win || win.isDestroyed()) return;
          if (win.isVisible()) win.hide();
          else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
        },
      },
      {
        label: 'Activate Voice (Ctrl+Shift+J)',
        enabled: canControlApp,
        click: () => {
          if (!googleAuth?.isSignedIn?.()) {
            try { revealLoginWindow?.(); } catch {}
            return;
          }
          if (faceLockManager?.isLocked?.()) return;
          if (win && !win.isDestroyed()) {
            if (win.isMinimized()) win.restore();
            win.show();
            win.focus();
            safeSend(win, 'wake-word-detected', { type: 'WAKE_WORD', text: 'shortcut', command: '' });
          }
        },
      },
      { type: 'separator' },
      {
        label: `Pending Reminders (${pendingReminders})`,
        enabled: false,
      },
      {
        label: 'Screen Control (Visual Click & Type)',
        type: 'checkbox',
        enabled: canControlApp,
        checked: screenControlOn,
        click: (item) => {
          if (!googleAuth?.isSignedIn?.() || faceLockManager?.isLocked?.()) return;
          try { voiceBetaManager?.saveConfig?.({ screen: item.checked ? 'claude' : 'off' }); } catch {}
          refreshTrayMenu();
        },
      },
      {
        label: 'Live Screen Watch (Co-Pilot Vision)',
        type: 'checkbox',
        enabled: canControlApp,
        checked: liveWatchOn,
        click: (item) => {
          if (!googleAuth?.isSignedIn?.() || faceLockManager?.isLocked?.()) return;
          try { voiceBetaManager?.saveConfig?.({ liveScreenWatch: Boolean(item.checked) }); } catch {}
          refreshTrayMenu();
        },
      },
      {
        label: 'Mobile Bridge Enabled',
        type: 'checkbox',
        enabled: canControlApp,
        checked: Boolean(mobileBridge?.enabled),
        click: async (item) => {
          if (!googleAuth?.isSignedIn?.() || faceLockManager?.isLocked?.()) return;
          try { await mobileBridge?.setEnabled(item.checked); } catch {}
          refreshTrayMenu();
        },
      },
      {
        label: 'Send File to Phone...',
        enabled: canControlApp && Boolean(mobileBridge?.enabled),
        click: async () => {
          if (!googleAuth?.isSignedIn?.() || faceLockManager?.isLocked?.()) return;
          try {
            const win = getMainWindow();
            const picked = await dialog.showOpenDialog(win || undefined, {
              title: 'Send File to Mobile Phone',
              properties: ['openFile'],
            });
            if (!googleAuth?.isSignedIn?.() || faceLockManager?.isLocked?.()) return;
            if (!picked.canceled && picked.filePaths?.[0]) {
              await mobileBridge?.sendFileToMobile?.(picked.filePaths[0]);
            }
          } catch {}
        },
      },
      {
        label: 'Keep Running in Tray on Close',
        type: 'checkbox',
        checked: hideToTrayOnClose,
        click: (item) => {
          hideToTrayOnClose = Boolean(item.checked);
          try {
            writeJsonAtomic(path.join(app.getPath('userData'), 'tray_settings.json'), { hideToTrayOnClose, updatedAt: Date.now() });
          } catch {}
          refreshTrayMenu();
        },
      },
      ...(canStartAtLogin ? [{
        label: 'Start Jasmine at Windows sign-in',
        type: 'checkbox',
        checked: app.getLoginItemSettings(jasmineLoginItem).openAtLogin,
        click: (item) => {
          try {
            app.setLoginItemSettings({ ...jasmineLoginItem, openAtLogin: item.checked });
          } catch (err) {
            console.warn('[Jasmine] Could not change start at sign-in:', err.message);
          }
          refreshTrayMenu();
        },
      }] : []),
      ...(googleAuth?.isSignedIn?.() ? [
        { label: `Google: ${googleAuth.getOwnerEmail()}`, enabled: false },
        {
          label: 'Sign Out (Google)',
          click: () => {
            try { googleAuth?.signOut?.(); } catch {}
          },
        },
        { type: 'separator' },
      ] : []),
      ...(systemHealth && googleAuth?.isSignedIn?.() ? [{
        label: 'Document Tools  •  Crop & Resize',
        click: () => healthAction('documents'),
      }, {
        label: 'Jasmine Features & Status',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          if (featureManager) {
            featureManager.open();
            return;
          }
          openLegacyFeaturesDialog();
        },
      }, ...(featureManager && !featureManager.isUiEnabled() ? [{
        label: 'Enable Live Feature Manager',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          featureManager?.setUiEnabled?.(true);
          refreshTrayMenu();
          featureManager?.open?.();
        },
      }] : []), ...(permissionsPanel ? [{
        label: 'Permissions & Privacy Shield',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          permissionsPanel?.open?.();
        },
      }] : []), ...(permissionsPanel && !permissionsPanel.isUiEnabled() ? [{
        label: 'Enable Live Permissions Panel',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          permissionsPanel?.setUiEnabled?.(true);
          refreshTrayMenu();
          permissionsPanel?.open?.();
        },
      }] : []), ...(emergencyStop ? [{
        label: '🛑 Emergency Stop All Work',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          emergencyStop?.trigger?.({ reason: 'tray_emergency_stop', source: 'desktop' }).catch(() => {});
        },
      }] : []), ...(actionHistoryPanel ? [{
        label: 'Action History & Emergency Stop',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          actionHistoryPanel?.open?.();
        },
      }] : []), ...(actionHistoryPanel && !actionHistoryPanel.isUiEnabled() ? [{
        label: 'Enable Live Action History Panel',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          actionHistoryPanel?.setUiEnabled?.(true);
          refreshTrayMenu();
          actionHistoryPanel?.open?.();
        },
      }] : []), ...(previewUndoPanel ? [{
        label: 'Preview Mode & Universal Undo',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          previewUndoPanel?.open?.();
        },
      }] : []), ...(previewUndoPanel && !previewUndoPanel.isUiEnabled() ? [{
        label: 'Enable Live Preview & Undo Panel',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          previewUndoPanel?.setUiEnabled?.(true);
          refreshTrayMenu();
          previewUndoPanel?.open?.();
        },
      }] : []), ...(sandboxPanel ? [{
        label: 'Sandbox & Automatic Testing',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          sandboxPanel?.open?.();
        },
      }] : []), ...(sandboxPanel && !sandboxPanel.isUiEnabled() ? [{
        label: 'Enable Live Sandbox Panel',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          sandboxPanel?.setUiEnabled?.(true);
          refreshTrayMenu();
          sandboxPanel?.open?.();
        },
      }] : []), ...(pluginPanel ? [{
        label: 'Tool Manager && Personal Plugin Store',
        click: () => pluginPanel?.open(),
      }] : []), ...(updateManagerPanel ? [{
        label: 'Update Manager',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          updateManagerPanel?.open?.();
        },
      }] : []), ...(updateManagerPanel && !updateManagerPanel.isUiEnabled() ? [{
        label: 'Enable Live Update Manager Panel',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          updateManagerPanel?.setUiEnabled?.(true);
          refreshTrayMenu();
          updateManagerPanel?.open?.();
        },
      }] : []), ...(skydiveFloatingBar ? [{
        label: '✨ Skydive Floating Bar (Ctrl+Shift+Space)',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          skydiveFloatingBar?.toggle?.();
        },
      }] : []), ...(skydivePanel ? [{
        label: 'Skydive Companion (Guide & Control)',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          skydivePanel?.open?.();
        },
      }] : []), ...(skydivePanel && !skydivePanel.isUiEnabled() ? [{
        label: 'Enable Live Skydive Panel',
        click: () => {
          if (!systemHealth?.can('dashboard')) return;
          skydivePanel?.setUiEnabled?.(true);
          refreshTrayMenu();
          skydivePanel?.open?.();
        },
      }] : []), {
        label: 'System Health & Backup',
        submenu: [
          { label: 'Open health dashboard', click: () => healthAction('dashboard') },
          { label: 'Jasmine Studio…', click: () => healthAction('studio') },
          { label: 'Automatic recovery…', click: () => healthAction('repairs') },
          { label: 'Review new memories…', click: () => healthAction('review') },
          { label: 'Memory controls…', click: () => healthAction('privacy') },
          { label: 'Create encrypted backup', click: () => healthAction('manual') },
          { label: 'Export latest recovery copy…', click: () => healthAction('recover') },
        ],
      }] : []),
      {
        label: 'Check for Updates',
        enabled: isSignedIn,
        click: () => {
          if (!googleAuth?.isSignedIn?.()) {
            try { revealLoginWindow?.(); } catch {}
            return;
          }
          if (win && !win.isDestroyed()) { win.show(); win.focus(); }
          localUpdater?.checkForUpdates?.({ reason: 'manual' }).catch(() => {});
        },
      },
      { type: 'separator' },
      {
        label: 'Quit Jasmine AI',
        click: async () => {
          isQuitting = true;
          await performTeardown();
          app.exit(0);
        },
      },
    ]);
    appTray.setContextMenu(menu);
  } catch {}
}

function getMediaDir() {
  const packaged = process.resourcesPath ? path.join(process.resourcesPath, 'videos') : null;
  if (packaged && fs.existsSync(packaged)) return packaged;
  const distVideos = path.join(__dirname, '..', 'dist', 'videos');
  if (fs.existsSync(distVideos)) return distVideos;
  return path.join(__dirname, '..', 'public', 'videos');
}

function getAppIconPath() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'public', 'jasmine.ico') : null,
    process.resourcesPath ? path.join(process.resourcesPath, 'public', 'logo.png') : null,
    path.join(__dirname, '..', 'dist', 'logo.png'),
    path.join(__dirname, '..', '..', 'public', 'jasmine.ico'),
    path.join(__dirname, '..', '..', 'public', 'logo.png'),
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const txt = fs.readFileSync(filePath, 'utf8');
    if (!txt || !txt.trim()) return fallback;
    return JSON.parse(txt);
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, value) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function resolveWakeWordPython() {
  if (process.platform !== 'win32') return 'python3';
  const res = process.resourcesPath || path.join(__dirname, '..', '..');
  const candidates = [
    path.join(res, 'python-embedded', 'python.exe'),
    path.join(res, 'python-runtime', 'python', 'python.exe'),
    path.join(res, 'voice-runtime', 'venv', 'Scripts', 'python.exe'),
    path.join(res, 'computer-runtime', 'venv', 'Scripts', 'python.exe'),
    'python',
  ];
  for (const c of candidates) {
    if (c === 'python' || fs.existsSync(c)) return c;
  }
  return null;
}

function resolveWakeWordScript() {
  const res = process.resourcesPath || path.join(__dirname, '..', '..');
  const candidates = [
    path.join(res, 'wake_word_bg.py'),
    path.join(__dirname, '..', '..', 'wake_word_bg.py'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const DEFAULT_PRODUCTION_PORT = Number(process.env.JASMINE_SERVER_PORT) || 47921;
let wakeWordRestartTimer = null;
let wakeWordCrashCount = 0;
let wakeWordPausedForVoice = false;

function stopWakeWordDetector({ preservePaused = false } = {}) {
  if (wakeWordRestartTimer) {
    clearTimeout(wakeWordRestartTimer);
    wakeWordRestartTimer = null;
  }
  if (!preservePaused) wakeWordPausedForVoice = false;
  if (!wakeWordChild) return;
  const child = wakeWordChild;
  wakeWordChild = null;
  child.__manualStop = true;
  if (process.platform === 'win32' && child.pid) {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      killer.on('error', () => {});
    } catch {}
  }
  try {
    child.kill();
  } catch {}
}

function pauseWakeWordForVoice() {
  wakeWordPausedForVoice = true;
  stopWakeWordDetector({ preservePaused: true });
}

function resumeWakeWordIfEnabled() {
  wakeWordPausedForVoice = false;
  if (isQuitting || faceLockManager?.isLocked?.() || (googleAuth && !googleAuth.isSignedIn())) return;
  try {
    const userDataDir = app.getPath('userData');
    const wakeCfg = readJsonSafe(path.join(userDataDir, 'wake_word_settings.json'), { enabled: false, name: 'Jasmine' });
    if (wakeCfg.enabled) startWakeWordDetector(wakeCfg.name, wakeCfg.deviceIndex ?? null, Boolean(wakeCfg.cloudStt));
  } catch {}
}

function startWakeWordDetector(characterName, deviceIndex = undefined, cloudStt = undefined) {
  if (isQuitting || wakeWordPausedForVoice || faceLockManager?.isLocked?.() || (googleAuth && !googleAuth.isSignedIn())) {
    return { ok: false, reason: 'paused' };
  }
  stopWakeWordDetector({ preservePaused: true });
  let savedWakeCfg = null;
  if (deviceIndex === undefined || cloudStt === undefined) {
    try {
      savedWakeCfg = readJsonSafe(path.join(app.getPath('userData'), 'wake_word_settings.json'), {});
    } catch {
      savedWakeCfg = {};
    }
  }
  const effectiveDeviceIndex = deviceIndex !== undefined ? deviceIndex : (savedWakeCfg?.deviceIndex ?? null);
  const effectiveCloudStt = cloudStt !== undefined ? Boolean(cloudStt) : Boolean(savedWakeCfg?.cloudStt);
  const script = resolveWakeWordScript();
  const python = resolveWakeWordPython();
  if (!script || !python) return { ok: false, reason: 'missing_runtime' };
  const args = [script, effectiveCloudStt ? '--online' : '--offline'];
  const name = String(characterName || '').trim();
  if (name) args.push('--name', name);
  if (effectiveDeviceIndex !== null && effectiveDeviceIndex !== undefined && Number.isInteger(Number(effectiveDeviceIndex))) {
    args.push('--device-index', String(effectiveDeviceIndex));
  }
  const startedAt = Date.now();
  try {
    const child = spawn(python, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
    });
    wakeWordChild = child;
    child.on('error', (spawnErr) => {
      if (wakeWordChild === child) wakeWordChild = null;
      console.warn('[WakeWord] Spawn error:', spawnErr?.message || spawnErr);
    });
    let buf = '';
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.type === 'WAKE_WORD') {
            safeSend(getMainWindow(), 'wake-word-detected', msg);
          } else if (msg.type === 'ERROR') {
            console.warn('[WakeWord]', msg.msg || line);
            safeSend(getMainWindow(), 'wake-word-status', msg);
          } else if (msg.type === 'INFO') {
            wakeWordCrashCount = 0;
          }
        } catch {}
      }
    });
    child.stderr.on('data', (d) => {
      const text = d.toString('utf8').trim();
      if (text) console.warn('[WakeWord]', text);
    });
    child.on('exit', (code) => {
      if (wakeWordChild === child) wakeWordChild = null;
      if (child.__manualStop || isQuitting || wakeWordPausedForVoice) return;
      if (Date.now() - startedAt > 30000) wakeWordCrashCount = 0;
      if (code && code !== 0 && wakeWordCrashCount < 4) {
        wakeWordCrashCount += 1;
        const delayMs = wakeWordCrashCount * 10000;
        console.warn(`[WakeWord] Exited with code ${code}; retrying in ${delayMs / 1000}s.`);
        wakeWordRestartTimer = setTimeout(() => {
          wakeWordRestartTimer = null;
          resumeWakeWordIfEnabled();
        }, delayMs);
        wakeWordRestartTimer.unref?.();
      }
    });
    return { ok: true };
  } catch (err) {
    console.warn('[WakeWord] Failed to spawn:', err.message);
    return { ok: false, reason: err.message };
  }
}

// ── Single Instance Lock ─────────────────────────────────────────────────────
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  // Never proceed to app.whenReady() on duplicate launches: avoids EADDRINUSE, ERR_FAILED (-2), and GPUCache races.
  try {
    app.exit(0);
  } catch {}
} else {
  app.on('second-instance', () => {
    try {
      if (googleAuth && !googleAuth.isSignedIn()) {
        revealLoginWindow?.();
        return;
      }
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
    } catch (err) {
      console.error('[Instance] Could not reveal the existing window:', err.message);
    }
  });
}

// ── Media Protocol ───────────────────────────────────────────────────────────
function registerMediaProtocol() {
  try {
    protocol.handle('jasmine-media', async (request) => {
      try {
        const url = new URL(request.url);
        const mediaDir = path.resolve(getMediaDir());
        const fileName = path.basename(decodeURIComponent(url.pathname || ''));
        if (!fileName) return new Response('Not found', { status: 404 });
        const fullPath = path.resolve(path.join(mediaDir, fileName));
        if (!isPathWithin(mediaDir, fullPath)) return new Response('Forbidden', { status: 403 });
        const stat = await fs.promises.stat(fullPath).catch(() => null);
        if (!stat || !stat.isFile()) return new Response('Not found', { status: 404 });

        const ext = path.extname(fullPath).toLowerCase();
        const contentType =
          ext === '.mp4' ? 'video/mp4'
          : ext === '.webm' ? 'video/webm'
          : ext === '.mp3' ? 'audio/mpeg'
          : ext === '.wav' ? 'audio/wav'
          : ext === '.png' ? 'image/png'
          : 'application/octet-stream';

        const rangeHeader = request.headers.get('range');
        if (rangeHeader) {
          const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
          const start = match && match[1] ? Number(match[1]) : 0;
          const end = match && match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
          if (start >= stat.size || start > end) {
            return new Response('Range Not Satisfiable', {
              status: 416,
              headers: { 'Content-Range': `bytes */${stat.size}` },
            });
          }
          const stream = fs.createReadStream(fullPath, { start, end });
          return new Response(stream, {
            status: 206,
            headers: {
              'Content-Type': contentType,
              'Content-Length': String(end - start + 1),
              'Content-Range': `bytes ${start}-${end}/${stat.size}`,
              'Accept-Ranges': 'bytes',
              'Cache-Control': 'no-cache',
            },
          });
        }

        const stream = fs.createReadStream(fullPath);
        return new Response(stream, {
          status: 200,
          headers: {
            'Content-Type': contentType,
            'Content-Length': String(stat.size),
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-cache',
          },
        });
      } catch (err) {
        console.error('[Media] Failed to serve:', err.message);
        return new Response('Media unavailable', { status: 500 });
      }
    });
    console.log('[Media] jasmine-media:// protocol registered.');
  } catch (err) {
    console.warn('[Media] Protocol registration failed, falling back to HTTP:', err.message);
  }
}

const INTERNAL_CONTROL_TOKEN = crypto.randomBytes(24).toString('hex');

function scheduleAppRestart({ delayMs = 350 } = {}) {
  if (isQuitting) return false;
  const waitMs = Math.max(100, Math.min(3000, Number(delayMs) || 350));
  const timer = setTimeout(async () => {
    if (isQuitting) return;
    isQuitting = true;
    console.log('[Main] Restart requested — shutting down services and relaunching...');
    try {
      await Promise.race([
        showClosingOverlay(mainWindow),
        new Promise((r) => setTimeout(r, 400)),
      ]);
    } catch {}
    await performTeardown();
    try {
      app.releaseSingleInstanceLock();
    } catch {}
    app.relaunch();
    app.exit(0);
  }, waitMs);
  timer.unref?.();
  return true;
}

// ── Static Production Server ─────────────────────────────────────────────────
function startProductionServer() {
  return new Promise((resolve, reject) => {
    const distPath = path.join(__dirname, '..', 'dist');
    const handler = createStaticHandler({ distPath, getMediaDir });
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const urlPath = reqUrl.pathname;
        const isInternal = (req.method === 'POST' && urlPath === '/__jasmine_internal/restart')
          || (req.method === 'GET' && urlPath === '/__jasmine_internal/live-context')
          || (req.method === 'GET' && urlPath === '/__jasmine_internal/memory-hint')
          || (req.method === 'POST' && urlPath === '/__jasmine_internal/read-pdf')
          || (req.method === 'POST' && urlPath === '/__jasmine_internal/mobile-find-files')
          || (req.method === 'POST' && urlPath === '/__jasmine_internal/mobile-send-file');
        if (isInternal) {
          const token = String(req.headers['x-jasmine-control-token'] || '');
          const a = Buffer.from(token, 'utf8');
          const b = Buffer.from(INTERNAL_CONTROL_TOKEN, 'utf8');
          if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end('{"ok":false,"error":"forbidden"}');
            return;
          }
          if (faceLockManager?.isLocked?.() || (googleAuth && !googleAuth.isSignedIn())) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end('{"ok":false,"error":"Jasmine is locked or signed out."}');
            return;
          }
          const readPostJson = () => new Promise((resolveBody, rejectBody) => {
            let total = 0;
            const chunks = [];
            req.on('data', (chunk) => {
              total += chunk.length;
              if (total > 256 * 1024) {
                rejectBody(new Error('Body too large'));
                req.destroy();
                return;
              }
              chunks.push(chunk);
            });
            req.on('end', () => {
              try {
                const raw = Buffer.concat(chunks).toString('utf8').trim();
                resolveBody(raw ? JSON.parse(raw) : {});
              } catch {
                rejectBody(new Error('Invalid JSON'));
              }
            });
            req.on('error', rejectBody);
          });
          const findPcFiles = async ({ query = '', dir = '', limit = 20 } = {}) => {
            const { isSensitiveOrSystemPath } = require('./services/command-safety');
            const needle = String(query || '').trim().toLowerCase();
            const maxItems = Math.max(1, Math.min(40, Number(limit) || 20));
            const tokens = needle.split(/\s+/).filter(Boolean);
            const appDataGuardDirs = [app.getPath('userData'), path.join(app.getPath('appData'), 'Jasmine AI')];
            const roots = [];
            const customDir = String(dir || '').trim();
            if (customDir) {
              if (!fs.existsSync(customDir) || isSensitiveOrSystemPath(customDir, appDataGuardDirs)) return [];
              roots.push(path.resolve(customDir));
            } else {
              for (const k of ['desktop', 'documents', 'downloads', 'pictures', 'videos', 'music']) {
                try {
                  const p = app.getPath(k);
                  if (p && fs.existsSync(p) && !roots.includes(p)) roots.push(p);
                } catch {}
              }
            }
            const found = [];
            const skipDirs = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', '$recycle.bin', 'system volume information', 'appdata', 'windows', 'program files', 'program files (x86)']);
            const walk = (curr, depth) => {
              if (depth > 4 || found.length >= 250) return;
              let entries;
              try { entries = fs.readdirSync(curr, { withFileTypes: true }); } catch { return; }
              for (const ent of entries) {
                const name = ent.name;
                if (!name || name.startsWith('.')) continue;
                const full = path.join(curr, name);
                if (ent.isDirectory()) {
                  if (!skipDirs.has(name.toLowerCase())) walk(full, depth + 1);
                  continue;
                }
                if (!ent.isFile()) continue;
                const low = name.toLowerCase();
                if (tokens.length && !tokens.every((t) => low.includes(t) || full.toLowerCase().includes(t))) continue;
                try {
                  const st = fs.statSync(full);
                  found.push({ name, path: full, size: st.size, mtime: st.mtimeMs });
                } catch {}
              }
            };
            for (const r of roots) walk(r, 0);
            found.sort((a, b) => b.mtime - a.mtime);
            return found.slice(0, maxItems);
          };

          if (urlPath === '/__jasmine_internal/restart') {
            const restarting = scheduleAppRestart({ delayMs: 450 });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, restarting }));
            return;
          }
          if (urlPath === '/__jasmine_internal/read-pdf') {
            Promise.resolve().then(async () => {
              const body = await readPostJson();
              const filePath = String(body.filePath || body.path || '').trim();
              const { isSensitiveOrSystemPath } = require('./services/command-safety');
              const guardErr = filePath ? isSensitiveOrSystemPath(filePath, [app.getPath('userData'), path.join(app.getPath('appData'), 'Jasmine AI')], { allowUserAttachments: true }) : 'PDF path is required.';
              if (guardErr) {
                res.writeHead(403, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: guardErr }));
                return;
              }
              if (!fs.existsSync(filePath)) {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: `PDF file not found: ${filePath}` }));
                return;
              }
              const stat = fs.statSync(filePath);
              if (typeof stat.isFile === 'function' && !stat.isFile()) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: 'Target path is not a regular file.' }));
                return;
              }
              if (stat.size > 35 * 1024 * 1024) {
                res.writeHead(413, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: 'PDF exceeds 35 MB size limit.' }));
                return;
              }
              const { PDFParse } = require('pdf-parse');
              const buf = fs.readFileSync(filePath);
              const documentId = crypto.createHash('sha256').update(buf).digest('hex');
              const offset = Number(body.offset ?? 0);
              if (!Number.isSafeInteger(offset) || offset < 0 || (offset > 0 && body.documentId !== documentId)) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: 'Invalid position or PDF changed. Restart from offset 0.' }));
                return;
              }
              const parser = new PDFParse({ data: buf });
              let data;
              try {
                data = await parser.getText();
              } finally {
                try { await parser.destroy(); } catch {}
              }
              const maxChars = Math.max(2000, Math.min(80000, Number(body.maxChars) || 48000));
              const fullText = String(data?.text || '').trim();
              if (offset && (offset >= fullText.length || /[\uDC00-\uDFFF]/.test(fullText[offset]))) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: 'Invalid PDF continuation offset.' }));
                return;
              }
              let end = Math.min(offset + Math.floor(maxChars), fullText.length);
              if (end < fullText.length && /[\uD800-\uDBFF]/.test(fullText[end - 1])) end--;
              const truncated = end < fullText.length;
              const pagesWithoutText = Array.isArray(data?.pages)
                ? data.pages.flatMap((p, i) => String(p?.text || '').trim() ? [] : [i + 1]) : [];
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({
                ok: true,
                path: filePath,
                pages: Number(data?.total || 0),
                documentId, offset, nextOffset: truncated ? end : null, totalChars: fullText.length,
                truncated, pagesWithoutText,
                warning: !fullText || pagesWithoutText.length ? 'Some pages have no selectable text. Check for scans before claiming full coverage.' : undefined,
                text: fullText.slice(offset, end),
              }));
            }).catch((err) => {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: false, error: err?.message || 'PDF read failed' }));
            });
            return;
          }
          if (urlPath === '/__jasmine_internal/mobile-find-files') {
            Promise.resolve().then(async () => {
              const body = await readPostJson();
              const files = await findPcFiles({ query: body.query, dir: body.dir, limit: body.limit });
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: true, files }));
            }).catch((err) => {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: false, error: err?.message || 'File search failed' }));
            });
            return;
          }
          if (urlPath === '/__jasmine_internal/mobile-send-file') {
            Promise.resolve().then(async () => {
              const body = await readPostJson();
              let targetPath = String(body.filePath || body.path || '').trim();
              if (!targetPath && String(body.query || '').trim()) {
                const matches = await findPcFiles({ query: body.query, dir: body.dir, limit: 5 });
                if (!matches.length) {
                  res.writeHead(404, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ ok: false, error: `No matching file found on PC for "${body.query}".` }));
                  return;
                }
                if (matches.length > 1) {
                  res.writeHead(200, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ ok: false, needsSelection: true, files: matches,
                    error: 'Ask the user which file to send, then retry with the chosen filePath.' }));
                  return;
                }
                targetPath = matches[0].path;
              }
              if (!targetPath || !mobileBridge) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: mobileBridge ? 'filePath or query is required.' : 'Mobile Bridge unavailable.' }));
                return;
              }
              const out = await mobileBridge.sendFileToMobile(targetPath, String(body.note || '').trim());
              res.writeHead(out?.ok ? 200 : 400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(out || { ok: false, error: 'Failed to send file to mobile.' }));
            }).catch((err) => {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: false, error: err?.message || 'Send file failed' }));
            });
            return;
          }
          if (urlPath === '/__jasmine_internal/memory-hint') {
            const q = String(reqUrl.searchParams.get('q') || '').trim().slice(0, 320);
            const charId = String(reqUrl.searchParams.get('character') || '').trim() || null;
            let payload = { ok: true, status: 'NONE', text: '' };
            try {
              if (q && memoryService && typeof memoryService.recall === 'function') {
                const hit = memoryService.recall({ query: q, characterId: charId, mind: 'voice', forPrompt: true, k: 1 });
                const strong = hit?.ok && hit.status === 'FOUND' && hit.items?.[0]?.strong;
                if (strong && hit.text) {
                  const lines = String(hit.text)
                    .split('\n')
                    .filter((ln) => ln.startsWith('- '))
                    .slice(0, 3)
                    .join(' | ');
                  if (lines) {
                    let clipped = lines;
                    if (clipped.length > 420) {
                      const cutAt = clipped.lastIndexOf(' ', 419);
                      clipped = (cutAt > 240 ? clipped.slice(0, cutAt) : clipped.slice(0, 419)).trimEnd() + '…';
                    }
                    payload = { ok: true, status: hit.status, text: clipped };
                  }
                }
              }
            } catch {}
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(payload));
            return;
          }
          Promise.resolve(
            awarenessManager?.getLiveContext?.({ includeFrame: reqUrl.searchParams.get('frame') === '1' })
          ).then((ctx) => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(ctx || { ok: false, error: 'unavailable' }));
          }).catch((err) => {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: err?.message || 'live_context_failed' }));
          });
          return;
        }
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err?.message || 'restart_failed' }));
        return;
      }
      return handler(req, res);
    });
    let fellBack = false;

    const onError = (err) => {
      if (err && (err.code === 'EADDRINUSE' || err.code === 'EACCES') && !fellBack) {
        fellBack = true;
        console.warn(`[Main] Preferred port ${DEFAULT_PRODUCTION_PORT} unavailable (${err.code}); falling back to random port.`);
        server.listen(0, '127.0.0.1');
        return;
      }
      reject(err);
    };

    server.on('error', onError);
    server.once('listening', () => {
      server.off('error', onError);
      server.on('error', (err) => console.error('[Main] Production server error:', err));
      httpServer = server;
      serverPort = server.address().port;
      console.log(`[Main] Production server running at http://127.0.0.1:${serverPort}`);
      resolve(serverPort);
    });
    server.listen(DEFAULT_PRODUCTION_PORT, '127.0.0.1');
  });
}

function getAppPageUrl(queryString = '') {
  const base = process.env.NODE_ENV === 'development'
    ? 'http://localhost:5173'
    : `http://127.0.0.1:${serverPort}`;
  return queryString ? `${base}/index.html${queryString.startsWith('?') ? queryString : `?${queryString}`}` : `${base}/index.html`;
}

async function loadWindowUrlSafe(win, url, label = 'window') {
  if (!win || win.isDestroyed() || isQuitting) return false;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (!win || win.isDestroyed() || isQuitting) return false;
    try {
      await win.loadURL(url);
      return true;
    } catch (err) {
      const msg = String(err?.message || err || '');
      if (isQuitting || win.isDestroyed() || /ERR_ABORTED/i.test(msg)) return false;
      if (attempt < 2) {
        console.warn(`[Main] ${label} load failed (${msg}); retrying once...`);
        await new Promise((r) => setTimeout(r, 350));
      } else {
        console.error(`[Main] ${label} failed to load ${url}:`, msg);
        return false;
      }
    }
  }
  return false;
}

// ── Window Guards ────────────────────────────────────────────────────────────
function attachWindowSecurity(win) {
  const wc = win.webContents;
  wc.on('will-frame-navigate', (event) => {
    if (shouldBlockFrameNavigation(event)) event.preventDefault();
  });
  wc.on('will-navigate', (event, targetUrl) => {
    if (isLocalAppUrl(targetUrl)) return;
    event.preventDefault();
    if (!isBlockedUrl(targetUrl) && /^https?:/i.test(targetUrl)) {
      shell.openExternal(targetUrl).catch(() => {});
    }
  });
  wc.setWindowOpenHandler(({ url }) => {
    if (isLocalAppUrl(url)) return { action: 'allow' };
    if (!isBlockedUrl(url) && /^https?:/i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });
  wc.on('context-menu', (_event, params) => {
    const menuTemplate = [];
    if (params.isEditable) {
      menuTemplate.push(
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', enabled: params.editFlags.canSelectAll },
      );
    } else if (params.selectionText) {
      menuTemplate.push({ role: 'copy', enabled: params.editFlags.canCopy });
    }
    if (menuTemplate.length) {
      Menu.buildFromTemplate(menuTemplate).popup({ window: win });
    }
  });
  wc.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && ((input.control && input.shift && input.key.toLowerCase() === 'i') || input.key === 'F12')) {
      if (app.isPackaged || faceLockManager?.isLocked?.()) {
        event.preventDefault();
        return;
      }
      wc.toggleDevTools();
    }
  });
}

// ── All Remaining IPC Handlers ───────────────────────────────────────────────
function registerMainIpcHandlers(paths) {
  const userDataDir = app.getPath('userData');
  const readKeyRaw = (filePath, fields) => keyStore.readKey(filePath, fields);
  const saveKeyHandler = (filePath, primaryField, mirrorField, afterSave) => async (_event, key) => {
    try {
      const cleanVal = String(key || '').trim();
      const patch = { [primaryField]: cleanVal };
      if (mirrorField) patch[mirrorField] = cleanVal;
      keyStore.writeKeys(filePath, patch);
      if (typeof afterSave === 'function') await afterSave(cleanVal);
      return true;
    } catch (err) {
      console.error(`[Keys] Failed saving ${primaryField}:`, err.message);
      return false;
    }
  };

  // License & local auth (100% local private lifetime mode)
  ipcMain.handle('access-check', async () => LOCAL_LICENSE_ENVELOPE);
  ipcMain.handle('access-get-envelope', async () => LOCAL_LICENSE_ENVELOPE);
  ipcMain.on('license-passed', () => {});
  const getActiveDesktopUser = () => {
    const acc = googleAuth?.getAccount?.();
    if (!acc) return LOCAL_USER;
    return {
      ...LOCAL_USER,
      id: acc.sub || LOCAL_USER.id,
      email: acc.email,
      name: acc.name || acc.email,
      full_name: acc.name || acc.email,
      avatar_url: acc.picture || null,
    };
  };
  ipcMain.handle('auth-get-stored', async () => getActiveDesktopUser());
  ipcMain.handle('auth-get-profile', async () => getActiveDesktopUser());
  ipcMain.handle('get-stored-user', async () => getActiveDesktopUser());
  ipcMain.handle('auth-save', async () => ({ success: true, user: getActiveDesktopUser() }));
  ipcMain.handle('auth-delete', async () => {
    try { googleAuth?.signOut?.(); } catch {}
    return { success: true };
  });
  ipcMain.handle('auth-logout-device', async () => {
    try { googleAuth?.signOut?.(); } catch {}
    return { success: true };
  });
  ipcMain.handle('auth-start-callback-server', async () => ({ success: false, disabled: true }));
  ipcMain.handle('auth-stop-callback-server', async () => ({ success: true }));

  const encodeLocalJwt = (acc) => {
    const email = String(acc?.email || 'local@jasmine.app').trim().toLowerCase();
    const sub = String(acc?.sub || email).trim();
    const nowSec = Math.floor(Date.now() / 1000);
    const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const pay = Buffer.from(JSON.stringify({
      sub,
      email,
      name: String(acc?.name || email),
      iss: 'jasmine-local',
      iat: nowSec,
      exp: nowSec + 86400,
    })).toString('base64url');
    return `${hdr}.${pay}.local`;
  };

  const localNotesTasks = new LocalNotesTasksStore({
    paths,
    getOwnerEmail: () => googleAuth?.getOwnerEmail?.() || 'local-user',
    onChanged: () => {
      try {
        mobileBridge?.pushToPhones?.({
          type: 'pc_action_result',
          action: 'get_notes_tasks',
          ok: true,
          notes: localNotesTasks.readNotes().slice(0, 40),
          tasks: localNotesTasks.readTasks().slice(0, 40),
        });
      } catch {}
    },
  });

  // Google-signed local auth & bridge-synced Notes / To-Do channels
  ipcMain.handle('jasmine-cloud-token', async () => {
    const acc = googleAuth?.getAccount?.();
    if (!acc || !acc.email) {
      return { success: false, ok: false, signedIn: false, active: false, localOnly: true };
    }
    const token = encodeLocalJwt(acc);
    return {
      success: true,
      ok: true,
      signedIn: true,
      active: true,
      token,
      userId: String(acc.sub || acc.email).trim().toLowerCase(),
      localOnly: true,
    };
  });
  ipcMain.handle('jasmine-cloud-supabase-config', async () => ({
    configured: true,
    url: 'https://local.jasmine.internal',
    anonKey: 'jasmine-local-bridge-sync',
    localOnly: true,
  }));
  ipcMain.handle('jasmine-notes-tasks:query', async (_event, payload) => localNotesTasks.query(payload || {}));
  ipcMain.handle('jasmine-notes-tasks:rpc', async (_event, payload) => localNotesTasks.rpc(payload?.fn, payload?.args || {}));
  ipcMain.handle('jasmine-cloud-device-key-get', async () => ({ ok: false, key: null, localOnly: true }));
  ipcMain.handle('jasmine-cloud-device-key-save', async () => ({ ok: true }));
  ipcMain.handle('jasmine-cloud-device-key-clear', async () => ({ ok: true }));
  ipcMain.handle('subscription-portal', async () => ({ ok: false, error: 'local_only' }));
  ipcMain.handle('polar-checkout', async () => ({ ok: false, error: 'local_only' }));
  ipcMain.handle('plan-menu', async () => ({ ok: false, plans: [], localOnly: true }));
  ipcMain.handle('payment-claim-status', async () => ({ ok: true, status: 'active', localOnly: true }));
  ipcMain.handle('payment-claim-submit', async () => ({ ok: false, error: 'local_only' }));

  // Privacy telemetry / reporting no-ops
  ipcMain.handle('report-character', async () => ({ success: true }));
  ipcMain.handle('save-lead', async () => ({ success: true }));
  ipcMain.handle('found-us:config', async () => ({ enabled: false, ask: false }));
  ipcMain.handle('found-us:save', async () => ({ success: true }));
  ipcMain.handle('support-contact', async () => ({ ok: false, error: 'offline_mode' }));

  // API keys (Windows DPAPI encrypted in userData)
  ipcMain.handle('save-gemini-token', saveKeyHandler(
    paths.getSecretKeyPath(),
    'geminiKey',
    'GEMINI_API_KEY',
    async (cleanVal) => {
      const vbPath = path.join(userDataDir, 'voice_beta.json');
      const vbRes = keyStore.readObjectDetailed(vbPath);
      if (!vbRes.ok) {
        console.warn('[KeyStore] Skipping voice_beta.json sync because existing file is unreadable:', vbRes.reason);
        return;
      }
      const vb = vbRes.data || {};
      vb.keys = vb.keys || {};
      vb.keys.gemini = cleanVal;
      vb.mode = 'custom';
      if (!vb.provider) vb.provider = 'gemini';
      keyStore.writeObject(vbPath, vb);
      if (computerManager) computerManager.configure({ mode: 'byok' });
    },
  ));
  ipcMain.handle('get-gemini-token', async () => (
    readKeyRaw(paths.getSecretKeyPath(), ['geminiKey', 'GEMINI_API_KEY', 'apiKey', 'gemini']).value || ''
  ));
  ipcMain.handle('save-gemini-token-backup', saveKeyHandler(
    paths.getSecretKeyPath(),
    'geminiKeyBackup',
    'GEMINI_API_KEY_BACKUP',
  ));
  ipcMain.handle('get-gemini-token-backup', async () => (
    readKeyRaw(paths.getSecretKeyPath(), ['geminiKeyBackup', 'GEMINI_API_KEY_BACKUP', 'backupKey']).value || ''
  ));
  ipcMain.handle('save-openrouter-token', saveKeyHandler(
    paths.getOpenRouterKeyPath(),
    'openrouterKey',
    'OPENROUTER_API_KEY',
    async (cleanVal) => {
      const vbPath = path.join(userDataDir, 'voice_beta.json');
      const vbRes = keyStore.readObjectDetailed(vbPath);
      if (!vbRes.ok) {
        console.warn('[KeyStore] Skipping voice_beta.json sync because existing file is unreadable:', vbRes.reason);
        return;
      }
      const vb = vbRes.data || {};
      vb.keys = vb.keys || {};
      vb.keys.openrouter = cleanVal;
      vb.mode = 'custom';
      keyStore.writeObject(vbPath, vb);
      if (computerManager) computerManager.configure({ mode: 'byok' });
    },
  ));
  ipcMain.handle('get-openrouter-token', async () => (
    readKeyRaw(paths.getOpenRouterKeyPath(), ['openrouterKey', 'OPENROUTER_API_KEY', 'apiKey', 'openrouter']).value || ''
  ));
  ipcMain.handle('save-openai-token', saveKeyHandler(paths.getOpenAIKeyPath(), 'openaiKey', 'OPENAI_API_KEY'));
  ipcMain.handle('get-openai-token', async () => (
    readKeyRaw(paths.getOpenAIKeyPath(), ['openaiKey', 'OPENAI_API_KEY', 'apiKey']).value || ''
  ));
  ipcMain.handle('save-groq-token', saveKeyHandler(paths.getGroqKeyPath(), 'groqKey', 'GROQ_API_KEY'));
  ipcMain.handle('get-groq-token', async () => (
    readKeyRaw(paths.getGroqKeyPath(), ['groqKey', 'GROQ_API_KEY', 'apiKey']).value || ''
  ));
  ipcMain.handle('register-vertex-token', async (_event, token) => {
    currentVertexToken = token ? String(token).trim() : null;
    return { success: true };
  });

  // Preferences & Config files
  ipcMain.handle('get-app-version', async () => (
    localUpdater ? localUpdater.getCurrentVersion() : getEffectiveAppVersion(app)
  ));
  ipcMain.handle('get-prefer-direct-gemini', async () => {
    const pref = readJsonSafe(paths.getGeminiPreferencePath(), { preferDirect: true });
    return pref.preferDirect !== false;
  });
  ipcMain.handle('save-prefer-direct-gemini', async (_event, val) => {
    writeJsonAtomic(paths.getGeminiPreferencePath(), { preferDirect: Boolean(val), updatedAt: Date.now() });
    return true;
  });
  ipcMain.handle('get-voice-assistant-mode', async () => {
    const v = readJsonSafe(paths.getVoiceAssistantModePath(), { mode: 'custom' });
    return v.mode || 'custom';
  });
  ipcMain.handle('save-voice-assistant-mode', async (_event, mode) => {
    const safeMode = String(mode || 'custom') === 'cloud' ? 'custom' : String(mode || 'custom');
    writeJsonAtomic(paths.getVoiceAssistantModePath(), { mode: safeMode, updatedAt: Date.now() });
    return true;
  });
  ipcMain.handle('get-voice-provider', async () => {
    const v = readJsonSafe(paths.getVoiceProviderPath(), { provider: 'gemini' });
    return v.provider || 'gemini';
  });
  ipcMain.handle('save-voice-provider', async (_event, provider) => {
    writeJsonAtomic(paths.getVoiceProviderPath(), { provider: String(provider || 'gemini'), updatedAt: Date.now() });
    return true;
  });
  ipcMain.handle('get-sub-agent-config', async () => (
    readJsonSafe(path.join(userDataDir, 'sub_agent_config.json'), { enabled: false, modelId: '' })
  ));
  ipcMain.handle('save-sub-agent-config', async (_event, cfg) => {
    writeJsonAtomic(path.join(userDataDir, 'sub_agent_config.json'), {
      enabled: Boolean(cfg?.enabled),
      modelId: String(cfg?.modelId || ''),
      updatedAt: Date.now(),
    });
    return true;
  });
  ipcMain.handle('get-custom-models', async () => (
    readJsonSafe(paths.getCustomModelsPath(), { openRouter: [], gemini: [], openai: [] })
  ));
  ipcMain.handle('save-custom-models', async (_event, data) => {
    writeJsonAtomic(paths.getCustomModelsPath(), data || { openRouter: [], gemini: [], openai: [] });
    return true;
  });
  ipcMain.handle('get-auto-update-enabled', async () => (
    localUpdater ? localUpdater.isAutoUpdateEnabled() : true
  ));
  ipcMain.handle('save-auto-update-enabled', async (_event, enabled) => (
    localUpdater ? localUpdater.setAutoUpdateEnabled(enabled) : true
  ));
  ipcMain.handle('check-for-updates', async () => (
    localUpdater ? localUpdater.checkForUpdates({ reason: 'manual' }) : { updateAvailable: false }
  ));
  ipcMain.handle('download-update', async () => (
    localUpdater ? localUpdater.downloadUpdate() : { success: false, reason: 'unavailable' }
  ));
  ipcMain.handle('install-update', async () => (
    localUpdater ? localUpdater.installUpdate() : { success: false, reason: 'unavailable' }
  ));

  // Chats & User Data JSON Stores
  ipcMain.handle('load-chats', async () => (
    chatStore ? chatStore.load() : readJsonSafe(paths.getChatsPath(), [])
  ));
  const broadcastExternalChatsSync = async (chats, diskRev) => {
    try { organization?.reconcileExternal?.(chats); } catch {}
    let activeChatId = '';
    try {
      const synced = await flowHandle?.onExternalChatsUpdated?.(chats);
      activeChatId = synced?.activeChatId || flowHandle?.getActiveChatId?.() || '';
    } catch {}
    try { mobileBridge?._scheduleChatSyncPush?.(); } catch {}
    if (!faceLockManager?.isLocked?.()) {
      safeSend(getMainWindow(), 'chats:external-updated', { chats, activeChatId, diskRev });
      safeSend(getMainWindow(), 'organization:changed');
    }
  };
  let reportedChatSaveFailure = false;
  ipcMain.handle('save-chats', async (_event, chats) => {
    try {
      const ext = await chatStore?.syncFromDiskIfChanged?.();
      if (ext?.changed) {
        console.log(`[Chats] Skipped stale renderer save-chats; adopting external disk update (${ext.chats.length} chats, rev ${ext.diskRev}).`);
        await broadcastExternalChatsSync(ext.chats, ext.diskRev);
        reportedChatSaveFailure = false;
        return true;
      }
      const snapshot = typeof chats === 'string' ? parseChatsText(chats) : chats;
      if (!Array.isArray(snapshot)) throw new Error('Invalid chat snapshot');
      const saved = mobileBridge ? await mobileBridge.saveDesktopChats(snapshot) : await chatStore.save(snapshot);
      if (saved && typeof saved === 'object' && saved.externalSync) {
        await broadcastExternalChatsSync(saved.chats, saved.diskRev);
        reportedChatSaveFailure = false;
        return true;
      }
      if (!saved) throw new Error('Could not write chats to disk');
      try { await flowHandle?.onChatsSaved?.(snapshot); } catch {}
      safeSend(getMainWindow(),'organization:changed');
      reportedChatSaveFailure = false;
      return true;
    } catch (err) {
      console.error('[Chats] Save failed:', err.message);
      if (!reportedChatSaveFailure) {
        reportedChatSaveFailure = true;
        void dialog.showMessageBox({
          type: 'warning',
          title: 'Jasmine chat could not be saved',
          message: 'Your latest desktop chat changes are still open in Jasmine.',
          detail: 'Check available disk space and folder access. Keep Jasmine open until saving works again.',
        }).catch(() => {});
      }
      return false;
    }
  });
  ipcMain.handle('load-user-profile', async () => readJsonSafe(paths.getUserProfilePath(), {}));
  ipcMain.handle('save-user-profile', async (_event, profile) => {
    writeJsonAtomic(paths.getUserProfilePath(), profile || {});
    return true;
  });
  ipcMain.handle('load-memories', async () => readJsonSafe(paths.getMemoryPath(), []));
  ipcMain.handle('save-memories', async (_event, mems) => {
    writeJsonAtomic(paths.getMemoryPath(), Array.isArray(mems) ? mems : []);
    return true;
  });
  // Keep renderer snapshots independent of background queries and mobile broadcasts.
  const editorStore = new LocalNotesTasksStore({paths,getOwnerEmail:localNotesTasks.getOwnerEmail,onChanged:localNotesTasks.onChanged});
  ipcMain.handle('load-notes', async () => editorStore.readNotes());
  ipcMain.handle('save-notes', async (_event, notes) => {
    editorStore.writeNotes(notes);
    return true;
  });
  ipcMain.handle('load-tasks', async () => editorStore.readTasks());
  ipcMain.handle('save-tasks', async (_event, tasks) => {
    editorStore.writeTasks(tasks);
    return true;
  });
  ipcMain.handle('load-contacts', async () => readJsonSafe(paths.getContactsPath(), []));
  ipcMain.handle('save-contacts', async (_event, contacts) => {
    writeJsonAtomic(paths.getContactsPath(), Array.isArray(contacts) ? contacts : []);
    return true;
  });
  ipcMain.handle('load-history', async () => readJsonSafe(paths.getHistoryPath(), []));
  ipcMain.handle('save-history', async (_event, history) => {
    writeJsonAtomic(paths.getHistoryPath(), Array.isArray(history) ? history : []);
    return true;
  });
  ipcMain.handle('clear-history', async () => {
    writeJsonAtomic(paths.getHistoryPath(), []);
    return true;
  });
  ipcMain.handle('load-history-settings', async () => readJsonSafe(paths.getHistorySettingsPath(), { enabled: true }));
  ipcMain.handle('save-history-settings', async (_event, settings) => {
    writeJsonAtomic(paths.getHistorySettingsPath(), settings && typeof settings === 'object' ? settings : { enabled: true });
    return true;
  });
  ipcMain.handle('get-tray-settings', async () => (
    readJsonSafe(path.join(userDataDir, 'tray_settings.json'), { hideToTrayOnClose: false })
  ));
  ipcMain.handle('save-tray-settings', async (_event, settings) => {
    hideToTrayOnClose = Boolean(settings?.hideToTrayOnClose);
    writeJsonAtomic(path.join(userDataDir, 'tray_settings.json'), { hideToTrayOnClose, updatedAt: Date.now() });
    refreshTrayMenu();
    return { ok: true, hideToTrayOnClose };
  });
  ipcMain.handle('load-dashboard-settings', async () => (
    readJsonSafe(paths.getDashboardSettingsPath(), { interests: ['Tech', 'World', 'Global Economy'], refreshInterval: 30 })
  ));
  ipcMain.handle('save-dashboard-settings', async (_event, s) => {
    writeJsonAtomic(paths.getDashboardSettingsPath(), s || {});
    return true;
  });
  ipcMain.handle('load-imported-folders', async () => readJsonSafe(paths.getFolderConfigPath(), []));
  ipcMain.handle('save-imported-folders', async (_event, f) => {
    writeJsonAtomic(paths.getFolderConfigPath(), Array.isArray(f) ? f : []);
    return true;
  });

  // Bootstrap markdown files (Documents/Jasmine Data/{SOUL,USER,MEMORY}.md) & Vault
  ipcMain.handle('get-documents-path', async () => app.getPath('documents'));
  ipcMain.handle('get-notes-path', async () => getJasmineBootstrapDir(app));
  ipcMain.handle('get-jasmine-data-path', async () => getJasmineBootstrapDir(app));
  ipcMain.handle('read-bootstrap-files', async () => {
    try {
      const dir = ensureJasmineDirectories(app) || getJasmineBootstrapDir(app);
      const readSafely = (f) => {
        const p = path.join(dir, f);
        return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
      };
      return { soul: readSafely('SOUL.md'), user: readSafely('USER.md'), memory: readSafely('MEMORY.md') };
    } catch (err) {
      console.error('[Bootstrap] Failed to read bootstrap files:', err.message);
      return { soul: '', user: '', memory: '' };
    }
  });
  ipcMain.handle('write-bootstrap-file', async (_event, { filename, content }) => {
    const allowed = new Set(['SOUL.md', 'USER.md', 'MEMORY.md']);
    if (!allowed.has(filename)) {
      console.warn('[Bootstrap] Blocked write to unauthorized file:', filename);
      return { success: false, error: 'Unauthorized file' };
    }
    try {
      const dir = ensureJasmineDirectories(app) || getJasmineBootstrapDir(app);
      if (filename === 'MEMORY.md') writeMemoryIndex(path.join(dir, filename), String(content ?? ''));
      else fs.writeFileSync(path.join(dir, filename), String(content ?? ''), 'utf8');
      console.log('[Bootstrap] Updated', filename);
      if (filename === 'MEMORY.md' && fileMemoryService && !isSyncingMemoryFiles) {
        isSyncingMemoryFiles = true;
        try {
          const result = syncMemoryMarkdownFiles({ bootstrapDir: dir, fileMemoryService,
            core: memoryService?.ready ? memoryService.store : null, log: (...a) => console.log(...a) });
          if (!result.ok && result.reason !== 'paused')
            return { success: false, error: 'Saved locally. Memory sync failed.' };
        } finally {
          isSyncingMemoryFiles = false;
        }
      }
      return { success: true };
    } catch (err) {
      console.error('[Bootstrap] Failed to write', filename, err.message);
      return { success: false, error: err.message };
    }
  });
  ipcMain.handle('initialize-vault', async () => {
    try {
      const notesPath = ensureJasmineDirectories(app);
      const vaultPath = paths.getVaultPath();
      fs.mkdirSync(vaultPath, { recursive: true });
      return { success: true, path: vaultPath, notesPath };
    } catch (err) {
      console.error('[Vault] Initialization failed:', err.message);
      return { success: false, error: err.message };
    }
  });
  ipcMain.handle('open-vault-folder', async () => {
    try {
      const vaultPath = paths.getVaultPath();
      fs.mkdirSync(vaultPath, { recursive: true });
      await shell.openPath(vaultPath);
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });
  ipcMain.handle('pick-folder', async () => {
    const res = await dialog.showOpenDialog(getMainWindow() || undefined, {
      title: 'Select Folder to Import',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths?.length) return null;
    return res.filePaths[0];
  });

  // Dashboard AI feed (via user's own Gemini API key)
  ipcMain.handle('fetch-dashboard-data', async () => {
    try {
      const apiKey = readKeyRaw(paths.getSecretKeyPath(), ['geminiKey', 'GEMINI_API_KEY', 'apiKey', 'gemini']).value;
      if (!apiKey) return { error: 'API Key missing' };
      const settings = readJsonSafe(paths.getDashboardSettingsPath(), {});
      const interests = Array.isArray(settings.interests) && settings.interests.length
        ? settings.interests.join(', ')
        : 'Tech, World, Global Economy';
      const { GoogleGenAI } = require('@google/genai');
      const ai = new GoogleGenAI({ apiKey });
      const activeModel = getSelectedGeminiModel({ userDataDir, voiceBetaManager });
      const prompt = `Search for top 5 news headlines for: ${interests}. Also get weather. Respond in ROMAN URDU and return JSON: {"headlines":[{"title":"...","summary":"...","source":"..."}],"weather":{"summary":"..."}}`;
      const resp = await generateContentWithFallback(ai, {
        models: buildGeminiModelOrder(activeModel),
        contents: prompt,
        config: { tools: [{ googleSearch: {} }], responseMimeType: 'application/json', perModelThinking: true },
      });
      const rawText = String(resp?.text || '{}').trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/, '')
        .trim();
      try {
        return JSON.parse(rawText || '{}');
      } catch {
        const match = rawText.match(/\{[\s\S]*\}/);
        return match ? JSON.parse(match[0]) : { raw: rawText };
      }
    } catch (err) {
      return { error: err.message };
    }
  });

  // Wake Word detector
  ipcMain.handle('get-wake-word-enabled', async () => {
    const s = readJsonSafe(path.join(userDataDir, 'wake_word_settings.json'), { enabled: false, name: 'Jasmine' });
    return Boolean(s.enabled);
  });
  ipcMain.handle('set-wake-word-enabled', async (_event, enabled) => {
    const file = path.join(userDataDir, 'wake_word_settings.json');
    const cur = readJsonSafe(file, { name: 'Jasmine' });
    cur.enabled = Boolean(enabled);
    writeJsonAtomic(file, cur);
    if (cur.enabled) startWakeWordDetector(cur.name, cur.deviceIndex ?? null, Boolean(cur.cloudStt));
    else stopWakeWordDetector();
    return { success: true, enabled: cur.enabled };
  });
  ipcMain.handle('set-wake-word-name', async (_event, name) => {
    const file = path.join(userDataDir, 'wake_word_settings.json');
    const cur = readJsonSafe(file, { enabled: false });
    cur.name = String(name || 'Jasmine').trim();
    writeJsonAtomic(file, cur);
    if (cur.enabled) startWakeWordDetector(cur.name, cur.deviceIndex ?? null, Boolean(cur.cloudStt));
    return { success: true };
  });

  // MCP stubs
  ipcMain.handle('mcp-list', async () => ({ success: true, servers: [], unavailable: true }));
  ipcMain.handle('mcp-add', async () => ({ success: false, code: 'MCP_UNAVAILABLE', error: 'MCP connectors are not configured in this local build.' }));
  ipcMain.handle('mcp-remove', async () => ({ success: true }));
  ipcMain.handle('mcp-test', async () => ({ success: false, code: 'MCP_UNAVAILABLE', error: 'MCP connectors are not configured in this local build.' }));

  // Media / Info Panel / Neural Browser / External links
  ipcMain.handle('play-youtube-video', async (_event, args = {}) => {
    if (!mediaBrowser) return { ok: false, error: 'Media browser unavailable' };
    if (args.videoId) return mediaBrowser.playVideoId(args.videoId);
    return mediaBrowser.play({ ...args, platform: 'youtube' });
  });
  ipcMain.handle('open-info-panel', async (_event, payload = {}) => {
    if (!payload?.panelId) return { success: false, error: 'panelId is required' };
    currentInfoPanel = {
      panelId: payload.panelId,
      title: payload.title || 'Info',
      content: payload.content || '',
      theme: payload.theme || 'cyan',
    };
    safeSend(getMainWindow(), 'info-panel-updated', currentInfoPanel);
    return { success: true, ...currentInfoPanel };
  });
  ipcMain.handle('get-info-panel-data', async () => currentInfoPanel);
  ipcMain.handle('close-info-panel', async () => {
    currentInfoPanel = null;
    if (infoWindow && !infoWindow.isDestroyed()) {
      infoWindow.close();
      infoWindow = null;
    }
    safeSend(getMainWindow(), 'info-panel-updated', null);
    return { success: true };
  });
  ipcMain.handle('open-neural-browser', async () => {
    if (browserWindow && !browserWindow.isDestroyed()) {
      browserWindow.show();
      browserWindow.focus();
      return { success: true };
    }
    browserWindow = new BrowserWindow({
      width: 1120,
      height: 760,
      backgroundColor: '#04060a',
      title: 'Jasmine Browser',
      icon: getAppIconPath(),
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.js') },
    });
    attachWindowSecurity(browserWindow);
    browserWindow.on('closed', () => { browserWindow = null; });
    await browserWindow.loadURL(getAppPageUrl('?mode=browser'));
    return { success: true };
  });
  ipcMain.handle('open-external-link', async (_event, rawUrl) => {
    const url = String(rawUrl || '').trim();
    if (!url || url.startsWith('#')) {
      return { success: false, localIgnored: true };
    }
    if (!/^https?:/i.test(url) || isBlockedUrl(url)) {
      console.warn('[Jasmine][ext-link] Blocked external link:', url);
      return { success: false, blocked: true };
    }
    await shell.openExternal(url);
    return { success: true };
  });

  // Mobile Bridge (Cloudflare Tunnel + Local LAN + TLS + QR + APK)
  ipcMain.handle('mobile-bridge:status', async () => {
    if (faceLockManager?.isLocked?.()) return { ok: false, status: 'locked', enabled: false, locked: true };
    if (!mobileBridge) return { ok: false, status: 'stopped', enabled: false };
    return await mobileBridge.getStatusSnapshot({ includeQr: true });
  });
  ipcMain.handle('mobile-bridge:set-enabled', async (_event, payload) => {
    if (faceLockManager?.isLocked?.()) return { ok: false, error: 'Jasmine is locked right now.', locked: true };
    if (!mobileBridge) return { ok: false, status: 'stopped', enabled: false };
    const res = await mobileBridge.setEnabled(Boolean(payload?.enabled));
    refreshTrayMenu();
    return res;
  });
  ipcMain.handle('mobile-bridge:regenerate-token', async () => {
    if (faceLockManager?.isLocked?.()) return { ok: false, error: 'Jasmine is locked right now.', locked: true };
    if (!mobileBridge) return { ok: false, status: 'stopped' };
    return await mobileBridge.regenerateToken();
  });
  ipcMain.handle('mobile-bridge:push', async (_event, payload) => {
    if (!mobileBridge) return { ok: false, sent: 0 };
    return mobileBridge.pushToPhones(payload || {});
  });
  ipcMain.handle('mobile-bridge:open-apk-folder', async () => {
    if (!mobileBridge) return { ok: false };
    const snap = await mobileBridge.getStatusSnapshot({ includeQr: false });
    if (snap.apkPath && fs.existsSync(snap.apkPath)) {
      shell.showItemInFolder(snap.apkPath);
      return { ok: true, path: snap.apkPath };
    }
    return { ok: false, error: 'APK not built yet' };
  });
  ipcMain.handle('mobile-bridge:set-tunnel-url', async (_event, payload) => {
    if (faceLockManager?.isLocked?.()) return { ok: false, error: 'Jasmine is locked right now.', locked: true };
    if (!mobileBridge) return { ok: false, status: 'stopped' };
    return await mobileBridge.setTunnelUrl(payload?.tunnelUrl ?? '');
  });
  ipcMain.handle('mobile-bridge:revoke-device', async (_event, payload) => {
    if (faceLockManager?.isLocked?.()) return { ok: false, error: 'Jasmine is locked right now.', locked: true };
    if (!mobileBridge) return { ok: false, error: 'Mobile Bridge unavailable.' };
    return mobileBridge.revokeDevice(payload?.deviceId ?? '');
  });
  ipcMain.handle('mobile-bridge:send-file', async (_event, payload = {}) => {
    if (faceLockManager?.isLocked?.()) return { ok: false, error: 'Jasmine is locked right now.', locked: true };
    if (!mobileBridge) return { ok: false, error: 'Mobile Bridge unavailable.' };
    let targetPath = String(payload?.filePath || '').trim();
    if (!targetPath) {
      const picked = await dialog.showOpenDialog(getMainWindow() || undefined, {
        title: 'Send File to Mobile Phone',
        properties: ['openFile'],
      });
      if (picked.canceled || !picked.filePaths?.[0]) {
        return { ok: false, cancelled: true };
      }
      targetPath = picked.filePaths[0];
    }
    return await mobileBridge.sendFileToMobile(targetPath);
  });

  // Window controls
  const targetWindowForEvent = (event) => {
    const senderWin = event?.sender ? BrowserWindow.fromWebContents(event.sender) : null;
    if (senderWin && !senderWin.isDestroyed()) return senderWin;
    const mw = getMainWindow();
    return mw && !mw.isDestroyed() ? mw : null;
  };
  ipcMain.handle('minimize-window', async (event) => {
    const win = targetWindowForEvent(event);
    if (win) win.minimize();
    return { ok: Boolean(win) };
  });
  ipcMain.handle('maximize-window', async (event) => {
    const win = targetWindowForEvent(event);
    if (!win) return { ok: false, maximized: false };
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return { ok: true, maximized: win.isMaximized() };
  });
  ipcMain.handle('is-window-maximized', async (event) => {
    const win = targetWindowForEvent(event);
    return { ok: true, maximized: Boolean(win?.isMaximized?.()) };
  });
  ipcMain.handle('close-window', async (event) => {
    const win = targetWindowForEvent(event);
    if (win) win.close();
    return { ok: Boolean(win) };
  });
  ipcMain.handle('app:restart', async () => ({
    ok: true,
    restarting: scheduleAppRestart({ delayMs: 250 }),
  }));
}

// ── Closing Overlay & Teardown ───────────────────────────────────────────────
async function showClosingOverlay(win) {
  if (!win || win.isDestroyed()) return;
  try {
    await win.webContents.executeJavaScript(`(() => {
      if (window.__jasmineClosingOverlay) return;
      window.__jasmineClosingOverlay = true;
      var host = document.body || document.documentElement;
      if (!host) return;
      var style = document.createElement('style');
      style.textContent = '@keyframes jasmineClosingIn{to{opacity:1}}@keyframes jasmineClosingSpin{to{transform:rotate(360deg)}}';
      var overlay = document.createElement('div');
      overlay.id = 'jasmine-closing-overlay';
      overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;gap:16px;align-items:center;justify-content:center;background:rgba(4,6,10,0.92);opacity:0;animation:jasmineClosingIn 0.25s ease forwards;font-family:system-ui,Segoe UI,sans-serif;-webkit-app-region:no-drag';
      var spinner = document.createElement('div');
      spinner.style.cssText = 'width:34px;height:34px;border-radius:50%;border:2px solid rgba(49,208,255,0.2);border-top-color:#31d0ff;animation:jasmineClosingSpin 0.9s linear infinite';
      var title = document.createElement('div');
      title.style.cssText = 'color:#e8f4ff;font-size:15px;letter-spacing:0.3px';
      title.textContent = 'Closing Jasmine...';
      var note = document.createElement('div');
      note.style.cssText = 'color:rgba(232,244,255,0.65);font-size:12.5px';
      note.textContent = 'Shutting down background services. This takes a moment.';
      overlay.appendChild(spinner);
      overlay.appendChild(title);
      overlay.appendChild(note);
      host.appendChild(style);
      host.appendChild(overlay);
    })()`);
  } catch {}
}

async function performTeardown() {
  try { skydiveFloatingBar?.close?.(); } catch {}
  try { skydivePanel?.close?.(); } catch {}
  try { skydiveController?.dispose?.(); } catch {}
  try { skydiveDriveManager?.dispose?.(); } catch {}
  try { pluginPanel?.close(); } catch {}
  try { updateManagerPanel?.close?.(); } catch {}
  try { updateManager?.dispose?.(); } catch {}
  try { sandboxPanel?.close?.(); } catch {}
  try { autoTester?.dispose?.(); } catch {}
  try { previewUndoPanel?.close?.(); } catch {}
  try { undoService?.dispose?.(); } catch {}
  try { previewService?.dispose?.(); } catch {}
  try { actionHistoryPanel?.close?.(); } catch {}
  try { emergencyStop?.dispose?.(); } catch {}
  try { actionHistory?.dispose?.(); } catch {}
  try { permissionsPanel?.close?.(); } catch {}
  try { permissionManager?.dispose?.(); } catch {}
  try { privacyShield?.dispose?.(); } catch {}
  try { featureManager?.close?.(); } catch {}
  try { capabilityRegistry?.dispose?.(); } catch {}
  systemHealth?.close();
  const start = Date.now();
  console.log('[Shutdown] Started teardown...');
  const forceExit = setTimeout(() => {
    console.warn('[Shutdown] Still alive after 5s, forcing exit.');
    app.exit(0);
  }, 5000);
  forceExit.unref?.();

  try {
    if (memoryTicker) {
      clearInterval(memoryTicker);
      memoryTicker = null;
    }
    if (syncBrainFilesTimer) {
      clearTimeout(syncBrainFilesTimer);
      syncBrainFilesTimer = null;
    }
    stopWakeWordDetector();
    if (chatStore) chatStore.flushSync();
    await Promise.allSettled([
      computerManager?.shutdown?.(),
      voiceBetaManager?.shutdown?.(),
      desktopPresence?.shutdown?.(),
      mobileBridge?.shutdown?.(),
    ]);
    try { reminderService?.stop?.(); } catch {}
    try { memoryService?.shutdown?.(); } catch {}
    try { fileMemoryService?.close?.(); } catch {}
    try { computerOverlay?.destroy?.(); } catch {}
    try { voiceBetaOverlay?.destroy?.(); } catch {}
    try { awarenessManager?.stop?.({ force: true }); } catch {}
    try { localUpdater?.stop?.(); } catch {}
    try { globalShortcut.unregisterAll(); } catch {}
    try { appTray?.destroy?.(); appTray = null; } catch {}
    try { httpServer?.close?.(); } catch {}
    try {
      for (const win of BrowserWindow.getAllWindows()) {
        if (win && !win.isDestroyed()) win.destroy();
      }
    } catch {}
    console.log(`[Shutdown] Teardown finished in ${Date.now() - start}ms.`);
  } catch (err) {
    console.error('[Shutdown] Teardown error, quitting anyway:', err.message);
  }
}

// ── Main Boot ────────────────────────────────────────────────────────────────
app.whenReady().then(async () => {
  if (!gotLock) return;
  initFileLogger();
  nativeTheme.themeSource = 'dark';
  registerMediaProtocol();

  const apiCosts = require('./services/api-cost');
  const costManager = apiCosts.init(app.getPath('userData'));
  // Privacy firewall & CSP / Vertex WS headers
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    if (!isLocalAppUrl(details.url) && isBlockedUrl(details.url)) {
      return callback({ cancel: true });
    }
    try { apiCosts.rendererRequest(details); } catch { return callback({ cancel: true }); }
    return callback({});
  });

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (!isLocalAppUrl(details.url)) return callback({ responseHeaders: details.responseHeaders });
    const headers = { ...details.responseHeaders };
    delete headers['content-security-policy'];
    delete headers['Content-Security-Policy'];
    headers['Content-Security-Policy'] = [
      "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; "
      + "connect-src * ws: wss: data: blob:; "
      + "media-src * data: blob: jasmine-media:; "
      + "frame-src * data: blob:; "
      + "img-src * data: blob:; "
      + "script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; "
      + "style-src 'self' 'unsafe-inline'; "
      + "font-src 'self' data:; "
      + "object-src 'none'; base-uri 'self';",
    ];
    callback({ responseHeaders: headers });
  });

  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['wss://*.aiplatform.googleapis.com/*', 'wss://generativelanguage.googleapis.com/*'] },
    (details, callback) => {
      if (currentVertexToken && details.initiator && isLocalAppUrl(details.initiator) && !faceLockManager?.isLocked?.()) {
        details.requestHeaders.Authorization = `Bearer ${currentVertexToken}`;
      }
      callback({ requestHeaders: details.requestHeaders });
    },
  );

  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
    const allowed = new Set(['media', 'camera', 'microphone', 'clipboard-sanitized-write', 'notifications']);
    if (!isLocalAppUrl(wc.getURL()) || !allowed.has(permission)) return callback(false);
    if (faceLockManager?.isLocked?.() && permission !== 'media' && permission !== 'camera') {
      return callback(false);
    }
    callback(true);
  });

  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const frameUrl = request?.frame?.url || '';
      if (!isLocalAppUrl(frameUrl) || faceLockManager?.isLocked?.()) {
        return callback({});
      }
      const { desktopCapturer } = require('electron');
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      callback(sources[0] ? { video: sources[0] } : {});
    } catch {
      callback({});
    }
  });

  await startProductionServer();

  const paths = createPaths(app);
  const userDataDir = app.getPath('userData');
  chatStore = createChatStore({ getFilePath: paths.getChatsPath, logger: console });
  chatSelectionStore = createChatSelectionStore({ userDataDir, logger: console });
  organization = require('./services/organization').create(userDataDir,chatStore,require('electron').safeStorage);
  const sidebarRequest=(event,fn)=>{
    if(!getMainWindow() || event.sender!==getMainWindow().webContents ||
       event.senderFrame!==event.sender.mainFrame || !isLocalAppUrl(event.senderFrame.url) ||
       faceLockManager?.isLocked?.()) throw Error('Unavailable')
    return fn()
  }
  const flowIdle=()=>!computerManager?.current&&!(mobileBridge?._pendingLiveMobileTurn)
  const notifyExternalChatsToRenderer=({chats,activeChatId,diskRev}={})=>{
    try{organization?.reconcileExternal?.(chats)}catch{}
    try{mobileBridge?._scheduleChatSyncPush?.()}catch{}
    if(!faceLockManager?.isLocked?.()){
      safeSend(getMainWindow(),'chats:external-updated',{chats,activeChatId:activeChatId||flowHandle?.getActiveChatId?.()||'',diskRev})
      safeSend(getMainWindow(),'organization:changed')
    }
  }
  flowHandle=require('./services/flow-main').register({ipcMain,authorize:sidebarRequest,bridge:()=>mobileBridge,store:chatStore,selectionStore:chatSelectionStore,organization,idle:flowIdle,changed:()=>safeSend(getMainWindow(),'organization:changed'),onExternalSync:notifyExternalChatsToRenderer,onActiveChatChange:({projectId})=>{try{permissionManager?.onProjectChange?.(projectId||'');}catch{}try{capabilityRegistry?.invalidate?.('active_chat_changed');}catch{}}})
  ipcMain.handle('organization:idle', e=>sidebarRequest(e,flowIdle))
  ipcMain.handle('organization:read', (e,query)=>sidebarRequest(e,()=>{
    if(query?.fileStatus)return organization.fileStatus(query.fileStatus)
    if(desktopPresence){
      desktopPresence.sidebarReady=true;
      desktopPresence.deliverOpenChats();
    }
    return organization.state();
  }))
  ipcMain.handle('organization:mutate', (e,cmd)=>sidebarRequest(e,async()=>{
    const state=organization.mutate(cmd)
    if (cmd?.action === 'archive' && cmd?.payload?.chatId) {
      try { await flowHandle?.onChatArchived?.(cmd.payload.chatId); } catch {}
    }
    mobileBridge?._scheduleChatSyncPush()
    return state
  }))
  ipcMain.handle('organization:cancel', (e,id)=>sidebarRequest(e,()=>organization.cancel(id)))
  ipcMain.handle('organization:pick-files', (e, { projectId, expectedRevision } = {}) => sidebarRequest(e, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getMainWindow(), {
      title: 'Add reference files to project',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Project Reference Files', extensions: ['pdf', 'txt', 'md', 'json', 'csv', 'docx', 'doc', 'png', 'jpg', 'jpeg', 'webp', 'js', 'ts', 'py', 'html', 'css', 'sql', 'yaml', 'yml'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    sidebarRequest(e, () => true);
    if (canceled || !filePaths?.length) return { canceled: true, state: organization.state() };
    const { isSensitiveOrSystemPath, isDangerousExecutablePath } = require('./services/command-safety');
    const guardDirs = [userDataDir, path.join(app.getPath('appData'), 'Jasmine AI')];
    const safePaths = filePaths.filter((p) => !isSensitiveOrSystemPath(p, guardDirs) && !isDangerousExecutablePath(p));
    if (!safePaths.length) throw Error('BLOCKED_PATH');
    const count = state => state.projects.find(p=>p.id===projectId)?.files?.length || 0;
    const before = count(organization.state());
    const state = await organization.attachFiles(projectId, expectedRevision, safePaths,()=>sidebarRequest(e,()=>true));
    mobileBridge?._scheduleChatSyncPush();
    return {canceled:false,state,skipped:filePaths.length-(count(state)-before)};
  }))
  ipcMain.handle('organization:open-file', (e, { projectId, fileId } = {}) => sidebarRequest(e, async () => {
    const filePath = organization.resolveFilePath(projectId, fileId);
    if (!filePath) return { ok: false, error: 'File not found' };
    const { isDangerousExecutablePath } = require('./services/command-safety');
    if (isDangerousExecutablePath(filePath)) {
      shell.showItemInFolder(filePath);
      return { ok: true, revealedOnly: true };
    }
    const err = await shell.openPath(filePath);
    return err ? { ok: false, error: err } : { ok: true };
  }))


  const getAppGeminiKey = () => (
    keyStore.readKey(paths.getSecretKeyPath(), ['geminiKey', 'GEMINI_API_KEY', 'apiKey', 'gemini']).value || ''
  );
  const getAppGeminiBackupKey = () => (
    keyStore.readKey(paths.getSecretKeyPath(), ['geminiKeyBackup', 'GEMINI_API_KEY_BACKUP', 'backupKey']).value || ''
  );
  const getAppOpenRouterKey = () => (
    keyStore.readKey(paths.getOpenRouterKeyPath(), ['openrouterKey', 'OPENROUTER_API_KEY', 'apiKey', 'openrouter']).value || ''
  );

  faceLockManager = new FaceLockManager({ userDataDir });
  setFaceLockManager(faceLockManager);

  // Central IPC origin & FaceLock guard wrapping all ipcMain handlers
  const ALLOWED_WHILE_LOCKED = new Set([
    'facelock:status', 'facelock:verify-face', 'facelock:verify-pin', 'facelock:lock-now',
    'access-check', 'access-get-envelope', 'license-passed',
    'auth-get-stored', 'auth-get-profile', 'get-stored-user', 'get-app-version',
    'found-us:config', 'jasmine-cloud-token', 'jasmine-cloud-supabase-config',
    'payment-claim-status', 'plan-menu', 'get-tray-settings', 'load-history-settings',
    'get-auto-update-enabled', 'get-wake-word-enabled', 'get-prefer-direct-gemini',
    'get-voice-assistant-mode', 'get-voice-provider', 'get-sub-agent-config',
    'get-custom-models', 'presence:get-state',
    'tutorial-video:info', 'minimize-window', 'maximize-window', 'is-window-maximized', 'close-window', 'window-control',
    'voice-beta:status', 'voice-beta:get-config', 'voice-beta:hangup', 'voice-beta:leave',
    'computer:status', 'computer:stop',
    'desktop-google-auth:status', 'desktop-google-auth:bridge-qr', 'desktop-google-auth:save-oauth',
    'desktop-google-auth:browser-signin', 'desktop-google-auth:approve-mobile',
    'desktop-google-auth:reject-mobile', 'desktop-google-auth:quit',
  ]);
  const { isAllowedPanelIpc } = require('./services/ipc-panel-guard');
  const origIpcHandle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, listener) => origIpcHandle(channel, async (event, ...args) => {
    const senderUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
    const fromTrustedPanel = isAllowedPanelIpc(channel, senderUrl, __dirname);
    if (!fromTrustedPanel && !isLocalAppUrl(senderUrl)) {
      throw new Error(`Blocked IPC '${channel}' from untrusted origin`);
    }
    if (googleAuth && !googleAuth.isSignedIn() && !channel.startsWith('desktop-google-auth:')) {
      throw new Error('Sign in required.');
    }
    if (faceLockManager?.isLocked?.() && !ALLOWED_WHILE_LOCKED.has(channel)) {
      if (channel === 'load-chats' || (channel.startsWith('get-') && channel.includes('token'))) {
        throw new Error('Jasmine is locked right now.');
      }
      return { ok: false, success: false, error: 'Jasmine is locked right now.', locked: true };
    }
    if (channel==='voice-beta:work-task' && (event.sender!==getMainWindow()?.webContents ||
        event.senderFrame!==event.sender?.mainFrame)) return {ok:false,code:'untrusted_frame'};
    if (['voice-beta:work-task','voice-beta:hangup','voice-beta:leave','voice-beta:start','voice-beta:work-stop','computer:run'].includes(channel)) computerManager?.guide?.stop();
    return await listener(event, ...args);
  });
  const workflowRequest = require('./services/workflow-state').create(
    userDataDir, require('electron').safeStorage, () => flowHandle?.getActiveChatId?.()
  );
  ipcMain.handle('organization:workflow', (event, cmd) =>
    sidebarRequest(event, () => workflowRequest(cmd)));
  const recorder = require('./services/automation-recorder').create({
    dir:userDataDir, storage:require('electron').safeStorage,
    activeChat:()=>flowHandle?.getActiveChatId?.(),
    allowed:()=>!!getMainWindow()?.isVisible() && !faceLockManager?.isLocked?.() &&
      !computerManager?.current && (!googleAuth || googleAuth.isSignedIn()),
    hostWindow:()=>getMainWindow().getNativeWindowHandle().readUInt32LE(0)
  });
  ipcMain.handle('computer:recorder',(event,cmd)=>sidebarRequest(event,()=>recorder.request(cmd)));
  app.on('before-quit',()=>recorder.cancel());
  const localAI = require('./services/local-ai').create({
    allowed:id=>!!id && id===flowHandle?.getActiveChatId?.() &&
      !faceLockManager?.isLocked?.() && (!googleAuth || googleAuth.isSignedIn())
  });
  ipcMain.handle('local-ai:request',(event,cmd)=>sidebarRequest(event,()=>localAI.request(cmd)));
  app.on('before-quit',()=>localAI.cancel());
  const localVoice = require('./services/offline-voice').create({
    dir:userDataDir,storage:require('electron').safeStorage,
    allowed:id=>!!id && id===flowHandle?.getActiveChatId?.() &&
      !faceLockManager?.isLocked?.() && (!googleAuth || googleAuth.isSignedIn())
  });
  ipcMain.handle('local-voice:request',(event,cmd)=>sidebarRequest(event,()=>localVoice.request(cmd)));
  const stopLocalPanel=()=>{
    localAI.cancel();
    localVoice.cancel();
    try {safeSend(getMainWindow(),'local-ai:stop');} catch {}
  };
  app.on('before-quit',()=>localVoice.cancel());
  const origIpcOn = ipcMain.on.bind(ipcMain);
  ipcMain.on = (channel, listener) => origIpcOn(channel, (event, ...args) => {
    const senderUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
    if (!isLocalAppUrl(senderUrl)) return;
    if (googleAuth && !googleAuth.isSignedIn() && !channel.startsWith('desktop-google-auth:')) return;
    if (faceLockManager?.isLocked?.() && !ALLOWED_WHILE_LOCKED.has(channel) && !channel.startsWith('presence:')) {
      return;
    }
    return listener(event, ...args);
  });

  awarenessManager = new AwarenessManager({ userDataDir });
  setAwarenessManager(awarenessManager);

  computerOverlay = new ComputerOverlay({
    onStop: (id) => {
      try { skydiveDriveManager?.stop?.(); } catch {}
      computerManager?.stop?.(id);
    },
  });
  computerManager = new ComputerManager({ prewarm: false });
  computerManager.recorder = recorder;
  computerManager.setOverlay(computerOverlay);
  computerManager.guide = new DesktopGuide();
  app.on('before-quit', () => computerManager?.guide?.stop());
  computerManager.setByokProvider({
    allowed: () => true,
    // A stored key alone is not consent to send screenshots to another provider.
    getKey: () => '',
    getGeminiKey: getAppGeminiKey,
    getGeminiModel: () => getSelectedGeminiModel({ userDataDir, voiceBetaManager }),
  });
  computerManager.configure({ mode: 'byok' });
  setComputerManager(computerManager);

  voiceBetaOverlay = new ComputerOverlay({ onStop: () => voiceBetaManager?.interruptWork?.() });
  voiceBetaManager = new VoiceBetaManager({
    userDataDir,
    getAppGeminiKey,
    getAppGeminiBackupKey,
    getAppOpenRouterKey,
    getOrganization: () => organization,
    getActiveChatId: () => flowHandle?.getActiveChatId?.() || mobileBridge?._desktopSelectionId || '',
    getControlServer: () => (serverPort ? { url: `http://127.0.0.1:${serverPort}`, token: INTERNAL_CONTROL_TOKEN } : null),
    isAllowed: () => !faceLockManager?.isLocked?.(),
    getCloudState: () => ({ signedIn: false, active: false }),
    getCloudAccess: async () => ({ ok: false, code: 'local_only' }),
    onConfigSaved: (next) => {
      try { computerManager?.configure?.({ mode: 'byok' }); } catch {}
      try { mobileBridge?._emitStatus?.(); } catch {}
      try { awarenessManager?.setLiveWatch?.(Boolean(next?.liveScreenWatch)); } catch {}
      try { refreshTrayMenu(); } catch {}
      try {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) safeSend(win, 'voice-beta:config', { ...next, ...desktopTextChat?.selection?.() });
      } catch {}
    },
    onVoiceActiveChange: (active) => {
      try { awarenessManager?.setVoiceActive?.(Boolean(active)); } catch {}
      if (!active) mobileBridge?.cancelLiveMobileTurn?.('Voice session ended.');
      try {
        mobileBridge?.reportLaptopActivity?.(
          active
            ? { state: 'voice', label: 'Jasmine Voice active on laptop', detail: 'Talking / listening on laptop', source: 'voice' }
            : { state: 'idle', label: 'Idle on laptop', detail: '', source: 'voice' }
        );
      } catch {}
      if (active) pauseWakeWordForVoice();
      else resumeWakeWordIfEnabled();
    },
  });
  try { awarenessManager?.setLiveWatch?.(Boolean(voiceBetaManager?.getConfig?.()?.liveScreenWatch)); } catch {}
  voiceBetaManager.setOverlay(voiceBetaOverlay);
  voiceBetaManager.setSkills(getSkillsLibrary());
  const completedScreenTasks = new Set();
  const reportScreenEventToMobile = (ev, source) => {
    if (!mobileBridge?.reportLaptopActivity || !ev) return;
    const type = String(ev.event || '');
    if (type === 'task_queued' || type === 'task_starting' || type === 'task_started') {
      mobileBridge.reportLaptopActivity({
        state: 'working',
        label: 'Working on laptop',
        detail: String(ev.task || 'Running desktop task').slice(0, 120),
        source,
      });
    } else if (type === 'step') {
      const stepLabel = ev.step ? `Working on laptop (Step ${ev.step}${ev.max_steps ? `/${ev.max_steps}` : ''})` : 'Working on laptop';
      mobileBridge.reportLaptopActivity({
        state: 'working',
        label: stepLabel,
        detail: String(ev.thought || ev.action || 'Controlling screen').slice(0, 120),
        source,
      });
    } else if (type === 'stopping') {
      mobileBridge.reportLaptopActivity({ state: 'working', label: 'Stopping laptop task', detail: '', source });
    } else if (type === 'task_done' || type === 'process_exit' || type === 'error') {
      mobileBridge.reportLaptopActivity({
        state: 'idle',
        label: 'Idle on laptop',
        detail: '',
        source,
      });
      if (type === 'process_exit' && !ev.id) return;
      const key = ev.id && source + '/' + ev.id;
      if (key && completedScreenTasks.has(key)) return;
      if (key) completedScreenTasks.add(key);
      if (completedScreenTasks.size > 128) completedScreenTasks.delete(completedScreenTasks.values().next().value);
      const stopped = ev.cancelled || ['stopped','cancelled','canceled'].includes(ev.status);
      const done = !stopped && type === 'task_done' && ['done','success','completed'].includes(ev.status) && !ev.error;
      const summary = ev.summary || ev.message || ev.error || ev.result;
      mobileBridge.pushTaskNotification({
        title: stopped ? 'Laptop Task Stopped' : done ? 'Laptop Task Finished' : 'Laptop Task Alert',
        message: String(summary || (stopped ? 'Task stopped.' : done ? 'Completed on laptop.' : 'Task failed or ended unexpectedly.')).trim(),
        kind: stopped ? 'task_stopped' : done ? 'task_done' : 'task_error',
        speak: done && !mobileBridge?.isMobileTaskSilent?.(),
      });
    }
  };
  const origVoiceBetaOverlayEvent = voiceBetaOverlay.event.bind(voiceBetaOverlay);
  voiceBetaOverlay.event = (ev) => {
    if (ev.event === 'task_queued') computerManager?.guide?.stop();
    try { reportScreenEventToMobile(ev, 'voice-screen'); } catch {}
    return origVoiceBetaOverlayEvent(ev);
  };
  computerManager.onEvent((ev) => {
    if (ev.event === 'task_queued') computerManager?.guide?.stop();
    voiceBetaManager?.onComputerEvent?.(ev);
    try { reportScreenEventToMobile(ev, 'computer'); } catch {}
  });
  setVoiceBetaManager(voiceBetaManager);

  const bootstrapDir = ensureJasmineDirectories(app) || getJasmineBootstrapDir(app);
  fileMemoryService = new FileMemoryService({
    rootDir: memoryRootFor(app.getPath('appData')),
    ownerProvider: () => 'local',
    legacy: {
      memoryRoot: path.join(userDataDir, 'memory'),
      bootstrapMemory: bootstrapDir ? path.join(bootstrapDir, 'MEMORY.md') : null,
      memoriesJson: paths.getMemoryPath(),
    },
    openSqlite: (file) => {
      const Database = require('better-sqlite3');
      return new Database(file, { readonly: true, timeout: 5000 });
    },
    log: (level, msg) => (level === 'error' ? console.error(msg) : console.log(msg)),
  });
  fileMemoryService.on('changed', () => {
    if (isSyncingMemoryFiles) return;
    isSyncingMemoryFiles = true;
    try {
      syncMemoryMarkdownFiles({ bootstrapDir, fileMemoryService, core:memoryService?.ready?memoryService.store:null, log: (...a) => console.log(...a) });
    } finally {
      isSyncingMemoryFiles = false;
    }
  });
  setFileMemoryService(fileMemoryService);
  voiceBetaManager.setFileMemory(fileMemoryService);
  syncBrainFilesTimer = null;
  const runBrainFileSync = () => {
    if (isQuitting || isSyncingMemoryFiles) return;
    isSyncingMemoryFiles = true;
    try {
      syncMemoryCoreToFiles({
        memoryService,
        fileMemoryService,
        bootstrapDir,
        log: (...a) => console.log(...a),
      });
    } finally {
      isSyncingMemoryFiles = false;
    }
  };
  const scheduleBrainFileSync = (delayMs = 500) => {
    clearTimeout(syncBrainFilesTimer);
    syncBrainFilesTimer = setTimeout(runBrainFileSync, delayMs);
    syncBrainFilesTimer.unref?.();
  };

  Promise.resolve(fileMemoryService.ready()).then(() => {
    scheduleBrainFileSync(150);
  }).catch(() => {});

  memoryService = new MemoryService({
    rootDir: path.join(userDataDir, 'memory'),
    ownerProvider: () => 'local',
    mirrorRoot: null,
    log: (level, msg) => (level === 'error' ? console.error(msg) : console.log(msg)),
  });
  memoryService.setLlm((req) => runMainProcessDigestLlm(app, req));
  memoryService.on('changed', (info) => {
    if (info && info.kind !== 'settings') scheduleBrainFileSync(600);
  });
  setMemoryService(memoryService);
  Promise.resolve(memoryService.ensure())
    .then(() => {
      try { memoryService.sweep(); } catch {}
      scheduleBrainFileSync(300);
    })
    .catch((e) => console.warn('[Memory] init error:', e?.message || e));
  memoryTicker = setInterval(() => {
    try { memoryService?.tick?.(); } catch {}
  }, 15 * 1000);

  desktopPresence = new DesktopPresence({
    userDataDir,
    loadPage: (win, query, label) => loadWindowUrlSafe(win, getAppPageUrl(query), label || 'presence'),
    isLocked: () => Boolean(faceLockManager?.isLocked?.()),
  });
  desktopPresence.registerIpc();
  desktopPresence.watchScreenAgent(computerOverlay);
  desktopPresence.watchScreenAgent(voiceBetaOverlay);

  faceLockManager.attachPowerMonitor(powerMonitor);
  faceLockManager.onChange(({ type }) => {
    if (type === 'unlocked') {
      desktopPresence?.deliverOpenChats?.();
      desktopPresence?._refreshActive?.();
      try { capabilityRegistry?.invalidate?.('facelock_unlocked'); } catch {}
      resumeWakeWordIfEnabled();
      refreshTrayMenu();
    }
    if (type === 'locked') {
      stopLocalPanel();
      desktopPresence?.handleLock?.();
      systemHealth?.hide();
      try { featureManager?.hide?.(); } catch {}
      try { permissionsPanel?.hide?.(); } catch {}
      try { actionHistoryPanel?.hide?.(); } catch {}
      try { previewUndoPanel?.hide?.(); } catch {}
      try { sandboxPanel?.hide?.(); } catch {}
      try { pluginPanel?.hide(); updateManagerPanel?.hide?.(); skydiveFloatingBar?.hide?.(); skydivePanel?.hide?.(); skydiveController?.clearPrivateState?.(); } catch {}
      try { permissionManager?.revokeAll?.('locked'); } catch {}
      try { capabilityRegistry?.clearPrivateState?.('facelock_locked'); } catch {}
      try { voiceBetaManager?.hangup?.(); } catch {}
      try { voiceBetaManager?.interruptWork?.(); } catch {}
      try { computerManager?.stop?.(); } catch {}
      try { stopWakeWordDetector({ preservePaused: false }); } catch {}
      if (browserWindow && !browserWindow.isDestroyed()) {
        try { browserWindow.hide(); } catch {}
      }
      for (const w of BrowserWindow.getAllWindows()) {
        try { w.webContents?.closeDevTools?.(); } catch {}
      }
      refreshTrayMenu();
    }
  });
  powerMonitor.on('lock-screen', () => {
    desktopPresence?.handleLock?.();
    try { featureManager?.hide?.(); } catch {}
    try { permissionsPanel?.hide?.(); } catch {}
    try { actionHistoryPanel?.hide?.(); } catch {}
    try { previewUndoPanel?.hide?.(); } catch {}
    try { sandboxPanel?.hide?.(); } catch {}
    try { pluginPanel?.hide(); updateManagerPanel?.hide?.(); skydiveFloatingBar?.hide?.(); skydivePanel?.hide?.(); skydiveController?.clearPrivateState?.(); } catch {}
    try { permissionManager?.revokeAll?.('os_lock'); } catch {}
    try { capabilityRegistry?.clearPrivateState?.('os_lock'); } catch {}
  });
  powerMonitor.on('suspend', () => {
    desktopPresence?.handleLock?.();
    try { featureManager?.hide?.(); } catch {}
    try { permissionsPanel?.hide?.(); } catch {}
    try { actionHistoryPanel?.hide?.(); } catch {}
    try { previewUndoPanel?.hide?.(); } catch {}
    try { sandboxPanel?.hide?.(); } catch {}
    try { pluginPanel?.hide(); updateManagerPanel?.hide?.(); skydiveFloatingBar?.hide?.(); skydivePanel?.hide?.(); skydiveController?.clearPrivateState?.(); } catch {}
    try { permissionManager?.revokeAll?.('suspend'); } catch {}
    try { capabilityRegistry?.clearPrivateState?.('os_suspend'); } catch {}
  });

  mediaBrowser = createMediaBrowser({
    isFaceLocked: () => Boolean(faceLockManager?.isLocked?.()),
    log: console,
  });
  mediaBrowser.register();

  reminderService = new ReminderService({
    userDataDir,
    isPrivateOrLocked: () => Boolean(faceLockManager?.isLocked?.() || (googleAuth && !googleAuth.isSignedIn())),
    onFire: (item) => {
      const desktopSent = safeSend(getMainWindow(), 'reminder:fired', item);
      const phone = mobileBridge?.pushToPhones?.({
        type: 'reminder',
        title: `Reminder: ${item.title}`,
        message: item.message || item.title,
        speak: true,
        item,
      });
      refreshTrayMenu();
      return desktopSent || !!phone?.sent;
    },
    log: (...a) => console.log(...a),
  });
  setReminderService(reminderService);
  reminderService.start();

  googleAuth = new DesktopGoogleAuth({
    userDataDir,
    openExternal: (url) => { shell.openExternal(url).catch(() => {}); },
    bringAppForward: () => {
      const target = (loginWindow && !loginWindow.isDestroyed()) ? loginWindow : mainWindow;
      if (target && !target.isDestroyed()) {
        if (target.isMinimized()) target.restore();
        target.show();
        target.focus();
      }
    },
  });

  mobileBridge = new MobileBridge({
    app,
    userDataDir,
    paths,
    getGeminiKey: getAppGeminiKey,
    getGeminiBackupKey: getAppGeminiBackupKey,
    getVoiceBetaManager: () => voiceBetaManager,
    getComputerManager: () => computerManager,
    getMemoryService: () => memoryService,
    getFileMemoryService: () => fileMemoryService,
    getAwarenessManager: () => awarenessManager,
    getFaceLockManager: () => faceLockManager,
    getReminderService: () => reminderService,
    getChatStore: () => chatStore,
    getOrganization: () => organization,
    getGoogleAuth: () => googleAuth,
    getMainWindow,
  });
  if (mobileBridge.enabled) {
    Promise.resolve(mobileBridge.start()).catch((err) => console.warn('[MobileBridge] Startup failed:', err?.message || err));
  }
  Promise.resolve(flowHandle?.bootstrapBridgeSelection?.()).catch(() => {});
  if (chatStore && typeof chatStore.watchExternalChanges === 'function') {
    stopChatsWatcher?.();
    stopChatsWatcher = chatStore.watchExternalChanges(async ({ chats, diskRev }) => {
      console.log(`[Chats] Detected external chats.json update on disk (${chats.length} chats, rev ${diskRev}); syncing RAM & UI.`);
      try { organization?.reconcileExternal?.(chats); } catch {}
      let activeChatId = '';
      try {
        const synced = await flowHandle?.onExternalChatsUpdated?.(chats);
        activeChatId = synced?.activeChatId || flowHandle?.getActiveChatId?.() || '';
      } catch {}
      try { mobileBridge?._scheduleChatSyncPush?.(); } catch {}
      if (!faceLockManager?.isLocked?.()) {
        safeSend(getMainWindow(), 'chats:external-updated', { chats, activeChatId, diskRev });
        safeSend(getMainWindow(), 'organization:changed');
      }
    });
  }
  desktopTextChat = createDesktopTextChatService({
    userDataDir,
    getGeminiKey: getAppGeminiKey,
    getGeminiBackupKey: getAppGeminiBackupKey,
    getVoiceBetaManager: () => voiceBetaManager,
    getOrganization: () => organization,
    getCapabilityRegistry: () => capabilityRegistry,
    getPluginRegistry: () => pluginRegistry,
    getPrivacyShield: () => privacyShield,
    getPermissionManager: () => permissionManager,
    getActionHistory: () => actionHistory,
    confirmOutbound: (preview) => permissionsPanel?.confirmOutboundPreview?.(preview) || Promise.resolve({ approved: false, reason: 'unavailable' }),
    getCustomModels: () => readJsonSafe(paths.getCustomModelsPath(), []),
    getMemoryFiles: () => {
      try {
        const dir = ensureJasmineDirectories(app) || getJasmineBootstrapDir(app);
        const readSafely = (f) => {
          const p = path.join(dir, f);
          return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
        };
        return { soul: readSafely('SOUL.md'), user: readSafely('USER.md'), memory: readSafely('MEMORY.md') };
      } catch {
        return null;
      }
    },
    recallMemories: (query) => {
      try {
        if (!query || !memoryService || typeof memoryService.recall !== 'function') return '';
        const hit = memoryService.recall({ query: String(query).slice(0, 400), mind: 'chat', limit: 6 });
        if (typeof hit === 'string') return hit;
        if (Array.isArray(hit?.items)) {
          return hit.items.map((it) => `- ${String(it?.content || it?.text || it?.summary || '').trim()}`).filter((l) => l.length > 2).join('\n');
        }
        return typeof hit?.context === 'string' ? hit.context : '';
      } catch {
        return '';
      }
    },
    logger: console,
  });
  ipcMain.handle('chat:get-models', async (_event, options) => {
    if (options?.discover !== true) return desktopTextChat.getModels();
    const result = await desktopTextChat.discoverModels(options.force === true);
    return faceLockManager?.isLocked?.() ? {ok:false} : result;
  });
  ipcMain.handle('chat:set-model', async (_event, payload = {}) => {
    const res = desktopTextChat.setModel(payload?.model, payload?.expectedRevision ?? null);
    if (res?.ok) {
      safeSend(getMainWindow(), 'chat:model-changed', { ...res, model: res.selected });
      mobileBridge?._scheduleChatSyncPush?.();
    }
    return res;
  });
  ipcMain.handle('chat:set-thinking', async (_event, payload = {}) => {
    const res = desktopTextChat.setThinking(payload?.thinking, payload?.expectedRevision ?? null);
    if (res?.ok) {
      safeSend(getMainWindow(), 'chat:thinking-changed', res);
    }
    return res;
  });
  let pendingPointer = null;
  function cancelPointer(requestId) {
    const active = pendingPointer;
    if (!active || (requestId && requestId !== active.requestId)) return false;
    active.cancelled = true;
    if (active.id) computerManager?.stop(active.id);
    return true;
  }

  async function manualPointer(event, payload, point) {
    const reply = text => ({ ok:true, text, model:'Jasmine · local pointer' });
    const win = getMainWindow();
    const allowed = () => win && !win.isDestroyed() && event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame && googleAuth?.isSignedIn?.() &&
      faceLockManager && !faceLockManager.isLocked() && emergencyStop && computerManager;
    if (!allowed()) return {ok:false, error:'Desktop access required.'};
    if (point.help || payload.attachments?.length)
      return reply('माउस नहीं चलाया। सिर्फ़ मूव के लिए /pointer move "विंडो का पूरा शीर्षक" X Y लिखें। एक स्क्रीन पर भौतिक पिक्सेल दें। क्लिक नहीं होगा।');
    if (!win.isFocused() || pendingPointer || computerManager.current || voiceBetaManager?._screen)
      return reply('डेस्कटॉप व्यस्त है या Jasmine फ़ोकस में नहीं है। माउस नहीं चलाया।');
    const epoch = emergencyStop.stopEpoch;
    const active = pendingPointer = {requestId:payload.requestId};
    let off;
    try {
      const {response} = await dialog.showMessageBox(win, {
        type:'question', buttons:['Cancel','Move once'], defaultId:0, cancelId:0,
        message:'Move the Windows pointer once? No click.',
        detail:`Window: ${point.title}\nScreen pixels: ${point.x}, ${point.y}\nWhen the HUD says to switch, focus this window manually within 6 seconds. Then release the mouse and keyboard. Esc or Ctrl+Alt+Esc stops.`
      });
      if (active.cancelled || response !== 1 || !allowed() || !emergencyStop.canProceed(epoch) ||
          voiceBetaManager?._screen) return reply('मूव रद्द किया गया।');
      let finish;
      const done = new Promise(resolve => { finish = resolve; });
      off = computerManager.onEvent(ev => {
        if (ev.event === 'task_queued' && ev.source === 'manual-pointer') active.id = ev.id;
        if (active.id && ev.id === active.id && ev.event === 'task_done') finish(ev);
      });
      const result = await computerManager.runTask({
        task:'Switch to target now · 6 seconds · Move only · Esc stops',
        source:'manual-pointer', overlay:true, maxSteps:1
      }, {...point, expires:Date.now()+30000});
      if (!result.ok) return reply('Computer Use उपलब्ध नहीं है या व्यस्त है। माउस नहीं चलाया।');
      const end = await done;
      if (active.cancelled || !allowed() || !emergencyStop.canProceed(epoch))
        return {ok:false,aborted:true};
      return reply(end.status === 'done' && end.verified === 1 && end.attempted === 1
        ? 'माउस की माँगी गई जगह जाँच ली गई। कोई क्लिक नहीं किया।'
        : 'मूव की पुष्टि नहीं हुई। फ़ोकस, विंडो का शीर्षक और पिक्सेल जाँचें।');
    } finally {
      off?.();
      pendingPointer = null;
    }
  }

  ipcMain.handle('voice-beta:guide', (event, packet) => {
    const session=voiceBetaManager?._session;
    const epoch=emergencyStop?.stopEpoch;
    const win=getMainWindow();
    if (packet?.lane==='classic') {
      const owner=win?.webContents, frame=event.senderFrame;
      if (!owner || event.sender!==owner || frame!==owner.mainFrame || !voiceBetaManager ||
          (packet.op!=='transport' && !voiceBetaManager._classicLive))
        return {ok:false};
      const valid=()=>!win.isDestroyed() && win===getMainWindow() && frame===owner.mainFrame &&
        googleAuth?.isSignedIn?.() && faceLockManager && !faceLockManager.isLocked() &&
        emergencyStop?.canProceed(epoch);
      if (packet.op==='transport') return voiceBetaManager.classicTurn(packet,valid);
      if (packet.op==='stop') {
        voiceBetaManager.stopClassic();
        computerManager.guide.stop();
        return {ok:true};
      }
      const result=voiceBetaManager.classicTurn(packet,valid);
      if (!result.ok) return result;
      if (packet.op==='authorize') {
        computerManager.guide.stop('classic:'+packet.id);
        return result;
      }
      if (packet.op==='begin') {
        const drop=()=>voiceBetaManager.revokeClassic();
        const escape=(_,input)=>{if(input?.key==='Escape')voiceBetaManager.stopClassic();};
        owner.on('before-input-event',escape);
        owner.on('did-start-navigation',drop);
        owner.on('render-process-gone',drop);
        voiceBetaManager._classicTurn.release=()=>{
          owner.removeListener('before-input-event',escape);
          owner.removeListener('did-start-navigation',drop);
          owner.removeListener('render-process-gone',drop);
        };
      }
    }
    return computerManager.guide.voice(event,packet,win,() =>
      (packet?.lane==='classic' || (session && session===voiceBetaManager?._session)) &&
      googleAuth?.isSignedIn?.() && faceLockManager && !faceLockManager.isLocked() &&
      emergencyStop?.canProceed(epoch) && !pendingPointer && !computerManager.current &&
      !computerManager.recorder?.active() && !voiceBetaManager?._screen && !voiceBetaManager?._workTasks?.size);
  });

  ipcMain.handle('chat:send-text', async (_event, payload = {}) => {
    const guide = computerManager?.guide;
    // Planner steps cannot fall through to chat, voice, or the action dispatcher.
    if (payload?.plannerGuide) {
      const win=getMainWindow(), epoch=emergencyStop?.stopEpoch;
      if (!guide || !win || win.isDestroyed() || _event.sender!==win.webContents ||
          _event.senderFrame!==win.webContents.mainFrame ||
          !/^plan-[a-f0-9-]{36}$/.test(payload.requestId)) return {ok:false};
      if (payload.plannerGuide==='cancel') return {ok:guide.stop(payload.requestId)};
      const ready=()=>win===getMainWindow() && googleAuth?.isSignedIn?.() && faceLockManager &&
        !faceLockManager.isLocked() && emergencyStop?.canProceed(epoch) && !pendingPointer &&
        !computerManager.current && !computerManager.recorder?.active() && !voiceBetaManager?._screen &&
        !voiceBetaManager?._workTasks?.size;
      if (payload.plannerGuide!=='show' || !ready() || guide.pending || guide.active ||
          typeof payload.prompt!=='string' || !/^\/guide\s+"/i.test(payload.prompt)) return {ok:false};
      return guide.request(_event,payload,win,ready) || {ok:false};
    }
    if (guide) {
      const epoch = emergencyStop?.stopEpoch;
      const result = guide.request(_event, payload, getMainWindow(), () =>
        googleAuth?.isSignedIn?.() && faceLockManager && !faceLockManager.isLocked() &&
        emergencyStop?.canProceed(epoch) && !pendingPointer && !computerManager.current &&
        !computerManager.recorder?.active() && !voiceBetaManager?._screen);
      if (result) return result;
      guide.stop();
    }
    const point = pointerRequest(payload?.prompt);
    if (point) return manualPointer(_event, payload, point);
    return await desktopTextChat.sendStreaming({
      manual: true, verifySelection: true, expectedRevision: payload?.expectedRevision ?? null,
      requestId: payload?.requestId,
      chatId: typeof payload?.chatId === 'string' ? payload.chatId : '',
      prompt: typeof payload?.prompt === 'string' ? payload.prompt : '',
      history: Array.isArray(payload?.history) ? payload.history : [],
      attachments: Array.isArray(payload?.attachments) ? payload.attachments : [],
      model: typeof payload?.model === 'string' ? payload.model : '',
      thinking: typeof payload?.thinking === 'string' ? payload.thinking : '',
      webSearch: Boolean(payload?.webSearch),
      characterName: typeof payload?.characterName === 'string' ? payload.characterName : 'Jasmine',
      characterPrompt: typeof payload?.characterPrompt === 'string' ? payload.characterPrompt : '',
      onChunk: (chunk) => {
        if (!faceLockManager?.isLocked?.()) {
          safeSend(getMainWindow(), 'chat:text-chunk', chunk);
        }
      },
    });
  });
  ipcMain.handle('chat:abort-text', async (_event, payload = {}) => ({
    ok: true,
    aborted: computerManager?.guide?.stop(payload?.requestId) || cancelPointer(payload?.requestId) || desktopTextChat.abort(payload?.requestId || ''),
  }));
  ipcMain.handle('chat:auto-title', async (_event, payload = {}) => {
    const chatId = typeof payload?.chatId === 'string' ? payload.chatId.trim() : '';
    const gen = await desktopTextChat.generateAutoTitle({
      localOnly: true,
      prompt: typeof payload?.prompt === 'string' ? payload.prompt : '',
      reply: typeof payload?.reply === 'string' ? payload.reply : '',
      model: typeof payload?.model === 'string' ? payload.model : '',
    });
    if (gen?.ok && gen.title && chatId && chatId !== 'jasmine-mobile-bridge') {
      try {
        if (mobileBridge && typeof mobileBridge.renameDesktopChat === 'function') {
          if (faceLockManager?.isLocked?.()) return { ok: false };
          const saved = await mobileBridge.renameDesktopChat(chatId, gen.title, { autoTitle: true });
          // New drafts can precede their first autosave. Let the renderer apply
          // the title conditionally in that case, never overwrite a later rename.
          if (!saved.ok && saved.error !== 'missing') return { ok: false };
          if (saved.ok) safeSend(getMainWindow(), 'organization:changed');
        }
      } catch { return { ok: false }; }
    }
    return gen;
  });

  ipcMain.handle('voice-beta:mobile-reply', (_event, payload) => {
    return mobileBridge?.handleVoiceBetaMobileReply?.(payload) || { ok: false };
  });

  localUpdater = new LocalUpdater({
    app,
    beforeInstall: async () => {
      if (!systemHealth) throw Error('Health service not ready for backup');
      await systemHealth.beforeUpdate();
    },
    userDataDir,
    getMainWindow,
    onRequestRestart: async () => {
      if (isQuitting) return;
      isQuitting = true;
      await performTeardown();
      app.exit(0);
    },
  });

  registerDomainHandlers({
    getMediaDir,
    onCommandDone: ({ command, result, durationMs } = {}) => {
      if (durationMs >= 2500) {
        const ok = Boolean(result?.success);
        const out = String(result?.stdout || result?.stderr || command || '').trim().slice(0, 180);
        mobileBridge?.pushTaskNotification?.({
          title: ok ? 'Laptop Command Finished' : 'Laptop Command Failed',
          message: out || (ok ? 'Command completed.' : 'Command failed.'),
          kind: ok ? 'command_done' : 'command_error',
        });
      }
    },
  });
  registerDesktopHandlers();
  registerMainIpcHandlers(paths);
  ipcMain.handle('documents:command', (event, text) => {
    if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents ||
        event.senderFrame !== mainWindow.webContents.mainFrame || !isLocalAppUrl(event.sender.getURL()) ||
        !systemHealth?.can('documents')) return false;
    const cmd = require('../dist/document-commands').parse(text);
    if (!cmd) return false;
    if (cmd.action === 'open') { healthAction('documents'); return true; }
    return systemHealth.documentCommand(cmd);
  });
  ipcMain.handle('recovery:allowed', event =>
    !!mainWindow && !mainWindow.isDestroyed() && event.sender===mainWindow.webContents &&
    event.senderFrame===mainWindow.webContents.mainFrame && systemHealth?.canRepair()===true);

  // Create Main Window
  const { width: workW, height: workH } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workAreaSize;
  const winW = Math.min(1440, Math.max(1024, Math.round(workW * 0.88)));
  const winH = Math.min(900, Math.max(700, Math.round(workH * 0.88)));

  mainWindow = new BrowserWindow({
    width: winW,
    height: winH,
    minWidth: 960,
    minHeight: 640,
    show: false,
    frame: false,
    transparent: false,
    backgroundColor: '#04060a',
    autoHideMenuBar: true,
    title: 'Jasmine AI',
    icon: getAppIconPath(),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: true,
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  setMainWindow(mainWindow);
  faceLockManager.setWindow(mainWindow);
  awarenessManager.setWindow(mainWindow);
  computerManager.setWindow(mainWindow);
  voiceBetaManager.setWindow(mainWindow);
  desktopPresence.attachMainWindow(mainWindow);

  attachWindowSecurity(mainWindow);
  mainWindow.on('maximize', () => safeSend(mainWindow, 'window:maximized-changed', true));
  mainWindow.on('unmaximize', () => safeSend(mainWindow, 'window:maximized-changed', false));

  const startHidden = process.argv.includes('--hidden');
  mainWindow.once('ready-to-show', () => {
    if (startHidden && appTray && !appTray.isDestroyed?.()) {
      hideToTrayOnClose = true;
      refreshTrayMenu();
      return;
    }
    mainWindow.show();
    mainWindow.focus();
    setTimeout(() => {
      try {
        if (googleAuth?.isSignedIn?.() && !faceLockManager?.isLocked?.() && !voiceBetaManager?.getStatus?.()?.running) {
          voiceBetaManager?.start?.({});
        }
      } catch {}
    }, 1500);
  });

  let rendererCrashHistory = [];
  let rendererRecovering = false;
  const RENDERER_RELOAD_WINDOW_MS = 180_000;
  const MAX_AUTO_RELOADS = 2;

  mainWindow.on('unresponsive', () => systemHealth?.doctor.note('renderer_unresponsive'));
  mainWindow.webContents.on('render-process-gone', async (_event, details) => {
    if (!isQuitting && details?.reason !== 'clean-exit') systemHealth?.doctor.note('renderer_crash');
    const freeMB = Math.round(os.freemem() / (1024 * 1024));
    const totalMB = Math.round(os.totalmem() / (1024 * 1024));
    const reason = details?.reason || 'unknown';
    console.error('[Main] Renderer process gone:', reason, details?.exitCode, `(Free RAM: ${freeMB}/${totalMB} MB)`);
    try { awarenessManager?.setWindow?.(null); } catch {}
    if (!mainWindow || mainWindow.isDestroyed() || isQuitting) return;

    const now = Date.now();
    rendererCrashHistory = rendererCrashHistory.filter((ts) => now - ts < RENDERER_RELOAD_WINDOW_MS);
    if (reason !== 'clean-exit' && !rendererRecovering && rendererCrashHistory.length < MAX_AUTO_RELOADS) {
      rendererCrashHistory.push(now);
      rendererRecovering = true;
      const attempt = rendererCrashHistory.length;
      try {
        await new Promise((r) => setTimeout(r, 600));
        if (!mainWindow || mainWindow.isDestroyed() || isQuitting) return;
        if (reason === 'oom') {
          try { await mainWindow.webContents.session?.clearCache?.(); } catch {}
          try { await mainWindow.webContents.session?.clearCodeCaches?.({}); } catch {}
        }
        await loadWindowUrlSafe(mainWindow, getAppPageUrl(), 'mainWindow reload');
        try {
          setMainWindow(mainWindow);
          faceLockManager?.setWindow?.(mainWindow);
          awarenessManager?.setWindow?.(mainWindow);
          computerManager?.setWindow?.(mainWindow);
          voiceBetaManager?.setWindow?.(mainWindow);
        } catch {}
        safeSend(mainWindow, 'jasmine-recovery', { type: 'renderer-reloaded', reason, attempt });
        return;
      } catch (reloadErr) {
        console.error('[Main] Auto-reload failed:', reloadErr?.message || reloadErr);
      } finally {
        rendererRecovering = false;
      }
    }

    const oomHint = reason === 'oom'
      ? ` Free RAM: ${freeMB}/${totalMB} MB (system virtual memory or background apps may be low).`
      : '';
    const choice = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Reload Jasmine', 'Quit Jasmine'],
      defaultId: 0,
      cancelId: 1,
      title: 'Jasmine stopped unexpectedly',
      message: 'The Jasmine interface crashed repeatedly.',
      detail: `Reason: ${reason}.${oomHint} Reloading keeps your background agents running.`,
    }).catch(() => ({ response: 1 }));
    if (choice.response === 0) {
      rendererCrashHistory = [];
      await loadWindowUrlSafe(mainWindow, getAppPageUrl(), 'mainWindow manual reload');
      try {
        setMainWindow(mainWindow);
        faceLockManager?.setWindow?.(mainWindow);
        awarenessManager?.setWindow?.(mainWindow);
        computerManager?.setWindow?.(mainWindow);
        voiceBetaManager?.setWindow?.(mainWindow);
      } catch {}
    } else {
      isQuitting = true;
      app.quit();
    }
  });

  hideToTrayOnClose = Boolean(readJsonSafe(path.join(userDataDir, 'tray_settings.json'), { hideToTrayOnClose: false }).hideToTrayOnClose);

  mainWindow.on('close', async (event) => {
    if (isQuitting) return;
    if (hideToTrayOnClose && appTray && !appTray.isDestroyed?.()) {
      event.preventDefault();
      mainWindow.hide();
      refreshTrayMenu();
      return;
    }
    event.preventDefault();
    isQuitting = true;
    await Promise.race([
      showClosingOverlay(mainWindow),
      new Promise((resolve) => setTimeout(resolve, 400)),
    ]);
    await performTeardown();
    app.exit(0);
  });

  try {
    const iconPath = getAppIconPath();
    if (iconPath) {
      appTray = new Tray(iconPath);
      appTray.setToolTip('Jasmine AI');
      appTray.on('double-click', () => {
        if (!googleAuth?.isSignedIn?.()) {
          try { revealLoginWindow?.(); } catch {}
          return;
        }
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      });
      refreshTrayMenu();
    }
  } catch (err) {
    console.warn('[Tray] Could not create tray icon:', err.message);
  }

  try {
    globalShortcut.register('CommandOrControl+Shift+J', () => {
      if (!googleAuth?.isSignedIn?.()) {
        try { revealLoginWindow?.(); } catch {}
        return;
      }
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      if (!faceLockManager?.isLocked?.()) {
        safeSend(mainWindow, 'wake-word-detected', { type: 'WAKE_WORD', text: 'hotkey', command: '' });
      }
    });
  } catch (err) {
    console.warn('[Hotkey] Could not register Ctrl+Shift+J:', err.message);
  }

  try {
    globalShortcut.register('CommandOrControl+Shift+Space', () => {
      if (!googleAuth?.isSignedIn?.() || faceLockManager?.isLocked?.() || !systemHealth?.can('dashboard')) return;
      skydiveFloatingBar?.toggle?.();
    });
  } catch (err) {
    console.warn('[Hotkey] Could not register Ctrl+Shift+Space:', err.message);
  }

  const showLoginWindow = () => {
    if (loginWindow && !loginWindow.isDestroyed()) {
      loginWindow.show();
      loginWindow.focus();
      return;
    }
    loginWindow = new BrowserWindow({
      width: 500,
      height: 670,
      resizable: false,
      maximizable: false,
      frame: false,
      autoHideMenuBar: true,
      backgroundColor: '#05080f',
      title: 'Sign in · Jasmine AI',
      icon: getAppIconPath(),
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        preload: path.join(__dirname, 'login-preload.js'),
      },
    });
    attachWindowSecurity(loginWindow);
    loginWindow.on('closed', () => {
      loginWindow = null;
      if (!isQuitting && !googleAuth?.isSignedIn?.()) {
        isQuitting = true;
        performTeardown().finally(() => app.exit(0));
      }
    });
    loginWindow.loadFile(path.join(__dirname, 'login.html')).catch(() => {});
  };
  revealLoginWindow = showLoginWindow;

  ipcMain.handle('desktop-google-auth:status', async () => googleAuth.getPublicStatus());
  ipcMain.handle('desktop-google-auth:bridge-qr', async (event) => {
    if (!mobileBridge || !loginWindow || loginWindow.isDestroyed()) return { ok: false };
    if (event.sender !== loginWindow.webContents || googleAuth?.isSignedIn?.() || faceLockManager?.isLocked?.()) {
      return { ok: false };
    }
    try {
      const snap = await mobileBridge.getStatusSnapshot({ includeQr: true });
      return snap && snap.qrDataUrl ? { ok: true, qrDataUrl: snap.qrDataUrl } : { ok: false };
    } catch {
      return { ok: false };
    }
  });
  ipcMain.handle('desktop-google-auth:save-oauth', async (_e, cfg) => googleAuth.saveOAuthConfig(cfg || {}));
  ipcMain.handle('desktop-google-auth:browser-signin', async (_e, cfg) => await googleAuth.startBrowserSignIn(cfg || {}));
  ipcMain.handle('desktop-google-auth:approve-mobile', async (_e, id) => googleAuth.approveMobileSignIn(id));
  ipcMain.handle('desktop-google-auth:reject-mobile', async () => googleAuth.rejectMobileSignIn());
  ipcMain.handle('desktop-google-auth:quit', async () => {
    isQuitting = true;
    await performTeardown();
    app.exit(0);
  });

  googleAuth.on('changed', (status) => {
    if (loginWindow && !loginWindow.isDestroyed()) {
      safeSend(loginWindow, 'desktop-google-auth:changed', status);
    }
    refreshTrayMenu();
  });
  googleAuth.on('signed-in', async () => {
    if (loginWindow && !loginWindow.isDestroyed()) {
      loginWindow.close();
      loginWindow = null;
    }
    if (!mainAppLoaded && mainWindow && !mainWindow.isDestroyed()) {
      mainAppLoaded = true;
      await loadWindowUrlSafe(mainWindow, getAppPageUrl(), 'mainWindow');
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
    resumeWakeWordIfEnabled();
    refreshTrayMenu();
  });
  googleAuth.on('signed-out', () => {
    stopLocalPanel();
    systemHealth?.hide();
    try { featureManager?.hide?.(); } catch {}
    try { permissionsPanel?.hide?.(); } catch {}
    try { actionHistoryPanel?.hide?.(); } catch {}
    try { previewUndoPanel?.hide?.(); } catch {}
    try { sandboxPanel?.hide?.(); } catch {}
    try { pluginPanel?.hide(); updateManagerPanel?.hide?.(); skydiveFloatingBar?.hide?.(); skydivePanel?.hide?.(); skydiveController?.clearPrivateState?.(); } catch {}
    try { permissionManager?.revokeAll?.('signed_out'); } catch {}
    try { capabilityRegistry?.clearPrivateState?.('signed_out'); } catch {}
    try { mobileBridge?.revokeAllDeviceSessions?.('Signed out on laptop.'); } catch {}
    try { voiceBetaManager?.leave?.(); } catch {}
    try { desktopTextChat?.abort?.(); } catch {}
    try { computerManager?.stop?.(); } catch {}
    try { stopWakeWordDetector({ preservePaused: false }); } catch {}
    try { desktopPresence?.handleLock?.(); } catch {}
    if (browserWindow && !browserWindow.isDestroyed()) {
      try { browserWindow.close(); } catch {}
    }
    mainAppLoaded = false;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
      mainWindow.loadURL('about:blank').catch(() => {});
    }
    showLoginWindow();
    refreshTrayMenu();
  });

  if (googleAuth.isSignedIn()) {
    mainAppLoaded = true;
    await loadWindowUrlSafe(mainWindow, getAppPageUrl(), 'mainWindow');
  } else {
    showLoginWindow();
  }
  try {
    systemHealth = require('./services/health/system').attachSystem({
      updating:()=>Boolean(localUpdater?.isInstalling),
      getPreviewService: () => previewService,
      getUndoService: () => undoService,
      app, BrowserWindow, dialog, shell, safeStorage: require('electron').safeStorage, powerMonitor,
      ipcMain,getKey:getAppGeminiKey,getModel:()=>getSelectedGeminiModel({userDataDir,voiceBetaManager}),
      root: userDataDir, bootstrap: bootstrapDir, markdown: path.join(memoryRootFor(app.getPath('appData')), 'local'),
      memory: memoryService, voice: voiceBetaManager, bridge: mobileBridge,
      win: () => mainAppLoaded && mainWindow && !mainWindow.isDestroyed() &&
        isLocalAppUrl(mainWindow.webContents.getURL()) ? mainWindow : null,
      signedIn: () => googleAuth?.isSignedIn?.(),
      locked: () => faceLockManager?.isLocked?.() !== false, quitting: () => isQuitting,
    });
    try {
      const { CapabilityRegistry } = require('./services/capabilities/registry');
      const { createFeatureManager } = require('./services/capabilities/feature-manager');
      const { PermissionManager } = require('./services/permissions/permission-manager');
      const { PrivacyShield } = require('./services/permissions/privacy-shield');
      const { createPermissionsPanel } = require('./services/permissions/panel-manager');
      const { ActionHistory } = require('./services/actions/action-history');
      const { EmergencyStopController } = require('./services/actions/emergency-stop');
      const { createActionHistoryPanel } = require('./services/actions/panel-manager');
      const { PreviewService } = require('./services/preview/preview-service');
      const { UniversalUndoService } = require('./services/preview/undo-service');
      const { createPreviewUndoPanel } = require('./services/preview/panel-manager');
      const { IsolatedSandboxRunner } = require('./services/sandbox/isolated-runner');
      const { AutomaticTestService } = require('./services/sandbox/auto-tester');
      const { createSandboxPanel } = require('./services/sandbox/panel-manager');
      const { UpdateManagerService } = require('./services/updater/update-manager');
      const { createUpdateManagerPanel } = require('./services/updater/panel-manager');
      const { SkydiveDriveManager } = require('./services/skydive/drive-manager');
      const { SkydiveController } = require('./services/skydive/skydive-controller');
      const { createSkydivePanel } = require('./services/skydive/panel-manager');
      const { createSkydiveFloatingBar } = require('./services/skydive/floating-bar-manager');
      const legacyInventory = require('./services/feature-inventory');
      const resolveActiveProjectId = () => {
        try {
          const activeChat = flowHandle?.getActiveChatId?.() || '';
          return activeChat ? (organization?.getProjectForChat?.(activeChat)?.id || '') : '';
        } catch { return ''; }
      };
      actionHistory = new ActionHistory({
        userDataDir,
        isSignedIn: () => Boolean(googleAuth?.isSignedIn?.()),
        isLocked: () => faceLockManager?.isLocked?.() !== false,
        logger: console,
      });
      previewService = new PreviewService({
        userDataDir,
        isSignedIn: () => Boolean(googleAuth?.isSignedIn?.()),
        isLocked: () => faceLockManager?.isLocked?.() !== false,
        actionHistory,
        logger: console,
      });
      undoService = new UniversalUndoService({
        userDataDir,
        isSignedIn: () => Boolean(googleAuth?.isSignedIn?.()),
        isLocked: () => faceLockManager?.isLocked?.() !== false,
        actionHistory,
        logger: console,
      });
      isolatedSandboxRunner = new IsolatedSandboxRunner({ logger: console });
      autoTester = new AutomaticTestService({
        sandboxRunner: isolatedSandboxRunner,
        userDataDir,
        isSignedIn: () => Boolean(googleAuth?.isSignedIn?.()),
        isLocked: () => faceLockManager?.isLocked?.() !== false,
        actionHistory,
        logger: console,
      });
      const localProgramsRoot = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Jasmine AI') : '';
      const deviceReleasesRoot = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'JasmineAI', 'Releases') : '';
      const runningRootDir = app.isPackaged ? path.dirname(process.resourcesPath) : path.resolve(__dirname, '..', '..');
      const isInstalledRuntime = Boolean(localProgramsRoot && path.resolve(runningRootDir).toLowerCase() === path.resolve(localProgramsRoot).toLowerCase());
      const projectRootCandidate = isInstalledRuntime ? '' : runningRootDir;
      updateManager = new UpdateManagerService({
        projectDir: projectRootCandidate,
        installedDir: localProgramsRoot,
        releasesDir: deviceReleasesRoot,
        backupsDir: projectRootCandidate ? path.join(projectRootCandidate, 'Previous-Updates', 'Local-Patches') : '',
        getRunningVersion: () => app.getVersion(),
        isSignedIn: () => Boolean(googleAuth?.isSignedIn?.()),
        isLocked: () => faceLockManager?.isLocked?.() !== false,
        actionHistory,
        logger: console,
      });
      skydiveDriveManager = new SkydiveDriveManager({
        userDataDir,
        getSelectedModel: () => getSelectedGeminiModel({ userDataDir, voiceBetaManager }),
        getGeminiKey: getAppGeminiKey,
        getComputerOverlay: () => computerOverlay,
        getActionHistory: () => actionHistory,
        logger: console,
      });
      skydiveController = new SkydiveController({
        getComputerManager: () => computerManager,
        getComputerOverlay: () => computerOverlay,
        getEmergencyStop: () => emergencyStop,
        getActionHistory: () => actionHistory,
        getMainWindow,
        driveManager: skydiveDriveManager,
        dialog,
        shell,
        isSignedIn: () => Boolean(googleAuth?.isSignedIn?.()),
        isLocked: () => faceLockManager?.isLocked?.() !== false,
        logger: console,
      });
      emergencyStop = new EmergencyStopController({
        actionHistory,
        lanes: {
          desktopChat: () => {stopLocalPanel();return desktopTextChat?.abort?.();},
          voiceAndWork: () => voiceBetaManager?.emergencyStopAll?.(),
          computer: () => { try { skydiveDriveManager?.stop?.(); } catch {} return computerManager?.stop?.(); },
          mobile: () => mobileBridge?.cancelLiveMobileTurn?.('Emergency Stop triggered on laptop.'),
        },
        logger: console,
      });
      permissionManager = new PermissionManager({
        userDataDir,
        isSignedIn: () => Boolean(googleAuth?.isSignedIn?.()),
        isLocked: () => faceLockManager?.isLocked?.() !== false,
        getAccountId: () => String(googleAuth?.getUser?.()?.email || googleAuth?.getUser?.()?.id || 'local'),
        getProjectId: resolveActiveProjectId,
        logger: console,
      });
      privacyShield = new PrivacyShield({
        userDataDir,
        isSignedIn: () => Boolean(googleAuth?.isSignedIn?.()),
        isLocked: () => faceLockManager?.isLocked?.() !== false,
        logger: console,
      });
      capabilityRegistry = new CapabilityRegistry({
        getVersion: () => app.getVersion(),
        getLegacyText: () => legacyInventory(),
        isSignedIn: () => Boolean(googleAuth?.isSignedIn?.()),
        isLocked: () => faceLockManager?.isLocked?.() !== false,
        getAccountId: () => String(googleAuth?.getUser?.()?.email || googleAuth?.getUser?.()?.id || 'local'),
        getProjectId: resolveActiveProjectId,
        providers: {
          voice: () => {
            const st = voiceBetaManager?.getStatus?.() || {};
            const cfg = voiceBetaManager?.getConfig?.() || {};
            const screenMode = typeof cfg.screen === 'object' ? (cfg.screen?.chosen || 'off') : (cfg.screen || 'off');
            return {
              installed: true,
              running: Boolean(st.running),
              inCall: Boolean(voiceBetaManager?._session),
              hasApiKey: Boolean(getAppGeminiKey()),
              screenMode,
              liveScreenWatch: Boolean(cfg.liveScreenWatch),
            };
          },
          desktopChat: () => ({ hasApiKey: Boolean(getAppGeminiKey()) }),
          memory: () => ({
            ready: Boolean(memoryService?.ready),
            paused: Boolean(memoryService?.store?.isPaused?.()),
            busy: Boolean(memoryService?.busy),
          }),
          mobile: () => {
            let connectedClients = 0;
            try {
              for (const [, c] of (mobileBridge?.clients?.entries?.() || [])) {
                if (c?.authed) connectedClients += 1;
              }
            } catch {}
            return {
              enabled: Boolean(mobileBridge?.enabled),
              connectedClients,
              pairedDevices: Object.keys(mobileBridge?.boundDevices || {}).length,
            };
          },
          documents: () => ({ available: Boolean(systemHealth) }),
          studio: () => ({ available: Boolean(systemHealth), busy: Boolean(localUpdater?.isInstalling) }),
          health: () => ({ available: Boolean(systemHealth) }),
          permissions: () => {
            const ps = privacyShield?.getStatus?.();
            const pm = permissionManager?.getSnapshot?.();
            return {
              available: Boolean(ps && pm),
              shieldEnabled: Boolean(ps?.enabled),
              activeGrants: Array.isArray(pm?.activeGrants) ? pm.activeGrants.length : 0,
            };
          },
          actions: () => {
            const ah = actionHistory?.getSnapshot?.({ limit: 1 });
            const es = emergencyStop?.getStatus?.();
            return {
              available: Boolean(ah && es),
              total: Number(ah?.total) || 0,
              activeCount: Number(ah?.activeCount) || 0,
              queuedJobs: Number(es?.queuedJobs) || 0,
            };
          },
          previewUndo: () => {
            const ps = previewService?.getSnapshot?.({ limit: 1 });
            const us = undoService?.getSnapshot?.({ limit: 40 });
            return {
              available: Boolean(ps && us),
              pendingPreviews: Number(ps?.pendingCount) || 0,
              undoableCount: Number(us?.undoableCount) || 0,
            };
          },
          sandboxTesting: () => {
            const snap = autoTester?.getSnapshot?.({ limit: 1 });
            return {
              available: Boolean(snap?.availability?.available),
              passedSuites: Number(snap?.passedSuites) || 0,
              blockedSuites: Number(snap?.blockedSuites) || 0,
            };
          },
          updateManager: () => {
            const snap = updateManager?.getSnapshot?.();
            return {
              available: Boolean(snap?.authorized),
              projectVersion: snap?.copies?.projectCopy?.version || 'unknown',
              installedVersion: snap?.copies?.installedCopy?.version || 'unknown',
              inSync: Boolean(snap?.copies?.inSync),
              rollbackCount: Number(snap?.rollback?.count) || 0,
            };
          },
          skydive: () => {
            const snap = skydiveController?.getSnapshot?.();
            return {
              available: Boolean(snap?.authorized),
              phase: snap?.phase || 'idle',
              appCount: Array.isArray(snap?.apps) ? snap.apps.length : 0,
            };
          },
          plugins: () => pluginRegistry?.snapshot() || { ok: false },
          skills: () => getSkillsLibrary().snapshotReadOnly(),
          sessionTools: () => ({
            desktop: voiceBetaManager?.getRegisteredToolNames?.() || [],
            mobile: mobileBridge?.enabled ? ['chat', 'voice', 'files', 'notes_tasks_reminders'] : [],
          }),
        },
        logger: console,
      });
      permissionsPanel = createPermissionsPanel({
        permissionManager,
        privacyShield,
        userDataDir,
        getVersion: () => app.getVersion(),
        BrowserWindow,
        ipcMain,
        dialog,
        can: () => Boolean(systemHealth?.can?.('dashboard')),
        onChanged: () => {
          try { capabilityRegistry?.invalidate?.('permissions_privacy_changed'); } catch {}
          refreshTrayMenu();
        },
        logger: console,
      });
      actionHistoryPanel = createActionHistoryPanel({
        actionHistory,
        emergencyStop,
        userDataDir,
        getVersion: () => app.getVersion(),
        BrowserWindow,
        ipcMain,
        dialog,
        can: () => Boolean(systemHealth?.can?.('dashboard')),
        onChanged: () => {
          try { capabilityRegistry?.invalidate?.('actions_changed'); } catch {}
          refreshTrayMenu();
        },
        logger: console,
      });
      previewUndoPanel = createPreviewUndoPanel({
        previewService,
        undoService,
        userDataDir,
        getVersion: () => app.getVersion(),
        BrowserWindow,
        ipcMain,
        dialog,
        can: () => Boolean(systemHealth?.can?.('dashboard')),
        onChanged: () => {
          try { capabilityRegistry?.invalidate?.('preview_undo_changed'); } catch {}
          refreshTrayMenu();
        },
        logger: console,
      });
      sandboxPanel = createSandboxPanel({
        autoTester,
        userDataDir,
        getVersion: () => app.getVersion(),
        BrowserWindow,
        ipcMain,
        dialog,
        can: () => Boolean(systemHealth?.can?.('dashboard')),
        onChanged: () => {
          try { capabilityRegistry?.invalidate?.('sandbox_changed'); } catch {}
          refreshTrayMenu();
        },
        logger: console,
      });
      updateManagerPanel = createUpdateManagerPanel({
        updateManager,
        userDataDir,
        getVersion: () => app.getVersion(),
        BrowserWindow,
        ipcMain,
        dialog,
        can: () => Boolean(systemHealth?.can?.('dashboard')),
        onChanged: () => {
          try { capabilityRegistry?.invalidate?.('update_manager_changed'); } catch {}
          refreshTrayMenu();
        },
        logger: console,
      });
      skydiveFloatingBar = createSkydiveFloatingBar({
        skydiveController,
        openFullPanel: () => skydivePanel?.open?.(),
        getVersion: () => app.getVersion(),
        BrowserWindow,
        ipcMain,
        screen,
        can: () => Boolean(systemHealth?.can?.('dashboard')),
        logger: console,
      });
      skydivePanel = createSkydivePanel({
        skydiveController,
        openFloatingBar: () => skydiveFloatingBar?.show?.(),
        userDataDir,
        getVersion: () => app.getVersion(),
        BrowserWindow,
        ipcMain,
        dialog,
        can: () => Boolean(systemHealth?.can?.('dashboard')),
        onChanged: () => {
          try { capabilityRegistry?.invalidate?.('skydive_changed'); } catch {}
          refreshTrayMenu();
        },
        logger: console,
      });
      mobileBridge?.setPrivacyShield?.(privacyShield);
      mobileBridge?.setPermissionManager?.(permissionManager);
      const pushSkillsSyncToVoice = async () => {
        try {
          const snap = getSkillsLibrary().snapshotReadOnly();
          if (!snap.ok) return voiceBetaManager?.syncLiveSkills?.([], {});
          const allowedNames = snap.skills.filter((s) => s.usable).map((s) => s.name);
          const aliases = {};
          for (const s of snap.skills) {
            if (s.displayName && s.displayName !== s.name) aliases[s.displayName] = s.name;
          }
          return await voiceBetaManager?.syncLiveSkills?.(allowedNames, aliases);
        } catch {
          return null;
        }
      };
      const { PluginRegistry } = require('./services/plugins/registry');
      const { createPluginPanel } = require('./services/plugins/panel-manager');
      const canManagePlugins = () => Boolean(systemHealth?.can?.('dashboard') &&
        googleAuth?.isSignedIn?.() && faceLockManager?.isLocked?.() === false);
      pluginRegistry = new PluginRegistry({
        userDataDir, photoRoot: process.resourcesPath, skills: getSkillsLibrary(), permissions: permissionManager, tester: autoTester,
        stop: emergencyStop, can: canManagePlugins,
        sessionNames: () => voiceBetaManager?.getRegisteredToolNames?.() || [],
        changed: kind => {
          if (kind === 'skills') pushSkillsSyncToVoice().catch(() => {});
          capabilityRegistry.invalidate('plugin_manager_changed');
          pluginPanel?.refresh();
        },
      });
      pluginPanel = createPluginPanel({ BrowserWindow, ipcMain, dialog, registry: pluginRegistry, costManager, can: canManagePlugins });
      getSkillsLibrary().pluginNameTaken = name => pluginRegistry.hasName(name);
      voiceBetaManager?.setPluginRegistry(pluginRegistry);
      voiceBetaManager?.setSkydiveController?.(skydiveController);
      ipcMain.handle('plugins:voice', (event, payload) => sidebarRequest(event, async () => {
        if (typeof payload?.name === 'string' && payload.name.startsWith('jplugin_skydive_')) {
          if (!skydiveController) return { ok: false, text: 'Skydive is unavailable right now.' };
          return await skydiveController.dispatchVoiceTool({
            name: payload.name,
            text: payload?.text,
            openPanel: () => skydivePanel?.open?.(),
          });
        }
        if (typeof payload?.name === 'string' && payload.name.startsWith('jplugin_photo_')) {
          try {
            const request = pluginRegistry.photos.route(payload.name, payload.text);
            if (request && pluginPanel.open(request)) return { ok: true,
              text: request.id ? 'Existing photo tool selected in Desktop My tools. Owner must choose files and approve.' :
                'Photo draft requested on Desktop. Check the sample and approve there. Nothing installed or saved by voice.' };
          } catch {}
          return { ok: false, text: 'Photo tool unavailable. Use Desktop Tool Manager. Do not retry.' };
        }
        const result = pluginRegistry.dispatch('voice', payload?.name, payload?.text);
        return result.ok ? result : { ok: false, text: 'Tool disabled or unavailable. Do not retry.' };
      }));
      setSkillsMutationListener(({ action, name }) => {
        pluginPanel?.refresh();
        try { capabilityRegistry?.invalidate?.(`skills_${action}:${name}`); } catch {}
        pushSkillsSyncToVoice().catch(() => {});
      });
      voiceBetaManager?.setCapabilityRegistry?.(capabilityRegistry);
      mobileBridge?.setCapabilityRegistry?.(capabilityRegistry);
      featureManager = createFeatureManager({
        registry: capabilityRegistry,
        getSkillsLibrary,
        userDataDir,
        BrowserWindow,
        ipcMain,
        can: () => Boolean(systemHealth?.can?.('dashboard')),
        openLegacyDialog: openLegacyFeaturesDialog,
        openSkillsEditor: () => {
          const w = getMainWindow();
          if (w && !w.isDestroyed()) {
            w.show();
            w.focus();
            safeSend(w, 'skills:open-editor');
            return true;
          }
          return false;
        },
        isVoiceActive: () => Boolean(voiceBetaManager?._session || voiceBetaManager?.getStatus?.()?.running),
        onSkillsChanged: async ({ allowedNames }) => {
          pluginPanel?.refresh();
          const aliases = {};
          try {
            const snap = getSkillsLibrary().snapshotReadOnly();
            if (snap.ok) {
              for (const s of snap.skills) {
                if (s.displayName && s.displayName !== s.name) aliases[s.displayName] = s.name;
              }
            }
          } catch {}
          const syncRes = await voiceBetaManager?.syncLiveSkills?.(allowedNames, aliases);
          refreshTrayMenu();
          return syncRes;
        },
        logger: console,
      });
    } catch (capErr) {
      console.warn('[Capabilities] Live Feature Manager unavailable; using legacy dialog:', capErr?.message || capErr);
    }
    refreshTrayMenu();
  } catch { console.warn('[Health] System monitor unavailable'); }
  localUpdater?.start?.();

  // Optionally start Wake Word if enabled in settings (only when signed in & unlocked)
  const wakeCfg = readJsonSafe(path.join(userDataDir, 'wake_word_settings.json'), { enabled: false, name: 'Jasmine' });
  if (wakeCfg.enabled && googleAuth.isSignedIn() && !faceLockManager?.isLocked?.()) {
    startWakeWordDetector(wakeCfg.name, wakeCfg.deviceIndex ?? null, Boolean(wakeCfg.cloudStt));
  }
  Promise.resolve().then(() => getMachineId({
    userDataDir,
    si: {
      cpu: () => require('systeminformation').cpu(),
      diskLayout: () => require('systeminformation').diskLayout(),
    },
  })).catch(() => {});
});

function isDisallowedWebviewUrl(rawUrl) {
  const src = String(rawUrl || '').trim();
  if (!src || src === 'about:blank') return false;
  try {
    const u = new URL(src);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return true;
    const host = (u.hostname || '').replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;
    const { isPrivateIpAddress } = require('./services/command-safety');
    if (require('net').isIP(host) && isPrivateIpAddress(host)) return true;
    if (/^(?:0\.|127\.)/.test(host)) return true;
    if (isBlockedUrl(src)) return true;
    return false;
  } catch {
    return true;
  }
}

app.on('will-attach-webview', (event, webPreferences, params) => {
  delete webPreferences.preload;
  delete webPreferences.preloadURL;
  webPreferences.nodeIntegration = false;
  webPreferences.nodeIntegrationInSubFrames = false;
  webPreferences.contextIsolation = true;
  webPreferences.sandbox = true;
  const src = String(params?.src || '').trim();
  if (src && isDisallowedWebviewUrl(src)) {
    event.preventDefault();
  }
});

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() !== 'webview') return;
  contents.on('will-navigate', (navEvent, navUrl) => {
    if (isDisallowedWebviewUrl(navUrl)) navEvent.preventDefault();
  });
  contents.on('will-redirect', (navEvent, navUrl) => {
    if (isDisallowedWebviewUrl(navUrl)) navEvent.preventDefault();
  });
  contents.setWindowOpenHandler(({ url: openUrl }) => {
    if (!isDisallowedWebviewUrl(openUrl)) {
      shell.openExternal(openUrl).catch(() => {});
    }
    return { action: 'deny' };
  });
});

app.on('before-quit', () => {
  try { skydivePanel?.close?.(); } catch {}
  try { skydiveController?.dispose?.(); } catch {}
  try { pluginPanel?.close(); } catch {}
  try { updateManagerPanel?.close?.(); } catch {}
  try { updateManager?.dispose?.(); } catch {}
  try { sandboxPanel?.close?.(); } catch {}
  try { autoTester?.dispose?.(); } catch {}
  try { previewUndoPanel?.close?.(); } catch {}
  try { undoService?.dispose?.(); } catch {}
  try { previewService?.dispose?.(); } catch {}
  try { actionHistoryPanel?.close?.(); } catch {}
  try { emergencyStop?.dispose?.(); } catch {}
  try { actionHistory?.dispose?.(); } catch {}
  try { permissionsPanel?.close?.(); } catch {}
  try { permissionManager?.dispose?.(); } catch {}
  try { privacyShield?.dispose?.(); } catch {}
  try { featureManager?.close?.(); } catch {}
  try { capabilityRegistry?.dispose?.(); } catch {}
  systemHealth?.close();
  isQuitting = true;
  try { stopChatsWatcher?.(); } catch {}
  if (chatStore) chatStore.flushSync();
});

let gpuCrashTimestamps = [];
app.on('child-process-gone', (_event, details) => {
  const type = details?.type || 'unknown';
  const reason = details?.reason || 'unknown';
  console.warn('[Main] Child process gone:', type, reason, details?.exitCode ?? '');
  if (type === 'GPU' && reason !== 'clean-exit' && !isQuitting) {
    const now = Date.now();
    gpuCrashTimestamps = gpuCrashTimestamps.filter((ts) => now - ts < 180_000);
    gpuCrashTimestamps.push(now);
    try {
      if (desktopPresence?.wallpaper) {
        console.warn('[Main] Stopping WebGL wallpaper temporarily after GPU child exit to keep UI responsive.');
        desktopPresence._stopWallpaper?.();
      }
    } catch {}
    if (gpuCrashTimestamps.length >= 2) {
      try {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
          win.webContents.invalidate?.();
        }
      } catch {}
    }
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
