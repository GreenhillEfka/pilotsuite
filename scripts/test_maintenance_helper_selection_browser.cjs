// Chromium with pinned product assets and a disposable loopback HTTP inventory; no HA.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

const root = path.resolve(process.env.PILOTSUITE_MAINTENANCE_SOURCE || path.join(__dirname, '..'));
const web = path.join(root, 'pilotsuite/pilotsuite/web');
const prefix = process.env.PILOTSUITE_TEST_INGRESS === '1' ? '/api/hassio_ingress/disposable-maintenance' : '';
const assets = new Map([
  ['/maintenance', 'maintenance.html'],
  ...['styles.css', 'workspace.css', 'maintenance.css', 'workspace-model.js', 'appearance.js', 'maintenance.js']
    .map(name => ['/assets/' + name, name]),
].map(([url, name]) => [url, fs.readFileSync(path.join(web, name))]));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const A = { zone_id: 'a', name: 'Zone A', revision: 'rev1' };
const B = { zone_id: 'b', name: 'Zone B', revision: 'rev2' };
const reads = status => [['GET', prefix + '/api/v1/maintenance', null, 200], ['GET', prefix + '/api/v1/zones', null, status]];
const inspect = ({zone_id, revision}) => ['POST', prefix + `/api/v1/zones/${zone_id}/helpers/inspect`, {zone_revision: revision}, 200];

async function tabTo(page, control) {
  for (let i = 0; i < 50; i++) {
    if (await control.evaluate(el => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  assert.fail('control not reachable by Tab: ' + await control.getAttribute('id'));
}

async function run() {
  let items, zoneStatus, ledger;
  const unexpected = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const key = url.pathname.startsWith(prefix + '/') ? url.pathname.slice(prefix.length) : null;
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'GET' && assets.has(key)) {
      res.setHeader('Content-Type', key === '/maintenance' ? 'text/html; charset=utf-8' : key.endsWith('.js') ? 'text/javascript' : 'text/css');
      return res.end(assets.get(key));
    }
    if (req.method === 'GET' && (key === '/favicon.ico' || url.pathname === '/favicon.ico')) {
      res.statusCode = 404; return res.end();
    }
    let body = '', payload, status;
    for await (const chunk of req) body += chunk;
    if (!url.search && req.method === 'GET' && key === '/api/v1/maintenance') {
      status = 200; payload = {version: 'synthetic', update: {state: 'current'}, savepoints: []};
    } else if (!url.search && req.method === 'GET' && key === '/api/v1/zones') {
      status = zoneStatus; payload = status === 200 ? {items} : {message: 'Zonenliste nicht verfügbar'};
    } else if (!url.search && req.method === 'POST' && /^\/api\/v1\/zones\/[ab]\/helpers\/inspect$/.test(key || '')) {
      const zone = items.find(row => row.zone_id === key.split('/')[4]);
      status = zone ? 200 : 409;
      payload = zone ? {zone_id: zone.zone_id, revision: zone.revision, items: []} : {message: 'Zone fehlt'};
    } else {
      unexpected.push([req.method, req.url]); status = 404; payload = {message: 'Unexpected fixture request'};
    }
    ledger.push([req.method, req.url, body ? JSON.parse(body) : null, status]);
    res.writeHead(status, {'Content-Type': 'application/json'}).end(JSON.stringify(payload));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser, failures = 0;
  try {
    browser = await chromium.launch({headless: true, ...(process.env.PILOTSUITE_CHROMIUM ? {executablePath: process.env.PILOTSUITE_CHROMIUM} : {})});
    console.log(JSON.stringify({chromium: browser.version(), root, mount: prefix || 'direct', assets: Object.fromEntries([...assets].map(([url, bytes]) => [url, sha256(bytes)]))}));
    const origin = `http://127.0.0.1:${server.address().port}`;
    async function test(name, scenario) {
      items = [A, B]; zoneStatus = 200; ledger = [];
      const page = await browser.newPage({viewport: {width: 390, height: 844}});
      page.setDefaultTimeout(5000);
      const errors = [], servedAssets = new Map();
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === origin) return route.continue();
        unexpected.push(['non-loopback', route.request().method(), url.href]);
        return route.abort();
      });
      page.on('response', response => {
        const url = new URL(response.url());
        if (url.origin === origin && assets.has(url.pathname.slice(prefix.length))) {
          servedAssets.set(url.pathname, response.body());
        }
      });
      const select = page.locator('#helper-zone'), button = page.locator('#helper-inspect');
      const message = page.locator('#helper-message'), refresh = page.locator('#maintenance-refresh');
      const settled = status => page.waitForFunction(status => {
        const msg = document.getElementById('maintenance-message').textContent;
        return !document.getElementById('maintenance-refresh').disabled &&
          msg.includes(status === 200 ? 'Wartungsdaten geladen' : 'Zonenliste nicht verfügbar');
      }, status);
      async function reload(next, status = 200) {
        const offset = ledger.length;
        items = next; zoneStatus = status;
        await refresh.click(); await settled(status);
        assert.deepEqual(ledger.slice(offset), reads(status), 'refresh sends only the two expected GETs');
      }
      async function read(zone, keyboard = false) {
        const offset = ledger.length;
        if (keyboard) { await tabTo(page, button); await page.keyboard.press('Enter'); }
        else await button.click();
        await page.waitForFunction(() => document.getElementById('helper-message').textContent.includes('0 vorhandene Helfer'));
        assert.deepEqual(ledger.slice(offset), [inspect(zone)]);
      }
      try {
        await page.goto(origin + prefix + '/maintenance'); await settled(200);
        for (const [url, bytes] of assets) assert.deepEqual(await servedAssets.get(prefix + url), bytes, url);
        assert.deepEqual(ledger, reads(200));
        await scenario({page, select, button, message, reload, read});
        assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
        console.log(JSON.stringify({name, result: 'PASS', ledger}));
      } catch (error) {
        failures++;
        console.log(JSON.stringify({name, result: 'FAIL', error: error.message, errors, unexpected, ledger}));
        console.error(error);
      } finally { await page.close(); }
    }
    await test('disappeared zone requires explicit keyboard replacement', async ({page, select, button, message, reload, read}) => {
      await select.selectOption('b');
      const changedA = {...A, revision: 'rev3'};
      await reload([changedA]);
      const observed = {value: await select.inputValue(), disabled: await button.isDisabled()};
      if (!observed.disabled) await read(changedA); // Record Stock's erroneous deliberate click, not just the rendered fallback.
      assert.deepEqual(observed, {value: '', disabled: true});
      assert.equal(await message.isVisible(), true);
      assert.match(await message.innerText(), /Zone.*nicht mehr.*wähle eine Zone/i);
      await button.evaluate(el => el.click());
      assert.deepEqual(ledger, [...reads(200), ...reads(200)], 'no implicit or premature helper request');
      await tabTo(page, select);
      // Native type-ahead (the headless macOS picker does not handle popup navigation).
      await page.keyboard.press('z');
      assert.equal(await select.inputValue(), 'a');
      assert.equal(await button.isEnabled(), true);
      assert.equal(await message.innerText(), '');
      assert.deepEqual(ledger, [...reads(200), ...reads(200)], 'choosing alone sends no request');
      await read(changedA, true);
    });
    await test('fresh entry retains usable initial choice', async ({select, read}) => {
      assert.equal(await select.inputValue(), 'a'); await read(A);
    });
    await test('renamed and reordered stable zone uses fresh revision', async ({select, reload, read}) => {
      await select.selectOption('b');
      const renamedB = {...B, name: 'B umbenannt', revision: 'rev4'};
      await reload([renamedB, A]);
      await reload([A, renamedB]); // B remains selected even when it is no longer first.
      assert.equal(await select.inputValue(), 'b');
      assert.equal(await select.locator('option:checked').innerText(), renamedB.name);
      await read(renamedB);
    });
    await test('confirmed empty and failed inventory lock helper controls', async ({select, button, reload, read}) => {
      await select.selectOption('b');
      for (const status of [200, 503]) {
        await reload([], status);
        assert.equal(await select.isDisabled(), true); assert.equal(await select.inputValue(), '');
        assert.equal(await button.isDisabled(), true);
      }
      await reload([A, B]);
      assert.equal(await select.inputValue(), 'b'); await read(B);
    });
    await test('loss survives further refresh, empty and failed inventory', async ({select, button, message, reload}) => {
      await select.selectOption('b');
      await reload([A]);
      await reload([B, A]); // Reappearance is not a new choice.
      assert.equal(await select.inputValue(), ''); assert.equal(await button.isDisabled(), true);
      await reload([]); await reload([], 503);
      await reload([A]);
      assert.equal(await select.inputValue(), ''); assert.equal(await button.isDisabled(), true);
      assert.match(await message.innerText(), /wähle eine Zone/i);
    });
  } finally {
    try { if (browser) await browser.close(); }
    finally { await new Promise(resolve => server.close(resolve)); }
  }
  process.exitCode = failures ? 1 : 0;
}
run().catch(error => { console.error(error); process.exitCode = 1; });
