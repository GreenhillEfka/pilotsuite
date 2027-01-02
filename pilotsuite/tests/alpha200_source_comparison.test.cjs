'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const options=()=>({
  candidate:{kind:'aggregate',entity_id:'sensor.mean',member_id:'registry:'+'a'.repeat(32),revision:'a'.repeat(64),source_ids:['sensor.b','sensor.c'],sources_complete:true},
  reply:{status:'history_comparison',unit:'lx',basis:'today_sources',window:{start_us:0,end_us:7200000000},
    aggregate:{entity_id:'sensor.mean',member_id:'registry:'+'a'.repeat(32),revision:'a'.repeat(64)},native:{entity_id:'sensor.mean',name:'Native',samples:[p(4,51),p(304,8)]},
    sources:[{entity_id:'sensor.b',name:'B',samples:[p(1,99),p(2,20),p(300,0),p(610,8),p(612,null),p(613,6),p(900,2),p(1200,12)]},
      {entity_id:'sensor.c',name:'C',samples:[p(2,60),p(304,10),p(611,10),p(1199,50)]}]}
});
const p=(seconds,value,unit='lx')=>({timestamp_us:seconds*1000000,status:value===null?'unknown':'recorded',value,unit:value===null?null:unit});
test('comparison: latest per actual source, transparent incomplete bins, distant samples and actual separate aggregate',async()=>{
 const {projectSourceComparison}=await import('../pilotsuite/web/measurement-history-projection.mjs');
 const {candidate,reply}=options(),m=projectSourceComparison(reply,candidate);
 assert.deepEqual(m.bins.slice(0,6).map(b=>[b.mean,b.min,b.max,b.count,b.comparable]),[
 [40,20,60,2,true],[5,0,10,2,true],[null,null,null,2,false],[null,null,null,2,false],[null,null,null,1,false],[null,null,null,0,false]]);
 assert.equal(m.bins[0].values[0].timestamp_us,2000000);assert.equal(m.bins[3].spread_us,299000000);
 assert.equal(m.native.points[0].value,51);
 assert.equal(m.bins[1].values[0].value,0);
 assert.equal(m.bins[2].gaps,1);
});
test('comparison: reject foreign labels, duplicate timestamp, negative lux, mixed units and changed group',async()=>{
 const {projectSourceComparison}=await import('../pilotsuite/web/measurement-history-projection.mjs');
 for(const mutate of [(r,c)=>c.source_ids=['sensor.b','sensor.b'], (r)=>r.sources[1].entity_id='sensor.foreign',
 (r)=>r.sources[0].samples[0].unit='%',(r)=>r.sources[0].samples[0].value=-1,
 (r)=>r.sources[0].samples.splice(1,0,r.sources[0].samples[0]),(r)=>r.aggregate.revision='b'.repeat(64)]){
 const {reply:r,candidate:c}=options();mutate(r,c);assert.throws(()=>projectSourceComparison(r,c));}
});
test('comparison: homogeneous temperature and real zero permitted, missing is not zero',async()=>{
 const {projectSourceComparison}=await import('../pilotsuite/web/measurement-history-projection.mjs');
 const {reply:r,candidate:c}=options();r.unit='°C';
 for(const series of [r.native,...r.sources])for(const point of series.samples)if(point.status==='recorded')point.unit='°C';
 r.sources[1].samples[1].value=-10;
 const m=projectSourceComparison(r,c);assert.equal(m.bins[1].mean,-5);assert.equal(m.bins[5].mean,null);
});
