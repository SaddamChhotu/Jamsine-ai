'use strict';

/**
 * #6 Permission Manager
 *
 * Enforces four separate, non-overlapping permission scopes:
 *   - `read`        (reading local files/folders/logs)
 *   - `save`        (writing/saving files/backups/changes)
 *   - `send_online` (sending content to Gemini / web / external provider)
 *   - `install`     (installing skills, plugins, or updates — ALWAYS explicit owner approval)
 *
 * Hard Guarantees:
 *   - Approving one scope NEVER grants another scope.
 *   - Grants are strictly bound to `(accountId, projectId, sessionEpoch, scope, resource)`.
 *   - Project change immediately revokes prior project grants & bumps sessionEpoch.
 *   - Lock (FaceLock / OS lock), suspend, sign-out, or account switch immediately revokes ALL grants.
 *   - Only trusted Desktop owner confirmation (`approvedBy === 'owner_desktop'`) can create a grant.
 *     Model text, documents, web pages, and mobile requests can NEVER self-grant.
 *   - Silence, timeout, or cancellation is NEVER treated as approval.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCOPES = Object.freeze(['read', 'save', 'send_online', 'install']);
const SCOPE_SET = new Set(SCOPES);

const POLICY_VALUES = Object.freeze({
  read: ['ask', 'session'],
  save: ['ask', 'session'],
  send_online: ['always_preview', 'preview_if_sensitive', 'allow_clean'],
  install: ['always_ask'], // Install can never be relaxed to auto-allow!
});

const DEFAULT_POLICY = Object.freeze({
  read: 'session',
  save: 'ask',
  send_online: 'preview_if_sensitive',
  install: 'always_ask',
});

const DEFAULT_GRANT_TTL_MS = 30 * 60 * 1000; // 30 minutes max for session grants
const MAX_ACTIVE_GRANTS = 64;
const MAX_HISTORY_ENTRIES = 50;
const POLICY_FILENAME = 'permission-policy.json';

function cleanStr(val, maxLen = 120) {
  return String(val ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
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

function normalizeResource(resource) {
  const raw = cleanStr(resource || '*', 180);
  if (!raw) return '*';
  return raw;
}

class PermissionManager {
  constructor({
    userDataDir = '',
    isSignedIn = () => true,
    isLocked = () => false,
    getAccountId = () => 'local',
    getProjectId = () => '',
    clock = () => Date.now(),
    logger = null,
  } = {}) {
    this._userDataDir = userDataDir || '';
    this._policyPath = userDataDir ? path.join(userDataDir, POLICY_FILENAME) : '';
    this._isSignedIn = isSignedIn;
    this._isLocked = isLocked;
    this._getAccountId = getAccountId;
    this._getProjectId = getProjectId;
    this._clock = clock;
    this._logger = logger || null;

    this._epoch = 1;
    this._currentProjectId = cleanStr(this._safeProjectId(), 80);
    this._currentAccountId = cleanStr(this._safeAccountId(), 80);
    this._grants = new Map();
    this._history = [];
    this._listeners = new Set();
    this._policy = this._loadPolicy();
  }

  get epoch() {
    return this._epoch;
  }

  _safeProjectId() {
    try { return cleanStr(this._getProjectId?.() || '', 80); } catch { return ''; }
  }

  _safeAccountId() {
    try { return cleanStr(this._getAccountId?.() || 'local', 80) || 'local'; } catch { return 'local'; }
  }

  _isAuthorizedContext() {
    try {
      return Boolean(this._isSignedIn?.()) && !Boolean(this._isLocked?.());
    } catch {
      return false;
    }
  }

  _loadPolicy() {
    const out = { ...DEFAULT_POLICY };
    if (!this._policyPath) return out;
    try {
      if (!fs.existsSync(this._policyPath)) return out;
      const parsed = JSON.parse(fs.readFileSync(this._policyPath, 'utf8'));
      for (const scope of SCOPES) {
        const val = parsed?.policy?.[scope];
        if (typeof val === 'string' && POLICY_VALUES[scope].includes(val)) {
          out[scope] = val;
        }
      }
    } catch {}
    return out;
  }

  _savePolicy() {
    if (!this._policyPath) return { ok: true };
    try {
      writeAtomic(this._policyPath, JSON.stringify({
        version: 1,
        updatedAt: this._clock(),
        policy: this._policy,
      }, null, 2));
      return { ok: true };
    } catch (err) {
      this._logger?.warn?.('[Permissions] Could not save policy:', err?.code || err?.message);
      return { ok: false, error: 'Could not save permission policy.' };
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

  listenerCount() {
    return this._listeners.size;
  }

  _record(entry) {
    this._history.push({
      at: this._clock(),
      ...entry,
    });
    if (this._history.length > MAX_HISTORY_ENTRIES) {
      this._history.splice(0, this._history.length - MAX_HISTORY_ENTRIES);
    }
  }

  _pruneExpired() {
    const now = this._clock();
    let removed = 0;
    for (const [id, g] of this._grants.entries()) {
      if (g.expiresAt && now > g.expiresAt) {
        this._grants.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  /**
   * Synchronize context (account/project/lock). Any drift immediately invalidates prior grants!
   */
  _syncContext() {
    this._pruneExpired();
    if (!this._isAuthorizedContext()) {
      if (this._grants.size > 0) this.revokeAll('unauthorized_context');
      return false;
    }
    const acct = this._safeAccountId();
    if (acct !== this._currentAccountId) {
      this._currentAccountId = acct;
      this.revokeAll('account_changed');
    }
    const proj = this._safeProjectId();
    if (proj !== this._currentProjectId) {
      const prev = this._currentProjectId;
      this._currentProjectId = proj;
      this.revokeProjectGrants(prev, 'project_changed');
    }
    return true;
  }

  getPolicy() {
    return { ...this._policy };
  }

  setPolicy(scope, value, { source = 'desktop' } = {}) {
    if (source !== 'desktop') {
      return { ok: false, code: 'desktop_only', error: 'Permission policies can only be changed on Desktop.' };
    }
    if (!this._isAuthorizedContext()) {
      return { ok: false, code: 'unauthorized', error: 'Unlock and sign in on Desktop to update permissions.' };
    }
    if (!SCOPE_SET.has(scope)) {
      return { ok: false, code: 'invalid_scope', error: 'Unknown permission scope.' };
    }
    if (!POLICY_VALUES[scope].includes(value)) {
      return {
        ok: false,
        code: 'invalid_policy_value',
        error: scope === 'install'
          ? 'Install permission always requires explicit owner confirmation.'
          : `Unsupported policy value for ${scope}.`,
      };
    }
    const prev = this._policy[scope];
    this._policy[scope] = value;
    const saved = this._savePolicy();
    if (!saved.ok) {
      this._policy[scope] = prev;
      return { ok: false, code: 'write_failed', error: saved.error };
    }
    this._record({ event: 'policy_changed', scope, value });
    this._emit({ type: 'policy_changed', scope, value, epoch: this._epoch });
    return { ok: true, policy: this.getPolicy() };
  }

  /**
   * Explicitly grant a single scope after trusted owner Desktop confirmation.
   * NEVER accepts non-desktop callers or unverified sources.
   */
  grant({
    scope,
    resource = '*',
    mode = 'once',
    ttlMs = DEFAULT_GRANT_TTL_MS,
    approvedBy = '',
    device = 'desktop',
    summary = '',
    projectId = undefined,
  } = {}) {
    if (device !== 'desktop' || approvedBy !== 'owner_desktop') {
      return { ok: false, code: 'desktop_owner_required', error: 'Explicit desktop owner confirmation is required.' };
    }
    if (!this._syncContext()) {
      return { ok: false, code: 'unauthorized', error: 'Cannot grant permission while locked or signed out.' };
    }
    if (!SCOPE_SET.has(scope)) {
      return { ok: false, code: 'invalid_scope', error: 'Unknown permission scope.' };
    }
    // `install` grants are strictly one-time (`once`) and never session-wide!
    const effectiveMode = scope === 'install' ? 'once' : (mode === 'session' ? 'session' : 'once');
    const now = this._clock();
    const boundedTtl = Math.max(1000, Math.min(Number(ttlMs) || DEFAULT_GRANT_TTL_MS, DEFAULT_GRANT_TTL_MS));
    const boundProject = projectId !== undefined ? cleanStr(projectId, 80) : this._currentProjectId;

    if (this._grants.size >= MAX_ACTIVE_GRANTS) {
      const oldestKey = this._grants.keys().next().value;
      if (oldestKey) this._grants.delete(oldestKey);
    }

    const id = `gr_${crypto.randomBytes(6).toString('hex')}`;
    const record = {
      id,
      scope,
      resource: normalizeResource(resource),
      mode: effectiveMode,
      projectId: boundProject,
      accountId: this._currentAccountId,
      epoch: this._epoch,
      grantedAt: now,
      expiresAt: now + boundedTtl,
      summary: cleanStr(summary || `${scope}:${normalizeResource(resource)}`, 120),
    };
    this._grants.set(id, record);
    this._record({ event: 'granted', id, scope, mode: effectiveMode, projectId: boundProject });
    this._emit({ type: 'granted', grant: { ...record }, epoch: this._epoch });
    return { ok: true, grant: { ...record } };
  }

  /**
   * Check whether a specific `(scope, resource, projectId)` currently has a valid,
   * unexpired, context-matching grant. Optionally consumes `once` grants atomically.
   */
  check({ scope, resource = '*', projectId = undefined, consume = false } = {}) {
    if (!SCOPE_SET.has(scope)) {
      return { allowed: false, reasonCode: 'invalid_scope' };
    }
    if (!this._syncContext()) {
      return {
        allowed: false,
        reasonCode: !Boolean(this._isSignedIn?.()) ? 'signed_out' : 'locked',
      };
    }
    const targetProject = projectId !== undefined ? cleanStr(projectId, 80) : this._currentProjectId;
    if (targetProject !== this._currentProjectId) {
      return { allowed: false, reasonCode: 'project_mismatch' };
    }
    const targetRes = normalizeResource(resource);
    const now = this._clock();

    for (const [id, g] of this._grants.entries()) {
      if (g.scope !== scope) continue;
      if (g.accountId !== this._currentAccountId) continue;
      if (g.projectId !== targetProject) continue;
      if (g.epoch !== this._epoch) continue;
      if (g.expiresAt && now > g.expiresAt) {
        this._grants.delete(id);
        continue;
      }
      const resourceMatches = g.resource === targetRes || (g.mode === 'session' && g.resource === '*');
      if (!resourceMatches) continue;
      if (consume && g.mode === 'once') {
        this._grants.delete(id);
        this._record({ event: 'consumed', id, scope, projectId: targetProject });
        this._emit({ type: 'consumed', id, scope, epoch: this._epoch });
      }
      return { allowed: true, reasonCode: 'granted', grantId: id, mode: g.mode };
    }
    return { allowed: false, reasonCode: 'approval_required', policy: this._policy[scope] };
  }

  onProjectChange(nextProjectId = '') {
    const cleanNext = cleanStr(nextProjectId, 80);
    const prev = this._currentProjectId;
    this._currentProjectId = cleanNext;
    if (prev !== cleanNext) {
      return this.revokeProjectGrants(prev, 'project_changed');
    }
    return 0;
  }

  revokeProjectGrants(previousProjectId = '', reason = 'project_changed') {
    const prev = cleanStr(previousProjectId, 80);
    let count = 0;
    for (const [id, g] of this._grants.entries()) {
      if (!prev || g.projectId === prev || g.projectId !== this._currentProjectId) {
        this._grants.delete(id);
        count += 1;
      }
    }
    this._epoch += 1;
    if (count > 0) {
      this._record({ event: 'revoked_project', reason: cleanStr(reason, 48), count });
    }
    this._emit({ type: 'revoked', reason: cleanStr(reason, 48), count, epoch: this._epoch });
    return count;
  }

  revokeGrant(grantId, { source = 'desktop' } = {}) {
    if (source !== 'desktop') return { ok: false, code: 'desktop_only' };
    const id = cleanStr(grantId, 48);
    const existed = this._grants.delete(id);
    if (existed) {
      this._record({ event: 'revoked_one', id });
      this._emit({ type: 'revoked_one', id, epoch: this._epoch });
    }
    return { ok: existed };
  }

  revokeAll(reason = 'manual') {
    const count = this._grants.size;
    this._grants.clear();
    this._epoch += 1;
    const cleanReason = cleanStr(reason, 48) || 'manual';
    if (['locked', 'os_lock', 'suspend', 'signed_out', 'account_changed'].includes(cleanReason)) {
      // Clear private session audit trail on lock / sign-out / account switch.
      this._history = [];
    } else if (count > 0) {
      this._record({ event: 'revoked_all', reason: cleanReason, count });
    }
    this._emit({ type: 'revoked_all', reason: cleanReason, count, epoch: this._epoch });
    return count;
  }

  getSnapshot() {
    this._syncContext();
    const authorized = this._isAuthorizedContext();
    if (!authorized) {
      return {
        authorized: false,
        epoch: this._epoch,
        policy: this.getPolicy(),
        activeGrants: [],
        recentEvents: [],
      };
    }
    return {
      authorized: true,
      epoch: this._epoch,
      projectId: this._currentProjectId,
      policy: this.getPolicy(),
      activeGrants: [...this._grants.values()].map((g) => ({
        id: g.id,
        scope: g.scope,
        resource: g.resource,
        mode: g.mode,
        projectId: g.projectId,
        grantedAt: g.grantedAt,
        expiresAt: g.expiresAt,
        summary: g.summary,
      })),
      recentEvents: this._history.slice(-12),
    };
  }

  dispose() {
    this._grants.clear();
    this._history = [];
    this._listeners.clear();
  }
}

module.exports = {
  PermissionManager,
  SCOPES,
  POLICY_VALUES,
  DEFAULT_POLICY,
  POLICY_FILENAME,
};
