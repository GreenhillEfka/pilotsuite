'use strict';const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{test}=require('node:test');
for(const [surface,dir,renderer,sceneFile] of [['Native','../../custom_components/pilotsuite_single_action','brain_anatomy_renderer.js','shared_brain_scene.js'],['App','../pilotsuite/web/app-panel','brain-anatomy-renderer-v1.js','brain-scene-v5.js']]){
 const dirPath=path.resolve(__dirname,dir),read=n=>fs.readFileSync(path.join(dirPath,n)),src=read(renderer).toString(),start=src.indexOf('export function anatomicalSelectedPoint('),end=src.indexOf('export async function createBrainAnatomyRenderer(',start);assert(start>=0&&end>start);
 const api=new Function('VERTICES','INDEX_COUNT',src.slice(start,end).replaceAll('export function','function')+'return {anatomicalSelectedPoint,anatomicalFrontSlot};')(25894,154542);
 const points=new Float32Array(Uint8Array.from(read('brain-anatomy-vertices-v1.bin')).buffer),indices=new Uint16Array(new Uint32Array(Uint8Array.from(read('brain-anatomy-indices-v1.bin')).buffer)),segments=JSON.parse(read('brain-anatomy-segments-v1.json'));
 test(surface+' recovered every selected entity point is actual triangle centroid on its assigned packaged segment',()=>{
  assert.equal(segments.length,14);assert.equal(indices.length,154542);
  for(const row of segments.slice(0,13)){
   const range={...row,slot:row.id},scale=Math.min(1.6,1.8/Math.max(...row.extent)),positions=new Set();
   for(let i=row.start;i<row.start+row.count;i+=3){const a=indices[i]*6,b=indices[i+1]*6,c=indices[i+2]*6,u=[0,1,2].map(k=>points[b+k]-points[a+k]),v=[0,1,2].map(k=>points[c+k]-points[a+k]);if([u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]].every(x=>x===0))continue;positions.add(JSON.stringify([0,1,2].map(k=>((points[a+k]+points[b+k]+points[c+k])/3-row.center[k])*scale)));}
   for(const key of ['light.fixture','timer.fixture','automation.fixture','device:'+'a'.repeat(32)]){const p=api.anatomicalSelectedPoint(points,indices,range,row.center,scale,key);assert(p&&positions.has(JSON.stringify(p)));assert.deepEqual(api.anatomicalSelectedPoint(points,indices,range,row.center,scale,key),p);}
   assert.equal(api.anatomicalSelectedPoint(points,indices,range,row.center,scale,'coverage-group:foreign'),null);
  }
  assert.equal(api.anatomicalSelectedPoint(points,indices,{...segments[13],slot:13},segments[13].center,1,'light.fixture'),null);
 });
 test(surface+' recovered front mesh ray is exact nearest, neutral and ambiguous remain distinguishable',()=>{
  const a=[[-1,-1,0],[1,-1,0],[0,1,0]],vertices=(near,far)=>new Float32Array([...a.map(([x,y])=>[x,y,near,0,0,1]),...a.map(([x,y])=>[x,y,far,0,0,1])].flat()),ix=new Uint16Array([0,1,2,3,4,5]),ranges=[{slot:3,start:0,count:3},{slot:13,start:3,count:3}],pose={yaw:0,pitch:0,distance:5,panX:0,panY:0};
  assert.equal(api.anatomicalFrontSlot(vertices(1,0),ix,ranges,pose,400,300,300,200,150),3);assert.equal(api.anatomicalFrontSlot(vertices(0,1),ix,ranges,pose,400,300,300,200,150),13);assert.equal(api.anatomicalFrontSlot(vertices(1,1),ix,ranges,pose,400,300,300,200,150),null);
  assert.equal(api.anatomicalFrontSlot(vertices(1,0),ix,ranges,{...pose,panX:.1,panY:.1},400,300,300,240,180),3);assert.equal(api.anatomicalFrontSlot(vertices(1,0),ix,ranges,pose,400,300,300,0,0),null);
  assert.equal(api.anatomicalFrontSlot(vertices(1,0),ix,[{slot:3,start:0,count:3}],pose,400,300,300,200,150),null);
 });
 test(surface+' recovered physical surface hit accepts only trusted current assigned noninteractive marker',()=>{
  const shared=read(sceneFile).toString(),a=shared.indexOf('  overviewSurfaceMarker(event){'),b=shared.indexOf('  clearOverviewSurfaceHover(){',a);assert(a>=0&&b>a);const hitMethods=new Function('return class {'+shared.slice(a,b)+'};')().prototype,hit=hitMethods.overviewSurfaceMarker;
  const marker={dataset:{brainKey:'binary_sensor.fixture'},isConnected:true,hidden:true,disabled:false,hasAttribute:k=>k==='data-brain-zone-name',getAttribute:()=>null};const target={closest:()=>null},stage={dataset:{cameraSemanticWheel:'true',anatomyUnderlay:'true'},hasAttribute:k=>k==='data-anatomy-anchored',isConnected:true,hidden:false,ownerDocument:{hidden:false},contains:x=>x===target};
  const scene={overviewSurfaceMarkerAt:hitMethods.overviewSurfaceMarkerAt,stage,view:{hidden:false},scope:{spatialOverview:true,nodes:[{button:marker}]},anatomyRenderer:{pickOverviewSlot:()=>3},anatomyPresenceSlots:new Map([['binary_sensor.fixture',3]]),regions:{contains:x=>x===marker}};
  const event={isTrusted:true,target,clientX:12,clientY:14};assert.equal(hit.call(scene,event),marker);assert.equal(hit.call(scene,{...event,isTrusted:false}),null);assert.equal(hit.call({...scene,anatomyPresenceSlots:new Map([['binary_sensor.fixture',3],['binary_sensor.foreign',3]])},event),null);assert.equal(hit.call({...scene,anatomyRenderer:{pickOverviewSlot:()=>13}},event),null);
  target.closest=()=>({});assert.equal(hit.call(scene,event),null);target.closest=()=>null;stage.dataset.anatomyUnderlay='false';assert.equal(hit.call(scene,event),null);
 });
 test(surface+' physical mesh hover is one settled trusted mouse pick, exact passive label, no focus or zoom, sticky clear on departure',()=>{
  const shared=read(sceneFile).toString(),start=shared.indexOf('  clearOverviewSurfaceHover(){'),end=shared.indexOf('  installControls()',start);assert(start>=0&&end>start,'missing exact passive mesh hover delivery');
  const methods=new Function('return class {'+shared.slice(start,end)+'};')().prototype,hitStart=shared.indexOf('  overviewSurfaceMarker(event){'),hitEnd=shared.indexOf('  clearOverviewSurfaceHover(){',hitStart);
  const hitMethods=new Function('return class {'+shared.slice(hitStart,hitEnd)+'};')().prototype,hit=hitMethods.overviewSurfaceMarker;
  let next=0,picks=0,slot=3,left=0;const timers=new Map(),reports=[],pickedPoints=[],win={setTimeout(fn,ms){assert(ms>=100&&ms<=250);timers.set(++next,fn);return next;},clearTimeout(id){timers.delete(id);}};
  const marker={dataset:{brainKey:'binary_sensor.fixture'},isConnected:true,hidden:true,disabled:false,hasAttribute:k=>k==='data-brain-zone-name',getAttribute:()=>null,focus(){assert.fail('mesh hover must not focus');},click(){assert.fail('mesh hover must not select');},brainAnatomyHover(value){reports.push(value);}};
  const target={closest:()=>null,contains:x=>x===target},interactive={closest:()=>({})},external={closest:()=>null};
  let surfaceHit=target,documentHit;const nestedHost={shadowRoot:{elementFromPoint:()=>surfaceHit}},outerHost={contains:()=>false,closest:()=>null,shadowRoot:{elementFromPoint:()=>nestedHost}};documentHit=outerHost;
  const stage={dataset:{cameraSemanticWheel:'true',anatomyUnderlay:'true'},hasAttribute:k=>k==='data-anatomy-anchored',isConnected:true,hidden:false,ownerDocument:{hidden:false,defaultView:win,elementFromPoint:()=>documentHit},contains:x=>x===target||x===interactive,getBoundingClientRect:()=>({left,top:0,width:400,height:300})};
  const scene={clearOverviewSurfaceHover:methods.clearOverviewSurfaceHover,queueOverviewSurfaceHover:methods.queueOverviewSurfaceHover,overviewSurfaceMarker:hit,overviewSurfaceMarkerAt:hitMethods.overviewSurfaceMarkerAt,stage,view:{hidden:false},scope:{spatialOverview:true,nodes:[{button:marker}]},anatomyRenderer:{pickOverviewSlot(x,y){picks++;pickedPoints.push([x,y]);return slot;}},anatomyPresenceSlots:new Map([['binary_sensor.fixture',3]]),regions:{contains:x=>x===marker},camera:{yaw:57,pitch:9,distance:5,panX:0,panY:0},lifetime:{signal:{aborted:false}}};
  const event={isTrusted:true,pointerType:'mouse',buttons:0,target,clientX:12,clientY:14};
  const flush=()=>{const pending=[...timers.values()];timers.clear();for(const f of pending)f();};
  let dispatched;for(let i=0;i<20;i++){dispatched={...event,clientX:12+i};scene.queueOverviewSurfaceHover(dispatched);}assert.equal(timers.size,1);assert.equal(picks,0);
  // Pinned WebKit retargets the same trusted Event.target outside the nested
  // open shadow after dispatch; the actual current composed hit is unchanged.
  dispatched.target=outerHost;dispatched.clientX=1000;dispatched.clientY=1000;flush();assert.equal(picks,1);assert.deepEqual(pickedPoints,[[31,14]]);assert.deepEqual(reports,[true]);assert.equal(stage.dataset.brainSurfaceHover,'true');
  scene.clearOverviewSurfaceHover();assert.deepEqual(reports,[true,false]);assert.equal(stage.dataset.brainSurfaceHover,undefined);
  for(const bad of [{...event,isTrusted:false},{...event,pointerType:'touch'},{...event,buttons:1}])scene.queueOverviewSurfaceHover(bad);assert.equal(timers.size,0);
  target.closest=()=>({});scene.queueOverviewSurfaceHover(event);assert.equal(timers.size,0);target.closest=()=>null;
  scene.queueOverviewSurfaceHover(event);scene.camera.yaw++;flush();assert.equal(picks,1);
  scene.queueOverviewSurfaceHover(event);left++;flush();assert.equal(picks,1);
  scene.queueOverviewSurfaceHover(event);stage.ownerDocument.hidden=true;flush();assert.equal(picks,1);stage.ownerDocument.hidden=false;
  scene.queueOverviewSurfaceHover(event);scene.scope={...scene.scope};flush();assert.equal(picks,1);
  scene.queueOverviewSurfaceHover(event);scene.anatomyRenderer={pickOverviewSlot(){picks++;return slot;}};flush();assert.equal(picks,1);
  // The trusted event's old target is still connected; a new interactive
  // overlay or external document overlay now owns the same physical point.
  scene.queueOverviewSurfaceHover(event);surfaceHit=interactive;flush();assert.equal(picks,1);
  surfaceHit=target;scene.queueOverviewSurfaceHover(event);documentHit=external;flush();assert.equal(picks,1);
  documentHit=outerHost;slot=13;scene.queueOverviewSurfaceHover(event);flush();assert.equal(picks,2);assert.deepEqual(reports,[true,false]);
  slot=3;scene.queueOverviewSurfaceHover(event);scene.clearOverviewSurfaceHover();flush();assert.equal(picks,2);
 });
 test(surface+' overview focus delivery keeps exact marker/surface/focus identities and ignores late clears',()=>{
  const src=read(surface==='Native'?'native_brain.js':'brain-v7.js').toString(),a=src.indexOf('function brainOverviewFocusDelivery('),b=src.indexOf('export function mountNativeBrain(',a);assert(a>=0&&b>a);
  const make=new Function(src.slice(a,b)+';return brainOverviewFocusDelivery;')(),seen=[],api=make(row=>seen.push(row?.key??null)),aRow={key:'a'},bRow={key:'b'},cRow={key:'c'},foreign={key:'other'};
  api.focus(aRow,true);api.surface(bRow,true);api.marker(cRow,true);api.surface(bRow,false);api.marker(foreign,false);api.marker(cRow,false);api.surface(bRow,true);api.focus(aRow,false);api.surface(bRow,false);
  assert.deepEqual(seen,['a','b','c','a','b',null]);
 });
}
