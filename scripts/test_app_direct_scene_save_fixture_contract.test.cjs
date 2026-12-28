'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test');
const {sceneSaveFixtureSpec,assertScenePostShape,assertSceneSaveReadback}=require('./app_direct_scene_save_fixture_contract.cjs');
const MODE='--scene-yaml-save',A='light.direct_fixture_light',B='light.direct_fixture_scene_dim',C='light.direct_fixture_scene_omitted',
 TAG='direct_fixture_zone',area='fixture_area_01',id='1798200000000';
const copy=value=>JSON.parse(JSON.stringify(value));
function fixture(){
 const spec=sceneSaveFixtureSpec();
 const reg=(entity,uid,platform,idx)=>({entity_id:entity,unique_id:uid,platform,id:idx.toString(16).padStart(32,'0'),
  area_id:area,labels:[TAG],hidden_by:null,disabled_by:null,device_id:null,config_entry_id:null});
 const state=(entity,value,attrs)=>({entity_id:entity,state:value,attributes:attrs,
  last_changed:'synthetic-fixture-stamp',context:{id:'fixture-context',parent_id:null,user_id:null}});
 const old=[
  reg(A,'direct_fixture_light','fixture-light-class',1),
  reg(B,'direct_fixture_scene_dim','fixture-light-class',2),
  reg(C,'direct_fixture_scene_omitted','fixture-light-class',3),
  reg('scene.route_manual_arrival_fixture',spec.old[0].id,'homeassistant',4),
  reg('scene.capture_fixture',spec.old[1].id,'homeassistant',5)
 ];
 // This is a MODEL receipt, not a Core YAML parse, stock Registry, real
 // request, or user action. The actual producer and dependencies remain HOLD.
 const before={scenes:copy(spec.old),scenesSHA:'1'.repeat(64),configurationSHA:'2'.repeat(64),automationSHA:'3'.repeat(64),
  registry:old,lights:{[A]:state(A,'off',{}),[B]:state(B,'on',{brightness:155,color_mode:'brightness'}),
   [C]:state(C,'on',{brightness:77,color_mode:'brightness'})}};
 const body=JSON.stringify(spec.draft),path='/api/config/scene/config/'+id,entity='scene.capture_fixture_2',
  newEntry=reg(entity,id,'homeassistant',6),created={id,...copy(spec.draft)};
 const after=copy(before);after.scenes.push(created);after.scenesSHA='4'.repeat(64);after.registry.push(newEntry);
 return {mode:MODE,area,request:{method:'POST',pathname:path,search:'',hash:'',body},
  before,after,get:{method:'GET',pathname:path,status:200,body:copy(created)},
  loaded:{entity_id:entity,state:'never-activated-fixture',attributes:{id,entity_id:[A,B]}},
  services:[{phase:'save-reload',domain:'scene',service:'reload',service_data:{}}],
  registryEvents:[{action:'create',entity_id:entity},{action:'update',entity_id:entity}],
  sceneReloaded:1,lightInvocations:0,inertRuleInvocations:0};
}

test('pure stock Scene Save contract preserves exact prior rows/same-name scene and binds new generated ID',()=>{
 const f=fixture(),before=JSON.stringify(f);
 assert.deepEqual(assertScenePostShape(f.mode,f.before.scenes,f.before.registry,f.request),{id,path:f.request.pathname});
 const result=assertSceneSaveReadback(f);
 assert.deepEqual(result,{status:'fixture_contract_matched',sceneId:id,sceneEntity:'scene.capture_fixture_2',
  oldScenes:2,oldRegistry:5,deviceCalls:0});
 assert.equal(JSON.stringify(f),before);
 // Existing empty live→YAML restoration, if the pinned stock editor emits
 // it, is not a light action or a second save.
 f.services.unshift({phase:'yaml-switch',domain:'scene',service:'apply',service_data:{entities:{}}});
 f.registryEvents.pop();assert.equal(assertSceneSaveReadback(f).deviceCalls,0);
});
test('pure stock Save pre-forward shape rejects collisions, explicit ID, unknown or omitted target',()=>{
 for(const [name,mutate] of [
  ['wrong mode',f=>{f.mode='--scene-original-editor';}],
  ['duplicate prior ID',f=>{f.before.scenes[1].id=f.before.scenes[0].id;}],
  ['missing prior ID',f=>{delete f.before.scenes[0].id;}],
  ['wrong old row',f=>{f.before.scenes[0].name='changed';}],
  ['old path ID',f=>{f.request.pathname='/api/config/scene/config/'+f.before.scenes[0].id;}],
  ['orphan registry UID',f=>{f.before.registry.push({...f.before.registry[4],entity_id:'scene.orphan',id:'f'.repeat(32),unique_id:id});}],
  ['wrong method',f=>{f.request.method='GET';}],
  ['wrong route',f=>{f.request.pathname='/api/config/automation/config/'+id;}],
  ['search',f=>{f.request.search='?x=1';}],
  ['hash',f=>{f.request.hash='#x';}],
  ['body ID',f=>{f.request.body=JSON.stringify({...JSON.parse(f.request.body),id});}],
  ['duplicate JSON key',f=>{f.request.body=f.request.body.replace('{"name":','{"name":"old","name":');}],
  ['omitted C',f=>{const b=JSON.parse(f.request.body);b.entities[C]={state:'off'};f.request.body=JSON.stringify(b);}],
  ['raw level changed',f=>{const b=JSON.parse(f.request.body);b.entities[B].brightness=156;f.request.body=JSON.stringify(b);}]
 ]){
  const f=fixture();mutate(f);const before=JSON.stringify(f);
  assert.throws(()=>assertScenePostShape(f.mode,f.before.scenes,f.before.registry,f.request),name);
  assert.equal(JSON.stringify(f),before,name);
 }
});
test('pure stock Save terminal contract rejects any lost readback/old data/action identity',()=>{
 for(const [name,mutate] of [
  ['old same-name scene edit',f=>{f.after.scenes[1].entities[C].brightness=88;}],
  ['new wrong raw value',f=>{f.after.scenes.at(-1).entities[B].brightness=89;}],
  ['old scene lost',f=>{f.after.scenes.shift();}],
  ['duplicate new scene',f=>{f.after.scenes.push(copy(f.after.scenes.at(-1)));}],
  ['raw file same',f=>{f.after.scenesSHA=f.before.scenesSHA;}],
  ['automation changed',f=>{f.after.automationSHA='5'.repeat(64);}],
  ['configuration changed',f=>{f.after.configurationSHA='5'.repeat(64);}],
  ['get absent',f=>{f.get.status=404;}],
  ['get wrong generated ID',f=>{f.get.body.id='1798200000001';}],
  ['old registry changed',f=>{f.after.registry[1].labels=[];}],
  ['no new registry',f=>{f.after.registry.pop();}],
  ['new UID mismatch',f=>{f.after.registry.at(-1).unique_id='1798200000001';}],
  ['new label lost',f=>{f.after.registry.at(-1).labels=[];}],
  ['wrong loaded scene',f=>{f.loaded.attributes.id='1798200000001';}],
  ['loaded omitted member',f=>{f.loaded.attributes.entity_id.push(C);}],
  ['omitted live light changed',f=>{f.after.lights[C].attributes.brightness=99;}],
  ['light State action',f=>{f.lightInvocations=1;}],
  ['rule triggered',f=>{f.inertRuleInvocations=1;}],
  ['nonempty scene.apply',f=>{f.services.unshift({phase:'yaml-switch',domain:'scene',service:'apply',service_data:{entities:{[B]:{state:'off'}}}});}],
  ['scene.turn_on',f=>{f.services.push({phase:'save-reload',domain:'scene',service:'turn_on',service_data:{}});}],
  ['no reload',f=>{f.sceneReloaded=0;}],
  ['foreign registry event',f=>{f.registryEvents.push({action:'update',entity_id:C});}]
 ]){
  const f=fixture();mutate(f);const before=JSON.stringify(f);
  assert.throws(()=>assertSceneSaveReadback(f),name);
  assert.equal(JSON.stringify(f),before,name);
 }
});

test('independent loaded scene receipt must contain a stock-shaped State string, not an attributes-only object',()=>{
 const accepted=[];
 for(const [name,mutate] of [
  ['missing',x=>{delete x.loaded.state;}],['null',x=>{x.loaded.state=null;}],['object',x=>{x.loaded.state={};}],['empty',x=>{x.loaded.state='';}]
 ]){
  const f=fixture();mutate(f);
  try{const r=assertSceneSaveReadback(f);if(r.status==='fixture_contract_matched')accepted.push(name);}catch{}
 }
 console.log('LOADED_STATE_FALSE_ACCEPTS='+JSON.stringify(accepted));assert.deepEqual(accepted,[]);
});

test('pure stock Scene Save loaded receipt accepts a bounded nonempty reported value without claiming activation',()=>{
 for(const value of ['unknown','never-activated-fixture','x'.repeat(255)]){
  const f=fixture();f.loaded.state=value;assert.equal(assertSceneSaveReadback(f).status,'fixture_contract_matched');
 }
 let accessed=0;
 for(const change of [
  f=>{f.loaded.state=' '.repeat(5);},
  f=>{f.loaded.state='x'.repeat(256);},
  f=>{Object.defineProperty(f.loaded,'state',{enumerable:false,value:'unknown'});},
  f=>{Object.defineProperty(f.loaded,'state',{enumerable:true,get(){accessed++;return 'unknown';}});}
 ]){
  const f=fixture();change(f);assert.throws(()=>assertSceneSaveReadback(f));
 }
 assert.equal(accessed,0);
});
