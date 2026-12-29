import test from 'node:test';
import assert from 'node:assert/strict';

export function registerStockSelectedVerticalTests({vertical,prepare,host,composeProjected,plan,fixture}){
  const A='zone-reading-room',SNAP='snapshot-17',REV=7;
  const X='sensor.reading_lux',P='binary_sensor.presence_group',M='binary_sensor.motion',
    L='light.reading',AUX='sensor.other_lux';
  // Explicit fictional member/entity links. These IDs are independently
  // supplied test facts, not derived from names, state, tags or native fields.
  const nativeIds=new Map([
    [X,'sensor.fictional_native_lux'],[P,'binary_sensor.fictional_native_report'],
    [M,'binary_sensor.fictional_native_motion'],[L,'light.fictional_native_light'],
    [AUX,'sensor.fictional_native_other']
  ]);
  const ANCHOR='binary_sensor.fictional_native_zone_anchor',TAG='fictional-explicit-zone-tag';
  const scope={anchor:ANCHOR,tag:TAG,zone_id:A,revision:REV,snapshot_id:SNAP};
  function context(){
    const raw=fixture.inputFixture(A,REV); // exact existing W04 fixture body
    const {zoneSnapshot,...companions}=raw;
    assert.equal(zoneSnapshot.zone_id,A);assert.equal(zoneSnapshot.snapshot_id,SNAP);
    const members=zoneSnapshot.members.map(m=>{
      assert.ok(nativeIds.has(m.id));
      const row={id:nativeIds.get(m.id),name:'Identische fiktive Anzeige',state:m.state};
      for(const field of ['numeric','unit','brightnessPct'])if(Object.hasOwn(m,field))row[field]=m[field];
      return row;
    });
    const aliases=zoneSnapshot.memberships.map(m=>({member_id:m.id,entity_id:nativeIds.get(m.id),basis:['direct']}));
    const assignments=zoneSnapshot.assignments.map(({zone_id,revision,...assignment})=>{
      assert.equal(zone_id,A);assert.equal(revision,REV);return assignment;
    });
    const stock_zone={id:ANCHOR,tag:TAG,name:'Fiktive Zone',presence:'on',members};
    const stockInput={
      stock_projection:{status:'current',zones:[stock_zone],
        selected:{anchor:ANCHOR,tag:TAG,member:members.find(m=>m.id===nativeIds.get(P))}},
      scope:{...scope},member_aliases:aliases,module_ids:zoneSnapshot.modules.map(m=>m.module_id),assignments
    };
    return {stockInput,companions,raw,stock_zone,doc:fixture.documentFixture()};
  }
  const lookup=(ctx,memberId)=>ctx.stock_zone.members.find(r=>r.id===nativeIds.get(memberId));
  const moduleFor=(view,id)=>view.moduleViews.find(m=>m.scope.module_id===id);
  const reading=(view,id)=>view.projection.members.find(m=>m.id===id);
  const counters=doc=>({created:doc.created.length,appends:doc.appendCalls.length});
  const oldPane=doc=>{let pane=doc.createElement('section'),existing=doc.createElement('p');existing.textContent='Bisherige Ansicht';pane.append(existing);return {pane,existing};};
  const untouchedOld=({pane,existing})=>{assert.strictEqual(pane.parentNode,null);assert.deepEqual(pane.children,[existing]);assert.strictEqual(existing.parentNode,pane);assert.equal(existing.textContent,'Bisherige Ansicht');};
  const oldView=v=>({parent:v.element.parentNode,text:v.element.textContent,children:v.element.children.slice()});
  const untouchedView=(v,before)=>{assert.strictEqual(v.element.parentNode,before.parent);assert.equal(v.element.textContent,before.text);assert.deepEqual(v.element.children,before.children);};
  function invocation(ctx,{layout={surface:'zone',slot_id:'settings'},otherZoneViews,companions=ctx.companions}={}){
    const calls=[],plans=[];
    const input={stockInput:ctx.stockInput,companions,layout,...(otherZoneViews===undefined?{}:{otherZoneViews})};
    const options={
      stockSnapshotText(member){
        assert.ok(ctx.stock_zone.members.includes(member),'formatter must receive exact original Stock object');
        calls.push(member);
        return 'Fiktive vorhandene Anzeige '+member.id+' '+String(member.state);
      },
      plan(surface,declarations){plans.push({surface,declarations});return plan(surface,declarations);}
    };
    const run=()=>vertical(ctx.doc,input,options);
    return {input,options,calls,plans,run};
  }
  function checkAssembly(result,call,ctx){
    assert.equal(result.schema,'pilotsuite.passive-selected-stock-zone-pane/1');
    assert.equal(result.status,'assembled');assert.equal(result.reason,null);
    assert.ok(Object.isFrozen(result));
    const selected=result.appView.zoneViews[0];
    assert.strictEqual(result.assembly.preview.view,selected);
    assert.strictEqual(result.assembly.preview.placements[0].content,selected.element);
    assert.strictEqual(result.assembly.element.parentNode,null);
    assert.strictEqual(result.assembly.element.ownerDocument,ctx.doc);
    assert.deepEqual(result.assembly.element.children,[selected.element]);
    assert.strictEqual(selected.element.parentNode,result.assembly.element);
    assert.deepEqual(result.assembly.preview.placements.map(p=>p.id),[call.input.layout.slot_id]);
    assert.equal(call.plans.length,1);const p=call.plans[0];
    assert.equal(p.surface,call.input.layout.surface);
    assert.deepEqual(p.declarations.map(d=>({kind:d.kind,role:d.role,scope:d.scope})),
      [{kind:'content',role:call.input.layout.slot_id,scope:{zone_id:A,revision:REV,snapshot_id:SNAP}}]);
    assert.strictEqual(p.declarations[0].content,selected.element);
    const last=ctx.doc.appendCalls.at(-1);
    assert.strictEqual(last.parent,result.assembly.element);assert.deepEqual(last.nodes,[selected.element]);
    return selected;
  }

  test('V1 actual Stock input → Host/W02 → existing Composer W04 graph/params → AppV2 → exact one selected pane; original formatter objects',()=>{
    const ctx=context(),old=oldPane(ctx.doc),call=invocation(ctx);
    const before=JSON.stringify(ctx.stockInput),beforeComp=JSON.stringify(ctx.companions);
    const expectedPrepared=prepare(ctx.stockInput),expected=host(expectedPrepared.definition,expectedPrepared.snapshot);
    const contrastDoc=fixture.documentFixture();
    const contrastView=composeProjected(contrastDoc,expected,ctx.companions,{stockSnapshotText(member){
      return 'Fiktive vorhandene Anzeige '+nativeIds.get(member.id)+' '+String(member.state);
    }});
    const result=call.run(),selected=checkAssembly(result,call,ctx);
    assert.equal(result.coverage,'selected_zone_only');assert.equal(result.appView.schema,'pilotsuite.passive-app-view/2');
    assert.equal(result.appView.zoneViews.length,1);assert.deepEqual(selected.projection,expected);
    assert.deepEqual(selected.moduleViews,contrastView.moduleViews);
    assert.deepEqual(selected.ruleProjections,contrastView.ruleProjections);
    assert.deepEqual(selected.parameterProjections,contrastView.parameterProjections);
    assert.equal(selected.ruleProjections.length,1);assert.equal(selected.parameterProjections.length,2);
    const lighting=moduleFor(selected,'lighting');
    assert.strictEqual(lighting.ruleProjection,selected.ruleProjections[0]);
    assert.ok(lighting.parameterProjections.light.bindings.some(b=>b.parameters.some(p=>p.value===false)));
    assert.ok(lighting.parameterProjections.lux.bindings.some(b=>b.parameters.some(p=>p.value===0)));
    assert.equal(reading(selected,X).numeric,0);assert.equal(reading(selected,X).source_id,null);assert.equal(reading(selected,X).reported_at,null);
    assert.equal(selected.projection.presence.report_member_id,P);assert.equal(reading(selected,P).state,'off');
    // Actual RendererV4's known-role call sites; the group report, not motion
    // or zone badge, and the same light in both supplied module views.
    assert.equal(call.calls.filter(m=>m===lookup(ctx,P)).length,1);
    assert.equal(call.calls.filter(m=>m===lookup(ctx,L)).length,2);
    assert.equal(call.calls.filter(m=>m===lookup(ctx,X)).length,1);
    assert.equal(call.calls.length,4);assert.ok(!call.calls.includes(lookup(ctx,M)));
    assert.equal(JSON.stringify(ctx.stockInput),before);assert.equal(JSON.stringify(ctx.companions),beforeComp);
    assert.ok(result.assembly.element.textContent.includes('Fiktive vorhandene Anzeige '+nativeIds.get(X)+' 0.00'));
    untouchedOld(old);
  });

  test('V2 one App aggregation of explicit same-snapshot already composed other zone; exact refs preserved and no whole-house claim',()=>{
    const ctx=context(),prior=fixture.factory({native:false}),other=prior.zoneViews[1],before=oldView(other),old=oldPane(ctx.doc);
    const call=invocation(ctx,{layout:{surface:'settings',slot_id:'hero'},otherZoneViews:[other]});
    const result=call.run(),selected=checkAssembly(result,call,ctx);
    assert.equal(result.coverage,'supplied_zone_subset');
    assert.equal(result.appView.zoneViews.length,2);assert.strictEqual(result.appView.zoneViews[1],other);
    assert.strictEqual(result.appView.zoneViews[0],selected);
    assert.equal(result.appView.houseState.zones.length,2);
    const shared=result.appView.houseState.members.find(m=>m.id===X);
    assert.equal(shared.memberships.length,2);
    assert.equal(shared.report.status,'conflicting_reports'); // original other source/time vs Stock not supplied
    assert.equal(shared.report.value,null);
    untouchedView(other,before);untouchedOld(old);
  });

  test('V3 missing local designated report with actual other zone report remains neutral; no formatter fallback, existing W04 parameter remains configured',()=>{
    const ctx=context(),prior=fixture.factory({native:false}),other=prior.zoneViews[1],before=oldView(other);
    delete lookup(ctx,X).state; // no report supplied; numeric alone is not a report
    const call=invocation(ctx,{otherZoneViews:[other]}),result=call.run(),selected=checkAssembly(result,call,ctx);
    const lighting=moduleFor(selected,'lighting');
    assert.equal(reading(selected,X),undefined);
    assert.equal(selected.projection.modules.find(m=>m.module_id==='lighting').roles.lux.reason,'REPORT_NOT_SUPPLIED');
    assert.ok(!call.calls.includes(lookup(ctx,X)));assert.equal(call.calls.length,3);
    const shared=result.appView.houseState.members.find(m=>m.id===X);
    assert.equal(shared.report.status,'consistent_supplied');
    assert.deepEqual(shared.report.supplied_in_zone_ids,[other.projection.zone_id]);
    const local=shared.memberships.find(m=>m.zone_id===A);assert.equal(local.report_supplied,false);
    assert.ok(lighting.parameterProjections.lux.bindings.some(b=>b.parameters.some(p=>p.value===0)));
    assert.equal(lighting.ruleProjection.rules.length,1);untouchedView(other,before);
  });

  test('V4 actual Stock HOLD returns no partial app, pane, formatter or plan and no detached allocation',()=>{
    const cases=[
      ['STOCK_NOT_CURRENT',c=>{c.stockInput.stock_projection.status='pending';}],
      ['NO_CURRENT_SELECTION',c=>{c.stockInput.stock_projection.selected=null;}],
      ['STOCK_SELECTION_SCOPE_MISMATCH',c=>{c.stockInput.scope.tag='wrong-explicit-tag';}],
      ['MEMBER_ALIAS_COVERAGE_INCOMPLETE',c=>{c.stockInput.member_aliases.pop();}],
      ['INVALID_EXPLICIT_SCOPE',c=>{delete c.stockInput.scope.snapshot_id;}]
    ];
    for(const [reason,change] of cases){
      const ctx=context(),old=oldPane(ctx.doc),before=counters(ctx.doc);change(ctx);
      const call=invocation(ctx),result=call.run();
      assert.equal(result.status,'hold');assert.equal(result.reason,reason);assert.equal(result.coverage,null);
      assert.equal(result.appView,null);assert.equal(result.assembly,null);
      assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);assert.deepEqual(counters(ctx.doc),before);untouchedOld(old);
    }
    console.log('V4 Stock held',cases.length);
  });

  test('V5 actual W04 companion scope mismatch rejects via original Composer before layout; no old pane changes',()=>{
    const cases=[
      c=>({...c.companions,ruleInputs:c.companions.ruleInputs.map(g=>({...g,scope:{...g.scope,revision:'foreign-r'}}))}),
      c=>({...c.companions,parameterInputs:c.companions.parameterInputs.map(p=>({...p,scope:{...p.scope,zone_id:'foreign-z'}}))})
    ];
    for(const change of cases){
      const ctx=context(),old=oldPane(ctx.doc),before=counters(ctx.doc),call=invocation(ctx,{companions:change(ctx)});
      assert.throws(call.run,TypeError);
      assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);assert.deepEqual(counters(ctx.doc),before);untouchedOld(old);
    }
    console.log('V5 companion mismatch',cases.length);
  });

  test('V6 original AppV2 rejects mixed snapshot or duplicate selected zone; explicit other views untouched, no layout assembly',()=>{
    for(const kind of ['snapshot','duplicate','scope']){
      const ctx=context(),prior=fixture.factory({native:false}),old=oldPane(ctx.doc);
      const view=kind==='duplicate'?prior.zoneViews[0]:prior.zoneViews[1],before=oldView(view);
      const other=kind==='snapshot'?{...view,projection:{...view.projection,snapshot_id:'wrong-fixture-snap'}}:
        kind==='scope'?{...view,moduleViews:view.moduleViews.map(m=>({...m,scope:{...m.scope,zone_id:'foreign'}}))}:view;
      const call=invocation(ctx,{otherZoneViews:[other]});
      assert.throws(call.run,TypeError);
      assert.deepEqual(call.plans,[]);untouchedView(view,before);untouchedOld(old);
    }
    console.log('V6 app scope rejects',3);
  });

  test('V7 explicit unsupported slot cannot auto-place existing selected view; malformed ordinary options fail, no old pane replacement',()=>{
    for(const layout of [{surface:'zone',slot_id:'not-existing'},{surface:'zone',slot_id:'devices'}]){
      const ctx=context(),old=oldPane(ctx.doc),call=invocation(ctx,{layout});
      assert.throws(call.run,TypeError);assert.equal(call.plans.length,1);
      const d=call.plans[0].declarations;
      assert.equal(d.length,1);assert.equal(d[0].role,layout.slot_id);
      assert.strictEqual(d[0].content.parentNode,null);untouchedOld(old);
    }
    const ctx=context(),old=oldPane(ctx.doc),before=counters(ctx.doc),call=invocation(ctx);
    assert.throws(()=>vertical(ctx.doc,{...call.input,otherZoneViews:[,]},call.options),TypeError);
    assert.throws(()=>vertical(ctx.doc,call.input,{...call.options,extra:true}),TypeError);
    assert.throws(()=>vertical(ctx.doc,{...call.input,layout:{surface:'overview',slot_id:'hero'}},call.options),TypeError);
    assert.deepEqual(counters(ctx.doc),before);assert.deepEqual(call.plans,[]);untouchedOld(old);
    console.log('V7 slot/input rejects',5);
  });
}
