'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function checkRows(value) {
  if (!Array.isArray(value) || value.some(row => !row || typeof row !== 'object' || Array.isArray(row)))
    throw new Error('Expected a list of notes or tasks. Existing data was not replaced.');
  return value;
}

function readJsonSafe(filePath, fallback) {
  try {
    return checkRows(JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw new Error('Cannot read '+path.basename(filePath)+'. Existing data was not replaced.');
  }
}

function writeJsonAtomic(filePath, value, original) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), {flag:'wx', flush:true});
    if (JSON.stringify(readJsonSafe(filePath, [])) !== JSON.stringify(original))
      throw Error('Data changed during save. Reload before retrying.');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    if (err.code !== 'EEXIST') try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

function toIso(val, fallbackMs = Date.now()) {
  if (typeof val === 'string' && val.trim()) {
    const ms = Date.parse(val);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return new Date(val).toISOString();
  }
  return new Date(fallbackMs).toISOString();
}

function toMs(val, fallbackMs = Date.now()) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    const ms = Date.parse(val);
    if (Number.isFinite(ms)) return ms;
  }
  return fallbackMs;
}

function normalizeNote(raw = {}, ownerId = 'local-user') {
  const now = Date.now();
  const createdIso = toIso(raw.created_at ?? raw.createdAt, now);
  const updatedIso = toIso(raw.updated_at ?? raw.updatedAt, Date.parse(createdIso) || now);
  const updatedMs = toMs(raw.updatedAt ?? raw.updated_at, now);
  const title = String(raw.title ?? '');
  const body = String(raw.body ?? raw.content ?? '');
  return {
    id: String(raw.id || crypto.randomUUID()),
    user_id: String(raw.user_id || ownerId || 'local-user'),
    title,
    body,
    content: body,
    pinned: Boolean(raw.pinned),
    created_at: createdIso,
    updated_at: updatedIso,
    updatedAt: updatedMs,
  };
}

function normalizeTask(raw = {}, ownerId = 'local-user') {
  const now = Date.now();
  const createdIso = toIso(raw.created_at ?? raw.createdAt, now);
  const updatedIso = toIso(raw.updated_at ?? raw.updatedAt, Date.parse(createdIso) || now);
  const updatedMs = toMs(raw.updatedAt ?? raw.updated_at, now);
  const status = raw.status === 'done' || raw.completed === true ? 'done' : 'open';
  const title = String(raw.title ?? raw.text ?? '');
  const completedAt = status === 'done'
    ? (raw.completed_at ? toIso(raw.completed_at, now) : updatedIso)
    : null;

  return {
    id: String(raw.id || crypto.randomUUID()),
    user_id: String(raw.user_id || ownerId || 'local-user'),
    title,
    text: title,
    notes: raw.notes ?? null,
    status,
    completed: status === 'done',
    due_at: raw.due_at ? toIso(raw.due_at, now) : null,
    all_day: Boolean(raw.all_day ?? false),
    recurrence: raw.recurrence ?? null,
    recurrence_until: raw.recurrence_until ?? null,
    position: Number(raw.position ?? -updatedMs / 1000) || 0,
    focus: Boolean(raw.focus ?? false),
    archived_at: raw.archived_at ? toIso(raw.archived_at, now) : null,
    source: String(raw.source || 'app'),
    created_at: createdIso,
    createdAt: toMs(raw.createdAt ?? raw.created_at, now),
    updated_at: updatedIso,
    updatedAt: updatedMs,
    completed_at: completedAt,
  };
}

function canonicalPatch(input, notes) {
  const patch = {...input};
  if (notes) {
    if ('content' in patch && !('body' in patch)) patch.body = patch.content;
  } else {
    if ('text' in patch && !('title' in patch)) patch.title = patch.text;
    if ('status' in patch) {
      if (!['open','done'].includes(patch.status)) throw Error('Invalid task status');
      patch.completed = patch.status === 'done';
    } else if ('completed' in patch) {
      if (typeof patch.completed !== 'boolean') throw Error('Invalid completion flag');
      patch.status = patch.completed ? 'done' : 'open';
    }
    if (patch.status === 'open') patch.completed_at = null;
  }
  return patch;
}

function matchesFilters(row, filters = []) {
  for (const f of filters) {
    if (!f || !Object.hasOwn(row,f.column)) return false;
    const val = row[f.column];
    if (f.type === 'eq' && val !== f.value) return false;
    if (f.type === 'is') {
      if (f.value === null) {
        if (val !== null && val !== undefined) return false;
      } else if (val !== f.value) {
        return false;
      }
    }
  }
  return true;
}

function applyOrders(rows, orders = []) {
  if (!Array.isArray(orders) || orders.length === 0) return rows;
  return [...rows].sort((a, b) => {
    for (const o of orders) {
      const col = o?.column;
      if (!col) continue;
      const asc = o.ascending !== false;
      const av = a[col];
      const bv = b[col];
      if (av === bv) continue;
      if (av === null || av === undefined) return asc ? 1 : -1;
      if (bv === null || bv === undefined) return asc ? -1 : 1;
      if (typeof av === 'boolean' && typeof bv === 'boolean') {
        return asc ? (av ? 1 : -1) : (av ? -1 : 1);
      }
      if (typeof av === 'number' && typeof bv === 'number') {
        return asc ? av - bv : bv - av;
      }
      const cmp = String(av).localeCompare(String(bv));
      if (cmp !== 0) return asc ? cmp : -cmp;
    }
    return 0;
  });
}

class LocalNotesTasksStore {
  constructor({ paths, getOwnerEmail, onChanged } = {}) {
    this.paths = paths;
    this.base = new Map();
    this.getOwnerEmail = getOwnerEmail || (() => 'local-user');
    this.onChanged = onChanged || (() => {});
  }

  _owner() {
    const e = String(this.getOwnerEmail?.() || '').trim().toLowerCase();
    return e || 'local-user';
  }

  _read(kind, normalize) {
    const file = this.paths['get'+kind+'Path'](), owner = this._owner();
    const raw = readJsonSafe(file, []);
    const rows = raw.map(item => normalize(item, owner));
    this.base.set(file, {owner, raw, rows:structuredClone(rows)});
    return rows;
  }

  _write(kind, input, normalize) {
    const file = this.paths['get'+kind+'Path'](), owner = this._owner();
    const base = this.base.get(file);
    const disk = readJsonSafe(file, []);
    const wanted = checkRows(input).map(item => normalize(item, owner));
    const keyById = rows => new Map(rows.map(row => [row.id, row]));
    const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
    const conflict = () => { throw Error('Notes or tasks changed elsewhere. Reload to reconcile edits.'); };
    let merged = wanted;
    if (base && base.owner !== owner) conflict();
    if (keyById(wanted).size !== wanted.length) conflict();
    if (base && !same(base.raw, disk)) {
      if (!fs.existsSync(file) || [...base.raw,...disk].some(r=>!r.id)) conflict();
      const original = keyById(base.rows), before = keyById(base.raw);
      const other = keyById(disk), proposed = keyById(wanted);
      if (before.size!==base.raw.length || other.size!==disk.length) conflict();
      const chosen = new Map(proposed);
      for (const id of new Set([...before.keys(),...other.keys()])) {
        if (same(before.get(id),other.get(id))) continue;
        const current = other.has(id) ? normalize(other.get(id),owner) : undefined;
        if (!same(proposed.get(id),original.get(id)) && !same(proposed.get(id),current)) conflict();
        if (current) chosen.set(id,current);
        else chosen.delete(id);
      }
      merged = [...chosen.values()];
    }
    const old = keyById(disk);
    const saved = merged.map(row=>({...old.get(row.id),...row}));
    writeJsonAtomic(file, saved, disk);
    this.base.set(file,{owner,raw:structuredClone(saved),rows:structuredClone(merged)});
    const name = kind.toLowerCase();
    this.onChanged({kind:name,[name]:merged});
    return merged;
  }

  readNotes() { return this._read('Notes',normalizeNote); }
  writeNotes(rows) { return this._write('Notes',rows,normalizeNote); }
  readTasks() { return this._read('Tasks',normalizeTask); }
  writeTasks(rows) { return this._write('Tasks',rows,normalizeTask); }

  query(req = {}) {
    try {
      const table = String(req.table || '').toLowerCase();
      const op = String(req.op || 'select').toLowerCase();
      const filters = req.filters === undefined ? [] : req.filters;
      const orders = Array.isArray(req.orders) ? req.orders : [];
      const limitCount = Number(req.limitCount) > 0 ? Number(req.limitCount) : 0;
      const singleRow = Boolean(req.singleRow);
      const owner = this._owner();

      if (table !== 'notes' && table !== 'tasks') {
        return { data: null, error: { message: `Unsupported table: ${table}` } };
      }

      const isNotes = table === 'notes';
      const rows = isNotes ? this.readNotes() : this.readTasks();
      const normFn = isNotes ? normalizeNote : normalizeTask;
      const fields = normFn({id:'fields'},owner);
      if (!Array.isArray(filters) || (!filters.length && ['update','delete'].includes(op))) throw Error('A valid filter is required');
      for (const filter of filters) {
        if (!filter || !['eq','is'].includes(filter.type) || typeof filter.column !== 'string' ||
            !Object.hasOwn(fields,filter.column) || !Object.hasOwn(filter,'value') ||
            (filter.value !== null && !['string','number','boolean'].includes(typeof filter.value))) throw Error('Unsupported filter');
      }
      const saveFn = isNotes ? (next) => this.writeNotes(next) : (next) => this.writeTasks(next);

      if (op === 'select') {
        let out = rows.filter((r) => matchesFilters(r, filters));
        out = applyOrders(out, orders);
        if (limitCount > 0) out = out.slice(0, limitCount);
        if (singleRow) {
          if (!out.length) return { data: null, error: { message: 'Row not found' } };
          return { data: out[0], error: null };
        }
        return { data: out, error: null };
      }

      if (op === 'insert' || op === 'upsert') {
        const inputRows = Array.isArray(req.payload) ? req.payload : [req.payload || {}];
        const ignoreDup = Boolean(req.options?.ignoreDuplicates);
        const nowIso = new Date().toISOString();
        const nowMs = Date.now();
        let nextList = [...rows];
        const touched = [];

        for (const item of inputRows) {
          const itemId = String(item?.id || crypto.randomUUID());
          const idx = nextList.findIndex((r) => r.id === itemId);
          if (idx !== -1) {
            if (op === 'upsert' && ignoreDup) {
              touched.push(nextList[idx]);
              continue;
            }
            const merged = normFn({
              ...nextList[idx],
              ...canonicalPatch(item,isNotes),
              id: itemId,
              updated_at: nowIso,
              updatedAt: nowMs,
            }, owner);
            nextList[idx] = merged;
            touched.push(merged);
          } else {
            const created = normFn({
              ...item,
              id: itemId,
              user_id: owner,
              created_at: item?.created_at || nowIso,
              updated_at: item?.updated_at || nowIso,
              updatedAt: nowMs,
            }, owner);
            nextList.unshift(created);
            touched.push(created);
          }
        }
        saveFn(nextList);
        if (singleRow) return { data: touched[0] || null, error: null };
        return { data: touched, error: null };
      }

      if (op === 'update') {
        const patch = req.payload && typeof req.payload === 'object' ? req.payload : {};
        const nowIso = new Date().toISOString();
        const nowMs = Date.now();
        const updatedRows = [];
        const nextList = rows.map((r) => {
          if (!matchesFilters(r, filters)) return r;
          const merged = normFn({
            ...r,
            ...canonicalPatch(patch,isNotes),
            id: r.id,
            updated_at: nowIso,
            updatedAt: nowMs,
          }, owner);
          updatedRows.push(merged);
          return merged;
        });
        if (updatedRows.length > 0) saveFn(nextList);
        if (singleRow) {
          if (!updatedRows.length) return { data: null, error: { message: 'Row not found' } };
          return { data: updatedRows[0], error: null };
        }
        return { data: updatedRows, error: null };
      }

      if (op === 'delete') {
        const remaining = [];
        let deletedCount = 0;
        for (const r of rows) {
          if (matchesFilters(r, filters)) deletedCount += 1;
          else remaining.push(r);
        }
        if (deletedCount > 0) saveFn(remaining);
        return { data: null, error: null };
      }

      return { data: null, error: { message: `Unsupported op: ${op}` } };
    } catch (err) {
      return { data: null, error: { message: err?.message || String(err) } };
    }
  }

  rpc(fnName, args = {}) {
    try {
      const fn = String(fnName || '').trim();
      const id = String(args?.p_task_id || '').trim();
      if (!id) return { data: null, error: { message: 'Missing task id' } };
      const owner = this._owner();
      const tasks = this.readTasks();
      const idx = tasks.findIndex((t) => t.id === id);
      if (idx === -1) return { data: null, error: { message: 'Task not found' } };
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      let updated;

      if (fn === 'complete_task') {
        const nextDue = args?.p_next_due || null;
        if (nextDue) {
          updated = normalizeTask({
            ...tasks[idx],
            status: 'open',
            completed: false,
            completed_at: null,
            due_at: nextDue,
            focus: false,
            updated_at: nowIso,
            updatedAt: nowMs,
          }, owner);
        } else {
          updated = normalizeTask({
            ...tasks[idx],
            status: 'done',
            completed: true,
            completed_at: nowIso,
            focus: false,
            updated_at: nowIso,
            updatedAt: nowMs,
          }, owner);
        }
      } else if (fn === 'uncomplete_task') {
        updated = normalizeTask({
          ...tasks[idx],
          status: 'open',
          completed: false,
          completed_at: null,
          updated_at: nowIso,
          updatedAt: nowMs,
        }, owner);
      } else {
        return { data: null, error: { message: `Unsupported rpc: ${fn}` } };
      }

      const nextList = [...tasks];
      nextList[idx] = updated;
      this.writeTasks(nextList);
      return { data: updated, error: null };
    } catch (err) {
      return { data: null, error: { message: err?.message || String(err) } };
    }
  }
}

module.exports = { LocalNotesTasksStore, normalizeNote, normalizeTask };
