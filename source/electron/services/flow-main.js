'use strict';

const { resolveStartupSelection } = require('./chat-selection');
const { mergeMultipleChatsIntoTarget } = require('./chat-merge');

function register({
  ipcMain,
  authorize,
  bridge,
  store,
  idle,
  changed,
  selectionStore = null,
  organization = null,
  onExternalSync = null,
  onActiveChatChange = null,
}) {
  const initial = selectionStore?.load?.() || null;
  let rev = initial?.revision || 0;
  let holdUntil = 0;
  let activeChatId = initial && !initial.cleared ? (initial.activeChatId || '') : '';
  let pendingActiveId = '';

  const handle = (name, fn) => ipcMain.handle('organization:' + name, (e, p) => authorize(e, () => fn(p, e)));
  const available = () => idle() && !(bridge()?._pendingLiveMobileTurn);

  const getArchivedIds = () => {
    try {
      const state = organization?.state?.();
      if (!state || state.error || !Array.isArray(state.links)) return new Set();
      return new Set(state.links.filter((l) => l && l.archivedAt && l.chatId).map((l) => l.chatId));
    } catch {
      return new Set();
    }
  };

  const notifyActiveChat = (id) => {
    if (typeof onActiveChatChange !== 'function') return;
    try {
      const proj = id ? organization?.getProjectForChat?.(id) : null;
      onActiveChatChange({ chatId: id || '', projectId: proj?.id || '' });
    } catch {}
  };

  const persistSelection = (id, revision, { cleared = false } = {}) => {
    notifyActiveChat(cleared ? '' : id);
    if (!selectionStore) return;
    try {
      if (cleared || !id) {
        selectionStore.clear(revision);
      } else {
        const archived = getArchivedIds();
        if (!archived.has(id) && id !== 'jasmine-mobile-bridge') {
          selectionStore.save({ activeChatId: id, revision, cleared: false });
        }
      }
    } catch { /* non-fatal; disk errors should not break active session */ }
  };

  handle('selection', async (payload = {}) => {
    const action = typeof payload?.action === 'string' ? payload.action : 'get';
    if (action === 'clear') {
      if (holdUntil > Date.now()) return { ok: false, retry: true };
      const nextRev = ++rev;
      activeChatId = '';
      pendingActiveId = '';
      persistSelection('', nextRev, { cleared: true });
      const b = bridge();
      if (b && typeof b.clearDesktopSelection === 'function') {
        await b.clearDesktopSelection(nextRev);
      }
      return { ok: true, activeChatId: '', cleared: true, revision: nextRev };
    }

    const stored = selectionStore?.load?.() || null;
    const rows = (await store.load()) || [];
    const archivedIds = getArchivedIds();
    const resolved = resolveStartupSelection({
      selection: stored,
      chats: rows,
      archivedIds,
      legacyActiveId: typeof payload?.legacyId === 'string' ? payload.legacyId : '',
    });

    if (resolved.activeChatId) {
      const nextRev = ++rev;
      activeChatId = resolved.activeChatId;
      pendingActiveId = '';
      if (resolved.needsPersist || !stored?.exists) {
        persistSelection(resolved.activeChatId, nextRev, { cleared: false });
      }
      const b = bridge();
      if (b && !b._pendingLiveMobileTurn) {
        try {
          await b.selectDesktopChat(resolved.activeChatId, nextRev);
        } catch { /* best effort */ }
      }
      return { ok: true, ...resolved, revision: nextRev };
    }

    // No usable chats (fresh profile or all archived) -> draft mode
    const nextRev = ++rev;
    activeChatId = '';
    pendingActiveId = '';
    if (resolved.needsPersist || (stored?.exists && !stored.cleared)) {
      persistSelection('', nextRev, { cleared: true });
    }
    const b = bridge();
    if (b && typeof b.clearDesktopSelection === 'function' && !b._pendingLiveMobileTurn) {
      try {
        await b.clearDesktopSelection(nextRev);
      } catch { /* best effort */ }
    }
    return { ok: true, ...resolved, revision: nextRev };
  });

  handle('active', async (id) => {
    const b = bridge();
    if (typeof id !== 'string' || !id.trim()) return false;
    if (holdUntil > Date.now()) return false;
    const nextRev = ++rev;
    const accepted = b
      ? await b.selectDesktopChat(id, nextRev)
      : !!(await store.load())?.some((row) => row && row.id === id);
    if (accepted) {
      activeChatId = id;
      pendingActiveId = '';
      persistSelection(id, nextRev, { cleared: false });
    } else {
      // New chat may not be flushed to chats.json yet; promote it as soon as save-chats lands.
      const rows = (await store.load()) || [];
      if (!rows.some((row) => row && row.id === id)) {
        pendingActiveId = id;
      }
    }
    return accepted;
  });

  handle('hold', () => {
    if (!available()) return false;
    holdUntil = Date.now() + 30000;
    if (bridge()) bridge()._switchingDesktop = holdUntil;
    return true;
  });

  handle('release', () => {
    holdUntil = 0;
    if (bridge()) bridge()._switchingDesktop = 0;
    return true;
  });

  handle('select', async ({ from, id, rows, create, remove, clear } = {}, event) => {
    if (!available()) return { retry: true };
    if (store?.hasExternalDiskChangeSync?.()) {
      const ext = await store.syncFromDiskIfChanged();
      if (ext?.changed) {
        const synced = await onExternalChatsUpdated(ext.chats);
        try { await onExternalSync?.({ chats: ext.chats, activeChatId: synced.activeChatId, diskRev: ext.diskRev }); } catch {}
        return { retry: true, externalSync: true };
      }
    }
    const isClear = Boolean(clear && !id);
    if (
      Date.now() >= holdUntil ||
      !Array.isArray(rows) ||
      (!isClear && (!id || typeof id !== 'string' || !rows.some((x) => x && x.id === id)))
    ) {
      throw Error('Invalid switch');
    }
    const b = bridge();
    const selection = ++rev;
    if (b) {
      const saved = await b.saveDesktopChats(rows, {
        id: isClear ? '' : id,
        from,
        remove,
        create,
        clear: isClear,
        revision: selection,
        allowed: () => authorize(event, () => available() && Date.now() < holdUntil),
      });
      if (!saved) throw Error('Not saved');
    } else if (!(await store.save(rows))) {
      throw Error('Not saved');
    }
    const latest = await store.load();
    activeChatId = isClear ? '' : id;
    pendingActiveId = '';
    persistSelection(activeChatId, selection, { cleared: isClear });
    return authorize(event, () => {
      changed();
      return { ok: true, rows: latest, activeChatId };
    });
  });

  handle('rename-chat', async ({ id, title } = {}, event) => {
    if (!available() || holdUntil > Date.now()) return { retry: true };
    if (typeof id !== 'string' || !id.trim() || id === 'jasmine-mobile-bridge') throw Error('Invalid chat');
    if (typeof title !== 'string' || /[\x00-\x1f]/.test(title)) throw Error('Invalid title');
    const clean = title.normalize('NFC').trim().replace(/\s+/gu, ' ');
    if (!clean || Array.from(clean).length > 120) throw Error('Invalid title');
    const b = bridge();
    if (b && typeof b.renameDesktopChat === 'function') {
      const res = await b.renameDesktopChat(id, clean);
      if (!res?.ok) {
        if (res?.error === 'missing') throw Error('Missing chat');
        if (res?.error === 'unavailable') throw Error('History unavailable');
        throw Error('Not saved');
      }
      const latest = Array.isArray(res.rows) ? res.rows : await store.load();
      return authorize(event, () => {
        changed();
        return { ok: true, id, title: clean, rows: latest };
      });
    }
    const rows = await store.load();
    if (!Array.isArray(rows)) throw Error('History unavailable');
    const idx = rows.findIndex((x) => x && x.id === id);
    if (idx === -1) throw Error('Missing chat');
    const next = rows.map((x, i) => (i === idx ? { ...x, title: clean, titleUpdatedAt: Date.now() } : x));
    const saved = b ? await b.saveDesktopChats(next) : await store.save(next);
    if (!saved) throw Error('Not saved');
    const latest = await store.load();
    return authorize(event, () => {
      changed();
      return { ok: true, id, title: clean, rows: latest };
    });
  });

  handle('merge-chats', async ({ targetId, sourceIds } = {}, event) => {
    if (!available() || holdUntil > Date.now()) return { retry: true };
    if (typeof targetId !== 'string' || !targetId.trim() || targetId === 'jasmine-mobile-bridge') {
      throw Error('Invalid target chat');
    }
    const validSources = sourceIds === 'all' || (Array.isArray(sourceIds) && sourceIds.every((s) => typeof s === 'string'));
    if (!validSources) throw Error('Invalid source chats');

    const b = bridge();
    const archivedIds = getArchivedIds();
    let res;
    if (b && typeof b.mergeDesktopChats === 'function') {
      res = await b.mergeDesktopChats(targetId, sourceIds, { archivedIds });
    } else {
      if (store?.hasExternalDiskChangeSync?.()) {
        await store.syncFromDiskIfChanged();
      }
      const rows = await store.load();
      if (!Array.isArray(rows)) throw Error('History unavailable');
      const merged = mergeMultipleChatsIntoTarget(rows, targetId, sourceIds, { archivedIds });
      if (merged.mergedCount > 0 && !(await store.save(merged.nextChats))) throw Error('Not saved');
      res = {
        ok: true,
        targetId,
        mergedCount: merged.mergedCount,
        removedIds: merged.removedIds,
        totalMessages: merged.totalMessages,
        rows: merged.nextChats,
      };
    }

    if (!res?.ok) {
      throw Error(res?.error || 'Could not merge chats');
    }

    const latest = Array.isArray(res.rows) ? res.rows : ((await store.load()) || []);
    const nextRev = ++rev;
    activeChatId = targetId;
    pendingActiveId = '';
    persistSelection(targetId, nextRev, { cleared: false });
    try { organization?.reconcileExternal?.(latest); } catch {}
    try {
      await onExternalSync?.({
        chats: latest,
        activeChatId: targetId,
        diskRev: store?.getDiskRevision?.() || 0,
      });
    } catch {}

    return authorize(event, () => {
      changed();
      return {
        ok: true,
        targetId,
        mergedCount: res.mergedCount,
        removedIds: res.removedIds || [],
        totalMessages: res.totalMessages,
        rows: latest,
      };
    });
  });

  async function onChatsSaved(savedRows) {
    if (!pendingActiveId || holdUntil > Date.now()) return false;
    const targetId = pendingActiveId;
    const rows = Array.isArray(savedRows) ? savedRows : ((await store.load()) || []);
    if (!rows.some((row) => row && row.id === targetId)) return false;
    const archived = getArchivedIds();
    if (archived.has(targetId)) {
      pendingActiveId = '';
      return false;
    }
    const nextRev = ++rev;
    const b = bridge();
    const accepted = b ? await b.selectDesktopChat(targetId, nextRev) : true;
    if (accepted) {
      activeChatId = targetId;
      pendingActiveId = '';
      persistSelection(targetId, nextRev, { cleared: false });
      return true;
    }
    return false;
  }

  async function onChatArchived(chatId) {
    if (!chatId || typeof chatId !== 'string') return false;
    if (pendingActiveId === chatId) pendingActiveId = '';
    const stored = selectionStore?.load?.();
    if (activeChatId !== chatId && stored?.activeChatId !== chatId) return false;
    const nextRev = ++rev;
    if (activeChatId === chatId) activeChatId = '';
    persistSelection('', nextRev, { cleared: true });
    const b = bridge();
    if (b && typeof b.clearDesktopSelection === 'function' && b.activeDesktopChatId === chatId) {
      try {
        await b.clearDesktopSelection(nextRev);
      } catch { /* best effort */ }
    }
    return true;
  }

  async function bootstrapBridgeSelection() {
    if (!selectionStore) return '';
    const stored = selectionStore.load();
    if (!stored || !stored.exists || stored.cleared || !stored.activeChatId) return '';
    const rows = (await store.load()) || [];
    const archivedIds = getArchivedIds();
    const resolved = resolveStartupSelection({
      selection: stored,
      chats: rows,
      archivedIds,
    });
    if (resolved.source === 'selection' && resolved.activeChatId) {
      activeChatId = resolved.activeChatId;
      const b = bridge();
      if (b && typeof b.restoreDesktopSelection === 'function') {
        b.restoreDesktopSelection(resolved.activeChatId, stored.revision || rev);
      }
      return resolved.activeChatId;
    }
    return '';
  }

  async function onExternalChatsUpdated(diskRows) {
    const rows = Array.isArray(diskRows) ? diskRows : ((await store.load()) || []);
    pendingActiveId = '';
    const archivedIds = getArchivedIds();
    const rowIds = new Set(rows.filter((r) => r && r.id).map((r) => r.id));
    const b = bridge();
    if (b?._removedChatIds) {
      for (const id of rowIds) b._removedChatIds.delete(id);
    }

    const keepCurrent = Boolean(
      activeChatId &&
      activeChatId !== 'jasmine-mobile-bridge' &&
      rowIds.has(activeChatId) &&
      !archivedIds.has(activeChatId)
    );
    let nextId = activeChatId;
    if (!keepCurrent) {
      const stored = selectionStore?.load?.() || null;
      const resolved = resolveStartupSelection({
        selection: stored,
        chats: rows,
        archivedIds,
      });
      nextId = resolved.activeChatId || '';
    }

    const nextRev = ++rev;
    activeChatId = nextId;
    persistSelection(activeChatId, nextRev, { cleared: !activeChatId });
    if (b) {
      if (activeChatId && typeof b.restoreDesktopSelection === 'function') {
        b.restoreDesktopSelection(activeChatId, nextRev);
      } else if (!activeChatId && typeof b.clearDesktopSelection === 'function' && !b._pendingLiveMobileTurn) {
        try { await b.clearDesktopSelection(nextRev); } catch { /* best effort */ }
      }
    }
    return { activeChatId, revision: nextRev };
  }

  return {
    getActiveChatId: () => activeChatId,
    getPendingActiveId: () => pendingActiveId,
    onChatsSaved,
    onChatArchived,
    onExternalChatsUpdated,
    bootstrapBridgeSelection,
  };
}

module.exports = { register };
