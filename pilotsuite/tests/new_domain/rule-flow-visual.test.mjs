import assert from 'node:assert/strict';
import {test} from 'node:test';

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
  const allowed = new Set(['section','article','h2','h3','h4','h5','p','dl','dt','dd','div','ul','li']);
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
function walk(node){return [node,...node.children.flatMap(walk)];}
function withAttr(node,key,val){return walk(node).filter(x=>x.getAttribute(key)===val);}
function withClass(node,cls){return walk(node).filter(x=>x.className.split(' ').includes(cls));}
function exactlyOne(rows){assert.equal(rows.length,1);return rows[0];}
const clone=v=>JSON.parse(JSON.stringify(v));
const scope={zone_id:'zone-example',revision:7,snapshot_id:'snapshot-example',module_id:'module-light'};
const HOSTILE='<button data-probe="literal">Nur Text & Richtung</button>';
export function makeRuleFlowGraphFixture(){
  const nodes=[
    {node_id:'t',kind:'trigger',label:'Eingang',member_id:'member-p'},
    {node_id:'c1',kind:'condition',label:'Bedingung',member_id:null},
    {node_id:'c2',kind:'condition',label:'Bedingung',member_id:null},
    {node_id:'a',kind:'action',label:HOSTILE,member_id:'member-light'},
    {node_id:'isolated',kind:'action',label:'Separat konfiguriert',member_id:null},
  ];
  const edges=[
    {edge_id:'t-c1',from_node_id:'t',to_node_id:'c1',label:null},
    {edge_id:'t-c2',from_node_id:'t',to_node_id:'c2',label:'Verzweigung'},
    {edge_id:'c1-a',from_node_id:'c1',to_node_id:'a',label:'Pfad A'},
    {edge_id:'c2-a',from_node_id:'c2',to_node_id:'a',label:HOSTILE},
    {edge_id:'loop-back',from_node_id:'a',to_node_id:'t',label:'Rückkante'},
    {edge_id:'self',from_node_id:'c1',to_node_id:'c1',label:null},
  ];
  const rule_id='rule-example',rule_revision='rule-rev-2';
  const evidence=(target_kind,target_id,state,evidence_id,run_id,observed_at,reason=null)=>({
    scope:{...scope},rule_id,rule_revision,target_kind,target_id,state,evidence_id,run_id,observed_at,reason,
  });
  const historical=evidence('node','t','historical_observed','RAW-HISTORICAL-ID','RAW-HISTORICAL-RUN','RAW-HISTORICAL-TIME');
  const current=evidence('edge','c2-a','active_evidenced','RAW-CURRENT-ID','RAW-CURRENT-RUN','RAW-CURRENT-TIME','RAW-CURRENT-REASON');
  return {
    scope:{...scope},rules:[{scope:{...scope},rule_id,rule_revision,label:HOSTILE,nodes,edges}],
    evidence:[historical,{...historical,target_kind:'edge',target_id:'t-c1'},current,
      evidence('node','isolated','active_evidenced','RAW-ISOLATED-ID','RAW-ISOLATED-RUN','RAW-ISOLATED-TIME'),
      evidence('node','a','unknown',null,null,null,'RAW-UNKNOWN-REASON')],
    coverage:{scope:{...scope},zustand:'unklar',gruende:['RAW-COVERAGE-REASON']},
    proposals:[{scope:{...scope},proposal_id:'SEPARATE-PROPOSAL-ID',label:'SEPARATE-PROPOSAL-LABEL',
      rationale:'SEPARATE-PROPOSAL-REASON',rule_ref:{rule_id,rule_revision}}],
  };
}
export function registerRuleFlowGraphTests(render,projectRuleFlow){
  const graph=projectRuleFlow(makeRuleFlowGraphFixture());
  const exactScope=graph.scope;
  let cases=0;
  function show(value=graph,selected=exactScope){
    const doc=inertDocument(),before=JSON.stringify(value);
    const section=render(doc,value,selected);
    assert.equal(JSON.stringify(value),before);
    assert.equal(section.tagName,'section');
    assert.equal(doc.created[0],section);
    assert.equal(section.getAttribute('aria-label'),'Regelpfad');
    assert.equal(walk(section).length,doc.created.length);
    assert.ok(doc.created.every(e=>walk(section).includes(e)));
    cases++;
    return {section,doc};
  }
  function neutral(value,selected){
    const {section}=show(value,selected);
    assert.equal(section.getAttribute('data-rule-flow-status'),'unavailable');
    assert.equal(withClass(section,'ps-rule-flow__rule').length,0);
    assert.equal(withClass(section,'ps-rule-flow__node').length,0);
    assert.equal(withClass(section,'ps-rule-flow__edge').length,0);
    assert.ok(section.textContent.includes('Kein zugeordnetes Regelbild verfügbar.'));
  }
  test('actual real RuleFlow source projection: only supplied typed nodes, branches, loop, isolated node and edges',()=>{
    const {section}=show(),rule=graph.rules[0];
    assert.equal(section.getAttribute('data-rule-flow-status'),'supplied');
    const renderedNodes=withClass(section,'ps-rule-flow__node');
    const renderedEdges=withClass(section,'ps-rule-flow__edge');
    assert.deepEqual(renderedNodes.map(n=>n.getAttribute('data-node-id')),rule.nodes.map(n=>n.node_id));
    assert.deepEqual(renderedEdges.map(e=>[
      e.getAttribute('data-edge-id'),e.getAttribute('data-from-node-id'),e.getAttribute('data-to-node-id')]),
      rule.edges.map(e=>[e.edge_id,e.from_node_id,e.to_node_id]));
    assert.equal(renderedNodes.length,5);assert.equal(renderedEdges.length,6);
    assert.equal(withClass(section,'ps-rule-flow__arrow').length,6);
    assert.equal(renderedEdges.some(e=>e.getAttribute('data-from-node-id')==='isolated'),false);
    assert.equal(exactlyOne(withAttr(section,'data-edge-id','self')).getAttribute('data-to-node-id'),'c1');
    assert.equal(exactlyOne(withAttr(section,'data-edge-id','loop-back')).getAttribute('data-to-node-id'),'t');
    assert.equal(exactlyOne(withAttr(section,'data-node-id','t')).textContent.includes('Auslöser'),true);
    assert.equal(exactlyOne(withAttr(section,'data-node-id','a')).textContent.includes('Aktion'),true);
    assert.equal(exactlyOne(withAttr(section,'data-node-id','c1')).textContent.includes('Bedingung'),true);
  });
  test('separate configured/history/current evidence, no propagation or invented inactive edge',()=>{
    const {section}=show(),rule=graph.rules[0];
    for(const [elements,attribute,key] of [[rule.nodes,'data-node-id','node_id'],[rule.edges,'data-edge-id','edge_id']]) {
      for(const value of elements){
        const dom=exactlyOne(withAttr(section,attribute,value[key]));
        assert.equal(dom.getAttribute('data-configured'),'true');
        assert.equal(dom.getAttribute('data-current'),value.current.state);
        assert.equal(dom.getAttribute('data-historical-links'),String(value.historical_evidence.length));
        const configured=exactlyOne(withClass(dom,'ps-rule-flow__configured'));
        const historical=exactlyOne(withClass(dom,'ps-rule-flow__historical'));
        const hasHistory=value.historical_evidence.length>0;
        assert.equal(configured.textContent,'Konfiguriert');
        assert.ok(configured.getAttribute('style').includes('border:1px dashed var(--divider-color,#888)'));
        assert.equal(historical.textContent,'Historisch zugeordnete Belegverknüpfungen: '+value.historical_evidence.length);
        assert.ok(historical.getAttribute('style').includes(hasHistory?
          'border:1px dashed #8290a1':'border:1px solid var(--divider-color,#888)'));
        assert.equal(historical.getAttribute('style').includes('#8290a1'),hasHistory);
        const active=value.current.state==='active_evidenced';
        assert.equal(withClass(dom,'ps-rule-flow__current-active').length,active?1:0);
        assert.equal(withClass(dom,'ps-rule-flow__current-unknown').length,active?0:1);
        const current=exactlyOne(withClass(dom,active?'ps-rule-flow__current-active':'ps-rule-flow__current-unknown'));
        assert.equal(current.textContent,active?'Aktuelle Beziehung belegt':'Aktuelle Beziehung unbekannt');
        assert.ok(current.getAttribute('style').includes(active?
          'border:2px dotted #138c80':'border:1px solid var(--divider-color,#888)'));
        assert.ok(dom.getAttribute('style').includes(active?
          'border-inline-start:.28rem dotted #138c80':hasHistory?
          'border-inline-start:.28rem dashed #8290a1':'border-inline-start:.28rem dashed var(--divider-color,#888)'));
        assert.equal(dom.getAttribute('style').includes('dotted #138c80'),active);
        if(attribute==='data-edge-id')assert.equal(exactlyOne(withClass(dom,'ps-rule-flow__arrow'))
          .getAttribute('style').includes('color:#138c80'),active);
      }
    }
    assert.equal(withClass(section,'ps-rule-flow__current-active').length,2);
    assert.equal(exactlyOne(withAttr(section,'data-node-id','a')).getAttribute('data-current'),'unknown');
    assert.equal(exactlyOne(withAttr(section,'data-edge-id','c1-a')).getAttribute('data-current'),'unknown');
    assert.equal(exactlyOne(withAttr(section,'data-edge-id','t-c1')).getAttribute('data-historical-links'),'1');
    assert.ok(section.textContent.includes('Unbekannt bedeutet nicht inaktiv'));
    assert.ok(section.textContent.includes('kein Nachweis einer Gerätewirkung'));
    // Existing actual Graph producer supplies both kinds of evidence for the
    // same element. A current dotted border never erases historical linkage.
    const input=makeRuleFlowGraphFixture();
    const [existing]=input.evidence.filter(e=>e.target_kind==='edge'&&e.target_id==='c2-a');
    input.evidence.push({...existing,target_kind:'node',target_id:'t',
      evidence_id:'RAW-CURRENT-ON-HISTORICAL-NODE'});
    input.evidence.push({...existing,target_kind:'edge',target_id:'t-c1',
      evidence_id:'RAW-CURRENT-ON-HISTORICAL-EDGE'});
    const both=projectRuleFlow(input),bothSection=show(both,both.scope).section;
    for(const [key,value] of [['data-node-id','t'],['data-edge-id','t-c1']]){
      const row=exactlyOne(withAttr(bothSection,key,value));
      assert.equal(row.getAttribute('data-historical-links'),'1');
      assert.equal(row.getAttribute('data-current'),'active_evidenced');
      assert.ok(row.getAttribute('style').includes('border-inline-start:.28rem dotted #138c80'));
      assert.ok(exactlyOne(withClass(row,'ps-rule-flow__historical')).getAttribute('style')
        .includes('border:1px dashed #8290a1'));
      assert.ok(exactlyOne(withClass(row,'ps-rule-flow__current-active')).getAttribute('style')
        .includes('border:2px dotted #138c80'));
    }
  });
  test('actual labels are safe literal text; no fabricated label, evidence identities, hidden proposal or action',()=>{
    const {section,doc}=show();
    assert.equal(exactlyOne(withClass(section,'ps-rule-flow__rule-label')).textContent,HOSTILE);
    assert.equal(exactlyOne(withClass(exactlyOne(withAttr(section,'data-node-id','a')),'ps-rule-flow__node-label')).textContent,HOSTILE);
    const edge=exactlyOne(withAttr(section,'data-edge-id','c2-a'));
    assert.equal(exactlyOne(withClass(edge,'ps-rule-flow__edge-label')).textContent,HOSTILE);
    const endpoints=withClass(edge,'ps-rule-flow__endpoint');
    assert.equal(endpoints.length,2);
    assert.equal(exactlyOne(withClass(endpoints[0],'ps-rule-flow__endpoint-id')).textContent,'Knoten-ID: c2');
    assert.equal(exactlyOne(withClass(endpoints[1],'ps-rule-flow__endpoint-id')).textContent,'Knoten-ID: a');
    assert.equal(withClass(exactlyOne(withAttr(section,'data-edge-id','self')),'ps-rule-flow__edge-label').length,0);
    assert.equal(exactlyOne(withClass(edge,'ps-rule-flow__arrow')).getAttribute('aria-hidden'),'true');
    assert.equal(exactlyOne(withClass(endpoints[0],'ps-rule-flow__endpoint-kind')).textContent,'Von: Bedingung');
    assert.equal(exactlyOne(withClass(endpoints[1],'ps-rule-flow__endpoint-kind')).textContent,'Nach: Aktion');
    assert.ok(doc.created.every(node=>!['button','script','img','svg','iframe'].includes(node.tagName)));
    assert.ok(!section.textContent.includes('RAW-'));
    assert.ok(!section.textContent.includes('SEPARATE-PROPOSAL-'));
    assert.ok(doc.created.every(node=>[...node.attributes.values()].every(v=>!v.includes('RAW-')&&!v.includes('SEPARATE-PROPOSAL-'))));
    assert.equal(doc.created.some(node=>node.getAttribute('onclick')!==null),false);
  });
  test('same node IDs in separate actual rules are not merged; no artificial graph-wide status',()=>{
    const input=makeRuleFlowGraphFixture();
    input.rules.push({...clone(input.rules[0]),rule_id:'rule-other',label:'Zweite Regel',
      nodes:input.rules[0].nodes.slice(0,2),edges:input.rules[0].edges.slice(0,1)});
    const g=projectRuleFlow(input),{section}=show(g,g.scope);
    const articles=withClass(section,'ps-rule-flow__rule');assert.equal(articles.length,2);
    assert.ok(articles.every(a=>a.getAttribute('data-current')===null));
    assert.equal(withClass(articles[0],'ps-rule-flow__node').length,5);
    assert.equal(withClass(articles[1],'ps-rule-flow__node').length,2);
    assert.equal(withClass(articles[1],'ps-rule-flow__current-active').length,0);
    assert.equal(exactlyOne(withAttr(articles[1],'data-node-id','t')).getAttribute('data-historical-links'),'0');
  });
  test('actual no rules or no supplied run evidence is neutral, not absence/inactive diagnosis',()=>{
    const input=makeRuleFlowGraphFixture();input.evidence=[];
    const actual=projectRuleFlow(input),{section}=show(actual,actual.scope);
    assert.equal(withClass(section,'ps-rule-flow__current-active').length,0);
    assert.equal(withClass(section,'ps-rule-flow__current-unknown').length,11);
    const empty=projectRuleFlow({scope:{...scope},rules:[],evidence:[],coverage:null,proposals:[]});
    const result=show(empty,empty.scope).section;
    assert.equal(result.getAttribute('data-rule-flow-status'),'supplied');
    assert.ok(result.textContent.includes('Keine konfigurierte Regelstruktur vorgelegt.'));
    assert.equal(withClass(result,'ps-rule-flow__node').length,0);
    neutral(null,scope);
  });
  test('missing, foreign, stale or malformed relationships never draw partial or false active path',()=>{
    for(const [key,value] of [['zone_id','elsewhere'],['revision','7'],['revision',8],
      ['snapshot_id','old'],['module_id','other']]){
      neutral(graph,{...scope,[key]:value});
      const g=clone(graph);g.scope[key]=value;neutral(g,scope);
    }
    neutral(graph,null);neutral(graph,{...scope,extra:'x'});
    for(const change of [
      g=>g.schema='unrelated',
      g=>g.rules.push(clone(g.rules[0])),
      g=>g.rules[0].nodes.push(clone(g.rules[0].nodes[0])),
      g=>g.rules[0].edges.push(clone(g.rules[0].edges[0])),
      g=>g.rules[0].edges[0].to_node_id='not-declared',
      g=>g.rules[0].edges[0].current.state='active_evidenced',
      g=>g.rules[0].edges[0].current={state:'active_evidenced',evidence_ids:['not-reported'],reasons:[]},
      g=>g.rules[0].edges[0].current={state:'active_evidenced',evidence_ids:['RAW-HISTORICAL-ID'],reasons:[]},
      g=>g.evidence.find(e=>e.evidence_id==='RAW-CURRENT-ID').rule_revision=7,
      g=>g.evidence.push(clone(g.evidence[0])),
      g=>g.rules[0].nodes[0].kind='not-kind',
      g=>g.rules[0].nodes[0].configured=false,
      g=>g.rules[0].nodes[0].historical_evidence=['not-reported'],
    ]){
      const g=clone(graph);change(g);neutral(g,scope);
    }
    assert.ok(cases>=25);
    console.log('Exact rule-flow visual component cases:',cases);
  });
}
