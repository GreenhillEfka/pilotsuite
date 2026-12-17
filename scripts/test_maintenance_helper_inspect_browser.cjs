// Real Chromium and disposable maintenance app. Only the loopback proxy and
// the late-JSON contrast inject faults. No real HA or Supervisor is contacted.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {createHash} = require('node:crypto');
const {once} = require('node:events');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const path = require('node:path');
const {createInterface} = require('node:readline');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

const root = path.resolve(process.env.PILOTSUITE_MAINTENANCE_SOURCE || path.join(__dirname, '..'));
const prefix = process.env.PILOTSUITE_TEST_INGRESS === '1' ? '/api/hassio_ingress/disposable-maintenance' : '';
const deadlineMs = 65_000;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const getPaths = ['/api/v1/maintenance','/api/v1/zones'];
const gets = getPaths.map(p => ['GET',prefix+p]);

async function until(predicate, message) {
  const end = Date.now() + 4000;
  do {
    if (await predicate()) return;
    await delay(20);
  } while (Date.now() < end);
  assert.fail(message);
}

async function fixture() {
  const child = spawn(process.env.PYTHON || 'python3', ['scripts/maintenance_browser_fixture.py'], {
    cwd: root, env: {...process.env, PYTHONPATH:path.join(root,'pilotsuite')}, stdio:['pipe','pipe','pipe'],
  });
  const closed = once(child, 'close');
  let stderr = '';
  child.stderr.on('data', data => { stderr = (stderr + data).slice(-6000); });
  const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]();
  async function read() {
    const timer = new AbortController();
    try {
      const row = await Promise.race([lines.next(), closed.then(() => ({done:true})),
        delay(15000, {done:true}, {signal:timer.signal})]);
      if (row.done) throw Error('Fixture stopped or timed out: '+stderr);
      return JSON.parse(row.value);
    } finally { timer.abort(); }
  }
  try {
    const info = await read();
    return {info, snapshot:async (action = 'snapshot') => {
      child.stdin.write(JSON.stringify({action})+'\n');
      return read();
    }, close:async () => { child.stdin.end(); await closed; }};
  } catch (error) { child.kill(); await closed; throw error; }
}

async function exercise(browser, app, scenario) {
  const before = await app.snapshot();
  let expectedState = before;
  const zone = before.zones[0];
  const endpoint = `/api/v1/zones/${encodeURIComponent(zone.zone_id)}/helpers/inspect`;
  const ledger = [], errors = [];
  let fault = '', stalled, documentCount = 0, asset;
  const proxy = createServer((req, res) => {
    (async () => {
      const pathname = req.url.slice(prefix.length);
      const entry = {method:req.method, path:req.url};
      if (!req.url.startsWith(prefix+'/') || req.method !== 'GET' || pathname.startsWith('/api/')) ledger.push(entry);
      if (!req.url.startsWith(prefix+'/') || (req.method !== 'GET' && !(req.method === 'POST' && pathname === endpoint))) {
        res.writeHead(405).end(); return;
      }
      if (pathname === '/maintenance') documentCount++;
      let body, mode;
      if (req.method === 'POST') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        body = Buffer.concat(chunks);
        entry.body = JSON.parse(body);
        mode = fault; fault = '';
        if (mode === '503') {
          entry.delivered = 503;
          res.writeHead(503, {'Content-Type':'application/json'}).end(JSON.stringify({error:'helper_inspection_unavailable',
            message:'Helferkonfiguration nicht lesbar. Kein Helfer wurde verändert.'}));
          return;
        }
      }
      const response = await fetch(new URL(pathname, app.info.url), {method:req.method, body,
        headers:body ? {'Content-Type':'application/json'} : {}, redirect:'manual'});
      let bytes = Buffer.from(await response.arrayBuffer());
      const headers = {'Content-Type':response.headers.get('content-type') || 'text/plain','Cache-Control':'no-store'};
      entry.upstream = response.status;
      if (mode === 'headers' || mode === 'body') {
        assert.equal(response.status, 200);
        const receipt = JSON.parse(bytes);
        assert.deepEqual([receipt.zone_id,receipt.revision,receipt.persisted,receipt.ha_execution],
          [zone.zone_id,entry.body.zone_revision,false,false]);
        stalled = {entry, sendHeaders:() => {
          entry.delivered = 200;
          res.writeHead(200,headers); res.write(bytes.subarray(0,20));
        }};
        res.once('close', () => { entry.closed = true; });
        return;
      }
      if (mode === 'wrong-target' || mode === 'wrong-revision') {
        assert.equal(response.status, 200);
        const payload = JSON.parse(bytes);
        if (mode === 'wrong-target') payload.zone_id += '-foreign';
        else payload.revision = String(payload.revision);
        bytes = Buffer.from(JSON.stringify(payload));
      }
      entry.delivered = response.status;
      res.writeHead(response.status, headers).end(bytes);
    })().catch(error => { errors.push(error.message); res.destroy(); });
  });
  proxy.listen(0,'127.0.0.1');
  await once(proxy,'listening');
  const origin = `http://127.0.0.1:${proxy.address().port}`;
  const page = await browser.newPage({serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    errors.push('Unexpected request outside fixture: '+route.request().url());
    return route.abort();
  });
  page.on('pageerror', error => errors.push(error.message));
  const refresh = page.locator('#maintenance-refresh'), inspect = page.locator('#helper-inspect');
  const message = page.locator('#helper-message'), cards = page.locator('#helper-results article');
  const phase = n => ledger.slice(n).map(row => [row.method,row.path]);
  const post = ['POST',prefix+endpoint];
  const loaded = async () => await refresh.isEnabled() && /Wartungsdaten geladen/.test(await page.locator('#maintenance-message').innerText());
  const success = async () => /1 vorhandene Helfer.*Keine Änderung/.test(await message.innerText());
  const timeoutMessage = /Zeitlimit.*kein Ergebnis bestätigt.*Status neu lesen/i;

  try {
    const start = Date.UTC(2026,0,1);
    await page.clock.install({time:start});
    await page.clock.pauseAt(start+1000);
    if (scenario === 'late-json') {
      await page.addInitScript(target => {
        const original = window.fetch;
        let inspected = 0;
        window.fetch = async (url, options) => {
          const response = await original(url, options);
          if (new URL(url, location.href).pathname !== target || ++inspected > 2) return response;
          const index = inspected;
          const json = response.json.bind(response);
          response.json = async () => {
            const old = await json();
            if (index === 1) old.items[0].name='VERSPÄTETER HELFER';
            window.inspectSignals ??= {};
            window.inspectSignals[index] = options.signal;
            await new Promise(resolve => { window['releaseInspect'+index] = resolve; });
            return old;
          };
          return response;
        };
      },prefix+endpoint);
    }
    const renderer = page.waitForResponse(r => new URL(r.url()).pathname === prefix+'/assets/maintenance.js');
    assert.equal((await page.goto(origin+prefix+'/maintenance')).status(),200);
    const served = await renderer;
    assert.equal(served.status(),200);
    asset = sha(await served.body());
    assert.equal(asset,sha(readFileSync(path.join(root,'pilotsuite/pilotsuite/web/maintenance.js'))));
    await until(loaded,'initial maintenance read failed');
    assert.deepEqual(phase(0),gets);
    assert.equal(await page.locator('#helper-zone').inputValue(),zone.zone_id);
    assert.equal(await page.locator('#maintenance-version').innerText(),app.info.version);
    await page.evaluate(() => { window.inspectDocument = true; });

    if (scenario === 'control') {
      await inspect.click();
      await until(success,'initial real 200 did not render');
      assert.match(await cards.first().innerText(), /Vorhandener Nachlauf.*timer\.renamed/s);
      for (const [mode,pattern,status,upstream] of [
        ['503',/Helferkonfiguration nicht lesbar.*Kein Helfer wurde verändert/,503,undefined],
        ['wrong-target',/Veraltete Helferantwort verworfen/,200,200],
        ['wrong-revision',/Veraltete Helferantwort verworfen/,200,200],
        ['',/Zone geändert; neu laden/,409,409],
      ]) {
        fault = mode;
        if (status === 409) {
          const changed = await app.snapshot('change_zone');
          assert.notEqual(changed.zones[0].revision,zone.revision);
          expectedState = changed;
        }
        await inspect.click();
        await until(async () => pattern.test(await message.innerText()),`did not render ${mode||409}`);
        assert.equal(await cards.count(),0);
        assert.equal(await refresh.isEnabled(),true);
        assert.deepEqual([ledger.at(-1).delivered,ledger.at(-1).upstream],[status,upstream]);
      }
      await page.clock.runFor(deadlineMs);
      assert.deepEqual(phase(2),Array(5).fill(post));
    } else {
      fault = scenario;
      // For real socket faults start with a previous confirmed result and prove its withdrawal.
      if (scenario !== 'late-json') {
        fault = '';
        await inspect.click();
        await until(success,'warm-up inspect did not render');
        fault = scenario;
      }
      const n = ledger.length;
      await inspect.click();
      await until(() => scenario === 'late-json' ? page.evaluate(() => !!window.releaseInspect1) : stalled,
        'the POST did not reach the held response');
      assert.deepEqual(phase(n),[post]);
      assert.equal(await cards.count(),0);
      assert.match(await message.innerText(),/ausdrücklich gelesen/);
      assert.equal(await refresh.isDisabled(),true);
      await page.keyboard.press('Enter');
      await page.keyboard.press('Space');
      await inspect.evaluate(el => el.dispatchEvent(new MouseEvent('click',{bubbles:true})));
      await refresh.evaluate(el => el.dispatchEvent(new MouseEvent('click',{bubbles:true})));
      if (scenario === 'body') {
        await page.clock.runFor(62_000);
        const headers = page.waitForResponse(r => new URL(r.url()).pathname === prefix+endpoint);
        stalled.sendHeaders();
        assert.equal((await headers).status(),200);
        await page.clock.runFor(2_999);
      } else await page.clock.runFor(deadlineMs-1);
      if (scenario === 'headers') {
        // Tab away during the pending request, with no refocus on settlement.
        await page.keyboard.press('Tab');
        assert.notEqual(await page.evaluate(() => document.activeElement.id),'helper-inspect');
        assert.notEqual(await page.evaluate(() => document.activeElement.tagName),'BODY');
      }
      await page.evaluate(() => { window.focusBeforeTimeout = document.activeElement; });
      assert.equal(await refresh.isDisabled(),true,'not expired at 64999 ms');
      assert.deepEqual(phase(n),[post],'no parallel requests');
      await page.clock.runFor(1);
      if (await refresh.isDisabled()) console.log(JSON.stringify({scenario,prefix,asset,ledger,
        assertion:'refresh enabled at 65000 ms',actual:false,expected:true,message:await message.innerText()}));
      assert.equal(await refresh.isEnabled(),true,'refresh enabled at 65000 ms');
      assert.match(await message.innerText(),timeoutMessage);
      assert.equal(await cards.count(),0);
      assert.equal(await inspect.isEnabled(),true);
      assert.equal(await page.locator('#savepoint-create').isEnabled(),true);
      assert.equal(await page.locator('#maintenance-version').innerText(),app.info.version);
      assert.equal(await page.evaluate(() => document.activeElement === window.focusBeforeTimeout),true,
        'timeout must not move focus');
      if (scenario === 'body') assert.equal(await page.evaluate(() => document.activeElement.id),'helper-inspect');
      if (stalled) await until(() => stalled.entry.closed,'browser did not close held socket');
      await page.clock.runFor(deadlineMs);
      assert.deepEqual(phase(n),[post],'no automatic retry at or after deadline');
      // Same document, manual GET-only recovery, then exactly one explicit retry.
      await refresh.click();
      await until(loaded,'manual refresh did not settle');
      assert.deepEqual(phase(n),[post,...gets]);
      await inspect.click();
      if (scenario === 'late-json') {
        await until(() => page.evaluate(() => !!window.releaseInspect2),'new result not held');
        assert.equal(await page.evaluate(() => window.inspectSignals[1].aborted),true);
        await page.evaluate(async () => { window.releaseInspect1(); await new Promise(queueMicrotask); });
        await page.clock.runFor(0);
        assert.equal(await cards.count(),0);
        assert.match(await message.innerText(),/ausdrücklich gelesen/);
        assert.equal(await refresh.isDisabled(),true,'old response must not unlock newer inspect');
        await page.evaluate(() => window.releaseInspect2());
      }
      await until(success,'explicit retry did not render fresh results');
      assert.match(await cards.first().innerText(),/Vorhandener Nachlauf/);
      assert.deepEqual(phase(n),[post,...gets,post]);
    }
    const after = await app.snapshot();
    const posts = ledger.filter(row => row.method !== 'GET');
    assert.ok(posts.length);
    for (const row of posts) {
      assert.deepEqual([row.method,row.path],post);
      assert.deepEqual(row.body,{zone_revision:zone.revision});
    }
    assert.deepEqual(after.helper_reads.slice(before.helper_reads.length),
      Array(posts.filter(row => row.upstream === 200).length).fill('timer'));
    const state = ({helper_reads,...rest}) => rest;
    assert.deepEqual(state(after),state(expectedState));
    assert.equal(documentCount,1);
    assert.equal(await page.evaluate(() => window.inspectDocument),true);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({scenario,prefix,asset,ledger,helperReads:after.helper_reads,documentCount,result:'PASS'}));
  } finally {
    await page.close();
    proxy.closeAllConnections();
    await new Promise(resolve => proxy.close(resolve));
  }
}

(async () => {
  const browser = await chromium.launch({headless:true,
    ...(process.env.PILOTSUITE_CHROMIUM ? {executablePath:process.env.PILOTSUITE_CHROMIUM} : {})});
  console.log(JSON.stringify({chromium:browser.version(),root,prefix}));
  let failures = 0;
  try {
    for (const scenario of ['headers','body','late-json','control']) {
      const app = await fixture();
      try { await exercise(browser,app,scenario); }
      catch (error) { failures++; console.error(`${scenario}: ${error.stack}`); }
      finally { await app.close(); }
    }
  } finally { await browser.close(); }
  process.exitCode = failures ? 1 : 0;
})().catch(error => { console.error(error); process.exitCode=1; });
