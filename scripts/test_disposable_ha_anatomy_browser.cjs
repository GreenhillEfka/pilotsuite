/* Genuine isolated Core frontend: anatomical Full/Mini and original detail; no household or device command. */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{createHash}=require('node:crypto'),{endianness}=require('node:os');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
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
 const P=WebGLRenderingContext.prototype,records=new WeakMap(),names=new WeakMap();let next=0;
 function current(gl){if(!gl.canvas?.classList?.contains('brain-anatomy-underlay'))return null;let r=records.get(gl.canvas);if(!r){r={id:++next,bufferIds:new WeakMap(),nextBuffer:0,bound:{},attributes:{},enabled:new Set(),uploads:[],uniforms:{},draws:[],at:0,frames:0,clearMask:null,serial:0,errors:[],mutations:[],deleted:0,frameTimes:[],submitMs:0,uploadMs:0};records.set(gl.canvas,r);}r.serial++;return r;}
 const uniform=P.getUniformLocation;P.getUniformLocation=function(program,name){const result=uniform.call(this,program,name);if(result&&current(this))names.set(result,name);return result;};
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
 const draw=P.drawElements;P.drawElements=function(mode,count,type,offset){const start=performance.now(),result=draw.call(this,mode,count,type,offset),r=current(this);if(r)r.submitMs+=performance.now()-start;if(r&&r.draws.length<16)r.draws.push({mode,count,type,offset,present:r.uniforms.present?.[0]??0,tint:r.uniforms.baseColor?.slice()??null,element:r.bound[34963]??null,attributes:[...r.enabled].sort((a,b)=>a-b).map(i=>r.attributes[i]??null)});return result;};
 const err=P.getError;P.getError=function(){const result=err.call(this),r=current(this);if(r&&result!==0&&r.errors.length<16)r.errors.push(result);return result;};
 const del=P.deleteBuffer;P.deleteBuffer=function(buffer){const result=del.call(this,buffer),r=current(this);if(r)r.deleted++;return result;};
 window.fixtureAtlasFrame=async canvas=>{const r=records.get(canvas);if(!r)return null;const rect=canvas.getBoundingClientRect(),snap={id:r.id,uniforms:{...r.uniforms},draws:r.draws.map(x=>({...x})),width:canvas.width,height:canvas.height,cssWidth:rect.width,cssHeight:rect.height,hidden:canvas.hidden,connected:canvas.isConnected,at:r.at,frames:r.frames,clearMask:r.clearMask,serial:r.serial,errors:r.errors.slice(),mutations:r.mutations.slice(),deleted:r.deleted,bufferCount:r.nextBuffer,frameTimes:r.frameTimes.slice(),submitMs:r.submitMs,uploadMs:r.uploadMs};
  snap.uploads=await Promise.all(r.uploads.map(async ({hash,...row})=>({...row,sha256:await hash})));return stillCurrent(canvas,snap)?snap:null;};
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
async function actualCurrentFrame(canvas,view,withPose=false){
 assert.equal(await canvas.count(),1);
 await canvas.waitFor({state:'visible'});
 const frame=await canvas.evaluate((el,{count,withPose})=>new Promise((resolve,reject)=>{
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
    const pose=withPose?doc.defaultView.fixtureMiniPoseProbe?.read(stage):null;
    if(!withPose||pose&&doc.defaultView.fixtureAtlasFrameCurrent(el,r)===true)
      return resolve({...r,current:true,canvasBox:[box.left,box.top,box.width,box.height],stageBox:[bounds.left,bounds.top,bounds.width,bounds.height],...(withPose?{pose}:{})});
   }
   if(performance.now()>end)return reject(Error('current attached exact atlas frame unavailable'));
   requestAnimationFrame(poll);
  }catch(e){reject(e);}};poll();
 }),{count:view.expected.length,withPose});
 return verifyCurrentFrame(frame,view);
}
function verifyCurrentFrame(frame,view){
 assert(frame.current===true&&frame.connected===true&&frame.hidden===false);
 assert(Number.isSafeInteger(frame.serial)&&frame.serial>0&&Number.isSafeInteger(frame.frames)&&frame.frames>0&&frame.clearMask===0x4100,'actual current color/depth clear and observed frame');
 const rotation=frame.uniforms.rotation;
 assert(Array.isArray(rotation)&&rotation.length===4&&rotation.every(Number.isFinite)&&
  Math.abs(Math.hypot(rotation[0],rotation[1])-1)<1e-6&&Math.abs(Math.hypot(rotation[2],rotation[3])-1)<1e-6,'actual unit rotation pairs');
 assert(frame.canvasBox.length===4&&frame.stageBox.length===4&&[...frame.canvasBox,...frame.stageBox].every(Number.isFinite));
 assert(frame.canvasBox[2]===frame.cssWidth&&frame.canvasBox[3]===frame.cssHeight&&frame.stageBox[2]>0&&frame.stageBox[3]>0);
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
// Opt-in only. Observe the already issued stock requests; never route,
// modify, replay, or add a request. Retain only the fixture scope receipts.
function observeMiniPoseWire(page,origin){
 const moduleURL=origin+'/pilotsuite-single-action/brain-scene-v5.js',moduleRows=new Map(),rows=[],sockets=[];
 let serial=0,fault=false;
 page.on('request',req=>{if(req.url()===moduleURL)moduleRows.set(req,{req});});
 page.on('response',resp=>{const r=moduleRows.get(resp.request());if(r){if(r.response)fault=true;r.response=resp;}});
 page.on('requestfinished',req=>{const r=moduleRows.get(req);if(r){if(r.terminal)fault=true;r.terminal='finished';}});
 page.on('requestfailed',req=>{const r=moduleRows.get(req);if(r){if(r.terminal)fault=true;r.terminal='failed';}});
 const decode=frame=>{
  try{const x=JSON.parse(typeof frame.payload==='string'?frame.payload:Buffer.from(frame.payload).toString('utf8'));
   const list=Array.isArray(x)?x:[x];if(!list.length||list.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('frame');return list;
  }catch{fault=true;return [];}
 };
 const W='pilotsuite_single_action/workspace',T='pilotsuite_single_action/brain_topology',R='pilotsuite_single_action/brain_runs';
 page.on('websocket',socket=>{
  if(socket.url()!==origin.replace(/^http:/,'ws:')+'/api/websocket'){fault=true;return;}
  const state={id:sockets.length+1,closed:false,pending:new Map(),seen:new Set()};sockets.push(state);
  socket.on('close',()=>{state.closed=true;});
  socket.on('framesent',frame=>{for(const r of decode(frame)){
   const relevant=typeof r.type==='string'&&(r.type.startsWith('pilotsuite_single_action/')||r.type==='history/history_during_period'||
    r.type==='call_service'||/^config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)$/.test(r.type));
   if(!relevant)continue;
   if(rows.length>=2048||!Number.isSafeInteger(r.id)||r.id<=0||state.seen.has(r.id)){fault=true;continue;}
   state.seen.add(r.id);
   const item={id:r.id,socket:state.id,type:r.type,anchor:r.anchor??null,keys:Object.keys(r).filter(k=>k!=='id').sort().join(','),order:++serial,
    deep:r.include_device_scope===true&&r.include_rule_parameters===true,history:r.include_history_sources===true};
   rows.push(item);state.pending.set(r.id,item);
  }});
  socket.on('framereceived',frame=>{for(const r of decode(frame)){
   const q=state.pending.get(r.id);if(r.type!=='result')continue;
   if(!q){if(state.seen.has(r.id))fault=true;continue;}
   state.pending.delete(r.id);
   const v=r.result;
   q.reply={order:++serial,success:r.success===true};
   if(q.type===W&&v&&typeof v==='object'){
    q.reply.visual=Object.hasOwn(v,'visual_id')?v.visual_id:null;
    q.reply.instance=Object.hasOwn(v,'visual_instance_id')?v.visual_instance_id:null;
    q.reply.zones=Array.isArray(v.zones)?v.zones.map(x=>[x?.anchor,x?.visual_id]):null;
    q.reply.selected=typeof v.zone==='string'&&v.zone.length>0;
   }else if(q.type===T){
    q.reply.rules=Array.isArray(v?.rules);
    q.reply.hasTimer=q.reply.rules&&v.rules.slice(0,64).some(rule=>Array.isArray(rule?.timer_targets)&&rule.timer_targets.slice(0,64).some(id=>typeof id==='string'&&/^timer\.[a-z0-9_]{1,128}$/.test(id)));
   }
  }});
 });
 const current=()=>{assert.equal(fault,false,'passive Mini pose wire evidence incomplete');assert.equal(sockets.length,1);assert.equal(sockets[0].closed,false);};
 const settled=async()=>{
  const until=Date.now()+10000;
  for(;;){current();if(!sockets[0].pending.size)return;if(Date.now()>=until)throw Error('existing Mini pose wire results incomplete');await new Promise(ok=>setTimeout(ok,20));}
 };
 const module=async expected=>{
  assert.equal(moduleRows.size,1,'actual already loaded scene module only');
  const r=[...moduleRows.values()][0],req=r.req,response=r.response;
  assert.equal(r.terminal,'finished');assert(response&&response.request()===req&&response.url()===moduleURL&&response.status()===200);
  assert.equal(req.method(),'GET');assert.equal(req.postData(),null);assert.equal(req.redirectedFrom(),null);assert.equal(req.redirectedTo(),null);
  assert.equal(req.frame(),page.mainFrame());
  assert.equal(sha(await response.body()),expected,'actual loaded scene bytes match fixture source');
  return moduleURL;
 };
 return {rows,mark:()=>rows.length,current,settled,module,moduleCount:()=>moduleRows.size};
}
function verifyMiniPoseScope(rows,{anchor,visual,instance,roster,destination}){
 const W='pilotsuite_single_action/workspace',T='pilotsuite_single_action/brain_topology',R='pilotsuite_single_action/brain_runs';
 const scope=rows.filter(q=>destination?(q.type===W&&!q.history||q.type===T):q.anchor===anchor&&
  (q.type===W&&['anchor,type','anchor,include_device_scope,include_rule_parameters,type'].includes(q.keys)||q.type===T&&q.keys==='anchor,type'));
 const one=(type,keys,owner)=>{const a=scope.filter(q=>q.type===type&&q.keys===keys&&q.anchor===owner);assert.equal(a.length,1,'one exact existing Mini pose scope request');const q=a[0];assert(q.reply?.success===true&&q.socket===1&&q.reply.order>q.order);return q;};
 assert.equal(scope.length,3);assert.equal(new Set(scope.map(q=>q.id)).size,3);
 const base=destination?one(W,'type',null):one(W,'anchor,type',anchor),
  deep=one(W,'anchor,include_device_scope,include_rule_parameters,type',anchor),graph=one(T,'anchor,type',anchor);
 assert(deep.deep&&graph.reply.rules===true);
 assert(base.reply.order<deep.order&&base.reply.order<graph.order,'fresh base receipt before deep pair');
 const identity=q=>q.reply.selected===true&&q.reply.visual===visual&&q.reply.instance===instance;
 assert(identity(deep));
 if(destination){
  assert.equal(base.reply.instance,instance);
  assert.deepEqual(base.reply.zones?.slice().sort(),roster.slice().sort());
  // One already existing startup activity read, only with actual admitted
  // topology timer evidence. Nothing else can be attributed to the pose.
  const optional=rows.filter(q=>q.type===R);assert(optional.length<=1);
  if(optional.length){const q=optional[0];assert(graph.reply.hasTimer===true&&q.anchor===anchor&&q.keys==='anchor,type'&&q.socket===1&&q.order>graph.reply.order&&q.reply?.success===true);}
  assert.equal(rows.length,scope.length+optional.length,'unexpected new business read or action in pose handoff');
  assert.equal(new Set(rows.map(q=>q.id)).size,rows.length);
 }else assert(identity(base));
}
// Run in the real already mounted Native document, after its exact module
// request completed. The only patch is a pass-through observer of real draw.
async function installMiniPoseProbe(panel,{moduleURL,anchor}){
 const doc=panel.ownerDocument,win=doc.defaultView,root=doc.querySelector('home-assistant'),conn=panel.ha?.connection,socket=conn?.socket,
  actor=panel.ha?.user?.id,parent=panel.parentNode,seq=panel.seq;
 const owner=()=>panel.isConnected&&panel.parentNode===parent&&parent?.isConnected===true&&panel.ownerDocument===doc&&
  !doc.hidden&&doc.visibilityState!=='hidden'&&!panel.offline&&root===doc.querySelector('home-assistant')&&
  root?.hass?.connection===conn&&panel.ha?.connection===conn&&conn?.connected===true&&conn.socket===socket&&socket?.readyState===1&&
  !!actor&&root.hass.user.id===actor&&root.hass.user.is_admin===true&&panel.ha.user.id===actor&&panel.ha.user.is_admin===true&&
  panel.ha.panelContract?.legacy!==true&&panel.ha.panelContract?.borrowedOriginalOnly!==true;
 if(!owner()||panel.nativeView||panel.anchor!==anchor||panel.room||!Number.isSafeInteger(seq)||win.fixtureMiniPoseProbe)throw Error('wrong current Native Mini owner');
 const {BrainScene}=await import(moduleURL);
 if(!owner()||panel.seq!==seq||typeof BrainScene?.prototype?.draw!=='function')throw Error('retired Native Mini owner/module');
 const P=BrainScene.prototype,original=P.draw,records=new WeakMap(),scopeIDs=new WeakMap();let next=0,nextScope=0,serial=0,fault=false;
 const visible=node=>{if(!node?.isConnected||node.ownerDocument!==doc||node.hidden)return false;
  const r=node.getBoundingClientRect(),s=win.getComputedStyle(node);
  return [r.left,r.top,r.right,r.bottom,r.width,r.height].every(Number.isFinite)&&r.width>0&&r.height>0&&
   s.display!=='none'&&s.visibility==='visible'&&Number(s.opacity)>0&&s.contentVisibility!=='hidden';
 };
 const basis=scene=>{
  const {view,stage,scope}=scene,host=view?.parentElement,layout=view?.dataset.brainLayout,level=view?.dataset.brainLevel;
  if(!owner()||!visible(host)||!visible(view)||!visible(stage)||stage.parentElement!==view||view.parentElement!==host||
   scene.lifetime?.signal.aborted!==false||!scope||scene.lastProjection?.scope!==scope||scene.lastSemanticDraw?.scope!==scope||
   scene.flight||scene.zoomTransfer)return null;
  if(layout==='mini'){
   if(panel.nativeView||panel.anchor!==anchor||panel.seq!==seq||panel.room||level!=='zone'||scope.spatialOverview!==false||
    host.parentElement?.parentNode!==panel.shadowRoot||!host.parentElement.matches('details[data-ps-mini-brain][open]'))return null;
  }else if(layout==='primary'){
   if(panel.nativeView!=='brain'||panel.seq!==seq+1||host.parentNode!==panel.shadowRoot||
    !['overview','zone'].includes(level)||scope.spatialOverview!==(level==='overview')||
    level==='zone'&&(panel.anchor!==anchor||panel.room||panel.brainNavigationReceipt?.anchor!==anchor))return null;
  }else return null;
  const c=scene.camera,pose=[c?.yaw,c?.pitch,c?.distance,c?.panX??0,c?.panY??0],revision=scene.manualCameraRevision??0;
  if(!pose.every(Number.isFinite)||Math.abs(pose[0])>360||Math.abs(pose[1])>75||pose[2]<3.2||pose[2]>8||
   Math.abs(pose[3])>.2||Math.abs(pose[4])>.2||!Number.isSafeInteger(revision)||revision<0)return null;
  return {layout,level,pose,revision};
 };
 function wrapped(...args){
  const result=Reflect.apply(original,this,args);
  try{
   const b=basis(this);if(b){
    let r=records.get(this.stage);if(!r){r={id:++next,scene:this,overview:null};records.set(this.stage,r);}
    if(r.scene!==this){fault=true;return result;}
    if(!scopeIDs.has(this.scope))scopeIDs.set(this.scope,++nextScope);
    const snap={...b,scene:r.id,scope:scopeIDs.get(this.scope),serial:++serial};r.latest=snap;
    if(b.layout==='primary'&&b.level==='overview'&&!r.overview)r.overview=snap;
   }
  }catch{fault=true;}
  return result;
 }
 P.draw=wrapped;
 const read=stage=>{
  const r=records.get(stage),b=r&&basis(r.scene),s=r?.latest;
  if(fault||!r||!b||!s||r.scene.stage!==stage||scopeIDs.get(r.scene.scope)!==s.scope||
   b.layout!==s.layout||b.level!==s.level||b.revision!==s.revision||b.pose.some((v,i)=>v!==s.pose[i]))return null;
  return {current:true,...s,overview:r.overview};
 };
 const stop=()=>{if(P.draw!==wrapped)throw Error('scene observer replaced');P.draw=original;delete win.fixtureMiniPoseProbe;};
 win.fixtureMiniPoseProbe=Object.freeze({read,owner,retired:stage=>{const r=records.get(stage);return !!r&&!stage.isConnected&&r.scene.lifetime.signal.aborted===true;},stop});
}
async function actualMiniPoseFrame(canvas,view){
 // The existing GL receipt samples the same actual current draw and scene
 // pose synchronously at its final emission boundary.
 const frame=await actualCurrentFrame(canvas,view,true),pose=frame.pose;
 const [yaw,pitch,distance,x,y]=pose.pose,rad=Math.PI/180;
 const near=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((v,i)=>Number.isFinite(v)&&Math.abs(v-b[i])<1e-6);
 assert(near(frame.uniforms.rotation,[Math.cos(yaw*rad),Math.sin(yaw*rad),Math.cos(pitch*rad),Math.sin(pitch*rad)]));
 assert(near([frame.uniforms.lens?.[0]],[distance])&&near(frame.uniforms.pan,[2*x,-2*y]));
 return {frame,pose};
}
function verifyMiniPoseTransfer(initial,offered,arrived){
 for(const sample of [initial,offered,arrived])assert(sample.current===true&&[sample.scene,sample.scope,sample.serial].every(n=>Number.isSafeInteger(n)&&n>0)&&Number.isSafeInteger(sample.revision)&&sample.revision>=0);
 assert.equal(initial.layout,'mini');assert.equal(initial.level,'zone');
 assert.deepEqual(initial.pose,[0,0,5,0,0],'real selected Mini reset baseline');
 assert.equal(offered.layout,'mini');assert.equal(offered.level,'zone');
 assert.equal(offered.scene,initial.scene);assert.equal(offered.scope,initial.scope);assert(offered.revision>initial.revision&&offered.serial>initial.serial);
 assert.deepEqual(offered.pose,[30,15,5*(1/1.15),0,0],'actual two rotations, tilt, zoom; no synthetic pan');
 assert.equal(arrived.layout,'primary');assert.equal(arrived.level,'zone');
 assert.notEqual(arrived.scene,offered.scene);assert.notEqual(arrived.scope,offered.scope);
 const overview=arrived.overview;
 assert(overview&&overview.layout==='primary'&&overview.level==='overview'&&overview.scene===arrived.scene&&overview.scope!==arrived.scope&&overview.scope!==offered.scope&&overview.serial>offered.serial&&overview.serial<arrived.serial);
 assert.equal(arrived.revision,overview.revision,'new Full retained its own unchanged manual revision');
 assert.deepEqual(arrived.pose,offered.pose,'same exact normalized five coordinates');
}
async function runNativeMiniFullPose({page,host,mini,zoneCrumb,canvas,closedSlot,atlasDir,wire,sourceRows,sourceStage,sourceEnd,ws,row}){
 const scope={anchor:row.anchor,visual:row.visual_id,instance:ws.visual_instance_id,roster:ws.zones.map(r=>[r.anchor,r.visual_id])};
 verifyMiniPoseScope(sourceRows,scope);
 assert(sourceStage&&await sourceStage.evaluate(el=>{const stages=el.getRootNode().querySelectorAll('details[data-ps-mini-brain] .brain-figure');return el.isConnected&&stages.length===1&&stages[0]===el;}),'same actual Mini source stage from its admitted receipt');
 assert.deepEqual(wire.rows.slice(sourceEnd).filter(q=>q.type==='pilotsuite_single_action/brain_topology'||q.type==='pilotsuite_single_action/workspace'&&!q.history),[],'no replacement of the confirmed Mini scope');
 const moduleURL=await wire.module(sha(fs.readFileSync(path.join(atlasDir,'shared_brain_scene.js'))));
 await wire.settled();const setupStart=wire.mark();
 await zoneCrumb.click();
 await mini.locator('.brain-panel[data-brain-level="zone"]').waitFor();
 await host.evaluate(installMiniPoseProbe,{moduleURL,anchor:row.anchor});
 try{
  assert.equal(wire.moduleCount(),1,'observe already loaded module without new request');
  const stage=mini.locator('.brain-figure'),oldStage=await stage.elementHandle();
  assert(oldStage);
  try{
   const camera=mini.getByRole('group',{name:'Kartenansicht bedienen',exact:true});
   const reset=camera.getByRole('button',{name:'Ansicht zurücksetzen',exact:true});
   await reset.scrollIntoViewIfNeeded();
   await wire.settled();assert.deepEqual(wire.rows.slice(setupStart),[],'source setup did not read or act again');const gestureStart=wire.mark();
   await reset.click();
   const initial=(await actualMiniPoseFrame(canvas,closedSlot)).pose;
   await camera.getByRole('button',{name:'Rechts drehen',exact:true}).click();
   await camera.getByRole('button',{name:'Rechts drehen',exact:true}).click();
   await camera.getByRole('button',{name:'Nach oben neigen',exact:true}).click();
   await camera.getByRole('button',{name:'Heranzoomen',exact:true}).click();
   const moved=await actualMiniPoseFrame(canvas,closedSlot);
   assert.deepEqual(wire.rows.slice(gestureStart),[],'camera presentation makes no new product/history request or write');
   const expand=mini.getByRole('button',{name:'Im großen Brain öffnen',exact:true});
   await expand.scrollIntoViewIfNeeded();
   assert.equal(await expand.count(),1);
   assert(await expand.evaluate(el=>{const d=el.parentElement,r=el.getBoundingClientRect();return d?.matches('details[data-ps-mini-brain][open]')&&
    d.parentNode===d.getRootNode().host?.shadowRoot&&el.isConnected&&!el.hidden&&!el.disabled&&r.width>0&&r.height>0;}));
   await wire.settled();
   const offered=await actualMiniPoseFrame(canvas,closedSlot);
   assert.deepEqual(offered.pose.pose,moved.pose.pose);assert.equal(offered.pose.revision,moved.pose.revision);assert.equal(offered.pose.scene,moved.pose.scene);
   assert.deepEqual(wire.rows.slice(gestureStart),[],'camera/expand source viewport preparation did not read or act again');
   const start=wire.mark();
   // Real trusted browser click on the physical owning disclosure only.
   await expand.click();
   const full=host.locator('.brain-panel[data-brain-layout="primary"][data-brain-level="zone"]');
   await full.getByRole('heading',{name:'Zonenkarte: native presence 0',exact:true}).waitFor();
   const targetCanvas=full.locator('canvas.brain-anatomy-underlay');
   await wire.settled();
   await actualMiniPoseFrame(targetCanvas,closedSlot);await wire.settled();
   const arrived=await actualMiniPoseFrame(targetCanvas,closedSlot);
   verifyMiniPoseTransfer(initial,offered.pose,arrived.pose);
   assert.notEqual(arrived.frame.id,offered.frame.id,'fresh actual selected closed-slot canvas');
   assert(await oldStage.evaluate(el=>el.ownerDocument.defaultView.fixtureMiniPoseProbe.retired(el)),'old Mini stage and scene retired');
   verifyMiniPoseScope(wire.rows.slice(start),{...scope,destination:true});
   wire.current();assert.equal(wire.moduleCount(),1);
   assert.equal(await mini.count(),0);assert.equal(await full.count(),1);
   assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');assert.equal(page.context().pages().length,1);
   return {start,scope};
  }finally{await oldStage.dispose();}
 }finally{await page.evaluate(()=>window.fixtureMiniPoseProbe?.stop());}
}
(async()=>{
 const poseOptIn=process.argv.includes('--mini-full-pose');
 if(poseOptIn){assert.deepEqual(process.argv.slice(2),['--mini-full-pose']);assert(['320','1280'].includes(process.env.PS_ANATOMY_WIDTHS),'one explicit Native width for this separate case');}
 let poseReceipt=null;
 const atlasDir=path.resolve(__dirname,'../custom_components/pilotsuite_single_action'),atlas=loadAtlasDirectory(atlasDir);
 const paletteRaw=fs.readFileSync(path.join(atlasDir,'brain-anatomy-segments-v1.json'));
 assert.equal(sha(paletteRaw),atlas.manifest.sourceAssetPins['brain-anatomy-segments-v1.json']);
 const palette=JSON.parse(paletteRaw).slice(0,13).map((row,slot)=>{assert.equal(row.id,slot);assert.match(row.color,/^#[0-9a-f]{6}$/i);return row.color.toLowerCase();});
 assert.equal(new Set(palette).size,13);
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'disposable_ha_fixture.py'),'--native-browser','--native-sidebar'],{stdio:['pipe','pipe','inherit']});
 let browser;
 const lines=readline.createInterface({input:child.stdout});
 const messages=[];let waiter=null;
 lines.on('line',line=>{if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;const payload=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));if(waiter&&waiter.predicate(payload)){const cb=waiter;waiter=null;clearTimeout(cb.timer);cb.resolve(payload);}else messages.push(payload);});
 const receive=(predicate,timeout=10000)=>new Promise((resolve,reject)=>{
  const index=messages.findIndex(predicate);if(index>=0){resolve(messages.splice(index,1)[0]);return;}
  assert.equal(waiter,null);const timer=setTimeout(()=>{waiter=null;reject(Error('Disposable fixture response timeout'));},timeout);waiter={predicate,resolve,timer};
 });
 try{
  const data=await receive(row=>typeof row.port==='number',150000);assert(data.version.startsWith('2026.12.'));
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const origin='http://127.0.0.1:'+data.port;
  const page=await browser.newPage({viewport:{width:1280,height:900},locale:'en-US'});page.setDefaultTimeout(20000);
  const poseWire=poseOptIn?observeMiniPoseWire(page,origin):null;
  const scopedReads=[],chartProofs=[],serviceWrites=[];page.on('websocket',socket=>socket.on('framesent',frame=>{
   if(typeof frame.payload!=='string')return;const row=JSON.parse(frame.payload);
   // The independent visibility-driven inline sensor graphs may finish
   // Recorder membership pre/post checks while the user navigates Brain.
   // Preserve the strict no-extra Brain-scope assertion, separating only
   // these explicit history-source proofs and checking their exact anchor.
   if(row.type==='pilotsuite_single_action/workspace'&&row.include_history_sources===true)chartProofs.push(row);
   else if(['pilotsuite_single_action/workspace','pilotsuite_single_action/brain_topology'].includes(row.type))scopedReads.push(row);
   if(row.type==='call_service')serviceWrites.push(row.domain+'.'+row.service);
  }));
  await page.addInitScript(installAtlasProbe);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin+'/profile/general');
  await page.locator('input[name="username"]').fill(data.browser.username);
  await page.locator('input[name="password"]').fill(data.browser.password);
  const submitted=page.waitForResponse(response=>response.request().method()==='POST'&&/^\/auth\/login_flow\/[A-Za-z0-9]+$/.test(new URL(response.url()).pathname));
  await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();
  assert.equal((await (await submitted).json()).type,'create_entry');
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true,null,{timeout:60000});
  const entry=page.locator('ha-sidebar a[href="/pilotsuite-zone"]');await entry.waitFor();assert.equal(await entry.count(),1);
  await entry.click();const host=page.locator('ps-zone-action').first();
  await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
  const route=()=>new URL(page.url()).pathname;
  const nav=host.getByRole('navigation',{name:'PilotSuite',exact:true});
  // The host's sandbox cannot start analytics multicast; explicitly complete the
  // genuine Core singleton in the isolated lab, without exposing its UUID.
  child.stdin.write('{"operation":"native_visual_cache_ready"}\n');
  await receive(row=>row.native_visual_cache_ready===true);
  await page.evaluate(()=>{window.originalEvents=[];document.addEventListener('hass-more-info',event=>originalEvents.push(event.detail.entityId));});
  for(const width of (process.env.PS_ANATOMY_WIDTHS||'320,1280').split(',').map(Number)){
   await page.setViewportSize({width,height:900});
   const ws=await page.evaluate(()=>document.querySelector('home-assistant').hass.callWS({type:'pilotsuite_single_action/workspace'}));
   assert.match(ws.visual_instance_id,/^[0-9a-f]{64}$/,'real completed cache supplies opaque visual scope');
   const row=ws.zones.find(row=>row.anchor===data.native[0].anchor);
   assert.match(row.visual_id,/^registry:[0-9a-f]{32}$/);
   assert.equal(ws.zones.length,13);assert.equal(data.native.length,13);
   assert.deepEqual(ws.zones.map(r=>[r.anchor,r.visual_id]).sort(),data.native.map(r=>[r.anchor,r.visual_id]).sort());
   assert.equal(new Set(ws.zones.map(r=>r.anchor)).size,13);assert.equal(new Set(ws.zones.map(r=>r.visual_id)).size,13);
   assert(ws.zones.every(r=>r.state==='on'),'current genuine seed reports all thirteen occupied');
   await nav.getByRole('button',{name:'3D-Brain',exact:true}).click();
   await host.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor({timeout:30000});
   const fullCanvas=host.locator('.brain-figure canvas.brain-anatomy-underlay');
   assert(await fullCanvas.isVisible());
   const fullFrame=await actualCurrentFrame(fullCanvas,atlas.views.get('overview'));
   const fullFigure=host.locator('.brain-figure');assert.equal(await fullFigure.getAttribute('data-anatomy-fully-bound'),'');
   assert.equal(await fullFigure.getAttribute('data-anatomy-anchored'),'');
   // Logical name index is complete even when the narrow camera omits
   // offstage symbolic hulls. Actual GPU draws above still prove all 13.
   const swatches=await host.locator('.brain-overview-zone .brain-overview-swatch[data-zone-key] circle').evaluateAll(rows=>
    rows.map(el=>({anchor:el.parentNode.dataset.zoneKey,hex:el.getAttribute('fill')})));
   const mountedHulls=await fullFigure.locator('.brain-zone-hull').evaluateAll(rows=>
    rows.map(el=>({anchor:el.getAttribute('data-zone-volume'),hex:el.getAttribute('fill'),opacity:getComputedStyle(el).fillOpacity})));
   const colors=verifyOverviewBinding(swatches,mountedHulls,ws.zones.map(r=>r.anchor),row.anchor,palette);
   for(const {hex,slot} of colors.values())exactTint(fullFrame.draws[slot],hex,1);
   assert.equal(await host.locator('[data-zone-volume="'+row.anchor+'"]').getAttribute('fill'),colors.get(row.anchor).hex);
   const {hex:fill,slot}=colors.get(row.anchor),closedSlot=atlas.views.get('slot-'+slot);
   assert(closedSlot.ranges.some(range=>range.kind==='interface'),'selected geometry includes the reviewed closed partition faces');
   const miniPoseStart=poseWire?.mark();
   await nav.getByRole('button',{name:'Habitus-Zonen',exact:true}).click();
   await host.locator('[data-ps-zone-overview], [data-ps-mini-brain]').first().waitFor();
   const overview=host.locator('[data-ps-zone-overview]');
   if(await overview.count())await overview.getByRole('button',{name:/^native presence 0(?:\s|$)/}).click();
   const mini=host.locator('[data-ps-mini-brain]');
   const status=mini.getByText(/Dieselbe anatomische Zone/),canvas=mini.locator('canvas.brain-anatomy-underlay');
   const order=await mini.evaluate(el=>{
    const root=el.getRootNode(),title=root.querySelector('h1'),presence=root.querySelector('.ps-zone-presence-first'),
      nav=root.querySelector('.ps-location-nav'),overview=root.querySelector('.ps-zone-summary');
    const before=(a,b)=>!!a&&!!b&&(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING)!==0;
    return {priority:before(title,nav)&&before(nav,presence)&&presence?.nextElementSibling===overview&&before(overview,el)&&
        [...root.querySelectorAll('[data-ps-section]')].filter(n=>['quick','light','media','media-devices','climate','switch','fan'].includes(n.dataset.psSection)&&!n.hidden).every(n=>before(overview,n)&&before(n,el)),
      oneMini:root.querySelectorAll('[data-ps-mini-brain]').length,
      onePresence:root.querySelectorAll('[data-ps-presence-anchor]').length,
      width:el.getBoundingClientRect().right<=innerWidth};
   });
   assert.deepEqual(order,{priority:true,oneMini:1,onePresence:1,width:true});
   const zoneCrumb=mini.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'native presence 0',exact:true});
   const assertSegment=async()=>{await status.waitFor({timeout:30000});assert(await mini.evaluate(el=>el.open));assert(await canvas.isVisible());
    assert.equal(await mini.locator('.brain-overview-swatch[data-zone-key="'+row.anchor+'"] circle').getAttribute('fill'),fill);
    const frame=await actualCurrentFrame(canvas,closedSlot);
    assert.notEqual(frame.id,fullFrame.id,'selected closed geometry owns a separate current canvas');
    exactTint(frame.draws[0],fill,1);
    exactSelectedBounds(closedSlot,frame);
    return frame;};
   const firstSegment=await assertSegment();
   const sourcePoseEnd=poseWire?.mark(),sourcePoseRows=poseWire?.rows.slice(miniPoseStart,sourcePoseEnd);
   const sourcePoseStage=poseOptIn?await mini.locator('.brain-figure').elementHandle():null;
   const layout=await mini.evaluate(el=>{
    const panel=el.querySelector('.brain-panel'),map=panel.querySelector('.brain-figure'),help=panel.querySelector('#ps-mini-brain-map-help'),
      attribution=panel.querySelector('.brain-mini-anatomy-status'),cue=panel.querySelector('.brain-active-path-cue');
    return {mapAboveHelp:!!help&&map.getBoundingClientRect().bottom<=help.getBoundingClientRect().top,
     mapAboveAttribution:!!attribution&&map.getBoundingClientRect().bottom<=attribution.getBoundingClientRect().top,
     cueFirst:!!cue&&(cue.compareDocumentPosition(map)&Node.DOCUMENT_POSITION_FOLLOWING)!==0,
     helpAssociation:map.getAttribute('aria-describedby')===help?.id};
   });
   assert.deepEqual(layout,{mapAboveHelp:true,mapAboveAttribution:true,cueFirst:true,helpAssociation:true});
   const readCount=scopedReads.length,chartProofCount=chartProofs.length;
   await canvas.evaluate(el=>el.dataset.fixtureIdentity='original');
   await zoneCrumb.click();
   const sameSegment=await assertSegment();assert.equal(sameSegment.id,firstSegment.id);
   assert.equal(await canvas.getAttribute('data-fixture-identity'),'original','current breadcrumb must not recreate or discard the surface');
   const index=mini.locator('details.brain-index');if(!await index.evaluate(el=>el.open))await index.locator('summary').click();
   const rule=index.getByRole('button',{name:/Automation · /}).first();await rule.click();
   await mini.locator('.brain-panel[data-brain-level="rule"]').waitFor();await canvas.waitFor({state:'detached'});
   await zoneCrumb.click();await mini.locator('.brain-panel[data-brain-level="zone"]').waitFor();const returnedSegment=await assertSegment();assert.notEqual(returnedSegment.id,firstSegment.id,'rule return uses a fresh current closed-slot canvas');
   assert.equal(await canvas.count(),1);assert.equal(scopedReads.length,readCount,'semantic return must reuse the current scoped Brain projection');
   assert(chartProofs.slice(chartProofCount).every(proof=>proof.anchor===row.anchor),'independent inline Recorder scope checks stay in the exact zone');
   const pin=mini.locator('.native-brain-markers button[data-brain-key="sensor.native_brain_temperature"]');
   for(let i=0;i<24&&!await pin.isVisible();i++)await mini.getByRole('button',{name:'Rechts drehen',exact:true}).click();
   assert(await pin.isVisible());await pin.focus();await pin.press('+');
   const original=mini.getByRole('button',{name:'Entitätsdetails: Native Brain Temperature',exact:true});await original.waitFor();
   await page.evaluate(()=>window.originalEvents=[]);
   await original.click();const modal=page.locator('ha-more-info-dialog');
   await page.waitForFunction(()=>window.originalEvents.includes('sensor.native_brain_temperature'),null,{timeout:5000});
   await modal.waitFor({state:'attached'});
   // HA groups this original entity under its area heading. Check the actual
   // opened adaptive modal and exact original entity identity, not its title.
   const adaptive=modal.locator('ha-adaptive-dialog[open]');await adaptive.waitFor({state:'attached'});
   assert.deepEqual(await page.evaluate(()=>window.originalEvents),['sensor.native_brain_temperature']);
   assert.equal(await modal.evaluate(el=>el._entityId),'sensor.native_brain_temperature');
   assert(await adaptive.locator('ha-more-info-info').isVisible());
   await page.keyboard.press('Escape');await adaptive.waitFor({state:'detached'});
   assert(await original.evaluate(el=>el.getRootNode().activeElement===el));
   assert.equal(route(),'/pilotsuite-zone');assert.equal(page.context().pages().length,1);
   console.log(`PASS genuine Core ${data.version} ${width}px: exact 13 R48 overview GPU ranges/closed selected Mini buffers and color; current breadcrumb preserves canvas; rule return restores exact slot without scope read; original sensor dialog returns same focus, no second tab`);
   if(poseOptIn)try{poseReceipt=await runNativeMiniFullPose({page,host,mini,zoneCrumb,canvas,closedSlot,atlasDir,wire:poseWire,sourceRows:sourcePoseRows,sourceStage:sourcePoseStage,sourceEnd:sourcePoseEnd,ws,row});}finally{await sourcePoseStage?.dispose();}
  }
  assert.deepEqual(serviceWrites,[],'no service commands during actual navigation');
  child.stdin.write('{"operation":"native_light_audit"}\n');const audit=await receive(row=>'native_light_calls'in row);assert.equal(audit.native_light_calls,0);
  if(poseOptIn){assert(poseReceipt);await poseWire.settled();verifyMiniPoseScope(poseWire.rows.slice(poseReceipt.start),{...poseReceipt.scope,destination:true});poseWire.current();assert.equal(poseWire.moduleCount(),1);console.log(`PASS genuine Core ${data.version} Native ${process.env.PS_ANATOMY_WIDTHS}px: actual Mini-to-Full same-zone normalized five-coordinate pose and unchanged destination manual revision; exact fresh scope and closed-slot frame; pan observed zero; no extra business/action`);}
  await page.close();
 }finally{if(browser)await browser.close();try{child.stdin.write('{"operation":"stop"}\n');child.stdin.end();}catch{}lines.close();child.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
