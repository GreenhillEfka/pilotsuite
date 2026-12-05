'use strict';
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {test} = require('node:test');
const vm = require('node:vm');

const source = readFileSync(`${__dirname}/../pilotsuite/web/brain-galaxy.js`, 'utf8');
const zoneKey = 'a'.repeat(64), memberKey = 'b'.repeat(64);
const anchor = 'binary_sensor.fixture', rule = 'automation.fixture';
const provenance = 'Quelle: Home Assistant · gespeicherte Regeldefinition';

class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.textContent = ''; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute() {}
  removeAttribute() {}
  focus() {}
  addEventListener(type, cb) { this.events[type] = cb; }
  *walk() { yield this; for (const child of this.children) yield* child.walk(); }
}

async function openCard() {
  const nodes = new Map(), events = {}, calls = [];
  const document = {
    createElement: tag => new Element(tag),
    getElementById(id) { if (!nodes.has(id)) nodes.set(id, new Element(id)); return nodes.get(id); },
    body: new Element('body'),
  };
  const location = {hash: `#habitus/${zoneKey}/unassigned/${memberKey}`};
  const window = {location, addEventListener(type, cb) { events[type] = cb; }};
  const inventory = {source_status:'current', observed_at:'fixture read time', zones:[{
    key:zoneKey, anchor, name:'Fixture zone', rules:[rule], devices:[{
      key:'unassigned', name:'Fixture device', entities:[{key:memberKey, name:'Fixture entity',
        entity_id:'sensor.fixture', reading:{state:'0', unit:'lx'}}],
    }],
  }]};
  const reply = (status, data) => ({ok:status === 200, status, json:async () => data});
  let response = reply(200,{status:'current', roles:['trigger','condition','parameter','target']});
  let inventoryRead;
  const loaded = new Promise(resolve => { inventoryRead = resolve; });
  vm.runInNewContext(source, {document, location, window, AbortSignal, URLSearchParams,
    BrainScene: class { setScope() {} }, fetch: async (url, options) => {
      calls.push([url,options]);
      if (url === 'api/v1/brain/galaxy') {
        inventoryRead();
        return reply(200, inventory);
      }
      return response;
    }});
  await loaded;
  await new Promise(resolve => setImmediate(resolve));
  const items = () => [...nodes.get('brain-detail').walk()];
  const picker = items().find(item => item.tag === 'select');
  picker.value = rule;
  const check = items().find(item => item.textContent === 'Regelbezug prüfen');
  return {calls, texts:() => items().map(item => item.textContent),
    check:() => check.events.click(), select:() => picker.events.change(),
    move:() => { location.hash = `#habitus/${zoneKey}`; events.hashchange(); },
    respond:(status, data) => { response = reply(status, data); }};
}

test('entity card attributes checked roles to the native rule definition, not to an execution', async () => {
  const card = await openCard();
  assert.equal(card.calls.length, 1);
  assert(!card.texts().includes(provenance));
  await card.check();
  assert(card.texts().includes('Belegter Regelbezug: Auslöser, Bedingung / Schutz, Parameter, Ziel'));
  assert(card.texts().includes(provenance));
  assert(card.texts().includes('Eine konfigurierte Regelbeziehung belegt keine Ausführung.'));
  const [url, options] = card.calls[1];
  assert.equal(new URL(url, 'https://fixture.invalid/ingress/').pathname, '/ingress/api/v1/habitus-rule-graph');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(url.split('?')[1])),
    {zone:anchor, rule, zone_key:zoneKey, member_key:memberKey});
  assert.equal(options.cache, 'no-store');
  card.select();
  assert(!card.texts().includes(provenance));
});

test('an empty check leaves dynamic references open and a failed reread withdraws provenance', async () => {
  const card = await openCard();
  card.respond(200,{status:'current', roles:[]});
  await card.check();
  assert(card.texts().includes('Kein statischer Bezug dieser Entität bestätigt. Dynamische oder nicht aufgelöste Bezüge bleiben offen.'));
  assert(card.texts().includes(provenance));
  card.respond(503,{status:'configuration_unavailable', steps:[]});
  await card.check();
  assert(!card.texts().includes(provenance));
  assert(!card.texts().some(text => text.startsWith('Kein statischer Bezug')));
  assert(card.texts().includes('Regelbezug nicht bestätigt oder Quelle nicht verfügbar.'));
  card.respond(200,{status:'current', roles:['target']});
  await card.check();
  assert(card.texts().includes(provenance));
  card.move();
  assert(!card.texts().includes(provenance));
  assert.equal(card.calls.length, 4);
});
