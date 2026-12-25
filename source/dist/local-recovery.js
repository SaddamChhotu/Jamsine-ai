'use strict';
(function (root) {
  const quick=typeof module!=='undefined' && module.exports ? require('./quick-replies') : root.JasmineQuick;
  // Shared by the desktop composer, offline panel and authenticated mobile bridge.
  function localReply(input, date = new Date()) {
    if(String(input||'').trim().startsWith('/'))return quick?.(String(input).trim().toLowerCase())??null;
    const text = String(input || '').normalize('NFKC').trim().toLowerCase().replace(/[?।!]+$/, '').trim();
    if (/^(?:hi|hey|hello|namaste|हैलो|नमस्ते|हाय)(?: jasmine| जासमीन)?$/.test(text))
      return 'नमस्ते! मैं लोकल मोड में हूँ। समय, तारीख या छोटा हिसाब पूछ सकते हैं।';
    if (/^(?:time(?: now)?|what(?:'s| is) the time|what time is it|time (?:batao|kya hai)|kitne baje (?:hai|hain)|समय(?: बताओ| क्या है)?|कितने बजे हैं)$/.test(text))
      return date.toLocaleTimeString('hi-IN',{hour:'2-digit',minute:'2-digit'});
    if (/^(?:date|today(?:'s date)?|date batao|aaj ki (?:date|tarikh)(?: kya hai)?|तारीख|आज की तारीख(?: क्या है)?|आज कौन सा दिन है)$/.test(text))
      return date.toLocaleDateString('hi-IN',{weekday:'long',year:'numeric',month:'long',day:'numeric'});
    const match = text.match(/^(?:calculate\s+|हिसाब\s+)?(-?\d{1,10}(?:\.\d{1,6})?)\s*([+*x×/÷%-])\s*(-?\d{1,10}(?:\.\d{1,6})?)$/);
    if (match) {
      const [,left,op,right]=match,a=Number(left),b=Number(right);
      if (!b && '/÷%'.includes(op)) return 'शून्य से भाग नहीं कर सकते।';
      const result=op==='+'?a+b:op==='-'?a-b:op==='%'?a%b:'/÷'.includes(op)?a/b:a*b;
      return Math.abs(result)>Number.MAX_SAFE_INTEGER?'यह संख्या बहुत बड़ी है।':String(Number.isSafeInteger(result) ? result : Number(result.toPrecision(15)));
    }
    return null;
  }
  function offlineText(text) {
    const answer=localReply(text);
    return answer?'[Local] '+answer:'कनेक्शन उपलब्ध नहीं है। समय, तारीख या 12 + 5 जैसे सवाल पूछ सकते हैं। कोई कमांड नहीं चलाई गई।';
  }
  // Recover only unexpected hardware loss. MediaStreamTrack.stop() does not emit 'ended'.
  // Never switch microphones, reopen a muted track, or revive an obsolete session.
  function watchMic(stream, active, install, deps={}) {
    const track=stream?.getAudioTracks?.()[0];
    if(!track || !track.addEventListener) return;
    const original=track.getSettings?.() || {};
    const devices=deps.devices||root.navigator?.mediaDevices;
    const permitted=deps.permitted || (async()=> {
      const status=await root.navigator.permissions.query({name:'microphone'});
      return status.state==='granted' && (await root.electronAPI?.invoke('recovery:allowed'))===true;
    });
    const wait=deps.wait || (ms=>new Promise(resolve=>setTimeout(resolve,ms)));
    const valid=()=>track.enabled && active() && stream.getAudioTracks()[0]===track;
    track.addEventListener('ended',async()=>{
      if(!original.deviceId || !devices || !valid()) return;
      for(const delay of [600,1800,5000,12000]) {
        let next;
        try {
          await wait(delay);
          if(!valid() || !await permitted()) return;
          const found=(await devices.enumerateDevices()).find(d=>d.kind==='audioinput' &&
            d.deviceId===original.deviceId && (!original.groupId||d.groupId===original.groupId));
          if(!found)continue;
          if(!valid()||(['communications','default'].includes(original.deviceId)&&!original.groupId))return;
          next=await devices.getUserMedia({audio:{...track.getConstraints?.(),deviceId:{exact:original.deviceId}},video:false});
          const replacement=next.getAudioTracks()[0];
          const selected=replacement.getSettings();
          if(!valid() || !await permitted() || !valid() || selected.deviceId!==original.deviceId ||
            (original.groupId && selected.groupId!==original.groupId)) return;
          replacement.enabled=false;
          const done=await install(track,replacement);
          if(!done || !active() || !track.enabled)return;
          replacement.enabled=true;
          next=null;
          watchMic(stream,active,install,deps);
          return;
        } catch(err) {
          if (['NotAllowedError','SecurityError'].includes(err?.name)) return;
        } finally {next?.getTracks().forEach(t=>t.stop());}
      }
    },{once:true});
  }
  function classic(stream,ctx,source,analyser,processor,active) {
    let current=source;
    watchMic(stream,()=>ctx.state!=='closed' && active(),(old,track)=>{
      const node=ctx.createMediaStreamSource(new MediaStream([track]));
      try { node.connect(analyser); node.connect(processor); }
      catch(e){node.disconnect();throw e;}
      current.disconnect();current=node;
      stream.removeTrack(old);stream.addTrack(track);
      return true;
    });
  }
  function beta(transport,enabled,onTrack) {
    const stream=transport.mic;
    const active=()=>transport.mic===stream && !transport.externalMic && enabled() &&
      !!transport.pc && !['closed','failed'].includes(transport.pc.connectionState);
    watchMic(stream,active,async(old,track)=>{
      const sender=transport.pc.getSenders().find(s=>s.track===old);
      if(!sender)return false;
      await sender.replaceTrack(track);
      if(!active())return false;
      stream.removeTrack(old);stream.addTrack(track);
      try {onTrack(track);}catch{}
      return true;
    });
  }
  // Offline text goes through the active conversation without starting voice or invoking a tool.
  function compose(text,setMessages) {
    if (!text || (root.navigator?.onLine!==false && !quick?.(String(text).trim().toLowerCase()))) return false;
    const now=Date.now(),id='local-'+root.crypto.randomUUID();
    const answer=offlineText(text);
    setMessages(previous=>[...previous,
      {id:id+'-u',role:'user',text,content:text,timestamp:now},
      {id:id+'-a',role:'assistant',text:answer,content:answer,timestamp:now+1,source:'offline'}]);
    return true;
  }
  const api=Object.freeze({localReply,offlineText,watchMic,classic,beta,compose});
  if(typeof module!=='undefined' && module.exports)module.exports=api;
  else root.JasmineLocal=api;
})(globalThis);
