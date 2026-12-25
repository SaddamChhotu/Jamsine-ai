'use strict'
window.jasminePanel = R=>{
 const searchText=t=>String(t||'').normalize('NFC').trim().replace(/\s+/gu,' ').toLowerCase()
 const h=R.createElement, state=R.useState, effect=R.useEffect, ref=R.useRef
 const get=(k,f)=>{try{return JSON.parse(localStorage.getItem('js320.'+k))??f}catch{return f}}
 const set=(k,v)=>{try{localStorage.setItem('js320.'+k,JSON.stringify(v))}catch{}}
 const api=(...a)=>window.electronAPI?.invoke?.(...a)
 const mobile='jasmine-mobile-bridge',tabs=['Chats','Projects','World'],COLORS=['cyan','violet','amber','green','rose']
 const COLOR_HEX={cyan:'#56dbea',violet:'#b393ff',amber:'#ffc266',green:'#69e9a2',rose:'#f69dbf'}
 const btn=(txt,go,cls='',label=typeof txt==='string'?txt:'',props={})=>h('button',{type:'button',onClick:go,className:cls,title:label,'aria-label':label,...props},txt)
 const SVG_PATHS={
  Chats:'M4 4h16v13H9l-5 4z',
  Projects:'M2 6h8l2 2h10v12H2z',
  World:'M2 12h20M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20M12 2q-9 10 0 20 9-10 0-20',
  Search:'M17 17l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  Edit:'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
  Pin:'M12 17v5M9 10.8V5l-1-1h8l-1 1v5.8l2 2.2v1H7v-1z',
  Folder:'M3 7h7l2 2h9v10H3z',
  Archive:'M3 6h18v4H3zM5 10v9h14v-9M10 14h4',
  Trash:'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  Spark:'M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z',
  Clip:'M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 1 1-2.8-2.8l8.5-8.5',
  Tune:'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  Close:'M6 6l12 12M18 6L6 18',
  Plus:'M12 5v14M5 12h14'
 }
 const icon=(k,sz=15)=>h('svg',{key:k,viewBox:'0 0 24 24',width:sz,height:sz,fill:'none',stroke:'currentColor',strokeWidth:1.75,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:SVG_PATHS[k]||''}))
 const timeFormat=new Intl.DateTimeFormat([],{hour:'2-digit',minute:'2-digit'})
 const weekdayFormat=new Intl.DateTimeFormat([],{weekday:'short'})
 const shortDateFormat=new Intl.DateTimeFormat([],{month:'short',day:'numeric'})
 const yearDateFormat=new Intl.DateTimeFormat([],{month:'short',day:'numeric',year:'2-digit'})
 const fullDateFormat=new Intl.DateTimeFormat([],{month:'short',day:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'})
 function toMs(v){
  if(typeof v==='number')return Number.isFinite(v)&&v>0?v:0
  if(typeof v==='string'&&v.trim()){
   const num=Number(v);if(Number.isFinite(num)&&num>0)return num
   const n=Date.parse(v);return Number.isFinite(n)&&n>0?n:0
  }
  return 0
 }
 function chatStamp(c){
  let best=Math.max(toMs(c.updatedAt),toMs(c.timestamp))
  if(Array.isArray(c.messages)&&c.messages.length){
   for(let i=c.messages.length-1;i>=0;i--){
    const m=c.messages[i]
    if(!m||m.isHidden)continue
    const ts=toMs(m.timestamp)
    if(ts){if(ts>best)best=ts;break}
   }
  }
  return best
 }
 function chatTime(ms,todayMs,yesterdayMs,weekMs,curYear){
  if(!ms)return ''
  const d=new Date(ms)
  if(!Number.isFinite(d.getTime()))return ''
  if(ms>=todayMs)return timeFormat.format(d)
  if(ms>=yesterdayMs)return 'Yesterday'
  if(ms>=weekMs)return weekdayFormat.format(d)
  return d.getFullYear()===curYear?shortDateFormat.format(d):yearDateFormat.format(d)
 }
 function fullStamp(ms){
  if(!ms)return ''
  const d=new Date(ms)
  return Number.isFinite(d.getTime())?fullDateFormat.format(d):''
 }
 function fmtSize(bytes){
  const n=Number(bytes)||0
  if(n<1024)return n+' B'
  if(n<1024*1024)return Math.round(n/102.4)/10+' KB'
  return Math.round(n/(1024*102.4))/10+' MB'
 }
 function lastVisiblePreview(chat){
  if(!chat||!Array.isArray(chat.messages)||!chat.messages.length)return ''
  for(let i=chat.messages.length-1;i>=0;i--){
   const m=chat.messages[i]
   if(!m||m.isHidden)continue
   const raw=globalThis.JasmineChatWorkspace?.getMessageText?.(m)??(typeof m.text==='string'&&m.text.trim()?m.text:(typeof m.content==='string'?m.content:''))
   const cleaned=raw.replace(/^#{1,6}\s+/,'').replace(/\*\*/g,'').replace(/\s+/g,' ').trim()
   if(!cleaned||/^\[(SYSTEM_INIT_FETCH|JASMINE_AWARENESS|VISUAL HUB|SYSTEM)\b/i.test(cleaned))continue
   return cleaned.length>56?cleaned.slice(0,55)+'…':cleaned
  }
  return ''
 }
 function findMessageMatch(chat,needle){
  if(!needle||!Array.isArray(chat.messages)||!chat.messages.length)return ''
  for(let i=chat.messages.length-1;i>=0;i--){
   const m=chat.messages[i]
   if(!m||m.isHidden)continue
   const raw=globalThis.JasmineChatWorkspace?.getMessageText?.(m)??[m.text,m.content,...(Array.isArray(m.steps)?m.steps.filter(s=>s?.type==='response'&&!s.isHidden).map(s=>s.content):[])]
    .filter(s=>typeof s==='string'&&s.trim()).join(' ')
   if(!raw||/^\s*\[(SYSTEM_INIT_FETCH|JASMINE_AWARENESS|VISUAL HUB|SYSTEM)\b/i.test(raw))continue
   const norm=searchText(raw)
   const pos=norm.indexOf(needle)
   if(pos!==-1){
    const start=Math.max(0,pos-18)
    const slice=raw.replace(/\s+/g,' ').trim()
    const idx=slice.toLowerCase().indexOf(needle)
    const cutStart=idx>=0?Math.max(0,idx-18):start
    return (cutStart>0?'…':'')+slice.slice(cutStart,cutStart+68)+(cutStart+68<slice.length?'…':'')
   }
  }
  return ''
 }
 // Keep the scroll extent without rebuilding every previously visited chat.
 function Page({items,render,first}){
  const host=ref(),height=ref(null),focus=ref(false)
  const [visible,setVisible]=state(first||typeof IntersectionObserver==='undefined')
  R.useLayoutEffect(()=>{
   const el=host.current
   if(!el)return
   if(visible&&focus.current){focus.current=false;el.querySelector('button')?.focus()}
   if(typeof IntersectionObserver==='undefined')return
   const observer=new IntersectionObserver(([entry])=>{
    if(entry.isIntersecting)setVisible(true)
    else if(!el.contains(document.activeElement)){
     if(visible&&el.offsetHeight)height.current=el.offsetHeight
     setVisible(false)
    }
   },{root:el.closest('.jscroll'),rootMargin:'480px 0px'})
   observer.observe(el)
   return()=>observer.disconnect()
  },[visible,items.length])
  return h('div',{ref:host,style:{display:'flow-root',height:visible?undefined:height.current||items.length*38},
   tabIndex:visible?undefined:0,onFocus:()=>{if(!visible){focus.current=true;setVisible(true)}}},
   visible?items.map(render):null)
 }
 function Chunk({items,render}){
  if(items.length<=80)return h(R.Fragment,null,items.map(render))
  const pages=[]
  for(let i=0;i<items.length;i+=40)
   pages.push(h(Page,{items:items.slice(i,i+40),render,first:i===0,key:i}))
  return h(R.Fragment,null,pages)
 }
 function Panel(p){
  // Keep slots 0..11 identical in order for existing regression tests (phase4-existing.test.cjs).
  const [tab,T]=state(()=>get('tab','Chats')),[open,O]=state(()=>get('open',[])),[data,D]=state(null),[menu,M]=state(''),[archive,A]=state(false),[note,N]=state(''),[query,Q]=state(''),[term,F]=state(''),[form,B]=state(null),[drawer,U]=state(false),[small,S]=state(innerWidth<1280),[mini,H]=state(false)
  // Additional UI state strictly after slot 11:
  const [renaming,setRenaming]=state(null)
  const [confirmDel,setConfirmDel]=state('')
  const [moveSub,setMoveSub]=state('')
  const [projModal,setProjModal]=state(null)
  const [dayKey,setDayKey]=state(()=>new Date().toDateString())
  const [resumeOpen,setResumeOpen]=state(false)
  const [ctxOpen,setCtxOpen]=state(false)
  const [activeFileStatus,setActiveFileStatus]=state(null)
  const [mergeSub,setMergeSub]=state(null)
  const focusSearch=ref(false),input=ref(),root=ref(),trigger=ref(),working=ref(false),current=ref(p),seq=ref(0),lastErr=ref('')
  current.current=p
  const pendingDrawer=ref(null)
  effect(()=>{
   const pending=pendingDrawer.current
   if(p.locked||!small){pendingDrawer.current=null;return}
   if(!pending||p.active===pending.from)return
   pendingDrawer.current=null
   if(!pending.id||pending.id===p.active)close()
  },[p.active,p.locked,small])
  const collapsed=!small&&p.collapsed
  const read=async()=>{const token=++seq.current;try{const d=await api('organization:read');if(token===seq.current)D(d)}catch{if(token===seq.current)D({error:'ORGANIZATION'})}}
  effect(()=>{read();const off=window.electronAPI?.on?.('organization:changed',read);return()=>{seq.current++;off?.()}},[])
  effect(()=>{let a=setTimeout(()=>F(searchText(query)),150);return()=>clearTimeout(a)},[query])
  effect(()=>{const resize=()=>{S(innerWidth<1280);U(false)};window.addEventListener?.('resize',resize);return()=>window.removeEventListener?.('resize',resize)},[])
  effect(()=>{
   const syncDay=()=>{const next=new Date().toDateString();setDayKey(cur=>cur===next?cur:next)}
   const timer=typeof setInterval==='function'?setInterval(syncDay,60000):null
   const onVis=()=>{if(typeof document==='undefined'||document.visibilityState==='visible')syncDay()}
   document.addEventListener?.('visibilitychange',onVis)
   window.addEventListener?.('focus',syncDay)
   return()=>{if(timer)clearInterval(timer);document.removeEventListener?.('visibilitychange',onVis);window.removeEventListener?.('focus',syncDay)}
  },[])
  effect(()=>{set('tab',tab);set('open',open)},[open,tab])
  // Close open row popover when clicking outside
  effect(()=>{
   if(!menu)return
   const down=e=>{
    if(e.target?.closest?.('.jmenu-wrap'))return
    M('');setConfirmDel('');setMoveSub('');setMergeSub(null)
   }
   document.addEventListener?.('pointerdown',down,true)
   return()=>document.removeEventListener?.('pointerdown',down,true)
  },[menu])
  R.useLayoutEffect(()=>{if(focusSearch.current&&input.current){input.current.focus();focusSearch.current=false}})
  R.useLayoutEffect(()=>{
   if(!menu)return
   const options=root.current?.querySelector?.('.joptions')
   options?.scrollIntoView?.({block:'nearest'})
  },[menu])
  function clearTransient(){M('');B(null);setRenaming(null);setConfirmDel('');setMoveSub('');setMergeSub(null)}
  function close(){pendingDrawer.current=null;U(false);clearTransient();setProjModal(m=>m?.busy?m:null);requestAnimationFrame(()=>trigger.current?.focus())}
  function view(t){T(t);clearTransient();A(false);Q('');F('');N('')}
  function show(t,search=false){
   if(small)U(true);else p.expand()
   view(t)
   focusSearch.current=search
   if(search&&input.current){input.current.focus();focusSearch.current=false}
   if(!search)requestAnimationFrame(()=>root.current?.querySelector('button')?.focus())
  }
  effect(()=>{
   const key=e=>{
    if(e.isComposing||e.target?.closest?.('[data-j-panel],[data-j-theme],[data-j-floating],[data-j-visual=expanded],dialog[open]'))return
    if(e.ctrlKey&&e.key.toLowerCase()==='k'&&!e.altKey){e.preventDefault();show('Chats',true)}
    if(menu&&['ArrowDown','ArrowUp','Home','End'].includes(e.key)&&e.target?.closest?.('.joptions,.jmore.open')){
     const items=[...root.current.querySelectorAll('.joptions button')].filter(n=>!n.disabled&&n.offsetWidth)
     if(items.length){
      e.preventDefault()
      const at=items.indexOf(e.target),last=items.length-1
      const next=e.key==='Home'?0:e.key==='End'?last:e.key==='ArrowDown'?(at+1)%items.length:at<=0?last:at-1
      items[next].focus()
     }
     return
    }
    if(e.key==='Escape'&&(projModal||drawer||root.current?.contains?.(document.activeElement))){
     e.stopPropagation()
     if(projModal){if(!projModal.busy)setProjModal(null)}
     else if(renaming)setRenaming(null)
     else if(form)B(null)
     else if(menu){root.current?.querySelector?.('.jmore.open')?.focus();M('');setConfirmDel('');setMoveSub('');setMergeSub(null)}
     else if(query){Q('');F('')}
     else if(archive)A(false)
     else if(drawer)close()
    }
    if(e.key==='Tab'&&drawer&&!projModal){
     const nodes=[...root.current.querySelectorAll('button,input,select,textarea')].filter(n=>n.offsetWidth&&!n.disabled)
     if(!nodes.length)return
     if(!root.current.contains(e.target)||e.target===nodes[e.shiftKey?0:nodes.length-1]){e.preventDefault();nodes[e.shiftKey?nodes.length-1:0].focus()}
    }
   }
   const miniOpen=()=>{H(true);show(tab==='Projects'?tab:'Chats')}
   const off=window.electronAPI?.on?.('organization:open',miniOpen)
   window.addEventListener?.('keydown',key,true)
   return()=>{off?.();window.removeEventListener?.('keydown',key,true)}
  },[small,drawer,query,form,menu,archive,tab,p.expand,projModal,renaming])

  const projects=data?.projects||[]
  const projectMap=R.useMemo(()=>new Map(projects.map(v=>[v.id,v])),[projects])
  const links=R.useMemo(()=>new Map((data?.links||[]).map(l=>[l.chatId,l])),[data])
  const activeRawChat=R.useMemo(()=>(p.chats||[]).find(c=>c&&c.id===p.active)||null,[p.chats,p.active])
  const activeProj=R.useMemo(()=>{const pid=p.active?links.get(p.active)?.projectId:null;return pid?projectMap.get(pid)||null:null},[p.active,links,projectMap])
  effect(()=>{
   if(p.locked){setResumeOpen(false);setCtxOpen(false);setActiveFileStatus(null);return}
   if(!activeProj?.id||!Array.isArray(activeProj.files)||!activeProj.files.length){setActiveFileStatus(null);return}
   let dead=false
   api('organization:read',{fileStatus:activeProj.id}).then(st=>{if(!dead&&Array.isArray(st))setActiveFileStatus(st)}).catch(()=>{if(!dead)setActiveFileStatus(null)})
   return()=>{dead=true}
  },[p.locked,activeProj?.id,activeProj?.files?.length,data?.revision])
  const ctxHelper=window.JasmineChatContext
  const whereLeftOff=R.useMemo(()=>ctxHelper?.buildWhereWeLeftOff?.(activeRawChat,{locked:!!p.locked})||null,[ctxHelper,activeRawChat,p.locked])
  const preSendCtx=R.useMemo(()=>ctxHelper?.buildPreSendContext?.({chat:activeRawChat,project:activeProj,fileStatus:activeFileStatus,locked:!!p.locked})||null,[ctxHelper,activeRawChat,activeProj,activeFileStatus,p.locked])
  const list=R.useMemo(()=>p.chats.filter(c=>c&&!(c._unsavedDraft&&(!Array.isArray(c.messages)||!c.messages.length))).map(c=>({
   id:c.id,
   raw:c,
   ms:chatStamp(c),
   timestamp:c.timestamp,
   label:String(c.title||'Untitled chat'),
   l:links.get(c.id)||{}
  })).sort((a,b)=>(b.ms||0)-(a.ms||0)),[p.chats,links])

  const matches=t=>!term||searchText(t).includes(term)
  const all=R.useMemo(()=>list.filter(c=>!!c.l.archivedAt===archive),[list,archive])
  const rows=R.useMemo(()=>{
   if(!term)return all
   const out=[]
   for(const c of all){
    if(matches(c.label)){out.push(c);continue}
    const snip=findMessageMatch(c.raw,term)
    if(snip)out.push({...c,matchSnippet:snip})
   }
   if(!archive){
    for(const c of list){
     if(!c.l.archivedAt)continue
     if(matches(c.label)){out.push({...c,archivedMatch:true});continue}
     const snip=findMessageMatch(c.raw,term)
     if(snip)out.push({...c,matchSnippet:snip,archivedMatch:true})
    }
   }
   return out
  },[all,list,archive,term])

  async function change(action,payload){
   if(working.current||!data||data.error)return null
   working.current=true;seq.current++
   try{
    const r=await api('organization:mutate',{expectedRevision:data.revision,action,payload})
    if(r?.error)throw Error(r.error)
    lastErr.current='';D(r);M('');B(null);setConfirmDel('');setMoveSub('');N('');return r
   }catch(e){
    const msg=String(e?.message||e||'')
    const friendly=msg.includes('DUPLICATE')?'Project name already exists':msg.includes('SAVE_FIRST')?'Waiting for chat save. Try again.':msg.includes('STALE')?'List changed. Please retry.':msg.includes('MAX_FILES')?'Maximum 15 files per project.':'Could not save. Check input or storage.'
    lastErr.current=friendly;N(friendly)
    read();return null
   }finally{working.current=false}
  }
  function guard(){
   const v=current.current
   if(!v||v.locked||!v.active||!data||data?.error==='HISTORY'){N('History not ready');return false}
   if(v.busy||v.draft){N(v.busy?'Finish voice or the current task first.':'Send or clear your draft first.');return false}
   return true
  }
  async function select(chat,projectId){
   // Avoid spawning duplicate empty "New Chat" entries when active chat is already an empty unprojected New Chat.
   if(!chat&&!projectId&&p.active&&p.active!==mobile){
    const activeRow=list.find(x=>x.id===p.active)
    const activeLink=links.get(p.active)
    const rawMsgs=activeRow?.raw?.messages
    if(activeRow&&Array.isArray(rawMsgs)&&rawMsgs.length===0&&!activeLink?.projectId&&!activeLink?.archivedAt&&/^(new chat|untitled)/i.test(activeRow.label)){
     M('');setConfirmDel('');setMoveSub('')
     if(small)close()
     p.reveal?.()
     return
    }
   }
   if(p.managed){
    if(!data||data.error==='HISTORY')return
    pendingDrawer.current=small?{from:p.active,id:chat?.id}:null
    if(chat)p.onSwitch(chat.id)
    else {p.onNew(undefined,projectId);if(projectId)O(old=>[...new Set([...old,projectId])])}
    M('');setConfirmDel('');setMoveSub('')
    if(chat?.id===p.active){if(small)close();p.reveal()}
    return
   }
   if(chat?.id!==p.active){
    if(!guard()||working.current)return
    working.current=true
    let idle=false
    try{idle=await api('organization:idle')}catch{}finally{working.current=false}
    if(idle!==true){N('Wait for the computer task to finish.');return}
    if(!guard()||current.current.active!==p.active)return
    if(chat){if(!current.current.chats.some(c=>c.id===chat.id))return;current.current.onSwitch(chat.id)}
    else if(projectId){
     const chatId=crypto.randomUUID?.()||'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,t=>{
      const v=crypto.getRandomValues(new Uint8Array(1))[0]&15
      return (t==='y'?(v&3)|8:v).toString(16)
     })
     if(!await change('reserve',{chatId,projectId}))return
     if(!guard()||p.active!==current.current.active){await api('organization:cancel',chatId).catch(()=>{});return}
     current.current.onNew(chatId);O(old=>[...new Set([...old,projectId])])
    }else current.current.onNew()
   }
   N('');M('');p.reveal();if(small)close()
  }
  async function submitChatRename(e){
   e?.preventDefault?.()
   if(!renaming)return
   const clean=String(renaming.title||'').trim()
   const targetId=renaming.id
   setRenaming(null)
   if(!clean)return
   if(typeof p.onRename==='function'){
    const ok=await p.onRename(targetId,clean)
    if(!ok)N('Could not rename chat. Finish active voice/task first.')
   }else{
    try{
     const res=await api('organization:rename-chat',{id:targetId,title:clean})
     if(!res?.ok)N('Could not rename chat right now.')
    }catch{N('Could not rename chat right now.')}
   }
  }
  function triggerDeleteChat(chatId){
   M('');setConfirmDel('');setMoveSub('');setMergeSub(null)
   if(typeof p.onDelete==='function')p.onDelete(chatId)
  }
  async function submitMergeChats(targetId,sourceIds){
   if(working.current)return
   working.current=true
   setMergeSub(m=>m?{...m,busy:true}:m)
   try{
    const res=await api('organization:merge-chats',{targetId,sourceIds})
    if(res?.retry){
     N('Finish active voice or task first, then retry merge.')
     setMergeSub(m=>m?{...m,busy:false}:m)
     return
    }
    if(!res?.ok)throw Error(res?.error||'Merge failed')
    clearTransient()
    N('Merged '+res.mergedCount+' chat'+(res.mergedCount===1?'':'s')+' safely ('+res.totalMessages+' messages).')
    read()
    p.reveal?.()
   }catch(err){
    N('Could not merge chats right now.')
    setMergeSub(m=>m?{...m,busy:false}:m)
   }finally{working.current=false}
  }
  function openCreateProject(){
   M('');B(null)
   const nextColor=COLORS[projects.length%COLORS.length]
   setProjModal({mode:'create',name:'',color:nextColor,description:'',instructions:'',files:[],busy:false,error:''})
  }
  async function updateFileStatus(id){
   try{
    const status=await api('organization:read',{fileStatus:id})
    if(Array.isArray(status))setProjModal(m=>m?.id===id?{...m,status}:m)
   }catch{}
  }
  function openEditProject(v){
   M('');B(null)
   setProjModal({
    mode:'edit',
    id:v.id,
    name:v.name||'',
    color:v.color||'cyan',
    description:v.description||'',
    instructions:v.instructions||'',
    files:Array.isArray(v.files)?v.files:[],
    busy:false,
    error:''
   })
   updateFileStatus(v.id)
  }
  async function saveProjectModal(e,stayOpen=false){
   e?.preventDefault?.()
   if(!projModal||projModal.busy)return
   const nm=String(projModal.name||'').trim()
   if(!nm){setProjModal(m=>m?{...m,error:'Project name is required.'}:m);return}
   setProjModal(m=>m?{...m,busy:true,error:''}:m)
   const action=projModal.mode==='edit'?'update':'create'
   const payload={
    ...(projModal.id?{projectId:projModal.id}:null),
    name:nm,
    color:projModal.color,
    description:projModal.description||'',
    instructions:projModal.instructions||''
   }
   const nextState=await change(action,payload)
   if(!nextState){
    setProjModal(m=>m?{...m,busy:false,error:lastErr.current||'Could not save project. Check name.'}:m)
    return
   }
   if(stayOpen){
    const savedProj=projModal.id
     ? nextState.projects.find(x=>x.id===projModal.id)
     : nextState.projects.find(x=>x.name.toLowerCase()===nm.toLowerCase())||nextState.projects.at(-1)
    if(savedProj){
     O(old=>[...new Set([...old,savedProj.id])])
     setProjModal({mode:'edit',id:savedProj.id,name:savedProj.name,color:savedProj.color,description:savedProj.description||'',instructions:savedProj.instructions||'',files:savedProj.files||[],busy:false,error:''})
     return
    }
   }
   if(action==='create'){
    const created=nextState.projects.find(x=>x.name.toLowerCase()===nm.toLowerCase())||nextState.projects.at(-1)
    if(created)O(old=>[...new Set([...old,created.id])])
   }
   setProjModal(null)
  }
  async function attachProjectFiles(){
   if(!projModal||!projModal.id||projModal.busy||!data||data.error)return
   setProjModal(m=>m?{...m,busy:true,error:''}:m)
   try{
    const res=await api('organization:pick-files',{projectId:projModal.id,expectedRevision:data.revision})
    if(res?.state){
     D(res.state)
     const updated=res.state.projects?.find(x=>x.id===projModal.id)
     setProjModal(m=>m?{...m,busy:false,files:updated?.files||m.files,error:res.skipped?res.skipped+' file(s) skipped. Check private paths, the 15 MB size and 15 file limits.':''}:m)
     updateFileStatus(projModal.id)
    }else setProjModal(m=>m?{...m,busy:false}:m)
   }catch(err){
    const msg=String(err?.message||err||'')
    setProjModal(m=>m?{...m,busy:false,error:msg.includes('MAX_FILES')?'Maximum 15 files per project.':msg.includes('BLOCKED_PATH')?'System/private paths cannot be attached.':'Could not attach file (max 15 MB each).'}:m)
    read()
   }
  }
  async function removeProjectFile(fileId){
   if(!projModal||!projModal.id||projModal.busy)return
   setProjModal(m=>m?{...m,busy:true,error:''}:m)
   const nextState=await change('removeFile',{projectId:projModal.id,fileId})
   if(nextState){
    const updated=nextState.projects?.find(x=>x.id===projModal.id)
    setProjModal(m=>m?{...m,busy:false,files:updated?.files||[]}:m)
     updateFileStatus(projModal.id)
   }else setProjModal(m=>m?{...m,busy:false,error:'Could not remove file.'}:m)
  }

  effect(()=>{current.current=p;return()=>{current.current=null}},[])

  const todayDate=new Date();todayDate.setHours(0,0,0,0)
  void dayKey
  const todayMs=todayDate.getTime()
  const yesterdayMs=todayMs-86400000
  const weekMs=todayMs-7*86400000
  const monthMs=todayMs-30*86400000
  const curYear=todayDate.getFullYear()

  const row=c=>{
   const isRenaming=renaming&&renaming.id===c.id
   const proj=c.l.projectId?projectMap.get(c.l.projectId):null
   const isMenuOpen=menu===c.id
   const timeLabel=chatTime(c.ms,todayMs,yesterdayMs,weekMs,curYear)
   const tip=fullStamp(c.ms)
   const preview=!c.matchSnippet?lastVisiblePreview(c.raw):''
   return h('div',{key:c.id,className:'jrow-block '+(isMenuOpen?'jmenu-open':'')},
    h('div',{className:'jrow '+(c.id===p.active?'chosen':'')},
     isRenaming
      ? h('form',{className:'jinline-edit',onSubmit:submitChatRename},
         h('input',{autoFocus:true,maxLength:120,value:renaming.title,onChange:e=>setRenaming({...renaming,title:e.target.value}),onKeyDown:e=>{if(e.key==='Escape'){e.stopPropagation();setRenaming(null)}},'aria-label':'Rename chat'}),
         h('button',{type:'submit',className:'jaccent jmini-btn'},'Save'),
         btn('×',()=>setRenaming(null),'jmini-btn','Cancel'))
      : btn([
         h('span',{key:1,className:'jlabel-wrap'},
          h('span',{key:'t',className:'jlabel-main'},
           proj&&tab!=='Projects'&&h('i',{key:'dot',className:'jdot',style:{background:COLOR_HEX[proj.color]||COLOR_HEX.cyan},title:'Project: '+proj.name}),
           c.l.pinnedAt&&h('span',{key:'pin',className:'jpin-mark',title:'Pinned'},'◆ '),
           (c.id===mobile?'Mobile · ':'')+c.label,
           c.archivedMatch&&h('span',{key:'arch',className:'jarch-tag'},'Archived')),
          c.matchSnippet
           ? h('em',{key:'sn',className:'jmatch-snippet'},c.matchSnippet)
           : preview&&h('span',{key:'pv',className:'jpreview'},preview)),
         timeLabel&&h('small',{key:2,title:tip||timeLabel},timeLabel)
        ],()=>select(c),'jtitle',c.label,{'aria-current':c.id===p.active}),
     !isRenaming&&c.id!==mobile&&!data?.error&&h('div',{className:'jmenu-wrap'},
      btn('⋯',()=>{M(isMenuOpen?'':c.id);setConfirmDel('');setMoveSub('');setMergeSub(null)},'jmore'+(isMenuOpen?' open':''),'Chat options',{'aria-expanded':isMenuOpen}))),
    isMenuOpen&&h('div',{className:'joptions jmenu-wrap',role:'group','aria-label':'Options'},
     confirmDel===c.id
      ? h('div',{className:'jconfirm-del'},
         h('span',null,'Delete this chat permanently?'),
         h('div',{className:'jconfirm-actions'},
          btn('Delete',()=>triggerDeleteChat(c.id),'jdanger','Confirm delete'),
          btn('Cancel',()=>setConfirmDel(''),'','Cancel')))
      : mergeSub&&mergeSub.chatId===c.id&&mergeSub.confirm
      ? h('div',{className:'jconfirm-del'},
         h('span',null,mergeSub.sourceIds==='all'
          ? 'Merge ALL '+list.filter(x=>x.id!==c.id&&x.id!==mobile&&!x.l.archivedAt).length+' active chats into "'+c.label+'"? Messages stay chronological & deduplicated.'
          : 'Merge "'+c.label+'" into "'+(mergeSub.targetLabel||'selected chat')+'"?'),
         h('div',{className:'jconfirm-actions'},
          btn(mergeSub.busy?'Merging…':'Confirm Merge',()=>submitMergeChats(mergeSub.targetId,mergeSub.sourceIds),'jaccent jmini-btn','Confirm merge',{disabled:!!mergeSub.busy}),
          btn('Cancel',()=>!mergeSub.busy&&setMergeSub(null),'','Cancel')))
      : h(R.Fragment,null,
         btn([icon('Edit',13),h('span',{key:'l'},'Rename')],()=>{M('');setRenaming({id:c.id,title:c.label})},'jmenu-item','Rename chat'),
         btn([icon('Pin',13),h('span',{key:'l'},c.l.pinnedAt?'Unpin':'Pin')],()=>change('pin',{chatId:c.id}),'jmenu-item',c.l.pinnedAt?'Unpin chat':'Pin chat'),
         btn([icon('Folder',13),h('span',{key:'l'},c.l.projectId?'Move project ▸':'Add to project ▸')],()=>{setMergeSub(null);setMoveSub(moveSub===c.id?'':c.id)},'jmenu-item','Move to project'),
         moveSub===c.id&&h('div',{className:'jsubmenu'},
          c.l.projectId&&btn([h('i',{key:'d',className:'jdot',style:{background:'#64748b'}}),h('span',{key:'l'},'Remove from project')],()=>change('move',{chatId:c.id,projectId:null}),'jmenu-item'),
          projects.length
           ? projects.map(v=>btn([h('i',{key:'d',className:'jdot',style:{background:COLOR_HEX[v.color]||COLOR_HEX.cyan}}),h('span',{key:'l'},v.name+(c.l.projectId===v.id?' ✓':''))],()=>change('move',{chatId:c.id,projectId:v.id}),'jmenu-item'+(c.l.projectId===v.id?' active':''),v.name,{key:v.id}))
           : h('div',{className:'jsub-empty'},'No projects yet — create one in Projects tab')),
         !c.l.archivedAt&&list.filter(x=>x.id!==c.id&&x.id!==mobile&&!x.l.archivedAt).length>0&&btn([icon('Plus',13),h('span',{key:'l'},'Merge chats ▸')],()=>{setMoveSub('');setMergeSub(mergeSub?.chatId===c.id?null:{chatId:c.id,confirm:false})},'jmenu-item','Merge chats'),
         mergeSub&&mergeSub.chatId===c.id&&!mergeSub.confirm&&h('div',{className:'jsubmenu'},
          btn([h('span',{key:'l'},'Merge ALL active chats into this')],()=>setMergeSub({chatId:c.id,confirm:true,targetId:c.id,sourceIds:'all',targetLabel:c.label}),'jmenu-item jaccent','Merge all chats into this'),
          list.filter(x=>x.id!==c.id&&x.id!==mobile&&!x.l.archivedAt).slice(0,12).map(other=>btn([h('span',{key:'l'},'Merge into: '+other.label)],()=>setMergeSub({chatId:c.id,confirm:true,targetId:other.id,sourceIds:[c.id],targetLabel:other.label}),'jmenu-item',other.label,{key:other.id}))),
         btn([icon('Archive',13),h('span',{key:'l'},c.l.archivedAt?'Restore':'Archive')],()=>change('archive',{chatId:c.id}),'jmenu-item',c.l.archivedAt?'Restore chat':'Archive chat'),
         typeof p.onDelete==='function'&&btn([icon('Trash',13),h('span',{key:'l'},'Delete')],()=>setConfirmDel(c.id),'jmenu-item jdanger-text','Delete chat'))))
  }

  const head=(label,action)=>h('div',{className:'jhead'},h('span',null,label),action)
  const folder=v=>{
   const chats=all.filter(c=>c.l.projectId===v.id)
   const visible=matches(v.name)||matches(v.description)?chats:rows.filter(c=>c.l.projectId===v.id)
   if(term&&!visible.length&&!matches(v.name)&&!matches(v.description))return null
   const expanded=open.includes(v.id)||!!term
   const toggle=()=>O(expanded?open.filter(x=>x!==v.id):[...open,v.id])
   const hasInst=Boolean(v.instructions&&v.instructions.trim())
   const fileCount=Array.isArray(v.files)?v.files.length:0
   const isMenuOpen=menu===v.id
   return h('div',{key:v.id,className:'jfolder-block'},
    h('div',{className:'jrow folder '+v.color},
     btn([
      h('span',{key:'ch',className:'jchev'},expanded?'⌄':'›'),
      icon('Projects',15),
      h('span',{key:'name',className:'jproj-name'},v.name),
      hasInst&&h('span',{key:'sp',className:'jbadge-ico',title:'Custom instructions active'},icon('Spark',11)),
      fileCount>0&&h('span',{key:'fc',className:'jbadge-pill',title:fileCount+' reference file(s)'},icon('Clip',10),String(fileCount)),
      h('small',{key:'cnt',className:'jcount'},String(chats.length))
     ],toggle,'jtitle',v.name,{'aria-expanded':expanded,onKeyDown:e=>{if(e.key===(expanded?'ArrowLeft':'ArrowRight'))toggle()}}),
     h('div',{className:'jmenu-wrap'},
      btn('⋯',()=>{M(isMenuOpen?'':v.id);setConfirmDel('');setMoveSub('')},'jmore'+(isMenuOpen?' open':''),'Project options',{'aria-expanded':isMenuOpen}))),
    isMenuOpen&&h('div',{className:'joptions jmenu-wrap',role:'group','aria-label':'Options'},
     btn([icon('Tune',13),h('span',{key:'l'},'Instructions & Files')],()=>openEditProject(v),'jmenu-item'),
     btn([icon('Plus',13),h('span',{key:'l'},'New chat here')],()=>select(null,v.id),'jmenu-item'),
     btn([icon('Edit',13),h('span',{key:'l'},'Quick rename')],()=>{M('');B({id:v.id,name:v.name})},'jmenu-item'),
     btn([icon('Trash',13),h('span',{key:'l'},'Delete project')],()=>{M('');B({id:v.id,remove:true,name:v.name,count:list.filter(c=>c.l.projectId===v.id).length})},'jmenu-item jdanger-text')),
    expanded&&h('div',{className:'jnested'},
     (v.description||hasInst||fileCount>0)
      ? h('button',{type:'button',className:'jproj-meta',onClick:()=>openEditProject(v),title:'Edit project instructions & files'},
         h('span',{className:'jproj-meta-line'},
          hasInst?'✦ Instructions active':'Add custom instructions',
          fileCount>0?' · '+fileCount+' file'+(fileCount>1?'s':''):''),
         h('span',{className:'jproj-meta-edit'},'Edit'))
      : btn([icon('Tune',12),h('span',{key:'l'},'Add instructions & files')],()=>openEditProject(v),'jproj-setup-btn'),
     btn([icon('Plus',13),h('span',{key:'l'},'New chat in '+v.name)],()=>select(null,v.id),'jnew-in-proj'),
     visible.length
      ? h(Chunk,{items:visible,render:row,key:term})
      : h('p',{className:'jempty-sub'},'No chats in this project yet')))
  }

  const groups=new Map(['Pinned','Today','Yesterday','Previous 7 Days','Previous 30 Days','Older','No date'].map(g=>[g,[]]))
  for(const c of rows){
   const bucket=c.l.pinnedAt&&!archive?'Pinned'
    :!c.ms?'No date'
    :c.ms>=todayMs?'Today'
    :c.ms>=yesterdayMs?'Yesterday'
    :c.ms>=weekMs?'Previous 7 Days'
    :c.ms>=monthMs?'Previous 30 Days'
    :'Older'
   groups.get(bucket).push(c)
  }
  groups.get('Pinned').sort((a,b)=>(b.l.pinnedAt||0)-(a.l.pinnedAt||0))

  const unassignedRecent=rows.filter(c=>!c.l.projectId).slice(0,6)

  const editor=form&&h('form',{className:'jquick-form',onSubmit:e=>{e.preventDefault();change(form.remove?'delete':form.id?'rename':'create',{projectId:form.id,name:form.name})}},
   form.remove
    ? h('p',null,'Delete project "'+(form.name||'')+'"? '+form.count+' chat'+(form.count===1?'':'s')+' will stay safe in Chats.')
    : h('input',{required:true,autoFocus:true,maxLength:80,value:form.name,placeholder:'Project name','aria-label':'Project name',onChange:e=>B({...form,name:e.target.value}),onKeyDown:e=>{if(e.nativeEvent.isComposing&&e.key==='Enter')e.preventDefault()}}),
   h('div',{className:'jform-btns'},
    h('button',{className:form.remove?'jdanger':'jaccent'},form.remove?'Delete project':'Save'),
    btn('Cancel',()=>B(null))))

  const projectModalEl=projModal&&h('div',{className:'jmodal-backdrop',onClick:e=>{if(e.target===e.currentTarget&&!projModal.busy)setProjModal(null)}},
   h('div',{className:'jmodal',role:'dialog','aria-modal':true,'aria-label':projModal.mode==='edit'?'Project Settings':'Create Project'},
    h('div',{className:'jmodal-head'},
     h('div',{className:'jmodal-title'},icon('Projects',17),h('span',null,projModal.mode==='edit'?'Project Workspace Settings':'New Project')),
     btn(icon('Close',16),()=>!projModal.busy&&setProjModal(null),'jicon-btn','Close')),
    h('form',{className:'jmodal-body',onSubmit:e=>saveProjectModal(e,false)},
     h('label',{className:'jfield'},
      h('span',null,'Project Name'),
      h('input',{required:true,autoFocus:true,maxLength:80,value:projModal.name,placeholder:'e.g., Sarkari Forms, Coding, Study Notes',onChange:e=>setProjModal(m=>({...m,name:e.target.value,error:''}))})),
     h('div',{className:'jfield'},
      h('span',null,'Accent Color'),
      h('div',{className:'jswatches'},COLORS.map(col=>h('button',{
       key:col,type:'button',
       className:'jswatch'+(projModal.color===col?' active':''),
       style:{background:COLOR_HEX[col]},
       title:col,'aria-label':'Color '+col,'aria-pressed':projModal.color===col,
       onClick:()=>setProjModal(m=>({...m,color:col}))
      })))),
     h('label',{className:'jfield'},
      h('span',null,'Short Description (optional)'),
      h('input',{maxLength:300,value:projModal.description,placeholder:'What is this project about?',onChange:e=>setProjModal(m=>({...m,description:e.target.value}))})),
     h('label',{className:'jfield'},
      h('div',{className:'jfield-row'},
       h('span',null,'Custom Instructions for Jasmine'),
       h('small',null,(projModal.instructions||'').length+' / 12,000')),
      h('textarea',{rows:4,maxLength:12000,value:projModal.instructions,placeholder:'Example: Reply in short Hinglish bullet points, check exact deadlines, and keep tone formal.',onChange:e=>setProjModal(m=>({...m,instructions:e.target.value}))})),
     h('div',{className:'jfield'},
      h('div',{className:'jfield-row'},
       h('span',null,'Project Reference Files ('+(projModal.files?.length||0)+'/15)'),
       projModal.mode==='edit'
        ? btn([icon('Clip',13),h('span',{key:'l'},'Add Files')],attachProjectFiles,'jaccent jadd-files-btn','Add project files',{disabled:projModal.busy||(projModal.files?.length||0)>=15})
        : btn('Save & Add Files',e=>saveProjectModal(e,true),'jaccent jadd-files-btn','Save project then attach files',{disabled:projModal.busy})),
             h('p',{className:'jfiles-hint'},'UTF-8 text up to 256 KB per file. Up to 4,000 characters each and 12,000 total. PDFs, images and other binary files are listed by name only.'),
       projModal.files&&projModal.files.length>0
       ? h('div',{className:'jfiles-list'},projModal.files.map(f=>h('div',{key:f.id,className:'jfile-chip'},
          btn([icon('Clip',12),h('span',{key:'n',className:'jfile-name'},f.name),h('small',{key:'s'},fmtSize(f.size)+' · '+(projModal.status?.find(s=>s.id===f.id)?.status||'Text status unavailable'))],()=>api('organization:open-file',{projectId:projModal.id,fileId:f.id}),'jfile-open',f.name),
          btn('×',()=>removeProjectFile(f.id),'jfile-rm','Remove '+f.name,{disabled:projModal.busy}))))
       : h('p',{className:'jfiles-hint'},'No files attached.')),
     projModal.error&&h('p',{className:'jmodal-err',role:'alert'},projModal.error),
     h('div',{className:'jmodal-foot'},
      btn('Cancel',()=>!projModal.busy&&setProjModal(null),'jbtn-ghost'),
      h('button',{type:'submit',className:'jbtn-primary',disabled:projModal.busy},projModal.busy?'Saving…':projModal.mode==='edit'?'Save Changes':'Create Project')))))

  const w=p.around||{},temp=w.weather?.temp
  const nav=h('section',{className:'jpanel',ref:root,'aria-label':'Jasmine sidebar'},
   h('div',{className:'jtabs'},
    tabs.map(t=>btn([icon(t,14),h('span',{key:'t'},t)],()=>view(t),tab===t?'jaccent':'',t,{key:t,'aria-pressed':tab===t})),
    btn(small?'×':'«',()=>small?close():p.hide(),'jcollapse-btn','Collapse sidebar')),
   mini&&btn('↖ Back to mini',()=>{H(false);api('minimize-window')},'jaccent'),
   data?.error&&h('p',{role:'alert'},data.error==='HISTORY'?'History unavailable. Check recovery before saving.':data.linkPending?'Chat saved. Project link pending. Reopen to retry.':'Folders unavailable. Original history retained.'),
   note&&h('p',{role:'status'},note),data?.pending&&h('p',{role:'status'},'Saving project chat…'),links.get(p.active)?.archivedAt&&h('div',{className:'jarch-pill'},h('span',null,'Active chat · Archived'),btn('Restore',()=>change('archive',{chatId:p.active}),'jarch-restore','Restore archived chat')),
   tab==='World'?h('div',{className:'jworld-wrap'},p.children):h(R.Fragment,null,
    btn('＋  New Chat',()=>select(),'jnew'),
    h('label',{className:'jsearch'},
     icon('Search',14),
     h('input',{ref:input,type:'search',placeholder:tab==='Projects'?'Search projects & chats…':'Search chats & messages…',value:query,onChange:e=>Q(e.target.value)}),
     query
      ? btn('×',()=>{Q('');F('');input.current?.focus()},'jsearch-clear','Clear search')
      : h('kbd',null,'Ctrl K')),
    editor,
    h('div',{className:'jscroll'},
     tab==='Projects'
      ? h(R.Fragment,null,
         head('PROJECTS',!data?.error&&btn('＋ New',openCreateProject,'jaccent jhead-btn','Create new project')),
         projects.length
          ? projects.map(folder)
          : !term&&!data?.error&&h('div',{className:'jproj-empty'},
             icon('Projects',22),
             h('strong',null,'Organize work in Projects'),
             h('p',null,'Group related chats with custom instructions and reference files — just like ChatGPT & Gemini.'),
             btn('＋ Create First Project',openCreateProject,'jbtn-primary')),
         head('RECENT CHATS',btn('View all',()=>view('Chats'),'jaccent jhead-btn')),
         unassignedRecent.length
          ? unassignedRecent.map(row)
          : h('p',{className:'jempty-sub'},term?'No matching unassigned chats':'All recent chats are organized in projects'))
      : h(R.Fragment,null,
         archive&&head('ARCHIVED CHATS',btn('Done',()=>A(false),'jaccent jhead-btn')),
         !rows.length&&h('p',{className:'jempty-sub'},term?'No matching chats or messages':'No chats here'),
         [...groups].map(([g,items])=>items.length?h('div',{key:g,className:'jgroup'},head(g),h(Chunk,{items,render:row,key:term+archive})):null))),
    !p.locked&&preSendCtx&&h('div',{className:'jctx-wrap'},
     h('div',{className:'jctx-bar'},
      btn([h('span',{key:'d',className:'jdot',style:{background:preSendCtx.projectColor?(COLOR_HEX[preSendCtx.projectColor]||COLOR_HEX.cyan):'#56dbea'}}),h('span',{key:'s',className:'jctx-sum'},preSendCtx.summary)],()=>{setCtxOpen(v=>!v);setResumeOpen(false)},'jctx-pill','Active model context details',{'aria-expanded':ctxOpen}),
      whereLeftOff&&btn('↩ कहाँ रुके?',()=>{setResumeOpen(v=>!v);setCtxOpen(false)},'jresume-btn'+(resumeOpen?' open':''),'हम कहाँ रुके थे?',{'aria-expanded':resumeOpen})),
     ctxOpen&&h('div',{className:'jctx-card',role:'region','aria-label':'Pre-send context'},
      h('div',{className:'jctx-card-head'},h('strong',null,'भेजने से पहले संदर्भ'),btn('×',()=>setCtxOpen(false),'jmini-btn','Close context details')),
      h('div',{className:'jctx-line'},h('span',null,'चैट: '),h('b',null,preSendCtx.chatTitle+(preSendCtx.isDraft?' (unsaved draft)':''))),
      preSendCtx.projectName&&h('div',{className:'jctx-line'},h('span',null,'प्रोजेक्ट: '),h('b',null,preSendCtx.projectName+(preSendCtx.hasInstructions?' · निर्देश चालू ('+preSendCtx.instructionChars+' अक्षर)':''))),
      preSendCtx.details.length>0
       ? h('ul',{className:'jctx-files'},preSendCtx.details.map(f=>h('li',{key:f.id,className:'jctx-file '+f.mode},f.label)))
       : h('div',{className:'jctx-note'},preSendCtx.projectName?'इस प्रोजेक्ट में कोई संदर्भ फ़ाइल नहीं जुड़ी है।':'कोई प्रोजेक्ट संदर्भ सक्रिय नहीं — केवल खुली चैट की हिस्ट्री जाएगी।'),
      preSendCtx.nameOnlyCount>0&&h('div',{className:'jctx-note'},'नोट: name-only (PDF/बाइनरी) फ़ाइल का केवल नाम जाता है; पूरा पाठ पढ़वाने के लिए चैट में सीधे भेजें।')),
     resumeOpen&&whereLeftOff&&h('div',{className:'jresume-card',role:'region','aria-label':'Where we left off'},
      h('div',{className:'jctx-card-head'},h('strong',null,'हम कहाँ रुके थे?'),btn('×',()=>setResumeOpen(false),'jmini-btn','Close resume card')),
      whereLeftOff.items.map((it,idx)=>btn([
       h('span',{key:'l',className:'jresume-lbl'},it.label),
       h('span',{key:'t',className:'jresume-txt'},it.text)
      ],()=>{p.reveal?.();ctxHelper?.jumpToMessage?.(it.messageId);if(small)close()},'jresume-item','Jump to message',{key:it.kind+'-'+idx})))),
    btn(archive?'← Back to chats':'Archived chats  ·  '+list.filter(c=>c.l.archivedAt).length,()=>{T('Chats');A(!archive);Q('');F('');clearTransient()},'jfoot'),
    btn((w.place?.city||'World')+(Number.isFinite(temp)?'   '+Math.round(w.fahrenheit?temp*1.8+32:temp)+'°'+(w.fahrenheit?'F':'C'):'')+'   ›',()=>view('World'),'jfoot jaccent')))

  return h(R.Fragment,null,
   small&&!drawer&&btn('☰',()=>show(tab),'jtrigger','Open sidebar',{ref:trigger}),
   small&&drawer&&h('div',{className:'jshade',onClick:close}),
   collapsed?h('aside',{className:'jrail'},btn('»',()=>show(tab),'','Expand sidebar'),btn('＋',()=>{show('Chats');select()},'','New Chat'),btn(icon('Search',16),()=>show('Chats',true),'','Search'),tabs.map(t=>btn(icon(t,16),()=>show(t),'',t,{key:t})),note&&btn('!',()=>{const reason=note;show(tab);N(reason)},'',note)):
   (!small||drawer)&&h('aside',{'aria-label':'Chat navigation',className:small?'jbox jdrawer':'jbox',style:{width:small?undefined:Math.max(280,Math.min(600,p.width))}},nav,!small&&h('div',{className:'jresize',onMouseDown:p.resize})),
   projectModalEl)
 }
 Panel.lastVisiblePreview=lastVisiblePreview
 return Panel
}
