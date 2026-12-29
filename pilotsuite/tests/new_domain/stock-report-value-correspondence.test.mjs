import test from 'node:test';
import assert from 'node:assert/strict';

export function registerSharedFormatterCorrespondenceTests({v1,v2,prepare,host,plan,fixture,corresponds}){
  const A='zone-reading-room',SNAP='snapshot-17',REV=7;
  const X='sensor.reading_lux',P='binary_sensor.presence_group',M='binary_sensor.motion',L='light.reading',AUX='sensor.other_lux';
  const aliases=new Map([[X,'sensor.synthetic_lux'],[P,'binary_sensor.synthetic_report'],[M,'binary_sensor.synthetic_motion'],[L,'light.synthetic_light'],[AUX,'sensor.synthetic_other']]);
  function build(){
    const {zoneSnapshot,...companions}=fixture.inputFixture(A,REV);
    const members=zoneSnapshot.members.map(m=>{
      const row={id:aliases.get(m.id),name:'Fiktiv',state:m.state};
      for(const f of ['numeric','unit','brightnessPct'])if(Object.hasOwn(m,f))row[f]=m[f];
      return row;
    });
    const anchor='binary_sensor.synthetic_anchor',tag='synthetic-tag',zone={id:anchor,tag,name:'Fiktive Zone',members};
    const stockInput={stock_projection:{status:'current',zones:[zone],selected:{anchor,tag}},
      scope:{anchor,tag,zone_id:A,revision:REV,snapshot_id:SNAP},
      member_aliases:zoneSnapshot.memberships.map(m=>({member_id:m.id,entity_id:aliases.get(m.id),basis:['direct']})),
      module_ids:zoneSnapshot.modules.map(m=>m.module_id),
      assignments:zoneSnapshot.assignments.map(({zone_id,revision,...a})=>a)};
    const doc=fixture.documentFixture(),old=doc.createElement('section'),existing=doc.createElement('p');
    existing.textContent='Bisheriger Inhalt';old.append(existing);
    return {doc,old,existing,stockInput,companions,members};
  }
  const member=(ctx,id)=>ctx.members.find(row=>row.id===aliases.get(id));
  const report=(ctx,id)=>{
    const p=prepare(ctx.stockInput);assert.equal(p.status,'prepared');
    return host(p.definition,p.snapshot).members.find(row=>row.id===id);
  };
  function invocation(ctx,fn){
    const calls=[],plans=[];
    const formatter=row=>{
      assert.ok(ctx.members.includes(row));
      calls.push(row);
      return 'Fiktiver Originaltext '+row.id+' '+String(row.state)+' '+String(row.brightnessPct)+' '+String(row.numeric)+' '+String(row.unit);
    };
    return {calls,plans,run:()=>fn(ctx.doc,{stockInput:ctx.stockInput,companions:ctx.companions,
      layout:{surface:'zone',slot_id:'settings'}},{
      plan(surface,declarations){plans.push({surface,declarations});return plan(surface,declarations);},
      stockSnapshotText:formatter
    })};
  }
  const counters=ctx=>[ctx.doc.created.length,ctx.doc.appendCalls.length];
  const oldUntouched=ctx=>{assert.equal(ctx.old.parentNode,null);assert.deepEqual(ctx.old.children,[ctx.existing]);assert.strictEqual(ctx.existing.parentNode,ctx.old);assert.equal(ctx.existing.textContent,'Bisheriger Inhalt');};

  test('F1 exact narrow independent prior brightness150/-1 contrast: V1 forwards raw known report, V2 neutral pre-formatter and pre-DOM HOLD',()=>{
    for(const [state,pct] of [['on',150],['off',-1]]){
      const ctx=build(),raw=member(ctx,L);raw.state=state;raw.brightnessPct=pct;
      const canonical=report(ctx,L);assert.equal(canonical.state,state);assert.equal(canonical.brightnessPct,null);
      assert.equal(corresponds(raw,canonical),false);
      const old=invocation(ctx,v1),result=old.run();
      assert.equal(result.status,'assembled');
      assert.equal(old.calls.filter(row=>row===raw).length,2);
      assert.ok(result.assembly.element.textContent.includes('Fiktiver Originaltext '+raw.id+' '+state+' '+String(pct)));
      oldUntouched(ctx);

      const next=build(),nextRaw=member(next,L);nextRaw.state=state;nextRaw.brightnessPct=pct;
      const before=counters(next),fixed=invocation(next,v2),held=fixed.run();
      assert.equal(held.status,'hold');assert.equal(held.reason,'STOCK_FORMATTER_REPORT_MISMATCH');
      assert.equal(held.appView,null);assert.equal(held.assembly,null);assert.equal(held.coverage,null);
      assert.deepEqual(fixed.calls,[]);assert.deepEqual(fixed.plans,[]);assert.deepEqual(counters(next),before);
      oldUntouched(next);
    }
    console.log('F1 V1 raw-forward contrast reproduced 2; V2 neutral pre-DOM 2');
  });

  test('F2 shared literal field correspondence holds raw optional numeric/unit mismatch on known designated report, no new W02 admission',()=>{
    const cases=[
      c=>{member(c,L).numeric=0;}, // on State cannot report numeric0 in W02
      c=>{member(c,L).unit=' padded ';}, // W02 neutralizes invalid optional unit
      c=>{member(c,P).brightnessPct=200;}, // known off report unchanged, optional bad brightness
    ];
    for(const change of cases){
      const ctx=build();change(ctx);const before=counters(ctx),call=invocation(ctx,v2),result=call.run();
      assert.equal(result.status,'hold');assert.equal(result.reason,'STOCK_FORMATTER_REPORT_MISMATCH');
      assert.equal(result.appView,null);assert.equal(result.assembly,null);
      assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);assert.deepEqual(counters(ctx),before);oldUntouched(ctx);
    }
  });

  test('F3 valid known values preserve original exact objects and previous output, including zero and signed zero; nonformatted report mismatch stays neutral',()=>{
    for(const [state,pct] of [['on',25],['off',0],['on',-0]]){
      const first=build(),second=build();
      for(const ctx of [first,second]){member(ctx,L).state=state;member(ctx,L).brightnessPct=pct;}
      const raw=member(second,L),canon=report(second,L);
      assert.ok(Object.is(canon.brightnessPct,pct));assert.equal(corresponds(raw,canon),true);
      const old=invocation(first,v1),fixed=invocation(second,v2),a=old.run(),b=fixed.run();
      assert.equal(b.status,'assembled');
      assert.deepEqual(b.appView.zoneViews[0].projection,a.appView.zoneViews[0].projection);
      assert.deepEqual(b.appView.zoneViews[0].ruleProjections,a.appView.zoneViews[0].ruleProjections);
      assert.deepEqual(b.appView.zoneViews[0].parameterProjections,a.appView.zoneViews[0].parameterProjections);
      assert.equal(b.assembly.element.textContent,a.assembly.element.textContent);
      assert.equal(fixed.calls.filter(r=>r===raw).length,2);assert.equal(fixed.calls.length,old.calls.length);
      oldUntouched(first);oldUntouched(second);
    }
    // A nonqualified lux report is not sent to the formatter by the actual
    // renderer. Do not turn this valid neutral role into a full HOLD.
    const ctx=build();member(ctx,X).state='1e-500';member(ctx,X).numeric=0;
    member(ctx,AUX).numeric=999; // no designated formatter report for AUX
    const call=invocation(ctx,v2),result=call.run();
    assert.equal(result.status,'assembled');
    assert.equal(result.appView.zoneViews[0].projection.modules.find(m=>m.module_id==='lighting').roles.lux.status,'unavailable');
    assert.ok(!call.calls.includes(member(ctx,X))&&!call.calls.includes(member(ctx,AUX)));
    oldUntouched(ctx);
  });

  test('F4 exact helper is comparison only, preserving undefined/null optional equivalence and signed-zero distinctions',()=>{
    const base={state:'0.00',numeric:0,unit:'lx',brightnessPct:null};
    const original={state:'0.00',numeric:0,unit:'lx'};
    assert.equal(corresponds(original,base),true);
    assert.equal(corresponds({...original,brightnessPct:null},base),true);
    assert.equal(corresponds({...original,numeric:-0},base),false);
    assert.equal(corresponds({...original,numeric:'0'},base),false);
    assert.equal(corresponds({...original,state:'0'},base),false);
    assert.equal(corresponds({...original,unit:'LX'},base),false);
    assert.equal(corresponds({...original,brightnessPct:0},base),false);
    assert.equal(corresponds(original,{...base,numeric:null}),false);
    assert.equal(corresponds({state:'off'}, {state:'off',numeric:null,unit:null,brightnessPct:null}),true);
    assert.equal(corresponds(null,base),false);assert.equal(corresponds(original,null),false);
  });
}
