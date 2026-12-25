// ═══════════════════════════════════════════════════════════════
//  ComputerOverlay — screen par "agent chala raha hai" ka nishan
//
//  Jab computer-use agent kaam karta hai to primary screen par:
//    - kinaron ka Apple-style glow (aura), cursor ke peeche comet, click par ripple
//    - upar beech mein HUD: step, soch, waqt, source, aur hover par khulne wala
//      details panel (poora task + har step ki activity). HUD par koi button
//      nahi aur wo click-through hai — agent ke clicks aar-paar jate hain.
//  Ye HAR app ke upar dikhta hai — user chahe kisi bhi screen par ho.
//
//  Rendering ek alag Python process karta hai (jasmine-computer/overlay_hud.py),
//  Electron ki window nahi. Wajah test se nikli: agent har step par screenshot
//  leta hai, aur Electron ki transparent window ko screenshot se nikalne par
//  (content protection) wo KAALI aa jati hai — agent andha. Windows ka layered
//  window (UpdateLayeredWindow + WDA_EXCLUDEFROMCAPTURE) screenshot mein bilkul
//  nahi aata. Isi liye tasveer Python banata hai; yahan sirf state hai.
//
//  Ye class state ki maalik hai: manager ke events ek chhote reducer se guzar
//  kar poora snapshot Python ko jata hai (`{"cmd":"state"}`). Python ka
//  `{"event":"stop"}` manager.stop() tak pohnchta hai: HUD par koi Stop button
//  nahi, ye user ke ASLI keyboard ka Esc hai (jasmine-computer/esc_guard.py —
//  agent ka apna dabaya hua Esc nahi ginta). Hook HUD ke process mein is liye
//  hai ke "HUD dikh raha hai" aur "Esc rokta hai" hamesha ek saath sach hon.
//  Baqi raaste: mouse hilana, Ctrl+Alt+Esc, voice, app ke title bar ka Stop.
//
//  Process pehle task par uthta hai (~1 s), phir garam rehta hai; 15 minute
//  koi task na ho to band. Python na mile to overlay chup-chaap nahi chalta —
//  agent par koi asar nahi.
// ═══════════════════════════════════════════════════════════════

const path = require('path');
const readline = require('readline');

const LINGER_MS = 6000;           // natija itni der dikhao, phir chhupao
const LEAVE_MS = 450;             // is se itna pehle exit animation shuru
const IDLE_MS = 15 * 60 * 1000;
const HISTORY_MAX = 40;          // itne steps HUD ke details panel ke liye yaad rakho

class ComputerOverlay {
  /**
   * @param {{ onStop?: (taskId: string) => void, spawnProcess?: Function, runtime?: object }} opts
   *   `spawnProcess` / `runtime` sirf test ke liye inject hote hain.
   */
  constructor({ onStop, spawnProcess, runtime } = {}) {
    this.onStop = typeof onStop === 'function' ? onStop : () => {};
    this._spawn = spawnProcess || require('child_process').spawn;
    this._runtime = runtime || require('./computer-runtime');
    this.child = null;
    this.ready = false;
    this.state = { phase: 'idle' };
    this.layout = null;             // Python se aaya: { pill:[x,y,w,h], stop:[x,y,w,h], panel:[x,y,w,h]|null }
    this._linger = null;
    this._leave = null;
    this._idle = null;
    this._destroyed = false;
    this._warned = false;
  }

  // ── Events (ComputerManager._broadcast se) ───────────────────────────────

  event(ev) {
    if (this._destroyed || !ev || !ev.event) return;
    const s = this.state;
    // Only a fresh queue event may open a session. Late progress must never
    // overwrite the Stop indicator or mutate the completed task's history.
    if (ev.event !== 'task_queued' && ev.event !== 'process_exit') {
      if (!s.id || ev.id !== s.id || s.phase === 'idle' || s.phase === 'done') return;
      if (s.phase === 'stopping' && ev.event !== 'task_done') return;
    }
    switch (ev.event) {
      case 'cursor_move':
      case 'cursor_click': {
        const moving = ev.event === 'cursor_move';
        const {id, step, x, y, at} = ev;
        if (!this.ready || s.phase !== 'running' || s.step !== step ||
            ![step,x,y,at].every(Number.isSafeInteger) || step <= (this._lastClickStep || 0) || (moving && step <= (this._lastMoveStep || 0)) ||
            x < 0 || y < 0 || x > 65535 || y > 65535 || Math.abs(Date.now()-at) > 1000) return;
        if (moving) this._lastMoveStep = step; else this._lastClickStep = step;
        this._send({cmd:ev.event,id,step,x,y,at});
        return; // deliberately never in state snapshots or reconnects
      }
      case 'task_queued':
        this.visibleId = null;
        this._lastMoveStep = this._lastClickStep = 0;
        this._clearTimers();
        this.state = {
          phase: 'starting', id: ev.id,
          task: ev.plan?.length ? ev.plan.map((item,i)=>(i+1)+'. '+item).join('  ·  ') : ev.task, source: ev.source || 'unknown',
          maxSteps: ev.max_steps, step: 0, startedAt: Date.now(), history: [],
        };
        this._ensureProcess();
        break;
      case 'task_starting':
        // Sidecar ki dhadkan: "zinda hoon, agent load kar raha hoon". Pehle
        // ise gira diya jata tha, to HUD par sirf "Waking up the agent…" khara
        // rehta aur thandi machine par wo 2-3 minute atka hua lagta tha. Ab
        // seconds saath chalte hain — user ko dikhta hai ke kaam ho raha hai.
        if (s.phase !== 'starting') return;
        this.state = { ...s, loadingFor: Number(ev.elapsed) || 0 };
        break;
      case 'task_started':
        this.state = { ...s, phase: 'running', id: ev.id || s.id, maxSteps: ev.max_steps ?? s.maxSteps };
        break;
      case 'action_verified':
        if (s.phase !== 'running' || ev.id !== s.id) return;
        this.state = { ...s, verified: ev.verified, thought: 'Screen checked · ' + ev.verified,
          history: (s.history || []).map(row => row.step === ev.step
            ? { ...row, thought: '✓ ' + row.thought } : row) };
        break;
      case 'step':
        if (s.phase !== 'running' || !Number.isSafeInteger(ev.step) || ev.step <= s.step) return;
        this.state = {
          ...s, phase: 'running',
          step: ev.step, maxSteps: ev.max_steps ?? s.maxSteps, thought: ev.thought || s.thought, action: ev.action,
          // HUD ke "details" panel ke liye har step ki ek line — aakhri HISTORY_MAX.
          history: (s.history || []).concat([{
            step: ev.step, thought: ev.thought || '', action: ev.action || '',
            at: Math.max(0, Date.now() - (s.startedAt || Date.now())),
          }]).slice(-HISTORY_MAX),
        };
        break;
      case 'stopping':
        this.state = { ...s, phase: 'stopping' };
        break;
      case 'task_done':
        this.state = {
          ...s, phase: 'done', status: ev.status, summary: ev.summary,
          steps: ev.steps ?? s.step, finishedAt: Date.now(),
        };
        this._scheduleHide();
        break;
      case 'process_exit':
        // `task_done` pehle aa chuka hota hai (manager _finish se). Agar nahi
        // aaya — matlab task ke baghair process gira — to bas chhupa do.
        if (s.phase !== 'done' && s.phase !== 'idle') this._hideNow();
        return;
      default:
        return;
    }
    this._push();
  }

  getState() { return { ...this.state }; }

  // ── Python process ──────────────────────────────────────────────────────

  _ensureProcess() {
    if (this.child) return;
    const python = this._runtime.resolvePython();
    const runner = this._runtime.resolveRunnerScript();
    if (!python || !runner) {
      if (!this._warned) { this._warned = true; console.warn('[Overlay] Python runtime nahi mila — overlay ke baghair chal rahe hain.'); }
      return;
    }
    const script = path.join(path.dirname(runner), 'overlay_hud.py');
    let child;
    try {
      child = this._spawn(python, [script], {
        cwd: path.dirname(script),
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      console.warn('[Overlay] spawn fail:', err.message);
      return;
    }
    this.child = child;
    this.ready = false;
    readline.createInterface({ input: child.stdout }).on('line', (line) => this._onLine(child, line));
    readline.createInterface({ input: child.stderr }).on('line', (line) => { if (line.trim()) console.log('[Overlay/py]', line); });
    child.stdin.on('error', () => { /* process ja chuka — exit handler sambhalta hai */ });
    child.on('error', (err) => this._onExit(child, err.message));
    child.on('exit', (code, signal) => this._onExit(child, `exit ${code}${signal ? ` (${signal})` : ''}`));
  }

  _onLine(child, line) {
    if (child !== this.child) return;
    let ev;
    try { ev = JSON.parse(line); } catch { console.log('[Overlay/py]', line); return; }
    switch (ev.event) {
      case 'ready':
        this.ready = true;
        this._push();
        break;
      case 'visible':
        if (ev.id && ev.id === this.state.id) this.visibleId = ev.id;
        break;
      case 'layout':
        this.layout = { pill: ev.pill || null, stop: ev.stop || null, panel: ev.panel || null };
        break;
      case 'stop': {
        const id = String(ev.id || this.state.id || '');
        if (!id || id !== this.state.id || !['running','starting'].includes(this.state.phase)) return;
        console.log(`[Overlay] Stop (${ev.via || 'hud'}) — task ${id || '?'}`);
        try { this.onStop(id); } catch (err) { console.warn('[Overlay] stop fail:', err.message); }
        break;
      }
      case 'error':
        console.warn('[Overlay/py] error:', ev.message);
        break;
      default:
        break;
    }
  }

  _onExit(child, reason) {
    if (child !== this.child) return;
    console.log('[Overlay] process band:', reason);
    this.child = null;
    this.ready = false;
    this.layout = null;
    this.visibleId = null;
    if (['starting','running'].includes(this.state.phase)) {
      try { this.onStop(this.state.id); } catch {}
    }
  }

  _send(msg) {
    const child = this.child;
    if (!child || !child.stdin || !child.stdin.writable) return false;
    try { child.stdin.write(JSON.stringify(msg) + '\n'); return true; } catch { return false; }
  }

  _push() {
    if (!this.child || !this.ready) return;
    this._send({ cmd: 'state', state: this.state });
  }

  _hideNow() {
    this._clearTimers();
    this.state = { phase: 'idle' };
    this._send({ cmd: 'hide' });
    this._armIdle();
  }

  _scheduleHide() {
    this._clearTimers();
    this._leave = setTimeout(() => {
      this._leave = null;
      this.state = { ...this.state, leaving: true };
      this._push();
    }, Math.max(0, LINGER_MS - LEAVE_MS));
    this._linger = setTimeout(() => { this._linger = null; this._hideNow(); }, LINGER_MS);
    this._leave.unref?.();
    this._linger.unref?.();
  }

  _clearTimers() {
    if (this._leave) { clearTimeout(this._leave); this._leave = null; }
    if (this._linger) { clearTimeout(this._linger); this._linger = null; }
    if (this._idle) { clearTimeout(this._idle); this._idle = null; }
  }

  _armIdle() {
    if (this._idle) clearTimeout(this._idle);
    this._idle = setTimeout(() => {
      this._idle = null;
      if (this.state.phase === 'idle') this._kill('idle');
    }, IDLE_MS);
    this._idle.unref?.();
  }

  _kill(why) {
    const child = this.child;
    if (!child) return;
    console.log('[Overlay] process band kar rahe hain:', why);
    this.child = null;
    this.ready = false;
    try { child.stdin.write(JSON.stringify({ cmd: 'shutdown' }) + '\n'); } catch { /* */ }
    try { child.stdin.end(); } catch { /* */ }
    setTimeout(() => {
      try { child.kill(); } catch { /* */ }
      // Sidecar ki tarah HUD bhi do PID hai (venv trampoline + asli Python) —
      // akela `kill()` neeche wale ko nahi chhoota. Dekho computer-runtime.
      this._killTree(child.pid, false);
    }, 1500).unref?.();
  }

  _killTree(pid, sync) {
    try { this._runtime.killProcessTree?.(pid, { sync }); } catch { /* ja chuka */ }
  }

  /** App band ho rahi hai. */
  destroy() {
    this._destroyed = true;
    this._clearTimers();
    this.state = { phase: 'idle' };
    if (this.child) {
      const child = this.child;
      this.child = null;
      try { child.stdin.write(JSON.stringify({ cmd: 'shutdown' }) + '\n'); } catch { /* */ }
      try { child.stdin.end(); } catch { /* */ }
      try { child.kill(); } catch { /* */ }
      // Sync: app nikal rahi hai, async kill kabhi chalta hi nahi.
      this._killTree(child.pid, true);
    }
  }
}

// Display-only path. No planner, action IPC, renderer coordinates or direct input.
const guideMessages = {
  shown: 'चुना हुआ कंट्रोल पाँच सेकंड तक दिखाया। कोई क्लिक नहीं किया।',
  missing: 'दिखती हुई विंडो या इस नाम का कंट्रोल नहीं मिला। दोनों के पूरे नाम जाँचें।',
  ambiguous: 'इस नाम की एक से ज़्यादा विंडो या कंट्रोल मिले। एक स्पष्ट लक्ष्य चुनें।',
  stale: 'जगह, फ़ोकस या लक्ष्य की पुष्टि नहीं रही। Guide हटा दिया।',
  unsafe: 'लक्ष्य सुरक्षित और साफ़ दिखाई देने की पुष्टि नहीं हुई। दोनों विंडो साथ दिखनी चाहिए।',
  timeout: 'Windows से समय पर पुष्टि नहीं मिली। Guide रोक दिया।',
  stopped: 'Guide रोक दिया।',
  busy: 'अभी कंप्यूटर पर दूसरा काम चल रहा है। Guide शुरू नहीं हुआ।',
  invalid: 'बोलें “सिर्फ देखो Calculator में Seven” या Text में लिखें /guide "विंडो का पूरा शीर्षक" "कंट्रोल का नाम"। दोनों विंडो साथ दिखनी चाहिए।'
};

const {guideOnly} = require('../../dist/chat-context-helpers');
function parseGuide(prompt) {
  const text = typeof prompt === 'string' ? prompt.trim() : '';
  const prefix = /^(?:\/guide|sirf\s+dekho|point\s+karo|सिर्फ़?\s+देखो|पॉइंट\s+करो)(?=\s|$)/iu.exec(text);
  if (!prefix) return guideOnly(text)?{invalid:true}:null;
  let args = text.slice(prefix[0].length).trim();
  if (/^(?:stop|hide|बंद)$/iu.test(args)) return { hide:true };
  // Only a closed display preset, never overlay text or coordinates from the caller.
  const mode = /^\/guide$/i.test(prefix[0]) && /^(pointer|outline|note)\s+(?=")/i.exec(args);
  if (mode) args = args.slice(mode[0].length);
  const pair = /^"([^"]{1,160})"\s+"([^"]{1,160})"$/u.exec(args);
  if (!pair || /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(text) ||
      pair[1] !== pair[1].trim() || pair[2] !== pair[2].trim()) return { invalid:true };
  const target = {title:pair[1], name:pair[2]};
  return mode ? {...target, style:mode[1].toLowerCase()} : target;
}


// Spoken commands are user transcripts, never tool arguments. Keep quoted
// names exact. Only Calculator digits have a closed set of speech aliases.
function parseVoiceGuide(text) {
  if (typeof text!=='string' || text.length>400 ||
      /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(text)) return {invalid:true};
  const cleaned=text.trim().replace(/[।.!?]$/u,'').trim();
  const spec=parseGuide(cleaned);
  if (spec && !spec.invalid) return spec;
  const cue=/(?:(?:sirf|सिर्फ़?|केवल|bas)\s+(?:dekho|देखो|dikhao|दिखाओ)|(?:just|only) show|point (?:to|at)|(?:point|पॉइंट|पॉइन्ट)\s+(?:karo|करो|करें))/iu;
  let rest=cleaned.replace(/^(?:jasmine|जैस्मिन|जैस्मीन)[, ]+/iu,'');
  // Only a named window AND control. Keep exact multiword UIA names.
  // In "point to the Seven button in Calculator" the control comes first.
  // Never feed an unresolved English preposition to the app-first fallback.
  const question=/^(?:please )?(?:tell me )?where is (?:the )?(.{1,150}?) (?:in|on) (.{1,150})$/iu.exec(rest)
    || /^(?:please )?(?:show(?: me)?|point (?:to|at)|where (?:can|do) i find) (?:the )?(.{1,150}? (?:button|control)) (?:in|on) (.{1,150})$/iu.exec(rest);
  const location=/^(.{1,150}?) (?:में|mein|me) (.{1,150}?) (?:कहां|कहाँ|kaha|kahan) (?:है|hai)$/iu.exec(rest)
    || /^(.{1,150}?) (?:में|mein|me) (.{1,150}? (?:बटन|button|control|कंट्रोल)) (?:दिखाओ|dikhao)$/iu.exec(rest);
  if (question && location) return {invalid:true};
  if (!question && /^(?:please )?point (?:to|at) .+ (?:in|on) /iu.test(rest)) return {invalid:true};
  if (question || location) {
    const [title,label]=question?[question[2],question[1]]:[location[1],location[2]];
    if (/(?:[;"“”]|(?:^|\s)(?:or|ya|and|then|aur|या|और|click|क्लिक|type|scroll|press|run|करो|मत|में|mein|in|on)(?=\s|$))/iu.test(title+" "+label))
      return {invalid:true};
    rest="point karo "+title+" mein "+label;
  }
  const start=cue.exec(rest);
  const prefix=start?.index===0;
  if (prefix) rest=rest.slice(start[0].length).replace(/^[, :]+/u,'');
  const ending=cue.exec(rest);
  const suffix=ending && ending.index+ending[0].length===rest.length;
  if (!prefix && !suffix) return {invalid:true};
  if (suffix) rest=rest.slice(0,ending.index).trim().replace(/\s+(?:pe|par|पर|पे)$/iu,'');
  if (/^(?:stop|hide|बंद)$/iu.test(rest)) return {hide:true};
  // A descriptive control type is not part of its accessible name.
  // Exact quoted names (/guide) have already been handled above.
  rest=rest.replace(/\s+(?:button|बटन|control|कंट्रोल)$/iu,'');
  const pair=/^(.{1,160}?)\s+(?:में|mein|me|में से|on|in)\s+(.{1,160})$/iu.exec(rest);
  const calc=/^(?:calculator|कैलकुलेटर|कैलक्युलेटर|कैलकुलेटर ऐप)\s+(?:(?:में|mein|me)\s+)?(.+)$/iu.exec(rest);
  if (calc) {
    const digit=calc[1].replace(/\s+(?:button|बटन)$/iu,'').toLowerCase();
    const digits=['Zero','One','Two','Three','Four','Five','Six','Seven','Eight','Nine'];
    const index=digits.findIndex((name,i)=>[String(i),'०१२३४५६७८९'[i],name.toLowerCase(),
      ['जीरो','वन','टू','थ्री','फोर','फाइव','सिक्स','सेवन','एट','नाइन'][i],
      ['शून्य','एक','दो','तीन','चार','पाँच','छह','सात','आठ','नौ'][i]].includes(digit));
    if (index>=0) return {title:'Calculator',name:digits[index]};
  }
  if (!pair || /(?:\b(?:or|ya|and|then|click|type|scroll|press|send|delete|run|aur|karo|mat)\b|क्लिक|भेजो|और |या |मत )/iu.test(rest) ||
      /["“”]/u.test(rest) || /\s(?:में|mein|me|on|in)\s/iu.test(pair[2])) return {invalid:true};
  // No inference, no search by partial title. Non-matches stop in UIA.
  const names=new Map([
    ['chrome','Chrome'],['google chrome','Chrome'],['क्रोम','Chrome'],
    ['edge','Edge'],['microsoft edge','Edge'],['एज','Edge'],
    ['notepad','Notepad'],['नोटपैड','Notepad'],
    ['calculator','Calculator'],['कैलकुलेटर','Calculator'],
    ['vs code','VS Code'],['vscode','VS Code'],['code','VS Code'],['visual studio code','VS Code'],['वीएस कोड','VS Code'],
    ['word','Word'],['microsoft word','Word'],['वर्ड','Word'],
    ['excel','Excel'],['microsoft excel','Excel'],['एक्सेल','Excel'],
    ['paint','Paint'],['पेंट','Paint'],
    ['settings','Settings'],['सेटिंग्स','Settings'],
  ]);
  const title=names.get(pair[1].toLowerCase())||pair[1];
  return parseGuide('/guide "' + title + '" "' + pair[2] + '"');
}

const guideReply=code=>({ok:true,localOnly:true,guideShown:code==='shown',model:'Jasmine · Guide',text:guideMessages[code] || guideMessages.unsafe});

class DesktopGuide {
  constructor({runtime,spawnProcess}={}) {
    this.runtime=runtime || require('./computer-runtime');
    this.spawn=spawnProcess || require('child_process').spawn;
    this.active=null;
  }

  stop(requestId) {
    if (this.pending && (!requestId || this.pending.key===requestId)) {
      this.pending.release();
      if (!this.active) return true;
    }
    const current=this.active;
    if (!current || (requestId && current.id!==requestId)) return false;
    current.cancel('stopped');
    return true;
  }

  // A fresh speech start reserves a single, expiring turn. Stop also
  // invalidates an unfinished transcription before a helper can exist.
  voice(event,payload,win,allowed) {
    if (!win || win.isDestroyed() || event.sender!==win.webContents ||
        event.senderFrame!==win.webContents.mainFrame) return {ok:false};
    const {op,lane,id,at,text}=payload || {};
    if (!['live','classic'].includes(lane) || !/^[\da-f-]{32,36}$/i.test(typeof id==='string'?id:''))
      return {ok:false};
    const key=lane+':'+id;
    if (op==='cancel') return {ok:this.stop(key)};
    if (op==='begin') {
      if (!Number.isSafeInteger(at) || Date.now()-at>2000 || at>Date.now()+100 ||
          at<=(this.lastVoiceAt||0)) return {ok:false};
      this.lastVoiceAt=at;
      this.stop();
      const ready=()=>!win.isDestroyed() && win.isFocused() && win.isVisible() && !win.isMinimized() && allowed();
      if (!ready()) return {ok:false};
      const owner=win.webContents;
      const drop=()=>this.stop(key);
      const escape=(_event,input)=>{if(input?.key==='Escape') drop();};
      const watch=setInterval(()=>{if (!ready() || Date.now()-at>20000) drop();},75);
      watch.unref?.();
      const events=['hide','blur','minimize','closed'];
      for (const e of events) win.on(e,drop);
      owner.on('before-input-event',escape);
      owner.on('did-start-navigation',drop);
      owner.on('render-process-gone',drop);
      this.pending={key,at,owner,ready,release:()=>{
        clearInterval(watch);
        for (const e of events) win.removeListener(e,drop);
        owner.removeListener('before-input-event',escape);
        owner.removeListener('did-start-navigation',drop);
        owner.removeListener('render-process-gone',drop);
        this.pending=null;
      }};
      return {ok:true};
    }
    const turn=this.pending;
    if (op!=='commit' || !turn || turn.key!==key || turn.owner!==event.sender) return guideReply('stale');
    turn.release();
    if (!turn.ready() || Date.now()-turn.at>20000) return guideReply('stale');
    const spec=parseVoiceGuide(text);
    if (!spec || spec.invalid) return guideReply('invalid');
    if (spec.hide) return guideReply('stopped');
    return this.display(spec,key,win,turn.ready);
  }

  request(event,payload,win,allowed) {
    const parsed=parseGuide(payload?.prompt);
    const spec=parsed?.invalid && !/^\s*\/guide/i.test(payload?.prompt)
      ? parseVoiceGuide(payload?.prompt) : parsed;
    const reply=guideReply;
    if (!spec) return null;
    if (!win || win.isDestroyed() || event.sender!==win.webContents ||
        event.senderFrame!==win.webContents.mainFrame) return {ok:false,error:'Desktop access required.'};
    this.stop();
    if (spec.hide) return reply('stopped');
    if (spec.invalid || payload.guideManual!==true || !payload.requestId || payload.attachments?.length)
      return reply('invalid');
    return this.display(spec,payload.requestId,win,allowed);
  }

  display(spec,requestId,win,allowed) {
    const reply=guideReply;
    const {title,name,style='smart'}=spec;
    if (!['smart','pointer','outline','note'].includes(style)) return reply('invalid');
    if (!win.isFocused() || !win.isVisible() || win.isMinimized() || !allowed()) return reply('busy');

    let child;
    try {
      const python=this.runtime.resolvePython(), runner=this.runtime.resolveRunnerScript();
      if (!python || !runner) return reply('unsafe');
      const script=path.join(path.dirname(runner),'desktop_guide.py');
      child=this.spawn(python,['-I','-B','-X','utf8',script],{
        cwd:path.dirname(script),windowsHide:true,stdio:['pipe','pipe','ignore'],
        env:{...process.env,JASMINE_GUIDE_STYLE:style}
      });
    } catch { return reply('unsafe'); }

    return new Promise(resolve=>{
      let output='',settled=false,cancelled=null,deadline,watch;
      const events=['hide','blur','minimize','closed'];
      const owner=win.webContents;
      const finish=code=>{
        if (settled) return;
        settled=true;
        clearTimeout(deadline);
        clearInterval(watch);
        for (const key of events) win.removeListener(key,hide);
        owner.removeListener('before-input-event',onKey);
        owner.removeListener('destroyed',hide);
        owner.removeListener('render-process-gone',hide);
        owner.removeListener('did-start-navigation',hide);
        if (this.active===session) this.active=null;
        resolve(reply(cancelled || code));
      };
      const cancel=code=>{
        if (cancelled || settled) return;
        cancelled=code;
        // EOF cancels even if the main process exits. The display thread
        // polls the pipe independently of any slow UIA provider.
        child.stdin.destroy();
        clearTimeout(deadline);
        deadline=setTimeout(()=>{
          try { child.kill(); } catch {}
          finish(code);
        },750);
      };
      const hide=()=>cancel('stopped');
      const session=this.active={id:requestId,cancel};
      for (const key of events) win.on(key,hide);
      // Cover the interval before the native hook is armed, without consuming keys.
      const onKey=(_event,input)=>{ if (input?.type==='keyDown') hide(); };
      owner.on('before-input-event',onKey);
      owner.on('destroyed',hide);
      owner.on('render-process-gone',hide);
      owner.on('did-start-navigation',hide);
      deadline=setTimeout(()=>cancel('timeout'),14000);
      watch=setInterval(()=>{
        if (this.active!==session || win.isDestroyed() || !win.isVisible() || !win.isFocused() || !allowed()) hide();
      },75);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',chunk=>{
        if (!cancelled && this.active===session && output.length<64) output+=chunk;
      });
      child.stdout.on('error',()=>cancel('unsafe'));
      child.stdin.on('error',()=>cancel('unsafe'));
      child.once('error',()=>finish('unsafe'));
      child.once('close',code=>{
        const status=output.trim();
        finish(code===0 && this.active===session &&
          Object.prototype.hasOwnProperty.call(guideMessages,status) ? status : 'unsafe');
      });
      try { child.stdin.write(JSON.stringify({title,name,owner:process.pid})+'\n'); }
      catch { cancel('unsafe'); }
    });
  }
}

module.exports = { ComputerOverlay, LINGER_MS, DesktopGuide, parseGuide, parseVoiceGuide };
