'use strict';

const path = require('path');
const keyStore = require('./key-store');

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const DEFAULT_LIVE_MODEL = 'gemini-4-live';
const DEFAULT_FALLBACK_MODELS = [DEFAULT_GEMINI_MODEL, 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const DEFAULT_LIVE_FALLBACK_MODELS = [DEFAULT_LIVE_MODEL, 'gemini-3.8-live'];

/**
 * Reads the currently selected Gemini model from Voice Beta config in memory
 * or DPAPI-backed `voice_beta.json`, defaulting to `gemini-4-hydrogen`.
 */
function getSelectedGeminiModel({ userDataDir, voiceBetaManager, fallback = DEFAULT_GEMINI_MODEL } = {}) {
  try {
    const cfgModel = voiceBetaManager?.getConfig?.()?.models?.gemini;
    if (typeof cfgModel === 'string' && cfgModel.trim()) {
      return cfgModel.trim();
    }
  } catch {
    // Fall back to disk read if manager is not yet ready
  }

  if (userDataDir) {
    try {
      const stored = keyStore.readObject(path.join(userDataDir, 'voice_beta.json'), null);
      const diskModel = stored?.models?.gemini;
      if (typeof diskModel === 'string' && diskModel.trim()) {
        return diskModel.trim();
      }
    } catch {
      // Ignore corrupt/missing config and return fallback
    }
  }
  return fallback;
}

/**
 * Builds a deduplicated model priority list placing the user's selected model first.
 */
function buildGeminiModelOrder(preferredModel, extras = DEFAULT_FALLBACK_MODELS) {
  const ordered = [];
  for (const candidate of [preferredModel, ...(Array.isArray(extras) ? extras : [])]) {
    const clean = typeof candidate === 'string' ? candidate.trim() : '';
    if (clean && !ordered.includes(clean)) ordered.push(clean);
  }
  return ordered.length ? ordered : [DEFAULT_GEMINI_MODEL];
}

function routeChat(preferred, { prompt, history, webSearch, attachments, thinking }, policy) {
  const normal = buildGeminiModelOrder(preferred);
  if (!policy?.smart || policy.lite >= policy.standard || webSearch || attachments ||
      thinking !== 'low' || history?.length || typeof prompt !== 'string' || prompt.length > 240 ||
      !/^gemini-/i.test(preferred) || /flash-lite/i.test(preferred)) return normal;
  return buildGeminiModelOrder('gemini-3.5-flash-lite', normal);
}

function thinkingForGeminiModel(model, level = 'low') {
  const lower = String(model || '').toLowerCase();
  const cleanLevel = ['minimal', 'low', 'medium', 'high'].includes(String(level || '').toLowerCase())
    ? String(level).toLowerCase()
    : 'low';
  if (lower.startsWith('gemini-2.0') || lower.startsWith('gemini-1.5')) return null;
  if (lower.startsWith('gemini-2.5')) {
    if (cleanLevel === 'high') return { thinkingBudget: 24576 };
    if (cleanLevel === 'medium') return { thinkingBudget: 8192 };
    return { thinkingBudget: 0 };
  }
  if (lower.includes('flash-lite')) {
    if (cleanLevel === 'high') return { thinkingLevel: 'medium' };
    if (cleanLevel === 'medium') return { thinkingLevel: 'low' };
    return { thinkingLevel: 'minimal' };
  }
  return { thinkingLevel: cleanLevel };
}

function isFatalGeminiKeyError(err) {
  const status = Number(err?.status ?? err?.code);
  const message = `${err?.status || ''} ${err?.message || err || ''}`;
  if (status === 401) return true;
  return /API_KEY_INVALID|API key not valid|API key expired|API_KEY_SERVICE_BLOCKED|leaked/i.test(message);
}

/**
 * Calls `@google/genai` `ai.models.generateContent` trying preferred models in order.
 * Fails fast on invalid API keys or explicit aborts.
 */
async function generateContentWithFallback(ai, { models, contents, config } = {}) {
  const order = buildGeminiModelOrder(Array.isArray(models) ? models[0] : models, Array.isArray(models) ? models.slice(1) : DEFAULT_FALLBACK_MODELS);
  let lastError = null;
  const {failure,backoff}=require('./recovery/control');
  let retries=0;
  for (let i = 0; i < order.length; i++) {
    const model = order[i];
    const callConfig = config && typeof config === 'object' ? { ...config } : {};
    if (callConfig.autoThinking !== false && !callConfig.thinkingConfig) {
      const tc = thinkingForGeminiModel(model);
      if (tc) callConfig.thinkingConfig = tc;
    } else if (callConfig.thinkingConfig && callConfig.perModelThinking === true) {
      const tc = thinkingForGeminiModel(model);
      if (tc) callConfig.thinkingConfig = tc;
      else delete callConfig.thinkingConfig;
    }
    delete callConfig.autoThinking;
    delete callConfig.perModelThinking;
    const requestStarted = Date.now();
    try {
      require('./api-cost').reserve(model);
      const result = await ai.models.generateContent({ model, contents, config: callConfig });
      try { require('./health/metrics').recordApi(true, requestStarted); } catch {}
      return result;
    } catch (err) {
      try { require('./health/metrics').recordApi(false, requestStarted, Number(err?.status || err?.code)); } catch {}
      lastError = err;
      const cause=failure(err);
      if (callConfig?.abortSignal?.aborted || isFatalGeminiKeyError(err) ||
          ['cancelled','access','limited'].includes(cause)) {
        throw err;
      }
      if (cause==='transient') {
        if (retries>=2) throw err;
        await backoff(retries++,callConfig.abortSignal);
        if(i===order.length-1) i--;
        continue;
      }
      if(i===order.length-1)throw err;
      console.warn(`[Gemini] Model "${model}" unavailable (${err?.status ?? err?.message ?? 'error'}), trying "${order[i + 1]}".`);
    }
  }
  throw lastError || new Error('No Gemini model succeeded');
}

// Desktop provider boundary. Keep live-audio, image-only and embedding roles out
// of chat. No version-number requirement: e.g. gemini-helium.
function isGeminiChatModel(id) {
  return /^gemini-(?![12](?:\.|-))[a-z0-9._-]{1,73}$/i.test(id) &&
    !/(?:^|-)(?:tts|live|transcribe|embed|embedding|imagen|image|nano-banana|omni|veo|lyria|genie|decision|aqa|customtools|computer-use|audio|robotics|deep-research)(?:-|$)/i.test(id);
}

function createGeminiCatalog(request = globalThis.fetch) {
  let current;
  const empty = { ids: [], checkedAt: 0, stale: true };
  async function list(key) {
    const ids = new Set(), pages = new Set();
    const signal = AbortSignal.timeout(12000);
    let token = '';
    do {
      if (pages.has(token) || pages.size >= 20) throw Error('Incomplete catalog');
      pages.add(token);
      const url = new URL('https://generativelanguage.googleapis.com/v1beta/models');
      url.searchParams.set('pageSize','100');
      if (token) url.searchParams.set('pageToken',token);
      const response = await request(url, { headers: { 'x-goog-api-key': key }, signal, redirect: 'error' });
      if (!response.ok) throw Error('Model list unavailable');
      const page = await response.json();
      if (!Array.isArray(page.models)) throw Error('Invalid model list');
      for (const model of page.models) {
        const id = String(model?.name || '').replace(/^models\//,'');
        if (isGeminiChatModel(id) && Array.isArray(model.supportedGenerationMethods) &&
            model.supportedGenerationMethods.includes('generateContent') &&
            (!Array.isArray(model.outputModalities) || model.outputModalities.some(v=>String(v).toLowerCase()==='text'))) ids.add(id);
      }
      token = page.nextPageToken ?? '';
      if (typeof token !== 'string' || token.length > 8192) throw Error('Invalid page');
    } while (token);
    return { ids: [...ids], checkedAt: Date.now(), stale: false };
  }
  async function get(key, force = false) {
    if (!key) { current = null; return empty; }
    const scope = require('node:crypto').createHash('sha256').update(key).digest('hex');
    if (current?.scope !== scope) current = {scope, last:empty, next:0};
    const account = current;
    if (account.pending) return account.pending;
    if (!force && Date.now() < account.next) return account.last;
    account.pending = list(key).then(result=>{
      account.next = Date.now() + 24*3600000;
      account.last = result;
    }).catch(()=>{
      account.next = Date.now() + 60000;
      account.last = {...account.last,stale:true};
    }).then(()=>account === current ? account.last : empty).finally(()=>{account.pending=null;});
    return account.pending;
  }
  return {get};
}

// No inference or fallback for manual desktop requests. Unsupported levels
// must fail visibly rather than silently using a different budget.
function manualThinking(model,level) {
  if (!isGeminiChatModel(model) || /^gemini-[12](?:\.|-)/i.test(model) ||
      !['low','medium','high'].includes(level)) return null;
  return {thinkingLevel:level.toUpperCase()};
}
function readTokenUsage(response) {
  const data = response?.usageMetadata;
  if (!data) return null;
  const usage = {};
  for (const k of ['promptTokenCount','candidatesTokenCount','thoughtsTokenCount','totalTokenCount','cachedContentTokenCount']) {
    if (Number.isSafeInteger(data[k]) && data[k]>=0) usage[k]=data[k];
  }
  return Object.keys(usage).length ? usage : null;
}

module.exports = {
  isGeminiChatModel, createGeminiCatalog, manualThinking, readTokenUsage,
  routeChat,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_LIVE_MODEL,
  DEFAULT_FALLBACK_MODELS,
  DEFAULT_LIVE_FALLBACK_MODELS,
  getSelectedGeminiModel,
  buildGeminiModelOrder,
  thinkingForGeminiModel,
  isFatalGeminiKeyError,
  generateContentWithFallback,
};
