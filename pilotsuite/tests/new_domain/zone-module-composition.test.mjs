import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal injected DOM fixture; no product/output stubs for any projectors.
class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.className = '';
    this.parentNode = null;
    this.children = [];
    this.attributes = new Map();
    this.ownText = '';
  }
  set textContent(value) {
    this.ownText = String(value);
    this.children = [];
  }
  get textContent() {
    return this.ownText + this.children.map(node => node.textContent).join('');
  }
  append(...nodes) {
    for (const node of nodes) {
      assert.equal(node.parentNode, null);
      node.parentNode = this;
      this.children.push(node);
    }
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
}

function documentFixture() {
  const created = [];
  return {
    created,
    createElement(tagName) {
      const row = new Element(tagName);
      created.push(row);
      return row;
    },
  };
}

function descendants(node, match) {
  return [...(match(node) ? [node] : []),
    ...node.children.flatMap(child => descendants(child, match))];
}

function fixture() {
  const zone_id = 'zone-reading-room', revision = 7, snapshot_id = 'snapshot-17';
  const P = 'binary_sensor.presence_group', M = 'binary_sensor.motion',
    L = 'light.reading', X = 'sensor.reading_lux', AUX = 'sensor.other_lux';
  const scope = module_id => ({zone_id,revision,snapshot_id,module_id});
  const moduleScope = module_id => ({zone_id,revision,module_id});
  const assignment = (module_id, role, reference_id, member_ids, report_member_id) =>
    ({...moduleScope(module_id),role,reference_id,member_ids,report_member_id});
  const zoneSnapshot = {
    zone_id,revision,snapshot_id,
    memberships:[
      {id:X,basis:['effective','direct']},{id:P,basis:['direct']},
      {id:L,basis:[]},{id:M,basis:['effective']},{id:AUX,basis:['direct']},
    ],
    members:[
      {id:X,snapshot_id,state:'0.00',numeric:0,unit:'lx',
        source_id:'source-fixture',reported_at:'2030-01-01T10:00:00Z'},
      {id:P,snapshot_id,state:'off'},
      {id:M,snapshot_id,state:'on'},
      {id:L,snapshot_id,state:'on',brightnessPct:25},
      {id:AUX,snapshot_id,state:'42',numeric:42,unit:'lx'},
    ],
    modules:[moduleScope('overview'),moduleScope('lighting')],
    assignments:[
      assignment(null,'presence','main-presence',[M],P),
      assignment('lighting','light','reading-light',[L],L),
      assignment('overview','light','reading-light',[L],L),
      assignment('lighting','lux','selected-lux',[X],X),
    ],
  };
  const lighting = scope('lighting');
  const rule_id = 'existing-reading-rule', rule_revision = 2;
  const ruleInputs = [{
    scope:lighting,
    rules:[{
      scope:lighting,rule_id,rule_revision,label:'Bestehende Leselicht-Regel',
      nodes:[
        {node_id:'configured-trigger',kind:'trigger',label:'Belegte Meldereferenz',member_id:P},
        // Caller declares a legitimate cross-zone graph relationship. It is
        // not a role member or observation of this zone.
        {node_id:'configured-condition',kind:'condition',label:'Weiterer Zonenbezug',
          member_id:'binary_sensor.other_zone_signal'},
        {node_id:'configured-action',kind:'action',label:'Deklariertes Lichtziel',member_id:L},
      ],
      edges:[
        {edge_id:'explicit-entry',from_node_id:'configured-trigger',
          to_node_id:'configured-condition',label:null},
        {edge_id:'explicit-output',from_node_id:'configured-condition',
          to_node_id:'configured-action',label:'Deklarierte Kante'},
      ],
    }],
    evidence:[
      {scope:lighting,rule_id,rule_revision,target_kind:'edge',target_id:'explicit-output',
        state:'active_evidenced',evidence_id:'explicit-current-evidence',
        run_id:'explicit-run',observed_at:'2030-01-01T10:00:00Z',reason:null},
      {scope:lighting,rule_id,rule_revision,target_kind:'node',target_id:'configured-trigger',
        state:'historical_observed',evidence_id:'explicit-prior-evidence',
        run_id:'explicit-prior-run',observed_at:'2029-12-31T10:00:00Z',reason:null},
    ],
    coverage:{scope:lighting,zustand:'unklar',gruende:['Getrennt gelieferte Feststellung.']},
    proposals:[],
  }];
  const parameterInputs = [
    {scope:lighting,module_role:'lux',bindings:[
      {scope:lighting,binding_kind:'helper',helper_id:'existing-light-level-helper',
        helper_revision:'helper-v2',label:'Bestehender Schwellenwert-Helfer',parameters:[
          {parameter_id:'threshold',label:'Deklarierter Schwellenwert',kind:'illuminance',
            required:true,unit:'lx',value:0},
        ]},
    ]},
    {scope:lighting,module_role:'light',bindings:[
      {scope:lighting,binding_kind:'rule',rule_id,rule_revision,
        label:'Parameter der vorhandenen Leselicht-Regel',parameters:[
          {parameter_id:'delay',label:'Deklarierter Nachlaufwert',kind:'duration',
            required:true,unit:'s',value:0},
          {parameter_id:'enabled',label:'Deklariertes boolesches Feld',kind:'boolean',
            required:false,value:false},
          {parameter_id:'option',label:'Optionale Dauer',kind:'duration',
            required:false,unit:'min'},
        ]},
    ]},
  ];
  return {input:{zoneSnapshot,ruleInputs,parameterInputs}, ids:{P,M,L,X,AUX,rule_id}};
}

export function registerZoneModuleCompositionTest({composeZoneModuleView: compose,
  composeProjectedZoneModuleView: composeProjected}, computedW08, hostContext) {
  test('one actual shared frontend composition: same scope, explicit evidence and parameters, atomic neutral/failure', () => {
    const {input, ids} = fixture(), document = documentFixture();
    const calls = [];
    // Only the existing caller-supplied formatter boundary is substituted in this
    // isolated test. It receives the actual canonical member objects.
    const options = {stockSnapshotText(member) {
      calls.push(member);
      return member.numeric === null ? 'Meldung ' + member.state : String(member.numeric) + ' ' + member.unit;
    }};
    const before = JSON.stringify(input);
    const result = compose(document,input,options);
    assert.equal(JSON.stringify(input),before);
    assert.equal(result.projection.zone_id,input.zoneSnapshot.zone_id);
    assert.equal(result.projection.revision,7);
    assert.equal(result.projection.snapshot_id,'snapshot-17');
    assert.equal(result.element.parentNode,null);
    assert.equal(result.element.tagName,'section');
    assert.equal(result.element.getAttribute('data-zone-id'),input.zoneSnapshot.zone_id);
    assert.equal(result.element.getAttribute('data-revision-type'),'number');
    assert.equal(result.element.getAttribute('data-snapshot-id'),'snapshot-17');

    const lighting = result.moduleViews.find(row => row.scope.module_id === 'lighting');
    const overview = result.moduleViews.find(row => row.scope.module_id === 'overview');
    const shared = result.projection.presence;
    assert.equal(shared.report_member_id,ids.P);
    for (const module of result.projection.modules) assert.strictEqual(module.roles.presence,shared);
    assert.deepEqual(calls.map(row => row.id),[ids.P,ids.L,ids.X,ids.L]);
    for (const report of calls) assert.strictEqual(report,
      result.projection.members.find(row => row.id === report.id));
    assert.equal(calls[0].state,'off');
    assert.equal(calls[2].numeric,0);
    assert.equal(descendants(result.element,node=>node.getAttribute('data-role')==='presence').length,1);
    const cards = descendants(result.element,node=>node.getAttribute('data-role')==='lux');
    assert.equal(cards.length,2);
    const known = cards.find(node=>node.getAttribute('data-status')==='known');
    assert.ok(known.textContent.includes('0 lx'));
    assert.equal(cards.find(node=>node.getAttribute('data-status')==='absent')
      .getAttribute('data-reason'),'NO_DECLARATION');

    const graph = result.ruleProjections[0];
    assert.equal(result.ruleProjections.length,1);
    assert.strictEqual(lighting.ruleProjection,graph);
    assert.deepEqual(graph.scope,lighting.scope);
    assert.equal(graph.rules[0].rule_id,ids.rule_id);
    assert.equal(graph.rules[0].edges[1].current.state,'active_evidenced');
    assert.deepEqual(graph.rules[0].edges[1].current.evidence_ids,['explicit-current-evidence']);
    assert.equal(graph.rules[0].edges[0].current.state,'unknown');
    assert.equal(graph.rules[0].nodes[2].current.state,'unknown');
    assert.deepEqual(graph.rules[0].nodes[0].historical_evidence,['explicit-prior-evidence']);
    assert.equal(graph.rules[0].nodes[1].member_id,'binary_sensor.other_zone_signal');
    assert.equal(result.projection.memberships.some(row=>row.id==='binary_sensor.other_zone_signal'),false);
    assert.equal(graph.coverage.zustand,'unklar');
    assert.equal(overview.ruleProjection,null);
    assert.equal(result.ruleProjections.length,1);
    assert.ok(result.element.textContent.includes('Bestehende Leselicht-Regel'));

    const lightParams=lighting.parameterProjections.light, luxParams=lighting.parameterProjections.lux;
    assert.equal(result.parameterProjections.length,2);
    assert.strictEqual(result.parameterProjections[0],lightParams);
    assert.strictEqual(result.parameterProjections[1],luxParams);
    assert.deepEqual(lightParams.scope,lighting.scope);
    assert.deepEqual(luxParams.scope,lighting.scope);
    assert.equal(lightParams.bindings[0].rule_revision,graph.rules[0].rule_revision);
    assert.equal(lightParams.bindings[0].parameters[0].value,0);
    assert.equal(lightParams.bindings[0].parameters[1].value,false);
    assert.equal(lightParams.bindings[0].parameters[2].status,'optional');
    assert.equal(Object.hasOwn(lightParams.bindings[0].parameters[2],'value'),false);
    assert.equal(luxParams.bindings[0].helper_id,'existing-light-level-helper');
    assert.equal(luxParams.bindings[0].parameters[0].value,0);
    assert.ok(result.element.textContent.includes('Bestehender Schwellenwert-Helfer'));
    const paramRows=descendants(result.element,node=>node.getAttribute('data-parameter-id')!==null);
    const parameterRow = id => paramRows.find(row=>row.getAttribute('data-parameter-id')===id);
    assert.equal(parameterRow('threshold').getAttribute('data-parameter-status'),'konfiguriert');
    assert.equal(parameterRow('enabled').getAttribute('data-parameter-status'),'konfiguriert');
    assert.ok(parameterRow('enabled').textContent.includes('false'));
    assert.equal(parameterRow('option').getAttribute('data-parameter-status'),'optional');
    assert.equal(lighting.parameterProjections.presence,null);
    assert.deepEqual(overview.parameterProjections,{presence:null,light:null,lux:null});
    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.parameterProjections[0].bindings[0].parameters[0]));
    assert.ok(Object.isFrozen(result.ruleProjections[0]));
    assert.ok(Object.isFrozen(result.moduleViews[0].scope));

    // Missing descriptor inputs do not create an empty fake graph, and an
    // explicitly provided empty graph remains a different supplied object.
    const noDescriptors=compose(documentFixture(),{zoneSnapshot:fixture().input.zoneSnapshot},
      {stockSnapshotText:options.stockSnapshotText});
    assert.deepEqual(noDescriptors.ruleProjections,[]);
    assert.deepEqual(noDescriptors.parameterProjections,[]);
    for (const item of noDescriptors.moduleViews) {
      assert.equal(item.ruleProjection,null);
      assert.deepEqual(item.parameterProjections,{presence:null,light:null,lux:null});
    }
    const explicit=fixture().input;
    const ovScope={zone_id:explicit.zoneSnapshot.zone_id,revision:7,
      snapshot_id:'snapshot-17',module_id:'overview'};
    explicit.ruleInputs.push({scope:ovScope,rules:[],evidence:[],coverage:null,proposals:[]});
    explicit.parameterInputs.push({scope:ovScope,module_role:'presence'});
    const declaredEmpty=compose(documentFixture(),explicit,options);
    const declaredOverview=declaredEmpty.moduleViews.find(row=>row.scope.module_id==='overview');
    assert.notEqual(declaredOverview.ruleProjection,null);
    assert.deepEqual(declaredOverview.ruleProjection.rules,[]);
    assert.deepEqual(declaredOverview.parameterProjections.presence.issues,[
      {code:'BINDINGS_NOT_DECLARED',binding_index:null,parameter_index:null},
    ]);
    // Unrelated explicit rule parameter descriptor does not create graph joins.
    const independent=fixture().input;
    independent.parameterInputs[1].bindings[0].rule_id='other-existing-rule';
    const separate=compose(documentFixture(),independent,options);
    assert.equal(separate.ruleProjections[0].rules[0].rule_id,ids.rule_id);
    assert.equal(separate.parameterProjections[0].bindings[0].rule_id,'other-existing-rule');

    const wrong = [
      x=>{x.ruleInputs[0].scope={...x.ruleInputs[0].scope,revision:'7'};},
      x=>{x.ruleInputs[0].rules[0].scope={...x.ruleInputs[0].rules[0].scope,module_id:'overview'};},
      x=>{x.parameterInputs[0].scope={...x.parameterInputs[0].scope,snapshot_id:'other'};},
      x=>{x.parameterInputs[0].bindings[0].scope={
        ...x.parameterInputs[0].bindings[0].scope,snapshot_id:'other'};},
      x=>{x.parameterInputs[1].bindings[0].rule_revision='2';},
      x=>{x.ruleInputs.push(x.ruleInputs[0]);},
      x=>{x.parameterInputs.push(x.parameterInputs[0]);},
      x=>{x.ruleInputs[0].scope={...x.ruleInputs[0].scope,module_id:'unlisted'};},
      x=>{x.zoneSnapshot.members[0].snapshot_id='other';},
      x=>{x.ruleInputs=null;},
    ];
    for (const alter of wrong) {
      const wrongInput=fixture().input;
      alter(wrongInput);
      const unrendered=documentFixture();
      let formatterCalls=0;
      assert.throws(()=>compose(unrendered,wrongInput,{stockSnapshotText(){
        formatterCalls++;
        return 'unexpected';
      }}),TypeError);
      assert.equal(unrendered.created.length,0);
      assert.equal(formatterCalls,0);
    }
  });

  test('same exact rule identity across declared role parameters requires one revision in one module', () => {
    const options={stockSnapshotText(member){return 'Meldung '+member.state;}};
    const scopeFor=(input,module_id)=>({
      zone_id:input.zoneSnapshot.zone_id,revision:input.zoneSnapshot.revision,
      snapshot_id:input.zoneSnapshot.snapshot_id,module_id,
    });
    function extra(input,module_id,rule_revision,binding_kind='rule') {
      const scope=scopeFor(input,module_id);
      const identity=binding_kind==='rule'
        ? {rule_id:'existing-reading-rule',rule_revision}
        : {helper_id:'existing-reading-rule',helper_revision:rule_revision};
      input.parameterInputs.push({scope,module_role:'presence',bindings:[
        {scope,binding_kind,...identity,label:'Separat deklarierte Parameter',parameters:[]},
      ]});
    }
    const graphModes=['absent','empty','unrelated'];
    const observations=[];
    for (const mode of graphModes) {
      const {input}=fixture();
      const scope=scopeFor(input,'lighting');
      if (mode==='absent') {
        delete input.ruleInputs;
      } else {
        const rules=mode==='empty'?[]:[
          {scope,rule_id:'different-existing-rule',rule_revision:2,
            label:'Andere deklarierte Regel',nodes:[],edges:[]},
        ];
        input.ruleInputs=[{scope,rules,evidence:[],coverage:null,proposals:[]}];
      }
      // Identical explicitly declared rule_id; the other light-role record
      // actually projected revision 2. Presence declares revision 3.
      extra(input,'lighting',3);
      const document=documentFixture();
      let formatterCalls=0, rejected=false;
      try {
        compose(document,input,{stockSnapshotText(){
          formatterCalls++;
          return 'Testmeldung';
        }});
      } catch (error) {
        assert.ok(error instanceof TypeError);
        assert.match(error.message,/Conflicting revisions/);
        rejected=true;
      }
      observations.push({mode,rejected,domCreated:document.created.length,formatterCalls});
    }
    console.log('Same-rule cross-role revision cases:',JSON.stringify(observations));
    assert.deepEqual(observations,graphModes.map(mode=>({
      mode,rejected:true,domCreated:0,formatterCalls:0,
    })));

    // Strict representation is part of revision identity even if its printed
    // digits match, and there is no need for a graph descriptor.
    const typed=fixture().input;
    delete typed.ruleInputs;
    extra(typed,'lighting','2');
    const typedDocument=documentFixture();
    assert.throws(()=>compose(typedDocument,typed,options),/Conflicting revisions/);
    assert.equal(typedDocument.created.length,0);

    // Equal revisions in two roles are allowed and do not invent a graph.
    const same=fixture().input;
    delete same.ruleInputs;
    extra(same,'lighting',2);
    const consistent=compose(documentFixture(),same,options);
    const module=consistent.moduleViews.find(row=>row.scope.module_id==='lighting');
    assert.equal(module.ruleProjection,null);
    assert.equal(module.parameterProjections.presence.bindings[0].rule_revision,2);
    assert.equal(module.parameterProjections.light.bindings[0].rule_revision,2);

    // Revisions of the same textual rule ID are not compared across modules,
    // and a Helper identity is not treated as a rule identity.
    const separate=fixture().input;
    extra(separate,'overview',3);
    extra(separate,'lighting',9,'helper');
    const distinct=compose(documentFixture(),separate,options);
    assert.equal(distinct.moduleViews.find(row=>row.scope.module_id==='overview')
      .parameterProjections.presence.bindings[0].rule_revision,3);
    assert.equal(distinct.moduleViews.find(row=>row.scope.module_id==='lighting')
      .parameterProjections.presence.bindings[0].helper_revision,9);
  });

  test('actual computed W08 results attach once to the same module without re-evaluating them', () => {
    // Exact externally computed Python fixture from the existing verified W08
    // producer. The common zone snapshot is independently projected again by
    // the real imported W02 module inside compose, not supplied as output.
    const options={stockSnapshotText(member){
      return member.numeric===null?'Meldung '+member.state:String(member.numeric)+' '+member.unit;
    }};
    const wrapper=(scope,expectedProposalId,result)=>({scope,expectedProposalId,result});
    const learningCards=element=>descendants(element,node=>
      node.className.split(' ').includes('ps-module-detail__learning'));
    const overviewScope={...computedW08.moduleScope,module_id:'overview'};
    const fullInput=fixture().input;
    fullInput.learningProjections=[
      wrapper(overviewScope,null,computedW08.alternate),
      wrapper(computedW08.moduleScope,computedW08.proposalId,computedW08.full),
    ];
    const snapshotBefore=JSON.stringify(fullInput);
    const computedBefore=JSON.stringify(computedW08);
    const previousFrozen=Object.isFrozen(computedW08.full);
    const result=compose(documentFixture(),fullInput,options);
    assert.deepEqual(result.projection,computedW08.zone);
    assert.equal(JSON.stringify(fullInput),snapshotBefore);
    assert.equal(JSON.stringify(computedW08),computedBefore);
    assert.equal(Object.isFrozen(computedW08.full),previousFrozen);
    const lighting=result.moduleViews.find(row=>row.scope.module_id==='lighting');
    const overview=result.moduleViews.find(row=>row.scope.module_id==='overview');
    assert.strictEqual(lighting.learningResult,computedW08.full);
    assert.strictEqual(overview.learningResult,computedW08.alternate);
    assert.equal(result.learningProjections.length,2);
    assert.deepEqual(result.learningProjections.map(row=>row.scope.module_id),['lighting','overview']);
    assert.strictEqual(result.learningProjections[0].result,computedW08.full);
    assert.strictEqual(result.learningProjections[1].result,computedW08.alternate);
    assert.deepEqual(result.learningProjections[0].scope,lighting.scope);
    assert.deepEqual(result.learningProjections[1].scope,overview.scope);
    assert.ok(Object.isFrozen(result.learningProjections));
    assert.ok(Object.isFrozen(result.learningProjections[0]));
    assert.equal(learningCards(result.element).length,2);
    const lightingDom=descendants(result.element,node=>node.getAttribute('data-module-id')==='lighting')[0];
    const card=learningCards(lightingDom)[0];
    assert.equal(card.getAttribute('data-learning-status'),'linked');
    const later=descendants(card,node=>node.className.split(' ').includes('ps-module-detail__learning-later'))[0];
    const feedback=descendants(card,node=>node.className.split(' ').includes('ps-module-detail__learning-feedback'))[0];
    assert.equal(later.getAttribute('data-learning-status'),computedW08.full.later.status);
    assert.equal(feedback.getAttribute('data-learning-status'),computedW08.full.feedback.status);
    assert.ok(later.textContent.includes(computedW08.full.later.text));
    assert.ok(feedback.textContent.includes(computedW08.full.feedback.text));
    assert.ok(feedback.textContent.includes(computedW08.full.feedback.choice));

    // No-proposal, missing history or presence-specific original results are
    // not substituted by a made-up request. Unknown later follows its DTO.
    for (const [resultKey, expectedProposalId] of [
      ['noProposal',null],['notProvided',null],['explicitPresence',null],
      ['unknown',computedW08.proposalId],['different',computedW08.proposalId],
    ]) {
      const input=fixture().input;
      input.learningProjections=[wrapper(computedW08.moduleScope,expectedProposalId,computedW08[resultKey])];
      const attached=compose(documentFixture(),input,options);
      assert.strictEqual(attached.moduleViews[0].learningResult,computedW08[resultKey]);
      assert.strictEqual(attached.learningProjections[0].result,computedW08[resultKey]);
      assert.equal(attached.moduleViews[1].learningResult,null);
      const onlyCard=learningCards(attached.element)[0];
      assert.equal(learningCards(attached.element).length,1);
      const proposal=descendants(onlyCard,node=>node.className.split(' ').includes('ps-module-detail__learning-proposal'))[0];
      const observed=descendants(onlyCard,node=>node.className.split(' ').includes('ps-module-detail__learning-later'))[0];
      assert.equal(proposal.getAttribute('data-learning-status'),computedW08[resultKey].proposal.status);
      assert.equal(observed.getAttribute('data-learning-status'),computedW08[resultKey].later.status);
    }

    // Attachment-helper rejections are neutral null. The outer caller scope
    // remains valid; there is no replacement result and no learning section.
    for (const [record, expected] of [
      [null,null],[computedW08.full,null],[computedW08.full,'different-question'],
      [computedW08.alternate,null],[computedW08.invalid,null],[computedW08.invalidProposal,null],
    ]) {
      const input=fixture().input;
      input.learningProjections=[wrapper(computedW08.moduleScope,expected,record)];
      const neutral=compose(documentFixture(),input,options);
      assert.equal(neutral.moduleViews[0].learningResult,null);
      assert.equal(neutral.learningProjections.length,1);
      assert.equal(neutral.learningProjections[0].result,null);
      assert.equal(learningCards(neutral.element).length,0);
    }
    const omitted=compose(documentFixture(),fixture().input,options);
    assert.deepEqual(omitted.learningProjections,[]);
    assert.ok(omitted.moduleViews.every(row=>row.learningResult===null));
    assert.equal(learningCards(omitted.element).length,0);

    // Explicit structural scope/identity mismatch rejects before DOM creation,
    // instead of letting an otherwise valid inner result be routed elsewhere.
    const invalid=[
      input=>input.learningProjections.push(input.learningProjections[0]),
      input=>{input.learningProjections[0].scope={...computedW08.moduleScope,zone_id:'other-zone'};},
      input=>{input.learningProjections[0].scope={...computedW08.moduleScope,module_id:'unlisted'};},
      input=>{input.learningProjections[0].scope={...computedW08.moduleScope,snapshot_id:'other-snapshot'};},
      input=>{input.learningProjections[0].scope={...computedW08.moduleScope,revision:'7'};},
      input=>{input.learningProjections[0].expectedProposalId=7;},
      input=>{input.learningProjections[0].expectedProposalId=' question-a';},
      input=>{delete input.learningProjections[0].expectedProposalId;},
      input=>{input.learningProjections=null;},
    ];
    for (const alter of invalid) {
      const input=fixture().input;
      input.learningProjections=[wrapper(computedW08.moduleScope,computedW08.proposalId,computedW08.full)];
      alter(input);
      const document=documentFixture();
      let formatterCalls=0;
      assert.throws(()=>compose(document,input,{stockSnapshotText(){
        formatterCalls++;
        return 'unexpected';
      }}),TypeError);
      assert.equal(document.created.length,0);
      assert.equal(formatterCalls,0);
    }
  });

  test('actual Host adapter W02 projection enters the same composition without another role projection', () => {
    const {projectNativeZoneSnapshot, nativeFixture, composerSource}=hostContext;
    // The test imports the actual Host producer, sharing its exact W02 module
    // with the composition. The preprojected entry does not reconstruct raw
    // inputs. A static call-site assertion complements the actual identity proof.
    assert.equal((composerSource.match(/\bprojectZoneRoleReferences\s*\(/g)||[]).length,1);
    assert.ok(compose.toString().includes('composeProjected(document, projectZoneRoleReferences(input.zoneSnapshot), companions, options)'));
    assert.ok(composeProjected.toString().includes('composeProjected(document, projection, companions, options)'));

    const nativeBefore=JSON.stringify(nativeFixture);
    const projection=projectNativeZoneSnapshot(nativeFixture.definition,nativeFixture.snapshot);
    assert.equal(JSON.stringify(nativeFixture),nativeBefore);
    assert.deepEqual(projection,computedW08.zone);
    const before=JSON.stringify(projection);

    const {input, ids}=fixture();
    input.learningProjections=[
      {scope:computedW08.moduleScope,expectedProposalId:computedW08.proposalId,result:computedW08.full},
      {scope:{...computedW08.moduleScope,module_id:'overview'},expectedProposalId:null,result:computedW08.alternate},
    ];
    const {zoneSnapshot,...companions}=input;
    const calls=[];
    const formatter=member=>{
      calls.push(member);
      return member.numeric===null?'Meldung '+member.state:String(member.numeric)+' '+member.unit;
    };
    const projectedResult=composeProjected(documentFixture(),projection,companions,{stockSnapshotText:formatter});
    assert.strictEqual(projectedResult.projection,projection);
    assert.equal(JSON.stringify(projection),before);
    for(const observed of calls) assert.strictEqual(observed,projection.members.find(row=>row.id===observed.id));
    assert.deepEqual(calls.map(row=>row.id),[ids.P,ids.L,ids.X,ids.L]);
    assert.equal(projectedResult.element.parentNode,null);
    assert.strictEqual(projectedResult.moduleViews[0].learningResult,computedW08.full);
    assert.strictEqual(projectedResult.learningProjections[0].result,computedW08.full);
    assert.strictEqual(projectedResult.moduleViews[0].ruleProjection,projectedResult.ruleProjections[0]);
    assert.strictEqual(projectedResult.moduleViews[0].parameterProjections.light,
      projectedResult.parameterProjections[0]);

    // Actual old public wrapper still calls W02 with its separately declared
    // raw fixture. That input was not reconstructed from the projected record.
    const rawResult=compose(documentFixture(),input,{stockSnapshotText:formatter});
    assert.notStrictEqual(rawResult.projection,projection);
    assert.deepEqual(rawResult.projection,projectedResult.projection);
    assert.deepEqual(rawResult.moduleViews,projectedResult.moduleViews);
    assert.deepEqual(rawResult.ruleProjections,projectedResult.ruleProjections);
    assert.deepEqual(rawResult.parameterProjections,projectedResult.parameterProjections);
    assert.deepEqual(rawResult.learningProjections,projectedResult.learningProjections);
    function domShape(node) {
      return {tagName:node.tagName,className:node.className,
        attrs:[...node.attributes],ownText:node.ownText,children:node.children.map(domShape)};
    }
    assert.deepEqual(domShape(rawResult.element),domShape(projectedResult.element));
    const neutral=composeProjected(documentFixture(),projection,{}, {stockSnapshotText:formatter});
    assert.strictEqual(neutral.projection,projection);
    assert.deepEqual(neutral.ruleProjections,[]);
    assert.deepEqual(neutral.parameterProjections,[]);
    assert.deepEqual(neutral.learningProjections,[]);
    assert.ok(neutral.moduleViews.every(row=>row.learningResult===null));

    // Invalid supplied projected-record structure and relationships must not
    // go straight to the renderer. These deliberately malformed in-memory
    // records are negative test inputs, not reconstructed production data.
    const invalid=[
      p=>p.memberships.push({...p.memberships[0]}),
      p=>{p.memberships[0].basis=['not-declared'];},
      p=>p.members.push({...p.members[0]}),
      p=>{p.members[0].snapshot_id='other-snapshot';},
      p=>{p.members[0].id='unlisted-member';},
      p=>{delete p.members[0].reported_at;},
      p=>p.modules.push({...p.modules[0]}),
      p=>p.references.push({...p.references[0]}),
      p=>{p.references[0].member_ids=['unlisted-member'];},
      p=>{p.references[0].report_member_id='unlisted-member';},
      p=>{p.modules[0].roles.light={...p.modules[0].roles.light,reference_id:'selected-lux'};},
      p=>{p.modules[0].roles.presence={...p.presence,report_member_id:null};},
      p=>{p.members=p.members.filter(row=>row.id!==p.presence.report_member_id);},
      p=>{p.modules[0].roles.lux={...p.modules[0].roles.lux,reason:'NO_DECLARATION'};},
      p=>p.references.push({reference_id:'orphan-reference',member_ids:[],report_member_id:null}),
      p=>{const lux=p.members.find(row=>row.id===ids.X);lux.state='1e-400';lux.numeric=0;},
      p=>{const lux=p.members.find(row=>row.id===ids.X);lux.unit='%';},
      p=>{p.revision=true;},
      p=>{delete p.snapshot_id;},
    ];
    for(const alter of invalid) {
      const wrong=structuredClone(projection);
      alter(wrong);
      const document=documentFixture();
      let formatterCalls=0;
      assert.throws(()=>composeProjected(document,wrong,{}, {stockSnapshotText(){
        formatterCalls++;
        return 'unexpected';
      }}),TypeError);
      assert.equal(document.created.length,0);
      assert.equal(formatterCalls,0);
    }
    // Same exact context guards and rule-consistency checks in the shared
    // inner path, not a bypass for already-projected inputs.
    const badCompanions=[
      c=>{c.ruleInputs[0].scope={...c.ruleInputs[0].scope,revision:'7'};},
      c=>{c.parameterInputs[0].bindings[0].scope={...c.parameterInputs[0].bindings[0].scope,snapshot_id:'other'};},
      c=>{c.parameterInputs[1].bindings[0].rule_revision='2';},
      c=>{c.learningProjections[0].scope={...c.learningProjections[0].scope,module_id:'other'};},
      c=>c.learningProjections.push(c.learningProjections[0]),
    ];
    for(const alter of badCompanions) {
      const wrong=structuredClone(companions);
      alter(wrong);
      const document=documentFixture();
      let formatterCalls=0;
      assert.throws(()=>composeProjected(document,projection,wrong,{stockSnapshotText(){
        formatterCalls++;
        return 'unexpected';
      }}),TypeError);
      assert.equal(document.created.length,0);
      assert.equal(formatterCalls,0);
    }
  });
}
