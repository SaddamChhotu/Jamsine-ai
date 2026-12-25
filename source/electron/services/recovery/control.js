'use strict';
const {setTimeout:delay}=require('node:timers/promises');
const {localReply,offlineText}=require('../../../dist/local-recovery');
function failure(err) {
  const code=Number(err?.status??err?.code);
  if (err?.name==='AbortError')return 'cancelled';
  if ([401,403].includes(code))return 'access';
  if (code===429)return 'limited';
  if ([408,502,503,504,500].includes(code) || err?.name==='TimeoutError' ||
      /ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENETUNREACH|EAI_AGAIN|ENOTFOUND|UND_ERR_CONNECT_TIMEOUT|fetch failed|network error|network request failed/i
        .test([err?.code,err?.cause?.code,err?.message].join(' ')))return 'transient';
  return 'other';
}
async function backoff(attempt,signal,wait=delay) {
  if(signal?.aborted) throw signal.reason||Error('Cancelled');
  await wait(Math.min(1600,300*2**attempt),undefined,{signal});
}
function fallback(error,{text,imageBase64,audioBase64,executed}={}) {
  const reason=failure(error);
  if (!['transient','limited'].includes(reason)||executed||imageBase64||audioBase64||!text) return null;
  const answer=localReply(text);
  return {ok:true,text:answer?'[Local] '+answer:reason==='limited'?'API की सीमा पूरी हो गई है। स्थानीय समय, तारीख और हिसाब उपलब्ध हैं।':offlineText(text),
    model:'local-offline',toolsUsed:[],audioFallback:true};
}
class Recovery {
  constructor({voice,bridge,doctor,enabled,now=Date.now}) {
    Object.assign(this,{voice,bridge,doctor,enabled,now});
    this.histories=new Map();this.inFlight=new Set();this.closed=false;
    this.lastProbe=null;this.misses=0;
  }
  async once(name,fn) {
    if(this.closed || !this.enabled() || this.inFlight.has(name))return;
    const now=this.now(),recent=(this.histories.get(name)||[]).filter(t=>now-t<300000);
    if(recent.length>=2||recent.length && now-recent.at(-1)<30000)return;
    this.histories.set(name,[...recent,now]);this.inFlight.add(name);
    try {
      const ok=await fn();
      if(!this.closed && ok!=='scheduled')this.doctor.note(name+(ok?'_restored':'_failed'));
    } catch {this.doctor.note(name+'_failed');}
    finally {this.inFlight.delete(name);}
  }
  async tick(){
    if(this.closed||!this.enabled()){this.misses=0;return;}
    const b=this.bridge,v=this.voice,d=this.doctor;
    const jobs=[];
    if(b.enabled && (b.status==='error'||(b.status==='live' && !b.server?.listening)) &&
      !b.clients?.size && !b._pendingLiveMobileTurn && !b._activeHttp && !b._activeCommands) {
      jobs.push(this.once('bridge',async()=>{
        if(!this.enabled()||b.clients?.size || b._activeHttp || b._activeCommands)return false;
        if(b.server||b.httpsServer)await b.shutdown();
        if(this.closed||!this.enabled()||!b.enabled || b.status==='starting' || b.clients?.size ||
            b._pendingLiveMobileTurn || b._activeHttp || b._activeCommands)return false;
        await b.start();
        return b.status==='live' && !!b.server?.listening;
      }));
    }
    if(this.lastProbe!==d.data.voiceCheckedAt) {
      this.lastProbe=d.data.voiceCheckedAt;
      this.misses=d.data.voice==='unresponsive'?this.misses+1:0;
    }
    if(this.misses>=3 && !v._session && !v._workTasks?.size && !v._activeEngineRequests &&
        !v._screen && !b._pendingLiveMobileTurn && v.state==='ready' && v.child) {
      jobs.push(this.once('voice',async()=>{
        this.misses=0;
        return v.recoverUnresponsive(()=>!this.closed && this.enabled() && !b._pendingLiveMobileTurn);
      }));
    }
    await Promise.all(jobs);
  }
  close(){this.closed=true;}
}
module.exports={failure,backoff,fallback,Recovery};
