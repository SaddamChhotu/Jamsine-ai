'use strict';

// Release selection is data. The original v1 package stays intact in the same atomic
// record, so older builds and a damaged selection can still use the approved baseline.
const crypto = require('node:crypto');
const { photoPackage } = require('../studio/workshop');
const { evaluateInstallGate } = require('../sandbox/auto-tester');
const { runText, textNeeds, photoStatus, photoNeeds } = require('./tool-health');
const codec = require('./photo-codec');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const releases = {
  words: {
    change: 'Treat zero-width spaces as word boundaries.',
    run: text => String(text.split(/[\s\u200b]+/u).filter(Boolean).length),
    sample: 'one\u200btwo', expected: '2',
  },
  characters: {
    change: 'Count Unicode code points without allocating an array per character.',
    run: text => { let count = 0; for (const point of text) count++; return String(count); },
    sample: 'अ🌙🌙', expected: '3',
  },
  spaces: {
    change: 'Normalize zero-width spaces and visible whitespace together.',
    run: text => text.replace(/[\s\u200b]+/gu, ' ').trim(),
    sample: '  Tea\u200b  time ', expected: 'Tea time',
  },
  unique: {
    change: 'Recognize old Mac line breaks as well as Windows and Unix lines.',
    run: text => [...new Set(text.split(/\r\n?|\n/))].join('\n'),
    sample: 'A\rA\rB', expected: 'A\nB',
  },
};
const next = '1.1.0';
const base = '1.0.0';
const fail = error => ({ ok: false, error });
const stale = 'Review expired. Refresh and check the version again.';
function candidate(row, spec, version) {
  if (row.pkg) {
    const {kib, floor, dependency} = row.pkg;
    return photoPackage(kib, floor, dependency, version);
  }
  const patch = releases[row.key];
  const run = version === next ? patch.run : spec.run;
  const code = 'module.exports = ' + run.toString() + ';';
  const cases = [{ name: 'sample', input: spec.sample, expected: spec.expected },
    { name: 'empty', input: '', expected: spec.voice ? '0' : '' }];
  if (version === next) cases.push({ name: 'upgrade', input: patch.sample, expected: patch.expected });
  const pkg = { id: row.id, name: row.name, key: row.key, version, code, cases,
    scopes: row.voice ? ['local_text','voice_count'] : ['local_text'], dependency: textNeeds };
  return { ...pkg, digest: digest(JSON.stringify(pkg)), run };
}
function active(row, spec) {
  if (row.release?.version === next) {
    const pkg = candidate(row, spec, next);
    if (row.release.digest === pkg.digest) return pkg;
  }
  return row.pkg || candidate(row, spec, base);
}
function offer(row, spec) {
  const current = active(row, spec);
  const back = current.version === next;
  const target = candidate(row, spec, back ? base : next);
  const change = row.pkg ? 'Label new JPEG filenames with the KiB limit and reject truncated inputs before decoding.' :
    releases[row.key].change;
  return {
    action: back ? 'rollback' : 'update', version: target.version, digest: target.digest,
    change: back ? 'Restore original behavior. Undo this change: ' + change : change,
    permissions: target.scopes.join(' · '), needs: row.pkg ? photoNeeds : textNeeds,
    fallback: Boolean(row.release && !back),
  };
}
async function validate(registry, pkg, photo, fresh) {
  const report = await registry.tester.runSuite({ candidateName: photo ? 'Photo copies' : 'Local text tool',
    code: pkg.code, cases: pkg.cases });
  if (!report?.canInstall || !report.isolated || !report.networkDisabled || report.mandatoryTotal !== 3 + pkg.cases.length ||
      report.codeSha256 !== digest(pkg.code).slice(0,16) || !evaluateInstallGate(report).canInstall || !fresh())
    throw Error('checks');
  if (photo) {
    const rt = codec.runtime(registry.photos.root);
    if (rt.dependency !== pkg.dependency) throw Error('runtime');
    const [plan] = await registry.photos.plans(pkg,[224982]);
    if (!fresh()) throw Error('stale');
    const sample = await codec.convert(rt,plan,null,fresh);
    return 'JPEG sample · ' + sample.bytes.length + ' bytes · Q' + sample.quality;
  }
  for (const c of pkg.cases) if (runText(pkg,c.input) !== c.expected) throw Error('sample');
  return 'Local text samples passed';
}

async function review(registry, state, req, confirm, stillFresh, spec) {
  const photo = req.kind === 'photo';
  if ((!photo && req.kind !== 'plugin') || Object.keys(req).some(k =>
      !['action','id','kind','digest','revision'].includes(k))) return fail(stale);
  const rows = photo ? state.photos : state.rows;
  const index = rows?.findIndex(r => (photo ? r.pkg.id : r.id) === req.id);
  const row = rows?.[index];
  if (!row || !row.enabled) return fail(stale);
  const original = active(row,spec);
  const info = offer(row,spec);
  if (req.action !== info.action || req.digest !== info.digest) return fail(stale);
  const target = candidate(row,spec,info.version);
  const rollback = req.action === 'rollback';
  const until = Date.now() + 300000;
  const fresh = () => {
    if (Date.now() >= until || !stillFresh()) return false;
    if (photo && photoStatus(registry.photos.root).dependency !== target.dependency) return false;
    const snap = registry.snapshot();
    const card = (photo ? snap.photos : snap.plugins)?.find(c => c.id === req.id);
    return Boolean(card && (card.usable || (rollback && card.probe?.passed === false)) &&
      card.offer?.digest === target.digest);
  };
  try {
    if (!fresh() || JSON.stringify(target.scopes) !== JSON.stringify(original.scopes)) return fail(stale);
    const evidence = await validate(registry,target,photo,fresh);
    if (!fresh()) return fail(stale);
    const checks = 3 + target.cases.length;
    const detail = [target.name + ' · v' + original.version + ' → v' + target.version, info.change,
      info.needs, 'Permissions unchanged · ' + info.permissions, 'No extra access · Local checks · ₹0',
      'Sandbox ' + checks + '/' + checks + ' · ' + evidence, 'Saved output stays unchanged. Reconnect Voice after switching.',
      'SHA-256 ' + target.digest].join('\n');
    if (!await confirm(rollback ? 'Restore previous tool' : 'Apply tool update',detail))
      return fail('Cancelled. Current tool kept.');
    if (!fresh()) return fail(stale);
    const scope = { scope:'install', resource:'tool-release:' +
      digest(JSON.stringify([state.revision, req.kind, original.digest, target.digest, req.action])) };
    if (!registry.permissions.grant({...scope, mode:'once',approvedBy:'owner_desktop'}).ok ||
        !fresh() || !registry.permissions.check({...scope,consume:true}).allowed || !fresh()) return fail(stale);
    const updated = { ...row, activation: crypto.randomBytes(12).toString('hex') };
    if (rollback) delete updated.release;
    else updated.release = { version:next, digest:target.digest };
    const updates = rows.slice();
    updates[index] = updated;
    const save = list => photo ? registry.photos.write(list) : registry._write(list);
    // Rename commits a complete validated record. Verify it again before returning success.
    const result = save(updates);
    if (!result?.ok) throw Error('write');
    try {
      const snapshot = registry.snapshot();
      const card = (photo ? snapshot.photos : snapshot.plugins)?.find(c => c.id === req.id);
      if (card?.usable && card.version === target.version && card.digest === target.digest)
        return {ok:true,version:target.version};
    } catch {}
    // Never overwrite a newer owner edit during recovery.
    const disk = photo ? registry.photos.read() : registry._read();
    if (JSON.stringify(disk) !== JSON.stringify(updates)) return fail('Registry changed. Refresh to inspect the current version.');
    save(rows);
    return fail('Verification failed. Previous tool restored.');
  } catch {
    return fail('Tool check or save failed. Refresh to verify the active version.');
  }
}
module.exports = { active, offer, review };
