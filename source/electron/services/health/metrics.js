'use strict';
const os=require('node:os');
// Only aggregated numbers are retained. Never record requests or error text.
let api;
function recordApi(ok,started,code) {
  api={at:Date.now(),ms:Math.max(0,Date.now()-started),status:ok?'healthy':
    code===429?'limited':code===403||code===401?'access denied':'error'};
}
function apiState(now) {
  if (!api || now-api.at>300000) return 'no recent sample';
  return api.status+' · '+api.ms+' ms';
}
function resources(rows,cores=os.cpus().length) {
  let cpu=0,mb=0,top=0,busiest='idle';
  for(const r of rows) {
    const pct=Math.max(0,Number(r.cpu?.percentCPUUsage)||0)/Math.max(cores,1);
    mb+=Math.max(0,Number(r.memory?.workingSetSize)||0)/1024;
    cpu+=pct;
    if (pct>top) {
      top=pct;
      busiest=['Browser','Tab','GPU','Utility','Renderer'].includes(r.type)?r.type:'other';
    }
  }
  return {cpu:Math.round(cpu*10)/10,mb:Math.round(mb),busiest};
}
class Latency {
  constructor(){this.samples=[]; this.seen=new Map();}
  observe(sessions,now) {
    const next=new Map();
    for(const s of sessions) {
      const ms=s.last_latency_ms;
      if (!Number.isFinite(ms)||ms<0||ms>600000||!s.id) continue;
      const key=s.turns+':'+ms;
      next.set(s.id,key);
      if (this.seen.get(s.id)!==key) this.samples.push({at:now,ms});
    }
    this.seen=next;
    this.samples=this.samples.filter(s=>now-s.at<300000).slice(-60);
    const times=this.samples.map(s=>s.ms).sort((a,b)=>a-b);
    if (!times.length) return 'no recent sample';
    return this.samples.at(-1).ms+' ms · p95 '+times[Math.ceil(times.length*.95)-1]+' ms ('+times.length+')';
  }
}
module.exports={recordApi,apiState,resources,Latency};
