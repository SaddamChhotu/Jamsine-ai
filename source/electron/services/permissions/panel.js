'use strict';

(() => {
  const api = window.jasminePermissions;
  if (!api) return;

  let currentState = null;
  const el = (id) => document.getElementById(id);

  function showBanner(msg, isError = false) {
    const b = el('ps-banner');
    if (!b) return;
    if (!msg) {
      b.hidden = true;
      b.textContent = '';
      b.className = 'ps-banner';
      return;
    }
    b.hidden = false;
    b.textContent = msg;
    b.className = `ps-banner${isError ? ' error' : ''}`;
  }

  function renderMarkers(markers) {
    const box = el('ps-marker-list');
    if (!box) return;
    if (!Array.isArray(markers) || markers.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'ps-meta';
      empty.textContent = 'अभी कोई custom private marker नहीं जोड़ा गया है।';
      box.replaceChildren(empty);
      return;
    }
    const chips = markers.map((marker) => {
      const chip = document.createElement('span');
      chip.className = 'ps-marker-chip';
      const txt = document.createElement('span');
      txt.textContent = marker;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '×';
      btn.setAttribute('aria-label', `Remove ${marker}`);
      btn.addEventListener('click', async () => {
        const next = markers.filter((m) => m !== marker);
        const res = await api.updateShield({ customMarkers: next }).catch(() => null);
        if (res?.state) { currentState = res.state; render(); }
      });
      chip.append(txt, btn);
      return chip;
    });
    box.replaceChildren(...chips);
  }

  function renderGrants(grants) {
    const list = el('ps-grants-list');
    const cnt = el('ps-grants-count');
    if (!list) return;
    const arr = Array.isArray(grants) ? grants : [];
    if (cnt) cnt.textContent = `${arr.length} सक्रिय`;
    if (arr.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ps-empty';
      empty.textContent = 'अभी कोई सक्रिय सत्र मंज़ूरी नहीं है।';
      list.replaceChildren(empty);
      return;
    }
    const rows = arr.map((g) => {
      const row = document.createElement('div');
      row.className = 'ps-grant-row';
      const info = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = `${g.scope} · ${g.summary || g.resource}`;
      const sub = document.createElement('div');
      sub.className = 'ps-meta';
      const exp = g.expiresAt ? new Date(g.expiresAt).toLocaleTimeString() : '—';
      sub.textContent = `Mode: ${g.mode}${g.projectId ? ` · Project: ${g.projectId}` : ''} · Expires: ${exp}`;
      info.append(strong, sub);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ps-btn';
      btn.textContent = 'Revoke';
      btn.addEventListener('click', async () => {
        const res = await api.revokeOne(g.id).catch(() => null);
        if (res?.state) { currentState = res.state; render(); }
      });
      row.append(info, btn);
      return row;
    });
    list.replaceChildren(...rows);
  }

  function render() {
    if (!currentState) return;
    el('ps-version').textContent = `v${currentState.appVersion || '—'}`;
    const shield = currentState.shield || {};
    const badge = el('ps-shield-badge');
    badge.textContent = shield.enabled ? 'Shield ON' : 'Shield OFF';
    badge.className = `ps-chip ${shield.enabled ? 'ps-chip-ok' : 'ps-chip-off'}`;

    const pol = currentState.permissions?.policy || {};
    if (pol.read) el('pol-read').value = pol.read;
    if (pol.save) el('pol-save').value = pol.save;
    if (pol.send_online) el('pol-send').value = pol.send_online;
    el('pol-install').value = 'always_ask';

    el('sh-enabled').checked = shield.enabled !== false;
    el('sh-secrets').checked = shield.autoRedactSecrets !== false;
    el('sh-paths').checked = shield.redactHostPaths !== false;
    el('sh-files').checked = shield.blockSensitiveFiles !== false;
    el('sh-strict').checked = shield.strictBlockOnPrivateMarker === true;

    const st = shield.stats || {};
    el('ps-stats').textContent = `जाँचे गए: ${st.inspectedCount || 0} · छिपाए गए: ${st.redactedCount || 0} · रोके गए: ${st.blockedCount || 0}`;

    renderMarkers(shield.customMarkers || []);
    renderGrants(currentState.permissions?.activeGrants || []);
  }

  for (const [id, scope] of [['pol-read', 'read'], ['pol-save', 'save'], ['pol-send', 'send_online']]) {
    el(id)?.addEventListener('change', async (e) => {
      showBanner('');
      const res = await api.setPolicy(scope, e.target.value).catch(() => null);
      if (!res || !res.ok) {
        showBanner(res?.error || 'Could not update policy.', true);
      }
      if (res?.state) { currentState = res.state; render(); }
    });
  }

  for (const [id, key] of [
    ['sh-enabled', 'enabled'],
    ['sh-secrets', 'autoRedactSecrets'],
    ['sh-paths', 'redactHostPaths'],
    ['sh-files', 'blockSensitiveFiles'],
    ['sh-strict', 'strictBlockOnPrivateMarker'],
  ]) {
    el(id)?.addEventListener('change', async (e) => {
      showBanner('');
      const res = await api.updateShield({ [key]: Boolean(e.target.checked) }).catch(() => null);
      if (!res || !res.ok) showBanner(res?.error || 'Could not update Privacy Shield.', true);
      if (res?.state) { currentState = res.state; render(); }
    });
  }

  el('ps-marker-add')?.addEventListener('click', async () => {
    const inp = el('ps-marker-input');
    const val = String(inp?.value || '').trim();
    if (val.length < 3) {
      showBanner('Marker कम से कम 3 अक्षर का होना चाहिए।', true);
      return;
    }
    const existing = currentState?.shield?.customMarkers || [];
    const res = await api.updateShield({ customMarkers: [...existing, val] }).catch(() => null);
    if (!res || !res.ok) {
      showBanner(res?.error || 'Could not add private marker.', true);
    } else {
      inp.value = '';
      showBanner('Private marker सुरक्षित रूप से जुड़ गया।');
    }
    if (res?.state) { currentState = res.state; render(); }
  });

  el('ps-revoke-all')?.addEventListener('click', async () => {
    const res = await api.revokeAll().catch(() => null);
    if (res?.ok) showBanner(`सभी सक्रिय मंज़ूरियाँ रद्द की गईं (${res.count || 0})।`);
    if (res?.state) { currentState = res.state; render(); }
  });

  el('ps-preview-btn')?.addEventListener('click', async () => {
    const text = String(el('ps-preview-input')?.value || '');
    const res = await api.previewText(text).catch(() => null);
    const out = el('ps-preview-output');
    const verdict = el('ps-preview-verdict');
    if (!res || !res.ok) {
      showBanner(res?.error || 'Preview unavailable.', true);
      return;
    }
    verdict.textContent = res.blocked
      ? 'BLOCKED (बाहर नहीं जाएगा)'
      : (res.redactedCount > 0 ? `REDACTED (${res.redactedCount} विवरण छिपाए गए)` : 'CLEAN (सुरक्षित)');
    out.hidden = false;
    out.textContent = `${res.previewHi}\n\n--- सुरक्षित आउटपुट ---\n${res.redactedPrompt}`;
  });

  el('ps-disable-ui')?.addEventListener('click', async () => {
    await api.setUiFlag(false).catch(() => {});
  });

  const unsub = api.onState((st) => {
    if (!st || !st.authorized) return;
    currentState = st;
    render();
  });

  window.addEventListener('beforeunload', () => {
    try { unsub(); } catch {}
  });

  api.getState().then((st) => {
    if (st && st.ok) {
      currentState = st;
      render();
    } else if (st?.error) {
      showBanner(st.error, true);
    }
  }).catch(() => {
    showBanner('Could not load Permissions & Privacy Shield state.', true);
  });
})();
