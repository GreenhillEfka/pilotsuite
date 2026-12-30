import assert from 'node:assert/strict';
import { test } from 'node:test';

/**
 * One actual current ComposerV4→RendererV4→shared visual integration.
 * The graph input's branch/back/self-loop/evidence/literal descriptors come
 * from the independently tested synthetic visual fixture. Its scope and the
 * two observed member IDs are explicitly declared for the existing synthetic
 * common host fixture here. No projected graph is handcrafted or inferred.
 */
export function registerRuleFlowCompositionTest({
  composeProjectedZoneModuleView,projectNativeZoneSnapshot,
  hostFixture,w08Fixture,visualFixture,testTools
}) {
  const {inertDocument,walk,withAttr,withClass,exactlyOne,freeze}=testTools;
  function explicitGraphInput(scope,original) {
    assert.equal(original.rules.length,1);
    const rule=original.rules[0];
    const nodes=rule.nodes.map(node=>{
      // Two explicitly supplied test declarations, not discovery or a mapping
      // rule in the product. Other fixture member_id values remain unchanged.
      if(node.node_id==='t')return {...node,member_id:'binary_sensor.presence_group'};
      if(node.node_id==='a')return {...node,member_id:'light.reading'};
      return {...node};
    });
    return {
      scope:{...scope},
      rules:[{...rule,scope:{...scope},nodes,edges:rule.edges.map(edge=>({...edge}))}],
      evidence:original.evidence.map(row=>({...row,scope:{...scope}})),
      coverage:original.coverage===null?null:{...original.coverage,scope:{...scope}},
      proposals:original.proposals.map(row=>({...row,scope:{...scope}}))
    };
  }
  function params(scope,rule) {
    return {scope:{...scope},module_role:'light',bindings:[{
      scope:{...scope},binding_kind:'rule',rule_id:rule.rule_id,rule_revision:rule.rule_revision,
      label:'Fiktive ausdrücklich deklarierte Parameter',
      parameters:[
        {parameter_id:'duration-fixture',label:'Fiktiver Nachlauf',kind:'duration',required:true,unit:'s',value:0},
        {parameter_id:'boolean-fixture',label:'Fiktive boolesche Einstellung',kind:'boolean',required:true,value:false},
        {parameter_id:'optional-reference',label:'Fiktive optionale Referenz',kind:'reference',required:false}
      ]
    }]};
  }
  function options(projection) {
    const calls=[];
    const values=new Map([
      ['binary_sensor.presence_group','Fiktiver Meldewert: keine Anwesenheit gemeldet'],
      ['light.reading','Fiktiver Meldewert: Licht an'],
      ['sensor.reading_lux','Fiktiver Meldewert: 0 lx']
    ]);
    return {calls,stockSnapshotText(member){
      assert.ok(projection.members.includes(member));
      assert.ok(values.has(member.id));
      calls.push(member.id);
      return values.get(member.id);
    }};
  }
  function compareNodeOrEdge(rendered,source) {
    assert.equal(rendered.getAttribute('data-configured'),'true');
    assert.equal(rendered.getAttribute('data-current'),source.current.state);
    assert.equal(rendered.getAttribute('data-historical-links'),String(source.historical_evidence.length));
  }
  test('actual Host→W02→ComposerV4 renders exact GraphV3 branch, loop and observed relations once in same module card, with W08/params intact',()=>{
    const host=freeze(hostFixture),w08=freeze(w08Fixture),originalGraph=freeze(visualFixture);
    const originalBefore=JSON.stringify([host,w08,originalGraph]);
    const projection=projectNativeZoneSnapshot(host.definition,host.snapshot);
    assert.deepEqual(projection,w08.zone);
    const scope=w08.moduleScope;
    const graphInput=explicitGraphInput(scope,originalGraph);
    const parameterInput=params(scope,graphInput.rules[0]);
    const declared={ruleInputs:[graphInput],parameterInputs:[parameterInput],
      learningProjections:[{scope:{...scope},expectedProposalId:w08.proposalId,result:w08.full}]};
    const declaredBefore=JSON.stringify(declared);
    const o=options(projection);
    const composition=composeProjectedZoneModuleView(inertDocument(),projection,declared,
      {stockSnapshotText:o.stockSnapshotText});
    assert.equal(composition.projection,projection);
    const moduleView=composition.moduleViews.find(view=>view.scope.module_id==='lighting');
    const graph=moduleView.ruleProjection;
    assert.equal(composition.ruleProjections[0],graph);
    assert.deepEqual(graph.scope,scope);
    assert.equal(graph.rules.length,1);
    const rule=graph.rules[0];
    assert.equal(rule.rule_id,'rule-example');
    assert.equal(rule.rule_revision,'rule-rev-2');
    assert.equal(rule.label,originalGraph.rules[0].label);
    const root=composition.element;
    const lighting=exactlyOne(withAttr(root,'data-module-id','lighting'));
    const overview=exactlyOne(withAttr(root,'data-module-id','overview'));
    const visual=exactlyOne(withClass(lighting,'ps-rule-flow'));
    assert.equal(visual,exactlyOne(withClass(lighting,'ps-module-detail__rule-references')));
    assert.equal(withClass(overview,'ps-rule-flow').length,0);
    assert.equal(withClass(lighting,'ps-module-detail__rule-label').length,0);
    assert.equal(exactlyOne(withClass(visual,'ps-rule-flow__heading')).textContent,'Regelpfad');
    assert.equal(visual.getAttribute('data-rule-flow-status'),'supplied');
    const ruleArticle=exactlyOne(withAttr(visual,'data-rule-id',rule.rule_id));
    assert.equal(exactlyOne(withClass(ruleArticle,'ps-rule-flow__rule-label')).textContent,rule.label);
    assert.equal(exactlyOne(withClass(ruleArticle,'ps-rule-flow__rule-identity')).textContent,
      'Regel-ID: '+rule.rule_id+' · Revision: '+String(rule.rule_revision));
    const renderedNodes=withClass(ruleArticle,'ps-rule-flow__node');
    const renderedEdges=withClass(ruleArticle,'ps-rule-flow__edge');
    assert.equal(renderedNodes.length,rule.nodes.length);
    assert.equal(renderedEdges.length,rule.edges.length);
    assert.equal(renderedNodes.length,5);
    assert.equal(renderedEdges.length,6);
    for(const node of rule.nodes) {
      const row=exactlyOne(withAttr(ruleArticle,'data-node-id',node.node_id));
      assert.equal(exactlyOne(withClass(row,'ps-rule-flow__node-label')).textContent,node.label);
      compareNodeOrEdge(row,node);
    }
    for(const edge of rule.edges) {
      const row=exactlyOne(withAttr(ruleArticle,'data-edge-id',edge.edge_id));
      assert.equal(row.getAttribute('data-from-node-id'),edge.from_node_id);
      assert.equal(row.getAttribute('data-to-node-id'),edge.to_node_id);
      compareNodeOrEdge(row,edge);
      const arrows=withClass(row,'ps-rule-flow__arrow');
      assert.equal(exactlyOne(arrows).textContent,'→');
      assert.equal(arrows[0].getAttribute('aria-hidden'),'true');
      const labels=withClass(row,'ps-rule-flow__edge-label');
      assert.equal(labels.length,edge.label===null?0:1);
      if(labels.length) assert.equal(labels[0].textContent,edge.label);
    }
    assert.deepEqual(renderedEdges.map(row=>[row.getAttribute('data-from-node-id'),row.getAttribute('data-to-node-id')]),
      rule.edges.map(edge=>[edge.from_node_id,edge.to_node_id]));
    assert.equal(exactlyOne(withAttr(ruleArticle,'data-edge-id','loop-back')).getAttribute('data-to-node-id'),'t');
    const self=exactlyOne(withAttr(ruleArticle,'data-edge-id','self'));
    assert.equal(self.getAttribute('data-from-node-id'),'c1');assert.equal(self.getAttribute('data-to-node-id'),'c1');
    assert.ok(!renderedEdges.some(row=>row.getAttribute('data-from-node-id')==='isolated'||row.getAttribute('data-to-node-id')==='isolated'));
    assert.equal(exactlyOne(withAttr(ruleArticle,'data-edge-id','t-c2')).getAttribute('data-current'),'unknown');
    assert.equal(exactlyOne(withAttr(ruleArticle,'data-edge-id','c2-a')).getAttribute('data-current'),'active_evidenced');
    assert.equal(exactlyOne(withAttr(ruleArticle,'data-node-id','isolated')).getAttribute('data-current'),'active_evidenced');
    assert.equal(exactlyOne(withAttr(ruleArticle,'data-node-id','a')).getAttribute('data-current'),'unknown');
    assert.equal(exactlyOne(withAttr(ruleArticle,'data-node-id','t')).getAttribute('data-historical-links'),'1');
    assert.deepEqual(renderedEdges.filter(row=>row.getAttribute('data-current')==='active_evidenced').map(row=>row.getAttribute('data-edge-id')),['c2-a']);
    assert.ok(visual.textContent.includes('Unbekannt bedeutet nicht inaktiv.'));
    assert.ok(!visual.textContent.includes('RAW-HISTORICAL-ID'));
    assert.ok(!visual.textContent.includes('RAW-CURRENT-ID'));
    assert.ok(!visual.textContent.includes('RAW-UNKNOWN-REASON'));
    assert.ok(!visual.textContent.includes('SEPARATE-PROPOSAL-LABEL'));
    assert.equal(walk(visual).filter(node=>node.tagName==='button').length,0);
    assert.equal(walk(visual).filter(node=>node.tagName==='form').length,0);

    // Independent existing W08 and parameter views remain in the same card.
    assert.equal(withAttr(root,'data-role','presence').length,1);
    assert.equal(exactlyOne(withClass(exactlyOne(withAttr(lighting,'data-parameter-id','duration-fixture')),'ps-module-detail__parameter-value')).textContent,'0');
    assert.equal(exactlyOne(withClass(exactlyOne(withAttr(lighting,'data-parameter-id','boolean-fixture')),'ps-module-detail__parameter-value')).textContent,'false');
    assert.equal(withClass(exactlyOne(withAttr(lighting,'data-parameter-id','optional-reference')),'ps-module-detail__parameter-value').length,0);
    assert.equal(moduleView.learningResult,w08.full);
    assert.equal(exactlyOne(withClass(lighting,'ps-module-detail__learning-later')).getAttribute('data-learning-status'),'corresponds');
    assert.equal(exactlyOne(withClass(lighting,'ps-module-detail__learning-choice')).textContent,'not_helpful');
    assert.deepEqual(o.calls,['binary_sensor.presence_group','light.reading','sensor.reading_lux','light.reading']);
    assert.equal(JSON.stringify(declared),declaredBefore);

    // A real explicitly empty graph output has the original neutral visual;
    // an absent graph on the other module is omitted.
    const emptyInput={scope:{...scope},rules:[],evidence:[],coverage:null,proposals:[]};
    const emptyOptions=options(projection);
    const empty=composeProjectedZoneModuleView(inertDocument(),projection,{ruleInputs:[emptyInput],
      learningProjections:declared.learningProjections},{stockSnapshotText:emptyOptions.stockSnapshotText});
    const emptyCard=exactlyOne(withAttr(empty.element,'data-module-id','lighting'));
    const neutral=exactlyOne(withClass(emptyCard,'ps-rule-flow'));
    assert.equal(neutral.getAttribute('data-rule-flow-status'),'supplied');
    assert.equal(exactlyOne(withClass(neutral,'ps-rule-flow__neutral')).textContent,'Keine konfigurierte Regelstruktur vorgelegt.');
    assert.equal(withClass(neutral,'ps-rule-flow__rule').length,0);
    assert.equal(withClass(exactlyOne(withAttr(empty.element,'data-module-id','overview')),'ps-rule-flow').length,0);
    assert.equal(empty.moduleViews.find(m=>m.scope.module_id==='lighting').learningResult,w08.full);
    assert.equal(JSON.stringify([host,w08,originalGraph]),originalBefore);
    console.log(JSON.stringify({case:'actual-GraphV3-ComposerV4-shared-visual-on-same-module',scope,
      supplied_nodes:rule.nodes.length,supplied_directed_edges:rule.edges.length,
      one_visual_section:true,back_edge_and_self_loop_retained:true,isolated_node_no_inferred_edge:true,
      literal_labels_retained:true,current_edges:['c2-a'],isolated_current_node:'isolated',
      historical_node:'t',unknown_node:'a',raw_evidence_or_proposal_not_rendered:true,
      presence_once:true,parameters_zero_false_optional_unchanged:true,original_w08_preserved:true,
      explicit_empty_neutral:true,absent_graph_omitted:true,actual_product_or_browser:false}));
  });
}
