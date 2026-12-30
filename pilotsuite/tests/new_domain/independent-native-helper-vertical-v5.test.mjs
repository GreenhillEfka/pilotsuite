import test from 'node:test';
import assert from 'node:assert/strict';

/* Independent fictional same-card helper integration, unchanged actual W04
 * source fixture and current V4/V5 dependencies, no actual product/HA. */
class El{
  constructor(tagName,ownerDocument){this.tagName=tagName;this.nodeType=1;this.ownerDocument=ownerDocument;
    this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){this.ownText=String(value);this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);assert.strictEqual(node.ownerDocument,this.ownerDocument);
    node.parentNode=this;this.children.push(node);this.ownerDocument.appends.push([this,node]);}}
  setAttribute(name,value){this.attributes.set(name,String(value));}
  getAttribute(name){return this.attributes.get(name)??null;}
}
function doc(){
  const d={created:[],appends:[],createElement(tag){const n=new El(tag,d);d.created.push(n);return n;}};
  return d;
}
const walk=node=>[node,...node.children.flatMap(walk)];
const cls=(node,name)=>walk(node).filter(x=>x.className===name);
const tree=node=>({tag:node.tagName,cls:node.className,text:node.ownText,
  attributes:Array.from(node.attributes.entries()),children:node.children.map(tree)});
const expected=(status,entries)=>({status,entries:entries.map((status,index)=>({index,status}))});

export function registerIndependentHelperPaneV5Tests(v4,v5,prepareAliases,plan,w04){
  const A='binary_sensor.qa_fictive_anchor',TAG='qa_fictive_label';
  const t=w04.fixture_asserted_links.timer_start,NUMBER=t.duration_helper_entity_id,TIMER=t.timer_entity_id;
  const helperModule=t.scope.module_id;
  const ordinaryModule=w04.fixture_asserted_links.lights[0].scope.module_id;
  function base(extra=false){
    const fixture=structuredClone(w04);
    let additional=null;
    if(extra){
      // A wholly separate synthetic module and explicit existing helper
      // descriptor, NOT an additional rule in the original W04 light module.
      const module_id='qa-independent-helper-module',scope={...fixture.scope,module_id};
      const helper_id='input_number.qa_separate_helper',member_id='qa-separate-helper-member',
        rule_id='automation.qa_separate_rule',rule_revision='opaque-qa-independent-rev';
      fixture.zone_definition.module_ids.push(module_id);
      fixture.zone_definition.memberships.push({member_id,entity_id:helper_id,basis:['direct']});
      fixture.native_snapshot.records.push({snapshot_id:fixture.scope.snapshot_id,entity:{entity_id:helper_id,state:'9',
        attributes:{unit_of_measurement:'s',min:2,max:16,step:2}},numeric:9});
      fixture.ruleInputs.push({scope,rules:[{scope,rule_id,rule_revision,label:'Separate fictional configured rule',
        nodes:[],edges:[]}],evidence:[],coverage:null,proposals:[]});
      fixture.parameterInputs.push({scope,module_role:'presence',bindings:[
        {scope,binding_kind:'rule',rule_id,rule_revision,label:'Separate fictional explicit rule',parameters:[
          {parameter_id:'qa-separate-reference',label:'Explicit separate reference',kind:'reference',required:true,value:helper_id}]},
        {scope,binding_kind:'helper',helper_id,label:'Separate fictional helper',parameters:[
          {parameter_id:'qa-separate-configured',label:'Separate explicit configured value',kind:'duration',required:true,unit:'s',value:9}]}
      ]});
      additional={scope,module_role:'presence',references:[
        {rule_id,rule_revision,reference_parameter_id:'qa-separate-reference',helper_id,helper_kind:'input_number',own_unit:'s'}]};
    }
    const records=new Map(fixture.native_snapshot.records.map(r=>[r.entity.entity_id,r]));
    const members=fixture.zone_definition.memberships.map(alias=>{
      const raw=records.get(alias.entity_id);
      const row={id:alias.entity_id,name:'Ordinary fictional member'};
      if(raw){
        row.state=raw.entity.state;
        if(raw.entity.attributes&&Object.hasOwn(raw.entity.attributes,'unit_of_measurement'))row.unit=raw.entity.attributes.unit_of_measurement;
        for(const k of ['numeric','brightnessPct'])if(Object.hasOwn(raw,k))row[k]=raw[k];
      }
      return row;
    });
    const zone={id:A,tag:TAG,name:'Fictional selected zone',presence:null,members};
    const scope={anchor:A,tag:TAG,...fixture.scope};
    const stock_projection={status:'current',zones:[zone],selected:{anchor:A,tag:TAG}};
    const stockInput={stock_projection,scope,member_aliases:fixture.zone_definition.memberships,
      module_ids:fixture.zone_definition.module_ids,assignments:fixture.zone_definition.assignments};
    const nativeSnapshot=structuredClone(fixture.native_snapshot);
    const config=nativeSnapshot.records.find(r=>r.entity.entity_id===NUMBER);
    config.entity.attributes={...config.entity.attributes,min:0,max:300,step:30};
    const request={scope:{...t.scope},module_role:'presence',references:[
      {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.duration_reference_parameter_id,
        helper_id:NUMBER,helper_kind:'input_number',own_unit:'s'},
      {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.target_reference_parameter_id,
        helper_id:TIMER,helper_kind:'timer',own_unit:null}],nativeSnapshot};
    if(additional)additional.nativeSnapshot=structuredClone(nativeSnapshot);
    return {fixture,zone,members,stockInput,companions:{ruleInputs:fixture.ruleInputs,parameterInputs:fixture.parameterInputs},
      request,additional};
  }
  function alias(ctx){
    const rows=ctx.stockInput.member_aliases.map((m,i)=>({id:(i+1).toString(16).padStart(32,'0'),
      entity_id:m.entity_id,labels:[TAG],disabled_by:null,hidden_by:null}));
    const root={id:'a'.repeat(32),entity_id:A,labels:[TAG],disabled_by:null,hidden_by:null};
    const f=ctx.stockInput.scope;
    const out=prepareAliases({stock_projection:ctx.stockInput.stock_projection,stock_snapshot_id:f.snapshot_id,scope:f,
      registry:{snapshot_id:f.snapshot_id,labels:[{label_id:TAG}],entities:[root,...rows]},
      zone_mappings:[{zone_id:f.zone_id,label_id:TAG}],alias_policy:{fallback:null,persisted:rows.map((r,i)=>
        ({registry_id:r.id,member_id:ctx.stockInput.member_aliases[i].member_id}))}});
    assert.equal(out.status,'prepared');
    return out;
  }
  function invoke(ctx,{version=v5,provided=false,requests,devices=false,externalAlias=false}={}){
    const d=doc(),calls=[],plans=[];
    const existing=d.createElement('section'),existingChild=d.createElement('p');
    existingChild.textContent='Previously mounted content not affected';
    existing.append(existingChild);
    const input={companions:ctx.companions,layout:{surface:'settings',slot_id:'hero'},
      ...(externalAlias?{scopeAliasInput:{preparation:alias(ctx),module_ids:ctx.stockInput.module_ids,
        assignments:ctx.stockInput.assignments}}:{stockInput:ctx.stockInput}),
      ...(devices?{deviceContent:{}}:{}),...(provided?{helperMetadata:requests}:{})};
    const options={stockSnapshotText(member){
      assert.ok(ctx.members.includes(member));calls.push(member);return 'Original '+member.id+' '+String(member.state);
    },plan(surface,declarations){plans.push([surface,declarations]);return plan(surface,declarations);}};
    return {d,calls,plans,input,options,existing,existingChild,run(){return version(d,input,options);}};
  }
  function selected(result,invocation,ctx){
    assert.equal(result.status,'assembled');
    assert.equal(invocation.plans.length,1);
    const view=result.appView.zoneViews[0],root=result.assembly.element;
    assert.strictEqual(result.assembly.preview.view,view);
    assert.strictEqual(view.element.parentNode,root);
    assert.equal(root.parentNode,null);
    assert.deepEqual(invocation.existing.children,[invocation.existingChild]);
    assert.strictEqual(invocation.existingChild.parentNode,invocation.existing);
    assert.equal(invocation.existing.parentNode,null);
    assert.equal(invocation.d.created.filter(x=>x.className==='ps-module-detail').length,1);
    assert.equal(cls(view.element,'ps-module-detail__module').length,ctx.stockInput.module_ids.length);
    return view;
  }
  const cards=(view,mid)=>cls(view.element,'ps-module-detail__module').filter(n=>n.getAttribute('data-module-id')===mid);
  function card(view,mid){
    const rows=cards(view,mid);assert.equal(rows.length,1);return rows[0];
  }
  const adjunct=node=>cls(node,'ps-native-helper-meta');
  const helperFields=node=>walk(node).filter(x=>x.getAttribute('data-helper-field')!==null).map(x=>[x.getAttribute('data-helper-field'),x.textContent]);
  function stableDomain(a,b){
    assert.deepEqual(a.projection,b.projection);
    assert.deepEqual(a.ruleProjections,b.ruleProjections);
    assert.deepEqual(a.parameterProjections,b.parameterProjections);
    for(const module of b.moduleViews){
      if(module.ruleProjection)assert.ok(b.ruleProjections.includes(module.ruleProjection));
      for(const p of Object.values(module.parameterProjections))if(p)assert.ok(b.parameterProjections.includes(p));
    }
  }

  test('exact no-option old V4 and V5 normal content tree/shape/reference markers remain unchanged in current manual and alias path',()=>{
    for(const options of [{devices:false,externalAlias:false},{devices:true,externalAlias:true}]){
      const ctx4=base(),ctx5=base();
      const p=invoke(ctx4,{...options,version:v4}),q=invoke(ctx5,options);
      const r4=p.run(),r5=q.run(),a=selected(r4,p,ctx4),b=selected(r5,q,ctx5);
      assert.deepEqual(Object.keys(r4),Object.keys(r5));
      assert.ok(!Object.hasOwn(r5,'helper_metadata_status'));
      assert.deepEqual(tree(r4.assembly.element),tree(r5.assembly.element));
      stableDomain(a,b);
      assert.deepEqual(p.calls.map(c=>c.id),q.calls.map(c=>c.id));
      assert.equal(adjunct(b.element).length,0);
      if(options.devices){
        assert.equal(r5.device_content_status,'included');
        assert.equal(cls(r5.assembly.element,'ps-device-inventory').length,1);
      }
    }
  });

  test('actual same selected W04 original module card includes helper adjunct only, configured 5 separate raw timer idle/3 duration',()=>{
    const ctx=base(),baselineCtx=base(),p=invoke(baselineCtx,{version:v4,devices:true}),before=p.run(),old=selected(before,p,baselineCtx);
    const call=invoke(ctx,{provided:true,requests:[ctx.request],devices:true}),r=call.run(),view=selected(r,call,ctx);
    assert.deepEqual(r.helper_metadata_status,expected('included',['included']));
    stableDomain(old,view);
    assert.equal(r.device_content_status,'included');
    assert.equal(cls(r.assembly.element,'ps-device-inventory').length,1);
    const target=card(view,helperModule),rows=adjunct(target);
    assert.equal(rows.length,1);assert.strictEqual(rows[0].parentNode,target);
    assert.ok(call.d.created.includes(target));
    assert.equal(adjunct(card(view,ordinaryModule)).length,0);
    assert.deepEqual(tree(card(view,ordinaryModule)),tree(card(old,ordinaryModule)));
    assert.equal(adjunct(view.element).length,1);
    const fields=helperFields(rows[0]);
    assert.deepEqual(fields,[['own_unit','s'],['min','0'],['max','300'],['step','30'],
      ['timer_state','idle'],['reported_duration','00:03:00']]);
    assert.ok(!fields.some(([key])=>key==='reported_remaining'));
    const cfg=walk(target).filter(e=>e.getAttribute('data-parameter-id')===t.duration_helper_parameter_id);
    assert.equal(cfg.length,1);
    assert.match(cfg[0].textContent,/Deklarierter Wert5/);
    assert.match(cfg[0].textContent,/Deklarierte Einheitmin/);
    assert.equal(walk(rows[0]).some(e=>e.getAttribute('data-parameter-id')!==null),false);
    assert.ok(view.ruleProjections.every(g=>g.evidence.length===0));
    assert.equal(view.projection.memberships.length,ctx.stockInput.member_aliases.length);
    assert.deepEqual(call.calls.map(c=>c.id),p.calls.map(c=>c.id));
    assert.ok(walk(rows[0]).every(el=>!['a','button','input'].includes(el.tagName)));
  });

  test('two genuinely distinct selected module-card requests can be included while one foreign claim stays held',()=>{
    const ctx=base(true),foreign={...structuredClone(ctx.request),scope:{...ctx.request.scope,zone_id:'qa-foreign-zone'}};
    const call=invoke(ctx,{provided:true,requests:[ctx.additional,foreign,ctx.request],externalAlias:true,devices:true});
    const r=call.run(),view=selected(r,call,ctx);
    assert.deepEqual(r.helper_metadata_status,expected('partial',['included','held','included']));
    assert.equal(adjunct(view.element).length,2);
    assert.equal(adjunct(card(view,ordinaryModule)).length,0);
    const c1=card(view,helperModule),c2=card(view,ctx.additional.scope.module_id);
    assert.equal(adjunct(c1).length,1);assert.equal(adjunct(c2).length,1);
    assert.strictEqual(adjunct(c1)[0].parentNode,c1);assert.strictEqual(adjunct(c2)[0].parentNode,c2);
    assert.deepEqual(helperFields(adjunct(c2)[0]),[['own_unit','s'],['min','2'],['max','16'],['step','2']]);
    assert.equal(walk(c2).filter(e=>e.getAttribute('data-parameter-id')==='qa-separate-configured').length,1);
    assert.equal(view.projection.memberships.length,ctx.members.length);
    assert.equal(cls(r.assembly.element,'ps-device-inventory').length,1);
  });

  test('ambiguity on one actual card, even malformed competing claim, never chooses or appends; distinct eligible card unaffected',()=>{
    for(const malformed of [false,true])for(const reverse of [false,true]){
      const ctx=base(true),duplicate=structuredClone(ctx.request);
      duplicate.module_role=malformed?'unrecognized':'presence';
      if(malformed)duplicate.extra='synthetic invalid request field';
      const claims=reverse?[duplicate,ctx.request,ctx.additional]:[ctx.request,duplicate,ctx.additional];
      const call=invoke(ctx,{provided:true,requests:claims}),r=call.run(),view=selected(r,call,ctx);
      assert.deepEqual(r.helper_metadata_status,expected('partial',['held','held','included']));
      assert.equal(adjunct(card(view,helperModule)).length,0);
      assert.equal(adjunct(card(view,ctx.additional.scope.module_id)).length,1);
      assert.equal(adjunct(view.element).length,1);
    }
  });

  test('scope/type/missing graph/parameter/ref/native input negatives keep the original pane, no helper-card duplication',()=>{
    const changes=[
      r=>r.scope.zone_id='foreign-zone',r=>r.scope.revision=7,r=>r.scope.snapshot_id='foreign-snapshot',
      r=>r.scope.module_id='not-a-module',r=>r.scope.extra='unknown-scope-field',
      r=>r.module_role='light',r=>r.module_role='not-a-role',
      r=>{delete r.nativeSnapshot;},r=>r.nativeSnapshot=null,
      r=>r.nativeSnapshot.snapshot_id='foreign-native-snapshot',
      r=>r.references[0].helper_id='input_number.foreign',
      r=>r.references[0].rule_revision='foreign-rule-revision',
      r=>r.references=[],
      r=>{r.nativeSnapshot.records=[];},
      r=>{const a=r.nativeSnapshot.records.filter(x=>[NUMBER,TIMER].includes(x.entity.entity_id));r.nativeSnapshot.records.push(...structuredClone(a));}
    ];
    let n=0;
    for(const edit of changes){
      const ctx=base();edit(ctx.request);
      const call=invoke(ctx,{provided:true,requests:[ctx.request]}),r=call.run(),view=selected(r,call,ctx);
      assert.deepEqual(r.helper_metadata_status,expected('held',['held']));assert.equal(adjunct(view.element).length,0);n++;
    }
    const noGraph=base();noGraph.companions.ruleInputs=noGraph.companions.ruleInputs.filter(g=>g.scope.module_id!==helperModule);
    const g=invoke(noGraph,{provided:true,requests:[noGraph.request]}),gr=g.run();
    assert.deepEqual(gr.helper_metadata_status,expected('held',['held']));assert.equal(adjunct(selected(gr,g,noGraph).element).length,0);
    const noParam=base();noParam.companions.parameterInputs=noParam.companions.parameterInputs.filter(p=>p.scope.module_id!==helperModule);
    const p=invoke(noParam,{provided:true,requests:[noParam.request]}),pr=p.run();
    assert.deepEqual(pr.helper_metadata_status,expected('held',['held']));assert.equal(adjunct(selected(pr,p,noParam).element).length,0);
    assert.equal(n,15);
    console.log('17 independent actual held helper scope / native / existing projection cases');
  });

  test('plain empty/malformed/sparse request and whole prework hold never fabricate helper content',()=>{
    for(const [requests,status] of [[[],'empty'],[null,'held'],[{},'held'],[new Array(1),'held']]){
      const ctx=base(),call=invoke(ctx,{provided:true,requests}),r=call.run(),view=selected(r,call,ctx);
      assert.deepEqual(r.helper_metadata_status,{status,entries:[]});assert.equal(adjunct(view.element).length,0);
    }
    const ctx=base();ctx.stockInput.stock_projection.selected=null;
    const call=invoke(ctx,{provided:true,requests:[ctx.request]}),before=call.d.created.length,r=call.run();
    assert.equal(r.status,'hold');assert.equal(r.helper_metadata_status,null);
    assert.equal(r.appView,null);assert.equal(r.assembly,null);
    assert.equal(call.d.created.length,before);assert.equal(call.calls.length,0);assert.equal(call.plans.length,0);
  });

  test('one unbound linked native report cannot borrow attributes while the other explicit raw helper still contributes',()=>{
    const ctx=base(),config=ctx.request.nativeSnapshot.records.find(r=>r.entity.entity_id===NUMBER);
    config.entity.state='99';config.numeric=99; // conflict with actual selected canonical W02 report
    const call=invoke(ctx,{provided:true,requests:[ctx.request]}),r=call.run(),view=selected(r,call,ctx);
    // Status marks successful adjunct inclusion, not completeness of both helpers.
    assert.deepEqual(r.helper_metadata_status,expected('included',['included']));
    const section=adjunct(card(view,helperModule));
    assert.equal(section.length,1);
    assert.deepEqual(helperFields(section[0]),[['timer_state','idle'],['reported_duration','00:03:00']]);
    assert.ok(!walk(section[0]).some(el=>el.getAttribute('data-helper-id')===NUMBER));
    const cfg=walk(card(view,helperModule)).filter(e=>e.getAttribute('data-parameter-id')===t.duration_helper_parameter_id);
    assert.equal(cfg.length,1);assert.match(cfg[0].textContent,/Deklarierter Wert5/);
  });
}
