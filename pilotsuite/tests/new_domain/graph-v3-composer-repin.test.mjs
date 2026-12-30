import test from 'node:test';
import assert from 'node:assert/strict';

// Only the detached caller DOM/formatter are fixtures. The actual dependency
// chain projects all graph, role, parameter and learning objects.
class Element {
  constructor(tagName) {
    this.tagName=tagName;this.className='';this.parentNode=null;
    this.children=[];this.attributes=new Map();this.ownText='';
  }
  set textContent(value) {this.ownText=String(value);this.children=[];}
  get textContent() {return this.ownText+this.children.map(node=>node.textContent).join('');}
  append(...nodes) {
    for(const node of nodes){assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}
  }
  setAttribute(name,value){this.attributes.set(name,String(value));}
  getAttribute(name){return this.attributes.has(name)?this.attributes.get(name):null;}
}
function documentFixture(){
  const created=[];
  return {created,createElement(tag){const node=new Element(tag);created.push(node);return node;}};
}
function optionsFixture(){
  const calls=[];
  return {calls,options:{stockSnapshotText(member){
    calls.push(member);
    return member.numeric===null?'Meldung '+member.state:String(member.numeric)+' '+member.unit;
  }}};
}
const reason='Keine aktuelle eindeutige Beobachtung (fiktiv).';
const ruleId='existing-fictive-rule';
const ruleRevision=3;
function ruleInput(scope, reverse) {
  const descriptor={
    scope,rule_id:ruleId,rule_revision:ruleRevision,label:'Deklarierte fiktive Regel',
    nodes:[
      {node_id:'trigger',kind:'trigger',label:'Auslöser',member_id:null},
      {node_id:'action',kind:'action',label:'Beschriebenes Ziel',member_id:null},
    ],
    edges:[{edge_id:'edge',from_node_id:'trigger',to_node_id:'action',label:null}],
  };
  const mk=(kind,target,id)=>({
    scope,rule_id:ruleId,rule_revision:ruleRevision,target_kind:kind,target_id:target,
    state:'unknown',evidence_id:id,run_id:null,observed_at:null,reason,
  });
  const evidence=[];
  for(const [kind,target] of [['node','trigger'],['edge','edge']]){
    const a=mk(kind,target,scope.module_id+'-'+target+'-fictive-uncertainty');
    const b=mk(kind,target,null);
    evidence.push(...(reverse?[b,a]:[a,b]));
  }
  return {scope,rules:[descriptor],evidence,coverage:null,proposals:[]};
}

export function registerGraphV3ComposerRebindTests(composer,host,nativeFixture,w08){
  const compose=composer.composeProjectedZoneModuleView;
  const zone=host.projectNativeZoneSnapshot(nativeFixture.definition,nativeFixture.snapshot);
  assert.deepEqual(zone,w08.zone);
  function inputs(reverse){
    const ruleInputs=zone.modules.map((m,i)=>ruleInput({
      zone_id:zone.zone_id,revision:zone.revision,snapshot_id:zone.snapshot_id,module_id:m.module_id
    },(i%2===0)!==reverse));
    const {scope}=ruleInputs.find(value=>value.scope.module_id==='lighting');
    const parameterInputs=[{scope,module_role:'light',bindings:[{
      scope,binding_kind:'rule',rule_id:ruleId,rule_revision:ruleRevision,label:'Bestehender Nachlauf',
      parameters:[{parameter_id:'delay',label:'Nachlauf',kind:'duration',required:true,unit:'s',value:0}],
    }]}];
    const learningProjections=[{scope:w08.moduleScope,expectedProposalId:w08.proposalId,result:w08.full}];
    return {ruleInputs,parameterInputs,learningProjections};
  }
  function verify(result,document,calls,expectIdentity){
    if(expectIdentity)assert.equal(result.projection,zone);
    else assert.deepEqual(result.projection,zone);
    assert.equal(result.ruleProjections.length,2);
    assert.equal(result.element.parentNode,null);
    assert.ok(document.created.length>0);
    assert.equal(result.moduleViews.length,2);
    for(const module of result.moduleViews){
      const graph=module.ruleProjection;
      assert.equal(graph,result.ruleProjections.find(row=>row.scope.module_id===module.scope.module_id));
      assert.deepEqual(graph.scope,module.scope);
      assert.equal(graph.rules.length,1);
      const r=graph.rules[0];
      assert.equal(r.rule_id,ruleId);assert.equal(r.rule_revision,ruleRevision);
      for(const [target,key] of [[r.nodes[0],'trigger'],[r.edges[0],'edge']]){
        const id=module.scope.module_id+'-'+key+'-fictive-uncertainty';
        assert.deepEqual(target.current,{state:'unknown',evidence_ids:[id],reasons:[reason]});
        assert.deepEqual(target.historical_evidence,[]);
      }
      assert.equal(graph.evidence.length,2);
      assert.ok(graph.evidence.every(row=>row.state==='unknown'&&row.reason===reason&&row.run_id===null&&row.observed_at===null));
      if(module.scope.module_id==='lighting'){
        assert.equal(module.learningResult,w08.full);
        assert.equal(module.parameterProjections.light.bindings[0].parameters[0].value,0);
      }else assert.equal(module.learningResult,null);
    }
    for(const report of calls)assert.equal(report,result.projection.members.find(row=>row.id===report.id));
    return Object.fromEntries(result.moduleViews.map(row=>[row.scope.module_id,row.ruleProjection]));
  }
  test('Graph V3 exact rebind: both named/anonymous orders for node and edge, two modules, actual original Host and W08',()=>{
    const a=inputs(false),b=inputs(true);
    const beforeA=JSON.stringify(a),beforeB=JSON.stringify(b);
    const docA=documentFixture(),docB=documentFixture(),optsA=optionsFixture(),optsB=optionsFixture();
    const first=compose(docA,zone,a,optsA.options),second=compose(docB,zone,b,optsB.options);
    assert.deepEqual(verify(first,docA,optsA.calls,true),verify(second,docB,optsB.calls,true));
    assert.equal(JSON.stringify(a),beforeA);assert.equal(JSON.stringify(b),beforeB);
  });
  test('Graph V3 exact rebind: duplicate anonymous uncertainty remains rejected before DOM, no cross-module inference',()=>{
    for(const reverse of [false,true]){
      for(const id of ['overview','lighting']){
        const a=inputs(reverse),g=a.ruleInputs.find(row=>row.scope.module_id===id);
        g.evidence.push({...g.evidence.find(row=>row.evidence_id===null)});
        const doc=documentFixture(),{options,calls}=optionsFixture();
        assert.throws(()=>compose(doc,zone,a,options),/duplicate uncertainty declaration/);
        assert.equal(doc.created.length,0);assert.equal(calls.length,0);
      }
    }
  });
}
