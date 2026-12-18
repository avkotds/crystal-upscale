"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createHash,sign,generateKeyPairSync,randomBytes}=require("node:crypto");
const fs=require("node:fs"),vm=require("node:vm");
const digest=require("../plugin/digest");
const {publicKey,privateKey}=generateKeyPairSync("rsa",{modulusLength:3072});
const modulus=Buffer.from(publicKey.export({format:"jwk"}).n,"base64url").toString("hex");
const hash=b=>createHash("sha256").update(b).digest("hex");
const mod={exports:{}};
vm.runInNewContext(fs.readFileSync(require.resolve("../plugin/update"),"utf8"),{
  module:mod,require:name=>{
    if(name==="./release-key.js")return modulus;
    assert.equal(name,"./digest.js");return digest;
  },setTimeout,clearTimeout,Uint8Array
});
const {update}=mod.exports;
const api="https://api.github.com/repos/avkotds/crystal-upscale/releases";
const web="https://github.com/avkotds/crystal-upscale/releases";
const cdn="https://release-assets.githubusercontent.com/github-production-release-asset/1502026233/file-id?temporary=1";
test("SHA-256 agrees with the platform on padding boundaries and the size cap",()=>{
  for(const size of [0,1,55,56,63,64,65,128,4194304]){
    const bytes=randomBytes(size);assert.equal(digest.sha256(bytes),hash(bytes));
  }
  assert.throws(()=>digest.sha256(new Uint8Array(4194305)));
});
test("the signed release key verifies only exact signed checksum bytes",()=>{
  const b=Buffer.from("test message"),sig=sign("sha256",b,privateKey);
  assert.ok(digest.verifySignature(b,sig,modulus));
  for(const bad of [sig.subarray(1),Buffer.alloc(384),Buffer.alloc(384,255)])assert.equal(digest.verifySignature(b,bad,modulus),false);
  assert.equal(digest.verifySignature(Buffer.from("test message!"),sig,modulus),false);
  assert.equal(digest.verifySignature(b,sig,require("../plugin/release-key")),false);
});
function fixture(mode=""){
  const name="Crystal-Upscale-0.4.9.ccx",tag="v0.4.9";
  const bytes=Buffer.concat([Buffer.from("504b0304","hex"),randomBytes(150)]);
  const sums=Buffer.from(hash(bytes)+"  "+name+"\n"+(mode==="extraLine"?"other":""));
  const sig=sign("sha256",sums,privateKey);
  if(mode==="unsigned")sig[0]^=1;
  const files=[bytes,sums,sig];
  const assets=[name,"SHA256SUMS.txt","SHA256SUMS.txt.sig"].map((name,i)=>({
    name,id:i+1,state:"uploaded",url:api+"/assets/"+(i+1),browser_download_url:web+"/download/"+tag+"/"+name,
    size:files[i].length,digest:"sha256:"+hash(files[i])
  }));
  const release={tag_name:tag,url:api+"/11",id:11,draft:false,prerelease:false,html_url:web+"/tag/"+tag,author:{id:240444028},assets};
  let written,deleted=false;
  const calls=[],opened=[],progress=[];
  const request=async(url,opts)=>{
    calls.push({url,opts});
    if(mode==="offline")throw Error("must not expose network details");
    if(url===api+"/latest")return new ResponseForTest(url,Buffer.from(JSON.stringify(release)));
    if(mode==="hop"||mode==="badHop"||mode==="secondHop"){
      if(url!==cdn)return {url,status:302,headers:{get:()=>mode==="badHop"?cdn.replace(".com/",".com.invalid/"):cdn}};
      if(mode==="secondHop")return {url,status:302,headers:{get:()=>cdn}};
    }
    const original=url===cdn?calls[calls.length-2].url:url;
    const i=Number(original.split("/").pop())-1;
    const b=Buffer.from(files[i]);
    if(i===0&&mode==="corrupt")b[4]^=1;
    return new ResponseForTest(mode==="wrongHost"?cdn.replace("https:","http:"):mode==="wrongRepo"?cdn.replace("1502026233","12"):cdn,b);
  };
  function ResponseForTest(url,bytes){
    this.url=url;this.status=200;this.headers={get:()=>String(bytes.length)};
    this.arrayBuffer=async()=>Uint8Array.from(bytes).buffer;
  }
  const file={nativePath:"sandbox/"+name,write:async b=>{written=Buffer.from(b);},
    read:async()=>mode==="tamper"?Buffer.alloc(1):written,delete:async()=>{deleted=true;}};
  const storage={formats:{binary:1},localFileSystem:{getTemporaryFolder:async()=>({
    createFolder:async()=>({createFile:async n=>{assert.equal(n,name);return file;}})
  })}};
  const shell={openPath:async(path,why)=>{opened.push({path,why});return mode==="blocked"?"denied":"";}};
  const go=(version="0.4.8")=>update({version,request,storage,shell,progress:s=>progress.push(s)});
  return {release,calls,opened,go,bytes,written:()=>written,deleted:()=>deleted,progress};
}
for(const mode of ["follow","hop"])test("verified "+mode+" opens precisely the staged bytes once",async()=>{
  const f=fixture(mode);
  assert.equal(await f.go(),"Approve v0.4.9 in Creative Cloud.");
  assert.equal(f.opened.length,1);assert.deepEqual(f.written(),f.bytes);assert.equal(f.deleted(),false);
  assert.equal(f.opened[0].path,"sandbox/Crystal-Upscale-0.4.9.ccx");
  assert.ok(f.calls.every(({opts})=>opts.credentials==="omit"&&opts.method==="GET"&&Object.keys(opts.headers).join()==="Accept"));
});
for(const mode of ["offline","unsigned","badHop","secondHop","wrongHost","wrongRepo","corrupt","tamper","extraLine"])test(mode+" stops before opening",async()=>{
  const f=fixture(mode);const result=await f.go();
  assert.doesNotMatch(result,/Approve|network details/);assert.equal(f.opened.length,0);
  if(mode==="tamper")assert.ok(f.deleted());
  if(["unsigned","extraLine"].includes(mode))assert.ok(!f.calls.some(c=>c.url.endsWith("/assets/1")));
});
test("cancelled handoff deletes the temporary file without retrying",async()=>{
  const f=fixture("blocked");assert.match(await f.go(),/not opened/);
  assert.equal(f.opened.length,1);assert.ok(f.deleted());
});
test("equal versions and downgrades never download an asset",async()=>{
  for(const current of ["0.4.9","0.5.0","1.0.0"]){
    const f=fixture();assert.equal(await f.go(current),"Up to date.");
    assert.equal(f.calls.length,1);assert.equal(f.opened.length,0);
  }
});
test("reject invalid repository, authors, tags, asset names, URLs, sizes and duplicate assets",async()=>{
  for(const mutate of [
    j=>j.draft=true,j=>j.prerelease=true,j=>j.author.id=42,j=>j.url+="x",j=>j.html_url+="x",
    j=>j.tag_name="v0.04.9",j=>j.tag_name="v0.4.9-beta",j=>j.tag_name="v0.4.9/other",
    j=>j.assets[0].name+=".exe",j=>j.assets[0].size=4194305,j=>j.assets[0].digest="",
    j=>j.assets[0].url+="?redirect",j=>j.assets[1].browser_download_url="http://example.com/",
    j=>j.assets.pop(),j=>j.assets.push(j.assets[0]),j=>j.assets[2].size=0
  ]){
    const f=fixture();mutate(f.release);
    assert.match(await f.go(),/verification/);assert.equal(f.calls.length,1);assert.equal(f.opened.length,0);
  }
});
test("check ignores storage, never opens a browser and coalesces repeat clicks",async()=>{
 const {createSettings}=require("../plugin/settings");
 let calls=0;
 const cfg=createSettings({getItem:()=>assert.fail("key access")},{openExternal:()=>assert.fail("browser")},async()=>{
   calls++;return {status:404};
 });
 const first=cfg.check();assert.equal(await cfg.check(),"Update in progress.");
 await first;assert.equal(calls,1);
});
