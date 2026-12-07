// Chromium drives the shipped chat HTML/CSS/JS over loopback HTTP; only API replies are fixtures.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { test } = require('node:test');
const { chromium } = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

const root = path.resolve(__dirname, '..');
const web = path.join(root, 'pilotsuite/pilotsuite/web');
const launchBrowser = () => chromium.launch({executablePath: process.env.PILOTSUITE_CHROMIUM || undefined});
const prefix = '/api/hassio_ingress/disposable-styx/';
const settingsPath = prefix + 'api/v1/chat/settings';
const chatPath = prefix + 'api/v1/chat';
const catalog = {
  primary: null, fallback: null, revision: 'fixture-0', default_local_model: 'installed:1',
  providers: {
    ollama_local: {status: 'ready', models: ['installed:1']},
    openai: {status: 'ready', models: ['cloud-fixture']},
    ollama_cloud: {status: 'not_configured', models: []},
  },
  recommendations: [{model: 'suggested:2', reason: 'Nur eine Empfehlung.'}],
};

async function run() {
  const requests = [];
  const save = {primary: null, fallback: null};
  let revision = 0;
  let failRead = false;
  let loseWriteResponse = false;
  let assistConflict = false;
  let assistOnly = false;
  const content = {};
  for (const file of ['chat.html', 'brain-camera.html', 'chat.js', 'chat.css', 'styles.css']) {
    content[file] = await readFile(path.join(web, file), 'utf8');
  }
  const html = content['chat.html'].replace('<body class="house-chat">', '<body class="house-chat" data-chat-product="true">')
    .replace('class="panel brain-panel" id="brain-map"', 'class="panel brain-panel" id="brain-map" hidden')
    .replace('  <script defer src="assets/brain-scene.js"></script>\n', '')
    .replace('id="chat-model-picker"', 'id="chat-model-picker" hidden')
    .replace('id="chat-model" required', 'id="chat-model"')
    .replace('      <!-- brain-camera -->\n', content['brain-camera.html']);
  const server = createServer(async (req, res) => {
    const respond = (status, type, body) => res.writeHead(status, {'Content-Type': type}).end(body);
    const json = (body, status = 200) => respond(status, 'application/json', JSON.stringify(body));
    if (req.url === prefix + 'chat') return respond(200, 'text/html', html);
    const asset = req.url?.slice((prefix + 'assets/').length);
    if (req.url?.startsWith(prefix + 'assets/') && ['chat.js', 'chat.css', 'styles.css'].includes(asset)) {
      return respond(200, asset.endsWith('.js') ? 'text/javascript' : 'text/css', content[asset]);
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : null;
    requests.push({method: req.method, url: req.url, body, marker: req.headers['x-pilotsuite-chat']});
    if (req.url === prefix + 'api/v1/chat/models') return json({local: ['installed:1'], cloud: [], archive_scopes: []});
    if ([settingsPath, chatPath].includes(req.url) && req.headers['x-pilotsuite-chat'] !== '1') {
      return json({error: 'Anfrage nicht erlaubt.'}, 403);
    }
    if (req.url === settingsPath) {
      if (req.method === 'PUT') {
        if (assistConflict && body.settings_revision !== (save.revision ?? catalog.revision)) {
          return json({error: 'Einstellungen wurden geändert.'}, 409);
        }
        assistConflict = false;
        Object.assign(save, body, {revision: `fixture-${++revision}`});
        if (loseWriteResponse) return json({error: 'Bestätigung verloren.'}, 503);
      } else if (failRead) return json({error: 'Sicherer Lesefehler.'}, 503);
      const providers = assistOnly ? {...catalog.providers, openai: {
        status: 'ready', models: ['cloud-fixture'], app_models: [], assist_models: ['cloud-fixture'],
      }} : catalog.providers;
      return json({...catalog, ...save, providers, assist_text: assistConflict ? 'legacy_conflict' : 'off'});
    }
    if (req.url === chatPath) {
      if (save.primary && body.settings_revision !== save.revision) return json({error: 'Einstellungen wurden geändert.'}, 409);
      const actual = !save.primary ? {provider: 'ollama_local', model: 'installed:1'}
        : body.cloud_consent && save.fallback ? save.fallback : save.primary;
      return json({answer: 'Synthetische Antwort.', model: actual.model,
        mode: actual.provider === 'ollama_local' ? 'local' : 'cloud', provider: actual.provider,
        fallback_reason: actual === save.fallback ? 'provider_unavailable' : null});
    }
    return json({}, 404);
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({viewport: {width: 390, height: 844}});
    page.setDefaultTimeout(2500);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    const shown = (text, options) => page.getByText(text, options).waitFor({state: 'visible'});
    await page.goto(`http://127.0.0.1:${server.address().port}${prefix}chat`);
    assert.equal(await page.locator('body').getAttribute('data-chat-product'), 'true');
    const entry = page.getByRole('link', {name: 'Styx-Einstellungen'});
    assert.equal(await entry.count(), 1, 'Chat must link to the native Styx settings view');
    await shown('Lokaler Standard: installed:1 · ändern in den Styx-Einstellungen.');
    assert.equal(await page.getByRole('combobox', {name: 'Modell', exact: true}).count(), 0);
    // Reach and activate the actual link using the keyboard.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').textContent(), 'Styx-Einstellungen');
    await page.keyboard.press('Enter');
    await page.getByRole('heading', {name: 'Styx-Einstellungen'}).waitFor();
    assert.equal(await page.locator(':focus').textContent(), 'Styx-Einstellungen');
    const primary = page.getByRole('group', {name: 'Primär'});
    const fallback = page.getByRole('group', {name: 'Fallback'});
    const primaryProvider = primary.getByRole('combobox', {name: 'Anbieter', exact: true});
    const fallbackProvider = fallback.getByRole('combobox', {name: 'Anbieter', exact: true});
    await primaryProvider.waitFor();
    assert.equal(await fallbackProvider.inputValue(), '');
    await shown('OpenAI · Eingerichtet · Antwort noch nicht geprüft', {exact: true});
    await shown('Ollama Cloud · Nicht konfiguriert', {exact: true});
    await shown('suggested:2 – Nur eine Empfehlung.');
    await primaryProvider.selectOption('ollama_local');
    const primaryModel = primary.getByRole('combobox', {name: 'Modell', exact: true});
    assert.deepEqual(await primaryModel.locator('option').evaluateAll(options => options.map(o => o.value)), ['', 'installed:1']);
    await primaryModel.selectOption('installed:1');
    await page.getByRole('button', {name: 'Einstellungen speichern'}).click();
    await shown('Einstellungen gespeichert.', {exact: true});
    assert.deepEqual(requests.filter(x => x.method === 'PUT'), [
      {method: 'PUT', url: settingsPath, body: {primary: {provider: 'ollama_local', model: 'installed:1'}, fallback: null}, marker: '1'},
    ]);
    await page.getByRole('link', {name: 'Zurück zum Chat'}).click();
    await shown('Konfiguriert: Ollama (lokal) · installed:1 · Fallback: keiner');
    assert.equal(await page.getByRole('combobox', {name: 'Modell', exact: true}).count(), 0);
    const send = page.getByRole('button', {name: 'Senden', exact: true});
    const prompt = page.getByRole('textbox', {name: 'Deine Nachricht'});
    const sendTurn = () => Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === chatPath && response.request().method() === 'POST'),
      send.click(),
    ]);
    const turn = async text => { await prompt.fill(text); await sendTurn(); };
    const post = () => requests.filter(x => x.method === 'POST' && x.url === chatPath).at(-1);
    const chatPosts = () => requests.filter(x => x.method === 'POST' && x.url === chatPath).length;
    const expectTurn = (content, consent, pin) => assert.deepEqual(post(), {
      method: 'POST', url: chatPath, marker: '1',
      body: {messages: [{role: 'user', content}], cloud_consent: consent, settings_revision: pin},
    });
    await turn('Lokal ohne Fallback');
    expectTurn('Lokal ohne Fallback', false, 'fixture-1');
    await shown('Verwendet: Ollama (lokal) · installed:1');

    const saveButton = page.getByRole('button', {name: 'Einstellungen speichern'});
    const back = page.getByRole('link', {name: 'Zurück zum Chat'});
    const open = async () => { await entry.click(); await shown('Einstellungen geladen.', {exact: true}); };
    const fallbackModel = fallback.getByRole('combobox', {name: 'Modell', exact: true});
    const checkbox = page.getByRole('checkbox', {name: /diese Nachricht/i});
    await open();
    await fallbackProvider.selectOption('openai');
    await fallbackModel.selectOption('cloud-fixture');
    await saveButton.click();
    await shown('Einstellungen gespeichert.', {exact: true});
    await back.click();
    await shown('Konfiguriert: Ollama (lokal) · installed:1 · Fallback: OpenAI · cloud-fixture');
    assert.equal(await checkbox.isChecked(), false);
    await turn('Lokal ohne Freigabe');
    expectTurn('Lokal ohne Freigabe', false, 'fixture-2');
    await shown('Verwendet: Ollama (lokal) · installed:1');
    await checkbox.check();
    await turn('Freigegebener Fallback');
    expectTurn('Freigegebener Fallback', true, 'fixture-2');
    await shown('Verwendet: OpenAI · cloud-fixture');
    await shown('Fallback verwendet: Primäranbieter nicht verfügbar.');
    assert.equal(await checkbox.isChecked(), false);

    await open();
    await fallbackProvider.selectOption('');
    await primaryProvider.selectOption('openai');
    await primaryModel.selectOption('cloud-fixture');
    await saveButton.click();
    await shown('Einstellungen gespeichert.', {exact: true});
    await back.click();
    await checkbox.waitFor();
    await prompt.fill('Online mit Freigabe');
    assert.equal(await send.isDisabled(), true);
    await checkbox.check();
    await sendTurn();
    expectTurn('Online mit Freigabe', true, 'fixture-3');
    await shown('Verwendet: OpenAI · cloud-fixture');
    assert.equal(await checkbox.isChecked(), false);
    assert.equal(await send.isDisabled(), true);

    // Another browser changes the saved pair after this browser grants consent.
    await checkbox.check();
    save.revision = `fixture-${++revision}`;
    save.primary = {provider: 'ollama_local', model: 'installed:1'};
    const beforeConflict = chatPosts();
    await turn('Mit veralteter Freigabe');
    expectTurn('Mit veralteter Freigabe', true, 'fixture-3');
    await page.getByRole('region', {name: 'PilotSuite-Dialog'}).getByText('Einstellungen wurden geändert.').waitFor();
    assert.equal(await checkbox.count(), 0);
    assert.equal(await page.locator('#styx-configured').textContent(), '');
    assert.equal(await send.isDisabled(), true);
    await open();
    assert.equal(await primaryProvider.inputValue(), 'ollama_local');
    assert.equal(chatPosts(), beforeConflict + 1, 'Conflict recovery must not resend a message');

    const retry = page.getByRole('button', {name: 'Einstellungen neu laden'});
    await back.click();
    failRead = true;
    await entry.click();
    await shown('Sicherer Lesefehler.');
    await retry.waitFor();
    assert.equal(await primaryProvider.count(), 0);
    assert.equal(await page.locator('#styx-configured').textContent(), '');
    await back.click();
    assert.equal(await send.isDisabled(), true);
    await entry.click();
    await retry.waitFor();
    failRead = false;
    await retry.click();
    await shown('Einstellungen geladen.', {exact: true});
    assert.equal(await primaryProvider.inputValue(), 'ollama_local');

    loseWriteResponse = true;
    await primaryProvider.selectOption('openai');
    await primaryModel.selectOption('cloud-fixture');
    await saveButton.click();
    await shown('Bestätigung verloren.');
    assert.equal(await primaryProvider.count(), 0);
    assert.equal(await page.locator('#styx-configured').textContent(), '');
    assert.equal(await page.locator(':focus').textContent(), 'Einstellungen neu laden');
    const writes = requests.filter(x => x.method === 'PUT').length;
    loseWriteResponse = false;
    await page.keyboard.press('Enter');
    await shown('Einstellungen geladen.', {exact: true});
    assert.equal(await primaryProvider.inputValue(), 'openai');
    assert.equal(requests.filter(x => x.method === 'PUT').length, writes, 'Recovery must only read after an unconfirmed save');
    await back.click();
    await checkbox.waitFor();
    await checkbox.check();
    await open();
    await back.click();
    await checkbox.waitFor();
    assert.equal(await checkbox.isChecked(), false, 'Reloading the rendered pair must revoke per-turn consent');
    assert.equal(await send.isDisabled(), true);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    await open();
    await page.setViewportSize({width:320, height:844});
    const overflow = await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
      return [...document.querySelectorAll('body *')].filter(el => el.getBoundingClientRect().right > innerWidth)
        .map(el => `${el.localName}#${el.id}.${el.className}`);
    });
    assert.deepEqual(overflow, [], `Settings must reflow at 320px with 200% root text: ${overflow.join(', ')}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await primaryProvider.selectOption('');
    await saveButton.click();
    await shown('Einstellungen gespeichert.', {exact: true});
    await back.click();
    const chat = page.getByRole('region', {name:'PilotSuite-Dialog'});
    await shown('Lokaler Standard: installed:1 · ändern in den Styx-Einstellungen.');
    assert.equal(await chat.getByRole('combobox', {name:'Modell', exact:true}).count(), 0);
    await turn('Standardauswahl lokal');
    assert.deepEqual(post().body, {default_local_model:'installed:1', cloud_consent:false,
      settings_revision:save.revision, messages:[{role:'user', content:'Standardauswahl lokal'}]});
    await shown('Verwendet: Ollama (lokal) · installed:1');

    assistConflict = true;
    assistOnly = true;
    await entry.click();
    await shown(/Alte Assist-Modellwerte weichen ab/);
    await shown('OpenAI · Nur für HA Assist freigegeben · Antwort noch nicht geprüft', {exact: true});
    const conflictRevision = save.revision;
    await primaryProvider.selectOption('openai');
    await primaryModel.selectOption('cloud-fixture');
    await fallbackProvider.selectOption('ollama_local');
    await fallbackModel.selectOption('installed:1');
    await saveButton.click();
    await shown('Einstellungen gespeichert.', {exact: true});
    assert.deepEqual(requests.filter(x => x.method === 'PUT').at(-1).body, {
      primary: {provider: 'openai', model: 'cloud-fixture'},
      fallback: {provider: 'ollama_local', model: 'installed:1'}, settings_revision: conflictRevision,
    });
    await back.click();
    await shown('Das Primärmodell ist nicht für den App-Chat freigegeben.');
    assert.equal(await checkbox.count(), 0);
    assert.equal(await send.isDisabled(), true);
    const beforeBlockedSend = chatPosts();
    await prompt.fill('App-Turn ohne Freigabe');
    await prompt.press('Enter');
    assert.equal(chatPosts(), beforeBlockedSend);
    await open();
    assert.equal(await primaryModel.inputValue(), 'cloud-fixture');
    assert.equal(await fallbackModel.inputValue(), 'installed:1');

    assert.ok(requests.filter(x => x.url === settingsPath && x.method === 'GET').every(x => x.marker === '1'));
    assert.deepEqual(errors, []);
    console.log('PASS settings, configured versus actual routing, per-turn consent, revision conflict and failed read/write recovery');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}
// Run the canonical App with a disposable data directory and synthetic upstream.
async function runReal() {
  const data = await mkdtemp(path.join(tmpdir(), 'styx-app-'));
  const fixture = spawn(process.env.PYTHON || 'python3', ['-B', path.join(__dirname, 'styx_settings_real_app_fixture.py'), data], {
    cwd: root, env: {PATH: process.env.PATH, HOME: data, TMPDIR: data, PYTHONPATH: path.join(root, 'pilotsuite')},
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const closed = once(fixture, 'close');
  const lines = createInterface({input: fixture.stdout});
  let deadline, browser;
  try {
    const url = await Promise.race([
      once(lines, 'line').then(([line]) => line),
      closed.then(([code, signal]) => { throw new Error(`App fixture exited before startup (${code ?? signal})`); }),
      new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('App fixture startup timed out')), 10000); }),
    ]);
    assert.match(url, /^http:\/\/127\.0\.0\.1:[0-9]+\/chat$/);
    const origin = new URL(url).origin;
    browser = await launchBrowser();
    const page = await browser.newPage({viewport: {width: 390, height: 844}});
    page.setDefaultTimeout(4500);
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    const shown = (text, exact = false) => page.getByText(text, {exact}).waitFor();
    const entry = page.getByRole('link', {name:'Styx-Einstellungen'});
    const fallback = page.getByRole('group', {name:'Fallback'});
    const primary = page.getByRole('group', {name:'Primär'});
    const select = (group, name) => group.getByRole('combobox', {name, exact:true});
    await page.goto(origin);
    await page.locator('a[href="chat"]').click();
    assert.equal(page.url(), url);
    assert.equal(await page.locator('body').getAttribute('data-chat-product'), 'true');
    await page.getByRole('combobox', {name:'Modell', exact:true}).waitFor();
    await entry.click();
    await shown('Einstellungen geladen.', true);
    assert.equal(await select(fallback, 'Anbieter').inputValue(), '');
    await shown('OpenAI · Nicht konfiguriert', true);
    for (const [group, model] of [[primary, 'qwen3:0.6b'], [fallback, 'qwen2.5:1.5b']]) {
      await select(group, 'Anbieter').selectOption('ollama_local');
      await select(group, 'Modell').selectOption(model);
    }
    await page.getByRole('button', {name:'Einstellungen speichern'}).click();
    await shown('Einstellungen gespeichert.', true);
    const persisted = await page.request.get(origin + '/api/v1/chat/settings', {headers:{'X-PilotSuite-Chat':'1'}});
    assert.equal(persisted.status(), 200);
    const saved = await persisted.json();
    assert.deepEqual([saved.primary, saved.fallback], [
      {provider:'ollama_local', model:'qwen3:0.6b'}, {provider:'ollama_local', model:'qwen2.5:1.5b'},
    ]);
    assert.ok(saved.revision);
    await page.getByRole('link', {name:'Zurück zum Chat'}).click();
    await shown('Konfiguriert: Ollama (lokal) · qwen3:0.6b · Fallback: Ollama (lokal) · qwen2.5:1.5b');
    const submit = async (content, expectedStatus = 200) => {
      await page.getByRole('textbox', {name:'Deine Nachricht'}).fill(content);
      const [response] = await Promise.all([
        page.waitForResponse(item => item.url() === origin + '/api/v1/chat' && item.request().method() === 'POST'),
        page.getByRole('button', {name:'Senden'}).click(),
      ]);
      assert.equal(response.status(), expectedStatus);
      assert.deepEqual(response.request().postDataJSON(), {messages:[{role:'user', content}],
        cloud_consent:false, settings_revision:saved.revision});
      return response.json();
    };
    assert.equal((await submit('Test der Primärroute')).model, 'qwen3:0.6b');
    await shown('Verwendet: Ollama (lokal) · qwen3:0.6b');
    await writeFile(path.join(data, 'fail-primary'), '');
    const fallbackResult = await submit('Test der Fallbackroute');
    assert.equal(fallbackResult.model, 'qwen2.5:1.5b');
    assert.equal(fallbackResult.fallback_reason, 'provider_unavailable');
    await shown('Verwendet: Ollama (lokal) · qwen2.5:1.5b');
    await shown('Fallback verwendet: Primäranbieter nicht verfügbar.');

    // Change the real saved pair without refreshing the original browser document.
    const update = await page.request.put(origin + '/api/v1/chat/settings', {
      headers:{'X-PilotSuite-Chat':'1'}, data:{primary:saved.fallback, fallback:null},
    });
    assert.equal(update.status(), 200);
    assert.notEqual((await update.json()).revision, saved.revision);
    assert.equal((await submit('Test der veralteten Route', 409)).code, 'preferences_changed');
    await page.getByRole('region', {name:'PilotSuite-Dialog'}).getByText(/Styx-Einstellungen wurden geändert/).waitFor();
    assert.equal(await page.getByRole('button', {name:'Senden'}).isDisabled(), true);
    assert.equal(await page.locator('#styx-configured').textContent(), '');
    const ledger = (await readFile(path.join(data, 'requests.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(ledger, ['qwen3:0.6b', 'qwen3:0.6b', 'qwen2.5:1.5b'].map(model => ({model, path:'/api/chat'})));
    assert.deepEqual(errors, []);
    console.log('PASS real canonical App, persisted settings, loopback Ollama failover, actual model and revision conflict without inference');
  } finally {
    clearTimeout(deadline);
    lines.close();
    await browser?.close();
    fixture.kill();
    await closed.catch(() => {});
    await rm(data, {recursive:true, force:true});
  }
}

const realOnly = process.argv.includes('--real-app');
if (!realOnly) test('Shipped Styx settings in Chromium over prefixed HTTP', run);
if (realOnly || process.env.PILOTSUITE_STYX_REAL_APP === '1') {
  test('Canonical App in Chromium with loopback model and revision conflict', runReal);
}
