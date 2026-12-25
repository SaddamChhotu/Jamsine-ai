'use strict';
// Locate a face only. No embeddings, identity lookup or persistent scan history.
const Portrait=(()=>{
  function frame(face,width,height,ratio){
    const cx=face.x+face.w/2,cy=face.y+face.h*.62;
    const h=Math.min(height,width/ratio,Math.max(face.h*1.85,face.w*1.7/ratio));
    const w=h*ratio;
    return {x:Math.max(0,Math.min(width-w,cx-w/2)),y:Math.max(0,Math.min(height-h,cy-h/2)),w,h};
  }
  async function find(source){
    const {FilesetResolver,FaceLandmarker}=await import('./vision.mjs');
    const root=new URL('../../../dist/',location.href).href;
    const resolver=await FilesetResolver.forVisionTasks(root+'mediapipe/wasm');
    const detector=await FaceLandmarker.createFromOptions(resolver,{
      baseOptions:{modelAssetPath:root+'facelock/face_landmarker.task',delegate:'CPU'},
      runningMode:'IMAGE',numFaces:5,minFaceDetectionConfidence:0.55,minFacePresenceConfidence:0.55
    });
    const faces=[],tile=document.createElement('canvas'),g=tile.getContext('2d');
    const W=source.width,H=source.height;
    function inspect(x,y,w,h){
      const s=Math.min(1,900/Math.max(w,h));
      tile.width=Math.ceil(w*s);tile.height=Math.ceil(h*s);
      g.drawImage(source,x,y,w,h,0,0,tile.width,tile.height);
      for(const points of detector.detect(tile).faceLandmarks){
        const xs=points.map(p=>x+p.x*w),ys=points.map(p=>y+p.y*h);
        const left=Math.min(...xs),top=Math.min(...ys);
        const f={x:left,y:top,w:Math.max(...xs)-left,h:Math.max(...ys)-top};
        if(f.w<12||f.h<12||f.x<0||f.y<0||f.x+f.w>W||f.y+f.h>H)continue;
        if(!faces.some(b=>Math.abs(b.x+b.w/2-f.x-f.w/2)<.55*Math.max(b.w,f.w)&&
          Math.abs(b.y+b.h/2-f.y-f.h/2)<.55*Math.max(b.h,f.h)))faces.push(f);
      }
    }
    try{
      inspect(0,0,W,H);
      // Overlap tiles for small photos on A4 scans.
      const side=Math.min(W,H,Math.max(W,H)*.42);
      const nx=Math.ceil((W-side)/(.7*side)),ny=Math.ceil((H-side)/(.7*side));
      if((nx+1)*(ny+1)<=24&&Math.max(W,H)>540){
        for(let i=0;i<=nx&&faces.length<2;i++)for(let j=0;j<=ny&&faces.length<2;j++){
          inspect((W-side)*i/(nx||1),(H-side)*j/(ny||1),side,side);
          await new Promise(resolve=>setTimeout(resolve,0));
        }
      }
      return faces;
    }finally{detector.close();tile.width=tile.height=1;}
  }
  return {frame,find};
})();
if(typeof module!=='undefined')module.exports=Portrait;
