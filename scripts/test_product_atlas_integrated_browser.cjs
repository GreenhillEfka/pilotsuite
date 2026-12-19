// Run with PYTHON=/path/to/venv/bin/python and PILOTSUITE_PLAYWRIGHT=/path/to/playwright.
// PILOTSUITE_CHROMIUM optionally pins Chromium; PILOTSUITE_REPO can select another checkout.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {createHash} = require('node:crypto');
const {resolve, delimiter} = require('node:path');
const {createInterface} = require('node:readline');
const {chromium, devices} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

const repo = resolve(process.env.PILOTSUITE_REPO || resolve(__dirname, '..'));
const timeout = 12_000;

async function withFixture(run) {
  // Do not inherit credentials, network proxy settings, or other source configuration.
  const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'LANG']
    .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  env.PYTHONPATH = ['pilotsuite', 'pilotsuite/tests', 'pilotsuite/vendor']
    .map(path => resolve(repo, path)).join(delimiter);
  env.PYTHONDONTWRITEBYTECODE = '1';
  const child = spawn(process.env.PYTHON || 'python3', [resolve(__dirname, 'product_atlas_integrated_fixture.py')],
    {cwd: repo, env, stdio: ['pipe', 'pipe', 'inherit']});
  const lines = createInterface({input: child.stdout});
  const exited = new Promise(resolve => {
    child.once('error', error => resolve({error}));
    child.once('close', (code, signal) => resolve({code, signal}));
  });
  async function receive(command) {
    let timer;
    const line = new Promise(resolve => lines.once('line', resolve));
    if (command) child.stdin.write(`${command}\n`);
    try {
      const message = JSON.parse(await Promise.race([line, exited.then(exit => {
        throw exit.error || new Error(`Fixture exited before replying: ${JSON.stringify(exit)}`);
      }), new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Fixture timed out: ${command || 'startup'}`)), timeout);
      })]));
      if (command) assert.equal(message.command, command);
      return message;
    } finally {
      clearTimeout(timer);
    }
  }
  let fixture;
  let completed = false;
  try {
    fixture = await receive();
    await run(fixture, receive);
    completed = true;
  } finally {
    lines.close();
    child.stdin.destroy();
    const kill = setTimeout(() => child.kill('SIGKILL'), timeout);
    const exit = await exited;
    clearTimeout(kill);
    if (completed) {
      assert.equal(exit.code, 0, `Abnormal fixture exit: ${JSON.stringify(exit)}`);
      for (const url of [fixture.workspace, `http://127.0.0.1:${fixture.backend_port}/`]) {
        await assert.rejects(fetch(url, {signal: AbortSignal.timeout(timeout)}),
          error => error.cause?.code === 'ECONNREFUSED', `Fixture socket still open: ${url}`);
      }
    }
  }
}

async function journey(browser, fixture, control) {
  const base = fixture.workspace;
  const view = new URL('belege/atlas', base).href;
  const catalogPath = '/belege/atlas/catalog';
  const catalog = `${view}/catalog`;
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+\/api\/hassio_ingress\/[a-z-]+\/$/);
  const expectedStatuses = [];
  const context = await browser.newContext({...devices['iPhone 13'], serviceWorkers: 'block'});
  const unexpected = [];
  try {
    await context.route('**/*', route => {
      const request = route.request();
      if (request.method() === 'GET' && request.url().startsWith(base) &&
          !request.headers().authorization) return route.continue();
      unexpected.push(`${request.method()} ${request.url()}`);
      return route.abort();
    });
    await context.routeWebSocket('**/*', socket => {
      unexpected.push(`WebSocket ${socket.url()}`);
      socket.close();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(timeout);
    const errors = [];
    const reads = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (request.url().split('?')[0] === catalog || request.url().includes('/api/v1/product-atlas')) {
        reads.push([request.method(), request.url()]);
      }
    });
    const workspaceEntry = page.locator('a[href="belege"], a[href="./belege"]');
    const checkedSources = page.getByRole('link', {name: 'Geprüfte PilotSuite-Quellen öffnen', exact: true});
    const start = page.getByRole('button', {name: 'PilotSuite-Quellen lesen', exact: true});
    const retry = page.getByRole('button', {name: 'PilotSuite-Quellen erneut lesen', exact: true});
    const status = page.getByRole('status');
    const sources = page.getByRole('list', {name: 'Geprüfte Quellen im aktuellen Abschnitt'});
    const label = 'public-guide · Revision 001 (benannt) · Fundstelle: entry';
    const original = Buffer.from(fixture.original_hex, 'hex');
    const digest = createHash('sha256').update(original).digest('hex');
    assert.equal(fixture.reference.revision, '001');
    assert.equal(fixture.reference.hash.digest, digest);

    async function checkLedger(command = 'ledger', pin = fixture.manifest_pin) {
      const observed = await control(command);
      assert.equal(observed.manifest_sha256, pin);
      assert.deepEqual(reads, expectedStatuses.map(() => ['GET', catalog]), 'Browser Atlas read ledger');
      assert.deepEqual(observed.reads, expectedStatuses.map(code => ['GET', catalogPath, code, 'same-origin']),
        'Actual proxy Atlas read ledger');
    }

    async function follow(link, url) {
      await link.waitFor({state: 'visible'});
      assert.equal(await link.evaluate(el => el.href), url);
      const [response] = await Promise.all([
        page.waitForResponse(res => res.url() === url && res.request().isNavigationRequest()),
        link.click(),
      ]);
      assert.equal(response.status(), 200, url);
      await page.waitForURL(url, {waitUntil: 'load'});
    }

    async function revealWorkspaceEntry() {
      await page.locator('#ps-main-navigation').waitFor({state: 'attached'});
      const menu = page.getByRole('button', {name: 'Menü öffnen', exact: true});
      if (await menu.isVisible()) await menu.click();
      await workspaceEntry.waitFor({state: 'visible'});
    }

    async function openReader() {
      await revealWorkspaceEntry();
      await follow(workspaceEntry, new URL('belege', base).href);
      await page.getByRole('heading', {name: 'Belege und Wissen', exact: true}).waitFor();
      assert.equal(await checkedSources.count(), 1, 'Evidence hub must link to the checked PilotSuite sources');
      await follow(checkedSources, view);
      await page.getByRole('heading', {name: 'Wissensatlas ← PilotSuite', exact: true}).waitFor();
      await start.waitFor();
      await page.waitForLoadState('networkidle');
      assert.equal(await sources.locator('li').count(), 0, 'Navigation must not load published sources');
    }

    async function read(code, action = () => start.click()) {
      const [response] = await Promise.all([
        page.waitForResponse(res => res.url().split('?')[0] === catalog),
        action(),
      ]);
      assert.equal(response.url(), catalog);
      assert.equal(response.status(), code);
      assert.equal(await response.headerValue('cache-control'), 'no-store');
      expectedStatuses.push(code);
      return response.body();
    }

    async function verifyOriginal(wire) {
      assert.deepEqual(JSON.parse(wire), {source: 'pilotsuite', next_after: null, records: [{
        reference: fixture.reference, revision_text: '001', locator_text: 'entry',
        original_bytes_hex: fixture.original_hex,
      }]});
      const summary = sources.locator('summary');
      await summary.waitFor();
      assert.deepEqual(await summary.allTextContents(), [label]);
      await summary.click();
      const text = sources.locator('details[open] pre');
      await text.waitFor({state: 'visible'});
      assert.deepEqual(Buffer.from(await text.textContent(), 'utf8'), original);
      assert.ok((await sources.innerText()).includes(`SHA-256: ${digest}`));
      for (const secret of [fixture.withheld_ref, ...fixture.withheld_texts]) {
        assert.ok(!(await page.locator('body').textContent()).includes(secret), 'Unpublished fixture content leaked');
      }
    }

    async function verifyUnavailable(action) {
      assert.deepEqual(JSON.parse(await read(503, action)), {error: 'publication_unavailable'});
      await status.filter({hasText: 'Keine Teil- oder Altdaten.'}).waitFor();
      assert.equal(await retry.count(), 1, 'After source loss, the read action must explicitly offer a retry');
      assert.equal(await sources.locator('li, pre').count(), 0);
      assert.equal(await page.getByRole('button', {name: 'Weitere Quellen lesen'}).isVisible(), false);
      const body = await page.locator('body').textContent();
      for (const old of [fixture.reference.source_id, original.toString().trim(), digest]) {
        assert.ok(!body.includes(old), 'Previously published data survived source loss');
      }
      await checkLedger('ledger', null);
    }

    assert.equal((await page.goto(base)).status(), 200);
    await openReader();
    await checkLedger();
    const first = await read(200);
    await verifyOriginal(first);
    await checkLedger('withdraw', null);
    await verifyUnavailable(); // Same document that displayed the original.
    await checkLedger('restore');
    const retried = await read(200, () => retry.press('Enter'));
    assert.deepEqual(retried, first, 'Retry must read the published original afresh in the same document');
    await verifyOriginal(retried);
    assert.equal(await start.count(), 1, 'After recovery, restore the normal read label');
    await checkLedger('withdraw', null);
    assert.equal((await page.reload()).status(), 200); // Shell still available; read fails closed.
    await page.waitForLoadState('networkidle');
    assert.equal(await sources.locator('li').count(), 0);
    await checkLedger('ledger', null);
    await verifyUnavailable();

    await follow(page.getByRole('link', {name: 'Lokal in PilotSuite weiterarbeiten'}), base);
    await revealWorkspaceEntry();
    const local = await context.request.get(new URL('api/v1/habitus-guidance', base).href);
    assert.equal(local.status(), 200);
    const guidance = await local.json();
    assert.equal(guidance.source, 'local');
    assert.equal(guidance.atlas_status, 'disabled');
    await checkLedger('ledger', null);

    await checkLedger('restore');
    await openReader();
    await checkLedger();
    const restored = await read(200);
    assert.deepEqual(restored, first, 'Restored response must be byte-identical');
    await verifyOriginal(restored);
    await checkLedger();
    assert.deepEqual(errors, [], 'Browser JS errors');
    console.log(`Atlas catalog: 0 implicit reads; ${expectedStatuses.join(' → ')}; exact named revision 001 and SHA-256 ${digest}`);
    console.log('Local workspace and local guidance stayed available during publication loss');
  } finally {
    await context.close();
  }
  assert.deepEqual(unexpected, [], 'Browser traffic must stay within the GET-only loopback Ingress prefix');
}

async function main() {
  const browser = await chromium.launch({executablePath: process.env.PILOTSUITE_CHROMIUM, timeout});
  try {
    await withFixture((fixture, control) => journey(browser, fixture, control));
  } finally {
    await browser.close();
  }
  console.log('PASS: canonical app via substitute Ingress; both sockets closed; no live HA or Atlas');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
