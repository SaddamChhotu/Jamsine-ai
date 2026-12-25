'use strict';
// The first upgrade runs outside Electron. Bind only the random snapshot key
// to the current Windows account. No personal files or keys in argv or logs.
const path=require('node:path');
const {spawnSync}=require('node:child_process');
function transform(bytes,protect){
  if(process.platform!=='win32')throw Error('Windows encryption unavailable');
  const shell=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const script=`$ErrorActionPreference='Stop'
    Add-Type -AssemblyName System.Security
    $inputBytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())
    $context=[Text.Encoding]::UTF8.GetBytes('Jasmine personal snapshot v1')
    $result=[Security.Cryptography.ProtectedData]::${protect?'Protect':'Unprotect'}($inputBytes,$context,'CurrentUser')
    [Console]::Write([Convert]::ToBase64String($result))`;
  const result=spawnSync(shell,['-NoProfile','-NonInteractive','-Command',script],{
    windowsHide:true,encoding:'utf8',input:bytes.toString('base64'),timeout:15000,maxBuffer:16384
  });
  if(result.status!==0||!result.stdout)throw Error('Windows could not protect or verify the snapshot key');
  return Buffer.from(result.stdout,'base64');
}
module.exports={
  mechanism:'windows-current-user-v1',
  isEncryptionAvailable:()=>process.platform==='win32',
  encryptString:value=>transform(Buffer.from(value),true),
  decryptString:bytes=>transform(bytes,false).toString('utf8')
};
