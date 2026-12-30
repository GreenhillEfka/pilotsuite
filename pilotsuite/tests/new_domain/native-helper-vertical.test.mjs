import test from 'node:test';
import assert from 'node:assert/strict';

export function registerNativeHelperVerticalTests({v4,v5,prepareAliases,fixture,w04,plan}){
  const A=w04.scope.zone_id,REV=w04.scope.revision,SNAP=w04.scope.snapshot_id;
  const PRES=w04.fixture_asserted_links.timer_start,PARAM=w04.parameterInputs[0];
  const TIMER=PRES.timer_entity_id,NUMBER=PRES.duration_helper_entity_id;
  const ANCHOR='binary_sensor.synthetic_fixture_root',TAG='synthetic_native_label';
  function context(){
    const def=w04.zone_definition,source=w04.native_snapshot;
    const records=new Map(source.records.map(r=>[r.entity.entity_id,r]));
    const members=def.memberships.map(alias=>{
      const row={id:alias.entity_id,name:'Fiktive Beschreibung'};
      const raw=records.get(alias.entity_id);
      if(raw){
        row.state=raw.entity.state;
        if(Object.hasOwn(raw.entity,'attributes')&&Object.hasOwn(raw.entity.attributes,'unit_of_measurement'))row.unit=raw.entity.attributes.unit_of_measurement;
        for(const f of ['numeric','brightnessPct'])if(Object.hasOwn(raw,f))row[f]=raw[f];
      }
      return row;
    });
    const zone={id:ANCHOR,tag:TAG,name:'Fiktive Zone',presence:null,members};
    const scope={anchor:ANCHOR,tag:TAG,zone_id:A,revision:REV,snapshot_id:SNAP};
    const stock_projection={status:'current',zones:[zone],selected:{anchor:ANCHOR,tag:TAG}};
    const stockInput={stock_projection,scope,member_aliases:def.memberships,module_ids:def.module_ids,assignments:def.assignments};
    const companions={ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs};
    // Optional raw metadata has an explicit caller-supplied same-report
    // envelope; no metadata generated from the current configured value.
    const nativeSnapshot={snapshot_id:SNAP,records:source.records.map(r=>r.entity.entity_id===NUMBER?
      {...r,entity:{...r.entity,attributes:{...r.entity.attributes,min:0,max:30,step:1}}}:r)};
    const request={scope:PRES.scope,module_role:PARAM.module_role,references:[
      {rule_id:PRES.rule_id,rule_revision:PRES.rule_revision,reference_parameter_id:PRES.duration_reference_parameter_id,
        helper_id:NUMBER,helper_kind:'input_number',own_unit:'min'},
      {rule_id:PRES.rule_id,rule_revision:PRES.rule_revision,reference_parameter_id:PRES.target_reference_parameter_id,
        helper_id:TIMER,helper_kind:'timer',own_unit:null}
    ],nativeSnapshot};
    const doc=fixture.documentFixture(),old=doc.createElement('section'),existing=doc.createElement('p');
    existing.textContent='Bisherige Ansicht';old.append(existing);
    return {doc,old,existing,stockInput,companions,members,request,zone};
  }
  function alias(ctx,{mismatch=false}={}){
    const scope=ctx.stockInput.scope,def=w04.zone_definition;
    const registryMemberRows=def.memberships.map((m,i)=>({id:(i+1).toString(16).padStart(32,'0'),
      entity_id:m.entity_id,labels:[TAG],disabled_by:null,hidden_by:null}));
    const anchor={id:'000000000000000000000000000000ff',entity_id:ANCHOR,labels:[TAG],disabled_by:null,hidden_by:null};
    return prepareAliases({stock_projection:ctx.stockInput.stock_projection,stock_snapshot_id:mismatch?'wrong-synthetic-token':SNAP,scope,
      registry:{snapshot_id:SNAP,labels:[{label_id:TAG}],entities:[anchor,...registryMemberRows]},zone_mappings:[{zone_id:A,label_id:TAG}],
      alias_policy:{fallback:null,persisted:def.memberships.map((m,i)=>({registry_id:registryMemberRows[i].id,member_id:m.member_id}))}});
  }
  const walk=node=>[node,...node.children.flatMap(walk)];
  const klass=(node,cls)=>walk(node).filter(e=>e.className===cls);
  const card=(view,mid)=>{const cards=klass(view.element,'ps-module-detail__module').filter(n=>n.getAttribute('data-module-id')===mid);assert.equal(cards.length,1);return cards[0];};
  const adjuncts=node=>klass(node,'ps-native-helper-meta');
  const counters=ctx=>[ctx.doc.created.length,ctx.doc.appendCalls.length];
  const oldUntouched=ctx=>{assert.equal(ctx.old.parentNode,null);assert.deepEqual(ctx.old.children,[ctx.existing]);assert.strictEqual(ctx.existing.parentNode,ctx.old);assert.equal(ctx.existing.textContent,'Bisherige Ansicht');};
  function invocation(ctx,{fn=v5,helperMetadata,deviceContent,aliasPreparation,layout={surface:'settings',slot_id:'hero'}}={}){
    const calls=[],plans=[];
    const input={companions:ctx.companions,layout,...(aliasPreparation===undefined?{stockInput:ctx.stockInput}:{scopeAliasInput:{preparation:aliasPreparation,module_ids:ctx.stockInput.module_ids,assignments:ctx.stockInput.assignments}}),
      ...(helperMetadata===undefined?{}:{helperMetadata}),...(deviceContent===undefined?{}:{deviceContent})};
    const options={stockSnapshotText(row){assert.ok(ctx.members.includes(row));calls.push(row);return 'Original '+row.id+' '+String(row.state);},
      plan(surface,declarations){plans.push({surface,declarations});return plan(surface,declarations);}};
    return {input,options,calls,plans,run:()=>fn(ctx.doc,input,options)};
  }
  function selected(result,ctx,call){
    assert.equal(result.status,'assembled');assert.equal(result.reason,null);assert.equal(call.plans.length,1);
    const view=result.appView.zoneViews[0];
    assert.strictEqual(result.assembly.preview.view,view);
    assert.strictEqual(view.element.parentNode,result.assembly.element);assert.equal(result.assembly.element.parentNode,null);
    oldUntouched(ctx);return view;
  }
  const statuses=result=>result.helper_metadata_status;
  const heldEntries=n=>Array.from({length:n},(_,index)=>({index,status:'held'}));
  const heldAll=(result,n)=>assert.deepEqual(statuses(result),{status:'held',entries:heldEntries(n)});

  test('H1 absent helper block exact V4 field shape and same W04 normal output, explicit empty block neutral and no new DOM',()=>{
    for(const deviceContent of [undefined,{}]){
      const a=context(),b=context(),old=invocation(a,{fn:v4,deviceContent}),current=invocation(b,{deviceContent});
      const previous=old.run(),next=current.run(),ov=selected(previous,a,old),nv=selected(next,b,current);
      assert.deepEqual(Object.keys(next),Object.keys(previous));assert.ok(!Object.hasOwn(next,'helper_metadata_status'));
      assert.deepEqual(nv.projection,ov.projection);assert.deepEqual(nv.ruleProjections,ov.ruleProjections);
      assert.deepEqual(nv.parameterProjections,ov.parameterProjections);assert.equal(next.assembly.element.textContent,previous.assembly.element.textContent);
      assert.deepEqual(current.calls.map(row=>row.id),old.calls.map(row=>row.id));assert.equal(adjuncts(nv.element).length,0);
    }
    const ctx=context(),call=invocation(ctx,{helperMetadata:[]}),result=call.run(),view=selected(result,ctx,call);
    assert.deepEqual(statuses(result),{status:'empty',entries:[]});assert.equal(adjuncts(view.element).length,0);
  });

  test('H2 actual W04 fixture same exact selected card/Graph/Param objects, one supplemental native visual before App assembly, no duplicated configured value or timer state',()=>{
    const baseline=context(),beforeCall=invocation(baseline,{fn:v4}),beforeResult=beforeCall.run(),before=selected(beforeResult,baseline,beforeCall);
    const ctx=context(),beforeRefs=JSON.stringify(ctx.request),call=invocation(ctx,{helperMetadata:[ctx.request]});
    const result=call.run(),view=selected(result,ctx,call);
    assert.deepEqual(statuses(result),{status:'included',entries:[{index:0,status:'included'}]});
    assert.equal(adjuncts(view.element).length,1);assert.deepEqual(view.projection,before.projection);
    assert.deepEqual(view.ruleProjections,before.ruleProjections);assert.deepEqual(view.parameterProjections,before.parameterProjections);
    const module=view.moduleViews.find(m=>m.scope.module_id===PRES.scope.module_id),otherModule=view.moduleViews.find(m=>m.scope.module_id!==PRES.scope.module_id);
    assert.strictEqual(module.parameterProjections.presence,view.parameterProjections.find(p=>p===module.parameterProjections.presence));
    assert.strictEqual(module.ruleProjection,view.ruleProjections.find(p=>p===module.ruleProjection));
    const actualCard=card(view,PRES.scope.module_id),oldCard=card(before,PRES.scope.module_id),adj=adjuncts(view.element)[0];
    assert.strictEqual(adj.parentNode,actualCard);assert.strictEqual(actualCard.children.at(-1),adj);
    assert.deepEqual(actualCard.children.slice(0,-1).map(n=>n.textContent),oldCard.children.map(n=>n.textContent));
    assert.equal(card(view,otherModule.scope.module_id).textContent,card(before,otherModule.scope.module_id).textContent);
    assert.match(adj.textContent,/Gemeldetes Minimum0/);assert.match(adj.textContent,/Gemeldetes Maximum30/);
    assert.match(adj.textContent,/Gemeldete Schrittweite1/);assert.match(adj.textContent,/Eigene Einheit der Grenzenmin/);
    assert.match(adj.textContent,/Gemeldeter Timerzustandidle/);assert.equal(adj.textContent.split('Gemeldeter Timerzustand').length-1,1);
    assert.match(adj.textContent,/Gemeldete Dauer \(Timer-Attribut\)00:03:00/);
    assert.ok(!adj.textContent.includes('Konfigurierte Timeout-Dauer')&&!adj.textContent.includes('Gemeldete Restdauer'));
    assert.equal(JSON.stringify(ctx.request),beforeRefs);
    assert.ok(!walk(adj).some(el=>['a','button','input'].includes(el.tagName)));
    assert.deepEqual(call.calls,[]); // no known ordinary role report in exact fixture; adjunct is passive
    assert.deepEqual(result.assembly.element.children,[view.element]);
  });

  test('H3 explicit current external ScopeAlias + optional Devices uses same fixture/projection, helper remains one direct section on selected card',()=>{
    const ctx=context(),p=alias(ctx);assert.equal(p.status,'prepared');
    const call=invocation(ctx,{aliasPreparation:p,helperMetadata:[ctx.request],deviceContent:{},layout:{surface:'settings',slot_id:'hero'}});
    const result=call.run(),view=selected(result,ctx,call);
    assert.deepEqual(statuses(result),{status:'included',entries:[{index:0,status:'included'}]});
    assert.equal(result.device_content_status,'included');
    assert.deepEqual(result.assembly.preview.placements.map(p=>p.id),['hero','devices']);
    assert.equal(adjuncts(view.element).length,1);assert.strictEqual(adjuncts(view.element)[0].parentNode,card(view,PRES.scope.module_id));
    const device=result.assembly.preview.placements[1].content;
    assert.equal(device.getAttribute('data-inventory-status'),'supplied');
    assert.equal(walk(device).filter(e=>e.getAttribute('data-member-id')!==null).length,w04.zone_definition.memberships.length);
    assert.equal(adjuncts(device).length,0);assert.equal(result.appView.zoneViews.length,1);
    assert.equal(view.projection.memberships.length,w04.zone_definition.memberships.length);
    assert.equal(result.appView.houseState.members.length,w04.zone_definition.memberships.length);
    assert.equal(call.calls.length,2);
    for(const r of call.calls)assert.strictEqual(r,p.registry_member_links.find(l=>l.entity_id===r.id).stock_member);
    assert.equal(p.anchor_registry_row.entity_id,ANCHOR);
  });

  test('H4 malformed, foreign, absent report and no-extra requests stay explicit held optional; primary selected view intact',()=>{
    const cases=[
      c=>({...c.request,scope:{...c.request.scope,revision:'foreign-r'}}),
      c=>({...c.request,module_role:'unknown'}),
      c=>({...c.request,scope:{...c.request.scope,module_id:'not-current'}}),
      c=>({...c.request,references:[{...c.request.references[0],rule_revision:'foreign-rule'}]}),
      c=>({...c.request,extra:true}),
      c=>({...c.request,nativeSnapshot:null}),
      c=>({...c.request,references:[]}),
      c=>({...c.request,nativeSnapshot:{...c.request.nativeSnapshot,snapshot_id:'foreign-snapshot'}}),
      c=>({...c.request,nativeSnapshot:{...c.request.nativeSnapshot,records:c.request.nativeSnapshot.records.map(r=>({...r,source_id:'synthetic-unmatched-source'}))}})
    ];
    for(const change of cases){
      const ctx=context(),call=invocation(ctx,{helperMetadata:[change(ctx)]}),result=call.run(),view=selected(result,ctx,call);
      heldAll(result,1);assert.equal(adjuncts(view.element).length,0);
      assert.deepEqual(call.calls,[]);assert.equal(view.ruleProjections.length,2);assert.equal(view.parameterProjections.length,2);
    }
    for(const input of [null,{scope:'not-list'},[,]]){
      const ctx=context(),call=invocation(ctx,{helperMetadata:input}),result=call.run(),view=selected(result,ctx,call);
      assert.deepEqual(statuses(result),{status:'held',entries:[]});assert.equal(adjuncts(view.element).length,0);
    }
    console.log('H4 optional held malformed/no-extra',cases.length+3);
  });

  test('H5 duplicate requests on same current card all held; distinct second-card no-extra does not suppress valid first adjunct',()=>{
    for(const duplicate of [c=>c.request,c=>({...c.request,module_role:'light'})]){
      const ctx=context(),call=invocation(ctx,{helperMetadata:[ctx.request,duplicate(ctx)]}),result=call.run(),view=selected(result,ctx,call);
      heldAll(result,2);assert.equal(adjuncts(view.element).length,0);
    }
    const ctx=context(),other=w04.parameterInputs[1],second={scope:other.scope,module_role:other.module_role,references:[],nativeSnapshot:ctx.request.nativeSnapshot};
    const call=invocation(ctx,{helperMetadata:[second,ctx.request]}),result=call.run(),view=selected(result,ctx,call);
    assert.deepEqual(statuses(result),{status:'partial',entries:[{index:0,status:'held'},{index:1,status:'included'}]});
    assert.equal(adjuncts(view.element).length,1);
    assert.strictEqual(adjuncts(view.element)[0].parentNode,card(view,PRES.scope.module_id));
    assert.equal(adjuncts(card(view,other.scope.module_id)).length,0);
  });

  test('H6 actual Stock and existing formatter HOLD, or external alias HOLD, does not evaluate optional metadata or device/DOM/formatter',()=>{
    for(const [mutate,reason] of [
      [c=>{c.stockInput.stock_projection.status='pending';},'STOCK_NOT_CURRENT'],
      [c=>{const motion=c.members.find(m=>m.id==='binary_sensor.example_nested_motion');motion.state='on';motion.numeric=0;},'STOCK_FORMATTER_REPORT_MISMATCH']
    ]){
      const ctx=context();mutate(ctx);const before=counters(ctx),call=invocation(ctx,{helperMetadata:[ctx.request],deviceContent:{}}),result=call.run();
      assert.equal(result.status,'hold');assert.equal(result.reason,reason);assert.equal(result.helper_metadata_status,null);
      assert.equal(result.device_content_status,null);assert.equal(result.appView,null);assert.equal(result.assembly,null);
      assert.deepEqual(counters(ctx),before);assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);oldUntouched(ctx);
    }
    const ctx=context(),neutral=alias(ctx,{mismatch:true});assert.equal(neutral.status,'hold');
    const before=counters(ctx),call=invocation(ctx,{aliasPreparation:neutral,helperMetadata:[ctx.request]}),result=call.run();
    assert.equal(result.status,'hold');assert.equal(result.reason,neutral.reason);assert.equal(result.helper_metadata_status,null);
    assert.deepEqual(counters(ctx),before);assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);oldUntouched(ctx);
  });
}
