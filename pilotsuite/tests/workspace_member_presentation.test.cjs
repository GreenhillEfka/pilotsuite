'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const src=fs.readFileSync(require('node:path').join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8');
const describe=vm.runInNewContext(src+'\n;workspaceMemberPresentation',{HTMLElement:class{},customElements:{get:()=>true}});
test('workspace presentation does not infer a device or reading from an unrelated or unavailable state',()=>{
  const entity='sensor.fixture';
  const row={entity,name:'Messwert'};
  const sample={entity_id:entity,state:'21.5',attributes:{unit_of_measurement:'°C'}};
  const present=states=>JSON.parse(JSON.stringify(describe(row,states)));
  assert.deepEqual(present({[entity]:sample}),{entity,kind:'sensor',name:'Messwert',readable:true,state:'21.5',unit:'°C'});
  for(const entry of [undefined,{...sample,entity_id:'sensor.other'},{...sample,state:'unavailable'},{...sample,attributes:{...sample.attributes,restored:true}},{...sample,attributes:{...sample.attributes,assumed_state:true}}]){
    const result=present({[entity]:entry});
    assert.equal(result.readable,false);assert.equal(result.state,null);assert.equal(result.unit,null);
  }
  assert.equal(describe({entity:'unknown.fixture'},{'unknown.fixture':{entity_id:'unknown.fixture',state:'on'}}).kind,'entity');
  assert.equal(describe({entity:'not an entity'},{}),null);
  const outlet='switch.fixture';
  assert.equal(describe({entity:outlet},{[outlet]:{entity_id:outlet,state:'on',attributes:{device_class:'outlet'}}}).kind,'outlet');
  assert.equal(describe({entity:outlet},{[outlet]:{entity_id:'switch.other',state:'on',attributes:{device_class:'outlet'}}}).kind,'switch');
});
