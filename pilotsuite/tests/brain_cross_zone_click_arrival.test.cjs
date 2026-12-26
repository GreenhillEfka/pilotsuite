'use strict';
// Run the actual output-node/marker/arrival methods in isolation.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const s=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/native_brain.js'),'utf8');
const slice=(a,b)=>{const start=s.indexOf(a),end=s.indexOf(b,start);assert(start>=0&&end>start);return s.slice(start,end);};
const extract=slice('  function flyToArrivedZone(','  const searchResultKeys=')+
 slice('  function cancelSearchFlight(){','  function clearSearchSelection(){')+
 slice('  const destination=','  const graph=')+
 slice('  const marker=(node,index)=>{','  // A local chooser');
// Include the complete actual list entry, including the independent local
// sensor history binding. The next helper-entry branch is the exact boundary.
const listBinding=slice('          const entry=button(li,text,()=>node.quick?showSensor(node.quick,true):node.open(entry));','          if(node.binding)entry.dataset.brainHelperEntry=node.key;');
const bindEntry=(ctx,node)=>{ctx.testListNode=node;return vm.runInContext('((node)=>{'+listBinding+';return entry;})(testListNode)',ctx);};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({embedded=false,authority=true}={}){
 const source={key:'binary_sensor.source',label:'Source'},target={key:'binary_sensor.target',label:'Target'},clean=[source,target],
  rule={entity:'automation.fixture',targets:['light.fixture'],target_zones:{'light.fixture':target.key}},drills=[],flights=[];
 let release;
 const scene={manualCameraRevision:0,cancelFlight(){},flyTo(key,options){flights.push({key,options});return true;}};
 const view={isConnected:true,contains:origin=>origin.isConnected===true};
 const ctx={clean,zone:source,rules:[rule],selected:rule,selectedDevice:null,selectedSensor:null,searchGeneration:0,scene,view,
  selectionScopeCurrent:anchor=>ctx.authority&&ctx.zone?.key===anchor,authority,clearSceneSearchCard(){},
  embedded,memberName:id=>id,onDrill(anchor){drills.push(anchor);return new Promise(resolve=>release=resolve);},
  regions:{contains:origin=>origin.isConnected===true},button(container,label,fn){return{isConnected:true,dataset:{},style:{},setAttribute(){},onclick:fn};},
  scopedCameras:[],fans:[],deepCameras:new Map(),inlineEntityDetailsMode:null,chosenHitMarker:null,
  hitAuthorized:()=>ctx.authority&&view.isConnected,hitVisible:marker=>marker.isConnected===true};
 vm.createContext(ctx);vm.runInContext(extract+'\n;this.outputNode=outputNode;this.marker=marker',ctx);
 const node=ctx.outputNode(rule,'light.fixture'),marker=ctx.marker(node,0);
 ctx.li={};ctx.text='Exact configured target';
 const entry=bindEntry(ctx,node);
 return {ctx,node,marker,entry,source,target,rule,scene,drills,flights,arrive:async()=>{ctx.zone=target;ctx.selected=null;release();await tick();}};
}
test('trusted mapped cross-zone marker uses exactly one existing drill then camera arrival',async()=>{
 const f=fixture();f.marker.onclick({isTrusted:true});
 assert.deepEqual(f.drills,[f.target.key]);assert.equal(f.flights.length,0);
 await f.arrive();
 assert.equal(f.flights.length,1);assert.equal(f.flights[0].key,null);assert.equal(f.flights[0].options.current(),true);
});
test('programmatic and embedded target retain existing single navigation without arrival flight',async()=>{
 for(const embedded of [false,true]){
  const f=fixture({embedded});f.marker.onclick({isTrusted:embedded});
  assert.deepEqual(f.drills,[f.target.key]);await f.arrive();assert.equal(f.flights.length,0);
 }
});
test('pending arrival does not fly after manual change, authority withdrawal or newer navigation',async()=>{
 for(const cancel of [f=>f.scene.manualCameraRevision++,f=>f.ctx.authority=false,f=>f.ctx.searchGeneration++]){
  const f=fixture();f.marker.onclick({isTrusted:true});cancel(f);await f.arrive();
  assert.deepEqual(f.drills,[f.target.key]);assert.equal(f.flights.length,0);
 }
});
test('trusted named row and exact overlap chooser share one arrival; untrusted row retains original navigation',async()=>{
 for(const choose of [f=>f.entry.onclick({isTrusted:true}),f=>{f.ctx.chosenHitMarker=f.marker;f.marker.onclick({isTrusted:false});}]){
  const f=fixture();choose(f);await f.arrive();
  assert.deepEqual(f.drills,[f.target.key]);assert.equal(f.flights.length,1);
 }
 const f=fixture();f.entry.onclick({isTrusted:false});await f.arrive();
 assert.deepEqual(f.drills,[f.target.key]);assert.equal(f.flights.length,0);
});
test('retired or replaced source cannot start a deliberate scoped target drill',()=>{
 for(const invalidate of [f=>f.marker.isConnected=false,f=>f.ctx.authority=false,f=>f.ctx.rules=[],f=>f.rule.target_zones['light.fixture']='binary_sensor.source']){
  const f=fixture();invalidate(f);f.marker.onclick({isTrusted:true});
  assert.deepEqual(f.drills,[]);assert.equal(f.flights.length,0);
 }
});
test('current authorized named list remains navigable with no reachable map',async()=>{
 const f=fixture();f.ctx.hitAuthorized=()=>false;
 f.entry.onclick({isTrusted:true});await f.arrive();
 assert.deepEqual(f.drills,[f.target.key]);assert.equal(f.flights.length,0);
});
test('independent deliberate sensor-history list binding cannot become a cross-zone navigation',async()=>{
 const f=fixture(),history=[],fallback=[],notOpened=[];
 const row={entity:'sensor.fixture',unit:'°C'};
 f.ctx.prepareSensorHistory=()=>{throw Error('not a cross-zone callback');};
 f.ctx.launchSensorHistory=(item,origin,event)=>history.push({item,origin,event});
 f.ctx.showSensor=(item,fromIndex)=>fallback.push({item,fromIndex});
 const ordinary=bindEntry(f.ctx,f.node),event={isTrusted:true};
 assert.equal(ordinary.dataset.brainSensorHistoryLaunch,undefined);ordinary.onclick(event);await f.arrive();
 assert.deepEqual(f.drills,[f.target.key]);assert.equal(f.flights.length,1);assert.deepEqual(history,[]);assert.deepEqual(fallback,[]);
 // Even a synthetic test row carrying both hints cannot use its target-zone
 // callback when the actual entry is a local sensor-history launch.
 const local={key:row.entity,quick:row,targetZone:f.source.key,open:()=>notOpened.push(true)};
 const quick=bindEntry(f.ctx,local);assert.equal(quick.dataset.brainSensorHistoryLaunch,row.entity);const click={isTrusted:true};quick.onclick(click);
 assert.deepEqual(history,[{item:row,origin:quick,event:click}]);assert.deepEqual(fallback,[]);assert.deepEqual(notOpened,[]);assert.deepEqual(f.drills,[f.target.key]);assert.equal(f.flights.length,1);
 f.ctx.prepareSensorHistory=null;const legacy=bindEntry(f.ctx,local);assert.equal(legacy.dataset.brainSensorHistoryLaunch,row.entity);legacy.onclick({isTrusted:true});
 assert.deepEqual(fallback,[{item:row,fromIndex:true}]);assert.equal(history.length,1);assert.deepEqual(notOpened,[]);assert.deepEqual(f.drills,[f.target.key]);assert.equal(f.flights.length,1);
});
const staleCrossZoneCases=[['detached origin',(f,node)=>node.isConnected=false],['authority withdrawal',f=>f.ctx.authority=false],
 ['replaced rule roster',f=>f.ctx.rules=[]],['changed target mapping',f=>f.rule.target_zones['light.fixture']='binary_sensor.source'],
 ['changed selected zone',f=>f.ctx.zone=f.target],['removed configured target',f=>f.rule.targets=[]],['missing source scope callback',f=>f.ctx.selectionScopeCurrent=null]];
for(const [cause,invalidate] of staleCrossZoneCases)for(const mode of ['untrusted marker','untrusted list','embedded marker','trusted marker','trusted list']){
 test(`${mode} denies ${cause} before any cross-zone drill`,()=>{
  const f=fixture({embedded:mode==='embedded marker'}),node=mode.endsWith('list')?f.entry:f.marker;
  invalidate(f,node);node.onclick({isTrusted:mode.startsWith('trusted')});assert.deepEqual(f.drills,[]);assert.equal(f.flights.length,0);
 });
}
