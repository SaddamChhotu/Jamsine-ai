'use strict';
(function (root) {
  const planner = root.JasminePlan;
  // Planner evidence stays in memory. Only explicitly saved workflows persist.
  root.openJasminePlanner = function ({snapshot, trigger, readVersion, display}) {
    const start = snapshot();
    if (!start?.chatId || start.locked || document.querySelector('dialog.jplan')) return;
    const modal = document.createElement('dialog');
    modal.className = 'jplan';
    modal.setAttribute('aria-labelledby','jp-title');
    modal.innerHTML = '<header><div><small>JASMINE  /  LOCAL</small><h2 id="jp-title">Task Planner</h2></div>'+
      '<button type="button" aria-label="Close planner" data-close>×</button></header>'+
      '<section><label for="jp-goal">काम या दावा</label>'+
      '<textarea id="jp-goal" rows="2" maxlength="4000" placeholder="जैसे 10 फ़ाइलें बनाओ फिर सूची जाँचो"></textarea>'+
      '<div class="jp-bar"><button type="button" data-recorder>● Recorder</button><button type="button" data-workflow>Workflow Builder</button><button type="button" data-sample>उदाहरण</button><button type="button" class="jp-primary" data-plan>योजना बनाएँ</button></div>'+
      '<div data-stage hidden><div class="jp-columns"><div><h3>काम के चरण</h3><ol data-steps></ol>'+
      '<div data-follow><button type="button" data-point hidden>यह चरण दिखाएँ</button><p data-feedback role="status"></p><p data-position aria-live="polite"></p>'+
      '<div class="jp-bar"><button type="button" data-prev>पिछला</button><button type="button" data-pause>रोकें</button>'+
      '<button type="button" class="jp-primary" data-next>चरण पूरा</button></div>'+
      '<p>आपकी प्रगति इस विंडो तक रहेगी। यह परिणाम का प्रमाण नहीं है।</p></div>'+
      '<p>यह योजना है। कोई कदम अपने आप नहीं चलेगा।</p></div>'+
      '<div><h3>नतीजे जाँचें</h3>'+
      '<div role="group" aria-label="Evidence type" class="jp-tabs"><button data-mode="files">फ़ाइलें</button><button data-mode="list">सूची</button><button data-mode="fact">दावा</button></div>'+
      '<div data-names><label for="jp-names">अपेक्षित नाम · एक प्रति पंक्ति</label>'+
      '<textarea id="jp-names" rows="3" placeholder="वैकल्पिक"></textarea></div>'+
      '<div data-source="files"><input hidden type="file" multiple id="jp-files"><button data-pick>फ़ाइलें चुनें</button><p>फ़ाइलें इस PC पर रहेंगी। उनकी सामग्री चैट में नहीं जाएगी।</p></div>'+
      '<div data-source="list" hidden><label for="jp-list">मिली सूची · एक प्रति पंक्ति</label>'+
      '<textarea id="jp-list" rows="3"></textarea><button data-list>सूची मिलाएँ</button></div>'+
      '<div data-source="fact" hidden><p>अभी चालू ऐप का संस्करण जाँचा जा सकता है। जैसे Version 3.20.0</p><button data-fact>दावा जाँचें</button><p>या कथन को अपने भरोसेमंद स्रोत की पूरी पंक्ति से मिलाएँ।</p><input type="file" hidden id="jp-source" accept=".txt,.md"><button data-reference>स्रोत चुनें · TXT / MD</button></div>'+
      '</div></div></div><div role="status" aria-live="polite" data-result></div></section>';
    const $ = selector => modal.querySelector(selector);
    const goal = $('#jp-goal'), names = $('#jp-names'), list = $('#jp-list'), picker = $('#jp-files');
    const result = $('[data-result]'), stage = $('[data-stage]');
    let current, generation=0, timer, disposeRecorder, disposeWorkflow, progress;
    let pending=null;
    const point=$('[data-point]'), feedback=$('[data-feedback]');
    const guideStep=()=>progress && !progress.paused && progress.steps[progress.done];
    const isGuide=s=>typeof s==='string' && /^\/guide\s+"[^"]{1,160}"\s+"[^"]{1,160}"$/i.test(s);
    function cancelPoint() {
      const requestId=pending;
      pending=null;
      point.disabled=false;
      if (requestId && progress) $('[data-next]').disabled=progress.paused || progress.done===progress.steps.length;
      feedback.textContent='';
      if (requestId) Promise.resolve(root.electronAPI?.invoke?.('chat:send-text',
        {plannerGuide:'cancel',requestId})).catch(()=>{});
    }
    point.onclick=async()=>{
      const prompt=guideStep(), id=generation;
      if (pending || stage.hidden || !isGuide(prompt) || !valid(id)) return;
      const requestId='plan-'+root.crypto.randomUUID();
      pending=requestId;
      point.disabled=true;
      $('[data-next]').disabled=true;
      feedback.textContent='लक्ष्य जाँच रहे हैं। रोकने के लिए रोकें दबाएँ।';
      let answer;
      try {
        answer=await root.electronAPI.invoke('chat:send-text',
          {plannerGuide:'show',requestId,prompt,guideManual:true});
      } catch {}
      if (pending!==requestId || !valid(id) || guideStep()!==prompt) return;
      pending=null;
      point.disabled=false;
      follow(answer?.ok && answer.localOnly && answer.guideShown===true?'next':'pause');
      feedback.textContent=answer?.text || 'संकेत की पुष्टि नहीं हुई। लक्ष्य जाँचकर फिर कोशिश करें।';
    };
    function reset() {
      cancelPoint();
      generation++;
      modal.querySelectorAll('[data-check]').forEach(el=>el.remove());
      result.replaceChildren();
      picker.value='';
    }
    function dismiss() {
      progress=null;
      clearInterval(timer);
      disposeWorkflow?.();
      disposeRecorder?.();
      root.removeEventListener('jasmine-reader-lock', dismiss);
      reset();
      if (modal.open) modal.close();
      modal.remove();
      if (!snapshot()?.locked && trigger?.isConnected) trigger.focus({preventScroll:true});
    }
    function valid(id) {
      const now=snapshot();
      if (!now || now.locked || now.chatId!==start.chatId || now.projectId!==start.projectId) {
        dismiss();
        return false;
      }
      return modal.open && generation===id;
    }
    function add(el, tag, text) {
      const node=document.createElement(tag);
      node.textContent=text;
      el.append(node);
      return node;
    }
    function mode(value) {
      reset();
      for (const b of modal.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed',String(value===b.dataset.mode));
      for (const el of modal.querySelectorAll('[data-source]')) el.hidden=value!==el.dataset.source;
      $('[data-names]').hidden=value==='fact';
    }
    function render(kind,items) {
      result.replaceChildren();
      try {
        const report=planner.compare(current,names.value,{kind,items});
        modal.querySelectorAll('[data-check]').forEach(el=>el.remove());
        const labels=$('[data-steps]').children;
        report.stages.forEach((status,i)=>{add(labels[i],'p',status).dataset.check='';});
        add(result,'strong',report.summary);
        const progress=add(result,'progress','');
        progress.max=report.total;
        progress.value=report.matched;
        progress.setAttribute('aria-label',report.summary);
        for(const note of report.notes) add(result,'p',note);
        if (report.rows.length) {
          const rows=add(result,'ul','');
          for(const row of report.rows.slice().sort((a,b)=>Number(a.hit)-Number(b.hit))) {
            const li=add(rows,'li',(row.hit?'✓  ':'बाकी · ')+row.name);
            if(!row.hit) li.className='jp-missing';
          }
        }
      } catch (err) { result.textContent=err.message; }
      result.scrollIntoView({block:'nearest'});
    }
    function follow(action) {
      if (stage.hidden || !valid(generation)) return;
      cancelPoint();
      progress=planner.progress(current,progress,action);
      point.hidden=!isGuide(guideStep());
      const {done,steps,paused}=progress;
      const complete=done===steps.length;
      $('[data-follow]').hidden=current.steps.length<2;
      $('[data-next]').disabled=paused || complete;
      $('[data-prev]').disabled=paused || done===0;
      $('[data-pause]').textContent=paused?'जारी रखें':'रोकें';
      $('[data-position]').textContent=done+' / '+steps.length+' · '+(paused?
        'रुका है। ऊपर बदलाव करके योजना फिर बनाएँ या जारी रखें।':
        complete?'सभी चरण चिन्हित हैं। परिणाम जाँचें।':'अगला चरण '+(done+1));
      Array.from($('[data-steps]').children).forEach((li,i)=>{
        if (i===done && !paused) li.setAttribute('aria-current','step');
        else li.removeAttribute('aria-current');
        li.style.fontWeight=i===done && !paused?'700':'';
        li.firstChild.textContent=(i<done?'✓ ':i===done && !paused?'→ ':'')+steps[i];
      });
    }
    $('[data-pause]').onclick=()=>follow(progress?.paused?'resume':'pause');
    $('[data-prev]').onclick=()=>{if (!$('[data-prev]').disabled) follow('undo');};
    $('[data-next]').onclick=()=>{if (!$('[data-next]').disabled) follow('next');};
    function build() {
      if (!valid(generation)) return;
      reset();
      stage.hidden=true;
      try {
        current=planner.plan(goal.value);
        const steps=$('[data-steps]');
        steps.replaceChildren();
        for (const line of planner.describe(current)) add(steps,'li',line);
        names.value=current.names.join('\n');
        list.value='';
        stage.hidden=false;
        $('[data-follow]').hidden=current.steps.length<2;
        if (current.steps.length>1) follow('replan');
        else progress=null;
        mode(current.fileGoal || current.names.length ? 'files' : current.steps.length>1 || current.count ? 'list' : 'fact');
      } catch(err) { result.textContent=err.message; }
    }
    $('[data-recorder]').onclick=()=>{
      cancelPoint();
      const page=$('section');
      const id=++generation;
      if (!valid(id)) return;
      page.hidden=true;
      disposeRecorder=root.openJasmineRecorder({
        modal, display, valid:()=>valid(id),
        request:cmd=>root.electronAPI.invoke('computer:recorder',{...cmd,chatId:start.chatId}),
        back:()=>{page.hidden=false;$('[data-recorder]').focus();}
      });
    };
    $('[data-workflow]').onclick=()=>{
      cancelPoint();
      const page=$('section');
      const id=++generation;
      if (!valid(id)) return;
      page.hidden=true;
      disposeWorkflow=root.openJasmineWorkflow({
        modal, goal:goal.value, valid:()=>valid(id),
        request:cmd=>root.electronAPI.invoke('organization:workflow',{...cmd,chatId:start.chatId}),
        back:()=>{page.hidden=false;$('[data-workflow]').focus();}
      });
    };
    $('[data-close]').onclick=dismiss;
    modal.oncancel=ev=>{ev.preventDefault();dismiss();};
    modal.addEventListener('keydown',ev=>ev.stopPropagation());
    for (const type of ['dragover','drop']) modal.addEventListener(type,ev=>{ev.preventDefault();ev.stopPropagation();});
    goal.oninput=()=>{stage.hidden=true;reset();};
    names.oninput=list.oninput=reset;
    $('[data-sample]').onclick=()=>{progress=null;goal.value='10 फ़ाइलें बनाओ फिर सूची जाँचो';build();};
    $('[data-plan]').onclick=build;
    for (const b of modal.querySelectorAll('[data-mode]')) b.onclick=()=>mode(b.dataset.mode);
    $('[data-list]').onclick=()=>{
      try { render('list',planner.lines(list.value).map(name=>({name}))); }
      catch(err) { result.textContent=err.message; }
    };
    $('[data-fact]').onclick=async()=>{
      reset();
      const id=generation;
      let version='';
      try { version=await readVersion(); } catch {}
      if (valid(id)) result.textContent=planner.verifyFact(current.goal,version);
    };
    const source=$('#jp-source');
    $('[data-reference]').onclick=()=>{reset();source.click();};
    source.onchange=async()=>{
      const id=++generation, file=source.files?.[0];
      source.value='';
      if (!file) return;
      if (!/\.(txt|md)$/i.test(file.name) || file.size>1048576) {
        result.textContent='1 MB तक की UTF-8 TXT या MD फ़ाइल चुनें।';
        return;
      }
      try {
        const content=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
        if (valid(id)) result.textContent=planner.matchSource(current.goal,content);
      } catch {
        if (valid(id)) result.textContent='अपुष्ट · स्रोत पढ़ नहीं सके।';
      }
    };
    $('[data-pick]').onclick=()=>{reset();picker.click();};
    picker.onchange=async()=>{
      const id=++generation, files=Array.from(picker.files || []);
      picker.value='';
      if (!files.length || files.length>500) {
        result.textContent='1 से 500 फ़ाइलें चुनें।';
        return;
      }
      result.textContent='स्थानीय जाँच चल रही है…';
      const items=[];
      for(const file of files) {
        if (!valid(id)) return;
        let readable=false;
        try { readable=file.size>0 && (await file.slice(0,1).arrayBuffer()).byteLength===1; } catch {}
        items.push({name:file.name,readable});
      }
      if (valid(id)) render('files',items);
    };
    document.body.append(modal);
    root.addEventListener('jasmine-reader-lock',dismiss);
    timer=setInterval(()=>valid(generation),150);
    modal.showModal();
    goal.focus();
  };
})(window);
