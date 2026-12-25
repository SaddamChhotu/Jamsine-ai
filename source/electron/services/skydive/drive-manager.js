'use strict';

/**
 * Skydive 2.0 Drive Manager (Electron Main Process)
 *
 * Orchestrates `resources/jasmine-computer/skydive_drive.py` with:
 *   - Owner's EXACT selected Jasmine model by default (`getSelectedModel()` + Gemini API),
 *     PLUS a built-in zero-API Local Vision Model connector (Ollama / LM Studio
 *     OpenAI-compatible `http://127.0.0.1:...` endpoint) for future 100% offline use!
 *   - Real-time Smart Gate confirmations (`approve` / `reject`), live Mid-Task Steering
 *     (`steer`), `pause` / `resume`, and instant `stop`.
 *   - Native `ComputerOverlay` (`overlay_hud.py`) aura glow, software pointer, click ripples,
 *     and hardware `EscGuard` integration.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { spawn } = require('node:child_process');

const GEMINI_OPENAI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
const DEFAULT_LOCAL_URL = 'http://127.0.0.1:11434/v1';
const DEFAULT_LOCAL_MODEL = 'qwen2.5vl:7b';
const CONFIG_FILENAME = 'skydive-drive-config.json';
const STOP_GRACE_MS = 5000;
const MAX_STEP_LOG = 30;
const VALID_SAFETY_MODES = new Set(['smart_gate', 'full_auto', 'strict']);
const VALID_PROVIDERS = new Set(['selected', 'local']);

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

function validateLocalUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return DEFAULT_LOCAL_URL;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    if (!['127.0.0.1', 'localhost', '::1'].includes(host)) return null;
    return u.href.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

class SkydiveDriveManager {
  constructor({
    userDataDir = '',
    getSelectedModel = () => 'gemini-4-hydrogen',
    getGeminiKey = () => '',
    getComputerOverlay = () => null,
    getActionHistory = () => null,
    runtime = null,
    spawnProcess = spawn,
    logger = console,
  } = {}) {
    this._userDataDir = userDataDir || '';
    this._configPath = this._userDataDir ? path.join(this._userDataDir, CONFIG_FILENAME) : '';
    this._getSelectedModel = getSelectedModel;
    this._getGeminiKey = getGeminiKey;
    this._getOverlay = getComputerOverlay;
    this._getActionHistory = getActionHistory;
    this._runtime = runtime || require('../computer-runtime');
    this._spawn = spawnProcess;
    this._logger = logger || console;

    this._child = null;
    this._ready = false;
    this._readyWaiters = [];
    this._stopTimer = null;
    this._listeners = new Set();

    this._config = this._loadConfig();
    this._state = this._idleState();
  }

  _idleState() {
    return {
      active: false,
      phase: 'idle', // idle | starting | running | paused | waiting_confirm | stopping
      id: null,
      task: '',
      model: this.resolveActiveRoute().model,
      provider: this._config.provider,
      safetyMode: this._config.safetyMode,
      step: 0,
      maxSteps: 25,
      thought: '',
      action: '',
      stepsLog: [],
      pendingConfirm: null, // { step, action, reason, thought }
      lastSummary: '',
      lastStatus: '',
      startedAt: 0,
    };
  }

  _loadConfig() {
    const defaults = {
      provider: 'selected',
      localUrl: DEFAULT_LOCAL_URL,
      localModel: DEFAULT_LOCAL_MODEL,
      safetyMode: 'smart_gate',
    };
    if (!this._configPath) return defaults;
    try {
      if (!fs.existsSync(this._configPath)) return defaults;
      const parsed = JSON.parse(fs.readFileSync(this._configPath, 'utf8'));
      const provider = VALID_PROVIDERS.has(parsed?.provider) ? parsed.provider : 'selected';
      const safetyMode = VALID_SAFETY_MODES.has(parsed?.safetyMode) ? parsed.safetyMode : 'smart_gate';
      const localUrl = validateLocalUrl(parsed?.localUrl) || DEFAULT_LOCAL_URL;
      const localModel = String(parsed?.localModel || DEFAULT_LOCAL_MODEL).trim().slice(0, 120) || DEFAULT_LOCAL_MODEL;
      return { provider, localUrl, localModel, safetyMode };
    } catch {
      return defaults;
    }
  }

  saveConfig({ provider, localUrl, localModel, safetyMode } = {}) {
    const next = { ...this._config };
    if (provider !== undefined) {
      if (!VALID_PROVIDERS.has(provider)) return { ok: false, error: 'अमान्य प्रोवाइडर।' };
      next.provider = provider;
    }
    if (safetyMode !== undefined) {
      if (!VALID_SAFETY_MODES.has(safetyMode)) return { ok: false, error: 'अमान्य सेफ़्टी मोड।' };
      next.safetyMode = safetyMode;
    }
    if (localUrl !== undefined) {
      const cleanUrl = validateLocalUrl(localUrl);
      if (!cleanUrl) return { ok: false, error: 'लोकल मॉडल URL केवल 127.0.0.1 या localhost होना चाहिए।' };
      next.localUrl = cleanUrl;
    }
    if (localModel !== undefined) {
      const cleanModel = String(localModel || '').trim().slice(0, 120);
      if (!cleanModel) return { ok: false, error: 'लोकल मॉडल का नाम लिखें (जैसे qwen2.5vl:7b)।' };
      next.localModel = cleanModel;
    }
    this._config = next;
    if (this._configPath) {
      try {
        writeAtomic(this._configPath, JSON.stringify({ ...next, updatedAt: Date.now() }, null, 2));
      } catch (err) {
        this._logger?.warn?.('[SkydiveDrive] Failed saving config:', err?.message);
      }
    }
    this._state.provider = next.provider;
    this._state.safetyMode = next.safetyMode;
    this._state.model = this.resolveActiveRoute().model;
    this._emit({ type: 'config_changed' });
    return { ok: true, config: { ...next } };
  }

  resolveActiveRoute() {
    if (this._config.provider === 'local') {
      return {
        provider: 'local',
        apiUrl: this._config.localUrl,
        apiKey: 'local',
        model: this._config.localModel,
        ready: Boolean(this._config.localUrl && this._config.localModel),
      };
    }
    const model = String(this._getSelectedModel?.() || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';
    const apiKey = String(this._getGeminiKey?.() || '').trim();
    return {
      provider: 'selected',
      apiUrl: GEMINI_OPENAI_URL,
      apiKey,
      model,
      ready: Boolean(apiKey),
    };
  }

  onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit(ev) {
    for (const fn of [...this._listeners]) {
      try { fn(ev); } catch {}
    }
  }

  getStatus() {
    const route = this.resolveActiveRoute();
    return {
      ...this._state,
      model: this._state.active ? this._state.model : route.model,
      provider: this._config.provider,
      safetyMode: this._config.safetyMode,
      routeReady: route.ready,
      config: { ...this._config },
      stepsLog: [...this._state.stepsLog],
      pendingConfirm: this._state.pendingConfirm ? { ...this._state.pendingConfirm } : null,
    };
  }

  _resolveDriveScript() {
    const runner = this._runtime?.resolveRunnerScript?.();
    if (!runner) return null;
    const drive = path.join(path.dirname(runner), 'skydive_drive.py');
    return fs.existsSync(drive) ? drive : null;
  }

  _ensureChild() {
    if (this._child && this._ready) return Promise.resolve(true);
    if (this._child && !this._ready) {
      return new Promise((resolve) => this._readyWaiters.push(resolve));
    }

    const python = this._runtime?.resolvePython?.();
    const script = this._resolveDriveScript();
    if (!python || !script) {
      return Promise.resolve(false);
    }

    let child;
    try {
      child = this._spawn(python, [script], {
        cwd: path.dirname(script),
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      this._logger?.warn?.('[SkydiveDrive] spawn failed:', err?.message);
      return Promise.resolve(false);
    }

    this._child = child;
    this._ready = false;

    readline.createInterface({ input: child.stdout }).on('line', (line) => this._onLine(child, line));
    readline.createInterface({ input: child.stderr }).on('line', (line) => {
      if (line.trim()) this._logger?.log?.('[SkydiveDrive/py]', line);
    });
    child.stdin.on('error', () => {});
    child.on('error', (err) => this._onExit(child, err.message));
    child.on('exit', (code, sig) => this._onExit(child, `exit ${code}${sig ? ` (${sig})` : ''}`));

    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 12000);
      timer.unref?.();
      this._readyWaiters.push((ok) => {
        clearTimeout(timer);
        resolve(ok);
      });
    });
  }

  _flushReady(ok) {
    const waiters = this._readyWaiters.splice(0);
    for (const fn of waiters) {
      try { fn(ok); } catch {}
    }
  }

  _send(msg) {
    if (!this._child || !this._child.stdin || !this._child.stdin.writable) return false;
    try {
      this._child.stdin.write(JSON.stringify(msg) + '\n');
      return true;
    } catch {
      return false;
    }
  }

  _forwardOverlay(ev) {
    try {
      this._getOverlay?.()?.event?.(ev);
    } catch {}
  }

  _onLine(child, line) {
    if (child !== this._child) return;
    let ev;
    try { ev = JSON.parse(line); } catch { return; }

    switch (ev.event) {
      case 'ready':
        this._ready = true;
        this._flushReady(true);
        return;
      case 'task_started':
        if (this._state.id && ev.id !== this._state.id) return;
        this._state.phase = 'running';
        this._state.maxSteps = Number(ev.max_steps) || this._state.maxSteps;
        this._forwardOverlay({ event: 'task_started', id: this._state.id, max_steps: this._state.maxSteps });
        this._emit({ type: 'started' });
        return;
      case 'cursor_move':
      case 'cursor_click':
        if (this._state.id && ev.id === this._state.id) {
          this._forwardOverlay(ev);
        }
        return;
      case 'step':
        if (this._state.id && ev.id !== this._state.id) return;
        this._state.phase = 'running';
        this._state.step = Number(ev.step) || this._state.step;
        this._state.thought = String(ev.thought || '');
        this._state.action = String(ev.action || '');
        this._state.pendingConfirm = null;
        this._state.stepsLog = this._state.stepsLog.concat([{
          step: this._state.step,
          action: this._state.action,
          thought: this._state.thought,
          at: Date.now(),
        }]).slice(-MAX_STEP_LOG);
        this._forwardOverlay({
          event: 'step',
          id: this._state.id,
          step: this._state.step,
          max_steps: this._state.maxSteps,
          thought: this._state.thought,
          action: this._state.action,
        });
        this._emit({ type: 'step', step: this._state.step });
        return;
      case 'confirm_required':
        if (this._state.id && ev.id !== this._state.id) return;
        this._state.phase = 'waiting_confirm';
        this._state.pendingConfirm = {
          step: Number(ev.step) || this._state.step,
          action: String(ev.action || ''),
          reason: String(ev.reason || 'पुष्टि आवश्यक है।'),
          thought: String(ev.thought || ''),
        };
        this._emit({ type: 'confirm_required', confirm: this._state.pendingConfirm });
        return;
      case 'paused':
        if (this._state.id && ev.id === this._state.id) {
          this._state.phase = 'paused';
          this._emit({ type: 'paused' });
        }
        return;
      case 'resumed':
        if (this._state.id && ev.id === this._state.id) {
          this._state.phase = 'running';
          this._emit({ type: 'resumed' });
        }
        return;
      case 'steered':
        if (this._state.id && ev.id === this._state.id) {
          this._state.pendingConfirm = null;
          this._state.stepsLog = this._state.stepsLog.concat([{
            step: this._state.step,
            action: 'steer',
            thought: `↪ आपका नया निर्देश: ${String(ev.text || '')}`,
            at: Date.now(),
          }]).slice(-MAX_STEP_LOG);
          this._emit({ type: 'steered' });
        }
        return;
      case 'task_done':
        if (this._state.id && ev.id !== this._state.id) return;
        this._finishTask({
          status: String(ev.status || 'done'),
          summary: String(ev.summary || 'पूर्ण।'),
          steps: Number(ev.steps) || this._state.step,
        });
        return;
      case 'error':
        this._logger?.warn?.('[SkydiveDrive] error:', ev.message);
        return;
      default:
        return;
    }
  }

  _finishTask({ status, summary, steps }) {
    if (this._stopTimer) {
      clearTimeout(this._stopTimer);
      this._stopTimer = null;
    }
    const taskId = this._state.id;
    const taskTitle = this._state.task;
    this._forwardOverlay({ event: 'task_done', id: taskId, status, summary, steps });
    this._state.active = false;
    this._state.phase = 'idle';
    this._state.pendingConfirm = null;
    this._state.lastStatus = status;
    this._state.lastSummary = summary;
    this._state.thought = summary;
    if (taskTitle) {
      this._getActionHistory?.()?.recordInstant?.({
        kind: 'skydive_drive',
        title: `Skydive Drive: ${taskTitle.slice(0, 80)}`,
        status: status === 'done' ? 'completed' : 'stopped',
        alreadySent: true,
        summaryHi: summary,
      });
    }
    this._emit({ type: 'done', status, summary });
  }

  _onExit(child, reason) {
    if (child !== this._child) return;
    this._child = null;
    this._ready = false;
    this._flushReady(false);
    if (this._state.active) {
      this._finishTask({
        status: 'stopped',
        summary: `Skydive Drive बंद हुआ (${reason})।`,
        steps: this._state.step,
      });
    }
  }

  async startDrive({ task = '', maxSteps = 25, safetyMode = '' } = {}) {
    const cleanTask = String(task || '').trim().slice(0, 1200);
    if (!cleanTask) {
      return { ok: false, reason: 'empty_task', messageHi: 'कृपया बताएं कि Skydive Drive को क्या काम करना है।' };
    }
    if (this._state.active) {
      return { ok: false, reason: 'busy', messageHi: 'Skydive Drive पहले से एक काम चला रहा है — नया निर्देश देने के लिए Steer या पहले STOP दबाएँ।' };
    }

    const route = this.resolveActiveRoute();
    if (!route.ready) {
      return {
        ok: false,
        reason: 'no_key',
        messageHi: route.provider === 'local'
          ? 'लोकल विज़न मॉडल का URL और मॉडल नाम सेट करें।'
          : 'Settings → AI Engine में अपनी Gemini API Key जोड़ें, फिर Skydive Drive चलाएँ।',
      };
    }

    const started = await this._ensureChild();
    if (!started) {
      return { ok: false, reason: 'runtime_unavailable', messageHi: 'Computer Python runtime उपलब्ध नहीं मिला।' };
    }

    const id = `skydrv-${crypto.randomBytes(5).toString('hex')}`;
    const effSafety = VALID_SAFETY_MODES.has(safetyMode) ? safetyMode : this._config.safetyMode;
    const clampedSteps = Math.max(1, Math.min(40, Number(maxSteps) || 25));

    this._state = {
      active: true,
      phase: 'starting',
      id,
      task: cleanTask,
      model: route.model,
      provider: route.provider,
      safetyMode: effSafety,
      step: 0,
      maxSteps: clampedSteps,
      thought: `मॉडल ${route.model} के साथ Skydive Drive शुरू हो रहा है…`,
      action: '',
      stepsLog: [],
      pendingConfirm: null,
      lastSummary: '',
      lastStatus: '',
      startedAt: Date.now(),
    };

    this._forwardOverlay({
      event: 'task_queued',
      id,
      task: cleanTask,
      source: 'skydive-drive',
      max_steps: clampedSteps,
    });

    const sent = this._send({
      cmd: 'start',
      id,
      task: cleanTask,
      model: route.model,
      api_url: route.apiUrl,
      api_key: route.apiKey,
      max_steps: clampedSteps,
      safety_mode: effSafety,
    });

    if (!sent) {
      this._finishTask({ status: 'error', summary: 'Skydive Drive इंजन को कमांड नहीं भेजा जा सका।', steps: 0 });
      return { ok: false, reason: 'send_failed', messageHi: 'Skydive Drive इंजन से संपर्क नहीं हो सका।' };
    }

    this._emit({ type: 'queued' });
    return {
      ok: true,
      id,
      model: route.model,
      provider: route.provider,
      messageHi: `🚀 Skydive Drive शुरू (${route.model}) — Esc या माउस हिलाकर कभी भी रोकें।`,
    };
  }

  steer(text) {
    const clean = String(text || '').trim().slice(0, 400);
    if (!this._state.active || !clean) {
      return { ok: false, messageHi: 'कोई सक्रिय Drive कार्य नहीं चल रहा।' };
    }
    this._send({ cmd: 'steer', id: this._state.id, text: clean });
    return { ok: true, messageHi: `↪ नया निर्देश भेजा गया: "${clean}"` };
  }

  pause() {
    if (!this._state.active) return { ok: false, messageHi: 'कोई सक्रिय कार्य नहीं है।' };
    this._send({ cmd: 'pause', id: this._state.id });
    return { ok: true, messageHi: '⏸ Skydive Drive पॉज़ किया गया।' };
  }

  resume() {
    if (!this._state.active) return { ok: false, messageHi: 'कोई सक्रिय कार्य नहीं है।' };
    this._send({ cmd: 'resume', id: this._state.id });
    return { ok: true, messageHi: '▶ Skydive Drive फिर शुरू किया गया।' };
  }

  approve() {
    if (!this._state.active || !this._state.pendingConfirm) {
      return { ok: false, messageHi: 'कोई प्रतीक्षारत पुष्टि नहीं है।' };
    }
    this._state.pendingConfirm = null;
    this._state.phase = 'running';
    this._send({ cmd: 'approve', id: this._state.id });
    this._emit({ type: 'approved' });
    return { ok: true, messageHi: '✅ पुष्टि स्वीकृत — अगला कदम चल रहा है।' };
  }

  reject(note = '') {
    if (!this._state.active || !this._state.pendingConfirm) {
      return { ok: false, messageHi: 'कोई प्रतीक्षारत पुष्टि नहीं है।' };
    }
    this._state.pendingConfirm = null;
    this._state.phase = 'running';
    this._send({ cmd: 'reject', id: this._state.id, note: String(note || '').slice(0, 200) });
    this._emit({ type: 'rejected' });
    return { ok: true, messageHi: '❌ यह कदम रद्द किया गया — सुरक्षित विकल्प देखा जा रहा है।' };
  }

  stop() {
    if (!this._state.active) return { ok: true, stopped: false, messageHi: 'कोई Drive कार्य सक्रिय नहीं था।' };
    const id = this._state.id;
    this._state.phase = 'stopping';
    this._state.pendingConfirm = null;
    this._forwardOverlay({ event: 'stopping', id });
    this._send({ cmd: 'stop', id });
    if (!this._stopTimer) {
      this._stopTimer = setTimeout(() => {
        this._stopTimer = null;
        if (this._state.active && this._state.id === id) {
          this._killChild();
        }
      }, STOP_GRACE_MS);
      this._stopTimer.unref?.();
    }
    this._emit({ type: 'stopping' });
    return { ok: true, stopped: true, messageHi: '🛑 Skydive Drive तुरंत रोका जा रहा है।' };
  }

  _killChild() {
    if (!this._child) return;
    try { this._child.kill(); } catch {}
  }

  clearPrivateState() {
    if (this._state.active) this.stop();
    this._state = this._idleState();
    this._emit({ type: 'cleared' });
  }

  dispose() {
    if (this._stopTimer) { clearTimeout(this._stopTimer); this._stopTimer = null; }
    if (this._child) {
      this._send({ cmd: 'quit' });
      this._killChild();
      this._child = null;
    }
    this._listeners.clear();
  }
}

module.exports = {
  SkydiveDriveManager,
  validateLocalUrl,
  GEMINI_OPENAI_URL,
  DEFAULT_LOCAL_URL,
  DEFAULT_LOCAL_MODEL,
};
