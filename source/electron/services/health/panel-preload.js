'use strict';
const {ipcRenderer}=require('electron');
const groups={
  services:{voice:'Voice engine',mic:'Microphone',bridge:'Mobile bridge',clients:'Phone connections',cloud:'Cloudflare service',api:'Gemini requests'},
  resources:{cpu:'CPU · top process',ram:'Working set',latency:'Voice response',disk:'Profile drive',resources:'Resource pressure',audio:'Voice timing'},
  protection:{memory:'Memory database',backup:'Encrypted backup',last:'Last snapshot',update:'Update recovery'}
};
ipcRenderer.on('health:view',(_,data)=>{
  const el=id=>document.getElementById(id);
  if(!el('time')) return;
  el('time').textContent=data.at?new Date(data.at).toLocaleTimeString():'Waiting for samples';
  for(const [id,keys] of Object.entries(groups)){
    const nodes=Object.entries(keys).map(([key,label])=>{
      const box=document.createElement('article'),title=document.createElement('small'),value=document.createElement('strong');
      title.textContent=label;
      value.textContent=data[key]??'Waiting';
      if(/failed|unresponsive|slow|warning|denied|limited|error|restored/i.test(value.textContent))value.className='bad';
      else if(/healthy|verified|running$/.test(value.textContent)&&!value.textContent.startsWith('not'))value.className='ok';
      box.append(title,value);return box;
    });
    el(id).replaceChildren(...nodes);
  }
  el('events').replaceChildren(...data.events.slice(-5).reverse().map(e=>{
    const row=document.createElement('p');
    row.textContent=new Date(e.at).toLocaleTimeString()+' · '+e.code.replaceAll('_',' ');
    return row;
  }));
});
