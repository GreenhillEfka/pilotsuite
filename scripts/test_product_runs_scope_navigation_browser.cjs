// Real mobile navigation against the canonical disposable resolver and Ingress substitute.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const path = require('node:path');
const {createInterface} = require('node:readline');
const {stat} = require('node:fs/promises');
const {chromium, devices} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');
const root = path.resolve(__dirname, '..');
const surfaces = [
  ['styx', '#load', '#run', '#explain', '#result', '#result'],
  ['laufinspektor', '#load-runs', '#run-choice', '#read-run', '#run-evidence', '#run-status'],
];

async function main() {
  const child = spawn(process.env.PYTHON || 'python3', ['scripts/product_runs_integrated_fixture.py'], {
    cwd: root, env: {PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR,
      PYTHONPATH: path.join(root, 'pilotsuite'), PYTHONDONTWRITEBYTECODE: '1', PYTHONNOUSERSITE: '1'},
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const closed = once(child, 'close');
  closed.catch(() => {});
  child.stdin.on('error', () => {});
  const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]();
  async function read() {
    const timeout = setTimeout(() => child.kill('SIGKILL'), 10000);
    try {
      const line = await lines.next();
      assert.equal(line.done, false, 'fixture exited before readback');
      return JSON.parse(line.value);
    } finally { clearTimeout(timeout); }
  }
  async function command(name) {
    child.stdin.write(JSON.stringify(name) + '\n');
    return read();
  }
  let boot, browser, summary;
  try {
    boot = await read();
    const {base, zone, revision} = boot;
    const wrongZone = 'hz_' + (zone.endsWith('0') ? '1' : '0').repeat(32);
    const wire = id => new URL(`api/v1/zones/${id}/product-runs`, base);
    const index = id => `${wire(id).href}?zone_revision=${revision}`;
    const detail = `${wire(zone).href}/resolve`;
    const route = id => `${wire(id).pathname.slice(new URL(base).pathname.length - 1)}?zone_revision=${revision}`;
    browser = await chromium.launch({executablePath: process.env.PILOTSUITE_CHROMIUM,
      ignoreDefaultArgs: ['--disable-back-forward-cache']});
    const context = await browser.newContext({...devices['iPhone 13'], defaultBrowserType: 'chromium', serviceWorkers: 'block'});
    await context.addInitScript(() => {
      window.historyShow = [];
      addEventListener('pageshow', event => { window.historyShow.push(event.persisted); });
    });
    const errors = [], external = [], writes = [], contexts = [];
    context.on('request', request => {
      if (!request.url().startsWith(base)) external.push(request.url());
      if (request.method() !== 'GET' && !(request.method() === 'POST' && request.url() === detail)) {
        writes.push([request.method(), request.url()]);
      }
    });
    for (const [view, loadId, pickerId, submitId, resultId, statusId] of surfaces) {
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(5000);
      const url = id => {
        const target = new URL(view, base);
        target.search = new URLSearchParams({zone_id: id, zone_revision: revision});
        return target.href;
      };
      const picker = page.locator(pickerId);
      const result = page.locator(resultId);
      const load = page.locator(loadId);
      async function loadCatalog(id, status) {
        const [response] = await Promise.all([
          page.waitForResponse(r => r.url() === index(id) && r.request().method() === 'GET'), load.press('Enter'),
        ]);
        assert.equal(response.status(), status);
        return response;
      }
      async function assertGap() {
        await page.locator(statusId).filter({hasText: 'Beleglücke'}).waitFor();
        assert(await picker.isHidden(), `${view} left stale choices available`);
        assert.doesNotMatch(await result.textContent(), /integrated-ref-|run-e2e-/);
      }
      assert.equal((await page.goto(url(zone))).status(), 200);
      await loadCatalog(zone, 200);
      await picker.waitFor();
      assert.equal(await picker.inputValue(), '');
      await picker.selectOption({index: 1});
      const [positive] = await Promise.all([
        page.waitForResponse(r => r.url() === detail), page.locator(submitId).press('Enter'),
      ]);
      assert.equal(positive.status(), 200);
      const receipt = (await positive.json()).evidence_view;
      await result.getByText(receipt.evidence[0].ref, {exact: false}).first().waitFor();
      assert.deepEqual(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]), [390, 390]);
      contexts.push({view, page, url, loadCatalog, picker, result, assertGap, submitId});
    }

    const returns = [];
    for (const item of contexts) {
      const {view, page, url, loadCatalog, assertGap, result, submitId} = item;
      // Leave while the real upstream receipt is held, and visit a different scope.
      await command('hold');
      try {
        await page.locator(submitId).press('Enter');
        for (let i = 0; !(await command('snapshot')).held; i++) {
          assert(i < 100, 'genuine upstream receipt did not reach hold');
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        assert.equal((await page.goto(url(wrongZone))).status(), 200);
        const before = await command('snapshot');
        await loadCatalog(wrongZone, 409);
        await assertGap();
        const after = await command('snapshot');
        assert.equal(after.source_opens, before.source_opens, `${view}: wrong zone opened the source`);
      } finally { await command('release'); }
      await page.goBack({waitUntil: 'commit'});
      assert.equal(page.url(), url(zone));
      await page.waitForFunction(() => window.historyShow?.length);
      returns.push({view, bfcache: await page.evaluate(() => window.historyShow.at(-1))});
      assert.doesNotMatch(await result.textContent(), /integrated-ref-|run-e2e-/, `${view}: a departed response resurfaced`);
    }

    const newer = await command('advance-zone');
    assert(newer.revision > revision);
    for (const {view, page, url, loadCatalog, assertGap} of contexts) {
      // Old revision is reachable via a normal, browser-visible deep link on both pages.
      assert.equal((await page.goto(url(zone))).status(), 200);
      const before = await command('snapshot');
      await loadCatalog(zone, 409);
      await assertGap();
      const after = await command('snapshot');
      assert.equal(after.source_opens, before.source_opens, `${view}: old revision opened the source`);
      assert.deepEqual(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]), [390, 390]);
    }
    const ledger = await command('snapshot');
    for (const id of [wrongZone, zone]) {
      const denials = ledger.forwarded.filter(row => row.path === route(id) && row.status === 409);
      assert.equal(denials.length, surfaces.length);
      for (const denial of denials) assert.deepEqual(denial.delivered, {source_status: 'invalid', runs: [],
        message: 'Die Laufwahl ist nicht mehr gültig. Bitte neu laden.'});
    }
    assert.equal(ledger.forwarded.filter(row => row.method === 'POST').length, 2 * surfaces.length);
    assert.deepEqual([errors, external, writes, ledger.blocked_network], [[], [], [], []]);
    summary = {iphoneWidth: 390, wrongZone409: 2, staleRevision409: 2, resolverReads: 4, returns, writes: 0, externalRequests: 0};
  } finally {
    child.stdin.end();
    const timeout = setTimeout(() => child.kill('SIGKILL'), 10000);
    try {
      await browser?.close();
      assert.deepEqual(await closed, [0, null], 'fixture did not stop cleanly');
      if (boot) await assert.rejects(stat(boot.root), {code: 'ENOENT'});
    } finally { clearTimeout(timeout); }
  }
  console.log(JSON.stringify({...summary, teardown: true}));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
