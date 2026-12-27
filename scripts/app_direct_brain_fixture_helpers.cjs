'use strict';
// Actual source-only observers re-pinned from test_disposable_ha_anatomy_browser.cjs 35dd3b17.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{createHash}=require('node:crypto'),{endianness}=require('node:os');
const PREFIX='brain-volume-r48-v1-',MANIFEST_SHA='e0e3b8991b80c711c8542e8c59aac8bdb49e0fbce0cbcd9fb29487fea0092a20';
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const VIEWS=['overview',...Array.from({length:13},(_,i)=>'slot-'+i)];
function loadAtlasDirectory(dir,peer=null){
 assert.equal(endianness(),'LE');const manifestRaw=fs.readFileSync(path.join(dir,PREFIX+'manifest.json'));assert.equal(sha(manifestRaw),MANIFEST_SHA);
 if(peer)assert(fs.readFileSync(path.join(peer,PREFIX+'manifest.json')).equals(manifestRaw));
 const manifest=JSON.parse(manifestRaw);assert.equal(manifest.geometryRevision,'brain-volume-r48-v1');assert.equal(manifest.activeSlotMask,'0x1fff');assert.deepEqual(Object.keys(manifest.views),VIEWS);
 const views=new Map();for(const name of VIEWS){const row=manifest.views[name],data={};
  for(const suffix of ['vertices.bin','indices.bin','ranges.json']){const file=PREFIX+name+'.'+suffix,pin=row.files[file],raw=fs.readFileSync(path.join(dir,file));assert.equal(raw.length,pin.bytes);assert.equal(sha(raw),pin.sha256);if(peer)assert(fs.readFileSync(path.join(peer,file)).equals(raw));data[suffix]=raw;}
  const vertices=new Float32Array(Uint8Array.from(data['vertices.bin']).buffer),indices=new Uint16Array(Uint8Array.from(data['indices.bin']).buffer),ranges=JSON.parse(data['ranges.json']);
  assert.equal(vertices.length/6,row.vertices);assert.equal(indices.length/3,row.triangles);
  const expected=name==='overview'?ranges.map(r=>[4,5123,r.count,r.start*2]):[[4,5123,indices.length,0]];
  views.set(name,{name,vertices,indices,ranges,expected,vertexBytes:data['vertices.bin'].length,indexBytes:data['indices.bin'].length,vertexSHA:sha(data['vertices.bin']),indexSHA:sha(data['indices.bin'])});
 }return {manifest,views};
}
function installAtlasProbe(){
 const P=WebGLRenderingContext.prototype,records=new WeakMap(),names=new WeakMap(),locations=new WeakMap();let next=0;
 function current(gl){if(!gl.canvas?.classList?.contains('brain-anatomy-underlay'))return null;let r=records.get(gl.canvas);if(!r){r={id:++next,bufferIds:new WeakMap(),nextBuffer:0,bound:{},attributes:{},enabled:new Set(),uploads:[],uniforms:{},draws:[],at:0,frames:0,clearMask:null,serial:0,errors:[],mutations:[],deleted:0,frameTimes:[],submitMs:0,uploadMs:0};records.set(gl.canvas,r);}r.serial++;return r;}
 const uniform=P.getUniformLocation;P.getUniformLocation=function(program,name){
  const result=uniform.call(this,program,name);if(result&&current(this)){names.set(result,name);
   let programs=locations.get(this);if(!programs){programs=new WeakMap();locations.set(this,programs);}
   let map=programs.get(program);if(!map){map=new Map();programs.set(program,map);}map.set(name,result);
  }return result;
 };
 const uniformRead=(gl,name)=>{
  const program=gl.getParameter(gl.CURRENT_PROGRAM),loc=program&&locations.get(gl)?.get(program)?.get(name);
  if(!loc)return null;const value=gl.getUniform(program,loc);
  return typeof value==='boolean'?Number(value):typeof value==='number'&&Number.isFinite(value)?value:null;
 };
 for(const method of ['uniform1i','uniform1f','uniform2f','uniform3f','uniform4f']){const prior=P[method];P[method]=function(location,...values){const r=current(this),name=names.get(location);if(r&&name)r.uniforms[name]=values.slice();return prior.call(this,location,...values);};}
 const create=P.createBuffer;P.createBuffer=function(){const buffer=create.call(this),r=current(this);if(r&&buffer)r.bufferIds.set(buffer,++r.nextBuffer);return buffer;};
 const bind=P.bindBuffer;P.bindBuffer=function(target,buffer){const result=bind.call(this,target,buffer),r=current(this);if(r)r.bound[target]=buffer===null?null:r.bufferIds.get(buffer)??-1;return result;};
 const attr=P.vertexAttribPointer;P.vertexAttribPointer=function(index,size,type,normalized,stride,offset){const result=attr.call(this,index,size,type,normalized,stride,offset),r=current(this);if(r)r.attributes[index]={index,size,type,normalized,stride,offset,buffer:r.bound[34962]??null};return result;};
 for(const [method,enable] of [['enableVertexAttribArray',true],['disableVertexAttribArray',false]]){const prior=P[method];P[method]=function(index){const result=prior.call(this,index),r=current(this);if(r){if(enable)r.enabled.add(index);else r.enabled.delete(index);}return result;};}
 const data=P.bufferData;P.bufferData=function(target,value,usage){const start=performance.now(),r=current(this);let upload;
  if(r){const valid=ArrayBuffer.isView(value)&&value.byteLength>0&&value.byteLength<=2*1024*1024&&r.uploads.length<4;
   const copy=valid?Uint8Array.from(new Uint8Array(value.buffer,value.byteOffset,value.byteLength)):null;
   upload={target,buffer:r.bound[target]??null,usage,bytes:copy?.byteLength??null,hash:copy&&crypto.subtle?crypto.subtle.digest('SHA-256',copy).then(h=>Array.from(new Uint8Array(h),x=>x.toString(16).padStart(2,'0')).join('')):Promise.resolve(null)};
  }
  const result=data.call(this,target,value,usage);if(r){if(r.uploads.length<4)r.uploads.push(upload);else if(!r.mutations.includes('excess upload'))r.mutations.push('excess upload');r.uploadMs+=performance.now()-start;}return result;
 };
 const sub=P.bufferSubData;P.bufferSubData=function(...args){const r=current(this);if(r&&!r.mutations.includes('bufferSubData'))r.mutations.push('bufferSubData');return sub.apply(this,args);};
 const clear=P.clear;P.clear=function(mask){const result=clear.call(this,mask),r=current(this);if(r){r.draws=[];r.submitMs=0;r.frames++;r.clearMask=mask;r.at=performance.now();r.frameTimes.push(r.at);if(r.frameTimes.length>32)r.frameTimes.shift();}return result;};
 const draw=P.drawElements;P.drawElements=function(mode,count,type,offset){const start=performance.now(),result=draw.call(this,mode,count,type,offset),r=current(this);if(r)r.submitMs+=performance.now()-start;if(r&&r.draws.length<16)r.draws.push({mode,count,type,offset,present:r.uniforms.present?.[0]??null,presentRead:uniformRead(this,'present'),proof:r.uniforms.overviewCurrentProof?.[0]??null,proofRead:uniformRead(this,'overviewCurrentProof'),tint:r.uniforms.baseColor?.slice()??null,element:r.bound[34963]??null,attributes:[...r.enabled].sort((a,b)=>a-b).map(i=>r.attributes[i]??null)});return result;};
 const err=P.getError;P.getError=function(){const result=err.call(this),r=current(this);if(r&&result!==0&&r.errors.length<16)r.errors.push(result);return result;};
 const del=P.deleteBuffer;P.deleteBuffer=function(buffer){const result=del.call(this,buffer),r=current(this);if(r)r.deleted++;return result;};
 const rawFrame=(canvas,r)=>{const rect=canvas.getBoundingClientRect();return {id:r.id,uniforms:{...r.uniforms},draws:r.draws.map(x=>({...x})),width:canvas.width,height:canvas.height,cssWidth:rect.width,cssHeight:rect.height,hidden:canvas.hidden,connected:canvas.isConnected,at:r.at,frames:r.frames,clearMask:r.clearMask,serial:r.serial,errors:r.errors.slice(),mutations:r.mutations.slice(),deleted:r.deleted,bufferCount:r.nextBuffer,frameTimes:r.frameTimes.slice(),submitMs:r.submitMs,uploadMs:r.uploadMs};};
 const digests=(r,snap)=>Promise.all(r.uploads.map(async ({hash,...row})=>({...row,sha256:await hash}))).then(rows=>({...snap,uploads:rows}));
 window.fixtureAtlasFrame=async canvas=>{const r=records.get(canvas);if(!r)return null;const snap=await digests(r,rawFrame(canvas,r));return stillCurrent(canvas,snap)?snap:null;};
 // Historical capture only at the actual bound, attached overview event.
 // It is retained as an already witnessed frame, not revalidated as a
 // currently visible frame after the legitimate selected-slot retirement.
 window.fixtureAtlasBoundFrame=canvas=>{const r=records.get(canvas);if(!r)return null;
  const snap=rawFrame(canvas,r);
  if(!canvas.isConnected||canvas.hidden||r.draws.length!==13||!stillCurrent(canvas,{...snap,uploads:r.uploads}))return null;
  return digests(r,snap);
 };
 // A new draw/clear/retirement can run in a queued microtask after the
 // async snapshot resolves. Recheck the same canvas record synchronously
 // at the actual callback's final emission boundary; this observes only.
 function stillCurrent(canvas,snap){
  const r=records.get(canvas);
  return !!r&&r.id===snap.id&&r.serial===snap.serial&&r.frames===snap.frames&&r.clearMask===snap.clearMask&&
   r.deleted===snap.deleted&&r.uploads.length===snap.uploads.length&&r.mutations.length===snap.mutations.length&&
   r.errors.length===snap.errors.length&&r.draws.length===snap.draws.length&&canvas.isConnected&&!canvas.hidden;
 }
 window.fixtureAtlasFrameCurrent=stillCurrent;
 // An exact local stamp immediately after a real scene draw. No new GL call.
 window.fixtureAtlasFrameStamp=canvas=>{
  const r=records.get(canvas);
  return r&&canvas.isConnected&&!canvas.hidden?{frameId:r.id,frameSerial:r.serial}:null;
 };
 // Failure-only identity predicates: the live GL record is not drawn,
 // mutated or returned as raw data, even if its asynchronous read raced.
 window.fixtureAtlasFrameIdentity=(canvas,before)=>{
  const r=records.get(canvas);
  return {sameFrameId:!!r&&r.id===before.frameId,sameFrameSerial:!!r&&r.serial===before.frameSerial};
 };
}
function verifyActualFrame(f,view){
 assert.deepEqual(f.draws.map(r=>[r.mode,r.type,r.count,r.offset]),view.expected);
 assert.equal(f.bufferCount,2);assert.equal(f.uploads.length,2);assert.deepEqual(f.mutations,[]);assert.equal(f.deleted,0);
 const [vertex,index]=f.uploads;assert.deepEqual([vertex.target,vertex.usage,vertex.bytes,vertex.sha256],[34962,35044,view.vertexBytes,view.vertexSHA]);assert.deepEqual([index.target,index.usage,index.bytes,index.sha256],[34963,35044,view.indexBytes,view.indexSHA]);
 assert(Number.isInteger(vertex.buffer)&&vertex.buffer>0&&Number.isInteger(index.buffer)&&index.buffer>0&&vertex.buffer!==index.buffer);
 for(const row of f.draws){assert.equal(row.element,index.buffer);assert.equal(row.attributes.length,2);assert.equal(new Set(row.attributes.map(x=>x?.index)).size,2);assert.deepEqual(row.attributes.map(x=>[x?.buffer,x?.size,x?.type,x?.normalized,x?.stride,x?.offset]).sort((a,b)=>a[5]-b[5]),[[vertex.buffer,3,5126,false,24,0],[vertex.buffer,3,5126,false,24,12]]);}
 assert.deepEqual(f.errors,[]);assert(f.id>0&&f.width>0&&f.height>0&&f.width<=2048&&f.height<=2048&&f.cssWidth>0&&f.cssHeight>0);return f;
}
// Seal the observed frame to the still-attached current canvas after the
// asynchronous digest from bufferData. No getContext/draw/input/HA call here.
async function actualCurrentFrame(canvas,view,withPose=false,focusWitness=null,reportFocusFailure=null,focusMode=null,returnOverviewWait=false,reportRectFailure=null){
 // Returning to the real overview publishes its rows synchronously before
 // the old selected underlay is retired and the new async mesh is drawn.
 // Move the existing one visible wait before count only for that journey;
 // do not extend any wait, permit a duplicate, or change current-frame proof.
 if(returnOverviewWait){
  assert(view.name==='overview'&&withPose===true&&focusWitness===null&&focusMode===null);
  await canvas.waitFor({state:'visible'});
 }
 assert.equal(await canvas.count(),1);
 if(!returnOverviewWait)await canvas.waitFor({state:'visible'});
 const frame=await canvas.evaluate((el,{count,withPose,focusWitness,focusMode})=>new Promise((resolve,reject)=>{
  // Fixed failure-only booleans; no new draw, timing or acceptance condition.
  const blankFocus=(frameReason,poseReason)=>({frameReason,poseReason,frameCurrent:false,sameFrameId:false,sameFrameSerial:false,
   sameCanvasSize:false,sameStageSize:false,basisCurrent:false,sameScene:false,sameScope:false,samePose:false,samePoseSerial:false,
   lastRevisionSame:false,revisionPlusOne:false,sameLastSemanticDraw:false,sameDrawSize:false,noFlightOrTransfer:false});
  const end=performance.now()+12000;const poll=async()=>{try{
   const r=await el.ownerDocument.defaultView.fixtureAtlasFrame(el),stage=el.closest('.brain-figure'),doc=el.ownerDocument;
   const box=el.getBoundingClientRect(),bounds=stage?.getBoundingClientRect(),style=getComputedStyle(el);
   const none=value=>value==null||value===''||value==='none';
   const paintable=c=>c.display!=='none'&&c.visibility==='visible'&&Number(c.opacity)>0&&c.contentVisibility!=='hidden'&&
    [c.clipPath,c.webkitClipPath,c.maskImage,c.webkitMaskImage].every(none);
   if(r&&r.draws.length===count&&r.connected&&!r.hidden&&el.isConnected&&!el.hidden&&!doc.hidden&&
      stage?.isConnected&&stage.querySelectorAll('canvas.brain-anatomy-underlay').length===1&&stage.querySelector('canvas.brain-anatomy-underlay')===el&&
      paintable(style)&&paintable(getComputedStyle(stage))&&box.width>0&&box.height>0&&
      box.width===r.cssWidth&&box.height===r.cssHeight&&bounds?.width>0&&bounds?.height>0&&
      doc.defaultView.fixtureAtlasFrameCurrent(el,r)===true){
     // Ordinary reads remain draw-current. The explicit armed semantic marker
     // has a separate bounded receipt of its actual settled last draw.
     const probe=doc.defaultView.fixtureMiniPoseProbe;
     const pose=withPose?(focusWitness&&focusMode?probe?.readFocus(stage,el,r,focusWitness,focusMode):probe?.read(stage)):null;
    if(!withPose||pose&&doc.defaultView.fixtureAtlasFrameCurrent(el,r)===true){
      let rectStyle=null;
      // Exact failure-only CSS evidence, in the same accepted frame task.
      // No new draw/read loop, no absolute positions, no effect on admission.
      if(focusMode==='marker'&&focusWitness&&[box.left-bounds.left,box.top-bounds.top,box.width-bounds.width,box.height-bounds.height].some(v=>Math.abs(v)>2)){
       try{
        const css=getComputedStyle(stage),px=v=>typeof v==='string'&&/^\d+(?:\.\d+)?px$/.test(v)?Number.parseFloat(v):NaN,
         parts=['borderLeftWidth','borderRightWidth','borderTopWidth','borderBottomWidth','paddingLeft','paddingRight','paddingTop','paddingBottom'].map(k=>px(css[k]));
        if(parts.every(v=>Number.isFinite(v)&&v>=0&&v<=64))
         rectStyle={borderX:parts[0]+parts[1],borderY:parts[2]+parts[3],paddingX:parts[4]+parts[5],paddingY:parts[6]+parts[7],
          canvasAbsolute:style.position==='absolute',canvasInsetZero:['left','right','top','bottom'].every(k=>px(style[k])===0),
          canvasBorderBox:style.boxSizing==='border-box',stageBorderBox:css.boxSizing==='border-box',directCanvasParent:el.parentElement===stage};
       }catch{/* Existing strict rectangle failure below remains decisive. */}
      }
      return resolve({...r,current:true,canvasBox:[box.left,box.top,box.width,box.height],stageBox:[bounds.left,bounds.top,bounds.width,bounds.height],...(withPose?{pose}:{}),...(rectStyle?{rectStyle}:{})});
    }
   }
   if(performance.now()>end){
    if(focusWitness)try{
     const current=!!r&&doc.defaultView.fixtureAtlasFrameCurrent(el,r)===true;
     const frameReason=!r?'frame-record':r.draws.length!==count?'draw-count':
      !(r.connected&&!r.hidden&&el.isConnected&&!el.hidden&&!doc.hidden)?'canvas-lifetime':
      !(stage?.isConnected&&stage.querySelectorAll('canvas.brain-anatomy-underlay').length===1&&stage.querySelector('canvas.brain-anatomy-underlay')===el)?'stage-roster':
      !(paintable(style)&&paintable(getComputedStyle(stage)))?'paintability':
      !(box.width>0&&box.height>0&&bounds?.width>0&&bounds?.height>0)?'dimensions':
      box.width!==r.cssWidth||box.height!==r.cssHeight?'frame-size':!current?'frame-retired':'pose-or-final-frame';
     const frameIdentity=doc.defaultView.fixtureAtlasFrameIdentity?.(el,focusWitness);
     const poseDiagnostic=doc.defaultView.fixtureMiniPoseProbe?.diagnose(stage,focusWitness);
     return resolve({focusFailure:{...blankFocus(frameReason,'unavailable'),frameCurrent:current,
      ...frameIdentity,sameCanvasSize:box.width===focusWitness.cssWidth&&box.height===focusWitness.cssHeight&&
       el.width===focusWitness.pixelWidth&&el.height===focusWitness.pixelHeight,
      sameStageSize:bounds?.width===focusWitness.stageWidth&&bounds?.height===focusWitness.stageHeight,...poseDiagnostic}});
    }catch{/* Still reject at the original deadline. */}
    return reject(Error('current attached exact atlas frame unavailable'));
   }
   requestAnimationFrame(poll);
  }catch(e){
   if(focusWitness)return resolve({focusFailure:blankFocus('exception','unavailable')});
   reject(e);
  }};poll();
 }),{count:view.expected.length,withPose,focusWitness,focusMode});
 if(focusWitness&&frame?.focusFailure){
  reportFocusFailure?.(frame.focusFailure);
  throw Error('current attached exact atlas frame unavailable');
 }
 return verifyCurrentFrame(frame,view,focusMode==='marker'?focusWitness:null,reportRectFailure);
}
function verifyCurrentFrame(frame,view,focusWitness=null,reportRectFailure=null){
 assert(frame.current===true&&frame.connected===true&&frame.hidden===false);
 assert(Number.isSafeInteger(frame.serial)&&frame.serial>0&&Number.isSafeInteger(frame.frames)&&frame.frames>0&&frame.clearMask===0x4100,'actual current color/depth clear and observed frame');
 const rotation=frame.uniforms.rotation;
 assert(Array.isArray(rotation)&&rotation.length===4&&rotation.every(Number.isFinite)&&
  Math.abs(Math.hypot(rotation[0],rotation[1])-1)<1e-6&&Math.abs(Math.hypot(rotation[2],rotation[3])-1)<1e-6,'actual unit rotation pairs');
 assert(frame.canvasBox.length===4&&frame.stageBox.length===4&&[...frame.canvasBox,...frame.stageBox].every(Number.isFinite));
 assert(frame.canvasBox[2]===frame.cssWidth&&frame.canvasBox[3]===frame.cssHeight&&frame.stageBox[2]>0&&frame.stageBox[3]>0);
 // Keep the exact existing strict rectangle check; emit only its failure.
 if(focusWitness&&reportRectFailure&&!frame.canvasBox.every((value,i)=>Math.abs(value-frame.stageBox[i])<=2)){
  try{
   const slot=/^slot-(0|[1-9]|1[0-2])$/.exec(view.name)?.[1],delta=frame.canvasBox.map((v,i)=>v-frame.stageBox[i]),
    [dx,dy,dw,dh]=delta.map(v=>Math.round(v*1000)/1000),pose=frame.pose;
   if(slot!==undefined)
    reportRectFailure({slot:Number(slot),dx,dy,dw,dh,badX:Math.abs(delta[0])>2,badY:Math.abs(delta[1])>2,
     badWidth:Math.abs(delta[2])>2,badHeight:Math.abs(delta[3])>2,
     stageWidth:frame.stageBox[2],stageHeight:frame.stageBox[3],canvasWidth:frame.cssWidth,canvasHeight:frame.cssHeight,
     markerEpoch:pose?.markerInputEpoch===true,sameFrameId:frame.id===focusWitness.frameId,sameFrameSerial:frame.serial===focusWitness.frameSerial,
     sameCanvasSize:frame.cssWidth===focusWitness.cssWidth&&frame.cssHeight===focusWitness.cssHeight&&frame.width===focusWitness.pixelWidth&&frame.height===focusWitness.pixelHeight,
     sameStageSize:frame.stageBox[2]===focusWitness.stageWidth&&frame.stageBox[3]===focusWitness.stageHeight,
     samePoseSerial:pose?.serial===focusWitness.poseSerial,sameScene:pose?.scene===focusWitness.scene,sameScope:pose?.scope===focusWitness.scope,
     samePose:Array.isArray(pose?.pose)&&Array.isArray(focusWitness.pose)&&pose.pose.length===5&&focusWitness.pose.length===5&&pose.pose.every((v,i)=>v===focusWitness.pose[i]),
     revisionPlusOne:pose?.revision===focusWitness.revision+1,style:frame.rectStyle??null});
  }catch{/* Never replace the exact failure with a diagnostic error. */}
 }
 assert(frame.canvasBox.every((value,i)=>Math.abs(value-frame.stageBox[i])<=2),'current canvas fits owning stage');
 return verifyActualFrame(frame,view);
}
// Logical palette and each actually mounted hull are different evidence.
function verifyOverviewBinding(swatches,mountedHulls,anchors,selected,palette){
 assert(anchors.length===13&&new Set(anchors).size===13&&anchors.includes(selected));
 assert(swatches.length===13&&mountedHulls.length>0&&mountedHulls.length<=13);
 const colors=new Map();
 for(const {anchor,hex} of swatches){
  assert(anchors.includes(anchor)&&!colors.has(anchor)&&typeof hex==='string'&&/^#[0-9a-f]{6}$/i.test(hex));
  const slot=palette.indexOf(hex.toLowerCase());assert(slot>=0);
  colors.set(anchor,{hex,slot});
 }
 assert.equal(new Set([...colors.values()].map(item=>item.slot)).size,13);
 const seen=new Set();
 for(const {anchor,hex,opacity} of mountedHulls){
  assert(colors.has(anchor)&&!seen.has(anchor)&&hex===colors.get(anchor).hex&&opacity==='0');
  seen.add(anchor);
 }
 assert(seen.has(selected),'original selected target hull is still actually mounted with the exact color');
 return colors;
}
function exactTint(draw,hex,present){
 assert.equal(draw.present,present);
 const base=[1,3,5].map(offset=>parseInt(hex.slice(offset,offset+2),16)/255),peak=Math.max(...base);
 const expected=base.map(value=>present?value-.18*(peak-value):value);
 assert(Array.isArray(draw.tint)&&draw.tint.length===3&&draw.tint.every((value,index)=>Number.isFinite(value)&&Math.abs(value-expected[index])<1e-8),'exact palette/presence draw');
}
function exactSelectedBounds(view,frame){
 const {rotation:r,lens:l,pan:p,modelCenter:c,modelScale:s}=frame.uniforms;
 assert([r?.length,l?.length,p?.length,c?.length,s?.length].join(',')==='4,3,2,3,1');
 assert([...r,...l,...p,...c,...s].every(Number.isFinite)&&l[0]>0&&l[1]>0&&l[2]>0&&s[0]>0);
 // Project the exact closed slot's vertices using the actual frame uniforms,
 // independently checking every coordinate in the stage, not the DOM swatch.
 let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
 for(let i=0;i<view.vertices.length;i+=6){
  const [x,y,z]=[0,1,2].map(k=>(view.vertices[i+k]-c[k])*s[0]);
  const side=r[0]*x+r[1]*z,forward=r[0]*z-r[1]*x,depth=l[0]-(r[3]*y+r[2]*forward);
  assert(depth>.1&&depth<=20,'selected exact mesh in front of camera');
  const sx=side*l[1]/depth+p[0],sy=(r[2]*y-r[3]*forward)*l[2]/depth+p[1];
  minX=Math.min(minX,sx);maxX=Math.max(maxX,sx);minY=Math.min(minY,sy);maxY=Math.max(maxY,sy);
 }
 assert(minX>=-1-1e-6&&maxX<=1+1e-6&&minY>=-1-1e-6&&maxY<=1+1e-6,'full selected closed mesh fits its current stage');
 assert(maxX-minX>1e-6&&maxY-minY>1e-6,'actual selected mesh has positive projected extent on both axes');
}

/* M3 exclusively reuses actual native-free Main App transport. The atlas
 * observer above is the existing genuine fixture's read-only GL probe,
 * with an exact real program readback for the two presence/proof uniforms.
 * Never call getContext, draw, camera setters or inject a renderer result. */
const m3Keys=(v,names)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===names.slice().sort().join(',');
function prepareM3(root,data,{miniMode=false}={}){
 assert(m3Keys(data.brain,['mode','roots','member']));
 const {mode,roots,member}=data.brain;assert(['complete','partial'].includes(mode));assert(!miniMode||mode==='complete');
 assert.equal(roots.length,mode==='complete'?13:14);
 assert.deepEqual(roots.filter(r=>r.hidden).map(r=>r.entity),mode==='partial'?[roots.at(-1).entity]:[]);
 for(const row of roots){
  assert(m3Keys(row,['entity','registry_id','name','tag','area','state','hidden']));
  assert(/^binary_sensor\.[a-z0-9_]+$/.test(row.entity)&&/^[a-f0-9]{32}$/.test(row.registry_id)&&
   typeof row.name==='string'&&typeof row.tag==='string'&&typeof row.area==='string'&&['on','off','unavailable'].includes(row.state)&&typeof row.hidden==='boolean');
 }
 for(const key of ['entity','registry_id','tag','area'])assert.equal(new Set(roots.map(r=>r[key])).size,roots.length);
 assert.equal(roots[0].entity,data.anchor);assert.equal(roots[0].area,data.area);assert.equal(roots[0].state,'on');
 assert.equal(roots[1].state,'off');assert.equal(roots[2].state,'unavailable');
 assert(m3Keys(member,['entity','registry_id','area','tag','state'])&&/^sensor\.[a-z0-9_]+$/.test(member.entity)&&/^[a-f0-9]{32}$/.test(member.registry_id));
 assert.equal(member.area,roots[1].area);assert.equal(member.tag,roots[1].tag);assert.equal(member.state,'19.25');
 const included=roots.filter(r=>!r.hidden),web=path.join(root,'pilotsuite/pilotsuite/web'),atlasDir=path.join(web,'app-panel');
 const atlas=loadAtlasDirectory(atlasDir,path.join(root,'custom_components/pilotsuite_single_action'));
 const paletteRaw=fs.readFileSync(path.join(atlasDir,'brain-anatomy-segments-v1.json'));
 assert.equal(sha(paletteRaw),atlas.manifest.sourceAssetPins['brain-anatomy-segments-v1.json']);
 const palette=JSON.parse(paletteRaw);assert.equal(palette.length,14);
 // Independent expected mapping for an empty browser-session assignment:
 // actual exact registry IDs, ASCII order, no user-facing labels as keys.
 const ordered=included.slice().sort((a,b)=>a.registry_id<b.registry_id?-1:a.registry_id>b.registry_id?1:0);
 const colors=new Map(ordered.map((r,slot)=>[r.entity,{slot,hex:palette.find(p=>p.id===slot).color,present:r.state==='on'?1:0}]));
 const files=new Map(),add=(name,kind='module')=>{
  const raw=fs.readFileSync(path.join(web,name));files.set('assets/'+name,{bytes:raw.length,sha256:sha(raw),kind});
 };
 const common=['stock-brain.js','stock-brain-motion.js','stock-scene-preview.js','app-panel/brain-v7.js','app-panel/brain-scene-v5.js'];
 for(const name of common)add(name);
 if(mode==='complete'){
  for(const name of ['brain-anatomy-preferences-v1.js','brain-anatomy-slots-v1.js','brain-anatomy-renderer-v1.js','brain-anatomy-paint-v1.js'])add('app-panel/'+name);
  add('app-panel/brain-anatomy-segments-v1.json','metadata');
  for(const variant of ['overview','slot-'+colors.get(data.anchor).slot,'slot-'+colors.get(roots[1].entity).slot])
   for(const suffix of ['vertices.bin','indices.bin','ranges.json'])add('app-panel/'+PREFIX+variant+'.'+suffix,variant);
 }
 // The M2 Original helper is admitted only by the existing exact gesture
 // gate in the outer driver; keep it separate from geometry assets.
 const originalRaw=fs.readFileSync(path.join(atlasDir,'zone-v27.js'));
 const originalPin={bytes:originalRaw.length,sha256:sha(originalRaw)};
 const stages=['stock-main-brain-overview','stock-main-brain-zone-a','stock-main-brain-return-overview','stock-main-brain-initial-b'];
 const miniFull='stock-main-mini-full-a';
 const miniPhases=new Map(miniMode?[['stock-main-mini-a',roots[0]],['stock-main-mini-return-a',roots[0]],['stock-main-mini-b-after-a',roots[1]]]:
  mode==='complete'?[['stock-main-mini-before-initial-b',roots[1]]]:[]);
 const fullPhases=miniMode?[miniFull]:stages;
 const allowedPhase=stage=>fullPhases.includes(stage)||miniPhases.has(stage);
 const phaseGeometry=stage=>{
  const mini=miniPhases.get(stage);
  if(mini)return ['slot-'+colors.get(mini.entity).slot];
  const geometry=['overview','slot-'+colors.get(data.anchor).slot,'slot-'+colors.get(roots[1].entity).slot];
  if(miniMode)return stage===miniFull?['overview',geometry[1]]:[];
  return stage===stages[0]||stage===stages[2]?['overview']:stage===stages[1]?[geometry[1]]:stage===stages[3]?['overview',geometry[2]]:[];
 };
 const requests=new Map(),pending=new Set();
 // The same exact slot module has a direct import and two static import
 // consumers. The routed WebKit fixture actually observed a second GET
 // during initial overview with HTTP cache disabled. Only this one
 // additional immutable source response is admitted, not arbitrary repeats.
 const slotModule='assets/app-panel/brain-anatomy-slots-v1.js';
 let slotFirstOverview=false;
 // Initial B opens a fresh Full mount on its already admitted zone.
 // The existing source reads the immutable palette for roster preparation,
 // its actual initial overview renderer, and its actual selected B renderer.
 // The third GET is possible only after both exact initial-B geometry
 // triplets were admitted. Each still needs its own fulfilled receipt,
 // exact phase/body digest and the final zero-pending audit below; do not
 // depend on Node's fulfillment callback deletion order.
 const metadataURL='assets/app-panel/brain-anatomy-segments-v1.json';
 const initialBGeometryAdmitted=()=>['overview','slot-'+colors.get(roots[1].entity).slot].every(view=>
  ['vertices.bin','indices.bin','ranges.json'].every(suffix=>
   requests.get(stages[3]+'|assets/app-panel/'+PREFIX+view+'.'+suffix)===1));
 const miniFullGeometryAdmitted=()=>phaseGeometry(miniFull).every(view=>
  ['vertices.bin','indices.bin','ranges.json'].every(suffix=>requests.get(miniFull+'|assets/app-panel/'+PREFIX+view+'.'+suffix)===1));
 const firstModulePhase=miniMode?'stock-main-mini-a':stages[0];
 const assetLimit=(url,pin,stage)=>pin.kind==='metadata'?
  (mode==='complete'&&url===metadataURL&&(stage===stages[3]&&initialBGeometryAdmitted()||stage===miniFull&&miniMode&&miniFullGeometryAdmitted())?3:2):
  mode==='complete'&&url===slotModule&&stage===firstModulePhase&&
  (!requests.has('module|'+slotModule)||slotFirstOverview)?2:1;
 // Read-only, bounded failure evidence. Neither these keys nor the
 // classification participate in the actual permit decision below.
 const assetKeys=new Map([
  ['assets/stock-brain.js','stock-brain'],['assets/stock-brain-motion.js','stock-brain-motion'],
  ['assets/stock-scene-preview.js','stock-scene-preview'],['assets/app-panel/brain-v7.js','brain-v7'],
  ['assets/app-panel/brain-scene-v5.js','brain-scene-v5'],
  ['assets/app-panel/brain-anatomy-preferences-v1.js','anatomy-preferences'],
  ['assets/app-panel/brain-anatomy-slots-v1.js','anatomy-slots'],
  ['assets/app-panel/brain-anatomy-renderer-v1.js','anatomy-renderer'],
  ['assets/app-panel/brain-anatomy-paint-v1.js','anatomy-paint'],
  ['assets/app-panel/brain-anatomy-segments-v1.json','anatomy-segments']
 ]);
 const geometryViews=['overview',...Array.from({length:13},(_,i)=>'slot-'+i)];
 for(const view of geometryViews)for(const [suffix,kind] of [['vertices.bin','vertices'],['indices.bin','indices'],['ranges.json','ranges']])
  assetKeys.set('assets/app-panel/'+PREFIX+view+'.'+suffix,'r48-'+view+'-'+kind);
 const assetPhase=stage=>[...fullPhases,...miniPhases.keys(),'stock-main-zones','stock-main-selection','stock-main-brain-original',
   'stock-main-audit','stock-main-cleanup','stock-sidebar','one-stock-owner-login','setup'].includes(stage)?stage:'other';
 const diagnosticPermit=(url,method,stage,body)=>{
  const pin=files.get(url),kind=pin&&['module','metadata',...geometryViews].includes(pin.kind)?pin.kind:'other';
  const allowed=phaseGeometry(stage);
  const preCount=pin?requests.get((pin.kind==='module'?'module':stage)+'|'+url)??0:null,limit=pin?assetLimit(url,pin,stage):null;
  const reason=!pin?'unknown-file':method!=='GET'?'method':body?'body':!allowedPhase(stage)?'phase':
   !['module','metadata'].includes(pin.kind)&&!allowed.includes(pin.kind)?'view':preCount>=limit?'repeat':'would-admit';
  return Object.freeze({assetKey:assetKeys.get(url)??'other',kind,method:['GET','HEAD','POST'].includes(method)?method:'other',
   phase:assetPhase(stage),preCount,limit,reason});
 };
 const permit=(url,method,stage,body)=>{
  const pin=files.get(url);if(!pin||method!=='GET'||body||!allowedPhase(stage))return null;
  const allowed=phaseGeometry(stage);
  if(!['module','metadata'].includes(pin.kind)&&!allowed.includes(pin.kind))return null;
  const key=(pin.kind==='module'?'module':stage)+'|'+url,
    count=requests.get(key)??0,limit=assetLimit(url,pin,stage);
  if(count>=limit)return null;
  if(url===slotModule&&count===0)slotFirstOverview=stage===firstModulePhase;
  requests.set(key,count+1);const receipt={key,url,stage,pin};pending.add(receipt);return receipt;
 };
 const complete=(receipt,stage,body)=>{
  if(!pending.has(receipt)||receipt.stage!==stage||body.length!==receipt.pin.bytes||sha(body)!==receipt.pin.sha256)return false;
  pending.delete(receipt);return true;
 };
 const validateRegistry=(key,rows)=>{
  const exact=(field,value)=>rows.filter(r=>r?.[field]===value);
  if(key==='config/label_registry/list')return roots.every(row=>exact('label_id',row.tag).length===1)&&exact('label_id','habitus_zone').length===1;
  if(key==='config/area_registry/list')return roots.every(row=>{
   const a=exact('area_id',row.area);return a.length===1&&Array.isArray(a[0].labels)&&a[0].labels.length===1&&a[0].labels[0]===row.tag;
  });
  if(key!=='config/entity_registry/list')return false;
  return roots.every(row=>{
   const a=exact('entity_id',row.entity),r=a[0];
   return a.length===1&&r.id===row.registry_id&&r.area_id===row.area&&r.disabled_by===null&&r.hidden_by===(row.hidden?'user':null)&&
    Array.isArray(r.labels)&&r.labels.length===2&&r.labels.includes('habitus_zone')&&r.labels.includes(row.tag);
  })&&exact('entity_id',member.entity).length===1&&exact('entity_id',member.entity)[0].id===member.registry_id&&
    exact('entity_id',member.entity)[0].area_id===member.area&&exact('entity_id',member.entity)[0].labels.length===1&&exact('entity_id',member.entity)[0].labels[0]===member.tag;
 };
 const verifyAssets=()=>{
  assert.equal(pending.size,0);
  let slotModuleRequests=0,initialBMetadataRequests=0;
  for(const [url,pin] of files)if(pin.kind==='module'){
   const count=requests.get('module|'+url);
   if(mode==='complete'&&url===slotModule){
    assert(count===1||count===2&&slotFirstOverview,url);slotModuleRequests=count;
   }else assert.equal(count,1,url);
  }
  if(mode==='complete'){
   const expect=[...fullPhases,...miniPhases.keys()].flatMap(phase=>phaseGeometry(phase).map(view=>[phase,view]));
   for(const [phase,view] of expect)
    for(const suffix of ['vertices.bin','indices.bin','ranges.json']){
     const url='assets/app-panel/'+PREFIX+view+'.'+suffix;
     assert.equal(requests.get(phase+'|'+url),1,phase+' '+url);
    }
   initialBMetadataRequests=requests.get((miniMode?miniFull:stages[3])+'|'+metadataURL)??0;
   assert(Number.isInteger(initialBMetadataRequests)&&initialBMetadataRequests>=0&&initialBMetadataRequests<=3);
   for(const phase of miniPhases.keys()){
    const n=requests.get(phase+'|'+metadataURL)??0;assert(Number.isInteger(n)&&n>=1&&n<=2,phase+' metadata');
   }
  }
  return {staticModules:[...files.values()].filter(x=>x.kind==='module').length,
   assetRequests:[...requests.values()].reduce((a,b)=>a+b,0),pending:pending.size,slotModuleRequests,initialBMetadataRequests};
 };
 return {mode,roots,included,member,atlas,colors,files,permit,complete,validateRegistry,verifyAssets,originalPin,diagnosticPermit,assetPhase,miniPhase:stage=>miniPhases.get(stage)??null,
  selected:anchor=>{const row=colors.get(anchor);assert(row);return atlas.views.get('slot-'+row.slot);}};
}

/* Exact already-loaded BrainScene, actual draw only, same Main App owner.
 * The initial selected anchor consumes its true overview synchronously;
 * record that bound overview at its physical attribute notification before
 * the old canvas retires, and retain only the captured historical frame. */
async function installM3PoseProbe(el,{moduleURL,actor}){
 const doc=el.ownerDocument,w=doc.defaultView,parent=w.parent,host=parent.document.querySelector('home-assistant'),
   frame=w.frameElement,conn=host?.hass?.connection,socket=conn?.socket;
 const {BrainScene}=await import(moduleURL),P=BrainScene.prototype,original=P.draw,originalFly=P.flyTo;
 const records=new WeakMap(),scopeIDs=new WeakMap(),bound=[];let next=0,nextScope=0,serial=0,fault=false,armed=false;
 const visible=node=>{if(!node?.isConnected||node.ownerDocument!==doc||node.hidden)return false;
  const r=node.getBoundingClientRect(),s=w.getComputedStyle(node);
  return [r.left,r.top,r.right,r.bottom,r.width,r.height].every(Number.isFinite)&&r.width>0&&r.height>0&&
   s.display!=='none'&&s.visibility==='visible'&&Number(s.opacity)>0&&s.contentVisibility!=='hidden';
 };
 const owner=()=>w.document===doc&&w.frameElement===frame&&frame?.isConnected&&
   host===parent.document.querySelector('home-assistant')&&host?.isConnected&&host.hass?.user?.id===actor&&
   host.hass.user.is_admin===true&&host.hass.connection===conn&&conn.connected===true&&conn.socket===socket&&socket?.readyState===1&&
   w.location.hash==='#ps-native-brain'&&!doc.hidden&&doc.visibilityState!=='hidden';
 const basis=(scene,semantic=false)=>{
  const {view,stage,scope}=scene,container=view?.parentElement,level=view?.dataset.brainLevel;
  if(!owner()||!visible(container)||!visible(view)||!visible(stage)||stage.parentElement!==view||view.parentElement!==container||
   !container.matches('.ps-stock-brain-renderer')||container.children.length!==1||
   !container.parentElement?.matches('section.ps-stock-brain-workspace')||
   !doc.querySelector('#ps-native-workspace')?.contains(container)||view.dataset.brainLayout!=='primary'||
   !['overview','zone'].includes(level)||scope?.spatialOverview!==(level==='overview')||
   scene.lifetime?.signal.aborted!==false||scene.lastProjection?.scope!==scope||scene.lastSemanticDraw?.scope!==scope||
   (!semantic&&scene.flight)||scene.zoomTransfer)return null;
  const c=scene.camera,pose=[c?.yaw,c?.pitch,c?.distance,c?.panX??0,c?.panY??0],revision=scene.manualCameraRevision??0;
  if(!pose.every(Number.isFinite)||Math.abs(pose[0])>360||Math.abs(pose[1])>75||pose[2]<3.2||pose[2]>8||
   Math.abs(pose[3])>(semantic ? .85 : .2)||Math.abs(pose[4])>(semantic ? .85 : .2)||!Number.isSafeInteger(revision)||revision<0)return null;
  return {level,pose,revision};
 };
 function wrapped(...args){
  let preStamp=null;
  try{const t=focusTicket;if(t?.scene===this&&t.semantic)preStamp=w.fixtureAtlasFrameStamp(t.canvas);}catch{fault=true;}
  const result=Reflect.apply(original,this,args);
  try{
   const b=basis(this);if(b){
    let r=records.get(this.stage);if(!r){r={id:++next,scene:this};records.set(this.stage,r);}
    if(r.scene!==this){fault=true;return result;}
    if(!scopeIDs.has(this.scope))scopeIDs.set(this.scope,++nextScope);
    r.lastDraw=this.lastSemanticDraw;
    r.latest={...b,scene:r.id,scope:scopeIDs.get(this.scope),serial:++serial};
   }
   captureFocusedDraw(this,preStamp);
  }catch{fault=true;}
  return result;
 }
 P.draw=wrapped;
 const read=stage=>{
  const r=records.get(stage),b=r&&basis(r.scene),s=r?.latest;
  if(fault||!r||!b||!s||r.scene.stage!==stage||scopeIDs.get(r.scene.scope)!==s.scope||
   b.level!==s.level||b.revision!==s.revision||b.pose.some((v,i)=>v!==s.pose[i]))return null;
  return {current:true,...s};
 };
 // Observe the one actual marker input before the renderer's pointerdown.
 // A frame ID/serial alone grants nothing: retain the exact current physical
 // marker and prior draw, one trusted pointer, and its manual input revision.
 let focusTicket=null;
 const witnessFields=['frameId','frameSerial','pixelWidth','pixelHeight','cssWidth','cssHeight','stageWidth','stageHeight',
  'scene','scope','poseSerial','revision','markerKey'];
 const sameWitness=(a,b)=>!!a&&!!b&&witnessFields.every(key=>a[key]===b[key])&&
  Array.isArray(a.pose)&&Array.isArray(b.pose)&&a.pose.length===5&&b.pose.length===5&&a.pose.every((v,i)=>v===b.pose[i]);
 const exactMarker=(stage,marker,key)=>visible(marker)&&marker.matches('button.brain-region[data-brain-key]')&&
  marker.dataset.brainKey===key&&stage.contains(marker)&&
  [...stage.querySelectorAll('button.brain-region[data-brain-key]')].filter(el=>el.dataset.brainKey===key).length===1;
 const focusBasis=t=>{
  const {before,stage,canvas,marker,record,scene}=t,b=basis(scene),s=record.latest;
  const box=canvas.getBoundingClientRect(),bounds=stage.getBoundingClientRect(),identity=w.fixtureAtlasFrameIdentity(canvas,before);
  if(fault||t.retired||!b||!s||records.get(stage)!==record||record.scene!==scene||scene.stage!==stage||
   scene.view!==t.view||scene.view.parentElement!==t.container||scene.scope!==t.scope||scene.anatomyRenderer!==t.renderer||
   scene.lastProjection!==t.projection||scene.lastSemanticDraw!==t.draw||record.lastDraw!==t.draw||!t.draw||
   b.level!=='zone'||s.level!=='zone'||s.scene!==before.scene||s.scope!==before.scope||scopeIDs.get(scene.scope)!==s.scope||
   s.serial!==before.poseSerial||s.revision!==before.revision||s.pose.some((v,i)=>v!==before.pose[i])||
   b.pose.some((v,i)=>v!==before.pose[i])||!exactMarker(stage,marker,before.markerKey)||!visible(canvas)||
   canvas.closest('.brain-figure')!==stage||stage.querySelectorAll('canvas.brain-anatomy-underlay').length!==1||
   stage.querySelector('canvas.brain-anatomy-underlay')!==canvas||identity.sameFrameId!==true||identity.sameFrameSerial!==true||
   canvas.width!==before.pixelWidth||canvas.height!==before.pixelHeight||box.width!==before.cssWidth||box.height!==before.cssHeight||
   bounds.width!==before.stageWidth||bounds.height!==before.stageHeight||
   t.draw.width!==bounds.width||t.draw.height!==bounds.height||t.projection.width!==bounds.width||t.projection.height!==bounds.height)return null;
  return b;
 };
 const releaseFocus=()=>{
  const t=focusTicket;focusTicket=null;
  if(t){t.retired=true;t.stage.removeEventListener('pointerdown',t.observe,true);}
 };
 const armFocus=(marker,before)=>{
  if(focusTicket||!before||!Array.isArray(before.pose)||before.pose.length!==5||typeof before.markerKey!=='string')return false;
  const stage=marker?.closest('.brain-figure'),record=stage&&records.get(stage),scene=record?.scene,
   canvas=stage?.querySelector('canvas.brain-anatomy-underlay'),strict=stage&&read(stage);
  if(!scene||!canvas||!strict||strict.revision!==before.revision||marker.getRootNode().activeElement!==marker)return false;
  const offered=Object.freeze({...before,pose:Object.freeze(before.pose.slice())});
  const t={before:offered,stage,canvas,marker,record,scene,view:scene.view,container:scene.view.parentElement,
   scope:scene.scope,renderer:scene.anatomyRenderer,projection:scene.lastProjection,draw:scene.lastSemanticDraw,
   markerParent:marker.parentNode,markerRoot:marker.getRootNode(),inputs:0,choices:0,retired:false,acceptedRevision:null};
  try{const b=focusBasis(t);if(!b||b.revision!==offered.revision)return false;}catch{return false;}
  t.observe=event=>{
   if(t.retired)return;
   try{
    const b=focusBasis(t);
    if(!b||event.isTrusted!==true||event.isPrimary!==true||event.button!==0||!['mouse','touch'].includes(event.pointerType)){
     t.retired=true;return;
    }
    // The existing hit chooser is explicitly excluded from the renderer's
    // pointerdown camera handler. Keep its one exact same-marker click only
    // if this is that visible chooser, prior to accepting the input epoch.
    if(t.inputs===1&&t.choices===0&&t.acceptedRevision===null&&b.revision===offered.revision+1){
     const choice=event.target?.closest('button[data-brain-hit-candidate]'),chooser=choice?.closest('[data-brain-hit-choice]');
     if(choice&&chooser&&choice.parentElement===chooser&&stage.contains(chooser)&&visible(chooser)&&visible(choice)&&
      choice.dataset.brainHitCandidate===offered.markerKey&&event.composedPath().includes(choice)&&
      [...chooser.querySelectorAll('button[data-brain-hit-candidate]')].filter(el=>el.dataset.brainHitCandidate===offered.markerKey).length===1){
      t.choices=1;return;
     }
    }
    if(t.inputs!==0||b.revision!==offered.revision||event.target?.closest('button[data-brain-key]')!==marker||
     !event.composedPath().includes(marker)){t.retired=true;return;}
    t.inputs=1;
   }catch{t.retired=true;}
  };
  focusTicket=t;stage.addEventListener('pointerdown',t.observe,true);return true;
 };
 // Semantic click deliberately starts an existing stock-owned light flight.
 // Capture its actual final GL draw, which the scene paints *before* clearing
 // flight. Do not equate a manual input revision with a rendered pose. Keep
 // this exception confined to one physical marker ticket, not ordinary read().
 const focusedBasis=(t,exactVisibility=true)=>{
  const {before,stage,canvas,marker,scene,record}=t,b=basis(scene,true),box=canvas.getBoundingClientRect(),
   bounds=stage.getBoundingClientRect(),projection=scene.lastProjection,draw=scene.lastSemanticDraw,
   identity=w.fixtureAtlasFrameIdentity(canvas,before);
  if(fault||t.retired||!b||records.get(stage)!==record||record.scene!==scene||scene.stage!==stage||
   scene.view!==t.view||scene.view.parentElement!==t.container||scene.scope!==t.scope||scene.anatomyRenderer!==t.renderer||
   b.level!=='zone'||scopeIDs.get(scene.scope)!==before.scope||record.id!==before.scene||b.revision!==before.revision+1||
   (!marker.isConnected||marker.ownerDocument!==doc||marker.parentNode!==t.markerParent||marker.getRootNode()!==t.markerRoot||
    marker.dataset.brainKey!==before.markerKey||!scene.regions.contains(marker)||
    (exactVisibility&&!exactMarker(stage,marker,before.markerKey)))||!visible(canvas)||canvas.closest('.brain-figure')!==stage||
   stage.querySelectorAll('canvas.brain-anatomy-underlay').length!==1||stage.querySelector('canvas.brain-anatomy-underlay')!==canvas||
   identity.sameFrameId!==true||canvas.width!==before.pixelWidth||canvas.height!==before.pixelHeight||
   box.width!==before.cssWidth||box.height!==before.cssHeight||bounds.width!==before.stageWidth||bounds.height!==before.stageHeight||
   draw?.width!==bounds.width||draw?.height!==bounds.height||projection?.width!==bounds.width||projection?.height!==bounds.height)return null;
  return b;
 };
 const samePose=(a,b)=>a.length===5&&b.length===5&&a.every((v,i)=>v===b[i]);
 const targetPose=(t,b)=>{
  const {width,height,focal,nodes}=t.scene.lastProjection??{},matches=nodes?.filter(n=>n.button===t.marker&&n.button.dataset.brainKey===t.before.markerKey);
  if(![width,height,focal].every(value=>Number.isFinite(value)&&value>0)||matches?.length!==1||
   !Array.isArray(matches[0].world)||matches[0].world.length!==3||!matches[0].world.every(Number.isFinite))return null;
  const [yaw,pitch,priorDistance]=b.pose,[x,y,z]=matches[0].world,angle=Math.PI/180,
   c=Math.cos(yaw*angle),s=Math.sin(yaw*angle),cp=Math.cos(pitch*angle),sp=Math.sin(pitch*angle),
   side=c*x+s*z,forward=c*z-s*x,distance=Math.min(priorDistance,4.15),depth=distance-(sp*y+cp*forward),
   panX=-side*focal/depth/width,panY=(cp*y-sp*forward)*focal/depth/height;
  return depth>0&&[panX,panY].every(value=>Number.isFinite(value)&&Math.abs(value)<=.85)?
   [yaw,pitch,distance,panX,panY]:null;
 };
 // Scope and actual input are established before invocation. Observe the
 // original operation unchanged, including its return and exact flight owner.
 function wrappedFly(key,options){
  const t=focusTicket;let a=null;
  if(t?.scene===this&&!t.retired)try{
   const b=focusBasis(t),token=options?.flightOwner;
   if(t.semantic||t.inputs!==1||!b||b.revision!==t.before.revision+1||key!==t.before.markerKey||
    !token||!Object.isFrozen(token)||Reflect.ownKeys(token).length!==0||options.allowMini!==false||
    Reflect.ownKeys(options).sort().join(',')!=='allowMini,current,flightOwner'||typeof options.current!=='function'){
    t.retired=true;
   }else{
    const expected=targetPose(t,b);
    // A real inward focus, not a stationary or unprojectable light click.
    if(!expected||expected[2]>=b.pose[2])t.retired=true;
    else t.semantic=a={expected,token,starting:true,flight:null,last:null};
   }
  }catch{t.retired=true;}
  const result=Reflect.apply(originalFly,this,arguments);
  if(a){
   a.starting=false;const flight=this.flight;
   if(result!==true||(flight?flight.presentationOwner!==a.token:!a.last))t.retired=true;
   else a.flight=flight??null;
  }
  return result;
 }
 P.flyTo=wrappedFly;
 function captureFocusedDraw(scene,preStamp){
  const t=focusTicket,a=t?.semantic;
  if(!a||t.retired||scene!==t.scene)return;
  const b=focusedBasis(t,false),flight=scene.flight;
  if(!b){t.retired=true;return;}
  if(flight?flight!==a.flight||flight.presentationOwner!==a.token:!a.starting&&!a.last){t.retired=true;return;}
  // Actual interpolation may have intermediate frames. Only the exact
  // independently projected end pose can become a completed receipt.
  if(!b.pose.every((v,i)=>Math.abs(v-a.expected[i])<1e-8))return;
  const target=targetPose(t,{pose:t.before.pose});
  if(!target||target.some((v,i)=>Math.abs(v-a.expected[i])>=1e-8)){t.retired=true;return;}
  const stamp=w.fixtureAtlasFrameStamp(t.canvas);
  if(!focusedBasis(t)||!preStamp||!stamp||preStamp.frameId!==stamp.frameId||stamp.frameId!==t.before.frameId||
   stamp.frameSerial<=preStamp.frameSerial||stamp.frameSerial<=t.before.frameSerial){t.retired=true;return;}
  if(a.last?.frameSerial===stamp.frameSerial)return;
  a.last={...b,...stamp,scene:t.record.id,scope:t.before.scope,serial:++serial,
   draw:scene.lastSemanticDraw,projection:scene.lastProjection};
 }
 const readFocus=(stage,canvas,frame,before,mode)=>{
  const t=focusTicket;if(!t||t.retired)return null;
  try{
   if(stage!==t.stage||canvas!==t.canvas||!sameWitness(t.before,before)||t.inputs!==1){t.retired=true;return null;}
   const a=t.semantic,pending=!a||a.starting||t.scene.flight===a.flight&&a.flight;
   const b=focusedBasis(t,!pending);
   if(!b){t.retired=true;return null;}
   // Waiting is observational only; no extra draw or camera operation.
   if(pending)return null;
   const s=a.last;
   if(t.scene.flight||!s||t.scene.lastSemanticDraw!==s.draw||t.scene.lastProjection!==s.projection||
    !samePose(b.pose,s.pose)||b.revision!==s.revision||frame.id!==s.frameId||frame.serial!==s.frameSerial||
    frame.width!==t.before.pixelWidth||frame.height!==t.before.pixelHeight||
    frame.cssWidth!==t.before.cssWidth||frame.cssHeight!==t.before.cssHeight||
    w.fixtureAtlasFrameCurrent(canvas,frame)!==true||
    (mode==='marker'?t.acceptedRevision!==null:
     mode==='return'?t.acceptedRevision!==b.revision||before.acceptedRevision!==t.acceptedRevision:true)){
    t.retired=true;return null;
   }
   if(mode==='marker')t.acceptedRevision=b.revision;
   return {current:true,level:s.level,pose:s.pose,revision:s.revision,scene:s.scene,scope:s.scope,serial:s.serial,semanticFocus:true};
  }catch{t.retired=true;return null;}
 };
 // Only the exact failed focus-frame poll requests these predicates.
 // The existing strict read() above is byte-unchanged.
 const diagnose=(stage,before)=>{
  try{
   const r=stage&&records.get(stage),scene=r?.scene,b=r&&basis(scene),s=r?.latest,bounds=stage?.getBoundingClientRect();
   const sameScope=!!s&&!!scene&&scopeIDs.get(scene.scope)===s.scope&&s.scope===before.scope;
   const samePose=!!b&&!!s&&b.pose.every((value,i)=>value===s.pose[i]&&value===before.pose[i]);
   const poseReason=fault?'probe-fault':!r||!s?'pose-record':!b?'pose-basis':
    scene.stage!==stage?'pose-stage':scopeIDs.get(scene.scope)!==s.scope?'pose-scope':
    b.level!==s.level?'pose-level':b.revision!==s.revision?'pose-revision':
    b.pose.some((value,i)=>value!==s.pose[i])?'pose-value':'would-read';
   return {poseReason,basisCurrent:!!b,sameScene:!!s&&r.id===before.scene&&s.scene===before.scene&&scene.stage===stage,
    sameScope,samePose,samePoseSerial:!!s&&s.serial===before.poseSerial,
    lastRevisionSame:!!s&&s.revision===before.revision,
    revisionPlusOne:!!b&&!!s&&s.revision===before.revision&&b.revision===s.revision+1,
    sameLastSemanticDraw:!!r&&!!r.lastDraw&&scene.lastSemanticDraw===r.lastDraw,
    sameDrawSize:!!scene?.lastSemanticDraw&&!!bounds&&scene.lastSemanticDraw.width===bounds.width&&scene.lastSemanticDraw.height===bounds.height&&
     scene.lastProjection?.width===bounds.width&&scene.lastProjection?.height===bounds.height,
    noFlightOrTransfer:!!scene&&!scene.flight&&!scene.zoomTransfer};
  }catch{return {poseReason:'exception'};}
 };
 const boundObserver=new w.MutationObserver(changes=>{
  for(const change of changes){
   if(!armed)continue;
   const stage=change.target;
   if(!stage.matches?.('.brain-figure[data-anatomy-fully-bound][data-anatomy-anchored]')||
    stage.dataset.anatomyUnderlay!=='true'||stage.parentElement?.dataset.brainLevel!=='overview')continue;
   const canvases=stage.querySelectorAll('canvas.brain-anatomy-underlay'),pose=read(stage);
   if(!pose||canvases.length!==1||!visible(canvases[0])||bound.length>=4){fault=true;continue;}
   const canvas=canvases[0],box=canvas.getBoundingClientRect(),bounds=stage.getBoundingClientRect();
   const capture=w.fixtureAtlasBoundFrame(canvas);
   if(!capture){fault=true;continue;}
   armed=false;const scene=records.get(stage).scene;
   bound.push({scene,renderer:scene.anatomyRenderer,stage,canvas,pose,
    result:capture.then(f=>({...f,current:true,canvasBox:[box.left,box.top,box.width,box.height],stageBox:[bounds.left,bounds.top,bounds.width,bounds.height]}))});
  }
 });
 boundObserver.observe(doc,{subtree:true,attributes:true,attributeFilter:['data-anatomy-fully-bound']});
 const stop=()=>{releaseFocus();boundObserver.disconnect();if(P.draw!==wrapped||P.flyTo!==wrappedFly)throw Error('scene observer replaced');P.draw=original;P.flyTo=originalFly;delete w.fixtureMiniPoseProbe;};
 w.fixtureMiniPoseProbe=Object.freeze({read,armFocus,readFocus,releaseFocus,diagnose,owner,retired:stage=>{const r=records.get(stage);return !!r&&!stage.isConnected&&r.scene.lifetime.signal.aborted===true;},
  armBound:()=>{if(armed||bound.length||fault)throw Error('initial bound observer already used');armed=true;return bound.length;},
  boundCount:()=>fault?-1:bound.length,bound:async i=>{const x=bound[i];if(fault||!x)return null;
   return {frame:await x.result,pose:x.pose,retired:!x.canvas.isConnected&&x.scene.anatomyRenderer!==x.renderer};},stop});
}
async function m3Pose(canvas,view,focusWitness=null,reportFocusFailure=null,focusMode=null,returnOverviewWait=false,reportRectFailure=null){
 const frame=await actualCurrentFrame(canvas,view,true,focusWitness,reportFocusFailure,focusMode,returnOverviewWait,reportRectFailure),pose=frame.pose;
 const [yaw,pitch,distance,x,y]=pose.pose,rad=Math.PI/180;
 const near=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((v,i)=>Number.isFinite(v)&&Math.abs(v-b[i])<1e-6);
 assert(near(frame.uniforms.rotation,[Math.cos(yaw*rad),Math.sin(yaw*rad),Math.cos(pitch*rad),Math.sin(pitch*rad)]));
 assert(near([frame.uniforms.lens?.[0]],[distance])&&near(frame.uniforms.pan,[2*x,-2*y]));
 return {frame,pose};
}
function verifyM3Draw(frame,view,m3,anchor=null){
 verifyCurrentFrame(frame,view);
 if(anchor!==null)exactTint(frame.draws[0],m3.colors.get(anchor).hex,m3.colors.get(anchor).present);
 else for(const [key,row] of m3.colors)exactTint(frame.draws[row.slot],row.hex,row.present);
 for(const draw of frame.draws)assert.deepEqual([draw.present,draw.presentRead,draw.proof,draw.proofRead],[draw.present,draw.present,0,0]);
 return frame;
}
// The existing selected-zone marker renderer deliberately hides overlapping
// named entities. Slot assignments come from genuine registry IDs and may
// vary between fixtures. Reveal the one already existing exact marker using
// only the ordinary trusted camera control; no new query, forced click or
// alternative selector can satisfy the primary marker journey.
async function revealM3Light({marker,canvas,selectedView,m3,data,button,operate,focusBefore,substep,reportMarkerReveal}){
 await marker.waitFor({state:'attached'});assert.equal(await marker.count(),1);
 const slot=m3.colors.get(data.anchor).slot;assert(Number.isInteger(slot)&&slot>=0&&slot<13);
 let visible=await marker.isVisible(),steps=0;const initialVisible=visible;
 const record=()=>{const receipt=Object.freeze({slot,initialVisible,steps,visible});reportMarkerReveal(receipt);return receipt;};
 let receipt=record();
 while(!visible&&steps<6){
  substep('member-reveal');const before=focusBefore;
  await operate(button('Links drehen'));const next=await m3Pose(canvas,selectedView);
  assert.equal(next.frame.id,before.frame.id);assert.equal(next.pose.scene,before.pose.scene);assert.equal(next.pose.scope,before.pose.scope);
  assert.equal(next.pose.pose[0],before.pose.pose[0]-15);assert.deepEqual(next.pose.pose.slice(1),before.pose.pose.slice(1));
  assert(next.pose.serial>before.pose.serial&&next.pose.revision>before.pose.revision);
  verifyM3Draw(next.frame,selectedView,m3,data.anchor);
  focusBefore=next;steps++;assert.equal(await marker.count(),1);visible=await marker.isVisible();receipt=record();
 }
 substep('member-visible');assert(visible,'exact selected light marker not visible after bounded camera reveal');
 return {focusBefore,receipt};
}
const currentHistory=frame=>frame.locator('body').evaluate(el=>{
 const w=el.ownerDocument.defaultView;
 return {hash:w.location.hash,length:w.history.length,anchor:w.history.state?.psNativeSensor?.anchor??null};
});
const noAnatomy=async panel=>{
 assert.equal(await panel.locator('canvas.brain-anatomy-underlay').count(),0);
 assert.equal(await panel.locator('.brain-figure[data-anatomy-anchored],.brain-figure[data-anatomy-fully-bound]').count(),0);
 assert.equal(await panel.locator('[data-overview-current-path]').count(),0);
};
function currentSingletonFullMountPhase(anchor){
 const panels=document.querySelectorAll('.ps-stock-brain-renderer > .brain-panel[data-brain-layout="primary"]');
 if(document.hidden||location.hash!=='#ps-native-brain'||history.state?.psNativeSensor?.anchor!==anchor||
    panels.length!==1||document.querySelectorAll('[data-ps-stock-selected-mini="true"]').length)return null;
 const panel=panels[0],surface=panel.parentElement,pane=surface?.parentElement,level=panel.dataset.brainLevel;
 const host=pane?.parentElement,section=host?.parentElement,native=document.getElementById('ps-native-workspace');
 if(!surface?.matches('.ps-stock-brain-renderer')||!pane?.matches('section.ps-stock-brain-workspace')||
    !host?.matches('div')||!section?.matches('section.panel.ps-stock-inventory')||section.parentElement!==native||
    ![panel,surface,pane,host,section,native].every(node=>node?.isConnected===true&&node.ownerDocument===document&&node.getRootNode()===document)||
    !['overview','zone'].includes(level)||
    ![...panel.getClientRects()].some(r=>Number.isFinite(r.width)&&Number.isFinite(r.height)&&r.width>0&&r.height>0))return null;
 for(let node=panel;node;node=node.parentElement){
  const css=document.defaultView.getComputedStyle(node);
  if(node.hidden||node.inert||node.getAttribute('aria-hidden')==='true'||css.display==='none'||
     css.visibility!=='visible'||!(Number(css.opacity)>0)||css.contentVisibility==='hidden')return null;
 }
 return level;
}
// Exact selected Mini placeholder and current physical inventory. This
// is a read-only browser predicate shared by M3 and N2 asset gates.
function miniMountCurrent({anchor,name,state}){
 const panes=document.querySelectorAll('#ps-native-workspace > section.panel.ps-stock-inventory');
 const mounts=document.querySelectorAll('[data-ps-stock-selected-mini="true"]');
 if(panes.length!==1||mounts.length!==1||document.hidden||location.hash!=='#ps-native-zones'||
    history.state?.psNativeZone?.anchor!==anchor)return false;
 const pane=panes[0],host=mounts[0],zone=host.parentElement,list=zone?.querySelector(':scope > ul'),
  title=zone?.querySelector(':scope > summary > [data-ps-stock-zone-title="true"]');
 const expected=name+' · '+({on:'Anwesend',off:'Nicht anwesend',unavailable:'Unbekannt'})[state];
 if(!host.isConnected||host.ownerDocument!==document||!pane.contains(host)||zone?.localName!=='details'||zone.open!==true||
    list?.parentElement!==zone||[...zone.children].indexOf(list)>=[...zone.children].indexOf(host)||title?.textContent!==expected||
    ![...host.getClientRects()].some(r=>Number.isFinite(r.width)&&Number.isFinite(r.height)&&r.width>0&&r.height>0)||
    document.querySelectorAll('.ps-stock-brain-renderer > .brain-panel').length!==0)return false;
 let withinPane=false;
 for(let node=host;node;node=node.parentElement){
  if(node===pane)withinPane=true;
  const css=document.defaultView.getComputedStyle(node);
  if(node.hidden||node.inert||node.getAttribute('aria-hidden')==='true'||css.display==='none'||
     css.visibility!=='visible'||!(Number(css.opacity)>0)||css.contentVisibility==='hidden')return false;
 }
 return withinPane;
}
async function verifySelectedMini({frame,row,selectedView,color,present,substep=()=>{}}){
 const host=frame.locator('[data-ps-stock-selected-mini="true"]');
 substep('mini-host-visible');await host.waitFor({state:'visible'});assert.equal(await host.count(),1);
 substep('mini-host-owner');assert(await host.evaluate((el,args)=>{const zone=el.parentElement;return el.isConnected&&zone?.open===true&&
  location.hash==='#ps-native-zones'&&history.state?.psNativeZone?.anchor===args.anchor&&
  zone.querySelector(':scope > summary > [data-ps-stock-zone-title="true"]')?.textContent===args.title;
 },{anchor:row.entity,title:row.name+' · '+({on:'Anwesend',off:'Nicht anwesend',unavailable:'Unbekannt'})[row.state]}));
 const panel=host.locator('.ps-stock-brain-mini-renderer > .brain-panel[data-brain-layout="mini"][data-brain-level="zone"]');
 substep('mini-panel-visible');await panel.waitFor({state:'visible'});assert.equal(await panel.count(),1);
 assert.equal(await frame.locator('.ps-stock-brain-renderer > .brain-panel,.brain-panel[data-brain-layout="primary"]').count(),0);
 for(const name of ['Brain öffnen','Zur Zonensteuerung']){
  const button=host.getByRole('button',{name,exact:true});substep(name==='Brain öffnen'?'mini-open-button':'mini-focus-button');await button.waitFor({state:'visible'});assert.equal(await button.count(),1);assert(await button.isEnabled());
 }
 const canvas=panel.locator('.brain-figure > canvas.brain-anatomy-underlay');
 substep('mini-canvas-visible');await canvas.waitFor({state:'visible'});assert.equal(await frame.locator('canvas.brain-anatomy-underlay').count(),1);
 substep('mini-scroll');await canvas.scrollIntoViewIfNeeded();
 assert(await canvas.evaluate(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight;}));
 substep('mini-frame');const verified=await actualCurrentFrame(canvas,selectedView);
 substep('mini-fit/tint');exactSelectedBounds(selectedView,verified);
 assert.equal(verified.draws.length,1);exactTint(verified.draws[0],color,present);
 assert.deepEqual([verified.draws[0].presentRead,verified.draws[0].proof,verified.draws[0].proofRead],[present,0,0]);
 return verified;
}
// Compare the actual submitted GL camera uniforms, not CSS canvas size or
// a copied renderer/state object. The lens's focal terms depend on the
// layout; only distance is the normalized camera coordinate.
function miniCameraUniformPose(frame){
 const {rotation,lens,pan}=frame.uniforms??{};
 assert([rotation?.length,lens?.length,pan?.length].join(',')==='4,3,2');
 assert([...rotation,...lens,...pan].every(Number.isFinite)&&lens[0]>=3.2&&lens[0]<=8);
 assert(Math.abs(Math.hypot(rotation[0],rotation[1])-1)<1e-6&&Math.abs(Math.hypot(rotation[2],rotation[3])-1)<1e-6);
 return Object.freeze([...rotation,lens[0],...pan]);
}
// The Navigation API key identifies a slot. The id distinguishes replacement
// entries within it. Read only the current pair in this same App document.
function currentMiniEntryPair(){
 try{
  const {key,id}=window.navigation?.currentEntry??{};
  return typeof key==='string'&&key.trim()&&typeof id==='string'&&id.trim()?{key,id}:null;
 }catch{return null;}
}
function expectedMiniBackPose(source,full,back,home,offered){
 if(!source)return {pose:home,continuity:'neutral-no-entry-witness',entryWitness:false};
 assert(full&&full.key!==source.key&&full.id!==source.id,'Full receives its own new history entry');
 assert.deepEqual(back,source,'same exact key AND id on Back, not only the same zone');
 return {pose:offered,continuity:'same-entry-restored',entryWitness:true};
}
async function runMiniM3({m3,data,frame,appFrame,operate,menu,sidebar,branch,check,brainCheck,phase,openOriginal,width}){
 const nav=async()=>{
  if(await menu.getAttribute('aria-expanded')==='false')await operate(menu);
  await sidebar.waitFor();
 };
 const row=m3.roots[0],selectedView=m3.selected(row.entity),color=m3.colors.get(row.entity);
 await check();assert.equal(await frame.locator('[data-ps-stock-selected-mini="true"],.ps-stock-brain-renderer > .brain-panel').count(),0);
 await nav();const summary=branch.locator(':scope > summary');
 if(!await branch.evaluate(el=>el.open))await operate(summary);
 const choices=branch.locator('button[data-zone-anchor]:visible');await choices.first().waitFor();
 assert.deepEqual((await choices.evaluateAll(items=>items.map(x=>x.dataset.zoneAnchor))).sort(),m3.included.map(x=>x.entity).sort());
 const choice=branch.locator('button[data-zone-anchor="'+row.entity+'"]');assert.equal(await choice.count(),1);
 phase('stock-main-mini-a');await operate(choice);
 const host=frame.locator('[data-ps-stock-selected-mini="true"]'),miniCanvas=host.locator('canvas.brain-anatomy-underlay');
 const before=await verifySelectedMini({frame,row,selectedView,color:color.hex,present:color.present});await check();
 const oldMini=await miniCanvas.elementHandle();assert(oldMini);
 const camera=host.getByRole('group',{name:'Kartenansicht bedienen',exact:true});
 const left=camera.getByRole('button',{name:'Links drehen',exact:true});await operate(left);
 const rotated=await actualCurrentFrame(miniCanvas,selectedView);
 assert.equal(rotated.id,before.id);
 const rad=Math.PI/180,near=(v,w)=>v.length===w.length&&v.every((x,i)=>Math.abs(x-w[i])<1e-6);
 assert(near(before.uniforms.rotation,[1,0,1,0])&&near(rotated.uniforms.rotation,[Math.cos(-15*rad),Math.sin(-15*rad),1,0]));
 assert(!near(rotated.uniforms.rotation,before.uniforms.rotation));
 // Zoom out one step, retaining the existing full-closed-mesh fit
 // assertion instead of relaxing it for an intentionally cropped view.
 const zoom=camera.getByRole('button',{name:'Herauszoomen',exact:true});await operate(zoom);
 const zoomed=await actualCurrentFrame(miniCanvas,selectedView);
 assert.equal(zoomed.id,before.id);verifyM3Draw(zoomed,selectedView,m3,row.entity);exactSelectedBounds(selectedView,zoomed);
 const homePose=miniCameraUniformPose(before),turnedPose=miniCameraUniformPose(rotated),zoomedPose=miniCameraUniformPose(zoomed);
 assert(zoomedPose[4]>turnedPose[4]&&near([zoomedPose[4]],[Math.min(8,turnedPose[4]*1.15)]));
 assert(near(zoomedPose.slice(0,4),turnedPose.slice(0,4))&&near(zoomedPose.slice(5),turnedPose.slice(5)));
 const selected=frame.locator('#ps-native-workspace > section.panel.ps-stock-inventory details[open]:has(> section[data-ps-stock-selected-mini="true"])');
 const zoneList=selected.locator(':scope > ul');assert.equal(await zoneList.count(),1);
 const sourceState=await appFrame.evaluate(()=>({hash:location.hash,state:history.state,length:history.length}));
 assert.deepEqual([sourceState.hash,sourceState.state],['#ps-native-zones',{psNativeZone:{anchor:row.entity,room:null}}]);
 const beforeOriginalEntry=await appFrame.evaluate(currentMiniEntryPair);
 let poseContinuity=null,entryWitness=false;
 try{
  const focus=host.getByRole('button',{name:'Zur Zonensteuerung',exact:true});await operate(focus);
  assert(await zoneList.evaluate(el=>el===document.activeElement&&el.isConnected));
  const card=zoneList.locator('li > details').filter({hasText:data.light});
  assert.equal(await card.count(),1);assert.equal(await card.locator(':scope > code').textContent(),data.light);
  const title=card.locator(':scope > summary');if(!await card.evaluate(el=>el.open))await operate(title);
  phase('stock-main-brain-original');await openOriginal(card,null,true);
  assert(await oldMini.evaluate((el,id)=>el.isConnected&&el.ownerDocument.defaultView.fixtureAtlasFrameIdentity(el,{frameId:id}).sameFrameId,before.id));
  await check();
  // Same original Mini canvas and actual local pose after the real HA modal
  // has closed. Read the immediately offered entry only before this click.
  const offeredFrame=await actualCurrentFrame(miniCanvas,selectedView);
  verifyM3Draw(offeredFrame,selectedView,m3,row.entity);assert.equal(offeredFrame.id,before.id);
  const offeredPose=miniCameraUniformPose(offeredFrame);assert(near(offeredPose,zoomedPose),'Original did not replace the Mini camera');
  assert.deepEqual(await appFrame.evaluate(()=>({hash:location.hash,state:history.state,length:history.length})),sourceState);
  const sourceEntry=await appFrame.evaluate(currentMiniEntryPair);
  if(beforeOriginalEntry)assert.deepEqual(sourceEntry,beforeOriginalEntry,'Original retains the child navigation entry');
  phase('stock-main-mini-full-a');const fullButton=host.getByRole('button',{name:'Brain öffnen',exact:true});await operate(fullButton);
  const panel=frame.locator('.ps-stock-brain-renderer > .brain-panel[data-brain-layout="primary"][data-brain-level="zone"]');
  await panel.getByRole('heading',{name:'Zonenkarte: '+row.name,exact:true}).waitFor();await brainCheck();
  assert.equal(await host.count(),0);assert(await oldMini.evaluate(el=>!el.isConnected));
  const fullCanvas=panel.locator('canvas.brain-anatomy-underlay');
  await fullCanvas.waitFor({state:'visible'});const full=await actualCurrentFrame(fullCanvas,selectedView);
  verifyM3Draw(full,selectedView,m3,row.entity);assert.notEqual(full.id,before.id);
  assert(near(miniCameraUniformPose(full),offeredPose),'same forward Mini camera in newly drawn Full');
  assert.deepEqual(await appFrame.evaluate(()=>({hash:location.hash,state:history.state,length:history.length})),
   {hash:'#ps-native-brain',state:{psNativeSensor:{anchor:row.entity}},length:sourceState.length+1});
  const fullEntry=await appFrame.evaluate(currentMiniEntryPair);
  const oldFull=await fullCanvas.elementHandle();assert(oldFull);
  try{
   phase('stock-main-mini-return-a');await appFrame.evaluate(()=>history.back());
   const back=await verifySelectedMini({frame,row,selectedView,color:color.hex,present:color.present});
   assert.notEqual(back.id,before.id);assert.notEqual(back.id,full.id);assert(await oldFull.evaluate(el=>!el.isConnected));
   await check();assert.deepEqual(await appFrame.evaluate(()=>({hash:location.hash,state:history.state,length:history.length})),
    {...sourceState,length:sourceState.length+1});
   const backEntry=await appFrame.evaluate(currentMiniEntryPair);
   const expected=expectedMiniBackPose(sourceEntry,fullEntry,backEntry,homePose,offeredPose);
   assert(near(miniCameraUniformPose(back),expected.pose),'returned Mini actual camera, exact entry or neutral fallback');
   poseContinuity=expected.continuity;entryWitness=expected.entryWitness;
   const returnedMini=await miniCanvas.elementHandle(),returnedList=await zoneList.elementHandle();assert(returnedMini&&returnedList);
   try{
    await nav();if(!await branch.evaluate(el=>el.open))await operate(summary);
    const b=m3.roots[1],bChoice=branch.locator('button[data-zone-anchor="'+b.entity+'"]');
    assert.equal(await bChoice.count(),1);phase('stock-main-mini-b-after-a');await operate(bChoice);
    const bColor=m3.colors.get(b.entity);
    const bFrame=await verifySelectedMini({frame,row:b,selectedView:m3.selected(b.entity),color:bColor.hex,present:bColor.present});
    assert.notEqual(bFrame.id,before.id);assert.notEqual(bFrame.id,back.id);
    assert(await returnedMini.evaluate(el=>!el.isConnected)&&await returnedList.evaluate(el=>!el.isConnected&&document.activeElement!==el));
    assert(near(bFrame.uniforms.rotation,[1,0,1,0])&&!near(bFrame.uniforms.rotation,rotated.uniforms.rotation));
    assert(near(miniCameraUniformPose(bFrame),homePose),'fresh B does not receive A rotation, zoom or pan');
    const bZone=frame.locator('#ps-native-workspace > section.panel.ps-stock-inventory details[open]:has(> section[data-ps-stock-selected-mini="true"])');
    assert.equal(await bZone.locator('li > details > code').filter({hasText:m3.member.entity}).count(),1);
    assert.equal(await bZone.locator('li > details > code').filter({hasText:data.light}).count(),0);
    assert.deepEqual(await appFrame.evaluate(()=>[location.hash,history.state]),['#ps-native-zones',{psNativeZone:{anchor:b.entity,room:null}}]);
    await check();
   }finally{await returnedMini.dispose();await returnedList.dispose();}
  }finally{await oldFull.dispose();}
 }finally{await oldMini.dispose();}
 assert(['same-entry-restored','neutral-no-entry-witness'].includes(poseContinuity));
 return {variant:'complete',mini:true,width,declaredRoots:13,admittedRoots:13,selectedMiniFrames:3,selectedFullFrames:1,
  original:1,deviceFocus:true,fullHistoryPush:1,backFresh:true,freshB:true,cameraResetB:true,
  forwardCameraPose:true,poseContinuity,entryWitness,graph:false};
}
async function runM3({m3,data,frame,p,operate,menu,sidebar,branch,check,miniCheck,phase,openOriginal,moduleURL,width,substep=()=>{},reportFocusFailure=()=>{},reportMarkerReveal=()=>{},reportRectFailure=()=>{}}){
 const nav=async()=>{
  if(await menu.getAttribute('aria-expanded')==='false')await operate(menu);
  await sidebar.waitFor();
 };
 const allZones=async()=>{
  await nav();const summary=branch.locator(':scope > summary');
  if(!await branch.evaluate(el=>el.open))await operate(summary);
  const rows=branch.locator('button[data-zone-anchor]:visible');await rows.first().waitFor();
  const keys=await rows.evaluateAll(items=>items.map(x=>x.dataset.zoneAnchor));assert.deepEqual(keys.slice().sort(),m3.included.map(x=>x.entity).sort());
 };
 const brainLink=sidebar.locator('a[href="#ps-native-brain"]');
 const panel=frame.locator('.ps-stock-brain-renderer > .brain-panel[data-brain-layout="primary"]');
 const canvas=panel.locator('canvas.brain-anatomy-underlay');
 const stage=panel.locator('.brain-figure');
 const selectRow=key=>panel.locator('.brain-overview-zone:has(.brain-overview-swatch[data-zone-key="'+key+'"])');
 const enterOverview=async()=>{
  await nav();await brainLink.waitFor();assert.equal(await brainLink.count(),1);
  await operate(brainLink);await panel.locator('.brain-overview-zone').first().waitFor();await check();
  assert.equal(await panel.getAttribute('data-brain-level'),'overview');
 };
 const verifyZone=async row=>{
  substep('zone-heading');await panel.getByRole('heading',{name:'Zonenkarte: '+row.name,exact:true}).waitFor();
  substep('zone-level');assert.equal(await panel.getAttribute('data-brain-level'),'zone');substep('zone-owner');await check();
  substep('zone-history');const history=await currentHistory(frame);assert.equal(history.hash,'#ps-native-brain');assert.equal(history.anchor,row.entity);
  substep('zone-no-path');assert.equal(await panel.locator('[data-overview-current-path]').count(),0);
 };
 await allZones();const prior=await currentHistory(frame);phase('stock-main-brain-overview');await enterOverview();
 const entered=await currentHistory(frame);assert.deepEqual(entered,{hash:'#ps-native-brain',length:prior.length+1,anchor:null});
 const overviewKeys=await panel.locator('.brain-overview-zone .brain-overview-swatch[data-zone-key]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-zone-key')));
 assert.deepEqual(overviewKeys.slice().sort(),m3.included.map(row=>row.entity).sort());
 const zoomA=selectRow(data.anchor).getByRole('button',{name:'In '+m3.roots[0].name+' zoomen',exact:true});
 await zoomA.waitFor();assert.equal(await zoomA.count(),1);
 if(m3.mode==='partial'){
  const status=frame.locator('section.ps-stock-brain-workspace > p[role="status"]');
  await status.filter({hasText:'Symbolische Karte · vollständige anatomische Zuordnung nicht bestätigt.'}).waitFor();
  await noAnatomy(panel);phase('stock-main-brain-zone-a');substep('open-zone-a');await operate(zoomA);await verifyZone(m3.roots[0]);substep('partial-no-anatomy');await noAnatomy(panel);
  const marker=panel.locator('button.brain-region[data-brain-key="'+data.light+'"]');
  substep('member-visible');await marker.waitFor({state:'visible'});assert.equal(await marker.count(),1);
  substep('member-click');await operate(marker);substep('hit-choice');const choice=panel.locator('button[data-brain-hit-candidate="'+data.light+'"]:visible');
  if(await choice.count())await operate(choice);
  const info=frame.getByRole('region',{name:'Direkt zugeordnete Entität',exact:true});
  substep('member-heading');await info.getByRole('heading',{name:'Direct Fixture Light',exact:true}).waitFor();
  substep('member-values');assert.equal(await info.getByText(data.light,{exact:true}).count(),1);
  assert.match(await info.innerText(),/unvollständige Zuordnung nicht bestätigt/);
  assert.equal(await info.getByRole('button',{name:'Original in Home Assistant öffnen',exact:true}).count(),0);
  assert.equal(await info.getByRole('button',{name:/Licht (einschalten|ausschalten)|Konfigurierten Regelpfad öffnen/}).count(),0);
  assert.equal(await info.getByText('Aus',{exact:true}).count(),1);substep('detail-owner');await check();substep('partial-no-anatomy');await noAnatomy(panel);
  return {variant:'partial',declaredRoots:m3.roots.length,admittedRoots:overviewKeys.length,geometry:0,original:0,graph:false};
 }
 await canvas.waitFor({state:'visible'});
 await panel.locator('.brain-figure[data-anatomy-anchored][data-anatomy-fully-bound]').waitFor();
 let first=verifyM3Draw(await actualCurrentFrame(canvas,m3.atlas.views.get('overview')),m3.atlas.views.get('overview'),m3);
 const swatches=await panel.locator('.brain-overview-zone .brain-overview-swatch[data-zone-key] circle').evaluateAll(nodes=>nodes.map(el=>({anchor:el.parentNode.dataset.zoneKey,hex:el.getAttribute('fill')})));
 const hulls=await panel.locator('.brain-zone-hull[data-zone-volume]').evaluateAll(nodes=>nodes.map(el=>({anchor:el.getAttribute('data-zone-volume'),hex:el.getAttribute('fill'),opacity:getComputedStyle(el).fillOpacity})));
 const actualColors=verifyOverviewBinding(swatches,hulls,overviewKeys,hulls[0]?.anchor,[...m3.colors.values()].sort((a,b)=>a.slot-b.slot).map(r=>r.hex));
 for(const [key,v] of actualColors)assert.deepEqual(v,{hex:m3.colors.get(key).hex,slot:m3.colors.get(key).slot});
 assert.equal(await panel.locator('[data-overview-current-path]').count(),0);
 await frame.locator('body').evaluate(installM3PoseProbe,{moduleURL,actor:data.owner});
 const camera=panel.getByRole('group',{name:'Kartenansicht bedienen',exact:true}),button=name=>camera.getByRole('button',{name,exact:true});
 const moved=async()=>m3Pose(canvas,m3.atlas.views.get('overview'));
 await operate(button('Ansicht zurücksetzen'));const zero=await moved();
 await operate(button('Rechts drehen'));await operate(button('Nach oben neigen'));const turned=await moved();
 assert.equal(turned.frame.id,first.id);assert.equal(turned.pose.scope,zero.pose.scope);assert.equal(turned.pose.scene,zero.pose.scene);
 assert(turned.pose.serial>zero.pose.serial&&turned.pose.revision>zero.pose.revision);
 assert.deepEqual(zero.pose.pose,[57,9,5,0,0]);assert.deepEqual(turned.pose.pose.slice(0,2),[72,24]);
 await operate(button('Heranzoomen'));const in1=await moved();
 await operate(button('Heranzoomen'));const in2=await moved();
 for(const x of [in1,in2])assert(x.frame.id===first.id&&x.pose.scope===zero.pose.scope&&x.pose.scene===zero.pose.scene);
 assert(in1.pose.pose[2]<turned.pose.pose[2]&&in2.pose.pose[2]<in1.pose.pose[2]&&in2.pose.serial>in1.pose.serial&&in2.pose.revision>in1.pose.revision);
 await operate(button('Ansicht zurücksetzen'));await moved();await check();
 phase('stock-main-brain-zone-a');substep('open-zone-a');await operate(zoomA);await verifyZone(m3.roots[0]);
 substep('zone-history-depth');assert.equal((await currentHistory(frame)).length,entered.length+1);
 substep('selected-reset');await operate(button('Ansicht zurücksetzen'));substep('selected-frame');const selectedView=m3.selected(data.anchor),selected=await m3Pose(canvas,selectedView);
 substep('selected-identity');assert.notEqual(selected.frame.id,first.id);assert.notEqual(selected.pose.scope,zero.pose.scope);
 assert(selectedView.ranges.some(row=>row.kind==='interface'));substep('selected-draw');verifyM3Draw(selected.frame,selectedView,m3,data.anchor);
 substep('selected-fit');exactSelectedBounds(selectedView,selected.frame);
 // Real desktop wheel on a currently focused, blank owning stage point.
 // Mobile taps above remain controls, not falsely claimed pinch evidence.
 let wheel=false;
 if(width===1280){
  substep('selected-wheel');await stage.scrollIntoViewIfNeeded();await stage.focus();
  const point=await stage.evaluate(el=>{
   const r=el.getBoundingClientRect(),doc=el.ownerDocument;
   for(const [fx,fy] of [[.08,.1],[.92,.1],[.08,.9],[.92,.9],[.5,.1],[.5,.9]]){
    const x=r.width*fx,y=r.height*fy,target=doc.elementFromPoint(r.left+x,r.top+y);
    if((target===el||el.contains(target))&&!target.closest('button,[data-brain-hit-choice],.brain-quick-history'))return {x,y};
   }return null;
  });
  assert(point,'no real blank camera point');const box=await stage.boundingBox();assert(box);
  assert(await stage.evaluate(el=>el.getRootNode().activeElement===el));
  await p.mouse.move(box.x+point.x,box.y+point.y);const wheel0=await m3Pose(canvas,selectedView);
  assert.equal(wheel0.pose.scope,selected.pose.scope);await p.mouse.wheel(0,-40);
  const awaitNew=serial=>stage.evaluate((el,serial)=>new Promise((resolve,reject)=>{
    const end=performance.now()+12000;const poll=()=>{const p=el.ownerDocument.defaultView.fixtureMiniPoseProbe.read(el);
      if(p&&p.serial>serial)return resolve();if(performance.now()>end)return reject(Error('no new actual wheel draw'));requestAnimationFrame(poll);};poll();
   }),serial);
  await awaitNew(wheel0.pose.serial);const wheel1=await m3Pose(canvas,selectedView);await p.mouse.wheel(0,-40);
  await awaitNew(wheel1.pose.serial);const wheel2=await m3Pose(canvas,selectedView);
  assert(wheel1.pose.pose[2]<wheel0.pose.pose[2]&&wheel2.pose.pose[2]<wheel1.pose.pose[2]&&
    wheel2.pose.scope===selected.pose.scope&&wheel2.frame.id===selected.frame.id&&wheel2.pose.serial>wheel1.pose.serial);
  wheel=true;
 }
 substep('focus-reset');await operate(button('Ansicht zurücksetzen'));substep('focus-before-frame');const resetFocus=await m3Pose(canvas,selectedView);
 const marker=panel.locator('button.brain-region[data-brain-key="'+data.light+'"]');
 substep('member-visible');const {focusBefore,receipt:markerReveal}=await revealM3Light({marker,canvas,selectedView,m3,data,button,operate,focusBefore:resetFocus,substep,reportMarkerReveal});
 assert.equal(await marker.count(),1);const markerHandle=await marker.elementHandle();assert(markerHandle);
 substep('member-focus');await marker.focus();assert(await marker.evaluate(el=>el.getRootNode().activeElement===el));
 const focusWitness=Object.freeze({frameId:focusBefore.frame.id,frameSerial:focusBefore.frame.serial,pixelWidth:focusBefore.frame.width,pixelHeight:focusBefore.frame.height,
  cssWidth:focusBefore.frame.cssWidth,cssHeight:focusBefore.frame.cssHeight,stageWidth:focusBefore.frame.stageBox[2],stageHeight:focusBefore.frame.stageBox[3],
  scene:focusBefore.pose.scene,scope:focusBefore.pose.scope,poseSerial:focusBefore.pose.serial,revision:focusBefore.pose.revision,pose:focusBefore.pose.pose.slice(),markerKey:data.light});
 assert.equal(await markerHandle.evaluate((el,before)=>el.ownerDocument.defaultView.fixtureMiniPoseProbe.armFocus(el,before),focusWitness),true);
 substep('member-click');await operate(marker);substep('hit-choice');const choice=panel.locator('button[data-brain-hit-candidate="'+data.light+'"]:visible');
 if(await choice.count())await operate(choice);
 const info=frame.getByRole('region',{name:'Direkt zugeordnete Entität',exact:true});
 substep('member-heading');await info.getByRole('heading',{name:'Direct Fixture Light',exact:true}).waitFor();
 substep('member-values');assert.equal(await info.getByText(data.light,{exact:true}).count(),1);
 assert.equal(await info.getByText('Aus',{exact:true}).count(),1);substep('detail-owner');await check();
 substep('focus-frame');
 const focus=await m3Pose(canvas,selectedView,focusWitness,reportFocusFailure,'marker',false,reportRectFailure);substep('focus-identity');
 assert.equal(focus.frame.id,focusBefore.frame.id);assert.equal(focus.pose.scope,focusBefore.pose.scope);
 assert.equal(focus.pose.scene,focusBefore.pose.scene);assert.equal(focus.pose.semanticFocus,true);
 assert.deepEqual(focus.pose.pose.slice(0,2),focusBefore.pose.pose.slice(0,2));
 assert(focus.pose.pose[2]<focusBefore.pose.pose[2]&&focus.pose.serial>focusBefore.pose.serial&&focus.frame.serial>focusBefore.frame.serial);
 assert.equal(focus.pose.revision,focusBefore.pose.revision+1);verifyM3Draw(focus.frame,selectedView,m3,data.anchor);
 phase('stock-main-brain-original');await openOriginal(info,markerHandle);
 const returnWitness=Object.freeze({...focusWitness,acceptedRevision:focus.pose.revision});
 const returned=await m3Pose(canvas,selectedView,returnWitness,null,'return');
 assert.deepEqual(returned.pose.pose,focus.pose.pose);assert.equal(returned.pose.scope,focus.pose.scope);
 assert.equal(returned.pose.revision,focus.pose.revision);assert.equal(returned.frame.id,focus.frame.id);assert.equal(returned.pose.scene,focus.pose.scene);
 assert.equal(returned.pose.semanticFocus,true);verifyM3Draw(returned.frame,selectedView,m3,data.anchor);
 assert(returned.pose.serial>=focus.pose.serial&&returned.frame.serial>=focus.frame.serial);
 await frame.locator('body').evaluate(el=>el.ownerDocument.defaultView.fixtureMiniPoseProbe.releaseFocus());
 const detailClose=info.getByRole('button',{name:'Details schließen',exact:true});await operate(detailClose);
 assert(await markerHandle.evaluate(el=>el.isConnected&&el.getRootNode().activeElement===el));await markerHandle.dispose();
 const closed=await m3Pose(canvas,selectedView);
 assert.deepEqual(closed.pose.pose,focusBefore.pose.pose);assert.equal(closed.pose.revision,focus.pose.revision);
 assert.equal(closed.pose.scope,focus.pose.scope);assert.equal(closed.pose.scene,focus.pose.scene);
 assert.equal(closed.frame.id,focus.frame.id);assert(closed.pose.serial>returned.pose.serial&&closed.frame.serial>returned.frame.serial);
 verifyM3Draw(closed.frame,selectedView,m3,data.anchor);
 phase('stock-main-brain-return-overview');const crumb=panel.getByRole('button',{name:'Gesamtübersicht',exact:true});
 const oldSelectedCanvas=await canvas.elementHandle();assert(oldSelectedCanvas);
 let back;
 try{
  assert(await oldSelectedCanvas.evaluate((el,before)=>el.isConnected&&
   el.ownerDocument.defaultView.fixtureAtlasFrameIdentity(el,before).sameFrameId===true,
   {frameId:returned.frame.id,frameSerial:returned.frame.serial}));
  await operate(crumb);await panel.locator('.brain-overview-zone').first().waitFor();
  assert.equal((await currentHistory(frame)).anchor,null);
  back=await m3Pose(canvas,m3.atlas.views.get('overview'),null,null,null,true);verifyM3Draw(back.frame,m3.atlas.views.get('overview'),m3);
  assert.notEqual(back.frame.id,selected.frame.id);assert.notEqual(back.frame.id,returned.frame.id);
  assert(await oldSelectedCanvas.evaluate(el=>!el.isConnected));
 }finally{await oldSelectedCanvas.dispose();}
 await check();
 await allZones();const b=m3.roots[1],bButton=branch.locator('button[data-zone-anchor="'+b.entity+'"]:visible');
 const oldStage=await stage.elementHandle();assert(oldStage);
 phase('stock-main-mini-before-initial-b');await operate(bButton);
 const zoneSection=frame.locator('#ps-native-workspace > section.panel.ps-stock-inventory');
 await zoneSection.locator('details[open]').filter({hasText:b.name}).waitFor();
 const miniB=await verifySelectedMini({frame,row:b,selectedView:m3.selected(b.entity),color:m3.colors.get(b.entity).hex,present:m3.colors.get(b.entity).present});
 await miniCheck();await nav();phase('stock-main-brain-initial-b');
 const sourceHistory=await currentHistory(frame);
 const boundBefore=await frame.locator('body').evaluate(el=>el.ownerDocument.defaultView.fixtureMiniPoseProbe.armBound());assert.equal(boundBefore,0);
 await operate(brainLink);await verifyZone(b);
 const arrived=await m3Pose(canvas,m3.selected(b.entity));verifyM3Draw(arrived.frame,m3.selected(b.entity),m3,b.entity);
 const bReading=panel.locator('[data-brain-inventory-entity="'+m3.member.entity+'"]');
 await bReading.waitFor();assert.equal(await bReading.count(),1);assert.match(await bReading.innerText(),/19[.,]25\s*°C/);
 assert.equal(await panel.locator('[data-brain-key="'+data.light+'"],[data-brain-inventory-entity="'+data.light+'"]').count(),0);
 assert.equal(await frame.locator('.ps-stock-brain-info:visible').count(),0);
 assert.equal((await currentHistory(frame)).length,sourceHistory.length+1);
 assert.notEqual(arrived.frame.id,back.frame.id);assert.notEqual(arrived.pose.scene,back.pose.scene);
 assert.notEqual(arrived.frame.id,miniB.id);assert.equal(await frame.locator('[data-ps-stock-selected-mini="true"]').count(),0);
 assert(await oldStage.evaluate(el=>el.ownerDocument.defaultView.fixtureMiniPoseProbe.retired(el)));await oldStage.dispose();
 const boundAfter=await frame.locator('body').evaluate(el=>el.ownerDocument.defaultView.fixtureMiniPoseProbe.boundCount());
 assert.equal(boundAfter,boundBefore+1,'exact new physical initial overview before selected B');
 const initial=await frame.locator('body').evaluate((el,n)=>el.ownerDocument.defaultView.fixtureMiniPoseProbe.bound(n),boundBefore);
 assert(initial&&initial.retired&&initial.pose.level==='overview'&&initial.pose.scene===arrived.pose.scene&&
  initial.pose.scope!==arrived.pose.scope&&initial.pose.serial<arrived.pose.serial&&initial.pose.serial>back.pose.serial);
 verifyM3Draw(initial.frame,m3.atlas.views.get('overview'),m3);assert.notEqual(initial.frame.id,arrived.frame.id);
 await check();await frame.locator('body').evaluate(el=>el.ownerDocument.defaultView.fixtureMiniPoseProbe.stop());
 return {variant:'complete',declaredRoots:13,admittedRoots:13,overviewRanges:first.draws.length,
  selectedRanges:[selected.frame.draws.length,arrived.frame.draws.length],initialOverview:true,poseControls:true,wheel,original:1,graph:false,markerReveal,focusEpoch:'semantic-final-draw-current'};
}
module.exports={prepareM3,installAtlasProbe,runM3,runMiniM3,miniMountCurrent,currentSingletonFullMountPhase,verifySelectedMini,loadAtlasDirectory,actualCurrentFrame,exactTint,exactSelectedBounds};
