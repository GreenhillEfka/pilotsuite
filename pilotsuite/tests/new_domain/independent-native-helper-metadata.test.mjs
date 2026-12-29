import test from 'node:test';
import assert from 'node:assert/strict';

/* Independent fictional ordinary native helpers, actual current Host/W02,
 * Graph and Parameter projectors. All metadata is explicitly supplied. */
export function registerIndependentNativeHelperTests(project,host,graph,params,originalFixture){
  const cfg='input_number.qa_existing_timeout',timer='timer.qa_existing_timer',unlinked='input_number.qa_unlinked';
  const cm='qa-config-member',tm='qa-timer-member',um='qa-unlinked-member';
  const scope={zone_id:'qa-helper-zone',revision:'7',snapshot_id:'qa-helper-snapshot',module_id:'qa-helper-module'};
  const r1={rule_id:'automation.qa_declared_rule_a',rule_revision:'opaque-rev-a'},
    r2={rule_id:'automation.qa_declared_rule_b',rule_revision:2};
  const source='qa-original-source',time='2034-06-07T08:09:10Z';
  function definition(){
    return {zone_id:scope.zone_id,revision:scope.revision,memberships:[
      {member_id:cm,entity_id:cfg,basis:['direct']},
      {member_id:tm,entity_id:timer,basis:['direct']},
      {member_id:um,entity_id:unlinked,basis:['effective']}
    ],module_ids:[scope.module_id],assignments:[]};
  }
  const declaration=(rule,reference_parameter_id,helper_id,helper_kind,own_unit)=>({...rule,
    reference_parameter_id,helper_id,helper_kind,own_unit});
  function declarations(own_unit='min'){
    return [
      declaration(r2,'ref-config-b',cfg,'input_number',own_unit),
      declaration(r1,'ref-timer',timer,'timer',null),
      declaration(r1,'ref-config-a',cfg,'input_number',own_unit)
    ];
  }
  const ref=(parameter_id,value)=>({parameter_id,label:'Explicit declaration '+parameter_id,kind:'reference',required:true,value});
  const helper=(helper_id,parameters=[])=>({scope:{...scope},binding_kind:'helper',helper_id,label:'Helper '+helper_id,parameters});
  const rb=(rule,parameters)=>({scope:{...scope},binding_kind:'rule',...rule,label:'Rule '+rule.rule_id,parameters});
  function ruleInputs(){
    return {scope:{...scope},rules:[r1,r2].map((r,i)=>({scope:{...scope},...r,label:'Configured fictional '+i,
      nodes:[{node_id:'explicit-configured-description',kind:'action',label:'Declared target',member_id:tm}],edges:[]})),
      evidence:[],coverage:null,proposals:[]};
  }
  function parameterInputs(configuredValue=5){
    return {scope:{...scope},module_role:'presence',bindings:[
      rb(r1,[ref('ref-config-a',cfg),ref('ref-timer',timer)]),
      rb(r2,[ref('ref-config-b',cfg)]),
      helper(cfg,[{parameter_id:'duration-cfg',label:'Explicit configured value',kind:'duration',required:true,unit:'min',value:configuredValue}]),
      helper(timer),helper(unlinked)
    ]};
  }
  function nativeInputs(){
    return {snapshot_id:scope.snapshot_id,records:[
      {snapshot_id:scope.snapshot_id,entity:{entity_id:cfg,state:'300.0',
        attributes:{unit_of_measurement:'s',min:-10,max:10,step:.25}},numeric:300,source_id:source,reported_at:time},
      {snapshot_id:scope.snapshot_id,entity:{entity_id:timer,state:'idle',
        attributes:{duration:'00:03:00'}},source_id:source,reported_at:time},
      {snapshot_id:scope.snapshot_id,entity:{entity_id:unlinked,state:'99',attributes:{unit_of_measurement:'h',
        min:0,max:100,step:1}},numeric:99,source_id:source,reported_at:time}
    ]};
  }
  function context({native=nativeInputs(),ruleInput=ruleInputs(),parameterInput=parameterInputs(),refs=declarations(),def=definition()}={}){
    return {scope:{...scope},zoneProjection:host(def,native),membershipAliases:def.memberships,
      ruleProjection:graph(ruleInput),parameterProjection:params(parameterInput),references:refs,nativeSnapshot:native};
  }
  const member=(i,id)=>i.zoneProjection.members.find(m=>m.id===i.membershipAliases.find(a=>a.entity_id===id).member_id);
  const binding=(i,id)=>i.parameterProjection.bindings.find(b=>b.helper_id===id);
  const ruleBinding=(i,rid)=>i.parameterProjection.bindings.find(b=>b.rule_id===rid);
  const byHelper=(out,id)=>out.helpers.find(h=>h.helper_id===id);
  const nativeRow=(n,id)=>n.records.find(r=>r.entity.entity_id===id);
  const field=(i,r)=>ruleBinding(i,r.rule_id).parameters.find(p=>p.parameter_id===r.reference_parameter_id);
  const getConfigured=(i)=>binding(i,cfg).parameters.find(p=>p.parameter_id==='duration-cfg');
  function check(i){
    const before=structuredClone(i),out=project(i);
    assert.deepEqual(i,before);
    assert.deepEqual(out.scope,i.scope);assert.equal(out.module_role,i.parameterProjection.module_role);
    for(const l of out.links)assert.strictEqual(l.configured_reference,field(i,l));
    return out;
  }
  function quiet(h,i,id,status,reason){
    assert.equal(h.report_status,status);if(reason)assert.equal(h.reason,reason);
    assert.equal(h.report,null);assert.equal(h.native_metadata,null);
    assert.strictEqual(h.configured_binding,binding(i,id));
  }

  test('exact prior W04 fictional fixture retains its configured timeout and independent raw idle timer metadata',()=>{
    const f=structuredClone(originalFixture),t=f.fixture_asserted_links.timer_start,scope=t.scope;
    const i={scope,zoneProjection:host(f.zone_definition,f.native_snapshot),membershipAliases:f.zone_definition.memberships,
      ruleProjection:graph(f.ruleInputs.find(g=>g.scope.module_id===scope.module_id)),
      parameterProjection:params(f.parameterInputs.find(p=>p.scope.module_id===scope.module_id&&p.module_role==='presence')),
      references:[
        {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.duration_reference_parameter_id,
          helper_id:t.duration_helper_entity_id,helper_kind:'input_number',own_unit:null},
        {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.target_reference_parameter_id,
          helper_id:t.timer_entity_id,helper_kind:'timer',own_unit:null}
      ],nativeSnapshot:f.native_snapshot};
    const out=check(i),cfg=byHelper(out,t.duration_helper_entity_id),tm=byHelper(out,t.timer_entity_id);
    assert.strictEqual(cfg.report,member(i,t.duration_helper_entity_id));
    assert.strictEqual(tm.report,member(i,t.timer_entity_id));
    assert.strictEqual(cfg.configured_binding,binding(i,t.duration_helper_entity_id));
    assert.equal(cfg.configured_binding.parameters.find(p=>p.parameter_id===t.duration_helper_parameter_id).value,5);
    assert.equal(cfg.configured_binding.parameters.find(p=>p.parameter_id===t.duration_helper_parameter_id).unit,'min');
    assert.equal(tm.report.state,'idle');assert.equal(tm.report.numeric,null);
    assert.deepEqual(tm.native_metadata.reported_duration,{status:'supplied',value:'00:03:00'});
    assert.deepEqual(tm.native_metadata.reported_remaining,{status:'not_supplied',value:null});
    assert.ok(i.ruleProjection.rules.every(r=>[...r.nodes,...r.edges].every(n=>n.current.state==='unknown')));
    console.log('exact original W04 source fixture: configured 5 separate raw idle duration 3; no remaining/activity');
  });

  test('independent distinct declared rule revisions share one helper, exact parameter/report refs, no unrelated metadata',()=>{
    const i=context(),out=check(i);
    assert.deepEqual(out.links.map(l=>[l.rule_id,l.rule_revision,l.helper_id]),[
      [r2.rule_id,r2.rule_revision,cfg],[r1.rule_id,r1.rule_revision,timer],[r1.rule_id,r1.rule_revision,cfg]
    ]);
    assert.deepEqual(out.helpers.map(h=>h.helper_id),[cfg,timer]);
    for(const id of [cfg,timer]){
      const h=byHelper(out,id);
      assert.strictEqual(h.report,member(i,id));
      assert.strictEqual(h.configured_binding,binding(i,id));
      assert.equal(h.report.source_id,source);
      assert.equal(h.report.reported_at,time);
    }
    assert.equal(byHelper(out,unlinked),undefined);
    assert.equal(member(i,unlinked).numeric,99);
    assert.equal(byHelper(out,cfg).report.numeric,300);
    assert.equal(byHelper(out,cfg).report.unit,'s');
    assert.deepEqual(byHelper(out,cfg).native_metadata.bounds,{status:'supplied',own_unit:'min',
      values:{min:-10,max:10,step:.25}});
    assert.equal(getConfigured(i).value,5);assert.equal(getConfigured(i).unit,'min');
  });

  test('independent own-unit/report-unit/bounds/configured-value crosses preserve original literal fields, never validate a setting',()=>{
    let n=0;
    for(const own of [null,'min','s','h'])for(const display of ['min','s'])for(const configured of [0,500])
      for(const bounds of [{min:-0,max:0,step:0},{min:-12.25,max:3.75,step:.125},{max:2},{}]){
        const native=nativeInputs(),raw=nativeRow(native,cfg);
        raw.entity.state='300.25';raw.numeric=300.25;
        raw.entity.attributes={unit_of_measurement:display,...bounds};
        const i=context({native,parameterInput:parameterInputs(configured),refs:declarations(own)}),out=check(i),h=byHelper(out,cfg);
        assert.strictEqual(h.report,member(i,cfg));assert.equal(h.report.numeric,300.25);assert.equal(h.report.unit,display);
        assert.strictEqual(h.configured_binding,binding(i,cfg));
        assert.equal(getConfigured(i).value,configured);assert.equal(getConfigured(i).unit,'min');
        const keys=Object.keys(bounds);
        const expected=!keys.length?{status:'not_supplied',own_unit:own,values:null}:
          own===null?{status:'own_unit_not_declared',own_unit:null,values:null}:
          {status:'supplied',own_unit:own,values:{min:bounds.min??null,max:bounds.max??null,step:bounds.step??null}};
        assert.deepEqual(h.native_metadata.bounds,expected);
        n++;
    }
    assert.equal(n,64);
    console.log('independent 64 own-unit/display/configured/bounds combinations, no conversion/admission');
  });

  test('independent bound metadata contradictions and missing/partial values do not remove original actual report/configured binding',()=>{
    const cases=[
      [{min:1,max:-1},'conflicting',null],
      [{min:NaN,max:0},'invalid',null],
      [{step:-Infinity},'invalid',null],
      [{max:'2'},'invalid',null],
      [{min:null,max:null,step:null},'not_supplied',null],
      [{step:0},'supplied',{min:null,max:null,step:0}],
      [{min:-0,max:+0,step:.01},'supplied',{min:-0,max:+0,step:.01}]
    ];
    for(const [attrs,status,values] of cases){
      const native=nativeInputs();
      nativeRow(native,cfg).entity.attributes={unit_of_measurement:'s',...attrs};
      const i=context({native}),h=byHelper(check(i),cfg);
      assert.strictEqual(h.report,member(i,cfg));
      assert.strictEqual(h.configured_binding,binding(i,cfg));
      assert.deepEqual(h.native_metadata.bounds,{status,own_unit:'min',values});
    }
    console.log('7 independent literal bounds contrasts');
  });

  test('independent timer status and separately raw duration/remaining attribute cross; no inference or numerical countdown',()=>{
    const vars=[undefined,null,'00:03:00','unparsed raw literal',' ',17];
    const expected=v=>v===undefined||v===null?{status:'not_supplied',value:null}:
      typeof v==='string'&&v.trim()===v&&v.length?{status:'supplied',value:v}:{status:'invalid',value:null};
    let n=0;
    for(const state of ['idle','active','paused','unknown','unavailable','',null])
      for(const duration of vars)for(const remaining of ['00:00:00',null,undefined]){
        const native=nativeInputs(),raw=nativeRow(native,timer);raw.entity.state=state;
        raw.entity.attributes={...(duration===undefined?{}:{duration}),...(remaining===undefined?{}:{remaining})};
        const i=context({native}),out=check(i),h=byHelper(out,timer);
        assert.strictEqual(h.report,member(i,timer));assert.equal(h.report.state,state);assert.equal(h.report.numeric,null);
        assert.equal(h.report_status,state===null||state===''||state==='unknown'?'unknown':
          state==='unavailable'?'unavailable':'supplied');
        assert.deepEqual(h.native_metadata.reported_duration,expected(duration));
        assert.deepEqual(h.native_metadata.reported_remaining,expected(remaining));
        assert.deepEqual(h.configured_binding.parameters,[]);
        assert.equal(getConfigured(i).value,5);
        assert.ok(i.ruleProjection.rules.every(r=>r.nodes.every(n=>n.current.state==='unknown'&&n.historical_evidence.length===0)));
        n++;
      }
    assert.equal(n,126);
    console.log('126 independent actual timer raw attribute combinations; configured report unchanged');
  });

  test('actual W02 signed-zero, decimal and rejected numeric fields are never re-admitted; raw mismatches hold independently',()=>{
    const cases=[
      ['0.000',0,true],['-0.00',-0,true],['-2.50',-2.5,true],['.25',.25,true],
      ['1e-9999',0,false],['-1e-9999',-0,false],['5',6,false],['unknown',0,false]
    ];
    for(const [state,numeric,accepted] of cases){
      const native=nativeInputs(),raw=nativeRow(native,cfg);raw.entity.state=state;raw.numeric=numeric;
      const i=context({native}),canonical=member(i,cfg),h=byHelper(check(i),cfg);
      if(accepted){
        assert.strictEqual(h.report,canonical);assert.ok(Object.is(h.report.numeric,numeric));
        // Preserve the exact W02 admitted representation; a contradictory
        // alternative raw copy does not get to attach its own attributes.
        const bad=structuredClone(native);
        nativeRow(bad,cfg).numeric=numeric===0?(Object.is(numeric,-0)?0:-0):numeric+1;
        const changed={...i,nativeSnapshot:bad};
        quiet(byHelper(check(changed),cfg),i,cfg,'conflicting','NATIVE_W02_REPORT_MISMATCH');
      }else{
        assert.equal(canonical.numeric,null);
        quiet(h,i,cfg,'conflicting','NATIVE_W02_REPORT_MISMATCH');
      }
    }
    console.log('8 admitted/rejected numeric contrasts and 4 subsequent conflicting native copies');
  });

  test('actual missing/stale/foreign or conflicting linked native records do not borrow metadata; other helper remains actual',()=>{
    const input=context();
    const edits=[
      [n=>{n.records=n.records.filter(r=>r.entity.entity_id!==cfg);},'NATIVE_W02_REPORT_MISMATCH'],
      [n=>{n.records.push(structuredClone(nativeRow(n,cfg)));},'DUPLICATE_NATIVE_REPORT'],
      [n=>{nativeRow(n,cfg).snapshot_id='foreign-row';},'NATIVE_W02_REPORT_MISMATCH'],
      [n=>{nativeRow(n,cfg).entity.state='999';},'NATIVE_W02_REPORT_MISMATCH'],
      [n=>{nativeRow(n,cfg).entity.attributes.unit_of_measurement='min';},'NATIVE_W02_REPORT_MISMATCH'],
      [n=>{nativeRow(n,cfg).numeric=301;},'NATIVE_W02_REPORT_MISMATCH'],
      [n=>{nativeRow(n,cfg).source_id='other-source';},'NATIVE_W02_REPORT_MISMATCH'],
      [n=>{nativeRow(n,cfg).reported_at='other-time';},'NATIVE_W02_REPORT_MISMATCH'],
      [n=>{nativeRow(n,cfg).entity.attributes=null;},'NATIVE_W02_REPORT_MISMATCH']
    ];
    for(const [edit,reason] of edits){
      const n=structuredClone(input.nativeSnapshot);edit(n);
      const out=check({...input,nativeSnapshot:n});
      quiet(byHelper(out,cfg),input,cfg,'conflicting',reason);
      assert.strictEqual(byHelper(out,timer).report,member(input,timer));
      assert.equal(byHelper(out,timer).native_metadata.reported_duration.value,'00:03:00');
      assert.equal(out.links.length,3);
    }
    const stale=check({...input,nativeSnapshot:{...input.nativeSnapshot,snapshot_id:'stale-snapshot'}});
    assert.ok(stale.helpers.every(h=>h.report_status==='conflicting'&&h.reason==='NATIVE_SNAPSHOT_MISMATCH'));
    const missing=check({...input,nativeSnapshot:null});
    assert.ok(missing.helpers.every(h=>h.report_status==='not_supplied'&&h.report===null&&h.native_metadata===null));
    const native=nativeInputs();native.records=native.records.filter(r=>r.entity.entity_id!==cfg);
    const i=context({native});
    quiet(byHelper(check(i),cfg),i,cfg,'not_supplied','NO_REPORT_SUPPLIED');
    console.log('9 isolated linked native conflicts + stale/missing/native absent contrasts');
  });

  test('actual alternative Graph and Param projections cannot create missing, stale or mismatched helper linkage',()=>{
    const base=context();
    const bad=[
      i=>{i.references[0].rule_revision='2';},
      i=>{i.references[0].reference_parameter_id='ref-config-a';},
      i=>{i.references[0].helper_id=unlinked;},
      i=>{i.references[0].helper_kind='timer';},
      i=>{i.references[1].own_unit='s';},
      i=>{i.references.push({...i.references[0]});},
      i=>{i.references[2].own_unit='different-unit';},
      i=>{i.scope.revision=7;},
      i=>{i.membershipAliases=i.membershipAliases.slice(1);},
      i=>{i.membershipAliases=i.membershipAliases.map(a=>a.entity_id===cfg?{...a,basis:['effective']}:a);},
      i=>{const g=ruleInputs();g.rules=g.rules.filter(r=>r.rule_id!==r2.rule_id);i.ruleProjection=graph(g);},
      i=>{const g=ruleInputs();g.rules[1].rule_revision='different-rule-revision';i.ruleProjection=graph(g);},
      i=>{const p=parameterInputs();delete p.bindings[1].parameters[0].value;i.parameterProjection=params(p);},
      i=>{const p=parameterInputs();p.bindings[1].parameters[0].value=unlinked;i.parameterProjection=params(p);},
      i=>{const p=parameterInputs();p.bindings=p.bindings.filter(b=>b.helper_id!==cfg);i.parameterProjection=params(p);}
    ];
    for(const edit of bad){const i=structuredClone(base);edit(i);assert.throws(()=>project(i),TypeError);}
    const i=context();i.references=[];
    const out=check(i);assert.deepEqual(out.links,[]);assert.deepEqual(out.helpers,[]);
    console.log('15 independently constructed declaration/actual graph/param mismatch denials; empty refs neutral');
  });
}
