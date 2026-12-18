"use strict";
const VERSION="0.4.12";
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