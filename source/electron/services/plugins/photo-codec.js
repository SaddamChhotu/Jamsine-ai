'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const workerHash = '84b14f575c9d8f75b7edf1dea8b6336059415a2859241505c274196fdebcfe72';

function runtime(root) {
  const env = path.join(root, 'voice-runtime/venv');
  const python = path.join(env, 'Scripts/python.exe');
  const worker = path.join(root, 'jasmine-voice/jasmine_voice/photo_batch.py');
  const pil = path.join(env, 'Lib/site-packages/PIL');
  const files = [python, worker, ...['__init__.py','Image.py','ImageOps.py','JpegImagePlugin.py',
    'PngImagePlugin.py','_imaging.cp311-win_amd64.pyd'].map(f => path.join(pil,f))];
  const hashes = files.map(file => {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size > 16 * 1024 * 1024) throw Error('Photo dependency unavailable.');
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  });
  if (hashes[1] !== workerHash) throw Error('Photo adapter changed.');
  const dependency = crypto.createHash('sha256').update(hashes.join('|')).digest('hex');
  const version = file => {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size > 8192) throw Error('Missing runtime metadata.');
    return fs.readFileSync(file, 'utf8');
  };
  if (dependency !== 'c34fe00aee084d5b9d7f0ef747b62bc068b7f2ae1d775a0f52bfb4aa7315f049' ||
      !/^version_info = 3\.11\.15\r?$/m.test(version(path.join(env,'pyvenv.cfg'))) ||
      !/^__version__ = "12\.3\.0"\r?$/m.test(version(path.join(pil,'_version.py'))))
    throw Error('Bundled photo runtime needs repair.');
  return { python, worker, dependency };
}

// Only the trusted bundled adapter sees pixels. Generated JS never receives image bytes or paths.
function convert(rt, plan, input, active) {
  return new Promise((resolve, reject) => {
    const child = spawn(rt.python, ['-I','-B','-S',rt.worker], {
      env: { SystemRoot: process.env.SystemRoot }, cwd: path.dirname(rt.python),
      windowsHide: true, stdio: ['pipe','pipe','ignore'],
    });
    let output = '', done = false;
    function finish(error, value) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      clearInterval(refresh);
      if (error) { child.kill(); reject(Error(error)); } else resolve(value);
    }
    const timeout = setTimeout(() => finish('Photo timed out.'), 12000);
    const refresh = setInterval(() => { if (!active()) finish('Stopped.'); }, 150);
    child.on('error', () => finish('Photo runtime unavailable.'));
    child.stdin.on('error', () => finish('Photo runtime unavailable.'));
    child.stdout.on('data', chunk => {
      output += chunk.toString('ascii');
      if (output.length > 6 * 1024 * 1024) finish('Photo result exceeded the limit.');
    });
    child.on('close', code => {
      if (done) return;
      try {
        if (code || !active()) return finish('Photo operation interrupted.');
        const info = JSON.parse(output);
        if (info.error) return finish(info.error);
        const bytes = Buffer.from(info.jpeg, 'base64');
        if (bytes.length < 4 || bytes.length > plan.maxBytes || bytes.readUInt16BE(0) !== 0xffd8 ||
            bytes.readUInt16BE(bytes.length - 2) !== 0xffd9 || !plan.qualities.includes(info.quality) ||
            info.inputBytes !== (input ? input.length : 224982) ||
            (!input && String(info.dimensions) !== '360,208')) return finish('JPEG verification failed.');
        finish(null, { bytes, quality: info.quality, inputBytes: info.inputBytes, dimensions: info.dimensions });
      } catch { finish('Could not verify photo output.'); }
    });
    child.stdin.write(JSON.stringify({ ...plan, demo: !input }) + '\n');
    child.stdin.end(input || undefined);
  });
}

function inspect(file, folder = false) {
  if (!path.isAbsolute(file) || file.startsWith('\\\\') || path.normalize(file) !== file ||
      /[:\x00-\x1f]/.test(file.slice(path.parse(file).root.length)) ||
      fs.realpathSync.native(file).toLowerCase() !== file.toLowerCase()) throw Error('Choose local files without links.');
  for (let p = file; p !== path.dirname(p); p = path.dirname(p)) {
    if (fs.lstatSync(p).isSymbolicLink()) throw Error('Links are unavailable.');
  }
  const stat = fs.lstatSync(file, { bigint: true });
  if (folder ? !stat.isDirectory() : (!stat.isFile() || stat.nlink !== 1n || !/\.(png|jpe?g)$/i.test(file)))
    throw Error('Choose regular PNG or JPEG files.');
  return [stat.dev, stat.ino, ...(folder ? [] : [stat.mtimeNs,stat.size])].join('/');
}

function readPhoto(file, identity) {
  if (inspect(file) !== identity) throw Error('Input changed.');
  const fd = fs.openSync(file, 'r');
  try {
    const st = fs.fstatSync(fd, { bigint: true });
    if ([st.dev,st.ino,st.mtimeNs,st.size].join('/') !== identity) throw Error('Input changed.');
    if (st.size < 1n || st.size > 20971520n) throw Error('Empty or over 20 MiB.');
    const bytes = Buffer.alloc(Number(st.size));
    if (fs.readSync(fd, bytes, 0, bytes.length, 0) !== bytes.length || inspect(file) !== identity)
      throw Error('Input changed.');
    return bytes;
  } finally { fs.closeSync(fd); }
}

function saveCopy(folder, identity, file, bytes, labelKiB) {
  const stem = path.parse(file).name.slice(0, 110);
  for (let n = 1; n <= 500; n++) {
    if (inspect(folder, true) !== identity) throw Error('Folder changed.');
    const label = Number.isInteger(labelKiB) ? '-' + labelKiB + 'KiB' : '';
    const name = stem + '-copy' + label + (n === 1 ? '' : '-' + n) + '.jpg';
    try {
      fs.writeFileSync(path.join(folder, name), bytes, { flag: 'wx', mode: 0o600 });
      return name;
    } catch (e) { if (e.code !== 'EEXIST') throw Error('Write failed. Check the destination.'); }
  }
  throw Error('No free copy name.');
}
module.exports = { runtime, convert, inspect, readPhoto, saveCopy };
