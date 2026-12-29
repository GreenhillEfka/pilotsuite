import test from 'node:test';
import assert from 'node:assert/strict';

// Exact harmless detached DOM fixture from the existing Composer V4 test;
// only native fabricated inputs and real current domain projectors below.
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


/* No real template or graph parsing. Only explicitly declared synthetic
 * native-like configuration, role and report descriptors. */
export function registerW04CallerFixtureTests(projectNativeZoneSnapshot,composeProjectedZoneModuleView,
  projectRuleFlow,projectModuleParameters,fixture){
  const copy=()=>structuredClone(fixture);
  const moduleView=(v,scope)=>v.moduleViews.find(m=>m.scope.module_id===scope.module_id);
  const rule=(v,link)=>moduleView(v,link.scope).ruleProjection.rules.find(r=>r.rule_id===link.rule_id);
  const parameters=(v,scope,role)=>moduleView(v,scope).parameterProjections[role];
  const ruleBinding=(p,link)=>p.bindings.find(b=>b.binding_kind==='rule'&&b.rule_id===link.rule_id);
  const helperBinding=(p,id)=>p.bindings.find(b=>b.binding_kind==='helper'&&b.helper_id===id);
  const field=(b,id)=>b.parameters.find(p=>p.parameter_id===id);
  const member=(zone,id)=>zone.members.find(r=>r.id===id);
  const scopeLink=(f)=>f.fixture_asserted_links.timer_start;
  function compose(f=copy(),document=documentFixture()){
    const zone=projectNativeZoneSnapshot(f.zone_definition,f.native_snapshot);
    const view=composeProjectedZoneModuleView(document,zone,
      {ruleInputs:f.ruleInputs,parameterInputs:f.parameterInputs},
      {stockSnapshotText:record=>record.state??'Nicht gemeldet (Fixture)'});
    return {zone,view,document};
  }

  test('actual Host→W02→ComposerV4 retains one projection and original produced Graph/Parameter DTO references',()=>{
    const f=copy(),{zone,view,document}=compose(f);
    assert.deepEqual({zone_id:zone.zone_id,revision:zone.revision,snapshot_id:zone.snapshot_id},f.scope);
    assert.strictEqual(view.projection,zone);
    assert.equal(view.moduleViews.length,2);
    assert.equal(view.ruleProjections.length,2);
    assert.equal(view.parameterProjections.length,2);
    for(const g of view.ruleProjections)assert.strictEqual(g,moduleView(view,g.scope).ruleProjection);
    for(const p of view.parameterProjections)
      assert.strictEqual(p,moduleView(view,p.scope).parameterProjections[p.module_role]);
    assert.ok(view.moduleViews.every(m=>m.learningResult===null));
    assert.equal(view.element.parentNode,null);
    assert.ok(document.created.includes(view.element));
  });

  test('exact same actual GraphV3 and Parameter projector results as direct projection of fixture inputs',()=>{
    const f=copy(),{view}=compose(f);
    for(const g of f.ruleInputs)assert.deepEqual(moduleView(view,g.scope).ruleProjection,projectRuleFlow(g));
    for(const p of f.parameterInputs)
      assert.deepEqual(parameters(view,p.scope,p.module_role),projectModuleParameters(p));
  });

  test('configured timer, immediate exit and adaptive descriptions have no supplied current/historical run evidence',()=>{
    const f=copy(),{view}=compose(f),link=scopeLink(f),r=rule(view,link);
    assert.equal(r.rule_revision,link.rule_revision);
    assert.equal(r.nodes.length,7);
    assert.equal(r.edges.length,4);
    assert.ok(r.nodes.some(n=>n.node_id==='configured-immediate-end'));
    assert.ok(r.edges.some(e=>e.edge_id==='configured-immediate-edge'));
    assert.ok(r.nodes.some(n=>n.node_id==='configured-adaptive-path'));
    assert.ok(r.edges.some(e=>e.edge_id==='configured-adaptive-edge'));
    for(const g of view.ruleProjections){
      assert.deepEqual(g.evidence,[]);
      assert.equal(g.coverage,null);
      assert.deepEqual(g.proposals,[]);
      for(const rule of g.rules)for(const item of [...rule.nodes,...rule.edges]){
        assert.equal(item.configured,true);
        assert.equal(item.current.state,'unknown');
        assert.deepEqual(item.current.evidence_ids,[]);
        assert.deepEqual(item.historical_evidence,[]);
      }
    }
  });

  test('timer-start explicit duration reference and target stay attached to same opaque native rule revision',()=>{
    const f=copy(),{view}=compose(f),link=scopeLink(f);
    const r=rule(view,link),p=parameters(view,link.scope,'presence'),b=ruleBinding(p,link);
    assert.equal(r.rule_id,b.rule_id);
    assert.equal(r.rule_revision,b.rule_revision);
    assert.equal(r.rule_revision,link.rule_revision);
    assert.equal(typeof r.rule_revision,'string');
    assert.deepEqual(p.scope,link.scope);
    assert.deepEqual(moduleView(view,link.scope).scope,link.scope);
    assert.equal(r.nodes.find(n=>n.node_id===link.node_id).member_id,link.timer_member_id);
    const target=f.zone_definition.memberships.find(m=>m.member_id===link.timer_member_id);
    assert.equal(target.entity_id,link.timer_entity_id);
    const durationReference=field(b,link.duration_reference_parameter_id);
    assert.equal(durationReference.kind,'reference');
    assert.equal(durationReference.value,link.duration_helper_entity_id);
    assert.equal(durationReference.status,'konfiguriert');
    assert.equal(field(b,link.target_reference_parameter_id).value,link.timer_entity_id);
    const configured=field(helperBinding(p,durationReference.value),link.duration_helper_parameter_id);
    assert.deepEqual([configured.kind,configured.unit,configured.value,configured.status],
      ['duration','min',5,'konfiguriert']);
  });

  test('configured five minutes and separately supplied idle timer duration remain different; no fake countdown/parameter',()=>{
    const f=copy(),{zone,view}=compose(f),link=scopeLink(f),p=parameters(view,link.scope,'presence');
    const configMember=f.zone_definition.memberships.find(m=>m.entity_id===link.duration_helper_entity_id);
    assert.equal(member(zone,configMember.member_id).numeric,5);
    assert.equal(member(zone,configMember.member_id).unit,'min');
    const rawTimer=f.native_snapshot.records.find(r=>r.entity.entity_id===link.timer_entity_id);
    assert.equal(rawTimer.entity.state,'idle');
    assert.equal(rawTimer.entity.attributes.duration,'00:03:00');
    const projectedTimer=member(zone,link.timer_member_id);
    assert.equal(projectedTimer.state,'idle');
    assert.equal(projectedTimer.numeric,null);
    assert.equal(projectedTimer.unit,null);
    assert.equal(Object.hasOwn(projectedTimer,'duration'),false);
    assert.deepEqual(helperBinding(p,link.timer_entity_id).parameters,[]);
    const cfg=field(helperBinding(p,link.duration_helper_entity_id),link.duration_helper_parameter_id);
    assert.equal(cfg.value,5);
    // Renderer V3 supplies the actual configured value and unit in separate
    // semantic fields. It has no qualified timer-duration extension yet.
    const rows=descendants(view.element,x=>x.getAttribute('data-parameter-id')===link.duration_helper_parameter_id);
    assert.equal(rows.length,1);
    assert.equal(rows[0].getAttribute('data-parameter-status'),'konfiguriert');
    assert.match(rows[0].textContent,/Deklarierter Wert5/);
    assert.match(rows[0].textContent,/Deklarierte Einheitmin/);
    assert.equal(view.element.textContent.includes('00:03:00'),false);
  });

  test('both light rules retain their own expressly supplied light/manual helper references and no timeout',()=>{
    const f=copy(),{view}=compose(f),timerLink=scopeLink(f);
    const lightModule=moduleView(view,f.fixture_asserted_links.lights[0].scope);
    const p=lightModule.parameterProjections.light;
    assert.equal(lightModule.ruleProjection.rules.length,2);
    for(const link of f.fixture_asserted_links.lights){
      const r=rule(view,link),b=ruleBinding(p,link);
      assert.equal(r.rule_revision,b.rule_revision);
      assert.equal(r.rule_revision,link.rule_revision);
      assert.equal(r.nodes.find(n=>n.node_id==='configured-light-input').member_id,link.light_helper_member_id);
      assert.equal(r.nodes.find(n=>n.node_id==='configured-manual-context').member_id,link.manual_member_id);
      assert.equal(r.nodes.find(n=>n.node_id==='configured-light-output').member_id,link.light_member_id);
      assert.equal(field(b,'light-helper').value,link.light_helper_entity_id);
      assert.equal(field(b,'manual-helper').value,link.manual_entity_id);
      assert.equal(field(b,'light-target').value,link.light_entity_id);
      assert.ok(b.parameters.every(x=>x.kind==='reference'));
      assert.deepEqual(helperBinding(p,link.light_helper_entity_id).parameters,[]);
      assert.deepEqual(helperBinding(p,link.manual_entity_id).parameters,[]);
      for(const remote of f.fixture_asserted_links.lights.filter(other=>other.rule_id!==link.rule_id)){
        assert.ok(b.parameters.every(x=>x.value!==remote.manual_entity_id&&x.value!==remote.light_helper_entity_id));
      }
    }
    assert.equal(lightModule.parameterProjections.presence,null);
    assert.equal(lightModule.parameterProjections.lux,null);
    assert.ok(p.bindings.every(b=>b.helper_id!==timerLink.duration_helper_entity_id&&
      b.helper_id!==timerLink.timer_entity_id&&b.parameters.every(x=>x.kind!=='duration'&&
        x.value!==timerLink.duration_helper_entity_id&&x.value!==timerLink.timer_entity_id)));
    assert.ok(lightModule.ruleProjection.rules.every(r=>r.nodes.every(n=>n.member_id!==timerLink.timer_member_id)));
  });

  test('actual missing configured duration is neutral despite separately supplied State and timer duration',()=>{
    const f=copy(),link=scopeLink(f);
    const p=f.parameterInputs.find(x=>x.scope.module_id===link.scope.module_id&&x.module_role==='presence');
    const duration=field(helperBinding(p,link.duration_helper_entity_id),link.duration_helper_parameter_id);
    delete duration.value;
    const {view,zone}=compose(f),actual=field(helperBinding(parameters(view,link.scope,'presence'),
      link.duration_helper_entity_id),link.duration_helper_parameter_id);
    assert.equal(actual.status,'fehlt');
    assert.equal(actual.reason,'REQUIRED_VALUE_MISSING');
    assert.equal(actual.unit,'min');
    assert.equal(Object.hasOwn(actual,'value'),false);
    assert.equal(member(zone,link.timer_member_id).state,'idle');
    assert.ok(zone.members.some(m=>m.numeric===5&&m.unit==='min'));
    const rows=descendants(view.element,x=>x.getAttribute('data-parameter-id')===link.duration_helper_parameter_id);
    assert.equal(rows.length,1);
    assert.equal(rows[0].getAttribute('data-parameter-status'),'fehlt');
    assert.equal(rows[0].textContent.includes('Deklarierter Wert'),false);
    assert.deepEqual(moduleView(view,link.scope).ruleProjection,projectRuleFlow(f.ruleInputs[0]));
  });

  test('omitted parameter role description and missing actual role observation do not invent a rule evaluation',()=>{
    const f=copy(),link=scopeLink(f);
    f.parameterInputs=f.parameterInputs.filter(p=>p.scope.module_id!==link.scope.module_id);
    const {zone,view}=compose(f);
    const m=moduleView(view,link.scope);
    assert.deepEqual(m.parameterProjections,{presence:null,light:null,lux:null});
    assert.equal(zone.presence.status,'unavailable');
    assert.equal(zone.presence.reason,'REPORT_NOT_SUPPLIED');
    assert.equal(m.ruleProjection.rules.length,1);
    assert.equal(m.ruleProjection.rules[0].rule_revision,link.rule_revision);
    assert.ok(m.ruleProjection.rules[0].nodes.every(n=>n.current.state==='unknown'));
  });

  test('stale/conflicting rule revision, module scope or duplicate supplied descriptors reject before creating DOM',()=>{
    for(const edit of [
      (f,link)=>{ruleBinding(f.parameterInputs[0],link).rule_revision='fictional-different-revision';},
      (f,link)=>{ruleBinding(f.parameterInputs[0],link).rule_revision=7;},
      (f,link)=>{f.ruleInputs[0].scope.snapshot_id='foreign-fixture-snapshot';},
      (f,link)=>{f.parameterInputs[0].bindings[0].scope.revision='different-zone-revision';},
      (f,link)=>{f.ruleInputs.push(f.ruleInputs[0]);},
      (f,link)=>{f.parameterInputs.push(f.parameterInputs[0]);}
    ]){
      const f=copy(),link=scopeLink(f),doc=documentFixture();edit(f,link);
      assert.throws(()=>compose(f,doc),TypeError);
      assert.equal(doc.created.length,0);
    }
  });

  test('ordinary faked configuration and report records remain unchanged and independent of renderer',()=>{
    const f=copy(),before=structuredClone(f),{zone,view}=compose(f);
    assert.deepEqual(f,before);
    assert.strictEqual(view.projection,zone);
    assert.ok(Object.isFrozen(view)&&Object.isFrozen(view.ruleProjections)&&Object.isFrozen(view.parameterProjections));
    assert.equal(view.element.parentNode,null);
    assert.ok(view.moduleViews.every(m=>m.ruleProjection===view.ruleProjections.find(g=>g.scope.module_id===m.scope.module_id)));
  });
}
