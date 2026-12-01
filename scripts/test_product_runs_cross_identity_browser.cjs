// Negative control for the shared product resolver UI, using the canonical loopback fixture.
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
      assert.equal(line.done, false, 'fixture closed before readback');
      return JSON.parse(line.value);
    } finally { clearTimeout(timeout); }
  }
  let boot, browser;
  try {
    boot = await read();
    const {base, zone, revision} = boot;
    const catalogUrl = new URL(`api/v1/zones/${zone}/product-runs`, base);
    const detail = catalogUrl.href + '/resolve';
    catalogUrl.searchParams.set('zone_revision', String(revision));
    browser = await chromium.launch({executablePath: process.env.PILOTSUITE_CHROMIUM});
    const context = await browser.newContext({...devices['iPhone 13'], defaultBrowserType: 'chromium', serviceWorkers: 'block'});
    const unexpected = [], injected = [];
    let replacement;
    await context.route('**/*', route => {
      const req = route.request();
      const url = req.url();
      if (url === detail && req.method() === 'POST') {
        if (!replacement) return route.continue();
        injected.push(req.postDataJSON());
        // Replay the complete, originally genuine B receipt on A's request.
        return route.fulfill({status: 200, json: replacement, headers: {'cache-control': 'no-store'}});
      }
      if (url.startsWith(base) && req.method() === 'GET') return route.continue();
      unexpected.push([req.method(), url]);
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(5000);
    let common = null;
    for (const [view, loadId, pickerId, submitId, resultId, statusId] of surfaces) {
      const url = new URL(view, base);
      url.search = new URLSearchParams({zone_id: zone, zone_revision: revision});
      assert.equal((await page.goto(url.href)).status(), 200);
      const picker = page.locator(pickerId), result = page.locator(resultId);
      const [catalogResponse] = await Promise.all([
        page.waitForResponse(r => r.url() === catalogUrl.href), page.locator(loadId).press('Enter'),
      ]);
      assert.equal(catalogResponse.status(), 200);
      const {runs} = await catalogResponse.json();
      const [a, b] = [...runs].sort((x, y) => x.run_id.localeCompare(y.run_id));
      assert.equal(runs.length, 2);
      assert.equal(a.observed_at, b.observed_at);
      assert.deepEqual([a.revision, b.revision], ['001', '1']);
      await picker.waitFor();
      assert.equal(await picker.inputValue(), '');
      const pick = async run => {
        const option = picker.getByRole('option', {name: new RegExp(run.run_id)});
        assert.equal(await option.count(), 1);
        await picker.selectOption(await option.getAttribute('value'));
      };
      async function resolve(run) {
        const [response] = await Promise.all([
          page.waitForResponse(r => r.url() === detail && r.request().method() === 'POST'),
          page.locator(submitId).press('Enter'),
        ]);
        assert.equal(response.status(), 200);
        const {automation_id, run_id, source, revision: runRevision} = run;
        assert.deepEqual(response.request().postDataJSON(), {zone_revision: revision, automation_id,
          selection: {run_id, source, revision: runRevision}});
        return response.json();
      }
      await pick(b);
      const genuine = await resolve(b);
      assert.deepEqual(genuine.evidence_view.run, b);
      const refB = genuine.evidence_view.evidence[0].ref;
      await result.getByText(refB, {exact: false}).first().waitFor();
      if (common) assert.deepEqual(genuine, common);
      else common = genuine;
      await pick(a);
      async function expectGap(absentRefs) {
        await page.locator(statusId).filter({hasText: 'Beleglücke'}).waitFor();
        const text = await result.textContent();
        for (const token of [...absentRefs, b.run_id, genuine.evidence_view.provenance.sha256]) {
          assert(!text.includes(token), `${view} rendered ${token} despite identity mismatch`);
        }
      }
      replacement = genuine;
      assert.deepEqual(await resolve(a), genuine);
      await expectGap([refB]);
      replacement = null;
      const recovered = await resolve(a);
      assert.deepEqual(recovered.evidence_view.run, a);
      const refA = recovered.evidence_view.evidence[0].ref;
      assert.notEqual(refA, refB);
      await result.getByText(refA, {exact: false}).first().waitFor();
      assert(!(await result.textContent()).includes(refB));
      // Isolate the run-ID check from the separately checked source revision.
      replacement = structuredClone(recovered);
      replacement.evidence_view.run.run_id = b.run_id;
      assert.deepEqual(await resolve(a), replacement);
      await expectGap([refA, refB]);
      replacement = null;
      assert.deepEqual(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]), [390, 390]);
    }
    assert.equal(injected.length, 2 * surfaces.length);
    child.stdin.write('"snapshot"\n');
    const ledger = await read();
    assert.equal(ledger.forwarded.filter(row => row.method === 'POST').length, 2 * surfaces.length);
    assert.deepEqual(ledger.blocked_network, []);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({iphoneWidth: 390, surfaces: surfaces.map(s => s[0]), genuineResolves: 4,
      rejectedSameTimeReceipts: injected.length, writes: 0, externalRequests: 0}));
  } finally {
    child.stdin.end();
    const timeout = setTimeout(() => child.kill('SIGKILL'), 10000);
    try {
      await browser?.close();
      assert.deepEqual(await closed, [0, null], 'fixture did not stop cleanly');
      if (boot) await assert.rejects(stat(boot.root), {code: 'ENOENT'});
    } finally { clearTimeout(timeout); }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
