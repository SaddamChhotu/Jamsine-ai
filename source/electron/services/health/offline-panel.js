'use strict';
(() => {
  const el=id=>document.getElementById(id);
  const field=el('request'), result=el('result'), note=el('voice-note');
  const speech=window.speechSynthesis;
  let reading=null;
  function clear(){
    if(reading) speech.cancel();
    reading=null;
    field.value=result.textContent=note.textContent='';
    el('listen').disabled=true;
  }
  function answer(){
    const text=field.value.trim();
    clear();
    if(!text)return;
    result.textContent=window.JasmineLocal.localReply(text)||'समय, तारीख या कोई सरल हिसाब पूछिए।';
    el('listen').disabled=false;
  }
  field.onkeydown=e=>{if(e.key==='Enter' && !e.isComposing)answer();};
  el('ask').onclick=answer;
  el('clear').onclick=clear;
  el('listen').onclick=()=>{
    const voice=speech?.getVoices().find(v=>v.localService && /^hi(-|$)/i.test(v.lang));
    if(!voice){note.textContent='A local Hindi voice is unavailable. The answer is shown above.';return;}
    if(reading)speech.cancel();
    const utterance=new SpeechSynthesisUtterance(result.textContent);
    reading=utterance;
    utterance.lang=voice.lang;
    utterance.voice=voice;
    utterance.onend=()=>{if(reading===utterance)reading=null;};
    utterance.onerror=()=>{
      if(reading===utterance){reading=null;note.textContent='Unable to play local audio.';}
    };
    note.textContent='';
    speech.speak(utterance);
  };
  window.addEventListener('pagehide',clear);
})();
