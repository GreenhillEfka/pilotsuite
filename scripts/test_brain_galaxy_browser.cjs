// Existing stock app, native inventory fixture, real Chromium and Ingress rewrite.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {mkdtemp, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium, devices} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

async function main() {
  const dir = await mkdtemp(path.join(tmpdir(), 'ps-galaxy-'));
  const proc = spawn(process.env.PYTHON || 'python3', [path.join(__dirname, 'brain_galaxy_browser_fixture.py'), dir], {
    env:{PATH:process.env.PATH, HOME:process.env.HOME, PYTHONPATH:path.join(__dirname, '..', 'pilotsuite'), PYTHONDONTWRITEBYTECODE:'1'},
    stdio:['pipe','pipe','inherit'],
  });
  const exit = once(proc,'close');
  const lines = createInterface({input: proc.stdout});
  const next = () => Promise.race([once(lines,'line').then(([line])=>JSON.parse(line)),
    exit.then(([code])=>{throw Error(`Fixture exited: ${code}`);})]);
  const command = async cmd => {const result = next(); proc.stdin.write(cmd+'\n'); assert.equal((await result).applied, cmd);};
  let browser;
  const deadline = setTimeout(()=>proc.kill(), 100000);
  try {
    const {root,workspace} = await next();
    browser = await chromium.launch();
    for (const [mode, base] of [['root',root],['Ingress',workspace]]) for (const [screen, opts] of [['desktop',{viewport:{width:1440,height:960}}],['mobile',devices['iPhone 13']]]) {
      await command('online');
      const page = await browser.newPage({...opts, serviceWorkers:'block'});
      page.setDefaultTimeout(2800);
      const reads = [], writes = [], errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('request', r => {
        if (r.method() !== 'GET' || !r.url().startsWith(base)) writes.push(r.url());
        if (r.url().includes('/api/v1/brain/galaxy')) reads.push(r.url());
      });
      const text = value => page.getByText(value,{exact:true});
      const link = name => page.getByRole('link',{name,exact:true});
      const heading = name => page.getByRole('heading',{name,exact:true});
      const refresh = () => page.getByRole('button',{name:'HA-Stand neu lesen'}).press('Enter');
      try {
        await page.goto(base);
        const loaded = page.waitForResponse(r => r.url() === base+'api/v1/brain/galaxy');
        loaded.catch(() => {}); // On RED the missing entry may close the page first.
        await link('3D Brain').press('Enter');
        await heading('Galaxie PilotSuite').waitFor();
        const inventory = await loaded;
        assert.equal(inventory.status(),200);
        assert.equal(inventory.headers()['cache-control'],'no-store');
        const raw = await inventory.text();
        const {zones} = JSON.parse(raw);
        for (const hidden of ['sensor.foreign_private','light.location_only','core-sensor.lux','light.ambiguous','light.disabled']) {
          assert.ok(!raw.includes(hidden),`Unadmitted identity ${hidden}`);
        }
        const map = page.locator('#brain-map-regions');
        const activate = locator => screen === 'mobile' ? locator.tap() : locator.press('Enter');
        assert.equal(zones.length,13);
        assert.equal(await map.getByRole('button').count(),13, 'all admitted zones are reachable without paging');
        assert.equal(await page.locator('.brain-structure').count(),13);
        assert.equal(await page.locator('.brain-objects text').textContent(),'P');
        await activate(map.getByRole('button',{name:'Region Laborzone 13',exact:true}));
        await heading('Laborzone 13').waitFor();
        assert.equal(await page.locator('#brain-map-scope').evaluate(e => document.activeElement === e),true);
        await activate(map.getByRole('button',{name:'Entität Laborsensor 13',exact:true}));
        await heading('Laborsensor 13').waitFor();
        await text('13 lx').waitFor();
        await link('Zur Zone').press('Enter');
        await link('Zur Galaxie').press('Enter');
        await text('PilotSuite · Habituszonen').waitFor();
        await activate(map.getByRole('button',{name:'Region Laborbüro',exact:true}));
        await heading('Laborbüro').waitFor();
        assert.equal(await map.getByRole('button',{name:'Region Laborbüro',exact:true}).count(),0,
          'Selecting a zone must replace the zone markers with its own entities');
        const expected = zones.find(zone => zone.name === 'Laborbüro').devices.flatMap(device =>
          device.entities.map(entity => `Entität ${entity.name}`));
        assert.deepEqual(await map.getByRole('button').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label'))),expected);
        assert.equal(await page.locator('.brain-structure').count(),expected.length);
        const luxMarker = map.getByRole('button',{name:'Entität Laborhelligkeit',exact:true});
        await activate(luxMarker);
        await heading('Laborhelligkeit').waitFor();
        await text('0 lx').waitFor();
        assert.equal(await map.getByRole('button').count(),0);
        assert.equal(await page.locator('.brain-structure').count(),0);
        await link('Zur Zone').press('Enter');
        await heading('Laborbüro').waitFor();
        await link('Laborgerät').press('Enter');
        await heading('Laborgerät').waitFor();
        assert.equal(await link('Nur im Bereich').count(),0);
        assert.equal(await link('Deaktivierte Leuchte').count(),0);
        for (const [entity, state] of [['Laborbüro','Aus'],['Laborfeuchte','Nicht verfügbar'],['Direkt markierte Leuchte','Unbekannt'],['Laborhelligkeit','0 lx']]) {
          if (entity === 'Laborbüro') {
            const member = page.locator('#brain-detail').getByRole('link',{name:entity,exact:true});
            await member.press('Enter');
            await text(state).waitFor();
            continue;
          }
          await link(entity).press('Enter');
          await heading(entity).waitFor();
          await text(state).waitFor();
        }
        await text('HA zuletzt gemeldet: 2026-01-02T03:04:05+00:00').waitFor();
        await text('Gerätezuordnung · HA-Entitäts- und Geräteregistry').waitFor();
        const memberOf = text('Mitglied von Labor-Sammelsensor · HA-Gruppenzustand');
        await memberOf.waitFor();
        assert.equal(await memberOf.count(),1);
        assert.equal(await text('sensor.foreign_private').count(),0);
        await text('Kein autorisierter Entitätsverlauf verbunden.').waitFor();
        assert.equal(reads.length,1);
        const bookmark = page.url();
        assert.equal(await heading('Laborhelligkeit').evaluate(e=>e===document.activeElement),true);
        const ruleRead = page.waitForResponse(r=>r.url().includes('/api/v1/habitus-rule-graph?'));
        await page.getByRole('button',{name:'Regelbezug prüfen',exact:true}).press('Enter');
        const scoped = await ruleRead;
        assert.equal(scoped.status(),200);
        assert.deepEqual(await scoped.json(),{status:'current',roles:['trigger']});
        await text('Belegter Regelbezug: Auslöser').waitFor();
        const wrong = new URL(scoped.url());wrong.searchParams.set('member_key','0'.repeat(64));
        assert.equal((await page.request.get(wrong.href)).status(),404);
        await page.goBack();
        await heading('Direkt markierte Leuchte').waitFor();
        await page.goForward();
        await heading('Laborhelligkeit').waitFor();
        assert.equal(reads.length,1);
        await command('rename');
        await page.reload();
        await heading('Laborhelligkeit').waitFor();
        await text('sensor.lux_renamed').waitFor();
        await command('replace');
        await refresh();
        await text('Verknüpfte Entität nicht mehr bestätigt.').waitFor();
        assert.equal(await heading('Laborhelligkeit').count(),0);
        await command('offline');
        await refresh();
        await text('HA-Quelle nicht verfügbar. Kein früherer Stand angezeigt.').waitFor();
        assert.equal(await heading('Laborbüro').count(),0);
        await command('online');
        await refresh();
        await heading('Laborhelligkeit').waitFor();
        assert.equal(page.url(), bookmark);
        assert.equal(reads.length,5);
        assert.deepEqual(writes,[]);
        assert.deepEqual(errors,[]);
        const denied = await page.request.get(base+'api/v1/brain/galaxy?entity_id=sensor.foreign_private');
        assert.equal(denied.status(),400);
        assert.deepEqual(await denied.json(),{source_status:'invalid_selection',zones:[]});
        console.log(`${mode} ${screen}: PASS, ${reads.length} reads, no writes`);
      } finally {await page.close();}
    }
  } finally {
    try {if (browser) await browser.close();}
    finally {proc.stdin.end(); const [code] = await exit; clearTimeout(deadline); await rm(dir,{recursive:true,force:true}); assert.equal(code,0);}
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
