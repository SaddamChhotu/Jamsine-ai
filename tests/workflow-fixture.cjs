// Synthetic fixture only. Each call is an independent Node process.
// Tests durable transitions and simulates the safeStorage interface, not Windows DPAPI.
'use strict';
const fs = require('node:fs');
const { create } = require('../source/electron/services/workflow-state');
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: text => Buffer.from(text).reverse(),
  decryptString: data => Buffer.from(data).reverse().toString()
};
module.exports = storage;
if (require.main === module) {
  const cmd = JSON.parse(fs.readFileSync(0,'utf8'));
  const call = create(process.argv[2],storage,()=>cmd.chatId);
  process.stdout.write(JSON.stringify(call(cmd)));
}
