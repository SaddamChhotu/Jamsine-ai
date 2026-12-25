'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const {
  getVisibleMessages,
  buildWhereWeLeftOff,
  buildPreSendContext,
  jumpToMessage,
  formatChatDateDivider,
  saveDraft,
  loadDraft,
  clearDraft,
} = require('../source/dist/chat-context-helpers');

test('Where We Left Off extracts only verified messages, skips hidden/system/streaming, drops deleted refs, and hides on FaceLock', () => {
  const chat = {
    id: 'chat-math',
    title: 'SuperTET Maths',
    messages: [
      { id: 'sys-1', role: 'user', text: '[SYSTEM_INIT_FETCH] headlines', timestamp: 1000 },
      { id: 'u1', role: 'user', text: 'Interest ke teen sawal samjhao', timestamp: 2000 },
      { id: 'a1', role: 'assistant', text: 'Pehle do sawal solve ho gaye. Final solution: SI = PRT/100. Next step: teesre sawal ka shortcut dekhna hai.', timestamp: 3000 },
      { id: 'h1', role: 'assistant', text: 'Hidden internal note', isHidden: true, timestamp: 4000 },
      { id: 's1', role: 'assistant', text: 'Partial stream...', isStreaming: true, timestamp: 5000 },
    ],
  };

  assert.equal(getVisibleMessages(chat).length, 2);

  const card = buildWhereWeLeftOff(chat, { locked: false });
  assert.ok(card);
  assert.equal(card.chatId, 'chat-math');
  assert.equal(card.messageCount, 2);
  assert.equal(card.items[0].messageId, 'u1');
  assert.equal(card.items[1].messageId, 'a1');
  assert.equal(card.items[1].kind, 'decision');
  assert.ok(card.items.some((i) => i.kind === 'next_step' && i.messageId === 'a1'));

  // FaceLock hides completely
  assert.equal(buildWhereWeLeftOff(chat, { locked: true }), null);

  // Deleting message a1 immediately removes its reference
  const afterDelete = { ...chat, messages: chat.messages.filter((m) => m.id !== 'a1') };
  const cardAfter = buildWhereWeLeftOff(afterDelete, { locked: false });
  assert.equal(cardAfter.items.length, 1);
  assert.equal(cardAfter.items[0].kind, 'open_question');
  assert.equal(cardAfter.items[0].messageId, 'u1');
  assert.ok(!cardAfter.items.some((i) => i.messageId === 'a1'));

  // Does not fabricate next_step when none exists in conversation
  const plainChat = {
    id: 'plain',
    title: 'Plain',
    messages: [
      { id: 'p1', role: 'user', text: 'Hello there', timestamp: 1000 },
      { id: 'p2', role: 'assistant', text: 'Hi! How can I help?', timestamp: 2000 },
    ],
  };
  const plainCard = buildWhereWeLeftOff(plainChat);
  assert.ok(!plainCard.items.some((i) => i.kind === 'next_step'));
});

test('Pre-Send Context truthfully separates UTF-8 excerpts from PDF/binary name-only files and hides on FaceLock', () => {
  const chat = {
    id: 'c1',
    title: 'Exam Prep',
    messages: [{ id: 'm1', role: 'user', text: 'Check syllabus', timestamp: 1000 }],
  };
  const project = {
    id: 'p1',
    name: 'UP Exam',
    color: 'amber',
    instructions: 'Answer in concise Hindi bullet points.',
    files: [
      { id: 'f1', name: 'notes.txt', size: 1200 },
      { id: 'f2', name: 'syllabus.pdf', size: 500000 },
      { id: 'f3', name: 'missing.md', size: 400 },
    ],
  };
  const fileStatus = [
    { id: 'f1', status: 'UTF-8 text excerpt ready' },
    { id: 'f2', status: 'Binary / name only' },
    { id: 'f3', status: 'File missing' },
  ];

  const ctx = buildPreSendContext({ chat, project, fileStatus, locked: false });
  assert.ok(ctx);
  assert.equal(ctx.projectName, 'UP Exam');
  assert.equal(ctx.hasInstructions, true);
  assert.equal(ctx.textReadyCount, 1);
  assert.equal(ctx.nameOnlyCount, 1);
  assert.equal(ctx.missingCount, 1);
  assert.match(ctx.summary, /Project: UP Exam/);
  assert.match(ctx.summary, /Instructions ✓/);
  assert.match(ctx.summary, /1 text excerpt/);
  assert.match(ctx.summary, /1 name-only/);
  assert.equal(ctx.details.find((d) => d.id === 'f2').mode, 'name-only');

  // FaceLock hides completely
  assert.equal(buildPreSendContext({ chat, project, fileStatus, locked: true }), null);
});

test('jumpToMessage finds exact data-jasmine-msg-id node and scrolls/highlights safely', () => {
  let scrolled = false;
  const added = new Set();
  const fakeNode = {
    getAttribute: (attr) => (attr === 'data-jasmine-msg-id' ? 'msg:special[1]' : null),
    scrollIntoView: () => { scrolled = true; },
    offsetWidth: 100,
    classList: {
      add: (c) => added.add(c),
      remove: (c) => added.delete(c),
    },
  };
  const fakeDoc = { querySelectorAll: () => [fakeNode] };
  assert.equal(jumpToMessage('msg:special[1]', fakeDoc), true);
  assert.equal(scrolled, true);
  assert.ok(added.has('jmsg-jump-highlight'));
  assert.equal(jumpToMessage('non-existent', fakeDoc), false);
});

test('sidebar integrates context pill and resume button safely and hides both when FaceLock is locked', () => {
  const windowObj = {};
  const state = [];
  const refs = [];
  const classes = [];
  let i = 0;
  let j = 0;

  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../source/dist/chat-context-helpers.js'), 'utf8'),
    { window: windowObj, globalThis: windowObj }
  );
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../source/dist/sidebar.js'), 'utf8'),
    {
      window: windowObj,
      innerWidth: 1440,
      Intl,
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
    useEffect() {},
    useMemo: (f) => f(),
    useLayoutEffect() {},
    Fragment: Symbol('Fragment'),
    createElement(fn, p, ...children) {
      if (typeof fn === 'function') return fn({ ...p, children });
      if (p?.className) classes.push(p.className);
      return { fn, p, children };
    },
  });

  const chats = [
    {
      id: 'c1',
      title: 'Study',
      timestamp: Date.now(),
      messages: [
        { id: 'u1', role: 'user', text: 'Question 1', timestamp: 1000 },
        { id: 'a1', role: 'assistant', text: 'Answer 1', timestamp: 2000 },
      ],
    },
  ];

  // Unlocked renders both context pill & resume button
  i = j = 0;
  classes.length = 0;
  panel({ managed: true, active: 'c1', width: 340, locked: false, chats });
  assert.ok(classes.some((c) => c.includes('jctx-pill')));
  assert.ok(classes.some((c) => c.includes('jresume-btn')));

  // Locked hides BOTH completely
  i = j = 0;
  classes.length = 0;
  panel({ managed: true, active: 'c1', width: 340, locked: true, chats });
  assert.ok(!classes.some((c) => c.includes('jctx-pill')));
  assert.ok(!classes.some((c) => c.includes('jresume-btn')));

  // Verify bundle renders data-jasmine-msg-id, date dividers, FaceLock unlock reload & draft hooks
  const bundle = fs.readFileSync(path.join(__dirname, '../source/dist/assets/index-DvzbtQSu.js'), 'utf8');
  assert.match(bundle, /"data-jasmine-msg-id":x\.id\|\|void 0/);
  assert.match(bundle, /className:"jdate-divider"/);
  assert.match(bundle, /prevFlowLockedRef=f\.useRef\(flowLocked\)/);
  assert.match(bundle, /window\.JasmineChatContext\?\.saveDraft\?/);
});

test('formatChatDateDivider formats Today, Yesterday, ISO, and older dates safely without mutating messages', () => {
  const now = new Date(2026, 11, 17, 15, 30, 0).getTime(); // Dec 17, 2026 local
  const today = formatChatDateDivider(new Date(2026, 11, 17, 9, 0, 0).getTime(), now);
  assert.equal(today.label, 'Today');
  assert.equal(today.dayKey, '2026-12-17');

  const yesterday = formatChatDateDivider(new Date(2026, 11, 16, 22, 0, 0).getTime(), now);
  assert.equal(yesterday.label, 'Yesterday');
  assert.equal(yesterday.dayKey, '2026-12-16');

  const earlier = formatChatDateDivider(new Date(2026, 11, 10, 12, 0, 0).getTime(), now);
  assert.equal(earlier.dayKey, '2026-12-10');
  assert.ok(earlier.label && earlier.label !== 'Today' && earlier.label !== 'Yesterday');

  const iso = formatChatDateDivider('2025-05-04T10:00:00.000Z', now);
  assert.ok(iso && iso.dayKey.startsWith('2025-05-'));
  assert.equal(formatChatDateDivider('invalid-date', now), null);
  assert.equal(formatChatDateDivider(0, now), null);
});

test('local composer draft recovery persists per chat, clears on empty/delete, prunes expired, and hides on FaceLock', () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); },
  };
  const t0 = 1797500000000;

  assert.equal(saveDraft('chat-1', 'Half typed question', { locked: false, storage, nowMs: t0 }), true);
  assert.equal(loadDraft('chat-1', { locked: false, storage, nowMs: t0 + 1000 }), 'Half typed question');

  // FaceLock hides & blocks saving
  assert.equal(loadDraft('chat-1', { locked: true, storage, nowMs: t0 + 1000 }), '');
  assert.equal(saveDraft('chat-2', 'Secret while locked', { locked: true, storage, nowMs: t0 + 1000 }), false);
  assert.equal(loadDraft('chat-2', { locked: false, storage, nowMs: t0 + 1000 }), '');

  // Expired (> 7 days) drafts are pruned automatically
  assert.equal(loadDraft('chat-1', { locked: false, storage, nowMs: t0 + 8 * 86400 * 1000 }), '');

  // Clear draft on delete or empty text
  saveDraft('chat-1', 'Unsent text', { locked: false, storage, nowMs: t0 });
  clearDraft('chat-1', { storage, nowMs: t0 });
  assert.equal(loadDraft('chat-1', { locked: false, storage, nowMs: t0 }), '');
});
