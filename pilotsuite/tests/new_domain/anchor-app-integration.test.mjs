import assert from 'node:assert/strict';
import {progressiveModuleAppShape} from './fixtures/module-progressive-historical-comparison.mjs';
import {test} from 'node:test';

export function registerAnchorAppIntegration({oldHost,host,oldCompose,compose,oldApp,app,resolve,fixture,computedW08,domTools}) {
  const {inertDocument,withClass,withAttr,exactlyOne}=domTools;
  const {definition,snapshot}=fixture;
  const scope={zone_id:definition.zone_id,revision:definition.revision,snapshot_id:snapshot.snapshot_id};
  const moduleScope={...scope,module_id:'lighting'}, overviewScope={...scope,module_id:'overview'};
  const anchor_id='fictive-separate-native-zone-anchor', entity_id='binary_sensor.fictive_separate_native_zone_anchor';
  const anchored={...definition,presence_anchor_alias:{member_id:anchor_id,entity_id}};
  const rule_id='fictive-existing-reading-rule',rule_revision=2;
  const graph={scope:moduleScope,rules:[{scope:moduleScope,rule_id,rule_revision,label:'Fiktive vorhandene Leselicht-Regel',
    nodes:[{node_id:'configured-trigger',kind:'trigger',label:'Belegte Meldereferenz',member_id:'binary_sensor.presence_group'},
      {node_id:'configured-action',kind:'action',label:'Deklariertes Lichtziel',member_id:'light.reading'}],
    edges:[{edge_id:'explicit-output',from_node_id:'configured-trigger',to_node_id:'configured-action',label:null}]}],
    evidence:[{scope:moduleScope,rule_id,rule_revision,target_kind:'edge',target_id:'explicit-output',
      state:'active_evidenced',evidence_id:'fictive-current-evidence',run_id:'fictive-run',observed_at:'2030-01-01T10:00:00Z',reason:null}],
    coverage:{scope:moduleScope,zustand:'unklar',gruende:['Getrennt gelieferte Feststellung.']},proposals:[]};
  const param={scope:moduleScope,module_role:'light',bindings:[{scope:moduleScope,binding_kind:'rule',
    rule_id,rule_revision,label:'Fiktive Parameter der vorhandenen Regel',parameters:[
      {parameter_id:'delay',label:'Deklarierter Nachlaufwert',kind:'duration',required:true,unit:'s',value:0},
      {parameter_id:'enabled',label:'Deklariertes boolesches Feld',kind:'boolean',required:false,value:false}]}]};
  const companion={ruleInputs:[graph],parameterInputs:[param],learningProjections:[
    {scope:overviewScope,expectedProposalId:null,result:computedW08.alternate},
    {scope:moduleScope,expectedProposalId:computedW08.proposalId,result:computedW08.full}]};
  const start=1800000000000000;
  const context={scope:moduleScope,member_id:'sensor.reading_lux',reference_id:'selected-lux',
    source_id:'explicit-recorder-example',unit:'lx',time_basis:'unix_epoch_us'};
  const historyRequests=[{request_id:'history-lux-1',context,window:{start_us:start,end_us:start+20},
    coverage:[{context,start_us:start,end_us:start+10,status:'covered'},{context,start_us:start+10,end_us:start+20,status:'unknown'}],
    samples:[{context,sample_id:'actual-first',timestamp_us:start,status:'recorded',value:0,unit:'lx'},
      {context,sample_id:'actual-second',timestamp_us:start+10,status:'recorded',value:2,unit:'lx'},
      {context,sample_id:'actual-gap',timestamp_us:start+15,status:'unknown',value:null,unit:null},
      {context,sample_id:'actual-last',timestamp_us:start+20,status:'recorded',value:4,unit:'lx'}],
    carry_in:{context,sample_id:'prior-point',timestamp_us:start-1,status:'recorded',value:9,unit:'lx'}}];
  const templateRequests=[{request_id:'template-explicit-gap',scope:overviewScope,module_role:'light',
    coverage:{scope:overviewScope,module_role:'light',result:{zustand:'belegte Lücke',gruende:['Ausdrücklich gelieferter Rollenbefund.']}}}];
  const nativeInventoryRequests=[{request_id:'native-one-zone',scope,
    records:[{snapshot_id:scope.snapshot_id,kind:'automation',native_id:rule_id,native_revision:rule_revision,
      label:'Fiktive vorhandene Automation',aliases:[],reported_state:'on',original_target:null,enabled:true}],
    associations:[{scope,kind:'automation',native_id:rule_id}],
    rule_links:[{scope:moduleScope,native_id:rule_id,native_revision:rule_revision}]}];
  const appInput=view=>({snapshot_id:scope.snapshot_id,zoneViews:[view],historyRequests,templateRequests,nativeInventoryRequests,
    styxSelection:{scope:moduleScope}});
  function run(composer,projection,makeApp){
    const doc=inertDocument(),calls=[];
    const view=composer(doc,projection,companion,{stockSnapshotText(member){
      assert.equal(member,projection.members.find(m=>m.id===member.id));
      calls.push(member);
      return member.numeric===null?'Fiktive Meldung '+member.state:String(member.numeric)+' '+member.unit;
    }});
    const before=[doc.created.length,calls.length,view.element.textContent];
    const out=makeApp(appInput(view));
    assert.deepEqual([doc.created.length,calls.length,view.element.textContent],before);
    assert.equal(out.zoneViews[0],view);assert.equal(view.projection,projection);
    const m=view.moduleViews.find(m=>m.scope.module_id==='lighting');
    assert.equal(m.learningResult,computedW08.full);assert.ok(view.learningProjections.some(x=>x.result===computedW08.full));
    assert.equal(view.moduleViews.find(m=>m.scope.module_id==='overview').learningResult,computedW08.alternate);
    assert.equal(out.nativeInventories.entries[0].result.automations[0].rule_links[0].graphProjection,m.ruleProjection);
    assert.equal(out.nativeInventories.entries[0].result.automations[0].rule_links[0].rule,m.ruleProjection.rules[0]);
    assert.deepEqual(out.historyProjections.entries[0].result.points.map(p=>p.value),[0,2,4]);
    assert.deepEqual(out.historyProjections.entries[0].result.segments.map(s=>s.point_indices),[[0,1],[2]]);
    assert.equal(out.historyProjections.entries[0].result.current_report.report.numeric,0);
    assert.equal(out.templateOffers.entries[0].status,'projected');assert.ok(out.templateOffers.entries[0].result);
    assert.equal(out.styxContext.status,'projected');
    return {out,view,doc,calls};
  }
  const old=run(oldCompose,oldHost(definition,snapshot),oldApp);
  assert.deepEqual(old.view.projection,computedW08.zone);
  test('complete old no-field App exact current House, graph, parameters, W08, history, template, Styx and inventory',()=>{
    const now=run(compose,host(definition,snapshot),app);
    const actual=progressiveModuleAppShape(now.out),expected=progressiveModuleAppShape(old.out,true);
    assert.deepEqual(actual,expected);assert.equal(JSON.stringify(actual),JSON.stringify(expected));
    assert.deepEqual(now.calls,old.calls);
  });
  const cases=[
    [anchored,{...snapshot,presence_anchor_record:{snapshot_id:scope.snapshot_id,entity:{entity_id,state:'on'}}},'reported','on'],
    [anchored,{...snapshot,presence_anchor_record:{snapshot_id:scope.snapshot_id,entity:{entity_id,state:'off'}}},'reported','off'],
    [anchored,{...snapshot,presence_anchor_record:{snapshot_id:scope.snapshot_id,entity:{entity_id,state:'unknown'}}},'unknown',null],
    [anchored,{...snapshot,presence_anchor_record:{snapshot_id:scope.snapshot_id,entity:{entity_id,state:'unavailable'}}},'unavailable',null],
    [anchored,snapshot,'not_supplied',null],
    [{...definition,presence_anchor_alias:null},snapshot,'not_supplied',null]
  ];
  test('six explicit native cases: one actual App, separate House/Styx occupancy, unchanged W08/graph/parameter/history/template/inventory',()=>{
    for(const [d,s,status,state] of cases){
      const p=host(d,s), a=resolve(p), now=run(compose,p,app);
      assert.equal(a.status,status);assert.equal(a.display_state,state);
      const zone=now.out.houseState.zones[0];
      const {native_zone_occupancy,...prior}=zone;
      assert.deepEqual(prior,old.out.houseState.zones[0]);
      assert.equal(native_zone_occupancy.source,'native_anchor');assert.equal(native_zone_occupancy.status,status);
      assert.equal(native_zone_occupancy.display_state,state);
      assert.equal(native_zone_occupancy.report,status==='reported'?a.report:null);
      assert.deepEqual(now.out.houseState.members,old.out.houseState.members);
      assert.deepEqual(now.out.historyProjections,old.out.historyProjections);
      assert.deepEqual(now.out.templateOffers,old.out.templateOffers);
      assert.deepEqual(now.out.nativeInventories,old.out.nativeInventories);
      const {zone_occupancy,...priorStyx}=now.out.styxContext.result;
      assert.deepEqual(zone_occupancy,{source:'native_anchor',status,display_state:state});
      assert.deepEqual(priorStyx,old.out.styxContext.result);
      assert.deepEqual(now.view.moduleViews,old.view.moduleViews);
      assert.deepEqual(now.calls,old.calls);
      const card=exactlyOne(withAttr(now.view.element,'data-role','presence'));
      const native=exactlyOne(withClass(now.view.element,'ps-module-detail__native-zone-occupancy'));
      assert.ok(card.children.includes(native));assert.equal(native.getAttribute('data-native-occupancy-status'),status);
      assert.ok(card.textContent.includes('Fiktive Meldung off'));
    }
  });
  test('App rejects malformed supplied anchor or unknown root field, preserves actual old detached view',()=>{
    const p=host(anchored,{...snapshot,presence_anchor_record:{snapshot_id:scope.snapshot_id,entity:{entity_id,state:'off'}}});
    const now=run(compose,p,app), before=now.view.element.textContent, a=p.presence_anchor_report;
    for(const projection of [{...p,presence_anchor_report:undefined},{...p,presence_anchor_report:{...a,report:{...a.report,snapshot_id:'other'}}},
      {...p,presence_anchor_report:{id:'binary_sensor.motion',report:null}},{...p,presence_anchor_report:{...a,extra:true}},{...p,unknown_field:null}]){
      assert.throws(()=>app(appInput({...now.view,projection})),TypeError);
      assert.equal(now.view.element.textContent,before);assert.equal(now.view.projection,p);
    }
  });
}
