const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const source=name=>fs.readFileSync(path.resolve(__dirname,'../pilotsuite/pilotsuite/web',name),'utf8');
const data=js=>'data:text/javascript;base64,'+Buffer.from(js).toString('base64');
const modules=import(data(source('legacy-habitus-session.js').replace('./legacy-habitus-observer.js',data(source('legacy-habitus-observer.js')))));
const anchor='binary_sensor.office',light='light.direct',group='light.group',inherited='light.inherited';
const known=(entity_id,state,attributes={})=>({entity_id,state,attributes});
function harness(make){
  let active=true,time=10,notices=null,stopped=0,watched=0;
  const calls=[];
  const row=(entity_id,id,labels,platform='protocol_test')=>({entity_id,id,labels,platform});
  const entries={
   [anchor]:row(anchor,'anchor-id',['habitus_zone','office']),
   [light]:row(light,'light-id',['office','lighting']),
   [group]:row(group,'group-id',['office'],'group'),
   [inherited]:row(inherited,'inherited-id',['lighting']),
  };
  const state={
   [anchor]:known(anchor,'off',{device_class:'occupancy'}),[light]:known(light,'off'),
   [group]:known(group,'off',{entity_id:[light]}),[inherited]:known(inherited,'off'),
  };
  const args={anchor,ids:[light],durationMs:300000,isCurrent:()=>active};
  const session=make({
    getState:id=>state[id],isCurrent:()=>active,now:()=>time,
    callWS:async request=>{
      calls.push(request);
      if(request.type==='pilotsuite_single_action/workspace')return {zone:'Office',presence:state[anchor].state,
       members:[{entity:light},{entity:group},{entity:inherited},{entity:'switch.not-observed'}]};
      if(request.type==='config/entity_registry/get_entries')return entries;
      throw Error('unexpected command');
    },
    watchRegistry:invalidate=>{watched++;notices=invalidate;
      return {ready:Promise.resolve(true),stop:()=>{stopped++;}};},
  });
  const changed=(entity_id,to,at,overrides)=>{
    time=at;const old_state=state[entity_id],new_state=known(entity_id,to,old_state?.attributes);
    session.stateChanged({entity_id,old_state,new_state,...overrides});state[entity_id]=new_state;
  };
  return {session,args,calls,entries,state,changed,invalidate:()=>notices?.(),
   time:value=>{time=value;},hide:()=>{active=false;session.cancel();},stopped:()=>stopped,watched:()=>watched};
}
test('exact explicit scope retains only direct unambiguous readable light IDs',async()=>{
 const {createLegacyHabitusSession}=await modules,h=harness(createLegacyHabitusSession);
 assert.deepEqual(h.calls,[]);assert.equal(h.watched(),0);
 assert.deepEqual(await h.session.prepare(h.args),[light]);
 assert.equal(h.watched(),0);
 assert.deepEqual(h.calls,[{type:'pilotsuite_single_action/workspace',anchor},
  {type:'config/entity_registry/get_entries',entity_ids:[anchor,light,group,inherited]}]);
 h.entries[anchor].labels.push('unproven-extra');
 assert.equal(await h.session.prepare(h.args),null);
});
test('finite exact same-scope observation preserves the one explicit aggregate and detaches watchers',async()=>{
 const {createLegacyHabitusSession}=await modules,h=harness(createLegacyHabitusSession);
 const task=await h.session.begin(h.args);assert.ok(task);assert.equal(h.watched(),1);
 h.changed(anchor,'on',1000);h.changed(light,'on',8000);h.changed(inherited,'on',9000);
 h.time(300010);
 assert.deepEqual(await task.finish(),{presenceStarts:1,lightOns:1,completePresenceWindows:1,windowsWithLightOn:1});
 assert.equal(h.stopped(),1);
});
test('registry invalidation, disconnection/hidden, torn stream or changed scope discards entirely',async()=>{
 const {createLegacyHabitusSession}=await modules;
 for(const lose of [h=>h.invalidate(),h=>h.hide(),h=>h.changed(light,'on',8000,{old_state:null}),
  h=>{h.entries[light].id='changed-other-entry';}]){
  const h=harness(createLegacyHabitusSession),task=await h.session.begin(h.args);
  assert.ok(task);h.changed(anchor,'on',1000);lose(h);h.time(300010);
  assert.equal(await task.finish(),null);assert.equal(h.stopped(),1);
 }
});
test('stale prepared IDs, unauthorized group choice, incomplete baseline and early finish are rejected',async()=>{
 const {createLegacyHabitusSession}=await modules,h=harness(createLegacyHabitusSession);
 assert.equal(await h.session.begin({...h.args,ids:[group]}),null);
 h.state[light].state='unavailable';
 assert.equal(await h.session.begin(h.args),null);
 h.state[light].state='off';
 const valid=await h.session.begin(h.args);
 assert.equal(await valid.finish(),null);
});
test('scene preview uses two identical exact checks, preserves explicit OFF and valid brightness, never writes',async()=>{
 const {captureLegacySceneSnapshot}=await modules;
 const high='light.high';
 const rows={[anchor]:known(anchor,'on',{device_class:'occupancy'}),[light]:known(light,'off',{brightness:88}),
  [high]:known(high,'on',{brightness:179})};
 const reg=Object.fromEntries([anchor,light,high].map((id,i)=>[id,{id:'id'+i,entity_id:id,
  labels:id===anchor?['habitus_zone','office']:['office'],platform:'protocol_test'}]));
 let reads=0,after=null,valid=true;
 const args={anchor,isCurrent:()=>valid,getState:id=>rows[id],callWS:async req=>{
  if(req.type==='pilotsuite_single_action/workspace')return {zone:'Office',presence:'on',members:[{entity:high},{entity:light}]};
  assert.equal(req.type,'config/entity_registry/get_entries');
  assert.deepEqual(req.entity_ids,[anchor,light,high]);
  if(++reads===2)after?.();
  return reg;
 }};
 assert.deepEqual(await captureLegacySceneSnapshot(args),[{entity:light,state:'off'},{entity:high,state:'on',brightness:179}]);
 assert.equal(reads,2);
 reads=0;after=()=>{rows[high]=known(high,'on',{brightness:179});};
 assert.equal(await captureLegacySceneSnapshot(args),null,'even same text from a replaced state is not a stable capture');
 reads=0;after=()=>{valid=false;};
 assert.equal(await captureLegacySceneSnapshot(args),null);
});
test('timeline reads only exact direct zone states in a bounded window, then revalidates the scope',async()=>{
 const {readLegacyZoneActivity}=await modules;
 const {normalizeLegacyZoneHistory:normalize}=await import(data(source('legacy-zone-history.js')));
 const end=Date.UTC(2026,0,1,12),rows={[anchor]:known(anchor,'on',{device_class:'occupancy',friendly_name:'Office'}),
  [light]:known(light,'on',{friendly_name:'Lampe'}),[inherited]:known(inherited,'on')};
 const entries=Object.fromEntries([anchor,light,inherited].map((id,i)=>[id,{id:'id'+i,entity_id:id,
  labels:id===anchor?['habitus_zone','office']:id===light?['office']:['elsewhere'],platform:'protocol_test'}]));
 let reads=0,after=null,probes=0;
 const options={anchor,isCurrent:()=>true,wall:()=>end,getState:id=>rows[id],normalize,callWS:async req=>{
  if(req.type==='pilotsuite_single_action/workspace')return {zone:'Office',presence:'on',members:[{entity:light},{entity:inherited}]};
  if(req.type==='config/entity_registry/get_entries'){++probes;return entries;}
  assert.deepEqual(req,{type:'history/history_during_period',start_time:'2026-01-01T10:00:00.000Z',
   end_time:'2026-01-01T12:00:00.000Z',entity_ids:[anchor,light],
   include_start_time_state:false,minimal_response:true,no_attributes:true,significant_changes_only:false});
  ++reads;
  after?.();
  return {[light]:[{s:'off',lu:(end-3000)/1000},{s:'on',lu:(end-2000)/1000}]};
 }};
 const result=await readLegacyZoneActivity(options);
 assert.deepEqual(result,{zone:anchor,timeline:[{at:'2026-01-01T11:59:58.000Z',label:'Lampe · Ein',kind:'Beobachtet',original:{entity:light,registry:'id1'}}],actions:[],gaps:1,truncated:false,dimLights:[{entity:light,registry:'id1',name:'Lampe'}]});
 assert.equal(reads,1);assert.equal(probes,2);
 after=()=>{entries[light].labels=['elsewhere'];};
 assert.equal(await readLegacyZoneActivity(options),null);
 assert.equal(reads,2);assert.equal(probes,4);
});
test('timeline omits only verified unavailable lights, reports coverage gaps, retains strict other scopes',async()=>{
 const {readLegacyZoneActivity,inspectLegacyHabitusScope}=await modules;
 const {normalizeLegacyZoneHistory:normalize}=await import(data(source('legacy-zone-history.js')));
 const missing='light.currently_unavailable',end=Date.UTC(2026,0,1,12),rows={
  [anchor]:known(anchor,'on',{device_class:'occupancy'}),[light]:known(light,'off'),[missing]:known(missing,'unknown')};
 const entries=Object.fromEntries([anchor,light,missing].map((id,i)=>[id,{id:'id'+i,entity_id:id,
  labels:id===anchor?['habitus_zone','office']:['office'],platform:'protocol_test'}]));
 let reads=0,after=null,active=true,empty=false,denied=false;
 const options={anchor,isCurrent:()=>active,wall:()=>end,getState:id=>rows[id],normalize,callWS:async req=>{
  if(req.type==='pilotsuite_single_action/workspace')return {zone:'Office',presence:'on',members:[{entity:light},{entity:missing}]};
  if(req.type==='config/entity_registry/get_entries')return entries;
  assert.deepEqual(req,{type:'history/history_during_period',start_time:'2026-01-01T10:00:00.000Z',
   end_time:'2026-01-01T12:00:00.000Z',entity_ids:[anchor,light],
   include_start_time_state:false,minimal_response:true,no_attributes:true,significant_changes_only:false});
  ++reads;after?.();if(denied)throw Error('Recorder refused');
  return empty?{}:{[light]:[{s:'off',lu:(end-3000)/1000},{s:'on',lu:(end-2000)/1000}]};
 }};
 assert.equal(await inspectLegacyHabitusScope(options),null,'other observation/snapshot scopes remain strict');
 assert.equal(reads,0);
 const partial=await readLegacyZoneActivity(options);
 assert.equal(partial.omitted,1);assert.equal(partial.gaps,2);assert.equal(partial.timeline.length,1);
 assert.deepEqual(partial.dimLights.map(row=>row.entity),[light]);assert.deepEqual(partial.actions,[]);
 assert.equal(reads,1);
 empty=true;const noEvents=await readLegacyZoneActivity(options);
 assert.equal(noEvents.timeline.length,0);assert.equal(noEvents.omitted,1);assert.equal(noEvents.gaps,3);
 denied=true;assert.equal(await readLegacyZoneActivity(options),null);denied=false;
 after=()=>{entries[missing].id='changed-entry';};assert.equal(await readLegacyZoneActivity(options),null,'changed excluded identity invalidates scope');
 after=()=>{rows[missing].state='off';};assert.equal(await readLegacyZoneActivity(options),null,'newly available member is not treated as part of prior scope');
 rows[missing].state='unavailable';after=()=>{active=false;};assert.equal(await readLegacyZoneActivity(options),null,'disconnect discards late reply');
 active=true;after=null;const before=reads;delete entries[missing];
 assert.equal(await readLegacyZoneActivity(options),null,'missing registry identity must never be treated as an ordinary unavailable light');
 assert.equal(reads,before);
});
test('return-gap bins compare only completed in-window off→on pairs and native minute grid',async()=>{
 const {legacyMinuteGrid,createReturnGapObservation}=await modules;
 const grid=legacyMinuteGrid(10,[5,30,1]);
 assert.equal(legacyMinuteGrid(10,[5,30,60]),null);
 assert.deepEqual(legacyMinuteGrid(5,[5,30,2]).map(r=>r.eligible),[false,false,true,false,true]);
 let obs=createReturnGapObservation({initial:'off',deadline:900000,grid});
 assert.ok(obs.read({before:'off',after:'on',at:10})); // starts before observation, no left boundary
 assert.ok(obs.read({before:'on',after:'off',at:1000}));
 assert.ok(obs.read({before:'off',after:'on',at:511000}));
 assert.ok(obs.read({before:'on',after:'off',at:700000})); // still off at deadline, no return
 const result=obs.finish(900000);
 assert.equal(result.observed,1);
 assert.deepEqual(result.variants.map(row=>row.covered),[0,1,1,1,1]);
 obs=createReturnGapObservation({initial:'off',deadline:900000,grid});
 obs.read({before:'off',after:'on',at:1000});
 const empty=obs.finish(900000);
 assert.equal(empty.observed,0);
 assert.deepEqual(empty.variants.map(row=>row.covered),Array(5).fill(null));
 obs=createReturnGapObservation({initial:'on',deadline:900000,grid});
 assert.equal(obs.read({before:'off',after:'on',at:1000}),false);
 assert.equal(obs.finish(900000),null);
});

test('timeline Original requires the same exact directly assigned, readable light and registry identity',async()=>{
 const {resolveLegacyTimelineOriginal}=await modules;
 const calls=[];
 const scope={anchor,entity:light,registry:'light-registry',isCurrent:()=>true,getState:id=>
  id===anchor?known(id,'on',{device_class:'occupancy'}):known(id,'on')};
 const entries={
  [anchor]:{id:'presence',entity_id:anchor,platform:'protocol_test',labels:['habitus_zone','office']},
  [light]:{id:'light-registry',entity_id:light,platform:'protocol_test',labels:['office']},
 };
 scope.callWS=async request=>{
  calls.push(request.type);
  return request.type==='pilotsuite_single_action/workspace'?{zone:'Office',presence:'on',members:[{entity:light}]}:entries;
 };
 assert.equal(await resolveLegacyTimelineOriginal(scope),true);
 assert.deepEqual(calls,['pilotsuite_single_action/workspace','config/entity_registry/get_entries']);
 entries[light].id='replaced-bulb';
 assert.equal(await resolveLegacyTimelineOriginal(scope),false);
 entries[light].id='light-registry';entries[light].labels=['elsewhere'];
 assert.equal(await resolveLegacyTimelineOriginal(scope),false);
 assert.equal(await resolveLegacyTimelineOriginal({...scope,entity:anchor}),false);
});

test('temporary scene comparison is limited to exact scope and does not invent a brightness match',async()=>{
 const {compareLegacySceneSnapshots:compare}=await modules;
 const scope={direct:[light,group],identities:['anchor','entry','other'],tag:'office'};
 const initial={scope,rows:[{entity:light,state:'on'},{entity:group,state:'off'}]};
 const current={scope,rows:[{entity:light,state:'on',brightness:179},{entity:group,state:'on'}]};
 assert.deepEqual(compare(initial,current).map(row=>row.kind),['unknown','different']);
 assert.equal(compare(initial,{...current,scope:{...scope,identities:['anchor','replacement','other']}}),null);
 assert.deepEqual(compare(initial,initial).map(row=>row.kind),['unknown','same']);
});

test('passive scene display uses fresh explicit registered scope beyond strict capture; never creates a snapshot proof',async()=>{
 const {readLegacyLightDisplay,captureLegacySceneSnapshot}=await modules;
 const ids=Array.from({length:8},(_,i)=>'light.fixture_'+i),areas=[{area_id:'office-area',labels:['office']},{area_id:'bath-area',labels:['bath']}];
 const labels=['office','bath','habitus_zone','lighting'].map(label_id=>({label_id}));
 const states={[anchor]:known(anchor,'on',{device_class:'occupancy'})},registry={[anchor]:{entity_id:anchor,id:'anchor',platform:'fixture',area_id:'office-area',labels:['habitus_zone','office','lighting']}};
 for(const [i,id] of ids.entries()){
  registry[id]={entity_id:id,id:'registry'+i,labels:['office',...(i===7?['bath']:[])],platform:i===6?'group':'fixture'};
  states[id]=known(id,i===5?'unavailable':i%2?'on':'off',i===4?{restored:true}:i===3?{assumed_state:true}:{brightness:180});
 }
 let active=true,reads=0,after=null,denied=false;
 const options={anchor,isCurrent:()=>active,getState:id=>states[id],callWS:async req=>{
  if(req.type.endsWith('/workspace'))return {anchor,zone:'Test',members:ids.map(entity=>({entity})),presence:'on'};
  if(req.type==='config/entity_registry/get_entries'){assert.deepEqual(req.entity_ids,[anchor,...ids]);return registry;}
  if(req.type==='config/area_registry/list'){if(denied)throw Error('denied');return areas;}
  if(req.type==='config/label_registry/list'){if(++reads===2)after?.();return labels;}
  throw Error('unexpected command');
 }};
 assert.equal(await captureLegacySceneSnapshot(options),null);
 const result=await readLegacyLightDisplay(options);
 assert.equal(result.displayOnly,true);assert.equal(result.compare,undefined);assert.equal(result.rows.length,8);
 assert.deepEqual(result.rows.map(row=>row.availability),['current','current','current','unconfirmed','unconfirmed','unavailable','aggregate','shared']);
 assert.equal(result.rows[7].state,'on');assert.equal(result.rows[1].brightness,180);
 registry[anchor].labels.pop();assert.equal((await readLegacyLightDisplay(options)).rows.length,8);registry[anchor].labels.push('lighting');
 const prior=registry[ids[0]];delete registry[ids[0]];assert.equal(await readLegacyLightDisplay(options),null);registry[ids[0]]=prior;
 areas.push({area_id:'other-office',labels:['office']});assert.equal(await readLegacyLightDisplay(options),null);areas.pop();
 registry[anchor].labels.push('bath');assert.equal(await readLegacyLightDisplay(options),null);registry[anchor].labels.pop();
 registry[anchor].labels.push('unknown-label');assert.equal(await readLegacyLightDisplay(options),null);registry[anchor].labels.pop();
 denied=true;assert.equal(await readLegacyLightDisplay(options),null);denied=false;
 reads=0;after=()=>{states[ids[0]]=known(ids[0],'off');};assert.equal(await readLegacyLightDisplay(options),null);
 reads=0;after=()=>{active=false;};assert.equal(await readLegacyLightDisplay(options),null);
});

test('Recorder return gaps break same-state new last_changed and preserve genuine attributes-only repeats',async()=>{
 const {legacyMinuteGrid,compareRecordedReturnGaps}=await modules;
 const start=Date.UTC(2026,0,1,10),end=start+7200000,grid=legacyMinuteGrid(10,[5,30,1]);
 const at=minute=>start+minute*60000;
 for(const compressed of [false,true]){
  const row=(minute,state,changed=minute,attrs={device_class:'presence'})=>compressed?
   {s:state,lu:at(minute)/1000,a:attrs,...(changed===minute?{}:{lc:at(changed)/1000})}:
   {entity_id:anchor,state,last_updated:new Date(at(minute)).toISOString(),last_changed:new Date(at(changed)).toISOString(),attributes:attrs};
  const compare=rows=>compareRecordedReturnGaps({[anchor]:rows},{anchor,start,end,grid});
  for(const changed of [1,3]){
   const result=compare([row(0,'on'),row(1,'off'),row(3,'off',changed),row(9,'on'),
    row(12,'off'),row(23,'on')]);
   assert.deepEqual([result.observed,result.gaps],changed===1?[2,0]:[1,1]);
   assert.deepEqual(result.variants.map(item=>item.covered),changed===1?[1,1,1,2,2]:[0,0,0,1,1]);
  }
  const seeded=compare([row(0,'on'),row(1,'on',1),row(3,'off'),row(9,'on')]);
  assert.deepEqual([seeded.observed,seeded.gaps],[1,1]);
  const safe=compare([row(0,'on'),row(1,'off'),row(3,'off',1),row(3,'off',1),row(9,'on')]);
  assert.deepEqual([safe.observed,safe.gaps],[1,0]);
 }
});
test('Recorder return gaps still exclude interrupted, restored, contradictory and open intervals',async()=>{
 const {legacyMinuteGrid,compareRecordedReturnGaps}=await modules;
 const start=Date.UTC(2026,0,1,10),end=start+7200000,grid=legacyMinuteGrid(10,[5,30,1]);
 const row=(minute,state,changed=minute,a={device_class:'occupancy'})=>({
  s:state,lu:(start+minute*60000)/1000,a,...(changed===minute?{}:{lc:(start+changed*60000)/1000})});
 const compare=rows=>compareRecordedReturnGaps({[anchor]:rows},{anchor,start,end,grid});
 const got=compare([row(0,'off'),row(3,'on'),row(4,'off'),row(6,'unknown'),row(7,'on'),
  row(8,'off'),row(10,'on',10,{device_class:'occupancy',restored:true}),row(12,'on'),
  row(13,'off'),row(15,'on'),row(15,'off'),row(16,'on'),row(20,'off'),row(21,'off',20),
  row(29,'on'),row(30,'off')]);
 assert.deepEqual([got.observed,got.gaps],[1,3]);
 assert.deepEqual(got.variants.map(item=>item.covered),[0,1,1,1,1]);
 for(const rows of [[row(2,'off'),row(3,'on')],[row(2,'on'),row(3,'off')],[]]){
  const result=compare(rows);
  assert.equal(result.observed,0);assert(result.variants.every(item=>item.covered===null));
 }
 assert.equal(compare([row(3,'on'),row(2,'off')]),null);
 assert.equal(compare([row(1,'on',2)]),null);
 assert.equal(compare([row(121,'on')]),null);
});

// Frozen canonical vectors from exact bb30f5ed afterrun_return_gaps.py.
test('direct normalized afterrun comparator matches canonical observed-gap goldens with one shared fold',async()=>{
 const {compareRecordedReturnGaps}=await modules;
 const start_us=1767261600123456,end_us=start_us+7200000000,contract='pilotsuite/afterrun-observed-gaps/1';
 const cases=[{"name":"ordinary","rows":[[0,"on"],[60000000,"off"],[540000000,"on"],[720000000,"off"],[1380000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":2,"gaps":0,"initial_sample":true,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":1},{"offset":-1,"minutes":9,"eligible":true,"covered":1},{"offset":0,"minutes":10,"eligible":true,"covered":1},{"offset":1,"minutes":11,"eligible":true,"covered":2},{"offset":2,"minutes":12,"eligible":true,"covered":2}],"selected":{"minutes":11,"eligible":true,"covered":2}}},{"name":"selected beyond nearby","candidate":20,"rows":[[0,"on"],[60000000,"off"],[1500000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":1,"gaps":0,"initial_sample":true,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":0},{"offset":-1,"minutes":9,"eligible":true,"covered":0},{"offset":0,"minutes":10,"eligible":true,"covered":0},{"offset":1,"minutes":11,"eligible":true,"covered":0},{"offset":2,"minutes":12,"eligible":true,"covered":0}],"selected":{"minutes":20,"eligible":true,"covered":0}}},{"name":"right-edge return excluded","rows":[[0,"on"],[6720000000,"off"],[7200000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":0,"gaps":0,"initial_sample":true,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":null},{"offset":-1,"minutes":9,"eligible":true,"covered":null},{"offset":0,"minutes":10,"eligible":true,"covered":null},{"offset":1,"minutes":11,"eligible":true,"covered":null},{"offset":2,"minutes":12,"eligible":true,"covered":null}],"selected":{"minutes":11,"eligible":true,"covered":null}}},{"name":"sub-millisecond beyond threshold","rows":[[0,"on"],[60000000,"off"],[540000400,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":1,"gaps":0,"initial_sample":true,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":0},{"offset":-1,"minutes":9,"eligible":true,"covered":1},{"offset":0,"minutes":10,"eligible":true,"covered":1},{"offset":1,"minutes":11,"eligible":true,"covered":1},{"offset":2,"minutes":12,"eligible":true,"covered":1}],"selected":{"minutes":11,"eligible":true,"covered":1}}},{"name":"prestart observed baseline","rows":[[-60000000,"on"],[60000000,"off"],[540000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":1,"gaps":0,"initial_sample":true,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":1},{"offset":-1,"minutes":9,"eligible":true,"covered":1},{"offset":0,"minutes":10,"eligible":true,"covered":1},{"offset":1,"minutes":11,"eligible":true,"covered":1},{"offset":2,"minutes":12,"eligible":true,"covered":1}],"selected":{"minutes":11,"eligible":true,"covered":1}}},{"name":"last prestart unknown makes gap uncertain","rows":[[-60000000,"on"],[-30000000,"unknown"],[60000000,"off"],[540000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":0,"gaps":0,"initial_sample":false,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":null},{"offset":-1,"minutes":9,"eligible":true,"covered":null},{"offset":0,"minutes":10,"eligible":true,"covered":null},{"offset":1,"minutes":11,"eligible":true,"covered":null},{"offset":2,"minutes":12,"eligible":true,"covered":null}],"selected":{"minutes":11,"eligible":true,"covered":null}}},{"name":"left edge only seed","rows":[[0,"off"],[30000000,"on"],[60000000,"off"],[540000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":1,"gaps":0,"initial_sample":true,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":1},{"offset":-1,"minutes":9,"eligible":true,"covered":1},{"offset":0,"minutes":10,"eligible":true,"covered":1},{"offset":1,"minutes":11,"eligible":true,"covered":1},{"offset":2,"minutes":12,"eligible":true,"covered":1}],"selected":{"minutes":11,"eligible":true,"covered":1}}},{"name":"unknown restored assumed duplicates and open excluded","rows":[[0,"off"],[180000000,"on"],[240000000,"off"],[360000000,"unknown"],[420000000,"on"],[480000000,"off"],[600000000,"on",600000000,{"device_class":"presence","restored":true}],[720000000,"on"],[780000000,"off"],[900000000,"on"],[900000000,"off"],[960000000,"on"],[1200000000,"off"],[1260000000,"off",1200000000],[1740000000,"on"],[1800000000,"off"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":1,"gaps":3,"initial_sample":true,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":0},{"offset":-1,"minutes":9,"eligible":true,"covered":1},{"offset":0,"minutes":10,"eligible":true,"covered":1},{"offset":1,"minutes":11,"eligible":true,"covered":1},{"offset":2,"minutes":12,"eligible":true,"covered":1}],"selected":{"minutes":11,"eligible":true,"covered":1}}},{"name":"assumed marker breaks open interval","rows":[[0,"on"],[60000000,"off"],[180000000,"on",180000000,{"device_class":"occupancy","assumed_state":true}],[240000000,"on"],[300000000,"off"],[360000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":1,"gaps":1,"initial_sample":true,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":1},{"offset":-1,"minutes":9,"eligible":true,"covered":1},{"offset":0,"minutes":10,"eligible":true,"covered":1},{"offset":1,"minutes":11,"eligible":true,"covered":1},{"offset":2,"minutes":12,"eligible":true,"covered":1}],"selected":{"minutes":11,"eligible":true,"covered":1}}},{"name":"same changed genuine attributes repeat","rows":[[0,"on"],[60000000,"off"],[180000000,"off",60000000],[540000000,"on"],[720000000,"off"],[1380000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":2,"gaps":0,"initial_sample":true,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":1},{"offset":-1,"minutes":9,"eligible":true,"covered":1},{"offset":0,"minutes":10,"eligible":true,"covered":1},{"offset":1,"minutes":11,"eligible":true,"covered":2},{"offset":2,"minutes":12,"eligible":true,"covered":2}],"selected":{"minutes":11,"eligible":true,"covered":2}}},{"name":"same reported state with new last changed gap","rows":[[0,"on"],[60000000,"off"],[180000000,"off",180000000],[540000000,"on"],[720000000,"off"],[1380000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":1,"gaps":1,"initial_sample":true,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":0},{"offset":-1,"minutes":9,"eligible":true,"covered":0},{"offset":0,"minutes":10,"eligible":true,"covered":0},{"offset":1,"minutes":11,"eligible":true,"covered":1},{"offset":2,"minutes":12,"eligible":true,"covered":1}],"selected":{"minutes":11,"eligible":true,"covered":1}}},{"name":"duplicate same prior baseline","rows":[[-60000000,"on"],[-60000000,"on"],[60000000,"off"],[540000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":1,"gaps":0,"initial_sample":true,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":1},{"offset":-1,"minutes":9,"eligible":true,"covered":1},{"offset":0,"minutes":10,"eligible":true,"covered":1},{"offset":1,"minutes":11,"eligible":true,"covered":1},{"offset":2,"minutes":12,"eligible":true,"covered":1}],"selected":{"minutes":11,"eligible":true,"covered":1}}},{"name":"duplicate conflicting prior baseline","rows":[[-60000000,"on"],[-60000000,"off"],[60000000,"off"],[540000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":0,"gaps":0,"initial_sample":false,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":null},{"offset":-1,"minutes":9,"eligible":true,"covered":null},{"offset":0,"minutes":10,"eligible":true,"covered":null},{"offset":1,"minutes":11,"eligible":true,"covered":null},{"offset":2,"minutes":12,"eligible":true,"covered":null}],"selected":{"minutes":11,"eligible":true,"covered":null}}},{"name":"restricted helper grid","grid":[8,12,2],"candidate":12,"rows":[[0,"on"],[60000000,"off"],[540000000,"on"],[720000000,"off"],[1380000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":2,"gaps":0,"initial_sample":true,"baseline":10,"grid":[8,12,2],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":1},{"offset":-1,"minutes":9,"eligible":false,"covered":null},{"offset":0,"minutes":10,"eligible":true,"covered":1},{"offset":1,"minutes":11,"eligible":false,"covered":null},{"offset":2,"minutes":12,"eligible":true,"covered":2}],"selected":{"minutes":12,"eligible":true,"covered":2}}},{"name":"low edge grid","grid":[0,30,1],"baseline":5,"candidate":7,"rows":[[0,"on"],[60000000,"off"],[360000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":1,"gaps":0,"initial_sample":true,"baseline":5,"grid":[0,30,1],"variants":[{"offset":-2,"minutes":3,"eligible":false,"covered":null},{"offset":-1,"minutes":4,"eligible":false,"covered":null},{"offset":0,"minutes":5,"eligible":true,"covered":1},{"offset":1,"minutes":6,"eligible":true,"covered":1},{"offset":2,"minutes":7,"eligible":true,"covered":1}],"selected":{"minutes":7,"eligible":true,"covered":1}}},{"name":"upper edge grid","grid":[5,120,1],"baseline":30,"candidate":28,"rows":[[0,"on"],[60000000,"off"],[1860000000,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":1,"gaps":0,"initial_sample":true,"baseline":30,"grid":[5,120,1],"variants":[{"offset":-2,"minutes":28,"eligible":true,"covered":0},{"offset":-1,"minutes":29,"eligible":true,"covered":0},{"offset":0,"minutes":30,"eligible":true,"covered":1},{"offset":1,"minutes":31,"eligible":false,"covered":null},{"offset":2,"minutes":32,"eligible":false,"covered":null}],"selected":{"minutes":28,"eligible":true,"covered":0}}},{"name":"empty","rows":[],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2026-01-01T10:00:00.123456+00:00","end":"2026-01-01T12:00:00.123456+00:00","observed":0,"gaps":0,"initial_sample":false,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":null},{"offset":-1,"minutes":9,"eligible":true,"covered":null},{"offset":0,"minutes":10,"eligible":true,"covered":null},{"offset":1,"minutes":11,"eligible":true,"covered":null},{"offset":2,"minutes":12,"eligible":true,"covered":null}],"selected":{"minutes":11,"eligible":true,"covered":null}}},{"name":"bad chronology","rows":[[180000000,"on"],[60000000,"off"]],"expected":null},{"name":"bad changed after sample","rows":[[60000000,"on",120000000]],"expected":null},{"name":"after right edge invalid","rows":[[7200000001,"on"]],"expected":null},{"name":"legacy 31 minutes invalid canonical","grid":[1,120,1],"baseline":31,"candidate":31,"rows":[],"expected":null},{"name":"off grid selected invalid","grid":[8,12,2],"baseline":10,"candidate":11,"rows":[],"expected":null},{"name":"safe epoch edge exact UTC microseconds","start_us":9007192053999999,"rows":[[0,"on"],[60000000,"off"],[540000001,"on"]],"expected":{"schema":"pilotsuite/afterrun-observed-gaps/1","source":"ha_recorder","start":"2255-06-05T21:47:33.999999+00:00","end":"2255-06-05T23:47:33.999999+00:00","observed":1,"gaps":0,"initial_sample":true,"baseline":10,"grid":[5,30,1],"variants":[{"offset":-2,"minutes":8,"eligible":true,"covered":0},{"offset":-1,"minutes":9,"eligible":true,"covered":1},{"offset":0,"minutes":10,"eligible":true,"covered":1},{"offset":1,"minutes":11,"eligible":true,"covered":1},{"offset":2,"minutes":12,"eligible":true,"covered":1}],"selected":{"minutes":11,"eligible":true,"covered":1}}}];
 for(const {name,rows,baseline=10,grid=[5,30,1],candidate=11,expected,start_us:caseStart=start_us} of cases){
  const raw={[anchor]:rows.map(([t,state,changed=t,attributes={device_class:'presence'}])=>({
   entity_id:anchor,state,last_updated_us:caseStart+t,last_changed_us:caseStart+changed,attributes}))};
  const result=compareRecordedReturnGaps(raw,{contract,anchor,start_us:caseStart,end_us:caseStart+7200000000,baseline,grid,candidate});
  assert.deepEqual(result,expected,name);
  if(result){assert(Object.isFrozen(result)&&Object.isFrozen(result.variants)&&result.variants.every(Object.isFrozen)&&
   Object.isFrozen(result.selected)&&Object.isFrozen(result.grid),name);}
 }
});
test('direct normalized afterrun closed input rejects nondata and unsafe stamps without a legacy fallback',async()=>{
 const {compareRecordedReturnGaps}=await modules,start_us=1767261600123456,end_us=start_us+7200000000;
 const options={contract:'pilotsuite/afterrun-observed-gaps/1',anchor,start_us,end_us,baseline:10,grid:[5,30,1],candidate:11};
 const row={entity_id:anchor,state:'on',last_updated_us:start_us,last_changed_us:start_us,attributes:{device_class:'occupancy'}};
 const original={[anchor]:[row]},empty=compareRecordedReturnGaps({},options);
 assert(empty&&empty.observed===0&&empty.initial_sample===false);
 assert.equal(compareRecordedReturnGaps(original,options).initial_sample,true);
 let read=0;
 const getter=Object.defineProperty({...row},'last_updated_us',{enumerable:true,get(){read++;return start_us;}});
 const attrs=Object.defineProperty({device_class:'presence'},'restored',{enumerable:true,get(){read++;return false;}});
 const map=Object.defineProperty({},anchor,{enumerable:true,get(){read++;return [row];}});
 for(const raw of [
  {[anchor]:[getter]},{[anchor]:[{...row,attributes:attrs}]},map,
  {[anchor]:[{...row,entity_id:'binary_sensor.foreign'}]},
  {[anchor]:[{...row,last_updated_us:1.9}]},
  {[anchor]:[{...row,last_updated_us:Number.MAX_SAFE_INTEGER+1}]},
  {[anchor]:[{...row,attributes:{device_class:'occupancy',unexpected:true}}]},
  {[anchor]:[{...row,attributes:{device_class:'occupancy',restored:'false'}}]},
  {[anchor]:[{...row,state:{}}]},
  {[anchor]:[{...row,extra:true}]},{[anchor]:new Array(1)},
  {[anchor]:Array(1501).fill(row)},{[anchor]:[row],'binary_sensor.foreign':[]},
 ]){
  assert.equal(compareRecordedReturnGaps(raw,options),null);
 }
 const optionGetter=Object.defineProperty({...options},'candidate',{enumerable:true,get(){read++;return 11;}});
 for(const o of [optionGetter,{...options,end_us:end_us+1},{...options,grid:[5,30,0]},{...options,grid:new Array(3)},
  {...options,baseline:31},{...options,candidate:2},{...options,extra:true},{...options,start_us:0.1}]){
  assert.equal(compareRecordedReturnGaps(original,o),null);
 }
 assert.equal(read,0);
});
