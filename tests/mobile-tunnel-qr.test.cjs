'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const original = Module._load;
let MobileBridge;
try {
  Module._load = function (id, ...args) {
    return id === 'electron' ? {} : original.call(this, id, ...args);
  };
  ({ MobileBridge } = require('../source/electron/services/mobile-bridge'));
} finally {
  Module._load = original;
}

// Exercise the real setter and QR builder. Replace only disk, UI and network I/O.
function fixture() {
  const bridge = Object.assign(Object.create(MobileBridge.prototype), {
    port: 18765, httpsPort: 18766, certFingerprint: 'a'.repeat(64),
    token: 'synthetic-pairing-only', enabled: true, tunnelUrl: '',
    _netCache: { at: Date.now(), data: null },
    _saveToken() {},
    _emitStatus() { this.emitted = this.snapshot(); },
    snapshot() {
      if (!this._netCache.data) {
        this._netCache.data = {
          lanIp: '192.168.1.20', hostName: 'test-laptop',
          tunnelHost: this._tunnelHost(),
        };
      }
      return this._buildPairingUrls(this._netCache.data);
    },
    async getStatusSnapshot() { return this.snapshot(); },
  });
  bridge.snapshot();
  return bridge;
}

test('first QR after saving, changing and clearing a tunnel is current', async () => {
  const b = fixture();
  for (const host of ['first.example.com', 'second.example.com', '']) {
    const result = await b.setTunnelUrl(host ? 'https://' + host : '');
    assert.equal(result.pairUrl, b.emitted.pairUrl);
    const query = new URL(result.pairUrl).searchParams;
    assert.equal(query.get('cf'), host || null);
    assert.equal(query.get('port'), host ? '443' : '18766');
    assert.equal(query.get('lan'), '192.168.1.20');
    assert.equal(query.get('lanTls'), '18766');
    assert.equal(query.get('fp'), 'a'.repeat(64));
    assert.equal(query.get('token'), 'synthetic-pairing-only');
  }
});

test('a rejected cleartext tunnel does not replace a valid route', async () => {
  const b = fixture();
  const good = await b.setTunnelUrl('https://first.example.com');
  assert.equal((await b.setTunnelUrl('http://other.example.com')).ok, false);
  assert.equal(b.snapshot().pairUrl, good.pairUrl);
});
