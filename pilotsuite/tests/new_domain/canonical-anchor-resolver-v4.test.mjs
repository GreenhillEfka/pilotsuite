import test from 'node:test';
import assert from 'node:assert/strict';
export function registerCanonicalAnchorResolverV4Tests(hostV3,oldResolve,hostV4,resolve,fixture){
  const copy=()=>structuredClone(fixture),MEMBER='fictive-isolated-anchor-report',ENTITY='binary_sensor.fictive_anchor_report';
  const make=(state,extra={},attrs={},host=hostV4)=>{
    const f=copy();f.definition.presence_anchor_alias={member_id:MEMBER,entity_id:ENTITY};
    f.snapshot.presence_anchor_record={snapshot_id:f.snapshot.snapshot_id,entity:{entity_id:ENTITY,state,attributes:attrs},...extra};
    return host(f.definition,f.snapshot);
  };
  const altered=(zone,changes)=>({...zone,presence_anchor_report:{...zone.presence_anchor_report,
    report:{...zone.presence_anchor_report.report,...changes}}});
  test('exact five prior C5 single-field malformed canonical off reports V3 accepted, V4 rejects, original genuine report untouched',()=>{
    const zone=make('off'),report=zone.presence_anchor_report.report;
    assert.equal(resolve(zone).report,report);assert.equal(resolve(zone).display_state,'off');
    for(const changes of [{numeric:0},{brightnessPct:150},{unit:' '},{source_id:7},{reported_at:''}]){
      const malformed=altered(zone,changes);
      assert.equal(oldResolve(malformed).display_state,'off');
      assert.equal(oldResolve(malformed).report,malformed.presence_anchor_report.report);
      assert.throws(()=>resolve(malformed),TypeError);
      assert.equal(zone.presence_anchor_report.report,report);
    }
    assert.equal(resolve(zone).report,report);
  });
  test('valid actual canonical reports with source/time null, exact signed zero, state/report normalization edge cases retain original object (48)',()=>{
    let n=0;
    for(const [state,numeric,brightnessPct] of [
      ['off',0,-0],['on',5,100],['-0.00',-0,-0],['0',0,1],
      ['1e-10000',0,25],['1.2e2',120,25],['unknown',0,0],['unavailable',-0,100],
      [null,0,50],['',null,null],['arbitrary',0,0],['-0',0,Infinity]
    ])for(const [source_id,reported_at,unit] of [[null,null,null],['source-fixture','2030-02-01T10:00:00Z','lx'],
       [null,'reported-literal',' '],['source-fixture',null,'min']]){
      const raw={numeric,brightnessPct,source_id,reported_at},attrs={unit_of_measurement:unit};
      const z=make(state,raw,attrs),old=make(state,raw,attrs,hostV3),report=z.presence_anchor_report.report;
      assert.deepEqual(z,old);assert.equal(JSON.stringify(z),JSON.stringify(old));
      const before=structuredClone(z),actual=resolve(z);
      assert.equal(actual.report,report);assert.equal(actual.display_state,state==='on'||state==='off'?state:null);
      assert.equal(actual.status,state==='on'||state==='off'?'reported':state==='unavailable'?'unavailable':'unknown');
      assert.deepEqual(actual,oldResolve(old));
      assert.ok(Object.is(actual.report.numeric,old.presence_anchor_report.report.numeric));
      assert.ok(Object.is(actual.report.brightnessPct,old.presence_anchor_report.report.brightnessPct));
      assert.deepEqual(z,before);n++;
    }assert.equal(n,48);
  });
  test('idempotence rejects noncanonical repaired/underflow representations without replacing report (14)',()=>{
    const cases=[
      ['off',{numeric:-0}],['off',{brightnessPct:NaN}],['off',{brightnessPct:Infinity}],['off',{brightnessPct:-1}],
      ['off',{unit:''}],['off',{unit:'lx '}],['off',{numeric:undefined}],['off',{source_id:undefined}],
      ['off',{reported_at:undefined}],['unknown',{numeric:0}],['unknown',{brightnessPct:0}],
      ['1e-10000',{numeric:0}],['-1e-10000',{numeric:-0}],['0',{numeric:'0'}]
    ];
    for(const [state,change] of cases){
      const z=make(state),r=z.presence_anchor_report.report;
      const malformed=altered(z,change),before=structuredClone(malformed);
      assert.throws(()=>resolve(malformed),TypeError);
      assert.deepEqual(malformed,before);assert.equal(resolve(z).report,r);
    }
  });
  test('legacy omission and explicit neutral declaration unchanged, canonical zero representations not repaired or copied',()=>{
    assert.deepEqual(resolve({}),oldResolve({}));assert.deepEqual(resolve({}),{declared:false});
    const f=copy();f.definition.presence_anchor_alias=null;
    const nil=hostV4(f.definition,f.snapshot),oldNil=hostV3(f.definition,f.snapshot);
    assert.deepEqual(nil,oldNil);assert.deepEqual(resolve(nil),oldResolve(oldNil));
    f.definition.presence_anchor_alias={member_id:MEMBER,entity_id:ENTITY};
    const noReport=hostV4(f.definition,f.snapshot),oldNoReport=hostV3(f.definition,f.snapshot);
    assert.deepEqual(noReport,oldNoReport);assert.deepEqual(resolve(noReport),oldResolve(oldNoReport));
    const neg=make('-0.00',{numeric:-0}),negReport=neg.presence_anchor_report.report;
    assert.ok(Object.is(negReport.numeric,-0));assert.equal(resolve(neg).report,negReport);
    const lit=make('off',{brightnessPct:-0}),brightness=lit.presence_anchor_report.report;
    assert.ok(Object.is(brightness.brightnessPct,-0));assert.equal(resolve(lit).report,brightness);
  });
}
