import test from 'node:test';
import assert from 'node:assert/strict';

/* Exact independent ordinary Area-reference oracle: canonical registrar
 * provides the already pinned V11 legacy, V1 comparator and V2 current
 * producers. Original focused loader, inputs and actual results are sealed
 * separately. No additional producer, provider or test stand. */
export function registerIndependentAreaReferenceOracleTests({host,resolve,legacyHost,oldV1Host,oldV1Resolve}){
const current={host,resolve},prior={host:legacyHost},previousV1={host:oldV1Host,resolve:oldV1Resolve};
const own=(x,k)=>Object.hasOwn(x,k),clone=structuredClone;
const reg=n=>n.toString(16).padStart(32,'0');
function fixture(i,{rh='configured',rev=7,snap='fictional-snapshot-A',suffix='original',area='fictional/area:'+i+' α',zone='fictional-zone-'+i,hreport=true,tvalue=0,rhvalue=0}={}){
 const scope={zone_id:zone,revision:rev,snapshot_id:snap};
 const t={member_id:'persisted-T-'+i+'-'+suffix,entity_id:'sensor.fictional_t_'+i+'_'+suffix,registry_id:reg(100+i*10+(suffix==='changed'?3:1)),area_id:area,domain:'sensor',device_class:'temperature',snapshot_id:snap};
 const h={member_id:'persisted-RH-'+i,entity_id:'sensor.fictional_rh_'+i,registry_id:reg(100+i*10+2),area_id:area,domain:'sensor',device_class:'humidity',snapshot_id:snap};
 const alias=x=>({member_id:x.member_id,entity_id:x.entity_id,basis:['direct']});
 const record=(m,v,u)=>({snapshot_id:snap,entity:{entity_id:m.entity_id,state:String(v),attributes:{unit_of_measurement:u}},numeric:v,source_id:'fictitious-reporter',reported_at:'2030-01-01T10:00:00Z'});
 const def={zone_id:zone,revision:rev,memberships:[alias(t),alias(h)],module_ids:[],assignments:[],area_measurements:{scope,area_id:area,temperature_entity_id:t.entity_id}};
 if(rh==='configured')def.area_measurements.humidity_entity_id=h.entity_id;
 if(rh==='null')def.area_measurements.humidity_entity_id=null;
 const snapshot={snapshot_id:snap,records:[record(t,tvalue,'°C'),...(hreport?[record(h,rhvalue,'%')]:[])],area_measurement_reporter_metadata:[t,...(rh==='configured'?[h]:[])]};
 return {def,snapshot,t,h};
}
const view=x=>current.host(x.def,x.snapshot);
const bindings=p=>current.resolve(p).bindings;
const outcome=fn=>{try{fn();return 'accepted'}catch(e){return 'rejected';}};
test('independent 13-area cardinality, no module activation, legacy omission and distinct Area-field uses',()=>{
 let tc=0,hc=0,missing=0;const keys=new Set();
 for(let i=0;i<13;i++){
  const mode=i<10?'configured':i===11?'missing':'null',x=fixture(i,{rh:mode,hreport:i!==12}),p=view(x),b=bindings(p);
  assert.deepEqual(p,previousV1.host(x.def,x.snapshot));assert.equal(p.modules.length,0);assert.equal(p.memberships.length,2);
  assert.equal(b.temperature.configuration_status,'configured');assert.equal(b.temperature.report_status,'reported');tc++;
  assert.equal(p.members.find(m=>m.id===x.t.member_id).numeric,0);
  assert.equal(keys.has(b.temperature.reference_id),false);keys.add(b.temperature.reference_id);
  if(i<10){assert.equal(b.relative_humidity.configuration_status,'configured');assert.equal(b.relative_humidity.report_status,'reported');assert.equal(p.members.find(m=>m.id===x.h.member_id).numeric,0);hc++;assert.equal(keys.has(b.relative_humidity.reference_id),false);keys.add(b.relative_humidity.reference_id);}
  else{assert.equal(b.relative_humidity.configuration_status,mode==='null'?'not_configured':'not_declared');assert.equal(b.relative_humidity.reference_id,null);assert.equal(b.relative_humidity.report_member_id,null);missing++;}
  assert.equal(p.references.length,i<10?2:1);
  const old=clone(x);delete old.def.area_measurements;delete old.snapshot.area_measurement_reporter_metadata;
  assert.deepEqual(current.host(old.def,old.snapshot),prior.host(old.def,old.snapshot));
 }
 assert.deepEqual([tc,hc,missing,keys.size],[13,10,3,23]);console.log('13/10/3 exact configured T/RH/missing;23 distinct reference uses; no module additions');
});
test('independent explicit reporter change with revision and snapshot; stale report metadata stays unresolved',()=>{
 const x=fixture(1,{snap:'fictional-A1',rev:7,tvalue:21}),p=view(x);
 const b=fixture(2,{snap:'fictional-B',rev:'7',rh:'null',tvalue:22}),pb=view(b);
 const a2=fixture(1,{snap:'fictional-A2',rev:8,suffix:'changed',tvalue:19}),p2=view(a2);
 assert.deepEqual(p,previousV1.host(x.def,x.snapshot));assert.deepEqual(pb,previousV1.host(b.def,b.snapshot));assert.deepEqual(p2,previousV1.host(a2.def,a2.snapshot));
 const first=bindings(p).temperature,other=bindings(pb).temperature,now=bindings(p2).temperature;
 assert.equal(first.reference_id,now.reference_id);assert.notEqual(first.report_member_id,now.report_member_id);assert.notEqual(other.reference_id,now.reference_id);
 assert.equal(p2.members.find(m=>m.id===a2.t.member_id).numeric,19);
 const stale=clone(a2);stale.snapshot.area_measurement_reporter_metadata[0].snapshot_id='fictional-A1';const q=view(stale),bad=bindings(q).temperature;
 assert.deepEqual(q,previousV1.host(stale.def,stale.snapshot));assert.equal(bad.configuration_status,'unresolved');assert.equal(bad.reference_id,null);assert.deepEqual(q.modules,p2.modules);assert.equal(bindings(q).relative_humidity.report_status,'reported');
 console.log('same Area-field key, new explicit reporter/revision/snapshot; stale old metadata cannot qualify');
});
test('independent copied descriptor rejects native identity contradiction, matching producer semantics',()=>{
 const x=fixture(3),p=view(x);const t=p.area_measurements.bindings.temperature,h=p.area_measurements.bindings.relative_humidity;
 assert.equal(t.configuration_status,'configured');assert.equal(h.configuration_status,'configured');
 const rawConflict=clone(x);rawConflict.snapshot.area_measurement_reporter_metadata[1].registry_id=rawConflict.snapshot.area_measurement_reporter_metadata[0].registry_id;
 const rawResult=bindings(view(rawConflict));assert.equal(rawResult.temperature.configuration_status,'unresolved');assert.equal(rawResult.relative_humidity.configuration_status,'unresolved');
 const dupRegistry=clone(p);dupRegistry.area_measurements.bindings.relative_humidity.reporter_metadata.registry_id=t.reporter_metadata.registry_id;
 const dupEntity=clone(p);dupEntity.area_measurements.bindings.relative_humidity.entity_id=t.entity_id;dupEntity.area_measurements.bindings.relative_humidity.reporter_metadata.entity_id=t.entity_id;
 const dupMember=clone(p),hb=dupMember.area_measurements.bindings.relative_humidity,hr=dupMember.references.find(row=>row.reference_id===hb.reference_id);
 hb.report_member_id=t.report_member_id;hb.reporter_metadata.member_id=t.report_member_id;hr.report_member_id=t.report_member_id;hr.member_ids=[t.report_member_id];hb.report_status='invalid';hb.report_reason='REPORT_UNIT_MISMATCH';
 const variants=[dupRegistry,dupEntity,dupMember];
 const previous=variants.map(q=>outcome(()=>previousV1.resolve(q))),results=variants.map(q=>outcome(()=>current.resolve(q)));
 console.log('derived-copied contradictory native registry/entity/member identity V1',JSON.stringify(previous),'V2',JSON.stringify(results),'producer duplicate registry neutral');
 assert.deepEqual(previous,['accepted','accepted','accepted'],'prior V1 comparator reproduces same individually coherent contradiction');
 assert.deepEqual(results,['rejected','rejected','rejected'],'derived Area measurement context must reject contradictory duplicate native identities');
});
}
