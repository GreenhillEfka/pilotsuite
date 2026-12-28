'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const base=path.resolve(__dirname,'../..');
const cut=(s,a,b,start=0)=>{const i=s.indexOf(a,start),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);};
class N{
 constructor(tag,doc,label=''){this.tag=tag;this.ownerDocument=doc;this.textContent=label;this.children=[];this.parentElement=null;this.attrs={};this.dataset={};this.hidden=false;this.disabled=false;this.focused=false;}
 remove(){if(this.parentElement){this.parentElement.children=this.parentElement.children.filter(n=>n!==this);this.parentElement=null;}}
 querySelector(tag){return this.children.find(n=>n.tag===tag)??this.children.map(n=>n.querySelector(tag)).find(Boolean)??null;}
 canPlayType(){return '';}
 get isConnected(){return this.tag==='host'||!!this.parentElement?.isConnected;}
 append(...nodes){for(const node of nodes){node.parentElement=this;this.children.push(node);}}
 prepend(node){node.parentElement=this;this.children.unshift(node);}
 replaceChildren(){for(const n of this.children)n.parentElement=null;this.children=[];}
 contains(n){return n===this||this.children.some(child=>child.contains(n));}
 setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k]??null;}
 getRootNode(){let n=this;while(n.parentElement)n=n.parentElement;return n;}
 getClientRects(){return this.isConnected&&!this.hidden?[{width:44,height:22}]:[];}
 focus(){this.focused=true;}scrollIntoView(){}
 querySelectorAll(q){return this.children.flatMap(n=>[(q==='[data-brain-sensor-history-launch]'&&n.dataset.brainSensorHistoryLaunch)?n:null,...n.querySelectorAll(q)].filter(Boolean));}
}
const anchor='binary_sensor.fixture_zone',entity='sensor.temp',deviceId='a'.repeat(32);
const zonePose={yaw:57,pitch:9,distance:5,panX:.07,panY:-.04},devicePose={yaw:92,pitch:-18,distance:3.2,panX:.12,panY:-.08};
for(const [surface,file,cameraFile] of [
 ['Native','custom_components/pilotsuite_single_action/native_brain.js','custom_components/pilotsuite_single_action/zone_camera_detail.js'],
 ['App','pilotsuite/pilotsuite/web/app-panel/brain-v7.js','pilotsuite/pilotsuite/web/app-panel/zone-camera-detail-v1.js']
]){
 const s=fs.readFileSync(path.join(base,file),'utf8'),camera=cut(s,'  function setCameraScope(','  const pulses=new Map();'),retain=cut(s,'function brainRetainSelectedAtlas(','// Read-only entry into the already verified completed run');
 const selected=cut(s,'  function showSensor(item,fromIndex=false,historyLaunch=null){','  function mountPager(');
 const matches=cut(s,'export function brainSelectedAnatomyMatches(','function brainCurrentPathPairs(').replace('export function','function');
 const restoreAtlas=cut(s,'  function restoreMiniAnatomy(','  const denseScopeCurrentForInventory=');
 const witness=s.includes('  function captureDeviceSensorReturn(')?cut(s,'  function captureDeviceSensorReturn(','  function showSensor('):'';
 const button=cut(s,'  const button=(container,label,action)=>','  const zoneColors='),crumb=cut(s,'  const crumb=(level,label,action,key=null)=>','  const quickHistory=');
 const zoneTail=cut(s,'    selected=null;selectedSensor=null;selectedDevice=null;if(!preservePage)', '  }\n  const verifiedStep=');
 const keyLine=cut(s,"    const key=coverageMode?'coverage:'", '    restoreMiniAnatomy();');
 const resetToken=cut(s,'  function reset(){','    syncSymbolicAssignment();');
 // Execute the real existing camera module as ESM bytes in the inert source
 // test. Only its local import address is substituted, not its functions.
 const cameraModule=fs.readFileSync(path.join(base,cameraFile),'utf8'),moduleUrl='data:text/javascript;base64,'+Buffer.from(cameraModule).toString('base64');
 const cameraCode=cut(s,'  function clearCameras(){','  let deepMediaSiblings=null;').replace("import('./zone-camera-detail-v1.js')",'import('+JSON.stringify(moduleUrl)+')');
 const cameraBranch=cut(s,"      const cameraLimit=!embedded&&inlineEntityDetailsMode==='stock-direct'&&!cameraAdapter?16:4;",'\n\n      const switchable=');
 const settle=async predicate=>{for(let i=0;i<32&&!predicate();i++)await new Promise(resolve=>setImmediate(resolve));assert(predicate(),'inert existing camera cycle must settle');};
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const hiddenHandler=cut(s,'  const clearOnHidden=()=>{',"  doc.addEventListener('visibilitychange',clearOnHidden);");
 const make=new Function('env','assert',retain+matches+[
 'const {scene,stage,view,host,doc,list,index,detail,title,instructions,activeLane,elem,device,embedded,crumbs,regions,mapActions,controls,scopedCameras,cameraAdapter,latestStates}=env;let {zone,sensors,rules,scopedDevices,scopedConcrete}=env;const deepCameras=new Map(),cameraOriginalNotice=false,memberName=()=>null,renewSelectedDeviceAnatomy=env.renewSelectedDeviceAnatomy,inlineEntityDetailsMode=env.directReturn?"stock-direct":null,overviewAnatomy=env.overview,observePaths=false;',
 'let cameraScope="zone:"+zone.key,anatomicalArrival=null,deviceSensorReturn=null,miniAnatomy=env.binding,selected=null,selectedSensor=null,selectedDevice=null,deviceOpenedFromList=false,denseMode=null,denseProjection=null,denseWithdrawn=false,mapFailed=false,page=0,sensorPage=0,lightPage=0,currentNodes=[],links=null;',
 'const cameraBookmarks=new Map(),zoneSwatch=()=>null,focusMapOrList=()=>env.fallback++,refreshSearch=()=>{},onOriginalEntity=null,clearSceneSearchCard=()=>{},showOverview=()=>{},onSensorDetail=(key,item,slot,options)=>env.loads.push([key,item.entity,options?.historyLaunch??null]);',
 'const selectionScopeCurrent=key=>env.owner&&key===env.originalZone.key,denseScopeCurrent=()=>selectionScopeCurrent(zone.key)&&env.coverage,hitAuthorized=()=>env.owner&&!doc.hidden&&!stage.hidden,hitVisible=pin=>pin.isConnected&&!pin.hidden,restoreHitFocus=pin=>{pin.focus();env.focused=pin;};',
 'const noop=()=>{},retireSymbolicAssignment=noop,nativeQuickPeek=false,quickPinned=false,quickOwner=null,closeQuick=noop,presenceArrival={clear:noop},withdrawDenseCoverage=noop,finishDeviceListFocus=noop,closeHitChoice=noop,clearPassiveTimers=noop,clearConfiguredNextTime=noop,closeAssistant=noop,cancelSearchFlight=noop,resetActivePaths=noop,highlight=noop,updateCountdowns=noop,applyAnatomicalPalette=noop,refreshSelectedSegmentPresence=noop,refreshActivePaths=noop;',
 hiddenHandler,
 camera,button,crumb,witness,selected,cameraCode,restoreAtlas,
 resetToken+'clearCameras();controls.replaceChildren();crumbs.replaceChildren();list.replaceChildren();regions.replaceChildren();mapActions.replaceChildren();if(selectedSensor){view.dataset.brainLevel="sensor";stage.hidden=true;'+
 'const keepAtlas=brainRetainSelectedAtlas({binding:miniAnatomy,scene,stage,anchor:zone.key,level:"sensor",scope:cameraScope,device:selectedDevice,devices:scopedDevices,concrete:scopedConcrete});assert(!keepAtlas);scene.setAnatomicalSurface(false);delete stage.dataset.anatomyMini;} }',
 'const returnToDeviceZone=()=>{},changeDenseMode=()=>{};',
 'const drawLevel=(focus,deferCameraPreview=false)=>{reset();view.dataset.brainLevel=selected?"rule":selectedDevice?"device":"zone";stage.hidden=false;const coverageMode=null,goUp=null;'+keyLine+
 'if(selectedDevice){'+cameraBranch+'const pin=elem("button","");pin.dataset.brainKey=env.sensor.entity;pin.hidden=env.hidePin;regions.append(pin);const launch=elem("button","");launch.dataset.brainSensorHistoryLaunch=env.sensor.entity;list.append(launch);env.currentPin=pin;env.currentLaunch=launch;}};',
 'function showZone(anchor,inventory,assigned,focus,preservePage){assert.equal(anchor,zone.key);'+zoneTail+'}',
 'function showRule(rule){selected=rule;selectedSensor=null;selectedDevice=null;drawLevel(true);}',
 'return {device(){selectedDevice=device;deviceOpenedFromList=true;drawLevel(false);},rule(rule){showRule(rule);},showSensor,selected:()=>({rule:selected?.entity??null,device:selectedDevice?.id??null,sensor:selectedSensor?.entity??null}),cameraScope:()=>cameraScope,bookmarks:cameraBookmarks,hide(){doc.hidden=true;clearOnHidden();},replaceSensor(row){sensors=[row];},replaceDevice(row){scopedDevices=[row];},foreignZone(){zone={...zone,key:"binary_sensor.foreign"};},duplicateDevice(){scopedDevices.push({...device});},duplicateSensor(){sensors.push({...env.sensor});},withdraw(){denseWithdrawn=true;}};'
 ].join('\n'));
 function fixture(embedded,{physical=true,owner=true,coverage=true,hidePin=false,mixedCamera=false,directReturn=null}={}){
  const device={id:physical?deviceId:'sensor.temp',name:'Fixture device',entities:[entity,'switch.fixture',...(mixedCamera?['camera.fixture']:[])]},sensor={entity,name:'Fixture temperature',unit:'°C'},rule={entity:'automation.fixture',name:'Fixture rule'};
  const doc={hidden:false,visibilityState:'visible',defaultView:{URL:{createObjectURL(){throw Error('No image bytes in inert source test');},revokeObjectURL(){}}},createElement(tag){return new N(tag,this);}},host=new N('host',doc),view=new N('view',doc),stage=new N('stage',doc);view.dataset.brainLevel='zone';stage.dataset.anatomyMini='true';stage.dataset.anatomyUnderlay='true';host.append(view);view.append(stage);
  const elem=(tag,kind,text)=>new N(tag,doc,text);
  const renderer={geometryMode:'brain-volume-r48-v1'},scene={view,stage,camera:{...zonePose},scope:{spatialOverview:false},anatomyMini:true,anatomyRenderer:renderer,manualCameraRevision:0,cancelFlight(){},cancelGesture(){},
   setScope(_letter,reset,_spread,overview){this.scope={spatialOverview:overview};if(reset)this.camera={yaw:0,pitch:0,distance:5,panX:0,panY:0};},setSemanticGraph(){}};
  const zone={key:anchor,label:'Fixture zone'};
  const env={owner,coverage,scene,host,stage,view,doc,zone,originalZone:zone,sensor,sensors:[sensor],rules:[rule],scopedDevices:[device],scopedConcrete:new Set(device.entities),device,embedded,hidePin,
   crumbs:elem('nav'),list:elem('list'),regions:elem('regions'),mapActions:elem('section'),controls:elem('div'),index:{open:false},detail:elem('div'),title:elem('h2'),instructions:elem('p'),activeLane:elem('div'),elem,binding:{anchor,presentation:{volumeAtlasRequired:true,selectedVisualId:'registry:'+'b'.repeat(32)},renderer,result:'ready',current:()=>true},loads:[],fallback:0};
  // The actual renderer callbacks above execute unchanged; this boundary
  // models only disposal and asynchronous ready/fallback, never actual GL.
  env.directReturn=directReturn;env.oldRenderer=renderer;env.geometryLoads=[];env.renewals=[];
  scene.setAnatomicalSurface=function(enabled,status,presentation){
   if(!enabled){if(this.anatomyRenderer)this.anatomyRenderer.destroyed=true;this.anatomyRenderer=null;this.anatomyMini=false;delete stage.dataset.anatomyUnderlay;return;}
   this.anatomyMini=true;env.geometryLoads.push({status,presentation,group:this.selectedInteriorGroup});status('loading');
  };
  env.finishGeometry=()=>{
   const load=env.geometryLoads.at(-1),fresh={geometryMode:'brain-volume-r48-v1'};
   assert(load);scene.anatomyRenderer=fresh;stage.dataset.anatomyUnderlay='true';load.status('ready');return fresh;
  };
  if(directReturn){
   const id='registry:'+'b'.repeat(32),color='#66b0f3',record=Object.freeze({meshRevision:'fixture-R48',assignments:Object.freeze([Object.freeze([id,3])])});
   const plan=directReturn==='declined'?null:Object.freeze({anchor,visualId:id,members:Object.freeze([...device.entities].sort()),
    groups:Object.freeze([Object.freeze({id:device.id,entities:Object.freeze([...device.entities].sort())})]),ungrouped:Object.freeze([])});
   const old=Object.freeze({record,selectedVisualId:id,selectedColor:color,source:'browser-session',revision:null,volumeAtlasRequired:true,
    volumeAtlasToken:Object.freeze({old:true}),selectedInteriorPlan:plan});
   env.binding.presentation=env.oldPresentation=old;
   env.overview={record,visualIds:[id],palette:[[anchor,color]],presenceSlots:[[anchor,3]],source:old.source,revision:null,overviewCurrent:()=>env.owner&&env.coverage};
   env.renewSelectedDeviceAnatomy=(request,current)=>{
    env.renewals.push({request,current});assert(Object.isFrozen(request)&&Object.isFrozen(request.members));assert.equal(request.anchor,anchor);
    assert.equal(request.device,deviceId);assert.equal(request.entity,entity);assert.equal(request.unit,'°C');assert.deepEqual(request.members,[...device.entities].sort());
    assert(current());if(directReturn==='unavailable')return null;
    const presentation=Object.freeze({...old,volumeAtlasToken:directReturn==='same-token'?old.volumeAtlasToken:Object.freeze({new:true}),
     ...(directReturn==='foreign-visual'?{selectedVisualId:'registry:'+'c'.repeat(32)}:{}) ,
     ...(directReturn==='foreign-record'?{record:Object.freeze({...record})}:{}),
     ...(directReturn==='foreign-plan'?{selectedInteriorPlan:Object.freeze({...plan,ungrouped:Object.freeze(['sensor.foreign'])})}:{})});
    return Object.freeze({presentation,current:()=>env.owner&&current()});
   };
  }
  view.append(env.crumbs,env.list,env.regions,env.mapActions,env.detail,env.controls);
  const cameraEntity='camera.fixture',accesses=[],snapshots=[];let finishFirst=null;
  env.scopedCameras=mixedCamera?[cameraEntity]:[];env.latestStates={[cameraEntity]:{entity_id:cameraEntity,state:'idle',attributes:{}}};
  env.cameraAdapter=mixedCamera?{current:(a,e)=>env.owner&&a===anchor&&e===cameraEntity,
    access:(a,e)=>{accesses.push([a,e]);return Promise.resolve({anchor:a,entity:e,authorized:true,revision:'fixture-revision',canStream:false});},
    snapshot:request=>{snapshots.push(request);return snapshots.length===1?new Promise(resolve=>{finishFirst=resolve;}):Promise.resolve(null);},
    stream(){assert.fail('sensor history return must not stream');}}:null;
  env.accesses=accesses;env.snapshots=snapshots;env.finishFirst=()=>{assert(finishFirst);finishFirst(null);};
  const api=make(env,assert);api.device();scene.camera={...devicePose};
  const launch={opaque:true};const open=(fromIndex=true)=>api.showSensor(sensor,fromIndex,launch);
  const parent=()=>env.crumbs.children.find(n=>n.dataset.brainDeviceSensorReturn!==undefined);
  return {...env,api,env,open,parent,rule,click(node,trusted=true){node.onclick({isTrusted:trusted});}};
 }
 for(const embedded of [false,true]){
  const mode=surface+' '+(embedded?'Mini':'Full');
  test(mode+' exact device history parent restores same pose/member and existing focus without another history launch',()=>{
   for(const fromIndex of [true,false]){
    const f=fixture(embedded);f.open(fromIndex);assert.equal(f.loads.length,1);assert.deepEqual(f.scene.camera,devicePose);
    const parent=f.parent();assert(parent,'current physical device must have its own parent crumb');assert.equal(parent.textContent,f.device.name);assert.equal(parent.getAttribute('aria-label'),'Zur Gerätekarte: '+f.device.name);
    f.click(parent,false);assert.equal(f.api.selected().sensor,entity);
    f.scene.camera={...devicePose,yaw:110}; // passive drift while hidden, not a new manual gesture
    f.click(parent);assert.deepEqual(f.api.selected(),{rule:null,device:deviceId,sensor:null});
    assert.equal(f.api.cameraScope(),'device:'+anchor+'|'+deviceId);assert.deepEqual(f.scene.camera,devicePose);assert.equal(f.loads.length,1);
    assert(fromIndex?f.env.currentLaunch.focused:f.env.currentPin.focused);assert.equal(f.env.fallback,0);
    assert(!f.scene.anatomyRenderer,'do not resurrect disposed atlas');assert(f.mapActions.children.some(n=>/symbolische Karte/.test(n.textContent)),'truthful non-atlas return');
    f.click(parent);assert.equal(f.loads.length,1);assert.deepEqual(f.api.selected(),{rule:null,device:deviceId,sensor:null});
   }
   const f=fixture(embedded,{hidePin:true});f.open(false);f.click(f.parent());assert(f.env.currentLaunch.focused,'hidden marker falls back to exact named sensor');
  });
  test(mode+' return crumb denies stale, duplicate, hidden, ownerless and foreign physical contexts',()=>{
   for(const kind of ['owner','coverage','foreign-zone','foreign-host','foreign-stage','foreign-crumb','foreign-document','hidden','hidden-observed','view-hidden','crumb-hidden','manual','duplicate-device','duplicate-sensor','member-change','unit-change','device-replacement','sensor-replacement','withdrawn']){
    const f=fixture(embedded);f.open();const parent=f.parent();assert(parent,kind);
    if(kind==='owner')f.env.owner=false;if(kind==='coverage')f.env.coverage=false;if(kind==='foreign-zone')f.api.foreignZone();
    if(kind==='foreign-host')new N('host',f.doc).append(f.view);if(kind==='foreign-stage')new N('host',f.doc).append(f.stage);if(kind==='foreign-crumb')f.view.append(parent);if(kind==='foreign-document')parent.ownerDocument={};
    if(kind==='hidden')f.doc.hidden=true;if(kind==='hidden-observed'){f.api.hide();assert(parent.disabled);f.doc.hidden=false;}if(kind==='view-hidden')f.view.hidden=true;if(kind==='crumb-hidden')parent.hidden=true;
    if(kind==='manual')f.scene.manualCameraRevision++;if(kind==='duplicate-device')f.api.duplicateDevice();if(kind==='duplicate-sensor')f.api.duplicateSensor();
    if(kind==='member-change')f.device.entities[0]='sensor.other';if(kind==='unit-change')f.sensor.unit='°F';if(kind==='device-replacement')f.api.replaceDevice({...f.device});if(kind==='sensor-replacement')f.api.replaceSensor({...f.sensor});if(kind==='withdrawn')f.api.withdraw();
    f.click(parent);assert.equal(f.api.selected().sensor,entity,kind);assert.equal(f.loads.length,1);assert.equal(f.env.fallback,0);
    f.env.owner=true;f.env.coverage=true;f.doc.hidden=false;parent.hidden=false;f.click(parent);assert.equal(f.api.selected().sensor,entity,'observed stale reason cannot revive: '+kind);
   }
   for(const options of [{physical:false},{owner:false},{coverage:false}]){
    const f=fixture(embedded,options);f.open();assert(!f.parent(),'no unadmitted device parent');
   }
   const zone=fixture(embedded);zone.open();zone.click(zone.crumbs.children.find(n=>n.textContent==='Fixture zone'));assert.equal(zone.api.selected().device,null);assert.deepEqual(zone.scene.camera,zonePose);
   const rule=fixture(embedded);rule.api.rule(rule.rule);rule.open();assert(!rule.parent());assert(rule.crumbs.children.some(n=>n.textContent===rule.rule.name));
  });
 }
 for(const embedded of [false,true])test(surface+' '+(embedded?'Mini':'Full')+' mixed physical device return retires old camera without an automatic new access or snapshot',async()=>{
  const f=fixture(embedded,{mixedCamera:true});
  // Normal deliberate device entry preserves the original automatic still.
  await settle(()=>f.env.snapshots.length===1);
  assert.deepEqual(f.env.accesses,[[anchor,'camera.fixture']]);const old=f.env.snapshots[0];assert(!old.signal.aborted);
  const find=(node,label)=>node.tag==='button'&&node.textContent===label?node:node.children.map(n=>find(n,label)).find(Boolean);
  const oldReopen=find(f.env.controls,'Standbild erneut öffnen');assert(oldReopen);
  f.open();assert.equal(f.loads.length,1);assert(old.signal.aborted);
  const parent=f.parent();assert(parent);f.click(parent);assert.deepEqual(f.api.selected(),{rule:null,device:deviceId,sensor:null});
  await tick();await tick();await tick();
  assert.deepEqual([f.env.accesses.length,f.env.snapshots.length],[1,1],'return alone must not request camera access or snapshot');
  const reopen=find(f.env.controls,'Standbild erneut öffnen');assert(reopen&&reopen.isConnected&&!reopen.hidden&&!reopen.disabled&&reopen!==oldReopen);
  f.env.finishFirst();await tick();await tick();assert.deepEqual(f.env.accesses,[[anchor,'camera.fixture']]);assert.equal(f.env.snapshots.length,1);
  f.click(oldReopen);await tick();assert.equal(f.env.accesses.length,1,'detached old camera button cannot reopen');
  f.click(reopen);await settle(()=>f.env.snapshots.length===2);
  assert.deepEqual(f.env.accesses,[[anchor,'camera.fixture'],[anchor,'camera.fixture']]);assert.notEqual(f.env.snapshots[1].signal,old.signal);
  assert.equal(f.env.snapshots[1].signal.aborted,false);assert.equal(f.loads.length,1);assert.deepEqual(f.scene.camera,devicePose);
  f.click(parent);await tick();assert.equal(f.env.snapshots.length,2,'consumed return cannot repeat camera request');
  // Existing access authority is still required by the explicit button.
  const deny=fixture(embedded,{mixedCamera:true});await settle(()=>deny.env.snapshots.length===1);deny.open();deny.click(deny.parent());await tick();await tick();
  const denied=find(deny.env.controls,'Standbild erneut öffnen');assert(denied&&!denied.hidden);deny.env.owner=false;deny.click(denied);await tick();await tick();assert.equal(deny.env.accesses.length,1);assert.equal(deny.env.snapshots.length,1);
  deny.env.finishFirst();
 });

 for(const [name,mode] of [['ordinary','valid'],['declined sparse','declined']])test(surface+' direct Full '+name+' physical device return rebinds one fresh exact selected atlas and keeps the deliberate five-field pose',()=>{
  const f=fixture(false,{directReturn:mode});f.open(false);
  assert(f.env.oldRenderer.destroyed,'old selected mesh must actually be disposed at fixture boundary');
  const parent=f.parent();assert(parent);f.click(parent,false);assert.equal(f.env.renewals.length,0);
  f.click(parent);assert.deepEqual(f.api.selected(),{rule:null,device:deviceId,sensor:null});
  assert.equal(f.env.renewals.length,1);assert.equal(f.env.geometryLoads.length,1);
  const load=f.env.geometryLoads[0];assert.notEqual(load.presentation.volumeAtlasToken,f.env.oldPresentation.volumeAtlasToken);
  assert.equal(load.presentation.record,f.env.oldPresentation.record);
  assert.deepEqual(load.presentation.selectedInteriorPlan,f.env.oldPresentation.selectedInteriorPlan);
  assert.deepEqual(load.group,{id:deviceId,entities:f.device.entities});
  assert.deepEqual(f.scene.camera,devicePose);assert.equal(f.loads.length,1);
  assert(f.mapActions.children.some(n=>/symbolische Karte/.test(n.textContent)));
  const renderer=f.env.finishGeometry();assert.notEqual(renderer,f.env.oldRenderer);assert.equal(renderer.destroyed,undefined);assert.equal(f.scene.anatomyRenderer,renderer);
  assert(f.mapActions.children.some(n=>/Dieselbe anatomische Zone/.test(n.textContent)));
  assert.deepEqual(f.scene.camera,devicePose);assert(f.env.renewals[0].current());assert(f.env.currentPin.focused);
  f.scene.manualCameraRevision++;f.scene.camera={...devicePose,yaw:121};assert(f.env.renewals[0].current(),'ordinary camera movement after ready remains local');
  f.click(parent);assert.equal(f.env.renewals.length,1);assert.equal(f.loads.length,1);
 });
 test(surface+' direct Full selected device return denies foreign, stale or missing renewed geometry and never retries',()=>{
  for(const kind of ['foreign-visual','foreign-plan','same-token','foreign-record','unavailable']){
   const f=fixture(false,{directReturn:kind});f.open();f.click(f.parent());
   assert.equal(f.env.renewals.length,1,kind);assert.equal(f.env.geometryLoads.length,0,kind);
   assert.equal(f.scene.anatomyRenderer,null);assert.deepEqual(f.scene.camera,devicePose);assert(f.mapActions.children.some(n=>/symbolische Karte/.test(n.textContent)));
  }
  for(const kind of ['manual','owner','foreign-host','foreign-stage','hidden','scope']){
   const f=fixture(false,{directReturn:'valid'});f.open();f.click(f.parent());assert.equal(f.env.geometryLoads.length,1);
   if(kind==='manual'){f.scene.manualCameraRevision++;f.scene.camera={...devicePose,yaw:123};}
   if(kind==='owner')f.env.owner=false;if(kind==='foreign-host')new N('host',f.doc).append(f.view);
   if(kind==='foreign-stage')new N('host',f.doc).append(f.stage);
   if(kind==='hidden')f.doc.hidden=true;
   if(kind==='scope')f.scene.scope={spatialOverview:false};
   const pose={...f.scene.camera},renderer=f.env.finishGeometry();assert.equal(renderer.destroyed,true,kind);assert.equal(f.scene.anatomyRenderer,null,kind);
   f.env.owner=true;f.doc.hidden=false;f.host.append(f.view);f.view.append(f.stage);
   assert.equal(f.env.renewals[0].current(),false,'observed loss sticky '+kind);assert.deepEqual(f.scene.camera,pose);assert.equal(f.env.renewals.length,1);
  }
  const mini=fixture(true,{directReturn:'valid'});mini.open();mini.click(mini.parent());assert.equal(mini.env.renewals.length,0,'legacy/Mini has no new device loader');
  const stale=fixture(false,{directReturn:'valid'});stale.open();const old=stale.parent();stale.env.owner=false;stale.click(old);assert.equal(stale.env.renewals.length,0);
 });

}
