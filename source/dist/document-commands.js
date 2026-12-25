'use strict';
(()=>{
function parse(raw){
  if(typeof raw!=='string'||raw.length>140)return null;
  let s=raw.toLowerCase().replace(/[०-९]/g,n=>String(n.charCodeAt(0)-2406))
    .replace(/ज़/g,'ज').replace(/फ़/g,'फ').replace(/क़/g,'क').replace(/ख़/g,'ख').replace(/ग़/g,'ग').replace(/ड़/g,'ड').replace(/ढ़/g,'ढ')
    .replace(/[।,!?:]/g,' ').replace(/\.$/,'').trim().replace(/\s+/g,' ')
    .replace(/^(jasmine|जैस्मिन|जास्मीन|जैस्मीन|जास्मिन) /,'')
    .replace(/ (कर दो|करदो|करो|करें|करना|बनाओ|बनाएं|बनाएँ|बना दो|बदलो|बदल दो|कर दीजिए|कर दीजिये|karo|kar do|banao|bana do|badlo|badal do)$/,'');
  if(/^(?:open )?(?:document tools?|डॉक्यूमेंट टूल्स?|डॉक्यूमेंट टूल|डॉक्यूमेंट्स टूल्स)(?: खोलो| खोलें| खोल| खोल दो| kholo| open)?$/.test(s))return {action:'open'};
  const actions={
    detect:/^(?:auto crop|ऑटो क्रॉप|(?:photo|फोटो)(?: को)? (?:crop|क्रॉप|खोजो|खोजें|ढूंढो|ढूँढो|auto crop|ऑटो क्रॉप))$/,
    prepare:/^(preview|प्रीव्यू|प्रीव्यू दिखाओ|प्रीव्यू दिखाएं|प्रिव्यू|preview dikhao)$/,
    rotate:/^(rotate|रोटेट|घुमाओ|घुमाएं|फोटो घुमाओ)$/,
    next:/^(next page|अगला पेज)$/,prev:/^(previous page|पिछला पेज)$/,
    all:/^(full page|पूरा पेज)$/,sign:/^(signature size|साइन साइज)$/,
    photo:/^(passport size|passport photo|पासपोर्ट साइज|पासपोर्ट फोटो|पासपोर्ट साइज फोटो)$/,
    save:/^(?:(?:नई |नयी )?(?:copy|कॉपी) )?(?:save|सेव)$/,
    pick:/^(स्कैन खोलो|स्कैन खोलें|scan kholo|open scan|फाइल खोलो|फाइल खोलें)$/
  };
  for(const [action,pattern] of Object.entries(actions))if(pattern.test(s))return {action};
  s=s.replace(/^(?:फोटो|photo|साइज|size)(?: का साइज| को)? /,'')
    .replace(/ (?:में|का|की|तक|से कम|में कर)$/,'').replace(/(?:केबी|के बी|k b|किलोबाइट)/g,'kb')
    .replace(/(?:डीपीआई|डी पी आई)/g,'dpi')
    .replace(/दो सौ/g,'200').replace(/पचास/g,'50').replace(/चालीस/g,'40').replace(/तीस/g,'30').replace(/बीस/g,'20').replace(/दस/g,'10').replace(/सौ/g,'100');
  const dpiMatch=s.match(/^(\d{2,4})\s*dpi$/);
  if(dpiMatch&&+dpiMatch[1]>=72&&+dpiMatch[1]<=1200)return {action:'dpi',dpi:+dpiMatch[1]};
  const cap=s.match(/^(\d{1,5})\s*kb(?:\s*से कम)?$/);
  if(cap&&+cap[1]>0&&+cap[1]<=64000)return {action:'limit',kb:+cap[1]};
  const dims=s.match(/^(\d{1,4}(?:\.\d{1,2})?)\s*(?:x|×|by|बाय|बाई|गुणा)\s*(\d{1,4}(?:\.\d{1,2})?)\s*(px|pixel[s]?|पिक्सेल|पिक्सल|mm|मिमी|एमएम|cm|सेमी)?(?:\s*(?:और|and)?\s*(\d{1,5})\s*kb)?$/);
  if(dims&&+dims[1]>0&&+dims[2]>0&&(!dims[4]||(+dims[4]>0&&+dims[4]<=64000)))
    return {action:'size',w:+dims[1],h:+dims[2],unit:/^(mm|मिमी|एमएम)$/.test(dims[3])?'mm':/^(cm|सेमी)$/.test(dims[3])?'cm':'px',kb:Number(dims[4]||0)};
  const fmt=s.match(/^(jpg|jpeg|png|pdf|जेपीजी|पीएनजी|पीडीएफ)(?: में)?$/);
  if(fmt)return {action:'format',format:({jpeg:'JPG','जेपीजी':'JPG','पीएनजी':'PNG','पीडीएफ':'PDF'})[fmt[1]]||fmt[1].toUpperCase()};
  return null;
}
if(typeof module!=='undefined')module.exports={parse};
else window.jasmineDocumentVoice=text=>{
  if(parse(text))window.electronAPI?.invoke('documents:command',text)?.catch(()=>{});
};
})();
