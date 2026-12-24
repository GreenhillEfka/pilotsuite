'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/web/app-panel/zone-v27.js']]){
 const source=fs.readFileSync(path.join(__dirname,file),'utf8'),context={HTMLElement:class{},customElements:{get(){},define(){}}};
 vm.runInNewContext(source+'\nthis.underTest={psSensorComparisonRoster,psSensorComparisonChoices,psSensorComparisonReport,psSensorComparisonStateMarker,psSensorComparisonWitness,psSensorComparisonChoiceLease,psSensorComparisonWitnessMatches};',context);
 const {psSensorComparisonRoster:roster,psSensorComparisonChoices:choices,psSensorComparisonReport:report,psSensorComparisonStateMarker:marker,psSensorComparisonWitness:witness,psSensorComparisonChoiceLease:lease,psSensorComparisonWitnessMatches:matches}=context.underTest;
 const items=[{entity:'sensor.ref',name:'Referenz',unit:'°C'},{entity:'sensor.peer',name:'Zweitfühler',unit:'°F'},{entity:'sensor.coverage',name:'Deckung',unit:'%'}];
 const membership={truncated:false,items:items.map(row=>({entity:row.entity,relation:'assignment',label_ids:['zone']}))};
 const valid=()=>roster({truncated:false,items},membership);
 const raw={choices:[{entity:'sensor.ref',kind:'temperature',unit:'°C',proof:'a'.repeat(64)},{entity:'sensor.peer',kind:'temperature',unit:'°F',proof:'b'.repeat(64)}]};
 const pair=()=>{const result=choices(raw,valid());return [result.get('sensor.ref'),result.get('sensor.peer')];};
 const value={schema:'pilotsuite/sensor-comparison/1',basis:'ha_state_machine_reports_only',location_basis:'same_effective_registered_area',kind:'temperature',
  reference:{entity:'sensor.ref',unit:'°C',value:20,last_reported:'2026-01-02T03:04:05.001234+00:00'},
  peer:{entity:'sensor.peer',unit:'°F',value:73.4,last_reported:'2026-01-02T04:04:06.001234+01:00'},comparison_unit:'°C',difference_peer_minus_reference:3,report_skew_seconds:1};
 test(surface+' exact admitted roster and opaque choices',()=>{
  assert.equal(valid().size,3);
  assert.equal(roster({truncated:true,items},membership),null);
  assert.equal(roster({truncated:false,items:[...items,items[0]]},membership),null);
  assert.equal(roster({truncated:false,items}, {...membership,items:[...membership.items,membership.items[0]]}).has('sensor.ref'),false);
  assert.equal(choices(raw,valid()).size,2);
  for(const bad of [{choices:[...raw.choices,raw.choices[0]]},{choices:[{...raw.choices[0],entity:'sensor.foreign'}]},
   {choices:[{...raw.choices[0],proof:'<script>'}]},{choices:[{...raw.choices[0],unit:'%'}]},{choices:[{...raw.choices[0],name:'wrong'}]}])assert.equal(choices(bad,valid()),null);
 });
 test(surface+' exact returned signed conversion, aware timestamps, no score or proof',()=>{
  const [ref,peer]=pair(),checked=report(value,ref,peer);assert.equal(checked.difference_peer_minus_reference,3);
  assert.equal(checked.report_skew_seconds,1);assert(!JSON.stringify(checked).includes(raw.choices[0].proof));
  for(const bad of [{...value,location_basis:'explicit_same_location_confirmation'},{...value,difference_peer_minus_reference:0},
   {...value,report_skew_seconds:61},{...value,report_skew_seconds:2},{...value,peer:{...value.peer,entity:'sensor.other'}},
   {...value,reference:{...value.reference,last_reported:'2026-02-31T03:04:05+00:00'}},{...value,score:99}])assert.equal(report(bad,ref,peer),null);
 });
 const proof={schema:'pilotsuite/sensor-comparison-witness/1',basis:'ha_state_machine_change_timestamps_only',
  reference:{entity:'sensor.ref',last_changed:'2026-01-02T03:04:03.000000+00:00',last_updated:'2026-01-02T03:04:04.000000+00:00'},
  peer:{entity:'sensor.peer',last_changed:'2026-01-02T03:04:03.000000+00:00',last_updated:'2026-01-02T03:04:04.000000+00:00'}};
 test(surface+' witness exact complete canonical pair and timestamp ordering',()=>{
  const [ref,peer]=pair(),checked=report(value,ref,peer);
  assert.equal(witness(proof,checked).reference.entity,'sensor.ref');
  for(const bad of [null,{...proof,extra:true},{...proof,basis:'wrong'},{...proof,reference:{...proof.reference,entity:'sensor.foreign'}},
   {...proof,reference:{...proof.reference,last_changed:'2026-01-02T03:04:03+00:00'}},
   {...proof,reference:{...proof.reference,last_changed:'2026-01-02T03:04:04.000001+00:00'}},
   {...proof,reference:{...proof.reference,last_updated:'2026-01-02T03:04:05.001235+00:00'}},
   {...proof,peer:{...proof.peer,last_updated:'2026-01-02T04:04:04.000000+01:00'}},
   {...proof,peer:{...proof.peer,extra:true}}])assert.equal(witness(bad,checked),null);
 });
 test(surface+' complete canonical choice lease and exact server witness mapping',()=>{
  const selected=choices(raw,valid()),row=(entity)=>({entity,last_changed:'2026-01-02T03:04:03.123456+00:00',last_updated:'2026-01-02T03:04:04.654321+00:00'});
  const data={schema:'pilotsuite/sensor-comparison-choices-witness/1',basis:'ha_state_machine_change_timestamps_only',lease:'c'.repeat(64),expires_in_seconds:60,truncated:false,items:[row('sensor.ref'),row('sensor.peer')]};
  const admitted=lease(data,selected);assert.equal(admitted.lease,data.lease);assert.equal(admitted.rows.size,2);
  assert(matches(admitted.rows.get('sensor.ref'),data.items[0]));
  assert(!matches(admitted.rows.get('sensor.ref'),{...data.items[0],last_updated:'2026-01-02T03:04:04.654322+00:00'}));
  assert.equal(lease({...data,truncated:true},selected).truncated,true);
  for(const bad of [null,{...data,extra:true},{...data,lease:'x'},{...data,expires_in_seconds:61},{...data,truncated:'false'},
   {...data,items:[data.items[0]]},{...data,items:[data.items[0],data.items[0]]},{...data,items:[data.items[0],row('sensor.foreign')]},
   {...data,items:[{...data.items[0],last_changed:'2026-01-02T03:04:03.123Z'},data.items[1]]},
   {...data,items:[{...data.items[0],last_updated:'2026-01-02T03:04:03.123455+00:00'},data.items[1]]}])assert.equal(lease(bad,selected),null);
  const reading={...value.reference,last_reported:'2026-01-02T03:04:05.001234+00:00'},sample={entity_id:'sensor.ref',state:'20',attributes:{device_class:'temperature',unit_of_measurement:'°C'},last_changed:'2026-01-02T03:04:03.123Z',last_updated:'2026-01-02T03:04:04.654Z'};
  const get=(state,coarse)=>marker({'sensor.ref':state},reading,'temperature',true,data.items[0],coarse);
  assert.equal(get(sample,false),null);assert.equal(typeof get(sample,true),'string');
  assert.equal(get({...sample,last_updated:'2026-01-02T03:04:04.655Z'},true),null);
  assert.equal(get({...sample,last_updated:'2026-01-02T03:04:04.654000+00:00'},true),null);
  assert.equal(get({...sample,last_updated:'2026-01-02T03:04:04.654+00:00'},true),null);
  assert.equal(get({...sample,last_reported:'2026-01-02T03:04:05.001235+00:00'},true),null);
 });
 test(surface+' exact source/change witness allows older cached report only',()=>{
  const sample={entity_id:'sensor.ref',state:'20',attributes:{device_class:'temperature',unit_of_measurement:'°C'},
   last_changed:'2026-01-02T04:04:03+01:00',last_updated:'2026-01-02T03:04:04+00:00'};
  const get=(state,w=proof.reference)=>marker({'sensor.ref':state},value.reference,'temperature',true,w);
  assert.equal(typeof get(sample),'string');assert.equal(get({...sample,entity_id:'sensor.foreign'}),null);
  assert.equal(get({...sample,state:'21'}),null);assert.equal(get({...sample,attributes:{...sample.attributes,restored:true}}),null);
  assert.equal(get({...sample,last_updated:'later'}),null);
  assert.equal(get({...sample,last_updated:'2026-01-02T03:04:04.000001+00:00'}),null);
  assert.equal(get({...sample,last_changed:'2026-01-02T03:04:03.000001+00:00'}),null);
  assert.equal(get(sample,null),null);
  const [ref]=pair();
  assert.equal(typeof marker({'sensor.ref':sample},ref,'temperature',false),'string');
  assert.equal(marker({'sensor.ref':{...sample,last_changed:undefined}},ref,'temperature',false),null);
  assert.equal(marker({'sensor.ref':{...sample,last_updated:undefined}},ref,'temperature',false),null);
  assert.equal(get({...sample,last_reported:'2026-01-02T03:04:05.001235+00:00'}),null);
  assert.equal(typeof get({...sample,last_reported:'2026-01-02T04:04:05.001234+01:00'}),'string');
  assert.equal(typeof get({...sample,last_reported:'2026-01-02T03:04:05.001233+00:00'}),'string');
  assert.equal(get({...sample,last_reported:'2026-01-02T03:04:03.999999+00:00'}),null);
  assert.equal(get({...sample,last_reported:'invalid'}),null);
  assert.equal(get({...sample,last_reported:null}),null);
 });
}
