'use strict';
const name='studio_routine_v1';
function slots(store,now=new Date(),record=false){
  if(!store || store.isPaused() || store.getMeta('digest_enabled','1')!=='1')return {days:0,available:false};
  const day=Math.floor(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000);
  const slot=Math.floor(now.getHours()/3);
  let rows;
  try {rows=JSON.parse(store.getMeta(name,'[]'));} catch {}
  const valid=new Set((Array.isArray(rows)?rows:[]).filter(id=>Number.isInteger(id)&&id>=(day-20)*8&&id<(day+1)*8));
  if(record)valid.add(day*8+slot);
  if(record || (Array.isArray(rows) && rows.length!==valid.size))store.setMeta(name,JSON.stringify([...valid]));
  const days=[...valid].filter(id=>id%8===slot).length;
  return {days,available:true};
}
// Only the activity explicitly chosen for this session is counted. Never infer
// it from an editor title, voice recording or transcript.
const ideas=Object.freeze({
  study:'Would a short revision quiz help before the next topic?',
  coding:'Would you like to review the last change or plan a small test?',
  work:'Want to pick one priority for this work session?',
  rest:'Would you like a quiet break before continuing?'
});
const activityKey='studio_activity_v1';
function activity(store,kind,now=new Date(),record=false){
  if(!store||store.isPaused()||store.getMeta('digest_enabled','1')!=='1')return {days:0};
  const day=Math.floor(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000);
  const slot=Math.floor(now.getHours()/3);
  let entries;
  try{entries=JSON.parse(store.getMeta(activityKey,'[]'));}catch{}
  const valid=new Set();
  for(const item of Array.isArray(entries)?entries:[]){
    if(typeof item!=='string')continue;
    const [d,h,k]=item.split('/');
    if(Number.isInteger(+d)&&+d>=day-20&&+d<=day&&/^[0-7]$/.test(h)&&
      Object.hasOwn(ideas,k)&&item===Number(d)+'/'+h+'/'+k)valid.add(item);
  }
  if(record&&Object.hasOwn(ideas,kind))valid.add(day+'/'+slot+'/'+kind);
  if(record||valid.size!==entries?.length)store.setMeta(activityKey,JSON.stringify([...valid]));
  return {days:[...valid].filter(x=>x.endsWith('/'+slot+'/'+kind)).length};
}
function suggestion(kind,days,now,last){
  if(!Object.hasOwn(ideas,kind)||days<3||(last!=null&&now-last<3600000))return '';
  return ideas[kind];
}
function clear(store){store.setMeta(name,'[]');store.setMeta(activityKey,'[]');}
module.exports={slots,clear,ideas,activity,suggestion};
