'use strict';

// Only recognized, ordered operations can form a local skill. Names and user
// input are data, never source code or additional authority.
const { slugify, isValidName } = require('./library');
const { privateText } = require('../studio/rules');
const fs = require('node:fs');
const crypto = require('node:crypto');

const normalize = text => String(text || '').normalize('NFKC').toLowerCase()
  .replace(/[\u200b-\u200d]/gu, '').replace(/[ _-]+/gu, ' ').trim();
const labels = {
  words: ['word count', 'count words', 'count the words', 'words gino', 'word gin lo', 'shabd gino',
    'shabd gin lo', 'shabdon ki ginti', 'shabd ginana', 'शब्द गिनो', 'शब्द गिनें', 'शब्दों की गिनती', 'शब्द गिनना', 'शब्द गणना', 'शब्दों की संख्या'],
  characters: ['character count', 'count characters', 'letter count', 'characters gino', 'akshar gino',
    'akshar gin lo', 'aksharon ki ginti', 'अक्षर गिनो', 'अक्षर गिनें', 'अक्षरों की गिनती', 'अक्षर गणना'],
  unique: ['unique lines', 'remove duplicate lines', 'deduplicate lines', 'duplicate lines hatao',
    'duplicate line hatao', 'repeated lines hatao', 'डुप्लीकेट लाइन हटाओ', 'डुप्लिकेट लाइनें हटाओ',
    'दोहराई गई पंक्तियाँ हटाओ', 'दोहराई गई लाइनें हटाओ', 'दोहराई लाइनें हटाओ', 'डुप्लीकेट लाइनें हटाओ'],
  spaces: ['clean spacing', 'clean spaces', 'trim spaces', 'remove extra spaces', 'extra space hatao',
    'extra spaces hatao', 'spacing saaf karo', 'space saaf karo', 'स्पेस साफ करो', 'स्पेस साफ़ करो',
    'अतिरिक्त स्पेस हटाओ', 'फालतू स्पेस हटाओ', 'एक्स्ट्रा स्पेस हटाओ', 'खाली जगह हटाओ'],
};
const dictionary = new Map(Object.entries(labels).flatMap(([key, phrases]) => phrases.map(s => [normalize(s), key])));
function kindOf(phrase) {
  const text = normalize(phrase).replace(/^(?:please|कृपया|pehle|पहले) /u, '');
  return dictionary.get(text) || dictionary.get(text.replace(/ (?:karo|kar do|करो|कर दो|please)$/u, ''));
}
const sample = 'Tea  time\nCoffee\nTea  time';
const fingerprint = keys => keys.join('>');
const validSteps = keys => Array.isArray(keys) && keys.length >= 2 && keys.length <= 3 &&
  new Set(keys).size === keys.length && keys.every((key, i) => typeof key === 'string' &&
    Object.hasOwn(labels, key) && (i === keys.length - 1 || ['unique', 'spaces'].includes(key)));

function readSkills(file, validLabel) {
  let stat;
  try { stat = fs.lstatSync(file); } catch (err) { if (err.code === 'ENOENT') return []; throw err; }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 128 * 1024) throw Error('skill_storage');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (doc?.schemaVersion > 1) throw Object.assign(Error('skill_schema'), { code: 'FUTURE_SCHEMA' });
  if (doc?.schemaVersion !== 1 || !Array.isArray(doc.skills) || doc.skills.length > 64) throw Error('skill_schema');
  const ids = new Set(), plans = new Set();
  for (const r of doc.skills) {
    if (!validLabel(r?.name) || r.id !== slugify(r.name) || typeof r.enabled !== 'boolean' ||
        !Array.isArray(r.steps) || !validSteps(r.steps.map(s => s.key)) ||
        r.steps.some(s => !isValidName(s.id) || s.version !== '1.0.0') ||
        !/^[a-f0-9]{24}$/.test(r.activation) || ids.has(r.id) || plans.has(fingerprint(r.steps.map(s => s.key))))
      throw Error('invalid_skill');
    ids.add(r.id);
    plans.add(fingerprint(r.steps.map(s => s.key)));
  }
  return doc.skills;
}

function writeSkills(file, skills) {
  const tmp = file + '.' + crypto.randomUUID() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ schemaVersion: 1, skills }, null, 2), { flag: 'wx', mode: 0o600 });
  fs.renameSync(tmp, file);
}

function findPlan(snapshot, request) {
  const { plugins, skills, recipes, catalog, revision } = snapshot;
  const result = (status, message, fields = {}) => ({ ok: true, status, message, revision, ...fields });
  const existing = row => result(row.usable ? 'reuse' : 'blocked',
    row.usable ? 'मौजूदा टूल या स्किल तैयार है।' : 'पहले My tools में इसे चालू करें या समस्या ठीक करें।', { row });
  const ambiguous = () => result('ambiguous', 'एक से अधिक विकल्प मिले। नीचे टूल का नाम चुनें।');
  const unknown = () => result('unknown', 'सटीक मिलान नहीं मिला। नीचे सूची से कमांड चुनें।');
  let selected = [];
  if (Array.isArray(request.ids)) {
    if (!request.ids.length || request.ids.length > 3) return unknown();
    selected = request.ids.map(id => plugins.find(p => p.id === id));
    if (selected.some(p => !p)) return unknown();
  } else {
    const raw = request.query;
    if (typeof raw !== 'string' || raw.length > 240 || !raw.trim() || privateText(raw)) return unknown();
    const query = normalize(raw.replace(/[।.!?]+$/u, ''));
    const named = (row, text) => [row.name, row.id].some(s => normalize(s) === text);
    const exact = [...plugins, ...recipes, ...skills, ...(snapshot.photos || [])].filter(row => named(row, query));
    if (exact.length > 1) return ambiguous();
    if (exact.length) return existing(exact[0]);
    const parts = query.split(/\s*(?:→|>|,|\+|;)\s*|\s+(?:and then|then|and|phir|fir|aur|फिर|और|उसके बाद)\s+/u);
    if (!parts.length || parts.length > 3 || parts.some(p => !p)) return unknown();
    const missing = [];
    for (const part of parts) {
      const key = kindOf(part);
      const matches = plugins.filter(p => named(p, part) || (key && p.key === key));
      const legacy = skills.filter(s => named(s, part) || (key && kindOf(s.name) === key));
      if (matches.length + legacy.length > 1) return ambiguous();
      if (legacy.length) return parts.length === 1 ? existing(legacy[0]) :
        result('unsupported', 'केवल स्थानीय टेक्स्ट टूल जोड़े जा सकते हैं।');
      if (matches.length) selected.push(matches[0]);
      else if (key) missing.push(catalog.find(c => c.key === key).title);
      else return unknown();
    }
    if (missing.length) return result('missing', 'पहले Store से जोड़ें — ' + [...new Set(missing)].join(', '), { missing });
  }
  if (selected.length === 1) return existing(selected[0]);
  const keys = selected.map(p => p.key);
  if (!validSteps(keys)) return result('invalid', 'एक कमांड एक बार चुनें। गिनती को हमेशा अंत में रखें।');
  const saved = recipes.find(r => fingerprint(r.keys) === fingerprint(keys));
  if (saved) return existing(saved);
  const off = selected.find(p => !p.usable);
  if (off) return existing(off);
  return result('compose', 'मौजूदा टूल से यह स्किल बन सकती है।', {
    steps: selected.map(p => ({ id: p.id, key: p.key, version: p.version })),
    description: selected.map(p => p.name).join(' → '), sample,
  });
}

module.exports = { readSkills, writeSkills, findPlan, sample, kindOf };
