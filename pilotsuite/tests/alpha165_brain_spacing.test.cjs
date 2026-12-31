'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const renderer=()=>import('../pilotsuite/web/brain-scene-renderer.mjs');
function view(api,w,h){
  const frame=api.brainCameraFrame({target:[0,0,0],radius:1.68},w/h,[0,0,1]);
  // Offsets from the optical axis in CSS pixels, in an actual perspective camera.
  const at=(member_id,x,y)=>({member_id,position:[2*x/w*frame.eye[2]*frame.tanX,-2*y/h*frame.eye[2]*frame.tanY,0]});
  const icons=layer=>api.brainIconPositions(frame,layer.markers,w,h,layer.large,layer.deviceMarkers);
  const hit=(layer,x,y)=>api.pickBrainMember(frame,layer.markers,x*2-1,1-y*2,w,h,layer.large,layer.deviceMarkers);
  return {at,icons,hit};
}

for(const [w,h] of [[400,333],[599,360]])test('dense '+w+'×'+h+' projection preserves anchors and picks the displayed icon',async()=>{
  const api=await renderer(),{at,icons,hit}=view(api,w,h);
  const points=Array.from({length:12},(_,i)=>at('member'+i,i%4,Math.floor(i/4)));
  const before=structuredClone(points),large=new Set(['member0','member3','member8']);
  const layer={markers:points,large},placed=icons(layer);
  assert.equal(placed.length,points.length);
  assert.deepEqual(icons({markers:points.slice().reverse(),large}),placed);
  assert.ok(placed.some(m=>Math.hypot((m.x-.5)*w,(m.y-.5)*h)>20));
  for(const a of placed){
    const p=points.find(p=>p.member_id===a.id),i=points.indexOf(p);
    assert.ok(Math.hypot((a.x-.5)*w-i%4,(a.y-.5)*h-Math.floor(i/4))<=65);
    for(const b of placed)if(a!==b)
      assert.ok(Math.hypot((a.x-b.x)*w,(a.y-b.y)*h)>(a.large?13:9)+(b.large?13:9));
    assert.equal(hit(layer,a.x,a.y),p);
  }
  assert.deepEqual(points,before);
});

test('one slot gives priority to the physical device or assigned action endpoint, never a hidden sibling',async()=>{
  const api=await renderer(),{at,icons,hit}=view(api,36,36);
  const loose=at('a',0,0),first=at('z',1,0),light=at('lamp',2,0),d={device_id:'d'};
  const points=[loose,first,light],devices=new Map([['z',d],['lamp',d]]);
  const layer=api.brainDeviceLayer(points,devices,null,null);
  assert.deepEqual(icons(layer).map(m=>m.id),['z']);
  assert.equal(hit(layer,.5,.5),first);
  assert.equal(layer.links[2].position,first.position);
  const detail=api.brainDeviceLayer(points,devices,d,null,new Set(['lamp']));
  assert.deepEqual(icons(detail).map(m=>m.id),['lamp']);
  assert.equal(hit(detail,.5,.5),light);
  const filtered=api.brainDeviceLayer(points,devices,null,new Set(['a']),new Set(['lamp']));
  assert.equal(hit(filtered,.5,.5),loose);
});

test('edge icons stay inside the viewport and an off-screen anchor cannot win an edge hit',async()=>{
  const api=await renderer(),{at,icons,hit}=view(api,400,333);
  const edge=at('lamp',199,165),outside=at('outside',201,165);
  const layer={markers:[edge,outside],large:new Set(['lamp','outside'])};
  const [m]=icons(layer);
  assert.equal(m?.id,'lamp');
  assert.ok(m.x*400<=387&&m.y*333<=320);
  assert.equal(hit(layer,m.x,m.y),edge);
  assert.equal(hit({markers:[outside]},1,.99),null);
  assert.equal(hit(layer,NaN,.99),null);
  const tiny=view(api,15,12);
  assert.deepEqual(tiny.icons({markers:[tiny.at('a',0,0)]}),[]);
});

test('indistinguishable front hits remain neutral even when a target is marked important',async()=>{
  const api=await renderer(),{at,icons,hit}=view(api,599,360);
  const layer={markers:[at('x',0,0),at('y',0,0)],large:new Set(['x'])};
  assert.deepEqual(icons(layer),[]);
  assert.equal(hit(layer,.5,.5),null);
  // The nearest and second nearest are tied, even if a more distant
  // marker arrived first and was itself within tolerance of the second.
  const ray=[0,7e-9,14e-9].map((z,i)=>({member_id:'r'+i,position:[0,0,z]}));
  assert.deepEqual(icons({markers:ray}),[]);
  assert.deepEqual(icons({markers:ray.reverse()}),[]);
});

test('crowding stays local, keeps priority targets, and never hits dropped markers',async()=>{
  const api=await renderer(),{at,icons,hit}=view(api,400,333);
  const markers=Array.from({length:120},(_,i)=>at('s'+i,i/100,i/200));
  const layer={markers,large:new Set(['s103','s118','s119'])};
  const visible=icons(layer);
  assert.ok(visible.length<markers.length);
  assert.deepEqual(visible.filter(m=>m.large).map(m=>m.id).sort(),[...layer.large]);
  assert.deepEqual(icons({...layer,markers:[...markers].reverse()}),visible);
  for(const m of visible){
    assert.ok(Math.hypot((m.x-m.anchorX)*400,(m.y-m.anchorY)*333)<=60+1e-8);
    assert.equal(hit(layer,m.x,m.y).member_id,m.id);
  }
  assert.equal(hit(layer,.8,.2),null);
});
