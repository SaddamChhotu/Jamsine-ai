'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Notification } = require('electron');

class ReminderService {
  constructor({ userDataDir, onFire, isPrivateOrLocked, log } = {}) {
    this.userDataDir = userDataDir;
    this.filePath = path.join(userDataDir, 'reminders.json');
    this.onFire = typeof onFire === 'function' ? onFire : null;
    this.isPrivateOrLocked = typeof isPrivateOrLocked === 'function' ? isPrivateOrLocked : () => false;
    this.log = typeof log === 'function' ? log : (...a) => console.log(...a);
    this.items = [];
    this.timer = null;
    this._seen = false;
    this._load();
  }

  _load() {
    try {
      const rows = JSON.parse(fs.readFileSync(this.filePath, 'utf8').trim());
      if (!Array.isArray(rows) || rows.some(r => !r || typeof r !== 'object' || Array.isArray(r)
          || (r.status === 'pending' && !(Number(r.dueAt) > 0)))) return false;
      this.items = rows;
      this._seen = true;
      return true;
    } catch (err) {
      if (err.code === 'ENOENT' && !this._seen) return true;
      this.log('[Reminders] Read failed:', err.code || 'invalid data');
      return false;
    }
  }

  _save(next, dispatching = false) {
    const tmp = this.filePath + '.' + crypto.randomUUID() + '.tmp';
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const pending = next.filter(item => item.status === 'pending');
      const history = next.filter(item => item.status !== 'pending');
      const finished = dispatching ? history : history.slice(0, 200);
      const saved = [...pending, ...finished];
      fs.writeFileSync(tmp, JSON.stringify(saved, null, 2), {flag:'wx',flush:true});
      fs.renameSync(tmp, this.filePath);
      this.items = saved;
      this._seen = true;
      return true;
    } catch (err) {
      if (err.code !== 'EEXIST') try { fs.unlinkSync(tmp); } catch {}
      this.log('[Reminders] Save failed:', err.code);
      return false;
    }
  }

  start() {
    if (this.timer) return;
    this._checkDue();
    this.timer = setInterval(() => this._checkDue(), 5000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  add({ title, message = '', delaySeconds = 0, dueAt = 0, source = 'desktop' } = {}) {
    if (!this._load()) return {ok:false,reminders:[],error:'Reminder file is unreadable.'};
    const cleanTitle = String(title || message || '').trim().slice(0, 140);
    if (!cleanTitle) return { ok: false, error: 'Reminder title is required.' };
    const now = Date.now();
    if (!Number.isFinite(Number(dueAt)) || !Number.isFinite(Number(delaySeconds)) ||
        (Number(dueAt) !== 0 && Number(dueAt) <= now) || Number(delaySeconds) < 0)
      return {ok:false,error:'Choose a valid future reminder time.'};
    const delayMs = Number(delaySeconds) * 1000;
    const targetMs = Number(dueAt) > now ? Number(dueAt) : (delayMs > 0 ? now + delayMs : now + 60_000);
    const item = {
      id: `rem_${crypto.randomBytes(4).toString('hex')}`,
      title: cleanTitle,
      message: String(message || cleanTitle).trim().slice(0, 300),
      dueAt: targetMs,
      createdAt: now,
      status: 'pending',
      source: String(source || 'desktop'),
    };
    if (!Number.isFinite(targetMs)) return {ok:false,error:'Invalid reminder time.'};
    if (!this._save([item,...this.items])) return {ok:false,error:'Reminder not saved.'};
    return { ok: true, reminder: item };
  }

  list({ includeCompleted = false } = {}) {
    if (!this._load()) return {ok:false,reminders:[],error:'Reminder file is unreadable.'};
    const list = includeCompleted
      ? this.items
      : this.items.filter((r) => r.status === 'pending');
    return { ok: true, reminders: [...list].sort((a, b) => a.dueAt - b.dueAt) };
  }

  cancel(id) {
    return this._update(id, {status:'cancelled',updatedAt:Date.now()});
  }

  complete(id) {
    return this._update(id, {status:'fired',firedAt:Date.now()});
  }

  _update(id, patch) {
    if (!this._load()) return {ok:false,error:'Reminder file is unreadable.'};
    const idx = this.items.findIndex(r => r.id === id);
    if (idx < 0) return {ok:false,error:'Reminder not found.'};
    const next = [...this.items];
    next[idx] = {...next[idx], ...patch};
    if (!this._save(next)) return {ok:false,error:'Reminder change was not saved.'};
    return {ok:true,id};
  }

  _checkDue() {
    if (!this._load()) return;
    const now = Date.now();
    const next = [...this.items], due = [];
    for (let i = 0; i < next.length; i++) {
      if (next[i].status !== 'pending' || next[i].dueAt > now) continue;
      next[i] = {...next[i], status:'fired',firedAt:now};
      due.push(next[i]);
    }
    // Preserve every in-flight record until failed deliveries are pending again.
    if (!due.length || !this._save(next, true)) return;
    const failed = new Set(due.filter(item => !this._dispatch(item)).map(item=>item.id));
    if ((failed.size || this.items.filter(item=>item.status !== 'pending').length > 200) && this._load()) {
      const retry = this.items.map(item => {
        if (!failed.has(item.id) || item.firedAt !== now || item.status !== 'fired') return item;
        const pending = {...item,status:'pending'};
        delete pending.firedAt;
        return pending;
      });
      if (!this._save(retry)) this.log('[Reminders] Failed to persist delivery retry');
    }
  }

  _dispatch(item) {
    let accepted = false;
    let lockedOrSignedOut = false;
    try { lockedOrSignedOut = Boolean(this.isPrivateOrLocked()); } catch { lockedOrSignedOut = true; }
    try {
      const notif = new Notification({
        title: lockedOrSignedOut ? 'Jasmine Reminder' : `Jasmine Reminder: ${item.title}`,
        body: lockedOrSignedOut ? 'Unlock Jasmine to view reminder details.' : (item.message || item.title),
      });
      notif.show();
      accepted = true;
    } catch {}
    if (this.onFire && !lockedOrSignedOut) {
      try { accepted = this.onFire(item) !== false || accepted; } catch (err) { this.log('[Reminders] onFire error:', err.message); }
    }
    return accepted;
  }
}

module.exports = { ReminderService };
