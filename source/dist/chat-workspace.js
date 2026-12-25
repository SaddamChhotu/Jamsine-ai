'use strict';
(function (root) {
  const VIEW_MODE_KEY = 'jasmine_chat_view_mode';
  const WEB_SEARCH_KEY = 'jasmine_chat_web_search';
  const THINKING_LEVELS = [
    { id: 'low', label: 'Low', title: 'तेज़ जवाब · API LOW' },
    { id: 'medium', label: 'Balanced', title: 'Balanced · API MEDIUM' },
    { id: 'high', label: 'High', title: 'गहन विचार · API HIGH' },
  ];
  const DEFAULT_MODELS = [
    { id: 'gemini-helium', label: 'Gemini Helium', badge: 'New' },
    { id: 'gemini-4-neon', label: 'Gemini Neon', badge: 'Fast' },
    { id: 'gemini-4-argon', label: 'Gemini Argon', badge: '' },
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', badge: 'Default' },
    { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', badge: 'Pro' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', badge: 'Fast' },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', badge: 'Lite' },
  ];
  const STARTER_PROMPTS = [
    { icon: '✦', title: 'Kisi topic ko saral Hinglish mein samjhao', prompt: 'Mujhe ek complex topic saral Hinglish bullet points mein samjhao — pehle pucho kaun sa topic hai.' },
    { icon: '⌨', title: 'Code likho ya bug debug karo', prompt: 'Mujhe ek coding/debugging task mein madad chahiye. Batao kya details du?' },
    { icon: '📝', title: 'Plan, notes ya message draft karo', prompt: 'Mujhe aaj ke kaam ka ek crisp step-by-step plan banane mein madad karo.' },
    { icon: '📚', title: 'Study notes ya exam revision', prompt: 'Exam revision ke liye important points aur short quiz shuru karo.' },
  ];

  const api = (...args) => root.electronAPI?.invoke?.(...args);
  const onEvent = (ch, fn) => root.electronAPI?.on?.(ch, fn);

  function loadWebSearchPref(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    try {
      return storage?.getItem?.(WEB_SEARCH_KEY) === '1';
    } catch {
      return false;
    }
  }

  let state = {
    streaming: false,
    requestId: '',
    streamingChatId: '',
    models: DEFAULT_MODELS,
    selectedModel: 'gemini-4-hydrogen',
    thinking: 'low',
    webSearch: loadWebSearchPref(),
    modelsLoaded: false, saving: false, loading: false, source: 'bundled',
    checkedAt: 0, stale: false, retry: null,
    copiedMsgId: '',
    speakingMsgId: '',
    editingMsgId: '',
    editDraft: '',
    errorNote: '',
  };
  let handlers = null;
  let chunkUnsub = null;
  let modelUnsub = null;
  let thinkingUnsub = null;
  let voiceConfigUnsub = null;
  let configRevision = 0;
  let copiedTimer = null;
  let errorTimer = null;
  const listeners = new Set();

  function emit() {
    for (const fn of listeners) {
      try { fn(); } catch { /* ignore */ }
    }
  }

  function patchState(next) {
    state = { ...state, ...next };
    emit();
  }

  function showError(msg) {
    if (errorTimer) clearTimeout(errorTimer);
    patchState({ errorNote: String(msg || '') });
    if (msg) {
      errorTimer = setTimeout(() => patchState({ errorNote: '' }), 5500);
    }
  }

  function getInitialChatViewExpanded(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    try {
      const saved = storage?.getItem?.(VIEW_MODE_KEY);
      if (saved === 'hub') return false;
      if (saved === 'chat') return true;
    } catch { /* ignore */ }
    return true;
  }

  function persistChatViewExpanded(expanded, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    try {
      storage?.setItem?.(VIEW_MODE_KEY, expanded ? 'chat' : 'hub');
    } catch { /* ignore */ }
  }

  let catalogSequence = 0, confirmedChoice = false;
  function outdated(data) {
    return state.revision !== undefined &&
      (!Number.isSafeInteger(data?.revision) || data.revision < state.revision);
  }

  // A full snapshot travels with each main-process notification. A late
  // notification must never restore one half of an obsolete model/level pair.
  function choiceFields(data) {
    const next = {};
    const model = data.selected || data.model || data.models?.gemini;
    if (model) next.selectedModel = model;
    if (THINKING_LEVELS.some(l=>l.id===data.thinking)) next.thinking = data.thinking;
    if (Number.isSafeInteger(data.revision)) next.revision = data.revision;
    if (Number.isSafeInteger(data.accountRevision)) {
      if (state.accountRevision !== undefined && data.accountRevision !== state.accountRevision) {
        Object.assign(next,{models:DEFAULT_MODELS,source:'bundled',stale:true,checkedAt:0,retry:null});
      }
      next.accountRevision = data.accountRevision;
    }
    return next;
  }
  function receiveChoice(data) {
    if (!data || data.ok===false || outdated(data)) return;
    if (data.revision !== undefined && data.revision === state.revision) return;
    if (data.revision === undefined && (state.saving || confirmedChoice)) return;
    configRevision++;
    const next = choiceFields(data);
    if (state.retry && Number.isSafeInteger(data.revision)) {
      next.retry = null;
      next.errorNote = '';
    }
    patchState(next);
  }
  async function refreshModels(discover=false, force=false) {
    const revision = configRevision;
    const seq = ++catalogSequence;
    if (discover) patchState({loading:true});
    try {
      const res = await api('chat:get-models',{discover,force});
      if (seq !== catalogSequence) return;
      if (res?.ok && outdated(res)) return;
      if (res?.ok && Array.isArray(res.models)) {
        const latest = Number.isSafeInteger(res.revision) ||
          (!state.saving && revision === configRevision);
        const next = {
          ...(latest ? choiceFields(res) : {}),
          models:res.models, modelsLoaded:true, source:res.source || 'bundled',
          stale:!!res.stale, checkedAt:res.checkedAt || 0,
        };
        patchState(next);
        return res;
      }
    } catch { /* keep the last good list */ }
    finally { if (seq === catalogSequence) patchState({loading:false}); }
    if (discover) patchState({stale:true});
    return null;
  }

  // Commit one preference at a time. Neither a failure nor a retry sends a draft.
  async function commitChoice(kind, value) {
    if (state.saving || state.streaming) return false;
    const model = kind === 'model';
    const prop = model ? 'selectedModel' : 'thinking';
    if (!value) return false;
    if (value === state[prop]) {
      if (state.retry?.kind===kind && state.retry.value===value) {
        patchState({retry:null,errorNote:''});
        return true;
      }
      return false;
    }
    const expectedRevision = state.revision;
    configRevision++;
    patchState({saving:true,retry:null,errorNote:''});
    let timer;
    try {
      const res = await Promise.race([
        api('chat:set-'+kind,{[kind]:value,expectedRevision}),
        new Promise(resolve=>{timer=setTimeout(()=>resolve(null),10000);}),
      ]);
      if (res?.staleSelection || (res?.ok && outdated(res))) {
        patchState({saving:false,retry:null});
        await refreshModels();
        showError('चयन बदल गया है। कृपया फिर चुनें।');
        return false;
      }
      if (!res?.ok || (res[model?'selected':'thinking'] || value)!==value) throw Error('save');
      configRevision++;
      confirmedChoice = true;
      patchState({[prop]:value,...(Number.isSafeInteger(res.revision)?choiceFields(res):{}),saving:false});
      try { root.dispatchEvent?.(new Event('jasmine-settings-updated')); } catch {}
      return true;
    } catch {
      if (state.revision !== expectedRevision) {
        patchState({saving:false,retry:null});
        if (state[prop]===value) return true;
        showError('सेटिंग बदल गई। कृपया दोबारा जाँचें।');
        return false;
      }
      patchState({saving:false,retry:{kind,value}});
      showError('सेटिंग की पुष्टि नहीं हुई। दोबारा सेव करें।');
      return false;
    } finally {clearTimeout(timer);}
  }
  const selectModel = id => commitChoice('model',id);
  function selectThinking(level) {
    const clean = String(level || '').trim().toLowerCase();
    return ['low','medium','high'].includes(clean) ? commitChoice('thinking',clean) : Promise.resolve(false);
  }
  function sendBlocked() {return state.saving || !!state.retry || state.streaming;}

  function toggleWebSearch(nextVal, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    const enabled = typeof nextVal === 'boolean' ? nextVal : !state.webSearch;
    patchState({ webSearch: enabled });
    try {
      storage?.setItem?.(WEB_SEARCH_KEY, enabled ? '1' : '0');
    } catch { /* ignore */ }
    return enabled;
  }

  function openExternalUrl(uri) {
    const clean = String(uri || '').trim();
    if (!/^https?:\/\//i.test(clean)) return false;
    try {
      if (root.electronAPI?.invoke) {
        void root.electronAPI.invoke('open-external-link', clean).catch(() => {});
        return true;
      }
      root.open?.(clean, '_blank', 'noopener,noreferrer');
      return true;
    } catch {
      return false;
    }
  }

  function subscribeChoice(cb) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }
  // Settings and the chat toolbar subscribe to one selection and one list.
  // A legacy Voice-only account must keep its separate provider lookup.
  function useGeminiSettings(R, enabled, keyHint) {
    const st = R.useSyncExternalStore(subscribeChoice,()=>state,()=>state);
    R.useEffect(()=>{
      if (enabled) void refreshModels(true);
    },[enabled,keyHint]);
    if (!enabled) return null;
    return {
      models:st.models, selected:st.selectedModel, thinking:st.thinking,
      busy:st.saving || st.streaming || st.loading,
      retry:st.retry && (()=>commitChoice(st.retry.kind,st.retry.value)),
      cancel:()=>{patchState({retry:null,errorNote:''});void refreshModels();},
      status:st.saving ? 'Saving…' : st.loading ? 'Refreshing Gemini models…' :
        st.retry ? 'Save failed. Your draft is safe.' :
        st.stale ? 'Offline list · availability unconfirmed' : 'Active: '+st.selectedModel,
      set:patch=>patch.models ? selectModel(patch.models.gemini) : selectThinking(patch.thinking)
    };
  }

  function registerHandlers(nextHandlers) {
    handlers = nextHandlers;
    if (!modelUnsub && !thinkingUnsub && !voiceConfigUnsub && typeof onEvent === 'function') {
      modelUnsub = onEvent('chat:model-changed',receiveChoice);
      thinkingUnsub = onEvent('chat:thinking-changed',receiveChoice);
      voiceConfigUnsub = onEvent('voice-beta:config',receiveChoice);
    }
    if (!state.modelsLoaded) {
      void refreshModels();
    }
  }

  function makeId(prefix) {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  // Unflatten only self-contained lines. Keep the original separators and put a
  // blank line after a recovered list so Markdown doesn't swallow its conclusion.
  function formatReply(text) {
    if (typeof text !== 'string') return '';
    if (text.length > 64000 || !text.includes('1. **') || !text.includes('2. **')) return text;
    const lines = text.split(/(\r\n?|\n)/);
    let fence = '';
    for (let i = 0; i < lines.length; i += 2) {
      const line = lines[i];
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
        continue;
      }
      if (marker) { fence = marker[1]; continue; }
      // An unmatched delimiter can start a multiline code span. Avoid guessing.
      if (line.includes('`')) {
        let delimiter = '';
        for (const run of line.matchAll(/`+/g)) {
          if (!delimiter) delimiter = run[0];
          else if (run[0] === delimiter) delimiter = '';
        }
        if (delimiter) return text;
      }
      if (!line.includes('1. **') || !line.includes('2. **') ||
          /^(?:\s|#{1,6}\s|[-+*]\s)|``|[|<>]/.test(line)) continue;
      const expanded = expandReplyLine(line);
      if (expanded === line) continue;
      const nl = lines[i+1] || lines[i-1] || '\n';
      lines[i] = expanded.replace(/\n/g, nl);
      if (i >= 2 && lines[i-2].trim() && !/[\r\n]$/.test(lines[i-2])) lines[i] = lines[i-1] + lines[i];
      if (lines[i+2]?.trim()) lines[i] += nl;
    }
    return lines.join('');
  }

  function expandReplyLine(text) {
    const protectedText = text.replace(/`[^`]*`/g, s => 'x'.repeat(s.length));
    if (protectedText.includes('`')) return text;
    const sections = [...protectedText.matchAll(/(?:^| )(\d{1,2})\. (\*\*[^*]{1,110}\*\* *:? *)(?= - )/g)];
    if (sections.length < 2 || sections.some((s,i) => Number(s[1]) !== i+1)) return text;
    const start = sections[0].index;
    const firstBullets = new Set(sections.map(s => s.index + s[0].length));
    let out = text.slice(0,start);
    if (out) out += '\n';
    let from = start;
    for (const mark of protectedText.slice(start).matchAll(/(?:^| )\d{1,2}\. (?=\*\*[^*]{1,110}\*\* *:? +- )| - /g)) {
      const at = start + mark.index;
      if (mark[0] === ' - ' && !firstBullets.has(at) &&
          !/^\*\*[^*]{1,60}\*\*/.test(protectedText.slice(at+3))) continue;
      out += text.slice(from,at);
      if (mark[0] === ' - ') out += '\n   - ';
      else out += (out ? '\n' : '') + mark[0].trimStart();
      from = at + mark[0].length;
    }
    return out + text.slice(from);
  }

  function getMessageText(m) {
    if (!m || typeof m !== 'object' || m.isHidden || ['system','tool'].includes(m.role || m.sender)) return '';
    const user = m.role === 'user' || m.sender === 'user';
    if (!user && Array.isArray(m.steps) && m.steps.length) {
      const parts = m.steps
        .filter(s => s && !s.isHidden && s.type === 'response' && typeof s.content === 'string' && s.content.trim())
        .map(s => formatReply(s.content).trim());
      if (parts.length) return parts.join('\n\n');
      if (m.steps.some(s => s?.isHidden && s.type === 'response')) return '';
    }
    const direct = typeof m.text === 'string' && m.text.trim() ? m.text :
      typeof m.content === 'string' ? m.content : '';
    return user ? direct : formatReply(direct);
  }

  function displaySteps(m) {
    const shown = m.steps.filter(s => s && !s.isHidden && (s.type !== 'response' || typeof s.content === 'string'));
    if (m.isStreaming || shown.some(s => s.type === 'response' && typeof s.content === 'string' && s.content.trim())) return shown;
    const fallback = getMessageText(m);
    return fallback ? [...shown, {type:'response',id:'fallback-reply',content:fallback}] : shown;
  }

  // Allocate a usable conversation before laying out the centre. Only the effective
  // widths change on resize. The owner's two drag preferences remain intact.
  function panelWidths(width, left, right, leftHidden, rightHidden) {
    const drawer = width < 1280;
    const reserve = drawer ? Math.max(320, Math.min(550, Math.floor(width * .45))) : 482;
    const space = width - (drawer ? 48 : 64) - reserve;
    const min = width < 920 ? 360 : 426;
    const end = Math.max(min, Math.min(right, space - (drawer ? 0 : leftHidden ? 40 : 280)));
    const start = Math.max(280, Math.min(left, space - (rightHidden ? 40 : end)));
    return {currentLeftWidth:start, currentRightWidth:end};
  }

  // Follow reflow only. The original message/stream handlers own content changes.
  function observeReadingPosition(area, follow, showJump) {
    if (!area || !root.ResizeObserver) return;
    let width = area.clientWidth, height = area.clientHeight, block, y, frame;
    let end = true;
    function record() {
      if (area.clientWidth !== width || area.clientHeight !== height || !height) return;
      const box = area.getBoundingClientRect();
      end = area.scrollHeight - area.scrollTop - height <= 10;
      if (end) { block = null; return; }
      const hit = document.elementFromPoint(box.left + width/2, box.top + Math.min(42,height/2));
      block = hit?.closest('.jreply-p,li,h1,h2,h3,pre,[data-jasmine-msg-id]');
      if (block && area.contains(block)) y = block.getBoundingClientRect().top - box.top;
      else block = null;
    }
    function later() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(record);
    }
    const observer = new root.ResizeObserver(() => {
      const w = area.clientWidth, h = area.clientHeight;
      if (!w || !h || (w === width && h === height)) return;
      width = w;
      height = h;
      if (end) {
        area.scrollTop = area.scrollHeight;
        follow.current = true;
        showJump(false);
      } else if (block && area.contains(block)) {
        area.scrollTop += block.getBoundingClientRect().top - area.getBoundingClientRect().top - y;
      }
    });
    observer.observe(area);
    area.addEventListener('scroll', later, {passive:true});
    later();
    return () => {
      observer.disconnect();
      area.removeEventListener('scroll', later);
      cancelAnimationFrame(frame);
    };
  }

  let timeFormat;
  function formatShortTime(ts) {
    if (!ts) return '';
    const d = new Date(typeof ts === 'number' ? ts : Date.parse(ts));
    if (Number.isNaN(d.getTime())) return '';
    try {
      timeFormat ??= new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' });
      return timeFormat.format(d);
    } catch {
      return '';
    }
  }

  function formatModelTag(modelId, thinking) {
    const clean = String(modelId || '').trim();
    if (!clean) return '';
    const found = state.models.find((m) => m.id === clean);
    const shortName = found
      ? found.label.replace(/^Gemini\s+/i, '')
      : clean.replace(/^gemini-/i, '');
    const tLabel = thinking === 'high' ? 'High' : thinking === 'medium' ? 'Balanced' : thinking === 'low' ? 'Low' : '';
    return tLabel ? `${shortName} · ${tLabel}` : shortName;
  }

  async function copyPlainText(text) {
    const clean = String(text || '');
    if (!clean) return false;
    try {
      if (root.navigator?.clipboard?.writeText) {
        await root.navigator.clipboard.writeText(clean);
      } else if (typeof document !== 'undefined') {
        const ta = document.createElement('textarea');
        ta.value = clean;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      return true;
    } catch {
      return false;
    }
  }

  async function sendSilentText({
    prompt = '',
    attachments = [],
    overrideHistory = null,
    replaceTurn = [],
    clearInput = true,
  } = {}) {
    if (!handlers) return false;
    const snap = handlers.getSnapshot();
    if (!snap || snap.locked || !snap.chatId) return false;
    if (sendBlocked()) return false;

    const cleanPrompt = String(prompt || '').trim();
    const cleanFiles = Array.isArray(attachments) ? attachments.map((a) => ({ ...a })) : [];
    if (!cleanPrompt && cleanFiles.length === 0) return false;

    const chatId = snap.chatId;
    const baseMessages = Array.isArray(overrideHistory) ? overrideHistory : (snap.messages || []);
    const wasGenericTitle = /^(new chat|untitled session|untitled chat)$/i.test(String(snap.chatTitle || '').trim());
    const hadUserBefore = baseMessages.some((m) => m && !m.isHidden && (m.role === 'user' || m.sender === 'user'));

    // A successful revision supersedes only the selected desktop exchange.
    // Never infer deletions from a shorter snapshot or from the current chat index.
    const replaceable = replaceTurn.filter(m => m && /^[ua]-\d+-[a-z0-9]+$/.test(m.id) &&
      !m.isHidden && !Array.isArray(m.steps) && m.source !== 'mobile-bridge');
    const replaceIds = new Set(replaceable.map(m => m.id));
    const retiredIds = [...new Set(replaceable.flatMap(m =>
      [m.id, ...(Array.isArray(m.replacesDesktopIds) ? m.replacesDesktopIds : [])]))];
    const userMsgId = makeId('u');
    const aiMsgId = makeId('a');
    const now = Date.now();
    const externalGuide = globalThis.JasmineChatContext?.guideOnly?.(cleanPrompt) || /^(?:\/guide|sirf\s+dekho|point\s+karo|सिर्फ़?\s+देखो|पॉइंट\s+करो)(?=\s|$)/iu.test(cleanPrompt);
    const localTool = externalGuide || /^\/(?:(?:find-)?tool|cost|plan|verify)(?:\s|$)/i.test(cleanPrompt);
    const userMsg = {
      ...(localTool ? { localTool: true } : {}),
      id: userMsgId,
      role: 'user',
      text: cleanPrompt,
      content: cleanPrompt,
      timestamp: now,
      ...(cleanFiles.length ? { attachments: cleanFiles } : {}),
    };
    const aiPlaceholder = {
      ...(localTool ? { localTool: true } : {}),
      id: aiMsgId,
      role: 'assistant',
      text: '',
      content: '',
      isStreaming: true,
      timestamp: now + 1,
      model: state.selectedModel,
      thinking: state.thinking,
      webSearch: localTool ? false : state.webSearch,
    };

    const requestId = makeId('req');
    const expectedRevision = state.revision;
    patchState({ streaming:true, awaitingReply:true, requestId, streamingChatId:chatId, errorNote:'' });

    // Keep the composer and persistent history untouched until the first
    // output. Rejected requests therefore need no destructive undo operation.
    let accepted = false;
    function acceptTurn() {
      if (accepted || state.requestId !== requestId) return;
      accepted = true;
      const latest = handlers.getSnapshot();
      if (clearInput && latest?.chatId===chatId && !latest.locked && snap.draftStamp!==null &&
          latest.draftStamp===snap.draftStamp) {
        handlers.clearComposer?.();
        try { root.dispatchEvent?.(new Event('jasmine-composer-clear')); } catch {}
      }
      patchState({awaitingReply:false});
      handlers.updateChatMessages(chatId,(cur)=>[...cur,userMsg,aiPlaceholder]);
    }

    if (chunkUnsub) {
      try { chunkUnsub(); } catch { /* ignore */ }
      chunkUnsub = null;
    }
    if (typeof onEvent === 'function') {
      chunkUnsub = onEvent('chat:text-chunk', (ev) => {
        if (!ev || ev.requestId !== requestId || ev.chatId !== chatId) return;
        const text = typeof ev.fullText === 'string' ? ev.fullText : '';
        if (!text.trim() || state.requestId !== requestId) return;
        acceptTurn();
        const sources = Array.isArray(ev.sources) && ev.sources.length ? ev.sources : undefined;
        handlers.updateChatMessages(chatId, (cur) => cur.map((m) => (
          m && m.id === aiMsgId
            ? {
              ...m,
              text,
              content: text,
              isStreaming: true,
              model: ev.model || m.model,
              thinking: ev.thinking || m.thinking,
              ...(sources ? { sources } : {}),
            }
            : m
        )));
      });
    }

    try {
      const res = await api('chat:send-text', {
        requestId,
        chatId,
        expectedRevision,
        prompt: cleanPrompt,
        ...(externalGuide ? {guideManual:clearInput && !overrideHistory && !replaceTurn.length} : {}),
        history: externalGuide ? [] : baseMessages.filter(m => !m?.localTool),
        attachments: cleanFiles,
        model: state.selectedModel,
        thinking: state.thinking,
        webSearch: state.webSearch,
        characterName: snap.characterName || 'Jasmine',
        characterPrompt: snap.characterPrompt || '',
      });

      if (res?.ok || res?.incomplete) {
        if (res.aborted && !res.text && !accepted) return false;
        acceptTurn();
        const notices = Array.isArray(res.notices) ? [...res.notices] : [];
        if (res.searchFallback) notices.unshift('वेब खोज नहीं हो सकी। यह जवाब बिना खोज के दिया गया है।');
        if (res.incomplete) notices.unshift(res.error || 'जवाब अधूरा है। दोबारा कोशिश करें।');
        if (notices.length) showError(notices[0]);
        const finalText = String(res.text || '').trim();
        const finalSources = Array.isArray(res.sources) && res.sources.length ? res.sources : undefined;
        handlers.updateChatMessages(chatId, (cur) => {
          if (!finalText && res.aborted) {
            return cur.filter((m) => m && m.id !== aiMsgId);
          }
          const commit = res.ok && !res.aborted && finalText && replaceIds.size &&
            cur.some(m => m?.id === aiMsgId);
          const visible = commit ? cur.filter(m => !replaceIds.has(m?.id)) : cur;
          return visible.map((m) => (
            m && m.id === aiMsgId
              ? {
                ...m,
                text: finalText || (res.aborted ? '(Stopped)' : ''),
                content: finalText || (res.aborted ? '(Stopped)' : ''),
                isStreaming: false,
                ...(commit ? { replacesDesktopIds: retiredIds } : {}),
                ...(res.incomplete ? { incomplete: true } : {}),
                ...(res.searchFallback ? { searchFallback: true, webSearch: false } : {}),
                ...(notices.length ? { notices } : {}),
                ...(res.usage ? {usage:res.usage} : {}),
                ...(res.searchUsed===true ? {searchUsed:true} : {}),
                model: res.model || m.model,
                thinking: res.thinking || m.thinking,
                ...(finalSources ? { sources: finalSources } : {}),
                timestamp: Date.now(),
              }
              : m
          ));
        });

        if (!res.localOnly && !localTool && wasGenericTitle && !hadUserBefore && !overrideHistory && !res.aborted && !res.incomplete && cleanPrompt && finalText) {
          api('chat:auto-title', {
            chatId,
            prompt: cleanPrompt,
            reply: finalText,
            model: res.model || state.selectedModel,
          }).then((tRes) => {
            const latest = handlers?.getSnapshot?.();
            if (tRes?.ok && tRes.title && !latest?.locked && latest?.chatId === chatId &&
                latest.chatTitle === snap.chatTitle) {
              handlers?.applyAutoTitle?.(chatId, tRes.title);
            }
          }).catch(() => {});
        }
        return !res.incomplete;
      }

      if (res?.staleSelection) await refreshModels();
      const errMsg = String(res?.error || 'Could not get a response from Gemini.');
      showError(errMsg);
      if (!accepted) return false;
      handlers.updateChatMessages(chatId, (cur) => cur.map((m) => (
        m && m.id === aiMsgId
          ? { ...m, text: `⚠️ ${errMsg}`, content: `⚠️ ${errMsg}`, isStreaming: false, isError: true }
          : m
      )));
      return false;
    } catch (err) {
      const errMsg = String(err?.message || err || 'Chat request failed.');
      showError(errMsg);
      if (!accepted) return false;
      handlers.updateChatMessages(chatId, (cur) => cur.map((m) => (
        m && m.id === aiMsgId
          ? { ...m, text: `⚠️ ${errMsg}`, content: `⚠️ ${errMsg}`, isStreaming: false, isError: true }
          : m
      )));
      return false;
    } finally {
      if (chunkUnsub) {
        try { chunkUnsub(); } catch { /* ignore */ }
        chunkUnsub = null;
      }
      if (state.requestId === requestId) {
        patchState({ streaming: false, awaitingReply:false, requestId: '', streamingChatId: '' });
      }
    }
  }

  async function stopGenerating() {
    if (!state.streaming || !state.requestId) return false;
    try {
      await api('chat:abort-text', { requestId: state.requestId });
      return true;
    } catch {
      return false;
    }
  }

  async function regenerateMessage(assistantMsgId) {
    if (!handlers || state.streaming || !assistantMsgId) return false;
    const snap = handlers.getSnapshot();
    if (!snap || snap.locked) return false;
    const msgs = Array.isArray(snap.messages) ? snap.messages : [];
    const aiIdx = msgs.findIndex((m) => m && m.id === assistantMsgId);
    if (aiIdx <= 0) return false;

    let userIdx = -1;
    for (let i = aiIdx - 1; i >= 0; i -= 1) {
      if (msgs[i] && !msgs[i].isHidden && (msgs[i].role === 'user' || msgs[i].sender === 'user')) {
        userIdx = i;
        break;
      }
    }
    if (userIdx === -1) return false;

    const userMsg = msgs[userIdx];
    const prompt = getMessageText(userMsg);
    const priorHistory = msgs.slice(0, userIdx);
    return await sendSilentText({
      prompt,
      attachments: Array.isArray(userMsg.attachments) ? userMsg.attachments : [],
      replaceTurn: [userMsg, msgs[aiIdx]],
      overrideHistory: priorHistory,
      clearInput: false,
    });
  }

  function beginEditMessage(userMsgId, currentText) {
    if (state.streaming) return;
    patchState({ editingMsgId: userMsgId, editDraft: String(currentText || '') });
  }

  function updateEditDraft(text) {
    patchState({ editDraft: String(text || '') });
  }

  function cancelEditMessage() {
    patchState({ editingMsgId: '', editDraft: '' });
  }

  async function submitEditMessage(userMsgId) {
    if (!handlers || state.streaming || !userMsgId) return false;
    const newText = String(state.editDraft || '').trim();
    if (!newText) return false;
    const snap = handlers.getSnapshot();
    if (!snap || snap.locked) return false;
    const msgs = Array.isArray(snap.messages) ? snap.messages : [];
    const idx = msgs.findIndex((m) => m && m.id === userMsgId);
    if (idx === -1) return false;

    const oldAttachments = Array.isArray(msgs[idx].attachments) ? msgs[idx].attachments : [];
    const priorHistory = msgs.slice(0, idx);
    const originalDraft = state.editDraft;
    const sent = await sendSilentText({
      prompt: newText,
      attachments: oldAttachments,
      replaceTurn: [msgs[idx], msgs[idx + 1]?.role === 'assistant' ? msgs[idx + 1] : null],
      overrideHistory: priorHistory,
      clearInput: false,
    });
    if (sent && state.editingMsgId===userMsgId && state.editDraft===originalDraft) cancelEditMessage();
    return sent;
  }

  async function copyMessage(msgId, text) {
    const ok = await copyPlainText(text);
    if (!ok) return false;
    if (copiedTimer) clearTimeout(copiedTimer);
    patchState({ copiedMsgId: msgId });
    copiedTimer = setTimeout(() => {
      if (state.copiedMsgId === msgId) patchState({ copiedMsgId: '' });
    }, 1800);
    return true;
  }

  function stopReadAloud() {
    if (!state.speakingMsgId) return false;
    try { root.speechSynthesis?.cancel?.(); } catch { /* ignore */ }
    patchState({ speakingMsgId: '' });
    return true;
  }

  // The normal composer has its own per-chat recovery. Inline edit and
  // speech must never survive a lock or attach to a different conversation.
  function resetMessageActions() {
    stopReadAloud();
    if (state.editingMsgId || state.editDraft) cancelEditMessage();
  }
  root.addEventListener?.('jasmine-reader-lock', resetMessageActions);
  root.addEventListener?.('jasmine-visual-reset', resetMessageActions);

  function toggleReadAloud(msgId, text) {
    const synth = root.speechSynthesis;
    if (!synth || typeof root.SpeechSynthesisUtterance !== 'function') return false;
    if (state.speakingMsgId === msgId) {
      return stopReadAloud();
    }
    const clean = String(text || '')
      .replace(/```[\s\S]*?```/g, ' code block ')
      .replace(/[#*_`>~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return false;
    try {
      synth.cancel();
      const utt = new root.SpeechSynthesisUtterance(clean.slice(0, 3000));
      utt.lang = /[\u0900-\u097F]/.test(clean) ? 'hi-IN' : 'en-IN';
      utt.rate = 1.03;
      utt.onend = () => { if (state.speakingMsgId === msgId) patchState({ speakingMsgId: '' }); };
      utt.onerror = () => { if (state.speakingMsgId === msgId) patchState({ speakingMsgId: '' }); };
      patchState({ speakingMsgId: msgId });
      synth.speak(utt);
      return true;
    } catch {
      patchState({ speakingMsgId: '' });
      return false;
    }
  }

  function extractReactText(node) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(extractReactText).join('');
    if (typeof node === 'object' && node.props && 'children' in node.props) {
      return extractReactText(node.props.children);
    }
    return '';
  }

  function extractCodeNodeInfo(children) {
    const child = Array.isArray(children) ? children[0] : children;
    const cls = String(child?.props?.className || '');
    const langMatch = cls.match(/language-([a-zA-Z0-9+#._-]+)/i);
    const lang = langMatch ? langMatch[1].toLowerCase() : 'code';
    const text = extractReactText(child?.props?.children ?? children);
    return { lang, text: text.replace(/\n$/, '') };
  }

  function formatChatMarkdown(messages, chatTitle = 'Jasmine Chat') {
    const title = String(chatTitle || 'Jasmine Chat').trim() || 'Jasmine Chat';
    const rows = Array.isArray(messages) ? messages : [];
    const lines = [`# ${title}`, ''];
    for (const m of rows) {
      if (!m || typeof m !== 'object' || m.isHidden || m.isStreaming) continue;
      const text = getMessageText(m).trim();
      if (!text) continue;
      if (/^\s*\[(SYSTEM_INIT_FETCH|JASMINE_AWARENESS|VISUAL HUB|SYSTEM)\b/i.test(text)) continue;
      const isUser = m.role === 'user' || m.sender === 'user';
      const ts = formatShortTime(m.timestamp);
      lines.push(`### ${isUser ? 'You' : 'Jasmine'}${ts ? ` (${ts})` : ''}`);
      if (Array.isArray(m.notices)) for (const note of m.notices) lines.push('> ' + note);
      lines.push('', text, '');
      if (!isUser && Array.isArray(m.sources) && m.sources.length > 0) {
        const srcLinks = m.sources
          .filter((s) => s?.uri && /^https?:\/\//i.test(s.uri))
          .map((s) => `- [${s.title || s.uri}](${s.uri})`);
        if (srcLinks.length > 0) {
          lines.push('**Sources:**', ...srcLinks, '');
        }
      }
    }
    return lines.join('\n').trim() + '\n';
  }

  function exportChatAsMarkdown(messages, chatTitle = 'Jasmine Chat') {
    if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return false;
    const md = formatChatMarkdown(messages, chatTitle);
    if (!md || md.split('\n').length <= 3) return false;
    const safeName = String(chatTitle || 'jasmine-chat')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'jasmine-chat';
    try {
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeName}.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* ignore */ } }, 1500);
      return true;
    } catch {
      return false;
    }
  }

  function formatFileSize(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function classifyAttachment(file) {
    const name = String(file?.name || '');
    const type = String(file?.mimeType || file?.type || '').toLowerCase();
    const isImage = /^image\//i.test(type) || /\.(avif|bmp|gif|jpe?g|png|webp)$/i.test(name);
    if (isImage) return { kind: 'img', badge: 'IMG', isImage: true };
    if (type === 'application/pdf' || /\.pdf$/i.test(name)) return { kind: 'pdf', badge: 'PDF', isImage: false };
    if (/wordprocessingml/i.test(type) || /\.docx$/i.test(name)) return { kind: 'doc', badge: 'DOCX', isImage: false };
    if (/spreadsheetml/i.test(type) || /\.xlsx$/i.test(name)) return { kind: 'xls', badge: 'XLSX', isImage: false };
    if (/presentationml/i.test(type) || /\.pptx$/i.test(name)) return { kind: 'ppt', badge: 'PPTX', isImage: false };
    if (/^audio\//i.test(type) || /\.(mp3|mpeg|wav|m4a|ogg|aac|flac)$/i.test(name)) return { kind: 'aud', badge: 'AUDIO', isImage: false };
    if (/\.(js|mjs|cjs|ts|tsx|jsx|py|java|c|cpp|h|hpp|cs|go|rs|dart|sql|html?|css|scss|json|xml|ya?ml|toml|sh|ps1|bat|cmd)$/i.test(name)) {
      return { kind: 'code', badge: 'CODE', isImage: false };
    }
    if (/^text\//i.test(type) || /\.(txt|md|markdown|csv|tsv|log|ini)$/i.test(name)) return { kind: 'txt', badge: 'TXT', isImage: false };
    const ext = name.includes('.') ? name.split('.').pop().slice(0, 5).toUpperCase() : 'FILE';
    return { kind: 'file', badge: ext || 'FILE', isImage: false };
  }

  function attachmentDataUrl(file) {
    const raw = String(file?.data || '');
    if (!raw) return '';
    if (raw.startsWith('data:')) return raw;
    return `data:${file?.mimeType || 'image/png'};base64,${raw}`;
  }

  function attachmentHint(files) {
    const hints = new Set();
    for (const f of files) {
      const type = f.mimeType || f.type || '';
      if (/^(image\/|audio\/|application\/pdf)/i.test(type) || /\.(pdf|mp3|mpeg|wav|m4a|ogg|aac|flac)$/i.test(f.name)) {
        if (f.size > 15 * 1024 * 1024) hints.add('चित्र, PDF और ऑडियो की सीमा 15 MB है।');
      } else if (/\.(docx|xlsx|pptx)$/i.test(f.name) || /wordprocessingml|spreadsheetml|presentationml/i.test(type)) {
        if (f.size > 15 * 1024 * 1024) hints.add('Word, Excel और PPT की सीमा 15 MB है।');
      } else if (f.textContent || /^text\/|application\/(json|xml|javascript)/i.test(type) ||
          /\.(txt|md|markdown|csv|tsv|json|xml|html?|css|scss|js|mjs|cjs|ts|tsx|jsx|py|java|c|cpp|h|hpp|cs|go|rs|dart|sql|log|ya?ml|toml|ini|sh|ps1|bat|cmd)$/i.test(f.name)) {
        if (f.size > 24000 || f.textContent?.length > 24000) hints.add('टेक्स्ट और कोड की हर फ़ाइल से अधिकतम शुरुआती 24,000 अक्षर जाएँगे।');
      } else {
        hints.add(f.name + ': केवल नाम जाएगा।');
      }
    }
    return [...hints].join(' ');
  }

  async function pickFilesWithOptions(opts, existingFiles, setAttachedFiles) {
    if (typeof setAttachedFiles !== 'function') return 0;
    const curLen = Array.isArray(existingFiles) ? existingFiles.length : 0;
    if (curLen >= 5) {
      showError('अधिकतम 5 फ़ाइलें एक साथ attach कर सकते हैं।');
      return 0;
    }
    try {
      const picked = await api('pick-and-read-files', opts || { anyType: true });
      if (Array.isArray(picked) && picked.length > 0) {
        const remaining = Math.max(0, 5 - curLen);
        const slice = picked.slice(0, remaining);
        if (picked.length > remaining) showError('अधिकतम 5 फ़ाइलें ही जुड़ीं।');
        setAttachedFiles((prev) => {
          const list = Array.isArray(prev) ? prev : [];
          return [...list, ...slice].slice(0, 5);
        });
        return slice.length;
      }
    } catch {
      showError('फ़ाइल चुनने में दिक्कत आई।');
    }
    return 0;
  }

  async function pasteFromClipboard(existingFiles, setAttachedFiles) {
    if (typeof setAttachedFiles !== 'function') return false;
    const curLen = Array.isArray(existingFiles) ? existingFiles.length : 0;
    if (curLen >= 5) {
      showError('अधिकतम 5 फ़ाइलें एक साथ attach कर सकते हैं।');
      return false;
    }
    try {
      const clip = await api('clipboard-read');
      if (clip?.image) {
        setAttachedFiles((prev) => {
          const list = Array.isArray(prev) ? prev : [];
          if (list.length >= 5) return list;
          return [...list, {
            name: `screenshot_${Date.now()}.png`,
            data: clip.image,
            mimeType: 'image/png',
            size: Math.round((clip.image.length * 3) / 4),
            isPasted: true,
          }];
        });
        return true;
      }
      if (typeof clip?.text === 'string' && clip.text.trim()) {
        const txt = clip.text;
        const b64 = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(txt))) : '';
        setAttachedFiles((prev) => {
          const list = Array.isArray(prev) ? prev : [];
          if (list.length >= 5) return list;
          return [...list, {
            name: `clipboard_${Date.now()}.txt`,
            data: b64,
            textContent: txt,
            mimeType: 'text/plain',
            size: txt.length,
            isPasted: true,
          }];
        });
        return true;
      }
      showError(clip?.error || 'क्लिपबोर्ड में कोई इमेज या टेक्स्ट नहीं मिला।');
      return false;
    } catch {
      showError('क्लिपबोर्ड पढ़ा नहीं जा सका।');
      return false;
    }
  }

  function handleDroppedFiles(ev, existingFiles, setAttachedFiles) {
    const dt = ev?.dataTransfer;
    const files = dt?.files ? Array.from(dt.files) : [];
    if (!files.length || typeof setAttachedFiles !== 'function') return 0;
    const curLen = Array.isArray(existingFiles) ? existingFiles.length : 0;
    const remaining = Math.max(0, 5 - curLen);
    if (remaining === 0) {
      showError('अधिकतम 5 फ़ाइलें एक साथ attach कर सकते हैं।');
      return 0;
    }
    if (files.length > remaining) showError('केवल पहले 5 अटैचमेंट ही जोड़े गए।');
    const picked = files.slice(0, remaining);
    let added = 0;
    for (const file of picked) {
      if (!file || file.size > 15 * 1024 * 1024) {
        showError('Drag & Drop की सीमा 15 MB है। बड़ी टेक्स्ट फ़ाइल के लिए Attach चुनें।');
        continue;
      }
      const mimeType = file.type || 'application/octet-stream';
      const name = file.name || `dropped_${Date.now()}`;
      const diskPath = typeof file.path === 'string' && file.path ? file.path : undefined;
      if (typeof FileReader !== 'function') continue;
      added += 1;
      const reader = new FileReader();
      reader.onload = (e) => {
        const result = String(e?.target?.result || '');
        if (!result) return;
        setAttachedFiles((prev) => {
          const list = Array.isArray(prev) ? prev : [];
          if (list.length >= 5) return list;
          return [...list, { name, data: result, mimeType, size: file.size, ...(diskPath ? { path: diskPath } : {}), isDropped: true }];
        });
      };
      reader.onerror = () => showError(name + ': फ़ाइल पढ़ी नहीं गई।');
      reader.readAsDataURL(file);
    }
    return added;
  }

  function createComponents(R) {
    const h = R.createElement;
    const useStore = () => R.useSyncExternalStore(
      (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
      () => state,
      () => state
    );

    // Both access points use the same local preference, independent of provider settings.
    const readers = new Set();
    let reading = readStyle();
    function useReading() {
      return R.useSyncExternalStore(fn => { readers.add(fn); return () => readers.delete(fn) },
        () => reading, () => reading);
    }
    function updateLayout(patch) {
      reading = patch ? {...reading,...patch} : {classic:!!reading.classic};
      try { root.localStorage?.setItem('jasmine_chat_reading_v1',JSON.stringify(reading)) } catch {}
      readers.forEach(fn => fn());
    }
    function readingOptions(layout) {
      return h('div',{className:'jdisplay'},
        h('strong',null,'पढ़ने की सेटिंग'),
        h('div',{className:'jproviders'},[15,17,19,21].map(n=>h('button',{type:'button',key:n,
          'aria-pressed':(layout.size||17)===n,onClick:()=>updateLayout({size:n})},n+' px'))),
        h('div',{className:'jproviders'},
          h('button',{type:'button','aria-pressed':!!layout.wide,onClick:()=>updateLayout({wide:!layout.wide})},'Wide'),
          h('button',{type:'button','aria-pressed':!!layout.dense,onClick:()=>updateLayout({dense:!layout.dense})},'Compact'),
          h('button',{type:'button',onClick:()=>updateLayout(null)},'Reset')));
    }

    // Only collect already-rendered headings, lead list labels and question text on demand.
    function answerMap(area) {
      const parts = [];
      let index=0;
      for (const card of area.querySelectorAll('[data-jasmine-msg-id]')) {
        const question = card.classList.contains('items-end');
        const items = question ? [] : card.querySelectorAll(
          '.markdown-container :is(h1,h2,h3,h4,h5,h6),.markdown-container li > strong:first-child,.markdown-container li > p:first-child > strong:first-child');
        const nodes = items.length ? items : [card.querySelector('.markdown-container :is(p,li,pre)')];
        for (const node of nodes) {
          if (!node || node.closest('[hidden],[inert],[aria-hidden=true]')) continue;
          const label=node.textContent.trim().replace(/\s+/g,' ').slice(0,140);
          if (label) parts.push({node,label,number:question?'आप':String(++index).padStart(2,'0')});
        }
      }
      return parts;
    }

    function ReadingTools({activeChatId, inChat}) {
      const previousChat=R.useRef(activeChatId);
      R.useLayoutEffect(()=>{
        if(previousChat.current!==activeChatId)root.dispatchEvent(new Event('jasmine-visual-reset'));
        previousChat.current=activeChatId;
      },[activeChatId]);
      const ref=R.useRef(null), popup=R.useRef(null), origin=R.useRef(null);
      const layout=useReading();
      const [menu,setMenu]=R.useState('');
      const [parts,setParts]=R.useState([]);
      const [page,setPage]=R.useState(0);
      const pageSize=60;
      const [query,setQuery]=R.useState('');
      const panel=()=>ref.current?.closest('.j-right');
      const feed=()=>panel()?.querySelector('.jchat-scroll');
      R.useLayoutEffect(()=>{
        const p=panel();
        if (p) readingStyle(p,layout);
      },[layout,inChat]);
      function close() {
        popup.current?.close();
        setMenu('');setParts([]);setQuery('');setPage(0);
      }
      R.useLayoutEffect(()=>{
        // A modal in the top layer must not cover a lock screen with chat text.
        const clear=()=>{ origin.current=null; close() };
        clear();
        root.addEventListener('jasmine-reader-lock',clear);
        return ()=>root.removeEventListener('jasmine-reader-lock',clear);
      },[activeChatId,inChat]);
      R.useLayoutEffect(()=>{
        if(!menu)return;
        const el=popup.current;
        el.showModal();
        el.querySelector('input,button[aria-pressed=true]')?.focus();
      },[menu]);
      // On a long jump Chromium may replace estimated heights on the next
      // frame. Keep the target in place briefly, yielding to any user input.
      const settling=R.useRef(null);
      R.useLayoutEffect(()=>()=>settling.current?.(),[activeChatId,inChat]);
      function align(area,node,offset){
        settling.current?.();
        let frame,remaining=3;
        const events=['wheel','pointerdown','touchstart','keydown','jasmine-reader-lock'];
        function stop(){
          cancelAnimationFrame(frame);
          for(const event of events)root.removeEventListener(event,stop,true);
          settling.current=null;
        }
        function step(){
          if(!area.isConnected||!area.contains(node))return stop();
          const delta=node.getBoundingClientRect().top-area.getBoundingClientRect().top-offset;
          if(Math.abs(delta)>0.5)area.scrollTop+=delta;
          if(remaining-- > 0&&node.closest('.jhistory-block'))frame=requestAnimationFrame(step);
          else stop();
        }
        settling.current=stop;
        for(const event of events)root.addEventListener(event,stop,{capture:true,passive:true});
        step();
      }
      function jump(part){
        const area=feed();
        if(!area||!area.contains(part.node)){close();return}
        if (!origin.current) {
          const top=area.getBoundingClientRect().top;
          const node=readingAnchor(area,top,'[data-jasmine-msg-id]');
          origin.current={node,offset:node?.getBoundingClientRect().top-top,y:area.scrollTop};
        }
        close();
        align(area,part.node,32);
        if(!root.matchMedia('(prefers-reduced-motion: reduce)').matches)
          part.node.animate([{backgroundColor:'rgba(97,230,214,.34)'},{backgroundColor:'transparent'}],{duration:1450});
      }
      function back(){
        const area=feed(),mark=origin.current;
        close();origin.current=null;
        if(!area||!mark)return;
        if(mark.node&&area.contains(mark.node))align(area,mark.node,mark.offset);
        else area.scrollTop=mark.y;
      }
      const themeButtons=h('div',{className:'jstyles',role:'group','aria-label':'Chat style'},
        ['Modern','Classic'].map((label,i)=>h('button',{type:'button',key:label,
          'aria-pressed':!!layout.classic===!!i,onClick:()=>updateLayout({classic:!!i})},label)));
      const map=menu==='map';
      const search=query.trim().toLowerCase();
      const results=search?parts.filter(p=>p.label.toLowerCase().includes(search)):parts;
      const offset=page*pageSize;
      const rows=results.slice(offset,offset+pageSize);
      function showPage(next) {
        setPage(next);
        const input=popup.current?.querySelector('input');
        input?.focus({preventScroll:true});
      }
      return h(R.Fragment,null,
        h('div',{className:'jreading-tools',ref},
          themeButtons,
          inChat&&h('button',{type:'button',className:'jmap-btn',title:'उत्तर नक्शा · इस चैट में जाएँ',
            'aria-label':'उत्तर नक्शा','aria-haspopup':'dialog',onClick:()=>{
              if(handlers?.getSnapshot?.()?.locked)return;
              const area=feed();setParts(area?answerMap(area):[]);setMenu('map')
            }},icon('map'),h('span',null,'नक्शा')),
          h('button',{type:'button',className:'jaa-btn',title:'पढ़ने की सेटिंग · Modern / Classic',
            'aria-label':'पढ़ने की सेटिंग','aria-haspopup':'dialog',onClick:()=>setMenu('display')},'Aa')),
        menu&&h('dialog',{ref:popup,className:'jreader-dialog','aria-label':map?'उत्तर नक्शा':'पढ़ने की सेटिंग',
          onKeyDown:e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}},
          onCancel:e=>{e.preventDefault();close()},
          onClick:e=>{if(e.target!==e.currentTarget)return;
            const r=e.currentTarget.getBoundingClientRect();
            if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}},
          h('div',{className:'jreader-top'},h('strong',null,map?'उत्तर नक्शा':'चैट का रूप'),
            h('button',{type:'button',className:'jreader-close','aria-label':'Close',onClick:close},'×')),
          map?h(R.Fragment,null,
            h('input',{type:'search',value:query,placeholder:'सवाल, शीर्षक या बिंदु खोजें…','aria-label':'नक्शे में खोजें',
              onChange:e=>{setQuery(e.target.value);setPage(0)},onKeyDown:e=>{
                if(e.key==='Enter'&&!e.nativeEvent.isComposing&&rows.length){e.preventDefault();jump(rows[0])}
              }}),
            origin.current&&h('button',{type:'button',className:'jmap-back',onClick:back},'↩  पिछली जगह लौटें'),
            results.length>pageSize&&h('div',{className:'jmap-pages'},
              h('button',{type:'button',disabled:!page,onClick:()=>showPage(page-1)},'← पिछले'),
              h('span',{role:'status'},(offset+1)+'–'+(offset+rows.length)+' / '+results.length),
              h('button',{type:'button',disabled:offset+rows.length===results.length,onClick:()=>showPage(page+1)},'अगले →')),
            h('div',{className:'jmap-list',key:page},!results.length&&h('p',{role:'status'},'इस चैट में कोई मेल नहीं मिला।'),
              rows.map((p,i)=>h('button',{type:'button',key:i,onClick:()=>jump(p)},
                h('span',null,p.number),p.label))))
            :h(R.Fragment,null,themeButtons,readingOptions(layout))));
    }

    // The host supplies a fresh response handler on every composer edit. Keep
    // memoized cards stable without ever retaining a previous chat's callback.
    function useMessageResponder(respond,chatId) {
      const latest=R.useMemo(()=>({current:null}),[chatId]);
      R.useLayoutEffect(()=>{
        latest.current=respond;
        return ()=>{ latest.current=null };
      },[respond,latest]);
      const invoke=R.useCallback((...args)=>latest.current?.(...args),[latest]);
      return typeof respond==='function'?invoke:respond;
    }

    function ReplyIdentity({msg}) {
      const label=msg.localTool?'Local tool':formatModelTag(msg.model,msg.thinking);
      const provider=!msg.localTool&&/^gemini-/i.test(msg.model||'')&&!/^gemini\b/i.test(label)?'Gemini ':'';
      return label?h('span',{className:'jreply-identity',title:msg.localTool?'Local tool':msg.model},provider+label):null;
    }


    // Ref callbacks return a React 19 cleanup. Keep the original modal controls,
    // including busy/disabled handlers and the character editor's Back action.
    const panelRefs = {};
    for (const name of ['settings','memory','skills','feedback','character','theme']) {
      panelRefs[name] = box => {
        if (!box) return;
        const theme = name==='theme';
        const opener = theme ? box.previousElementSibling : document.activeElement;
        const inFront = () => {
          if (!box.isConnected || box.closest('[inert]') || document.querySelector('dialog[open]')) return false;
          const top = document.querySelectorAll('[data-j-panel]');
          return theme ? !top.length : top[top.length-1]===box;
        };
        const items = () => Array.from(box.querySelectorAll(
          'button,a[href],input,select,textarea,[tabindex],[contenteditable=true]'
        )).filter(n=>n.tabIndex>=0&&!n.matches(':disabled')&&!n.closest('[inert],[hidden]')&&
          n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden');
        const focus = node => node?.focus({preventScroll:true});
        const button = () => box.querySelector('[data-j-close]');
        const first = () => theme ? box.querySelector('[aria-pressed=true]')||items()[0] :
          (button()?.disabled ? box : button()||box);
        const frame=requestAnimationFrame(()=>{
          if (inFront() && !box.contains(document.activeElement)) focus(first());
        });
        function key(ev) {
          if (!inFront() || ev.isComposing || ev.keyCode===229 || ev.defaultPrevented) return;
          const current=document.activeElement;
          const inside=box.contains(current);
          if (!inside && current!==document.body && current!==opener) return;
          if ((ev.ctrlKey||ev.metaKey)&&ev.key.toLowerCase()==='k') {
            ev.preventDefault();ev.stopPropagation();return;
          }
          if (theme && ['Home','End','ArrowDown','ArrowUp'].includes(ev.key)) {
            const all=items(),i=all.indexOf(current);
            if(!all.length)return;
            ev.preventDefault();ev.stopPropagation();
            const next=ev.key==='Home'?0:ev.key==='End'?all.length-1:
              (i+(ev.key==='ArrowUp'?-1:1)+all.length)%all.length;
            all[next].focus();return;
          }
          if (ev.key==='Tab') {
            const all=items();
            if (!all.length) {ev.preventDefault();focus(box);return}
            const index=all.indexOf(current);
            if (index===-1 || index===(ev.shiftKey?0:all.length-1)) {
              ev.preventDefault();(ev.shiftKey?all.at(-1):all[0]).focus();
            }
            return;
          }
          if (ev.key!=='Escape' || name==='character' || box.hasAttribute('data-j-native-esc')) return;
          if (current?.matches('select,[aria-expanded=true],input[type=search]:not(:placeholder-shown)')&&!theme ||
              current?.closest('[role=listbox],[role=menu]') || box.querySelector('[aria-modal=true]')) return;
          ev.preventDefault();ev.stopPropagation();
          if (theme) {opener.click();return}
          if (box.querySelector('[data-j-busy]'))return;
          const close=button();
          // Escape must not silently discard unsaved edits. Keep the same explicit
          // close/discard and save controls, and never simulate the primary action.
          if (box.hasAttribute('data-j-edited') || box.hasAttribute('data-j-editor')) {
            focus(close);
            const note=box.querySelector('[data-j-hint]');
            if(note)note.hidden=false;
            return;
          }
          if(close&&!close.disabled)close.click();
        }
        function mark(ev) {
          if(name==='skills')return; // The editor already has its own guard. Search is transient.
          const el=ev.target;
          if(!el.matches('input,textarea,select,[contenteditable=true]')||el.type==='search')return;
          if(name==='feedback'&&el.tagName==='TEXTAREA'&&!el.value.trim()){
            box.removeAttribute('data-j-edited');
            const note=box.querySelector('[data-j-hint]');
            if(note)note.hidden=true;
          }else box.setAttribute('data-j-edited','');
        }
        function dismissHint(){
          const hint=box.querySelector('[data-j-hint]');
          if(hint)hint.hidden=true;
        }
        box.addEventListener('input',mark);
        box.addEventListener('pointerdown',dismissHint);
        document.addEventListener('keydown',key,true);
        return ()=>{
          cancelAnimationFrame(frame);
          document.removeEventListener('keydown',key,true);
          box.removeEventListener('input',mark);
          box.removeEventListener('pointerdown',dismissHint);
          requestAnimationFrame(()=>{
            const el=document.activeElement;
            if (el!==document.body && el!==opener && !box.contains(el))return;
            if(document.querySelector('dialog[open],[data-j-panel]'))return;
            const fallback=document.querySelector('button[data-tour="'+name+'"]');
            focus(opener?.isConnected && opener!==document.body ? opener : fallback);
          });
        };
      };
    }
    // Floating is a non-modal popover. Leave Tab free to move past the last
    // action. An outside click must never redirect focus back into this menu.
    function placeFloating(box) {
      if(!box)return;
      const button=box.previousElementSibling;
      const place=()=>{
        const rect=button.getBoundingClientRect();
        const x=Math.max(12,Math.min(rect.right-box.offsetWidth,innerWidth-box.offsetWidth-12));
        box.style.left=(x-box.parentElement.getBoundingClientRect().left)+'px';
        box.style.maxHeight=Math.max(80,innerHeight-rect.bottom-20)+'px';
      };
      place();
      const observer=new ResizeObserver(place);
      observer.observe(button);
      root.addEventListener('resize',place);
      const frame=requestAnimationFrame(()=>box.querySelector('button:not(:disabled)')?.focus({preventScroll:true}));
      return ()=>{
        cancelAnimationFrame(frame);
        observer.disconnect();
        root.removeEventListener('resize',place);
      };
    }
    function floatingProps(close) {
      return {
        ref:placeFloating,role:'group','aria-label':'Floating options','data-j-floating':'',
        onKeyDown:ev=>{
          if(ev.nativeEvent.isComposing)return;
          if(ev.key==='Escape') {
            ev.preventDefault();ev.stopPropagation();
            ev.currentTarget.previousElementSibling?.focus({preventScroll:true});
            close(false);
          }
        }
      };
    }

    // Only an in-memory form value, shared by the docked and expanded views.
    function useVisualDraft(expanded) {
      const [text,setText]=R.useState('');
      const [busy,setBusy]=R.useState(false);
      const [open,setOpen]=R.useState(false);
      const changed=R.useRef(false);
      R.useLayoutEffect(()=>{
        if(expanded||changed.current) {
          const current=document.querySelector('[data-j-visual] [data-j-expand]');
          current?.focus({preventScroll:true});
        }
        changed.current=expanded;
      },[expanded]);
      R.useEffect(()=>{
        function reset(){setText('');setOpen(false)}
        root.addEventListener('jasmine-reader-lock',reset);
        root.addEventListener('jasmine-visual-reset',reset);
        return ()=>{
          root.removeEventListener('jasmine-reader-lock',reset);
          root.removeEventListener('jasmine-visual-reset',reset);
        };
      },[]);
      // A slow completion may clear only the draft that was submitted.
      function update(value) {
        if(value==='')setText(current=>current===text?'':current);
        else setText(value);
      }
      return {text:[text,update],busy:[busy,setBusy],open:[open,setOpen]};
    }
    function visualProps(expanded, close) {
      return {
        'data-j-visual':expanded?'expanded':'docked',
        ...(expanded?{role:'dialog','aria-modal':true,'aria-label':'Visual Hub'}:{}),
        onKeyDown:ev=>{
          if(ev.nativeEvent.isComposing||ev.defaultPrevented)return;
          const box=ev.currentTarget;
          if(ev.key==='Escape'&&box.querySelector('[data-j-quick]')) {
            ev.preventDefault();ev.stopPropagation();close(false);
            box.querySelector('[data-j-draw]')?.focus();
          }else if(expanded&&ev.key==='Tab'){
            const items=Array.from(box.querySelectorAll('button,a[href],input,textarea,select,iframe,[tabindex]'))
              .filter(n=>n.tabIndex>=0&&!n.matches(':disabled')&&!n.closest('[hidden],[inert]')&&n.getClientRects().length);
            if(items.length&&ev.target===(ev.shiftKey?items[0]:items.at(-1))) {
              ev.preventDefault();
              (ev.shiftKey?items.at(-1):items[0]).focus();
            }
          }
        }
      };
    }
    function useHistoryExit(active,logs,leaveHistory,leaveLogs) {
      R.useEffect(()=>{
        if(!active&&!logs)return;
        function exit(ev){
          if(ev.key!=='Escape'||ev.defaultPrevented||ev.isComposing)return;
          if(document.querySelector('[data-j-panel], [data-j-theme], [data-j-floating], dialog[open], .jdrawer, [data-j-visual=expanded]'))return;
          if(!ev.target?.closest?.('.j-right'))return;
          ev.preventDefault();
          if(logs)leaveLogs();
          if(active)leaveHistory();
          requestAnimationFrame(()=>document.querySelector(logs?'[data-j-logs-button]':'[data-j-history-button]')?.focus());
        }
        document.addEventListener('keydown',exit);
        return ()=>document.removeEventListener('keydown',exit);
      },[active,logs,leaveHistory,leaveLogs]);
    }
    function promptVisual(event,setOpen) {
      const input=event.currentTarget.closest('[data-j-visual]').querySelector('.vhub-standby-copy input');
      if(input) {
        input.focus({preventScroll:true});
        input.scrollIntoView({block:'nearest'});
      } else setOpen(open=>!open);
    }

    function panelProps(name,label) {
      return {ref:panelRefs[name],role:'dialog','aria-modal':true,'aria-label':label,tabIndex:-1,'data-j-panel':name};
    }
    function PanelHint(){
      return h('span',{role:'status','data-j-hint':'',hidden:true},
        'फ़ॉर्म खुला है। बंद करने के लिए × दबाएँ।');
    }
    function ViewToggleButton({ isExpanded, onToggle, activeChatId, inChat }) {
      return h(R.Fragment,null,h(ReadingTools,{activeChatId,inChat}),h('button', {
        type: 'button',
        className: 'jview-toggle' + (isExpanded ? ' active' : ''),
        onClick: () => onToggle?.(!isExpanded),
        title: isExpanded ? 'Switch to AI Hub (Hologram + Visual Hub)' : 'Switch to ChatGPT/Gemini Wide Chat View',
      }, icon(isExpanded?'star':'chat'),isExpanded ? 'AI Hub' : 'Chat'));
    }

    // Close when focus leaves the whole control, including Tab out of the page.
    // Let the browser keep the destination focus. Escape still returns to the trigger.
    function closeOnFocusExit(event, setOpen) {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }

    function moveInMenu(ev) {
      const items = Array.from(ev.currentTarget.querySelectorAll('[role=option],[role=menuitem]')).filter(el=>el.getClientRects().length);
      const at = items.indexOf(ev.target);
      if (at < 0) return;
      const next = { ArrowDown: at+1, ArrowUp: at-1, Home: 0, End: items.length-1 }[ev.key];
      if (!Number.isInteger(next)) return;
      ev.preventDefault();
      items[(next + items.length) % items.length].focus();
    }

    // Measure children of the block in view. Reading the position of every
    // descendant would force layout of offscreen content-visibility blocks.
    function readingAnchor(area, top, selector) {
      const groups=area.querySelectorAll(':scope > .jhistory-block');
      if(!groups.length) return Array.from(area.querySelectorAll(selector)).find(n=>n.getBoundingClientRect().bottom>top);
      for (const group of groups) {
        if(group.getBoundingClientRect().bottom<=top) continue;
        return Array.from(group.querySelectorAll(selector)).find(n=>n.getBoundingClientRect().bottom>top)
          || group.querySelector('[data-jasmine-msg-id]');
      }
      return null;
    }

    // Keep the full DOM for find, selection, export, and the answer map.
    // A few hundred layout boundaries are cheaper than thousands of them.
    function historyRows(cards) {
      if(cards.length<=240) return cards;
      const result=[];
      for(let i=0;i<cards.length;i+=24) {
        result.push(h('div',{className:'jhistory-block space-y-4',key:i},cards.slice(i,i+24)));
      }
      return result;
    }

    function readingStyle(panel, values) {
      // A font change can move the last message without resizing its scrollport.
      const area=panel.querySelector('.jchat-scroll');
      const top=area?.getBoundingClientRect().top;
      const pinned=area && area.scrollHeight-area.clientHeight-area.scrollTop<=10;
      const marker=area&&!pinned&&readingAnchor(area,top,'.jreply-p,li,h1,h2,h3,pre');
      const y=marker&&marker.getBoundingClientRect().top;
      const size=[15,17,19,21].includes(values.size)?values.size:0;
      panel.dataset.reading=values.classic?'classic':'modern';
      panel.style.setProperty('--reading-width',values.wide===true?'1120px':values.classic?'1000px':'840px');
      if (size) panel.style.setProperty('--j-reader-size',size+'px');
      else panel.style.removeProperty('--j-reader-size');
      panel.classList.toggle('j-dense',values.dense===true);
      if(pinned)area.scrollTop=area.scrollHeight;
      else if(marker)area.scrollTop+=marker.getBoundingClientRect().top-y;

    }
    function readStyle() {
      try {return JSON.parse(root.localStorage?.getItem('jasmine_chat_reading_v1') || '{}') || {}}
      catch {return {}}
    }
    const icons = {
      map:'M4 5h3v3H4zM11 6.5h9M4 16h3v3H4zM11 17.5h9M5.5 9v6',
      chat:'M4 4h16v13H9l-5 4z',
      star:'M12 2Q13 11 22 12 13 13 12 22 11 13 2 12 11 11 12 2Z',
      wave:'M3 10v4m4-8v12m5-16v20m5-15v10m4-8v6',
      world:'M22 12a10 10 0 11-20 0 10 10 0 0120 0M2 12h20M12 2a16 16 0 000 20 16 16 0 000-20',
      bulb:'M9 18h6m-5 3h4M9 15c0-3-4-3-4-7a7 7 0 0114 0c0 4-4 4-4 7z',
      up:'M12 20V4M5 11l7-7 7 7',stop:'M6 6h12v12H6z',arrow:'M6 9l6 6 6-6',
      retry:'M21 11a9 9 0 10-2 7M21 4v7h-7',
    };
    function icon(name) {
      return h('svg',{width:17,height:17,viewBox:'0 0 24 24',stroke:'currentColor',strokeWidth:1.8,
        strokeLinecap:'round',strokeLinejoin:'round',fill:name==='stop'?'currentColor':'none','aria-hidden':true},
        h('path',{d:icons[name]}));
    }
    function SendControl({canSend,send,live}) {
      const st = useStore();
      const stop = st.streaming && !live;
      const label = stop?'Stop':'Send';
      return h('button',{type:'button',className:'jsend'+(stop?' jstop-btn':''),
        title:label,'aria-label':label,disabled:!stop&&(!canSend||(!live&&sendBlocked())),
        onClick:()=>stop?void stopGenerating():send()},icon(stop?'stop':'up'));
    }
    const summaries = {
      'gemini-helium':'रोज़मर्रा के सवाल और कोड', 'gemini-4-carbon':'जटिल विश्लेषण',
      'gemini-4-hydrogen':'मौजूदा डिफ़ॉल्ट', 'gemini-4-neon':'तेज़ काम और योजना',
      'gemini-3.8-flash':'छोटे सवाल और सारांश', 'gemini-3.5-flash-lite':'हल्के काम',
    };
    function ComposerToolbar({ voiceLive = false, onToggleVoice = null, activeChatId = '' }) {
      const st = useStore();
      const [menu,setMenu] = R.useState('');
      const [filter,setFilter] = R.useState('');
      const [tab,setTab] = R.useState('Gemini');
      const wrap = R.useRef(null);
      const trigger = R.useRef(null);
      const levels = R.useRef(null);
      const locked = st.streaming || st.saving || voiceLive;
      const layout=useReading();
      R.useLayoutEffect(()=>{
        if(menu!=='models')return;
        const node=wrap.current, panel=node?.closest('.j-right');
        const popup=node?.querySelector('.jmodel-menu'), area=panel?.querySelector('.jchat-scroll');
        if(!popup||!area)return;
        const fit=()=>{
          const available=node.getBoundingClientRect().top-area.getBoundingClientRect().top-16;
          popup.style.maxHeight=Math.max(100,Math.min(510,Math.floor(available)))+'px';
        };
        fit();
        const watch=new ResizeObserver(fit);
        watch.observe(area);watch.observe(node);
        return ()=>watch.disconnect();
      },[menu]);
      const selected=st.models.find(m=>m.id===st.selectedModel);
      const label=selected?.label || st.selectedModel;
      const level=THINKING_LEVELS.find(l=>l.id===st.thinking);
      const query=filter.trim().toLowerCase();
      const options=st.models.filter(m=>[m.id,m.label].join(' ').toLowerCase().includes(query));
      const source = st.loading ? 'सूची मिल रही है…' : st.checkedAt ?
        (st.stale?'पिछली सूची · ':'API · ')+new Date(st.checkedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}) :
        st.stale?'ऑफलाइन सूची · API की पुष्टि बाकी':'सुझाए गए मॉडल';
      function close(){setMenu('');}
      function exit(){(menu==='level'?levels:trigger).current?.focus();close()}
      function openModels(){
        setMenu('models');setFilter('');setTab('Gemini');
        void refreshModels(true);
      }
      function focusModel(which){
        const container=wrap.current;
        const items=container?.querySelectorAll('.jmodel-opt');
        (which==='last'?items?.[items.length-1]:which==='first'?items?.[0]:
          container?.querySelector('.jmodel-opt.active')||items?.[0])?.focus();
      }
      R.useEffect(()=>{
        if (voiceLive && st.speakingMsgId) stopReadAloud();
        if (voiceLive || st.streaming) close();
      },[voiceLive,st.streaming,st.speakingMsgId]);
      R.useEffect(()=>{close();if(st.speakingMsgId)stopReadAloud();},[activeChatId]);
      R.useEffect(()=>{
        function key(ev){
          if(ev.key!=='Escape'||ev.defaultPrevented||ev.target?.closest?.('dialog,[data-j-panel],[data-j-theme],[data-j-floating],[data-j-visual]'))return;
          if(menu){ev.preventDefault();exit()}
          else if(st.streaming&&!st.editingMsgId){ev.preventDefault();void stopGenerating()}
        }
        function outside(ev){if(!wrap.current?.contains(ev.target))close()}
        document.addEventListener('keydown',key);
        document.addEventListener('mousedown',outside);
        return ()=>{document.removeEventListener('keydown',key);document.removeEventListener('mousedown',outside)};
      },[menu,st.streaming,st.editingMsgId]);
      const chooseModel = m=>{exit();void selectModel(m.id)};
      const status=st.awaitingReply?'जवाब का इंतज़ार…':st.saving?'सेव हो रहा है…':st.retry?'सेटिंग सेव नहीं हुई। फिर कोशिश करें।':st.errorNote;
      const display=readingOptions(layout);
      const modelPopup=menu==='models' && h('div',{className:'jmodel-menu',role:'dialog','aria-label':'Model चुनें',
          onMouseDown:e=>{if(!e.target.closest('button,input'))e.preventDefault()} },
        h('div',{className:'jmenu-head'},h('strong',null,'Model चुनें'),
          h('button',{type:'button',className:'jrefresh',title:'Display settings','aria-pressed':tab==='Display',
            onClick:()=>setTab(tab==='Display'?'Gemini':'Display')},'Aa'),
          h('button',{type:'button',className:'jrefresh',title:'Refresh Gemini models',disabled:st.loading||tab!=='Gemini',
            onClick:()=>void refreshModels(true,true)},icon('retry'),'Refresh')),
        h('div',{className:'jproviders'},['Gemini','Other API','My PC'].map(name=>h('button',{
          type:'button',key:name,'aria-pressed':tab===name,onClick:()=>{setTab(name);setFilter('')},
        },name,h('small',{className:'jprovider-state'},name==='Gemini'?'मौजूदा सेवा':name==='My PC'?'Local AI':'जुड़ा नहीं')))),
        tab==='Display'?display:tab!=='Gemini'?h('div',{className:'jfuture',role:'status'},tab==='My PC'?
          h(R.Fragment,null,'सामान्य चैट में Gemini रहेगा। निजी सवाल अलग पैनल में लिखें।',
            h('button',{type:'button',className:'jlocal-open',onClick:()=>{
              exit();root.openLocalAI({trigger:trigger.current,snapshot:()=>handlers?.getSnapshot?.()});
            }},'Local AI खोलें')):
          'दूसरी कंपनी की API अभी नहीं जुड़ी है। संदेश भेजने पर चुना हुआ Gemini मॉडल इस्तेमाल होगा।'):
        h(R.Fragment,null,
          h('input',{type:'search',placeholder:'मॉडल का नाम या ID खोजें',className:'jmodel-search',value:filter,
            'aria-label':'Search models',onChange:e=>setFilter(e.target.value),onKeyDown:e=>{
              if(e.nativeEvent.isComposing)return;
              if(e.key==='ArrowDown'){e.preventDefault();focusModel('first')}
              if(e.key==='Enter'){e.preventDefault();if(options.length===1)chooseModel(options[0])}
            }}),
          h('small',{className:'jcatalog-status',role:'status'},source+' · '+options.length,
            h('span',{className:'jcatalog-help',title:'मॉडल सूची से हर स्तर, फ़ाइल और Web की पुष्टि नहीं होती।'},'स्तर, फ़ाइल और Web की पुष्टि बाकी')),
          h('div',{className:'jmodel-list',role:'listbox','aria-label':'Gemini models',onKeyDown:moveInMenu},
            !options.length&&h('div',{className:'jfuture'},'कोई मॉडल नहीं मिला।'),
            options.map(m=>h('button',{type:'button',key:m.id,role:'option','aria-selected':m.id===st.selectedModel,
              className:'jmodel-opt'+(m.id===st.selectedModel?' active':''),title:m.id,
              onClick:()=>chooseModel(m)},icon('star'),
              h('span',{className:'jmodel-opt-name'},h('strong',null,m.label),
                h('small',null,m.unlisted?'API सूची में नहीं · '+m.id:summaries[m.id]||m.id)),
              m.badge&&h('span',{className:'jmodel-badge'},m.badge),
              m.id===st.selectedModel&&h('span',{className:'jmodel-check'},'✓'))))));
      return h('div',{className:'jcomposer-toolbar',ref:wrap},
        status&&h('div',{className:'jselection-note',role:'status'},status,
          st.retry&&h('button',{type:'button',onClick:()=>void commitChoice(st.retry.kind,st.retry.value)},'Retry'),
          st.retry&&h('button',{type:'button',onClick:()=>{patchState({retry:null,errorNote:''});void refreshModels()}},'Cancel')),
        h('div',{className:'jmodel-wrap',onBlur:e=>closeOnFocusExit(e,close)},
          h('button',{type:'button',ref:trigger,className:'jmodel-trigger'+(menu==='models'?' open':''),
            disabled:locked,'aria-haspopup':'dialog','aria-expanded':menu==='models',title:label+' · '+st.selectedModel,
            onClick:()=>menu==='models'?close():openModels(),
            onKeyDown:e=>{
              if(e.key==='Tab'&&!e.shiftKey&&menu==='models'&&tab==='Gemini'&&options.length){
                e.preventDefault();focusModel('first');return;
              }
              if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
              e.preventDefault();openModels();requestAnimationFrame(()=>focusModel('selected'));
            }},icon('star'),h('span',{className:'jmodel-trigger-lbl'},label),icon('arrow')),modelPopup),
        h('div',{className:'jlevel-wrap',onBlur:e=>closeOnFocusExit(e,close)},
          h('button',{type:'button',ref:levels,className:'jlevel-trigger',disabled:locked,
            'aria-haspopup':'menu','aria-expanded':menu==='level',title:level.title,
            onClick:()=>menu==='level'?close():setMenu('level')},icon('bulb'),level.label,icon('arrow')),
          menu==='level'&&h('div',{className:'jthink-group',role:'menu','aria-label':'Thinking effort',onKeyDown:moveInMenu},
            THINKING_LEVELS.map(l=>h('button',{type:'button',key:l.id,role:'menuitem','aria-pressed':l.id===st.thinking,
              className:'jthink-btn'+(l.id===st.thinking?' active':''),title:l.title,
              onClick:()=>{exit();void selectThinking(l.id)}},l.label,h('small',null,'API '+l.id.toUpperCase()))))),
        h('button',{type:'button',className:'jweb-btn'+(st.webSearch&&!voiceLive?' active':''),disabled:locked,
          'aria-pressed':st.webSearch&&!voiceLive,'aria-label':'Web search',
          title:voiceLive?'Live Voice uses its own tools':st.webSearch?'Web Search ON':'Web Search OFF',
          onClick:()=>toggleWebSearch()},icon('world'),h('span',null,'Web')),
        typeof onToggleVoice==='function'&&h('button',{type:'button',className:'jvoice-btn'+(voiceLive?' live':''),
          disabled:!voiceLive&&(st.streaming||st.saving),title:voiceLive?'End Live Voice call':'Start Live Voice',
          'aria-label':voiceLive?'End Live Voice':'Voice',onClick:()=>onToggleVoice()},icon('wave'),h('span',null,voiceLive?'End':'Voice')));

    }

    function StreamingStatus({ msg }) {
      if (!msg || !msg.isStreaming || getMessageText(msg)) return null;
      const label = msg.webSearch
        ? 'Web चालू · जवाब बन रहा है…'
        : msg.thinking === 'high'
          ? '✦ Thinking deeply (High)…'
          : msg.thinking === 'medium'
            ? '✦ Thinking (Medium)…'
            : '✦ Generating reply…';
      return h('div', { className: 'jstream-status', role: 'status', 'aria-live': 'polite' },
        h('span', { className: 'jstream-dot' }),
        h('span', { className: 'jstream-txt' }, label));
    }

    function ExportChatButton({ messages = [], chatTitle = '' }) {
      const [done, setDone] = R.useState(false);
      const hasVisible = Array.isArray(messages) && messages.some((m) => m && !m.isHidden && getMessageText(m).trim());
      if (!hasVisible) return null;
      const onExport = () => {
        if (exportChatAsMarkdown(messages, chatTitle)) {
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        }
      };
      return h('button', {
        type: 'button',
        className: 'jexport-btn' + (done ? ' ok' : ''),
        onClick: onExport,
        title: 'Export chat as Markdown (.md)',
        'aria-label': 'Export chat as Markdown',
      }, done ? '✓ .md' : '⬇ .md');
    }

    function CodeBlock({ children }) {
      const [copied, setCopied] = R.useState(false);
      const info = extractCodeNodeInfo(children);
      const onCopy = async () => {
        const ok = await copyPlainText(info.text);
        if (ok) {
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        }
      };
      return h('div', { className: 'jcode-wrap' },
        h('div', { className: 'jcode-head' },
          h('span', { className: 'jcode-lang' }, info.lang),
          h('button', {
            type: 'button',
            className: 'jcode-copy' + (copied ? ' ok' : ''),
            onClick: () => void onCopy(),
            title: 'Copy code block',
          }, copied ? '✓ Copied' : 'Copy')),
        h('pre', { className: 'jcode-block' }, children));
    }

    function MessageActionBar({ msg }) {
      // A local Copy/Edit/Read change should only invalidate the affected rows.
      // A string is the current edit buffer, numbers are button flags.
      const id = msg?.id;
      const snapshot = () => id && state.editingMsgId === id ? state.editDraft :
        (state.streaming ? 1 : 0) | (id && state.copiedMsgId === id ? 2 : 0) |
        (id && state.speakingMsgId === id ? 4 : 0);
      const flags = R.useSyncExternalStore(subscribeChoice, snapshot, snapshot);
      if (!msg || msg.isStreaming || msg.isHidden) return null;
      const text = getMessageText(msg);
      if (!text) return null;
      const isUser = msg.role === 'user' || msg.sender === 'user';
      const hasSteps = !isUser && Array.isArray(msg.steps) && msg.steps.length > 0;
      const isEditing = isUser && typeof flags === 'string';

      if (isEditing) {
        return h('div', { className: 'jmsg-edit-box' },
          h('textarea', {
            className: 'jmsg-edit-ta',
            rows: 3,
            autoFocus: true,
            value: flags,
            onChange: (e) => updateEditDraft(e.target.value),
            onKeyDown: (e) => {
              if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
              if (e.key === 'Escape') { e.preventDefault(); cancelEditMessage(); }
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submitEditMessage(msg.id); }
            },
          }),
          h('div', { className: 'jmsg-edit-actions' },
            h('button', { type: 'button', className: 'jact-btn primary', onClick: () => void submitEditMessage(msg.id) }, 'Save & Resend'),
            h('button', { type: 'button', className: 'jact-btn', onClick: cancelEditMessage }, 'Cancel')));
      }

      const copied = !!(flags & 2);
      const speaking = !!(flags & 4);
      const sources = !isUser && Array.isArray(msg.sources) ? msg.sources.filter((s) => s?.uri) : [];
      const timeLabel = formatShortTime(msg.timestamp);
      const webTag = isUser || msg.localTool ? '' : msg.searchFallback ? 'Web अनुपलब्ध' :
        msg.searchUsed===true ? 'Web खोज हुई · '+sources.length+' स्रोत' :
        sources.length ? sources.length+' स्रोत' : msg.webSearch===true ? 'Web चालू · खोज की पुष्टि नहीं' :
        msg.webSearch===false ? 'Web बंद' : '';
      const total = msg.usage?.totalTokenCount;
      const tokenInfo = [['Input','promptTokenCount'],['Output','candidatesTokenCount'],['Thinking','thoughtsTokenCount'],['Cached','cachedContentTokenCount']]
        .filter(([,key])=>Number.isSafeInteger(msg.usage?.[key]))
        .map(([label,key])=>label+' '+msg.usage[key]).join(' · ');
      const metaParts = [timeLabel, webTag, Number.isSafeInteger(total) ? total.toLocaleString()+' tokens' : ''].filter(Boolean).join(' · ');

      return h('div', { className: 'jmsg-footer' + (isUser ? ' user' : ' ai') + (hasSteps ? ' has-steps' : '') },
        Array.isArray(msg.notices) && msg.notices.map((note, i) =>
          h('div', { className: 'jmsg-notice', role: 'status', key: i }, note)),
        sources.length > 0 && h('div', { className: 'jsources', 'aria-label': 'Web sources' },
          sources.map((src, idx) => h('button', {
            key: src.uri + idx,
            type: 'button',
            className: 'jsource-chip',
            title: src.uri,
            onClick: () => openExternalUrl(src.uri),
          }, '↗ ' + (src.title || 'Source')))),
        h('div', { className: 'jmsg-actions' + (isUser ? ' user' : ' ai') },
          h('button', {
            type: 'button',
            className: 'jact-btn' + (copied ? ' ok' : ''),
            onClick: () => void copyMessage(msg.id, text),
            title: 'Copy message',
          }, copied ? '✓ Copied' : 'Copy'),
          isUser
            ? h('button', {
              type: 'button',
              className: 'jact-btn',
              disabled: !!(flags & 1),
              onClick: () => beginEditMessage(msg.id, text),
              title: 'Edit and resend question',
            }, 'Edit')
            : h(R.Fragment, null,
              h('button', {
                type: 'button',
                className: 'jact-btn',
                disabled: !!(flags & 1),
                onClick: () => void regenerateMessage(msg.id),
                title: 'Regenerate response',
              }, '↻ Regenerate'),
              h('button', {
                type: 'button',
                className: 'jact-btn' + (speaking ? ' ok' : ''),
                onClick: () => toggleReadAloud(msg.id, text),
                title: speaking ? 'Stop reading aloud' : 'Read reply aloud',
              }, speaking ? '⏹ Stop' : '🔊 Read')),
          metaParts && h('span', { className: 'jmsg-meta', title:tokenInfo||undefined }, metaParts)));
    }

    function EmptyStarter({ assistantName = 'Jasmine' }) {
      const st = useStore();
      return h('div', { className: 'jstarter' },
        h('div', { className: 'jstarter-badge' }, '✦ ' + assistantName),
        h('h2', { className: 'jstarter-title' }, 'Aaj kis cheez mein madad karoon?'),
        h('p', { className: 'jstarter-sub' }, 'Seedha type karein, files upload karein, ya 🎙 Voice se live baat karein.'),
        h('div', { className: 'jstarter-grid' }, STARTER_PROMPTS.map((item, idx) => h('button', {
          key: idx,
          type: 'button',
          className: 'jstarter-chip',
          disabled: st.streaming,
          onClick: () => void sendSilentText({ prompt: item.prompt, clearInput: false }),
        },
        h('span', { className: 'jstarter-ico' }, item.icon),
        h('span', { className: 'jstarter-txt' }, item.title)))));
    }

    // Guide Mode is local display only. The catalog contains selectors for
    // Jasmine controls, never coordinates or commands from the model.
    const guideTargets = [
      ['model', '.jmodel-trigger', 'मॉडल चुनना'],
      ['level', '.jlevel-trigger', 'Thinking स्तर'],
      ['web', '.jweb-btn', 'Web Search'],
      ['voice', '.jvoice-btn', 'Voice'],
      ['reading', '.jaa-btn', 'पढ़ने की सेटिंग'],
    ];
    let dismissGuide = null;
    function showJasmineGuide(id, owner) {
      dismissGuide?.();
      const entry = guideTargets.find(row => row[0] === id);
      if (!entry || !owner?.isConnected) return;
      const [, selector, label] = entry;
      const marker = document.createElement('div');
      marker.className = 'j-guide-marker';
      marker.setAttribute('role', 'status');
      const arrow = document.createElement('i');
      const tag = document.createElement('span');
      tag.textContent = '✦ Jasmine  ·  ' + label;
      marker.append(arrow, tag);
      let frame, timer, initial, lastCheck = 0;
      const events = ['resize','pagehide','pointerdown','keydown','wheel'];
      function close() {
        cancelAnimationFrame(frame);
        clearTimeout(timer);
        marker.remove();
        for (const name of events) window.removeEventListener(name, close, true);
        window.removeEventListener('blur',close);
        document.removeEventListener('visibilitychange',close);
        if (dismissGuide === close) dismissGuide = null;
      }
      function readTarget() {
        const matches = Array.from(document.querySelectorAll(selector)).filter(node =>
          node instanceof HTMLButtonElement && node.getClientRects().length &&
          !node.closest('[hidden],[inert],[aria-hidden="true"]'));
        if (matches.length !== 1) return null;
        const node = matches[0], r = node.getBoundingClientRect();
        if (node.disabled || r.width < 4 || r.height < 4 || r.x < 0 || r.y < 0 ||
            r.right > innerWidth || r.bottom > innerHeight ||
            !node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))) return null;
        return {node, r};
      }
      function draw(now) {
        if (document.hidden || !owner.isConnected) return close();
        if (initial && now-lastCheck < 80) { frame=requestAnimationFrame(draw); return; }
        lastCheck=now;
        const current = readTarget();
        if (!current) {
          if (initial) return close();
          marker.classList.add('unavailable');
          marker.textContent = label + ' अभी साफ़ दिखाई नहीं दे रहा है।';
          document.body.append(marker);
          return;
        }
        const {node,r} = current;
        if (initial) {
          if (node!==initial.node || ['x','y','width','height'].some(k=>Math.abs(r[k]-initial.r[k])>1))
            return close();
        } else {
          initial=current;
          Object.assign(marker.style, {left:r.x+'px', top:r.y+'px',width:r.width+'px',height:r.height+'px'});
          const above = r.top >= 82;
          marker.classList.toggle('above',above);
          document.body.append(marker);
          const left = Math.min(innerWidth-tag.offsetWidth-8,Math.max(8,r.x+r.width/2-tag.offsetWidth/2));
          tag.style.left = (left-r.x)+'px';
        }
        frame=requestAnimationFrame(draw);
      }
      dismissGuide = close;
      for (const name of events) window.addEventListener(name, close, {capture:true, passive:true});
      window.addEventListener('blur',close);
      document.addEventListener('visibilitychange',close);
      timer=setTimeout(close,7000);
      frame=requestAnimationFrame(draw);
    }

    function AttachMenuButton({ attachedFiles = [], setAttachedFiles = null, onAttachFiles = null, disabled = false }) {
      const [open, setOpen] = R.useState(false);
      const wrapRef = R.useRef(null);
      const full = Array.isArray(attachedFiles) && attachedFiles.length >= 5;

      R.useEffect(() => {
        if (!open) return undefined;
        const onDoc = (ev) => { if (wrapRef.current && !wrapRef.current.contains(ev.target)) setOpen(false); };
        const onKey = (ev) => { if (ev.key === 'Escape') { setOpen(false); wrapRef.current?.querySelector('button')?.focus(); } };
        document.addEventListener('mousedown', onDoc);
        document.addEventListener('keydown', onKey);
        return () => {
          document.removeEventListener('mousedown', onDoc);
          document.removeEventListener('keydown', onKey);
        };
      }, [open]);

      return h('div', { className: 'jattach-wrap', ref: wrapRef, onBlur: ev => closeOnFocusExit(ev, setOpen) },
        h('button', {
          type: 'button',
          disabled: disabled || full,
          className: 'jattach-trigger' + (open ? ' open' : ''),
          'aria-haspopup': 'menu',
          'aria-expanded': Boolean(open),
          title: full ? 'Maximum 5 attachments' : 'Add files, photos, or clipboard',
          onClick: () => setOpen((v) => !v),
        }, '+'),
        open && h('div', { className: 'jattach-menu'+(open==='guide'?' j-guide-open':''), onKeyDown: moveInMenu, role: 'menu', 'aria-label': open==='guide'?'Guide Mode':'Upload options' },
          h('button', {
            type: 'button',
            role: 'menuitem',
            className: 'jattach-opt',
            onClick: () => {
              setOpen(false);
              if (typeof setAttachedFiles === 'function') {
                void pickFilesWithOptions({ anyType: true }, attachedFiles, setAttachedFiles);
              } else {
                onAttachFiles?.();
              }
            },
          },
          h('span', { className: 'jattach-ico' }, '📎'),
          h('span', { className: 'jattach-txt' },
            h('strong', null, 'Upload files'),
            h('small', null, 'PDF, Word, Excel, PPT, Audio, Code'))),
          h('button', {
            type: 'button',
            role: 'menuitem',
            className: 'jattach-opt',
            onClick: () => {
              setOpen(false);
              if (typeof setAttachedFiles === 'function') {
                void pickFilesWithOptions({ imagesOnly: true }, attachedFiles, setAttachedFiles);
              } else {
                onAttachFiles?.();
              }
            },
          },
          h('span', { className: 'jattach-ico' }, '🖼️'),
          h('span', { className: 'jattach-txt' },
            h('strong', null, 'Add photos & screenshots'),
            h('small', null, 'PNG, JPG, WebP, GIF'))),
          h('button', {
            type: 'button',
            role: 'menuitem',
            className: 'jattach-opt',
            onClick: () => {
              setOpen(false);
              void pasteFromClipboard(attachedFiles, setAttachedFiles);
            },
          },
          h('span', { className: 'jattach-ico' }, '📋'),
          h('span', { className: 'jattach-txt' },
            h('strong', null, 'Paste from clipboard'),
            h('small', null, 'Screenshot or copied text'))),
          h('button', {type:'button', role:'menuitem', className:'jattach-opt',
            onClick:()=>{
              setOpen(false);
              root.openJasminePlanner({
                trigger:wrapRef.current?.querySelector('.jattach-trigger'),
                snapshot:()=>handlers?.getSnapshot?.(),
                readVersion:()=>api('get-app-version'),
                display:{
                  get:()=>[reading.size||17,Number(!!reading.wide),Number(!!reading.dense)],
                  apply:([size,wide,dense])=>updateLayout({size,wide:!!wide,dense:!!dense})
                },
              });
            }
          },h('span',{className:'jattach-ico','aria-hidden':true},'☷'),
            h('span',{className:'jattach-txt'},h('strong',null,'Task Planner'),h('small',null,'Workflow और Recorder'))),
          h('button',{type:'button',role:'menuitem',className:'jattach-opt',onClick:()=>{
            setOpen(false);
            root.openLocalAI({trigger:wrapRef.current?.querySelector('.jattach-trigger'),snapshot:()=>handlers?.getSnapshot?.()});
          }},h('span',{className:'jattach-ico','aria-hidden':true},'◈'),
            h('span',{className:'jattach-txt'},h('strong',null,'Local AI'),h('small',null,'My PC · निजी पैनल'))),
          h('button',{type:'button',role:'menuitem',className:'jattach-opt j-guide-toggle',
            'aria-expanded':open==='guide',onClick:()=>setOpen(open==='guide'?true:'guide')},
            h('span',{className:'jattach-ico','aria-hidden':true},open==='guide'?'‹':'✦'),
            h('span',{className:'jattach-txt'},h('strong',null,'Guide Mode'),
              h('small',null,open==='guide'?'वापस':'सिर्फ़ दिखाएँ · कोई क्लिक नहीं'))),
          open==='guide' && guideTargets.map(([id,,label])=>h('button',{
            type:'button',role:'menuitem',className:'jattach-opt',key:id,'data-guide-option':id,
            onClick:()=>{setOpen(false);showJasmineGuide(id,wrapRef.current)}
          },label)),
          h('div', { className: 'jattach-tip' }, open==='guide'?'Windows में सिर्फ़ दिखाएँ · /guide "Calculator" "Seven" · सिर्फ़ तीर के लिए /guide pointer · हटाएँ /guide hide':'Drag & drop files here · Max 5 files (15 MB)')));
    }

    // One native modal for selected photos and retained chat images. Keep the
    // payload in its original chat and release the overlay when the file changes.
    function PhotoPreview({ file, thumbnailClass = '' }) {
      const [shown, show] = R.useState(null);
      const dialog = R.useRef(null);
      const button = R.useRef(null);
      const name = file.name || 'Image';
      const size = formatFileSize(file.size);
      const src = attachmentDataUrl(file);
      const active = shown === file;
      R.useLayoutEffect(() => {
        if (!active) {
          if (shown) show(null);
          return;
        }
        const box = dialog.current;
        const close = () => show(null);
        box.showModal();
        box.querySelector('button').focus({preventScroll:true});
        root.addEventListener('jasmine-reader-lock',close);
        return () => {
          root.removeEventListener('jasmine-reader-lock',close);
          if (box.open) box.close();
        };
      }, [active, shown]);
      function dismiss() {
        dialog.current?.close();
        show(null);
        button.current?.focus({preventScroll:true});
      }
      return h(R.Fragment, null,
        h('button', { type:'button', className:'jphoto-open', ref:button,
          'aria-haspopup':'dialog', 'aria-label':'Preview '+name, title:name,
          onClick:() => show(file) },
          h('img', {src, alt:name, className:thumbnailClass, loading:'lazy', decoding:'async'})),
        active && h('dialog', { className:'jlightbox', ref:dialog, 'aria-label':'Preview '+name,
          onCancel:e=>{e.preventDefault(); dismiss()},
          onClick:e=>{if(e.target===dialog.current)dismiss()},
          onKeyDown:e=>{
            if (e.key==='Tab' || (e.ctrlKey && e.key.toLowerCase()==='k')) e.preventDefault();
            e.stopPropagation();
          } },
          h('div', {className:'jlightbox-inner'},
            h('div', {className:'jlightbox-head'},
              h('span', {title:name}, name+(size?' · '+size:'')),
              h('button', {type:'button', className:'jlightbox-close',
                'aria-label':'Close preview', onClick:dismiss}, '×')),
            h('img', {src, alt:name}))));
    }

    function AttachmentStrip({ files = [], onRemove = null, onClearAll = null }) {
      if (!Array.isArray(files) || files.length === 0) return null;
      const hint = attachmentHint(files);

      return h('div', { className: 'jatt-strip-wrap', 'aria-label': 'Attachments ready to send' },
        h('div', { className: 'jatt-cards' }, files.map((file, idx) => {
          const info = classifyAttachment(file);
          const sizeStr = formatFileSize(file?.size);
          const src = info.isImage ? attachmentDataUrl(file) : '';
          if (info.isImage && src) {
            return h('div', { key: (file.name || 'img') + '-' + idx, className: 'jatt-img-card' },
              h(PhotoPreview, {file}),
              h('button', {
                type: 'button',
                className: 'jatt-rm',
                title: 'Remove ' + (file.name || 'image'),
                onClick: () => onRemove?.(idx),
              }, '×'));
          }
          return h('div', { key: (file.name || 'file') + '-' + idx, className: 'jatt-doc-card' },
            h('span', { className: 'jatt-badge jatt-' + info.kind }, info.badge),
            h('div', { className: 'jatt-doc-info' },
              h('span', { className: 'jatt-doc-name', title: file.name || 'File' }, file.name || 'File'),
              sizeStr && h('span', { className: 'jatt-doc-size' }, sizeStr)),
            h('button', {
              type: 'button',
              className: 'jatt-rm inline',
              title: 'Remove ' + (file.name || 'file'),
              onClick: () => onRemove?.(idx),
            }, '×'));
        })),
        h('div', { className: 'jatt-meta-row' },
          h('span', { className: 'jatt-count' }, `${files.length} / 5 files`),
          hint && h('span', { className: 'jatt-hint', role: 'status' }, hint),
          files.length > 1 && typeof onClearAll === 'function' && h('button', {
            type: 'button',
            className: 'jatt-clear',
            onClick: onClearAll,
          }, 'Clear all')));
    }

    return { useHistoryExit, floatingProps, visualProps, useVisualDraft, promptVisual, historyRows, useMessageResponder, panelProps, panelRefs, PanelHint, ReplyIdentity, ViewToggleButton, SendControl, ComposerToolbar, CodeBlock, StreamingStatus, ExportChatButton, AttachMenuButton, AttachmentStrip, PhotoPreview, MessageActionBar, EmptyStarter };
  }

  const exported = {
    VIEW_MODE_KEY,
    WEB_SEARCH_KEY,
    THINKING_LEVELS,
    DEFAULT_MODELS,
    STARTER_PROMPTS,
    getState: () => state,
    showError,
    getInitialChatViewExpanded,
    persistChatViewExpanded,
    registerHandlers,
    refreshModels, sendBlocked, useGeminiSettings,
    selectModel,
    selectThinking,
    toggleWebSearch,
    openExternalUrl,
    sendSilentText,
    stopGenerating,
    regenerateMessage,
    beginEditMessage,
    updateEditDraft,
    cancelEditMessage,
    submitEditMessage,
    copyMessage,
    toggleReadAloud,
    stopReadAloud,
    getMessageText,
    formatReply,
    displaySteps,
    panelWidths,
    observeReadingPosition,
    extractReactText,
    formatChatMarkdown,
    exportChatAsMarkdown,
    formatFileSize,
    classifyAttachment,
    pickFilesWithOptions,
    pasteFromClipboard,
    handleDroppedFiles,
    attachmentHint,
    createComponents,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.JasmineChatWorkspace = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
