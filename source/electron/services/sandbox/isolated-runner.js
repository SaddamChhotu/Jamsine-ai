'use strict';

/**
 * #18 Sandbox / Test Mode — Isolated Child-Process Runner
 *
 * Runs candidate code in a genuinely isolated Node child process:
 *   - Scrubbed environment (`env: {}` — ZERO live API keys, ZERO APPDATA/USERPROFILE)
 *   - Temporary synthetic workspace directory only (deleted automatically after run)
 *   - Network modules & global fetch/WebSocket disabled
 *   - Host filesystem access outside synthetic workspace strictly blocked
 *   - Hard timeout + stdout size cap + bounded V8 heap (`--max-old-space-size=128`)
 *   - Fail-closed: if the isolated runtime is unavailable, refuses execution (`sandboxAvailable: false`).
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const WORKER_SCRIPT = path.join(__dirname, 'sandbox-worker.cjs');
const DEFAULT_TIMEOUT_MS = 2500;
const MAX_TIMEOUT_MS = 8000;
const MAX_OUTPUT_BYTES = 64 * 1024;

function resolveNodeExecutable(overrideExec = '') {
  if (overrideExec) {
    return fs.existsSync(overrideExec) ? overrideExec : '';
  }
  // When running inside Electron packaged binary, prefer node.exe if present or ELECTRON_RUN_AS_NODE=1
  if (process.versions?.electron) {
    return process.execPath && fs.existsSync(process.execPath) ? process.execPath : '';
  }
  return process.execPath && fs.existsSync(process.execPath) ? process.execPath : '';
}

function buildSyntheticFixtures(workspaceDir, extraFiles = {}) {
  const fixturesDir = path.join(workspaceDir, 'fixtures');
  fs.mkdirSync(fixturesDir, { recursive: true });
  const defaults = {
    'sample-note.txt': 'Synthetic Jasmine note: 2 tasks pending today.\n',
    'sample-data.json': JSON.stringify({ items: [10, 20, 30], label: 'synthetic-test' }, null, 2),
    ...extraFiles,
  };
  const created = [];
  for (const [relName, content] of Object.entries(defaults)) {
    const safeName = path.basename(String(relName || 'fixture.txt'));
    const full = path.join(fixturesDir, safeName);
    fs.writeFileSync(full, typeof content === 'string' ? content : Buffer.from(content));
    created.push(safeName);
  }
  return { fixturesDir, files: created };
}

class IsolatedSandboxRunner {
  constructor({
    nodeExecPath = '',
    forceUnavailable = false,
    workerScript = WORKER_SCRIPT,
    logger = null,
  } = {}) {
    this._nodeExecPath = nodeExecPath;
    this._forceUnavailable = Boolean(forceUnavailable);
    this._workerScript = workerScript;
    this._logger = logger || null;
  }

  checkAvailability() {
    if (this._forceUnavailable) {
      return {
        available: false,
        reasonCode: 'sandbox_disabled',
        reasonHi: 'सैंडबॉक्स रनटाइम उपलब्ध नहीं है — असुरक्षित इंस्टॉल स्वतः रोका गया है।',
      };
    }
    const execPath = resolveNodeExecutable(this._nodeExecPath);
    if (!execPath) {
      return {
        available: false,
        reasonCode: 'runtime_missing',
        reasonHi: 'अलग सैंडबॉक्स रनटाइम (Node/Electron) नहीं मिला — इंस्टॉल अवरुद्ध है।',
      };
    }
    if (!this._workerScript || !fs.existsSync(this._workerScript)) {
      return {
        available: false,
        reasonCode: 'worker_missing',
        reasonHi: 'सैंडबॉक्स वर्कर स्क्रिप्ट गायब है — इंस्टॉल अवरुद्ध है।',
      };
    }
    return {
      available: true,
      reasonCode: 'ready',
      reasonHi: 'अलग सैंडबॉक्स तैयार है (शून्य API key, नेटवर्क बंद, केवल अस्थायी नकली फ़ोल्डर)।',
      execPath,
      usesElectronAsNode: Boolean(process.versions?.electron && !this._nodeExecPath),
    };
  }

  /**
   * Execute candidate JS code inside a temporary, isolated child process with synthetic fixtures.
   */
  async runCandidate({
    code = '',
    cases = [],
    timeoutMs = DEFAULT_TIMEOUT_MS,
    fixtures = {},
  } = {}) {
    const avail = this.checkAvailability();
    if (!avail.available) {
      return {
        ok: false,
        sandboxAvailable: false,
        isolated: false,
        timedOut: false,
        errorCode: avail.reasonCode,
        error: avail.reasonHi,
        results: [],
        durationMs: 0,
      };
    }

    const boundedTimeout = Math.max(150, Math.min(MAX_TIMEOUT_MS, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
    const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-sandbox-'));
    const payloadFile = path.join(workspaceDir, 'payload.json');
    const startedAt = Date.now();

    try {
      const synth = buildSyntheticFixtures(workspaceDir, fixtures);
      fs.writeFileSync(payloadFile, JSON.stringify({
        code: String(code || ''),
        cases: Array.isArray(cases) ? cases : [],
        timeoutMs: boundedTimeout,
      }), 'utf8');

      // Scrubbed environment: ONLY minimal Electron-as-Node switch if needed, ZERO host keys/paths!
      const cleanEnv = avail.usesElectronAsNode ? { ELECTRON_RUN_AS_NODE: '1' } : {};
      const args = ['--max-old-space-size=128', this._workerScript, workspaceDir, payloadFile];

      return await new Promise((resolve) => {
        let settled = false;
        let timedOut = false;
        let stdout = '';
        let stderr = '';
        let outputOverflow = false;

        const child = spawn(avail.execPath, args, {
          cwd: workspaceDir,
          env: cleanEnv,
          shell: false,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });

        const finish = (res) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({
            sandboxAvailable: true,
            fixtures: synth.files,
            durationMs: Date.now() - startedAt,
            ...res,
          });
        };

        const timer = setTimeout(() => {
          timedOut = true;
          try { child.kill('SIGKILL'); } catch {}
          finish({
            ok: false,
            isolated: true,
            timedOut: true,
            errorCode: 'ERR_SANDBOX_TIMEOUT',
            error: `सैंडबॉक्स समय-सीमा (${boundedTimeout} ms) पार हो गई — काम रोक दिया गया।`,
            results: [],
          });
        }, boundedTimeout);
        if (typeof timer.unref === 'function') timer.unref();

        child.stdout.on('data', (chunk) => {
          if (stdout.length + chunk.length > MAX_OUTPUT_BYTES) {
            outputOverflow = true;
            try { child.kill('SIGKILL'); } catch {}
            return;
          }
          stdout += chunk.toString('utf8');
        });

        child.stderr.on('data', (chunk) => {
          if (stderr.length < 4096) stderr += chunk.toString('utf8');
        });

        child.on('error', (err) => {
          finish({
            ok: false,
            isolated: false,
            timedOut: false,
            errorCode: String(err?.code || 'ERR_SPAWN_FAILED'),
            error: 'सैंडबॉक्स प्रक्रिया शुरू नहीं हो सकी।',
            results: [],
          });
        });

        child.on('close', () => {
          if (timedOut) return;
          if (outputOverflow) {
            finish({
              ok: false,
              isolated: true,
              timedOut: false,
              errorCode: 'ERR_SANDBOX_OUTPUT_LIMIT',
              error: 'सैंडबॉक्स आउटपुट सीमा से अधिक हो गया।',
              results: [],
            });
            return;
          }
          try {
            const parsed = JSON.parse(stdout.trim() || '{}');
            finish({
              ok: Boolean(parsed.ok),
              isolated: Boolean(parsed.isolated),
              timedOut: false,
              envKeysCount: Number(parsed.envKeysCount) || 0,
              networkDisabled: parsed.networkDisabled === true,
              errorCode: parsed.errorCode || '',
              error: parsed.error || '',
              results: Array.isArray(parsed.results) ? parsed.results : [],
            });
          } catch {
            finish({
              ok: false,
              isolated: true,
              timedOut: false,
              errorCode: 'ERR_SANDBOX_MALFORMED_OUTPUT',
              error: 'सैंडबॉक्स से वैध परिणाम नहीं मिला।',
              results: [],
            });
          }
        });
      });
    } finally {
      try { fs.rmSync(workspaceDir, { recursive: true, force: true }); } catch {}
    }
  }
}

module.exports = {
  IsolatedSandboxRunner,
  buildSyntheticFixtures,
  DEFAULT_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
};
