import test from 'node:test';
import assert from 'node:assert/strict';

export function registerScopeAliasVerticalTests({v3,v4,prepareAliases,fixture,plan}){
  const A='zone-reading-room',SNAP='snapshot-17',REV=7;
  const X='sensor.reading_lux',P='binary_sensor.presence_group',M='binary_sensor.motion',L='light.reading',AUX='sensor.other_lux';
  const ANCHOR='binary_sensor.synthetic_root_anchor',TAG='synthetic_native_label';
  const nativeIds=new Map([[X,'sensor.synthetic_native_lux'],[P,'binary_sensor.synthetic_native_report'],
    [M,'binary_sensor.synthetic_native_motion'],[L,'light.synthetic_native_light'],[AUX,'sensor.synthetic_native_other']]);
  // Explicit fictional IDs. Never copy a real registry row or derive a role.
  const nativeStable=new Map([[X,'00000000000000000000000000000001'],[P,'00000000000000000000000000000002'],
    [M,'00000000000000000000000000000003'],[L,'00000000000000000000000000000004'],[AUX,'00000000000000000000000000000005']]);
  const ANCHOR_STABLE='00000000000000000000000000000006';
  function build(){
    const {zoneSnapshot,...companions}=fixture.inputFixture(A,REV);
    const members=zoneSnapshot.members.map(m=>{
      const row={id:nativeIds.get(m.id),name:'Identische fiktive Anzeige',state:m.state};
      for(const f of ['numeric','unit','brightnessPct'])if(Object.hasOwn(m,f))row[f]=m[f];
      return row;
    });
    const zone={id:ANCHOR,tag:TAG,name:'Fiktive Zone',presence:'on',members};
    const scope={anchor:ANCHOR,tag:TAG,zone_id:A,revision:REV,snapshot_id:SNAP};
    const stock_projection={status:'current',zones:[zone],selected:{anchor:ANCHOR,tag:TAG,member:members.find(m=>m.id===nativeIds.get(P))}};
    const label={label_id:TAG,name:'Fiktives Label'};
    const anchor={id:ANCHOR_STABLE,entity_id:ANCHOR,labels:[TAG,'synthetic_habitus_zone'],disabled_by:null,hidden_by:null};
    const rows=[anchor,...Array.from(nativeIds,([id,entity_id])=>({id:nativeStable.get(id),entity_id,labels:[TAG],disabled_by:null,hidden_by:null}))];
    const aliasInput={stock_projection,stock_snapshot_id:SNAP,scope,registry:{snapshot_id:SNAP,labels:[label],entities:rows},
      zone_mappings:[{zone_id:A,label_id:TAG}],alias_policy:{fallback:null,persisted:Array.from(nativeStable,([member_id,registry_id])=>({member_id,registry_id}))}};
    const module_ids=zoneSnapshot.modules.map(m=>m.module_id);
    const assignments=zoneSnapshot.assignments.map(({zone_id,revision,...assignment})=>assignment);
    const stockInput={stock_projection,scope,member_aliases:zoneSnapshot.memberships.map(m=>({member_id:m.id,entity_id:nativeIds.get(m.id),basis:['direct']})),module_ids,assignments};
    const doc=fixture.documentFixture(),old=doc.createElement('section'),existing=doc.createElement('p');
    existing.textContent='Bisherige Ansicht';old.append(existing);
    return {doc,old,existing,aliasInput,stockInput,module_ids,assignments,companions,members,zone,anchor,label,rows};
  }
  const oldUntouched=ctx=>{assert.equal(ctx.old.parentNode,null);assert.deepEqual(ctx.old.children,[ctx.existing]);assert.strictEqual(ctx.existing.parentNode,ctx.old);assert.equal(ctx.existing.textContent,'Bisherige Ansicht');};
  const counters=ctx=>[ctx.doc.created.length,ctx.doc.appendCalls.length];
  const walk=node=>[node,...node.children.flatMap(walk)];
  function invoking(ctx,{fn=v4,preparation,manual=false,layout={surface:'settings',slot_id:'hero'},deviceContent,otherZoneViews,companions=ctx.companions,module_ids=ctx.module_ids,assignments=ctx.assignments}={}){
    const calls=[],plans=[];
    const input={companions,layout,...(manual?{stockInput:ctx.stockInput}:{scopeAliasInput:{preparation,module_ids,assignments}}),
      ...(deviceContent===undefined?{}:{deviceContent}),...(otherZoneViews===undefined?{}:{otherZoneViews})};
    const options={stockSnapshotText(row){assert.ok(ctx.members.includes(row));calls.push(row);return 'Original '+row.id+' '+String(row.state);},
      plan(surface,declarations){plans.push({surface,declarations});return plan(surface,declarations);}};
    return {input,options,calls,plans,run:()=>fn(ctx.doc,input,options)};
  }
  function selected(result,ctx,call){
    assert.equal(result.status,'assembled');assert.equal(result.reason,null);
    assert.equal(call.plans.length,1);const view=result.appView.zoneViews[0];
    assert.strictEqual(result.assembly.preview.view,view);
    assert.strictEqual(view.element.parentNode,result.assembly.element);
    assert.equal(result.assembly.element.parentNode,null);
    oldUntouched(ctx);return view;
  }
  function held(result,ctx,call,before,reason){
    assert.equal(result.status,'hold');assert.equal(result.reason,reason);
    assert.equal(result.appView,null);assert.equal(result.assembly,null);assert.equal(result.coverage,null);
    assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);assert.deepEqual(counters(ctx),before);oldUntouched(ctx);
  }

  test('S1 actual external ScopeAlias→same persisted current manual identity→same W04/App/optional Devices; original refs and anchor not membership',()=>{
    for(const deviceContent of [undefined,{}]){
      const baseline=build(),ctx=build(),p=prepareAliases(ctx.aliasInput);
      assert.equal(p.status,'prepared');assert.strictEqual(p.stock_projection,ctx.stockInput.stock_projection);
      assert.strictEqual(p.stock_zone,ctx.zone);assert.strictEqual(p.zone_label,ctx.label);
      assert.strictEqual(p.anchor_registry_row,ctx.anchor);
      assert.equal(p.member_aliases.length,5);assert.equal(p.registry_member_links.length,5);
      assert.ok(!p.registry_member_links.some(link=>link.registry_row===ctx.anchor));
      for(const link of p.registry_member_links){
        assert.strictEqual(link.registry_row,ctx.rows.find(r=>r.entity_id===link.entity_id));
        assert.strictEqual(link.stock_member,ctx.members.find(r=>r.id===link.entity_id));
      }
      const baselineCall=invoking(baseline,{fn:v3,manual:true,deviceContent}),call=invoking(ctx,{preparation:p,deviceContent});
      const old=baselineCall.run(),result=call.run(),before=selected(old,baseline,baselineCall),view=selected(result,ctx,call);
      assert.deepEqual(Object.keys(result),Object.keys(old));
      assert.deepEqual(view.projection,before.projection);assert.deepEqual(view.ruleProjections,before.ruleProjections);
      assert.deepEqual(view.parameterProjections,before.parameterProjections);
      assert.equal(result.assembly.element.textContent,old.assembly.element.textContent);
      assert.deepEqual(call.calls.map(row=>row.id),baselineCall.calls.map(row=>row.id));
      for(const row of call.calls)assert.strictEqual(row,p.registry_member_links.find(l=>l.entity_id===row.id).stock_member);
      assert.equal(view.projection.memberships.length,5);
      assert.ok(!view.projection.memberships.some(m=>m.id===ANCHOR||m.id==='registry:'+ANCHOR_STABLE));
      assert.equal(view.projection.presence.report_member_id,P);
      assert.equal(view.projection.members.find(m=>m.id===P).state,'off'); // explicit separate report
      assert.equal(ctx.zone.presence,'on'); // separate existing root anchor-related supplied field
      assert.strictEqual(p.anchor_registry_row,ctx.anchor);
      assert.equal(result.appView.houseState.members.length,5);
      if(deviceContent)assert.equal(result.device_content_status,'included');
      else assert.ok(!Object.hasOwn(result,'device_content_status'));
    }
  });

  test('S2 actual explicit stable registry alias fallback retained without roles or root anchor insertion; optional device view only local members',()=>{
    const ctx=build();ctx.aliasInput.alias_policy={fallback:'registry:<id>',persisted:[{registry_id:nativeStable.get(L),member_id:L}]};
    const p=prepareAliases(ctx.aliasInput);assert.equal(p.status,'prepared');
    const call=invoking(ctx,{preparation:p,module_ids:[],assignments:[],companions:{},deviceContent:{}});
    const result=call.run(),view=selected(result,ctx,call);
    const expected=Array.from(nativeStable,([member_id,id])=>member_id===L?L:'registry:'+id).sort();
    assert.deepEqual(view.projection.memberships.map(m=>m.id).sort(),expected);
    assert.deepEqual(view.projection.modules,[]);assert.deepEqual(view.projection.references,[]);
    assert.equal(view.projection.presence.status,'absent');assert.equal(view.projection.presence.report_member_id,null);
    assert.equal(result.device_content_status,'included');
    const device=result.assembly.preview.placements.find(d=>d.id==='devices').content;
    assert.deepEqual(walk(device).map(e=>e.getAttribute('data-member-id')).filter(v=>v!==null).sort(),expected);
    assert.deepEqual(call.calls.map(row=>row.id).sort(),ctx.members.map(row=>row.id).sort());
    assert.ok(!expected.includes('registry:'+ANCHOR_STABLE));assert.strictEqual(p.anchor_registry_row,ctx.anchor);
  });

  test('S3 actual independently supplied ScopeAlias neutral HOLDs propagate original reason, no app/pane/formatter/plan/device allocation',()=>{
    const cases=[
      c=>{c.aliasInput.stock_snapshot_id='other-snapshot';},
      c=>{c.aliasInput.zone_mappings=[];},
      c=>{c.aliasInput.alias_policy.persisted.pop();},
    ];
    for(const change of cases){
      const ctx=build();change(ctx);const p=prepareAliases(ctx.aliasInput);assert.equal(p.status,'hold');
      const before=counters(ctx),call=invoking(ctx,{preparation:p,deviceContent:{}});
      const result=call.run();held(result,ctx,call,before,p.reason);assert.equal(result.device_content_status,null);
    }
    console.log('S3 actual external holds',cases.length);
  });

  test('S4 explicit prepared alias retained link/zone/anchor-label context contradictions hold before Host/DOM; no replacement roster',()=>{
    const cases=[
      p=>({...p,stock_zone:{...p.stock_zone}}),
      p=>({...p,zone_label:{label_id:'foreign-label'}}),
      p=>({...p,anchor_registry_row:{...p.anchor_registry_row,entity_id:'foreign-anchor'}}),
      p=>({...p,registry_member_links:p.registry_member_links.slice(1)}),
      p=>({...p,registry_member_links:p.registry_member_links.map((l,i)=>i===0?{...l,stock_member:{...l.stock_member}}:l)}),
      p=>({...p,registry_member_links:p.registry_member_links.map((l,i)=>i===0?{...l,registry_row:{...l.registry_row,entity_id:'foreign-native'}}:l)}),
      p=>({...p,registry_member_links:[p.registry_member_links[0],...p.registry_member_links.slice(0,-1)]}),
      p=>({...p,registry_member_links:p.registry_member_links.map((l,i)=>i===0?{...l,member_id:'foreign-member-id'}:l)})
    ];
    for(const change of cases){
      const ctx=build(),p=prepareAliases(ctx.aliasInput),before=counters(ctx),call=invoking(ctx,{preparation:change(p),deviceContent:{}});
      const result=call.run();held(result,ctx,call,before,'STOCK_SCOPE_ALIAS_LINK_MISMATCH');
    }
    console.log('S4 retained-link mismatches',cases.length);
  });

  test('S5 existing Stock input denies changed selected roster after alias prep, and explicitly foreign root anchor report is not silently inserted or substituted',()=>{
    const ctx=build(),p=prepareAliases(ctx.aliasInput),before=counters(ctx);
    ctx.members.push({id:'sensor.synthetic_later_member',state:'1',numeric:1});
    const change=invoking(ctx,{preparation:p,deviceContent:{}}),result=change.run();
    held(result,ctx,change,before,'MEMBER_ALIAS_COVERAGE_INCOMPLETE');
    const separate=build(),fresh=prepareAliases(separate.aliasInput),counts=counters(separate);
    const bad=invoking(separate,{preparation:fresh,assignments:[{module_id:null,role:'presence',reference_id:'explicit-fictitious-anchor-report',member_ids:[],report_member_id:'registry:'+ANCHOR_STABLE}],companions:{},deviceContent:{}});
    held(bad.run(),separate,bad,counts,'ASSIGNMENT_MEMBER_NOT_LOCAL');
    console.log('S5 existing Stock denies',2);
  });

  test('S6 mutually exclusive manual/current alias input and malformed alias result rejected pre-DOM/formatter; V4 manual V3 unchanged',()=>{
    const ctx=build(),p=prepareAliases(ctx.aliasInput),call=invoking(ctx,{preparation:p}),before=counters(ctx);
    const cases=[
      {...call.input,stockInput:ctx.stockInput},
      {companions:ctx.companions,layout:{surface:'settings',slot_id:'hero'}},
      {...call.input,scopeAliasInput:{...call.input.scopeAliasInput,preparation:{...p,schema:'not-alias-schema'}}},
      {...call.input,scopeAliasInput:{...call.input.scopeAliasInput,preparation:{...p,status:'hold',reason:'fake-but-not-neutral'}}}
    ];
    for(const input of cases)assert.throws(()=>v4(ctx.doc,input,call.options),TypeError);
    assert.deepEqual(counters(ctx),before);assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);oldUntouched(ctx);

    for(const deviceContent of [undefined,{}]){
      const a=build(),b=build(),old=invoking(a,{fn:v3,manual:true,deviceContent}),current=invoking(b,{manual:true,deviceContent});
      const oldResult=old.run(),newResult=current.run(),ov=selected(oldResult,a,old),nv=selected(newResult,b,current);
      assert.deepEqual(Object.keys(newResult),Object.keys(oldResult));assert.equal(newResult.coverage,oldResult.coverage);
      assert.deepEqual(nv.projection,ov.projection);assert.equal(newResult.assembly.element.textContent,oldResult.assembly.element.textContent);
      assert.deepEqual(old.calls.map(r=>r.id),current.calls.map(r=>r.id));
    }
    console.log('S6 invalid structural choices',cases.length);
  });
}
