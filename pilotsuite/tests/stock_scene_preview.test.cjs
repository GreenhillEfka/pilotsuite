const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const web=path.join(__dirname,'../pilotsuite/web');
const uri=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const inventory=uri(fs.readFileSync(path.join(web,'stock-habitus-inventory.js'),'utf8'));
const lib=import(uri(fs.readFileSync(path.join(web,'stock-scene-preview.js'),'utf8').replace('./stock-habitus-inventory.js',inventory)));
const anchor='binary_sensor.kitchen',a='light.a',b='light.b',ids=[a,b];
function fixture(){
 const state=(entity_id,value,attributes)=>({entity_id,state:value,attributes});
 const lamp=(entity_id,extra={})=>({entity_id,id:entity_id.replace('.','_'),device_id:entity_id.replace('.','_')+'_device',
   modified_at:10,platform:'hue',translation_key:'hue_light',labels:['kitchen'],...extra});
 const states={[anchor]:state(anchor,'off',{device_class:'occupancy'}),[a]:state(a,'on',{brightness:191,private:'never'}),
   [b]:state(b,'off',{brightness:255}), 'light.group':state('light.group','on',{brightness:120})};
 const entries=[{entity_id:anchor,area_id:'r',labels:['habitus_zone','kitchen']},lamp(a),lamp(b),
   lamp('light.group',{translation_key:'hue_group'})];
 const registries={'config/entity_registry/list':entries,'config/area_registry/list':[{area_id:'r',labels:['kitchen']}],
   'config/label_registry/list':['habitus_zone','kitchen','other'].map(label_id=>({label_id}))};
 let onRead=()=>{};const calls=[];
 return {states,entries,calls,hook(fn){onRead=fn;},facade:{states,async callWS({type}){
  assert.ok(Object.hasOwn(registries,type));calls.push(type);onRead(type,calls.length);
  return structuredClone(registries[type]);
 }}};
}
test('exact positively identified lamps, two stock registry reads, explicit OFF without stale brightness',async()=>{
 const {readStockScenePreview:read}=await lib,f=fixture();
 assert.deepEqual(await read(f.facade,()=>true,anchor,ids),[
  {id:a,name:a,state:'on',brightness:191},{id:b,name:b,state:'off',brightness:null}]);
 assert.equal(f.calls.length,6);
 assert.equal(await read(f.facade,()=>true,anchor,['light.group']),null);
 assert.equal(await read(f.facade,()=>true,anchor,[a,a]),null);
 assert.equal(await read(f.facade,()=>true,anchor,[a,b,'light.c','light.d','light.e','light.f']),null);
 f.states[a].attributes.brightness=256;
 assert.equal(await read(f.facade,()=>true,anchor,ids),null);
});
test('all-or-none when a state object, attribute, zone membership or actor changes',async()=>{
 const {readStockScenePreview:read}=await lib;
 for(const mutation of [
  f=>{f.states[a]={...f.states[a]};},
  f=>{f.states[b].attributes.brightness=254;},
  f=>{f.entries[2].labels=['other'];},
  f=>{f.entries[2].modified_at++;},
 ]){
  const f=fixture();f.hook((_,n)=>{if(n===4)mutation(f);});
  assert.equal(await read(f.facade,()=>true,anchor,ids),null);
 }
 const f=fixture();let active=true;f.hook((_,n)=>{if(n===4)active=false;});
 assert.equal(await read(f.facade,()=>active,anchor,ids),null);
});
