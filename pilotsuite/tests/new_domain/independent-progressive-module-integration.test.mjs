import test from 'node:test';
import assert from 'node:assert/strict';

/* One independent actual composition/adjunct proof, not another renderer
 * suite. All input records are the existing explicit synthetic fixtures. */
export function registerIndependentProgressiveModuleIntegration({host,compose,app,appendN3,projectHelper,appendHelper,common,w08,w04}){
  class Element {
    constructor(doc,tag){this.ownerDocument=doc;this.nodeType=1;this.tagName=tag.toUpperCase();this.parentNode=null;this.className='';this.children=[];this.attributes=new Map();this.ownText='';}
    set textContent(v){assert.equal(typeof v,'string');for(const n of this.children)n.parentNode=null;this.children=[];this.ownText=v;}
    get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
    setAttribute(k,v){assert.equal(typeof v,'string');assert(!k.startsWith('on'));this.attributes.set(k,v);}
    getAttribute(k){return this.attributes.get(k)??null;}
    append(...nodes){for(const node of nodes){assert.strictEqual(node.ownerDocument,this.ownerDocument);assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
    set innerHTML(_){assert.fail('No markup injection');}
    addEventListener(){assert.fail('No new actions or navigation');}
    querySelector(){assert.fail('No global lookup');}
  }
  const doc=()=>({created:[],createElement(tag){const n=new Element(this,tag);this.created.push(n);return n;}});
  const walk=n=>[n,...n.children.flatMap(walk)],one=rows=>{assert.equal(rows.length,1);return rows[0];};
  const cls=(n,k)=>walk(n).filter(x=>x.className.split(' ').includes(k));
  const attr=(n,k,v)=>walk(n).filter(x=>x.getAttribute(k)===v);
  const direct=(n,k)=>n.children.filter(x=>x.className===k);
  const card=(root,module)=>one(direct(one(direct(root,'ps-module-detail__modules')),'ps-module-detail__module').filter(n=>n.getAttribute('data-module-id')===module));
  const snap=n=>[n.tagName,n.className,n.ownText,Array.from(n.attributes),n.children.map(snap)];
  const visible=(root,node)=>{for(let p=node.parentNode;p&&p!==root;p=p.parentNode)assert.notEqual(p.tagName,'DETAILS','Expected primary evidence/status visible.');};
  function show(document,projection,companions){
    const calls=[];
    const view=compose(document,projection,companions,{stockSnapshotText(report){
      assert.strictEqual(report,projection.members.find(m=>m.id===report.id));calls.push(report);
      return report.numeric===null?String(report.state):String(report.state)+(report.unit?' '+report.unit:'');
    }});
    assert.strictEqual(view.projection,projection);assert.equal(view.element.parentNode,null);return{view,calls};
  }
  function checkNativeDisclosure(root){
    for(const n of cls(root,'ps-module-detail__disclosure')){
      assert.equal(n.tagName,'DETAILS');assert.equal(n.getAttribute('open'),null);
      assert.equal(n.children[0].tagName,'SUMMARY');assert(n.children[0].textContent.trim().length);
      assert.equal(n.children[0].getAttribute('role'),null);assert.equal(n.children[0].getAttribute('tabindex'),null);
      assert(n.children[0].getAttribute('style').includes('min-height:44px'));
    }
    assert.equal(walk(root).filter(n=>['BUTTON','A','INPUT','FORM'].includes(n.tagName)).length,0);
  }
  test('independent exact Composer→App→N3 plus W04 helper on the same progressive module structure',()=>{
    const z=host(structuredClone(common.definition),structuredClone(common.snapshot));assert.deepEqual(z,w08.zone);
    const scope={...w08.moduleScope},rid='fictitious-iqa-design-rule',rev='fictitious-r1';
    const nativeGraph={scope,rules:[{scope,rule_id:rid,rule_revision:rev,label:'Fiktiver <Regeltitel>',
      nodes:[{node_id:'a',kind:'trigger',label:'Fiktiver Start',member_id:null},{node_id:'b',kind:'action',label:'Fiktives Ziel',member_id:null}],
      edges:[{edge_id:'a-b',from_node_id:'a',to_node_id:'b',label:null}]}],
      evidence:[{scope,rule_id:rid,rule_revision:rev,target_kind:'edge',target_id:'a-b',state:'unknown',evidence_id:null,run_id:null,observed_at:null,reason:'Fiktive Beleglücke'}],
      coverage:null,proposals:[]};
    const parameter={scope,module_role:'light',bindings:[{scope,binding_kind:'rule',rule_id:rid,rule_revision:rev,label:'Fiktiver Parameterbezug',
      parameters:[{parameter_id:'delay',label:'Fiktive Dauer',kind:'duration',required:true,unit:'s',value:0}]}]};
    const draft={scope,module_role:'light',changes:[{scope,module_role:'light',binding_kind:'rule',rule_id:rid,rule_revision:rev,parameter_id:'delay',operation:'set',value:15}]};
    const companions={ruleInputs:[nativeGraph],parameterInputs:[parameter],parameterDraftInputs:[draft],learningProjections:[{scope,expectedProposalId:w08.proposalId,result:w08.full}]};
    const before=JSON.stringify([z,companions]);const d=doc(),{view,calls}=show(d,z,companions);
    const m=one(view.moduleViews.filter(x=>x.scope.module_id===scope.module_id)),otherScope={...scope,module_id:'overview'};
    assert.strictEqual(m.ruleProjection,view.ruleProjections[0]);assert.strictEqual(m.parameterProjections.light,view.parameterProjections[0]);
    assert.strictEqual(m.learningResult,w08.full);assert.strictEqual(view.learningProjections[0].result,w08.full);
    assert(!Object.hasOwn(m,'parameterDraftProjections'));assert(!Object.hasOwn(view,'parameterDraftProjections'));
    const lighting=card(view.element,scope.module_id),other=card(view.element,'overview');
    const parameterNode=one(direct(lighting,'ps-module-detail__parameter-projection'));assert.equal(parameterNode.getAttribute('data-parameter-role'),'light');
    assert.equal(one(cls(parameterNode,'ps-module-detail__parameter-value')).textContent,'0');
    visible(view.element,one(cls(parameterNode,'ps-module-detail__draft-after')));
    const draftNode=one(cls(lighting,'ps-module-detail__parameter-draft'));
    assert(draftNode.textContent.includes('15'));
    const ruleNode=one(cls(lighting,'ps-module-detail__rule-references'));
    assert.equal(ruleNode.parentNode.getAttribute('data-detail-kind'),'rule-flow');assert(ruleNode.textContent.includes('Fiktiver <Regeltitel>'));
    const learning=one(direct(lighting,'ps-module-detail__learning'));
    assert.equal(one(attr(learning,'data-detail-kind','learning-evidence')).parentNode,learning);
    const originalLighting=snap(lighting),originalOtherChildren=other.children.slice(),callCount=calls.length;
    const a=app({snapshot_id:z.snapshot_id,zoneViews:[view],templateRequests:[{request_id:'fictional-design-n3',scope:otherScope,module_role:'presence',
      coverage:{scope:otherScope,module_role:'presence',result:{zustand:'belegte Lücke',gruende:['Ausdrücklich fiktiver Fall.']}}}]});
    assert.strictEqual(a.zoneViews[0],view);assert.strictEqual(a.zoneViews[0].moduleViews.find(x=>x.scope.module_id===scope.module_id),m);
    assert.equal(a.templateOffers.entries[0].result.proposal.metadata_only,true);
    assert.equal(appendN3(d,a,view),1);
    const n3=one(direct(other,'ps-module-detail__template-offer'));
    assert.strictEqual(n3.parentNode,other);assert.deepEqual(other.children.slice(0,-1),originalOtherChildren);assert.equal(appendN3(d,a,view),0);
    assert.equal(direct(lighting,'ps-module-detail__template-offer').length,0);assert.deepEqual(snap(lighting),originalLighting);
    assert.equal(calls.length,callCount);assert.equal(JSON.stringify([z,companions]),before);
    const rejected=doc();let rejectCalls=0;
    assert.throws(()=>compose(rejected,z,{ruleInputs:[{...nativeGraph,scope:{...scope,revision:'foreign-rev'}}]},{stockSnapshotText(){rejectCalls++;return 'never';}}),TypeError);
    assert.equal(rejected.created.length,0);assert.equal(rejectCalls,0);checkNativeDisclosure(view.element);
    // Second already supplied W04 context: direct existing parameter marker
    // remains suitable for its original scoped metadata adjunct.
    const f=structuredClone(w04),link=f.fixture_asserted_links.timer_start,zh=host(f.zone_definition,f.native_snapshot),
      dh=doc(),q=show(dh,zh,{ruleInputs:f.ruleInputs,parameterInputs:f.parameterInputs});
    const mod=one(q.view.moduleViews.filter(x=>x.scope.module_id===link.scope.module_id));
    const input={scope:mod.scope,zoneProjection:zh,membershipAliases:f.zone_definition.memberships,
      ruleProjection:mod.ruleProjection,parameterProjection:mod.parameterProjections.presence,
      references:[{rule_id:link.rule_id,rule_revision:link.rule_revision,reference_parameter_id:link.duration_reference_parameter_id,
        helper_id:link.duration_helper_entity_id,helper_kind:'input_number',own_unit:null},
        {rule_id:link.rule_id,rule_revision:link.rule_revision,reference_parameter_id:link.target_reference_parameter_id,
        helper_id:link.timer_entity_id,helper_kind:'timer',own_unit:null}],nativeSnapshot:f.native_snapshot};
    const ahelp=projectHelper(input),c=card(q.view.element,mod.scope.module_id),param=one(direct(c,'ps-module-detail__parameter-projection').filter(n=>n.getAttribute('data-parameter-role')==='presence'));
    const oldChildren=c.children.slice(),oldParam=snap(param),oldCalls=q.calls.length;
    const helper=appendHelper(dh,q.view,mod,ahelp);
    assert(helper);assert.strictEqual(helper.parentNode,c);assert.deepEqual(c.children.slice(0,-1),oldChildren);assert.deepEqual(snap(param),oldParam);
    assert.equal(appendHelper(dh,q.view,mod,ahelp),null);assert.equal(direct(c,'ps-native-helper-meta').length,1);assert.equal(q.calls.length,oldCalls);
    checkNativeDisclosure(q.view.element);
  });
}
