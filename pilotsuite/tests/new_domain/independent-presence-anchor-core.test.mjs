import test from 'node:test';
import assert from 'node:assert/strict';

export function registerIndependentAnchorCore(oldHost,oldW02,newHost,newW02,resolve,commonFixture,commonExpectedJSON){
  const A='binary_sensor.synthetic_native_zone_anchor',ID='fictional-anchor-subject';
  const P='binary_sensor.presence_group',M='binary_sensor.motion',L='light.reading',X='sensor.reading_lux';
  const fixture=()=>structuredClone(commonFixture);
  const rec=(f,entity_id)=>f.snapshot.records.find(r=>r.entity.entity_id===entity_id);
  const alias=()=>({member_id:ID,entity_id:A});
  const native=(f,state,extra={})=>({snapshot_id:f.snapshot.snapshot_id,entity:{entity_id:A,state},...extra});
  function put(f,raw,mode='alias'){
    f.definition.presence_anchor_alias=mode==='null'?null:alias();
    if(raw!==undefined)f.snapshot.presence_anchor_record=raw;
    return f;
  }
  function ordinary(p){const {presence_anchor_report,...rest}=p;return rest;}
  const rawContext=f=>{const {presence_anchor_alias,...d}=f.definition,{presence_anchor_record,...s}=f.snapshot;return {d,s};};
  function previous(f){const {d,s}=rawContext(f);return oldHost(d,s);}
  function direct(f,p){
    return {zone_id:p.zone_id,revision:p.revision,snapshot_id:p.snapshot_id,
      memberships:p.memberships,members:p.members,modules:f.definition.module_ids.map(module_id=>({zone_id:p.zone_id,revision:p.revision,module_id})),
      assignments:f.definition.assignments.map(a=>({zone_id:p.zone_id,revision:p.revision,...a}))};
  }
  function checkOrdinary(f,p){
    const old=previous(f);
    assert.deepEqual(ordinary(p),old);assert.equal(JSON.stringify(ordinary(p)),JSON.stringify(old));
    assert.deepEqual(Object.keys(ordinary(p)),Object.keys(old));
    assert.ok(p.memberships.every(m=>m.id!==ID)&&p.members.every(m=>m.id!==ID));
    assert.ok(p.references.every(r=>r.report_member_id!==ID&&!r.member_ids.includes(ID)));
    for(const m of p.modules)assert.strictEqual(m.roles.presence,p.presence);
    return old;
  }

  test('N1 exact legacy stored DTO and distinct typed revisions/ordinary declaration permutations stay byte-identical old vs new absent field',()=>{
    const f=fixture(),old=oldHost(f.definition,f.snapshot),now=newHost(f.definition,f.snapshot);
    assert.equal(JSON.stringify(old)+'\n',commonExpectedJSON);assert.equal(JSON.stringify(now)+'\n',commonExpectedJSON);
    for(const rev of [7,'7',0,-0,'opaque-rev']){
      const f=fixture();f.definition.revision=rev;
      f.definition.memberships.reverse();f.definition.module_ids.reverse();f.definition.assignments.reverse();f.snapshot.records.reverse();
      const p=newHost(f.definition,f.snapshot),o=previous(f);
      assert.deepEqual(p,o);assert.equal(JSON.stringify(p),JSON.stringify(o));
      assert.ok(Object.is(p.revision,rev));assert.equal(Object.hasOwn(p,'presence_anchor_report'),false);
      assert.deepEqual(resolve(p),{declared:false});assert.ok(Object.isFrozen(resolve(p)));
      const d=direct(f,o),a=oldW02(d),b=newW02(d);
      assert.deepEqual(a,b);assert.equal(JSON.stringify(a),JSON.stringify(b));
    }
    console.log('N1 five reordered typed legacy variants and original common JSON exact');
  });

  test('N2 ordinary known on/off/unknown/missing/absent crossed with actual explicit anchor on/off/unknown/unavailable/neutral: no fallback',()=>{
    const ordinaryCases=['on','off','unknown','without-report','without-role'];
    const anchorCases=[
      ['on','reported','on'],['off','reported','off'],['unknown','unknown',null],
      ['unavailable','unavailable',null],[null,'unknown',null],[' on ','unknown',null],
      ['off\n','unknown',null],['no-record','not_supplied',null],
      ['explicit-null-record','not_supplied',null],['explicit-null-alias','not_supplied',null]
    ];
    let count=0;
    for(const master of ordinaryCases)for(const [state,status,display] of anchorCases){
      const f=fixture();
      if(master==='without-role')f.definition.assignments=f.definition.assignments.filter(a=>a.role!=='presence');
      else if(master==='without-report')f.snapshot.records=f.snapshot.records.filter(r=>r.entity.entity_id!==P);
      else rec(f,P).entity.state=master;
      if(state==='explicit-null-alias')put(f,null,'null');
      else if(state==='no-record')put(f,undefined);
      else if(state==='explicit-null-record')put(f,null);
      else put(f,native(f,state,{source_id:'fictional-explicit-source',reported_at:'2035-02-01T10:00:00Z'}));
      const prior=structuredClone(f),p=newHost(f.definition,f.snapshot),old=checkOrdinary(f,p),r=resolve(p);
      assert.equal(r.declared,true);assert.equal(r.status,status);assert.equal(r.display_state,display);
      assert.equal(r.id,state==='explicit-null-alias'?null:ID);
      if(status==='not_supplied')assert.equal(r.report,null);
      else{
        assert.strictEqual(r.report,p.presence_anchor_report.report);assert.equal(r.report.state,state);
        assert.equal(r.report.source_id,'fictional-explicit-source');
        assert.equal(r.report.reported_at,'2035-02-01T10:00:00Z');
        assert.ok(Object.isFrozen(r.report));
      }
      const directInput=direct(f,old);
      const directAnchor=p.presence_anchor_report;
      const directResult=newW02({...directInput,presence_anchor_report:directAnchor});
      assert.deepEqual(directResult,p);assert.deepEqual(resolve(directResult),r);
      assert.deepEqual(p.presence,old.presence);assert.deepEqual(f,prior);
      assert.ok(Object.isFrozen(p)&&Object.isFrozen(r));count++;
    }
    assert.equal(count,50);console.log('N2 fifty crossed actual anchor/ordinary report and role-absence cases');
  });

  test('N3 exact reused native/W02 normalization compared to old ordinary normalization solely as synthetic oracle; occupancy is State only',()=>{
    const cases=[
      {state:'0e-400',numeric:0,unit:'lx',expect:0,status:'unknown',display:null},
      {state:'-0.00',numeric:-0,unit:'lx',expect:-0,status:'unknown',display:null},
      {state:'-1e-400',numeric:0,unit:'lx',expect:null,status:'unknown',display:null},
      {state:'1e-323',numeric:1e-323,unit:'lx',expect:1e-323,status:'unknown',display:null},
      {state:'on',numeric:1,brightnessPct:150,expect:null,status:'reported',display:'on'},
      {state:'off',numeric:0,brightnessPct:0,expect:null,status:'reported',display:'off'},
      {state:'unavailable',numeric:1,brightnessPct:25,expect:null,status:'unavailable',display:null},
      {state:'',numeric:null,expect:null,status:'unknown',display:null}
    ];
    for(const c of cases){
      const f=fixture(),raw=native(f,c.state,{numeric:c.numeric});
      if(Object.hasOwn(c,'brightnessPct'))raw.brightnessPct=c.brightnessPct;
      if(c.unit)raw.entity.attributes={unit_of_measurement:c.unit};
      raw.entity.last_updated='fictional-unqualified-timestamp';
      const p=newHost(put(f,raw).definition,f.snapshot);
      const {d,s}=rawContext(f),oracle=oldHost({...d,memberships:[...d.memberships,{member_id:ID,entity_id:A,basis:['direct']}]},
        {...s,records:[...s.records,raw]}).members.find(m=>m.id===ID);
      const r=resolve(p);
      assert.deepEqual(p.presence_anchor_report.report,oracle);
      assert.ok(Object.is(r.report.numeric,c.expect));
      assert.equal(r.report.source_id,null);assert.equal(r.report.reported_at,null);
      assert.equal(r.status,c.status);assert.equal(r.display_state,c.display);
      checkOrdinary(f,p);
      assert.strictEqual(r.report,p.presence_anchor_report.report);
    }
    console.log('N3 eight ordinary normalization equivalence contrasts, no extra timestamp or numerical occupancy');
  });

  test('N4 actual valid explicit empty ordinary roster with native anchor can report independently, and two explicitly neutral shapes stay distinct',()=>{
    const empty={definition:{zone_id:'fictional-empty-zone',revision:'r0',memberships:[],module_ids:[],assignments:[]},
      snapshot:{snapshot_id:'empty-snapshot',records:[]}};
    for(const [mode,state] of [['alias','off'],['alias','unknown'],['alias',null],['null',null]]){
      const f=structuredClone(empty);let raw=mode==='null'||state===null?null:native(f,state);
      put(f,raw,mode);
      const p=newHost(f.definition,f.snapshot),r=resolve(p);
      assert.deepEqual(p.memberships,[]);assert.deepEqual(p.members,[]);assert.deepEqual(p.references,[]);assert.deepEqual(p.modules,[]);
      assert.equal(p.presence.status,'absent');assert.equal(r.id,mode==='null'?null:ID);
      assert.equal(r.status,state==='off'?'reported':state==='unknown'?'unknown':'not_supplied');
      assert.equal(r.display_state,state==='off'?'off':null);checkOrdinary(f,p);
    }
  });

  test('N5 ordinary role ambiguity cannot hide illegal separate anchor report identity; closed native declarations and exact source text validation',()=>{
    const cases=[
      f=>{f.definition.presence_anchor_alias={member_id:ID,entity_id:A,extra:'unrecognized'};},
      f=>{f.definition.presence_anchor_alias={member_id:'',entity_id:A};},
      f=>{f.definition.presence_anchor_alias={member_id:ID,entity_id:P};},
      f=>{f.definition.presence_anchor_alias={member_id:P,entity_id:A};},
      f=>{const r=native(f,'on');r.source_id='';put(f,r);},
      f=>{const r=native(f,'off');r.reported_at=' ';put(f,r);},
      f=>{const r=native(f,'on');r.extra='unrecognized';put(f,r);},
      f=>{put(f,native(f,'on'));f.snapshot.records.push(native(f,'off'));},
      f=>{put(f,native(f,'off'));f.snapshot.presence_anchor_record.snapshot_id='other-snapshot';}
    ];
    for(const change of cases){const f=fixture();change(f);assert.throws(()=>newHost(f.definition,f.snapshot),TypeError);}
    const f=fixture(),p=previous(f),base=direct(f,p);
    for(const role of ['presence','light','lux'])for(const field of ['member_ids','report_member_id']){
      const row=base.assignments.find(a=>a.role===role);
      const separate={...row,reference_id:'other-explicit-candidate-'+role,
        [field]:field==='member_ids'?[ID]:ID};
      const x={...base,assignments:[...base.assignments,separate],
        presence_anchor_report:{id:ID,report:null}};
      assert.throws(()=>newW02(x),TypeError);
    }
    console.log('N5 nine native identity/source shape refusals and six ambiguous ordinary role refusals');
  });
}
