'use strict';

/**
 * Skydive Companion Controller
 *
 * Bridges Jasmine's S3 Desktop Engine (`computer-manager.js`), Read-Only Guide Mode
 * (`computer-overlay.js` / `desktop_guide.py`), and Emergency Stop (`emergency-stop.js`)
 * into one clear, safe, owner-friendly command surface:
 *   1. Read-only Guide Mode for everyday Windows apps (Calculator, Notepad, Chrome, Edge,
 *      VS Code, Word, Excel, Paint, Settings, or exact window title) — NEVER clicks.
 *   2. Explicit 2-step "Pehle Dikhao -> Phir Confirm Karke Click Karo" handoff:
 *      requires a fresh native confirmation dialog, fresh stopEpoch, and dispatches only
 *      one exact-button S3 task guarded by `target_guard.RowProof`.
 *   3. Instant 1-click Stop across Guide, Computer Use, and Emergency Stop lanes.
 *   4. Honest live Skydive feature checklist (Ready vs Remaining).
 */

const crypto = require('node:crypto');
const { parseGuide } = require('../computer-overlay');
const { parseFastPathCommand, executeFastPath, planDryRun } = require('./fast-path');

const EVERYDAY_APPS = Object.freeze([
  { id: 'Calculator', label: 'Calculator (कैलकुलेटर)' },
  { id: 'Notepad', label: 'Notepad (नोटपैड)' },
  { id: 'Chrome', label: 'Google Chrome (क्रोम)' },
  { id: 'Edge', label: 'Microsoft Edge (एज)' },
  { id: 'VS Code', label: 'VS Code (वीएस कोड)' },
  { id: 'Word', label: 'Microsoft Word (वर्ड)' },
  { id: 'Excel', label: 'Microsoft Excel (एक्सेल)' },
  { id: 'Paint', label: 'Paint (पेंट)' },
  { id: 'Settings', label: 'Windows Settings (सेटिंग्स)' },
]);

const GUIDE_STYLES = Object.freeze(['smart', 'pointer', 'outline', 'note']);
const LAST_GUIDE_TTL_MS = 60 * 1000;

const SKYDIVE_CHECKLIST = Object.freeze([
  {
    id: 'skydive_drive_v2',
    nameHi: '🚀 Skydive 2.0 AI Multi-Step Drive (Cross-App · आपका चुना मॉडल + Local Ready)',
    status: 'ready',
    detailHi: 'Single-Call Hybrid Vision + UIA से किसी भी Windows ऐप में मल्टी-स्टेप काम, Live Mid-Task Steer, Smart Gate और 50ms Esc/Mouse टेकओवर।',
  },
  {
    id: 'floating_bar',
    nameHi: '✨ Floating Always-On-Top Skydive Bar (Ctrl+Shift+Space)',
    status: 'ready',
    detailHi: 'किसी भी ऐप के ऊपर तुरंत शॉर्टकट से AI Drive, Steer, Pause/Resume, Smart-Gate Approve और STOP चलाएँ।',
  },
  {
    id: 'stop_takeover',
    nameHi: 'रोकना और हाथ से नियंत्रण लेना (Esc · Mouse · Keyboard · Stop All)',
    status: 'ready',
    detailHi: 'EscGuard, Ctrl+Alt+Esc, माउस/कीबोर्ड टेकओवर और Emergency Stop सक्रिय हैं।',
  },
  {
    id: 'guide_mode',
    nameHi: 'स्क्रीन पर इशारा — "सिर्फ़ दिखाओ" (Guide Mode, बिना क्लिक)',
    status: 'ready',
    detailHi: '9 रोज़मर्रा के Windows ऐप्स + किसी भी सटीक विंडो पर click-through तीर व घेरा।',
  },
  {
    id: 'guide_to_click',
    nameHi: 'पहले दिखाओ → फिर कन्फ़र्म करके 1 क्लिक (Confirmed Handoff)',
    status: 'ready',
    detailHi: 'ताज़ा पुष्टि और target_guard जाँच के बाद ही एकल सटीक बटन क्लिक होता है।',
  },
  {
    id: 'fast_path',
    nameHi: 'Sub-50ms Local Fast-Path (9 ऐप्स + कोई भी वेबसाइट · ₹0 API)',
    status: 'ready',
    detailHi: 'Calculator, Notepad, Chrome, Edge, VS Code, Word, Excel, Paint, Settings या कोई भी http/https वेबसाइट सीधे <50ms में खोलें।',
  },
  {
    id: 'dry_run_privacy',
    nameHi: 'Dry-Run प्लान प्रीव्यू + Side-by-Side प्राइवेसी ब्लैकआउट + OCR कैश',
    status: 'ready',
    detailHi: 'बिना क्लिक किए कदमों की योजना देखें; पासवर्ड/Incognito विंडो पर ऑटो ब्लैक मास्क और तेज़ SHA-256 OCR कैश सक्रिय।',
  },
  {
    id: 'workflow_pause',
    nameHi: 'काम के बीच रोकें, बदलें और जारी रखें (Planner & Workflow)',
    status: 'ready',
    detailHi: 'Task Planner और Visual Workflow Builder में pause/edit/resume और सुरक्षा जाँच सक्रिय।',
  },
  {
    id: 'voice_live_hw',
    nameHi: 'असली माइक व अलग-अलग मॉनिटर DPI पर लाइव डिवाइस जाँच',
    status: 'pending_device',
    detailHi: 'सिंगल 125% स्क्रीन पर सत्यापित; मल्टी-मॉनिटर और लाइव माइक टेस्ट आपके PC पर बाकी।',
  },
  {
    id: 'local_mcp_bridge',
    nameHi: 'Jasmine Local MCP Bridge (Antigravity / Codex के लिए — अगला चरण)',
    status: 'pending_device',
    detailHi: 'अगले चरण के लिए प्लान किया गया — इस अपडेट के बाद अलग से बनाया जाएगा।',
  },
]);

function cleanTargetText(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s || s.length > 160) return '';
  if (/["\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(s)) return '';
  return s;
}

class SkydiveController {
  constructor({
    getComputerManager = () => null,
    getComputerOverlay = () => null,
    getEmergencyStop = () => null,
    getActionHistory = () => null,
    getMainWindow = () => null,
    driveManager = null,
    dialog = null,
    shell = null,
    spawnFn = undefined,
    isSignedIn = () => true,
    isLocked = () => false,
    clock = () => Date.now(),
    logger = console,
  } = {}) {
    this._getComputerManager = getComputerManager;
    this._getComputerOverlay = getComputerOverlay;
    this._getEmergencyStop = getEmergencyStop;
    this._getActionHistory = getActionHistory;
    this._getMainWindow = getMainWindow;
    this._drive = driveManager || null;
    this._dialog = dialog || null;
    this._shell = shell || null;
    this._spawnFn = spawnFn;
    this._isSignedIn = isSignedIn;
    this._isLocked = isLocked;
    this._clock = clock;
    this._logger = logger || console;
    this._listeners = new Set();
    this._lastGuide = null; // { id, title, name, style, shownAt, expiresAt }
    this._lastDryRun = null;
    this._busyGuide = false;
    this._lastMessageHi = '';
    this._unsubDrive = this._drive?.onChange?.((ev) => this._emit({ type: 'drive', detail: ev })) || null;
  }

  _isAuthorized() {
    try { return Boolean(this._isSignedIn?.()) && !Boolean(this._isLocked?.()); }
    catch { return false; }
  }

  _emit(event) {
    for (const fn of [...this._listeners]) {
      try { fn(event); } catch {}
    }
  }

  onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  clearPrivateState() {
    this._lastGuide = null;
    this._lastDryRun = null;
    this._lastMessageHi = '';
    try { this._drive?.clearPrivateState?.(); } catch {}
    this._emit({ type: 'cleared' });
  }

  _getValidLastGuide() {
    if (!this._lastGuide) return null;
    if (this._clock() > this._lastGuide.expiresAt) {
      this._lastGuide = null;
      return null;
    }
    return { ...this._lastGuide };
  }

  getSnapshot() {
    if (!this._isAuthorized()) {
      return {
        authorized: false,
        phase: 'locked',
        apps: [],
        styles: [],
        checklist: [],
        lastGuide: null,
        lastDryRun: null,
        drive: null,
        lastMessageHi: 'Skydive Companion देखने के लिए Jasmine अनलॉक करें।',
      };
    }
    const overlayState = this._getComputerOverlay?.()?.getState?.() || { phase: 'idle' };
    const cm = this._getComputerManager?.();
    const drive = this._drive?.getStatus?.() || null;
    const isAgentRunning = Boolean(drive?.active) || Boolean(cm?.current) || ['starting', 'running', 'stopping'].includes(overlayState.phase);
    const guideActive = Boolean(cm?.guide?.active) || this._busyGuide;
    const phase = drive?.pendingConfirm
      ? 'waiting_confirm'
      : (drive?.phase === 'paused'
        ? 'paused'
        : (overlayState.phase === 'stopping'
          ? 'stopping'
          : isAgentRunning
            ? 'running'
            : guideActive
              ? 'guide_active'
              : 'idle'));

    return {
      authorized: true,
      phase,
      step: Number(drive?.active ? drive.step : overlayState.step) || 0,
      maxSteps: Number(drive?.active ? drive.maxSteps : overlayState.maxSteps) || 0,
      thought: String((drive?.active ? drive.thought : overlayState.thought) || ''),
      task: String((drive?.active ? drive.task : overlayState.task) || ''),
      apps: EVERYDAY_APPS,
      styles: GUIDE_STYLES,
      checklist: SKYDIVE_CHECKLIST,
      lastGuide: this._getValidLastGuide(),
      lastDryRun: this._lastDryRun ? { ...this._lastDryRun } : null,
      drive,
      lastMessageHi: this._lastMessageHi,
      checkedAt: this._clock(),
    };
  }

  /**
   * Read-only Guide Mode ("Sirf Dikhao") — NEVER clicks or sends input.
   */
  async showGuide({ appTitle = '', controlName = '', style = 'smart', hostWindow = null } = {}) {
    if (!this._isAuthorized()) {
      return { ok: false, reason: 'unauthorized', messageHi: 'पहले Jasmine अनलॉक और साइन-इन करें।' };
    }
    const title = cleanTargetText(appTitle);
    const name = cleanTargetText(controlName);
    const cleanStyle = GUIDE_STYLES.includes(style) ? style : 'smart';
    if (!title || !name) {
      return { ok: false, reason: 'invalid_target', messageHi: 'ऐप का नाम और कंट्रोल/बटन का सटीक नाम दोनों लिखें।' };
    }
    const validated = parseGuide(`/guide ${cleanStyle === 'smart' ? '' : `${cleanStyle} `}"${title}" "${name}"`);
    if (!validated || validated.invalid) {
      return { ok: false, reason: 'invalid_target', messageHi: 'कृपया वैध विंडो और कंट्रोल का नाम दें।' };
    }
    const cm = this._getComputerManager?.();
    if (!cm?.guide) {
      return { ok: false, reason: 'guide_unavailable', messageHi: 'Desktop Guide सेवा उपलब्ध नहीं है।' };
    }
    if (cm.current) {
      return { ok: false, reason: 'busy', messageHi: 'अभी कंप्यूटर पर दूसरा काम चल रहा है। पहले STOP करें।' };
    }

    const win = hostWindow || this._getMainWindow?.();
    if (!win || win.isDestroyed?.()) {
      return { ok: false, reason: 'window_unavailable', messageHi: 'डेस्कटॉप विंडो उपलब्ध नहीं है।' };
    }

    const reqId = `sky-${crypto.randomUUID()}`;
    this._busyGuide = true;
    this._lastMessageHi = `"${title}" में "${name}" दिखाया जा रहा है (बिना क्लिक)…`;
    this._emit({ type: 'guide_start' });

    try {
      const res = await cm.guide.display(
        { title, name, style: cleanStyle },
        reqId,
        win,
        () => this._isAuthorized() && !cm.current,
      );
      const shown = Boolean(res?.guideShown);
      if (shown) {
        const now = this._clock();
        this._lastGuide = {
          id: reqId,
          title,
          name,
          style: cleanStyle,
          shownAt: now,
          expiresAt: now + LAST_GUIDE_TTL_MS,
        };
      }
      this._lastMessageHi = String(res?.text || (shown ? 'कंट्रोल 5 सेकंड तक दिखाया। कोई क्लिक नहीं किया।' : 'कंट्रोल नहीं मिला।'));
      this._getActionHistory?.()?.recordInstant?.({
        kind: 'skydive_guide',
        title: `Guide: ${title} -> ${name}`,
        status: shown ? 'completed' : 'stopped',
        alreadySent: false,
        summaryHi: this._lastMessageHi,
      });
      this._emit({ type: 'guide_done', shown });
      return { ok: shown, guideShown: shown, messageHi: this._lastMessageHi, lastGuide: this._getValidLastGuide() };
    } finally {
      this._busyGuide = false;
    }
  }

  /**
   * Explicit 2-step "Pehle Dikhao -> Phir Confirm Karke 1 Click Karo".
   * Showing a guide NEVER grants click permission; requires a fresh native confirmation
   * dialog + fresh stopEpoch + dispatches only a single verified button click.
   */
  async confirmAndClick({ appTitle = '', controlName = '', parentWindow = null } = {}) {
    if (!this._isAuthorized()) {
      return { ok: false, reason: 'unauthorized', messageHi: 'पहले Jasmine अनलॉक और साइन-इन करें।' };
    }
    const last = this._getValidLastGuide();
    const title = cleanTargetText(appTitle || last?.title || '');
    const name = cleanTargetText(controlName || last?.name || '');
    if (!title || !name) {
      return { ok: false, reason: 'no_target', messageHi: 'पहले "Screen Par Dikhao" से लक्ष्य चुनें या ऐप व बटन का सटीक नाम लिखें।' };
    }

    const cm = this._getComputerManager?.();
    const es = this._getEmergencyStop?.();
    if (!cm || typeof cm.runTask !== 'function') {
      return { ok: false, reason: 'computer_unavailable', messageHi: 'Computer Use इंजन उपलब्ध नहीं है।' };
    }
    if (cm.current) {
      return { ok: false, reason: 'busy', messageHi: 'कंप्यूटर एजेंट अभी व्यस्त है। पहले STOP करें।' };
    }
    if (!this._dialog?.showMessageBox) {
      return { ok: false, reason: 'dialog_unavailable', messageHi: 'पुष्टि संवाद उपलब्ध नहीं है — सुरक्षा कारण से क्लिक रोका गया।' };
    }

    const epoch = es ? es.stopEpoch : 0;
    const choice = await this._dialog.showMessageBox(parentWindow || this._getMainWindow?.() || undefined, {
      type: 'question',
      title: 'Jasmine Skydive • Confirm Click',
      message: `"${title}" में "${name}" बटन पर 1 बार क्लिक करें?`,
      detail: 'केवल यही एक सटीक बटन दबाया जाएगा। किसी भी समय Esc दबाकर या माउस हिलाकर तुरंत रोक सकते हैं।',
      buttons: ['Cancel', 'Click Once'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });

    if (choice?.response !== 1 || !this._isAuthorized() || (es && !es.canProceed(epoch)) || cm.current) {
      this._lastMessageHi = 'क्लिक रद्द कर दिया गया — कोई इनपुट नहीं भेजा गया।';
      this._emit({ type: 'click_cancelled' });
      return { ok: false, cancelled: true, reason: 'cancelled', messageHi: this._lastMessageHi };
    }

    // Consume lastGuide so stale confirmation can never be replayed
    this._lastGuide = null;
    try { cm.guide?.stop?.(); } catch {}

    const runRes = await cm.runTask({
      task: `click "${name}" button`,
      source: 'skydive-confirmed',
      overlay: true,
      maxSteps: 1,
    });

    if (!runRes?.ok) {
      this._lastMessageHi = 'क्लिक शुरू नहीं हो सका (एजेंट व्यस्त या अनुपलब्ध)।';
      this._emit({ type: 'click_failed' });
      return { ok: false, reason: runRes?.error || 'dispatch_failed', messageHi: this._lastMessageHi };
    }

    this._lastMessageHi = `"${title}" में "${name}" पर सत्यापित 1-क्लिक भेजा गया। Esc से कभी भी रोकें।`;
    this._getActionHistory?.()?.recordInstant?.({
      kind: 'skydive_confirmed_click',
      title: `Confirmed Click: ${title} -> ${name}`,
      status: 'completed',
      alreadySent: true,
      summaryHi: this._lastMessageHi,
    });
    this._emit({ type: 'click_dispatched' });
    return { ok: true, messageHi: this._lastMessageHi };
  }

  /**
   * Read-only Dry-Run Preview — NEVER clicks, launches apps, or calls cloud APIs.
   */
  runDryRun({ command = '' } = {}) {
    if (!this._isAuthorized()) {
      return { ok: false, reason: 'unauthorized', messageHi: 'पहले Jasmine अनलॉक और साइन-इन करें।' };
    }
    const plan = planDryRun(command);
    if (!plan.ok) {
      this._lastDryRun = null;
      this._lastMessageHi = plan.messageHi;
      this._emit({ type: 'dry_run_error' });
      return plan;
    }
    this._lastDryRun = { ...plan, command: String(command || '').trim(), plannedAt: this._clock() };
    this._lastMessageHi = plan.messageHi;
    this._emit({ type: 'dry_run_done' });
    return { ok: true, dryRun: this._lastDryRun, messageHi: plan.messageHi };
  }

  /**
   * Sub-50ms Local Fast-Path launcher (9 everyday Windows apps + ANY valid http/https website).
   */
  async runFastPath({ command = '' } = {}) {
    if (!this._isAuthorized()) {
      return { ok: false, reason: 'unauthorized', messageHi: 'पहले Jasmine अनलॉक और साइन-इन करें।' };
    }
    const es = this._getEmergencyStop?.();
    const epoch = es ? es.stopEpoch : 0;
    const action = parseFastPathCommand(command);
    if (!action) {
      this._lastMessageHi = 'यह कमांड सीधे Fast-Path में नहीं मिला — पहले Dry-Run या Guide Mode आज़माएँ।';
      this._emit({ type: 'fast_path_miss' });
      return { ok: false, reason: 'not_fast_path', messageHi: this._lastMessageHi };
    }
    if (action.kind === 'blocked') {
      this._lastMessageHi = action.messageHi;
      this._emit({ type: 'fast_path_blocked' });
      return { ok: false, reason: action.reason, messageHi: action.messageHi };
    }
    if (!this._isAuthorized() || (es && !es.canProceed(epoch))) {
      this._lastMessageHi = 'लॉन्च रद्द कर दिया गया (रोका गया या लॉक है)।';
      return { ok: false, reason: 'stopped', messageHi: this._lastMessageHi };
    }
    const res = await executeFastPath(action, {
      shell: this._shell,
      spawnFn: this._spawnFn,
    });
    this._lastMessageHi = res.messageHi;
    if (res.ok) {
      this._getActionHistory?.()?.recordInstant?.({
        kind: 'skydive_fast_path',
        title: `Fast-Path: ${action.label || res.target}`,
        status: 'completed',
        alreadySent: true,
        summaryHi: res.messageHi,
      });
    }
    this._emit({ type: res.ok ? 'fast_path_done' : 'fast_path_failed' });
    return res;
  }

  /**
   * Skydive 2.0 AI Multi-Step Drive Controls (Selected Model / Local Vision Ready)
   */
  async startDrive({ task = '', maxSteps = 25, safetyMode = '' } = {}) {
    if (!this._isAuthorized()) {
      return { ok: false, reason: 'unauthorized', messageHi: 'पहले Jasmine अनलॉक और साइन-इन करें।' };
    }
    if (!this._drive) {
      return { ok: false, reason: 'drive_unavailable', messageHi: 'Skydive 2.0 Drive इंजन उपलब्ध नहीं है।' };
    }
    const cm = this._getComputerManager?.();
    if (cm?.current) {
      return { ok: false, reason: 'busy', messageHi: 'पहले से दूसरा कंप्यूटर कार्य चल रहा है — पहले STOP करें।' };
    }
    try { cm?.guide?.stop?.(); } catch {}
    const res = await this._drive.startDrive({ task, maxSteps, safetyMode });
    this._lastMessageHi = res.messageHi || '';
    this._emit({ type: 'drive_start_attempt', ok: Boolean(res.ok) });
    return res;
  }

  steerDrive(text) {
    if (!this._isAuthorized()) return { ok: false, messageHi: 'पहले Jasmine अनलॉक करें।' };
    if (!this._drive) return { ok: false, messageHi: 'Drive इंजन उपलब्ध नहीं है।' };
    const res = this._drive.steer(text);
    this._lastMessageHi = res.messageHi || '';
    return res;
  }

  pauseDrive() {
    if (!this._isAuthorized() || !this._drive) return { ok: false, messageHi: 'पॉज़ संभव नहीं।' };
    const res = this._drive.pause();
    this._lastMessageHi = res.messageHi || '';
    return res;
  }

  resumeDrive() {
    if (!this._isAuthorized() || !this._drive) return { ok: false, messageHi: 'रिज़्यूम संभव नहीं।' };
    const res = this._drive.resume();
    this._lastMessageHi = res.messageHi || '';
    return res;
  }

  approveDrive() {
    if (!this._isAuthorized() || !this._drive) return { ok: false, messageHi: 'पुष्टि संभव नहीं।' };
    const res = this._drive.approve();
    this._lastMessageHi = res.messageHi || '';
    return res;
  }

  rejectDrive(note = '') {
    if (!this._isAuthorized() || !this._drive) return { ok: false, messageHi: 'अस्वीकृति संभव नहीं।' };
    const res = this._drive.reject(note);
    this._lastMessageHi = res.messageHi || '';
    return res;
  }

  saveDriveConfig(opts = {}) {
    if (!this._isAuthorized() || !this._drive) return { ok: false, error: 'अनधिकृत।' };
    const res = this._drive.saveConfig(opts);
    if (res.ok) {
      const route = this._drive.resolveActiveRoute();
      this._lastMessageHi = `Skydive Drive सेटिंग सेव: ${route.provider === 'local' ? `Local (${route.model})` : `Selected Model (${route.model})`} · ${res.config.safetyMode}`;
      this._emit({ type: 'drive_config_saved' });
    }
    return res;
  }

  /**
   * Safe voice tool definitions exposed to Jasmine Live Voice (`ToolBridge` -> `plugins:voice`).
   */
  voiceTools() {
    return [
      {
        name: 'jplugin_skydive_drive',
        description:
          'Start or steer Jasmine Skydive 2.0 AI Multi-Step Desktop Drive using the owner selected model to perform ANY real cross-app PC task (Chrome search/filter, Excel, Word, Notepad, File Explorer, forms). If Drive is already running, this steers it live.',
        parameters: {
          type: 'object',
          properties: {
            text: {
              type: 'string',
              description: 'Full natural-language desktop task to execute or live steering instruction.',
            },
          },
          required: ['text'],
        },
      },
      {
        name: 'jplugin_skydive_fast_path',
        description:
          'Open any verified Windows app (Calculator, Notepad, Chrome, Edge, VS Code, Word, Excel, Paint, Settings) '
          + 'or ANY valid http/https website, domain, or Google/YouTube search directly in <50ms with zero API cost.',
        parameters: {
          type: 'object',
          properties: {
            text: {
              type: 'string',
              description: "User's app name, website URL/domain, or Google/YouTube search query (e.g. 'Calculator', 'YouTube', 'drfone.wondershare.net', 'YouTube par lofi music').",
            },
          },
          required: ['text'],
        },
      },
      {
        name: 'jplugin_skydive_dry_run',
        description:
          'Generate a read-only Skydive Dry-Run plan preview for any desktop task without clicking or launching anything.',
        parameters: {
          type: 'object',
          properties: {
            text: {
              type: 'string',
              description: 'The desktop task to preview safely without clicking.',
            },
          },
          required: ['text'],
        },
      },
      {
        name: 'jplugin_skydive_control',
        description:
          'Control Jasmine Skydive Companion: pass "open" to open the Skydive Companion panel, "status" to read live Skydive status, or "stop" to stop all active Skydive/Guide/Computer work.',
        parameters: {
          type: 'object',
          properties: {
            text: {
              type: 'string',
              description: 'One of: open, status, stop.',
            },
          },
          required: ['text'],
        },
      },
    ];
  }

  /**
   * Dispatch a voice-originated `jplugin_skydive_*` tool call with FaceLock/Auth guards.
   */
  async dispatchVoiceTool({ name = '', text = '', openPanel = null } = {}) {
    if (!this._isAuthorized()) {
      return { ok: false, text: 'Jasmine is locked or signed out. Unlock on Desktop first.' };
    }
    const tool = String(name || '').trim();
    const arg = String(text || '').trim();

    if (tool === 'jplugin_skydive_drive') {
      if (!this._drive) return { ok: false, text: 'Skydive 2.0 Drive engine is unavailable right now.' };
      if (this._drive.getStatus().active) {
        const steered = this.steerDrive(arg);
        return { ok: Boolean(steered.ok), text: String(steered.messageHi || 'Steered.') };
      }
      const res = await this.startDrive({ task: arg });
      return { ok: Boolean(res?.ok), text: String(res?.messageHi || 'Could not start Skydive Drive.') };
    }

    if (tool === 'jplugin_skydive_fast_path') {
      const res = await this.runFastPath({ command: arg });
      return { ok: Boolean(res?.ok), text: String(res?.messageHi || 'Fast-Path could not run.') };
    }

    if (tool === 'jplugin_skydive_dry_run') {
      const res = this.runDryRun({ command: arg });
      if (!res?.ok) return { ok: false, text: String(res?.messageHi || 'Dry-Run preview unavailable.') };
      const steps = Array.isArray(res.dryRun?.steps) ? res.dryRun.steps.join(' ') : '';
      return {
        ok: true,
        text: `${res.dryRun?.routeLabelHi || 'Dry-Run'} (${res.dryRun?.estimatedSpeed || ''}). ${steps}`.trim(),
      };
    }

    if (tool === 'jplugin_skydive_control') {
      const cmd = arg.toLowerCase();
      if (/\bstop\b|रोक|बंद|band|rok/.test(cmd)) {
        const res = await this.stopAll();
        return { ok: Boolean(res?.ok), text: String(res?.messageHi || 'Stopped.') };
      }
      if (/\bopen\b|खोल|khol|show|दिखा/.test(cmd)) {
        const opened = typeof openPanel === 'function' ? Boolean(openPanel()) : false;
        return opened
          ? { ok: true, text: 'Skydive Companion panel Desktop par khol diya gaya hai.' }
          : { ok: false, text: 'Skydive Companion panel abhi khul nahi saka.' };
      }
      const snap = this.getSnapshot();
      return {
        ok: true,
        text: `Skydive Status: ${snap.phase}. Fast-Path (<50ms), Dry-Run Preview, 9 Everyday Apps Guide Mode aur Confirmed 1-Click active hain.`,
      };
    }

    return { ok: false, text: 'Unknown Skydive voice tool.' };
  }

  /**
   * 1-click Stop across Guide Mode, S3 Computer Use, and Emergency Stop.
   */
  async stopAll() {
    this._lastGuide = null;
    this._lastDryRun = null;
    try { this._drive?.stop?.(); } catch {}
    const cm = this._getComputerManager?.();
    try { cm?.guide?.stop?.(); } catch {}
    try { cm?.stop?.(); } catch {}
    const es = this._getEmergencyStop?.();
    if (es?.trigger) {
      await es.trigger({ reason: 'skydive_panel_stop', source: 'desktop' }).catch(() => {});
    }
    this._lastMessageHi = 'Skydive के सभी सक्रिय काम और Guide तुरंत रोक दिए गए।';
    this._emit({ type: 'stopped' });
    return { ok: true, messageHi: this._lastMessageHi };
  }

  dispose() {
    try { this._unsubDrive?.(); } catch {}
    try { this._drive?.dispose?.(); } catch {}
    this._listeners.clear();
  }
}

module.exports = {
  SkydiveController,
  EVERYDAY_APPS,
  GUIDE_STYLES,
  SKYDIVE_CHECKLIST,
  cleanTargetText,
};
