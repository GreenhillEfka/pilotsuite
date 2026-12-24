// Shipped UI and Settings.load() through the stock loopback Ingress fixture.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {chromium, webkit, devices} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

async function run(directory, use) {
  const child = spawn(process.env.PYTHON || 'python3', [path.join(__dirname, 'stock_entry_browser_fixture.py'), directory, 'published'], {
    env: {PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR,
      PYTHONDONTWRITEBYTECODE: '1', PYTHONPATH: path.join(__dirname, '..', 'pilotsuite')},
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = once(child, 'close');
  const lines = createInterface({input: child.stdout});
  let timeout;
  try {
    const [line] = await Promise.race([
      once(lines, 'line'),
      exited.then(([code]) => { throw Error(`Fixture exited before startup: ${code}`); }),
      new Promise((_, reject) => timeout = setTimeout(() => reject(Error('Fixture startup timed out')), 10000)),
    ]);
    clearTimeout(timeout);
    await use(JSON.parse(line).workspace);
  } finally {
    clearTimeout(timeout);
    lines.close();
    child.stdin.end();
    assert.deepEqual(await exited, [0, null]);
  }
}

(async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pilotsuite-operating-options-'));
  const options = path.join(directory, 'options.json');
  const browser = process.env.PILOTSUITE_BROWSER_ENGINE === 'webkit'
    ? await webkit.launch(process.env.PILOTSUITE_WEBKIT_PATH ? {executablePath:process.env.PILOTSUITE_WEBKIT_PATH} : {})
    : await chromium.launch();
  try {
    const expected = {log_level: 'warning', refresh_interval_seconds: 45, audit_retention: 2345};
    const updated = {log_level: 'error', refresh_interval_seconds: 75, audit_retention: 4321};
    await fs.writeFile(options, JSON.stringify({...expected, unrecognized_option: 'synthetic-private-marker'}));
    for (const [phase, opts, values, labels] of [
      ['start', {viewport:{width:1440,height:960}}, expected, ['warning', '45 s', '2345 Einträge']],
      ['restart', devices['iPhone 13'], updated, ['error', '75 s', '4321 Einträge']],
      ['invalid options at restart', devices['iPhone 13'],
        {log_level:'info', refresh_interval_seconds:10, audit_retention:5000}, ['info', '10 s', '5000 Einträge']],
      ['empty options at restart', devices['iPhone 13'],
        {log_level:'info', refresh_interval_seconds:30, audit_retention:5000}, ['info', '30 s', '5000 Einträge']],
    ]) {
      if (phase.startsWith('invalid')) await fs.writeFile(options, JSON.stringify({log_level:'invalid', refresh_interval_seconds:1, audit_retention:'bad'}));
      if (phase.startsWith('empty')) await fs.writeFile(options, '{}');
      const before = await fs.readFile(options, 'utf8');
      await run(directory, async workspace => {
        const page = await browser.newPage({...opts, serviceWorkers:'block'});
        const errors = [], writes = [];
        let fail = false, reads = 0;
        const api = new URL('api/v1/maintenance', workspace).href;
        page.setDefaultTimeout(5000);
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => {
          const request = route.request();
          if (request.method() !== 'GET') { writes.push(request.method()); return route.abort(); }
          if (!request.url().startsWith(workspace)) return route.abort();
          if (request.url() === api) {
            reads++;
            if (fail) return route.fulfill({status:503, json:{message:'Synthetischer Ausfall'}});
          }
          return route.continue();
        });
        try {
          await page.goto(workspace);
          await page.locator('body.ps-workspace-ready').waitFor();
          const menu=page.locator('.ps-menu-toggle');
          if(await menu.getAttribute('aria-expanded')==='false')await menu.click();
          const diagnosis=page.getByRole('complementary',{name:'PilotSuite Navigation'}).getByRole('link',{name:'Diagnose',exact:true});
          await diagnosis.waitFor();
          await page.evaluate(()=>window.psOperatingOptionsSameDocument=true);
          const result = page.waitForResponse(response => response.url() === api && response.ok());
          await diagnosis.click();
          const dialog=page.getByRole('region',{name:'Diagnose',exact:true});
          await dialog.waitFor();
          const child=dialog.frameLocator('iframe[title="Diagnose"]');
          assert.equal(await page.evaluate(()=>window.psOperatingOptionsSameDocument),true);
          assert.equal(page.context().pages().length,1);
          const receipt = await result;
          assert.deepEqual((await receipt.json()).operating_options, values);
          const panel = child.getByRole('region', {name:'Wirksame App-Optionen'});
          for (const label of labels) await panel.getByText(label, {exact:true}).waitFor();
          assert.equal(await panel.locator('input, select, form, button').count(), 0);
          assert.doesNotMatch(await page.locator('body').innerText(), /synthetic-private-marker/);
          assert.doesNotMatch(await child.locator('body').innerText(), /synthetic-private-marker/);
          if (phase === 'start') {
            const refresh = child.getByRole('button', {name:'Status neu lesen', exact:true});
            fail = true;
            await refresh.click();
            await child.getByText('Aktueller Status nicht bestätigt. Synthetischer Ausfall', {exact:true}).waitFor();
            assert.deepEqual(await panel.locator('dd').allTextContents(), ['—', '—', '—']);
            assert.equal(await fs.readFile(options, 'utf8'), before);
            // A test-operator change to the startup input is not a browser write or a hot reload.
            await fs.writeFile(options, JSON.stringify(updated));
            fail = false;
            await refresh.click();
            for (const label of labels) await panel.getByText(label, {exact:true}).waitFor();
          }
          assert.equal(reads, phase === 'start' ? 3 : 1);
          await dialog.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();
          await dialog.waitFor({state:'hidden'});
          assert.equal(await page.evaluate(()=>window.psOperatingOptionsSameDocument),true);
          assert.equal(page.context().pages().length,1);
          assert.deepEqual(writes, []);
          assert.deepEqual(errors, []);
        } finally { await page.context().close(); }
      });
      assert.equal(await fs.readFile(options, 'utf8'), phase === 'start' ? JSON.stringify(updated) : before);
      console.log(`PASS ${phase}: options read via workspace → maintenance; no writes`);
    }
  } finally {
    await browser.close();
    await fs.rm(directory, {recursive:true, force:true});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
