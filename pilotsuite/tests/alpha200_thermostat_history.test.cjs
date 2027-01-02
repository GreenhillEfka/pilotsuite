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
test('hypothetical thermal timeline never becomes recorded temperature or a guessed phase',async()=>{
 const {checkedTemperatureProfile:check}=await import('../pilotsuite/web/ha-zone-controls.mjs');
 const R={member_id:'registry:'+'a'.repeat(32),entity_id:'climate.test',unit:'°C',targets:{nacht:19.5},manual:{after:'00:30',before:'01:00',temperature:21.5},protection:{after:'00:45',before:'01:30'}};
 const effective=[{phase:'nacht',after:'00:00:00',before:'03:00:00'}];
 const mk=(a,b,manual=null,protect=false,phases=['nacht'])=>({start_second:a,end_second:b,phases,base_status:phases.length?'target':'gap',profile_target:phases.length?19.5:null,protected:protect,manual_target:manual,hypothetical_target:protect?null:manual??(phases.length?19.5:null)});
 const E={member_id:R.member_id,entity_id:R.entity_id,hypothetical:true,persistent:false,write_supported:false,nominal_day_seconds:86400,
  native_evidence:{status:'snapshot_partial',all_writers_proven:false,direct:[],other_literal_count:0,unresolved_target_count:0},
  control:{mode:'heat',target:21,unit:'°C',min:5,max:30,step:.5},timeline:[mk(0,1800),mk(1800,2700,21.5),mk(2700,3600,21.5,true),mk(3600,5400,null,true),mk(5400,10800),mk(10800,86400,null,false,[])]};
 assert.ok(check(E,R,21,effective));
 for(const mod of [p=>p.entity_id='climate.other',p=>p.write_supported=true,p=>p.native_evidence.all_writers_proven=true,p=>p.control.target=22,p=>p.control.unit='°F',p=>p.timeline[2].hypothetical_target=21.5,p=>p.timeline[1].manual_target=20,p=>p.timeline[4].phases=['tag'],p=>p.timeline[4].profile_target=19.25,p=>p.timeline[2].start_second++,p=>p.timeline.splice(1,1)]){const p=structuredClone(E);mod(p);assert.equal(check(p,R,21,effective),null);}
 assert.equal(check(E,R,21,[...effective,{phase:'mittag',after:'02:10:00',before:'02:20:00'}]),null);
});
