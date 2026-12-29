import test from 'node:test';
import assert from 'node:assert/strict';

export function registerIndependentHouseProfile({host,oldHouse,house,fixture}){
  const A='alpha-fictional-zone',B='beta-fictional-zone',C='foreign-fictional-zone';
  const MID='registry:fictional-portable-player',EID='media_player.fictional_portable';
  const LOCAL='registry:fictional-beta-only',LOCAL_EID='media_player.fictional_beta';
  const ANCHOR='registry:fictional-native-anchor';
  const scope=z=>({zone_id:z.zone_id,revision:z.revision,snapshot_id:z.snapshot_id});
  const snap=fixture.snapshot.snapshot_id;
  const absent=(status,reason)=>({status,reason,profile_id:null,label:null,media_member_id:null});
  const pick=(out,id)=>out.zones.find(z=>z.zone_id===id);
  const own=(o,k)=>Object.hasOwn(o,k);
  function zone(id,state,{shared=true,anchor=true,local=false}={}){
    const definition=structuredClone(fixture.definition),snapshot=structuredClone(fixture.snapshot);
    definition.zone_id=id;definition.revision=id===A?7:'7';
    if(shared){
      definition.memberships.push({member_id:MID,entity_id:EID,basis:id===A?['direct']:['effective']});
      if(state!==undefined)snapshot.records.push({snapshot_id:snap,entity:{entity_id:EID,state,attributes:{}},
        source_id:'fictional-shared-report',reported_at:'2030-01-01T10:00:00Z'});
    }
    if(local){
      definition.memberships.push({member_id:LOCAL,entity_id:LOCAL_EID,basis:['direct']});
      snapshot.records.push({snapshot_id:snap,entity:{entity_id:LOCAL_EID,state:'unavailable'}});
    }
    if(anchor){
      definition.presence_anchor_alias={member_id:ANCHOR,entity_id:'binary_sensor.fictional_anchor'};
      snapshot.presence_anchor_record={snapshot_id:snap,entity:{entity_id:'binary_sensor.fictional_anchor',state:id===A?'on':'off'}};
    }
    return host(definition,snapshot);
  }
  function selection(z,profile_id,media=undefined,label='  Gleiches Etikett  '){
    return {scope:scope(z),selection:{profile_id,label,...(media===undefined?{}:{media_member_id:media})}};
  }
  function declared(p){
    return {status:'selected',reason:'EXPLICIT_PROFILE_SELECTED',profile_id:p.selection.profile_id,
      label:p.selection.label,media_member_id:own(p.selection,'media_member_id')?p.selection.media_member_id:null};
  }
  const strip=out=>({...out,zones:out.zones.map(z=>Object.fromEntries(Object.entries(z).filter(([k])=>k!=='selected_profile')))});
  function compare(zones,profiles){
    const prior={snapshot_id:snap,zones};const old=oldHouse(prior);
    const input={...prior,profile_selections:profiles};
    const before=structuredClone(input);const actual=house(input);
    assert.deepEqual(input,before);
    assert.deepEqual(strip(actual),old);assert.equal(JSON.stringify(strip(actual)),JSON.stringify(old));
    assert.ok(Object.isFrozen(actual)&&actual.zones.every(z=>Object.isFrozen(z.selected_profile)));
    return actual;
  }

  test('actual native Host shared member, contradictory report and two distinct voluntary profiles',()=>{
    for(const as of ['playing','idle',undefined,null])for(const bs of ['playing','paused',undefined,'unavailable']){
      const a=zone(A,as),b=zone(B,bs,{local:true});
      const pa=selection(a,'profile-a',MID),pb=selection(b,'profile-b',MID);
      for(const rows of [[pa,pb],[pb,pa]]){
        const result=compare([b,a],rows),one=pick(result,A),two=pick(result,B);
        assert.deepEqual(one.selected_profile,declared(pa));assert.deepEqual(two.selected_profile,declared(pb));
        assert.equal(one.native_zone_occupancy.display_state,'on');
        assert.equal(two.native_zone_occupancy.display_state,'off');
        assert.ok(!result.members.some(m=>m.id===ANCHOR));
        const pool=result.members.filter(m=>m.id===MID);assert.equal(pool.length,1);
        assert.deepEqual(pool[0].memberships.map(m=>[m.zone_id,m.report_supplied]),[[A,as!==undefined],[B,bs!==undefined]]);
        const status=as===undefined&&bs===undefined?'not_supplied':
          as!==undefined&&bs!==undefined&&as!==bs?'conflicting_reports':'consistent_supplied';
        assert.equal(pool[0].report.status,status);
        if(status==='conflicting_reports'||status==='not_supplied')assert.equal(pool[0].report.value,null);
        else assert.equal(pool[0].report.value.state,as===undefined?bs:as);
      }
    }
  });

  test('no declaration, explicit none, invalid list and optional media absence stay distinct',()=>{
    const a=zone(A,'playing'),b=zone(B,undefined,{local:true});
    const old=oldHouse({snapshot_id:snap,zones:[b,a]});
    const out=house({snapshot_id:snap,zones:[b,a]});
    assert.equal(JSON.stringify(out),JSON.stringify(old));
    assert.ok(out.zones.every(z=>!own(z,'selected_profile')));
    for(const list of [[],[{scope:scope(a),selection:null}],[selection(a,'p-without-link')],[selection(a,'p-null-link',null)]]){
      const o=compare([a,b],list);
      assert.deepEqual(pick(o,B).selected_profile,absent('not_supplied','NO_PROFILE_SELECTION_SUPPLIED'));
      const wanted=list.length===0?absent('not_supplied','NO_PROFILE_SELECTION_SUPPLIED'):
        list[0].selection===null?absent('not_selected','EXPLICIT_NO_PROFILE_SELECTED'):declared(list[0]);
      assert.deepEqual(pick(o,A).selected_profile,wanted);
    }
    for(const list of [null,undefined,{},[selection(a,'p',MID),null],new Array(1)]){
      const o=compare([a,b],list);
      assert.ok(o.zones.every(z=>JSON.stringify(z.selected_profile)===JSON.stringify(absent('invalid','INVALID_PROFILE_SELECTION_LIST'))));
    }
  });

  test('opaque typed scope and actual local membership never borrow shared, foreign or native anchor identity',()=>{
    const a=zone(A,undefined,{shared:false}),b=zone(B,'playing',{local:true});
    const pb=selection(b,'explicit-b',MID);
    const wrong=[
      [{...selection(a,'wrong-revision'),scope:{...scope(a),revision:'7'}},'context_mismatch','PROFILE_SELECTION_SCOPE_MISMATCH'],
      [{...selection(a,'wrong-snapshot'),scope:{...scope(a),snapshot_id:'other'}},'context_mismatch','PROFILE_SELECTION_SCOPE_MISMATCH'],
      [selection(a,'shared-is-not-local',MID),'context_mismatch','PROFILE_MEDIA_MEMBER_NOT_LOCAL'],
      [selection(a,'other-local-only',LOCAL),'context_mismatch','PROFILE_MEDIA_MEMBER_NOT_LOCAL'],
      [selection(a,'anchor-not-member',ANCHOR),'context_mismatch','PROFILE_MEDIA_MEMBER_NOT_LOCAL'],
      [selection(a,'native-id-not-alias',EID),'context_mismatch','PROFILE_MEDIA_MEMBER_NOT_LOCAL'],
      [{...selection(a,'extra-scope'),scope:{...scope(a),extra:true}},'invalid','INVALID_PROFILE_SELECTION'],
      [{...selection(a,'malformed'),selection:{profile_id:' bad ',label:'literal'}},'invalid','INVALID_PROFILE_SELECTION'],
      [{...selection(a,'malformed'),selection:{profile_id:'p',label:' ',media_member_id:null}},'invalid','INVALID_PROFILE_SELECTION'],
    ];
    for(const [claim,status,reason] of wrong){
      const o=compare([b,a],[claim,pb]);
      assert.deepEqual(pick(o,A).selected_profile,absent(status,reason));
      assert.deepEqual(pick(o,B).selected_profile,declared(pb));
    }
    const foreign={scope:{zone_id:C,revision:7,snapshot_id:snap},
      selection:{profile_id:'foreign-profile',label:'unrelated',media_member_id:MID}};
    const o=compare([a,b],[foreign,pb]);
    assert.deepEqual(o.zones.map(z=>z.zone_id),[A,B]);
    assert.deepEqual(pick(o,A).selected_profile,absent('not_supplied','NO_PROFILE_SELECTION_SUPPLIED'));
    assert.deepEqual(pick(o,B).selected_profile,declared(pb));
  });

  test('duplicate claim permutations are neutral even with explicit none or stale typed scope',()=>{
    const a=zone(A,'idle'),b=zone(B,'playing',{local:true});
    const good=selection(a,'p',MID),none={scope:scope(a),selection:null},
      stale={...selection(a,'p',MID),scope:{...scope(a),revision:'7'}},pb=selection(b,'other',LOCAL);
    for(const candidates of [[good,good],[good,none],[good,stale],[none,stale]]){
      for(const claims of [candidates,candidates.slice().reverse()]){
        const o=compare([a,b],[claims[0],pb,claims[1]]);
        assert.deepEqual(pick(o,A).selected_profile,absent('ambiguous','MULTIPLE_PROFILE_SELECTIONS'));
        assert.deepEqual(pick(o,B).selected_profile,declared(pb));
      }
    }
    const immutable=Object.freeze({scope:Object.freeze(scope(a)),selection:Object.freeze({...good.selection})});
    assert.deepEqual(pick(compare([a,b],Object.freeze([immutable,pb])),A).selected_profile,declared(good));
  });
}
