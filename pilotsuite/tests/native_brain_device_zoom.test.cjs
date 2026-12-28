'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/shared_brain_scene.js'),'utf8');
const {BrainScene,BRAIN_SCOPE_HOME}=vm.runInNewContext(src.replace('export {BrainScene,brainZoneColors};','')+'\n;({BrainScene,BRAIN_SCOPE_HOME})',{});

test('semantic zoom prefers explicit device drill without firing the detail click',()=>{
  let zoomed=0,clicked=0;
  let ariaHidden=null;
  const marker={
    dataset:{nodeType:'device'},
    getAttribute:name=>name==='aria-hidden'?ariaHidden:null,
    brainZoom:()=>zoomed++,
    click:()=>clicked++,
  };
  const scene={scope:{},regions:{contains:item=>item===marker}};
  const zoom=BrainScene.prototype.semanticZoom.bind(scene);
  assert.equal(zoom(true,marker),true);
  assert.deepEqual([zoomed,clicked],[1,0]);
  delete marker.brainZoom;
  assert.equal(zoom(true,marker),false,'ordinary device detail is not an implicit zoom target');
  assert.equal(clicked,0);
  marker.dataset.nodeType='rule';
  assert.equal(zoom(true,marker),true);
  assert.deepEqual([zoomed,clicked],[1,1]);
  ariaHidden='true';
  assert.equal(zoom(true,marker),false,'aria-hidden marker cannot drill');
  ariaHidden=null;
  marker.hidden=true;
  assert.equal(zoom(true,marker),false);
  assert.equal(zoom(true,{dataset:{nodeType:'rule'},getAttribute:()=>null}),false,
    'an unrelated DOM element is not a zoom target');
  assert.deepEqual([zoomed,clicked],[1,1]);
});

test('outward semantic zoom uses the existing parent route only at its threshold',()=>{
  let up=0;
  const scene={scope:{goUp:()=>up++},camera:{distance:BRAIN_SCOPE_HOME.distance-.2}};
  const zoom=BrainScene.prototype.semanticZoom.bind(scene);
  assert.equal(zoom(false),false);
  scene.camera.distance=BRAIN_SCOPE_HOME.distance;
  assert.equal(zoom(false),true);
  assert.equal(up,1);
});

// Same-zone Mini→Full camera continuity. Execute the actual click/marker,
// owner/route, renderer pose and before/after fresh publication boundaries.
// DOM, scene drawing and server responses are inert; no runtime/HA claim.
const poseRoot=path.resolve(__dirname,'../..'),poseAnchor='binary_sensor.fixture',
 poseVisual='registry:'+'a'.repeat(32),poseInstance='b'.repeat(64),
 miniPose={yaw:92,pitch:-18,distance:3.6,panX:.12,panY:-.08};
const poseCut=(s,a,b,start=0)=>{const i=s.indexOf(a,start),j=s.indexOf(b,i);assert(i>=start&&j>i,a+' '+b);return s.slice(i,j);};
function poseEventTarget(fields={}){const target=Object.assign(new EventTarget(),fields),active=new Set(),add=target.addEventListener.bind(target),remove=target.removeEventListener.bind(target);
 target.addEventListener=(type,fn)=>{active.add({type,fn});return add(type,fn);};target.removeEventListener=(type,fn)=>{for(const row of active)if(row.type===type&&row.fn===fn)active.delete(row);return remove(type,fn);};target.active=active;return target;}
const poseDoc=()=>poseEventTarget({hidden:false,visibilityState:'visible',defaultView:poseEventTarget({getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'})})});
function poseRenderer(bs,ss,doc,embedded,live=()=>true){
 const {BrainScene:Scene,BRAIN_CAMERA_HOME:home}=vm.runInNewContext(ss.replace('export {BrainScene,brainZoneColors};','')+'\n;({BrainScene,BRAIN_CAMERA_HOME})',{});
 const rect=()=>({left:0,top:0,right:320,bottom:300,width:320,height:300});
 const node=parent=>({parentElement:parent,isConnected:true,ownerDocument:doc,hidden:false,dataset:{},getBoundingClientRect:rect});
 const host=node(null),view=node(host),stage=node(view);view.dataset.brainLevel='overview';
 const scene={camera:{...home},view,stage,regions:{children:[]},lifetime:{signal:{aborted:false}},layer:{replaceChildren(){}},sphere(){return {};},cancelFlight(){this.flight=null;},cancelGesture(){},draw(){},setScope:Scene.prototype.setScope};
 const scopes=poseCut(bs,'  let cameraScope=null,anatomicalArrival=null,deviceSensorReturn=null;','  const pulses=new Map();');
 const settle=poseCut(bs,'    const status=result=>{','    if(keepAtlas){status(',bs.indexOf('  function restoreMiniAnatomy('));
 const api=new Function('embedded','host','view','stage','scene','doc','cameraBookmarks','brainRetainSelectedAtlas','requestAnimationFrame','selectionScopeCurrent',
  'let zone=null,selectedDevice=null,selected=null,selectedSensor=null,miniAnatomy=null,scopedDevices=[],scopedConcrete=new Set(),mapFailed=false;'+scopes+
  `;function arm(anchor,visual,take,pending=false){
    scene.anatomyRenderer={};scene.anatomyMini=true;stage.dataset.anatomyMini=stage.dataset.anatomyUnderlay="true";
    miniAnatomy={anchor,result:pending?null:"ready",renderer:scene.anatomyRenderer,
     presentation:{selectedVisualId:visual,volumeAtlasRequired:true,volumeAtlasToken:{}},note:{isConnected:true}};
    return typeof zoneCameraReturn==="function"?zoneCameraReturn(anchor,visual,take):null;
   }
   function ready(){
    const binding=miniAnatomy,current=()=>true,verified=true,presentation=binding.presentation,observePaths=false,
      applyAnatomicalPalette=()=>{},refreshSelectedSegmentPresence=()=>{},refreshActivePaths=()=>{};
    `+settle+`status("ready");
   }`+
  ';return {arm,ready,overview(){setCameraScope("overview",true);},zone(anchor){zone={key:anchor};view.dataset.brainLevel="zone";setCameraScope("zone:"+anchor);},child(){selectedDevice={id:"device"};view.dataset.brainLevel="device";},capture:typeof captureMiniZoneCameraPose==="function"?captureMiniZoneCameraPose:()=>null,prepare:typeof prepareMiniZoneCameraArrival==="function"?prepareMiniZoneCameraArrival:()=>null};')(
   embedded,host,view,stage,scene,doc,new Map(),()=>false,()=>{},anchor=>anchor===poseAnchor&&live());
 api.overview();return {host,view,stage,scene,api};
}
function poseJourney(zs,bs,ss,{trusted=true,identity=true,socket=true}={}){
 const doc=poseDoc(),connection=poseEventTarget({connected:true,...(socket?{socket:{readyState:1}}:{})}),
  owner={ownerDocument:doc,parentNode:{isConnected:true},ha:{user:{id:'actor',is_admin:true},connection,panelContract:{mode:'native'}},isConnected:true,seq:7,anchor:poseAnchor,nativeView:null,room:null,offline:false,historyScopeGeneration:0,shadowRoot:{append(node){node.parentNode=this;}},showNativeBrain(...args){calls.push(args);}};
 let live=true;const source=poseRenderer(bs,ss,doc,true,()=>live);source.api.zone(poseAnchor);source.scene.camera={...miniPose};
 const view={captureMiniZoneCameraPose:anchor=>source.api.capture(anchor)};
 const helpers=poseCut(zs,'const PS_RULE_EDITOR_RETURN_MARKERS=','class PilotSuiteAction extends HTMLElement');
 const marks=new Function(helpers+'return {issue:typeof psIssueMiniZoneCamera==="function"?psIssueMiniZoneCamera:()=>null,take:typeof psTakeMiniZoneCamera==="function"?psTakeMiniZoneCamera:()=>null,identity:typeof psMiniZoneCameraIdentity==="function"?psMiniZoneCameraIdentity:()=>null};')();
 const scope={visual_id:poseVisual,visual_instance_id:poseInstance},basis={view,current:()=>live,identity:identity?marks.identity(scope,scope):null};
 const calls=[],fake=tag=>({tag,dataset:{},isConnected:true,hidden:false,open:false,ownerDocument:doc,children:[],append(...items){for(const item of items)item.parentNode=this;this.children.push(...items);},contains(item){return this.children.includes(item);},getClientRects(){return this.hidden?[]:[{}];},setAttribute(){}});
 const start=zs.indexOf('  mountNativeMiniBrain('),head=poseCut(zs,'    const actor=this.ha.user?.id,connection=this.ha.connection;','    let load=0,view=null,feed=null,',start);
 const mini=new Function('document','anchor','seq','view','miniCameraBasis','psIssueMiniZoneCamera',head+';return {details,expand};').call(owner,{createElement:fake},poseAnchor,7,view,basis,marks.issue);
 mini.details.open=true;mini.expand.hidden=false;
 const click=()=>{mini.expand.onclick({isTrusted:trusted});return calls.at(-1);};
 const fullHead=poseCut(zs,'  async showNativeBrain(','    const rulesReturn=psTakeRuleEditorReturn(');
 const take=marker=>{
  const f=new Function('psTakeMiniZoneCamera','return ({'+fullHead+';return typeof pendingMiniCamera==="undefined"?null:pendingMiniCamera;}}).showNativeBrain;')(marks.take);
  return f.call(owner,poseAnchor,null,null,{miniZoneCameraMarker:marker});
 };
 const target=poseRenderer(bs,ss,doc,false,()=>live);target.host.parentNode=owner.shadowRoot;
 const prepare=async(offer,anchor=poseAnchor)=>{
  owner.nativeView='brain';owner.seq=8;
  const drill=poseCut(zs,'      const drill=async (anchor,wanted=null,observing=null,detail=null)=>{','        this.setBrainWorkspaceSelection();');
  const begin=new Function('offer','seq','brain','requestedDrillCurrent','host','let pendingMiniCamera=offer,activeMiniCamera=null;'+drill+';return typeof prepareCamera==="undefined"?null:prepareCamera;'+(drill.includes("        try{")?'}finally{}':'')+'};return drill;').call(owner,offer,8,{prepareMiniZoneCameraArrival:(anchor,p)=>target.api.prepare(anchor,p)},()=>true,target.host);
  return begin(anchor,null,null,null);
 };
 const stage=poseCut(zs,'            selectedAttempted=true;originalTicket.received=true;\n','            brain.showZone(anchor,');
 const publication=(offer,prepareCamera,zone={...scope},data={visual_instance_id:poseInstance,zones:[{anchor:poseAnchor,visual_id:poseVisual}]})=>{
  const originalTicket={received:false,selectionCurrent:()=>live},select=new Function('prepareCamera','cameraOffer','data','zone','anchor','originalTicket','psMiniZoneCameraIdentity',
    'let selectedAttempted=false;'+stage+';return typeof applyCamera==="undefined"?null:applyCamera;');
  const applyCamera=select(prepareCamera,offer,data,zone,poseAnchor,originalTicket,marks.identity);
  const finish=poseCut(zs,'            if(selectedAnatomy)brain.showZoneAnatomy?.(selectedAnatomy,selectedCurrent);\n','            if(detail&&!detail.rule){');
  return {applyCamera,finish:()=>new Function('selectedAnatomy','brain','selectedCurrent','anchor','current','originalTicket','cameraOffer','applyCamera','host',
    finish).call(owner,null,{updateSensors(){}},()=>live,poseAnchor,()=>live,originalTicket,offer,applyCamera,target.host)};
 };
 return {owner,doc,connection,source,target,mini,calls,click,take,prepare,publication,marks,retire:()=>live=false,scope};
}
for(const [zp,bp,sp] of [
 ['custom_components/pilotsuite_single_action/zone.js','custom_components/pilotsuite_single_action/native_brain.js','custom_components/pilotsuite_single_action/shared_brain_scene.js'],
 ['pilotsuite/pilotsuite/web/app-panel/zone-v27.js','pilotsuite/pilotsuite/web/app-panel/brain-v7.js','pilotsuite/pilotsuite/web/app-panel/brain-scene-v5.js']]){
 const [zs,bs,ss]=[zp,bp,sp].map(p=>fs.readFileSync(path.join(poseRoot,p),'utf8'));
 test(zp+' Full return exact stable zone once, no flight, manual overwrite or detached canvas',()=>{
  for(const mode of ['current','flight','transfer','manual','changed','device','detached','visual','foreign','late manual']){
   const doc=poseDoc(),full=poseRenderer(bs,ss,doc,false),mini=poseRenderer(bs,ss,doc,true);
   full.api.zone(poseAnchor);full.scene.camera={...miniPose};mini.api.zone(poseAnchor);
   const before={...mini.scene.camera},take=full.api.arm(poseAnchor,poseVisual);
   if(mode==='flight')full.scene.flight={};
   if(mode==='transfer')full.scene.zoomTransfer={};
   if(mode==='manual')full.scene.manualCameraRevision=1;
   if(mode==='changed')full.scene.camera.yaw++;
   if(mode==='device')full.api.child();
   if(mode==='detached')full.stage.isConnected=false;
   if(mode==='visual')full.scene.anatomyRenderer={};
   const pose=take?.()??null;assert.deepEqual(pose,['current','foreign','late manual'].includes(mode)?miniPose:null,mode);
   assert.equal(take?.()??null,null);
   let calls=0;
   mini.api.arm(mode==='foreign'?'binary_sensor.other':poseAnchor,poseVisual,()=>{calls++;return pose;},true);
   assert.equal(calls,0);assert.deepEqual({...mini.scene.camera},before);
   if(mode==='late manual')mini.scene.manualCameraRevision=1;
   mini.api.ready();mini.api.ready();
   assert.equal(calls,mode==='foreign'||mode==='late manual'?0:1);assert.deepEqual({...mini.scene.camera},mode==='current'?miniPose:before,mode);
  }
 });
 test(zp+' trusted ordinary Mini same-zone camera pose reaches only the independently fresh Full once',async()=>{
  for(const socket of [true,false]){
   const f=poseJourney(zs,bs,ss,{socket}),args=f.click();assert.equal(args.length,4,'existing expand must offer current pose');
   const marker=args[3].miniZoneCameraMarker,offer=await f.take(marker);assert(offer);
   assert.equal(await f.take(marker),null,'one-use marker');assert.deepEqual(offer.pose,miniPose);
   const prep=await f.prepare(offer);assert.equal(typeof prep,'function');
   const p=f.publication(offer,prep);assert.equal(typeof p.applyCamera,'function');
   f.target.api.zone(poseAnchor);p.finish();assert.deepEqual({...f.target.scene.camera},miniPose);
   offer.stop();assert.deepEqual([f.doc.active.size,f.doc.defaultView.active.size,f.connection.active.size],[0,0,0]);
   f.target.scene.camera.yaw=12;p.finish();assert.equal(f.target.scene.camera.yaw,12,'no later override');
  }
 });
 test(zp+' missing, changed, hidden, stale or already used Mini pose never crosses into a later Full',async()=>{
  for(const options of [{trusted:false},{identity:false}]){
   const f=poseJourney(zs,bs,ss,options);assert.deepEqual(f.click(),[poseAnchor]);
  }
  for(const lose of [f=>{f.source.stage.hidden=true;},f=>{f.source.view.parentElement={};},f=>{f.mini.details.parentNode={};},f=>{f.mini.expand.parentNode={};},f=>{f.source.scene.flight={};},
   f=>{f.source.scene.zoomTransfer={};},f=>{f.source.api.child();},f=>f.retire(),f=>{f.doc.hidden=true;}]){
   const f=poseJourney(zs,bs,ss);lose(f);assert.deepEqual(f.click(),[poseAnchor]);
  }
  const sticky=poseJourney(zs,bs,ss);sticky.source.stage.hidden=true;assert.deepEqual(sticky.click(),[poseAnchor]);
  sticky.source.stage.hidden=false;assert.deepEqual(sticky.click(),[poseAnchor],'observed retired Mini surface may not grant pose');
  for(const lose of [f=>{f.owner.ha.user.id='foreign';},f=>{f.owner.ha.connection={connected:true};},f=>{f.connection.socket={readyState:1};},f=>{f.owner.seq++;},f=>{f.owner.parentNode={isConnected:true};},f=>{f.owner.room='other';},f=>{f.doc.hidden=true;}]){
   const f=poseJourney(zs,bs,ss),marker=f.click()[3]?.miniZoneCameraMarker;assert(marker);lose(f);assert.equal(await f.take(marker),null);
  }
  for(const lose of [f=>{f.target.scene.manualCameraRevision=1;},f=>{f.target.scene.camera.yaw=35;},f=>{f.target.scene.flight={};},f=>{f.target.view.hidden=true;}]){
   const f=poseJourney(zs,bs,ss),offer=await f.take(f.click()[3]?.miniZoneCameraMarker),prep=await f.prepare(offer);assert.equal(typeof prep,'function');
   lose(f);assert.equal(f.publication(offer,prep).applyCamera,null);
  }
  for(const wrong of [{visual_id:'registry:'+'c'.repeat(32),visual_instance_id:poseInstance},{visual_id:poseVisual,visual_instance_id:'c'.repeat(64)},{}]){
   const f=poseJourney(zs,bs,ss),offer=await f.take(f.click()[3]?.miniZoneCameraMarker),prep=await f.prepare(offer);
   assert.equal(f.publication(offer,prep,wrong).applyCamera,null);
  }
  for(const signal of [f=>{f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));f.doc.hidden=false;},
    f=>f.connection.dispatchEvent(new Event('disconnected')),f=>f.connection.dispatchEvent(new Event('ready')),f=>f.doc.defaultView.dispatchEvent(new Event('pagehide'))]){
   const f=poseJourney(zs,bs,ss),offer=await f.take(f.click()[3]?.miniZoneCameraMarker);assert(offer);assert(offer.owner.current());
   assert.deepEqual([f.doc.active.size,f.doc.defaultView.active.size,f.connection.active.size],[1,1,2]);
   signal(f);assert(!offer.owner.current());assert.deepEqual([f.doc.active.size,f.doc.defaultView.active.size,f.connection.active.size],[0,0,0]);
   assert.equal(await f.prepare(offer),null);
  }
  assert.match(zs,/finally\{cameraOffer\?\.stop\(\);if\(activeMiniCamera===cameraOffer\)activeMiniCamera=null;\}/);
  const changed=poseJourney(zs,bs,ss),offer=await changed.take(changed.click()[3]?.miniZoneCameraMarker),prep=await changed.prepare(offer),p=changed.publication(offer,prep);
  changed.target.api.zone(poseAnchor);changed.retire();p.finish();assert.notDeepEqual({...changed.target.scene.camera},miniPose);
  const movedPanel=poseJourney(zs,bs,ss),panelOffer=await movedPanel.take(movedPanel.click()[3]?.miniZoneCameraMarker),panelPrep=await movedPanel.prepare(panelOffer),panelApply=movedPanel.publication(panelOffer,panelPrep);
  movedPanel.target.api.zone(poseAnchor);movedPanel.owner.parentNode={isConnected:true};panelApply.finish();assert.notDeepEqual({...movedPanel.target.scene.camera},miniPose);
  const moved=poseJourney(zs,bs,ss),moveOffer=await moved.take(moved.click()[3]?.miniZoneCameraMarker),movePrep=await moved.prepare(moveOffer),move=moved.publication(moveOffer,movePrep);
  moved.target.api.zone(poseAnchor);moved.target.host.parentNode={};move.finish();assert.notDeepEqual({...moved.target.scene.camera},miniPose);
 });
}
