'use strict';
// Wall-clock service soak only. No user profile, API traffic, microphone or
// application updates. Invoke explicitly, never as part of the unit suite.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {Doctor}=require('../source/electron/services/health/doctor');
const {Recovery}=require('../source/electron/services/recovery/control');
const {localReply}=require('../source/dist/local-recovery');
const {activity,slots}=require('../source/electron/services/studio/routine');
const {DatabaseSync}=require('node:sqlite');
const {MemoryStore}=require('../source/electron/services/memory/store');
const {migrate}=require('../source/electron/services/memory/schema');
const {createHash}=require('node:crypto');
const root=process.argv[2];
if(!root||!path.isAbsolute(root))throw Error('Provide a new absolute test output directory');
fs.mkdirSync(root,{mode:0o700});
const modes={'--four-hours':14400000,'--smoke':20000};
const plan=process.argv[3];
if(plan && !Object.hasOwn(modes,plan))throw Error('Unknown soak plan');
const start=performance.now(),wall=Date.now(),duration=plan?modes[plan]:86400000;
const db=new DatabaseSync(':memory:');
db.pragma=q=>Object.values(db.prepare('PRAGMA '+q).get()||{})[0];
db.transaction=fn=>()=>{
  db.exec('BEGIN');
  try{fn();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
};
migrate(db);
const store=new MemoryStore(db);
let turn=0,last=start,maxGap=0,peak=0,failed=false,interval;
const scope=Object.keys(require.cache).filter(p=>p.includes(path.sep+'source'+path.sep)&&!p.includes('node_modules'));
const fingerprint=()=>createHash('sha256').update(Buffer.concat(scope.sort().map(p=>fs.readFileSync(p)))).digest('hex');
const revision=fingerprint();
const bridge={enabled:true,status:'live',server:{listening:true},clients:new Set(),getNetworkInfo:async()=>({cloudflareRunning:false})};
const voice={getStatus:()=>({state:'ready',running:true}),_request:async()=>({status:200,
  data:{ok:true,sessions:[{id:'synthetic',turns:turn,last_latency_ms:200+turn%20}]}})};
const doctor=new Doctor({root,app:{getAppMetrics:()=>[]},win:()=>null,voice,bridge,memory:{ready:true}});
const recovery=new Recovery({doctor,voice,bridge,enabled:()=>true});
function record(status){
  const cpu=process.cpuUsage();
  fs.appendFileSync(path.join(root,'samples.jsonl'),JSON.stringify({started:new Date(wall),at:new Date(),
    revision,status,turn,durationMs:duration,maxGapMs:Math.round(maxGap),elapsedMs:Math.round(performance.now()-start),
    rss:process.memoryUsage().rss,peakRss:peak,cpuMicros:cpu.user+cpu.system,latencySamples:doctor.latency.samples.length})+'\n');
}
async function tick(){
  try{
    const now=performance.now();maxGap=Math.max(maxGap,now-last);last=now;
    if(plan && fs.existsSync(path.join(root,'STOP'))){
      failed=true;record('stopped');return;
    }
    turn++;doctor.tick();
    await recovery.tick();
    assert.equal(localReply('19 + 23'),'42');
    assert.ok(slots(store,new Date(),true).available);
    assert.ok(activity(store,'study',new Date(),true).days>=1);
    assert.ok(doctor.latency.samples.length<=60&&doctor.events.length<=32);
    if(turn>3)assert.equal(doctor.data.voice,'healthy');
    peak=Math.max(peak,process.memoryUsage().rss);
    if(turn===1||turn%12===0)record('running');
    if(now-start<duration)return;
    assert.equal(fingerprint(),revision,'Development sources changed');
    record(maxGap>30000?'interrupted':'complete');
  }catch(e){failed=true;record('failed');console.error(e.message);process.exitCode=1;}
  finally{
    if(failed||last-start>=duration){clearInterval(interval);doctor.stop();recovery.close();db.close();}
  }
}
interval=setInterval(tick,5000);
tick();
