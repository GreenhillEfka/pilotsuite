'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const web='../pilotsuite/web/';
const M=n=>'registry:'+n.toString(16).padStart(32,'0');
const Z='ha-zone-'+M(1).slice(9);
const R='a'.repeat(64);
const row=(entity_id,n,labels)=>({entity_id,id:M(n).slice(9),labels,hidden_by:null,disabled_by:null});
function wire(){
  const local=[row('binary_sensor.anchor',1,['habitus_zone','z']),row('binary_sensor.direct',2,['z']),
    row('input_boolean.helper',3,['z']),row('automation.presence',4,['z']),
    row('sensor.lux',5,['z']),row('sensor.wrong',6,['z'])];
  const states=local.map(r=>({entity_id:r.entity_id,state:r.entity_id.startsWith('sensor.')?'0':'on',attributes:
    {device_class:r.entity_id==='binary_sensor.anchor'?'occupancy':r.entity_id.startsWith('binary_sensor.')?'motion':
      r.entity_id.startsWith('sensor.')?'illuminance':null,...(r.entity_id==='sensor.lux'?{unit_of_measurement:'lx'}:
      r.entity_id==='sensor.wrong'?{unit_of_measurement:'%'}:{})}}));
  const candidate=(entity_id,n,kind,basis,extra={})=>({zone_id:Z,label_id:'z',entity_id,member_id:M(n),kind,basis,
    group:false,direct:local.some(r=>r.entity_id===entity_id),shared:false,local:local.some(r=>r.entity_id===entity_id),
    roleCertain:true,reported:true,name:'Gleicher Name',sources:null,rules:[],suggestedName:null,...extra});
  const claim=relation=>[{entity_id:'automation.presence',revision:R,relation}];
  const items=[candidate('binary_sensor.direct',2,'presence','member'),
    candidate('binary_sensor.unassigned',7,'presence','trigger',{rules:claim('trigger'),suggestedName:'PilotSuite · Raum · Präsenz · 123'}),
    candidate('binary_sensor.condition',8,'presence','rule',{rules:claim('reference')}),
    candidate('binary_sensor.shared',9,'presence','area',{shared:true}),
    candidate('input_boolean.helper',3,'presence_helper','member',{roleCertain:true}),
    candidate('sensor.lux',5,'lux','member'),candidate('sensor.wrong',6,'lux','member',{roleCertain:false})];
  const programs={'automation.presence':{revision:R,partial:true,managed:false,
    steps:[{kind:'trigger',label:'state',entity:null,references:[]},
      {kind:'action',label:'input_boolean.turn_on',entity:'input_boolean.helper',references:['input_boolean.helper']}],edges:[[0,1]]}};
  return {labels:['habitus_zone','z'].map(label_id=>({label_id,name:label_id})),
    entities:local,states,areas:[],devices:[],programs,incomplete:false,
    reuse_review:[{zone_id:Z,label_id:'z',complete:true,candidates:items,anchorSources:[{entity_id:'binary_sensor.direct',member_id:M(2)}]}]};
}
async function status(data,kind='presence'){
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const {reuseStatus}=await import(web+'ha-zone-helpers.mjs');
  const {zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const [zone]=prepareHaZones(data,'synthetic').zones;
  return {zone,...reuseStatus(zone,zoneFacts(zone),kind)};
}
test('native anchor input outranks another trigger; read condition and shared candidate do not establish binding',async()=>{
  const s=await status(wire());
  assert.equal(s.complete,true);
  assert.equal(s.recommended.entity_id,'binary_sensor.direct');
  assert.equal(s.recommended.rank,4);
  assert.equal(s.existing[0].entity_id,'binary_sensor.direct');
  assert.equal(s.existing[0].rank,4);
  const helper=await status(wire(),'presence_helper');
  assert.equal(helper.recommended,null);
  assert.equal(helper.existing[0].roleCertain,false);
  assert.equal(s.candidates.find(r=>r.entity_id==='binary_sensor.condition').rank,1);
  assert.equal(s.anchor.state,'on');
  assert.deepEqual(s.anchor.sources,[{entity_id:'binary_sensor.direct',member_id:M(2)}]);
  assert(!s.zone.input.deviceContent.entity_metadata.some(r=>r.entity_id==='binary_sensor.unassigned'));
  const lux=await status(wire(),'lux');
  assert.equal(lux.recommended.entity_id,'sensor.lux');
  assert.equal(lux.recommended.value.state,'0');
});
test('equal explicit triggers require choice; unavailable and shared do not get automatic recommendation',async()=>{
  const d=wire(),c=d.reuse_review[0].candidates,second='binary_sensor.second_anchor_input';
  d.entities.push(row(second,12,['z']));
  d.states.push({entity_id:second,state:'on',attributes:{device_class:'motion'}});
  c.push({...c[0],entity_id:second,member_id:M(12)});
  d.reuse_review[0].anchorSources.push({entity_id:second,member_id:M(12)});
  let s=await status(d);
  assert.equal(s.recommended,null);
  assert.deepEqual(s.ties.map(r=>r.entity_id).sort(),['binary_sensor.direct',second]);
  c.at(-1).shared=true;c.at(-1).suggestedName=null;
  c[1].reported=false;
  s=await status(d);
  assert.equal(s.recommended.entity_id,'binary_sensor.direct');
});
test('identity mismatch, wrong rule revision, duplicate candidate and missing review all prevent absence proof',async()=>{
  const mutations=[
    d=>d.reuse_review[0].candidates[1].member_id=M(2),
    d=>d.reuse_review[0].candidates[1].rules[0].revision='b'.repeat(64),
    d=>d.reuse_review[0].candidates.push({...d.reuse_review[0].candidates[1]}),
    d=>delete d.reuse_review,
    d=>d.reuse_review[0].anchorSources[0].member_id=M(4)
  ];
  for(const mutate of mutations){
    const d=wire();mutate(d);
    const s=await status(d);
    assert.equal(s.complete,false);
    assert.equal(s.recommended,null);
    assert.equal(s.candidates.length,0);
    assert.equal(s.existing[0].entity_id,'binary_sensor.direct');
  }
});


test('existing nonlocal aggregate wins over a fresh group proposal; an unrelated kind does not suppress it',async()=>{
  const data=wire(),first=data.reuse_review[0].candidates.find(c=>c.kind==='presence'&&c.local);
  data.entities.push(row('binary_sensor.second',21,['z']));
  data.states.push({entity_id:'binary_sensor.second',state:'on',attributes:{device_class:'motion'}});
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const {zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const {moduleProposals}=await import(web+'ha-zone-helpers.mjs');
  const read=()=>{const [z]=prepareHaZones(data,'synthetic').zones;return moduleProposals(z,zoneFacts(z),'presence');};
  assert.ok(read().some(x=>x.kind==='presence'));
  data.reuse_review[0].candidates.push({...first,entity_id:'sensor.aggregate',member_id:M(22),kind:'lux',basis:'area',local:false,direct:false,group:true});
  assert.ok(read().some(x=>x.kind==='presence'),'unrelated lux group is not presence');
  data.reuse_review[0].candidates.push({...first,entity_id:'binary_sensor.aggregate',member_id:M(23),basis:'area',local:false,direct:false,group:true});
  assert.ok(!read().some(x=>x.kind==='presence'),'known existing group must be reused or explicitly reviewed before a new suggestion');
});
