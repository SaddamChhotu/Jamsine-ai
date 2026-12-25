import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./worker.mjs', import.meta.url), 'utf8');
const token = 'a'.repeat(48);
const hash = s => createHash('sha256').update(s).digest();
class Endpoint {
  handlers = {};
  sent = [];
  accept() {}
  close(code) { this.closed = true; this.closeCode = code; }
  addEventListener(k, cb) { this.handlers[k] = cb; }
  send(value) { this.sent.push(value); }
  receive(data) { return this.handlers.message({ data }); }
}
function fixture() {
  const phone = new Endpoint(), pc = new Endpoint(), calls = [];
  class Pair { constructor() { this.client = {}; this.server = phone; } }
  class Reply { constructor(body, init) { Object.assign(this, init); } }
  const worker = new Function('crypto','WebSocketPair','Response','URL','Headers','TextEncoder',
    source.replace('export default', 'return'))({
      subtle: { digest: async (_, bytes) => hash(bytes), timingSafeEqual }
    }, Pair, Reply, URL, Headers, TextEncoder);
  const env = {
    REMOTE_HOST: 'example.org', PAIR_SHA256: hash(token).toString('hex'),
    JASMINE: { fetch: async (url, opts) => {
      calls.push([url, opts]);
      return opts.headers.has('upgrade') ? { status: 101, webSocket: pc }
        : { status: 200, headers: new Headers(), body: null };
    } }
  };
  const run = (path, extra = {}, method = 'GET') => worker.fetch({
    url: 'https://example.org' + path, method,
    headers: new Headers({ 'CF-Connecting-IP': '192.0.2.1', ...extra })
  }, env);
  return { env, run, calls, phone, pc };
}
test('disabled, unexpected paths, origins and invalid credentials fail closed', async () => {
  const { env, run, calls } = fixture();
  for (const path of ['/health','/api/pc-action','/api/clipboard','/api/info?token=x','/api/files/download','/remote?token=x']) {
    assert.ok((await run(path)).status >= 400);
  }
  assert.equal((await run('/ws', { Upgrade:'websocket', Origin:'https://other.example' })).status,403);
  assert.equal((await run('/remote', { Origin:'https://other.example' })).status,403);
  assert.equal((await run('/api/info', {'X-Jasmine-Token':'b'.repeat(48)})).status,403);
  delete env.PAIR_SHA256;
  assert.equal((await run('/ws', {Upgrade:'websocket'})).status,503);
  assert.equal(calls.length,0);
});
test('public PWA shell and same-origin browser PWA traffic are allowed safely', async () => {
  const { run, calls, phone, pc } = fixture();
  for (const path of ['/', '/remote', '/remote/app.js', '/remote/manifest.webmanifest', '/remote/sw.js']) {
    const res = await run(path, { Cookie: 'secret=1', 'X-Jasmine-Token': token });
    assert.equal(res.status, 200);
  }
  assert.equal(calls.length, 5);
  assert.ok(!calls[0][1].headers.has('Cookie'));
  assert.ok(!calls[0][1].headers.has('X-Jasmine-Token'));

  // Same-origin WebSocket from browser PWA
  const wsRes = await run('/ws', { Upgrade:'websocket', Origin:'https://example.org' });
  assert.equal(wsRes.status, 101);
  const auth = JSON.stringify({ type:'auth', token, pairingCode:'123456', deviceId:'pwa_123456' });
  await phone.receive(auth);
  assert.equal(pc.sent[0], auth);

  // Same-origin JSON POST and session-authenticated APIs
  const h = { Origin:'https://example.org', 'X-Jasmine-Token':token, 'X-Jasmine-Device':'pwa_123456', 'X-Jasmine-Session':'sess_1' };
  assert.equal((await run('/api/pc-action', h, 'POST')).status, 200);
  assert.equal(calls[6][1].headers.get('Content-Type'), 'application/json; charset=utf-8');
  assert.equal((await run('/api/files?folder=shared', h, 'GET')).status, 200);
  assert.equal((await run('/api/files?folder=bad', h, 'GET')).status, 400);
});
test('no private connection for malformed or unauthenticated frames', async () => {
  for (const data of ['{}','bad', JSON.stringify({type:'auth',token:'b'.repeat(48)})]) {
    const { run, phone, calls } = fixture();
    await run('/ws',{Upgrade:'websocket'});
    await phone.receive(data);
    assert.ok(phone.closed);
    assert.equal(calls.length,0);
  }
});
test('relay preserves login, bidirectional traffic and disconnection', async () => {
  const { run, phone, pc, calls } = fixture();
  assert.equal((await run('/ws',{Upgrade:'websocket'})).status,101);
  assert.equal(calls.length,0);
  const auth = JSON.stringify({type:'auth',token,deviceSession:'fixture'});
  await phone.receive(auth);
  assert.equal(pc.sent[0],auth);
  await pc.receive('authenticated');
  assert.equal(phone.sent[0],'authenticated');
  await phone.receive('chat');
  assert.equal(pc.sent[1],'chat');
  phone.handlers.close();
  assert.ok(pc.closed);
});
test('HTTP requires session and filters proxy headers', async () => {
  const { run, calls } = fixture();
  const h = {'X-Jasmine-Token':token,'X-Jasmine-Device':'fixture','Cookie':'omit'};
  assert.equal((await run('/api/info',h)).status,403);
  h['X-Jasmine-Session']='session';
  for (const path of ['/api/info','/api/files/download?path=test','/api/files/upload']) {
    assert.equal((await run(path,h,path.endsWith('upload')?'POST':'GET')).status,200);
  }
  assert.equal(calls.length,3);
  assert.ok(!calls[0][1].headers.has('Cookie'));
});
test('relay preserves desktop 4xxx close codes to phone', async () => {
  const { run, phone, pc } = fixture();
  assert.equal((await run('/ws', { Upgrade: 'websocket' })).status, 101);
  await phone.receive(JSON.stringify({ type: 'auth', token, deviceSession: 'fixture' }));
  pc.handlers.close({ code: 4003 });
  assert.equal(phone.closed, true);
  assert.equal(phone.closeCode, 4003);
});
