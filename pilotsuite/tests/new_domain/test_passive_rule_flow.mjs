import test from 'node:test';
import assert from 'node:assert/strict';

/* Same function is called by the normal file runner and read-only in-memory
 * verification. All fixtures are invented descriptors; no product inputs. */
export function registerRuleFlowTests(projectRuleFlow) {
  function scope() {
    return {zone_id:'zone-example-A',revision:7,snapshot_id:'snapshot-A7',module_id:'module-light'};
  }
  function rule(s, id='rule-example-light', rev='v2', label='Licht im Beispielraum') {
    return {scope:{...s},rule_id:id,rule_revision:rev,label,
      nodes:[
        {node_id:'t',kind:'trigger',label:'Belegte Meldung',member_id:'member-presence'},
        {node_id:'c',kind:'condition',label:'Bedingung',member_id:null},
        {node_id:'a',kind:'action',label:'Konfigurierter Ausgang',member_id:'member-light'}
      ],
      edges:[
        {edge_id:'t-c',from_node_id:'t',to_node_id:'c',label:null},
        {edge_id:'c-a',from_node_id:'c',to_node_id:'a',label:'Bedingung erfüllt'}
      ]};
  }
  function fixture() {
    const s=scope();
    return {scope:s,rules:[rule(s)],evidence:[],coverage:null,proposals:[]};
  }
  function evidence(input, options={}) {
    const r=input.rules[0];
    return {scope:{...input.scope},rule_id:r.rule_id,rule_revision:r.rule_revision,
      target_kind:'node',target_id:'t',state:'historical_observed',
      evidence_id:'evidence-1',run_id:'native-run-1',observed_at:'2026-01-02T03:04:05Z',reason:null,
      ...options};
  }
  function uncertainty(input, options={}) {
    return evidence(input,{state:'unknown',evidence_id:null,run_id:null,observed_at:null,
      reason:'Keine gesicherte aktuelle Zuordnung.',...options});
  }
  function proposal(input, opts={}) {
    return {scope:{...input.scope},proposal_id:'proposal-observation-1',
      label:'Beobachtung gezielt prüfen',rationale:'Vergleichsbeleg ausdrücklich getrennt.',
      rule_ref:null,...opts};
  }
  function reject(input, pattern) { assert.throws(()=>projectRuleFlow(input),{name:'TypeError',message:pattern}); }

  test('configured descriptors alone do not claim a current or past relationship',()=>{
    const input=fixture(), before=JSON.stringify(input), out=projectRuleFlow(input);
    assert.equal(out.schema,'pilotsuite.passive-rule-flow/1');
    assert.deepEqual(out.scope,scope());
    assert.equal(out.coverage,null);
    assert.deepEqual(out.proposals,[]);
    assert.deepEqual(out.evidence,[]);
    assert.deepEqual(out.rules[0].nodes.map(n=>[n.node_id,n.kind,n.label,n.member_id]),
      input.rules[0].nodes.map(n=>[n.node_id,n.kind,n.label,n.member_id]));
    assert.deepEqual(out.rules[0].edges.map(e=>[e.edge_id,e.from_node_id,e.to_node_id,e.label]),
      input.rules[0].edges.map(e=>[e.edge_id,e.from_node_id,e.to_node_id,e.label]));
    for(const element of [...out.rules[0].nodes,...out.rules[0].edges]) {
      assert.equal(element.configured,true);
      assert.deepEqual(element.historical_evidence,[]);
      assert.equal(element.current.state,'unknown');
      assert.deepEqual(element.current.evidence_ids,[]);
    }
    assert.equal(JSON.stringify(input),before);
  });
  test('an explicitly active edge and historical trigger are independent; no inferred propagation',()=>{
    const input=fixture();
    input.evidence.push(evidence(input),evidence(input,{evidence_id:'evt-active',run_id:'run-now',
      observed_at:'2026-01-03T03:04:05Z',state:'active_evidenced',target_kind:'edge',target_id:'c-a'}));
    const out=projectRuleFlow(input), r=out.rules[0];
    assert.deepEqual(r.nodes[0].historical_evidence,['evidence-1']);
    assert.equal(r.nodes[0].current.state,'unknown');
    assert.equal(r.edges[1].current.state,'active_evidenced');
    assert.deepEqual(r.edges[1].current.evidence_ids,['evt-active']);
    assert.deepEqual(r.edges[0].current.evidence_ids,[]);
    assert.equal(r.edges[0].current.state,'unknown');
    assert.equal(r.nodes[1].current.state,'unknown');
    assert.equal(r.nodes[2].current.state,'unknown');
    assert.match(out.statement_limit,/kein Nachweis einer Gerätewirkung/);
  });
  test('same explicit observation relation can address a node and edge without copying the evidence record',()=>{
    const input=fixture(), active=evidence(input,{state:'active_evidenced'});
    input.evidence.push(active,{...active,target_kind:'edge',target_id:'t-c'});
    const out=projectRuleFlow(input),r=out.rules[0];
    assert.equal(out.evidence.length,1);
    assert.equal(out.evidence[0].evidence_id,'evidence-1');
    assert.equal(out.evidence[0].run_id,'native-run-1');
    assert.deepEqual(r.nodes[0].current.evidence_ids,['evidence-1']);
    assert.deepEqual(r.edges[0].current.evidence_ids,['evidence-1']);
    assert.equal(r.nodes[1].current.state,'unknown');
  });
  test('historical and current explicit evidence for one same-revision target remain separate',()=>{
    const input=fixture();
    input.evidence.push(evidence(input),evidence(input,{state:'active_evidenced',
      evidence_id:'active-2',run_id:'run-2',observed_at:'2026-01-03T03:04:05Z',reason:'Expliziter Laufbezug'}));
    const out=projectRuleFlow(input);
    assert.deepEqual(out.rules[0].nodes[0].historical_evidence,['evidence-1']);
    assert.deepEqual(out.rules[0].nodes[0].current,
      {state:'active_evidenced',evidence_ids:['active-2'],reasons:['Expliziter Laufbezug']});
    assert.equal(out.evidence[0].state,'historical_observed');
    assert.equal(out.evidence[1].state,'active_evidenced');
  });
  test('unknown without evidence identity preserves the supplied reason without fabricating a record',()=>{
    const input=fixture();
    input.evidence.push(uncertainty(input),evidence(input));
    const out=projectRuleFlow(input), node=out.rules[0].nodes[0];
    assert.equal(out.evidence.length,1);
    assert.deepEqual(node.historical_evidence,['evidence-1']);
    assert.deepEqual(node.current,{state:'unknown',evidence_ids:[],
      reasons:['Keine gesicherte aktuelle Zuordnung.']});
  });
  test('explicit identified uncertainty stays unknown and claim metadata remains exact',()=>{
    const input=fixture();
    input.evidence.push(uncertainty(input,{evidence_id:'assessment-1',reason:'Datenlage unklar'}));
    const out=projectRuleFlow(input),node=out.rules[0].nodes[0];
    assert.deepEqual(node.current,{state:'unknown',evidence_ids:['assessment-1'],reasons:['Datenlage unklar']});
    assert.deepEqual(out.evidence,[{evidence_id:'assessment-1',rule_id:input.rules[0].rule_id,
      rule_revision:'v2',state:'unknown',run_id:null,observed_at:null,reason:'Datenlage unklar'}]);
  });
  test('explicit unknown and active on same element contradict; historical and unknown do not',()=>{
    const input=fixture();
    input.evidence.push(uncertainty(input),evidence(input,{state:'active_evidenced'}));
    reject(input,/contradictory current claims/);
    const separate=fixture();
    separate.evidence.push(uncertainty(separate),evidence(separate));
    assert.equal(projectRuleFlow(separate).rules[0].nodes[0].current.state,'unknown');
  });
  test('coverage and proposal without configured graph are separate; an empty graph never invents a gap',()=>{
    const input=fixture();input.rules=[];
    const none=projectRuleFlow(input);
    assert.deepEqual(none.rules,[]); assert.equal(none.coverage,null);
    input.coverage={scope:{...input.scope},zustand:'belegte Lücke',gruende:['Ausdrücklich festgestellt.']};
    input.proposals=[proposal(input)];
    const out=projectRuleFlow(input);
    assert.deepEqual(out.rules,[]);
    assert.deepEqual(out.coverage,{zustand:'belegte Lücke',gruende:['Ausdrücklich festgestellt.']});
    assert.deepEqual(out.proposals,[{proposal_id:'proposal-observation-1',
      label:'Beobachtung gezielt prüfen',rationale:'Vergleichsbeleg ausdrücklich getrennt.',rule_ref:null}]);
    assert.deepEqual(out.evidence,[]);
  });
  test('existing N3 coverage passes through independently from rule graph and a review proposal',()=>{
    for(const state of ['passt','unklar','belegte Lücke']){
      const input=fixture(), r=input.rules[0];
      input.coverage={scope:{...input.scope},zustand:state,gruende:['Vorgegebener fachlicher Befund.']};
      input.proposals=[proposal(input,{rule_ref:{rule_id:r.rule_id,rule_revision:r.rule_revision}})];
      const out=projectRuleFlow(input);
      assert.deepEqual(out.coverage,{zustand:state,gruende:['Vorgegebener fachlicher Befund.']});
      assert.equal(out.rules.length,1);
      assert.equal(out.rules[0].nodes.length,3);
      assert.equal(out.proposals[0].rule_ref.rule_id,r.rule_id);
      assert.equal(out.proposals[0].rule_ref.rule_revision,r.rule_revision);
    }
  });
  test('rule, evidence, coverage and proposal contexts reject mismatch in all four typed scope fields',()=>{
    const differences={zone_id:'other-zone',revision:'7',snapshot_id:'other-snapshot',module_id:'other-module'};
    for(const [key,value] of Object.entries(differences)){
      for(const location of ['rule','evidence','coverage','proposal']){
        const input=fixture(),bad={...input.scope,[key]:value};
        if(location==='rule') input.rules[0].scope=bad;
        if(location==='evidence') input.evidence=[evidence(input,{scope:bad})];
        if(location==='coverage') input.coverage={scope:bad,zustand:'unklar',gruende:[]};
        if(location==='proposal') input.proposals=[proposal(input,{scope:bad})];
        reject(input,/scope differs/);
      }
    }
    const input=fixture();
    input.scope.revision='007'; input.rules[0].scope.revision='007';
    input.rules[0].rule_revision=0;
    const out=projectRuleFlow(input);
    assert.equal(out.scope.revision,'007'); assert.equal(out.rules[0].rule_revision,0);
  });
  test('duplicate rule IDs, duplicate nodes or edges, and undeclared endpoints are denied',()=>{
    let x=fixture();x.rules.push({...rule(x.scope),rule_revision:'v3'});
    reject(x,/duplicate rule/);
    x=fixture();x.rules[0].nodes.push({...x.rules[0].nodes[0]});
    reject(x,/duplicate node/);
    x=fixture();x.rules[0].edges.push({...x.rules[0].edges[0]});
    reject(x,/duplicate edge/);
    x=fixture();x.rules[0].edges[0].from_node_id='not-declared';
    reject(x,/undeclared endpoint/);
    x=fixture();x.rules[0].nodes[0].kind='device_effect';
    reject(x,/unknown node kind/);
  });
  test('positive evidence needs exact target, rule revision, run identity, evidence ID and supplied time',()=>{
    for(const options of [
      {rule_id:'unrelated-rule'}, {rule_revision:'old'}, {target_id:'not-declared'},
      {target_kind:'rule'}, {state:'inactive'}, {evidence_id:null}, {run_id:null},
      {observed_at:null}, {observed_at:''}
    ]){
      const x=fixture(); x.evidence=[evidence(x,options)];
      assert.throws(()=>projectRuleFlow(x),TypeError);
    }
    let x=fixture();x.rules[0].rule_revision=2;
    x.evidence=[evidence(x,{rule_revision:'2'})];
    reject(x,/undeclared rule revision/);
  });
  test('duplicate target relation and contradictory metadata for the same evidence ID are denied',()=>{
    let x=fixture(); const e=evidence(x);
    x.evidence=[e,e]; reject(x,/duplicate evidence relation/);
    for(const altered of [
      {run_id:'different-run'}, {observed_at:'different-time'}, {state:'active_evidenced'}, {reason:'different'}
    ]){
      x=fixture(); x.evidence=[evidence(x),evidence(x,{target_id:'c',...altered})];
      reject(x,/contradictory metadata/);
    }
    x=fixture();x.rules.push(rule(x.scope,'rule-other'));
    x.evidence=[evidence(x),evidence(x,{rule_id:'rule-other'})];
    reject(x,/contradictory metadata/);
  });
  test('node IDs and labels can coincide across rules; evidence does not cross rule identity',()=>{
    const x=fixture(); x.rules.push(rule(x.scope,'rule-other','v2',x.rules[0].label));
    x.evidence=[evidence(x,{state:'active_evidenced',rule_id:'rule-other',target_id:'a'})];
    const out=projectRuleFlow(x);
    assert.deepEqual(out.rules.map(r=>r.rule_id),['rule-example-light','rule-other']);
    assert.equal(out.rules[0].nodes[2].current.state,'unknown');
    assert.equal(out.rules[1].nodes[2].current.state,'active_evidenced');
    assert.equal(out.rules[1].nodes[1].current.state,'unknown');
    assert.equal(out.rules[1].edges[1].current.state,'unknown');
  });
  test('explicit graph topology including repeated branch endpoints or loop is preserved without added relation',()=>{
    const x=fixture();x.rules[0].edges.push(
      {edge_id:'parallel-label',from_node_id:'t',to_node_id:'c',label:'Anderer Zweig'},
      {edge_id:'loop',from_node_id:'a',to_node_id:'t',label:'Expliziter Rückbezug'});
    const out=projectRuleFlow(x);
    assert.deepEqual(out.rules[0].edges.map(e=>[e.edge_id,e.from_node_id,e.to_node_id]),
      x.rules[0].edges.map(e=>[e.edge_id,e.from_node_id,e.to_node_id]));
    for(const edge of out.rules[0].edges) assert.equal(edge.current.state,'unknown');
  });
  test('invalid explicit unknown, invalid coverage, and wrong existing proposal reference are denied',()=>{
    const x=fixture();x.evidence=[uncertainty(x,{reason:null})];reject(x,/needs a supplied reason/);
    x.evidence=[uncertainty(x,{run_id:'some-run'})];reject(x,/unidentified uncertainty/);
    x.evidence=[];x.coverage={scope:{...x.scope},zustand:'confirmed',gruende:[]};
    reject(x,/unknown declared coverage/);
    x.coverage=null; x.proposals=[proposal(x,{rule_ref:{rule_id:'other-rule',rule_revision:'v2'}})];
    reject(x,/undeclared existing rule revision/);
    x.proposals=[proposal(x,{rule_ref:{rule_id:x.rules[0].rule_id,rule_revision:'v1'}})];
    reject(x,/undeclared existing rule revision/);
    x.proposals=[proposal(x),proposal(x)];reject(x,/duplicate proposal/);
  });
  test('closed descriptive record shape and revision types, no ignored extra descriptors',()=>{
    for(const bad of [false,-1,1.5,NaN,Infinity,{},null,' ']){
      let x=fixture();x.scope.revision=bad; x.rules[0].scope.revision=bad;
      assert.throws(()=>projectRuleFlow(x),TypeError);
    }
    let x=fixture();x.rules[0].nodes[0].extra='not a declared descriptor';
    reject(x,/unexpected or missing fields/);
    x=fixture();x.rules[0].edges[0].label=undefined;reject(x,/expected nonempty text/);
    x=fixture();delete x.rules[0].nodes[1];reject(x,/complete bounded array/);
    x=fixture();x.rules=[...Array.from({length:257},(_,i)=>rule(x.scope,'rule-'+i))];
    reject(x,/complete bounded array/);
  });
  test('exact common identity format aligns with the role projection, no trim/rewrite or extra ID length restriction',()=>{
    for(const field of ['zone_id','revision','snapshot_id','module_id']){
      const x=fixture();x.scope[field]=' padded ';x.rules[0].scope[field]=' padded ';
      reject(x,/expected a nonempty exact identifier/);
    }
    for(const field of ['rule_id','rule_revision']){
      const x=fixture();x.rules[0][field]=' padded';
      reject(x,/expected a nonempty exact identifier/);
    }
    const x=fixture();
    x.scope.zone_id='opaque inner space ' + 'x'.repeat(520);
    x.rules[0].scope.zone_id=x.scope.zone_id;
    x.scope.revision=-0;x.rules[0].scope.revision=0;
    x.rules[0].nodes[0].member_id='inner space';
    const out=projectRuleFlow(x);
    assert.equal(out.scope.zone_id,x.scope.zone_id);
    assert.ok(Object.is(out.scope.revision,-0));
    assert.equal(out.rules[0].nodes[0].member_id,'inner space');
    const y=fixture();y.evidence=[evidence(y,{evidence_id:'padded '})];
    reject(y,/expected a nonempty exact identifier/);
    const z=fixture();z.proposals=[proposal(z,{proposal_id:' padded'})];
    reject(z,/expected a nonempty exact identifier/);
  });
  test('detached frozen output is stable, no mutation or accidental alias to caller records',()=>{
    const x=fixture();
    x.evidence=[evidence(x)];
    x.coverage={scope:{...x.scope},zustand:'unklar',gruende:['Fachbefund']};
    x.proposals=[proposal(x)];
    const before=JSON.stringify(x), out=projectRuleFlow(x);
    assert.equal(before,JSON.stringify(x));
    const original=JSON.stringify(out);
    x.scope.module_id='new-module';x.rules[0].nodes[0].label='changed';
    x.evidence[0].run_id='new-run';x.coverage.gruende[0]='changed';x.proposals[0].label='new';
    assert.equal(JSON.stringify(out),original);
    for(const item of [out,out.scope,out.rules,out.rules[0],out.rules[0].nodes,
      out.rules[0].nodes[0],out.rules[0].nodes[0].current,out.rules[0].nodes[0].current.evidence_ids,
      out.evidence,out.evidence[0],out.coverage,out.coverage.gruende,out.proposals,out.proposals[0]])
      assert.equal(Object.isFrozen(item),true);
  });
  test('anonymous uncertainty and identified assessment sharing one reason are order-independent',()=>{
    // Exact independent Mac case: current scope, same rule/target, one
    // anonymous supplied reason and one already identified assessment.
    const scope={zone_id:'z',revision:'00',snapshot_id:'p',module_id:'m'};
    const ref={scope,rule_id:'r',rule_revision:0};
    const rule={...ref,label:'Gleicher Titel',nodes:[{node_id:'x',kind:'action',label:'Ausgang',member_id:'fiktiv'}],edges:[]};
    const a={...ref,target_kind:'node',target_id:'x',state:'unknown',evidence_id:null,run_id:null,
      observed_at:null,reason:'Zuordnung offen'};
    const b={...a,evidence_id:'assessment'};
    const run=evidence=>projectRuleFlow({scope,rules:[rule],evidence,coverage:null,proposals:[]});
    const ab=run([a,b]),ba=run([b,a]);
    assert.deepEqual(ab,ba);
    assert.deepEqual(ab.rules[0].nodes[0].current,{state:'unknown',evidence_ids:['assessment'],reasons:['Zuordnung offen']});
    assert.deepEqual(ab.evidence,[{evidence_id:'assessment',rule_id:'r',rule_revision:0,state:'unknown',
      run_id:null,observed_at:null,reason:'Zuordnung offen'}]);
  });
  test('anonymous uncertainty duplicate and identified relation duplicates remain independent and denied in every order',()=>{
    const input=fixture(),a=uncertainty(input,{reason:'Zuordnung offen'});
    const b={...a,evidence_id:'assessment'},c={...a,evidence_id:'other-assessment'};
    for(const rows of [[a,a],[a,b,a],[b,a,a],[a,a,b]]){
      const x=fixture();x.evidence=rows;reject(x,/duplicate uncertainty declaration/);
    }
    for(const rows of [[b,b],[b,a,b],[a,b,b]]) {
      const x=fixture();x.evidence=rows;reject(x,/duplicate evidence relation/);
    }
    const x=fixture();x.evidence=[b,c,a];
    const got=projectRuleFlow(x);
    assert.deepEqual(got.rules[0].nodes[0].current,
      {state:'unknown',evidence_ids:['assessment','other-assessment'],reasons:['Zuordnung offen']});
    const y=fixture();y.evidence=[a,{...a,reason:'Andere ausdrücklich unklare Zuordnung'},{...a,target_id:'c'}];
    const other=projectRuleFlow(y);
    assert.deepEqual(other.rules[0].nodes[0].current.reasons,['Zuordnung offen','Andere ausdrücklich unklare Zuordnung']);
    assert.deepEqual(other.rules[0].nodes[1].current.reasons,['Zuordnung offen']);
    assert.equal(other.evidence.length,0);
  });
}
