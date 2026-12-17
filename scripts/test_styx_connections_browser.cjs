// Chromium exercises shipped assets using dummy credentials; --real-app adds canonical backend coverage.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { access, mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { test } = require('node:test');
const { chromium } = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

const root = path.resolve(__dirname, '..');
const web = path.join(root, 'pilotsuite/pilotsuite/web');
const prefix = '/api/hassio_ingress/disposable-styx/';
const connections = prefix + 'api/v1/chat/connections';
const preferences = prefix + 'api/v1/chat/settings';
const dummy = 'fixture-only-not-a-real-key-42';
const initialRoute = {provider: 'ollama_local', model: 'installed:1'};
const fallback = {provider: 'openai', model: 'fixture-openai'};
const linkURL = 'https://platform.openai.com/settings/organization/api-keys';

async function run(check, {insecure = false} = {}) {
  const files = ['chat.html', 'brain-camera.html', 'chat.js', 'chat.css', 'styles.css'];
  const content = Object.fromEntries(await Promise.all(files.map(async file =>
    [file, await readFile(path.join(web, file), 'utf8')])));
  const html = content['chat.html'].replace('<body class="house-chat">', '<body class="house-chat" data-chat-product="true">')
    .replace('class="panel brain-panel" id="brain-map"', 'class="panel brain-panel" id="brain-map" hidden')
    .replace('  <script defer src="assets/brain-scene.js"></script>\n', '')
    // Match canonical chat_api.py rendering, as in test_styx_settings_browser.cjs.
    .replace('id="chat-model-picker"', 'id="chat-model-picker" hidden')
    .replaceAll('<label>Anbieter<select', '<label hidden>Anbieter<select')
    .replace('      <!-- brain-camera -->\n', content['brain-camera.html']);
  const state = {status: 'not_configured', models: [], openai: 'owner_managed', revision: 0, removable: false};
  const ledger = [];
  const server = createServer(async (req, res) => {
    const respond = (status, type, body) => res.writeHead(status, {'Content-Type': type, 'Cache-Control': 'no-store'}).end(body);
    const json = (body, status = 200) => respond(status, 'application/json', JSON.stringify(body));
    const {url, method} = req;
    if (url === prefix + 'chat') return respond(200, 'text/html', html);
    if (url === prefix + 'away') return respond(200, 'text/html', '<title>Fixture exit</title>');
    const asset = url?.slice((prefix + 'assets/').length);
    if (url?.startsWith(prefix + 'assets/') && ['chat.js', 'chat.css', 'styles.css'].includes(asset)) {
      return respond(200, asset.endsWith('.js') ? 'text/javascript' : 'text/css', content[asset]);
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    ledger.push({url, method, raw, marker: req.headers['x-pilotsuite-chat'], origin: req.headers.origin,
      cache: req.headers['cache-control']});
    if (url === connections) {
      if (method === 'GET' && state.failRead) return json({error: dummy}, 503);
      if (method !== 'GET' && state.beforeWrite) await state.beforeWrite;
      if (method !== 'GET' && state.rejectWrite) return json({error: dummy}, 400);
      if (method === 'PUT') Object.assign(state, {status: 'saved', removable: true,
        models: JSON.parse(raw).models, revision: state.revision + 1});
      if (method === 'DELETE') {
        if (state.status !== 'owner_managed') Object.assign(state, {status: 'not_configured', models: []});
        Object.assign(state, {removable: false, revision: state.revision + 1});
      }
      if (method !== 'GET') {
        state.failRead = state.failReadAfterWrite;
        state.failPreferences = state.failPreferencesAfterWrite;
      }
      if (method !== 'GET' && state.syncUnconfirmed) {
        return json({code:'credentials_commit_uncertain', error:dummy}, 503);
      }
      if (method !== 'GET' && state.loseWriteResponse) return json({error: dummy}, 503);
      return json({ollama_cloud: {status: state.status, models: state.models, removable: state.removable},
        openai: {status: state.openai}});
    }
    if (url === preferences) {
      if (state.failPreferences) return json({error: dummy}, 503);
      return json({primary: state.holdPrimary ? null : initialRoute, fallback: state.holdPrimary ? null : fallback,
        withheld:{primary:Boolean(state.holdPrimary),fallback:Boolean(state.holdPrimary)},
        revision: `fixture-${state.revision}`, recommendations: [], providers: {
        ollama_local: {status: 'ready', models: [initialRoute.model]},
        openai: {status: 'ready', models: [fallback.model]},
        ollama_cloud: {status: state.models.length ? 'ready' : 'not_configured', models: state.models},
      }});
    }
    return json({}, 404);
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  let browser;
  try {
    const host = insecure ? 'styx-test.invalid' : '127.0.0.1';
    const origin = `http://${host}:${server.address().port}`;
    browser = await chromium.launch({executablePath: process.env.PILOTSUITE_CHROMIUM || undefined,
      args: insecure ? ['--host-resolver-rules=MAP styx-test.invalid 127.0.0.1', '--no-proxy-server'] : []});
    const context = await browser.newContext({viewport: {width: 390, height: 844}});
    // Never open the external dashboard from this test.
    const outbound = [];
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      outbound.push(route.request().url());
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(2500);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    const entry = page.getByRole('link', {name: 'Styx-Einstellungen'});
    const back = page.getByRole('link', {name: 'Zurück zum Chat'});
    const shown = (text, exact = true) => page.getByText(text, {exact}).waitFor();
    const open = async () => { await entry.click(); await shown('Einstellungen geladen.'); };
    const key = page.locator('#styx-ollama-cloud-key');
    const models = page.locator('#styx-ollama-cloud-models');
    const save = page.locator('#styx-ollama-cloud-save');
    const remove = page.locator('#styx-ollama-cloud-remove');
    const retry = page.locator('#styx-connections-retry');
    const connStatus = text => page.locator('#styx-connections-status').getByText(text, {exact: true}).waitFor();
    const writes = () => ledger.filter(x => x.url === connections && x.method !== 'GET');
    const verifyRedaction = async () => {
      assert.equal(await key.inputValue(), '');
      assert.ok(!(await page.locator('body').innerText()).includes(dummy));
      assert.ok(!(await page.content()).includes(dummy));
      assert.ok(!(await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), document.cookie]))).includes(dummy));
      assert.ok(ledger.every(x => !x.url.includes(dummy) && (x.method === 'PUT' && x.url === connections || !x.raw.includes(dummy))));
    };
    await page.goto(origin + prefix + 'chat');
    await check({origin, page, state, ledger, entry, back, shown, open, key, models, save, remove, retry, connStatus, writes, verifyRedaction});
    assert.deepEqual(errors, []);
    assert.deepEqual(outbound, []);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}

test('Styx settings provide masked Ollama credentials and an external-only OpenAI entry', () => run(async ({page, open, key, models, save, remove, ledger}) => {
  await open();
  await key.waitFor();
  assert.equal(await key.getAttribute('type'), 'password');
  assert.equal(await key.getAttribute('autocomplete'), 'new-password');
  assert.equal(await key.getAttribute('maxlength'), '512');
  assert.equal(await key.inputValue(), '');
  await models.waitFor();
  await save.waitFor();
  assert.equal(await remove.isVisible(), false);
  const link = page.getByRole('link', {name: 'Mit OpenAI verbinden', exact: true});
  assert.equal(await link.getAttribute('href'), linkURL);
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.deepEqual((await link.getAttribute('rel')).split(/\s+/).sort(), ['noopener', 'noreferrer']);
  assert.equal(ledger.filter(x => x.url === connections && x.method === 'GET').length, 1);
  await page.setViewportSize({width: 320, height: 844});
  const overflow = await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
    return [...document.querySelectorAll('#styx-settings *')].filter(el => el.getBoundingClientRect().right > innerWidth)
      .map(el => `${el.localName}#${el.id}`);
  });
  assert.deepEqual(overflow, []);
}));

test('Saving, replacing and removing sends only the permitted payload and reloads both views', () => run(async ({
  origin, page, state, ledger, open, back, key, models, save, remove, connStatus, writes, verifyRedaction,
}) => {
  await page.locator('#cloud-consent').check();
  await open();
  await connStatus('Verbindungsstatus geladen.');
  assert.equal(await save.textContent(), 'Schlüssel speichern');
  await key.fill(dummy);
  await models.fill('Example.Cloud:V2, namespace/model-Exact');
  let release;
  state.beforeWrite = new Promise(resolve => { release = resolve; });
  try {
    await key.focus();
    await page.keyboard.press('Enter');
    await connStatus('Änderung wird gespeichert …');
    assert.equal(await key.inputValue(), '', 'The key must clear before the response arrives');
    assert.equal(await page.locator('#cloud-consent').isChecked(), false);
    await page.keyboard.press('Enter');
  } finally {
    release();
    state.beforeWrite = null;
  }
  await connStatus('Schlüssel gespeichert. Verbindungsstatus neu geladen.');
  await verifyRedaction();
  assert.equal(await save.textContent(), 'Schlüssel ersetzen');
  await remove.waitFor();
  assert.equal(await models.inputValue(), 'Example.Cloud:V2, namespace/model-Exact');
  const firstWrite = writes()[0];
  assert.equal(writes().length, 1, 'Enter during the pending write must not duplicate it');
  assert.equal(firstWrite.origin, origin);
  assert.equal(firstWrite.marker, '1');
  assert.deepEqual(JSON.parse(firstWrite.raw), {key: dummy, models: ['Example.Cloud:V2', 'namespace/model-Exact']});
  const readback = () => ledger.slice(ledger.indexOf(writes().at(-1)) + 1)
    .filter(x => x.method === 'GET').map(x => x.url).sort();
  assert.deepEqual(readback(), [connections, preferences].sort());

  await key.fill(dummy + '-replacement');
  await models.fill('New:Exact');
  await save.click();
  await connStatus('Schlüssel gespeichert. Verbindungsstatus neu geladen.');
  assert.equal(await models.inputValue(), 'New:Exact');
  assert.deepEqual(JSON.parse(writes()[1].raw), {key: dummy + '-replacement', models: ['New:Exact']});
  assert.deepEqual(readback(), [connections, preferences].sort());
  await verifyRedaction();

  await key.fill(dummy);
  await remove.click();
  await connStatus('Schlüssel entfernt. Verbindungsstatus neu geladen.');
  assert.equal(writes().length, 3);
  assert.deepEqual({method: writes()[2].method, raw: writes()[2].raw, marker: writes()[2].marker},
    {method: 'DELETE', raw: '', marker: '1'});
  assert.deepEqual(readback(), [connections, preferences].sort());
  assert.equal(await remove.isVisible(), false);
  await verifyRedaction();
  assert.equal(await page.locator('#styx-primary-model').inputValue(), initialRoute.model);
  assert.equal(await page.locator('#styx-fallback-model').inputValue(), fallback.model);
  await back.click();
  await page.locator('#cloud-consent').waitFor();
  assert.equal(await page.locator('#cloud-consent').isChecked(), false);
  assert.ok(ledger.filter(x => x.url === connections).every(x => x.cache === 'no-cache'));
}));

test('Validation and navigation clear the key; owner-managed and unavailable stores are not editable', () => run(async ({
  origin, page, state, open, back, key, models, save, remove, retry, connStatus, writes, verifyRedaction,
}) => {
  await open();
  await connStatus('Verbindungsstatus geladen.');
  await key.fill(dummy);
  await models.fill(Array.from({length: 25}, (_, i) => `exact:${i}`).join(','));
  await save.click();
  await connStatus('Bitte 1 bis 24 exakte Modell-IDs eingeben, jeweils durch ein Komma getrennt.');
  await verifyRedaction();
  assert.equal(writes().length, 0);

  await key.fill(dummy);
  await back.click();
  await page.getByRole('region', {name: 'PilotSuite-Dialog'}).waitFor();
  await verifyRedaction();
  Object.assign(state, {status: 'owner_managed', models: ['Owner/Exact:V1'], openai: 'not_configured'});
  await open();
  await connStatus('Verbindungsstatus geladen.');
  assert.equal(await key.isVisible(), false);
  assert.equal(await remove.isVisible(), false);
  assert.equal(await page.locator('#styx-ollama-cloud-listed').textContent(), 'Freigegebene Modell-IDs: Owner/Exact:V1');
  assert.equal(await page.locator('#styx-openai-status').textContent(), 'Nicht auf dem Server eingerichtet.');
  await back.click();
  Object.assign(state, {status: 'storage_unavailable', models: []});
  await open();
  await page.locator('#styx-ollama-cloud-status').getByText('Schlüsselspeicher nicht verfügbar.').waitFor();
  assert.equal(await key.isVisible(), false);
  assert.equal(await remove.isVisible(), false);
  state.status = 'not_configured';
  await retry.click();
  await connStatus('Verbindungsstatus geladen.');
  // Keep the harness document alive to observe its real same-origin child's pagehide synchronously.
  await page.goto(origin + prefix + 'away');
  await page.evaluate(url => {
    const frame = document.createElement('iframe');
    frame.id = 'fixture-child';
    frame.src = url;
    document.body.append(frame);
  }, origin + prefix + 'chat#styx-settings');
  const childKey = page.frameLocator('#fixture-child').locator('#styx-ollama-cloud-key');
  await childKey.fill(dummy);
  await childKey.evaluate(field => {
    addEventListener('pagehide', () => { parent.fixturePagehide = field.value ? 'retained' : 'cleared'; }, {once: true});
  });
  await page.locator('#fixture-child').evaluate((frame, url) => { frame.src = url; }, origin + prefix + 'away');
  await page.frameLocator('#fixture-child').locator('title').waitFor({state: 'attached'});
  await page.waitForFunction(() => window.fixturePagehide !== undefined);
  assert.equal(await page.evaluate(() => window.fixturePagehide), 'cleared');
  assert.equal(writes().length, 0);
}));

test('Refusal, uncertain write, and independent readback failure have distinct recovery', () => run(async ({
  page, state, open, key, models, save, remove, retry, connStatus, writes, verifyRedaction,
}) => {
  state.failRead = true;
  await open();
  await connStatus('Verbindungsstatus nicht verfügbar. Bitte neu laden.');
  assert.equal(await key.isVisible(), false);
  state.failRead = false;
  await retry.click();
  await connStatus('Verbindungsstatus geladen.');

  state.rejectWrite = true;
  await models.fill('Fixture/Allowed:1');
  await key.fill(dummy);
  await save.click();
  await connStatus('Änderung abgelehnt. Bitte Schlüssel und Modell-IDs prüfen. Verbindungsstatus neu geladen.');
  await verifyRedaction();
  assert.equal(await remove.isVisible(), false);

  Object.assign(state, {rejectWrite: false, loseWriteResponse: true, failReadAfterWrite: true});
  await models.fill('Fixture/Allowed:1');
  await key.fill(dummy);
  await save.click();
  await connStatus('Änderung nicht bestätigt. Verbindungsstatus nicht verfügbar. Bitte neu laden.');
  await verifyRedaction();
  assert.equal(await remove.isVisible(), false);
  assert.equal(await page.locator(':focus').getAttribute('id'), 'styx-connections-retry');
  state.failRead = false;
  await page.keyboard.press('Enter');
  await connStatus('Verbindungsstatus geladen.');
  await remove.waitFor();
  assert.equal(await models.inputValue(), 'Fixture/Allowed:1');
  assert.equal(writes().length, 2, 'Read recovery must not repeat the uncertain write');

  Object.assign(state, {loseWriteResponse: false, failReadAfterWrite: false, failPreferencesAfterWrite: true});
  await remove.click();
  await connStatus('Schlüssel entfernt. Verbindungsstatus neu geladen. Styx-Einstellungen konnten nicht neu geladen werden.');
  await verifyRedaction();
  assert.equal(await page.locator('#styx-settings-retry').isVisible(), true);
  assert.equal(await remove.isVisible(), false);
}));

test('A visible credential change with an uncertain disk commit is not repeated or called durable', () => run(async ({
  state, open, key, models, save, remove, connStatus, writes, verifyRedaction,
}) => {
  await open();
  await connStatus('Verbindungsstatus geladen.');
  Object.assign(state, {syncUnconfirmed:true});
  await models.fill('fixture-model:1');
  await key.fill(dummy);
  await save.click();
  await connStatus('Änderung sichtbar, nach Neustart nicht bestätigt. Verbindungsstatus neu geladen.');
  await remove.waitFor();
  assert.deepEqual(writes().map(call => call.method), ['PUT']);
  await verifyRedaction();
  await remove.click();
  await connStatus('Änderung sichtbar, nach Neustart nicht bestätigt. Verbindungsstatus neu geladen.');
  assert.equal(await remove.isVisible(), false);
  assert.deepEqual(writes().map(call => call.method), ['PUT','DELETE']);
  await verifyRedaction();
}));

test('A withheld saved primary is not displayed as local selection or sent', () => run(async ({
  page, state, open, back, ledger,
}) => {
  state.holdPrimary = true;
  await open();
  await back.click();
  await page.locator('#styx-configured').getByText(/Gespeichertes Primärmodell nicht verfügbar/).waitFor();
  assert.equal(await page.locator('#chat-model-picker').isVisible(), false);
  assert.equal(await page.locator('#chat-send').isDisabled(), true);
  assert.equal(ledger.filter(call => call.method === 'POST').length, 0);
  state.holdPrimary = false;
  await open();
  await back.click();
  await page.locator('#styx-configured').getByText(/Konfiguriert:/).waitFor();
  assert.equal(await page.locator('#chat-send').isDisabled(), false);
}));

test('Owner-managed and corrupt states permit removing only the App-managed key when marked removable', () => run(async ({
  page, state, open, back, key, save, remove, connStatus, writes, verifyRedaction,
}) => {
  Object.assign(state, {status: 'owner_managed', models: ['Owner/Exact:V1'], removable: true});
  await open();
  await connStatus('Verbindungsstatus geladen.');
  assert.equal(await key.isVisible(), false);
  assert.equal(await save.isVisible(), false);
  assert.equal(await page.locator('#styx-ollama-cloud-listed').textContent(), 'Freigegebene Modell-IDs: Owner/Exact:V1');
  await remove.click();
  await connStatus('Schlüssel entfernt. Verbindungsstatus neu geladen.');
  assert.equal(await remove.isVisible(), false);
  assert.equal(await key.isVisible(), false);
  assert.match(await page.locator('#styx-ollama-cloud-status').textContent(), /Auf dem Server verwaltet/);
  assert.equal(await page.locator('#styx-ollama-cloud-listed').textContent(), 'Freigegebene Modell-IDs: Owner/Exact:V1');

  await back.click();
  Object.assign(state, {status: 'storage_unavailable', models: [], removable: true});
  await open();
  await connStatus('Verbindungsstatus geladen.');
  assert.equal(await key.isVisible(), false);
  assert.equal(await save.isVisible(), false);
  await page.evaluate(value => {
    document.getElementById('styx-ollama-cloud-key').value = value;
    document.getElementById('styx-ollama-cloud-models').value = 'Fixture/NotAllowedYet:1';
    document.getElementById('styx-ollama-cloud-form').requestSubmit();
  }, dummy);
  assert.equal(writes().length, 1, 'Corrupt storage permits deletion, not a replacement PUT');
  await remove.click();
  await connStatus('Schlüssel entfernt. Verbindungsstatus neu geladen.');
  await key.waitFor();
  assert.equal(await save.textContent(), 'Schlüssel speichern');
  assert.equal(await remove.isVisible(), false);
  assert.deepEqual(writes().map(({method, raw}) => ({method, raw})), [{method: 'DELETE', raw: ''}, {method: 'DELETE', raw: ''}]);
  await verifyRedaction();
}));

test('Insecure HTTP exposes status and the portal but cannot send credential changes', () => run(async ({
  page, state, open, key, save, remove, connStatus, writes,
}) => {
  Object.assign(state, {status: 'saved', models: ['Fixture/Allowed:1'], removable: true});
  assert.equal(await page.evaluate(() => window.isSecureContext), false);
  await open();
  await connStatus('Verbindungsstatus geladen.');
  await page.getByText('Zum Speichern oder Entfernen eines Schlüssels ist HTTPS erforderlich.').waitFor();
  assert.match(await page.locator('#styx-ollama-cloud-status').textContent(), /Schlüssel gespeichert/);
  assert.equal(await page.getByRole('link', {name: 'Mit OpenAI verbinden'}).getAttribute('href'), linkURL);
  assert.equal(await save.isVisible(), false);
  assert.equal(await remove.isVisible(), false);
  await page.evaluate(key => {
    document.getElementById('styx-ollama-cloud-key').value = key;
    document.getElementById('styx-ollama-cloud-models').value = 'Fixture/Allowed:1';
    document.getElementById('styx-ollama-cloud-form').requestSubmit();
    document.getElementById('styx-ollama-cloud-remove').click();
  }, dummy);
  assert.equal(await key.inputValue(), '');
  assert.equal(writes().length, 0);
}, {insecure: true}));

if (process.argv.includes('--real-app') || process.env.PILOTSUITE_STYX_REAL_APP === '1') {
  test('Canonical App persists Chromium credential changes without inference or editing provider pairs', async () => {
    const data = await mkdtemp(path.join(tmpdir(), 'styx-connections-app-'));
    const app = spawn(process.env.PYTHON || 'python3', ['-B', path.join(__dirname, 'styx_settings_real_app_fixture.py'), data], {
      cwd: root, env: {PATH: process.env.PATH, HOME: data, TMPDIR: data, PYTHONPATH: path.join(root, 'pilotsuite')},
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const closed = once(app, 'close');
    const lines = createInterface({input: app.stdout});
    let deadline, browser;
    try {
      const url = await Promise.race([
        once(lines, 'line').then(([line]) => line),
        closed.then(([code, signal]) => { throw new Error(`App fixture exited before startup (${code ?? signal})`); }),
        new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('App fixture startup timed out')), 10000); }),
      ]);
      assert.match(url, /^http:\/\/127\.0\.0\.1:[0-9]+\/chat$/);
      const {origin} = new URL(url);
      const endpoint = origin + '/api/v1/chat/connections';
      browser = await chromium.launch({executablePath: process.env.PILOTSUITE_CHROMIUM || undefined});
      const page = await browser.newPage({viewport: {width: 390, height: 844}});
      page.setDefaultTimeout(4500);
      const pageErrors = [], attemptedOutsideFixture = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      await page.route('**/*', route => {
        const url = route.request().url();
        if (new URL(url).origin === origin) return route.continue();
        attemptedOutsideFixture.push(url);
        return route.abort();
      });
      const read = async url => {
        const response = await page.request.get(url, {headers: {'X-PilotSuite-Chat': '1'}});
        assert.equal(response.status(), 200);
        assert.match(response.headers()['cache-control'], /\bno-store\b/);
        const body = await response.text();
        assert.ok(!body.includes(dummy));
        return JSON.parse(body);
      };
      const published = () => read(endpoint);
      const pairs = () => read(origin + '/api/v1/chat/settings');
      const key = page.locator('#styx-ollama-cloud-key');
      const models = page.locator('#styx-ollama-cloud-models');
      const save = page.locator('#styx-ollama-cloud-save');
      const remove = page.locator('#styx-ollama-cloud-remove');
      const waitStatus = text => page.locator('#styx-connections-status').getByText(text, {exact: true}).waitFor();
      const open = async () => {
        await page.locator('#styx-settings-link').click();
        await waitStatus('Verbindungsstatus geladen.');
      };
      const submit = async (method, activate, expectedBody) => {
        const [response] = await Promise.all([
          page.waitForResponse(item => item.url() === endpoint && item.request().method() === method), activate(),
        ]);
        assert.equal(response.status(), 200);
        assert.match(response.headers()['cache-control'], /\bno-store\b/);
        assert.equal(response.request().headers()['x-pilotsuite-chat'], '1');
        assert.deepEqual(response.request().postDataJSON(), expectedBody);
        assert.ok(!(await response.text()).includes(dummy));
        assert.equal(await key.inputValue(), '');
      };
      await page.goto(url);
      assert.equal(await page.evaluate(() => window.isSecureContext), true);
      await open();
      assert.deepEqual(await published(), {ollama_cloud: {status: 'not_configured', models: [], removable: false},
        openai: {status: 'not_configured'}});
      assert.equal(await page.locator('#styx-openai-connect').getAttribute('href'), linkURL);
      const firstModels = ['Fixture/Cloud:First', 'Fixture/Cloud:Second'];
      await models.fill(firstModels.join(', '));
      await key.fill(dummy);
      await submit('PUT', () => save.click(), {key: dummy, models: firstModels});
      await waitStatus('Schlüssel gespeichert. Verbindungsstatus neu geladen.');
      assert.deepEqual((await published()).ollama_cloud, {status: 'saved', models: firstModels, removable: true});

      const primary = {provider: 'ollama_local', model: 'qwen3:0.6b'};
      const savedFallback = {provider: 'ollama_cloud', model: firstModels[0]};
      for (const [part, selection] of Object.entries({primary, fallback: savedFallback})) {
        await page.locator(`#styx-${part}-provider`).selectOption(selection.provider);
        await page.locator(`#styx-${part}-model`).selectOption(selection.model);
      }
      await page.locator('#styx-settings-save').click();
      await page.getByText('Einstellungen gespeichert.', {exact: true}).waitFor();
      const before = await pairs();
      assert.deepEqual([before.primary, before.fallback], [primary, savedFallback]);
      assert.deepEqual(before.withheld, {primary:false, fallback:false});
      const savedPreferenceFile = path.join(data, 'styx-chat-preferences.json');
      const savedPreferenceBytes = await readFile(savedPreferenceFile);

      const secondModels = ['Fixture/Cloud:Replacement'];
      const secondKey = dummy + '-replacement';
      await models.fill(secondModels.join(', '));
      await key.fill(secondKey);
      await submit('PUT', () => save.click(), {key: secondKey, models: secondModels});
      await waitStatus('Schlüssel gespeichert. Verbindungsstatus neu geladen.');
      assert.deepEqual((await published()).ollama_cloud, {status: 'saved', models: secondModels, removable: true});
      const replaced = await pairs();
      assert.notEqual(replaced.revision, before.revision);
      assert.deepEqual([replaced.primary, replaced.fallback], [primary, null]);
      assert.deepEqual(replaced.withheld, {primary:false, fallback:true});
      assert.deepEqual(await readFile(savedPreferenceFile), savedPreferenceBytes);
      await page.getByRole('link', {name: 'Zurück zum Chat'}).click();
      await open();
      assert.equal(await models.inputValue(), secondModels[0]);
      await submit('DELETE', () => remove.click(), null);
      await waitStatus('Schlüssel entfernt. Verbindungsstatus neu geladen.');
      assert.deepEqual((await published()).ollama_cloud, {status: 'not_configured', models: [], removable: false});
      const removed = await pairs();
      assert.notEqual(removed.revision, replaced.revision);
      assert.deepEqual([removed.primary, removed.fallback], [primary, null]);
      assert.deepEqual(removed.withheld, {primary:false, fallback:true});
      assert.deepEqual(await readFile(savedPreferenceFile), savedPreferenceBytes);
      assert.equal(await remove.isVisible(), false);

      // Seed only a malformed artifact in the disposable App's already-protected store.
      const corruptFile = path.join(data, 'styx-provider-secrets', 'ollama-cloud.json');
      await writeFile(corruptFile, '{ deliberately malformed', {flag: 'wx', mode: 0o600});
      await page.getByRole('link', {name: 'Zurück zum Chat'}).click();
      await open();
      assert.deepEqual((await published()).ollama_cloud, {status: 'storage_unavailable', models: [], removable: true});
      assert.equal(await key.isVisible(), false);
      assert.equal(await save.isVisible(), false);
      await submit('DELETE', () => remove.click(), null);
      await waitStatus('Schlüssel entfernt. Verbindungsstatus neu geladen.');
      assert.deepEqual((await published()).ollama_cloud, {status: 'not_configured', models: [], removable: false});
      await assert.rejects(access(corruptFile), {code: 'ENOENT'});
      await key.waitFor();
      assert.ok(!(await page.content()).includes(dummy));
      assert.deepEqual(pageErrors, []);
      assert.deepEqual(attemptedOutsideFixture, []);
      await assert.rejects(access(path.join(data, 'requests.jsonl')), {code: 'ENOENT'});
    } finally {
      clearTimeout(deadline);
      lines.close();
      await browser?.close();
      app.kill();
      await closed.catch(() => {});
      await rm(data, {recursive: true, force: true});
    }
  });
}
