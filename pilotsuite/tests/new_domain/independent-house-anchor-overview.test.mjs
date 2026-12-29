import test from 'node:test';
import assert from 'node:assert/strict';
import {assertHouseCompactAgainstHistorical} from './fixtures/house-compact-historical-comparison.mjs';

export function registerIndependentHouseAnchorOverview({host,compose,app,oldOverview,overview,resolve,fixture,domTools}) {
  const {inertDocument,walk,withAttr,withClass,exactlyOne}=domTools;
  const {definition,snapshot}=fixture, snap=snapshot.snapshot_id;
  const anchorKey='fictive-overview-anchor',anchorEntity='binary_sensor.fictive_overview_anchor';
  const ordinaryEntity='binary_sensor.presence_group';
  const stateText=value=>value==='on'?'Anwesenheit gemeldet (Ein)':'Keine Anwesenheit gemeldet (Aus)';
  const snapshotWithOrdinary=state=>({...snapshot,records:snapshot.records.map(row=>row.entity.entity_id===ordinaryEntity
    ? {...row,entity:{...row.entity,state}}:row)});
  function makeZone(state,anchor,{zone_id=definition.zone_id,revision=definition.revision,anchor_id=anchorKey,entity_id=anchorEntity}={}){
    const d={...definition,zone_id,revision},s=snapshotWithOrdinary(state);
    if(anchor==='null-alias')d.presence_anchor_alias=null;
    else if(anchor!=='omit'){
      d.presence_anchor_alias={member_id:anchor_id,entity_id};
      if(anchor==='null-record')s.presence_anchor_record=null;
      else if(anchor!=='no-record')s.presence_anchor_record={snapshot_id:snap,entity:{entity_id,state:anchor}};
    }
    const p=host(d,s);
    const v=compose(inertDocument(),p,{}, {stockSnapshotText(member){return 'Fiktiv '+member.state;}});
    assert.equal(v.projection,p);return v;
  }
  const whole=(...views)=>app({snapshot_id:snap,zoneViews:views});
  const tree=node=>[node.tagName,node.className,node.ownText,[...node.attributes],node.children.map(tree)];
  function rendered(fn,a){
    const d=inertDocument(),calls=[];
    const result=fn(d,a,{stockSnapshotText(member){
      assert.ok(a.houseState.members.some(x=>x.report.value===member));
      calls.push(member);
      return 'Fiktiver Hauswert '+member.state;
    }});
    assert.equal(new Set(calls.map(x=>x.id)).size,calls.length);
    return {result,calls,d};
  }
  const caption=(root,zone)=>exactlyOne(withClass(exactlyOne(withAttr(root,'data-zone-id',zone)),'ps-house-overview__presence'));
  const roleCaption=(root,zone)=>exactlyOne(withClass(exactlyOne(withAttr(root,'data-zone-id',zone)),'ps-house-overview__presence-role'));
  const global=(root)=>exactlyOne(withClass(root,'ps-house-overview__members'));
  test('legacy exact comparison, actual 2 simultaneous zones, ordinary and global shared member layout unchanged',()=>{
    for(const [a,b] of [['on','on'],['off','off'],['on','off'],['off','unknown']]){
      const old=whole(makeZone(a,'omit'),makeZone(b,'omit',{zone_id:'fictive-zone-B',revision:'r2'}));
      const before=JSON.stringify(old.houseState),v2=rendered(oldOverview,old),v3=rendered(overview,old);
      assertHouseCompactAgainstHistorical(v3.result,v2.result);assert.deepEqual(v3.calls,v2.calls);
      assert.equal(JSON.stringify(old.houseState),before);
      assert.equal(withClass(v3.result,'ps-house-overview__presence-role').length,0);
    }
  });
  const cases=[
    ['on','reported',stateText('on')],['off','reported',stateText('off')],
    ['unknown','unknown','Native Zonenmeldung unbekannt'],
    ['unavailable','unavailable','Native Zonenmeldung nicht verfügbar'],
    ['','unknown','Native Zonenmeldung unbekannt'],['nonbinary','unknown','Native Zonenmeldung unbekannt'],
    ['null-alias','not_supplied','Keine native Zonenmeldung bereitgestellt'],
    ['null-record','not_supplied','Keine native Zonenmeldung bereitgestellt'],
    ['no-record','not_supplied','Keine native Zonenmeldung bereitgestellt']
  ];
  test('27 explicit native crossed reports consumed exactly, no anchor global row or extra formatter, role remains separate',()=>{
    for(const ordinary of ['on','off','unknown']){
      const baseline=whole(makeZone(ordinary,'omit')),base=rendered(oldOverview,baseline);
      for(const [anchor,status,expected] of cases){
        const view=makeZone(ordinary,anchor),a=whole(view),out=rendered(overview,a);
        const fact=resolve(view.projection),n=caption(out.result,definition.zone_id);
        assert.equal(fact.status,status);assert.equal(n.textContent,expected);
        assert.equal(n.getAttribute('data-presence-source'),'native_anchor');
        assert.equal(n.getAttribute('data-occupancy-status'),status);
        assert.equal(roleCaption(out.result,definition.zone_id).textContent,caption(base.result,definition.zone_id).textContent);
        assert.equal(withClass(out.result,'ps-house-overview__zone').length,1);
        assert.equal(withAttr(out.result,'data-member-id',anchorKey).length,0);
        assert.deepEqual(out.calls,base.calls);
        // Exact compact-design change only: the previous global member
        // section becomes a native disclosure; every old member child stays.
        const [oldTag,klass,oldText,oldAttrs,oldChildren]=tree(global(base.result));
        assert.deepEqual([oldTag,klass,oldText,oldAttrs],['section','ps-house-overview__members','',[]]);
        const [oldHeading,...oldMemberChildren]=oldChildren;
        assert.deepEqual(oldHeading,['h3','','Mitglieder im Haus (je Kennung einmal)',[],[]]);
        assert.deepEqual(tree(global(out.result)),['details',klass,oldText,[['data-overview-group','house-members']],[
          ['summary','ps-house-overview__disclosure-title',oldHeading[2],[],[]],...oldMemberChildren
        ]]);
        assert.deepEqual(a.houseState.members,baseline.houseState.members);
      }
    }
  });
  test('cross-zone ordinary conflict does not suppress actual independent native report or manufacture unknown fallback',()=>{
    const options={zone_id:'fictive-zone-B',revision:'r2',anchor_id:'fictive-other-native-anchor',entity_id:'binary_sensor.fictive_other_native_anchor'};
    const a=whole(makeZone('on','off'),makeZone('off','unknown',options));
    const out=rendered(overview,a);
    for(const zone of a.houseState.zones){
      assert.equal(zone.reported_presence.global_report_status,'conflicting_reports');
      assert.equal(zone.reported_presence.display_state,null);
      assert.equal(roleCaption(out.result,zone.zone_id).textContent,'Keine eindeutige Anwesenheitsmeldung');
      const card=exactlyOne(withAttr(out.result,'data-zone-id',zone.zone_id));
      assert.ok(card.textContent.includes('Widersprüchliche Meldungen'));
      assert.ok(card.textContent.includes('Lokal bereitgestellte Rollenmeldung (nicht eindeutig im Überblick)'));
    }
    assert.equal(caption(out.result,definition.zone_id).textContent,stateText('off'));
    assert.equal(caption(out.result,options.zone_id).textContent,'Native Zonenmeldung unbekannt');
    assert.equal(out.calls.filter(m=>m.id===ordinaryEntity).length,0);
    assert.equal(withClass(out.result,'ps-house-overview__zone').length,2);
  });
  function denied(a){
    const d=inertDocument();let calls=0;
    assert.throws(()=>overview(d,a,{stockSnapshotText(){calls++;return 'nicht erlaubt';}}),TypeError);
    assert.equal(d.created.length,0);assert.equal(calls,0);
  }
  function altered(a,z){return {...a,houseState:{...a.houseState,zones:[z]}};}
  test('native summary source/state/status/report identity exact or pre-DOM denial, ordinary contradiction unchanged',()=>{
    const view=makeZone('on','off'),a=whole(view),z=a.houseState.zones[0],n=z.native_zone_occupancy;
    const {native_zone_occupancy,...without}=z;
    denied(altered(a,without));
    for(const bad of [{...n,source:'ordinary'},{...n,status:'unknown'},{...n,display_state:'on'},
      {...n,report:null},{...n,report:{...n.report}},{...n,extra:'fictive'},{source:n.source,status:n.status,display_state:n.display_state},null,[],{}]){
      denied(altered(a,{...z,native_zone_occupancy:bad}));
    }
    const missing=whole(makeZone('on','no-record')),mz=missing.houseState.zones[0];
    denied(altered(missing,{...mz,native_zone_occupancy:{...mz.native_zone_occupancy,report:n.report}}));
    const legacy=whole(makeZone('on','omit'));denied(altered(legacy,{...legacy.houseState.zones[0],native_zone_occupancy:n}));
    denied(altered(a,{...z,reported_presence:{...z.reported_presence,display_state:'off'}}));
    denied(altered(a,{...z,reported_presence:{...z.reported_presence,report_member_id:anchorKey}}));
  });
  test('shared current resolver rejects malformed canonical anchor report before House DOM or formatter',()=>{
    const view=makeZone('off','on'),a=whole(view),p=view.projection,anchor=p.presence_anchor_report;
    for(const delta of [{numeric:0},{brightnessPct:150},{unit:' '},{source_id:7},{reported_at:''}]){
      // Confine the synthetic distortion to the separately supplied report
      // and the exact shared object identity. No underlying role is changed.
      const report={...anchor.report,...delta};
      const forged={...p,presence_anchor_report:{...anchor,report}};
      const zone=a.houseState.zones[0];
      const sameBadSummary={...zone,native_zone_occupancy:{...zone.native_zone_occupancy,report}};
      denied({...altered(a,sameBadSummary),zoneViews:[{...view,projection:forged}]});
    }
  });
}
