import test from 'node:test';
import assert from 'node:assert/strict';
export function registerIndependentSceneCheck({scene,composeApp,provided,omitted,makeLayout}){
  const appInput={snapshot_id:provided.snapshot_id,zoneViews:provided.zoneViews};
  const empty=composeApp({...appInput,nativeInventoryRequests:[]});
  const absent=composeApp(appInput);
  const explicitNull=composeApp({...appInput,nativeInventoryRequests:null});
  const apps=[provided,empty,absent,explicitNull];
  const zone=(s,id)=>s.zones.find(z=>z.scope.zone_id===id);
  const allNeutral=z=>z.placements.every(p=>p.position_status==='not_supplied'&&p.position===null&&p.originalRoute===null);
  const member='light.reading';
  const geometry=z=>z.geometry;
  test('actual App V2 four optional-inventory states do not alter scene facts or original graph/House object identity',()=>{
    assert.deepEqual(apps.map(a=>[a.nativeInventories.status,a.nativeInventories.entries.length]),
      [['provided',2],['empty',0],['not_provided',0],['not_provided',0]]);
    const layout=makeLayout();
    const before=JSON.stringify(layout);
    const results=apps.map(a=>scene(a,layout));
    for(let i=0;i<results.length;i++){
      const s=results[i],a=apps[i];
      assert.deepEqual(s,results[0]);
      assert.strictEqual(s.members,a.houseState.members);
      assert.equal(s.members.filter(m=>m.id===member).length,1);
      assert.ok(!Object.hasOwn(s,'nativeInventories'));
      for(const row of s.zones){
        const house=a.houseState.zones.find(z=>z.zone_id===row.scope.zone_id);
        const view=a.zoneViews.find(v=>v.projection.zone_id===row.scope.zone_id);
        assert.strictEqual(row.zone,house);
        for(const m of row.modules){
          const v=view.moduleViews.find(x=>x.scope.module_id===m.scope.module_id);
          assert.strictEqual(m.scope,v.scope);
          assert.strictEqual(m.ruleProjection,v.ruleProjection);
        }
        assert.equal(view.element.parentNode,null);
        const declaration=layout.zones.find(l=>l.scope.zone_id===row.scope.zone_id);
        assert.strictEqual(row.geometry,declaration.geometry);
        for(const p of row.placements){
          assert.strictEqual(p.membership,house.memberships.find(m=>m.id===p.member_id));
          assert.strictEqual(p.position,declaration.placements.find(d=>d.member_id===p.member_id)?.position??null);
          assert.strictEqual(p.originalRoute,declaration.originalRoutes.find(d=>d.member_id===p.member_id)?.descriptor??null);
        }
      }
    }
    assert.equal(JSON.stringify(layout),before);
    assert.deepEqual(scene(omitted,layout),results[0]);
    console.log('actual App envelope cases',apps.length+1);
  });
  test('actual App /2 envelope rejects 14 malformed or contradictory declarations, not old /1',()=>{
    const missing={...provided}; delete missing.nativeInventories;
    const malformed=[missing,{...provided,schema:'pilotsuite.passive-app-view/1'},
      {...provided,schema:'pilotsuite.passive-app-view/3'},
      ...[null,undefined,[],{},{status:'unknown',entries:[]},
      {status:'empty',entries:provided.nativeInventories.entries},
      {status:'not_provided',entries:provided.nativeInventories.entries},
      {status:'provided',entries:[]},{status:'provided',entries:new Array(1)},
      {status:'provided',entries:{}},{status:'provided',entries:provided.nativeInventories.entries,extra:true}
      ].map(nativeInventories=>({...provided,nativeInventories}))];
    assert.equal(malformed.length,14);
    for(const a of malformed)assert.throws(()=>scene(a,null),TypeError);
  });
  test('actual App states never infer layout from inventory, graph or shared member; finite caller geometry stays verbatim',()=>{
    let cases=0;
    for(const a of apps){
      for(const layout of [null,{snapshot_id:a.snapshot_id,zones:[]}]){
        const s=scene(a,layout);
        assert.equal(s.zones.length,2);
        for(const z of s.zones){
          assert.equal(z.geometry_status,'not_supplied');
          assert.equal(z.geometry,null);
          assert.ok(allNeutral(z));
        }
        cases++;
      }
      const l=makeLayout(),aId=l.zones[0].scope.zone_id,bId=l.zones[1].scope.zone_id;
      const before=JSON.stringify(l);
      l.zones[0].geometry={shape_id:'finite-but-invalid',center:[20,0,0],bounds:{min:[-1,-1,-1],max:[1,1,1]}};
      const mixed=scene(a,l);
      assert.equal(zone(mixed,aId).geometry_status,'invalid_geometry');
      assert.equal(geometry(zone(mixed,aId)),null);
      assert.strictEqual(geometry(zone(mixed,bId)),l.zones[1].geometry);
      assert.strictEqual(zone(mixed,aId).placements.find(p=>p.member_id===member).position,l.zones[0].placements[0].position);
      cases++;
      // A deliberately supplied same shape reference for two scopes remains only
      // metadata; this bridge asserts no fit, distinct anatomy or physical position.
      l.zones[0].geometry=l.zones[1].geometry;
      const shared=scene(a,l);
      assert.strictEqual(geometry(zone(shared,aId)),geometry(zone(shared,bId)));
      assert.notDeepEqual(zone(shared,aId).placements.find(p=>p.member_id===member).position,
        zone(shared,bId).placements.find(p=>p.member_id===member).position);
      assert.match(shared.statement_limit,/keine anatomische Passform/);
      assert.equal(Object.isFrozen(l.zones[1].geometry),false);
      assert.notEqual(JSON.stringify(l),before);
      cases++;
      const partial=makeLayout();partial.zones=partial.zones.slice(1);
      const p=scene(a,partial);
      assert.equal(zone(p,aId).geometry,null);assert.ok(allNeutral(zone(p,aId)));
      assert.strictEqual(zone(p,bId).geometry,partial.zones[0].geometry);
      cases++;
    }
    assert.equal(cases,20);console.log('actual App × explicit geometry variants',cases);
  });
  test('actual mixed snapshots, typed revisions and foreign layout coordinates reject before producing a scene',()=>{
    const alterations=[
      l=>l.snapshot_id='new-snapshot',
      l=>l.zones[0].scope.snapshot_id='new-snapshot',
      l=>l.zones[0].scope.revision=String(l.zones[0].scope.revision),
      l=>l.zones.push({...l.zones[0]}),
      l=>l.zones[0].scope.zone_id='new-zone',
      l=>l.zones[0].placements[0].position=[0,NaN,0],
      l=>l.zones[0].placements[0].position=[0,0],
      l=>l.zones[0].placements.push({...l.zones[0].placements[0]}),
      l=>l.zones[0].placements[0].member_id='undeclared-fixture',
    ];
    let cases=0;
    for(const a of apps)for(const alter of alterations){
      const l=makeLayout();alter(l);
      assert.throws(()=>scene(a,l),TypeError);cases++;
    }
    assert.equal(cases,36);console.log('actual App × inconsistent layout variants',cases);
  });
}
