'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');

const {
  CURATED_MODELS,
  THINKING_LEVELS,
  cleanFallbackTitle,
  sanitizeGeneratedTitle,
  extractMessageText,
  extractGroundingSources,
  extractOfficeDocumentText,
  buildGeminiContents,
  createDesktopTextChatService,
} = require('../source/electron/services/desktop-text-chat');

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'JasmineWorkspaceTest-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('desktop-text-chat streams chunks, injects project context, and fails over primary -> backup Gemini key', async (t) => {
  const dir = makeTempDir(t);
  const usedKeys = [];
  let seenSystemInstruction = '';

  const svc = createDesktopTextChatService({
    userDataDir: dir,
    getGeminiKey: () => 'primary-key-bad',
    getGeminiBackupKey: () => 'backup-key-good',
    getOrganization: () => ({
      getProjectForChat: (cid) => (cid === 'c1' ? {
        id: 'p1',
        name: 'UP Exam',
        instructions: 'Always reply in concise Hinglish.',
        files: [{ id: 'f1', name: 'syllabus.txt', excerpt: 'Maths and Reasoning' }],
      } : null),
    }),
    createClient: (apiKey) => ({
      models: {
        generateContentStream: async ({ config }) => {
          usedKeys.push(apiKey);
          seenSystemInstruction = config.systemInstruction || '';
          if (apiKey === 'primary-key-bad') {
            const err = new Error('API key not valid');
            err.status = 401;
            throw err;
          }
          return (async function* () {
            yield { text: 'Hello ' };
            yield { text: 'Hinglish reply!' };
          })();
        },
      },
    }),
    logger: { warn() {}, log() {} },
  });

  const chunks = [];
  const res = await svc.sendStreaming({
    requestId: 'r1',
    chatId: 'c1',
    prompt: 'Exam tips batao',
    history: [{ id: 'h0', role: 'user', text: 'Earlier msg' }],
    characterName: 'Jasmine',
    onChunk: (c) => chunks.push(c),
  });

  assert.equal(res.ok, true);
  assert.equal(res.aborted, false);
  assert.equal(res.text, 'Hello Hinglish reply!');
  assert.deepEqual(usedKeys, ['primary-key-bad', 'backup-key-good']);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[1].fullText, 'Hello Hinglish reply!');
  assert.match(seenSystemInstruction, /Active Project: UP Exam/);
  assert.match(seenSystemInstruction, /Always reply in concise Hinglish/);
});

test('desktop-text-chat abort stops in-flight streaming cleanly and preserves partial output', async (t) => {
  const dir = makeTempDir(t);
  let releaseSecondChunk;
  const secondGate = new Promise((r) => { releaseSecondChunk = r; });

  const svc = createDesktopTextChatService({
    userDataDir: dir,
    getGeminiKey: () => 'good-key',
    createClient: () => ({
      models: {
        generateContentStream: async ({ config }) => {
          config.abortSignal?.addEventListener('abort', () => releaseSecondChunk());
          return (async function* () {
            yield { text: 'First part ' };
            if (!config.abortSignal?.aborted) await secondGate;
            if (!config.abortSignal?.aborted) yield { text: 'Second part' };
          })();
        },
      },
    }),
    logger: { warn() {}, log() {} },
  });

  const promise = svc.sendStreaming({
    requestId: 'r-stop',
    chatId: 'c1',
    prompt: 'Write long essay',
    onChunk: () => {
      svc.abort('r-stop');
    },
  });

  const res = await promise;
  assert.equal(res.ok, true);
  assert.equal(res.aborted, true);
  assert.equal(res.text, 'First part ');
});

test('desktop-text-chat generates smart auto-title with clean fallback and persists quick model selection', async (t) => {
  const dir = makeTempDir(t);
  assert.equal(cleanFallbackTitle('Hey Jasmine, mere laptop ka fan nahi chal raha hai'), 'mere laptop ka fan nahi');
  assert.equal(sanitizeGeneratedTitle('"Laptop Fan Troubleshooting."', 'fallback'), 'Laptop Fan Troubleshooting');

  const svc = createDesktopTextChatService({
    userDataDir: dir,
    getGeminiKey: () => 'key-1',
    createClient: () => ({
      models: {
        generateContent: async () => ({ text: 'Title: "SuperTET Interest Formula"' }),
      },
    }),
    logger: { warn() {}, log() {} },
  });

  const auto = await svc.generateAutoTitle({ prompt: 'SuperTET math simple interest formula samjhao', reply: 'SI = PRT/100' });
  assert.equal(auto.ok, true);
  assert.equal(auto.title, 'SuperTET Interest Formula');

  const modelsRes = svc.getModels();
  assert.equal(modelsRes.ok, true);
  assert.ok(modelsRes.models.some((m) => m.id === 'gemini-4-hydrogen'));
  assert.ok(modelsRes.models.some((m) => m.id === 'gemini-4-carbon'));

  const setOk = svc.setModel('gemini-4-carbon');
  assert.equal(setOk.ok, true);
  assert.equal(svc.getModels().selected, 'gemini-4-carbon');
  assert.equal(svc.setModel('bad model name!').ok, false);
  assert.equal(CURATED_MODELS.length >= 4, true);

  // buildGeminiContents skips hidden/system messages
  const built = buildGeminiContents(
    [
      { id: 's1', role: 'user', text: '[SYSTEM_INIT_FETCH] news' },
      { id: 'h1', role: 'user', text: 'hidden', isHidden: true },
      { id: 'u1', role: 'user', text: 'Real question' },
    ],
    'Follow up'
  );
  assert.equal(built.length, 1);
  assert.equal(built[0].parts.length, 2);
});

test('chat-workspace controller handles silent send, streaming chunks, auto-title, regenerate, edit-resend, copy, and view toggle', async () => {
  const listeners = new Map();
  const calls = [];
  let copiedText = '';
  const storageMap = new Map();

  const sandbox = {
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
    },
    navigator: {
      clipboard: { writeText: async (t) => { copiedText = t; } },
    },
    electronAPI: {
      invoke: async (ch, payload) => {
        calls.push({ ch, payload });
        if (ch === 'chat:get-models') {
          return { ok: true, selected: 'gemini-4-hydrogen', models: CURATED_MODELS };
        }
        if (ch === 'chat:set-model') {
          return { ok: true, selected: payload.model };
        }
        if (ch === 'chat:send-text') {
          const cb = listeners.get('chat:text-chunk');
          cb?.({ requestId: payload.requestId, chatId: payload.chatId, delta: 'Streamed ', fullText: 'Streamed ', model: 'gemini-4-hydrogen' });
          cb?.({ requestId: payload.requestId, chatId: payload.chatId, delta: 'Answer', fullText: 'Streamed Answer', model: 'gemini-4-hydrogen' });
          return { ok: true, requestId: payload.requestId, chatId: payload.chatId, text: 'Streamed Answer', model: 'gemini-4-hydrogen', aborted: false };
        }
        if (ch === 'chat:auto-title') {
          return { ok: true, title: 'Smart Title' };
        }
        if (ch === 'chat:abort-text') {
          return { ok: true, aborted: true };
        }
        return { ok: false };
      },
      on: (ch, fn) => {
        listeners.set(ch, fn);
        return () => { if (listeners.get(ch) === fn) listeners.delete(ch); };
      },
    },
    setTimeout,
    clearTimeout,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../source/dist/chat-workspace.js'), 'utf8'),
    sandbox
  );

  const ws = sandbox.JasmineChatWorkspace;
  assert.equal(ws.getInitialChatViewExpanded(), true);
  ws.persistChatViewExpanded(false);
  assert.equal(ws.getInitialChatViewExpanded(), false);

  let messages = [];
  let chatTitle = 'New Chat';
  let composerCleared = 0;
  ws.registerHandlers({
    getSnapshot: () => ({ chatId: 'c1', messages, chatTitle, locked: false, characterName: 'Jasmine' }),
    updateChatMessages: (_cid, updater) => { messages = updater(messages); },
    clearComposer: () => { composerCleared += 1; },
    applyAutoTitle: (_cid, title) => { chatTitle = title; },
  });

  // 1. Silent send + streaming + auto-title
  const sent = await ws.sendSilentText({ prompt: 'Hello Jasmine!' });
  assert.equal(sent, true);
  assert.equal(composerCleared, 1);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].text, 'Hello Jasmine!');
  assert.equal(messages[1].text, 'Streamed Answer');
  assert.equal(messages[1].isStreaming, false);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(chatTitle, 'Smart Title');

  // 2. Regenerate replaces the assistant turn cleanly
  const aiId = messages[1].id;
  assert.equal(await ws.regenerateMessage(aiId), true);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].text, 'Hello Jasmine!');

  // 3. Edit & Resend updates the user turn cleanly
  const userId = messages[0].id;
  ws.beginEditMessage(userId, 'Hello Jasmine!');
  ws.updateEditDraft('Edited Question');
  assert.equal(await ws.submitEditMessage(userId), true);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].text, 'Edited Question');

  // 4. Copy message
  assert.equal(await ws.copyMessage(messages[1].id, messages[1].text), true);
  assert.equal(copiedText, 'Streamed Answer');

  // 5. Security: preload allowlist includes all 5 chat:* IPCs and main.js keeps them blocked while FaceLocked
  const preload = fs.readFileSync(path.join(__dirname, '../source/electron/preload.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(__dirname, '../source/electron/main.js'), 'utf8');
  const lockBlock = mainJs.slice(mainJs.indexOf('const ALLOWED_WHILE_LOCKED'), mainJs.indexOf('const origIpcHandle'));
  for (const ch of ['chat:get-models', 'chat:set-model', 'chat:send-text', 'chat:abort-text', 'chat:auto-title']) {
    assert.ok(preload.includes(`'${ch}'`), `preload missing ${ch}`);
    assert.ok(!lockBlock.includes(ch), `ALLOWED_WHILE_LOCKED must NOT include ${ch}`);
  }
});

test('chat-workspace UI polish: Voice Beta msg.steps text extraction + bundle z-index, inline code, centered chat column, and voiceLive wiring', () => {
  const sandbox = { setTimeout, clearTimeout };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../source/dist/chat-workspace.js'), 'utf8'),
    sandbox
  );
  const ws = sandbox.JasmineChatWorkspace;

  // Voice Beta assistant messages store reply inside steps[type === 'response']
  const stepsMsg = {
    id: 'beta-a1',
    role: 'assistant',
    steps: [
      { id: 's1', type: 'action', content: 'Inspect process' },
      { id: 's2', type: 'response', content: 'First response part.' },
      { id: 's3', type: 'response', content: 'Second response part.' },
    ],
  };
  assert.equal(ws.getMessageText(stepsMsg), 'First response part.\n\nSecond response part.');
  assert.equal(ws.getMessageText({ role: 'user', text: 'Direct text' }), 'Direct text');
  assert.equal(ws.getMessageText({ role: 'assistant', steps: [{ type: 'action', content: 'Tool only' }] }), '');

  const bundle = fs.readFileSync(path.join(__dirname, '../source/dist/assets/index-DvzbtQSu.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../source/dist/chat-workspace.css'), 'utf8');

  // 1. ComposerToolbar sits above hud-body (z-10/z-30) inside jcomposer-stage and receives voiceLive, onToggleVoice & activeChatId
  assert.ok(bundle.includes('c.jsx(vze,{isExpanded:q,setIsExpanded:$,voiceLive:Me,onToggleVoice:otv,'));
  assert.ok(bundle.includes('className:T(169)+" relative z-10",children:c.jsxs("div",{className:"jcomposer-stage"'));
  assert.ok(bundle.includes('_jcw.ComposerToolbar,{voiceLive:Boolean(vl||s==="CONNECTED"||s==="CONNECTING"),onToggleVoice:otv,activeChatId:m}'));
  assert.ok(css.includes('.jcomposer-stage') && css.includes('z-index: 20') && css.includes('.jattach-menu') && css.includes('z-index: 120'));

  // 2. MessageActionBar renders outside the steps vs Fragment ternary in HBe + has-steps alignment
  assert.ok(bundle.includes('x[l0(254)]&&c.jsx("span",{className:l0(221)})]})]})]}),_jcw?.MessageActionBar&&c.jsx(_jcw.MessageActionBar,{msg:x})]})]})'));
  assert.ok(css.includes('.jmsg-footer.ai.has-steps'));

  // 3. Inline backtick code uses jinline-code + CodeBlock wrapper with Copy header (react-markdown v9 safe)
  assert.ok(bundle.includes('pre:({children:x})=>_jcw?.CodeBlock?c.jsx(_jcw.CodeBlock,{children:x}):c.jsx("pre",{className:"jcode-block",children:x}),code:({node:x,inline:t,className:e,children:n,...a})=>c.jsx("code",{className:e?"jinline-code "+e:"jinline-code"'));
  assert.ok(css.includes('code.jinline-code') && css.includes('.jcode-copy'));

  // 4. Wide Chat View centers messages & composer cleanly + custom dark model popover + thinking + search + voice
  assert.ok(bundle.includes('className:a(168)+" jchat-scroll"'));
  assert.ok(css.includes('.jchat-wide .jchat-scroll > *') && css.includes('.jchat-wide .jcomposer-stage'));
  assert.ok(css.includes('.jmodel-menu') && css.includes('.jthink-group') && css.includes('.jweb-btn') && css.includes('.jvoice-btn'));

  // 5. Duplicate expand icon suppressed when ViewToggleButton renders
  assert.ok(bundle.includes('!_jcw?.ViewToggleButton&&c.jsx(T(150),{onClick:()=>{oe(),O?.(!ie)}'));

  // 6. Dynamic CHAT / ● VOICE tab + Message Jasmine... placeholder + confirmed auto-title rename
  assert.ok(bundle.includes('children:(vl||s==="CONNECTED"||s==="CONNECTING")?"● VOICE":"CHAT"'));
  assert.ok(bundle.includes('placeholder:vl?(h===u(358)?u(366):u(386)):"Message Jasmine..."'));
  assert.ok(bundle.includes('organization:rename-chat'));
});

test('desktop-text-chat pro upgrades: thinking levels (low/med/high), web search grounding, memory injection, Voice Beta steps history, and native PDF', async (t) => {
  const dir = makeTempDir(t);
  let capturedConfig = null;
  let capturedContents = null;

  assert.deepEqual(THINKING_LEVELS, ['low', 'medium', 'high']);
  assert.equal(
    extractMessageText({ role: 'assistant', steps: [{ type: 'action', content: 'run' }, { type: 'response', content: 'Voice Beta answer' }] }),
    'Voice Beta answer'
  );

  // Verify buildGeminiContents preserves Voice Beta steps replies and inlines PDF attachments
  const built = buildGeminiContents(
    [
      { id: 'u1', role: 'user', text: 'Check my laptop' },
      { id: 'a1', role: 'assistant', steps: [{ type: 'action', content: 'Inspect' }, { type: 'response', content: 'Found stalled process.' }] },
    ],
    'Summarize this PDF',
    [{ name: 'notes.pdf', mimeType: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' }]
  );
  assert.equal(built.length, 3);
  assert.equal(built[1].role, 'model');
  assert.equal(built[1].parts[0].text, 'Found stalled process.');
  assert.deepEqual(built[2].parts[0], { inlineData: { mimeType: 'application/pdf', data: 'JVBERi0xLjQK' } });

  const svc = createDesktopTextChatService({
    userDataDir: dir,
    getGeminiKey: () => 'key-pro',
    getMemoryFiles: () => ({
      soul: 'Warm and concise companion tone.',
      user: 'Prefers Hinglish explanations.',
      memory: 'Working on Jasmine Desktop app.',
    }),
    recallMemories: (q) => (q ? '- User tested Chat View today.' : ''),
    createClient: () => ({
      models: {
        generateContentStream: async ({ contents, config }) => {
          capturedContents = contents;
          capturedConfig = config;
          return (async function* () {
            yield {
              text: 'Latest grounded answer.',
              candidates: [{
                groundingMetadata: {
                  webSearchQueries: ['private-query-fixture'],
                  groundingChunks: [
                    { web: { title: 'Official Docs', uri: 'https://example.com/docs' } },
                    { web: { title: 'Unsafe Link', uri: 'javascript:alert(1)' } },
                  ],
                },
              }],
            };
          })();
        },
      },
    }),
    logger: { warn() {}, log() {} },
  });

  // Persist thinking effort (low -> high)
  assert.equal(svc.getThinking(), 'low');
  assert.equal(svc.setThinking('high').ok, true);
  assert.equal(svc.getModels().thinking, 'high');
  assert.equal(svc.setThinking('ultra').ok, false);

  const res = await svc.sendStreaming({
    requestId: 'r-pro',
    chatId: 'c-pro',
    prompt: 'Latest tech news',
    history: [{ id: 'v1', role: 'assistant', steps: [{ type: 'response', content: 'Prior voice context' }] }],
    thinking: 'high',
    webSearch: true,
    characterName: 'My Jasmine',
  });

  assert.equal(res.ok, true);
  assert.equal(res.thinking, 'high');
  assert.equal(res.searchUsed, true);
  assert.ok(!JSON.stringify(res).includes('private-query-fixture'));
  assert.deepEqual(res.sources, [{ title: 'Official Docs', uri: 'https://example.com/docs' }]);
  assert.deepEqual(capturedConfig.thinkingConfig, { thinkingLevel: 'high' });
  assert.deepEqual(capturedConfig.tools, [{ googleSearch: {} }]);
  assert.match(capturedConfig.systemInstruction, /Warm and concise companion tone/);
  assert.match(capturedConfig.systemInstruction, /Prefers Hinglish explanations/);
  assert.match(capturedConfig.systemInstruction, /Working on Jasmine Desktop app/);
  assert.match(capturedConfig.systemInstruction, /User tested Chat View today/);
  assert.equal(capturedContents[0].parts[0].text, 'Prior voice context');
  assert.equal(extractGroundingSources({ candidates: [{ groundingMetadata: { groundingChunks: [{ web: { uri: 'https://a.test/1' } }] } }] })[0].title, 'a.test');

  // Security: chat:set-thinking allowlisted in preload.js and blocked while FaceLocked
  const preload = fs.readFileSync(path.join(__dirname, '../source/electron/preload.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(__dirname, '../source/electron/main.js'), 'utf8');
  const lockBlock = mainJs.slice(mainJs.indexOf('const ALLOWED_WHILE_LOCKED'), mainJs.indexOf('const origIpcHandle'));
  assert.ok(preload.includes("'chat:set-thinking'"));
  assert.ok(!lockBlock.includes('chat:set-thinking'));
});

test('final polish: safe disk attachment fallback (PDF/audio/code), markdown export, recursive code text, streaming status, drag-drop & fast-send clear hooks', (t) => {
  const dir = makeTempDir(t);
  const pdfPath = path.join(dir, 'large-notes.pdf');
  const audioPath = path.join(dir, 'clip.mp3');
  const pyPath = path.join(dir, 'script.py');
  const envPath = path.join(dir, '.env');
  fs.writeFileSync(pdfPath, Buffer.from('%PDF-1.4\nhello'));
  fs.writeFileSync(audioPath, Buffer.from('ID3fakeaudio'));
  fs.writeFileSync(pyPath, 'print("hello world")\n', 'utf8');
  fs.writeFileSync(envPath, 'SECRET=123\n', 'utf8');

  const built = buildGeminiContents([], 'Inspect files', [
    { name: 'large-notes.pdf', mimeType: 'application/pdf', data: '', path: pdfPath },
    { name: 'clip.mp3', mimeType: 'application/octet-stream', data: '', path: audioPath },
    { name: 'script.py', mimeType: 'application/octet-stream', data: '', path: pyPath },
    { name: '.env', mimeType: 'text/plain', data: '', path: envPath },
  ]);
  const parts = built[0].parts;
  assert.equal(parts[0].inlineData.mimeType, 'application/pdf');
  assert.equal(parts[1].inlineData.mimeType, 'audio/mpeg');
  assert.match(parts[2].text, /print\("hello world"\)/);
  // .env must NEVER be read from disk
  assert.ok(!parts.some((p) => typeof p.text === 'string' && p.text.includes('SECRET=123')));

  const sandbox = { setTimeout, clearTimeout };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../source/dist/chat-workspace.js'), 'utf8'), sandbox);
  const ws = sandbox.JasmineChatWorkspace;

  // Recursive JSX text extraction for nested code nodes
  assert.equal(ws.extractReactText(['const ', { props: { children: ['x', { props: { children: ' = 42;' } }] } }]), 'const x = 42;');

  // Markdown export includes text + Voice Beta steps + web sources, skips hidden/system turns
  const md = ws.formatChatMarkdown([
    { role: 'user', text: '[SYSTEM_INIT_FETCH] skip' },
    { role: 'user', text: 'Hidden turn', isHidden: true },
    { role: 'user', text: 'Explain Python', timestamp: Date.now() },
    {
      role: 'assistant',
      steps: [{ type: 'action', content: 'search' }, { type: 'response', content: 'Python is clean.' }],
      sources: [{ title: 'Python Docs', uri: 'https://docs.python.org' }],
      timestamp: Date.now(),
    },
  ], 'Study Notes');
  assert.match(md, /^# Study Notes/m);
  assert.match(md, /Explain Python/);
  assert.match(md, /Python is clean\./);
  assert.match(md, /\[Python Docs\]\(https:\/\/docs\.python\.org\)/);
  assert.ok(!md.includes('SYSTEM_INIT_FETCH') && !md.includes('Hidden turn'));

  // Bundle wiring checks for streaming pulse, fast-send clear, drag-drop, live-lane voice stop, export button, and active character prompt
  const bundle = fs.readFileSync(path.join(__dirname, '../source/dist/assets/index-DvzbtQSu.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../source/dist/chat-workspace.css'), 'utf8');
  assert.ok(bundle.includes('_jcw?.StreamingStatus?c.jsx(_jcw.StreamingStatus,{msg:x})'));
  assert.ok(bundle.includes('window.addEventListener("jasmine-composer-clear",onClr)'));
  assert.ok(bundle.includes('window.dispatchEvent(new Event("jasmine-composer-clear"))'));
  assert.ok(bundle.includes('window.JasmineChatWorkspace?.handleDroppedFiles?.(ev,a,n)'));
  assert.ok(bundle.includes('onToggleVoice:()=>{if(Ve){yt?.()}else if(tx&&Ae?.press)'));
  assert.ok(bundle.includes('_jcw?.ExportChatButton&&c.jsx(_jcw.ExportChatButton,'));
  assert.ok(bundle.includes('characterPrompt:(()=>{try{return M_(on())}catch{return ""}})()'));
  assert.ok(css.includes('.jstream-status') && css.includes('.jdrop-active') && css.includes('.jexport-btn'));
});

test('desktop-text-chat injects direct active characterPrompt cleanly without duplicating identical SOUL.md', async (t) => {
  const dir = makeTempDir(t);
  let capturedSystem = '';
  const persona = 'You are My Companion (female voice)\nWarm, playful, empathetic Hinglish companion.';
  const svc = createDesktopTextChatService({
    userDataDir: dir,
    getGeminiKey: () => 'key-persona',
    getMemoryFiles: () => ({ soul: persona, user: 'Prefers concise Hinglish.', memory: 'Loves clean UI.' }),
    createClient: () => ({
      models: {
        generateContentStream: async ({ config }) => {
          capturedSystem = config.systemInstruction || '';
          return (async function* () { yield { text: 'Haan bilkul!' }; })();
        },
      },
    }),
    logger: { warn() {}, log() {} },
  });
  const res = await svc.sendStreaming({
    requestId: 'r-persona',
    chatId: 'c-persona',
    prompt: 'Kaise ho?',
    characterName: 'My Companion',
    characterPrompt: persona,
  });
  assert.equal(res.ok, true);
  assert.match(capturedSystem, /## Active Character Persona/);
  assert.match(capturedSystem, /Warm, playful, empathetic Hinglish companion/);
  assert.ok(!capturedSystem.includes('## Persona & Style (SOUL.md)'), 'must not duplicate identical SOUL.md');
  assert.match(capturedSystem, /Prefers concise Hinglish/);
});

test('ChatGPT/Gemini upload suite: DOCX/XLSX/PPTX extraction, attachment cards, popover menu, and lightbox wiring', () => {
  const zlib = require('node:zlib');
  // Minimal valid ZIP builder (store method=0 or deflate method=8) for synthetic OOXML tests
  function makeZip(files) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const [name, content] of files) {
      const nameBuf = Buffer.from(name, 'utf8');
      const rawBuf = Buffer.from(content, 'utf8');
      const compBuf = zlib.deflateRawSync(rawBuf);
      const local = Buffer.alloc(30 + nameBuf.length);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(8, 8); // deflate
      local.writeUInt32LE(compBuf.length, 18);
      local.writeUInt32LE(rawBuf.length, 22);
      local.writeUInt16LE(nameBuf.length, 26);
      nameBuf.copy(local, 30);
      locals.push(local, compBuf);

      const central = Buffer.alloc(46 + nameBuf.length);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(20, 4);
      central.writeUInt16LE(20, 6);
      central.writeUInt16LE(8, 10);
      central.writeUInt32LE(compBuf.length, 20);
      central.writeUInt32LE(rawBuf.length, 24);
      central.writeUInt16LE(nameBuf.length, 28);
      central.writeUInt32LE(offset, 42);
      nameBuf.copy(central, 46);
      centrals.push(central);
      offset += local.length + compBuf.length;
    }
    const cdBuf = Buffer.concat(centrals);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, cdBuf, eocd]);
  }

  const docxBuf = makeZip([['word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Hello Word Doc &amp; Notes</w:t></w:r></w:p><w:p><w:r><w:t>Second Line</w:t></w:r></w:p></w:body></w:document>']]);
  const xlsxBuf = makeZip([
    ['xl/sharedStrings.xml', '<sst><si><t>Item</t></si><si><t>Total</t></si></sst>'],
    ['xl/worksheets/sheet1.xml', '<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row><row><c t="inlineStr"><is><t>Pen</t></is></c><c><v>45</v></c></row></sheetData></worksheet>'],
  ]);
  const pptxBuf = makeZip([['ppt/slides/slide1.xml', '<p:sld><a:p><a:r><a:t>Pitch Deck Title</a:t></a:r></a:p></p:sld>']]);

  assert.equal(extractOfficeDocumentText(docxBuf, '.docx'), 'Hello Word Doc & Notes\nSecond Line');
  assert.match(extractOfficeDocumentText(xlsxBuf, '.xlsx'), /\[Sheet 1\][\s\S]*Item \| Total[\s\S]*Pen \| 45/);
  assert.match(extractOfficeDocumentText(pptxBuf, '.pptx'), /\[Slide 1\][\s\S]*Pitch Deck Title/);

  const notices = [];
  const built = buildGeminiContents([], 'Read all 3 docs', [
    { name: 'report.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', data: docxBuf.toString('base64') },
    { name: 'budget.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', data: xlsxBuf.toString('base64') },
    { name: 'deck.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', data: pptxBuf.toString('base64') },
  ], notices);
  assert.equal(notices.length, 0);
  assert.match(built[0].parts[0].text, /Hello Word Doc & Notes/);
  assert.match(built[0].parts[1].text, /Pen \| 45/);
  assert.match(built[0].parts[2].text, /Pitch Deck Title/);

  const sandbox = { setTimeout, clearTimeout };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../source/dist/chat-workspace.js'), 'utf8'), sandbox);
  const ws = sandbox.JasmineChatWorkspace;

  assert.equal(ws.classifyAttachment({ name: 'report.docx' }).badge, 'DOCX');
  assert.equal(ws.classifyAttachment({ name: 'sheet.xlsx' }).badge, 'XLSX');
  assert.equal(ws.classifyAttachment({ name: 'slides.pptx' }).badge, 'PPTX');
  assert.equal(ws.classifyAttachment({ name: 'scan.pdf' }).badge, 'PDF');
  assert.equal(ws.formatFileSize(153600), '150 KB');
  assert.equal(ws.attachmentHint([{ name: 'report.docx', size: 12000 }, { name: 'sheet.xlsx', size: 8000 }]), '');

  const bundle = fs.readFileSync(path.join(__dirname, '../source/dist/assets/index-DvzbtQSu.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../source/dist/chat-workspace.css'), 'utf8');
  assert.ok(bundle.includes('_jcw?.AttachmentStrip?c.jsx(_jcw.AttachmentStrip,'));
  assert.ok(bundle.includes('_jcw?.AttachMenuButton?c.jsx(_jcw.AttachMenuButton,'));
  assert.ok(css.includes('.jattach-menu') && css.includes('.jatt-doc-card') && css.includes('.jlightbox'));
});

test('history cards keep the latest responder only for the mounted chat', () => {
  const {createComponents} = require('../source/dist/chat-workspace.js');
  let id, cell, dep, callback, cleanup;
  const {useMessageResponder} = createComponents({
    useMemo(factory, [key]) {
      if (id !== key) { id=key; cell=factory(); }
      return cell;
    },
    useLayoutEffect(effect) { cleanup?.(); cleanup=effect(); },
    useCallback(fn, [value]) {
      if (dep !== value) { dep=value; callback=fn; }
      return callback;
    },
  });
  const send=useMessageResponder(x=>'first '+x,'one');
  assert.equal(send('A'),'first A');
  assert.equal(useMessageResponder(x=>'second '+x,'one'), send);
  assert.equal(send('B'),'second B');
  const next=useMessageResponder(x=>'next '+x,'two');
  assert.equal(send('C'),undefined);
  assert.equal(next('D'),'next D');
  cleanup();
  assert.equal(next('E'),undefined);
  assert.equal(useMessageResponder(undefined,'two'),undefined);
});
