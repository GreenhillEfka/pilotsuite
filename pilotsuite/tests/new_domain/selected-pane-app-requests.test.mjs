import test from 'node:test';
import assert from 'node:assert/strict';

/* Synthetic caller-supplied ordinary context only; no provider, actual
 * application mounting, script/action, document retrieval or media operation. */
export function registerSelectedPaneAppRequestsTests({oldPane,pane,app,host,compose,prepareAliases,fixture,common,w04,computedW08,plan}){
 const ANCHOR='binary_sensor.synthetic_root_anchor',TAG='synthetic_native_label';
 const ANCHOR_STABLE='000000000000000000000000000000ff',ANCHOR_MEMBER='registry:'+ANCHOR_STABLE;
 const MEDIA='fictive-local-media-member',ENTITY='media_player.fictive_reading_source';
 const own=(o,k)=>Object.hasOwn(o,k),walk=n=>[n,...n.children.flatMap(walk)],cls=(n,k)=>walk(n).filter(e=>e.className===k);
 const fields=['historyRequests','templateRequests','nativeInventoryRequests','styxSelection','profile_selections'];
 const tree=e=>[e.tagName,e.className,e.textContent,e.children.map(tree)];
 const counters=ctx=>[ctx.doc.created.length,ctx.doc.appendCalls.length];
 const dataOf=a=>Object.fromEntries(Object.entries(a).filter(([k])=>k!=='zoneViews'));
 const selectedModule=(view,id)=>view.moduleViews.find(m=>m.scope.module_id===id);
 const byMember=(p,id)=>p.members.find(m=>m.id===id);
 const oldUntouched=ctx=>{assert.equal(ctx.old.parentNode,null);assert.deepEqual(ctx.old.children,[ctx.existing]);
   assert.strictEqual(ctx.existing.parentNode,ctx.old);assert.equal(ctx.existing.textContent,'Bisherige Ansicht');};
 const documentRef={document_id:'fictive-manual-1',document_type:'manual',source_label:'Fiktive Anleitung',
   source_reference:'opaque-fictive-manual-reference',declared_validity:'declared_valid',document_date:'2025-01-03',as_of:'2026-03-01T10:00:00.123456Z'};
 const otherDoc={document_id:'fictive-note-2',document_type:'note',source_label:null,source_reference:null,
   declared_validity:'unknown',document_date:null};

 function makeContext({helper=false}={}){
  const definition=structuredClone(helper?w04.zone_definition:common.definition);
  const original=structuredClone(helper?w04.native_snapshot:common.snapshot);
  const scope={zone_id:definition.zone_id,revision:definition.revision,snapshot_id:original.snapshot_id};
  definition.memberships=definition.memberships.map(m=>({...m,basis:['direct']}));
  if(!helper){
   definition.memberships.push({member_id:MEDIA,entity_id:ENTITY,basis:['direct']});
   original.records.push({snapshot_id:scope.snapshot_id,entity:{entity_id:ENTITY,state:'playing'},source_id:'fictive-media-source'});
  }else{
   const T=w04.fixture_asserted_links.timer_start;
   original.records=original.records.map(raw=>({...raw,source_id:'fictive-current-source',reported_at:'2030-01-01T10:00:00Z',
     ...(raw.entity.entity_id===T.duration_helper_entity_id?{entity:{...raw.entity,attributes:{...raw.entity.attributes,min:0,max:30,step:1}}}:{})}));
  }
  const members=definition.memberships.map(m=>{
   const r=original.records.find(raw=>raw.entity.entity_id===m.entity_id),stock={id:m.entity_id,name:'Fiktives Mitglied'};
   if(r){
    stock.state=r.entity.state;
    if(own(r.entity.attributes??{},'unit_of_measurement'))stock.unit=r.entity.attributes.unit_of_measurement;
    for(const k of ['numeric','brightnessPct'])if(own(r,k))stock[k]=r[k];
   }
   return stock;
  });
  const selectedScope={anchor:ANCHOR,tag:TAG,...scope};
  const stock_zone={id:ANCHOR,tag:TAG,name:'Fiktive Zone',presence:'on',members};
  const stock_projection={status:'current',zones:[stock_zone],selected:{anchor:ANCHOR,tag:TAG}};
  const nativeRows=definition.memberships.map((m,i)=>({id:(i+1).toString(16).padStart(32,'0'),
    entity_id:m.entity_id,labels:[TAG],disabled_by:null,hidden_by:null}));
  const anchor={id:ANCHOR_STABLE,entity_id:ANCHOR,labels:[TAG,'fictive_habitus_zone'],disabled_by:null,hidden_by:null};
  const preparation=prepareAliases({stock_projection,stock_snapshot_id:scope.snapshot_id,scope:selectedScope,
    registry:{snapshot_id:scope.snapshot_id,labels:[{label_id:TAG}],entities:[anchor,...nativeRows]},
    zone_mappings:[{zone_id:scope.zone_id,label_id:TAG}],
    alias_policy:{fallback:null,persisted:definition.memberships.map((m,i)=>({registry_id:nativeRows[i].id,member_id:m.member_id}))}});
  assert.equal(preparation.status,'prepared');
  const native_observations={scope:selectedScope,records:original.records.map(record=>({
    member_id:definition.memberships.find(m=>m.entity_id===record.entity.entity_id).member_id,record}))};
  const stockInput={stock_projection,scope:selectedScope,member_aliases:definition.memberships,module_ids:definition.module_ids,
    assignments:definition.assignments,native_observations};
  const doc=fixture.documentFixture(),old=doc.createElement('section'),existing=doc.createElement('p');
  existing.textContent='Bisherige Ansicht';old.append(existing);
  const base=(kind,id,label,revision,state,original_target=null)=>({snapshot_id:scope.snapshot_id,kind,
    native_id:id,native_revision:revision,label,aliases:[],reported_state:state,original_target});
  const deviceMetadata=[];
  if(!helper)deviceMetadata.push({snapshot_id:scope.snapshot_id,member_id:MEDIA,entity_id:ENTITY,device_id:null,
    device_label:null,domain:'media_player',device_class:null,label:'Fiktives Medienmitglied',aliases:[],original_target:null});
  const presenceAnchor={scope:preparation.scope,anchor_registry_row:anchor,alias:{member_id:ANCHOR_MEMBER,entity_id:ANCHOR},
    record:{snapshot_id:scope.snapshot_id,entity:{entity_id:ANCHOR,state:'off'},reported_at:'2030-01-01T09:00:00Z',source_id:'separate-fictive-anchor'}};
  const ctx={definition,original,scope,selectedScope,preparation,stockInput,members,doc,old,existing,
    native_observations,base,presenceAnchor,deviceContent:{entity_metadata:deviceMetadata},helper};
  if(helper){
   const T=w04.fixture_asserted_links.timer_start;
   ctx.companions={ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs};
   ctx.helperMetadata=[{scope:T.scope,module_role:w04.parameterInputs[0].module_role,references:[
    {rule_id:T.rule_id,rule_revision:T.rule_revision,reference_parameter_id:T.duration_reference_parameter_id,
      helper_id:T.duration_helper_entity_id,helper_kind:'input_number',own_unit:'min'},
    {rule_id:T.rule_id,rule_revision:T.rule_revision,reference_parameter_id:T.target_reference_parameter_id,
      helper_id:T.timer_entity_id,helper_kind:'timer',own_unit:null}],nativeSnapshot:original}];
   ctx.lighting=T.scope;ctx.otherModule={...scope,module_id:definition.module_ids.find(m=>m!==T.scope.module_id)};
   ctx.rule_id=T.rule_id;ctx.rule_revision=T.rule_revision;
  }else{
   const lighting={...scope,module_id:'lighting'},otherModule={...scope,module_id:'overview'};
   const rule_id='automation.fictive_reading_existing',rule_revision=2;
   const graph={scope:lighting,rules:[{scope:lighting,rule_id,rule_revision,label:'Fiktive vorhandene Leseregel',
     nodes:[{node_id:'trigger',kind:'trigger',label:'Belegte Meldereferenz',member_id:'binary_sensor.presence_group'},
       {node_id:'action',kind:'action',label:'Deklariertes Lichtziel',member_id:'light.reading'}],
     edges:[{edge_id:'explicit-output',from_node_id:'trigger',to_node_id:'action',label:null}]}],
     evidence:[{scope:lighting,rule_id,rule_revision,target_kind:'edge',target_id:'explicit-output',state:'active_evidenced',evidence_id:'fictive-evidence',
       run_id:'fictive-run',observed_at:'2030-01-01T10:00:00Z',reason:null}],
     coverage:{scope:lighting,zustand:'unklar',gruende:['Getrennt gelieferte Feststellung.']},proposals:[]};
   const params={scope:lighting,module_role:'light',bindings:[{scope:lighting,binding_kind:'rule',rule_id,rule_revision,label:'Fiktive feste Parameter',
     parameters:[{parameter_id:'delay',label:'Nachlauf',kind:'duration',required:true,unit:'s',value:0},
       {parameter_id:'flag',label:'Explizites boolesches Feld',kind:'boolean',required:false,value:false}]}]};
   ctx.companions={ruleInputs:[graph],parameterInputs:[params],learningProjections:[
    {scope:computedW08.moduleScope,expectedProposalId:computedW08.proposalId,result:computedW08.full},
    {scope:otherModule,expectedProposalId:null,result:computedW08.alternate}]};
   ctx.lighting=lighting;ctx.otherModule=otherModule;ctx.rule_id=rule_id;ctx.rule_revision=rule_revision;
   // This is the caller's actually already-composed other zone, not a second
   // call inside pane or an inferred extra view. Shared members remain shared.
   const secondScope={...scope,zone_id:'fictive-other-app-zone',revision:'other-r2'};
   const definition2={...common.definition,zone_id:secondScope.zone_id,revision:secondScope.revision};
   ctx.otherView=compose(fixture.documentFixture(),host(definition2,common.snapshot),{},
     {stockSnapshotText(member){return 'Fiktive andere vorhandene Meldung '+member.state;}});
  }
  return ctx;
 }

 function requests(ctx){
  const {scope,lighting,otherModule,rule_id,rule_revision,base,helper}=ctx;
  const records=[{...base('automation',rule_id,'Fiktive vorhandene Automation',rule_revision,'on'),enabled:true},
    {...base('scene','scene.fictive_reading','Fiktive Leseszene',1,null),last_activation_at:null},
    base('script','script.fictive_reading','Fiktiver vorhandener Ablauf',1,'on','fictive-original-script-ref')];
  const nativeInventoryRequests=[{request_id:'native-reading',scope,records,
    associations:records.map(r=>({scope,kind:r.kind,native_id:r.native_id})),
    rule_links:[{scope:lighting,native_id:rule_id,native_revision:rule_revision}]}];
  const start=1800000000000000;
  const context={scope:lighting,member_id:helper?'member-config-helper':'sensor.reading_lux',
    reference_id:helper?null:'selected-lux',source_id:helper?'fictive-current-source':'source-fixture',
    unit:helper?'min':'lx',time_basis:'unix_epoch_us'};
  const historyRequests=[{request_id:'fictive-history',context,window:{start_us:start,end_us:start+20},
    coverage:[{context,start_us:start,end_us:start+10,status:'covered'},{context,start_us:start+10,end_us:start+20,status:'unknown'}],
    samples:[{context,sample_id:'first',timestamp_us:start,status:'recorded',value:0,unit:context.unit},
      {context,sample_id:'next',timestamp_us:start+10,status:'recorded',value:2,unit:context.unit},
      {context,sample_id:'gap',timestamp_us:start+15,status:'unknown',value:null,unit:null},
      {context,sample_id:'last',timestamp_us:start+20,status:'recorded',value:4,unit:context.unit}],
    carry_in:{context,sample_id:'prior-point',timestamp_us:start-1,status:'recorded',value:9,unit:context.unit}}];
  const templateRequests=[{request_id:'fictive-template',scope:otherModule,module_role:'light',
    coverage:helper?null:{scope:otherModule,module_role:'light',result:{zustand:'belegte Lücke',gruende:['Fiktive ausdrückliche Feststellung.']}}}];
  const profile_selections=[{scope,selection:{profile_id:'fictive-reading-profile',label:'  Fiktiv gewählt  ',
    ...(helper?{}:{media_member_id:MEDIA})}}];
  return {historyRequests,templateRequests,nativeInventoryRequests,
    styxSelection:{scope:lighting,documentRequest:{scope:lighting,references:[documentRef,otherDoc]}},profile_selections};
 }

 function invoking(ctx,{fn=pane,manual=false,withOther=false,provided=false,appRequests,helperMetadata=ctx.helperMetadata}={}){
  const calls=[],plans=[];
  const aliasInput={preparation:ctx.preparation,module_ids:ctx.definition.module_ids,assignments:ctx.definition.assignments,
    native_observations:ctx.native_observations,presenceAnchor:ctx.presenceAnchor};
  const input={companions:ctx.companions,layout:{surface:'settings',slot_id:'hero'},
    ...(manual?{stockInput:ctx.stockInput}:{scopeAliasInput:aliasInput}),
    ...(withOther?{otherZoneViews:[ctx.otherView]}:{}),deviceContent:ctx.deviceContent,
    ...(helperMetadata===undefined?{}:{helperMetadata}),...(provided?{appRequests}:{})};
  const options={stockSnapshotText(member){assert.ok(ctx.members.includes(member));calls.push(member);return 'Original '+member.id+' '+String(member.state);},
    plan(surface,declarations){plans.push({surface,declarations});return plan(surface,declarations);}};
  return {input,options,calls,plans,run:()=>fn(ctx.doc,input,options)};
 }
 function selected(ctx,call,result,{manual=false,withOther=false}={}){
  assert.equal(result.status,'assembled');assert.equal(result.reason,null);
  assert.equal(call.plans.length,1);const appView=result.appView,view=appView.zoneViews[0];
  assert.strictEqual(result.assembly.preview.view,view);assert.strictEqual(view.element.parentNode,result.assembly.element);
  assert.equal(result.assembly.element.parentNode,null);
  assert.equal(view.projection.memberships.length,ctx.members.length);assert.equal(result.device_content_status,'included');
  assert.deepEqual(result.assembly.preview.placements.map(p=>p.id),['hero','devices']);
  assert.ok(!view.projection.memberships.some(m=>m.id===ANCHOR_MEMBER));
  if(!manual)assert.equal(view.projection.presence_anchor_report.report.state,'off');
  else assert.equal(own(view.projection,'presence_anchor_report'),false);
  assert.equal(call.calls.filter(m=>m.id===ANCHOR).length,0);
  assert.equal(appView.zoneViews.length,withOther?2:1);
  if(withOther){assert.strictEqual(appView.zoneViews[1],ctx.otherView);assert.equal(ctx.otherView.element.parentNode,null);assert.equal(result.coverage,'supplied_zone_subset');}
  else assert.equal(result.coverage,'selected_zone_only');
  if(ctx.helper){
   assert.equal(result.helper_metadata_status.status,'included');
   assert.equal(cls(view.element,'ps-native-helper-meta').length,1);
   assert.match(cls(view.element,'ps-native-helper-meta')[0].textContent,/Gemeldete Dauer \(Timer-Attribut\)00:03:00/);
  }
  oldUntouched(ctx);return view;
 }
 function exactDelegation(result,explicit){
  // Test comparator only: the existing App receives precisely the same
  // actual already-composed views and request values. No W02/mount/re-render.
  const actual=result.appView,expected=app({snapshot_id:actual.snapshot_id,zoneViews:actual.zoneViews,...explicit});
  assert.deepEqual(dataOf(actual),dataOf(expected));
  expected.zoneViews.forEach((v,i)=>assert.strictEqual(v,actual.zoneViews[i]));
 }
 function noWork(ctx,call,before){
  assert.throws(call.run,TypeError);assert.deepEqual(counters(ctx),before);
  assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);oldUntouched(ctx);
 }

 test('R1 old no-option selected App exact with omitted or empty request envelope, helper/Devices/anchor/provenance unchanged',()=>{
  for(const helper of [false,true])for(const manual of [true,false]){
   const old=makeContext({helper}),a=invoking(old,{fn:oldPane,manual}),prior=a.run(),pv=selected(old,a,prior,{manual});
   for(const provided of [false,true]){
    const ctx=makeContext({helper}),b=invoking(ctx,{manual,provided,appRequests:{}}),result=b.run(),view=selected(ctx,b,result,{manual});
    assert.equal(JSON.stringify(dataOf(result.appView)),JSON.stringify(dataOf(prior.appView)));
    assert.deepEqual(view.projection,pv.projection);assert.deepEqual(tree(result.assembly.element),tree(prior.assembly.element));
    assert.deepEqual(b.calls.map(r=>r.id),a.calls.map(r=>r.id));exactDelegation(result,{});
   }
  }
 });

 test('R2 all five supplied requests in one actual selected App; existing native Graph/Params/W08, history zero/gap/current, template, profile and document metadata',()=>{
  for(const manual of [true,false]){
   const ctx=makeContext(),req=requests(ctx),before=JSON.stringify(req);
   const call=invoking(ctx,{provided:true,appRequests:req,manual,withOther:true}),result=call.run(),view=selected(ctx,call,result,{manual,withOther:true});
   exactDelegation(result,req);assert.equal(JSON.stringify(req),before);
   const a=result.appView,selectedViewModule=selectedModule(view,'lighting');
   assert.equal(a.historyProjections.status,'provided');const history=a.historyProjections.entries[0];
   assert.strictEqual(history.scope,selectedViewModule.scope);assert.deepEqual(history.result.points.map(p=>p.value),[0,2,4]);
   assert.equal(history.result.gaps.length,1);assert.equal(history.result.last_recorded_point.value,4);
   assert.equal(history.result.current_report.report.numeric,0);assert.equal(history.result.current_report.report.source_id,'source-fixture');
   assert.equal(a.templateOffers.status,'provided');const offer=a.templateOffers.entries[0];
   assert.strictEqual(offer.declaredCoverage,req.templateRequests[0].coverage);assert.equal(offer.result.reason,'DESCRIPTIVE_TEMPLATE_OFFERED');
   assert.equal(offer.result.proposal.user_review_required,true);
   const native=a.nativeInventories.entries[0].result;
   assert.equal(native.scenes.length,1);assert.equal(native.scripts.length,1);assert.equal(native.automations.length,1);
   assert.strictEqual(native.automations[0].rule_links[0].graphProjection,selectedViewModule.ruleProjection);
   assert.equal(native.scripts[0].native.reported_state,'on');
   assert.strictEqual(selectedViewModule.learningResult,computedW08.full);assert.strictEqual(selectedModule(view,'overview').learningResult,computedW08.alternate);
   assert.equal(selectedViewModule.parameterProjections.light.bindings[0].parameters[0].value,0);
   assert.equal(selectedViewModule.parameterProjections.light.bindings[0].parameters[1].value,false);
   assert.equal(a.styxContext.status,'projected');assert.strictEqual(a.styxContext.scope,selectedViewModule.scope);
   assert.equal(a.styxContext.result.document_knowledge.status,'provided');
   assert.deepEqual(a.styxContext.result.document_knowledge.references.map(r=>r.document_id),[documentRef.document_id,otherDoc.document_id]);
   const local=a.houseState.zones.find(z=>z.zone_id===ctx.scope.zone_id);
   assert.deepEqual(local.selected_profile,{status:'selected',reason:'EXPLICIT_PROFILE_SELECTED',profile_id:req.profile_selections[0].selection.profile_id,
     label:req.profile_selections[0].selection.label,media_member_id:MEDIA});
   assert.equal(a.houseState.members.find(m=>m.id===MEDIA).report.value.state,'playing');
   assert.equal(a.houseState.zones.find(z=>z.zone_id!==ctx.scope.zone_id).selected_profile.status,'not_supplied');
   assert.ok(call.calls.every(r=>ctx.members.includes(r)));
  }
 });

 test('R3 actual current W04 same helper metadata and Devices through one App with all five scope-bound requests, native anchor separate',()=>{
  const ctx=makeContext({helper:true}),req=requests(ctx);
  const call=invoking(ctx,{provided:true,appRequests:req}),result=call.run(),view=selected(ctx,call,result);
  exactDelegation(result,req);const a=result.appView;
  assert.equal(view.projection.memberships.length,11);assert.equal(a.houseState.members.length,11);
  const history=a.historyProjections.entries[0].result;
  assert.equal(history.current_report.report.numeric,5);assert.equal(history.current_report.report.source_id,'fictive-current-source');
  assert.equal(a.templateOffers.entries[0].status,'coverage_not_provided');
  assert.equal(a.nativeInventories.entries[0].result.scripts.length,1);
  assert.strictEqual(a.nativeInventories.entries[0].result.automations[0].rule_links[0].graphProjection,selectedModule(view,ctx.lighting.module_id).ruleProjection);
  assert.equal(a.styxContext.result.document_knowledge.status,'provided');assert.equal(a.houseState.zones[0].selected_profile.media_member_id,null);
  assert.equal(a.houseState.zones[0].native_zone_occupancy.display_state,'off');
 });

 test('R4 explicit empty/null/fictitious contextual neutral values are not dropped or reinterpreted by the wrapper',()=>{
  const cases=[
   c=>({historyRequests:[],templateRequests:[],nativeInventoryRequests:[],styxSelection:null,profile_selections:[]}),
   c=>({profile_selections:null,styxSelection:{scope:c.lighting,documentRequest:null}}),
   c=>({profile_selections:undefined,styxSelection:{scope:c.lighting,documentRequest:undefined}}),
   c=>({profile_selections:[{scope:{...c.scope,snapshot_id:'wrong-snapshot'},selection:null}],
     styxSelection:{scope:c.lighting,documentRequest:{scope:{...c.lighting,module_id:'other-module'},references:[documentRef]}}})
  ];
  for(const [i,make] of cases.entries()){
   const ctx=makeContext(),req=make(ctx),call=invoking(ctx,{provided:true,appRequests:req}),out=call.run();
   selected(ctx,call,out);exactDelegation(out,req);const a=out.appView;
   const profile=a.houseState.zones[0].selected_profile;
   assert.equal(profile.status,i===0?'not_supplied':i===3?'context_mismatch':'invalid');
   if(i===0){assert.equal(a.historyProjections.status,'empty');assert.equal(a.templateOffers.status,'empty');assert.equal(a.nativeInventories.status,'empty');assert.equal(a.styxContext.status,'not_selected');}
   else if(i===2)assert.equal(own(a.styxContext.result,'document_knowledge'),false);
   else assert.equal(a.styxContext.result.document_knowledge.status,i===1?'not_provided':'unknown');
  }
 });

 test('R5 exact closed outer App request envelope before Stock/Host/formatter/DOM: no overrides or unsupported fields',()=>{
  const bad=[null,undefined,[], 'bad-envelope', {snapshot_id:'foreign-snapshot'}, {zoneViews:[]},
    {historyRequest:[]},{documentRequest:null},{otherZoneViews:[]},{anythingElse:null}];
  for(const envelope of bad){const ctx=makeContext(),call=invoking(ctx,{provided:true,appRequests:envelope}),before=counters(ctx);noWork(ctx,call,before);}
  for(const kind of ['hidden','accessor','root-accessor']){
   const ctx=makeContext(),envelope={},call=invoking(ctx,{provided:true,appRequests:envelope}),before=counters(ctx);
   if(kind==='hidden')Object.defineProperty(envelope,'historyRequests',{value:[],enumerable:false});
   if(kind==='accessor')Object.defineProperty(envelope,'historyRequests',{get(){assert.fail('not supplied data');},enumerable:true});
   if(kind==='root-accessor')Object.defineProperty(call.input,'appRequests',{get(){assert.fail('not supplied data');},enumerable:true});
   noWork(ctx,call,before);
  }
  const ctx=makeContext(),req=requests(ctx),old=invoking(ctx,{fn:oldPane,provided:true,appRequests:req}),before=counters(ctx);
  noWork(ctx,old,before); // exact previous selected pane rejected all non-empty request envelopes
 });

 test('R6 malformed inner current App scopes use only actual App validation, no selected layout or returned pane',()=>{
  const edits=[
   r=>({...r,historyRequests:[{...r.historyRequests[0],context:{...r.historyRequests[0].context,scope:{...r.historyRequests[0].context.scope,snapshot_id:'foreign-snapshot'}}}]}),
   r=>({...r,templateRequests:[{...r.templateRequests[0],scope:{...r.templateRequests[0].scope,revision:'foreign-revision'}}]}),
   r=>({...r,nativeInventoryRequests:[{...r.nativeInventoryRequests[0],scope:{...r.nativeInventoryRequests[0].scope,zone_id:'foreign-zone'}}]}),
   r=>({...r,styxSelection:{scope:{...r.styxSelection.scope,module_id:'foreign-module'}}}),
  ];
  for(const edit of edits){const ctx=makeContext(),req=edit(requests(ctx)),call=invoking(ctx,{provided:true,appRequests:req});
   assert.throws(call.run,TypeError);assert.deepEqual(call.plans,[]);oldUntouched(ctx);}
 });
}
