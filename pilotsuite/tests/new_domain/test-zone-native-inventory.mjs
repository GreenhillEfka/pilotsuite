import test from 'node:test';
import assert from 'node:assert/strict';

/* Fiktive native metadata records and actual W02/RuleFlow projectors, no
 * Home Assistant data access, navigation or command. */
export function registerZoneNativeInventoryTests(projectZoneRoleReferences,projectRuleFlow,projectZoneNativeInventory){
  const A='zone-example-a',B='zone-example-b',SNAP='snapshot-native-example';
  const MAIN='automation.reading-example',SHARED='automation.shared-example';
  const SCENE='scene.reading-example',SCENE_SHARED='scene.shared-example';
  const OTHER='scene.foreign-example',MISSING='scene.missing-example';
  const UNKNOWN='automation.unknown-example',UNASSOCIATED='automation.decoy-example';
  const scope=(zone_id=A,revision=7,snapshot_id=SNAP)=>({zone_id,revision,snapshot_id});
  const moduleScope=(s,module_id='lighting')=>({...s,module_id});
  function w02(s=scope()){
    const P=s.zone_id===A?'binary_sensor.presence_a_example':'binary_sensor.presence_b_example';
    const L='light.shared_example';
    return projectZoneRoleReferences({
      ...s,memberships:[{id:P,basis:['direct']},{id:L,basis:['direct']},
        // A declared W02 member by itself is not a native scene/automation association.
        {id:UNASSOCIATED,basis:['effective']}],
      members:[{id:P,snapshot_id:s.snapshot_id,state:'off'},{id:L,snapshot_id:s.snapshot_id,state:'on'},
        {id:UNASSOCIATED,snapshot_id:s.snapshot_id,state:'on'}],
      modules:[{zone_id:s.zone_id,revision:s.revision,module_id:'lighting'},
        {zone_id:s.zone_id,revision:s.revision,module_id:'overview'}],
      assignments:[
        {zone_id:s.zone_id,revision:s.revision,module_id:null,role:'presence',
          reference_id:'main-presence',member_ids:[P],report_member_id:P},
        {zone_id:s.zone_id,revision:s.revision,module_id:'lighting',role:'light',
          reference_id:'main-light',member_ids:[L],report_member_id:L}
      ]
    });
  }
  function scene(native_id,options={}){
    return {snapshot_id:SNAP,kind:'scene',native_id,native_revision:null,label:'Szene Leselicht',
      aliases:['Vorheriger Anzeigename','Leselicht'],reported_state:'2030-01-03T03:04:05Z',
      original_target:'native-original:scene/example',last_activation_at:null,...options};
  }
  function automation(native_id,options={}){
    return {snapshot_id:SNAP,kind:'automation',native_id,native_revision:2,label:'Leselicht-Regel',
      aliases:['Vorheriger Anzeigename','Leselicht'],reported_state:'off',
      original_target:'native-original:automation/example',enabled:false,...options};
  }
  function assoc(s,kind,native_id){return {scope:{...s},kind,native_id};}
  function graph(s=scope(),options={}){
    const ms=moduleScope(s,options.module_id||'lighting');
    const native_id=options.native_id||MAIN,rule_revision=options.rule_revision??2;
    const described=(native_id,rule_revision)=>({scope:ms,rule_id:native_id,rule_revision,
      label:'Bestehende native Regel',
      nodes:[
        {node_id:'trig',kind:'trigger',label:'Belegte Meldereferenz',member_id:null},
        {node_id:'action',kind:'action',label:'Deklarierter Ausgang',member_id:'light.shared_example'}],
      edges:[{edge_id:'explicit-path',from_node_id:'trig',to_node_id:'action',label:null}]});
    const rules=[described(native_id,rule_revision)];
    if(options.other!==false)rules.push(described(SHARED,2));
    return projectRuleFlow({
      scope:ms,rules,
      evidence:[{scope:ms,rule_id:native_id,rule_revision,target_kind:'edge',target_id:'explicit-path',
        state:'active_evidenced',evidence_id:'explicit-evidence',run_id:'native-run',
        observed_at:'2030-01-03T03:04:05Z',reason:null}],
      coverage:{scope:ms,zustand:'unklar',gruende:['Ausdrücklich bereitgestellte Feststellung.']},proposals:[]
    });
  }
  function link(g,native_id=MAIN,native_revision=2){
    return {scope:{...g.scope},native_id,native_revision,graphProjection:g};
  }
  function fixture(s=scope()){
    return {zone_projection:w02(s),scope:s,records:[
      scene(SCENE),
      scene(SCENE_SHARED,{label:'Gemeinsame Szene',aliases:['Freier Name'],reported_state:'unknown',
        last_activation_at:'2029-12-31T23:59:59Z',original_target:'supplied:shared-scene'}),
      scene(OTHER,{label:'Nur fremde Zone',original_target:null})
    ].concat([
      automation(MAIN),
      automation(SHARED,{label:'Gemeinsame Regel',enabled:null,reported_state:'on'}),
      automation(UNKNOWN,{native_revision:null,label:null,aliases:[],enabled:null,reported_state:'unavailable',original_target:null}),
      automation(UNASSOCIATED,{label:'Keine explizite Zonenzuordnung',reported_state:'on',enabled:true})
    ]),associations:[
      assoc(scope(A,7),'scene',SCENE),
      assoc(scope(A,7),'scene',SCENE_SHARED),
      assoc(scope(B,'definition-b'),'scene',SCENE_SHARED),
      assoc(scope(B,'definition-b'),'scene',OTHER),
      assoc(scope(A,7),'scene',MISSING),
      assoc(scope(B,'definition-b'),'scene','scene.missing-foreign-example'),
      assoc(scope(A,7),'automation',MAIN),
      assoc(scope(A,7),'automation',SHARED),
      assoc(scope(B,'definition-b'),'automation',SHARED),
      assoc(scope(A,7),'automation',UNKNOWN)
    ],rule_links:[]};
  }
  function read(x){return projectZoneNativeInventory(x);}
  function byNative(rows,id){return rows.find(r=>r.native.native_id===id);}
  function reject(x,pattern){assert.throws(()=>read(x),{name:'TypeError',message:pattern});}

  test('actual W02 native inventory selects only explicit local associations, not aliases or W02 member labels',()=>{
    const x=fixture(),out=read(x);
    assert.equal(out.schema,'pilotsuite.passive-zone-native-inventory/1');
    assert.deepEqual(out.scope,x.scope);
    assert.deepEqual(out.scenes.map(r=>r.native.native_id),[SCENE,SCENE_SHARED].sort());
    assert.deepEqual(out.automations.map(r=>r.native.native_id),[MAIN,SHARED,UNKNOWN].sort());
    assert.deepEqual(out.unresolved_associations,[{association:assoc(scope(),'scene',MISSING),
      status:'unknown',reason:'native_record_not_supplied'}]);
    const decoy=x.zone_projection.memberships.find(m=>m.id===UNASSOCIATED);
    assert.ok(decoy);
    assert.ok(!out.automations.some(r=>r.native.native_id===UNASSOCIATED));
    assert.ok(!JSON.stringify(out).includes('Nur fremde Zone'));
    assert.ok(!JSON.stringify(out).includes('scene.missing-foreign-example'));
    const original=x.records.find(r=>r.native_id===SCENE);
    assert.deepEqual(byNative(out.scenes,SCENE).native,original);
  });
  test('shared exact native record is shown in both zones only by their own explicit same-snapshot association',()=>{
    const a=read(fixture(scope(A,7))),b=read(fixture(scope(B,'definition-b')));
    assert.deepEqual(b.scope,scope(B,'definition-b'));
    assert.deepEqual(b.scenes.map(r=>r.native.native_id),[OTHER,SCENE_SHARED].sort());
    assert.deepEqual(b.automations.map(r=>r.native.native_id),[SHARED]);
    const as=byNative(a.scenes,SCENE_SHARED),bs=byNative(b.scenes,SCENE_SHARED);
    assert.deepEqual(as.native,bs.native);
    assert.deepEqual(as.association.scope,scope(A,7)); assert.deepEqual(bs.association.scope,scope(B,'definition-b'));
    assert.deepEqual(byNative(a.automations,SHARED).native,byNative(b.automations,SHARED).native);
    assert.equal(Object.hasOwn(as,'shared_inferred'),false);
    assert.equal(Object.hasOwn(bs,'active'),false);
    assert.deepEqual(b.unresolved_associations,[{association:assoc(scope(B,'definition-b'),'scene','scene.missing-foreign-example'),
      status:'unknown',reason:'native_record_not_supplied'}]);
  });
  test('explicit scene activation timestamp remains a supplied historic label, raw State timestamp alone proves no activation',()=>{
    const out=read(fixture());
    const raw=byNative(out.scenes,SCENE),reported=byNative(out.scenes,SCENE_SHARED);
    assert.equal(raw.native.reported_state,'2030-01-03T03:04:05Z');
    assert.equal(raw.native.last_activation_at,null);
    assert.equal(raw.last_activation_status,'not_supplied');
    assert.equal(reported.native.last_activation_at,'2029-12-31T23:59:59Z');
    assert.equal(reported.last_activation_status,'supplied');
    assert.equal(reported.reported_state_status,'unknown');
    for(const row of out.scenes){
      assert.equal(Object.hasOwn(row,'active'),false);
      assert.equal(Object.hasOwn(row,'current_effect'),false);
      assert.equal(Object.hasOwn(row,'rule_links'),false);
    }
    assert.match(out.statement_limit,/kein aktueller Zustand oder Wirkungsnachweis/);
  });
  test('automation enabled/State and actual explicit graph relation are independent, same graph and rule ref kept',()=>{
    const x=fixture(),g=graph();
    x.rule_links=[link(g)];
    const out=read(x),main=byNative(out.automations,MAIN);
    assert.equal(main.native.enabled,false);
    assert.equal(main.native.reported_state,'off');
    assert.equal(main.reported_on_off,'off');
    assert.equal(main.enabled_status,'supplied');
    assert.equal(main.rule_links.length,1);
    assert.strictEqual(main.rule_links[0].graphProjection,g);
    assert.strictEqual(main.rule_links[0].rule,g.rules.find(r=>r.rule_id===MAIN));
    assert.equal(main.rule_links[0].rule.edges[0].current.state,'active_evidenced');
    assert.equal(main.rule_links[0].rule.nodes[1].current.state,'unknown');
    assert.deepEqual(byNative(out.automations,SHARED).rule_links,[]); // graph contains it but no explicit link supplied
    assert.equal(Object.hasOwn(main,'running'),false);
    assert.equal(Object.hasOwn(main,'device_effect'),false);
  });
  test('unknown/absent metadata remains neutral; raw on does not generate enabled or a current run',()=>{
    const out=read(fixture()),unknown=byNative(out.automations,UNKNOWN),on=byNative(out.automations,SHARED);
    assert.equal(unknown.native.label,null);
    assert.deepEqual(unknown.native.aliases,[]);
    assert.equal(unknown.native.native_revision,null);
    assert.equal(unknown.native.original_target,null);
    assert.equal(unknown.native.enabled,null);
    assert.equal(unknown.reported_state_status,'unavailable');
    assert.equal(unknown.enabled_status,'not_supplied');
    assert.equal(unknown.reported_on_off,null);
    assert.deepEqual(unknown.rule_links,[]);
    assert.equal(on.native.reported_state,'on');
    assert.equal(on.native.enabled,null);
    assert.equal(on.reported_on_off,'on');
    assert.equal(on.enabled_status,'not_supplied');
    assert.deepEqual(on.rule_links,[]);
  });
  test('preserve contradictory explicit enabled/state metadata separately, no rewrite or run inference',()=>{
    const x=fixture(),row=x.records.find(r=>r.native_id===MAIN);
    row.enabled=false;row.reported_state='on';
    const out=read(x),main=byNative(out.automations,MAIN);
    assert.equal(main.native.enabled,false);
    assert.equal(main.reported_on_off,'on');
    assert.equal(main.enabled_status,'supplied');
    assert.deepEqual(main.rule_links,[]);
    assert.equal(Object.hasOwn(main,'running'),false);
  });
  test('both explicit automation links may share one exact graph object but are independently matched rule identities',()=>{
    const x=fixture(),g=graph();x.rule_links=[link(g,MAIN),link(g,SHARED)];
    const out=read(x),a=byNative(out.automations,MAIN),b=byNative(out.automations,SHARED);
    assert.strictEqual(a.rule_links[0].graphProjection,g);assert.strictEqual(b.rule_links[0].graphProjection,g);
    assert.notStrictEqual(a.rule_links[0].rule,b.rule_links[0].rule);
    assert.equal(a.rule_links[0].rule.rule_id,MAIN);assert.equal(b.rule_links[0].rule.rule_id,SHARED);
    assert.equal(b.rule_links[0].rule.edges[0].current.state,'unknown');
  });
  test('same native automation in two existing module graphs keeps distinct exact references and no global merge',()=>{
    const x=fixture(),g1=graph(),g2=graph(scope(),{module_id:'overview',other:false});
    x.rule_links=[link(g2),link(g1)];
    const out=read(x),a=byNative(out.automations,MAIN);
    assert.deepEqual(a.rule_links.map(r=>r.scope.module_id),['lighting','overview']);
    assert.strictEqual(a.rule_links[0].graphProjection,g1);
    assert.strictEqual(a.rule_links[1].graphProjection,g2);
    assert.notStrictEqual(a.rule_links[0].rule,a.rule_links[1].rule);
  });
  test('require exact native ID and typed revision, no alias fallback or graph link on revision unknown',()=>{
    let x=fixture(),g=graph();x.rule_links=[link(g,MAIN,'2')];reject(x,/not the explicitly linked revision/);
    x=fixture();x.rule_links=[link(g,'Leselicht-Regel')];reject(x,/no associated native automation/);
    x=fixture();x.rule_links=[link(graph(scope(),{rule_revision:3}),MAIN,2)];
    reject(x,/no unique exact matching native rule revision/);
    x=fixture();x.rule_links=[link(graph(scope(),{native_id:'automation.other-example'}),MAIN,2)];
    reject(x,/no unique exact matching native rule revision/);
    x=fixture();x.records.find(r=>r.native_id===MAIN).native_revision=null;x.rule_links=[link(g,MAIN,2)];
    reject(x,/not the explicitly linked revision/);
  });
  test('explicit graph ref cannot attach a scene, foreign/unassociated native record or missing local metadata',()=>{
    let x=fixture();x.rule_links=[link(graph(scope(),{native_id:SCENE}),SCENE,2)];
    reject(x,/no associated native automation/);
    x=fixture();x.rule_links=[link(graph(scope(),{native_id:UNASSOCIATED}),UNASSOCIATED,2)];
    reject(x,/no associated native automation/);
    x=fixture();x.records=x.records.filter(r=>r.native_id!==MAIN);x.rule_links=[link(graph())];
    reject(x,/no associated native automation/);
    x=fixture(scope(B,'definition-b'));x.rule_links=[link(graph(scope(B,'definition-b')),MAIN,2)];
    reject(x,/no associated native automation/);
  });
  test('foreign module, stale typed zone revision, different graph scope and duplicate or competing links deny',()=>{
    let x=fixture();x.rule_links=[link(graph(scope(B,'definition-b')))];
    reject(x,/foreign graph module scope/);
    x=fixture();x.rule_links=[link(graph(scope(A,'7')))];
    reject(x,/foreign graph module scope/);
    x=fixture();x.rule_links=[link(graph(scope(),{module_id:'undeclared'}))];
    reject(x,/foreign graph module scope/);
    x=fixture();x.rule_links=[{...link(graph()),scope:moduleScope(scope(),'overview')}];
    reject(x,/graph does not belong/);
    x=fixture();const g=graph();x.rule_links=[link(g),link(g)];
    reject(x,/duplicate explicit rule link/);
    x=fixture();x.rule_links=[link(graph()),link(graph(),SHARED)];
    reject(x,/competing graph objects/);
  });
  test('stale same-zone association, mixed record/foreign association snapshot and duplicate explicit identity deny',()=>{
    let x=fixture();x.associations[0].scope=scope(A,'7');reject(x,/stale same-zone association/);
    x=fixture();x.associations.push(assoc(scope(B,'definition-b','old-snapshot'),'scene','scene.other'));
    reject(x,/another snapshot/);
    x=fixture();x.records.find(r=>r.native_id===OTHER).snapshot_id='old-snapshot';
    reject(x,/native record snapshot differs/);
    x=fixture();x.records.push(scene(SCENE,{label:'different alias'}));
    reject(x,/duplicate native record identity/);
    x=fixture();x.associations.push(assoc(scope(),'scene',SCENE));
    reject(x,/duplicate explicit native zone association/);
    x=fixture();x.associations.push(assoc(scope(B,'definition-b'),'scene',OTHER));
    reject(x,/duplicate explicit native zone association/);
  });
  test('separate scene and automation namespaces preserve same literal ID without guessing kind',()=>{
    const x=fixture(),native_id='same.explicit-id';
    x.records.push(scene(native_id,{label:'Gleicher sichtbarer Name'}),automation(native_id,{label:'Gleicher sichtbarer Name'}));
    x.associations.push(assoc(scope(),'scene',native_id),assoc(scope(),'automation',native_id));
    const out=read(x);
    assert.equal(byNative(out.scenes,native_id).native.kind,'scene');
    assert.equal(byNative(out.automations,native_id).native.kind,'automation');
    assert.deepEqual(byNative(out.automations,native_id).rule_links,[]);
  });
  test('current zone scope must match exact W02 projection; no fabricated navigation target or shape extensions',()=>{
    let x=fixture();x.scope=scope(A,'7');reject(x,/does not match|differs from requested inventory scope/);
    x=fixture();x.scope=scope(B,7);reject(x,/differs from requested inventory scope/);
    x=fixture();x.scope=scope(A,7,'other-snapshot');reject(x,/differs from requested inventory scope/);
    x=fixture();x.records.find(r=>r.native_id===SCENE).original_target=null;
    const absent=byNative(read(x).scenes,SCENE);assert.equal(absent.native.original_target,null);
    x.records.find(r=>r.native_id===SCENE).original_target='explicit opaque locator';
    const supplied=byNative(read(x).scenes,SCENE);assert.equal(supplied.native.original_target,'explicit opaque locator');
    x=fixture();x.records.find(r=>r.native_id===SCENE).active=true;reject(x,/unexpected or missing record fields/);
    x=fixture();x.records.find(r=>r.native_id===MAIN).enabled='on';reject(x,/supplied boolean or null/);
  });
  test('input and graphs unchanged, literal labels/aliases and original target are detached metadata; no mount or action',()=>{
    const x=fixture(),g=graph();x.rule_links=[link(g)];
    const before=JSON.stringify(x),out=read(x),serialized=JSON.stringify(out);
    assert.equal(JSON.stringify(x),before);
    const original=x.records.find(r=>r.native_id===MAIN);
    original.label='Changed later';original.aliases.push('updated');original.original_target='changed';
    assert.equal(JSON.stringify(out),serialized);
    assert.ok(Object.isFrozen(out));assert.ok(Object.isFrozen(out.automations));
    assert.ok(Object.isFrozen(byNative(out.automations,MAIN).native.aliases));
    assert.strictEqual(byNative(out.automations,MAIN).rule_links[0].graphProjection,g);
    assert.equal(Object.hasOwn(out,'run_now'),false);
    assert.equal(Object.hasOwn(out,'activate'),false);
  });
  test('empty native records and associations yield empty descriptors, no inference from W02 presence and member inventory',()=>{
    const s=scope(),out=read({scope:s,zone_projection:w02(s),records:[],associations:[],rule_links:[]});
    assert.deepEqual(out.scenes,[]);assert.deepEqual(out.automations,[]);assert.deepEqual(out.unresolved_associations,[]);
    assert.equal(Object.hasOwn(out,'active'),false);
  });
}
