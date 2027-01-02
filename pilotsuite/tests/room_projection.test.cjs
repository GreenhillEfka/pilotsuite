const test=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const web='../pilotsuite/web/';
const fixture=(n=1,change='')=>JSON.parse(execFileSync('python3',['-B','-c',`
from tests.fixture_room_projection import *
f=Rooms(${n})
${change}
with patch.object(socket.socket,"connect",side_effect=AssertionError("no network")):
 rows=f.read()
print(json.dumps({k:v for k,v in rows.items() if not k.startswith("_")}))
`],{cwd:path.resolve(__dirname,'..'),maxBuffer:24_000_000,encoding:'utf8'}));
async function build(raw=fixture(),snapshot='synthetic'){
 const data=await import(web+'ha-zone-data.mjs'),v=data.prepareHaZones(raw,snapshot);
 return {...data,...v,zone:v.zones[0],projection:()=>data.roomProjection(v.zones[0])};
}
function link(z,e){return z.input.scopeAliasInput.preparation.registry_member_links.find(l=>l.entity_id===e);}
test('Backend→web: 9 HA Areas, 2 rooms, 6 separate, one logical anchor. Real role/mean/coverage values',async()=>{
 const f=await build(),p=f.projection(),[a,b]=p.rooms;
 assert.deepEqual(p.rooms.map(r=>r.scope.area_id),['z00_room0','z00_room1']);
 assert.equal(p.other_areas.length,6);
 assert.equal(p.shared_member_ids.length,1);
 assert.equal(p.summary.presence.comparison_state,'on');
 assert.equal(a.presence.state,'on');assert.equal(b.presence.state,'off');
 assert.notEqual(a.presence.timer_id,b.presence.timer_id);
 assert.equal(a.temperature.value,23);assert.deepEqual(a.temperature.coverage,{reported:1,total:2});
 assert.equal(p.summary.temperature.value,22);assert.equal(p.summary.temperature.total,2);
 assert.equal(p.summary.humidity.status,'partial');assert.equal(p.summary.humidity.value,55);
 assert.equal(a.lux.value,0);assert.equal(b.lux.status,'open');assert.equal(b.lux.member_id,null);
 assert.deepEqual(p.summary.lights,{on:1,off:1,unknown:0,unclassified:0});
 assert.equal(f.zone.roomCandidate,true);assert.equal(f.zone.roomPilot,false);
});
test('13 separate projections, no activation except explicitly offered exact one in test',async()=>{
 const raw=fixture(13);raw.room_pilot_zones=[raw.room_pilot_candidates[0]];
 const f=await build(raw);
 assert.equal(f.zones.length,13);
 assert.equal(f.zones.filter(z=>z.roomPilot).length,1);
 assert.equal(f.zones.filter(z=>z.roomCandidate).length,13);
 for(const z of f.zones){const p=f.roomProjection(z);assert.ok(p);assert.equal(p.scope.zone_id,z.scope.zone_id);
  if(z!==f.zone){assert.equal(p.rooms.length,1);assert.equal(p.other_areas.length,0);}}
});
test('Missing WC area-reference leaves partial room count, native group unchanged',async()=>{
 const raw=fixture(1,`next(a for a in f.raw["areas"] if a["area_id"]=="z00_room1")["temperature_entity_id"]=None`);
 const f=await build(raw),p=f.projection();
 assert.deepEqual(p.summary.temperature,{reported:1,total:2,unit:'°C',value:23,coverage_open:false,status:'partial'});
});
test('Group report without roster is not recomputed and no fabricated source count',async()=>{
 const raw=fixture(1,`f.st("sensor.temp_z00_0")["attributes"].pop("entity_id")`);
 const p=(await build(raw)).projection();
 assert.equal(p.rooms[0].temperature.value,23);assert.equal(p.rooms[0].temperature.coverage,null);
 assert.equal(p.summary.temperature.value,22);
});
test('Live accepted local presence change, never causes action or another timer',async()=>{
 const f=await build(),z=f.zone;
 const ids=['binary_sensor.motion_z00_1','input_boolean.local_z00_1'];
 const next=ids.map(e=>{const l=link(z,e);return {member_id:l.member_id,entity_id:e,device_id:null,state:'on',
   last_updated:'2027-01-02T18:01:00+00:00',attributes:{}};});
 assert.equal(f.acceptReadings(f.zones,next).size,2);
 assert.equal(f.projection().rooms[1].presence.state,'on');
 // Unknown motion cannot be read as a valid Off transition.
 const sample={...next[0],state:'unavailable',last_updated:'2027-01-02T18:02:00+00:00'};
 assert.equal(f.acceptReadings(f.zones,[sample]).size,1);
 assert.equal(f.projection().rooms[1].presence.state,'unknown');
 assert.equal(f.projection().rooms[0].presence.state,'on');
 assert.equal(f.projection().summary.presence.comparison_state,'on');
 // A regressive old report cannot overwrite the newer unavailable state.
 assert.equal(f.acceptReadings(f.zones,[next[0]]).size,0);
 assert.equal(f.projection().rooms[1].presence.state,'unknown');
});
test('Stale or forged room membership and wrong scope fail closed',async()=>{
 const raw=fixture();
 for(const modify of [
  r=>r.room_projection[0].rooms[0].member_ids.push(r.room_projection[0].rooms[1].member_ids[0]),
  r=>r.room_projection[0].rooms[0].area_id=r.room_projection[0].rooms[1].area_id,
  r=>r.room_projection[0].rooms[0].member_ids.push('registry:dead'),
  r=>r.room_projection[0].label_id='foreign',
  r=>r.room_projection[0].other_areas[0].member_ids.push(r.room_projection[0].rooms[0].member_ids[0])
 ]){
  const copy=structuredClone(raw);modify(copy);const f=await build(copy);assert.equal(f.projection(),null);assert.equal(f.zone.roomCandidate,true);
 }
});
test('Unknown role evidence never claims room-local freedom',async()=>{
 const f=await build(fixture(1,`f.st("binary_sensor.motion_z00_1")["state"]="unavailable"`));
 assert.equal(f.projection().rooms[1].presence.state,'unknown');
 assert.equal(f.projection().summary.presence.comparison_state,'on');
});
