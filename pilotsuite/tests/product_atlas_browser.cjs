const assert = require('node:assert/strict');
const { createInterface } = require('node:readline');
const { chromium } = require(process.env.PILOTSUITE_TEST_PLAYWRIGHT);

(async () => {
  const commands = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const browser = await chromium.launch({ executablePath: process.env.PILOTSUITE_TEST_CHROMIUM });
  const base = process.argv[2];
  const view = base + 'belege/atlas';
  const catalog = view + '/catalog';
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(7500);
    const errors = [];
    const reads = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (request.url().split('?')[0] === catalog) reads.push(request);
    });
    const opened = await page.goto(view);
    assert.equal(opened.status(), 200);
    await page.getByRole('heading', { name: 'Wissensatlas ← PilotSuite' }).waitFor();
    assert.equal(await page.locator('input').count(), 0);
    assert.equal(reads.length, 0);
    const start = page.getByRole('button', { name: /^PilotSuite-Quellen (?:erneut )?lesen$/ });
    const next = page.getByRole('button', { name: 'Weitere Quellen lesen' });
    const status = page.getByRole('status');
    const list = page.getByRole('list', { name: 'Geprüfte Quellen im aktuellen Abschnitt' });
    let cursor = null;
    let count = 0;
    process.stdout.write('{"ready":true}\n');
    for await (const line of commands) {
      const command = JSON.parse(line);
      if (command.next) {
        await start.focus();
        await page.keyboard.press('Tab');
        assert.equal(await next.evaluate(el => el === document.activeElement), true);
      } else {
        await start.focus();
      }
      const [response] = await Promise.all([
        page.waitForResponse(res => res.url().split('?')[0] === catalog),
        page.keyboard.press('Enter'),
      ]);
      assert.equal(response.status(), command.code);
      assert.equal(response.url(), catalog + (command.next ? '?after=' + cursor : ''));
      assert.equal(reads.length, ++count);
      for (const request of reads) {
        assert.equal(request.method(), 'GET');
        assert.equal((await request.allHeaders()).authorization, undefined);
      }
      await page.waitForFunction(() => !document.querySelector('#catalog-start').hasAttribute('aria-disabled'));
      if (response.ok()) {
        await list.locator('summary').press('Enter');
        assert.equal(await list.locator('details[open]').count(), 1);
      } else {
        assert.equal(await next.isVisible(), false);
        const retry = page.getByRole('button', { name: 'PilotSuite-Quellen erneut lesen', exact: true });
        assert.equal(await retry.count(), 1);
        assert.equal(await retry.evaluate(el => el === document.activeElement), true);
        assert.match(await status.innerText(), /keine Teil- oder Altdaten/i);
        assert.equal(await list.locator('li').count(), 0);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.deepEqual(errors, []);
      const wire = await response.text();
      cursor = JSON.parse(wire).next_after;
      // Do not decode/re-encode the original int64 revision through JavaScript Number.
      process.stdout.write('{"body":' + wire + ',"text":' + JSON.stringify(await list.innerText()) +
        ',"status":' + JSON.stringify(await status.innerText()) + '}\n');
    }
    const fallback = page.getByRole('link', { name: 'Lokal in PilotSuite weiterarbeiten' });
    const [main] = await Promise.all([page.waitForResponse(res => res.url() === base), fallback.press('Enter')]);
    assert.equal(main.status(), 200);
    const local = await page.request.get(base + 'api/v1/habitus-guidance');
    assert.equal(local.status(), 200);
    const receipt = await local.json();
    assert.equal(receipt.source, 'local');
    assert.equal(receipt.atlas_status, 'disabled');
    assert.equal(reads.length, count);
    process.stdout.write(JSON.stringify({ fallback: receipt.revision }) + '\n');
  } finally {
    commands.close();
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
