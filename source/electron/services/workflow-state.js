'use strict';
// Single writer: synchronous transitions in the single-instance Electron main process.
// No tool executor. A saved "open" step always requires reconciliation, even after restart.
const fs = require('node:fs');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');

function requireState(ok) {
  if (!ok) throw Error('Invalid workflow');
}
function field(value, max) {
  requireState(typeof value === 'string' && value.trim() && value.length <= max);
  return value.trim();
}
function definition(data) {
  requireState(Array.isArray(data.steps) && data.steps.length && data.steps.length <= 30);
  const steps = data.steps.map(({kind, text}) => {
    requireState(['manual','file','note'].includes(kind));
    text = field(text, 240);
    if (kind === 'file') requireState(!/[\\/:*?"<>|]/.test(text) && !/^\.+$/.test(text));
    return {kind, text};
  });
  return {name:field(data.name,80), steps};
}

function check(state, scope) {
  requireState(state.schemaVersion === 1 && state.scope === scope &&
    Number.isSafeInteger(state.revision) && state.revision >= 0 &&
    Array.isArray(state.flows) && state.flows.length <= 40);
  const ids = new Set();
  for (const flow of state.flows) {
    definition(flow);
    requireState(field(flow.id,36) && !ids.has(flow.id));
    ids.add(flow.id);
    const run = flow.run;
    if (run === null) continue;
    requireState(field(run.id,36) && Number.isSafeInteger(run.number) && run.number > 0 &&
      Array.isArray(run.results) && run.results.length <= flow.steps.length &&
      (run.paused === undefined || typeof run.paused === 'boolean') &&
      typeof run.open === 'boolean' && (!run.open || run.results.length < flow.steps.length));
    run.results.forEach((result, i) => {
      requireState(result.kind === flow.steps[i].kind && Number.isSafeInteger(result.at));
      field(result.proof, 500);
    });
  }
}

function change(state, cmd) {
  let flow = state.flows.find(f => f.id === cmd.id);
  if (cmd.op === 'save') {
    const def = definition(cmd);
    requireState(!state.flows.some(f => f.id !== cmd.id && f.name === def.name));
    if (cmd.id) {
      requireState(flow && !flow.run);
      Object.assign(flow, def);
    } else {
      requireState(state.flows.length < 40);
      flow = {...def, id:randomUUID(), run:null};
      state.flows.unshift(flow);
    }
  } else if (cmd.op === 'start') {
    // A repeat must name the completed run explicitly. Never rewind an active one.
    requireState(flow && (flow.run ? flow.run.results.length === flow.steps.length &&
      cmd.repeat === flow.run.id : !cmd.repeat));
    flow.run = {id:randomUUID(), number:(flow.run?.number || 0)+1, open:false, results:[]};
  } else {
    const run = flow?.run;
    requireState(run && run.id === cmd.run && run.results.length === cmd.index);
    const step = flow.steps[cmd.index];
    requireState(step);
    if (cmd.op==='pause') {
      requireState(!run.paused);
      run.paused=true;
    } else if (cmd.op==='resume') {
      requireState(run.paused && cmd.reviewed===true && (!run.open || cmd.reconciled===true));
      const updated=definition({name:flow.name,steps:cmd.steps});
      requireState(updated.steps.length===flow.steps.length);
      flow.steps.forEach((s,i)=>requireState(s.kind===updated.steps[i].kind &&
        (i>=cmd.index || s.text===updated.steps[i].text)));
      // Invalidate every outstanding token, even one submitted with a fresh revision.
      flow.steps=updated.steps;
      run.id=randomUUID();
      run.paused=false;
      run.open=false;
    } else if (cmd.op === 'begin') {
      requireState(!run.paused);
      requireState(!run.open);
      run.open = true;
    } else {
      requireState(!run.paused && cmd.op === 'confirm' && run.open && cmd.checked === true);
      let proof;
      if (step.kind === 'file') {
        // Renderer checks the user's File object. Never accept a disk path or a file body.
        requireState(cmd.file?.name === step.text && cmd.file.readable === true &&
          Number.isSafeInteger(cmd.file.size) && cmd.file.size > 0);
        proof = step.text + ' · ' + cmd.file.size + ' bytes';
      } else {
        proof = field(cmd.proof,500);
      }
      run.results.push({kind:step.kind, proof, at:Date.now()});
      run.open = false;
    }
  }
  return flow.id;
}

function create(dir, storage, activeChat) {
  return function request(cmd) {
    if (!cmd?.chatId || typeof cmd.chatId !== 'string' || cmd.chatId !== activeChat())
      return {ok:false, code:'context'};
    const scope = createHash('sha256').update(cmd.chatId).digest('hex');
    const folder = path.join(dir, 'workflows');
    const file = path.join(folder, scope + '.bin');
    try {
      if (!storage.isEncryptionAvailable()) return {ok:false,code:'locked'};
      let data;
      try { data = fs.readFileSync(file); }
      catch (e) { if (e.code !== 'ENOENT') throw e; }
      const state = data === undefined ? {schemaVersion:1,scope,revision:0,flows:[]} :
        JSON.parse(storage.decryptString(data));
      check(state,scope);
      let selected;
      if (cmd.op !== 'list') {
        if (cmd.revision !== state.revision) return {ok:false, code:'stale'};
        try { selected = change(state,cmd); }
        catch { return {ok:false,code:'invalid'}; }
        state.revision++;
        check(state,scope);
        const encrypted = storage.encryptString(JSON.stringify(state));
        fs.mkdirSync(folder, {recursive:true});
        const tmp = file + '.' + randomUUID() + '.tmp';
        fs.writeFileSync(tmp,encrypted,{flag:'wx',mode:0o600,flush:true});
        fs.renameSync(tmp,file);
      }
      return {ok:true,revision:state.revision,flows:state.flows,selected};
    } catch {
      // Never reset a corrupt/unreadable checkpoint to an empty run.
      return {ok:false,code:'storage'};
    }
  };
}
module.exports = {create};
