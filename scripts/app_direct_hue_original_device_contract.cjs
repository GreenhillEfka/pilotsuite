'use strict';
// Finite stock native device-page reads for the pinned 20261125.7 frontend.
// The actual browser menu/route/owner is checked by the existing runner.
const assert=require('node:assert/strict'),same=require('node:util').isDeepStrictEqual;
const TARGET='light.direct_fixture_hue_leaf',PEER='light.direct_fixture_hue_foreign';
const types=Object.freeze(['config_entries/get','manifest/list','search/related','config/device_registry/list_linked_devices',
 'config/entity_registry/list','config/label_registry/list','entity_registry_updated','label_registry_updated']);
const exact=(v,k)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const unique=(rows,key)=>Array.isArray(rows)&&rows.length<=4096&&rows.every(v=>typeof v?.[key]==='string'&&v[key])&&new Set(rows.map(v=>v[key])).size===rows.length;
const id=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
function seedOK(value){
 if(!exact(value,[TARGET,PEER]))return false;
 for(const [entity,uid] of [[TARGET,'00000000-0000-4000-8000-000000000011'],[PEER,'00000000-0000-4000-8000-000000000012']]){
  const r=value[entity];if(!exact(r,['registry','uid','device','configEntry'])||!id(r.registry)||!id(r.device)||r.uid!==uid||
   typeof r.configEntry!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(r.configEntry))return false;
 }
 return value[TARGET].registry!==value[PEER].registry&&value[TARGET].device!==value[PEER].device&&value[TARGET].configEntry===value[PEER].configEntry;
}
function registryEntry(row,entity,seed,area){
 const r=seed[entity];return row?.entity_id===entity&&row.id===r.registry&&row.unique_id===r.uid&&row.device_id===r.device&&
  row.platform==='hue'&&row.translation_key==='hue_light'&&row.config_entry_id===r.configEntry&&row.hidden_by===null&&row.disabled_by===null&&
  (entity===TARGET?row.area_id===area&&same(row.labels,['direct_fixture_zone']):row.area_id!==area&&same(row.labels,[]));
}
function makeNativeDeviceLedger(seed,area,anchor,ordinary,temperature,oldSubscriptions){
 assert(seedOK(seed)&&typeof area==='string'&&area&&oldSubscriptions instanceof Set&&oldSubscriptions.size===4);
 const device=seed[TARGET].device,configEntry=seed[TARGET].configEntry;
 const wires=new Map(),acks=new Set(),reads=new Set(),oldOffs=new Map(),contextWatches=new Map(),contextOffs=new Map();
 const usedOff=new Set();
 const replyData=(kind,value)=>{
  if(['old-off','context-off','entity_registry_updated','label_registry_updated'].includes(kind))return value===null;
  if(kind==='config_entries/get')return unique(value,'entry_id')&&value.filter(x=>x.entry_id===configEntry&&x.domain==='hue'&&x.state==='loaded').length===1;
  if(kind==='manifest/list')return unique(value,'domain')&&value.filter(x=>x.domain==='hue').length===1;
  if(kind==='search/related')return exact(value,['entity','area','config_entry','integration'])&&
   same(value.entity,[TARGET])&&same(value.area,[area])&&same(value.config_entry,[configEntry])&&same(value.integration,['hue']);
  if(kind==='config/device_registry/list_linked_devices')return exact(value,['linked_devices'])&&same(value.linked_devices,[]);
  if(kind==='config/entity_registry/list')return unique(value,'entity_id')&&[anchor,ordinary,temperature,TARGET,PEER].every(x=>value.filter(r=>r.entity_id===x).length===1)&&
   [TARGET,PEER].every(x=>registryEntry(value.find(r=>r.entity_id===x),x,seed,area))&&
   [TARGET,PEER].every(x=>value.filter(r=>r.entity_id?.startsWith('light.')&&r.device_id===seed[x].device).length===1);
  if(kind==='config/label_registry/list')return unique(value,'label_id')&&same(value.map(x=>x.label_id).sort(),['direct_fixture_zone','habitus_zone']);
  return false;
 };
 function permit(r,raw,phase,seen,active){
  if(active!==true||!Number.isSafeInteger(r?.id)||r.id<=0||seen.has(r.id)||JSON.stringify(r)!==raw)return null;
  let kind;
  if(r.type==='unsubscribe_events'){
   if(!exact(r,['id','type','subscription'])||usedOff.has(r.subscription))return null;
   if(phase==='outside'&&oldSubscriptions.has(r.subscription)){kind='old-off';oldOffs.set(r.id,r.subscription);}
   else if(['returning','returned'].includes(phase)&&contextWatches.has(r.subscription)&&acks.has(r.subscription)){
    kind='context-off';contextOffs.set(r.id,r.subscription);
   }else return null;
   usedOff.add(r.subscription);
  }else{
   if(phase!=='outside')return null;
   if(r.type==='subscribe_events'){
    kind=r.event_type;if(!['entity_registry_updated','label_registry_updated'].includes(kind)||!exact(r,['id','type','event_type']))return null;
   }else{
    kind=r.type;if(!types.slice(0,6).includes(kind))return null;
    const fields=kind==='search/related'?{item_type:'device',item_id:device}:
     kind==='config/device_registry/list_linked_devices'?{device_id:device}:{};
    if(!same(r,{id:r.id,type:kind,...fields}))return null;
   }
   if(reads.has(kind))return null;reads.add(kind);
   if(r.type==='subscribe_events')contextWatches.set(r.id,kind);
  }
  seen.add(r.id);wires.set(r.id,kind);return kind;
 }
 function incoming(row,phase){
  if(!wires.has(row?.id))return null;
  const kind=wires.get(row.id);
  if(acks.has(row.id)||!exact(row,['id','type','success','result'])||row.type!=='result'||row.success!==true||
   !(kind==='context-off'?['returning','returned'].includes(phase):phase==='outside')||!replyData(kind,row.result))return false;
  acks.add(row.id);return true;
 }
 function outsideReady(){
  return reads.size===types.length&&types.every(t=>reads.has(t))&&oldOffs.size===4&&contextWatches.size===2&&
   [...wires].every(([id,kind])=>kind==='context-off'||acks.has(id));
 }
 function complete(){
  return outsideReady()&&contextOffs.size===2&&[...contextOffs.keys()].every(id=>acks.has(id))&&wires.size===types.length+6;
 }
 return {device,types,wires,acks,reads,oldOffs,contextWatches,contextOffs,permit,incoming,outsideReady,complete};
}
module.exports=Object.freeze({TARGET,PEER,seedOK,registryEntry,makeNativeDeviceLedger});
