'use strict';
const $=id=>document.getElementById(id);
const view=$('view'),stage=$('stage'),ctx=view.getContext('2d');
const statusText=text=>{$('status').textContent=text;};
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
let src,box,selection,drag,doc,page=1,zoom=1,scale=1,busy=false,result,version=0;
const whole=()=>({x:0,y:0,w:src.width,h:src.height});
function ratio(){
  const w=+$('w').value,h=+$('h').value;
  return w>0&&h>0?w/h:0;
}
function invalidate(){
  version++;result=null;$('save').disabled=true;
  const preview=$('preview');
  if(preview.src)URL.revokeObjectURL(preview.src);
  preview.removeAttribute('src');preview.hidden=true;
  statusText(src?'चयन के बाद प्रीव्यू बनाएं।':'पहले स्कैन खोलें।');
}
function draw(){
  $('prev').disabled=!doc||page<=1;
  $('next').disabled=!doc||page>=doc.numPages;
  $('page').textContent='पेज '+page+' / '+(doc?.numPages||1);
  view.hidden=!src;$('empty').hidden=!!src;
  if(!src){view.width=1;view.height=1;$('info').textContent='एक बार में एक पेज या एक चयन सेव करें।';return;}
  scale=Math.min((stage.clientWidth-16)/src.width,(stage.clientHeight-16)/src.height)*zoom;
  scale=Math.min(scale,5000/Math.max(src.width,src.height));
  const width=Math.max(1,Math.round(src.width*scale)),height=Math.max(1,Math.round(src.height*scale));
  if(view.width!==width||view.height!==height){view.width=width;view.height=height;}
  ctx.clearRect(0,0,width,height);ctx.drawImage(src,0,0,width,height);
  const x=box.x*scale,y=box.y*scale,w=box.w*scale,h=box.h*scale;
  ctx.fillStyle='rgba(5,16,27,.62)';
  ctx.beginPath();ctx.rect(0,0,width,height);ctx.rect(x,y,w,h);ctx.fill('evenodd');
  ctx.strokeStyle='#07c89c';ctx.lineWidth=2;ctx.strokeRect(x,y,w,h);
  ctx.fillStyle='#07c89c';
  for(const a of [x,x+w])for(const b of [y,y+h])ctx.fillRect(a-5,b-5,10,10);
  $('info').textContent='चयन  '+Math.round(box.w)+' × '+Math.round(box.h)+' px   •   स्कैन  '+src.width+' × '+src.height+' px';
}
function select(rect){
  invalidate();selection=rect;box=DocEngine.fit(selection,ratio());draw();
}
function reset(){
  doc?.destroy().catch(()=>{});doc=null;src=box=selection=drag=null;page=zoom=1;
  $('file').value='';invalidate();draw();
}
function canvas(w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const g=c.getContext('2d',{alpha:false});g.fillStyle='white';g.fillRect(0,0,w,h);
  return c;
}
async function pageCanvas(n){
  const pdfPage=await doc.getPage(n),v=pdfPage.getViewport({scale:1});
  const viewport=pdfPage.getViewport({scale:Math.min(300/72,5000/Math.max(v.width,v.height),Math.sqrt(16000000/(v.width*v.height)))});
  const c=canvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
  await pdfPage.render({canvasContext:c.getContext('2d'),viewport}).promise;
  pdfPage.cleanup();return c;
}
async function run(fn){
  if(busy)return;
  busy=true;document.querySelector('main').inert=true;$('pick').disabled=$('clear').disabled=true;
  try{await fn();}catch(e){statusText(e.message);}
  finally{busy=false;document.querySelector('main').inert=false;$('pick').disabled=$('clear').disabled=false;}
}
async function load(file){
  if(!file)return;
  reset();
  if(file.size>30*1024*1024)throw Error('30 MB तक की फ़ाइल चुनें।');
  statusText('स्कैन खुल रहा है…');
  try{
    if(/\.pdf$/i.test(file.name)){
      const base=new URL('../../../node_modules/pdfjs-dist/build/',location.href);
      const lib=await import(new URL('pdf.min.mjs',base).href);
      lib.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',base).href;
      doc=await lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,
        useWasm:false,enableXfa:false,stopAtErrors:true}).promise;
      src=await pageCanvas(1);
    }else{
      if(!/\.(jpe?g|png|webp)$/i.test(file.name))throw Error();
      const img=await createImageBitmap(file,{imageOrientation:'from-image'});
      try{
        if(img.width*img.height>40000000||Math.max(img.width,img.height)>16000)throw Error();
        src=canvas(img.width,img.height);src.getContext('2d').drawImage(img,0,0);
      }finally{img.close();}
    }
    select(whole());
  }catch(e){reset();throw Error('फ़ाइल नहीं खुली। JPG, PNG, WebP (40 MP तक) या बिना पासवर्ड की PDF चुनें।');}
}
$('pick').onclick=()=>$('file').click();
$('file').onchange=e=>run(()=>load(e.target.files[0]));
document.ondragover=e=>e.preventDefault();
document.ondrop=e=>{e.preventDefault();run(()=>load(e.dataTransfer.files[0]));};
$('clear').onclick=reset;
for(const [id,delta] of [['prev',-1],['next',1]])$(id).onclick=()=>run(async()=>{
  const n=page+delta;
  if(!doc||n<1||n>doc.numPages)return;
  invalidate();src=await pageCanvas(n);page=n;zoom=1;select(whole());
});
$('rotate').onclick=()=>{
  if(!src)return;
  const c=canvas(src.height,src.width),g=c.getContext('2d');
  g.translate(c.width,0);g.rotate(Math.PI/2);g.drawImage(src,0,0);src=c;zoom=1;select(whole());
};
$('all').onclick=()=>{if(src){$('w').value=$('h').value='';zoom=1;select(whole());}};
for(const id of ['zoomIn','zoomOut'])$(id).onclick=()=>{zoom=clamp(zoom*(id==='zoomIn'?1.5:1/1.5),1,10);draw();};
function point(e){
  const r=view.getBoundingClientRect();
  return {x:clamp((e.clientX-r.left)/scale,0,src.width),y:clamp((e.clientY-r.top)/scale,0,src.height)};
}
view.onpointerdown=e=>{
  if(busy||!src||drag||e.button!==0)return;
  const p=point(e),dx=p.x-box.x,dy=p.y-box.y,t=10/scale;
  const corner=Math.min(Math.abs(dx),Math.abs(dx-box.w))<t&&Math.min(Math.abs(dy),Math.abs(dy-box.h))<t;
  const inside=dx>0&&dx<box.w&&dy>0&&dy<box.h;
  const move=!corner&&inside&&(box.w<src.width-.01||box.h<src.height-.01)&&!e.shiftKey;
  const anchor=corner?{x:box.x+(dx<box.w/2?box.w:0),y:box.y+(dy<box.h/2?box.h:0)}:p;
  drag={id:e.pointerId,anchor,move,original:box};view.setPointerCapture(e.pointerId);
};
view.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const p=point(e),{anchor:a,move,original:b}=drag;
  const dx=p.x-a.x,dy=p.y-a.y;
  if(move)box={...b,x:clamp(b.x+dx,0,src.width-b.w),y:clamp(b.y+dy,0,src.height-b.h)};
  else{
    const r=ratio(),w=r?Math.min(Math.abs(dx),Math.abs(dy)*r):Math.abs(dx),h=r?w/r:Math.abs(dy);
    if(w<1||h<1)return;
    box={x:dx<0?a.x-w:a.x,y:dy<0?a.y-h:a.y,w,h};
  }
  selection=box;invalidate();draw();
};
view.onlostpointercapture=()=>{drag=null;};
function preset(w,h,unit){
  $('w').value=w;$('h').value=h;$('unit').value=unit;
  if(src)select(selection);
}
$('photo').onclick=()=>preset(35,45,'mm');
$('sign').onclick=()=>preset(300,100,'px');
for(const id of ['w','h','unit','kb','dpi','format'])$(id).oninput=()=>{
  invalidate();
  if(src&&['w','h'].includes(id)){box=DocEngine.fit(selection,ratio());draw();}
};
$('prepare').onclick=()=>run(async()=>{
  if(!src)throw Error('पहले स्कैन खोलें।');
  invalidate();
  const input={unit:$('unit').value};
  for(const id of ['w','h','dpi','kb']){
    const el=$(id);
    if(el.validity.badInput||el.value!==''&&Number(el.value)<=0)throw Error('माप और सीमा शून्य से अधिक रखें।');
    input[id]=Number(el.value);
  }
  const {width,height,limit}=DocEngine.dimensions(box,input);
  const out=canvas(width,height),g=out.getContext('2d');
  let encoded;
  try{
    g.imageSmoothingQuality='high';
    g.drawImage(src,box.x,box.y,box.w,box.h,0,0,width,height);
    const ext=$('format').value.toLowerCase();
    statusText('कॉपी तैयार हो रही है…');
    encoded=await DocEngine.encode(out,ext,input.dpi,limit);
  }finally{
    out.width=1;out.height=1;
  }
  const ext=$('format').value.toLowerCase(),token=version;
  if(token!==version)return;
  result={ext,file:encoded.file};
  $('preview').src=URL.createObjectURL(encoded.image);$('preview').hidden=false;
  statusText(width+' × '+height+' px • '+ext.toUpperCase()+'\n'+(result.file.size/1000).toFixed(3)+' KB'+
    (width>box.w+1||height>box.h+1?'\nबड़ा करने से धुंधलापन आ सकता है।':''));
  $('save').disabled=false;
});
$('save').onclick=()=>run(async()=>{
  if(!result)return;
  const {ext,file}=result;
  if(!window.documentsTool){
    const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download='Jasmine-'+Date.now()+'.'+ext;
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);return;
  }
  const code=await window.documentsTool.save(ext,new Uint8Array(await file.arrayBuffer()));
  statusText(({saved:'नई कॉपी सेव हो गई।',exists:'यह नाम मौजूद है। नया नाम चुनें।',cancel:'सेव रद्द किया।',extension:'फ़ाइल का सही एक्सटेंशन रखें।'})[code]||'सेव नहीं हुआ। दूसरा स्थान चुनें।');
});
$('detect').onclick=()=>run(async()=>{
  if(!src)throw Error('पहले स्कैन खोलें।');
  invalidate();statusText('फोटो खोज रहे हैं…');
  let faces;
  try{faces=await Portrait.find(src);}
  catch{throw Error('लोकल मॉडल नहीं चल पाया। माउस से चयन करें।');}
  if(!faces.length)throw Error('चेहरा नहीं मिला। पेज घुमाएँ या माउस से चयन करें।');
  if(faces.length>1)throw Error('कई चेहरे मिले। सही फोटो माउस से चुनें।');
  select(Portrait.frame(faces[0],src.width,src.height,ratio()||35/45));
  statusText('फोटो चुनी गई। बाल और किनारे जाँचकर प्रीव्यू बनाएं।');
});
function voiceCommand(cmd){
  if(busy||drag)return;
  if(cmd.action==='scan'){
    run(()=>load(new File([cmd.bytes],'scan'+cmd.ext)));
  }else if(cmd.action==='invalid'){
    statusText('30 MB तक की JPG, PNG, WebP या PDF चुनें।');
  }else if(cmd.action==='limit'){
    $('kb').value=cmd.kb;invalidate();
  }else if(cmd.action==='dpi'){
    $('dpi').value=cmd.dpi;invalidate();
  }else if(cmd.action==='size'){
    preset(cmd.w,cmd.h,cmd.unit);
    if(cmd.kb)$('kb').value=cmd.kb;
  }else if(cmd.action==='format'){
    $('format').value=cmd.format;invalidate();
  }else if(['detect','prepare','rotate','next','prev','all','sign','photo','save','pick'].includes(cmd.action)){
    if(cmd.action==='save'&&!result){statusText('पहले प्रीव्यू बनाएं।');return;}
    $(cmd.action).click();
  }
}
window.documentsTool?.onVoice(voiceCommand);
new ResizeObserver(draw).observe(stage);
draw();
