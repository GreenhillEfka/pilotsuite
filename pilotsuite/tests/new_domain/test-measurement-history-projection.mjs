import test from 'node:test';
import assert from 'node:assert/strict';

/* All tests use actual W02 V2 projection for the current zone/member binding.
 * Historical records are entirely invented, explicitly normalized samples. */
export function registerMeasurementHistoryTests(projectZoneRoleReferences,projectMeasurementHistory){
  const SNAP='snapshot-history-example';
  const Z='zone-example';
  const REV=7;
  const TEMP='sensor.temperature_example';
  const LUX='sensor.lux_group_example';
  const LS='sensor.lux_input_example';
  const P='binary_sensor.presence_example';
  const AUX='sensor.aux_lux_example';
  // Distinct microseconds within the same millisecond are intentional.
  const START=1800000000000000;
  const END=START+20;
  const scoped=(module_id,extra={})=>({zone_id:Z,revision:REV,module_id,...extra});
  function rawZone(){
    return {
      zone_id:Z,revision:REV,snapshot_id:SNAP,
      memberships:[
        {id:TEMP,basis:['direct']},{id:LUX,basis:['effective']},{id:LS,basis:['direct']},
        {id:P,basis:['direct']},{id:AUX,basis:[]}
      ],
      members:[
        {id:TEMP,snapshot_id:SNAP,state:'21.5',numeric:21.5,unit:'°C',source_id:'current-report-source',reported_at:'2030-01-03T03:04:05.001002Z'},
        {id:LUX,snapshot_id:SNAP,state:'0.00',numeric:0,unit:'lx'},
        {id:LS,snapshot_id:SNAP,state:'9',numeric:9,unit:'lx'},
        {id:P,snapshot_id:SNAP,state:'off'},
        {id:AUX,snapshot_id:SNAP,state:'99',numeric:99,unit:'lx'}
      ],
      modules:[scoped('overview'),scoped('other-module')],
      assignments:[
        scoped(null,{role:'presence',reference_id:'main-presence',member_ids:[P],report_member_id:P}),
        scoped('overview',{role:'lux',reference_id:'lux-selected',member_ids:[LS],report_member_id:LUX})
      ]
    };
  }
  function context(){
    return {scope:{zone_id:Z,revision:REV,snapshot_id:SNAP,module_id:'overview'},
      member_id:TEMP,reference_id:null,source_id:'history-source-example',unit:'°C',time_basis:'unix_epoch_us'};
  }
  function fixture(source=rawZone(),ctx=context()){
    return {zone:projectZoneRoleReferences(source),context:ctx,
      window:{start_us:START,end_us:END},coverage:[],samples:[],carry_in:null};
  }
  function b(ctx,from,to,status='covered'){
    return {context:structuredClone(ctx),start_us:START+from,end_us:START+to,status};
  }
  function sample(ctx,sample_id,offset,value,status='recorded',unit=ctx.unit){
    return {context:structuredClone(ctx),sample_id,timestamp_us:START+offset,status,value,unit};
  }
  function fill(x){x.coverage=[b(x.context,0,20)];return x;}
  function show(x){return projectMeasurementHistory(x);}
  function spans(out){return out.segments.map(s=>s.point_indices);}
  function assertNeutralCurrent(out){
    assert.notEqual(out.current_report.status,'reported_numeric');
    assert.ok(out.current_report.report===null||out.current_report.report.numeric===null);
  }
  function reject(x,pattern){assert.throws(()=>show(x),{name:'TypeError',message:pattern});}

  test('actual inclusive window endpoints, zero and microsecond timestamps retained, current separate from last',()=>{
    const x=fill(fixture()),c=x.context;
    x.samples=[sample(c,'last',20,17.2),sample(c,'first',0,0),sample(c,'micro',1,12.5),sample(c,'micro-next',2,14)];
    const out=show(x);
    assert.equal(out.schema,'pilotsuite.passive-measurement-history/1');
    assert.equal(out.binding,'declared_zone_member');
    assert.deepEqual(out.context,c);
    assert.deepEqual(out.points.map(p=>[p.sample_id,p.timestamp_us,p.value,p.unit]),[
      ['first',START,0,'°C'],['micro',START+1,12.5,'°C'],['micro-next',START+2,14,'°C'],
      ['last',END,17.2,'°C']
    ]);
    assert.deepEqual(spans(out),[[0,1,2,3]]);
    assert.deepEqual(out.last_recorded_point,{timestamp_us:END,value:17.2,unit:'°C',sample_ids:['last']});
    assert.equal(out.current_report.status,'reported_numeric');
    assert.equal(out.current_report.report.numeric,21.5);
    assert.equal(out.current_report.report.reported_at,'2030-01-03T03:04:05.001002Z');
    assert.equal(out.current_report.report.source_id,'current-report-source');
    assert.equal(out.points.length,4); // no inserted current observation
  });
  test('carry-in is strictly earlier context only, no plotted or last point if actual in-window history is absent',()=>{
    const x=fill(fixture()),c=x.context;
    x.carry_in=sample(c,'earlier',-1,18.75);
    let out=show(x);
    assert.deepEqual(out.carry_in,{sample_id:'earlier',timestamp_us:START-1,status:'recorded',value:18.75,unit:'°C'});
    assert.deepEqual(out.points,[]);assert.deepEqual(spans(out),[]);assert.equal(out.last_recorded_point,null);
    assert.equal(out.current_report.report.numeric,21.5);
    x.samples=[sample(c,'actual',0,19)];
    out=show(x);
    assert.deepEqual(spans(out),[[0]]);
    assert.equal(out.last_recorded_point.value,19);
    assert.equal(out.points.length,1);
    x.carry_in=sample(c,'prior-unknown',-1,null,'unknown',null);
    out=show(x);
    assert.equal(out.carry_in.status,'unknown');assert.equal(out.last_recorded_point.value,19);
  });
  test('no declared coverage is a gap: supplied actual points remain separate, not a connected line',()=>{
    const x=fixture(),c=x.context;
    x.samples=[sample(c,'a',0,1),sample(c,'b',10,0),sample(c,'c',20,3)];
    const out=show(x);
    assert.deepEqual(out.coverage,[{start_us:START,end_us:END,status:'not_declared'}]);
    assert.deepEqual(spans(out),[[0],[1],[2]]);
    assert.equal(out.last_recorded_point.value,3);
  });
  test('complete contiguous declared spans connect actual points, never generate intermediate points',()=>{
    const x=fixture(),c=x.context;
    x.coverage=[b(c,11,20),b(c,5,11),b(c,0,5)];
    x.samples=[sample(c,'a',1,3),sample(c,'b',6,7),sample(c,'c',19,2)];
    const out=show(x);
    assert.deepEqual(spans(out),[[0,1,2]]);
    assert.deepEqual(out.points.map(p=>p.timestamp_us),[START+1,START+6,START+19]);
    assert.equal(out.coverage.length,3);
    assert.equal(out.points.length,3);
  });
  test('unknown, unavailable and unmentioned duration each break any proposed line, actual point in gap remains visible',()=>{
    const x=fixture(),c=x.context;
    x.coverage=[b(c,0,4),b(c,4,8,'unknown'),b(c,8,11),b(c,11,14,'unavailable'),b(c,16,20)];
    x.samples=[sample(c,'a',0,1),sample(c,'b',4,2),sample(c,'uncertain',6,8),sample(c,'d',8,3),
      sample(c,'e',11,4),sample(c,'f',14,5),sample(c,'g',16,6),sample(c,'h',20,7)];
    const out=show(x);
    assert.deepEqual(spans(out),[[0,1],[2],[3,4],[5],[6,7]]);
    assert.deepEqual(out.coverage.map(s=>s.status),['covered','unknown','covered','unavailable','not_declared','covered']);
    assert.equal(out.points[2].value,8); // actual recorded value, not inferred continuity
  });
  test('explicit unknown/unavailable/missing sample in covered time breaks line and carries no numeric point',()=>{
    const x=fill(fixture()),c=x.context;
    x.samples=[sample(c,'a',1,1),sample(c,'u1',2,null,'unknown',null),sample(c,'b',3,2),
      sample(c,'u2',4,null,'unavailable'),sample(c,'d',5,0),sample(c,'m',6,null,'missing',null),sample(c,'e',7,3)];
    const out=show(x);
    assert.deepEqual(spans(out),[[0],[1],[2],[3]]);
    assert.deepEqual(out.points.map(p=>p.value),[1,2,0,3]);
    assert.deepEqual(out.gaps.map(g=>[g.status,g.timestamp_us]),[['unknown',START+2],['unavailable',START+4],['missing',START+6]]);
    assert.ok(out.gaps.every(g=>!Object.hasOwn(g,'value')));
  });
  test('single actual point visible even in unknown coverage, later missing record does not become last numeric point',()=>{
    const x=fixture(),c=x.context;
    x.coverage=[b(c,0,20,'unknown')];
    x.samples=[sample(c,'only',9,0),sample(c,'later-missing',20,null,'missing',null)];
    const out=show(x);
    assert.deepEqual(spans(out),[[0]]);
    assert.deepEqual(out.last_recorded_point,{timestamp_us:START+9,value:0,unit:'°C',sample_ids:['only']});
    assert.equal(out.points.length,1);assert.equal(out.gaps.length,1);
  });
  test('all records unknown or missing, no invented point even when current State is readable',()=>{
    const x=fill(fixture()),c=x.context;
    x.samples=[sample(c,'a',0,null,'unknown',null),sample(c,'b',20,null,'missing',null)];
    const out=show(x);
    assert.deepEqual(out.points,[]);assert.deepEqual(out.segments,[]);
    assert.equal(out.last_recorded_point,null);
    assert.equal(out.current_report.report.numeric,21.5);
  });
  test('exact duplicate record deduplicates, agreeing same-time distinct IDs remain actual records and last descriptor lists both',()=>{
    const x=fill(fixture()),c=x.context;
    const first=sample(c,'a',1,1),last=sample(c,'b',20,0),other=sample(c,'c',20,0);
    x.samples=[first,structuredClone(first),other,last,structuredClone(last)];
    const out=show(x);
    assert.deepEqual(out.points.map(p=>p.sample_id),['a','b','c']);
    assert.deepEqual(spans(out),[[0,1,2]]);
    assert.deepEqual(out.last_recorded_point,{timestamp_us:END,value:0,unit:'°C',sample_ids:['b','c']});
  });
  test('same sample ID changed time/value/status or signed numeric zero is conflicting, no first chosen',()=>{
    const x=fixture(),c=x.context;
    const original=sample(c,'a',1,0);
    for(const different of [
      sample(c,'a',2,0),sample(c,'a',1,1),sample(c,'a',1,null,'unknown',null),sample(c,'a',1,-0)
    ]){
      x.samples=[original,different];reject(x,/conflicting duplicate sample identity/);
    }
    const negative=sample(c,'neg',2,-0);x.samples=[negative,structuredClone(negative)];
    const out=show(x);assert.equal(out.points.length,1);assert.ok(Object.is(out.points[0].value,-0));
  });
  test('contradictory distinct records at exact same timestamp reject, including missing vs recorded',()=>{
    const x=fixture(),c=x.context;
    for(const different of [sample(c,'b',1,2),sample(c,'b',1,null,'unknown',null)]){
      x.samples=[sample(c,'a',1,1),different];reject(x,/contradictory samples at the same exact timestamp/);
    }
    x.samples=[sample(c,'a',1,null,'unknown',null),sample(c,'b',1,null,'unavailable',null)];
    reject(x,/contradictory samples at the same exact timestamp/);
    x.samples=[sample(c,'a',1,null,'unknown',null),sample(c,'b',1,null,'unknown',null)];
    assert.equal(show(x).gaps.length,2);
  });
  test('unit consistency, finite value, and recorded vs gap must be explicit without conversion',()=>{
    const x=fixture(),c=x.context;
    for(const invalid of [
      sample(c,'a',1,0,'recorded','°F'),sample(c,'a',1,0,'recorded',null),
      sample(c,'a',1,Infinity),sample(c,'a',1,NaN),sample(c,'a',1,'0'),
      sample(c,'a',1,null),sample(c,'a',1,0,'missing',null),sample(c,'a',1,null,'unknown','lx'),
      sample(c,'a',1,1,'inferred')
    ]){
      x.samples=[invalid];assert.throws(()=>show(x),TypeError);
    }
  });
  test('in-window samples, prior context and timestamps reject inconsistent range or unsafe precision',()=>{
    const x=fixture(),c=x.context;
    for(const offset of [-1,21,0.5,Number.MAX_SAFE_INTEGER]){
      x.samples=[sample(c,'outside',offset,1)];assert.throws(()=>show(x),TypeError);
    }
    x.samples=[];x.window.end_us=x.window.start_us;reject(x,/positive time span/);
    x.window.end_us=END;x.carry_in=sample(c,'earlier',0,5);reject(x,/strictly before/);
    x.carry_in=sample(c,'shared-id',-1,5);x.samples=[sample(c,'shared-id',0,5)];
    reject(x,/carry-in reuses/);
  });
  test('coverage outside window, zero-width, overlap or malformed declarations reject; adjacent bounds are valid',()=>{
    const x=fixture(),c=x.context;
    for(const rows of [
      [b(c,-1,5)],[b(c,0,21)],[b(c,8,8)],[b(c,0,10),b(c,5,20)],
      [b(c,0,10),b(c,0,10)],[b(c,0,10,'inferred')]
    ]){
      x.coverage=rows;assert.throws(()=>show(x),TypeError);
    }
    x.coverage=[b(c,0,10),b(c,10,20,'unknown')];
    assert.deepEqual(show(x).coverage.map(s=>s.status),['covered','unknown']);
  });
  test('exact explicit module reference accepts its designated report or member, not unrelated same-unit member',()=>{
    for(const member_id of [LUX,LS]){
      const c={...context(),member_id,reference_id:'lux-selected',unit:'lx'};
      const x=fill(fixture(rawZone(),c));
      x.samples=[sample(c,'lux-record',5,0)];
      const out=show(x);
      assert.equal(out.binding,'declared_module_reference');
      assert.equal(out.context.member_id,member_id);
      assert.equal(out.points[0].value,0);
      assert.equal(out.current_report.report.id,member_id);
      assert.equal(out.current_report.report.numeric,member_id===LUX?0:9);
    }
    const c={...context(),member_id:AUX,reference_id:'lux-selected',unit:'lx'};
    reject(fixture(rawZone(),c),/outside explicitly requested reference/);
    const absent={...context(),member_id:LUX,reference_id:'not-declared',unit:'lx'};
    reject(fixture(rawZone(),absent),/undeclared reference/);
  });
  test('candidate of an ambiguous or nonselected module reference is not an implicit binding',()=>{
    let z=rawZone();
    z.assignments.push(scoped('overview',{role:'lux',reference_id:'second-lux',member_ids:[AUX],report_member_id:AUX}));
    const c={...context(),member_id:LUX,reference_id:'lux-selected',unit:'lx'};
    assert.equal(projectZoneRoleReferences(z).modules.find(m=>m.module_id==='overview').roles.lux.status,'ambiguous');
    reject(fixture(z,c),/no selected module binding/);
    z=rawZone();
    const wrongModule={...c,scope:{...c.scope,module_id:'other-module'}};
    reject(fixture(z,wrongModule),/no selected module binding/);
    // Membership-only history is valid when explicitly requested, without
    // claiming an absent module role or picking a candidate.
    const membershipOnly={...wrongModule,reference_id:null};
    const out=show(fixture(z,membershipOnly));
    assert.equal(out.binding,'declared_zone_member');
    assert.equal(out.context.reference_id,null);
  });
  test('known unavailable selected reference retains identity, no current inference into historical known point',()=>{
    const z=rawZone();z.members=z.members.filter(m=>m.id!==LUX);
    const c={...context(),member_id:LUX,reference_id:'lux-selected',unit:'lx'};
    const x=fill(fixture(z,c));
    x.samples=[sample(c,'history-valid',7,0)];
    const out=show(x);
    assert.equal(out.binding,'declared_module_reference');
    assert.equal(out.current_report.status,'not_supplied');
    assert.equal(out.current_report.report,null);
    assert.equal(out.points[0].value,0);
    assert.equal(out.last_recorded_point.timestamp_us,START+7);
  });
  test('same source IDs with changed context cannot attach history, coverage or prior carry-in',()=>{
    const alterations=[
      c=>c.scope.zone_id='other-zone', c=>c.scope.revision='7',
      c=>c.scope.snapshot_id='other-snapshot',c=>c.scope.module_id='other-module',
      c=>c.member_id=AUX,c=>c.reference_id='lux-selected',c=>c.source_id='other-source',
      c=>c.unit='°F',c=>c.time_basis='millisecond'
    ];
    for(const mutate of alterations){
      for(const location of ['sample','coverage','carry']){
        const x=fill(fixture()),c=x.context;
        x.samples=[sample(c,'a',1,0)];
        x.carry_in=sample(c,'before',-1,2);
        mutate(location==='sample'?x.samples[0].context:location==='coverage'?x.coverage[0].context:x.carry_in.context);
        assert.throws(()=>show(x),TypeError);
      }
    }
    let x=fixture();x.context.scope.snapshot_id='foreign';reject(x,/does not match explicit scope/);
    x=fixture();x.context.scope.revision='7';reject(x,/does not match explicit scope/);
    x=fixture();x.context.scope.module_id='foreign';reject(x,/undeclared module/);
    x=fixture();x.context.member_id='foreign';reject(x,/outside declared zone membership/);
  });
  test('actual current wrong unit, unknown, unavailable and W02v2 underflow remain independent from history',()=>{
    let z=rawZone();Object.assign(z.members.find(m=>m.id===TEMP),{state:'70',numeric:70,unit:'°F'});
    let x=fill(fixture(z)),c=x.context;x.samples=[sample(c,'history',20,20)];
    let out=show(x);
    assert.equal(out.current_report.status,'unit_mismatch');
    assert.equal(out.current_report.same_unit,false);assert.equal(out.current_report.report.numeric,70);
    assert.equal(out.current_report.report.unit,'°F');assert.equal(out.last_recorded_point.value,20);
    for(const state of ['unknown','unavailable','1e-9999']){
      z=rawZone();Object.assign(z.members.find(m=>m.id===TEMP),{state,numeric:0});
      x=fill(fixture(z));x.samples=[sample(x.context,'actual',20,0)];
      out=show(x);assertNeutralCurrent(out);
      assert.equal(out.current_report.status,state==='1e-9999'?'non_numeric':state);
      assert.equal(out.current_report.report.state,state);
      assert.equal(out.points.length,1);assert.equal(out.last_recorded_point.value,0);
    }
  });
  test('projected scope shape rejects mixed current member snapshot, duplicate membership or observation, no raw source bypass',()=>{
    let x=fixture();x.zone=structuredClone(x.zone);x.zone.members[0].snapshot_id='different';reject(x,/mixed current observation snapshot/);
    x=fixture();x.zone=structuredClone(x.zone);x.zone.memberships.push(x.zone.memberships[0]);reject(x,/duplicate projected identity/);
    x=fixture();x.zone=structuredClone(x.zone);x.zone.members.push(x.zone.members[0]);reject(x,/duplicate projected identity/);
    x=fixture();x.zone=rawZone();reject(x,/unexpected or missing record fields/);
    x=fixture();x.samples=[{...sample(x.context,'a',2,1),extra:'not supplied field'}];reject(x,/unexpected or missing record fields/);
  });
  test('cumulative energy values are actual points only; no fabricated consumption, sum, rate, or estimate',()=>{
    const z=rawZone(),energy='sensor.energy_counter_example';
    z.memberships.push({id:energy,basis:['direct']});
    z.members.push({id:energy,snapshot_id:SNAP,state:'1008.5',numeric:1008.5,unit:'kWh'});
    const c={...context(),member_id:energy,unit:'kWh'};
    const x=fill(fixture(z,c));
    x.samples=[sample(c,'counter-a',0,1000),sample(c,'counter-b',20,1005)];
    const out=show(x);
    assert.deepEqual(out.points.map(p=>p.value),[1000,1005]);
    assert.equal(out.last_recorded_point.value,1005);
    assert.equal(out.current_report.report.numeric,1008.5);
    for(const key of ['total','energy_delta','consumption','rate','estimate']) assert.equal(Object.hasOwn(out,key),false);
  });
  test('projection is detached and immutable, canonical independent of record and coverage order',()=>{
    const x=fixture(),c=x.context;
    x.coverage=[b(c,10,20),b(c,0,10)];
    x.samples=[sample(c,'last',20,2),sample(c,'first',0,1)];
    x.carry_in=sample(c,'preceding',-1,0);
    const before=JSON.stringify(x),out=show(x),copy=structuredClone(x);
    assert.equal(JSON.stringify(x),before);
    assert.deepEqual(out,show({...copy,samples:[...copy.samples].reverse(),coverage:[...copy.coverage].reverse()}));
    const seen=JSON.stringify(out);
    x.samples[0].value=44;x.context.scope.module_id='changed';
    x.coverage[0].status='unknown';x.carry_in.value=99;
    assert.equal(JSON.stringify(out),seen);
    for(const v of [out,out.context,out.context.scope,out.window,out.coverage,out.coverage[0],out.points,
      out.points[0],out.segments[0],out.segments[0].point_indices,out.carry_in,out.current_report.report])
      assert.equal(Object.isFrozen(v),true);
  });
}
