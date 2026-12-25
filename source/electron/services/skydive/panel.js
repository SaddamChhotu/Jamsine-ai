'use strict';

const $ = (id) => document.getElementById(id);
let appsLoaded = false;
let configLoaded = false;
let driveActive = false;
let drivePaused = false;

function showBanner(msg, isError = false) {
  const el = $('banner');
  if (!msg) {
    el.hidden = true;
    el.textContent = '';
    el.className = 'banner';
    return;
  }
  el.hidden = false;
  el.textContent = msg;
  el.className = isError ? 'banner error' : 'banner';
}

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

function activeAppTitle() {
  const custom = $('customAppInput').value.trim();
  return custom || $('appSelect').value || '';
}

function syncLocalVisibility() {
  $('localFields').hidden = $('providerSelect').value !== 'local';
}

function renderDryRun(dryRun) {
  const box = $('dryRunBox');
  if (!dryRun || !dryRun.ok) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  $('dryRunRoute').textContent = dryRun.routeLabelHi || dryRun.route || 'Dry-Run';
  const speedEl = $('dryRunSpeed');
  speedEl.textContent = dryRun.estimatedSpeed || 'Preview';
  speedEl.className = dryRun.sensitiveWarning ? 'badge warn' : 'badge ok';
  $('dryRunTarget').textContent = dryRun.target ? `लक्ष्य: ${dryRun.target}` : '';
  const list = $('dryRunSteps');
  list.replaceChildren();
  for (const step of (Array.isArray(dryRun.steps) ? dryRun.steps : [])) {
    list.append(makeEl('li', '', step));
  }
}

function renderDrive(d) {
  if (!d) return;
  driveActive = Boolean(d.active);
  drivePaused = d.phase === 'paused';

  const modelText = d.provider === 'local'
    ? `Local Vision: ${d.model || 'qwen2.5vl:7b'}`
    : `Selected Model: ${d.model || 'gemini-4-hydrogen'}`;
  $('driveModelBadge').textContent = modelText;
  $('activeModelText').textContent = `Active Brain: ${modelText} · Gate: ${d.safetyMode || 'smart_gate'}`;

  $('startDriveBtn').textContent = driveActive ? '↪ Live Steer भेजें' : '🚀 AI Drive चलाएँ';
  $('driveTaskInput').placeholder = driveActive
    ? 'काम चलते हुए नया निर्देश लिखें (जैसे: नहीं, Amazon पर 4 स्टार फ़िल्टर लगाओ)…'
    : 'उदाहरण: Chrome खोलो, Flipkart पर 50000 के नीचे 4-स्टार लैपटॉप खोजो · या Notepad में आज के 5 काम लिखो';

  const pauseBtn = $('pauseDriveBtn');
  pauseBtn.hidden = !driveActive;
  pauseBtn.textContent = drivePaused ? '▶ Resume' : '⏸ Pause';

  const cBox = $('driveConfirmBox');
  if (d.pendingConfirm) {
    cBox.hidden = false;
    $('driveConfirmText').textContent = `⚠️ Smart Gate पुष्टि: ${d.pendingConfirm.reason || d.pendingConfirm.thought}`;
  } else {
    cBox.hidden = true;
  }

  if (!configLoaded && d.config) {
    configLoaded = true;
    $('providerSelect').value = d.config.provider || 'selected';
    $('safetyModeSelect').value = d.config.safetyMode || 'smart_gate';
    $('localUrlInput').value = d.config.localUrl || 'http://127.0.0.1:11434/v1';
    $('localModelInput').value = d.config.localModel || 'qwen2.5vl:7b';
    syncLocalVisibility();
  }

  const logBox = $('driveLogBox');
  const logs = Array.isArray(d.stepsLog) ? d.stepsLog : [];
  if (driveActive || logs.length > 0) {
    logBox.hidden = false;
    $('driveStepCount').textContent = `${d.step || 0}/${d.maxSteps || 25} · ${d.phase || 'idle'}`;
    const ol = $('driveStepList');
    ol.replaceChildren();
    for (const row of logs.slice(-10)) {
      ol.append(makeEl('li', '', `[${row.action}] ${row.thought}`));
    }
  } else {
    logBox.hidden = true;
  }
}

function render(state) {
  if (!state || !state.authorized) {
    showBanner('Skydive Companion देखने के लिए Jasmine अनलॉक और साइन-इन होना ज़रूरी है।', true);
    return;
  }
  const s = state.skydive || {};
  $('versionBadge').textContent = `v${state.appVersion || '3.20.0'}`;
  $('phaseBadge').textContent = String(s.phase || 'idle').replace('_', ' ');
  $('stepText').textContent = s.thought
    ? `Step ${s.step || 0}: ${s.thought}`
    : (s.lastMessageHi || 'कोई सक्रिय कंप्यूटर कार्य नहीं।');

  if (!appsLoaded && Array.isArray(s.apps) && s.apps.length) {
    appsLoaded = true;
    const sel = $('appSelect');
    sel.replaceChildren();
    for (const a of s.apps) {
      sel.append(new Option(a.label || a.id, a.id));
    }
  }

  renderDrive(s.drive);
  renderDryRun(s.lastDryRun);

  $('lastGuideInfo').textContent = s.lastGuide
    ? `ताज़ा दिखाया लक्ष्य: "${s.lastGuide.title}" → "${s.lastGuide.name}" (अब चाहें तो Confirm 1-Click दबाएँ)।`
    : 'पहले "Screen Par Dikhao" दबाएँ — फिर चाहें तो पुष्टि करके 1 क्लिक चलाएँ।';

  const cl = $('checklist');
  cl.replaceChildren();
  for (const item of (Array.isArray(s.checklist) ? s.checklist : [])) {
    const card = makeEl('div', 'entry');
    const head = makeEl('div', 'entry-head');
    head.append(makeEl('span', 'entry-title', item.nameHi));
    head.append(makeEl('span', item.status === 'ready' ? 'badge ok' : 'badge warn', item.status === 'ready' ? 'Ready' : 'Next / Test'));
    card.append(head);
    card.append(makeEl('div', 'meta', item.detailHi));
    cl.append(card);
  }
}

async function submitDrive() {
  const text = $('driveTaskInput').value.trim();
  if (!text) return;
  $('startDriveBtn').disabled = true;
  try {
    const res = driveActive
      ? await window.jasmineSkydive.steerDrive(text)
      : await window.jasmineSkydive.startDrive(text, 25, $('safetyModeSelect').value);
    if (res?.ok) $('driveTaskInput').value = '';
    showBanner(res?.messageHi || 'पूर्ण।', !res?.ok);
    if (res?.state) render(res.state);
  } finally {
    $('startDriveBtn').disabled = false;
  }
}

$('startDriveBtn').onclick = submitDrive;
$('driveTaskInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    submitDrive();
  }
});

$('pauseDriveBtn').onclick = async () => {
  const res = drivePaused
    ? await window.jasmineSkydive.resumeDrive()
    : await window.jasmineSkydive.pauseDrive();
  showBanner(res?.messageHi || '', !res?.ok);
  if (res?.state) render(res.state);
};

$('approveDriveBtn').onclick = async () => {
  const res = await window.jasmineSkydive.approveDrive();
  showBanner(res?.messageHi || '', !res?.ok);
  if (res?.state) render(res.state);
};

$('rejectDriveBtn').onclick = async () => {
  const res = await window.jasmineSkydive.rejectDrive('User rejected');
  showBanner(res?.messageHi || '', !res?.ok);
  if (res?.state) render(res.state);
};

$('providerSelect').onchange = syncLocalVisibility;
$('saveDriveConfigBtn').onclick = async () => {
  const res = await window.jasmineSkydive.saveDriveConfig({
    provider: $('providerSelect').value,
    safetyMode: $('safetyModeSelect').value,
    localUrl: $('localUrlInput').value.trim(),
    localModel: $('localModelInput').value.trim(),
  });
  showBanner(res?.ok ? '✅ Skydive Drive मॉडल व सुरक्षा सेटिंग सेव हो गई।' : (res?.error || 'सेव नहीं हो सका।'), !res?.ok);
  if (res?.state) render(res.state);
};

$('floatingBarBtn').onclick = async () => {
  await window.jasmineSkydive.openFloatingBar();
};

async function runDryRunCommand(cmd) {
  const res = await window.jasmineSkydive.dryRun(cmd);
  showBanner(res?.messageHi || 'Dry-Run पूर्ण।', !res?.ok);
  if (res?.state) render(res.state);
}

async function runFastPathCommand(cmd) {
  $('fastRunBtn').disabled = true;
  try {
    const res = await window.jasmineSkydive.fastPath(cmd);
    showBanner(res?.messageHi || 'पूर्ण।', !res?.ok);
    if (res?.state) render(res.state);
  } finally {
    $('fastRunBtn').disabled = false;
  }
}

$('dryRunBtn').onclick = () => runDryRunCommand($('fastCommandInput').value.trim());
$('fastRunBtn').onclick = () => runFastPathCommand($('fastCommandInput').value.trim());
$('fastCommandInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    runFastPathCommand($('fastCommandInput').value.trim());
  }
});

for (const chip of document.querySelectorAll('#quickChips .chip')) {
  chip.onclick = () => {
    const cmd = chip.getAttribute('data-cmd') || '';
    $('fastCommandInput').value = cmd;
    runFastPathCommand(cmd);
  };
}

$('showGuideBtn').onclick = async () => {
  const title = activeAppTitle();
  const control = $('controlInput').value.trim();
  const style = $('styleSelect').value;
  $('showGuideBtn').disabled = true;
  showBanner('स्क्रीन पर लक्ष्य खोजकर दिखाया जा रहा है (कोई क्लिक नहीं)…');
  try {
    const res = await window.jasmineSkydive.showGuide(title, control, style);
    showBanner(res?.messageHi || 'पूर्ण।', !res?.ok);
    if (res?.state) render(res.state);
  } finally {
    $('showGuideBtn').disabled = false;
  }
};

$('confirmClickBtn').onclick = async () => {
  const title = activeAppTitle();
  const control = $('controlInput').value.trim();
  $('confirmClickBtn').disabled = true;
  try {
    const res = await window.jasmineSkydive.confirmClick(title, control);
    showBanner(res?.messageHi || 'पूर्ण।', !res?.ok && !res?.cancelled);
    if (res?.state) render(res.state);
  } finally {
    $('confirmClickBtn').disabled = false;
  }
};

$('stopBtn').onclick = async () => {
  const res = await window.jasmineSkydive.stopAll();
  showBanner(res?.messageHi || 'सब रोक दिया गया।', false);
  if (res?.state) render(res.state);
};

$('fallbackBtn').onclick = async () => {
  await window.jasmineSkydive.setUiFlag(false);
};

window.jasmineSkydive.onState((st) => render(st));
window.jasmineSkydive.getState().then(render).catch(() => showBanner('Skydive Companion लोड नहीं हो सका।', true));
