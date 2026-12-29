import test from 'node:test';
import assert from 'node:assert/strict';

/* Fictional native metadata and already supplied native-like State values.
 * Positive cases use the actual independently reviewed HostV1/W02v2 sources.
 * No acquisition, original-view opening, controls, or household data. */
export function registerZoneDeviceInventoryTests(projectNativeZoneSnapshot,projectZoneRoleReferences,projectZoneDeviceInventory){
  const A='zone-example-a',B='zone-example-b',SNAP='snapshot-device-example';
  const P='presence-source-example',G='presence-report-example',L='light-member-a',L2='light-member-b';
  const C='climate-member',T='temperature-member',M='portable-media-member',X='lux-member';
  const U='uncategorized-member',N='no-report-member';
  const entityIds={
    [P]:'binary_sensor.presence_example',[G]:'binary_sensor.group_example',
    [L]:'light.example_a',[L2]:'light.example_b',[C]:'climate.example',[T]:'sensor.temperature_example',
    [M]:'media_player.portable_example',[X]:'sensor.lux_example',[U]:'light.unclassified_example',
    [N]:'sensor.no_report_example'
  };
  const idSort=(a,b)=>a<b?-1:a>b?1:0;
  const scope=(zone_id=A,revision=7,snapshot_id=SNAP)=>({zone_id,revision,snapshot_id});
  const nativeAlias=(member_id,basis=['direct'])=>({member_id,entity_id:entityIds[member_id],basis});
  function reading(member,state,options={}){
    const {unit,...extra}=options;
    const entity={entity_id:entityIds[member],state};
    if(unit!==undefined)entity.attributes={unit_of_measurement:unit};
    return {snapshot_id:SNAP,entity,source_id:'fictive-source-'+member,reported_at:'2030-01-03T08:30:00Z',...extra};
  }
  function details(member,options={}){
    return {snapshot_id:SNAP,member_id:member,entity_id:entityIds[member],
      device_id:null,device_label:null,domain:null,device_class:null,label:null,aliases:[],original_target:null,...options};
  }
  function fixture(){
    const s=scope();
    const definition={zone_id:s.zone_id,revision:s.revision,
      memberships:[nativeAlias(M,['effective','direct']),nativeAlias(L2),nativeAlias(C),nativeAlias(P),
        nativeAlias(G,['effective']),nativeAlias(X),nativeAlias(N,['effective']),nativeAlias(L),nativeAlias(U,[]),
        nativeAlias(T,['effective'])],
      module_ids:['reading','lighting'],assignments:[
        {module_id:null,role:'presence',reference_id:'presence-group',member_ids:[P],report_member_id:G},
        {module_id:'lighting',role:'light',reference_id:'lighting-ref',member_ids:[L],report_member_id:L},
        {module_id:'lighting',role:'lux',reference_id:'lux-ref',member_ids:[X],report_member_id:X},
        {module_id:'reading',role:'light',reference_id:'possible-light-a',member_ids:[L],report_member_id:L},
        {module_id:'reading',role:'light',reference_id:'possible-light-b',member_ids:[L2],report_member_id:L2}
      ]};
    const snapshot={snapshot_id:SNAP,records:[
      reading(P,'off'),reading(G,'on'),reading(L,'on',{brightnessPct:0}),reading(L2,'off',{brightnessPct:-0}),
      reading(C,'21.5',{numeric:21.5,unit:'°C'}),reading(T,'-0.00',{numeric:-0,unit:'°C'}),
      reading(M,'playing'),reading(X,'0',{numeric:0,unit:'lx'}),reading(U,'unknown',{brightnessPct:0})
    ]};
    const entity_metadata=[
      details(M,{device_id:'portable-device',device_label:'Tragbarer Lautsprecher',domain:'media_player',
        device_class:'speaker',label:'Tragbarer Player',aliases:[' Vorheriger Name ']}),
      details(G,{domain:'binary_sensor',device_class:'presence'}),
      details(P,{domain:'binary_sensor',device_class:'motion'}),
      details(L2,{device_id:'light-device-b',device_label:'Leuchte',domain:'light',label:'Gleicher Name'}),
      details(L,{device_id:'light-device-a',device_label:'Leuchte',domain:'light',label:'Gleicher Name',
        original_target:'native-original:light/example-a'}),
      details(C,{device_id:'climate-device',device_label:'Thermostat',domain:'climate',
        label:'Thermostat',original_target:'opaque:existing native original target'}),
      details(T,{device_id:'climate-device',domain:'sensor',device_class:'temperature',label:'Temperatur'}),
      details(X,{domain:'sensor',device_class:'illuminance',label:'Helligkeit'}),
      // A misleading entity prefix/label is not category metadata.
      details(U,{domain:null,device_class:null,label:'Leuchte?'}),
    ];
    return {s,definition,snapshot,entity_metadata};
  }
  function input(f=fixture()){
    return {scope:f.s,zone_projection:projectNativeZoneSnapshot(f.definition,f.snapshot),
      membership_aliases:f.definition.memberships,entity_metadata:f.entity_metadata};
  }
  const get=(out,member)=>out.rows.find(row=>row.member_id===member);
  const role=(out,module_id,name)=>out.role_groups.find(group=>group.module_id===module_id&&group.role===name);
  const device=(out,device_id)=>out.device_groups.find(group=>group.device_id===device_id);
  const category=(out,domain,device_class)=>out.domain_groups.find(group=>group.domain===domain)
    ?.classes.find(group=>group.device_class===device_class);
  function project(f=fixture()){return projectZoneDeviceInventory(input(f));}
  function deepFreeze(value){
    if(value&&typeof value==='object'&&!Object.isFrozen(value)){
      for(const child of Object.values(value))deepFreeze(child);
      Object.freeze(value);
    }
    return value;
  }

  test('actual Host supplies the exact W02 member report and membership objects once',()=>{
    const f=fixture(),i=input(f),out=projectZoneDeviceInventory(i),p=i.zone_projection;
    assert.equal(out.schema,'pilotsuite.passive-zone-device-inventory/1');
    assert.deepEqual(out.scope,f.s);
    assert.deepEqual(out.rows.map(r=>r.member_id),Object.keys(entityIds).sort(idSort));
    for(const row of out.rows){
      assert.equal(row.entity_id,entityIds[row.member_id]);
      assert.strictEqual(row.membership,p.memberships.find(m=>m.id===row.member_id));
      assert.strictEqual(row.report,p.members.find(m=>m.id===row.member_id)??null);
      assert.equal(row.native?.entity_id??null,row.member_id===N?null:entityIds[row.member_id]);
    }
    assert.equal(out.rows.length,10);
    assert.equal(new Set(out.rows.map(row=>row.entity_id)).size,10);
  });

  test('same explicit basis and actual reports from Host match independently constructed W02 fixture',()=>{
    const f=fixture(),i=input(f);
    // Construct an explicit, independently declared normalized input. State
    // values below are fixture literals, not inferred from entity metadata.
    const normalized=[
      [P,'off',null,null,null],[G,'on',null,null,null],[L,'on',null,null,0],[L2,'off',null,null,-0],
      [C,'21.5',21.5,'°C',null],[T,'-0.00',-0,'°C',null],[M,'playing',null,null,null],
      [X,'0',0,'lx',null],[U,'unknown',null,null,null]
    ].map(([id,state,numeric,unit,brightnessPct])=>({
      id,snapshot_id:SNAP,state,numeric,unit,brightnessPct,
      source_id:'fictive-source-'+id,reported_at:'2030-01-03T08:30:00Z'
    }));
    const direct=projectZoneRoleReferences({...f.s,
      memberships:f.definition.memberships.map(m=>({id:m.member_id,basis:m.basis})),
      members:normalized,modules:f.definition.module_ids.map(module_id=>({
        zone_id:A,revision:7,module_id})),assignments:f.definition.assignments.map(a=>({
        zone_id:A,revision:7,...a}))});
    assert.deepEqual(i.zone_projection,direct);
    assert.deepEqual(projectZoneDeviceInventory(i),projectZoneDeviceInventory({...i,zone_projection:direct}));
  });

  test('supplied literal original target, labels, aliases and exact IDs never replace one another',()=>{
    const out=project();
    assert.equal(get(out,L).native.label,get(out,L2).native.label);
    assert.notEqual(get(out,L).entity_id,get(out,L2).entity_id);
    assert.equal(get(out,L).native.original_target,'native-original:light/example-a');
    assert.equal(get(out,C).native.original_target,'opaque:existing native original target');
    assert.equal(get(out,L2).native.original_target,null);
    assert.deepEqual(get(out,M).native.aliases,[' Vorheriger Name ']);
    assert.equal(get(out,M).native.label,'Tragbarer Player');
    assert.equal(get(out,G).native.label,null);
    assert.equal(get(out,N).native,null);
  });

  test('domain and device class indexes use only explicitly supplied metadata and keep unknown separate',()=>{
    const out=project();
    assert.deepEqual(category(out,'light',null).member_ids,[L,L2]);
    assert.deepEqual(category(out,'climate',null).member_ids,[C]);
    assert.deepEqual(category(out,'media_player','speaker').member_ids,[M]);
    assert.deepEqual(category(out,'sensor','illuminance').member_ids,[X]);
    assert.deepEqual(category(out,'sensor','temperature').member_ids,[T]);
    assert.deepEqual(category(out,null,null).member_ids,[N,U].sort(idSort));
    assert.equal(get(out,U).entity_id,'light.unclassified_example');
    assert.equal(get(out,U).native.domain,null);
    assert.deepEqual(out.domain_groups.flatMap(g=>g.classes.flatMap(c=>c.member_ids)).sort(idSort),
      out.rows.map(row=>row.member_id));
  });

  test('device groups retain one explicit native device ID and never merge same descriptive names',()=>{
    const out=project();
    assert.deepEqual(device(out,'climate-device'),{device_id:'climate-device',label:'Thermostat',member_ids:[C,T]});
    assert.equal(get(out,T).native.device_label,null);
    assert.deepEqual(device(out,'light-device-a').member_ids,[L]);
    assert.deepEqual(device(out,'light-device-b').member_ids,[L2]);
    assert.equal(device(out,'light-device-a').label,device(out,'light-device-b').label);
    assert.deepEqual(device(out,'portable-device').member_ids,[M]);
    assert.deepEqual(out.unassigned_device_member_ids,[G,P,X,N,U].sort(idSort));
  });

  test('existing W02 roles retain shared presence once, exact report vs source and ambiguous references',()=>{
    const i=input(),out=projectZoneDeviceInventory(i),p=i.zone_projection;
    const main=role(out,null,'presence');
    assert.equal(out.role_groups.filter(g=>g.role==='presence').length,1);
    assert.strictEqual(main.binding,p.presence);
    assert.strictEqual(main.references[0],p.references.find(r=>r.reference_id==='presence-group'));
    assert.deepEqual(main.references[0].member_ids,[P]);
    assert.equal(main.references[0].report_member_id,G);
    assert.deepEqual(main.member_ids,[G,P].sort(idSort));
    const readingGroup=role(out,'reading','light');
    assert.equal(readingGroup.binding.status,'ambiguous');
    assert.equal(readingGroup.binding.reference_id,null);
    assert.deepEqual(readingGroup.member_ids,[L,L2]);
    assert.deepEqual(readingGroup.references.map(r=>r.reference_id),['possible-light-a','possible-light-b']);
    assert.equal(role(out,'reading','lux').binding.status,'absent');
    assert.equal(role(out,'lighting','lux').binding.status,'known');
    assert.strictEqual(role(out,'lighting','light').binding,p.modules.find(m=>m.module_id==='lighting').roles.light);
    assert.deepEqual(out.unassigned_role_member_ids,[C,M,N,T,U].sort(idSort));
  });

  test('real normalized zero, signed zero, brightness, units and unknown values stay unchanged',()=>{
    const out=project();
    assert.equal(get(out,L).report.state,'on');
    assert.ok(Object.is(get(out,L).report.brightnessPct,+0));
    assert.equal(get(out,L2).report.state,'off');
    assert.ok(Object.is(get(out,L2).report.brightnessPct,-0));
    assert.ok(Object.is(get(out,T).report.numeric,-0));
    assert.equal(get(out,T).report.state,'-0.00');
    assert.equal(get(out,T).report.unit,'°C');
    assert.equal(get(out,C).report.numeric,21.5);
    assert.equal(get(out,X).report.numeric,0);
    assert.equal(get(out,X).report.unit,'lx');
    assert.equal(get(out,U).report.state,'unknown');
    assert.equal(get(out,U).report.brightnessPct,null);
    assert.equal(get(out,U).report_status,'unknown');
    assert.equal(get(out,N).report,null);
    assert.equal(get(out,N).report_status,'not_supplied');
  });

  test('already supplied null, unknown, unavailable and false-zero normalization stay distinct from missing',()=>{
    for(const [state,expected] of [[null,'unknown'],['','unknown'],['unknown','unknown'],
      ['unavailable','unavailable'],['0','supplied'],['1e-9999','supplied']]){
      const f=fixture();
      f.snapshot.records=f.snapshot.records.filter(r=>r.entity.entity_id!==entityIds[X]);
      f.snapshot.records.push(reading(X,state,{numeric:0,unit:'lx'}));
      const out=project(f),row=get(out,X);
      assert.equal(row.report_status,expected);
      assert.equal(row.report.state,state);
      assert.equal(row.report.numeric,state==='0'?0:null);
      assert.equal(row.report.unit,'lx');
      assert.equal(role(out,'lighting','lux').binding.status,state==='0'?'known':'unavailable');
      assert.equal(get(out,N).report_status,'not_supplied');
    }
  });

  test('same portable member and entity in two zones preserve distinct explicit local basis and report',()=>{
    const a=project(),s=scope(B,'7');
    const f={s,definition:{zone_id:B,revision:'7',
      memberships:[nativeAlias(M,['effective']),nativeAlias(N,[])],module_ids:['overview'],assignments:[]},
      snapshot:{snapshot_id:SNAP,records:[]},entity_metadata:[details(M,{device_id:'portable-device',
        domain:'media_player',device_class:'speaker',label:'Tragbarer Player'})]};
    const b=project(f);
    assert.equal(get(a,M).entity_id,get(b,M).entity_id);
    assert.equal(get(a,M).member_id,get(b,M).member_id);
    assert.deepEqual(get(a,M).membership.basis,['direct','effective']);
    assert.deepEqual(get(b,M).membership.basis,['effective']);
    assert.equal(get(a,M).report.state,'playing');
    assert.equal(get(b,M).report,null);
    assert.equal(get(b,M).report_status,'not_supplied');
    assert.equal(get(b,M).native.device_label,null);
    assert.equal(device(b,'portable-device').label,null);
    assert.equal(b.scope.revision,'7');
    assert.equal(a.scope.revision,7);
    assert.equal(role(b,null,'presence').binding.status,'absent');
  });

  test('no metadata is a neutral inventory, not inferred native domain or device type',()=>{
    const f=fixture();f.entity_metadata=[];
    const out=project(f);
    assert.equal(out.rows.length,10);
    assert.ok(out.rows.every(r=>r.native===null));
    assert.deepEqual(out.domain_groups,[{domain:null,classes:[{device_class:null,member_ids:out.rows.map(r=>r.member_id)}]}]);
    assert.deepEqual(out.device_groups,[]);
    assert.deepEqual(out.unassigned_device_member_ids,out.rows.map(r=>r.member_id));
    assert.equal(get(out,L).report.state,'on');
    assert.equal(role(out,'lighting','light').binding.status,'known');
  });

  test('empty actual zone and no metadata remain neutral without fictional device rows',()=>{
    const s=scope(),f={s,definition:{zone_id:A,revision:7,memberships:[],module_ids:[],assignments:[]},
      snapshot:{snapshot_id:SNAP,records:[]},entity_metadata:[]};
    const g=project(f);
    assert.deepEqual(g.rows,[]);
    assert.deepEqual(g.domain_groups,[]);
    assert.deepEqual(g.device_groups,[]);
    assert.deepEqual(g.unassigned_device_member_ids,[]);
    assert.deepEqual(g.unassigned_role_member_ids,[]);
    assert.equal(g.role_groups.length,1);
    assert.equal(g.role_groups[0].binding.status,'absent');
  });

  test('explicit unrelated class under unknown domain stays supplied but does not infer a domain',()=>{
    const f=fixture();
    f.entity_metadata.find(m=>m.member_id===U).device_class='explicit-special-class';
    const out=project(f);
    assert.deepEqual(category(out,null,'explicit-special-class').member_ids,[U]);
    assert.deepEqual(category(out,null,null).member_ids,[N]);
    assert.equal(get(out,U).native.domain,null);
  });

  test('exact scope and typed revision reject stale or foreign data even with the same labels',()=>{
    const i=input();
    for(const s of [scope(B,7),scope(A,'7'),scope(A,8),scope(A,7,'other-snapshot')])
      assert.throws(()=>projectZoneDeviceInventory({...i,scope:s}),TypeError);
    const bad=structuredClone(i.entity_metadata);
    bad[0].snapshot_id='other-snapshot';
    assert.throws(()=>projectZoneDeviceInventory({...i,entity_metadata:bad}),TypeError);
    assert.throws(()=>projectZoneDeviceInventory({...i,scope:{...i.scope,module_id:'foreign'}}),TypeError);
  });

  test('missing, duplicate, foreign, contradictory aliases and basis mismatch reject whole input',()=>{
    const i=input(),base=i.membership_aliases;
    const own=structuredClone(base);
    const mutations=[
      base.slice(1),[...base,base[0]],
      [...base,{member_id:'foreign',entity_id:'foreign-native',basis:['direct']}],
      own.map((a,n)=>n===0?{...a,member_id:'foreign'}:a),
      own.map((a,n)=>n===0?{...a,entity_id:own[1].entity_id}:a),
      own.map((a,n)=>n===0?{...a,basis:['direct']}:a),
      own.map((a,n)=>n===0?{...a,basis:['effective','effective']}:a),
      own.map((a,n)=>n===0?{...a,basis:['direct','inferred']}:a),
      own.map((a,n)=>n===0?{...a,entity_id:' '} :a),
      own.map((a,n)=>n===0?{...a,entity_id:own[0].entity_id+' '}:a),
    ];
    for(const membership_aliases of mutations)
      assert.throws(()=>projectZoneDeviceInventory({...i,membership_aliases}),TypeError);
  });

  test('foreign or duplicate metadata, conflicting alias pairs and malformed fields reject',()=>{
    const i=input(),base=i.entity_metadata,m=base[0];
    const variants=[
      [...base,m],[...base,details('foreign',{entity_id:'light.foreign'})],
      [...base,details(N,{entity_id:entityIds[L]})],
      base.map((v,n)=>n===0?{...v,entity_id:'media_player.other'}:v),
      base.map((v,n)=>n===0?{...v,member_id:L}:v),
      base.map((v,n)=>n===0?{...v,device_id:null}:v),
      base.map((v,n)=>n===0?{...v,domain:''}:v),
      base.map((v,n)=>n===0?{...v,device_class:' speaker'}:v),
      base.map((v,n)=>n===0?{...v,original_target:true}:v),
      base.map((v,n)=>n===0?{...v,aliases:[' ']}:v),
      base.map((v,n)=>n===0?{...v,label:0}:v),
      base.map((v,n)=>n===0?{...v,reported_state:'on'}:v)
    ];
    for(const entity_metadata of variants)
      assert.throws(()=>projectZoneDeviceInventory({...i,entity_metadata}),TypeError);
  });

  test('same declared device with contradictory supplied labels never picks the first one',()=>{
    const i=input(),bad=structuredClone(i.entity_metadata);
    bad.find(m=>m.member_id===T).device_label='Andere Bezeichnung';
    for(const entity_metadata of [bad,bad.slice().reverse()])
      assert.throws(()=>projectZoneDeviceInventory({...i,entity_metadata}),TypeError);
    const valid=structuredClone(i.entity_metadata);
    valid.find(m=>m.member_id===T).device_label='Thermostat';
    for(const entity_metadata of [valid,valid.slice().reverse()])
      assert.equal(device(projectZoneDeviceInventory({...i,entity_metadata}),'climate-device').label,'Thermostat');
  });

  test('malformed projected reference/membership relation rejects rather than fabricating a role group',()=>{
    const base=input();
    for(const modify of [
      p=>p.members.push({...p.members[0]}),
      p=>p.membership='not canonical',
      p=>p.references[0].member_ids.push('foreign'),
      p=>p.references.push({...p.references[0]}),
      p=>p.references[0].report_member_id='foreign',
      p=>p.modules[0].roles.presence.status='unknown',
      p=>p.modules[0].roles.light.reference_ids.push('foreign'),
      p=>p.modules.push({...p.modules[0]}),
      p=>p.members[0].snapshot_id='foreign-snapshot'
    ]){
      const p=structuredClone(base.zone_projection);modify(p);
      assert.throws(()=>projectZoneDeviceInventory({...base,zone_projection:p}),TypeError);
    }
  });

  test('ordering and caller inputs stay unchanged; output groups index original rows, no extra reports',()=>{
    const f=fixture(),i=input(f),prior=structuredClone(i);
    deepFreeze(i);
    const out=projectZoneDeviceInventory(i);
    assert.deepEqual(i,prior);
    const r=projectZoneDeviceInventory({...i,membership_aliases:i.membership_aliases.slice().reverse(),
      entity_metadata:i.entity_metadata.slice().reverse()});
    assert.deepEqual(r,out);
    assert.ok(Object.isFrozen(out)&&Object.isFrozen(out.rows)&&Object.isFrozen(out.domain_groups)&&Object.isFrozen(out.role_groups));
    assert.equal(out.rows.filter(row=>row.report!==null).length,i.zone_projection.members.length);
    assert.equal(out.rows.every(row=>row.report===null||i.zone_projection.members.includes(row.report)),true);
    assert.equal(out.rows.every(row=>row.native===null||row.native.member_id===row.member_id),true);
  });
}
