// Chromium → canonical workspace → real HTTP → disposable SQLite. Only HA reads are synthetic.
const assert = require('node:assert/strict');
const {spawn, execFileSync} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {chromium} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');
const root = path.resolve(__dirname, '..');

async function start(dir, resume, replacement = false) {
  const child = spawn(process.env.PYTHON || 'python3', [path.join(__dirname, 'zone_workspace_browser_fixture.py'),
    dir, ...(resume ? ['--resume'] : []), ...(replacement ? ['--replacement'] : [])], {env: {PATH: process.env.PATH, HOME: process.env.HOME,
      TMPDIR: process.env.TMPDIR, PYTHONDONTWRITEBYTECODE: '1', PYTHONPATH: path.join(root, 'pilotsuite')},
    stdio: ['pipe', 'pipe', 'inherit']});
  const exit = once(child, 'close');
  const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]();
  async function read() {
    let timer;
    try {
      const {done, value} = await Promise.race([lines.next(), new Promise((_, no) => {
        timer = setTimeout(() => no(Error('Fixture reply timed out')), 10000);
      })]);
      assert(!done, 'fixture ended before reply');
      return JSON.parse(value);
    } finally {clearTimeout(timer);}
  }
  async function stop() {
    child.stdin.end();
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    try {assert.deepEqual(await exit, [0, null]);} finally {clearTimeout(timer);}
  }
  const command = name => {child.stdin.write(`${name}\n`); return read();};
  try {return {...await read(), stop, command, snapshot: () => command('snapshot')};}
  catch (error) {await stop(); throw error;}
}

const targets = {office: 'sensor.temperature', store: 'scene.store_quiet'};
const editLabel = 'Lokale Zuordnungen prüfen und bearbeiten';
const notice = 'Grundlage: gespeichertes PilotSuite-Profil. Speichern ändert weder HA-Labels noch Regeln oder Geräte.';
const editor = page => page.locator('#zone-form');
const branch = (page, key) => page.locator(`.ps-habitus-branch[data-anchor-id="binary_sensor.${key}_anchor"]`);
const role = (page, key) => editor(page).locator('.zone-member').filter({hasText: targets[key]})
  .getByRole('checkbox', {name: 'Habitus Diagnose', exact: true});

async function visit(browser, app, width, body) {
  const page = await browser.newPage({viewport: {width, height: 900}, serviceWorkers: 'block'});
  page.setDefaultTimeout(4500);
  const errors = [], writes = [], outside = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const req = route.request();
    if (!req.url().startsWith(app.url)) {outside.push(req.url()); return route.abort();}
    if (req.method() !== 'GET') writes.push({method: req.method(), path: new URL(req.url()).pathname});
    return route.continue();
  });
  try {
    await page.goto(app.url);
    await page.getByRole('heading', {name: 'In Home Assistant erkannte Habituszonen'}).waitFor();
    await branch(page, 'office').locator('summary').first().waitFor();
    await body(page, writes);
    assert.deepEqual(errors, []);
    assert.deepEqual(outside, []);
  } finally {await page.context().close();}
}

async function show(page, key) {
  await page.getByRole('navigation', {name:'Arbeitsbereiche'}).getByRole('link', {name:'Habituszonen'}).click();
  const row = branch(page, key);
  if (!await row.evaluate(el => el.open)) await row.locator('summary').first().click();
  return row;
}

async function edit(page, key, expected, writes, replacement = false) {
  const row = await show(page, key), before = writes.length;
  await row.getByRole('button', {name: editLabel}).click();
  await editor(page).waitFor();
  await editor(page).getByText(notice, {exact: true}).waitFor();
  assert.equal(await page.locator('#zone-name').inputValue(), key === 'office' ? 'Laborprofil Büro' : 'Laborprofil Lager');
  assert(await page.locator('#zone-name').evaluate(el => el === document.activeElement));
  await page.locator('#zone-label-load:not([disabled])').waitFor();
  const member = editor(page).locator('.zone-member').filter({hasText: targets[key]});
  await member.getByText('Gespeicherte Rollen: Habitus Status', {exact: false}).or(member.getByText(/Gespeicherte Rollen: Habitus Diagnose, Habitus Status/)).waitFor();
  await member.locator('details > summary').click();
  assert.equal(await role(page, key).isChecked(), expected);
  if (replacement) {
    const old = editor(page).locator('.zone-member').filter({hasText: 'light.old'});
    await old.getByText(/Gespeicherte Identität fehlt oder ist uneindeutig/).waitFor();
    await old.locator('details > summary').click();
    assert(await old.getByRole('checkbox', {name:'Habitus Bedienung'}).isDisabled());
  }
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.equal(writes.length, before, 'opening preview does not submit or refresh via POST');
}

async function submit(page, app, key, checked) {
  await role(page, key).setChecked(checked);
  const response = page.waitForResponse(r => r.url() === `${app.url}api/v1/zones/${app.ids[key]}` && r.request().method() === 'PATCH');
  await editor(page).getByRole('button', {name: 'Zone speichern'}).click();
  return response;
}

async function save(page, app, key, checked) {
  const reply = await submit(page, app, key, checked);
  assert.equal(reply.status(), 200, await reply.text());
  await editor(page).waitFor({state: 'hidden'});
  await page.locator('#zone-edit:not([disabled])').waitFor();
  return (await reply.json()).revision;
}

function check(before, after, phase, app) {
  assert.deepEqual(after.ha_writes, []);
  const changed = phase === 'saved';
  const updates = phase !== 'initial';
  assert.deepEqual(after.writes, updates ? Object.keys(targets).map(key => ({method:'PATCH', path:`/api/v1/zones/${app.ids[key]}`,status:200})) : []);
  const a = before.zones.map(({revision,...z}) => z), b = after.zones.map(({revision,...z}) => z);
  assert.deepEqual(a, b);
  for (const [key, entity] of Object.entries(targets)) {
    const expected = structuredClone(before.contexts[key]);
    if (changed) expected.zone_structure.members[entity].roles.unshift('Habitus Diagnose');
    assert.deepEqual(after.contexts[key], expected);
  }
}

function dump(dir) {
  return execFileSync(process.env.PYTHON || 'python3', ['-c', `
from contextlib import closing
from pathlib import Path
import json, sqlite3, sys
result = {}
for path in sorted(Path(sys.argv[1]).glob('*.sqlite*')):
    if path.name.endswith(('-shm', '-wal', '-journal')):
        continue
    with closing(sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)) as db:
        result[path.name] = list(db.iterdump())
assert result
print(json.dumps(result))
`, dir], {encoding: 'utf8'});
}

const patchZone = (url, payload) => fetch(url, {method:'PATCH', headers:{'Content-Type':'application/json'},
  body: JSON.stringify(payload)});

async function submitModules(page) {
  const reply = page.waitForResponse(r => r.request().method() === 'PATCH');
  await page.locator('#zone-links-confirm').click();
  return reply;
}

async function revokedOrigin(browser, command, moduleOnly = false) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ps-zone-'));
  let app;
  try {
    app = await start(dir, false);
    await visit(browser, app, 360, async (page, writes) => {
      await edit(page, 'office', false, writes);
      if (moduleOnly) {
        await page.locator('[data-ha-link="illuminance_source"]').selectOption('');
        await page.locator('#zone-links-save').click();
        await page.locator('#zone-links-dialog').waitFor();
      } else {
        await role(page, 'office').check();
      }
      await app.command(command);
      const read = await page.request.get(`${app.url}api/v1/habitus-inventory`);
      assert.equal(read.status(), 200);
      const {items, source_status} = await read.json();
      assert.equal(source_status, 'current');
      const a = items.find(row => row.anchor_id === 'binary_sensor.office_anchor');
      assert.equal(a?.status, command === 'remove-zone-label' ? 'open' : undefined);
      assert.equal(a?.zone_id, undefined);
      assert(items.some(row => row.zone_id === app.ids.store && row.status === 'bound'));
      const before = dump(dir), state = await app.snapshot();
      assert.deepEqual(writes, [], 'draft changes must not save before confirmation');
      const refused = await (moduleOnly ? submitModules(page) : submit(page, app, 'office', true));
      const after = await app.snapshot();
      assert.deepEqual(after.ha_writes, []);
      assert.deepEqual(after.contexts.store, state.contexts.store);
      assert.equal(refused.status(), 409, `${command}: open graph draft must not save`);
      await page.getByText(/Entwurf bleibt erhalten/).waitFor();
      if (moduleOnly) assert.equal(await page.locator('[data-ha-link="illuminance_source"]').inputValue(), '');
      else assert(await role(page, 'office').isChecked());
      assert.deepEqual(after.zones, state.zones);
      assert.deepEqual(after.contexts, state.contexts);
      assert.equal(dump(dir), before);
      assert.deepEqual(after.writes, [{method:'PATCH', path:`/api/v1/zones/${app.ids.office}`, status:409}]);
      const expectedOrigin = {anchor_id: 'binary_sensor.office_anchor', zone_id: app.ids.office,
        revision: state.zones.find(zone => zone.zone_id === app.ids.office).revision};
      const payload = refused.request().postDataJSON();
      assert.deepEqual(payload.graph_origin, expectedOrigin);
      const direct = await patchZone(refused.url(), payload);
      assert.equal(direct.status, 409);
      assert.equal((await direct.json()).error, 'selection_conflict');
      const directState = await app.snapshot();
      assert.deepEqual(directState.writes, [...after.writes, ...after.writes]);
      assert.deepEqual(directState.ha_writes, []);
      assert.equal(dump(dir), before);
      console.log(`${command} (${moduleOnly ? 'modules' : 'structure'}): browser/direct PATCH 409; draft kept, SQLite unchanged; 0 HA writes`);

      // Discard the graph draft, then use an explicitly local entry in the same document.
      await page.locator('#zone-cancel').click();
      let accepted;
      if (moduleOnly) {
        await page.getByRole('navigation', {name:'Arbeitsbereiche'}).getByRole('link', {name:'Habituszonen'}).click();
        const localCard = page.locator('#ps-zone-grid article').filter({
          has: page.getByRole('heading', {name:'Laborprofil Büro', exact:true}),
        });
        const open = localCard.getByRole('button', {name:'Zone öffnen', exact:true});
        assert.equal(await open.getAttribute('data-ps-zone'), app.ids.office);
        await open.focus();
        await page.keyboard.press('Enter');
        const detail = page.locator('#ps-structure-body');
        await detail.getByRole('heading', {name:'Laborprofil Büro', exact:true}).waitFor();
        assert.equal(new URL(page.url()).hash, '#ps-documentation');
        const configure = detail.getByRole('button', {name:'Licht und Audio konfigurieren'});
        await configure.focus();
        await page.keyboard.press('Enter');
        await editor(page).waitFor();
        await page.locator('[data-ha-link="illuminance_source"]').selectOption('');
        await page.locator('#zone-links-save').click();
        await page.locator('#zone-links-dialog').waitFor();
        await page.locator('#zone-label-load:not([disabled])').waitFor();
        const preview = await app.snapshot();
        assert.deepEqual(preview.writes.filter(row => row.method === 'PATCH'), directState.writes,
          'module preview alone may not save');
        assert(preview.writes.slice(directState.writes.length).every(row =>
          row.method === 'POST' && row.path === '/api/v1/refresh'), JSON.stringify(preview.writes));
        assert.deepEqual(preview.ha_writes, []);
        assert.equal(dump(dir), before);
        accepted = await submitModules(page);
      } else {
        await page.locator('#zone-edit').click();
        await editor(page).waitFor();
        assert.equal(await page.locator('#zone-local-profile-origin').isVisible(), false);
        await page.locator('#zone-label-load:not([disabled])').waitFor();
        await editor(page).locator('.zone-member').filter({hasText: targets.office}).locator('details > summary').click();
        accepted = await submit(page, app, 'office', true);
      }
      assert.equal(accepted.status(), 200, await accepted.text());
      assert.equal('graph_origin' in accepted.request().postDataJSON(), false);
      const saved = await app.snapshot();
      assert.deepEqual(saved.ha_writes, []);
      assert.deepEqual(saved.contexts.store, state.contexts.store);
      assert.equal(saved.zones.find(zone => zone.zone_id === app.ids.office).revision, expectedOrigin.revision + 1);
      if (moduleOnly) assert.equal(saved.contexts.office.zone_structure.ha_links.illuminance_source, undefined);
      else assert(saved.contexts.office.zone_structure.members[targets.office].roles.includes('Habitus Diagnose'));
      assert.notEqual(dump(dir), before);
      console.log(`${moduleOnly ? 'Licht und Audio konfigurieren' : 'local Zone bearbeiten'}: independent Save 200, only A changed; 0 HA writes`);
    });
  } finally {
    try {if (app) await app.stop();} finally {await fs.rm(dir, {recursive:true,force:true});}
  }
}

async function directOriginChecks(command, expectedReason) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ps-zone-'));
  let app;
  try {
    app = await start(dir, false);
    const state = await app.snapshot(), before = dump(dir);
    const pathFor = key => `${app.url}api/v1/zones/${app.ids[key]}`;
    const original = state.zones.find(zone => zone.zone_id === app.ids.office);
    const {zone_id, revision, ...definition} = original;
    const origin = {anchor_id:'binary_sensor.office_anchor', zone_id, revision};
    const body = {definition: {...definition, name:'Nicht speichern'}, revision, graph_origin:origin};
    if (command === 'detach-during-module-read') {
      const {items} = await (await fetch(`${app.url}api/v1/habitus-inventory`)).json();
      assert(items.some(row => row.zone_id === zone_id && row.status === 'bound'));
      const profile = state.contexts.office.zone_structure;
      body.structure_only = true;
      body.setup = {label_id:profile.label_id, entity_ids:Object.keys(profile.members),
        roles:Object.fromEntries(Object.entries(profile.members).map(([id, member]) => [id, member.roles])),
        ha_links:{illuminance_source:'sensor.lux', mood_scene:'scene.store_quiet'}};
      await app.command(command);
      const response = await patchZone(pathFor('office'), body);
      assert.equal(response.status, 409, 'revocation during the other HA read must refuse the save');
      assert.equal((await response.json()).error, 'selection_conflict');
      const latest = await (await fetch(`${app.url}api/v1/habitus-inventory`)).json();
      assert.equal(latest.items.find(row => row.anchor_id === origin.anchor_id)?.status, 'open');
    } else if (command) {
      await app.command(command);
      const response = await fetch(`${app.url}api/v1/habitus-inventory`);
      const inventory = await response.json();
      if (expectedReason) {
        assert.equal(response.status, 200);
        assert.equal(inventory.items.find(row => row.anchor_id === origin.anchor_id)?.reason, expectedReason);
        assert(inventory.items.some(row => row.zone_id === app.ids.store && row.status === 'bound'));
      } else {
        assert.equal(response.status, 503);
        assert.equal(inventory.source_status, 'unavailable');
      }
      assert.equal((await patchZone(pathFor('office'), body)).status, 409);
    } else {
      const withOrigin = changes => ({...body, graph_origin:{...origin, ...changes}});
      for (const [url, payload, expected] of [
        [pathFor('office'), withOrigin({revision:true}), 400],
        [pathFor('office'), withOrigin({revision:String(revision)}), 400],
        [pathFor('office'), withOrigin({anchor_id:null}), 400],
        [pathFor('office'), withOrigin({revision:revision + 1}), 409],
        [pathFor('office'), withOrigin({anchor_id:'binary_sensor.store_anchor'}), 409],
        [pathFor('store'), body, 409],
      ]) {
        const reply = await patchZone(url, payload);
        assert.equal(reply.status, expected);
        assert.equal((await reply.json()).error, expected === 409 ? 'selection_conflict' : 'invalid_selection');
      }
    }
    assert.equal(dump(dir), before);
    const after = await app.snapshot();
    assert.deepEqual(after.contexts, state.contexts);
    assert.deepEqual(after.zones, state.zones);
    assert.deepEqual(after.ha_writes, []);
    console.log(`direct: ${command || 'malformed origin / zone and revision mismatch'} refused; SQLite unchanged; 0 HA writes`);
  } finally {
    try {if (app) await app.stop();} finally {await fs.rm(dir, {recursive:true,force:true});}
  }
}

(async () => {
  const browser = await chromium.launch(process.env.PILOTSUITE_CHROMIUM ? {executablePath: process.env.PILOTSUITE_CHROMIUM} : {});
  try {
    const cases = process.argv.slice(2);
    for (const scenario of (cases.length ? cases.filter(name => name !== 'detach-during-module-read') : ['remove-zone-label', 'remove-anchor-marker', 'modules'])) {
      assert(['remove-zone-label', 'remove-anchor-marker', 'modules'].includes(scenario));
      await revokedOrigin(browser, scenario === 'modules' ? 'remove-anchor-marker' : scenario, scenario === 'modules');
    }
    if (!cases.length) {
      await directOriginChecks();
      await directOriginChecks('replace-anchor', 'saved_anchor_identity_mismatch');
      await directOriginChecks('change-anchor-class', 'invalid_anchor_role_or_identity');
      await directOriginChecks('duplicate-anchor-identity', 'duplicate_registry_identity');
      await directOriginChecks('unavailable-inventory');
    }
    if (!cases.length || cases.includes('detach-during-module-read')) await directOriginChecks('detach-during-module-read');
    for (const width of (cases.length ? [] : [1280, 360])) {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ps-zone-'));
      let app;
      try {
        app = await start(dir, false);
        const initial = await app.snapshot(), revisions = {};
        await visit(browser, app, width, async (observer, observerWrites) => {
          const stale = await show(observer, 'office');
          await stale.getByRole('button', {name: editLabel}).waitFor();
          await visit(browser, app, width, async (page, writes) => {
            const office = await show(page, 'office');
            const officeDocs = office.locator('details[data-ps-inline-zone-doc]');
            await officeDocs.locator(':scope > summary').press('Enter');
            assert.equal(await officeDocs.evaluate(el => el.open), true);
            await office.getByText('Automation · automation.office_light', {exact:true}).click();
            await page.getByText(/Objektlabel allein bindet keinen Lauf/).first().waitFor();
            await office.locator('.ps-habitus-physical > summary').click();
            await office.getByText(/Gerät · Laborgerät/).waitFor();
            const store = await show(page, 'store');
            const storeDocs = store.locator('details[data-ps-inline-zone-doc]');
            await storeDocs.locator(':scope > summary').press('Enter');
            assert.equal(await storeDocs.evaluate(el => el.open), true);
            await store.getByText('Szene · scene.store_quiet', {exact:true}).waitFor();
            const conflict = await show(page, 'conflict');
            await conflict.getByText('Native Zuordnung mehrdeutig.').waitFor();
            assert.equal(await conflict.getByRole('button', {name: editLabel}).count(), 0);
            assert.equal(writes.length, 0);
            assert.deepEqual(await app.snapshot(), initial);
            for (const key of Object.keys(targets)) {
              await edit(page, key, false, writes);
              if (key === 'office') assert.deepEqual(await app.snapshot(), initial);
              revisions[key] = await save(page, app, key, true);
            }
          });
          await stale.getByRole('button', {name:editLabel}).click();
          await observer.getByText('Zonenbasis nicht mehr bestätigt. Habitus-Bestand erneut lesen.', {exact:true}).waitFor();
          assert.equal(await editor(observer).isVisible(), false);
          await observer.getByRole('button', {name:'HA-Zonen erneut lesen'}).click();
          await branch(observer, 'office').locator('summary').first().waitFor();
          await edit(observer, 'office', true, observerWrites);
          await observer.locator('#zone-cancel').click();
          assert.deepEqual(observerWrites, []);
        });
        check(initial, await app.snapshot(), 'saved', app);
        const first = app; app = null; await first.stop();
        app = await start(dir, true);
        assert.deepEqual(app.ids, first.ids);
        const afterRestart = await app.snapshot();
        assert.deepEqual(afterRestart.writes, []);
        for (const [key, revision] of Object.entries(revisions)) {
          assert.equal(afterRestart.zones.find(z=>z.zone_id===app.ids[key]).revision, revision);
        }
        await visit(browser, app, width, async (page, writes) => {
          for (const key of Object.keys(targets)) {
            await edit(page, key, true, writes);
            assert((await save(page, app, key, false)) > revisions[key]);
          }
        });
        check(initial, await app.snapshot(), 'undone', app);
        const second = app; app = null; await second.stop();
        app = await start(dir, true, true);
        const {writes: beforeWrites, ...beforeReplacement} = await app.snapshot();
        assert.deepEqual(beforeWrites, []);
        await visit(browser, app, width, async (page, writes) => {
          await edit(page, 'office', false, writes, true);
          const refused = await submit(page, app, 'office', true);
          assert.equal(refused.status(), 409);
          await page.getByText(/Mitglied wurde ersetzt; Identität vor erneuter Zuordnung klären/).waitFor();
          assert(await editor(page).isVisible());
          assert.equal(writes.length, 1);
        });
        const {writes, ...afterReplacement} = await app.snapshot();
        assert.deepEqual(writes, [{method:'PATCH', path:`/api/v1/zones/${app.ids.office}`, status:409}]);
        assert.deepEqual(afterReplacement, beforeReplacement);
        console.log(`${width}px: 2 local saves, restart/readback, 2 explicit reversals; label conflict stays open, same-name replacement refused 409; 0 HA writes`);
      } finally {
        try {if (app) await app.stop();} finally {await fs.rm(dir, {recursive:true,force:true});}
      }
    }
  } finally {await browser.close();}
})().catch(error => {console.error(error); process.exitCode = 1;});
