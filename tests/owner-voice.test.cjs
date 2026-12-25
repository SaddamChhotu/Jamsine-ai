const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const Module = require('node:module');
const assets = path.resolve(__dirname, '../source/dist/assets');
const source = fs.readFileSync(path.join(assets, fs.readdirSync(assets).find(n => /^index-.*\.js$/.test(n))), 'utf8');
const getRecorder = source.slice(source.indexOf('const __jasmineRecordWavB64='), source.indexOf('const __JASMINE_MULTI_PROMPTS='));
const original = Module._load;
Module._load = function(id, ...args) { return id === 'electron' ? {} : original.call(this, id, ...args); };
const { MobileBridge } = require('../source/electron/services/mobile-bridge');
Module._load = original;

function fixture(stall=false) {
  let now=0, processor, stopped=false, closed=false;
  const stream={getTracks:()=>[{stop(){stopped=true;}}],getAudioTracks:()=>[{readyState:'live'}]};
  class AudioContext {
    sampleRate=16000;
    createMediaStreamSource(){return {connect(){},disconnect(){}};}
    createScriptProcessor(){return processor={connect(){},disconnect(){}};}
    close(){closed=true;}
  }
  const recorder=vm.runInNewContext(getRecorder+'\n__jasmineRecordWavB64;',{
    navigator:{mediaDevices:{getUserMedia:async()=>stream}},window:{AudioContext},
    performance:{now:()=>now},btoa:s=>Buffer.from(s,'latin1').toString('base64'),
    setTimeout(fn,ms){
      now+=ms;
      if(!stall)processor.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(ms*16).fill(.1)}});
      fn();
    }
  });
  return {recorder,time:()=>now,done:()=>stopped&&closed};
}
test('stable recorder scope and 60 simulated audio seconds after countdown',async()=>{
  assert.ok(source.indexOf('const __JasmineVoiceSecurity=') < source.indexOf('const __jasmineScreenControls='));
  const f=fixture(), ticks=[];
  const audio=await f.recorder(60,(sec,pk,countdown)=>ticks.push([sec,countdown]),{});
  assert.equal(f.time(),63000);
  assert.deepEqual(ticks.slice(0,3),[[0,3],[0,2],[0,1]]);
  assert.equal(Buffer.from(audio.audioBase64,'base64').readUInt32LE(40),60*32000);
  assert.ok(f.done());
});
test('Classic Live buffers audio locally and only sends verified phrases',async()=>{
  const gate=source.slice(source.indexOf('let __voiceRevision=0;'),source.indexOf('const qXe=async'));
  let reason='too_short',status=true;
  const calls=[],sent=[];
  const window={electronAPI:{invoke:async key=>{
    if(key.endsWith('status'))return {ok:true,enabled:status};
    calls.push(reason);
    return {ok:true,verified:reason==='match',reason};
  }},addEventListener(){},dispatchEvent(){}};
  const factory=vm.runInNewContext(gate+';__makeClassicSpeakerFilter',{window,CustomEvent:class{},__ownerRecorder:null,_ue:x=>({data:x.length})});
  const input=factory(chunk=>sent.push(chunk),()=>true);
  const wait=()=>new Promise(resolve=>setImmediate(resolve));
  const say=()=>{for(let i=0;i<50;i++)input(new Float32Array(512).fill(i<34?.1:0));};
  await wait();
  say();await wait();reason='mismatch';say();await wait();
  assert.equal(sent.length,0);
  reason='match';say();await wait();
  assert.deepEqual(calls,['too_short','mismatch','match']);
  assert.ok(sent.length);
});
test('finish early, cancel and stalled microphone release capture',async()=>{
  for(const key of ['finish','cancel']){
    const f=fixture(), control={};
    const result=await f.recorder(30,sec=>{if(sec>=12)control[key]=true;},control);
    if(key==='cancel')assert.equal(result,null);
    else assert.equal(Buffer.from(result.audioBase64,'base64').length,12*32000+44);
    assert.ok(f.done());
  }
  const stalled=fixture(true);
  await assert.rejects(stalled.recorder(60,()=>{},{}),/Microphone paused/);
  assert.ok(stalled.done());
});
test('mobile audio is refused before chat sync and model access',async()=>{
  const bridge=Object.create(MobileBridge.prototype);
  const manager={getSpeakerIdStatus:async()=>({ok:true,enabled:true,enrolled:true})};
  bridge.getVoiceBetaManager=()=>manager;
  const events=[];
  for(const reason of ['mismatch','too_short','not_enforced','model_error']){
    manager.verifySpeakerId=async()=>({ok:true,verified:reason==='not_enforced',reason});
    await bridge._handleWsVoice(e=>events.push(e),{id:'test',audioBase64:'AQ=='});
    assert.equal(events.at(-1).type,'chat_error');
  }
  manager.verifySpeakerId=async()=>({ok:true,verified:true,reason:'match'});
  assert.equal(await bridge._checkMobileSpeaker('AQ==','audio/mp4'),null);
  manager.getSpeakerIdStatus=async()=>({ok:true,enabled:false});
  manager.verifySpeakerId=async()=>{throw new Error('offline')};
  assert.equal(await bridge._checkMobileSpeaker('AQ==','audio/mp4'),null);
  manager.getSpeakerIdStatus=async()=>({ok:true,enabled:true,enrolled:true});
  assert.match(await bridge._checkMobileSpeaker('AQ==','audio/mp4'),/unavailable/);
});
