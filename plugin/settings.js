"use strict";
const VERSION="0.4.17";
const {newer,update}=require("./update.js");
const KEY="crystal.replicate";
async function timed(request,url,options){
  let timer;
  try{
    return await Promise.race([request(url,options),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Timeout")),9000);})]);
  }finally{clearTimeout(timer);}
}
function createSettings(secure,shell,request=fetch,storage){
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
    try{await secure.removeItem(KEY);if(await read())throw Error();}
    catch(_){throw Error("Could not clear secure storage.");}
    return "Token removed from this device.";
  }
  async function verify(draft){
    try{
      const stored=draft===undefined;
      const token=stored?await read():draft;
      if(!token)return "Enter a token first.";
      if(typeof token!=="string"||!/^[a-zA-Z0-9_-]{8,256}$/.test(token))return "Invalid token format.";
      const r=await timed(request,"https://api.replicate.com/v1/account",
        {method:"GET",cache:"no-store",headers:{Authorization:"Bearer "+token,"Cache-Control":"no-cache"},redirect:"error"});
      if(r.status===401||r.status===403)return "Replicate rejected this token.";
      if(!r.ok||r.status!==200||r.redirected)return "Replicate unavailable. Try later.";
      const account=await r.json();
      if(!account||typeof account.username!=="string"||!account.username.trim())return "Could not verify token.";
      if(stored&&(await read())!==token)return "Saved token changed.";
      return stored?"Saved token verified.":"Token verified. Save to use it.";
    }catch(_){return "Could not verify. Check your connection.";}
  }
  let updating=false;
  async function check(progress){
    if(updating)return "Update in progress.";
    updating=true;
    try{return await update({version:VERSION,request,storage,shell,progress});}
    finally{updating=false;}
  }
  async function billing(){
    try{
      const err=await shell.openExternal("https://replicate.com/account/billing","Review your balance on Replicate.");
      if(err)throw Error();
      return "";
    }catch(_){return "Could not open Billing.";}
  }
  return {read,save,forget,verify,check,billing};
}
module.exports={createSettings,VERSION,newer};