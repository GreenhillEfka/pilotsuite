// Existing stock app, native inventory fixture, real Chromium and Ingress rewrite.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {mkdtemp, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium, webkit, devices} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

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
    const isWebKit=process.env.PILOTSUITE_BROWSER_ENGINE==='webkit';
    const executablePath=isWebKit?process.env.PILOTSUITE_WEBKIT_PATH:process.env.PILOTSUITE_CHROMIUM;
    browser = await (isWebKit?webkit:chromium).launch(executablePath?{executablePath}:{});
    for (const [mode, base] of [['root',root],['Ingress',workspace]]) for (const [screen, opts] of [['desktop',{viewport:{width:1440,height:960}}],['mobile',devices['iPhone 13']]]) {
      if (process.env.PILOTSUITE_GALAXY_SCREEN && process.env.PILOTSUITE_GALAXY_SCREEN !== screen) continue;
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
      const waitForBrainReturnFocus=async()=>{
        // The workspace already has a frame-based focus fallback. A visible
        // heading/hash can precede that frame. Require exactly the original
        // focus condition within the existing page timeout, not a sleep.
        await page.locator('#ps-view-title').waitFor();
        await page.waitForFunction(()=>document.activeElement?.id==='ps-view-title');
        assert.equal(await page.evaluate(() => document.activeElement?.id || document.activeElement?.outerHTML.slice(0,200)),'ps-view-title');
      };
      const refresh = () => page.getByRole('button',{name:'HA-Stand neu lesen'}).press('Enter');
      try {
        await page.goto(base);
        const loaded = page.waitForResponse(r => r.url() === base+'api/v1/brain/galaxy');
        loaded.catch(() => {});
        await page.locator('body.ps-workspace-ready').waitFor();
        const sidebar = page.locator('#ps-sidebar');
        const toggle = page.locator('.ps-menu-toggle');
        const zoneSummary=sidebar.locator('.ps-sidebar-zones > summary');
        const zoneLink=sidebar.getByRole('link',{name:mode==='Ingress'?'Zonenübersicht':'Habituszonen',exact:true});
        if (screen === 'mobile') {
          assert.equal(await sidebar.isVisible(),false);
          await toggle.tap();
          await sidebar.waitFor();
          await (mode==='Ingress'?zoneSummary:zoneLink).focus();
          await page.keyboard.press('Escape');
          assert.equal(await sidebar.isVisible(),false);
          assert.equal(await toggle.evaluate(node => node === document.activeElement),true);
          await toggle.tap();
        } else {
          assert.equal(await sidebar.isVisible(),true);
          await sidebar.getByRole('button',{name:'Menü schließen'}).click();
          assert.equal(await sidebar.isVisible(),false);
          await toggle.click();
        }
        if(mode==='Ingress')await zoneSummary.press('Enter');
        assert.equal(await zoneLink.getAttribute('aria-current'),'page');
        await sidebar.locator('.ps-sidebar-settings > summary').press('Enter');
        if(mode==='Ingress'){
          const styx=sidebar.locator('details.ps-sidebar-styx');
          const summary=styx.locator('summary');
          assert.equal(await summary.textContent(),'Styx');
          assert.equal(await styx.getByRole('link',{name:'Chat',exact:true}).isVisible(),false);
          await summary.press('Enter');
          assert.equal(await styx.getByRole('link',{name:'Chat',exact:true}).getAttribute('href'),'chat');
          assert.equal(await styx.getByRole('link',{name:'Zonenauskunft',exact:true}).getAttribute('href'),'#ps-native-styx');
        }else assert.equal(await sidebar.getByRole('link',{name:'Styx',exact:true}).getAttribute('href'),'chat');
        for (const [label, href] of [[mode==='Ingress'?'Automationen':'Zonendokumentation',mode==='Ingress'?'#ps-native-rules':'#ps-documentation'],['PilotSuite & Verbindung','#ps-config'],['Diagnose','maintenance']]) {
          assert.equal(await sidebar.getByRole('link',{name:label,exact:true}).getAttribute('href'),href);
        }
        const brainEntry=sidebar.getByRole('link',{name:'3D-Brain',exact:true});
        assert.equal(await brainEntry.getAttribute('href'),mode==='Ingress'?'#ps-native-brain':'brain');
        // The assertions below exercise the retained read-only map, not the live in-app viewport.
        if(mode==='Ingress')await page.goto(base+'brain');
        else await brainEntry.press('Enter');
        await heading('Logikvisualisierung').waitFor();
        const inventory = await loaded;
        assert.equal(inventory.status(),200);
        assert.equal(inventory.headers()['cache-control'],'no-store');
        const raw = await inventory.text();
        const {zones} = JSON.parse(raw);
        for (const hidden of ['sensor.foreign_private','light.location_only','core-sensor.lux','light.ambiguous','light.disabled']) {
          assert.ok(!raw.includes(hidden),`Unadmitted identity ${hidden}`);
        }
        const map = page.locator('#brain-map-regions');
        const outline = page.locator('#brain-view .brain-cortex');
        await outline.first().waitFor();
        assert.equal(await outline.count(),2,'two projected hemispheres');
        assert.equal(await page.locator('#brain-view .brain-lobe-boundary').count(),2);
        assert.equal(await page.locator('#brain-view .brain-fold').count(),12);
        const geometry = () => outline.evaluateAll(paths => paths.map(path => path.getAttribute('d')).join(''));
        const initial = await geometry();
        assert.match(initial,/Q.+Z/,'closed smoothed contour');
        const touch = await map.locator('button:not([hidden])').first().boundingBox();
        assert.ok(touch.width >= 44 && touch.height >= 44);
        await page.locator('#brain-view [data-camera="ArrowRight"]').click();
        assert.notEqual(await geometry(),initial,'rotate changes projected brain geometry');
        await page.locator('#brain-view [data-camera="reset"]').click();
        assert.equal(await geometry(),initial,'reset restores geometry and stable placement');
        const region = name => page.locator('#brain-zones').getByRole('link',{name,exact:true});
        const activate = locator => screen === 'mobile' ? locator.tap() : locator.press('Enter');
        assert.equal(zones.filter(zone => zone.coverage.status !== 'anchor_only').length,13);
        const anchorOnly = zones.filter(zone => zone.coverage.status === 'anchor_only');
        assert.equal(anchorOnly.length,2);
        for (const zone of anchorOnly) {
          assert.deepEqual(zone.native_assignments, []);
          await region(zone.name).click();
          await text('Zonenanker bestätigt. Mitglieder und native Regeln sind noch nicht eindeutig zugeordnet.').waitFor();
          await page.goBack();
          await text('Ebene 1 · Zonen im 3D-Brain').waitFor();
        }
        assert.equal(await map.locator('button').count(),15, 'all anchors get a 3D placement');
        assert.equal(await page.locator('#brain-zones a').count(),15,'supporting list preserves access to occluded zones');
        assert.equal(await page.locator('.brain-structure').count(),0, 'overview does not draw connections between zones');
        const liveZone = zones.find(zone => zone.name === 'Laborzone 13');
        const liveSensor = liveZone.devices.flatMap(device => device.entities).find(entity => entity.entity_id.startsWith('sensor.'));
        let fixtureLiveRequests = 0;
        let releaseFailure, releaseTrace;
        const showTrace = new Promise(resolve => { releaseTrace = resolve; });
        const selection = 'a'.repeat(64);
        const traceUrl = url => url.pathname.endsWith('/api/v1/brain/reviewed-playback') &&
          url.searchParams.get('selection') === selection;
        await page.route(traceUrl, route => route.fulfill({json:{status:'current', graph:{
          mode:'recording', schema:'pilotsuite-decision-graph/1', events:[
            {kind:'neuron', description:'Fixture sensor'}, {kind:'synapse', description:'Fixture rule'}],
          edges:[{kind:'trace_attested_branch',from:'neuron',to:'synapse'}],
        }}}));
        const showFailure = new Promise(resolve => { releaseFailure = resolve; });
        const liveUrl = url => url.pathname.endsWith('/api/v1/brain/live-signals') &&
          url.searchParams.get('zone') === liveZone.key;
        await page.route(liveUrl, async route => {
          fixtureLiveRequests++;
          if (fixtureLiveRequests === 1) return route.fulfill({json:{status:'pulse', key:liveSensor.key}});
          if (fixtureLiveRequests === 2) {
            await showTrace;
            return route.fulfill({json:{status:'trace_recorded',selection}});
          }
          await showFailure;
          return route.fulfill({status:500, json:{error:'fixture_no_backend'}});
        });
        await activate(map.getByRole('button',{name:'Region Laborzone 13',exact:true}));
        await heading('Laborzone 13').waitFor();
        await text('Blauer Sensorimpuls beobachtet. Kein Regelablauf belegt.').waitFor();
        const liveStatus = page.locator('#brain-live-status');
        const viewport = page.viewportSize();
        const liveBox = await liveStatus.boundingBox();
        assert.ok(liveBox.y < viewport.height, 'live status precedes the camera');
        assert.equal(await page.locator('#brain-live-route').isVisible(), false, 'pulse alone is not a causal path');
        assert.equal(await page.getByRole('button',{name:'Beispiel starten'}).isVisible(),false);
        releaseTrace();
        const liveEdge = page.locator('#brain-live-route .brain-edge');
        await page.locator('#brain-live-route').waitFor();
        assert.equal(await liveEdge.count(),1);
        assert.match(await liveEdge.getAttribute('d'),/^M.+L.+M.+L.+L/,'live receipt draws the directional synapse');
        assert.ok(await liveEdge.evaluate(node => parseFloat(getComputedStyle(node).strokeWidth) >= 5));
        releaseFailure();
        await text('Live-Verbindung nicht verfügbar. Ob es Aktivität gab, ist unbekannt.').waitFor();
        await page.unroute(liveUrl);
        await page.unroute(traceUrl);
        assert.equal(await page.locator('#brain-map-scope').evaluate(e => document.activeElement === e),true);
        await activate(map.getByRole('button',{name:'Entität Laborsensor 13',exact:true}));
        await heading('Laborsensor 13').waitFor();
        await text('13 lx').waitFor();
        await link('Zur Zone').press('Enter');
        const zone13 = zones.find(zone => zone.name === 'Laborzone 13');
        const list = page.locator('#brain-zones');
        const marker = label => map.getByRole('button',{name:`Entität ${label}`,exact:true});
        const choice = label => list.getByRole('link',{name:label,exact:true});
        await marker('Laborsensor 13').waitFor();
        await marker('Laborsensor 13').focus();
        const sensorHint=page.getByRole('tooltip');
        await sensorHint.waitFor();
        assert.match(await sensorHint.innerText(),/Laborsensor 13 · 13 lx · .*Kein Nachweis einer Regelauslösung/);
        await page.keyboard.press('Escape');
        await page.locator('#brain-sensor-hint').waitFor({state:'hidden'});
        assert.equal(await marker('Laborsensor 13').textContent(),'Laborsensor 13');
        assert.equal(await choice('Laborsensor 13').textContent(),'Laborsensor 13');
        if (screen === 'mobile') {
          for (const direction of ['Nord', 'Süd']) {
            const name = `Durchschnittliche Temperatur im Technikraum · Zigbee Klimasensor Gebäude ${direction}`;
            const node = marker(name);
            const visible = await node.evaluate((button, word) => {
              const walk = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
              while (walk.nextNode()) {
                const text = walk.currentNode;
                const start = text.data.lastIndexOf(word);
                if (start < 0) continue;
                const range = document.createRange(); range.setStart(text, start); range.setEnd(text, start + word.length);
                const r = range.getBoundingClientRect(), b = button.getBoundingClientRect();
                return r.width > 0 && r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom;
              }
              return false;
            }, direction);
            assert.ok(visible, `mobile: render ${direction} inside the marker`);
          }
        }
        assert.deepEqual([await marker('Temperatur · Nord').count(), await choice('Temperatur · Nord').count()], [1,1],
          'generated labels must not collide with literal names');
        for (const [label, id, name, value] of [
          ['Temperatur · sensor.temp_n','sensor.temp_n','Temperatur','21 °C'],
          ['Temperatur · Süd','sensor.temp_s','Temperatur','22 °C'],
          ['Feuchte · sensor.rh_a','sensor.rh_a','Feuchte','41 %'],
          ['Feuchte · sensor.rh_b','sensor.rh_b','Feuchte','42 %'],
          ['Leistung · sensor.power_a','sensor.power_a','Leistung','51 W'],
          ['Leistung · sensor.power_b','sensor.power_b','Leistung','52 W'],
        ]) {
          const device = zone13.devices.find(d => d.entities.some(e => e.entity_id === id));
          const entity = device.entities.find(e => e.entity_id === id);
          const href = `#habitus/${zone13.key}/${device.key}/${entity.key}`;
          const button = marker(label), entry = choice(label);
          assert.deepEqual([await button.count(), await entry.count()],[1,1],
            `${screen}: accessible map marker and list link for ${label}`);
          assert.equal(await button.textContent(),label);
          assert.equal(await entry.innerText(),label);
          const [contentHeight, markerHeight] = await button.evaluate(e => [e.scrollHeight, e.clientHeight]);
          assert.ok(contentHeight <= markerHeight,`${screen}: unclipped marker ${label} (${contentHeight} > ${markerHeight})`);
          assert.equal(await entry.getAttribute('href'),href);
          const checkTarget = async () => {
            const card = page.locator('#brain-detail > section');
            await card.getByText(id,{exact:true}).waitFor();
            await card.getByText(value,{exact:true}).waitFor();
            assert.equal(new URL(page.url()).hash,href);
            const active = await card.getByRole('heading',{name,exact:true}).evaluate(e => e === document.activeElement);
            assert.equal(active,true,`focus on ${id}'s card heading`);
            await link('Zur Zone').press('Enter');
            await page.waitForFunction(() => document.activeElement?.id === 'brain-map-scope');
          };
          await (screen === 'mobile' ? button.tap() : button.click());
          await checkTarget();
          for (let tabs = 0; tabs < 40 && !await entry.evaluate(e => e === document.activeElement); tabs++) {
            await page.keyboard.press('Tab');
          }
          assert.equal(await entry.evaluate(e => e === document.activeElement),true,`Tab reaches ${label}`);
          await page.keyboard.press('Enter');
          await checkTarget();
        }
        await link('Zu allen Zonen').press('Enter');
        await text('Alle Habitus-Zonen').waitFor();
        await activate(map.getByRole('button',{name:'Region Laborbüro',exact:true}));
        await heading('Laborbüro').waitFor();
        assert.equal(await map.getByRole('button',{name:'Region Laborbüro',exact:true}).count(),0,
          'Selecting a zone must replace the zone markers with its own entities');
        const expected = zones.find(zone => zone.name === 'Laborbüro').devices.flatMap(device =>
          device.entities.map(entity => `Entität ${entity.name}`));
        assert.deepEqual((await map.getByRole('button').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label')))).sort(),expected.sort());
        assert.ok(await map.locator('[data-node-type=input]').count());
        assert.ok(await map.locator('[data-node-type=output]').count());
        await page.getByRole('heading',{name:'Ausgänge · Gerätezustand'}).waitFor();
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
        const deviceDetail=page.getByRole('region',{name:'Gerätedetail'});
        await deviceDetail.getByText('Quelle: HA-Geräteregistry · Zustände werden pro Entität angezeigt.',{exact:true}).waitFor();
        await deviceDetail.getByText('Bestätigte Entitäten dieses Geräts in der Zone',{exact:true}).waitFor();
        assert.equal(await deviceDetail.getByRole('link',{name:'Nur im Bereich',exact:true}).count(),0);
        assert.equal(await deviceDetail.getByRole('link',{name:'Deaktivierte Leuchte',exact:true}).count(),0);
        const sensorFromDevice=deviceDetail.getByRole('link',{name:'Laborhelligkeit',exact:true});
        const sensorURL=new URL(await sensorFromDevice.getAttribute('href'),page.url()).href;
        await activate(sensorFromDevice);
        await page.waitForURL(sensorURL);
        await heading('Laborhelligkeit').waitFor();
        await link('Zum Gerät').press('Enter');
        await deviceDetail.getByRole('heading',{name:'Laborgerät',exact:true}).waitFor();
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
        assert.equal(await heading('Laborhelligkeit').evaluate(e=>e===document.activeElement),true);
        const historyButton=page.getByRole('button',{name:'Letzte 24 Stunden anzeigen'});
        await historyButton.waitFor();
        const lux=zones.find(z=>z.name==='Laborbüro').devices.flatMap(d=>d.entities).find(e=>e.name==='Laborhelligkeit');
        await page.route('**/api/v1/brain/sensor-history?**',async req=>{
          const query=new URL(req.request().url()).searchParams;
          assert.equal(query.get('zone'),zones.find(z=>z.name==='Laborbüro').key);
          assert.equal(query.get('member'),lux.key);
          assert.equal(req.request().headers()['x-pilotsuite-brain'],'1');
          await req.fulfill({json:{status:'current',start:100,end:86500,unit:'lx',points:[[100,20],[140,25],[160,null],[180,22]]}});
        });
        await historyButton.click();
        const chart=page.locator('svg.brain-history-chart');
        await chart.waitFor();
        assert.equal(await chart.locator('polyline').count(),1);
        assert.equal(await chart.locator('circle').count(),1);
        await text('Home Assistant Recorder · Lücken werden nicht verbunden.').waitFor();
        assert.equal(reads.length,1);
        const bookmark = page.url();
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
        const replay = page.locator('#brain-demo');
        assert.equal(await replay.getByRole('button',{name:'Beispiel starten'}).isVisible(),false);
        await replay.locator('summary').click();
        await replay.getByText('Laborbeispiel zur Präsenz. Keine Aufzeichnung aus deinem Haus und kein Live-Zustand.').waitFor();
        const response = page.waitForResponse(r => r.url() === base+'api/v1/brain/decision-demo');
        await activate(replay.getByRole('button',{name:'Beispiel starten'}));
        const demo = await response;
        assert.equal(demo.status(),200);
        assert.equal(demo.headers()['cache-control'],'no-store');
        const graph = await demo.json();
        assert.equal(graph.mode,'simulation');
        assert.equal(graph.cluster.theme,'presence');
        assert.equal(graph.output_effect,'unconfirmed');
        const phases = [
          ['Sensorimpuls (S)', 'has-sensor', /has-trace|has-device/],
          ['Regelzweig (R)', 'has-trace', /has-device/],
          ['Gerätemeldung (G)', 'has-device', /never-matches/],
        ];
        for (const [phase, expectedClass, forbidden] of phases) {
          await replay.getByRole('status').filter({hasText:phase}).waitFor();
          assert.match(await replay.getAttribute('class'),new RegExp(expectedClass));
          assert.doesNotMatch(await replay.getAttribute('class'),forbidden);
          const edge = replay.locator('.brain-edge');
          if (phase === 'Sensorimpuls (S)') {
            assert.equal(await edge.count(),0,'sensor alone cannot draw a path');
          } else {
            assert.equal(await edge.count(),1,'only a single sensor-to-rule path is shown');
            assert.match(await edge.getAttribute('d'),/^M.+L.+M.+L.+L/,'proved path has a direction arrow');
          }
          if (phase !== 'Gerätemeldung (G)') await activate(replay.getByRole('button',{name:'Nächster Beleg'}));
        }
        assert.equal(await replay.locator('.brain-edge').count(),1,'device has no causal edge');
        await activate(replay.getByRole('button',{name:'Beispiel wiederholen'}));
        assert.doesNotMatch(await replay.getAttribute('class'),/has-trace|has-device/);
        assert.equal(await replay.locator('.brain-edge').count(),0,'reset removes the proved path');
        assert.equal(await replay.getByRole('listitem').count(),1);
        assert.equal((await page.request.get(base+'api/v1/brain/decision-demo?mode=live')).status(),400);
        assert.equal(await page.getByRole('link',{name:'Styx öffnen',exact:true}).getAttribute('href'),'styx');
        const styxFrame = page.locator('iframe[title="Styx · Hauschat"]');
        assert.equal(await styxFrame.getAttribute('src'),'chat#chat-dialog');
        assert.equal(await styxFrame.getAttribute('referrerpolicy'),'no-referrer');
        await styxFrame.scrollIntoViewIfNeeded();
        await styxFrame.contentFrame().getByRole('textbox',{name:'Deine Nachricht'}).waitFor();
        const nestedChat = await page.frames().find(frame => frame.url() === base+'chat#chat-dialog');
        assert.ok(nestedChat,'Styx shares the current Ingress, not an external or unscoped chat');
        assert.equal(await nestedChat.evaluate(() => document.referrer),'');
        assert.deepEqual(writes,[]);
        assert.deepEqual(errors,[]);
        const denied = await page.request.get(base+'api/v1/brain/galaxy?entity_id=sensor.foreign_private');
        assert.equal(denied.status(),400);
        assert.deepEqual(await denied.json(),{source_status:'invalid_selection',zones:[]});
        await page.getByRole('link',{name:'Zur Übersicht',exact:true}).click();
        await page.waitForURL(base+(mode==='Ingress'?'#ps-native-zones':'#ps-cockpit'));
        await waitForBrainReturnFocus();
        if(screen === 'mobile') {
          assert.equal(await sidebar.isVisible(),false);
          await toggle.tap();
        }
        const settingsBranch=sidebar.locator('.ps-sidebar-settings');
        if(!await settingsBranch.evaluate(details=>details.open))await settingsBranch.locator('summary').press('Enter');
        await settingsBranch.getByRole('link',{name:'PilotSuite & Verbindung',exact:true}).click();
        await heading('Einstellungen').waitFor();
        const settings = page.getByRole('region',{name:'Einstellungen in PilotSuite'});
        assert.equal(await settings.getByRole('link',{name:'Styx',exact:true}).getAttribute('href'),'chat#styx-settings');
        assert.equal(await settings.getByRole('link',{name:'Sicherungen',exact:true}).getAttribute('href'),'maintenance#maintenance-backups');
        const diagnosis=settings.getByRole('link',{name:'Diagnose',exact:true});
        if(screen === 'mobile') assert.equal(await sidebar.isVisible(),false);
        if(mode==='Ingress'){
          assert.equal(await diagnosis.count(),0);
          if(screen==='mobile')await toggle.tap();
          assert.equal(await settingsBranch.getByRole('link',{name:'Diagnose',exact:true}).count(),0,'Diagnose ist ein eigener Menübereich');
          const menuDiagnosis=sidebar.getByRole('navigation',{name:'Arbeitsbereiche',exact:true}).locator(':scope > a').filter({hasText:/^Diagnose$/});
          assert.equal(await menuDiagnosis.count(),1);
          await menuDiagnosis.waitFor();
          assert.equal(await menuDiagnosis.getAttribute('href'),'maintenance');
          assert.equal(await menuDiagnosis.getAttribute('target'),null);
          const settingsUrl=page.url();
          await page.evaluate(()=>window.psGalaxyDiagnosisSameDocument=true);
          await menuDiagnosis.click();
          const diagnostic=page.getByRole('region',{name:'Diagnose',exact:true});
          await diagnostic.waitFor();
          assert.equal(await diagnostic.locator('iframe').evaluate(el=>el.src),new URL('maintenance',base).href);
          await diagnostic.frameLocator('iframe').getByRole('heading',{name:'Versionen & Speicherpunkte',exact:true}).waitFor();
          await diagnostic.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();
          await diagnostic.waitFor({state:'hidden'});
          assert.equal(page.url(),settingsUrl);
          assert.equal(await page.evaluate(()=>window.psGalaxyDiagnosisSameDocument),true);
          assert.equal(page.context().pages().length,1);
          await heading('Einstellungen').waitFor();
          if(screen==='mobile')assert.equal(await sidebar.isVisible(),false);
        }else assert.equal(await diagnosis.getAttribute('href'),'maintenance');
        await page.goBack();
        await heading('Habituszonen').waitFor();

        await page.goto(base+'brain');
        await page.locator('#brain-view .brain-cortex').first().waitFor();
        await text('Ebene 1 · Zonen im 3D-Brain').waitFor();
        const spatial = map.locator('button:not([hidden])').first();
        const chosenKey = await spatial.getAttribute('data-brain-key');
        if (screen === 'mobile') {
          const cdp = await page.context().newCDPSession(page);
          await spatial.scrollIntoViewIfNeeded();
          const hit = await spatial.boundingBox();
          const stage = await page.locator('#brain-view .brain-figure').boundingBox();
          const x = hit.x+hit.width/2, y = hit.y+hit.height/2, dir = x < stage.x+stage.width/2 ? 1 : -1;
          const touches = delta => [{id:1,x,y},{id:2,x:x+dir*delta,y}];
          await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:touches(34)});
          await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:touches(70)});
          await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
          await cdp.detach();
        } else {
          await spatial.press('+');
        }
        await page.waitForURL(base+'brain#habitus/'+chosenKey);
        await text('Ebene 2 · Geräte, Sensoren und Regeln der Zone').waitFor();
        await page.locator('#brain-view [data-camera="-"]').click();
        await page.waitForURL(base+'brain#habitus');
        await text('Ebene 1 · Zonen im 3D-Brain').waitFor();
        await page.evaluate(() => window.scrollTo(0,0));

        if(mode==='root'&&screen==='desktop'){
          // Deterministically model a browser which loses the earliest
          // title.focus() and only runs the already-existing fallback later.
          // Keep the genuine native focus API for subsequent calls; hold
          // frames until the test explicitly releases them. No fixed sleeps.
          await page.addInitScript(()=>{
            if(location.hash!=='#logic-visualization')return;
            const nativeFocus=HTMLElement.prototype.focus, nativeFrame=window.requestAnimationFrame.bind(window);
            const state={missed:0,held:0,released:false,flushed:0},queue=[];
            window.__psDelayedReturn=state;
            HTMLElement.prototype.focus=function(...args){
              if(this.id==='ps-view-title'&&!state.missed){state.missed=1;return;}
              return nativeFocus.apply(this,args);
            };
            window.requestAnimationFrame=callback=>nativeFrame(time=>{
              if(state.missed&&!state.released){queue.push(callback);state.held++;return;}
              callback(time);
            });
            state.release=()=>{
              state.released=true;
              for(const callback of queue.splice(0))nativeFrame(time=>{try{callback(time);}finally{state.flushed++;}});
            };
          });
          const holdBrainReturn=async()=>{
            await page.getByRole('link',{name:'Zur Übersicht',exact:true}).click();
            await page.waitForURL(base+'#ps-cockpit');
            await page.locator('#ps-view-title').waitFor();
            await page.waitForFunction(()=>window.__psDelayedReturn?.missed===1&&window.__psDelayedReturn.held>0);
            assert.equal(await page.evaluate(()=>document.activeElement===document.body),true,'heading is visible before a delayed real focus');
          };
          // Positive: release the real fallback, require the exact focus.
          await holdBrainReturn();
          await page.evaluate(()=>window.__psDelayedReturn.release());
          await waitForBrainReturnFocus();
          // Negative: if the real fallback never runs, the SAME condition
          // must fail at the existing timeout; do not make a heading-only
          // wait sufficient. If the person meanwhile focuses another
          // control, releasing old frames must not steal that focus.
          await page.goto(base+'brain');
          await page.getByRole('heading',{name:'Logikvisualisierung',exact:true}).waitFor();
          await holdBrainReturn();
          await assert.rejects(waitForBrainReturnFocus(),/Timeout/);
          assert.equal(await page.evaluate(()=>document.activeElement===document.body),true);
          const newFocus=page.locator('.ps-menu-toggle');
          await newFocus.focus();
          await page.evaluate(()=>window.__psDelayedReturn.release());
          await page.waitForFunction(()=>window.__psDelayedReturn.flushed===window.__psDelayedReturn.held);
          assert.equal(await newFocus.evaluate(el=>document.activeElement===el),true,'a later focus choice must not be overwritten');
          assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
          console.log('root desktop: delayed real focus, missing focus rejects, later user focus retained');
        }

        console.log(`${mode} ${screen}: PASS, ${reads.length} reads, no writes`);
      } finally {await page.close();}
    }
  } finally {
    try {if (browser) await browser.close();}
    finally {proc.stdin.end(); const [code] = await exit; clearTimeout(deadline); await rm(dir,{recursive:true,force:true}); assert.equal(code,0);}
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
