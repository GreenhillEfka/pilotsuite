import test from 'node:test';
import assert from 'node:assert/strict';

/* All fixture inputs are fictional; graphs and W08 results are produced by
 * the independently reviewed actual ordinary functions. */
export function registerStyxContextTests({projectZoneRoleReferences,projectRuleFlow,
    attachW08LearningResult,projectStyxModuleContext,baseline,fixture}) {
  const zone=projectZoneRoleReferences(baseline());
  assert.equal(JSON.stringify(zone)+'\n',JSON.stringify(fixture.zone)+'\n');
  const scope=fixture.moduleScope;
  const overview={...scope,module_id:'overview'};
  const proposal=fixture.proposalId;
  const clone=v=>JSON.parse(JSON.stringify(v));
  let comparisons=0;

  const graphInput=(s=scope)=>{
    const rule_id='rule-example',rule_revision='rule-v2';
    const evidence=(target_kind,target_id,state,evidence_id)=>({
      scope:{...s},rule_id,rule_revision,target_kind,target_id,state,evidence_id,
      run_id:'PRIVATE-RUN-MARKER',observed_at:'PRIVATE-TIME-MARKER',reason:'PRIVATE-REASON-MARKER',
    });
    return {scope:{...s},rules:[{scope:{...s},rule_id,rule_revision,
      label:'PRIVATE-RULE-LABEL-MARKER',
      nodes:[
        {node_id:'t',kind:'trigger',label:'PRIVATE-NODE-LABEL-MARKER',
          member_id:'binary_sensor.presence_group'},
        {node_id:'c',kind:'condition',label:'PRIVATE-NODE-LABEL-MARKER',member_id:'sensor.other_lux'},
        {node_id:'a',kind:'action',label:'PRIVATE-NODE-LABEL-MARKER',member_id:'light.reading'},
      ],edges:[{edge_id:'t-c',from_node_id:'t',to_node_id:'c',label:'PRIVATE-EDGE-LABEL-MARKER'},
        {edge_id:'c-a',from_node_id:'c',to_node_id:'a',label:null}]}],
      evidence:[evidence('node','t','historical_observed','PRIVATE-HISTORICAL-EVIDENCE-MARKER'),
        evidence('edge','c-a','active_evidenced','PRIVATE-CURRENT-EVIDENCE-MARKER')],
      coverage:{scope:{...s},zustand:'unklar',gruende:['PRIVATE-COVERAGE-REASON-MARKER']},
      proposals:[{scope:{...s},proposal_id:proposal,label:'PRIVATE-PROPOSAL-LABEL-MARKER',
        rationale:'PRIVATE-PROPOSAL-RATIONALE-MARKER',rule_ref:{rule_id,rule_revision}}]};
  };
  const graph=projectRuleFlow(graphInput());
  function view(z=zone,s=scope,g=graph,l=null) {
    const input={scope:s,ruleProjection:g,learningResult:l};
    const before=JSON.stringify([z,input]);
    const result=projectStyxModuleContext(z,input);
    assert.equal(JSON.stringify([z,input]),before);
    comparisons++;
    return result;
  }

  test('actual selected role states, explicit group report, genuine lux zero; nothing unrelated',()=>{
    const r=view();
    assert.deepEqual(r.scope,scope);
    assert.equal(r.roles[0].status,'known');
    assert.equal(r.roles[0].report_member_id,'binary_sensor.presence_group');
    assert.deepEqual(r.roles[0].input_member_ids,['binary_sensor.motion']);
    const byId=Object.fromEntries(r.members.map(m=>[m.member_id,m]));
    assert.equal(byId['binary_sensor.presence_group'].reported_state,'off');
    assert.equal(byId['binary_sensor.motion'].reported_state,'on');
    assert.equal(byId['light.reading'].reported_state,'on');
    assert.equal(byId['light.reading'].brightness_pct,25);
    assert.deepEqual(byId['sensor.reading_lux'].reported_lux,{value:0,unit:'lx'});
    assert.equal(r.members.length,4);
    assert.ok(!JSON.stringify(r).includes('sensor.other_lux'));
    assert.equal(r.learning,null);
    assert.ok(Object.isFrozen(r) && Object.isFrozen(r.members[0]));
    assert.ok(!JSON.stringify(r).includes('source-fixture'));
    assert.ok(!JSON.stringify(r).includes('2030-01-01T10:00:00Z'));
  });

  test('actual missing, unknown, ambiguous and shared member are not zero, inferred report, or duplicate',()=>{
    for (const [state,numeric,expected] of [
        ['unknown',0,'unknown'],['unavailable',0,'unavailable'],
        ['1e-100000',0,'not_summarized'],['ARBITRARY-PRIVATE-STATE-MARKER',null,'not_summarized']]) {
      const input=baseline(); const m=input.members.find(x=>x.id==='sensor.reading_lux');
      m.state=state;m.numeric=numeric;
      const r=view(projectZoneRoleReferences(input),scope,null);
      const member=r.members.find(x=>x.member_id==='sensor.reading_lux');
      assert.equal(r.roles[2].status,'unavailable');assert.equal(member.reported_lux,null);
      assert.equal(member.summary_status,expected);
      assert.ok(!JSON.stringify(r).includes('ARBITRARY-PRIVATE-STATE-MARKER'));
    }
    const missing=baseline();
    missing.members=missing.members.filter(x=>x.id!=='binary_sensor.presence_group');
    const mr=view(projectZoneRoleReferences(missing),scope,null);
    assert.equal(mr.roles[0].status,'unavailable');
    assert.equal(mr.members.find(x=>x.member_id==='binary_sensor.presence_group').summary_status,'not_supplied');
    assert.equal(mr.members.find(x=>x.member_id==='binary_sensor.motion').reported_state,'on');
    const ambiguous=baseline();
    ambiguous.assignments.push({zone_id:scope.zone_id,revision:scope.revision,module_id:'lighting',
      role:'lux',reference_id:'other-lux',member_ids:['sensor.other_lux'],report_member_id:'sensor.other_lux'});
    const ar=view(projectZoneRoleReferences(ambiguous),scope,null);
    assert.equal(ar.roles[2].status,'ambiguous');assert.equal(ar.roles[2].reference_id,null);
    assert.equal(ar.roles[2].report_member_id,null);assert.deepEqual(ar.roles[2].input_member_ids,[]);
    assert.ok(!JSON.stringify(ar).includes('sensor.other_lux'));
    const shared=baseline();
    shared.assignments.find(a=>a.module_id==='lighting'&&a.role==='light').member_ids.push('binary_sensor.motion');
    shared.assignments.find(a=>a.module_id==='overview'&&a.role==='light').member_ids.push('binary_sensor.motion');
    const sr=view(projectZoneRoleReferences(shared),scope,null);
    assert.equal(sr.members.filter(m=>m.member_id==='binary_sensor.motion').length,1);
    assert.equal(sr.roles[0].report_member_id,'binary_sensor.presence_group');
  });

  test('actual graph, configured versus evidenced element, no adjacency or whole-rule inference',()=>{
    const r=view(),rule=r.rule_flow.rules[0];
    assert.equal(r.rule_flow.coverage,'unklar');
    assert.deepEqual(rule.nodes.map(n=>[n.kind,n.current,n.historical_evidence_links]),
      [['trigger','unknown',1],['condition','unknown',0],['action','unknown',0]]);
    assert.deepEqual(rule.edges.map(e=>[e.edge_id,e.current]),[['t-c','unknown'],['c-a','active_evidenced']]);
    assert.ok(!Object.hasOwn(rule,'active'));
    assert.equal(rule.nodes[1].member_id,null);
    assert.equal(rule.nodes[2].member_id,'light.reading');
    assert.ok(!JSON.stringify(r).includes('PRIVATE-'));
    assert.ok(!Object.hasOwn(r.rule_flow,'proposals'));
    const noEvidence=graphInput();noEvidence.evidence=[];
    const nr=view(zone,scope,projectRuleFlow(noEvidence));
    assert.ok(nr.rule_flow.rules[0].nodes.every(n=>n.current==='unknown'));
    assert.ok(nr.rule_flow.rules[0].edges.every(e=>e.current==='unknown'));
  });

  test('actual W08 attach: history, later correspondence and voluntary feedback stay separate',()=>{
    for (const [record,id] of [[fixture.full,proposal],[fixture.unknown,proposal],
      [fixture.different,proposal],[fixture.noProposal,null],[fixture.notProvided,null],
      [fixture.explicitPresence,null]]) {
      const attached=attachW08LearningResult(zone,scope,id,record);
      assert.strictEqual(attached,record);
      const r=view(zone,scope,graph,attached);
      const l=r.learning;assert.ok(l);
      assert.equal(l.history.status,record.history.status);
      assert.equal(l.proposal.status,record.proposal.status);
      assert.equal(l.later.status,record.later.status);
      assert.equal(l.feedback.status,record.feedback.status);
      if(record.history.status==='provided') {
        assert.deepEqual(l.history.episodes.counts,record.history.episodes.counts);
        assert.equal(l.history.reference.counts.observed_share,null);
        assert.equal(l.history.reference.interval_status,'no_eligible_trials');
      }
      if(record.proposal.status==='provided') assert.equal(l.proposal.proposal_id,proposal);
      assert.ok(!JSON.stringify(r).includes('history-source-fixture'));
      assert.ok(!JSON.stringify(r).includes('normalized-ticks'));
      assert.ok(!JSON.stringify(r).includes('feedback_id'));
      assert.ok(!JSON.stringify(r).includes('response-a'));
      assert.ok(!JSON.stringify(r).includes('recorded_tick'));
      assert.ok(!JSON.stringify(r).includes('as_of_tick'));
      assert.ok(!JSON.stringify(r).includes('PRIVATE-'));
    }
    const full=view(zone,scope,graph,fixture.full).learning;
    assert.equal(full.later.status,'corresponds');assert.equal(full.feedback.choice,'not_helpful');
    const unknown=view(zone,scope,graph,fixture.unknown).learning;
    assert.equal(unknown.later.status,'unknown');assert.equal(unknown.later.counts.eligible,0);
    assert.equal(unknown.later.counts.unknown_with_b,1);assert.equal(unknown.feedback.choice,'not_helpful');
    assert.equal(unknown.later.counts.observed_share,null);
  });

  test('scope mismatch and unmatched optional inputs are neutral, not dropped into other module',()=>{
    const g2=projectRuleFlow(graphInput(overview));
    const a2=attachW08LearningResult(zone,overview,null,fixture.alternate);
    const r2=view(zone,overview,g2,a2);
    assert.ok(r2.rule_flow&&r2.learning);
    assert.equal(r2.roles[2].status,'absent');
    assert.equal(r2.members.some(m=>m.member_id==='sensor.reading_lux'),false);
    assert.equal(view(zone,scope,g2,a2).rule_flow,null);
    assert.equal(view(zone,scope,g2,a2).learning,null);
    for(const delta of [{zone_id:'other'},{revision:'7'},{revision:8},{snapshot_id:'changed'},{module_id:'missing'}]) {
      assert.equal(view(zone,{...scope,...delta}),null);
    }
    for(const delta of [{zone_id:'other'},{revision:'7'},{snapshot_id:'changed'},{module_id:'overview'}]) {
      const g=clone(graph);g.scope={...g.scope,...delta};
      assert.equal(view(zone,scope,g).rule_flow,null);
      const l=clone(fixture.full);
      if(Object.hasOwn(delta,'snapshot_id'))l.binding_snapshot_id=delta.snapshot_id;
      else l.context={...l.context,...delta};
      assert.equal(view(zone,scope,graph,l).learning,null);
    }
    for(const result of [fixture.invalid,fixture.invalidProposal]) {
      const attached=attachW08LearningResult(zone,scope,proposal,result);
      assert.equal(attached,null);
      assert.equal(view(zone,scope,graph,attached).learning,null);
    }
    const l=clone(fixture.full);l.proposal.request.scope.revision='7';
    assert.equal(view(zone,scope,graph,l).learning,null);
    const l2=clone(fixture.full);l2.context.observed_member_id='sensor.other_lux';
    assert.equal(view(zone,scope,graph,l2).learning,null);
    console.log('Selected-context cases:',comparisons);
  });
}
