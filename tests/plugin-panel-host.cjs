'use strict';
// Loaded only by plugin_panel_ui.py, never through the production Jasmine startup.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { setTimeout: wait } = require('node:timers/promises');
const base = path.join(process.env.TEST_ROOT, 'resources', 'app.asar', 'electron', 'services');
const local = name => require(path.join(base, name));
function finish(msg) {
  fs.writeFileSync('status.txt', msg);
  app.exit(msg.startsWith('PASS') ? 0 : 1);
}
setTimeout(() => finish('Timeout'), 24000);
app.whenReady().then(async () => {
  const dir = app.getPath('userData');
  assert.equal(path.dirname(dir), process.cwd());
  const costs = local('api-cost').init(dir);
  assert.ok(costs);
  costs.reserve('standard');
  costs.reserve('voice');
  const tester = new (local('sandbox/auto-tester').AutomaticTestService)({
    sandboxRunner: new (local('sandbox/isolated-runner').IsolatedSandboxRunner)(),
  });
  const registry = new (local('plugins/registry').PluginRegistry)({
    userDataDir: dir, photoRoot: path.join(process.env.TEST_ROOT, 'resources'), can: () => true, tester,
    skills: new (local('skills/library').SkillsLibrary)({ skillsDir: () => path.join(dir, 'synthetic') }),
    permissions: new (local('permissions/permission-manager').PermissionManager)(),
    stop: new (local('actions/emergency-stop').EmergencyStopController)(),
  });
  let win, approvals = 0;
  const outDir = path.join(dir, 'results');
  fs.mkdirSync(outDir);
  const samplePath = path.join(dir, 'input.jpg');
  function HiddenWindow(options) {
    win = new BrowserWindow({ ...options, webPreferences: { ...options.webPreferences, backgroundThrottling: false } });
    win.show = () => {};
    return win;
  }
  const panel = local('plugins/panel-manager').createPluginPanel({
    registry, costManager: costs, can: () => true, BrowserWindow: HiddenWindow, ipcMain,
    dialog: { showOpenDialog: async (_win, opts) => ({ canceled: false,
      filePaths: [opts.properties.includes('openDirectory') ? outDir : samplePath] }),
      showMessageBox: async () => { approvals++; return { response: 1 }; } },
  });
  assert.ok(panel.open());
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  const until = async expr => {
    for (let i = 0; i < 80; i++) {
      if (await js(expr)) return;
      await wait(55);
    }
    throw Error(expr + ' failed: ' + await js('document.body.innerText') + JSON.stringify(tester.getSnapshot().reports));
  };
  await new Promise(resolve => wc.once('did-finish-load', resolve));
  assert.equal(wc.getURL(), pathToFileURL(path.join(base, 'plugins', 'panel.html')).href);
  await until('document.querySelector(".empty")');
  await js('document.querySelector("#store").click()');
  await until('document.querySelectorAll("article").length === 4');
  for (const width of [950, 545]) {
    win.setContentSize(width, 650);
    await wait(100);
    assert.ok(await js('document.documentElement.scrollWidth <= window.innerWidth'));
    if (process.env.PLUGIN_SCREENSHOT) fs.writeFileSync(path.join(process.env.PLUGIN_SCREENSHOT,
      'store-' + width + '.png'), (await wc.capturePage()).toPNG());
  }
  const click = label => js('Array.from(document.querySelectorAll("button")).find(b => b.textContent === ' + JSON.stringify(label) + ').click()');
  await click('Check & add');
  await until('document.querySelector("#status").textContent.includes("Added")');
  await click('Try it');
  await click('Run tool');
  await until('document.querySelector("#result").textContent === "2"');
  await click('Close');
  await click('Disable');
  await until('document.querySelector("#list .tag").textContent === "Off"');
  assert.equal(registry.dispatch('chat', 'word-count', 'one').ok, false);
  await click('Enable');
  await until('document.querySelector("#list .tag").textContent === "On"');
  await click('Remove');
  await until('document.querySelector(".empty")');
  assert.equal(approvals, 2);
  assert.equal(registry.snapshot().plugins.length, 0);
  await js('document.querySelector("#builder").click()');
  await click('शब्द गिनो');
  await until('document.querySelector("#plan").innerText.includes("Word Count")');
  assert.equal(registry.snapshot().plugins.length, 0);
  for (const title of ['Word Count', 'Unique Lines']) {
    await js('document.querySelector("#store").click()');
    await js('Array.from(document.querySelectorAll("#list article")).find(a => a.querySelector("h2").textContent === ' +
      JSON.stringify(title) + ').querySelector("button").click()');
    await until('document.querySelector("#status").textContent.includes("Added")');
  }
  await js('document.querySelector("#builder").click()');
  await click('duplicate lines hatao phir shabd gino');
  await until('!!document.querySelector("#skillName")');
  assert.equal(await js('document.querySelector("#plan .result:last-of-type").textContent'), '3');
  for (const width of [950, 545]) {
    win.setContentSize(width, 740);
    await js('window.scrollTo(0,0)');
    await wait(130);
    assert.ok(await js('document.documentElement.scrollWidth <= window.innerWidth'));
    if (process.env.PLUGIN_SCREENSHOT) fs.writeFileSync(path.join(process.env.PLUGIN_SCREENSHOT,
      'builder-' + width + '.png'), (await wc.capturePage()).toPNG());
  }
  await js('document.querySelector("#skillName").value = "Study Count"');
  await click('Check & save skill');
  await until('document.querySelector("#status").textContent.includes("Skill saved")');
  await click('Try it');
  await click('Run tool');
  await until('document.querySelector("#result").textContent === "3"');
  await click('Close');
  await js('document.querySelector("#builder").click()');
  await js('document.querySelector("#task").value = "डुप्लीकेट लाइनें हटाओ फिर शब्द गिनो"');
  await click('Find tools');
  await until('document.querySelector("#plan").innerText.includes("Study Count")');
  assert.equal(await js('document.querySelector("#skillName") === null'), true);
  await js('document.querySelectorAll("#steps select")[0].value="unique-lines";document.querySelectorAll("#steps select")[1].value="word-count"');
  await click('Preview steps');
  await until('document.querySelector("#plan").innerText.includes("Study Count")');
  assert.equal(registry.snapshot().recipes.length, 1);
  assert.equal(approvals, 5);
  await js('document.querySelector("#cost").click()');
  await until('document.querySelector("#calls").textContent === "2"');
  await js('document.querySelector("#cap").value="1"; document.querySelector("#smart").click();document.querySelector("#applyCost").click()');
  await until('document.querySelector("#left").textContent === "₹0.40"');
  assert.equal(costs.snapshot().smart, 1);
  assert.equal(approvals, 6);
  for (const width of [950, 545]) {
    win.setContentSize(width, 740);
    await js('window.scrollTo(0,0)');
    await wait(150);
    assert.ok(await js('document.documentElement.scrollWidth <= window.innerWidth'));
    if (process.env.PLUGIN_SCREENSHOT) fs.writeFileSync(path.join(process.env.PLUGIN_SCREENSHOT,
      'cost-' + width + '.png'), (await wc.capturePage()).toPNG());
  }
  await js('document.querySelector("#cap").value="0";document.querySelector("#applyCost").click()');
  await until('document.querySelector("#mix").textContent.includes("paused")');
  assert.throws(() => costs.reserve('lite'), /paused/);
  assert.ok(panel.open(registry.photos.route('jplugin_photo_builder', '200')));
  await until('document.querySelector("#installPhoto") && document.querySelector("#photoPreview img").naturalWidth===360');
  const preview = await js('document.querySelector("#photoPreview img").src');
  fs.writeFileSync(samplePath, Buffer.from(preview.split(',')[1], 'base64'));
  assert.ok(!fs.existsSync(registry.photos.file));
  for (const width of [950, 545]) {
    win.setContentSize(width, 775);
    await js('window.scrollTo(0,0)');
    await wait(150);
    assert.ok(await js('document.documentElement.scrollWidth <= window.innerWidth'));
    if (process.env.PLUGIN_SCREENSHOT) fs.writeFileSync(path.join(process.env.PLUGIN_SCREENSHOT,
      'photo-' + width + '.png'), (await wc.capturePage()).toPNG());
  }
  await click('Review & install');
  await until('document.querySelector("#status").textContent.includes("Photo tool installed")');
  assert.equal(registry.snapshot().photos.length, 1);
  await until('document.querySelector("#health").innerText.includes("Pillow 12.3.0")');
  await click('Check sample');
  await until('document.querySelector(".probe")?.textContent.includes("Sample passed")');
  assert.ok(await js('document.documentElement.scrollWidth <= window.innerWidth'));
  const shortcut = registry.voiceTools().find(t => t.name.startsWith('jplugin_photo_') && t.name !== 'jplugin_photo_builder');
  assert.ok(shortcut);
  assert.ok(panel.open(registry.photos.route(shortcut.name)));
  await until('document.querySelector("#search").value === "photo-copies-200-q75"');
  await click('Choose photos');
  await until('document.querySelector("#photoResults").innerText.includes("1 saved")');
  assert.deepEqual(fs.readdirSync(outDir), ['input-copy.jpg']);
  assert.equal(approvals, 9);
  await js('document.querySelector(".release summary").click()');
  await until('document.querySelector(".release").innerText.includes("No additional permissions")');
  assert.ok(await js('document.documentElement.scrollWidth <= window.innerWidth'));
  await click('Test & review');
  await until('document.querySelector("#status").innerText.includes("Active version 1.1.0")');
  assert.equal(registry.photos.route(shortcut.name),null);
  await js('document.querySelector(".release summary").click()');
  await click('Test & restore');
  await until('document.querySelector("#status").innerText.includes("Active version 1.0.0")');
  assert.equal(approvals,11);
  assert.deepEqual(fs.readdirSync(outDir), ['input-copy.jpg']);
  // Verify the UI against the packed services, using only the temporary profile.
  const codec = local('plugins/photo-codec');
  const convert = codec.convert;
  try {
    codec.convert = async () => { throw Error('synthetic sample failure'); };
    await click('Check sample');
    await until('document.querySelector(".probe")?.textContent.includes("Sample failed")');
    await click('Disable');
    await until('document.querySelector("#list .tag").textContent === "Off"');
    assert.equal(await js('Array.from(document.querySelectorAll("#list article:first-child button")).some(b => b.textContent === "Enable")'), false);
  } finally { codec.convert = convert; }
  await click('Check sample');
  await until('document.querySelector(".probe")?.textContent.includes("Sample passed")');
  await click('Enable');
  await until('document.querySelector("#list .tag").textContent === "On"');
  const saved = fs.readFileSync(registry.skillFile);
  fs.writeFileSync(registry.skillFile, '{broken');
  await js('document.querySelector("#refresh").click()');
  await until('document.querySelector("#health").innerText.includes("Skills unavailable")');
  assert.ok(await js('document.querySelector("#list article").innerText.includes("Choose photos")'));
  assert.equal(fs.readFileSync(registry.skillFile, 'utf8'), '{broken');
  fs.writeFileSync(registry.skillFile, saved);
  registry.photos.root = dir;
  await js('document.querySelector("#refresh").click()');
  await until('document.querySelector("#health").innerText.includes("missing or changed")');
  assert.equal(await js('document.querySelector("#list article").innerText.includes("Choose photos")'), false);
  await click('Disable');
  await until('document.querySelector("#list .tag").textContent === "Off"');
  assert.equal(registry.photos.route(shortcut.name), null);
  panel.close();
  costs.close();
  finish('PASS packed Electron panel, isolated preload + IPC, two widths, real sandbox, synthetic approval, try/disable/enable/remove, multilingual lookup, compose/save/reuse, API budget save/pause, voice draft, sample, install, health probe, batch, update, restore, S1-S3 isolation and disable');
}).catch(err => finish(String(err.stack || err)));
