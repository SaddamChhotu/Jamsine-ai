'use strict';

/**
 * Skydive Sub-50ms Local Fast-Path & Dry-Run Planner
 *
 * Inspired by ZeroDrag & Open-Skydive fast-path navigation, built 100% natively
 * for Jasmine with zero external binaries and zero shell-eval risk:
 *   - Opens verified everyday Windows apps directly (<50ms, ₹0 API cost).
 *   - Opens ANY valid http/https website URL, domain, or Google/YouTube search
 *     directly via `shell.openExternal` with no site whitelist restriction
 *     (only dangerous non-web schemes like file:, javascript:, data: are blocked).
 *   - Produces deterministic read-only Dry-Run plans (zero clicks, zero side effects)
 *     so the owner can inspect how any task will run before acting.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { parseGuide, parseVoiceGuide } = require('../computer-overlay');

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u;
const SENSITIVE_TASK_RE = /\b(pay|payment|upi|bank|transfer|delete|remove|format|password|otp|pin|send\s+email|submit\s+order|buy|checkout)\b|भुगतान|पेमेंट|डिलीट|हटा|पासवर्ड|ओटीपी/i;

const APP_SPECS = Object.freeze([
  {
    id: 'Calculator',
    label: 'Calculator',
    exe: 'calc.exe',
    aliases: ['calculator', 'calc', 'कैलकुलेटर', 'केलकुलेटर'],
  },
  {
    id: 'Notepad',
    label: 'Notepad',
    exe: 'notepad.exe',
    aliases: ['notepad', 'नोटपैड'],
  },
  {
    id: 'Paint',
    label: 'Paint',
    exe: 'mspaint.exe',
    aliases: ['paint', 'ms paint', 'mspaint', 'पेंट'],
  },
  {
    id: 'Settings',
    label: 'Windows Settings',
    uri: 'ms-settings:',
    aliases: ['settings', 'windows settings', 'setting', 'सेटिंग्स', 'सेटिंग'],
  },
  {
    id: 'Chrome',
    label: 'Google Chrome',
    exeCandidates: (env) => [
      path.join(env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ],
    exeFallback: 'chrome.exe',
    aliases: ['chrome', 'google chrome', 'क्रोम'],
  },
  {
    id: 'Edge',
    label: 'Microsoft Edge',
    exeCandidates: (env) => [
      path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ],
    exeFallback: 'msedge.exe',
    aliases: ['edge', 'microsoft edge', 'ms edge', 'एज'],
  },
  {
    id: 'VS Code',
    label: 'VS Code',
    exeCandidates: (env) => [
      path.join(env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(env.ProgramFiles || 'C:\\Program Files', 'Microsoft VS Code', 'Code.exe'),
    ],
    exeFallback: 'Code.exe',
    aliases: ['vs code', 'vscode', 'visual studio code', 'वीएस कोड'],
  },
  {
    id: 'Word',
    label: 'Microsoft Word',
    exeCandidates: (env) => [
      path.join(env.ProgramFiles || 'C:\\Program Files', 'Microsoft Office', 'root', 'Office16', 'WINWORD.EXE'),
      path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Office', 'root', 'Office16', 'WINWORD.EXE'),
    ],
    exeFallback: 'winword.exe',
    aliases: ['word', 'ms word', 'microsoft word', 'वर्ड'],
  },
  {
    id: 'Excel',
    label: 'Microsoft Excel',
    exeCandidates: (env) => [
      path.join(env.ProgramFiles || 'C:\\Program Files', 'Microsoft Office', 'root', 'Office16', 'EXCEL.EXE'),
      path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Office', 'root', 'Office16', 'EXCEL.EXE'),
    ],
    exeFallback: 'excel.exe',
    aliases: ['excel', 'ms excel', 'microsoft excel', 'एक्सेल'],
  },
]);

const SITE_SHORTCUTS = Object.freeze({
  youtube: 'https://www.youtube.com',
  'यूट्यूब': 'https://www.youtube.com',
  google: 'https://www.google.com',
  'गूगल': 'https://www.google.com',
  gmail: 'https://mail.google.com',
  'जीमेल': 'https://mail.google.com',
  maps: 'https://maps.google.com',
  'google maps': 'https://maps.google.com',
  github: 'https://github.com',
  chatgpt: 'https://chatgpt.com',
  gemini: 'https://gemini.google.com',
  whatsapp: 'https://web.whatsapp.com',
  'whatsapp web': 'https://web.whatsapp.com',
  wikipedia: 'https://www.wikipedia.org',
  facebook: 'https://www.facebook.com',
  instagram: 'https://www.instagram.com',
  twitter: 'https://x.com',
  linkedin: 'https://www.linkedin.com',
  amazon: 'https://www.amazon.in',
  flipkart: 'https://www.flipkart.com',
  canva: 'https://www.canva.com',
  drive: 'https://drive.google.com',
  'google drive': 'https://drive.google.com',
});

const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?::\d{1,5})?(?:\/[^\s"'<>]*)?$/i;
const EXPLICIT_URL_RE = /(https?:\/\/[^\s"'<>]+)/i;
const FORBIDDEN_SCHEME_RE = /^\s*(?:file|javascript|data|vbscript|ms-msdt|search-ms|cmd|powershell|shell):/i;

function normalizeText(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s || s.length > 500 || CONTROL_CHAR_RE.test(s)) return '';
  return s.replace(/\s+/g, ' ');
}

function validateWebUrl(rawUrl) {
  const trimmed = normalizeText(rawUrl);
  if (!trimmed || FORBIDDEN_SCHEME_RE.test(trimmed)) return null;
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (!DOMAIN_RE.test(candidate)) return null;
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function stripLaunchVerbs(text) {
  return text
    .replace(/^(?:please\s+|plz\s+|कृपया\s+|जरा\s+|ज़रा\s+)?/i, '')
    .replace(/^(?:open|launch|start|run|go\s+to|visit|browse|kholo|khol\s+do|chalao|chala\s+do|खोलो|खोल\s+दो|चलाओ)\s+/i, '')
    .replace(/\s+(?:open|launch|start|kholo|khol\s+do|kholna|khol\s+de|chalao|chala\s+do|खोलो|खोल\s+दो|चलाओ|चला\s+दो)$/i, '')
    .replace(/^(?:chrome|edge|browser)\s+(?:mein|me|me\s+jakar|में)\s+/i, '')
    .trim();
}

function findAppSpec(text) {
  const lower = text.toLowerCase();
  for (const app of APP_SPECS) {
    if (app.id.toLowerCase() === lower || app.aliases.includes(lower)) return app;
  }
  return null;
}

/**
 * Parse a user command into a safe sub-50ms Local Fast-Path action, or null.
 */
function parseFastPathCommand(raw) {
  const text = normalizeText(raw);
  if (!text) return null;
  if (FORBIDDEN_SCHEME_RE.test(text)) {
    return { kind: 'blocked', reason: 'unsafe_scheme', messageHi: 'सुरक्षा कारण से केवल सामान्य वेबसाइट (http/https) या सत्यापित Windows ऐप ही खोले जा सकते हैं।' };
  }

  // 1. Explicit http/https URL anywhere in command
  const urlMatch = text.match(EXPLICIT_URL_RE);
  if (urlMatch) {
    const cleanUrl = validateWebUrl(urlMatch[1].replace(/[.,!?;:)]+$/, ''));
    if (cleanUrl) {
      return {
        kind: 'open_url',
        url: cleanUrl,
        label: new URL(cleanUrl).hostname,
        summaryHi: `वेबसाइट "${new URL(cleanUrl).hostname}" सीधे ब्राउज़र में खुलेगी (<50ms, ₹0 API)।`,
      };
    }
  }

  // 2. Direct YouTube search: "YouTube par <query> search/chalao/dekho" or "search youtube <query>"
  const ytMatch = text.match(/^(?:youtube|यूट्यूब)\s+(?:par|pe|mein|me|पर|में)\s+(.+?)(?:\s+(?:search|dekho|chalao|play|kholo|खोजो|चलाओ|दिखाओ))?$/i)
    || text.match(/^(?:search|play)\s+(?:on\s+)?youtube\s+(.+)$/i);
  if (ytMatch && ytMatch[1].trim()) {
    const q = ytMatch[1].trim();
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
    return {
      kind: 'open_url',
      url,
      label: `YouTube: ${q}`,
      summaryHi: `YouTube पर "${q}" सीधे खुलेगा (<50ms, ₹0 API)।`,
    };
  }

  // 3. Direct Google search: "Google par <query> search karo" or "google search <query>"
  const googleMatch = text.match(/^(?:google|गूगल)\s+(?:par|pe|mein|me|पर|में)\s+(.+?)(?:\s+(?:search\s+karo|search|khojo|dekho|खोजो|सर्च\s+करो))?$/i)
    || text.match(/^(?:google\s+search|search\s+google|search\s+on\s+google)\s+(.+)$/i);
  if (googleMatch && googleMatch[1].trim()) {
    const q = googleMatch[1].trim();
    const url = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
    return {
      kind: 'open_url',
      url,
      label: `Google: ${q}`,
      summaryHi: `Google पर "${q}" सीधे खुलेगा (<50ms, ₹0 API)।`,
    };
  }

  const core = stripLaunchVerbs(text);
  if (!core) return null;

  // 4. Verified Windows app
  const app = findAppSpec(core);
  if (app) {
    return {
      kind: 'open_app',
      appId: app.id,
      label: app.label,
      summaryHi: `"${app.label}" सीधे Windows पर खुलेगा (<50ms, ₹0 API)।`,
    };
  }

  // 5. Named website shortcut (YouTube, Google, Gmail, WhatsApp, GitHub, etc.)
  const lowerCore = core.toLowerCase();
  if (SITE_SHORTCUTS[lowerCore]) {
    const url = SITE_SHORTCUTS[lowerCore];
    return {
      kind: 'open_url',
      url,
      label: new URL(url).hostname,
      summaryHi: `"${new URL(url).hostname}" सीधे ब्राउज़र में खुलेगा (<50ms, ₹0 API)।`,
    };
  }

  // 6. Any bare domain / path typed by the user (e.g. "drfone.wondershare.net" or "open canva.com")
  const domainCandidate = core.replace(/[.,!?;:)]+$/, '');
  const anyDomainUrl = validateWebUrl(domainCandidate);
  if (anyDomainUrl) {
    return {
      kind: 'open_url',
      url: anyDomainUrl,
      label: new URL(anyDomainUrl).hostname,
      summaryHi: `वेबसाइट "${new URL(anyDomainUrl).hostname}" सीधे ब्राउज़र में खुलेगी (<50ms, ₹0 API)।`,
    };
  }

  return null;
}

function resolveAppExecutable(app, env = process.env, existsSync = fs.existsSync) {
  if (app.uri) return { type: 'uri', target: app.uri };
  if (app.exe) return { type: 'exe', target: app.exe };
  if (typeof app.exeCandidates === 'function') {
    for (const candidate of app.exeCandidates(env)) {
      if (candidate && existsSync(candidate)) {
        return { type: 'exe', target: candidate };
      }
    }
  }
  return { type: 'exe', target: app.exeFallback };
}

/**
 * Execute a parsed Fast-Path action safely without shell evaluation.
 */
async function executeFastPath(action, { shell = null, spawnFn = spawn, env = process.env, existsSync = fs.existsSync } = {}) {
  const started = Date.now();
  if (!action || action.kind === 'blocked') {
    return {
      ok: false,
      reason: action?.reason || 'invalid_action',
      elapsedMs: Date.now() - started,
      messageHi: action?.messageHi || 'यह कमांड Fast-Path के लिए मान्य नहीं है।',
    };
  }

  if (action.kind === 'open_url') {
    const cleanUrl = validateWebUrl(action.url);
    if (!cleanUrl) {
      return {
        ok: false,
        reason: 'unsafe_url',
        elapsedMs: Date.now() - started,
        messageHi: 'केवल वैध http/https वेबसाइट URL ही खोले जा सकते हैं।',
      };
    }
    if (!shell || typeof shell.openExternal !== 'function') {
      return {
        ok: false,
        reason: 'shell_unavailable',
        elapsedMs: Date.now() - started,
        messageHi: 'ब्राउज़र लॉन्चर उपलब्ध नहीं है।',
      };
    }
    await shell.openExternal(cleanUrl);
    return {
      ok: true,
      kind: 'open_url',
      target: cleanUrl,
      elapsedMs: Date.now() - started,
      messageHi: `⚡ "${action.label || cleanUrl}" सीधे खुल गया (${Date.now() - started}ms · ₹0 API)।`,
    };
  }

  if (action.kind === 'open_app') {
    const app = APP_SPECS.find((a) => a.id === action.appId);
    if (!app) {
      return {
        ok: false,
        reason: 'unknown_app',
        elapsedMs: Date.now() - started,
        messageHi: 'यह ऐप Fast-Path सूची में नहीं है।',
      };
    }
    const resolved = resolveAppExecutable(app, env, existsSync);
    if (resolved.type === 'uri') {
      if (!shell || typeof shell.openExternal !== 'function') {
        return { ok: false, reason: 'shell_unavailable', elapsedMs: Date.now() - started, messageHi: 'Windows Settings लॉन्चर उपलब्ध नहीं है।' };
      }
      await shell.openExternal(resolved.target);
    } else {
      const child = spawnFn(resolved.target, [], {
        detached: true,
        windowsHide: true,
        stdio: 'ignore',
        shell: false,
      });
      if (child && typeof child.unref === 'function') child.unref();
    }
    return {
      ok: true,
      kind: 'open_app',
      target: app.id,
      elapsedMs: Date.now() - started,
      messageHi: `⚡ "${app.label}" सीधे खुल गया (${Date.now() - started}ms · ₹0 API)।`,
    };
  }

  return {
    ok: false,
    reason: 'unsupported_kind',
    elapsedMs: Date.now() - started,
    messageHi: 'यह Fast-Path एक्शन समर्थित नहीं है।',
  };
}

/**
 * Pure read-only Dry-Run planner: NEVER clicks, NEVER opens apps/URLs, NEVER calls cloud APIs.
 */
function planDryRun(raw) {
  const text = normalizeText(raw);
  if (!text) {
    return {
      ok: false,
      reason: 'empty',
      messageHi: 'Dry-Run देखने के लिए कोई कमांड या काम लिखें (उदाहरण: "YouTube kholo" या "Notepad mein Save dikhao")।',
    };
  }

  // 1. Check Guide Mode command first
  const parsedGuide = parseGuide(text);
  const guide = (parsedGuide && !parsedGuide.invalid) ? parsedGuide : parseVoiceGuide(text);
  if (guide && !guide.invalid) {
    return {
      ok: true,
      route: 'guide',
      routeLabelHi: 'Guide Mode (सिर्फ़ स्क्रीन पर दिखाएगा · 0 क्लिक)',
      estimatedSpeed: '<1s · ₹0 API',
      reversible: true,
      sensitiveWarning: false,
      target: `${guide.title} → ${guide.name}`,
      steps: [
        `1. "${guide.title}" विंडो और उसका असली Windows .exe सत्यापित होगा।`,
        `2. "${guide.name}" कंट्रोल पर click-through तीर व घेरा 5 सेकंड तक दिखेगा।`,
        '3. कोई माउस क्लिक या कीबोर्ड इनपुट नहीं भेजा जाएगा।',
      ],
      messageHi: 'Dry-Run तैयार है — यह Read-Only Guide Mode से चलेगा (0 क्लिक, ₹0 API)।',
    };
  }

  // 2. Check Sub-50ms Fast-Path
  const fast = parseFastPathCommand(text);
  if (fast && fast.kind === 'blocked') {
    return {
      ok: false,
      route: 'blocked',
      reason: fast.reason,
      messageHi: fast.messageHi,
    };
  }
  if (fast) {
    return {
      ok: true,
      route: 'fast_path',
      routeLabelHi: 'Sub-50ms Local Fast-Path (सीधा लॉन्च · ₹0 API)',
      estimatedSpeed: '<50ms · ₹0 API',
      reversible: true,
      sensitiveWarning: false,
      fastAction: fast,
      target: fast.kind === 'open_url' ? fast.url : fast.label,
      steps: [
        `1. लोकल Fast-Path में पहचाना गया: ${fast.summaryHi}`,
        '2. कोई स्क्रीनशॉट या क्लाउड विज़न कॉल नहीं होगी।',
        '3. FaceLock व Emergency Stop जाँच के बाद सीधा लॉन्च होगा।',
      ],
      messageHi: 'Dry-Run तैयार है — यह काम Local Fast-Path से <50ms में और ₹0 API खर्च पर हो सकता है!',
    };
  }

  // 3. General Desktop Automation (Agent S3 with full safety stack)
  const sensitive = SENSITIVE_TASK_RE.test(text);
  return {
    ok: true,
    route: 'agent_s3',
    routeLabelHi: 'Agent S3 सुरक्षित डेस्कटॉप ऑटोमेशन (पुष्टि व Esc सुरक्षा के साथ)',
    estimatedSpeed: 'Multi-step · Vision + OCR Cache',
    reversible: !sensitive,
    sensitiveWarning: sensitive,
    target: text,
    steps: [
      '1. प्राइवेसी जाँच: पासवर्ड/Incognito विंडो सामने होने पर रुकेगा, और side-by-side होने पर स्क्रीनशॉट में काला मास्क लगेगा।',
      '2. Agent S3 स्क्रीन पढ़ेगा (OCR Hash Cache से तेज़) और एक-एक सुरक्षित कदम योजना बनाएगा।',
      '3. target_guard.RowProof हर क्लिक से पहले सही विंडो व बटन की पुष्टि करेगा।',
      sensitive
        ? '4. ⚠️ संवेदनशील कार्य (पेमेंट/डिलीट/पासवर्ड/भेजना) पहचाना गया — बिना ताज़ा अनुमति के ऑटो-कन्फ़र्म नहीं होगा।'
        : '4. किसी भी पल Esc दबाने या माउस हिलाने पर नियंत्रण तुरंत आपके हाथ में आ जाएगा।',
    ],
    messageHi: sensitive
      ? 'Dry-Run तैयार है — ⚠️ यह संवेदनशील कार्य लग रहा है; केवल ताज़ा पुष्टि के साथ ही आगे बढ़ें।'
      : 'Dry-Run तैयार है — कोई क्लिक या बदलाव नहीं किया गया है।',
  };
}

module.exports = {
  APP_SPECS,
  SITE_SHORTCUTS,
  validateWebUrl,
  parseFastPathCommand,
  executeFastPath,
  planDryRun,
};
