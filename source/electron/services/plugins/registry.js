'use strict';

// The manifest selects trusted, bundled functions only. Never load code from userData.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { slugify, isValidName } = require('../skills/library');
const { evaluateInstallGate } = require('../sandbox/auto-tester');
const { privateText } = require('../studio/rules');

const builder = require('../skills/builder');
const updates = require('./tool-updates');
const { runText, textNeeds, photoStatus } = require('./tool-health');

const catalog = [
  {
    key: 'words', title: 'Word Count', description: 'Count whitespace-separated words',
    sample: 'नमस्ते Jasmine', expected: '2', voice: true,
    run: text => String(text.trim() ? text.trim().split(/\s+/u).length : 0),
  },
  {
    key: 'characters', title: 'Character Count', description: 'Count Unicode code points, including spaces',
    sample: 'A 🌙', expected: '3', voice: true,
    run: text => String(Array.from(text).length),
  },
  {
    key: 'unique', title: 'Unique Lines', description: 'Keep the first occurrence of each line',
    sample: 'Tea\nCoffee\nTea', expected: 'Tea\nCoffee', voice: false,
    run: text => [...new Set(text.split(/\r?\n/))].join('\n'),
  },
  {
    key: 'spaces', title: 'Clean Spacing', description: 'Trim text and collapse whitespace',
    sample: '  One   two  ', expected: 'One two', voice: false,
    run: text => text.trim().replace(/\s+/gu, ' '),
  },
].map(spec => ({ ...spec, version: '1.0.0' }));
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const activation = () => crypto.randomBytes(12).toString('hex');
const specFor = key => catalog.find(s => s.key === key);
const voiceName = row => 'jplugin_' + row.activation;
const validLabel = name => typeof name === 'string' && name.length <= 60 &&
  /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]*$/u.test(name) && !privateText(name) && isValidName(slugify(name));
const alias = name => String(name).normalize('NFKC').trim().toLowerCase().replace(/[\s_-]+/gu, '-');
const keys = name => [alias(name), slugify(alias(name))].filter(Boolean);
const collision = (row, names) => {
  const ids = new Set([row.id, ...keys(row.name)]);
  return names.some(name => keys(name).some(k => ids.has(k)));
};
const fail = error => ({ ok: false, error });
const stale = 'सूची या अनुमति बदल गई है। Refresh करके फिर कोशिश करें।';
const unavailable = 'यह टूल बंद है या उपलब्ध नहीं है।';
const duplicate = 'यह नाम पहले से है। कोई दूसरा नाम चुनें।';

function verified(report, code) {
  return report?.canInstall === true && evaluateInstallGate(report).canInstall && report.isolated &&
    report.networkDisabled && report.mandatoryTotal === 5 &&
    report.codeSha256 === crypto.createHash('sha256').update(code).digest('hex').slice(0, 16);
}

class PluginRegistry {
  constructor({ userDataDir, photoRoot, skills, permissions, tester, stop, can, sessionNames = () => [], changed = () => {} }) {
    if (photoRoot) this.photos = new (require('./photo-builder').PhotoBuilder)(this, photoRoot, userDataDir);
    this.skillFile = path.join(userDataDir, 'personal-skills.json');
    this.file = path.join(userDataDir, 'personal-plugins.json');
    Object.assign(this, { skills, permissions, tester, stop, can, sessionNames, changed });
  }

  _read() {
    this.rejected = [];
    let stat;
    try { stat = fs.lstatSync(this.file); }
    catch (err) { if (err.code === 'ENOENT') return []; throw err; }
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 128 * 1024) throw Error('invalid_registry');
    const doc = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    if (doc?.schemaVersion > 1) throw Object.assign(Error('invalid_registry'), { code: 'FUTURE_SCHEMA' });
    if (doc?.schemaVersion !== 1 || !Array.isArray(doc.plugins) || doc.plugins.length > 64) throw Error('invalid_registry');
    const names = [], valid = [];
    for (const row of doc.plugins) {
      const spec = specFor(row?.key);
      if (!spec || row.version !== spec.version || !validLabel(row.name) || row.id !== slugify(row.name)
        || typeof row.enabled !== 'boolean' || typeof row.voice !== 'boolean' || (row.voice && !spec.voice)
        || typeof row.activation !== 'string' || !/^[a-f0-9]{24}$/.test(row.activation)
        || doc.plugins.some(other => other !== row &&
            (other?.id === row.id || other?.activation === row.activation)) || collision(row, names)) {
        this.rejected.push(row);
        continue;
      }
      valid.push(row);
      names.push(row.name, row.id);
    }
    return valid;
  }

  _write(rows) {
    const tmp = this.file + '.' + activation() + '.tmp';
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const plugins = rows.concat(this.rejected);
    const payload = JSON.stringify({schemaVersion:1, plugins}, null, 2);
    if (plugins.length > 64 || Buffer.byteLength(payload) > 128 * 1024) throw Error('registry_full');
    fs.writeFileSync(tmp, payload, { flag:'wx', mode:0o600 });
    fs.renameSync(tmp, this.file);
    try { this.changed('plugins'); } catch { /* committed, next refresh reads disk */ }
    return { ok: true };
  }

  photoConflict(pkg, state) {
    return collision(pkg, [...state.reserved, ...state.rows.flatMap(r => [r.id, r.name]),
      ...state.recipes.flatMap(r => [r.id, r.name])]);
  }

  hasName(name) {
    try {
      const photos = this.photos ? this.photos.read() : [];
      if (!photos) return true;
      return collision({ name, id: slugify(name) }, [...this._read(), ...photos.map(r => r.pkg),
        ...builder.readSkills(this.skillFile, validLabel)].flatMap(p => [p.id, p.name]));
    }
    catch { return true; }
  }

  _context() {
    if (!this.can()) throw Error('locked');
    const pm = this.permissions.getSnapshot();
    if (!pm.authorized) throw Error('locked');
    return [pm.epoch, pm.projectId, this.stop.stopEpoch];
  }

  _load() {
    const context = this._context();
    // Keep independent stores readable. Never treat a failed read as an empty writable list.
    const damaged = [];
    const readList = (label, read) => {
      try { return read(); } catch (err) {
        // A newer app may use different name or permission rules. Do not downgrade it.
        if (err.code === 'FUTURE_SCHEMA') throw err;
        damaged.push(label);
        return [];
      }
    };
    const rows = readList('Text plugins', () => this._read());
    const recipes = readList('Skills', () => builder.readSkills(this.skillFile, validLabel));
    const snap = this.skills.snapshotReadOnly();
    if (!snap.ok) throw Error('skills_unavailable');
    const reserved = ['jasmine', 'load_skill', 'skill', 'tool', 'web_search', 'permissions', 'emergency_stop',
      'update_manager', 'tool_manager', ...this.sessionNames(), ...snap.skills.flatMap(s => [s.name, s.displayName])];
    const blocked = rows.flatMap(r => [r.id, r.name]);
    for (const recipe of recipes) {
      if (collision(recipe, blocked)) throw Error('skill_collision');
      blocked.push(recipe.id, recipe.name);
    }
    const photos = this.photos ? this.photos.read() : [];
    if (!photos) damaged.push('Photo tools');
    const registryIssue = damaged.length
      ? damaged.join(', ') + ' unavailable. Files preserved. Restore the affected list before adding tools.' : '';
    return { rows, recipes, photos, skills: snap.skills, reserved, registryIssue,
      revision: hash([context, damaged, rows, recipes, snap.skills, reserved, photos, this.rejected, this.photos?.quarantined]) };
  }

  snapshot() {
    try {
      const state = this._load();
      const { rows, recipes, skills, reserved, revision, registryIssue } = state;
      if (registryIssue && !this.photos && !rows.length && !recipes.length && !skills.length) return fail(registryIssue);
      const runtime = this.photos && photoStatus(this.photos.root);
      const photos = this.photos?.rows(state, runtime) || [];
      const plugins = rows.map(row => {
        const spec = specFor(row.key);
        const pkg = updates.active(row, spec);
        const conflict = collision(row, reserved);
        return {
          needs: textNeeds, kind: 'plugin', key: row.key, id: row.id, name: row.name, enabled: row.enabled, usable: row.enabled && !conflict,
          version: pkg.version, digest: pkg.digest, offer: updates.offer(row,spec), description: spec.description, example: '/tool ' + row.id + ' ' + spec.sample,
          sample: spec.sample, voice: row.voice, issue: conflict ? duplicate : '',
          permissions: row.voice ? 'Local text · Voice AI receives the count' : 'Local text only · No file or network access',
        };
      });
      const custom = skills.map(s => ({
        kind: 'skill', id: s.name, name: s.displayName, enabled: s.enabled, usable: s.usable,
        description: s.description.slice(0, 180), example: s.whenToUse.slice(0, 160) || '/' + s.name,
        version: s.version || 'local-' + s.modifiedAt, permissions: 'AI instructions · Actions require separate permissions',
        issue: s.problems.length ? 'Skills editor में सुधार ज़रूरी है।' : '',
      }));
      const composed = recipes.map(r => {
        const parts = r.steps.map(s => plugins.find(p => p.key === s.key && p.id === s.id && s.version === '1.0.0'));
        const issue = collision(r, reserved) ? duplicate :
          parts.some(p => !p?.usable) ? 'पहले सभी ज़रूरी टूल चालू करें।' : '';
        return { needs: r.steps.map(s => s.id + ' v' + s.version).join(' · '), kind: 'recipe', name: r.name, id: r.id, version: '1.0.0', enabled: r.enabled,
          usable: r.enabled && !issue, issue, keys: r.steps.map(s => s.key),
          description: parts.map((p, i) => p?.name || r.steps[i].id).join(' → '),
          sample: builder.sample, example: '/tool ' + r.id + ' ' + builder.sample,
          permissions: 'Local text only · Desktop · No file or network access' };
      });
      const photoRegistryReady = Boolean(this.photos && state.photos);
      return { ok: true, revision, photos, isolatedText: this.rejected.length, registryIssue, photoRegistryReady,
        photoReady: photoRegistryReady && !runtime.issue && !registryIssue,
        photoRuntime: runtime && { quarantined: this.photos.quarantined.length, needs: runtime.needs, issue: state.photos ? runtime.issue : 'Photo registry damaged. Original file preserved.' },
        plugins, recipes: composed, skills: custom, catalog: catalog.map(({ run, ...meta }) => ({ ...meta, needs: textNeeds })) };
    } catch { return fail('सूची नहीं पढ़ सके। डेटा सुरक्षित रखा गया है।'); }
  }

  plan(request = {}) {
    const snapshot = this.snapshot();
    if (!snapshot.ok || (request.revision !== undefined && request.revision !== snapshot.revision)) return fail(stale);
    const plan = builder.findPlan(snapshot, request);
    if (plan.status === 'compose') {
      // Recipes retain their original version contract even after a standalone update.
      if (plan.steps.some(s => s.version !== '1.0.0')) plan.description += ' · Uses original v1.0.0 functions';
      plan.steps = plan.steps.map(s => ({ ...s, version: '1.0.0' }));
      let output = plan.sample;
      plan.preview = plan.steps.map(step => {
        output = runText(specFor(step.key), output);
        return output;
      });
      plan.expected = output;
    }
    return plan;
  }

  _saveRecipes(rows) {
    builder.writeSkills(this.skillFile, rows);
    try { this.changed('recipes'); } catch { /* committed */ }
    return { ok: true };
  }

  async _compose(request, state, confirm, fresh) {
    const plan = this.plan({ ids: request.ids, revision: request.revision });
    if (plan.status !== 'compose') return fail(plan.row ? 'मौजूदा विकल्प — ' + plan.row.name : plan.message || stale);
    const name = typeof request.name === 'string' ? request.name.normalize('NFKC').trim().replace(/ +/g, ' ') : '';
    if (!validLabel(name) || builder.kindOf(name)) return fail('इस स्किल के लिए एक अलग नाम दें।');
    const row = { name, id: slugify(name), steps: plan.steps, enabled: true, activation: activation() };
    if (state.recipes.length >= 64 || this.hasName(name) || collision(row, state.reserved)) return fail(duplicate);
    // Only compile already trusted catalog functions for the synthetic test, never labels or input.
    const code = 'module.exports = text => [' + plan.steps.map(s => specFor(s.key).run.toString()).join(',') +
      '].reduce((value, run) => run(value), text);';
    const report = await this.tester.runSuite({ candidateName: 'Local skill', code, cases: [
      { name: 'example', input: plan.sample, expected: plan.expected },
      { name: 'empty', input: '', expected: specFor(plan.steps.at(-1).key).voice ? '0' : '' },
    ] });
    if (!verified(report, code)) return fail('Sandbox जाँच अधूरी है। स्किल सेव नहीं हुई।');
    if (!fresh()) return fail(stale);
    const detail = [name, plan.description, 'Local text only · Desktop · Sandbox 5/5',
      '/tool ' + row.id + ' ' + plan.sample, '→ ' + plan.expected,
      'Remove से सिर्फ़ यह स्किल हटेगी। मूल टूल सुरक्षित रहेंगे।'].join('\n');
    if (!await confirm('Save skill', detail)) return fail('रद्द किया गया।');
    if (!fresh()) return fail(stale);
    const grant = { scope: 'save', resource: 'skill:' + hash([row, code, state.revision]) };
    if (!this.permissions.grant({ ...grant, approvedBy: 'owner_desktop', mode: 'once' }).ok ||
        !fresh() || !this.permissions.check({ ...grant, consume: true }).allowed || !fresh()) return fail(stale);
    return this._saveRecipes([...state.recipes, row]);
  }

  async mutate(request, confirm, stillOpen) {
    try {
      const state = this._load();
      const { action, kind, id, enabled, revision } = request;
      if (revision !== state.revision || !stillOpen()) return fail(stale);
      // New names and removals require complete collision and dependency checks.
      if (state.registryIssue && ['add', 'compose', 'remove'].includes(action)) return fail(state.registryIssue);
      const fresh = () => stillOpen() && this._load().revision === revision;
      if (action === 'update' || action === 'rollback') {
        const row = state.rows.find(r => r.id === id);
        return await updates.review(this, state, request, confirm, fresh, specFor(row?.key));
      }
      if (action === 'compose') return await this._compose(request, state, confirm, fresh);
      if (action === 'add') {
        const spec = specFor(request.key);
        const name = typeof request.name === 'string' ? request.name.normalize('NFKC').trim().replace(/ +/g, ' ') : '';
        if (!spec || !validLabel(name) || typeof request.voice !== 'boolean' || (request.voice && !spec.voice))
          return fail('नाम और टूल जाँचें। केवल अक्षर, अंक, स्पेस, - और _ स्वीकार हैं।');
        const row = { key: spec.key, version: spec.version, name, id: slugify(name), enabled: true,
          voice: request.voice, activation: activation() };
        if (state.rows.length + this.rejected.length >= 64) return fail('अधिकतम 64 प्लगइन रख सकते हैं।');
        if (this.rejected.some(r => r?.id === row.id)) return fail('A damaged record already reserves this name.');
        if (collision(row, state.reserved) || this.hasName(name)) return fail(duplicate);
        const existing = state.rows.find(p => p.key === spec.key) ||
          state.skills.find(s => builder.kindOf(s.displayName) === spec.key);
        if (existing) return { ok: false, reused: true, error: 'पहले से मौजूद — ' + existing.name +
          (existing.enabled ? ' · My tools' : ' · बंद है। My tools से चालू करें।') };
        const recognized = builder.kindOf(name);
        if (recognized && recognized !== spec.key) return fail('नाम दूसरे टूल से मिलता है। अलग नाम चुनें।');
        const code = 'module.exports = ' + spec.run.toString() + ';';
        const report = await this.tester.runSuite({
          candidateName: spec.title, code,
          cases: [{ name: 'sample', input: spec.sample, expected: spec.expected },
            { name: 'empty', input: '', expected: spec.voice ? '0' : '' }],
        });
        if (!verified(report, code))
          return fail('Sandbox जाँच पूरी नहीं हुई। टूल नहीं जोड़ा गया।');
        if (!fresh()) return fail(stale);
        const detail = [name + ' · ' + spec.title + ' v' + spec.version, spec.description, textNeeds,
          'Sandbox 5/5 · Local text only · No files', 'Example: /tool ' + row.id + ' ' + spec.sample,
          row.voice ? 'Voice agent को गिनती का परिणाम मिल सकता है। दोबारा कनेक्ट करें।' : 'Voice access off',
          'Remove से इस स्थानीय एंट्री को हटा सकते हैं।'].join('\n');
        if (!await confirm('Add plugin', detail)) return fail('रद्द किया गया।');
        if (!fresh()) return fail(stale);
        const scope = { scope: 'install', resource: 'plugin:' + hash([row, code, revision]) };
        const approval = this.permissions.grant({ ...scope, approvedBy: 'owner_desktop' });
        if (!approval.ok || !fresh() || !this.permissions.check({ ...scope, consume: true }).allowed || !fresh())
          return fail(stale);
        return this._write([...state.rows, row]);
      }
      if (!['toggle', 'remove'].includes(action) || (action === 'toggle' && typeof enabled !== 'boolean')) return fail(stale);
      if (kind === 'recipe') {
        const recipe = state.recipes.find(r => r.id === id);
        if (!recipe) return fail(stale);
        if (action === 'remove') {
          if (!await confirm('Remove skill', recipe.name + '\nमूल टूल सुरक्षित रहेंगे।')) return fail('रद्द किया गया।');
          if (!fresh()) return fail(stale);
          return this._saveRecipes(state.recipes.filter(r => r !== recipe));
        }
        if (enabled && this.snapshot().recipes?.find(r => r.id === id)?.issue) return fail(unavailable);
        recipe.enabled = enabled;
        recipe.activation = activation();
        return this._saveRecipes(state.recipes);
      }
      if (kind === 'skill') {
        const skill = state.skills.find(s => s.name === id);
        if (!skill || !isValidName(id)) return fail(stale);
        if (action === 'remove') {
          if (!await confirm('Remove skill', id + '\nपूरा फ़ोल्डर Recycle Bin में जाएगा। वहाँ से वापस ला सकते हैं।')) return fail('रद्द किया गया।');
          if (!fresh()) return fail(stale);
          const removed = await this.skills.removeToTrash(id);
          if (removed.ok) this.changed('skills');
          return removed;
        }
        if (enabled && skill.problems.length) return fail('पहले Skills editor में सुधार करें।');
        const result = this.skills.setEnabled(id, enabled);
        if (result.ok) this.changed('skills');
        return result;
      }
      const row = state.rows.find(p => p.id === id);
      if (kind !== 'plugin' || !row) return fail(stale);
      if (action === 'remove') {
        const dependent = state.recipes.find(r => r.steps.some(s => s.id === id));
        if (dependent) return fail('पहले इस टूल पर निर्भर स्किल हटाएँ — ' + dependent.name);
        if (!await confirm('Remove plugin', row.name + '\nकेवल स्थानीय एंट्री हटेगी। Store से फिर जोड़ सकते हैं।')) return fail('रद्द किया गया।');
        if (!fresh()) return fail(stale);
        return this._write(state.rows.filter(p => p !== row));
      }
      if (enabled && collision(row, state.reserved)) return fail(duplicate);
      row.enabled = enabled;
      row.activation = activation(); // Reject calls from previous sessions, even after re-enable.
      return this._write(state.rows);
    } catch { return fail('बदलाव पूरा नहीं हुआ। Refresh करके स्थिति जाँचें।'); }
  }

  voiceTools() {
    try {
      const state = this._load();
      const { rows, reserved } = state;
      const seen = new Set();
      const counts = rows.filter(p => p.enabled && p.voice && !collision(p, reserved) &&
        !seen.has(p.key) && seen.add(p.key)).map(p => ({
        name: voiceName(p), description: specFor(p.key).description + ' in supplied text. Returns only a number. Also matches ' +
          (p.key === 'words' ? 'शब्द गिनो / shabd gino.' : 'अक्षर गिनो / akshar gino.'),
        parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
      }));
      return counts.concat(this.photos && state.photos ? this.photos.tools(state) : []);
    } catch { return []; }
  }

  // All entry points share the same final check. Queued work captures no callable or permission.
  prepare(source, id, text, expectedRevision) {
    try {
      if (!['voice', 'chat', 'panel', 'routine'].includes(source) || typeof id !== 'string' ||
          typeof text !== 'string' || !text.trim() || text.length > 12000) return null;
      const resolve = state => state.rows.find(p => source === 'voice' ? p.voice && voiceName(p) === id : p.id === id);
      const state = this._load();
      const recipe = source !== 'voice' && state.recipes.find(r => r.id === id);
      if (recipe) {
        if (!recipe.enabled || collision(recipe, state.reserved) || (expectedRevision !== undefined && state.revision !== expectedRevision)) return null;
        const steps = recipe.steps.map(s => state.rows.find(p => p.id === s.id && p.key === s.key && p.version === s.version));
        if (steps.some(p => !p?.enabled || collision(p, state.reserved))) return null;
        return () => {
          let output = text;
          for (const step of steps) {
            try {
              const current = this._load();
              if (current.revision !== state.revision) return fail(unavailable);
              output = runText(specFor(step.key), output);
            } catch { return fail(unavailable); }
          }
          return { ok: true, text: output };
        };
      }
      const row = resolve(state);
      if (!row?.enabled || collision(row, state.reserved) ||
          (expectedRevision !== undefined && state.revision !== expectedRevision)) return null;
      const revision = state.revision;
      return () => {
        try {
          const current = this._load();
          const live = resolve(current);
          if (!live?.enabled || current.revision !== revision || collision(live, current.reserved)) return fail(unavailable);
          return { ok: true, text: runText(updates.active(live, specFor(live.key)), text) };
        } catch { return fail(unavailable); }
      };
    } catch { return null; }
  }

  dispatch(...args) {
    return this.prepare(...args)?.() || fail(unavailable);
  }

  async runQueued(id, text, revision) {
    const run = this.prepare('routine', id, text, revision);
    if (!run) return fail(unavailable);
    let result;
    const job = await this.stop.enqueueJob({ title: 'Local text tool', kind: 'plugin',
      steps: [{ name: 'Run text tool', run: () => {
        result = run();
        if (!result.ok) throw Error('tool_unavailable');
      } }] });
    return job.ok && result ? result : fail(unavailable);
  }
}

module.exports = { PluginRegistry };
