const {test}=require("node:test");
const assert=require("node:assert/strict");
const {png}=require("./synthetic.js");
const {plan,price,run,equalBytes,inspectPNG}=require("../plugin/crystal");
const job=plan(1920,1080,2),input=png(job.x,job.y),output=png(job.width,job.height);
test("1280 long edge with 2× default, 3× UHD and 4× square",()=>{
 assert.deepEqual(job,{scale:2,x:1280,y:720,width:2560,height:1440,pixels:3686400,cost:"$0.05",creativity:8});
 assert.deepEqual(plan(1920,1080,3,10),{scale:3,x:1280,y:720,width:3840,height:2160,pixels:8294400,cost:"$0.10",creativity:10});
 const s=plan(2000,2000,4);assert.deepEqual([s.width,s.height,s.cost],[5120,5120,"$0.40"]);
});
test("portrait, square, small input, 3:2 and odd dimensions",()=>{
 for(const [w,h,x,y,cost] of [[1080,1920,720,1280,"$0.05"],[2000,2000,1280,1280,"$0.10"],[800,600,800,600,"$0.05"],[2400,1600,1280,853,"$0.05"],[1501,997,1280,850,"$0.05"]]){
   const p=plan(w,h);assert.deepEqual([p.x,p.y,p.cost],[x,y,cost]);
   assert.ok(Math.abs(p.x*h-p.y*w)<=Math.max(w,h)*0.5);
 }
});
test("inclusive billing thresholds",()=>{
 for(const [boundary,a,b] of [[4400000,"$0.05","$0.10"],[8800000,"$0.10","$0.20"],[17600000,"$0.20","$0.40"],[27500000,"$0.40","$0.80"],[55000000,"$0.80","$1.60"],[110000000,"$1.60","$3.20"]]){
 assert.equal(price(boundary),a);assert.equal(price(boundary+1),b);}
});
test("reject bad source, factor or creativity",()=>{
 for(const args of [[0,90,2],[9,1,1],[9,1,5],[9,1,2.1],[1,1,2,11],[1,1,2,-1],[1,1,2,NaN]])assert.throws(()=>plan(...args));
});
test("reject JPEG, wrong size, corrupt data and incomplete PNG",()=>{
 const damaged=output.slice(0);new Uint8Array(damaged)[45]^=1;
 for(const b of [Uint8Array.from([255,216,255,224]).buffer,input,damaged,output.slice(0,-5)])assert.throws(()=>inspectPNG(b,job.width,job.height));
});
function service(override={}){
 const history=[];
 const fileID=override.fileID??"f";
 const request=async(url,opt={})=>{
   const path=url.split("/v1")[1]||url;
   history.push([path,opt.method||"GET"]);
   const ok=data=>({ok:true,json:async()=>data});
   if(path.startsWith("https://")){
     assert.equal(opt.headers,undefined);
     return {ok:true,arrayBuffer:async()=>override.bytes||output};
   }
   assert.equal(opt.headers.Authorization,"Bearer mock");
   if(path==="/files"){
     assert.ok(Buffer.from(opt.body).includes(Buffer.from(input)));
     assert.match(opt.headers["Content-Type"],/^multipart\/form-data; boundary=/);
     return ok({id:fileID,urls:{get:override.fileUrl||"https://api.replicate.com/v1/files/"+fileID}});
   }
   if(path==="/models/philz1337x/crystal-upscaler/predictions"){
     assert.deepEqual(JSON.parse(opt.body),{input:{image:"https://api.replicate.com/v1/files/"+fileID,scale_factor:2,creativity:8,output_format:"png"}});
     if(override.invalid)return {ok:false,status:422};
     if(override.fail) throw Error("connection reset");
     return ok({id:"p",status:"starting"});
   }
   if(path==="/predictions/p")return ok({id:"p",status:"succeeded",output:override.url||"https://sub.replicate.delivery/file.png"});
   if(path==="/files/"+fileID&&opt.method==="DELETE") return {ok:true,status:204};
   throw Error("unexpected request");
 };
 return {history,args:{request,token:"mock",input,job,wait:async()=>{}}};
}
test("upload, predict, poll, original PNG bytes, cleanup, no bearer on delivery",async()=>{
 const s=service();const res=await run(s.args);
 assert.ok(equalBytes(res.bytes,output));
 assert.deepEqual(s.history.map(x=>x[1]),["POST","POST","GET","GET","DELETE"]);
});
test("unexpected delivery domains and non-PNG bytes fail closed",async()=>{
 for(const args of [{url:"https://replicate.delivery.bad.com/mock.png"},{url:"http://replicate.delivery/test.png"},{bytes:new ArrayBuffer(8)}]) await assert.rejects(run(service(args).args));
});
test("no automatic retry after uncertain billable submission",async()=>{
 const s=service({fail:true});await assert.rejects(run(s.args));
 assert.equal(s.history.filter(([path])=>path==="/models/philz1337x/crystal-upscaler/predictions").length,1);
});
test("resume never creates another prediction",async()=>{
 const s=service();await run({...s.args,pending:{fileID:"f",id:"p"}});
 assert.equal(s.history.filter(([,method])=>method==="POST").length,0);
});
test("no token or invalid input means no requests",async()=>{
 const s=service();await assert.rejects(run({...s.args,token:""}));await assert.rejects(run({...s.args,input:output}));assert.equal(s.history.length,0);
});
const {planFor}=require("../plugin/crystal.js");
const offset={width:320,height:180,left:78,top:52,canvasWidth:1920,canvasHeight:1080};
test("original uses document coordinates, normal uses layer size without enlargement",()=>{
 const a=planFor(offset,2,8,false),b=planFor(offset,2,8,true);
 assert.deepEqual([a.x,a.y,a.width,a.height,a.cost],[320,180,640,360,"$0.05"]);
 assert.deepEqual([b.x,b.y,b.width,b.height,b.cost],[1920,1080,3840,2160,"$0.10"]);
 assert.equal(b.blocked,"");
});
test("4K input at 2x is valid, oversized output or fully off-canvas selection blocks before upload",async()=>{
 const s={...offset,canvasWidth:3840,canvasHeight:2160};
 const valid=planFor(s,2,8,true);
 assert.equal(valid.blocked,"");assert.equal(valid.cost,"$0.80");
 for(const job of [planFor(s,3,8,true),planFor({...s,left:-320},2,8,true),planFor({...s,canvasWidth:5000},2,8,true),planFor({...s,canvasWidth:40000},2,8,false)]){
   assert.ok(job.blocked);
   const mock=service();await assert.rejects(run({...mock.args,job}));assert.equal(mock.history.length,0);
 }
});
test("small and odd canvases are exact",()=>{
 for(const [w,h] of [[640,360],[997,1501],[1537,1537]]){
 const j=planFor({...offset,canvasWidth:w,canvasHeight:h},2,8,true);
 assert.deepEqual([j.x,j.y,j.width,j.height,j.blocked],[w,h,2*w,2*h,""]);
 }
});
test("Files accepts a .png suffix on create, cleanup and resume",async()=>{
 const fileID="a".repeat(48)+".png";
 for(const pending of [undefined,{fileID,id:"p"}]){
   const s=service({fileID});await run({...s.args,pending});
   assert.deepEqual(s.history.at(-1),["/files/"+fileID,"DELETE"]);
   assert.equal(s.history.filter(([p])=>p==="/models/philz1337x/crystal-upscaler/predictions").length,pending?0:1);
 }
});
test("malformed file IDs and mismatched upload URLs never submit",async()=>{
 for(const args of ["..","/","a/b","a..png","a.jpg","x.png?","a%2Fp","a.png\n"].map(fileID=>({fileID})).concat({fileUrl:"https://api.replicate.com/v1/files/other"})){
   const s=service(args);await assert.rejects(run(s.args));
   assert.equal(s.history.some(([p])=>p==="/models/philz1337x/crystal-upscaler/predictions"),false);
 }
});

test("rejected model request cleans the file and never tries a second endpoint",async()=>{
 const s=service({invalid:true,fileID:"layer.png"});
 await assert.rejects(run(s.args),/rejected the request \(422\)/);
 assert.deepEqual(s.history,[["/files","POST"],["/models/philz1337x/crystal-upscaler/predictions","POST"],["/files/layer.png","DELETE"]]);
});

test("Full HD caps the selected layer, preserving aspect and avoiding enlargement",()=>{
 for(const [w,h,x,y,cost] of [
   [1920,1080,1920,1080,"$0.10"],[1080,1920,1080,1920,"$0.10"],
   [3000,3000,1920,1920,"$0.20"],[3000,2000,1920,1280,"$0.20"],
   [1927,1078,1920,1080,"$0.10"],[800,600,800,600,"$0.05"],[1501,997,1501,997,"$0.10"]
 ]){
   const s={width:w,height:h,left:0,top:0,canvasWidth:w,canvasHeight:h};
   const j=planFor(s,2,8,"fhd");
   assert.deepEqual([j.x,j.y,j.width,j.height,j.cost,j.blocked],[x,y,x*2,y*2,cost,""]);
   assert.ok(Math.abs(j.x*j.frameHeight-j.y*j.frameWidth)<=Math.max(w,h)*0.5);
 }
 assert.throws(()=>planFor(offset,2,8,"other"));
 assert.match(planFor({...offset,left:-20000},2,8,"fhd").blocked,/outside/);
});

test("exact HD and Full HD frames preserve small overhangs and round outward on a copy",()=>{
 for(const [width,height] of [[1927,1078],[1920,1072],[1918,1072],[1078,1927],[1080,1919],[3840,2161]]){
   const s={width,height,left:-4,top:1,canvasWidth:1920,canvasHeight:1080};
   for(const [mode,w,h,cost] of [["hd",1280,720,"$0.05"],["fhd",1920,1080,"$0.10"]]){
     const job=planFor(s,2,8,mode);
     const [x,y]=width>height?[w,h]:[h,w];
     assert.deepEqual([job.x,job.y,job.width,job.height,job.cost,job.blocked],[x,y,2*x,2*y,cost,""]);
     assert.ok(job.frameWidth>=width&&job.frameHeight>=height);
   }
 }
});

test("Canvas explains actual crop by edge, including offset layers, without blocking partial crops",()=>{
  const once=(fields)=>planFor({...offset,...fields},2,8,"canvas");
  const wide=once({width:1927,height:1078,left:-4,top:1});
  assert.equal(wide.blocked,"");assert.equal(wide.cost,"$0.10");
  assert.equal(wide.cropWarning,"Your layer is 7 px wider than the canvas. The upload will crop 4 px on the left and 3 px on the right.");
  assert.equal(once({left:-2}).cropWarning,"Part of your layer is outside the canvas. The upload will crop 2 px on the left.");
  assert.equal(once({height:1081,top:0}).cropWarning,"Your layer is 1 px taller than the canvas. The upload will crop 1 px on the bottom.");
  assert.equal(once({width:1930,height:1090,left:-4,top:-3}).cropWarning,
    "Your layer is 10 px wider and 10 px taller than the canvas. The upload will crop 4 px on the left, 6 px on the right, 3 px on the top and 7 px on the bottom.");
  assert.equal(once({left:0,top:0}).cropWarning,undefined);
  for(const o of [{left:1920},{top:1080},{left:-320},{top:-180}])assert.match(once(o).blocked,/entirely outside/);
  for(const mode of ["hd","fhd"])assert.equal(planFor({...offset,left:-4},2,8,mode).cropWarning,undefined);
});
