"use strict";
const {app,core,action,imaging}=require("photoshop");
const {storage}=require("uxp");
const {inspectPNG,equalBytes,planFor}=require("./crystal.js");
const fs=storage.localFileSystem, binary={format:storage.formats.binary};
async function play(command){
  const [r]=await action.batchPlay([{...command,_options:{dialogOptions:"dontDisplay"}}],{});
  if(r._obj==="error") throw Error(r.message||"Photoshop command failed.");
  return r;
}
// A cheap fallback for scripted document changes with no Action notification.
function selectionKey(){
  if(!app.documents.length)return "";
  const d=app.activeDocument;
  return d.id+":"+d.activeHistoryState.id+":"+Array.from(d.activeLayers,l=>l.id).join(",");
}
function source(){
  if(!app.documents.length) throw Error("Open an RGB document.");
  const doc=app.activeDocument, layers=doc.activeLayers;
  if(layers.length!==1) throw Error("Select one layer.");
  const l=layers[0];
  if(!["pixel","smartObject"].includes(l.kind)) throw Error("Select pixels or a Smart Object.");
  if(!l.visible) throw Error("Show the selected layer first.");
  if(doc.mode!=="RGBColorMode" || !["bitDepth8","bitDepth16"].includes(doc.bitsPerChannel)) throw Error("Use an 8 or 16-bit RGB document.");
  const {left,top,right,bottom}=l.bounds;
  const width=right-left,height=bottom-top;
  if(!width||!height) throw Error("Select a non-empty layer.");
  return {doc:doc.id,layer:l.id,history:doc.activeHistoryState.id,name:l.name,left,top,width,height,canvasWidth:doc.width,canvasHeight:doc.height};
}
function check(s) {
  const now=source();
  if(["doc","layer","history","left","top","width","height","canvasWidth","canvasHeight"].some(k=>s[k]!==now[k]))
    throw Error("Source changed. No layer was placed.");
}
async function preview(s){
  return core.executeAsModal(async()=>{
  check(s);
  const opts={documentID:s.doc,layerID:s.layer,sourceBounds:{left:s.left,top:s.top,right:s.left+s.width,bottom:s.top+s.height},
    targetSize:s.width>s.height?{width:80}:{height:80},colorSpace:"RGB",componentSize:8,applyAlpha:true};
  const {imageData}=await imaging.getPixels(opts);
  try{return "data:image/jpeg;base64,"+await imaging.encodeImageData({imageData,base64:true});}
  finally{imageData.dispose();}
  },{commandName:"Read layer preview"});
}
// Keep the rendered source alpha at its original resolution. Only the
// Photoshop reads run under the modal lock. Scan the bytes after auto-close.
async function captureMask(doc){
  const width=doc.width,height=doc.height;
  const {imageData:p,sourceBounds:b}=await imaging.getPixels({documentID:doc.id,
    sourceBounds:{left:0,top:0,right:width,bottom:height},componentSize:8,colorSpace:"RGB",applyAlpha:false});
  try{
    const full=p.width===width&&p.height===height&&b.left===0&&b.top===0;
    if(p.components===3&&full)return null;
    if(![3,4].includes(p.components)||b.left<0||b.top<0||b.left+p.width>width||b.top+p.height>height)
      throw Error("Could not verify layer opacity.");
    const rgba=p.components===4?(await p.getData({chunky:true})).slice():null;
    return {width,height,full,rgba,x:b.left,y:b.top,w:p.width,h:p.height};
  }finally{p.dispose();}
}
function opacity(snapshot){
  if(!snapshot)return null;
  const {width,height,full,rgba,x,y,w,h}=snapshot;
  const alpha=new Uint8Array(width*height);
  let clear=!full;
  for(let r=0;r<h;r++){
    const row=(r+y)*width+x;
    for(let c=0;c<w;c++){
      const a=rgba?rgba[(r*w+c)*4+3]:255;
      alpha[row+c]=a;
      if(a!==255)clear=true;
    }
  }
  return clear?{alpha,width,height,left:0,top:0}:null;
}
function checkJob(s,job){
  const planned=planFor(s,job.scale,job.creativity,job.mode);
  if(planned.blocked)throw Error(planned.blocked);
  if(["width","height","x","y","pixels","cost","canvas","frameWidth","frameHeight"].some(k=>planned[k]!==job[k]))throw Error("Size or price changed. Check the preview.");
}
// Photoshop 25+ Selection.solid requires a rectangle of fully selected pixels.
// Bounds alone cannot distinguish Select All from a feathered or hollow mask.
function checkSelection(doc,s,job){
  let full;
  try{
    const selection=doc.selection;
    const b=selection.bounds;
    if(b===null)return false;
    if(!b)throw Error();
    full=job.canvas===true&&b.left===0&&b.top===0&&
      b.right===s.canvasWidth&&b.bottom===s.canvasHeight&&selection.solid===true;
  }catch(e){
    if(e&&(e.number===9||e.number===-128))throw e;
    throw Error("Cannot read the pixel selection. Check Select > Deselect.");
  }
  if(!full)throw Error("Active selection. Deselect only to process the whole input.");
  return true;
}
async function prepare(s,job){
  checkJob(s,job);
  let file,selectionError,step="create the temporary PNG";
  try{
    const folder=await fs.getTemporaryFolder();
    file=await folder.createFile("crystal-in-"+Date.now()+".png");
    const token=fs.createSessionToken(file);
    let offset=null;
    step="start editing";
    const snapshot=await core.executeAsModal(async ctx=>{
      step="recheck the active layer";
      check(s);
      const doc=app.activeDocument;
      // Some UXP hosts replace errors thrown inside executeAsModal with
      // "Request failed". Preserve this guard without changing the selection.
      step="read the pixel selection";
      try{checkSelection(doc,s,job);}
      catch(e){selectionError=e;throw e;}
      step="read layer clipping information";
      const info=await play({_obj:"get",_target:[{_ref:"layer",_id:s.layer}]});
      if(!info)throw Error("Cannot read layer clipping information.");
      if(info.group) throw Error("Select an unclipped layer.");
      step="copy the layer to a temporary document";
      const prior=new Set(Array.from(app.documents,d=>d.id));
      await play({_obj:"make",_target:[{_ref:"document"}],using:{_ref:"layer",_enum:"ordinal",_value:"targetEnum"},name:"Crystal input"});
      const scratch=app.activeDocument;
      if(prior.has(scratch.id))throw Error("Could not isolate the layer.");
      // The host closes this new document without saving on return, error or cancellation.
      step="register the temporary document";
      await ctx.hostControl.registerAutoCloseDocument(scratch.id);
      if(scratch.layers.length!==1) throw Error("Could not isolate one layer.");
      if(job.canvas){
        const b=scratch.layers[0].bounds;
        if(scratch.width!==job.x||scratch.height!==job.y||b.left!==s.left||b.top!==s.top||
          b.right!==s.left+s.width||b.bottom!==s.top+s.height)throw Error("Canvas registration changed. Upload stopped.");
      }else{
        // A placed layer can extend beyond the document. Work only on the
        // isolated duplicate and trim empty space after exposing all pixels.
        const bounds=()=>{
          const {left,top,right,bottom}=scratch.layers[0].bounds;
          if(right-left!==s.width||bottom-top!==s.height)
            throw Error("Could not preserve the whole layer. Upload stopped.");
          return {left,top,right,bottom};
        };
        const outside=b=>b.left<0||b.top<0||b.right>scratch.width||b.bottom>scratch.height;
        let b=bounds();
        if(outside(b)){
          step="reveal the off-canvas pixels";
          await scratch.revealAll();
          b=bounds();
          if(outside(b))throw Error("Off-canvas pixels unavailable. Upload stopped.");
        }
        step="crop the temporary layer";
        if(b.left!==0||b.top!==0||scratch.width!==s.width||scratch.height!==s.height)
          await scratch.crop(b);
        const framed=bounds();
        if(framed.left!==0||framed.top!==0||scratch.width!==s.width||scratch.height!==s.height)
          throw Error("Layer bounds changed. Upload stopped.");
        if(job.frameWidth!==s.width||job.frameHeight!==s.height){
          step="fit the layer to the output frame";
          if(scratch.layers[0].isBackgroundLayer)scratch.layers[0].isBackgroundLayer=false;
          await scratch.resizeCanvas(job.frameWidth,job.frameHeight);
          const pad=bounds();
          if(scratch.width!==job.frameWidth||scratch.height!==job.frameHeight||
             outside(pad)||Math.abs(pad.left*2+s.width-scratch.width)>1||
             Math.abs(pad.top*2+s.height-scratch.height)>1)
            throw Error("Could not center the layer. Upload stopped.");
          offset={left:pad.left,top:pad.top};
        }
      }
      step="read layer transparency";
      const mask=await captureMask(scratch);
      step="resize the upload to "+job.x+"×"+job.y;
      if(!job.canvas&&(scratch.width!==job.x||scratch.height!==job.y)) await scratch.resizeImage(job.x,job.y);
      if(ctx.isCancelled)throw Error("Preparation cancelled.");
      step="save the temporary PNG";
      await play({_obj:"save",as:{_obj:"PNGFormat",method:{_enum:"PNGMethod",_value:"quick"},
        PNGInterlaceType:{_enum:"PNGInterlaceType",_value:"PNGInterlaceNone"},compression:1},
        in:{_path:token,_kind:"local"},documentID:scratch.id,copy:true,lowerCase:true});
      step="close the temporary document";
      return mask;
    },{commandName:"Prepare selected layer"});
    step="recheck the layer after export";
    check(s);
    step="read the temporary PNG";
    const input=await file.read(binary);
    const meta=inspectPNG(input,job.x,job.y);
    const mask=opacity(snapshot);
    if(job.canvas&&mask&&!mask.alpha.some(a=>a>0))throw Error("No visible pixels inside the canvas.");
    if(offset){
      if(!mask)throw Error("Could not preserve transparent borders. Upload stopped.");
      mask.offset=offset;
    }
    if(mask&&!meta.alpha)throw Error("Input PNG lost transparency. Upload stopped.");
    return {input,mask};
  }catch(error){
    if(selectionError)error=selectionError;
    const code=error&&Number.isInteger(error.number)?error.number:null;
    if(code===9)throw Error("Photoshop is busy. Finish the open command first.");
    if(code===-128)throw Error("Preparation cancelled.");
    const detail=error&&typeof error.message==="string"?error.message.trim():"";
    if(detail&&!/^(?:request failed|photoshop command failed|unknown error|error)\.?$/i.test(detail))throw error;
    throw Error("Photoshop couldn't "+step+(code===null?"":" ("+code+")")+".");
  }finally{
    if(file)await file.delete().catch(()=>{});
  }
}
async function stage(bytes,job){
  const meta=inspectPNG(bytes,job.width,job.height);
  const file=await (await fs.getTemporaryFolder()).createFile("Crystal-"+Date.now()+".png");
  await file.write(bytes,binary);
  if(!equalBytes(bytes,await file.read(binary))) throw Error("Downloaded file changed. Placement stopped.");
  return {file,meta};
}
async function place(s,job,staged,mask){
  checkJob(s,job);
  const padded=!job.canvas&&(job.frameWidth!==s.width||job.frameHeight!==s.height);
  if(padded&&(!mask||!mask.offset||mask.width!==job.frameWidth||mask.height!==job.frameHeight))
    throw Error("Missing layer alignment. Placement stopped.");
  const target=job.canvas?{left:0,top:0,width:s.canvasWidth,height:s.canvasHeight}:
    padded?{left:s.left-mask.offset.left,top:s.top-mask.offset.top,width:job.frameWidth,height:job.frameHeight}:s;
  return core.executeAsModal(async ctx=>{
    check(s);
    const doc=app.activeDocument;
    const restoreAll=checkSelection(doc,s,job);
    const suspension=await ctx.hostControl.suspendHistory({documentID:s.doc,name:"Crystal Upscale "+job.scale+"×"});
    let success=false;
    try{
      await play({_obj:"placeEvent",null:{_path:fs.createSessionToken(staged.file),_kind:"local"},linked:false});
      const layer=doc.activeLayers[0];
      if(layer.id===s.layer||layer.kind!=="smartObject") throw Error("Photoshop did not create a Smart Object.");
      const read=()=>play({_obj:"get",_target:[{_ref:"layer",_id:layer.id}]});
      let info=await read();
      const t=info.smartObjectMore.transform;
      const w=t[2]-t[0],h=t[5]-t[1];
      if(Math.abs(w-target.width)>.01||Math.abs(h-target.height)>.01) await layer.scale(100*target.width/w,100*target.height/h);
      info=await read();
      const [left,top]=info.smartObjectMore.transform;
      if(Math.abs(left-target.left)>.01||Math.abs(top-target.top)>.01) await layer.translate(target.left-left,target.top-top);
      if(mask){
        // RGB outputs need source opacity. If a PNG already has an alpha
        // channel, protect transparent holes without multiplying soft edges.
        let alpha=mask.alpha;
        if(staged.meta.alpha){
          const {imageData:p,sourceBounds:b}=await imaging.getPixels({documentID:s.doc,layerID:layer.id,componentSize:8,
            sourceBounds:{left:target.left,top:target.top,right:target.left+target.width,bottom:target.top+target.height},
            colorSpace:"RGB",applyAlpha:false});
          try{
            if(p.components===4){
              const rgba=await p.getData({chunky:true});
              alpha=new Uint8Array(mask.alpha.length);
              for(let y=0;y<p.height;y++)for(let x=0;x<p.width;x++){
                const i=(b.top-target.top+y)*mask.width+b.left-target.left+x;
                const a=rgba[(y*p.width+x)*4+3];
                if(a>0)alpha[i]=Math.min(255,Math.round(255*mask.alpha[i]/a));
              }
            }
          }finally{p.dispose();}
        }
        const imageData=await imaging.createImageDataFromBuffer(alpha,{width:mask.width,height:mask.height,components:1,colorSpace:"Grayscale",colorProfile:"Gray Gamma 2.2"});
        try{await imaging.putLayerMask({imageData,documentID:s.doc,layerID:layer.id,replace:true,targetBounds:{left:target.left+mask.left,top:target.top+mask.top}});}
        finally{imageData.dispose();}
      }
      layer.name=s.name+" • Crystal "+job.width+"×"+job.height;
      info=await read();
      const size=info.smartObjectMore.size, transform=info.smartObjectMore.transform;
      if(info.smartObject.linked!==false || size.width!==job.width || size.height!==job.height)
        throw Error("Full-size embedding failed. Placement undone.");
      if([target.left,target.top,target.left+target.width,target.top+target.height].some((v,i)=>Math.abs(v-transform[[0,1,4,5][i]])>1))
        throw Error("Alignment check failed. Placement undone.");
      // Place may consume Select All. Restore it within the same undo step.
      if(restoreAll&&!checkSelection(doc,s,job)){
        await doc.selection.selectAll();
        if(!checkSelection(doc,s,job))throw Error("Cannot restore Select All.");
      }
      success=true;
      return {layer:layer.id,kind:layer.kind,linked:info.smartObject.linked,width:size.width,height:size.height,transform,hasMask:!!info.hasUserMask};
    }finally{await ctx.hostControl.resumeHistory(suspension,success);}
  },{commandName:"Embed Crystal PNG"});
}
async function saveCopy(staged){
  const file=await fs.getFileForSaving("Crystal-"+staged.meta.width+"x"+staged.meta.height+".png",{types:["png"]});
  if(file) await file.write(await staged.file.read(binary),binary);
}
module.exports={selectionKey,source,check,prepare,stage,place,saveCopy,preview};
