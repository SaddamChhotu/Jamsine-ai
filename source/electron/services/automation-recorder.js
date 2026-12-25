'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {createHash,randomUUID} = require('node:crypto');
const {createInterface} = require('node:readline');
const {getWindowsPowerShellPath} = require('./command-safety');

const apps = ['jasmine','notepad','paint','calculator'];
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
function check(pass) { if (!pass) throw Error('Recorder stopped'); }
function numbers(value,len) {
  return Array.isArray(value) && value.length===len &&
    value.every(n=>Number.isInteger(n) && Math.abs(n)<100000);
}
function validate(app,screen,step) {
  check(apps.includes(app));
  if (app==='jasmine') {
    check(numbers(screen,3) && screen.every(n=>n>0) && numbers(step,3) &&
      [15,17,19,21].includes(step[0]) && [0,1].includes(step[1]) && [0,1].includes(step[2]));
  } else {
    check(numbers(screen,5) && numbers(step,4) && screen[4]>0 &&
      step[2]>=160 && step[3]>=100 && step[0]>=screen[0]-12 && step[1]>=screen[1]-12 &&
      step[0]+step[2]<=screen[0]+screen[2]+12 && step[1]+step[3]<=screen[1]+screen[3]+12);
  }
}

// All data goes through JSON on stdin. Only the bundled, fixed script is executed.
function openWindow(app,hostWindow) {
  check(process.platform==='win32' && apps.slice(1).includes(app));
  const source=fs.readFileSync(path.join(__dirname,'recorder-window.ps1'),'utf8');
  const command=getWindowsPowerShellPath();
  check(path.isAbsolute(command));
  const ps=spawn(command,
    ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],
    {windowsHide:true,stdio:['pipe','pipe','ignore']});
  const lines=createInterface({input:ps.stdout});
  let pending,closed=false;
  function finish(value) {
    const current=pending;
    pending=null;
    if (current) {clearTimeout(current.timer);current.resolve(value);}
  }
  function close() {
    if (closed) return;
    closed=true;
    finish(null);
    lines.close();
    ps.stdin.destroy();
    if (ps.exitCode===null) ps.kill();
  }
  ps.once('error',close);
  ps.once('exit',close);
  ps.stdin.on('error',close);
  lines.on('line',line=>{try {finish(JSON.parse(line));} catch {close();}});
  return {
    close,
    sample(before,next,display) {
      check(!closed && !pending);
      return new Promise(resolve=>{
        pending={resolve,timer:setTimeout(close,6500)};
        ps.stdin.write(JSON.stringify({app,hostWindow,before,next,display})+'\n');
      });
    }
  };
}

function archive(dir,storage,chat,entry) {
  const scope=createHash('sha256').update(chat).digest('hex');
  const folder=path.join(dir,'recordings');
  const file=path.join(folder,scope+'.bin');
  check(storage.isEncryptionAvailable());
  let data={version:1,scope,items:[]};
  try {
    const raw=fs.readFileSync(file);
    data=JSON.parse(storage.decryptString(raw));
  } catch(e) { if(e.code!=='ENOENT') throw e; }
  check(data.version===1 && data.scope===scope && Array.isArray(data.items) && data.items.length<=40);
  if(entry) {
    check(data.items.length<40);
    data.items.unshift(entry);
  }
  for(const item of data.items) {
    check(typeof item.id==='string' && Number.isSafeInteger(item.time) &&
      Array.isArray(item.steps) && item.steps.length>=1 && item.steps.length<=20);
    for(const value of [item.start,...item.steps]) validate(item.app,item.screen,value);
  }
  if(entry) {
    fs.mkdirSync(folder,{recursive:true});
    const tmp=file+'.'+randomUUID()+'.tmp';
    fs.writeFileSync(tmp,storage.encryptString(JSON.stringify(data)),{flag:'wx',flush:true,mode:0o600});
    fs.renameSync(tmp,file);
  }
  return data.items;
}

function create({dir,storage,activeChat,allowed,hostWindow,open=openWindow,now=Date.now}) {
  let live=null;
  function cancel() {
    const s=live;
    live=null;
    clearTimeout(s?.expiry);
    s?.window?.close();
  }
  function valid(s) {
    check(live===s && allowed() && activeChat()===s.chat && now()-s.created<180000);
  }
  async function sample(s,cmd,next) {
    valid(s);
    if(s.app==='jasmine') {
      validate(s.app,cmd.screen,cmd.value);
      check(!s.screen || same(s.screen,cmd.screen));
      return {box:cmd.value,display:cmd.screen,active:true};
    }
    const state=await s.window.sample(next && s.current,next,next && s.screen);
    valid(s);
    check(state?.ok && (!s.screen || same(s.screen,state.display)));
    validate(s.app,state.display,state.box);
    return state;
  }
  function snapshot(s) {
    return {ok:true,token:s.token,app:s.app,mode:s.mode,index:s.index,
      start:s.start,steps:s.steps,current:s.current,screen:s.screen};
  }
  async function request(cmd) {
    if(cmd?.op==='cancel') {
      if(live && cmd.owner===live.owner) cancel();
      return {ok:true};
    }
    if(!allowed() || !cmd?.chatId || cmd.chatId!==activeChat()) {
      cancel(); return {ok:false,code:'context'};
    }
    let s=live;
    if(s?.busy) return {ok:false,code:'busy'};
    try {
      if(cmd.op==='list') {
        if(s) cancel();
        return {ok:true,items:archive(dir,storage,cmd.chatId)};
      }
      if(cmd.op==='record' || cmd.op==='preview') {
        check(!s && typeof cmd.owner==='string' && cmd.owner.length>0 && cmd.owner.length<80);
        const saved=cmd.op==='preview' ? archive(dir,storage,cmd.chatId).find(x=>x.id===cmd.id) : null;
        const app=cmd.op==='preview' ? saved?.app : cmd.app;
        check(apps.includes(app));
        live=s={app,owner:cmd.owner,token:randomUUID(),chat:cmd.chatId,created:now(),
          mode:cmd.op,index:0,steps:saved?.steps || [],busy:true};
        s.expiry=setTimeout(cancel,180000);
        s.expiry.unref?.();
        if(app!=='jasmine') s.window=open(app,hostWindow());
        const initial=await sample(s,cmd);
        s.screen=initial.display;
        s.start=s.current=initial.box;
        if(saved) check(same(saved.screen,s.screen) && same(saved.start,s.start));
        return snapshot(s);
      }
      check(s && s.owner===cmd.owner && s.token===cmd.token);
      valid(s);
      s.busy=true;
      if(cmd.op==='save') {
        check(s.mode==='review' && cmd.approved===true && s.steps.length);
        const {app,start,steps,screen}=s;
        const items=archive(dir,storage,s.chat,{id:randomUUID(),time:now(),app,start,steps,screen});
        cancel();
        return {ok:true,items};
      }
      check(s.mode!=='review');
      if(cmd.op==='step') {
        check(s.mode==='preview' && cmd.approved===true && cmd.index===s.index && s.index<s.steps.length);
        const next=s.steps[s.index];
        const state=await sample(s,cmd,next);
        check(same(state.box,s.app==='jasmine'?s.current:next));
        s.current=next;
        s.index++;
        const done=s.index===s.steps.length;
        const response={...snapshot(s),done};
        if(done) cancel();
        return response;
      }
      check(s.mode==='record' && ['tick','stop','change'].includes(cmd.op));
      const state=await sample(s,cmd);
      if(s.app==='jasmine') {
        check(same(s.current,state.box));
        if(cmd.op==='change') {
          validate(s.app,s.screen,cmd.next);
          check(cmd.index===s.steps.length && !same(s.current,cmd.next));
          s.current=cmd.next;
          s.steps.push(s.current);
        }
      } else {
        check(cmd.op!=='change');
        // Require two matching samples with the chosen window in front.
        // Ignore intermediate positions while the user is dragging.
        if(state.active && !same(state.box,s.current) && same(state.box,s.candidate)) {
          s.current=state.box;
          s.steps.push(s.current);
        }
        s.candidate=state.active ? state.box : null;
        if(cmd.op==='stop') check(same(s.current,state.box));
      }
      check(s.steps.length<=20);
      if(cmd.op==='stop') {
        check(s.steps.length);
        s.mode='review';
        s.window?.close();
        s.window=null;
      }
      return snapshot(s);
    } catch {
      if(live===s) cancel();
      return {ok:false,code:'stopped'};
    } finally {
      if(s) s.busy=false;
    }
  }
  return {request,cancel,active:()=>!!live};
}
module.exports={create};
