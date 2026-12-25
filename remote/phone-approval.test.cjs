'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { approvePhone } = require('../source/electron/services/phone-approval');

function setup() {
  const ws = Object.assign(new EventEmitter(), { readyState: 1 });
  const bridge = { enabled: true, boundDevices: {}, token: 'fixture',
    _getOwnerEmail: () => 'owner@example.test', _isFaceLocked: () => false };
  const ask = (prompt, code = '012345') => approvePhone(bridge, ws,
    'phone-test', code, 'owner@example.test', 'fixture', prompt);
  return { ws, bridge, ask };
}
test('approval requires a matching live request and an explicit affirmative click', async () => {
  const { ask } = setup();
  assert.equal(await ask(async options => {
    assert.equal(options.defaultId, 0);
    assert.equal(options.cancelId, 0);
    assert.match(options.message, /012345/);
    assert.equal(await ask(async () => ({ response: 1 })), false);
    return { response: 1 };
  }), true);
  assert.equal(await setup().ask(async () => ({ response: 0 })), false);
  assert.equal(await setup().ask(async () => ({ response: 1 }), '123'), false);
});
for (const mode of ['lock', 'disconnect', 'rotate', 'revoke', 'owner', 'disable', 'dialog error']) {
  test('approval fails closed on ' + mode, async () => {
    const { ws, bridge, ask } = setup();
    assert.equal(await ask(async () => {
      if (mode === 'lock') bridge._isFaceLocked = () => true;
      if (mode === 'disconnect') ws.emit('close');
      if (mode === 'rotate') bridge.token = 'changed';
      if (mode === 'revoke') bridge.boundDevices = {};
      if (mode === 'owner') bridge._getOwnerEmail = () => 'another@example.test';
      if (mode === 'disable') bridge.enabled = false;
      if (mode === 'dialog error') throw new Error('cancelled');
      return { response: 1 };
    }), false);
    assert.equal(ws.listenerCount('close'), 0);
  });
}
