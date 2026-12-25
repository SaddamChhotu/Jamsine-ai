const fs = require('fs');
const path = require('path');

// Jasmine's data home: Documents/Jasmine Data — FLAT layout.
// SOUL.md and MEMORY.md live directly at the root (no .jasmine/, no memory/
// subfolders) so all agents and tools see one clean root path.
// Also exports Documents/Jasmine Data.
function getJasmineBootstrapDir(app) {
  return path.join(app.getPath('documents'), 'Jasmine Data');
}

function getJasmineMemoryDir(app) {
  // Memory lives directly in Documents/Jasmine Data alongside SOUL.md
  return getJasmineBootstrapDir(app);
}

/**
 * Create the Jasmine Data directory and seed initial template files cleanly if absent.
 */
function ensureJasmineDirectories(app) {
  try {
    const notesPath = getJasmineBootstrapDir(app);
    if (!fs.existsSync(notesPath)) {
      fs.mkdirSync(notesPath, { recursive: true });
      console.log('Created Jasmine Data directory:', notesPath);
    }

    const soulPath = path.join(notesPath, 'SOUL.md');
    if (!fs.existsSync(soulPath)) {
      fs.writeFileSync(
        soulPath,
        [
          '# Jasmine Soul & Identity',
          '',
          'This file tracks core behaviors, rules, and persona guidelines.',
          '',
        ].join('\n'),
        'utf-8'
      );
    }

    const memoryPath = path.join(notesPath, 'MEMORY.md');
    if (!fs.existsSync(memoryPath)) {
      fs.writeFileSync(
        memoryPath,
        [
          '# Persistent User Memory',
          '',
          '- [System] Jasmine Memory System Initialized.',
          '',
        ].join('\n'),
        'utf-8'
      );
    }

    console.log('[Bootstrap] Jasmine data directories ready.');
    return notesPath;
  } catch (error) {
    console.error('Failed to create Jasmine data directories:', error);
    return null;
  }
}

module.exports = {
  ensureJasmineDirectories,
  getJasmineBootstrapDir,
  getJasmineMemoryDir,
};
