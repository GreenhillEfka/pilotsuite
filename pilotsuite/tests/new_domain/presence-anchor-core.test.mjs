import test from 'node:test';
import assert from 'node:assert/strict';

/* New core scope: fictional explicit native anchor report kept separate from
 * ordinary direct members and existing role references. Actual old and new
 * Host/W02 functions supplied by exact static test loader. */
export function registerPresenceAnchorCoreTests(oldHost,oldW02,newHost,newW02,resolve,commonFixture,commonExpectedJSON){
  const scope={zone_id:'qa-common-zone',revision:'qa-zone-r1',snapshot_id:'qa-observation'};
  const A='binary_sensor.qa_zone_anchor',anchorId='qa-explicit-anchor-subject';
  const names={master:'input_boolean.qa_master',motion:'binary_sensor.qa_motion',
    light:'light.qa_group',lux:'sensor.qa_lux',timer:'timer.qa_timer'};
  const mid=k=>'qa-ordinary-'+k;
  const mod='qa-module';
  function fixture(){
    const definition={zone_id:scope.zone_id,revision:scope.revision,
      memberships:Object.keys(names).map(k=>({member_id:mid(k),entity_id:names[k],basis:['direct']})),
      module_ids:[mod],assignments:[
        {module_id:null,role:'presence',reference_id:'qa-ordinary-presence-ref',
          member_ids:[mid('motion')],report_member_id:mid('master')},
        {module_id:mod,role:'light',reference_id:'qa-ordinary-light-ref',
          member_ids:[mid('light')],report_member_id:mid('light')},
        {module_id:mod,role:'lux',reference_id:'qa-ordinary-lux-ref',
          member_ids:[mid('lux')],report_member_id:mid('lux')}
      ]};
    const record=(k,state,extra={})=>({snapshot_id:scope.snapshot_id,entity:{entity_id:names[k],state},...extra});
    const snapshot={snapshot_id:scope.snapshot_id,records:[
      record('master','on'),record('motion','unknown'),record('light','off',{brightnessPct:0}),
      {...record('lux','0',{numeric:0}),entity:{entity_id:names.lux,state:'0',attributes:{unit_of_measurement:'lx'}}},
      record('timer','idle')
    ]};
    return {definition,snapshot};
  }
  const declaration=()=>({member_id:anchorId,entity_id:A});
  const nativeRecord=(state,extra={})=>({snapshot_id:scope.snapshot_id,
    entity:{entity_id:A,state},...extra});
  function withAnchor(f,record){
    f.definition.presence_anchor_alias=declaration();
    if(record!==undefined)f.snapshot.presence_anchor_record=record;
    return f;
  }
  function ordinary(zone){
    const {presence_anchor_report,...rest}=zone;
    return rest;
  }
  function assertLegacyPart(f,zone){
    // Compare using the unchanged current exact old producer (no new fields).
    const {presence_anchor_alias,...d}=f.definition;
    const {presence_anchor_record,...s}=f.snapshot;
    assert.deepEqual(ordinary(zone),oldHost(d,s));
    assert.equal(JSON.stringify(ordinary(zone)),JSON.stringify(oldHost(d,s)));
  }
  const result=(declared,id,report,status,display_state=null)=>
    declared?{declared,id,report,status,display_state}:{declared:false};
  const directInput=(f)=>{
    const z=oldHost(f.definition,f.snapshot);
    return {...scope,memberships:z.memberships,members:z.members,
      modules:f.definition.module_ids.map(module_id=>({zone_id:scope.zone_id,revision:scope.revision,module_id})),
      assignments:f.definition.assignments.map(a=>({zone_id:scope.zone_id,revision:scope.revision,...a}))};
  };

  test('actual exact old Native/W02 common fixture byte output and new no-field output are identical to stored common JSON',()=>{
    const f=structuredClone(commonFixture),old=oldHost(f.definition,f.snapshot),current=newHost(f.definition,f.snapshot);
    assert.deepEqual(current,old);
    assert.equal(JSON.stringify(old)+'\n',commonExpectedJSON);
    assert.equal(JSON.stringify(current)+'\n',commonExpectedJSON);
    assert.equal(Object.hasOwn(current,'presence_anchor_report'),false);
    assert.deepEqual(resolve(current),{declared:false});
    assert.deepEqual(Object.keys(current),['zone_id','revision','snapshot_id','memberships','members','references','presence','modules']);
  });

  test('actual old and current direct W02 and Host legacy variants keep exact no-field output',()=>{
    let n=0;
    for(const each of [
      ['0',0],['-0.00',-0],['21.50',21.5],['1e-9999',0],['unknown',0],['unavailable',5],
      ['on',null],['off',null],[null,null],['',null]
    ]){
      const f=fixture(),r=f.snapshot.records.find(r=>r.entity.entity_id===names.lux);
      r.entity.state=each[0];r.numeric=each[1];
      const old=oldHost(f.definition,f.snapshot),current=newHost(f.definition,f.snapshot);
      assert.equal(JSON.stringify(current),JSON.stringify(old));assert.deepEqual(current,old);
      assert.equal(Object.hasOwn(current,'presence_anchor_report'),false);
      const direct=directInput(f);
      assert.deepEqual(newW02(direct),oldW02(direct));
      assert.equal(JSON.stringify(newW02(direct)),JSON.stringify(oldW02(direct)));
      assert.deepEqual(resolve(current),{declared:false});n++;
    }
    const empty={definition:{zone_id:scope.zone_id,revision:7,memberships:[],module_ids:[],assignments:[]},
      snapshot:{snapshot_id:scope.snapshot_id,records:[]}};
    assert.deepEqual(newHost(empty.definition,empty.snapshot),oldHost(empty.definition,empty.snapshot));
    assert.equal(JSON.stringify(newHost(empty.definition,empty.snapshot)),JSON.stringify(oldHost(empty.definition,empty.snapshot)));
    assert.equal(n,10);
    console.log('legacy Host/W02 direct variants 10 + empty exact JSON/shape');
  });

  test('explicit null is a neutral declared native occupancy case; omitting alias remains exact legacy',()=>{
    const f=fixture();
    const legacy=newHost(f.definition,f.snapshot);
    assert.equal(legacy.presence.status,'known');
    assert.equal(legacy.members.find(m=>m.id===legacy.presence.report_member_id).state,'on');
    assert.equal(Object.hasOwn(legacy,'presence_anchor_report'),false);
    assert.deepEqual(resolve(legacy),result(false));
    for(const explicitRecord of [false,true]){
      const x=fixture();x.definition.presence_anchor_alias=null;
      if(explicitRecord)x.snapshot.presence_anchor_record=null;
      const zone=newHost(x.definition,x.snapshot);
      assert.ok(Object.hasOwn(zone,'presence_anchor_report'));
      assert.equal(zone.presence_anchor_report,null);
      assert.deepEqual(resolve(zone),result(true,null,null,'not_supplied'));
      assertLegacyPart(x,zone);
      assert.equal(zone.presence.status,'known'); // ordinary sensor-role report stays separate.
    }
    const input=directInput(f),z=newW02({...input,presence_anchor_report:null});
    assert.equal(z.presence_anchor_report,null);
    assert.deepEqual(resolve(z),result(true,null,null,'not_supplied'));
    assert.deepEqual(ordinary(z),oldW02(input));
  });

  test('explicit qualified anchor alias without supplied report stays neutral, no fallback to ordinary known role',()=>{
    for(const record of [undefined,null]){
      const f=withAnchor(fixture(),record),zone=newHost(f.definition,f.snapshot);
      assert.deepEqual(zone.presence_anchor_report,{id:anchorId,report:null});
      assert.deepEqual(resolve(zone),result(true,anchorId,null,'not_supplied'));
      assert.equal(zone.presence.status,'known');
      assert.equal(zone.members.find(r=>r.id===zone.presence.report_member_id).state,'on');
      assertLegacyPart(f,zone);
      assert.ok(Object.isFrozen(zone.presence_anchor_report));
    }
  });

  test('actual native anchor report determines separate reported occupancy while ordinary role/reference unchanged',()=>{
    // Actual fictional ordinary master on and motion unknown, explicit anchor
    // off. This must preserve two separate existing observations.
    const f=withAnchor(fixture(),nativeRecord('off',{source_id:'qa-anchor-source',reported_at:'2034-01-02T03:04:05Z'}));
    const prior=structuredClone(f),zone=newHost(f.definition,f.snapshot),a=zone.presence_anchor_report;
    assert.equal(zone.memberships.length,5);assert.equal(zone.members.length,5);
    assert.ok(zone.memberships.every(m=>m.id!==anchorId));assert.ok(zone.members.every(m=>m.id!==anchorId));
    assert.ok(zone.references.every(r=>r.report_member_id!==anchorId&&!r.member_ids.includes(anchorId)));
    assert.equal(zone.presence.status,'known');
    assert.equal(zone.presence.report_member_id,mid('master'));
    assert.equal(zone.members.find(m=>m.id===mid('master')).state,'on');
    assert.strictEqual(zone.modules[0].roles.presence,zone.presence);
    assert.deepEqual(a,{id:anchorId,report:{id:anchorId,snapshot_id:scope.snapshot_id,state:'off',
      numeric:null,unit:null,brightnessPct:null,source_id:'qa-anchor-source',reported_at:'2034-01-02T03:04:05Z'}});
    const occupancy=resolve(zone);
    assert.deepEqual(occupancy,result(true,anchorId,a.report,'reported','off'));
    assert.strictEqual(occupancy.report,a.report);
    assert.ok(Object.isFrozen(zone)&&Object.isFrozen(a)&&Object.isFrozen(a.report)&&Object.isFrozen(occupancy));
    assertLegacyPart(f,zone);
    assert.deepEqual(f,prior);
  });

  test('actual anchor on/off/unknown/unavailable/malformed literal State never borrows ordinary role',()=>{
    const variants=[['on','reported','on'],['off','reported','off'],['unknown','unknown',null],
      ['unavailable','unavailable',null],[null,'unknown',null],['','unknown',null],
      ['active','unknown',null],['0','unknown',null],['ON','unknown',null]];
    for(const [state,status,display] of variants){
      const f=withAnchor(fixture(),nativeRecord(state)),zone=newHost(f.definition,f.snapshot);
      const a=zone.presence_anchor_report,occ=resolve(zone);
      assert.equal(a.report.state,state);
      assert.deepEqual(occ,result(true,anchorId,a.report,status,display));
      assert.strictEqual(occ.report,a.report);
      assert.equal(zone.presence.status,'known');
      assertLegacyPart(f,zone);
    }
    // No declared ordinary presence role does not prevent an explicit
    // native zone anchor occupancy report; ordinary role remains absent.
    const f=withAnchor(fixture(),nativeRecord('off'));
    f.definition.assignments=f.definition.assignments.filter(r=>r.role!=='presence');
    const zone=newHost(f.definition,f.snapshot);
    assert.equal(zone.presence.status,'absent');
    assert.equal(resolve(zone).display_state,'off');
    assert.equal(resolve(zone).status,'reported');
    assert.equal(zone.presence.report_member_id,null);
    console.log('9 explicit anchor State variants plus no ordinary role; no role reinterpretation');
  });

  test('anchor source and time are the actually supplied native fields only, ordinary W02 normalization reused',()=>{
    const raw=nativeRecord('-0.00',{numeric:-0});
    raw.entity.attributes={unit_of_measurement:'lx'};
    raw.entity.last_updated='fictional-not-admitted-timestamp';
    const f=withAnchor(fixture(),raw),zone=newHost(f.definition,f.snapshot),r=zone.presence_anchor_report.report;
    assert.equal(r.state,'-0.00');assert.ok(Object.is(r.numeric,-0));assert.equal(r.unit,'lx');
    assert.equal(r.source_id,null);assert.equal(r.reported_at,null);
    assert.equal(resolve(zone).display_state,null);assert.equal(resolve(zone).status,'unknown');
    const underflow=withAnchor(fixture(),nativeRecord('1e-9999',{numeric:0}));
    const underflowZone=newHost(underflow.definition,underflow.snapshot);
    assert.equal(underflowZone.presence_anchor_report.report.numeric,null);
    assert.equal(resolve(underflowZone).status,'unknown');
    assert.equal(resolve(underflowZone).display_state,null);
    const invalid=withAnchor(fixture(),nativeRecord('off',{numeric:123,brightnessPct:150}));
    const invalidZone=newHost(invalid.definition,invalid.snapshot);
    assert.equal(invalidZone.presence_anchor_report.report.numeric,null);
    assert.equal(invalidZone.presence_anchor_report.report.brightnessPct,null);
    assert.equal(resolve(invalidZone).display_state,'off');
  });

  test('direct existing W02 optional descriptor canonicalizes exactly like Host without changing ordinary references',()=>{
    const f=fixture(),input=directInput(f);
    const raw={id:anchorId,snapshot_id:scope.snapshot_id,state:'on',
      source_id:'qa-anchor-source',reported_at:'2034-01-02T03:04:05Z'};
    const z=newW02({...input,presence_anchor_report:{id:anchorId,report:raw}});
    const native=withAnchor(fixture(),nativeRecord('on',{source_id:raw.source_id,reported_at:raw.reported_at}));
    const h=newHost(native.definition,native.snapshot);
    assert.deepEqual(z,h);
    assert.deepEqual(ordinary(z),oldW02(input));
    assert.strictEqual(resolve(z).report,z.presence_anchor_report.report);
    assert.equal(resolve(z).display_state,'on');
  });

  test('invalid explicit native alias or observation fails; ordinary records never gain anchor entity',()=>{
    const cases=[
      f=>{f.snapshot.presence_anchor_record=null;},
      f=>{f.snapshot.presence_anchor_record=nativeRecord('off');},
      f=>{f.definition.presence_anchor_alias=null;f.snapshot.presence_anchor_record=nativeRecord('off');},
      f=>{f.definition.presence_anchor_alias={member_id:mid('master'),entity_id:A};},
      f=>{f.definition.presence_anchor_alias={member_id:anchorId,entity_id:names.motion};},
      f=>{f.definition.presence_anchor_alias={member_id:anchorId,entity_id:'light.qa_not_anchor'};},
      f=>{f.definition.presence_anchor_alias={member_id:anchorId,entity_id:'binary_sensor.'};},
      f=>{withAnchor(f,{...nativeRecord('off'),snapshot_id:'foreign'});},
      f=>{const r=nativeRecord('off');r.entity.entity_id='binary_sensor.qa_other';withAnchor(f,r);},
      f=>{withAnchor(f,nativeRecord(42));},
      f=>{const r=nativeRecord('off');delete r.entity.state;withAnchor(f,r);},
      f=>{const r=nativeRecord('off');r.entity.attributes=[];withAnchor(f,r);},
      f=>{withAnchor(f,nativeRecord('off'));f.snapshot.records.push(nativeRecord('off'));},
      f=>{f.definition.presence_anchor_alias=undefined;},
      f=>{f.definition.presence_anchor_alias=declaration();f.snapshot.presence_anchor_record=undefined;}
    ];
    for(const edit of cases){const f=fixture();edit(f);assert.throws(()=>newHost(f.definition,f.snapshot),TypeError);}
    console.log('15 closed native alias/snapshot/ordinary-roster boundary denials');
  });

  test('ordinary W02 membership and every ordinary role reference remain unable to use report-only anchor ID',()=>{
    const f=fixture(),base=directInput(f),a={id:anchorId,report:{id:anchorId,snapshot_id:scope.snapshot_id,state:'off'}};
    const inputs=[
      {...base,presence_anchor_report:{id:mid('master'),report:null}},
      {...base,presence_anchor_report:{id:anchorId,report:{...a.report,id:'other'}}},
      {...base,presence_anchor_report:{id:anchorId,report:{...a.report,snapshot_id:'other'}}},
      {...base,presence_anchor_report:{id:anchorId,report:{...a.report,state:1}}},
      {...base,presence_anchor_report:{id:anchorId,report:{...a.report,extra:true}}},
      {...base,presence_anchor_report:{id:anchorId,report:null,extra:true}},
      {...base,presence_anchor_report:undefined},
      {...base,presence_anchor_report:a,members:[...base.members,a.report]}
    ];
    for(const input of inputs)assert.throws(()=>newW02(input),TypeError);
    let roleCases=0;
    for(const role of ['presence','light','lux'])for(const misuse of ['member_ids','report_member_id']){
      const x={...base,presence_anchor_report:a,assignments:base.assignments.map(row=>row.role===role?
        {...row,[misuse]:misuse==='member_ids'?[anchorId]:anchorId}:row)};
      assert.throws(()=>newW02(x),TypeError);roleCases++;
    }
    assert.equal(roleCases,6);
    console.log('8 optional descriptor/membership negatives +6 ordinary role denials');
  });

  test('resolver on supplied malformed descriptor is never a legacy fallback; canonical field identity remains explicit',()=>{
    const f=withAnchor(fixture(),nativeRecord('off')),z=newHost(f.definition,f.snapshot),a=z.presence_anchor_report;
    for(const malformed of [
      {...z,presence_anchor_report:{id:a.id,report:{...a.report,id:'other'}}},
      {...z,presence_anchor_report:{id:a.id,report:{...a.report,snapshot_id:'foreign'}}},
      {...z,presence_anchor_report:{id:mid('master'),report:null}},
      {...z,presence_anchor_report:{id:a.id,report:{...a.report,state:12}}},
      {...z,presence_anchor_report:undefined},
      {...z,presence_anchor_report:{id:a.id,report:a.report,extra:true}}
    ])assert.throws(()=>resolve(malformed),TypeError);
    assert.deepEqual(resolve({...z,presence_anchor_report:null}),result(true,null,null,'not_supplied'));
    assert.strictEqual(resolve(z).report,a.report);
  });
}
