import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/* Test-only. Generate the same explicitly synthetic 10+1 reports as the
 * earlier reader compatibility receipt, now solely through the current
 * physical HostV2/W02V4 chain. No cached projection fallback. */
const pins = [
  ['../../pilotsuite/web/zone-role-reference.mjs',27562,'bb7fb46aea6c1b8f7c6904df9e4e32d2a26a261da51b2e6ea5e4cd13c608d9aa'],
  ['../../pilotsuite/web/native-zone-snapshot.mjs',8125,'4c683fba54a72b1e9990c70ecad42ef9d03ea1dcb37c4cf3a19492606089e048'],
  ['./fixtures/native-common-interop-fixture.json',2081,'21abaf068d2547fde477daeb75f0383863b8f78483e3d1ec4cdbb6bcd190c059'],
  ['./fixtures/w08-attachment-fixtures.json',21045,'f1cb5d4e0d64c4fd18bad8016e77e6c9772818f4565971f364371b68439858ab'],
];
function hash(bytes){return createHash('sha256').update(bytes).digest('hex');}
function verified([relative,size,sha]){
  const bytes=readFileSync(new URL(relative,import.meta.url));
  assert.equal(bytes.length,size,relative);
  assert.equal(hash(bytes),sha,relative);
  return bytes;
}
const bytes=pins.map(verified);
const commonFixture=JSON.parse(bytes[2].toString('utf8'));
const computed=JSON.parse(bytes[3].toString('utf8'));
const {projectNativeZoneSnapshot:newHost}=await import('../../pilotsuite/web/native-zone-snapshot.mjs');
const A='registry:synthetic-native-anchor', N='binary_sensor.synthetic_native_anchor';
const base=newHost(commonFixture.definition,commonFixture.snapshot);
const scope={zone_id:base.zone_id,revision:base.revision,snapshot_id:base.snapshot_id,module_id:'lighting'};
const variants=new Map();
// "legacy" is the unchanged Python case key. Its value is generated NOW by
// the current no-anchor producer; historical W02V2 was not rerun here.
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
for(const state of ['on','off','unknown','unavailable',null,'unexpected']){
  variants.set('anchor-'+String(state),explicit(declared,raw(state)));
}
const noOrdinaryPresence={...commonFixture.definition,assignments:commonFixture.definition.assignments.filter(r=>r.role!=='presence')};
const anchorOnly=explicit(declared,raw('on'),true,noOrdinaryPresence);
assert.equal(variants.size,10);
assert.deepEqual(base,computed.zone);
assert.equal(JSON.stringify(variants.get('absent')),JSON.stringify(base));
for(const [name,z] of variants){
  const ordinary=Object.fromEntries(Object.entries(z).filter(([k])=>k!=='presence_anchor_report'));
  assert.equal(JSON.stringify(ordinary),JSON.stringify(base),name);
  assert.ok(!z.memberships.some(m=>m.id===A)&&!z.members.some(m=>m.id===A),name);
  assert.ok(!z.references.some(r=>r.report_member_id===A||r.member_ids.includes(A)),name);
  assert.equal(Object.hasOwn(z,'presence_anchor_report'),name!=='legacy'&&name!=='absent',name);
}
assert.equal(anchorOnly.presence.status,'absent');
assert.equal(anchorOnly.presence_anchor_report.report.state,'on');
assert.equal(anchorOnly.references.some(r=>r.report_member_id===A),false);
const payload=JSON.stringify({variants:Object.fromEntries(variants),anchorOnly});
// A change in the actual producer output is a visible test failure, not a
// substitute fixture or an inferred success from the past receipt.
assert.equal(Buffer.byteLength(payload),31797);
assert.equal(hash(payload),'bd295ad8578750cbfadc4468733b75d67a8a125d99ffd3e0a8dc708d00908bfc');
process.stdout.write(payload);
