const test=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
test('Defensive canonical route invariants; no fetch',async()=>{
 const raw=JSON.parse(execFileSync('python3',['-B','-c',`
from tests.fixture_dashboard_rooms import *
import json,socket
from unittest.mock import patch
with patch.object(socket.socket,'connect',side_effect=AssertionError('network forbidden')):
 f,c,t=make((2,),complex_bad=True);p=project(f,c);v=f.read()
 print(json.dumps({"rows":{k:x for k,x in v.items() if not k.startswith("_")},"panel":p["panels"][0]}))
`],{maxBuffer:24_000_000,cwd:path.resolve(__dirname,'..'),encoding:'utf8'}));
 const {prepareHaZones,acceptDashboardRoomStructure}=await import('../pilotsuite/web/ha-zone-data.mjs');
 for(const mutate of [
  p=>p.rooms[0].route=p.rooms[1].route,
  p=>p.rooms[0].back_path=p.rooms[0].route,
  p=>p.rooms[0].back_path='/other-fixture/elsewhere']){
  const z=prepareHaZones(raw.rows,'fixture').zones[0],panel=structuredClone(raw.panel);
  mutate(panel);
  const r={status:'zone-services',ref:'r',mode:'room-structure',zone_id:z.scope.zone_id,label_id:z.scope.tag,
    room_structure:panel,room_pilot_active:true,effect:'none',write_supported:false};
  assert.equal(acceptDashboardRoomStructure(z,r,'r'),false);
 }
});
