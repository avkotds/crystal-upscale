"use strict";
const {entrypoints,storage,shell}=require("uxp");
const {action}=require("photoshop");
const api=require("./crystal.js"), ps=require("./photoshop.js"), panel=require("./panel.js");
const settings=require("./settings.js").createSettings(storage.secureStorage,shell,fetch,storage);
const defaults={mode:"canvas",scale:1};
const state={source:null,...defaults,creativity:8,image:"",message:"",busy:false};
let root,ui,last,pending,timer,active=false,preview=Promise.resolve(),revision=0;
let watchTimer,observed;
function watch(){
  if(!active||!ps.selectionKey)return;
  watchTimer=setTimeout(()=>{
    if(!active)return;
    if(!state.busy){
      try{
        const key=ps.selectionKey();
        if(key!==observed)refresh(false,key);
      }catch(_){/* Photoshop may be switching documents. Retry next tick. */}
    }
    watch();
  },200);
  if(watchTimer&&watchTimer.unref)watchTimer.unref();
}
function update(){if(ui) ui.update();}
function message(text){state.message=text;update();}
function mount(){
  if(root)ui=panel.mount(root,state,{settings,generate:()=>generate(false),canvasAvailable:enabled=>{
    // Hosts without a live menu API still enforce the same guard on invocation.
    try{
      const item=entrypoints.getPanel("crystal").menuItems.getItem("canvas");
      if(item.enabled!==enabled)item.enabled=enabled;
    }catch(_){}
  }});
}
async function refresh(force=false,key){
  if(!active||state.busy) return;
  let next;
  try{
    observed=key;
    next=ps.source();
    observed=next.doc+":"+next.history+":"+next.layer;
    api.plan(next.width,next.height,state.scale);
  }catch(e){
    // Retry once on a missed or early event. Stable invalid selections stay idle.
    if(!state.source&&state.message===e.message)return;
    observed=undefined;
    revision++;
    Object.assign(state,defaults);state.source=null;state.image="";message(e.message);return;
  }
  if(!force && JSON.stringify(state.source)===JSON.stringify(next)) return;
  const current=++revision;
  if(!state.source||next.doc!==state.source.doc||next.layer!==state.source.layer||next.canvasWidth!==state.source.canvasWidth||next.canvasHeight!==state.source.canvasHeight)
    Object.assign(state,defaults);
  state.source=next;state.image="";message("");
  // Do not queue a second modal until the first preview has released Photoshop.
  preview=preview.then(async()=>{
    if(!active||state.busy||revision!==current)return;
    const img=await ps.preview(next);
    if(active&&!state.busy&&state.source===next){state.image=img;update();}
  }).catch(()=>{});
  await preview;
}
function changed(){
  if(!active||state.busy) return;
  // Coalesce rapid events without postponing updates indefinitely.
  if(!timer)timer=setTimeout(()=>{timer=null;refresh();},32);
}
const events=["select","open","close","make","delete","historyStateChanged","set","move","transform","show","hide"];
async function generate(resume){
  if(state.busy) return;
  if(resume&&!pending){message("No job to resume.");return;}
  if(!resume&&pending){message("Resume the previous job or dismiss it in the menu.");return;}
  state.busy=true;state.message=resume?"Resuming…":"Preparing…";
  if(timer)clearTimeout(timer);
  timer=null;
  update();
  let attempted=false,finished=false,preparing=false,note="";
  try{
    await preview;
    if(!active||!ui)return;
    const token=await settings.read().catch(()=>"");
    if(!active||!ui)return;
    if(!token){state.busy=false;ui.toggle(true);return;}
    let s,job,input,mask,ids;
    if(resume) ({s,job,mask,ids}=pending);
    else {
      s=state.source;
      ps.check(s);
      job=api.planFor(s,state.scale,state.creativity,state.mode);
      if(job.blocked)throw Error(job.blocked);
      message("Preparing "+job.x+" × "+job.y+"…");
      preparing=true;
      ({input,mask}=await ps.prepare(s,job));
      if(!active||!ui)throw Error("Panel closed.");
      ps.check(s);
      preparing=false;
    }
    const result=await api.run({token,input,job,pending:ids,
      progress:text=>{if(text==="Starting Crystal…")attempted=true;message(text);},
      record:data=>{pending=data?{s,mask,job,ids:data}:null;}});
    message("Embedding original PNG…");
    const previous=last;
    last=await ps.stage(result.bytes,job);
    pending=null;
    finished=true;
    if(previous) await previous.file.delete().catch(()=>{});
    await ps.place(s,job,last,mask);
    note=job.width+" × "+job.height+" PNG embedded";
  }catch(e){
    const reason=String(e&&e.message||"Request failed.").slice(0,150);
    note=preparing?"Nothing uploaded. "+reason:
      finished?"PNG ready. Use Save last PNG in the menu. "+reason:
      pending?"Resume from the menu. "+reason:
      attempted?"Check Replicate before retrying. "+reason:reason;
  }finally{
    state.busy=false;
    if(note)message(note);
    else update();
    await refresh();
    if(note&&!state.busy)message(note);
  }
}
const items=[];
for(const [id,label] of [["settings","Settings…"],["canvas","Use document canvas"],["save","Save last PNG…"],["resume","Resume prediction"],["dismiss","Dismiss pending job"]])
  items.push({id,label,enabled:true});
async function menu(id){
  if(state.busy)return;
  try{
    if(id==="settings")ui.toggle(true);
    else if(id==="canvas"&&state.source){
      const job=api.planFor(state.source,state.scale,state.creativity,"canvas");
      if(job.blocked){message(job.blocked);return;}
      state.mode="canvas";message("");
    }
    else if(id==="save"){if(last)await ps.saveCopy(last);else message("No PNG in this session.");}
    else if(id==="resume")await generate(true);
    else if(id==="dismiss"){pending=null;message("Check Replicate before starting a new job.");}
  }catch(e){message(e.message);}
}
function deactivate(){
  if(ui){ui.field.value="";if(ui.resetSettings)ui.resetSettings();}
  if(active)action.removeNotificationListener(events,changed);
  active=false;revision++;
  clearTimeout(watchTimer);watchTimer=null;
  if(timer)clearTimeout(timer);
  timer=null;
}
entrypoints.setup({panels:{crystal:{
  menuItems:items,invokeMenu:menu,
  create(node){root=node;mount();},
  show(node){if(!root){root=node;mount();}if(!active){active=true;action.addNotificationListener(events,changed);watch();}refresh(true);},
  hide:deactivate,
  destroy(){deactivate();if(ui&&ui.dispose)ui.dispose();root=ui=null;}
}}});
