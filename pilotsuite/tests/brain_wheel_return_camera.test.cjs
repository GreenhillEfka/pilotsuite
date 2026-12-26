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
}
