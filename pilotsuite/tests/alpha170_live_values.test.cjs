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

test('A new report cannot be ordered against a missing snapshot timestamp',async()=>{
  const {submit,value}=await setup(null);
  assert.equal(submit([light,num]).size,0);
  assert.equal(value(0,0).state,'off');
  assert.equal(value(0,1).numeric,5);
});
