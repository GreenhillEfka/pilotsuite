import test from 'node:test';
import assert from 'node:assert/strict';

/* All examples below are fictitious already supplied native-like records. */
const Z='zone-reading-room',REV=7,SNAP='snapshot-17';
const P='member-presence-report',M='member-motion',L='member-light',X='member-lux',A='member-unrelated';
const native={
  p:'binary_sensor.presence_group',m:'binary_sensor.motion',l:'light.reading',
  x:'sensor.reading_lux',a:'sensor.other_lux',
};
export function makeNativeZoneFixture() {
  const definition={
    zone_id:Z,revision:REV,
    memberships:[
      {member_id:M,entity_id:native.m,basis:['effective']},
      {member_id:P,entity_id:native.p,basis:['direct']},
      {member_id:L,entity_id:native.l,basis:[]},
      {member_id:X,entity_id:native.x,basis:['effective','direct']},
      {member_id:A,entity_id:native.a,basis:['direct']},
    ],
    module_ids:['overview','lighting'],
    assignments:[
      {module_id:null,role:'presence',reference_id:'main-presence',member_ids:[M],report_member_id:P},
      {module_id:'lighting',role:'light',reference_id:'reading-light',member_ids:[L],report_member_id:L},
      {module_id:'overview',role:'light',reference_id:'reading-light',member_ids:[L],report_member_id:L},
      {module_id:'lighting',role:'lux',reference_id:'selected-lux',member_ids:[X],report_member_id:X},
    ],
  };
  const entity=(entity_id,state,attributes={},extra={})=>({entity_id,state,attributes,...extra});
  const snapshot={snapshot_id:SNAP,records:[
    {snapshot_id:SNAP,entity:entity(native.x,'0.000',{unit_of_measurement:'lx',friendly_name:'UNUSED-PRIVATE-LABEL'},
      {last_updated:'UNUSED-UPDATE-TIME',context:{id:'UNUSED-CONTEXT'}}),
      numeric:0,source_id:'declared-source',reported_at:'2030-01-01T10:00:00Z'},
    {snapshot_id:SNAP,entity:entity(native.p,'off',{}, {last_updated:'UNUSED-UPDATE-TIME'})},
    {snapshot_id:SNAP,entity:entity(native.m,'on')},
    {snapshot_id:SNAP,entity:entity(native.l,'on',{brightness:191,unit_of_measurement:null}),brightnessPct:25},
    {snapshot_id:SNAP,entity:entity(native.a,'42',{unit_of_measurement:'lx'}),numeric:42},
  ]};
  return {definition,snapshot};
}

/** Exact fictional native-like input compatible with the original W02V2/W08 baseline.
 * IDs are explicitly declared equal in this *test*; the bridge never derives them. */
export function makeNativeCommonInteropFixture() {
  const f=makeNativeZoneFixture();
  f.definition.memberships=[
    {member_id:native.m,entity_id:native.m,basis:['effective']},
    {member_id:native.p,entity_id:native.p,basis:['direct']},
    {member_id:native.l,entity_id:native.l,basis:[]},
    {member_id:native.x,entity_id:native.x,basis:['effective','direct']},
    {member_id:native.a,entity_id:native.a,basis:['direct']},
  ];
  f.definition.assignments=[
    {module_id:null,role:'presence',reference_id:'main-presence',member_ids:[native.m],report_member_id:native.p},
    {module_id:'lighting',role:'light',reference_id:'reading-light',member_ids:[native.l],report_member_id:native.l},
    {module_id:'overview',role:'light',reference_id:'reading-light',member_ids:[native.l],report_member_id:native.l},
    {module_id:'lighting',role:'lux',reference_id:'selected-lux',member_ids:[native.x],report_member_id:native.x},
  ];
  const x=f.snapshot.records.find(row=>row.entity.entity_id===native.x);
  x.entity.state='0.00';x.source_id='source-fixture';
  return f;
}

export function registerNativeZoneTests(projectNative,projectW02,exactCommonFixtureJSON) {
  function freeze(value) {
    if(value&&typeof value==='object') {Object.values(value).forEach(freeze);Object.freeze(value);}
    return value;
  }
  const byId=(out,id)=>out.members.find(m=>m.id===id);
  const ownModule=(out,id='lighting')=>out.modules.find(m=>m.module_id===id);
  const nativeRow=(snapshot,entity_id)=>snapshot.records.find(row=>row.entity.entity_id===entity_id);
  let cases=0;
  function actual(f) {
    const before=JSON.stringify(f);
    const out=projectNative(f.definition,f.snapshot);
    assert.equal(JSON.stringify(f),before);cases++;
    return out;
  }
  function denied(change) {
    const f=makeNativeZoneFixture();change(f);
    const before=JSON.stringify(f);
    assert.throws(()=>projectNative(f.definition,f.snapshot),TypeError);
    assert.equal(JSON.stringify(f),before);cases++;
  }
  test('actual exact W02 projection from stable aliases and native State, explicit group reporting member',()=>{
    const f=freeze(makeNativeZoneFixture()),out=actual(f);
    // Independent literal canonical input, solely a synthetic direct W02 oracle.
    const expected=projectW02({
      zone_id:Z,revision:REV,snapshot_id:SNAP,
      memberships:[
        {id:M,basis:['effective']},{id:P,basis:['direct']},{id:L,basis:[]},
        {id:X,basis:['effective','direct']},{id:A,basis:['direct']},
      ],
      modules:[{zone_id:Z,revision:REV,module_id:'overview'},{zone_id:Z,revision:REV,module_id:'lighting'}],
      assignments:[
        {zone_id:Z,revision:REV,module_id:null,role:'presence',reference_id:'main-presence',member_ids:[M],report_member_id:P},
        {zone_id:Z,revision:REV,module_id:'lighting',role:'light',reference_id:'reading-light',member_ids:[L],report_member_id:L},
        {zone_id:Z,revision:REV,module_id:'overview',role:'light',reference_id:'reading-light',member_ids:[L],report_member_id:L},
        {zone_id:Z,revision:REV,module_id:'lighting',role:'lux',reference_id:'selected-lux',member_ids:[X],report_member_id:X},
      ],
      members:[
        {id:X,snapshot_id:SNAP,state:'0.000',numeric:0,unit:'lx',source_id:'declared-source',reported_at:'2030-01-01T10:00:00Z'},
        {id:P,snapshot_id:SNAP,state:'off'},{id:M,snapshot_id:SNAP,state:'on'},
        {id:L,snapshot_id:SNAP,state:'on',unit:null,brightnessPct:25},
        {id:A,snapshot_id:SNAP,state:'42',numeric:42,unit:'lx'},
      ],
    });
    assert.deepEqual(out,expected);
    assert.strictEqual(out.modules[0].roles.presence,out.presence);
    assert.strictEqual(out.modules[1].roles.presence,out.presence);
    assert.equal(out.presence.report_member_id,P);
    assert.equal(byId(out,P).state,'off');assert.equal(byId(out,M).state,'on');
    assert.equal(byId(out,L).brightnessPct,25);assert.equal(byId(out,X).numeric,0);
    assert.equal(byId(out,X).state,'0.000');assert.equal(byId(out,X).reported_at,'2030-01-01T10:00:00Z');
    assert.equal(byId(out,P).reported_at,null);assert.equal(byId(out,P).source_id,null);
    assert.equal(Object.isFrozen(out),true);
    assert.ok(!JSON.stringify(out).includes('UNUSED-'));
    assert.ok(!JSON.stringify(out).includes('light.reading'));
  });
  test('native raw numeric-like state, brightness, and last update cannot become projected values by inference',()=>{
    const f=makeNativeZoneFixture();
    const x=nativeRow(f.snapshot,native.x);
    x.entity.state='42.5'; delete x.numeric;delete x.reported_at;delete x.source_id;
    x.entity.last_reported='NOT-AN-EXPLICIT-REPORT-PROJECTION';
    const l=nativeRow(f.snapshot,native.l);delete l.brightnessPct;
    const out=actual(f);
    assert.equal(byId(out,X).state,'42.5');assert.equal(byId(out,X).numeric,null);
    assert.equal(byId(out,X).unit,'lx');assert.equal(byId(out,X).source_id,null);
    assert.equal(byId(out,X).reported_at,null);
    assert.equal(ownModule(out).roles.lux.status,'unavailable');
    assert.equal(byId(out,L).brightnessPct,null);
    assert.ok(!JSON.stringify(out).includes('NOT-AN-EXPLICIT-REPORT-PROJECTION'));
  });
  test('W02 owns exact qualification of supplied numeric and brightness, zero distinct from unknown',()=>{
    for(const [state,numeric,unit,expected,status] of [
      ['0',0,'lx',0,'known'],['-0.00',-0,'lx',-0,'known'],['13.5',13.5,'lx',13.5,'known'],
      ['1e-9999',0,'lx',null,'unavailable'],['7',0,'lx',null,'unavailable'],
      ['unknown',0,'lx',null,'unavailable'],['unavailable',0,'lx',null,'unavailable'],
      ['0',0,'%',0,'unavailable'],['3',true,'lx',null,'unavailable'],
      ['-1',-1,'lx',-1,'unavailable'],
    ]){
      const f=makeNativeZoneFixture(),x=nativeRow(f.snapshot,native.x);
      x.entity.state=state;x.numeric=numeric;x.entity.attributes.unit_of_measurement=unit;
      const out=actual(f);assert.equal(byId(out,X).numeric,expected);
      assert.equal(byId(out,X).state,state);assert.equal(ownModule(out).roles.lux.status,status);
    }
    for(const [state,brightnessPct,expected] of [
      ['on',0,0],['off',20,20],['unknown',25,null],['unavailable',25,null],['on',101,null],['on',true,null],
    ]){
      const f=makeNativeZoneFixture(),l=nativeRow(f.snapshot,native.l);
      l.entity.state=state;l.brightnessPct=brightnessPct;
      assert.equal(byId(actual(f),L).brightnessPct,expected);
    }
    const f=makeNativeZoneFixture();delete nativeRow(f.snapshot,native.x).entity.attributes;
    assert.equal(ownModule(actual(f)).roles.lux.status,'unavailable');
  });
  test('missing native record is absent; explicit null is neutral report, no substitute',()=>{
    const f=makeNativeZoneFixture();
    f.snapshot.records=f.snapshot.records.filter(row=>row.entity.entity_id!==native.p);
    const out=actual(f);
    assert.equal(byId(out,P),undefined);assert.equal(byId(out,M).state,'on');
    assert.equal(out.presence.status,'unavailable');assert.equal(out.presence.reason,'REPORT_NOT_SUPPLIED');
    const g=makeNativeZoneFixture();nativeRow(g.snapshot,native.p).entity.state=null;
    const q=actual(g);
    assert.equal(byId(q,P).state,null);assert.equal(q.presence.reason,'REPORT_UNAVAILABLE');
    const h=makeNativeZoneFixture();h.snapshot.records=[];
    const r=actual(h);assert.deepEqual(r.members,[]);
    assert.equal(r.presence.status,'unavailable');assert.equal(ownModule(r).roles.lux.status,'unavailable');
  });
  test('explicit role assignments only; names, shared identities and ambiguity do not choose',()=>{
    const f=makeNativeZoneFixture();f.definition.assignments=f.definition.assignments.filter(a=>a.role!=='presence');
    assert.equal(actual(f).presence.status,'absent');
    const g=makeNativeZoneFixture();
    g.definition.assignments.push({module_id:'lighting',role:'lux',reference_id:'another-lux',
      member_ids:[A],report_member_id:A});
    const q=actual(g);assert.equal(ownModule(q).roles.lux.status,'ambiguous');
    assert.equal(ownModule(q).roles.lux.reference_id,null);
    const h=makeNativeZoneFixture();
    h.definition.zone_id='other-zone';h.definition.revision='other-revision';
    const r=actual(h);assert.equal(r.zone_id,'other-zone');assert.equal(r.revision,'other-revision');
    assert.equal(byId(r,L).id,L);
    // The same native could be explicitly assigned across different scoped
    // definitions; this adapter does not join or aggregate them.
    const i=makeNativeZoneFixture();i.definition.zone_id='another-zone';
    i.definition.memberships.find(m=>m.member_id===L).member_id='explicit-other-member';
    for(const a of i.definition.assignments.filter(a=>a.role==='light')){
      a.member_ids=['explicit-other-member'];a.report_member_id='explicit-other-member';
    }
    const t=actual(i);assert.equal(byId(t,L),undefined);
    assert.equal(byId(t,'explicit-other-member').state,'on');
  });
  test('duplicate identity, foreign native record, mixed snapshot or wrong alias never selected',()=>{
    for(const change of [
      f=>f.definition.memberships.push({...f.definition.memberships[0]}),
      f=>f.definition.memberships[1].member_id=f.definition.memberships[0].member_id,
      f=>f.definition.memberships[1].entity_id=f.definition.memberships[0].entity_id,
      f=>f.definition.memberships[1].entity_id=' '+f.definition.memberships[1].entity_id,
      f=>f.snapshot.records.push({...f.snapshot.records[0]}),
      f=>f.snapshot.records[0].snapshot_id='previous-snapshot',
      f=>f.snapshot.records[0].entity.entity_id='foreign-source',
      f=>f.snapshot.records[0].entity.entity_id=X,
      f=>f.snapshot.records[0].entity.entity_id=' '+native.x,
      f=>f.definition.assignments[0].report_member_id=native.p,
      f=>f.definition.assignments[0].member_ids=[native.m],
      f=>f.definition.assignments[0].member_ids=[M,M],
      f=>f.definition.assignments.push({...f.definition.assignments[0]}),
      f=>f.definition.module_ids.push('lighting'),
      f=>f.definition.memberships[0].basis=['direct','direct'],
    ])denied(change);
  });
  test('actual host projection equals the existing exact W02V2/W08 common JSON, no presumed alias',()=>{
    const f=freeze(makeNativeCommonInteropFixture()),out=actual(f);
    assert.equal(JSON.stringify(out)+'\n',exactCommonFixtureJSON);
  });
  test('malformed structure is not an implicit normalization; only explicitly supplied fields',()=>{
    for(const change of [
      f=>f.definition.revision=true,f=>f.definition.revision=-1,f=>f.definition.revision=1.5,
      f=>f.definition.zone_id=' ',f=>f.snapshot.snapshot_id='',
      f=>delete f.snapshot.records[0].entity.state,
      f=>f.snapshot.records[0].entity.state=42,
      f=>f.snapshot.records[0].entity.attributes=null,
      f=>f.snapshot.records[0].entity.attributes=[],
      f=>f.snapshot.records[0].unit='lx',
      f=>f.definition.memberships[0].basis='effective',
      f=>f.definition.assignments[0].zone_id='foreign',
      f=>f.definition.assignments[0].revision='7',
      f=>f.definition.module_ids[0]={module_id:'overview'},
      f=>delete f.snapshot.records[0].snapshot_id,
      f=>delete f.snapshot.records[1],
      f=>delete f.definition.memberships[1],
    ])denied(change);
    assert.ok(cases>=50);
    console.log('Exact structural native bridge cases:',cases);
  });
}
