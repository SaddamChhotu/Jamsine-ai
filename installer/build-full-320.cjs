'use strict';
// Local, test-only full Setup. No patch publication, app launch or version bump.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const version = '3.20.0';
const exe = 'Jasmine AI.exe';
const archive = 'resources/app.asar';
const apk = 'resources/mobile/jasmine-mobile.apk';
const pinFile = fs.readFileSync(path.join(__dirname,'jasmine-320-pins.isi'),'utf8');
function pin(key, numeric=false) {
  const rows = pinFile.split(/\r?\n/).filter(line=>line.startsWith('#define '+key+' '));
  if (rows.length !== 1) throw Error('Missing or duplicate build pin: '+key);
  const value=rows[0].split(' ')[2];
  if (numeric && /^\d+$/.test(value)) return Number(value);
  if (!numeric && /^"[a-f0-9]{64}"$/.test(value)) return value.slice(1,-1);
  throw Error('Invalid build pin: '+key);
}
const archiveEntries=pin('ArchiveEntries',true);
const pinned = { [exe]:pin('ExeHash'), [archive]:pin('AppHash'), [apk]:pin('MobileHash') };
const companions = [
  'resources/jasmine-voice/server.py',
  ...['agent', 'agent_service', 'config', 'gemini_relay', 'pipeline', 'screen', 'hands', 'work', 'task_plan', 'win_tools']
    .map(name => 'resources/jasmine-voice/jasmine_voice/' + name + '.py'),
  ...['runner', 'target_guard', 'esc_guard', 'overlay_hud'].map(name => 'resources/jasmine-computer/' + name + '.py'), 'resources/public/jasmine-features.txt'
];
const marker = '#error Run Build-Desktop-Setup.cmd to verify and insert program file hashes';
const read = name => fs.readFileSync(path.join(root, name));
const sha = data => createHash('sha256').update(data).digest('hex');

function check(ok, why) {
  if (!ok) throw new Error(why);
}

function verifyArchive(bytes, readFile) {
  const payload = 8 + bytes.readUInt32LE(4);
  const headerEnd = 16 + bytes.readUInt32LE(12);
  check(headerEnd <= payload && payload <= bytes.length, 'Bad archive header');
  const header = JSON.parse(bytes.toString('utf8', 16, headerEnd));
  const native = {};
  let count = 0;
  function walk(directory, prefix) {
    for (const [name, item] of Object.entries(directory.files)) {
      check(!/[\\/:]/.test(name) && name !== '.' && name !== '..' && name, 'Invalid ASAR path');
      const rel = prefix + name;
      if (item.files) {
        walk(item, rel + '/');
        continue;
      }
      const src = readFile('source/' + rel);
      const digest = sha(src);
      check(item.size === src.length && digest === item.integrity?.hash, 'Source mismatch: ' + rel);
      if (item.unpacked) {
        // The existing Windows package excludes Linux and macOS robotjs prebuilds.
        if (!/darwin|linux/i.test(rel)) {
          const target = archive + '.unpacked/' + rel;
          check(sha(readFile(target)) === digest, 'Native module mismatch: ' + rel);
          native[target] = digest;
        }
      } else {
        const start = payload + Number(item.offset);
        check(Number.isSafeInteger(start) && start >= payload && start + item.size <= bytes.length &&
          bytes.subarray(start, start + item.size).equals(src), 'ASAR content mismatch: ' + rel);
      }
      count++;
    }
  }
  walk(header, '');
  check(count === archiveEntries && Object.keys(native).length > 0, 'Unexpected archive inventory');
  return { count, native };
}

function inspect(readFile = read) {
  check(JSON.parse(readFile('source/package.json').toString()).version === version, 'Wrong source version');
  const bytes = readFile(archive);
  const files = {};
  for (const [name, expected] of Object.entries(pinned)) {
    const data = name === archive ? bytes : readFile(name === exe ? 'installer/bundle-320/' + exe : name);
    check(sha(data) === expected, 'Unexpected release input: ' + name);
    files[name] = expected;
  }
  check(sha(readFile(exe)) === pinned[exe], 'Project shortcut target differs from Setup launcher');
  const { count, native } = verifyArchive(bytes, readFile);
  for (const rel of companions) {
    const data = readFile(rel);
    check(data.length > 0, 'Empty input: ' + rel);
    files[rel] = sha(data);
  }
  for (const runtime of ['voice-runtime', 'computer-runtime']) {
    const cfg = readFile('resources/' + runtime + '/venv/pyvenv.cfg').toString();
    check(/^\s*home ?=/im.test(cfg), 'Invalid Python home: ' + runtime);
  }
  check(readFile('resources/python-runtime/python/python.exe').length, 'Missing Python');
  return { version, count, files: { ...files, ...native } };
}

function render(template, files) {
  check(template.split(marker).length === 2 && template.includes('#define MyAppVersion "' + version + '"') &&
    template.includes('#include "jasmine-320-pins.isi"') &&
    template.includes("CurrentArchive = '{#AppHash}';") &&
    template.includes('Source: "{#MyAppSource}\\resources\\app.asar";') &&
    !template.includes('bundle-320\\app.asar'), 'Wrong full Setup template');
  if (files[archive]) check(files[archive]===pinned[archive],'Archive pin mismatch');
  const lines = Object.entries(files).map(([name, digest]) => {
    check(/^[a-zA-Z0-9@_./ +()-]+$/.test(name) && !name.split('/').includes('..') &&
      /^[a-f0-9]{64}$/.test(digest), 'Unsafe manifest entry');
    return "  CheckProgramFile(BackupDir, '" + name.replaceAll('/', '\\') + "', '" + digest + "');";
  });
  return template.replace(marker, () => lines.join('\r\n'));
}

function hashSetup(output) {
  const hash = createHash('sha256');
  const block = Buffer.allocUnsafe(1024 * 1024);
  const fd = fs.openSync(output, 'r');
  try {
    for (;;) {
      const size = fs.readSync(fd, block, 0, block.length, null);
      if (!size) return hash.digest('hex');
      hash.update(block.subarray(0, size));
    }
  } finally { fs.closeSync(fd); }
}

function build(compiler) {
  const manifest = inspect();
  const template = read('installer/jasmine-320.iss').toString('utf8');
  const script = render(template, manifest.files);
  check(read('installer/jasmine-320-pins.isi').toString('utf8')===pinFile,'Build pins changed');
  const ideFiles = read('installer/jasmine-320-files.isi').toString('utf8');
  for (const rel of Object.keys(manifest.files)) {
    check(ideFiles.includes("'" + rel.replaceAll('/', '\\') + "'"),'IDE manifest missing: '+rel);
  }
  console.log('Verified ASAR entries: %d. Setup file checks: %d.', manifest.count, Object.keys(manifest.files).length);
  if (compiler === '--check') return;
  check(compiler && path.isAbsolute(compiler) && path.basename(compiler).toLowerCase() === 'iscc.exe',
    'Use Build-Desktop-Setup.cmd or pass --check');
  const parent = path.join(__dirname, 'candidates');
  fs.mkdirSync(parent, { recursive: true });
  const work = fs.mkdtempSync(path.join(parent, 'building-'));
  const scriptPath = path.join(__dirname, '.' + path.basename(work) + '.iss');
  const filename = 'Jasmine-AI-Setup-' + version + '-TEST.exe';
  const output = path.join(work, filename);
  fs.writeFileSync(scriptPath, script, { flag: 'wx' });
  try {
    execFileSync(compiler, ['/O' + work, scriptPath], { stdio: 'inherit', windowsHide: true });
    check(read('installer/jasmine-320-pins.isi').toString('utf8')===pinFile && JSON.stringify(inspect()) === JSON.stringify(manifest) &&
      read('installer/jasmine-320.iss').toString('utf8') === template, 'Inputs changed during compilation');
    check(fs.statSync(output).size > 0, 'Empty Setup');
    manifest.installerSHA256 = hashSetup(output);
    fs.writeFileSync(path.join(work, 'TEST-manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx' });
    const destination = path.join(parent, 'TEST-' + path.basename(work).slice('building-'.length));
    fs.renameSync(work, destination);
    console.log('Isolated Windows testing only: ' + path.join(destination, filename));
  } finally {
    fs.unlinkSync(scriptPath);
  }
}

module.exports = { inspect, render, verifyArchive, build, pin, archiveEntries };
if (require.main === module) {
  try { build(process.argv[2]); }
  catch (error) { console.error('Setup blocked: ' + error.message); process.exitCode = 1; }
}
