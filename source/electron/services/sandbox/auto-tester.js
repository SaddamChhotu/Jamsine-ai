'use strict';

/**
 * #10 Automatic Testing & Install Gate
 *
 * Host-owned mandatory verification gate for new tools / candidate scripts:
 *   1. Static syntax & secret/path safety scan (`vm.Script` + `studio/rules.privateText`).
 *   2. Isolated Sandbox execution (`IsolatedSandboxRunner`) with synthetic fixtures,
 *      zero host env/keys, disabled network, temp-only filesystem, and hard timeout.
 *   3. Live-profile non-modification sentinel verification (if a live path is monitored,
 *      verifies byte-for-byte SHA-256 unchanged before vs after).
 *   4. Strict Fail-Closed Install Gate:
 *      - Unavailable sandbox -> BLOCKED (`canInstall: false`)
 *      - Missing/skipped/failed/timed-out mandatory test -> BLOCKED (`canInstall: false`)
 *      - NEVER treats a skipped or unverified test as a pass.
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { privateText } = require('../studio/rules');
const { redactSecrets } = require('../memory/secrets');

const REPORTS_FILENAME = 'sandbox-test-reports.json';
const MAX_REPORTS = 50;
const HOST_PATH_RE = /(?:[A-Za-z]:\\(?:Users|Documents and Settings)\\[^\\\s"'`<>|]+(?:\\[^\s"'`<>|]*)?|\/(?:Users|home)\/[^/\s"'`<>|]+(?:\/[^\s"'`<>|]*)?)/g;

const FORBIDDEN_STATIC_RE = /\b(?:child_process|worker_threads|cluster|net|tls|dgram|dns|http2?|https)\b/;

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sanitizeLine(raw, maxLen = 180) {
  if (raw === null || raw === undefined) return '';
  let text = String(raw).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  try { text = redactSecrets(text).text; } catch {}
  text = text.replace(HOST_PATH_RE, '[redacted local_path]');
  return text.length > maxLen ? `${text.slice(0, maxLen - 1).trimEnd()}…` : text;
}

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  try {
    fs.renameSync(tmp, filePath);
  } catch (err) {
    if (['EPERM', 'EBUSY', 'EACCES'].includes(err?.code)) {
      fs.copyFileSync(tmp, filePath);
      try { fs.unlinkSync(tmp); } catch {}
      return;
    }
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

/**
 * Pure, deterministic install gate evaluator.
 * Unavailable sandbox OR any failed/skipped/blocked/timed-out mandatory test blocks install.
 */
function evaluateInstallGate(report) {
  if (!report || typeof report !== 'object') {
    return { canInstall: false, reasonCode: 'missing_report', messageHi: 'टेस्ट रिपोर्ट उपलब्ध नहीं है — इंस्टॉल अवरुद्ध।' };
  }
  if (!report.sandboxAvailable) {
    return { canInstall: false, reasonCode: 'sandbox_unavailable', messageHi: 'सैंडबॉक्स उपलब्ध नहीं है — इंस्टॉल रोक दिया गया।' };
  }
  if (report.timedOut) {
    return { canInstall: false, reasonCode: 'test_timeout', messageHi: 'टेस्ट समय-सीमा पार कर गया — इंस्टॉल रोक दिया गया।' };
  }
  if ((Number(report.mandatoryTotal) || 0) < 1) {
    return { canInstall: false, reasonCode: 'no_mandatory_tests', messageHi: 'कोई ज़रूरी टेस्ट परिभाषित नहीं है — इंस्टॉल अवरुद्ध।' };
  }
  if ((Number(report.skipped) || 0) > 0 || (Number(report.blocked) || 0) > 0) {
    return { canInstall: false, reasonCode: 'incomplete_mandatory_tests', messageHi: 'अधूरा या छूटा हुआ ज़रूरी टेस्ट — इंस्टॉल रोक दिया गया।' };
  }
  if ((Number(report.failed) || 0) > 0 || Number(report.passed) !== Number(report.mandatoryTotal)) {
    return { canInstall: false, reasonCode: 'mandatory_test_failed', messageHi: 'एक या अधिक ज़रूरी टेस्ट विफल हुए — इंस्टॉल अवरुद्ध।' };
  }
  return { canInstall: true, reasonCode: 'all_mandatory_passed', messageHi: 'सभी ज़रूरी सैंडबॉक्स टेस्ट पास हुए — सुरक्षित मंज़ूरी के लिए तैयार।' };
}

class AutomaticTestService {
  constructor({
    sandboxRunner,
    userDataDir = '',
    isSignedIn = () => true,
    isLocked = () => false,
    clock = () => Date.now(),
    actionHistory = null,
    logger = null,
  } = {}) {
    if (!sandboxRunner) throw new TypeError('AutomaticTestService requires sandboxRunner');
    this._runner = sandboxRunner;
    this._filePath = userDataDir ? path.join(userDataDir, REPORTS_FILENAME) : '';
    this._isSignedIn = isSignedIn;
    this._isLocked = isLocked;
    this._clock = clock;
    this._actionHistory = actionHistory || null;
    this._logger = logger || null;
    this._listeners = new Set();
    this._reports = this._load();
  }

  _isAuthorized() {
    try { return Boolean(this._isSignedIn?.()) && !Boolean(this._isLocked?.()); }
    catch { return false; }
  }

  _load() {
    if (!this._filePath) return [];
    try {
      if (!fs.existsSync(this._filePath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this._filePath, 'utf8'));
      return Array.isArray(parsed?.reports) ? parsed.reports.slice(-MAX_REPORTS) : [];
    } catch {
      return [];
    }
  }

  _persist() {
    if (!this._filePath) return;
    try {
      writeAtomic(this._filePath, JSON.stringify({
        version: 1,
        updatedAt: this._clock(),
        reports: this._reports.slice(-MAX_REPORTS),
      }, null, 2));
    } catch (err) {
      this._logger?.warn?.('[AutoTester] Persist failed:', err?.code || err?.message);
    }
  }

  _emit(event) {
    for (const fn of [...this._listeners]) {
      try { fn(event); } catch {}
    }
  }

  onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  getAvailability() {
    return this._runner.checkAvailability();
  }

  /**
   * Run mandatory automatic tests for a candidate tool inside the isolated sandbox.
   */
  async runSuite({
    candidateName = 'unnamed-tool',
    code = '',
    cases = [],
    timeoutMs = 2000,
    fixtures = {},
    sentinelFiles = [],
    skipMandatory = false,
  } = {}) {
    if (!this._isAuthorized()) {
      return {
        ok: false,
        canInstall: false,
        reasonCode: 'unauthorized',
        messageHi: 'सैंडबॉक्स टेस्ट चलाने के लिए Jasmine अनलॉक और साइन-इन होना चाहिए।',
      };
    }

    const avail = this._runner.checkAvailability();
    const checks = [];
    const safeName = sanitizeLine(candidateName || 'unnamed-tool', 80);
    const codeStr = String(code || '');

    // Capture sentinel hashes BEFORE running anything
    const sentinelBefore = new Map();
    for (const p of (Array.isArray(sentinelFiles) ? sentinelFiles : [])) {
      try {
        if (p && fs.existsSync(p) && fs.lstatSync(p).isFile()) {
          sentinelBefore.set(p, sha256(fs.readFileSync(p)));
        }
      } catch {}
    }

    // Mandatory Check 1: Sandbox availability
    checks.push({
      id: 'sandbox_available',
      name: 'Isolated Sandbox Available',
      mandatory: true,
      status: avail.available ? 'passed' : 'blocked',
      detail: avail.reasonHi,
    });

    // Mandatory Check 2: Syntax & static safety check (no secrets, no forbidden modules)
    let staticPassed = false;
    let staticDetail = 'Syntax OK · No secrets or forbidden modules.';
    try {
      if (!codeStr.trim()) throw new Error('Empty candidate code.');
      if (privateText(codeStr)) throw new Error('Private data or secret detected in candidate code.');
      if (FORBIDDEN_STATIC_RE.test(codeStr)) throw new Error('Forbidden network/process module reference detected.');
      new vm.Script(codeStr, { filename: 'static-check.js' });
      staticPassed = true;
    } catch (err) {
      staticDetail = sanitizeLine(err?.message || 'Static check failed.', 160);
    }
    checks.push({
      id: 'static_safety',
      name: 'Static Syntax & Privacy Safety',
      mandatory: true,
      status: staticPassed ? 'passed' : 'failed',
      detail: staticDetail,
    });

    // Mandatory Check 3: Functional cases in isolated child sandbox
    const testCases = Array.isArray(cases) ? cases : [];
    let timedOut = false;
    let sandboxMeta = { isolated: false, envKeysCount: null, networkDisabled: false };

    if (!avail.available) {
      checks.push({
        id: 'sandbox_functional',
        name: 'Synthetic Functional Tests',
        mandatory: true,
        status: 'blocked',
        detail: 'सैंडबॉक्स उपलब्ध न होने के कारण कार्यात्मक टेस्ट नहीं चला (इंस्टॉल अवरुद्ध)।',
      });
    } else if (skipMandatory) {
      checks.push({
        id: 'sandbox_functional',
        name: 'Synthetic Functional Tests',
        mandatory: true,
        status: 'skipped',
        detail: 'ज़रूरी टेस्ट छोड़ा गया — अधूरे टेस्ट पर इंस्टॉल अवरुद्ध रहता है।',
      });
    } else if (testCases.length === 0) {
      checks.push({
        id: 'sandbox_functional',
        name: 'Synthetic Functional Tests',
        mandatory: true,
        status: 'failed',
        detail: 'कम से कम 1 नकली टेस्ट केस अनिवार्य है।',
      });
    } else {
      const execRes = await this._runner.runCandidate({
        code: codeStr,
        cases: testCases,
        timeoutMs,
        fixtures,
      });
      timedOut = Boolean(execRes.timedOut);
      sandboxMeta = {
        isolated: Boolean(execRes.isolated),
        envKeysCount: execRes.envKeysCount ?? null,
        networkDisabled: Boolean(execRes.networkDisabled),
      };

      if (!execRes.ok) {
        checks.push({
          id: 'sandbox_functional',
          name: 'Synthetic Functional Tests',
          mandatory: true,
          status: 'failed',
          detail: sanitizeLine(execRes.error || execRes.errorCode || 'Sandbox execution failed.', 160),
        });
      } else {
        for (const r of execRes.results) {
          checks.push({
            id: `case_${sanitizeLine(r.name, 40)}`,
            name: `Case: ${sanitizeLine(r.name, 60)}`,
            mandatory: true,
            status: r.passed ? 'passed' : 'failed',
            detail: r.passed
              ? `PASS (${r.durationMs} ms)`
              : sanitizeLine(r.error || r.errorCode || 'Assertion mismatch.', 160),
          });
        }
      }
    }

    // Mandatory Check 4: Live/Private Files Untouched Sentinel Check
    let privateUntouched = true;
    for (const [p, beforeHash] of sentinelBefore.entries()) {
      try {
        if (!fs.existsSync(p) || sha256(fs.readFileSync(p)) !== beforeHash) {
          privateUntouched = false;
        }
      } catch {
        privateUntouched = false;
      }
    }
    checks.push({
      id: 'private_files_untouched',
      name: 'Live Profile & Private Files Untouched',
      mandatory: true,
      status: privateUntouched ? 'passed' : 'failed',
      detail: privateUntouched
        ? 'कोई भी निजी या लाइव प्रोफ़ाइल फ़ाइल नहीं बदली।'
        : 'चेतावनी: लाइव/निजी फ़ाइल में अनपेक्षित बदलाव पाया गया!',
    });

    const mandatoryChecks = checks.filter((c) => c.mandatory);
    const passed = mandatoryChecks.filter((c) => c.status === 'passed').length;
    const failed = mandatoryChecks.filter((c) => c.status === 'failed').length;
    const skipped = mandatoryChecks.filter((c) => c.status === 'skipped').length;
    const blocked = mandatoryChecks.filter((c) => c.status === 'blocked').length;

    const report = {
      id: `tst_${crypto.randomBytes(5).toString('hex')}`,
      candidateName: safeName,
      codeSha256: sha256(Buffer.from(codeStr, 'utf8')).slice(0, 16),
      sandboxAvailable: Boolean(avail.available),
      isolated: sandboxMeta.isolated,
      networkDisabled: sandboxMeta.networkDisabled,
      timedOut,
      mandatoryTotal: mandatoryChecks.length,
      passed,
      failed,
      skipped,
      blocked,
      checks,
      createdAt: this._clock(),
    };

    const gate = evaluateInstallGate(report);
    report.canInstall = gate.canInstall;
    report.gateReasonCode = gate.reasonCode;
    report.gateMessageHi = gate.messageHi;

    this._reports.push(report);
    if (this._reports.length > MAX_REPORTS) {
      this._reports.splice(0, this._reports.length - MAX_REPORTS);
    }
    this._persist();
    this._emit({ type: 'report', report });

    if (this._actionHistory) {
      this._actionHistory.recordInstant({
        kind: 'sandbox_test',
        title: `Sandbox Test: ${safeName}`,
        status: report.canInstall ? 'completed' : 'blocked',
        alreadySent: false,
        summaryHi: `${passed}/${mandatoryChecks.length} ज़रूरी टेस्ट पास · ${report.canInstall ? 'इंस्टॉल योग्य' : 'इंस्टॉल अवरुद्ध'}।`,
      });
    }

    return report;
  }

  /**
   * Built-in owner demo: runs either a safe synthetic tool (passes) or an unsafe escape demo (blocked).
   */
  async runSelfCheckDemo(mode = 'safe') {
    if (mode === 'unsafe') {
      return this.runSuite({
        candidateName: 'unsafe-network-escape-demo',
        code: 'const fs = require("fs"); module.exports = () => fs.readFileSync("C:\\\\Windows\\\\win.ini", "utf8");',
        cases: [{ name: 'Attempt outside-sandbox read', input: 'test', expected: 'ok' }],
        timeoutMs: 1500,
      });
    }
    return this.runSuite({
      candidateName: 'synthetic-unit-converter-demo',
      code: 'module.exports = (n) => ({ km: Number((Number(n) * 1.60934).toFixed(2)), unit: "km" });',
      cases: [
        { name: '10 miles to km', input: 10, expected: { km: 16.09, unit: 'km' } },
        { name: '0 miles to km', input: 0, expected: { km: 0, unit: 'km' } },
      ],
      timeoutMs: 1500,
    });
  }

  getSnapshot({ limit = 25 } = {}) {
    if (!this._isAuthorized()) {
      return {
        authorized: false,
        availability: { available: false, reasonCode: 'unauthorized', reasonHi: 'Jasmine अनलॉक करें।' },
        total: 0,
        passedSuites: 0,
        blockedSuites: 0,
        reports: [],
      };
    }
    const max = Math.max(1, Math.min(MAX_REPORTS, Number(limit) || 25));
    return {
      authorized: true,
      availability: this.getAvailability(),
      total: this._reports.length,
      passedSuites: this._reports.filter((r) => r.canInstall).length,
      blockedSuites: this._reports.filter((r) => !r.canInstall).length,
      reports: this._reports.slice(-max).reverse(),
    };
  }

  clearReports() {
    if (!this._isAuthorized()) return { ok: false, reason: 'unauthorized' };
    this._reports = [];
    this._persist();
    this._emit({ type: 'cleared' });
    return { ok: true };
  }

  dispose() {
    this._listeners.clear();
  }
}

module.exports = {
  AutomaticTestService,
  evaluateInstallGate,
};
