'use strict'
;(function(root){
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
function coordinator(get,notify,wait=sleep,clock=Date.now){
 const drafts=new Map()
 let wanted=null,selecting=null,processing=false,cycle=0,restore=null,account,waiting=false
 const alert=(text,cancel=false,retry=false)=>notify({text,cancel,retry})
 const check=()=>{const s=get();if(!s||s.locked||s.account!==account)throw Error('LOCK');return s}
 const until=async(fn,ms)=>{
  const end=clock()+ms
  while(!fn(check())){if(clock()>end)throw Error('TIME');await wait(45)}
 }
 async function connectVoice(s,expected,generation){
  const {device,lane}=s
  await Promise.race([s.connect(),wait(15000).then(()=>{throw Error('TIME')})])
  await until(v=>{
   if(cycle!==generation)throw Error('LOCK')
   if(v.active!==expected||v.device!==device||v.lane!==lane)throw Error('STALE')
   return v.connected||wanted
  },15000)
 }
 function reset(){
  cycle++;wanted=null;restore=null;drafts.clear();waiting=false
 }
 function cancel(){wanted=null;alert('')}
 function request(target){
  const s=get()
  if(!s||s.locked||(!s.active&&!target?.clear&&!target?.create&&!target?.id))return
  if(target.id===s.active&&!target.remove){
   if(selecting&&selecting!==target.id)wanted=target
   else if(waiting||wanted)cancel()
   return
  }
  if(!processing){account=s.account;restore=null}
  wanted=target
  if(!processing)void run()
 }
 async function run(){
  const generation=cycle
  processing=true
  let phase='save',startDevice=get()?.device,voice=null,switched=false,held=false,io,reservation
  async function clearReservation(){
   if(!reservation)return
   await io('cancel',reservation.id)
   reservation.reserved=false
   reservation=null
  }
  const valid=()=>{if(cycle!==generation)throw Error('LOCK');return check()}
  try{
   while(wanted){
    let s=valid()
    if(reservation&&reservation!==wanted){await clearReservation();continue}
    io=s.api
    if(s.busy||!await io('idle')){
     if(!waiting)alert('Waiting for the current task or reply…',true);waiting=true
     await wait(160);continue
    }
    waiting=false;if(!wanted)break
    s=valid()
    if(s.busy)continue
    const job=wanted
    const isClear=!!(job.clear&&!job.id)
    if(!isClear&&job.id===s.active&&!job.remove){wanted=null;break}
    if(job.remove&&drafts.has(job.remove))throw Error('DRAFT')
    if(job.remove===s.active&&(s.text||s.files.length))throw Error('DRAFT')
    let rows=s.rows.filter(c=>c.id!==job.remove&&!(c._unsavedDraft&&(!c.messages||!c.messages.length)))
    let next=isClear?null:(job.create?s.make(job.id):rows.find(c=>c.id===job.id))
    if(!isClear&&!next)throw Error('MISSING')
    if(job.create&&next)rows=[next,...rows]
    if(s.live&&!voice)voice=s.lane
    const previous=s.active
    if(!held){
     if(await io('hold')!==true){await wait(120);continue}
     held=true
    }
    if(valid().busy||job!==wanted)continue
    if(s.live){
     phase='stop';alert('Closing previous voice session…')
     await Promise.race([s.stop(),wait(5000).then(()=>{throw Error('TIME')})])
     await until(v=>!v.live&&!v.busy,5000)
     continue
    }
    phase='save';alert('Saving conversation…')
    if(job.project&&next&&!job.reserved){
     const data=await io('read')
     if(job!==wanted)continue
     const result=await io('mutate',{expectedRevision:data.revision,action:'reserve',payload:{chatId:next.id,projectId:job.project}})
     if(!result?.pending)throw Error('SAVE')
     job.reserved=true;reservation=job
    }
    if(job!==wanted&&job.reserved){await clearReservation();continue}
    const before=valid()
    if(before.active!==previous||before.rows!==s.rows||before.busy||before.live||wanted!==job)continue
    selecting=isClear?'__clear__':next.id
    const result=await io('select',{from:previous,id:isClear?'':next.id,rows,remove:job.remove,create:!!job.create,clear:isClear})
    if(result?.retry){selecting=null;await wait(100);continue}
    if(!result?.ok)throw Error('SAVE')
    reservation=null
    s=valid()
    if(s.active!==previous)throw Error('STALE')
    if(previous&&(s.text||s.files.length))drafts.set(previous,{text:s.text,files:s.files.slice(),caret:s.caret})
    else if(previous)drafts.delete(previous)
    if(job.remove)drafts.delete(job.remove)
    const draft=isClear?{text:'',files:[]}:(drafts.get(next.id)||{text:'',files:[]})
    if(!isClear)drafts.delete(next.id)
    
    if(job===wanted)wanted=null
    const updated=result.rows||rows
    const target=isClear?null:updated.find(x=>x.id===next.id)
    if(!isClear&&!target)throw Error('MISSING')
    s.commit(updated,target,draft,job.remove)
    switched=true
    await until(v=>(isClear?v.active!==previous:v.active===target.id)&&v.ready,3000)
    selecting=null
    if(!wanted&&voice&&target){
     phase='connect'
     const fresh=valid()
     if(fresh.lane!==voice||fresh.device!==startDevice)throw Error('DEVICE')
     alert('Starting voice in the selected chat…')
     const expected=target.id
     await connectVoice(fresh,expected,generation)
     if(wanted)continue
     if(valid().active!==expected||valid().device!==startDevice)throw Error('STALE')
     restore=null;alert('Voice ready · Mic muted. Unmute when ready.')
    }else if(!wanted)alert('')
   }
   if(!switched&&voice)alert('Voice stopped. Use Start to resume.')
  }catch(e){
   if(cycle!==generation||e.message==='LOCK'){if(voice)try{await get()?.stop()}catch{}}
   else{
    if(phase==='connect'){
     try{await get()?.stop()}catch{}
     if(generation===cycle&&!get()?.locked&&get()?.account===account){
      restore=get()?.active
      alert('Voice off · Text available',false,true)
     }
    }else alert(e.message==='DRAFT'?'Open and clear that draft before deleting.':phase==='stop'?'Voice did not close safely. Stay in this chat.':'Could not confirm save. Check history before retrying.')
   }
   wanted=null
  }finally{
   selecting=null
   try{await clearReservation()}catch{}
   if(held)try{await io('release')}catch{}
   processing=false;waiting=false
   if(wanted)void run()
  }
 }
 async function retry(){
  const s=get(),generation=cycle,expected=restore
  if(processing||!expected||s?.active!==expected||s.locked||s.account!==account||s.live||s.busy)return
  processing=true
  try{
   alert('Reconnecting…')
   await connectVoice(s,expected,generation)
   if(wanted)return
   restore=null;alert('Voice ready · Mic muted')
  }catch{
   try{await s.stop()}catch{}
   if(cycle===generation&&!get()?.locked&&get()?.account===account&&get()?.active===expected)
    alert('Voice off · Text available',false,true)
  }
  finally{processing=false;if(wanted)void run()}
 }
 return {request,cancel,reset,retry,get processing(){return processing},get waiting(){return waiting},get unsaved(){return drafts.size>0||!!get()?.text||!!get()?.files.length}}
}
function useSwitch(R,s){
 const live=R.useRef(s),ref=R.useRef(null),device=R.useRef(0)
 s.device=device.current
 R.useEffect(()=>{
  const media=navigator.mediaDevices,change=()=>{device.current++;if(live.current)live.current.device=device.current}
  media?.addEventListener?.('devicechange',change)
  return()=>media?.removeEventListener?.('devicechange',change)
 },[])
 live.current=s
 const [notice,show]=R.useState(null)
 if(!ref.current)ref.current=coordinator(()=>live.current,show)
 const c=ref.current
 R.useEffect(()=>{
  const warn=e=>{if(c.unsaved){e.preventDefault();e.returnValue=''}}
  window.addEventListener('beforeunload',warn)
  return()=>{window.removeEventListener('beforeunload',warn);c.reset()}
 },[s.account])
 R.useEffect(()=>{if(s.locked){c.reset();show(null)}},[s.locked])
 R.useEffect(()=>{if(s.active&&!s.locked&&!c.processing)s.api('active',s.active).catch(()=>{})},[s.active,s.locked])
 R.useEffect(()=>{if(notice?.text&&!notice.cancel&&!notice.retry){const t=setTimeout(()=>{if(!c.processing)show(null)},6000);return()=>clearTimeout(t)}},[notice,s.active,s.connected])
 const h=R.createElement
 const banner=notice?.text&&!s.locked?h('div',{role:'status',className:'jswitch'},notice.text,
 notice.cancel&&h('button',{onClick:c.cancel},'Stay here'),notice.retry&&h('button',{onClick:c.retry},'Retry voice'),!notice.cancel&&h('button',{onClick:()=>show(null)},'×')):null
 return {c,banner}
}
root.JasmineChatFlow={coordinator,useSwitch}
})(globalThis)
