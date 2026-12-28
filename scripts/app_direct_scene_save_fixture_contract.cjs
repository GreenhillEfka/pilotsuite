'use strict';
// Pure shape/readback contract for the proposed isolated stock Scene Save
// case only. Not a router, writer, current-owner check or actual-save proof.
// The real fixture must independently attest one trusted stock editor Save
// from the current physical parent and capture closed Core-owned receipts.
const assert=require('node:assert/strict');

const MODE='--scene-yaml-save',TAG='direct_fixture_zone';
const A='light.direct_fixture_light',B='light.direct_fixture_scene_dim',C='light.direct_fixture_scene_omitted';
const TITLE='Capture Fixture';
const plain=value=>value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype;
const exact=(value,keys)=>plain(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const id32=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);

// These are exact proposed fixture IDs/values, not actual household IDs.
function sceneSaveFixtureSpec(){
 return {mode:MODE,label:TAG,old:[
  {id:'fixture_manual_route_arrival',name:'Route manual arrival fixture',entities:{[A]:{state:'on',color_mode:'onoff'}}},
  {id:'fixture_scene_save_same_name',name:TITLE,entities:{[C]:{state:'on',color_mode:'brightness',brightness:77}},
   metadata:{[C]:{entity_only:true}}}
 ],draft:{name:TITLE,entities:{[A]:{state:'off'},[B]:{state:'on',color_mode:'brightness',brightness:155}},
  metadata:{[A]:{entity_only:true},[B]:{entity_only:true}}}};
}

function assertScenePostShape(mode,priorRows,priorRegistry,request){
 // This rejects incorrect request content before a possible isolated-fixture
 // forward. It is not consent or sufficient authority to forward a request.
 assert.equal(mode,MODE);const spec=sceneSaveFixtureSpec();
 assert(Array.isArray(priorRows)&&priorRows.every(row=>plain(row)&&typeof row.id==='string'&&row.id));
 assert.equal(new Set(priorRows.map(row=>row.id)).size,priorRows.length);
 assert.deepEqual(priorRows,spec.old);
 assert(exact(request,['method','pathname','search','hash','body']));
 assert.equal(request.method,'POST');assert.equal(request.search,'');assert.equal(request.hash,'');
 const match=typeof request.pathname==='string'&&/^\/api\/config\/scene\/config\/([1-9][0-9]{12})$/.exec(request.pathname);
 assert(match,'one isolated stock generated scene ID');const id=match[1];
 assert(!priorRows.some(row=>row.id===id),'no same-ID replacement');
 const prior=registryMap(priorRegistry).map;
 const sceneUID=uid=>[...prior.values()].filter(row=>row.platform==='homeassistant'&&row.entity_id.startsWith('scene.')&&row.unique_id===uid);
 assert(priorRows.every(row=>sceneUID(row.id).length===1),'old scenes must actually be registered');
 assert.equal(sceneUID(id).length,0,'no old or orphan registry UID collision');
 assert(typeof request.body==='string'&&Buffer.byteLength(request.body,'utf8')<=4096);
 const body=JSON.parse(request.body);
 // The expected stock JSON request is compact. This also fails duplicate
 // fields or ambiguous serialization. Qualify actual stock request bytes
 // from the exact frontend before integrating; never relax on guessed data.
 assert.equal(request.body,JSON.stringify(body));assert.deepEqual(body,spec.draft);
 return Object.freeze({id,path:request.pathname});
}

// Inputs for this pure receipt checker are normalized synthetic fixture
// records only. Core must collect actual parsed YAML plus synchronized raw
// digest, full canonical registry snapshots and actual State samples itself.
function registryMap(rows){
 assert(Array.isArray(rows)&&rows.length>0&&rows.length<=128);
 const map=new Map(),ids=new Set();
 for(const row of rows){
  assert(plain(row)&&Buffer.byteLength(JSON.stringify(row),'utf8')<=8192);
  assert(typeof row.entity_id==='string'&&/^[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}$/.test(row.entity_id));
  assert(id32(row.id)&&!map.has(row.entity_id)&&!ids.has(row.id));
  assert(typeof row.unique_id==='string'&&row.unique_id&&typeof row.platform==='string'&&row.platform);
  ids.add(row.id);map.set(row.entity_id,row);
 }
 return {map,ids};
}
function assertOwnedFixtureLights(snapshot){
 assert(exact(snapshot,[A,B,C]));
 for(const [entity,level] of [[A,null],[B,155],[C,77]]){
  const row=snapshot[entity];
  assert(plain(row)&&row.entity_id===entity&&plain(row.attributes));
  assert.equal(row.state,entity===A?'off':'on');
  if(level!==null){assert.equal(row.attributes.brightness,level);assert.equal(row.attributes.color_mode,'brightness');}
 }
}

function assertSceneSaveReadback(receipt){
 assert(exact(receipt,['mode','request','area','before','after','get','loaded','services','registryEvents','sceneReloaded','lightInvocations','inertRuleInvocations']));
 const {mode,request,area,before,after,get,loaded,services,registryEvents}=receipt;
 assert.equal(mode,MODE);assert(typeof area==='string'&&/^[a-z0-9_]{1,128}$/.test(area));
 for(const item of [before,after]){
  assert(exact(item,['scenes','scenesSHA','configurationSHA','automationSHA','registry','lights']));
  for(const name of ['scenesSHA','configurationSHA','automationSHA'])assert(digest(item[name]));
  assertOwnedFixtureLights(item.lights);
 }
 const w=assertScenePostShape(mode,before.scenes,before.registry,request),draft=sceneSaveFixtureSpec().draft;
 const created={id:w.id,...draft};
 assert.deepEqual(after.scenes,[...before.scenes,created],'old parsed config/order and exact new scene');
 assert.notEqual(after.scenesSHA,before.scenesSHA,'raw file actually changed');
 assert.equal(after.configurationSHA,before.configurationSHA);
 assert.equal(after.automationSHA,before.automationSHA);
 assert.deepEqual(after.lights,before.lights,'all three actual inert States preserved');
 assert(exact(get,['method','pathname','status','body']));
 assert.equal(get.method,'GET');assert.equal(get.pathname,w.path);assert.equal(get.status,200);assert.deepEqual(get.body,created);

 const old=registryMap(before.registry),fresh=registryMap(after.registry);
 for(const entity of [A,B,C]){
  const row=old.map.get(entity);assert(row);
  assert.equal(row.unique_id,entity.split('.')[1]);
  assert.notEqual(row.platform,'hue','generic inert fixture is not the Hue-capture acceptance');
  assert.equal(row.area_id,area);assert.deepEqual(row.labels,[TAG]);
 }
 assert.equal(fresh.map.size,old.map.size+1);
 for(const [entity,row] of old.map)assert.deepEqual(fresh.map.get(entity),row,'no old registry change');
 const added=[...fresh.map.values()].filter(row=>!old.map.has(row.entity_id));assert.equal(added.length,1);
 const entry=added[0];
 assert(/^scene\.[a-z0-9_]+$/.test(entry.entity_id)&&!old.ids.has(entry.id));
 assert.equal(entry.platform,'homeassistant');assert.equal(entry.unique_id,w.id);
 assert.equal(entry.area_id,area);assert.deepEqual(entry.labels,[TAG]);
 assert.equal(entry.hidden_by,null);assert.equal(entry.disabled_by,null);
 assert.equal(entry.device_id,null);assert.equal(entry.config_entry_id,null);
 assert(plain(loaded)&&loaded.entity_id===entry.entity_id&&plain(loaded.attributes));
 // A loaded membership object without an actual State string is not a
 // State receipt. Its value alone never proves activation or device effect.
 const loadedState=Object.getOwnPropertyDescriptor(loaded,'state');
 assert(loadedState?.enumerable===true&&Object.hasOwn(loadedState,'value')&&
  typeof loadedState.value==='string'&&loadedState.value.length<=255&&loadedState.value.trim().length>0);
 assert.equal(loaded.attributes.id,w.id);
 assert(Array.isArray(loaded.attributes.entity_id));
 assert.deepEqual([...loaded.attributes.entity_id].sort(),[A,B].sort(),'only selected members loaded');
 // No claim that a scene State timestamp proves activation. Only audit the
 // expected stock Save hook, optional empty live→YAML restore, and no devices.
 const reload={phase:'save-reload',domain:'scene',service:'reload',service_data:{}};
 const emptyApply={phase:'yaml-switch',domain:'scene',service:'apply',service_data:{entities:{}}};
 assert(Array.isArray(services)&&(services.length===1||services.length===2));
 assert.deepEqual(services,services.length===1?[reload]:[emptyApply,reload]);
 assert.equal(receipt.sceneReloaded,1);
 assert.equal(receipt.lightInvocations,0);assert.equal(receipt.inertRuleInvocations,0);
 const create={action:'create',entity_id:entry.entity_id},update={action:'update',entity_id:entry.entity_id};
 assert(Array.isArray(registryEvents)&&(registryEvents.length===1||registryEvents.length===2));
 assert.deepEqual(registryEvents,registryEvents.length===1?[create]:[create,update]);
 // Terminal fixture comparisons only; driver still must drain/close exact
 // owned Core/App/browser. Do not report complete actual acceptance here.
 return Object.freeze({status:'fixture_contract_matched',sceneId:w.id,sceneEntity:entry.entity_id,
  oldScenes:before.scenes.length,oldRegistry:old.map.size,deviceCalls:0});
}
module.exports=Object.freeze({sceneSaveFixtureSpec,assertScenePostShape,assertSceneSaveReadback});
