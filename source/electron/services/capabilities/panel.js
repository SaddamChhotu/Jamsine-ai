'use strict';

(() => {
  const api = window.jasmineFeatureManager;
  if (!api) return;

  let currentSnapshot = null;
  let activeFilter = 'all';
  let searchQuery = '';
  const savingIds = new Set();

  const el = (id) => document.getElementById(id);

  function showBanner(text, kind = 'info') {
    const box = el('fm-banner');
    if (!box) return;
    if (!text) {
      box.hidden = true;
      box.textContent = '';
      box.className = 'fm-banner';
      return;
    }
    box.hidden = false;
    box.textContent = text;
    box.className = `fm-banner${kind === 'error' ? ' error' : (kind === 'warn' ? ' warn' : '')}`;
  }

  function statusCategory(status) {
    if (status === 'ready') return 'ready';
    if (status === 'off') return 'off';
    if (status === 'unknown') return 'unknown';
    return 'attention';
  }

  function statusText(status) {
    switch (status) {
      case 'ready': return 'Ready';
      case 'off': return 'Off';
      case 'unavailable': return 'Unavailable';
      case 'needs_setup': return 'Needs Setup';
      case 'needs_permission': return 'Needs Permission';
      case 'busy': return 'Busy';
      default: return 'Unknown';
    }
  }

  function deviceText(device) {
    if (device === 'both') return 'Desktop + Mobile';
    if (device === 'mobile') return 'Mobile';
    return 'Desktop';
  }

  function matchesSearch(item, q) {
    if (!q) return true;
    const hay = [item.label, item.labelHi, item.description, item.reasonText, ...(item.aliases || [])]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  }

  function matchesFilter(item, filter) {
    if (filter === 'all') return true;
    return statusCategory(item.status) === filter;
  }

  function buildCard(item) {
    const card = document.createElement('article');
    card.className = `fm-card${savingIds.has(item.id) ? ' saving' : ''}`;
    card.dataset.capabilityId = item.id;

    const body = document.createElement('div');
    body.className = 'fm-card-body';

    const top = document.createElement('div');
    top.className = 'fm-card-top';

    const name = document.createElement('span');
    name.className = 'fm-card-name';
    name.textContent = item.labelHi && item.labelHi !== item.label
      ? `${item.label} · ${item.labelHi}`
      : item.label;

    const badge = document.createElement('span');
    badge.className = `fm-status ${item.status}`;
    badge.textContent = statusText(item.status);

    const dev = document.createElement('span');
    dev.className = 'fm-device-tag';
    dev.textContent = deviceText(item.device);

    top.append(name, badge, dev);

    const reason = document.createElement('p');
    reason.className = 'fm-card-reason';
    reason.textContent = item.reasonText || item.description || '';

    body.append(top, reason);

    if (item.nextStep) {
      const next = document.createElement('p');
      next.className = 'fm-card-next';
      next.textContent = `अगला कदम: ${item.nextStep}`;
      body.append(next);
    }

    const ctrl = document.createElement('div');
    ctrl.className = 'fm-card-control';

    if (item.kind === 'skill' && item.canToggle === true) {
      const label = document.createElement('label');
      label.className = 'fm-switch';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = item.enabled === true;
      input.disabled = savingIds.has(item.id);
      input.setAttribute('aria-label', `${item.label} toggle`);
      const text = document.createElement('span');
      text.textContent = savingIds.has(item.id) ? 'Saving…' : (item.enabled === true ? 'On' : 'Off');

      input.addEventListener('change', async () => {
        const nextVal = Boolean(input.checked);
        const gen = currentSnapshot?.generation;
        savingIds.add(item.id);
        render();
        showBanner('');
        try {
          const res = await api.toggleSkill(item.id, nextVal, gen);
          if (!res || !res.ok) {
            showBanner(res?.error || 'Could not update skill setting.', 'error');
            const fresh = await api.refresh();
            if (fresh && fresh.ok) currentSnapshot = fresh;
          } else {
            if (res.snapshot) currentSnapshot = res.snapshot;
            if (res.notice) showBanner(res.notice, 'warn');
          }
        } catch {
          showBanner('Could not reach host to update skill.', 'error');
        } finally {
          savingIds.delete(item.id);
          render();
        }
      });

      label.append(input, text);
      ctrl.append(label);
    } else {
      const ro = document.createElement('span');
      ro.className = 'fm-readonly-tag';
      ro.textContent = 'Read-only';
      if (item.toggleReason) ro.title = item.toggleReason;
      ctrl.append(ro);
    }

    card.append(body, ctrl);
    return card;
  }

  function renderGroup(containerId, countId, items, emptyText) {
    const list = el(containerId);
    const cnt = el(countId);
    if (!list) return;
    if (cnt) cnt.textContent = String(items.length);
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'fm-empty';
      empty.textContent = emptyText;
      list.replaceChildren(empty);
      return;
    }
    list.replaceChildren(...items.map(buildCard));
  }

  function render() {
    if (!currentSnapshot) return;
    const allItems = Array.isArray(currentSnapshot.items) ? currentSnapshot.items : [];
    el('fm-version').textContent = `v${currentSnapshot.appVersion || '—'}`;
    el('fm-device').textContent = currentSnapshot.device === 'mobile' ? 'Mobile' : 'Desktop';
    el('fm-updated').textContent = currentSnapshot.checkedAt
      ? `अंतिम जाँच: ${new Date(currentSnapshot.checkedAt).toLocaleTimeString()}`
      : 'अंतिम जाँच: —';

    if (currentSnapshot.helpFallbackNote) {
      showBanner(currentSnapshot.helpFallbackNote, 'warn');
    }

    const q = searchQuery.trim().toLowerCase();
    const searchMatched = allItems.filter((item) => matchesSearch(item, q));

    // Accurate non-double-counted counts per unique capability record.
    el('cnt-all').textContent = String(searchMatched.length);
    el('cnt-ready').textContent = String(searchMatched.filter((i) => statusCategory(i.status) === 'ready').length);
    el('cnt-off').textContent = String(searchMatched.filter((i) => statusCategory(i.status) === 'off').length);
    el('cnt-attention').textContent = String(searchMatched.filter((i) => statusCategory(i.status) === 'attention').length);
    el('cnt-unknown').textContent = String(searchMatched.filter((i) => statusCategory(i.status) === 'unknown').length);

    const visible = searchMatched.filter((item) => matchesFilter(item, activeFilter));

    renderGroup(
      'list-skills',
      'cnt-group-skills',
      visible.filter((i) => i.kind === 'skill'),
      'इस फ़िल्टर में कोई कस्टम स्किल नहीं है। नई स्किल Skills कार्ड से जोड़ें।'
    );
    renderGroup(
      'list-builtins',
      'cnt-group-builtins',
      visible.filter((i) => i.kind === 'builtin'),
      'इस फ़िल्टर में कोई बिल्ट-इन सुविधा नहीं मिली।'
    );
    renderGroup(
      'list-tools',
      'cnt-group-tools',
      visible.filter((i) => i.kind === 'tool'),
      'वर्तमान सत्र में कोई अतिरिक्त सक्रिय टूल पंजीकृत नहीं है।'
    );
  }

  el('fm-search')?.addEventListener('input', (e) => {
    searchQuery = String(e.target.value || '');
    render();
  });

  for (const btn of document.querySelectorAll('.fm-filter')) {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter || 'all';
      for (const b of document.querySelectorAll('.fm-filter')) {
        b.classList.toggle('active', b === btn);
        b.setAttribute('aria-pressed', String(b === btn));
      }
      render();
    });
  }

  el('fm-refresh')?.addEventListener('click', async () => {
    showBanner('');
    try {
      const snap = await api.refresh();
      if (snap && snap.ok) {
        currentSnapshot = snap;
        render();
      } else {
        showBanner(snap?.error || 'Refresh failed.', 'error');
      }
    } catch {
      showBanner('Refresh failed.', 'error');
    }
  });

  el('fm-legacy')?.addEventListener('click', () => {
    api.openLegacyHelp().catch(() => {});
  });

  el('fm-open-skills')?.addEventListener('click', () => {
    api.openSkillsEditor().catch(() => {});
  });

  el('fm-disable-ui')?.addEventListener('click', async () => {
    const res = await api.setUiFlag(false).catch(() => null);
    if (!res || !res.ok) {
      showBanner(res?.error || 'Could not switch back to Classic dialog.', 'error');
    }
  });

  const unsub = api.onSnapshot((snap) => {
    if (!snap || !snap.authorized) return;
    currentSnapshot = snap;
    render();
  });

  window.addEventListener('beforeunload', () => {
    try { unsub(); } catch {}
  });

  api.getSnapshot().then((snap) => {
    if (snap && snap.ok) {
      currentSnapshot = snap;
      render();
    } else if (snap && snap.error) {
      showBanner(snap.error, 'error');
    }
  }).catch(() => {
    showBanner('Could not load live capability status.', 'error');
  });
})();
