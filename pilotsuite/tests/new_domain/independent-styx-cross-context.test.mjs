import assert from 'node:assert/strict';

/* Test-only caller factory for independent actual V10 App→Styx intersection.
 * Reuses the existing exact V10 synthetic zone, graph/params and computed W08
 * fixture. No raw Home Assistant, provider, data retrieval or mock App result.
 * Final independent test registrations will bind exact sealed new DTO fields. */
export function makeIndependentStyxCrossContextFixture({project,compose,fixture}){
  const A='zone-reading-room', B='zone-other-room', SNAP='snapshot-17', X='sensor.reading_lux';
  const MEDIA='media_player.fictive_shared_styx_context', MISSING_MEDIA='media_player.fictive_unreported_styx_context';
  const MISSING_SENSOR='sensor.fictive_unreported_styx_context';
  const START=1800000000000000;
  const zoneScope=zone=>({zone_id:zone,revision:zone===A?7:'other-definition-v1',snapshot_id:SNAP});
  const moduleScope=(zone,module_id='lighting')=>({...zoneScope(zone),module_id});
  const clone=structuredClone;
  const makeView=(zone,{missingMedia=false}={})=>{
    const a=zone===A,raw=fixture.inputFixture(zone,zoneScope(zone).revision,{learning:a}),
      {zoneSnapshot,...companions}=raw;
    zoneSnapshot.memberships.push({id:MEDIA,basis:['direct']},{id:MISSING_MEDIA,basis:['direct']},{id:MISSING_SENSOR,basis:['direct']});
    if(!missingMedia)zoneSnapshot.members.push({id:MEDIA,snapshot_id:SNAP,state:a?'paused':'playing',
      source_id:a?'fictive-report-source-a':'fictive-report-source-b',
      reported_at:a?'2030-01-02T03:04:05Z':'2030-01-03T03:04:05Z'});
    const projection=project(zoneSnapshot),doc=fixture.documentFixture();
    const view=compose(doc,projection,companions,{stockSnapshotText(member){
      return member.numeric===null?'Fiktive Meldung '+String(member.state):String(member.numeric)+' '+member.unit;
    }});
    assert.equal(view.projection,projection);
    return {view,raw,doc,projection,scope:moduleScope(zone),zoneScope:zoneScope(zone)};
  };
  const makePair=opts=>{const a=makeView(A,opts),b=makeView(B);return {a,b,zoneViews:[a.view,b.view]};};
  const history=(zone,{request_id,source_id,unit='lx',member_id=X,reference_id='selected-lux',
    module_id='lighting',start_us=START,values=[0,2,4]}={})=>{
    const context={scope:moduleScope(zone,module_id),member_id,reference_id,source_id,unit,time_basis:'unix_epoch_us'};
    return {request_id,context,window:{start_us,end_us:start_us+20},
      coverage:[{context,start_us,end_us:start_us+10,status:'covered'},
        {context,start_us:start_us+10,end_us:start_us+20,status:'unknown'}],
      samples:[{context,sample_id:request_id+'-a',timestamp_us:start_us,status:'recorded',value:values[0],unit},
        {context,sample_id:request_id+'-b',timestamp_us:start_us+10,status:'recorded',value:values[1],unit},
        {context,sample_id:request_id+'-gap',timestamp_us:start_us+15,status:'unknown',value:null,unit:null},
        {context,sample_id:request_id+'-c',timestamp_us:start_us+20,status:'recorded',value:values[2],unit}],
      carry_in:{context,sample_id:request_id+'-prior',timestamp_us:start_us-1,status:'recorded',value:11,unit}};
  };
  const historyA=history(A,{request_id:'fictional-history-a',source_id:'fictive-recorder-source-a'});
  const historyAlt=history(A,{request_id:'fictional-history-alt-a',source_id:'fictive-recorder-alt-a',start_us:START+100,values:[8,3,0]});
  const historyUnit=history(A,{request_id:'fictional-history-unit-a',source_id:'fictive-recorder-unit-a',unit:'klx',start_us:START+200,values:[2,1.5,1.75]});
  const historyOtherModule=history(A,{request_id:'fictional-history-overview-a',source_id:'fictive-recorder-overview-a',module_id:'overview',reference_id:null,start_us:START+300});
  const historyMissingCurrent=history(A,{request_id:'fictional-history-missing-current',source_id:'fictive-recorder-missing-current',
    member_id:MISSING_SENSOR,reference_id:null,start_us:START+400,values:[0,1,7]});
  const historyB=history(B,{request_id:'fictional-history-b',source_id:'fictive-recorder-source-b',start_us:START+500,values:[5,6,9]});
  const historyRequests=[historyA,historyAlt,historyUnit,historyOtherModule,historyMissingCurrent,historyB];
  const selection=zone=>({profile_id:zone===A?'fictive-voluntary-profile-a':'fictive-voluntary-profile-b',
    label:zone===A?'Freiwillige ruhige Auswahl A':'Freiwillige Auswahl B',media_member_id:MEDIA});
  const profile_selections=[{scope:zoneScope(A),selection:selection(A)},{scope:zoneScope(B),selection:selection(B)}];
  const document=zone=>({scope:moduleScope(zone),references:[{document_id:'fictive-cross-doc-'+(zone===A?'a':'b'),
    document_type:'manual',source_label:'Fiktive Dokumentreferenz',source_reference:'opaque-fictive-doc-ref',
    declared_validity:'unknown',document_date:'2031-01-03'}]});
  const historySelection=r=>({member_id:r.context.member_id,request_id:r.request_id});
  const profileQuestion=zone=>({scope:zoneScope(zone)});
  const input=(pair,{zone=A,styxExtras={},historyRows=historyRequests,profileRows=profile_selections,omitProfiles=false}={})=>({
    snapshot_id:SNAP,zoneViews:pair.zoneViews,historyRequests:clone(historyRows),
    ...(omitProfiles?{}:{profile_selections:clone(profileRows)}),
    styxSelection:{scope:moduleScope(zone),documentRequest:document(zone),...styxExtras}
  });
  const entry=(app,r)=>{const found=app.historyProjections.entries.filter(e=>e.request_id===r.request_id);assert.equal(found.length,1);const e=found[0];
    assert.deepEqual(e.result.context,r.context);assert.deepEqual(e.result.window,r.window);return e;};
  const houseZone=(app,zone)=>{const found=app.houseState.zones.filter(z=>z.zone_id===zone);assert.equal(found.length,1);return found[0];};
  const baseStyx=app=>{const {history_knowledge,profile_knowledge,...base}=app.styxContext.result;return base;};
  return {A,B,SNAP,X,MEDIA,MISSING_MEDIA,MISSING_SENSOR,START,zoneScope,moduleScope,makeView,makePair,history,historyRequests,historyA,
    historyAlt,historyUnit,historyOtherModule,historyMissingCurrent,historyB,selection,profile_selections,document,historySelection,profileQuestion,
    input,entry,houseZone,baseStyx,clone};
}


import test from 'node:test';
export function registerIndependentStyxCrossContext({priorApp,app,project,compose,fixture}){
  const f=makeIndependentStyxCrossContextFixture({project,compose,fixture});
  const {A,B,X,MEDIA,MISSING_MEDIA,historyA,historyAlt,historyUnit,historyOtherModule,historyMissingCurrent,historyB,
    historySelection,profileQuestion,profile_selections,historyRequests,makePair,input,entry,houseZone,baseStyx,selection,zoneScope,moduleScope}=f;
  const own=(x,k)=>Object.hasOwn(x,k);
  function r(pair,opts){const req=input(pair,opts);const result=app(req);
    assert.equal(result.styxContext.status,'projected');assert.equal(result.zoneViews[0],pair.a.view);assert.equal(result.zoneViews[1],pair.b.view);
    assert.equal(result.styxContext.scope,pair.zoneViews.find(v=>v.projection.zone_id===(opts?.zone??A)).moduleViews.find(m=>m.scope.module_id==='lighting').scope);
    return result;
  }
  const keyset=(v,expected)=>assert.deepEqual(Object.keys(v).sort(),expected.slice().sort());
  function rest(v){const {statement_limit,...data}=v;assert.equal(typeof statement_limit,'string');assert.ok(statement_limit.length>20);return data;}
  function historicFact(result,req,{value,currentValue=0,currentUnit='lx',currentStatus=req.context.unit==='lx'?'reported_numeric':'unit_mismatch',currentSame=req.context.unit==='lx',
    currentTime='2030-01-01T10:00:00Z',currentSource=true}){
    const e=entry(result,req),h=result.styxContext.result.history_knowledge;
    const projected={
      status:'provided',reason:'same_scope_existing_history',request_id:req.request_id,member_id:req.context.member_id,
      recorder:{source_declared:true,time_basis:'unix_epoch_us',unit:req.context.unit},
      window:req.window,
      recorded:{supplied_point_count:3,gap_record_count:1,unproven_span_count:1,
        last_recorded:{value,unit:req.context.unit,timestamp_us:req.window.end_us}},
      current:{status:currentStatus,same_unit:currentSame,value:currentValue,unit:currentUnit,reported_at:currentTime,source_declared:currentSource}
    };
    assert.deepEqual(rest(h),projected);
    assert.equal(e.result.last_recorded_point.value,value);
    assert.equal(e.result.current_report.status,currentStatus);assert.equal(e.result.current_report.same_unit,currentSame);
    const serialized=JSON.stringify(h);
    assert.ok(!serialized.includes(req.context.source_id));assert.ok(!serialized.includes(req.carry_in.sample_id));
    assert.ok(req.samples.every(s=>!serialized.includes(s.sample_id)));
    assert.ok(!serialized.includes('"points":'));assert.ok(!serialized.includes('"segments":'));
    assert.ok(!serialized.includes('"coverage":'));assert.ok(!serialized.includes('"samples":'));
    assert.ok(!serialized.includes('"source_id":'));
    return h;
  }
  function selectedProfile(result,zone,{member=MEDIA,reportStatus='reported',reportedState=zone===A?'paused':'playing',
    reportedAt=zone===A?'2030-01-02T03:04:05Z':'2030-01-03T03:04:05Z',reportedSource=true}={}){
    const h=result.styxContext.result.profile_knowledge,p=houseZone(result,zone).selected_profile;
    assert.equal(p.status,'selected');assert.equal(p.reason,'EXPLICIT_PROFILE_SELECTED');
    assert.equal(p.media_member_id,member);
    assert.deepEqual(rest(h),{status:'selected',reason:'EXPLICIT_PROFILE_SELECTED',
      selection:{profile_id:p.profile_id,label:p.label,media_member_id:member},
      media_report:member===null?null:{status:reportStatus,reported_state:reportedState,reported_at:reportedAt,source_declared:reportedSource}});
    assert.ok(!JSON.stringify(h).includes('fictive-report-source-'));
    assert.ok(!JSON.stringify(h).includes('"source_id":'));
    return h;
  }
  function neutralHistory(result,status,reason){
    assert.deepEqual(rest(result.styxContext.result.history_knowledge),
      {status,reason,request_id:null,member_id:null,recorder:null,window:null,recorded:null,current:null});
  }
  function neutralProfile(result,status,reason){
    assert.deepEqual(rest(result.styxContext.result.profile_knowledge),{status,reason,selection:null,media_report:null});
  }
  function comparePrior(pair,options,result){
    // Compare the actual existing App, not a reconstruction of other outputs.
    const {styxExtras={},...oldOptions}=options??{};
    const oldInput=input(pair,{...oldOptions,styxExtras:Object.fromEntries(Object.entries(styxExtras).filter(([k])=>!['historySelection','profileQuestion'].includes(k)))});
    const old=priorApp(oldInput);
    assert.deepEqual(baseStyx(result),old.styxContext.result);
    assert.deepEqual(result.historyProjections,old.historyProjections);
    assert.deepEqual(result.houseState,old.houseState);assert.deepEqual(result.templateOffers,old.templateOffers);
    assert.deepEqual(result.nativeInventories,old.nativeInventories);
    assert.equal(result.zoneViews[0],old.zoneViews[0]);assert.equal(result.zoneViews[1],old.zoneViews[1]);
    return old;
  }
  test('old omission exact despite actual histories and profiles; explicit nullable requests remain independent and never imply facts',()=>{
    for(const zone of [A,B]){
      const pair=makePair(),opts={zone},old=priorApp(input(pair,opts)),now=r(pair,opts);
      assert.deepEqual(now,old);assert.equal(own(now.styxContext.result,'history_knowledge'),false);
      assert.equal(own(now.styxContext.result,'profile_knowledge'),false);
      const onlyH=r(pair,{zone,styxExtras:{historySelection:null}});neutralHistory(onlyH,'not_provided','explicit_not_provided');
      assert.equal(own(onlyH.styxContext.result,'profile_knowledge'),false);comparePrior(pair,{zone},onlyH);
      const onlyP=r(pair,{zone,styxExtras:{profileQuestion:null}});neutralProfile(onlyP,'not_provided','explicit_not_provided');
      assert.equal(own(onlyP.styxContext.result,'history_knowledge'),false);comparePrior(pair,{zone},onlyP);
    }
  });
  test('one explicit same-module history selection among several distinct requests incl true zero/cross-unit/missing-current; no source or series copied',()=>{
    const pair=makePair(),choices=[
      [historyA,{value:4}],[historyAlt,{value:0}],[historyUnit,{value:1.75}],
      [historyMissingCurrent,{value:7,currentValue:null,currentUnit:null,currentStatus:'not_supplied',currentSame:null,currentTime:null,currentSource:false}]
    ];
    for(const rows of [historyRequests,historyRequests.slice().reverse()]){
      for(const [req,wanted] of choices){
        const opts={historyRows:rows,styxExtras:{historySelection:historySelection(req),profileQuestion:profileQuestion(A)}};
        const now=r(pair,opts);const h=historicFact(now,req,wanted);selectedProfile(now,A);
        assert.equal(h.recorded.last_recorded.timestamp_us,req.window.end_us);
        const old=comparePrior(pair,opts,now);assert.equal(old.historyProjections.entries.length,historyRequests.length);
      }
    }
  });
  test('voluntary profile is explicit local selection, never global shared-media report or declared playback; no-link/missing-local member remains honest',()=>{
    const pair=makePair();
    for(const zone of [A,B]){
      const req=zone===A?historyUnit:historyB,opts={zone,styxExtras:{historySelection:historySelection(req),profileQuestion:profileQuestion(zone)}};
      const now=r(pair,opts);selectedProfile(now,zone);historicFact(now,req,{value:zone===A?1.75:9});
      comparePrior(pair,opts,now);
    }
    const profiles=profile_selections.map(row=>row.scope.zone_id===A?{scope:row.scope,selection:{profile_id:selection(A).profile_id,label:selection(A).label}}:row);
    let opts={profileRows:profiles,styxExtras:{profileQuestion:profileQuestion(A)}},now=r(pair,opts);
    selectedProfile(now,A,{member:null});comparePrior(pair,opts,now);
    // Shared member exists in B with actual playing State but A has no report.
    const missingPair=makePair({missingMedia:true});opts={styxExtras:{profileQuestion:profileQuestion(A)}};
    now=r(missingPair,opts);selectedProfile(now,A,{reportStatus:'not_supplied',reportedState:null,reportedAt:null,reportedSource:false});
    comparePrior(missingPair,opts,now);
    const explicitlyMissing=profile_selections.map(row=>row.scope.zone_id===A?
      {scope:row.scope,selection:{...row.selection,media_member_id:MISSING_MEDIA}}:row);
    opts={profileRows:explicitlyMissing,styxExtras:{profileQuestion:profileQuestion(A)}};now=r(pair,opts);
    selectedProfile(now,A,{member:MISSING_MEDIA,reportStatus:'not_supplied',reportedState:null,reportedAt:null,reportedSource:false});
    comparePrior(pair,opts,now);
  });
  test('shared/foreign same member, other module, unknown and malformed selection are neutral only in history subsection; existing App duplicates still reject',()=>{
    const pair=makePair(),malformed=[
      [null,'not_provided','explicit_not_provided'],[undefined,'unknown','invalid_history_selection'],
      [historySelection(historyB),'unknown','history_scope_or_member_mismatch'],
      [historySelection(historyOtherModule),'unknown','history_scope_or_member_mismatch'],
      [{member_id:MEDIA,request_id:historyA.request_id},'unknown','history_scope_or_member_mismatch'],
      [{member_id:X,request_id:'fictive-absent-request'},'unknown','history_request_not_owned'],
      [[], 'unknown','invalid_history_selection'], [[historySelection(historyA),historySelection(historyAlt)],'unknown','invalid_history_selection'],
      [{...historySelection(historyA),extra:1},'unknown','invalid_history_selection'],
      [{...historySelection(historyA),request_id:' '},'unknown','invalid_history_selection']
    ];
    for(const [question,status,reason] of malformed){
      const opts={styxExtras:{historySelection:question,profileQuestion:profileQuestion(A)}},now=r(pair,opts);
      neutralHistory(now,status,reason);selectedProfile(now,A);comparePrior(pair,opts,now);
    }
    const dup={historyRows:[historyA,historyA],styxExtras:{historySelection:historySelection(historyA),profileQuestion:profileQuestion(A)}};
    assert.throws(()=>app(input(pair,dup)),TypeError);assert.throws(()=>priorApp(input(pair,{historyRows:[historyA,historyA]})),TypeError);
  });
  test('profile questions and actual House profile states neutral independently of valid history and W08/document facts',()=>{
    const pair=makePair(),q=[
      [null,'not_provided','explicit_not_provided'],[undefined,'unknown','invalid_profile_question'],
      [profileQuestion(B),'unknown','profile_question_scope_mismatch'],
      [{scope:{...zoneScope(A),revision:'7'}},'unknown','profile_question_scope_mismatch'],
      [{scope:{...zoneScope(A),snapshot_id:'foreign'}},'unknown','profile_question_scope_mismatch'],
      [{scope:{...zoneScope(A),extra:true}},'unknown','invalid_profile_question'],
      [[profileQuestion(A)],'unknown','invalid_profile_question'],
      [{scope:zoneScope(A),extra:1},'unknown','invalid_profile_question']
    ];
    for(const [question,status,reason] of q){
      const opts={styxExtras:{historySelection:historySelection(historyAlt),profileQuestion:question}},now=r(pair,opts);
      neutralProfile(now,status,reason);historicFact(now,historyAlt,{value:0});comparePrior(pair,opts,now);
    }
    const suppliedRows=[
      [{omitProfiles:true},'not_provided','profile_not_supplied'],
      [{profileRows:[]},'not_supplied','NO_PROFILE_SELECTION_SUPPLIED'],
      [{profileRows:[{scope:zoneScope(A),selection:null}]},'not_selected','EXPLICIT_NO_PROFILE_SELECTED'],
      [{profileRows:[...profile_selections,profile_selections[0]]},'ambiguous','MULTIPLE_PROFILE_SELECTIONS'],
      [{profileRows:[{scope:zoneScope(A),selection:{profile_id:'',label:'Fiktive ungültige Auswahl'}}]},'invalid','INVALID_PROFILE_SELECTION']
    ];
    for(const [field,status,reason] of suppliedRows){
      const opts={...field,styxExtras:{historySelection:historySelection(historyAlt),profileQuestion:profileQuestion(A)}},now=r(pair,opts);
      neutralProfile(now,status,reason);historicFact(now,historyAlt,{value:0});comparePrior(pair,opts,now);
      if(!field.omitProfiles){const hp=houseZone(now,A).selected_profile;assert.equal(hp.status,status);assert.equal(hp.reason,reason);}
    }
  });
  test('explicit A→B→A selection on same genuine pair cannot retain stale history/profile; actual local context and old W08/docs preserved',()=>{
    const pair=makePair(),aOpts={styxExtras:{historySelection:historySelection(historyUnit),profileQuestion:profileQuestion(A)}};
    const bOpts={zone:B,styxExtras:{historySelection:historySelection(historyB),profileQuestion:profileQuestion(B)}};
    const a=r(pair,aOpts),b=r(pair,bOpts),again=r(pair,aOpts);
    historicFact(a,historyUnit,{value:1.75});historicFact(b,historyB,{value:9});historicFact(again,historyUnit,{value:1.75});
    selectedProfile(a,A);selectedProfile(b,B);selectedProfile(again,A);
    assert.deepEqual(again.styxContext.result,a.styxContext.result);
    assert.notEqual(a.styxContext.result.history_knowledge.request_id,b.styxContext.result.history_knowledge.request_id);
    assert.notEqual(a.styxContext.result.profile_knowledge.selection.profile_id,b.styxContext.result.profile_knowledge.selection.profile_id);
    assert.deepEqual(a.historyProjections,b.historyProjections);assert.deepEqual(a.houseState,b.houseState);
    for(const [opts,result] of [[aOpts,a],[bOpts,b],[aOpts,again]])comparePrior(pair,opts,result);
  });
}
