'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const web='../pilotsuite/web/';
const id=n=>n.toString(16).padStart(32,'0');
const ts=s=>'2026-12-20T10:00:0'+s+'+01:00';
async function setup(baseline=ts(0)){
  const {prepareHaZones,acceptReadings}=await import(web+'ha-zone-data.mjs');
  const entities=[],states=[];
  function add(entity_id,labels,state,attributes={}){
    const n=entities.length+1;
    entities.push({entity_id,id:id(n),labels,hidden_by:null,disabled_by:null});
    states.push({entity_id,state,attributes,last_updated:baseline});
  }
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:label_id}));
  for(const x of ['a','b'])add('binary_sensor.'+x,['habitus_zone',x],'on',{device_class:'presence'});
  add('light.wall',['a','b'],'off'); add('input_number.wait',['a'],'5',{unit_of_measurement:'min',min:0,max:20,step:1});
  const {zones}=prepareHaZones({labels,states,entities,areas:[],devices:[]},'one');
  const submit=readings=>acceptReadings(zones,readings);
  const value=(z,n)=>zones[z].input.scopeAliasInput.preparation.registry_member_links[n].stock_member;
  return {zones,submit,value};
}
const light={member_id:'registry:'+id(3),entity_id:'light.wall',device_id:null,state:'on',attributes:{brightness:102},last_updated:ts(2)};
const num={member_id:'registry:'+id(4),entity_id:'input_number.wait',device_id:null,state:'7',
  attributes:{unit_of_measurement:'min',min:0,max:20,step:1},last_updated:ts(3)};
test('One newer physical HA reading updates both local reports, stale and ambiguous readings are ignored',async()=>{
  const {zones,submit,value}=await setup();
  const first=value(0,0);
  assert.equal(submit([light]).size,1);
  assert.equal(value(0,0),first);
  assert.equal(value(0,0).brightnessPct,40);
  assert.equal(value(1,0).state,'on');
  assert.equal(zones[1].input.scopeAliasInput.native_observations.records[0].record.brightnessPct,40);
  for(const bad of [{last_updated:ts(1)},{last_updated:ts(2)},{last_updated:'bad'},{member_id:num.member_id},
      {device_id:id(7)},{entity_id:'light.elsewhere'},{attributes:{restored:true}}]){
    assert.equal(submit([{...light,state:'off',last_updated:ts(3),...bad}]).size,0);
    assert.equal(value(0,0).state,'on');
  }
  const off={...light,state:'off',last_updated:ts(4),attributes:{}};
  assert.equal(submit([off,off]).size,0);
  assert.equal(submit([off]).size,1);
  assert.equal(value(1,0).state,'off');
  assert.equal(value(0,0).brightnessPct,undefined);
});
test('A neutral live light report clears shared Brain endpoints until a newer confirmed reading',async()=>{
  const {brainRuleNetwork}=await import(web+'brain-scene-renderer.mjs');
  const {zones,submit,value}=await setup();
  const networks=zones.map((zone,i)=>{
    const ref=zone.liveReports.get(light.member_id).row;
    const points=['rule',ref.member_id].map((member_id,j)=>({descriptor:{member_id},position:[j,0,0]}));
    const rule={member:'rule',row:{snapshot_id:ref.snapshot_id},refs:[ref],samples:new Map([[ref,value(i,0)]])};
    return ()=>brainRuleNetwork([rule],points,new Map());
  });
  const check=on=>{
    for(const run of networks){
      const n=run();
      assert.equal(n.lit.length,on?1:0);
      assert.equal(n.stateLinks.length,on?2:0);
    }
  };
  assert.equal(submit([light]).size,1);
  check(true);
  assert.equal(submit([{...light,state:'unknown',attributes:{},last_updated:ts(3)}]).size,1);
  assert.equal(submit([light]).size,0);
  check(false);
  for(const i of [0,1]){
    assert.equal(value(i,0).state,'unknown');
    assert.equal(value(i,0).brightnessPct,undefined);
  }
  assert.equal(submit([{...light,last_updated:ts(4)}]).size,1);
  check(true);
});
test('Reported minutes stay separate from configured bounds, zero and unavailable do not alias',async()=>{
  const {zones,submit,value}=await setup();
  assert.equal(value(0,1).numeric,5);
  assert.equal(submit([{...num,attributes:{...num.attributes,unit_of_measurement:'s'}}]).size,0);
  assert.equal(submit([{...num,attributes:{...num.attributes,step:2}}]).size,0);
  assert.equal(submit([num]).size,1);assert.equal(value(0,1).numeric,7);
  assert.equal(submit([{...num,last_updated:ts(5),state:'0'}]).size,1);
  assert.equal(value(0,1).numeric,0);
  assert.equal(submit([{...num,last_updated:ts(6),state:'unavailable',attributes:{}}]).size,1);
  assert.equal(value(0,1).state,'unavailable');
  assert.equal(value(0,1).numeric,undefined);assert.equal(value(0,1).unit,undefined);
  assert.equal(submit([{...num,last_updated:ts(7)}]).size,1);
  assert.equal(value(0,1).numeric,7);assert.equal(value(0,1).unit,'min');
  assert.equal(zones[1].input.deviceContent.entity_metadata.length,1);
});

test('A script updates the exact local Brain reference and inventory without fabricating an automation run',async()=>{
  const {prepareHaZones,acceptReadings}=await import(web+'ha-zone-data.mjs');
  const {zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id}));
  const ids=['binary_sensor.a','binary_sensor.b','script.music','script.other','automation.start'];
  const entities=ids.map((entity_id,i)=>({entity_id,id:id(i+1),hidden_by:null,disabled_by:null,
    labels:i<2?['habitus_zone',i?'b':'a']:i===2?['a','b']:['a']}));
  const states=ids.map((entity_id,i)=>({entity_id,state:'off',last_updated:ts(0),
    attributes:i<2?{device_class:'presence'}:{friendly_name:'Musik'}}));
  const programs={'automation.start':{revision:'a'.repeat(64),partial:false,managed:false,edges:[[0,1]],
    steps:[{kind:'trigger',label:'state',entity:ids[0],references:[ids[0]]},
      {kind:'action',label:'script.turn_on',entity:ids[2],references:[ids[2]]}]}};
  const {zones}=prepareHaZones({labels,entities,states,programs,areas:[],devices:[]},'one');
  const [a,b]=zones.map(zoneFacts),[rule]=a.rules,[ref]=rule.refs;
  const sample=rule.samples.get(ref);
  const {brainRuleNetwork}=await import(web+'brain-scene-renderer.mjs');
  const points=[rule.row,ref].map(({member_id},i)=>({descriptor:{member_id},position:[i,0,0]}));
  const run=(current,revision=rule.revision)=>brainRuleNetwork([rule],points,new Map(),
    new Map([[rule.id,{current,revision}]]));
  assert.equal(run(1).routeLinks.length,18,'one active automation highlights its linear configuration');
  assert.deepEqual(run(1).runLinks,[],'activity alone supplies no step evidence');
  for(const count of [0,2,null])assert.deepEqual(run(count).routeLinks,[]);
  assert.deepEqual(run(1,'x').routeLinks,[]);
  rule.partial=true;
  assert.deepEqual(run(1).routeLinks,[]);
  rule.partial=false;
  const entry=(facts,eid)=>facts.groups.more.find(e=>e.row.entity_id===eid)?.value;
  const inventory=z=>z.input.appRequests.nativeInventoryRequests[0].records.find(r=>r.native_id===ids[2]);
  assert.equal(sample,entry(a,ids[2]));
  assert.equal(sample.state,'off');
  const reading={member_id:ref.member_id,entity_id:ids[2],device_id:null,attributes:{},last_updated:ts(1),state:'on'};
  const send=changes=>acceptReadings(zones,[{...reading,...changes}]);
  for(const bad of [{entity_id:ids[3]},{device_id:'other'},{attributes:{action:'omitted'}},{state:'playing'}])
    assert.equal(send(bad).size,0);
  for(const [i,state] of ['on','off','on','unavailable','unknown'].entries()){
    assert.equal(send({state,last_updated:ts(i+1)}).size,1);
    assert.equal(sample.state,state);
    assert.equal(entry(b,ids[2]).state,state);
    const network=run(0);
    assert.deepEqual(network.scripts,state==='on'?[points[1].position]:[]);
    assert.deepEqual(network.running,[]);
    assert.deepEqual(network.stateLinks,[]);
    assert.deepEqual(network.routeLinks,[]);
    for(const zone of zones)assert.equal(inventory(zone).reported_state,state);
    assert.equal(entry(a,ids[3]).state,'off');
    assert.equal(send({}).size,0);
    assert.equal(sample.state,state);
    assert.equal(rule.state,'off');
    assert.equal(b.rules.length,0);
  }
});

test('A new report cannot be ordered against a missing snapshot timestamp',async()=>{
  const {submit,value}=await setup(null);
  assert.equal(submit([light,num]).size,0);
  assert.equal(value(0,0).state,'off');
  assert.equal(value(0,1).numeric,5);
});

// Metrics are only streamed for a stable direct HA measurement. This is the
// same stock member used by the device cards, not a separate sensor inventory.
async function metricFixture({kind='illuminance',unit='lx',state='0',updated=ts(0),reported,
                              metadata={},attributes={},device=true}={}){
  const {prepareHaZones,acceptReadings}=await import(web+'ha-zone-data.mjs');
  const labels=['habitus_zone','a','b','c'].map(label_id=>({label_id}));
  const entities=[],states=[];
  for(const tag of ['a','b','c']){
    const entity_id='binary_sensor.'+tag;
    entities.push({entity_id,id:id(entities.length+1),labels:['habitus_zone',tag],hidden_by:null,disabled_by:null});
    states.push({entity_id,state:'off',attributes:{device_class:'presence'},last_updated:ts(0)});
  }
  const entity_id='sensor.measure',member_id='registry:'+id(4);
  const props={device_class:kind,unit_of_measurement:unit};
  entities.push({entity_id,id:id(4),labels:['a','b'],device_id:id(9),hidden_by:null,disabled_by:null,...metadata});
  const device_id=entities.at(-1).device_id;
  states.push({entity_id,state,last_updated:updated,...(reported===undefined?{}:{last_reported:reported}),
    attributes:{friendly_name:'Messpunkt',...props,...attributes}});
  const {zones}=prepareHaZones({labels,entities,states,devices:device?[{id:id(9)}]:[],areas:[]},'sample');
  const sample={entity_id,member_id,device_id,state:'12.3',attributes:props,last_updated:ts(1)};
  const submit=(changes={},seen)=>acceptReadings(zones,[{...sample,...changes}],seen);
  const values=zones.slice(0,2).map(z=>z.input.scopeAliasInput.preparation.registry_member_links[0].stock_member);
  return {sample,zones,values,submit,bindings:zones.map(z=>z.liveReports.get(member_id))};
}

test('A metric updates both zone observations, including the timestamp alone and exact replays',async()=>{
  const {sample,zones,values,submit,bindings}=await metricFixture();
  assert.equal(bindings[2],undefined);
  assert.equal(zones[2].input.scopeAliasInput.native_observations.records.length,0);
  const repeat=new Set();
  assert.deepEqual(submit({},repeat).get(sample.member_id),{state:'12.3',unit:'lx',numeric:12.3});
  assert.equal(repeat.size,0);
  assert.equal(submit({state:'13'},repeat).size,0);
  assert.equal(repeat.size,0);
  assert.equal(submit({},repeat).size,0);
  assert.deepEqual([...repeat],[sample.member_id]);
  assert.equal(submit({last_updated:ts(2)}).size,1);
  assert.equal(submit({state:'77'}).size,0);
  for(const [i,value] of values.entries()){
    assert.equal(bindings[i].link.stock_member,value);
    assert.equal(value.numeric,12.3);
    const record=zones[i].input.scopeAliasInput.native_observations.records[0].record;
    assert.equal(record.reported_at,ts(2));
    assert.equal(record.numeric,12.3);
    assert.equal(record.entity.attributes.unit_of_measurement,'lx');
  }
});

test('Unknown measurements keep the unit for validation only, with no substitute reading',async()=>{
  const {ruleChoices}=await import(web+'ha-rules.mjs');
  for(const [kind,unit,low] of [['temperature','°C','-273.15'],['temperature','°F','-459.67'],
                               ['humidity','%','0'],['illuminance','lx','0']]){
    const {bindings,sample,zones,values,submit}=await metricFixture({kind,unit,state:'unavailable',metadata:{device_id:null}});
    assert.equal(bindings[0]?.unit,unit);
    assert.equal(values[0].unit,undefined);
    assert.equal(submit({state:low}).get(sample.member_id)?.numeric,Number(low));
    for(const state of ['unknown','unavailable']){
      assert.deepEqual(submit({state,last_updated:ts(state==='unknown'?2:3)}).get(sample.member_id),{state});
      for(const [i,value] of values.entries()){
        assert.equal(value.numeric,undefined);
        assert.equal(value.unit,undefined);
        assert.equal(bindings[i].unit,unit);
        assert.equal(bindings[i].report.record.numeric,undefined);
        assert.equal(bindings[i].report.record.entity.state,state);
        if(kind==='illuminance')assert.match(ruleChoices(zones[i]).sensors[0].name,/Messwert fehlt/);
      }
    }
    assert.equal(submit({state:'0',last_updated:ts(4)}).size,1);
    assert.equal(values[0].numeric,0);
    assert.equal(values[0].unit,unit);
    if(kind==='illuminance')assert.doesNotMatch(ruleChoices(zones[0]).sensors[0].name,/Messwert fehlt/);
  }
});

test('A changed identity, invalid value, new metadata or ambiguous order requires a fresh snapshot',async()=>{
  const {sample,values,submit,zones}=await metricFixture({kind:'humidity',unit:'%',state:'55'});
  const attrs=sample.attributes;
  for(const change of [{entity_id:'sensor.foreign'},{member_id:'registry:'+id(66)},{device_id:null},
      {state:'NaN'},{state:'1e999'},{state:'-1'},{state:'100.01'},{state:'1e-999'},{state:'on'},
      {last_updated:ts(0)},{last_updated:'bad'},{last_updated:'2028-02-30T10:00:00Z'},
      {last_reported:ts(3)},{attributes:{...attrs,friendly_name:'Other'}},{attributes:{...attrs,restored:true}},
      {attributes:{...attrs,device_class:'illuminance'}},{attributes:{...attrs,unit_of_measurement:'lx'}},
      {state:'unknown',attributes:{}},{state:'unavailable',attributes:{device_class:'humidity'}}]){
    assert.equal(submit(change).size,0,JSON.stringify(change));
    assert.equal(values[0].numeric,55);
  }
  const {acceptReadings}=await import(web+'ha-zone-data.mjs');
  assert.equal(acceptReadings(zones,[sample,sample]).size,0);
  assert.equal(submit({state:'100'}).size,1);
  for(const [kind,unit,state] of [['temperature','°C','-273.16'],['temperature','°F','-459.68'],['illuminance','lx','-0.1']]){
    assert.equal((await metricFixture({kind,unit})).submit({state}).size,0);
  }
});

test('Only explicit, unambiguous HA sensor metadata and scoped registry rows admit deltas',async()=>{
  for(const options of [{metadata:{value_origin:'group'}},{metadata:{value_origin:'min_max'}},
      {metadata:{device_class:'humidity'}},{device:false},{kind:'power',unit:'W'},{kind:'temperature',unit:'K'},
      {metadata:{device_class:'illuminance'},attributes:{device_class:undefined}},
      {attributes:{unit_of_measurement:undefined}},{attributes:{assumed_state:true}},
      {updated:null},{reported:'bad'},{reported:null},{attributes:{friendly_name:42}}]){
    const {bindings,submit}=await metricFixture(options);
    assert.equal(bindings[0],undefined,JSON.stringify(options));
    assert.equal(submit().size,0);
  }
  const stamp=n=>'2026-12-20T10:00:00.00000'+n+'+01:00';
  const {zones,values,submit}=await metricFixture({reported:stamp(2)});
  assert.equal(submit({last_updated:stamp(1)}).size,0);
  assert.equal(submit({last_updated:stamp(2)}).size,0);
  assert.equal(submit({last_updated:stamp(3)}).size,1);
  zones[0].scope={...zones[0].scope,tag:'other'};
  assert.equal(submit({state:'9',last_updated:stamp(4)}).size,1);
  assert.equal(values[0].numeric,12.3);
  assert.equal(values[1].numeric,9);
});

test('Only the same accepted sensor record may supersede a house snapshot after reopening',async()=>{
  const {liveMetric}=await import(web+'ha-zone-data.mjs');
  const {sample,zones,bindings,submit}=await metricFixture({kind:'temperature',unit:'°C'});
  const id=sample.member_id;
  assert.equal(liveMetric(zones[0],id),null);
  assert.equal(submit({state:'unknown'}).size,1);
  for(const i of [0,1])assert.equal(liveMetric(zones[i],id),bindings[i]);
  assert.equal(liveMetric(zones[2],id),null);
  assert.equal(submit({last_updated:ts(2)}).size,1);
  assert.equal(liveMetric(zones[0],id).link.stock_member.numeric,12.3);
  zones[0].input.scopeAliasInput.native_observations.records[0]={...bindings[0].report};
  assert.equal(liveMetric(zones[0],id),null);
  assert.equal(liveMetric(zones[1],id),bindings[1]);
  zones[1].scope={...zones[1].scope,revision:'new'};
  assert.equal(liveMetric(zones[1],id),null);
});

test('Live report updates the value and its status together, even after missing data',async()=>{
  const {refreshInventoryReport}=await import('../pilotsuite/web/zone-device-inventory-visual.mjs');
  let value=null,state='unknown';
  const status={textContent:'Meldung unbekannt',before:p=>{assert.equal(value,null);value=p;}};
  const card={isConnected:true,getAttribute:()=> 'a',setAttribute:(k,v)=>{assert.equal(k,'data-report-status');state=v;},
    ownerDocument:{createElement:()=>({setAttribute(){},remove(){value=null;}})},
    querySelector:key=>key.endsWith('status')?status:value};
  const update=(s,text)=>refreshInventoryReport(card,'a',s,text);
  update('0','0 lx');
  assert.equal(state,'supplied');assert.equal(value.textContent,'0 lx');
  assert.equal(status.textContent,'Meldung geliefert');
  refreshInventoryReport(card,'b','12','12 lx');
  assert.equal(value.textContent,'0 lx');
  update('unknown','Unbekannt');
  assert.equal(value,null);assert.equal(status.textContent,'Meldung unbekannt');
  update('unavailable','Nicht verfügbar');
  assert.equal(value,null);assert.equal(status.textContent,'Meldung nicht verfügbar');
  update('105','105 lx');
  assert.equal(value.textContent,'105 lx');assert.equal(state,'supplied');
  assert.equal(status.textContent,'Meldung geliefert');
});

// Native binary input is a display-only member. A valid uncertainty report is
// neutral even for a shared sensor; it must not claim any new automation run.
test('Native motion keeps an unknown stamped baseline and restores only with a newer admitted report',async()=>{
  const {prepareHaZones,acceptReadings}=await import(web+'ha-zone-data.mjs');
  const {brainRuleNetwork}=await import(web+'brain-scene-renderer.mjs');
  const {zoneFacts,quickIntent}=await import(web+'ha-zone-controls.mjs');
  const ids=['binary_sensor.a','binary_sensor.b','binary_sensor.motion','binary_sensor.peer',
    'automation.a','automation.b','light.a','light.b'];
  const entities=ids.map((entity_id,i)=>({entity_id,id:id(i+1),hidden_by:null,disabled_by:null,
    labels:i<2?['habitus_zone',i?'b':'a']:i===2?['a','b']:[i===5||i===7?'b':'a']}));
  const programs=Object.fromEntries(['a','b'].map(tag=>['automation.'+tag,{revision:'a'.repeat(64),partial:false,managed:false,
    steps:[{kind:'trigger',label:'state',entity:ids[2],references:[ids[2]]},
      {kind:'action',label:'light.turn_on',entity:'light.'+tag,references:['light.'+tag]}],edges:[[0,1]]}]));
  const setup=flags=>prepareHaZones({labels:['habitus_zone','a','b'].map(label_id=>({label_id})),entities,areas:[],devices:[],programs,
    states:ids.map((entity_id,i)=>({entity_id,state:i>=6?'off':'on',last_updated:ts(0),attributes:i<2?{device_class:'presence'}:i===2?{device_class:'motion',...flags}:i===3?{device_class:'motion'}:{}}))},'one').zones;
  const networkFor=zone=>{
    const binding=zone.liveReports.get('registry:'+id(3));assert.ok(binding);
    const facts=zoneFacts(zone),entry=facts.groups.presence.find(e=>e.row===binding.row);assert.ok(entry);assert.equal(quickIntent(entry),null);
    const [rule]=facts.rules;assert.equal(rule.id,'automation.'+zone.scope.tag);assert.ok(rule.refs.includes(binding.row));
    assert.equal(rule.samples.get(binding.row),entry.value);
    const points=[rule.row,...rule.refs].map(({member_id},i)=>({descriptor:{member_id},position:[i,0,0]}));
    return ()=>{const n=brainRuleNetwork(facts.rules,points,new Map());assert.deepEqual(n.runLinks.concat(n.running,n.starts),[]);return n.stateLinks.length;};
  };
  for(const flags of [{},{restored:true},{assumed_state:true}]){
    const zones=setup(flags),networks=zones.map(networkFor);
    const check=count=>assert.deepEqual(networks.map(run=>run()),[count,count]);
    check(Object.keys(flags).length?0:2);
    const sample={member_id:'registry:'+id(3),entity_id:ids[2],device_id:null,state:'unknown',attributes:{},last_updated:ts(2)};
    assert.equal(acceptReadings(zones,[sample]).size,1);check(0);
    for(const bad of [{last_updated:ts(1)},{last_updated:ts(2)},{entity_id:ids[3]},{attributes:{restored:true},last_updated:ts(3)}]){
      assert.equal(acceptReadings(zones,[{...sample,state:'on',...bad}]).size,0);check(0);
    }
    assert.equal(acceptReadings(zones,[{...sample,state:'on',last_updated:ts(4)}]).size,1);check(2);
  }
  for(const flags of [{restored:1},{restored:true,assumed_state:null},{assumed_state:'true'}])
    assert.ok(setup(flags).every(zone=>!zone.liveReports.has('registry:'+id(3))));
});
