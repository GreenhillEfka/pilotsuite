import test from 'node:test';
import assert from 'node:assert/strict';

const SNAP='snapshot-17', A='zone-reading-room', B='zone-other-room';
const L='light.reading', X='sensor.reading_lux';
const clone=v=>JSON.parse(JSON.stringify(v));
const scope=(zone_id,revision)=>({zone_id,revision,snapshot_id:SNAP});
const moduleScope=(zone_id,revision,module_id)=>({...scope(zone_id,revision),module_id});
const AZ=scope(A,7), BZ=scope(B,'other-definition-v1');
const findZone=(scene,id)=>scene.zones.find(z=>z.scope.zone_id===id);
const findPlacement=(zone,id)=>zone.placements.find(p=>p.member_id===id);
const findModule=(zone,id)=>zone.modules.find(m=>m.scope.module_id===id);

/** Fictitious stable ABI scaffold: actual W02 and House, NO graph/app composer.
 * All ruleProjection fields are null. The separate final app tests below take
 * actual independently reviewed, re-pinned app/composer/graph-produced views. */
export function makeSceneAbiScaffold(projectW02,projectHouse,{lightConflict=false}={}){
  function input(s,isA){
    const p=isA?'binary_sensor.presence_group':'binary_sensor.other_presence_group';
    const m=isA?'binary_sensor.motion':'binary_sensor.other_motion';
    const aux=isA?'sensor.other_lux':'sensor.other_room_lux';
    const assignment=(module_id,role,reference_id,member_ids,report_member_id)=>
      ({zone_id:s.zone_id,revision:s.revision,module_id,role,reference_id,member_ids,report_member_id});
    return {...s,
      memberships:[{id:X,basis:['direct','effective']},{id:p,basis:['direct']},{id:L,basis:isA?[]:['direct']},
        {id:m,basis:['effective']},{id:aux,basis:['direct']}],
      members:[{id:X,snapshot_id:SNAP,state:'0.00',numeric:0,unit:'lx',source_id:'source-fixture',reported_at:'2030-01-01T10:00:00Z'},
        {id:p,snapshot_id:SNAP,state:isA?'off':'on'},{id:m,snapshot_id:SNAP,state:'on'},
        {id:L,snapshot_id:SNAP,state:!isA&&lightConflict?'off':'on',brightnessPct:!isA&&lightConflict?0:25},
        {id:aux,snapshot_id:SNAP,state:'42',numeric:42,unit:'lx'}],
      modules:['overview','lighting'].map(module_id=>({zone_id:s.zone_id,revision:s.revision,module_id})),
      assignments:[assignment(null,'presence','main-presence',[m],p),
        assignment('lighting','light','reading-light',[L],L),
        assignment('overview','light','reading-light',[L],L),
        assignment('lighting','lux','selected-lux',[X],X)]};
  }
  const projections=[projectW02(input(AZ,true)),projectW02(input(BZ,false))];
  const zoneViews=projections.map(p=>({projection:p,moduleViews:p.modules.map(m=>({
    scope:moduleScope(p.zone_id,p.revision,m.module_id),ruleProjection:null
  }))}));
  const houseState=projectHouse({snapshot_id:SNAP,zones:projections});
  return {schema:'pilotsuite.passive-app-view/2',snapshot_id:SNAP,zoneViews,houseState,
    nativeInventories:{status:'not_provided',entries:[]}};
}

/** Fictional *provided* geometry only. It is not a proposed Brain mesh. */
export function makeSceneLayout(){
  return {snapshot_id:SNAP,zones:[
    {scope:{...AZ},geometry:{shape_id:'declared-shape-A',center:[-2,0,1],bounds:{min:[-4,-2,-1],max:[0,2,3]}},
      placements:[{member_id:L,position:[-1,0,1]},{member_id:X,position:[-2,-0,1]}],
      originalRoutes:[{member_id:L,descriptor:{kind:'native-original',route_id:'existing-original-route-light'}}]},
    {scope:{...BZ},geometry:{shape_id:'declared-shape-B',center:[2,0,1],bounds:{min:[0,-2,-1],max:[4,2,3]}},
      placements:[{member_id:L,position:[2,1,1]}],
      originalRoutes:[{member_id:L,descriptor:{kind:'native-original',route_id:'existing-original-route-light'}}]},
  ]};
}

export function registerSceneGeometryTests(projectBrainScene,projectW02,projectHouse){
  const app=makeSceneAbiScaffold(projectW02,projectHouse);
  let cases=0;
  function show(layout=null,a=app){
    const before=JSON.stringify(layout);
    const r=projectBrainScene(a,layout);
    assert.equal(JSON.stringify(layout),before);cases++;
    return r;
  }
  function denyLayout(change){
    const layout=makeSceneLayout();change(layout);
    assert.throws(()=>projectBrainScene(app,layout),TypeError);cases++;
  }
  function denyApp(change){
    const a=clone(app);change(a);assert.throws(()=>projectBrainScene(a,null),TypeError);cases++;
  }
  test('actual W02+House identities retained once; supplied zone geometry, shared placements and native route exact identity',()=>{
    const layout=makeSceneLayout(),a=layout.zones[0],b=layout.zones[1],scene=show(layout);
    assert.equal(scene.schema,'pilotsuite.passive-brain-scene/1');
    assert.equal(scene.snapshot_id,SNAP);assert.strictEqual(scene.members,app.houseState.members);
    assert.equal(scene.members.filter(m=>m.id===L).length,1);
    const az=findZone(scene,A),bz=findZone(scene,B);
    assert.deepEqual(az.scope,AZ);assert.deepEqual(bz.scope,BZ);
    assert.strictEqual(az.zone,app.houseState.zones.find(z=>z.zone_id===A));
    assert.strictEqual(bz.zone,app.houseState.zones.find(z=>z.zone_id===B));
    assert.equal(az.geometry_status,'supplied');assert.equal(bz.geometry_status,'supplied');
    assert.strictEqual(az.geometry,a.geometry);assert.strictEqual(bz.geometry,b.geometry);
    assert.strictEqual(az.geometry.center,a.geometry.center);
    assert.strictEqual(az.geometry.bounds.min,a.geometry.bounds.min);
    assert.strictEqual(findPlacement(az,L).position,a.placements[0].position);
    assert.strictEqual(findPlacement(bz,L).position,b.placements[0].position);
    assert.notDeepEqual(findPlacement(az,L).position,findPlacement(bz,L).position);
    assert.equal(findPlacement(az,L).position_status,'supplied');
    assert.ok(Object.is(findPlacement(az,X).position[1],-0));
    assert.strictEqual(findPlacement(az,L).originalRoute,a.originalRoutes[0].descriptor);
    assert.strictEqual(findPlacement(bz,L).originalRoute,b.originalRoutes[0].descriptor);
    assert.equal(findPlacement(bz,X).position,null);
    assert.equal(findPlacement(az,X).originalRoute,null);
    assert.strictEqual(findPlacement(az,L).membership,az.zone.memberships.find(m=>m.id===L));
    assert.ok(Object.isFrozen(scene)&&Object.isFrozen(scene.zones)&&Object.isFrozen(az.placements));
    assert.ok(!Object.isFrozen(a.geometry)&&!Object.isFrozen(a.geometry.bounds.min)&&!Object.isFrozen(a.placements[0].position));
    for(const z of scene.zones)for(const m of z.modules)assert.equal(m.ruleProjection,null);
  });
  test('no layout or partial absent row: never generate a shape, position, route or selection',()=>{
    for(const layout of [null,{snapshot_id:SNAP,zones:[]}]){
      const scene=show(layout);
      assert.equal(scene.zones.length,2);
      for(const z of scene.zones){
        assert.equal(z.geometry_status,'not_supplied');assert.equal(z.geometry,null);
        assert.equal(z.placements.length,z.zone.memberships.length);
        for(const m of z.placements){
          assert.equal(m.position_status,'not_supplied');assert.equal(m.position,null);assert.equal(m.originalRoute,null);
        }
      }
    }
    const layout=makeSceneLayout();layout.zones=layout.zones.slice(0,1);
    const a=layout.zones[0];delete a.geometry;a.placements=[{member_id:L,position:null}];delete a.originalRoutes;
    const scene=show(layout);
    assert.equal(findZone(scene,A).geometry_status,'not_supplied');
    assert.equal(findZone(scene,B).geometry_status,'not_supplied');
    assert.equal(findPlacement(findZone(scene,A),L).position,null);
    assert.equal(findPlacement(findZone(scene,A),L).originalRoute,null);
  });
  test('malformed provided shape metadata neutral; position-independent geometry is never derived',()=>{
    const shapes=[
      {},{shape_id:'x',center:[0,0],bounds:{min:[-1,-1,-1],max:[1,1,1]}},
      {shape_id:'x',center:[Infinity,0,0],bounds:{min:[-1,-1,-1],max:[1,1,1]}},
      {shape_id:'x',center:[0,0,0],bounds:{min:[-1,NaN,-1],max:[1,1,1]}},
      {shape_id:'x',center:[0,0,0],bounds:{min:[1,-1,-1],max:[-1,1,1]}},
      {shape_id:'x',center:[2,0,0],bounds:{min:[-1,-1,-1],max:[1,1,1]}},
      {shape_id:' ',center:[0,0,0],bounds:{min:[-1,-1,-1],max:[1,1,1]}},
    ];
    for(const bad of shapes){
      const layout=makeSceneLayout();layout.zones[0].geometry=bad;
      const scene=show(layout),a=findZone(scene,A),b=findZone(scene,B);
      assert.equal(a.geometry_status,'invalid_geometry');assert.equal(a.geometry,null);
      assert.strictEqual(findPlacement(a,L).position,layout.zones[0].placements[0].position);
      assert.strictEqual(b.geometry,layout.zones[1].geometry);
    }
    const overlapping=makeSceneLayout();
    // Generic exact provided metadata only: identical bounds/shape reference
    // are not interpreted as distinct anatomical mesh instances or proven fit.
    overlapping.zones[1].geometry=overlapping.zones[0].geometry;
    const scene=show(overlapping);
    assert.strictEqual(findZone(scene,A).geometry,findZone(scene,B).geometry);
    assert.ok(scene.statement_limit.includes('keine anatomische Passform'));
  });
  test('shared membership conflict is retained as actual House neutral; positions do not produce report or relocation',()=>{
    const conflicting=makeSceneAbiScaffold(projectW02,projectHouse,{lightConflict:true});
    const scene=show(makeSceneLayout(),conflicting);
    const global=scene.members.find(m=>m.id===L);
    assert.strictEqual(global,conflicting.houseState.members.find(m=>m.id===L));
    assert.equal(global.report.status,'conflicting_reports');assert.equal(global.report.value,null);
    assert.equal(global.memberships.length,2);
    assert.equal(findPlacement(findZone(scene,A),L).member_id,L);
    assert.equal(findPlacement(findZone(scene,B),L).member_id,L);
  });
  test('foreign, duplicate or mixed layout scopes/ids and invalid supplied positions or routes are rejected',()=>{
    for(const change of [
      l=>l.snapshot_id='old',
      l=>l.zones[0].scope.snapshot_id='old',
      l=>l.zones[0].scope.revision='7',
      l=>l.zones[0].scope.zone_id='foreign',
      l=>l.zones.push({...l.zones[0]}),
      l=>l.zones[0].scope.module_id='lighting',
      l=>l.zones[0].placements.push({...l.zones[0].placements[0]}),
      l=>l.zones[0].placements[0].member_id='binary_sensor.other_presence_group',
      l=>l.zones[0].placements[0].position=[NaN,0,0],
      l=>l.zones[0].placements[0].position=[0,Infinity,0],
      l=>l.zones[0].placements[0].position=[0,0,-Infinity],
      l=>l.zones[0].placements[0].position=[0,'0',0],
      l=>l.zones[0].placements[0].position=[0,0],
      l=>l.zones[0].placements[0].position=[0,0,0,0],
      l=>l.zones[0].originalRoutes.push({...l.zones[0].originalRoutes[0]}),
      l=>l.zones[0].originalRoutes[0].member_id='foreign',
      l=>l.zones[0].originalRoutes[0].descriptor.kind='arbitrary-action',
      l=>l.zones[0].originalRoutes[0].descriptor.route_id='',
      l=>l.zones[0].originalRoutes[0].descriptor.extra='not-declared',
      l=>delete l.zones[0].placements[0],
    ])denyLayout(change);
  });
  test('invalid app/House scope and duplicate or foreign canonical identities reject rather than infer new zone or member',()=>{
    for(const change of [
      a=>a.schema='other',
      a=>a.houseState.snapshot_id='old',
      a=>a.houseState.zones[0].revision='foreign',
      a=>a.houseState.zones[0].snapshot_id='old',
      a=>a.zoneViews[0].projection.snapshot_id='old',
      a=>a.zoneViews.push(clone(a.zoneViews[0])),
      a=>a.houseState.zones.push(clone(a.houseState.zones[0])),
      a=>a.houseState.members.push(clone(a.houseState.members[0])),
      a=>a.houseState.members[0].snapshot_id='old',
      a=>a.houseState.members[0].memberships.push(clone(a.houseState.members[0].memberships[0])),
      a=>a.houseState.members[0].memberships[0].zone_id='foreign',
      a=>a.houseState.members[0].memberships=[],
      a=>a.houseState.members=a.houseState.members.filter(m=>m.id!==L),
      a=>a.zoneViews[0].projection.memberships=a.zoneViews[0].projection.memberships.filter(m=>m.id!==L),
      a=>a.zoneViews[0].moduleViews.push(clone(a.zoneViews[0].moduleViews[0])),
      a=>a.zoneViews[0].moduleViews[0].scope.revision='7',
      a=>a.zoneViews[0].moduleViews.pop(),
    ])denyApp(change);
    assert.ok(cases>=45);console.log('Geometry-only ABI scaffold cases:',cases);
  });
}

/** Final interop only with an actual, current, independently cleared app
 * composer wired to exact current RuleFlow and existing W02/House. No mocks. */
export function registerActualSceneAppTests(projectBrainScene,makeActualApp){
  test('actual composed app and original RuleFlow module views preserved by identity with explicit scene layout',()=>{
    const app=makeActualApp({native:true}),layout=makeSceneLayout(),scene=projectBrainScene(app,layout);
    assert.equal(app.schema,'pilotsuite.passive-app-view/2');
    assert.equal(app.nativeInventories.status,'provided');
    assert.equal(app.nativeInventories.entries.length,2);
    assert.ok(!Object.hasOwn(scene,'nativeInventories'));
    assert.strictEqual(scene.members,app.houseState.members);
    assert.equal(scene.members.filter(m=>m.id===L).length,1);
    for(const view of app.zoneViews){
      const zone=findZone(scene,view.projection.zone_id);
      assert.strictEqual(zone.zone,app.houseState.zones.find(z=>z.zone_id===view.projection.zone_id));
      for(const mv of view.moduleViews){
        const m=findModule(zone,mv.scope.module_id);
        assert.strictEqual(m.scope,mv.scope);assert.strictEqual(m.ruleProjection,mv.ruleProjection);
        if(m.ruleProjection){
          const rule=m.ruleProjection.rules.find(r=>r.rule_id==='existing-reading-rule');
          assert.ok(rule);
          assert.equal(rule.edges.find(e=>e.edge_id==='explicit-output').current.state,'active_evidenced');
          assert.equal(rule.nodes.find(n=>n.node_id==='configured-trigger').historical_evidence.length,1);
          assert.equal(rule.edges.find(e=>e.edge_id==='explicit-entry').current.state,'unknown');
          assert.equal(findPlacement(zone,'binary_sensor.other_zone_signal'),undefined);
        }
      }
      assert.equal(view.element.parentNode,null);
    }
    assert.strictEqual(findZone(scene,A).geometry,layout.zones[0].geometry);
    assert.strictEqual(findPlacement(findZone(scene,B),L).position,layout.zones[1].placements[0].position);
  });
  test('actual app graph and module selection stay intact even when native scene geometry/routes absent',()=>{
    const app=makeActualApp({native:true}),scene=projectBrainScene(app,null);
    assert.equal(app.nativeInventories.status,'provided');
    for(const view of app.zoneViews){
      const z=findZone(scene,view.projection.zone_id);
      assert.equal(z.geometry,null);
      assert.ok(z.placements.every(p=>p.position===null&&p.originalRoute===null));
      for(const m of view.moduleViews)assert.strictEqual(findModule(z,m.scope.module_id).ruleProjection,m.ruleProjection);
    }
  });
  test('actual app geometry bridge cannot graft a foreign existing module graph or scene placement',()=>{
    const app=makeActualApp({native:false}),a=app.zoneViews.find(v=>v.projection.zone_id===A),
      b=app.zoneViews.find(v=>v.projection.zone_id===B);
    const changed={...app,zoneViews:app.zoneViews.map(v=>v===a?{...v,moduleViews:v.moduleViews.map(m=>
      m.scope.module_id==='lighting'?{...m,ruleProjection:b.moduleViews.find(x=>x.scope.module_id==='lighting').ruleProjection}:m)}:v)};
    assert.equal(app.nativeInventories.status,'not_provided');
    assert.throws(()=>projectBrainScene({...app,schema:'pilotsuite.passive-app-view/1'},makeSceneLayout()),TypeError);
    const missing={...app};delete missing.nativeInventories;
    assert.throws(()=>projectBrainScene(missing,makeSceneLayout()),TypeError);
    assert.throws(()=>projectBrainScene({...app,nativeInventories:{status:'provided',entries:[]}},makeSceneLayout()),TypeError);
    assert.throws(()=>projectBrainScene(changed,makeSceneLayout()),TypeError);
    const layout=makeSceneLayout();layout.zones[0].placements[0].member_id='binary_sensor.other_zone_signal';
    assert.throws(()=>projectBrainScene(app,layout),TypeError);
  });
}
