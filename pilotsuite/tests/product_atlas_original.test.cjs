'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { before, test } = require('node:test');
const vm = require('node:vm');

const asset = join(__dirname, '../pilotsuite/web/product-atlas.js');
const cases = {
  bom: 'efbbbf',
  whitespace: '2009200d0a',
  unicodeWhitespace: 'efbbbfc285c2a0',
  german: 'efbbbf4772c3bcc39f65',
  literal: Buffer.from('Grüße <em>&</em>\n', 'utf8').toString('hex'),
  invalid: 'efbbbfc328',
};

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.open = false;
    this.textContent = '';
    this.events = new Map();
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) {
    this.children = children.flatMap(child => child.tagName === '#fragment' ? child.children : [child]);
  }
  addEventListener(type, listener) { this.events.set(type, listener); }
  setAttribute(name) { assert.equal(name, 'aria-disabled'); }
  removeAttribute(name) { assert.equal(name, 'aria-disabled'); }
  set innerHTML(_) { assert.fail('Originale und Hinweise müssen reiner Text bleiben'); }
  set outerHTML(_) { assert.fail('Originale und Hinweise müssen reiner Text bleiben'); }
}

const elements = new Map([
  ['#catalog-start', new Element('button')], ['#catalog-next', new Element('button')],
  ['#catalog-previous', new Element('button')],
  ['[role=status]', new Element('p')], ['ol', new Element('ol')],
]);
const records = Object.entries(cases).map(([id, original_bytes_hex]) => {
  const passage = { unicodeWhitespace: 'blank', invalid: 'invalid' }[id];
  const source_id = passage ? 'guide' : id;
  const locator_text = passage ?? 'excerpt';
  return {
    reference: {
      source_id,
      revision: '007',
      locator: { document_id: source_id, passage_id: locator_text },
      provenance: { kind: 'published', instance_id: 'fixture', reader: 'node-test' },
      hash: { digest: createHash('sha256').update(Buffer.from(original_bytes_hex, 'hex')).digest('hex') },
    },
    original_bytes_hex,
    revision_text: '007',
    locator_text,
  };
});
const requests = [];

before(async () => {
  const sandbox = {
    TextDecoder, AbortController, AbortSignal, setTimeout, clearTimeout,
    document: {
      querySelector: selector => elements.get(selector),
      createElement: name => {
        assert.ok(['li', 'details', 'summary', 'p', 'pre'].includes(name), `Unerwartetes Element: ${name}`);
        return new Element(name);
      },
      createDocumentFragment: () => new Element('#fragment'),
    },
    window: new Element('window'),
    fetch: async (url, options) => {
      requests.push([url, options.method ?? 'GET']);
      return { ok: true, json: async () => ({ source: 'pilotsuite', records, next_after: null }) };
    },
  };
  vm.runInNewContext(readFileSync(asset, 'utf8'), sandbox, { filename: asset });
  assert.deepEqual(requests, [], 'Kein Abruf beim Laden des Readers');
  elements.get('#catalog-start').events.get('click')();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, [['atlas/catalog', 'GET']]);
  assert.equal(elements.get('ol').children.length, records.length, elements.get('[role=status]').textContent);
});

function detailFor(id) {
  const index = Object.keys(cases).indexOf(id);
  const item = elements.get('ol').children[index];
  assert.deepEqual(item.children.map(node => node.tagName), ['details']);
  return item.children[0];
}

function originalView(id) {
  const { reference } = records[Object.keys(cases).indexOf(id)];
  const { document_id, passage_id } = reference.locator;
  const [title, provenance, ...view] = detailFor(id).children;
  assert.equal(title.tagName, 'summary');
  assert.equal(title.textContent, `${document_id} · Revision 007 (benannt) · Fundstelle: ${passage_id}`);
  assert.equal(provenance.tagName, 'p');
  assert.equal(provenance.textContent, `Quelle: PilotSuite · Dokument: ${document_id} · Passage: ${passage_id} · ` +
    `Herkunft: published / fixture / node-test · SHA-256: ${reference.hash.digest}`);
  for (const element of view) assert.deepEqual(element.children, [], 'Keine Interpretation als HTML');
  return view;
}

for (const [id, label] of [['bom', 'Nur BOM'], ['whitespace', 'Leerzeichen/Tab/CR/LF'],
  ['unicodeWhitespace', 'BOM und Unicode-Leerraum']]) {
  test(`${label} erhält einen separaten Hinweis und unveränderte Originalbytes`, () => {
    const view = originalView(id);
    const original = view.find(node => node.tagName === 'pre');
    assert.ok(original, 'Originalfeld fehlt');
    assert.deepEqual({
      originalHex: Buffer.from(original.textContent, 'utf8').toString('hex'),
      separateNotice: view.some(node => node.tagName === 'p' && /keinen sichtbaren Text/.test(node.textContent)),
    }, { originalHex: cases[id], separateNotice: true });
    assert.deepEqual(view.map(node => node.tagName), ['p', 'pre']);
  });
}

test('BOM vor deutschem Text bleibt im UTF-8-Roundtrip erhalten', () => {
  const view = originalView('german');
  assert.deepEqual(view.map(node => node.tagName), ['pre']);
  assert.equal(Buffer.from(view[0].textContent, 'utf8').toString('hex'), cases.german);
});

test('Normaler Text mit HTML-ähnlichen Zeichen bleibt wörtlicher Text', () => {
  const view = originalView('literal');
  assert.deepEqual(view.map(node => node.tagName), ['pre']);
  assert.equal(view[0].textContent, 'Grüße <em>&</em>\n');
  assert.equal(Buffer.from(view[0].textContent, 'utf8').toString('hex'), cases.literal);
});

test('Dieselbe Revision: geschlossene Fundstellen führen zu bytegetreuem Leerraum oder eindeutig ungültigem UTF-8', async () => {
  const blank = detailFor('unicodeWhitespace');
  const invalid = detailFor('invalid');
  assert.deepEqual([blank.open, invalid.open], [false, false]);
  assert.deepEqual([blank, invalid].map(details => details.children[0].textContent), [
    'guide · Revision 007 (benannt) · Fundstelle: blank',
    'guide · Revision 007 (benannt) · Fundstelle: invalid',
  ]);
  const provenanceBefore = [blank, invalid].map(details => details.children[1].textContent);

  // Node has no native disclosure behavior: model only its open-state change.
  function open(details) {
    details.children[0].events.get('click')?.();
    details.open = true;
    details.events.get('toggle')?.();
  }
  open(blank);
  assert.equal(invalid.open, false, 'Die andere Fundstelle bleibt geschlossen');
  const blankView = originalView('unicodeWhitespace');
  assert.deepEqual(blankView.map(node => node.tagName), ['p', 'pre']);
  assert.equal(blankView[0].textContent,
    'Das Original enthält keinen sichtbaren Text (nur Leerraum oder UTF-8-Markierungen).');
  assert.deepEqual(Buffer.from(blankView[1].textContent, 'utf8'), Buffer.from(cases.unicodeWhitespace, 'hex'));

  open(invalid);
  const view = originalView('invalid');
  assert.deepEqual(view.map(node => node.tagName), ['pre']);
  assert.equal(view[0].textContent, 'Das Original ist kein UTF-8-Text. Die Herkunft bleibt nachprüfbar.');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([blank, invalid].map(details => details.children[1].textContent), provenanceBefore);
  assert.deepEqual(requests, [['atlas/catalog', 'GET']]);
});
