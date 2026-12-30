'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const rules=()=>import('../pilotsuite/web/ha-rules.mjs');
const api=()=>import('../pilotsuite/web/ha-zone-data.mjs');
const helpers={duration:'input_number.wait',threshold:'input_number.low',brightness:'input_number.lamp'};
const anchor='binary_sensor.local',target='light.local',lux='sensor.illuminance';
const selection={target,when:'entered',minutes:37,lux,below:41,action:'light.turn_on',helpers};
const snapshot_id='S1';
function setup(){
  const pairs=[[target,null,null],[lux,'lx',0],[helpers.duration,'min',0],[helpers.threshold,'lx',30],[helpers.brightness,'%',70]];
  const entity_metadata=pairs.map(([entity_id],i)=>({entity_id,member_id:'m'+i,label:'Same name',
    snapshot_id,domain:entity_id.split('.')[0],device_class:entity_id===lux?'illuminance':null}));
  const links=pairs.map(([entity_id,unit,numeric],i)=>({member_id:'m'+i,entity_id,stock_member:{unit,numeric,state:String(numeric)}}));
  return {scope:{zone_id:'z',tag:'tag',snapshot_id,anchor},input:{deviceContent:{entity_metadata},
    scopeAliasInput:{preparation:{registry_member_links:links}}}};
}
const step=(kind,label,entity,helper,extra={})=>({kind,label,entity,helper,references:[entity,helper].sort(),...extra});
const spec={managed:true,partial:false,revision:'a'.repeat(64),steps:[
  step('trigger','state',anchor,helpers.duration,{from:'off',to:'on'}),
  step('condition','numeric_state',lux,helpers.threshold),step('action','light.turn_on',target,helpers.brightness)],edges:[[0,1],[1,2]]};
test('rule helpers reflect exactly the selected local values and the same simulation uses zero and strict lux',async()=>{
  const {ruleInput,ruleWalk}=await rules(),z=setup();
  const actual=ruleInput(z,'ref',selection);
  assert.deepEqual(actual,{...selection,zone_id:'z',label_id:'tag',ref:'ref',minutes:0,below:30});
  const sample={transition:'entered',elapsed:0,light:30};
  assert.equal(ruleWalk(z,selection,sample).status,'blocked');
  assert.equal(ruleWalk(z,selection,{...sample,light:29}).status,'would_run');
  z.input.scopeAliasInput.preparation.registry_member_links[2].stock_member={state:'7',numeric:7,unit:'min'};
  assert.equal(ruleWalk(z,selection,sample).status,'waiting');
});
test('unknown, wrong scope, wrong unit and changed helper identities cannot silently become fixed settings',async()=>{
  const {ruleInput}=await rules();
  for(const delta of [{state:'unavailable'},{state:'unknown'},{state:'2.5',numeric:2.5},{unit:'s'},{state:'1441',numeric:1441}]){
    const z=setup();Object.assign(z.input.scopeAliasInput.preparation.registry_member_links[2].stock_member,delta);
    assert.throws(()=>ruleInput(z,'r',selection));
  }
  for(const delta of [{brightness:helpers.duration},{duration:'input_number.absent'},{timer:'timer.a'},{threshold:null}]){
    assert.throws(()=>ruleInput(setup(),'r',{...selection,helpers:{...helpers,...delta}}));
  }
  for(const extra of [{action:'light.turn_off'},{lux:null}])assert.throws(()=>ruleInput(setup(),'r',{...selection,...extra}));
  const z=setup();z.input.deviceContent.entity_metadata[2].snapshot_id='S2';
  assert.throws(()=>ruleInput(z,'r',selection));
});
test('managed helper definitions round trip exact role references without inventing constants',async()=>{
  const {managedRecipe}=await api();
  assert.deepEqual(managedRecipe(spec,anchor),{...selection,minutes:null,below:null});
  for(const bad of [{helper:'input_number.other'},{minutes:5},{references:[anchor]},{references:[anchor,anchor]}]){
    const modified=structuredClone(spec);Object.assign(modified.steps[0],bad);
    assert.equal(managedRecipe(modified,anchor),null);
  }
  const external=structuredClone(spec);external.managed=false;
  assert.equal(managedRecipe(external,anchor),null);
});

async function pathView({managed=false,threshold=35,cls='illuminance',unit='lx',extra=false,source='on',partial=false,cross=false,sensor_groups=[],grouped=false}={}){
  const {prepareHaZones}=await api();
  const {zoneFacts}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:label_id}));
  const states=[],entities=[],areas=[{area_id:'alcove'}];
  function add(entity_id,tags,state,attributes={},more={}){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels:tags,area_id:'alcove',disabled_by:null,hidden_by:null,...more});
    states.push({entity_id,state,attributes,last_updated:'2026-01-02T03:04:05Z'});
  }
  add(anchor,['a','habitus_zone'],'off',{device_class:'occupancy'});
  add(lux,['a'],'0',{device_class:cls,unit_of_measurement:unit},grouped?{value_origin:'group'}:{});
  add(target,['a'],'on');
  add('automation.a',['a'],source);
  if(extra)add(helpers.threshold,cross?['b']:['a'],extra===true?'19':extra,
    {min:1,max:150,step:1,unit_of_measurement:'lx'});
  const declaration=typeof threshold==='string'?{helper:threshold}:{value:threshold};
  const fixed=(kind,label,entity,declared,more={})=>({kind,label,entity,
    references:[entity,...(declared.helper?[declared.helper]:[])],...(managed?{}:{declared}),...more});
  const steps=managed?spec.steps:[
    fixed('trigger','state',anchor,{role:'duration',value:0}),
    fixed('condition','numeric_state',lux,{role:'threshold',...declaration}),
    fixed('action','light.turn_on',target,{role:'brightness',value:65})];
  const programs={'automation.a':{managed,partial,revision:spec.revision,steps,edges:spec.edges}};
  const result=prepareHaZones({labels,states,entities,areas,devices:[],programs,sensor_groups,
    discovery_areas:[{area_id:'alcove',label_id:'a'}]},snapshot_id);
  const zone=result.zones[0],view=zoneFacts(zone);
  return {zone,rule:view.rules[0],view};
}
test('Zonenregel teilt Graph und Parameter mit dem Brain, auch bei deaktiviertem Bestand',async()=>{
  const {zone,rule}=await pathView({source:'off'});
  const {graph,parameters}=rule.program;
  assert.equal(rule.state,'off');assert.equal(rule.managed,false);
  assert.equal(graph,zone.input.companions.ruleInputs[0].rules[0]);
  assert.deepEqual(parameters.map(p=>[p.node,p.role,p.value]),[['n0','duration',0],['n1','threshold',35],['n2','brightness',65]]);
  assert.match(graph.nodes[1].label,/35 lx/);
  assert.deepEqual(graph.edges.map(e=>[e.from_node_id,e.to_node_id]),[['n0','n1'],['n1','n2']]);
  assert.equal(zone.parts.get(rule.refs[0]),'alcove');
  assert.equal(rule.program.recipe,null);
});
test('Nur lokale Luxreferenzen, keine fiktiven Parameter für Fremdhelfer oder abweichende Einheiten',async()=>{
  for(const params of [{unit:'%'},{cls:'humidity'},{threshold:0},{threshold:helpers.threshold,extra:true,cross:true}]){
    const {rule}=await pathView(params);
    assert.ok(!rule.program.parameters.some(p=>p.role==='threshold'));
    assert.ok(!rule.program.graph.nodes[1].label.includes(helpers.threshold));
  }
  const {rule}=await pathView({threshold:helpers.threshold,extra:'unavailable'});
  const field=rule.program.parameters.find(p=>p.role==='threshold');
  assert.equal(field.helper,helpers.threshold);
  assert.equal(field.value,undefined);
  assert.ok(rule.refs.some(r=>r.entity_id===field.helper));
});
test('Vorschlag für eine feste Luxgrenze nur ohne passenden Helfer, nie bei offenem Bezug',async()=>{
  const {helperAvailability}=await rules();
  for(const [args,want] of [[{},'offer'],[{extra:true},'present'],[{extra:'unavailable'},'uncertain'],[{partial:true},'uncertain']]){
    const {zone,rule}=await pathView(args);
    assert.equal(helperAvailability(zone,'threshold',rule),want);
  }
  const {zone,rule}=await pathView({threshold:helpers.threshold,extra:'unavailable'});
  assert.equal(helperAvailability(zone,'threshold',rule),'bound');
});

test('Sammelmeldung im lokalen Modul behält 0 lx, Abdeckung und eigenen Präsenzanker',async()=>{
  const entry={zone_id:'ha-zone-'+('1'.padStart(32,'0')),label_id:'a',member_id:'registry:'+('2'.padStart(32,'0')),
    kind:'lux',total:3,reported:2};
  const {zone,view}=await pathView({grouped:true,sensor_groups:[entry]});
  const [luxEntry]=view.groups.lux;
  assert.equal(luxEntry.value.numeric,0);
  assert.equal(zone.scope.anchor,anchor);
  assert.equal(zone.aggregates.size,1);
  assert.deepEqual(zone.aggregates.get(luxEntry.row),{kind:'lux',total:3,reported:2});
  for(const sample of [{zone_id:'other'},{label_id:'b'},{member_id:'other'},{kind:'temperature'},
    {reported:4},{reported:null},{total:129},{total:1},{total:2.5}]){
    const invalid=await pathView({grouped:true,sensor_groups:[{...entry,...sample}]});
    assert.equal(invalid.zone.aggregates.size,0);
  }
  assert.equal((await pathView({grouped:true,sensor_groups:[entry,entry]})).zone.aggregates.size,0);
  assert.equal((await pathView({sensor_groups:[entry]})).zone.aggregates.size,0);
});

test('Regelkarte erklärt HA-Bezeichnungen unter Beibehaltung der konkreten Werte',async()=>{
  const {stepCaption}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  assert.equal(stepCaption('state · Dauer 5 min · Test'),'Zustand · Dauer 5 min · Test');
  assert.equal(stepCaption('numeric_state · Luxgrenze über input_number.low · gemeldet 0 lx'),
    'Zahlenwert · Luxgrenze über input_number.low · gemeldet 0 lx');
  assert.equal(stepCaption('delay'),'Wartezeit');
  assert.equal(stepCaption('light.turn_on · Hue'),'Licht einschalten · Hue');
  assert.equal(stepCaption('light.turn_on_extra · Hue'),'light.turn_on_extra · Hue');
  assert.equal(stepCaption('Sonst · state · Lampe'),'Sonst · state · Lampe');
  assert.equal(stepCaption('Tür · Raum · delay'),'Tür · Raum · delay');
});
