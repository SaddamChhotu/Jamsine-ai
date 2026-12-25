'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('node:crypto');
const indexHash = line => crypto.createHash('sha256').update(line.trimEnd()).digest('hex');
const indexKey = 'sync_managed_index_hashes_v1';
const policy=require('../memory/selective');
function retained(line,core) {
  if (!core) return true;
  const match=line.match(/^-\s+\[(?:identity|relationship|preference|project|instruction|routine|event|other|opinion|fact)\]\s+(.+)$/i);
  return !match || !policy.blocked(core,match[1]);
}

/**
 * Unifies the markdown MEMORY.md between FileMemoryService (%APPDATA%/Jasmine AI/Memory/local)
 * and Jasmine Bootstrap (Documents/Jasmine Data/MEMORY.md), keeping newer human/agent entries
 * synced without clobbering either side.
 */
function parseBulletLines(raw) {
  return String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => {
      const t = l.trim();
      if (!t || t === '# Memory' || t === '# Persistent User Memory') return false;
      if (t.includes('Jasmine Memory System Initialized.')) return false;
      return true;
    })
    .map((l) => (/^\*\s+/.test(l.trim()) ? `- ${l.trim().slice(2)}` : l));
}

function isManagedIndexLine(line) {
  return line.startsWith('- [Learned User Memory](learned-profile.md)')
    || line.startsWith('- [Recent Conversations](recent-conversations.md)');
}

function dedupeManagedLinks(lines) {
  let seenProfile = false;
  let seenRecent = false;
  const out = [];
  for (const line of lines) {
    if (line.startsWith('- [Learned User Memory](learned-profile.md)')) {
      if (seenProfile) continue;
      seenProfile = true;
    } else if (line.startsWith('- [Recent Conversations](recent-conversations.md)')) {
      if (seenRecent) continue;
      seenRecent = true;
    }
    out.push(line);
  }
  return out;
}

function mergeMemoryDocs(primaryText, secondaryText) {
  const aLines = dedupeManagedLinks(parseBulletLines(primaryText));
  const bLines = parseBulletLines(secondaryText).filter((l) => !isManagedIndexLine(l));
  const seen = new Set();
  const merged = [];
  for (const line of [...aLines, ...bLines]) {
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(line);
  }
  if (merged.length === 0) {
    return '# Persistent User Memory\n\n- [System] Jasmine Memory System Initialized.\n';
  }
  return ['# Memory', '', ...merged, ''].join('\n');
}

function writeIfChanged(filePath, nextContent) {
  const prev = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
  if (prev === nextContent) return false;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, nextContent, { flag:'wx', mode:0o600, flush:true });
    const current = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
    if (prev !== current) throw Error('Memory file changed during sync');
    let renamed = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        fs.renameSync(tmp, filePath);
        renamed = true;
        break;
      } catch (renErr) {
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(renErr?.code)) throw renErr;
        if (attempt === 2) {
          fs.copyFileSync(tmp, filePath);
          try { fs.unlinkSync(tmp); } catch {}
          renamed = true;
          break;
        }
      }
    }
    if (!renamed) throw Error('Memory file rename failed');
  } catch (err) {
    if (err.code !== 'EEXIST') try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
  return true;
}

function fmtShortDate(ts) {
  if (!ts) return '';
  try {
    const d = new Date(Number(ts));
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
}

/**
 * Syncs structured facts, open follow-ups, and recent conversation episodes from
 * MemoryService (SQLite memory.db) into FileMemory (%APPDATA%/Jasmine AI/Memory/local)
 * and Bootstrap (Documents/Jasmine Data) so Claude SDK / Classic / OneDrive stay unified.
 */
function syncMemoryCoreToFiles({ memoryService, fileMemoryService, bootstrapDir, log = () => {} } = {}) {
  try {
    if (!memoryService || !memoryService.ensure?.() || !fileMemoryService) return { ok: false, reason: 'not_ready' };
    const core=memoryService.store;
    if(core.isPaused()) return {ok:false,reason:'paused'};
    const strict=policy.restrictive(core);
    const store = fileMemoryService.current?.();
    if (!store || !store.dir) return { ok: false, reason: 'no_store' };

    const activeRes = memoryService.listMemories({ status: 'active', scopes: ['user'], limit: 200 });
    const activeMemories = activeRes?.ok && Array.isArray(activeRes.items) ? activeRes.items.filter(m=>
      (!m.scope || m.scope === 'user') &&
      !policy.blocked(core,m.text_original)&&!policy.blocked(core,m.text_en)&&
      (!strict || (m.sensitivity!=='sensitive'&&!policy.sensitive(m.text_original)&&!policy.sensitive(m.text_en)))) : [];
    const candidateRes = memoryService.listMemories({ status: 'candidate', scopes: ['user'], limit: 30 });
    const candidates = !strict && candidateRes?.ok && Array.isArray(candidateRes.items)
      ? candidateRes.items.filter(m => !m.scope || m.scope === 'user')
      : [];
    const intentRes = memoryService.listIntentions({ status: 'open', limit: 40 });
    // Older intention readers returned only {items}. An explicit failure is never an empty list.
    if (!activeRes?.ok || (!strict && !candidateRes?.ok) || intentRes?.ok===false ||
        ![activeRes,intentRes,...(strict?[]:[candidateRes])].every(r=>Array.isArray(r?.items)))
      return {ok:false,reason:'incomplete_memory_read'};
    const intentions = intentRes.items.filter(i=>
       !policy.blocked(core,i.what)&&(!strict||!policy.sensitive(i.what)));
    const episodes = typeof memoryService.store?.recentEpisodes === 'function'
      ? memoryService.store.recentEpisodes({ limit: 15 })
      : [];
    const sessionsRes = memoryService.listSessions({ limit: 8 });
    const sessions = (sessionsRes?.ok && Array.isArray(sessionsRes.items) ? sessionsRes.items : [])
      .filter((s) => s.channel !== 'awareness' && Number(s.turn_count) > 0);

    let filesUpdated = 0;

    // 1) learned-profile.md
    const owns=name=>{
      const file=path.join(store.dir,name+'.md');
      return fs.existsSync(file)&&fs.readFileSync(file,'utf8').startsWith('---\nname: '+name+'\n');
    };
    // Only retire generated lines. A manually written [project] bullet can look identical.
    const previous = core.getMeta(indexKey, null);
    const managed = new Set(previous ? JSON.parse(previous) : []);
    if (!previous && owns('learned-profile')) {
      const profile = fs.readFileSync(path.join(store.dir,'learned-profile.md'),'utf8');
      for (const line of profile.split(/\r?\n/)) {
        if (!/^-\s+\[[a-z]+\]\s+/.test(line)) continue;
        managed.add(indexHash(line));
        // Older learned profiles displayed both languages, but the index used only one.
        const pair = line.match(/^(- \[[a-z]+\] )(.+?) \(([^()]+)\)$/);
        if (pair && /[^\x00-\x7f]/.test(pair[2]) && /[a-z]/i.test(pair[3]))
          managed.add(indexHash(pair[1]+(pair[3].length<=160?pair[3]:pair[2])));
      }
      core.setMeta(indexKey, JSON.stringify([...managed]));
    }
    if (activeMemories.length > 0 || candidates.length > 0 || intentions.length > 0 || owns('learned-profile')) {
      const pinned = activeMemories.filter((m) => m.pinned);
      const regular = activeMemories.filter((m) => !m.pinned);
      const formatFact = (m) => {
        const orig = String(m.text_original || '').replace(/\s+/g, ' ').trim();
        const en = String(m.text_en || '').replace(/\s+/g, ' ').trim();
        const typeTag = m.type ? `[${m.type}] ` : '';
        if (en && en.toLowerCase() !== orig.toLowerCase()) return `- ${typeTag}${orig} (${en})`;
        return `- ${typeTag}${orig || en}`;
      };
      const profileLines = [
        '---',
        'name: learned-profile',
        'description: Remembered facts, user preferences, and open follow-ups synced from Jasmine Brain',
        'metadata:',
        '  type: user',
        '---',
        '',
        '# Learned User Memory',
        '',
      ];
      if (pinned.length) {
        profileLines.push('## Pinned Facts', ...pinned.map(formatFact), '');
      }
      if (regular.length) {
        profileLines.push('## Remembered Facts', ...regular.map(formatFact), '');
      }
      if (candidates.length) {
        profileLines.push('## Unconfirmed Observations', ...candidates.map(formatFact), '');
      }
      if (intentions.length) {
        profileLines.push(
          '## Open Follow-ups',
          ...intentions.map((it) => `- ${String(it.what || '').replace(/\s+/g, ' ').trim()}${it.due_ts ? ` (due ${fmtShortDate(it.due_ts)})` : ''}`),
          '',
        );
      }
      if (writeIfChanged(path.join(store.dir, 'learned-profile.md'), profileLines.join('\n'))) filesUpdated += 1;
    }

    // 2) recent-conversations.md
    if(strict && owns('recent-conversations')) {
      if(writeIfChanged(path.join(store.dir,'recent-conversations.md'),'---\nname: recent-conversations\n---\n\n# Recent Conversations\n\nRaw chat sync is off in selective mode.\n')) filesUpdated++;
    }
    if (!strict && (episodes.length > 0 || sessions.length > 0)) {
      const convLines = [
        '---',
        'name: recent-conversations',
        'description: Recent conversation summaries and continuity log across restarts',
        'metadata:',
        '  type: project',
        '---',
        '',
        '# Recent Conversations',
        '',
      ];
      if (episodes.length > 0) {
        convLines.push('## Summaries');
        for (const ep of episodes) {
          const when = fmtShortDate(ep.end_ts || ep.start_ts);
          const title = String(ep.title || 'Conversation').replace(/\s+/g, ' ').trim();
          const summary = String(ep.summary_en || '').replace(/\s+/g, ' ').trim();
          convLines.push(`- **${title}** (${when})${summary ? `: ${summary}` : ''}`);
        }
        convLines.push('');
      }
      const latest = sessions[0];
      if (latest && memoryService.store?.db) {
        const { TURN_FLAGS } = require('../memory/config');
        const hiddenMask = (TURN_FLAGS.automated || 0) | (TURN_FLAGS.forgotten || 0);
        const recentTurns = memoryService.store.db
          .prepare('select * from turns where session_id = ? and (flags & ?) = 0 order by id desc limit 6')
          .all(latest.id, hiddenMask)
          .reverse();
        if (recentTurns.length) {
          convLines.push(`## Latest Chat (${fmtShortDate(latest.last_turn_at)})`);
          for (const t of recentTurns) {
            const who = t.speaker === 'user' ? 'User' : 'Jasmine';
            const snippet = String(t.text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
            if (snippet) convLines.push(`- ${who}: ${snippet}`);
          }
          convLines.push('');
        }
      }
      if (writeIfChanged(path.join(store.dir, 'recent-conversations.md'), convLines.join('\n'))) filesUpdated += 1;
    }

    // 3) Build/update FileMemory MEMORY.md index keeping human/agent custom bullets
    const fileMemIndex = path.join(store.dir, 'MEMORY.md');
    const existingRaw = fs.existsSync(fileMemIndex) ? fs.readFileSync(fileMemIndex, 'utf8') : '';
    const existingLines = parseBulletLines(existingRaw).filter((l) => !isManagedIndexLine(l)&&!managed.has(indexHash(l))&&retained(l,core));
    const managedLinks = [];
    if (fs.existsSync(path.join(store.dir, 'learned-profile.md'))) {
      managedLinks.push(`- [Learned User Memory](learned-profile.md) — ${activeMemories.length} facts, ${intentions.length} follow-ups`);
    }
    if (!strict && fs.existsSync(path.join(store.dir, 'recent-conversations.md'))) {
      managedLinks.push(`- [Recent Conversations](recent-conversations.md) — ${episodes.length} episode summaries, latest talk ${fmtShortDate(sessions[0]?.last_turn_at)}`);
    }
    const factBullets = activeMemories.slice(0, 25).map((m) => {
      const orig = String(m.text_original || '').replace(/\s+/g, ' ').trim();
      const en = String(m.text_en || '').replace(/\s+/g, ' ').trim();
      return `- [${m.type || 'fact'}] ${en && en.length <= 160 ? en : orig}`;
    });
    const nextHashes = factBullets.map(indexHash);
    // Persist both sets until both writes succeed, including after a crash between them.
    const retrySet = JSON.stringify([...new Set([...managed,...nextHashes])]);
    if (retrySet !== previous) core.setMeta(indexKey, retrySet);
    const mergedBullets = [];
    const seen = new Set();
    for (const line of [...managedLinks, ...factBullets, ...existingLines]) {
      const key = line.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      mergedBullets.push(line);
    }
    if (mergedBullets.length > 0 || existingRaw) {
      const nextIndex = ['# Memory', '', ...mergedBullets, ''].join('\n');
      if (writeIfChanged(fileMemIndex, nextIndex)) filesUpdated += 1;
    }

    // 4) Sync MEMORY.md index cleanly (never dump raw plaintext SQLite turns/snapshots to OneDrive Documents)
    if (bootstrapDir) {
      const sync = syncMemoryMarkdownFiles({ bootstrapDir, fileMemoryService, log, core, managed });
      if (!sync.ok) return sync;
    }
    const done = JSON.stringify(nextHashes);
    if (done !== retrySet) core.setMeta(indexKey, done);

    return { ok: true, filesUpdated };
  } catch (err) {
    log('[MemorySync] Core->Files failed:', err.message);
    return { ok: false, error: err.message };
  }
}

function syncMemoryMarkdownFiles({ bootstrapDir, fileMemoryService, log = () => {},core=null,managed=null } = {}) {
  try {
    if (!bootstrapDir || !fileMemoryService) return { ok: false, reason: 'missing_args' };
    const store = fileMemoryService.current?.();
    if (!store) return { ok: false, reason: 'no_store' };

    const fileMemIndex = path.join(store.dir, 'MEMORY.md');
    const bootIndex = path.join(bootstrapDir, 'MEMORY.md');
    const aRaw = fs.existsSync(fileMemIndex) ? fs.readFileSync(fileMemIndex, 'utf8') : '';
    const bRaw = fs.existsSync(bootIndex) ? fs.readFileSync(bootIndex, 'utf8') : '';

    // If FileMemory uses topic files alongside MEMORY.md index, preserve FileMemory content if rich;
    // merge manual/human bullet entries from bootstrap (never re-adding stale managed links).
    if(core?.isPaused()) return {ok:false,reason:'paused'};
    let effectiveManaged = managed;
    if (!effectiveManaged && core?.getMeta) {
      try {
        const savedHashes = core.getMeta(indexKey, null);
        if (savedHashes) effectiveManaged = new Set(JSON.parse(savedHashes));
      } catch {}
    }
    const cleanA = dedupeManagedLinks(parseBulletLines(aRaw)).filter(l=>retained(l,core));
    const bBullets = parseBulletLines(bRaw).filter(l=>retained(l,core)&&!effectiveManaged?.has(indexHash(l)));
    const aSet = new Set(cleanA.map((l) => l.toLowerCase()));
    const extraFromBoot = bBullets.filter((l) => !isManagedIndexLine(l) && !aSet.has(l.toLowerCase()));

    if (extraFromBoot.length > 0 || cleanA.length !== parseBulletLines(aRaw).length) {
      const allA = [...cleanA, ...extraFromBoot];
      const nextA = allA.length ? ['# Memory', '', ...allA, ''].join('\n') : '';
      if (nextA || aRaw) writeIfChanged(fileMemIndex, nextA||'# Memory\n');
    }

    const updatedA = fs.existsSync(fileMemIndex) ? fs.readFileSync(fileMemIndex, 'utf8') : '';
    const mergedForBoot = mergeMemoryDocs(updatedA,bBullets.join('\n'));
    if (bRaw !== mergedForBoot) {
      writeIfChanged(bootIndex, mergedForBoot);
    }
    return { ok: true, syncedCount: extraFromBoot.length };
  } catch (err) {
    log('[MemorySync] Failed:', err.message);
    return { ok: false, error: err.message };
  }
}

module.exports = { writeIfChanged, syncMemoryMarkdownFiles, syncMemoryCoreToFiles, mergeMemoryDocs };
