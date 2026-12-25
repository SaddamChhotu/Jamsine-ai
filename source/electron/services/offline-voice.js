'use strict';
const path=require('node:path');
const fs=require('node:fs');
const {spawn}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {localReply}=require('../../dist/local-recovery');
const {offline}=require('./local-ai');
const errors={
  tts:'हिंदी आवाज़ नहीं चली। स्थानीय Piper और Pratham फ़ाइलें जाँचें।',
  python:'स्थानीय Python या faster-whisper उपलब्ध नहीं है। नीचे लिखकर चलाएँ।',
  model:'Whisper की फ़ाइलें नहीं मिलीं। नीचे लिखकर चलाएँ।',
  silent:'स्पष्ट आवाज़ नहीं मिली। फिर बोलें या नीचे लिखें।',
  audio:'0.2 से 7 सेकंड बोलें।',
  stopped:'आवाज़ रोक दी गई।',failed:'स्थानीय पहचान नहीं चली। नीचे लिखकर चलाएँ।',
  input:'मान्य नाम या समर्थित कमांड लिखें। उदाहरण के लिए मदद देखें।',
  conflict:'शब्दकोश बदल गया है। दोबारा खोलें।',
  duplicate:'यह शब्द पहले से है। दूसरा नाम चुनें।',
  full:'अधिकतम 80 शब्द रख सकते हैं।',storage:'सुरक्षित शब्दकोश नहीं खुला। पुरानी फ़ाइल सुरक्षित है।',
  context:'चैट बदल गई है या लॉक है।',busy:'पहली पहचान पूरी होने दें।'
};
function fail(code){throw Object.assign(Error(code),{code});}
const clean=text=>text.normalize('NFKC').replace(/\s+/g,' ').trim();
const key=text=>clean(text).toLowerCase().replace(/[।!?.,]+$/u,'').trim();
function field(text,max) {
  if(typeof text!=='string' || !key(text) || text.length>max || /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(text))fail('input');
  return clean(text);
}
function interpret(input,entries,date=new Date()) {
  const source=field(input,240);
  const alias=entries.find(e=>key(e.heard)===key(source));
  // A name is always literal. Only exact command aliases expand, once.
  if(alias?.kind==='name')return {text:alias.value,matched:alias.heard,kind:'name'};
  const value=alias?.value || source;
  const text=key(value).replace(/[०-९]/g,c=>String(c.charCodeAt(0)-2406));
  let answer='';
  // Only normalize courtesy phrases in complete, read-only clock/date questions.
  // Never rewrite the displayed transcript, a name, or a plan's contents.
  const query=text.replace(/^(?:कृपया |प्लीज |प्लीज़ )?(?:मुझे )?(?:बताओ|बताइए|बताएं|बताइये)(?:[,।] ?| )(?:कि )?/,'')
    .replace(/^(?:कृपया |प्लीज |प्लीज़ )?(?:मुझे )?/,'')
    .replace(/ (?:बताओ|बताइए|बताइये|बताएं|बता दो)(?: ना)?$/,'');
  if(/^(?:(?:अभी |इस समय )?(?:(?:समय|टाइम|वक्त|वक़्त)(?: क्या है| कितना है| हो रहा है)?|क्या (?:समय|टाइम) है|कितने बज(?:े| रहे) (?:है|हैं)|कितना (?:समय|टाइम) हुआ है)|time|time batao|what time is it)$/.test(query))
    answer=localReply('time',date);
  else if(/^(?:(?:आज (?:की )?)?(?:तारीख़?|तारिख|डेट)(?: क्या है| कौन सी है)?|आज (?:(?:कौन|कोन|कुन)[ -]?सा|क्या) दिन है|आज क्या तारीख़? है|date|date batao|today's date)$/.test(query))
    answer=localReply('date',date);
  else if(/^(?:मदद|मदद करो|help|कमांड बताओ)$/.test(text))
    answer='समय बताओ · आज की तारीख · हिसाब 12 जोड़ 5 · योजना लिखो फिर जाँचो · गिनो आम, नीम, आम';
  else if(/^(?:योजना|plan|गिनो|count) /.test(text)) {
    try {answer=offline(/^(?:योजना|plan) /.test(text)?'plan':'draft',value.slice(value.indexOf(' ')+1)).text.split('\n\n')[0];}
    catch {fail('input');}
  } else {
    const words=['शून्य','एक','दो','तीन','चार','पाँच','छह','सात','आठ','नौ','दस','ग्यारह','बारह','तेरह','चौदह','पंद्रह','सोलह','सत्रह','अठारह','उन्नीस','बीस'];
    const math=text.replace(/^(?:हिसाब|calculate) /,'')
      .replace(/ (?:कितना (?:होगा|है)|कितने (?:हुए|होंगे))$/,'')
      .split(' ').map(x=>x==='पांच'?'पाँच':x==='छः'?'छह':x)
      .map(x=>words.includes(x)?words.indexOf(x):x).join(' ')
      .replace(/ (?:जोड़|जोड़ो|जमा|प्लस|plus) /,'+').replace(/ (?:घटा|माइनस|minus) /,'-')
      .replace(/ (?:गुणा|गुना|times) /,'*').replace(/ (?:भाग|divided by) /,'/');
    if(/^-?\d{1,10}(?:\.\d{1,6})?\s*[+*x×/÷%-]\s*-?\d{1,10}(?:\.\d{1,6})?$/.test(math))
      answer=localReply(math,date);
  }
  if(!answer)fail('input');
  return {text:answer,kind:'command',matched:alias?.heard || ''};
}

function store(file,storage,cmd) {
  if(!storage.isEncryptionAvailable())fail('storage');
  let data={schemaVersion:1,rev:0,entries:[]};
  let raw;
  try {raw=fs.readFileSync(file);} catch(e){if(e.code!=='ENOENT')fail('storage');}
  if(raw!==undefined)data=JSON.parse(storage.decryptString(raw));
  if(data.schemaVersion!==1 || !Number.isSafeInteger(data.rev) || !Array.isArray(data.entries) ||
      data.entries.length>80 || !data.entries.every(e=>typeof e.id==='string' &&
      ['name','command'].includes(e.kind) && field(e.value,160) && field(e.heard,60)))fail('storage');
  if(!['add','remove'].includes(cmd.op))return data;
  if(cmd.rev!==data.rev)fail('conflict');
  if(cmd.op==='add'){
    if(data.entries.length>=80)fail('full');
    const heard=field(cmd.heard,60),value=field(cmd.value,160);
    if(!['name','command'].includes(cmd.kind))fail('input');
    if(cmd.kind==='command')interpret(value,[]);
    if(data.entries.some(e=>key(e.heard)===key(heard)))fail('duplicate');
    data.entries.push({id:randomUUID(),heard,value,kind:cmd.kind});
  }else{
    if(cmd.confirm!==true || !data.entries.some(e=>e.id===cmd.id))fail('input');
    data.entries=data.entries.filter(e=>e.id!==cmd.id);
  }
  data.rev++;
  const blob=storage.encryptString(JSON.stringify(data));
  const tmp=file+'.'+randomUUID()+'.tmp';
  fs.writeFileSync(tmp,blob,{flag:'wx',mode:0o600,flush:true});
  fs.renameSync(tmp,file);
  return data;
}

function interpreter(moduleName='faster_whisper') {
  const drive=path.parse(process.env.SystemRoot || 'C:\\Windows').root;
  for(const version of ['314','313','312','311']) {
    const suffix=version.slice(1);
    for(const file of [path.join(drive,'Python'+version,'python.exe'),
      path.join(process.env.LOCALAPPDATA || '','Programs','Python','Python'+version,'python.exe'),
      path.join(process.env.LOCALAPPDATA || '','Python','pythoncore-3.'+suffix+'-64','python.exe')]){
      if(!path.isAbsolute(file) || !fs.existsSync(file))continue;
      const sites=[path.join(process.env.APPDATA || '','Python','Python'+version,'site-packages'),
                   path.join(path.dirname(file),'Lib','site-packages')];
      if(sites.some(s=>fs.existsSync(path.join(s,moduleName,'__init__.py'))))return file;
    }
  }
  return null;
}
function hindiVoice(){
  const base=path.join(require('node:os').homedir(),'.cache','jasmine-voice','hi_IN-pratham-medium','hi_IN-pratham-medium.onnx');
  return fs.existsSync(base) && fs.existsSync(base+'.json') && interpreter('piper');
}
function recognize(pcm,language,signal,python){
  if(!python)fail('python');
  const source=fs.readFileSync(path.join(__dirname,'offline-asr.py'),'utf8');
  const env={};
  for(const k of ['SystemRoot','WINDIR','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','ProgramFiles','PATH'])
    if(process.env[k])env[k]=process.env[k];
  return new Promise((resolve,reject)=>{
    const args=['-I','-B','-X','utf8','-c',source,language];
    if(language==='hi' && require('node:os').freemem()<1536*1024*1024)args.push('low-memory');
    const child=spawn(python,args,
      {env,windowsHide:true,stdio:['pipe','pipe','ignore'],signal,timeout:60000});
    let result='';
    child.stdout.on('data',b=>{result+=b;if(result.length>(language==='speak-hi'?2700000:8192))child.kill();});
    child.stdin.on('error',()=>{});
    child.on('error',reject);
    child.on('close',()=>{
      try {resolve(JSON.parse(result));} catch(e){reject(e);}
    });
    child.stdin.end(pcm);
  });
}
function create({dir,storage,allowed,transcribe=recognize,detect=interpreter,detectVoice=hindiVoice,synthesize=recognize}) {
  const file=path.join(dir,'voice-dictionary-v1.bin');
  let active;
  const cancel=()=>active?.abort();
  async function request(cmd){
    try{
      if(cmd?.op==='stop'){cancel();return {ok:true};}
      if(!cmd || !allowed(cmd.chatId))fail('context');
      if(cmd.op==='speak'){
        if(active)fail('busy');
        const python=detectVoice();
        if(cmd.language!=='hi'||!python)fail('tts');
        const content=field(cmd.text,320);
        const ctrl=new AbortController();
        active=ctrl;
        try{
          const result=await synthesize(Buffer.from(content),'speak-hi',ctrl.signal,python);
          if(ctrl.signal.aborted || !allowed(cmd.chatId))fail('stopped');
          if(!result.ok || typeof result.pcm!=='string' || result.pcm.length>2646000)fail('tts');
          const pcm=Buffer.from(result.pcm,'base64');
          if(!pcm.length || pcm.length%2)fail('tts');
          return {ok:true,pcm:new Uint8Array(pcm)};
        } finally {active=null;}
      }
      if(cmd.op==='listen'){
        if(active)fail('busy');
        if(!['hi','en'].includes(cmd.language) || !(cmd.pcm instanceof Uint8Array) ||
           cmd.pcm.byteLength<6400 || cmd.pcm.byteLength>224000 || cmd.pcm.byteLength%2)fail('audio');
        const ctrl=new AbortController();
        active=ctrl;
        try{
          const result=await transcribe(Buffer.from(cmd.pcm),cmd.language,ctrl.signal,detect());
          if(ctrl.signal.aborted || !allowed(cmd.chatId))fail('stopped');
          if(!result.ok)fail(result.code);
          return {ok:true,text:field(result.text,240),ms:result.loadMs+result.asrMs,...(result.model?{model:result.model}:{})};
        } finally {active=null;}
      }
      if(!['list','add','remove','run'].includes(cmd.op))fail('input');
      const data=store(file,storage,cmd);
      if(cmd.op==='run')return {ok:true,...interpret(cmd.text,data.entries)};
      return {ok:true,...data,available:!!detect(),hindiVoice:!!detectVoice()};
    }catch(e){
      const code=e.name==='AbortError'?'stopped':e.code;
      return {ok:false,error:errors[code] || (cmd?.op==='speak'?errors.tts:cmd?.op==='listen'?errors.failed:errors.storage)};
    }
  }
  return {request,cancel};
}
module.exports={create,interpret,interpreter};
