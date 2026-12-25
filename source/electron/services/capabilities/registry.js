'use strict';

/**
 * #53 Live Capability Registry
 *
 * Host-owned, strictly read-only inventory of:
 *   1) Built-in capability groups (Voice, Desktop Silent Text & Uploads, Memory,
 *      Mobile Bridge, Screen Control, Document Tools, Jasmine Studio, Health & Backup,
 *      Custom Skills Engine)
 *   2) Active registered session tools (filtered per caller device/session)
 *   3) Installed custom skills (via zero-write `SkillsLibrary.snapshotReadOnly()`)
 *
 * Guarantees:
 *   - ZERO side effects on read: no disk writes, no folder creation, no migrations,
 *     no network calls, no mic/screen probes, no service starts, no skill execution.
 *   - Strict privacy: strips absolute paths, keys, raw stack traces, and SKILL.md bodies.
 *   - Monotonic generation & event-driven invalidation: rejects stale / cross-session results.
 *   - Deterministic local intent matching & Hindi/Hinglish/English formatting with 0 cloud cost.
 */

const VALID_STATUSES = new Set([
  'ready',
  'off',
  'unavailable',
  'needs_setup',
  'needs_permission',
  'busy',
  'unknown',
]);

const SENSITIVE_PATTERN = /(?:[A-Za-z]:\\[^\s"'`<>|]+|\/(?:Users|home|var|etc|tmp|private)\/[^\s"'`<>|]+|AIza[\w-]{20,}|(?:ghp_|sk-[A-Za-z0-9_-]{12,}|xoxb-|github_pat_)[\w-]+|-----BEGIN [A-Z ]+PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,})/g;

function sanitizeText(value, maxLen = 180) {
  if (value === null || value === undefined) return '';
  let str = String(value).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!str) return '';
  str = str.replace(SENSITIVE_PATTERN, '[redacted]');
  if (str.length > maxLen) str = `${str.slice(0, maxLen - 1).trimEnd()}…`;
  return str;
}

function normalizeStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  return VALID_STATUSES.has(s) ? s : 'unknown';
}

function normalizeBoolOrUnknown(val) {
  if (val === true) return true;
  if (val === false) return false;
  return 'unknown';
}

function withTimeout(promiseOrFn, timeoutMs) {
  const ms = Math.max(50, Number(timeoutMs) || 1500);
  let timer = null;
  const work = Promise.resolve().then(() => (typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn));
  const race = Promise.race([
    work,
    new Promise((_resolve, reject) => {
      timer = setTimeout(() => {
        const err = new Error('provider_timeout');
        err.code = 'PROVIDER_TIMEOUT';
        reject(err);
      }, ms);
      if (timer && typeof timer.unref === 'function') timer.unref();
    }),
  ]);
  return race.finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function makeRecord(raw) {
  const aliases = Array.isArray(raw.aliases)
    ? [...new Set(raw.aliases.map((a) => sanitizeText(a, 60)).filter(Boolean))].slice(0, 8)
    : [];
  return {
    id: sanitizeText(raw.id, 96),
    kind: ['builtin', 'tool', 'skill'].includes(raw.kind) ? raw.kind : 'builtin',
    label: sanitizeText(raw.label || raw.id, 80),
    labelHi: sanitizeText(raw.labelHi || raw.label || raw.id, 80),
    aliases,
    description: sanitizeText(raw.description || '', 180),
    example: sanitizeText(raw.example || '', 120),
    helpLocation: sanitizeText(raw.helpLocation || '', 80),
    installed: normalizeBoolOrUnknown(raw.installed),
    enabled: normalizeBoolOrUnknown(raw.enabled),
    usable: normalizeBoolOrUnknown(raw.usable),
    registered: normalizeBoolOrUnknown(raw.registered),
    version: raw.version ? sanitizeText(raw.version, 32) : 'unknown',
    device: ['desktop', 'mobile', 'both'].includes(raw.device) ? raw.device : 'desktop',
    sessionScope: sanitizeText(raw.sessionScope || 'desktop', 40),
    source: ['builtin', 'session', 'custom_skill', 'personal_plugin'].includes(raw.source) ? raw.source : 'builtin',
    status: normalizeStatus(raw.status),
    reasonCode: sanitizeText(raw.reasonCode || 'ok', 60),
    reasonText: sanitizeText(raw.reasonText || '', 180),
    nextStep: sanitizeText(raw.nextStep || '', 160),
    requiredPermissions: Array.isArray(raw.requiredPermissions)
      ? raw.requiredPermissions.map((p) => sanitizeText(p, 48)).filter(Boolean).slice(0, 6)
      : [],
    confirmation: sanitizeText(raw.confirmation || 'none', 48),
    canToggle: raw.canToggle === true,
    toggleReason: sanitizeText(raw.toggleReason || '', 140),
    checkedAt: Number(raw.checkedAt) || Date.now(),
    generation: Number(raw.generation) || 0,
  };
}

// ── Deterministic Read-Only Capability Intent Matcher ──────────────────────

const NEGATION_OR_MUTATION_RE = /(?:मत\s*कर|बंद\s*मत|रोको\s*मत|रुकना\s*मत|रुको\s*मत|stop\s*mat|band\s*mat|yaad\s*rakh|याद\s*रखो|याद\s*रखना|remember\s+this|save\s+this|enable\s+kar|disable\s+kar|chalu\s+kar\s+do|band\s+kar\s+do|turn\s+on|turn\s+off|toggle\s+)/i;
const STOP_COMMAND_RE = /^(?:jasmine|जैस्मिन|जास्मीन)?[\s,।]*(?:stop|pause|ruk\s*jao|रुको|रुक\s*जाओ|माउस\s*रोक|बस\s*रुको)[\s!?.।]*$/i;

const OVERVIEW_RE = /(?:(?:tum|aap|jasmine|तुम|आप|जैस्मिन)\s+(?:abhi\s+)?(?:kya\s+kya|kya|कौन[\s-]*से|क्या[\s-]*क्या|क्या)\s+(?:kar\s+sakti|kar\s+sakte|कर\s+सकती|कर\s+सकते)|what\s+can\s+you\s+do|your\s+capabilities|live\s+capabilities|features\s*(?:and|&)?\s*status|क्षमता(?:एँ|एं)?\s*(?:बताओ|क्या|दिखाओ)|क्या[\s-]*क्या\s+सुविधा(?:एँ|एं)?\s+(?:हैं|चालू|उपलब्ध))/i;
const SKILLS_OFF_RE = /(?:(?:kaun|konsi|kaun[\s-]*kaun[\s-]*si|कौन[\s-]*कौन[\s-]*सी|कौन[\s-]*सी|which)\s+(?:custom\s+)?skills?\s+(?:band|off|disabled|बंद)\s*(?:hain|hai|हैं|है)?|(?:band|disabled|off)\s+(?:custom\s+)?skills?\s*(?:kaun|batao|list|दिखाओ|बताओ))/i;
const SKILLS_ALL_RE = /(?:(?:kaun|konsi|kaun[\s-]*kaun[\s-]*si|कौन[\s-]*सी|which|list|show)\s+(?:custom\s+)?skills?\s*(?:hain|hai|installed|available|ready|chalu|चालू|हैं|बताओ|दिखाओ)?|skills?\s+ka\s+status|स्किल(?:्स)?\s+का\s+स्टेटस)/i;
const MOBILE_BRIDGE_RE = /(?:mobile\s*bridge|मोबाइल\s*ब्रिज|phone\s+remote|फोन\s+कनेक्ट).*(?:chalu|chal|on|off|status|connected|चालू|बंद|जुड़ा|कनेक्ट|स्टेटस|है|\?)|^(?:is\s+)?mobile\s*bridge\s+(?:on|enabled|running|connected|ready)/i;
const SCREEN_STATUS_RE = /(?:(?:kya\s+tum|क्या\s+तुम|can\s+you|are\s+you\s+able\s+to)\s+(?:meri\s+|मेरी\s+|my\s+)?(?:screen\s+dekh|स्क्रीन\s+देख|see\s+(?:my\s+)?screen|control\s+(?:my\s+)?screen)|screen\s+(?:control|watch)\s+(?:ka\s+)?status|स्क्रीन\s+(?:कंट्रोल|वॉच)\s+(?:चालू|बंद|स्टेटस))/i;
const MEMORY_STATUS_RE = /(?:memory\s+(?:ka\s+)?status|मेमोरी\s+(?:का\s+)?(?:स्टेटस|स्थिति)|is\s+memory\s+(?:on|paused|ready|enabled)|क्या\s+मेमोरी\s+(?:चालू|बंद|पॉज़))/i;
const PRIVACY_STATUS_RE = /(?:privacy\s*shield|प्राइवेसी\s*शील्ड|permissions?\s+(?:ka\s+|का\s+)?(?:status|स्टेटस)|अनुमति(?:यों|यां)?\s+(?:का\s+)?(?:स्टेटस|स्थिति))/i;
const ACTIONS_STATUS_RE = /(?:action\s*history|एक्शन\s*हिस्ट्री|emergency\s*stop\s+(?:ka\s+|का\s+)?status|क्या\s+क्या\s+काम\s+हुआ|काम\s+का\s+हिसाब)/i;
const PREVIEW_UNDO_RE = /(?:preview\s*mode|प्रीव्यू\s*मोड|universal\s*undo|यूनिवर्सल\s*अंडू|kya\s+undo\s+kar\s+sakt|क्या\s+वापस\s+हो\s+सकता|undo\s+(?:ka\s+|का\s+)?status)/i;
const SANDBOX_TEST_RE = /(?:sandbox|सैंडबॉक्स|automatic\s*testing|ऑटोमैटिक\s*टेस्टिंग|test\s*mode\s+(?:ka\s+|का\s+)?status)/i;
const UPDATE_MGR_RE = /(?:update\s*manager|अपडेट\s*मैनेजर|installed\s+vs\s+test|update\s+(?:ka\s+|का\s+)?status|rollback\s+path)/i;
const SKYDIVE_RE = /(?:skydive|स्काई\s*डाइव|स्काईडाइव|guide\s*mode\s+(?:ka\s+|का\s+)?status)/i;
const VERSION_RE = /(?:jasmine\s+(?:ka\s+|का\s+)?(?:version|वर्ज़न|वर्जन)|what\s+version\s+(?:is|of)\s+jasmine|current\s+app\s+version|तुम्हारा\s+वर्ज़न\s+क्या)/i;
const SKILL_SINGLE_RE = /(?:skill\s+["'`]?([a-z0-9\u0900-\u097F_-]{2,64})["'`]?\s+(?:abhi\s+)?(?:chalu|band|on|off|enabled|disabled|ready|status|चालू|बंद)|["'`]?([a-z0-9\u0900-\u097F_-]{2,64})["'`]?\s+(?:skill|स्किल)\s+(?:abhi\s+|अभी\s+)?(?:chalu|band|on|off|enabled|disabled|ready|status|चालू|बंद))/i;

function detectLanguage(text) {
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/\b(?:kya|abhi|tum|kaun|batao|chalu|band|hain|hai|mera|meri|kar|sakti)\b/i.test(text)) return 'hinglish';
  return 'en';
}

/**
 * Matches strictly read-only capability questions.
 * Returns null for ordinary chat, stop commands, negations, or mutation requests.
 */
function matchCapabilityIntent(rawText) {
  const text = String(rawText || '').trim();
  if (!text || text.length > 260) return null;
  if (STOP_COMMAND_RE.test(text)) return null;
  if (NEGATION_OR_MUTATION_RE.test(text)) return null;
  const lang = detectLanguage(text);

  if (VERSION_RE.test(text)) return { type: 'version', lang };
  if (SKILLS_OFF_RE.test(text)) return { type: 'skills_off', lang };
  const singleMatch = text.match(SKILL_SINGLE_RE);
  if (singleMatch) {
    const query = String(singleMatch[1] || singleMatch[2] || '').trim();
    if (query && !/^(?:kaun|which|custom|my|meri|all|sab|यह|ये|this|that)$/i.test(query)) {
      return { type: 'skill_single', query, lang };
    }
  }
  if (MOBILE_BRIDGE_RE.test(text)) return { type: 'mobile_bridge', lang };
  if (SCREEN_STATUS_RE.test(text)) return { type: 'screen', lang };
  if (MEMORY_STATUS_RE.test(text)) return { type: 'memory', lang };
  if (PRIVACY_STATUS_RE.test(text)) return { type: 'privacy', lang };
  if (ACTIONS_STATUS_RE.test(text)) return { type: 'actions', lang };
  if (PREVIEW_UNDO_RE.test(text)) return { type: 'preview_undo', lang };
  if (SANDBOX_TEST_RE.test(text)) return { type: 'sandbox_testing', lang };
  if (/^(?:(?:show|open|list|my)\s+)?(?:tool manager|personal plugin store|plugins?|टूल मैनेजर|प्लगइन)(?:\s+(?:status|dikhao|batao|दिखाओ|बताओ))?[?.!]*$/i.test(text)) return { type: 'plugins', lang };
  if (UPDATE_MGR_RE.test(text)) return { type: 'update_manager', lang };
  if (SKYDIVE_RE.test(text)) return { type: 'skydive', lang };
  if (SKILLS_ALL_RE.test(text)) return { type: 'skills_all', lang };
  if (OVERVIEW_RE.test(text)) return { type: 'overview', lang };
  return null;
}

function statusLabelHi(status) {
  switch (status) {
    case 'ready': return 'तैयार (Ready)';
    case 'off': return 'बंद (Off)';
    case 'unavailable': return 'उपलब्ध नहीं (Unavailable)';
    case 'needs_setup': return 'सेटअप / सुधार ज़रूरी';
    case 'needs_permission': return 'अनुमति ज़रूरी';
    case 'busy': return 'व्यस्त (Busy)';
    default: return 'अभी पुष्टि नहीं हुई (Unknown)';
  }
}

function formatCapabilityAnswer(snapshot, intent) {
  if (!snapshot || !intent) return '';
  const lang = intent.lang || 'hi';
  const items = Array.isArray(snapshot.items) ? snapshot.items : [];
  const byId = new Map(items.map((item) => [item.id, item]));
  const deviceLabel = snapshot.device === 'mobile' ? 'मोबाइल सत्र (Mobile)' : 'डेस्कटॉप (Desktop)';

  if (intent.type === 'version') {
    const ver = snapshot.appVersion || 'unknown';
    if (lang === 'en') {
      return `Jasmine AI is currently running version **${ver}** (${snapshot.device === 'mobile' ? 'mobile session' : 'desktop'}).`;
    }
    return `Jasmine AI का वास्तविक वर्ज़न अभी **${ver}** है (${deviceLabel})।`;
  }

  if (intent.type === 'mobile_bridge') {
    const mb = byId.get('builtin:mobile_bridge');
    if (!mb || mb.status === 'unknown') {
      return 'Mobile Bridge की अभी कनेक्शन की पुष्टि नहीं हो पाई। Tray → Jasmine Features & Status में रिफ्रेश करके देखें।';
    }
    if (mb.enabled === false || mb.status === 'off') {
      return 'Mobile Bridge अभी **बंद (Off)** है। इसे Desktop Tray या Settings → Jasmine Remote से चालू किया जा सकता है।';
    }
    if (mb.status === 'ready') {
      return `Mobile Bridge **चालू और कनेक्टेड** है (${mb.reasonText || 'फ़ोन जुड़ा हुआ है'})।`;
    }
    if (mb.reasonCode === 'enabled_not_connected' || mb.reasonCode === 'mobile_disconnected') {
      return `Mobile Bridge **चालू (Enabled)** है, लेकिन अभी कोई फ़ोन **कनेक्टेड नहीं** है। ${mb.nextStep || 'फ़ोन पर Jasmine Remote खोलें या QR स्कैन करें।'}`;
    }
    return `Mobile Bridge की स्थिति: **${statusLabelHi(mb.status)}** — ${mb.reasonText || 'अभी कनेक्शन की पुष्टि नहीं हो पाई।'}`;
  }

  if (intent.type === 'screen') {
    const sc = byId.get('builtin:screen_control');
    if (snapshot.device === 'mobile') {
      return 'मोबाइल सत्र से सीधे डेस्कटॉप स्क्रीन-कंट्रोल अनुमति नहीं बदलती। लाइव स्क्रीन देखने के लिए फ़ोन के Screen टैब और लैपटॉप की अनुमति ज़रूरी है। (कोई स्क्रीनशॉट नहीं लिया गया।)';
    }
    if (!sc || sc.status === 'unknown') {
      return 'इस सत्र में स्क्रीन अनुमति की अभी पुष्टि नहीं हो पाई। (कोई स्क्रीनशॉट नहीं लिया गया।)';
    }
    if (sc.status === 'ready') {
      return `हाँ, इस डेस्कटॉप सत्र में स्क्रीन नियंत्रण **चालू** है (${sc.reasonText || 'सक्रिय'})। मैंने अभी कोई स्क्रीनशॉट नहीं लिया है — आप जब कहेंगे तभी देखूँगी।`;
    }
    return `अभी स्क्रीन नियंत्रण **${statusLabelHi(sc.status)}** है (${sc.reasonText || 'बंद/अनुमति नहीं'})। ${sc.nextStep || 'Tray → Screen Control से चालू करें।'} (कोई स्क्रीनशॉट नहीं लिया गया।)`;
  }

  if (intent.type === 'memory') {
    const mem = byId.get('builtin:memory');
    if (!mem || mem.status === 'unknown') {
      return 'मेमोरी की स्थिति की अभी पुष्टि नहीं हो पाई।';
    }
    return `मेमोरी की स्थिति: **${statusLabelHi(mem.status)}** — ${mem.reasonText || ''}${mem.nextStep ? ` ${mem.nextStep}` : ''}`.trim();
  }

  if (intent.type === 'privacy') {
    const pp = byId.get('builtin:permissions_privacy');
    if (!pp || pp.status === 'unknown') {
      return 'Permission Manager और Privacy Shield की स्थिति की अभी पुष्टि नहीं हो पाई।';
    }
    return `Privacy Shield व Permissions की स्थिति: **${statusLabelHi(pp.status)}** — ${pp.reasonText || ''}${pp.nextStep ? ` ${pp.nextStep}` : ''}`.trim();
  }

  if (intent.type === 'actions') {
    const act = byId.get('builtin:emergency_stop_history');
    if (!act || act.status === 'unknown') {
      return 'Action History और Emergency Stop की स्थिति की अभी पुष्टि नहीं हो पाई।';
    }
    return `Emergency Stop व Action History: **${statusLabelHi(act.status)}** — ${act.reasonText || ''}${act.nextStep ? ` ${act.nextStep}` : ''}`.trim();
  }

  if (intent.type === 'preview_undo') {
    const pu = byId.get('builtin:preview_undo');
    if (!pu || pu.status === 'unknown') {
      return 'Preview Mode और Universal Undo की स्थिति की अभी पुष्टि नहीं हो पाई।';
    }
    return `Preview Mode व Universal Undo: **${statusLabelHi(pu.status)}** — ${pu.reasonText || ''}${pu.nextStep ? ` ${pu.nextStep}` : ''}`.trim();
  }

  if (intent.type === 'sandbox_testing') {
    const sb = byId.get('builtin:sandbox_testing');
    if (!sb || sb.status === 'unknown') {
      return 'Sandbox / Test Mode और Automatic Testing की स्थिति की अभी पुष्टि नहीं हो पाई।';
    }
    return `Sandbox व Automatic Testing: **${statusLabelHi(sb.status)}** — ${sb.reasonText || ''}${sb.nextStep ? ` ${sb.nextStep}` : ''}`.trim();
  }

  if (intent.type === 'plugins') {
    const store = byId.get('builtin:plugin_store');
    if (!store) return 'Plugin Store की स्थिति Desktop पर जाँचें।';
    const plugins = items.filter(i => i.source === 'personal_plugin');
    return [store.reasonText, ...plugins.map(i => i.label + ' · ' + statusLabelHi(i.status)), store.helpLocation].join('\n');
  }

  if (intent.type === 'update_manager') {
    const um = byId.get('builtin:update_manager');
    if (!um || um.status === 'unknown') {
      return 'Update Manager की स्थिति की अभी पुष्टि नहीं हो पाई।';
    }
    return `Update Manager: **${statusLabelHi(um.status)}** — ${um.reasonText || ''}${um.nextStep ? ` ${um.nextStep}` : ''}`.trim();
  }

  if (intent.type === 'skydive') {
    const sd = byId.get('builtin:skydive_companion');
    if (!sd || sd.status === 'unknown') {
      return 'Skydive Companion की स्थिति की अभी पुष्टि नहीं हो पाई।';
    }
    return `Skydive Companion: **${statusLabelHi(sd.status)}** — ${sd.reasonText || ''}${sd.nextStep ? ` ${sd.nextStep}` : ''}`.trim();
  }

  if (intent.type === 'skills_off') {
    const skills = items.filter((i) => i.kind === 'skill');
    const engine = byId.get('builtin:custom_skills');
    if (engine && engine.status === 'unknown') {
      return 'कस्टम स्किल्स की सूची अभी पढ़ी नहीं जा सकी (स्थिति: अज्ञात)।';
    }
    const disabled = skills.filter((s) => s.enabled === false);
    const broken = skills.filter((s) => s.enabled === true && s.usable === false);
    if (disabled.length === 0 && broken.length === 0) {
      return skills.length === 0
        ? 'अभी कोई कस्टम स्किल इंस्टॉल नहीं है।'
        : 'अभी कोई भी कस्टम स्किल बंद नहीं है — सभी इंस्टॉल की हुई स्किल्स चालू हैं।';
    }
    const parts = [];
    if (disabled.length > 0) {
      parts.push(`**बंद (Off) स्किल्स (${disabled.length}):** ${disabled.map((s) => s.label).join(', ')}`);
    }
    if (broken.length > 0) {
      parts.push(`**सुधार ज़रूरी (Invalid/Needs Setup, ${broken.length}):** ${broken.map((s) => s.label).join(', ')}`);
    }
    parts.push('डेस्कटॉप पर Tray → **Jasmine Features & Status** या Skills कार्ड से इन्हें नियंत्रित करें।');
    return parts.join('\n');
  }

  if (intent.type === 'skill_single') {
    const wanted = String(intent.query || '').normalize('NFC').toLowerCase();
    const skills = items.filter((i) => i.kind === 'skill');
    const hit = skills.find((s) => (
      s.id === `skill:${wanted}`
      || s.label.normalize('NFC').toLowerCase() === wanted
      || s.aliases.some((a) => a.normalize('NFC').toLowerCase() === wanted)
    ));
    if (!hit) {
      return `"${sanitizeText(intent.query, 48)}" नाम की कोई कस्टम स्किल अभी इंस्टॉल नहीं मिली।`;
    }
    return `स्किल **${hit.label}** की स्थिति: **${statusLabelHi(hit.status)}**${hit.reasonText ? ` — ${hit.reasonText}` : ''}${hit.nextStep ? ` (${hit.nextStep})` : ''}।`;
  }

  if (intent.type === 'skills_all') {
    const engine = byId.get('builtin:custom_skills');
    if (engine && engine.status === 'unknown') {
      return 'कस्टम स्किल्स की सूची अभी पढ़ी नहीं जा सकी (स्थिति: अज्ञात)।';
    }
    const skills = items.filter((i) => i.kind === 'skill');
    if (skills.length === 0) {
      return 'अभी कोई कस्टम स्किल इंस्टॉल नहीं है। आप डेस्कटॉप के Skills कार्ड से नई स्किल बना सकते हैं।';
    }
    const ready = skills.filter((s) => s.status === 'ready').map((s) => s.label);
    const off = skills.filter((s) => s.enabled === false).map((s) => s.label);
    const attention = skills.filter((s) => s.enabled === true && s.status !== 'ready').map((s) => s.label);
    const lines = [`इंस्टॉल की हुई कस्टम स्किल्स (${skills.length}):`];
    if (ready.length) lines.push(`- **चालू (Ready):** ${ready.join(', ')}`);
    if (off.length) lines.push(`- **बंद (Off):** ${off.join(', ')}`);
    if (attention.length) lines.push(`- **सुधार ज़रूरी:** ${attention.join(', ')}`);
    return lines.join('\n');
  }

  // Overview
  const readyBuiltins = items.filter((i) => i.kind === 'builtin' && i.status === 'ready');
  const attentionBuiltins = items.filter((i) => i.kind === 'builtin' && i.status !== 'ready');
  const readySkills = items.filter((i) => i.kind === 'skill' && i.status === 'ready');
  const offSkills = items.filter((i) => i.kind === 'skill' && i.enabled === false);

  const lines = [
    `**Jasmine ${snapshot.appVersion || 'unknown'}** — ${deviceLabel} पर अभी उपलब्ध क्षमताएँ:`,
  ];
  if (readyBuiltins.length > 0) {
    lines.push(`- **अभी तैयार (Ready):** ${readyBuiltins.map((i) => i.labelHi || i.label).join(', ')}`);
  } else {
    lines.push('- **अभी तैयार:** कोई सक्रिय सेवा पुष्टि नहीं हुई।');
  }
  if (readySkills.length > 0) {
    lines.push(`- **चालू कस्टम स्किल्स (${readySkills.length}):** ${readySkills.map((s) => s.label).join(', ')}`);
  }
  if (offSkills.length > 0) {
    lines.push(`- **बंद स्किल्स (${offSkills.length}):** ${offSkills.map((s) => s.label).join(', ')}`);
  }
  if (attentionBuiltins.length > 0) {
    const brief = attentionBuiltins.slice(0, 4).map((i) => `${i.labelHi || i.label} (${statusLabelHi(i.status)})`).join(', ');
    lines.push(`- **बंद / ध्यान ज़रूरी:** ${brief}`);
  }
  if (snapshot.device === 'mobile') {
    lines.push('- **उदाहरण:** चैट/दस्तावेज़ पूछें, या वॉइस कॉल व नोट्स/रिमाइंडर इस्तेमाल करें। (डेस्कटॉप-ओनली सेटिंग्स फ़ोन से नहीं बदलतीं।)');
  } else {
    lines.push('- **उदाहरण:** “इस PDF का सार बताओ” या “डॉक्यूमेंट टूल्स खोलो”। पूरी लाइव सूची के लिए Tray → **Jasmine Features & Status** खोलें।');
  }
  return lines.join('\n');
}

// ── Main Registry Service ──────────────────────────────────────────────────

class CapabilityRegistry {
  constructor({
    getVersion = () => 'unknown',
    getLegacyText = null,
    isSignedIn = () => true,
    isLocked = () => false,
    getAccountId = () => 'default',
    getProjectId = () => '',
    providers = {},
    clock = () => Date.now(),
    providerTimeoutMs = 1200,
    logger = null,
  } = {}) {
    this._getVersion = getVersion;
    this._getLegacyText = getLegacyText;
    this._isSignedIn = isSignedIn;
    this._isLocked = isLocked;
    this._getAccountId = getAccountId;
    this._getProjectId = getProjectId;
    this._providers = providers || {};
    this._clock = clock;
    this._providerTimeoutMs = Math.max(50, Number(providerTimeoutMs) || 1200);
    this._logger = logger || null;

    this._generation = 1;
    this._cache = null;
    this._cacheAccount = '';
    this._inflight = null;
    this._listeners = new Set();
    this._lastInvalidationReason = 'init';
  }

  get generation() {
    return this._generation;
  }

  onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => {
      this._listeners.delete(fn);
    };
  }

  listenerCount() {
    return this._listeners.size;
  }

  invalidate(reason = 'manual') {
    this._generation += 1;
    this._cache = null;
    this._inflight = null;
    this._lastInvalidationReason = sanitizeText(reason, 60) || 'manual';
    const payload = { generation: this._generation, reason: this._lastInvalidationReason, at: this._clock() };
    for (const fn of [...this._listeners]) {
      try { fn(payload); } catch {}
    }
    return this._generation;
  }

  clearPrivateState(reason = 'lock_or_signout') {
    this._cache = null;
    this._cacheAccount = '';
    this._inflight = null;
    return this.invalidate(reason);
  }

  dispose() {
    this._listeners.clear();
    this._cache = null;
    this._inflight = null;
  }

  _safeVersion() {
    try {
      const v = String(this._getVersion() || '').trim();
      return v || 'unknown';
    } catch {
      return 'unknown';
    }
  }

  _safeLegacyHelp() {
    if (typeof this._getLegacyText !== 'function') return { available: false, text: '' };
    try {
      const text = String(this._getLegacyText() || '').trim();
      const missing = !text || /^Feature list unavailable/i.test(text);
      return { available: !missing, text: sanitizeText(text, 4000) };
    } catch {
      return { available: false, text: '' };
    }
  }

  async _runProvider(name, fallback) {
    const fn = this._providers?.[name];
    if (typeof fn !== 'function') return fallback;
    try {
      const res = await withTimeout(() => fn(), this._providerTimeoutMs);
      return res && typeof res === 'object' ? res : fallback;
    } catch (err) {
      const code = err?.code === 'PROVIDER_TIMEOUT' ? 'provider_timeout' : 'provider_error';
      return { ...fallback, _providerError: code };
    }
  }

  async _buildCanonicalSnapshot({ force = false } = {}) {
    const signedIn = Boolean(this._isSignedIn?.());
    const locked = Boolean(this._isLocked?.());
    const accountId = signedIn && !locked ? String(this._getAccountId?.() || 'default') : '';
    const projectId = signedIn && !locked ? sanitizeText(this._getProjectId?.() || '', 64) : '';
    const now = this._clock();
    const version = this._safeVersion();

    if (!signedIn || locked) {
      return {
        authorized: false,
        reasonCode: !signedIn ? 'signed_out' : 'locked',
        appVersion: version,
        checkedAt: now,
        generation: this._generation,
        device: 'desktop',
        projectId: '',
        helpAvailable: false,
        items: [],
      };
    }

    if (!force && this._cache && this._cache.generation === this._generation && this._cacheAccount === accountId) {
      return this._cache;
    }

    if (!force && this._inflight && this._inflight.generation === this._generation && this._inflight.accountId === accountId) {
      return this._inflight.promise;
    }

    const startGen = this._generation;
    const startAccount = accountId;

    const promise = (async () => {
      const [voiceState, memoryState, mobileState, documentsState, studioState, healthState, desktopChatState, permissionsState, actionsState, previewUndoState, sandboxState, updateMgrState, skydiveState, pluginsSnap, skillsSnap, sessionTools] = await Promise.all([
        this._runProvider('voice', { available: 'unknown' }),
        this._runProvider('memory', { available: 'unknown' }),
        this._runProvider('mobile', { available: 'unknown' }),
        this._runProvider('documents', { available: 'unknown' }),
        this._runProvider('studio', { available: 'unknown' }),
        this._runProvider('health', { available: 'unknown' }),
        this._runProvider('desktopChat', { available: 'unknown' }),
        this._runProvider('permissions', { available: 'unknown' }),
        this._runProvider('actions', { available: 'unknown' }),
        this._runProvider('previewUndo', { available: 'unknown' }),
        this._runProvider('sandboxTesting', { available: 'unknown' }),
        this._runProvider('updateManager', { available: 'unknown' }),
        this._runProvider('skydive', { available: 'unknown' }),
        this._runProvider('plugins', { ok: false }),
        this._runProvider('skills', { ok: false, reasonCode: 'skills_provider_missing', skills: [] }),
        this._runProvider('sessionTools', { desktop: [], mobile: [] }),
      ]);

      // Discard stale / cross-account / post-lock results immediately.
      const stillValid = (
        this._generation === startGen
        && Boolean(this._isSignedIn?.())
        && !Boolean(this._isLocked?.())
        && String(this._getAccountId?.() || 'default') === startAccount
      );
      if (!stillValid) {
        return {
          authorized: false,
          stale: true,
          reasonCode: 'stale_generation',
          appVersion: this._safeVersion(),
          checkedAt: this._clock(),
          generation: this._generation,
          device: 'desktop',
          projectId: '',
          helpAvailable: false,
          items: [],
        };
      }

      const checkedAt = this._clock();
      const help = this._safeLegacyHelp();
      const items = [];

      // 1) Voice Engine
      if (voiceState._providerError) {
        items.push(makeRecord({
          id: 'builtin:voice',
          kind: 'builtin',
          label: 'Voice Engine',
          labelHi: 'वॉइस इंजन',
          aliases: ['voice', 'call', 'आवाज़', 'वॉइस'],
          description: 'Live voice conversation with Gemini Live TTS/STT.',
          example: '“Jasmine, aaj ka plan batao”',
          helpLocation: 'Center Hub → START AI / Settings → Voice',
          installed: 'unknown',
          enabled: 'unknown',
          usable: 'unknown',
          registered: 'unknown',
          version,
          device: 'both',
          sessionScope: 'desktop+mobile',
          source: 'builtin',
          status: 'unknown',
          reasonCode: voiceState._providerError,
          reasonText: 'वॉइस सेवा की स्थिति की पुष्टि नहीं हो सकी।',
          nextStep: 'Refresh करें या System Health देखें।',
          requiredPermissions: ['microphone', 'gemini_api_key'],
          canToggle: false,
          toggleReason: 'Built-in service — use START AI / Voice Settings.',
          checkedAt,
          generation: startGen,
        }));
      } else {
        const installed = voiceState.installed !== false;
        const missingDep = Boolean(voiceState.missingDependency);
        const unsupportedPlatform = Boolean(voiceState.unsupportedPlatform);
        const expiredGrant = Boolean(voiceState.grantExpired);
        const micUnverified = voiceState.microphonePermission === 'denied' || voiceState.microphonePermission === 'unverified';
        const running = Boolean(voiceState.running);
        const inCall = Boolean(voiceState.inCall);
        const hasKey = voiceState.hasApiKey;
        let status = 'ready';
        let reasonCode = inCall ? 'voice_call_active' : (running ? 'engine_running_idle' : 'engine_idle_ready');
        let reasonText = inCall
          ? 'लाइव वॉइस कॉल सक्रिय है।'
          : (running ? 'वॉइस इंजन चालू है (कॉल अभी निष्क्रिय है)।' : 'वॉइस इंजन तैयार है (कॉल शुरू करने पर चालू होगा)।');
        let nextStep = inCall ? 'बात जारी रखें।' : 'START AI या 🎙 Voice दबाकर कॉल शुरू करें।';
        if (unsupportedPlatform) {
          status = 'unavailable';
          reasonCode = 'unsupported_platform';
          reasonText = 'यह सुविधा इस प्लेटफ़ॉर्म पर समर्थित नहीं है।';
          nextStep = 'डेस्कटॉप Windows ऐप का उपयोग करें।';
        } else if (!installed || missingDep) {
          status = 'needs_setup';
          reasonCode = missingDep ? 'missing_dependency' : 'not_installed';
          reasonText = missingDep ? 'वॉइस रनटाइम की ज़रूरी लाइब्रेरी उपलब्ध नहीं है।' : 'वॉइस इंजन इंस्टॉल नहीं है।';
          nextStep = 'वॉइस रनटाइम सेटअप जाँचें।';
        } else if (expiredGrant) {
          status = 'needs_permission';
          reasonCode = 'grant_expired';
          reasonText = 'वॉइस सत्र की अनुमति समाप्त हो चुकी है।';
          nextStep = 'दोबारा साइन-इन या अनुमति की पुष्टि करें।';
        } else if (micUnverified) {
          status = 'needs_permission';
          reasonCode = 'microphone_unverified';
          reasonText = 'माइक्रोफ़ोन अनुमति की पुष्टि नहीं हुई है।';
          nextStep = 'Windows/App माइक्रोफ़ोन अनुमति चालू करें।';
        } else if (hasKey === false) {
          status = 'needs_setup';
          reasonCode = 'missing_api_key';
          reasonText = 'Gemini API कुंजी सेट नहीं है।';
          nextStep = 'Settings → AI Engine में Gemini API कुंजी जोड़ें।';
        } else if (voiceState.busy) {
          status = 'busy';
          reasonCode = 'voice_busy';
          reasonText = 'वॉइस इंजन अभी पिछले काम में व्यस्त है।';
          nextStep = 'वर्तमान कार्य पूरा होने या Stop होने की प्रतीक्षा करें।';
        }
        items.push(makeRecord({
          id: 'builtin:voice',
          kind: 'builtin',
          label: 'Voice Engine',
          labelHi: 'वॉइस इंजन',
          aliases: ['voice', 'call', 'आवाज़', 'वॉइस'],
          description: 'Live Gemini voice assistant (Aoede/Charon) with emotion & turn control.',
          example: '“Jasmine, aaj ka plan batao”',
          helpLocation: 'Center Hub → START AI',
          installed,
          enabled: installed && !unsupportedPlatform,
          usable: status === 'ready',
          registered: running || inCall,
          version,
          device: 'both',
          sessionScope: inCall ? 'live_call' : 'idle',
          source: 'builtin',
          status,
          reasonCode,
          reasonText,
          nextStep,
          requiredPermissions: ['microphone', 'gemini_api_key'],
          canToggle: false,
          toggleReason: 'Built-in service — controlled from START AI & Voice Settings.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 2) Desktop Silent Text Chat & Uploads
      if (desktopChatState._providerError) {
        items.push(makeRecord({
          id: 'builtin:desktop_chat',
          kind: 'builtin',
          label: 'Desktop Silent Chat & Uploads',
          labelHi: 'डेस्कटॉप चैट व फ़ाइल अपलोड',
          aliases: ['chat', 'text', 'upload', 'docx', 'pdf', 'चैट'],
          description: 'Silent streaming Gemini chat with PDF, Word, Excel, PowerPoint, image & audio reading.',
          example: '“Is DOCX aur PDF ka summary banao”',
          helpLocation: 'Main Window → Chat View (+ Attach)',
          installed: 'unknown',
          enabled: 'unknown',
          usable: 'unknown',
          registered: 'unknown',
          version,
          device: 'desktop',
          sessionScope: 'desktop',
          source: 'builtin',
          status: 'unknown',
          reasonCode: desktopChatState._providerError,
          reasonText: 'डेस्कटॉप चैट स्थिति की पुष्टि नहीं हुई।',
          nextStep: 'Refresh करें।',
          canToggle: false,
          toggleReason: 'Core desktop feature — always managed by the host.',
          checkedAt,
          generation: startGen,
        }));
      } else {
        const hasKey = desktopChatState.hasApiKey;
        const status = hasKey === false ? 'needs_setup' : 'ready';
        items.push(makeRecord({
          id: 'builtin:desktop_chat',
          kind: 'builtin',
          label: 'Desktop Silent Chat & Uploads',
          labelHi: 'डेस्कटॉप चैट व फ़ाइल अपलोड',
          aliases: ['chat', 'text', 'upload', 'docx', 'xlsx', 'pptx', 'pdf', 'चैट'],
          description: 'Silent streaming chat with Project context, Thinking levels, Web Search, and DOCX/XLSX/PPTX/PDF uploads.',
          example: '“Is report ka 5-point summary do”',
          helpLocation: 'Main Window → Chat View (+ Attach)',
          installed: true,
          enabled: true,
          usable: status === 'ready',
          registered: true,
          version,
          device: 'desktop',
          sessionScope: 'desktop',
          source: 'builtin',
          status,
          reasonCode: hasKey === false ? 'missing_api_key' : 'ready',
          reasonText: hasKey === false
            ? 'ऑफ़लाइन स्थानीय उत्तर उपलब्ध हैं, पर Gemini चैट के लिए API कुंजी चाहिए।'
            : 'डेस्कटॉप साइलेंट चैट और दस्तावेज़ अपलोड तैयार हैं।',
          nextStep: hasKey === false ? 'Settings → AI Engine में Gemini API कुंजी जोड़ें।' : 'सीधे चैट बॉक्स में लिखें या + से फ़ाइल जोड़ें।',
          requiredPermissions: ['gemini_api_key'],
          canToggle: false,
          toggleReason: 'Core desktop feature — managed by host settings.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 3) Screen Control
      {
        const scMode = String(voiceState.screenMode || 'off').toLowerCase();
        const scEnabled = scMode !== 'off' && scMode !== '';
        const liveWatch = Boolean(voiceState.liveScreenWatch);
        const permDenied = voiceState.screenPermission === 'denied';
        let status = 'off';
        let reasonCode = 'screen_off';
        let reasonText = 'स्क्रीन नियंत्रण अभी बंद है।';
        let nextStep = 'Tray → Screen Control से चालू करें।';
        if (voiceState._providerError) {
          status = 'unknown';
          reasonCode = voiceState._providerError;
          reasonText = 'स्क्रीन स्थिति की पुष्टि नहीं हो सकी।';
          nextStep = 'Refresh करें।';
        } else if (permDenied) {
          status = 'needs_permission';
          reasonCode = 'screen_permission_denied';
          reasonText = 'स्क्रीन कैप्चर अनुमति उपलब्ध नहीं है।';
          nextStep = 'डेस्कटॉप पर स्क्रीन अनुमति दें।';
        } else if (scEnabled) {
          status = 'ready';
          reasonCode = liveWatch ? 'screen_and_live_watch_on' : 'screen_on';
          reasonText = liveWatch
            ? 'स्क्रीन नियंत्रण और Live Screen Watch चालू हैं (केवल डेस्कटॉप)।'
            : 'डेस्कटॉप स्क्रीन नियंत्रण चालू है।';
          nextStep = 'रोकने के लिए Esc दबाएँ या “रुको” बोलें।';
        }
        items.push(makeRecord({
          id: 'builtin:screen_control',
          kind: 'builtin',
          label: 'Screen Control',
          labelHi: 'स्क्रीन नियंत्रण',
          aliases: ['screen', 'live screen watch', 'स्क्रीन', 'स्क्रीन कंट्रोल'],
          description: 'Desktop-only screen vision & safe focused-window control (never captures private/password windows).',
          example: '“Meri screen dekh kar error batao”',
          helpLocation: 'Tray → Screen Control / Live Screen Watch',
          installed: true,
          enabled: voiceState._providerError ? 'unknown' : scEnabled,
          usable: status === 'ready',
          registered: scEnabled && Boolean(voiceState.running),
          version,
          device: 'desktop',
          sessionScope: scEnabled ? 'desktop_only' : 'off',
          source: 'builtin',
          status,
          reasonCode,
          reasonText,
          nextStep,
          requiredPermissions: ['screen_control'],
          confirmation: 'owner_tray_toggle',
          canToggle: false,
          toggleReason: 'Sensitive control — toggle only from Tray → Screen Control.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 4) Memory
      if (memoryState._providerError) {
        items.push(makeRecord({
          id: 'builtin:memory',
          kind: 'builtin',
          label: 'Memory',
          labelHi: 'मेमोरी',
          aliases: ['memory', 'yaadash', 'मेमोरी', 'याददाश्त'],
          description: 'Selective local memory, notes, tasks & reminders (private chats excluded).',
          example: '“Memory ka status batao”',
          helpLocation: 'Tray → System Health & Backup → Memory controls',
          installed: 'unknown',
          enabled: 'unknown',
          usable: 'unknown',
          registered: 'unknown',
          version,
          device: 'both',
          sessionScope: 'local',
          source: 'builtin',
          status: 'unknown',
          reasonCode: memoryState._providerError,
          reasonText: 'मेमोरी स्थिति की पुष्टि नहीं हो सकी।',
          nextStep: 'Refresh करें।',
          canToggle: false,
          toggleReason: 'Privacy-sensitive — manage via Tray → Memory controls.',
          checkedAt,
          generation: startGen,
        }));
      } else {
        const ready = Boolean(memoryState.ready);
        const paused = Boolean(memoryState.paused);
        const busy = Boolean(memoryState.busy);
        let status = 'ready';
        let reasonCode = 'memory_ready';
        let reasonText = 'स्थानीय मेमोरी तैयार और सक्रिय है।';
        let nextStep = 'Tray → Memory controls से पॉज़ या रिव्यू करें।';
        if (!ready) {
          status = 'unavailable';
          reasonCode = 'memory_not_ready';
          reasonText = 'मेमोरी डेटाबेस अभी तैयार नहीं है।';
          nextStep = 'ऐप अनलॉक रहने दें या Health Dashboard देखें।';
        } else if (paused) {
          status = 'off';
          reasonCode = 'memory_paused';
          reasonText = 'मेमोरी सीखना व रिकॉल अभी पॉज़ (Paused) है।';
          nextStep = 'Tray → Memory controls से Resume करें।';
        } else if (busy) {
          status = 'busy';
          reasonCode = 'memory_busy';
          reasonText = 'मेमोरी अभी सिंक/बैकअप में व्यस्त है।';
          nextStep = 'थोड़ी देर बाद जाँचें।';
        }
        items.push(makeRecord({
          id: 'builtin:memory',
          kind: 'builtin',
          label: 'Memory',
          labelHi: 'मेमोरी',
          aliases: ['memory', 'yaadash', 'मेमोरी', 'याददाश्त'],
          description: 'Local notes, tasks, reminders & selective long-term recall (private chats excluded).',
          example: '“Kal subah 9 baje reminder laga do”',
          helpLocation: 'Tray → System Health & Backup → Memory controls',
          installed: true,
          enabled: ready && !paused,
          usable: status === 'ready',
          registered: ready && !paused,
          version,
          device: 'both',
          sessionScope: 'local',
          source: 'builtin',
          status,
          reasonCode,
          reasonText,
          nextStep,
          requiredPermissions: ['memory_privacy'],
          canToggle: false,
          toggleReason: 'Privacy control — use Tray → Memory controls.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 5) Mobile Bridge
      if (mobileState._providerError) {
        items.push(makeRecord({
          id: 'builtin:mobile_bridge',
          kind: 'builtin',
          label: 'Mobile Bridge',
          labelHi: 'मोबाइल ब्रिज',
          aliases: ['mobile', 'phone', 'pwa', 'remote', 'मोबाइल ब्रिज', 'फ़ोन'],
          description: 'Pair phone browser PWA for remote chat, voice, files & screen viewing.',
          example: '“Mobile Bridge चालू है?”',
          helpLocation: 'Tray → Mobile Bridge / Settings → Jasmine Remote',
          installed: 'unknown',
          enabled: 'unknown',
          usable: 'unknown',
          registered: 'unknown',
          version,
          device: 'both',
          sessionScope: 'remote',
          source: 'builtin',
          status: 'unknown',
          reasonCode: mobileState._providerError,
          reasonText: 'अभी कनेक्शन की पुष्टि नहीं हो पाई।',
          nextStep: 'Refresh करें।',
          canToggle: false,
          toggleReason: 'Device pairing control — manage from Tray or Settings → Jasmine Remote.',
          checkedAt,
          generation: startGen,
        }));
      } else {
        const enabled = Boolean(mobileState.enabled);
        const connectedCount = Number(mobileState.connectedClients) || 0;
        const pairedCount = Number(mobileState.pairedDevices) || 0;
        let status = 'off';
        let reasonCode = 'mobile_off';
        let reasonText = 'Mobile Bridge अभी बंद है।';
        let nextStep = 'Tray → Mobile Bridge या Settings → Jasmine Remote से चालू करें।';
        if (enabled && connectedCount > 0) {
          status = 'ready';
          reasonCode = 'mobile_connected';
          reasonText = `${connectedCount} फ़ोन अभी लाइव कनेक्टेड है।`;
          nextStep = 'फ़ोन से चैट, वॉइस या फ़ाइल भेज सकते हैं।';
        } else if (enabled) {
          status = 'unavailable';
          reasonCode = 'mobile_disconnected';
          reasonText = pairedCount > 0
            ? `Mobile Bridge चालू है, पर अभी कोई फ़ोन कनेक्टेड नहीं है (${pairedCount} पेयर्ड)।`
            : 'Mobile Bridge चालू है, पर अभी कोई फ़ोन जुड़ा नहीं है।';
          nextStep = 'फ़ोन पर Jasmine Remote टैब खोलें या QR स्कैन करें।';
        }
        items.push(makeRecord({
          id: 'builtin:mobile_bridge',
          kind: 'builtin',
          label: 'Mobile Bridge',
          labelHi: 'मोबाइल ब्रिज',
          aliases: ['mobile', 'phone', 'pwa', 'remote', 'मोबाइल ब्रिज', 'फ़ोन'],
          description: 'Connect paired phone via Browser PWA + Cloudflare Relay (no APK needed).',
          example: '“Mobile Bridge चालू है?”',
          helpLocation: 'Tray → Mobile Bridge / Settings → Jasmine Remote',
          installed: true,
          enabled,
          usable: enabled && connectedCount > 0,
          registered: enabled && connectedCount > 0,
          version,
          device: 'both',
          sessionScope: connectedCount > 0 ? 'connected' : (enabled ? 'listening' : 'off'),
          source: 'builtin',
          status,
          reasonCode,
          reasonText,
          nextStep,
          requiredPermissions: ['phone_pairing'],
          confirmation: '6_digit_approval',
          canToggle: false,
          toggleReason: 'Pairing/network control — use Tray → Mobile Bridge.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 6) Document Tools
      {
        const avail = documentsState._providerError ? 'unknown' : (documentsState.available !== false);
        items.push(makeRecord({
          id: 'builtin:documents',
          kind: 'builtin',
          label: 'Document Tools',
          labelHi: 'डॉक्यूमेंट टूल्स',
          aliases: ['document tools', 'crop', 'resize', 'pdf', 'डॉक्यूमेंट टूल्स'],
          description: 'Local JPG/PNG/WebP/PDF crop, rotate, passport resize, DPI & max KB compression.',
          example: '“डॉक्यूमेंट टूल्स खोलो” / “50 केबी करो”',
          helpLocation: 'Tray → Document Tools • Crop & Resize',
          installed: avail,
          enabled: avail,
          usable: avail,
          registered: avail,
          version,
          device: 'desktop',
          sessionScope: 'desktop',
          source: 'builtin',
          status: avail === true ? 'ready' : (avail === false ? 'unavailable' : 'unknown'),
          reasonCode: documentsState._providerError || (avail === true ? 'ready' : 'unavailable'),
          reasonText: avail === true ? 'स्थानीय डॉक्यूमेंट टूल्स (ऑफ़लाइन) तैयार हैं।' : 'डॉक्यूमेंट टूल्स उपलब्ध नहीं हैं।',
          nextStep: 'Tray → Document Tools • Crop & Resize खोलें।',
          canToggle: false,
          toggleReason: 'Built-in local desktop tool.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 7) Jasmine Studio
      {
        const avail = studioState._providerError ? 'unknown' : Boolean(studioState.available);
        const busy = Boolean(studioState.busy);
        const status = studioState._providerError
          ? 'unknown'
          : (!avail ? 'unavailable' : (busy ? 'busy' : 'ready'));
        items.push(makeRecord({
          id: 'builtin:studio',
          kind: 'builtin',
          label: 'Jasmine Studio',
          labelHi: 'जैस्मिन स्टूडियो',
          aliases: ['studio', 'jasmine studio', 'स्टूडियो'],
          description: 'Restricted local code review, staging, retest & approval/undo workshop.',
          example: 'Tray → System Health & Backup → Jasmine Studio…',
          helpLocation: 'Tray → System Health & Backup → Jasmine Studio…',
          installed: avail,
          enabled: avail,
          usable: status === 'ready',
          registered: avail,
          version,
          device: 'desktop',
          sessionScope: 'desktop',
          source: 'builtin',
          status,
          reasonCode: studioState._providerError || (busy ? 'studio_busy' : (avail ? 'ready' : 'unavailable')),
          reasonText: status === 'ready'
            ? 'डेस्कटॉप पर सीमित सुरक्षित समीक्षा व स्वीकृति के लिए तैयार।'
            : (busy ? 'स्टूडियो अभी किसी कार्य में व्यस्त है।' : 'स्टूडियो अभी उपलब्ध नहीं है।'),
          nextStep: 'Tray → System Health & Backup → Jasmine Studio… खोलें।',
          requiredPermissions: ['owner_approval'],
          confirmation: 'explicit_exact_approval',
          canToggle: false,
          toggleReason: 'Protected developer workshop — open from System Health menu.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 8) System Health & Backup
      {
        const avail = healthState._providerError ? 'unknown' : (healthState.available !== false);
        items.push(makeRecord({
          id: 'builtin:health_backup',
          kind: 'builtin',
          label: 'System Health & Backup',
          labelHi: 'सिस्टम हेल्थ व बैकअप',
          aliases: ['health', 'backup', 'recovery', 'हेल्थ', 'बैकअप'],
          description: 'Local health dashboard, encrypted DPAPI snapshots & automatic recovery.',
          example: 'Tray → System Health & Backup → Open health dashboard',
          helpLocation: 'Tray → System Health & Backup',
          installed: avail,
          enabled: avail,
          usable: avail,
          registered: avail,
          version,
          device: 'desktop',
          sessionScope: 'desktop',
          source: 'builtin',
          status: avail === true ? 'ready' : (avail === false ? 'unavailable' : 'unknown'),
          reasonCode: healthState._providerError || (avail === true ? 'ready' : 'unavailable'),
          reasonText: avail === true ? 'हेल्थ डैशबोर्ड और एन्क्रिप्टेड बैकअप तैयार हैं।' : 'हेल्थ सेवा की पुष्टि नहीं हुई।',
          nextStep: 'Tray → System Health & Backup खोलें।',
          canToggle: false,
          toggleReason: 'Protected reliability service — manage from System Health menu.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 8b) Permission Manager (#6) & Privacy Shield (#5)
      if (!permissionsState._providerError && permissionsState.available !== 'unknown') {
        const shieldOn = permissionsState.shieldEnabled !== false;
        const activeGrants = Number(permissionsState.activeGrants) || 0;
        items.push(makeRecord({
          id: 'builtin:permissions_privacy',
          kind: 'builtin',
          label: 'Permissions & Privacy Shield',
          labelHi: 'अनुमतियाँ व प्राइवेसी शील्ड',
          aliases: ['privacy shield', 'permissions', 'प्राइवेसी शील्ड', 'अनुमतियाँ'],
          description: 'Separate read/save/send_online/install permissions + pre-send secret & private-file redaction.',
          example: '“Privacy Shield चालू है?”',
          helpLocation: 'Tray → Permissions & Privacy Shield',
          installed: true,
          enabled: shieldOn,
          usable: shieldOn,
          registered: true,
          version,
          device: 'both',
          sessionScope: shieldOn ? 'shield_active' : 'shield_off',
          source: 'builtin',
          status: shieldOn ? 'ready' : 'off',
          reasonCode: shieldOn ? 'privacy_shield_active' : 'privacy_shield_off',
          reasonText: shieldOn
            ? `Privacy Shield चालू है (${activeGrants} सक्रिय सत्र मंज़ूरी; प्रोजेक्ट/लॉक बदलने पर स्वतः रद्द)।`
            : 'Privacy Shield अभी बंद है।',
          nextStep: 'Tray → Permissions & Privacy Shield खोलकर नीतियाँ या निजी मार्कर बदलें।',
          requiredPermissions: ['desktop_owner'],
          canToggle: false,
          toggleReason: 'Security control — configure from Tray → Permissions & Privacy Shield.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 8c) Emergency Stop (#20) & Action History (#16)
      if (!actionsState._providerError && actionsState.available !== 'unknown') {
        const total = Number(actionsState.total) || 0;
        const active = Number(actionsState.activeCount) || 0;
        const queued = Number(actionsState.queuedJobs) || 0;
        items.push(makeRecord({
          id: 'builtin:emergency_stop_history',
          kind: 'builtin',
          label: 'Emergency Stop & Action History',
          labelHi: 'इमरजेंसी स्टॉप व एक्शन हिस्ट्री',
          aliases: ['emergency stop', 'action history', 'इमरजेंसी स्टॉप', 'एक्शन हिस्ट्री'],
          description: 'Single-command stop for all active & queued work + honest local record of completed vs already-sent vs stopped steps.',
          example: '“Action History dikhao” / Tray → Emergency Stop All Work',
          helpLocation: 'Tray → Emergency Stop All Work / Action History & Emergency Stop',
          installed: true,
          enabled: true,
          usable: true,
          registered: true,
          version,
          device: 'desktop',
          sessionScope: 'desktop',
          source: 'builtin',
          status: 'ready',
          reasonCode: active > 0 || queued > 0 ? 'work_active' : 'ready',
          reasonText: `${total} स्थानीय एक्शन रिकॉर्ड (${active} सक्रिय, ${queued} कतारबद्ध)।`,
          nextStep: 'Tray → Action History & Emergency Stop खोलकर पूरा हिसाब देखें या सभी काम रोकें।',
          canToggle: false,
          toggleReason: 'Safety control — always active.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 8d) Preview Mode (#51) & Universal Undo (#17)
      if (!previewUndoState._providerError && previewUndoState.available !== 'unknown') {
        const pending = Number(previewUndoState.pendingPreviews) || 0;
        const undoable = Number(previewUndoState.undoableCount) || 0;
        items.push(makeRecord({
          id: 'builtin:preview_undo',
          kind: 'builtin',
          label: 'Preview Mode & Universal Undo',
          labelHi: 'प्रीव्यू मोड व यूनिवर्सल अंडू',
          aliases: ['preview mode', 'universal undo', 'प्रीव्यू मोड', 'यूनिवर्सल अंडू', 'undo'],
          description: 'Shows files, destination, impact & upfront irreversibility warnings before changes; offers hash-verified Undo only for reversible local actions without overwriting later owner edits.',
          example: '“Universal Undo dikhao” / Tray → Preview Mode & Universal Undo',
          helpLocation: 'Tray → Preview Mode & Universal Undo',
          installed: true,
          enabled: true,
          usable: true,
          registered: true,
          version,
          device: 'desktop',
          sessionScope: 'desktop',
          source: 'builtin',
          status: 'ready',
          reasonCode: undoable > 0 ? 'undo_available' : 'ready',
          reasonText: `${pending} लंबित प्रीव्यू · ${undoable} सुरक्षित Undo के लिए तैयार (बाद में किया गया आपका एडिट सुरक्षित रहता है)।`,
          nextStep: 'Tray → Preview Mode & Universal Undo खोलें।',
          canToggle: false,
          toggleReason: 'Safety control — always active.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 8e) Sandbox / Test Mode (#18) & Automatic Testing (#10)
      if (!sandboxState._providerError && sandboxState.available !== 'unknown') {
        const sbReady = sandboxState.available === true;
        const passed = Number(sandboxState.passedSuites) || 0;
        const blocked = Number(sandboxState.blockedSuites) || 0;
        items.push(makeRecord({
          id: 'builtin:sandbox_testing',
          kind: 'builtin',
          label: 'Sandbox & Automatic Testing',
          labelHi: 'सैंडबॉक्स व ऑटोमैटिक टेस्टिंग',
          aliases: ['sandbox', 'test mode', 'automatic testing', 'सैंडबॉक्स', 'ऑटोमैटिक टेस्टिंग'],
          description: 'Isolated zero-key, no-network child-process sandbox with synthetic fixtures, timeouts & mandatory test install gate.',
          example: '“Sandbox status batao” / Tray → Sandbox & Automatic Testing',
          helpLocation: 'Tray → Sandbox & Automatic Testing',
          installed: true,
          enabled: sbReady,
          usable: sbReady,
          registered: sbReady,
          version,
          device: 'desktop',
          sessionScope: 'desktop',
          source: 'builtin',
          status: sbReady ? 'ready' : 'unavailable',
          reasonCode: sbReady ? 'sandbox_ready' : 'sandbox_unavailable',
          reasonText: sbReady
            ? `अलग सैंडबॉक्स तैयार (शून्य API key, नेटवर्क बंद · ${passed} पास, ${blocked} अवरुद्ध रिपोर्ट)।`
            : 'सैंडबॉक्स रनटाइम अनुपलब्ध — असुरक्षित इंस्टॉल स्वतः अवरुद्ध है।',
          nextStep: 'Tray → Sandbox & Automatic Testing खोलकर सिंथेटिक जाँच चलाएँ।',
          canToggle: false,
          toggleReason: 'Security gate — cannot be bypassed.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 8f) Update Manager (#19)
      if (!updateMgrState._providerError && updateMgrState.available !== 'unknown') {
        const projVer = sanitizeText(updateMgrState.projectVersion || 'unknown', 24);
        const instVer = sanitizeText(updateMgrState.installedVersion || 'unknown', 24);
        const synced = updateMgrState.inSync === true;
        const backups = Number(updateMgrState.rollbackCount) || 0;
        items.push(makeRecord({
          id: 'builtin:update_manager',
          kind: 'builtin',
          label: 'Update Manager',
          labelHi: 'अपडेट मैनेजर',
          aliases: ['update manager', 'updates', 'rollback', 'अपडेट मैनेजर'],
          description: 'Separates Project Test vs Installed Desktop copies, verifies package hashes & tests, shows release notes & rollback backups, and re-reads live disk version.',
          example: '“Update Manager dikhao” / Tray → Update Manager',
          helpLocation: 'Tray → Update Manager',
          installed: true,
          enabled: true,
          usable: true,
          registered: true,
          version,
          device: 'desktop',
          sessionScope: 'desktop',
          source: 'builtin',
          status: 'ready',
          reasonCode: synced ? 'copies_in_sync' : 'copies_separated',
          reasonText: `Project Test v${projVer} · Installed Desktop v${instVer} (${synced ? 'सिंक' : 'अलग-अलग'}) · ${backups} रोलबैक बैकअप।`,
          nextStep: 'Tray → Update Manager खोलकर बदलाव, हैश व रोलबैक देखें।',
          canToggle: false,
          toggleReason: 'Safety control — always active.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 8g) Skydive Companion (Guide Mode + Confirmed 1-Click Handoff)
      if (!skydiveState._providerError && skydiveState.available !== 'unknown') {
        const phase = sanitizeText(skydiveState.phase || 'idle', 24);
        const appCount = Number(skydiveState.appCount) || 9;
        items.push(makeRecord({
          id: 'builtin:skydive_companion',
          kind: 'builtin',
          label: 'Skydive Companion (Guide & Control)',
          labelHi: 'स्काईडाइव कम्पेनियन (गाइड व सुरक्षित क्लिक)',
          aliases: ['skydive', 'स्काईडाइव', 'guide mode', 'desktop guide'],
          description: 'Visual Guide Mode for 9 everyday Windows apps + explicit 2-step Confirmed Click handoff + instant 1-click Stop.',
          example: '“Skydive status batao” / Tray → Skydive Companion',
          helpLocation: 'Tray → Skydive Companion (Guide & Control)',
          installed: true,
          enabled: true,
          usable: true,
          registered: true,
          version,
          device: 'desktop',
          sessionScope: 'desktop',
          source: 'builtin',
          status: phase === 'running' || phase === 'guide_active' ? 'busy' : 'ready',
          reasonCode: phase,
          reasonText: `${appCount} रोज़मर्रा के Windows ऐप्स में Guide Mode (बिना क्लिक) + ताज़ा पुष्टि पर 1-क्लिक तैयार (स्थिति: ${phase})।`,
          nextStep: 'Tray → Skydive Companion खोलें या बोलें “सिर्फ देखो Calculator में Seven”।',
          canToggle: false,
          toggleReason: 'Desktop companion — managed safely from Tray.',
          checkedAt,
          generation: startGen,
        }));
      }

      // 9) Custom Skills Engine + Individual Installed Skills
      if (pluginsSnap?.ok && Array.isArray(pluginsSnap.plugins)) {
        const installed = [...pluginsSnap.plugins, ...(pluginsSnap.recipes || []), ...(pluginsSnap.photos || [])];
        const common = { installed: true, device: 'desktop', sessionScope: 'desktop',
          helpLocation: 'Tray → Tool Manager & Personal Plugin Store', checkedAt, generation: startGen };
        items.push(makeRecord({ ...common, id: 'builtin:plugin_store', label: 'Tool Manager & Personal Plugin Store',
          version, enabled: true, usable: true, registered: true, status: 'ready',
          description: 'Manage local plugins and custom skills.', example: 'Plugins dikhao',
          reasonText: (pluginsSnap.plugins.length + (pluginsSnap.photos?.length || 0)) + ' प्लगइन · ' + (pluginsSnap.recipes?.length || 0) + ' स्थानीय स्किल · ' + installed.filter(p => p.usable).length + ' चालू',
          requiredPermissions: ['install'], confirmation: 'owner_desktop' }));
        if (Array.isArray(pluginsSnap.recipes)) items.push(makeRecord({ ...common, id: 'builtin:skill_builder',
          label: 'Skill Builder & Smart Tool Selection', version, enabled: true, usable: true, registered: true,
          status: 'ready', description: 'Find a tool first or combine local text commands.',
          helpLocation: 'Tray → Tool Manager → Skill Builder', example: '/find-tool shabd gino',
          requiredPermissions: ['save'], confirmation: 'owner_desktop' }));
        if (pluginsSnap.photoRuntime || pluginsSnap.photoReady) {
          const issue = pluginsSnap.photoRuntime?.issue || pluginsSnap.registryIssue;
          const ready = Boolean(pluginsSnap.photoReady && !issue);
          items.push(makeRecord({ ...common, id: 'builtin:photo_builder',
            label: 'AI Tool Builder', version, enabled: ready, usable: ready, registered: ready,
            status: ready ? 'ready' : 'unavailable',
            reasonCode: ready ? 'ok' : pluginsSnap.registryIssue || pluginsSnap.photoRegistryReady === false
              ? 'registry_unavailable' : 'missing_dependency',
            reasonText: issue || '', nextStep: ready ? '' : 'Check Tool Manager, restore the missing component and refresh.',
            description: 'Prepare and test a local photo batch draft. Owner approval required.',
            helpLocation: 'Tray → Tool Manager → AI Tool Builder', example: 'Photo copies 200 KiB',
            requiredPermissions: ['install'], confirmation: 'owner_desktop' }));
        }
        const costReady = require('../api-cost').snapshot().ok;
        items.push(makeRecord({ ...common, id: 'builtin:api_cost', label: 'API Cost Manager & Smart Model Router',
          version, enabled: costReady, usable: costReady, registered: true, status: costReady ? 'ready' : 'unavailable',
          description: 'Review daily Gemini estimates and choose local or Gemini routes.',
          helpLocation: 'Tray → Tool Manager → API costs', example: '/cost',
          requiredPermissions: [], confirmation: 'owner_desktop' }));
        for (const p of installed) items.push(makeRecord({ ...common, id: 'plugin:' + p.id,
          label: p.name, kind: 'tool', source: 'personal_plugin', description: p.description,
          example: p.example, enabled: p.enabled, usable: p.usable, version: p.version,
          requiredPermissions: p.kind === 'photo' ? ['read','save'] : p.voice ? ['text_input', 'voice_count_result'] : ['text_input'],
          registered: p.usable, status: !p.enabled ? 'off' : p.usable ? 'ready' : 'unavailable',
          reasonText: p.issue || p.permissions, nextStep: 'Manage in Tool Manager.' }));
      }
      const skillsOk = Boolean(skillsSnap && skillsSnap.ok && !skillsSnap._providerError);
      const skillList = skillsOk && Array.isArray(skillsSnap.skills) ? skillsSnap.skills : [];
      items.push(makeRecord({
        id: 'builtin:custom_skills',
        kind: 'builtin',
        label: 'Custom Skills',
        labelHi: 'कस्टम स्किल्स',
        aliases: ['skills', 'custom skills', 'स्किल्स'],
        description: 'Reusable SKILL.md playbooks controlled on Desktop and enforced at runtime.',
        example: '“Kaun kaun si skills band hain?”',
        helpLocation: 'Center Hub → SKILLS / Tray → Jasmine Features & Status',
        installed: skillsOk ? true : 'unknown',
        enabled: skillsOk ? true : 'unknown',
        usable: skillsOk ? true : 'unknown',
        registered: skillsOk ? skillList.some((s) => s.usable) : 'unknown',
        version,
        device: 'desktop',
        sessionScope: 'desktop',
        source: 'builtin',
        status: skillsOk ? 'ready' : 'unknown',
        reasonCode: skillsOk ? (skillList.length ? 'skills_loaded' : 'no_custom_skills') : (skillsSnap?._providerError || skillsSnap?.reasonCode || 'skills_unreadable'),
        reasonText: skillsOk
          ? (skillList.length > 0
            ? `${skillList.length} कस्टम स्किल मिलीं (${skillList.filter((s) => s.usable).length} चालू, ${skillList.filter((s) => !s.enabled).length} बंद)।`
            : 'अभी कोई कस्टम स्किल इंस्टॉल नहीं है।')
          : 'कस्टम स्किल्स फ़ोल्डर पढ़ा नहीं जा सका।',
        nextStep: skillsOk ? 'नीचे किसी भी स्किल का स्विच बदलें या Skills कार्ड में संपादित करें।' : 'Skills फ़ोल्डर अनुमतियाँ जाँचें।',
        canToggle: false,
        toggleReason: 'Toggle individual custom skills below (no universal switch).',
        checkedAt,
        generation: startGen,
      }));

      const seenSkillIds = new Set();
      for (const skill of skillList) {
        const canonical = sanitizeText(skill?.name, 64);
        if (!canonical || seenSkillIds.has(canonical)) continue;
        seenSkillIds.add(canonical);
        const enabled = skill.enabled === true;
        const problems = Array.isArray(skill.problems) ? skill.problems.map((p) => sanitizeText(p, 160)).filter(Boolean) : [];
        const usable = enabled && problems.length === 0 && skill.usable === true;
        let status = 'ready';
        let reasonCode = 'skill_ready';
        let reasonText = 'स्किल चालू और उपयोग के लिए तैयार है।';
        let nextStep = 'वॉइस या चैट में नाम लेकर इस्तेमाल करें।';
        if (!enabled) {
          status = 'off';
          reasonCode = 'skill_disabled';
          reasonText = 'यह स्किल बंद है (सहायक इसे नहीं चला सकता; Skills कार्ड में संपादन खुला है)।';
          nextStep = 'चालू करने के लिए स्विच ऑन करें।';
        } else if (problems.length > 0 || !usable) {
          status = 'needs_setup';
          reasonCode = 'skill_invalid';
          reasonText = problems[0] || 'इस स्किल में सुधार ज़रूरी है।';
          nextStep = 'Skills कार्ड में खोलकर Save करें ताकि यह ठीक हो सके।';
        }
        const display = sanitizeText(skill.displayName || canonical, 64) || canonical;
        const aliases = display !== canonical ? [canonical, display] : [canonical];
        items.push(makeRecord({
          id: `skill:${canonical}`,
          kind: 'skill',
          label: display,
          labelHi: display,
          aliases,
          description: sanitizeText(skill.description || 'Custom user playbook', 140),
          example: `“${display} skill use karo”`,
          helpLocation: 'Center Hub → SKILLS',
          installed: true,
          enabled,
          usable,
          registered: usable,
          version: skill.modifiedAt ? `local-${skill.modifiedAt}` : 'local',
          device: 'desktop',
          sessionScope: usable ? 'desktop_voice' : 'disabled',
          source: 'custom_skill',
          status,
          reasonCode,
          reasonText,
          nextStep,
          requiredPermissions: ['desktop_skill_toggle'],
          canToggle: true,
          toggleReason: problems.length > 0 && !enabled
            ? 'Enabling requires fixing this skill in the Skills editor before assistant use.'
            : 'Owner desktop toggle (syncs with Skills editor & active voice).',
          checkedAt,
          generation: startGen,
        }));
      }

      // 10) Registered Active Session Tools
      const desktopTools = Array.isArray(sessionTools?.desktop) ? sessionTools.desktop : [];
      const mobileTools = Array.isArray(sessionTools?.mobile) ? sessionTools.mobile : [];
      const toolSeen = new Set();
      for (const entry of desktopTools) {
        const toolName = sanitizeText(typeof entry === 'string' ? entry : entry?.name, 64);
        if (!toolName || toolSeen.has(`d:${toolName}`)) continue;
        toolSeen.add(`d:${toolName}`);
        const alsoMobile = mobileTools.some((m) => sanitizeText(typeof m === 'string' ? m : m?.name, 64) === toolName);
        items.push(makeRecord({
          id: `tool:${toolName}`,
          kind: 'tool',
          label: toolName,
          labelHi: toolName,
          aliases: [toolName],
          description: sanitizeText(typeof entry === 'object' ? entry.description : 'Active session tool', 140),
          example: '',
          helpLocation: 'Active Voice / Agent Session',
          installed: true,
          enabled: true,
          usable: true,
          registered: true,
          version,
          device: alsoMobile ? 'both' : 'desktop',
          sessionScope: alsoMobile ? 'desktop+mobile' : 'desktop',
          source: 'session',
          status: 'ready',
          reasonCode: 'registered_in_session',
          reasonText: 'वर्तमान सत्र में पंजीकृत सक्रिय टूल।',
          nextStep: '',
          canToggle: false,
          toggleReason: 'Managed automatically by active session permissions.',
          checkedAt,
          generation: startGen,
        }));
      }
      for (const entry of mobileTools) {
        const toolName = sanitizeText(typeof entry === 'string' ? entry : entry?.name, 64);
        if (!toolName || toolSeen.has(`d:${toolName}`) || toolSeen.has(`m:${toolName}`)) continue;
        toolSeen.add(`m:${toolName}`);
        items.push(makeRecord({
          id: `tool:${toolName}`,
          kind: 'tool',
          label: toolName,
          labelHi: toolName,
          aliases: [toolName],
          description: sanitizeText(typeof entry === 'object' ? entry.description : 'Active mobile session tool', 140),
          example: '',
          helpLocation: 'Mobile Remote Session',
          installed: true,
          enabled: true,
          usable: true,
          registered: true,
          version,
          device: 'mobile',
          sessionScope: 'mobile',
          source: 'session',
          status: 'ready',
          reasonCode: 'registered_in_mobile_session',
          reasonText: 'मोबाइल सत्र में पंजीकृत टूल।',
          nextStep: '',
          canToggle: false,
          toggleReason: 'Managed automatically by mobile session permissions.',
          checkedAt,
          generation: startGen,
        }));
      }

      const snapshot = {
        authorized: true,
        appVersion: version,
        checkedAt,
        generation: startGen,
        device: 'desktop',
        projectId,
        helpAvailable: help.available,
        helpFallbackNote: help.available ? '' : 'Static help file unavailable; live status below is still active.',
        items,
      };
      this._cache = snapshot;
      this._cacheAccount = startAccount;
      return snapshot;
    })();

    this._inflight = { generation: startGen, accountId: startAccount, promise };
    try {
      return await promise;
    } finally {
      if (this._inflight && this._inflight.promise === promise) {
        this._inflight = null;
      }
    }
  }

  /**
   * Returns a minimal, device-scoped read-only projection.
   * `device`: 'desktop' | 'mobile' | 'voice'
   */
  async getSnapshot({ device = 'desktop', force = false } = {}) {
    const scope = ['desktop', 'mobile', 'voice'].includes(device) ? device : 'desktop';
    const base = await this._buildCanonicalSnapshot({ force });
    if (!base.authorized) {
      return { ...base, device: scope };
    }
    let projected = base.items;
    if (scope === 'mobile') {
      projected = base.items
        .filter((item) => item.device === 'mobile' || item.device === 'both')
        .map((item) => ({
          ...item,
          canToggle: false,
          toggleReason: 'Desktop-only control — cannot be changed from mobile.',
        }));
    } else if (scope === 'voice') {
      projected = base.items.filter(item => item.source !== 'personal_plugin').map((item) => ({
        ...item,
        canToggle: false,
        toggleReason: 'Use Desktop Feature Manager to toggle skills.',
      }));
    } else {
      projected = base.items.map((item) => ({ ...item }));
    }
    return {
      ...base,
      device: scope,
      items: projected,
    };
  }

  /**
   * Compact, sanitized status summary safe to pass to Voice Engine config (no large catalog dump,
   * no private paths, no SKILL.md bodies).
   */
  async getCompactVoiceSummary() {
    const snap = await this.getSnapshot({ device: 'voice' });
    if (!snap.authorized) return '';
    const byId = new Map(snap.items.map((i) => [i.id, i]));
    const skills = snap.items.filter((i) => i.kind === 'skill');
    const readySkills = skills.filter((s) => s.status === 'ready').map((s) => s.label).slice(0, 12);
    const offSkills = skills.filter((s) => s.enabled === false).map((s) => s.label).slice(0, 12);
    const invalidSkills = skills.filter((s) => s.enabled === true && s.status !== 'ready').map((s) => s.label).slice(0, 8);
    const mb = byId.get('builtin:mobile_bridge');
    const mem = byId.get('builtin:memory');
    const sc = byId.get('builtin:screen_control');
    const lines = [
      `Live capability snapshot (app ${snap.appVersion}, gen ${snap.generation}):`,
      `- Memory: ${mem ? `${mem.status} (${mem.reasonCode})` : 'unknown'}`,
      `- Mobile Bridge: ${mb ? `${mb.status} (${mb.reasonCode})` : 'unknown'}`,
      `- Screen Control: ${sc ? `${sc.status} (${sc.reasonCode})` : 'unknown'}`,
      `- Custom Skills ready (${readySkills.length}): ${readySkills.join(', ') || 'none'}`,
      `- Custom Skills off (${offSkills.length}): ${offSkills.join(', ') || 'none'}`,
    ];
    if (invalidSkills.length) {
      lines.push(`- Custom Skills needing fix (${invalidSkills.length}): ${invalidSkills.join(', ')}`);
    }
    return lines.map((l) => sanitizeText(l, 200)).filter(Boolean).join('\n').slice(0, 900);
  }

  /**
   * Answers a read-only capability question deterministically with zero cloud calls.
   * Returns `{ handled: false }` if the text is not a clear capability query.
   */
  async answerLocalQuery(rawText, { device = 'desktop' } = {}) {
    const intent = matchCapabilityIntent(rawText);
    if (!intent) return { handled: false };
    const snap = await this.getSnapshot({ device });
    if (!snap.authorized) {
      return {
        handled: true,
        authorized: false,
        text: snap.reasonCode === 'locked'
          ? 'Jasmine अभी लॉक है। अनलॉक करने के बाद क्षमता स्थिति देखें।'
          : 'क्षमता स्थिति देखने के लिए पहले साइन-इन करें।',
        intent,
        snapshot: snap,
      };
    }
    return {
      handled: true,
      authorized: true,
      text: formatCapabilityAnswer(snap, intent),
      intent,
      snapshot: snap,
    };
  }
}

module.exports = {
  CapabilityRegistry,
  matchCapabilityIntent,
  formatCapabilityAnswer,
  sanitizeText,
  VALID_STATUSES,
};
