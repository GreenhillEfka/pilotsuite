'use strict';
// No native requests. Owner projection/role checks on fictional HA data.
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const web=process.env.PS_ALT_WEB?pathToFileURL(path.resolve(process.env.PS_ALT_WEB,'ha-zone-data.mjs')).href:'../pilotsuite/web/ha-zone-data.mjs';
const k=n=>'registry:'+n.toString(16).padStart(32,'0');
const mk=(role='temperature',unit='°C',group=false)=>{
 const labels=['habitus_zone','room','other'].map(label_id=>({label_id,name:label_id}));
 const entities=[],states=[],devices=[],area='area_one',other='area_other',field=role==='temperature'?'temperature_entity_id':'humidity_entity_id';
 const add=(n,eid,cls,u,state='20',a=area,tags=['room'],derivation=null)=>{
  const physical=eid.startsWith('sensor.')&&!derivation,device_id=physical?'d'+n:null;
  if(physical)devices.push({id:device_id,area_id:a,labels:tags});
  entities.push({entity_id:eid,id:k(n).slice(9),labels:tags,area_id:a,device_id,hidden_by:null,disabled_by:null,
    ...(derivation?{value_origin:derivation}:{})});
  states.push({entity_id:eid,state,last_updated:'2027-01-02T12:00:00Z',attributes:{device_class:cls,friendly_name:eid,...(u?{unit_of_measurement:u}:{})}});
 };
 add(1,'binary_sensor.anchor','occupancy',null,'on',area,['habitus_zone','room']);
 add(2,'sensor.old',role,unit,'20',area,['room'],group?'group':null);
 add(3,'sensor.part_a',role,unit,'19');add(4,'sensor.part_b',role,unit,'21');
 add(5,'sensor.foreign',role,unit,'22',other);
 const context={zone_id:'ha-zone-'+k(1).slice(9),label_id:'room',area_id:area,role};
 const row=(n,eid,kind='sensor',source_ids=[])=>({entity_id:eid,member_id:k(n),revision:'a'.repeat(64),unit,kind,source_ids});
 const c={...context,configured_reference:row(2,'sensor.old',group?'group':'sensor',group?['sensor.part_a','sensor.part_b']:[]),
   candidates:[row(3,'sensor.part_a'),row(4,'sensor.part_b')],effect:'draft-only',consumer_status:'unknown',write_supported:false};
 const history=group?[{...context,...row(2,'sensor.old','aggregate',['sensor.part_a','sensor.part_b']),sources_complete:true}]:[];
 return {raw:{labels,entities,areas:[{area_id:area,[field]:'sensor.old'},{area_id:other}],devices,states,programs:{},zone_climate_history:history,
   zone_climate_alternatives:[c]},c,field,entity:eid=>entities.find(r=>r.entity_id===eid),state:eid=>states.find(r=>r.entity_id===eid)};
};
test('Temperature/feuchte, existing area reference and exact local alternative roles, no changes to native reference or history',async()=>{
 const {prepareHaZones}=await import(web);
 for(const [role,unit,group] of [['temperature','°C',false],['temperature','°F',false],['humidity','%',true],['temperature','°C',true]]){
  const f=mk(role,unit,group);const {zones:[z]}=prepareHaZones(f.raw,'snapshot');
  const r=z.climateAlternatives.get(role);
  assert.ok(r,role+' '+unit+' '+group);assert.equal(r.configured.row.entity_id,'sensor.old');
  assert.deepEqual(r.candidates.map(c=>c.row.entity_id),['sensor.part_a','sensor.part_b']);
  assert.ok(Object.isFrozen(r.configured.source_ids)&&Object.isFrozen(r.candidates));
  assert.equal(z.input.scopeAliasInput.areaMeasurements.declaration[f.field],'sensor.old');
  assert.equal(z.climateHistory.size,group?1:0);
 }
});
test('Reject fabricated, stale or wrong-role/scope/group reference DTOs',async()=>{
 const {prepareHaZones}=await import(web);
 const cases=[
  f=>f.c.zone_id='foreign',f=>f.c.label_id='other',f=>f.c.area_id='area_other',f=>f.c.role='humidity',
  f=>f.c.effect='save',f=>f.c.write_supported=true,f=>f.c.consumer_status='complete',
  f=>f.c.configured_reference.entity_id='sensor.part_a',f=>f.c.configured_reference.member_id=k(3),
  f=>f.raw.areas[0][f.field]=null,f=>f.raw.areas[0][f.field]='sensor.part_b',
  f=>f.c.candidates[0].revision='bad',f=>f.c.candidates[0].entity_id='sensor.foreign',
  f=>f.c.candidates[0].member_id=k(4),f=>f.c.candidates.push({...f.c.candidates[0]}),
  f=>f.c.candidates[0].source_ids=['sensor.part_b'],f=>f.c.candidates[0].kind='group',
  f=>f.entity('sensor.part_a').value_origin='template',f=>f.entity('sensor.part_a').area_id='area_other',
  f=>f.entity('sensor.part_a').device_id=null,f=>f.entity('sensor.part_a').device_id='d2',
  f=>f.state('sensor.part_a').attributes.restored=true,f=>f.state('sensor.part_a').attributes.unit_of_measurement='°F',
  f=>f.state('sensor.old').attributes.assumed_state=true,f=>f.raw.zone_climate_alternatives.push({...f.c})
 ];
 for(const mutate of cases){const f=mk();mutate(f);const {zones:[z]}=prepareHaZones(f.raw,'snapshot');assert.equal(z.climateAlternatives.size,0,mutate.toString());}
 for(const mutate of [
  f=>f.raw.zone_climate_history=[],f=>f.raw.zone_climate_history[0].source_ids=['sensor.part_a','sensor.foreign'],
  f=>f.c.configured_reference.source_ids=['sensor.part_a','sensor.foreign']
 ]){
  const f=mk('temperature','°C',true);mutate(f);const {zones:[z]}=prepareHaZones(f.raw,'snapshot');assert.equal(z.climateAlternatives.size,0,mutate.toString());
 }
});
