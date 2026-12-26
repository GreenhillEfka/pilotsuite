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
async function actualCurrentFrame(canvas,view){
 assert.equal(await canvas.count(),1);
 await canvas.waitFor({state:'visible'});
 const frame=await canvas.evaluate((el,count)=>new Promise((resolve,reject)=>{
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
      doc.defaultView.fixtureAtlasFrameCurrent(el,r)===true)
    return resolve({...r,current:true,canvasBox:[box.left,box.top,box.width,box.height],stageBox:[bounds.left,bounds.top,bounds.width,bounds.height]});
   if(performance.now()>end)return reject(Error('current attached exact atlas frame unavailable'));
   requestAnimationFrame(poll);
  }catch(e){reject(e);}};poll();
 }),view.expected.length);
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
(async()=>{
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
    return {priority:before(title,presence)&&before(presence,el)&&before(el,nav)&&before(nav,overview),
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
    exactTint(frame.draws[0],fill,0);
    exactSelectedBounds(closedSlot,frame);
    return frame;};
   const firstSegment=await assertSegment();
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
  }
  assert.deepEqual(serviceWrites,[],'no service commands during actual navigation');
  child.stdin.write('{"operation":"native_light_audit"}\n');const audit=await receive(row=>'native_light_calls'in row);assert.equal(audit.native_light_calls,0);
  await page.close();
 }finally{if(browser)await browser.close();try{child.stdin.write('{"operation":"stop"}\n');child.stdin.end();}catch{}lines.close();child.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
