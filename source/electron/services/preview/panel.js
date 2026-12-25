'use strict';

const $ = (id) => document.getElementById(id);

function showBanner(message, tone = 'info') {
  const el = $('banner');
  if (!message) {
    el.hidden = true;
    el.textContent = '';
    el.className = 'banner';
    return;
  }
  el.hidden = false;
  el.textContent = message;
  el.className = tone === 'error' ? 'banner error' : tone === 'warn' ? 'banner warn' : 'banner';
}

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

function renderPreviews(previews) {
  const list = $('previewList');
  list.replaceChildren();
  const items = Array.isArray(previews?.items) ? previews.items : [];
  if (!items.length) {
    list.append(makeEl('div', 'empty', 'अभी कोई बदलाव प्रीव्यू दर्ज नहीं है।'));
    return;
  }
  for (const item of items) {
    const card = makeEl('div', `entry${item.reversibility === 'irreversible' ? ' irreversible' : ''}`);
    const head = makeEl('div', 'entry-head');
    head.append(makeEl('span', 'entry-title', item.title || item.kind));
    const badgeClass = item.reversibility === 'irreversible' ? 'badge warn' : 'badge ok';
    const badgeText = item.reversibility === 'irreversible'
      ? `Irreversible · ${item.status}`
      : `Reversible · ${item.status}`;
    head.append(makeEl('span', badgeClass, badgeText));
    card.append(head);

    card.append(makeEl('div', 'meta', `गंतव्य (Destination): ${item.destination}`));
    if (Array.isArray(item.targets) && item.targets.length) {
      const names = item.targets.map((t) => t.diffSummary ? `${t.displayTarget} (${t.diffSummary})` : t.displayTarget).join(', ');
      card.append(makeEl('div', 'meta', `फ़ाइलें / लक्ष्य: ${names}`));
    }
    card.append(makeEl('div', 'meta', item.impactHi || item.impactEn));

    if (item.reversibility === 'irreversible' && item.irreversibleWarningHi) {
      card.append(makeEl('div', 'warning-box', `⚠️ ${item.irreversibleWarningHi}`));
    }

    if (item.status === 'pending') {
      const actions = makeEl('div', 'entry-actions');
      const approveBtn = makeEl(
        'button',
        item.reversibility === 'irreversible' ? 'btn warn small-btn' : 'btn primary small-btn',
        item.reversibility === 'irreversible' ? 'मैं समझता हूँ — आगे बढ़ें' : 'मंज़ूरी दें (Approve)',
      );
      approveBtn.type = 'button';
      approveBtn.onclick = async () => {
        const res = await window.jasminePreviewUndo.decidePreview(
          item.id,
          true,
          item.reversibility === 'irreversible',
        );
        if (!res?.ok) showBanner(res?.warningHi || res?.messageHi || res?.reason || 'मंज़ूरी नहीं हुई।', 'warn');
        else showBanner('प्रीव्यू मंज़ूर किया गया।', 'info');
        if (res?.state) render(res.state);
      };

      const rejectBtn = makeEl('button', 'btn secondary small-btn', 'रद्द करें (Cancel)');
      rejectBtn.type = 'button';
      rejectBtn.onclick = async () => {
        const res = await window.jasminePreviewUndo.decidePreview(item.id, false, false);
        showBanner('बदलाव रद्द कर दिया गया — कोई फ़ाइल नहीं बदली।', 'info');
        if (res?.state) render(res.state);
      };

      actions.append(approveBtn, rejectBtn);
      card.append(actions);
    }

    list.append(card);
  }
}

function renderUndo(undo) {
  const list = $('undoList');
  list.replaceChildren();
  const items = Array.isArray(undo?.items) ? undo.items : [];
  if (!items.length) {
    list.append(makeEl('div', 'empty', 'अभी कोई Undo रिकॉर्ड नहीं है।'));
    return;
  }
  for (const item of items) {
    const isConflict = item.liveState === 'edited_after_change';
    const card = makeEl('div', `entry${!item.reversible ? ' irreversible' : ''}${isConflict ? ' conflict' : ''}`);
    const head = makeEl('div', 'entry-head');
    head.append(makeEl('span', 'entry-title', item.title || item.displayTarget));
    let badgeClass = 'badge';
    let badgeText = item.liveState;
    if (item.canUndo) { badgeClass = 'badge ok'; badgeText = 'Undo उपलब्ध'; }
    else if (item.liveState === 'edited_after_change') { badgeClass = 'badge danger'; badgeText = 'आपका नया एडिट सुरक्षित'; }
    else if (!item.reversible) { badgeClass = 'badge warn'; badgeText = 'Undo उपलब्ध नहीं'; }
    else if (item.liveState === 'undone') { badgeClass = 'badge'; badgeText = 'Undone'; }
    head.append(makeEl('span', badgeClass, badgeText));
    card.append(head);

    card.append(makeEl('div', 'meta', `लक्ष्य: ${item.displayTarget} · ${item.destination}`));
    card.append(makeEl('div', 'meta', item.liveReasonHi || ''));

    if (item.canUndo) {
      const actions = makeEl('div', 'entry-actions');
      const undoBtn = makeEl('button', 'btn primary small-btn', '↩️ Undo करें');
      undoBtn.type = 'button';
      undoBtn.onclick = async () => {
        const res = await window.jasminePreviewUndo.executeUndo(item.id);
        if (!res?.ok) {
          showBanner(res?.messageHi || 'Undo रोक दिया गया।', 'warn');
        } else {
          showBanner(res.messageHi || 'बदलाव सुरक्षित रूप से वापस हो गया।', 'info');
        }
        if (res?.state) render(res.state);
      };
      actions.append(undoBtn);
      card.append(actions);
    }

    list.append(card);
  }
}

function render(state) {
  if (!state || !state.authorized) {
    showBanner('Preview Mode & Universal Undo देखने के लिए Jasmine अनलॉक और साइन-इन होना ज़रूरी है।', 'error');
    $('previewList').replaceChildren();
    $('undoList').replaceChildren();
    return;
  }
  $('versionBadge').textContent = `v${state.appVersion || '3.6.0'}`;
  $('pendingCount').textContent = String(state.previews?.pendingCount || 0);
  $('undoableCount').textContent = String(state.undo?.undoableCount || 0);
  $('totalUndoCount').textContent = String(state.undo?.total || 0);
  renderPreviews(state.previews);
  renderUndo(state.undo);
}

async function refreshState() {
  const trigger = $('refreshBtn');
  if (trigger.disabled) return;
  trigger.disabled = true;
  showBanner('');
  try {
    render(await window.jasminePreviewUndo.getState());
  } catch {
    showBanner('स्थिति लोड नहीं हो सकी। कृपया फिर कोशिश करें।', 'error');
  } finally {
    trigger.disabled = false;
  }
}
$('refreshBtn').onclick = refreshState;
$('clearPreviewsBtn').onclick = async () => {
  const res = await window.jasminePreviewUndo.clearPreviews();
  showBanner(res?.ok ? 'प्रीव्यू सूची साफ़ कर दी गई।' : 'प्रीव्यू साफ़ नहीं हो सका।', res?.ok ? 'info' : 'error');
  if (res?.state) render(res.state);
};

$('fallbackBtn').onclick = async () => {
  await window.jasminePreviewUndo.setUiFlag(false);
};

window.jasminePreviewUndo.onState((st) => render(st));
refreshState();
