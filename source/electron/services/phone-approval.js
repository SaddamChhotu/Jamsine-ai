'use strict';

const pending = new WeakSet();
const lastPrompt = new WeakMap();

async function approvePhone(bridge, socket, id, code, owner, token,
  prompt = options => require('electron').dialog.showMessageBox(options)) {
  if (!owner || !bridge.enabled || !token || token !== bridge.token ||
      typeof code !== 'string' || !/^[0-9]{6}$/.test(code) ||
      !/^[a-zA-Z0-9_-]{6,80}$/.test(id) ||
      Object.hasOwn(Object.prototype, id) || pending.has(bridge) ||
      Date.now() - (lastPrompt.get(bridge) || 0) < 10000) return false;
  const registry = bridge.boundDevices;
  const existing = registry?.[id];
  const valid = () => socket.readyState === 1 && bridge.enabled &&
    !bridge._isFaceLocked() && bridge._getOwnerEmail() === owner &&
    bridge.token === token && bridge.boundDevices === registry &&
    registry?.[id] === existing;
  if (!valid()) return false;
  pending.add(bridge);
  lastPrompt.set(bridge, Date.now());
  const controller = new AbortController();
  const abort = () => controller.abort();
  const deadline = Date.now() + 60000;
  const timeout = setTimeout(abort, 60000);
  socket.once('close', abort);
  try {
    const answer = await prompt({
      type: 'warning', title: 'Jasmine Remote', message: 'Pair this phone?  ' + code,
      detail: 'Only approve if you just scanned your laptop QR and the six digits match your phone. This allows remote screen control, commands and file access until revoked. Decline unexpected requests.',
      buttons: ['Decline', 'Allow this phone'], defaultId: 0, cancelId: 0,
      noLink: true, signal: controller.signal,
    });
    return answer.response === 1 && !controller.signal.aborted &&
      Date.now() < deadline && valid();
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
    socket.removeListener('close', abort);
    pending.delete(bridge);
  }
}

module.exports = { approvePhone };
