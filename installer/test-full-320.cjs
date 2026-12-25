'use strict';
// Offline regression tests. No registry, app profile, compiler or installer execution.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { inspect, render, verifyArchive, pin, archiveEntries } = require('./build-full-320.cjs');
const template = fs.readFileSync(path.join(__dirname, 'jasmine-320.iss'), 'utf8');
const launcher = fs.readFileSync(path.join(__dirname, '..', 'Build-Desktop-Setup.cmd'), 'utf8');
const old = fs.readFileSync(path.join(__dirname, 'jasmine-ai.iss'), 'utf8');
const shaA = '559aead08264d5795d3909718cdd05abd49572e84fe55590eef31a88a08fdffd';
const current = pin('AppHash');
const files = { 'resources/app.asar': current, 'resources/jasmine-computer/runner.py': shaA };

test('IDE and command-line builders agree on pinned inputs and the shortcut launcher', () => {
  const ide = fs.readFileSync(path.join(__dirname, 'jasmine-320-test.iss'), 'utf8');
  const builder = fs.readFileSync(path.join(__dirname, 'build-full-320.cjs'), 'utf8');
  assert.ok(ide.includes('#include "jasmine-320-pins.isi"'));
  assert.ok(builder.includes('jasmine-320-pins.isi'));
  for (const key of ['ExeHash','AppHash','MobileHash','EarlierSetupHash','PatchedDesktopHash','PriorDesktopHash']) assert.match(pin(key),/^[a-f0-9]{64}$/);
  assert.equal(archiveEntries,4662);
  assert.ok(ide.includes('ProjectHash("Jasmine AI.exe") != ExeHash'));
  assert.ok(ide.includes('ProjectHash("installer\\bundle-320\\Jasmine AI.exe") != ExeHash'));
  assert.ok(builder.includes('sha(readFile(exe)) === pinned[exe]'));
  assert.ok(ide.includes('#include "jasmine-320.iss"'));
  assert.ok(ide.includes('candidates\\IDE-TEST-'));
});

test('IDE file checks cover the launcher, archive, mobile, sixteen companions and five native files', () => {
  const fileList = fs.readFileSync(path.join(__dirname, 'jasmine-320-files.isi'), 'utf8');
  const paths = [...fileList.matchAll(/CheckProgramFile\(BackupDir, '([^']+)'/g)].map(m => m[1]);
  assert.equal(new Set(paths).size, 24);
  assert.equal(paths.length, 24);
  for (const rel of ['Jasmine AI.exe', 'resources\\app.asar', 'resources\\mobile\\jasmine-mobile.apk',
    ...['runner', 'target_guard', 'esc_guard', 'overlay_hud'].map(name => 'resources\\jasmine-computer\\' + name + '.py'), 'resources\\public\\jasmine-features.txt',
    'resources\\jasmine-voice\\server.py',
    ...['agent', 'agent_service', 'config', 'pipeline', 'gemini_relay', 'screen', 'hands', 'work', 'task_plan', 'win_tools']
      .map(name => 'resources\\jasmine-voice\\jasmine_voice\\' + name + '.py')]) assert.ok(paths.includes(rel));
  assert.equal(paths.filter(n => n.endsWith('.node')).length, 5);
  assert.ok(template.includes('#include "jasmine-320-files.isi"'));
});

test('launcher routes only to the isolated full builder', () => {
  assert.match(launcher, /installer\\build-full-320\.cjs/);
  assert.doesNotMatch(launcher, /publish-update|PreparedBundle|\.iss/i);
  assert.match(old, /#if MyAppVersion == "3\.20\.0"\s+#error/);
  assert.match(template, /^OutputBaseFilename=.*-TEST$/m);
});

test('installer keeps identity, previous folder and task selections', () => {
  assert.equal(template.match(/^AppId=.+$/m)[0], old.match(/^AppId=.+$/m)[0]);
  for (const setting of ['UsePreviousAppDir=yes', 'UsePreviousTasks=yes', 'PrivilegesRequired=lowest',
    'CloseApplications=no', 'RestartApplications=no']) assert.ok(template.includes(setting));
  assert.doesNotMatch(template, /taskkill|unins\d+\.exe|\[InstallDelete\]|\{userappdata\}|\{userdocs\}/i);
});

test('patched archive rather than stale DisplayVersion determines eligibility', () => {
  assert.equal(pin('PatchedDesktopHash'),'eec34e47003af0f324e4386a73c6594f66ae5562948043db61cbafd262828fde');
  assert.equal(pin('PriorDesktopHash'),'e8d0b1125891e3c07d77d2207ff45b8ecc78cfd0d386d1aa1a2a967cb1b602ed');
  assert.equal(pin('EarlierSetupHash'),'5719c328cd53ff3b1cb64f0c56a7d2707c22c4753aea76a2579e3014d7e10423');
  assert.equal(pin('Approved315Hash'),'963680b0db54f941a9f6ce007ead499d5b2a03de8b1bb66bbce4694634c39e8d');
  assert.ok(template.includes("Approved315Archive = '{#Approved315Hash}';"));
  assert.ok(template.includes("CurrentArchive = '{#AppHash}'"));
  for(const name of ['EarlierSetupArchive','PriorDesktopArchive','Approved315Archive'])assert.ok(template.includes('CompareText(ArchiveHash, '+name+')'));
  assert.doesNotMatch(template, /50176c4aa4a8|bundle-320\\app\.asar/);
  assert.ok(template.includes('SameFolder(TargetDir, RegisteredDir)'));
  assert.ok(template.includes('RegKeyExists(HKLM64, UninstallKey)'));
  const eligibility = template.indexOf('CompareText(ArchiveHash, PatchedArchive)');
  assert.ok(eligibility > 0 && eligibility < template.indexOf('ProgramFilesForSetup(BackupDir);'));
});

test('pending patch, active process, backup and verification guards are wired', () => {
  assert.match(template, /pending\.json[\s\S]*not CheckJasmineClosed[\s\S]*Result := CheckTarget/);
  assert.match(template, /CopyFile\(SourceName, DestName, True\)/);
  assert.match(template, /GetSHA256OfFile\(DestName\)/);
  assert.match(template, /Check: CanLaunchJasmine/);
  assert.ok(template.indexOf('BeforeInstall: VerifyFullInstall') >
    template.indexOf('Source: "{#MyAppSource}\\resources\\app.asar";'));
});

test('render inserts exactly one check per supplied program file', () => {
  const script = render(template, files);
  assert.equal(script.match(/  CheckProgramFile\(BackupDir,/g).length, 2);
  assert.ok(script.includes("CheckProgramFile(BackupDir, 'resources\\app.asar', '" + current + "');"));
  assert.doesNotMatch(script, /#error/);
});

test('wrong template or unsafe manifest fails closed', () => {
  assert.throws(() => render(template.replace('{#AppHash}', shaA), files), /Wrong full/);
  assert.throws(()=>render(template,{...files,'resources/app.asar':shaA}),/Archive pin mismatch/);
  assert.throws(() => render(template.replace('#error', ';'), files), /Wrong full/);
  assert.throws(() => render(template, { '../escape': shaA }), /Unsafe/);
  assert.throws(() => render(template, { "a'b": shaA }), /Unsafe/);
  assert.throws(() => render(template, { 'app.asar': 'bad' }), /Unsafe/);
});

test('wrong version, stale launcher and bad archive header fail before build', () => {
  assert.throws(() => inspect(() => '{"version":"3.1.29"}'), /Wrong source/);
  assert.throws(() => inspect(name => name.endsWith('package.json') ? '{"version":"3.20.0"}' : 'A'),
    /Unexpected release input: Jasmine AI.exe/);
  assert.throws(() => verifyArchive({ readUInt32LE: () => 200, length: 10 }, () => 'A'), /Bad archive/);
});

function fixture() {
  const entries = {};
  for (let i = 0; i < (archiveEntries - 1); i++) entries['f' + i] = { size: 1, offset: String(i), integrity: { hash: shaA } };
  entries['native.node'] = { size: 1, unpacked: true, integrity: { hash: shaA } };
  const json = JSON.stringify({ files: entries });
  return {
    readUInt32LE: pos => pos === 4 ? 8 + json.length : json.length,
    length: 16 + json.length + (archiveEntries - 1),
    toString: (encoding, start, end) => json.slice(start - 16, end - 16),
    subarray: (start, end) => ({ equals: src => end - start === 1 && src === 'A' })
  };
}

test('synthetic archive checks all reviewed indexed paths and the external module', () => {
  const result = verifyArchive(fixture(), () => 'A');
  assert.equal(result.count, archiveEntries);
  assert.equal(result.native['resources/app.asar.unpacked/native.node'], shaA);
});

test('synthetic archive rejects changed source, payload or unpacked file', () => {
  const bytes = fixture();
  assert.throws(() => verifyArchive(bytes, name => name === 'source/f2' ? 'B' : 'A'), /Source mismatch/);
  assert.throws(() => verifyArchive(bytes, name => name.startsWith('resources/') ? 'B' : 'A'), /Native module/);
  bytes.subarray = () => ({ equals: () => false });
  assert.throws(() => verifyArchive(bytes, () => 'A'), /ASAR content/);
});
