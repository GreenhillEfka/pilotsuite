const test=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
test('Active exact pilot survives loss of Dashboard or base role candidate',async()=>{
 const raw=JSON.parse(execFileSync('python3',['-B','-c',`
from tests.fixture_room_projection import *
v=Rooms().read()
print(json.dumps({k:x for k,x in v.items() if not k.startswith("_")}))
`],{maxBuffer:24_000_000,cwd:path.resolve(__dirname,'..'),encoding:'utf8'}));
 raw.room_pilot_zones=[raw.room_pilot_candidates[0]];
 delete raw.room_pilot_candidates;delete raw.room_projection;
 const {prepareHaZones,roomProjection}=await import('../pilotsuite/web/ha-zone-data.mjs');
 const z=prepareHaZones(raw,'new').zones[0];
 assert.equal(z.roomCandidate,false);assert.equal(z.roomPilot,true);assert.equal(roomProjection(z),null);
});
