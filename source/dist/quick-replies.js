'use strict';
(function(root){
  const commands = [];
  function reply(text){
    const match=text.match(/^\/([a-z][a-z0-9-]{0,23})(?:\s+(-?\d{1,9}(?:\.\d{1,6})?))?$/);
    if(!match)return null;
    const row=commands.find(item=>item.name===match[1]);
    if(!row)return null;
    if(row.kind==='reply')return match[2]===undefined?row.text:null;
    if(match[2]===undefined)return '/'+row.name+' 10';
    if(row.kind==='threshold')return Number(match[2])<row.limit?row.below:row.otherwise;
    const value=Number(match[2])*row.factor+row.offset;
    return Number(value.toFixed(6))+' '+row.unit;
  }
  if(typeof module!=='undefined'&&module.exports)module.exports=reply;
  else root.JasmineQuick=reply;
})(globalThis);
