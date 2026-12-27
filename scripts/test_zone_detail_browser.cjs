// Chromium against the real loopback app, disposable SQLite and synthetic HA.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const path = require('node:path');
const ingress = process.env.PILOTSUITE_ZONE_TEST_INGRESS === '1';
const width = Number(process.env.PILOTSUITE_ZONE_DETAIL_WIDTH ?? (ingress ? 1440 : 390));
const {chromium} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

(async () => {
  const root = path.resolve(__dirname, '..');
  const proc = spawn(process.env.PYTHON || 'python', ['scripts/zone_instance_browser_fixture.py'], {
    cwd: root, env: {...process.env, PILOTSUITE_ZONE_DETAIL_STOCK: '1',
      PYTHONPATH: path.join(root, 'pilotsuite')}, stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = once(proc, 'exit');
  const lines = createInterface({input: proc.stdout})[Symbol.asyncIterator]();
  async function read() {
    let timer;
    try {
      const line = await Promise.race([lines.next(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Fixture timeout')), 15000);
      })]);
      assert.equal(line.done, false, 'fixture exited before responding');
      return JSON.parse(line.value);
    } finally { clearTimeout(timer); }
  }
  const command = async cmd => { proc.stdin.write(JSON.stringify(cmd) + '\n'); return read(); };
  let browser, stopping = false;
  const pending = new Set();
  try {
    const {url} = await read();
    browser = await chromium.launch({executablePath: process.env.PILOTSUITE_CHROMIUM || undefined});
    const page = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'});
    page.setDefaultTimeout(5000);
    const errors = [], writes = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      requests.push(new URL(request.url()).pathname);
      if (request.method() !== 'GET') writes.push([request.method(), request.url()]);
    });
    // Keep interception enabled even after the last one-shot route matches.
    await page.route('**/api/**', route => route.continue());
    const zonePath = 'api/v1/zones';
    const api = (suffix = '') => new URL(zonePath + suffix, url).href;
    await command({action: 'tick', values: {'sensor.demo_lux': '0', 'binary_sensor.demo_presence': 'unavailable',
      'binary_sensor.demo_motion': 'unknown'}});
    await command({action: 'omit_state', entity_id: 'input_boolean.demo_status'});
    const aIds = ['binary_sensor.demo_motion', 'input_boolean.demo_status', 'light.demo', 'sensor.demo_lux'];
    const bIds = ['binary_sensor.demo_presence'];
    async function save(name, ids, extras = []) {
      const result = await page.request.post(api(), {data: {
        definition: {name, area_ids: ['room'], extra_entity_ids: extras, enabled: false, profile: 'observe'},
        structure_only: true, setup: {label_id: null, label_name: `Habitus ${name}`, entity_ids: ids},
      }});
      assert.equal(result.status(), 201, await result.text());
      const zone = await result.json();
      const structure = await page.request.get(api(`/${zone.zone_id}/structure`));
      assert.equal(structure.status(), 200);
      assert.deepEqual(Object.keys((await structure.json()).profile.members).sort(), ids);
      return zone.zone_id;
    }
    const a = await save('Detail A', aIds, ['input_boolean.demo_override']);
    const doc = page.locator('#ps-structure-body'), rows = doc.locator('.ps-structure-member');
    const openMenuIfCollapsed = async () => {
      const toggle = page.getByRole('button', {name: 'Menü öffnen', exact: true});
      if (await toggle.isVisible()) await toggle.click();
    };
    const overview = async () => {
      await openMenuIfCollapsed();
      if (ingress) {
        const settingsBranch=page.locator('.ps-sidebar-settings');
        if(!await settingsBranch.evaluate(details=>details.open))await settingsBranch.locator('summary').press('Enter');
        await settingsBranch.getByRole('link',{name:'PilotSuite & Verbindung',exact:true}).click();
        await page.getByRole('link',{name:'Gespeicherte PilotSuite-Profile',exact:true}).click();
      } else {
        await page.getByRole('link',{name:'Habituszonen',exact:true}).click();
      }
      await page.locator('#ps-zone-grid').waitFor();
    };
    const opener = name => page.locator('#ps-zone-grid article').filter({has: page.getByRole('heading', {name, exact: true})})
      .getByRole('button', {name: 'Zone öffnen', exact: true});
    const open = name => opener(name).click();
    const member = id => rows.filter({hasText: id});
    const contains = (locator, text) => locator.filter({hasText: text}).waitFor();
    const membersAre = async ids => assert.deepEqual((await rows.locator('code').allTextContents()).sort(), ids);
    async function stored(id) {
      const response = await page.request.get(api(`/${id}/structure`));
      assert.equal(response.status(), 200);
      return response.json();
    }
    const editorMember = id => page.locator('.zone-member').filter({hasText: `${id} ·`});
    const checkbox = id => editorMember(id).locator(':scope > label').first().getByRole('checkbox');
    const saveButton = page.getByRole('button', {name: 'Zone speichern', exact: true});
    const candidates = async () => {
      const response = page.waitForResponse(r => r.url().endsWith('/zone-candidates'));
      await page.locator('#zone-candidates-import').click();
      // The visible candidate row, not just the request, is checked below.
      assert.equal((await response).status(), 200);
      await page.waitForFunction(() => !zoneLabelBusy);
    };
    const haWrites = snapshot => ['helper_creates', 'label_creates', 'output_calls', 'metadata_calls'].map(key => snapshot[key]);
    async function hold(url, status = 200, upstream = url) {
      let captured, release;
      const capture = new Promise(resolve => { captured = resolve; });
      const gate = new Promise(resolve => { release = resolve; });
      pending.add(release);
      await page.route(url, async route => {
        try {
          const response = await route.fetch({url: upstream});
          captured(response.status());
          await gate;
          if (!stopping) await route.fulfill({response});
        } catch (error) {
          if (!stopping) errors.push(error.message);
        }
      }, {times: 1});
      const received = async () => {
        let timer;
        try {
          assert.equal(await Promise.race([capture, new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`No request for ${url}`)), 5000);
          })]), status);
        } finally { clearTimeout(timer); }
      };
      return {received, deliver: async () => {
        const observed = page.waitForResponse(url);
        pending.delete(release); release();
        const response = await observed;
        assert.equal(response.status(), status);
        assert.equal(await response.finished(), null);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      }};
    }
    // Canonical App Ingress no longer initializes the retired App-system
    // profile/editor route. This proxy deliberately provides no owning HA
    // frame or human session; it must not become an alternative authority.
    // The full legacy saved-local-profile exercise below remains unchanged
    // for the standalone App (both widths). Actual direct-owner positive
    // editor and control journeys use the separate stock HA fixtures.
    if (ingress) {
      const b = await save('Detail B', bIds);
      const base = new URL(url).pathname;
      const seeded = await command({action: 'ingress_ledger'});
      for (const id of [a, b]) {
        assert.ok(seeded.some(entry => JSON.stringify(entry) === JSON.stringify(['GET', base + zonePath + `/${id}/structure`, 200])));
      }
      assert.equal(seeded.filter(entry => JSON.stringify(entry) === JSON.stringify(['POST', base + zonePath, 201])).length, 2);
      const storedBefore = await command({action: 'sqlite_digest'});
      assert.ok(storedBefore['selections.sqlite3']);
      const before = await command({action: 'snapshot'});
      const settings = new URL(url); settings.hash = 'ps-config';
      await page.goto(settings.href);
      const title = page.locator('#ps-view-title'), editor = page.locator('#ps-native-workspace');
      const direct = page.getByRole('link', {name:'Geräte und Labels verwalten',exact:true});
      const retry = editor.getByRole('button', {name:'Bestehende HA-Sitzung erneut prüfen',exact:true});
      const legacyLink = page.getByRole('link', {name:'Gespeicherte PilotSuite-Profile',exact:true,includeHidden:true});
      const unchanged = async () => {
        assert.equal(await legacyLink.count(), 0);
        assert.equal(await page.locator('#zone-editor').isVisible(), false);
        assert.equal(await page.locator('#ps-zone-grid article').count(), 0);
        for (const name of ['Detail A','Detail B']) assert.equal(await page.getByRole('heading', {name,exact:true,includeHidden:true}).count(), 0);
        assert.equal(await page.evaluate(() => selectionZone === '' && !selectionBusy && structureData === null && zoneDefinitions.length === 0), true);
        assert.equal(await page.getByRole('button', {name:'Mit Home Assistant verbinden',exact:true,includeHidden:true}).count(), 0);
      };
      const settingsVisible = async () => {
        await direct.waitFor();
        assert.equal(new URL(page.url()).hash, '#ps-config');
        assert.equal(await title.innerText(), 'Einstellungen');
        assert.equal(await direct.getAttribute('href'), '#ps-native-editor');
        assert.equal(await editor.isVisible(), false);
        await unchanged();
      };
      const denied = async () => {
        await retry.waitFor();
        assert.equal(new URL(page.url()).hash, '#ps-native-editor');
        assert.equal(await editor.isVisible(), true);
        assert.equal(await editor.getByRole('status').innerText(), 'Die bestehende Home-Assistant-Sitzung oder der aktuelle Zonenbestand konnte nicht bestätigt werden. Es wird keine zweite Anmeldung geöffnet.');
        assert.deepEqual(await editor.getByRole('button').allTextContents(), ['Bestehende HA-Sitzung erneut prüfen']);
        assert.deepEqual(await editor.getByRole('link').allTextContents(), ['PilotSuite & Verbindung']);
        await unchanged();
      };
      await settingsVisible();
      await direct.click(); await denied();
      await retry.click(); await denied();
      await page.goBack(); await settingsVisible();
      await page.goForward(); await denied();
      await editor.getByRole('link', {name:'PilotSuite & Verbindung',exact:true}).click(); await settingsVisible();
      const after = await command({action:'snapshot'});
      assert.deepEqual(haWrites(after), haWrites(before));
      assert.equal(after.history_reads, before.history_reads);
      assert.equal(after.automation_reads, before.automation_reads);
      assert.deepEqual(await command({action:'sqlite_digest'}), storedBefore);
      assert.deepEqual(errors, []); assert.deepEqual(writes, []);
      assert.equal(page.context().pages().length, 1, 'no second login or App window');
      assert.ok(requests.length && requests.every(path => path.startsWith(base)), `escaped ingress: ${requests}`);
      assert.deepEqual(requests.filter(path => path.startsWith(base + 'api/')), [], 'implicit App-system request');
      const ledger = (await command({action:'ingress_ledger'})).slice(seeded.length);
      assert.ok(ledger.length && ledger.every(([method, path, status]) => method === 'GET' && path.startsWith(base) && !path.startsWith(base + 'api/') && status === 200), 'only passive same-Ingress assets');
      console.log(`ok (${width}px synthetic ownerless Ingress) - existing stored profiles not exposed; direct editor neutral, retry/Back/Forward safe; no App-system requests, writes, second login or changed data`);
      return;
    }
    const settingsUrl=new URL(url);settingsUrl.hash='ps-config';
    await page.goto(settingsUrl.href);
    await page.locator('#ps-main-navigation').waitFor({state: 'attached'});
    await openMenuIfCollapsed();
    assert.equal(await page.getByRole('link', {name:'Belege und Wissen',exact:true}).count(),0);
    const closeMenu = page.locator('#ps-sidebar .ps-menu-close');
    if (await closeMenu.isVisible()) await closeMenu.click();
    await page.waitForFunction(() => selectionZone && !selectionBusy && structureData);
    const post = relative => ['POST', new URL(`api/v1/${relative}`, url).href];
    assert.deepEqual(writes, []);
    const nativeBefore = haWrites(await command({action: 'snapshot'}));
    await page.locator('#zone-new').click();
    await page.waitForFunction(() => zoneFormOpen && !zoneLabelBusy && !document.getElementById('zone-form').hidden);
    await page.locator('#zone-name').fill('Detail B');
    await page.locator('#zone-label-name').fill('Habitus Detail B');
    await page.locator('#zone-areas input[value="room"]').check();
    await page.locator('#zone-extras').selectOption('input_boolean.demo_override');
    await page.locator('#zone-label-new').click();
    await candidates();
    for (const id of [...aIds, 'input_boolean.demo_override']) await checkbox(id).uncheck();
    await checkbox(bIds[0]).check();
    await candidates();
    assert.equal(await checkbox('light.demo').isChecked(), false, 'candidate reimport restored an explicit exclusion');
    await editorMember(bIds[0]).locator('summary').click();
    await editorMember(bIds[0]).getByRole('checkbox', {name: 'Habitus Status', exact: true}).check();
    const savedB = page.waitForResponse(r => r.url() === api() && r.request().method() === 'POST');
    await saveButton.click();
    const creation = await savedB;
    assert.equal(creation.status(), 201, await creation.text());
    const created = await creation.json(), b = created.zone_id;
    await page.waitForFunction(() => !zoneSaving && !zoneFormOpen);
    assert.deepEqual(created.area_ids, ['room']);
    assert.deepEqual(creation.request().postDataJSON().definition.extra_entity_ids, ['input_boolean.demo_override']);
    assert.deepEqual(created.extra_entity_ids.toSorted(), [...bIds, 'input_boolean.demo_override']);
    assert.equal(created.enabled, false);
    const storedB = await stored(b);
    assert.deepEqual(Object.keys(storedB.profile.members), bIds);
    assert.ok(storedB.profile.members[bIds[0]].roles.includes('Habitus Status'));
    assert.deepEqual(writes.splice(0), [post('refresh'), post('refresh'), post('zone-candidates'), post('refresh'), post('zone-candidates'), post('zones')]);
    assert.deepEqual(haWrites(await command({action: 'snapshot'})), nativeBefore);
    const navigationSnapshot = await command({action: 'sqlite_digest'});
    assert.ok(navigationSnapshot['selections.sqlite3']);
    const navigationStart = ingress ? (await command({action: 'ingress_ledger'})).length : 0;
    await overview();
    // Reach the opener with real Tab, then activate the focused element.
    for (let i = 0; i < 80 && !await opener('Detail A').evaluate(button => button === document.activeElement); i++) {
      await page.keyboard.press('Tab');
    }
    assert.equal(await opener('Detail A').evaluate(button => button === document.activeElement && button.matches(':focus-visible')), true);
    assert.equal(await opener('Detail A').evaluate(button => {
      const {x, y, width, height} = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }), true, 'keyboard focus must not be obscured');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#ps-view-title').evaluate(title => title === document.activeElement), true);
    await contains(member('sensor.demo_lux'), '0 lx');
    await contains(member('light.demo'), 'off');
    await contains(member('binary_sensor.demo_motion'), 'Unbekannt (von HA gemeldet)');
    await contains(member('input_boolean.demo_status'), 'Kein Zustand gemeldet');
    const storedA = await stored(a);
    await membersAre(Object.keys(storedA.profile.members).sort());
    await contains(doc, 'Quelle der Zuordnung: gespeicherte Mitglieder aus dem Zonen-Editor.');
    await contains(doc, 'Demo Wohnbereich');
    assert.doesNotMatch(await doc.innerText(), /input_boolean\.demo_override/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    assert.deepEqual(await command({action: 'sqlite_digest'}), navigationSnapshot);
    if (process.env.PILOTSUITE_ZONE_DETAIL_SCREENSHOT) {
      await doc.screenshot({path: process.env.PILOTSUITE_ZONE_DETAIL_SCREENSHOT});
    }

    const disclosure = label => doc.locator('summary').filter({hasText: label});
    const guide = disclosure('Bereiche, Tags und Rollen verstehen');
    const terms = disclosure('Lichtwerte und Nullziel verstehen');
    await terms.focus();
    await page.keyboard.press('Enter');
    await guide.focus();
    await page.keyboard.press('Enter');
    const readingPosition = () => guide.evaluate(el => {
      const {x, y, width, height} = el.getBoundingClientRect();
      return {open: el.parentElement.open, focused: el === document.activeElement,
        active: document.activeElement.tagName, top: y,
        visible: el.contains(document.elementFromPoint(x + width / 2, y + height / 2))};
    });
    const initial = await readingPosition();
    assert.ok(initial.open && initial.focused && initial.visible, JSON.stringify(initial));
    const passiveStart = ingress ? (await command({action: 'ingress_ledger'})).length : 0;
    await page.evaluate(() => load({background: true}));
    const stable = await readingPosition();
    await command({action: 'ha_source', online: false});
    await page.evaluate(() => load({background: true}));
    await contains(doc, 'Aktuelle HA-Zustände nicht bestätigt');
    await contains(member('sensor.demo_lux'), 'Zustand nicht bestätigt');
    await membersAre(aIds);
    assert.doesNotMatch(await doc.innerText(), /0 lx|Aus \(off\)/);
    const loss = await readingPosition();
    await command({action: 'ha_source', online: true});
    await command({action: 'tick', values: {'sensor.demo_lux': '15'}});
    await page.evaluate(() => load({background: true}));
    await contains(member('sensor.demo_lux'), '15 lx');
    await membersAre(aIds);
    const recovered = await readingPosition();
    const termsStillOpen = await terms.evaluate(el => el.parentElement.open);
    const passiveLedger = ingress ? (await command({action: 'ingress_ledger'})).slice(passiveStart) : [];
    console.log(JSON.stringify({width, ingress, chromium: browser.version(), initial, stable, loss, recovered,
      termsStillOpen, passiveLedger, writes}));
    assert.deepEqual(writes, []);
    for (const [phase, actual] of Object.entries({stable, loss, recovered})) {
      assert.ok(actual.open && actual.focused && actual.visible, `HA-04 ${phase}: ${JSON.stringify(actual)}`);
      assert.ok(Math.abs(actual.top - initial.top) <= 2, `HA-04 ${phase}: reading position ${initial.top} → ${actual.top}`);
    }
    assert.equal(termsStillOpen, true, 'the second disclosure stays open too');
    if (ingress) {
      assert.ok(passiveLedger.every(([method, , status]) => method === 'GET' && status === 200));
      const base = new URL(url).pathname;
      for (const [endpoint, count] of [['status', 3], [`zones/${a}/structure`, 3], [`zones/${a}`, 2]]) {
        assert.equal(passiveLedger.filter(([, path]) => path === `${base}api/v1/${endpoint}`).length, count, endpoint);
      }
    }
    await page.keyboard.press('Enter');
    assert.equal(await guide.evaluate(el => el.parentElement.open), false, 'Enter still acts on the focused disclosure');
    await page.keyboard.press('Enter');
    await page.getByRole('tab', {name: 'Detail B', exact: true}).click();
    await contains(member(bIds[0]), 'Nicht verfügbar');
    assert.equal(await guide.evaluate(el => el.parentElement.open), false, 'new zone must not inherit open disclosures');
    assert.equal(await guide.evaluate(el => el === document.activeElement), false, 'new zone must not inherit detail focus');
    await command({action: 'tick', values: {'sensor.demo_lux': '0'}});
    // Fixture source changes may persist observations; compare navigation from the new fixture checkpoint.
    const navigationAfterFixture = await command({action: 'sqlite_digest'});

    await overview();
    const oldDetail = await hold(api(`/${a}`));
    await open('Detail A');
    await oldDetail.received();
    await page.getByRole('tab', {name: 'Detail B', exact: true}).click();
    await contains(member(bIds[0]), 'Nicht verfügbar');
    await membersAre(bIds);
    await contains(member(bIds[0]), storedB.profile.members[bIds[0]].roles.join(' · '));
    await oldDetail.deliver();
    await membersAre(bIds);
    assert.doesNotMatch(await doc.innerText(), /0 lx/);
    await page.getByRole('tab', {name: 'Detail A', exact: true}).click();
    await contains(member('sensor.demo_lux'), '0 lx');
    await membersAre(aIds);

    const oldStructureUrl = api(`/${a}/structure`);
    const oldStructure = await hold(oldStructureUrl);
    await page.evaluate(() => { window.__oldZoneRefresh = load({background: true}); });
    await oldStructure.received();
    const newStructureUrl = api(`/${b}/structure`);
    const newStructure = await hold(newStructureUrl);
    await page.getByRole('tab', {name: 'Detail B', exact: true}).click();
    await newStructure.received();
    await contains(doc, 'Zonenstruktur wird geladen');
    await membersAre([]);
    assert.equal(await page.locator('#active-zone-name').innerText(), 'Detail B');
    await newStructure.deliver();
    await contains(member(bIds[0]), 'Nicht verfügbar');
    await oldStructure.deliver();
    await page.evaluate(() => window.__oldZoneRefresh);
    await membersAre(bIds);
    assert.deepEqual(await command({action: 'sqlite_digest'}), navigationAfterFixture);
    assert.deepEqual(writes, []);
    if (ingress) assert.ok((await command({action: 'ingress_ledger'})).slice(navigationStart).every(([method]) => method === 'GET'));
    const verify = page.getByRole('button', {name: 'Mit Home Assistant prüfen'});
    const verifyUrl = `${newStructureUrl}?verify=1`;
    await command({action: 'ha_source', online: false});
    const verifyFailure = await hold(verifyUrl, 503);
    await verify.click();
    await verifyFailure.received();
    // Explicit verification locks the workspace; a passive read does not.
    await page.getByRole('tab', {name: 'Detail A', exact: true}).click();
    await membersAre(bIds);
    await verifyFailure.deliver();
    await contains(doc, 'HA-Prüfung nicht bestätigt');
    await contains(member(bIds[0]), 'Zustand nicht bestätigt');
    await membersAre(bIds);
    await command({action: 'ha_source', online: true});
    await page.getByRole('tab', {name: 'Detail A', exact: true}).click();
    await contains(member('sensor.demo_lux'), '0 lx');
    assert.doesNotMatch(await page.locator('main').innerText(), /HA-Strukturprüfung nicht bestätigt/);

    // Let B's genuine not-found response arrive only after A is active.
    const lateB = await hold(api(`/${b}`), 404, api('/nicht-vorhanden'));
    await page.getByRole('tab', {name: 'Detail B', exact: true}).click();
    await lateB.received();
    await page.getByRole('tab', {name: 'Detail A', exact: true}).click();
    await contains(member('sensor.demo_lux'), '0 lx');
    await lateB.deliver();
    await membersAre(aIds);
    assert.doesNotMatch(await doc.innerText(), /Habituszone nicht gefunden|Detail B/);

    // Contrast a fresh registry conflict with a still-valid-looking cached state.
    const verifyA = `${oldStructureUrl}?verify=1`;
    await page.route(url => url.href === verifyA, async route => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      const structure = await response.json();
      const light = structure.verification.members.find(row => row.saved_entity_id === 'light.demo');
      Object.assign(light, {status: 'identity_unresolved', resolved_entity_id: null, issues: ['identity_unresolved']});
      await route.fulfill({response, json: structure});
    }, {times: 1});
    await page.getByRole('button', {name: 'Mit Home Assistant prüfen'}).click();
    await contains(member('light.demo'), 'Identität fehlt oder ist mehrdeutig');
    await contains(member('light.demo'), 'Zustand nicht bestätigt');
    await contains(member('sensor.demo_lux'), '0 lx');
    await membersAre(aIds);

    await command({action: 'ha_source', online: false});
    await page.evaluate(() => load({background: true}));
    await contains(doc, 'Aktuelle HA-Zustände nicht bestätigt');
    await membersAre(aIds);
    assert.doesNotMatch(await doc.innerText(), /0 lx/);
    await command({action: 'ha_source', online: true});
    await command({action: 'tick', values: {'sensor.demo_lux': '15'}});
    await page.evaluate(() => load({background: true}));
    await contains(member('sensor.demo_lux'), '15 lx');

    for (const [variant, expected] of [['disabled', 'Entität deaktiviert'],
      ['missing', 'Identität fehlt oder ist mehrdeutig'], ['replaced', 'Identität fehlt oder ist mehrdeutig']]) {
      await command({action: 'ha_link_identity', variant});
      // The old-ID state still looks healthy in the fixture, but lacks the saved binding.
      await overview(); await open('Detail A');
      await contains(member('light.demo'), expected);
      await contains(member('light.demo'), 'Zustand nicht bestätigt');
      assert.doesNotMatch(await member('light.demo').innerText(), /Aus \(off\)/);
      await contains(member('sensor.demo_lux'), '15 lx');
      await membersAre(aIds);
    }
    await command({action: 'ha_link_identity', variant: 'normal'});

    await overview();
    await page.route(api(`/${a}`), async route => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      const detail = await response.json();
      await route.fulfill({response, json: {...detail, revision: detail.revision + 1}});
    }, {times: 1});
    await open('Detail A');
    await contains(doc, 'HA-Zustände für diesen Zonenstand nicht bestätigt');
    await membersAre(aIds);
    assert.doesNotMatch(await doc.innerText(), /15 lx|Aus \(off\)/);

    await overview(); await open('Demo ohne Quellen');
    await contains(doc, 'Struktur noch nicht eingerichtet');
    await membersAre([]);

    await overview();
    await page.route(api(`/${b}`), async route => {
      const response = await route.fetch({url: api('/nicht-vorhanden')});
      await route.fulfill({response});
    }, {times: 1});
    await open('Detail B');
    await contains(doc, 'Habituszone nicht gefunden');
    await membersAre([]);
    assert.equal(await guide.count(), 0, 'not found must remove the document disclosures');
    assert.equal(await page.locator('#ps-structure-export').isDisabled(), true);
    await page.waitForFunction(() => !selectionBusy);
    await page.getByRole('link', {name: 'Zur Zonenübersicht', exact: true}).click();
    await page.locator('#ps-zone-grid').waitFor();
    assert.deepEqual(writes, []);
    assert.deepEqual(haWrites(await command({action: 'snapshot'})), nativeBefore);

    await open('Detail B'); await contains(member(bIds[0]), 'Nicht verfügbar');
    const edit = () => page.getByRole('button', {name: 'Struktur bearbeiten', exact: true}).click();
    await edit(); await checkbox(bIds[0]).uncheck();
    await page.getByRole('button', {name: 'Abbrechen', exact: true}).click();
    assert.deepEqual(await stored(b), storedB, 'cancel must not change the stored profile or its revision');

    // An independent editor updates the revision while the browser draft is open.
    await edit(); await checkbox(bIds[0]).uncheck();
    const patchUrl = api(`/${b}`);
    const concurrent = await page.request.patch(patchUrl, {data: {
      revision: storedB.revision, definition: {name: 'Detail B – parallel geändert', area_ids: ['room'],
        extra_entity_ids: created.extra_entity_ids, enabled: false, profile: created.profile},
    }});
    assert.equal(concurrent.status(), 200, await concurrent.text());
    const currentB = await stored(b);
    assert.ok(currentB.revision > storedB.revision);
    assert.deepEqual(currentB.profile, storedB.profile);
    const patchResponse = () => page.waitForResponse(r => r.url() === patchUrl && r.request().method() === 'PATCH');
    const rejectedEdit = patchResponse();
    await saveButton.click();
    assert.equal((await rejectedEdit).status(), 409);
    await contains(page.locator('#zone-message'), 'Entwurf bleibt erhalten');
    assert.equal(await checkbox(bIds[0]).isChecked(), false);
    assert.deepEqual(await stored(b), currentB);
    await page.getByRole('button', {name: 'Abbrechen', exact: true}).click();

    await edit(); assert.equal(await checkbox(bIds[0]).isChecked(), true);
    await checkbox(bIds[0]).uncheck();
    await page.locator('#zone-name').fill('Detail B');
    const savedEdit = patchResponse();
    await saveButton.click();
    const edited = await savedEdit;
    assert.equal(edited.status(), 200, await edited.text());
    await page.waitForFunction(() => !zoneSaving && !zoneFormOpen);
    assert.equal(edited.request().postDataJSON().revision, currentB.revision);
    const empty = await stored(b);
    assert.ok(empty.revision > currentB.revision);
    assert.deepEqual(empty.profile.members, {});
    assert.deepEqual(await stored(a), storedA);
    await overview(); await open('Detail B');
    await contains(doc, 'Keine Mitglieder zugeordnet');
    await contains(doc, 'Mitglieder: 0');
    await contains(doc, 'Demo Wohnbereich');
    await membersAre([]);
    assert.deepEqual(writes, [post('refresh'), post('refresh'), ['PATCH', patchUrl], post('refresh'), ['PATCH', patchUrl]]);
    assert.deepEqual(haWrites(await command({action: 'snapshot'})), nativeBefore);
    if (ingress) {
      const base = new URL(url).pathname;
      assert.ok(requests.every(path => path.startsWith(base)), `escaped ingress: ${requests}`);
      const ledger = await command({action: 'ingress_ledger'});
      for (const [method, suffix, status] of [['POST', '', 201], ['PATCH', `/${b}`, 200],
        ['PATCH', `/${b}`, 409], ['GET', `/${b}/structure`, 503], ['GET', '/nicht-vorhanden', 404]]) {
        assert.ok(ledger.some(entry => JSON.stringify(entry) === JSON.stringify([method, base + zonePath + suffix, status])),
          `missing ingress receipt: ${method} ${suffix} ${status}`);
      }
    }
    assert.deepEqual(errors, []);
    console.log(`ok (${width}px ${ingress ? 'synthetic Ingress' : 'direct'}) - editor create/cancel/409/edit; exact saved members and cached 0/off/unavailable/unknown/no report; zone switches, revision mismatch, verify-503, source recovery, empty/legacy/unknown ID; read-only detail navigation`);
  } finally {
    stopping = true;
    for (const release of pending) release();
    try { await browser?.close(); } finally { proc.stdin.end(); await exited; }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
