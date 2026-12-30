import test from 'node:test';
import assert from 'node:assert/strict';

/* Fictional ordinary Stock result shape, not a call to or reconstruction of
 * any mixed Stock implementation. Only declared common read values below. */
export function registerStockHostInputTests(prepareStockZoneHostInput,projectNativeZoneSnapshot,projectZoneRoleReferences){
  const A='binary_sensor.example_zone_anchor_a',B='binary_sensor.example_zone_anchor_b';
  const AT='example-zone-tag-a',BT='example-zone-tag-b';
  const scope={anchor:A,tag:AT,zone_id:'explicit-domain-zone-a',revision:'explicit-zone-revision',
    snapshot_id:'explicit-observation-snapshot'};
  const names={
    motion:'binary_sensor.example_motion',presence:'binary_sensor.example_group_presence',light:'light.example_group',
    lux:'sensor.example_lux',unknown:'sensor.example_unknown',unavailable:'sensor.example_unavailable',
    missing:'sensor.example_missing',nullState:'sensor.example_null',portable:'media_player.example_portable',
    underflow:'sensor.example_small'
  };
  const ids={
    motion:'stable-motion-member',presence:'stable-group-report-member',light:'stable-group-light-member',
    lux:'stable-lux-member',unknown:'stable-unknown-member',unavailable:'stable-unavailable-member',
    missing:'stable-missing-member',nullState:'stable-null-member',portable:'stable-portable-member',
    underflow:'stable-small-member'
  };
  function row(key,reported){
    return {id:names[key],name:'Fiktives Mitglied '+key,motionEligible:false,passiveDevice:{description:'opaque fixture'},
      ...reported};
  }
  function fixture(){
    const members=[
      row('motion',{state:'on',motionEligible:true}),
      row('presence',{state:'off'}),
      row('light',{state:'on',brightnessPct:0,source_id:'unqualified-extra',reported_at:'unqualified-extra'}),
      row('lux',{state:'0',numeric:0,unit:'lx'}),
      row('unknown',{state:'unknown',numeric:0,brightnessPct:0,unit:'°C'}),
      row('unavailable',{state:'unavailable',numeric:0,unit:'°C'}),
      row('missing',{numeric:0,unit:'lx'}),
      row('nullState',{state:null,numeric:0,unit:'lx'}),
      row('portable',{state:'playing'}),
      row('underflow',{state:'1e-9999',numeric:0,unit:'lx'})
    ];
    const a={id:A,tag:AT,name:'Beispielzone mit gleichem Namen',visual_id:'visual-a',
      presence:'on',members};
    const b={id:B,tag:BT,name:a.name,visual_id:'visual-b',presence:'off',
      members:[row('portable',{})]};
    const stock_projection={status:'current',zones:[b,a],selected:{anchor:A,tag:AT,member:members[2],visual_id:'visual-a'}};
    const member_aliases=Object.keys(names).map(key=>({member_id:ids[key],entity_id:names[key],basis:['direct']}));
    const module_ids=['explicit-lighting-module','explicit-overview-module'];
    const assignments=[
      {module_id:null,role:'presence',reference_id:'explicit-main-presence-group',member_ids:[ids.motion],report_member_id:ids.presence},
      {module_id:module_ids[0],role:'light',reference_id:'explicit-selected-light',member_ids:[ids.light],report_member_id:ids.light},
      {module_id:module_ids[0],role:'lux',reference_id:'explicit-selected-lux',member_ids:[ids.lux],report_member_id:ids.lux}
    ];
    return {stock_projection,scope:{...scope},member_aliases,module_ids,assignments};
  }
  function project(input=fixture()){
    const out=prepareStockZoneHostInput(input);
    assert.equal(out.status,'prepared');
    const zone=projectNativeZoneSnapshot(out.definition,out.snapshot);
    return {out,zone};
  }
  function expectHold(input,reason){
    const out=prepareStockZoneHostInput(input);
    assert.deepEqual(out,{schema:'pilotsuite.passive-stock-zone-input/1',status:'hold',reason,
      scope:null,definition:null,snapshot:null,stock_zone:null,stock_member_links:[]});
    assert.ok(Object.isFrozen(out));
  }
  const obs=(p,key)=>p.zone.members.find(m=>m.id===ids[key]);
  const nativeRecord=(p,key)=>p.out.snapshot.records.find(r=>r.entity.entity_id===names[key]);
  const light=(p)=>p.zone.modules.find(m=>m.module_id==='explicit-lighting-module').roles.light;
  const lux=(p)=>p.zone.modules.find(m=>m.module_id==='explicit-lighting-module').roles.lux;
  const byId=(a,b)=>a<b?-1:a>b?1:0;

  test('actual Host consumes exactly one prepared explicitly matched Stock zone and stable native aliases',()=>{
    const f=fixture(),p=project(f),out=p.out;
    assert.equal(out.schema,'pilotsuite.passive-stock-zone-input/1');
    assert.deepEqual(out.scope,scope);
    assert.equal(out.definition.zone_id,scope.zone_id);
    assert.notEqual(out.definition.zone_id,A);
    assert.equal(out.definition.revision,scope.revision);
    assert.equal(out.snapshot.snapshot_id,scope.snapshot_id);
    assert.strictEqual(out.stock_zone,f.stock_projection.zones[1]);
    assert.deepEqual(out.definition.memberships,f.member_aliases);
    assert.deepEqual(out.definition.module_ids,f.module_ids);
    assert.deepEqual(out.definition.assignments,f.assignments);
    assert.deepEqual(p.zone.memberships.map(m=>m.id),Object.values(ids).sort(byId));
    assert.ok(p.zone.memberships.every(m=>m.basis.length===1&&m.basis[0]==='direct'));
    assert.equal(p.zone.zone_id,scope.zone_id);
    assert.equal(p.zone.revision,scope.revision);
    assert.equal(p.zone.snapshot_id,scope.snapshot_id);
  });

  test('original Stock member references remain available for the existing formatter without a new formatting path',()=>{
    const f=fixture(),{out,zone}=project(f),seen=[];
    const existingFormatter=stockRow=>{seen.push(stockRow);return stockRow.name;}; // a fixture spy, not product text.
    for(const link of out.stock_member_links){
      const original=f.stock_projection.zones[1].members.find(m=>m.id===link.entity_id);
      assert.strictEqual(link.stock_member,original);
      assert.equal(link.entity_id,original.id);
      assert.equal(link.member_id,f.member_aliases.find(m=>m.entity_id===original.id).member_id);
    }
    const l=out.stock_member_links.find(r=>r.member_id===ids.light);
    assert.strictEqual(l.stock_member,f.stock_projection.selected.member);
    assert.equal(seen.length,0);
    assert.equal(existingFormatter(l.stock_member),f.stock_projection.selected.member.name);
    assert.strictEqual(seen[0],f.stock_projection.selected.member);
    assert.equal(zone.members.find(m=>m.id===ids.light).state,'on');
    // No original Stock descriptive or extra device fields copied into native reports.
    for(const record of out.snapshot.records){
      assert.ok(Object.keys(record.entity).every(k=>['entity_id','state','attributes'].includes(k)));
      assert.ok(Object.keys(record).every(k=>['snapshot_id','entity','numeric','brightnessPct'].includes(k)));
    }
  });

  test('only already supplied State/number/unit/brightness flow through actual W02; source and time remain absent',()=>{
    const p=project(),n=nativeRecord(p,'light');
    assert.equal(n.entity.state,'on');
    assert.ok(Object.is(n.brightnessPct,+0));
    assert.equal(Object.hasOwn(n,'reported_at'),false);
    assert.equal(Object.hasOwn(n,'source_id'),false);
    assert.equal(obs(p,'light').source_id,null);
    assert.equal(obs(p,'light').reported_at,null);
    assert.equal(obs(p,'light').state,'on');
    assert.ok(Object.is(obs(p,'light').brightnessPct,+0));
    assert.equal(obs(p,'lux').state,'0');
    assert.equal(obs(p,'lux').numeric,0);
    assert.equal(obs(p,'lux').unit,'lx');
    assert.equal(lux(p).status,'known');
    assert.equal(lux(p).report_member_id,ids.lux);
    assert.ok(p.zone.members.every(m=>m.source_id===null&&m.reported_at===null));
  });

  test('missing State, explicit null, unknown/unavailable and false zero stay distinct',()=>{
    const p=project();
    assert.equal(nativeRecord(p,'missing'),undefined);
    assert.equal(obs(p,'missing'),undefined);
    assert.ok(p.zone.memberships.some(m=>m.id===ids.missing));
    assert.equal(obs(p,'nullState').state,null);
    assert.equal(obs(p,'nullState').numeric,null);
    assert.equal(obs(p,'unknown').state,'unknown');
    assert.equal(obs(p,'unknown').numeric,null);
    assert.equal(obs(p,'unknown').brightnessPct,null);
    assert.equal(obs(p,'unavailable').state,'unavailable');
    assert.equal(obs(p,'unavailable').numeric,null);
    assert.equal(nativeRecord(p,'underflow').numeric,0);
    assert.equal(obs(p,'underflow').state,'1e-9999');
    assert.equal(obs(p,'underflow').numeric,null);
  });

  test('explicit group report is distinct from motion source and existing Stock presence badge',()=>{
    const f=fixture(),p=project(f),r=p.zone.references.find(r=>r.reference_id==='explicit-main-presence-group');
    assert.deepEqual(r.member_ids,[ids.motion]);
    assert.equal(r.report_member_id,ids.presence);
    assert.equal(p.zone.presence.status,'known');
    assert.equal(p.zone.presence.report_member_id,ids.presence);
    assert.equal(obs(p,'motion').state,'on');
    assert.equal(obs(p,'presence').state,'off');
    assert.equal(f.stock_projection.zones[1].presence,'on');
    assert.equal(light(p).reference_id,'explicit-selected-light');
    assert.equal(p.zone.modules.find(m=>m.module_id==='explicit-overview-module').roles.light.status,'absent');
  });

  test('no explicit roles declared: existing visible Stock labels, motion flag and group State do not choose roles',()=>{
    const f=fixture();f.assignments=[];
    const p=project(f);
    assert.deepEqual(p.zone.references,[]);
    assert.equal(p.zone.presence.status,'absent');
    assert.equal(light(p).status,'absent');
    assert.equal(lux(p).status,'absent');
    assert.equal(obs(p,'presence').state,'off');
    assert.equal(obs(p,'motion').state,'on');
  });

  test('two explicit candidate references remain ambiguous rather than choosing a pleasing State',()=>{
    const f=fixture();
    f.assignments.push({module_id:f.module_ids[0],role:'lux',reference_id:'another-explicit-candidate',
      member_ids:[ids.unknown],report_member_id:ids.unknown});
    const p=project(f),r=lux(p);
    assert.equal(r.status,'ambiguous');
    assert.equal(r.reference_id,null);
    assert.equal(r.report_member_id,null);
    assert.deepEqual(r.reference_ids,['another-explicit-candidate','explicit-selected-lux']);
  });

  test('same physical entity separately declared in another direct zone never borrows first zone report',()=>{
    const f=fixture(),first=project(f);
    const b=f.stock_projection.zones[0];
    f.stock_projection.selected={anchor:B,tag:BT,member:b.members[0]};
    f.scope={anchor:B,tag:BT,zone_id:'explicit-domain-zone-b',revision:4,snapshot_id:'separate-explicit-observation-snapshot'};
    f.member_aliases=[{member_id:ids.portable,entity_id:names.portable,basis:['direct']}];
    f.module_ids=[];f.assignments=[];
    const second=project(f);
    assert.strictEqual(second.out.stock_zone,b);
    assert.equal(second.zone.revision,4);
    assert.equal(second.zone.memberships.length,1);
    assert.equal(second.zone.memberships[0].id,first.zone.memberships.find(m=>m.id===ids.portable).id);
    assert.equal(obs(first,'portable').state,'playing');
    assert.equal(obs(second,'portable'),undefined);
    assert.deepEqual(second.zone.members,[]);
    assert.equal(second.out.snapshot.records.length,0);
  });

  test('actual Host result equals independently declared W02 normalized facts without inventing scope or time',()=>{
    const p=project();
    // Independently written normalized literals, not the adapter's own
    // State conversion algorithm. Existing W02 does the projection.
    const normalized=[
      ['motion','on',null,null,null],['presence','off',null,null,null],
      ['light','on',null,null,0],['lux','0',0,'lx',null],
      ['unknown','unknown',null,'°C',null],['unavailable','unavailable',null,'°C',null],
      ['nullState',null,null,'lx',null],['portable','playing',null,null,null],['underflow','1e-9999',null,'lx',null]
    ].map(([key,state,numeric,unit,brightnessPct])=>({
      id:ids[key],snapshot_id:scope.snapshot_id,state,numeric,unit,brightnessPct
    }));
    const f=fixture(),direct=projectZoneRoleReferences({
      zone_id:scope.zone_id,revision:scope.revision,snapshot_id:scope.snapshot_id,
      memberships:f.member_aliases.map(a=>({id:a.member_id,basis:a.basis})),members:normalized,
      modules:f.module_ids.map(module_id=>({zone_id:scope.zone_id,revision:scope.revision,module_id})),
      assignments:f.assignments.map(a=>({zone_id:scope.zone_id,revision:scope.revision,...a}))
    });
    assert.deepEqual(p.zone,direct);
  });

  test('empty current selected roster explicitly declared empty stays empty, no fictional member',()=>{
    const f=fixture();f.stock_projection.zones[1].members=[];delete f.stock_projection.selected.member;
    f.member_aliases=[];f.module_ids=[];f.assignments=[];
    const p=project(f);
    assert.deepEqual(p.out.stock_member_links,[]);
    assert.deepEqual(p.out.snapshot.records,[]);
    assert.deepEqual(p.zone.memberships,[]);
    assert.equal(p.zone.presence.status,'absent');
  });

  test('not current, missing selection, foreign anchor/tag or duplicate native zone holds without partial data',()=>{
    const tests=[
      [f=>f.stock_projection.status='stale','STOCK_NOT_CURRENT'],
      [f=>f.stock_projection.selected=null,'NO_CURRENT_SELECTION'],
      [f=>f.stock_projection.selected.anchor=B,'STOCK_SELECTION_SCOPE_MISMATCH'],
      [f=>f.stock_projection.selected.tag=BT,'STOCK_SELECTION_SCOPE_MISMATCH'],
      [f=>f.stock_projection.zones.pop(),'STOCK_ZONE_SCOPE_NOT_UNIQUE'],
      [f=>f.stock_projection.zones.push(f.stock_projection.zones[1]),'STOCK_ZONE_SCOPE_NOT_UNIQUE'],
      [f=>f.stock_projection.zones[1].tag='different-tag','STOCK_ZONE_SCOPE_NOT_UNIQUE'],
      [f=>f.stock_projection.selected.member={...f.stock_projection.selected.member},'STOCK_SELECTED_MEMBER_MISMATCH'],
      [f=>f.stock_projection.selected.member=f.stock_projection.zones[0].members[0],'STOCK_SELECTED_MEMBER_MISMATCH'],
      [f=>delete f.scope.revision,'INVALID_EXPLICIT_SCOPE'],
      [f=>f.scope.snapshot_id='','INVALID_EXPLICIT_SCOPE'],
      [f=>f.scope.zone_id=null,'INVALID_EXPLICIT_SCOPE']
    ];
    for(const [edit,reason] of tests){const f=fixture();edit(f);expectHold(f,reason);}
  });

  test('explicit aliases cover exactly the current direct roster; no broadening or substitution',()=>{
    const tests=[
      [f=>f.member_aliases.pop(),'MEMBER_ALIAS_COVERAGE_INCOMPLETE'],
      [f=>f.member_aliases.push(f.member_aliases[0]),'MEMBER_ALIAS_NOT_UNIQUE_OR_LOCAL'],
      [f=>f.member_aliases[0].entity_id='binary_sensor.example_foreign','MEMBER_ALIAS_NOT_UNIQUE_OR_LOCAL'],
      [f=>f.member_aliases[1].member_id=f.member_aliases[0].member_id,'MEMBER_ALIAS_NOT_UNIQUE_OR_LOCAL'],
      [f=>f.member_aliases[1].entity_id=f.member_aliases[0].entity_id,'MEMBER_ALIAS_NOT_UNIQUE_OR_LOCAL'],
      [f=>f.member_aliases[0].basis=['effective'],'INVALID_EXPLICIT_MEMBERSHIP_BASIS'],
      [f=>f.member_aliases[0].basis=['direct','effective'],'INVALID_EXPLICIT_MEMBERSHIP_BASIS'],
      [f=>f.member_aliases[0].basis=[],'INVALID_EXPLICIT_MEMBERSHIP_BASIS'],
      [f=>f.stock_projection.zones[1].members.push(f.stock_projection.zones[1].members[0]),'DUPLICATE_STOCK_MEMBER']
    ];
    for(const [edit,reason] of tests){const f=fixture();edit(f);expectHold(f,reason);}
  });

  test('unknown, contradictory or foreign supplied module/reference declaration holds instead of generating a new role',()=>{
    const tests=[
      [f=>delete f.assignments,'INVALID_CALLER_INPUT'],
      [f=>f.module_ids.push(f.module_ids[0]),'INVALID_EXPLICIT_MODULES'],
      [f=>f.assignments[0].module_id=f.module_ids[0],'INVALID_EXPLICIT_ASSIGNMENT'],
      [f=>f.assignments[1].role='temperature','INVALID_EXPLICIT_ASSIGNMENT'],
      [f=>f.assignments[1].module_id='foreign-module','INVALID_EXPLICIT_ASSIGNMENT'],
      [f=>f.assignments[0].report_member_id='foreign-member','ASSIGNMENT_MEMBER_NOT_LOCAL'],
      [f=>f.assignments[0].member_ids.push('foreign-member'),'ASSIGNMENT_MEMBER_NOT_LOCAL'],
      [f=>f.assignments.push(f.assignments[1]),'DUPLICATE_EXPLICIT_ASSIGNMENT'],
      [f=>f.assignments.push({module_id:f.module_ids[1],role:'light',
        reference_id:f.assignments[1].reference_id,member_ids:[ids.motion],report_member_id:ids.motion}),
        'CONFLICTING_EXPLICIT_REFERENCE']
    ];
    for(const [edit,reason] of tests){const f=fixture();edit(f);expectHold(f,reason);}
  });

  test('bad explicit stock field types hold; a missing field is never inferred',()=>{
    const f=fixture();
    f.stock_projection.zones[1].members[0].state=1;
    expectHold(f,'INVALID_STOCK_REPORT');
    const g=fixture();g.stock_projection.zones[1].members[2].numeric='0';
    expectHold(g,'INVALID_STOCK_REPORT');
    const h=fixture();h.stock_projection.zones[1].members[2].brightnessPct=Infinity;
    expectHold(h,'INVALID_STOCK_REPORT');
    const noState=fixture();delete noState.stock_projection.zones[1].members[0].state;
    const p=project(noState);
    assert.equal(obs(p,'motion'),undefined);
    assert.equal(p.zone.presence.status,'known'); // predeclared distinct group report remains supplied.
    assert.equal(p.zone.presence.report_member_id,ids.presence);
  });

  test('prepared containers are new; original input member objects and selection unchanged',()=>{
    const f=fixture(),before=structuredClone(f),p=project(f);
    assert.deepEqual(f,before);
    assert.equal(Object.isFrozen(f.stock_projection.zones[1]),false);
    assert.equal(Object.isFrozen(f.stock_projection.selected.member),false);
    assert.ok(Object.isFrozen(p.out)&&Object.isFrozen(p.out.definition)&&Object.isFrozen(p.out.snapshot));
    assert.strictEqual(p.out.stock_zone,f.stock_projection.zones[1]);
    assert.strictEqual(p.out.stock_member_links.find(l=>l.member_id===ids.light).stock_member,
      f.stock_projection.selected.member);
    assert.equal(p.out.definition.memberships===f.member_aliases,false);
  });
}
