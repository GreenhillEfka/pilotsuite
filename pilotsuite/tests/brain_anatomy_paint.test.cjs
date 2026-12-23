'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const root=path.resolve(__dirname,'../../custom_components/pilotsuite_single_action');
const source=fs.readFileSync(path.join(root,'brain_anatomy_paint.js'),'utf8');
const slots=fs.readFileSync(path.join(root,'brain_anatomy_slots.js'),'utf8');
const packaged=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel/brain-anatomy-paint-v1.js'),'utf8');
const data=JSON.parse(fs.readFileSync(path.join(root,'brain-anatomy-segments-v1.json'),'utf8'));
const url=src=>'data:text/javascript;base64,'+Buffer.from(src).toString('base64');

test('anatomical paint ranges color only currently assigned slots; Mini reads the exact same mesh segment without reassignment',async()=>{
 const {reconcileZoneSlots}=await import(url(slots));
 const {anatomicalPaintRanges}=await import(url(source.replace('./brain-anatomy-slots-v1.js',url(slots))));
 assert.equal(packaged,source);
 const a='registry:opaque-a',b='area:opaque-b',removed='zone:opaque-removed',newId='zone:new-unassigned';
 const record=reconcileZoneSlots(null,[removed,a,b],data),before=JSON.stringify(record);
 const full=anatomicalPaintRanges(data,{record,visualIds:[b,a,newId]});
 assert.equal(full.length,14);
 assert(Object.isFrozen(full)&&full.every(Object.isFrozen));
 assert.equal(full.reduce((total,row)=>total+row.count,0),154542);
 for(const row of full){
  const binding=record.assignments.find(([id,slot])=>slot===row.slot&&[a,b].includes(id));
  assert.equal(row.color,binding?data[row.slot].color:data[13].color);
  assert.equal(row.start,data[row.slot].start);
  assert.equal(row.count,data[row.slot].count);
  assert.deepEqual(row.center,data[row.slot].center);
  assert.deepEqual(row.extent,data[row.slot].extent);
 }
 assert.deepEqual(anatomicalPaintRanges(data.slice().reverse(),{record,visualIds:[newId,a,b]}),full);
 const mini=anatomicalPaintRanges(data,{record,selectedVisualId:b});
 const assigned=record.assignments.find(([id])=>id===b)[1];
 assert.deepEqual(mini,[full[assigned]]);
 assert.deepEqual(anatomicalPaintRanges(data,{record,selectedVisualId:newId}),[]);
 assert.deepEqual(anatomicalPaintRanges(data,{selectedVisualId:a}),[]);
 assert.deepEqual(JSON.stringify(record),before);
 assert(anatomicalPaintRanges(data).every(row=>row.color===data[13].color));
 const invalid=[data.slice(0,13),data.map((r,i)=>i===1?{...r,start:r.start+1}:r),
  data.map((r,i)=>i===1?{...r,count:1}:r),data.map((r,i)=>i===1?{...r,color:'url(x)'}:r),
  data.map((r,i)=>i===1?{...r,center:[0,Infinity,0]}:r),
  data.map((r,i)=>i===1?{...r,extent:[0,1,1]}:r)];
 for(const segments of invalid)assert.throws(()=>anatomicalPaintRanges(segments,{record,visualIds:[a]}),TypeError);
 assert.throws(()=>anatomicalPaintRanges(data,{record,visualIds:[a,a]}),TypeError);
 assert.throws(()=>anatomicalPaintRanges(data,{record,visualIds:['display label']}),TypeError);
 assert.throws(()=>anatomicalPaintRanges(data,{record:{...record,meshRevision:'wrong'},selectedVisualId:a}),TypeError);
});
