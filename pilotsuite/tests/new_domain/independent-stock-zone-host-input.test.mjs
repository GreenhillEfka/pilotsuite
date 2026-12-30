import test from 'node:test';
import assert from 'node:assert/strict';

export function registerIndependentStockHostInput({prepare,host,w02}){
  const A='binary_sensor.synthetic_native_a',B='binary_sensor.synthetic_native_b';
  const Z='explicit-stable-zone-a',S='declared-snapshot-unique',T='fictitious-direct-tag-a';
  const E=['binary_sensor.fictional_source','binary_sensor.fictional_report','light.fictional_light','sensor.fictional_lux','sensor.fictional_optional'];
  const M=['stable-motion','stable-group-report','stable-light','stable-lux','stable-optional'];
  const mods=['lighting','second-module'];
  const assignment=(module_id,role,reference_id,member_ids,report_member_id)=>({module_id,role,reference_id,member_ids,report_member_id});
  const initialAssignments=()=>[
    assignment(null,'presence','ref-presence',[M[0]],M[1]),
    assignment('lighting','light','ref-light',[M[2]],M[2]),
    assignment('lighting','lux','ref-lux',[M[3]],M[3]),
    assignment('second-module','lux','ref-lux',[M[3]],M[3])
  ];
  function fixture(){
    const members=[
      {id:E[0],name:'Same name',state:'on',motionEligible:true},
      {id:E[1],name:'Same name',state:'off'},
      {id:E[2],name:'Same name',state:'on',brightnessPct:0,unit:null},
      {id:E[3],name:'Same name',state:'-0.0',numeric:-0,unit:'lx'},
      {id:E[4],name:'Same name'}
    ];
    const zone={id:A,tag:T,name:'Same zone',presence:'on',members};
    const other={id:B,tag:'fictitious-other-tag',name:'Same zone',presence:'off',members:[
      {id:E[3],name:'Same name',state:'7',numeric:7,unit:'lx'}
    ]};
    return {
      stock_projection:{status:'current',zones:[other,zone],selected:{anchor:A,tag:T,member:members[1],visual_id:'do-not-use'}},
      scope:{anchor:A,tag:T,zone_id:Z,revision:-0,snapshot_id:S},
      member_aliases:E.map((entity_id,i)=>({member_id:M[i],entity_id,basis:['direct']})),
      module_ids:mods.slice(),assignments:initialAssignments()
    };
  }
  const zone=input=>input.stock_projection.zones.find(z=>z.id===input.scope.anchor);
  const member=(result,id)=>result.members.find(m=>m.id===id);
  const role=(result,m='lighting',r='lux')=>result.modules.find(x=>x.module_id===m).roles[r];
  function actual(input){
    const value=prepare(input);
    assert.equal(value.schema,'pilotsuite.passive-stock-zone-input/1');
    assert.equal(value.status,'prepared');assert.equal(value.reason,null);
    return {value,projection:host(value.definition,value.snapshot)};
  }
  function held(input,reason){
    const result=prepare(input);
    assert.equal(result.schema,'pilotsuite.passive-stock-zone-input/1');
    assert.equal(result.status,'hold');assert.equal(result.reason,reason);
    assert.equal(result.scope,null);assert.equal(result.definition,null);assert.equal(result.snapshot,null);
    assert.equal(result.stock_zone,null);assert.deepEqual(result.stock_member_links,[]);
    assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.stock_member_links));
    return result;
  }

  test('Q1 independently declared exact native input oracle and actual W02 carry explicit IDs, group report and signed zero unchanged',()=>{
    const input=fixture(),{value,projection}=actual(input),z=zone(input);
    const expectedDefinition={zone_id:Z,revision:-0,
      memberships:E.map((entity_id,i)=>({member_id:M[i],entity_id,basis:['direct']})),
      module_ids:mods.slice(),assignments:initialAssignments()};
    const expectedSnapshot={snapshot_id:S,records:[
      {snapshot_id:S,entity:{entity_id:E[0],state:'on'}},
      {snapshot_id:S,entity:{entity_id:E[1],state:'off'}},
      {snapshot_id:S,entity:{entity_id:E[2],state:'on',attributes:{unit_of_measurement:null}},brightnessPct:0},
      {snapshot_id:S,entity:{entity_id:E[3],state:'-0.0',attributes:{unit_of_measurement:'lx'}},numeric:-0}
    ]};
    assert.deepEqual(value.definition,expectedDefinition);assert.deepEqual(value.snapshot,expectedSnapshot);
    assert.deepEqual(projection,host(expectedDefinition,expectedSnapshot));
    const direct={zone_id:Z,revision:-0,snapshot_id:S,
      memberships:M.map(id=>({id,basis:['direct']})),
      members:[{id:M[0],snapshot_id:S,state:'on'},{id:M[1],snapshot_id:S,state:'off'},
        {id:M[2],snapshot_id:S,state:'on',unit:null,brightnessPct:0},{id:M[3],snapshot_id:S,state:'-0.0',numeric:-0,unit:'lx'}],
      modules:mods.map(module_id=>({zone_id:Z,revision:-0,module_id})),
      assignments:initialAssignments().map(a=>({zone_id:Z,revision:-0,...a}))};
    assert.deepEqual(projection,w02(direct));
    assert.ok(Object.is(projection.revision,-0));assert.ok(Object.is(member(projection,M[3]).numeric,-0));
    assert.equal(projection.presence.report_member_id,M[1]);assert.equal(member(projection,M[1]).state,'off');
    assert.equal(role(projection).status,'known');assert.equal(role(projection,'second-module').status,'known');
    assert.strictEqual(projection.modules[0].roles.presence,projection.presence);
    assert.strictEqual(projection.modules[1].roles.presence,projection.presence);
    assert.equal(member(projection,M[4]),undefined);
    assert.ok(projection.members.every(row=>row.source_id===null&&row.reported_at===null));
    assert.strictEqual(value.stock_zone,z);
    assert.equal(value.stock_member_links.length,E.length);
    value.stock_member_links.forEach((v,i)=>{assert.equal(v.member_id,M[i]);assert.strictEqual(v.stock_member,z.members[i]);});
  });

  test('Q2 explicit roster/reference permutations and same source set, no labels chosen by order or inferred role',()=>{
    const base=fixture();
    base.assignments.push(assignment('second-module','light','explicit-two-source',[M[2],M[1]],M[2]));
    base.assignments.push(assignment('lighting','light','explicit-two-source',[M[1],M[2]],M[2]));
    const one=actual(base).projection;
    assert.equal(role(one,'lighting','light').status,'ambiguous');
    assert.equal(role(one,'second-module','light').status,'known');
    const changed=fixture();
    changed.assignments=base.assignments.slice().reverse().map(a=>({...a,member_ids:a.member_ids.slice().reverse()}));
    changed.member_aliases.reverse();changed.module_ids.reverse();zone(changed).members.reverse();
    changed.stock_projection.zones.reverse();
    const two=actual(changed);
    assert.deepEqual(two.projection,one);
    const actualById=new Map(zone(changed).members.map(m=>[m.id,m]));
    two.value.stock_member_links.forEach(link=>assert.strictEqual(link.stock_member,actualById.get(link.entity_id)));
    changed.assignments=[];changed.module_ids=mods.slice();
    const abs=actual(changed).projection;
    assert.equal(abs.presence.status,'absent');assert.ok(abs.modules.every(m=>m.roles.light.status==='absent'&&m.roles.lux.status==='absent'));
  });

  test('Q3 actual Host/W02 typed-value seam: supplied raw value fields exact, zero/unknown and underflow qualification remain original W02',()=>{
    const cases=[
      {state:'0',numeric:0,unit:'lx',expected:0,status:'known'},
      {state:'-0',numeric:-0,unit:'lx',expected:-0,status:'known'},
      {state:'0e-400',numeric:0,unit:'lx',expected:0,status:'known'},
      {state:'1e-400',numeric:0,unit:'lx',expected:null,status:'unavailable'},
      {state:'-1e-400',numeric:-0,unit:'lx',expected:null,status:'unavailable'},
      {state:'7',numeric:7,unit:'lx',expected:7,status:'known'},
      {state:'7',numeric:0,unit:'lx',expected:null,status:'unavailable'},
      {state:'-3',numeric:-3,unit:'lx',expected:-3,status:'unavailable'},
      {state:'7',numeric:7,unit:'°C',expected:7,status:'unavailable'},
      {state:'7',numeric:7,unit:' lx',expected:7,status:'unavailable'},
      {state:'?',numeric:0,unit:'lx',expected:null,status:'unavailable'},
      {state:'unknown',numeric:0,unit:'lx',expected:null,status:'unavailable'},
      {state:'unavailable',numeric:0,unit:'lx',expected:null,status:'unavailable'},
      {state:null,numeric:0,unit:'lx',expected:null,status:'unavailable'},
      {state:'',numeric:0,unit:'lx',expected:null,status:'unavailable'},
      {state:'0',numeric:null,unit:'lx',expected:null,status:'unavailable'}
    ];
    for(const c of cases){
      const input=fixture(),z=zone(input),target=z.members[3];
      target.state=c.state;target.numeric=c.numeric;target.unit=c.unit;
      const {value,projection}=actual(input);
      const raw=value.snapshot.records.find(r=>r.entity.entity_id===E[3]);
      assert.equal(raw.entity.state,c.state);assert.ok(Object.is(raw.numeric,c.numeric));
      assert.equal(raw.entity.attributes.unit_of_measurement,c.unit);
      assert.ok(Object.is(member(projection,M[3]).numeric,c.expected));
      assert.equal(role(projection).status,c.status);
    }
    const brightnessCases=[
      ['on',0,0],['off',0,0],['on',100,100],['on',101,null],['on',-1,null],
      ['unknown',0,null],['unavailable',40,null],[null,0,null]
    ];
    for(const [state,pct,expected] of brightnessCases){
      const input=fixture(),target=zone(input).members[2];target.state=state;target.brightnessPct=pct;
      const {value,projection}=actual(input);
      assert.equal(value.snapshot.records.find(r=>r.entity.entity_id===E[2]).brightnessPct,pct);
      assert.equal(member(projection,M[2]).brightnessPct,expected);
    }
    console.log('Q3 numeric/brightness cases',cases.length,brightnessCases.length);
  });

  test('Q4 same explicit member in two separately selected direct zones; omitted report stays omitted rather than borrowed or inferred',()=>{
    const base=fixture(),one=actual(base).projection;
    const foreign=base.stock_projection.zones[0];
    delete foreign.members[0].state; // this other selected zone has no supplied report
    const input={stock_projection:{...base.stock_projection,selected:{anchor:B,tag:foreign.tag,member:foreign.members[0]}},
      scope:{anchor:B,tag:foreign.tag,zone_id:'explicit-stable-zone-b',revision:'second-revision',snapshot_id:S},
      member_aliases:[{member_id:M[3],entity_id:E[3],basis:['direct']}],module_ids:['lighting'],
      assignments:[assignment('lighting','lux','other-lux',[M[3]],M[3])]};
    const two=actual(input);
    assert.equal(two.projection.zone_id,input.scope.zone_id);assert.equal(two.projection.revision,'second-revision');
    assert.deepEqual(two.projection.memberships,[{id:M[3],basis:['direct']}]);
    assert.deepEqual(two.value.snapshot.records,[]);assert.deepEqual(two.projection.members,[]);
    assert.equal(role(two.projection).reason,'REPORT_NOT_SUPPLIED');
    assert.strictEqual(two.value.stock_member_links[0].stock_member,foreign.members[0]);
    assert.ok(Object.is(member(one,M[3]).numeric,-0));
    foreign.members[0].state=null;
    const explicit=actual(input);
    assert.equal(explicit.value.snapshot.records.length,1);assert.equal(member(explicit.projection,M[3]).state,null);
    assert.equal(role(explicit.projection).reason,'REPORT_UNAVAILABLE');
  });

  test('Q5 exact original supplied ordinary data and opaque formatter refs; no unrelated metadata or timestamp access/creation',()=>{
    const input=fixture(),z=zone(input);
    let unrelatedReads=0;
    for(const m of z.members){
      for(const field of ['name','passiveDevice','source_id','reported_at','last_updated']){
        Object.defineProperty(m,field,{enumerable:true,configurable:true,get(){unrelatedReads++;return 'synthetic unused';}});
      }
      Object.freeze(m);
    }
    Object.freeze(z.members);Object.freeze(z);Object.freeze(input.stock_projection.selected);
    Object.freeze(input.stock_projection.zones);Object.freeze(input.stock_projection);
    Object.freeze(input.scope);input.member_aliases.forEach(a=>{Object.freeze(a.basis);Object.freeze(a)});Object.freeze(input.member_aliases);
    input.assignments.forEach(a=>{Object.freeze(a.member_ids);Object.freeze(a)});Object.freeze(input.assignments);
    Object.freeze(input.module_ids);Object.freeze(input);
    const {value,projection}=actual(input);
    assert.equal(unrelatedReads,0);
    assert.strictEqual(value.stock_zone,z);
    for(const link of value.stock_member_links){
      assert.strictEqual(link.stock_member,z.members.find(m=>m.id===link.entity_id));
    }
    assert.ok(value.snapshot.records.every(r=>!Object.hasOwn(r,'source_id')&&!Object.hasOwn(r,'reported_at')));
    assert.ok(projection.members.every(r=>r.source_id===null&&r.reported_at===null));
    assert.ok(Object.isFrozen(value)&&Object.isFrozen(value.definition)&&Object.isFrozen(value.snapshot)&&Object.isFrozen(value.stock_member_links));
  });

  test('Q6 closed ordinary neutral HOLD: wrong supplied selection/scope, missing aliases, inconsistent explicit refs or bad report type',()=>{
    const cases=[
      ['STOCK_NOT_CURRENT',i=>i.stock_projection.status='pending'],
      ['NO_CURRENT_SELECTION',i=>i.stock_projection.selected=null],
      ['STOCK_SELECTION_SCOPE_MISMATCH',i=>i.scope.tag='other'],
      ['STOCK_SELECTION_SCOPE_MISMATCH',i=>i.stock_projection.selected.anchor=B],
      ['STOCK_ZONE_SCOPE_NOT_UNIQUE',i=>i.stock_projection.zones.push({...zone(i),tag:'different-tag'})],
      ['STOCK_SELECTED_MEMBER_MISMATCH',i=>i.stock_projection.selected.member={...i.stock_projection.selected.member}],
      ['INVALID_EXPLICIT_SCOPE',i=>i.scope.zone_id=''],
      ['INVALID_EXPLICIT_SCOPE',i=>i.scope.revision=' padded '],
      ['INVALID_EXPLICIT_SCOPE',i=>delete i.scope.snapshot_id],
      ['MEMBER_ALIAS_COVERAGE_INCOMPLETE',i=>i.member_aliases.pop()],
      ['MEMBER_ALIAS_NOT_UNIQUE_OR_LOCAL',i=>i.member_aliases[4].entity_id='outside-roster'],
      ['MEMBER_ALIAS_NOT_UNIQUE_OR_LOCAL',i=>i.member_aliases[4].member_id=M[3]],
      ['MEMBER_ALIAS_NOT_UNIQUE_OR_LOCAL',i=>i.member_aliases[4].entity_id=E[3]],
      ['INVALID_EXPLICIT_MEMBERSHIP_BASIS',i=>i.member_aliases[0].basis=['effective']],
      ['INVALID_EXPLICIT_MEMBERSHIP_BASIS',i=>i.member_aliases[0].basis=['direct','effective']],
      ['DUPLICATE_STOCK_MEMBER',i=>zone(i).members.push({...zone(i).members[0]})],
      ['INVALID_EXPLICIT_MODULES',i=>i.module_ids.push('lighting')],
      ['INVALID_EXPLICIT_ASSIGNMENT',i=>i.assignments[0].module_id='lighting'],
      ['INVALID_EXPLICIT_ASSIGNMENT',i=>i.assignments[1].module_id='unlisted'],
      ['INVALID_EXPLICIT_ASSIGNMENT',i=>i.assignments[1].role='inferred'],
      ['ASSIGNMENT_MEMBER_NOT_LOCAL',i=>i.assignments[0].report_member_id='outside-roster'],
      ['ASSIGNMENT_MEMBER_NOT_LOCAL',i=>i.assignments[0].member_ids=['outside-roster']],
      ['CONFLICTING_EXPLICIT_REFERENCE',i=>i.assignments[3].report_member_id=M[0]],
      ['DUPLICATE_EXPLICIT_ASSIGNMENT',i=>i.assignments.push({...i.assignments[0]})],
      ['INVALID_STOCK_REPORT',i=>zone(i).members[3].numeric='0'],
      ['INVALID_STOCK_REPORT',i=>zone(i).members[3].numeric=NaN],
      ['INVALID_STOCK_REPORT',i=>zone(i).members[3].state={synthetic:'0'}],
      ['INVALID_STOCK_REPORT',i=>zone(i).members[3].unit=42],
    ];
    for(const [reason,change] of cases){
      const input=fixture();change(input);held(input,reason);
    }
    console.log('Q6 neutral hold cases',cases.length);
  });
}
