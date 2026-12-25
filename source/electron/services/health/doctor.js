'use strict';
const path=require('node:path');
const fs=require('node:fs/promises');
const {resources,apiState,Latency}=require('./metrics');

class Doctor {
  constructor({app,voice,bridge,memory,win,root,clock=Date.now}) {
    Object.assign(this,{app,voice,bridge,memory,win,root,clock});
    this.data={}; this.latency=new Latency(); this.jobs=new Map();
    this.closed=false; this.events=[]; this.log=Promise.resolve();
  }
  note(code) {
    if (!/^(voice|audio|renderer|memory|backup|bridge|main|resources|monitor|update)_(crash|failed|healthy|slow|unresponsive|verified|restored|stopped)$/.test(code)) return;
    const at=this.clock();
    if (this.events.some(x=>x.code===code && at-x.at<60000)) return;
    this.events.push({at,code}); this.events=this.events.slice(-32);
    this.log=this.log.then(async()=>{
      const dir=path.join(this.root,'health-reports-v1');
      await fs.mkdir(dir,{recursive:true});
      const date=new Date(at).toISOString().slice(0,10);
      const target=path.join(dir,date+'.jsonl');
      const st=await fs.lstat(target).catch(()=>null);
      if (st && (!st.isFile() || st.size>256*1024)) return;
      await fs.appendFile(target,JSON.stringify({at,code})+'\n',{mode:0o600});
      for (const name of await fs.readdir(dir)) {
        if (/^\d{4}-\d\d-\d\d\.jsonl$/.test(name) && Date.parse(name.slice(0,10))<Date.parse(date)-6*86400000)
          await fs.unlink(path.join(dir,name));
      }
    }).catch(()=>{this.data.logs='unavailable';});
  }
  state(key,value) {
    if (this.data[key]!==value && ['failed','unresponsive','healthy','slow'].includes(value))
      this.note(key+'_'+value);
    this.data[key]=value;
  }
  async voiceProbe() {
    const status=this.voice.getStatus();
    if (!status.running || status.state!=='ready') {
      this.data.sessions=0;
      this.latency=new Latency();
      this.data.latency='idle';
      this.data.audio='idle';
      this.state('voice',status.state==='error'?'failed':['starting','recovering'].includes(status.state)?status.state:'idle');
      return;
    }
    const res=await this.voice._request('GET','/beta/status',undefined,2500);
    if (res.status!==200 || !res.data?.ok) throw Error('voice');
    const sessions=Array.isArray(res.data.sessions)?res.data.sessions:[];
    this.data.latency=this.latency.observe(sessions,this.clock());
    this.state('voice',sessions.some(s=>s.last_error)?'session warning':'healthy');
    this.state('audio',this.latency.samples.length>=3 &&
      this.latency.samples.slice(-3).every(s=>s.ms>5000)?'slow':sessions.length?'monitoring':'idle');
    this.data.sessions=sessions.length;
  }
  async sample() {
    const now=this.clock();
    const metrics=resources(this.app.getAppMetrics());
    this.data.cpu=metrics.cpu+'% · '+metrics.busiest;
    this.data.ram=metrics.mb+' MB';
    this.data.api=apiState(now);
    this.pressure=metrics.cpu>75 || metrics.mb>2048 ? (this.pressure||0)+1 : 0;
    this.state('resources',this.pressure>=3?'slow':'healthy');
    this.state('memory',this.memory.ready?'healthy':this.memory.reason==='disabled'?'disabled':'failed');
    const b=this.bridge;
    this.state('bridge',!b.enabled?'disabled':b.status==='starting'?'starting':
      b.status==='live' && b.server?.listening?'healthy':'failed');
    this.data.clients=b.clients?.size||0;
    this.data.at=now;
  }
  // A slow probe must not block the UI, backups or other probes.
  tick() {
    if(this.closed) return;
    const run=(key,interval,fn)=>{
      const prev=this.jobs.get(key);
      if (prev && (prev.running || this.clock()-prev.at<interval)) return;
      const slot={at:this.clock(),running:true}; this.jobs.set(key,slot);
      Promise.resolve().then(fn).catch(()=>{
        if(key==='voice'){this.data.sessions=null;this.data.latency='unknown';this.data.audio='unknown';}
        if(!this.closed) this.state(key,key==='voice'?'unresponsive':'unknown');
      }).finally(()=>{slot.running=false;if(key==='voice')this.data.voiceCheckedAt=this.clock();});
    };
    run('monitor',5000,()=>this.sample());
    run('voice',10000,()=>this.voiceProbe());
    run('cloud',60000,async()=>{
      if (!this.bridge.enabled) {this.data.cloud='disabled';return;}
      const info=await this.bridge.getNetworkInfo();
      this.data.cloud=info.cloudflareRunning?'running':info.cloudflareState==='Unknown'?'unknown':'not running';
    });
    run('disk',1800000,async()=>{
      const d=await fs.statfs(this.root);
      this.data.disk=(d.bavail*d.bsize/1073741824).toFixed(1)+' GB free';
    });
    run('mic',15000,async()=>{
      const w=this.win();
      if(!w || w.isDestroyed()) {this.data.mic='unknown';return;}
      // No getUserMedia, device names, microphone content or permission prompts.
      const value=await Promise.race([
        w.webContents.executeJavaScript("navigator.mediaDevices.enumerateDevices().then(ds=>ds.some(d=>d.kind==='audioinput'))"),
        new Promise(resolve=>setTimeout(()=>resolve(null),2200).unref())
      ]);
      this.data.mic=value===true?'listed':value===false?'not visible':'unknown';
    });
  }
  stop(){this.closed=true;}
}
module.exports={Doctor};
