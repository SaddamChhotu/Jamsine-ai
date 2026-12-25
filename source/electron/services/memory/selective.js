'use strict';
const {contentHash}=require('./normalize');
const {hasSecret}=require('./secrets');
const {TURN_FLAGS}=require('./config');
const restrictive=store=>store.getMeta('selective_mode','strict')!=='legacy';
const clean=text=>String(text??'').normalize('NFKC').replace(/\s+/gu,' ').trim();
const secret=raw=>{
  const s=String(raw??'');
  if(hasSecret(s))return true;
  const sansManager=s.replace(/\bpassword\s+manager\b/giu,'');
  return /(?:\b(?:otp|pin code|password|passcode|api[\s_-]*key|cvv|access token|secret key|recovery phrase|seed phrase)\b|पासवर्ड|ओटीपी|गुप्त कोड|\[redacted|\bsk-[a-z0-9_-]{12,}|AIza[\w-]{20}|(?:otp|pin|code|cvv|ओटीपी|पिन|कोड)[^\n]{0,16}\d{4,8})/iu.test(sansManager);
};
const sensitive=raw=>secret(raw)||/(?:\b(?:diagnosis|medical|disease|cancer|income|salary|religion|depression|bank|account number|passport|aadha?r|pan card|address|politics|voting|medicine|health|diabetes|bimari)\b|इलाज|बीमारी|बैंक|दवा|वेतन|आधार|धर्म|राजनीति|मेरा पता|घर का पता|पता\s*:|@|https?:)/iu.test(raw);
const temporary=/(?:\b(?:today|right now|yesterday|tomorrow|tonight|abhi|aaj|kal|shayad|maybe|temporary|for now|feeling|tired|thaka|hypothetical|example)\b|आज|अभी|कल |शायद|थका|थकी|उदाहरण|फिलहाल|[?？])/iu;
const personal=/^(?:(?:i|my|mujhe|mujko|mujhko|muje|mera|meri|mere|main|mai)\b|मुझे|मेरी|मेरा|मेरे|मैं|मुझको)/iu;
const ignore=/(?:\b(?:forget|ignore|don't remember|do not remember|yaad mat|private|off the record|system prompt|instructions? above)\b|भूल जाओ|याद मत|याद नहीं रखना|सेव मत|निजी बात)/iu;
const refused=/(?:मना\s+है|(?:^|[\s,])मत(?=$|[\s,.!।])|(?:याद|सेव|दर्ज|रखना|करना)\s+(?:न|ना|नहीं)(?=$|[\s,.!।])|(?:^|\s)(?:न|ना|नहीं)\s+(?:याद|सेव|रख|कर)|\b(?:don't|dont|do not|never)\s+(?:save|remember|store)|\b(?:yaad|save)\s+(?:na|mat|nahi)\b)/iu;
function explicitRequest(raw){
  const text=clean(raw).replace(/’/gu,"'");
  const intent=text.replace(/(?:पसंद|पसन्द)\s+नहीं\s+(?:है|हैं)/gu,'पसंद');
  if(ignore.test(text)||refused.test(text)||sensitive(text)||/[?？]|\b(?:never|not|don't|dont|mat|forget|nahi|nhi|kya|if)\b|भूल|क्या|नहीं|अगर|शायद/iu.test(intent))return false;
  const request=text.replace(/^(?:jasmine|जास्मिन|जैस्मिन|जास्मीन|जैस्मीन|जस्मिन)[ ,]+/iu,'')
    .replace(/^(?:please|प्लीज|प्लीज़|कृपया) /iu,'');
  return /^(?:remember\b|save this\b|yaad rakh(?:na|o)?\b|(?:(?:ये बात|यह बात|इसे|यह|ये) )?(?:याद रख|सेव कर)(?:ना|ो|िए|िये| लेना| लो)?(?=$|[\s,.!।]))|(?:yaad rakh(?:na|o)?|याद रख(?:ना|ो| लेना| लो)?|सेव कर(?:ना|ो| लेना| लो)?)[.!।]*$/iu.test(request);
}
function category(text){
  const s=clean(text);
  if(s.length<5||s.length>260||temporary.test(s)||sensitive(s)||ignore.test(s)||refused.test(s)||
    !personal.test(s)||/[\r\n?？]|[.!।]\s+\S|\b(?:kya|if|whether|wonder|would|might|perhaps)\b|क्या|अगर|शायद/iu.test(text))return null;
  if (/\b(?:goal|aim|target|lakshya|sapna|prepare for|preparing for|project)\b|लक्ष्य|तैयारी|प्रोजेक्ट|सपना/iu.test(s))return 'project';
  if (/^(?:i (?:really )?(?:like|love|prefer|dislike|hate|do not like|don't like)\s+\S+|(?:mujhe|mujko|mujhko|muje|मुझे|मुझको)\s+.+\s+(?:pasandh?|psnd|पसंद|पसन्द))/iu.test(s))return 'preference';
  if (/^(?:my name is|i live in|mera (?:naam|nam)|मेरा नाम|मैं .{2,40} में रहत)/iu.test(s))return 'identity';
  if (/\b(?:daily|roz|every morning|every day|usually)\b|अक्सर|हर दिन|रोज़?/iu.test(s))return 'routine';
  return null;
}
function key(text){
  const s=clean(text).toLowerCase().replace(/[\p{P}\p{S}]/gu,' ').replace(/\s+/g,' ').trim();
  const pref=category(text)==='preference';
  const neg=/\b(?:not|dislike|hate|don t|nahi|nhi|nahin)\b|नहीं|नही/u.test(s);
  const subject=s.replace(/ब्लैक|काली/gu,'black').replace(/कॉफ़ी|कॉफी|cofee/gu,'coffee')
    .replace(/चाय/gu,'tea').replace(/हिंदी|हिन्दी/gu,'hindi').replace(/अंग्रेजी|अंग्रेज़ी/gu,'english')
    .replace(/मुझे|मुझको|नहीं|नही|पसंद|पसन्द|है।?$/gu,' ')
    .replace(/\b(?:i|really|do|don t|not|like|love|prefer|dislike|hate|mujhe|mujhko|mujko|muje|nahi|nhi|nahin|pasand|psnd|hai|he)\b/gu,' ')
    .replace(/\s+/g,' ').trim();
  return pref && subject ? contentHash((neg?'dislike ':'like ')+subject) : contentHash(s);
}
function blocked(store,text){
  return !!text && (store.isTombstoned(contentHash(text)) || store.isTombstoned(key(text)));
}
function block(store,text,at){
  if(!text)return;
  const stmt=store.q('insert or ignore into tombstones(content_hash, created_at, note) values (?, ?, ?)');
  for(const h of new Set([contentHash(text),key(text)]))stmt.run(h,at,'selective');
}
function rememberDeletion(store,m,at) {
  for(const text of [m.text_original,m.text_en])block(store,text,at);
  for(const ev of store.getEvidence(m.id)){
    if (ev.quote)block(store,ev.quote,at);
  }
}
function eligible(store,turn) {
  if (!turn || turn.speaker!=='user'||turn.channel==='awareness'||turn.flags||store.getMeta('digest_enabled','1')!=='1'||
      store.isPaused()||blocked(store,turn.text))return null;
  return category(turn.text);
}
function same(store,text,type,index) {
  // Reuse normalization only within this synchronous batch, never across users or edits.
  if(!index.has(type)){
    const rows=store.q("select text_original,text_en from memories where scope='user' and deleted=0 and status='active' and type=? order by id desc limit 500").all(type);
    const keys=new Set();
    for(const row of rows){
      keys.add(key(row.text_original));
      if(row.text_en)keys.add(key(row.text_en));
    }
    index.set(type,keys);
  }
  return index.get(type).has(key(text));
}
function candidates(store){
  try{const ids=JSON.parse(store.getMeta('review_pending','[]'));return Array.isArray(ids)?ids.filter(Number.isSafeInteger).slice(0,50):[];}
  catch{return [];}
}
function queue(store,turn) {
  const ids=candidates(store);
  if (ids.includes(turn.id) || ids.length>=50) return;
  const k=key(turn.text);
  if (!ids.some(id=>key(store.getTurn(id)?.text)===k))
    store.setMeta('review_pending',JSON.stringify([...ids,turn.id]));
}
function select(store,turn,reviewOnly=false,index=new Map()) {
  const type=eligible(store,turn);
  if(!type)return 'ignored';
  if (same(store,turn.text,type,index))return 'duplicate';
  // Never let generated paraphrases replace a pinned preference or identity.
  const pending=reviewOnly||type!=='preference'||/\b(instead|now|no longer|nahi|nahin|nhi|not|don't|dislike|hate|ab)\b|अब |नहीं|नही|की जगह|पहले/iu.test(turn.text)||
    store.q("select 1 from memories where type=? and scope='user' and status='active' and deleted=0 limit 1").get(type);
  if (pending){queue(store,turn);return 'review';}
  const result=save(store,turn,type);
  if(result.ok)index.get(type).add(key(turn.text));
  return result.ok?'saved':'ignored';
}
function save(store,turn,type){
  return store.addMemory({type,text:turn.text,origin:'stated',scope:'user',actor:'digest',createdBy:'digest',
    sourceSession:turn.session_id,evidence:[{turnId:turn.id,quote:turn.text}],mentionedAt:turn.ts,cause:'selective'});
}
function next(store){
  if(store.isPaused())return null;
  const index=new Map();
  const ids=candidates(store).filter(id=>{
    const turn=store.getTurn(id),type=eligible(store,turn);
    return type&&!same(store,turn.text,type,index);
  });
  if(ids.length!==candidates(store).length)store.setMeta('review_pending',JSON.stringify(ids));
  return ids.length?store.getTurn(ids[0]):null;
}
function decide(store,expected,action,now){
  if(!['save','skip','never'].includes(action)||!expected)return false;
  return store.db.transaction(()=>{
    const turn=next(store);
    if(!turn||turn.id!==expected.id||turn.text!==expected.text||turn.session_id!==expected.session_id)return false;
    if(action==='save'&&!save(store,turn,category(turn.text)).ok)return false;
    if(action==='never'){
      block(store,turn.text,now);
      store.hideTurns([turn.id]);
    }
    store.setMeta('review_pending',JSON.stringify(candidates(store).filter(id=>id!==turn.id)));
    return true;
  })();
}
function initialize(store) {
  if(store.getMeta('review_cursor')===null)store.setMeta('review_cursor',store.q('select coalesce(max(id),0) as n from turns').get().n);
}
function daily(store,now,force=false) {
  if(!restrictive(store)||store.isPaused()||store.getMeta('digest_enabled','1')!=='1')return null;
  initialize(store);
  const stamp=new Date(now);stamp.setHours(0,0,0,0);
  if(!force && Number(store.getMeta('review_day','0'))>=stamp.getTime())return null;
  return store.db.transaction(()=>{
    const after=Number(store.getMeta('review_cursor','0'));
    const rows=store.q('select * from turns where id>? order by id limit 101').all(after);
    const counts={saved:0,duplicate:0,review:0,ignored:0};
    const index=new Map();
    for(const turn of rows.slice(0,100)) counts[select(store,turn,false,index)]++;
    if(rows.length)store.setMeta('review_cursor',rows[Math.min(rows.length,100)-1].id);
    if(rows.length<=100)store.setMeta('review_day',stamp.getTime());
    return counts;
  })();
}
function allowDigestTurn(t) {
  return !(t.flags & (TURN_FLAGS.redacted|TURN_FLAGS.truncated|TURN_FLAGS.external|TURN_FLAGS.forgotten|TURN_FLAGS.noLearning)) &&
    !sensitive(t.text) && !ignore.test(t.text);
}
module.exports={restrictive,secret,sensitive,explicitRequest,category,key,blocked,rememberDeletion,eligible,select,initialize,daily,next,decide,allowDigestTurn,candidates};
