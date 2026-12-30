import test from 'node:test';
import assert from 'node:assert/strict';

/* Same small injected detached-DOM fixture boundary as the existing composer.
 * All domain components are the actual independently reviewed source imports;
 * neither a zone projection nor a module/graph/learning result is mocked. */
class Element {
  constructor(tagName){this.tagName=tagName;this.className='';this.parentNode=null;
    this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){this.ownText=String(value);this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  setAttribute(name,value){this.attributes.set(name,String(value));}
  getAttribute(name){return this.attributes.has(name)?this.attributes.get(name):null;}
}
function documentFixture(){
  const created=[];
  return {created,createElement(tagName){const row=new Element(tagName);created.push(row);return row;}};
}

export function registerAppReadViewTests(composeZoneModuleView,composeAppReadView,computedW08,
  composeAppReadViewV1,composeProjectedZoneModuleView,projectZoneRoleReferences){
  const SNAP='snapshot-17', A='zone-reading-room', B='zone-other-room';
  const P='binary_sensor.presence_group', M='binary_sensor.motion', L='light.reading',
    X='sensor.reading_lux', AUX='sensor.other_lux';
  const RULE='existing-reading-rule';
  function inputFixture(zone_id=A,revision=7,options={}){
    const snapshot_id=options.snapshot_id||SNAP;
    const AZone=zone_id===A;
    const presence=AZone?P:'binary_sensor.other_presence_group';
    const motion=AZone?M:'binary_sensor.other_motion';
    const aux=AZone?AUX:'sensor.other_room_lux';
    const scope=module_id=>({zone_id,revision,snapshot_id,module_id});
    const moduleScope=module_id=>({zone_id,revision,module_id});
    const assignment=(module_id,role,reference_id,member_ids,report_member_id)=>
      ({...moduleScope(module_id),role,reference_id,member_ids,report_member_id});
    const zoneSnapshot={zone_id,revision,snapshot_id,
      memberships:[
        {id:X,basis:['effective','direct']},{id:presence,basis:['direct']},
        {id:L,basis:AZone?[]:['direct']},{id:motion,basis:['effective']},{id:aux,basis:['direct']}
      ],
      members:[
        {id:X,snapshot_id,state:'0.00',numeric:0,unit:'lx',source_id:'source-fixture',reported_at:'2030-01-01T10:00:00Z'},
        {id:presence,snapshot_id,state:AZone?'off':'on'},
        {id:motion,snapshot_id,state:'on'},
        {id:L,snapshot_id,state:options.lightState||'on',brightnessPct:options.lightState==='off'?0:25},
        {id:aux,snapshot_id,state:'42',numeric:42,unit:'lx'}
      ],
      modules:[moduleScope('overview'),moduleScope('lighting')],
      assignments:[
        assignment(null,'presence','main-presence',[motion],presence),
        assignment('lighting','light','reading-light',[L],L),
        assignment('overview','light','reading-light',[L],L),
        assignment('lighting','lux','selected-lux',[X],X)
      ]};
    const rule_revision=options.rule_revision??2, lighting=scope('lighting');
    const graph={scope:lighting,rules:[{
      scope:lighting,rule_id:RULE,rule_revision,label:'Bestehende Leselicht-Regel',
      nodes:[
        {node_id:'configured-trigger',kind:'trigger',label:'Belegte Meldereferenz',member_id:presence},
        {node_id:'configured-condition',kind:'condition',label:'Weiterer Zonenbezug',member_id:'binary_sensor.other_zone_signal'},
        {node_id:'configured-action',kind:'action',label:'Deklariertes Lichtziel',member_id:L}
      ],
      edges:[
        {edge_id:'explicit-entry',from_node_id:'configured-trigger',to_node_id:'configured-condition',label:null},
        {edge_id:'explicit-output',from_node_id:'configured-condition',to_node_id:'configured-action',label:'Deklarierte Kante'}
      ]
    }],evidence:[
      {scope:lighting,rule_id:RULE,rule_revision,target_kind:'edge',target_id:'explicit-output',
       state:'active_evidenced',evidence_id:'explicit-current-evidence',run_id:'explicit-run',
       observed_at:'2030-01-01T10:00:00Z',reason:null},
      {scope:lighting,rule_id:RULE,rule_revision,target_kind:'node',target_id:'configured-trigger',
       state:'historical_observed',evidence_id:'explicit-prior-evidence',run_id:'explicit-prior-run',
       observed_at:'2029-12-31T10:00:00Z',reason:null}
    ],coverage:options.noCoverage?null:{scope:lighting,zustand:options.coverage|| (AZone?'unklar':'belegte Lücke'),
      gruende:['Getrennt gelieferte Feststellung.']},proposals:[]};
    const parameters=[
      {scope:lighting,module_role:'lux',bindings:[
        {scope:lighting,binding_kind:'helper',helper_id:'existing-light-level-helper',
         helper_revision:options.helper_revision??'helper-v2',label:'Bestehender Schwellenwert-Helfer',parameters:[
          {parameter_id:'threshold',label:'Deklarierter Schwellenwert',kind:'illuminance',required:true,unit:'lx',value:0}
         ]}]},
      {scope:lighting,module_role:'light',bindings:[
        {scope:lighting,binding_kind:'rule',rule_id:RULE,rule_revision,label:'Parameter der vorhandenen Leselicht-Regel',parameters:[
          {parameter_id:'delay',label:'Deklarierter Nachlaufwert',kind:'duration',required:true,unit:'s',value:0},
          {parameter_id:'enabled',label:'Deklariertes boolesches Feld',kind:'boolean',required:false,value:false}
         ]}]}
    ];
    const result={zoneSnapshot};
    if(!options.noGraph)result.ruleInputs=[graph];
    if(!options.noParameters)result.parameterInputs=parameters;
    if(options.learning){
      assert.equal(zone_id,A); assert.equal(revision,7);assert.equal(snapshot_id,SNAP);
      result.learningProjections=[
        {scope:scope('overview'),expectedProposalId:null,result:computedW08.alternate},
        {scope:computedW08.moduleScope,expectedProposalId:computedW08.proposalId,result:computedW08.full}
      ];
    }
    return result;
  }
  function compose(input){
    const doc=documentFixture(),calls=[];
    const view=composeZoneModuleView(doc,input,{stockSnapshotText(member){
      calls.push(member);
      return member.numeric===null?'Meldung '+member.state:String(member.numeric)+' '+member.unit;
    }});
    return {view,doc,calls};
  }
  function pair(aOpts={learning:true},bOpts={}){
    return [compose(inputFixture(A,7,aOpts)),compose(inputFixture(B,'other-definition-v1',bOpts))];
  }
  function mod(view,id='lighting'){return view.moduleViews.find(m=>m.scope.module_id===id);}
  function envelope(p){return {snapshot_id:SNAP,zoneViews:p.map(x=>x.view)};}
  function houseMember(app,id){return app.houseState.members.find(m=>m.id===id);}
  function reject(input,pattern){assert.throws(()=>composeAppReadView(input),{name:'TypeError',message:pattern});}
  const START=1800000000000000;
  function historyRequest(view,options={}){
    const scope=mod(view,options.module_id||'lighting').scope;
    const context={scope,member_id:X,reference_id:'selected-lux',
      source_id:'explicit-recorder-example',unit:'lx',time_basis:'unix_epoch_us'};
    return {request_id:options.request_id||'history-lux-1',context,
      window:{start_us:START,end_us:START+20},
      coverage:[
        {context,start_us:START,end_us:START+10,status:'covered'},
        {context,start_us:START+10,end_us:START+20,status:'unknown'}
      ],
      samples:[
        {context,sample_id:'actual-first',timestamp_us:START,status:'recorded',value:0,unit:'lx'},
        {context,sample_id:'actual-second',timestamp_us:START+10,status:'recorded',value:2,unit:'lx'},
        {context,sample_id:'actual-gap',timestamp_us:START+15,status:'unknown',value:null,unit:null},
        {context,sample_id:'actual-last',timestamp_us:START+20,status:'recorded',value:4,unit:'lx'}
      ],
      carry_in:{context,sample_id:'prior-point',timestamp_us:START-1,status:'recorded',value:9,unit:'lx'}};
  }
  function templateRequest(view,module_id,role,state,request_id){
    const scope=mod(view,module_id).scope;
    return {request_id,scope,module_role:role,
      coverage:state===null?null:{scope,module_role:role,result:{zustand:state,gruende:['Ausdrücklich gelieferter Rollenbefund.']}}};
  }
  function auditElement(p){
    return p.map(({view,doc,calls})=>({element:view.element,created:doc.created.length,
      calls:calls.length,text:view.element.textContent,parent:view.element.parentNode}));
  }
  function stillDetached(p,before){
    for(let i=0;i<p.length;i++){
      assert.strictEqual(p[i].view.element,before[i].element);
      assert.equal(p[i].doc.created.length,before[i].created);
      assert.equal(p[i].calls.length,before[i].calls);
      assert.equal(p[i].view.element.textContent,before[i].text);
      assert.strictEqual(p[i].view.element.parentNode,before[i].parent);
      assert.equal(before[i].parent,null);
    }
  }

  test('actual composed zone views, graph, parameters and original computed W08 stay identical across one app overview',()=>{
    const p=pair(),[a,b]=p.map(x=>x.view),before=auditElement(p),learningBefore=JSON.stringify(computedW08);
    assert.deepEqual(a.projection,computedW08.zone);
    assert.strictEqual(mod(a).learningResult,computedW08.full);
    assert.strictEqual(mod(a,'overview').learningResult,computedW08.alternate);
    const declared=envelope(p),out=composeAppReadView(declared);
    assert.equal(out.schema,'pilotsuite.passive-app-view/2');
    assert.equal(out.snapshot_id,SNAP);
    assert.notStrictEqual(out.zoneViews,declared.zoneViews);
    assert.strictEqual(out.zoneViews[0],a);
    assert.strictEqual(out.zoneViews[1],b);
    assert.strictEqual(out.zoneViews[0].projection,a.projection);
    assert.strictEqual(mod(out.zoneViews[0]).ruleProjection,mod(a).ruleProjection);
    assert.strictEqual(mod(out.zoneViews[0]).parameterProjections.light,mod(a).parameterProjections.light);
    assert.strictEqual(mod(out.zoneViews[0]).learningResult,computedW08.full);
    assert.strictEqual(mod(out.zoneViews[1]).learningResult,null);
    assert.equal(out.houseState.zones.length,2);
    assert.equal(out.houseState.snapshot_id,SNAP);
    const lux=houseMember(out,X),light=houseMember(out,L);
    assert.equal(lux.report.status,'consistent_supplied');
    assert.equal(lux.report.value.numeric,0);
    assert.equal(light.memberships.length,2);
    assert.equal(out.houseState.members.filter(m=>m.id===L).length,1);
    assert.deepEqual(light.memberships.map(x=>x.zone_id),[B,A]);
    assert.deepEqual(out.historyProjections,{status:'not_provided',entries:[]});
    assert.deepEqual(out.templateOffers,{status:'not_provided',entries:[]});
    assert.deepEqual(out.styxContext,{status:'not_selected',scope:null,result:null});
    assert.deepEqual(out.nativeInventories,{status:'not_provided',entries:[]});
    assert.equal(JSON.stringify(computedW08),learningBefore);
    stillDetached(p,before);
  });
  test('one app invokes actual history, independently declared role template and selected Styx without rewriting graph/learning',()=>{
    const p=pair(),[a,b]=p.map(x=>x.view),before=auditElement(p);
    const h=historyRequest(a);
    const conflict=templateRequest(a,'lighting','light','belegte Lücke','template-conflict');
    const noGraph=templateRequest(a,'overview','light','belegte Lücke','template-explicit-gap');
    const agrees=templateRequest(b,'lighting','light','belegte Lücke','template-agrees');
    const out=composeAppReadView({...envelope(p),historyRequests:[h],templateRequests:[conflict,noGraph,agrees],
      styxSelection:{scope:mod(a).scope}});
    assert.equal(out.historyProjections.status,'provided');
    const hv=out.historyProjections.entries[0];
    assert.strictEqual(hv.scope,mod(a).scope);
    assert.equal(hv.request_id,'history-lux-1');
    assert.equal(hv.result.schema,'pilotsuite.passive-measurement-history/1');
    assert.equal(hv.result.context.member_id,X);
    assert.deepEqual(hv.result.points.map(p=>p.value),[0,2,4]);
    assert.deepEqual(hv.result.segments.map(s=>s.point_indices),[[0,1],[2]]);
    assert.equal(hv.result.gaps.length,1);
    assert.equal(hv.result.last_recorded_point.value,4);
    assert.equal(hv.result.current_report.report.numeric,0);
    assert.equal(hv.result.carry_in.value,9);
    assert.equal(out.templateOffers.entries.length,3);
    const [tc,to,ta]=out.templateOffers.entries;
    assert.equal(tc.status,'coverage_conflict');assert.equal(tc.result,null);
    assert.strictEqual(tc.declaredCoverage,conflict.coverage);
    assert.strictEqual(tc.moduleRuleCoverage,mod(a).ruleProjection.coverage);
    assert.equal(tc.moduleRuleCoverage.zustand,'unklar');
    assert.equal(tc.declaredCoverage.result.zustand,'belegte Lücke');
    assert.equal(to.status,'projected');assert.equal(to.result.proposal.template_id,'presence-driven-light');
    assert.equal(to.moduleRuleCoverage,null);
    assert.deepEqual(to.result.proposal.optional_references,[]);
    assert.equal(ta.status,'projected');assert.strictEqual(ta.declaredCoverage,agrees.coverage);
    assert.strictEqual(ta.moduleRuleCoverage,mod(b).ruleProjection.coverage);
    assert.equal(ta.result.proposal.optional_references[0].reference_id,'selected-lux');
    assert.equal(ta.result.proposal.metadata_only,true);
    assert.equal(ta.result.proposal.user_review_required,true);
    assert.equal(mod(a,'overview').ruleProjection,null); // offer not a created existing graph
    const st=out.styxContext;
    assert.equal(st.status,'projected');assert.strictEqual(st.scope,mod(a).scope);
    assert.deepEqual(st.result.scope,mod(a).scope);
    assert.equal(st.result.rule_flow.rules[0].rule_id,RULE);
    assert.equal(st.result.rule_flow.rules[0].edges[1].current,'active_evidenced');
    assert.equal(st.result.rule_flow.rules[0].edges[0].current,'unknown');
    assert.equal(st.result.learning.proposal.proposal_id,computedW08.proposalId);
    assert.equal(st.result.learning.later.status,computedW08.full.later.status);
    assert.equal(st.result.learning.feedback.choice,computedW08.full.feedback.choice);
    assert.strictEqual(mod(out.zoneViews[0]).learningResult,computedW08.full);
    stillDetached(p,before);
  });
  test('omitted and explicit empty or unknown requests do not create an offer, history or selected module',()=>{
    const p=pair(),[a]=p.map(x=>x.view);
    let out=composeAppReadView({...envelope(p),historyRequests:[],templateRequests:[],styxSelection:null});
    assert.deepEqual(out.historyProjections,{status:'empty',entries:[]});
    assert.deepEqual(out.templateOffers,{status:'empty',entries:[]});
    assert.deepEqual(out.styxContext,{status:'not_selected',scope:null,result:null});
    const unknown=templateRequest(a,'overview','presence',null,'template-unknown');
    const unclear=templateRequest(a,'lighting','light','unklar','template-unclear');
    out=composeAppReadView({...envelope(p),historyRequests:null,templateRequests:[unknown,unclear]});
    assert.equal(out.templateOffers.entries[0].status,'coverage_not_provided');
    assert.equal(out.templateOffers.entries[0].result,null);
    assert.equal(out.templateOffers.entries[1].result.reason,'COVERAGE_UNCLEAR');
    assert.equal(out.templateOffers.entries[1].result.proposal,null);
    assert.equal(out.historyProjections.status,'not_provided');
    assert.equal(mod(a,'overview').ruleProjection,null);
    const empty=composeAppReadView({snapshot_id:SNAP,zoneViews:[]});
    assert.deepEqual(empty.zoneViews,[]);assert.deepEqual(empty.houseState.zones,[]);
    assert.deepEqual(empty.styxContext,{status:'not_selected',scope:null,result:null});
  });
  test('explicit selected different zone/module remains separate, no default learning or rule substitution',()=>{
    const p=pair(),[,b]=p.map(x=>x.view);
    const out=composeAppReadView({...envelope(p),styxSelection:{scope:mod(b,'overview').scope}});
    assert.strictEqual(out.styxContext.scope,mod(b,'overview').scope);
    assert.equal(out.styxContext.status,'projected');
    assert.equal(out.styxContext.result.rule_flow,null);
    assert.equal(out.styxContext.result.learning,null);
    assert.equal(out.styxContext.result.scope.zone_id,B);
    assert.equal(out.styxContext.result.scope.module_id,'overview');
  });
  test('same native rule across zones different typed revisions or parameter-only binding reject; existing detached DOM not mounted',()=>{
    for(const options of [{rule_revision:3},{rule_revision:'2'},{rule_revision:3,noGraph:true},{rule_revision:'2',noGraph:true}]){
      const p=pair({learning:true},options),before=auditElement(p);
      reject(envelope(p),/conflicting declared native rule revision across zone views/);
      stillDetached(p,before);
    }
    const p=pair({noGraph:true,learning:true},{rule_revision:3}),before=auditElement(p);
    reject(envelope(p),/conflicting declared native rule revision across zone views/);
    stillDetached(p,before);
    // Different helper revisions are not native rule IDs and do not trigger this rule audit.
    const agree=pair({learning:true,helper_revision:'h1'},{helper_revision:'h2'});
    assert.equal(composeAppReadView(envelope(agree)).zoneViews.length,2);
  });
  test('within-zone distinct module rule revisions keep existing composer behavior; conflicting cross-zone pair is rejected',()=>{
    const input=inputFixture(A,7,{learning:true});
    const overview={zone_id:A,revision:7,snapshot_id:SNAP,module_id:'overview'};
    const graph=structuredClone(input.ruleInputs[0]);
    graph.scope=overview;
    for(const r of graph.rules){r.scope=overview;r.rule_revision=3;}
    for(const e of graph.evidence){e.scope=overview;e.rule_revision=3;}
    graph.coverage.scope=overview;
    input.ruleInputs.push(graph);
    const a=compose(input);
    assert.equal(mod(a.view,'lighting').ruleProjection.rules[0].rule_revision,2);
    assert.equal(mod(a.view,'overview').ruleProjection.rules[0].rule_revision,3);
    const one=composeAppReadView(envelope([a]));
    assert.strictEqual(one.zoneViews[0],a.view);
    const b=compose(inputFixture(B,'other-definition-v1'));
    reject(envelope([a,b]),/conflicting declared native rule revision across zone views/);
  });
  test('mixed observation snapshot or duplicate native zone identity rejected at common app boundary',()=>{
    let p=pair();reject({...envelope(p),zoneViews:[p[0].view,p[0].view]},/duplicate identity/);
    p=[compose(inputFixture(A,7,{learning:true})),
      compose(inputFixture(B,'other-definition-v1',{snapshot_id:'different-snapshot'}))];
    reject(envelope(p),/mixed zone snapshot/);
    p=pair();reject({...envelope(p),snapshot_id:' other '},/expected existing exact identifier/);
  });
  test('actual same member conflict stays neutral in House while original zone scoped role observations preserved',()=>{
    const p=pair({learning:true},{lightState:'off'}),[a,b]=p.map(x=>x.view);
    const out=composeAppReadView(envelope(p));
    assert.strictEqual(out.zoneViews[0],a);assert.strictEqual(out.zoneViews[1],b);
    const global=houseMember(out,L);
    assert.equal(global.report.status,'conflicting_reports');assert.equal(global.report.value,null);
    assert.equal(a.projection.members.find(m=>m.id===L).state,'on');
    assert.equal(b.projection.members.find(m=>m.id===L).state,'off');
    for(const zone of out.houseState.zones)assert.equal(zone.modules.find(m=>m.module_id==='lighting').roles.light.status,'known');
  });
  test('foreign/copy/duplicate module graph, parameter, or learning refs reject rather than rebuild',()=>{
    const p=pair(),[a,b]=p.map(x=>x.view);
    function replaced(view){return {...envelope(p),zoneViews:[view,b]};}
    reject(replaced({...a,moduleViews:[...a.moduleViews,a.moduleViews[0]]}),/duplicate identity/);
    reject(replaced({...a,moduleViews:a.moduleViews.slice(0,1)}),/do not match projected zone modules/);
    reject(replaced({...a,ruleProjections:[structuredClone(a.ruleProjections[0])]}),/exactly the existing module view references/);
    reject(replaced({...a,parameterProjections:[...a.parameterProjections,a.parameterProjections[0]]}),/exactly the existing module view references/);
    reject(replaced({...a,learningProjections:[]}),/not in the original composed view/);
    const wrongW08={...a.learningProjections[0],result:structuredClone(a.learningProjections[0].result)};
    reject(replaced({...a,learningProjections:[wrongW08,...a.learningProjections.slice(1)]}),/differs from existing attachment object/);
    const changed={...mod(a),scope:{...mod(a).scope,revision:'7'}};
    reject(replaced({...a,moduleViews:[changed,mod(a,'overview')]}),/foreign composed module scope/);
    const foreignRule={...mod(a),ruleProjection:{...mod(a).ruleProjection,scope:mod(b).scope}};
    reject(replaced({...a,moduleViews:[foreignRule,mod(a,'overview')]}),/scope differs from owned module view/);
    const foreignParam={...mod(a),parameterProjections:{...mod(a).parameterProjections,
      light:mod(b).parameterProjections.light}};
    reject(replaced({...a,moduleViews:[foreignParam,mod(a,'overview')]}),/scope differs from owned module view/);
    reject(replaced({...a,element:null}),/missing composed detached element/);
  });
  test('duplicate or foreign explicit history scope/request identity denied, same shared member separately requested in two owned zones allowed',()=>{
    const p=pair(),[a,b]=p.map(x=>x.view),base=envelope(p);
    const h=historyRequest(a);
    reject({...base,historyRequests:[h,{...h,request_id:'other-id'}]},/duplicate explicit app request identity or scope/);
    reject({...base,historyRequests:[h,historyRequest(b)]},/duplicate explicit app request identity or scope/);
    const wrong=structuredClone(h);wrong.context.scope.zone_id='foreign-zone';
    reject({...base,historyRequests:[wrong]},/undeclared app zone/);
    const wrongModule=structuredClone(h);wrongModule.context.scope.module_id='not-module';
    reject({...base,historyRequests:[wrongModule]},/undeclared app module/);
    const wrongSnapshot=structuredClone(h);wrongSnapshot.context.scope.snapshot_id='foreign';
    reject({...base,historyRequests:[wrongSnapshot]},/scope differs from owned module/);
    const wrongMember=structuredClone(h);wrongMember.context.member_id='foreign-member';
    // Scope belongs to actual module; exact history component rejects this member.
    reject({...base,historyRequests:[wrongMember]},/outside declared zone membership/);
    reject({...base,historyRequests:[{...h,zone:b.projection}]},/unexpected or missing composition fields/);
    const good=composeAppReadView({...base,historyRequests:[h,historyRequest(b,{request_id:'history-lux-other'})]});
    assert.equal(good.historyProjections.entries.length,2);
    assert.strictEqual(good.historyProjections.entries[0].scope,mod(a).scope);
    assert.strictEqual(good.historyProjections.entries[1].scope,mod(b).scope);
    assert.equal(good.houseState.members.filter(m=>m.id===X).length,1);
  });
  test('template cross-scope or role, duplicates, and selected foreign Styx scope reject',()=>{
    const p=pair(),[a,b]=p.map(x=>x.view),base=envelope(p);
    const t=templateRequest(a,'overview','light','belegte Lücke','template-A');
    reject({...base,templateRequests:[t,{...t,request_id:'t-diff'}]},/duplicate explicit app request identity or scope/);
    reject({...base,templateRequests:[t,templateRequest(b,'overview','light','belegte Lücke',t.request_id)]},/duplicate explicit app request identity or scope/);
    reject({...base,templateRequests:[{...t,coverage:{...t.coverage,scope:mod(b,'overview').scope}}]},/scope differs from owned module/);
    reject({...base,templateRequests:[{...t,coverage:{...t.coverage,module_role:'lux'}}]},/foreign template coverage role/);
    reject({...base,templateRequests:[{...t,scope:{...t.scope,zone_id:'foreign-zone'}}]},/undeclared app zone/);
    reject({...base,styxSelection:{scope:{...mod(a).scope,revision:'7'}}},/scope differs from owned module/);
    reject({...base,styxSelection:{scope:{...mod(a).scope,module_id:'not-module'}}},/undeclared app module/);
    reject({...base,styxSelection:{scope:mod(a).scope,projection:b.projection}},/unexpected or missing composition fields/);
  });
  test('array and view wrappers are frozen without mutating original composed DOM or caller-owned coverage/learning records',()=>{
    const p=pair(),[a]=p.map(x=>x.view),t=templateRequest(a,'overview','light','belegte Lücke','t');
    const x={...envelope(p),templateRequests:[t]},before=auditElement(p);
    const coverageBefore=JSON.stringify(t.coverage),wasFrozen=Object.isFrozen(t.coverage);
    const learnerFrozen=Object.isFrozen(computedW08.full);
    const out=composeAppReadView(x);
    assert.ok(Object.isFrozen(out));assert.ok(Object.isFrozen(out.zoneViews));
    assert.ok(Object.isFrozen(out.templateOffers));assert.ok(Object.isFrozen(out.templateOffers.entries));
    assert.equal(Object.isFrozen(t.coverage),wasFrozen);assert.equal(JSON.stringify(t.coverage),coverageBefore);
    assert.equal(Object.isFrozen(computedW08.full),learnerFrozen);
    assert.strictEqual(out.zoneViews[0].element,a.element);
    assert.strictEqual(out.templateOffers.entries[0].declaredCoverage,t.coverage);
    stillDetached(p,before);
  });
  function composeProjected(input){
    const doc=documentFixture(),calls=[];
    const {zoneSnapshot,...companions}=input;
    const projection=projectZoneRoleReferences(zoneSnapshot);
    const view=composeProjectedZoneModuleView(doc,projection,companions,{
      stockSnapshotText(member){
        calls.push(member);
        return member.numeric===null?'Meldung '+member.state:String(member.numeric)+' '+member.unit;
      }
    });
    assert.strictEqual(view.projection,projection); // actual V4 projected-input seam
    return {view,doc,calls};
  }
  function projectedPair(){
    return [composeProjected(inputFixture(A,7,{learning:true})),
      composeProjected(inputFixture(B,'other-definition-v1'))];
  }
  function nativeZoneScope(view){
    const {zone_id,revision,snapshot_id}=view.projection;
    return {zone_id,revision,snapshot_id};
  }
  function records(){
    return [
      {snapshot_id:SNAP,kind:'scene',native_id:'scene.shared-fixture',native_revision:null,
       label:'Gemeinsame Leseszene',aliases:['Früherer Anzeigename'],reported_state:'2030-01-03T03:04:05Z',
       original_target:'oid:scene-shared',last_activation_at:null},
      {snapshot_id:SNAP,kind:'scene',native_id:'scene.only-a-fixture',native_revision:4,
       label:'Lokale Szene A',aliases:[],reported_state:'unknown',original_target:null,
       last_activation_at:'2029-12-31T23:59:59Z'},
      {snapshot_id:SNAP,kind:'automation',native_id:RULE,native_revision:2,
       label:'Bestehende Leselicht-Regel',aliases:['Früherer Regelname'],reported_state:'off',
       original_target:'oid:automation-reading',enabled:false},
      {snapshot_id:SNAP,kind:'automation',native_id:'automation.unassigned-fixture',native_revision:null,
       label:'Nicht zugeordnet',aliases:[],reported_state:'on',original_target:null,enabled:true}
    ];
  }
  function inventoryRequest(view,other,request_id){
    const z=nativeZoneScope(view),o=nativeZoneScope(other);
    const assoc=(scope,kind,native_id)=>({scope,kind,native_id});
    return {request_id,scope:z,records:records(),
      associations:[
        assoc(z,'scene','scene.shared-fixture'),
        assoc(o,'scene','scene.shared-fixture'),
        assoc(z,'automation',RULE),assoc(o,'automation',RULE),
        assoc(z.zone_id===A?z:o,'scene','scene.only-a-fixture'),
        assoc(z.zone_id===B?z:o,'scene','scene.missing-b-fixture')
      ],
      rule_links:[{scope:mod(view).scope,native_id:RULE,native_revision:2}]};
  }
  function nativeEntry(out,zone_id){
    return out.nativeInventories.entries.find(x=>x.scope.zone_id===zone_id);
  }
  function nativeRow(rows,id){return rows.find(r=>r.native.native_id===id);}
  function withoutAddition(app){
    const {schema,nativeInventories,...existing}=app;
    return existing;
  }

  test('V2 additive result equals immutable V1 logic on same corrected actual projected ComposerV4 outputs aside from schema and new field',()=>{
    const p=projectedPair(),[a,b]=p.map(x=>x.view),before=auditElement(p);
    const h=historyRequest(a),t=templateRequest(b,'lighting','light','belegte Lücke','template-b');
    const base={...envelope(p),historyRequests:[h],templateRequests:[t],styxSelection:{scope:mod(a).scope}};
    const v1=composeAppReadViewV1(base),v2=composeAppReadView(base);
    assert.equal(v1.schema,'pilotsuite.passive-app-view/1');
    assert.equal(v2.schema,'pilotsuite.passive-app-view/2');
    assert.deepEqual(v2.nativeInventories,{status:'not_provided',entries:[]});
    assert.deepEqual(withoutAddition(v2),withoutAddition(v1));
    for(let i=0;i<2;i++)assert.strictEqual(v2.zoneViews[i],v1.zoneViews[i]);
    const added=composeAppReadView({...base,nativeInventoryRequests:[
      inventoryRequest(a,b,'native-a'),inventoryRequest(b,a,'native-b')
    ]});
    assert.deepEqual(withoutAddition(added),withoutAddition(v1));
    assert.strictEqual(added.zoneViews[0],a);
    assert.strictEqual(mod(added.zoneViews[0]).learningResult,computedW08.full);
    assert.equal(added.nativeInventories.status,'provided');
    stillDetached(p,before);
  });
  test('actual native inventory independently applied per owned zone, original graph routed without caller copy, same shared scene metadata preserved',()=>{
    const p=projectedPair(),[a,b]=p.map(x=>x.view),before=auditElement(p);
    const ai=inventoryRequest(a,b,'native-a'),bi=inventoryRequest(b,a,'native-b');
    const out=composeAppReadView({...envelope(p),nativeInventoryRequests:[ai,bi]});
    const ea=nativeEntry(out,A),eb=nativeEntry(out,B);
    assert.equal(ea.request_id,'native-a');assert.equal(eb.request_id,'native-b');
    assert.equal(ea.result.schema,'pilotsuite.passive-zone-native-inventory/1');
    assert.deepEqual(ea.result.scope,nativeZoneScope(a));assert.deepEqual(eb.result.scope,nativeZoneScope(b));
    const aScene=nativeRow(ea.result.scenes,'scene.shared-fixture'),bScene=nativeRow(eb.result.scenes,'scene.shared-fixture');
    assert.deepEqual(aScene.native,bScene.native);
    assert.equal(aScene.native.label,'Gemeinsame Leseszene');
    assert.equal(aScene.native.last_activation_at,null);
    assert.equal(aScene.last_activation_status,'not_supplied');
    assert.equal(nativeRow(ea.result.scenes,'scene.only-a-fixture').native.last_activation_at,'2029-12-31T23:59:59Z');
    assert.equal(nativeRow(eb.result.scenes,'scene.only-a-fixture'),undefined);
    assert.equal(eb.result.unresolved_associations[0].association.native_id,'scene.missing-b-fixture');
    assert.equal(eb.result.unresolved_associations[0].status,'unknown');
    const aa=nativeRow(ea.result.automations,RULE),ba=nativeRow(eb.result.automations,RULE);
    assert.equal(aa.native.enabled,false);assert.equal(aa.reported_on_off,'off');
    assert.equal(ba.native.original_target,'oid:automation-reading');
    assert.strictEqual(aa.rule_links[0].graphProjection,mod(a).ruleProjection);
    assert.strictEqual(ba.rule_links[0].graphProjection,mod(b).ruleProjection);
    assert.strictEqual(aa.rule_links[0].rule,mod(a).ruleProjection.rules[0]);
    assert.strictEqual(ba.rule_links[0].rule,mod(b).ruleProjection.rules[0]);
    assert.equal(aa.rule_links[0].rule.edges[1].current.state,'active_evidenced');
    assert.equal(ea.result.automations.length,1); // unassociated record not inferred
    assert.deepEqual(out.templateOffers,{status:'not_provided',entries:[]});
    assert.deepEqual(out.styxContext,{status:'not_selected',scope:null,result:null});
    stillDetached(p,before);
  });
  test('inventory omission/null/empty and explicit empty zone request remain neutral; no graph link inferred',()=>{
    const p=projectedPair(),[a,b]=p.map(x=>x.view),base=envelope(p);
    let out=composeAppReadView({...base,nativeInventoryRequests:null});
    assert.deepEqual(out.nativeInventories,{status:'not_provided',entries:[]});
    out=composeAppReadView({...base,nativeInventoryRequests:[]});
    assert.deepEqual(out.nativeInventories,{status:'empty',entries:[]});
    const empty={request_id:'empty-zone',scope:nativeZoneScope(a),records:[],associations:[],rule_links:[]};
    out=composeAppReadView({...base,nativeInventoryRequests:[empty]});
    assert.deepEqual(nativeEntry(out,A).result.scenes,[]);
    assert.deepEqual(nativeEntry(out,A).result.automations,[]);
    assert.deepEqual(nativeEntry(out,A).result.unresolved_associations,[]);
    const declared=inventoryRequest(b,a,'native-no-link');declared.rule_links=[];
    out=composeAppReadView({...base,nativeInventoryRequests:[declared]});
    assert.deepEqual(nativeRow(nativeEntry(out,B).result.automations,RULE).rule_links,[]);
    assert.strictEqual(out.zoneViews[1].moduleViews.find(m=>m.scope.module_id==='lighting').ruleProjection,mod(b).ruleProjection);
  });
  test('conflicting exact locally associated shared native metadata within same snapshot rejects rather than merges or chooses',()=>{
    const p=projectedPair(),[a,b]=p.map(x=>x.view),base=envelope(p),before=auditElement(p);
    const contrasts=[
      ['scene.shared-fixture','label','Changed label'],
      ['scene.shared-fixture','aliases',['Other supplied alias']],
      ['scene.shared-fixture','reported_state','unknown'],
      ['scene.shared-fixture','last_activation_at','2029-01-01T10:00:00Z'],
      ['scene.shared-fixture','original_target','other-supplied-target'],
      ['scene.shared-fixture','native_revision',1],
      [RULE,'enabled',true],
      [RULE,'native_revision','2'],
      [RULE,'reported_state','on']
    ];
    for(const [which,field,value] of contrasts){
      const ai=inventoryRequest(a,b,'native-a'),bi=inventoryRequest(b,a,'native-b');
      // Audit exactly supplied native metadata without deriving a graph mapping
      // from an unlinked native record, even when its revision differs.
      ai.rule_links=[];bi.rule_links=[];
      bi.records.find(r=>r.native_id===which)[field]=value;
      reject({...base,nativeInventoryRequests:[ai,bi]},/conflicting supplied native record across associated zones/);
      reject({...base,nativeInventoryRequests:[bi,ai]},/conflicting supplied native record across associated zones/);
    }
    stillDetached(p,before);
  });
  test('foreign unapplied metadata not compared as local, missing shared local metadata stays unresolved without another-zone fill',()=>{
    const p=projectedPair(),[a,b]=p.map(x=>x.view),base=envelope(p);
    let ai=inventoryRequest(a,b,'native-a'),bi=inventoryRequest(b,a,'native-b');
    bi.records.find(r=>r.native_id==='scene.only-a-fixture').label='Different foreign supplied row';
    let out=composeAppReadView({...base,nativeInventoryRequests:[ai,bi]});
    assert.equal(nativeRow(nativeEntry(out,A).result.scenes,'scene.only-a-fixture').native.label,'Lokale Szene A');
    assert.equal(nativeRow(nativeEntry(out,B).result.scenes,'scene.only-a-fixture'),undefined);
    ai=inventoryRequest(a,b,'native-a');bi=inventoryRequest(b,a,'native-b');
    bi.records=bi.records.filter(r=>r.native_id!=='scene.shared-fixture');
    out=composeAppReadView({...base,nativeInventoryRequests:[ai,bi]});
    assert.ok(nativeRow(nativeEntry(out,A).result.scenes,'scene.shared-fixture'));
    assert.equal(nativeRow(nativeEntry(out,B).result.scenes,'scene.shared-fixture'),undefined);
    assert.equal(nativeEntry(out,B).result.unresolved_associations.find(x=>x.association.native_id==='scene.shared-fixture').reason,'native_record_not_supplied');
  });
  test('duplicate or foreign inventory requests, cross-zone link, graph copy or absent owned module graph rejected',()=>{
    const p=projectedPair(),[a,b]=p.map(x=>x.view),base=envelope(p);
    const ai=inventoryRequest(a,b,'native-a'),bi=inventoryRequest(b,a,'native-b');
    reject({...base,nativeInventoryRequests:[ai,{...ai,request_id:'different-id'}]},/duplicate explicit app request identity or scope/);
    reject({...base,nativeInventoryRequests:[ai,{...bi,request_id:'native-a'}]},/duplicate explicit app request identity or scope/);
    for(const wrong of [
      {...ai.scope,zone_id:'not-owned'},
      {...ai.scope,revision:'7'},
      {...ai.scope,snapshot_id:'other-snapshot'}
    ])reject({...base,nativeInventoryRequests:[{...ai,scope:wrong}]},/inventory scope differs from owned zone view/);
    const foreign={...ai,rule_links:[{...ai.rule_links[0],scope:mod(b).scope}]};
    reject({...base,nativeInventoryRequests:[foreign]},/inventory link belongs to another owned zone/);
    const copied={...ai,rule_links:[{...ai.rule_links[0],graphProjection:mod(a).ruleProjection}]};
    reject({...base,nativeInventoryRequests:[copied]},/unexpected or missing composition fields/);
    const noOwned={...ai,rule_links:[{...ai.rule_links[0],scope:mod(a,'overview').scope}]};
    reject({...base,nativeInventoryRequests:[noOwned]},/no owned rule graph/);
    const wrongNative={...ai,rule_links:[{...ai.rule_links[0],native_id:'not-associated-native'}]};
    reject({...base,nativeInventoryRequests:[wrongNative]},/no associated native automation/);
    const wrongRev={...ai,rule_links:[{...ai.rule_links[0],native_revision:'2'}]};
    reject({...base,nativeInventoryRequests:[wrongRev]},/native automation revision is not the explicitly linked revision/);
    let stale=inventoryRequest(a,b,'native-a');stale.associations[0]={...stale.associations[0],scope:{...stale.scope,revision:'7'}};
    reject({...base,nativeInventoryRequests:[stale]},/stale same-zone association/);
  });
  test('new native inventory wrappers preserve caller records, actual zone view/graph refs and detached DOM without mutation',()=>{
    const p=projectedPair(),[a,b]=p.map(x=>x.view),before=auditElement(p);
    const ai=inventoryRequest(a,b,'native-a'),bi=inventoryRequest(b,a,'native-b');
    const metadataBefore=JSON.stringify([ai,bi]),x={...envelope(p),nativeInventoryRequests:[ai,bi]};
    const out=composeAppReadView(x);
    assert.equal(JSON.stringify([ai,bi]),metadataBefore);
    stillDetached(p,before);
    assert.ok(Object.isFrozen(out.nativeInventories));assert.ok(Object.isFrozen(out.nativeInventories.entries));
    assert.ok(Object.isFrozen(out.nativeInventories.entries[0]));
    assert.strictEqual(nativeRow(nativeEntry(out,A).result.automations,RULE).rule_links[0].graphProjection,mod(a).ruleProjection);
    ai.records[0].label='changed after projection';
    assert.equal(nativeRow(nativeEntry(out,A).result.scenes,'scene.shared-fixture').native.label,'Gemeinsame Leseszene');
    assert.strictEqual(out.zoneViews[0],a);assert.strictEqual(out.zoneViews[1],b);
  });
}
