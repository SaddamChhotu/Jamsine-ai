'use strict';
(function(root) {
  root.openJasmineWorkflow = function({modal, goal, valid, request, back}) {
    const pane = document.createElement('section');
    pane.className = 'jflow';
    modal.append(pane);
    const title = modal.querySelector('h2');
    title.textContent = 'Workflow Builder';
    let state, busy = false, view = 0;
    const live = () => pane.isConnected && valid();
    function add(parent, tag, text='', cls='') {
      const el = document.createElement(tag);
      el.textContent = text;
      el.className = cls;
      parent.append(el);
      return el;
    }
    const bar = add(pane,'div','','jp-bar');
    const message = add(pane,'p','','jf-alert');
    message.setAttribute('role','status');
    const body = add(pane,'div');
    function button(parent,text,action,primary=false) {
      const b = add(parent,'button',text,primary ? 'jp-primary' : '');
      b.type='button';
      b.onclick = () => { if (!busy && b.isConnected && live()) action(); };
      return b;
    }
    button(bar,'‹ Task Planner',()=>{cancelGuide();pane.remove();title.textContent='Task Planner';back();});
    button(bar,'मेरे वर्कफ़्लो',()=>sync({op:'list'},home));
    function warn(text) {
      message.textContent=text;
      message.scrollIntoView({block:'nearest'});
    }
    let guideId=null;
    function cancelGuide() {
      const requestId=guideId;
      guideId=null;
      if (requestId) Promise.resolve(root.electronAPI.invoke('chat:send-text',
        {plannerGuide:'cancel',requestId})).catch(()=>{});
    }
    function reset() {
      cancelGuide();
      view++;
      body.replaceChildren();
      message.textContent='';
      modal.scrollTop=0;
    }
    async function sync(cmd,done) {
      if (!live() || busy) return;
      cancelGuide();
      busy=true;
      pane.setAttribute('aria-busy','true');
      let result;
      try { result=await request({...cmd,revision:state?.revision}); }
      catch { result=null; }
      busy=false;
      pane.removeAttribute('aria-busy');
      if (!live()) return;
      if (!result?.ok) {
        if (result?.code==='invalid') return warn('नाम अलग रखें और सभी चरण व प्रमाण जाँचें। फ़ाइल के लिए सिर्फ़ उसका नाम लिखें।');
        reset();
        warn(({context:'पहले साइडबार में यह चैट चुनें।',locked:'सुरक्षित स्टोरेज उपलब्ध नहीं है।',
          stale:'स्थिति बदल गई है। आगे बढ़ने से पहले मेरे वर्कफ़्लो फिर खोलें।'})[result?.code] ||
          'सेव की स्थिति की पुष्टि नहीं हुई। काम दोहराने से पहले मेरे वर्कफ़्लो फिर खोलें।');
        return;
      }
      state=result;
      done(state.flows.find(f=>f.id===state.selected));
    }
    const kinds={manual:'खुद पुष्टि करें', file:'फ़ाइल जाँचें', note:'स्थानीय नोट'};
    function home() {
      reset();
      add(body,'p','इस चैट के लिए इस PC पर सेव करें। ऐप खुद कोई संदेश नहीं भेजता या बाहरी काम नहीं चलाता।');
      const actions=add(body,'div','','jp-tabs');
      button(actions,'＋ नया वर्कफ़्लो',()=>edit(),true);
      if (goal.trim()) button(actions,'योजना से बनाएँ',()=>{
        try {
          const steps=root.JasminePlan.plan(goal).steps;
          if (steps.length>30 || steps.some(t=>t.length>240)) return warn('अधिकतम 30 चरण रखें। हर चरण 240 अक्षर तक हो सकता है।');
          edit({name:'',steps:steps.map(text=>({kind:'manual',text}))});
        } catch(e) { warn(e.message); }
      });
      if (!state.flows.length) add(body,'p','शुरू करने के लिए चरण जोड़ें या Task Planner में अपना काम लिखें।');
      for (const flow of state.flows) {
        const row=add(body,'div','','jf-row jp-bar');
        const info=add(row,'div');
        add(info,'h3',flow.name);
        const n=flow.run?.results.length || 0;
        add(info,'p',n+' / '+flow.steps.length+' पूरे'+(flow.run?.paused?' · रुका है':flow.run?.open?' · जाँच बाकी':''));
        button(row,!flow.run?'खोलें':n===flow.steps.length?'परिणाम देखें':'यहीं से जारी रखें',()=>detail(flow));
      }
    }
    function edit(source={name:'',steps:[{kind:'manual',text:''}]}) {
      reset();
      const draft=structuredClone(source);
      const name=add(body,'input');
      name.placeholder='वर्कफ़्लो का नाम';
      name.setAttribute('aria-label',name.placeholder);
      name.maxLength=80;
      name.value=draft.name;
      const stack=add(body,'div','','jf-stack');
      function draw(index) {
        stack.replaceChildren();
        draft.steps.forEach((step,i)=>{
          const card=add(stack,'div','','jf-row');
          const strip=add(card,'div','','jf-controls');
          add(strip,'strong',String(i+1).padStart(2,'0'));
          const type=add(strip,'select');
          type.setAttribute('aria-label','चरण का प्रकार '+(i+1));
          for (const [key,value] of Object.entries(kinds)) add(type,'option',value).value=key;
          type.value=step.kind;
          const input=add(card,'input');
          input.maxLength=240;
          input.value=step.text;
          input.setAttribute('aria-label','चरण '+(i+1));
          type.onchange=()=>{
            step.kind=type.value;
            input.placeholder=({manual:'जैसे भेजे गए संदेश की पुष्टि करें',file:'फ़ाइल का सही नाम, जैसे report.pdf',note:'क्या दर्ज करना है?'})[step.kind];
          };
          type.onchange();
          input.oninput=()=>{step.text=input.value;};
          for (const [label,delta] of [['↑',-1],['↓',1],['हटाएँ',0]]) {
            const b=button(strip,label,()=>{
              draft.steps.splice(i,1);
              if (delta) draft.steps.splice(i+delta,0,step);
              draw(Math.min(i+delta,draft.steps.length-1));
            });
            b.disabled=delta ? !draft.steps[i+delta] : draft.steps.length===1;
            b.setAttribute('aria-label',({ '↑':'ऊपर','↓':'नीचे','हटाएँ':'हटाएँ'})[label]+' · '+(i+1));
          }
        });
        if (index!=null) stack.children[index].querySelector('input').focus();
      }
      draw();
      const foot=add(body,'div','','jp-bar');
      button(foot,'＋ चरण जोड़ें',()=>{
        if(draft.steps.length>=30) return warn('अधिकतम 30 चरण रखें।');
        draft.steps.push({kind:'manual',text:''}); draw(draft.steps.length-1);
      });
      button(foot,'सेव करें',()=>{
        if(!name.value.trim() || draft.steps.some(s=>!s.text.trim())) return warn('नाम और सभी चरण भरें।');
        sync({op:'save',id:draft.id,name:name.value,steps:draft.steps},detail);
      },true);
      name.focus();
    }
    function detail(flow,justStarted=false) {
      reset();
      const {run,steps,id}=flow;
      const index=run?.results.length || 0;
      const head=add(body,'div','','jp-bar');
      add(head,'strong',flow.name);
      add(head,'span',(run?'रन '+run.number+' · ':'')+index+' / '+steps.length+' पूरे');
      const meter=add(body,'progress');
      meter.max=steps.length;
      meter.value=index;
      meter.setAttribute('aria-label','पूरे चरण');
      if (!run) {
        button(head,'संपादित करें',()=>edit(flow));
        button(head,'शुरू करें',()=>sync({op:'start',id},detail),true);
      } else if (index===steps.length) {
        button(head,'नया रन',()=>{
          reset();
          add(body,'h3',flow.name);
          add(body,'p','सभी चरण पूरे हैं। नया रन पहले चरण से शुरू होगा और इस रन के नोट व प्रमाण बदल देगा।');
          button(body,'वापस',()=>detail(flow));
          button(body,'पहले चरण से नया रन बनाएँ',()=>sync({op:'start',id,repeat:run.id},detail),true);
        });
      }
      const stack=add(body,'div','','jf-stack');
      steps.forEach((step,i)=>{
        const active=run && i===index;
        const result=run?.results[i];
        const row=add(stack,'div','','jf-row'+(active?' jf-current':result?' jf-done':''));
        add(row,'small',(result?'✓ ':'')+(i+1)+'  /  '+kinds[step.kind]);
        add(row,'h3',step.text);
        if (result) add(row,'p',result.proof+' · '+new Date(result.at).toLocaleString());
        if (!active) return;
        const token={id,run:run.id,index};
        if (run.paused) {
          add(row,'p','काम रुका है। पूरे चरण सुरक्षित हैं। बाकी निर्देश बदल सकते हैं।','jf-alert');
          const remaining=steps.slice(index).map((s,j)=>{
            const input=add(row,'input');
            input.maxLength=240;
            input.value=s.text;
            input.setAttribute('aria-label','बाकी चरण '+(index+j+1));
            return input;
          });
          const label=add(row,'label');
          const checked=add(label,'input');
          checked.type='checkbox';
          label.append(run.open?' मैंने पिछला परिणाम जाँचा है। केवल अधूरा काम बाकी रखा है।':
            ' मैंने बाकी निर्देश जाँच लिए हैं।');
          for(const input of remaining) input.oninput=()=>{checked.checked=false;};
          button(row,'बदलाव सेव करके जारी रखें',()=>{
            if(!checked.checked) return warn('पहले पिछला परिणाम और बाकी निर्देश जाँचें।');
            const updated=steps.map((s,i)=>i<index?s:{...s,text:remaining[i-index].value});
            sync({...token,op:'resume',steps:updated,reviewed:true,reconciled:run.open},detail);
          },true);
          return;
        }
        button(row,'रोकें और बदलें',()=>sync({...token,op:'pause'},detail));
        if (!run.open) {
          button(row,'चरण शुरू करें',()=>sync({...token,op:'begin'},f=>detail(f,true)),true);
          return;
        }
        add(row,'p',justStarted?'यह चरण सेव है। पहले नतीजा जाँचें।':
          'पिछला चरण खुला रह गया था। पहले जाँचें कि काम हो चुका है या नहीं। केवल बाकी काम करें।','jf-alert');
        if (step.kind==='manual' && /^\/guide\s+"[^"]{1,160}"\s+"[^"]{1,160}"$/i.test(step.text)) {
          const show=button(row,'लक्ष्य फिर जाँचें और दिखाएँ',async()=>{
            if(guideId) return;
            const requestId='plan-'+root.crypto.randomUUID(), stamp=view;
            guideId=requestId;
            show.disabled=true;
            let reply;
            try {
              reply=await root.electronAPI.invoke('chat:send-text',
                {plannerGuide:'show',requestId,prompt:step.text,guideManual:true});
            } catch {}
            if(!live() || guideId!==requestId || stamp!==view) return;
            guideId=null;
            show.disabled=false;
            warn(reply?.ok && reply.localOnly && reply.guideShown===true ?
              'संकेत दिखाया। नतीजा जाँचें और नीचे दर्ज करें।' :
              'संकेत की पुष्टि नहीं हुई। लक्ष्य और विंडो जाँचें। चरण खुला है।');
          });
        }
        const confirm=data=>sync({...token,op:'confirm',checked:true,...data},detail);
        if (step.kind==='file') {
          const picker=add(row,'input');
          picker.type='file';
          picker.hidden=true;
          button(row,'फ़ाइल चुनकर पुष्टि करें',()=>picker.click(),true);
          picker.onchange=async()=>{
            const stamp=view, file=picker.files[0];
            picker.value='';
            if (!file) return;
            let readable=false;
            try { readable=file.size>0 && (await file.slice(0,1).arrayBuffer()).byteLength===1; } catch {}
            if (stamp!==view || !live()) return;
            if (!readable || file.name!==step.text) return warn('सही नाम वाली भरी और पढ़ने योग्य फ़ाइल चुनें।');
            confirm({file:{name:file.name,size:file.size,readable}});
          };
        } else {
          const note=add(row,'textarea');
          note.rows=2;
          note.maxLength=500;
          note.placeholder=step.kind==='note'?'नोट इस रन में सेव होगा':'क्या जाँच लिया है? जैसे Sent में एक संदेश मिला';
          note.setAttribute('aria-label',note.placeholder);
          button(row,step.kind==='note'?'नोट सेव करें':'मैंने जाँचा · पूरा हुआ',()=>{
            if (!note.value.trim()) return warn('पहले नतीजा दर्ज करें।');
            confirm({proof:note.value});
          },true);
        }
      });
      stack.querySelector('.jf-current')?.scrollIntoView({block:'nearest'});
    }
    sync({op:'list'},home);
    return cancelGuide;
  };
})(window);
