'use strict';
// Native roster membership is a bounded configuration fact, never a new aggregation.
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const web=process.env.PS_ALT_WEB?pathToFileURL(path.resolve(process.env.PS_ALT_WEB)+'/').href:'../pilotsuite/web/';
const k=n=>'registry:'+n.toString(16).padStart(32,'0'),rev='a'.repeat(64),area='area_one',role='temperature';
function fixture(){
 const labels=['habitus_zone','room','other'].map(label_id=>({label_id,name:label_id}));
 const entities=[],states=[],devices=[],programs={};
 const add=(n,eid,cls,u,state='20',a=area,tags=['room'],derivation=null)=>{
  const physical=eid.startsWith('sensor.')&&!derivation,device_id=physical?'d'+n:null;
  if(physical)devices.push({id:device_id,area_id:a,labels:tags});
  entities.push({entity_id:eid,id:k(n).slice(9),labels:tags,area_id:a,device_id,hidden_by:null,disabled_by:null,
    ...(derivation?{value_origin:derivation}:{})});
  states.push({entity_id:eid,state,last_updated:'2027-01-02T12:00:00Z',attributes:{device_class:cls,friendly_name:eid,...(u?{unit_of_measurement:u}:{})}});
 };
 add(1,'binary_sensor.anchor','occupancy',null,'on',area,['habitus_zone','room']);
 add(2,'sensor.mean',role,'°C','22',area,['room'],'group');
 add(3,'sensor.part_a',role,'°C','20');add(4,'sensor.part_b',role,'°C','24');
 add(5,'sensor.other',role,'°C','19');add(6,'sensor.foreign',role,'°C','22','area_other',['other']);
 const context={zone_id:'ha-zone-'+k(1).slice(9),label_id:'room',area_id:area,role};
 const row=(n,eid,kind='sensor',source_ids=[])=>({entity_id:eid,member_id:k(n),revision:rev,unit:'°C',kind,source_ids});
 const c={...context,configured_reference:row(2,'sensor.mean','group',['sensor.part_a','sensor.part_b']),
   candidates:[row(3,'sensor.part_a'),row(4,'sensor.part_b'),row(5,'sensor.other')],
   effect:'draft-only',consumer_status:'unknown',write_supported:false};
 const history={...context,...row(2,'sensor.mean','aggregate',['sensor.part_a','sensor.part_b']),sources_complete:true};
 return {labels,entities,areas:[{area_id:area,temperature_entity_id:'sensor.mean'},{area_id:'area_other'}],devices,states,programs,
   zone_climate_history:[history],zone_climate_alternatives:[c]};
}
async function load(raw=fixture()){
 const {prepareHaZones,brainMemberInfo}=await import(web+'ha-zone-data.mjs');
 const {climateReferenceMembership,climateReferenceMembershipText}=await import(web+'ha-member.mjs');
 const {zones:[zone]}=prepareHaZones(raw,'snapshot');
 const by=eid=>zone.input.deviceContent.entity_metadata.find(r=>r.entity_id===eid);
 return {zone,by,membership:r=>climateReferenceMembership(zone,r),brain:r=>brainMemberInfo(zone,r),text:climateReferenceMembershipText};
}
test('A=20 B=24 native group=22; both are group members, C explicitly not, foreign unknown; no aggregation or changed value',async()=>{
 const raw=fixture(),before=JSON.stringify(raw),v=await load(raw);
 const {pointText}=await import(web+'brain-scene-renderer.mjs');
 const display={names:false,values:false,tags:false};
 for(const eid of ['sensor.part_a','sensor.part_b']){
  assert.equal(v.membership(v.by(eid)),'member');
  assert.equal(v.brain(v.by(eid)).brainClimateMembership,'Teil der aktuellen Referenz');
  assert.equal(pointText(v.brain(v.by(eid)),display,true),'Teil der aktuellen Referenz · Stand beim Einlesen');
  assert.equal(pointText(v.brain(v.by(eid)),display,false),'');
 }
 assert.equal(v.membership(v.by('sensor.other')),'nonmember');
 assert.match(v.brain(v.by('sensor.other')).brainClimateMembership,/Nicht Teil.*vollständig belegt/);
 assert.match(pointText(v.brain(v.by('sensor.other')),display,true),/Nicht Teil.*vollständig belegt/);
 assert.equal(pointText({brainClimateMembership:'forged'},display,true),'');
 assert.equal(v.membership(v.by('sensor.mean')),'reference');
 assert.equal(v.membership({...v.by('sensor.part_a'),snapshot_id:'foreign'}),'unknown');
 assert.equal(v.membership({domain:'sensor',device_class:role,entity_id:'sensor.foreign',member_id:k(6),snapshot_id:'snapshot'}),'unknown');
 assert.equal(JSON.stringify(raw),before);
 assert.equal(v.zone.input.scopeAliasInput.areaMeasurements.declaration.temperature_entity_id,'sensor.mean');
 assert.equal(v.zone.input.scopeAliasInput.preparation.registry_member_links.find(l=>l.entity_id==='sensor.mean').stock_member.state,'22');
});
test('Missing, conflicting, stale, incomplete or forged membership remains open, never negative',async()=>{
 for(const mutate of [
  r=>r.zone_climate_history=[],r=>r.zone_climate_history[0].sources_complete=false,
  r=>r.zone_climate_history[0].source_ids=['sensor.part_a','sensor.foreign'],
  r=>r.zone_climate_history[0].source_ids=['sensor.part_a','sensor.part_a'],
  r=>r.zone_climate_history[0].area_id='area_other'
 ]){
  const raw=fixture();mutate(raw);const v=await load(raw);
  assert.equal(v.membership(v.by('sensor.part_a')),'unknown',mutate.toString());
  assert.equal(v.membership(v.by('sensor.other')),'unknown',mutate.toString());
 }
 const v=await load();
 const actual=v.zone.climateAlternatives.get(role);
 v.zone.climateAlternatives.set(role,{...actual,configured:{...actual.configured,source_ids:['sensor.part_a','sensor.other']}});
 assert.equal(v.membership(v.by('sensor.part_a')),'unknown');
 assert.equal(v.membership(v.by('sensor.other')),'unknown');
});
test('Native history proof alone may supply complete group roster; simple individual reference is not a group',async()=>{
 const raw=fixture();delete raw.zone_climate_alternatives;
 const a=await load(raw);
 assert.equal(a.membership(a.by('sensor.part_a')),'member');
 assert.equal(a.membership(a.by('sensor.other')),'nonmember');
 raw.areas[0].temperature_entity_id='sensor.part_a';
 const v=await load(raw);
 assert.equal(v.membership(v.by('sensor.other')),null);
});

test('Reused entity card retires the previous native membership caption when the new reference is direct or missing',async()=>{
 const {memberTools}=await import(web+'ha-member.mjs');
 const a=await load(),raw=fixture();
 const direct=fixture();direct.areas[0].temperature_entity_id='sensor.part_a';
 const b=await load(direct);
 raw.zone_climate_history=[];const partial=await load(raw);
 let children=[];
 const doc={createElement:()=>({dataset:{},remove(){children=children.filter(x=>x!==this);}})};
 const card={getAttribute:k=>k==='data-member-id'?a.by('sensor.part_b').member_id:null,
   querySelector:q=>q==='[data-climate-reference-membership]'?children.find(x=>Object.hasOwn(x.dataset,'climateReferenceMembership'))??null:null,
   append(...values){children.push(...values);}};
 const root={ownerDocument:doc,querySelectorAll:()=>[card]};
 const mount=z=>memberTools(root,z,{},()=>true);
 mount(a.zone);assert.equal(children.length,1);assert.equal(children[0].dataset.climateReferenceMembership,'member');
 mount(partial.zone);assert.equal(children.length,1);assert.equal(children[0].dataset.climateReferenceMembership,'unknown');
 mount(b.zone);assert.equal(children.length,0);
 mount(a.zone);assert.equal(children.length,1);
 const decl=a.zone.input.scopeAliasInput.areaMeasurements.declaration,scope=decl.scope;
 decl.scope={...scope,snapshot_id:'foreign'};mount(a.zone);assert.equal(children.length,0);
 decl.scope=scope;mount(a.zone);assert.equal(children.length,1);
 a.zone.input.scopeAliasInput.areaMeasurements.declaration.temperature_entity_id=null;
 mount(a.zone);assert.equal(children.length,0);
});
