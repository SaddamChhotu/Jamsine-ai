'use strict';

const vm = require('node:vm');
const codec = require('./photo-codec');

// Only trusted built-in functions enter this context. Never compile a user's manifest.
function runText(spec, input) {
  if (typeof input !== 'string' || input.length > 12000) throw Error('Invalid text input');
  const result = vm.runInNewContext('(' + spec.run.toString() + ')(text)',
    Object.assign(Object.create(null), { text: input }), {
      timeout: 250, contextCodeGeneration: { strings: false, wasm: false }, microtaskMode: 'afterEvaluate',
    });
  if (typeof result !== 'string' || result.length > 12000) throw Error('Unexpected text result');
  return result;
}

const textNeeds = 'JavaScript · Node ' + process.versions.node + ' · isolated context · no external libraries';
const photoNeeds = 'Python 3.11.15 · Pillow 12.3.0 · isolated JPEG worker';
function photoStatus(root) {
  try {
    const { dependency } = codec.runtime(root);
    return { needs: photoNeeds, dependency, issue: '' };
  } catch {
    return { needs: photoNeeds, issue: 'Python, Pillow or the JPEG worker is missing or changed. Restore the bundled runtime and recheck.' };
  }
}

class ToolHealth {
  constructor() { this.probes = new Map(); }
  // A toggle revokes the Voice handle, not the sample result for this exact package.
  status(pkg) { return this.probes.get(pkg.digest); }
  forgetRemoved(packages) {
    const active = new Set(packages.map(pkg => pkg.digest));
    for (const key of this.probes.keys()) if (!active.has(key)) this.probes.delete(key);
  }

  async probe(builder, pkg, fresh) {
    const key = pkg.digest;
    let passed = false;
    try {
      const rt = codec.runtime(builder.root);
      if (rt.dependency !== pkg.dependency || !fresh()) throw Error();
      const [plan] = await builder.plans(pkg, [224982]);
      if (!fresh()) return false;
      await codec.convert(rt, plan, null, fresh);
      passed = codec.runtime(builder.root).dependency === pkg.dependency;
    } catch { /* retain no paths, samples or exception text */ }
    if (!fresh()) return false;
    this.probes.set(key, { passed, checkedAt: Date.now() });
    try { builder.registry.changed('health'); } catch {}
    return passed;
  }
}
module.exports = { ToolHealth, runText, textNeeds, photoNeeds, photoStatus };
