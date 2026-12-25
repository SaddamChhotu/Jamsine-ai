'use strict';
const DocEngine = (() => {
  function fit(box, ratio) {
    if (!ratio) return {...box};
    const w = Math.min(box.w, box.h * ratio), h = w / ratio;
    return {x:box.x+(box.w-w)/2,y:box.y+(box.h-h)/2,w,h};
  }
  function dimensions(box,{w,h,unit,dpi,kb}) {
    const scale = {px:1,mm:dpi/25.4,cm:dpi/2.54}[unit];
    if (!Number.isInteger(dpi)||dpi<36||dpi>1200) throw Error('DPI 36 से 1200 तक दें।');
    if (!Number.isInteger(kb)||kb<0||kb>64000) throw Error('KB की सीमा सही करें।');
    if (!scale || ![w,h].every(n=>Number.isFinite(n)&&n>=0&&(unit!=='px'||Number.isInteger(n))))
      throw Error('सही माप दें। पिक्सेल में पूर्ण अंक चाहिए।');
    const width=Math.round(w ? w*scale : h ? h*scale*box.w/box.h : box.w);
    const height=Math.round(h ? h*scale : w ? w*scale*box.h/box.w : box.h);
    if (!(width>=1 && height>=1 && width<=10000 && height<=10000 && width*height<=16000000))
      throw Error('आउटपुट 1 से 10,000 px और कुल 16 मेगापिक्सेल तक रखें।');
    return {width,height,limit:kb*1000||64000000};
  }

  // Single raster page. No source PDF metadata, hidden text or other pages are copied.
  function pdf(jpg,w,h,dpi) {
    const parts=[], offsets=[0];
    let size=0;
    function push(value) {
      const bytes=typeof value==='string'?new TextEncoder().encode(value):value;
      parts.push(bytes); size+=bytes.length;
    }
    function object(id,body) { offsets.push(size);push(id+' 0 obj\n'+body+'\nendobj\n'); }
    const pw=(72*w/dpi).toFixed(4), ph=(72*h/dpi).toFixed(4);
    push('%PDF-1.4\n');
    object(1,'<< /Type /Catalog /Pages 2 0 R >>');
    object(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    object(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+pw+' '+ph+'] /Resources << /XObject << /Im 5 0 R >> >> /Contents 4 0 R >>');
    const draw='q '+pw+' 0 0 '+ph+' 0 0 cm /Im Do Q\n';
    object(4,'<< /Length '+draw.length+' >>\nstream\n'+draw+'endstream');
    offsets.push(size);
    push('5 0 obj\n<< /Type /XObject /Subtype /Image /Width '+w+' /Height '+h+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpg.length+' >>\nstream\n');
    push(jpg);push('\nendstream\nendobj\n');
    const xref=size;
    push('xref\n0 6\n0000000000 65535 f \n');
    for (const offset of offsets.slice(1)) push(String(offset).padStart(10,'0')+' 00000 n \n');
    push('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }

  function density(bytes,dpi,png) {
    const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
    if (!png) {
      if (data.getUint32(6)!==0x4a464946) throw Error('JPG DPI उपलब्ध नहीं है।');
      bytes[13]=1;data.setUint16(14,dpi);data.setUint16(16,dpi);
      return bytes;
    }
    const chunk=new Uint8Array(21), view=new DataView(chunk.buffer);
    view.setUint32(0,9);view.setUint32(4,0x70485973);
    view.setUint32(8,Math.round(dpi/0.0254));view.setUint32(12,view.getUint32(8));chunk[16]=1;
    let crc=-1;
    for(const b of chunk.subarray(4,17)){
      crc^=b;
      for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    view.setUint32(17,~crc);
    for(let i=8;i+12<=bytes.length;i+=12+data.getUint32(i)){
      const type=data.getUint32(i+4);
      if(type===0x70485973){bytes.set(chunk,i);return bytes;}
      if(type===0x49444154){
        const out=new Uint8Array(bytes.length+chunk.length);
        out.set(bytes.subarray(0,i));out.set(chunk,i);out.set(bytes.subarray(i),i+21);
        return out;
      }
    }
    throw Error('PNG तैयार नहीं हुआ।');
  }
  async function encode(canvas,ext,dpi,limit) {
    const png=ext==='png', mime=png?'image/png':'image/jpeg';
    async function attempt(q){
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,mime,q/100));
      if(!blob)throw Error('छोटे माप आज़माएँ।');
      const bytes=density(new Uint8Array(await blob.arrayBuffer()),dpi,png);
      const image=new Blob([bytes],{type:mime});
      return {image,file:ext==='pdf'?pdf(bytes,canvas.width,canvas.height,dpi):image};
    }
    let result=await attempt(96);
    if(result.file.size<=limit)return result;
    let best=null,lo=10,hi=95;
    while(!png && lo<=hi){
      const mid=(lo+hi)>>1; result=await attempt(mid);
      if(result.file.size<=limit){best=result;lo=mid+1;}else hi=mid-1;
    }
    if(!best)throw Error('इस सीमा में फ़ाइल नहीं बनी। माप घटाएँ, KB बढ़ाएँ या JPG चुनें।');
    return best;
  }
  return {fit,dimensions,encode,pdf};
})();
if(typeof module!=='undefined')module.exports=DocEngine;
