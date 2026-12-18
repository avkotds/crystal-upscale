"use strict";
const MODEL = "philz1337x/crystal-upscaler";
const API = "https://api.replicate.com/v1";
// Replicate output-pixel tiers. The caps in sizeIssue are local memory limits.
const TIERS = [[4400000,5],[8800000,10],[17600000,20],[27500000,40],
  [55000000,80],[110000000,160],[Infinity,320]];
function price(pixels){
  return "$"+(TIERS.find(([limit])=>pixels<=limit)[1]/100).toFixed(2);
}
function plan(width,height,scale=1,creativity=8,cap=1280) {
  if (![width,height].every(n=>Number.isInteger(n)&&n>0)) throw Error("Choose a layer with visible pixels.");
  if (![1,2,3,4].includes(scale)) throw Error("Choose 1×, 2×, 3× or 4×.");
  if (!Number.isFinite(creativity)||creativity<0||creativity>10) throw Error("Use creativity 0–10.");
  if(cap!==1280&&cap!==1920)throw Error("Choose HD or Full HD.");
  const ratio=Math.min(1,cap/Math.max(width,height));
  const x=Math.round(width*ratio), y=Math.round(height*ratio);
  if (Math.min(x,y)<1) throw Error("Layer is too thin for this size.");
  const pixels=x*y*scale*scale;
  return {scale,creativity,x,y,width:x*scale,height:y*scale,pixels,cost:price(pixels)};
}
function sizeIssue(job){
  if(Math.max(job.width,job.height)>8192||job.width*job.height>36000000)
    return "Limit: 8,192 px per side and 36 MP. Lower scale or tap the size.";
  return "";
}
function planFor(s,scale=1,creativity=8,mode="canvas"){
  // Accept the earlier boolean canvas flag for existing callers.
  if(typeof mode==="boolean")mode=mode?"canvas":"hd";
  if(!["hd","fhd","canvas"].includes(mode))throw Error("Choose an input size.");
  const canvas=mode==="canvas";
  const cap=mode==="fhd"?1920:1280;
  const base=plan(s.width,s.height,scale,creativity,cap);
  const cw=s.canvasWidth,ch=s.canvasHeight;
  if(![cw,ch].every(n=>Number.isInteger(n)&&n>0))throw Error("Canvas dimensions unavailable.");
  const job={...base,mode,canvas,frameWidth:s.width,frameHeight:s.height};
  if(canvas){
    const width=cw*scale,height=ch*scale,pixels=width*height;
    Object.assign(job,{x:cw,y:ch,width,height,pixels,cost:price(pixels)});
  }else{
    // A slightly oversize or transformed video layer should still yield a
    // standard video frame. Fit it on a transparent duplicate without trimming.
    const long=Math.max(s.width,s.height),short=Math.min(s.width,s.height);
    if(long>=cap*0.99&&Math.abs(short*16-long*9)<=long*9*0.01){
      const wide=s.width>=s.height;
      const large=Math.max(cap,long,Math.round(short*16/9));
      const small=Math.max(short,Math.round(large*9/16));
      const x=wide?cap:cap*9/16,y=wide?cap*9/16:cap;
      const pixels=x*y*scale*scale;
      Object.assign(job,{frameWidth:wide?large:small,frameHeight:wide?small:large,
        x,y,width:x*scale,height:y*scale,pixels,cost:price(pixels)});
    }
  }
  job.blocked=sizeIssue(job);
  const spanX=Math.max(cw,s.left+s.width)-Math.min(0,s.left);
  const spanY=Math.max(ch,s.top+s.height)-Math.min(0,s.top);
  if(canvas&&(spanX>cw||spanY>ch)){
    const right=s.left+s.width,bottom=s.top+s.height;
    if(right<=0||bottom<=0||s.left>=cw||s.top>=ch){
      job.blocked="This layer is entirely outside the canvas. Tap the size to use the whole layer.";
    }else{
      const cuts=[[-s.left,"left"],[right-cw,"right"],[-s.top,"top"],[bottom-ch,"bottom"]]
        .filter(([n])=>n>0).map(([n,side])=>n+" px on the "+side);
      const reasons=[];
      if(s.width>cw)reasons.push((s.width-cw)+" px wider");
      if(s.height>ch)reasons.push((s.height-ch)+" px taller");
      const reason=reasons.length?"Your layer is "+reasons.join(" and ")+" than the canvas.":
        "Part of your layer is outside the canvas.";
      const last=cuts.pop();
      job.cropWarning=reason+" The upload will crop "+(cuts.length?cuts.join(", ")+" and ":"")+last+".";
    }
  }
  if(!canvas&&(Math.max(spanX,spanY)>16384||spanX*spanY>36000000))
    job.blocked="Layer is too far outside the canvas to prepare safely.";
  if(Math.max(cw,ch,job.frameWidth,job.frameHeight)>16384||Math.max(cw*ch,job.frameWidth*job.frameHeight)>36000000)
    job.blocked="Source exceeds the 36 MP or 16,384 px working limit.";
  return job;
}
const table=Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++) n=(n&1)?(0xedb88320^(n>>>1)):n>>>1;
  return n>>>0;
});
function inspectPNG(buffer,width,height) {
  const b=new Uint8Array(buffer), view=new DataView(b.buffer,b.byteOffset,b.byteLength);
  if (![137,80,78,71,13,10,26,10].every((v,i)=>v===b[i])) throw Error("Expected an original PNG. Nothing placed.");
  let data=false,alpha=false;
  for(let i=8;i+12<=b.length;){
    const n=view.getUint32(i), end=i+n+8;
    if(end+4>b.length) break;
    const tag=String.fromCharCode(b[i+4],b[i+5],b[i+6],b[i+7]);
    if(i===8 && (tag!=="IHDR" || n!==13)) throw Error("Invalid PNG header.");
    let crc=-1;
    for(let j=i+4;j<end;j++) crc=(crc>>>8)^table[(crc^b[j])&255];
    if(((crc^-1)>>>0)!==view.getUint32(end)) throw Error("PNG checksum failed.");
    if(tag==="IHDR") {
      const w=view.getUint32(i+8),h=view.getUint32(i+12);
      if(i!==8 || w!==width || h!==height) throw Error("PNG is "+w+"×"+h+". Expected "+width+"×"+height+".");
      alpha=[4,6].includes(b[25]);
    }
    if(tag==="acTL") throw Error("Animated PNG not supported.");
    if(tag==="tRNS") alpha=true;
    if(tag==="IDAT" && n>0) data=true;
    if(tag==="IEND" && !n && data && end+4===b.length) return {width,height,alpha};
    i=end+4;
  }
  throw Error("Incomplete PNG.");
}
function equalBytes(a,b){
  const x=new Uint8Array(a),y=new Uint8Array(b);
  if(x.length!==y.length) return false;
  for(let i=0;i<x.length;i++) if(x[i]!==y[i]) return false;
  return true;
}
function id(s){
  if(!/^[A-Za-z0-9_-]+$/.test(s||"")) throw Error("Invalid Replicate ID.");
  return s;
}
function uploadID(s){
  // Replicate Files may include the uploaded PNG extension. Keep prediction IDs strict.
  if(typeof s!=="string" || !/^[a-zA-Z0-9_-]+(?:\.png)?$/.test(s)) throw Error("Invalid Replicate file ID.");
  return s;
}
function multipart(buffer){
  const boundary="----crystal"+Date.now().toString(16)+Math.random().toString(16).slice(2);
  const start='--'+boundary+'\r\nContent-Disposition: form-data; name="content"; filename="layer.png"\r\nContent-Type: image/png\r\n\r\n';
  const end="\r\n--"+boundary+"--\r\n";
  const body=new Uint8Array(start.length+buffer.byteLength+end.length);
  body.set(start.split("").map(c=>c.charCodeAt(0)));
  body.set(new Uint8Array(buffer),start.length);
  body.set(end.split("").map(c=>c.charCodeAt(0)),start.length+buffer.byteLength);
  return {body:body.buffer,headers:{"Content-Type":"multipart/form-data; boundary="+boundary}};
}
async function run({token,input,job,request=fetch,wait=ms=>new Promise(r=>setTimeout(r,ms)),progress=()=>{},pending,record=()=>{}}) {
  if(!token) throw Error("Add your Replicate token in Settings.");
  async function api(path,options={}) {
    const headers={Authorization:"Bearer "+token,...options.headers};
    let r;
    try{r=await request(API+path,{...options,headers,redirect:"error"});}
    catch(_){throw Error("Connection to Replicate failed.");}
    if(r.status===422) throw Error("Replicate rejected the request (422). Check the model and inputs.");
    if(!r.ok) throw Error(r.status===401?"Check your Replicate token.":"Replicate HTTP "+r.status+".");
    if(r.status===204)return null;
    try{return await r.json();}catch(_){throw Error("Unexpected Replicate response.");}
  }
  let fileID, pred,done=false;
  try{
    if(pending){
      fileID=uploadID(pending.fileID);
      pred=await api("/predictions/"+id(pending.id));
    } else {
      if(job.blocked||sizeIssue(job))throw Error(job.blocked||sizeIssue(job));
      if(input.byteLength>80*1024*1024)throw Error("PNG exceeds the 80 MiB upload limit.");
      inspectPNG(input,job.x,job.y);
      progress("Uploading layer…");
      const file=await api("/files",{method:"POST",...multipart(input)});
      fileID=uploadID(file.id);
      if(!file.urls || file.urls.get!==API+"/files/"+fileID) throw Error("Unexpected upload URL.");
      progress("Starting Crystal…");
      const body=JSON.stringify({input:{image:file.urls.get,scale_factor:job.scale,output_format:"png",creativity:job.creativity}});
      // Never retry a potentially billable POST.
      pred=await api("/models/"+MODEL+"/predictions",{method:"POST",body,headers:{"Content-Type":"application/json"}});
      record({id:id(pred.id),fileID});
    }
    for(let attempt=0;["starting","processing","queued"].includes(pred.status);attempt++){
      if(attempt>=150) throw Error("Still running. Resume from the panel menu.");
      progress("Upscaling "+job.scale+"×…");
      await wait(1800);
      pred=await api("/predictions/"+id(pred.id));
    }
    done=true;
    if(pred.status!=="succeeded") {
      record(null);
      throw Error("Crystal "+(pred.status==="canceled"?"canceled.":"failed. Check Replicate."));
    }
    if(typeof pred.output!=="string" || !/^https:\/\/(?:[a-z0-9-]+\.)*replicate\.delivery\//i.test(pred.output))
      throw Error("Unexpected Crystal output URL.");
    progress("Checking PNG…");
    let response;
    try{response=await request(pred.output);}catch(_){throw Error("PNG download failed.");}
    if(!response.ok) throw Error("Download failed. Resume from the panel menu.");
    const limit=288*1024*1024;
    if(response.headers&&response.headers.get&&Number(response.headers.get("content-length"))>limit)throw Error("PNG exceeds the download limit.");
    const bytes=await response.arrayBuffer();
    if(bytes.byteLength>limit)throw Error("PNG exceeds the download limit.");
    const meta=inspectPNG(bytes,job.width,job.height);
    return {bytes,meta};
  } finally {
    if(fileID && (done || (!pred && !pending))) {
      try{ await api("/files/"+fileID,{method:"DELETE"}); }catch(_){/* Temporary uploads also expire. */}
    }
  }
}
module.exports={MODEL,plan,planFor,price,inspectPNG,equalBytes,run};
