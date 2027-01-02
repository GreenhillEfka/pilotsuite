const test=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const web='../pilotsuite/web/';
function fixture(n=1){
 return JSON.parse(execFileSync('python3',['-B','-c',`
from tests.fixture_dashboard_rooms import *
import json,socket
from unittest.mock import patch
with patch.object(socket.socket,"connect",side_effect=AssertionError("network forbidden")):
 f,c,t=make((2,) if ${n}==1 else COUNTS,complex_bad=True)
 p=project(f,c);v=f.read()
 print(json.dumps({"rows":{k:x for k,x in v.items() if not k.startswith("_")},"panels":p["panels"]}))
`],{maxBuffer:24_000_000,cwd:path.resolve(__dirname,'..'),encoding:'utf8'}));
}
async function build(raw=fixture(),snapshot='synthetic'){
 const m=await import(web+'ha-zone-data.mjs'),v=m.prepareHaZones(raw.rows,snapshot);
 const z=v.zones[0],panel=raw.panels[0];
 return {...m,...v,z,raw,result:{status:'zone-services',ref:'r',zone_id:z.scope.zone_id,label_id:z.scope.tag,
  mode:'room-structure',room_structure:panel,room_pilot_active:true,effect:'none',write_supported:false}};
}
test('Complex 7/9-trigger actual native projection before/after Dashboard binding',async()=>{
 const f=await build();
 assert.equal(f.roomProjection(f.z).rooms.length,0);
 assert.equal(f.z.roomPilot,false);
 assert.equal(f.acceptDashboardRoomStructure(f.z,f.result,'r'),true);
 const p=f.roomProjection(f.z),[a,b]=p.rooms;
 assert.equal(p.role_confirmation,'native-dashboard');assert.equal(p.rooms.length,2);assert.equal(p.other_areas.length,6);
 assert.deepEqual(p.rooms.map(x=>x.role),['dashboard','dashboard']);
 assert.deepEqual(p.rooms.map(x=>x.presence.state),['on','off']);
 assert.ok(p.rooms.every(x=>x.presence.timer_id===null&&x.presence.native_reference));
 assert.ok(p.rooms.every(x=>x.observed_program_refs.length===1&&x.observed_program_refs[0].kind==='partial'));
 assert.equal(a.dashboard.references.timer.length,1);assert.equal(b.dashboard.references.helper.length,1);
 assert.equal(p.summary.temperature.value,22);assert.equal(p.summary.temperature.total,2);
 assert.deepEqual(a.temperature.coverage,{reported:1,total:2});
 assert.equal(p.summary.humidity.status,'partial');assert.equal(b.humidity.status,'open');
 assert.equal(a.lux.value,0);assert.equal(b.lux.status,'open');
});
test('Reject stale scope, wrong entity/area or external unverified path without opening any editor',async()=>{
 const raw=fixture();
 for(const mut of [r=>r.ref='old',
  r=>r.room_structure.rooms[0].presence.entity_id='binary_sensor.fake',
  r=>r.room_structure.rooms[0].area_id=r.room_structure.rooms[1].area_id,
  r=>r.room_structure.rooms[0].route='https://invalid.example/path',
  r=>r.room_structure.rooms[0].references.timer=r.room_structure.rooms[1].references.timer]){
  const f=await build(raw);const response=structuredClone(f.result);mut(response);
  assert.equal(f.acceptDashboardRoomStructure(f.z,response,'r'),false);
  assert.equal(f.z.roomDashboard==null,true); // successful binding never exists
 }
});
test('Current bound Dashboard data does not survive replacement snapshot',async()=>{
 const raw=fixture();let f=await build(raw);assert.equal(f.acceptDashboardRoomStructure(f.z,f.result,'r'),true);
 const next=await build(raw,'new');next.z.roomDashboard=f.z.roomDashboard;
 assert.equal(next.roomProjection(next.z),null);
});
test('Two Dashboard rooms lacking presence references remain visible, not fictitious Off',async()=>{
 const raw=fixture(13),f=await build(raw);
 for(let i=0;i<f.zones.length;i++){
  const z=f.zones[i],panel=raw.panels.find(p=>p.zone_id===z.scope.zone_id);
  const r={...f.result,zone_id:z.scope.zone_id,label_id:z.scope.tag,room_structure:panel};
  assert.equal(f.acceptDashboardRoomStructure(z,r,'r'),true);
  assert.equal(f.roomProjection(z).rooms.length,panel.rooms.length);
  for(const entry of panel.rooms.filter(r=>r.presence===null)){
    const local=f.roomProjection(z).rooms.find(r=>r.scope.area_id===entry.area_id);
    assert.ok(local);assert.equal(local.presence.state,'unknown');assert.equal(local.presence.member_id,null);
  }
 }
});
