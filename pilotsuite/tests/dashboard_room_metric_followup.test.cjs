const test=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
test('Native Area representative, scope and group coverage survive only matching proof',async()=>{
 const {prepareHaZones,acceptDashboardRoomStructure,roomProjection,ageRoomCoverage}=await import('../pilotsuite/web/ha-zone-data.mjs');
 const cases=JSON.parse(execFileSync('python3',['-B','-c',`
from tests.fixture_dashboard_rooms import *
import socket,json
from unittest.mock import patch
out=[]
with patch.object(socket.socket,"connect",side_effect=AssertionError("network forbidden")):
 for mode in ("uid","leaf","area-role","same","lux","area-not-card"):
  f,c,t=make((2,),complex_bad=(mode!="lux"));v=f.read();proof=v["_dashboard_room_identities"]
  if mode=="uid":f.row("sensor.temp_z00_0")["unique_id"]="different_temperature_identity"
  elif mode=="leaf":f.row("sensor.temp_z00_0_a")["unique_id"]="different_leaf_identity"
  elif mode=="area-role":next(r for r in f.raw["areas"] if r["area_id"]=="z00_room0")["temperature_entity_id"]="sensor.temp_z00_0_a"
  elif mode=="lux":f.row("sensor.lux_z00_0")["unique_id"]="different_lux_identity"
  elif mode=="area-not-card":
   rc=t[(0,0)][0];rc["secondary"]="{% set s = states('binary_sensor.report_z00_0') %}"
   dest=next(x for x in c[ROOT]["views"] if "/"+ROOT+"/"+x["path"]==t[(0,0)][1])
   dest["sections"][0]["cards"]=[dict(type="entities",entities=["binary_sensor.report_z00_0"])]
  p=g.dashboard_room_structure(c,f.raw,f.raw,g.ha.narrow(f.raw,MARKER),MARKER,
   overview=OVERVIEW,owner_confirmed=True,snapshot_proofs=proof)
  out.append({"name":mode,"rows":{k:x for k,x in v.items() if not k.startswith("_")},"panel":p["panels"][0]})
print(json.dumps(out))
`],{maxBuffer:24_000_000,cwd:path.resolve(__dirname,'..'),encoding:'utf8'}));
 for(const d of cases){
  const z=prepareHaZones(d.rows,'fixture').zones[0];
  const result={status:'zone-services',mode:'room-structure',ref:'r',zone_id:z.scope.zone_id,label_id:z.scope.tag,
    room_structure:d.panel,room_pilot_active:true,effect:'none',write_supported:false};
  assert.equal(acceptDashboardRoomStructure(z,result,'r'),true,d.name);
  const p=roomProjection(z),a=p.rooms[0];
  if(d.name==='uid'||d.name==='area-role'){
    assert.equal(a.temperature.status,'open',d.name);assert.equal(a.temperature.value,null,d.name);
    assert.equal(p.summary.temperature.reported,1,d.name);assert.equal(p.summary.temperature.total,2,d.name);
    assert.equal(p.summary.temperature.value,21,d.name);assert.equal(p.summary.temperature.status,'partial',d.name);
  }else if(d.name==='leaf'){
    assert.equal(a.temperature.value,23);assert.equal(a.temperature.coverage,null);
    assert.equal(p.summary.temperature.value,22);assert.equal(p.summary.temperature.reported,2);
  }else if(d.name==='lux'){
    assert.equal(a.lux.status,'open');assert.equal(a.lux.value,null);
  }else{
    assert.equal(a.temperature.value,23);assert.deepEqual(a.temperature.coverage,{reported:1,total:2});
    assert.equal(p.summary.temperature.value,22);assert.equal(p.summary.temperature.reported,2);
  }
  if(d.name==='area-not-card'){
    assert.equal(d.panel.rooms[0].references.temperature.length,0);
    assert.ok(d.panel.rooms[0].native_measurements.temperature.reference);
  }
  if(d.name==='same'){
    assert.equal(ageRoomCoverage([z],false),false);
    assert.equal(roomProjection(z).summary.temperature.reported,2);
    assert.equal(ageRoomCoverage([z],true),true);
    const stale=roomProjection(z);
    assert.equal(stale.metrics_current,false);
    assert.equal(stale.summary.temperature.reported,null);
    assert.equal(stale.summary.temperature.value,null);
    assert.equal(stale.summary.temperature.coverage_open,true);
    assert.equal(stale.rooms[0].temperature.value,23);
    assert.equal(stale.rooms[0].temperature.stale,true);
    assert.equal(stale.rooms[0].temperature.coverage,null);
    assert.equal(stale.rooms[0].presence.state,p.rooms[0].presence.state);
    assert.equal(ageRoomCoverage([z],false),false);
    assert.equal(ageRoomCoverage([z],true),false);
  }
 }
});
