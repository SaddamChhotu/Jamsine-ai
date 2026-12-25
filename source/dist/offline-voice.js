'use strict';
(function(root){
  root.localVoicePanel=function({box,active,invoke}){
    box.className='jv-local';
    box.innerHTML='<div class="jl-line"><select aria-label="बोली"><option value="hi">हिंदी</option><option value="en">English</option></select>'+
      '<button data-mic>● बोलें</button><button data-end hidden>पहचानें</button><button data-cancel hidden>रोकें</button></div>'+
      '<p data-cap></p><p data-state role="status" aria-live="polite"></p>'+
      '<input data-word maxlength="240" autocomplete="off" spellcheck="false" aria-label="ऑफलाइन कमांड" placeholder="समय बताओ या कोई नाम लिखें">'+
      '<div class="jl-line"><button data-example>मदद</button><button data-say disabled>सुनें</button><button data-go class="jp-primary">कमांड चलाएँ</button></div>'+
      '<div data-answer hidden></div><details><summary>निजी शब्दकोश</summary>'+
      '<p>यह सूची इस PC के Jasmine प्रोफ़ाइल की सभी चैट के लिए है। नाम सिर्फ़ दिखाई देगा। कमांड केवल स्थानीय सूची से चलेगी।</p>'+
      '<div class="jl-line"><select aria-label="शब्द का प्रकार"><option value="name">नाम</option><option value="command">कमांड</option></select>'+
      '<input maxlength="60" data-alias autocomplete="off" spellcheck="false" aria-label="बोला शब्द" placeholder="जैसा सुनाई दिया"></div>'+
      '<div class="jl-line"><input data-value maxlength="160" autocomplete="off" spellcheck="false" aria-label="सही नाम या कमांड" placeholder="सही नाम या समय बताओ"><button data-add>जोड़ें</button></div>'+
      '<p data-feedback role="status"></p><div data-entries></div></details>';
    const $=sel=>box.querySelector(sel);
    const field=$('[data-word]'),state=$('[data-state]'),answer=$('[data-answer]'),feedback=$('[data-feedback]');
    const speech=root.speechSynthesis;
    const findVoice=()=>speech?.getVoices?.().find(v=>v.localService===true && v.lang.toLowerCase().split('-')[0]===$('select').value);
    let hindiVoice=false;
    const canSpeak=()=>!!findVoice() || (hindiVoice && $('select').value==='hi' && !!root.AudioContext);
    let closed=false,stream,context,processor,source,timer,version,seq=0,spoken,available=false,phase='idle';
    const live=()=>!closed && box.isConnected && active();
    function status(value) {
      phase=value;
      const recording=value==='recording',idle=value==='idle';
      $('[data-end]').hidden=!recording;
      $('[data-mic]').disabled=!idle || !available;
      $('[data-cancel]').hidden=!['starting','recording','recognizing','speaking'].includes(phase);
      for(const b of box.querySelectorAll('input,select,[data-go],[data-add],[data-example],[data-entries] button'))b.disabled=!idle;
      $('[data-say]').disabled=!idle || answer.hidden || !canSpeak();
    }
    function capabilities(){
      if(!live())return;
      $('[data-cap]').textContent=(available?'पहचान · Whisper, अधिकतम 7 सेकंड':'पहचान उपलब्ध नहीं। लिखकर चलाएँ।')+
        (findVoice()?' · स्थानीय आवाज़ उपलब्ध':canSpeak()?' · हिंदी आवाज़ · Piper Pratham':' · इस भाषा की स्थानीय आवाज़ नहीं मिली। जवाब पढ़ें।');
      status(phase);
    }
    function disconnect(){
      clearTimeout(timer);
      if(processor){processor.onaudioprocess=null;processor.disconnect();}
      source?.disconnect();
      stream?.getTracks().forEach(track=>track.stop());
      if(context)void context.close().catch(()=>{});
      stream=context=source=processor=null;
    }
    function stop(){
      seq++;
      disconnect();
      if(phase==='recognizing'||phase==='speaking')void invoke({op:'stop'}).catch(()=>{});
      if(spoken){spoken=null;speech?.cancel();}
      status('idle');
    }
    function reset(){
      answer.hidden=true;
      answer.textContent=state.textContent='';
      $('[data-say]').disabled=true;
    }
    async function send(data){
      const current=++seq;
      let result;
      try{result=await invoke(data);}catch{}
      if(current!==seq||!live())return;
      status('idle');
      if(!result?.ok) {
        const where=['add','remove'].includes(data.op)?feedback:state;
        where.textContent=result?.error || 'स्थानीय सेवा उपलब्ध नहीं है।';
        return;
      }
      if(data.op==='listen'){
        field.value=result.text;
        state.textContent='पहचान '+(result.model?'Whisper '+result.model+' · ':'')+result.ms+' ms · टेक्स्ट जाँचकर ही चलाएँ।';
        field.focus();
      }else if(data.op==='run'){
        state.textContent=result.matched?'शब्दकोश · '+result.matched:'ऑफलाइन परिणाम';
        answer.textContent=result.text;
        answer.hidden=false;
        status('idle');
      }else{
        hindiVoice=!!result.hindiVoice;
        version=result.rev;
        available=!!(result.available && navigator.mediaDevices?.getUserMedia && root.AudioContext);
        capabilities();
        const list=$('[data-entries]');
        list.replaceChildren();
        for(const entry of result.entries){
          const row=document.createElement('div');
          row.className='jl-line';
          const text=document.createElement('span');
          text.textContent=(entry.kind==='name'?'नाम':'कमांड')+' · '+entry.heard+' → '+entry.value;
          const b=document.createElement('button');
          b.textContent='हटाएँ';
          b.onclick=()=>{
            if(!live()||phase!=='idle')return;
            if(b.textContent==='हटाएँ'){b.textContent='हटाना पक्का करें';return;}
            status('saving');
            void send({op:'remove',id:entry.id,rev:version,confirm:true});
          };
          row.append(text,b);
          list.append(row);
        }
        feedback.textContent=result.entries.length+' / 80 शब्द';
        if(data.op==='add') $('[data-alias]').value=$('[data-value]').value='';
      }
    }
    async function listen(){
      if(!live() || phase!=='idle'||!available)return;
      // Preserve any corrections if the microphone fails or the user cancels.
      reset();
      const stamp=++seq;
      status('starting');
      state.textContent='माइक की प्रतीक्षा…';
      try{
        const mic=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,noiseSuppression:true},video:false});
        if(!live()||seq!==stamp){mic.getTracks().forEach(t=>t.stop());return;}
        stream=mic;
        context=new AudioContext({sampleRate:16000});
        if(context.sampleRate!==16000)throw Error();
        timer=setTimeout(()=>{if(seq===stamp) {stop();state.textContent='माइक शुरू नहीं हुआ। नीचे लिखें।';}},7000);
        await context.resume();
        if(!live()||seq!==stamp)return;
        clearTimeout(timer);
        source=context.createMediaStreamSource(mic);
        const samples=new Int16Array(7*16000);
        let n=0,peak=0,reported=false;
        const finish=()=>{
          if(!live()||seq!==stamp || phase!=='recording')return;
          disconnect();
          status('recognizing');
          state.textContent='माइक बंद · इसी PC पर पहचान हो रही है। कुछ सेकंड लग सकते हैं…';
          void send({op:'listen',language:$('select').value,pcm:new Uint8Array(samples.buffer,0,n*2)});
        };
        processor=context.createScriptProcessor(2048,1,1);
        processor.onaudioprocess=event=>{
          const data=event.inputBuffer.getChannelData(0);
          for(let i=0;i<data.length && n<samples.length;i++){
            peak=Math.max(peak,Math.abs(data[i]));
            samples[n++]=Math.round(Math.max(-1,Math.min(1,data[i]))*32767);
          }
          if(phase==='recording' && !reported && n>=24000){
            reported=true;
            state.textContent=peak<.008?'● आवाज़ धीमी है। माइक के पास बोलें।':'● आवाज़ मिल रही है। पूरा होने पर पहचानें दबाएँ।';
          }
          if(phase==='recording' && reported && peak>=.008 && state.textContent.includes('धीमी'))
            state.textContent='● आवाज़ मिल रही है। पूरा होने पर पहचानें दबाएँ।';
          if(n===samples.length)finish();
        };
        source.connect(processor);
        processor.connect(context.destination);
        status('recording');
        state.textContent='● माइक चालू। बोलने के बाद पहचानें दबाएँ।';
        $('[data-end]').onclick=finish;
        timer=setTimeout(finish,7000);
      }catch{
        if(!live()||seq!==stamp)return;
        stop();
        state.textContent='माइक नहीं खुला। कमांड लिखकर चलाएँ।';
      }
    }
    $('[data-add]').onclick=()=>{
      status('saving');
      void send({op:'add',rev:version,heard:$('[data-alias]').value,
        value:$('[data-value]').value,kind:$('details select').value});
    };
    $('select').onchange=capabilities;
    $('[data-mic]').onclick=listen;
    $('[data-example]').onclick=()=>{field.value='मदद';$('[data-go]').click();};
    $('[data-go]').onclick=()=>{
      if(!live()||phase!=='idle')return;
      reset();status('working');
      void send({op:'run',text:field.value});
    };
    field.oninput=reset;
    field.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('[data-go]').click();};
    async function speakHindi(){
      const current=++seq;
      status('speaking');
      state.textContent='हिंदी आवाज़ तैयार हो रही है…';
      try{
        context=new AudioContext();
        await context.resume();
        if(!live()||current!==seq)return;
        const result=await invoke({op:'speak',language:'hi',text:answer.textContent.replace(/\s+/g,' ').trim()});
        if(!live()||current!==seq)return;
        if(!result?.ok || !(result.pcm instanceof Uint8Array) || !result.pcm.length || result.pcm.length%2)throw Error();
        const samples=new Int16Array(result.pcm.slice().buffer);
        const buffer=context.createBuffer(1,samples.length,22050);
        const out=buffer.getChannelData(0);
        for(let i=0;i<samples.length;i++)out[i]=samples[i]/32768;
        source=context.createBufferSource();
        source.buffer=buffer;
        source.connect(context.destination);
        source.onended=()=>{
          if(!live()||current!==seq)return;
          disconnect();
          status('idle');
          state.textContent='आवाज़ पूरी हुई।';
        };
        state.textContent='पढ़ रही हूँ…';
        source.start();
      }catch{
        if(!live()||current!==seq)return;
        stop();
        state.textContent='हिंदी आवाज़ नहीं चली। Piper और Pratham फ़ाइलें जाँचें।';
      }
    }
    $('[data-say]').onclick=()=>{
      const voice=findVoice();
      if(!live()||phase!=='idle'||!canSpeak()||answer.hidden)return;
      if(!voice)return void speakHindi();
      const t=new SpeechSynthesisUtterance(answer.textContent);
      t.voice=voice;t.lang=voice.lang;
      t.onend=t.onerror=e=>{
        if(t!==spoken || !live())return;
        spoken=null;
        status('idle');
        state.textContent=e.type==='error'?'आवाज़ नहीं चली। जवाब पढ़ें।':'आवाज़ पूरी हुई।';
      };
      spoken=t;
      status('speaking');
      speech.speak(t);
    };
    const interrupt=()=>{if(['starting','recording','recognizing','speaking'].includes(phase)){stop();state.textContent='रोक दिया गया।';}};
    $('[data-cancel]').onclick=interrupt;
    root.addEventListener('blur',interrupt);
    speech?.addEventListener?.('voiceschanged',capabilities);
    status('loading');
    void send({op:'list'});
    return ()=>{
      closed=true;
      stop();
      root.removeEventListener('blur',interrupt);
      speech?.removeEventListener?.('voiceschanged',capabilities);
      box.replaceChildren();
    };
  };
})(window);
