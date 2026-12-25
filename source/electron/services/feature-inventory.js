'use strict';
const fs = require('node:fs');
const path = require('node:path');
module.exports = function inventory() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'public', 'jasmine-features.txt') : null,
    path.resolve(__dirname, '../../../resources/public/jasmine-features.txt'),
    path.resolve(__dirname, '../../../../resources/public/jasmine-features.txt'),
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
    } catch {}
  }
  return 'Feature list unavailable. Check the current tools and do not guess.';
};
