'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path');
for(const [surface,dir,sceneFile,brainFile] of [['Native','../../custom_components/pilotsuite_single_action','shared_brain_scene.js','native_brain.js'],['App','../pilotsuite/web/app-panel','brain-scene-v5.js','brain-v7.js']]){
 const read=name=>fs.readFileSync(path.resolve(__dirname,dir,name),'utf8'),shared=read(sceneFile),brain=read(brainFile),cut=(s,a,b)=>{const start=s.indexOf(a),end=s.indexOf(b,start+1);assert(start>=0&&end>start);return s.slice(start,end);};
 const clamp=new Function(cut(shared,'const brainClamp =','\n')+';return brainClamp;')();
 const install=new Function('stage','brainClamp',cut(shared,'    const stageFocused=','    // Safari can deliver desktop trackpad pinches')+';return {hoveredZone,trackpadZoom};');
 const hoverMethods=new Function('return class {'+cut(shared,'  clearOverviewSurfaceHover(){','  installControls()')+'};')().prototype;
 const zoom=new Function('brainClamp','return ({'+cut(shared,'  zoom(factor) {','  semanticZoom(inward')+'}).zoom;')(clamp);
 const installResume=new Function('pointers','span','let originalScope,pinchStart,startDistance,transitioned,target;'+cut(shared,'    this.resumeGesture = key=>{','    const capture = id')+';return this.resumeGesture;');
 // A connected overview can enter a zone without a selected Atlas binding.
 const retainAtlas=cut(brain,'function brainRetainSelectedAtlas(','\n}')+'\n}';
 const installScope=new Function('scene','stage','requestAnimationFrame','anchor',retainAtlas+
  '\nconst view={...scene.view,isConnected:stage.isConnected,dataset:{brainLevel:"zone"}},zone={key:anchor};'+
  'const selectedDevice=null,miniAnatomy=null,scopedDevices=[],scopedConcrete=new Set();'+
  'let cameraScope="overview",anatomicalArrival=null;const cameraBookmarks=new Map();'+cut(brain,'  function setCameraScope(','  const pulses=new Map();')+';return {setCameraScope,cameraBookmarks};');
 function build({surface=false,dense=false,delayed=false}={}){
  const anchor='binary_sensor.fixture',other='binary_sensor.other',key=dense?'coverage:'+anchor+'|groups':'zone:'+anchor,starting={yaw:57,pitch:9,distance:5,panX:.07,panY:-.04},listeners=new Map();let now=0,active,clicked=0,pending=null;
  const stage={dataset:{cameraSemanticWheel:'true',anatomyUnderlay:'true'},isConnected:true,hidden:false,ownerDocument:{hidden:false,defaultView:{performance:{now:()=>now}}},contains:node=>node===marker||node===stage,getRootNode:()=>({activeElement:active}),getBoundingClientRect:()=>({x:0,y:0,width:400,height:300}),hasAttribute:k=>k==='data-anatomy-anchored',addEventListener:(name,fn)=>listeners.set(name,fn),focus:()=>{active=stage;},classList:{add(){},remove(){}}};
  const marker={dataset:{brainKey:anchor},hidden:surface,style:{left:'120px',top:'80px'},hasAttribute:k=>k==='data-brain-zone-name',getAttribute:()=>null,getBoundingClientRect:()=>({x:100,y:50,width:50,height:50,left:100,right:150,top:50,bottom:100}),focus:()=>{active=marker;},click:()=>{clicked++;if(delayed)pending=()=>api.setCameraScope(key);else api.setCameraScope(key);}};
  const scene={stage,clearOverviewSurfaceHover:hoverMethods.clearOverviewSurfaceHover,queueOverviewSurfaceHover:hoverMethods.queueOverviewSurfaceHover,camera:{...starting},scope:{spatialOverview:true},view:{hidden:false},regions:{contains:node=>node===marker},anatomyRenderer:{},overviewSurfaceMarker:()=>surface?marker:null,lifetime:new AbortController(),cancelFlight(){},draw(){},zoom,semanticZoom:(inward,target)=>{if(!inward||target!==marker)return false;marker.click();return true;},cancelGesture(){this.zoomTransfer=null;},setScope(_letter,reset,_spread,overview,_up,adopt){this.scope={spatialOverview:overview};if(adopt){assert(this.resumeGesture(adopt));}else if(reset){this.cancelGesture();this.camera={...starting};}}};
  installResume.call(scene,new Map(),()=>0);const api=installScope(scene,stage,()=>{},anchor),gesture=install.call(scene,stage,clamp),point={clientX:120,clientY:75};
  const wheel=(factor=.8,at=point)=>{const target=gesture.hoveredZone(at,surface?null:marker);assert.equal(target,marker);gesture.trackpadZoom(factor,target,true);};
  return {scene,stage,marker,starting,api,gesture,point,wheel,advance:ms=>{now+=ms;},move:(x,y)=>listeners.get('pointermove')({clientX:x,clientY:y}),finish:()=>pending?.(),clicks:()=>clicked,back:()=>api.setCameraScope('overview',true),changeScope:()=>{scene.scope={spatialOverview:true};},other};
 }
 test(surface+' actual trusted hovered named and physical mesh wheel preserves pregesture overview pose while selected arrival keeps zoom/pan',()=>{
  for(const dense of [false,true])for(const mesh of [false,true]){const f=build({surface:mesh,dense});f.wheel();assert.equal(f.scene.camera.distance,4);f.advance(100);f.wheel();assert.equal(f.clicks(),1);assert.equal(f.scene.camera.distance,3.2);assert.notEqual(f.scene.camera.panX,f.starting.panX);assert.equal(f.scene.zoomTransfer,null);f.back();assert.deepEqual(f.scene.camera,f.starting);}
 });
 test(surface+' pause or physical pointer movement starts a new exact hover gesture and returns only its preceding pose',()=>{
  for(const move of [false,true]){const f=build();f.wheel();const newer={...f.scene.camera};if(move)f.move(140,90);else f.advance(400);f.wheel(.8,move?{clientX:140,clientY:90}:f.point);assert.equal(f.clicks(),1);f.back();assert.deepEqual(f.scene.camera,newer);}
 });
 test(surface+' ordinary direct click, keyboard/pinch transfer and mismatched or stale scope retain previous behavior',()=>{
  const direct=build();direct.scene.zoom(.8);const before={...direct.scene.camera};direct.marker.click();direct.back();assert.deepEqual(direct.scene.camera,before);
  const pinch=build();pinch.gesture.trackpadZoom(.64,pinch.marker,false);assert.equal(pinch.clicks(),1);pinch.back();assert.equal(pinch.scene.camera.distance,3.2);
  for(const stale of [false,true]){const f=build({delayed:true});f.wheel();f.wheel();assert.equal(f.clicks(),1);if(stale){f.changeScope();f.finish();}else f.api.setCameraScope('zone:'+f.other);f.back();assert.equal(f.scene.camera.distance,3.2);}
 });

 // Shared renderer source proof only: the Full device view and the selected
 // Mini *zone* when its existing owner offers onSensorDetail. The stock-direct
 // Mini instead lands on the Zone card; its callback-free renderer does not
 // launch a chart. No deep Mini focus, real browser or Recorder claim here.
 // Use the real viewport gate rather than granting embedded devices a flag.
 const viewportSetup=cut(brain,"if(!embedded)stage.dataset.brainPrimaryViewport='';","stage.setAttribute('aria-label'")+
  cut(brain,"    stage.toggleAttribute('data-brain-mini-viewport'","    configurationLinks=[];");
 const miniOwner=read(surface==='Native'?'zone.js':'zone-v27.js');
 const existingMini=miniOwner.slice(miniOwner.indexOf('view=ui.mountNativeBrain(body,[{anchor,name:this.workspaceZoneMenuName(scope.zone)}],{'));
 assert(existingMini.startsWith('view=ui.mountNativeBrain')&&existingMini.indexOf('embedded:true,observePaths:canReadPaths')>=0&&existingMini.indexOf('embedded:true,observePaths:canReadPaths')<existingMini.indexOf('const exactMediaView'));
 assert(existingMini.indexOf('onSensorDetail:(id,row,host,options)=>current()&&id===anchor?')>=0&&
  existingMini.indexOf('onSensorDetail:(id,row,host,options)=>current()&&id===anchor?')<existingMini.indexOf('const exactMediaView'));
 // The direct stock Mini has no chart owner; the separately existing direct
 // Zone-card control/journey is intentionally not replaced by this fixture.
 const stock=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/stock-brain.js'),'utf8'),
  directMini=cut(stock,"const mounted=module.mountNativeBrain(surface,[{anchor:selectedAnchor,name:memberName(selectedAnchor)}],{","      rendererView=surface.firstElementChild;");
 assert(directMini.includes("embedded:true,stockOriginalOnly:true,inlineEntityDetailsMode:'stock-direct-mini'")&&!directMini.includes('onSensorDetail:')&&directMini.includes('else if(sensors.some(row=>row.entity===entity)&&current())onFocusDevices(anchor,entity);'));
 const perspective=new Function(cut(shared,'function brainPerspective(','// The named overview renderer')+';return brainPerspective;')();
 const fly=new Function('brainClamp','brainPerspective','return ({'+cut(shared,'  flyTo(key=null,','  rotate(yaw, pitch)')+'}).flyTo;')(clamp,perspective);
 const sensorJourney=new Function('fly','embedded','binary','level','callback',
  'const start={yaw:27,pitch:14,distance:5.5,panX:.07,panY:-.04},item={entity:binary?"binary_sensor.fixture":"sensor.fixture",unit:binary?null:"°C"},node={key:item.entity,quick:item};'+
  'let quickOwner=null,quickPinned=false,dismissedQuickOwner=null,previews=0,focuses=0,admitted=true,metadata=true;'+
  'const flags=new Set(),view={hidden:false,dataset:{brainLevel:level}};'+
  'const stage={dataset:{},toggleAttribute(key,enabled){if(enabled)flags.add(key);else flags.delete(key);},hasAttribute:key=>flags.has(key)||key==="data-brain-primary-viewport"&&Object.hasOwn(stage.dataset,"brainPrimaryViewport"),isConnected:true,hidden:false,ownerDocument:{hidden:false,defaultView:{matchMedia:()=>({matches:true})}}};'+viewportSetup+
  'const m={dataset:{brainKey:item.entity},isConnected:true,hidden:false,focus(){focuses++;}},regions={contains:owner=>owner===m};'+
  'const scene={stage,view,regions,scope:{spatialOverview:false},camera:{...start},manualCameraRevision:0,cancelFlight(){},draw(){},flyTo:fly};'+
  'scene.lastProjection={scope:scene.scope,width:400,height:300,focal:280,nodes:[{button:m,world:[.4,.15,.1]}]};'+
  'const anchor="binary_sensor.fixture",cameraScope=level==="zone"?"zone:"+anchor:"device:"+anchor+"|fixture",cameraBookmarks=new Map(),latestStates={state:"fixture"},scope={activeElement:null},quickHistory={contains:()=>false};'+
  'const hitAuthorized=()=>admitted,hitVisible=owner=>owner===m&&m.isConnected&&!m.hidden,quickMetadataCurrent=()=>metadata;'+
  'const previewSensor=(selected,owner,pin)=>{if(selected!==item||owner!==m||pin!==true)throw Error("wrong preview");previews++;quickOwner=owner;quickPinned=pin;};'+
  'const closeQuick=()=>{quickOwner=null;quickPinned=false;},focusMapOrList=()=>{},closePinned={};'+
  'const onSensorDetail=callback?()=>{}:undefined,psBinaryHistoryKind=()=>metadata,binaryHistoryPins=new Map();'+
  cut(brain,'  let clickFocus=null;','  function refreshQuickMode(item)')+
  cut(brain,"      if(typeof onSensorDetail==='function'&&/^binary_sensor\\.",'      // Preserve the existing climate preview.')+
  'return {start,scene,m,cameraScope,bookmarks:cameraBookmarks,open:binary?binaryHistoryPins.get(m)?.open:m.brainZoom,close:closePinned.onclick,lose(){admitted=false;},invalidateMetadata(){metadata=false;},counts:()=>({previews,focuses})};');
 test(surface+' numeric and binary semantic chart focus in Full and callback-supported selected Mini zone returns all five fields',()=>{
  for(const [embedded,level] of [[false,'device'],[true,'zone']])for(const binary of [false,true]){
   const f=sensorJourney(fly,embedded,binary,level,true);f.open();
   assert.equal(f.scene.stage.hasAttribute('data-brain-mini-viewport'),embedded);
   assert.equal(f.scene.stage.hasAttribute('data-brain-primary-viewport'),!embedded);
   assert.notDeepEqual(f.scene.camera,f.start,'deliberate exact sensor zoom must focus '+level+'/'+binary);
   assert.deepEqual([f.scene.camera.yaw,f.scene.camera.pitch],[f.start.yaw,f.start.pitch]);
   assert.deepEqual(f.bookmarks.get(f.cameraScope),f.start,'actual guarded bookmark '+level+'/'+binary);
   f.open();assert.equal(f.counts().previews,1,'same pinned chart does not read or open twice');
   f.close();assert.deepEqual(f.scene.camera,f.start,'exact explicit X return '+embedded+'/'+binary);
   assert.equal(f.bookmarks.size,0);assert.equal(f.counts().focuses,1);
  }
 });
 test(surface+' semantic chart focus cannot move a denied owner or overwrite later deliberate camera movement',()=>{
  for(const binary of [false,true]){
   const denied=sensorJourney(fly,false,binary,'device',true);denied.lose();denied.open();assert.deepEqual(denied.scene.camera,denied.start);assert.equal(denied.bookmarks.size,0);
   const unavailable=sensorJourney(fly,false,binary,'device',true);unavailable.invalidateMetadata();unavailable.open();assert.deepEqual(unavailable.scene.camera,unavailable.start);assert.equal(unavailable.bookmarks.size,0);
   const moved=sensorJourney(fly,false,binary,'device',true);moved.open();assert(moved.bookmarks.has(moved.cameraScope));
   moved.scene.manualCameraRevision++;const manual={...moved.scene.camera,yaw:93,panY:.11};
   moved.scene.camera=manual;moved.close();assert.deepEqual(moved.scene.camera,manual);assert.equal(moved.bookmarks.size,0);
   const stale=sensorJourney(fly,false,binary,'device',true);stale.open();stale.scene.scope={spatialOverview:false};
   const next={...stale.scene.camera,pitch:22};stale.scene.camera=next;stale.close();assert.deepEqual(stale.scene.camera,next);assert.equal(stale.bookmarks.size,0);
  }
 });

 test(surface+' deep Mini and callback-free current stock Mini cannot manufacture a chart camera grant',()=>{
  for(const binary of [false,true]){
   const deep=sensorJourney(fly,true,binary,'device',true);
   assert(!deep.scene.stage.hasAttribute('data-brain-mini-viewport')&&!deep.scene.stage.hasAttribute('data-brain-primary-viewport'));
   deep.open();assert.deepEqual(deep.scene.camera,deep.start);assert.equal(deep.bookmarks.size,0);
   deep.close();assert.deepEqual(deep.scene.camera,deep.start);
   const stock=sensorJourney(fly,true,binary,'zone',false);
   assert(stock.scene.stage.hasAttribute('data-brain-mini-viewport'));
   assert.equal(stock.open,undefined);assert.deepEqual(stock.scene.camera,stock.start);assert.equal(stock.counts().previews,0);
  }
 });

}
