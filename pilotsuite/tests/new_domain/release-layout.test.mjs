import test from 'node:test';
import assert from 'node:assert/strict';
import {registerOwnerZoneLabelQualificationTests} from './ordinary-zone-display-labels.test.mjs';
import {makeBrainGLProtocolFixture as makeGL} from './brain-scene-renderer.test.mjs';
import {renderBrainScene3D as oldBrain} from './fixtures/owner-806/brain-scene-renderer.mjs';
import {renderHouseOverview as oldHouse} from './fixtures/owner-806/house-overview-renderer.mjs';
import {renderBrainScene3D as brain} from '../../pilotsuite/web/brain-scene-renderer.mjs';
import {renderHouseOverview as house} from '../../pilotsuite/web/house-overview-renderer.mjs';
import {BRAIN_DESIGN_MESH as mesh} from '../../pilotsuite/web/brain-semantic-mesh.mjs';
import {projectBrainScene as bridge} from '../../pilotsuite/web/brain-scene-bridge.mjs';
import {composeAppReadView as app} from '../../pilotsuite/web/app-read-view.mjs';
import {composeProjectedZoneModuleView as compose} from '../../pilotsuite/web/zone-module-composition.mjs';
import {projectZoneRoleReferences as projectZone} from '../../pilotsuite/web/zone-role-reference.mjs';
import {designFor} from '../../pilotsuite/web/ha-presentation.mjs';

registerOwnerZoneLabelQualificationTests({test,assert,brain,oldBrain,house,oldHouse,mesh,bridge,compose,app,projectZone,makeGL});
const zones=mesh.slots.map((_,i)=>({scope:{tag:'t'+i,zone_id:'z'+i,snapshot_id:'s',revision:'s'}}));
const claims=zones.map(({scope},i)=>({zone_id:scope.zone_id,label_id:scope.tag,shape_id:mesh.slots[12-i].shape_id}));
const render=(slots,rows=zones)=>designFor({zones:rows,slots});
const ids=layout=>Object.fromEntries(layout.zones.map(r=>[r.scope.zone_id,r.geometry.shape_id]));
test('13 labels alone do not claim a visual slot',()=>{
  assert.equal(render(undefined),null);
  assert.equal(render([]),null);
});
test('confirmed shape IDs survive reordered inputs and unrelated additions',()=>{
  const expected=Object.fromEntries(claims.map(x=>[x.zone_id,x.shape_id]));
  assert.deepEqual(ids(render(claims)),expected);
  assert.deepEqual(ids(render([...claims].reverse(),[...zones].reverse())),expected);
  const added={scope:{...zones[0].scope,tag:'extra',zone_id:'za'}};
  assert.deepEqual(ids(render(claims,[added,...zones])),expected);
});
test('missing, replaced, re-labelled and stale rows do not shift neighbours',()=>{
  const [a,b,c]=zones, [x,y,z]=claims;
  const expected={[x.zone_id]:x.shape_id,[z.zone_id]:z.shape_id};
  for(const scope of [{tag:'other'},{zone_id:'replacement'},{snapshot_id:'old'},{revision:'old'}]){
    assert.deepEqual(ids(render([x,y,z],[a,{scope:{...b.scope,...scope}},c])),expected);
  }
  assert.deepEqual(ids(render([x,z],[a,b,c])),expected);
});
test('duplicate shapes, conflicting claims and invalid shape names cannot borrow a slot',()=>{
  const [x,y,z]=claims, rows=zones.slice(0,3);
  assert.deepEqual(ids(render([x,{...y,shape_id:x.shape_id},z],rows)),{z2:z.shape_id});
  assert.deepEqual(ids(render([x,x,z],rows)),{z2:z.shape_id});
  assert.deepEqual(ids(render([{...x,shape_id:'invented'},z],rows)),{z2:z.shape_id});
  assert.equal(render([null,{},'x']),null);
});
