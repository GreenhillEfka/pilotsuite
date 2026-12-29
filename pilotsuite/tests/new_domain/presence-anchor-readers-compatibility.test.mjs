import test from 'node:test';
import assert from 'node:assert/strict';

/* Exact common Host fixture; the optional synthetic anchor observation is a
 * separate report subject and is not ordinary membership, role or history. */
export function registerPresenceAnchorReaderCompatibility({
  oldHost,newHost,historyOld,historyNew,templateOffer,attachLearning,commonFixture,computed
}){
  const A='registry:synthetic-native-anchor', N='binary_sensor.synthetic_native_anchor';
  const base=oldHost(commonFixture.definition,commonFixture.snapshot);
  const scope={zone_id:base.zone_id,revision:base.revision,snapshot_id:base.snapshot_id,module_id:'lighting'};
  const variants=new Map();
  variants.set('legacy',base);
  variants.set('absent',newHost(commonFixture.definition,commonFixture.snapshot));
  const explicit=(alias,record,includeRecord=true,definition=commonFixture.definition)=>{
    const d={...definition,presence_anchor_alias:alias};
    const s={...commonFixture.snapshot,...(includeRecord?{presence_anchor_record:record}:{})};
    return newHost(d,s);
  };
  const declared={member_id:A,entity_id:N};
  const raw=state=>({snapshot_id:scope.snapshot_id,entity:{entity_id:N,state}});
  variants.set('explicit-null',explicit(null,null));
  variants.set('declared-missing',explicit(declared,null,false));
  for (const state of ['on','off','unknown','unavailable',null,'unexpected']){
    variants.set('anchor-'+String(state),explicit(declared,raw(state)));
  }
  const noOrdinaryPresence={...commonFixture.definition,assignments:commonFixture.definition.assignments.filter(r=>r.role!=='presence')};
  const anchorOnly=explicit(declared,raw('on'),true,noOrdinaryPresence);
  const dropAnchor=z=>Object.fromEntries(Object.entries(z).filter(([k])=>k!=='presence_anchor_report'));
  function historyRequest(zone,member='sensor.reading_lux',reference_id='selected-lux'){
    const context={scope:{...scope},member_id:member,reference_id,source_id:'fictive-history-source',unit:'lx',time_basis:'unix_epoch_us'};
    const start=1800000000000000,end=start+20;
    const event=(sample_id,offset,value,status='recorded',unit='lx')=>({context:structuredClone(context),sample_id,timestamp_us:start+offset,status,value,unit});
    return {zone,context,window:{start_us:start,end_us:end},coverage:[
      {context:structuredClone(context),start_us:start,end_us:start+6,status:'covered'},
      {context:structuredClone(context),start_us:start+6,end_us:start+10,status:'unknown'},
      {context:structuredClone(context),start_us:start+10,end_us:end,status:'covered'}
    ],samples:[event('a',0,0),event('b',4,3),event('c',8,null,'unknown',null),event('d',10,4)],carry_in:event('before',-1,2)};
  }
  const offerRequest=(zone,zustand='belegte Lücke')=>({zone_projection:zone,scope:{...scope},module_role:'light',
    coverage:{scope:{...scope},module_role:'light',result:{zustand,gruende:['Explicit synthetic declared assessment']}}});

  test('actual new Host absent byte-identical legacy ordinary root; anchor is never member or role',()=>{
    assert.equal(JSON.stringify(variants.get('absent')),JSON.stringify(base));
    assert.deepEqual(base,computed.zone); // original current common fixture verified
    for(const [name,z] of variants){
      assert.equal(JSON.stringify(dropAnchor(z)),JSON.stringify(base));
      assert.ok(!z.memberships.some(m=>m.id===A)&&!z.members.some(m=>m.id===A));
      assert.ok(!z.references.some(r=>r.report_member_id===A||r.member_ids.includes(A)));
      if(name==='legacy'||name==='absent')assert.ok(!Object.hasOwn(z,'presence_anchor_report'));
      else assert.ok(Object.hasOwn(z,'presence_anchor_report'));
    }
    assert.equal(anchorOnly.presence.status,'absent');
    assert.equal(anchorOnly.presence_anchor_report.report.state,'on');
    assert.equal(anchorOnly.references.some(r=>r.report_member_id===A),false);
  });

  test('History strict legacy root and all genuine optional anchor variants preserve exact ordinary history output',()=>{
    const expected=historyOld(historyRequest(base)),before=JSON.stringify(expected);
    assert.equal(expected.current_report.report.numeric,0);
    assert.equal(expected.last_recorded_point.value,4);
    assert.equal(expected.carry_in.value,2);
    for(const [name,z] of variants){
      const x=historyRequest(z),actual=historyNew(x);
      assert.equal(JSON.stringify(actual),before,name);
      assert.deepEqual(actual.points.map(p=>p.value),[0,3,4]);
      assert.equal(actual.gaps.length,1);
      if(Object.hasOwn(z,'presence_anchor_report'))assert.throws(()=>historyOld(x),/unexpected or missing record fields/);
    }
    assert.equal(JSON.stringify(historyNew(historyRequest(anchorOnly))),before);
  });

  test('History still rejects anchor as ordinary member or reference and malformed root shape',()=>{
    for(const z of [variants.get('anchor-on'),anchorOnly]){
      const x=historyRequest(z,A,null);
      assert.throws(()=>historyNew(x),/member outside declared zone membership/);
      const ref=historyRequest(z,'sensor.reading_lux','not-a-declared-ordinary-reference');
      assert.throws(()=>historyNew(ref),/undeclared reference/);
    }
    assert.throws(()=>historyNew(historyRequest({...variants.get('anchor-on'),foreign_root:true})),/unexpected or missing record fields/);
    const good=variants.get('anchor-on'),descriptor=good.presence_anchor_report;
    for(const bad of [
      undefined,
      {...descriptor,foreign:true},
      {...descriptor,id:'binary_sensor.motion'},
      {...descriptor,report:{...descriptor.report,snapshot_id:'other'}},
      {...descriptor,report:{...descriptor.report,id:'other'}},
      {...descriptor,report:{id:A}},
    ]){
      assert.throws(()=>historyNew(historyRequest({...good,presence_anchor_report:bad})),TypeError);
    }
  });

  test('unchanged TemplateOffer preserves declared ordinary coverage/references, anchor-only does not offer',()=>{
    for(const kind of ['belegte Lücke','passt','unklar']){
      const original=templateOffer(offerRequest(base,kind));
      for(const [name,z] of variants)
        assert.deepEqual(templateOffer(offerRequest(z,kind)),original,name);
      if(kind==='belegte Lücke'){
        assert.equal(original.reason,'DESCRIPTIVE_TEMPLATE_OFFERED');
        assert.equal(original.proposal.required_references[0].report_member_id,'binary_sensor.presence_group');
        assert.ok(original.proposal.required_references.every(r=>r.report_member_id!==A));
      }
    }
    const a=templateOffer(offerRequest(anchorOnly));
    assert.equal(a.reason,'REQUIRED_REFERENCES_UNAVAILABLE');assert.deepEqual(a.unresolved_roles,['presence']);assert.equal(a.proposal,null);
  });

  test('unchanged W08 attachment retains exact original result with ordinary qualified refs, anchor-only cannot attach',()=>{
    for(const z of variants.values()){
      for(const k of ['full','unknown','different'])assert.strictEqual(
        attachLearning(z,computed.moduleScope,computed.proposalId,computed[k]),computed[k]);
      for(const k of ['noProposal','notProvided','explicitPresence'])assert.strictEqual(
        attachLearning(z,computed.moduleScope,null,computed[k]),computed[k]);
      const changed={...computed.full,context:{...computed.full.context,observed_member_id:A}};
      assert.equal(attachLearning(z,computed.moduleScope,computed.proposalId,changed),null);
      assert.equal(attachLearning(z,{...computed.moduleScope,snapshot_id:'other'},computed.proposalId,computed.full),null);
    }
    assert.equal(attachLearning(anchorOnly,computed.moduleScope,computed.proposalId,computed.full),null);
    assert.equal(attachLearning(anchorOnly,computed.moduleScope,null,computed.notProvided),null);
  });
  // Actual old/new Host projections; the Python compatibility canary consumes
  // these exact emitted JSON values, not a reconstruction of the new root.
  return {variants:Object.fromEntries(variants),anchorOnly};
}
