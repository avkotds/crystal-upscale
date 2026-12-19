const test=require("node:test"),assert=require("node:assert/strict");
const {createSettings,VERSION,newer}=require("../plugin/settings.js");
function fixture(handler){
 let data,opened;
 const secure={getItem:async()=>data,setItem:async(_,v)=>{data=Buffer.from(v);},removeItem:async()=>{data=undefined;}};
 const actions=createSettings(secure,{openExternal:async url=>{opened=url;}},handler);
 return {actions,opened:()=>opened};
}
test("version and semver ordering are consistent",()=>{
 assert.equal(require("../plugin/manifest.json").version,VERSION);
 assert.equal(newer("v0.10.0","0.9.9"),true);
 assert.equal(newer("v0.2.0","0.2.0"),false);
 assert.throws(()=>newer("v1.0.0/../../redirect","0.2.0"));
});
test("secure store round trip, non-billable verification, GitHub gets no token",async()=>{
 const requests=[];
 const {actions,opened}=fixture(async(url,options)=>{
  requests.push({url,options});
  return {ok:true,status:200,json:async()=>({username:"fixture",tag_name:"v0.5.0",html_url:"https://invalid.example/untrusted"})};
 });
 await actions.save("fake-token");assert.equal(await actions.read(),"fake-token");
 await actions.save("test-replacement");assert.equal(requests.length,0);
 assert.match(await actions.verify(),/verified/);assert.match(await actions.check(),/failed verification/);
 assert.equal(requests[0].url,"https://api.replicate.com/v1/account");
 assert.equal(requests[0].options.headers.Authorization,"Bearer test-replacement");
 assert.ok(requests.every(x=>x.options.method==="GET"));
 assert.equal(requests[0].options.redirect,"error");assert.equal(requests[1].options.redirect,"manual");
 assert.equal(requests[1].options.headers.Authorization,undefined);
 assert.equal(opened(),undefined);
 await actions.forget();assert.equal(await actions.read(),"");
});
test("missing release, rate limit, offline and request errors avoid leaking secrets",async()=>{
 for(const [status,pattern] of [[404,/No public/],[403,/limit/],[500,/unavailable/]]){
  const {actions}=fixture(async()=>({status,ok:false}));
  assert.match(await actions.check(),pattern);
 }
 const {actions}=fixture(async()=>{throw Error("sensitive test payload");});
 await actions.save("test-token");
 assert.doesNotMatch(await actions.verify(),/sensitive/);
 assert.match(await actions.check(),/unavailable/);
});
test("no persistent plaintext fallback",async()=>{
 const a=createSettings({setItem:async()=>{throw Error("private");}}, {},()=>{throw Error();});
 await assert.rejects(a.save("test-token"),/Secure storage unavailable/);
});
test("Billing only opens the fixed Replicate account page and never reads a key",async()=>{
 let url;const actions=createSettings({getItem:()=>assert.fail("Unexpected credential access")},{openExternal:async v=>{url=v;}},()=>assert.fail("Unexpected HTTP request"));
 assert.equal(await actions.billing(),"");assert.equal(url,"https://replicate.com/account/billing");
});
test("a write requires matching confirmation and failures never expose storage details",async()=>{
 const value="sample-dummy";
 for(const failure of ["write","read","mismatch"]){
   const secure={
     async setItem(){if(failure==="write")throw Error(value);},
     async getItem(){if(failure==="read")throw Error(value);return Buffer.from("old-dummy");}
   };
   const expected=failure==="write"?"Secure storage unavailable. Token not saved.":"Could not confirm save. Try again.";
   await assert.rejects(createSettings(secure,{}).save(value),{message:expected});
 }
});
test("rejection, bad account data, redirects and service errors cannot verify",async()=>{
 for(const response of [{status:401},{status:403},{status:429},{status:503},{status:200,ok:true,redirected:true,json:async()=>({username:"fixture"})},{status:200,ok:true,json:async()=>({})}]){
  const {actions}=fixture(async()=>response);
  assert.doesNotMatch(await actions.verify("draft-fixture"),/verified/i);
 }
});
test("Forget requires proof of deletion and verification cannot survive removal",async()=>{
 const {actions}=fixture(async()=>{await actions.forget();return {ok:true,status:200,json:async()=>({username:"fixture"})};});
 await actions.save("stored-fixture");assert.doesNotMatch(await actions.verify(),/verified/i);
 const stuck=createSettings({removeItem:async()=>{},getItem:async()=>Buffer.from("stored-fixture")},{});
 await assert.rejects(stuck.forget(),/Could not clear/);
});
