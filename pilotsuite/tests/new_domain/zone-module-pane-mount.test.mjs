import assert from 'node:assert/strict';
import { test } from 'node:test';

/**
 * Ordinary inert DOM shim for the existing pane boundary. Records native-like
 * ownerDocument/parentNode and one replacement operation; no actual browser,
 * selector, event, navigation or action is available here.
 */
class Element {
  constructor(document, tagName) {
    this.ownerDocument = document;
    this.nodeType = 1;
    this.tagName = tagName;
    this.parentNode = null;
    this.className = '';
    this.children = [];
    this.attributes = new Map();
    this.ownText = '';
    this.replacements = [];
  }
  set textContent(value) {
    assert.equal(typeof value,'string');
    for (const child of this.children) child.parentNode=null;
    this.children=[];
    this.ownText=value;
  }
  get textContent() { return this.ownText + this.children.map(node=>node.textContent).join(''); }
  setAttribute(name,value) {
    assert.equal(typeof value,'string');
    assert.ok(!name.startsWith('on'));
    this.attributes.set(name,value);
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  append(...nodes) {
    for(const node of nodes) {
      assert.ok(node instanceof Element && node.ownerDocument===this.ownerDocument);
      assert.equal(node.parentNode,null,'test append expects a newly created detached child');
      assert.notEqual(node,this);
      node.parentNode=this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    // Pre-validate every child as this test's required detached one-document
    // element; the previous children are not altered during validation.
    assert.equal(nodes.length,1);
    for(const node of nodes) {
      assert.ok(node instanceof Element && node.ownerDocument===this.ownerDocument);
      assert.equal(node.parentNode,null);
      assert.notEqual(node,this);
    }
    this.replacements.push([...nodes]);
    for(const old of this.children) old.parentNode=null;
    this.children=[];
    this.ownText='';
    this.append(...nodes);
  }
  set innerHTML(_) { throw new Error('No markup replacement in this inert test.'); }
  addEventListener() { throw new Error('No event/action binding in this inert test.'); }
}
function inertDocument() {
  const tags=new Set(['div','section','article','h2','h3','h4','h5','h6','p','dl','dt','dd','ul','li','details','summary']);
  const document={
    created:[],
    createElement(tag) {
      assert.ok(tags.has(tag),'Unexpected element: '+tag);
      const node=new Element(document,tag);
      document.created.push(node);
      return node;
    },
    querySelector(){throw new Error('No global pane lookup.');},
    querySelectorAll(){throw new Error('No global pane lookup.');},
    getElementById(){throw new Error('No global pane lookup.');}
  };
  return document;
}
function walk(node) { return [node,...node.children.flatMap(walk)]; }
function attr(node,name,value) { return walk(node).filter(x=>x.getAttribute(name)===value); }
function cls(node,name) { return walk(node).filter(x=>x.className.split(' ').includes(name)); }
function one(rows) { assert.equal(rows.length,1); return rows[0]; }
function freeze(value) {
  if(value && typeof value==='object' && !Object.isFrozen(value)) {
    for(const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function makeExistingPane(document) {
  const host=document.createElement('div'),left=document.createElement('section'),
    pane=document.createElement('section'),right=document.createElement('section');
  left.textContent='Fiktiver Nachbar links';
  right.textContent='Fiktiver Nachbar rechts';
  pane.setAttribute('data-existing-pane','chosen');
  const previous=document.createElement('div');
  previous.textContent='Fiktive vorherige Modulansicht';
  pane.append(previous);
  host.append(left,pane,right);
  return {host,left,pane,right,previous};
}
function assertSiblings({host,left,pane,right}) {
  assert.deepEqual(host.children,[left,pane,right]);
  assert.equal(left.parentNode,host);assert.equal(right.parentNode,host);assert.equal(pane.parentNode,host);
  assert.equal(left.textContent,'Fiktiver Nachbar links');
  assert.equal(right.textContent,'Fiktiver Nachbar rechts');
  assert.equal(host.replacements.length,0);
  assert.equal(left.replacements.length,0);assert.equal(right.replacements.length,0);
}
function explicitCompanions(scope,w08) {
  const rule_id='rule-fictive-reading',rule_revision='rule-revision-fixture';
  return {
    ruleInputs:[{
      scope:{...scope},rules:[{
        scope:{...scope},rule_id,rule_revision,label:'Fiktive vorhandene Regel der ersten Ansicht',
        nodes:[{node_id:'fixture-node',kind:'condition',label:'Fiktiver Bedingungsknoten',member_id:null}],
        edges:[]
      }],
      evidence:[],coverage:null,proposals:[]
    }],
    parameterInputs:[{
      scope:{...scope},module_role:'light',bindings:[{
        scope:{...scope},binding_kind:'rule',rule_id,rule_revision,label:'Fiktive deklarierte Regelparameter der ersten Ansicht',
        parameters:[
          {parameter_id:'duration-fixture',label:'Fiktiver Zeitparameter',kind:'duration',required:true,unit:'s',value:0},
          {parameter_id:'boolean-fixture',label:'Fiktive boolesche Einstellung',kind:'boolean',required:true,value:false}
        ]
      }]
    }],
    // Caller explicitly supplies the request identity and the actual complete
    // stored W08 result. Never infer the request ID from that result.
    learningProjections:[{scope:{...scope},expectedProposalId:w08.proposalId,result:w08.full}]
  };
}
function formatter(snapshotId,luxNumber,luxText) {
  const calls=[];
  const text=new Map([
    ['binary_sensor.presence_group','Fiktiver Meldewert: keine Anwesenheit gemeldet'],
    ['light.reading','Fiktiver Meldewert: Licht an'],
    ['sensor.reading_lux',luxText]
  ]);
  return {
    calls,
    stockSnapshotText(member) {
      assert.equal(member.snapshot_id,snapshotId);
      assert.ok(text.has(member.id),'No unselected/fallback member may be formatted');
      if(member.id==='sensor.reading_lux') assert.equal(member.numeric,luxNumber);
      calls.push(member);
      return text.get(member.id);
    }
  };
}
function assertPaneUnchanged(pane,child,replaces,document,created,format) {
  assert.equal(pane.children.length,1);
  assert.equal(pane.children[0],child);
  assert.equal(child.parentNode,pane);
  assert.equal(pane.replacements.length,replaces);
  assert.equal(document.created.length,created);
  assert.deepEqual(format.calls,[]);
}
function nextFictiveHostInput(initial) {
  // A new explicitly supplied synthetic host identity, not a discovery,
  // conversion or inferred zone state. All record snapshots deliberately
  // match the new snapshot ID. One fixed reported numerical value changes.
  const definition={...initial.definition,revision:8};
  const snapshot={
    snapshot_id:'snapshot-18',
    records:initial.snapshot.records.map(record=>{
      const next={...record,snapshot_id:'snapshot-18'};
      if(record.entity.entity_id==='sensor.reading_lux') {
        return {...next,entity:{...record.entity,state:'18'},numeric:18,
          source_id:'source-fixture-next',reported_at:'2030-01-01T10:02:00Z'};
      }
      return next;
    })
  };
  return {definition,snapshot};
}

/** Uses the exact host author interop fixture and the previously actual
 * computed Python/W02 V2 attachment fixture. All production module imports
 * belong to the actual mount entry; tests never substitute their outputs. */
export function registerModulePaneMountTests({mountZoneModulePane,hostFixture,w08Fixture}) {
  test('actual host projection and full composition replace only the chosen existing pane once; rejected updates preserve the actual view; fresh context replaces it entirely',()=>{
    const hostInput=freeze(hostFixture),w08=freeze(w08Fixture);
    const before=JSON.stringify([hostInput,w08]);
    const document=inertDocument();
    const existing=makeExistingPane(document);
    const {pane,previous}=existing;
    const scope=w08.moduleScope;
    const companions=explicitCompanions(scope,w08);
    assert.equal(hostInput.definition.zone_id,scope.zone_id);
    assert.equal(hostInput.definition.revision,scope.revision);
    assert.equal(hostInput.snapshot.snapshot_id,scope.snapshot_id);

    const firstFormatter=formatter(scope.snapshot_id,0,'Fiktiver Meldewert: 0 lx');
    const first=mountZoneModulePane(pane,{...hostInput,...companions},{stockSnapshotText:firstFormatter.stockSnapshotText});
    assert.equal(first.element.ownerDocument,document);
    assert.equal(first.element.parentNode,pane);
    assert.equal(pane.children.length,1);
    assert.equal(pane.children[0],first.element);
    assert.equal(previous.parentNode,null);
    assert.equal(pane.replacements.length,1);
    assert.equal(pane.replacements[0][0],first.element);
    assert.equal(pane.getAttribute('data-existing-pane'),'chosen');
    assertSiblings(existing);
    // Exact real host→W02 projection agrees with the already actual W02
    // fixture used by the Python W08 result; no manually prepared DTO.
    assert.deepEqual(first.projection,w08.zone);
    assert.equal(first.element.getAttribute('data-zone-id'),scope.zone_id);
    assert.equal(first.element.getAttribute('data-revision'),String(scope.revision));
    assert.equal(first.element.getAttribute('data-snapshot-id'),scope.snapshot_id);
    assert.equal(attr(first.element,'data-role','presence').length,1);
    assert.deepEqual(firstFormatter.calls.map(m=>m.id),['binary_sensor.presence_group','light.reading','sensor.reading_lux','light.reading']);
    assert.ok(firstFormatter.calls.every(member=>first.projection.members.includes(member)));
    const lighting=one(attr(first.element,'data-module-id','lighting'));
    assert.equal(cls(lighting,'ps-module-detail__rule-references').length,1);
    assert.equal(cls(lighting,'ps-module-detail__parameter-projection').length,1);
    assert.equal(one(cls(lighting,'ps-module-detail__learning')).getAttribute('data-learning-status'),'linked');
    assert.equal(first.moduleViews.find(view=>view.scope.module_id==='lighting').learningResult,w08.full);
    assert.ok(lighting.textContent.includes(w08.full.later.text));
    assert.ok(lighting.textContent.includes(w08.full.feedback.text));
    assert.ok(lighting.textContent.includes('Fiktiver Meldewert: 0 lx'));
    const firstText=first.element.textContent;

    // Real host adapter rejects an actually malformed synthetic native
    // snapshot (duplicate record), before any existing pane replacement.
    const hostRejected={...hostInput, snapshot:{...hostInput.snapshot,
      records:[...hostInput.snapshot.records,hostInput.snapshot.records[0]]}};
    let created=document.created.length;
    const badHostFormat=formatter(scope.snapshot_id,0,'Unused');
    assert.throws(()=>mountZoneModulePane(pane,hostRejected,{stockSnapshotText:badHostFormat.stockSnapshotText}),TypeError);
    assertPaneUnchanged(pane,first.element,1,document,created,badHostFormat);
    assert.equal(first.element.textContent,firstText);assertSiblings(existing);

    // Real projected composer rejects the stale explicit companion scope
    // even though the newly supplied native snapshot itself is valid.
    const next=nextFictiveHostInput(hostInput);
    const staleInput={...next,ruleInputs:companions.ruleInputs};
    created=document.created.length;
    const badComposeFormat=formatter('snapshot-18',18,'Unused');
    assert.throws(()=>mountZoneModulePane(pane,staleInput,{stockSnapshotText:badComposeFormat.stockSnapshotText}),
      error=>error?.name==='ZoneModuleCompositionError');
    assertPaneUnchanged(pane,first.element,1,document,created,badComposeFormat);
    assert.equal(first.element.textContent,firstText);assertSiblings(existing);

    // Fresh explicit outer context, but an old W08 result: actual attachment
    // becomes null. No old graph, parameter or learning sections are reused.
    const nextScope={zone_id:next.definition.zone_id,revision:next.definition.revision,
      snapshot_id:next.snapshot.snapshot_id,module_id:'lighting'};
    const freshInput={...next,learningProjections:[{
      scope:nextScope,expectedProposalId:w08.proposalId,result:w08.full
    }]};
    const freshFormatter=formatter('snapshot-18',18,'Fiktiver Meldewert: 18 lx');
    const fresh=mountZoneModulePane(pane,freshInput,{stockSnapshotText:freshFormatter.stockSnapshotText});
    assert.notEqual(fresh.element,first.element);
    assert.equal(first.element.parentNode,null);
    assert.equal(fresh.element.parentNode,pane);
    assert.equal(pane.children.length,1);assert.equal(pane.children[0],fresh.element);
    assert.equal(pane.replacements.length,2);
    assert.equal(pane.replacements[1][0],fresh.element);
    assert.equal(fresh.element.ownerDocument,document);
    assert.equal(fresh.projection.revision,8);
    assert.equal(fresh.projection.snapshot_id,'snapshot-18');
    assert.equal(fresh.element.getAttribute('data-revision'),'8');
    assert.equal(fresh.element.getAttribute('data-snapshot-id'),'snapshot-18');
    assert.equal(fresh.moduleViews.find(v=>v.scope.module_id==='lighting').learningResult,null);
    assert.equal(cls(fresh.element,'ps-module-detail__rule-references').length,0);
    assert.equal(cls(fresh.element,'ps-module-detail__parameter-projection').length,0);
    assert.equal(cls(fresh.element,'ps-module-detail__learning').length,0);
    assert.equal(attr(fresh.element,'data-role','presence').length,1);
    assert.ok(fresh.element.textContent.includes('Fiktiver Meldewert: 18 lx'));
    assert.ok(!pane.textContent.includes('Fiktiver Meldewert: 0 lx'));
    assert.ok(!pane.textContent.includes(w08.full.later.text));
    assert.ok(!pane.textContent.includes(w08.full.feedback.text));
    assert.ok(!pane.textContent.includes('Fiktive vorhandene Regel der ersten Ansicht'));
    assert.deepEqual(freshFormatter.calls.map(m=>m.id),['binary_sensor.presence_group','light.reading','sensor.reading_lux','light.reading']);
    assert.ok(freshFormatter.calls.every(member=>fresh.projection.members.includes(member)));
    assertSiblings(existing);
    assert.equal(JSON.stringify([hostInput,w08]),before);
    console.log(JSON.stringify({case:'actual-host-projection-composition-mount-existing-pane',
      first_scope:scope,next_scope:nextScope,first_exact_w08_result:true,chosen_pane_replacements:2,
      valid_mounts:2,host_reject_preserved:true,composition_reject_preserved:true,
      stale_result_neutral_on_new_scope:true,old_view_detached:true,unrelated_siblings_unchanged:true,
      old_learning_rule_parameter_sections_absent:true,new_value_displayed:true,
      actual_product_or_browser:false}));
  });
}

/** Narrow wrapper contract regression: one unknown/misspelled data field and
 * one unknown options field must not silently replace a previously richer view.
 * Both cases call the actual same host/composer/mount sources; no mock output. */
export function registerMountOwnKeyRegressionTests({mountZoneModulePane,hostFixture,w08Fixture}) {
  for(const kind of ['misspelled-learning-input','unknown-options-key']) {
    test('reject '+kind+' before replacing an actual existing learning pane',()=>{
      const hostInput=freeze(hostFixture),w08=freeze(w08Fixture);
      const document=inertDocument(),existing=makeExistingPane(document);
      const {pane}=existing;
      const scope=w08.moduleScope,companions=explicitCompanions(scope,w08);
      const originalFormat=formatter(scope.snapshot_id,0,'Fiktiver Meldewert: 0 lx');
      const original=mountZoneModulePane(pane,{...hostInput,...companions},{stockSnapshotText:originalFormat.stockSnapshotText});
      const previousLearning=one(cls(original.element,'ps-module-detail__learning'));
      assert.equal(previousLearning.getAttribute('data-learning-status'),'linked');
      const priorText=original.element.textContent,created=document.created.length;
      const format=formatter(scope.snapshot_id,0,'Fiktiver Meldewert: 0 lx');
      let input={...hostInput,...companions},options={stockSnapshotText:format.stockSnapshotText};
      if(kind==='misspelled-learning-input') {
        delete input.learningProjections;
        // Exact independently reproduced mistake: the singular key is not
        // part of the mount contract and must not become an omitted section.
        input.learningProjection=companions.learningProjections;
      } else {
        options.unexpectedOption=true;
      }
      let returned=null,error=null;
      try{returned=mountZoneModulePane(pane,input,options);}catch(caught){error=caught;}
      const observed={
        case:kind,returned:returned!==null,errorName:error?.name??null,
        replacements:pane.replacements.length,
        priorDetached:original.element.parentNode===null,
        newMounted:returned!==null&&pane.children[0]===returned.element,
        priorLearningSections:cls(original.element,'ps-module-detail__learning').length,
        currentLearningSections:cls(pane,'ps-module-detail__learning').length,
        createdNewDOM:document.created.length!==created,
        formatterCalls:format.calls.length
      };
      console.log(JSON.stringify(observed));
      assert.ok(error instanceof TypeError,'Undeclared caller key must be rejected.');
      assert.equal(returned,null);
      assertPaneUnchanged(pane,original.element,1,document,created,format);
      assert.equal(original.element.textContent,priorText);
      assert.equal(one(cls(original.element,'ps-module-detail__learning')),previousLearning);
      assertSiblings(existing);
    });
  }
}
