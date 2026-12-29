import test from 'node:test';
import assert from 'node:assert/strict';

export function registerVoluntaryHouseProfileTests({projectZoneRoleReferences,priorHouse,currentHouse}){
  const SNAP='synthetic-profile-snapshot',ZONE_A='fictitious-zone-a',ZONE_B='fictitious-zone-b',
    ZONE_C='fictitious-zone-c',SHARED='fictional-shared-media-member',ONLY_B='fictional-b-member';
  const scope=(p)=>({zone_id:p.zone_id,revision:p.revision,snapshot_id:p.snapshot_id});
  const pick=(out,id)=>out.zones.find(z=>z.zone_id===id);
  const own=(o,k)=>Object.hasOwn(o,k);
  function zone(zone_id,revision,state,{shared=true,anchor=true,extraMember=false}={}){
    const presence=zone_id+'-ordinary-presence',other=zone_id+'-literal-select';
    const memberships=[{id:presence,basis:['direct']},{id:other,basis:['direct']}];
    const members=[{id:presence,snapshot_id:SNAP,state:zone_id===ZONE_A?'on':'off'},
      // Not a profile selection contract. Same report remains ordinary.
      {id:other,snapshot_id:SNAP,state:'Fiktives Profil'}];
    if(shared){
      memberships.push({id:SHARED,basis:['direct','effective']});
      if(state!==undefined)members.push({id:SHARED,snapshot_id:SNAP,state,
        source_id:'fictional-existing-report',reported_at:'2030-01-01T12:03:00Z'});
    }
    if(extraMember)memberships.push({id:ONLY_B,basis:['direct']});
    const input={zone_id,revision,snapshot_id:SNAP,memberships,members,
      modules:[{zone_id,revision,module_id:zone_id+'-module'}],
      assignments:[{zone_id,revision,module_id:null,role:'presence',reference_id:zone_id+'-presence-ref',
        member_ids:[presence],report_member_id:presence}]};
    if(anchor)input.presence_anchor_report={id:zone_id+'-native-anchor-report',
      report:{id:zone_id+'-native-anchor-report',snapshot_id:SNAP,state:'off',source_id:'separate-native-anchor'}};
    return projectZoneRoleReferences(input);
  }
  const profile=(p,profile_id='explicit-profile-1',label='Fiktiv gewählt',media_member_id=SHARED)=>
    ({scope:scope(p),selection:{profile_id,label,media_member_id}});
  const neutral=(status,reason)=>({status,reason,profile_id:null,label:null,media_member_id:null});
  const selected=(p)=>({status:'selected',reason:'EXPLICIT_PROFILE_SELECTED',profile_id:p.selection.profile_id,
    label:p.selection.label,media_member_id:own(p.selection,'media_member_id')?p.selection.media_member_id:null});
  const strip=out=>({...out,zones:out.zones.map(z=>Object.fromEntries(Object.entries(z).filter(([k])=>k!=='selected_profile')))});
  function run(zones,profiles){
    const original={snapshot_id:SNAP,zones},old=priorHouse(original),before=JSON.stringify(zones);
    const input={...original,profile_selections:profiles},profileBefore=JSON.stringify(profiles);
    const result=currentHouse(input);
    assert.deepEqual(strip(result),old);assert.equal(JSON.stringify(strip(result)),JSON.stringify(old));
    assert.equal(JSON.stringify(zones),before);assert.equal(JSON.stringify(profiles),profileBefore);
    for(const z of result.zones)assert.ok(Object.isFrozen(z.selected_profile));
    assert.ok(Object.isFrozen(result));return result;
  }

  test('W10-1 omitted optional profile list is byte-identical old House with ordinary/native presence, shared, conflicting and missing reports',()=>{
    for(const pair of [['playing','playing'],['idle','playing'],[undefined,'playing'],[null,'unknown'],['off','unavailable']]){
      const zones=[zone(ZONE_B,'revision-b',pair[1],{extraMember:true}),zone(ZONE_A,7,pair[0]),zone(ZONE_C,0,undefined,{shared:false,anchor:false})];
      const input={snapshot_id:SNAP,zones},old=priorHouse(input),actual=currentHouse(input);
      assert.equal(JSON.stringify(actual),JSON.stringify(old));assert.deepEqual(actual,old);
      assert.ok(actual.zones.every(z=>!own(z,'selected_profile')));
    }
  });

  test('W10-2 explicit chosen profile remains independent of all reported media states and is not inferred from literal existing reports',()=>{
    for(const state of ['playing','idle','off','paused','unknown','unavailable',null,'',undefined]){
      const a=zone(ZONE_A,7,state),selection=profile(a,'stable-profile-id','  Fiktiv gewählt  ');
      const out=run([a],[selection]);const local=pick(out,ZONE_A),shared=out.members.find(m=>m.id===SHARED);
      assert.deepEqual(local.selected_profile,selected(selection));
      assert.equal(local.reported_presence.display_state,'on');assert.equal(local.native_zone_occupancy.display_state,'off');
      assert.equal(shared.report.value?.state,state===undefined?undefined:state);
      assert.equal(shared.report.status,state===undefined?'not_supplied':'consistent_supplied');
      const noSelection=run([a],[{scope:scope(a),selection:null}]);
      assert.deepEqual(noSelection.zones[0].selected_profile,neutral('not_selected','EXPLICIT_NO_PROFILE_SELECTED'));
      const absent=run([a],[]);
      assert.deepEqual(absent.zones[0].selected_profile,neutral('not_supplied','NO_PROFILE_SELECTION_SUPPLIED'));
    }
  });

  test('W10-3 same existing shared member once, independent zone profiles and distinct local missing/conflicting reports',()=>{
    for(const states of [['playing','playing'],['playing','idle'],[undefined,'playing']]){
      const a=zone(ZONE_A,7,states[0]),b=zone(ZONE_B,'rev-b',states[1],{extraMember:true});
      const c=zone(ZONE_C,'rev-c',undefined,{shared:false,anchor:false});
      const pa=profile(a,'quiet-profile','Gleiche Beschriftung'),pb=profile(b,'bright-profile','Gleiche Beschriftung');
      const out=run([b,c,a],[pb,pa]);
      assert.deepEqual(pick(out,ZONE_A).selected_profile,selected(pa));
      assert.deepEqual(pick(out,ZONE_B).selected_profile,selected(pb));
      assert.deepEqual(pick(out,ZONE_C).selected_profile,neutral('not_supplied','NO_PROFILE_SELECTION_SUPPLIED'));
      assert.equal(out.members.filter(m=>m.id===SHARED).length,1);
      const shared=out.members.find(m=>m.id===SHARED);
      assert.deepEqual(shared.memberships.map(m=>m.zone_id),[ZONE_A,ZONE_B]);
      assert.equal(shared.report.status,states[0]==='playing'&&states[1]==='idle'?'conflicting_reports':'consistent_supplied');
      const foreign=run([a,b],[profile(a,'p','Fiktiv',ONLY_B),pb]);
      assert.deepEqual(pick(foreign,ZONE_A).selected_profile,neutral('context_mismatch','PROFILE_MEDIA_MEMBER_NOT_LOCAL'));
      assert.deepEqual(pick(foreign,ZONE_B).selected_profile,selected(pb));
    }
  });

  test('W10-4 explicit profile without optional media relation or explicit null does not infer a member',()=>{
    const a=zone(ZONE_A,7,'playing');
    for(const selection of [{profile_id:'explicit-profile-id',label:'Fiktiv'},
      {profile_id:'explicit-profile-id',label:'Fiktiv',media_member_id:null}]){
      const p={scope:scope(a),selection},out=run([a],[p]);
      assert.deepEqual(out.zones[0].selected_profile,selected(p));
      assert.equal(out.zones[0].selected_profile.media_member_id,null);
    }
    const withoutReport=zone(ZONE_A,7,undefined),p=profile(withoutReport);
    assert.deepEqual(run([withoutReport],[p]).zones[0].selected_profile,selected(p));
  });

  test('W10-5 exact typed zone context and explicit foreign list members remain neutral with no roster expansion',()=>{
    const a=zone(ZONE_A,7,'playing'),b=zone(ZONE_B,'7','playing'),pb=profile(b);
    for(const wrong of [{...scope(a),revision:'7'},{...scope(a),revision:8},
      {...scope(a),snapshot_id:'foreign-snapshot'}]){
      const pa={...profile(a),scope:wrong},out=run([a,b],[pa,pb]);
      assert.deepEqual(pick(out,ZONE_A).selected_profile,neutral('context_mismatch','PROFILE_SELECTION_SCOPE_MISMATCH'));
      assert.deepEqual(pick(out,ZONE_B).selected_profile,selected(pb));
    }
    for(const foreign of ['foreign-zone','synthetic-other-zone']){
      const record={...profile(a),scope:{...scope(a),zone_id:foreign}};
      const out=run([a,b],[record,pb]);
      assert.equal(out.zones.length,2);
      assert.deepEqual(pick(out,ZONE_A).selected_profile,neutral('not_supplied','NO_PROFILE_SELECTION_SUPPLIED'));
      assert.deepEqual(pick(out,ZONE_B).selected_profile,selected(pb));
    }
    const c=zone(ZONE_C,-0,'playing'),p={...profile(c),scope:{...scope(c),revision:0}};
    assert.deepEqual(run([c],[p]).zones[0].selected_profile,neutral('context_mismatch','PROFILE_SELECTION_SCOPE_MISMATCH'));
  });

  test('W10-6 multiple claims for same current zone never select first, even identical or stale, keep sibling selection exact',()=>{
    const a=zone(ZONE_A,7,'playing'),b=zone(ZONE_B,'r-b','idle'),pa=profile(a),pb=profile(b);
    const rows=[pa,{...pa,selection:{...pa.selection,profile_id:'different'}} ,
      {...pa,scope:{...scope(a),snapshot_id:'stale-snapshot'}},{scope:scope(a),selection:null}];
    for(const second of rows)for(const order of [[pa,second,pb],[pb,second,pa]]){
      const out=run([a,b],order);
      assert.deepEqual(pick(out,ZONE_A).selected_profile,neutral('ambiguous','MULTIPLE_PROFILE_SELECTIONS'));
      assert.deepEqual(pick(out,ZONE_B).selected_profile,selected(pb));
    }
  });

  test('W10-7 malformed scoped claims neutral locally, malformed unscoped/list claims neutral consistently without losing House media data',()=>{
    const a=zone(ZONE_A,7,'playing'),b=zone(ZONE_B,'r-b','idle'),pa=profile(a),pb=profile(b);
    const malformed=[{scope:scope(a)}, {...pa,unexpected:'ignored-not-accepted'},
      {scope:{...scope(a),extra:'not-context'},selection:pa.selection},
      {scope:{zone_id:ZONE_A,revision:7},selection:pa.selection},
      {...pa,selection:{profile_id:'',label:'Fiktiv'}},
      {...pa,selection:{profile_id:' profile ',label:'Fiktiv'}},
      {...pa,selection:{profile_id:'profile',label:''}},
      {...pa,selection:{profile_id:'profile',label:'  '}},
      {...pa,selection:{profile_id:'profile',label:12}},
      {...pa,selection:{profile_id:'profile',label:'Fiktiv',media_member_id:undefined}},
      {...pa,selection:{profile_id:'profile',label:'Fiktiv',media_member_id:false}},
      {...pa,selection:{...pa.selection,playing:true}}, {...pa,selection:undefined}];
    for(const v of malformed){
      const out=run([a,b],[v,pb]);
      assert.deepEqual(pick(out,ZONE_A).selected_profile,neutral('invalid','INVALID_PROFILE_SELECTION'));
      assert.deepEqual(pick(out,ZONE_B).selected_profile,selected(pb));
    }
    for(const v of [null,undefined,{},'incorrect',Array(2),[pa,null],[pa,{selection:{profile_id:'id'}}]]){
      const out=run([a,b],v);
      for(const z of out.zones)assert.deepEqual(z.selected_profile,neutral('invalid','INVALID_PROFILE_SELECTION_LIST'));
    }
    console.log('W10 optional malformed contexts',malformed.length+7);
  });

  test('W10-8 optional profile cannot repair existing invalid House/W02 composition and never freezes supplied profile input',()=>{
    const a=zone(ZONE_A,7,'playing'),pa=profile(a),input={snapshot_id:SNAP,zones:[a],profile_selections:[pa]};
    const p=currentHouse(input).zones[0].selected_profile;
    assert.equal(Object.isFrozen(pa),false);assert.equal(Object.isFrozen(pa.selection),false);
    assert.equal(Object.isFrozen(pa.scope),false);assert.equal(Object.isFrozen(p),true);assert.notStrictEqual(p,pa.selection);
    assert.throws(()=>currentHouse({...input,snapshot_id:'wrong-snapshot'}),TypeError);
    assert.throws(()=>currentHouse({...input,zones:[a,a]}),TypeError);
    assert.throws(()=>currentHouse({...input,unknown_top_level:true}),TypeError);
  });
}
