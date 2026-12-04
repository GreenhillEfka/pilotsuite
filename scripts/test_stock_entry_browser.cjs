// Real stock app and browser through a loopback Ingress prefix; no HA credentials.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const {chromium, devices} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

async function exercise(directory, phase) {
  const seeded=['seeded','fraction','mismatch'].includes(phase);
  const py = spawn(process.env.PYTHON || 'python3', [path.join(__dirname, 'stock_entry_browser_fixture.py'), directory, phase], {
    env: {PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR,
      PYTHONDONTWRITEBYTECODE: '1', PYTHONPATH: path.join(__dirname, '..', 'pilotsuite')},
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = once(py, 'close');
  const lines = createInterface({input: py.stdout});
  let browser, timeout;
  try {
    const [{workspace,root}] = await Promise.race([
      once(lines, 'line').then(([line]) => [JSON.parse(line)]),
      exited.then(([code]) => {throw Error(`Fixture exited before startup: ${code}`);}),
      new Promise((_, reject) => timeout = setTimeout(() => reject(Error('Fixture startup timed out')), 10000)),
    ]);
    clearTimeout(timeout);
    browser = await chromium.launch();
    const viewports = [['Desktop', {viewport:{width:1440,height:960}}], ['iPhone 13', devices['iPhone 13']]];
    const bases = phase === 'attention' || process.argv.includes('--zone-doc') ? [workspace,root] : [workspace];
    for (const base of bases) for (const [label, opts] of viewports) {
      const page = await browser.newPage({...opts, serviceWorkers:'block'});
      page.setDefaultTimeout(5000);
      const paths = [], errors = [];
      await page.route('**/*', route => {
        const req = route.request();
        paths.push({method:req.method(),url:req.url()});
        return req.method() === 'GET' && req.url().startsWith(base) ? route.continue() : route.abort();
      });
      page.on('pageerror', err => errors.push(err.message));
      try {
        await page.goto(base);
        await page.getByRole('heading', {name:'Habituszonen', exact:true}).waitFor();
        if(phase === 'attention') {
          const heading = page.getByRole('heading', {name:'Was braucht Aufmerksamkeit?', exact:true});
          await page.getByText('4 Habituszonen', {exact:true}).waitFor();
          assert.equal(await heading.isVisible(), true, `${label} ${base}: attention must render`);
          const section = heading.locator('..');
          const hint = section.getByRole('button', {name:/Laborfeuchte.*Nicht verfügbar/i});
          const zone = page.locator('details.ps-habitus-branch[data-anchor-id="binary_sensor.office_anchor"]');
          const detail = zone.locator('details').filter({has:page.getByText('Entitätsdetail: Laborfeuchte', {exact:true})});
          assert.equal(await section.getByText(/Laborlager/).count(), 0);
          await section.getByText('Laborkonflikt · Zuordnung mehrdeutig', {exact:true}).waitFor();
          assert.equal(await section.getByRole('button', {name:/Nicht verfügbar/i}).count(), 1);
          await hint.focus(); await page.keyboard.press('Enter');
          await detail.getByText('Gemeldet: Offline', {exact:true}).waitFor();
          assert(await detail.locator(':scope > summary').evaluate(e => document.activeElement === e));
          await detail.getByRole('button', {name:'Zurück zum Hinweis'}).click();
          assert(await hint.evaluate(e => document.activeElement === e));
          const inventoryUrl = new URL('api/v1/habitus-inventory', base).href;
          const count = () => paths.filter(x => x.url === inventoryUrl).length;
          assert.equal(count(), 1, 'detail navigation must not fetch');
          const change = async command => {
            const reply = once(lines,'line'); py.stdin.write(`${command}\n`);
            assert.deepEqual(JSON.parse((await reply)[0]), {applied:command});
          };
          const refresh = page.getByRole('button', {name:'HA-Zonen erneut lesen'});
          const inlineDoc=zone.locator('[data-ps-inline-zone-doc]');
          assert.equal(await inlineDoc.count(),1);
          await change('offline');
          const failure = page.waitForResponse(r => r.url() === inventoryUrl);
          await refresh.click(); assert.equal((await failure).status(),503);
          await page.getByText('HA-Bestand nicht lesbar. Die Zahl der Zonen ist unbekannt.').waitFor();
          assert.equal(await hint.count(),0); assert.equal(await detail.count(),0);
          assert.equal(await page.locator('[data-ps-inline-zone-doc]').count(),0);
          await change('online');
          const recovery = page.waitForResponse(r => r.url() === inventoryUrl);
          await refresh.click(); assert.equal((await recovery).status(),200);
          await hint.waitFor(); assert.equal(await inlineDoc.count(),1); assert.equal(count(),3);
          assert(paths.every(row=>row.method==='GET'&&row.url.startsWith(base)));
          assert.deepEqual(errors,[]);
          console.log(`attention / ${base===root?'Root':'Ingress'} / ${label}: detail, focus return, 503 withdrawal and recovery; three inventory GETs, zero writes`);
        } else if(process.argv.includes('--published')) {
          await page.getByText('Noch keine Zone. Mit „+ Neue Zone“ beginnen.').waitFor();
          assert.equal(await page.locator('#ps-habitus-inventory').isVisible(), false);
          assert.equal(paths.some(row=>row.url.endsWith('/api/v1/habitus-inventory')), false);
          await page.getByRole('button', {name:'Gesamten Habitus-Bestand lesen'}).click();
          await page.getByText('Laborbüro · Bindung offen', {exact:true}).waitFor();
          const overall = page.getByRole('link', {name:'Laufinspektor, Styx und Wissensatlas'});
          assert.equal(await overall.isVisible(), true);
          await overall.click();
          await page.getByText('Keine gespeicherte Zone vorhanden.').waitFor();
          assert.equal(await page.getByRole('link', {name:'Styx', exact:true}).count(), 0);
          console.log(`${label}: one detected HA zone only after explicit inventory click; no saved zones and no clickable Styx choice on evidence page`);
        } else {
          await page.getByRole('navigation', {name:'Arbeitsbereiche'}).getByRole('link', {name:'Belege und Wissen'}).waitFor();
          await page.getByRole('heading', {name:'In Home Assistant erkannte Habituszonen'}).waitFor();
          if(seeded)await page.getByRole('heading', {name:'Manuelles Laborprofil'}).waitFor();
          else await page.getByText('Noch kein lokales PilotSuite-Profil gespeichert.', {exact:true}).waitFor();
          await page.getByText('4 Habituszonen', {exact:true}).waitFor();
          const zone = page.locator('details.ps-habitus-branch[data-anchor-id="binary_sensor.office_anchor"]');
          const open = zone.locator('summary').first();
          await open.getByText(/Aus Home Assistant zugeordnet/).waitFor();
          await open.click();
          const overview = zone.getByRole('region', {name:'Zonenübersicht'});
          await overview.getByText('21,5 °C', {exact:true}).waitFor();
          await overview.getByText('0 W', {exact:true}).waitFor();
          if(seeded) {
            const light=zone.getByRole('region',{name:'Licht'});
            if(phase==='mismatch')assert.equal(await light.getByText(/\d.*lx/).count(),0);
            else await light.getByText(phase==='fraction'?'0,0001 lx':'0 lx',{exact:true}).waitFor();
            assert(!paths.some(row=>row.url.includes('/learning-entry?')));
            await zone.getByRole('button',{name:'Lernstatus öffnen'}).click();
            await zone.getByText('Aktivitätslernen: ausgeschaltet',{exact:true}).waitFor();
            assert.equal(await zone.getByRole('button',{name:'Aktivitätslernen freigeben'}).count(),0);
          }
          if(!seeded)assert.equal(await zone.getByRole('button',{name:'Lernstatus öffnen'}).count(),0);
          await zone.getByText('Keine exakte Lichtzahl belegt.',{exact:true}).waitFor();
          await overview.getByText('20 °C', {exact:true}).waitFor();
          await overview.getByText('19 °C', {exact:true}).waitFor();
          assert.equal(await overview.getByText('112 kWh').count(), 0);
          assert.equal(await overview.getByText('Luftfeuchte', {exact:true}).count(), 0);
          await zone.getByRole('heading', {name:'Medien',exact:true}).waitFor();
          await zone.getByText('Laborplayer · media_player.office', {exact:true}).waitFor();
          await zone.getByRole('listitem').filter({hasText:'light.tagged'}).getByText('Aus', {exact:true}).waitFor();
          await zone.getByRole('listitem').filter({hasText:'sensor.humidity'}).getByText('Offline', {exact:true}).waitFor();
          assert.equal(await zone.evaluate(el=>el.children[1]?.getAttribute('aria-label')), 'Zonenübersicht');
          const sparse = page.locator('details.ps-habitus-branch').filter({has:page.locator('summary').filter({hasText:'Laborlager'})});
          await sparse.locator('summary').first().click();
          assert.equal(await sparse.getByText(/Luftfeuchte|Medien|nicht vorhanden/).count(), 0);
          const conflict = page.locator('details.ps-habitus-branch').filter({has:page.locator('summary').filter({hasText:'Laborkonflikt'})});
          await conflict.locator('summary').first().click();
          await conflict.getByText('Native Zuordnung mehrdeutig.', {exact:true}).waitFor();
          assert.equal(await conflict.getByRole('region', {name:'Zonenübersicht'}).count(), 0);
          if(!seeded)await zone.getByText('Keine bestätigte gespeicherte Zuordnung zu einem Ankerlabel.', {exact:true}).waitFor();
          const inlineDoc=zone.locator('[data-ps-inline-zone-doc]');
          assert.equal(await inlineDoc.count(),1,`${phase}/${label}: confirmed native docs are inline`);
          assert.equal(await page.locator('.ps-nav a[href="#ps-documentation"]').count(),0);
          assert.equal(await sparse.locator('[data-ps-inline-zone-doc]').count(),0);
          assert.equal(await conflict.locator('[data-ps-inline-zone-doc]').count(),0);
          const docsOpener=inlineDoc.locator(':scope > summary');
          await docsOpener.press('Enter');
          const rule=inlineDoc.getByRole('button',{name:'Automation · automation.office_light',exact:true});
          assert.equal(await zone.getByRole('button',{name:'Automation · automation.office_light',exact:true}).count(),1);
          const docsReads=paths.length;
          await rule.press('Enter');
          const source=page.locator('details[data-target="automation.office_light"]').filter({has:page.getByRole('button',{name:'Zurück zur Zone'})});
          await source.getByText('Kein Lauf- oder Beobachtungsbeleg aus der Bestandslesung.', {exact:true}).waitFor();
          const back=source.getByRole('button',{name:'Zurück zur Zone'});
          await back.press('Enter');assert(await rule.evaluate(el=>el===document.activeElement));
          await sparse.locator(':scope > summary').press('Enter');
          assert.equal(await sparse.getByText('Automation · automation.office_light',{exact:true}).count(),0);
          assert.equal(paths.length,docsReads);
          await zone.getByText('Direkte Mitgliedschaft', {exact:true}).waitFor();
          await zone.getByText('Automation · automation.office_light', {exact:true}).waitFor();
          await zone.getByRole('heading', {name:'Geräte und Entitäten mit direktem Zonenlabel'}).waitFor();
          await zone.getByText('Direkt markierte Leuchte · light.tagged', {exact:true}).waitFor();
          assert.equal(await zone.getByText('Nur im Bereich · light.location_only', {exact:true}).isVisible(), false);
          assert.equal(await zone.getByText('Leuchte im Nebenraum · light.annex', {exact:true}).isVisible(), false);
          await zone.locator('.ps-habitus-physical > summary').click();
          await zone.getByText('Entität · Leuchte im Nebenraum · light.annex', {exact:true}).waitFor();
          const readsBeforeDetail=paths.length;
          for(const [name,state] of [['Direkt markierte Leuchte','Aus'],['Laborfeuchte','Offline'],['Laborleistung','0 W']]){
            const opener=zone.getByText(`Entitätsdetail: ${name}`, {exact:true});
            assert.equal(await opener.count(),1,`Expected confirmed entity detail for ${name}`);
            await opener.press('Enter');
            const detail=zone.locator('details.ps-habitus-object[open]').filter({has:page.getByText(`Entitätsdetail: ${name}`, {exact:true})});
            await detail.getByText(`Gemeldet: ${state}`, {exact:true}).waitFor();
            await detail.getByText(/Quelle: Home Assistant · Lesestand: .+ · Keine Live-Anzeige/).waitFor();
            assert(await opener.evaluate(el=>el===document.activeElement));
            await page.keyboard.press('Enter');
            assert.equal(await detail.count(),0);
          }
          for(const name of ['Nur im Bereich','Leuchte im Nebenraum','Mehrdeutige Leuchte','Deaktivierte Leuchte']){
            assert.equal(await zone.getByText(`Entitätsdetail: ${name}`,{exact:true}).count(),0);
          }
          assert.equal(await conflict.getByText(/^Entitätsdetail:/).count(),0);
          assert.equal(paths.length,readsBeforeDetail,'Opening entity detail must not issue another request');
          if(!seeded) {
            await page.getByText('Quelle: Home Assistant · Label habitus_zone', {exact:false}).waitFor();
            assert.equal(await zone.getByRole('button', {name:'Zur Zonendokumentation'}).count(), 0);
            assert.equal(await page.locator('#ps-zone-grid').getByRole('button', {name:'Zone öffnen'}).count(), 0);
            assert(!paths.some(row=>/\/api\/v1\/zones\/[^/?]+$/.test(row.url)), 'native-only inventory must not open a saved detail');
            const nativeOnly = await page.request.get(new URL('api/v1/zones/office',workspace).href);
            assert.equal(nativeOnly.status(),404);
            assert.equal((await nativeOnly.json()).error,'zone_not_found');
            await zone.getByText('Kein freigegebener Laufbeleg verbunden.', {exact:true}).waitFor();
            await zone.getByText('Die HA-Zuordnung bestätigt die Zone, aber keinen ausgeführten Lauf.', {exact:true}).waitFor();
          }
          if(phase==='seeded') {
            const origin=zone.getByRole('button',{name:'Zur Zonendokumentation'});
            await origin.click();
            const detail=page.locator('#ps-structure-body');
            await detail.getByText('Quelle der Zuordnung: gespeicherte Mitglieder aus dem Zonen-Editor.').waitFor();
            assert.deepEqual(await detail.locator('.ps-structure-member code').allTextContents(), ['binary_sensor.office_anchor']);
            assert.doesNotMatch(await detail.innerText(), /light\.tagged|light\.location_only/);
            await page.getByRole('button',{name:'Zurück zur Hirnkarte'}).click();
            assert(await origin.evaluate(button=>document.activeElement===button));
            await page.goto(base+'#ps-documentation');
            await detail.getByText('Quelle der Zuordnung: gespeicherte Mitglieder aus dem Zonen-Editor.').waitFor();
            assert.equal(new URL(page.url()).hash,'#ps-documentation');
            await page.goto(base+'#ps-cockpit');
            await open.waitFor();
          }
          const inspector = zone.getByRole('link', {name:'Laufinspektor', exact:true});
          const styx = zone.getByRole('link', {name:'Styx', exact:true});
          await inspector.click();
          await page.getByRole('heading', {name:'Laufinspektor', exact:true}).waitFor();
          async function checkGap(label) {
            const button=page.getByRole('button',{name:label});
            if(!seeded) {
              assert.equal(new URL(page.url()).search,'');
              await page.getByText(/Zonenkontext fehlt oder ist ungültig|Öffne den Laufinspektor aus einer bestätigten Habituszone/).waitFor();
              assert.equal(await button.isDisabled(),true);
              return;
            }
            assert(new URL(page.url()).searchParams.get('zone_revision'));
            await button.click();
            await page.getByText(/Befehl und Gerätewirkung sind damit nicht nachgewiesen/).waitFor();
          }
          await checkGap('Läufe für diese Zone laden');
          await page.getByRole('link',{name:'Zu den Habituszonen'}).click();
          await open.click();
          await styx.click();
          await page.getByRole('heading', {name:'Styx · Lauf erklären'}).waitFor();
          await checkGap('Laufkatalog laden');
          await page.getByRole('link',{name:'Zur Belegübersicht'}).click();
          await page.getByRole('heading',{name:'Belege und Wissen'}).waitFor();
          await page.getByRole('link',{name:'Laufinspektor öffnen'}).waitFor();
          await page.getByRole('link',{name:'Styx öffnen'}).waitFor();
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),true);
          assert.equal(paths.filter(row=>row.url.includes('/product-runs')).length,seeded?2:0);
          console.log(`${phase} / ${label}: 4 zones; shared area label, explicit native states, sparse/conflict cases, no fabricated scope or writes`);
        }
        assert(paths.every(row=>row.method === 'GET' && row.url.startsWith(base)));
        assert.deepEqual(errors, []);
      } finally { await page.context().close(); }
    }
  } finally {
    clearTimeout(timeout);
    if(browser) await browser.close();
    py.stdin.end();
    const stop = setTimeout(()=>py.kill('SIGKILL'), 5000);
    const [exit] = await exited;
    clearTimeout(stop);
    assert.equal(exit, 0, 'No local zones or custom settings are created or changed by reads');
  }
}

(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pilotsuite-stock-entry-'));
  try {
    const phase=process.argv.find(arg=>arg.startsWith('--phase='))?.split('=')[1];
    if(phase)return await exercise(dir,phase);
    await exercise(dir,'fresh');
    if(!process.argv.includes('--published')) {
      await exercise(dir,'restart');
      await exercise(dir,'seeded');
      for(const variant of ['fraction','mismatch'])await exercise(await fs.mkdtemp(path.join(dir,`${variant}-`)),variant);
    }
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
})().catch(err=>{console.error(err);process.exitCode=1;});
