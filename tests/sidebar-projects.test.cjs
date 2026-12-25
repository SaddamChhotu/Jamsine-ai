'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const Module = require('node:module');

const { create, validate, restore } = require('../source/electron/services/organization');
const flowMain = require('../source/electron/services/flow-main');

function mkTemp(t, prefix = 'jasmine-sidebar-proj-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const fakeSafe = {
  isEncryptionAvailable: () => true,
  encryptString: (t) => Buffer.from(String(t), 'utf8'),
  decryptString: (b) => Buffer.from(b).toString('utf8'),
};

function makeStore(dir, initial = []) {
  const file = path.join(dir, 'chats.json');
  fs.writeFileSync(file, JSON.stringify(initial));
  return {
    async load() { return JSON.parse(fs.readFileSync(file, 'utf8')); },
    async save(rows) { fs.writeFileSync(file, JSON.stringify(rows)); return true; },
  };
}

test('organization preserves schemaVersion 1 with project instructions, color, files, excerpts, and cleanup', async (t) => {
  const dir = mkTemp(t);
  const store = makeStore(dir, [{ id: 'chat-1', title: 'Sarkari Form', timestamp: Date.now(), messages: [] }]);
  const org = create(dir, store, fakeSafe);

  const s1 = org.mutate({
    expectedRevision: org.state().revision,
    action: 'create',
    payload: {
      name: 'UP Forms',
      color: 'violet',
      description: 'Portal deadlines & documents',
      instructions: 'Always reply in concise Hinglish bullet points.',
    },
  });
  assert.equal(s1.schemaVersion, 1);
  assert.equal(s1.projects.length, 1);
  const proj = s1.projects[0];
  assert.equal(proj.color, 'violet');
  assert.equal(proj.description, 'Portal deadlines & documents');
  assert.equal(proj.instructions, 'Always reply in concise Hinglish bullet points.');

  // Attach a text reference file
  const srcNote = path.join(dir, 'checklist.md');
  fs.writeFileSync(srcNote, '# Checklist\n- Aadhaar\n- Domicile\n');
  const s2 = await org.attachFiles(proj.id, s1.revision, [srcNote]);
  assert.equal(s2.projects[0].files.length, 1);
  const fileMeta = s2.projects[0].files[0];
  const storedPath = org.resolveFilePath(proj.id, fileMeta.id);
  assert.ok(storedPath && fs.existsSync(storedPath));

  // Move chat into project and verify context extraction
  const s3 = org.mutate({ expectedRevision: s2.revision, action: 'move', payload: { chatId: 'chat-1', projectId: proj.id } });
  const ctx = org.getProjectForChat('chat-1');
  assert.equal(ctx.name, 'UP Forms');
  assert.match(ctx.instructions, /concise Hinglish/);
  assert.equal(ctx.files.length, 1);
  assert.match(ctx.files[0].excerpt, /Aadhaar/);

  // Update project details & verify backup/restore round-trip
  const s4 = org.mutate({
    expectedRevision: s3.revision,
    action: 'update',
    payload: { projectId: proj.id, color: 'amber', instructions: 'Updated rule' },
  });
  assert.equal(s4.projects[0].color, 'amber');
  assert.equal(s4.projects[0].instructions, 'Updated rule');
  const snap = org.backup({ tab: 'Projects' });
  const restoredDir = path.join(mkTemp(t, 'jasmine-restore-'), 'profile');
  const prefs = restore(snap, fakeSafe, restoredDir);
  assert.deepEqual(prefs, { tab: 'Projects' });
  const restoredOrg = JSON.parse(fs.readFileSync(path.join(restoredDir, 'chat-organization.json'), 'utf8'));
  assert.equal(validate(restoredOrg).schemaVersion, 1);
  assert.equal(restoredOrg.projects[0].instructions, 'Updated rule');
  assert.deepEqual(fs.readFileSync(path.join(restoredDir,'project-files',proj.id,fileMeta.storedName)),fs.readFileSync(srcNote));
  assert.equal(org.fileStatus(proj.id)[0].status,'Full text');
  fs.writeFileSync(path.join(snap+'.parts','0.enc'),Buffer.from('corrupt'));
  assert.throws(()=>restore(snap,fakeSafe,restoredDir+'-bad'));
  assert.equal(fs.existsSync(restoredDir+'-bad'),false);

  // Remove file -> deleted from disk
  const s5 = org.mutate({ expectedRevision: s4.revision, action: 'removeFile', payload: { projectId: proj.id, fileId: fileMeta.id } });
  assert.equal(s5.projects[0].files, undefined);
  assert.equal(fs.existsSync(storedPath), false);

  // Re-attach then delete whole project -> project-files dir cleaned
  const s6 = await org.attachFiles(proj.id, s5.revision, [srcNote]);
  const stored2 = org.resolveFilePath(proj.id, s6.projects[0].files[0].id);
  assert.ok(fs.existsSync(stored2));
  const s7 = org.mutate({ expectedRevision: s6.revision, action: 'delete', payload: { projectId: proj.id } });
  assert.equal(s7.projects.length, 0);
  assert.equal(fs.existsSync(stored2), false);
});

test('organization rejects path traversal, invalid colors, and oversized instructions', () => {
  const base = {
    schemaVersion: 1,
    revision: 1,
    projects: [{ id: 'p1', name: 'Demo', createdAt: 1, updatedAt: 1, position: 0, color: 'cyan' }],
    links: [],
  };
  assert.ok(validate(base));
  assert.throws(() => validate({ ...base, projects: [{ ...base.projects[0], color: 'pink' }] }));
  assert.throws(() => validate({ ...base, projects: [{ ...base.projects[0], instructions: 'a'.repeat(12001) }] }));
  assert.throws(() => validate({
    ...base,
    projects: [{
      ...base.projects[0],
      files: [{ id: 'f1', name: 'bad.txt', mimeType: 'text/plain', size: 10, storedName: '../evil.txt', addedAt: 1 }],
    }],
  }));
});

test('flow-main rename-chat atomically renames chat and rejects invalid titles', async (t) => {
  const dir = mkTemp(t);
  const store = makeStore(dir, [
    { id: 'c1', title: 'Old title', timestamp: 1000, messages: [] },
    { id: 'jasmine-mobile-bridge', title: 'Mobile', timestamp: 2000, messages: [] },
  ]);
  const handlers = new Map();
  let changedCount = 0;
  const handle = flowMain.register({
    ipcMain: { handle: (ch, fn) => handlers.set(ch, fn) },
    authorize: (_e, fn) => fn(),
    bridge: () => null,
    store,
    idle: () => true,
    changed: () => { changedCount++; },
  });

  await handlers.get('organization:active')({}, 'c1');
  assert.equal(handle.getActiveChatId(), 'c1');

  const res = await handlers.get('organization:rename-chat')({}, { id: 'c1', title: '  My Renamed Chat  ' });
  assert.equal(res.ok, true);
  assert.equal(res.title, 'My Renamed Chat');
  assert.equal(changedCount, 1);
  const disk = await store.load();
  assert.equal(disk.find((c) => c.id === 'c1').title, 'My Renamed Chat');

  await assert.rejects(() => handlers.get('organization:rename-chat')({}, { id: 'c1', title: '   ' }));
  await assert.rejects(() => handlers.get('organization:rename-chat')({}, { id: 'jasmine-mobile-bridge', title: 'Hack' }));
});

test('voice-beta-manager injects active project instructions and files into agent payload', async (t) => {
  const dir = mkTemp(t);
  const store = makeStore(dir, [{ id: 'chat-p', title: 'Project Chat', timestamp: Date.now(), messages: [] }]);
  const org = create(dir, store, fakeSafe);
  const s1 = org.mutate({
    expectedRevision: org.state().revision,
    action: 'create',
    payload: { name: 'Coding Lab', instructions: 'Use strict TypeScript.', color: 'cyan' },
  });
  const noteFile = path.join(dir, 'spec.txt');
  fs.writeFileSync(noteFile, 'API Base: localhost:4000');
  const s2 = await org.attachFiles(s1.projects[0].id, s1.revision, [noteFile]);
  org.mutate({ expectedRevision: s2.revision, action: 'move', payload: { chatId: 'chat-p', projectId: s1.projects[0].id } });

  const origLoad = Module._load;
  let VoiceBetaManager;
  try {
    Module._load = (id, ...args) => (id === 'electron' ? {} : origLoad.call(Module, id, ...args));
    ({ VoiceBetaManager } = require('../source/electron/services/voice-beta-manager'));
  } finally {
    Module._load = origLoad;
  }

  const mgr = new VoiceBetaManager({
    userDataDir: dir,
    getOrganization: () => org,
    getActiveChatId: () => 'chat-p',
  });
  const payload = mgr._agentPayload({ tools: [], memory: '', user_name: 'Saad' });
  assert.ok(payload.project);
  assert.match(payload.project, /Active Project: Coding Lab/);
  assert.match(payload.project, /Use strict TypeScript\./);
  assert.match(payload.project, /spec\.txt/);
  assert.match(payload.project, /API Base: localhost:4000/);
});

test('sidebar formats relative dates, handles ISO sorting, searches messages, and deduplicates empty New Chat', () => {
  const win = {};
  const state = [];
  const refs = [];
  const rendered = { heads: [], rows: [], smalls: [], snippets: [], newBtn: null };
  let i = 0, j = 0;

  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../source/dist/sidebar.js'), 'utf8'), {
    window: win,
    innerWidth: 1440,
    Intl,
    document: {},
    requestAnimationFrame: () => {},
  });

  const panel = win.jasminePanel({
    Fragment: Symbol('Fragment'),
    useState(x) {
      const k = i++;
      if (!(k in state)) state[k] = typeof x === 'function' ? x() : x;
      return [state[k], (v) => { state[k] = typeof v === 'function' ? v(state[k]) : v; }];
    },
    useRef(x) { return (refs[j++] ??= { current: x }); },
    useEffect() {},
    useMemo: (f) => f(),
    useLayoutEffect() {},
    createElement(fn, props, ...children) {
      if (typeof fn === 'function') return fn({ ...props, children });
      if (props?.className === 'jhead') rendered.heads.push(children);
      if (props?.className === 'jtitle') rendered.rows.push(props.title);
      if (fn === 'small' && props?.title) rendered.smalls.push(children.join(''));
      if (props?.className === 'jmatch-snippet') rendered.snippets.push(children.join(''));
      if (props?.className === 'jnew') rendered.newBtn = props;
      return { fn, props, children };
    },
  });

  const now = Date.now();
  // Previous local calendar date, including the first two hours after midnight.
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  yesterday.setHours(12, 0, 0, 0);
  const yesterdayIso = yesterday.toISOString();
  const oldIso = new Date(now - 15 * 86400 * 1000).toISOString();
  const chats = [
    { id: 'c-old', title: 'Old ISO Chat', timestamp: oldIso, messages: [{ role: 'user', text: 'Need help with solar panel subsidy' }] },
    { id: 'c-yest', title: 'Yesterday ISO', timestamp: yesterdayIso, messages: [{ role: 'user', text: 'hello' }] },
    { id: 'c-empty', title: 'New Chat', timestamp: now, messages: [] },
  ];

  let newCalled = 0;
  let revealed = 0;
  const runRender = (extra = {}) => {
    i = 0; j = 0;
    rendered.heads.length = 0; rendered.rows.length = 0; rendered.smalls.length = 0; rendered.snippets.length = 0;
    panel({
      managed: true,
      active: 'c-empty',
      width: 340,
      chats,
      onNew: () => { newCalled++; },
      onSwitch: () => {},
      reveal: () => { revealed++; },
      ...extra,
    });
  };

  state[2] = { schemaVersion: 1, revision: 1, projects: [], links: [] };
  runRender();
  // Sorted newest -> yesterday -> old (ISO strings sorted properly!)
  assert.deepEqual(rendered.rows, ['New Chat', 'Yesterday ISO', 'Old ISO Chat']);
  // Yesterday shows 'Yesterday' (not raw HH:MM!) and 15-day old shows date (not raw HH:MM!)
  assert.ok(rendered.smalls.includes('Yesterday'), 'Expected Yesterday label, got: ' + JSON.stringify(rendered.smalls));
  assert.ok(!rendered.smalls[2].includes(':'), 'Older chat should display date, not HH:MM: ' + rendered.smalls[2]);

  // Clicking + New Chat when active chat is already an empty "New Chat" should NOT spawn a duplicate
  rendered.newBtn.onClick();
  assert.equal(newCalled, 0);
  assert.equal(revealed, 1);

  // Full-text search matches inside message body even though title doesn't contain "subsidy"
  state[7] = 'subsidy';
  runRender();
  assert.deepEqual(rendered.rows, ['Old ISO Chat']);
  assert.equal(rendered.snippets.length, 1);
  assert.match(rendered.snippets[0], /subsidy/i);
});
