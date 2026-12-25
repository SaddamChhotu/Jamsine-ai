'use strict';
const {create}=require('../source/electron/services/automation-recorder');
const storage=require('./workflow-fixture.cjs');
const engine=create({dir:process.argv[2],storage,activeChat:()=>chat,allowed:()=>true,
  open:()=>{throw Error('no desktop in fixture');}});
let chat;
(async()=>{
  for await (const line of require('node:readline').createInterface({input:process.stdin})) {
    const cmd=JSON.parse(line);
    chat=cmd.chatId;
    process.stdout.write(JSON.stringify(await engine.request(cmd))+'\n');
  }
  engine.cancel();
})();
