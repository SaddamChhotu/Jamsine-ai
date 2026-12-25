'use strict';
// Optional Windows hardware check. Only the fixed synthetic sentence is recognized.
// SAPI sends PCM to memory, never to a speaker, microphone, external API or audio file.
const {spawnSync}=require('node:child_process');
const {performance}=require('node:perf_hooks');
const {getWindowsPowerShellPath}=require('../source/electron/services/command-safety');
const {create,interpret}=require('../source/electron/services/offline-voice');
const assert=require('node:assert/strict');
const program=[
  "$ErrorActionPreference='Stop'",
  "Add-Type -AssemblyName System.Speech",
  "$voice=New-Object System.Speech.Synthesis.SpeechSynthesizer",
  "$bytes=New-Object System.IO.MemoryStream",
  "$fmt=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)",
  "$voice.SetOutputToAudioStream($bytes,$fmt)",
  "$voice.Speak('What time is it?')",
  "[Console]::Write([Convert]::ToBase64String($bytes.ToArray()))",
  "$voice.Dispose();$bytes.Dispose()"
].join('\n');
(async()=>{
  const start=performance.now();
  const res=spawnSync(getWindowsPowerShellPath(),['-NoProfile','-NonInteractive','-Command',program],
    {timeout:20000,windowsHide:true,encoding:'utf8'});
  assert.equal(res.status,0);
  const pcm=Buffer.from(res.stdout,'base64');
  const voice=create({dir:__dirname,allowed:()=>true});
  const tts=Math.round(performance.now()-start);
  const result=await voice.request({op:'listen',language:'en',pcm,chatId:'synthetic'});
  console.log({ttsWithStartupMs:tts,asrMs:result.ms,ok:result.ok,error:result.error});
  assert.equal(result.ok,true);
  assert.equal(result.text.toLowerCase().replace(/[?.]/g,''),'what time is it');
  assert.equal(interpret(result.text,[]).kind,'command');
  console.log('PASS SAPI memory stream -> shipped offline recognition service -> time command');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
