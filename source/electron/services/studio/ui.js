'use strict';
const $=id=>document.getElementById(id);
const value=id=>$(id).value;
const show=(id,ok)=>$(id).hidden=!ok;
const text=(id,str)=>$(id).textContent=str||'';
const notice=(msg,error=false)=>{text('notice',msg);$('notice').className=error?'error':'';};
let files=[],current=null,busy=false;
async function call(action,input){
  const out=await window.studio.request(action,input);
  if(out.error)throw Error(out.error);
  return out;
}
async function run(fn){
  if(busy)return;
  busy=true;
  const fields=[...document.querySelectorAll('button,input,textarea,select')];
  fields.forEach(el=>el.disabled=true);
  try{await fn();}catch(e){notice(e.message,true);}
  finally{busy=false;fields.forEach(el=>el.disabled=false);}
}
function click(id,fn){$(id).onclick=()=>run(fn);}
function issues(id,items){
  $(id).replaceChildren(...items.map(x=>{
    const p=document.createElement('p');
    p.textContent=(x.at?new Date(x.at).toLocaleTimeString()+' · ':'')+x.code+' — '+x.help;
    return p;
  }));
}
function status(s,init=false){
  if(init){
    $('apps').replaceChildren(...s.apps.map(a=>new Option(a,a)));
    $('learn').checked=s.learn;$('delivery').checked=s.delivery;
    $('activity').value=s.activity;
    if(s.app)$('apps').value=s.app;
  }
  text('days',s.available?'Familiar time slot · '+s.days+' different days'+(s.activity?' · '+s.activity+' on '+s.activityDays+' days':''):'Routine unavailable. Check memory settings.');
  text('suggestion',s.suggestion);show('idea',!!s.suggestion);
  text('watchState',(s.app?s.app+' · ':'')+s.watch);
  issues('history',s.errors);
  text('signals',s.signals.join(' · ')||'No recent health events.');
}
function mode(){
  for(const id of ['command','replace','ai','restore'])show(id,id===value('mode'));
  show('reply',value('kind')==='reply');show('convert',value('kind')==='convert');
  show('threshold',value('kind')==='threshold');
  text('prepare',value('mode')==='ai'?'Back up & preview request':'Back up & test');
}
function clear(){
  current=null;show('review',false);
  for(const id of ['diff','tests','reason'])text(id,'');
}
function review(data){
  current=data;show('review',true);show('save',data.canSave);show('send',data.prompt);
  show('retest',!!data.diff);
  text('title',data.prompt?'Send to '+data.model+'?':data.file||'Gemini analysis');
  text('reason',data.reason);
  text('diff','');
  if(data.prompt)text('diff',data.prompt);
  else for(const line of (data.diff||'').split('\n')){
    const span=document.createElement('span');
    span.className=line.startsWith('+')?'add':line.startsWith('-')?'del':'';
    span.textContent=line+'\n';$('diff').append(span);
  }
  const reversibilityNote=data.prompt
    ?'Irreversible online send (cannot be undone after sending to '+data.model+')'
    :(data.canSave?'Reversible local change (Universal Undo available unless edited later)':'Preview only (not savable)');
  text('tests',[data.version&&'One file · v'+data.version,data.destination,reversibilityNote,data.impact,data.tests,data.hash,data.backup].filter(Boolean).join(' · '));
  $('review').scrollIntoView({block:'start'});
  notice(data.prompt?'Warning: sending to Gemini cannot be undone. Check the full request — nothing sent yet.':'Review ready. No source changed.');
}
async function file(){
  clear();show('editor',false);text('source','');
  const id=value('file'),meta=files.find(f=>f.file===id);
  const res=await call('file',{file:id});
  text('source',res.source);text('symbols',[meta.status+(meta.errorLine?' at line '+meta.errorLine:''),meta.symbols.join(', '),
    meta.imports.length?'Imports: '+meta.imports.join(', '):'',
    meta.suites.length?'Related suites (not run): '+meta.suites.join(', '):''].filter(Boolean).join(' · '));
  const quick=id.endsWith('/quick-replies.js');
  $('mode').options[0].disabled=!quick;
  $('mode').value=quick?'command':'replace';
  text('limits',quick?'Add a local /command or conversion. Saves apply to a future build. Existing commands · '+(res.commands.join(', ')||'none'):
    id.endsWith('/metrics.js')?'Save tested changes to sample count (5–240) or retention (10,000–900,000 ms). Other edits are preview only.':
    'Preview only. This module needs independent runtime tests before saving.');
  for(const field of ['find','replacement','request','name','reply','unit','below','otherwise'])$(field).value='';
  $('include').checked=false;mode();show('editor',true);
}
click('code',()=>{show('build',true);show('awareness',false);$('code').setAttribute('aria-pressed','true');$('personal').setAttribute('aria-pressed','false');});
click('personal',()=>{show('build',false);show('awareness',true);$('personal').setAttribute('aria-pressed','true');$('code').setAttribute('aria-pressed','false');});
click('prefs',async()=>{
  status(await call('preferences',{delivery:$('delivery').checked,learn:$('learn').checked,activity:value('activity')}),true);
  notice('Preferences set for upcoming Voice Beta calls.');
});
for(const id of ['watch','stop','forget'])click(id,async()=>{
  status(await call(id,{app:value('apps')}),id==='forget');
  notice('Local controls updated.');
});
click('dismiss',async()=>status(await call('dismiss')));
for(const id of ['logs','buildLog'])click(id,async()=>{
  const out=await call(id);issues('issues',out.issues);
  notice(out.issues.length?'Known codes found. Check the time and context before fixing.':'No known error codes in the available sample.');
});
click('choose',async()=>{
  const p=await call('project');files=p.files;
  show('restoreLast',false);text('project',p.root+' · v'+p.version+' · '+p.dependencies+' dependencies · '+files.length+' eligible files');
  $('file').replaceChildren(...files.map(f=>new Option(f.file,f.file)));
  show('files',true);await file();notice('Project inspected locally.');
});
$('file').onchange=()=>run(file);
$('mode').onchange=$('kind').onchange=mode;
$('editor').oninput=clear;
click('prepare',async()=>{
  clear();const action=value('mode');
  let edit={action};
  if(action==='command')edit={action:value('kind')==='remove'?'remove':'command',name:value('name'),kind:value('kind'),text:value('reply'),unit:value('unit'),factor:Number(value('factor')),offset:Number(value('offset'))};
  if(action==='command'&&edit.kind==='threshold')Object.assign(edit,{limit:$('limit').valueAsNumber,below:value('below'),otherwise:value('otherwise')});
  if(action==='replace')edit={action,find:value('find').replace(/\r\n/g,'\n'),replace:value('replacement')};
  review(await call(action==='ai'?'prepare':'stage',{file:value('file'),seen:$('source').textContent,edit,request:value('request'),includeLogs:$('include').checked}));
});
click('send',async()=>{
  const id=current.id;clear();notice('Waiting for confirmation or a Gemini response…');
  review(await call('send',{id}));
});
click('retest',async()=>{
  const {id,reason}=current;clear();
  review({...await call('retest',{id}),reason});
});
click('discard',async()=>{await call('discard');clear();notice('Draft discarded. Source unchanged.');});
for(const id of ['save','undo'])click(id,async()=>{
  const out=await call(id,{id:current?.id});clear();
  text('result',out.file+' · Backup in '+out.backup);show('restoreLast',id==='save');
  text('notice','Source saved locally.');
  await file();notice(id==='save'?'Development source saved. Nothing published.':'Previous source restored.');
});
run(async()=>status(await call('state'),true));
setInterval(async()=>{if(!busy)try{status(await call('state'));}catch{}},4000);
