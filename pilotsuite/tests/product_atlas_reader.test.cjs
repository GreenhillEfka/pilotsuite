'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { setImmediate: settle } = require('node:timers/promises');
const vm = require('node:vm');

const readerPath = path.resolve(process.env.PILOTSUITE_ATLAS_READER ||
  path.join(__dirname, '../pilotsuite/web/product-atlas.js'));
const reader = readFileSync(readerPath, 'utf8');
const startLabel = 'Veröffentlichte PilotSuite-Quellen lesen';
const restartLabel = 'PilotSuite-Quellen erneut lesen';
const expired = /Dieser Abschnitt kann nicht mehr fortgesetzt werden\. Beim erneuten Lesen beginnt die Prüfung beim ersten Abschnitt\./;
const unavailable = /PilotSuite-Publikation derzeit nicht verfügbar/;
const unconfigured = /Kein Atlas-Leseanschluss eingerichtet/;

function element(textContent = '', hidden = false, tag) {
  const listeners = new Map();
  const attributes = new Map();
  const children = [];
  return {
    textContent, hidden, children, tag, open: false, attrs: attributes, listeners,
    addEventListener: (type, listener) => listeners.set(type, listener),
    click: () => listeners.get('click')?.(),
    setAttribute: (key, value) => attributes.set(key, value),
    removeAttribute: key => attributes.delete(key),
    hasAttribute: key => attributes.has(key),
    append: (...nodes) => children.push(...nodes),
    replaceChildren: (...fragments) => children.splice(0, children.length,
      ...fragments.flatMap(fragment => fragment.children)),
    set innerHTML(_) { assert.fail('Reader must insert text, not markup'); },
  };
}

function record(id, original) {
  return {
    reference: {
      source_id: id, revision: 1,
      locator: { document_id: id },
      provenance: { kind: 'fixture', instance_id: 'synthetic-instance', reader: 'node-test' },
      hash: { digest: '0'.repeat(64) },
    },
    original_bytes_hex: Buffer.from(original).toString('hex'), revision_text: '1', locator_text: 'Zeilen 1–1',
  };
}

const page = (id, original, cursor = null) => Response.json({
  source: 'pilotsuite', records: [record(id, original)], next_after: cursor,
});
const failure = (status, error) => Response.json({
  error, source: 'pilotsuite', records: [record('Nicht anzeigen', 'Fehlerbody')], next_after: '32',
}, { status });

function mount(...responses) {
  const start = element(startLabel);
  const previous = element('Vorherigen Quellenabschnitt lesen', true);
  const next = element('', true);
  const status = element();
  const list = element();
  const elements = {
    '#catalog-start': start, '#catalog-previous': previous, '#catalog-next': next, '[role=status]': status, ol: list,
  };
  const document = {
    querySelector: selector => elements[selector],
    createElement: tag => element('', false, tag),
    createDocumentFragment: () => element(),
  };
  for (const control of Object.values(elements)) control.focus = () => { document.activeElement = control; };
  const requests = [];
  const cacheModes = [];
  vm.runInNewContext(reader, {
    document,
    window: { addEventListener() {} },
    AbortController, AbortSignal, TextDecoder, setTimeout, clearTimeout,
    fetch: async (url, options) => {
      requests.push(`${options.method ?? 'GET'} ${url}`);
      cacheModes.push(options.cache);
      const response = responses.shift();
      if (!response) throw new Error('Unexpected request');
      return typeof response === 'function' ? response() : response;
    },
  }, { filename: readerPath });
  return { start, previous, next, status, list, document, requests, cacheModes };
}

const firstGet = 'GET atlas/catalog';
const continuationGet = 'GET atlas/catalog?after=16';
const thirdGet = 'GET atlas/catalog?after=32';

function assertSection(view, id, originalText) {
  assert.equal(view.list.children.length, 1);
  const [title, , original] = view.list.children[0].children[0].children;
  assert.equal(title.textContent, `${id} · Revision 1 · Fundstelle: Zeilen 1–1`);
  assert.equal(original.textContent, originalText);
}

const exact = '9007199254740993';
const lineEnd = '9007199254740995';
const cases = [
  ['guide', 7, {passage_id: 'alpha'}, '7', 'alpha', 'Original α\n<img src=x>'],
  ['guide', 7, {passage_id: 'beta'}, '7', 'beta', 'Original β\n& <Text>'],
  ['other-guide', 7, {passage_id: 'alpha'}, '7', 'alpha', 'Anderes Dokument'],
  // Simulate JSON Number rounding: the reader must use the exact display strings.
  ['guide', Number(exact), {line_start: Number(exact), line_end: Number(lineEnd)},
    exact, `Zeilen ${exact}–${lineEnd}`, 'Numerische Revision'],
  ['guide', exact, {line_start: Number(exact), line_end: Number(lineEnd)},
    exact, `Zeilen ${exact}–${lineEnd}`, 'Benannte Revision'],
];
const records = cases.map(([id, revision, loc, revision_text, locator_text, original]) => ({
  reference: {
    source_id: id, revision, locator: {document_id: id, ...loc},
    provenance: {kind: 'synthetic', instance_id: 'fixture', reader: 'fixture'},
    hash: {digest: createHash('sha256').update(original).digest('hex')},
  },
  revision_text, locator_text, original_bytes_hex: Buffer.from(original).toString('hex'),
}));

async function readSection() {
  const view = mount(Response.json({ source: 'pilotsuite', next_after: null, records }));
  assert.deepEqual(view.requests, [], 'no automatic read on load');
  view.start.click();
  await settle();
  assert.equal(view.list.children.length, records.length, view.status.textContent);
  return { rows: view.list.children.map(item => item.children[0]), requests: view.requests };
}

test('closed native summaries distinguish passages, documents and exact typed revisions', async () => {
  const { rows } = await readSection();
  const names = rows.map(details => {
    assert.equal(details.tag, 'details');
    assert.equal(details.open, false);
    const [summary] = details.children;
    assert.equal(summary.tag, 'summary');
    assert.equal(summary.attrs.has('aria-label'), false, 'use the same text for sighted and AT users');
    assert.equal(summary.children.length, 0, 'label is plain text');
    return summary.textContent;
  });
  assert.notEqual(names[0], names[1], 'alpha and beta in the same source and revision need distinct names');
  assert.notEqual(names[0], names[2], 'alpha in two documents needs distinct names');
  assert.deepEqual(names, [
    'guide · Revision 7 · Fundstelle: alpha',
    'guide · Revision 7 · Fundstelle: beta',
    'other-guide · Revision 7 · Fundstelle: alpha',
    `guide · Revision ${exact} · Fundstelle: Zeilen ${exact}–${lineEnd}`,
    `guide · Revision ${exact} (benannt) · Fundstelle: Zeilen ${exact}–${lineEnd}`,
  ]);
});

test('each disclosure contains its own original as text with only the catalog GET', async () => {
  const { rows, requests } = await readSection();
  for (const [i, details] of rows.entries()) {
    const [summary, provenance, original] = details.children;
    assert.equal(provenance.tag, 'p');
    assert.ok(provenance.textContent.includes(`Dokument: ${cases[i][0]} · Passage: ${cases[i][4]} ·`));
    assert.equal(original.tag, 'pre');
    assert.equal(original.textContent, cases[i][5]);
    assert.equal(original.children.length, 0);
    // Native details expands in the browser, not in product code. No click handler is needed.
    assert.equal(summary.listeners.has('click'), false);
    assert.equal(details.listeners.has('toggle'), false);
  }
  assert.deepEqual(requests, [firstGet]);
});

test('reader HTML offers an explicitly labelled native previous button, initially hidden', () => {
  const html = readFileSync(path.join(__dirname, '../pilotsuite/web/product-atlas.html'), 'utf8');
  assert.match(html, /<button\b(?=[^>]*\bid="catalog-previous")(?=[^>]*\btype="button")(?=[^>]*\shidden\b)[^>]*>Vorherigen Quellenabschnitt lesen<\/button>/);
});

test('reads 1 → 2 → 3 → 2 → 1 → 2 with fresh GETs and original cursors', async () => {
  const view = mount(page('Abschnitt 1', 'Original 1', '16'), page('Abschnitt 2', 'Original 2', '32'),
    page('Abschnitt 3', 'Original 3'), page('Abschnitt 2 neu', 'Original 2 neu', '32'),
    page('Abschnitt 1 neu', 'Original 1 neu', '16'), page('Abschnitt 2 erneut', 'Original 2 erneut', '32'));
  assert.equal(view.previous.hidden, true);
  view.start.click();
  await settle();
  assertSection(view, 'Abschnitt 1', 'Original 1');
  assert.equal(view.previous.hidden, true);
  view.next.click();
  await settle();
  assertSection(view, 'Abschnitt 2', 'Original 2');
  assert.equal(view.previous.hidden, false);
  view.next.click();
  await settle();
  assertSection(view, 'Abschnitt 3', 'Original 3');
  assert.equal(view.next.hidden, true);
  assert.equal(view.previous.hidden, false);
  view.previous.click();
  await settle();
  assertSection(view, 'Abschnitt 2 neu', 'Original 2 neu');
  assert.equal(view.previous.hidden, false);
  view.previous.focus();
  view.previous.click();
  await settle();
  assertSection(view, 'Abschnitt 1 neu', 'Original 1 neu');
  assert.equal(view.previous.hidden, true);
  assert.equal(view.document.activeElement, view.next);
  view.next.click();
  await settle();
  assertSection(view, 'Abschnitt 2 erneut', 'Original 2 erneut');
  assert.equal(view.previous.hidden, false);
  assert.deepEqual(view.requests, [firstGet, continuationGet, thirdGet, continuationGet, firstGet, continuationGet]);
  assert.deepEqual(view.cacheModes, Array(6).fill('no-store'));
});

// Node models only native disclosure state; content and fetches come from the reader asset.
function openDisclosure(details) {
  assert.equal(details.tag, 'details');
  assert.equal(details.children[0].tag, 'summary');
  details.children[0].click();
  details.open = true;
  details.listeners.get('toggle')?.();
}

test('1 → 2 → end → 2 freshly reads independent exact source disclosures', async () => {
  const blankHex = 'efbbbfc285c2a0';
  const invalidHex = 'efbbbfc328';
  const returningRecords = [['blank', blankHex], ['invalid', invalidHex]].map(([passage, hex]) => ({
    reference: {
      source_id: 'synthetic-source', revision: '007',
      locator: { document_id: 'guide', passage_id: passage },
      provenance: { kind: 'fixture', instance_id: 'synthetic-instance', reader: 'node-test' },
      hash: { digest: createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex') },
    },
    revision_text: '007', locator_text: passage, original_bytes_hex: hex,
  }));
  const view = mount(page('Abschnitt 1', 'Original 1', '16'), page('Abschnitt 2 alt', 'Original 2 alt', '32'),
    page('Letzter Abschnitt', 'Letztes Original'),
    Response.json({ source: 'pilotsuite', records: returningRecords, next_after: '32' }));
  function currentRow(original) {
    assert.equal(view.list.children.length, 1);
    const [row] = view.list.children;
    assert.equal(row.children[0].children.at(-1).textContent, original);
    return row;
  }
  assert.deepEqual(view.requests, []);
  view.start.click();
  await settle();
  currentRow('Original 1');
  view.next.click();
  await settle();
  const oldRow = currentRow('Original 2 alt');
  openDisclosure(oldRow.children[0]);
  view.next.click();
  await settle();
  const endRow = currentRow('Letztes Original');
  openDisclosure(endRow.children[0]);
  assert.match(view.status.textContent, /Katalogende erreicht/);
  assert.equal(view.next.hidden, true);
  assert.equal(view.previous.hidden, false);

  view.previous.click();
  assert.equal(view.list.children.length, 0, 'old disclosure is removed before the fresh response');
  await settle();
  assert.equal(view.list.children.length, 2);
  assert.ok(!view.list.children.includes(oldRow) && !view.list.children.includes(endRow));
  const [blank, invalid] = view.list.children.map(item => item.children[0]);
  assert.deepEqual([blank.open, invalid.open], [false, false]);
  assert.deepEqual([blank, invalid].map(details => details.children[0].textContent), [
    'guide · Revision 007 (benannt) · Fundstelle: blank',
    'guide · Revision 007 (benannt) · Fundstelle: invalid',
  ]);
  const provenance = [blank, invalid].map(details => details.children[1].textContent);
  assert.deepEqual(provenance, returningRecords.map(({ locator_text, reference }) =>
    `Quelle: PilotSuite · Dokument: guide · Passage: ${locator_text} · ` +
    `Herkunft: fixture / synthetic-instance / node-test · SHA-256: ${reference.hash.digest}`));

  openDisclosure(blank);
  assert.equal(invalid.open, false);
  const blankView = blank.children.slice(2);
  assert.deepEqual(blankView.map(node => node.tag), ['p', 'pre']);
  assert.match(blankView[0].textContent, /keinen sichtbaren Text/);
  assert.equal(Buffer.from(blankView[1].textContent, 'utf8').toString('hex'), blankHex);
  blank.open = false;
  openDisclosure(invalid);
  assert.equal(blank.open, false);
  const invalidView = invalid.children.slice(2);
  assert.deepEqual(invalidView.map(node => node.tag), ['pre']);
  assert.equal(invalidView[0].textContent, 'Das Original ist kein UTF-8-Text. Die Herkunft bleibt nachprüfbar.');
  await settle();
  assert.deepEqual([blank, invalid].map(details => details.children[1].textContent), provenance);
  assert.deepEqual(view.requests, [firstGet, continuationGet, thirdGet, continuationGet]);
  assert.deepEqual(view.cacheModes, Array(4).fill('no-store'));
});

async function showFirst(view) {
  assert.deepEqual(view.requests, []);
  view.start.click();
  await settle();
  assert.deepEqual(view.requests, [firstGet]);
  assert.equal(view.next.hidden, false);
  assert.equal(view.list.children.length, 1);
  const [title, , original] = view.list.children[0].children[0].children;
  assert.match(title.textContent, /Alte Quelle/);
  assert.equal(original.textContent, 'Altes Original');
}

async function assertClosed(view, expectedRequests) {
  assert.equal(view.list.children.length, 0);
  assert.equal(view.previous.hidden, true);
  assert.equal(view.next.hidden, true);
  assert.equal(view.start.hasAttribute('aria-disabled'), false);
  // Even dispatching the hidden controls cannot reuse any previous cursor.
  view.previous.click();
  view.next.click();
  await settle();
  assert.deepEqual(view.requests, expectedRequests);
}

for (const [code, reason, expected, unexpected] of [
  [400, 'invalid_catalog_cursor', expired, unavailable],
  [503, 'publication_unavailable', unavailable, expired],
]) {
  test(`backward GET: HTTP ${code} clears sources and cursors until explicit restart`, async () => {
    let respond;
    const pending = new Promise(resolve => { respond = resolve; });
    const view = mount(page('Abschnitt 1', 'Original 1', '16'), page('Abschnitt 2', 'Original 2', '32'),
      page('Abschnitt 3', 'Original 3'), () => pending, page('Neu ab Anfang', 'Neues Original', '12'),
      page('Neue Fortsetzung', 'Anderes Original'));
    view.start.click();
    await settle();
    view.next.click();
    await settle();
    view.next.click();
    await settle();
    assertSection(view, 'Abschnitt 3', 'Original 3');

    openDisclosure(view.list.children[0].children[0]);
    view.previous.focus();
    view.previous.click();
    const throughFailure = [firstGet, continuationGet, thirdGet, continuationGet];
    assert.deepEqual(view.requests, throughFailure);
    assert.equal(view.list.children.length, 0);
    assert.equal(view.previous.hasAttribute('aria-disabled'), true);
    view.previous.click();
    view.start.click();
    await settle();
    assert.deepEqual(view.requests, throughFailure);
    assert.equal(view.list.children.length, 0);

    respond(failure(code, reason));
    await settle();
    assert.match(view.status.textContent, expected);
    assert.doesNotMatch(view.status.textContent, unexpected);
    assert.equal(view.document.activeElement, view.start);
    assert.equal(view.start.textContent, restartLabel);
    await assertClosed(view, throughFailure);

    view.start.click();
    await settle();
    assert.deepEqual(view.requests, [...throughFailure, firstGet]);
    assertSection(view, 'Neu ab Anfang', 'Neues Original');
    assert.equal(view.previous.hidden, true);
    view.next.click();
    await settle();
    assert.deepEqual(view.requests, [...throughFailure, firstGet, 'GET atlas/catalog?after=12']);
    assertSection(view, 'Neue Fortsetzung', 'Anderes Original');
  });
}

test('expired continuation discards the old page and restarts only on explicit click', async () => {
  const view = mount(page('Alte Quelle', 'Altes Original', '16'),
    failure(400, 'invalid_catalog_cursor'), page('Neue Quelle', 'Frisches Original', '16'),
    failure(503, 'publication_unavailable'));
  await showFirst(view);
  view.next.click();
  await settle();
  assert.match(view.status.textContent, expired);
  assert.doesNotMatch(view.status.textContent, unavailable);
  assert.equal(view.start.textContent, restartLabel);
  await assertClosed(view, [firstGet, continuationGet]);

  view.start.click();
  await settle();
  assert.deepEqual(view.requests, [firstGet, continuationGet, firstGet]);
  assert.equal(view.list.children.length, 1);
  const [title, , original] = view.list.children[0].children[0].children;
  assert.match(title.textContent, /Neue Quelle/);
  assert.equal(original.textContent, 'Frisches Original');
  assert.equal(view.next.hidden, false);
  assert.equal(view.start.textContent, startLabel);

  view.next.click();
  await settle();
  assert.match(view.status.textContent, unavailable);
  assert.doesNotMatch(view.status.textContent, expired);
  await assertClosed(view, [firstGet, continuationGet, firstGet, continuationGet]);
});

test('unconfigured connection is distinct even after a visible first page', async () => {
  const view = mount(page('Alte Quelle', 'Altes Original', '16'), failure(503, 'publication_not_configured'));
  await showFirst(view);
  view.next.click();
  await settle();
  assert.match(view.status.textContent, unconfigured);
  assert.doesNotMatch(view.status.textContent, unavailable);
  assert.doesNotMatch(view.status.textContent, expired);
  assert.equal(view.start.textContent, startLabel);
  await assertClosed(view, [firstGet, continuationGet]);
});

for (const [description, response] of [
  ['another 400 error', () => failure(400, 'invalid_catalog_request')],
  ['cursor error with wrong HTTP status', () => failure(503, 'invalid_catalog_cursor')],
  ['non-JSON error', () => new Response('not json', { status: 400 })],
]) {
  test(`${description} on continuation remains fail-closed`, async () => {
    const view = mount(page('Alte Quelle', 'Altes Original', '16'), response());
    await showFirst(view);
    view.next.click();
    await settle();
    assert.match(view.status.textContent, unavailable);
    assert.doesNotMatch(view.status.textContent, expired);
    await assertClosed(view, [firstGet, continuationGet]);
  });
}

test('cursor error on initial request is not an expired continuation', async () => {
  const view = mount(failure(400, 'invalid_catalog_cursor'));
  view.start.click();
  await settle();
  assert.match(view.status.textContent, unavailable);
  assert.doesNotMatch(view.status.textContent, expired);
  await assertClosed(view, [firstGet]);
});
