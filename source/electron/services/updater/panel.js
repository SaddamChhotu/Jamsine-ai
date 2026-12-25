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

function render(state) {
  if (!state || !state.authorized) {
    showBanner('Update Manager देखने के लिए Jasmine अनलॉक और साइन-इन होना ज़रूरी है।', true);
    return;
  }
  const u = state.update || {};
  const copies = u.copies || {};
  const proj = copies.projectCopy || {};
  const inst = copies.installedCopy || {};

  $('versionBadge').textContent = `v${state.appVersion || u.runningVersion || '3.20.0'}`;
  $('projectVer').textContent = proj.exists ? `v${proj.version}` : 'Not Found';
  $('projectHash').textContent = proj.exists ? `SHA-256: ${proj.shortHash}` : (proj.error || '');

  $('installedVer').textContent = inst.exists ? `v${inst.version}` : 'Not Found';
  $('installedHash').textContent = inst.exists ? `SHA-256: ${inst.shortHash}` : (inst.error || '');

  $('syncStatus').textContent = copies.inSync ? 'In Sync (MATCH)' : 'Separated (2-Stage)';
  $('syncDetail').textContent = copies.inSync
    ? 'प्रोजेक्ट टेस्ट और इंस्टॉल्ड कॉपी एक समान हैं।'
    : 'टेस्ट कॉपी और इंस्टॉल्ड कॉपी अलग हैं — अनुमति के बिना इंस्टॉल्ड कॉपी नहीं बदलेगी।';

  const rel = u.release || {};
  $('releaseTitle').textContent = rel.titleHi || `Jasmine AI v${u.runningVersion || ''}`;
  $('prevVersion').textContent = `पिछला वर्ज़न (Previous): v${rel.previous || 'unknown'}`;

  const cl = $('changesList');
  cl.replaceChildren();
  const changes = Array.isArray(rel.changes) ? rel.changes : [];
  if (!changes.length) {
    const li = document.createElement('li');
    li.textContent = 'इस वर्ज़न के लिए कोई अलग बदलाव सूची दर्ज नहीं है।';
    cl.append(li);
  } else {
    for (const c of changes) {
      const li = document.createElement('li');
      li.textContent = c;
      cl.append(li);
    }
  }

  const rb = u.rollback || {};
  $('rollbackHint').textContent = rb.rollbackHintHi || '';
  const rl = $('rollbackList');
  rl.replaceChildren();
  for (const pt of (Array.isArray(rb.points) ? rb.points : [])) {
    const li = document.createElement('li');
    const when = pt.mtimeMs ? new Date(pt.mtimeMs).toLocaleString() : '';
    li.textContent = `${pt.id}${when ? ` · ${when}` : ''}${pt.hasAsar ? ' · app.asar verified' : ''}`;
    rl.append(li);
  }

  const feed = u.feed || {};
  $('feedBox').textContent = feed.available
    ? `Local Feed: v${feed.version} (${feed.patchFile || 'patch'} · ${feed.patchExists ? 'Archive present' : 'Archive missing'})`
    : 'Local Release Feed: कोई लंबित पैकेज नहीं।';
}

$('rereadBtn').onclick = async () => {
  showBanner('डिस्क से वास्तविक app.asar वर्ज़न पुनः पढ़ा जा रहा है…');
  const res = await window.jasmineUpdateMgr.reReadVersions().catch(() => null);
  if (res?.ok) {
    showBanner(`सत्यापित: Project v${res.projectRead?.actualVersion || '—'} (${res.projectRead?.shortHash || ''}) · Installed v${res.installedRead?.actualVersion || '—'} (${res.installedRead?.shortHash || ''})`);
  } else {
    showBanner('डिस्क से वर्ज़न पढ़ा नहीं जा सका।', true);
  }
  if (res?.state) render(res.state);
};

$('fallbackBtn').onclick = async () => {
  await window.jasmineUpdateMgr.setUiFlag(false);
};

window.jasmineUpdateMgr.onState((st) => render(st));
window.jasmineUpdateMgr.getState().then(render).catch(() => showBanner('Update Manager लोड नहीं हो सका।', true));
