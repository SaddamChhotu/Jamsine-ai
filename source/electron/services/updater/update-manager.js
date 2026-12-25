'use strict';

/**
 * #19 Update Manager
 *
 * Transparent, fail-closed update inspection and verification manager:
 *   - Keeps Project Test Copy and Installed Desktop Copy strictly separate,
 *     reading real versions & SHA-256 hashes directly from each `resources/app.asar` on disk.
 *   - Shows changed features, previous version, verification status, and exact rollback path.
 *   - Blocks installation on wrong/corrupt/mismatched package OR incomplete verification
 *     OR missing explicit owner approval for Installed Desktop.
 *   - Always re-reads the REAL version directly from disk after any update (never stale cache).
 */

const fs = require('node:fs');
let rawFs = fs;
try {
  if (process.versions?.electron) rawFs = require('original-fs');
} catch {
  rawFs = fs;
}
const path = require('node:path');
const crypto = require('node:crypto');
const JSZip = require('jszip');
const { parseSemver, compareSemver } = require('../local-updater');
const { redactSecrets } = require('../memory/secrets');

const SHA256_RE = /^[a-f0-9]{64}$/;
const HOST_PATH_RE = /(?:[A-Za-z]:\\(?:Users|Documents and Settings)\\[^\\\s"'`<>|]+(?:\\[^\s"'`<>|]*)?|\/(?:Users|home)\/[^/\s"'`<>|]+(?:\/[^\s"'`<>|]*)?)/g;

const RELEASE_CATALOG = Object.freeze({
  '3.3.0': {
    previous: '3.2.0',
    titleHi: 'Jasmine अपनी क्षमताएँ बताए (#53 Live Capability Registry + #13 Feature Manager)',
    changes: ['Live read-only capability registry', 'Feature Manager isolated Tray window', 'Live Python skill revocation sync'],
  },
  '3.4.0': {
    previous: '3.3.0',
    titleHi: 'आप तय करें क्या साझा हो (#6 Permission Manager + #5 Privacy Shield)',
    changes: ['4 non-overlapping permission scopes', 'Project/Lock auto-revocation', 'Privacy Shield secret redaction & Pre-Send Preview'],
  },
  '3.5.0': {
    previous: '3.4.0',
    titleHi: 'काम रोकें और हिसाब देखें (#20 Emergency Stop + #16 Action History)',
    changes: ['Monotonic stopEpoch queue gate', 'Multi-lane parallel Emergency Stop + Python /beta/emergency-stop', 'Honest sanitized Action History'],
  },
  '3.6.0': {
    previous: '3.5.0',
    titleHi: 'पहले देखें, फिर बदलें (#51 Preview Mode + #17 Universal Undo)',
    changes: ['Pre-change files, destination & irreversible warnings', 'Hash-verified Universal Undo protecting owner later edits', 'Studio & Document Tools integration'],
  },
  '3.7.0': {
    previous: '3.6.0',
    titleHi: 'अलग माहौल में टेस्ट करें (#18 Sandbox / Test Mode + #10 Automatic Testing)',
    changes: ['Isolated zero-env, no-network child-process sandbox', 'Mandatory test install gate blocking skipped/failed runs', 'Synthetic demo self-checks'],
  },
  '3.8.0': {
    previous: '3.7.0',
    titleHi: 'हर अपडेट पहचानें (#19 Update Manager)',
    changes: ['Real disk inspection separating Project Test vs Installed Desktop', 'Changed features, previous version, test status & rollback path view', 'Fail-closed package verification & post-update real version re-read'],
  },
  '3.9.0': {
    previous: '3.8.0',
    titleHi: 'अपने टूल एक जगह रखें (#42 Tool Manager + #50 Personal Plugin Store)',
    changes: ['Local plugin catalog and custom skills', 'Sandbox checks and one-time install approval', 'Duplicate protection and live disable controls'],
  },
  '3.10.0': {
    previous: '3.9.0',
    titleHi: 'मौजूदा टूल का दोबारा उपयोग (#27 Skill Builder + #48 Smart Tool Selection)',
    changes: ['Find installed tools in Hindi, Hinglish and English', 'Preview and save local text skills', 'Prevent duplicate operations and recheck every step'],
  },
  '3.11.0': {
    previous: '3.10.0',
    titleHi: 'Gemini खर्च और मॉडल चयन (#14 API Cost Manager + #21 Smart Model Router)',
    changes: ['Track estimated Gemini usage and limit daily spend', 'Run time, date and simple maths locally', 'Optional Flash Lite routing for short text'],
  },
  '3.12.0': {
    previous: '3.11.0',
    titleHi: 'फोटो टूल बनाना और जाँचना (#43 AI Tool Builder)',
    changes: ['Prepare a local JPEG batch tool by voice or on Desktop', 'Check sample output before approving the exact package', 'Create new copies only in a separate chosen folder'],
  },
  '3.13.0': {
    previous: '3.12.0',
    titleHi: 'टूल की ज़रूरतें और सेहत (#47 और #49)',
    changes: ['Inspect local runtime and versions before installation', 'Check sample health and isolate failed tools', 'Keep unrelated tools and Voice available'],
  },
  '3.14.0': {
    previous: '3.13.0',
    titleHi: 'टूल अपडेट और सुरक्षित वापसी (#52 और #11)',
    changes: ['Compare local updates and permissions before applying', 'Test each proposed tool in the sandbox', 'Restore the verified version without changing saved output'],
  },
  '3.15.0': {
    previous: '3.14.0',
    titleHi: 'कंप्यूटर पर कई कदम पूरे करना (#41)',
    changes: ['Check the focused window and Explorer selection before acting', 'Stop on Esc or mouse takeover', 'Flag incomplete actions when the screen cannot confirm the result'],
  },
  '3.16.0': {
    previous: '3.15.0',
    titleHi: 'काम बाँटना और परिणाम जाँचना (#24 और #25)',
    changes: ['Open Task Planner from the chat + menu', 'Compare expected names with selected files or a checklist offline', 'Separate missing results and uncertain claims from confirmed evidence'],
  },
  '3.17.0': {
    previous: '3.16.0',
    titleHi: 'काम की वापसी और वर्कफ़्लो (#15 और #45)',
    changes: ['Save ordered steps from Task Planner in this chat', 'Record local notes, selected file checks and manual confirmations', 'Resume at the first unfinished step and review interrupted work before continuing'],
  },
  '3.18.0': {
    previous: '3.17.0',
    titleHi: 'करके सिखाएँ (#46)',
    changes: ['Record reading preferences or selected app window layouts', 'Review the approved steps before saving or replaying', 'Stop on a changed screen or private window'],
  },
  '3.19.0': {
    previous: '3.18.0',
    titleHi: 'इस PC पर निजी काम (#54)',
    changes: ['Open Local AI from My PC or the plus menu', 'Choose an installed local model within the memory budget', 'Split steps or draft a name counter offline'],
  },
  '3.20.0': {
    previous: '3.19.0',
    titleHi: 'ऑफलाइन वॉइस और निजी शब्दकोश (#33 और #29)',
    changes: ['Use local commands by text or microphone', 'Review the offline transcript before running a command', 'Save names and command aliases in the encrypted dictionary'],
  },
});

function sanitizeText(raw, maxLen = 180) {
  if (raw === null || raw === undefined) return '';
  let text = String(raw).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  try { text = redactSecrets(text).text; } catch {}
  text = text.replace(HOST_PATH_RE, '[redacted local_path]');
  return text.length > maxLen ? `${text.slice(0, maxLen - 1).trimEnd()}…` : text;
}

function sha256FileSync(filePath) {
  const hash = crypto.createHash('sha256');
  const buf = rawFs.readFileSync(filePath);
  hash.update(buf);
  return { sha256: hash.digest('hex').toLowerCase(), sizeBytes: buf.length };
}

/**
 * Read real app version & SHA-256 directly from a packaged `app.asar` file on disk
 * (never trusting stale Electron app.getVersion() cache or DisplayVersion registry).
 */
function inspectAsarCopy(asarPath, label = 'copy') {
  const base = {
    label,
    exists: false,
    version: 'unknown',
    name: '',
    sha256: '',
    shortHash: '',
    sizeBytes: 0,
    error: '',
  };
  if (!asarPath) return { ...base, error: 'path_not_configured' };
  try {
    if (!rawFs.existsSync(asarPath)) return { ...base, error: 'not_found' };
    const st = rawFs.lstatSync(asarPath);
    if (st.isSymbolicLink() || !st.isFile()) return { ...base, error: 'unsafe_file' };
    const buf = rawFs.readFileSync(asarPath);
    const digest = crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
    if (buf.length < 24) {
      return { ...base, exists: true, sha256: digest, shortHash: digest.slice(0, 8), sizeBytes: buf.length, error: 'corrupt_asar_header' };
    }
    const headerSize = buf.readUInt32LE(4);
    const jsonLen = buf.readUInt32LE(12);
    if (16 + jsonLen > buf.length || headerSize < 8) {
      return { ...base, exists: true, sha256: digest, shortHash: digest.slice(0, 8), sizeBytes: buf.length, error: 'invalid_asar_layout' };
    }
    const header = JSON.parse(buf.subarray(16, 16 + jsonLen).toString('utf8'));
    const pkgEntry = header?.files?.['package.json'];
    if (!pkgEntry || !Number.isFinite(Number(pkgEntry.offset)) || !Number.isFinite(Number(pkgEntry.size))) {
      return { ...base, exists: true, sha256: digest, shortHash: digest.slice(0, 8), sizeBytes: buf.length, error: 'missing_package_json' };
    }
    const start = 8 + headerSize + Number(pkgEntry.offset);
    const end = start + Number(pkgEntry.size);
    if (end > buf.length) {
      return { ...base, exists: true, sha256: digest, shortHash: digest.slice(0, 8), sizeBytes: buf.length, error: 'truncated_package_json' };
    }
    const pkg = JSON.parse(buf.subarray(start, end).toString('utf8'));
    const ver = parseSemver(pkg?.version) ? String(pkg.version).trim() : 'unknown';
    return {
      label,
      exists: true,
      version: ver,
      name: sanitizeText(pkg?.name || '', 48),
      sha256: digest,
      shortHash: digest.slice(0, 8),
      sizeBytes: buf.length,
      error: ver === 'unknown' ? 'invalid_semver' : '',
    };
  } catch (err) {
    return { ...base, error: sanitizeText(err?.code || err?.message || 'inspect_failed', 80) };
  }
}

function getReleaseDetails(version) {
  const clean = String(version || '').trim();
  if (Object.prototype.hasOwnProperty.call(RELEASE_CATALOG, clean)) {
    return { version: clean, ...RELEASE_CATALOG[clean] };
  }
  return {
    version: clean || 'unknown',
    previous: 'unknown',
    titleHi: clean ? `Jasmine AI v${clean}` : 'अज्ञात वर्ज़न',
    changes: [],
  };
}

class UpdateManagerService {
  constructor({
    projectDir = '',
    installedDir = '',
    releasesDir = '',
    backupsDir = '',
    getRunningVersion = () => 'unknown',
    isSignedIn = () => true,
    isLocked = () => false,
    clock = () => Date.now(),
    actionHistory = null,
    logger = null,
  } = {}) {
    this._projectDir = projectDir || '';
    this._installedDir = installedDir || '';
    this._releasesDir = releasesDir || '';
    this._backupsDir = backupsDir || '';
    this._getRunningVersion = getRunningVersion;
    this._isSignedIn = isSignedIn;
    this._isLocked = isLocked;
    this._clock = clock;
    this._actionHistory = actionHistory || null;
    this._logger = logger || null;
    this._listeners = new Set();
    this._lastVerification = null;
  }

  _isAuthorized() {
    try { return Boolean(this._isSignedIn?.()) && !Boolean(this._isLocked?.()); }
    catch { return false; }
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

  /**
   * Read real disk versions & hashes of BOTH Project Test Copy and Installed Desktop Copy.
   */
  inspectCopies() {
    const projectAsar = this._projectDir ? path.join(this._projectDir, 'resources', 'app.asar') : '';
    const installedAsar = this._installedDir ? path.join(this._installedDir, 'resources', 'app.asar') : '';
    const projectCopy = inspectAsarCopy(projectAsar, 'project_test');
    const installedCopy = inspectAsarCopy(installedAsar, 'installed_desktop');
    const inSync = Boolean(
      projectCopy.exists &&
      installedCopy.exists &&
      projectCopy.sha256 &&
      projectCopy.sha256 === installedCopy.sha256,
    );
    const sameLocation = Boolean(
      this._projectDir && this._installedDir &&
      path.resolve(this._projectDir).toLowerCase() === path.resolve(this._installedDir).toLowerCase(),
    );
    return {
      separated: !sameLocation,
      inSync,
      projectCopy,
      installedCopy,
      checkedAt: this._clock(),
    };
  }

  /**
   * Re-read actual disk version of a target copy after an update (never trusting stale memory cache).
   */
  reReadRealVersion(target = 'installed_desktop', expectedVersion = '') {
    const asarPath = target === 'project_test'
      ? (this._projectDir ? path.join(this._projectDir, 'resources', 'app.asar') : '')
      : (this._installedDir ? path.join(this._installedDir, 'resources', 'app.asar') : '');
    const inspected = inspectAsarCopy(asarPath, target);
    const matchesExpected = expectedVersion
      ? (inspected.exists && inspected.version === String(expectedVersion).trim())
      : (inspected.exists && inspected.version !== 'unknown');
    return {
      ok: inspected.exists && inspected.version !== 'unknown',
      target,
      actualVersion: inspected.version,
      expectedVersion: String(expectedVersion || '').trim(),
      matchesExpected,
      shortHash: inspected.shortHash,
      sha256: inspected.sha256,
      error: inspected.error,
      checkedAt: this._clock(),
    };
  }

  /**
   * List local rollback backup folders safely (sanitized names only — never raw user paths).
   */
  listRollbackPoints() {
    const points = [];
    if (this._backupsDir && fs.existsSync(this._backupsDir)) {
      try {
        const dirs = fs.readdirSync(this._backupsDir, { withFileTypes: true })
          .filter((d) => d.isDirectory() && /^patch-/i.test(d.name))
          .map((d) => {
            const full = path.join(this._backupsDir, d.name);
            let mtimeMs = 0;
            let hasAsar = false;
            try {
              mtimeMs = fs.statSync(full).mtimeMs;
              hasAsar = fs.existsSync(path.join(full, 'app.asar')) || fs.existsSync(path.join(full, 'resources', 'app.asar'));
            } catch {}
            return {
              id: sanitizeText(d.name, 48),
              kind: 'local_patch_backup',
              mtimeMs,
              hasAsar,
            };
          })
          .sort((a, b) => b.mtimeMs - a.mtimeMs)
          .slice(0, 8);
        points.push(...dirs);
      } catch {}
    }
    return {
      available: points.length > 0,
      count: points.length,
      latest: points[0] || null,
      points,
      rollbackHintHi: points.length > 0
        ? `वापसी का रास्ता उपलब्ध: ${points[0].id} (${points.length} बैकअप फ़ोल्डर सुरक्षित)।`
        : 'कोई स्थानीय पैच रोलबैक बैकअप अभी नहीं मिला।',
    };
  }

  /**
   * Inspect latest local release feed manifest (`latest.json`) if present.
   */
  inspectLocalFeed() {
    if (!this._releasesDir) return { available: false, manifest: null };
    const manifestPath = path.join(this._releasesDir, 'latest.json');
    try {
      if (!fs.existsSync(manifestPath)) return { available: false, manifest: null };
      const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const ver = parseSemver(raw?.version) ? String(raw.version).trim() : '';
      const fileName = sanitizeText(raw?.patchFile || raw?.file || (ver ? `jasmine-patch-${ver}.zip` : ''), 96);
      const patchPath = fileName ? path.join(this._releasesDir, path.basename(fileName)) : '';
      return {
        available: Boolean(ver),
        version: ver,
        sha256: String(raw?.sha256 || raw?.patchSha256 || '').trim().toLowerCase(),
        patchFile: path.basename(fileName || ''),
        patchExists: Boolean(patchPath && fs.existsSync(patchPath)),
        patchPath,
        notes: sanitizeText(raw?.notes || '', 220),
      };
    } catch {
      return { available: false, manifest: null };
    }
  }

  /**
   * Strict Fail-Closed Candidate Package Verification & Install Gate:
   * Rejects wrong/corrupt/mismatched package, incomplete tests, or unapproved Installed Desktop install.
   */
  async verifyCandidatePackage({
    version = '',
    expectedSha256 = '',
    packagePath = '',
    targetCopy = 'installed_desktop',
    verification = null, // { passed: true, total: N, failed: 0, skipped: 0 }
    ownerApproved = false,
    requireNewerOrEqual = false,
  } = {}) {
    if (!this._isAuthorized()) {
      return {
        canInstall: false,
        reasonCode: 'unauthorized',
        messageHi: 'अपडेट सत्यापन के लिए Jasmine अनलॉक और साइन-इन होना चाहिए।',
        checks: [],
      };
    }

    const checks = [];
    const cleanVer = String(version || '').trim();
    const cleanExpectedSha = String(expectedSha256 || '').trim().toLowerCase();

    // 1) Semver validity
    const semverOk = Boolean(parseSemver(cleanVer));
    checks.push({
      id: 'semver',
      name: 'Valid Release Version',
      passed: semverOk,
      detail: semverOk ? `v${cleanVer}` : 'अवैध वर्ज़न प्रारूप।',
    });

    // 2) Expected SHA-256 present
    const shaFormatOk = SHA256_RE.test(cleanExpectedSha);
    checks.push({
      id: 'checksum_declared',
      name: 'Expected SHA-256 Declared',
      passed: shaFormatOk,
      detail: shaFormatOk ? cleanExpectedSha.slice(0, 12) : 'पैकेज का SHA-256 घोषित नहीं है।',
    });

    // 3) Package file exists, regular file, SHA-256 matches, and valid ZIP contents
    let pkgExists = false;
    let checksumMatches = false;
    let contentsValid = false;
    let actualSha = '';
    let contentsDetail = 'पैकेज फ़ाइल उपलब्ध नहीं है।';

    if (packagePath && rawFs.existsSync(packagePath) && !rawFs.lstatSync(packagePath).isSymbolicLink()) {
      pkgExists = true;
      try {
        const info = sha256FileSync(packagePath);
        actualSha = info.sha256;
        checksumMatches = shaFormatOk && actualSha === cleanExpectedSha;
        const zip = await JSZip.loadAsync(rawFs.readFileSync(packagePath));
        const names = Object.keys(zip.files);
        const hasPayload = names.some((n) => /(?:^|\/)(?:app\.asar|delta\.json|manifest\.json)$/i.test(n));
        contentsValid = hasPayload;
        contentsDetail = hasPayload
          ? `वैध पैकेज (${names.length} प्रविष्टियाँ)`
          : 'गलत पैकेज: आवश्यक app.asar या delta.json सामग्री नहीं मिली।';
      } catch {
        contentsValid = false;
        contentsDetail = 'पैकेज फ़ाइल खराब (corrupt ZIP) है।';
      }
    }

    checks.push({
      id: 'package_exists',
      name: 'Package Archive Present',
      passed: pkgExists,
      detail: pkgExists ? path.basename(packagePath) : 'पैकेज फ़ाइल नहीं मिली।',
    });
    checks.push({
      id: 'package_checksum',
      name: 'SHA-256 Checksum Match',
      passed: checksumMatches,
      detail: checksumMatches ? `MATCH (${actualSha.slice(0, 12)})` : 'चेकसम मेल नहीं खाया — गलत या बदला हुआ पैकेज अवरुद्ध।',
    });
    checks.push({
      id: 'package_contents',
      name: 'Authentic Package Structure',
      passed: contentsValid,
      detail: contentsDetail,
    });

    // 4) Mandatory test verification MUST be complete (no skipped / failed / missing)
    const verObj = verification && typeof verification === 'object' ? verification : null;
    const testsComplete = Boolean(
      verObj &&
      verObj.passed === true &&
      (Number(verObj.total) || 0) > 0 &&
      (Number(verObj.failed) || 0) === 0 &&
      (Number(verObj.skipped) || 0) === 0,
    );
    checks.push({
      id: 'tests_complete',
      name: 'Automated Verification Complete',
      passed: testsComplete,
      detail: testsComplete
        ? `${verObj.total}/${verObj.total} जाँचें पास (0 fail, 0 skipped)`
        : 'अधूरी या विफल जाँच — सभी अनिवार्य टेस्ट पूरे होने तक इंस्टॉल अवरुद्ध।',
    });

    // 5) Version regression check if requested
    const copies = this.inspectCopies();
    let versionOrderOk = true;
    if (requireNewerOrEqual && semverOk && copies.installedCopy.exists && parseSemver(copies.installedCopy.version)) {
      versionOrderOk = compareSemver(cleanVer, copies.installedCopy.version) >= 0;
    }
    checks.push({
      id: 'version_order',
      name: 'No Accidental Downgrade',
      passed: versionOrderOk,
      detail: versionOrderOk ? 'वर्ज़न क्रम सुरक्षित है।' : 'पुराना वर्ज़न (downgrade) अवरुद्ध किया गया।',
    });

    // 6) Explicit owner approval for Installed Desktop
    const approvalOk = targetCopy !== 'installed_desktop' || ownerApproved === true;
    checks.push({
      id: 'owner_approval',
      name: 'Explicit Owner Approval (Stage 2)',
      passed: approvalOk,
      detail: approvalOk ? 'मालिक की अनुमति प्राप्त।' : 'Installed Desktop अपडेट से पहले मालिक की स्पष्ट अनुमति ज़रूरी है।',
    });

    const firstFail = checks.find((c) => !c.passed);
    const canInstall = !firstFail;
    const result = {
      canInstall,
      reasonCode: firstFail ? firstFail.id : 'verified_ready',
      messageHi: firstFail
        ? `इंस्टॉल अवरुद्ध (${firstFail.name}): ${firstFail.detail}`
        : `पैकेज v${cleanVer} पूरी तरह सत्यापित है — सुरक्षित अपडेट के लिए तैयार।`,
      version: cleanVer,
      targetCopy,
      actualSha256: actualSha,
      checks,
      checkedAt: this._clock(),
    };

    this._lastVerification = result;
    this._emit({ type: 'verified', result });

    if (this._actionHistory) {
      this._actionHistory.recordInstant({
        kind: 'update_verify',
        title: `Update Check: v${cleanVer || 'unknown'}`,
        status: canInstall ? 'completed' : 'blocked',
        alreadySent: false,
        summaryHi: result.messageHi,
      });
    }

    return result;
  }

  getSnapshot() {
    if (!this._isAuthorized()) {
      return {
        authorized: false,
        runningVersion: 'unknown',
        copies: null,
        release: null,
        rollback: null,
        feed: null,
        lastVerification: null,
      };
    }
    const copies = this.inspectCopies();
    const runningVer = String(this._getRunningVersion?.() || copies.projectCopy.version || 'unknown');
    const primaryVer = copies.projectCopy.exists && copies.projectCopy.version !== 'unknown'
      ? copies.projectCopy.version
      : runningVer;
    return {
      authorized: true,
      runningVersion: runningVer,
      copies,
      release: getReleaseDetails(primaryVer),
      installedRelease: copies.installedCopy.exists ? getReleaseDetails(copies.installedCopy.version) : null,
      rollback: this.listRollbackPoints(),
      feed: this.inspectLocalFeed(),
      lastVerification: this._lastVerification,
      checkedAt: this._clock(),
    };
  }

  dispose() {
    this._listeners.clear();
  }
}

module.exports = {
  UpdateManagerService,
  inspectAsarCopy,
  getReleaseDetails,
  RELEASE_CATALOG,
};
