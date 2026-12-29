import test from 'node:test';
import assert from 'node:assert/strict';
import {expectedPairedSharedBadgeTree} from './fixtures/shared-badge-paired-n3-expectation.mjs';

/* Actual current ordinary App / Stock vertical and template projector.
 * Only synthetic supplied records, no acquisition, live rule, action or mount.
 */
export function registerModuleTemplateOfferCardTests({vertical,priorVertical,append,app,compose,projectZone,fixture,w04,plan,prepareAliases}) {
  const CLASS='ps-module-detail__template-offer', A='zone-reading-room', B='zone-other-room';
  const walk=node=>[node,...node.children.flatMap(walk)], cls=(node,name)=>walk(node).filter(x=>x.className===name);
  const own=(object,key)=>Object.hasOwn(object,key), clone=structuredClone;
  const cards=view=>cls(view.element,'ps-module-detail__module');
  const offers=node=>cls(node,CLASS);
  const attrs=node=>Array.from(node.attributes.entries());
  const tree=(node,strip=false)=>[node.tagName,node.className,node.ownText,attrs(node),
    node.children.filter(child=>!strip||child.className!==CLASS).map(child=>tree(child,strip))];
  const data=result=>Object.fromEntries(Object.entries(result.appView).filter(([name])=>name!=='zoneViews'));
  const rootScope=(zone_id,revision,snapshot_id)=>({zone_id,revision,snapshot_id});
  const roleRequest=(scope,module_role,state='belegte Lücke',request_id=scope.zone_id+':'+scope.module_id+':'+module_role,reason='Ausdrücklich gelieferter fiktiver Rollenbefund.')=>
    ({request_id,scope,module_role,coverage:state===null?null:{scope,module_role,result:{zustand:state,gruende:[reason]}}});
  function context(zone=A,options={}) {
    const revision=zone===A?7:'other-definition-v1';
    const raw=fixture.inputFixture(zone,revision,{learning:zone===A,coverage:'belegte Lücke',...options});
    const {zoneSnapshot,...companions}=raw;
    if(options.noLux) zoneSnapshot.assignments=zoneSnapshot.assignments.filter(row=>row.role!=='lux');
    const scope={anchor:'binary_sensor.fictive_anchor_'+(zone===A?'a':'b'),
      tag:'fictive-label-'+(zone===A?'a':'b'),...rootScope(zone,revision,zoneSnapshot.snapshot_id)};
    const aliases=zoneSnapshot.memberships.map(row=>({member_id:row.id,entity_id:row.id,basis:['direct']}));
    const original=zoneSnapshot.members.map(row=>{
      const stock={id:row.id,name:'Fiktives Mitglied',state:row.state};
      for(const field of ['numeric','unit','brightnessPct'])if(own(row,field))stock[field]=row[field];
      return stock;
    });
    const native_observations={scope,records:zoneSnapshot.members.map(row=>{
      const entity={entity_id:row.id,state:row.state};
      if(own(row,'unit'))entity.attributes={unit_of_measurement:row.unit};
      const record={snapshot_id:scope.snapshot_id,entity};
      for(const field of ['numeric','brightnessPct','source_id','reported_at'])if(own(row,field))record[field]=row[field];
      return {member_id:row.id,record};
    })};
    const stock_zone={id:scope.anchor,tag:scope.tag,name:'Fiktive Zone',presence:'on',members:original};
    const stock_projection={status:'current',zones:[stock_zone],selected:{anchor:scope.anchor,tag:scope.tag}};
    const module_ids=zoneSnapshot.modules.map(row=>row.module_id),assignments=zoneSnapshot.assignments.map(({zone_id,revision,...assignment})=>assignment);
    const stockInput={stock_projection,scope,member_aliases:aliases,module_ids,assignments,native_observations};
    const local=module_id=>({...rootScope(zone,revision,scope.snapshot_id),module_id});
    const ctx={zoneSnapshot,companions,scope,stockInput,original,local};
    const entity_metadata=[{snapshot_id:scope.snapshot_id,member_id:'sensor.reading_lux',entity_id:'sensor.reading_lux',
      device_id:null,device_label:null,domain:'sensor',device_class:'illuminance',label:'Fiktiver Luxsensor',aliases:[],original_target:null}];
    const measurement={scope:local('lighting'),member_id:'sensor.reading_lux',reference_id:options.noLux?null:'selected-lux',
      source_id:'source-fixture',unit:'lx',time_basis:'unix_epoch_us'}, start=1800000000000000;
    ctx.history={request_id:'history-'+zone,context:measurement,window:{start_us:start,end_us:start+20},
      coverage:[{context:measurement,start_us:start,end_us:start+10,status:'covered'},{context:measurement,start_us:start+10,end_us:start+20,status:'unknown'}],
      samples:[{context:measurement,sample_id:'first',timestamp_us:start,status:'recorded',value:0,unit:'lx'},
        {context:measurement,sample_id:'second',timestamp_us:start+10,status:'recorded',value:2,unit:'lx'},
        {context:measurement,sample_id:'last',timestamp_us:start+20,status:'recorded',value:4,unit:'lx'}],carry_in:null};
    ctx.deviceContent={entity_metadata,historyBindings:[{member_id:'sensor.reading_lux',request_id:ctx.history.request_id}]};
    return ctx;
  }
  function otherView(ctx) {
    return compose(fixture.documentFixture(),projectZone(ctx.zoneSnapshot),ctx.companions,
      {stockSnapshotText(member){return 'Fiktive andere Meldung '+member.state;}});
  }
  function selected(ctx,fn,requests,other=[],history=true) {
    const document=fixture.documentFixture(), calls=[], plans=[];
    const prior=document.createElement('section'), old=document.createElement('p');
    old.textContent='Bisherige Ansicht';prior.append(old);
    const input={stockInput:ctx.stockInput,companions:ctx.companions,
      layout:{surface:'settings',slot_id:'hero'},deviceContent:ctx.deviceContent,
      ...(other.length?{otherZoneViews:other}:{}),
      ...(history||requests!==undefined?{appRequests:{...(history?{historyRequests:[ctx.history]}:{}),
        ...(requests!==undefined?{templateRequests:requests}:{}),
        ...(ctx.nativeInventoryRequests?{nativeInventoryRequests:ctx.nativeInventoryRequests}:{})}}:{})};
    const result=fn(document,input,{plan(surface,declarations){plans.push({surface,declarations});return plan(surface,declarations);},
      stockSnapshotText(member){assert.ok(ctx.original.includes(member));calls.push(member);return 'Original '+member.id+' '+String(member.state);}});
    assert.equal(result.status,'assembled');
    assert.equal(plans.length,1);
    assert.deepEqual(prior.children,[old]);assert.equal(prior.parentNode,null);
    const view=result.appView.zoneViews[0];
    assert.strictEqual(result.assembly.preview.placements.find(slot=>slot.id==='hero').content,view.element);
    assert.equal(calls.length>0,true);
    return {result,view,document,calls,plans};
  }
  function compare(old,next,sharedIds=null) {
    assert.deepEqual(data(next.result),data(old.result));
    const expected=tree(old.result.assembly.element);
    assert.deepEqual(tree(next.result.assembly.element,true),sharedIds===null?expected:
      expectedPairedSharedBadgeTree(expected,next.result.appView,sharedIds));
    assert.deepEqual(next.calls.map(x=>x.id),old.calls.map(x=>x.id));
    assert.deepEqual(next.result.appView.zoneViews[0].moduleViews,old.result.appView.zoneViews[0].moduleViews);
    assert.deepEqual(next.result.appView.zoneViews[0].projection,old.result.appView.zoneViews[0].projection);
  }
  function assertOffer(view,module_id,role,proposal) {
    const card=cards(view).find(n=>n.getAttribute('data-module-id')===module_id);
    assert.ok(card);
    const rows=offers(card).filter(row=>row.getAttribute('data-template-role')===role);
    assert.equal(rows.length,1);
    const node=rows[0];assert.strictEqual(node.parentNode,card);
    assert.equal(node.getAttribute('data-template-id'),proposal.template_id);
    assert.equal(node.getAttribute('data-template-version'),String(proposal.template_version));
    assert.ok(node.textContent.includes(proposal.label));
    assert.ok(node.textContent.includes('Keine eingerichtete Regel, keine Übernahme oder Ausführung.'));
    assert.ok(node.textContent.includes('keine Werte vorgegeben'));
    for(const row of [...proposal.required_references,...proposal.optional_references]){
      assert.ok(node.textContent.includes(row.reference_id));assert.ok(node.textContent.includes(row.report_member_id));
    }
    for(const p of proposal.expected_parameters)assert.ok(node.textContent.includes(p.purpose));
    assert.ok(walk(node).every(e=>!['button','input','select','form','a','script','textarea'].includes(e.tagName.toLowerCase())));
    assert.ok(walk(node).every(e=>attrs(e).every(([key])=>key.startsWith('data-template-'))));
    return node;
  }
  test('N3 T1: omitted/empty/covered/unknown/conflicting or missing declaration remains exact old pane',()=>{
    const c=context(A,{coverage:'passt'});
    for(const requests of [undefined,null,[],[roleRequest(c.local('lighting'),'light','passt')],
      [roleRequest(c.local('lighting'),'light','unklar')],[roleRequest(c.local('lighting'),'light','belegte Lücke')],
      [roleRequest(c.local('lighting'),'light',null)],[roleRequest(c.local('overview'),'lux','belegte Lücke')]]){
      const old=selected(c,priorVertical,requests),next=selected(c,vertical,requests);
      compare(old,next);assert.equal(offers(next.result.assembly.element).length,0);
    }
    // Existing native disabled automation remains a configured definition;
    // actual supplied compatible coverage is independent of its reported off.
    const scope=rootScope(c.scope.zone_id,c.scope.revision,c.scope.snapshot_id);
    const rule_id='existing-reading-rule',native={snapshot_id:scope.snapshot_id,kind:'automation',
      native_id:rule_id,native_revision:2,label:'Vorhandene fiktive kompatible Regel',
      aliases:[],reported_state:'off',original_target:null,enabled:false};
    c.nativeInventoryRequests=[{request_id:'existing-disabled',scope,records:[native],
      associations:[{scope,kind:'automation',native_id:rule_id}],
      rule_links:[{scope:c.local('lighting'),native_id:rule_id,native_revision:2}]}];
    const compatible=[roleRequest(c.local('lighting'),'light','passt')];
    const offOld=selected(c,priorVertical,compatible),offNew=selected(c,vertical,compatible);
    compare(offOld,offNew);
    const existing=offNew.result.appView.nativeInventories.entries[0].result.automations[0];
    assert.equal(existing.native.enabled,false);assert.equal(existing.native.reported_state,'off');
    assert.equal(offNew.result.appView.templateOffers.entries[0].result.reason,'COVERAGE_MATCHES');
    assert.equal(offers(offNew.view.element).length,0);
    const missing=context(A,{noLux:true});
    const req=[roleRequest(missing.local('lighting'),'light')];
    const old=selected(missing,priorVertical,req,[],false),next=selected(missing,vertical,req,[],false);
    compare(old,next);assert.equal(offers(next.view.element).length,1);
    assert.equal(next.result.appView.templateOffers.entries[0].result.proposal.optional_references.length,0);
  });
  test('N3 T2: genuine App proposal on exact A modules, Lux zero optional, B not appended, same graph/params/W08/Devices/history',()=>{
    const a=context(A),b=context(B),unselected=otherView(b),before=tree(unselected.element);
    const req=[roleRequest(a.local('overview'),'presence'),roleRequest(a.local('lighting'),'light'),
      roleRequest(b.local('lighting'),'light')];
    const old=selected(a,priorVertical,req,[unselected]),next=selected(a,vertical,req,[unselected]);
    compare(old,next,['light.reading','sensor.reading_lux']);assert.strictEqual(next.result.appView.zoneViews[1],unselected);assert.deepEqual(tree(unselected.element),before);
    const entries=next.result.appView.templateOffers.entries;
    assert.equal(entries.length,3);assert.equal(offers(next.view.element).length,2);
    const presence=entries[0].result.proposal,light=entries[1].result.proposal;
    assert.equal(presence.template_id,'presence-with-followup');assert.equal(light.template_id,'presence-driven-light');
    assert.equal(next.view.moduleViews.find(row=>row.scope.module_id==='overview').ruleProjection,null);
    assert.ok(Object.values(next.view.moduleViews.find(row=>row.scope.module_id==='overview').parameterProjections).every(x=>x===null));
    assert.equal(next.view.projection.members.find(row=>row.id==='sensor.reading_lux').numeric,0);
    assert.equal(light.optional_references.length,1);assert.equal(light.optional_references[0].role,'lux');
    assertOffer(next.view,'overview','presence',presence);assertOffer(next.view,'lighting','light',light);
    assert.equal(next.result.device_content_status,'included');
    assert.ok(next.result.assembly.element.textContent.includes('Letzter aufgezeichneter Messpunkt'));
    assert.equal(offers(unselected.element).length,0);
  });
  test('N3 T3: A→B→A selection contexts, same relative module IDs, different typed zone revisions',()=>{
    const a=context(A),b=context(B);
    const requestA=[roleRequest(a.local('overview'),'presence')];
    const previousA=selected(a,vertical,requestA),before=tree(previousA.result.assembly.element);
    const priorB=selected(b,priorVertical,[roleRequest(b.local('lighting'),'light')]);
    const currentB=selected(b,vertical,[roleRequest(b.local('lighting'),'light')]);
    compare(priorB,currentB);
    assert.equal(offers(currentB.view.element).length,1);
    assertOffer(currentB.view,'lighting','light',currentB.result.appView.templateOffers.entries[0].result.proposal);
    assert.equal(offers(previousA.view.element).length,1);assert.deepEqual(tree(previousA.result.assembly.element),before);
    const newA=selected(a,vertical,[]);
    assert.equal(offers(newA.view.element).length,0);
    assert.notStrictEqual(newA.view.element,previousA.view.element);
  });
  function helperContext(reportPresent=false){
    const def=clone(w04.zone_definition),raw=clone(w04.native_snapshot);
    def.memberships=def.memberships.map(row=>({...row,basis:['direct']}));
    // The original W04 fixture intentionally has no report from its declared
    // presence member. Its actual native anchor is a separate observation and
    // cannot satisfy that role. The explicit second fixture supplies the
    // missing declared report, not a fallback or a reconstructed value.
    const ref=def.assignments.find(row=>row.role==='presence'&&row.module_id===null);
    const reporter=def.memberships.find(row=>row.member_id===ref.report_member_id);
    assert.ok(reporter);assert.equal(raw.records.some(row=>row.entity.entity_id===reporter.entity_id),false);
    if(reportPresent)raw.records.push({snapshot_id:raw.snapshot_id,entity:{entity_id:reporter.entity_id,state:'off'}});
    const T=w04.fixture_asserted_links.timer_start,scope={anchor:'binary_sensor.fictional_w04_anchor',tag:'fictitious-w04',
      zone_id:def.zone_id,revision:def.revision,snapshot_id:raw.snapshot_id};
    raw.records=raw.records.map(record=>({...record,source_id:'fictive-source',reported_at:'2030-01-01T10:00:00Z',
      ...(record.entity.entity_id===T.duration_helper_entity_id?{entity:{...record.entity,attributes:{...record.entity.attributes,min:0,max:30,step:1}}}:{})}));
    const members=def.memberships.map(alias=>{
      const record=raw.records.find(row=>row.entity.entity_id===alias.entity_id),stock={id:alias.entity_id,name:'Fiktiv'};
      if(record){stock.state=record.entity.state;
        if(own(record.entity.attributes??{},'unit_of_measurement'))stock.unit=record.entity.attributes.unit_of_measurement;
        for(const key of ['numeric','brightnessPct'])if(own(record,key))stock[key]=record[key];}
      return stock;
    });
    const zone={id:scope.anchor,tag:scope.tag,name:'Fiktive W04-Zone',presence:'on',members};
    const stock_projection={status:'current',zones:[zone],selected:{anchor:scope.anchor,tag:scope.tag}};
    const registryRows=def.memberships.map((alias,i)=>({id:(i+1).toString(16).padStart(32,'0'),
      entity_id:alias.entity_id,labels:[scope.tag],disabled_by:null,hidden_by:null}));
    const anchorRegistryRow={id:'000000000000000000000000000000ff',entity_id:scope.anchor,
      labels:[scope.tag,'fictitious-habitus'],disabled_by:null,hidden_by:null};
    const preparation=prepareAliases({stock_projection,stock_snapshot_id:scope.snapshot_id,scope,
      registry:{snapshot_id:scope.snapshot_id,labels:[{label_id:scope.tag}],entities:[anchorRegistryRow,...registryRows]},
      zone_mappings:[{zone_id:scope.zone_id,label_id:scope.tag}],alias_policy:{fallback:null,
        persisted:def.memberships.map((m,i)=>({registry_id:registryRows[i].id,member_id:m.member_id}))}});
    assert.equal(preparation.status,'prepared');
    const native_observations={scope,records:raw.records.map(record=>({
      member_id:def.memberships.find(m=>m.entity_id===record.entity.entity_id).member_id,record}))};
    const presenceAnchor={scope:preparation.scope,anchor_registry_row:anchorRegistryRow,
      alias:{member_id:'registry:'+anchorRegistryRow.id,entity_id:scope.anchor},
      record:{snapshot_id:scope.snapshot_id,entity:{entity_id:scope.anchor,state:'off'},source_id:'fictive-anchor'}};
    const input={scopeAliasInput:{preparation,module_ids:def.module_ids,assignments:def.assignments,native_observations,presenceAnchor},
      companions:{ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs},layout:{surface:'settings',slot_id:'hero'},
      deviceContent:{},helperMetadata:[{scope:T.scope,module_role:w04.parameterInputs[0].module_role,references:[
        {rule_id:T.rule_id,rule_revision:T.rule_revision,reference_parameter_id:T.duration_reference_parameter_id,
          helper_id:T.duration_helper_entity_id,helper_kind:'input_number',own_unit:'min'},
        {rule_id:T.rule_id,rule_revision:T.rule_revision,reference_parameter_id:T.target_reference_parameter_id,
          helper_id:T.timer_entity_id,helper_kind:'timer',own_unit:null}],nativeSnapshot:raw}],
      appRequests:{templateRequests:[roleRequest(T.scope,'presence')]}};
    return {input,members};
  }
  test('N3 T4: actual W04 helper metadata / native anchor / Devices and old rule preserved, only original card proposal appended',()=>{
    function run(fn,{input,members}){
      const document=fixture.documentFixture(),calls=[];
      const result=fn(document,input,{plan,stockSnapshotText(m){assert.ok(members.includes(m));calls.push(m);return 'Original '+m.state;}});
      assert.equal(result.status,'assembled');return {result,view:result.appView.zoneViews[0],calls};
    }
    for(const present of [false,true]){
      const ctx=helperContext(present),before=run(priorVertical,ctx),after=run(vertical,ctx);
      compare(before,after);
      assert.equal(after.result.helper_metadata_status.status,'included');assert.equal(after.result.device_content_status,'included');
      assert.equal(offers(after.view.element).length,present?1:0);
      const entry=after.result.appView.templateOffers.entries[0];
      if(present)assertOffer(after.view,entry.scope.module_id,'presence',entry.result.proposal);
      else assert.equal(entry.result.reason,'REQUIRED_REFERENCES_UNAVAILABLE');
      assert.ok(cls(after.view.element,'ps-native-helper-meta').length===1);
      assert.ok(cls(after.view.element,'ps-module-detail__native-zone-occupancy').length===1);
    }
  });
  test('N3 T5: actual detached App result, literal text, repeat / malformed scoped copy / foreign view / duplicate hold',()=>{
    const a=context(A),b=context(B),reason='<b>Fiktiver & wörtlicher Grund</b>';
    function detached(){
      const doc=fixture.documentFixture();
      const make=ctx=>compose(doc,projectZone(ctx.zoneSnapshot),ctx.companions,{stockSnapshotText(m){return String(m.state);}});
      const view=make(a),foreign=make(b);
      const actual=app({snapshot_id:a.scope.snapshot_id,zoneViews:[view,foreign],
        templateRequests:[roleRequest(a.local('lighting'),'light','belegte Lücke','literal-reason',reason)]});
      return {doc,view,foreign,actual};
    }
    const valid=detached();assert.equal(append(valid.doc,valid.actual,valid.view),1);
    const node=offers(valid.view.element)[0];assert.ok(node.textContent.includes(reason));
    assert.ok(walk(node).every(row=>row.tagName!=='b'));
    const count=valid.doc.created.length;assert.equal(append(valid.doc,valid.actual,valid.view),0);assert.equal(valid.doc.created.length,count);
    assert.equal(append(valid.doc,valid.actual,valid.foreign),0);
    const mutations=[
      e=>({...e,status:'coverage_conflict'}),e=>({...e,scope:{...e.scope,revision:'7'}}),
      e=>({...e,module_role:'presence'}),e=>({...e,declaredCoverage:null}),
      e=>({...e,moduleRuleCoverage:null}),
      e=>({...e,result:{...e.result,module_role:'presence'}}),
      e=>({...e,result:{...e.result,reason:'COVERAGE_UNCLEAR'}}),
      e=>({...e,result:{...e.result,proposal:{...e.result.proposal,user_review_required:false}}}),
      e=>({...e,result:{...e.result,proposal:{...e.result.proposal,metadata_only:false}}}),
    ];
    for(const mutation of mutations){
      const {doc,view,actual}=detached(),before=tree(view.element),created=doc.created.length;
      const forged={...actual,templateOffers:{status:'provided',entries:[mutation(actual.templateOffers.entries[0])]}};
      assert.equal(append(doc,forged,view),0);assert.deepEqual(tree(view.element),before);assert.equal(doc.created.length,created);
    }
    for(const duplicate of [true,false]){
      const {doc,view,actual}=detached(),e=actual.templateOffers.entries[0],created=doc.created.length;
      const entries=[e,duplicate?e:{...e,request_id:'different-but-same-role'}];
      assert.equal(append(doc,{...actual,templateOffers:{status:'provided',entries}},view),0);
      assert.equal(doc.created.length,created);
    }
    const separate=detached();assert.equal(append(separate.doc,separate.actual,{...separate.view}),0);
    assert.equal(offers(separate.view.element).length,0);
  });
  test('N3 T6: duplicate and nonexistent App scope requests still rejected by actual App before selected assembly',()=>{
    const c=context(A),r=roleRequest(c.local('lighting'),'light');
    for(const requests of [[r,r],[r,{...r,request_id:'duplicate-semantic'}],
      [{...r,scope:{...r.scope,zone_id:'not-supplied'}}]]){
      for(const fn of [priorVertical,vertical]){
        const doc=fixture.documentFixture();
        assert.throws(()=>fn(doc,{stockInput:c.stockInput,companions:c.companions,
          layout:{surface:'settings',slot_id:'hero'},appRequests:{templateRequests:requests}},
          {plan(){assert.fail('layout must not run');},stockSnapshotText(m){return m.state;}}),TypeError);
        assert.equal(doc.created.filter(row=>row.className===CLASS).length,0);
      }
    }
  });
}
