// Real canonical app on loopback; a test-only proxy controls response delivery.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {createHash} = require('node:crypto');
const {once} = require('node:events');
const {mkdtempSync, readFileSync, readdirSync, rmSync} = require('node:fs');
const {createServer} = require('node:http');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {createInterface} = require('node:readline');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

const root = path.resolve(process.env.PILOTSUITE_MAINTENANCE_SOURCE || path.join(__dirname, '..'));
const prefix = process.env.PILOTSUITE_TEST_INGRESS === '1' ? '/api/hassio_ingress/disposable-maintenance' : '';
const maintenance = '/api/v1/maintenance', zones = '/api/v1/zones';
const points = `${maintenance}/savepoints`;
const renderer = 'pilotsuite/pilotsuite/web/maintenance.js';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const deadlineMs = 6000;
const invalidCounts = new Map([['count-missing', undefined], ['count-negative', -1],
  ['count-fractional', 1.5], ['count-text', '2']]);
const invalidIds = ['id-other-savepoint', 'id-missing'];
const invalidPreview = mode => invalidCounts.has(mode) || invalidIds.includes(mode);

async function until(predicate, message) {
  const end = Date.now() + 5000;
  do {
    if (await predicate()) return;
    await delay(20);
  } while (Date.now() < end);
  assert.fail(message);
}

async function startFixture() {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ps-preview-'));
  const child = spawn(process.env.PYTHON || 'python3', ['scripts/maintenance_browser_fixture.py', '--canonical', '--seed-preview-points'], {
    cwd: root, env: {...process.env, TMPDIR:tmp, PYTHONPATH: path.join(root, 'pilotsuite')}, stdio: ['pipe', 'pipe', 'pipe'],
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
  try {
    const info = await read();
    const base = new URL(info.url);
    const {savepoints} = info;
    assert.equal(savepoints.length, 2);
    assert.ok(savepoints.every(point => point.valid));
    const dirs = readdirSync(tmp).filter(name => name.startsWith('pilotsuite-maintenance-'));
    assert.equal(dirs.length, 1);
    const state = path.join(tmp, dirs[0]);
    const digest = name => sha256(readFileSync(path.join(state, name)));
    return {base, savepoints, close: async () => { child.stdin.end(); await closed; rmSync(tmp, {recursive:true, force:true}); }, snapshot: async () => {
      child.stdin.write('{"action":"snapshot"}\n');
      const logical = await read();
      const database = readdirSync(state).filter(name => /\.sqlite3(?:-wal)?$/.test(name));
      assert.ok(database.includes('selections.sqlite3'));
      const points = readdirSync(path.join(state, 'savepoints')).sort().map(name => `savepoints/${name}`);
      assert.equal(points.length, 2);
      return {logical, files:Object.fromEntries([...database,...points].map(name => [name,digest(name)]))};
    }};
  } catch (error) { child.kill(); await closed; rmSync(tmp, {recursive:true, force:true}); throw error; }
}

async function exercise(browser, fixture, fault) {
  const ledger = [], errors = [], proxyErrors = [];
  let nextFault = fault, stalled;
  const server = createServer((req, res) => {
    (async () => {
      assert.ok(req.url.startsWith(prefix + '/'), `request escaped mount: ${req.url}`);
      const target = req.url.slice(prefix.length);
      const entry = {method:req.method, path:req.url};
      if (target.startsWith('/api/')) ledger.push(entry);
      let mode;
      if (req.method === 'POST') {
        assert.match(target, /^\/api\/v1\/maintenance\/savepoints\/[^/]+\/preview$/);
        const parts = [];
        for await (const part of req) parts.push(part);
        entry.body = Buffer.concat(parts).toString();
        assert.equal(entry.body, '{}');
        mode = nextFault;
        nextFault = null;
        if (mode === '503') {
          entry.delivered = 503;
          res.writeHead(503, {'Content-Type':'application/json'}).end('{"message":"Vorschau derzeit nicht verfügbar."}');
          return;
        }
        if (mode === 'headers' || mode === 'partial-body' || mode === 'hold-fresh' || invalidPreview(mode)) {
          stalled = {entry, sendHeaders() {
            entry.delivered = 200;
            res.writeHead(200, {'Content-Type':'application/json'});
            res.write('{"id":');
          }};
          res.once('close', () => { entry.closed = true; });
          if (mode === 'headers' || mode === 'partial-body') return;
          await new Promise(resolve => { stalled.resume = resolve; res.once('close', resolve); });
          if (res.destroyed) return;
        }
      } else assert.equal(req.method, 'GET');
      const response = await fetch(new URL(target, fixture.base), {method:req.method, redirect:'error',
        ...(entry.body ? {headers:{'Content-Type':'application/json'}, body:entry.body} : {})});
      let bytes = Buffer.from(await response.arrayBuffer());
      entry.delivered = response.status;
      if (entry.body) {
        const preview = JSON.parse(bytes);
        entry.responseId = preview.id;
        assert.equal(response.status, 200);
        assert.equal(target, `${points}/${preview.id}/preview`);
        assert.equal(preview.preserved_zone_count, 0);
        if (invalidCounts.has(mode) || mode === 'count-positive') {
          preview.preserved_zone_count = mode === 'count-positive' ? 2 : invalidCounts.get(mode);
          bytes = Buffer.from(JSON.stringify(preview));
        }
        if (mode === 'id-other-savepoint' || mode === 'id-missing') {
          if (mode === 'id-other-savepoint') preview.id = fixture.savepoints[1].id;
          else delete preview.id;
          bytes = Buffer.from(JSON.stringify(preview));
        }
        entry.deliveredId = preview.id;
        entry.deliveredCount = preview.preserved_zone_count;
      }
      res.writeHead(response.status, {'Content-Type':response.headers.get('content-type'), 'Cache-Control':'no-store'}).end(bytes);
    })().catch(error => { proxyErrors.push(error.message); res.destroy(); });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let page;
  let servedHash, before, failure;
  try {
    page = await browser.newPage({viewport:{width:390,height:844}, acceptDownloads:false});
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => errors.push(error.message));
    const clockStart = Date.UTC(2026, 0, 1);
    await page.clock.install({time:clockStart});
    await page.clock.pauseAt(clockStart + 1000);
    const first = fixture.savepoints[0], second = fixture.savepoints[1];
    assert.notEqual(first.id, second.id);
    const previewPath = point => prefix + `${points}/${point.id}/preview`;
    if (fault === 'late-json') {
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
            old.consequences = ['VERALTETE ANTWORT'];
            await new Promise(resolve => { window.releaseOld = resolve; });
            window.oldSignalAborted = options.signal?.aborted;
            return old;
          };
          return response;
        };
      }, previewPath(first));
    }
    const refresh = page.locator('#maintenance-refresh');
    const message = page.locator('#maintenance-message');
    const review = page.locator('#restore-review');
    const apply = page.locator('#restore-apply');
    const confirm = page.locator('#restore-confirm');
    const trigger = point => page.locator('#savepoints article').filter({has:page.getByRole('heading', {name:point.label, exact:true})}).locator('button');
    const opener = trigger(first);
    const focused = locator => locator.evaluate(el => el === document.activeElement);
    const closedReview = async () => {
      assert.equal(await review.isVisible(), false);
      assert.equal(await confirm.isChecked(), false);
      assert.equal(await apply.isDisabled(), true);
    };
    const requests = () => ledger.map(({method,path}) => `${method} ${path}`);
    const reads = [maintenance, zones].map(p => `GET ${prefix}${p}`);
    const expected = [...reads];
    const activate = async point => {
      expected.push(`POST ${previewPath(point)}`);
      await page.keyboard.press('Enter');
      await until(() => ledger.length >= expected.length, 'explicit Preview POST not observed');
      assert.deepEqual(requests(), expected);
    };
    const checkPreview = async (point, count = 0) => {
      await review.waitFor({state:'visible'});
      assert.equal(await focused(review), true);
      assert.equal(ledger.at(-1).delivered, 200);
      assert.equal(ledger.at(-1).responseId, point.id);
      assert.equal(ledger.at(-1).deliveredId, point.id);
      assert.equal(await page.locator('#restore-zones p').last().innerText(), `${count} weitere Zonen bleiben unverändert.`);
      assert.equal(await apply.isDisabled(), true);
      assert.equal(await confirm.isChecked(), false);
      // Checking confirmation without submission, then keyboard Cancel.
      await page.keyboard.press('Tab');
      assert.equal(await focused(confirm), true);
      await page.keyboard.press('Space');
      assert.equal(await confirm.isChecked(), true);
      await page.keyboard.press('Tab');
      assert.equal(await focused(apply), true);
      await page.keyboard.press('Tab');
      assert.equal(await focused(page.locator('#restore-cancel')), true);
      await page.keyboard.press('Enter');
      await closedReview();
      assert.equal(await focused(trigger(point)), true);
    };
    before = await fixture.snapshot();
    const received = page.waitForResponse(response => new URL(response.url()).pathname === prefix + '/assets/maintenance.js');
    const url = `http://127.0.0.1:${server.address().port}${prefix}/maintenance`;
    await page.goto(url);
    assert.equal(await page.locator('#native-install').getAttribute('href'), '/config/apps/installed');
    const response = await received;
    assert.equal(response.status(), 200);
    servedHash = sha256(await response.body());
    assert.equal(servedHash, sha256(readFileSync(path.join(root, renderer))));
    await until(() => opener.isEnabled(), 'two-point fixture did not render');
    assert.equal(await trigger(second).isEnabled(), true);
    assert.deepEqual(requests(), expected);
    const countCard = page.locator('#maintenance-point-count');
    const readAt = page.locator('#maintenance-read-at');
    const confirmedRead = await readAt.innerText();
    assert.equal(await countCard.innerText(), '2');
    await page.evaluate(() => { window.sameDocument = true; });
    await opener.focus();
    await activate(first);
    if (fault === '200' || fault === 'count-positive') {
      await checkPreview(first, fault === 'count-positive' ? 2 : 0);
    } else if (invalidPreview(fault)) {
      const badIdentity = invalidIds.includes(fault);
      await until(() => stalled?.resume, 'invalid Preview response not held');
      await closedReview();
      let moved;
      if (fault === 'count-text' || fault === 'id-missing') {
        await page.keyboard.press('Shift+Tab');
        moved = await page.evaluateHandle(() => document.activeElement);
        assert.equal(await focused(opener), false);
        assert.notEqual(await moved.evaluate(el => el.tagName), 'BODY');
      }
      stalled.resume();
      await until(() => refresh.isEnabled(), 'invalid Preview did not settle');
      assert.equal(stalled.entry.delivered, 200);
      assert.equal(stalled.entry.responseId, first.id);
      assert.equal(stalled.entry.deliveredCount, badIdentity ? 0 : invalidCounts.get(fault));
      assert.equal(stalled.entry.deliveredId, badIdentity
        ? (fault === 'id-other-savepoint' ? second.id : undefined) : first.id);
      await page.clock.runFor(deadlineMs);
      assert.deepEqual(requests(), expected, 'no automatic retry, read or write');
      const reviewVisible = await review.isVisible();
      failure = await message.innerText();
      const assertion = badIdentity ? 'unbound Preview identity must not open confirmation'
        : 'invalid preserved_zone_count must not open confirmation';
      if (reviewVisible) {
        assert.deepEqual(await fixture.snapshot(), before);
        assert.equal(page.url(), url);
        assert.equal(await page.evaluate(() => window.sameDocument), true);
        assert.deepEqual(errors, []);
        assert.deepEqual(proxyErrors, []);
        console.log(JSON.stringify({fault, servedHash, ledger, reviewVisible, failure, sameDocument:true,
          assertion, actual:reviewVisible, expected:false,
          countText:await page.locator('#restore-zones p').last().innerText(), fixtureUnchanged:true}));
      }
      assert.equal(reviewVisible, false, assertion);
      await closedReview();
      assert.match(failure, /Vorschau nicht bestätigt.*erneut prüfen/i);
      if (badIdentity) assert.match(failure, /Kennung.*fehlt.*stimmt nicht.*ausgewählten Speicherpunkt/i);
      assert.equal(await opener.isEnabled(), true);
      if (moved) {
        assert.equal(await moved.evaluate(el => el === document.activeElement), true, 'do not steal chosen focus');
        // Unlocking restores other tab stops as well; explicitly navigate back to the trigger.
        for (let steps = 0; steps < 8 && !(await focused(opener)); steps++) await page.keyboard.press('Tab');
      }
      assert.equal(await focused(opener), true, 'exact retry target');
      await activate(first);
      await checkPreview(first);
      assert.doesNotMatch(await message.innerText(), /Vorschau nicht bestätigt/i);
    } else if (fault === '503') {
      await until(() => refresh.isEnabled(), '503 did not release actions');
      assert.equal(ledger.at(-1).delivered, 503);
      assert.equal(await message.innerText(), 'Vorschau derzeit nicht verfügbar.');
      await closedReview();
      assert.equal(await opener.isEnabled(), true);
    } else {
      if (fault === 'late-json') await until(() => page.evaluate(() => !!window.releaseOld), 'genuine decoded Preview not held');
      else await until(() => stalled, 'socket fault not reached');
      await closedReview();
      assert.equal(await refresh.isDisabled(), true);
      assert.equal(await opener.isDisabled(), true);
      assert.equal(await trigger(second).isDisabled(), true);
      await page.keyboard.press('Enter');
      // Guard even a non-native dispatch while the operation owns the lock.
      await opener.evaluate(el => el.dispatchEvent(new MouseEvent('click', {bubbles:true})));
      let moved;
      if (fault === 'partial-body') {
        await page.keyboard.press('Shift+Tab');
        moved = await page.evaluateHandle(() => document.activeElement);
        assert.equal(await focused(opener), false);
        assert.notEqual(await moved.evaluate(el => el.tagName), 'BODY');
        await page.clock.runFor(4500);
        const header = page.waitForResponse(res => new URL(res.url()).pathname === previewPath(first));
        stalled.sendHeaders();
        assert.equal((await header).status(), 200);
        await page.clock.runFor(1499);
      } else await page.clock.runFor(deadlineMs - 1);
      assert.equal(await refresh.isDisabled(), true, 'not expired at 5999 ms');
      assert.deepEqual(requests(), expected);
      await page.clock.runFor(1);
      const actual = {refresh:await refresh.isEnabled(), opener:await opener.isEnabled()};
      if (!actual.refresh || !actual.opener) {
        assert.deepEqual(await fixture.snapshot(), before);
        console.log(JSON.stringify({fault, servedHash, ledger, assertion:'actions enabled at 6000 ms',
          actual, expected:{refresh:true,opener:true}, reviewVisible:await review.isVisible(),
          fixtureUnchanged:true}));
      }
      assert.deepEqual(actual, {refresh:true,opener:true}, 'actions enabled at 6000 ms');
      assert.equal(await trigger(second).isEnabled(), true);
      await closedReview();
      failure = await message.innerText();
      assert.match(failure, /Zeitlimit.*keine Vorschau bestätigt.*Status neu lesen.*erneut prüfen/i);
      if (stalled) await until(() => stalled.entry.closed, 'browser did not close the stalled connection');
      if (moved) assert.equal(await moved.evaluate(el => el === document.activeElement), true, 'do not steal chosen focus');
      else assert.equal(await focused(opener), true, 'retain exact retry target');
      await page.clock.runFor(deadlineMs);
      assert.deepEqual(requests(), expected, 'no automatic retry, read or write');
      if (fault === 'headers') {
        await activate(first); // No refocus: native Enter retries the exact same point.
        await checkPreview(first);
      } else if (fault === 'partial-body') {
        await refresh.focus();
        expected.push(...reads);
        await page.keyboard.press('Enter');
        await until(async () => await refresh.isEnabled() && /Wartungsdaten geladen/.test(await message.innerText()), 'explicit status read did not finish');
        await closedReview();
      } else {
        nextFault = 'hold-fresh';
        await trigger(second).focus();
        await activate(second);
        await until(() => stalled?.resume, 'new Preview not held');
        await page.evaluate(() => {
          window.lateFocus = [];
          window.lateUpdates = [];
          document.addEventListener('focusin', e => window.lateFocus.push(e.target.id || e.target.tagName));
          new MutationObserver(records => {
            for (const record of records) {
              if (record.type === 'childList' || record.oldValue !== null || !record.target.hidden) {
                window.lateUpdates.push(record.type);
              }
            }
          }).observe(document.getElementById('restore-review'), {
            attributes:true, attributeFilter:['hidden'], attributeOldValue:true, childList:true, subtree:true,
          });
          window.releaseOld();
        });
        await until(() => page.evaluate(() => window.oldSignalAborted === true), 'old response did not settle with an aborted signal');
        await page.clock.runFor(100);
        await closedReview();
        assert.equal(await refresh.isDisabled(), true, 'old Preview must not unlock the newer request');
        assert.equal(await focused(trigger(second)), true);
        assert.deepEqual(await page.evaluate(() => window.lateFocus), []);
        assert.deepEqual(await page.evaluate(() => window.lateUpdates), []);
        assert.equal(await message.innerText(), failure);
        stalled.resume();
        await checkPreview(second);
        assert.doesNotMatch(await page.locator('#restore-consequences').textContent(), /VERALTETE ANTWORT/);
      }
    }
    // A settled request must not produce another notice, focus change or traffic at its old deadline.
    const settled = await message.innerText();
    const settledFocus = await page.evaluateHandle(() => document.activeElement);
    await page.clock.runFor(deadlineMs);
    assert.equal(await message.innerText(), settled);
    assert.equal(await settledFocus.evaluate(el => el === document.activeElement), true);
    assert.deepEqual(requests(), expected);
    assert.equal(await countCard.innerText(), '2');
    if (fault !== 'partial-body') assert.equal(await readAt.innerText(), confirmedRead);
    const after = await fixture.snapshot();
    assert.deepEqual(after, before, 'Preview and recovery changed fixture state');
    assert.equal(page.url(), url);
    assert.equal(await page.evaluate(() => window.sameDocument), true);
    assert.deepEqual(errors, []);
    assert.deepEqual(proxyErrors, []);
    console.log(JSON.stringify({fault, servedHash, ledger, failure, fixtureUnchanged:true, persistedDigests:after.files, sameDocument:true}));
  } finally {
    await page?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

(async () => {
  const fixture = await startFixture();
  let browser;
  const failures = [];
  try {
    browser = await chromium.launch({headless:true,
      ...(process.env.PILOTSUITE_CHROMIUM ? {executablePath:process.env.PILOTSUITE_CHROMIUM} : {})});
    console.log(JSON.stringify({root, mount:prefix || 'direct', chromium:browser.version(), deadlineMs}));
    for (const fault of ['headers', 'partial-body', 'late-json', '200', '503', ...invalidCounts.keys(), 'count-positive', ...invalidIds]) {
      try { await exercise(browser, fixture, fault); }
      catch (error) { failures.push(fault); console.error(fault, error); }
    }
  } finally { await browser?.close(); await fixture.close(); }
  assert.deepEqual(failures, []);
})().catch(error => { console.error(error); process.exitCode = 1; });
