"use strict";
const VERSION="0.4.7";
const REPO="avkotds/crystal-upscale";
const RELEASES="https://github.com/"+REPO+"/releases";
const KEY="crystal.replicate";
function newer(a,b){
  const valid=/^v?(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
  if(!valid.test(a)||!valid.test(b))throw Error("Unexpected version");
  const left=a.match(valid).slice(1).map(Number),right=b.match(valid).slice(1).map(Number);
  const diff=left.findIndex((v,i)=>v!==right[i]);
  return diff>=0&&left[diff]>right[diff];
}
async function timed(request,url,options){
  let timer;
  try{
    return await Promise.race([request(url,options),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Timeout")),9000);})]);
  }finally{clearTimeout(timer);}
}
function createSettings(secure,shell,request=fetch){
  async function read(){
    const bytes=await secure.getItem(KEY);
    return bytes?String.fromCharCode(...new Uint8Array(bytes)):"";
  }
  async function save(value){
    value=value.trim();
    if(!/^[a-zA-Z0-9_-]{8,256}$/.test(value))throw Error("Enter a valid token.");
    try{await secure.setItem(KEY,value);}
    catch(_){throw Error("Secure storage unavailable. Token not saved.");}
    let confirmed=false;
    try{confirmed=(await read())===value;}catch(_){/* Never surface storage error details. */}
    if(!confirmed)throw Error("Could not confirm save. Try again.");
    return "Token saved on this device.";
  }
  async function forget(){
    try{await secure.removeItem(KEY);}
    catch(_){throw Error("Could not clear secure storage.");}
    return "Token removed from this device.";
  }
  async function verify(){
    try{
      const token=await read();
      if(!token)return "Save a token first.";
      const r=await timed(request,"https://api.replicate.com/v1/account",
        {method:"GET",headers:{Authorization:"Bearer "+token},redirect:"error"});
      if(r.status===401||r.status===403)return "Replicate rejected this token.";
      return r.ok?"Token verified.":"Replicate unavailable. Try later.";
    }catch(_){return "Could not verify. Check your connection.";}
  }
  async function check(){
    try{
      const r=await timed(request,"https://api.github.com/repos/"+REPO+"/releases/latest",
        {method:"GET",headers:{Accept:"application/vnd.github+json"},redirect:"error"});
      if(r.status===404)return "No public release yet.";
      if(r.status===403||r.status===429)return "GitHub limit reached. Try later.";
      if(!r.ok)throw Error();
      const release=await r.json();
      if(release.draft||release.prerelease||typeof release.tag_name!=="string") throw Error();
      return newer(release.tag_name,VERSION)?"Update "+release.tag_name+" available.":"Up to date.";
    }catch(_){return "Update check unavailable.";}
  }
  async function open(){
    try{
      const err=await shell.openExternal(RELEASES,"Review the Crystal Upscale release and choose whether to install it.");
      if(err)throw Error();
      return "Review the CCX in Creative Cloud before installing.";
    }catch(_){return "Could not open the release page.";}
  }
  async function billing(){
    try{
      const err=await shell.openExternal("https://replicate.com/account/billing","Review your balance on Replicate.");
      if(err)throw Error();
      return "";
    }catch(_){return "Could not open Billing.";}
  }
  return {read,save,forget,verify,check,open,billing};
}
module.exports={createSettings,VERSION,newer,RELEASES};