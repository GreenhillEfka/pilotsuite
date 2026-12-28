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
   let closed=false,lastDraw=null,interiorRead=null;const selected=true,selectedPoints=new Map(),vertices=[],indices=[],center=[],modelScale=1,atlas=null;
   const canvas={hidden:false,removeEventListener(){},remove(){env.removed++;}},doc={removeEventListener(){}},reduced={removeEventListener(){}},cancelPulse=()=>{},refreshPulse=()=>{};
   const gl={deleteBuffer(){env.buffers++;},deleteProgram(){env.programs++;}},vertexBuffer={},indexBuffer={},program={};
   const anatomicalSelectedPoint=(_v,_i,_s,_c,_m,key)=>env.point(key);
   `+cut(r,'  let overviewProofRead=','  const overviewCanvasCurrent=')+cut(r,'  const ensureCurrent=','  const canPaint=')+cut(r,'  const destroy=()=>{',"  canvas.addEventListener('webglcontextlost',lost);")+`;return {geometryMode:'brain-volume-r48-v1',destroy,`+cut(r,'      pointForSelectedEntity(key){','      draw(camera,width,height,focal){')+`};`);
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
  const stage={style:{},dataset:{anatomyMini:'true',anatomyUnderlay:'true'},isConnected:true,hidden:false,hasAttribute:()=>false,contains:()=>false,getBoundingClientRect:()=>({width:320,height:parseFloat(stage.style.height)||480})};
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


// Certified symbolic model positions are not physical house coordinates.
// Exact common source is executed; the packaged mesh certificate binds
// this immutable table to the existing actual geometry digest triplets.
for(const [surface,scenePath,renderPath,manifestPath] of [
 ['Native','custom_components/pilotsuite_single_action/shared_brain_scene.js','custom_components/pilotsuite_single_action/brain_anatomy_renderer.js','custom_components/pilotsuite_single_action/brain-volume-r48-v1-manifest.json'],
 ['App','pilotsuite/pilotsuite/web/app-panel/brain-scene-v5.js','pilotsuite/pilotsuite/web/app-panel/brain-anatomy-renderer-v1.js','pilotsuite/pilotsuite/web/app-panel/brain-volume-r48-v1-manifest.json'],
 ['Classic mirror','pilotsuite/pilotsuite/web/brain-scene.js','pilotsuite/pilotsuite/web/app-panel/brain-anatomy-renderer-v1.js','pilotsuite/pilotsuite/web/app-panel/brain-volume-r48-v1-manifest.json']
]){
 const r=read(renderPath),s=read(scenePath),sha=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
 const exact=()=>new Function(cut(r,'const VOLUME_ASSET_REVISION=','async function boundedVolumeBytes').replaceAll('export function','function')+
  cut(r,'export function allocateSelectedGroupPoints(','// Deterministic representative visual points').replace('export function','function')+
  '\nconst selectedAllocation=(presentation,atlas,selected)=>{'+cut(r,'  const offeredInterior=','  let interiorRead=null;')+
  'return interiorAllocation;};return {allocateSelectedGroupPoints,bindSelectedGroupPoints,R48_INTERIOR_CERTIFICATE,VOLUME_VIEWS,selectedAllocation,issueVerifiedVolumeAtlasRoster,bindVolumeAtlasSelection,volumeAtlasAdmission};')();
 const group=(id,n)=>Object.freeze({id:id.repeat(32),entities:Object.freeze(Array.from({length:n},(_,i)=>'sensor.'+id+i))});
 const plan=(groups,ungrouped=[],members=null)=>Object.freeze({anchor:'binary_sensor.fixture',visualId:'registry:'+'a'.repeat(32),
  groups:Object.freeze(groups),ungrouped:Object.freeze(ungrouped),members:Object.freeze(members??[...groups.flatMap(g=>g.entities),...ungrouped])});
 const one=group('a',2),two=group('b',2);
 test(surface+' all thirteen exact R48 certificates allocate sparse device/member points without a duplicate or incomplete map',()=>{
  const {allocateSelectedGroupPoints:allocate,R48_INTERIOR_CERTIFICATE:cert,VOLUME_VIEWS:views,
   selectedAllocation,issueVerifiedVolumeAtlasRoster,bindVolumeAtlasSelection,volumeAtlasAdmission}=exact();
  const raw=read(manifestPath),manifest=JSON.parse(raw);
  assert.equal(sha(raw),'e0e3b8991b80c711c8542e8c59aac8bdb49e0fbce0cbcd9fb29487fea0092a20');
  assert.equal(sha(JSON.stringify(cert.map(row=>[row.pins,row.centers]))),'fb3cc4a8c85665f0090e01d4718f0c812c4f7f7a05e7af06a042afdc469c80cb');
  assert.equal(cert.length,13);
  for(let i=0;i<13;i++){
   const row=cert[i],name='slot-'+i;
   assert.deepEqual(row.pins,views[name].slice(2));
   assert.deepEqual(row.pins,['vertices.bin','indices.bin','ranges.json'].map(suffix=>manifest.views[name].files['brain-volume-r48-v1-'+name+'.'+suffix].sha256));
   assert(row.centers.length>=4&&row.centers.length<=16);
   for(let j=0;j<row.centers.length;j++)for(let k=j+1;k<row.centers.length;k++)
    assert(row.centers[j].reduce((n,v,l)=>n+(v-row.centers[k][l])**2,0)>=4);
   for(const count of [2,3]){
    const g=group('a',count),out=allocate(i,plan([g]));assert(out,'slot '+i);assert.equal(out.positions.length,count+1);
    assert.deepEqual(out,allocate(i,plan([Object.freeze({id:g.id,entities:Object.freeze([...g.entities].reverse())})])));
    for(const [,point]of out.positions)assert(row.centers.some(center=>center.every((n,k)=>n*.15===point[k])));
    assert.equal(new Set(out.positions.map(([,p])=>String(p))).size,out.positions.length);
   }
   const double=allocate(i,plan([one,two]));if(i===4)assert.equal(double,null);else{
    assert(double);assert.equal(double.positions.length,6);
    assert.deepEqual(double,allocate(i,plan([two,one],[],[...two.entities,...one.entities])));
   }
  }
  assert(allocate(0,plan([one],['sensor.residual'])));
  // A genuinely complete owner partition may contain no physical groups.
  // Assign only its known entity IDs to distinct existing interior centers,
  // never create a dummy physical device or a partial/capacity subset.
  for(let i=0;i<13;i++){
   const row=cert[i],keys=Array.from({length:row.centers.length},(_,j)=>'sensor.singleton_'+String(j).padStart(2,'0'));
   const ungrouped=allocate(i,plan([],keys));assert(ungrouped,'exact empty-group selected slot '+i);
   assert.deepEqual(ungrouped.groups,[]);assert.deepEqual(ungrouped.positions.map(([key])=>key),keys);
   assert(ungrouped.positions.every(([,point],j)=>row.centers[j].every((n,k)=>n*.15===point[k])));
   assert.equal(new Set(ungrouped.positions.map(([,p])=>String(p))).size,keys.length);
   assert.deepEqual(ungrouped,allocate(i,plan([],keys.slice().reverse(),keys.slice().reverse())));
   assert.equal(allocate(i,plan([],[...keys,'sensor.over_capacity'])),null);
   assert.equal(allocate(i,plan([],keys.slice(1),keys)),null);
   assert.equal(allocate(i,plan([],keys.concat(keys[0]),keys)),null);
   assert.equal(allocate(i,plan([],keys.concat('sensor.foreign'),keys)),null);
  }
  assert.equal(allocate(0,plan([])),null);

  // Actual existing volume token, not a caller-supplied slot. The optional
  // certificate admits only the same bound visual/anchor/mesh owner.
  const ids=['registry:'+'a'.repeat(32),...Array.from({length:12},(_,i)=>'registry:'+(i+1).toString(16).padStart(32,'0'))],
   anchors=['binary_sensor.fixture',...Array.from({length:12},(_,i)=>'binary_sensor.zone_'+i)],
   record={schema:1,meshRevision:'hra-exterior-v1.3-z13-quadric-v1',assignments:ids.map((id,i)=>[id,i])};
  let active=true;
  const token=issueVerifiedVolumeAtlasRoster({record,visualIds:ids,presenceSlots:anchors.map((a,i)=>[a,i]),completeRoster:true,source:'browser-session',revision:null,isCurrent:()=>active});
  const bound=bindVolumeAtlasSelection(token,{record,selectedVisualId:ids[0],source:'browser-session',revision:null,isCurrent:()=>active});
  const pres={record,selectedVisualId:ids[0],source:'browser-session',revision:null,volumeAtlasRequired:true,volumeAtlasToken:bound,selectedInteriorPlan:plan([one])};
  assert.equal(volumeAtlasAdmission(pres).view,'slot-0');
  assert(selectedAllocation(pres,{view:'slot-0'},{slot:0}));
  assert.equal(selectedAllocation({...pres,selectedInteriorPlan:Object.freeze({...plan([one]),anchor:'binary_sensor.foreign'})},{view:'slot-0'},{slot:0}),null);
  assert.equal(selectedAllocation({...pres,selectedInteriorPlan:Object.freeze({...plan([one]),visualId:ids[1]})},{view:'slot-0'},{slot:0}),null);
  assert.equal(selectedAllocation(pres,{view:'slot-1'},{slot:1}),null);
  assert.equal(selectedAllocation(pres,{view:'overview'},{slot:0}),null);
  assert.equal(selectedAllocation({...pres,volumeAtlasToken:token},{view:'slot-0'},{slot:0}),null);
  active=false;assert.throws(()=>volumeAtlasAdmission(pres),/atlas admission/);active=true;assert.throws(()=>volumeAtlasAdmission(pres),/atlas admission/);
  for(const [slot,p]of [[13,plan([one])],[4,plan([one,two])],[0,plan([one],['sensor.foreign'],one.entities)],
   [0,plan([one],[one.entities[0]])],[0,plan([one,one])],[0,plan([one],[],[...one.entities,'sensor.omitted'])],
   [0,plan([group('a',16)])],[0,{...plan([one])}],[0,Object.freeze({...plan([one]),visualId:'foreign'})],
   [0,plan([Object.freeze({...one,id:'device:fake'})])]])assert.equal(allocate(slot,p),null);
 });
 function fixture(offered=plan([one])){
  const {allocateSelectedGroupPoints:allocate,bindSelectedGroupPoints:bind}=exact(),allocation=allocate(0,offered);assert(allocation);
  let live=true;const doc={hidden:false,visibilityState:'visible'},parent={isConnected:true,ownerDocument:doc},box={width:320,height:480},canvasBox={width:320,height:480};
  const stage={ownerDocument:doc,isConnected:true,parentElement:parent,hidden:false,getBoundingClientRect:()=>box,
   dataset:{anatomyMini:'true'},style:{},hasAttribute:()=>false};
  const canvas={ownerDocument:doc,isConnected:true,parentElement:stage,hidden:true,getBoundingClientRect:()=>canvasBox};
  const scoped=bind(allocation,stage,canvas,()=>live);
  return {allocation,stage,parent,doc,canvas,scoped,box,canvasBox,lose:()=>{live=false;},restore:()=>{live=true;}};
 }
 test(surface+' selected physical renderer group read keeps identical points across zone/device and denies observed mount/owner loss sticky',()=>{
  const f=fixture(),all=['device:'+one.id,...one.entities],group={id:one.id,entities:[...one.entities].reverse()};
  const zone=f.scoped.read(all);assert(zone);f.canvas.hidden=false;f.scoped.painted();
  assert.deepEqual(f.scoped.read(one.entities,group),zone.slice(1));
  assert.equal(f.scoped.read(one.entities,{...group,id:'b'.repeat(32)}),null);
  assert.equal(f.scoped.read([one.entities[0]],{...group,entities:['sensor.foreign',one.entities[0]]}),null);
  assert.equal(f.scoped.read(['sensor.foreign'],group),null);
  assert.equal(f.scoped.read([one.entities[0],one.entities[0]],group),null);
  assert.deepEqual(f.scoped.read(all),zone);
  for(const kind of ['canvas-parent','stage-parent','owner','hidden','collapse','canvas-hidden','canvas-collapsed','disconnect','retire']){
   const x=fixture();x.canvas.hidden=false;x.scoped.painted();assert(x.scoped.read(all));
   if(kind==='canvas-parent')x.canvas.parentElement={};
   if(kind==='stage-parent')x.stage.parentElement={isConnected:true};
   if(kind==='owner')x.lose();
   if(kind==='hidden')x.doc.hidden=true;
   if(kind==='collapse')x.box.width=0;
   if(kind==='canvas-hidden')x.canvas.hidden=true;
   if(kind==='canvas-collapsed')x.canvasBox.width=0;
   if(kind==='disconnect')x.canvas.isConnected=false;
   if(kind==='retire')x.scoped.retire();
   assert.equal(x.scoped.read(all),null,kind);
   x.canvas.parentElement=x.stage;x.stage.parentElement=x.parent;x.restore();x.doc.hidden=false;x.box.width=320;x.canvas.hidden=false;x.canvas.isConnected=true;x.canvasBox.width=320;
   assert.equal(x.scoped.read(all),null,kind+' restored');
  }
 });

 test(surface+' actual zero-device selected plan keeps certified entity subset stable and denies synthetic/foreign/retired or logical nodes',()=>{
  const keys=['sensor.singleton_0','light.singleton_1','media_player.singleton_2'],offered=plan([],keys),f=fixture(offered);
  assert.deepEqual(f.allocation.groups,[]);
  const initial=f.scoped.read(keys);assert(initial);f.canvas.hidden=false;f.scoped.painted();
  assert.deepEqual(f.scoped.read(keys.slice(1)),initial.slice(1));
  assert.deepEqual(f.scoped.read(keys.slice().reverse()),initial.slice().reverse());
  for(const bad of [['device:'+keys[0]],['sensor.foreign'],[keys[0],keys[0]],[]])assert.equal(f.scoped.read(bad),null);
  assert.equal(f.scoped.read([keys[0]],{id:'a'.repeat(32),entities:[keys[0]]}),null,'no synthetic physical device');
  const method=new Function(cut(s,'const BRAIN_CAMERA_HOME','const brainClamp')+'return class {'+cut(s,'  scopeLayout(width)','  render() {')+'};')().prototype.scopeLayout;
  let boundary=0;
  const renderer={geometryMode:'brain-volume-r48-v1',selectedInteriorPoints:(ks,g)=>f.scoped.read(ks,g),
   pointForSelectedEntity(){boundary++;throw Error('direct empty partition cannot use boundary centroid');}};
  const makeNodes=ks=>ks.map(key=>({button:{dataset:{brainKey:key,nodeType:key.startsWith('automation.')?'rule':'input'}}}));
  const scene={stage:f.stage,view:{dataset:{brainLevel:'zone'}},scope:{anchor:null,nodes:makeNodes(keys),spatialOverview:false},anatomyMini:true,anatomyRenderer:renderer,semanticGraph:{}};
  method.call(scene,320);assert.deepEqual(scene.scope.nodes.map(n=>n.world),initial);assert.equal(f.stage.dataset.brainInteriorPlacement,'true');
  scene.scope.nodes=makeNodes(keys.slice().reverse());method.call(scene,220);
  assert.deepEqual(scene.scope.nodes.map(n=>n.world),initial.slice().reverse());assert.equal(f.stage.dataset.brainInteriorPlacement,'true');
  for(const invalid of [[...keys,'automation.foreign'],[...keys,'sensor.foreign'],['device:'+keys[0]]]){
   scene.scope.nodes=makeNodes(invalid);method.call(scene,320);assert.equal(f.stage.dataset.brainInteriorPlacement,undefined);
  }
  scene.view.dataset.brainLevel='device';scene.scope.nodes=makeNodes(keys);method.call(scene,320);
  assert.equal(f.stage.dataset.brainInteriorPlacement,undefined,'there is no physical selected device group');
  scene.view.dataset.brainLevel='zone';f.lose();assert.equal(f.scoped.read(keys),null);f.restore();
  method.call(scene,320);assert.equal(f.stage.dataset.brainInteriorPlacement,undefined);assert.equal(boundary,0);
 });
 test(surface+' actual scopeLayout commits all sparse points to exact retained group and never mixes stale/foreign or logical nodes',()=>{
  const method=new Function(cut(s,'const BRAIN_CAMERA_HOME','const brainClamp')+'return class {'+cut(s,'  scopeLayout(width)','  render() {')+'};')().prototype.scopeLayout;
  const f=fixture(),keys=['device:'+one.id,...one.entities],makeNodes=keys=>keys.map(key=>({button:{dataset:{brainKey:key,nodeType:key.startsWith('device:')?'device':'input'}}}));
  const renderer={geometryMode:'brain-volume-r48-v1',selectedInteriorPoints:(keys,group)=>f.scoped.read(keys,group)};
  const scene={stage:f.stage,view:{dataset:{brainLevel:'zone'}},scope:{anchor:null,nodes:makeNodes(keys),spatialOverview:false},anatomyMini:true,anatomyRenderer:renderer,semanticGraph:{}};
  method.call(scene,320);const before=scene.scope.nodes.map(n=>n.world);assert.equal(f.stage.dataset.brainInteriorPlacement,'true');
  scene.view.dataset.brainLevel='device';scene.selectedInteriorGroup={id:one.id,entities:[...one.entities]};
  scene.scope.nodes=makeNodes(one.entities);method.call(scene,320);
  assert.deepEqual(scene.scope.nodes.map(n=>n.world),before.slice(1));
  scene.view.dataset.brainLevel='zone';scene.selectedInteriorGroup=null;scene.scope.nodes=makeNodes(keys);method.call(scene,320);
  assert.deepEqual(scene.scope.nodes.map(n=>n.world),before);
  scene.scope.nodes=makeNodes([...keys,'automation.foreign']);method.call(scene,320);assert.equal(f.stage.dataset.brainInteriorPlacement,undefined);
  scene.scope.nodes=makeNodes(keys);scene.anatomyRenderer={...renderer,selectedInteriorPoints:(...args)=>{scene.anatomyRenderer=null;return renderer.selectedInteriorPoints(...args);}};
  method.call(scene,320);assert.equal(f.stage.dataset.brainInteriorPlacement,undefined);
  assert.notDeepEqual(scene.scope.nodes.map(n=>n.world),before);
  // Exact panel CameraScope transfer supplies only the already retained
  // selected device membership, then clears it on return or foreign scope.
  const bp=read(surface==='Native'?'custom_components/pilotsuite_single_action/native_brain.js':'pilotsuite/pilotsuite/web/app-panel/brain-v7.js');
  const actualScope=new Function('scene','stage','renderer','id','entities',cut(bp,'function brainRetainSelectedAtlas(','// Read-only entry into the already verified completed run')+
   'const view={isConnected:true,dataset:{brainLevel:"device"}},zone={key:"binary_sensor.fixture"},row={id,entities},scopedDevices=[row],scopedConcrete=new Set(entities);'+
   'let cameraScope="zone:"+zone.key,anatomicalArrival=null,selectedDevice=row,miniAnatomy={anchor:zone.key,presentation:{volumeAtlasRequired:true,selectedVisualId:"registry:"+"a".repeat(32)},result:"ready",renderer,current:()=>true};const cameraBookmarks=new Map();'+
   cut(bp,'  function setCameraScope(','  const pulses=new Map();')+
   'return {enter:()=>setCameraScope("device:"+zone.key+"|"+id),leave:()=>{view.dataset.brainLevel="zone";selectedDevice=null;setCameraScope("zone:"+zone.key);},foreign:()=>{view.dataset.brainLevel="device";selectedDevice={id,entities};setCameraScope("device:"+zone.key+"|"+id);}};');
  const captured={geometryMode:'brain-volume-r48-v1'},stage={dataset:{anatomyMini:'true'}};
  const ownedScene={anatomyRenderer:captured,anatomyMini:true,scope:{spatialOverview:false},camera:{yaw:0,pitch:0,distance:5},cancelGesture(){},setScope(...args){this.args=args;}};
  const transition=actualScope(ownedScene,stage,captured,one.id,[...one.entities]);transition.enter();
  assert.deepEqual(ownedScene.selectedInteriorGroup,{id:one.id,entities:[...one.entities]});assert(Object.isFrozen(ownedScene.selectedInteriorGroup));assert.equal(ownedScene.args.at(-1),true);
  transition.leave();assert.equal(ownedScene.selectedInteriorGroup,null);
  transition.foreign();assert.equal(ownedScene.selectedInteriorGroup,null);
  // Actual zero-size and hidden-view early returns are observed retirement,
  // not silent rearm on the same renderer when ordinary visibility resumes.
  const early=new Function('return class {'+cut(s,'  draw() {','  frameScope(')+'};')().prototype;
  for(const kind of ['zero-size','hidden-view']){
   const x=fixture();x.canvas.hidden=false;x.scoped.painted();assert(x.scoped.read(keys));
   x.stage.dataset.brainInteriorPlacement='true';
   const old={stage:x.stage,view:{hidden:kind==='hidden-view'},anatomyRenderer:{retireSelectedInteriorPoints:()=>x.scoped.retire()}};
   if(kind==='zero-size'){x.box.width=0;early.render.call(old);x.box.width=320;}else{early.draw.call(old);old.view.hidden=false;}
   assert.equal(x.stage.dataset.brainInteriorPlacement,undefined);assert.equal(x.scoped.read(keys),null);
  }
 });
}


// Direct grouped plans that cannot fit must stay completely schematic.
// Actual reviewed slot4 has four certified centers, insufficient for two
// groups of two entities (6 distinct points). Exercise the actual selected
// token, allocation, returned renderer capability and whole scene layout.
for(const [surface,scenePath,renderPath] of [
 ['Native','custom_components/pilotsuite_single_action/shared_brain_scene.js','custom_components/pilotsuite_single_action/brain_anatomy_renderer.js'],
 ['App','pilotsuite/pilotsuite/web/app-panel/brain-scene-v5.js','pilotsuite/pilotsuite/web/app-panel/brain-anatomy-renderer-v1.js'],
 ['Classic mirror','pilotsuite/pilotsuite/web/brain-scene.js','pilotsuite/pilotsuite/web/app-panel/brain-anatomy-renderer-v1.js']
]){
 const r=read(renderPath),s=read(scenePath),dir=path.dirname(renderPath);
 const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
 const exact=new Function('assert',cut(r,'const VOLUME_ASSET_REVISION=','async function boundedVolumeBytes').replaceAll('export function','function')+
  cut(r,'function atlasOverviewSlot(','// Ray against the exact reviewed exterior triangles').replaceAll('export function','function')+
  '\nconst selectedRenderer=(presentation,atlas,selected)=>{'+cut(r,'  const offeredInterior=','  let interiorRead=null;')+
  'assert.equal(interiorAllocation,null);const selectedPoints=new Map(),interiorRead=null;const {vertices,indices}=atlas,center=selected.center,modelScale=Math.min(1.6,1.8/Math.max(...selected.extent)),ensureCurrent=()=>true;return {'+
  cut(r,'      geometryMode:atlas?','      pointForSlot(slot)')+cut(r,'      pointForSelectedEntity(key){','      draw(camera,width,height,focal){')+'};};'+
  'return {VOLUME_VIEWS,R48_INTERIOR_CERTIFICATE,selectedRenderer,atlasPaintRanges,issueVerifiedVolumeAtlasRoster,bindVolumeAtlasSelection,volumeAtlasAdmission};');
 const api=exact(assert);
 const names=['vertices.bin','indices.bin','ranges.json'].map(suffix=>'brain-volume-r48-v1-slot-4.'+suffix);
 const raw=names.map(name=>fs.readFileSync(path.join(repo,dir,name)));
 assert.deepEqual(raw.map(sha),api.VOLUME_VIEWS['slot-4'].slice(2));
 const un=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),vertices=new Float32Array(un(raw[0])),indices=new Uint16Array(un(raw[1]));
 const atlas={view:'slot-4',vertices,indices,limits:{vertices:vertices.length/6,indices:indices.length}};
 const [selected]=api.atlasPaintRanges(atlas,[{slot:4,color:'x',rgb:[0,0,0]}]);
 assert.equal(api.R48_INTERIOR_CERTIFICATE[4].centers.length,4);
 const ids=Array.from({length:13},(_,i)=>'registry:'+(i+1).toString(16).padStart(32,'0'));
 const anchors=Array.from({length:13},(_,i)=>'binary_sensor.zone_'+i),record={schema:1,meshRevision:'hra-exterior-v1.3-z13-quadric-v1',assignments:ids.map((id,i)=>[id,i])};
 const token=api.issueVerifiedVolumeAtlasRoster({record,visualIds:ids,presenceSlots:anchors.map((a,i)=>[a,i]),completeRoster:true,source:'browser-session',revision:null,isCurrent:()=>true});
 const bound=api.bindVolumeAtlasSelection(token,{record,selectedVisualId:ids[4],source:'browser-session',revision:null,isCurrent:()=>true});
 assert(bound);
 const groups=Object.freeze(['a','b'].map(id=>Object.freeze({id:id.repeat(32),entities:Object.freeze(['sensor.'+id+'0','sensor.'+id+'1'])})));
 const members=Object.freeze(groups.flatMap(g=>g.entities));
 const plan=Object.freeze({anchor:anchors[4],visualId:ids[4],groups,members,ungrouped:Object.freeze([])});
 const ordinary={record,selectedVisualId:ids[4],source:'browser-session',revision:null,volumeAtlasRequired:true,volumeAtlasToken:bound};
 assert.equal(api.volumeAtlasAdmission(ordinary).view,'slot-4');
 const layoutMethod=new Function(cut(s,'const BRAIN_CAMERA_HOME','const brainClamp')+'return class {'+cut(s,'  scopeLayout(width)','  draw() {')+'};')().prototype.scopeLayout;
 const keys=groups.map(g=>'device:'+g.id).concat(members);
 function layout(renderer,level='zone'){
  const group=level==='device'?groups[0]:null,ordered=group?group.entities:keys;
  const nodes=ordered.map(key=>({button:{dataset:{brainKey:key,nodeType:key.startsWith('device:')?'device':'input'}}}));
  const stage={style:{},dataset:{},hasAttribute:key=>key==='data-brain-complete-map',
   getBoundingClientRect:()=>({width:320,height:parseFloat(stage.style.height)||480})};
  const scene={stage,view:{dataset:{brainLevel:level}},scope:{anchor:null,nodes,spatialOverview:false},anatomyMini:true,anatomyRenderer:renderer,selectedInteriorGroup:group,semanticGraph:{}};
  layoutMethod.call(scene,320);return {world:nodes.map(n=>n.world),flag:stage.dataset.brainInteriorPlacement??null};
 }
 test(surface+' declined direct selected plan never falls through to boundary marker hashes; absent plan legacy remains',()=>{
  const base=layout(null),deviceBase=layout(null,'device');
  const legacy=api.selectedRenderer(ordinary,atlas,selected);
  assert.equal(typeof legacy.selectedInteriorPoints,'undefined');
  assert.equal(layout(legacy).world.filter((p,i)=>JSON.stringify(p)!==JSON.stringify(base.world[i])).length,6,'exact previous generic no-plan boundary behavior');
  for(const offered of [plan,null,Object.freeze({...plan,anchor:'binary_sensor.foreign'})]){
   const renderer=api.selectedRenderer(Object.freeze({...ordinary,selectedInteriorPlan:offered}),atlas,selected);
   let boundary=0;const actual=renderer.pointForSelectedEntity.bind(renderer);renderer.pointForSelectedEntity=(key)=>{boundary++;return actual(key);};
   assert.equal(typeof renderer.selectedInteriorPoints,'function');
   assert.equal(renderer.selectedInteriorPoints(keys,null),null);
   assert.deepEqual(layout(renderer),base,'whole selected zone fallback');
   assert.deepEqual(layout(renderer,'device'),deviceBase,'whole retained group fallback');
   assert.equal(boundary,0);renderer.retireSelectedInteriorPoints();assert.deepEqual(layout(renderer),base);
  }
 });
}


// Actual packaged selected geometry, the exact scene layout/projector and
// draw call boundary; inert physical stage rectangles, no browser/HA.
for(const [surface,scenePath,renderPath] of [
 ['Native','custom_components/pilotsuite_single_action/shared_brain_scene.js','custom_components/pilotsuite_single_action/brain_anatomy_renderer.js'],
 ['App','pilotsuite/pilotsuite/web/app-panel/brain-scene-v5.js','pilotsuite/pilotsuite/web/app-panel/brain-anatomy-renderer-v1.js'],
 ['Classic mirror','pilotsuite/pilotsuite/web/brain-scene.js','pilotsuite/pilotsuite/web/app-panel/brain-anatomy-renderer-v1.js']
]){
 const s=read(scenePath),r=read(renderPath),dir=path.dirname(renderPath);
 const crypto=require('node:crypto'),hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
 const bytes=file=>fs.readFileSync(path.join(repo,dir,file));
 const exact=new Function(cut(r,'const VOLUME_ASSET_REVISION=','const VOLUME_ROSTERS=')+
  cut(r,'function volumeRanges(','// The original 13-zone fast path')+
  cut(r,'function atlasOverviewSlot(','// Pure bounded allocation over the already certified selected slot.')+
  cut(r,'export function anatomicalSelectedPoint(','// Ray against the exact reviewed exterior triangles').replace('export function anatomicalSelectedPoint','function anatomicalSelectedPoint')+
  ';return {VOLUME_VIEWS,readVolumeMesh,volumeRanges,atlasPaintRanges,anatomicalSelectedPoint};')();
 const recordView=slot=>{
  const view='slot-'+slot,base='brain-volume-r48-v1-'+view,desc=exact.VOLUME_VIEWS[view],raw=['.vertices.bin','.indices.bin','.ranges.json'].map(suffix=>bytes(base+suffix));
  assert.deepEqual(raw.map(hash),desc.slice(2));
  const array=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
  const mesh=exact.readVolumeMesh(array(raw[0]),array(raw[1]),desc),ranges=exact.volumeRanges(array(raw[2]),view,desc[1]);
  const atlas={...mesh,ranges,view,limits:{vertices:desc[0],indices:desc[1]}};
  const [selected]=exact.atlasPaintRanges(atlas,[{slot,rgb:[.2,.3,.4],color:'#334455'}]);
  assert.equal(selected.start,0);assert.equal(selected.count,mesh.indices.length);
  const scale=Math.min(1.6,1.8/Math.max(...selected.extent)),point=key=>exact.anatomicalSelectedPoint(atlas.vertices,atlas.indices,selected,selected.center,scale,key,atlas.limits);
  return {...atlas,selected,scale,point};
 };
 const mkElement=()=>({children:[],attrs:{},style:{},hidden:false,classList:{toggle(){},add(){}},setAttribute(key,v){this.attrs[key]=String(v);},getAttribute(key){return this.attrs[key]??null;},hasAttribute(key){return Object.hasOwn(this.attrs,key);},remove(){},replaceChildren(...nodes){this.children=nodes;},append(...nodes){this.children.push(...nodes);},insertBefore(node,before){this.children=this.children.filter(x=>x!==node);const i=this.children.indexOf(before);this.children.splice(i<0?this.children.length:i,0,node);node.parentNode=this;}});
 const sceneFn=new Function('svgObject',cut(s,'const BRAIN_CAMERA_HOME','const brainClamp')+cut(s,'function brainPerspective(','// The named overview renderer')+cut(s,'function brainEdgePairs(','class BrainScene')+
  'return {home:BRAIN_SCOPE_HOME,project:brainPerspective,Scene:class {'+cut(s,'  drawAnatomicalSurface(','  sphere(')+cut(s,'  semanticRenderKey() {','  setSemanticGraph(')+cut(s,'  scopeLayout(width)','  frameScope(manual=false)')+'}};')(mkElement);
 function fixture(mesh,w,h,{level='zone',mode='semantic',afterWidth=w,afterPaintWidth=null,geometryMode='brain-volume-r48-v1'}={}){
  const frames=[],point=mesh.point('light.fixture'),state={afterWidth,painted:false};
  const stage=mkElement();stage.dataset={anatomyMini:'true'};stage.isConnected=true;
  stage.ownerDocument={hidden:false,defaultView:{getComputedStyle:()=>({minHeight:String(h)})}};
  stage.hasAttribute=name=>name==='data-brain-primary-viewport'||mode==='whole'&&name==='data-brain-complete-map';
  stage.getBoundingClientRect=()=>({width:state.painted&&afterPaintWidth!==null?afterPaintWidth:stage.style.height?state.afterWidth:w,height:parseFloat(stage.style.height)||h});
  stage.getRootNode=()=>({activeElement:null});
  const marker=mkElement();marker.dataset={brainKey:'light.fixture',nodeType:'output'};marker.getAttribute=()=>null;
  const node={button:marker,world:[0,0,0],radius:.1,element:mkElement(),circle:mkElement(),edge:mkElement()};
  const anchor={world:[0,0,0],radius:.1,element:mkElement(),circle:mkElement(),edge:mkElement()};
  const view=mkElement();view.dataset={brainLevel:level};view.ownerDocument=stage.ownerDocument;view.getRootNode=stage.getRootNode;view.contains=()=>false;
  const scene=Object.assign(new sceneFn.Scene(),{view,stage,svg:mkElement(),layer:mkElement(),scope:{anchor:mode==='plain'?anchor:null,nodes:[node],structure:false,spatialOverview:false},anatomyMini:true,semanticGraph:mode==='plain'?null:{links:[]},camera:{...sceneFn.home,panX:0,panY:0},
   anatomyRenderer:{geometryMode,pointForSelectedEntity:mesh.point,draw(camera,width,height,focal){frames.push({camera:{...camera},width,height,focal});state.painted=true;return true;}},onFailure(){throw Error('unexpected map failure');}});
  assert(point);return {scene,stage,frames,node,point,anchor,state};
 }
 assert.match(r,/const modelScale=selected\?Math\.min\(1\.6,1\.8\/Math\.max\(\.\.\.selected\.extent\)\):1;/);
 assert.match(r,/gl\.uniform3f\(lens,camera\.distance,2\*focal\/width,2\*focal\/height\);/);
 assert.match(r,/gl_Position=vec4\(p\.x\*lens\.y\+pan\.x\*depth,p\.y\*lens\.z\+pan\.y\*depth,/);
 function clipped(mesh,frame){
  const {camera,width,height,focal}=frame,project=sceneFn.project(camera,width,height,focal),{vertices,selected,scale}=mesh;
  let maxX=0,maxY=0,minDepth=Infinity,maxDepth=-Infinity;
  for(let i=0;i<vertices.length;i+=6){
   const p=project([0,1,2].map(k=>(vertices[i+k]-selected.center[k])*scale));
   maxX=Math.max(maxX,Math.abs(2*p.x/width-1));maxY=Math.max(maxY,Math.abs(1-2*p.y/height));
   minDepth=Math.min(minDepth,p.depth);maxDepth=Math.max(maxDepth,p.depth);
  }
  return {maxX,maxY,minDepth,maxDepth};
 }
 test(surface+' all exact selected R48 closed meshes fit reset in portrait and desktop, same marker/GL lens, deliberate zoom unchanged',()=>{
  let zoomClips=0,frames=0;const bad=[];
  for(let slot=0;slot<13;slot++){
   const mesh=recordView(slot);
   for(const [w,h] of [[200,480],[220,480],[240,480],[280,480],[320,480],[640,612],[1024,612],[1280,612]])for(const mode of ['semantic','whole','plain']){
    const x=fixture(mesh,w,h,{mode}),before={...x.scene.camera};
    assert.equal(x.scene.render(),true);assert.equal(x.frames.length,1);const f=x.frames[0];frames++;
    assert.deepEqual(f.camera,before);assert.deepEqual(x.scene.camera,before);
    assert.deepEqual([f.width,f.height],[w,h]);assert.equal(x.scene.lastProjection.focal,f.focal);
    assert.deepEqual(x.node.world,x.point,'actual selected triangle point unchanged');
    const at=sceneFn.project(f.camera,f.width,f.height,f.focal)(x.point);
    assert.equal(x.node.element.attrs.transform,'translate('+at.x+' '+at.y+')');
    assert.equal(x.node.button.style.left,at.x+'px');assert.equal(x.node.button.style.top,at.y+'px');
    const q=clipped(mesh,f);assert(q.minDepth>.1&&q.maxDepth<20,'strict depth');
    if(q.maxX>=1||q.maxY>=1)bad.push([slot,w,h,mode,q.maxX,q.maxY]);
    // The lens cannot follow camera zoom or rotation. A deliberate close
    // orbit retains the same points and really can clip: no auto-zoom-out.
    x.scene.camera={...before,yaw:25,pitch:-15,distance:1.75};const deliberate={...x.scene.camera};
    assert.equal(x.scene.render(),true);assert.equal(x.frames[1].focal,f.focal);assert.deepEqual(x.frames[1].camera,deliberate);
    assert.deepEqual(x.node.world,x.point);const z=clipped(mesh,x.frames[1]);if(z.maxX>=1||z.maxY>=1)zoomClips++;
    if(1.15*Math.max(w,h)<=2.2*Math.min(w,h))assert.equal(f.focal,1.15*Math.max(w,h),'existing fitting lens preserved');
   }
  }
  assert.equal(frames,13*8*3);assert(zoomClips>0);assert.deepEqual(bad,[],'actual selected reset projection cropped');
 });
 test(surface+' exact selected render consumes post-height stage rectangle and records the drawn size, not subsequent layout',()=>{
  const mesh=recordView(2),x=fixture(mesh,320,480,{afterWidth:220,afterPaintWidth:208});
  x.scene.draw();assert.equal(x.frames.length,1);const f=x.frames[0];
  assert.deepEqual([f.width,f.height],[220,480]);
  assert.equal(x.scene.svg.attrs.viewBox,'0 0 220 480');
  assert.equal(x.scene.lastProjection.focal,f.focal);
  assert.deepEqual(x.scene.lastDrawnSize,{width:220,height:480});
  assert.equal(x.scene.lastSemanticDraw.width,220);assert.equal(x.scene.lastSemanticDraw.height,480);
  assert.equal(x.stage.getBoundingClientRect().width,208,'newer stage width is not the previous GL draw');
  assert(Math.abs(x.scene.lastDrawnSize.width-x.stage.getBoundingClientRect().width)>.5,'existing resize observer must see mismatch');
  assert(clipped(mesh,f).maxX<1);
  // A second real draw at that newer width is correctly fitted; we do
  // not create a resize callback, camera mutation or stale frame here.
  const next=fixture(mesh,208,480);next.scene.draw();assert.equal(next.frames[0].width,208);assert(clipped(mesh,next.frames[0]).maxX<1);
 });
 test(surface+' collapsed post-layout stage never draws selected GL, generic prior symbolic lens unchanged',()=>{
  const mesh=recordView(2),x=fixture(mesh,320,480,{afterWidth:0});
  assert.equal(x.scene.render(),undefined);assert.equal(x.frames.length,0);assert.equal(x.scene.lastProjection,null);
  const ordinary=fixture(mesh,220,480,{geometryMode:'legacy-surface'});ordinary.scene.render();
  assert.equal(ordinary.frames[0].focal,1.15*480);
  const device=fixture(mesh,220,480,{level:'device'});device.scene.render();
  assert.notDeepEqual(device.node.world,device.point,'old device fallback remains schematic');
  assert.equal(device.frames[0].focal,Math.min(1.15*480,2.2*220));
 });
}


// Composition-only regression: the aspect fix can discover zero size
// after assigning the stage height, not just before scopeLayout. Preserve
// the earlier sparse binding's irreversible physical retirement here too.
for(const [surface,scenePath,renderPath] of [
 ['Native','custom_components/pilotsuite_single_action/shared_brain_scene.js','custom_components/pilotsuite_single_action/brain_anatomy_renderer.js'],
 ['App','pilotsuite/pilotsuite/web/app-panel/brain-scene-v5.js','pilotsuite/pilotsuite/web/app-panel/brain-anatomy-renderer-v1.js'],
 ['Classic mirror','pilotsuite/pilotsuite/web/brain-scene.js','pilotsuite/pilotsuite/web/app-panel/brain-anatomy-renderer-v1.js']
]){
 const s=read(scenePath),r=read(renderPath);
 const exact=new Function(cut(r,'const VOLUME_ASSET_REVISION=','async function boundedVolumeBytes').replaceAll('export function','function')+
  cut(r,'export function allocateSelectedGroupPoints(','// Deterministic representative visual points').replace('export function','function')+
  ';return {allocateSelectedGroupPoints,bindSelectedGroupPoints};')();
 const group=Object.freeze({id:'a'.repeat(32),entities:Object.freeze(['sensor.a0','sensor.a1'])}),keys=['device:'+group.id,...group.entities];
 const plan=Object.freeze({anchor:'binary_sensor.fixture',visualId:'registry:'+'a'.repeat(32),
  groups:Object.freeze([group]),members:group.entities,ungrouped:Object.freeze([])});
 const layoutMethods=new Function(cut(s,'const BRAIN_CAMERA_HOME','const brainClamp')+cut(s,'function brainPerspective(','// The named overview renderer')+
  'return {home:BRAIN_SCOPE_HOME,project:brainPerspective,Scene:class {'+cut(s,'  scopeLayout(width)','  frameScope(manual=false)')+'}};')();
 const makeNodes=()=>keys.map(key=>({button:{dataset:{brainKey:key,nodeType:key.startsWith('device:')?'device':'input'}}}));
 const stageFixture=()=>{
  const doc={hidden:false,visibilityState:'visible',defaultView:{getComputedStyle:()=>({minHeight:'480'})}},parent={isConnected:true,ownerDocument:doc};
  const stage={style:{},ownerDocument:doc,parentElement:parent,isConnected:true,hidden:false,dataset:{anatomyMini:'true'},
   hasAttribute:name=>['data-brain-primary-viewport','data-brain-complete-map'].includes(name),getBoundingClientRect:()=>({width:220,height:480})};
  const canvas={ownerDocument:doc,isConnected:true,parentElement:stage,hidden:false,getBoundingClientRect:()=>({width:218,height:478})};
  const scene=Object.assign(new layoutMethods.Scene(),{stage,view:{dataset:{brainLevel:'zone'}},scope:{anchor:null,nodes:makeNodes(),spatialOverview:false},anatomyMini:true,semanticGraph:{}});
  return {stage,canvas,scene};
 };
 test(surface+' combined post-height collapse retires previously current sparse points and cannot resurrect after restore',()=>{
  const x=stageFixture(),allocation=exact.allocateSelectedGroupPoints(0,plan);assert(allocation);
  let live=true,retired=0,draws=0,collapsed=false;const read=exact.bindSelectedGroupPoints(allocation,x.stage,x.canvas,()=>live);
  read.painted();assert(read.read(keys));x.stage.dataset.brainInteriorPlacement='true';
  x.scene.anatomyRenderer={geometryMode:'brain-volume-r48-v1',selectedInteriorPoints:(ks,g)=>read.read(ks,g),
   retireSelectedInteriorPoints(){retired++;read.retire();},draw(){draws++;throw Error('collapsed stage must not draw');}};
  x.stage.getBoundingClientRect=()=>({width:collapsed&&x.stage.style.height?0:220,height:480});
  // The actual render() first sees a positive stage. Its own actual
  // scopeLayout assigns height and sees the subsequent width of zero.
  collapsed=true;assert.equal(x.scene.render(),undefined);
  assert.equal(draws,0);assert.equal(x.scene.lastProjection,null);
  assert.equal(x.stage.dataset.brainInteriorPlacement,undefined);
  assert.equal(retired,1);
  collapsed=false;assert.equal(read.read(keys),null,'same physical renderer must stay retired after ordinary restoration');
 });
 test(surface+' combined declined direct group remains whole schematic in a narrow fitted selected frame, unchanged screen coordinates',()=>{
  const ordinary=stageFixture(),declined=stageFixture();
  let boundary=0;declined.scene.anatomyRenderer={geometryMode:'brain-volume-r48-v1',selectedInteriorPoints:()=>null,
   pointForSelectedEntity(){boundary++;throw Error('declined direct plan cannot use old boundary placement');}};
  const baseline=ordinary.scene.scopeLayout(220),fitted=declined.scene.scopeLayout(220);
  assert.equal(baseline.focal,1.15*480);assert.equal(fitted.focal,2.2*220);
  assert.equal(fitted.width,220);assert.equal(fitted.height,480);
  assert.equal(boundary,0);assert.equal(declined.stage.dataset.brainInteriorPlacement,undefined);
  const a=layoutMethods.project(layoutMethods.home,220,480,baseline.focal),b=layoutMethods.project(layoutMethods.home,220,480,fitted.focal);
  for(let i=0;i<keys.length;i++){
   const old=ordinary.scene.scope.nodes[i],next=declined.scene.scope.nodes[i],p=a(old.world),q=b(next.world);
   for(const axis of ['x','y','depth'])assert(Math.abs(p[axis]-q[axis])<1e-8,axis+' schematic projection changed');
   assert(Math.abs(p.scale*old.radius-q.scale*next.radius)<1e-8,'schematic marker radius changed');
   assert.equal(old.hitWidth,next.hitWidth);
  }
  assert.notDeepEqual(ordinary.scene.scope.nodes.map(n=>n.world),declined.scene.scope.nodes.map(n=>n.world),'lens-dependent symbolic normalization must not masquerade as fixed interior coordinates');
 });
}
