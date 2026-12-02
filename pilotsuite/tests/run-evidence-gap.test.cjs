'use strict';

const assert = require('node:assert/strict');
const {test} = require('node:test');

const load = () => import('../pilotsuite/web/run-evidence-gap.mjs');

test('stock disabled catalog explicitly leaves the real run unproven', async () => {
  const {describeRunGap} = await load();
  const gap = describeRunGap('catalog', 200, {source_status: 'disabled', runs: []});
  assert.deepEqual(gap, {
    code: 'source_disabled',
    title: 'Beleglücke',
    message: 'Keine freigegebene Laufquelle verbunden.',
    limit: 'Kein Laufbeleg verfügbar. Befehl und Gerätewirkung sind damit nicht nachgewiesen.',
  });
});

test('a catalog with verified source but no eligible runs is not a disabled source', async () => {
  const {describeRunGap} = await load();
  const body = {source_status: 'verified', runs: [{run_id: 'other-rule'}]};
  const gap = describeRunGap('catalog', 200, body, {noEligibleRuns: true});
  assert.equal(gap.code, 'no_eligible_runs');
  assert.match(gap.message, /keine Läufe belegt/);
  assert.equal(describeRunGap('catalog', 200, body).code, 'unverified_response');
  assert.equal(describeRunGap('catalog', 200, {...body, runs: []}).code, 'no_eligible_runs');
});

test('catalog status cannot falsely diagnose missing authority or an empty catalog', async () => {
  const {describeRunGap} = await load();
  const gap = describeRunGap('catalog', 503, {source_status: 'unavailable'});
  assert.equal(gap.code, 'source_unavailable');
  assert.match(gap.message, /nicht verfügbar/);
  assert.equal(describeRunGap('catalog', 503, {source_status: 'verified', runs: []}).code, 'unverified_response');
  assert.equal(describeRunGap('catalog', 200, {source_status: 'verified', runs: null}).code, 'unverified_response');
  assert.equal(describeRunGap('catalog', 503, {source_status: 'invalid'}).code, 'source_invalid');
  assert.equal(describeRunGap('catalog', 409, {source_status: 'invalid'}).code, 'selection_stale');
});

test('detail gaps distinguish closed source, stale selection and absent citation', async () => {
  const {describeRunGap} = await load();
  for (const [status, reason, pattern] of [
    [503, 'source_disabled', /Keine freigegebene/],
    [503, 'source_invalid', /nicht verifiziert/],
    [409, 'selection_stale', /nicht mehr gültig/],
    [404, 'run_not_found', /nicht belegt/],
    [200, 'evidence_unavailable', /zitierbarer Beleg/],
  ]) {
    const gap = describeRunGap('resolve', status, {evidence_view: {status: 'gap', reason}});
    assert.equal(gap.code, reason);
    assert.match(gap.message, pattern);
  }
});

test('wrong response, transport loss and an unexpected verified-looking receipt remain gaps', async () => {
  const {describeRunGap} = await load();
  assert.equal(describeRunGap('resolve', null, null).code, 'transport_unavailable');
  assert.equal(describeRunGap('resolve', 403, null).code, 'access_unconfirmed');
  assert.equal(describeRunGap('resolve', 200, {evidence_view: {status: 'gap', reason: 'run_not_found'}}).code, 'unverified_response');
  assert.equal(describeRunGap('resolve', 200, {evidence_view: {status: 'verified', evidence: [{text: 'not admitted'}]}}).code, 'unverified_response');
  assert.equal(describeRunGap('resolve', 503, {evidence_view: {status: 'gap', reason: '__proto__'}}).code, 'unverified_response');
});

test('render replaces stale receipt content and never renders payload text, IDs or citations', async () => {
  const {renderRunGap} = await load();
  // Minimal DOM seam; integration still needs browser verification at W4's exact pin.
  const ownerDocument = {createElement: tag => ({tag, textContent: ''})};
  const result = {
    ownerDocument,
    children: [{textContent: 'Previous receipt'}],
    replaceChildren(...children) { this.children = children; },
  };
  const raw = 'PRIVATE <img src=x onerror=alert(1)>';
  renderRunGap(result, 'resolve', 200, {
    answer: raw,
    evidence_view: {status: 'gap', reason: 'evidence_unavailable', run: {run_id: raw}, evidence: [{text: raw}]},
  });
  assert.deepEqual(result.children.map(x => x.tag), ['h2', 'p', 'p']);
  const text = result.children.map(x => x.textContent).join(' ');
  assert.match(text, /Beleglücke.*zitierbarer Beleg.*nicht nachgewiesen/);
  assert.doesNotMatch(text, /Previous receipt|PRIVATE|<img/);
});
