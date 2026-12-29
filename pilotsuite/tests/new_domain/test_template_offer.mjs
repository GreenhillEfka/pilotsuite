import assert from 'node:assert/strict';
import {test} from 'node:test';

export function registerTemplateOfferTests(offer, projectZone, describeCoverage) {
  const z = {zone_id:'zone-example', revision:7};
  const snapshot_id = 'snapshot-example';
  const baseModules = ['module-presence','module-A','module-B'];
  const member = (id,state,extra={}) => ({id,snapshot_id,state,...extra});
  const assignment = (module_id,role,reference_id,member_ids,report_member_id) =>
    ({...z,module_id,role,reference_id,member_ids,report_member_id});
  const raw = () => ({
    ...z,snapshot_id,
    memberships:['presence-source','presence-report','light-A','light-B','lux-A','lux-B']
      .map(id => ({id,basis:['direct']})),
    members:[member('presence-source','on'),member('presence-report','off'),
      member('light-A','on'),member('light-B','off'),
      member('lux-A','0',{numeric:0,unit:'lx'}),member('lux-B','7',{numeric:7,unit:'lx'})],
    modules:baseModules.map(module_id=>({...z,module_id})),
    assignments:[
      assignment(null,'presence','ref-presence',['presence-source'],'presence-report'),
      assignment('module-A','light','ref-light-A',['light-A'],'light-A'),
      assignment('module-B','light','ref-light-B',['light-B'],'light-B'),
      assignment('module-A','lux','ref-lux-A',['lux-A'],'lux-A'),
      assignment('module-B','lux','ref-lux-B',['lux-B'],'lux-B')
    ]
  });
  const resultFor = (role,abdeckung,rollenstand={Anwesenheit:'vorhanden',Licht:'vorhanden',Helligkeit:'vorhanden'}) =>
    describeCoverage({abdeckung,rollenstand,vorlage:{
      erforderlich:role==='presence'?['Anwesenheit']:role==='light'?['Anwesenheit','Licht']:['Helligkeit'],
      optional:role==='light'?['Helligkeit']:[]
    }});
  const input = (zone_projection=projectZone(raw()),module_role='light',module_id='module-A',abdeckung='luecke-belegt') => {
    const scope={...z,snapshot_id,module_id};
    return {scope,module_role,zone_projection,coverage:{scope:{...scope},module_role,
      result:resultFor(module_role,abdeckung)}};
  };
  const proposal = value => {
    assert.equal(value.reason,'DESCRIPTIVE_TEMPLATE_OFFERED');
    assert.equal(value.coverage_result.zustand,'belegte Lücke');
    assert.equal(value.proposal.user_review_required,true);
    assert.equal(value.proposal.metadata_only,true);
    assert.equal(value.proposal.template_version,1);
    assert.deepEqual(value.unresolved_roles,[]);
    return value.proposal;
  };
  const none = (value,reason) => {assert.equal(value.reason,reason);assert.equal(value.proposal,null);};
  test('T01 actual N3 custom/standard match preserved, never replacement despite suitable W02 references',()=>{
    for(const coverage of ['passend-individuell','passend-standard']) {
      const i=input(projectZone(raw()),'light','module-A',coverage),o=offer(i);
      none(o,'COVERAGE_MATCHES');
      assert.deepEqual(o.coverage_result,i.coverage.result);
    }
  });
  test('T02 actual N3 unclear or absent coverage is not a gap; explicit malformed result not accepted',()=>{
    for(const coverage of ['unknown',undefined,null]) {
      const i=input();i.coverage.result=resultFor('light',coverage);
      const o=offer(i);none(o,'COVERAGE_UNCLEAR');
      assert.deepEqual(o.coverage_result,i.coverage.result);
    }
    const i=input();i.coverage.result={zustand:'belegte Lücke',gruende:[]};
    none(offer(i),'COVERAGE_NOT_DECLARED');
  });
  test('T03 presence offer from exact shared declared report, not a sensor fallback or inferred helper',()=>{
    const i=input(projectZone(raw()),'presence','module-presence'),o=offer(i),p=proposal(o);
    assert.equal(p.template_id,'presence-with-followup');
    assert.deepEqual(p.required_references,[{role:'presence',reference_id:'ref-presence',report_member_id:'presence-report'}]);
    assert.deepEqual(p.optional_references,[]);
    assert.deepEqual(p.expected_parameters.map(x=>[x.kind,x.required]),[['reference',true],['duration',true]]);
    assert.deepEqual(p.expected_parameters[1].permitted_units,['s','min','h']);
    assert.equal(p.expected_helpers[0].kind,'boolean-state');
    assert.deepEqual(o.coverage_result,i.coverage.result);
  });
  test('T04 light offer uses shared presence and exact own light report; actual W02 zero lux is optional',()=>{
    const i=input(),p=proposal(offer(i));
    assert.equal(i.zone_projection.members.find(m=>m.id==='lux-A').numeric,0);
    assert.equal(i.zone_projection.modules.find(m=>m.module_id==='module-A').roles.lux.status,'known');
    assert.equal(p.template_id,'presence-driven-light');
    assert.deepEqual(p.required_references,[
      {role:'presence',reference_id:'ref-presence',report_member_id:'presence-report'},
      {role:'light',reference_id:'ref-light-A',report_member_id:'light-A'}]);
    assert.deepEqual(p.optional_references,[{role:'lux',reference_id:'ref-lux-A',report_member_id:'lux-A'}]);
    assert.deepEqual(p.expected_parameters.map(x=>[x.kind,x.required]),
      [['reference',true],['reference',true],['reference',false],['illuminance',false]]);
    assert.deepEqual(p.expected_parameters[3].permitted_units,['lx']);
  });
  test('T05 optional lux absent in target, no fallback to another module or invented threshold',()=>{
    const r=raw();r.assignments=r.assignments.filter(a=>a.reference_id!=='ref-lux-A');
    const zp=projectZone(r),p=proposal(offer(input(zp)));
    assert.equal(zp.modules.find(m=>m.module_id==='module-B').roles.lux.status,'known');
    assert.deepEqual(p.optional_references,[]);
    assert.deepEqual(p.expected_parameters.map(x=>x.kind),['reference','reference']);
  });
  test('T06 optional lux with no usable report, malformed unit or real nonzero underflow stays optional and absent',()=>{
    for(const extra of [{state:'unknown',numeric:0},{state:'unavailable',numeric:0},
      {state:'0',numeric:0,unit:'%'},{state:'1e-9999',numeric:0}]){
      const r=raw();Object.assign(r.members.find(m=>m.id==='lux-A'),extra);
      const zp=projectZone(r),p=proposal(offer(input(zp)));
      assert.equal(zp.modules.find(m=>m.module_id==='module-A').roles.lux.status,'unavailable');
      assert.deepEqual(p.optional_references,[]);
      assert.equal(p.expected_parameters.some(x=>x.kind==='illuminance'),false);
    }
  });
  test('T07 optional lux ambiguous is not silently selected',()=>{
    const r=raw();r.assignments.push(assignment('module-A','lux','ref-lux-second',['lux-B'],'lux-B'));
    const zp=projectZone(r),p=proposal(offer(input(zp)));
    assert.equal(zp.modules.find(m=>m.module_id==='module-A').roles.lux.status,'ambiguous');
    assert.deepEqual(p.optional_references,[]);
  });
  test('T08 required presence absent, ambiguous, missing reporter or unknown report cannot offer even when gap declared',()=>{
    const variants=[
      r=>r.assignments=r.assignments.filter(a=>a.role!=='presence'),
      r=>r.assignments.push(assignment(null,'presence','ref-other-presence',['presence-source'],'presence-source')),
      r=>r.assignments.find(a=>a.role==='presence').report_member_id=null,
      r=>r.members=r.members.filter(m=>m.id!=='presence-report'),
      r=>r.members.find(m=>m.id==='presence-report').state='unknown'
    ];
    for(const change of variants) {
      const r=raw();change(r);const zp=projectZone(r);
      for(const [role,id] of [['presence','module-presence'],['light','module-A']]){
        const i=input(zp,role,id),o=offer(i);none(o,'REQUIRED_REFERENCES_UNAVAILABLE');
        assert.deepEqual(o.unresolved_roles,['presence']);
        assert.deepEqual(o.coverage_result,i.coverage.result);
      }
    }
  });
  test('T09 required light absent, ambiguous or unavailable cannot offer; no borrowing another module',()=>{
    for(const change of [r=>r.assignments=r.assignments.filter(a=>a.reference_id!=='ref-light-A'),
      r=>r.assignments.push(assignment('module-A','light','ref-other-light',['light-B'],'light-B')),
      r=>r.members.find(m=>m.id==='light-A').state='unavailable']){
      const r=raw();change(r);const o=offer(input(projectZone(r)));
      none(o,'REQUIRED_REFERENCES_UNAVAILABLE');assert.deepEqual(o.unresolved_roles,['light']);
    }
  });
  test('T10 required presence and light need a declared distinction; coincident ref or reporter is unclear',()=>{
    for(const sameRef of [true,false]){
      const r=raw(),a=r.assignments.find(a=>a.reference_id==='ref-light-A');
      Object.assign(a,{reference_id:sameRef?'ref-presence':'ref-matching-reporter',
        member_ids:['presence-source'],report_member_id:'presence-report'});
      const o=offer(input(projectZone(r)));
      none(o,'REQUIRED_REFERENCE_DISTINCTION_UNCLEAR');
      assert.deepEqual(o.unresolved_roles,['presence','light']);
    }
  });
  test('T11 multiple modules share exactly one declared presence reference but keep their own light/Lux identities',()=>{
    const zp=projectZone(raw()),a=proposal(offer(input(zp,'light','module-A'))),
      b=proposal(offer(input(zp,'light','module-B')));
    assert.strictEqual(zp.modules[0].roles.presence,zp.presence);
    assert.strictEqual(zp.modules[1].roles.presence,zp.presence);
    assert.deepEqual(a.required_references[0],b.required_references[0]);
    assert.equal(a.required_references[1].reference_id,'ref-light-A');
    assert.equal(b.required_references[1].reference_id,'ref-light-B');
    assert.equal(a.optional_references[0].reference_id,'ref-lux-A');
    assert.equal(b.optional_references[0].reference_id,'ref-lux-B');
  });
  test('T12 foreign coverage context each scope field and explicit role mismatch rejected, no coverage inference',()=>{
    for(const [field,value] of [['zone_id','elsewhere'],['revision','7'],['revision',8],
      ['snapshot_id','previous'],['module_id','module-B']]){
      const i=input();i.coverage.scope[field]=value;
      const o=offer(i);none(o,'COVERAGE_CONTEXT_MISMATCH');assert.equal(o.coverage_result,null);
    }
    const i=input();i.coverage.module_role='presence';
    none(offer(i),'COVERAGE_CONTEXT_MISMATCH');
  });
  test('T13 stale W02 context and undeclared/malformed opaque module scope do not choose alternatives',()=>{
    for(const [field,value] of [['zone_id','elsewhere'],['revision','7'],['snapshot_id','previous'],
      ['module_id','not-declared'],['module_id',' module-A']]){
      const i=input();i.scope[field]=value;i.coverage.scope[field]=value;
      none(offer(i),'INVALID_CONTEXT');
    }
    const i=input();i.module_role='LIGHT';none(offer(i),'INVALID_CONTEXT');
  });
  test('T14 duplicate role reference is rejected by exact W02 source; duplicated projection identities do not choose',()=>{
    const r=raw();r.assignments.push({...r.assignments[0]});
    assert.throws(()=>projectZone(r),TypeError);
    const zp=projectZone(raw());
    const mixed={...zp,modules:[...zp.modules,zp.modules[0]]};
    none(offer(input(mixed)),'INVALID_CONTEXT');
    const duplicated={...zp,references:[...zp.references,zp.references.find(x=>x.reference_id==='ref-light-A')]};
    const o=offer(input(duplicated));none(o,'REQUIRED_REFERENCES_UNAVAILABLE');
    assert.deepEqual(o.unresolved_roles,['light']);
  });
  test('T15 lux role alone has no offer; no role or template inferred from arbitrary module ID',()=>{
    const i=input(projectZone(raw()),'lux','module-A');
    none(offer(i),'NO_TEMPLATE_FOR_ROLE');
  });
  test('T16 declared gap result reasons preserved literally, no new coverage or stale report inference',()=>{
    const i=input(),original=structuredClone(i.coverage.result);
    Object.freeze(i.coverage.result.gruende);Object.freeze(i.coverage.result);
    const o=offer(i);proposal(o);
    assert.deepEqual(o.coverage_result,original);
    assert.deepEqual(i.coverage.result,original);
    assert.deepEqual(o.scope,i.scope);assert.equal(o.module_role,i.module_role);
  });
  test('T17 only metadata, no actual parameter value, generated binding ID or requested action',()=>{
    for(const [role,id] of [['presence','module-presence'],['light','module-A']]){
      const p=proposal(offer(input(projectZone(raw()),role,id)));
      const walk=v=>{if(v&&typeof v==='object')for(const [k,x] of Object.entries(v)){
        assert(!['value','default','state','numeric','rule_id','rule_revision','helper_id','helper_revision',
          'parameter_id','enabled','action','service','yaml','adopted'].includes(k));walk(x);
      }};
      walk(p);
      assert(p.expected_parameters.every(x=>typeof x.required==='boolean'));
    }
  });
  test('T18 offer result and source projections not mutated between invocations',()=>{
    const i=input(),before=JSON.stringify(i);
    const a=proposal(offer(i));a.required_references[0].reference_id='no-shared-mutation';
    a.expected_parameters[0].required=false;
    const b=proposal(offer(i));
    assert.equal(b.required_references[0].reference_id,'ref-presence');
    assert.equal(b.expected_parameters[0].required,true);
    assert.equal(JSON.stringify(i),before);
  });
}
