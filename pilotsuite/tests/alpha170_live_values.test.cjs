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
