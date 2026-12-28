// Real stock app and browser through a loopback Ingress prefix; no HA credentials.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const {chromium, webkit, devices} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

// Legacy evidence projection and actual owning App are distinct surfaces.
// This tokenless fixture can exercise only the root diagnostic comparator and
// the denied canonical Ingress. The authorized owning-HA browser fixture
// remains the independent positive test of direct App inventory and actions.
async function assertNavigation(page, ingress) {
  assert.equal(ingress,/^\/api\/hassio_ingress\/[A-Za-z0-9_-]+\/$/.test(new URL(page.url()).pathname));
  if (await page.locator('.ps-menu-toggle[aria-expanded=false]').isVisible()) await page.locator('.ps-menu-toggle').click();
  const mainNav=page.getByRole('navigation',{name:'Arbeitsbereiche'});
  assert.equal(await mainNav.count(),1);
  const mainLinks=mainNav.locator(':scope > a:visible');
  const mainBranches=mainNav.locator(':scope > details > summary:visible');
  assert.deepEqual((await mainLinks.allTextContents()).map(text=>text.trim()),ingress
    ? ['3D-Brain','Automationen','Szenen','Diagnose'] : ['Habituszonen','3D-Brain','Zonendokumentation','Styx','Diagnose']);
  const diagnosis=mainNav.getByRole('link',{name:'Diagnose',exact:true});
  assert.equal(await diagnosis.count(),1);
  assert.equal(await diagnosis.getAttribute('href'),'maintenance');
  assert.equal(await diagnosis.getAttribute('target'),null);
  assert.deepEqual(await mainBranches.allTextContents(),ingress?['Habitus-Zonen','Zonen-Editor','Styx','Einstellungen']:['Einstellungen']);
  const rows=await mainLinks.evaluateAll(links=>links.map(link=>{
    const style=getComputedStyle(link), box=link.getBoundingClientRect();
    return {direction:style.flexDirection,height:box.height,align:style.alignItems};
  }));
  assert.ok(rows.every(row=>row.direction==='row'&&row.height>=44&&row.align==='center'),
    'the navigation drawer keeps labels centered vertically in touch-sized rows');
  if(ingress){
    // Preserve the canonical rule-route identity independently of its label.
    const automation=mainNav.getByRole('link',{name:'Automationen',exact:true});
    assert.equal(await automation.count(),1);
    assert.equal(await automation.getAttribute('href'),'#ps-native-rules');
    const scenes=mainNav.getByRole('link',{name:'Szenen',exact:true});
    assert.equal(await scenes.count(),1);
    assert.equal(await scenes.getAttribute('href'),'#ps-native-scenes');
    assert.ok(await mainBranches.evaluateAll(rows=>rows.every(row=>row.getBoundingClientRect().height>=44)));
    const styxGroup=mainNav.locator('.ps-sidebar-styx');
    assert.equal(await styxGroup.count(),1);
    await styxGroup.locator('summary').press('Enter');
    await styxGroup.getByRole('link',{name:'Chat',exact:true}).waitFor();
    await styxGroup.getByRole('link',{name:'Zonenauskunft',exact:true}).waitFor();
    await styxGroup.locator('summary').press('Enter');
    const zones=mainNav.locator('.ps-sidebar-zones');
    const zoneEditor=mainNav.locator('.ps-sidebar-zone-editor');
    assert.equal(await zones.getByRole('link',{name:'Zonenübersicht',exact:true}).isVisible(),false);
    await zones.locator('summary').press('Enter');
    await zones.getByRole('link',{name:'Zonenübersicht',exact:true}).waitFor();
    await zoneEditor.locator('summary').press('Enter');
    await zoneEditor.getByRole('link',{name:'Habitus-Zonen öffnen',exact:true}).waitFor();
    // This synthetic inventory fixture has not authenticated a Home Assistant admin.
    // Positive native label navigation is covered by the authenticated App Ingress fixture.
    const labels=zoneEditor.locator('a').filter({hasText:'Labels verwalten'});
    assert.equal(await labels.count(),1);
    assert.equal(await labels.isVisible(),false);
    assert.equal(await labels.getAttribute('href'),null);
  }
  const side=page.getByRole('complementary',{name:'PilotSuite Navigation'});
  assert.equal(await side.count(),1);
  for(const [name,href] of [['Dokumentation','dokumentation'],['Swagger','swagger']]){
    const link=side.getByRole('link',{name,exact:true});
    await link.waitFor();
    assert.equal(await link.getAttribute('href'),href);
  }
  if (await page.locator('.ps-menu-close').isVisible()) await page.locator('.ps-menu-close').click();
}

async function assertOwnerlessIngress(page, base, paths, errors, transport) {
  const host=page.locator('#ps-native-workspace');
  const cockpit=page.locator('#ps-cockpit');
  const note='Die bestehende Home-Assistant-Sitzung oder der aktuelle Zonenbestand konnte nicht bestätigt werden. Es wird keine zweite Anmeldung geöffnet.';
  const retry=host.getByRole('button',{name:'Bestehende HA-Sitzung erneut prüfen',exact:true});
  const settings=host.getByRole('link',{name:'PilotSuite & Verbindung',exact:true});
  const neutral=async()=>{
    await page.waitForURL(base+'#ps-native-zones');
    await host.getByText(note,{exact:true}).waitFor();
    await retry.waitFor();
    assert.deepEqual(await host.getByRole('button').allTextContents(),['Bestehende HA-Sitzung erneut prüfen']);
    assert.deepEqual(await host.getByRole('link').allTextContents(),['PilotSuite & Verbindung']);
    assert.equal(await settings.getAttribute('href'),'#ps-config');
    assert.equal(await page.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).count(),0);
    assert.equal(await page.locator('a[href="/pilotsuite-zone"]').count(),0);
    assert.equal(await cockpit.isVisible(),false);
    assert.equal(await page.locator('ps-zone-action').count(),0);
    assert.equal(new URL(page.url()).hash,'#ps-native-zones');
  };
  await neutral();
  await assertNavigation(page,true);
  // Deliberate retry must retire the old status and return to the same neutral
  // route, not invent authority, open OAuth, or mount the root projection.
  const previous=await retry.elementHandle();
  await retry.click();
  await previous.waitForElementState('hidden');
  await neutral();
  await settings.click();
  const connection=page.locator('#ps-connection-settings');
  await connection.getByRole('heading',{name:'Verbindung und Freigaben',exact:true}).waitFor();
  assert.equal(new URL(page.url()).hash,'#ps-config');
  assert.equal(await page.getByRole('link',{name:'Gespeicherte PilotSuite-Profile',exact:true}).count(),0);
  assert.equal(await cockpit.isVisible(),false);
  await connection.getByRole('link',{name:'Habituszonen öffnen',exact:true}).click();
  await neutral();
  // Old hash is an alias for the denied canonical App, not a bypass to local
  // profiles. The root comparator below retains those read-only assertions.
  await page.goto(base+'#ps-cockpit');
  await neutral();
  assert.deepEqual(transport,{popups:0,sockets:0});
  assert(paths.every(row=>row.method==='GET'&&row.url.startsWith(base)));
  assert(!paths.some(row=>/\/(?:auth\/(?:authorize|token)|api\/websocket|api\/v1\/(?:habitus-inventory|native-session-handoff))(?:[/?#]|$)/.test(new URL(row.url).pathname)),
    'Ownerless Ingress cannot issue OAuth, HA inventory or session-handoff requests');
  assert.deepEqual(errors,[]);
}

async function exercise(directory, phase) {
  const seeded=['seeded','fraction','mismatch'].includes(phase);
  const py = spawn(process.env.PYTHON || 'python3', [path.join(__dirname, 'stock_entry_browser_fixture.py'), directory, phase], {
    env: {PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR,
      PYTHONDONTWRITEBYTECODE: '1', PYTHONPATH: path.join(__dirname, '..', 'pilotsuite'),
      PILOTSUITE_TEST_SYNTHETIC_INVENTORY_OWNER: '1',
      PILOTSUITE_TEST_NATIVE_ZONE_ENTRY: process.argv.includes('--native-zone-entry')?'1':'0'},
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
    const isWebKit=process.env.PILOTSUITE_BROWSER_ENGINE==='webkit';
    browser = await (isWebKit?webkit:chromium).launch({executablePath:isWebKit?process.env.PILOTSUITE_WEBKIT_PATH:process.env.PILOTSUITE_CHROMIUM});
    const viewports = [['Desktop', {viewport:{width:1440,height:960}}], ['iPhone 13', devices['iPhone 13']]];
    // Always retain both canonical denied Ingress and root comparator; do not
    // route the authorized read-only synthetic projection through a fake HA owner.
    const bases = process.argv.includes('--menu-help') ? [workspace] : [workspace,root];
    const ruleCounts=async()=>{
      const reply=once(lines,'line');py.stdin.write('rule-counts\n');return JSON.parse((await reply)[0]);
    };
    for (const base of bases) for (const [label, opts] of viewports) {
      const page = await browser.newPage({...opts, serviceWorkers:'block'});
      page.setDefaultTimeout(5000);
      const paths = [], errors = [], transport={popups:0,sockets:0};
      page.on('popup',()=>transport.popups++);
      page.on('websocket',()=>transport.sockets++);
      await page.route('**/*', route => {
        const req = route.request();
        paths.push({method:req.method(),url:req.url()});
        return req.method() === 'GET' && req.url().startsWith(base) ? route.continue() : route.abort();
      });
      page.on('pageerror', err => errors.push(err.message));
      if(phase==='routine-review'){
        await page.route(new URL('api/v1/habitus-inventory',base).href,async route=>{
          const response=await route.fetch();
          if(!response.ok())return route.fulfill({response});
          const data=await response.json(),sample=data.items.find(z=>z.anchor_id==='binary_sensor.office_anchor');
          assert(sample);
          const layouts=['light','media_player','climate','cover','switch','fan','binary_sensor','sensor'];
          const extras=Array.from({length:12},(_,i)=>{
            const anchor='binary_sensor.synthetic_'+i,area='test_area_'+i, domain=layouts[i%layouts.length];
            const baseEntity=sample.physical_inventory.entities.find(e=>e.id==='light.tagged');
            const entities=[{...baseEntity,id:domain+'.test_'+i,name:'Testgerät '+i,area_id:area,
              native_review:i%2===0,reading_status:'reported',reading:{state:i%2?'off':'on'}}];
            return {...sample,anchor_id:anchor,area_id:area,area_name:'Testzone '+i,name:'Testzone '+i,
              covered_area_ids:[area],covered_subareas:[],physical_inventory:{...sample.physical_inventory,entities,devices:[]}};
          });
          data.items=[sample,...extras];data.total=data.items.length;
          await route.fulfill({response,json:data});
        });
      }
      try {
        const retainedCockpit=base+'#ps-cockpit';
        await page.goto(phase==='fresh'&&!process.argv.includes('--published')?base:retainedCockpit);
        await page.locator('body.ps-workspace-ready').waitFor();
        await page.getByRole('heading', {name:'Habituszonen', exact:true}).waitFor();
        if(process.argv.includes('--menu-help')){
          const sidebar=page.getByRole('complementary',{name:'PilotSuite Navigation'});
          const menu=page.locator('.ps-menu-toggle');
          const reveal=async()=>{if(await menu.getAttribute('aria-expanded')==='false')await menu.click();};
          await page.evaluate(()=>window.psUtilitySameDocument=true);
          for(const [name,route,title] of [
            ['Dokumentation','dokumentation','PilotSuite · Dokumentation'],
            ['Swagger','swagger','PilotSuite · Swagger'],
          ]){
            await reveal();
            await sidebar.getByRole('navigation',{name:'Arbeitsbereiche',exact:true}).waitFor();
            const utility=sidebar.getByRole('navigation',{name:'Wiki und API',exact:true});
            const entry=utility.getByRole('link',{name,exact:true});
            await entry.waitFor();
            assert.equal(await sidebar.getByRole('link',{name,exact:true}).count(),1);
            assert.equal(await entry.getAttribute('href'),route);
            assert.ok(await entry.evaluate(el=>el.getBoundingClientRect().height>=44));
            await entry.click();
            const dialog=page.getByRole('dialog',{name,exact:true});
            await dialog.waitFor();
            await dialog.frameLocator('iframe').getByRole('heading',{name:title,exact:true}).waitFor();
            await dialog.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();
            await dialog.waitFor({state:'hidden'});
            assert.equal(await page.evaluate(()=>window.psUtilitySameDocument),true);
            const returnControl=await menu.getAttribute('aria-expanded')==='false'?menu:entry;
            assert.equal(await returnControl.evaluate(el=>document.activeElement===el),true);
          }
          assert.deepEqual(errors,[]);
          assert(paths.every(row=>row.method==='GET'&&row.url.startsWith(base)));
          console.log(label+': Wiki and Swagger visible in one named App menu; both return to same document and control');
          continue;
        }
        if(base===workspace){
          await assertOwnerlessIngress(page,base,paths,errors,transport);
          console.log(`ownerless Ingress / ${label} / ${phase}: retry, settings, old hash stay on one denied App; zero OAuth, HA inventory reads, popups, sockets or writes`);
          continue;
        }
        assert.equal(base,root);
        await page.locator('#ps-cockpit').waitFor();
        assert.equal(await page.locator('#ps-native-workspace').isVisible(),false);
        if(process.argv.includes('--counterexample')) {
          const card=page.locator('#ps-zone-grid article').filter({has:page.getByRole('heading',{name:'Manuelles Laborprofil',exact:true})});
          const open=card.getByRole('button',{name:'Zone öffnen',exact:true});
          const id=await open.getAttribute('data-ps-zone');
          await open.press('Enter');
          const brief=page.getByRole('region',{name:'Alltagsbrief'});
          const read=brief.getByRole('button',{name:'Alltagsbrief lesen',exact:true});
          const routeUrl=new URL(`api/v1/zones/${id}/daily-brief`,base).href;
          const stamp='2026-11-20T10:05:04Z';
          const refs={trigger:'test-trigger',trace:'test-trace',expectation:'test-soll',report:'test-meldung'};
          const otherRefs={trigger:'anderer-ausloeser',trace:'andere-regelspur',expectation:'anderes-soll',report:'andere-meldung'};
          const common={target:'light.tagged',expected:'off',selected_at:stamp,reported_at:stamp,source_refs:refs};
          let scenario='matched';
          await page.route(routeUrl,async route=>{
            const response=await route.fetch();
            if(!response.ok())return route.fulfill({response});
            const data=await response.json();
            const counterexample=scenario==='matched'?{status:'matched',reported_at:stamp,source_refs:otherRefs}:{status:'not_observed'};
            data.passive=scenario==='interrupted'?{status:'source_interrupted'}:{status:'sampled',day_utc:'2026-11-20',
              coverage:{catalogued:2,assessable:2,deviations:1},cases:[{...common,status:'deviation',reported:'on',counterexample},
                {...common,status:'matched',reported:'off',source_refs:otherRefs}]};
            await route.fulfill({response,json:data});
          });
          await read.press('Enter');
          await brief.getByText('Abweichung belegt',{exact:true}).waitFor();
          await brief.getByText(/^Gegenbeleg im selben Belegfenster:/).waitFor();
          await brief.getByText('Quellen zum Gegenbeleg: Auslöser anderer-ausloeser · Regelspur andere-regelspur · Soll anderes-soll · Meldung andere-meldung.',{exact:true}).waitFor();
          await brief.getByText('Meldung stimmt mit Soll überein',{exact:true}).waitFor();
          scenario='not_observed';await read.press('Enter');
          await brief.getByText('Kein Gegenbeleg in dieser Stichprobe.',{exact:true}).waitFor();
          assert.equal(await brief.getByText(/^Gegenbeleg im selben Belegfenster:/).count(),0);
          scenario='interrupted';await read.press('Enter');
          await brief.getByText(/Belegquelle beim Lesen unterbrochen/).waitFor();
          assert.equal(await brief.getByText(/Abweichung belegt|Gegenbeleg/).count(),0);
          assert.deepEqual(errors,[]);
          console.log(`counterexample / ${base===root?'Root':'Ingress'} / ${label}: passage, missing sample and withdrawal`);
        } else if(phase === 'routine-review') {
          const endpoint=new URL('api/v1/habitus-routine-review?zone=binary_sensor.office_anchor',base).href;
          const answer=page.getByRole('button',{name:'Neue Routinen prüfen',exact:true});
          let fixture='reviewable', count=0;
          // Real workspace and native rule lookup; use synthetic reviewed evidence,
          // without binding private data or creating a local profile in this test.
          await page.route(endpoint,route=>{
            assert.equal(route.request().method(),'GET');
            count++;
            if(fixture==='changed')return route.fulfill({status:409,json:{status:'binding_changed',execution_allowed:false}});
            return route.fulfill({json:{status:'current',execution_allowed:false,reviews:[{
              status:fixture,period:'morning',input_id:'binary_sensor.office_anchor',output_id:'light.tagged',
              question:'Soll eine Routine geprüft werden?',cohorts:{earlier:{manual_on:4},later:{manual_on:2}}
            }]}});
          });
          await page.locator('button[data-room="binary_sensor.office_anchor"]').press('Enter');
          const rooms=page.locator('.ps-rooms');
          await rooms.getByText('Auf einen Blick',{exact:true}).waitFor();
          await rooms.locator('[data-summary-member="light.tagged"]').waitFor();
          assert.equal(await rooms.locator('a[href*="pilotsuite-zone"]').count(),0);
          assert.equal(await rooms.locator('.ps-room-inventory').evaluate(e=>e.open),false);
          await rooms.getByRole('button',{name:'Zonenlogik ansehen',exact:true}).press('Enter');
          await answer.press('Enter');
          await page.getByText('Morgen · Laborbüro → Direkt markierte Leuchte: Soll eine Routine geprüft werden? 4 frühere und 2 spätere bestätigte Tage.',{exact:true}).waitFor();
          assert.equal(count,1);
          fixture='insufficient_evidence';await answer.press('Enter');
          await page.getByText('Kein ausreichend belegter neuer Vorschlag.',{exact:true}).waitFor();
          assert.equal(await page.getByText(/Soll eine Routine geprüft werden/).count(),0);
          fixture='changed';await answer.press('Enter');
          await page.getByText('Belegstand nicht bestätigt.',{exact:true}).waitFor();
          assert.equal(count,3);
          await rooms.getByRole('button',{name:'Zurück zu den Geräten',exact:true}).press('Enter');
          const restoreList=async()=>{
            const back=rooms.getByRole('button',{name:'← Alle Zonen',exact:true});
            if(await back.isVisible())await back.press('Enter');
          };
          for(let i=0;i<12;i++){
            await restoreList();
            const tile=rooms.locator('button[data-room="binary_sensor.synthetic_'+i+'"]');
            await tile.press('Enter');
            assert.equal(await rooms.getAttribute('data-chosen'),'binary_sensor.synthetic_'+i);
            await rooms.getByRole('heading',{name:'Testzone '+i,exact:true}).waitFor();
            await rooms.locator('[data-summary-member]').getByText('Testgerät '+i,{exact:true}).waitFor();
            await rooms.getByText('Geräte und Messwerte im Detail',{exact:true}).press('Enter');
            const row=rooms.locator('[data-member]').filter({hasText:'Testgerät '+i});
            await row.waitFor();
            assert.match(await row.innerText(),/Bedienung hier noch nicht verfügbar|Nur Anzeige|Native PilotSuite-Bedienung in HA nicht verfügbar/);
            assert.equal(await row.locator('a').count(),0);
          }
          await restoreList();
          console.log(`routine-review / ${base===root?'Root':'Ingress'} / ${label}: positive, insufficient and revoked review, no writes`);
        } else if(phase === 'control-read-only') {
          const inventoryUrl=new URL('api/v1/habitus-inventory',base).href;
          await page.getByText('Bestand und Diagnose',{exact:true}).press('Enter');
          const zone=page.locator('details.ps-habitus-branch[data-anchor-id="binary_sensor.office_anchor"]');
          await zone.locator(':scope > summary').press('Enter');
          const reads=()=>paths.filter(entry=>entry.url===inventoryUrl).length;
          const before=reads();
          assert.equal(before,1);
          for(const [name,state] of [['Direkt markierte Leuchte','Aus'],['Laborsteckdose','Nicht verfügbar']]){
            const opener=zone.getByText(`Entitätsdetail: ${name}`,{exact:true});
            await opener.press('Enter');
            const detail=opener.locator('..');
            await detail.getByText(`Lesebefund: ${state} · direkte HA-Zuordnung`,{exact:true}).waitFor();
            await detail.getByText(/^Schalten nicht verfügbar\./).waitFor();
            assert.match(await detail.innerText(),/HA-Zonen erneut lesen.*keinen Schaltauftrag/s);
            assert.equal(await detail.locator('button,input,form').evaluateAll(nodes=>nodes.every(node=>
              node.tagName==='BUTTON' && node.textContent==='Zurück zum Hinweis' && node.hidden)),true);
          }
          const sensor=zone.getByText('Entitätsdetail: Laborgrenzwert',{exact:true});
          await sensor.press('Enter');
          assert.equal(await sensor.locator('..').getByText(/^Schalten nicht verfügbar\./).count(),0);
          assert.equal(reads(),before,'opening read-only details must not trigger a retry or refresh');
          const response=page.waitForResponse(r=>r.url()===inventoryUrl);
          await page.getByRole('button',{name:'HA-Zonen erneut lesen',exact:true}).press('Enter');
          assert.equal((await response).status(),200);
          assert.equal(reads(),before+1);
          assert(paths.every(x=>x.method==='GET'&&x.url.startsWith(base)));assert.deepEqual(errors,[]);
          console.log(`control-read-only / ${base===root?'Root':'Ingress'} / ${label}: light and switch explicitly read-only; only one manual inventory GET`);
        } else if(phase === 'status-list') {
          const disclosure=page.locator('details[data-ps-inventory-secondary]>summary');
          await disclosure.waitFor();
          assert.equal(await disclosure.evaluate(el=>el.parentElement.open),false,'do not render a second zone overview by default');
          await disclosure.press('Enter');
          const title=page.getByRole('heading',{name:'Statusliste · Alle Zonen'});
          await title.waitFor();
          const hint=page.getByRole('heading',{name:'Was braucht Aufmerksamkeit?'});
          assert(await title.evaluate((el,other)=>Boolean(el.compareDocumentPosition(other)&Node.DOCUMENT_POSITION_FOLLOWING),await hint.elementHandle()));
          const zone=page.locator('[data-anchor-id="binary_sensor.office_anchor"]');
          const row=zone.locator(':scope > summary');
          for(const [key,value] of [['devices','Geräte: 1'],['automations','Automationen: 1'],['scripts','Skripte: 1']]){
            assert.equal(await row.locator(`[data-coverage="${key}"]`).innerText(),value);
          }
          const inventory=await page.request.get(new URL('api/v1/habitus-inventory',base).href);
          const office=(await inventory.json()).items.find(x=>x.anchor_id==='binary_sensor.office_anchor');
          assert(!office.physical_inventory.entities.find(x=>x.id==='sensor.device_part').relations.some(r=>r.kind==='native_membership'));
          assert.equal(await row.locator('[data-coverage="entities"]').innerText(),`Entitäten: ${office.member_coverage.entities}`);
          await row.getByText('Helligkeit: 0 lx',{exact:true}).waitFor();
          await row.getByText('· HA-Präsenzanker: Aus',{exact:true}).waitFor();
          assert.equal(await page.locator('[data-anchor-id="binary_sensor.conflict_anchor"] > summary').getByText(/HA-Präsenzanker/).count(),0);
          await row.getByText('Feuchte: Nicht verfügbar',{exact:true}).waitFor();
          const other=page.locator('[data-anchor-id="binary_sensor.store_anchor"] > summary');
          await other.press('Enter');assert.equal(await other.evaluate(el=>el.parentElement.open),true);
          await other.press('Enter');await row.press('Enter');
          for(const [name,state] of [['Direkt markierte Leuchte','Aus'],['Fehlende Meldung','Keine Meldung'],['Unbekannter Messwert','Unbekannt'],['Vorhandener Timer','Läuft']]){
            const opener=zone.getByText(`Entitätsdetail: ${name}`,{exact:true});
            await opener.press('Enter');
            await opener.locator('..').getByText(`Lesebefund: ${state} · direkte HA-Zuordnung`,{exact:true}).waitFor();
            assert.doesNotMatch(await opener.locator('..').innerText(),/00:07:00/);
            await opener.press('Enter');
          }
          await zone.locator('.ps-habitus-physical > summary').press('Enter');
          await zone.locator('.ps-habitus-physical summary').filter({hasText:/Gerät · Laborgerät/}).press('Enter');
          await zone.getByRole('button',{name:/Entität · Geräteteil.*0 W/}).press('Enter');
          await zone.getByText('Gemeldet am Geräteteil: 0 W',{exact:true}).waitFor();
          assert(!paths.some(x=>x.url.includes('habitus-rule-graph')));
          const beforeGraph=await ruleCounts();
          const lightParameters=zone.locator('[data-ps-light-configuration]');
          await lightParameters.locator(':scope > summary').press('Enter');
          await lightParameters.getByText(/input_number\.missing/).first().waitFor();
          assert.equal(await lightParameters.locator('input,button,form').count(),0);
          const doc=zone.locator('[data-ps-inline-zone-doc]');await doc.locator(':scope > summary').press('Enter');
          for(const [rule,state] of [['automation.office_light','Ein'],['script.office_demo','Aus']]){
            await doc.getByRole('button',{name:new RegExp(rule.replace('.','\\.'))}).press('Enter');
            const object=page.locator(`[data-target="${rule}"]`).filter({has:page.getByRole('button',{name:'Regelbeziehungen lesen'})});
            await object.getByText(`HA-Regelzustand: ${state} · kein Laufbeleg`,{exact:true}).waitFor();
            const button=object.getByRole('button',{name:'Regelbeziehungen lesen'});
            const read=page.waitForResponse(r=>r.url().includes('habitus-rule-graph')&&new URL(r.url()).searchParams.get('rule')===rule);
            await button.press('Enter');assert.equal((await read).status(),200);
            await object.getByText('Struktur einer HA-Regel · kein Nachweis einer Ausführung.',{exact:true}).waitFor();
            if(rule.startsWith('automation')){
              await object.getByText(/Parameter · Helper · input_number.missing · Fehlt/).waitFor();
              await object.getByText(/Ziel · entity · light.tagged · Registriert/).waitFor();
              await object.getByText(/Dynamisch · nicht aufgelöst/).waitFor();
            }
          }
          assert.equal(paths.filter(x=>x.url.includes('habitus-rule-graph')).length,2);
          assert.deepEqual(await ruleCounts(),{automation:beforeGraph.automation+1,script:beforeGraph.script+1});
          assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
          const reply=once(lines,'line');py.stdin.write('offline\n');assert.deepEqual(JSON.parse((await reply)[0]),{applied:'offline'});
          const refresh=page.getByRole('button',{name:'HA-Zonen erneut lesen'});
          const failure=page.waitForResponse(r=>r.url()===new URL('api/v1/habitus-inventory',base).href);
          await refresh.click();assert.equal((await failure).status(),503);
          await page.getByText('HA-Bestand nicht lesbar. Die Zahl der Zonen ist unbekannt.').waitFor();
          assert.equal(await title.count(),0);assert.equal(await page.getByText(/Struktur einer HA-Regel/).count(),0);
          const online=once(lines,'line');py.stdin.write('online\n');await online;
          await refresh.click();await title.waitFor();assert.equal(await page.getByText(/Struktur einer HA-Regel/).count(),0);
          await row.press('Enter');
          const light=zone.getByText('Entitätsdetail: Direkt markierte Leuchte',{exact:true});
          await light.press('Enter');
          const deep=await light.locator('..').getByRole('link',{name:'Direktlink zur Entität'}).getAttribute('href');
          await page.goto(deep);
          await light.locator('..').getByText('Lesebefund: Aus · direkte HA-Zuordnung',{exact:true}).waitFor();
          const foreign=new URL(deep);foreign.searchParams.set('habitus_zone','binary_sensor.store_anchor');
          await page.goto(foreign.href);
          await page.getByText(/Verlinkte Zone oder Entität nicht bestätigt/).waitFor();
          assert.equal(await page.locator('.ps-habitus-status-list > details[open]').count(),0);
          assert(paths.every(x=>x.method==='GET'&&x.url.startsWith(base)));assert.deepEqual(errors,[]);
          console.log(`status-list / ${base===root?'Root':'Ingress'} / ${label}: four coverage classes, typed values, device part, rules, 503 withdrawal and recovery, GET only`);
        } else if(phase === 'attention') {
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
          {
            const openZone=async (anchor,entity)=>{
              const url=new URL(base);
              url.searchParams.set('habitus_view','zone');url.searchParams.set('habitus_zone',anchor);
              if(entity)url.searchParams.set('habitus_entity',entity);
              await page.goto(url.href);
            };
            await openZone('binary_sensor.office_anchor');
            await page.getByRole('heading',{name:'Einzelzone · Laborbüro',exact:true}).waitFor();
            assert.equal(await heading.isVisible(),true,'confirmed single-zone page must show its own attention hints');
            assert.equal(await section.getByText(/Laborlager|Laborkonflikt/).count(),0);
            const beforeJump=count();
            await hint.focus();await page.keyboard.press('Enter');
            await detail.getByText('Gemeldet: Offline',{exact:true}).waitFor();
            assert(await detail.locator(':scope > summary').evaluate(e=>document.activeElement===e));
            await detail.getByRole('button',{name:'Zurück zum Hinweis'}).press('Enter');
            assert(await hint.evaluate(e=>document.activeElement===e));
            assert.equal(count(),beforeJump);
            await change('offline');
            const zoneFailure=page.waitForResponse(r=>r.url()===inventoryUrl);
            await refresh.click();assert.equal((await zoneFailure).status(),503);
            await page.getByText('HA-Bestand nicht lesbar. Die Zahl der Zonen ist unbekannt.').waitFor();
            assert.equal(await heading.count(),0);assert.equal(await detail.count(),0);
            await change('online');await refresh.click();await hint.waitFor();
            assert.equal(count(),beforeJump+2);
            await openZone('binary_sensor.store_anchor');
            await page.getByRole('heading',{name:'Einzelzone · Laborlager',exact:true}).waitFor();
            assert.equal(await heading.count(),0,'a different zone must not inherit another zone’s hint');
            for(const [anchor,entity] of [['binary_sensor.conflict_anchor'],['binary_sensor.nonexistent'],['binary_sensor.office_anchor','sensor.nonexistent']]){
              await openZone(anchor,entity);
              await page.getByText(/Verlinkte Zone oder Entität nicht bestätigt/).waitFor();
              assert.equal(await heading.count(),0,'an unconfirmed deep link must not show hints');
            }
            assert(paths.every(row=>row.method==='GET'&&row.url.startsWith(base)));
            assert.deepEqual(errors,[]);
            console.log(`zone-attention / ${base===root?'Root':'Ingress'} / ${label}: scoped hint, exact jump and return focus, 503/recovery, empty and unconfirmed links; no extra GET or write`);
          }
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
          await assertNavigation(page,false);
          await page.getByRole('heading', {name:'In Home Assistant erkannte Habituszonen'}).waitFor();
          assert.equal(await page.locator('#ps-cockpit > [data-ps-native-module="atlas"] #ps-habitus-inventory').count(),1);
          if(process.argv.includes('--native-zone-entry')&&['fresh','seeded'].includes(phase)){
            const shortcuts=page.locator('details').filter({has:page.getByText('Belege und Wissen direkt öffnen',{exact:true})});
            await shortcuts.getByText('Belege und Wissen direkt öffnen',{exact:true}).press('Enter');
            for(const [name,target] of [['Laufinspektor','laufinspektor'],['Styx-Laufbelege','styx'],['Geprüfte PilotSuite-Quellen','belege/atlas']]){
              const link=shortcuts.getByRole('link',{name,exact:true});
              assert(await link.isVisible());
              assert.equal(await link.getAttribute('href'),target);
              assert.equal((await page.request.get(new URL(target,base).href)).status(),200);
            }
            const office=page.locator('[data-anchor-id="binary_sensor.office_anchor"]');
            const store=page.locator('[data-anchor-id="binary_sensor.store_anchor"]');
            const openPrimaryZoneDocument=async(id)=>{
              const selector=page.locator('.ps-rooms');
              await selector.locator(`button[data-room="binary_sensor.${id}_anchor"]`).click();
              const entry=selector.getByRole('link',{name:'Zonendokumentation öffnen',exact:true});
              await entry.waitFor();
              assert.equal(await entry.count(),1,'Native Einzelzone needs one visible entry even without a saved profile');
              await (opts.hasTouch?entry.tap():entry.click());
            };
            await openPrimaryZoneDocument('office');
            const officeHeading=page.getByRole('heading',{name:/^Einzelzone · (Laborbüro|Manuelles Laborprofil)$/});
            await officeHeading.waitFor();
            assert.equal(await office.evaluate(el=>el.open),true);
            assert.equal(await store.isVisible(),false);
            await office.getByText('Direkt markierte Leuchte · light.tagged',{exact:true}).waitFor();
            const areas=office.getByRole('region',{name:'Bestätigte HA-Teilbereiche'});
            await areas.getByText('Labornebenraum',{exact:true}).waitFor();
            assert.equal(await areas.getByText('Laborlager',{exact:true}).count(),0);
            const helper=office.getByText('Entitätsdetail: Laborgrenzwert',{exact:true});
            await helper.press('Enter');
            await helper.locator('..').getByText('Lesebefund: 0 lx · direkte HA-Zuordnung',{exact:true}).waitFor();
            await office.getByText('Laborgerät · office_native_device',{exact:true}).waitFor();
            await office.locator('.ps-habitus-physical > summary').click();
            const physical=office.locator('.ps-habitus-physical');
            await physical.locator('[data-registry-entity="light.annex"] > summary').waitFor();
            const gaps=physical.getByRole('button',{name:'Nur Entitäten ohne bestätigte Direktzuordnung',exact:true});
            assert.equal(await gaps.count(),1,'Zuordnungsfilter fehlt');
            const tagged=physical.locator('[data-registry-entity="light.tagged"] > summary');
            assert.equal(await tagged.isVisible(),true);
            await gaps.press('Enter');
            assert.equal(await gaps.getAttribute('aria-pressed'),'true');
            assert.equal(await tagged.isVisible(),false);
            for(const id of ['sensor.inherited_native','light.annex'])assert.equal(await physical.locator(`[data-registry-entity="${id}"] > summary`).isVisible(),true);
            const device=physical.locator('[data-registry-device="office_native_device"]');
            await device.locator('summary').first().press('Enter');
            const lamp=device.locator('button').filter({hasText:'light.tagged'});
            const inherited=device.locator('button').filter({hasText:'sensor.inherited_native'});
            assert.equal(await lamp.count(),1);
            assert.equal(await lamp.isVisible(),false,'Kein Sprung zu ausgeblendeter Leuchte');
            async function roundtrip(button,id){
              await button.press('Enter');
              const target=physical.locator(`[data-registry-entity="${id}"]`);
              assert(await target.locator('summary').first().evaluate(el=>el===document.activeElement));
              await target.getByRole('button',{name:'Zurück zum Gerät'}).press('Enter');
              assert(await button.evaluate(el=>el===document.activeElement));
            }
            await roundtrip(inherited,'sensor.inherited_native');
            assert.equal(await gaps.getAttribute('aria-pressed'),'true');
            assert.equal(await lamp.isVisible(),false);
            await gaps.press('Space');
            assert.equal(await tagged.isVisible(),true);
            await roundtrip(lamp,'light.tagged');
            await device.locator('summary').first().press('Enter');
            await physical.locator('[data-registry-entity="sensor.inherited_native"] > summary').press('Enter');
            await physical.locator('[data-registry-device="office_native_device"] > summary').click();
            await physical.locator('[data-registry-device="office_native_device"]').getByText(/Direkte HA-Zuordnung · HA-Geräteregistry/).waitFor();
            await physical.locator('[data-registry-entity="sensor.inherited_native"] > summary').click();
            await physical.locator('[data-registry-entity="sensor.inherited_native"]').getByText(/Geerbtes Gerätelabel/).waitFor();
            await physical.locator('[data-registry-entity="light.annex"] > summary').click();
            await physical.locator('[data-registry-entity="light.annex"]').getByText(/Nur HA-Bereichslage/).waitFor();
            await page.reload();
            await officeHeading.waitFor();
            assert.equal(await store.isVisible(),false);
            await page.getByRole('link',{name:'Alle Habituszonen',exact:true}).click();
            await openPrimaryZoneDocument('store');
            await page.getByRole('heading',{name:'Einzelzone · Laborlager',exact:true}).waitFor();
            assert.equal(await office.isVisible(),false);
            const missing=new URL(page.url());missing.searchParams.set('habitus_zone','binary_sensor.unknown_anchor');
            await page.goto(missing.href);
            await page.getByText(/Verlinkte Zone oder Entität nicht bestätigt/).waitFor();
            assert.equal(await page.locator('.ps-habitus-branch').count(),0);
            await page.getByRole('link',{name:'Alle Habituszonen',exact:true}).click();
            assert(paths.every(row=>row.method==='GET'));
            console.log(`native-zone-entry / ${base===root?'Root':'Ingress'} / ${label} / ${phase}: device provenance, two zones, reload`);
          }
          if(seeded)await page.getByRole('heading', {name:'Manuelles Laborprofil'}).waitFor();
          else await page.getByText('Noch kein lokales PilotSuite-Profil gespeichert.', {exact:true}).waitFor();
          await page.getByText('4 Habituszonen', {exact:true}).waitFor();
          const diagnostics=page.locator('details[data-ps-inventory-secondary]>summary');
          const revealDiagnostics=async()=>{
            await page.getByText('4 Habituszonen',{exact:true}).waitFor();
            if(await diagnostics.isVisible()&&!await diagnostics.evaluate(el=>el.parentElement.open))await diagnostics.press('Enter');
          };
          await revealDiagnostics();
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
          if(!seeded)assert.equal(await zone.getByText('Keine bestätigte gespeicherte Zuordnung zu einem Ankerlabel.', {exact:true}).count(),0);
          const inlineDoc=zone.locator('[data-ps-inline-zone-doc]');
          assert.equal(await inlineDoc.count(),1,`${phase}/${label}: confirmed native docs are inline`);
          const inIngress = new URL(base).pathname.startsWith('/api/hassio_ingress/');
          const ruleNav=page.locator(`.ps-nav a[href="#ps-${inIngress?'native-rules':'documentation'}"]`);
          assert.equal(await ruleNav.count(),1);
          assert.equal((await ruleNav.textContent()).trim(),inIngress?'Automationen':'Zonendokumentation');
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
            assert.equal(await zone.locator('[data-ps-native-module="settings"]').getByRole('button',{name:'Lokale Zuordnungen prüfen und bearbeiten'}).count(),1);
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
            await revealDiagnostics();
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
          await page.getByRole('heading',{name:'Habituszonen',exact:true}).waitFor();
          // The inspector returns to the same root comparator; canonical
          // Ingress has its own no-owner denial and no legacy profile link.
          assert.equal(inIngress,false);
          await page.locator('#ps-cockpit').waitFor();
          assert.equal(await page.locator('#ps-native-workspace').isVisible(),false);
          await revealDiagnostics();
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
      await exercise(await fs.mkdtemp(path.join(dir,`routine-`)),'routine-review');
      for(const variant of ['fraction','mismatch'])await exercise(await fs.mkdtemp(path.join(dir,`${variant}-`)),variant);
    }
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
})().catch(err=>{console.error(err);process.exitCode=1;});
