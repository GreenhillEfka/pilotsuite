'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const L='light.kelvin',G='input_boolean.handsperre',A='binary_sensor.p';
const c={kelvin:2700,min_kelvin:2200,max_kelvin:4000,manual_guard:G};
function fixture(){
  const mk=(domain,entity_id,device_id,i)=>({domain,entity_id,device_id,snapshot_id:'snap',member_id:'registry:'+String(i).repeat(32),label:entity_id});
  const lamp=mk('light',L,'device',1),guard=mk('input_boolean',G,null,2);
  const links=[lamp,guard].map(r=>({member_id:r.member_id,entity_id:r.entity_id,
    registry_row:{id:r.member_id.slice(9),entity_id:r.entity_id,labels:['z']},stock_member:{state:'off'}}));
  const zone={scope:{zone_id:'zone',tag:'z',snapshot_id:'snap',anchor:A},lightColors:new Map([[lamp,{modes:['color_temp'],kelvin:[2200,4000],effect_active:false}]]),
    input:{deviceContent:{entity_metadata:[lamp,guard]},scopeAliasInput:{preparation:{registry_member_links:links}}}};
  return {zone,lamp,guard,links};
}
const fields={target:L,action:'light.turn_on',when:'entered',minutes:1,lux:null,below:null,recipe_version:2,color_temperature:c};
test('Kelvin V2 serializes the whole explicit request; unsupported/incomplete intent cannot become V1',async()=>{
  const {ruleInput,simulateRule}=await import('../pilotsuite/web/ha-rules.mjs');
  const {zone,lamp,links}=fixture();
  const request=ruleInput(zone,'ref',fields);
  assert.deepEqual(request.color_temperature,c);assert.equal(request.recipe_version,2);
  assert.equal(simulateRule(zone,request,{transition:'entered',elapsed:2}), 'color_guarded');
  for(const delta of [{recipe_version:1},{color_temp_kelvin:2700},{color_temperature:null},{color_temperature:{...c,kelvin:4100}},
    {color_temperature:{...c,manual_guard:'input_boolean.other'}},{when:'left'},{action:'light.turn_off'}])
    assert.throws(()=>ruleInput(zone,'ref',{...fields,...delta}));
  links[1].stock_member.state='on';assert.throws(()=>ruleInput(zone,'ref',fields));
  links[1].stock_member.state='off';zone.lightColors.get(lamp).kelvin=[2200,3000];
  assert.throws(()=>ruleInput(zone,'ref',fields));
  zone.lightColors.delete(lamp);assert.throws(()=>ruleInput(zone,'ref',fields));
});
test('Kelvin V2 exact projected guard and action are needed for roundtrip; malformed variants never become V1',async()=>{
  const {managedRecipe}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const detail={managed:true,partial:false,recipe_version:2,color_temperature:c,
    steps:[{kind:'trigger',label:'state',entity:A,references:[A],from:'off',to:'on',minutes:1},
      {kind:'condition',label:'template',entity:null,references:[G,L],color_guard:true},
      {kind:'action',label:'light.turn_on',entity:L,references:[L],kelvin:2700}],edges:[[0,1],[1,2]]};
  assert.deepEqual(managedRecipe(detail,A),fields);
  for(const breakage of [
    d=>{delete d.recipe_version;},d=>{delete d.color_temperature;},
    d=>{d.steps.at(-1).kelvin=2701;},d=>{d.steps.at(-1).extra='unknown';},
    d=>{d.steps[1].references=[L];},d=>{d.steps[1].color_guard=false;},
    d=>{d.edges[0]=[0,2];},d=>{d.edges[0]=null;},d=>{d.partial=true;}]) {
    const d=structuredClone(detail);breakage(d);assert.equal(managedRecipe(d,A),null);
  }
  const ordinary=structuredClone(detail);
  delete ordinary.recipe_version;delete ordinary.color_temperature;ordinary.steps.splice(1,1);ordinary.edges=[[0,1]];delete ordinary.steps[1].kelvin;
  const legacy=managedRecipe(ordinary,A);
  assert.ok(legacy);assert.equal(Object.hasOwn(legacy,'color_temperature'),false);
});
