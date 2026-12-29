import test from 'node:test';
import assert from 'node:assert/strict';

/** Register tests using actual W02 V2 -> Python W08 synthetic outputs. */
export function registerW08AttachmentTests(attach, fixture) {
  function freeze(value) {
    if (value && typeof value === 'object') {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  const f = freeze(fixture);
  const scope = f.moduleScope;
  const zone = f.zone;
  const proposal = f.proposalId;
  const clone = value => JSON.parse(JSON.stringify(value));
  let comparisons = 0;
  function same(z, s, p, r) {
    const before = JSON.stringify([z,s,p,r]);
    assert.strictEqual(attach(z,s,p,r),r);
    assert.equal(JSON.stringify([z,s,p,r]),before);
    comparisons++;
  }
  function denied(z,s,p,r) {
    const before=JSON.stringify([z,s,p,r]);
    assert.equal(attach(z,s,p,r),null);
    assert.equal(JSON.stringify([z,s,p,r]),before);
    comparisons++;
  }

  test('actual complete projection remains one identical result, not a second proposal',()=>{
    for (const result of [f.full,f.unknown,f.different]) same(zone,scope,proposal,result);
    assert.equal(f.full.later.status,'corresponds');
    assert.equal(f.full.feedback.choice,'not_helpful');
    assert.equal(f.unknown.later.status,'unknown');
    assert.ok(f.unknown.later.counts);
    assert.equal(f.different.later.status,'differs');
    assert.equal(f.different.feedback.status,'not_provided');
    assert.equal(f.full.history.reference.counts.eligible,0);
    assert.equal(f.full.history.reference.counts.observed_share,null);
  });
  test('actual no-proposal and missing sections never become an orphan proposal or known zero',()=>{
    for (const result of [f.noProposal,f.notProvided,f.explicitPresence]) same(zone,scope,null,result);
    assert.equal(f.notProvided.history.status,'not_provided');
    assert.equal(f.noProposal.proposal.status,'not_provided');
    denied(zone,scope,null,f.invalid);
    denied(zone,scope,proposal,f.invalidProposal);
    denied(zone,scope,null,f.invalidProposal);
    for (const value of [undefined,null,{},[],false]) denied(zone,scope,null,value);
  });
  test('strict current scope and actual alternate module',()=>{
    same(zone,{...scope,module_id:'overview'},null,f.alternate);
    denied(zone,scope,null,f.alternate);
    for (const changed of [{zone_id:'other'},{revision:'7'},{revision:true},{revision:8},
        {snapshot_id:'new-snapshot'},{module_id:'overview'},{module_id:'none'}]) {
      denied(zone,{...scope,...changed},proposal,f.full);
      const result=clone(f.full);
      const key=Object.keys(changed)[0];
      if(key==='snapshot_id') result.binding_snapshot_id=changed[key];
      else result.context[key]=changed[key];
      denied(zone,scope,proposal,result);
    }
    for (const changed of [{zone_id:'other'},{revision:'7'},{snapshot_id:'new-snapshot'}]) {
      denied({...zone,...changed},scope,proposal,f.full);
    }
    for(const field of Object.keys(scope)) {
      const bad=clone(scope);delete bad[field];denied(zone,bad,proposal,f.full);
    }
    denied(zone,{...scope,extra:'x'},proposal,f.full);
  });
  test('explicit proposal and complete nested scope; never infer or splice',()=>{
    for (const wrong of [undefined,null,'','question-b',7,true]) denied(zone,scope,wrong,f.full);
    denied(zone,scope,proposal,f.noProposal);
    for(const [key,value] of [
      ['zone_id','foreign'],['revision','7'],['module_id','overview'],
      ['presence_reference_id','other'],['observed_role','presence'],
      ['observed_reference_id','selected-lux'],['observed_member_id','sensor.other_lux'],
      ['source_id','foreign-source'],['time_basis','foreign-clock'],
    ]) {
      const result=clone(f.full);result.proposal.request.scope[key]=value;
      denied(zone,scope,proposal,result);
    }
    const wrong=clone(f.full);wrong.proposal.request.proposal_id='question-b';
    denied(zone,scope,proposal,wrong);
    const missing=clone(f.full);delete missing.proposal.request;denied(zone,scope,proposal,missing);
    const split=clone(f.noProposal);split.later=clone(f.full.later);denied(zone,scope,null,split);
    const split2=clone(f.noProposal);split2.feedback=clone(f.full.feedback);denied(zone,scope,null,split2);
  });
  test('canonical shared presence and observed reference/member only',()=>{
    for(const [field,value] of [
      ['presence_reference_id','reading-light'],['observed_role','other'],
      ['observed_reference_id','main-presence'],['observed_member_id','sensor.other_lux'],
      ['source_id',''],['time_basis',' '],
    ]) {
      const r=clone(f.noProposal);r.context[field]=value;denied(zone,scope,null,r);
    }
    const changes=[
      z=>z.presence.status='ambiguous',
      z=>z.modules[0].roles.presence.reference_id='other',
      z=>z.modules[0].roles.presence.reference_ids.push('other'),
      z=>z.modules[0].roles.light.status='absent',
      z=>z.modules[0].roles.light.reference_ids.push('another-light'),
      z=>z.references.push(clone(z.references[1])),
      z=>z.references[1].report_member_id='sensor.other_lux',
      z=>z.references[1].member_ids.push('light.reading'),
      z=>z.memberships=z.memberships.filter(m=>m.id!=='light.reading'),
      z=>z.memberships.push(clone(z.memberships.find(m=>m.id==='light.reading'))),
      z=>z.modules.push(clone(z.modules[0])),
    ];
    for(const change of changes) {const z=clone(zone);change(z);denied(z,scope,proposal,f.full);}
  });
  test('section envelope, no values from malformed or partial record',()=>{
    for(const field of Object.keys(f.full)) {
      const r=clone(f.full);delete r[field];denied(zone,scope,proposal,r);
    }
    const r=clone(f.full);r.history.display=null;denied(zone,scope,proposal,r);
    const r2=clone(f.full);r2.feedback.status='applied';denied(zone,scope,proposal,r2);
    const r3=clone(f.full);r3.later.status='caused';denied(zone,scope,proposal,r3);
    const r4=clone(f.full);r4.context.extra='x';denied(zone,scope,proposal,r4);
    const r5=clone(f.full);r5.statement_limit=null;denied(zone,scope,proposal,r5);
    assert.ok(comparisons>=78);
    console.log('Exact unchanged identity/neutral attachment comparisons:',comparisons);
  });
}
