const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const Module = require('node:module');

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      dialog: {
        showMessageBox: async () => ({ response: 1 }),
      },
      app: { getVersion: () => '3.2.0', getPath: () => os.tmpdir() },
      shell: { openExternal: async () => {}, showItemInFolder: () => {} },
    };
  }
  return origLoad.apply(this, arguments);
};

const { WebSocket } = require('../source/node_modules/ws');
// The bridge reads its port at module load. Keep this fixture separate from a running Desktop.
const previousPort = process.env.JASMINE_BRIDGE_PORT;
process.env.JASMINE_BRIDGE_PORT = '0';
const { MobileBridge } = require('../source/electron/services/mobile-bridge');
if (previousPort === undefined) delete process.env.JASMINE_BRIDGE_PORT;
else process.env.JASMINE_BRIDGE_PORT = previousPort;

function httpGet(port, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method: 'GET',
      headers,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('PWA shell, webPairUrl QR, 6-digit pairing session, API auth, and device revocation work end-to-end', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-pwa-e2e-'));
  const chatMessages = [
    { id: 't1', role: 'user', content: 'hi' },
    { id: 't2', role: 'assistant', content: 'Hello from Laptop Jasmine!' },
  ];
  const bridge = new MobileBridge({
    app: { getVersion: () => '3.2.0', getPath: () => tmpDir },
    userDataDir: tmpDir,
    paths: {
      getNotesPath: () => path.join(tmpDir, 'notes.json'),
      getTasksPath: () => path.join(tmpDir, 'tasks.json'),
    },
    getMainWindow: () => null,
    getFaceLockManager: () => ({ isLocked: () => false }),
    getGoogleAuth: () => ({ getOwnerEmail: () => 'owner@example.com' }),
    getChatStore: () => ({
      load: async () => ([
        { id: 'c1', title: 'Chat 1', updatedAt: Date.now(), messages: chatMessages },
      ]),
      save: async () => true,
    }),
  });

  bridge._tryStartHttps = async () => {};
  const status = await bridge.start();
  assert.equal(status.status, 'live');
  assert.ok(status.webPairUrl.includes('#pair='));
  assert.ok(status.qrDataUrl.startsWith('data:image/png;base64,'));

  try {
    // 1. Public PWA shell assets serve cleanly without query token
    for (const [assetPath, expectedType] of [
      ['/remote', 'text/html'],
      ['/remote/app.js', 'application/javascript'],
      ['/remote/styles.css', 'text/css'],
      ['/remote/manifest.webmanifest', 'application/manifest+json'],
      ['/sw.js', 'application/javascript'],
      ['/remote/icon.svg', 'image/svg+xml'],
    ]) {
      const res = await httpGet(bridge.port, assetPath);
      assert.equal(res.status, 200, `${assetPath} status`);
      assert.ok(String(res.headers['content-type']).includes(expectedType), `${assetPath} mime ${res.headers['content-type']}`);
    }

    // 2. Unauthenticated API call fails closed
    const unauthApi = await httpGet(bridge.port, '/api/chats');
    assert.equal(unauthApi.status, 401);

    // 3. First-time WebSocket pairing via 6-digit approval code (no phone OAuth!)
    const deviceId = 'pwa_testdevice01';
    const firstSession = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`, {
        headers: { Origin: `http://127.0.0.1` },
      });
      ws.on('open', () => {
        ws.send(JSON.stringify({
          type: 'auth',
          token: bridge.token,
          pairingCode: '482910',
          deviceId,
          deviceName: 'Chrome (Android)',
          platform: 'web',
        }));
      });
      ws.on('message', (buf) => {
        const msg = JSON.parse(buf.toString('utf8'));
        if (msg.type === 'authenticated') {
          ws.close(1000);
          resolve(msg);
        }
      });
      ws.on('error', reject);
    });

    assert.equal(firstSession.success, true, JSON.stringify(firstSession));
    assert.ok(firstSession.deviceSession && firstSession.deviceSession.length >= 32);
    assert.equal(firstSession.ownerEmail, 'owner@example.com');

    // 4. Subsequent HTTP API call succeeds only with matching deviceId + deviceSession + token
    const missingSessApi = await httpGet(bridge.port, '/api/chats', {
      'X-Jasmine-Token': bridge.token,
      'X-Jasmine-Device': deviceId,
    });
    assert.equal(missingSessApi.status, 401);

    const validApi = await httpGet(bridge.port, '/api/chats', {
      'X-Jasmine-Token': bridge.token,
      'X-Jasmine-Device': deviceId,
      'X-Jasmine-Session': firstSession.deviceSession,
    });
    assert.equal(validApi.status, 200);
    const chatsBody = JSON.parse(validApi.body);
    assert.equal(chatsBody.ok, true);
    assert.equal(chatsBody.messages.length, 2);
    assert.equal(chatsBody.messages[1].sender, 'ai');

    // 5. Reconnect silently using persistent deviceSession (no pairingCode prompt)
    const silentReconnect = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`);
      ws.on('open', () => {
        ws.send(JSON.stringify({
          type: 'auth',
          token: bridge.token,
          deviceId,
          deviceSession: firstSession.deviceSession,
          deviceName: 'Chrome (Android)',
          platform: 'web',
        }));
      });
      ws.on('message', (buf) => {
        const msg = JSON.parse(buf.toString('utf8'));
        if (msg.type === 'authenticated') {
          ws.close(1000);
          resolve(msg);
        }
      });
      ws.on('error', reject);
    });
    assert.equal(silentReconnect.success, true);

    // 5b. Verify every element ID referenced by pwa/app.js exists in pwa/index.html
    const html = fs.readFileSync(path.join(__dirname, '..', 'source', 'electron', 'pwa', 'index.html'), 'utf8');
    const appJs = fs.readFileSync(path.join(__dirname, '..', 'source', 'electron', 'pwa', 'app.js'), 'utf8');
    for (const match of appJs.matchAll(/getElementById\('([^']+)'\)/g)) {
      assert.ok(html.includes(`id="${match[1]}"`), `index.html missing id="${match[1]}"`);
    }

    // 5c. Verify Notes & Reminders PC actions over authenticated WebSocket
    const noteReply = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`);
      ws.on('open', () => {
        ws.send(JSON.stringify({
          type: 'auth',
          token: bridge.token,
          deviceId,
          deviceSession: firstSession.deviceSession,
          platform: 'web',
        }));
      });
      ws.on('message', (buf) => {
        const msg = JSON.parse(buf.toString('utf8'));
        if (msg.type === 'authenticated') {
          ws.send(JSON.stringify({ type: 'pc_action', id: 'note_1', action: 'add_note', payload: { text: 'Test note from Stonic PWA' } }));
        } else if (msg.type === 'pc_action_result' && msg.id === 'note_1') {
          ws.close(1000);
          resolve(msg);
        }
      });
      ws.on('error', reject);
    });
    assert.equal(noteReply.ok, true);
    assert.equal(noteReply.notes.length, 1);

    // 5d. Verify silent upload, safe delete_file, and voice preference actions
    const wsAction = (action, payload = {}) => new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`);
      const reqId = `act_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
      ws.on('open', () => {
        ws.send(JSON.stringify({
          type: 'auth',
          token: bridge.token,
          deviceId,
          deviceSession: firstSession.deviceSession,
          platform: 'web',
        }));
      });
      ws.on('message', (buf) => {
        const msg = JSON.parse(buf.toString('utf8'));
        if (msg.type === 'authenticated') {
          ws.send(JSON.stringify({ type: 'pc_action', id: reqId, action, payload }));
        } else if (msg.type === 'pc_action_result' && msg.id === reqId) {
          ws.close(1000);
          resolve(msg);
        }
      });
      ws.on('error', reject);
    });

    bridge.downloadsSharedDir = path.join(tmpDir, 'shared-downloads');
    const upRes = await wsAction('upload_file', {
      name: 'synthetic-note.txt',
      base64: Buffer.from('hello laptop', 'utf8').toString('base64'),
      silent: true,
    });
    assert.equal(upRes.ok, true);
    assert.ok(fs.existsSync(upRes.path));
    // Silent upload did not append extra chat turns
    assert.equal(chatMessages.length, 2);

    const delBlocked = await wsAction('delete_file', { path: path.join(tmpDir, 'notes.json') });
    assert.equal(delBlocked.ok, false);

    const delOk = await wsAction('delete_file', { path: upRes.path });
    assert.equal(delOk.ok, true);
    assert.equal(delOk.unlinked, true);
    assert.equal(fs.existsSync(upRes.path), false);

    const vpRes = await wsAction('set_voice_pref', { voiceChoice: 'charon', voiceEngine: 'tts' });
    assert.equal(vpRes.ok, true);
    assert.equal(vpRes.voiceProfile.voiceName, 'Charon');
    assert.equal(vpRes.voiceProfile.engine, 'tts');

    // 6. Revoking paired device invalidates its session immediately
    const rev = bridge.revokeDevice(deviceId);
    assert.equal(rev.ok, true);
    const postRevokeApi = await httpGet(bridge.port, '/api/chats', {
      'X-Jasmine-Token': bridge.token,
      'X-Jasmine-Device': deviceId,
      'X-Jasmine-Session': firstSession.deviceSession,
    });
    assert.equal(postRevokeApi.status, 401);
  } finally {
    await bridge.shutdown();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Desktop voice profile and speech synthesis preserve Desktop voice without robotic prefixes', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-voice-sync-'));
  let mockVoice = 'live';
  let mockCharId = 'male_jarvis';
  let mockActiveChar = { id: 'male_jarvis', name: 'Jarvis', gender: 'male', prompt: 'Calm British butler.' };

  const bridge = new MobileBridge({
    app: { getVersion: () => '3.2.0', getPath: () => tmpDir },
    userDataDir: tmpDir,
    getVoiceBetaManager: () => ({
      getConfig: () => ({ voice: mockVoice, characterId: mockCharId }),
      getActiveCharacter: () => mockActiveChar,
    }),
  });

  try {
    const jarvisProfile = bridge._resolveDesktopVoiceProfile();
    assert.equal(jarvisProfile.voiceName, 'Charon');
    assert.equal(jarvisProfile.characterName, 'Jarvis');
    assert.equal(jarvisProfile.engine, 'live');

    mockCharId = 'female_soulmate';
    mockActiveChar = { id: 'female_soulmate', name: 'Jasmine', gender: 'female', prompt: 'Warm caring companion.' };
    const jasmineProfile = bridge._resolveDesktopVoiceProfile();
    assert.equal(jasmineProfile.voiceName, 'Aoede');
    assert.equal(jasmineProfile.characterName, 'Jasmine');
    assert.equal(jasmineProfile.engine, 'live');

    let capturedLive = null;
    let capturedTts = null;
    const fakeAi = {
      live: {
        connect: async (params) => {
          capturedLive = params;
          return {
            sendClientContent: (turn) => {
              capturedLive.sentTurn = turn;
              setImmediate(() => {
                params.callbacks.onmessage({
                  serverContent: {
                    modelTurn: { parts: [{ inlineData: { data: Buffer.from([1, 2, 3, 4]).toString('base64') } }] },
                  },
                });
                params.callbacks.onmessage({ serverContent: { turnComplete: true } });
              });
            },
            close: () => {},
          };
        },
      },
      models: {
        generateContent: async (req) => {
          capturedTts = req;
          return {
            candidates: [{
              content: {
                parts: [{ inlineData: { data: Buffer.from([5, 6, 7, 8]).toString('base64') } }],
              },
            }],
          };
        },
      },
    };

    const liveAudio = await bridge._synthesizeSpeech(fakeAi, 'Haan Saad, sab [warmly] bilkul theek hai!', jasmineProfile);
    assert.ok(liveAudio?.base64);
    assert.equal(liveAudio.engine, 'live');
    assert.equal(capturedLive.config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Aoede');
    assert.equal(capturedLive.sentTurn.turns[0].parts[0].text, 'Haan Saad, sab bilkul theek hai!');

    mockVoice = 'tts';
    const ttsProfile = bridge._resolveDesktopVoiceProfile();
    const ttsAudio = await bridge._synthesizeSpeech(fakeAi, '**Done!** Laptop ready hai.', ttsProfile);
    assert.ok(ttsAudio?.base64);
    assert.equal(ttsAudio.engine, 'tts');
    const sentPrompt = capturedTts.contents[0].parts[0].text;
    assert.equal(sentPrompt, 'Done! Laptop ready hai.');
    assert.ok(!sentPrompt.includes('Say naturally and clearly'), 'Must not prepend English narration prefix');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Chat document attachment supports PDF inlineData and UTF-8 text extraction cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-doc-qa-'));
  let storedChats = [{ id: 'c1', title: 'Chat 1', updatedAt: Date.now(), messages: [] }];
  const bridge = new MobileBridge({
    app: { getVersion: () => '3.2.0', getPath: () => tmpDir },
    userDataDir: tmpDir,
    getChatStore: () => ({
      load: async () => storedChats.map((c) => ({ ...c, messages: c.messages.map((m) => ({ ...m })) })),
      save: async (next) => {
        if (Array.isArray(next)) storedChats = next;
        return true;
      },
    }),
  });
  bridge.downloadsSharedDir = path.join(tmpDir, 'shared-downloads');
  const calls = [];
  bridge._runGeminiChat = async (opts) => {
    calls.push(opts);
    return { ok: true, text: 'Document summarized.', model: 'gemini-4-hydrogen', toolsUsed: [] };
  };

  try {
    const events = [];
    const send = (p) => events.push(p);

    // 1. UTF-8 text file QA
    await bridge._handleWsChat(send, {
      id: 'doc_txt_1',
      text: 'Summarize this log',
      documentName: 'notes.txt',
      documentMimeType: 'text/plain',
      documentBase64: Buffer.from('Line 1: Server healthy\nLine 2: Latency 42ms', 'utf8').toString('base64'),
    });
    assert.equal(calls.length, 1);
    assert.ok(calls[0].text.includes('Latency 42ms'));
    assert.equal(calls[0].imageBase64, '');
    assert.ok(fs.existsSync(path.join(bridge.downloadsSharedDir, 'notes.txt')));
    assert.equal(events.find((e) => e.type === 'chat_reply')?.text, 'Document summarized.');

    // 2. PDF binary QA passes application/pdf inlineData through
    const pdfPayload = Buffer.from('%PDF-1.4\n%fake-pdf-bytes\n', 'utf8').toString('base64');
    await bridge._handleWsChat(send, {
      id: 'doc_pdf_1',
      text: 'Key points batao',
      documentName: 'invoice.pdf',
      documentMimeType: 'application/pdf',
      documentBase64: pdfPayload,
    });
    assert.equal(calls.length, 2);
    assert.equal(calls[1].imageBase64, pdfPayload);
    assert.equal(calls[1].imageMimeType, 'application/pdf');
    assert.ok(calls[1].text.includes('Key points batao'));
    assert.ok(fs.existsSync(path.join(bridge.downloadsSharedDir, 'invoice.pdf')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Mobile workspace pc_actions list, create (in project), and switch Desktop chats with project context', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-mob-ws-'));
  const orgMod = require('../source/electron/services/organization');
  const chatsFile = path.join(tmpDir, 'chats.json');
  fs.writeFileSync(chatsFile, JSON.stringify([
    { id: 'c-existing', title: 'Existing Desktop Chat', timestamp: 1000, updatedAt: 1000, messages: [{ id: 'm1', role: 'user', text: 'old msg', timestamp: 1000 }] },
  ]));
  const store = {
    load: async () => JSON.parse(fs.readFileSync(chatsFile, 'utf8')),
    save: async (rows) => { fs.writeFileSync(chatsFile, JSON.stringify(rows)); return true; },
  };
  const fakeSafe = {
    isEncryptionAvailable: () => true,
    encryptString: (t) => Buffer.from(String(t), 'utf8'),
    decryptString: (b) => Buffer.from(b).toString('utf8'),
  };
  const org = orgMod.create(tmpDir, store, fakeSafe);
  const s1 = org.mutate({
    expectedRevision: org.state().revision,
    action: 'create',
    payload: { name: 'UP Forms', color: 'violet', instructions: 'Reply in Hinglish bullets.' },
  });
  const projId = s1.projects[0].id;

  const bridge = new MobileBridge({
    app: { getVersion: () => '3.2.0', getPath: () => tmpDir },
    userDataDir: tmpDir,
    getChatStore: () => store,
    getOrganization: () => org,
    getMainWindow: () => null,
  });

  try {
    const listed = await bridge._runPcAction('list_workspace', {});
    assert.equal(listed.ok, true);
    assert.equal(listed.projects.length, 1);
    assert.equal(listed.projects[0].name, 'UP Forms');
    assert.equal(listed.projects[0].hasInstructions, true);
    assert.equal(listed.chats.length, 1);

    const created = await bridge._runPcAction('new_chat', { projectId: projId });
    assert.equal(created.ok, true);
    assert.ok(created.chatId);
    assert.equal(created.workspace.activeProject?.name, 'UP Forms');
    assert.equal(bridge.activeDesktopChatId, created.chatId);
    // System prompt for Mobile Gemini chat now includes active Project instructions!
    const prompt = bridge._buildJasmineSystemPrompt();
    assert.match(prompt, /Active Desktop Project: UP Forms/);
    assert.match(prompt, /Reply in Hinglish bullets\./);

    const switched = await bridge._runPcAction('switch_chat', { chatId: 'c-existing' });
    assert.equal(switched.ok, true);
    assert.equal(switched.chatId, 'c-existing');
    assert.equal(switched.messages.length, 1);
    assert.equal(switched.messages[0].text, 'old msg');
    assert.equal(switched.workspace.activeProject, null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
