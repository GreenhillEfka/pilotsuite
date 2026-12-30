import test from 'node:test';
import assert from 'node:assert/strict';

export function registerNativeAnchorVerticalTests({v5,v6,prepareAliases,resolveOccupancy,fixture,w04,plan}){
  const A='zone-reading-room',SNAP='snapshot-17',REV=7;
  const X='sensor.reading_lux',P='binary_sensor.presence_group',M='binary_sensor.motion',L='light.reading',AUX='sensor.other_lux';
  const ANCHOR='binary_sensor.synthetic_root_anchor',TAG='synthetic_native_label';
  const ANCHOR_STABLE='000000000000000000000000000000ff',ANCHOR_MEMBER='registry:'+ANCHOR_STABLE;
  const nativeIds=new Map([[X,'sensor.synthetic_native_lux'],[P,'binary_sensor.synthetic_native_report'],
    [M,'binary_sensor.synthetic_native_motion'],[L,'light.synthetic_native_light'],[AUX,'sensor.synthetic_native_other']]);
  function stockContext({nativeHelper=false}={}){
    let ordinaryScope,definition,records,companions;
    if(nativeHelper){
      ordinaryScope=w04.scope;
      definition=w04.zone_definition;
      records=w04.native_snapshot.records;
      companions={ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs};
    }else{
      const {zoneSnapshot,...rest}=fixture.inputFixture(A,REV);
      ordinaryScope={zone_id:A,revision:REV,snapshot_id:SNAP};
      definition={zone_id:A,revision:REV,
        memberships:zoneSnapshot.memberships.map(m=>({member_id:m.id,entity_id:nativeIds.get(m.id),basis:['direct']})),
        module_ids:zoneSnapshot.modules.map(m=>m.module_id),
        assignments:zoneSnapshot.assignments.map(({zone_id,revision,...assignment})=>assignment)};
      records=zoneSnapshot.members.map(m=>{
        const entity={entity_id:nativeIds.get(m.id),state:m.id===P?'on':m.state};
        if(Object.hasOwn(m,'unit'))entity.attributes={unit_of_measurement:m.unit};
        const raw={snapshot_id:SNAP,entity};
        for(const f of ['numeric','brightnessPct'])if(Object.hasOwn(m,f))raw[f]=m[f];
        return raw;
      });
      companions=rest;
    }
    const byEntity=new Map(records.map(row=>[row.entity.entity_id,row]));
    const members=definition.memberships.map(m=>{
      const row={id:m.entity_id,name:'Fiktives Mitglied'},raw=byEntity.get(m.entity_id);
      if(raw){
        row.state=raw.entity.state;
        if(raw.entity.attributes&&Object.hasOwn(raw.entity.attributes,'unit_of_measurement'))row.unit=raw.entity.attributes.unit_of_measurement;
        for(const f of ['numeric','brightnessPct'])if(Object.hasOwn(raw,f))row[f]=raw[f];
      }
      return row;
    });
    const zone={id:ANCHOR,tag:TAG,name:'Fiktive Zone',presence:'on',members};
    const scope={anchor:ANCHOR,tag:TAG,...ordinaryScope};
    const stock_projection={status:'current',zones:[zone],selected:{anchor:ANCHOR,tag:TAG}};
    const memberRows=definition.memberships.map((m,i)=>({id:(i+1).toString(16).padStart(32,'0'),
      entity_id:m.entity_id,labels:[TAG],disabled_by:null,hidden_by:null}));
    const anchor={id:ANCHOR_STABLE,entity_id:ANCHOR,labels:[TAG,'synthetic_habitus_zone'],disabled_by:null,hidden_by:null};
    const aliasInput={stock_projection,stock_snapshot_id:scope.snapshot_id,scope,registry:{snapshot_id:scope.snapshot_id,
      labels:[{label_id:TAG}],entities:[anchor,...memberRows]},zone_mappings:[{zone_id:scope.zone_id,label_id:TAG}],
      alias_policy:{fallback:null,persisted:definition.memberships.map((m,i)=>({registry_id:memberRows[i].id,member_id:m.member_id}))}};
    const preparation=prepareAliases(aliasInput);assert.equal(preparation.status,'prepared');
    assert.strictEqual(preparation.anchor_registry_row,anchor);
    assert.ok(!preparation.registry_member_links.some(link=>link.registry_row===anchor));
    const stockInput={stock_projection,scope,member_aliases:definition.memberships,module_ids:definition.module_ids,assignments:definition.assignments};
    const doc=fixture.documentFixture(),old=doc.createElement('section'),existing=doc.createElement('p');
    existing.textContent='Bisherige Ansicht';old.append(existing);
    return {doc,old,existing,scope,preparation,stockInput,companions,members,zone,anchor,definition,nativeHelper};
  }
  const memberCount=ctx=>ctx.members.length;
  const walk=node=>[node,...node.children.flatMap(walk)];
  const counters=ctx=>[ctx.doc.created.length,ctx.doc.appendCalls.length];
  const oldUntouched=ctx=>{assert.equal(ctx.old.parentNode,null);assert.deepEqual(ctx.old.children,[ctx.existing]);assert.strictEqual(ctx.existing.parentNode,ctx.old);assert.equal(ctx.existing.textContent,'Bisherige Ansicht');};
  function block(ctx,{alias={member_id:ANCHOR_MEMBER,entity_id:ANCHOR},record,scope=ctx.preparation.scope,row=ctx.anchor}={}){
    return {scope,anchor_registry_row:row,alias,...(record===undefined?{}:{record})};
  }
  function raw(ctx,state,extra={}){
    return {snapshot_id:ctx.scope.snapshot_id,entity:{entity_id:ANCHOR,state},
      source_id:'synthetic-explicit-anchor-source',reported_at:'2030-01-01T10:00:00Z',...extra};
  }
  function invoking(ctx,{fn=v6,presenceAnchor,manual=false,deviceContent,helperMetadata}={}){
    const calls=[],plans=[];
    const aliasInput={preparation:ctx.preparation,module_ids:ctx.definition.module_ids,assignments:ctx.definition.assignments,
      ...(presenceAnchor===undefined?{}:{presenceAnchor})};
    const input={companions:ctx.companions,layout:{surface:'settings',slot_id:'hero'},
      ...(manual?{stockInput:ctx.stockInput}:{scopeAliasInput:aliasInput}),
      ...(deviceContent===undefined?{}:{deviceContent}),...(helperMetadata===undefined?{}:{helperMetadata})};
    const options={stockSnapshotText(row){assert.ok(ctx.members.includes(row));calls.push(row);return 'Original '+row.id+' '+String(row.state);},
      plan(surface,declarations){plans.push({surface,declarations});return plan(surface,declarations);}};
    return {input,options,calls,plans,run:()=>fn(ctx.doc,input,options)};
  }
  function selected(result,ctx,call){
    assert.equal(result.status,'assembled');assert.equal(result.reason,null);
    assert.equal(call.plans.length,1);const view=result.appView.zoneViews[0];
    assert.strictEqual(result.assembly.preview.view,view);
    assert.strictEqual(view.element.parentNode,result.assembly.element);assert.equal(result.assembly.element.parentNode,null);
    assert.equal(view.projection.memberships.length,memberCount(ctx));
    assert.equal(result.appView.houseState.members.length,memberCount(ctx));
    assert.ok(!view.projection.memberships.some(m=>m.id===ANCHOR_MEMBER));
    assert.ok(!view.projection.members.some(m=>m.id===ANCHOR_MEMBER));
    assert.ok(!call.calls.some(m=>m.id===ANCHOR));
    assert.strictEqual(ctx.preparation.anchor_registry_row,ctx.anchor);
    const devices=result.assembly.preview.placements.find(p=>p.id==='devices');
    if(devices)assert.ok(!walk(devices.content).some(e=>e.getAttribute('data-member-id')===ANCHOR_MEMBER));
    oldUntouched(ctx);return view;
  }
  const ordinary=p=>Object.fromEntries(Object.entries(p).filter(([k])=>k!=='presence_anchor_report'));
  function caption(view,expectedStatus,expectedText){
    const cards=walk(view.element).filter(e=>e.className==='ps-module-detail__native-zone-occupancy');
    assert.equal(cards.length,1);const c=cards[0];
    assert.equal(c.getAttribute('data-native-occupancy-status'),expectedStatus);
    const labels=c.children.filter(e=>e.className==='ps-module-detail__status');
    assert.equal(labels.length,1);assert.equal(labels[0].textContent,expectedText);
    assert.ok(c.textContent.includes('Native Zonenanwesenheit (HA-Meldung)'));
  }
  function noHandoff(before,ctx,call,result,reason){
    assert.equal(result.status,'hold');assert.equal(result.reason,reason);assert.equal(result.appView,null);assert.equal(result.assembly,null);
    assert.deepEqual(counters(ctx),before);assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);oldUntouched(ctx);
  }

  test('A1 omitted optional anchor handoff: current alias/manual remain exact V5 legacy shape with optional devices',()=>{
    for(const manual of [true,false]){
      const a=stockContext(),b=stockContext();
      const old=invoking(a,{fn:v5,manual,deviceContent:{}}),current=invoking(b,{manual,deviceContent:{}});
      const previous=old.run(),next=current.run(),ov=selected(previous,a,old),nv=selected(next,b,current);
      assert.deepEqual(Object.keys(next),Object.keys(previous));
      assert.ok(!Object.hasOwn(nv.projection,'presence_anchor_report'));
      assert.deepEqual(resolveOccupancy(nv.projection),{declared:false});
      assert.equal(walk(nv.element).filter(e=>e.className==='ps-module-detail__native-zone-occupancy').length,0);
      assert.deepEqual(nv.projection,ov.projection);
      assert.equal(next.assembly.element.textContent,previous.assembly.element.textContent);
      assert.deepEqual(next.appView.houseState,previous.appView.houseState);
      assert.deepEqual(current.calls.map(r=>r.id),old.calls.map(r=>r.id));
    }
  });

  test('A2 qualified native anchor off or on with ordinary known report on and original Stock badge on stays separate, existing local roster/Devices unchanged',()=>{
    const legacyCtx=stockContext(),legacy=invoking(legacyCtx,{deviceContent:{}}),old=legacy.run(),oldView=selected(old,legacyCtx,legacy);
    for(const state of ['off','on']){
      const ctx=stockContext(),record=raw(ctx,state),before=JSON.stringify(record);
      const call=invoking(ctx,{presenceAnchor:block(ctx,{record}),deviceContent:{}}),result=call.run(),view=selected(result,ctx,call);
      const occupancy=resolveOccupancy(view.projection);
      assert.equal(occupancy.declared,true);assert.equal(occupancy.id,ANCHOR_MEMBER);assert.equal(occupancy.status,'reported');assert.equal(occupancy.display_state,state);
      caption(view,'reported',state==='on'?'Anwesenheit gemeldet':'Keine Anwesenheit gemeldet');
      assert.strictEqual(occupancy.report,view.projection.presence_anchor_report.report);
      assert.equal(occupancy.report.state,state);assert.equal(occupancy.report.source_id,record.source_id);
      assert.equal(occupancy.report.reported_at,record.reported_at);
      assert.deepEqual(ordinary(view.projection),oldView.projection);
      assert.equal(view.projection.presence.report_member_id,P);assert.equal(view.projection.members.find(m=>m.id===P).state,'on');
      assert.equal(ctx.zone.presence,'on');assert.equal(ctx.preparation.registry_member_links.length,5);
      assert.equal(result.device_content_status,'included');
      const house=result.appView.houseState.zones.find(z=>z.zone_id===ctx.scope.zone_id);
      assert.deepEqual(house.native_zone_occupancy,{source:'native_anchor',status:'reported',display_state:state,report:occupancy.report});
      assert.strictEqual(house.native_zone_occupancy.report,occupancy.report);
      assert.equal(JSON.stringify(record),before);
    }
  });

  test('A3 explicit no alias, absent raw report and explicit null remain authoritative neutral despite ordinary on; unknown/unavailable no fallback',()=>{
    const rows=[
      {alias:null,record:undefined,status:'not_supplied',id:null},
      {alias:null,record:null,status:'not_supplied',id:null},
      {alias:{member_id:ANCHOR_MEMBER,entity_id:ANCHOR},record:undefined,status:'not_supplied',id:ANCHOR_MEMBER},
      {alias:{member_id:ANCHOR_MEMBER,entity_id:ANCHOR},record:null,status:'not_supplied',id:ANCHOR_MEMBER},
      {state:'unknown',status:'unknown',id:ANCHOR_MEMBER},
      {state:'unavailable',status:'unavailable',id:ANCHOR_MEMBER},
      {state:null,status:'unknown',id:ANCHOR_MEMBER}
    ];
    for(const item of rows){
      const ctx=stockContext();
      const opts=Object.hasOwn(item,'state')?{record:raw(ctx,item.state)}:{alias:item.alias,record:item.record};
      const call=invoking(ctx,{presenceAnchor:block(ctx,opts)}),result=call.run(),view=selected(result,ctx,call);
      const occupancy=resolveOccupancy(view.projection);
      assert.equal(occupancy.declared,true);assert.equal(occupancy.id,item.id);assert.equal(occupancy.status,item.status);
      assert.equal(occupancy.display_state,null);
      caption(view,item.status,item.status==='unavailable'?'Native Zonenmeldung nicht verfügbar':item.status==='not_supplied'?'Keine native Zonenmeldung vorgelegt':'Native Zonenanwesenheit unbekannt');
      assert.equal(view.projection.presence.status,'known');assert.equal(view.projection.members.find(m=>m.id===P).state,'on');
      const h=result.appView.houseState.zones.find(z=>z.zone_id===ctx.scope.zone_id);
      assert.deepEqual(h.native_zone_occupancy,{source:'native_anchor',status:item.status,display_state:null,report:null});
    }
  });

  test('A4 explicit native observation absent optional provenance remains absent canonical null, not synthesized from badge/other attributes',()=>{
    const ctx=stockContext(),record={snapshot_id:ctx.scope.snapshot_id,entity:{entity_id:ANCHOR,state:'off',last_updated:'synthetic-observation-do-not-use'}};
    const explicitId='externally-declared-persisted-anchor-report';
    const call=invoking(ctx,{presenceAnchor:block(ctx,{alias:{member_id:explicitId,entity_id:ANCHOR},record})}),result=call.run(),view=selected(result,ctx,call);
    const occupancy=resolveOccupancy(view.projection);
    assert.equal(occupancy.id,explicitId);assert.ok(!view.projection.memberships.some(m=>m.id===explicitId));
    assert.equal(occupancy.report.state,'off');assert.equal(occupancy.report.source_id,null);assert.equal(occupancy.report.reported_at,null);
  });

  test('A5 selected anchor context wrong typed scope/row/alias entity neutral held before Host/DOM; core actual raw/collision contradictions reject no prior pane work',()=>{
    const holds=[
      c=>block(c,{scope:{...c.scope,revision:String(c.scope.revision)}}),
      c=>block(c,{scope:{...c.scope,snapshot_id:'wrong-snapshot'}}),
      c=>block(c,{scope:{...c.scope,tag:'wrong-tag'}}),
      c=>block(c,{row:{...c.anchor}}),
      c=>block(c,{alias:{member_id:ANCHOR_MEMBER,entity_id:'binary_sensor.foreign_anchor'}}),
      c=>block(c,{alias:{member_id:'registry:000000000000000000000000000000aa',entity_id:ANCHOR}}),
    ];
    for(const choose of holds){
      const ctx=stockContext(),before=counters(ctx),call=invoking(ctx,{presenceAnchor:choose(ctx),deviceContent:{}}),result=call.run();
      noHandoff(before,ctx,call,result,'STOCK_PRESENCE_ANCHOR_CONTEXT_MISMATCH');
      assert.equal(result.device_content_status,null);
    }
    const reject=[
      c=>block(c,{record:raw(c,'off',{snapshot_id:'wrong-token'})}),
      c=>block(c,{record:raw(c,'off',{entity:{entity_id:'binary_sensor.other',state:'off'}})}),
      c=>block(c,{alias:{member_id:P,entity_id:ANCHOR},record:raw(c,'off')}),
      c=>block(c,{alias:null,record:raw(c,'off')}),
      c=>block(c,{alias:{member_id:ANCHOR_MEMBER,entity_id:ANCHOR},record:{snapshot_id:c.scope.snapshot_id,entity:{entity_id:ANCHOR,state:7}}})
    ];
    for(const choose of reject){
      const ctx=stockContext(),before=counters(ctx),call=invoking(ctx,{presenceAnchor:choose(ctx),deviceContent:{}});
      assert.throws(call.run,TypeError);
      assert.deepEqual(counters(ctx),before);assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);oldUntouched(ctx);
    }
    console.log('A5 linkage/core rejects',holds.length,reject.length);
  });

  test('A6 explicit anchor with real same-card helper and optional Devices remains one shared actual App/pane, ordinary helper/members and report refs unchanged',()=>{
    const ctx=stockContext({nativeHelper:true}),t=w04.fixture_asserted_links.timer_start,params=w04.parameterInputs[0];
    const nativeSnapshot={snapshot_id:ctx.scope.snapshot_id,records:w04.native_snapshot.records.map(r=>
      r.entity.entity_id===t.duration_helper_entity_id?{...r,entity:{...r.entity,attributes:{...r.entity.attributes,min:0,max:30,step:1}}}:r)};
    const request={scope:t.scope,module_role:params.module_role,references:[
      {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.duration_reference_parameter_id,
        helper_id:t.duration_helper_entity_id,helper_kind:'input_number',own_unit:'min'},
      {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.target_reference_parameter_id,
        helper_id:t.timer_entity_id,helper_kind:'timer',own_unit:null}
    ],nativeSnapshot};
    const call=invoking(ctx,{presenceAnchor:block(ctx,{record:raw(ctx,'off')}),helperMetadata:[request],deviceContent:{}});
    const result=call.run(),view=selected(result,ctx,call),occupancy=resolveOccupancy(view.projection);
    assert.equal(occupancy.display_state,'off');caption(view,'reported','Keine Anwesenheit gemeldet');
    assert.equal(result.device_content_status,'included');assert.equal(result.helper_metadata_status.status,'included');
    assert.equal(walk(view.element).filter(e=>e.className==='ps-native-helper-meta').length,1);
    assert.equal(view.projection.memberships.length,w04.zone_definition.memberships.length);
    assert.equal(result.appView.houseState.members.length,w04.zone_definition.memberships.length);
    assert.equal(view.projection.presence.status,'unavailable'); // existing ordinary designated report absent
    assert.deepEqual(result.assembly.preview.placements.map(p=>p.id),['hero','devices']);
  });
}
