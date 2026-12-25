'use strict';

/**
 * Isolated child-process worker for #18 Sandbox / Test Mode.
 * Runs with a scrubbed environment (`env: {}`), blocked network modules,
 * blocked process spawning, and filesystem restricted strictly to the
 * temporary synthetic sandbox workspace directory.
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');

const BLOCKED_MODULES = new Set([
  'http', 'https', 'http2', 'net', 'tls', 'dgram', 'dns',
  'child_process', 'cluster', 'worker_threads', 'inspector', 'v8', 'os',
]);

function normalizeMod(id) {
  return String(id || '').replace(/^node:/, '').toLowerCase();
}

function isInsideDir(targetPath, allowedRoot) {
  const resolvedRoot = path.resolve(allowedRoot);
  const resolvedTarget = path.resolve(resolvedRoot, String(targetPath || ''));
  const rel = path.relative(resolvedRoot, resolvedTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function createRestrictedFs(workspaceDir) {
  const assertPath = (p) => {
    if (typeof p !== 'string' || !p.trim()) {
      const err = new Error('Sandbox blocked invalid path.');
      err.code = 'ERR_SANDBOX_FS_BLOCKED';
      throw err;
    }
    if (!isInsideDir(p, workspaceDir)) {
      const err = new Error('Sandbox blocked filesystem access outside synthetic workspace.');
      err.code = 'ERR_SANDBOX_FS_BLOCKED';
      throw err;
    }
    const resolved = path.resolve(workspaceDir, p);
    if (fs.existsSync(resolved) && fs.lstatSync(resolved).isSymbolicLink()) {
      const err = new Error('Sandbox blocked symlink access.');
      err.code = 'ERR_SANDBOX_FS_BLOCKED';
      throw err;
    }
    return resolved;
  };

  return Object.freeze({
    readFileSync: (p, enc) => fs.readFileSync(assertPath(p), enc),
    writeFileSync: (p, data, opts) => fs.writeFileSync(assertPath(p), data, opts),
    existsSync: (p) => {
      try { return fs.existsSync(assertPath(p)); } catch { return false; }
    },
    readdirSync: (p) => fs.readdirSync(assertPath(p)),
    mkdirSync: (p, opts) => fs.mkdirSync(assertPath(p), opts),
  });
}

function main() {
  const workspaceDir = process.argv[2] ? path.resolve(process.argv[2]) : '';
  const payloadFile = process.argv[3] ? path.resolve(process.argv[3]) : '';
  if (!workspaceDir || !payloadFile || !isInsideDir(payloadFile, workspaceDir)) {
    process.stdout.write(JSON.stringify({ ok: false, errorCode: 'ERR_SANDBOX_INVALID_ARGS', error: 'Invalid sandbox workspace.' }));
    process.exit(2);
    return;
  }

  // Read test payload BEFORE locking down require/globals/env
  const payload = JSON.parse(fs.readFileSync(payloadFile, 'utf8'));
  const restrictedFs = createRestrictedFs(workspaceDir);

  // Scrub ALL inherited OS/host environment variables inside the child process
  for (const k of Object.keys(process.env)) {
    try { delete process.env[k]; } catch {}
  }

  // Lock down network & global fetch/WebSocket in this isolated process
  try { delete globalThis.fetch; } catch { globalThis.fetch = undefined; }
  try { delete globalThis.WebSocket; } catch { globalThis.WebSocket = undefined; }
  try { delete globalThis.XMLHttpRequest; } catch { globalThis.XMLHttpRequest = undefined; }

  const origLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    const clean = normalizeMod(request);
    if (BLOCKED_MODULES.has(clean)) {
      const err = new Error(`Sandbox blocked restricted module: ${clean}`);
      err.code = 'ERR_SANDBOX_MODULE_BLOCKED';
      throw err;
    }
    if (clean === 'fs' || clean === 'fs/promises') {
      return restrictedFs;
    }
    if (clean === 'path' || clean === 'crypto' || clean === 'util' || clean === 'buffer' || clean === 'url') {
      return origLoad.call(this, request, parent, isMain);
    }
    const err = new Error(`Sandbox blocked non-allowlisted module: ${clean}`);
    err.code = 'ERR_SANDBOX_MODULE_BLOCKED';
    throw err;
  };

  const results = [];
  const startedAt = Date.now();
  const timeoutMs = Math.max(100, Math.min(5000, Number(payload.timeoutMs) || 1500));

  try {
    const code = String(payload.code || '');
    const moduleBox = { exports: {} };
    const sandboxRequire = (modId) => {
      const clean = normalizeMod(modId);
      if (BLOCKED_MODULES.has(clean)) {
        const err = new Error(`Sandbox blocked restricted module: ${clean}`);
        err.code = 'ERR_SANDBOX_MODULE_BLOCKED';
        throw err;
      }
      if (clean === 'fs') return restrictedFs;
      if (clean === 'path') return path;
      const err = new Error(`Sandbox blocked module: ${clean}`);
      err.code = 'ERR_SANDBOX_MODULE_BLOCKED';
      throw err;
    };

    const safeGlobal = {
      module: moduleBox,
      exports: moduleBox.exports,
      require: sandboxRequire,
      Buffer,
      Math,
      JSON,
      Date,
      Array,
      Object,
      String,
      Number,
      Boolean,
      RegExp,
      Map,
      Set,
      Error,
      TypeError,
      RangeError,
      SANDBOX_WORKSPACE: workspaceDir,
      SANDBOX_ENV: Object.freeze({}),
      console: Object.freeze({ log() {}, warn() {}, error() {} }),
    };

    const script = new vm.Script(code, { filename: 'sandbox-candidate.js' });
    script.runInNewContext(safeGlobal, { timeout: Math.min(timeoutMs, 1500) });

    const exported = moduleBox.exports;
    const cases = Array.isArray(payload.cases) ? payload.cases : [];

    for (const testCase of cases) {
      const caseStart = Date.now();
      try {
        let actual;
        if (typeof exported === 'function') {
          actual = exported(testCase.input, { workspaceDir });
        } else if (exported && typeof exported.run === 'function') {
          actual = exported.run(testCase.input, { workspaceDir });
        } else {
          throw new Error('Candidate must export a function or { run(input) }.');
        }
        const passed = Object.prototype.hasOwnProperty.call(testCase, 'expected')
          ? JSON.stringify(actual) === JSON.stringify(testCase.expected)
          : actual !== undefined;
        results.push({
          name: String(testCase.name || 'case'),
          passed: Boolean(passed),
          actual: actual === undefined ? null : actual,
          expected: Object.prototype.hasOwnProperty.call(testCase, 'expected') ? testCase.expected : undefined,
          durationMs: Date.now() - caseStart,
          error: passed ? '' : 'Output did not match expected synthetic result.',
        });
      } catch (err) {
        results.push({
          name: String(testCase.name || 'case'),
          passed: false,
          errorCode: String(err?.code || 'ERR_CASE_FAILED'),
          error: String(err?.message || 'Execution error').slice(0, 200),
          durationMs: Date.now() - caseStart,
        });
      }
    }

    process.stdout.write(JSON.stringify({
      ok: true,
      isolated: true,
      envKeysCount: Object.keys(process.env || {}).length,
      networkDisabled: typeof globalThis.fetch === 'undefined',
      durationMs: Date.now() - startedAt,
      results,
    }));
  } catch (err) {
    process.stdout.write(JSON.stringify({
      ok: false,
      isolated: true,
      errorCode: String(err?.code || 'ERR_SANDBOX_EXEC'),
      error: String(err?.message || 'Sandbox execution failed').slice(0, 240),
      durationMs: Date.now() - startedAt,
      results,
    }));
  }
}

main();
