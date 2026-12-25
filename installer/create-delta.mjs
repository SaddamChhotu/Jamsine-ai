import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const JSZip = require('../source/node_modules/jszip');
const { validResource } = require('../source/electron/services/incremental-update.js');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

// ASAR offsets are relative to the end of the padded header. Reuse file bytes
// by content, even when a new header or an inserted file moved their offsets.
function readBundle(file) {
  const bytes = fs.readFileSync(file);
  const start = 8 + bytes.readUInt32LE(4);
  const index = JSON.parse(bytes.subarray(16, 16 + bytes.readUInt32LE(12)));
  const files = [];
  function walk(dir, prefix) {
    for (const [key, item] of Object.entries(dir.files)) {
      const name = prefix + key;
      if (item.files) walk(item, name + '/');
      else if (item.offset != null && item.size) {
        const pos = start + Number(item.offset);
        const data = bytes.subarray(pos, pos + item.size);
        if (data.length !== item.size) throw new Error('Truncated ASAR');
        files.push({ name, pos, data, sha: hash(data) });
      }
    }
  }
  walk(index, '');
  const pkg = JSON.parse(files.find(f => f.name === 'package.json').data);
  if (pkg.name !== 'jasmine_ai') throw new Error('Expected a Jasmine desktop installation');
  return { bytes, files: files.sort((a,b) => a.pos - b.pos), version: pkg.version, start };
}

export function installedVersion(resources) {
  const base = readBundle(path.join(resources, 'app.asar'));
  if (!base.files.some(f => f.name === 'electron/services/incremental-update.js')) {
    throw new Error('Install the first incremental-capable Jasmine Setup once before creating small updates.');
  }
  return base.version;
}

function externalFiles(root) {
  const result = new Map();
  function visit(name) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) return;
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) throw new Error('Unexpected link: ' + name);
    if (stat.isDirectory()) {
      for (const leaf of fs.readdirSync(file).sort()) {
        if (/^(?:__pycache__|voice-lab|\.git|\.venv)$|\.(?:pyc|log|tmp)$/i.test(leaf)) continue;
        visit(name + '/' + leaf);
      }
    } else if (stat.isFile() && validResource(name)) result.set(name, hash(fs.readFileSync(file)));
  }
  for (const name of ['wake_word_bg.py', 'jasmine-voice', 'jasmine-computer', 'public', 'mobile/jasmine-mobile.apk']) visit(name);
  return result;
}

export async function createDelta(baseDir, newDir, newAsar, version) {
  const old = readBundle(path.join(baseDir, 'app.asar'));
  const next = readBundle(newAsar);
  if (next.version !== version) throw new Error('Bundle and release version differ');
  const byHash = new Map(old.files.map(f => [f.sha, f]));
  const byName = new Map(old.files.map(f => [f.name, f]));
  const chunks = [], literals = [];
  function append(from, length) {
    if (!length) return;
    const last = chunks.at(-1);
    if (last && (from === -1 ? last[0] === -1 : last[0] >= 0 && last[0]+last[1] === from)) last[1] += length;
    else chunks.push([from, length]);
  }
  function insert(data) { if (data.length) { literals.push(data); append(-1, data.length); } }
  let cursor = 0;
  for (const f of next.files) {
    // Electron ASAR deduplicates identical contents at the same offset.
    if (f.pos + f.data.length <= cursor) continue;
    if (cursor > f.pos) throw new Error('Overlapping ASAR entries');
    insert(next.bytes.subarray(cursor, f.pos));
    const same = byHash.get(f.sha);
    const prior = byName.get(f.name);
    if (same) append(same.pos, f.data.length);
    else if (prior && f.data.length > 4096) {
      const n = Math.min(prior.data.length, f.data.length);
      let left = 0, right = 0;
      while (left < n && prior.data[left] === f.data[left]) left++;
      while (right < n-left && prior.data.at(-1-right) === f.data.at(-1-right)) right++;
      append(prior.pos, left);
      insert(f.data.subarray(left, f.data.length - right));
      append(prior.pos + prior.data.length - right, right);
    } else insert(f.data);
    cursor = f.pos + f.data.length;
  }
  insert(next.bytes.subarray(cursor));
  const zip = new JSZip();
  zip.file('literal.bin', Buffer.concat(literals));
  const before = externalFiles(baseDir), after = externalFiles(newDir);
  for (const name of before.keys()) {
    if (!after.has(name)) throw new Error('Resource removal requires a full release: ' + name);
  }
  const files = [{ name: 'app.asar', before: hash(old.bytes), after: hash(next.bytes) }];
  for (const [name, sha] of after) {
    if (sha === before.get(name)) continue;
    const data = fs.readFileSync(path.join(newDir, name));
    if (hash(data) !== sha) throw new Error('Resource changed during publication: ' + name);
    zip.file('resource-' + files.length, data);
    files.push({ name, before: before.get(name) || null, after: sha });
  }
  const plan = { format: 1, base: old.version, version, files, chunks, size: next.bytes.length };
  zip.file('delta.json', JSON.stringify(plan));
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: {level: 6} });
  return { bytes, plan, sha256: hash(bytes) };
}
