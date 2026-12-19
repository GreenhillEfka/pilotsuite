'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {once} = require('node:events');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {setImmediate: drain} = require('node:timers/promises');
const {test} = require('node:test');
const vm = require('node:vm');

const asset = process.env.BRAIN_GALAXY_ASSET || `${__dirname}/../pilotsuite/web/brain-galaxy.js`;
const source = readFileSync(asset);
const html = readFileSync(asset.replace(/\.js$/, '.html'), 'utf8');
console.log(`Node ${process.version} | ${asset} | SHA256 ${createHash('sha256').update(source).digest('hex')}`);
const zone = 'a'.repeat(64), device = 'b'.repeat(64), entity = 'c'.repeat(64);
const zoneRoute = `#habitus/${zone}`, direct = `${zoneRoute}/${device}`;
const loading = 'HA-Stand wird gelesen …';
const timeout = 'HA-Quelle nicht verfügbar: Zeitlimit erreicht. Keine Teil- oder Altdaten angezeigt.';
const unavailable = 'HA-Quelle nicht verfügbar. Kein früherer Stand angezeigt.';
const inventory = name => ({source_status:'current', observed_at:'synthetisch', zones:[{
  key:zone, name:'Testzone', rules:[], devices:[{key:device, name, confirmed_device:true,
    entities:[{key:entity, entity_id:'sensor.synthetic', name:'Testsensor'}],
  }],
}]});
const reply = name => new Response(JSON.stringify(inventory(name)), {status:200});
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
};
async function bounded(promise, message) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), 3000);
    })]);
  } finally { clearTimeout(timer); }
}

function harness(fetchRead) {
  const nodes = new Map(), events = {}, calls = [], timers = new Map();
  let now = 0, nextTimer = 0;
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.attrs = new Map(); this.textContent = ''; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this.attrs.set(name, value); }
    removeAttribute(name) { this.attrs.delete(name); }
    focus() { document.activeElement = this; }
    addEventListener(type, cb) { this.events[type] = cb; }
    *walk() { yield this; for (const child of this.children) yield* child.walk(); }
  }
  const document = {
    addEventListener() {},
    createElement: tag => new Element(tag), body: new Element('body'),
    getElementById(id) { if (!nodes.has(id)) nodes.set(id, new Element(id)); return nodes.get(id); },
  };
  document.activeElement = document.body;
  const location = {hash:direct};
  const window = {location, addEventListener(type, cb) { events[type] = cb; }};
  vm.runInNewContext(source.toString('utf8'), {document, location, window, AbortController, AbortSignal,
    BrainScene: class { setScope() {} }, setTimeout(cb, ms) {
      const id = ++nextTimer;
      timers.set(id, {at:now + ms, cb});
      return id;
    }, clearTimeout(id) { timers.delete(id); }, fetch(url, options) {
      const method = options.method ?? 'GET';
      assert.equal(url, 'api/v1/brain/galaxy');
      assert.equal(method, 'GET');
      assert.equal(options.cache, 'no-store');
      calls.push({url, method, signal:options.signal});
      return fetchRead(calls.length, options);
    },
  }, {filename:asset});
  const $ = id => document.getElementById(`brain-${id}`);
  return {
    calls, timers, location, document, $, busy:() => $('reload').attrs.get('aria-disabled'),
    status:() => $('status').textContent,
    click:() => $('reload').events.click(),
    move(hash) { location.hash = hash; events.hashchange(); },
    hide:() => events.pagehide({persisted:true}),
    async tick(ms) {
      const end = now + ms;
      while (true) {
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

function noData(page) {
  for (const id of ['detail','zones','map-regions','up']) assert.equal(page.$(id).children.length, 0, id);
  assert.equal(page.$('map-scope').textContent, '');
}

function detail(page, name) {
  assert.equal(page.location.hash, direct);
  assert.equal(page.status(), 'Geladene Habitus-Zonen: 1.');
  assert.equal(page.$('map-scope').textContent, `Gerät · ${name}`);
  const section = [...page.$('detail').walk()].find(el => el.attrs.get('aria-label') === 'Gerätedetail');
  assert(section, 'Gerätedetail fehlt');
  assert.equal(section.children[0].textContent, name);
  assert([...section.walk()].some(el => el.textContent === 'Testsensor' && el.href === `${direct}/${entity}`));
  assert.deepEqual(page.$('up').children.map(el => [el.textContent, el.href]), [['Zur Zone', zoneRoute]]);
}

test('200-Header, hängender JSON-Body: ein Gesamtlimit und genau ein manueller neuer GET', async () => {
  const headers = deferred(), oldBody = deferred(), fresh = deferred();
  let bodyReads = 0;
  const page = harness(n => n === 1 ? headers.promise : fresh.promise);
  assert.equal(page.calls.length, 1);
  await page.tick(17000);
  headers.resolve({ok:true, status:200, json() { bodyReads++; return oldBody.promise; }});
  await drain();
  assert.equal(bodyReads, 1, '200-Header angekommen und JSON-Lesen begonnen');
  assert.equal(page.status(), loading);
  assert.equal(page.busy(), 'true');
  noData(page);
  page.$('reload').focus();
  page.click();
  assert.equal(page.calls.length, 1, 'kein zweiter GET während der Frist');
  await page.tick(2999);
  assert.equal(page.status(), loading);
  await page.tick(1);
  const expiredStatus = page.status(), expiredBusy = page.busy();
  const before = page.calls.length;
  const timers = page.timers.size;
  // Native keyboard activation dispatches this same click on the real button.
  const nativeButton = html.match(/<button\b([^>]*\bid="brain-reload"[^>]*)>HA-Stand neu lesen<\/button>/);
  assert(nativeButton, 'nativer Neu-lesen-Button fehlt');
  assert.match(nativeButton[1], /\btype="button"/);
  assert.doesNotMatch(nativeButton[1], /\sdisabled\b|\btabindex="-1"/i);
  assert.equal(page.$('reload').disabled, undefined);
  assert.equal(page.document.activeElement, page.$('reload'));
  noData(page);
  page.click();
  console.log(`  200/Body @ 20000ms: status=${expiredStatus}; aria-disabled=${expiredBusy}; Timer=${timers}; GET-Delta nach Klick=${page.calls.length - before}`);
  assert.equal(expiredStatus, timeout, 'derselbe 20-s-Timer muss auch den noch offenen Body begrenzen');
  assert.equal(expiredBusy, undefined);
  assert.equal(before, 1, 'kein Auto-Retry');
  assert.equal(timers, 0);
  assert.equal(page.calls.length, 2);
  assert.equal(page.calls[0].signal.aborted, true);
  assert.notEqual(page.calls[0].signal, page.calls[1].signal);
  assert.equal(page.calls[1].signal.aborted, false);
  fresh.resolve(reply('Frisches Testgerät'));
  await drain();
  detail(page, 'Frisches Testgerät');
  oldBody.resolve(inventory('Verspätetes Testgerät')); // ignores the AbortSignal on purpose
  await drain();
  detail(page, 'Frisches Testgerät');
  assert.equal(page.busy(), undefined);
  assert.equal(page.document.activeElement, page.$('reload'));
  assert.equal(page.timers.size, 0);
  page.move(page.$('up').children[0].href);
  assert.equal(page.location.hash, zoneRoute);
  assert.equal(page.$('map-scope').textContent, 'Habituszone · Testzone');
  assert.equal(page.calls.length, 2);
});

test('fehlende Header: Frist löst, späte Header starten keinen Body-Read', async () => {
  const late = deferred();
  const page = harness(() => late.promise);
  await page.tick(19999);
  assert.equal(page.status(), loading);
  assert.equal(page.busy(), 'true');
  await page.tick(1);
  assert.equal(page.status(), timeout);
  assert.equal(page.busy(), undefined);
  assert.equal(page.timers.size, 0);
  assert.equal(page.calls[0].signal.aborted, true);
  let bodyReads = 0;
  late.resolve({ok:true, status:200, json() { bodyReads++; return inventory('Veraltet'); }});
  await drain();
  assert.equal(bodyReads, 0);
  assert.equal(page.status(), timeout);
  noData(page);
  assert.equal(page.calls.length, 1);
});

test('normaler 200 und echter HTTP 503: alter Stand verschwindet, kein Retry', async () => {
  const prefix = '/synthetic-ingress/';
  const ledger = [];
  const server = createServer((req, res) => {
    const code = ledger.length ? 503 : 200;
    ledger.push([req.method, req.url, code]);
    res.writeHead(code, {'Content-Type':'application/json'});
    // Even a current-looking payload cannot override the actual non-2xx status.
    res.end(JSON.stringify(inventory(code === 200 ? 'Normales Testgerät' : 'Nicht anzeigen')));
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    let deliver = deferred();
    const page = harness((_n, options) => {
      const received = deliver;
      return fetch(`http://127.0.0.1:${server.address().port}${prefix}api/v1/brain/galaxy`, options).then(response => ({
        ok:response.ok, status:response.status, async json() {
          try { return await response.json(); } finally { received.resolve(response.status); }
        },
      }));
    });
    assert.equal(await bounded(deliver.promise, 'Loopback-200 fehlt'), 200);
    await drain();
    detail(page, 'Normales Testgerät');
    assert.equal(page.document.activeElement.textContent, 'Normales Testgerät');
    assert.equal(page.busy(), undefined);
    assert.equal(page.timers.size, 0);
    await page.tick(20000);
    detail(page, 'Normales Testgerät');
    deliver = deferred();
    page.$('reload').focus();
    page.click();
    noData(page);
    assert.equal(page.status(), loading);
    assert.equal(await bounded(deliver.promise, 'Loopback-503 fehlt'), 503);
    await drain();
    assert.equal(page.status(), unavailable);
    assert.equal(page.document.activeElement, page.$('reload'));
    assert.equal(page.busy(), undefined);
    assert.equal(page.timers.size, 0);
    noData(page);
    await page.tick(40000);
    assert.equal(page.status(), unavailable);
    assert.deepEqual(ledger, [200, 503].map(code => ['GET', `${prefix}api/v1/brain/galaxy`, code]));
    assert.equal(page.calls.length, 2);
    console.log(`  HTTP-Loopback: ${JSON.stringify(ledger)}`);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test('echter HTTP 200 mit unvollständigem JSON: Abbruch erreicht den Loopback-Transport', async () => {
  const headers = deferred(), disconnected = deferred(), ledger = [];
  const server = createServer((req, res) => {
    ledger.push([req.method, req.url]);
    res.once('close', disconnected.resolve);
    res.writeHead(200, {'Content-Type':'application/json'});
    res.write('{"source_status":"current","zones":['); // Deliberately never end the response.
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const page = harness(async (_n, options) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/brain/galaxy`, options);
      return {ok:response.ok, status:response.status, json() {
        headers.resolve(response.status);
        return response.json();
      }};
    });
    assert.equal(await bounded(headers.promise, 'Loopback-Header fehlen'), 200);
    assert.equal(page.status(), loading);
    assert.equal(page.busy(), 'true');
    await page.tick(20000);
    assert.equal(page.status(), timeout);
    assert.equal(page.busy(), undefined);
    noData(page);
    await bounded(disconnected.promise, 'Transport blieb nach Abbruch offen');
    assert.deepEqual(ledger, [['GET', '/api/v1/brain/galaxy']]);
    console.log('  HTTP-Loopback: 200 + JSON-Teilchunk, Verbindung nach Frist geschlossen');
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test('aus einem früheren Erfolg bleiben bei hängendem Body keine Alt- oder Teildaten', async () => {
  const body = deferred();
  const page = harness(n => n === 1 ? reply('Vorheriges Testgerät') : {ok:true, status:200, json:() => body.promise});
  await drain();
  detail(page, 'Vorheriges Testgerät');
  page.click();
  noData(page);
  await page.tick(20000);
  assert.equal(page.status(), timeout);
  noData(page);
  body.resolve(inventory('Spätes Testgerät'));
  await drain();
  assert.equal(page.status(), timeout);
  noData(page);
  assert.equal(page.busy(), undefined);
  assert.equal(page.calls.length, 2);
});

test('Seitenwechsel invalidiert alten Body; neue Anfrage besitzt Daten und Status', async () => {
  const oldBody = deferred(), fresh = deferred();
  const page = harness(n => n === 1 ? {ok:true, status:200, json:() => oldBody.promise} : fresh.promise);
  await drain();
  assert.equal(page.status(), loading);
  await page.tick(1000);
  page.hide();
  assert.equal(page.status(), 'HA-Stand für diese Ansicht neu lesen.');
  assert.equal(page.busy(), undefined);
  noData(page);
  await drain();
  assert.equal(page.timers.size, 0);
  assert.equal(page.calls[0].signal.aborted, true);
  assert.equal(page.calls.length, 1);
  page.click();
  await page.tick(19000); // The old request's deadline falls during the new request.
  oldBody.resolve(inventory('Verlassenes Testgerät'));
  await drain();
  assert.equal(page.status(), loading);
  assert.equal(page.busy(), 'true');
  noData(page);
  fresh.resolve(reply('Aktuelles Testgerät'));
  await drain();
  detail(page, 'Aktuelles Testgerät');
  assert.equal(page.busy(), undefined);
  assert.equal(page.timers.size, 0);
  assert.equal(page.calls.length, 2);
});

test('Hashwechsel im selben Dokument rendert nur die neue Ebene, ohne weiteren GET', async () => {
  const body = deferred();
  const page = harness(() => ({ok:true, status:200, json:() => body.promise}));
  await drain();
  page.move(zoneRoute);
  assert.equal(page.status(), loading);
  noData(page);
  body.resolve(inventory('Testgerät'));
  await drain();
  assert.equal(page.location.hash, zoneRoute);
  assert.equal(page.$('map-scope').textContent, 'Habituszone · Testzone');
  assert(![...page.$('detail').walk()].some(el => el.attrs.get('aria-label') === 'Gerätedetail'));
  assert.deepEqual(page.$('up').children.map(el => [el.textContent, el.href]), [['Zu allen Zonen', '#habitus']]);
  assert.equal(page.calls.length, 1);
});
