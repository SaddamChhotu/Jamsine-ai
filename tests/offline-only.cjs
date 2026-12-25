'use strict';
// Preload only in the local test processes. Keep synthetic loopback servers working.
const net = require('node:net');
const original = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const opts = typeof first === 'object' ? first : null;
  const host = opts ? opts.host || opts.hostname : typeof args[1] === 'string' ? args[1] : '';
  if (host && !['localhost','::1','[::1]','127.0.0.1','::ffff:127.0.0.1'].includes(host))
    throw new Error('External socket blocked by Jasmine offline tests');
  return original.apply(this,args);
};
