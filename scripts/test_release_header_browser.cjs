// Real PilotSuite app and browser; fixture HA states only.
const { chromium } = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createInterface } = require('node:readline');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

function noticeScenarioVersions(fixtureVersion, stock) {
  const occupied = new Set([fixtureVersion, stock.version, stock.update?.latest_version,
    ...stock.release_history.map(row => row.version)]);
  let serial = 0;
  function allocate() {
    let version;
    do { version = `0.0.0-w52-browser.${++serial}`; } while (occupied.has(version));
    occupied.add(version);
    return version;
  }
  return { missing: allocate(), new: allocate() };
}

async function run(browser, width, ingress, fixture, canonical) {
  const context = await browser.newContext({ viewport: { width, height: 850 } });
  const page = await context.newPage();
  page.setDefaultTimeout(4500);
  const prefix = ingress ? '/api/hassio_ingress/disposable-release-header' : '';
  const url = new URL(fixture.url).origin;
  const releasePath = '/api/v1/maintenance?view=release';
  const releaseURL = prefix + releasePath;
  const statusURL = prefix + '/api/v1/status';
  const requestPath = value => { const url = new URL(value); return url.pathname + url.search; };
  const errors = [], writes = [], reads = [];
  let scenario = 'stock';
  let scenarioVersions;
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.url());
    if (requestPath(request.url()) === releaseURL) reads.push(request.method());
  });
  await context.route(url + '/**', async route => {
    const target = new URL(route.request().url());
    const releaseRead = requestPath(target.href) === releaseURL;
    if (!target.pathname.startsWith(prefix + '/')) return route.abort();
    target.pathname = target.pathname.slice(prefix.length);
    if (requestPath(route.request().url()) === statusURL && scenario !== 'stock') {
      if (['passive:lost', 'failure'].includes(scenario)) return route.fulfill({ status: 503, json: {} });
      const response = await route.fetch({ url: target.href });
      const payload = await response.json();
      if (scenario === 'passive:confirmed') {
        payload.app_update = { ...payload.app_update, state: 'available', latest_version: '0.1.0-alpha.998' };
      } else if (scenario === 'missing') {
        payload.version = scenarioVersions.missing;
        payload.app_update = { state: 'unknown', latest_version: '0.1.0-alpha.999' };
      } else if (scenario === 'new') {
        payload.version = scenarioVersions.new;
        payload.app_update = { state: 'current' };
      }
      return route.fulfill({ response, json: payload });
    }
    if (!releaseRead || scenario === 'stock') return route.continue({ url: target.href });
    if (scenario === 'failure') return route.fulfill({ status: 503, json: {} });
    const response = await route.fetch({ url: target.href });
    assert.equal(response.status(), 200);
    const payload = await response.json();
    if (scenario === 'missing') {
      payload.version = scenarioVersions.missing; // Keep stock history; old notes must not leak.
      payload.update = { state: 'unknown', latest_version: '0.1.0-alpha.999' };
    } else {
      payload.version = scenarioVersions.new;
      payload.release_history = [{ version: payload.version, running: true, notes: '- Weitere Änderung\n- <i>Nur Text</i>' }];
      payload.update = { state: 'current' };
    }
    await route.fulfill({ response, json: payload });
  });
  try {
    const start = async () => {
      await page.goto(url + prefix + '/');
      // This fixture reloads the same page across six release scenarios. Let its
      // initial local requests finish before a reload can abort the preceding view.
      await page.waitForLoadState('networkidle');
    };
    const version = page.locator('#app-installed-version');
    const update = page.locator('#app-update-status');
    const dialog = page.getByRole('dialog', { name: 'Was ist neu?' });
    const notice = page.locator('#app-release-notice');
    const close = dialog.getByRole('button', { name: 'Schließen' });
    const stockRead = page.waitForResponse(response => [releaseURL, releasePath].includes(requestPath(response.url())));
    await start();
    const stock = await (await stockRead).json();
    assert.deepEqual(Object.keys(stock).sort(), ['release_history', 'update', 'version']);
    // The existing receipt is keyed by version, so neither scenario may reuse a real version.
    scenarioVersions = noticeScenarioVersions(fixture.version, stock);
    await page.waitForFunction(v => document.querySelector('#app-installed-version')?.textContent === v, fixture.version);
    await dialog.waitFor();
    assert.match(await update.innerText(), canonical ? /nicht bestätigt/ : /Update verfügbar: 0\.1\.0-alpha\.999/);
    assert.ok((await notice.innerText()).includes(fixture.version));
    const bundled = stock.release_history.find(row => row.version === fixture.version && row.running);
    if (bundled?.notes) {
      assert.ok(await dialog.locator('li').count() > 0);
      assert.notEqual(await page.locator('#app-release-announcement').textContent(), '');
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'root must not overflow');
    assert.equal(await page.evaluate(() => !document.querySelector('#app-release-notice').contains(document.activeElement)), true);
    assert.equal(await page.getByRole('banner').locator('#app-installed-version').isVisible(), true);
    await close.focus();
    await page.keyboard.press('Escape');
    await notice.waitFor({ state: 'hidden' });
    assert.equal(await version.evaluate(el => document.activeElement === el), true);
    await start();
    await update.getByText(canonical ? 'Update nicht bestätigt' : 'Update verfügbar: 0.1.0-alpha.999', { exact: true }).waitFor();
    assert.equal(await notice.isVisible(), false, 'installed release does not repeat on reload');
    if (canonical && width <= 800) await page.getByRole('button',{name:'Menü öffnen',exact:true}).click();
    const workspace = page.getByRole('navigation', {name: canonical ? 'Arbeitsbereiche' : 'PilotSuite starten'});
    assert.equal(await workspace.locator('a[href="/pilotsuite-zone"]').count(), 0, 'no departure to the separate HA panel');
    assert.equal(await workspace.getByRole('link', {name:'Belege und Wissen',exact:true}).count(), 0);
    if (canonical) {
      if (ingress) {
        const zoneGroup = workspace.locator('details.ps-sidebar-zones');
        assert.equal(await zoneGroup.locator('summary').textContent(), 'Habitus-Zonen');
        await zoneGroup.locator('summary').click();
        await zoneGroup.getByRole('link',{name:'Zonenübersicht',exact:true}).waitFor();
        const editorGroup = workspace.locator('details.ps-sidebar-zone-editor');
        assert.equal(await editorGroup.locator('summary').isVisible(), true);
        assert.equal(await editorGroup.locator('summary').textContent(), 'Zonen-Editor');
      }
      const controlEntry = workspace.getByRole('link', {name:ingress?'Zonenübersicht':'Habituszonen',exact:true});
      const brainEntry = workspace.getByRole('link', {name:'3D-Brain',exact:true});
      assert.equal(await controlEntry.isVisible(), true);
      assert.equal(await brainEntry.isVisible(), true);
      assert.equal(await controlEntry.getAttribute('href'), ingress ? '#ps-native-zones' : '#ps-cockpit');
      assert.equal(await brainEntry.getAttribute('href'), ingress ? '#ps-native-brain' : 'brain');
      if (ingress) {
        const ruleEntry=workspace.getByRole('link',{name:'Automationen',exact:true});
        assert.equal(await ruleEntry.getAttribute('href'),'#ps-native-rules');
        assert.equal(await workspace.getByRole('link',{name:'Szenen',exact:true}).getAttribute('href'),'#ps-native-scenes');
        assert.equal(await page.locator('#ps-native-workspace').isVisible(), true);
      }
    }
    if (!ingress && canonical && width === 1280) {
      // Same document and real status loop: a fresh read can arrive after the initial notes request.
      await page.evaluate(() => { window.releaseDocumentMarker = true; });
      scenario = 'passive:confirmed';
      await page.evaluate(() => refreshFoundationStatus());
      await update.getByText('Update verfügbar: 0.1.0-alpha.998', { exact: true }).waitFor();
      scenario = 'passive:lost';
      await page.evaluate(() => refreshFoundationStatus());
      await update.getByText('Update nicht bestätigt', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.releaseDocumentMarker), true);
      assert.equal(await notice.isVisible(), false);
    }

    scenario = 'missing';
    await start();
    await dialog.waitFor();
    assert.equal(await version.innerText(), scenarioVersions.missing);
    assert.match(await notice.innerText(), /keine Kurznotizen/);
    assert.equal(await dialog.locator('li').count(), 0);
    assert.equal(await update.innerText(), 'Update nicht bestätigt');
    await close.focus();
    await page.keyboard.press('Enter');
    await notice.waitFor({ state: 'hidden' });

    scenario = 'new';
    await start();
    await dialog.waitFor();
    assert.equal(await version.innerText(), scenarioVersions.new);
    assert.equal(await update.innerText(), 'Laut Home Assistant aktuell');
    assert.deepEqual(await dialog.locator('li').allTextContents(), ['Weitere Änderung', '<i>Nur Text</i>']);
    assert.equal(await dialog.locator('i').count(), 0);
    const history = dialog.getByRole('link', { name: 'Versionshistorie öffnen' });
    // The existing draft/load guard deliberately rejects maintenance navigation while selection is busy.
    await page.waitForFunction(() => selectionInitialized && !selectionBusy && structureData);
    scenario = 'stock';
    await history.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(url + prefix + '/maintenance');
    const recent = page.locator('#release-history details');
    await recent.first().waitFor();
    assert.match(await recent.first().innerText(), new RegExp(fixture.version.replaceAll('.', '\\.')));
    scenario = 'new';
    await start();
    await page.waitForFunction(v => document.querySelector('#app-installed-version')?.textContent === v, scenarioVersions.new);
    assert.equal(await notice.isVisible(), false);

    scenario = 'failure';
    await start();
    await update.getByText('Update nicht bestätigt', { exact: true }).waitFor();
    assert.equal(await version.innerText(), fixture.version, 'version is known from the served app even if the status read fails');
    assert.equal(await notice.isVisible(), false, 'no fabricated notice on read failure');
    assert.deepEqual(reads, Array(6).fill('GET'));
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    console.log(`PASS ${canonical ? 'canonical' : 'Store fixture'} ${ingress ? 'Ingress' : 'Root'} ${width}px`);
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PILOTSUITE_CHROMIUM ? { executablePath: process.env.PILOTSUITE_CHROMIUM } : {}) });
  const results = [];
  try {
    for (const canonical of [false, true]) {
      const args = ['scripts/maintenance_browser_fixture.py', '--workspace'];
      if (canonical) args.push('--canonical');
      const proc = spawn(process.env.PYTHON || 'python3', args,
        { cwd: root, env: { ...process.env, PYTHONPATH: path.join(root, 'pilotsuite') }, stdio: ['pipe', 'pipe', 'inherit'] });
      const exited = once(proc, 'close');
      const lines = createInterface({ input: proc.stdout });
      let timer;
      try {
        const [value] = await Promise.race([once(lines, 'line'),
          exited.then(([code, signal]) => { throw new Error(`Fixture exited before startup: ${code ?? signal}`); }),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Fixture timed out')), 12000); })]);
        clearTimeout(timer);
        const fixture = JSON.parse(value);
        for (const width of [390, 1280]) for (const ingress of [false, true]) {
          try { await run(browser, width, ingress, fixture, canonical); }
          catch (error) { results.push(error); console.error(`FAIL canonical=${canonical} ingress=${ingress} width=${width}`, error.stack); }
        }
      } finally {
        clearTimeout(timer);
        lines.close();
        proc.stdin.end();
        if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGTERM');
        await exited;
      }
    }
  } finally { await browser.close(); }
  assert.equal(results.length, 0, 'Root and Ingress desktop/mobile release journeys');
})().catch(error => { console.error(error); process.exitCode = 1; });
