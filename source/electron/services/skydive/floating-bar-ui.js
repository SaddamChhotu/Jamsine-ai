'use strict';

const $ = (id) => document.getElementById(id);
let driveActive = false;
let drivePaused = false;

function syncExpandedClass() {
  const expanded = !$('confirmRow').hidden || !$('infoRow').hidden;
  document.querySelector('.pill-wrap').classList.toggle('expanded', expanded);
}

function showInfo(msg) {
  const row = $('infoRow');
  if (!msg) {
    row.hidden = true;
    $('infoText').textContent = '';
  } else {
    row.hidden = false;
    $('infoText').textContent = String(msg);
  }
  syncExpandedClass();
}

function updateInputHints() {
  const mode = $('modeSelect').value;
  if (driveActive) {
    $('goBtn').textContent = '↪';
    $('goBtn').title = 'Send Live Steer Instruction';
    $('promptInput').placeholder = 'काम चलते हुए नया निर्देश लिखें (Steer) और Enter दबाएँ…';
  } else if (mode === 'drive') {
    $('goBtn').textContent = '▶';
    $('goBtn').title = 'Run Skydive AI Drive';
    $('promptInput').placeholder = 'Jasmine से क्या करवाना है? (Enter दबाएँ · Esc से रोकें)';
  } else if (mode === 'fast') {
    $('goBtn').textContent = '⚡';
    $('goBtn').title = 'Fast-Path Open';
    $('promptInput').placeholder = 'कोई भी ऐप या वेबसाइट लिखें (YouTube, Calculator, github.com)…';
  } else {
    $('goBtn').textContent = '🧪';
    $('goBtn').title = 'Preview Plan (0 Click)';
    $('promptInput').placeholder = 'Dry-Run प्लान देखने के लिए काम लिखें (0 क्लिक)…';
  }
}

function render(state) {
  if (!state || !state.authorized) {
    showInfo('Skydive चलाने के लिए पहले Jasmine अनलॉक करें।');
    return;
  }
  const s = state.skydive || {};
  const d = s.drive || {};
  driveActive = Boolean(d.active);
  drivePaused = d.phase === 'paused';

  const dot = $('statusDot');
  dot.className = d.pendingConfirm ? 'dot warn' : (driveActive ? 'dot running' : 'dot');

  $('modeSelect').hidden = driveActive;
  $('pauseBtn').hidden = !driveActive;
  $('stopBtn').hidden = !driveActive;
  $('pauseBtn').textContent = drivePaused ? '▶' : '⏸';

  const confirmRow = $('confirmRow');
  if (d.pendingConfirm) {
    confirmRow.hidden = false;
    $('confirmReason').textContent = `⚠️ ${d.pendingConfirm.reason || d.pendingConfirm.thought}`;
    showInfo('');
  } else {
    confirmRow.hidden = true;
    $('confirmReason').textContent = '';
  }

  updateInputHints();
  syncExpandedClass();
}

async function submitPrompt() {
  const text = $('promptInput').value.trim();
  if (!text) return;
  $('goBtn').disabled = true;
  try {
    const mode = $('modeSelect').value;
    let res;
    if (driveActive) {
      res = await window.jasmineSkydiveBar.steer(text);
    } else if (mode === 'drive') {
      res = await window.jasmineSkydiveBar.startDrive(text);
    } else if (mode === 'fast') {
      res = await window.jasmineSkydiveBar.fastPath(text);
    } else {
      res = await window.jasmineSkydiveBar.dryRun(text);
    }
    if (res?.ok) {
      $('promptInput').value = '';
      if (mode === 'dry' && !driveActive) {
        showInfo(res.dryRun?.routeLabelHi ? `${res.dryRun.routeLabelHi} — ${res.dryRun.target || ''}` : res.messageHi);
      } else {
        showInfo('');
      }
    } else if (res?.messageHi) {
      showInfo(res.messageHi);
    }
    if (res?.state) render(res.state);
  } catch {
    showInfo('Skydive से संपर्क नहीं हो सका।');
  } finally {
    $('goBtn').disabled = false;
  }
}

$('modeSelect').onchange = () => {
  showInfo('');
  updateInputHints();
  $('promptInput').focus();
};

$('goBtn').onclick = submitPrompt;
$('promptInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    submitPrompt();
  } else if (e.key === 'Escape') {
    if (driveActive) {
      window.jasmineSkydiveBar.stopAll();
    } else {
      window.jasmineSkydiveBar.hide();
    }
  }
});

$('pauseBtn').onclick = async () => {
  const res = drivePaused
    ? await window.jasmineSkydiveBar.resume()
    : await window.jasmineSkydiveBar.pause();
  if (res?.state) render(res.state);
};

$('approveBtn').onclick = async () => {
  const res = await window.jasmineSkydiveBar.approve();
  if (res?.state) render(res.state);
};

$('rejectBtn').onclick = async () => {
  const res = await window.jasmineSkydiveBar.reject('User rejected');
  if (res?.state) render(res.state);
};

$('stopBtn').onclick = async () => {
  await window.jasmineSkydiveBar.stopAll();
};

$('fullBtn').onclick = () => window.jasmineSkydiveBar.openFull();
$('hideBtn').onclick = () => window.jasmineSkydiveBar.hide();

window.jasmineSkydiveBar.onState((st) => render(st));
window.jasmineSkydiveBar.getState().then(render).catch(() => showInfo('Skydive लोड नहीं हो सका।'));
updateInputHints();
