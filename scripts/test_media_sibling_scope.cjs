'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const src=fs.readFileSync(path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone_media_detail.js'));
 const {scopedMediaSiblingGroups,mediaSiblingGroupCurrent}=await import('data:text/javascript;base64,'+src.toString('base64'));
 const a='media_player.first',b='media_player.second',c='media_player.foreign_name',device='a'.repeat(32),other='b'.repeat(32),tag='zone';
 const setup=()=>({scope:{members:[a,b,c].map(entity=>({entity,name:'Same name'})),
  label_membership:{truncated:false,items:[a,b,c].map(entity=>({entity,relation:'service_zone',label_ids:[tag]}))},
  device_scope:{players:[a,b,c],devices:[{id:device,entities:[a,b]},{id:other,entities:[c]}],standalone:[]}},
  visible:[a,b,c],entities:Object.fromEntries([a,b,c].map(entity=>[entity,{entity_id:entity,device_id:entity===c?other:device,area_id:'work_area',platform:'demo',id:entity===a?'1'.repeat(32):'2'.repeat(32),labels:[tag]}]))});
 const project=({scope,visible,entities})=>scopedMediaSiblingGroups(scope,visible,entities);
 const positive=setup(),group=project(positive)[0];
 assert.equal(group.device,device);assert.deepEqual(group.rows.map(({entity,name,label})=>({entity,name,label})),[{entity:a,name:'Same name',label:tag},{entity:b,name:'Same name',label:tag}]);
 assert.equal(group.rows[0].registry.entry,positive.entities[a]);assert(mediaSiblingGroupCurrent(group,positive.entities));
 for(const [name,mutate] of [
  ['in-place area',x=>x.entities[b].area_id='other_area'],
  ['in-place platform',x=>x.entities[b].platform='other'],
  ['in-place observed id',x=>x.entities[b].id='3'.repeat(32)],
  ['added registry ID',x=>x.entities[b].registry_id='4'.repeat(32)],
  ['changed optional field presence',x=>delete x.entities[b].area_id],
  ['replacement row identical data',x=>x.entities[b]={...x.entities[b],labels:[...x.entities[b].labels]}],
  ['in-place labels',x=>x.entities[b].labels.push('other')],
 ]){const x=setup(),g=project(x)[0];assert(mediaSiblingGroupCurrent(g,x.entities));mutate(x);assert(!mediaSiblingGroupCurrent(g,x.entities),name);}

 for(const [name,mutate] of [
  ['absent registry map',x=>delete x.entities],
  ['missing registry identity',x=>delete x.entities[b]],
  ['foreign device current',x=>x.entities[b].device_id=other],
  ['mismatched entity',x=>x.entities[b].entity_id=c],
  ['hidden',x=>x.entities[b].hidden=true],
  ['disabled',x=>x.entities[b].disabled_by='user'],
  ['foreign label',x=>x.entities[b].labels=['foreign']],
  ['duplicated current label',x=>x.entities[b].labels=[tag,tag]],
  ['shared service',x=>x.scope.label_membership.items[1].relation='shared_service'],
  ['truncated labels',x=>x.scope.label_membership.truncated=true],
  ['ambiguous label',x=>x.scope.label_membership.items[1].label_ids=[tag,'other']],
  ['duplicate membership',x=>x.scope.label_membership.items.push(x.scope.label_membership.items[1])],
  ['duplicate member',x=>x.scope.members.push(x.scope.members[1])],
  ['duplicate player',x=>x.scope.device_scope.players.push(b)],
  ['duplicate group',x=>x.scope.device_scope.devices.push({id:device,entities:[]})],
  ['ambiguous device membership',x=>x.scope.device_scope.devices[1].entities.push(b)],
  ['standalone ambiguity',x=>x.scope.device_scope.standalone.push(b)],
  ['single original',x=>x.visible=[a,c]],
  ['remote cap is not an admitted sibling',x=>{x.visible=[a,'remote.test'];x.scope.device_scope.devices[0].entities=[a,'remote.test'];}],
 ]){const x=setup();mutate(x);assert.deepEqual(project(x),[],name);}
 console.log('Pure current media sibling projection: exact same-device originals only; 19 admission denials + 7 observed row/marker invalidations (same map, area/platform/id/presence/replacement/labels)');
})().catch(err=>{console.error(err);process.exitCode=1;});
