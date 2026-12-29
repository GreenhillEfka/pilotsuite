import test from 'node:test';
import assert from 'node:assert/strict';

/* This is fixture glue, not an additional production projection. All inputs
 * are explicitly predeclared synthetic records. Do not apply this fixture to
 * household data, infer role or member IDs from registry labels, or open any
 * original target. The original Host and DeviceInventory do the projection. */
export function registerRegistryCallerFixtureTests(projectNativeZoneSnapshot,projectZoneDeviceInventory,fixture){
  const copy=()=>structuredClone(fixture);
  const scope=f=>f.caller_declarations.scope;
  const roles=(f,declared)=>declared?f.separately_declared_fictive_roles:f.registry_only;
  function project(f,{declaredRoles=false,suppliedObservations=false}={}){
    const s=scope(f),r=roles(f,declaredRoles);
    const definition={
      zone_id:s.zone_id,revision:s.revision,
      memberships:f.caller_declarations.membership_aliases,
      module_ids:r.module_ids,assignments:r.assignments
    };
    const snapshot={snapshot_id:s.snapshot_id,
      records:suppliedObservations?f.separately_supplied_fictive_observations:f.registry_only.records};
    const zone=projectNativeZoneSnapshot(definition,snapshot);
    const inventory=projectZoneDeviceInventory({zone_projection:zone,scope:s,
      membership_aliases:definition.memberships,
      entity_metadata:f.caller_declarations.entity_metadata});
    return {definition,snapshot,zone,inventory};
  }
  const row=(v,id)=>v.inventory.rows.find(x=>x.member_id===id);
  const groups=(v,domain)=>v.inventory.domain_groups.find(g=>g.domain===domain);
  const role=(v,module_id,name)=>v.inventory.role_groups.find(g=>g.module_id===module_id&&g.role===name);
  const config='member-config-helper',timer='member-timer-helper',light='member-light-group',motion='member-motion';
  const moduleLight='example-light-module',moduleTiming='example-presence-timing-module';

  test('four fixture shapes and original explicit caller aliases use the exact Host relation',()=>{
    const f=copy(),v=project(f);
    assert.deepEqual(scope(f),f.scope);
    assert.strictEqual(v.definition.memberships,f.caller_declarations.membership_aliases);
    assert.equal(v.zone.memberships.length,4);
    assert.equal(v.inventory.rows.length,4);
    for(const alias of v.definition.memberships){
      const shape=f.registry_shape.find(s=>s.entity_id===alias.entity_id);
      const item=row(v,alias.member_id);
      assert.ok(shape);
      assert.equal(item.entity_id,alias.entity_id);
      assert.notEqual(item.member_id,item.entity_id);
      assert.equal(item.native.entity_id,shape.entity_id);
      assert.equal(item.native.device_id,shape.device_id);
      assert.equal(item.native.domain,shape.domain);
      assert.strictEqual(item.membership,v.zone.memberships.find(m=>m.id===alias.member_id));
      assert.deepEqual(item.membership.basis,['direct']);
      assert.equal(item.native.original_target,null);
      assert.equal(item.native.device_class,null);
      assert.equal(item.native.label,null);
    }
    assert.equal(new Set(v.inventory.rows.map(r=>r.member_id)).size,4);
    assert.equal(new Set(v.inventory.rows.map(r=>r.entity_id)).size,4);
  });

  test('registry metadata without a State or role declaration is neutral, never a live report or missing-rule conclusion',()=>{
    const v=project(copy());
    assert.equal(v.snapshot.records.length,0);
    assert.equal(v.zone.members.length,0);
    assert.equal(v.zone.references.length,0);
    assert.equal(v.zone.modules.length,0);
    assert.ok(v.inventory.rows.every(r=>r.report===null&&r.report_status==='not_supplied'));
    assert.equal(v.zone.presence.status,'absent');
    assert.equal(v.zone.presence.reason,'NO_DECLARATION');
    assert.equal(v.inventory.role_groups.length,1);
    assert.deepEqual(role(v,null,'presence').references,[]);
    assert.deepEqual(v.inventory.unassigned_role_member_ids,[config,light,motion,timer]);
  });

  test('group entity with no native device remains visible; nested motion retains only its explicit device ID',()=>{
    const v=project(copy());
    assert.equal(row(v,light).native.device_id,null);
    assert.equal(row(v,light).native.device_label,null);
    assert.deepEqual(v.inventory.device_groups,[{
      device_id:'example-native-motion-device',label:null,member_ids:[motion]
    }]);
    assert.deepEqual(v.inventory.unassigned_device_member_ids,[config,light,timer]);
    for(const [domain,member] of [['input_number',config],['timer',timer],['light',light],['binary_sensor',motion]]){
      assert.deepEqual(groups(v,domain).classes,[{device_class:null,member_ids:[member]}]);
    }
    assert.equal(v.inventory.rows.length,4); // no extra component lamps or physical device invented
  });

  test('metadata context words and nested area alone do not contribute a membership or role declaration',()=>{
    const f=copy(),base=project(f);
    f.registry_shape[0].labels=['example-motion-label','example-light-label'];
    f.registry_shape[1].labels=[];
    f.registry_shape[2].labels=['example-other-zone-label'];
    f.registry_shape[3].area_id='example-unrelated-area';
    f.registry_shape[3].labels=['example-lux-label','example-presence-label'];
    // A changed raw context description is not a changed caller declaration.
    // The fixture uses no algorithm to convert these names into roles or IDs.
    const changed=project(f);
    assert.deepEqual(changed.zone,base.zone);
    assert.deepEqual(changed.inventory,base.inventory);
  });

  test('explicit fictional role references with no observations are unavailable, not reported or inferred',()=>{
    const v=project(copy(),{declaredRoles:true});
    const p=role(v,null,'presence'),l=role(v,moduleLight,'light');
    assert.equal(p.binding.status,'unavailable');
    assert.equal(p.binding.reason,'REPORT_NOT_SUPPLIED');
    assert.equal(l.binding.status,'unavailable');
    assert.equal(l.binding.reason,'REPORT_NOT_SUPPLIED');
    assert.strictEqual(p.binding,v.zone.presence);
    assert.equal(p.references[0].reference_id,'example-explicit-presence-reference');
    assert.equal(p.references[0].report_member_id,motion);
    assert.equal(l.references[0].reference_id,'example-explicit-light-group-reference');
    assert.equal(l.references[0].report_member_id,light);
    assert.deepEqual(p.member_ids,[motion]);
    assert.deepEqual(l.member_ids,[light]);
    assert.equal(role(v,moduleLight,'lux').binding.status,'absent');
    assert.equal(role(v,moduleTiming,'light').binding.status,'absent');
    assert.deepEqual(v.inventory.unassigned_role_member_ids,[config,timer]);
    assert.ok(v.inventory.rows.every(r=>r.report===null));
  });

  test('explicit synthetic observations without role declarations do not make a role known',()=>{
    const v=project(copy(),{suppliedObservations:true});
    assert.equal(v.zone.members.length,4);
    assert.deepEqual(v.zone.references,[]);
    assert.equal(v.zone.presence.status,'absent');
    assert.equal(row(v,motion).report.state,'on');
    assert.equal(row(v,light).report.state,'off');
    assert.equal(row(v,light).report.brightnessPct,0);
    assert.equal(row(v,config).report.numeric,120);
    assert.equal(row(v,config).report.unit,'s');
    assert.equal(row(v,timer).report.state,'idle');
    assert.deepEqual(v.inventory.unassigned_role_member_ids,[config,light,motion,timer]);
  });

  test('only separately explicit fictional roles and reports become W02 known references',()=>{
    const v=project(copy(),{declaredRoles:true,suppliedObservations:true});
    const p=role(v,null,'presence'),l=role(v,moduleLight,'light');
    assert.equal(p.binding.status,'known');
    assert.equal(l.binding.status,'known');
    assert.equal(p.binding.report_member_id,motion);
    assert.equal(l.binding.report_member_id,light);
    assert.strictEqual(p.references[0],v.zone.references.find(r=>r.reference_id===p.binding.reference_id));
    assert.strictEqual(l.references[0],v.zone.references.find(r=>r.reference_id===l.binding.reference_id));
    assert.equal(v.inventory.role_groups.filter(r=>r.role==='presence').length,1);
    assert.equal(role(v,moduleLight,'lux').binding.status,'absent');
    assert.equal(role(v,moduleTiming,'lux').binding.status,'absent');
    assert.deepEqual(v.inventory.unassigned_role_member_ids,[config,timer]);
    for(const item of v.inventory.rows){
      assert.strictEqual(item.report,v.zone.members.find(m=>m.id===item.member_id));
      assert.equal(item.report_status,'supplied');
    }
    // Timer status and numeric configuration remain independent existing
    // reported values. No derived countdown or new inferred role fields.
    assert.equal(row(v,config).report.numeric,120);
    assert.equal(row(v,config).report.unit,'s');
    assert.equal(row(v,timer).report.state,'idle');
    assert.equal(row(v,timer).report.numeric,null);
    assert.equal(row(v,light).report.brightnessPct,0);
  });

  test('removal of one fictional observation retains its declared membership and neutral role report',()=>{
    const f=copy();
    f.separately_supplied_fictive_observations=f.separately_supplied_fictive_observations
      .filter(r=>r.entity.entity_id!==f.caller_declarations.membership_aliases.find(a=>a.member_id===motion).entity_id);
    const v=project(f,{declaredRoles:true,suppliedObservations:true});
    assert.equal(v.inventory.rows.length,4);
    assert.equal(row(v,motion).report,null);
    assert.equal(row(v,motion).report_status,'not_supplied');
    assert.equal(v.zone.presence.status,'unavailable');
    assert.equal(v.zone.presence.reason,'REPORT_NOT_SUPPLIED');
    assert.equal(role(v,moduleLight,'light').binding.status,'known');
    assert.equal(row(v,motion).native.device_id,'example-native-motion-device');
  });

  test('incorrect original alias, duplicate identity, mixed snapshot or foreign reference cannot qualify the fixture',()=>{
    const cases=[
      f=>f.caller_declarations.entity_metadata[2].entity_id='light.example_other',
      f=>f.caller_declarations.entity_metadata[2].snapshot_id='example-other-snapshot',
      f=>f.caller_declarations.membership_aliases[1].entity_id=f.caller_declarations.membership_aliases[0].entity_id,
      f=>f.caller_declarations.membership_aliases.push(f.caller_declarations.membership_aliases[0]),
      f=>f.separately_declared_fictive_roles.assignments[0].report_member_id='foreign-example-member',
      f=>f.separately_supplied_fictive_observations[0].snapshot_id='example-other-snapshot'
    ];
    for(const edit of cases){
      const f=copy();edit(f);
      assert.throws(()=>project(f,{declaredRoles:true,suppliedObservations:true}),TypeError);
    }
  });

  test('original fixture declarations and observations stay unchanged across all four explicit combinations',()=>{
    const f=copy(),before=structuredClone(f);
    for(const declaredRoles of [false,true])for(const suppliedObservations of [false,true])
      project(f,{declaredRoles,suppliedObservations});
    assert.deepEqual(f,before);
  });
}
