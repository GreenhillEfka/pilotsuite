import assert from 'node:assert/strict';
import { test } from 'node:test';

/** Minimal inert DOM shim. It only records the DOM methods the passive renderer
 * uses. It is not a browser or an accessibility/layout proof. */
class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.className = '';
    this.children = [];
    this.attributes = new Map();
    this.ownText = '';
  }
  set textContent(value) {
    assert.equal(typeof value, 'string');
    this.ownText = value;
    this.children = [];
  }
  get textContent() {
    return this.ownText + this.children.map(child => child.textContent).join('');
  }
  setAttribute(name, value) {
    assert.equal(typeof value, 'string');
    assert.ok(!name.startsWith('on'));
    this.attributes.set(name, value);
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  append(...nodes) {
    assert.ok(nodes.every(node => node instanceof Element));
    this.children.push(...nodes);
  }
  set innerHTML(_) { throw new Error('Markup assignment is forbidden in this inert test.'); }
  addEventListener() { throw new Error('Event handlers are forbidden in this inert test.'); }
}
function inertDocument() {
  const created = [];
  const allowed = new Set(['section','article','h2','h3','h4','h5','h6','p','dl','dt','dd','div','ul','li','details','summary']);
  return {
    created,
    createElement(tag) {
      assert.ok(allowed.has(tag), 'Unexpected element: ' + tag);
      const element = new Element(tag);
      created.push(element);
      return element;
    }
  };
}
function walk(node) { return [node, ...node.children.flatMap(walk)]; }
function withAttr(node, name, value) { return walk(node).filter(x => x.getAttribute(name) === value); }
function withClass(node, value) { return walk(node).filter(x => x.className.split(' ').includes(value)); }
function exactlyOne(rows) { assert.equal(rows.length, 1); return rows[0]; }
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
const ROLE = {
  presence: 'presence', light: 'light', lux: 'lux'
};
function binding(role, status, reason, reference_ids = [], reference_id = null, report_member_id = null) {
  return { role, status, reason, reference_ids, reference_id, report_member_id };
}
function known(role, reference, member) {
  return binding(role, 'known', 'REPORTED', [reference], reference, member);
}
function absent(role) { return binding(role, 'absent', 'NO_DECLARATION'); }
function unavailable(role, reason, reference, member = null) {
  return binding(role, 'unavailable', reason, [reference], reference, member);
}
function snapshot(id, state, numeric, unit, source_id = null, reported_at = null) {
  return { id, snapshot_id:'snapshot-A', state, numeric, unit, brightnessPct:null, source_id, reported_at };
}
function reference(reference_id, member_ids, report_member_id) { return { reference_id, member_ids, report_member_id }; }
function fixture() {
  const presence = known(ROLE.presence, 'ref-presence', 'member-presence');
  const modules = [
    { module_id:'module-A', roles:{ presence,
      light:known(ROLE.light, 'ref-light', 'member-light'),
      lux:known(ROLE.lux, 'ref-lux', 'member-lux') } },
    { module_id:'module-B', roles:{ presence,
      light:binding(ROLE.light, 'ambiguous', 'MULTIPLE_REFERENCES', ['ref-amb-1','ref-amb-2']),
      lux:absent(ROLE.lux) } },
    { module_id:'module-C', roles:{ presence,
      light:unavailable(ROLE.light, 'REPORT_NOT_DECLARED', 'ref-no-designation'),
      lux:unavailable(ROLE.lux, 'REPORT_NOT_SUPPLIED', 'ref-no-report', 'member-no-report') } },
    { module_id:'module-D', roles:{ presence,
      light:unavailable(ROLE.light, 'REPORT_UNAVAILABLE', 'ref-unusable', 'member-unusable'),
      lux:absent(ROLE.lux) } }
  ];
  const members = [
    snapshot('member-light','off',null,null,'fictive-source-A','fictive-tick-22'),
    snapshot('member-lux','0',0,'lx'),
    snapshot('member-presence','on',null,null),
    snapshot('member-unusable','unknown',null,null)
  ];
  const references = [
    reference('ref-amb-1',['member-light'],'member-light'),
    reference('ref-amb-2',['member-no-report'],'member-no-report'),
    reference('ref-light',['member-light'],'member-light'),
    reference('ref-lux',['member-lux'],'member-lux'),
    reference('ref-no-designation',['member-light'],null),
    reference('ref-no-report',['member-no-report'],'member-no-report'),
    reference('ref-presence',['member-presence'],'member-presence'),
    reference('ref-unusable',['member-unusable'],'member-unusable')
  ];
  return {
    zone_id:'zone-A', revision:7, snapshot_id:'snapshot-A',
    memberships:[
      {id:'member-light',basis:['direct']},
      {id:'member-lux',basis:['effective']},
      {id:'member-no-report',basis:[]},
      {id:'member-presence',basis:['direct','effective']},
      {id:'member-unusable',basis:[]}
    ],
    members, references, presence, modules
  };
}
function options(projection, ruleProjections) {
  const calls = [];
  // Expected texts represent an injected formatter, not any implementation or
  // simulation of the actual stockSnapshotText formatting algorithm.
  const text = new Map([
    ['member-presence','Beispiel: Anwesenheit gemeldet'],
    ['member-light','Beispiel: Aus'],
    ['member-lux','Beispiel: 0 lx']
  ]);
  const result = {
    calls,
    stockSnapshotText(member) {
      assert.equal(member, projection.members.find(m => m.id === member.id));
      assert.ok(text.has(member.id), 'Formatter called on non-selected or unqualified member.');
      calls.push(member.id);
      return text.get(member.id);
    }
  };
  if (ruleProjections !== undefined) result.ruleProjections = ruleProjections;
  return result;
}
function graph(projection, module_id='module-A') {
  const rule = {rule_id:'rule-A',rule_revision:'3',label:'Fiktive Beschreibung <Licht>'};
  // Descriptor consumer must not touch the graph data or infer run status.
  for (const key of ['nodes','edges','current','historical_evidence']) {
    Object.defineProperty(rule,key,{get(){throw new Error('Graph logic must not be consumed: '+key);}});
  }
  const result = {scope:{zone_id:projection.zone_id,revision:projection.revision,snapshot_id:projection.snapshot_id,module_id},rules:[rule]};
  for (const key of ['coverage','proposals']) Object.defineProperty(result,key,{get(){throw new Error('Not a rule descriptor: '+key);}});
  return result;
}

/** Tests execute against the exact renderer function supplied by the runner.
 * Register with node:test; fixtures contain no product data, actions or browser. */
export function registerModuleDetailTests(renderModuleDetail,projectRuleFlow) {
  test('root carries the exact zone_id, typed revision, snapshot and semantic headings', () => {
    const p = freeze(fixture());
    const doc = inertDocument();
    const root = renderModuleDetail(doc,p,options(p));
    assert.equal(root.tagName,'section');
    assert.equal(root.getAttribute('data-zone-id'),p.zone_id);
    assert.equal(root.getAttribute('data-revision'),'7');
    assert.equal(root.getAttribute('data-revision-type'),'number');
    assert.equal(root.getAttribute('data-snapshot-id'),p.snapshot_id);
    assert.ok(root.textContent.includes('7 (Zahl)'));
    assert.equal(walk(root).filter(e=>e.tagName==='h2').length,1);
    assert.equal(walk(root).filter(e=>e.tagName==='h4').length,4);
    assert.equal(walk(root).filter(e=>e.tagName==='h5').length,8);
    assert.equal(withAttr(root,'data-module-id','module-A').length,1);
    const textRev=fixture();textRev.revision='7';
    const other=renderModuleDetail(inertDocument(),textRev,options(textRev));
    assert.equal(other.getAttribute('data-revision-type'),'string');
    assert.ok(other.textContent.includes('7 (Text)'));
  });

  test('one zone-level shared presence role, no per-module duplicate, no extra formatter calls', () => {
    const p=freeze(fixture()),o=options(p);
    const root=renderModuleDetail(inertDocument(),p,o);
    const presence=exactlyOne(withAttr(root,'data-role','presence'));
    assert.equal(presence.getAttribute('data-status'),'known');
    assert.deepEqual(o.calls,['member-presence','member-light','member-lux']);
    assert.ok(presence.textContent.includes('Beispiel: Anwesenheit gemeldet'));
    for (const id of p.modules.map(m=>m.module_id)) {
      const row=exactlyOne(withAttr(root,'data-module-id',id));
      assert.equal(withAttr(row,'data-role','presence').length,0);
      assert.equal(withAttr(row,'data-role','light').length,1);
      assert.equal(withAttr(row,'data-role','lux').length,1);
    }
  });

  test('delivers only explicitly designated known member to injected formatter, preserving zero and exact text', () => {
    const p=freeze(fixture()),o=options(p);
    const root=renderModuleDetail(inertDocument(),p,o);
    const moduleA=exactlyOne(withAttr(root,'data-module-id','module-A'));
    const light=exactlyOne(withAttr(moduleA,'data-role','light'));
    const lux=exactlyOne(withAttr(moduleA,'data-role','lux'));
    assert.equal(exactlyOne(withClass(light,'ps-module-detail__reported-value')).textContent,'Beispiel: Aus');
    assert.equal(exactlyOne(withClass(lux,'ps-module-detail__reported-value')).textContent,'Beispiel: 0 lx');
    assert.ok(light.textContent.includes('fictive-source-A'));
    assert.ok(light.textContent.includes('fictive-tick-22'));
    assert.ok(light.textContent.includes('keine Aussage über Aktualität oder Wirkung.'));
    assert.ok(!lux.textContent.includes('fictive-source-A'));
    assert.deepEqual(o.calls,['member-presence','member-light','member-lux']);
  });

  test('ambiguous, unknown declaration, and all three unavailable reasons stay distinct with no value inference', () => {
    const p=freeze(fixture()),o=options(p);
    const root=renderModuleDetail(inertDocument(),p,o);
    const ambiguous=exactlyOne(withAttr(root,'data-status','ambiguous'));
    assert.ok(ambiguous.textContent.includes('Mehrdeutige Zuordnung'));
    assert.ok(ambiguous.textContent.includes('ref-amb-1') && ambiguous.textContent.includes('ref-amb-2'));
    assert.equal(withClass(ambiguous,'ps-module-detail__reported-value').length,0);
    for (const unknown of withAttr(root,'data-status','absent')) {
      assert.ok(unknown.textContent.includes('Unbekannt: keine Zuordnung deklariert'));
      assert.equal(withClass(unknown,'ps-module-detail__reported-value').length,0);
      assert.equal(walk(unknown).filter(e=>e.tagName==='dl').length,0);
    }
    const statuses=['REPORT_NOT_DECLARED','REPORT_NOT_SUPPLIED','REPORT_UNAVAILABLE'];
    for (const reason of statuses) {
      const unavailable=exactlyOne(withAttr(root,'data-reason',reason));
      assert.equal(unavailable.getAttribute('data-status'),'unavailable');
      assert.ok(unavailable.textContent.includes('Gemeldeter Wert nicht verfügbar'));
      assert.equal(withClass(unavailable,'ps-module-detail__reported-value').length,0);
    }
    const unavailableReasons=statuses.map(reason=>exactlyOne(withClass(exactlyOne(withAttr(root,'data-reason',reason)),'ps-module-detail__reason')).textContent);
    assert.equal(new Set(unavailableReasons).size,3);
    assert.deepEqual(o.calls,['member-presence','member-light','member-lux']);
  });

  test('membership list uses explicit IDs and basis only, including unspecified origin', () => {
    const p=freeze(fixture()),o=options(p);
    const root=renderModuleDetail(inertDocument(),p,o);
    const members=withClass(root,'ps-module-detail__membership');
    assert.equal(members.length,p.memberships.length);
    assert.equal(members[0].textContent,'member-lightDirekt angegeben');
    assert.equal(members[1].textContent,'member-luxEffektiv angegeben');
    assert.equal(members[2].textContent,'member-no-reportHerkunftsart nicht angegeben');
    assert.equal(members[3].textContent,'member-presenceDirekt angegeben · Effektiv angegeben');
    assert.ok(!members.some(row=>row.textContent.includes('Beispiel:')));
    assert.deepEqual(o.calls,['member-presence','member-light','member-lux']);
  });

  test('rule section absent without supplied graph; explicitly empty actual Graph stays neutral', () => {
    const p=freeze(fixture());
    for (const supplied of [undefined,[]]) {
      const root=renderModuleDetail(inertDocument(),p,options(p,supplied));
      assert.equal(withClass(root,'ps-module-detail__rule-references').length,0);
    }
    const scope={zone_id:p.zone_id,revision:p.revision,snapshot_id:p.snapshot_id,module_id:'module-A'};
    const empty=projectRuleFlow({scope,rules:[],evidence:[],coverage:null,proposals:[]});
    const root=renderModuleDetail(inertDocument(),p,options(p,[empty]));
    const card=exactlyOne(withAttr(root,'data-module-id','module-A'));
    const section=exactlyOne(withClass(card,'ps-module-detail__rule-references'));
    assert.equal(section.getAttribute('data-rule-flow-status'),'supplied');
    assert.equal(exactlyOne(withClass(section,'ps-rule-flow__neutral')).textContent,'Keine konfigurierte Regelstruktur vorgelegt.');
    assert.equal(withClass(section,'ps-rule-flow__rule').length,0);
    assert.equal(withClass(exactlyOne(withAttr(root,'data-module-id','module-B')),'ps-rule-flow').length,0);
  });

  test('one matching actual visual graph preserves literal label, rule identity and unknown status', () => {
    const p=freeze(fixture());
    const scope={zone_id:p.zone_id,revision:p.revision,snapshot_id:p.snapshot_id,module_id:'module-A'};
    const g=projectRuleFlow({scope,rules:[{scope,rule_id:'rule-A',rule_revision:'3',
      label:'Fiktive Beschreibung <Licht>',nodes:[{node_id:'fixture-node',kind:'condition',label:'Fiktiver Knoten',member_id:null}],edges:[]}],
      evidence:[],coverage:null,proposals:[]});
    const root=renderModuleDetail(inertDocument(),p,options(p,[g]));
    const moduleA=exactlyOne(withAttr(root,'data-module-id','module-A'));
    const moduleB=exactlyOne(withAttr(root,'data-module-id','module-B'));
    const section=exactlyOne(withClass(moduleA,'ps-module-detail__rule-references'));
    assert.equal(section,exactlyOne(withClass(moduleA,'ps-rule-flow')));
    assert.equal(withClass(moduleB,'ps-module-detail__rule-references').length,0);
    assert.equal(exactlyOne(withClass(section,'ps-rule-flow__rule-label')).textContent,g.rules[0].label);
    assert.equal(exactlyOne(withClass(section,'ps-rule-flow__rule-identity')).textContent,'Regel-ID: rule-A · Revision: 3');
    assert.equal(g.rules[0].rule_revision,'3');
    assert.equal(exactlyOne(withClass(section,'ps-rule-flow__node')).getAttribute('data-current'),'unknown');
    assert.ok(section.textContent.includes('Unbekannt bedeutet nicht inaktiv.'));
    assert.equal(withClass(section,'ps-module-detail__rule-label').length,0);
    assert.equal(walk(section).filter(e=>e.tagName==='Licht').length,0);
  });

  test('conflicting optional module context is rejected before any rendering or formatter call', () => {
    const p=freeze(fixture());
    for (const [k,v] of [['zone_id','zone-B'],['revision','7'],['snapshot_id','snapshot-other'],['module_id','not-declared']]) {
      const r=graph(p);r.scope[k]=v;
      const doc=inertDocument(),o=options(p,[r]);
      assert.throws(()=>renderModuleDetail(doc,p,o),TypeError);
      assert.deepEqual(o.calls,[]);
      assert.equal(doc.created.length,0);
    }
    const o=options(p,[graph(p),graph(p)]);
    assert.throws(()=>renderModuleDetail(inertDocument(),p,o),TypeError);
    assert.deepEqual(o.calls,[]);
  });

  test('duplicate rule ID rejected, no second revision displayed as another rule', () => {
    const p=freeze(fixture()),g=graph(p);
    g.rules.push({rule_id:'rule-A',rule_revision:4,label:'Andere Revision'});
    const o=options(p,[g]),doc=inertDocument();
    assert.throws(()=>renderModuleDetail(doc,p,o),TypeError);
    assert.equal(doc.created.length,0);
    assert.deepEqual(o.calls,[]);
  });

  test('incomplete known projection or mismatched member snapshot never uses any fallback', () => {
    for (const failure of ['missing','other-snapshot','unrecognized-status','bad-reason']) {
      const p=fixture();
      if (failure==='missing') p.modules[0].roles.light.report_member_id='not-supplied';
      if (failure==='other-snapshot') p.members[0].snapshot_id='snapshot-other';
      if (failure==='unrecognized-status') p.modules[0].roles.light.status='raw-on';
      if (failure==='bad-reason') p.modules[0].roles.light.reason='NO_DECLARATION';
      const o=options(p),doc=inertDocument();
      assert.throws(()=>renderModuleDetail(doc,p,o),TypeError);
      assert.equal(doc.created.length,0);
      assert.deepEqual(o.calls,[]);
    }
  });

  test('formatter required and no substitute text for invalid formatter output', () => {
    const p=freeze(fixture());
    assert.throws(()=>renderModuleDetail(inertDocument(),p,{}),TypeError);
    for (const malformed of [undefined,null,'',123,{}]) {
      assert.throws(()=>renderModuleDetail(inertDocument(),p,{stockSnapshotText:()=>malformed}),TypeError);
    }
  });

  test('preserves frozen projection and fresh detached DOM on each render without state accumulation', () => {
    const p=freeze(fixture());
    const before=JSON.stringify(p),o=options(p);
    const doc=inertDocument();
    const a=renderModuleDetail(doc,p,o),b=renderModuleDetail(doc,p,o);
    assert.notEqual(a,b);
    assert.equal(a.textContent,b.textContent);
    assert.equal(JSON.stringify(p),before);
    assert.deepEqual(o.calls,['member-presence','member-light','member-lux','member-presence','member-light','member-lux']);
    assert.ok(walk(a).every(e=>!e.attributes.has('id')));
  });

  test('empty declared module/membership sets and unknown shared presence remain honest', () => {
    const p=freeze({zone_id:'zone-empty',revision:0,snapshot_id:'snapshot-empty',members:[],memberships:[],references:[],presence:absent(ROLE.presence),modules:[]});
    const o=options(p),root=renderModuleDetail(inertDocument(),p,o);
    assert.equal(root.getAttribute('data-revision'),'0');
    assert.ok(root.textContent.includes('Keine Module im bereitgestellten Zonenstand deklariert.'));
    assert.ok(root.textContent.includes('Keine Mitgliedschaften im bereitgestellten Zonenstand deklariert.'));
    assert.equal(exactlyOne(withAttr(root,'data-role','presence')).getAttribute('data-status'),'absent');
    assert.equal(withClass(root,'ps-module-detail__reported-value').length,0);
    assert.deepEqual(o.calls,[]);
  });
}

/** One shared-scope integration of the actual independently reviewed new pure
 * producer modules and the actual passive DOM consumer. The fixed baseline
 * input below is byte-for-byte lines 9–46 from the W02 v2 author test source
 * SHA137991d1d18ee0a2d7ad090ae84d7f068ffb0ca291a08e38ca51a66b38493ab6.
 * The explicitly declared graph/parameter fixture is new and fictional.
 * No DTO is handcrafted or inferred from the shown member names. */
export function registerSharedModuleIntegrationTest({
  projectZoneRoleReferences, projectRuleFlow, projectModuleParameters, renderModuleDetail
}) {
  const HOME = 'zone-reading-room';
  const SNAP = 'snapshot-17';
  const REV = 7;
  const P = 'binary_sensor.presence_group';
  const M = 'binary_sensor.motion';
  const L = 'light.reading';
  const X = 'sensor.reading_lux';
  const AUX = 'sensor.other_lux';
  const scope = (module_id, extra = {}) => ({zone_id: HOME, revision: REV, module_id, ...extra});
  const assignment = (module_id, role, reference_id, member_ids, report_member_id) =>
    scope(module_id, {role, reference_id, member_ids, report_member_id});

  function baseline() {
    return {
      zone_id: HOME, revision: REV, snapshot_id: SNAP,
      memberships: [
        {id: X, basis: ['effective', 'direct']}, {id: P, basis: ['direct']},
        {id: L, basis: []}, {id: M, basis: ['effective']}, {id: AUX, basis: ['direct']},
      ],
      members: [
        {id: X, snapshot_id: SNAP, state: '0.00', numeric: 0, unit: 'lx',
          source_id: 'source-fixture', reported_at: '2030-01-01T10:00:00Z'},
        {id: P, snapshot_id: SNAP, state: 'off'},
        {id: M, snapshot_id: SNAP, state: 'on'},
        {id: L, snapshot_id: SNAP, state: 'on', brightnessPct: 25},
        {id: AUX, snapshot_id: SNAP, state: '42', numeric: 42, unit: 'lx'},
      ],
      modules: [scope('overview'), scope('lighting')],
      assignments: [
        // The group report is explicitly designated and not one of its
        // motion source members. The group's reported off is not inferred.
        assignment(null, 'presence', 'main-presence', [M], P),
        assignment('lighting', 'light', 'reading-light', [L], L),
        assignment('overview', 'light', 'reading-light', [L], L),
        assignment('lighting', 'lux', 'selected-lux', [X], X),
      ],
    };
  }
  const ruleID='rule-fictive-reading', ruleRevision='rev-fictive-2';
  const ruleLabel='  Fiktive Regelbeschreibung <Licht>  ';
  function declaredFlow(scope) {
    return {
      scope:{...scope},
      rules:[{
        scope:{...scope},rule_id:ruleID,rule_revision:ruleRevision,label:ruleLabel,
        nodes:[
          {node_id:'fictive-trigger',kind:'trigger',label:'Fiktiver Auslöser',member_id:P},
          {node_id:'fictive-condition',kind:'condition',label:'Fiktive Bedingung',member_id:X},
          {node_id:'fictive-action',kind:'action',label:'Fiktiver Aktionsknoten',member_id:L}
        ],
        edges:[
          {edge_id:'edge-a',from_node_id:'fictive-trigger',to_node_id:'fictive-condition',label:null},
          {edge_id:'edge-b',from_node_id:'fictive-condition',to_node_id:'fictive-action',label:null}
        ]
      }],
      evidence:[{
        scope:{...scope},rule_id:ruleID,rule_revision:ruleRevision,target_kind:'edge',target_id:'edge-a',
        state:'active_evidenced',evidence_id:'fictive-evidence-ID',run_id:'fictive-run-ID',
        observed_at:'2030-01-01T10:01:00Z',reason:null
      }],
      coverage:null,proposals:[]
    };
  }
  function declaredParameters(scope) {
    return {
      scope:{...scope},module_role:'light',
      bindings:[
        {
          scope:{...scope},binding_kind:'rule',rule_id:ruleID,rule_revision:ruleRevision,
          label:'Fiktive deklarierte Regelparameter',
          parameters:[
            {parameter_id:'duration-zero',label:'Fiktiver Nachlauf',kind:'duration',required:true,unit:'min',value:0},
            {parameter_id:'lux-zero',label:'Fiktiver Lux-Parameter',kind:'illuminance',required:true,unit:'lx',value:0},
            {parameter_id:'boolean-false',label:'Fiktive boolesche Einstellung',kind:'boolean',required:true,value:false},
            {parameter_id:'optional-reference',label:'Fiktive optionale Referenz',kind:'reference',required:false},
            {parameter_id:'invalid-duration',label:'Fiktiver ungültiger Wert',kind:'duration',required:true,unit:'s',value:-1},
            {parameter_id:'required-duration',label:'Fiktive fehlende Angabe',kind:'duration',required:true,unit:'s'},
            {parameter_id:'invalid-descriptor',label:'',kind:'duration',required:true,unit:'s',value:10},
            {parameter_id:'',label:'Fiktive Zeile ohne ID',kind:'duration',required:true,unit:'s',value:10}
          ]
        },
        {
          scope:{...scope},binding_kind:'helper',helper_id:'helper-fictive-reading',helper_revision:0,
          label:'Fiktiver deklarierter Helfer',
          parameters:[{parameter_id:'reference-text',label:'Fiktiver Referenzwert',kind:'reference',required:true,value:'fictive-reference-ID'}]
        }
      ]
    };
  }
  function declaredPresenceParameters(scope) {
    return {
      scope:{...scope},module_role:'presence',
      bindings:[{
        scope:{...scope},binding_kind:'helper',helper_id:'helper-fictive-presence',
        label:'Fiktiver gemeinsamer Anwesenheitsbezug',
        parameters:[{parameter_id:'negative-zero',label:'Fiktive Zeitangabe',kind:'duration',required:true,unit:'s',value:-0}]
      }]
    };
  }
  function rendererOptions(projection, ruleProjections, parameterProjections) {
    const calls=[];
    const values=new Map([[P,'Fiktiver Meldewert: keine Anwesenheit gemeldet'],[L,'Fiktiver Meldewert: Licht an'],[X,'Fiktiver Meldewert: 0 lx']]);
    return {
      calls,values,
      stockSnapshotText(member) {
        assert.equal(member,projection.members.find(m=>m.id===member.id));
        assert.ok(values.has(member.id));
        calls.push(member.id);
        return values.get(member.id);
      },
      ruleProjections,parameterProjections
    };
  }
  function valueText(value) { return Object.is(value,-0)?'-0':String(value); }
  function assertProjectedParameterRows(renderedSection, projected) {
    assert.equal(renderedSection.getAttribute('data-parameter-role'),projected.module_role);
    const domBindings=withClass(renderedSection,'ps-module-detail__parameter-binding');
    assert.equal(domBindings.length,projected.bindings.length);
    for(const [bindingIndex,binding] of projected.bindings.entries()){
      const domBinding=domBindings[bindingIndex];
      assert.equal(domBinding.getAttribute('data-binding-kind'),binding.binding_kind);
      assert.equal(exactlyOne(withClass(domBinding,'ps-module-detail__parameter-binding-label')).textContent,binding.label);
      assert.ok(domBinding.textContent.includes(binding.binding_kind==='rule'?binding.rule_id:binding.helper_id));
      const rows=withClass(domBinding,'ps-module-detail__parameter');
      assert.equal(rows.length,binding.parameters.length);
      for(const [i,parameter] of binding.parameters.entries()){
        const row=rows[i];
        assert.equal(row.getAttribute('data-parameter-id'),parameter.parameter_id);
        assert.equal(row.getAttribute('data-parameter-status'),parameter.status);
        assert.equal(row.getAttribute('data-parameter-reason'),parameter.reason);
        assert.equal(exactlyOne(withClass(row,'ps-module-detail__parameter-status')).textContent,parameter.status);
        assert.equal(exactlyOne(withClass(row,'ps-module-detail__parameter-reason')).textContent,parameter.reason);
        const shown=withClass(row,'ps-module-detail__parameter-value');
        assert.equal(shown.length,Object.hasOwn(parameter,'value')?1:0);
        if(shown.length) assert.equal(shown[0].textContent,valueText(parameter.value));
        if(parameter.unit!==null) assert.ok(row.textContent.includes(parameter.unit));
      }
    }
    const issues=withClass(renderedSection,'ps-module-detail__parameter-issue');
    assert.equal(issues.length,projected.issues.length);
    for(const [i,issue] of projected.issues.entries()) assert.ok(issues[i].textContent.includes(issue.code));
  }
  test('actual W02 V2 + RuleFlow V2 + parameter-projector outputs drive one scoped passive module detail; foreign scopes are not displayed',()=>{
    const input=baseline();
    const before=JSON.stringify(input);
    const projection=projectZoneRoleReferences(input);
    const projectionBefore=JSON.stringify(projection);
    assert.ok(Object.isFrozen(projection));
    assert.deepEqual(projection.modules.map(m=>m.module_id),['lighting','overview']);
    assert.ok(projection.modules.every(m=>m.roles.presence===projection.presence));
    assert.equal(projection.presence.report_member_id,P);
    assert.equal(projection.members.find(m=>m.id===P).state,'off');
    assert.equal(projection.members.find(m=>m.id===M).state,'on');
    const scope={zone_id:projection.zone_id,revision:projection.revision,snapshot_id:projection.snapshot_id,module_id:'lighting'};
    const graphInput=declaredFlow(scope),paramInput=declaredParameters(scope),presenceInput=declaredPresenceParameters(scope);
    const suppliedBefore=JSON.stringify([graphInput,paramInput,presenceInput]);
    const graph=projectRuleFlow(graphInput);
    const parameters=projectModuleParameters(paramInput);
    const presenceParameters=projectModuleParameters(presenceInput);
    const companionBefore=JSON.stringify([graph,parameters,presenceParameters]);
    assert.deepEqual(graph.scope,scope);
    assert.deepEqual(parameters.scope,scope);
    assert.deepEqual(presenceParameters.scope,scope);
    assert.equal(graph.rules.length,1);
    assert.equal(graph.rules[0].label,ruleLabel);
    assert.equal(graph.rules[0].edges[0].current.state,'active_evidenced');
    assert.equal(parameters.bindings[0].rule_id,graph.rules[0].rule_id);
    assert.equal(parameters.bindings[0].rule_revision,graph.rules[0].rule_revision);
    assert.ok(Object.is(presenceParameters.bindings[0].parameters[0].value,-0));
    const o=rendererOptions(projection,[graph],[parameters,presenceParameters]);
    const root=renderModuleDetail(inertDocument(),projection,o);
    assert.equal(root.getAttribute('data-zone-id'),HOME);
    assert.equal(root.getAttribute('data-revision'),String(REV));
    assert.equal(root.getAttribute('data-revision-type'),'number');
    assert.equal(root.getAttribute('data-snapshot-id'),SNAP);
    const presence=exactlyOne(withAttr(root,'data-role','presence'));
    assert.equal(exactlyOne(withClass(presence,'ps-module-detail__reported-value')).textContent,o.values.get(P));
    const lighting=exactlyOne(withAttr(root,'data-module-id','lighting'));
    const overview=exactlyOne(withAttr(root,'data-module-id','overview'));
    assert.equal(exactlyOne(withClass(exactlyOne(withAttr(lighting,'data-role','lux')),'ps-module-detail__reported-value')).textContent,o.values.get(X));
    assert.equal(exactlyOne(withAttr(overview,'data-role','lux')).getAttribute('data-status'),'absent');
    assert.deepEqual(o.calls,[P,L,X,L]);
    const ruleSection=exactlyOne(withClass(lighting,'ps-module-detail__rule-references'));
    assert.equal(ruleSection,exactlyOne(withClass(lighting,'ps-rule-flow')));
    assert.equal(exactlyOne(withClass(ruleSection,'ps-rule-flow__rule-label')).textContent,ruleLabel);
    assert.ok(ruleSection.textContent.includes(ruleID)&&ruleSection.textContent.includes(ruleRevision));
    const edgeA=exactlyOne(withAttr(ruleSection,'data-edge-id','edge-a'));
    const edgeB=exactlyOne(withAttr(ruleSection,'data-edge-id','edge-b'));
    assert.equal(edgeA.getAttribute('data-current'),'active_evidenced');
    assert.equal(edgeB.getAttribute('data-current'),'unknown');
    assert.ok(!ruleSection.textContent.includes('fictive-evidence-ID')&&!ruleSection.textContent.includes('active_evidenced'));
    assert.equal(withClass(overview,'ps-module-detail__rule-references').length,0);
    const paramSection=exactlyOne(withAttr(lighting,'data-parameter-role','light'));
    const presenceParamSection=exactlyOne(withAttr(lighting,'data-parameter-role','presence'));
    assertProjectedParameterRows(paramSection,parameters);
    assertProjectedParameterRows(presenceParamSection,presenceParameters);
    assert.equal(withClass(overview,'ps-module-detail__parameter-projection').length,0);
    const durationZero=exactlyOne(withAttr(paramSection,'data-parameter-id','duration-zero'));
    const boolFalse=exactlyOne(withAttr(paramSection,'data-parameter-id','boolean-false'));
    const negZero=exactlyOne(withAttr(presenceParamSection,'data-parameter-id','negative-zero'));
    assert.equal(exactlyOne(withClass(durationZero,'ps-module-detail__parameter-value')).textContent,'0');
    assert.equal(exactlyOne(withClass(boolFalse,'ps-module-detail__parameter-value')).textContent,'false');
    assert.equal(exactlyOne(withClass(negZero,'ps-module-detail__parameter-value')).textContent,'-0');
    for(const [id,status] of [['optional-reference','optional'],['invalid-duration','ungültig'],['required-duration','fehlt'],['invalid-descriptor','ungültig']]){
      const row=exactlyOne(withAttr(paramSection,'data-parameter-id',id));
      assert.equal(row.getAttribute('data-parameter-status'),status);
      assert.equal(withClass(row,'ps-module-detail__parameter-value').length,0);
    }
    assert.ok(paramSection.textContent.includes('INVALID_PARAMETER_ID'));
    assert.equal(withAttr(paramSection,'data-parameter-id','').length,0);

    // Every foreign companion below is an actual valid pure projector output,
    // built from an explicitly different fictional context, not a forged DTO.
    let mismatched=0;
    for(const [field,value] of [['zone_id','zone-foreign'],['revision','7'],['snapshot_id','snapshot-foreign'],['module_id','not-declared']]){
      const foreign={...scope,[field]:value};
      const foreignGraph=projectRuleFlow(declaredFlow(foreign));
      const foreignParam=projectModuleParameters(declaredParameters(foreign));
      assert.deepEqual(foreignGraph.scope,foreign);
      assert.deepEqual(foreignParam.scope,foreign);
      for(const [graphs,params] of [[[foreignGraph],[parameters]],[[graph],[foreignParam]]]){
        const bad=rendererOptions(projection,graphs,params),doc=inertDocument();
        assert.throws(()=>renderModuleDetail(doc,projection,bad),TypeError);
        assert.equal(doc.created.length,0); assert.deepEqual(bad.calls,[]);
        mismatched++;
      }
    }
    const duplicate=rendererOptions(projection,[graph],[parameters,parameters]);
    assert.throws(()=>renderModuleDetail(inertDocument(),projection,duplicate),TypeError);
    assert.deepEqual(duplicate.calls,[]);
    const noOptional=rendererOptions(projection,[],[]);
    const noCompanions=renderModuleDetail(inertDocument(),projection,noOptional);
    assert.equal(withClass(noCompanions,'ps-module-detail__parameter-projection').length,0);
    assert.equal(withClass(noCompanions,'ps-module-detail__rule-references').length,0);
    assert.equal(JSON.stringify(input),before);
    assert.equal(JSON.stringify(projection),projectionBefore);
    assert.equal(JSON.stringify([graphInput,paramInput,presenceInput]),suppliedBefore);
    assert.equal(JSON.stringify([graph,parameters,presenceParameters]),companionBefore);
    console.log(JSON.stringify({case:'actual-three-projectors-to-one-detached-module-detail',scope,
      shared_presence_role_count:withAttr(root,'data-role','presence').length,
      known_formatter_calls:o.calls,rule_descriptors:graph.rules.length,
      parameter_roles:[parameters.module_role,presenceParameters.module_role],
      parameter_displayed_zero:exactlyOne(withClass(durationZero,'ps-module-detail__parameter-value')).textContent,
      parameter_displayed_false:exactlyOne(withClass(boolFalse,'ps-module-detail__parameter-value')).textContent,
      parameter_displayed_negative_zero:exactlyOne(withClass(negZero,'ps-module-detail__parameter-value')).textContent,
      missing_optional_and_invalid_no_value:true,foreign_actual_outputs_denied:mismatched,
      optional_sections_absent_without_inputs:true,actual_product_or_browser:false}));
  });
}

/** One actual W08 attachment-to-DOM integration. Input is the previously
 * computed, exact Python/W02 V2 fixture bundle from the independent attachment
 * reference, never a reconstructed W08 projection. The graph and parameter
 * companions are actual pure outputs of the existing projectors. */
export function registerW08ModuleLearningIntegrationTest({
  attachW08LearningResult, projectRuleFlow, projectModuleParameters, renderModuleDetail, fixture
}) {
  function learningDocument() {
    // Reuse the previous inert DOM shim; the new nested h6 headings are the
    // only additional element needed for the four subordinate sections.
    const d=inertDocument(),create=d.createElement;
    d.createElement=tag=>{
      if(tag!=='h6') return create(tag);
      const node=new Element(tag);
      d.created.push(node);
      return node;
    };
    return d;
  }
  function fieldValue(node,label) {
    const row=exactlyOne(withClass(node,'ps-module-detail__field').filter(r=>r.children[0]?.textContent===label));
    return row.children[1].textContent;
  }
  function assertStatus(node,record) {
    assert.equal(node.getAttribute('data-learning-status'),record.status);
    assert.equal(node.getAttribute('data-learning-reason'),record.reason);
  }
  function assertHistory(node,history) {
    assertStatus(node,history);
    if(history.status!=='provided') {
      assert.equal(withClass(node,'ps-module-detail__learning-window').length,0);
      return;
    }
    assert.equal(fieldValue(node,'Historischer Stand (Zeitmarke)'),String(history.as_of_tick));
    const cards=withClass(node,'ps-module-detail__learning-window');
    assert.equal(cards.length,2);
    for(const [i,display] of [history.display.episodes,history.display.reference].entries()) {
      const card=cards[i];
      assert.equal(exactlyOne(withClass(card,'ps-module-detail__learning-window-title')).textContent,display.title);
      for(const field of ['eligible','hits','misses','unknown_with_b','unknown_without_b','observed_share','binomial_basis','interval_status']){
        assert.equal(exactlyOne(withAttr(card,'data-learning-field',field)).textContent,display[field]);
      }
      const interval=withAttr(card,'data-learning-field','interval_value');
      assert.equal(interval.length,display.interval_value===null?0:1);
      if(interval.length) assert.equal(interval[0].textContent,display.interval_value);
    }
    assert.equal(exactlyOne(withClass(node,'ps-module-detail__learning-interpretation')).textContent,history.display.interpretation);
  }
  function assertProposal(node,proposal) {
    assertStatus(node,proposal);
    if(proposal.status!=='provided') {
      assert.equal(withClass(node,'ps-module-detail__field').length,0);
      return;
    }
    const r=proposal.request;
    assert.equal(fieldValue(node,'Fragekennung'),r.proposal_id);
    assert.equal(fieldValue(node,'Vorab formuliert (Zeitmarke)'),String(r.formulated_tick));
    assert.equal(fieldValue(node,'Fensterbeginn (Zeitmarke)'),String(r.start_tick));
    assert.equal(fieldValue(node,'Fensterende (Zeitmarke)'),String(r.end_tick));
    assert.equal(fieldValue(node,'Erklärte Erwartung'),r.expected);
    assert.equal(fieldValue(node,'Angegebene historische Verknüpfung'),proposal.historical_record_link);
  }
  function assertLater(node,later) {
    assertStatus(node,later);
    const text=withClass(node,'ps-module-detail__learning-later-text');
    assert.equal(text.length,Object.hasOwn(later,'text')?1:0);
    if(text.length) assert.equal(text[0].textContent,later.text);
    if(!Object.hasOwn(later,'counts')) {
      assert.equal(withClass(node,'ps-module-detail__field').length,0);
      return;
    }
    assert.equal(fieldValue(node,'Erfasst (Zeitmarke)'),String(later.recorded_tick));
    for(const key of ['eligible','hits','misses','unknown_with_b','unknown_without_b']) {
      assert.equal(exactlyOne(withAttr(node,'data-learning-count',key)).textContent,String(later.counts[key]));
    }
    const share=withClass(node,'ps-module-detail__learning-share');
    const actual=exactlyOne(share).textContent;
    const s=later.counts.observed_share;
    assert.equal(actual,s===null?'Kein Anteil ausgegeben':String(s.numerator)+'/'+String(s.denominator));
  }
  function assertFeedback(node,feedback) {
    assertStatus(node,feedback);
    const text=withClass(node,'ps-module-detail__learning-feedback-text');
    const choices=withClass(node,'ps-module-detail__learning-choice');
    assert.equal(text.length,feedback.status==='provided'?1:0);
    assert.equal(choices.length,text.length);
    if(text.length) {
      assert.equal(text[0].textContent,feedback.text);
      assert.equal(choices[0].textContent,feedback.choice);
      assert.equal(fieldValue(node,'Erfasst (Zeitmarke)'),String(feedback.recorded_tick));
      assert.equal(fieldValue(node,'Rückmeldungskennung'),feedback.feedback_id);
    }
  }
  function assertDisplayedWhole(node,result) {
    assertStatus(node,result);
    assert.equal(fieldValue(node,'Anzeigebindung (Snapshot)'),result.binding_snapshot_id);
    assert.equal(fieldValue(node,'Angegebene historische Quelle'),result.context.source_id);
    assert.equal(fieldValue(node,'Angegebene Zeitbasis'),result.context.time_basis);
    assert.equal(fieldValue(node,'Deklarierter Anwesenheitsbezug'),result.context.presence_reference_id);
    assert.equal(fieldValue(node,'Deklarierter Beobachtungsbezug'),result.context.observed_reference_id);
    assert.equal(fieldValue(node,'Deklarierte Beobachtungsrolle'),result.context.observed_role);
    assert.equal(fieldValue(node,'Deklariertes beobachtetes Mitglied'),result.context.observed_member_id);
    assertHistory(exactlyOne(withClass(node,'ps-module-detail__learning-history')),result.history);
    assertProposal(exactlyOne(withClass(node,'ps-module-detail__learning-proposal')),result.proposal);
    assertLater(exactlyOne(withClass(node,'ps-module-detail__learning-later')),result.later);
    assertFeedback(exactlyOne(withClass(node,'ps-module-detail__learning-feedback')),result.feedback);
    assert.equal(exactlyOne(withClass(node,'ps-module-detail__learning-limit')).textContent,result.statement_limit);
  }
  function opts(zone,learningProjections,ruleProjections=[],parameterProjections=[]) {
    const calls=[];
    const values=new Map([
      ['binary_sensor.presence_group','Fiktiver Meldewert: keine Anwesenheit gemeldet'],
      ['light.reading','Fiktiver Meldewert: Licht an'],
      ['sensor.reading_lux','Fiktiver Meldewert: 0 lx']
    ]);
    return {
      calls,values,learningProjections,ruleProjections,parameterProjections,
      stockSnapshotText(member) {
        assert.equal(member,zone.members.find(m=>m.id===member.id));
        assert.ok(values.has(member.id));
        calls.push(member.id);
        return values.get(member.id);
      }
    };
  }
  function sameModuleCompanions(scope) {
    // Explicit, harmless fictional caller data, not inferred from W08 or the
    // shared role mapping. Identical explicit rule reference in both inputs.
    const rule_id='rule-fictive-reading',rule_revision='rev-fictive-2',label='Fiktive vorhandene Regel';
    const graph=projectRuleFlow({
      scope:{...scope},rules:[{scope:{...scope},rule_id,rule_revision,label,
        nodes:[{node_id:'node-fictive',kind:'condition',label:'Fiktiver Knoten',member_id:null}],edges:[]}],
      evidence:[],coverage:null,proposals:[]
    });
    const parameters=projectModuleParameters({
      scope:{...scope},module_role:'light',bindings:[{scope:{...scope},binding_kind:'rule',rule_id,rule_revision,
        label:'Fiktive Regelparameter',parameters:[
          {parameter_id:'duration-zero',label:'Fiktive Zeitangabe',kind:'duration',required:true,unit:'s',value:0},
          {parameter_id:'boolean-false',label:'Fiktive boolesche Einstellung',kind:'boolean',required:true,value:false}
        ]}]
    });
    return {graph,parameters};
  }
  test('actual unchanged W08 attachment output is displayed as separate read-only sections on the same module detail, or omitted for null',()=>{
    const f=freeze(fixture),before=JSON.stringify(f);
    const zone=f.zone,scope=f.moduleScope;
    const {graph,parameters}=sameModuleCompanions(scope);
    const projectedBefore=JSON.stringify([graph,parameters]);
    assert.deepEqual(graph.scope,scope);
    assert.deepEqual(parameters.scope,scope);

    const full=attachW08LearningResult(zone,scope,f.proposalId,f.full);
    assert.equal(full,f.full);
    const alternateScope={...scope,module_id:'overview'};
    const alternate=attachW08LearningResult(zone,alternateScope,null,f.alternate);
    assert.equal(alternate,f.alternate);
    const all=opts(zone,[{scope,result:full},{scope:alternateScope,result:alternate}],[graph],[parameters]);
    const root=renderModuleDetail(learningDocument(),zone,all);
    const lighting=exactlyOne(withAttr(root,'data-module-id','lighting'));
    const overview=exactlyOne(withAttr(root,'data-module-id','overview'));
    assert.equal(withAttr(root,'data-role','presence').length,1);
    assert.equal(withClass(lighting,'ps-module-detail__rule-references').length,1);
    assert.equal(withClass(lighting,'ps-module-detail__parameter-projection').length,1);
    assert.equal(exactlyOne(withClass(exactlyOne(withAttr(lighting,'data-parameter-id','duration-zero')),'ps-module-detail__parameter-value')).textContent,'0');
    assert.equal(exactlyOne(withClass(exactlyOne(withAttr(lighting,'data-parameter-id','boolean-false')),'ps-module-detail__parameter-value')).textContent,'false');
    assert.deepEqual(all.calls,['binary_sensor.presence_group','light.reading','sensor.reading_lux','light.reading']);
    const main=exactlyOne(withClass(lighting,'ps-module-detail__learning'));
    assertDisplayedWhole(main,full);
    assertDisplayedWhole(exactlyOne(withClass(overview,'ps-module-detail__learning')),alternate);
    assert.equal(exactlyOne(withClass(main,'ps-module-detail__learning-later')).getAttribute('data-learning-status'),'corresponds');
    assert.equal(exactlyOne(withClass(main,'ps-module-detail__learning-choice')).textContent,'not_helpful');
    assert.equal(withClass(root,'ps-module-detail__learning').length,2);

    // Every attachment below uses the actual unchanged producer fixture.
    for(const [name,expected] of [
      ['unknown',f.proposalId],['different',f.proposalId],['noProposal',null],
      ['notProvided',null],['explicitPresence',null]
    ]){
      const attached=attachW08LearningResult(zone,scope,expected,f[name]);
      assert.equal(attached,f[name]);
      const root=renderModuleDetail(learningDocument(),zone,opts(zone,[{scope,result:attached}]));
      const card=exactlyOne(withClass(exactlyOne(withAttr(root,'data-module-id','lighting')),'ps-module-detail__learning'));
      assertDisplayedWhole(card,attached);
      assert.equal(withClass(exactlyOne(withAttr(root,'data-module-id','overview')),'ps-module-detail__learning').length,0);
      assert.equal(withAttr(root,'data-role','presence').length,1);
      if(name==='unknown') {
        const later=exactlyOne(withClass(card,'ps-module-detail__learning-later'));
        assert.equal(later.getAttribute('data-learning-status'),'unknown');
        assert.equal(exactlyOne(withAttr(later,'data-learning-count','eligible')).textContent,'0');
        assert.equal(exactlyOne(withAttr(later,'data-learning-count','unknown_with_b')).textContent,'1');
        assert.equal(exactlyOne(withClass(later,'ps-module-detail__learning-share')).textContent,'Kein Anteil ausgegeben');
      }
      if(name==='different') assert.equal(exactlyOne(withClass(card,'ps-module-detail__learning-feedback')).getAttribute('data-learning-status'),'not_provided');
      if(name==='explicitPresence') assert.equal(fieldValue(card,'Deklarierte Beobachtungsrolle'),'presence');
    }

    for(const [name,expected] of [['invalid',null],['invalidProposal',f.proposalId],['invalidProposal',null]]) {
      const missing=attachW08LearningResult(zone,scope,expected,f[name]);
      assert.equal(missing,null);
      const root=renderModuleDetail(learningDocument(),zone,opts(zone,[{scope,result:missing}]));
      assert.equal(withClass(root,'ps-module-detail__learning').length,0);
    }
    const absent=renderModuleDetail(learningDocument(),zone,opts(zone,[]));
    assert.equal(withClass(absent,'ps-module-detail__learning').length,0);

    // Do not invoke the formatter or build DOM when supplied routing scope or
    // the already attached full result no longer matches the displayed scope.
    for(const [wrongScope,result] of [
      [{...scope,revision:'7'},full],
      [{...scope,snapshot_id:'other-snapshot'},full],
      [{...scope,zone_id:'other-zone'},full],
      [alternateScope,full]
    ]){
      const doc=learningDocument(),o=opts(zone,[{scope:wrongScope,result}]);
      assert.throws(()=>renderModuleDetail(doc,zone,o),TypeError);
      assert.equal(doc.created.length,0);assert.deepEqual(o.calls,[]);
    }
    const dup=opts(zone,[{scope,result:full},{scope,result:null}]),doc=learningDocument();
    assert.throws(()=>renderModuleDetail(doc,zone,dup),TypeError);
    assert.equal(doc.created.length,0);assert.deepEqual(dup.calls,[]);
    assert.equal(JSON.stringify(f),before);
    assert.equal(JSON.stringify([graph,parameters]),projectedBefore);
    console.log(JSON.stringify({case:'actual-W08-Python-fixtures-to-exact-attachment-to-same-DOM',
      scope,shared_presence_role_count:withAttr(root,'data-role','presence').length,
      same_module_rule_sections:withClass(lighting,'ps-module-detail__rule-references').length,
      same_module_parameter_sections:withClass(lighting,'ps-module-detail__parameter-projection').length,
      linked_actual_results:7,null_actual_attachments:3,wrong_or_duplicate_scope_denied:5,
      full_later:full.later.status,full_feedback:full.feedback.choice,
      unknown_later_is_unknown:true,no_proposal_and_absent_sections_distinguished:true,
      whole_original_reference_preserved:true,actual_product_or_browser:false}));
  });
}

/** Reuse the exact inert HTML fixture utilities for the new Composer/Visual case. */
export const moduleDetailDomTestTools = Object.freeze({inertDocument,walk,withAttr,withClass,exactlyOne,freeze});
