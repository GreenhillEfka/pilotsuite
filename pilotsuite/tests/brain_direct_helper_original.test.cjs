const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/web/app-panel/zone-v27.js']]){
 let Panel;vm.runInNewContext(fs.readFileSync(path.join(__dirname,file),'utf8'),{HTMLElement:class{},customElements:{get(){},define(_,v){Panel=v;}}});
 const p=Object.create(Panel.prototype),entity='input_boolean.ready',anchor='binary_sensor.work',registry='a'.repeat(32),
 scope={zone:'Work',members:[{entity}],label_membership:{truncated:false,items:[{entity,relation:'assignment',label_ids:['work']}]},
 device_scope:{helper_original_identities:{schema:'pilotsuite/helper-original-identities/1',anchor,owner_registry_id:'d'.repeat(32),items:[{entity,registry_id:registry,label_id:'work'}]}}};
 test(surface+' exact current direct exclusive helper label, no category expansion',()=>{
  const got=p.brainDirectHelperIdentity(scope,anchor,entity);assert.equal(got.registry_id,registry);assert.equal(got.label_id,'work');assert.equal(got.owner_registry_id,'d'.repeat(32));
  for(const id of ['timer.ready','input_text.ready','input_boolean.foreign'])assert.equal(p.brainDirectHelperIdentity(scope,anchor,id),null);
  for(const data of [{...scope,members:[]},{...scope,members:[{entity},{entity}]},{...scope,label_membership:{...scope.label_membership,truncated:true}},
   {...scope,device_scope:{...scope.device_scope,manual_lighting:{helper:entity}}},{...scope,device_scope:null},{...scope,device_scope:{}},
   {...scope,device_scope:{helper_original_identities:{...scope.device_scope.helper_original_identities,anchor:'binary_sensor.foreign'}}},
   {...scope,device_scope:{helper_original_identities:{...scope.device_scope.helper_original_identities,items:[{entity,registry_id:registry,label_id:'wrong'}]}}},
   {...scope,label_membership:{truncated:false,items:[{entity,relation:'shared_assignment',label_ids:['work']}]}},
   {...scope,label_membership:{truncated:false,items:[{entity,relation:'assignment',label_ids:['work','other']}]}},
   {...scope,label_membership:{truncated:false,items:[{entity,relation:'assignment',label_ids:['work']},{entity,relation:'assignment',label_ids:['work']}]}}])
   assert.equal(p.brainDirectHelperIdentity(data,anchor,entity),null);
 });
 test(surface+' exact helper State identity and available measurements',()=>{
  const number='input_number.limit',base={entity_id:entity,state:'on',attributes:{}};
  p.ha={states:{[entity]:base,[number]:{entity_id:number,state:'0',attributes:{}}}};
  assert.equal(p.brainHelperStateCurrent(entity),true);assert.equal(p.brainHelperStateCurrent(number),true);
  for(const bad of [{...base,entity_id:'input_boolean.foreign'},{...base,state:'unknown'},{...base,attributes:{restored:true}},{...base,attributes:{assumed_state:true}},{...base,attributes:{restored:null}},{...base,attributes:[]},{...base,attributes:'bad'}]){
   p.ha.states[entity]=bad;assert.equal(p.brainHelperStateCurrent(entity),false);
  }
  p.ha.states[number].state='Infinity';assert.equal(p.brainHelperStateCurrent(number),false);
 });
}
