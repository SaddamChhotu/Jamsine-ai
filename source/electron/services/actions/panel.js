'use strict';

(() => {
  const api = window.jasmineActions;
  if (!api) return;

  let currentState = null;
  let activeFilter = 'all';
  let searchQuery = '';
  const el = (id) => document.getElementById(id);

  function showBanner(msg) {
    const b = el('ah-banner');
    if (!b) return;
    if (!msg) { b.hidden = true; b.textContent = ''; return; }
    b.hidden = false;
    b.textContent = msg;
  }

  function statusLabel(st) {
    switch (st) {
      case 'completed': return 'Completed';
      case 'partially_completed': return 'Partially Done';
      case 'stopped': return 'Stopped';
      case 'blocked': return 'Blocked';
      case 'failed': return 'Failed';
      case 'running': return 'Running';
      case 'queued': return 'Queued';
      default: return st || 'Done';
    }
  }

  function matchesFilter(e, f) {
    if (f === 'all') return true;
    if (f === 'sent') return e.alreadySent === true;
    if (f === 'stopped') return e.status === 'stopped' || e.status === 'partially_completed';
    if (f === 'blocked') return e.status === 'blocked' || e.status === 'failed';
    return true;
  }

  function matchesSearch(e, q) {
    if (!q) return true;
    return [e.title, e.kind, e.summaryHi, e.status, e.device].join(' ').toLowerCase().includes(q);
  }

  function buildCard(entry) {
    const card = document.createElement('article');
    card.className = 'ah-card';

    const top = document.createElement('div');
    top.className = 'ah-card-top';

    const title = document.createElement('span');
    title.className = 'ah-title';
    title.textContent = entry.title || entry.kind;

    const tags = document.createElement('div');
    tags.className = 'ah-tags';

    const badge = document.createElement('span');
    badge.className = `ah-status ${entry.status}`;
    badge.textContent = statusLabel(entry.status);
    tags.append(badge);

    if (entry.alreadySent) {
      const sent = document.createElement('span');
      sent.className = 'ah-sent-pill';
      sent.textContent = 'Already Sent';
      tags.append(sent);
    }

    const time = document.createElement('span');
    time.className = 'ah-meta';
    time.textContent = entry.startedAt ? new Date(entry.startedAt).toLocaleTimeString() : '';
    tags.append(time);

    top.append(title, tags);

    const summary = document.createElement('p');
    summary.className = 'ah-summary';
    summary.textContent = entry.summaryHi || '';

    card.append(top, summary);

    if (Array.isArray(entry.steps) && entry.steps.length > 0) {
      const ul = document.createElement('ul');
      ul.className = 'ah-steps';
      for (const s of entry.steps) {
        const li = document.createElement('li');
        li.textContent = `${s.name} — ${s.status}${s.alreadySent ? ' (पहले भेजा जा चुका)' : ''}${s.detail ? `: ${s.detail}` : ''}`;
        ul.append(li);
      }
      card.append(ul);
    }

    return card;
  }

  function render() {
    if (!currentState) return;
    el('ah-version').textContent = `v${currentState.appVersion || '—'}`;
    const hist = currentState.history || { entries: [], activeCount: 0 };
    const stop = currentState.stop || { queuedJobs: 0, lastStopAt: 0 };
    el('ah-active-badge').textContent = `${hist.activeCount || 0} सक्रिय · ${stop.queuedJobs || 0} कतार`;
    el('ah-last-stop').textContent = stop.lastStopAt
      ? `अंतिम Emergency Stop: ${new Date(stop.lastStopAt).toLocaleTimeString()}`
      : 'अंतिम Emergency Stop: —';

    const all = Array.isArray(hist.entries) ? hist.entries : [];
    const q = searchQuery.trim().toLowerCase();
    const searched = all.filter((e) => matchesSearch(e, q));

    el('ah-cnt-all').textContent = String(searched.length);
    el('ah-cnt-sent').textContent = String(searched.filter((e) => e.alreadySent === true).length);
    el('ah-cnt-stopped').textContent = String(searched.filter((e) => e.status === 'stopped' || e.status === 'partially_completed').length);
    el('ah-cnt-blocked').textContent = String(searched.filter((e) => e.status === 'blocked' || e.status === 'failed').length);

    const visible = searched.filter((e) => matchesFilter(e, activeFilter));
    const list = el('ah-list');
    if (visible.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ah-empty';
      empty.textContent = 'अभी कोई एक्शन रिकॉर्ड नहीं मिला।';
      list.replaceChildren(empty);
      return;
    }
    list.replaceChildren(...visible.map(buildCard));
  }

  el('ah-search')?.addEventListener('input', (e) => {
    searchQuery = String(e.target.value || '');
    render();
  });

  for (const btn of document.querySelectorAll('.ah-filter')) {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter || 'all';
      for (const b of document.querySelectorAll('.ah-filter')) {
        b.classList.toggle('active', b === btn);
        b.setAttribute('aria-pressed', String(b === btn));
      }
      render();
    });
  }

  el('ah-stop-btn')?.addEventListener('click', async () => {
    const btn = el('ah-stop-btn');
    btn.disabled = true;
    try {
      const res = await api.triggerEmergencyStop();
      if (res?.summaryHi) showBanner(res.summaryHi);
      if (res?.state) { currentState = res.state; render(); }
    } finally {
      btn.disabled = false;
    }
  });

  el('ah-clear-btn')?.addEventListener('click', async () => {
    const res = await api.clearHistory().catch(() => null);
    if (res?.state) { currentState = res.state; render(); }
    showBanner('Action History साफ़ कर दी गई।');
  });

  el('ah-disable-ui')?.addEventListener('click', async () => {
    await api.setUiFlag(false).catch(() => {});
  });

  const unsub = api.onState((st) => {
    if (!st || !st.authorized) return;
    currentState = st;
    render();
  });

  window.addEventListener('beforeunload', () => { try { unsub(); } catch {} });

  api.getState().then((st) => {
    if (st && st.ok) { currentState = st; render(); }
    else showBanner('इतिहास उपलब्ध नहीं है। ऐप अनलॉक करके फिर खोलें।');
  }).catch(() => showBanner('इतिहास लोड नहीं हुआ। कृपया फिर खोलें।'));
})();
