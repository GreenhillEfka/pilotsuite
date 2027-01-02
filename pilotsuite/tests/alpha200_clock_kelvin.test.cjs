'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const L='light.kelvin',G='input_boolean.handsperre',A='binary_sensor.p';
const C={min_kelvin:2200,max_kelvin:4000,manual_guard:G,night_kelvin:2700,day_kelvin:4200,anchors:[360,600,960,1260],time_basis:'ha_local_clock'};
const fields={target:L,action:'light.turn_on',when:'entered',minutes:1,lux:null,below:null,recipe_version:3,color_temperature:C};
function fixture(){
  const mk=(domain,entity_id,device_id,i)=>({domain,entity_id,device_id,snapshot_id:'snap',member_id:'registry:'+String(i).repeat(32),label:entity_id});
  const lamp=mk('light',L,'device',1),guard=mk('input_boolean',G,null,2);
  const links=[lamp,guard].map(r=>({member_id:r.member_id,entity_id:r.entity_id,
    registry_row:{id:r.member_id.slice(9),entity_id:r.entity_id,labels:['z']},stock_member:{state:'off'}}));
  return {scope:{zone_id:'zone',tag:'z',snapshot_id:'snap',anchor:A},lightColors:new Map([[lamp,{modes:['color_temp'],kelvin:[2200,4000],effect_active:false}]]),
    input:{deviceContent:{entity_metadata:[lamp,guard]},scopeAliasInput:{preparation:{registry_member_links:links}}}};
}
const expected=(c,m)=>{
  const [a,b,d,e]=c.anchors;
  // Independent exact rational smoothstep, using BigInt products.
  const [x,n]=m<=a||m>=e?[0,1]:m>=b&&m<=d?[1,1]:m<b?[m-a,b-a]:[e-m,e-d];
  const X=BigInt(x),N=BigInt(n),den=N*N*N,Q=3n*X*X*N-2n*X*X*X;
  const total=BigInt(c.night_kelvin)*den+BigInt(c.day_kelvin-c.night_kelvin)*Q;
  const rounded=Number((2n*total+den)/(2n*den));
  return Math.max(c.min_kelvin,Math.min(c.max_kelvin,rounded));
};
test('Tagesweiß V3: alle Minuten und exakte Grenzzeiten, Rundung und Zielbegrenzung',async()=>{
  const {kelvinAtClock,validKelvinRecipe}=await import('../pilotsuite/web/ha-zone-data.mjs');
  for(const c of [C,{...C,anchors:[0,1,2,1439],night_kelvin:1800,day_kelvin:7100},
      {...C,anchors:[0,500,1100,1439],night_kelvin:1,day_kelvin:20000},
      {...C,night_kelvin:3500,day_kelvin:3500}]){
    assert.equal(validKelvinRecipe(c,3),true);
    for(let m=0;m<1440;m++)assert.equal(kelvinAtClock(c,m),expected(c,m),String(m));
  }
  for(const [m,k] of [[359,2700],[360,2700],[480,3450],[600,4000],[960,4000],[1110,3450],[1260,2700],[1439,2700]])
    assert.equal(kelvinAtClock(C,m),k);
  for(const m of [-1,1440,NaN,2.5,null,'330'])assert.equal(kelvinAtClock(C,m),null);
  for(const c of [{...C,anchors:[1,1,2,3]},{...C,anchors:[1,3,2,4]},{...C,anchors:[0,-1,2,3]},{...C,anchors:[0,1,2,1440]},
    {...C,time_basis:'browser_clock'},{...C,day_kelvin:1}])assert.equal(kelvinAtClock(c,360),null);
});
test('V3 serializer is explicit; no browser time, arbitrary curve, conflicting script, or unsupported lamp is substituted',async()=>{
  const {ruleInput,simulateRule}=await import('../pilotsuite/web/ha-rules.mjs');
  const z=fixture(),r=ruleInput(z,'ref',fields);
  assert.deepEqual(r.color_temperature,C);assert.equal(r.recipe_version,3);
  assert.notEqual(r.color_temperature.anchors,C.anchors);
  assert.equal(simulateRule(z,r,{transition:'entered',elapsed:2}),'color_guarded');
  for(const delta of [{recipe_version:2},{recipe_version:undefined},{color_temp_kelvin:2700},
    {color_temperature:{...C,time_basis:'tod'}},{color_temperature:{...C,anchors:[1,2,3,3]}},
    {color_temperature:{...C,kelvin:2700}},{color_temperature:{...C,weather:'rain'}},{music_script:'script.music'},
    {action:'light.turn_off'},{when:'left'}])
    assert.throws(()=>ruleInput(z,'ref',{...fields,...delta}));
  z.input.scopeAliasInput.preparation.registry_member_links[1].stock_member.state='unknown';
  assert.throws(()=>ruleInput(z,'ref',fields));
});
test('Exact V3 graph roundtrip, changed type/step/metadata never becomes V1 or V2',async()=>{
  const {managedRecipe}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const d={managed:true,partial:false,recipe_version:3,color_temperature:C,
     steps:[{kind:'trigger',label:'state',entity:A,references:[A],from:'off',to:'on',minutes:1},
       {kind:'condition',label:'template',entity:null,references:[G,L],color_guard:true},
       {kind:'action',label:'light.turn_on',entity:L,references:[L],color_clock:true}],edges:[[0,1],[1,2]]};
  assert.deepEqual(managedRecipe(d,A),fields);
  for(const mutate of [x=>{x.recipe_version=2},x=>{delete x.recipe_version},x=>{delete x.color_temperature},
     x=>{x.steps.at(-1).color_clock=false},x=>{x.steps.at(-1).kelvin=2700},
     x=>{x.steps[1].color_guard=false},x=>{x.color_temperature.anchors[1]=0},x=>{x.partial=true}]){
    const c=structuredClone(d);mutate(c);assert.equal(managedRecipe(c,A),null);
  }
});
test('Combined linked window, fixed absolute limit and HA-local colour curve keep one explicit request',async()=>{
  const {ruleInput,simulateRule}=await import('../pilotsuite/web/ha-rules.mjs');
  const {kelvinAtClock}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const z=fixture(),lamp=z.input.deviceContent.entity_metadata[0];
  const a='input_datetime.early',b='input_datetime.late',time_helpers={after:a,before:b};
  z.incomplete=false;z.lightKinds=new Map([[lamp.member_id,'leaf']]);
  z.timeDraft={sources:new Map([[1,{entity_id:a,kind:'clock',value:'22:00:00'}],[2,{entity_id:b,kind:'clock',value:'06:00:00'}]])};
  const light_targets=[{entity_id:L,member_id:lamp.member_id}];
  const time_window={after:'05:00',before:'07:00'};
  const r=ruleInput(z,'ref',{...fields,time_helpers,time_offset_minutes:120,time_window,light_targets});
  assert.deepEqual(r.time_helpers,time_helpers);assert.deepEqual(r.time_window,time_window);
  assert.deepEqual(r.light_targets,light_targets);assert.deepEqual(r.color_temperature,C);
  for(const [time,expected] of [['04:59','outside'],['05:00','color_guarded'],['06:59','color_guarded'],['07:00','outside'],['23:59','outside']])
    assert.equal(simulateRule(z,r,{transition:'entered',elapsed:2,time}),expected);
  // A positive colour indication stays conditional; colour's four HA-local anchors never shift.
  assert.equal(kelvinAtClock(r.color_temperature,480),3450);
  assert.equal(kelvinAtClock(ruleInput(z,'r',{...r,time_offset_minutes:0}).color_temperature,480),3450);
  for(const delta of [{music_script:'script.any'},{quiet_guard:'input_boolean.other'},{absolute_window:{after:'00:00',before:'06:00'}},
      {color_temperature:{...C,time_basis:'browser_clock'}},{time_offset_minutes:721},{light_targets:[{...light_targets[0],member_id:'registry:'+'3'.repeat(32)}]}])
    assert.throws(()=>ruleInput(z,'r',{...r,...delta}));
  z.lightKinds.set(lamp.member_id,'group');
  assert.throws(()=>ruleInput(z,'r',r));
});
test('Combined canonical graph keeps the independent absolute and colour gates after removing the linked gate for reconstruction',async()=>{
  const {managedRecipe}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const a='input_datetime.early',b='input_datetime.late',pair={after:a,before:b,time_offset_minutes:30};
  const empty={kind:'condition',entity:null,references:[]};
  const d={managed:true,partial:false,recipe_version:3,color_temperature:C,
     steps:[{kind:'trigger',label:'state',entity:A,references:[A],from:'off',to:'on',minutes:1},
       {...empty,label:'template',clock_guard:true},{...empty,label:'template',clock_link:true,clock_offset_minutes:30},
       {...empty,label:'time',after:'05:00:00',before:'07:00:00'},
       {...empty,label:'template',references:[G,L],color_guard:true},
       {kind:'action',label:'light.turn_on',entity:L,references:[L],color_clock:true}],
     edges:[[0,1],[1,2],[2,3],[3,4],[4,5]]};
  const expected={...fields,time_helpers:{after:a,before:b},time_offset_minutes:30,time_window:{after:'05:00',before:'07:00'}};
  assert.deepEqual(managedRecipe(d,A,[],pair),expected);
  for(const alter of [
    x=>{x.steps[2].clock_offset_minutes=0},x=>{x.steps[3].branch=['not']},x=>{x.steps[4].color_guard=false},
    x=>{x.steps[4].references=[L]},x=>{x.steps.at(-1).color_clock=false},
    x=>{x.color_temperature.anchors[0]=1000},x=>{delete x.recipe_version},x=>{x.edges[2]=[2,4]},
    x=>{x.steps[3].after='05:00:01'},x=>{x.partial=true}])
  {
    const bad=structuredClone(d);alter(bad);assert.equal(managedRecipe(bad,A,[],pair),null);
  }
  assert.equal(managedRecipe(d,A,[],{...pair,time_offset_minutes:-30}),null);
  assert.equal(managedRecipe(d,A),null);
  const fixed=structuredClone(d);
  fixed.recipe_version=2;fixed.color_temperature={kelvin:2700,min_kelvin:2200,max_kelvin:4000,manual_guard:G};
  delete fixed.steps.at(-1).color_clock;fixed.steps.at(-1).kelvin=2700;
  assert.equal(managedRecipe(fixed,A,[],pair).color_temperature.kelvin,2700);
});
test('Current combined-window overlap is exact, including midnight and empty intersection',async()=>{
  const {clockIntersection}=await import('../pilotsuite/web/ha-rules.mjs');
  const w=(after,before)=>({after,before});
  assert.deepEqual(clockIntersection(w('00:00','08:00'),w('05:00','07:00')),[w('05:00','07:00')]);
  assert.deepEqual(clockIntersection(w('22:00','06:00'),w('23:30','01:00')),[w('23:30','01:00')]);
  assert.deepEqual(clockIntersection(w('20:00','18:00'),w('09:00','07:00')),[w('09:00','18:00'),w('20:00','07:00')]);
  assert.deepEqual(clockIntersection(w('00:00','08:00'),w('08:00','09:00')),[]);
  assert.equal(clockIntersection(w('23:00','23:00'),w('08:00','09:00')),null);
});
