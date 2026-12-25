'use strict';

// ═══════════════════════════════════════════════════════════════
//  Desktop Silent Text Chat, Smart Auto-Title & Model Switcher
//
//  Provides instant, silent, streaming ChatGPT/Gemini-style text
//  replies directly via @google/genai (primary -> backup key
//  failover, project instructions + UTF-8 file excerpts, abort/
//  stop support) without starting the Python Voice Engine or mic.
// ═══════════════════════════════════════════════════════════════

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const keyStore = require('./key-store');
const costs = require('./api-cost');
const { localReply } = require('../../dist/local-recovery');
const {
  DEFAULT_GEMINI_MODEL,
  getSelectedGeminiModel,
  routeChat, createGeminiCatalog, isGeminiChatModel, manualThinking, readTokenUsage,
  thinkingForGeminiModel,
  isFatalGeminiKeyError,
} = require('./gemini-models');
const { projectContext } = require('./organization');

const CURATED_MODELS = [
    { id: 'gemini-helium', label: 'Gemini Helium', badge: 'New' },
    { id: 'gemini-4-neon', label: 'Gemini Neon', badge: 'Fast' },
    { id: 'gemini-4-argon', label: 'Gemini Argon', badge: '' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', badge: 'Default' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', badge: 'Pro' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', badge: 'Fast' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', badge: 'Lite' },
];

const THINKING_LEVELS = ['low', 'medium', 'high'];
const MAX_HISTORY_TURNS = 30;
const MAX_TEXT_ATTACH_CHARS = 24000;
const MAX_BINARY_BASE64_CHARS = 20 * 1024 * 1024;
const MAX_DISK_BINARY_BYTES = 15 * 1024 * 1024;
const MAX_DISK_TEXT_BYTES = 50 * 1024 * 1024;
const SAFE_MODEL_RE = /^[a-zA-Z0-9._-]{3,80}$/;
const TEXT_CODE_EXT_RE = /\.(txt|md|markdown|csv|tsv|json|xml|html?|css|scss|js|mjs|cjs|ts|tsx|jsx|py|java|c|cpp|h|hpp|cs|go|rs|dart|sql|log|ya?ml|toml|ini|sh|ps1|bat|cmd)$/i;
const AUDIO_EXT_MIME = {
  '.mp3': 'audio/mpeg',
  '.mpeg': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
};

function isSafeAttachmentDiskPath(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return false;
  const resolved = path.resolve(filePath.trim());
  const lower = resolved.toLowerCase();
  const base = path.basename(lower);
  if (base === '.env' || base.startsWith('.env.') || /\.(pem|key|p12|pfx|jks|keystore)$/i.test(base)) return false;
  if (/\\windows\\|\\program files|\\appdata\\roaming\\jasmine_ai\\|\\appdata\\local\\(?:google\\chrome|microsoft\\edge)\\user data\\|\\\.ssh\\|\\\.aws\\|\\\.gnupg\\/i.test(lower)) return false;
  return true;
}

function readSafeAttachmentFromDisk(filePath, maxBytes, prefixBytes = 0) {
  if (!isSafeAttachmentDiskPath(filePath)) return null;
  try {
    const resolved = path.resolve(filePath.trim());
    if (!isSafeAttachmentDiskPath(fs.realpathSync(resolved))) return null;
    const st = fs.statSync(resolved);
    if (!st.isFile() || st.size <= 0 || st.size > maxBytes) return null;
    if (!prefixBytes) return fs.readFileSync(resolved);
    const fd = fs.openSync(resolved, 'r');
    try {
      const buf = Buffer.alloc(Math.min(st.size, prefixBytes));
      return buf.subarray(0, fs.readSync(fd, buf, 0, buf.length, 0));
    } finally { fs.closeSync(fd); }
  } catch {
    return null;
  }
}

function extractMessageText(m) {
  if (!m || typeof m !== 'object') return '';
  if (typeof m.text === 'string' && m.text.trim()) return m.text.trim();
  if (typeof m.content === 'string' && m.content.trim()) return m.content.trim();
  if (Array.isArray(m.steps) && m.steps.length > 0) {
    const parts = m.steps
      .filter((s) => s && s.type === 'response' && typeof s.content === 'string' && s.content.trim())
      .map((s) => s.content.trim());
    if (parts.length > 0) return parts.join('\n\n');
  }
  return '';
}

function extractGroundingSources(chunkOrRes) {
  const out = [];
  const seen = new Set();
  const cands = Array.isArray(chunkOrRes?.candidates) ? chunkOrRes.candidates : [];
  for (const cand of cands) {
    const chunks = cand?.groundingMetadata?.groundingChunks;
    if (!Array.isArray(chunks)) continue;
    for (const ch of chunks) {
      const web = ch?.web;
      const uri = typeof web?.uri === 'string' ? web.uri.trim() : '';
      if (!uri || !/^https?:\/\//i.test(uri) || seen.has(uri)) continue;
      seen.add(uri);
      let title = typeof web?.title === 'string' ? web.title.trim() : '';
      if (!title) {
        try { title = new URL(uri).hostname.replace(/^www\./i, ''); } catch { title = 'Source'; }
      }
      out.push({ title: title.slice(0, 80), uri });
      if (out.length >= 6) return out;
    }
  }
  return out;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const cp = Number(n);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => {
      const cp = parseInt(h, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    });
}

function readZipXmlEntries(buf, matcher) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return [];
  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end
  const minPos = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minPos; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) return [];
  const totalEntries = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const cdSize = buf.readUInt32LE(eocd + 12);
  if (cdOffset + cdSize > buf.length || totalEntries > 2000) return [];

  const out = [];
  let pos = cdOffset;
  let totalUncompressed = 0;
  const MAX_TOTAL_BYTES = 4 * 1024 * 1024;
  const MAX_ENTRY_BYTES = 1.5 * 1024 * 1024;

  for (let i = 0; i < totalEntries && pos + 46 <= cdOffset + cdSize; i += 1) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const entryName = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    if (!matcher(entryName)) continue;
    if (uncompSize > MAX_ENTRY_BYTES || totalUncompressed + uncompSize > MAX_TOTAL_BYTES) continue;
    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;
    const lNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    if (dataStart + compSize > buf.length) continue;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    try {
      const content = method === 0
        ? raw
        : method === 8
          ? zlib.inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES })
          : null;
      if (!content) continue;
      totalUncompressed += content.length;
      out.push({ name: entryName, xml: content.toString('utf8') });
      if (out.length >= 60) break;
    } catch { /* skip corrupt/unsupported entry */ }
  }
  return out;
}

function extractOfficeDocumentText(buf, ext) {
  const kind = String(ext || '').toLowerCase();
  if (!Buffer.isBuffer(buf) || buf.length < 22) return '';

  if (kind === '.docx') {
    const entries = readZipXmlEntries(buf, (n) => n === 'word/document.xml' || /^word\/(?:header|footer)\d*\.xml$/i.test(n));
    const doc = entries.find((e) => e.name === 'word/document.xml') || entries[0];
    if (!doc) return '';
    const paras = doc.xml
      .replace(/<w:tab\b[^>]*\/>/g, '\t')
      .replace(/<w:br\b[^>]*\/>/g, '\n')
      .split(/<\/w:p>/i)
      .map((p) => {
        const runs = [...p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gi)].map((m) => decodeXmlEntities(m[1]));
        return runs.join('').trim();
      })
      .filter(Boolean);
    return paras.join('\n').trim();
  }

  if (kind === '.xlsx') {
    const entries = readZipXmlEntries(buf, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/i.test(n));
    const sharedEntry = entries.find((e) => e.name === 'xl/sharedStrings.xml');
    const shared = [];
    if (sharedEntry) {
      for (const si of sharedEntry.xml.split(/<\/si>/i)) {
        if (!/<si\b/i.test(si)) continue;
        const txt = [...si.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi)].map((m) => decodeXmlEntities(m[1])).join('');
        shared.push(txt);
      }
    }
    const sheets = entries
      .filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name))
      .sort((a, b) => Number(a.name.match(/\d+/)?.[0] || 0) - Number(b.name.match(/\d+/)?.[0] || 0))
      .slice(0, 6);
    const out = [];
    sheets.forEach((sh, idx) => {
      const rows = [];
      for (const rowMatch of sh.xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)) {
        const cells = [];
        for (const cMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)) {
          const attrs = cMatch[1] || '';
          const body = cMatch[2] || '';
          const typeMatch = attrs.match(/\bt="([^"]+)"/i);
          const cellType = typeMatch ? typeMatch[1] : '';
          let val = '';
          if (cellType === 'inlineStr') {
            val = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi)].map((m) => decodeXmlEntities(m[1])).join('');
          } else {
            const vMatch = body.match(/<v>([\s\S]*?)<\/v>/i);
            if (vMatch) {
              val = cellType === 's' ? (shared[Number(vMatch[1])] ?? '') : decodeXmlEntities(vMatch[1]);
            }
          }
          if (val !== '') cells.push(val.replace(/\s+/g, ' ').trim());
        }
        if (cells.length) rows.push(cells.join(' | '));
        if (rows.length >= 200) break;
      }
      if (rows.length) out.push(`[Sheet ${idx + 1}]\n${rows.join('\n')}`);
    });
    return out.join('\n\n').trim();
  }

  if (kind === '.pptx') {
    const slides = readZipXmlEntries(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
      .sort((a, b) => Number(a.name.match(/\d+/)?.[0] || 0) - Number(b.name.match(/\d+/)?.[0] || 0))
      .slice(0, 40);
    const out = [];
    slides.forEach((sl, idx) => {
      const paras = sl.xml
        .split(/<\/a:p>/i)
        .map((p) => [...p.matchAll(/<a:t>([\s\S]*?)<\/a:t>/gi)].map((m) => decodeXmlEntities(m[1])).join('').trim())
        .filter(Boolean);
      if (paras.length) out.push(`[Slide ${idx + 1}]\n${paras.join('\n')}`);
    });
    return out.join('\n\n').trim();
  }

  return '';
}

function cleanFallbackTitle(prompt) {
  let s = String(prompt || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/^(?:\s*(?:hey|hi|hello|ok|okay|please|pls|sun|suno|arey|oye|my\s+jasmine|jasmine|jarvis)[,!.\s-]*)+/i, '')
    .replace(/[`*_#>"'[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) s = String(prompt || '').replace(/\s+/g, ' ').trim();
  if (!s) return 'New Chat';
  const words = s.split(' ').filter(Boolean).slice(0, 5);
  let title = words.join(' ').replace(/[?!.,:;—–-]+$/g, '').trim();
  if (title.length > 48) title = `${title.slice(0, 47).trim()}…`;
  return title || 'New Chat';
}

function sanitizeGeneratedTitle(raw, fallbackPrompt) {
  const line = String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean) || '';
  const cleaned = line
    .replace(/^(?:title\s*[:\-–]\s*)/i, '')
    .replace(/^["'“”‘’*#`]+|["'“”‘’*#`.!?,:;]+$/g, '')
    .replace(/[\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 70) {
    return cleanFallbackTitle(fallbackPrompt);
  }
  return cleaned;
}

function buildGeminiContents(history, prompt, attachments = [], notices = []) {
  const contents = [];
  const rawHistory = Array.isArray(history) ? history.slice(-MAX_HISTORY_TURNS) : [];
  for (const m of rawHistory) {
    if (!m || typeof m !== 'object' || m.localTool || m.isHidden || m.isStreaming || m.isError || m.incomplete) continue;
    const text = extractMessageText(m);
    if (!text) continue;
    if (/^\s*\[(SYSTEM_INIT_FETCH|JASMINE_AWARENESS|VISUAL HUB|SYSTEM)\b/i.test(text)) continue;
    const role = m.role === 'user' || m.sender === 'user' ? 'user' : 'model';
    if (contents.length > 0 && contents[contents.length - 1].role === role) {
      contents[contents.length - 1].parts.push({ text });
    } else {
      contents.push({ role, parts: [{ text }] });
    }
  }

  const userParts = [];
  if (Array.isArray(attachments)) {
    for (const att of attachments.slice(0, 5)) {
      if (!att || typeof att !== 'object') continue;
      let mime = String(att.mimeType || att.type || '').trim().toLowerCase();
      const name = String(att.name || 'attachment').trim().slice(0, 120);
      const ext = path.extname(name).toLowerCase();
      if ((!mime || mime === 'application/octet-stream') && AUDIO_EXT_MIME[ext]) {
        mime = AUDIO_EXT_MIME[ext];
      }
      const rawData = typeof att.data === 'string' && att.data.length > 0
        ? (att.data.includes(',') ? att.data.split(',').pop() : att.data)
        : '';

      if (ext === '.pdf') mime = 'application/pdf';
      if (mime.startsWith('image/') || mime.startsWith('audio/') || mime === 'application/pdf') {
        const b64 = rawData || readSafeAttachmentFromDisk(att.path, MAX_DISK_BINARY_BYTES)?.toString('base64');
        if (!b64 || b64.length > MAX_BINARY_BASE64_CHARS) {
          throw new Error(name + ': फ़ाइल पढ़ी नहीं गई या 15 MB से बड़ी है।');
        }
        userParts.push({ inlineData: { mimeType: mime, data: b64 } });
        continue;
      }

      let text = typeof att.textContent === 'string' ? att.textContent : '';
      if (!text.trim() && (ext === '.docx' || ext === '.xlsx' || ext === '.pptx' || /wordprocessingml|spreadsheetml|presentationml/i.test(mime))) {
        const officeExt = ext === '.docx' || ext === '.xlsx' || ext === '.pptx'
          ? ext
          : (/spreadsheetml/i.test(mime) ? '.xlsx' : /presentationml/i.test(mime) ? '.pptx' : '.docx');
        const bytes = rawData ? Buffer.from(rawData, 'base64')
          : readSafeAttachmentFromDisk(att.path, MAX_DISK_BINARY_BYTES);
        if (bytes) {
          text = extractOfficeDocumentText(bytes, officeExt);
        }
      }
      if (!text.trim() && (/^text\/|application\/(json|xml|javascript)/i.test(mime) || TEXT_CODE_EXT_RE.test(name))) {
        // Read only a UTF-8 prefix, even when the picker returns a path for large files.
        const bytes = rawData ? Buffer.from(rawData, 'base64')
          : readSafeAttachmentFromDisk(att.path, MAX_DISK_TEXT_BYTES, 4 * (MAX_TEXT_ATTACH_CHARS + 1));
        text = bytes?.toString('utf8') || '';
      }
      if (text.trim()) {
        if (text.length > MAX_TEXT_ATTACH_CHARS) notices.push(name + ': केवल शुरुआती 24,000 अक्षर भेजे गए।');
        userParts.push({ text: '[Attached file: ' + name + ']\n' + text.slice(0, MAX_TEXT_ATTACH_CHARS) });
      } else {
        notices.push(name + ': केवल फ़ाइल का नाम भेजा गया।');
        userParts.push({ text: '[Attached file: ' + name + ']' });
      }
    }
  }

  const cleanPrompt = String(prompt || '').trim();
  if (cleanPrompt) {
    userParts.push({ text: cleanPrompt });
  }
  if (userParts.length === 0) {
    throw new Error('Message text or attachment is required.');
  }

  if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
    contents[contents.length - 1].parts.push(...userParts);
  } else {
    contents.push({ role: 'user', parts: userParts });
  }
  return contents;
}

function createDesktopTextChatService({
  userDataDir,
  getGeminiKey,
  getGeminiBackupKey,
  getVoiceBetaManager,
  getOrganization,
  getCapabilityRegistry,
  getPluginRegistry,
  getPrivacyShield,
  getPermissionManager,
  getActionHistory,
  confirmOutbound,
  getCustomModels,
  getMemoryFiles,
  recallMemories,
  createClient,
  logger = console,
} = {}) {
  const activeControllers = new Map();
  const catalog = createGeminiCatalog();

  function getClientFactory() {
    if (typeof createClient === 'function') return createClient;
    const { GoogleGenAI } = require('@google/genai');
    return (apiKey) => new GoogleGenAI({ apiKey });
  }

  function getKeys() {
    const primary = String(getGeminiKey?.() || '').trim();
    const backup = String(getGeminiBackupKey?.() || '').trim();
    const out = [];
    if (primary) out.push(primary);
    if (backup && backup !== primary) out.push(backup);
    return out;
  }

  function getThinking() {
    try {
      const cfgLevel = getVoiceBetaManager?.()?.getConfig?.()?.thinking;
      if (THINKING_LEVELS.includes(cfgLevel)) return cfgLevel;
    } catch { /* ignore */ }
    if (userDataDir) {
      try {
        const stored = keyStore.readObject(path.join(userDataDir, 'voice_beta.json'), null);
        if (THINKING_LEVELS.includes(stored?.thinking)) return stored.thinking;
      } catch { /* ignore */ }
    }
    return 'low';
  }

  function savePreference(patch) {
    const manager = getVoiceBetaManager?.();
    if (userDataDir) {
      const file = path.join(userDataDir, 'voice_beta.json');
      const stored = keyStore.readObjectDetailed(file);
      if (!stored.ok) throw new Error('Unreadable preferences');
      if (!manager) {
        const cur = stored.data || {};
        const next = { ...cur, ...patch };
        if (patch.models) next.models = { ...cur.models, ...patch.models };
        keyStore.writeObject(file, next);
        return;
      }
    }
    if (!manager?.saveConfig?.(patch)?.ok) throw new Error('Preference save failed');
  }

  // Process-local monotonic selection. Only counters cross the IPC boundary.
  let revision = 0, accountRevision = 0, lastAccount, lastChoice;
  function selection() {
    const selected = getSelectedGeminiModel({userDataDir,voiceBetaManager:getVoiceBetaManager?.()});
    const thinking = getThinking();
    const account = require('node:crypto').createHash('sha256').update(getKeys()[0] || '').digest('hex');
    const choice = JSON.stringify([selected,thinking]);
    if (lastAccount !== account || lastChoice !== choice) revision++;
    if (lastAccount !== account) accountRevision++;
    lastAccount = account;
    lastChoice = choice;
    return {selected,thinking,revision,accountRevision};
  }
  function selectionChanged(expected) {
    return expected !== undefined && expected !== selection().revision;
  }
  function staleChoice() {
    return {ok:false,staleSelection:true,error:'मॉडल, स्तर या खाता बदल गया। चयन जाँचकर फिर भेजें।'};
  }

  function setThinking(level, expectedRevision) {
    if (selectionChanged(expectedRevision)) return staleChoice();
    const clean = String(level || '').trim().toLowerCase();
    if (!THINKING_LEVELS.includes(clean)) {
      return { ok: false, error: 'Invalid thinking level. Use low, medium, or high.' };
    }
    try {
      savePreference({ thinking: clean });
      return { ok: true, ...selection() };
    } catch (err) {
      logger.warn('[TextChat] setThinking failed:', err?.message || err);
      return { ok: false, error: 'Could not save thinking level.' };
    }
  }

  function getModels() {
    const snapshot = selection();
    const {selected} = snapshot;
    const list = CURATED_MODELS.map((m) => ({ ...m }));
    const seen = new Set(list.map((m) => m.id));
    if (selected && !seen.has(selected)) {
      list.unshift({ id: selected, label: selected, badge: 'Custom' });
      seen.add(selected);
    }
    try {
      const raw = typeof getCustomModels === 'function' ? getCustomModels() : [];
      const custom = Array.isArray(raw) ? raw : raw?.gemini;
      if (Array.isArray(custom)) {
        for (const item of custom) {
          const cid = typeof item === 'string' ? item.trim() : String(item?.id || item?.model || '').trim();
          const clabel = typeof item === 'object' && item?.name ? String(item.name).trim() : cid;
          if (isGeminiChatModel(cid) && !seen.has(cid)) {
            list.push({ id: cid, label: clabel || cid, badge: 'Custom' });
            seen.add(cid);
          }
        }
      }
    } catch { /* ignore */ }
    return { ok: true, ...snapshot, models: list };
  }

  async function discoverModels(force) {
    const key = getKeys()[0];
    const result = await catalog.get(key, force);
    // Do not apply a late response after account replacement.
    if (key !== getKeys()[0]) return {...getModels(), stale:true, source:'bundled'};
    const base = getModels();
    const names = new Map(base.models.map(m=>[m.id,m]));
    const listed = new Set(result.ids);
    const models = result.ids.map(id=>names.get(id) || {
      id, label:'Gemini '+id.slice(7).replace(/-/g,' '), badge:'API'
    });
    for (const m of base.models) {
      if (listed.has(m.id)) continue;
      if (!result.checkedAt || m.badge === 'Custom' || m.id === base.selected)
        models.push({...m, unlisted:!!result.checkedAt});
    }
    return {...base, models, source:result.checkedAt ? (result.stale?'cached':'api'):'bundled',
      checkedAt:result.checkedAt, stale:result.stale};
  }

  function setModel(modelId, expectedRevision) {
    if (selectionChanged(expectedRevision)) return staleChoice();
    const clean = String(modelId || '').trim();
    if (!isGeminiChatModel(clean)) {
      return { ok: false, error: 'Invalid model identifier.' };
    }
    try {
      savePreference({ models: { gemini: clean } });
      return { ok: true, ...selection() };
    } catch (err) {
      logger.warn('[TextChat] setModel failed:', err?.message || err);
      return { ok: false, error: 'Could not save selected model.' };
    }
  }

  function buildSystemInstruction({ chatId, characterName = 'Jasmine', characterPrompt = '', prompt = '' } = {}) {
    const name = String(characterName || 'Jasmine').trim() || 'Jasmine';
    const base = [
      `You are ${name}, a helpful, warm, accurate, and natural AI assistant inside Jasmine Desktop.`,
      'Respond cleanly in the same language/style as the user (natural Hindi, Hinglish, or English).',
      'Use clean Markdown formatting (headings, bullet lists, inline code, fenced code blocks with language tags, and tables when helpful).',
      'In multi-part answers put each heading, numbered point and bullet on its own line. Separate paragraphs with blank lines. Preserve literal text, code and any format the user requests.',
      'For complex tasks show concise numbered steps. Check every requested outcome against files, a list or a reliable source. Report verified and missing counts separately. Never present uncertain facts or a plan as completed work.',
      'Be direct, thorough, and concise without unnecessary filler.',
    ];
    const directPersona = typeof characterPrompt === 'string' ? characterPrompt.trim().slice(0, 6000) : '';
    if (directPersona) {
      base.push('', '## Active Character Persona', directPersona);
    }
    try {
      const mf = typeof getMemoryFiles === 'function' ? getMemoryFiles() : null;
      if (mf && typeof mf === 'object') {
        const soul = typeof mf.soul === 'string' ? mf.soul.trim().slice(0, 2200) : '';
        const user = typeof mf.user === 'string' ? mf.user.trim().slice(0, 1800) : '';
        const mem = typeof mf.memory === 'string' ? mf.memory.trim().slice(0, 2200) : '';
        if (soul && soul !== directPersona.slice(0, soul.length)) {
          base.push('', '## Persona & Style (SOUL.md)', soul);
        }
        if (user) base.push('', '## Owner Profile (USER.md)', user);
        if (mem) base.push('', '## Long-Term Memory (MEMORY.md)', mem);
      }
    } catch { /* non-fatal */ }
    try {
      const recalled = (prompt && typeof recallMemories === 'function') ? recallMemories(prompt) : '';
      const cleanRecalled = typeof recalled === 'string' ? recalled.trim().slice(0, 1500) : '';
      if (cleanRecalled) base.push('', '## Relevant Recalled Memories', cleanRecalled);
    } catch { /* non-fatal */ }
    try {
      const org = getOrganization?.();
      const proj = chatId ? org?.getProjectForChat?.(chatId) : null;
      const projText = proj ? projectContext(proj, { desktop: true }) : '';
      if (projText) base.push('', projText);
    } catch { /* non-fatal */ }
    return base.join('\n');
  }

  async function sendStreaming({
    requestId,
    chatId = '',
    prompt = '',
    history = [],
    attachments = [],
    model = '',
    thinking = '',
    webSearch = false,
    manual = false,
    verifySelection = false,
    expectedRevision,
    characterName = 'Jasmine',
    characterPrompt = '',
    onChunk,
  } = {}) {
    const reqId = String(requestId || `txt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
    if (/^\s*\/(?:plan|verify)(?:\s|$)/i.test(prompt)) {
      if (hasAttachments) return {ok:false,localOnly:true,error:'फ़ाइलें जाँचने के लिए + से Task Planner खोलें।'};
      try {
        const text = require('../../dist/task-planner').command(prompt,require('../../package.json').version);
        return {ok:true, requestId:reqId, chatId, text, model:'local-planner', localOnly:true,
          thinking:'none', sources:[], notices:[]};
      } catch (e) {
        return {ok:false, localOnly:true, error:e.message};
      }
    }
    if (/^\s*\/find-tool(?:\s|$)/i.test(prompt)) {
      if (hasAttachments) return { ok: false, error: 'Use /find-tool without attachments.' };
      const query = prompt.replace(/^\s*\/find-tool\s*/i, '');
      let plan;
      try { plan = getPluginRegistry?.()?.plan({ query }); } catch {}
      if (!plan?.ok) return { ok: false, error: 'Tool Manager unavailable.' };
      const lines = [plan.message];
      if (plan.row) {
        lines.push(plan.row.name);
        if (plan.row.usable) lines.push(plan.row.example);
      }
      if (plan.status === 'compose') lines.push(plan.description, plan.sample + ' → ' + plan.expected);
      if (plan.status !== 'reuse') lines.push('Tray → Tool Manager → Skill Builder');
      const text = lines.join('\n');
      return { ok: true, requestId: reqId, chatId, text, model: 'local-tool-selection',
        localOnly: true, thinking: 'none', sources: [], notices: [] };
    }
    // Reserved local command. No attachment, model, key lookup or cloud fallback, even on errors.
    if (/^\s*\/tool(?:\s|$)/i.test(prompt)) {
      const match = /^\s*\/tool\s+([a-z0-9-]+)\s+([\s\S]+)$/i.exec(prompt);
      if (!match || hasAttachments) return { ok: false, error: 'Use /tool tool-id text without attachments.' };
      let result;
      try { result = getPluginRegistry?.()?.dispatch('chat', match[1].toLowerCase(), match[2]); } catch {}
      if (!result?.ok) return { ok: false, error: result?.error || 'Tool unavailable.' };
      onChunk?.(result.text, result.text);
      return { ok: true, requestId: reqId, chatId, text: result.text, model: 'local-plugin',
        thinking: 'none', localOnly: true, sources: [], notices: [] };
    }
    const costQuery = /^\s*\/cost(?:\s|$)/i.test(prompt);
    if (costQuery && hasAttachments) return { ok: false, error: 'Use /cost without attachments.' };
    const quick = costQuery ? costs.statusText()
      : !hasAttachments && !webSearch && !/^(?:hi|hey|hello|namaste|हैलो|नमस्ते|हाय)(?:\s|[!?.।]|$)/i.test(prompt.trim())
        ? localReply(prompt) : null;
    if (quick) {
      try { onChunk?.({ requestId: reqId, chatId, delta: quick, fullText: quick, model: 'local', sources: [] }); } catch {}
      return { ok: true, requestId: reqId, chatId, text: quick, model: 'local', localOnly: true, sources: [], notices: [] };
    }
    const registry = typeof getCapabilityRegistry === 'function' ? getCapabilityRegistry() : null;
    if (registry && !hasAttachments && typeof registry.answerLocalQuery === 'function') {
      try {
        const local = await registry.answerLocalQuery(prompt, { device: 'desktop' });
        if (local && local.handled && local.text) {
          if (typeof onChunk === 'function') {
            try { onChunk(local.text, local.text); } catch {}
          }
          return {
            ok: true,
            requestId: reqId,
            chatId,
            text: local.text,
            model: 'local-capability-registry',
            thinking: 'none',
            localOnly: true,
            sources: [],
            notices: [],
          };
        }
      } catch { /* fall through to normal model flow */ }
    }

    const keys = getKeys();
    if (keys.length === 0) {
      return { ok: false, error: 'Gemini API key missing. Add your key in Settings → AI Engine.' };
    }

    // Consent may outlive the original selection or even the original account.
    function stillCurrent() {
      if (!manual || !verifySelection) return true;
      const saved = selection();
      return saved.selected === model && saved.thinking === thinking &&
        (expectedRevision === undefined || expectedRevision === saved.revision) &&
        keys[0] === getKeys()[0];
    }
    if (!stillCurrent()) return {requestId:reqId,chatId,...staleChoice()};
    if (manual && !manualThinking(model, thinking)) {
      return {ok:false, requestId:reqId, chatId, error:'इस मॉडल पर चुना हुआ स्तर उपलब्ध नहीं है। मॉडल और स्तर फिर चुनें।'};
    }
    const controller = new AbortController();

    const preferredModel = (typeof model === 'string' && SAFE_MODEL_RE.test(model.trim()))
      ? model.trim()
      : getSelectedGeminiModel({ userDataDir, voiceBetaManager: getVoiceBetaManager?.() });
    const activeThinking = THINKING_LEVELS.includes(String(thinking || '').trim().toLowerCase())
      ? String(thinking).trim().toLowerCase()
      : getThinking();
    const useWebSearch = Boolean(webSearch);
    const modelOrder = manual ? [preferredModel] : routeChat(preferredModel, {
      prompt, history, webSearch: useWebSearch, attachments: hasAttachments, thinking: activeThinking,
    }, costs.snapshot());
    const notices = [];
    let effectivePrompt = prompt;
    let effectiveHistory = history;
    let effectiveAttachments = attachments;

    const shield = typeof getPrivacyShield === 'function' ? getPrivacyShield() : null;
    const permMgr = typeof getPermissionManager === 'function' ? getPermissionManager() : null;
    if (shield && typeof shield.prepareOutbound === 'function') {
      let projectName = '';
      let projectId = '';
      try {
        const proj = chatId ? getOrganization?.()?.getProjectForChat?.(chatId) : null;
        if (proj) {
          projectName = String(proj.name || '');
          projectId = String(proj.id || '');
        }
      } catch {}
      const prepared = shield.prepareOutbound({
        prompt,
        attachments,
        history,
        projectName,
        destination: useWebSearch ? 'Gemini API + Web Search' : 'Gemini API',
      });
      if (prepared.blocked) {
        try {
          getActionHistory?.()?.recordInstant?.({
            kind: 'desktop_chat',
            title: 'Desktop Chat (Blocked by Privacy Shield)',
            device: 'desktop',
            projectId,
            status: 'blocked',
            alreadySent: false,
            summaryHi: prepared.notice || 'Privacy Shield ने ऑनलाइन भेजने से पहले रोका।',
          });
        } catch {}
        return {
          ok: false,
          requestId: reqId,
          chatId,
          blockedByPrivacyShield: true,
          error: prepared.notice || 'Privacy Shield blocked this message from being sent online.',
        };
      }
      const sendPolicy = permMgr?.getPolicy?.()?.send_online || 'allow_clean';
      const needsConfirm = sendPolicy === 'always_preview'
        || (sendPolicy === 'preview_if_sensitive' && prepared.verdict === 'needs_review');
      if (needsConfirm && typeof confirmOutbound === 'function') {
        const existingGrant = permMgr?.check?.({
          scope: 'send_online',
          resource: useWebSearch ? 'gemini_web' : 'gemini_chat',
          projectId,
          consume: true,
        });
        if (!existingGrant?.allowed) {
          const decision = await confirmOutbound(prepared);
          if (!decision?.approved) {
            try {
              getActionHistory?.()?.recordInstant?.({
                kind: 'desktop_chat',
                title: 'Desktop Chat (Cancelled at Pre-Send Preview)',
                device: 'desktop',
                projectId,
                status: 'stopped',
                alreadySent: false,
                summaryHi: 'भेजने से पहले प्रीव्यू पर रद्द किया गया (शून्य डेटा बाहर गया)।',
              });
            } catch {}
            return {
              ok: false,
              requestId: reqId,
              chatId,
              cancelledByPrivacyPreview: true,
              error: 'ऑनलाइन भेजना रद्द किया गया (भेजने से पहले पुष्टि नहीं मिली)।',
            };
          }
        }
      }
      effectivePrompt = prepared.prompt;
      effectiveHistory = prepared.history;
      effectiveAttachments = prepared.attachments;
      if (prepared.notice) notices.push(prepared.notice);
    }

    let contents;
    try {
      contents = buildGeminiContents(effectiveHistory, effectivePrompt, effectiveAttachments, notices);
    } catch (err) {
      return { ok: false, requestId: reqId, chatId, error: err.message };
    }
    const systemInstruction = buildSystemInstruction({ chatId, characterName, characterPrompt, prompt: effectivePrompt });
    if (!stillCurrent()) return {requestId:reqId,chatId,...staleChoice()};
    const makeClient = getClientFactory();

    let fullText = '';
    let usage = null;
    let usedModel = modelOrder[0];
    let sources = [];
    let lastError = null;

    const mergeSources = (next) => {
      if (!Array.isArray(next) || next.length === 0) return;
      const seen = new Set(sources.map((s) => s.uri));
      for (const item of next) {
        if (item?.uri && !seen.has(item.uri) && sources.length < 6) {
          seen.add(item.uri);
          sources.push(item);
        }
      }
    };

    activeControllers.set(reqId, controller);
    try {
      for (let kIdx = 0; kIdx < keys.length; kIdx += 1) {
        const ai = makeClient(keys[kIdx]);
        let keyFailedFatally = false;

        for (let mIdx = 0; mIdx < modelOrder.length; mIdx += 1) {
          if (controller.signal.aborted) {
            return { ok: true, requestId: reqId, chatId, text: fullText, model: usedModel, thinking: activeThinking, sources, aborted: true };
          }
          const candidate = modelOrder[mIdx];
          usedModel = candidate;
          const tc = manual ? manualThinking(candidate,activeThinking) : thinkingForGeminiModel(candidate, activeThinking);
          const attempts = manual ? [useWebSearch] : useWebSearch ? [true, false] : [false];

          for (const trySearch of attempts) {
            // Only return evidence of a query. Never keep the provider's query strings.
            let searchUsed = false;
            const collectGrounding = response => {
              mergeSources(extractGroundingSources(response));
              if (trySearch && Array.isArray(response?.candidates)) {
                searchUsed ||= response.candidates.some(c => {
                  const queries = c?.groundingMetadata?.webSearchQueries;
                  return Array.isArray(queries) && queries.some(q => typeof q === 'string' && q.trim());
                });
              }
            };
            const searchFallback = useWebSearch && !trySearch;
            const config = {
              systemInstruction,
              ...(tc ? { thinkingConfig: tc } : {}),
              ...(trySearch ? { tools: [{ googleSearch: {} }] } : {}),
              abortSignal: controller.signal,
            };

            try {
              costs.reserve(candidate);
              fullText = '';
              sources = [];
              if (typeof ai.models?.generateContentStream === 'function') {
                const actionHist = typeof getActionHistory === 'function' ? getActionHistory() : null;
                const trackedId = actionHist?.begin?.({
                  id: reqId,
                  kind: 'desktop_chat',
                  title: `Desktop Chat → ${candidate}`,
                  device: 'desktop',
                  stepsTotal: 1,
                  alreadySent: true,
                });
                const stream = await ai.models.generateContentStream({
                  model: candidate,
                  contents,
                  config,
                });
                for await (const chunk of stream) {
                  if (controller.signal.aborted) break;
                  usage = readTokenUsage(chunk) || usage;
                  collectGrounding(chunk);
                  const delta = typeof chunk?.text === 'string' ? chunk.text : '';
                  if (delta) {
                    fullText += delta;
                    onChunk?.({ requestId: reqId, chatId, delta, fullText, model: candidate, thinking: activeThinking, sources });
                  }
                }
                if (trackedId) {
                  if (controller.signal.aborted) {
                    actionHist.finish(trackedId, {
                      status: 'stopped',
                      alreadySent: true,
                      summaryHi: 'अनुरोध पहले ही Gemini को भेजा जा चुका था; आगे का स्ट्रीम बीच में रोका गया।',
                    });
                  } else if (fullText.trim()) {
                    actionHist.recordStep(trackedId, { name: `Sent to ${candidate}`, status: 'already_sent', alreadySent: true });
                    actionHist.finish(trackedId, { status: 'completed', alreadySent: true });
                  }
                }
              } else {
                const res = await ai.models.generateContent({ model: candidate, contents, config });
                usage = readTokenUsage(res);
                collectGrounding(res);
                fullText = typeof res?.text === 'string' ? res.text : '';
                if (fullText) {
                  onChunk?.({ requestId: reqId, chatId, delta: fullText, fullText, model: candidate, thinking: activeThinking, sources });
                }
              }

              if (controller.signal.aborted) {
                return { ok: true, requestId: reqId, chatId, text: fullText, model: candidate, thinking: activeThinking, sources, aborted: true };
              }
              if (!fullText.trim()) {
                throw new Error('Empty response from model');
              }
              if (require('../../dist/task-planner').uncertain(fullText.replaceAll('?', ''))) {
                notices.push('इस जवाब में अनिश्चित जानकारी है। विश्वसनीय स्रोत से मिलाएँ।');
              }
              return { ok: true, requestId: reqId, chatId, text: fullText, model: candidate, thinking: activeThinking, sources, aborted: false, searchFallback, ...(searchUsed ? {searchUsed:true} : {}), notices, usage };
            } catch (err) {
              if (err.code === 'API_BUDGET') return { ok: false, error: err.message, localOnly: true, requestId: reqId, chatId };
              lastError = err;
              if (controller.signal.aborted) {
                return { ok: true, requestId: reqId, chatId, text: fullText, model: candidate, thinking: activeThinking, sources, aborted: true };
              }
              if (fullText.trim()) {
                return { ok: false, requestId: reqId, chatId, text: fullText, model: candidate,
                  thinking: activeThinking, sources, aborted: false, incomplete: true, searchFallback, ...(searchUsed ? {searchUsed:true} : {}), notices,
                  error: 'जवाब बीच में रुक गया। पूरा जवाब पाने के लिए Regenerate दबाएँ।' };
              }
              const status = Number(err?.status ?? err?.code);
              if (manual) {
                const error = status === 400 ? 'Gemini ने यह अनुरोध स्वीकार नहीं किया। मॉडल, स्तर, फ़ाइल या Web विकल्प जाँचें।'
                  : status === 429 ? 'Gemini की सीमा पूरी हुई। बाद में फिर कोशिश करें।'
                  : status === 404 ? 'चुना मॉडल नहीं मिला। Refresh करें और उपलब्ध मॉडल चुनें।'
                  : 'चुना मॉडल जवाब नहीं दे सका। सेटिंग और कनेक्शन जाँचें।';
                return {ok:false,requestId:reqId,chatId,error,model:candidate,thinking:activeThinking};
              }
              if (isFatalGeminiKeyError(err) || status === 429) {
                keyFailedFatally = true;
                break;
              }
              // If webSearch failed before any output, retry same candidate without search tool
              if (trySearch) continue;
            }
          }
          if (keyFailedFatally) break;
        }

        if (!keyFailedFatally) break;
      }

      return {
        ok: false,
        requestId: reqId,
        chatId,
        error: String(lastError?.message || lastError || 'Could not reach Gemini API.'),
      };
    } finally {
      activeControllers.delete(reqId);
    }
  }

  function abort(requestId) {
    if (requestId) {
      const ctrl = activeControllers.get(String(requestId));
      if (!ctrl) return false;
      ctrl.abort();
      activeControllers.delete(String(requestId));
      return true;
    }
    let count = 0;
    for (const [id, ctrl] of activeControllers.entries()) {
      ctrl.abort();
      activeControllers.delete(id);
      count += 1;
    }
    return count > 0;
  }

  async function generateAutoTitle({ prompt = '', reply = '', model = '', localOnly = false } = {}) {
    if (localOnly) return {ok:true,title:cleanFallbackTitle(prompt),fallback:true};
    if (/^\s*\/(?:(?:find-)?tool|plan|verify)(?:\s|$)/i.test(prompt)) return { ok: true, title: 'Local tool', fallback: true };
    const fallback = cleanFallbackTitle(prompt);
    if (/^\s*\/cost(?:\s|$)/i.test(prompt) || localReply(prompt) || costs.snapshot().smart) {
      return { ok: true, title: fallback, fallback: true };
    }
    const keys = getKeys();
    if (!keys.length || !String(prompt || '').trim()) {
      return { ok: true, title: fallback, fallback: true };
    }
    const makeClient = getClientFactory();
    const preferredModel = (typeof model === 'string' && SAFE_MODEL_RE.test(model.trim()))
      ? model.trim()
      : getSelectedGeminiModel({ userDataDir, voiceBetaManager: getVoiceBetaManager?.() });
    const titlePrompt = [
      'Generate a concise, clear chat title (2 to 5 words max, no quotes, no trailing punctuation).',
      'Use the same language as the user message (Hindi, Hinglish, or English).',
      `User message: ${String(prompt).trim().slice(0, 400)}`,
      reply ? `Assistant reply excerpt: ${String(reply).trim().slice(0, 240)}` : '',
      'Title:',
    ].filter(Boolean).join('\n');

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    timer.unref?.();
    try {
      const ai = makeClient(keys[0]);
      costs.reserve(preferredModel);
      const res = await ai.models.generateContent({
        model: preferredModel,
        contents: [{ role: 'user', parts: [{ text: titlePrompt }] }],
        config: {
          maxOutputTokens: 28,
          temperature: 0.2,
          abortSignal: ctrl.signal,
        },
      });
      const title = sanitizeGeneratedTitle(res?.text, prompt);
      return { ok: true, title, fallback: false };
    } catch {
      return { ok: true, title: fallback, fallback: true };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    CURATED_MODELS,
    THINKING_LEVELS,
    getModels,
    discoverModels,
    selection,
    setModel,
    getThinking,
    setThinking,
    sendStreaming,
    abort,
    generateAutoTitle,
    cleanFallbackTitle,
    sanitizeGeneratedTitle,
    extractMessageText,
    extractGroundingSources,
    buildGeminiContents,
  };
}

module.exports = {
  CURATED_MODELS,
  THINKING_LEVELS,
  cleanFallbackTitle,
  sanitizeGeneratedTitle,
  extractMessageText,
  extractGroundingSources,
  extractOfficeDocumentText,
  buildGeminiContents,
  createDesktopTextChatService,
};
