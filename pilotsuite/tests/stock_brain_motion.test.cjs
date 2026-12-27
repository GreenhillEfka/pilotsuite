const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const web=path.join(__dirname,'../pilotsuite/web');
const uri=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const inventory=uri(fs.readFileSync(path.join(web,'stock-habitus-inventory.js'),'utf8'));
const lib=import(uri(fs.readFileSync(path.join(web,'stock-brain-motion.js'),'utf8').replace('./stock-habitus-inventory.js',inventory)));
const now=Date.parse('2026-12-22T14:00:00Z'),start=now-7200000;
const point=(seconds,s)=>({lu:start/1000+seconds,s});
const pair={a:'binary_sensor.a',b:'binary_sensor.b'};
const known=()=>({[pair.a]:[point(1,'off'),point(20,'on'),point(40,'off'),point(65,'on')],
 [pair.b]:[point(2,'off'),point(30,'on'),point(45,'off'),point(55,'on')]});
test('counts distinct observed directions only; gaps and ties do not bridge',async()=>{
 const {summarizeStockMotion:report}=await lib;
 assert.deepEqual(report(known(),pair,start,now),{aToB:1,bToA:1,gaps:false,fullCoverage:false});
 const gap=known();gap[pair.b].push(point(25,'unavailable'));
 assert.deepEqual(report(gap,pair,start,now),{aToB:0,bToA:1,gaps:true,fullCoverage:false});
 const ties=known();ties[pair.b][1]=point(20,'on');
 assert.equal(report(ties,pair,start,now).aToB,0);
 assert.equal(report({[pair.a]:known()[pair.a]},pair,start,now),null);
 assert.equal(report({[pair.a]:[point(1,'on')],[pair.b]:[point(2,'on')]},pair,start,now).aToB,0);
 const boundary={ [pair.a]:[point(1,'off'),point(20,'on')], [pair.b]:[point(2,'off'),point(65,'on')] };
 assert.equal(report(boundary,pair,start,now).aToB,1);
 boundary[pair.b][1]=point(66,'on');
 assert.equal(report(boundary,pair,start,now).aToB,0);

});
test('reads precisely two hours and two exact current stock entities; revoked false after read',async()=>{
 const {readStockMotionComparison:read}=await lib;
 const anchors=['binary_sensor.anchor_a','binary_sensor.anchor_b'];
 const classes=['occupancy','presence','motion','motion'];
 const entries=[{entity_id:anchors[0],area_id:'area_a',labels:['habitus_zone','a']},
   {entity_id:anchors[1],area_id:'area_b',labels:['habitus_zone','b']},
   {entity_id:pair.a,labels:['a']},{entity_id:pair.b,labels:['b']}];
 const states=entries.map((row,i)=>({entity_id:row.entity_id,state:'off',attributes:{device_class:classes[i]}}));
 const registries={'config/entity_registry/list':entries,'config/area_registry/list':[
   {area_id:'area_a',labels:['a']},{area_id:'area_b',labels:['b']}],
   'config/label_registry/list':['habitus_zone','a','b'].map(label_id=>({label_id}))};
 let revoke=false;const history=[];
 const facade={states,async callWS(request){
   if(Object.hasOwn(registries,request.type))return registries[request.type];
   assert.equal(request.type,'history/history_during_period');history.push(request);
   if(revoke)entries[3].labels=['a','b'];
   return known();
 }};
 const run=()=>read(facade,()=>true,...anchors,now);
 assert.equal((await run()).bToA,1);
 assert.deepEqual(history[0].entity_ids,[pair.a,pair.b]);
 assert.equal(Date.parse(history[0].end_time)-Date.parse(history[0].start_time),7200000);
 revoke=true;assert.equal(await run(),null);
 assert.equal(await run(),null);
 assert.equal(history.length,2,'shared sensor does not cause a Recorder read');
 entries[3].labels=['b'];states[3].attributes.device_class='occupancy';
 assert.equal(await run(),null);assert.equal(history.length,2);
});
test('adjacent A-B-A-B observations share the middle impulses in either orientation',async()=>{
 const {summarizeStockMotion:report}=await lib;
 const rows={[pair.a]:[point(0,'off'),point(10,'on'),point(11,'off'),point(30,'on')],
             [pair.b]:[point(0,'off'),point(20,'on'),point(20,'on'),point(21,'off'),point(40,'on')]};
 assert.deepEqual(report(rows,pair,start,now),{aToB:2,bToA:1,gaps:false,fullCoverage:false});
 assert.deepEqual(report(rows,{a:pair.b,b:pair.a},start,now),{aToB:1,bToA:2,gaps:false,fullCoverage:false});
});
test('45 seconds is inclusive in each direction; start is baseline and end is excluded',async()=>{
 const {summarizeStockMotion:report}=await lib;
 const counts=(a,b)=>report({[pair.a]:a,[pair.b]:b},pair,start,now);
 const trip=t=>counts([point(0,'off'),point(10,'on'),point(11,'off'),point(t,'on')],
                      [point(0,'off'),point(55,'on')]);
 assert.deepEqual(trip(100),{aToB:1,bToA:1,gaps:false,fullCoverage:false});
 assert.deepEqual(trip(100.001),{aToB:1,bToA:0,gaps:false,fullCoverage:false});
 assert.equal(counts([point(-1,'off'),point(0,'on')],[point(0,'off'),point(1,'on')]).aToB,0);
 const edge=t=>counts([point(0,'off'),point(7180,'on')],[point(0,'off'),point(t,'on')]);
 assert.equal(edge(7199.999).aToB,1);
 assert.equal(edge(7200).aToB,0);
});
test('unknown, conflicting or unconfirmed history breaks the return sequence',async()=>{
 const {summarizeStockMotion:report}=await lib;
 for(const stop of [[point(25,'unknown')],[point(25,'unavailable')],
     [{...point(25,'off'),a:{restored:true}}],[{...point(25,'off'),attributes:{assumed_state:true}}],
     [point(25,'off'),point(25,'on')],[point(25,'on'),point(25,'off')]]){
  const rows={[pair.a]:[point(0,'off'),point(10,'on'),point(11,'off'),...stop,point(26,'off'),point(30,'on')],
              [pair.b]:[point(0,'off'),point(20,'on')]};
  assert.deepEqual(report(rows,pair,start,now),{aToB:1,bToA:0,gaps:true,fullCoverage:false});
 }
});
test('neither simultaneous starts nor a rise during recovery seeds another pair',async()=>{
 const {summarizeStockMotion:report}=await lib;
 const a=[point(0,'off'),point(10,'on'),point(11,'off'),point(20,'on'),point(21,'off'),point(30,'on')];
 const counts=b=>report({[pair.a]:a,[pair.b]:b},pair,start,now);
 assert.deepEqual(counts([point(0,'off'),point(20,'on')]),{aToB:0,bToA:0,gaps:false,fullCoverage:false});
 assert.deepEqual(counts([point(0,'off'),point(5,'unknown'),point(10,'off'),point(15,'on')]),
                  {aToB:0,bToA:1,gaps:true,fullCoverage:false});
});
test('six-hour motion overview orders all admitted sensors before grouping by zone',async()=>{
 const {summarizeStockMotion}=await lib;
 const from=now-21600000,ids=['a1','a2','b','c'].map(k=>'binary_sensor.'+k);
 const zone=(key,...sensors)=>({id:'binary_sensor.zone_'+key,
  members:sensors.map(i=>({id:ids[i],motionEligible:true}))});
 const zones=[zone('a',0,1),zone('b',2),zone('c',3)];
 const sample=(t,s)=>({lu:from/1000+t,s,a:{device_class:'motion'}});
 const raw=Object.fromEntries([10,50,70,60].map((t,i)=>[ids[i],[sample(1,'off'),sample(t,'on')]]));
 const r=summarizeStockMotion(raw,{zones},from,now);
 assert.equal(r?.schema,'pilotsuite-motion-routes/1');
 assert.deepEqual([r.window_hours,r.assigned_inputs,r.recorded_inputs],[6,4,4]);
 const [A,B,C]=zones.map(z=>z.id);
 assert.deepEqual(r.zone_coverage.find(x=>x.anchor===A),{anchor:A,assigned:2,recorded:2,usable:2});
 assert.deepEqual(r.zones,[
  {a:A,b:C,confirmed:false,a_to_b:1,b_to_a:0},
  {a:B,b:C,confirmed:false,a_to_b:0,b_to_a:1}
 ]);
});
const six=now-21600000,C='binary_sensor.zone_c',c='binary_sensor.c';
const motion=(t,s='on',a={})=>({lu:six/1000+t,s,a:{device_class:'motion',...a}});
const binding=(id,...ids)=>({id,members:ids.map(id=>({id,motionEligible:true}))});
const scope={zones:[binding('binary_sensor.zone_a',pair.a),binding('binary_sensor.zone_b',pair.b),binding(C,c)]};
const frame=(a=10,b=20)=>({[pair.a]:[motion(0,'off'),motion(a)],[pair.b]:[motion(0,'off'),motion(b)],[c]:[motion(0,'off')]});
test('overview accepts only six hours, with a baseline, exclusive end and 45-second adjacency',async()=>{
 const {summarizeStockMotion:report}=await lib;
 for(const t of [start,six-1,six+1])assert.equal(report(frame(),scope,t,now),null);
 assert.equal(report(frame(),pair,six,now),null);
 const edges=(a,b)=>report(frame(a,b),scope,six,now).zones;
 assert.equal(edges(10,55)[0].a_to_b,1);
 assert.deepEqual(edges(10,55.001),[]);
 assert.equal(edges(21560,21599.999).length,1);
 assert.deepEqual(edges(21560,21600),[]);
 const rows=frame();rows[pair.a]=[motion(-1,'off'),motion(0)];
 assert.deepEqual(report(rows,scope,six,now).zones,[]);
});
test('distinct simultaneous rises break continuity; identical rows count once',async()=>{
 const {summarizeStockMotion:report}=await lib;
 const rows=frame();rows[pair.b].push(motion(20));rows[pair.a].push(motion(11,'off'),motion(30));
 const r=report(rows,scope,six,now);
 assert.deepEqual(r.zones.map(e=>[e.a_to_b,e.b_to_a,e.confirmed]),[[1,1,false]]);
 rows[c].push(motion(20));
 const tied=report(rows,scope,six,now);
 assert.deepEqual([tied.zones,tied.gaps],[[],true]);
 const same={zones:[scope.zones[0],binding(scope.zones[1].id,pair.b,c)]};
 assert.deepEqual(report(rows,same,six,now).zones,[]);
});
test('overview rejects duplicate, shared, aliased or foreign assignments and rows',async()=>{
 const {summarizeStockMotion:report}=await lib;
 const [a,b]=scope.zones;
 assert.equal(report({},scope,six,now)?.recorded_inputs,0);
 for(const zones of [[a,b,a],[binding(a.id,pair.a,pair.a),b],[a,binding(b.id,pair.a)],
    [a,b,binding(pair.a,c)],[a,b,{id:C,members:[{id:pair.a,motionEligible:false}]}]])
  assert.equal(report({}, {zones},six,now),null);
 assert.equal(report(frame(),{zones:[a,b]},six,now),null);
 for(const mismatch of [{ei:pair.a},{entity_id:pair.a},{state:'unknown'},{last_updated:'bad'}]){
  const rows=frame();Object.assign(rows[pair.b][1],mismatch);
  assert.equal(report(rows,scope,six,now),null);
 }
 const ids=Array.from({length:49},(_,i)=>'binary_sensor.m'+i);
 assert.equal(report({},{zones:[binding(a.id,...ids)]},six,now),null);
 assert.equal(report({...frame(),[c]:Array(25001).fill(motion(1))},scope,six,now),null);
});
test('absent series remain in coverage; unknown or ambiguous evidence breaks the chain',async()=>{
 const {summarizeStockMotion:report}=await lib;
 const rows=frame();delete rows[c];
 const missing=report(rows,scope,six,now);
 assert.deepEqual([missing.assigned_inputs,missing.recorded_inputs,missing.gaps,missing.fullCoverage],[3,2,true,false]);
 assert.deepEqual(missing.zone_coverage.find(z=>z.anchor===C),{anchor:C,assigned:1,recorded:0,usable:0});
 assert.equal(missing.zones[0].a_to_b,1);
 assert.deepEqual(report({...rows,[c]:[]},scope,six,now),missing);
 for(const stop of [[motion(15,'unknown')],[motion(15,'unavailable')],[motion(15,'on',{restored:true})],
    [motion(15,'on',{assumed_state:true})],[motion(15,'off'),motion(15)],[{lu:six/1000+15,s:'off'}],[{...motion(15),lc:null}]]){
  const r=report({...rows,[c]:stop},scope,six,now);
  assert.deepEqual([r.recorded_inputs,r.zone_coverage.find(z=>z.anchor===C).usable,r.gaps,r.zones],[3,0,true,[]]);
 }
 const check=extra=>report({...rows,[c]:[motion(0,'off'),...extra]},scope,six,now);
 assert.deepEqual(check([motion(12,'unknown'),motion(14,'off')]).zones,[]);
 assert.deepEqual(check([motion(5,'unknown'),motion(10,'off')]).zones,[]);
 assert.equal(check([motion(5,'unknown'),motion(9,'off')]).zones.length,1);
 assert.equal(check([{...motion(15,'off'),lc:six/1000}]).zones.length,1);
 assert.deepEqual(check([{...motion(15,'off'),lc:six/1000+14}]).zones,[]);
});
for(const field of ['restored','assumed_state'])for(const value of [undefined,false,true,null,0,'']){
 test('overview motion '+field+' = '+(value===undefined?'absent':JSON.stringify(value)),async()=>{
  const {summarizeStockMotion:report}=await lib;
  for(const compact of [true,false]){
   const rows=frame(),p=rows[pair.b][1];
   if(value!==undefined)p.a[field]=value;
   if(!compact)rows[pair.b][1]={state:p.s,last_updated:new Date(p.lu*1000).toISOString(),attributes:p.a};
   const r=report(JSON.parse(JSON.stringify(rows)),scope,six,now);
   assert.deepEqual([r.zones.map(e=>[e.a_to_b,e.b_to_a]),r.gaps,r.fullCoverage],
    value===undefined||value===false?[[[1,0]],false,false]:[[],true,false]);
  }
 });
}
function admission(facade,zones=scope.zones){
 const lock=Object.freeze;
 return lock({facade,zones:lock(zones.map(z=>lock({id:z.id,members:lock(z.members.map(m=>
  lock({decision:'relevant',platform:'fixture',unique_id:'source-'+m.id,...m})))})))});
}
test('one explicit overview request uses the same owner and one six-hour window for all sensors',async()=>{
 const {readStockMotionOverview:read,summarizeStockMotion}=await lib;
 const calls=[],checks=[],rows=frame(),facade={callWS(q){calls.push(q);return Promise.resolve(rows);}};
 const grant=admission(facade,[binding(scope.zones[0].id,pair.a,c),scope.zones[1]]);
 const result=await read(facade,f=>{checks.push(f===facade);return grant;},now);
 assert.deepEqual(checks,[true,true,true]);
 assert.deepEqual(calls,[{type:'history/history_during_period',entity_ids:[pair.a,c,pair.b],
  start_time:new Date(six).toISOString(),end_time:new Date(now).toISOString(),
  include_start_time_state:true,significant_changes_only:false,minimal_response:false,no_attributes:false}]);
 assert.deepEqual(result,summarizeStockMotion(rows,{zones:grant.zones},six,now));
 assert.deepEqual([result.fullCoverage,result.zones[0].confirmed],[false,false]);
});
test('no overview read from an ordinary inventory, ambiguous identity or invalid admission',async()=>{
 const {readStockMotionOverview:read}=await lib;
 let calls=0;
 const facade={callWS(){calls++;return frame();}},ok=admission(facade),[a,b]=scope.zones;
 const changed=m=>admission(facade,[a,{id:b.id,members:[{...b.members[0],...m}]}]);
 for(const grant of [null,true,scope,admission({}),{...ok},Object.freeze({facade,zones:scope.zones}),
    admission(facade,[]),admission(facade,[a]),admission(facade,[a,binding(b.id,pair.a)]),
    changed({motionEligible:false}),changed({decision:'ignored'}),changed({decision:'unreviewed'}),
    changed({platform:''}),changed({unique_id:null}),changed({unique_id:'source-'+pair.a})])
  assert.equal(await read(facade,()=>grant,now),null);
 for(const end of [NaN,21599999,now+.5,8.64e15+1])assert.equal(await read(facade,()=>ok,end),null);
 assert.equal(calls,0);
});
test('frozen grant zones cannot revoke the owner through a getter',async()=>{
 const {readStockMotionOverview:read}=await lib;
 let calls=0,hits=0,current=true;
 const facade={callWS(){calls++;return frame();}},ok=admission(facade);
 const grant=Object.freeze({facade,get zones(){hits++;current=false;return ok.zones;}});
 assert.equal(await read(facade,()=>current?grant:null,now),null);
 assert.deepEqual([hits,calls],[0,0]);
});
test('frozen zone getters cannot reverse the assigned direction in flight',async()=>{
 const {readStockMotionOverview:read}=await lib;
 let calls=0,hits=0,swap=false;
 const facade={callWS(){calls++;swap=true;return frame();}},ok=admission(facade);
 const zones=Object.freeze(ok.zones.map((z,i)=>Object.freeze({members:z.members,
  get id(){hits++;return swap&&i<2?ok.zones[1-i].id:z.id;}})));
 const grant=Object.freeze({facade,zones});
 const r=await read(facade,()=>grant,now);
 assert.deepEqual([calls,hits,r?.zones.map(e=>[e.a_to_b,e.b_to_a])??null],[0,0,null]);
});
test('overview requires dense frozen own data down to each admitted identity',async()=>{
 const {readStockMotionOverview:read}=await lib;
 let calls=0,hits=0;
 const lock=Object.freeze,facade={callWS(){calls++;return frame();}},ok=admission(facade);
 const [a,...rest]=ok.zones,[m]=a.members;
 const zone=z=>lock({facade,zones:lock([z,...rest])}),list=members=>zone(lock({id:a.id,members:lock(members)}));
 const getter=(obj,k)=>lock(Object.defineProperty({...obj},k,{get(){hits++;return obj[k];}}));
 const grants=[getter(ok,'facade'),lock(Object.create(ok)),zone(getter(a,'members')),zone(lock(Object.create(a))),
  list([lock(Object.create(m))]),list(Array(1)),list(Object.defineProperty([],0,{get(){hits++;return m;}})),
  lock({facade,zones:lock(Object.defineProperty([...ok.zones],0,{get(){hits++;return a;}}))})];
 for(const k of ['id','motionEligible','decision','platform','unique_id'])grants.push(list([getter(m,k)]));
 for(const grant of grants)assert.equal(await read(facade,()=>grant,now),null);
 assert.deepEqual([calls,hits],[0,0]);
});
test('overview transport must be an own data property',async()=>{
 const {readStockMotionOverview:read}=await lib;
 let hits=0,calls=0;
 const send=()=>{calls++;return frame();};
 for(const facade of [Object.create({callWS:send}),{get callWS(){hits++;return send;}}]){
  const grant=admission(facade);
  assert.equal(await read(facade,()=>grant,now),null);
 }
 assert.deepEqual([hits,calls],[0,0]);
});
test('replacing callWS in the first owner witness sends neither transport',async()=>{
 const {readStockMotionOverview:read}=await lib;
 let old=0,next=0;
 const facade={callWS(){old++;return frame();}},grant=admission(facade);
 const replacement=()=>{next++;return frame();};
 assert.equal(await read(facade,()=>{facade.callWS=replacement;return grant;},now),null);
 assert.deepEqual([old,next],[0,0]);
});
test('overview rechecks the same grant and send just before dispatch',async()=>{
 const {readStockMotionOverview:read}=await lib;
 for(const change of ['revoke','replace','transport']){
  let calls=0,checks=0;
  const facade={callWS(){calls++;return frame();}},grant=admission(facade);
  const active=()=>{
   if(++checks===2){
    if(change==='transport')facade.callWS=()=>{calls++;return frame();};
    else return change==='replace'?admission(facade):null;
   }
   return grant;
  };
  assert.equal(await read(facade,active,now),null);
  assert.deepEqual([checks,calls],[2,0]);
 }
});
test('a late overview reply cannot survive revocation or an equal replacement owner snapshot',async()=>{
 const {readStockMotionOverview:read}=await lib;
 for(const change of ['revoke','replace','transport']){
  let release,calls=0;
  const facade={callWS(){calls++;return new Promise(resolve=>{release=resolve;});}};
  let grant=admission(facade);
  const pending=read(facade,()=>grant,now);
  if(change==='transport')facade.callWS=()=>{calls++;return frame();};
  else grant=change==='replace'?admission(facade):null;
  release(frame());
  assert.equal(await pending,null);assert.equal(calls,1);
 }
});
test('overview keeps gaps and recorded quality limits, never retries a denied or foreign reply',async()=>{
 const {readStockMotionOverview:read}=await lib;
 let calls=0,rows=frame();
 const facade={async callWS(){calls++;if(!rows)throw Error('denied');return rows;}};
 const grant=admission(facade),run=()=>read(facade,()=>grant,now);
 delete rows[c];
 const partial=await run();
 assert.deepEqual([partial.assigned_inputs,partial.recorded_inputs,partial.gaps,partial.fullCoverage],[3,2,true,false]);
 rows[c]=[motion(15,'on',{restored:true})];
 const broken=await run();
 assert.deepEqual([broken.zones,broken.gaps,broken.fullCoverage],[[],true,false]);
 rows={};assert.equal((await run()).gaps,true);
 rows={'binary_sensor.foreign':[]};assert.equal(await run(),null);
 rows=null;assert.equal(await run(),null);assert.equal(calls,5);
});
