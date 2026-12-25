'use strict';
(function (root) {
  const INTERNAL_PREFIX_RE = /^\s*\[(SYSTEM_INIT_FETCH|JASMINE_AWARENESS|VISUAL HUB|SYSTEM)\b/i;
  const NEXT_STEP_RE = /(?:next\s*step|todo|to-do|pending|follow[- ]?up|baaki|baki|aage\s+karna|baad\s+mein|karna\s+hai|अगला\s*कदम|बाकी|करना\s*है|आगे\s*करेंगे|बाद\s*में)/i;
  const DECISION_RE = /(?:decided|final(?:ly)?|confirmed|approved|solution|answer|faisla|pakka|final\s+kar|तय\s+हुआ|निर्णय|सही\s+उत्तर|पक्का)/i;
  const BINARY_EXT_RE = /\.(pdf|png|jpe?g|webp|gif|bmp|ico|mp3|mp4|wav|m4a|zip|rar|7z|exe|dll|docx?|xlsx?|pptx?)$/i;

  function cleanOneLine(text, maxLen = 110) {
    const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return '';
    return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
  }

  function rawMessageText(m) {
    if (root.JasmineChatWorkspace?.getMessageText) return root.JasmineChatWorkspace.getMessageText(m);
    if (!m || typeof m !== 'object') return '';
    if (typeof m.text === 'string' && m.text.trim()) return m.text;
    if (typeof m.content === 'string' && m.content.trim()) return m.content;
    if (Array.isArray(m.steps)) {
      const resp = m.steps
        .filter((s) => s && !s.isHidden && s.type === 'response' && typeof s.content === 'string' && s.content.trim())
        .map((s) => s.content.trim())
        .join(' ');
      if (resp) return resp;
    }
    return '';
  }

  /**
   * Return verified, non-hidden, non-streaming, non-system visible messages of a single chat.
   */
  function getVisibleMessages(chat) {
    if (!chat || !Array.isArray(chat.messages) || chat.messages.length === 0) return [];
    const out = [];
    for (let i = 0; i < chat.messages.length; i += 1) {
      const m = chat.messages[i];
      if (!m || typeof m !== 'object' || m.isHidden || m.isStreaming || m.isError || m.incomplete) continue;
      const text = rawMessageText(m).trim();
      if (!text || INTERNAL_PREFIX_RE.test(text)) continue;
      const role = m.role === 'user' || m.sender === 'user' ? 'user' : 'assistant';
      const id = typeof m.id === 'string' && m.id.trim() ? m.id : `idx-${i}`;
      out.push({ id, role, text, timestamp: m.timestamp || 0 });
    }
    return out;
  }

  /**
   * Feature 1: "हम कहाँ रुके थे?" (Where We Left Off)
   * Pure deterministic extraction strictly from verified messages in the active chat.
   * Never fabricates completed tasks or unverified claims. Hidden when locked.
   */
  function buildWhereWeLeftOff(chat, { locked = false } = {}) {
    if (locked || !chat || typeof chat !== 'object' || !chat.id) return null;
    const visible = getVisibleMessages(chat);
    if (visible.length === 0) return null;

    const items = [];
    const usedIds = new Set();

    // 1. Last verified user question/prompt
    let lastUserIdx = -1;
    for (let i = visible.length - 1; i >= 0; i -= 1) {
      if (visible[i].role === 'user') {
        lastUserIdx = i;
        break;
      }
    }
    const lastMsg = visible[visible.length - 1];
    if (lastUserIdx !== -1) {
      const u = visible[lastUserIdx];
      const unanswered = lastUserIdx === visible.length - 1;
      items.push({
        kind: unanswered ? 'open_question' : 'last_question',
        label: unanswered ? 'अधूरा सवाल (जवाब बाकी)' : 'आखिरी सवाल',
        text: cleanOneLine(u.text, 92),
        messageId: u.id,
      });
      usedIds.add(u.id);
    }

    // 2. Last verified assistant reply / decision
    let lastAiIdx = -1;
    for (let i = visible.length - 1; i >= 0; i -= 1) {
      if (visible[i].role === 'assistant') {
        lastAiIdx = i;
        break;
      }
    }
    if (lastAiIdx !== -1) {
      const a = visible[lastAiIdx];
      const sentences = a.text.split(/(?<=[.!?।])\s+/).map((s) => s.trim()).filter(Boolean);
      const decisionLine = sentences.find((s) => DECISION_RE.test(s));
      items.push({
        kind: decisionLine ? 'decision' : 'last_reply',
        label: decisionLine ? 'आखिरी निर्णय / जवाब' : 'आखिरी जवाब',
        text: cleanOneLine(decisionLine || a.text, 96),
        messageId: a.id,
      });
      usedIds.add(a.id);
    }

    // 3. Explicit next-step cue ONLY if truly present in recent verified messages (never fabricated)
    const windowStart = Math.max(0, visible.length - 6);
    for (let i = visible.length - 1; i >= windowStart; i -= 1) {
      const m = visible[i];
      if (!NEXT_STEP_RE.test(m.text)) continue;
      const lines = m.text.split(/\n|(?<=[.!?।])\s+/).map((s) => s.trim()).filter(Boolean);
      const matchLine = lines.find((s) => NEXT_STEP_RE.test(s)) || m.text;
      // Avoid duplicating identical text already shown for the same message
      const cleaned = cleanOneLine(matchLine, 92);
      const dup = items.some((it) => it.messageId === m.id && it.text === cleaned);
      if (!dup) {
        items.push({
          kind: 'next_step',
          label: 'अगला काम',
          text: cleaned,
          messageId: m.id,
        });
        break;
      }
    }

    if (items.length === 0) return null;
    return {
      chatId: chat.id,
      messageCount: visible.length,
      lastTimestamp: lastMsg.timestamp || chat.updatedAt || chat.timestamp || 0,
      items,
    };
  }

  /**
   * Classify a project reference file truthfully so UI never implies a binary/PDF
   * was read in full when only its filename is sent in project context.
   */
  function classifyProjectFile(file, statusRow) {
    const name = String(file?.name || 'unnamed');
    const st = String(statusRow?.status || '').toLowerCase();
    if (st) {
      if (st.includes('missing') || st.includes('unavailable') || st.includes('error')) {
        return { id: file.id, name, mode: 'missing', label: `${name} (unavailable)` };
      }
      if (st.includes('name only') || st.includes('binary') || st.includes('too large') || st.includes('over')) {
        return { id: file.id, name, mode: 'name-only', label: `${name} (name only)` };
      }
      if (st.includes('excerpt') || st.includes('text') || st.includes('included') || st.includes('read')) {
        return { id: file.id, name, mode: 'excerpt', label: `${name} (UTF-8 excerpt)` };
      }
    }
    const size = Number(file?.size) || 0;
    if (BINARY_EXT_RE.test(name) || size > 256 * 1024) {
      return { id: file.id, name, mode: 'name-only', label: `${name} (name only)` };
    }
    return { id: file.id, name, mode: 'excerpt', label: `${name} (UTF-8 excerpt)` };
  }

  /**
   * Feature 2: "भेजने से पहले संदर्भ दिखाएँ" (Pre-Send Context Indicator)
   * Truthfully reports active chat, linked project, custom instructions, and exact
   * reference file availability (text excerpt vs name-only). Hidden when locked.
   */
  function buildPreSendContext({ chat = null, project = null, fileStatus = null, locked = false } = {}) {
    if (locked || !chat || typeof chat !== 'object' || !chat.id) return null;
    const visibleCount = getVisibleMessages(chat).length;
    const isDraft = Boolean(chat._unsavedDraft && visibleCount === 0);
    const chatTitle = cleanOneLine(chat.title || (isDraft ? 'New Chat (Draft)' : 'Untitled Chat'), 44);

    const instructionsText = project && typeof project.instructions === 'string' ? project.instructions.trim() : '';
    const hasInstructions = Boolean(instructionsText);
    const instructionChars = Math.min(12000, instructionsText.length);

    const statusById = new Map(
      (Array.isArray(fileStatus) ? fileStatus : [])
        .filter((s) => s && s.id)
        .map((s) => [s.id, s])
    );
    const rawFiles = Array.isArray(project?.files) ? project.files : [];
    const details = rawFiles.map((f) => classifyProjectFile(f, statusById.get(f.id)));
    const textReadyCount = details.filter((d) => d.mode === 'excerpt').length;
    const nameOnlyCount = details.filter((d) => d.mode === 'name-only').length;
    const missingCount = details.filter((d) => d.mode === 'missing').length;

    const parts = [];
    if (project?.name) {
      parts.push(`Project: ${cleanOneLine(project.name, 26)}`);
    } else {
      parts.push(isDraft ? 'Draft chat' : `Chat: ${cleanOneLine(chatTitle, 26)}`);
    }
    if (hasInstructions) parts.push('Instructions ✓');
    if (textReadyCount > 0) parts.push(`${textReadyCount} text excerpt${textReadyCount > 1 ? 's' : ''}`);
    if (nameOnlyCount > 0) parts.push(`${nameOnlyCount} name-only`);
    if (missingCount > 0) parts.push(`${missingCount} missing`);
    if (!project?.name && visibleCount > 0) {
      parts.push(`${visibleCount} msg${visibleCount > 1 ? 's' : ''}`);
    }

    return {
      chatId: chat.id,
      chatTitle,
      isDraft,
      visibleCount,
      projectId: project?.id || null,
      projectName: project?.name || '',
      projectColor: project?.color || '',
      hasInstructions,
      instructionChars,
      textReadyCount,
      nameOnlyCount,
      missingCount,
      details,
      summary: parts.join(' · '),
    };
  }

  /**
   * Scroll smoothly to an exact message bubble rendered with `data-jasmine-msg-id`.
   */
  function jumpToMessage(messageId, doc = typeof document !== 'undefined' ? document : null) {
    if (!messageId || !doc || typeof doc.querySelectorAll !== 'function') return false;
    const nodes = doc.querySelectorAll('[data-jasmine-msg-id]');
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      if (el.getAttribute('data-jasmine-msg-id') === String(messageId)) {
        el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        el.classList?.remove('jmsg-jump-highlight');
        void el.offsetWidth;
        el.classList?.add('jmsg-jump-highlight');
        if (typeof setTimeout === 'function') {
          setTimeout(() => el.classList?.remove('jmsg-jump-highlight'), 1800);
        }
        return true;
      }
    }
    return false;
  }

  const DRAFT_STORAGE_KEY = 'jasmine_composer_drafts_v1';
  const DRAFT_MAX_ENTRIES = 20;
  const DRAFT_MAX_CHARS = 8000;
  const DRAFT_TTL_MS = 7 * 86400 * 1000;

  function parseTimestampMs(v) {
    if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : 0;
    if (typeof v === 'string' && v.trim()) {
      const asNum = Number(v);
      if (Number.isFinite(asNum) && asNum > 0) return asNum;
      const parsed = Date.parse(v);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
    return 0;
  }

  // Keep at most two date formatters per renderer, never message contents.
  const dividerFormats = Object.create(null);

  /**
   * UI-only local date divider label for multi-day chats (never saved or sent to model).
   */
  function formatChatDateDivider(ts, nowMs = Date.now()) {
    const ms = parseTimestampMs(ts);
    if (!ms) return null;
    const d = new Date(ms);
    if (!Number.isFinite(d.getTime())) return null;
    const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    const today = new Date(nowMs);
    today.setHours(0, 0, 0, 0);
    const todayStart = today.getTime();
    const yesterdayStart = todayStart - 86400000;

    const msgDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    let label;
    if (msgDay === todayStart) {
      label = 'Today';
    } else if (msgDay === yesterdayStart) {
      label = 'Yesterday';
    } else {
      const opts = d.getFullYear() === today.getFullYear()
        ? { month: 'short', day: 'numeric' }
        : { month: 'short', day: 'numeric', year: 'numeric' };
      try {
        const key = opts.year ? 'full' : 'short';
        dividerFormats[key] ??= new Intl.DateTimeFormat([], opts);
        label = dividerFormats[key].format(d);
      } catch {
        label = dayKey;
      }
    }
    return { dayKey, label };
  }

  function readDraftMap(storage, nowMs) {
    if (!storage || typeof storage.getItem !== 'function') return {};
    try {
      const raw = storage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const clean = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (!k || !v || typeof v !== 'object' || typeof v.text !== 'string' || !v.text.trim()) continue;
        const updatedAt = parseTimestampMs(v.updatedAt);
        if (updatedAt && nowMs - updatedAt > DRAFT_TTL_MS) continue;
        clean[k] = { text: v.text.slice(0, DRAFT_MAX_CHARS), updatedAt: updatedAt || nowMs };
      }
      return clean;
    } catch {
      return {};
    }
  }

  function writeDraftMap(storage, map) {
    if (!storage || typeof storage.setItem !== 'function') return false;
    try {
      const entries = Object.entries(map)
        .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
        .slice(0, DRAFT_MAX_ENTRIES);
      if (entries.length === 0) {
        storage.removeItem?.(DRAFT_STORAGE_KEY);
      } else {
        storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
      }
      return true;
    } catch {
      return false;
    }
  }

  function saveDraft(chatId, text, { locked = false, storage = typeof localStorage !== 'undefined' ? localStorage : null, nowMs = Date.now() } = {}) {
    if (locked || typeof chatId !== 'string' || !chatId.trim()) return false;
    const map = readDraftMap(storage, nowMs);
    const val = typeof text === 'string' ? text : '';
    if (!val.trim()) {
      if (!(chatId in map)) return true;
      delete map[chatId];
      return writeDraftMap(storage, map);
    }
    map[chatId] = { text: val.slice(0, DRAFT_MAX_CHARS), updatedAt: nowMs };
    return writeDraftMap(storage, map);
  }

  function loadDraft(chatId, { locked = false, storage = typeof localStorage !== 'undefined' ? localStorage : null, nowMs = Date.now() } = {}) {
    if (locked || typeof chatId !== 'string' || !chatId.trim()) return '';
    const map = readDraftMap(storage, nowMs);
    return map[chatId]?.text || '';
  }

  function clearDraft(chatId, { storage = typeof localStorage !== 'undefined' ? localStorage : null, nowMs = Date.now() } = {}) {
    if (typeof chatId !== 'string' || !chatId.trim()) return false;
    const map = readDraftMap(storage, nowMs);
    if (!(chatId in map)) return true;
    delete map[chatId];
    return writeDraftMap(storage, map);
  }

  // Local policy only. A display cue is a restriction, never a capability.
  const displayCue=/(?:^|[^\p{L}\p{M}\p{N}_])(?:(?:sirf|sirph|bas|keval|siraf|सिर्फ़?|केवल|बस|only|just)\s+(?:dekho|dekhna|dikha(?:o|na|iye| do)|दिखा(?:ओ|ना|एँ| दो|इए)|देखो|देखना|show|point|highlight|look)|(?:point|highlight|पॉइंट|पॉइन्ट|प्वाइंट|हाइलाइट)\s+(?:karo|kar do|karna|करो|करें|करना|कर दो)|(?:show|point|highlight)[ -]only|(?:point (?:to|at|out)|show me where|where (?:is|are) .{1,150} (?:in|on) .{1,150}|(?:mein|में|me) .{1,150} (?:kahan|kaha|कहाँ|कहां) (?:hai|है)|where (?:is|are).{0,75}(?:button|control|icon)|highlight (?:the )?.{0,70}(?:button|control|icon))|(?:do not|don['’]?t|never|no|without|bina|बिना|मत)\s+(?:click(?:ing)?|tap(?:ping)?|press(?:ing)?|क्लिक|दबा|दबाए|दबाना|टैप)|(?:click|tap|press|dabana|dabao|क्लिक|दबाना|दबाओ|टैप)\s+(?:mat|nahi|nahin|na|मत|नहीं|न)|(?:button|control|बटन|कंट्रोल).{0,60}(?:kaha[n]? hai|कहाँ है|कहां है|dikh[aā]o|दिखाओ)|(?:show|dikhao|दिखाओ)\s+(?:me\s+)?(?:the\s+)?.{0,65}(?:button|control|बटन|कंट्रोल)|(?:show|dikhao|दिखाओ)\s+(?:me\s+)?(?:calculator|कैलकुलेटर)\s+\S+|(?:do not|don['’]?t|never|no|without|बिना|bina)[ -]+(?:touch(?:ing)?|interact(?:ing|ion)?|control(?:ling)?|chang(?:e|ing)|mov(?:e|ing)|operat(?:e|ing)|doing anything|do anything|tak(?:e|ing) (?:any )?action|actions?|clicks?|input|छुए|छूना|छूए|दबाए)|(?:मत|न|mat|nahi|na)\s+(?:छूना|छुओ|छुएँ|छूएं|छेड़ना|छेड़ो|दबाना|दबाओ|touch|chhuo|chuna|chhuna|chhedna|badalna|hilana)|(?:touch|chhuo|chuna|chhuna|छूना|छुओ|छू|छेड़ना|छेड़ो|छेड़|बदलना|हिलाना|दबा|दबाएं|दबाएँ|दबाइए|क्लिक करना)\s+(?:mat|nahi|na|मत|नहीं|न)|(?:कुछ भी|कुछ|कोई कार्रवाई|कोई एक्शन|kuch bhi|kuch|koi action)\s+(?:भी )?(?:नहीं|मत|न|nahi|mat|na)|(?:sirf|सिर्फ़?|केवल|only|just)\s+.{1,65}\s+(?:dikhao|दिखाओ|दिखाना|दिखाइए|दिखा दो)|(?:tell me where|where (?:can i|do i) find).{0,70}(?:button|icon|control)|(?:कहाँ|कहां|kahan|kaha)\s+(?:है|hai)\s+(?:बटन|button)|no[- ]interaction|read[- ]only (?:guide|mode|request)|look[- ]only)(?=$|[^\p{L}\p{M}\p{N}_])/iu;
  const unclearTarget=/^(?:(?:please |jasmine )?(?:open|launch|click|focus|switch to|press|select|move to) .{1,96} (?:or|ya|या) .{1,96}|.{1,96} (?:or|ya|या) .{1,96} (?:kholo|karo|खोलो|करो|दबाओ)|(?:click|tap|press)(?: it| this| that| there)?|(?:click|क्लिक) (?:karo|करो)|(?:open|click|press) (?:this|that|it|there)(?: one| button)?|(?:wahan|wahaan|yahan|वहाँ|वहां|यहाँ|यहां|इस पर|उस पर) (?:pe |पर )?(?:click|क्लिक|tap|टैप)(?: karo| करो| कर दो| करिए| करें)?|(?:इसे|उसे|isko|usko) (?:खोलो|kholo))[.!?।]?$/iu;
  function guideOnly(value) {
    if (typeof value!=='string') return false;
    const s=value.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'').replace(/\s+/g,' ').trim();
    return /^(?:(?:please|jasmine)[ ,]+)?\/guide(?:\s|$)/iu.test(s) || displayCue.test(s) || unclearTarget.test(s);
  }

  function speechKey(text) {
    if(typeof text!=='string'||text.length>4000||/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(text))return '';
    return text.normalize('NFC').trim().replace(/\s+/g,' ').replace(/[.!?।]$/u,'').trim();
  }
  function stopSpeech(text) {
    return /^(?:(?:jasmine|जैस्मिन|please)\s+)?(?:stop|pause|cancel|ruk(?:o)?|ruk jao|band karo|roko|रुक(?:ो)?|रुक जाओ|रोको|बंद करो|स्टॉप)(?:\s+(?:now|please|the task|the work|it|करो|अभी))?$/iu.test(speechKey(text));
  }
  function actionSpeech(text) {
    const key=speechKey(text);
    if (!key || guideOnly(key) || stopSpeech(key) ||
        /(?:^|\s)(?:not|never|don['’]?t|mat|nahi|nahin|मत|नहीं|either|or|या|shayad|maybe|perhaps|if|whether)(?=\s|$)/iu.test(key)) return false;
    return /^(?:(?:jasmine|please|can you|could you|would you|kindly)[, ]+)*(?:open|launch|move|start|close|switch|find|search|read|write|type|save|copy|paste|create|make|rename|add|set|change|edit|update|draft|run|play|pause|stop|resume|continue|retry|send|delete|remove|download|install|check|go|scroll|select|turn|take|show|draw|generate|look|remember|remind|schedule|list|summarize|export|convert|organize|print)\s+\S/iu.test(key) ||
      /\s(?:kholo|khol do|chalao|banao|likho|karo|kar do|kijiye|dikhao|bhejo|dhundo|hatao|खोलो|खोल दो|खोलिए|बनाओ|चलाओ|लिखो|करो|कर दो|कीजिए|भेजो|खोजो|दिखाओ|हटाओ)$/iu.test(key);
  }

  // Scope each proposal to the current user instruction. Never infer an
  // instruction from a generated task, restored history, or a previous call.
  const passiveTools=new Set(['agent_task_status','query_user_profile','query_recent_chat','recall','web_search','ask_user']);
  function allowsClassic(text,call){
    const key=speechKey(text),name=call?.name,args=call?.args;
    if(!key || guideOnly(key) || stopSpeech(key) || !args || typeof args!=='object'||Array.isArray(args))return false;
    if(passiveTools.has(name))return true;
    if(!actionSpeech(key))return false;
    if(name==='agent_task'||name==='agent_task_update'){
      const task=name==='agent_task'?args.task:args.instruction??args.task;
      return speechKey(task)===key && !guideOnly(task);
    }
    const domains={
      play_media:/\bplay\b|चलाओ/iu,play_youtube_video:/youtube|यूट्यूब/iu,
      media_control:/\b(?:music|playback|song|video|media|volume)\b|गाना|संगीत|आवाज़/iu,
      manage_notes:/\bnotes?\b|नोट/iu,manage_tasks:/\b(?:tasks?|reminders?)\b|रिमाइंडर/iu,
      remember:/\bremember\b|याद/iu,follow_up:/\bremind\b|रिमाइंडर/iu,
      clipboard_read:/clipboard|क्लिपबोर्ड/iu,clipboard_write:/clipboard|क्लिपबोर्ड/iu,
      take_screenshot:/screenshot|स्क्रीनशॉट/iu,look_at_camera:/camera|कैमरा/iu,
      generate_diagram:/diagram|डायग्राम/iu,draw_live_diagram:/draw|diagram|बनाओ/iu,
      show_visual:/visual|diagram|image|चित्र/iu,open_info_panel:/panel|पैनल/iu,close_panel:/panel|पैनल/iu,
      load_skill:/skill|स्किल/iu,update_user_profile:/profile|प्रोफाइल/iu,
      end_session:/session|call|कॉल/iu,manage_owner_voice:/voice|आवाज़/iu,
      enroll_owner_voice:/voice|आवाज़/iu,send_notification:/notification|सूचना/iu,
      memory:/memory|remember|याद/iu,today_headline_print_tool:/print|प्रिंट/iu
    };
    if(!Object.hasOwn(domains,name)||!domains[name].test(key))return false;
    // Reject conflicting or invented parameters, including nested proposals.
    return Object.values(args).every(v=>v==null ||
      (typeof v==='string' && !guideOnly(v) && key.toLowerCase().includes(v.trim().toLowerCase())) ||
      (typeof v==='number' && key.split(/\s+/).includes(String(v))));
  }

  const exported = {
    guideOnly, speechKey, stopSpeech, actionSpeech, allowsClassic,
    getVisibleMessages,
    buildWhereWeLeftOff,
    buildPreSendContext,
    classifyProjectFile,
    jumpToMessage,
    formatChatDateDivider,
    saveDraft,
    loadDraft,
    clearDraft,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.JasmineChatContext = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
