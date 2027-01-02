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
test('Linked native window offsets are civil minutes, signed and bounded; no fixed-time interpretation',async()=>{
  const {ruleInput,simulateRule}=await import('../pilotsuite/web/ha-rules.mjs');
  const z=zone(),fields=ruleInput(z,'r',{...sample,time_offset_minutes:120});
  assert.equal(fields.time_offset_minutes,120);
  assert.deepEqual(fields.time_helpers,sample.time_helpers);
  for(const [time,ok] of [['23:59',false],['00:00',true],['07:59',true],['08:00',false]])
    assert.equal(simulateRule(z,fields,{transition:'entered',elapsed:1,time}),ok?'would_run':'outside');
  z.timeDraft.sources.get(1).value='21:30:00';
  assert.equal(simulateRule(z,fields,{transition:'entered',elapsed:1,time:'23:30'}),'would_run');
  assert.equal(simulateRule(z,{...fields,time_offset_minutes:-60},{transition:'entered',elapsed:1,time:'20:29'}),'outside');
  assert.equal(simulateRule(z,{...fields,time_offset_minutes:0},{transition:'entered',elapsed:1,time:'21:30'}),'would_run');
  for(const offset of [720,-720,0])assert.equal(ruleInput(z,'r',{...sample,time_offset_minutes:offset}).time_offset_minutes,offset);
  for(const offset of [721,-721,1.5,'1',NaN,null,true])assert.throws(()=>ruleInput(z,'r',{...sample,time_offset_minutes:offset}));
  for(const extra of [{exception:{after:'06:00',before:'07:00'}},{absolute_window:{after:'06:00',before:'07:00'}},
      {quiet_guard:'input_boolean.quiet_hours'},{conditions:[{condition:'not'}]}])
    assert.throws(()=>ruleInput(z,'r',{...sample,time_offset_minutes:60,...extra}));
  const {time_helpers,...plain}=sample;
  assert.throws(()=>ruleInput(z,'r',{...plain,time_offset_minutes:15,time_window:{after:'21:00',before:'07:00'}}));
});
test('Shifted gate must join one receipt-projected offset to matching owner proof',async()=>{
  const {managedRecipe}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const anchor='binary_sensor.p',condition={kind:'condition',entity:null,references:[]};
  const d={managed:true,partial:false,edges:[[0,1],[1,2],[2,3]],steps:[
    {kind:'trigger',label:'state',entity:anchor,references:[anchor],from:'off',to:'on',minutes:1},
    {...condition,label:'template',clock_guard:true},{...condition,label:'template',clock_link:true,clock_offset_minutes:-30},
    {kind:'action',label:'light.turn_on',entity:'light.wall',references:['light.wall']}]};
  const proof={...sample.time_helpers,time_offset_minutes:-30};
  assert.deepEqual(managedRecipe(d,anchor,[],proof).time_helpers,sample.time_helpers);
  assert.equal(managedRecipe(d,anchor,[],proof).time_offset_minutes,-30);
  for(const n of [undefined,0,30,721,'-30'])assert.equal(managedRecipe(d,anchor,[],{...proof,time_offset_minutes:n}),null);
  for(const n of ['time','sun','template+']){const c=structuredClone(d);c.steps[2].label=n;assert.equal(managedRecipe(c,anchor,[],proof),null);}
});
test('Only an unrestricted native house-pair draft is eligible for a persisted shift; absolute restrictions stay preview',async()=>{
  const {clockRuleOffers}=await import('../pilotsuite/web/ha-rules.mjs');
  const z=zone(),d=z.timeDraft;
  const first={...d.sources.get(1),member_id:'registry:a',revision:'a'.repeat(64)};
  const second={...d.sources.get(2),member_id:'registry:b',revision:'b'.repeat(64)};
  d.sources=new Map([[first.member_id,first],[second.member_id,second]]);
  const ref=r=>({member_id:r.member_id,revision:r.revision});
  const phase={phase:'nacht',after:ref(first),before:ref(second)};
  const local={modules:new Map()},shift={mode:'shift',base:'house',minutes:120};
  d.zones=new Map([['z',local]]); d.house=new Map([['nacht',phase]]);d.houseBounds=new Map();
  local.modules.set('light',shift);
  assert.deepEqual(clockRuleOffers(z),[[sample.time_helpers,'nacht',120]]);
  for(const policy of [
    {...shift,exception:{after:'06:00',before:'07:00'}},
    {...shift,restrict:{after:'06:00',before:'07:00'}},
    {...shift,base:'zone'},
    {...shift,minutes:null},
    {mode:'restrict',base:'house',after:'06:00',before:'07:00'},
    {...shift,future_constraint:true}
  ]){
    local.modules.set('light',policy);
    assert.deepEqual(clockRuleOffers(z),[]);
  }
  local.modules.set('light',shift);
  d.houseBounds.set('nacht',{after:'21:00',before:'05:00'});
  assert.deepEqual(clockRuleOffers(z),[]);
  d.houseBounds.clear();
  d.exception={after:'06:00',before:'07:00'};
  assert.deepEqual(clockRuleOffers(z),[]);
  delete d.exception;
  local.exception={after:'06:00',before:'07:00'};
  assert.deepEqual(clockRuleOffers(z),[]);
  delete local.exception;
  d.house.set('nacht',{...phase,exception:true});
  assert.deepEqual(clockRuleOffers(z),[]);
  d.house.set('nacht',phase);
  d.sources.delete(first.member_id);
  assert.deepEqual(clockRuleOffers(z),[]);
});
