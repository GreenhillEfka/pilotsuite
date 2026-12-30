import test from 'node:test';
import assert from 'node:assert/strict';

/* Independent fictional ordinary registry identifiers + explicitly current
 * Stock output shape. No actual registry access; actual StockHost/Host/W02. */
export function registerIndependentScopeAliasTests(prepareStockScopeAliases,prepareStockZoneHostInput,host){
  const A='binary_sensor.qa_zone_anchor_a',B='binary_sensor.qa_zone_anchor_b';
  const AT='qa-native-direct-label-a',BT='qa-native-direct-label-b';
  const ZA='qa-explicit-domain-zone-a',ZB='qa-explicit-domain-zone-b',TOKEN='qa-caller-snapshot-token';
  const entity={
    motion:'binary_sensor.qa_motion',group:'binary_sensor.qa_group_presence',light:'light.qa_group',
    lux:'sensor.qa_lux',shared:'media_player.qa_portable',extra:'sensor.qa_unincluded_same_label'
  };
  const registryId={anchorA:'1'.repeat(32),anchorB:'2'.repeat(32),motion:'3'.repeat(32),
    group:'4'.repeat(32),light:'5'.repeat(32),lux:'6'.repeat(32),shared:'a'.repeat(32),extra:'b'.repeat(32)};
  const persistedMember='qa-prior-portable-member';
  const canon=key=>'registry:'+registryId[key];
  const row=(entity_id,id,labels,extra={})=>({entity_id,id,labels,disabled_by:null,hidden_by:null,
    name:'Same descriptive label, not identity',...extra});
  const member=(key,observations={})=>({id:entity[key],name:'Fictional member',motionEligible:false,...observations});
  function fixture(){
    const aRows=[member('motion',{state:'on',motionEligible:true}),member('group',{state:'off'}),
      member('light',{state:'on',brightnessPct:0}),member('lux',{state:'0',numeric:0,unit:'lx'}),
      member('shared',{state:'playing'})];
    const bRows=[member('shared',{})];
    const a={id:A,tag:AT,name:'Identical caption',presence:'on',members:aRows};
    const b={id:B,tag:BT,name:a.name,presence:'off',members:bRows};
    const stock_projection={status:'current',zones:[b,a],selected:{anchor:A,tag:AT,member:aRows[2]}};
    const scope={anchor:A,tag:AT,zone_id:ZA,revision:'4',snapshot_id:TOKEN};
    const registry={snapshot_id:TOKEN,labels:[{label_id:AT,name:'Identical label title'},{label_id:BT,name:'Identical label title'}],
      entities:[
       row(A,registryId.anchorA,[AT]),row(B,registryId.anchorB,[BT]),
       row(entity.motion,registryId.motion,[AT]),row(entity.group,registryId.group,[AT]),
       row(entity.light,registryId.light,[AT]),row(entity.lux,registryId.lux,[AT]),
       row(entity.shared,registryId.shared,[BT,AT]),row(entity.extra,registryId.extra,[AT, BT]),
       // Unselected row with no qualified stable registry ID is not a new identity.
       {entity_id:'sensor.qa_unrelated_without_stable_id',labels:[AT],disabled_by:null,hidden_by:null}
      ]};
    return {stock_projection,stock_snapshot_id:TOKEN,scope,registry,
      zone_mappings:[{zone_id:ZB,label_id:BT},{zone_id:ZA,label_id:AT}],
      alias_policy:{fallback:'registry:<id>',persisted:[{registry_id:registryId.shared,member_id:persistedMember}]}};
  }
  const native=(f,id)=>f.registry.entities.find(r=>r.entity_id===id);
  const aRows=f=>f.stock_projection.zones[1].members;
  function expectHold(f,reason){
    assert.deepEqual(prepareStockScopeAliases(f),{schema:'pilotsuite.passive-stock-scope-aliases/1',status:'hold',reason,
      scope:null,member_aliases:[],stock_projection:null,stock_zone:null,zone_label:null,anchor_registry_row:null,
      registry_member_links:[]});
  }
  function alias(f){
    const out=prepareStockScopeAliases(f);
    assert.equal(out.status,'prepared');assert.deepEqual(out.scope,f.scope);
    for(const link of out.registry_member_links){
      assert.strictEqual(link.registry_row,native(f,link.entity_id));
      assert.strictEqual(link.stock_member,out.stock_zone.members.find(m=>m.id===link.entity_id));
    }
    return out;
  }
  const memberId=(out,e)=>out.member_aliases.find(m=>m.entity_id===e).member_id;
  function common(out,module_ids=[],assignments=[]){
    const p=prepareStockZoneHostInput({stock_projection:out.stock_projection,scope:out.scope,
      member_aliases:out.member_aliases,module_ids,assignments});
    assert.equal(p.status,'prepared');
    return {p,zone:host(p.definition,p.snapshot)};
  }

  test('independent selected shapes share exact stable portable member across zones, no inferred role or roster expansion',()=>{
    const f=fixture(),before=structuredClone(f),a=alias(f);
    assert.strictEqual(a.stock_projection,f.stock_projection);
    assert.strictEqual(a.stock_zone,f.stock_projection.zones[1]);
    assert.strictEqual(a.zone_label,f.registry.labels[0]);
    assert.strictEqual(a.anchor_registry_row,native(f,A));
    assert.deepEqual(a.member_aliases.map(m=>m.entity_id),aRows(f).map(m=>m.id));
    assert.equal(a.member_aliases.length,5);
    assert.equal(memberId(a,entity.shared),persistedMember);
    assert.equal(memberId(a,entity.group),canon('group'));
    assert.equal(a.member_aliases.find(m=>m.entity_id===entity.extra),undefined);
    assert.ok(a.member_aliases.every(m=>m.basis[0]==='direct'&&m.basis.length===1));
    assert.deepEqual(f,before);
    const mod='qa-declared-lighting';
    const {zone}=common(a,[mod],[
      {module_id:null,role:'presence',reference_id:'qa-explicit-group',member_ids:[memberId(a,entity.motion)],report_member_id:memberId(a,entity.group)},
      {module_id:mod,role:'light',reference_id:'qa-explicit-light',member_ids:[memberId(a,entity.light)],report_member_id:memberId(a,entity.light)},
      {module_id:mod,role:'lux',reference_id:'qa-explicit-lux',member_ids:[memberId(a,entity.lux)],report_member_id:memberId(a,entity.lux)}
    ]);
    const report=id=>zone.members.find(r=>r.id===memberId(a,id));
    assert.deepEqual([zone.zone_id,zone.revision,zone.snapshot_id],[ZA,'4',TOKEN]);
    assert.equal(zone.presence.report_member_id,memberId(a,entity.group));
    assert.equal(report(entity.motion).state,'on');
    assert.equal(report(entity.group).state,'off');
    assert.equal(report(entity.light).brightnessPct,0);
    assert.equal(report(entity.lux).numeric,0);
    assert.equal(report(entity.lux).unit,'lx');
    assert.equal(report(entity.shared).state,'playing');
    assert.ok(zone.members.every(r=>r.source_id===null&&r.reported_at===null));
    const b=f.stock_projection.zones[0];f.stock_projection.selected={anchor:B,tag:BT,member:b.members[0]};
    f.scope={anchor:B,tag:BT,zone_id:ZB,revision:4,snapshot_id:TOKEN};
    const selectedB=alias(f),resultB=common(selectedB).zone;
    assert.equal(selectedB.member_aliases.length,1);
    assert.equal(memberId(selectedB,entity.shared),memberId(a,entity.shared));
    assert.equal(resultB.revision,4);
    assert.equal(resultB.presence.status,'absent');
    assert.deepEqual(resultB.members,[]);
    assert.deepEqual(native(f,entity.shared).labels,[BT,AT]);
  });

  test('exact registry id32 boundary selected native anchor/member; no name/id fallback or duplicate native row',()=>{
    let n=0;
    for(const key of [A,entity.shared])for(const id of [undefined,null,123,'a'.repeat(31),'a'.repeat(33),
      'A'.repeat(32),'g'.repeat(32),' a'.padEnd(32,'a'),'registry:'+'a'.repeat(32)]){
      const f=fixture();native(f,key).id=id;
      expectHold(f,'STABLE_NATIVE_ID_MISSING');n++;
    }
    const a=fixture();a.registry.entities.push(row('sensor.qa_duplicate_id',registryId.shared,[BT]));
    expectHold(a,'DUPLICATE_STABLE_NATIVE_ID');
    const b=fixture();b.registry.entities.push(row(entity.shared,'c'.repeat(32),[BT]));
    expectHold(b,'DUPLICATE_NATIVE_ENTITY_ID');
    const c=fixture();native(c,entity.extra).id=registryId.anchorB;
    expectHold(c,'DUPLICATE_STABLE_NATIVE_ID');
    assert.equal(n,18);
    console.log('18 exact id32 shape boundary denials +3 duplicate roster identities');
  });

  test('explicit direct native labels, exact token, declared one-to-one label↔zone identities; no Area/title fallback',()=>{
    const edits=[
      [f=>{f.scope.zone_id=AT;},'ZONE_LABEL_DECLARATION_MISSING_OR_MISMATCH'],
      [f=>{f.zone_mappings.push({zone_id:ZA,label_id:'foreign-label'});},'DUPLICATE_ZONE_LABEL_DECLARATION'],
      [f=>{f.zone_mappings.push({zone_id:'foreign-zone',label_id:AT});},'DUPLICATE_ZONE_LABEL_DECLARATION'],
      [f=>{f.registry.labels.push({label_id:AT,name:'other title'});},'NATIVE_LABEL_NOT_UNIQUE'],
      [f=>{f.registry.labels=f.registry.labels.filter(l=>l.label_id!==AT);},'NATIVE_LABEL_NOT_UNIQUE'],
      [f=>{native(f,A).labels=[BT];},'DIRECT_NATIVE_LABEL_MISSING'],
      [f=>{Object.assign(native(f,entity.shared),{labels:[BT],area_id:AT,name:AT});},'DIRECT_NATIVE_LABEL_MISSING'],
      [f=>{native(f,entity.shared).labels=[AT,AT];},'DUPLICATE_DIRECT_NATIVE_LABEL'],
      [f=>{native(f,entity.shared).labels=[AT+' '];},'INVALID_DIRECT_NATIVE_LABEL'],
      [f=>{native(f,entity.shared).labels=null;},'DIRECT_NATIVE_LABEL_MISSING'],
      [f=>{delete native(f,entity.shared).disabled_by;},'NATIVE_ROW_FLAGS_NOT_ADMITTED'],
      [f=>{native(f,entity.shared).hidden_by='ordinary-unadmitted-row';},'NATIVE_ROW_FLAGS_NOT_ADMITTED'],
      [f=>{f.stock_snapshot_id='different-token';},'SNAPSHOT_TOKEN_MISMATCH'],
      [f=>{f.registry.snapshot_id='different-token';},'SNAPSHOT_TOKEN_MISMATCH'],
      [f=>{f.scope.snapshot_id='different-token';},'SNAPSHOT_TOKEN_MISMATCH'],
      [f=>{f.stock_snapshot_id=null;},'MISSING_STOCK_SNAPSHOT_TOKEN'],
      [f=>{f.scope.revision=-1;},'INVALID_SCOPE'],
      [f=>{f.scope.revision=' ';},'INVALID_SCOPE'],
      [f=>{f.stock_projection.selected.tag=BT;},'STOCK_SELECTION_MISMATCH'],
      [f=>{f.stock_projection.selected.member={...f.stock_projection.selected.member};},'STOCK_SELECTED_MEMBER_MISMATCH']
    ];
    for(const [edit,reason] of edits){const f=fixture();edit(f);expectHold(f,reason);}
    const f=fixture();f.scope.zone_id=AT;f.zone_mappings.find(x=>x.zone_id===ZA).zone_id=AT;
    const valid=alias(f);
    assert.equal(valid.scope.zone_id,AT); // only because explicitly declared.
    assert.equal(valid.scope.snapshot_id,TOKEN);
    assert.deepEqual(valid.member_aliases.map(a=>a.entity_id),aRows(f).map(m=>m.id));
    console.log('20 selected direct metadata/label/token/scope denials; same string valid only explicit relation');
  });

  test('persisted prior alias vs declared canonical fallback, native rename continuity and collisions',()=>{
    const f=fixture(),first=alias(f);
    assert.equal(memberId(first,entity.shared),persistedMember);
    assert.equal(memberId(first,entity.lux),canon('lux'));
    const renamed='media_player.qa_renamed_portable';
    native(f,entity.shared).entity_id=renamed;
    aRows(f).find(r=>r.id===entity.shared).id=renamed;
    f.stock_projection.zones[0].members[0].id=renamed;
    const next=alias(f),p=common(next);
    assert.equal(memberId(next,renamed),persistedMember);
    assert.equal(p.zone.members.find(m=>m.id===persistedMember).state,'playing');
    const stale=fixture();native(stale,entity.shared).entity_id=renamed;
    expectHold(stale,'NATIVE_ROW_MISSING');

    const allPersisted=fixture();
    const aliases=[...allPersisted.alias_policy.persisted];
    for(const key of ['motion','group','light','lux'])aliases.push({registry_id:registryId[key],member_id:'qa-old-'+key});
    allPersisted.alias_policy={fallback:null,persisted:aliases};
    const retained=alias(allPersisted);
    assert.deepEqual(retained.member_aliases.map(a=>a.member_id),['qa-old-motion','qa-old-group','qa-old-light','qa-old-lux',persistedMember]);

    const edits=[
      [g=>{g.alias_policy.fallback=null;},'MEMBER_ALIAS_NOT_DECLARED'],
      [g=>{g.alias_policy.fallback='not-agreed';},'UNDECLARED_ALIAS_CONVENTION'],
      [g=>{g.alias_policy.persisted[0].member_id=canon('motion');},'PERSISTED_MEMBER_ID_COLLISION'],
      [g=>{g.alias_policy.persisted.push({registry_id:registryId.extra,member_id:canon('shared')});},'PERSISTED_MEMBER_ID_COLLISION'],
      [g=>{g.alias_policy.persisted.push({registry_id:registryId.extra,member_id:persistedMember});},'DUPLICATE_PERSISTED_MEMBER_ID'],
      [g=>{g.alias_policy.persisted.push({registry_id:registryId.shared,member_id:'another-explicit'});},'DUPLICATE_PERSISTED_MEMBER_ID']
    ];
    for(const [edit,reason] of edits){const g=fixture();edit(g);expectHold(g,reason);}
    console.log('persisted exact rename continuity, explicit no-fallback all prior IDs, 7 hold contrasts');
  });

  test('no existing roster expansion or fabricated role projection even with many same-label native rows',()=>{
    const f=fixture();
    for(let i=0;i<20;i++)f.registry.entities.push(row('sensor.qa_extra_'+i,(1000+i).toString(16).padStart(32,'0'),[AT,BT]));
    const out=alias(f),p=common(out);
    assert.equal(out.member_aliases.length,5);
    assert.equal(p.zone.memberships.length,5);
    assert.equal(p.zone.presence.status,'absent');
    assert.equal(out.module_ids,undefined);
    assert.equal(out.assignments,undefined);
    assert.ok(p.zone.references.length===0&&p.zone.modules.length===0);
    const e=fixture();
    e.stock_projection.zones[1].members=[];delete e.stock_projection.selected.member;
    const empty=alias(e),q=common(empty);
    assert.deepEqual(empty.member_aliases,[]);assert.deepEqual(empty.registry_member_links,[]);
    assert.deepEqual(q.zone.memberships,[]);assert.equal(q.zone.presence.status,'absent');
  });

  test('identity assembly does not read or normalize supplied State; actual StockHost owns independent rejection',()=>{
    const f=fixture(),original=aRows(f)[0];
    original.state=42;original.numeric='unqualified numeric';
    const out=alias(f);
    assert.strictEqual(out.registry_member_links[0].stock_member,original);
    assert.equal(original.state,42);assert.equal(original.numeric,'unqualified numeric');
    const p=prepareStockZoneHostInput({stock_projection:out.stock_projection,scope:out.scope,
      member_aliases:out.member_aliases,module_ids:[],assignments:[]});
    assert.equal(p.status,'hold');assert.equal(p.reason,'INVALID_STOCK_REPORT');
    assert.strictEqual(out.stock_projection.selected.member,f.stock_projection.selected.member);
    assert.equal(Object.isFrozen(f.stock_projection.selected.member),false);
    assert.equal(Object.isFrozen(f.registry.entities[0]),false);
    assert.ok(Object.isFrozen(out.member_aliases)&&Object.isFrozen(out.registry_member_links));
  });
}
