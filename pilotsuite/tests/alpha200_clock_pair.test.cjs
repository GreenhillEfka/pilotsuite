'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const a='input_datetime.early',b='input_datetime.late';
const sample={action:'light.turn_on',target:'light.wall',when:'entered',minutes:1,lux:null,below:null,time_helpers:{after:a,before:b}};
function zone(){
  const lamp={label:'Lampe',entity_id:'light.wall',domain:'light'};
  return {scope:{zone_id:'z',tag:'tag',snapshot_id:'snap',anchor:'binary_sensor.p'},
    input:{deviceContent:{entity_metadata:[lamp]},scopeAliasInput:{preparation:{registry_member_links:[]}}},
    timeDraft:{sources:new Map([[1,{entity_id:a,kind:'clock',value:'22:00:00'}],[2,{entity_id:b,kind:'clock',value:'06:00:00'}]])}};
}
test('HA helper windows: after inclusive, before exclusive; overnight and newly observed boundary',async()=>{
  const {ruleInput,simulateRule}=await import('../pilotsuite/web/ha-rules.mjs');
  const z=zone(),fields=ruleInput(z,'ref',sample);
  assert.deepEqual(fields.time_helpers,sample.time_helpers);
  assert.equal(Object.hasOwn(fields,'time_window'),false);
  for(const [time,ok] of [['21:59',false],['22:00',true],['00:00',true],['05:59',true],['06:00',false]])
    assert.equal(simulateRule(z,fields,{transition:'entered',elapsed:1,time}),ok?'would_run':'outside');
  assert.equal(simulateRule(z,fields,{transition:'entered',elapsed:0,time:'22:00'}),'waiting');
  z.timeDraft.sources.get(1).value='21:30:00';
  assert.equal(simulateRule(z,fields,{transition:'entered',elapsed:1,time:'21:59'}),'would_run');
  assert.equal(simulateRule(z,fields,{transition:'entered',elapsed:1}),'unknown');
});
test('HA helper windows: no implicit fixed time, inferred ToD, colour, music or ambiguous input',async()=>{
  const {ruleInput,simulateRule}=await import('../pilotsuite/web/ha-rules.mjs');
  for(const change of [{kind:'tod'},{value:'21:01:02'},{value:'06:00:00'},{value:null},{entity_id:b}]){
    const z=zone();Object.assign(z.timeDraft.sources.get(1),change);
    assert.throws(()=>ruleInput(z,'ref',sample));
    assert.equal(simulateRule(z,sample,{transition:'entered',elapsed:1,time:'03:00'}),'unknown');
  }
  for(const edit of [{time_helpers:null},{time_helpers:{after:a,before:a}},{time_helpers:{...sample.time_helpers,minutes:1}},
      {time_window:{after:'10:00',before:'12:00'}},{recipe_version:2},{music_script:'script.x'},
      {when:'left'},{action:'light.turn_off'}])assert.throws(()=>ruleInput(zone(),'r',{...sample,...edit}));
});
test('HA helper windows: only a complete linear managed declaration rejoins two owner-bound sources',async()=>{
  const {managedRecipe}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const anchor='binary_sensor.p',condition={kind:'condition',entity:null,references:[]};
  const d={managed:true,partial:false,edges:[[0,1],[1,2],[2,3]],steps:[
    {kind:'trigger',label:'state',entity:anchor,references:[anchor],from:'off',to:'on',minutes:1},
    {...condition,label:'template',clock_guard:true},{...condition,label:'time',clock_link:true},
    {kind:'action',label:'light.turn_on',entity:'light.wall',references:['light.wall']}]};
  const read=r=>managedRecipe(r,anchor,[],sample.time_helpers);
  assert.deepEqual(read(d).time_helpers,sample.time_helpers);
  assert.equal(managedRecipe(d,anchor),null);
  for(const edit of [r=>r.steps[1].clock_guard=false,r=>r.steps[2].clock_link=false,r=>r.steps[2].branch=['test'],
      r=>r.steps[2].references=['sensor.other'],r=>r.partial=true,r=>r.managed=false,r=>r.edges[1]=[0,2],
      r=>r.steps[3].label='light.turn_off',r=>r.steps.splice(1,1)]){
    const bad=structuredClone(d);edit(bad);assert.equal(read(bad),null);
  }
});
test('Freezing a linked HA window is explicit, pins both current values and drops only inheritance',async()=>{
  const {ruleInput,simulateRule}=await import('../pilotsuite/web/ha-rules.mjs');
  const z=zone(),{time_helpers:pair,...plain}=sample;
  const freeze={...plain,freeze_time_helpers:pair,time_window:{after:'22:00',before:'06:00'}};
  const fixed=ruleInput(z,'ref',freeze);
  assert.deepEqual(fixed.freeze_time_helpers,pair);
  assert.deepEqual(fixed.time_window,freeze.time_window);
  assert.equal(Object.hasOwn(fixed,'time_helpers'),false);
  for(const delta of [{freeze_time_helpers:true},{time_window:null},{time_window:{after:'22:01',before:'06:00'}},
      {time_helpers:pair},{when:'left'},{recipe_version:2},{music_script:'script.x'}]){
    assert.throws(()=>ruleInput(z,'ref',{...freeze,...delta}));
  }
  const state={transition:'entered',elapsed:1,time:'21:45'};
  assert.equal(simulateRule(z,fixed,state),'outside');
  z.timeDraft.sources.get(1).value='21:30:00';
  assert.throws(()=>ruleInput(z,'ref',freeze));
  assert.equal(simulateRule(z,sample,state),'would_run');
  assert.equal(simulateRule(z,{...plain,time_window:fixed.time_window},state),'outside');
});
