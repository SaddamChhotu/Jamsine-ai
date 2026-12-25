'use strict';
// One local ledger for Electron and both Python workers. No prompts, keys or account identifiers.
// Rates are editable planning assumptions, in integer paise per operation, not tariff claims.
const path = require('node:path');
const fs = require('node:fs');
const filename = root => path.join(root, 'api-cost-v1.sqlite');
const blocked = 'Gemini paused · Daily budget reached or insufficient for this request. Check Tool Manager → API costs.';
const unavailable = 'Gemini paused · Cannot verify the local API budget.';
function denied(message) {
  return Object.assign(new Error(message), { code: 'API_BUDGET', status: 403 });
}

const schema = `
CREATE TABLE policy (
  id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL,
  cap INTEGER CHECK(cap BETWEEN 0 AND 100000000), smart INTEGER NOT NULL CHECK(smart IN (0,1)),
  standard INTEGER NOT NULL CHECK(standard BETWEEN 1 AND 1000000),
  lite INTEGER NOT NULL CHECK(lite BETWEEN 1 AND 1000000),
  voice INTEGER NOT NULL CHECK(voice BETWEEN 1 AND 1000000)
);
INSERT INTO policy VALUES(1,1,NULL,0,10,5,50);
CREATE TABLE totals(day TEXT NOT NULL, lane TEXT NOT NULL, calls INTEGER NOT NULL,
  paise INTEGER NOT NULL, PRIMARY KEY(day,lane));
CREATE VIEW charges AS SELECT lane FROM totals WHERE 0;
CREATE TRIGGER reserve INSTEAD OF INSERT ON charges BEGIN
  SELECT CASE WHEN NEW.lane NOT IN ('standard','lite','voice') OR NEW.lane IS NULL
    OR NOT EXISTS(SELECT 1 FROM policy WHERE id=1) THEN RAISE(ABORT,'invalid policy') END;
  SELECT CASE WHEN cap IS NOT NULL AND cap <
    (SELECT COALESCE(SUM(paise),0) FROM totals WHERE day=date('now','localtime')) +
    CASE NEW.lane WHEN 'voice' THEN voice WHEN 'lite' THEN lite ELSE standard END
    THEN RAISE(ABORT,'budget exhausted') END FROM policy WHERE id=1;
  INSERT INTO totals(day,lane,calls,paise)
    SELECT date('now','localtime'),NEW.lane,1,
      CASE NEW.lane WHEN 'voice' THEN voice WHEN 'lite' THEN lite ELSE standard END
    FROM policy WHERE id=1
    ON CONFLICT(day,lane) DO UPDATE SET calls=calls+1,paise=paise+excluded.paise;
END;
PRAGMA user_version=1;`;

function validate(p) {
  const int = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (!p || !int(p.revision, 1, Number.MAX_SAFE_INTEGER) || ![0, 1].includes(p.smart) ||
      !(p.cap === null || int(p.cap, 0, 100000000)) ||
      ![p.standard, p.lite, p.voice].every(n => int(n, 1, 1000000))) throw denied(unavailable);
  return p;
}
const rupees = paise => '₹' + (paise / 100).toFixed(2);
function summary(p) {
  validate(p);
  return 'Daily limit ' + (p.cap === null ? 'off' : rupees(p.cap)) +
    '\nStandard ' + rupees(p.standard) + ' · Lite ' + rupees(p.lite) + ' · Voice ' + rupees(p.voice) +
    '\nShort chat route — ' + (p.smart ? 'Prefer lower estimate' : 'Selected Gemini model') +
    '\nApplies to new operations only. Existing estimates stay unchanged.';
}

class CostManager {
  constructor(root, Driver = process.versions.electron ? require('better-sqlite3') : require('node:sqlite').DatabaseSync) {
    const file = filename(root);
    const fresh = !fs.existsSync(file);
    if (!fresh && !fs.lstatSync(file).isFile()) throw denied(unavailable);
    const db = this.db = new Driver(file);
    try {
      db.exec('PRAGMA busy_timeout=1500');
      if (fresh) db.exec('BEGIN IMMEDIATE;' + schema + 'COMMIT;');
      if (db.prepare('PRAGMA user_version').get().user_version !== 1) throw denied(unavailable);
      this.snapshot();
    } catch (e) { db.close(); throw e; }
  }
  reserve(lane) {
    try {
      // A single atomic SQLite statement serializes all workers, including retries.
      this.db.prepare('INSERT INTO charges(lane) VALUES (?)').run(lane);
    } catch (e) { throw denied(e.message.includes('budget exhausted') ? blocked : unavailable); }
  }
  snapshot() {
    const rows = this.db.prepare(`SELECT p.*, date('now','localtime') AS day,t.lane,t.calls,t.paise
      FROM policy p LEFT JOIN totals t ON t.day=date('now','localtime') WHERE p.id=1`).all();
    const { revision, cap, smart, standard, lite, voice, day } = validate(rows[0]);
    const counts = { standard: 0, lite: 0, voice: 0 };
    let spent = 0, calls = 0;
    for (const r of rows) if (r.lane) {
      counts[r.lane] = r.calls;
      spent += r.paise;
      calls += r.calls;
    }
    return { ok: true, day, revision, cap, smart, standard, lite, voice, counts, calls, spent,
      remaining: cap === null ? null : Math.max(0, cap - spent) };
  }
  save(p) {
    validate(p);
    const result = this.db.prepare(`UPDATE policy SET revision=revision+1,cap=?,smart=?,standard=?,lite=?,voice=?
      WHERE id=1 AND revision=?`).run(p.cap, p.smart, p.standard, p.lite, p.voice, p.revision);
    if (result.changes !== 1) throw Error('Budget changed. Refresh first.');
    return this.snapshot();
  }
  close() { this.db.close(); }
}

let manager;
function init(root) {
  manager = null;
  try { manager = new CostManager(root); }
  catch { console.warn('[Budget] Local usage database unavailable. Gemini calls are paused.'); }
  return manager;
}
function snapshot() {
  try { return manager.snapshot(); } catch { return { ok: false, error: unavailable }; }
}
function reserve(model, voice = false) {
  // Non-Electron unit tests inject a temporary ledger. Production is closed until initialized.
  if (manager === undefined && !process.versions.electron) return;
  if (!manager) throw denied(unavailable);
  manager.reserve(voice ? 'voice' : /flash-lite/i.test(model) ? 'lite' : 'standard');
}
function statusText() {
  const s = snapshot();
  if (!s.ok) return s.error;
  return 'Gemini · ' + s.day + ' · ' + s.calls + ' प्रयास · अनुमान ' + rupees(s.spent) +
    (s.cap === null ? ' · दैनिक सीमा बंद' : ' · शेष ' + rupees(s.remaining) + ' / ' + rupees(s.cap)) +
    '\nस्थानीय अनुमान · वास्तविक बिल Google में देखें।';
}
function rendererRequest(details) {
  if (!/^(?:https|wss):/i.test(details.url)) return;
  const url = new URL(details.url);
  if (!/^(generativelanguage|(?:[\w-]+\.)?aiplatform|[\w-]+-aiplatform)\.googleapis\.com$/i.test(url.hostname)) return;
  const live = url.protocol === 'wss:';
  if (live || details.method === 'POST') reserve(url.pathname, live || /-tts\b/i.test(url.pathname));
}
module.exports = { CostManager, init, snapshot, reserve, statusText, rendererRequest, filename, summary, unavailable };
