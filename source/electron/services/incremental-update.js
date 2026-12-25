'use strict';
const fs = process.versions.electron ? require('original-fs') : require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const JSZip = require('jszip');
const sha = /^[a-f0-9]{64}$/;

function validResource(name) {
  if (typeof name !== 'string' || name.length > 240) return false;
  if (name === 'wake_word_bg.py' || name === 'mobile/jasmine-mobile.apk') return true;
  return /^(?:jasmine-voice|jasmine-computer|public)\/.+\.(?:py|toml|txt|md|onnx|ico|png|svg|jpg|webp|wav|json)$/i.test(name)
    && name.split('/').every(s => /^[\w@+-][\w@+ .-]*$/.test(s) && !/[ .]$/.test(s)
      && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(s));
}

async function fileHash(file) {
  const h = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) h.update(chunk);
  return h.digest('hex');
}

// Only construct a new bundle in staging. The live ASAR stays open read-only.
async function rebuild(src, dst, plan, literals) {
  const input = await fs.promises.open(src, 'r');
  try {
    const oldSize = (await input.stat()).size;
    const output = await fs.promises.open(dst, 'wx');
    try {
      let written = 0, pos = 0;
      const buf = Buffer.allocUnsafe(1024 * 1024);
      for (const [from, length] of plan.chunks) {
        if (!Number.isSafeInteger(from) || !Number.isSafeInteger(length) || from < -1 || length <= 0 ||
            written + length > plan.size || (from === -1 ? pos + length > literals.length : from + length > oldSize)) {
          throw new Error('Invalid delta range');
        }
        for (let i = 0; i < length;) {
          const n = Math.min(buf.length, length - i);
          if (from === -1) {
            literals.copy(buf, 0, pos, pos + n);
            pos += n;
          } else if ((await input.read(buf, 0, n, from + i)).bytesRead !== n) throw new Error('Short ASAR read');
          if ((await output.write(buf, 0, n)).bytesWritten !== n) throw new Error('Short ASAR write');
          written += n;
          i += n;
        }
      }
      if (written !== plan.size || pos !== literals.length) throw new Error('Incomplete desktop patch');
      await output.sync();
    } finally { await output.close(); }
  } finally { await input.close(); }
}

async function stageDelta(archive, stageDir, resourcesDir, base, version) {
  const zip = await JSZip.loadAsync(await fs.promises.readFile(archive));
  const plan = JSON.parse(await zip.file('delta.json').async('string'));
  if (plan.format !== 1 || plan.base !== base || plan.version !== version ||
      !Array.isArray(plan.files) || plan.files[0]?.name !== 'app.asar' || !Array.isArray(plan.chunks) ||
      !Number.isSafeInteger(plan.size) || plan.size < 24 || plan.size > 1024 ** 3) throw new Error('Incompatible desktop patch');
  const seen = new Set();
  for (const [i, item] of plan.files.entries()) {
    if ((i && !validResource(item.name)) || !sha.test(item.after) || (!(i && item.before === null) && !sha.test(item.before))
        || seen.has(item.name.toLowerCase())) throw new Error('Invalid desktop patch file');
    seen.add(item.name.toLowerCase());
    const src = path.join(resourcesDir, item.name);
    const dst = path.join(stageDir, item.name);
    if ((fs.existsSync(src) ? await fileHash(src) : null) !== item.before) {
      throw new Error('Installed file differs. Rebuild the patch for this installation: ' + item.name);
    }
    await fs.promises.mkdir(path.dirname(dst), { recursive: true });
    if (i === 0) await rebuild(src, dst, plan, await zip.file('literal.bin').async('nodebuffer'));
    else await fs.promises.writeFile(dst, await zip.file('resource-' + i).async('nodebuffer'), {flag:'wx'});
    if (await fileHash(dst) !== item.after) throw new Error('Rebuilt file checksum mismatch: ' + item.name);
  }
  const manifest = JSON.stringify({ base, version, files: plan.files });
  await fs.promises.writeFile(path.join(stageDir, 'install.json'), manifest, {flag:'wx'});
  return crypto.createHash('sha256').update(manifest).digest('hex');
}

module.exports = { validResource, stageDelta };
