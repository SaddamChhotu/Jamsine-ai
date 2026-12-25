'use strict';
(function(root){
  root.openLocalAI=function({snapshot,trigger}) {
    const start=snapshot();
    if(!start?.chatId || start.locked || document.querySelector('dialog.jplan'))return;
    const modal=document.createElement('dialog');
    modal.className='jplan jlocal';
    modal.setAttribute('aria-labelledby','jl-title');
    modal.innerHTML='<header><div><small>MY PC  /  LOCAL ONLY</small><h2 id="jl-title">Local AI</h2></div>'+
      '<button data-close aria-label="बंद करें">×</button></header><section>'+
      '<p class="jl-guard">इस पैनल की बात सामान्य चैट, Gemini और Web पर नहीं जाएगी। बंद करने पर सवाल हटेंगे। आपके सेव किए शब्द इसी PC पर रहेंगे।</p>'+
      '<div class="jp-tabs" role="group" aria-label="काम चुनें"><button data-mode="ask">निजी सवाल</button><button data-mode="plan">योजना</button><button data-mode="draft">टूल ड्राफ़्ट</button><button data-mode="voice">ऑफलाइन वॉइस</button></div>'+
      '<div data-text><div data-model><div class="jl-line"><select aria-label="स्थानीय मॉडल"></select><button data-refresh>फिर जाँचें</button></div><p data-memory></p></div>'+
      '<p data-info></p><textarea id="jl-input" aria-label="स्थानीय इनपुट" maxlength="4000" rows="3" spellcheck="false" autocomplete="off"></textarea>'+
      '<div class="jp-bar"><button data-sample>उदाहरण</button><button data-clear>साफ़ करें</button><button class="jp-primary" data-run>इस PC पर चलाएँ</button><button data-stop hidden>रोकें</button></div>'+
      '<div data-status role="status" aria-live="polite"></div><div data-answer tabindex="0" hidden></div></div><div data-voice hidden></div></section>';
    const $=sel=>modal.querySelector(sel);
    const input=$('textarea'),status=$('[data-status]'),out=$('[data-answer]'),select=$('select');
    let disposeVoice,unsub;
    let mode='ask',seq=0,busy=false,models=[],closed=false,timer;
    const api=cmd=>root.electronAPI.invoke('local-ai:request',{...cmd,chatId:start.chatId});
    const sample={ask:'आज सोमवार है। तीन दिन बाद कौन सा दिन होगा?',plan:'पहले पाँच फ़ाइलों की सूची बनाओ, फिर नाम जाँचो, फिर सारांश दो।',draft:'आम, नीम, आम'};
    const info={ask:'स्थानीय मॉडल भी गलती कर सकता है। हर सवाल अलग है।',plan:'“फिर” या नई पंक्ति से चरण अलग करें। कोई कार्रवाई नहीं चलेगी।',draft:'दोहराए नाम गिनें। कॉमा या नई पंक्ति से नाम अलग करें। कोड का ड्राफ़्ट दिखेगा। कोई टूल इंस्टॉल नहीं होगा।'};
    function active() {
      const now=snapshot();
      return !closed && modal.open && now?.chatId===start.chatId && !now.locked;
    }
    function reset(){
      status.textContent=out.textContent='';
      out.hidden=true;
    }
    function controls(){
      $('textarea').readOnly=busy;
      for(const b of modal.querySelectorAll('[data-mode],[data-refresh],[data-sample],select')) b.disabled=busy;
      $('[data-stop]').hidden=!busy;
      $('[data-run]').hidden=busy;
      $('[data-run]').disabled=mode==='ask'&&!models[select.selectedIndex]?.ready;
    }
    function stop(){
      seq++;
      if(busy)void api({op:'stop'}).catch(()=>{});
      busy=false;
      controls();
    }
    function close(){
      if(closed)return;
      closed=true;
      disposeVoice?.();
      unsub?.();
      stop();
      clearInterval(timer);
      root.removeEventListener('jasmine-reader-lock',close);
      root.removeEventListener('pagehide',close);
      reset();
      input.value='';
      modal.close();
      modal.remove();
      if(!snapshot()?.locked && trigger?.isConnected)trigger.focus();
    }
    function choose(value){
      disposeVoice?.();
      disposeVoice=null;
      mode=value;
      $('[data-text]').hidden=value==='voice';
      $('[data-voice]').hidden=value!=='voice';
      reset();
      for(const b of modal.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===value));
      if(value==='voice'){
        disposeVoice=root.localVoicePanel({box:$('[data-voice]'),active,
          invoke:cmd=>root.electronAPI.invoke('local-voice:request',{...cmd,chatId:start.chatId})});
        return;
      }
      $('[data-model]').hidden=value!=='ask';
      $('[data-info]').textContent=info[value];
      input.placeholder=sample[value];
      controls();
    }
    async function request(cmd){
      const stamp=++seq;
      busy=true;
      controls();
      reset();
      const listing=cmd.op==='list';
      status.textContent=listing?'Ollama और RAM जाँच रहे हैं…':'इसी PC पर काम चल रहा है…';
      let result;
      try {result=await api(cmd);}catch{}
      if(stamp!==seq || !active())return;
      busy=false;
      reset();
      if(listing){
        models=result?.models||[];
        select.replaceChildren(...models.map(m=>new Option(m.name+' · '+m.sizeMB+' MiB'+(m.ready?'':' · RAM कम'),m.name)));
        if(!models.length)select.add(new Option('स्थानीय मॉडल नहीं मिला',''));
        $('[data-memory]').textContent=result?.ok?result.freeMB+' MiB खाली / '+result.totalMB+' MiB RAM · केवल स्थानीय Ollama':'';
        if(result?.ok&&!models.some(m=>m.ready))status.textContent=models.length?'RAM खाली करके फिर जाँचें। योजना और ड्राफ़्ट अभी उपलब्ध हैं।':'समर्थित मॉडल नहीं मिला। योजना और ड्राफ़्ट बिना मॉडल के भी चलते हैं।';
      }else if(result?.ok){
        out.textContent=result.text;
        out.hidden=false;
        status.textContent=result.engine+' · '+result.ms+' ms'+(result.first?' · पहला अंश '+result.first+' ms':'');
        out.scrollIntoView({block:'nearest'});
      }
      if(!result?.ok)status.textContent=result?.error||'स्थानीय सेवा उपलब्ध नहीं है।';
      controls();
    }
    $('[data-run]').onclick=()=>{
      if(!active()||busy)return;
      const model=models[select.selectedIndex];
      if(!input.value.trim()){status.textContent='पहले अपना काम लिखें।';input.focus();return;}
      void request({op:mode,text:input.value,...(mode==='ask'?{name:model?.name,digest:model?.digest}:{})});
    };
    $('[data-close]').onclick=close;
    $('[data-refresh]').onclick=()=>request({op:'list'});
    $('[data-stop]').onclick=()=>{stop();reset();status.textContent='रोक दिया गया।';};
    $('[data-clear]').onclick=()=>{stop();input.value='';reset();input.focus();};
    $('[data-sample]').onclick=()=>{input.value=sample[mode];reset();input.focus();};
    for(const b of modal.querySelectorAll('[data-mode]'))b.onclick=()=>choose(b.dataset.mode);
    select.onchange=()=>{reset();controls();};
    input.oninput=reset;
    modal.oncancel=e=>{e.preventDefault();close();};
    modal.addEventListener('keydown',e=>e.stopPropagation());
    for(const type of ['dragover','drop'])modal.addEventListener(type,e=>{e.preventDefault();e.stopPropagation();});
    document.body.append(modal);
    root.addEventListener('jasmine-reader-lock',close);
    root.addEventListener('pagehide',close);
    unsub=root.electronAPI.on?.('local-ai:stop',close);
    modal.showModal();
    timer=setInterval(()=>{if(!active())close();},150);
    choose('ask');
    void request({op:'list'});
  };
})(window);
