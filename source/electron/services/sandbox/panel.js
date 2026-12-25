'use strict';

const $ = (id) => document.getElementById(id);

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

function render(state) {
  if (!state || !state.authorized) {
    showBanner('Sandbox & Automatic Testing देखने के लिए Jasmine अनलॉक और साइन-इन होना ज़रूरी है।', true);
    $('reportList').replaceChildren();
    return;
  }
  $('versionBadge').textContent = `v${state.appVersion || '3.7.0'}`;
  const sb = state.sandbox || {};
  const avail = sb.availability || {};
  $('availStatus').textContent = avail.available ? 'Isolated Ready' : 'Unavailable (Blocked)';
  $('availDetail').textContent = avail.reasonHi || '';
  $('passedSuites').textContent = String(sb.passedSuites || 0);
  $('blockedSuites').textContent = String(sb.blockedSuites || 0);

  const list = $('reportList');
  list.replaceChildren();
  const reports = Array.isArray(sb.reports) ? sb.reports : [];
  if (!reports.length) {
    list.append(makeEl('div', 'empty', 'अभी कोई सैंडबॉक्स टेस्ट रिपोर्ट नहीं है। ऊपर से Synthetic Demo चलाकर देखें।'));
    return;
  }

  for (const r of reports) {
    const card = makeEl('div', `entry ${r.canInstall ? 'ok' : 'blocked'}`);
    const head = makeEl('div', 'entry-head');
    head.append(makeEl('span', 'entry-title', r.candidateName || 'tool'));
    head.append(makeEl('span', r.canInstall ? 'badge ok' : 'badge danger', r.canInstall ? 'Install Gate: PASS' : 'Install Gate: BLOCKED'));
    card.append(head);

    card.append(makeEl('div', 'meta', `${r.passed}/${r.mandatoryTotal} pass · ${r.failed} fail · ${r.blocked} blocked · ${r.skipped} skipped · ${r.gateMessageHi || ''}`));
    if (Array.isArray(r.checks) && r.checks.length) {
      const ul = makeEl('ul', 'checks');
      for (const c of r.checks) {
        ul.append(makeEl('li', '', `[${String(c.status || '').toUpperCase()}] ${c.name} — ${c.detail || ''}`));
      }
      card.append(ul);
    }
    list.append(card);
  }
}

async function runDemo(mode) {
  $('safeDemoBtn').disabled = true;
  $('unsafeDemoBtn').disabled = true;
  showBanner('अलग सैंडबॉक्स में टेस्ट चल रहा है…', false);
  try {
    const res = await window.jasmineSandbox.runDemo(mode);
    if (res?.report) {
      showBanner(res.report.gateMessageHi || 'टेस्ट पूरा हुआ।', !res.report.canInstall);
    }
    if (res?.state) render(res.state);
  } catch {
    showBanner('सैंडबॉक्स टेस्ट चलाते समय त्रुटि हुई।', true);
  } finally {
    $('safeDemoBtn').disabled = false;
    $('unsafeDemoBtn').disabled = false;
  }
}

$('safeDemoBtn').onclick = () => runDemo('safe');
$('unsafeDemoBtn').onclick = () => runDemo('unsafe');
async function refreshState() {
  const trigger = $('refreshBtn');
  if (trigger.disabled) return;
  trigger.disabled = true;
  showBanner('');
  try {
    render(await window.jasmineSandbox.getState());
  } catch {
    showBanner('स्थिति लोड नहीं हो सकी। कृपया फिर कोशिश करें।', true);
  } finally {
    trigger.disabled = false;
  }
}
$('refreshBtn').onclick = refreshState;
$('clearBtn').onclick = async () => {
  const res = await window.jasmineSandbox.clearReports();
  showBanner('सैंडबॉक्स टेस्ट रिपोर्ट्स साफ़ कर दी गईं।');
  if (res?.state) render(res.state);
};
$('fallbackBtn').onclick = async () => { await window.jasmineSandbox.setUiFlag(false); };

window.jasmineSandbox.onState((st) => render(st));
refreshState();
