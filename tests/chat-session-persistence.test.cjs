'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const Module = require('node:module');

const {
  parseTimestamp,
  dedupeMessages,
  mergeChatMessages,
  mergeChatRow,
} = require('../source/electron/services/chat-merge');
const {
  createChatSelectionStore,
  resolveStartupSelection,
} = require('../source/electron/services/chat-selection');
const { createChatStore } = require('../source/electron/services/chat-store');
const { register: registerFlow } = require('../source/electron/services/flow-main');
const { create: createOrganization } = require('../source/electron/services/organization');

const origLoad = Module._load;
Module._load = function (id, ...args) {
  return id === 'electron' ? {} : origLoad.call(this, id, ...args);
};
const { MobileBridge } = require('../source/electron/services/mobile-bridge');
Module._load = origLoad;

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'JasmineSessionTest-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function createHarness(t, initialChats = [], { locked = false } = {}) {
  const dir = makeTempDir(t);
  const chatsPath = path.join(dir, 'chats.json');
  if (initialChats !== null) {
    fs.writeFileSync(chatsPath, JSON.stringify(initialChats), 'utf8');
  }
  const store = createChatStore({ getFilePath: () => chatsPath, logger: { warn() {}, log() {} } });
  const selectionStore = createChatSelectionStore({ userDataDir: dir, logger: { warn() {}, log() {} } });
  const fakeSafeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(String(s), 'utf8'),
    decryptString: (b) => Buffer.from(b).toString('utf8'),
  };
  const org = createOrganization(dir, store, fakeSafeStorage);
  let isLocked = locked;
  const bridge = new MobileBridge({
    app: { getPath: () => dir },
    userDataDir: dir,
    paths: { getChatsPath: () => chatsPath },
    getChatStore: () => store,
    getOrganization: () => org,
    getFaceLockManager: () => ({ isLocked: () => isLocked }),
    getMainWindow: () => null,
  });
  const handlers = new Map();
  let changedCalls = 0;
  const authorize = (_event, fn) => {
    if (isLocked) throw new Error('Unavailable');
    return fn();
  };
  const flowHandle = registerFlow({
    ipcMain: { handle: (ch, fn) => handlers.set(ch, fn) },
    authorize,
    bridge: () => bridge,
    store,
    selectionStore,
    organization: org,
    idle: () => !bridge._pendingLiveMobileTurn,
    changed: () => { changedCalls += 1; },
  });
  return {
    dir,
    chatsPath,
    store,
    selectionStore,
    org,
    bridge,
    handlers,
    flowHandle,
    getChangedCalls: () => changedCalls,
    setLocked: (v) => { isLocked = v; },
  };
}

function createSidebarHarness(width = 1440) {
  const windowObj = {};
  const state = [];
  const refs = [];
  const effects = [];
  const buttons = [];
  const badges = [];
  const previews = [];
  const restoreBtns = [];
  const pages = [];
  let i = 0;
  let j = 0;
  let rows = 0;

  class Observer {
    constructor(cb) { this.cb = cb; }
    observe() { pages.push(this.cb); }
    disconnect() {}
  }

  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../source/dist/sidebar.js'), 'utf8'),
    {
      window: windowObj,
      innerWidth: width,
      Intl,
      IntersectionObserver: Observer,
      document: { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' },
      requestAnimationFrame: () => {},
      setInterval: () => 1,
      clearInterval: () => {},
    }
  );

  const panel = windowObj.jasminePanel({
    useState(x) {
      const k = i++;
      if (!(k in state)) state[k] = typeof x === 'function' ? x() : x;
      return [state[k], (v) => { state[k] = typeof v === 'function' ? v(state[k]) : v; }];
    },
    useRef(x) { return refs[j++] ??= { current: x }; },
    useEffect(f) { effects.push(f); },
    useMemo: (f) => f(),
    useLayoutEffect(f) { effects.push(f); },
    Fragment: Symbol('Fragment'),
    createElement(fn, p, ...children) {
      if (typeof fn === 'function') return fn({ ...p, children });
      if (p?.className?.startsWith('jrow ')) rows += 1;
      if (p?.className === 'jtitle') buttons.push(p);
      if (p?.className === 'jarch-tag') badges.push(children.join(''));
      if (p?.className === 'jpreview') previews.push(children.join(''));
      if (p?.className === 'jarch-restore') restoreBtns.push(p);
      if (p?.style?.display === 'flow-root') {
        p.ref.current = { closest: () => null, contains: () => false, offsetHeight: 1400 };
      }
      return { fn, p, children };
    },
  });

  return {
    state,
    buttons,
    badges,
    previews,
    restoreBtns,
    pages,
    render(props) {
      i = j = rows = 0;
      buttons.length = badges.length = previews.length = restoreBtns.length = pages.length = effects.length = 0;
      panel({ managed: true, active: 'A', width: 340, ...props });
      if (effects[0]) effects[0]();
      for (const f of effects.slice(1)) {
        if (String(f).includes('const el=host.current')) f();
      }
      return rows;
    },
  };
}

test('T01: 20 restart/port-change cycles restore confirmed older chat A via chat-selection.json (plus legacy migration & corrupt recovery)', async (t) => {
  const chats = [
    { id: 'chat-A', title: 'Older Confirmed', timestamp: 1700000100000, messages: [{ id: 'm1', role: 'user', content: 'hello A', timestamp: 1700000100000 }] },
    { id: 'chat-B', title: 'Newer Other', timestamp: 1700009900000, messages: [{ id: 'm2', role: 'user', content: 'hello B', timestamp: 1700009900000 }] },
  ];
  const h = createHarness(t, chats);

  // Confirm older chat A as active
  const accepted = await h.handlers.get('organization:active')({}, 'chat-A');
  assert.equal(accepted, true);

  // Verify chat-selection.json contains ONLY metadata (no messages, titles, or secrets)
  const rawSel = JSON.parse(fs.readFileSync(h.selectionStore.filePath, 'utf8'));
  assert.equal(rawSel.version, 1);
  assert.equal(rawSel.activeChatId, 'chat-A');
  assert.equal(rawSel.cleared, false);
  assert.deepEqual(Object.keys(rawSel).sort(), ['activeChatId', 'cleared', 'revision', 'updatedAt', 'version']);

  // Simulate 20 full restarts / port changes with empty or conflicting legacy localStorage
  for (let cycle = 0; cycle < 20; cycle += 1) {
    const freshSel = createChatSelectionStore({ userDataDir: h.dir, logger: { warn() {} } });
    const loaded = freshSel.load();
    const resolved = resolveStartupSelection({
      selection: loaded,
      chats,
      archivedIds: [],
      legacyActiveId: cycle % 2 === 0 ? '' : 'chat-B',
    });
    assert.equal(resolved.activeChatId, 'chat-A', `Cycle ${cycle + 1} must restore chat-A`);
    assert.equal(resolved.source, 'selection');
  }

  // Test 1-time legacy migration when chat-selection.json does not exist yet
  const freshDir = makeTempDir(t);
  const migStore = createChatSelectionStore({ userDataDir: freshDir, logger: { warn() {} } });
  const mig = resolveStartupSelection({
    selection: migStore.load(),
    chats,
    archivedIds: [],
    legacyActiveId: 'chat-A',
  });
  assert.equal(mig.activeChatId, 'chat-A');
  assert.equal(mig.source, 'migrated');
  assert.equal(mig.migrated, true);

  // Test corrupt chat-selection.json recovery (moved aside, never throws)
  fs.writeFileSync(migStore.filePath, '{corrupt json!!!', 'utf8');
  const recovered = migStore.load();
  assert.equal(recovered.corrupt, true);
  assert.equal(recovered.exists, false);
  assert.equal(recovered.activeChatId, '');
  const asideFiles = fs.readdirSync(freshDir).filter((f) => f.startsWith('chat-selection.json.corrupt-'));
  assert.equal(asideFiles.length, 1);
});

test('T02: duplicate message IDs collapse to 1 canonical entry while distinct IDs with identical text stay preserved', async (t) => {
  const dupes = [
    { id: 'A0', role: 'assistant', content: 'Hel', isStreaming: true, timestamp: 1000 },
    { id: 'A0', role: 'assistant', content: 'Hello full answer', isStreaming: false, timestamp: 1005 },
    { id: 'u1', role: 'user', content: 'ok', timestamp: 1010 },
    { id: 'u2', role: 'user', content: 'ok', timestamp: 1020 },
  ];
  const cleaned = dedupeMessages(dupes);
  assert.equal(cleaned.length, 3);
  assert.equal(cleaned[0].id, 'A0');
  assert.equal(cleaned[0].content, 'Hello full answer');
  assert.equal(cleaned[0].isStreaming, false);
  assert.equal(cleaned[1].id, 'u1');
  assert.equal(cleaned[2].id, 'u2');

  // Verify chat-store.save also collapses duplicate message IDs on write
  const h = createHarness(t, []);
  await h.store.save([{ id: 'c1', title: 'Dedup Chat', timestamp: 2000, messages: dupes }]);
  const disk = await h.store.load();
  assert.equal(disk[0].messages.length, 3);
  assert.deepEqual(disk[0].messages.map((m) => m.id), ['A0', 'u1', 'u2']);
});

test('T03: stale renderer autosave preserves newly saved desktop message v1 and voice turns', async (t) => {
  const h = createHarness(t, [
    {
      id: 'chat-1',
      title: 'Work Thread',
      timestamp: 1000,
      updatedAt: 1000,
      messages: [
        { id: 'u0', role: 'user', content: 'first', timestamp: 1000 },
        { id: 'v1', role: 'assistant', content: 'voice reply v1', timestamp: 2000 },
      ],
    },
  ]);

  // Stale renderer autosave only knows about u0 (missing v1)
  const ok = await h.bridge.saveDesktopChats([
    {
      id: 'chat-1',
      title: 'Work Thread',
      timestamp: 1000,
      updatedAt: 1000,
      messages: [{ id: 'u0', role: 'user', content: 'first', timestamp: 1000 }],
    },
  ]);
  assert.equal(ok, true);

  const saved = await h.store.load();
  const c1 = saved.find((c) => c.id === 'chat-1');
  assert.deepEqual(c1.messages.map((m) => m.id), ['u0', 'v1']);
  assert.equal(c1.messages[1].content, 'voice reply v1');
});

test('T04: unified ISO + numeric timestamps never turn ISO into 0 and sidebar previews & midnight regrouping work', () => {
  assert.equal(parseTimestamp('2026-12-17T02:08:00.000Z'), Date.parse('2026-12-17T02:08:00.000Z'));
  assert.equal(parseTimestamp(1797473280000), 1797473280000);
  assert.equal(parseTimestamp('1797473280000'), 1797473280000);
  assert.equal(parseTimestamp('invalid-date'), 0);

  // Verify renderer bundle F4e no longer coerces ISO timestamps via Number(...)||0
  const bundle = fs.readFileSync(path.join(__dirname, '../source/dist/assets/index-DvzbtQSu.js'), 'utf8');
  assert.doesNotMatch(bundle, /timestamp:Number\(e\[t\(543\)\]\)\|\|0/);
  assert.match(bundle, /Date\.parse\(v\)\|\|0/);

  // Verify sidebar shows 1-line last visible preview (ignoring hidden/system prompts)
  const view = createSidebarHarness();
  view.state[2] = { projects: [], links: [] };
  view.render({
    chats: [
      {
        id: 'A',
        title: 'Daily Work',
        timestamp: '2026-12-17T02:08:00.000Z',
        messages: [
          { id: 'm1', role: 'user', text: 'Visible user question', timestamp: 1000 },
          { id: 'm2', role: 'assistant', text: '[SYSTEM_INIT_FETCH] hidden prompt', timestamp: 2000 },
          { id: 'm3', role: 'assistant', text: 'Hidden note', isHidden: true, timestamp: 3000 },
        ],
      },
    ],
  });
  assert.deepEqual(view.previews, ['Visible user question']);

  // Verify sidebar registers midnight / visibilitychange refresh without creating chats
  const sidebarSrc = fs.readFileSync(path.join(__dirname, '../source/dist/sidebar.js'), 'utf8');
  assert.match(sidebarSrc, /visibilitychange/);
  assert.match(sidebarSrc, /toDateString\(\)/);
});

test('T05: character switch listener does NOT auto-create a New Chat and only clears betaSession', () => {
  const bundle = fs.readFileSync(path.join(__dirname, '../source/dist/assets/index-DvzbtQSu.js'), 'utf8');
  assert.doesNotMatch(bundle, /if\(e0\.detail\?\.\[Oe\(448\)\]!==Oe\(570\)\|\|!hx\.current\|\|Sm\[Oe\(464\)\]\[Oe\(460\)\]\[Oe\(491\)\]===0\)return;Jm\(\)/);
  assert.match(bundle, /if\(e0\.detail\?\.\[Oe\(448\)\]!==Oe\(570\)\|\|!hx\.current\)return;const cid=p2\[Oe\(464\)\];if\(cid\)fr\(cid,""\)/);
});

test('T06: first-save race promotes new chat X for phone sync & >12h confirmed Desktop chat stays active on phone', async (t) => {
  const oldTs = Date.now() - 18 * 3600 * 1000; // 18 hours old (> 12h fallback threshold)
  const h = createHarness(t, [
    {
      id: 'chat-old',
      title: 'Yesterday Confirmed',
      timestamp: oldTs,
      updatedAt: oldTs,
      messages: [{ id: 'u1', role: 'user', content: 'from yesterday', timestamp: oldTs }],
    },
  ]);

  // Step 1: Confirm chat-old, then simulate fresh restart via bootstrapBridgeSelection
  assert.equal(await h.handlers.get('organization:active')({}, 'chat-old'), true);
  h.bridge.activeDesktopChatId = '';
  h.bridge._desktopSelectionId = '';
  const restoredId = await h.flowHandle.bootstrapBridgeSelection();
  assert.equal(restoredId, 'chat-old');
  assert.equal(h.bridge.activeDesktopChatId, 'chat-old');

  // Phone turn >12h later must still route into chat-old (NOT jasmine-mobile-bridge)
  const turnOld = await h.bridge._beginSyncedUserTurn('m-next-morning', 'Good morning from phone');
  assert.equal(turnOld.chatId, 'chat-old');
  await h.bridge._finishSyncedAssistantTurn('m-next-morning', { aiText: 'Good morning!' });

  // Step 2: First-save race — renderer activates brand-new chat X before save-chats writes X to disk
  const earlyAccepted = await h.handlers.get('organization:active')({}, 'chat-X');
  assert.equal(earlyAccepted, false);
  assert.equal(h.flowHandle.getPendingActiveId(), 'chat-X');

  // Now save-chats writes chat-X and triggers onChatsSaved
  const nextRows = [
    ...(await h.store.load()),
    { id: 'chat-X', title: 'Brand New X', timestamp: Date.now(), updatedAt: Date.now(), messages: [{ id: 'x1', role: 'user', content: 'hi X', timestamp: Date.now() }] },
  ];
  await h.bridge.saveDesktopChats(nextRows);
  const promoted = await h.flowHandle.onChatsSaved(nextRows);
  assert.equal(promoted, true);
  assert.equal(h.bridge.activeDesktopChatId, 'chat-X');
  assert.equal(h.selectionStore.load().activeChatId, 'chat-X');

  // Next phone turn routes directly into chat-X!
  const turnX = await h.bridge._beginSyncedUserTurn('m-for-x', 'Phone msg for X');
  assert.equal(turnX.chatId, 'chat-X');
});

test('T07: stale autosave cannot revert confirmed rename or resurrect deleted chat', async (t) => {
  const h = createHarness(t, [
    { id: 'c1', title: 'New Chat', timestamp: 1000, updatedAt: 1000, messages: [{ id: 'm1', role: 'user', content: 'hi', timestamp: 1000 }] },
    { id: 'c2', title: 'To Delete', timestamp: 2000, updatedAt: 2000, messages: [{ id: 'm2', role: 'user', content: 'bye', timestamp: 2000 }] },
  ]);

  assert.equal(await h.handlers.get('organization:active')({}, 'c1'), true);
  const ren = await h.handlers.get('organization:rename-chat')({}, { id: 'c1', title: 'Tax Filing 2026' });
  assert.equal(ren.ok, true);

  // Delete c2 explicitly via hold + select
  assert.equal(await h.handlers.get('organization:hold')({}), true);
  const delRes = await h.handlers.get('organization:select')({}, {
    from: 'c1',
    id: 'c1',
    remove: 'c2',
    rows: [{ id: 'c1', title: 'Tax Filing 2026', timestamp: 1000, updatedAt: 1000, messages: [{ id: 'm1', role: 'user', content: 'hi', timestamp: 1000 }] }],
  });
  assert.equal(delRes.ok, true);
  await h.handlers.get('organization:release')({});

  // Now a stale autosave arrives with old title 'New Chat' AND resurrected 'c2'
  await h.bridge.saveDesktopChats([
    { id: 'c1', title: 'New Chat', timestamp: 1000, updatedAt: 1000, messages: [{ id: 'm1', role: 'user', content: 'hi', timestamp: 1000 }] },
    { id: 'c2', title: 'To Delete', timestamp: 2000, updatedAt: 2000, messages: [{ id: 'm2', role: 'user', content: 'bye', timestamp: 2000 }] },
  ]);

  const disk = await h.store.load();
  assert.equal(disk.length, 1);
  assert.equal(disk[0].id, 'c1');
  assert.equal(disk[0].title, 'Tax Filing 2026');
});

test('T08: deleting last chat clears selection to unsaved draft and writes zero stray empty chats', async (t) => {
  const h = createHarness(t, [
    { id: 'only-1', title: 'Only Chat', timestamp: 5000, updatedAt: 5000, messages: [{ id: 'm1', role: 'user', content: 'solo', timestamp: 5000 }] },
  ]);
  assert.equal(await h.handlers.get('organization:active')({}, 'only-1'), true);
  assert.equal(await h.handlers.get('organization:hold')({}), true);

  const res = await h.handlers.get('organization:select')({}, {
    from: 'only-1',
    id: '',
    remove: 'only-1',
    clear: true,
    rows: [],
  });
  assert.equal(res.ok, true);
  assert.equal(res.activeChatId, '');
  await h.handlers.get('organization:release')({});

  assert.deepEqual(await h.store.load(), []);
  assert.equal(h.selectionStore.load().cleared, true);
  assert.equal(h.selectionStore.load().activeChatId, '');
  assert.equal(h.bridge.activeDesktopChatId, '');

  // Unsaved empty drafts are ignored by saveDesktopChats and hidden in sidebar
  await h.bridge.saveDesktopChats([
    { id: 'draft-1', title: 'New Chat', timestamp: Date.now(), messages: [], _unsavedDraft: true },
  ]);
  assert.deepEqual(await h.store.load(), []);

  const view = createSidebarHarness();
  view.state[2] = { projects: [], links: [] };
  const renderedRows = view.render({
    active: 'draft-1',
    chats: [{ id: 'draft-1', title: 'New Chat', timestamp: Date.now(), messages: [], _unsavedDraft: true }],
  });
  assert.equal(renderedRows, 0);
});

test('T09: archived active chat is rejected on boot, hidden from phone routing, and searchable in Ctrl+K with Archived badge + Restore', async (t) => {
  const h = createHarness(t, [
    { id: 'c-arch', title: 'Secret Archive', timestamp: 9000, updatedAt: 9000, messages: [{ id: 'm1', role: 'user', text: 'archive needle phrase', timestamp: 9000 }] },
    { id: 'c-live', title: 'Active Normal', timestamp: 5000, updatedAt: 5000, messages: [{ id: 'm2', role: 'user', text: 'normal chat', timestamp: 5000 }] },
  ]);
  assert.equal(await h.handlers.get('organization:active')({}, 'c-arch'), true);

  // Archive c-arch in organization and notify flowHandle
  const orgState = h.org.mutate({ expectedRevision: h.org.state().revision, action: 'archive', payload: { chatId: 'c-arch' } });
  assert.ok(orgState.links.some((l) => l.chatId === 'c-arch' && l.archivedAt));
  await h.flowHandle.onChatArchived('c-arch');

  // Startup selection must NOT reopen archived c-arch — falls back to c-live
  const selRes = await h.handlers.get('organization:selection')({}, { action: 'get', legacyId: 'c-arch' });
  assert.equal(selRes.ok, true);
  assert.equal(selRes.activeChatId, 'c-live');

  // Even if chat-selection.json was manually forced to c-arch, resolveStartupSelection rejects it
  h.selectionStore.save({ activeChatId: 'c-arch', revision: 99, cleared: false });
  const forcedCheck = await h.handlers.get('organization:selection')({}, { action: 'get' });
  assert.equal(forcedCheck.activeChatId, 'c-live');
  assert.equal(forcedCheck.reason, 'archived');

  // Phone routing must never write into an archived chat
  h.bridge.activeDesktopChatId = 'c-arch';
  const targetIdx = h.bridge._resolveSyncTargetIndex(await h.store.load());
  assert.notEqual(targetIdx, 0);

  // Sidebar Ctrl+K search surfaces archived match with Archived badge + viewing archived chat shows Restore button
  const view = createSidebarHarness();
  view.state[2] = h.org.state();
  view.state[7] = 'needle';
  const count = view.render({
    active: 'c-arch',
    chats: await h.store.load(),
  });
  assert.equal(count, 1);
  assert.deepEqual(view.badges, ['Archived']);
  assert.equal(view.restoreBtns.length, 1);
});

test('T10: organization schemaVersion 1 and project instructions remain intact alongside chat-selection.json', async (t) => {
  const h = createHarness(t, [
    { id: 'c1', title: 'Project Chat', timestamp: 5000, messages: [{ id: 'm1', role: 'user', content: 'hi', timestamp: 5000 }] },
  ]);
  const created = h.org.mutate({
    expectedRevision: h.org.state().revision,
    action: 'create',
    payload: { name: 'Alpha', color: 'cyan', instructions: 'Always answer concisely.' },
  });
  const projId = created.projects[0].id;
  h.org.mutate({
    expectedRevision: created.revision,
    action: 'move',
    payload: { chatId: 'c1', projectId: projId },
  });

  assert.equal(await h.handlers.get('organization:active')({}, 'c1'), true);
  const rawOrg = JSON.parse(fs.readFileSync(path.join(h.dir, 'chat-organization.json'), 'utf8'));
  assert.equal(rawOrg.schemaVersion, 1);
  assert.equal(h.org.getProjectForChat('c1').instructions, 'Always answer concisely.');
});

test('T11: large history performance (10,000 messages merge + 5,000 chats sidebar virtualization)', () => {
  const prevMsgs = Array.from({ length: 10000 }, (_, idx) => ({
    id: `m-${idx}`,
    role: idx % 2 === 0 ? 'user' : 'assistant',
    content: `message body ${idx}`,
    timestamp: 1700000000000 + idx * 1000,
  }));
  const staleInc = prevMsgs.slice(0, 9995); // stale autosave missing last 5 messages

  const t0 = Date.now();
  const merged = mergeChatMessages(prevMsgs, staleInc);
  const mergeMs = Date.now() - t0;

  assert.equal(merged.length, 10000);
  assert.equal(merged[0].id, 'm-0');
  assert.equal(merged[9999].id, 'm-9999');
  assert.ok(mergeMs < 500, `10k message merge took ${mergeMs}ms (expected < 500ms)`);

  const chats5k = Array.from({ length: 5000 }, (_, idx) => ({
    id: `c-${idx}`,
    title: `Chat ${idx}`,
    timestamp: 1700000000000 - idx * 1000,
    messages: [{ id: `cm-${idx}`, role: 'user', text: `Preview ${idx}`, timestamp: 1700000000000 - idx * 1000 }],
  }));
  const view = createSidebarHarness();
  const s0 = Date.now();
  const visible = view.render({ active: 'c-0', chats: chats5k });
  const renderMs = Date.now() - s0;
  assert.equal(visible, 40);
  assert.ok(renderMs < 500, `5k sidebar render took ${renderMs}ms (expected < 500ms)`);
});

test('T12: FaceLock hides organization:selection and preload allowlist includes it safely', async (t) => {
  const preload = fs.readFileSync(path.join(__dirname, '../source/electron/preload.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(__dirname, '../source/electron/main.js'), 'utf8');
  assert.match(preload, /'organization:selection'/);
  const lockBlock = mainJs.slice(mainJs.indexOf('const ALLOWED_WHILE_LOCKED'), mainJs.indexOf('const origIpcHandle'));
  assert.doesNotMatch(lockBlock, /organization:selection/);

  const h = createHarness(t, [{ id: 'c1', title: 'Private', timestamp: 1000, messages: [] }], { locked: true });
  assert.throws(() => h.handlers.get('organization:selection')({}, { action: 'get' }), /Unavailable/);
});

test('T13: backward compatibility — deleting chat-selection.json still opens legacy chats.json cleanly', async (t) => {
  const h = createHarness(t, [
    { id: 'legacy-1', title: 'Oldest', timestamp: 1000, messages: [] },
    { id: 'legacy-2', title: 'Latest ISO', timestamp: '2026-12-17T08:00:00.000Z', messages: [] },
  ]);
  assert.equal(await h.handlers.get('organization:active')({}, 'legacy-1'), true);
  fs.unlinkSync(h.selectionStore.filePath);

  const selRes = await h.handlers.get('organization:selection')({}, { action: 'get' });
  assert.equal(selRes.ok, true);
  assert.equal(selRes.activeChatId, 'legacy-2');
  assert.equal(selRes.source, 'fallback');
});

test('T14: external chats.json merge on disk is NOT overwritten by stale RAM saveDesktopChats on exit/restart', async (t) => {
  const oldChats = Array.from({ length: 5 }, (_, idx) => ({
    id: `old-${idx + 1}`,
    title: `Old Thread ${idx + 1}`,
    timestamp: 1700000000000 + idx * 1000,
    updatedAt: 1700000000000 + idx * 1000,
    messages: [{ id: `om-${idx + 1}`, role: 'user', content: `old text ${idx + 1}`, timestamp: 1700000000000 + idx * 1000 }],
  }));
  const h = createHarness(t, oldChats);

  // Startup loads old chats via organization-wrapped store.load() and activates old-2
  const loaded = await h.store.load();
  assert.equal(loaded.length, 5);
  assert.equal(await h.handlers.get('organization:active')({}, 'old-2'), true);

  // External tool merges all 5 chats into 1 single chat directly on disk while app is open
  const mergedOnDisk = [
    {
      id: 'merged-main',
      title: 'Merged Main Chat',
      timestamp: 1700099999000,
      updatedAt: 1700099999000,
      messages: oldChats.flatMap((c) => c.messages),
    },
  ];
  const extTmp = `${h.chatsPath}.ext.tmp`;
  fs.writeFileSync(extTmp, JSON.stringify(mergedOnDisk), 'utf8');
  fs.renameSync(extTmp, h.chatsPath);

  // Stale renderer RAM attempts to save oldChats on blur/pagehide/exit
  const saveRes = await h.bridge.saveDesktopChats(oldChats);
  assert.equal(saveRes?.externalSync, true);
  assert.equal(saveRes.chats.length, 1);
  assert.equal(saveRes.chats[0].id, 'merged-main');

  // Disk MUST still contain ONLY merged-main (zero resurrected old chats!)
  const diskAfterExit = JSON.parse(fs.readFileSync(h.chatsPath, 'utf8'));
  assert.deepEqual(diskAfterExit.map((c) => c.id), ['merged-main']);

  // Main syncs selection & org cleanly -> simulated restart opens merged-main directly (no stray New Chat)
  h.org.reconcileExternal(saveRes.chats);
  const synced = await h.flowHandle.onExternalChatsUpdated(saveRes.chats);
  assert.equal(synced.activeChatId, 'merged-main');
  assert.equal(h.bridge.activeDesktopChatId, 'merged-main');
  assert.equal(h.selectionStore.load().activeChatId, 'merged-main');

  const restartSel = await h.handlers.get('organization:selection')({}, { action: 'get' });
  assert.equal(restartSel.activeChatId, 'merged-main');
  assert.equal(restartSel.draft, false);
});

test('T15: before-quit flushSync refuses to overwrite externally updated chats.json', async (t) => {
  const dir = makeTempDir(t);
  const chatsPath = path.join(dir, 'chats.json');
  const initial = [{ id: 'old-1', title: 'Old 1', timestamp: 1000, messages: [{ id: 'm1', role: 'user', content: 'hi', timestamp: 1000 }] }];
  fs.writeFileSync(chatsPath, JSON.stringify(initial), 'utf8');

  const store = createChatStore({ getFilePath: () => chatsPath, logger: { warn() {}, log() {} } });
  await store.load();

  // Queue a stale write (start async save) AND immediately overwrite chats.json externally
  const merged = [{ id: 'merged-1', title: 'Merged Only', timestamp: 9000, messages: [{ id: 'm1', role: 'user', content: 'hi', timestamp: 1000 }] }];
  const savePromise = store.save(initial);
  await savePromise;
  // Now simulate external merge on disk right before quit, then verify hasExternalDiskChangeSync + flushSync guard
  fs.writeFileSync(chatsPath, JSON.stringify(merged), 'utf8');
  assert.equal(store.hasExternalDiskChangeSync(), true);
  // Queue a stale RAM snapshot without awaiting drain, then call flushSync immediately (before-quit race)
  void store.save(initial);
  const flushed = store.flushSync();
  await store.idle();
  assert.equal(flushed, false);
  // syncFromDiskIfChanged adopts merged cleanly
  const ext = await store.syncFromDiskIfChanged();
  assert.equal(ext.changed, true);
  assert.deepEqual(ext.chats.map((c) => c.id), ['merged-1']);
});

test('T16: watchExternalChanges detects external atomic merge live, ignores self-writes, and renderer handles chats:external-updated', async (t) => {
  const dir = makeTempDir(t);
  const chatsPath = path.join(dir, 'chats.json');
  const initial = [{ id: 'a1', title: 'A1', timestamp: 1000, messages: [] }];
  fs.writeFileSync(chatsPath, JSON.stringify(initial), 'utf8');

  const store = createChatStore({ getFilePath: () => chatsPath, logger: { warn() {}, log() {} } });
  await store.load();

  const events = [];
  const stop = store.watchExternalChanges((ev) => { events.push(ev); }, { debounceMs: 40 });
  t.after(() => stop());

  // Self-write via store.save must NOT trigger external-change callback
  await store.save([{ id: 'a1', title: 'A1 Updated', timestamp: 2000, messages: [] }]);
  await new Promise((r) => setTimeout(r, 140));
  assert.equal(events.length, 0);

  // External atomic write MUST trigger external-change callback
  const extPayload = [{ id: 'merged-live', title: 'Merged Live', timestamp: 5000, messages: [] }];
  const tmp = `${chatsPath}.ext.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(extPayload), 'utf8');
  fs.renameSync(tmp, chatsPath);

  const deadline = Date.now() + 2000;
  while (events.length === 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 40));
  }
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].chats.map((c) => c.id), ['merged-live']);

  // Renderer bundle registers chats:external-updated and clears Qm.current
  const bundle = fs.readFileSync(path.join(__dirname, '../source/dist/assets/index-DvzbtQSu.js'), 'utf8');
  assert.match(bundle, /\$s\.on\("chats:external-updated"/);
});

test('T17: explicit organization:select switch refuses to overwrite externally merged chats.json and returns retry', async (t) => {
  const oldChats = [
    { id: 'c1', title: 'Old 1', timestamp: 1000, messages: [{ id: 'm1', role: 'user', content: 'one', timestamp: 1000 }] },
    { id: 'c2', title: 'Old 2', timestamp: 2000, messages: [{ id: 'm2', role: 'user', content: 'two', timestamp: 2000 }] },
  ];
  const h = createHarness(t, oldChats);
  await h.store.load();
  assert.equal(await h.handlers.get('organization:active')({}, 'c1'), true);
  assert.equal(await h.handlers.get('organization:hold')({}), true);

  // External merge overwrites disk before watcher fires
  const mergedOnDisk = [
    { id: 'merged-1', title: 'Merged Only', timestamp: 9000, messages: [{ id: 'm1', role: 'user', content: 'one', timestamp: 1000 }] },
  ];
  fs.writeFileSync(h.chatsPath, JSON.stringify(mergedOnDisk), 'utf8');

  // Renderer tries to switch c1 -> c2 with stale RAM rows
  const res = await h.handlers.get('organization:select')({}, { from: 'c1', id: 'c2', rows: oldChats });
  assert.equal(res.retry, true);
  assert.equal(res.externalSync, true);
  await h.handlers.get('organization:release')({});

  // Disk stays merged-1, selection updated to merged-1
  const disk = JSON.parse(fs.readFileSync(h.chatsPath, 'utf8'));
  assert.deepEqual(disk.map((c) => c.id), ['merged-1']);
  assert.equal(h.selectionStore.load().activeChatId, 'merged-1');
});

test('T18: built-in organization:merge-chats atomically merges chats chronologically, deduplicates IDs, skips archived/bridge, and blocks FaceLock', async (t) => {
  const initial = [
    { id: 'jasmine-mobile-bridge', title: 'Mobile Bridge', timestamp: 500, messages: [{ id: 'mb-1', role: 'user', content: 'mobile', timestamp: 500 }] },
    { id: 'main', title: 'Main Chat', timestamp: 2000, updatedAt: 2000, messages: [{ id: 'm2', role: 'user', content: 'second', timestamp: 2000 }, { id: 'dup', role: 'assistant', content: 'same', timestamp: 2500 }] },
    { id: 'old-a', title: 'Old A', timestamp: 1000, updatedAt: 1000, messages: [{ id: 'm1', role: 'user', content: 'first', timestamp: 1000 }, { id: 'dup', role: 'assistant', content: 'same', timestamp: 2500 }] },
    { id: 'old-b', title: 'Old B', timestamp: 3000, updatedAt: 3000, messages: [{ id: 'm3', role: 'user', content: 'third', timestamp: 3000 }] },
    { id: 'arch-1', title: 'Archived Keep', timestamp: 4000, updatedAt: 4000, messages: [{ id: 'ma', role: 'user', content: 'archived', timestamp: 4000 }] },
  ];
  const h = createHarness(t, initial);
  await h.store.load();

  // Archive arch-1 so 'all' merge leaves archived chat safe
  h.org.mutate({ expectedRevision: h.org.state().revision, action: 'archive', payload: { chatId: 'arch-1' } });

  // Merge ALL active chats into 'main'
  const res = await h.handlers.get('organization:merge-chats')({}, { targetId: 'main', sourceIds: 'all' });
  assert.equal(res.ok, true);
  assert.equal(res.targetId, 'main');
  assert.equal(res.mergedCount, 2);
  assert.deepEqual(res.removedIds.sort(), ['old-a', 'old-b']);
  assert.equal(res.totalMessages, 4);

  const disk = await h.store.load();
  assert.deepEqual(disk.map((c) => c.id).sort(), ['arch-1', 'jasmine-mobile-bridge', 'main']);
  const mainRow = disk.find((c) => c.id === 'main');
  assert.deepEqual(mainRow.messages.map((m) => m.id), ['m1', 'm2', 'dup', 'm3']);
  assert.equal(h.selectionStore.load().activeChatId, 'main');
  assert.equal(h.bridge.activeDesktopChatId, 'main');

  // Stale autosave with old-a/old-b cannot resurrect merged chats
  await h.bridge.saveDesktopChats(initial);
  const diskAfterStale = await h.store.load();
  assert.deepEqual(diskAfterStale.map((c) => c.id).sort(), ['arch-1', 'jasmine-mobile-bridge', 'main']);

  // Preload allowlists organization:merge-chats and FaceLock blocks it
  const preload = fs.readFileSync(path.join(__dirname, '../source/electron/preload.js'), 'utf8');
  assert.match(preload, /'organization:merge-chats'/);
  h.setLocked(true);
  assert.throws(() => h.handlers.get('organization:merge-chats')({}, { targetId: 'main', sourceIds: 'all' }), /Unavailable/);
});

test('T19: UTF-8 BOM + PowerShell single-object chats.json is safely normalized while arbitrary invalid objects stay rejected', async (t) => {
  const { parseChatsText } = require('../source/electron/services/chat-store');
  const singleChat = { id: 'solo-merged', title: 'Merged Solo', timestamp: 1700000000000, messages: [{ id: 'm1', role: 'user', content: 'hello', timestamp: 1700000000000 }] };
  const bomSingle = `\uFEFF${JSON.stringify(singleChat)}`;

  const parsed = parseChatsText(bomSingle);
  assert.ok(Array.isArray(parsed));
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, 'solo-merged');

  // Arbitrary invalid JSON objects must STILL be rejected!
  assert.equal(parseChatsText('{}'), null);
  assert.equal(parseChatsText('{"foo":"bar"}'), null);
  assert.equal(parseChatsText('{"id":"x"}'), null);

  // Full organization + chatStore load with BOM + single-object chats.json succeeds without HISTORY error
  const dir = makeTempDir(t);
  const chatsPath = path.join(dir, 'chats.json');
  fs.writeFileSync(chatsPath, bomSingle, 'utf8');
  const store = createChatStore({ getFilePath: () => chatsPath, logger: { warn() {}, log() {} } });
  const fakeSafe = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(String(s), 'utf8'),
    decryptString: (b) => Buffer.from(b).toString('utf8'),
  };
  const org = createOrganization(dir, store, fakeSafe);
  assert.equal(org.state().error, undefined);
  const loaded = await store.load();
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].id, 'solo-merged');
});
