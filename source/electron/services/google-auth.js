'use strict';
// ═══════════════════════════════════════════════════════════════
//  DesktopGoogleAuth — Persistent Google Account Sign-In (Zero Firebase)
//
//  - Stores signed-in owner Google account encrypted via Windows DPAPI
//    (key-store.js) so the user signs in ONCE and stays signed in across restarts.
//  - Verifies Google ID tokens cryptographically against Google's tokeninfo
//    endpoint (https://oauth2.googleapis.com/tokeninfo) — no Firebase SDK needed.
//  - Supports BOTH:
//      1) Direct Desktop browser Google OAuth 2.0 (PKCE on 127.0.0.1:18766)
//      2) 1-Click Mobile-Assisted Google Sign-In (verifies the phone's genuine
//         Google-signed ID token & confirms on the Desktop login screen)
// ═══════════════════════════════════════════════════════════════

const crypto = require('crypto');
const http = require('http');
const path = require('path');
const { EventEmitter } = require('events');
const keyStore = require('./key-store');
const { loginResultPage } = require('./login-result-page');

// User's existing Android/Web OAuth Client ID (from jasmine-personal Google Cloud project)
const MOBILE_GOOGLE_WEB_CLIENT_ID = 'REVIEW-CLIENT.apps.googleusercontent.com';
const OAUTH_CALLBACK_PORT = 18766;
const OAUTH_CALLBACK_PATH = '/oauth2/callback';
const OAUTH_REDIRECT_URI = `http://127.0.0.1:${OAUTH_CALLBACK_PORT}${OAUTH_CALLBACK_PATH}`;
const OAUTH_TIMEOUT_MS = 3 * 60 * 1000;

function base64Url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

class DesktopGoogleAuth extends EventEmitter {
  constructor({ userDataDir, openExternal, bringAppForward } = {}) {
    super();
    this.userDataDir = userDataDir;
    this.filePath = path.join(userDataDir, 'google_account.json');
    this.openExternal = openExternal || (() => {});
    this.bringAppForward = bringAppForward || (() => {});
    this._state = this._load();
    this._oauthServer = null;
    this._oauthTimer = null;
    this._pendingMobileApproval = null;
  }

  _load() {
    try {
      const saved = keyStore.readObject(this.filePath, null);
      if (saved && typeof saved === 'object') {
        return {
          account: saved.account && saved.account.email ? saved.account : null,
          oauthClientId: String(saved.oauthClientId || '').trim(),
          oauthClientSecret: String(saved.oauthClientSecret || '').trim(),
        };
      }
    } catch {}
    return { account: null, oauthClientId: '', oauthClientSecret: '' };
  }

  _save() {
    keyStore.writeObject(this.filePath, {
      version: 1,
      updatedAt: Date.now(),
      account: this._state.account,
      oauthClientId: this._state.oauthClientId,
      oauthClientSecret: this._state.oauthClientSecret,
    });
  }

  isSignedIn() {
    return Boolean(this._state.account && this._state.account.email);
  }

  getAccount() {
    if (!this.isSignedIn()) return null;
    return { ...this._state.account };
  }

  getOwnerEmail() {
    return this._state.account?.email ? String(this._state.account.email).trim().toLowerCase() : '';
  }

  getPublicStatus() {
    const acc = this.getAccount();
    return {
      signedIn: Boolean(acc),
      account: acc,
      oauthConfigured: Boolean(this._state.oauthClientId),
      oauthClientId: this._state.oauthClientId,
      redirectUri: OAUTH_REDIRECT_URI,
      mobileClientId: MOBILE_GOOGLE_WEB_CLIENT_ID,
      pendingMobileApproval: this._pendingMobileApproval
        ? {
          id: this._pendingMobileApproval.id,
          email: this._pendingMobileApproval.verified.email,
          name: this._pendingMobileApproval.verified.name,
          deviceName: this._pendingMobileApproval.deviceName,
          at: this._pendingMobileApproval.at,
        }
        : null,
    };
  }

  saveOAuthConfig({ clientId, clientSecret } = {}) {
    const cleanId = String(clientId || '').trim();
    const cleanSecret = String(clientSecret || '').trim();
    if (cleanId && !/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/i.test(cleanId)) {
      return { ok: false, error: 'Invalid Google OAuth Client ID format.' };
    }
    this._state.oauthClientId = cleanId;
    if (clientSecret !== undefined) this._state.oauthClientSecret = cleanSecret;
    this._save();
    return { ok: true, status: this.getPublicStatus() };
  }

  getAllowedAudiences() {
    const set = new Set([MOBILE_GOOGLE_WEB_CLIENT_ID]);
    if (this._state.oauthClientId) set.add(this._state.oauthClientId);
    return set;
  }

  /**
   * Cryptographically verifies a Google ID token via Google's official tokeninfo endpoint.
   * Ensures `email_verified === true` and `aud` matches an expected OAuth Client ID.
   */
  async verifyGoogleIdToken(idToken, { expectedNonce = '' } = {}) {
    const token = String(idToken || '').trim();
    if (!token || token.split('.').length !== 3) {
      return { ok: false, error: 'Invalid Google ID token.' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`;
      const res = await fetch(url, { method: 'GET', signal: controller.signal });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data || data.error_description || data.error) {
        return { ok: false, error: data?.error_description || data?.error || 'Google could not verify sign-in token.' };
      }
      const iss = String(data.iss || '');
      if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') {
        return { ok: false, error: 'Untrusted token issuer.' };
      }
      const aud = String(data.aud || '').trim();
      const allowedAud = this.getAllowedAudiences();
      if (!allowedAud.has(aud)) {
        return { ok: false, error: 'Google token audience does not match this Jasmine app.' };
      }
      const exp = Number(data.exp || 0);
      if (!exp || exp * 1000 <= Date.now()) {
        return { ok: false, error: 'Google sign-in token expired. Please sign in again.' };
      }
      const verified = data.email_verified === true || String(data.email_verified).toLowerCase() === 'true';
      const email = String(data.email || '').trim().toLowerCase();
      if (!verified || !email) {
        return { ok: false, error: 'Google account email is not verified.' };
      }
      if (expectedNonce && String(data.nonce || '') !== expectedNonce) {
        return { ok: false, error: 'Sign-in nonce mismatch.' };
      }
      return {
        ok: true,
        email,
        sub: String(data.sub || ''),
        name: String(data.name || email.split('@')[0]),
        picture: String(data.picture || ''),
        aud,
      };
    } catch (err) {
      return { ok: false, error: err?.name === 'AbortError' ? 'Timed out contacting Google.' : (err?.message || 'Network error verifying Google sign-in.') };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Verifies a mobile Google ID token and queues it as a 1-click Desktop approval request.
   */
  async submitMobileApprovalCandidate({ idToken, deviceName = 'Android Phone' } = {}) {
    const verified = await this.verifyGoogleIdToken(idToken);
    if (!verified?.ok) {
      return { ok: false, error: verified?.error || 'Google sign-in token could not be verified.' };
    }
    const pending = this.proposeMobileSignIn(verified, { deviceName });
    if (!pending) {
      return { ok: false, error: 'Could not queue mobile approval request.' };
    }
    return {
      ok: true,
      id: pending.id,
      email: verified.email,
      name: verified.name,
    };
  }

  /**
   * When Desktop is not yet signed in, a verified mobile Google Sign-In can propose
   * signing Desktop into the exact same Google account (requires 1 click on Desktop).
   */
  proposeMobileSignIn(verified, { deviceName = 'Mobile Phone' } = {}) {
    if (!verified?.ok || !verified?.email) return null;
    this._pendingMobileApproval = {
      id: crypto.randomBytes(8).toString('hex'),
      verified,
      deviceName: String(deviceName || 'Mobile Phone').slice(0, 64),
      at: Date.now(),
    };
    this.emit('changed', this.getPublicStatus());
    try { this.bringAppForward(); } catch {}
    return this._pendingMobileApproval;
  }

  approveMobileSignIn(approvalId) {
    const pending = this._pendingMobileApproval;
    if (!pending) return { ok: false, error: 'No pending mobile sign-in request.' };
    if (approvalId && pending.id !== approvalId) {
      return { ok: false, error: 'Sign-in request expired. Try again from phone.' };
    }
    if (Date.now() - pending.at > 5 * 60 * 1000) {
      this._pendingMobileApproval = null;
      this.emit('changed', this.getPublicStatus());
      return { ok: false, error: 'Sign-in request timed out. Retry from phone.' };
    }
    const { email, sub, name, picture } = pending.verified;
    this._pendingMobileApproval = null;
    this._completeSignIn({ email, sub, name, picture, via: 'mobile-verified' });
    return { ok: true, account: this.getAccount() };
  }

  rejectMobileSignIn() {
    this._pendingMobileApproval = null;
    this.emit('changed', this.getPublicStatus());
    return { ok: true };
  }

  _completeSignIn({ email, sub, name, picture, via = 'browser' }) {
    this._state.account = {
      email: String(email).trim().toLowerCase(),
      sub: String(sub || ''),
      name: String(name || email.split('@')[0]),
      picture: String(picture || ''),
      via,
      signedInAt: Date.now(),
    };
    this._save();
    this.emit('signed-in', this.getAccount());
    this.emit('changed', this.getPublicStatus());
  }

  signOut() {
    this.cancelBrowserSignIn();
    this._pendingMobileApproval = null;
    const prevEmail = this.getOwnerEmail();
    this._state.account = null;
    this._save();
    this.emit('signed-out', { prevEmail });
    this.emit('changed', this.getPublicStatus());
    return { ok: true };
  }

  cancelBrowserSignIn(reason = 'Google sign-in was cancelled.') {
    if (this._oauthTimer) {
      clearTimeout(this._oauthTimer);
      this._oauthTimer = null;
    }
    if (this._oauthServer) {
      try { this._oauthServer.close(); } catch {}
      this._oauthServer = null;
    }
    if (this._oauthDone) {
      const resolvePending = this._oauthDone;
      this._oauthDone = null;
      try { resolvePending({ ok: false, error: reason }); } catch {}
    }
  }

  /**
   * Starts standard Google OAuth 2.0 Authorization Code + PKCE sign-in in system browser.
   */
  async startBrowserSignIn({ clientId, clientSecret } = {}) {
    if (clientId !== undefined) {
      const saved = this.saveOAuthConfig({ clientId, clientSecret });
      if (!saved.ok) return saved;
    }
    const activeClientId = this._state.oauthClientId;
    if (!activeClientId) {
      return {
        ok: false,
        code: 'oauth_client_missing',
        error: 'Add your Google Desktop OAuth Client ID below (or approve sign-in from your Jasmine Mobile app).',
      };
    }

    this.cancelBrowserSignIn();

    const state = base64Url(crypto.randomBytes(24));
    const nonce = base64Url(crypto.randomBytes(24));
    const verifier = base64Url(crypto.randomBytes(32));
    const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
    const focusNonce = crypto.randomBytes(12).toString('hex');
    let handled = false;

    return await new Promise((resolve) => {
      let settled = false;
      const done = (payload) => {
        if (settled) return;
        settled = true;
        if (this._oauthDone === done) this._oauthDone = null;
        resolve(payload);
      };
      this._oauthDone = done;

      const server = http.createServer(async (req, res) => {
        let u;
        try {
          u = new URL(req.url || '/', `http://127.0.0.1:${OAUTH_CALLBACK_PORT}`);
        } catch {
          res.writeHead(400);
          res.end('Bad Request');
          return;
        }

        if (u.pathname === '/focus' && req.method === 'POST') {
          if (u.searchParams.get('nonce') === focusNonce) {
            try { this.bringAppForward(); } catch {}
            res.writeHead(204);
            res.end();
            return;
          }
          res.writeHead(403);
          res.end();
          return;
        }

        if (u.pathname !== OAUTH_CALLBACK_PATH) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }

        if (handled) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(loginResultPage({ kind: 'done', nonce: focusNonce }));
          return;
        }

        const errParam = u.searchParams.get('error');
        const retState = u.searchParams.get('state');
        const code = u.searchParams.get('code');

        if (errParam || !code || retState !== state) {
          handled = true;
          const msg = errParam === 'access_denied' ? 'Google sign-in was cancelled.' : (errParam || 'Invalid OAuth response.');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(loginResultPage({ kind: 'fail', message: msg, nonce: focusNonce }));
          this.cancelBrowserSignIn();
          done({ ok: false, error: msg });
          return;
        }

        handled = true;
        try {
          const params = new URLSearchParams({
            client_id: activeClientId,
            code,
            code_verifier: verifier,
            grant_type: 'authorization_code',
            redirect_uri: OAUTH_REDIRECT_URI,
          });
          if (this._state.oauthClientSecret) {
            params.set('client_secret', this._state.oauthClientSecret);
          }

          const tokenAbort = new AbortController();
          const tokenTimer = setTimeout(() => tokenAbort.abort(), 15000);
          let tokenRes;
          try {
            tokenRes = await fetch('https://oauth2.googleapis.com/token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: params.toString(),
              signal: tokenAbort.signal,
            });
          } finally {
            clearTimeout(tokenTimer);
          }
          const tokenJson = await tokenRes.json().catch(() => ({}));
          if (!tokenRes.ok || !tokenJson.id_token) {
            const msg = tokenJson.error_description || tokenJson.error || 'Token exchange failed. Check your Google OAuth Client ID/Secret and Redirect URI.';
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(loginResultPage({ kind: 'fail', message: msg, nonce: focusNonce }));
            this.cancelBrowserSignIn();
            done({ ok: false, error: msg });
            return;
          }

          const verified = await this.verifyGoogleIdToken(tokenJson.id_token, { expectedNonce: nonce });
          if (!verified.ok) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(loginResultPage({ kind: 'fail', message: verified.error, nonce: focusNonce }));
            this.cancelBrowserSignIn();
            done({ ok: false, error: verified.error });
            return;
          }

          this._completeSignIn({
            email: verified.email,
            sub: verified.sub,
            name: verified.name,
            picture: verified.picture,
            via: 'browser',
          });

          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(loginResultPage({ kind: 'ok', email: verified.email, nonce: focusNonce }));
          setTimeout(() => this.cancelBrowserSignIn(), 8000).unref?.();
          done({ ok: true, account: this.getAccount() });
        } catch (err) {
          const msg = err?.message || 'Sign-in failed.';
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(loginResultPage({ kind: 'fail', message: msg, nonce: focusNonce }));
          this.cancelBrowserSignIn();
          done({ ok: false, error: msg });
        }
      });

      server.on('error', (err) => {
        this.cancelBrowserSignIn();
        done({ ok: false, error: `Could not open local sign-in callback port ${OAUTH_CALLBACK_PORT}: ${err.message}` });
      });

      server.listen(OAUTH_CALLBACK_PORT, '127.0.0.1', () => {
        this._oauthServer = server;
        this._oauthTimer = setTimeout(() => {
          this.cancelBrowserSignIn();
          done({ ok: false, error: 'Google sign-in timed out. Please try again.' });
        }, OAUTH_TIMEOUT_MS);
        this._oauthTimer.unref?.();

        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', activeClientId);
        authUrl.searchParams.set('redirect_uri', OAUTH_REDIRECT_URI);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', 'openid email profile');
        authUrl.searchParams.set('state', state);
        authUrl.searchParams.set('nonce', nonce);
        authUrl.searchParams.set('code_challenge', challenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('prompt', 'select_account');

        try {
          this.openExternal(authUrl.toString());
        } catch (err) {
          this.cancelBrowserSignIn();
          done({ ok: false, error: `Could not open browser: ${err.message}` });
        }
      });
    });
  }
}

module.exports = {
  DesktopGoogleAuth,
  MOBILE_GOOGLE_WEB_CLIENT_ID,
  OAUTH_CALLBACK_PORT,
  OAUTH_REDIRECT_URI,
};
