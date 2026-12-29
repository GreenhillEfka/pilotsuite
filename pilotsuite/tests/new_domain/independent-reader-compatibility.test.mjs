/* Independent passive reader compatibility; all data fictional; actual old/new Host/W02 outputs. */
import assert from 'node:assert/strict';
import test from 'node:test';

export function registerIndependentReaderCompatibility({oldHost,newHost,historyOld,historyNew,templateOffer,attachLearning,resolve,commonFixture,computed}){
  const A='anchor-reader-fixture', N='binary_sensor.anchor_reader_fixture';
  const baseScope=computed.moduleScope, ordinaryId='binary_sensor.presence_group';
  const clone=structuredClone;
  const ordinaryVariants=['off','on','unavailable','missing','unbound','ambiguous'];
  const anchorVariants=['omitted','null','missing','on','off','unknown','unavailable'];
  const zones=new Map, legacy=new Map;
  function branch(o,a) {
    const d=clone(commonFixture.definition), s=clone(commonFixture.snapshot);
    const at=s.records.findIndex(x=>x.entity.entity_id===ordinaryId);
    if(o==='missing')s.records.splice(at,1);
    else if(o==='unbound')d.assignments=d.assignments.filter(x=>x.role!=='presence');
    else if(o==='ambiguous')d.assignments.push({module_id:null,role:'presence',reference_id:'other-presence',member_ids:['binary_sensor.motion'],report_member_id:'binary_sensor.motion'});
    else s.records[at].entity.state=o;
    if(a==='legacy')return oldHost(d,s);
    if(a!=='omitted'){
      d.presence_anchor_alias=a==='null'?null:{member_id:A,entity_id:N};
      if(!['null','missing'].includes(a))s.presence_anchor_record={snapshot_id:s.snapshot_id,entity:{entity_id:N,state:a},source_id:'separate-anchor-source',reported_at:'2030-01-03T11:00:00Z'};
    }
    const before=clone({d,s}), z=newHost(d,s);
    assert.deepEqual({d,s},before);
    return z;
  }
  for(const o of ordinaryVariants){
    legacy.set(o,branch(o,'legacy'));
    for(const a of anchorVariants)zones.set(o+'/'+a,branch(o,a));
  }
  const ordinary=(o)=>legacy.get(o);
  function request(z,{id='sensor.reading_lux',ref='selected-lux',mode='separated'}={}){
    const c={scope:{...baseScope},member_id:id,reference_id:ref,source_id:'separate-history-source',unit:'lx',time_basis:'unix_epoch_us'};
    const e=(sample_id,timestamp_us,value,status='recorded',unit='lx')=>({context:clone(c),sample_id,timestamp_us,status,value,unit});
    const cov=(start_us,end_us,status)=>({context:clone(c),start_us,end_us,status});
    const cases={
      empty:{coverage:[],samples:[],carry_in:null},
      separated:{coverage:[cov(100,103,'covered'),cov(103,106,'unknown'),cov(106,110,'covered')],samples:[e('early',100,0),e('next',102,2),e('gap',105,null,'missing',null),e('late',106,8),e('end',110,9)],carry_in:e('previous',90,77)},
      uncovered:{coverage:[],samples:[e('same',103,0),e('end',110,4)],carry_in:null},
      singleton:{coverage:[cov(100,110,'covered')],samples:[e('single',110,0)],carry_in:e('before',99,25)},
    };
    return {zone:z,context:c,window:{start_us:100,end_us:110},...cases[mode]};
  }
  const offer=(z,role,coverage)=>templateOffer({zone_projection:z,scope:{...baseScope},module_role:role,
    coverage:{scope:{...baseScope},module_role:role,result:{zustand:coverage,gruende:['Separate explicitly declared assessment']}}});
  const drop=z=>Object.fromEntries(Object.entries(z).filter(([k])=>k!=='presence_anchor_report'));
  const allData=[...zones].map(([key,z])=>[key,JSON.stringify(z)]);
  test('actual Host V2/W02 V4: 42 crossed role/anchor values preserve all eight ordinary fields',()=>{
    for(const [key,z] of zones){
      const [o,a]=key.split('/');
      assert.equal(JSON.stringify(drop(z)),JSON.stringify(ordinary(o)),key);
      assert.ok(!z.memberships.some(m=>m.id===A)&&!z.members.some(m=>m.id===A));
      assert.ok(!z.references.some(r=>r.member_ids.includes(A)||r.report_member_id===A));
      const resolved=resolve(z);
      assert.equal(resolved.declared,a!=='omitted');
      if(['on','off'].includes(a)){assert.equal(resolved.display_state,a);assert.strictEqual(resolved.report,z.presence_anchor_report.report)}
      else if(a!=='omitted')assert.equal(resolved.display_state,null);
    }
    assert.equal(zones.get('off/on').presence.status,'known');
    assert.equal(zones.get('unbound/on').presence.status,'absent');
    assert.equal(zones.get('ambiguous/on').presence.status,'ambiguous');
    assert.equal(zones.get('missing/on').presence.status,'unavailable');
  });
  test('actual History retains all old ordinary values and separate gaps/carry-in/last, even opposite occupancy',()=>{
    let n=0;
    for(const [key,z] of zones){
      const o=key.split('/')[0];
      for(const mode of ['empty','separated','uncovered','singleton']){
        const old=historyOld(request(ordinary(o),{mode})), fresh=historyNew(request(z,{mode}));
        assert.deepEqual(fresh,old,key+' '+mode); n++;
        assert.equal(fresh.current_report.status,'reported_numeric');
        assert.equal(fresh.current_report.report.numeric,0);
        if(mode==='empty')assert.deepEqual([fresh.points.length,fresh.last_recorded_point,fresh.carry_in],[0,null,null]);
        else if(mode==='separated'){
          assert.deepEqual(fresh.points.map(p=>p.value),[0,2,8,9]);
          assert.deepEqual(fresh.segments.map(x=>x.point_indices),[[0,1],[2,3]]);
          assert.equal(fresh.last_recorded_point.value,9);assert.equal(fresh.carry_in.value,77);
          assert.equal(fresh.gaps.length,1);
        } else if(mode==='uncovered')assert.deepEqual(fresh.segments.map(x=>x.point_indices),[[0],[1]]);
        else assert.deepEqual([fresh.points.length,fresh.last_recorded_point.value,fresh.carry_in.value],[1,0,25]);
      }
    }
    console.log('History exact old/new 42 × 4 = '+n+'; current zero vs last/carry/gaps asserted');
  });
  test('anchor report cannot serve as selected member or history reference; only exact optional root admitted',()=>{
    let n=0;
    for(const z of zones.values()){
      for(const r of [{id:A,ref:null},{id:'sensor.reading_lux',ref:A},{id:A,ref:'main-presence'}]){
        assert.throws(()=>historyNew(request(z,r)),TypeError);n++;
      }
    }
    const z=zones.get('off/on'), ar=z.presence_anchor_report;
    const cases=[
      {id:A,report:{...ar.report,numeric:0}},
      {id:A,report:{...ar.report,unit:' lx '}},
      {id:A,report:{...ar.report,brightnessPct:150}},
      {...ar,report:{...ar.report,snapshot_id:'another'}},
      {...ar,report:{...ar.report,id:'other'}},
      {...ar,id:ordinaryId},undefined,{...ar,extra:true}
    ];
    for(const value of cases){assert.throws(()=>historyNew(request({...z,presence_anchor_report:value})),TypeError);n++}
    assert.throws(()=>historyNew(request({...z,other_root:null})),TypeError);n++;
    console.log('History no anchor membership/reference or malformed optional root: '+n+' denials');
  });
  test('Template unchanged coverage and explicitly qualified ordinary role, no substitute anchor',()=>{
    let n=0;
    for(const [key,z] of zones){
      const o=key.split('/')[0];
      for(const role of ['presence','light','lux'])for(const assessment of ['passt','unklar','belegte Lücke']){
        const x=offer(z,role,assessment), old=offer(ordinary(o),role,assessment);
        assert.deepEqual(x,old,key+' '+role+' '+assessment);n++;
        if(assessment==='belegte Lücke'&&role!=='lux'&&!['on','off'].includes(o)){
          assert.equal(x.proposal,null);assert.ok(x.unresolved_roles.includes('presence'));
        }
        if(x.proposal)assert.ok(x.proposal.required_references.every(r=>r.report_member_id!==A));
      }
    }
    console.log('Template exact old/new '+n+'; unqualified ordinary presence stays no offer');
  });
  test('W08 original object identity, proposal and feedback still separate; no anchor-derived binding/history',()=>{
    let n=0,m=0;
    const cases=[['full',computed.proposalId],['unknown',computed.proposalId],['different',computed.proposalId],['notProvided',null],['noProposal',null],['explicitPresence',null]];
    for(const [key,z] of zones){
      const o=key.split('/')[0];
      for(const [k,p] of cases){
        const expected=['unbound','ambiguous'].includes(o)?null:computed[k];
        const old=attachLearning(ordinary(o),baseScope,p,computed[k]);
        const actual=attachLearning(z,baseScope,p,computed[k]);
        assert.strictEqual(old,expected,key+'/'+k);assert.strictEqual(actual,old,key+'/'+k);n++;
      }
      const fakeContext={...computed.full,context:{...computed.full.context,observed_role:'presence',observed_reference_id:'main-presence',observed_member_id:A}};
      for(const [scope,p,data] of [[baseScope,computed.proposalId,fakeContext],[{...baseScope,revision:'7'},computed.proposalId,computed.full],[baseScope,'unrelated-question',computed.full],[{...baseScope,snapshot_id:'newer'},computed.proposalId,computed.full]]){
        assert.strictEqual(attachLearning(z,scope,p,data),null);m++;
      }
    }
    assert.deepEqual(allData,[...zones].map(([key,z])=>[key,JSON.stringify(z)]));
    console.log('W08 original output/null '+n+'; '+m+' binding/scope/proposal denials; all actual zones unchanged');
  });
  return {legacy:ordinary('off'),anchorOpposite:zones.get('off/on'),anchorUnknown:zones.get('off/unknown'),
    anchorOnly:zones.get('unbound/on'),noOrdinaryReport:zones.get('missing/on')};
}
