'use strict';
const http=require('node:http');
const os=require('node:os');
const {localReply}=require('../../dist/local-recovery');
const {plan}=require('../../dist/task-planner');
const MB=1024*1024;
const known=new Set(['qwen2.5:0.5b','qwen2.5:1.5b','gemma3:1b','gemma3:4b','jasmine:latest']);
const messages={
  offline:'Ollama उपलब्ध नहीं है। इस PC पर Ollama शुरू करके सूची फिर जाँचें।',
  missing:'चुना स्थानीय मॉडल नहीं मिला या बदल गया। सूची फिर जाँचें।',
  memory:'इस मॉडल के लिए अभी पर्याप्त खाली RAM नहीं है। छोटे मॉडल को चुनें या RAM खाली करें।',
  failed:'मॉडल से सही जवाब नहीं मिला। Ollama और उपलब्ध RAM जाँचें।',
  timeout:'स्थानीय मॉडल ने समय पर जवाब नहीं दिया। छोटा मॉडल चुनें।',
  stopped:'स्थानीय अनुरोध रोक दिया गया।', busy:'पहला अनुरोध पूरा होने दें या रोकें।',
  input:'1 से 4,000 अक्षर लिखें।',context:'चैट बंद है या बदल गई है।',
  draft:'नामों की सूची लिखें। हर नाम को कॉमा या नई पंक्ति से अलग करें।'
};
function fail(code) { throw Object.assign(Error(code),{code}); }
// No configurable URL, proxy, redirects, API keys, search, history or tool execution.
function loopback(route,body,signal,onFirst) {
  return new Promise((resolve,reject)=>{
    const payload=body && JSON.stringify(body);
    const req=http.request({host:'127.0.0.1',port:11434,agent:false,path:route,signal,
      method:payload?'POST':'GET',headers:payload?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)}:{}},res=>{
      if(res.statusCode!==200) {res.resume();reject(Error('http'));return;}
      res.setEncoding('utf8');
      let buffer='',text='',done=false,total=0;
      const parse=line=>{
        if(!line.trim())return;
        const row=JSON.parse(line);
        if(row.error || done || row.model!==body.model)throw Error('invalid response');
        if(row.message?.content) {
          if(!text)onFirst?.();
          text+=row.message.content;
        }
        if(row.done)done=true;
      };
      res.on('data',chunk=>{
        total+=chunk.length;
        if(total>1048576)return res.destroy(Error('limit'));
        buffer+=chunk;
        if(route==='/api/chat') {
          const lines=buffer.split('\n');
          buffer=lines.pop();
          try {lines.forEach(parse);} catch(e){res.destroy(e);}
        }
      });
      res.on('error',reject);
      res.on('end',()=>{
        try {
          if(route!=='/api/chat')return resolve(JSON.parse(buffer));
          parse(buffer);
          if(!done || !text.trim())throw Error('empty');
          resolve(text.trim());
        } catch(e) {reject(e);}
      });
    });
    req.on('error',reject);
    req.end(payload || undefined);
  });
}
function rank(tags,free,total) {
  const freeMB=Math.floor(free/MB);
  const items=Array.isArray(tags?.models)?tags.models:[];
  const models=items.filter(m=>known.has(m.name) && !m.remote_host && !m.remote_model &&
    m.details?.format==='gguf' && ['gemma3','qwen2'].includes(m.details.family) &&
    /^[a-f0-9]{64}$/.test(m.digest) && Number.isSafeInteger(m.size) && m.size>0).map(m=>{
      const sizeMB=Math.ceil(m.size/MB);
      const required=Math.ceil(sizeMB*1.15)+720;
      return {name:m.name,digest:m.digest,sizeMB,required,ready:freeMB>=required};
    });
  const order=['gemma3:1b','qwen2.5:1.5b','qwen2.5:0.5b','gemma3:4b','jasmine:latest'];
  models.sort((a,b)=>Number(b.ready)-Number(a.ready)||order.indexOf(a.name)-order.indexOf(b.name));
  return {models,freeMB,totalMB:Math.floor(total/MB)};
}
function countNames(input) {
  const counts=new Map();
  for(const word of input.split(/[,\n，]/)) {
    const key=word.normalize('NFC').trim().toLowerCase();
    if(key)counts.set(key,(counts.get(key)||0)+1);
  }
  return Array.from(counts).filter(pair=>pair[1]>1);
}
function weekday(text) {
  const days=['रविवार','सोमवार','मंगलवार','बुधवार','गुरुवार','शुक्रवार','शनिवार'];
  const english=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const nums=['शून्य','एक','दो','तीन','चार','पाँच','छह','सात','आठ','नौ','दस'];
  const cleaned=text.normalize('NFKC').replace(/[०-९]/g,c=>String(c.charCodeAt(0)-2406))
    .replace(/\s+/g,' ').replace(/[।?!.]+$/,'').trim();
  const en=/^(?:what day (?:is|will it be) )?(\d{1,6}) days? (after|before) ([a-z]+)$/i.exec(cleaned);
  if(en){
    const i=english.findIndex(d=>d.toLowerCase()===en[3].toLowerCase());
    return i<0?'':english[(i+7+(en[2].toLowerCase()==='after'?1:-1)*(Number(en[1])%7))%7];
  }
  const m=/^(?:(?:अगर|यदि) )?(?:आज )?(\S+) (?:है[।,. ]+(?:तो )?|से )(\S+) दिन (बाद|पहले) (?:कौन[ -]?सा|क्या) दिन (?:होगा|है|था|पड़ेगा)$/u.exec(cleaned);
  if(!m)return '';
  const index=days.indexOf(m[1]==='बृहस्पतिवार'?'गुरुवार':m[1]);
  const n=/^\d{1,6}$/.test(m[2])?Number(m[2]):nums.indexOf(m[2]==='पांच'?'पाँच':m[2]);
  return index<0||n<0?'':days[(index+7+(m[3]==='बाद'?1:-1)*(n%7))%7];
}
function checkedAnswer(text){
  const day=weekday(text);
  if(day)return 'कैलेंडर की गणना · '+day;
  const input=text.normalize('NFKC').trim().replace(/[०-९]/g,c=>String(c.charCodeAt(0)-2406));
  if(!/^(?:(?:calculate|हिसाब)\s+)?-?\d/i.test(input))return '';
  const result=localReply(input);
  return result===null?'':'स्थानीय गणना · '+result;
}
function offline(op,text) {
  if(op==='plan') {
    const steps=plan(text).steps;
    return {text:steps.map((s,i)=>(i+1)+'. '+s).join('\n'),engine:'Planner'};
  }
  if(op==='draft') {
    const results=countNames(text);
    if(!text.replace(/[,\s，]/g,''))fail('draft');
    return {engine:'Local JS · draft',text:'दोहराए गए नाम\n'+
      (results.map(([name,n])=>name+' × '+n).join('\n')||'कोई दोहराव नहीं मिला।')+
      '\n\nड्राफ़्ट · countNames(input)\n'+countNames.toString()};
  }
  fail('input');
}
function create({allowed,transport=loopback,memory=os}) {
  let pending;
  function cancel() {pending?.abort();}
  async function request(cmd) {
    if(cmd?.op==='stop') {cancel();return {ok:true};}
    if(!cmd || !allowed(cmd.chatId))return {ok:false,error:messages.context};
    if(pending)return {ok:false,error:messages.busy};
    const ctrl=new AbortController();
    pending=ctrl;
    const start=Date.now();
    let timeout=false,first=0;
    const timer=setTimeout(()=>{timeout=true;ctrl.abort();},cmd.op==='ask'?90000:5000);
    const check=()=>{
      if(ctrl.signal.aborted)fail(timeout?'timeout':'stopped');
      if(!allowed(cmd.chatId))fail('context');
    };
    try {
      const text=typeof cmd.text==='string'?cmd.text.trim():'';
      if(cmd.op!=='list' && (!text||text.length>4000))fail('input');
      if(!['ask','list'].includes(cmd.op))return {ok:true,...offline(cmd.op,text),ms:Date.now()-start};
      let tags;
      try {tags=await transport('/api/tags',null,ctrl.signal);} catch {fail('offline');}
      check();
      const catalog=rank(tags,memory.freemem(),memory.totalmem());
      if(cmd.op==='list')return {ok:true,...catalog};
      const item=catalog.models.find(m=>m.name===cmd.name && m.digest===cmd.digest);
      if(!item)fail('missing');
      if(!item.ready)fail('memory');
      const details=await transport('/api/show',{model:item.name},ctrl.signal);
      check();
      if(!details?.model_info || details.remote_host || details.remote_model ||
         !['gemma3','qwen2'].includes(details.model_info['general.architecture']))fail('missing');
      const exact=checkedAnswer(text);
      if(exact)return {ok:true,text:exact,engine:'इस PC पर गणना',ms:Date.now()-start};
      const answer=await transport('/api/chat',{model:item.name,stream:true,keep_alive:0,
        options:{temperature:0,num_ctx:2048,num_predict:384,num_thread:3},
        messages:[{role:'system',content:'Answer briefly in the language of the user. For Hindi use Devanagari. You have no tools or internet. Do not claim you performed actions.'},
          {role:'user',content:text}]},ctrl.signal,()=>{first=Date.now()-start;});
      check();
      return {ok:true,text:answer,
        engine:item.name,ms:Date.now()-start,first};
    } catch(e) {
      if(cmd.op==='plan' && !e.code)return {ok:false,error:'योजना में 1 से 100 स्पष्ट चरण लिखें।'};
      const key=timeout?'timeout':ctrl.signal.aborted?'stopped':e.code;
      return {ok:false,error:messages[key]||messages.failed};
    } finally {clearTimeout(timer);if(pending===ctrl)pending=null;}
  }
  return {request,cancel};
}
module.exports={create,rank,offline};
