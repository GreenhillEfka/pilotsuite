'use strict';
// Executable exact source fragments; no HA, browser or device action.
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..'),read=file=>fs.readFileSync(path.join(repo,file),'utf8');
function cut(s,a,b){const x=s.indexOf(a),y=s.indexOf(b,x);assert(x>=0&&y>x,'missing exact '+a.trim());return s.slice(x,y);}
for(const [surface,scenePath,renderPath,brainPath,zonePath] of [
 ['Native','custom_components/pilotsuite_single_action/shared_brain_scene.js','custom_components/pilotsuite_single_action/brain_anatomy_renderer.js','custom_components/pilotsuite_single_action/native_brain.js','custom_components/pilotsuite_single_action/zone.js'],
 ['App','pilotsuite/pilotsuite/web/app-panel/brain-scene-v5.js','pilotsuite/pilotsuite/web/app-panel/brain-anatomy-renderer-v1.js','pilotsuite/pilotsuite/web/app-panel/brain-v7.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'],
 ['Classic mirror','pilotsuite/pilotsuite/web/brain-scene.js','pilotsuite/pilotsuite/web/app-panel/brain-anatomy-renderer-v1.js','pilotsuite/pilotsuite/web/app-panel/brain-v7.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']
]){
 const s=read(scenePath),r=read(renderPath),b=read(brainPath),z=read(zonePath);
 const methods=new Function(cut(s,'const BRAIN_CAMERA_HOME','const brainClamp')+'return class {'+cut(s,'  setAnatomicalSurface(enabled','  drawAnatomicalSurface(')+cut(s,'  setVerifiedRoute(anchor,','  semanticRenderKey(')+cut(s,'  scopeLayout(width)','  render() {')+'};')().prototype;
 const makeLost=new Function('current','onStatus',cut(s,'    const failed=()=>{',"    onStatus('loading');")+';return failed;');
 const makeRenderer=new Function('env','admitted','onLost',`
   let closed=false,lastDraw=null;const selected=true,selectedPoints=new Map(),vertices=[],indices=[],center=[],modelScale=1,atlas=null;
   const canvas={hidden:false,removeEventListener(){},remove(){env.removed++;}},doc={removeEventListener(){}},reduced={removeEventListener(){}},cancelPulse=()=>{},refreshPulse=()=>{};
   const gl={deleteBuffer(){env.buffers++;},deleteProgram(){env.programs++;}},vertexBuffer={},indexBuffer={},program={};
   const anatomicalSelectedPoint=(_v,_i,_s,_c,_m,key)=>env.point(key);
   `+cut(r,'  const ensureCurrent=','  const canPaint=')+cut(r,'  const destroy=()=>{',"  canvas.addEventListener('webglcontextlost',lost);")+`;return {geometryMode:'brain-volume-r48-v1',destroy,`+cut(r,'      pointForSelectedEntity(key){','      draw(camera,width,height,focal){')+`};`);
 const makeFailure=new Function('env',`let mapFailed=false,scene=env.scene;const {view,stage,camera,legend,mapNotice,index}=env,selectedSensor=null,zone={key:'fixture'},instructions={},indexTitle={focus(){}},closeHitChoice=()=>env.closedHit++,presenceArrival={clear(){env.presenceClears++;}},refreshLegend=()=>env.legendRefreshes++;`+cut(b,'  function failMap(focused=null){','  function focusMapOrList(')+`;return {failMap,isFailed:()=>mapFailed};`);
 const makeClearRun=new Function('scene','highlight',`let receipt={anchor:'fixture',run:{rule:'automation.fixture'}},recentReceipts={},selected=null,zone={key:'fixture'},selectedSensor=null;const drawLevel=()=>{};return ({`+cut(b,'    clearRun(){','    showTopology(')+`}).clearRun;`);
 const stopSrc=cut(z,'    const clearTrace=t=>{','    const retire=()=>');assert.match(stopSrc,/selection=null;historyLaunch=null;clearTrace\(old\)/);assert.match(z,/const live=\(\)=>current\(\)&&selection===t&&serial===request/);
 // The current Full owner has a separate single-use history launch. Both
 // authorities must be retired before clearRun can synchronously redraw.
 const makeBorrowed=source=>new Function('env',`let selection=env.ticket,historyLaunch=env.historyLaunch;const brain=env.brain,activityButton=null,activityInfo=null;`+source+`;return {stop,current:()=>selection===env.ticket,historyRetired:()=>historyLaunch===null};`);
 const defaultAnatomy=new Function('mapFailed','args',`let changes=0;const defaultAnatomy=true,anatomyDisabledByUser=false,anatomyToggle={hidden:mapFailed},anatomyCheckbox={checked:false,dispatchEvent:event=>{if(event.type==='change')changes++;}},Event=class{constructor(type){this.type=type;}};function showOverview(focus=false){`+
  cut(b,'    const autoAnatomy=arguments[1]!==false;','    retireSymbolicAssignment();')+
  cut(b,'    if(autoAnatomy&&defaultAnatomy&&!anatomyDisabledByUser','    // Return to the exact named zone')+`};showOverview(...args);return changes;`);
 assert.match(b,/anatomyToggle\.hidden=embedded\|\|view\.dataset\.brainLevel!=='overview'\|\|mapFailed/);
 function setup({mode='zone',point=()=>[.3,.2,.1],initialRenderer=true,borrowedStop=stopSrc}={}){
  const nodes=[{button:{dataset:{brainKey:'binary_sensor.fixture',nodeType:'input'}}},{button:{dataset:{brainKey:'automation.fixture',nodeType:'rule'}}}];
  const stage={style:{},dataset:{anatomyMini:'true',anatomyUnderlay:'true'},isConnected:true,hidden:false,hasAttribute:()=>false,contains:()=>false,getBoundingClientRect:()=>({width:320,height:480})};
  const view={hidden:false,dataset:{brainLevel:mode},getRootNode:()=>({activeElement:null}),ownerDocument:{activeElement:null},contains:()=>false};
  const env={stage,view,camera:{},legend:{},mapNotice:{},index:{},removed:0,buffers:0,programs:0,points:[],stops:0,teardown:[],highlights:0,failures:[],destroyed:0,closedHit:0,presenceClears:0,legendRefreshes:0};
  const scene=env.scene=Object.assign(Object.create(methods),{stage,view,scope:{anchor:null,nodes,spatialOverview:false},semanticGraph:{links:[]},anatomyMini:true,anatomyLoad:new AbortController(),lifetime:new AbortController(),anatomyZonePoints:null,anatomyPresenceSlots:null,observer:{disconnect(){}},resizeFrame:null,clearOverviewSurfaceHover(){},cancelFlight(){},semanticRenderKey:()=>'',render(){this.lastLayout=this.scopeLayout(320);return true;},destroy(){env.destroyed++;}});
  const f=makeFailure(env);scene.onFailure=f.failMap;const lost=makeLost.call(scene,()=>true,status=>env.failures.push(status));
  let admitted=()=>true;env.point=key=>{env.points.push(key);return point(key,scene);};
  const renderer=makeRenderer(env,()=>admitted(),lost);scene.anatomyRenderer=initialRenderer?renderer:null;
  const clearRun=makeClearRun(scene,()=>env.highlights++);
  let borrowed;const witnessed=step=>env.teardown.push({step,selectionRetired:!borrowed.current(),historyRetired:borrowed.historyRetired()});
  const ticket={traceVisible:true,flashTimer:null,ticket:{stop(){witnessed('ticket');env.stops++;}},activityFeed:{stop(){witnessed('activity');env.stops++;}}};
  const historyLaunch={t:ticket,launch:{}};
  borrowed=makeBorrowed(borrowedStop)({ticket,historyLaunch,brain:{clearRun(){witnessed('clearRun');clearRun();},clearActivePaths(){witnessed('clearActivePaths');}}});
  return {scene,env,nodes,f,borrowed,renderer,setAdmitted:fn=>{admitted=fn;},symbolic:()=>nodes.map(n=>n.world),canReload:(...args)=>defaultAnatomy(f.isFailed(),args)};
 }
 const baseline=()=>{const x=setup({initialRenderer:false});x.scene.scopeLayout(320);return x.symbolic();};
 const assertRetiredBeforeCleanup=x=>assert.deepEqual(x.env.teardown,['clearRun','clearActivePaths','activity','ticket'].map(step=>({step,selectionRetired:true,historyRetired:true})));
 test(surface+' exact borrowed stop retires selected Atlas synchronously during clearRun and leaves overview reload possible',()=>{
  const x=setup();x.setAdmitted(x.borrowed.current);assert(x.borrowed.current());assert.equal(x.borrowed.historyRetired(),false);x.borrowed.stop();
  assert.equal(x.borrowed.current(),false);assert.equal(x.borrowed.historyRetired(),true);assertRetiredBeforeCleanup(x);assert.equal(x.env.stops,2);assert.equal(x.scene.anatomyRenderer,null);assert.equal(x.env.removed,1);assert.deepEqual(x.env.failures,['fallback']);
  assert.equal(x.f.isFailed(),false,'retired selected enhancement must not kill the whole scene');assert.equal(x.env.destroyed,0);assert.equal(x.env.presenceClears,0);assert.equal(x.env.legendRefreshes,0);assert.equal(x.canReload(),1,'default current overview anatomy is still eligible');assert.deepEqual(x.symbolic(),baseline());
 });
 test(surface+' explicit failed-drill neutral overview alone suppresses default anatomy, genuine map failure still blocks all modes',()=>{
  const ready=setup();assert.equal(ready.canReload(),1,'ordinary omitted option');assert.equal(ready.canReload(false,true),1,'ordinary explicit true');
  assert.equal(ready.canReload(false,false),0,'explicit neutral failed-drill return must not auto-reactivate');
  const broken=setup({point(){throw Error('real geometry failure');}});broken.scene.setVerifiedRoute(null);assert.equal(broken.f.isFailed(),true);
  assert.equal(broken.canReload(),0);assert.equal(broken.canReload(false,true),0);assert.equal(broken.canReload(false,false),0);
 });
 test(surface+' teardown oracle detects a missing or too-late history retirement even if selected geometry retires',()=>{
  const before='selection=null;historyLaunch=null;clearTrace(old)';
  for(const after of ['selection=null;clearTrace(old)','selection=null;clearTrace(old);historyLaunch=null']){
   const mutant=stopSrc.replace(before,after);assert.notEqual(mutant,stopSrc);
   const x=setup({borrowedStop:mutant});x.setAdmitted(x.borrowed.current);x.borrowed.stop();
   assert.equal(x.borrowed.current(),false);assert.equal(x.scene.anatomyRenderer,null);assert.equal(x.env.teardown[0].step,'clearRun');assert.equal(x.env.teardown[0].historyRetired,false);
   assert.throws(()=>assertRetiredBeforeCleanup(x),{code:'ERR_ASSERTION'});
  }
 });
 test(surface+' renderer retiring on second node leaves neither stale position nor failed map',()=>{
  const x=setup();let calls=0;x.setAdmitted(()=>++calls===1);x.scene.setVerifiedRoute(null);
  assert.equal(calls,2);assert.equal(x.scene.anatomyRenderer,null);assert.equal(x.f.isFailed(),false);assert.deepEqual(x.symbolic(),baseline(),'positions from retired geometry were never committed');
 });
 test(surface+' replacement during first point lookup never mixes old and new geometry',()=>{
  let replacementCalls=0;const x=setup({point:(key,scene)=>{scene.anatomyRenderer={geometryMode:'brain-volume-r48-v1',destroy(){},pointForSelectedEntity(){replacementCalls++;return [.8,.8,.8];}};return [.9,.9,.9];}});
  x.scene.setVerifiedRoute(null);assert.equal(x.f.isFailed(),false);assert.equal(x.env.points.length,1);assert.equal(replacementCalls,0,'replacement must not be used by old layout');assert.deepEqual(x.symbolic(),baseline());
 });
 test(surface+' stable selected geometry still commits admitted positions, with existing per-node neutral fallback',()=>{
  const x=setup({point:key=>key==='binary_sensor.fixture'?[.6,.5,.4]:null});x.scene.scopeLayout(320);assert.deepEqual(x.env.points,['binary_sensor.fixture','automation.fixture']);assert.deepEqual(x.symbolic(),[[.6,.5,.4],baseline()[1]]);assert.equal(x.scene.anatomyRenderer,x.renderer);assert.equal(x.f.isFailed(),false);
 });
 test(surface+' genuine layout error is still surfaced; closed device view remains schematic',()=>{
  const broken=setup({point(){throw Error('real geometry failure');}});broken.scene.setVerifiedRoute(null);assert.equal(broken.f.isFailed(),true);assert.equal(broken.canReload(),0);
  assert.equal(broken.env.presenceClears,1);assert.equal(broken.env.legendRefreshes,1);assert.equal(broken.env.closedHit,1);assert.equal(broken.env.destroyed,1);
  assert.equal(broken.env.stage.hidden,true);assert.equal(broken.env.camera.hidden,true);assert.equal(broken.env.legend.hidden,true);assert.equal(broken.env.view.hidden,false);assert.equal(broken.env.index.open,true);assert.equal(broken.env.mapNotice.hidden,false);assert.match(broken.env.mapNotice.textContent,/3D-Karte nicht verfügbar/);
  const device=setup({mode:'device'});device.scene.scopeLayout(320);assert.deepEqual(device.env.points,[]);assert.deepEqual(device.symbolic(),baseline());assert.equal(device.f.isFailed(),false);
 });
}
