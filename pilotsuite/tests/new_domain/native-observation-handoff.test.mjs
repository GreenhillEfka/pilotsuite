import test from 'node:test';
import assert from 'node:assert/strict';

export function registerNativeObservationHandoffTests({v6,v7,prepareOld,prepare,deviceOld,device,host,
    prepareAliases,resolveOccupancy,fixture,w04,plan}){
  const ANCHOR='binary_sensor.synthetic_root_anchor',TAG='fictional_zone_label';
  const ANCHOR_STABLE='000000000000000000000000000000ff',ANCHOR_MEMBER='registry:'+ANCHOR_STABLE;
  const T=w04.fixture_asserted_links.timer_start,NUM=T.duration_helper_entity_id,TIMER=T.timer_entity_id;
  const SCOPE_FIELDS=['anchor','tag','zone_id','revision','snapshot_id'];
  const REASON='STOCK_NATIVE_OBSERVATION_MISMATCH';
  const clone=structuredClone;
  const byId=(p,id)=>p.members.find(member=>member.id===id);
  const own=(o,k)=>Object.hasOwn(o,k);
  function context(){
    const definition=clone(w04.zone_definition),scope={anchor:ANCHOR,tag:TAG,...w04.scope};
    const raw=clone(w04.native_snapshot.records);
    const members=definition.memberships.map(alias=>{
      const r=raw.find(record=>record.entity.entity_id===alias.entity_id);
      const m={id:alias.entity_id,name:'Fiktives Mitglied'};
      if(r){
        m.state=r.entity.state;
        if(r.entity.attributes&&own(r.entity.attributes,'unit_of_measurement'))m.unit=r.entity.attributes.unit_of_measurement;
        for(const key of ['numeric','brightnessPct'])if(own(r,key))m[key]=r[key];
      }
      return m;
    });
    const zone={id:ANCHOR,tag:TAG,name:'Fiktive Zone',presence:'on',members};
    const stock_projection={status:'current',zones:[zone],selected:{anchor:ANCHOR,tag:TAG}};
    const memberRows=definition.memberships.map((m,i)=>({id:(i+1).toString(16).padStart(32,'0'),
      entity_id:m.entity_id,labels:[TAG],disabled_by:null,hidden_by:null}));
    const anchor={id:ANCHOR_STABLE,entity_id:ANCHOR,labels:[TAG,'fictional_habitus_zone'],disabled_by:null,hidden_by:null};
    const prep=prepareAliases({stock_projection,stock_snapshot_id:scope.snapshot_id,scope,
      registry:{snapshot_id:scope.snapshot_id,labels:[{label_id:TAG}],entities:[anchor,...memberRows]},
      zone_mappings:[{zone_id:scope.zone_id,label_id:TAG}],
      alias_policy:{fallback:null,persisted:definition.memberships.map((m,i)=>({registry_id:memberRows[i].id,member_id:m.member_id}))}});
    assert.equal(prep.status,'prepared');
    const stockInput={stock_projection,scope,member_aliases:definition.memberships,module_ids:definition.module_ids,assignments:definition.assignments};
    const doc=fixture.documentFixture(),old=doc.createElement('section'),existing=doc.createElement('p');
    old.append(existing);existing.textContent='Bisherige Ansicht';
    const companions={ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs};
    return {definition,scope,raw,members,prep,anchor,stockInput,doc,old,existing,companions};
  }
  const linkId=(ctx,entity_id)=>ctx.definition.memberships.find(m=>m.entity_id===entity_id).member_id;
  const stockMember=(ctx,entity_id)=>ctx.members.find(m=>m.id===entity_id);
  const walk=node=>[node,...node.children.flatMap(walk)];
  const counters=ctx=>[ctx.doc.created.length,ctx.doc.appendCalls.length];
  const oldUntouched=ctx=>{assert.equal(ctx.old.parentNode,null);assert.deepEqual(ctx.old.children,[ctx.existing]);
    assert.strictEqual(ctx.existing.parentNode,ctx.old);assert.equal(ctx.existing.textContent,'Bisherige Ansicht');};
  const tree=e=>[e.tagName,e.className,e.textContent,e.children.map(tree)];
  function native(ctx,provenance=true){
    return {snapshot_id:ctx.scope.snapshot_id,records:ctx.raw.map(r=>{
      const raw=r.entity.entity_id===NUM?{...r,entity:{...r.entity,
        attributes:{...r.entity.attributes,min:0,max:30,step:1}}}:r;
      return provenance?{...raw,source_id:'synthetic-explicit-source:'+raw.entity.entity_id,
        reported_at:'2030-01-01T10:00:00Z'}:raw;
    })};
  }
  function observation(ctx,records=native(ctx).records){
    return {scope:ctx.scope,records:records.map(record=>({member_id:linkId(ctx,record.entity.entity_id),record}))};
  }
  function helper(snapshot){
    return {scope:T.scope,module_role:w04.parameterInputs[0].module_role,references:[
      {rule_id:T.rule_id,rule_revision:T.rule_revision,reference_parameter_id:T.duration_reference_parameter_id,
        helper_id:NUM,helper_kind:'input_number',own_unit:'min'},
      {rule_id:T.rule_id,rule_revision:T.rule_revision,reference_parameter_id:T.target_reference_parameter_id,
        helper_id:TIMER,helper_kind:'timer',own_unit:null}],nativeSnapshot:snapshot};
  }
  function anchorBlock(ctx){
    return {scope:ctx.prep.scope,anchor_registry_row:ctx.anchor,
      alias:{member_id:ANCHOR_MEMBER,entity_id:ANCHOR},
      record:{snapshot_id:ctx.scope.snapshot_id,entity:{entity_id:ANCHOR,state:'off'},
        source_id:'separate-anchor-source',reported_at:'2030-01-01T09:00:00Z'}};
  }
  function invoking(ctx,{fn=v7,manual=false,observations,anchor=false,helperSnapshot,devices=true}={}){
    const calls=[],plans=[];
    const aliasInput={preparation:ctx.prep,module_ids:ctx.definition.module_ids,assignments:ctx.definition.assignments,
      ...(observations===undefined?{}:{native_observations:observations}),
      ...(anchor?{presenceAnchor:anchorBlock(ctx)}:{})};
    const stockInput={...ctx.stockInput,...(observations===undefined?{}:{native_observations:observations})};
    const input={companions:ctx.companions,layout:{surface:'settings',slot_id:'hero'},
      ...(manual?{stockInput}:{scopeAliasInput:aliasInput}),...(devices?{deviceContent:{}}:{}),
      ...(helperSnapshot?{helperMetadata:[helper(helperSnapshot)]}:{})};
    const options={stockSnapshotText(row){assert.ok(ctx.members.includes(row));calls.push(row);return 'Original '+row.id+' '+String(row.state);},
      plan(surface,declarations){plans.push({surface,declarations});return plan(surface,declarations);}};
    return {calls,plans,input,run:()=>fn(ctx.doc,input,options)};
  }
  function successful(ctx,call,result){
    assert.equal(result.status,'assembled');assert.equal(result.reason,null);assert.equal(call.plans.length,1);
    const view=result.appView.zoneViews[0],p=view.projection;
    assert.strictEqual(result.assembly.preview.view,view);assert.strictEqual(view.element.parentNode,result.assembly.element);
    assert.equal(result.assembly.element.parentNode,null);assert.equal(result.appView.zoneViews.length,1);
    assert.equal(p.memberships.length,ctx.members.length);assert.equal(result.appView.houseState.members.length,ctx.members.length);
    assert.equal(result.device_content_status,'included');assert.deepEqual(result.assembly.preview.placements.map(p=>p.id),['hero','devices']);
    assert.ok(!p.memberships.some(m=>m.id===ANCHOR_MEMBER));assert.ok(!p.members.some(m=>m.id===ANCHOR_MEMBER));
    assert.ok(!call.calls.some(m=>m.id===ANCHOR));oldUntouched(ctx);return view;
  }
  function held(ctx,call,before,result){
    assert.equal(result.status,'hold');assert.equal(result.reason,REASON);assert.equal(result.appView,null);assert.equal(result.assembly,null);
    assert.equal(result.device_content_status,null);assert.deepEqual(counters(ctx),before);
    assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);oldUntouched(ctx);
  }
  function projected(ctx,obs){
    const input={...ctx.stockInput,...(obs===undefined?{}:{native_observations:obs})};
    const prep=prepare(input);assert.equal(prep.status,'prepared');
    return [prep,host(prep.definition,prep.snapshot)];
  }

  test('P1 omission is exact original V7 prepared data and selected pane with original helper, Devices, manual/alias and separate anchor',()=>{
    for(const manual of [true,false]){
      const old=context(),now=context();
      assert.equal(JSON.stringify(prepareOld(old.stockInput)),JSON.stringify(prepare(now.stockInput)));
      assert.deepEqual(prepareOld(old.stockInput),prepare(now.stockInput));
      const a=invoking(old,{fn:v6,manual,anchor:!manual,helperSnapshot:native(old,false)});
      const b=invoking(now,{manual,anchor:!manual,helperSnapshot:native(now,false)});
      const oldResult=a.run(),newResult=b.run(),oldView=successful(old,a,oldResult),newView=successful(now,b,newResult);
      assert.equal(JSON.stringify(newView.projection),JSON.stringify(oldView.projection));
      assert.equal(JSON.stringify(newResult.appView.houseState),JSON.stringify(oldResult.appView.houseState));
      assert.equal(JSON.stringify(newResult.helper_metadata_status),JSON.stringify(oldResult.helper_metadata_status));
      assert.equal(JSON.stringify(tree(newResult.assembly.element)),JSON.stringify(tree(oldResult.assembly.element)));
      assert.deepEqual(b.calls.map(r=>r.id),a.calls.map(r=>r.id));
    }
  });

  test('P2 old omitted-provenance contrast holds same-helper metadata; explicit genuine supplied source/time now preserves both helpers plus Devices and separate anchor',()=>{
    const old=context(),oldCall=invoking(old,{fn:v6,anchor:true,helperSnapshot:native(old)});
    const oldResult=oldCall.run(),oldView=successful(old,oldCall,oldResult);
    assert.equal(oldResult.helper_metadata_status.status,'held');
    assert.equal(walk(oldView.element).filter(e=>e.className==='ps-native-helper-meta').length,0);
    for(const manual of [true,false]){
      const ctx=context(),raw=native(ctx),obs=observation(ctx,raw.records),before=JSON.stringify(obs);
      assert.equal(prepareOld({...ctx.stockInput,native_observations:obs}).status,'hold');
      const [prep,projection]=projected(ctx,obs);
      for(const row of obs.records){
        const id=row.member_id,canonical=byId(projection,id),original=prep.snapshot.records.find(r=>r.entity.entity_id===row.record.entity.entity_id);
        assert.equal(canonical.source_id,row.record.source_id);assert.equal(canonical.reported_at,row.record.reported_at);
        assert.equal(original.source_id,row.record.source_id);assert.equal(original.reported_at,row.record.reported_at);
        assert.equal(own(original.entity.attributes??{},'min'),false);assert.equal(own(original.entity.attributes??{},'duration'),false);
      }
      assert.equal(JSON.stringify(obs),before);
      const call=invoking(ctx,{manual,observations:obs,anchor:!manual,helperSnapshot:raw});
      const result=call.run(),view=successful(ctx,call,result);
      assert.equal(result.helper_metadata_status.status,'included');
      const adjuncts=walk(view.element).filter(e=>e.className==='ps-native-helper-meta');
      assert.equal(adjuncts.length,1);const text=adjuncts[0].textContent;
      assert.match(text,/Gemeldetes Minimum0/);assert.match(text,/Gemeldetes Maximum30/);
      assert.match(text,/Gemeldeter Timerzustandidle/);
      assert.match(text,/Gemeldete Dauer \(Timer-Attribut\)00:03:00/);
      for(const row of obs.records){const canonical=byId(view.projection,row.member_id);
        assert.equal(canonical.source_id,row.record.source_id);assert.equal(canonical.reported_at,row.record.reported_at);}
      const occupancy=resolveOccupancy(view.projection);
      if(manual)assert.deepEqual(occupancy,{declared:false});
      else{assert.equal(occupancy.display_state,'off');assert.equal(occupancy.id,ANCHOR_MEMBER);
        assert.equal(occupancy.report.source_id,'separate-anchor-source');assert.equal(occupancy.report.reported_at,'2030-01-01T09:00:00Z');}
      assert.equal(JSON.stringify(obs),before);
    }
  });

  test('P3 explicit subset and absent/null provenance do not invent a report or metadata; each supplied literal preserved',()=>{
    for(const variant of ['source','time','null','none','empty']){
      const ctx=context(),raw=clone(ctx.raw[0]);
      if(variant==='source')raw.source_id='literal-source';
      if(variant==='time')raw.reported_at='2030-01-01T10:05:00Z';
      if(variant==='null'){raw.source_id=null;raw.reported_at=null;}
      raw.entity.last_updated='must-not-be-used';raw.entity.attributes.irrelevant='never-copied';
      const obs=observation(ctx,variant==='empty'?[]:[raw]);
      const [prep,p]=projected(ctx,obs),number=byId(p,linkId(ctx,NUM)),timer=byId(p,linkId(ctx,TIMER));
      assert.equal(number.source_id,variant==='source'?'literal-source':null);
      assert.equal(number.reported_at,variant==='time'?'2030-01-01T10:05:00Z':null);
      assert.equal(timer.source_id,null);assert.equal(timer.reported_at,null);
      assert.equal(p.members.length,ctx.raw.length);
      const report=prep.snapshot.records.find(row=>row.entity.entity_id===NUM);
      assert.equal(own(report,'source_id'),['source','null'].includes(variant));
      assert.equal(own(report,'reported_at'),['time','null'].includes(variant));
      assert.equal(own(report.entity,'last_updated'),false);assert.equal(own(report.entity.attributes,'irrelevant'),false);
      assert.deepEqual(p.memberships,host(prepareOld(ctx.stockInput).definition,prepareOld(ctx.stockInput).snapshot).memberships);
    }
  });

  test('P4 original zero/negative zero, null/missing ordinary values and actual unknown reports remain exact',()=>{
    const cases=[
      {state:'0',numeric:0,unit:'min',nativeNumeric:0,expected:0},
      {state:'-0',numeric:-0,unit:'min',nativeNumeric:-0,expected:-0},
      {state:'0',numeric:null,unit:null,nativeNumeric:undefined,expected:null},
      {state:'unknown',numeric:undefined,unit:undefined,nativeNumeric:null,expected:null},
      {state:null,numeric:undefined,unit:undefined,nativeNumeric:undefined,expected:null}
    ];
    for(const c of cases){
      const ctx=context(),m=stockMember(ctx,NUM);m.state=c.state;
      for(const key of ['numeric','unit']){if(c[key]===undefined)delete m[key];else m[key]=c[key];}
      const record={snapshot_id:ctx.scope.snapshot_id,entity:{entity_id:NUM,state:c.state},
        source_id:'synthetic-report'};
      if(c.unit!==undefined&&c.unit!==null)record.entity.attributes={unit_of_measurement:c.unit};
      if(c.nativeNumeric!==undefined)record.numeric=c.nativeNumeric;
      const [prep,p]=projected(ctx,observation(ctx,[record])),r=byId(p,linkId(ctx,NUM));
      const actual=prep.snapshot.records.find(x=>x.entity.entity_id===NUM);
      assert.ok(Object.is(r.numeric,c.expected));assert.equal(r.state,c.state);assert.equal(r.source_id,'synthetic-report');
      assert.equal(actual.entity.state,c.state);assert.equal(own(actual,'numeric'),c.numeric!==undefined);
      if(c.numeric!==undefined)assert.ok(Object.is(actual.numeric,c.numeric));
      assert.equal(own(actual.entity,'attributes'),c.unit!==undefined);
    }
    for(const brightness of [0,-0,25,null]){
      const ctx=context(),m=stockMember(ctx,NUM);m.state='off';delete m.numeric;delete m.unit;m.brightnessPct=brightness;
      const record={snapshot_id:ctx.scope.snapshot_id,entity:{entity_id:NUM,state:'off'},brightnessPct:brightness};
      const [,p]=projected(ctx,observation(ctx,[record]));assert.ok(Object.is(byId(p,linkId(ctx,NUM)).brightnessPct,brightness));
    }
  });

  test('P5 malformed/mismatched explicit observations whole HOLD before any pane/formatter/plan work, old anchor not substituted',()=>{
    const edits=[
      o=>{o.scope={...o.scope,anchor:'wrong-anchor'};},o=>{o.scope={...o.scope,tag:'wrong-tag'};},
      o=>{o.scope={...o.scope,zone_id:'wrong-zone'};},o=>{o.scope={...o.scope,revision:7};},
      o=>{o.scope={...o.scope,snapshot_id:'wrong-snapshot'};},
      o=>{o.records[0].record.snapshot_id='wrong-snapshot';},
      o=>{o.records[0].member_id='foreign-member';},o=>{o.records[0].member_id=o.records[1].member_id;},
      o=>{o.records[0].record.entity.entity_id='foreign.entity';},
      o=>{o.records[0].record.entity.entity_id=ANCHOR;},
      o=>{o.records.push(o.records[0]);},
      o=>{o.records[0].record.entity.state='6';},
      o=>{o.records[0].record.entity.attributes.unit_of_measurement='s';},
      o=>{delete o.records[0].record.numeric;},
      o=>{o.records[0].record.numeric=0;},
      o=>{o.records[0].record.brightnessPct=0;},
      o=>{o.records[0].record.source_id='';},
      o=>{o.records[0].record.reported_at=123;},
      o=>{o.records[0].record.reported_at=undefined;},
      o=>{delete o.records[0].record.entity.state;},
      o=>{o.records[0].record.entity.attributes=null;},
      o=>{o.records[0].record.unexpected='not-admitted';},
      o=>{o.records[0].record.entity.attributes={unit_of_measurement:null};},
      o=>{o.records[0].record.entity.state=null;},
    ];
    for(const manual of [true,false])for(const edit of edits){
      const ctx=context(),obs=clone(observation(ctx));edit(obs);
      const direct=prepare({...ctx.stockInput,native_observations:obs});
      assert.equal(direct.status,'hold');assert.equal(direct.reason,REASON);assert.equal(direct.snapshot,null);
      const call=invoking(ctx,{manual,observations:obs,anchor:!manual,helperSnapshot:native(ctx)}),before=counters(ctx);
      held(ctx,call,before,call.run());
    }
    for(const pair of [{stock:0,raw:null},{stock:-0,raw:0},{stock:0,raw:-0}]){
      const ctx=context(),m=stockMember(ctx,NUM);m.state='0';m.numeric=pair.stock;
      const record={snapshot_id:ctx.scope.snapshot_id,entity:{entity_id:NUM,state:'0',attributes:{unit_of_measurement:m.unit}},numeric:pair.raw};
      const obs=observation(ctx,[record]),call=invoking(ctx,{observations:obs}),before=counters(ctx);
      held(ctx,call,before,call.run());
    }
    const ctx=context(),missing=ctx.members.find(m=>!own(m,'state'));
    const record={snapshot_id:ctx.scope.snapshot_id,entity:{entity_id:missing.id,state:null},source_id:'not-a-stock-report'};
    const obs=observation(ctx,[record]),call=invoking(ctx,{observations:obs}),before=counters(ctx);
    held(ctx,call,before,call.run());
    console.log('P5 held context/value/provenance cases',edits.length*2+4);
  });

  test('P6 existing Devices receives literal canonical provenance, rejects changed source/time before DOM/formatter and keeps original report formatting',()=>{
    const ctx=context(),[prep,p]=projected(ctx,observation(ctx));
    const scope=w04.scope;
    const calls=[],options={stockSnapshotText(row){assert.ok(ctx.members.includes(row));calls.push(row);return 'Original '+row.id;}};
    const input={scope,stock_preparation:prep,zone_projection:p};
    const oldBefore=counters(ctx);assert.equal(deviceOld(ctx.doc,input,options),null);assert.deepEqual(counters(ctx),oldBefore);
    const result=device(ctx.doc,input,options);assert.equal(result?.role,'devices');assert.equal(result.content.parentNode,null);
    assert.equal(calls.length,2);
    const selected=linkId(ctx,NUM);
    for(const key of ['source_id','reported_at'])for(const wrong of [null,'different-provenance']){
      const altered={...p,members:p.members.map(m=>m.id===selected?{...m,[key]:wrong}:m)};
      const before=counters(ctx),callsBefore=calls.length;
      assert.equal(device(ctx.doc,{...input,zone_projection:altered},options),null);
      assert.deepEqual(counters(ctx),before);assert.equal(calls.length,callsBefore);
    }
    for(const key of ['source_id','reported_at']){
      const altered={...prep,snapshot:{...prep.snapshot,records:prep.snapshot.records.map(r=>
        r.entity.entity_id===NUM?{...r,[key]:'different-native-provenance'}:r)}};
      const before=counters(ctx),callsBefore=calls.length;
      assert.equal(device(ctx.doc,{...input,stock_preparation:altered},options),null);
      assert.deepEqual(counters(ctx),before);assert.equal(calls.length,callsBefore);
    }
  });
  test('P7 same value full supplied report time remains literal; compressed-equivalent absence does not borrow change/update/receipt time',()=>{
    for(const full of [true,false]){
      const ctx=context(),raw=clone(ctx.raw[0]),sameValue=raw.entity.state;
      const change='2030-01-01T12:00:00Z',report='2030-01-01T12:03:00Z',receipt='2030-01-01T12:04:00Z';
      raw.entity.last_changed=change;raw.entity.last_updated=change;raw.entity.receipt_time=receipt;
      if(full){raw.entity.last_reported=report;raw.reported_at=report;}
      const [prep,p]=projected(ctx,observation(ctx,[raw])),canonical=byId(p,linkId(ctx,NUM));
      const prepared=prep.snapshot.records.find(r=>r.entity.entity_id===NUM);
      assert.equal(canonical.state,sameValue);assert.equal(canonical.numeric,5);
      assert.equal(canonical.reported_at,full?report:null);
      assert.equal(own(prepared,'reported_at'),full);
      for(const field of ['last_updated','last_changed','last_reported','receipt_time']){
        assert.equal(own(prepared.entity,field),false);
      }
    }
  });

}
