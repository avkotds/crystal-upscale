"use strict";
const {planFor}=require("./crystal.js");
const {VERSION}=require("./settings.js");
function mount(root,state,actions){
  root.innerHTML="";

  function node(parent,tag,style={},value=""){
    const el=document.createElement(tag);
    Object.assign(el.style,style);
    if(value) el.textContent=value;
    parent.appendChild(el);
    return el;
  }
  const row={display:"flex",flexDirection:"row",alignItems:"center",flexShrink:0};
  const col={display:"flex",flexDirection:"column",flexShrink:0};
  const flex={flexGrow:1,flexShrink:1,minWidth:"0px"};
  const mute={fontSize:"11px",opacity:"0.78"};
  const label={fontSize:"12px",fontWeight:"bold"};
  const text=(p,v,style={})=>node(p,"sp-body",{margin:"0px",...style},v);
  const wrap=()=>node(root,"div",{...col,padding:"10px",overflowY:"auto",width:"100%",height:"100%"});
  const button=(p,v,fn,style={},variant="secondary")=>{
    const b=node(p,"sp-button",{flexShrink:0,...style},v);
    b.setAttribute("variant",variant);b.setAttribute("aria-label",v);
    b.setAttribute("tabindex","0");b.addEventListener("click",fn);
    return b;
  };
  const box=wrap();
  Object.assign(box.style,{overflowY:"hidden",flexShrink:1,minHeight:"0px",maxHeight:"100%",boxSizing:"border-box"});
  const top=node(box,"div",{...row,borderRadius:"4px",backgroundColor:"rgba(56,142,255,0.13)",borderLeft:"3px solid #509cff",padding:"5px 6px"});
  const frame=node(top,"div",{...row,justifyContent:"center",backgroundColor:"#222222",borderRadius:"2px",width:"40px",height:"32px",overflow:"hidden"});
  const img=node(frame,"img",{width:"100%",height:"100%",objectFit:"contain"});
  const details=node(top,"div",{...col,...flex,width:"0px",overflow:"hidden",margin:"0px 6px 0px 8px"});
  const nameRow=node(details,"div",{...row,width:"100%",overflow:"hidden"});
  const name=text(nameRow,"",{...label,flexShrink:0,whiteSpace:"nowrap"});
  // Spectrum can clip sp-body text without painting the CSS ellipsis.
  // Measure the label in its own row so it can never expand into Settings.
  let lastName="",lastWidth=-1;
  function fitName(){
    const full=state.source?String(state.source.name||""):"Select a layer";
    const labelText=full.replace(/[\r\n\t]+/g," ");
    const width=el=>el.getBoundingClientRect?el.getBoundingClientRect().width:0;
    const room=Math.floor(width(nameRow));
    if(full===lastName&&room===lastWidth)return;
    lastName=full;lastWidth=room;
    name.title=full;name.setAttribute("aria-label",full);
    // The native text rect can report the clipped width or the previous
    // frame. Bound the prefix independently and reserve space for the ellipsis.
    const limit=room>0?Math.max(0,room-12):94;
    function fits(value){
      let estimate=0;
      for(const ch of value){
        estimate+=/[ilI.,' ]/.test(ch)?4:/[MW@…]|[^\x00-\x7f]/.test(ch)?14:8;
        if(estimate>limit)return false;
      }
      return true;
    }
    if(fits(labelText)){name.textContent=labelText;return;}
    const parts=typeof Intl!=="undefined"&&Intl.Segmenter?
      Array.from(new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(labelText),p=>p.segment):
      Array.from(labelText);
    const shorten=n=>parts.slice(0,n).join("").trimEnd()+"…";
    let lo=0,hi=parts.length-1;
    while(lo<hi){
      const mid=Math.ceil((lo+hi)/2);
      if(fits(shorten(mid)))lo=mid;else hi=mid-1;
    }
    name.textContent=shorten(lo);
  }
  const dims=text(details,"",mute);
  const gear=headerAction(top,"30px","transparent",()=>toggle(true));
  Object.assign(gear.style,{height:"30px",borderRadius:"5px"});
  const cog=node(gear,"img",{width:"18px",height:"18px"});
  cog.setAttribute("src","icons/settings.svg");cog.setAttribute("alt","");cog.setAttribute("aria-hidden","true");
  gear.addEventListener("mouseenter",()=>{if(!state.busy)gear.style.backgroundColor="rgba(128,145,168,.28)";});
  gear.addEventListener("mouseleave",()=>{gear.style.backgroundColor="transparent";});
  gear.title="Settings";gear.setAttribute("aria-label","Settings");
  // Keep Generate reachable even in a short dock. Only the options scroll.
  const options=node(box,"div",{...col,minHeight:"0px",flexShrink:1,overflowY:"auto",width:"100%"});
  const status=text(options,"",{fontSize:"12px",marginTop:"6px",width:"100%",flexShrink:0,whiteSpace:"normal"});
  status.setAttribute("role","status");status.setAttribute("aria-live","polite");
  const strip=node(options,"div",{...row,justifyContent:"space-between",padding:"10px 0px",borderBottom:"1px solid rgba(155,155,155,.33)"});
  const sent=text(strip,"",{...label,fontSize:"11px",whiteSpace:"nowrap",padding:"4px 5px",borderRadius:"5px",cursor:"pointer",
    border:"1px solid transparent",backgroundColor:"rgba(65,145,255,.22)"});
  sent.setAttribute("role","button");sent.setAttribute("tabindex","0");
  const nextMode=mode=>mode==="canvas"?"hd":mode==="hd"?"fhd":"canvas";
  const sizeName=j=>j.canvas?"Original canvas":j.mode==="fhd"?"Full HD":"HD";
  function toggleSize(){
    if(!state.source||state.busy||sent.getAttribute("aria-disabled")==="true")return;
    state.mode=nextMode(state.mode||"canvas");state.message="";update();
  }
  sent.addEventListener("click",toggleSize);
  sent.addEventListener("keydown",e=>{
    if(e.key==="Enter"||e.key===" "){e.preventDefault();if(!e.repeat)toggleSize();}
  });
  sent.addEventListener("focus",()=>{sent.style.borderColor="#9acbff";});
  sent.addEventListener("blur",()=>{sent.style.borderColor="transparent";});
  text(strip,"→",{fontSize:"14px",opacity:.85});
  const output=text(strip,"",{...label,fontSize:"11px",whiteSpace:"nowrap"});
  const price=text(strip,"",{...label,borderLeft:"1px solid rgba(155,155,155,.5)",paddingLeft:"6px"});
  strip.setAttribute("aria-live","polite");
  const warning=text(options,"",{...mute,marginTop:"4px",flexShrink:0,width:"100%",whiteSpace:"normal"});
  warning.setAttribute("role","status");warning.setAttribute("aria-live","polite");
  function control(title,min,max,current,suffix,key){
    const line=node(options,"div",{...row,marginTop:key==="scale"?"3px":"0px"});
    text(line,title,{width:"56px",fontSize:"12px"});
    const slider=node(line,"sp-slider",{...flex,width:"54px",margin:"0px 8px"});
    for(const [attr,v] of Object.entries({min,max,step:1,value:current,"aria-label":title})) slider.setAttribute(attr,String(v));
    slider.value=current;
    const value=text(line,current+suffix,{...label,width:"22px",textAlign:"right"});
    function adjust(){
      const n=Number(slider.value);
      if(state.busy||!Number.isInteger(n)||n<min||n>max)return;
      state[key]=n;value.textContent=n+suffix;state.message="";update();
    }
    slider.addEventListener("input",adjust);slider.addEventListener("change",adjust);
    return {slider,sync(){
      if(Number(slider.value)!==state[key])slider.value=state[key];
      const label=state[key]+suffix;
      if(value.textContent!==label)value.textContent=label;
    }};
  }
  const scaleControl=control("Scale",1,4,state.scale,"×","scale");
  const scale=scaleControl.slider;
  const slider=control("Creativity",0,10,state.creativity,"","creativity").slider;
  const go=button(box,"Generate",()=>{if(!state.busy&&state.source&&!go.disabled)actions.generate();},{width:"100%",marginTop:"4px"},"cta");
  const progress=text(box,"",{...row,...label,height:"32px",marginTop:"4px",width:"100%",
    borderRadius:"16px",backgroundColor:"rgba(65,145,255,.22)",justifyContent:"center",textAlign:"center"});
  progress.setAttribute("role","status");progress.setAttribute("aria-live","polite");
  // A fixed spacer keeps the bottom inset visible at the end of a scrolling dock.
  const inset=node(box,"div",{height:"10px",flexShrink:0});
  inset.setAttribute("aria-hidden","true");
  let compact;
  function fitDock(){
    fitName();
    const height=box.getBoundingClientRect?box.getBoundingClientRect().height:0;
    const hasNotice=!!(warning.textContent||status.textContent);
    const short=height>0&&height<248;
    const layout=short?(hasNotice?"notice":"small"):"normal";
    if(layout===compact)return;
    compact=layout;
    box.style.padding=short?"5px 10px":"10px";
    strip.style.padding=layout==="notice"?"4px 0px":"10px 0px";
    status.style.marginTop=short?"3px":"6px";
    inset.style.height=short?"7px":"10px";
  }
  let observer;
  if(typeof ResizeObserver==="function"){
    observer=new ResizeObserver(fitDock);
    observer.observe(nameRow);observer.observe(box);
  }else if(typeof window!=="undefined"&&window.addEventListener){
    window.addEventListener("resize",fitDock);
  }
  function dispose(){
    if(observer)observer.disconnect();
    else if(typeof window!=="undefined"&&window.removeEventListener)window.removeEventListener("resize",fitDock);
  }
  const settings=wrap();
  settings.style.display="none";
  let waiting=false,visible=false,epoch=0;
  function focusOn(el){
    setTimeout(()=>{if(el&&el.focus)el.focus();},30);
  }
  function link(p,caption,fn){
    const el=text(p,caption,{fontSize:"12px",cursor:"pointer",padding:"3px 2px",border:"1px solid transparent",borderRadius:"3px",textDecoration:"underline"});
    el.setAttribute("role","button");el.setAttribute("aria-label",caption);el.setAttribute("tabindex","0");
    el.addEventListener("click",fn);
    el.addEventListener("keydown",event=>{
      if(event.key==="Enter"||event.key===" "){event.preventDefault();fn();}
    });
    el.addEventListener("focus",()=>{el.style.borderColor="#fff";});
    el.addEventListener("blur",()=>{el.style.borderColor="transparent";});
    return el;
  }
  const between={...row,justifyContent:"space-between"};
  settings.style.height="auto";
  const bar=node(settings,"div",between);
  const done=headerAction(bar,"32px","rgba(145,145,145,0.22)",()=>toggle(false));
  done.title="Close settings (Esc)";done.setAttribute("aria-label","Close settings");
  const closeIcon=node(done,"img",{width:"14px",height:"14px"});
  closeIcon.setAttribute("src","icons/close.svg");closeIcon.setAttribute("alt","");closeIcon.setAttribute("aria-hidden","true");
  const check=headerAction(bar,"112px","rgba(25,135,82,0.5)",checkUpdates);
  // Reserve the right slot even without a saved key so Version stays centered.
  const cluster=node(bar,"div",{...row,width:"32px",height:"32px"});
  function headerAction(parent,width,fill,handler){
    const el=node(parent,"div",{...row,width,height:"32px",justifyContent:"center",borderRadius:"16px",
      border:"2px solid transparent",cursor:"pointer",backgroundColor:fill});
    el.setAttribute("role","button");el.setAttribute("tabindex","0");
    el.addEventListener("focus",()=>{el.style.borderColor="#9acbff";});
    el.addEventListener("blur",()=>{el.style.borderColor="transparent";});
    el.addEventListener("click",handler);
    el.addEventListener("keydown",event=>{
      if(event.key==="Enter"||event.key===" "){event.preventDefault();if(!event.repeat)handler();}
    });
    return el;
  }
  const more=headerAction(cluster,"32px","rgba(145,145,145,0.22)",()=>{if(!waiting)reveal(!expanded,true);});
  more.title="Token actions";more.setAttribute("aria-label","Token actions");
  more.setAttribute("aria-expanded","false");more.setAttribute("aria-haspopup","menu");
  more.style.display="none";
  const dots=[0,1,2].map(i=>node(more,"div",{width:"3px",height:"3px",borderRadius:"2px",
    backgroundColor:"#fff",marginLeft:i?"3px":"0px"}));
  const icon=node(check,"img",{width:"14px",height:"14px",marginRight:"5px"});
  icon.setAttribute("alt","");icon.setAttribute("aria-hidden","true");
  icon.setAttribute("src","icons/refresh.svg");
  const version=text(check,"",{...label,color:"#fff"});
  const versionName="Version "+VERSION;
  function checkUpdates(){return perform(async()=>{
    reveal(false);
    try{return await actions.settings.check(setUpdateLabel);}
    finally{setUpdateLabel(versionName);}
  });}
  function setUpdateLabel(v){
    version.textContent=v;icon.style.display=v===versionName?"flex":"none";
    check.title="Check for updates and open the verified installer · v"+VERSION;
    check.setAttribute("aria-label",check.title);
  }
  setUpdateLabel(versionName);
  const secondary=node(settings,"div",{...row,justifyContent:"center",display:"none",marginTop:"6px",padding:"3px",borderRadius:"5px"});
  secondary.setAttribute("role","menu");secondary.setAttribute("aria-label","Token actions");
  const entry=node(settings,"div",{...col,marginTop:"12px"});
  const field=node(entry,"sp-textfield",{width:"100%",margin:"0px"});
  field.setAttribute("type","password");
  field.setAttribute("aria-label","Replicate API token");
  field.setAttribute("placeholder","Replicate API token");
  if(actions.demo)field.disabled=true;
  const save=button(entry,"Save",saveKey,{marginTop:"8px",width:"100%"},"cta");
  save.setAttribute("aria-live","polite");
  const savedLabel=text(entry,"Token saved",{...label,marginTop:"8px",height:"32px",alignItems:"center",
    justifyContent:"center",textAlign:"center",borderRadius:"16px",backgroundColor:"rgba(25,135,82,.5)",color:"#fff",display:"none"});
  savedLabel.setAttribute("role","status");savedLabel.setAttribute("aria-live","polite");
  let expanded=false,hasKey=false,checking=false,writing=false;
  function reveal(show,focus=false){
    expanded=show&&(hasKey||!!field.value);
    secondary.style.display=expanded?"flex":"none";
    more.setAttribute("aria-expanded",String(expanded));
    if(focus)focusOn(expanded?verify:more);
  }
  function saveState(){
    const draft=!!field.value||!!(actions.demo&&!hasKey);
    const caption=writing?"Saving…":checking?"Checking…":"Save";
    save.textContent=caption;
    save.setAttribute("aria-label",caption==="Save"?"Save token":caption);
    save.disabled=waiting||checking||!draft;
    const stored=hasKey&&!draft&&!checking&&!writing;
    save.style.display=stored?"none":"flex";
    save.style.justifyContent="center";
    savedLabel.style.display=stored?"flex":"none";
    more.style.display=hasKey||draft?"flex":"none";
    forget.style.display=hasKey?"flex":"none";
    field.disabled=waiting||!!actions.demo;
  }
  function saved(on){
    hasKey=on;saveState();

    reveal(false);
  }
  field.addEventListener("focus",()=>reveal(false));
  function onEdit(){
    if(!checking)epoch++;
    feedback.textContent="";feedback.style.display="none";saveState();
  }
  field.addEventListener("input",onEdit);
  async function perform(fn){
    if(waiting||checking||!visible)return;
    const current=++epoch;
    waiting=true;saveState();check.setAttribute("aria-disabled","true");
    feedback.textContent="";feedback.style.display="none";
    try{
      const note=await fn();
      if(current===epoch && visible && note){feedback.textContent=note;feedback.style.display="flex";}
    }catch(_){
      if(current===epoch&&visible){feedback.textContent="Check token or storage.";feedback.style.display="flex";}
    }finally{
      waiting=false;saveState();check.setAttribute("aria-disabled","false");
    }
  }
  function saveKey(){
    if(save.disabled)return;
    return perform(async()=>{
      const value=field.value||"";
      writing=true;saveState();
      try{
        await actions.settings.save(value);
        field.value="";saved(true);
        return "";
      }catch(e){
        const known=["Enter a valid token.","Secure storage unavailable. Token not saved.","Could not confirm save. Try again."];
        return known.includes(e.message)?e.message:"Could not confirm save. Try again.";
      }finally{writing=false;}
    });
  }
  const verify=link(secondary,"Verify",()=>perform(async()=>{
    reveal(false,true);
    const draft=field.value||"";
    const answer=await actions.settings.verify(draft||undefined);
    return draft===(field.value||"")?answer:"";
  }));
  const forget=link(secondary,"Forget",()=>perform(async()=>{
    reveal(false);
    try{await actions.settings.forget();}
    catch(_){return "Could not confirm removal.";}
    field.value="";saved(false);focusOn(actions.demo?done:field);
    return "Token removed from this device.";
  }));
  forget.style.marginLeft="24px";
  for(const item of [verify,forget])item.setAttribute("role","menuitem");
  secondary.addEventListener("keydown",e=>{
    if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)){
      e.preventDefault();focusOn(hasKey&&document.activeElement===verify?forget:verify);
    }
  });
  const feedback=text(settings,"",{fontSize:"11px",marginTop:"5px"});
  feedback.setAttribute("aria-live","polite");
  const footer=node(settings,"div",{...row,justifyContent:"center",marginTop:"12px"});
  const billing=link(footer,"Billing ↗",()=>perform(()=>{reveal(false);return actions.settings.billing();}));
  function toggle(opening){
    if(state.busy||waiting)return;
    visible=opening;reveal(false);
    const current=++epoch;
    field.value="";feedback.textContent="";feedback.style.display="none";
    settings.style.display=visible?"flex":"none";box.style.display=visible?"none":"flex";
    if(visible){
      checking=true;setUpdateLabel(versionName);saved(false);
      actions.settings.read().then(v=>{
        if(epoch===current){checking=false;saved(!!v);}
      }).catch(()=>{
        if(epoch===current){checking=false;saved(false);}
      });
      focusOn(actions.demo?done:field);
    }else{fitDock();focusOn(gear);}
  }
  settings.addEventListener("keydown",e=>{
    if(!visible)return;
    if(e.key==="Escape"||e.keyCode===27){e.preventDefault();if(expanded)reveal(false,true);else toggle(false);}
  });
  field.addEventListener("keydown",e=>{
    if(e.key==="Enter"||e.keyCode===13){e.preventDefault();saveKey();}
  });
  function update(){
    const s=state.source;
    scaleControl.sync();
    dims.textContent=s?s.width+" × "+s.height:"";
    if(state.image&&img.getAttribute("src")!==state.image)img.setAttribute("src",state.image);
    img.style.display=state.image?"flex":"none";
    const mode=state.mode||"canvas";
    const j=s?planFor(s,state.scale,state.creativity,mode):null;
    const next=s?planFor(s,state.scale,state.creativity,nextMode(mode)):null;
    if(actions.canvasAvailable)actions.canvasAvailable(!!s&&!state.busy&&!planFor(s,state.scale,state.creativity,"canvas").blocked);
    // Equal pixel sizes can still represent different framing or crop behavior.
    const caption=j&&sizeName(j);
    const prefix=mode==="canvas"?"OG ":mode==="fhd"?"FHD ":"HD ";
    sent.textContent=j?prefix+j.x+"×"+j.y:"—";
    sent.title=!s?"Select a layer":"Switch to "+sizeName(next)+" "+next.x+"×"+next.y;
    sent.setAttribute("aria-label",s?caption+" "+j.x+" × "+j.y+". "+sent.title:sent.title);
    sent.setAttribute("aria-disabled",String(!s||state.busy));
    sent.style.cursor=s&&!state.busy?"pointer":"default";
    sent.style.backgroundColor=mode==="hd"?"rgba(65,145,255,.22)":"rgba(65,145,255,.36)";
    output.textContent=j?j.width+"×"+j.height:"—";
    price.textContent=j&&!j.blocked?"≈"+j.cost:"—";
    price.title="Estimated prediction cost";
    const smaller=j&&Math.max(j.width,j.height)<Math.max(s.width,s.height);
    warning.textContent=!j?"":j.blocked||j.cropWarning||(smaller?"Output is smaller than the source.":"");
    warning.style.display=warning.textContent?"flex":"none";
    gear.setAttribute("aria-disabled",String(state.busy));
    gear.style.opacity=state.busy?"0.5":"1";
    scale.disabled=slider.disabled=state.busy;
    go.disabled=!!(state.busy||!s||j.blocked);
    go.style.display=state.busy?"none":"flex";
    go.title=j&&!j.blocked?"Generate · estimated "+j.cost:"Generate";go.setAttribute("aria-label",go.title);
    const message=state.message||"";
    progress.textContent=state.busy?(message||"Preparing…"):"";
    progress.style.display=state.busy?"flex":"none";
    const embedded=/^\d+\s*[×x]\s*\d+ PNG embedded$/.test(message);
    const notice=state.busy?"":message;
    if(status.textContent!==notice||!s)options.scrollTop=0;
    status.textContent=notice;status.title=notice;
    status.style.display=notice?"block":"none";
    fitDock();
    status.style.color=embedded?"#98e5bb":"inherit";
  }
  update();
  function resetSettings(){field.value="";reveal(false);saveState();visible=false;epoch++;checking=false;settings.style.display="none";box.style.display="flex";}
  return {dispose,name,status,progress,options,resetSettings,update,go,scale,slider,box,gear,cog,toggle,settings,field,done,save,savedLabel,verify,forget,check,billing,feedback,sent,output,price,more,secondary,warning,version,icon,dots};
}
module.exports={mount};
