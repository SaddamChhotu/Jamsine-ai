'use strict';
(function(root) {
  const labels={jasmine:'Jasmine AI · पढ़ने की सेटिंग',notepad:'Notepad',paint:'Paint',calculator:'Calculator'};
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function describe(app,v) {
    if(app==='jasmine') return v[0]+' px · '+(v[1]?'Wide':'Normal')+' · '+(v[2]?'Compact':'Regular');
    return v[2]+' × '+v[3]+' px  ·  X '+v[0]+'  Y '+v[1];
  }
  root.openJasmineRecorder=function({modal,valid,request,back,display}) {
    const title=modal.querySelector('h2');
    title.textContent='Automation Recorder';
    const pane=document.createElement('section');
    pane.className='jrec';
    modal.append(pane);
    const owner=crypto.randomUUID();
    function add(parent,tag,text='',cls='') {
      const el=document.createElement(tag);
      el.textContent=text;
      el.className=cls;
      parent.append(el);
      return el;
    }
    const header=add(pane,'div','','jp-bar');
    const status=add(header,'span','','jr-status');
    status.setAttribute('role','status');
    const notice=add(pane,'p','','jr-notice');
    notice.setAttribute('role','alert');
    const body=add(pane,'div');
    let active=null, busy=false, epoch=0, timer, closed=false, stopPending=false;
    const live=()=>!closed && pane.isConnected && valid();
    const screen=()=>[innerWidth,innerHeight,Math.round(devicePixelRatio*100)];
    function button(parent,label,fn,cls='') {
      const b=add(parent,'button',label,cls);
      b.type='button';
      b.onclick=()=>{if(live() && b.isConnected && (!busy || cls==='jr-exit')) fn();};
      return b;
    }
    function cancel() {
      epoch++;
      stopPending=false;
      busy=false;
      active=null;
      clearInterval(timer);
      void request({op:'cancel',owner}).catch(()=>{});
    }
    function dispose() {
      if(closed) return;
      closed=true;
      cancel();
      root.removeEventListener('blur',blur);
      root.removeEventListener('pagehide',dispose);
      document.removeEventListener('focusin',sensitive,true);
    }
    button(header,'‹ Task Planner',()=>{
      dispose();pane.remove();title.textContent='Task Planner';back();
    },'jr-exit');
    function fail(text) {
      cancel();
      status.textContent='रुका हुआ';
      notice.textContent=text;
      body.replaceChildren();
      button(body,'फिर से खोलें',list);
      modal.scrollTop=0;
    }
    function blur() {
      if(active?.app==='jasmine' && active.mode!=='review') fail('दूसरी विंडो खुली। सुरक्षा के लिए रिकॉर्डर रुका।');
    }
    function sensitive(event) {
      if(active && event.target.closest?.('input[type=password],[autocomplete=one-time-code],[data-private]'))
        fail('निजी इनपुट पर रिकॉर्डिंग रोक दी गई।');
    }
    root.addEventListener('blur',blur);
    root.addEventListener('pagehide',dispose);
    document.addEventListener('focusin',sensitive,true);

    async function call(cmd,done) {
      if(!live() || busy) return;
      busy=true;
      const stamp=epoch, start=display.get(), size=screen();
      let result;
      try {
        result=await request({token:active?.token,owner,...cmd,screen:size,value:start});
      } catch {}
      if(stamp!==epoch || !live()) return;
      busy=false;
      if(!result?.ok) {
        const why=cmd.op==='preview' || cmd.op==='step'
          ? 'शुरुआती स्थिति, स्क्रीन या विंडो जाँचें। आगे कोई चरण नहीं चलेगा।'
          : cmd.op==='save' || cmd.op==='list' ? 'सुरक्षित सूची उपलब्ध नहीं है या भर गई है। दोबारा खोलकर जाँचें।'
          : 'केवल एक समर्थित विंडो सामान्य आकार में रखें। निजी फ़ील्ड, दूसरी विंडो या बदली स्थिति पर रिकॉर्डिंग रुकती है।';
        return fail(why);
      }
      if(result.app==='jasmine' && result.mode!=='review') {
        if(!document.hasFocus() || !same(size,screen()) || !same(start,display.get()))
          return fail('स्क्रीन या सेटिंग बदल गई है। आगे के चरण रुक गए।');
        if(['change','step'].includes(cmd.op)) {
          display.apply(result.current);
          if(!same(result.current,display.get())) return fail('सेटिंग की पुष्टि नहीं हुई।');
        }
      }
      done(result);
      if(stopPending && active?.mode==='record') body.querySelector('[data-stop]')?.onclick();
    }
    function reset(text) {
      status.textContent=text;
      notice.textContent='';
      body.replaceChildren();
      modal.scrollTop=0;
    }
    function list(text='') {
      call({op:'list'},data=>home(data,text));
    }
    function renderList(parent,item,count=0) {
      const out=add(parent,'div','','jr-list');
      add(out,'div','शुरुआत  ·  '+describe(item.app,item.start),'jr-start');
      item.steps.forEach((step,i)=>{
        const row=add(out,'div','',i<count?'jr-done':'');
        add(row,'b',i<count?'✓':String(i+1).padStart(2,'0'));
        add(row,'span',describe(item.app,step));
      });
      return out;
    }
    function home(data,text='') {
      clearInterval(timer);
      active=null;
      reset('इस चैट में · '+data.items.length+' / 40');
      notice.textContent=text;
      const select=add(body,'select');
      select.setAttribute('aria-label','ऐप चुनें');
      for(const [k,name] of Object.entries(labels)) add(select,'option',name).value=k;
      const info=add(body,'p');
      select.onchange=()=>{
        info.textContent=select.value==='jasmine'
          ? 'रिकॉर्डिंग के दौरान यहाँ चुनी गई पढ़ने की सेटिंग तुरंत लागू होगी। केवल आकार, चौड़ाई और घनत्व सेव होंगे।'
          : 'इस ऐप की एक सामान्य विंडो खोलें। रिकॉर्डिंग शुरू करके उस विंडो को खिसकाएँ या उसका आकार बदलें। हर बदलाव के बाद एक सेकंड रुकें। वापस यहाँ आकर रोकें।';
      };
      select.onchange();
      button(body,'● रिकॉर्डिंग शुरू करें',()=>{
        notice.textContent='चुनी हुई ऐप की जाँच चल रही है…';
        call({op:'record',app:select.value},record);
      },'jp-primary').disabled=data.items.length>=40;
      add(body,'p','कोई स्क्रीनशॉट, टाइप किया टेक्स्ट या माउस क्लिक सेव नहीं होगा। अधिकतम 20 चरण और 3 मिनट। Esc से बाहर निकलें।');
      add(body,'h3','सेव की गई रिकॉर्डिंग');
      if(!data.items.length) add(body,'p','रोकने के बाद सूची जाँचकर सेव करें।');
      for(const item of data.items) {
        const row=add(body,'div','','jr-card jp-bar');
        const group=add(row,'div');
        add(group,'h3',labels[item.app]);
        add(group,'p',new Date(item.time).toLocaleString()+'  ·  '+item.steps.length+' चरण');
        button(row,'सूची देखें',()=>review(item,false));
      }
    }
    function review(item,draft) {
      clearInterval(timer);
      reset(draft?'रिकॉर्डिंग बंद · जाँचें':'दोहराने से पहले जाँचें');
      add(body,'h3',labels[item.app]);
      renderList(body,item);
      if(!draft) add(body,'p','वही शुरुआती स्थिति रखें। स्क्रीन '+item.screen[item.app==='jasmine'?0:2]+' × '+item.screen[item.app==='jasmine'?1:3]+'। हर चरण आपकी अलग पुष्टि पर चलेगा।');
      if(!draft && item.app==='jasmine' && !same(display.get(),item.start) && same(item.screen,screen())) {
        button(body,'शुरुआती सेटिंग लगाएँ',()=>{
          if(!document.hasFocus() || !same(item.screen,screen())) return fail('स्क्रीन का आकार बदल गया है।');
          display.apply(item.start);
          review(item,false);
        });
      }
      const actions=add(body,'div','','jp-bar');
      button(actions,draft?'बिना सेव लौटें':'वापस',()=>{cancel();list();});
      if(draft) button(actions,'सूची मंज़ूर करके सेव करें',()=>call({op:'save',approved:true},data=>home(data,'रिकॉर्डिंग सेव हो गई।')),'jp-primary');
      else button(actions,'शुरुआती स्थिति जाँचें',()=>call({op:'preview',id:item.id},replay),'jp-primary');
    }
    function record(item) {
      active=item;
      reset('● रिकॉर्डिंग · '+labels[item.app]);
      const actions=add(body,'div','','jp-bar');
      const count=add(actions,'strong','0 / 20');
      const stop=button(actions,'■ रोकें और देखें',stopNow);
      function stopNow() {
        if(!live() || active?.mode!=='record') return;
        clearInterval(timer);
        stopPending=true;
        stop.disabled=true;
        if(!busy) call({op:'stop'},s=>{stopPending=false;active=s;review(s,true);});
      }
      stop.dataset.stop='';
      stop.onclick=stopNow;
      stop.disabled=true;
      let choices;
      if(item.app==='jasmine') {
        choices=add(body,'div','','jr-options');
        for(const n of [15,17,19,21]) button(choices,n+' px',()=>change([n,...active.current.slice(1)]));
        button(choices,'Wide',()=>change([active.current[0],1-active.current[1],active.current[2]]));
        button(choices,'Compact',()=>change([active.current[0],active.current[1],1-active.current[2]]));
      } else add(body,'p','चुनी विंडो में बदलाव करें और एक सेकंड रुकें। केवल आकार और जगह रिकॉर्ड होंगे। किसी तीसरी विंडो पर स्विच न करें।');
      const log=add(body,'div');
      function update(s) {
        active=s;
        count.textContent=s.steps.length+' / 20';
        stop.disabled=!s.steps.length;
        if(choices) Array.from(choices.children).forEach((b,i)=>{
          b.setAttribute('aria-pressed',String(i<4?s.current[0]===[15,17,19,21][i]:!!s.current[i-3]));
          b.disabled=s.steps.length===20;
        });
        log.replaceChildren();
        const entries=renderList(log,s,s.steps.length);
        entries.scrollTop=entries.scrollHeight;
      }
      function change(next) {
        if(!same(next,active.current)) call({op:'change',index:active.steps.length,next},update);
      }
      update(item);
      timer=setInterval(()=>{
        if(busy || active?.mode!=='record') return;
        call({op:'tick'},s=>{if(s.steps.length!==active.steps.length)update(s);});
      },400);
    }
    function replay(item) {
      active=item;
      reset('रीप्ले · '+item.index+' / '+item.steps.length);
      add(body,'h3',labels[item.app]);
      const rows=renderList(body,item,item.index);
      if(item.done) {
        active=null;
        add(body,'strong','सभी चरण पूरे हुए।');
        button(body,'वापस',()=>list());
        return;
      }
      rows.children[item.index+1].classList.add('jr-next');
      rows.scrollTop=rows.children[item.index+1].offsetTop-rows.offsetTop-35;
      add(body,'p','अगला बदलाव · '+describe(item.app,item.steps[item.index]));
      const actions=add(body,'div','','jp-bar');
      button(actions,'रोकें',()=>{cancel();list();},'jr-exit');
      button(actions,'चरण '+(item.index+1)+' लागू करें',()=>{
        call({op:'step',index:item.index,approved:true},replay);
      },'jp-primary');
    }
    list();
    return dispose;
  };
})(window);
