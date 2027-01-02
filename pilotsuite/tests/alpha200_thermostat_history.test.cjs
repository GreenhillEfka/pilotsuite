'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
test('native climate history requires exact entity, unit and ordered actual attribute source',async()=>{
 const {projectThermostatHistory:f}=await import('../pilotsuite/web/measurement-history-projection.mjs');
 const row={entity_id:'climate.test',unit:'°C'},rec=(t,actual,target)=>({timestamp_us:t,status:'recorded',mode:'heat',actual,target,target_low:null,target_high:null});
 const r={status:'history_climate',entity_id:'climate.test',unit:'°C',window:{start_us:0,end_us:7200000000},samples:[rec(1,0,20),rec(2,0,21),{timestamp_us:3,status:'unavailable',mode:null,actual:null,target:null,target_low:null,target_high:null}]};
 assert.deepEqual(f(r,row).points.map(p=>[p.actual,p.target]),[[0,20],[0,21],[null,null]]);
 for(const mutate of [s=>s.entity_id='climate.other',s=>s.unit='°F',s=>s.samples[1].target_low=18,s=>s.samples[2].actual=0,s=>s.samples[2].timestamp_us=1]){
   const bad=structuredClone(r);mutate(bad);assert.throws(()=>f(bad,row));
 }
});
