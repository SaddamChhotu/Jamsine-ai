'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const digest=text=>require('node:crypto').createHash('sha256').update(text).digest('hex');
const {hasSecret}=require('../memory/secrets');
const quick='source/dist/quick-replies.js',metrics='source/electron/services/health/metrics.js';
const targets=[quick,metrics,'source/electron/services/health/offline-panel.js','source/electron/services/health/doctor.js','source/electron/services/recovery/control.js','source/dist/local-recovery.js'];
const clean=s=>s.replace(/\r\n/g,'\n').trimEnd();
const bundled=file=>clean(fs.readFileSync(path.join(__dirname,'../../..',file.slice(7)),'utf8'));
const privateText=text=>hasSecret(text)||/(?:AIza[\w-]{20}|sk-[\w-]{12}|-----BEGIN|(?:password|token|api.?key|secret|authorization)\s*[:=]\s*["']?[\w./-]{5,}|[\w.-]+@[\w.-]+\.[a-z]+|[a-z]:\\users\\|[\u202a-\u202e\u2066-\u2069\x00])/i.test(text);
function check(ok,message='Unsupported change.'){if(!ok)throw Error(message);}
function string(s,max){
  check(typeof s==='string' && s.length>0 && s.trim()===s && s.length<=max &&
    !/[\x00-\x1f\u2028\u2029]/.test(s)&&!privateText(s),'Check text length and remove sensitive details.');
  return s;
}
function rule(r){
  check(/^[a-z][a-z0-9-]{0,23}$/.test(r?.name)&&typeof r.name==='string','Use a short lowercase command name without a slash.');
  const name=r.name;
  if(r.kind==='reply')return {name,kind:'reply',text:string(r.text,180)};
  if(r.kind==='threshold'){
    check(Number.isFinite(r.limit)&&Math.abs(r.limit)<=1000000,'Enter a threshold between -1000000 and 1000000.');
    return {name,kind:'threshold',limit:r.limit,below:string(r.below,180),otherwise:string(r.otherwise,180)};
  }
  check(r.kind==='convert'&&Number.isFinite(r.factor)&&Math.abs(r.factor)<=1000000&&r.factor!==0&&
    Number.isFinite(r.offset)&&Math.abs(r.offset)<=1000000,'Check factor and offset.');
  return {name,kind:'convert',factor:r.factor,offset:r.offset,unit:string(r.unit,24)};
}
const rowsPattern=/^  const commands = (\[.*\]);$/m;
function rows(src){
  const data=JSON.parse(clean(src).match(rowsPattern)?.[1]||'null');
  check(Array.isArray(data)&&data.length<=40,'Invalid command list. Restore the packaged copy or review manually.');
  const items=data.map(rule);
  check(new Set(items.map(x=>x.name)).size===items.length,'Duplicate command.');
  return items;
}
function render(items){
  check(items.length<=40,'Maximum 40 commands.');
  const template=bundled(quick);
  check(digest(template.replace(rowsPattern,'  const commands = [];'))==='42f8563eab02c92ba5bacd806eeed9cc897a7611d7f28f50b38df06aed4e0026','Template changed. Review it before testing.');
  return template.replace(rowsPattern,()=>'  const commands = '+JSON.stringify(items.map(rule))+';');
}
function build(file,base,change){
  check(targets.includes(file));
  let next;
  if(change.action==='restore')next=bundled(file);
  else if(change.action==='command' && file===quick){
    const list=rows(base);
    check(render(list)===clean(base),'Non-standard command module. Review manually first.');
    const item=rule(change);
    next=render([...list.filter(x=>x.name!==item.name),item]);
  }else if(change.action==='remove'&&file===quick){
    const list=rows(base);
    check(render(list)===clean(base));next=render(list.filter(x=>x.name!==change.name));
  }else if(change.action==='replace'){
    check(typeof change.find==='string' && typeof change.replace==='string' && change.find.trim() &&
      change.find.length<=1800 && change.replace.length<=1800 && !privateText(change.replace) &&
      clean(base).split(change.find).length===2,'Specify one unique existing block under 1,800 characters.');
    next=clean(base).replace(change.find,()=>change.replace);
  }else throw Error('Choose a supported edit for this file.');
  check(next!==clean(base),'There is no change to save.');
  check(!privateText(next),'Sensitive text detected. Review manually.');
  return (next+(base.endsWith('\n')?'\n':'')).replace(/\n/g,base.includes('\r\n')?'\r\n':'\n');
}
// Only execute a byte-for-byte known template with validated JSON or numeric constants.
// Untrusted source edits are syntax-checked only, never run as scripts.
function verify(file,src){
  const text=clean(src);
  try{new vm.Script(text);}catch{throw Error('Syntax test failed. Source is unchanged.');}
  if(file===quick){
    let list;
    try{list=rows(text);}catch{return null;}
    if(text!==render(list))return null;
    const moduleBox={exports:{}};
    new vm.Script(text).runInNewContext({module:moduleBox},{timeout:250});
    check(moduleBox.exports('hello')===null,'Command fallback failed.');
    for(const item of list){
      if(item.kind==='threshold'){
        for(const n of [Math.floor(item.limit)-1,item.limit,Math.ceil(item.limit)+1]){
          const input=Number(n.toFixed(6));
          check(moduleBox.exports('/'+item.name+' '+input.toFixed(6))===(input<item.limit?item.below:item.otherwise),'Threshold check failed.');
        }
        continue;
      }
      const out=moduleBox.exports('/'+item.name+(item.kind==='convert'?' 10':''));
      check(item.kind==='reply'?out===item.text:out===Number((10*item.factor+item.offset).toFixed(6))+' '+item.unit,'Command check failed.');
    }
    return 'Syntax, command loading, fallback and '+list.length+' command checks passed.';
  }
  if(file===metrics){
    // Restrict tunable constants to bounded retention and sample count.
    const permitted=[[/now-api\.at>(\d+)\)/,10000,900000],[/slice\(-(\d+)\)/,5,240],[/now-s\.at<(\d+)/,10000,900000]];
    let safe=bundled(metrics);
    const template=safe.replace(permitted[0][0],'now-api.at>300000)').replace(permitted[1][0],'slice(-60)').replace(permitted[2][0],'now-s.at<300000');
    if(digest(template)!=='f9b2e242e97420f8ca36cab027f73c28973b6b0bea2782ba5e9834f5440f1ea9')return null;
    for(const [pattern,min,max] of permitted){
      const match=pattern.exec(text),ref=pattern.exec(safe);
      if(!match||!ref||Number(match[1])<min||Number(match[1])>max)return null;
      safe=safe.replace(ref[0],()=>ref[0].replace(ref[1],()=>String(Number(match[1]))));
    }
    if(text!==safe)return null;
    const box={exports:{}};
    new vm.Script(safe).runInNewContext({module:box,require:id=>{check(id==='node:os');return {cpus:()=>[0]};}},{timeout:250});
    const m=box.exports;
    check(m.resources([]).mb===0 && m.resources([{cpu:{percentCPUUsage:2}}],1).cpu===2);
    check(new m.Latency().observe([{id:'test',turns:1,last_latency_ms:75}],1000).startsWith('75 ms'));
    m.recordApi(true,Date.now());check(m.apiState(Date.now()).startsWith('healthy'));
    return 'Syntax, CPU, RAM, API and latency checks passed.';
  }
  return null;
}
function difference(a,b){
  const x=clean(a).split('\n'),y=clean(b).split('\n');
  let start=0,end=0;
  while(start<x.length && start<y.length && x[start]===y[start])start++;
  while(end<x.length-start && end<y.length-start && x[x.length-1-end]===y[y.length-1-end])end++;
  const old=x.slice(start,x.length-end),updated=y.slice(start,y.length-end);
  return ['@@ -'+(old.length?start+1:start)+','+old.length+' +'+(updated.length?start+1:start)+','+updated.length+' @@',...old.map(s=>'-'+s),...updated.map(s=>'+'+s)].join('\n');
}
module.exports={quick,metrics,targets,privateText,check,build,verify,difference,rows};
