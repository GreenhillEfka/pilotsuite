import test from 'node:test';
import assert from 'node:assert/strict';

/* All fixture inputs enter the actual independently cleared W02 V2 producer.
 * Some tests then deliberately mutate the projected records to test this
 * composition boundary; no raw household data or device calls. */
export function registerHouseStateTests(projectZoneRoleReferences,projectHouseState){
  const S='snapshot-house-fixture-1';
  const MEDIA='media_player.portable_fixture';
  const LIGHT='light.shared_fixture';
  const LUX='sensor.shared_lux_fixture';
  const PA='binary_sensor.presence_a_fixture';
  const PB='binary_sensor.presence_b_fixture';
  const PS='binary_sensor.shared_presence_fixture';
  function input(zone_id,revision,pr,options={}){
    const snapshot_id=options.snapshot_id||S;
    const scoped=(module_id,extra={})=>({zone_id,revision,module_id,...extra});
    const membership=(id,basis)=>({id,basis});
    const state=(id,state,extra={})=>({id,snapshot_id,state,...extra});
    const A=zone_id==='zone-A';
    const ownPresence=A?PA:PB;
    const presenceId=options.sharedPresence?PS:ownPresence;
    return {
      zone_id,revision,snapshot_id,
      memberships:[
        membership(MEDIA,A?['direct']:['effective']),
        membership(LIGHT,A?['direct','effective']:[]),
        membership(LUX,['direct']),
        membership(presenceId,['direct']),
        membership(A?'switch.a_fixture':'switch.b_fixture',['direct'])
      ],
      members:[
        state(MEDIA,'playing',{source_id:'fixture-source-media',reported_at:'2030-01-02T03:04:05Z'}),
        state(LIGHT,'off',{brightnessPct:0,source_id:'fixture-source-light',reported_at:'2030-01-02T03:04:05Z'}),
        state(LUX,'0.00',{numeric:0,unit:'lx',source_id:'fixture-source-lux',reported_at:'2030-01-02T03:04:05Z'}),
        state(presenceId,pr,{source_id:'fixture-presence-source',reported_at:'2030-01-02T03:04:05Z'}),
        state(A?'switch.a_fixture':'switch.b_fixture','off')
      ],
      modules:[scoped('overview'),scoped('lighting')],
      assignments:[
        scoped(null,{role:'presence',reference_id:'main-presence',member_ids:[presenceId],report_member_id:presenceId}),
        scoped('overview',{role:'light',reference_id:'main-light',member_ids:[LIGHT],report_member_id:LIGHT}),
        scoped('lighting',{role:'light',reference_id:'main-light',member_ids:[LIGHT],report_member_id:LIGHT}),
        scoped('overview',{role:'lux',reference_id:'main-lux',member_ids:[LUX],report_member_id:LUX})
      ]
    };
  }
  function inputs(){
    return [input('zone-A',7,'off'),input('zone-B','definition-2','on')];
  }
  function project(raws=inputs()) {return raws.map(projectZoneRoleReferences)}
  function envelope(raws=inputs()) {return {snapshot_id:S,zones:project(raws)}}
  function findMember(view,id){return view.members.find(m=>m.id===id)}
  function findZone(view,id){return view.zones.find(z=>z.zone_id===id)}
  function findRole(zone,module_id,role){return zone.modules.find(m=>m.module_id===module_id).roles[role]}
  function findReport(input,id){return input.members.find(m=>m.id===id)}
  function reject(input,message){assert.throws(()=>projectHouseState(input),{name:'TypeError',message})}
  function dropReport(input,id){input.members=input.members.filter(m=>m.id!==id)}
  function oneConsistent(m,zoneIds) {
    assert.equal(m.report.status,'consistent_supplied');
    assert.deepEqual(m.report.supplied_in_zone_ids,zoneIds);
    assert.ok(m.report.value);
  }
  function conflict(m,zoneIds) {
    assert.equal(m.report.status,'conflicting_reports');
    assert.deepEqual(m.report.supplied_in_zone_ids,zoneIds);
    assert.equal(m.report.value,null);
  }

  test('actual W02 projection of shared member IDs shown once with exact separate zone membership/role scope',()=>{
    const dto=envelope(),out=projectHouseState(dto);
    assert.equal(out.schema,'pilotsuite.passive-house-state/1');
    assert.equal(out.snapshot_id,S);
    assert.equal(out.zones.length,2);
    assert.equal(out.members.length,7); // 3 shared + two distinct presence + two distinct switches
    assert.deepEqual(out.members.map(m=>m.id),[...new Set(dto.zones.flatMap(z=>z.memberships.map(m=>m.id)))].sort());
    const media=findMember(out,MEDIA);
    oneConsistent(media,['zone-A','zone-B']);
    assert.equal(media.report.value.state,'playing');
    assert.deepEqual(media.memberships,[
      {zone_id:'zone-A',revision:7,basis:['direct'],report_supplied:true},
      {zone_id:'zone-B',revision:'definition-2',basis:['effective'],report_supplied:true}
    ]);
    const light=findMember(out,LIGHT);
    assert.deepEqual(light.memberships[0].basis,['direct','effective']);
    assert.deepEqual(light.memberships[1].basis,[]);
    const a=findZone(out,'zone-A'),b=findZone(out,'zone-B');
    assert.equal(a.revision,7);assert.equal(b.revision,'definition-2');
    for(const z of out.zones){
      const original=dto.zones.find(v=>v.zone_id===z.zone_id);
      assert.deepEqual(z.memberships,original.memberships);
      assert.deepEqual(z.references,original.references);
      assert.deepEqual(z.presence,original.presence);
      assert.deepEqual(z.modules,original.modules);
      assert.equal(Object.hasOwn(z,'members'),false);
    }
    assert.equal(a.reported_presence.display_state,'off');
    assert.equal(b.reported_presence.display_state,'on');
    assert.equal(Object.hasOwn(out,'presence'),false);
    assert.equal(Object.hasOwn(out,'device_count'),false);
  });
  test('a conflicting shared media state never chooses the first/last zone',()=>{
    const rr=inputs();findReport(rr[1],MEDIA).state='paused';
    const a=projectHouseState(envelope(rr)),b=projectHouseState(envelope([...rr].reverse()));
    assert.deepEqual(a,b);
    conflict(findMember(a,MEDIA),['zone-A','zone-B']);
    oneConsistent(findMember(a,LIGHT),['zone-A','zone-B']);
    assert.equal(findZone(a,'zone-A').reported_presence.display_state,'off');
    assert.equal(findZone(a,'zone-B').reported_presence.display_state,'on');
  });
  test('same state/numeric text is not interchangeable if source, time, unit, or attribute differs',()=>{
    for(const [field,value] of [
      ['source_id','different-explicit-source'],['reported_at','2030-01-03T03:04:05Z'],
      ['state','0'],['unit','lux'],['numeric',null]
    ]){
      const rr=inputs();findReport(rr[1],LUX)[field]=value;
      const out=projectHouseState(envelope(rr));
      conflict(findMember(out,LUX),['zone-A','zone-B']);
      // Both upstream role judgements remain explicitly local.
      assert.equal(findRole(findZone(out,'zone-A'),'overview','lux').status,'known');
    }
    const rr=inputs();findReport(rr[1],LIGHT).brightnessPct=1;
    conflict(findMember(projectHouseState(envelope(rr)),LIGHT),['zone-A','zone-B']);
  });
  test('one report missing is not conflict and cannot upgrade the other zone role',()=>{
    const rr=inputs();dropReport(rr[1],LIGHT);
    const out=projectHouseState(envelope(rr));
    const light=findMember(out,LIGHT);
    oneConsistent(light,['zone-A']);
    assert.equal(light.report.value.state,'off');
    assert.equal(light.memberships[1].report_supplied,false);
    assert.equal(findRole(findZone(out,'zone-A'),'lighting','light').status,'known');
    const b=findRole(findZone(out,'zone-B'),'lighting','light');
    assert.equal(b.status,'unavailable');
    assert.equal(b.reason,'REPORT_NOT_SUPPLIED');
  });
  test('membership without any supplied report persists as unknown without invented value',()=>{
    const rr=inputs();for(const r of rr)dropReport(r,LIGHT);
    const out=projectHouseState(envelope(rr));
    const light=findMember(out,LIGHT);
    assert.equal(light.report.status,'not_supplied');
    assert.equal(light.report.value,null);
    assert.deepEqual(light.report.supplied_in_zone_ids,[]);
    assert.equal(light.memberships.length,2);
    assert.ok(light.memberships.every(m=>!m.report_supplied));
    for(const z of out.zones)assert.equal(findRole(z,'overview','light').status,'unavailable');
  });
  test('known zero and reported unknown/unavailable are distinct normalized source records',()=>{
    let rr=inputs(),out=projectHouseState(envelope(rr));
    assert.equal(findMember(out,LUX).report.value.numeric,0);
    assert.equal(findMember(out,LUX).report.value.state,'0.00');
    assert.equal(findMember(out,LUX).report.value.unit,'lx');
    for(const state of ['unavailable','unknown']){
      rr=inputs();for(const r of rr){
        Object.assign(findReport(r,LUX),{state,numeric:0});
      }
      out=projectHouseState(envelope(rr));
      const lux=findMember(out,LUX);
      oneConsistent(lux,['zone-A','zone-B']);
      assert.equal(lux.report.value.state,state);
      assert.equal(lux.report.value.numeric,null);
      assert.equal(lux.report.value.unit,'lx');
      for(const z of out.zones)assert.equal(findRole(z,'overview','lux').status,'unavailable');
    }
    rr=inputs();for(const r of rr)Object.assign(findReport(r,LUX),{state:'1e-9999',numeric:0});
    out=projectHouseState(envelope(rr));
    assert.equal(findMember(out,LUX).report.value.state,'1e-9999');
    assert.equal(findMember(out,LUX).report.value.numeric,null);
  });
  test('conflicting shared designated presence preserves two supplied local claims, no selected display value',()=>{
    const rr=[input('zone-A',7,'off',{sharedPresence:true}),input('zone-B','definition-2','on',{sharedPresence:true})];
    const dto=envelope(rr),out=projectHouseState(dto);
    conflict(findMember(out,PS),['zone-A','zone-B']);
    const a=findZone(out,'zone-A'),b=findZone(out,'zone-B');
    assert.equal(a.presence.status,'known');assert.equal(b.presence.status,'known');
    assert.deepEqual(a.presence,dto.zones[0].presence);assert.deepEqual(b.presence,dto.zones[1].presence);
    assert.deepEqual(a.reported_presence,{report_member_id:PS,supplied_in_zone:true,supplied_state:'off',
      global_report_status:'conflicting_reports',display_state:null});
    assert.deepEqual(b.reported_presence,{report_member_id:PS,supplied_in_zone:true,supplied_state:'on',
      global_report_status:'conflicting_reports',display_state:null});
    assert.equal(Object.hasOwn(out,'presence'),false);
  });
  test('same shared presence report in one zone does not fill the missing local report in another',()=>{
    const rr=[input('zone-A',7,'off',{sharedPresence:true}),input('zone-B','definition-2','off',{sharedPresence:true})];
    dropReport(rr[1],PS);
    const out=projectHouseState(envelope(rr)),a=findZone(out,'zone-A'),b=findZone(out,'zone-B');
    oneConsistent(findMember(out,PS),['zone-A']);
    assert.equal(a.reported_presence.display_state,'off');
    assert.equal(b.presence.status,'unavailable');
    assert.deepEqual(b.reported_presence,{report_member_id:PS,supplied_in_zone:false,supplied_state:null,
      global_report_status:'consistent_supplied',display_state:null});
  });
  test('reported off in all zones is not a house absence conclusion; unknown stays unknown',()=>{
    let rr=inputs();findReport(rr[1],PB).state='off';
    let out=projectHouseState(envelope(rr));
    assert.ok(out.zones.every(z=>z.reported_presence.display_state==='off'));
    assert.equal(Object.hasOwn(out,'presence'),false);
    findReport(rr[1],PB).state='unknown';
    out=projectHouseState(envelope(rr));
    assert.equal(findZone(out,'zone-B').presence.status,'unavailable');
    assert.equal(findZone(out,'zone-B').reported_presence.display_state,null);
    assert.equal(findMember(out,PB).report.value.state,'unknown');
    assert.equal(Object.hasOwn(out,'presence'),false);
  });
  test('ambiguous and absent supplied presence bindings neither choose a reference nor infer state',()=>{
    const rr=inputs();
    rr[0].assignments.push({zone_id:'zone-A',revision:7,module_id:null,role:'presence',
      reference_id:'another-presence',member_ids:['switch.a_fixture'],report_member_id:'switch.a_fixture'});
    rr[1].assignments=rr[1].assignments.filter(a=>a.role!=='presence');
    const dto=envelope(rr),out=projectHouseState(dto);
    const a=findZone(out,'zone-A'),b=findZone(out,'zone-B');
    assert.equal(a.presence.status,'ambiguous');assert.equal(a.presence.reference_ids.length,2);
    assert.equal(b.presence.status,'absent');
    assert.deepEqual(a.presence,dto.zones[0].presence);
    assert.deepEqual(b.presence,dto.zones[1].presence);
    for(const z of [a,b])assert.deepEqual(z.reported_presence,{report_member_id:null,supplied_in_zone:false,
      supplied_state:null,global_report_status:null,display_state:null});
  });
  test('same role/reference words in separate zones never merge distinct member identity',()=>{
    const dto=envelope(),out=projectHouseState(dto);
    const a=findZone(out,'zone-A').references.find(r=>r.reference_id==='main-presence');
    const b=findZone(out,'zone-B').references.find(r=>r.reference_id==='main-presence');
    assert.equal(a.report_member_id,PA);assert.equal(b.report_member_id,PB);
    assert.equal(findMember(out,PA).memberships.length,1);
    assert.equal(findMember(out,PB).memberships.length,1);
    oneConsistent(findMember(out,'switch.a_fixture'),['zone-A']);
    oneConsistent(findMember(out,'switch.b_fixture'),['zone-B']);
  });
  test('mixed observation snapshot or duplicate zone identity rejected instead of merged by names',()=>{
    let dto=envelope();dto.zones.push(projectZoneRoleReferences(input('zone-A','new-rev','on')));
    reject(dto,/duplicate identity/);
    dto=envelope();dto.zones[1]=projectZoneRoleReferences(input('zone-B','definition-2','off',{snapshot_id:'other-snapshot'}));
    reject(dto,/mixed zone snapshot/);
    dto=structuredClone(envelope());dto.zones[0].members[0].snapshot_id='other-snapshot';
    reject(dto,/mixed observation snapshot/);
    dto=envelope();dto.snapshot_id=' other ';
    reject(dto,/expected an existing exact identifier/);
  });
  test('mixed local membership, duplicate member/reference/module, and unbound report fail before a house view',()=>{
    let dto=structuredClone(envelope());dto.zones[0].memberships.push(dto.zones[0].memberships[0]);
    reject(dto,/duplicate identity/);
    dto=structuredClone(envelope());dto.zones[0].members.push(dto.zones[0].members[0]);
    reject(dto,/duplicate identity/);
    dto=structuredClone(envelope());dto.zones[0].memberships=dto.zones[0].memberships.filter(m=>m.id!==MEDIA);
    reject(dto,/observation outside declared membership/);
    dto=structuredClone(envelope());dto.zones[0].references.push(dto.zones[0].references[0]);
    reject(dto,/duplicate identity/);
    dto=structuredClone(envelope());dto.zones[0].references[0].member_ids.push('foreign-member');
    reject(dto,/reference outside local declared membership/);
    dto=structuredClone(envelope());dto.zones[0].modules.push(dto.zones[0].modules[0]);
    reject(dto,/duplicate identity/);
    dto=structuredClone(envelope());dto.zones[0].members=dto.zones[0].members.filter(m=>m.id!==PA);
    reject(dto,/known binding without its supplied local report/);
    dto=structuredClone(envelope());dto.zones[0].modules[0].roles.presence={...dto.zones[0].modules[0].roles.presence,reason:'DIFFERENT'};
    reject(dto,/different supplied zone presence binding/);
  });
  test('closed normalized member shape and actual projection only; no raw counters or extra totals',()=>{
    const x=envelope();reject({...x,house_totals:[{metric_id:'energy',numeric:0}]},/unexpected or missing record fields/);
    let z=structuredClone(x);z.zones[0].members[0].additional='not-part-of-output';
    reject(z,/unexpected or missing record fields/);
    z=structuredClone(x);z.zones[0].members[0].numeric=Infinity;
    reject(z,/expected supplied finite number or null/);
    z=structuredClone(x);z.zones[0].members[0].state='unavailable';z.zones[0].members[0].numeric=0;
    reject(z,/missing\/unavailable State/);
    z=structuredClone(x);z.zones[0].members[0].brightnessPct=110;
    reject(z,/invalid normalized brightness/);
    assert.throws(()=>projectHouseState({snapshot_id:S,zones:inputs()}),TypeError);
  });
  test('output is deterministic, detached, immutable and does not mutate actual W02 input',()=>{
    const original=envelope(), before=JSON.stringify(original);
    const out=projectHouseState(original);
    assert.equal(JSON.stringify(original),before);
    assert.deepEqual(out,projectHouseState({...original,zones:[...original.zones].reverse()}));
    assert.equal(Object.isFrozen(out),true);
    assert.equal(Object.isFrozen(out.members[0].memberships[0].basis),true);
    assert.equal(Object.isFrozen(out.members[0].report.value),true);
    assert.equal(Object.isFrozen(out.zones[0].modules[0].roles.presence),true);
    const clone=structuredClone(original);
    const detached=projectHouseState(clone), stored=JSON.stringify(detached);
    clone.zones[0].presence.status='unavailable';
    clone.zones[0].members[0].state='changed';
    clone.zones[0].memberships[0].basis.push('changed');
    assert.equal(JSON.stringify(detached),stored);
  });
  test('an empty supplied set of zones is an empty overview, not an absent house',()=>{
    const out=projectHouseState({snapshot_id:S,zones:[]});
    assert.deepEqual(out.zones,[]);assert.deepEqual(out.members,[]);
    assert.equal(Object.hasOwn(out,'presence'),false);
    assert.match(out.statement_limit,/kein Beleg für Abwesenheit/);
  });
  test('explicit finite energy counter reports stay per-member; no total is created',()=>{
    const rr=inputs();
    for(const [i,r] of rr.entries()){
      const id='sensor.energy-'+i+'-fixture';
      r.memberships.push({id,basis:['direct']});
      r.members.push({id,snapshot_id:S,state:String(i+10),numeric:i+10,unit:'kWh'});
    }
    const out=projectHouseState(envelope(rr));
    assert.equal(findMember(out,'sensor.energy-0-fixture').report.value.numeric,10);
    assert.equal(findMember(out,'sensor.energy-1-fixture').report.value.numeric,11);
    for(const key of ['energy','energy_total','energy_kwh','house_totals','comfort_score'])assert.equal(Object.hasOwn(out,key),false);
  });
  test('signed zero normalized numeric exact identity: -0 and +0 conflict; same sign agrees',()=>{
    for(const [a,b,expectConflict] of [[-0,+0,true],[+0,-0,true],[-0,-0,false],[+0,+0,false]]){
      const rr=inputs();
      Object.assign(findReport(rr[0],LUX),{state:'-0.00',numeric:a});
      Object.assign(findReport(rr[1],LUX),{state:'-0.00',numeric:b});
      const dto=envelope(rr);
      assert.ok(Object.is(dto.zones[0].members.find(m=>m.id===LUX).numeric,a));
      assert.ok(Object.is(dto.zones[1].members.find(m=>m.id===LUX).numeric,b));
      const out=projectHouseState(dto), lux=findMember(out,LUX);
      if(expectConflict)conflict(lux,['zone-A','zone-B']);
      else {oneConsistent(lux,['zone-A','zone-B']);assert.ok(Object.is(lux.report.value.numeric,a));}
    }
  });
  test('signed zero normalized brightness exact identity: -0 and +0 conflict; same sign agrees',()=>{
    for(const [a,b,expectConflict] of [[-0,+0,true],[+0,-0,true],[-0,-0,false],[+0,+0,false]]){
      const rr=inputs();
      Object.assign(findReport(rr[0],LIGHT),{state:'on',brightnessPct:a});
      Object.assign(findReport(rr[1],LIGHT),{state:'on',brightnessPct:b});
      const dto=envelope(rr);
      assert.ok(Object.is(dto.zones[0].members.find(m=>m.id===LIGHT).brightnessPct,a));
      assert.ok(Object.is(dto.zones[1].members.find(m=>m.id===LIGHT).brightnessPct,b));
      const out=projectHouseState(dto), light=findMember(out,LIGHT);
      if(expectConflict)conflict(light,['zone-A','zone-B']);
      else {oneConsistent(light,['zone-A','zone-B']);assert.ok(Object.is(light.report.value.brightnessPct,a));}
    }
  });
}
