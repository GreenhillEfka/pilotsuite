import assert from 'node:assert/strict';
import test from 'node:test';
export function registerNativeHelperMetadataTests(project,host,graph,parameters,fixture){
  const modified=()=>structuredClone(fixture);
  const t=fixture.fixture_asserted_links.timer_start,scope=t.scope;
  const configId=t.duration_helper_entity_id,timerId=t.timer_entity_id;
  const findRaw=(f,id)=>f.native_snapshot.records.find(r=>r.entity.entity_id===id);
  const links=(own_unit=null)=>[
    {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.duration_reference_parameter_id,
      helper_id:configId,helper_kind:'input_number',own_unit},
    {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.target_reference_parameter_id,
      helper_id:timerId,helper_kind:'timer',own_unit:null}
  ];
  function context(f=modified(),own_unit=null){
    const zone=host(f.zone_definition,f.native_snapshot),
      g=graph(f.ruleInputs.find(g=>g.scope.module_id===scope.module_id)),
      p=parameters(f.parameterInputs.find(p=>p.module_role==='presence'));
    return {scope:{...scope},zoneProjection:zone,membershipAliases:f.zone_definition.memberships,
      ruleProjection:g,parameterProjection:p,references:links(own_unit),nativeSnapshot:f.native_snapshot};
  }
  const helper=(out,id)=>out.helpers.find(h=>h.helper_id===id);
  const configured=(out,id)=>helper(out,id).configured_binding.parameters.find(p=>p.parameter_id===t.duration_helper_parameter_id);
  const look=(input,id)=>input.zoneProjection.members.find(m=>m.id===input.membershipAliases.find(x=>x.entity_id===id).member_id);
  const unknownGraph=g=>g.rules.every(r=>[...r.nodes,...r.edges].every(x=>x.current.state==='unknown'&&x.historical_evidence.length===0));
  const check=(input,mutate)=>{const before=structuredClone(input),r=project(input);assert.deepEqual(input,before);if(mutate)mutate(r);return r;};
  test('actual exact W04 Param/Graph and Host→W02: original config5 and separately reported idle duration3, no remaining',()=>{
    const input=context(),r=check(input),base=helper(r,configId),timer=helper(r,timerId);
    assert.deepEqual(r.scope,scope);assert.equal(r.module_role,'presence');assert.equal(r.links.length,2);assert.equal(r.helpers.length,2);assert.equal(r.schema,'pilotsuite.passive-native-helper-metadata/1');
    assert.strictEqual(base.configured_binding,input.parameterProjection.bindings.find(b=>b.helper_id===configId));
    assert.strictEqual(r.links[0].configured_reference,input.parameterProjection.bindings.find(b=>b.rule_id===t.rule_id).parameters.find(p=>p.parameter_id===t.duration_reference_parameter_id));
    assert.equal(configured(r,configId).value,5);assert.equal(configured(r,configId).unit,'min');
    assert.strictEqual(base.report,look(input,configId));assert.equal(base.report.numeric,5);assert.equal(base.report.unit,'min');
    assert.deepEqual(base.native_metadata.bounds,{status:'not_supplied',own_unit:null,values:null});
    assert.strictEqual(timer.report,look(input,timerId));assert.deepEqual([timer.report.state,timer.report.numeric,timer.report.unit],['idle',null,null]);
    assert.deepEqual(timer.native_metadata,{kind:'timer',reported_duration:{status:'supplied',value:'00:03:00'},reported_remaining:{status:'not_supplied',value:null}});
    assert.deepEqual(timer.configured_binding.parameters,[]);assert.ok(unknownGraph(input.ruleProjection));
  });
  test('own native bounds unit never inferred or converted from reported State unit (24 contrasts)',()=>{
   let cases=0;
   for(const own of [null,'min','s'])for(const val of [0,300])for(const displayUnit of ['s','min'])for(const complete of [false,true]){
    const f=modified(),raw=findRaw(f,configId);
    raw.entity.state=String(val);raw.numeric=val;raw.entity.attributes={unit_of_measurement:displayUnit,min:0,max:10,...(complete?{step:.5}:{})};
    const input=context(f,own),out=check(input),base=helper(out,configId);
    assert.strictEqual(base.report,look(input,configId));assert.equal(base.report.numeric,val);assert.equal(base.report.unit,displayUnit);
    assert.equal(configured(out,configId).value,5);assert.equal(configured(out,configId).unit,'min');
    if(own===null)assert.deepEqual(base.native_metadata.bounds,{status:'own_unit_not_declared',own_unit:null,values:null});
    else assert.deepEqual(base.native_metadata.bounds,{status:'supplied',own_unit:own,values:{min:0,max:10,step:complete?.5:null}});
    // Value 300 remains reported even when attached max is 10: no local
    // configured/report admissibility calculation and no implicit conversion.
    assert.equal(base.report_status,'supplied');cases++;
   }assert.equal(cases,24);
  });
  test('native bounds missing vs zero, malformed and internally contradictory independently of configured value (7)',()=>{
    const cases=[
      [{},'not_supplied',null],
      [{min:0,max:0,step:0},'supplied',{min:0,max:0,step:0}],
      [{max:99},'supplied',{min:null,max:99,step:null}],
      [{min:-10,max:10,step:.25},'supplied',{min:-10,max:10,step:.25}],
      [{min:'0'},'invalid',null],
      [{min:Infinity},'invalid',null],
      [{min:9,max:1},'conflicting',null]
    ];
    for(const [attrs,status,values] of cases){
      const f=modified();Object.assign(findRaw(f,configId).entity.attributes,attrs);
      const input=context(f,'min'),out=check(input),h=helper(out,configId);
      assert.deepEqual(h.native_metadata.bounds,{status,own_unit:'min',values});
      assert.equal(configured(out,configId).value,5);assert.equal(h.report.numeric,5);
    }
  });
  test('timer state, separately supplied duration and remaining captions only by native record, no countdown/activity (24)',()=>{
   let n=0;for(const state of ['idle','active','paused','unknown','unavailable',null])for(const dur of [null,'00:03:00'])for(const remain of [null,'00:00:17']){
    const f=modified(),raw=findRaw(f,timerId);raw.entity.state=state;raw.entity.attributes={...(dur===null?{}:{duration:dur}),...(remain===null?{}:{remaining:remain})};
    const input=context(f),out=check(input),h=helper(out,timerId);
    assert.strictEqual(h.report,look(input,timerId));assert.equal(h.report.state,state);
    assert.equal(h.report_status,state===null||state==='unknown'?'unknown':state==='unavailable'?'unavailable':'supplied');
    assert.deepEqual(h.native_metadata.reported_duration,{status:dur===null?'not_supplied':'supplied',value:dur});
    assert.deepEqual(h.native_metadata.reported_remaining,{status:remain===null?'not_supplied':'supplied',value:remain});
    assert.equal(configured(out,configId).value,5);assert.deepEqual(h.configured_binding.parameters,[]);
    assert.ok(unknownGraph(input.ruleProjection));n++;
   }assert.equal(n,24);
  });
  test('timer malformed attributes never accepted as supplied string; no fallback between duration and remaining',()=>{
    for(const [duration,remaining] of [[5,'00:03:00'],['00:03:00',{}],['',null],[[],0]]){
      const f=modified();findRaw(f,timerId).entity.attributes={duration,remaining};
      const h=helper(check(context(f)),timerId);
      for(const [v,a] of [[duration,h.native_metadata.reported_duration],[remaining,h.native_metadata.reported_remaining]]){
       if(v===null)assert.deepEqual(a,{status:'not_supplied',value:null});
       else if(v==='00:03:00')assert.deepEqual(a,{status:'supplied',value:v});
       else assert.deepEqual(a,{status:'invalid',value:null});
      }
    }
  });
  test('actual W02 admitted numeric reused; mismatched raw numeric cannot replace unknown or zero (6)',()=>{
    for(const [state,numeric,valid] of [['0',0,true],['-0',-0,true],['1e-10000',0,false],['5',19,false],['unknown',0,false],['unavailable',5,false]]){
      const f=modified(),raw=findRaw(f,configId);raw.entity.state=state;raw.numeric=numeric;
      const input=context(f),canonical=look(input,configId),h=helper(check(input),configId);
      if(valid){assert.strictEqual(h.report,canonical);assert.ok(Object.is(h.report.numeric,numeric));}
      else {assert.equal(canonical.numeric,null);assert.equal(h.report_status,'conflicting');assert.equal(h.report,null);assert.equal(h.native_metadata,null);}
    }
  });
  test('native missing/foreign/duplicate/mismatched report is neutral without copying unbound attributes (12)',()=>{
    const noReports=modified();noReports.native_snapshot.records=[];const none=check(context(noReports));
    assert.ok(none.helpers.every(h=>h.report_status==='not_supplied'&&h.report===null&&h.native_metadata===null));
    const base=context();const noSnapshot=check({...base,nativeSnapshot:null});assert.ok(noSnapshot.helpers.every(h=>h.report_status==='not_supplied'&&h.report===null));
    for(const change of [
      n=>{n.snapshot_id='foreign';},n=>{n.records.push(structuredClone(n.records[0]));},
      n=>{n.records[0].snapshot_id='foreign';},n=>{n.records[0].entity.state='6';},
      n=>{n.records[0].entity.attributes.unit_of_measurement='s';},n=>{n.records[0].numeric=6;},
      n=>{n.records[0].source_id='different';},n=>{n.records[0].reported_at='different';},
      n=>{n.records.shift();},n=>{n.records[0].entity.attributes=[];}
    ]){
      const input=context(),native=structuredClone(input.nativeSnapshot);change(native);const h=helper(check({...input,nativeSnapshot:native}),configId);
      assert.equal(h.report_status,'conflicting');assert.equal(h.report,null);assert.equal(h.native_metadata,null);
      assert.strictEqual(h.configured_binding,input.parameterProjection.bindings.find(b=>b.helper_id===configId));
    }
  });
  test('same explicit rule revision/reference/helper/alias/typed scope required, no fallback (15)',()=>{
    for(const edit of [
      i=>{i.references[0].rule_revision='foreign';},i=>{i.references[0].rule_revision=7;},
      i=>{i.references[0].rule_id='other';},i=>{i.references[0].reference_parameter_id='other';},
      i=>{i.references[0].helper_id=timerId;i.references[0].helper_kind='timer';},
      i=>{i.references[0].helper_kind='timer';},i=>{i.references[1].own_unit='min';},
      i=>{i.references.push({...i.references[0]});},i=>{i.scope.revision=7;},
      i=>{i.ruleProjection={...i.ruleProjection,scope:{...scope,snapshot_id:'foreign'}};},
      i=>{i.parameterProjection={...i.parameterProjection,scope:{...scope,module_id:'foreign'}};},
      i=>{i.membershipAliases=i.membershipAliases.filter(a=>a.entity_id!==configId);},
      i=>{i.membershipAliases=[...i.membershipAliases,i.membershipAliases[0]];},
      i=>{i.membershipAliases=i.membershipAliases.map(a=>a.entity_id===configId?{...a,basis:['effective']}:a);},
      i=>{const b=i.parameterProjection.bindings.find(b=>b.rule_id===t.rule_id);i.parameterProjection={...i.parameterProjection,bindings:i.parameterProjection.bindings.map(x=>x===b?{...x,rule_revision:'foreign'}:x)}}
    ]){const i=context();edit(i);assert.throws(()=>project(i),TypeError);}
    const empty=context();empty.references=[];const out=check(empty);assert.deepEqual(out.links,[]);assert.deepEqual(out.helpers,[]);
  });
  test('two explicit rule links to one helper retain distinct rule identities, one canonical helper report, no new counts',()=>{
    const f=modified(),g=f.ruleInputs[0],p=f.parameterInputs[0],rid='automation.fictive_second_existing_rule',rv='second-explicit-revision';
    const original=g.rules[0],newGraph={...original,rule_id:rid,rule_revision:rv,label:'Separate declared rule'};g.rules.push(newGraph);
    const originalBinding=p.bindings[0];p.bindings.push({...originalBinding,rule_id:rid,rule_revision:rv,label:'Separate declared parameter binding'});
    const input=context(f,'min');input.references.push({...input.references[0],rule_id:rid,rule_revision:rv});
    const out=check(input);assert.equal(out.links.length,3);assert.equal(out.helpers.length,2);
    const shared=out.links.filter(l=>l.helper_id===configId);assert.deepEqual(shared.map(l=>[l.rule_id,l.rule_revision]),[[t.rule_id,t.rule_revision],[rid,rv]]);
    assert.strictEqual(helper(out,configId).report,look(input,configId));
    const bad={...input,references:input.references.map((r,j)=>j===2?{...r,own_unit:'s'}:r)};
    assert.throws(()=>project(bad),TypeError);
  });
}
