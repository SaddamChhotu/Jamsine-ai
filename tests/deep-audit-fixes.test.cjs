'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const Module = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-deep-audit-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function openMemoryTestDb(t) {
  const { migrate } = require('../source/electron/services/memory/schema');
  const db = new DatabaseSync(':memory:');
  t.after(() => { try { db.close(); } catch {} });
  let idx = 0;
  db.transaction = (fn) => (...args) => {
    const id = `tx${++idx}`;
    db.exec(`SAVEPOINT ${id}`);
    try { const val = fn(...args); db.exec(`RELEASE ${id}`); return val; }
    catch (e) { db.exec(`ROLLBACK TO ${id}; RELEASE ${id}`); throw e; }
  };
  db.pragma = (q) => Object.values(db.prepare(`PRAGMA ${q}`).get() || {})[0];
  migrate(db);
  return db;
}

// ── C2 / H1 / H2 / H3: Command Safety & Sensitive Paths ──────────────────────

test('C2/H2/H3 command-safety blocks userData tree, google_account.json, destructive ancestors, executables, and encoded PowerShell', () => {
  const {
    validateShellCommand,
    isSensitiveOrSystemPath,
    isDangerousExecutablePath,
  } = require('../source/electron/services/command-safety');

  const userData = path.join('C:', 'Users', 'TestUser', 'AppData', 'Roaming', 'jasmine_ai');
  const legacyData = path.join('C:', 'Users', 'TestUser', 'AppData', 'Roaming', 'Jasmine AI');
  const guards = [userData, legacyData];

  // Protected Jasmine auth/data files and entire profile tree
  assert.ok(isSensitiveOrSystemPath(path.join(userData, 'google_account.json'), guards));
  assert.ok(isSensitiveOrSystemPath(path.join(userData, 'chats.json'), guards));
  assert.ok(isSensitiveOrSystemPath(path.join(userData, 'memory', 'brain.db'), guards));
  assert.ok(isSensitiveOrSystemPath(path.join(legacyData, 'voice_beta.json'), guards));

  // User attachments inside userData are readable ONLY when allowUserAttachments:true && !destructive
  const attachFile = path.join(userData, 'project-files', 'notes.txt');
  assert.equal(isSensitiveOrSystemPath(attachFile, guards, { allowUserAttachments: true }), null);
  assert.ok(isSensitiveOrSystemPath(attachFile, guards, { allowUserAttachments: true, destructive: true }));
  assert.ok(isSensitiveOrSystemPath(attachFile, guards, { allowUserAttachments: false }));

  // Destructive ops on ancestor directories of userData must be blocked
  const roamingDir = path.join('C:', 'Users', 'TestUser', 'AppData', 'Roaming');
  assert.ok(isSensitiveOrSystemPath(roamingDir, guards, { destructive: true }));

  // Dangerous executables & scripts
  for (const dangerous of ['tool.exe', 'run.bat', 'script.ps1', 'link.lnk', 'macro.vbs', 'payload.hta', 'setup.msi']) {
    assert.equal(isDangerousExecutablePath(`C:\\Temp\\${dangerous}`), true, dangerous);
  }
  assert.equal(isDangerousExecutablePath('C:\\Temp\\report.pdf'), false);
  assert.equal(isDangerousExecutablePath('C:\\Temp\\photo.png'), false);

  // Shell command protection for google_account.json & quoted/colon encoded PowerShell
  assert.equal(validateShellCommand('Get-Content google_account.json').ok, false);
  assert.equal(validateShellCommand('powershell -e "SQBFAFgA"').ok, false);
  assert.equal(validateShellCommand('powershell -EncodedCommand:SQBFAFgA').ok, false);
});

// ── C1 / C5 / H4 / M5: main.js & system-handlers.js Security Wiring ──────────

test('C1/C5/H4/M5 main.js and system-handlers.js enforce sign-out teardown, FaceLock, bundled local URLs, SNI, and UNC blocking', () => {
  const mainJs = read('source/electron/main.js');
  const sysJs = read('source/electron/main/ipc/system-handlers.js');

  // C5: bundled local HTML tools allowlisted in isLocalAppUrl
  assert.match(mainJs, /'services',\s*'studio',\s*'index\.html'/);
  assert.match(mainJs, /'services',\s*'documents',\s*'index\.html'/);
  assert.match(mainJs, /'services',\s*'health',\s*'panel\.html'/);

  // C1: signed-out unloads mainWindow and central IPC gates on googleAuth.isSignedIn()
  assert.match(mainJs, /mainWindow\.loadURL\('about:blank'\)/);
  assert.match(mainJs, /googleAuth && !googleAuth\.isSignedIn\(\)/);

  // H4: FaceLock locks internal HTTP endpoints and stops voice/computer/wake-word
  assert.match(mainJs, /faceLockManager\?\.isLocked\?\.\(\) \|\| \(googleAuth && !googleAuth\.isSignedIn\(\)\)/);
  assert.match(mainJs, /desktop-google-auth:bridge-qr/);
  assert.match(mainJs, /return snap && snap\.qrDataUrl \? \{ ok: true, qrDataUrl: snap\.qrDataUrl \} : \{ ok: false \};/);

  // H1/H2/C2 in system-handlers.js
  assert.match(sysJs, /const \{ app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, Notification, shell \} = require\('electron'\)/);
  assert.match(sysJs, /isDangerousExecutablePath/);
  assert.doesNotMatch(sysJs, /require\('\.\/services\/command-safety'\)/);
  assert.match(sysJs, /\/\^\[\/\\\\\]\{2\}\//);
  assert.match(sysJs, /const servername = check\.hostname/);
});

// ── C3: File-Memory Secret Redaction in writeNote & bulkWrite ────────────────

test('C3 file-memory writeNote and bulkWrite redact secrets before storing pointers or notes', async (t) => {
  const dir = tempDir(t);
  const { FileMemory } = require('../source/electron/services/file-memory/store');
  const store = new FileMemory({ dir });
  const fakeKey = 'AIzaSy' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q';

  const r1 = await store.writeNote('/memories/notes/api.md', `---\nname: API Note\ndescription: Summary with ${fakeKey}\ntype: user\n---\n\nMy key is ${fakeKey} and I like jasmine tea.\n`, { addPointer: true });
  assert.equal(r1.ok, true);
  const readBack = fs.readFileSync(path.join(dir, 'notes', 'api.md'), 'utf8');
  assert.equal(readBack.includes(fakeKey), false);
  const indexContent = fs.readFileSync(path.join(dir, 'MEMORY.md'), 'utf8');
  assert.equal(indexContent.includes(fakeKey), false);

  const r2 = await store.bulkWrite([
    { rel: 'notes/bulk.md', text: `---\nname: Bulk\ndescription: test\ntype: user\n---\n\nBackup token ${fakeKey} stored here.\n` },
  ]);
  assert.equal(r2.written, 1);
  assert.equal(fs.readFileSync(path.join(dir, 'notes', 'bulk.md'), 'utf8').includes(fakeKey), false);
});

// ── C4 / H15 / H17: Memory Hard Forget, Export Scrubbing & Selective Rules ───

test('C4/H15/H17 hard forget scrubs episodes & audit events, exportAll excludes forgotten data, and selective rules avoid false positives', (t) => {
  const { MemoryStore } = require('../source/electron/services/memory/store');
  const selective = require('../source/electron/services/memory/selective');

  const db = openMemoryTestDb(t);
  const store = new MemoryStore(db);

  // Add a turn, episode, and memory with empty quote evidence
  const tRes = store.appendTurns({ channel: 'voice', sessionId: 's1', turns: [{ speaker: 'user', text: 'I secretly love green mango pickle.' }] });
  const turnId = tRes.turnIds[0];
  const epId = store.addEpisode({
    sessionKey: 'voice:s1',
    channel: 'voice',
    firstTurn: turnId,
    lastTurn: turnId,
    startTs: Date.now() - 1000,
    endTs: Date.now(),
    title: 'Food talk',
    summaryEn: 'User said: I secretly love green mango pickle.',
  });
  const mRes = store.addMemory({
    type: 'preference',
    text: 'I secretly love green mango pickle',
    evidence: [{ turnId, quote: '' }],
    userRequested: true,
  });
  assert.equal(mRes.ok, true);

  // Hard forget must scrub memory, turn, episode, and prior memory_events
  const fRes = store.forgetMemory(mRes.id, { hard: true });
  assert.equal(fRes.ok, true);

  const epAfter = store.getEpisode(epId);
  assert.ok(!epAfter || !epAfter.summary_en.includes('green mango pickle'));
  const events = store.listAudit({ targetKind: 'memory', targetId: mRes.id });
  for (const ev of events) {
    assert.ok(!String(ev.before || '').includes('green mango pickle'));
    assert.ok(!String(ev.after || '').includes('green mango pickle'));
  }

  // exportAll must not leak forgotten turns or retracted memories
  const exported = store.exportAll();
  const serialized = JSON.stringify(exported);
  assert.equal(serialized.includes('green mango pickle'), false);

  // addIntention & addEpisode redact API keys
  const fakeKey = 'AIzaSy' + 'Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4J';
  const iRes = store.addIntention({ what: `Rotate ${fakeKey} tomorrow`, createdBy: 'user' });
  assert.equal(iRes.ok, true);
  assert.equal(store.getIntention(iRes.id).what.includes(fakeKey), false);

  // H15 selective.js: normal numbers, "password manager", and Hindi "पता है" are NOT blocked; real secrets ARE blocked
  const isBlocked = (s) => selective.secret(s) || selective.sensitive(s);
  assert.equal(isBlocked('My order number is 123456'), false);
  assert.equal(isBlocked('I use a password manager for safety'), false);
  assert.equal(isBlocked('मुझे पता है कि कल छुट्टी है'), false);
  assert.equal(isBlocked('my password is elephant'), true);
  assert.equal(isBlocked('मेरा ओटीपी 123456 है'), true);
  assert.equal(isBlocked('मेरा पता 42 Civil Lines है'), true);
});

// ── C8 / C9 / H6: Desktop Bundle, Sidebar Modal & Flow-Main Rename ──────────

test('C8/C9/H6 Desktop city save, sidebar modal placement, and flow-main rename-chat serialization', async () => {
  const bundle = read('source/dist/assets/index-DvzbtQSu.js');
  const sidebarJs = read('source/dist/sidebar.js');
  const sidebarCss = read('source/dist/sidebar.css');

  // C8: onSaveCity passes ("location", city), UTe fallback passes onUpdateProfile, handleRenameChatFn patches title only
  assert.match(bundle, /onSaveCity:updProf\?city=>updProf\("location",city\):void 0/);
  assert.doesNotMatch(bundle, /onSaveCity:updProf\?city=>updProf\(\{\.\.\.\(t\|\|\{\}\),location:city\}\):void 0/);
  assert.match(bundle, /c\.jsx\(LTe,\{userName:x,userProfile:t,onUpdateProfile:updProf,onHide:/);
  assert.match(bundle, /Lt\.find\(c=>c\.id!==id&&c\.id!=='jasmine-mobile-bridge'\)/);

  // C9: projectModalEl rendered outside <aside className="jbox"> and CSS supports .jmodal directly
  const returnIdx = sidebarJs.indexOf('return h(R.Fragment,null,');
  assert.ok(returnIdx > 0);
  const returnBlock = sidebarJs.slice(returnIdx);
  assert.match(returnBlock, /projectModalEl\)/);
  assert.match(sidebarCss, /\.jmodal :is\(button,input,select,textarea\)/);

  // H6: flow-main rename-chat checks holdUntil and calls bridge.renameDesktopChat()
  const { register } = require('../source/electron/services/flow-main');
  const handlers = new Map();
  let renameCalled = null;
  const rows = [{ id: 'c1', title: 'Old', messages: [{ id: 'm1', text: 'hi' }] }];
  register({
    ipcMain: { handle: (ch, fn) => handlers.set(ch, fn) },
    authorize: (_e, fn) => fn(),
    bridge: () => ({
      _pendingLiveMobileTurn: null,
      renameDesktopChat: async (id, clean) => {
        renameCalled = { id, clean };
        rows[0].title = clean;
        return { ok: true, rows };
      },
    }),
    store: { load: async () => rows, save: async () => true },
    idle: () => true,
    changed: () => {},
  });

  // During active hold, rename-chat returns { retry: true }
  await handlers.get('organization:hold')({});
  const heldRes = await handlers.get('organization:rename-chat')({}, { id: 'c1', title: 'New Name' });
  assert.deepEqual(heldRes, { retry: true });
  await handlers.get('organization:release')({});

  // After release, rename-chat calls bridge.renameDesktopChat cleanly
  const okRes = await handlers.get('organization:rename-chat')({}, { id: 'c1', title: '  Fresh Title  ' });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.title, 'Fresh Title');
  assert.deepEqual(renameCalled, { id: 'c1', clean: 'Fresh Title' });
});

// ── H10 / H21 / H22 / H23: Mobile Bridge, PWA, Web Search & Worker ──────────

test('H10/H21/H22/H23 mobile-bridge backup key failover, trackpad click without coords, Live TTS race fix, PWA CSP/VAD, and Worker close codes', async () => {
  const originalLoad = Module._load;
  Module._load = function (name, ...args) {
    if (name === 'electron') return { BrowserWindow: { getFocusedWindow: () => null }, screen: { getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }) } };
    return originalLoad.call(this, name, ...args);
  };
  const { MobileBridge } = require('../source/electron/services/mobile-bridge');
  Module._load = originalLoad;

  // H21: _sendScreenInput allows click without xNorm/yNorm (trackpad tap-to-click)
  const mb = Object.create(MobileBridge.prototype);
  mb._inputWorkerPending = [];
  let sentLine = null;
  mb._ensureInputWorker = () => ({
    stdin: {
      write: (line) => {
        sentLine = JSON.parse(line.trim());
        const pending = mb._inputWorkerPending.shift();
        pending?.resolve({ ok: true });
      },
    },
  });
  const clickRes = await mb._sendScreenInput({ kind: 'click' });
  assert.equal(clickRes.ok, true);
  assert.equal(sentLine.kind, 'click');
  assert.equal(sentLine.xNorm, undefined);

  // H23: _synthesizeLiveSpeech sends prompt even when setupComplete fires BEFORE connect() resolves
  let sentClientPrompt = false;
  const fakeAi = {
    live: {
      connect: ({ callbacks }) => {
        // Trigger setupComplete synchronously BEFORE promise resolves
        callbacks.onmessage({ setupComplete: true });
        return Promise.resolve({
          sendClientContent: () => {
            sentClientPrompt = true;
            callbacks.onmessage({
              serverContent: {
                modelTurn: { parts: [{ inlineData: { data: Buffer.alloc(64).toString('base64') } }] },
                turnComplete: true,
              },
            });
          },
          close: () => {},
        });
      },
    },
  };
  const liveAudio = await mb._synthesizeLiveSpeech(fakeAi, 'Namaste');
  assert.equal(sentClientPrompt, true);
  assert.ok(liveAudio && liveAudio.mimeType === 'audio/wav' && liveAudio.base64.length > 0);

  // H10: web-search.js searchWithOwnKeys fails over to keys.geminiBackup when primary fails
  const webSearch = require('../source/electron/services/web-search');
  webSearch._forgetAll();
  const seenKeys = [];
  const searchRes = await webSearch.searchWithOwnKeys({
    keys: { gemini: 'primary-bad-key', geminiBackup: 'backup-good-key' },
    query: 'weather delhi',
    fetchImpl: async (_url, opts) => {
      const k = opts?.headers?.['x-goog-api-key'];
      seenKeys.push(k);
      if (k === 'primary-bad-key') {
        return { status: 403, text: async () => JSON.stringify({ error: { message: 'API key invalid' } }) };
      }
      return {
        status: 200,
        text: async () => JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Delhi is sunny 24C' }] }, groundingMetadata: { groundingChunks: [] } }],
        }),
      };
    },
  });
  assert.equal(searchRes.ok, true);
  assert.ok(seenKeys.includes('primary-bad-key'));
  assert.ok(seenKeys.includes('backup-good-key'));

  // H22 / H23 PWA checks
  const pwaApp = read('source/electron/pwa/app.js');
  const pwaHtml = read('source/electron/pwa/index.html');
  const pwaSw = read('source/electron/pwa/sw.js');
  const pwaManifest = JSON.parse(read('source/electron/pwa/manifest.webmanifest'));

  assert.doesNotMatch(pwaApp, /data:audio\/wav;base64/);
  assert.match(pwaApp, /c\.vadInterval = setInterval/);
  assert.match(pwaApp, /case 'token_revoked':/);
  assert.match(pwaApp, /case 'server_shutdown':/);
  assert.doesNotMatch(pwaHtml, /style="--screen-zoom: 1;"/);
  assert.doesNotMatch(pwaHtml, /style="--orb-level: 0;"/);
  assert.match(pwaSw, /res\.status >= 500/);
  assert.equal(pwaManifest.orientation, 'any');
});

// ── H13 / H14 / H18 / H19 / H20: Awareness, Presence, Skills, Media, Docs ────

test('H13/H14/H18/H19/H20 awareness lock cleanup, document decimal/DPI/Hindi commands, media-finder parsers, and skills supporting files', (t) => {
  // H13: AwarenessManager clears live frame on _onLock and attaches power listeners on setLiveWatch(true)
  const originalLoad = Module._load;
  Module._load = function (name, ...args) {
    if (name === 'electron') return { app: { getPath: () => tempDir(t) }, powerMonitor: { on() {}, removeListener() {} }, screen: {}, desktopCapturer: {} };
    return originalLoad.call(this, name, ...args);
  };
  delete require.cache[require.resolve('../source/electron/services/awareness-manager')];
  const { AwarenessManager } = require('../source/electron/services/awareness-manager');
  Module._load = originalLoad;
  const am = new AwarenessManager({ getMainWindow: () => null });
  am._liveFrame = { jpeg: Buffer.from('x') };
  am._onLock();
  assert.equal(am._locked, true);
  assert.equal(am._liveFrame, null);

  // H20: document-commands.js supports decimal cm/mm, DPI, "प्रीव्यू बनाएं", and "नई कॉपी सेव"
  const docCmd = require('../source/dist/document-commands');
  const dec = docCmd.parse('3.5 by 4.5 cm');
  assert.equal(dec.action, 'size');
  assert.equal(dec.unit, 'cm');
  assert.equal(dec.w, 3.5);
  assert.equal(dec.h, 4.5);

  const dpi = docCmd.parse('300 dpi');
  assert.equal(dpi.action, 'dpi');
  assert.equal(dpi.dpi, 300);

  assert.equal(docCmd.parse('प्रीव्यू बनाएं').action, 'prepare');
  assert.equal(docCmd.parse('नई कॉपी सेव करो').action, 'save');

  // H18: skills/library.js copies supporting files in ensurePlugin and updates version hash
  const dir = tempDir(t);
  const skillsRoot = path.join(dir, 'skills');
  const pluginRoot = path.join(dir, 'plugin');
  const { SkillsLibrary } = require('../source/electron/services/skills/library');
  const lib = new SkillsLibrary({ skillsDir: () => skillsRoot, pluginDir: pluginRoot });
  const created = lib.save({ name: 'Demo Skill', description: 'Helps test', body: 'Do the demo.' });
  assert.equal(created.ok, true);
  const skillId = created.skill?.name || 'demo-skill';
  fs.writeFileSync(path.join(skillsRoot, skillId, 'helper.txt'), 'v1-data', 'utf8');
  const eng1 = lib.forEngine();
  assert.ok(fs.existsSync(path.join(pluginRoot, 'skills', skillId, 'helper.txt')));
  fs.writeFileSync(path.join(skillsRoot, skillId, 'helper.txt'), 'v2-data-changed', 'utf8');
  const eng2 = lib.forEngine();
  assert.notEqual(eng1.version, eng2.version);
  assert.equal(fs.readFileSync(path.join(pluginRoot, 'skills', skillId, 'helper.txt'), 'utf8'), 'v2-data-changed');

  // H19: media-finder.js validates dai.ly slugs, Instagram username paths, and 3-digit durationSeconds
  const mediaFinder = require('../source/electron/services/media-finder');
  const ig = mediaFinder.parseLink('https://www.instagram.com/someuser/reel/AbCdEf12345/');
  assert.equal(ig?.platform, 'instagram');
  assert.ok(ig?.embedUrl?.includes('AbCdEf12345'));
  const dmBad = mediaFinder.parseLink('https://dai.ly/not_valid!!');
  assert.equal(dmBad, null);
  assert.equal(mediaFinder.durationSeconds('100:05:10'), 100 * 3600 + 5 * 60 + 10);
});
