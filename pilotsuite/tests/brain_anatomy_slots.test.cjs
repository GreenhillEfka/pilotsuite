'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const sourceRoot=path.resolve(__dirname,'../../custom_components/pilotsuite_single_action');
const canonical=fs.readFileSync(path.join(sourceRoot,'brain_anatomy_slots.js'),'utf8');
const packaged=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel/brain-anatomy-slots-v1.js'),'utf8');
const segments=JSON.parse(fs.readFileSync(path.join(sourceRoot,'brain-anatomy-segments-v1.json'),'utf8'));
const importModule=()=>import('data:text/javascript;base64,'+Buffer.from(canonical).toString('base64'));

test('stable anatomical slots preserve durable identity, tombstones and neutral overflow; reject invalid preferences',async()=>{
 const {MESH_REVISION,reconcileZoneSlots,readZoneSlot}=await importModule();
 assert.equal(packaged,canonical);
 assert.equal(MESH_REVISION,'hra-exterior-v1.3-z13-quadric-v1');
 const ids=Array.from({length:100},(_,i)=>'area:synthetic_'+String(i).padStart(3,'0'));
 const first=reconcileZoneSlots(null,ids,segments);
 assert.equal(first.schema,1);assert.equal(first.meshRevision,MESH_REVISION);
 assert.deepEqual(first.assignments,ids.slice(0,13).map((id,slot)=>[id,slot]));
 assert(Object.isFrozen(first)&&Object.isFrozen(first.assignments)&&first.assignments.every(Object.isFrozen));
 // Deterministic varied ordering in both the first-ever and existing record.
 let seed=217;
 const permute=values=>{
  const result=values.slice();
  for(let i=result.length-1;i>0;i--){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const j=seed%(i+1);[result[i],result[j]]=[result[j],result[i]];}
  return result;
 };
 for(let i=0;i<100;i++){
  const roster=permute(ids),rows=permute(segments);
  assert.deepEqual(reconcileZoneSlots(null,roster,rows),first);
  assert.deepEqual(reconcileZoneSlots(first,roster,rows),first);
 }
 for(let i=0;i<13;i++)assert.deepEqual(readZoneSlot(first,ids[i],segments),{slot:i,color:segments[i].color,assigned:true});
 const neutral={slot:null,color:segments[13].color,assigned:false};
 assert.deepEqual(readZoneSlot(first,ids[13],segments),neutral);
 assert.deepEqual(readZoneSlot(first,ids[99],segments),neutral);
 assert.deepEqual(readZoneSlot(null,ids[0],segments),neutral);
 // Same durable identity despite display rename; never pass display labels.
 const roster=[{visualId:'registry:opaque-z',display:'Synthetic Two'},
  {visualId:'registry:opaque-a',display:'Synthetic One'}];
 const initial=reconcileZoneSlots(null,roster.map(row=>row.visualId),segments);
 roster[0].display='Renamed Synthetic Two';
 assert.deepEqual(reconcileZoneSlots(initial,roster.map(row=>row.visualId),segments),initial);
 const before=JSON.stringify(initial);
 const removed=reconcileZoneSlots(initial,[roster[0].visualId],segments);
 assert.deepEqual(removed,initial);
 const expanded=reconcileZoneSlots(removed,['zone:opaque-new',roster[0].visualId],segments);
 assert.deepEqual(expanded.assignments,[['registry:opaque-a',0],['registry:opaque-z',1],['zone:opaque-new',2]]);
 assert.equal(JSON.stringify(initial),before);
 // Mini reads the exact same complete preference, including tombstoned identity.
 assert.deepEqual(readZoneSlot(expanded,'registry:opaque-a',segments),readZoneSlot(initial,'registry:opaque-a',segments));
 const restored=reconcileZoneSlots(expanded,roster.map(row=>row.visualId),segments);
 assert.deepEqual(restored,expanded);
 const allRemoved=reconcileZoneSlots(first,[],segments);
 assert.deepEqual(allRemoved,first);
 const noRecycling=reconcileZoneSlots(allRemoved,['zone:opaque-after-removal'],segments);
 assert.deepEqual(noRecycling,first);
 assert.deepEqual(readZoneSlot(noRecycling,'zone:opaque-after-removal',segments),neutral);
 // Even a valid out-of-order persisted record keeps its assigned slot values.
 const manual={schema:1,meshRevision:MESH_REVISION,assignments:[['zone:opaque-z',5],['area:opaque-a',10]]};
 assert.deepEqual(reconcileZoneSlots(manual,['zone:opaque-new'],segments).assignments,
  [['area:opaque-a',10],['zone:opaque-new',0],['zone:opaque-z',5]]);
 assert.deepEqual(readZoneSlot(manual,'zone:opaque-z',segments),{slot:5,color:segments[5].color,assigned:true});
 const invalidRecords=[undefined,{},[],{...manual,schema:2},{...manual,meshRevision:'wrong'},
  {...manual,assignments:[['zone:a',0],['zone:a',1]]},
  {...manual,assignments:[['zone:a',0],['zone:b',0]]},
  {...manual,assignments:[['zone:a',13]]},{...manual,assignments:[['zone:a',-1]]},
  {...manual,assignments:[['zone:a',1.5]]},{...manual,assignments:[['display name',0]]},
  {...manual,assignments:[['zone:a',0,'extra']]},{...manual,assignments:new Array(1)},
  {...manual,unexpected:'do not ignore'}];
 for(const invalid of invalidRecords){
  assert.throws(()=>reconcileZoneSlots(invalid,ids,segments),TypeError);
  assert.throws(()=>readZoneSlot(invalid,ids[0],segments),TypeError);
 }
 for(const invalid of [null,undefined,ids.concat('zone:extra'),['zone:a','zone:a'],['zone:'],['zone:a b'],['x:token'],new Array(1),['area:abc/def']])
  assert.throws(()=>reconcileZoneSlots(null,invalid,segments),TypeError);
 for(const invalid of [segments.slice(0,13),segments.concat(segments[0]),
  segments.map((r,i)=>i===1?{...r,id:0}:r),
  segments.map((r,i)=>i===13?{...r,color:'url(x)'}:r),
  segments.map((r,i)=>i===13?{...r,id:14}:r)]){
  assert.throws(()=>reconcileZoneSlots(null,ids,invalid),TypeError);
  assert.throws(()=>readZoneSlot(first,ids[0],invalid),TypeError);
 }
 assert.throws(()=>readZoneSlot(first,'display label',segments),TypeError);
});
