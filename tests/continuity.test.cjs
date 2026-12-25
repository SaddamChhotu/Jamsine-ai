'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const inventory=require('../source/electron/services/feature-inventory');
const original=Module._load;
let manager;
try {
  Module._load=function(id,...args){return id==='electron'?{}:original.call(this,id,...args);};
  manager=require('../source/electron/services/voice-beta-manager');
} finally { Module._load=original; }
test('desktop feature list includes updated workflows',()=>{
  for(const name of ['Document Tools','Mobile Bridge','Jasmine Studio','Memory','Health','Owner Voice','Chats','Projects','Ctrl+K','PDF'])
    assert.ok(inventory().includes(name),name);
});
test('agent startup checks for changed Python sources even with unchecked prebuilt caches',()=>{
  for(const bytecode of [false,true]){
    const {args}=manager.engineLaunch({runtime:{server:'server.py',bytecode},userDataDir:'qa',baseEnv:{}});
    assert.deepEqual(args,['--check-hash-based-pycs','always',...(bytecode?['-B']:[]),'server.py']);
  }
});
