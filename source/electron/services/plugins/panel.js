'use strict';
const api = window.pluginStore;
const $ = id => document.getElementById(id);
let photoOpen = false, photoDraft;
let costsOpen = false, costState, costSerial = 0;
let building = false, planSerial = 0;
let data, store = false, busy = false, serial = 0, testing;
const node = (tag, text, cls) => {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (cls) el.className = cls;
  return el;
};
function button(label, fn, cls) {
  const el = node('button', label, cls);
  el.type = 'button';
  el.onclick = fn;
  return el;
}
function message(text = '', error = false) {
  $('status').textContent = text;
  $('status').className = error ? 'error' : '';
}
function view(next) {
  photoOpen = next === 'photo';
  $('photoTab').setAttribute('aria-pressed', String(photoOpen));
  $('photoBuilder').hidden = !photoOpen;
  $('photoResults').hidden = true;
  clearPhoto();
  costsOpen = next === 'cost';
  $('budget').hidden = !costsOpen;
  $('cost').setAttribute('aria-pressed', String(costsOpen));
  building = next === 'builder';
  store = next === true;
  $('builder').setAttribute('aria-pressed', String(building));
  $('filters').hidden = building || costsOpen || photoOpen;
  $('build').hidden = !building;
  $('list').hidden = building || costsOpen || photoOpen;
  $('search').value = '';
  $('store').setAttribute('aria-pressed', String(store));
  $('mine').setAttribute('aria-pressed', String(!store && !building && !costsOpen && !photoOpen));
  message();
  if (costsOpen) readCost(true);
  render();
}
async function refresh() {
  const current = ++serial;
  let next;
  try { next = await api.list(); } catch {}
  if (current !== serial) return;
  if (testing && next?.revision !== testing.revision) $('try').close();
  if (photoDraft && next?.revision !== data?.revision) clearPhoto();
  data = next;
  render();
}
async function change(request, success) {
  if (busy) return;
  busy = true;
  ++planSerial;
  document.querySelectorAll('button').forEach(b => b.disabled = true);
  const creating = ['add', 'compose'].includes(request.action);
  const switching = ['update','rollback'].includes(request.action);
  message(creating || switching ? 'Running sandbox and sample checks…' : 'Updating…');
  try {
    const response = await api.change({ ...request, revision: data.revision });
    if (response.ok && creating) view(false);
    if (response.ok || !creating) await refresh();
    message(response.ok ? success : response.error, !response.ok);
  } catch { message('Action unavailable. Refresh and try again.', true); }
  finally {
    busy = false;
    document.querySelectorAll('button').forEach(b => b.disabled = false);
  }
}
function releaseDetails(row, article) {
  const item = row.offer;
  if (!item) return;
  const back = item.action === 'rollback';
  const section = node('details',null,'release');
  if (item.fallback) article.append(node('p','Update damaged. Original v1.0.0 active.', 'issue'));
  const title = (back ? 'Restore' : 'Update available') + ' · v' + row.version + ' → v' + item.version;
  section.append(node('summary',title), node('p',item.change),
    node('p','No additional permissions · ' + item.permissions.replaceAll('_',' ')),
    node('p',row.kind === 'photo' ? 'Existing images stay in place.' : 'Saved skills keep v1.0.0 behavior.'),
    node('p','Sandbox and sample tests run before confirmation. No download or model cost.'),
    node('code','SHA-256 ' + item.digest));
  if (row.usable || (back && row.enabled && row.probe?.passed === false)) {
    section.append(button(back ? 'Test & restore' : 'Test & review', () =>
      change({ kind:row.kind, id:row.id, action:item.action, digest:item.digest },
        'Active version ' + item.version + '. Reconnect Voice to load the change.'), 'primary'));
  } else section.append(node('p','Enable the tool and resolve dependency issues first.'));
  article.append(section);
}
function card(row) {
  const article = node('article');
  const head = node('div', null, 'heading');
  head.append(node('h2', store ? row.title : row.name));
  if (!store) head.append(node('span', row.usable ? 'On' : row.enabled ? 'Check' : 'Off', row.usable ? 'tag on' : 'tag'));
  const kind = row.kind === 'photo' ? 'PHOTO TOOL' : row.kind === 'skill' ? 'SKILL' : row.kind === 'recipe' ? 'LOCAL SKILL' : 'PLUGIN';
  article.append(node('small', kind + '   /   v' + row.version), head, node('p', row.description));
  if (row.needs) article.append(node('p', row.needs, 'needs'));
  const footer = node('footer');
  if (store) {
    const installed = data.plugins.find(p => p.key === row.key);
    if (installed) {
      article.append(node('code', installed.example), node('p', 'Already added as ' + installed.name +
        (installed.usable ? '' : ' · Off or unavailable')));
      footer.append(button('View in My tools', () => showExisting(installed)));
      article.append(footer);
      return article;
    }
    const name = node('input');
    name.value = row.title;
    name.maxLength = 60;
    const label = node('label', 'Your tool name');
    label.append(name);
    const voice = node('input');
    voice.type = 'checkbox';
    article.append(node('code', row.sample + '  →  ' + row.expected),
      node('p', 'Local text · No file access · One-time install approval'), label);
    if (row.voice) {
      const check = node('label', null, 'check');
      check.append(voice, 'Allow Voice AI to receive the count');
      article.append(check);
    }
    footer.append(button('Check & add', () => change({ action: 'add', key: row.key, name: name.value, voice: voice.checked },
      'Added to My tools.' + (voice.checked ? ' Reconnect Voice to load it.' : '')), 'primary'));
  } else {
    const target = { kind: row.kind, id: row.id };
    article.append(node('code', row.example), node('p', row.permissions));
    releaseDetails(row, article);
    if (row.kind === 'photo') {
      if (row.issue) article.append(node('p', row.issue, 'issue'));
      const action = (label, op, cls) => button(label, () => photoAction({ action: op, id: row.id, enabled: !row.enabled }), cls);
      if (row.probe) article.append(node('p', (row.probe.passed ? 'Sample passed' : 'Sample failed') +
        ' · ' + new Date(row.probe.checkedAt).toLocaleTimeString(), 'probe'));
      footer.append(action('Check sample', 'health'));
      footer.append(action('Remove', 'remove', 'remove'));
      if (row.enabled || !row.issue) footer.append(action(row.enabled ? 'Disable' : 'Enable', 'toggle'));
      if (row.usable) footer.append(action('Choose photos', 'run', 'primary'));
      article.append(footer);
      return article;
    }
    if (row.kind !== 'skill') article.append(node('p', 'Chat saves messages. Use Try it for a private local test.'));
    if (row.issue) article.append(node('p', row.issue, 'issue'));
    footer.append(button('Remove', () => change({ ...target, action: 'remove' }, 'Removed from My tools.'), 'remove'));
    if (row.enabled || !row.issue) footer.append(button(row.enabled ? 'Disable' : 'Enable', () =>
      change({ ...target, action: 'toggle', enabled: !row.enabled }, row.enabled ? 'Tool disabled.' :
        'Tool enabled.' + (row.voice || row.kind === 'skill' ? ' Reconnect Voice for new tools.' : ''))));
    if (row.kind !== 'skill' && row.usable) footer.append(button('Try it', () => {
      testing = { id: row.id, revision: data.revision };
      $('tryName').textContent = row.name;
      $('input').value = row.sample;
      $('result').textContent = '';
      $('try').showModal();
    }, 'primary'));
  }
  article.append(footer);
  return article;
}
function render() {
  const list = $('list');
  list.replaceChildren();
  clearPlan();
  $('steps').replaceChildren();
  $('build').hidden = !building || !data?.ok;
  const health = $('health');
  health.hidden = true;
  health.replaceChildren();
  if (costsOpen) return;
  if (photoOpen) {
    const runtime = data?.photoRuntime;
    $('photoRuntime').textContent = runtime ? runtime.needs + ' · ' + (runtime.issue || 'Available locally · No downloads') : '';
    $('photoDemo').hidden = !data?.photoReady || Boolean(runtime?.issue);
    if (!data?.photoReady) message(runtime?.issue || data?.registryIssue || 'Photo tools unavailable. Unlock and refresh.', true);
    return;
  }
  if (!data?.ok) {
    $('summary').textContent = '';
    message(data?.error || 'Unlock Jasmine and refresh.', true);
    return;
  }
  if (data.registryIssue) {
    health.hidden = false;
    health.append(node('p', data.registryIssue, 'issue'));
  }
  if (building) return renderBuilder();
  const all = store ? data.catalog : [...(data.photos || []), ...data.recipes, ...data.plugins, ...data.skills];
  $('summary').textContent = store ? 'Choose a local tool and give it a unique name.' :
    (data.plugins.length + (data.photos?.length || 0)) + ' plugins  ·  ' + (data.skills.length + data.recipes.length) + ' skills  ·  ' + all.filter(t => t.usable).length + ' active';
  if (!store && data.photoRuntime) {
    const runtime = data.photoRuntime;
    const issues = all.filter(t => t.issue || t.offer?.fallback).length + runtime.quarantined + data.isolatedText + Number(Boolean(data.registryIssue));
    health.hidden = false;
    health.append(node('strong', 'Tool health'), node('span', issues ? issues + ' need attention' :
      runtime.issue ? 'Check runtime' : 'Dependencies ready', issues || runtime.issue ? 'issue' : 'ready'),
      node('p', runtime.issue || runtime.needs + ' · Checked ' + new Date().toLocaleTimeString()));
    if (data.isolatedText) health.append(node('p', data.isolatedText + ' damaged text plugin(s) isolated. Data preserved.', 'issue'));
    if (runtime.quarantined) health.append(node('p', runtime.quarantined + ' damaged photo package(s) isolated. Data preserved.', 'issue'));
  }
  const query = $('search').value.trim().toLowerCase();
  const shown = all.filter(t => [t.name, t.title, t.description, t.id].join(' ').toLowerCase().includes(query));
  if (shown.length) list.append(...shown.map(card));
  else if (query) list.append(node('p', 'No matching tools. Try a different name.'));
  else {
    const box = node('div', null, 'empty');
    box.append(node('h2', 'Add your first tool'), node('p', 'Count words, clean up spacing or remove repeated lines.'),
      button('Explore the store', () => view(true), 'primary'));
    list.append(box);
  }
}
$('try').querySelector('form').onsubmit = async e => {
  e.preventDefault();
  const active = testing;
  $('run').disabled = true;
  try {
    const result = await api.run({ ...active, text: $('input').value });
    if (testing === active) $('result').textContent = result.ok ? result.text : result.error;
  } catch { $('result').textContent = 'Tool unavailable.'; }
  finally { $('run').disabled = false; }
};
$('try').onclose = () => { testing = null; $('input').value = ''; $('result').textContent = ''; };
$('close').onclick = () => $('try').close();
function clearPlan() {
  ++planSerial;
  $('plan').hidden = true;
  $('plan').replaceChildren();
}
function showExisting(row) {
  view(false);
  $('search').value = row.id;
  render();
}
function renderBuilder() {
  const available = data.plugins.filter(p => p.usable);
  for (const [i, title] of ['1 · First', '2 · Then', '3 · Optional'].entries()) {
    const label = node('label', title);
    const menu = node('select');
    menu.append(new Option(i === 2 ? 'Skip' : 'Select a tool', ''));
    for (const row of available) menu.append(new Option(row.name, row.id));
    menu.onchange = clearPlan;
    label.append(menu);
    $('steps').append(label);
  }
  if (available.length < 2) {
    $('steps').append(button('Add tools from Store', () => view(true)));
  }
}
async function suggest(request) {
  if (!data?.ok || busy) return;
  clearPlan();
  message();
  const id = planSerial;
  const box = $('plan');
  let result;
  try { result = await api.plan({ ...request, revision: data.revision }); } catch {}
  if (id !== planSerial || !building) return;
  if (!result?.ok) return message(result?.error || 'Refresh and try again.', true);
  box.hidden = false;
  box.append(node('small', result.status === 'compose' ? 'SKILL PREVIEW' : 'SELECTION'), node('h2', result.message));
  if (result.row) box.append(card(result.row));
  if (result.status === 'missing') box.append(button('Open Store', () => view(true)));
  if (result.status === 'compose') {
    box.append(node('p', result.description), node('code', result.sample));
    result.steps.forEach((step, i) => {
      const plugin = data.plugins.find(p => p.id === step.id);
      box.append(node('p', (i + 1) + ' · ' + plugin.name), node('code', result.preview[i], 'result'));
    });
    const label = node('label', 'Skill name');
    const input = node('input');
    input.id = 'skillName';
    input.maxLength = 60;
    input.placeholder = 'e.g. Study notes count';
    label.append(input);
    box.append(label, node('p', 'Desktop only · Local text · No new plugin · Save after sandbox checks and confirmation'),
      button('Check & save skill', () => change({ action: 'compose', name: input.value,
        ids: result.steps.map(s => s.id) }, 'Skill saved. Use Try it or the displayed chat command.'), 'primary'));
  }
  box.scrollIntoView({ block: 'nearest' });
}
function clearPhoto() {
  if (photoDraft) api.photo({ action: 'discard', token: photoDraft.token, revision: data.revision }).catch(() => {});
  photoDraft = null;
  $('photoPreview').hidden = true;
  $('photoPreview').replaceChildren();
}
function showSample(d) {
  photoDraft = d;
  const box = $('photoPreview');
  const pair = node('div', null, 'samplePair');
  const image = node('img');
  image.alt = 'Verified sample JPEG, mountains at sunset';
  image.src = 'data:image/jpeg;base64,' + d.preview;
  const info = node('div');
  info.append(node('small','SAMPLE PASSED  ·  SANDBOX 5/5'), node('h2', d.name + ' · v' + d.version),
    node('p', d.description), node('p', '360 × 208 · PNG ' + d.before.toLocaleString('en-US') +
      ' bytes → JPEG ' + d.after.toLocaleString('en-US') + ' bytes · Q' + d.quality));
  pair.append(image, info);
  const details = node('details');
  details.append(node('summary', 'Review generated code, tests and package hash'),
    node('code', d.code + '\n\n' + JSON.stringify(d.tests, null, 2) + '\n\nSHA-256 ' + d.digest));
  const actions = node('footer');
  const install = button('Review & install', () => {
    if (photoDraft === d) photoAction({ action: 'install', token: d.token, digest: d.digest });
  }, 'primary');
  install.id = 'installPhoto';
  actions.append(button('Discard', clearPhoto), install);
  box.replaceChildren(pair, node('p', d.permissions), node('p',
    'Pillow 12.3.0 · Voice opens this preset only. Running on your photos requires separate approval.'), details, actions);
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' });
}
function batchReport(result) {
  const box = $('photoResults');
  const list = node('ol');
  for (const r of result.results) list.append(node('li', r.name + ' → ' +
    (r.output ? r.output + ' · ' + r.size + ' bytes · Q' + r.quality : r.error), r.error ? 'issue' : ''));
  box.replaceChildren(node('small', result.stopped ? 'BATCH STOPPED' : 'BATCH RESULTS'),
    node('h2', result.total + ' selected · ' + result.saved + ' saved · ' + result.skipped + ' skipped'),
    list, button('Close results', () => { box.hidden = true; }));
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' });
}
async function photoAction(request) {
  if (busy || !data?.photoRegistryReady) return;
  if (['demo', 'install'].includes(request.action) && !data.photoReady) return;
  busy = true;
  if (request.action === 'install') photoDraft = null;
  clearPhoto();
  $('photoResults').hidden = true;
  document.querySelectorAll('button,#photoForm input,#photoForm select').forEach(el => el.disabled = true);
  message(request.action === 'demo' ? 'Testing generated code and a sample photo…' :
    request.action === 'run' ? 'Choose photos and a separate destination. Review before saving.' : 'Reviewing request…');
  try {
    const result = await api.photo({ ...request, revision: data.revision });
    if (request.action === 'health') {
      await refresh();
      return message(result.ok ? 'Sample verified locally. No user files opened.' : result.error, !result.ok);
    }
    if (!result.ok) {
      if (result.code) {
        $('photoPreview').append(node('code', result.code));
        $('photoPreview').hidden = false;
      }
      return message(result.error, true);
    }
    if (result.existing) { showExisting({ id: result.existing }); message('This tool already exists.'); }
    else if (result.preview) { message(); showSample(result); }
    else if (result.results) { message(); batchReport(result); }
    else {
      view(false);
      await refresh();
      message(request.action === 'install' ? 'Photo tool installed. Reconnect Voice to load it.' : 'Photo tools updated.');
    }
  } catch { message('Request unavailable. Refresh to check the current state.', true); }
  finally {
    busy = false;
    document.querySelectorAll('button,#photoForm input,#photoForm select').forEach(el => el.disabled = false);
  }
}
$('photoTab').onclick = () => view('photo');
$('photoForm').oninput = clearPhoto;
$('photoForm').onsubmit = e => {
  e.preventDefault();
  photoAction({ action: 'demo', kib: $('photoSize').valueAsNumber, floor: Number($('photoQuality').value) });
};
api.onPhoto(async intent => {
  if (busy) return;
  await refresh();
  if (busy || !data?.photoRegistryReady) return;
  if (intent.id) return showExisting(intent);
  if (!data.photoReady) return;
  view('photo');
  $('photoSize').value = intent.kib;
  $('photoQuality').value = '75';
  $('photoForm').requestSubmit();
});
$('builder').onclick = () => view('builder');
$('lookup').onsubmit = e => { e.preventDefault(); suggest({ query: $('task').value }); };
$('task').oninput = clearPlan;
for (const el of $('examples').children) el.onclick = () => {
  $('task').value = el.textContent;
  suggest({ query: el.textContent });
};
$('preview').onclick = () => {
  const ids = Array.from($('steps').querySelectorAll('select'), s => s.value);
  if (!ids[0] || !ids[1]) return message('Choose the first two tools.', true);
  suggest({ ids: ids.filter(Boolean) });
};
$('mine').onclick = () => view(false);
$('store').onclick = () => view(true);
$('refresh').onclick = () => { message(); costsOpen ? readCost(true) : refresh(); };
$('cost').onclick = () => view('cost');
const money = n => '₹' + (n / 100).toFixed(2);
function showCost(s, loadFields) {
  $('costDate').textContent = s.day;
  $('spent').textContent = money(s.spent);
  $('left').textContent = s.cap === null ? 'No limit' : money(s.remaining);
  $('calls').textContent = s.calls;
  $('usage').hidden = s.cap === null;
  $('usage').value = s.cap ? Math.min(s.spent / s.cap, 1) : 1;
  const paused = s.cap !== null && s.remaining < Math.min(s.standard, s.lite, s.voice);
  $('mix').textContent = (paused ? 'Gemini paused  ·  ' : '') + s.counts.standard + ' standard  ·  ' +
    s.counts.lite + ' Flash Lite  ·  ' + s.counts.voice + ' voice';
  if (!loadFields) return;
  costState = s;
  $('cap').value = s.cap === null ? '' : (s.cap / 100).toFixed(2);
  for (const k of ['standard','lite','voice']) $(k === 'voice' ? 'voiceRate' : k).value = (s[k] / 100).toFixed(2);
  $('smart').checked = Boolean(s.smart);
}
async function readCost(loadFields) {
  const n = ++costSerial;
  if (loadFields) costState = null;
  let s;
  try { s = await api.cost(); } catch {}
  if (!costsOpen || n !== costSerial) return;
  if (!s?.ok) { costState = null; return message(s?.error || 'Budget unavailable.', true); }
  showCost(s, loadFields);
}
setInterval(() => { if (costsOpen && !busy && !document.hidden) readCost(false); }, 4000);
$('costForm').onsubmit = async e => {
  e.preventDefault();
  if (busy || !costState) return;
  busy = true;
  ++costSerial;
  $('applyCost').disabled = true;
  const rate = id => Math.round($(id).valueAsNumber * 100);
  try {
    const result = await api.cost({ revision: costState.revision, cap: $('cap').value === '' ? null : rate('cap'),
      standard: rate('standard'), lite: rate('lite'), voice: rate('voiceRate'), smart: Number($('smart').checked) });
    if (!result.ok) return message(result.error, true);
    showCost(result, true);
    message('Budget updated. New rates apply to future requests.');
  } catch { message('Budget unavailable.', true); }
  finally { busy = false; $('applyCost').disabled = false; }
};
$('search').oninput = render;
setInterval(() => {
  if (!document.hidden && !busy && !store && !photoOpen && !building && !costsOpen && !$('try').open &&
      !document.activeElement?.closest('article,dialog') && !document.querySelector('.release[open]')) refresh();
}, 30000);
api.onRefresh(() => { if (!busy) refresh(); });
refresh();
