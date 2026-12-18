"use strict";
const {sha256,verifySignature}=require("./digest.js");
const publicKey=require("./release-key.js");
const API="https://api.github.com/repos/avkotds/crystal-upscale/releases";
const WEB="https://github.com/avkotds/crystal-upscale/releases";
const LIMIT=4*1024*1024;
const semver=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
function newer(a,b){
  const parts=v=>{
    if(typeof v!=="string")throw Error();
    const match=semver.exec(v.replace(/^v/,""));
    if(!match)throw Error();
    return match.slice(1).map(Number);
  };
  const left=parts(a),right=parts(b);
  const diff=left.findIndex((v,i)=>v!==right[i]);
  return diff>=0&&left[diff]>right[diff];
}
class UpdateError extends Error{}
const check=(ok,text="Update failed verification.")=>{if(!ok)throw new UpdateError(text);};
const cdn=url=>typeof url==="string"&&/^https:\/\/release-assets\.githubusercontent\.com\/github-production-release-asset\/1502026233\/[a-zA-Z0-9-]+(?:\?[^#\s\\]+)?$/.test(url);
const id=n=>Number.isSafeInteger(n)&&n>0;
async function readBytes(response,max){
  const length=response.headers.get("content-length");
  if(length!==null&&length!==undefined&&length!=="")check(/^\d+$/.test(length)&&Number(length)<=max);
  if(!response.body||typeof response.body.getReader!=="function"){
    check(Number(length)>0);
    const bytes=new Uint8Array(await response.arrayBuffer());
    check(bytes.length===Number(length));return bytes;
  }
  const reader=response.body.getReader(),buf=new Uint8Array(max);
  let offset=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      const chunk=new Uint8Array(value);
      check(chunk.length>0&&chunk.length<=max-offset);
      buf.set(chunk,offset);offset+=chunk.length;
    }
    return buf.slice(0,offset);
  }finally{if(reader.releaseLock)reader.releaseLock();}
}
async function download(request,url,asset){
  const limit=asset?asset.size:128*1024;
  const opts={method:"GET",credentials:"omit",redirect:"manual",
    headers:{Accept:asset?"application/octet-stream":"application/vnd.github+json"}};
  const get=async()=>{
    let r=await request(url,opts);
    // Some UXP versions follow redirects internally. Always validate the
    // reported final URL before consuming a byte, even in manual mode.
    if(asset&&[301,302,303,307,308].includes(r.status)){
      check(r.url===url);
      const to=r.headers.get("location");check(cdn(to));
      r=await request(to,{...opts,redirect:"error"});
      check(r.url===to);
    }
    if(!asset&&r.status===404)throw new UpdateError("No public release yet.");
    if(r.status===403||r.status===429)throw new UpdateError("GitHub limit reached. Try later.");
    if(r.status!==200)throw new UpdateError("Update check unavailable.");
    check(r.url===url||(asset&&cdn(r.url)));
    const bytes=await readBytes(r,limit);
    if(asset){
      check(bytes.length===asset.size&&"sha256:"+sha256(bytes)===asset.digest);
      return bytes;
    }
    // The release body may include non-ASCII text. Only ASCII fields are used.
    let text="";
    for(let i=0;i<bytes.length;i+=4096)text+=String.fromCharCode(...bytes.subarray(i,i+4096));
    return JSON.parse(text);
  };
  let timer;
  try{
    return await Promise.race([get(),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(new UpdateError("Update timed out. Try again.")),20000);
    })]);
  }finally{clearTimeout(timer);}
}
function assetFor(release,name,max){
  const entries=release.assets.filter(a=>a&&a.name===name);
  check(entries.length===1);
  const a=entries[0];
  check(id(a.id)&&a.state==="uploaded"&&a.url===API+"/assets/"+a.id&&
    a.browser_download_url===WEB+"/download/"+release.tag_name+"/"+name&&
    id(a.size)&&a.size<=max&&/^sha256:[0-9a-f]{64}$/.test(a.digest));
  return a;
}
async function update({version,request,storage,shell,progress=()=>{}}){
  let staged,handedOff=false;
  try{
    progress("Checking…");
    const release=await download(request,API+"/latest");
    const tag=release.tag_name;
    check(typeof tag==="string"&&tag.startsWith("v")&&semver.test(tag.slice(1))&&
      release.draft===false&&release.prerelease===false&&id(release.id)&&release.url===API+"/"+release.id&&
      release.html_url===WEB+"/tag/"+tag&&release.author&&release.author.id===240444028);
    if(!newer(tag,version))return "Up to date.";
    check(Array.isArray(release.assets));
    const name="Crystal-Upscale-"+tag.slice(1)+".ccx";
    const pkg=assetFor(release,name,LIMIT);
    const sums=assetFor(release,"SHA256SUMS.txt",256);
    const sig=assetFor(release,"SHA256SUMS.txt.sig",384);
    check(sig.size===384&&new Set([pkg.id,sums.id,sig.id]).size===3);
    progress("Verifying…");
    const bytes=await download(request,sums.url,sums);
    check(String.fromCharCode(...bytes)===pkg.digest.slice(7)+"  "+name+"\n");
    const signature=await download(request,sig.url,sig);
    check(verifySignature(bytes,signature,publicKey),"Invalid update signature.");
    progress("Downloading…");
    const data=await download(request,pkg.url,pkg);
    check(data[0]===80&&data[1]===75&&data[2]===3&&data[3]===4);
    progress("Opening…");
    const tmp=await storage.localFileSystem.getTemporaryFolder();
    const dir=await tmp.createFolder("Crystal-"+Date.now()+"-"+Math.random().toString(36).slice(2));
    staged=await dir.createFile(name,{overwrite:false});
    const binary={format:storage.formats.binary};
    await staged.write(data.buffer,binary);
    const copy=await staged.read(binary);
    check(copy.byteLength===pkg.size&&"sha256:"+sha256(copy)===pkg.digest);
    let error;
    try{
      error=await shell.openPath(staged.nativePath,"Open the signed Crystal Upscale "+tag+" installer in Creative Cloud. Review and approve the update there.");
    }catch(_){error=true;}
    check(error==="","Installer not opened. Allow CCX files and check Creative Cloud.");
    handedOff=true;
    return "Approve "+tag+" in Creative Cloud.";
  }catch(e){
    return e instanceof UpdateError?e.message:"Update check unavailable.";
  }finally{
    if(staged&&!handedOff)try{await staged.delete();}catch(_){}
  }
}
module.exports={update,newer};
