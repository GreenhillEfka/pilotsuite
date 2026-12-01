const assert = require('node:assert/strict');
const {test} = require('node:test');
const wire = import('../pilotsuite/web/styx-run.mjs');
const run = {run_id: 'run-demo-01', source: 'reviewed-demo', revision: '001',
  automation_id: 'automation.example', observed_at: '2026-11-29T08:00:00Z'};
const url = 'http://127.0.0.1/prefix/styx?zone_id=hz_room&zone_revision=7';
const expected = {zone_revision: 7, automation_id: run.automation_id,
  selection: {run_id: run.run_id, source: run.source, revision: '001'}};
const result = {answer: 'Der Beleg beschreibt eine Auslösung.', evidence_view: {
  status: 'verified', reason: null, run,
  provenance: {source: run.source, revision: '001', sha256: 'a'.repeat(64)},
  evidence: [{ref: 'event-demo-01', observed_at: run.observed_at, text: 'Keine bestätigte Gerätewirkung.'}],
}};

test('prefix and numeric zone revision stay separate from the exact string run revision', async () => {
  const {contextFor, resolutionRequest} = await wire;
  const context = contextFor(new URL(url));
  assert.equal(context.endpoint.href, 'http://127.0.0.1/prefix/api/v1/zones/hz_room/product-runs');
  assert.deepEqual(resolutionRequest(context, run), expected);
  for (const suffix of ['07', '7.0', '7&zone_revision=7', '9007199254740992', '7%0A']) {
    assert.equal(contextFor(new URL(url.replace(/7$/, suffix))), null);
  }
  assert.equal(contextFor(new URL(url.replace(/7$/, '0'))).zoneRevision, 0);
  assert.equal(contextFor(new URL(url.replace('hz_room', 'zone.room%3A1'))).endpoint.pathname,
    '/prefix/api/v1/zones/zone.room%3A1/product-runs');
  for (const unsafe of ['.', '%2e%2e']) {
    assert.equal(contextFor(new URL(url.replace('hz_room', unsafe))), null);
  }
});

test('identical timestamps never disambiguate duplicate run pins', async () => {
  const {catalogRuns} = await wire;
  const second = {...run, revision: '1'};
  assert.deepEqual(catalogRuns({source_status: 'verified', runs: [run, second]}), [run, second]);
  assert.deepEqual(catalogRuns({source_status: 'verified', runs: [run, run, second]}), [second]);
  assert.deepEqual(catalogRuns({source_status: 'disabled', runs: [run]}), []);
});

test('verified receipt is the original typed Inspektor view, not a reconstruction', async () => {
  const {verifiedReceipt} = await wire;
  assert.equal(verifiedReceipt(result, run), result);
  for (const changes of [{run_id: 'other'}, {revision: '1'}, {revision: 1}, {source: 'other'}, {automation_id: 'automation.other'}]) {
    assert.equal(verifiedReceipt({...result, evidence_view: {...result.evidence_view, run: {...run, ...changes}}}, run), null);
  }
});

test('missing or duplicate references, source drift and a server gap cannot show old evidence', async () => {
  const {verifiedReceipt} = await wire;
  const view = result.evidence_view;
  for (const changes of [{status: 'gap'}, {reason: 'evidence_unavailable'}, {evidence: []}, {evidence: [{...view.evidence[0], ref: ''}]},
    {evidence: [...view.evidence, ...view.evidence]}, {provenance: {...view.provenance, revision: '1'}},
    {provenance: {...view.provenance, sha256: null}}]) {
    assert.equal(verifiedReceipt({...result, evidence_view: {...view, ...changes}}, run), null);
  }
});
