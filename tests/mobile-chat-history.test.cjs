const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const load = Module._load;
Module._load = function (id, ...args) {
  return id === 'electron' ? {} : load.call(this, id, ...args);
};
const { MobileBridge } = require('../source/electron/services/mobile-bridge');
Module._load = load;

function desktop(id, count = 2) {
  return {
    id, updatedAt: Date.now(),
    messages: Array.from({ length: count }, (_, i) => ({
      id: id + '-' + i, role: 'user', text: 'message ' + i, timestamp: i + 1,
    })),
  };
}

// No network, disk, model or user data. Simulate fresh reads from the chat store.
function fixture(initial) {
  let data = structuredClone(initial);
  const load = async () => structuredClone(data);
  const save = async next => { data = structuredClone(next); return true; };
  const events = [];
  const bridge = Object.assign(Object.create(MobileBridge.prototype), {
    _pendingChatWrite: Promise.resolve(),
    getChatStore: () => ({ load, save }), clients: new Set(), _isFaceLocked: () => false,
    _notifySharedChat: (chat, active) => events.push({ id: chat.id, active }),
    _loadChatContext: async () => [], getVoiceBetaManager: () => null,
    pushToPhones: msg => events.push(msg),
  });
  return { bridge, load, events };
}

test('mobile timeline shows the requested 80 messages from a single long conversation', () => {
  const { bridge } = fixture([]);
  const recent = bridge._buildUnifiedMessages([desktop('A', 200)], 80);
  assert.equal(recent.length, 80);
  assert.equal(recent[0].id, 'A-120');
  assert.equal(recent.at(-1).id, 'A-199');
});

test('200 messages survive a mobile question, response, stale save and file transfer', async () => {
  const original = desktop('A', 200);
  const { bridge, load } = fixture([original]);
  await bridge._beginSyncedUserTurn('m-test', 'question');
  await bridge._finishSyncedAssistantTurn('m-test', { aiText: 'answer' });
  await bridge.saveDesktopChats([original]);
  let [chat] = await load();
  assert.equal(chat.messages.length, 202);
  assert.deepEqual(chat.messages.slice(0, 200), original.messages);
  await bridge._appendSyncedTurn('file', 'sent', ['file_transfer']);
  [chat] = await load();
  assert.equal(chat.messages.length, 204);
  assert.deepEqual(chat.messages.slice(0, 200), original.messages);
});

test('mobile-only thread and merged desktop edits retain full history', async () => {
  const shared = desktop('jasmine-mobile-bridge', 201);
  const { bridge, load } = fixture([shared]);
  const edited = structuredClone(shared);
  edited.messages[0].text = 'edited';
  await bridge.saveDesktopChats([edited]);
  await bridge._appendSyncedTurn('hello', 'world');
  const [chat] = await load();
  assert.equal(chat.messages.length, 203);
  assert.equal(chat.messages[0].text, 'edited');
});

test('deleting the original thread or clearing its messages drops late replies', async () => {
  const b = desktop('B');
  const { bridge, load } = fixture([desktop('A'), b]);
  await bridge._beginSyncedUserTurn('m-delete', 'question');
  await bridge.saveDesktopChats([b],{id:'B',from:'A',remove:'A',revision:1,allowed:()=>true});
  assert.equal(await bridge._finishSyncedAssistantTurn('m-delete', { aiText: 'late' }), false);
  assert.deepEqual(await load(), [b]);
  const shared = fixture([]);
  await shared.bridge._beginSyncedUserTurn('m-cleared', 'hello');
  await shared.bridge._clearSyncedChatMessages();
  assert.equal(await shared.bridge._finishSyncedAssistantTurn('m-cleared', { aiText: 'late' }), false);
  assert.deepEqual((await shared.load())[0].messages, []);
});

test('out-of-order answers stay in their original threads, with no duplicates', async () => {
  const { bridge, load, events } = fixture([desktop('A'), desktop('B')]);
  await bridge._beginSyncedUserTurn('m-1','first');
  bridge.activeDesktopChatId = 'B';
  await bridge._beginSyncedUserTurn('m-2','second');
  const results = await Promise.all(['m-2','m-1','m-1'].map(turn =>
    bridge._finishSyncedAssistantTurn(turn, { aiText: 'reply to ' + turn })));
  assert.deepEqual(results, [true, true, false]);
  const [first, second] = await load();
  assert.equal(first.messages.at(-1).id, 'm-1-a');
  assert.equal(second.messages.at(-1).id, 'm-2-a');
  assert.deepEqual(events.at(-1), { id: 'A', active: false });
});

test('a second question cannot steal the live reply slot', async () => {
  const { bridge, load } = fixture([desktop('A'), desktop('B')]);
  const manager = { injectMobileMessage: async () => ({ delivered: true }) };
  bridge.getVoiceBetaManager = () => manager;
  bridge._runGeminiChat = async () => ({ ok: true, text: 'second reply' });
  await bridge._handleWsChat(() => {}, { text: 'first' });
  bridge.activeDesktopChatId = 'B';
  await bridge._handleWsChat(() => {}, { text: 'second' });
  assert.equal((await bridge.handleVoiceBetaMobileReply({turnId:'wrong',text:'late'})).ok,false);
  await bridge.handleVoiceBetaMobileReply({ turnId:bridge._pendingLiveMobileTurn.turnId, text: 'first reply' });
  assert.equal((await bridge.handleVoiceBetaMobileReply({ text: 'orphan' })).ok, false);
  const [a,b] = await load();
  assert.equal(a.messages.at(-1).text, 'first reply');
  assert.equal(b.messages.at(-1).text, 'second reply');
});

test('HTTP response cannot migrate when the originating thread is deleted', async () => {
  const b = desktop('B');
  const { bridge, load } = fixture([desktop('A'), b]);
  let response;
  Object.assign(bridge, {
    _extractClientContext: () => ({ socketAllowed: true, hostAllowed: true }),
    _isCfZeroTrustAllowed: () => true, _checkRateLimit: () => true, _isAuthorized: () => true,
    _getOwnerEmail: () => '', _isAuthLockedOut: () => false, _recordAuthResult: () => {},
    _readJsonBody: async () => ({ text: 'question' }),
    _sendJson: (_, code, body) => { response = { code, body }; },
    _runGeminiChat: async () => {
      await bridge.saveDesktopChats([b],{id:'B',from:'A',remove:'A',revision:1,allowed:()=>true});
      return { ok: true, text: 'late' };
    },
  });
  await bridge._handleHttp({ url: '/api/chat', method: 'POST', headers: {} }, {});
  assert.equal(response.code, 409);
  assert.deepEqual(await load(), [b]);
});

test('phone history excludes hidden and partial turns before applying limit',async()=>{
 const a=desktop('A',100)
 for(let i=20;i<100;i++)a.messages[i][i%2?'isHidden':'isStreaming']=true
 const {bridge}=fixture([a])
 assert.equal((await bridge._loadSyncedChatMessages()).length,20)
})

test('stale save cannot bring back an explicitly removed chat',async()=>{
 const a=desktop('A'),b=desktop('B'),{bridge,load}=fixture([a,b])
 await bridge.selectDesktopChat('A',1)
 await bridge.saveDesktopChats([a],{id:'A',from:'A',remove:'B',revision:2,allowed:()=>true})
 await bridge.saveDesktopChats([a,b])
 assert.deepEqual((await load()).map(c=>c.id),['A'])
})
test('phone signatures include content and IDs are scoped per chat',()=>{
 const a=desktop('A'),b=desktop('B'),{bridge}=fixture([])
 b.messages[0].id=a.messages[0].id
 const build=()=>bridge._buildUnifiedMessages([a,b])
 assert.equal(new Set(build().map(m=>m.id)).size,4)
 const sig=bridge._timelineSignature(build())
 a.messages[0].text='different'
 assert.notEqual(bridge._timelineSignature(build()),sig)
})
