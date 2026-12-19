const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"), vm=require("node:vm");
const api=require("../plugin/crystal.js");
function load(name,deps){
  const mod={exports:{}};
  const code=fs.readFileSync(require.resolve("../plugin/"+name+".js"),"utf8");
  vm.runInNewContext(code,{module:mod,require:id=>{
    assert.ok(id in deps,"Unexpected import "+id);return deps[id];
  },setTimeout,clearTimeout,Uint8Array,fetch:()=>{throw Error("No network");},document:{createElement:()=>new Element()}},{filename:name+".js"});
  return mod.exports;
}
function photoshop(fail){
  let locked=false,registered,deleted=false,read=false,saved=false;
  const layer={id:12,name:"Test",kind:"pixel",visible:true,bounds:{left:0,top:0,right:6,bottom:4}};
  const doc={id:10,selection:{bounds:null},activeLayers:[layer],mode:"RGBColorMode",bitsPerChannel:"bitDepth8",width:6,height:4,activeHistoryState:{id:7}};
  const other={id:11},scratch={id:13,layers:[layer],width:6,height:4};
  const app={documents:[doc,other],activeDocument:doc};
  const file={async read(){assert.equal(locked,false);read=true;return new ArrayBuffer(10);},
    async delete(){assert.equal(locked,false);deleted=true;}};
  const core={async executeAsModal(task){
    assert.ok(!locked);locked=true;
    try{
      return await task({isCancelled:fail==="cancel",hostControl:{
        async registerAutoCloseDocument(id){assert.equal(id,scratch.id);registered=id;}
      }});
    }finally{locked=false;if(registered)app.activeDocument=doc;}
  }};
  const action={async batchPlay([c]){
    assert.ok(locked);assert.equal(c._options.dialogOptions,"dontDisplay");
    if(c._obj==="make")app.activeDocument=fail==="wrong"?other:scratch;
    if(c._obj==="save"){
      assert.equal(c.documentID,13);assert.equal(c.copy,true);assert.equal(c.in._path,"session");
      if(fail==="opaque")throw {message:"Request failed.",number:8800};
      if(fail==="save")return [{_obj:"error",message:"save failed"}];
      saved=true;
    }
    return [{}];
  }};
  const imaging={async getPixels(){
    assert.equal(registered,scratch.id);
    return {imageData:{width:6,height:4,components:3,dispose(){}},sourceBounds:{left:0,top:0}};
  }};
  const localFileSystem={async getTemporaryFolder(){assert.ok(!locked);return {createFile:async()=>file};},
    createSessionToken:f=>{assert.equal(f,file);assert.ok(!locked);return "session";}};
  const ps=load("photoshop",{photoshop:{core,app,action,imaging},uxp:{storage:{localFileSystem,formats:{}}},
    "./crystal.js":{...api,inspectPNG:()=>{assert.ok(!locked);return {alpha:false};}}});
  const source=ps.source();
  return {go:()=>ps.prepare(source,api.planFor(source,2,8,"hd")),status:()=>({registered,deleted,read,saved})};
}
test("only the new document is registered and file I/O runs outside the modal",async()=>{
  const f=photoshop();await f.go();
  assert.deepEqual(f.status(),{registered:13,deleted:true,read:true,saved:true});
});
for(const [mode,reason] of [["opaque",/save the temporary PNG \(8800\)/],["save",/save failed/],["cancel",/cancelled/],["wrong",/isolate/]]){
  test("preparation stops without reading a file on "+mode,async()=>{
    const f=photoshop(mode);await assert.rejects(f.go(),reason);
    assert.deepEqual(f.status(),{registered:mode==="wrong"?undefined:13,deleted:true,read:false,saved:false});
  });
}
function panelFixture(selectionKey){
  let notify;
  let panel,actions,state,release,modal=false;
  const counts={prepare:0,run:0,place:0,listeners:0};
  const preview=new Promise(r=>release=r);
  const ps={source:()=>({width:1920,height:1080,canvasWidth:1920,canvasHeight:1080,left:0,top:0,doc:1,layer:1}),
    async preview(){modal=true;await preview;modal=false;return "preview";},check(){},
    async prepare(){assert.equal(modal,false);counts.prepare++;return {};},
    async stage(){return {};},async place(){counts.place++;}};
  if(selectionKey)ps.selectionKey=selectionKey;
  const action={addNotificationListener(events,fn){notify=fn;counts.listeners++;},removeNotificationListener(){counts.listeners--;}};
  load("index",{
    "uxp":{entrypoints:{setup:x=>{panel=x.panels.crystal;}},storage:{}},
    "photoshop":{action},"./photoshop.js":ps,
    "./crystal.js":{...api,run:async()=>{counts.run++;return {};}},
    "./panel.js":{mount(root,s,a){state=s;actions=a;return {field:{},update(){}};}},
    "./settings.js":{createSettings:()=>({read:async()=>"dummy"})}
  });
  panel.create({});panel.show({});
  return {panel,counts,release,actions,state,ps,notify,locked:()=>modal};
}
test("Original canvas is in the panel menu and can be selected when the layer fits",async()=>{
  const f=panelFixture();f.release();
  const item=f.panel.menuItems.find(row=>row.id==="canvas");
  assert.equal(item.label,"Use document canvas");
  await f.panel.invokeMenu(item.id);
  assert.equal(f.state.mode,"canvas");assert.equal(f.counts.run,0);
  f.panel.destroy();
});
test("Generate waits for an active preview and ignores a second click",async()=>{
  const f=panelFixture();await Promise.resolve();assert.ok(f.locked());
  const first=f.actions.generate();await f.actions.generate();
  assert.equal(f.counts.prepare,0);f.release();await first;
  assert.deepEqual(f.counts,{prepare:1,run:1,place:1,listeners:1});
  assert.equal(f.state.busy,false);
});
test("closing while waiting aborts cleanly and detaches the listener once",async()=>{
  const f=panelFixture();await Promise.resolve();const p=f.actions.generate();
  f.panel.hide();f.panel.destroy();f.release();await p;
  assert.deepEqual(f.counts,{prepare:0,run:0,place:0,listeners:0});
  assert.equal(f.state.busy,false);
});
test("local failure shows actionable feedback and never starts a prediction",async()=>{
  const f=panelFixture();f.release();f.ps.prepare=async()=>{throw Error("Deselect the marquee.");};
  await f.actions.generate();assert.equal(f.counts.run,0);
  assert.match(f.state.message,/Nothing uploaded.*Deselect/);assert.equal(f.state.busy,false);
});

const {png}=require("./synthetic.js");
class Element extends EventTarget{
  constructor(){super();this.style={};this.attributes={};this.children=[];}
  setAttribute(k,v){this.attributes[k]=v;}
  getAttribute(k){return this.attributes[k];}
  appendChild(el){this.children.push(el);}
  click(){this.dispatchEvent(new Event("click"));}
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function offCanvas(failure,selection={bounds:null}){
  const layer={id:12,name:"Sample",kind:"smartObject",visible:true,bounds:{left:-4,top:1,right:1923,bottom:1079}};
  const doc={id:10,selection,activeLayers:[layer],mode:"RGBColorMode",bitsPerChannel:"bitDepth8",width:1920,height:1080,activeHistoryState:{id:7}};
  const app={documents:[doc],activeDocument:doc};
  const stateLog={calls:[],sent:[],placed:[],posted:[],resizes:[]};
  let panel,ui,state,scratch,payload;
  const action={addNotificationListener(){},removeNotificationListener(){},async batchPlay([cmd]){
    stateLog.calls.push(cmd._obj);
    if(failure==="metadata"&&cmd._obj==="get")throw Error("Request failed.");
    if(cmd._obj==="make"){
      scratch=app.activeDocument={id:13,width:1920,height:1080,layers:[{bounds:{...layer.bounds}}],
        async revealAll(){
          assert.equal(app.activeDocument,this);
          if(failure==="hidden")return;
          this.width=1927;this.layers[0].bounds={left:0,top:1,right:1927,bottom:1079};
        },
        async crop(b){
          this.width=b.right-b.left;this.height=b.bottom-b.top;
          this.layers[0].bounds={left:0,top:0,right:this.width,bottom:this.height};
        },
        async resizeCanvas(x,y){
          const b=this.layers[0].bounds;
          const top=(y-this.height)/2;
          this.width=x;this.height=y;
          this.layers[0].bounds={...b,top,bottom:b.bottom+top};
        },
        async resizeImage(x,y){stateLog.resizes.push([x,y]);this.width=x;this.height=y;}
      };
      if(failure==="clipped")scratch.layers[0].bounds.left=0;
    }
    if(cmd._obj==="save")payload=png(scratch.width+(failure==="wrongSize"?1:0),scratch.height,failure!=="noAlpha");
    return [{}];
  }};
  const core={async executeAsModal(fn){
    try{return await fn({hostControl:{registerAutoCloseDocument:async()=>{}}});}
    catch(e){if(failure==="opaqueModal")throw Error("Request failed.");throw e;}
    finally{app.activeDocument=doc;}
  }};
  const imaging={getPixels:async()=>scratch.width===1920?
    {imageData:{width:1920,height:1078,components:failure==="empty"?4:3,dispose(){},getData:()=>new Uint8Array(1920*1078*4)},sourceBounds:{left:0,top:1}}:
    {imageData:{width:1927,height:1078,components:3,dispose(){}},sourceBounds:{left:0,top:3}}};
  const localFileSystem={getTemporaryFolder:async()=>({createFile:async()=>({read:async()=>payload,delete:async()=>{}})}),createSessionToken:()=>"sandbox"};
  const uxp={entrypoints:{setup:api=>{panel=api.panels.crystal;}},storage:{localFileSystem,formats:{},secureStorage:{getItem:async()=>Buffer.from("test-dummy")}}};
  const photoshop={core,app,action,imaging};
  const ps=load("photoshop",{photoshop,uxp,"./crystal.js":api});
  const request=async(url,opt)=>{
    const ok=data=>({ok:true,json:async()=>data});
    if(url.endsWith("/files")){
      const body=Buffer.from(opt.body),start=body.indexOf(Buffer.from("89504e470d0a1a0a","hex"));
      stateLog.sent.push([body.readUInt32BE(start+16),body.readUInt32BE(start+20),body.includes(Buffer.from(payload))]);
      return ok({id:"f",urls:{get:"https://api.replicate.com/v1/files/f"}});
    }
    if(url.endsWith("/predictions")){
      stateLog.posted.push(JSON.parse(opt.body).input);
      return ok({status:"succeeded",id:"p",output:"https://replicate.delivery/sample.png"});
    }
    if(url.endsWith("sample.png")){
      const factor=stateLog.posted.at(-1).scale_factor;
      return {ok:true,arrayBuffer:async()=>png(scratch.width*factor,scratch.height*factor)};
    }
    if(opt.method==="DELETE")return {ok:true,status:204};
    throw Error("Unexpected request");
  };
  const settings=require("../plugin/settings.js");
  const view=load("panel",{"./settings.js":settings,"./crystal.js":api});
  load("index",{photoshop,uxp,"./settings.js":settings,"./panel.js":{mount(root,s,a){state=s;return ui=view.mount(root,s,a);}},
    "./crystal.js":{...api,run:args=>api.run({...args,request})},
    "./photoshop.js":{...ps,preview:async()=>"",stage:async bytes=>({bytes,file:{delete:async()=>{}}}),
      place:async(s,j,file)=>{api.inspectPNG(file.bytes,j.width,j.height);stateLog.placed.push([s.left,s.top,j.width,j.height,j.cost]);}}});
  const root=new Element();panel.create(root);panel.show(root);
  return {ui,panel,state,stateLog,layer};
}
test("Generate uses the full oversized Smart Object for HD and FHD and only Canvas warns about cropping",async()=>{
  const {ui,panel,state,stateLog,layer}=offCanvas();
  await flush();
  assert.equal(ui.sent.textContent,"OG 1920×1080");
  assert.equal(ui.scale.getAttribute("min"),"1");assert.equal(ui.scale.value,1);
  ui.sent.click();assert.equal(ui.sent.textContent,"HD 1280×720");
  ui.scale.value=2;ui.scale.dispatchEvent(new Event("input"));
  for(const [mode,display,cost] of [["hd","2560×1440","≈$0.05"],["fhd","3840×2160","≈$0.10"]]){
    assert.equal(state.mode,mode);assert.equal(ui.output.textContent,display);assert.equal(ui.price.textContent,cost);
    ui.go.click();await flush();assert.match(state.message,/PNG embedded/);ui.sent.click();
  }
  assert.equal(state.mode,"canvas");assert.equal(ui.go.disabled,false);
  await panel.invokeMenu("canvas");assert.equal(state.mode,"canvas");
  assert.match(ui.warning.textContent,/7 px wider/);assert.equal(ui.go.disabled,false);
  ui.sent.click();assert.equal(state.mode,"hd");assert.equal(ui.warning.textContent,"");
  ui.sent.click();assert.equal(state.mode,"fhd");assert.equal(ui.go.disabled,false);
  assert.deepEqual(stateLog.resizes,[[1280,720],[1920,1080]]);
  assert.deepEqual(stateLog.sent,[[1280,720,true],[1920,1080,true]]);
  assert.deepEqual(stateLog.placed,[[-4,1,2560,1440,"$0.05"],[-4,1,3840,2160,"$0.10"]]);
  assert.equal(stateLog.posted.length,2);
  for(const payload of stateLog.posted)assert.deepEqual([payload.scale_factor,payload.creativity,payload.output_format],[2,8,"png"]);
  assert.deepEqual(layer.bounds,{left:-4,top:1,right:1923,bottom:1079});
  layer.id=15;panel.hide();panel.show();await flush();
  assert.equal(state.mode,"canvas");assert.equal(state.scale,1);assert.equal(ui.scale.value,1);panel.destroy();
});
for(const problem of ["clipped","hidden","wrongSize","noAlpha"])test("off-canvas preparation blocks "+problem+" before upload",async()=>{
  const {ui,stateLog,state,panel}=offCanvas(problem);
  await flush();ui.sent.click();ui.sent.click();ui.go.click();await flush();
  assert.match(state.message,/Nothing uploaded/);
  assert.deepEqual(stateLog.sent,[]);panel.destroy();
});

test("Save stays below the masked field and only confirms a matching read, including after reopening",async()=>{
  const settings=require("../plugin/settings.js");
  const panel=load("panel",{"./settings.js":settings,"./crystal.js":api});
  let persisted,mode="wrong";
  const secure={getItem:async()=>persisted,removeItem:async()=>{persisted=undefined;},
    async setItem(_,v){
      if(mode==="fail")throw Error("sensitive storage detail");
      persisted=Buffer.from(mode==="wrong"?"wrong":v);
    }};
  const root=new Element();
  const ui=panel.mount(root,{scale:2,creativity:8},{settings:settings.createSettings(secure,{})});
  const edit=v=>{ui.field.value=v;ui.field.dispatchEvent(new Event("input"));};
  ui.gear.click();await flush();
  const [close,version,slot]=ui.settings.children[0].children;
  assert.equal(close,ui.done);assert.equal(close.getAttribute("aria-label"),"Close settings");
  assert.equal(version,ui.check);assert.equal(slot.children[0],ui.more);
  const entry=ui.settings.children.find(e=>e.children.includes(ui.field));
  assert.equal(entry.style.flexDirection,"column");
  assert.equal(entry.children[1],ui.save);assert.equal(ui.field.getAttribute("type"),"password");
  assert.ok(ui.save.disabled);edit("sample-dummy");ui.save.click();await flush();
  assert.equal(ui.savedLabel.style.display,"none");assert.match(ui.feedback.textContent,/Could not confirm/);
  mode="ok";ui.save.click();await flush();
  assert.equal(ui.field.value,"");assert.equal(ui.savedLabel.style.display,"flex");
  ui.done.click();ui.gear.click();await flush();
  assert.equal(ui.savedLabel.style.display,"flex");assert.equal(ui.save.style.display,"none");
  mode="fail";edit("replacement-dummy");ui.save.click();await flush();
  assert.equal(ui.feedback.textContent,"Secure storage unavailable. Token not saved.");
  assert.equal(ui.savedLabel.style.display,"none");assert.equal(ui.save.disabled,false);
  assert.equal(persisted.toString(),"sample-dummy");
  ui.more.click();ui.forget.click();await flush();
  assert.equal(persisted,undefined);assert.equal(ui.savedLabel.style.display,"none");
});

test("Canvas warns before Generate, crops only the upload, and leaves the source intact",async()=>{
  const {ui,panel,state,stateLog,layer}=offCanvas();
  await flush();assert.equal(state.mode,"canvas");
  assert.equal(ui.price.textContent,"≈$0.05");assert.equal(ui.go.disabled,false);
  assert.equal(stateLog.posted.length,0);assert.match(ui.warning.textContent,/4 px on the left and 3 px on the right/);
  ui.go.click();await flush();assert.match(state.message,/PNG embedded/);
  assert.deepEqual(stateLog.sent,[[1920,1080,true]]);assert.deepEqual(stateLog.resizes,[]);
  assert.deepEqual(stateLog.placed,[[-4,1,1920,1080,"$0.05"]]);
  assert.deepEqual(stateLog.posted.map(p=>[p.scale_factor,p.creativity,p.output_format]),[[1,8,"png"]]);
  assert.deepEqual(layer.bounds,{left:-4,top:1,right:1923,bottom:1079});
  panel.destroy();
});
test("Empty canvas intersection stops before upload",async()=>{
  const {ui,panel,state,stateLog}=offCanvas("empty");
  await flush();await panel.invokeMenu("canvas");ui.go.click();await flush();
  assert.match(state.message,/No visible pixels/);assert.deepEqual(stateLog.sent,[]);panel.destroy();
});

test("Long layer names end in an ellipsis without renaming the source or moving the gear",()=>{
  const panel=load("panel",{"./settings.js":require("../plugin/settings.js"),"./crystal.js":api});
  const full="Layer 1 copy • Crystal 2560×1440";
  const state={source:{width:1600,height:900,canvasWidth:1600,canvasHeight:900,left:0,top:0,name:full},
    mode:"hd",scale:2,creativity:8};
  const ui=panel.mount(new Element(),state,{});
  assert.ok(ui.name.textContent.endsWith("…"));
  assert.equal(state.source.name,full);assert.equal(ui.name.title,full);
  assert.equal(ui.name.getAttribute("aria-label"),full);
  assert.equal(ui.gear.style.width,"30px");
  const row=ui.box.children[0].children[1].children[0];
  let available=100;
  row.getBoundingClientRect=()=>({width:available});
  ui.name.getBoundingClientRect=()=>({width:Array.from(ui.name.textContent).length*7});
  ui.update();
  assert.ok(ui.name.textContent.endsWith("…")&&ui.name.getBoundingClientRect().width<=available);
  available=500;ui.update();assert.equal(ui.name.textContent,full);
  available=90;ui.update();assert.ok(ui.name.textContent.endsWith("…"));
  state.source.name="Sky";ui.update();assert.equal(ui.name.textContent,"Sky");
  assert.equal(ui.name.title,"Sky");ui.dispose();
});

test("The stage stays visible in the action row and errors go above the options",()=>{
  const f=offCanvas();
  const {ui,state,panel}=f;
  state.busy=true;state.message="Starting Crystal.";ui.update();
  assert.equal(ui.go.style.display,"none");assert.equal(ui.go.disabled,true);
  assert.equal(ui.progress.textContent,state.message);assert.equal(ui.progress.style.display,"flex");
  state.busy=false;state.message="Nothing uploaded. Photoshop couldn't save the temporary PNG.";ui.update();
  assert.equal(ui.options.children[0],ui.status);assert.equal(ui.status.textContent,state.message);
  assert.equal(ui.options.scrollTop,0);assert.equal(ui.go.style.display,"flex");
  assert.equal(ui.progress.style.display,"none");
  state.message="2560 × 1440 PNG embedded";ui.update();
  assert.equal(ui.status.textContent,state.message);
  panel.destroy();
});
test("A stale or clipped native width cannot hide the ellipsis",()=>{
  const {ui,state,panel}=offCanvas();
  const original="Layer 2 • Crystal 2560×1440";
  state.source.name=original;
  ui.box.children[0].children[1].children[0].getBoundingClientRect=()=>({width:119});
  ui.name.getBoundingClientRect=()=>({width:5});ui.update();
  assert.match(ui.name.textContent,/^Layer 2.*…$/);
  assert.ok(ui.name.textContent.length<=15);
  assert.equal(ui.name.title,original);assert.equal(state.source.name,original);
  panel.destroy();
});

test("4K starts at OG 1× and cycles through all modes even when the dimensions coincide",async()=>{
  const {ui,panel,state,stateLog}=offCanvas();
  await flush();
  const resize=(w,h)=>Object.assign(state.source,{width:w,height:h,canvasWidth:w,canvasHeight:h,left:0,top:0});
  resize(3840,2160);ui.update();
  for(const [label,size,cost] of [["OG","3840×2160","$0.10"],["HD","1280×720","$0.05"],["FHD","1920×1080","$0.05"]]){
    assert.equal(ui.sent.textContent,label+" "+size);assert.equal(ui.output.textContent,size);
    assert.equal(ui.price.textContent,"≈"+cost);assert.equal(state.scale,1);
    assert.equal(!!ui.warning.textContent,label!=="OG");ui.sent.click();
  }
  assert.equal(state.mode,"canvas");
  ui.scale.value=3;ui.scale.dispatchEvent(new Event("change"));
  assert.ok(ui.go.disabled);assert.match(ui.warning.textContent,/Limit/);
  ui.sent.click();assert.equal(ui.go.disabled,false);assert.equal(ui.output.textContent,"3840×2160");
  resize(800,600);ui.update();
  for(const mode of ["fhd","canvas","hd"]){
    ui.sent.click();assert.equal(state.mode,mode);assert.equal(ui.output.textContent,"2400×1800");
  }
  assert.deepEqual(stateLog.sent,[]);assert.deepEqual(stateLog.posted,[]);panel.destroy();
});

test("rapid Photoshop events show only the latest selection even with a stale preview",async()=>{
  const f=panelFixture();
  try{
    await Promise.resolve();
    const source=f.ps.source;
    let n=0;
    f.ps.source=()=>({...source(),layer:++n+10});
    for(let i=0;i<25;i++)f.notify();
    await new Promise(r=>setTimeout(r,95));
    assert.equal(n,1);assert.equal(f.state.source.layer,11);
    f.release();await new Promise(r=>setTimeout(r,10));
    assert.equal(f.state.image,"preview");assert.equal(f.counts.run,0);
  }finally{f.release();f.panel.destroy();}
});
test("missed document, layer and history changes recover without redundant reads or hidden polling",async()=>{
  let key="1:undefined:1",polls=0,reads=0;
  const f=panelFixture(()=>{polls++;return key;});
  const tick=()=>new Promise(r=>setTimeout(r,235));
  try{
    f.release();
    const source=f.ps.source;
    f.ps.source=()=>{
      reads++;
      if(!key)throw Error("Open an RGB document.");
      const [doc,history,layer]=key.split(":").map(Number);
      return {...source(),doc,history,layer};
    };
    await tick();assert.equal(reads,0);
    key="";await tick();assert.equal(f.state.source,null);
    key="2:1:1";await tick();assert.equal(f.state.source.doc,2);
    key="2:1:3";await tick();assert.equal(f.state.source.layer,3);
    key="2:4:3";await tick();assert.equal(f.state.source.history,4);
    f.panel.hide();const n=polls;await tick();assert.equal(polls,n);
    assert.equal(f.counts.run,0);
  }finally{f.panel.destroy();}
});
test("Verify prioritizes the draft and ignores late success after edits or panel reset",async()=>{
 const mod=require("../plugin/settings.js");
 const panel=load("panel",{"./settings.js":mod,"./crystal.js":api});
 let finish,calls=0;
 const settings=mod.createSettings({getItem:async()=>Buffer.from("saved-fixture")},{},async(url,opts)=>{
   calls++;
   assert.equal(opts.headers.Authorization,"Bearer draft-fixture");
   return new Promise(resolve=>{finish=()=>resolve({status:200,ok:true,json:async()=>({username:"fixture"})});});
 });
 const ui=panel.mount(new Element(),{scale:1,creativity:8},{settings});
 const edit=v=>{ui.field.value=v;ui.field.dispatchEvent(new Event("input"));};
 const verify=()=>{ui.more.click();ui.verify.click();};
 ui.gear.click();await flush();
 edit("bla bla ba bla");verify();await flush();
 assert.equal(calls,0);assert.match(ui.feedback.textContent,/Invalid/);
 edit("draft-fixture");verify();edit("changed-fixture");finish();await flush();
 assert.equal(ui.feedback.textContent,"");
 edit("draft-fixture");verify();finish();await flush();
 assert.match(ui.feedback.textContent,/Save to use/);
 edit("another-fixture");assert.equal(ui.feedback.textContent,"");
 edit("draft-fixture");verify();ui.resetSettings();finish();await flush();
 assert.equal(ui.feedback.textContent,"");assert.equal(ui.field.value,"");
 assert.equal(await settings.read(),"saved-fixture");
 ui.dispose();
});
const entire=Object.freeze({left:0,top:0,right:1920,bottom:1080});
for(const [kind,selection,problem,expected] of [
  ["opaque modal",{bounds:entire,solid:false},"opaqueModal",/Active selection/],
  ["partial",{bounds:{...entire,right:1919},solid:true},null,/Active selection/],
  ["holes or feathering",{bounds:entire,solid:false},null,/Active selection/],
  ["unknown coverage",{bounds:entire},null,/Active selection/],
  ["missing selection API",null,null,/pixel selection/],
  ["unreadable bounds",{get bounds(){throw Error("Request failed.");}},null,/pixel selection/],
  ["unreadable coverage",{bounds:entire,get solid(){throw Error();}},null,/pixel selection/],
  ["clipping read",{bounds:null},"metadata",/layer clipping information/],
  ["HD with off-canvas pixels",{bounds:entire,solid:true},"hd",/Active selection/],
])test("Generate stops before copying or uploading: "+kind,async()=>{
  const {ui,panel,state,stateLog:l}=offCanvas(problem,Object.freeze(selection));
  try{
    await flush();if(problem==="hd")ui.sent.click();ui.go.click();await flush();
    assert.match(state.message,/^Nothing uploaded/);assert.match(state.message,expected);
    assert.ok(!l.calls.includes("make"));assert.equal(l.sent.length+l.posted.length+l.placed.length,0);
  }finally{panel.destroy();}
});
test("Select All permits only OG canvas pixels, with the selection preserved",async()=>{
  const {ui,panel,stateLog:l}=offCanvas(null,Object.freeze({bounds:entire,solid:true}));
  try{
    await flush();ui.go.click();await flush();
    assert.deepEqual(l.sent,[[1920,1080,true]]);assert.equal(l.placed.length,1);
    assert.deepEqual(l.calls,["get","make","save"]);
  }finally{panel.destroy();}
});
