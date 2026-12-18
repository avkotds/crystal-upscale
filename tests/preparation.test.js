const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"), vm=require("node:vm");
const api=require("../plugin/crystal.js");
function load(name,deps){
  const mod={exports:{}};
  const code=fs.readFileSync(require.resolve("../plugin/"+name+".js"),"utf8");
  vm.runInNewContext(code,{module:mod,require:id=>{
    assert.ok(id in deps,"Unexpected import "+id);return deps[id];
  },setTimeout,clearTimeout,Uint8Array},{filename:name+".js"});
  return mod.exports;
}
function photoshop(fail){
  let locked=false,registered,deleted=false,read=false,saved=false;
  const layer={id:12,name:"Test",kind:"pixel",visible:true,bounds:{left:0,top:0,right:6,bottom:4}};
  const doc={id:10,activeLayers:[layer],mode:"RGBColorMode",bitsPerChannel:"bitDepth8",width:6,height:4,activeHistoryState:{id:7}};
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
  return {go:()=>ps.prepare(source,api.planFor(source,2,8)),status:()=>({registered,deleted,read,saved})};
}
test("only the new document is registered and file I/O runs outside the modal",async()=>{
  const f=photoshop();await f.go();
  assert.deepEqual(f.status(),{registered:13,deleted:true,read:true,saved:true});
});
for(const [mode,reason] of [["save",/save failed/],["cancel",/cancelled/],["wrong",/isolate/]]){
  test("preparation stops without reading a file on "+mode,async()=>{
    const f=photoshop(mode);await assert.rejects(f.go(),reason);
    assert.deepEqual(f.status(),{registered:mode==="wrong"?undefined:13,deleted:true,read:false,saved:false});
  });
}
function panelFixture(){
  let panel,actions,state,release,modal=false;
  const counts={prepare:0,run:0,place:0,listeners:0};
  const preview=new Promise(r=>release=r);
  const ps={source:()=>({width:1920,height:1080,canvasWidth:1920,canvasHeight:1080,doc:1,layer:1}),
    async preview(){modal=true;await preview;modal=false;return "preview";},check(){},
    async prepare(){assert.equal(modal,false);counts.prepare++;return {};},
    async stage(){return {};},async place(){counts.place++;}};
  const action={addNotificationListener(){counts.listeners++;},removeNotificationListener(){counts.listeners--;}};
  load("index",{
    "uxp":{entrypoints:{setup:x=>{panel=x.panels.crystal;}},storage:{}},
    "photoshop":{action},"./photoshop.js":ps,
    "./crystal.js":{...api,run:async()=>{counts.run++;return {};}},
    "./panel.js":{mount(root,s,a){state=s;actions=a;return {field:{},update(){}};}},
    "./settings.js":{createSettings:()=>({read:async()=>"dummy"})}
  });
  panel.create({});panel.show({});
  return {panel,counts,release,actions,state,ps,locked:()=>modal};
}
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
