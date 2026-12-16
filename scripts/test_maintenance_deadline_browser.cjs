// Real app + Chromium on loopback; fault injection and Ingress are test-only.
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
const maintenance = '/api/v1/maintenance', zones = '/api/v1/zones';
const asset = 'pilotsuite/pilotsuite/web/maintenance.js';
const assetHash = bytes => createHash('sha256').update(bytes).digest('hex');
const deadlineMs = 6000;

async function until(predicate, message) {
  const end = Date.now() + 2500;
  do {
    if (await predicate()) return;
    await delay(20);
  } while (Date.now() < end);
  assert.fail(message);
}

async function fixture() {
  const child = spawn(process.env.PYTHON || 'python3', ['scripts/maintenance_browser_fixture.py'], {
    cwd: root, env: {...process.env, PYTHONPATH: path.join(root, 'pilotsuite')}, stdio: ['pipe', 'pipe', 'pipe'],
  });
  const closed = once(child, 'close');
  let stderr = '';
  child.stderr.on('data', data => { stderr = (stderr + data).slice(-6000); });
  const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]();
  async function read() {
    const timer = new AbortController();
    try {
      const row = await Promise.race([lines.next(), closed.then(() => ({done:true})),
        delay(15000, {done:true}, {signal:timer.signal})]);
      if (row.done) throw new Error('Fixture stopped or timed out: ' + stderr);
      return JSON.parse(row.value);
    } finally { timer.abort(); }
  }
  async function close() { child.stdin.end(); await closed; }
  try {
    const info = await read();
    return {info, close, snapshot: async (action = 'snapshot') => {
      child.stdin.write(JSON.stringify({action}) + '\n');
      return read();
    }};
  } catch (error) { child.kill(); await closed; throw error; }
}

async function exercise(browser, fixture, target, fault, initial) {
  const ledger = [], errors = [], proxyErrors = [];
  let armed = initial, stalled;
  const server = createServer((req, res) => {
    (async () => {
      if (!req.url.startsWith(prefix + '/')) {
        ledger.push({method:req.method, escapedMount:req.url});
        res.writeHead(404).end(); return;
      }
      const pathname = req.url.slice(prefix.length);
      const relevant = pathname === maintenance || pathname === zones || req.method !== 'GET';
      const entry = {method:req.method, path:req.url};
      if (relevant) ledger.push(entry);
      if (req.method !== 'GET') { res.writeHead(405).end(); return; }
      if (armed && pathname === target && fault !== 'late-json') {
        armed = false;
        stalled = {res, entry};
        res.once('close', () => { entry.closed = true; });
        if (fault === 'partial-body') {
          stalled.sendHeaders = () => {
            entry.delivered = 200;
            res.writeHead(200, {'Content-Type':'application/json'});
            res.write('{"version":'); // Actual incomplete HTTP body, no end().
          };
        }
        return;
      }
      const upstream = new URL(fixture.info.url);
      const [pathnameOnly, query] = pathname.split('?');
      upstream.pathname = pathnameOnly;
      upstream.search = query || '';
      upstream.hash = '';
      const response = await fetch(upstream, {redirect:'manual'});
      const bytes = Buffer.from(await response.arrayBuffer());
      if (relevant) entry.delivered = response.status;
      res.writeHead(response.status, {'Content-Type':response.headers.get('content-type') || 'text/plain', 'Cache-Control':'no-store'}).end(bytes);
    })().catch(error => { proxyErrors.push(error.message); res.destroy(); });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  const refresh = page.getByRole('button', {name:'Status neu lesen', exact:true});
  const msg = page.locator('#maintenance-message');
  const loaded = async () => await refresh.isEnabled() && /Wartungsdaten geladen/.test(await msg.innerText());
  const phase = n => ledger.slice(n).map(row => [row.method,row.path]);
  const reads = [maintenance, zones].map(p => ['GET',prefix + p]);
  let verifiedAsset;
  try {
    const clockStart = Date.UTC(2026, 0, 1);
    await page.clock.install({time:clockStart});
    await page.clock.pauseAt(clockStart + 1000);
    if (fault === 'late-json') {
      // Hold delivery of a genuine decoded response even after the AbortSignal fires.
      await page.addInitScript(endpoint => {
        const nativeFetch = window.fetch;
        let hold = true;
        window.fetch = async (url, options) => {
          if (!hold || new URL(url, location.href).pathname !== endpoint) return nativeFetch(url, options);
          hold = false;
          const response = await nativeFetch(url, options);
          const json = response.json.bind(response);
          response.json = async () => {
            const old = await json();
            old.version = 'VERALTETE ANTWORT';
            await new Promise(resolve => { window.releaseOld = resolve; });
            window.oldSignal = options.signal;
            return old;
          };
          return response;
        };
      }, prefix + target);
    }
    const before = await fixture.snapshot();
    const received = page.waitForResponse(response => new URL(response.url()).pathname === prefix + '/assets/maintenance.js');
    await page.goto(`http://127.0.0.1:${server.address().port}${prefix}/maintenance`);
    const served = await received;
    assert.equal(served.status(), 200);
    verifiedAsset = assetHash(await served.body());
    assert.equal(verifiedAsset, assetHash(readFileSync(path.join(root, asset))), 'served renderer must match source bytes');
    assert.equal(await refresh.isVisible(), true);
    let n = 0;
    if (!initial) {
      await until(loaded, 'warm-up read did not finish');
      assert.deepEqual(phase(0), reads);
      n = ledger.length;
      armed = true;
      await refresh.click({force:true});
    }
    const pending = target === zones ? reads : reads.slice(0, 1);
    if (fault === 'late-json') await until(() => page.evaluate(() => !!window.releaseOld), 'genuine JSON not held');
    else await until(() => stalled, 'socket fault not reached');
    assert.deepEqual(phase(n), pending);
    assert.equal(await refresh.isDisabled(), true);
    // Native disabled activation and a forced event both must not add traffic.
    await page.keyboard.press('Enter');
    await refresh.evaluate(el => { el.click(); el.dispatchEvent(new MouseEvent('click', {bubbles:true})); });
    if (fault === 'partial-body') {
      await page.clock.runFor(5500);
      const header = page.waitForResponse(response => new URL(response.url()).pathname === prefix + target);
      stalled.sendHeaders();
      assert.equal((await header).status(), 200);
      await page.clock.runFor(499);
    } else await page.clock.runFor(5999);
    assert.equal(await refresh.isDisabled(), true, 'not expired at 5999 ms');
    assert.deepEqual(phase(n), pending, 'no parallel read during pending');
    await page.clock.runFor(deadlineMs - 5999);
    if (await refresh.isDisabled()) {
      console.log(JSON.stringify({fault, target, initial, asset:verifiedAsset, ledger, message:await msg.innerText(),
        assertion:'refresh.isEnabled() at 6000 ms', actual:false, expected:true}));
    }
    assert.equal(await refresh.isEnabled(), true, `${fault}: Status neu lesen enabled at 6000 ms`);
    assert.equal(await msg.isVisible(), true);
    assert.match(await msg.innerText(), /Zeitlimit.*nicht bestätigt.*Status neu lesen/);
    assert.equal(await page.locator('#maintenance-version').innerText(), '—');
    assert.equal(await page.locator('#maintenance-update-card').innerText(), 'Nicht bestätigt');
    assert.equal(await page.locator('#native-install').innerText(), 'PilotSuite in Home Assistant öffnen');
    assert.equal(await page.locator('#rescue-warning').isVisible(), false);
    assert.equal(await page.locator('#savepoint-create').isDisabled(), true);
    assert.equal(await page.locator('#helper-inspect').isDisabled(), true);
    assert.equal(await page.locator('#helper-zone').isDisabled(), true);
    assert.equal(await page.locator('#restore-apply').isDisabled(), true);
    assert.equal(await page.locator('#savepoints button').count(), 0);
    const failure = await msg.innerText();
    if (stalled) await until(() => stalled.entry.closed, 'browser did not close stalled HTTP request');
    await page.clock.runFor(deadlineMs);
    assert.deepEqual(phase(n), pending, 'no automatic retry after expiry');
    assert.deepEqual(await fixture.snapshot(), before, 'failed reads did not change fixture');
    const fresh = await fixture.snapshot('change_zone'); // Independent fixture change, no browser write.
    await page.evaluate(() => { window.sameDocument = true; });
    await refresh.click({force:true});
    await until(loaded, 'manual recovery did not finish');
    assert.equal(await page.locator('#maintenance-version').innerText(), fixture.info.version);
    assert.deepEqual(await page.locator('#helper-zone option').allTextContents(), ['Geändert']);
    if (fault === 'late-json') {
      await page.evaluate(() => window.releaseOld());
      await page.clock.runFor(100);
      assert.equal(await page.evaluate(() => window.oldSignal?.aborted), true);
      assert.equal(await page.locator('#maintenance-version').innerText(), fixture.info.version);
      assert.deepEqual(await page.locator('#helper-zone option').allTextContents(), ['Geändert']);
      assert.ok(await loaded());
    }
    assert.equal(await page.evaluate(() => window.sameDocument), true);
    assert.deepEqual(phase(n), [...pending,...reads], 'exactly one manual GET sequence, no late reads or writes');
    assert.deepEqual(await fixture.snapshot(), fresh);
    assert.deepEqual(errors, []);
    assert.deepEqual(proxyErrors, []);
    console.log(JSON.stringify({fault, target, initial, asset:verifiedAsset, ledger, failure, recovered:fixture.info.version}));
  } finally {
    await page.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

(async () => {
  const f = await fixture();
  let browser;
  const failures = [];
  try {
    browser = await chromium.launch({headless:true,
      ...(process.env.PILOTSUITE_CHROMIUM ? {executablePath:process.env.PILOTSUITE_CHROMIUM} : {})});
    console.log(JSON.stringify({root, mount:prefix || 'direct', chromium:browser.version(), deadlineMs}));
    for (const [target, fault, initial] of [[maintenance,'headers',true], [zones,'headers',false],
      [maintenance,'partial-body',false], [maintenance,'late-json',true]]) {
      try { await exercise(browser, f, target, fault, initial); }
      catch (error) { failures.push(fault); console.error(error); }
    }
  } finally { await browser?.close(); await f.close(); }
  assert.deepEqual(failures, []);
})().catch(error => { console.error(error); process.exitCode = 1; });
