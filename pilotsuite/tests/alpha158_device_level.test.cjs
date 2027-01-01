'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const renderer=()=>import('../pilotsuite/web/brain-scene-renderer.mjs');
const controls=()=>import('../pilotsuite/web/ha-zone-controls.mjs');
const members=['light.a','sensor.a','light.b','input_number.free'];
const points=members.map((member_id,i)=>({member_id,position:[i/10,0,0]}));
const [a,b,c,loose]=points;
const A={device_id:'d1',label:'Leuchte',members:[a,b]};
const B={device_id:'d2',label:'Leuchte',members:[c]};
const devices=new Map([[a.member_id,A],[b.member_id,A],[c.member_id,B]]);

test('brain keeps one pickable per device, real link identities and the loose helper',async()=>{
  const {brainDeviceLayer}=await renderer();
  const layer=brainDeviceLayer(points,devices,null,null);
  assert.deepEqual(layer.markers,[a,c,loose]);
  assert.deepEqual(layer.links.map(p=>p.member_id),members);
  assert.equal(layer.links[1].position,a.position);
  assert.notEqual(b.position,a.position);
  const close=brainDeviceLayer(points,devices,A,null);
  assert.deepEqual(close.markers,[a,b]);
  assert.deepEqual(close.links,[a,b]);
  assert.equal(close.markers[1].position,b.position);
  assert.deepEqual(brainDeviceLayer(points,devices,{...A},null).markers,[]);
});
test('fine family links group only visible members of the same physical device',async()=>{
  const {brainDeviceLayer}=await renderer();
  const layer=(group,filter=null,expanded=true)=>brainDeviceLayer(points,devices,group,filter,null,{expanded});
  assert.deepEqual(layer(null,null,false).siblings,[]);
  assert.deepEqual(layer(null).siblings,[a.position,b.position]);
  assert.deepEqual(layer(A).siblings,[a.position,b.position]);
  assert.deepEqual(layer(A,new Set([a.member_id])).siblings,[]);
  assert.deepEqual(layer(null,new Set([b.member_id,c.member_id,loose.member_id])).siblings,[]);
  assert.deepEqual(layer(B).siblings,[]);
  assert.deepEqual(layer(A).links,[a,b]);
});

test('a zoom filter never substitutes a matching name, hidden entity or entity from another device',async()=>{
  const {brainDeviceLayer}=await renderer();
  const visible=new Set([b.member_id,c.member_id]);
  const filtered=brainDeviceLayer(points,devices,null,visible);
  assert.deepEqual(filtered.markers,[b,c]);
  assert.deepEqual(filtered.links,[b,c]);
  assert.deepEqual(brainDeviceLayer(points,devices,A,visible).markers,[b]);
  assert.deepEqual(brainDeviceLayer(points,devices,B,new Set()).markers,[]);
  assert.deepEqual(brainDeviceLayer(points,new Map(),null,null).markers,points);
});
test('zone inventory keeps the same device groups across module filters without duplicating entities',async()=>{
  const {zoneDeviceSections}=await controls();
  const entries=points.map(row=>({row,value:{state:'unknown'}}));
  const groups=[A,B],rows=zoneDeviceSections(entries,groups);
  assert.deepEqual(rows.map(r=>r.group),[A,B,null]);
  assert.deepEqual(rows.flatMap(r=>r.entries),entries);
  assert.deepEqual(zoneDeviceSections([entries[1]],groups),[{group:A,entries:[entries[1]]}]);
  const copied={row:{...b}};
  assert.deepEqual(zoneDeviceSections([copied],groups),[{group:null,entries:[copied]}]);
});
