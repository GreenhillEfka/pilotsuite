'use strict';
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {test} = require('node:test');
const {setImmediate: drain} = require('node:timers/promises');
const vm = require('node:vm');

const source = readFileSync(`${__dirname}/../pilotsuite/web/brain-galaxy.js`, 'utf8');
const zoneKey = 'a'.repeat(64), memberKey = 'b'.repeat(64);
const anchor = 'binary_sensor.fixture', rule = 'automation.fixture';
const provenance = 'Quelle: Home Assistant · gespeicherte Regeldefinition';

class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.textContent = ''; this.attributes = new Map(); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  get ruleBusy() { return this.attributes.get('aria-disabled') === 'true'; }
  focus() {}
  addEventListener(type, cb) { this.events[type] = cb; }
  *walk() { yield this; for (const child of this.children) yield* child.walk(); }
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
}

async function openCard({hasTimeout = true, entityId = 'sensor.fixture', reading = {state:'0', unit:'lx'}} = {}) {
  const nodes = new Map(), events = {}, calls = [];
  const timers = new Map();
  let now = 0, nextTimer = 0;
  const signalClass = hasTimeout ? AbortSignal : new Proxy(AbortSignal, {
    get: (target, key) => key === 'timeout' ? undefined : Reflect.get(target, key),
    has: (target, key) => key !== 'timeout' && Reflect.has(target, key),
  });
  const document = {
    addEventListener() {},
    createElement: tag => new Element(tag),
    getElementById(id) { if (!nodes.has(id)) nodes.set(id, new Element(id)); return nodes.get(id); },
    body: new Element('body'),
  };
  const entityHash = `#habitus/${zoneKey}/unassigned/${memberKey}`;
  const location = {hash: entityHash};
  const window = {location, addEventListener(type, cb) { events[type] = cb; }};
  const inventory = {source_status:'current', observed_at:'fixture read time', zones:[{
    key:zoneKey, anchor, name:'Fixture zone', rules:[rule], devices:[{
      key:'unassigned', name:'Fixture device', entities:[{key:memberKey, name:'Fixture entity',
        entity_id:entityId, reading}],
    }],
  }]};
  const reply = (status, data) => ({ok:status === 200, status, json:async () => data});
  let inventoryOverride;
  let response = reply(200,{status:'current', roles:['trigger','condition','parameter','target']});
  let inventoryRead;
  const loaded = new Promise(resolve => { inventoryRead = resolve; });
  vm.runInNewContext(source, {document, location, window, AbortController, AbortSignal:signalClass, URLSearchParams,
    setTimeout(cb, ms) { const id = ++nextTimer; timers.set(id, {at:now + ms, cb}); return id; },
    clearTimeout(id) { timers.delete(id); },
    BrainScene: class { setScope() {} }, fetch: async (url, options) => {
      if (url.startsWith('api/v1/brain/live-signals?')) return reply(503, {status:'unavailable'});
      calls.push([url,options]);
      if (url === 'api/v1/brain/galaxy') {
        inventoryRead();
        return reply(200, inventoryOverride ?? inventory);
      }
      return response;
    }});
  await loaded;
  await drain();
  const items = () => [...nodes.get('brain-detail').walk()];
  const picker = items().find(item => item.tag === 'select');
  picker.value = rule;
  const check = items().find(item => item.textContent === 'Regelbezug prüfen');
  return {calls, timers, items, texts:() => items().map(item => item.textContent),
    picker, button:check,
    check:() => check.events.click(), select:() => picker.events.change(),
    move:() => { location.hash = `#habitus/${zoneKey}`; events.hashchange(); },
    back:() => { location.hash = entityHash; events.hashchange(); },
    hide:() => events.pagehide(),
    reload:() => nodes.get('brain-reload').events.click(),
    returnLink:() => nodes.get('brain-up').children[0]?.href,
    respond:(status, data) => { response = reply(status, data); },
    setInventory(snapshot) { inventoryOverride = snapshot; },
    hold:next => { response = next; },
    async tick(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...timers.entries()].sort(([, a], [, b]) => a.at - b.at)[0];
        if (!next || next[1].at > end) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].cb();
        await drain();
      }
      now = end;
      await drain();
    },
  };
}

test('carries projected climate setpoint and current reading into the same drilldown', async () => {
  const card = await openCard({entityId:'climate.fixture', reading:{state:'heat',
    temperature_unit:'°C', temperature:21.5, current_temperature:0}});
  assert(card.texts().includes('Heizung · Soll: 21,5 °C'));
  assert(card.texts().includes('Heizung · Ist: 0 °C'));
  assert.equal(card.calls.length, 1);
  const partial = await openCard({entityId:'climate.fixture', reading:{state:'heat',
    temperature_unit:'°F', current_temperature:64}});
  assert(partial.texts().includes('Heizung · Ist: 64 °F'));
  assert(!partial.texts().some(text => text.startsWith('Heizung · Soll:')));
  const unavailable = await openCard({entityId:'climate.fixture', reading:{state:'unavailable'}});
  assert(unavailable.texts().includes('Nicht verfügbar'));
  assert(!unavailable.texts().some(text => text.startsWith('Heizung ·')));
});

function assertRuleRead([url, options]) {
  assert.equal(new URL(url, 'https://fixture.invalid/ingress/').pathname, '/ingress/api/v1/habitus-rule-graph');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(url.split('?')[1])),
    {zone:anchor, rule, zone_key:zoneKey, member_key:memberKey});
  assert.equal(options.method ?? 'GET', 'GET');
  assert.equal(options.cache, 'no-store');
  assert.equal(options.redirect, 'error');
  assert(options.signal instanceof AbortSignal);
}

const unavailable = 'Regelbezug nicht bestätigt oder Quelle nicht verfügbar.';
for (const exit of ['hashchange', 'pagehide']) {
  for (const phase of ['headers', 'body']) {
    test(`detail exit: ${exit} cancels pending ${phase} and isolates a fresh click`, {timeout:3000}, async () => {
      const card = await openCard({hasTimeout:false});
      const headers = deferred(), body = deferred();
      let bodyReads = 0;
      const staleResponse = {ok:true, status:200, json() { bodyReads++; return body.promise; }};
      card.hold(headers.promise); // Deliberately ignores abort, at both async boundaries.
      const pending = card.check();
      try {
        if (phase === 'body') headers.resolve(staleResponse);
        await drain();
        assert.equal(bodyReads, phase === 'body' ? 1 : 0);
        const ruleCalls = () => card.calls.filter(([url]) => url.startsWith('api/v1/habitus-rule-graph?'));
        assert.equal(ruleCalls().length, 1);
        assertRuleRead(ruleCalls()[0]);
        const signal = ruleCalls()[0][1].signal;
        assert.equal(signal.aborted, false);
        assert.equal(card.timers.size, 1);
        assert(card.texts().includes('Regel wird gelesen …'));
        assert.equal(card.returnLink(), `#habitus/${zoneKey}`);

        if (exit === 'hashchange') card.move();
        else card.hide();
        assert.deepEqual({ruleGets:ruleCalls().length, aborted:signal.aborted, timers:card.timers.size,
          detail:card.texts().includes('Fixture entity')}, {ruleGets:1, aborted:true, timers:0, detail:false},
          'exit must abort and clear the deadline synchronously after one GET');
        if (exit === 'hashchange') assert(card.texts().includes('Fixture zone'));
        let settled = false;
        pending.then(() => { settled = true; });
        await drain();
        assert(settled, 'the click must settle even if the transport is still pending');

        if (exit === 'hashchange') card.back();
        else await card.reload(); // Existing explicit inventory reload after pagehide.
        assert(card.texts().includes('Fixture entity'));
        assert(!card.texts().includes(unavailable));
        assert(!card.texts().includes(provenance));
        assert.equal(card.returnLink(), `#habitus/${zoneKey}`);
        assert.equal(ruleCalls().length, 1, 'return must not automatically retry the rule GET');
        assert.equal(card.calls.filter(([url]) => url === 'api/v1/brain/galaxy').length, exit === 'pagehide' ? 2 : 1);

        const fresh = deferred();
        card.hold(fresh.promise);
        const picker = card.items().find(item => item.tag === 'select');
        const button = card.items().find(item => item.textContent === 'Regelbezug prüfen');
        picker.value = rule;
        const clicked = button.events.click();
        assert.equal(ruleCalls().length, 2);
        assertRuleRead(ruleCalls()[1]);
        assert.equal(ruleCalls()[1][0], ruleCalls()[0][0]);
        assert.notEqual(ruleCalls()[1][1].signal, signal);

        if (phase === 'headers') headers.resolve(staleResponse);
        body.resolve({status:'current', roles:['condition']});
        await drain();
        assert.equal(bodyReads, phase === 'body' ? 1 : 0, 'late headers cannot start a body read');
        assert(card.texts().includes('Regel wird gelesen …'));
        assert(!card.texts().includes(provenance));
        assert.equal(button.ruleBusy, true);
        assert.equal(card.timers.size, 1, 'old completion must not clear the new deadline');

        fresh.resolve({ok:true, status:200, json:async () => ({status:'current', roles:['trigger','target']})});
        await clicked;
        assert(card.texts().includes('Belegter Regelbezug: Auslöser, Ziel'));
        assert(!card.texts().includes('Belegter Regelbezug: Bedingung / Schutz'));
        assert(card.texts().includes(provenance));
        assert.equal(card.timers.size, 0);
        assert.equal(button.ruleBusy, false);
        card.move();
        await card.tick(32000);
        assert.equal(ruleCalls().length, 2, 'no automatic retry after leaving');
        assert.equal(ruleCalls()[1][1].signal.aborted, false, 'exit must not abort a completed read');
      } finally {
        headers.resolve(staleResponse);
        body.resolve({status:'current', roles:['condition']});
      }
    });
  }
}

for (const hasTimeout of [true, false]) {
  const mode = hasTimeout ? 'with AbortSignal.timeout' : 'without AbortSignal.timeout';
  test(`rule check ${mode}: one scoped GET, roles and native provenance`, async () => {
    const card = await openCard({hasTimeout});
    assert.equal(card.calls.length, 1);
    assert.equal(card.picker.children.length, 1);
    assert(!card.texts().includes(provenance));
    await card.check();
    assert.equal(card.calls.length - 1, 1, `expected exactly one rule GET; unavailable=${card.texts().includes(unavailable)}`);
    assertRuleRead(card.calls[1]);
    assert(card.texts().includes('Belegter Regelbezug: Auslöser, Bedingung / Schutz, Parameter, Ziel'));
    assert(card.texts().includes(provenance));
    assert(card.texts().includes('Eine konfigurierte Regelbeziehung belegt keine Ausführung.'));
    assert.equal(card.timers.size, 0);
    await card.tick(32000);
    assert.equal(card.calls[1][1].signal.aborted, false, 'completed read must not be aborted later');
    card.select();
    assert(!card.texts().includes(provenance));
  });

  test(`rule check ${mode}: repeated activation while busy adds no GET`, async () => {
    const card = await openCard({hasTimeout});
    const headers = deferred();
    card.hold(headers.promise);
    const pending = card.check();
    try {
      assert.equal(card.button.ruleBusy, true);
      assert.notEqual(card.button.disabled, true, 'the trigger stays keyboard focusable');
      assert.equal(card.calls.length, 2);
      const duplicate = card.check();
      assert.equal(card.calls.length, 2);
      await duplicate;
    } finally {
      headers.resolve({ok:false, status:503});
      await pending;
    }
  });

  for (const phase of ['headers', 'body']) {
    test(`rule check ${mode}: ${phase} deadline clears old evidence and late response stays hidden`, {timeout:3000}, async () => {
      const card = await openCard({hasTimeout});
      await card.check();
      assert(card.texts().includes(provenance));
      const headers = deferred(), body = deferred();
      let bodyReads = 0;
      card.hold(headers.promise);
      const expired = card.check();
      await drain();
      assert(!card.texts().includes(provenance));
      assert(card.texts().includes('Regel wird gelesen …'));
      assert.equal(card.button.ruleBusy, true);
      assert.equal(card.picker.disabled, true);
      assert.equal(card.calls.length, 3);
      assertRuleRead(card.calls[2]);
      const lateSignal = card.calls[2][1].signal;
      const lateResponse = {ok:true, status:200, json() { bodyReads++; return body.promise; }};
      await card.tick(27000);
      if (phase === 'body') {
        headers.resolve(lateResponse);
        await drain();
        assert.equal(bodyReads, 1, '200 headers start the body read inside the original budget');
      }
      await card.tick(4999);
      assert.equal(lateSignal.aborted, false);
      assert(card.texts().includes('Regel wird gelesen …'));
      await card.tick(1);
      assert.equal(lateSignal.aborted, true);
      assert(card.texts().includes(unavailable));
      assert(!card.texts().includes(provenance));
      assert.equal(card.button.ruleBusy, false);
      assert.equal(card.picker.disabled, false);
      assert.equal(card.timers.size, 0);
      assert.equal(card.calls.length, 3, 'no automatic retry at the deadline');
      await expired;

      const fresh = deferred();
      card.hold(fresh.promise);
      const retried = card.check();
      assert.equal(card.calls.length, 4, 'one deliberate click adds one GET');
      assertRuleRead(card.calls[3]);
      assert.equal(card.calls[3][0], card.calls[2][0]);
      assert.notEqual(card.calls[3][1].signal, lateSignal);
      if (phase === 'headers') {
        headers.resolve(lateResponse);
        await drain();
        assert.equal(bodyReads, 0, 'late headers do not start a body read');
      }
      assert(card.texts().includes('Regel wird gelesen …'));
      assert(!card.texts().includes(provenance));
      assert.equal(card.button.ruleBusy, true, 'the retry still owns the button');

      fresh.resolve({ok:true, status:200, json:async () => ({status:'current', roles:['target']})});
      await retried;
      body.resolve({status:'current', roles:['condition']}); // Delivers stale data even after abort and recovery.
      await drain();
      assert(card.texts().includes('Belegter Regelbezug: Ziel'));
      assert(!card.texts().includes('Belegter Regelbezug: Bedingung / Schutz'));
      assert(card.texts().includes(provenance));
      assert.equal(card.calls.length, 4);
      assert.equal(card.timers.size, 0);
      assert.equal(card.button.ruleBusy, false);
    });
  }

  test(`rule check ${mode}: empty result leaves dynamic references open; 503 withdraws provenance`, async () => {
    const card = await openCard({hasTimeout});
    card.respond(200,{status:'current', roles:[]});
    await card.check();
    assert(card.texts().includes('Kein statischer Bezug dieser Entität bestätigt. Dynamische oder nicht aufgelöste Bezüge bleiben offen.'));
    assert(card.texts().includes(provenance));
    card.respond(503,{status:'configuration_unavailable', steps:[]});
    await card.check();
    assert(!card.texts().includes(provenance));
    assert(!card.texts().some(text => text.startsWith('Kein statischer Bezug')));
    assert(card.texts().includes(unavailable));
    assert.equal(card.button.ruleBusy, false);
    assert.equal(card.picker.disabled, false);
    assert.equal(card.timers.size, 0);
    await card.tick(32000);
    assert.equal(card.calls.length, 3, 'no automatic retry after 503');
    assert.equal(card.calls[2][1].signal.aborted, false, '503 clears the timer without a later abort');
    card.respond(200,{status:'current', roles:['target']});
    await card.check();
    assertRuleRead(card.calls[3]);
    assert.equal(card.calls[3][0], card.calls[2][0]);
    assert(card.texts().includes('Belegter Regelbezug: Ziel'));
    assert(card.texts().includes(provenance));
    card.move();
    assert(!card.texts().includes(provenance));
    assert.equal(card.calls.length, 4);
  });
}

test('shows a fresh readback only between successful observations and never implies a trace', async () => {
  const view = await openCard();
  const stamp = seconds => `2026-01-01T10:00:${seconds}Z`;
  const snapshot = (observed, report, state) => ({source_status:'current', observed_at:stamp(observed), zones:[{
    key:zoneKey, anchor, name:'Fixture zone', rules:[rule], devices:[{key:'unassigned', name:'fixture', entities:[
      {key:memberKey, name:'Fixture entity', entity_id:'sensor.fixture', reading:{state}, last_reported:stamp(report)}
    ]}]
  }]});
  view.setInventory(snapshot('10','09','0')); await view.reload();
  view.setInventory(snapshot('20','19','1')); await view.reload();
  assert(view.texts().includes('Zustandswechsel zwischen zwei frischen Leseständen; Ursache nicht belegt.'));
  view.move(); view.back();
  assert(!view.texts().some(text => text.includes('Zustandswechsel zwischen')));
  view.setInventory(snapshot('30','18','0')); await view.reload();
  assert(!view.texts().some(text => text.includes('Zustandswechsel zwischen')));
});
