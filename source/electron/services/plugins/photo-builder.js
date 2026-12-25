'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { photoPackage } = require('../studio/workshop');
const { evaluateInstallGate } = require('../sandbox/auto-tester');
const { IsolatedSandboxRunner } = require('../sandbox/isolated-runner');
const codec = require('./photo-codec');
const updates = require('./tool-updates');
const { ToolHealth, photoStatus, photoNeeds } = require('./tool-health');

const nonce = () => crypto.randomBytes(12).toString('hex');
const digest = s => crypto.createHash('sha256').update(s).digest('hex');
const stale = 'Review expired. Refresh and try again.';
const check = (ok, message = stale) => { if (!ok) throw Error(message); };
const fail = error => ({ ok: false, error });
const voiceId = r => 'jplugin_photo_' + r.activation;
const describe = pkg => 'JPEG copies ≤ ' + pkg.kib + ' KiB · quality ' + pkg.floor + '–95 · original dimensions';
const io = 'Chosen JPG/PNG only · New JPEGs in a separate folder · No upload or model · ₹0';
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);

class PhotoBuilder {
  constructor(registry, root, profile) {
    this.registry = registry;
    this.root = root;
    this.file = path.join(profile, 'photo-tools-v1.json');
    this.runner = new IsolatedSandboxRunner();
    this.health = new ToolHealth();
    this.quarantined = [];
    this.draft = null;
  }

  // Never import code from the package. Accept only exact reconstructions of this version.
  read() {
    this.quarantined = [];
    try {
      const st = fs.lstatSync(this.file);
      check(st.isFile() && st.size <= 128 * 1024);
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      check(data.schemaVersion === 1 && Array.isArray(data.tools) && data.tools.length <= 8);
      const valid = [];
      for (const r of data.tools) {
        try {
          const p = r.pkg;
          check(typeof r.enabled === 'boolean' && typeof r.activation === 'string' && /^[a-f0-9]{24}$/.test(r.activation) &&
            typeof p.dependency === 'string' && /^[a-f0-9]{64}$/.test(p.dependency) &&
            data.tools.filter(x => x?.pkg?.id === p.id || x?.activation === r.activation).length === 1 &&
            same(p, photoPackage(p.kib, p.floor, p.dependency)));
          valid.push(r);
        } catch { this.quarantined.push(r); }
      }
      this.health.forgetRemoved(valid.map(r => updates.active(r)));
      return valid.length || !data.tools.length ? valid : null;
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      return null;
    }
  }

  rows(state, runtime = photoStatus(this.root)) {
    return (state.photos || []).map(r => {
      const p = updates.active(r);
      const probe = this.health.status(p);
      const issue = runtime.issue || (runtime.dependency !== p.dependency ? 'Pillow or adapter changed. Run a new demo.' :
        probe && !probe.passed ? 'Sample failed. Check this tool again before use.' :
        this.registry.photoConflict(p,state) ? 'Name in use.' : '');
      return { needs: photoNeeds, offer: updates.offer(r), probe, kind: 'photo', name: p.name, id: p.id, version: p.version, digest: p.digest,
        description: describe(p), permissions: io, example: 'Voice → Photo copies ' + p.kib + ' KiB, quality ' + p.floor,
        enabled: r.enabled, usable: r.enabled && !issue, voice: true, issue };
    });
  }

  tools(state) {
    const runtime = photoStatus(this.root);
    if (runtime.issue) return [];
    const items = this.rows(state, runtime);
    const tools = (state.photos || []).filter((r,i) => items[i].usable).map(r => ({
      name: voiceId(r), description: describe(r.pkg) +
        '. Open this existing local photo tool on Desktop for owner selection. No files are read or saved by voice.',
      parameters: { type: 'object', properties: {} },
    }));
    if (state.registryIssue) return tools;
    return [...tools, {
      name: 'jplugin_photo_builder',
      description: 'Start a new local batch photo compressor draft (फोटो छोटा करने का टूल बनाओ). Use an existing matching tool first. Pass only target KiB as digits. Desktop approval required.',
      parameters: { type: 'object', properties: { text: { type: 'string', description: '16 to 4096 KiB, e.g. 200' } }, required: ['text'] },
    }];
  }

  route(name, text) {
    const state = this.registry._load();
    if (name === 'jplugin_photo_builder') {
      if (!state.photos || state.registryIssue || photoStatus(this.root).issue) return null;
      if (typeof text !== 'string' || !/^\d{2,4}$/.test(text) || +text < 16 || +text > 4096) return null;
      const match = state.photos?.find(r => r.pkg.kib === +text && r.pkg.floor === 75);
      return match ? (this.rows(state).some(r => r.id === match.pkg.id && r.usable) ? { id: match.pkg.id } : null) : { kib: +text };
    }
    const found = state.photos?.find(r => voiceId(r) === name);
    return found && this.rows(state).some(r => r.id === found.pkg.id && r.usable) ? { id: found.pkg.id } : null;
  }

  write(tools) {
    tools = tools.concat(this.quarantined);
    check(tools.length <= 8 && Buffer.byteLength(JSON.stringify({ schemaVersion: 1, tools })) <= 128 * 1024);
    const tmp = this.file + '.' + nonce() + '.tmp';
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ schemaVersion: 1, tools }), { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, this.file);
    try { this.registry.changed('photos'); } catch {}
    return { ok: true };
  }

  grant(scope, resource, fresh) {
    const pm = this.registry.permissions;
    const grant = { scope, resource: 'photo:' + digest(JSON.stringify(resource)) };
    check(fresh() && pm.grant({ ...grant, mode: 'once', approvedBy: 'owner_desktop' }).ok &&
      fresh() && pm.check({ ...grant, consume: true }).allowed && fresh());
  }

  async plans(pkg, sizes) {
    const result = await this.runner.runCandidate({ code: pkg.code, cases: sizes.map(input => ({ input })) });
    check(result.ok && result.isolated && result.envKeysCount === 0 && result.networkDisabled &&
      result.results.length === sizes.length && result.results.every((r,i) => r.passed &&
        same(r.actual, sizes[i] >= (pkg.version === '1.1.0' ? 4 : 1) && sizes[i] <= 20971520 ? pkg.cases[0].expected : null)), 'Sandbox plan rejected.');
    return result.results.map(r => r.actual);
  }

  async demo(req, state, fresh) {
    this.draft = null;
    const existing = state.photos.find(r => r.pkg.kib === req.kib && r.pkg.floor === req.floor);
    if (existing) return { ok: true, existing: existing.pkg.id };
    // Existing skills operate on text only and cannot compose a JPEG encoder.
    const rt = codec.runtime(this.root);
    const pkg = photoPackage(req.kib, req.floor, rt.dependency);
    check(!this.quarantined.some(r => r?.pkg?.id === pkg.id), "A damaged record already reserves this preset.");
    check(!this.registry.photoConflict(pkg, state), 'Name already in use. Check My tools.');
    check(state.photos.length + this.quarantined.length < 8, 'Up to eight photo presets are supported.');
    const report = await this.registry.tester.runSuite({ candidateName: pkg.name, code: pkg.code, cases: pkg.cases });
    if (!(report?.canInstall && evaluateInstallGate(report).canInstall && report.isolated && report.networkDisabled &&
        report.mandatoryTotal === 5 && report.codeSha256 === digest(pkg.code).slice(0,16))) {
      return { ok: false, error: 'Draft only. Mandatory sandbox checks did not pass.', code: pkg.code };
    }
    check(fresh());
    const [plan] = await this.plans(pkg, [224982]);
    check(fresh());
    const sample = await codec.convert(rt, plan, null, fresh);
    check(fresh() && codec.runtime(this.root).dependency === pkg.dependency);
    const token = nonce();
    this.draft = { pkg, token, revision: state.revision, expires: Date.now() + 300000 };
    return { ok: true, token, name: pkg.name, version: pkg.version, description: describe(pkg), permissions: io,
      digest: pkg.digest, code: pkg.code, tests: pkg.cases, preview: sample.bytes.toString('base64'),
      before: sample.inputBytes, after: sample.bytes.length, quality: sample.quality };
  }

  async install(req, state, fresh, confirm) {
    const d = this.draft;
    this.draft = null;
    check(Object.keys(req).every(k => ['action','token','digest','revision'].includes(k)));
    check(d && d.token === req.token && req.digest === d.pkg.digest && d.revision === state.revision);
    const pkg = d.pkg;
    check(same(pkg, photoPackage(pkg.kib, pkg.floor, pkg.dependency)));
    const current = () => fresh() && Date.now() < d.expires && codec.runtime(this.root).dependency === pkg.dependency;
    check(current());
    const detail = [pkg.name + ' v' + pkg.version, describe(pkg), io, photoNeeds, 'Sandbox 5/5 · Sample verified',
      'Voice may open this preset on Desktop. A separate selection and confirmation are required to create files.',
      'Package SHA-256 ' + pkg.digest].join('\n');
    check(await confirm('Install photo tool', detail), 'Installation cancelled.');
    this.grant('install', [pkg.digest, state.revision, d.token], current);
    this.write([...state.photos, { pkg, activation: nonce(), enabled: true }]);
    check(this.registry.snapshot().photos?.some(p => p.digest === pkg.digest && p.usable),
      'Installed but unavailable. Review My tools.');
    return { ok: true };
  }

  async request(req, ui) {
    try {
      check(!('files' in req) && !('folder' in req) && !('code' in req) && !('path' in req));
      const state = this.registry._load();
      check(state.photos, 'Photo registry unavailable. Existing data was preserved.');
      const fresh = () => {
        try { return ui.active() && this.registry._load().revision === state.revision; } catch { return false; }
      };
      check(req.revision === state.revision && fresh());
      if (req.action === 'discard') {
        if (this.draft?.token === req.token) this.draft = null;
        return { ok: true };
      }
      if (req.action === 'demo' || req.action === 'install') check(!state.registryIssue, state.registryIssue);
      if (req.action === 'demo') return await this.demo(req, state, fresh);
      if (req.action === 'install') return await this.install(req, state, fresh, ui.confirm);
      const row = state.photos.find(r => r.pkg.id === req.id);
      check(row);
      if (req.action === 'health') {
        const ok = await this.health.probe(this, updates.active(row), fresh);
        return ok ? { ok: true } : fail('Sample unavailable. Check the runtime and retry.');
      }
      if (req.action === 'remove') {
        check(await ui.confirm('Remove photo tool', row.pkg.name + '\nYour photos and copies stay in place.'), 'Cancelled.');
        check(fresh());
        return this.write(state.photos.filter(r => r !== row));
      }
      const card = this.rows(state).find(r => r.id === req.id);
      if (req.action === 'toggle') {
        check(typeof req.enabled === 'boolean' && (!req.enabled || !card.issue));
        row.enabled = req.enabled;
        row.activation = nonce();
        check(fresh());
        return this.write(state.photos);
      }
      check(req.action === 'run' && card.usable);
      const pkg = updates.active(row);
      return await this.batch(pkg, ui, () => fresh() && this.health.status(pkg)?.passed !== false);
    } catch (e) {
      return fail(e.code || e instanceof TypeError ? 'Photo tool unavailable. Check the selected files and runtime.' : e.message);
    }
  }

  async batch(pkg, ui, fresh) {
    const files = await ui.pick(false);
    check(fresh() && Array.isArray(files) && files.length && files.length <= 20, 'Choose 1–20 photos.');
    const inputs = files.map(file => ({ file, stamp: codec.inspect(file) }));
    const folder = (await ui.pick(true))?.[0];
    check(folder && fresh(), 'No destination selected.');
    const dest = codec.inspect(folder, true);
    check(files.every(f => codec.inspect(path.dirname(f), true) !== dest), 'Choose a different output folder.');
    const rt = codec.runtime(this.root);
    check(rt.dependency === pkg.dependency && fresh());
    const text = [describe(pkg), 'Read ' + files.length + ' photos and create new copies only. No upload.',
      ...files, 'Destination', folder, 'No overwrite. Transparency becomes white. Metadata is removed.'].join('\n');
    check(await ui.confirm('Create JPEG copies', text), 'Cancelled. No files changed.');
    const scope = [pkg.digest, inputs, folder, dest];
    this.grant('read', scope, fresh);
    this.grant('save', scope, fresh);
    const plans = await this.plans(pkg, inputs.map(i => Number(i.stamp.split('/').at(-1))));
    check(fresh());
    const results = inputs.map(i => ({ name: path.basename(i.file), error: 'Stopped before processing' }));
    const job = await this.registry.stop.enqueueJob({ title: 'Create JPEG copies', kind: 'plugin',
      steps: inputs.map(({file,stamp}, i) => ({ name: 'Photo ' + (i+1), run: async ({canProceed}) => {
        const active = () => canProceed() && fresh();
        check(active());
        try {
          check(plans[i], 'Empty or over 20 MiB.');
          check(codec.runtime(this.root).dependency === pkg.dependency, 'Dependency changed.');
          const result = await codec.convert(rt, plans[i], codec.readPhoto(file, stamp), active);
          check(active() && codec.runtime(this.root).dependency === pkg.dependency, 'Stopped.');
          const output = codec.saveCopy(folder, dest, file, result.bytes, pkg.version === '1.1.0' ? pkg.kib : undefined);
          results[i] = { name: path.basename(file), output, size: result.bytes.length, quality: result.quality };
        } catch (e) {
          results[i].error = e.code ? 'File unavailable' : e.message;
          if (active()) return { detail: 'Skipped photo ' + (i+1) + '. No verified copy.' };
          check(active());
        }
      }})) });
    const saved = results.filter(r => r.output).length;
    return { ok: true, results, total: results.length, saved, skipped: results.length - saved, stopped: !job.ok };
  }
}
module.exports = { PhotoBuilder };
