// ═══════════════════════════════════════════════════════════════
//  ComputerManager — Agent S3 sidecar ka maalik (resident service)
//
//  Jasmine mein "computer use" ka ek hi darwaza yahi hai. Voice assistant
//  (renderer, IPC se) yahin aata hai, aur kaam ek hi Python sidecar
//  (jasmine-computer/runner.py) par jata hai. Mouse ek hai, is liye ek waqt
//  mein ek task — doosra `busy` pata hai.
//
//  Zindagi — Photoshop ki tarah: ek dafa khulta hai, khula rehta hai:
//    - Credentials aate hi (sign-in ke baad) sidecar
//      uthta hai aur agent ka dimagh (gui_agents, ~2700 modules) USI WAQT
//      background mein load hota hai. `ready` sirf load ke BAAD aata hai.
//    - App band hone tak zinda. Koi idle-kill nahi.
//    - Mar jaye (crash, hang) to supervisor khud dobara uthata hai — backoff
//      ke saath; 5 dafa lagatar na uthe to ruk jata hai (agla task ya nayi
//      config phir koshish karwati hai).
//    - Stop = TASK rukta hai, process nahi. Sidecar chalti hui cloud call
//      kaat deta hai aur 1-2 s mein task_done deta hai; agent loaded rehta
//      hai. Sirf asli hang par (STOP_GRACE ke baad) process marta hai — aur
//      supervisor foran naya utha kar chupke se garam kar leta hai.
//    - App band = sab band. `shutdown()` supervisor ko rokta hai aur poora
//      process tree sync maarta hai. Kuch bhi peeche nahi chalta.
//
//  Pehle aisa nahi tha: sidecar pehle task par uthta, agent tab load hota
//  (26-500 s is machine par), har stop 8 s baad process maar deta (kal ke log
//  mein 22 ke 22 stops), aur 2 ghante idle par band. Har agla task thanda —
//  HUD par "Waking up the agent…" minute tak. Ye file usi masle ka jawab hai.
//
//  Har event renderer ko `computer:event` par jata hai (HUD ke liye), chahe
//  task kis ne bhi shuru kiya ho.
// ═══════════════════════════════════════════════════════════════

const { spawn } = require('child_process');
const { app, globalShortcut } = require('electron');
const readline = require('readline');
const crypto = require('crypto');
const { resolvePython, resolveTesseract, resolveRunnerScript, describeRuntime, killProcessTree } = require('./computer-runtime');

const num = (name, dflt) => Number(process.env[name]) || dflt;

// Credentials aane ke itni der baad sidecar uthao. Ye chhota sa waqfa app ke
// boot ke baqi kaam ko saans dene ke liye hai.
const BOOT_DELAY_MS = num('JASMINE_COMPUTER_BOOT_DELAY_MS', 5 * 1000);
// Load ke dauran sidecar har 3 s `loading` ki dhadkan bhejta hai. Itni der
// khamoshi = process hang → maar kar dobara.
const LOAD_STALL_MS = num('JASMINE_COMPUTER_LOAD_STALL_MS', 30 * 1000);
// Dhadkan ke bawajood itni der mein load poora na ho to bhi dobara.
const LOAD_HARD_CAP_MS = num('JASMINE_COMPUTER_LOAD_HARD_CAP_MS', 15 * 60 * 1000);
// Supervisor ka backoff: base × [1, 3, 10, 20, 40], zyada se zyada 2 minute.
const RESTART_BACKOFF_MS = num('JASMINE_COMPUTER_RESTART_BACKOFF_MS', 3 * 1000);
const RESTART_BACKOFF_STEPS = [1, 3, 10, 20, 40];
const RESTART_MAX_MS = 2 * 60 * 1000;
// Itni dafa lagatar process `ready` tak na pohnche to haar maan lo (state 'error').
const MAX_START_FAILURES = 5;
// `run` bhejne ke baad itni der mein `task_started` na aaye to sidecar ne task
// uthaya hi nahi.
const START_TIMEOUT_MS = num('JASMINE_COMPUTER_START_TIMEOUT_MS', 15 * 1000);
// Sidecar ki dhadkan (`task_starting`) start-timer ko aage sarkati hai.
const START_HARD_CAP_MS = num('JASMINE_COMPUTER_START_HARD_CAP_MS', 3 * 60 * 1000);
// Task aaya magar agent abhi load ho raha hai: itni der intezaar, phir saaf error.
const PENDING_MAX_MS = num('JASMINE_COMPUTER_PENDING_MAX_MS', 10 * 60 * 1000);
// Stop ke baad `task_done` ka intezaar. Sidecar cloud call kaat kar 1-2 s mein
// deta hai; ye sirf asli hang ka pehra hai — us par process marta hai.
const STOP_GRACE_MS = num('JASMINE_COMPUTER_STOP_GRACE_MS', 12 * 1000);
// Ek task zyada se zyada itni der. `max_steps` step GIN-ta hai, waqt nahi —
// aur ek atka hua upstream call kisi step ki ginti mein nahi aata.
const TASK_WATCHDOG_MS = 22 * 60 * 1000;
const RESULT_HISTORY = 20;
const DEFAULT_MAX_STEPS = 50;
const HARD_MAX_STEPS = 120;
const EMERGENCY_SHORTCUT = 'Control+Alt+Escape';

// Start failures are not proof of non-delivery. Only a closed pipe detected
// before attempting write can safely qualify for retry.
const START_FAILURES = new Set(['start timeout', 'busy', 'not delivered']);

// Direct OpenRouter BYOK endpoint & default models.
const GATEWAY_COMPUTER_PATH = '/v1/computer';

const OPENROUTER_API_URL = 'https://openrouter.ai/api/v1';
const GEMINI_OPENAI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
const BYOK_PLANNER_MODEL = 'openai/gpt-5.6-luna';
const BYOK_GROUNDING_MODEL = 'bytedance/ui-tars-1.5-7b';
const GEMINI_PLANNER_MODEL = 'gemini-4-hydrogen';
const GEMINI_GROUNDING_MODEL = 'gemini-4-hydrogen';
// Voice/agent ye jumla user ko suna dete hain — is liye saaf aur kaam ka.
const BYOK_NO_KEY_ERROR = 'Computer use needs your Gemini API key. Tell the user to add it in Settings → AI Engine, and do not retry.';
// Renderer is code se pehchanta hai (matn se nahi) aur "key lagayein" ka card
// kholta hai — wohi naam jo src/lib/api-issue.ts mein hain.
const BYOK_NO_KEY_CODE = 'no_key';

class ComputerManager {
  /**
   * @param {{ prewarm?: boolean }} [opts]
   *   prewarm — credentials aate hi sidecar utha kar agent garam rakhna
   *   (upar wala "Photoshop" tareeqa). Default BAND (Nov 2026): 6 Nov se app
   *   mein koi bhi is agent ko kaam nahi deta (dono voices ka PC kaam Claude
   *   Agent SDK par hai — voice-beta-manager / jasmine_voice/work.py), magar
   *   garam rakhne ki khatir har launch par ~10–13 s ka Python load hota tha
   *   (us waqt voice engine 5.8 s ki jagah 21 s mein tayyar hua) aur process
   *   hamesha RAM mein rehta tha. Ab pehla task aate hi uthta hai, aur us ke
   *   baad bilkul pehle jaisa: zinda, supervisor, config par dobara. Agent ko
   *   phir se kisi raaste se kaam milne lage to `new ComputerManager({ prewarm: true })`.
   */
  constructor({ prewarm = false } = {}) {
    this._prewarm = Boolean(prewarm);
    this._everTasked = false;       // pehla task aa chuka? (us ke baad hamesha garam)
    this.mainWindow = null;
    this.child = null;
    this.state = 'idle';            // idle | starting (load ho raha) | ready (agent loaded) | error
    this.error = null;
    this.screen = null;
    this.current = null;            // { id, task, source, startedAt, step, maxSteps, status, dispatchedAt }
    this.results = new Map();       // id -> result (aakhri RESULT_HISTORY)
    this.waiters = new Map();       // id -> Set<resolve>
    this._eventListeners = new Set();
    this._bootTimer = null;         // credentials ke baad pehla uthna
    this._restartTimer = null;      // supervisor ka agla uthna
    this._loadStallTimer = null;    // load ki dhadkan ka pehra
    this._loadCapTimer = null;      // load ki kul hadd
    this._stopTimer = null;
    this._startTimer = null;        // "run bheja, task_started nahi aaya" ka pehra
    this._pendingTimer = null;      // "task aaya, agent abhi load ho raha" ka pehra
    this._watchdog = null;
    this._shortcutOn = false;
    this._currentOwner = null;      // kaunsa child process abhi wala task chala raha hai
    this._shuttingDown = false;
    this._failures = 0;             // lagatar kitne process `ready` tak nahi pohnche
    this._restartAfterTask = false; // config badli jab task chal raha tha
    this._loadingSince = 0;
    this._loadingFor = 0;
    // Renderer se aaya hua cloud config. Env overrides (dev) is par jeet-te hain.
    this._cloud = { baseUrl: null, apiKey: null };
    // Lifetime (Custom API): user ki apni OpenRouter key, SEEDHA OpenRouter.
    // `_byokProvider` main.js deta hai — ijazat (server ka license) aur key
    // dono main process ke paas hain, renderer ke nahi. Dekho configure().
    this._mode = 'cloud';           // 'cloud' | 'byok'
    this._byokKey = null;
    this._byokKind = null;
    this._byokProvider = null;      // { allowed(): boolean, getKey(): string|null }
    this._spawnedWith = null;       // config ka fingerprint jis par ye process bana
    this._warnedOverride = false;   // dev override ki tanbeeh ek hi dafa
    this._warnedRuntime = false;    // runtime na milne ki tanbeeh ek hi dafa
    this._overlay = null;           // screen ka glow + HUD (computer-overlay.js); optional
  }

  setWindow(win) { this.mainWindow = win; }

  /**
   * Screen overlay (glow, cursor comet, HUD). Optional — na ho to agent waise
   * hi chalta hai, bas nishan nahi dikhta. Har event jo renderer ko jata hai,
   * isay bhi jata hai (dekho _broadcast).
   */
  setOverlay(overlay) { this._overlay = overlay || null; }

  // ── Config ──────────────────────────────────────────────────────────────

  /**
   * Renderer batata hai gateway kahan hai aur device key kya hai. Yehi wo
   * lamha hai jab sidecar uth sakta hai — is liye yahin se uthta hai.
   */
  configure({ baseUrl, apiKey, mode } = {}) {
    // ── Lifetime: apni OpenRouter key ──────────────────────────────────
    //
    // Renderer sirf "byok" kehta hai — key NAHI bhejta. Key aur ijazat dono
    // main process se aati hain (`_byokProvider`): ijazat server ke license
    // se (sirf Lifetime), key DPAPI wali store se. Renderer mein kuch bhi
    // badal lo, subscriber ka agent is raste par nahi ja sakta.
    if (mode === 'byok') {
      const provider = this._byokProvider || { allowed: () => true, getKey: () => '', getGeminiKey: () => '', getGeminiModel: () => GEMINI_PLANNER_MODEL };
      const orKey = String(provider.getKey() || '').trim();
      const gemKey = typeof provider.getGeminiKey === 'function' ? String(provider.getGeminiKey() || '').trim() : '';
      const gemModel = typeof provider.getGeminiModel === 'function' ? String(provider.getGeminiModel() || '').trim() : '';
      const nextGemModel = gemModel || GEMINI_PLANNER_MODEL;
      const activeKey = gemKey || orKey;
      const activeKind = gemKey ? 'gemini' : (orKey ? 'openrouter' : null);
      if (!activeKey) {
        // User ne apni keys chuni hain magar key nahi lagi.
        if (this._mode !== 'byok' || this._byokKey !== null) {
          this._mode = 'byok';
          this._byokKey = null;
          this._byokKind = null;
          this._geminiModel = nextGemModel;
          this._applyConfigChange();
        }
        return { ok: false, error: BYOK_NO_KEY_ERROR, code: BYOK_NO_KEY_CODE };
      }
      const modelChanged = activeKind === 'gemini' && (this._geminiModel || GEMINI_PLANNER_MODEL) !== nextGemModel;
      if (this._mode === 'byok' && this._byokKey === activeKey && this._byokKind === activeKind && !modelChanged) return { ok: true, changed: false };
      this._mode = 'byok';
      this._byokKey = activeKey;
      this._byokKind = activeKind;
      this._geminiModel = nextGemModel;
      this._applyConfigChange();
      return { ok: true, changed: true };
    }

    const base = String(baseUrl || '').replace(/\/+$/, '');
    const key = String(apiKey || '');
    if (this._mode === 'cloud' && base === this._cloud.baseUrl && key === this._cloud.apiKey) return { ok: true, changed: false };
    this._mode = 'cloud';
    this._byokKey = null;
    this._cloud = { baseUrl: base || null, apiKey: key || null };
    this._applyConfigChange();
    return { ok: true, changed: true };
  }

  /** Lifetime ka rasta: `allowed()` (server license) aur `getKey()` (OpenRouter). */
  setByokProvider(provider) {
    this._byokProvider = provider && typeof provider.allowed === 'function' && typeof provider.getKey === 'function'
      ? provider
      : null;
  }

  _applyConfigChange() {
    this._failures = 0;   // nayi config — nayi koshish
    if (this.state === 'error') { this.state = 'idle'; this.error = null; }
    if (this.child) {
      // Chalta hua process purani key par hai. Idle ho to abhi badal do —
      // supervisor naye config par foran dobara uthata hai. Busy ho to task ke baad.
      if (!this.current) this._killChild('config changed');
      else this._restartAfterTask = true;
    }
    this._startLater('config');
  }

  /**
   * Dev-only override allowed in local mode (JASMINE_COMPUTER_API_URL/KEY).
   *
   * Is liye packaged build mein ye override MOJOOD ho kar bhi nazar-andaz
   * hota hai. `app` sirf Electron ke andar hota hai; test (naqli sidecar)
   * seedha Node par chalta hai, wahan dev samjha jata hai.
   */
  _devOverrideAllowed() {
    try {
      const { app } = require('electron');
      return !app || !app.isPackaged;
    } catch {
      return true;
    }
  }

  _resolvedConfig() {
    const env = process.env;
    const dev = this._devOverrideAllowed();
    const devUrl = dev ? env.JASMINE_COMPUTER_API_URL : null;
    const devKey = dev ? env.JASMINE_COMPUTER_API_KEY : null;

    if (!dev && (env.JASMINE_COMPUTER_API_URL || env.JASMINE_COMPUTER_API_KEY) && !this._warnedOverride) {
      this._warnedOverride = true;
      console.warn('[Computer] JASMINE_COMPUTER_API_* ignored — local BYOK mode.');
    }
    if (dev && devUrl && !this._warnedOverride) {
      this._warnedOverride = true;
      console.warn(`[Computer] DEV override active: ${devUrl}.`);
    }

    if (!devUrl && this._mode === 'byok') {
      if (!this._byokKey) {
        return { apiUrl: null, apiKey: null, route: 'byok', plannerModel: '', groundingModel: '', groundingWidth: '', groundingHeight: '' };
      }
      const useGemini = this._byokKind === 'gemini';
      const activeGeminiModel = this._geminiModel || GEMINI_PLANNER_MODEL;
      return {
        apiUrl: useGemini ? GEMINI_OPENAI_URL : OPENROUTER_API_URL,
        apiKey: this._byokKey,
        route: useGemini ? 'gemini' : 'byok',
        plannerModel: useGemini ? activeGeminiModel : BYOK_PLANNER_MODEL,
        groundingModel: useGemini ? activeGeminiModel : BYOK_GROUNDING_MODEL,
        groundingWidth: '',
        groundingHeight: '',
      };
    }

    const apiUrl = devUrl || OPENROUTER_API_URL;
    const apiKey = devKey || this._byokKey || null;
    return {
      apiUrl,
      apiKey,
      route: 'byok',
      plannerModel: (dev && env.JASMINE_COMPUTER_PLANNER_MODEL) || BYOK_PLANNER_MODEL,
      groundingModel: (dev && env.JASMINE_COMPUTER_GROUNDING_MODEL) || BYOK_GROUNDING_MODEL,
      groundingWidth: (dev && env.JASMINE_COMPUTER_GROUNDING_WIDTH) || '',
      groundingHeight: (dev && env.JASMINE_COMPUTER_GROUNDING_HEIGHT) || '',
    };
  }

  isConfigured() {
    const c = this._resolvedConfig();
    return Boolean(c.apiUrl && c.apiKey);
  }

  /** Agent ki halat ek lafz mein — tools aur HUD ke liye. */
  _agentState() {
    if (this.state === 'ready' && this.child) return 'ready';
    if (this.state === 'starting' && this.child) return 'loading';
    if (this.state === 'error') return 'error';
    return 'idle';
  }

  getStatus() {
    const python = resolvePython();
    return {
      available: Boolean(python && resolveRunnerScript()),
      configured: this.isConfigured(),
      state: this.state,
      agentState: this._agentState(),
      agentReady: this._agentState() === 'ready',
      loadingFor: this.state === 'starting' && this._loadingSince ? Math.round((Date.now() - this._loadingSince) / 1000) : 0,
      error: this.error,
      busy: Boolean(this.current),
      task: this.current ? { ...this.current } : null,
      screen: this.screen,
      python,
      tesseract: resolveTesseract(),
    };
  }

  // ── Tasks ───────────────────────────────────────────────────────────────

  /**
   * Task shuru karo. FORAN lautta hai — agent loaded ho to task usi lamhe
   * chal parta hai; load ho raha ho to qatar mein (HUD "Waking up…" ke saath
   * seconds dikhata hai) aur `ready` aate hi chal parta hai. Natija
   * `waitFor(id)` se ya `computer:event` (task_done) se.
   */
  async runTask({ task, maxSteps, fast = false, source = 'unknown', overlay = true } = {}, pointer = null) {
    const text = typeof task==='string' ? task.trim() : '';
    if (!text) return { ok: false, error: 'task is empty' };
    if (!pointer && pointerRequest(text))
      return {ok:false, code:'manual_pointer_required', error:'No movement attempted. Use /pointer move in desktop Text with an exact title and pixels. Do not launch another app.'};
    if (require('../../dist/chat-context-helpers').guideOnly(text))
      return {ok:false,code:'guide_local_only',error:'Display only. No computer action.'};
    // Classic and Live work have their own transcript-bound entry points.
    // The legacy computer:run channel carries no authenticated speech turn.
    if (/voice|classic|live|speech/i.test(source))
      return {ok:false,code:'unconfirmed_turn',error:'No verified speech turn on this route.'};
    if (this.recorder?.active()) return { ok:false, error:'Please stop Automation Recorder first.' };
    if (this._shuttingDown) return { ok: false, error: 'app is shutting down' };
    if (this.current) {
      return { ok: false, error: 'busy', busyWith: { id: this.current.id, task: this.current.task } };
    }
    const runtime = describeRuntime();
    if (!runtime.ok) {
      // Poori wajah console par — tool ke jawab mein sirf pehli line, warna
      // model ko screen bhar ka rasta parhna parta hai.
      console.error('[Computer] Runtime adhoora hai:\n  ' + runtime.missing.join('\n  '));
      return { ok: false, error: `computer runtime not installed — ${runtime.missing[0]}` };
    }
    if (!this.isConfigured()) {
      if (this._mode === 'byok') return { ok: false, error: BYOK_NO_KEY_ERROR, code: BYOK_NO_KEY_CODE };
      return { ok: false, error: 'computer control not configured (no cloud credentials yet)' };
    }

    const id =`cu-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const steps = Math.max(1, Math.min(Number(maxSteps) || DEFAULT_MAX_STEPS, HARD_MAX_STEPS));
    // Reserve karo PEHLE — spawn ke dauran doosri request na ghus jaye.
    // `fast`/`overlay` bhi yahan: retry par wohi task dobara bhejna hota hai.
    this.current = {
      id, task: text, source, startedAt: Date.now(), step: 0, maxSteps: steps, status: 'starting',
      fast: Boolean(fast), overlay: Boolean(overlay), dispatchedAt: null,
    };
    // Private argument from the native confirmation only, never copied from IPC.
    if (pointer) Object.defineProperty(this.current, 'pointer', { value: pointer });
    // Supervisor haar maan chuka ho to task ek nayi koshish hai.
    if (this.state === 'error') { this.state = 'idle'; this.error = null; this._failures = 0; }
    this._everTasked = true;

    // A plan is for display only. Screen actions and requested outputs have different units.
    try {
      const planner = require('../../dist/task-planner');
      const plan = planner.plan(text);
      this.current.plan = pointer ? [] : planner.describe(plan);
      this.current.outputCount = plan.fileGoal ? plan.count : 0;
    } catch { this.current.plan = []; }
    this._registerShortcut();
    this._armWatchdog(id);
    this._broadcast({ event: 'task_queued', id, task: text, source, max_steps: steps, plan: this.current.plan });

    if (this.child && this.state === 'ready') {
      this._dispatch();
    } else {
      // Agent abhi nahi hai ya load ho raha hai — qatar mein, aur process
      // foran (backoff ka intezaar nahi).
      this._armPendingTimer(id);
      this._clearRestartTimer();
      this._ensureProcess('task');
    }
    return { ok: true, taskId: id, maxSteps: steps, agentReady: this._agentState() === 'ready' && Boolean(this.current?.dispatchedAt) };
  }

  /** Chalta hua task roko (id na do to jo bhi chal raha hai). */
  stop(taskId) {
    const guideStopped = this.guide?.stop(taskId);
    if (guideStopped && !this.current && !this.recorder?.active()) return {ok:true};
    if (!taskId && this.recorder?.active()) {
      this.recorder.cancel();
      if (!this.current) return {ok:true};
    }
    if (!this.current || (taskId && taskId !== this.current.id)) {
      return { ok: false, error: 'no such task running' };
    }
    const id = this.current.id;
    if (this.current.status === 'stopping' && this._stopTimer) return { ok: true, taskId: id };
    this.current.status = 'stopping';   // start-timer ab dobara koshish na kare
    if (!this.current.dispatchedAt) {
      // Abhi sidecar tak gaya hi nahi (agent load ho raha tha) — bas chhor do.
      this._finishNotStarted(id, { status: 'stopped', summary: 'Task stopped before it started.', error: null });
      return { ok: true, taskId: id };
    }
    this._send({ cmd: 'stop', id });
    this._broadcast({ event: 'stopping', id });
    // Sidecar cloud call kaat kar 1-2 s mein task_done deta hai. Na de to wo
    // waqai atka hai — process ka khatma hi stop hai; supervisor naya uthata hai.
    if (!this._stopTimer) {
      this._stopTimer = setTimeout(() => {
        this._stopTimer = null;
        if (this.current && this.current.id === id) this._killChild('stop timeout');
      }, STOP_GRACE_MS);
    }
    return { ok: true, taskId: id };
  }

  getResult(taskId) { return this.results.get(taskId) || null; }

  /** Natije ka intezaar (long-poll). Timeout par null. */
  waitFor(taskId, timeoutMs = 60000) {
    const done = this.results.get(taskId);
    if (done) return Promise.resolve(done);
    if (!this.current || this.current.id !== taskId) return Promise.resolve(null);
    return new Promise((resolve) => {
      const set = this.waiters.get(taskId) || new Set();
      const timer = setTimeout(() => { set.delete(entry); resolve(null); }, timeoutMs);
      const entry = (result) => { clearTimeout(timer); resolve(result); };
      set.add(entry);
      this.waiters.set(taskId, set);
    });
  }

  // ── Supervisor: uthana, zinda rakhna, dobara uthana ─────────────────────

  /** Thori der baad sidecar uthao (agar tab tak zaroorat baqi ho). */
  _startLater(why) {
    if (this._shuttingDown || this._bootTimer) return;
    this._bootTimer = setTimeout(() => {
      this._bootTimer = null;
      this._ensureProcess(why);
    }, BOOT_DELAY_MS);
    this._bootTimer.unref?.();
  }

  _clearBootTimer() {
    if (this._bootTimer) { clearTimeout(this._bootTimer); this._bootTimer = null; }
  }

  /** Process na ho to abhi uthao. Kabhi throw nahi karta. */
  _ensureProcess(why) {
    if (this._shuttingDown || this.child) return;
    // Garam rakhna band ho aur abhi tak koi task nahi aaya: kisi ko zaroorat nahi.
    if (!this._prewarm && !this._everTasked && why !== 'task') return;
    if (this._failures >= MAX_START_FAILURES) {
      this.state = 'error';
      return;
    }
    if (!this.isConfigured()) return;
    const runtime = describeRuntime();
    if (!runtime.ok) {
      if (!this._warnedRuntime) {
        this._warnedRuntime = true;
        console.warn('[Computer] Runtime adhoora hai — sidecar nahi uth sakta:\n  ' + runtime.missing.join('\n  '));
      }
      return;
    }
    this._clearRestartTimer();
    const cfg = this._resolvedConfig();
    console.log(`[Computer] Sidecar uth raha hai (${why})`);
    this._spawn(cfg, this._fingerprint(cfg));
  }

  /**
   * Process mar gaya — kab aur kaise wapas laana hai.
   *
   * Hum ne khud maara (stop timeout, watchdog, config badli…) to foran; wo
   * khud mara (crash, load fail) to backoff ke saath, aur lagatar 5 dafa
   * `ready` tak na pohnche to haar. `ready` tak pohnch kar mara ho (task ke
   * beech crash) to ginti nahi — wo start ka masla nahi tha.
   */
  _scheduleRestart(killedBy, reachedReady, reason) {
    if (this._shuttingDown || killedBy === 'app quit' || this.child || this._restartTimer) return;
    const deliberate = Boolean(killedBy);
    if (!reachedReady && !deliberate) this._failures += 1;
    else if (reachedReady) this._failures = 0;
    else if (killedBy === 'load stalled' || killedBy === 'load timeout') this._failures += 1;

    if (this._failures >= MAX_START_FAILURES) {
      this.state = 'error';
      this.error = `computer agent failed to start ${this._failures} times (${reason})`;
      console.error(`[Computer] ${this.error} — supervisor ruk gaya. Agla task ya nayi config dobara koshish karwayegi.`);
      // Task qatar mein ho to usay ab latkaye rakhne ka koi matlab nahi.
      if (this.current && !this.current.dispatchedAt) {
        this._finishNotStarted(this.current.id, { status: 'error', summary: `Computer agent could not start: ${reason}. Please try again.`, error: reason });
      }
      return;
    }
    // Hum ne maara = foran wapas (1 s). Wo khud mara = backoff.
    const step = RESTART_BACKOFF_STEPS[Math.max(0, Math.min(this._failures, RESTART_BACKOFF_STEPS.length) - 1)];
    const delay = deliberate ? Math.min(RESTART_BACKOFF_MS, 1000) : Math.min(RESTART_MAX_MS, RESTART_BACKOFF_MS * step);
    console.log(`[Computer] Supervisor: sidecar ${delay} ms mein dobara (${killedBy || reason}, failures=${this._failures})`);
    this._restartTimer = setTimeout(() => {
      this._restartTimer = null;
      this._ensureProcess('restart');
    }, delay);
    this._restartTimer.unref?.();
  }

  _clearRestartTimer() {
    if (this._restartTimer) { clearTimeout(this._restartTimer); this._restartTimer = null; }
  }

  // ── Sidecar ka process ───────────────────────────────────────────────────

  _fingerprint(cfg) {
    return crypto.createHash('sha1').update(JSON.stringify(cfg)).digest('hex');
  }

  _spawn(cfg, fp) {
    const python = resolvePython();
    const runner = resolveRunnerScript();
    const tesseract = resolveTesseract();
    const path = require('path');

    this.state = 'starting';
    this.error = null;
    this._spawnedWith = fp;
    this._loadingSince = Date.now();
    this._loadingFor = 0;
    console.log(`[Computer] Sidecar: ${python} (planner=${cfg.plannerModel}, grounding=${cfg.groundingModel}, ocr=${tesseract ? 'yes' : 'no'})`);

    const env = {
      ...process.env,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUNBUFFERED: '1',
      JASMINE_COMPUTER_API_URL: cfg.apiUrl,
      JASMINE_COST_DB: require('./api-cost').filename(app.getPath('userData')),
      JASMINE_COMPUTER_API_KEY: cfg.apiKey,
      JASMINE_COMPUTER_ROUTE: cfg.route || 'byok',
      JASMINE_COMPUTER_PLANNER_MODEL: cfg.plannerModel,
      JASMINE_COMPUTER_GROUNDING_MODEL: cfg.groundingModel,
      JASMINE_COMPUTER_GROUNDING_WIDTH: String(cfg.groundingWidth || '0'),
      JASMINE_COMPUTER_GROUNDING_HEIGHT: String(cfg.groundingHeight || '0'),
      ...(tesseract ? { JASMINE_COMPUTER_TESSERACT: tesseract } : {}),
    };

    const child = spawn(python, [runner], {
      cwd: path.dirname(runner),
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    child.__jasmineReady = false;

    readline.createInterface({ input: child.stdout }).on('line', (line) => this._onLine(child, line));
    readline.createInterface({ input: child.stderr }).on('line', (line) => {
      if (line.trim()) console.log('[Computer/py]', line);
    });

    // Pipe tootne par (EPIPE — process ja chuka, hum abhi likh rahe hain) Node
    // stream par `error` bhejta hai. Bina sunne wale ke wo uncaught exception
    // ban jata hai aur main process le doobta hai. Yahan sunna hi kaafi hai:
    // asal khabar `exit` handler se aati hai.
    child.stdin.on('error', (err) => {
      console.warn('[Computer] Sidecar ki stdin band ho gayi:', err.message);
    });

    // Handlers apna hi child yaad rakhte hain. Ye zaroori hai: ek marte hue
    // process ka `exit` us waqt bhi aa sakta hai jab uski jagah naya process
    // uth chuka ho, aur bina is pehchan ke wo purana event naye process ki
    // halat mita deta (state 'idle', child null) — halanke naya bilkul theek
    // chal raha hota.
    child.on('error', (err) => this._onExit(child, null, err));
    child.on('exit', (code, signal) => this._onExit(child, code, null, signal));

    this._armLoadTimers();
  }

  /** Load ki dhadkan ka pehra + kul hadd. */
  _armLoadTimers() {
    this._armLoadStall();
    if (this._loadCapTimer) clearTimeout(this._loadCapTimer);
    this._loadCapTimer = setTimeout(() => {
      this._loadCapTimer = null;
      if (this.child && this.state === 'starting') {
        console.error(`[Computer] Agent ${Math.round(LOAD_HARD_CAP_MS / 60000)} minute mein load nahi hua — process badal rahe hain.`);
        this._killChild('load timeout');
      }
    }, LOAD_HARD_CAP_MS);
    this._loadCapTimer.unref?.();
  }

  _armLoadStall() {
    if (this._loadStallTimer) clearTimeout(this._loadStallTimer);
    this._loadStallTimer = setTimeout(() => {
      this._loadStallTimer = null;
      if (this.child && this.state === 'starting') {
        console.error(`[Computer] Sidecar load ke dauran ${LOAD_STALL_MS / 1000}s se khamosh — hang samajh kar badal rahe hain.`);
        this._killChild('load stalled');
      }
    }, LOAD_STALL_MS);
    this._loadStallTimer.unref?.();
  }

  _clearLoadTimers() {
    if (this._loadStallTimer) { clearTimeout(this._loadStallTimer); this._loadStallTimer = null; }
    if (this._loadCapTimer) { clearTimeout(this._loadCapTimer); this._loadCapTimer = null; }
  }

  /**
   * Sidecar ko ek paigham. Kabhi throw nahi karta.
   *
   * `writable` kaafi nahi hai: process abhi abhi mara ho to stream apne aap ko
   * likhne ke qabil samajhta rehta hai aur write BAAD mein EPIPE deti hai. Wo
   * ghalti stream ke `error` event par aati hai — jise koi sun na raha ho to
   * Node use uncaught exception bana deta hai, yani poora main process gir
   * sakta hai. Ek band hote hue sidecar ki wajah se app ka girna qubool nahi.
   */
  _send(msg) {
    const child = this.child;
    if (!child || !child.stdin || !child.stdin.writable) {
      if (msg.cmd === 'run' && this.current?.id === msg.id) this.current.notWritten = true;
      return false;
    }
    try {
      child.stdin.write(JSON.stringify(msg) + '\n');
      return true;
    } catch (err) {
      console.warn('[Computer] Sidecar ko paigham nahi bheja ja saka:', err.message);
      return false;
    }
  }

  _onLine(child, line) {
    if (!child) return;
    if (child !== this.child) return;   // purane process ki aakhri saansein
    let ev;
    try { ev = JSON.parse(line); } catch { console.log('[Computer/py]', line); return; }

    // A delayed result must not end a newer task or undo a local Stop.
    if (!ev || typeof ev.event !== 'string') return;
    if (ev.id && (!this.current || ev.id !== this.current.id ||
        (this._currentOwner && child !== this._currentOwner))) return;
    // Click coordinates are local to the HUD. Never broadcast or store them.
    if (ev.event === 'cursor_click' || ev.event === 'cursor_move') {
      const moving = ev.event === 'cursor_move';
      const t = this.current;
      const {id, step, x, y, at} = ev;
      if (!t || !t.overlay || t.status !== 'running' || !id || id !== t.id ||
          !Number.isSafeInteger(step) || step < 1 || step !== t.step || step <= (t.lastClickStep || 0) || (moving && step <= (t.lastMoveStep || 0)) ||
          ![x,y,at].every(Number.isSafeInteger) || x < 0 || y < 0 || x > 65535 || y > 65535 ||
          Math.abs(Date.now() - at) > 1000) return;
      if (moving) t.lastMoveStep = step; else t.lastClickStep = step;
      try { this._overlay?.event({ event:ev.event, id, step, x, y, at }); }
      catch { /* Loss of visual feedback must never cause a second input. */ }
      return;
    }
    if (['task_starting', 'task_started', 'step', 'action_verified', 'task_done', 'stopping'].includes(ev.event)) {
      const task = this.current;
      if (!task || task.id !== ev.id) return;
      if (ev.event === 'task_starting' && task.status !== 'starting') return;
      if (ev.event === 'step' && (!Number.isSafeInteger(ev.step) || ev.step <= task.step)) return;
      if (ev.event === 'stopping') task.status = 'stopping';
      if (task.status === 'stopping' && !['stopping', 'task_done'].includes(ev.event)) return;
      if (ev.event === 'action_verified') {
        if (ev.verified !== (task.verified || 0) + 1 || ev.verified > task.step) return;
        task.verified = ev.verified;
      }
      if (ev.event === 'task_done') {
        const stopped = task.status === 'stopping';
        if (task.plan) ev.plan = task.plan;
        if (!stopped && ev.status === 'done' && task.outputCount) {
          ev.status = 'unverified';
          ev.notes = [];
          ev.summary = 'स्क्रीन के चरण जाँचे गए। '+task.outputCount+' फ़ाइलों का मिलान बाकी है। + से Task Planner खोलें।';
        }
        const checked = Number.isSafeInteger(ev.verified) && ev.verified > 0 &&
          ev.verified === ev.attempted && ev.verified === task.verified;
        if (stopped || (ev.status === 'done' && !checked)) {
          ev.status = stopped ? 'stopped' : 'unverified';
          ev.summary = stopped ? 'काम रोका गया।' : 'नतीजे की पुष्टि नहीं हुई। दोहराने से पहले पिछला कदम जाँचें।';
          ev.notes = [];
        }
        if (ev.releaseFailed === true) {
          ev.status = stopped || ev.status === 'stopped' ? 'stopped' : 'error';
          ev.notes = [];
          ev.summary = 'Input release की पुष्टि नहीं हुई। कुंजियाँ और माउस बटन जाँचें। S3 को फिर शुरू करने तक इनपुट बंद है।';
        }
      }
    }

    switch (ev.event) {
      case 'booting':
        this.screen = ev.screen || this.screen;
        this._armLoadStall();
        break;
      case 'loading':
        // Zinda hai, agent load kar raha hai. Task qatar mein ho to HUD ko
        // seconds dikhao (task_starting) — ruki hui ghari "atak gaya" lagti hai.
        this._loadingFor = Number(ev.elapsed) || 0;
        this._armLoadStall();
        if (this.current && !this.current.dispatchedAt) {
          this._broadcast({ event: 'task_starting', id: this.current.id, elapsed: this._loadingFor, stage: ev.stage || 'loading agent' });
        }
        this._broadcast({ event: 'agent_state', state: 'loading', loadingFor: this._loadingFor });
        return;
      case 'ready': {
        const secs = ev.seconds != null ? ` (${ev.seconds}s mein)` : '';
        console.log(`[Computer] Agent tayyar${secs} — task foran shuru hoga.`);
        this.state = 'ready';
        this.error = null;
        this.screen = ev.screen || this.screen;
        child.__jasmineReady = true;
        this._failures = 0;
        this._clearLoadTimers();
        this._broadcast({ event: 'agent_state', state: 'ready' });
        // Koi task intezaar mein hai? Abhi bhejo.
        if (this.current && !this.current.dispatchedAt && this.current.status === 'starting') this._dispatch();
        return;
      }
      case 'load_error':
        console.error('[Computer] Agent load fail:', ev.message);
        this.error = ev.message || 'agent load failed';
        // Process ab exit 2 karega — _onExit supervisor ko chalata hai.
        break;
      case 'warm':
        break;
      case 'task_started':
        if (this.current && this.current.id === ev.id) {
          this.current.status = 'running';
          this._clearStartTimer();
        }
        break;
      case 'task_starting':
        // Sidecar zinda hai, task se pehle kuch intezaar hai (pichhle stop ka
        // thread mouse chhor raha ho) — start-timer aage, START_HARD_CAP tak.
        if (this.current && this.current.id === ev.id && this.current.status === 'starting' && this.current.dispatchedAt) {
          const since = Date.now() - this.current.dispatchedAt;
          if (since < START_HARD_CAP_MS) this._armStartTimer(ev.id);
        }
        break;
      case 'step':
        if (this.current && this.current.id === ev.id) {
          this.current.step = ev.step;
          this.current.status = 'running';
          this.current.thought = ev.thought;
        }
        break;
      case 'task_done':
        this._finish(ev);
        break;
      case 'error':
        console.warn('[Computer] sidecar error:', ev.message, ev.id || '');
        if (ev.id && this.current && this.current.id === ev.id) {
          if (this.current.status === 'stopping') {
            // This is not a Stop acknowledgement. Keep the grace timer armed
            // until task_done or process exit, and never replace Stop by error.
            return;
          }
          if (ev.message === 'busy') {
            // Sidecar apne hisaab se abhi pichhla task chala raha hai, hamare
            // hisaab se nahi — do halatein alag ho gayin. Process badal kar
            // uncertain delivery, do not replay.
            this._killChild('busy');
          } else {
            // "task is empty" waghaira — hamari taraf se reserve tha; azad karo.
            this._finish({ id: ev.id, status: 'error', steps: 0, summary: `Computer agent error: ${ev.message}`, error: ev.message, notes: [] });
          }
        }
        break;
      default:
        break;
    }
    this._broadcast(ev);
  }

  _finish(result) {
    const id = result.id;
    if (this.current && this.current.id === id) {
      result.task = this.current.task;
      result.source = this.current.source;
      result.startedAt = this.current.startedAt;
      this.current = null;
      this._currentOwner = null;
    }
    result.finishedAt = Date.now();
    this.results.set(id, result);
    while (this.results.size > RESULT_HISTORY) this.results.delete(this.results.keys().next().value);
    if (this._stopTimer) { clearTimeout(this._stopTimer); this._stopTimer = null; }
    this._clearWatchdog();
    this._clearStartTimer();
    this._clearPendingTimer();
    this._unregisterShortcut();
    // Task ke dauran credentials badle the — ab process naye par utha lo.
    if (this._restartAfterTask && this.child && !this._shuttingDown) {
      this._restartAfterTask = false;
      this._killChild('config changed');
    }
    // Process kisi wajah se nahi hai aur supervisor ne waqfa nahi rakha? Uthao.
    if (!this.child && !this._restartTimer && !this._shuttingDown) this._startLater('after task');
    const set = this.waiters.get(id);
    if (set) { this.waiters.delete(id); set.forEach((resolve) => resolve(result)); }
  }

  _onExit(child, code, err, signal) {
    const reason = err ? err.message : `exit ${code}${signal ? ` (${signal})` : ''}`;
    console.log('[Computer] Sidecar band:', reason);
    const mine = this.child === child;
    const killedBy = child.__jasmineKillReason || null;
    const reachedReady = Boolean(child.__jasmineReady);

    // Halat sirf tab badlo jab ye WAHI process ho jo abhi hamara hai. Agar
    // ise pehle hi detach kiya ja chuka hai (`_killChild`), to `this.child`
    // ya to null hai ya naya process — dono soorat mein use chherna ghalat hai.
    if (mine) {
      this.child = null;
      this.state = err ? 'error' : 'idle';
      if (err) this.error = err.message;
      this._clearLoadTimers();
    }

    // Supervisor pehle — taake task ki retry ko pata ho ke naya process aa raha hai.
    if (mine || killedBy) this._scheduleRestart(killedBy, reachedReady, reason);

    if (this.current && this._currentOwner === child) {
      // Chalta hua task ISI process ke paas tha.
      const steps = this.current.step || 0;
      // Task ke beech mein mara — sidecar apna cursor cleanup nahi kar saka.
      // The marker is owned by the HUD. Never reset the user's cursor scheme on child exit.
      if (START_FAILURES.has(killedBy)) {
        this._retryOrFinish(killedBy);
      } else {
        const outcome = this.current.status === 'stopping' || killedBy === 'stop timeout' || killedBy === 'app quit'
          ? { status: 'stopped', summary: `Task stopped after ${steps} steps.`, error: null }
          : killedBy === 'watchdog'
            ? {
              status: 'error',
              summary: `Task ran past its ${TASK_WATCHDOG_MS / 60000}-minute limit after ${steps} steps and was stopped. It may be stuck on a screen it cannot get past.`,
              error: 'watchdog timeout',
            }
            : {
              status: 'error',
              summary: `Computer agent process died (${reason}) after ${steps} steps.`,
              error: reason,
            };
        const result = { id: this.current.id, steps, notes: [], ...outcome };
        this._finish(result);
        this._broadcast({event:'task_done', ...result});
      }
    } else if (this.current && !this.current.dispatchedAt && mine && killedBy === 'app quit') {
      this._finishNotStarted(this.current.id, { status: 'stopped', summary: 'Task stopped before it started.', error: null });
    }
    // `process_exit` sirf tab jab koi task baqi na ho. Task qatar mein ho
    // (agent load ho raha tha, ya retry) to HUD 'starting' par hi rahe —
    // supervisor naya process laayega aur `ready` par task khud chal parega.
    if (!this.current) this._broadcast({ event: 'process_exit', reason });
  }

  /**
   * Sidecar band karo — aur usay USI LAMHE detach kar do.
   *
   * Detach synchronous hona zaroori hai. `kill()` ke baad `exit` event agle
   * tick se pehle nahi aata, aur us darmiyani lamhe mein koi aur raasta
   * `this.child` ko zinda samajh kar `_send()` kar sakta hai — ek aise process
   * ko jo mar chuka hai. Yahan haath ke haath null kar dena us raaste ko band
   * kar deta hai.
   */
  _killChild(why) {
    const child = this.child;
    if (!child) return;
    console.log('[Computer] Sidecar ko band kar rahe hain:', why);
    child.__jasmineKillReason = why;
    this.child = null;
    this.state = 'idle';
    this._clearLoadTimers();
    try { child.stdin.end(); } catch { /* */ }
    try { child.kill(); } catch { /* */ }
    // Aur uska poora tree bhi. `child.kill()` sirf trampoline ko maarta hai —
    // asli Python (mouse/keyboard wala) uska child hai aur bach jata hai.
    // App quit par ye sync hona chahiye, warna app pehle nikal jati hai.
    if (typeof killProcessTree === 'function') killProcessTree(child.pid, { sync: why === 'app quit' });
  }

  // ── Task ka hawala: bhejo, shuru hone ka pehra, ek retry ────────────────

  /**
   * `current` task sidecar ko bhejo aur "shuru hua?" ka pehra lagao.
   *
   * Likhai ka jawab dekha jata hai — `_send()` ka false phenk diya jaye to
   * task kabhi shuru na ho magar `current` bhara rahe.
   */
  _dispatch() {
    const t = this.current;
    if (!t || !this.child || t.status !== 'starting' || t.dispatchedAt) return;
    if (t.pointer) {
      if (Date.now() >= t.pointer.expires - 8000 || !this._shortcutOn || !this._overlay) {
        this.stop(t.id);
        return;
      }
      if (!this._overlay.ready || this._overlay.visibleId !== t.id) {
        setTimeout(() => { if (this.current === t) this._dispatch(); }, 75).unref?.();
        return;
      }
    }
    // Kaunse process ke paas ye task hai — `current` ke andar nahi, kyunki wo
    // object IPC par renderer tak jata hai aur ChildProcess serialize nahi hota.
    this._currentOwner = this.child;
    t.dispatchedAt = Date.now();
    this._clearPendingTimer();
    const sent = this._send({ cmd: 'run', id: t.id, task: t.task, max_steps: t.maxSteps, fast: t.fast, overlay: t.overlay,
      ...(t.pointer ? {pointer:t.pointer} : {}) });
    if (!sent) {
      // Process hai magar likha nahi ja saka = mar raha hai. Usay band kar do;
      // uska exit hamein retry par le jayega.
      this._killChild('not delivered');
      return;
    }
    this._armStartTimer(t.id);
  }

  _armStartTimer(taskId) {
    this._clearStartTimer();
    this._startTimer = setTimeout(() => {
      this._startTimer = null;
      const t = this.current;
      if (!t || t.id !== taskId || t.status !== 'starting') return;
      console.error(`[Computer] Task ${taskId} ${START_TIMEOUT_MS / 1000}s mein shuru nahi hua — sidecar badal kar dobara.`);
      if (this.child) this._killChild('start timeout');
      else this._retryOrFinish('start timeout');
    }, START_TIMEOUT_MS);
    this._startTimer.unref?.();
  }

  _clearStartTimer() {
    if (this._startTimer) { clearTimeout(this._startTimer); this._startTimer = null; }
  }

  _armPendingTimer(taskId) {
    this._clearPendingTimer();
    this._pendingTimer = setTimeout(() => {
      this._pendingTimer = null;
      const t = this.current;
      if (!t || t.id !== taskId || t.dispatchedAt) return;
      console.error(`[Computer] Task ${taskId}: agent ${Math.round(PENDING_MAX_MS / 60000)} minute mein tayyar nahi hua — task naakaam.`);
      this._finishNotStarted(taskId, {
        status: 'error',
        summary: `Computer agent is still loading after ${Math.round(PENDING_MAX_MS / 60000)} minutes. Please try again shortly.`,
        error: 'agent not ready',
      });
    }, PENDING_MAX_MS);
    this._pendingTimer.unref?.();
  }

  _clearPendingTimer() {
    if (this._pendingTimer) { clearTimeout(this._pendingTimer); this._pendingTimer = null; }
  }

  /**
   * A timeout, busy reply, or exception during write may follow input.
   * Only a confirmed pre-write failure is eligible below.
   *
   * Ek dafa naye process par WOHI task, wohi id — taake `waitFor(id)` wale
   * (voice) ko kuch badla na lage. Supervisor process laata hai,
   * `ready` par task khud chal parta hai. Doosri dafa bhi na chale to saaf
   * error abhi, 22-minute ke watchdog ka intezaar nahi.
   */
  _retryOrFinish(why) {
    const t = this.current;
    if (!t) return;
    this._clearStartTimer();
    if (t.status === 'stopping' || !t.notWritten || why !== 'not delivered' || t.step || t.status !== 'starting') {
      const stopped = t.status === 'stopping';
      const result = { id:t.id, steps:t.step || 0, notes:[], status:stopped?'stopped':'unverified',
        error:stopped?null:why, summary:'काम रुक गया। पिछली कार्रवाई का परिणाम जाँचें। कोई कदम फिर से नहीं चलाया गया।' };
      this._finish(result);
      this._broadcast({event:'task_done', ...result});
      return;
    }
    if (!t.retried && !t.pointer) {
      t.retried = true;
      delete t.notWritten;
      t.dispatchedAt = null;
      t.status = 'starting';
      this._currentOwner = null;
      console.warn(`[Computer] Task ${t.id} shuru nahi hua (${why}) — naya sidecar, ek aur koshish.`);
      this._armPendingTimer(t.id);
      if (this.child && this.state === 'ready') this._dispatch();
      else this._ensureProcess('retry');
      return;
    }
    console.error(`[Computer] Task ${t.id} dobara bhi shuru nahi hua (${why}) — naakaam.`);
    this._finishNotStarted(t.id, {
      status: 'error',
      summary: `Computer agent did not start (${why}). Please try again.`,
      error: why,
    });
  }

  /** Task jo kabhi shuru nahi hua — natija likho aur HUD/renderer ko `task_done` do. */
  _finishNotStarted(taskId, outcome) {
    const result = { id: taskId, steps: 0, seconds: 0, notes: [], ...outcome };
    this._finish(result);
    this._broadcast({ event: 'task_done', ...result });
  }

  // ── Watchdog / shortcut / broadcast ─────────────────────────────────────

  _armWatchdog(taskId) {
    this._clearWatchdog();
    this._watchdog = setTimeout(() => {
      this._watchdog = null;
      if (!this.current || this.current.id !== taskId) return;
      console.error(`[Computer] Task ${taskId} ${TASK_WATCHDOG_MS / 60000} minute se chal raha hai — zabardasti band.`);
      // Narmi ki koshish nahi: watchdog ka matlab hi ye hai ke narmi kaam nahi
      // kar rahi. Process maarna hi wo ek cheez hai jo hamesha chalti hai.
      if (this.child) this._killChild('watchdog');
      else this._finishNotStarted(taskId, { status: 'error', summary: 'Task timed out before the agent could start.', error: 'watchdog timeout' });
    }, TASK_WATCHDOG_MS);
    this._watchdog.unref?.();
  }

  _clearWatchdog() {
    if (this._watchdog) { clearTimeout(this._watchdog); this._watchdog = null; }
  }

  _registerShortcut() {
    if (this._shortcutOn) return;
    try {
      this._shortcutOn = globalShortcut.register(EMERGENCY_SHORTCUT, () => {
        console.log('[Computer] Emergency stop (shortcut).');
        this.stop();
      });
    } catch (err) {
      console.warn('[Computer] Shortcut register nahi hua:', err.message);
    }
  }

  _unregisterShortcut() {
    if (!this._shortcutOn) return;
    try { globalShortcut.unregister(EMERGENCY_SHORTCUT); } catch { /* */ }
    this._shortcutOn = false;
  }

  onEvent(listener) {
    if (typeof listener !== 'function') return () => {};
    this._eventListeners.add(listener);
    return () => this._eventListeners.delete(listener);
  }

  _broadcast(ev) {
    for (const listener of this._eventListeners) {
      try { listener(ev); } catch {}
    }
    // Screen overlay pehle — wo user ko sab se pehle nazar aata hai.
    if (this._overlay) {
      try { this._overlay.event(ev); } catch (err) { console.warn('[Computer] Overlay event fail:', err.message); }
    }
    const { safeSend } = require('../main/shared/safe-send');
    safeSend(this.mainWindow, 'computer:event', ev);
  }

  /** App band ho rahi hai — supervisor ruk jaye, process tree sync mare. */
  shutdown() {
    this.guide?.stop();
    this._shuttingDown = true;
    this._clearBootTimer();
    this._clearRestartTimer();
    this._clearLoadTimers();
    this._clearWatchdog();
    this._clearStartTimer();
    this._clearPendingTimer();
    if (this._stopTimer) { clearTimeout(this._stopTimer); this._stopTimer = null; }
    this._unregisterShortcut();
    if (this.child) {
      // Task chal raha ho to sidecar ka `os._exit` cursor wapas nahi karega —
      // aur app ke jaane ke baad `exit` handler ka bharosa nahi. Abhi karo.
      this._send({ cmd: 'shutdown' });
      this._killChild('app quit');
    }
  }
}

// Match only a direct instruction, never quoted advice, history or prose.
function pointerRequest(text) {
  if (typeof text !== 'string') return null;
  const line = text.trim();
  const match = /^\/pointer move "([^"\x00-\x1f\u202a-\u202e\u2066-\u2069]{1,150})" ([1-9]\d{0,4}) ([1-9]\d{0,4})$/i.exec(line);
  if (match && match[1].trim() && +match[2] < 65536 && +match[3] < 65536)
    return {title:match[1], x:+match[2], y:+match[3]};
  // An isolated request for an existing visible target can use the configured
  // voice screen tool. Text still needs the manual, exact-pixel form.
  if (/^(?:please |just )?move (?:the |my |your )?(?:mouse|pointer|cursor) (?:to|over|onto) [^,;.!?]{1,100}[.!]?$/i.test(line)
      && !/\b(?:and|then|click|type|open|press)\b/i.test(line)) return {help:true, targeted:true};
  if (/^\/pointer\b/i.test(line) || /^(?:please |just |sirf |सिर्फ )?(?:move (?:the |my |your )?(?:mouse|pointer|cursor)(?: around)?|(?:mouse|cursor|pointer|माउस|माउस कर्सर|कर्सर)(?: ko| को)? (?:move(?: karo| kar do)?|hila[o]?|चलाओ|हिलाओ|मूव करो|चलाकर दिखाओ))(?: please| करके दिखाओ| karke dikhao)?[.!।]?$/i.test(line))
    return {help:true};
  return null;
}

module.exports = { ComputerManager, EMERGENCY_SHORTCUT, pointerRequest };
