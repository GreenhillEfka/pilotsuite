// Chromium → real loopback Ingress fixture → PilotSuite. No page or API responses are mocked.
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {writeFileSync} = require('node:fs');
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const {connect} = require('node:net');
const path = require('node:path');
const {chromium} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');
const root = path.resolve(__dirname, '..');
const entry = 'Geprüfte Bestandsvorschau öffnen';
const legacy = process.env.PILOTSUITE_INGRESS_BASELINE === '1';
const rooms = process.env.PILOTSUITE_ROOM_EVIDENCE === '1';
const inspector = process.env.PILOTSUITE_SOUND_INSPECTOR === '1';
const coffee = process.env.PILOTSUITE_COFFEE_INSPECTOR === '1';
const optical = process.env.PILOTSUITE_OPTICAL_EVIDENCE === '1';
const expectInspector = inspector || process.env.PILOTSUITE_EXPECT_INSPECTOR === '1';
const expectOptical = optical || process.env.PILOTSUITE_EXPECT_OPTICAL === '1';

async function withApp(prefix, test) {
  const args = ['-B', 'scripts/serve_incident_demo.py', '--role', 'operator', '--soundcloud'];
  if (!legacy) args.push('--operator-preview', '--prefix', prefix, '--request-ledger');
  if (rooms) args.push('--room-evidence');
  if (inspector) args.push('--soundcloud-inspector');
  if (coffee) args.push('--coffee-inspector');
  if (optical) args.push('--optical-evidence');
  const child = spawn(process.env.PYTHON || 'python3', args, {
    cwd:root, env:{PATH:process.env.PATH, HOME:process.env.HOME, TMPDIR:process.env.TMPDIR,
      PYTHONPATH:path.join(root,'pilotsuite')}, stdio:['ignore','pipe','inherit']});
  const exited = once(child, 'close');
  const lines = createInterface({input:child.stdout});
  const iterator = lines[Symbol.asyncIterator]();
  const timer = setTimeout(() => child.kill(), 15000);
  let endpoint;
  try {
    const first = await iterator.next();
    assert.equal(first.done, false, 'the real lab app must start');
    clearTimeout(timer);
    endpoint = new URL(first.value);
    assert.match(endpoint.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    await test(new URL(`${prefix}/`, endpoint));
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGINT');
    assert.deepEqual(await exited,[0,null]);
    lines.close();
  }
  const closed = await new Promise((resolve, reject) => {
    const socket = connect({host:'127.0.0.1',port:Number(endpoint.port)});
    socket.once('error', error => resolve(error.code));
    socket.once('connect', () => { socket.destroy(); reject(Error('Fixture port remained open')); });
    socket.setTimeout(3000, () => { socket.destroy(); reject(Error('Fixture port shutdown probe timed out')); });
  });
  assert.equal(closed,'ECONNREFUSED');
  return (await iterator.next()).value;
}

async function journey(browser, base, width) {
  const context = await browser.newContext({viewport:{width,height:930},serviceWorkers:'block'});
  const requests = [], bad = [], pageErrors = [], failedResponses = [];
  try {
    await context.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      const row = [req.method(),url.origin,url.pathname,url.search];
      requests.push(row);
      if (row[0] === 'GET' && row[1] === base.origin && row[2].startsWith(base.pathname)) return route.continue();
      bad.push(row);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('websocket', ws => bad.push(['websocket',ws.url()]));
    page.on('response', response => {
      if (response.status() >= 400) failedResponses.push([response.status(), response.url()]);
    });
    const resolved = suffix => new URL(suffix, base).href;
    async function go(target) { assert.equal((await page.goto(target)).status(), 200); }
    async function fits() { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); }
    async function follow(name, target, keyboard = false) {
      const link = page.getByRole('link',{name,exact:true});
      assert.equal(await link.evaluate(a=>a.href),target);
      if (keyboard) {
        for (let i = 0; i < 14 && !(await link.evaluate(a=>document.activeElement === a)); i++) {
          await page.keyboard.press('Tab');
        }
        assert.equal(await link.evaluate(a=>document.activeElement === a),true,`keyboard focus: ${name}`);
        if (page.url().includes('/room-evidence/optical') || target.includes('/room-evidence/optical')) {
          assert.ok(await link.evaluate(a => a.matches(':focus-visible') && [...a.getClientRects()].some(rect => {
            const hit = document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
            return hit && a.contains(hit);
          })), `visible and unobscured keyboard focus: ${name}`);
        }
      }
      await Promise.all([page.waitForURL(target),keyboard ? page.keyboard.press('Enter') : link.click()]);
      await fits();
    }
    await go(base.href);
    assert.equal(page.url().split('#')[0],base.href,'Ingress root must open Meine Zonen rather than redirect to the SoundCloud case');
    await page.getByRole('heading',{name:'Habituszonen',exact:true}).waitFor();
    try { await page.locator('#ps-zone-grid article').first().waitFor({timeout:3000}); }
    catch (error) {
      console.error({notice:await page.locator('#ps-notice').textContent(), requests});
      throw error;
    }
    assert.equal(await page.locator('#ps-zone-grid article').count(),3);
    assert.equal(await page.getByRole('button',{name:'Bestand aktualisieren',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'+ Neue Zone',exact:true}).count(),0);
    if (!legacy) {
      const originalFontSize = await page.evaluate(() => {
        const root = document.documentElement;
        const original = root.style.fontSize;
        root.style.fontSize = `${2 * parseFloat(getComputedStyle(root).fontSize)}px`;
        return original;
      });
      assert.equal(await page.getByRole('button',{name:'Bestand aktualisieren',exact:true}).count(),0);
      assert.equal(await page.locator('#refresh:visible').count(),0);
      await page.evaluate(value => { document.documentElement.style.fontSize = value; }, originalFontSize);
    }
    assert.doesNotMatch(await page.locator('#ps-zone-grid').innerText(),/Sound-Cloud verknüpft/);
    await fits();
    if (!legacy) {
      const latest = page.getByRole('region',{name:'Letztes relevantes Ereignis · SoundCloud'});
      assert.match(await latest.innerText(),/keine Player-Rückmeldung/);
      assert.match(await latest.innerText(),/Eigenständiger synthetischer Fall/);
      const time = await latest.locator('time').getAttribute('datetime');
      await follow('SoundCloud-Ereignisdetails öffnen', resolved('chat/soundcloud?window=000000000000000000000000000000d3'));
      assert.equal(await page.locator('main time').last().getAttribute('datetime'),time);
      await follow('Meine Zonen',base.href);
      await latest.waitFor();
    }
    const previewTarget = resolved('inventory-preview');
    assert.equal(await page.getByRole('link',{name:entry,exact:true}).getAttribute('href'),'inventory-preview');
    await follow(entry,previewTarget);
    const main = page.getByRole('main');
    assert.match(await main.innerText(),/Nur lesen/);
    assert.match(await main.innerText(),/3 Habituszonen · 2 HA-Bereiche · 9 Entitäten/);
    const confirmed = page.getByRole('region',{name:'Eindeutige Zuordnungen'});
    assert.match(await confirmed.innerText(),/sensor\.previous.*sensor\.current/s);
    const open = page.getByRole('region',{name:'Offene Konflikte'});
    assert.match(await open.innerText(),/light\.same.*Identität ersetzt.*Nicht zugeordnet/s);
    assert.equal(await open.getByText('Nicht zugeordnet',{exact:true}).count(),3);
    assert.equal(await main.getByRole('button').count(),0);
    const snapshot = await main.innerText();
    assert.equal((await page.reload()).status(),200);
    assert.equal(await main.innerText(),snapshot);
    await go(previewTarget);
    assert.equal(await main.innerText(),snapshot);
    // Use the preview's source IDs, never the display name or the order of the two Studios.
    const zonesFor = async (region, entity, locator) => {
      const sources = await region.getByRole('listitem').filter({hasText:entity}).filter({hasText:locator}).allInnerTexts();
      return sources.map(row => row.match(/· (hz_[a-f0-9]{32}) · Revision /)[1]);
    };
    const [studio] = await zonesFor(open,'light.same','/ha_links/light_group');
    const soundZones = await zonesFor(open,'media_player.shared','/ha_links/sound_player');
    const atelier = soundZones.find(id => id !== studio);
    const [control] = await zonesFor(page.getByRole('region',{name:'Bereits passend'}),'script.stop','/ha_links/shutdown_script');
    assert.deepEqual(new Set(soundZones),new Set([studio,atelier]));
    assert.equal(new Set([studio,atelier,control].filter(Boolean)).size,3);
    for (const [id,name,rawRefs] of [
      [studio,'Studio',/media_player\.shared|light\.same/],
      [atelier,'Atelier',/media_player\.shared/],
      [control,'Studio',/script\.stop/],
    ]) {
      await follow('Meine Zonen',base.href);
      await page.locator('#ps-zone-grid button').first().waitFor();
      const button = page.locator(`#ps-zone-grid button[data-ps-zone="${id}"]`);
      assert.equal(await button.innerText(),'Zone öffnen');
      const selected = page.waitForResponse(r => new URL(r.url()).pathname === `${base.pathname}api/v1/zones/${id}/structure`);
      await button.click();
      assert.equal((await selected).status(),200);
      const doc = page.locator('#ps-structure-body');
      await doc.getByRole('heading',{name,exact:true}).waitFor();
      await fits();
      assert.doesNotMatch(await doc.innerText(),rawRefs,`Raw references masquerade as controls in ${name} (${id})`);
      assert.equal(await doc.getByRole('heading',{name:'Vorhandene Steuerungen',exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:'Dokumentation herunterladen',exact:true}).count(),0);
      assert.match(await doc.innerText(),/Gespeicherte Verweise sind keine bestätigten Steuerungen/);
      await follow('Zur geprüften Bestandsvorschau',previewTarget);
      assert.equal(await main.innerText(),snapshot);
    }
    const reading = resolved('chat/soundcloud');
    await follow('SoundCloud-Diagnose öffnen',reading);
    const stages = page.getByRole('list',{name:'Diagnoseschritte'});
    const details = await stages.getByRole('listitem').allTextContents();
    assert.equal(details.length,4);
    for (const [i,label] of ['Soll-Zuordnung','Beobachteter Zweig','Dienstaufruf','Player-Rückmeldung'].entries()) {
      assert.ok(details[i].includes(label),details[i]);
    }
    const cases = [
      [null,'000000000000000000000000000000d3','Umschaltung nicht bestätigt – keine Player-Rückmeldung','media_call',3],
      ['Erwartete Umschaltung · 12:00 UTC', '0000000000000000000000000000006f','pausiert','media_report',4],
      ['Player meldet Ablehnung · 12:05 UTC','00000000000000000000000000000137','Fehlgeschlagene Umschaltung','media_report_rejected',4],
    ];
    for (const [label,id,text,kind,count] of cases) {
      await go(reading);
      if (label) {
        await page.getByLabel('Umschaltung').selectOption({label});
        await Promise.all([page.waitForURL(`${reading}?window=${id}`),
          page.getByRole('button',{name:'Ereignisdetails anzeigen'}).click()]);
      }
      assert.ok((await main.innerText()).includes(text));
      const urls = await stages.getByRole('link').evaluateAll(links=>links.map(a=>a.href));
      assert.equal(urls.length,count);
      const rawLinks = await stages.getByRole('link').evaluateAll(links=>links.map(a=>a.getAttribute('href')));
      assert.ok(rawLinks.every(link=>link.startsWith('incident-sources/')),rawLinks);
      const styx = resolved(`chat/incidents?window=${id}`);
      await follow('In Styx erklären',styx);
      assert.deepEqual(await stages.getByRole('link').evaluateAll(ls=>ls.map(a=>a.href)),urls);
      const reply = await page.evaluate(async id => {
        const response = await fetch(`../api/v1/chat/incidents/${id}`);
        if (!response.ok) throw Error(`incident HTTP ${response.status}`);
        return response.json();
      }, id);
      assert.equal(reply.events.at(-1).kind,kind);
      assert.deepEqual(reply.events.map(e=>new URL(e.href,base).href),urls);
      assert.deepEqual(reply.gaps.map(g=>g.kind), label === null ? ['player_report_missing'] : []);
      if (expectInspector) {
        const target = resolved(`inspector/soundcloud?window=${id}`);
        const link = 'SoundCloud-Lauf im Inspektor öffnen';
        await page.getByRole('link',{name:link,exact:true}).waitFor({timeout:2000});
        await follow(link,target,true);
        await page.getByRole('heading',{level:1,name:'Bestandsinspektor · SoundCloud',exact:true}).waitFor();
        await page.getByRole('heading',{level:2,name:reply.title,exact:true}).waitFor();
        assert.ok((await main.innerText()).includes(text));
        const binding = page.getByRole('region',{name:'Geprüfte Bindung des Laborlaufs'});
        const assignment = reply.events[0].details;
        assert.deepEqual(await binding.locator('dd').allTextContents(), [assignment.Zone,
          assignment.Zonenrevision,assignment['Registry-Instanz'],assignment.Regel,
          reply.events[1].source.rule_revision,reply.events[1].details['Lauf-ID']]);
        assert.deepEqual(await stages.getByRole('link').evaluateAll(ls=>ls.map(a=>a.href)),urls);
        assert.equal(await main.getByRole('button').count(),0);
        const inspected = await main.innerText();
        assert.equal((await page.reload()).status(),200);
        assert.equal(await main.innerText(),inspected);
        await follow(count === 3 ? 'Fundstelle: Dienstaufruf' : 'Fundstelle: Player-Rückmeldung',urls.at(-1),true);
        await page.getByRole('heading',{name:'Quellbeleg',exact:true}).waitFor();
        assert.ok((await main.innerText()).includes(reply.events.at(-1).id));
        await page.goBack();
        await page.waitForURL(target);
        assert.equal(await main.innerText(),inspected);
        await follow('Zurück zu Styx',styx,true);
        await follow('Zu den Ereignisdetails',`${reading}?window=${id}`,true);
        await follow(link,target,true);
        await follow('Zu den Ereignisdetails',`${reading}?window=${id}`,true);
        await follow('In Styx erklären',styx,true);
        assert.equal(context.pages().length,1);
        console.log(`${width}px ${base.pathname}: ${id} · Inspektor per Tastatur, Bindung, ${count} identische Beleglinks, Reload und Rückweg`);
      }
      if (kind === 'media_report') {
        await follow('Fundstelle: Soll-Zuordnung',urls[0]);
        const sourceText = await main.innerText();
        assert.match(sourceText,/automation\.lab_switch/);
        assert.match(sourceText,/\/script\.lab_output\/sequence\/1\/target\/entity_id/);
        assert.match(sourceText,/73f21ede50edf8eb6257a74e191d9ddbf3225369f109e6978bbd254f37959669/);
        await follow('Zurück zu Styx',styx);
      }
      const source = urls.at(-1);
      await follow(count === 3 ? 'Fundstelle: Dienstaufruf' : 'Fundstelle: Player-Rückmeldung',source);
      await page.getByRole('heading',{name:'Quellbeleg',exact:true}).waitFor();
      assert.equal(await page.getByRole('link',{name:'Meine Zonen',exact:true}).getAttribute('href'),'../../../');
      const receipt = await main.innerText();
      assert.ok(receipt.includes(reply.events.at(-1).id));
      assert.equal((await page.reload()).status(),200);
      assert.equal(await main.innerText(),receipt);
      await go(source);
      assert.equal(await main.innerText(),receipt);
      await follow('Zurück zu Styx',styx);
      assert.equal((await page.reload()).status(),200);
      assert.deepEqual(await stages.getByRole('link').evaluateAll(ls=>ls.map(a=>a.href)),urls);
    }
    if (rooms) {
      const originalStyx = page.url();
      const originalCitations = await stages.getByRole('link').evaluateAll(ls=>ls.map(a=>a.href));
      await follow('Küche und Bad in Styx öffnen',resolved('chat/room-evidence'),true);
      const roomIndex = page.url();
      assert.match(await main.innerText(),/getrennt gebundenen Laborfälle/);
      const opticalEntry = 'Optischen Lichtbeleg öffnen';
      assert.equal(await page.getByRole('link',{name:opticalEntry,exact:true}).count(),Number(expectOptical),
        'The room list should expose the optical entry only in the explicit lab profile');
      if (expectOptical) {
        await follow('Meine Zonen',base.href,true);
        await follow(entry,previewTarget,true);
        assert.equal(await main.innerText(),snapshot);
        await follow('Küche und Bad in Styx öffnen',roomIndex,true);
        const rel = 'chat/room-evidence/optical';
        const target = resolved(rel);
        const fields = label => main.locator('dt').filter({hasText:label}).locator('xpath=following-sibling::dd[1]');
        const captures = process.env.PILOTSUITE_OPTICAL_SCREENSHOTS;
        const screenshot = async label => {
          if (captures) await page.screenshot({path:path.join(captures,
            `${base.pathname.split('/').filter(Boolean).at(-1)}-${width}-${label}.png`),fullPage:true});
        };
        await screenshot('entry');
        await follow(opticalEntry,target,true);
        await main.getByRole('heading',{name:'Gültige Lux-Messung'}).waitFor();
        assert.match(await fields('Rollenziel').innerText(),/^42 % · kein Messwert$/);
        assert.equal(await fields('Soll (erwartete Rückmeldung)').innerText(),'„aus“');
        assert.equal(await fields('Schaltauftrag').innerText(),'Schaltauftrag nicht belegt.');
        const report = await fields('Gerätemeldung').innerText();
        assert.match(report,/Das Licht meldete „an“\..*2026-11-20T10:05:04Z.*reported-run-1/);
        const scope = /Keine Aussage zur Schaltursache\. Physische Wirkung ist nicht belegt\./;
        assert.match(await main.innerText(),scope);
        const measurement = /187,5 lx · Quelle fixture\.optics\.room-meter-1 · Messzeit \(UTC\) 2026-11-20T10:05:02Z · Belegrevision optical-valid · Fundstelle lux-valid/;
        assert.match(await fields('Optischer Istbeleg').innerText(),measurement);
        assert.equal(await main.getByRole('button').count(),0);
        await screenshot('observed');
        await follow('Fundstelle: Lux-Messung',resolved(rel+'/source'),true);
        assert.match(await main.innerText(),measurement);
        assert.doesNotMatch(await main.innerText(),/42 %|reported-run-1/);
        await screenshot('source');
        await follow('Zurück zum optischen Lichtbeleg',target,true);
        for (const [slug,title] of [['missing','Messung fehlt'], ['foreign-source','Fremde Messquelle'],
                                    ['wrong-unit','Falsch typisierte Messung']]) {
          await follow(title,resolved(rel+'/'+slug),true);
          assert.equal(await fields('Gerätemeldung').innerText(),report);
          assert.equal(await fields('Optischer Istbeleg').innerText(),'Optische Messlücke offen: kein gültiger Lux-Beleg.');
          assert.match(await main.innerText(),scope);
          assert.doesNotMatch(await main.innerText(),/187,5 lx|lux-valid|fixture\.optics\./);
          assert.equal(await main.getByRole('link',{name:'Fundstelle: Lux-Messung',exact:true}).count(),0);
          if (slug === 'wrong-unit') assert.equal((await page.reload()).status(),200);
          await screenshot(slug);
        }
        await follow('Zurück zu Küche und Bad',roomIndex,true);
        // Exercise the already existing room and history links from this entry.
        // Returning to the original room-index history entry preserves the selected SoundCloud window.
        for (const destination of [rel+'/wrong-unit',rel+'/foreign-source',rel+'/missing',rel,rel+'/source',rel,
                                   'chat/room-evidence',previewTarget]) {
          await page.goBack();
          await page.waitForURL(resolved(destination));
        }
        assert.equal(await main.innerText(),snapshot);
        // The workspace may add its own same-document hash entry at startup.
        // Ignore only that workspace hash, not the SoundCloud window query.
        for (let i = 0; i < 4 && page.url() !== roomIndex; i++) {
          await page.goBack();
          assert.ok(page.url() === roomIndex || page.url().split('#')[0] === base.href,page.url());
        }
        assert.equal(page.url(),roomIndex);
        assert.equal(context.pages().length,1);
        console.log(`${width}px ${base.pathname}: Lichtbeleg 187,5 lx + 3 offene Gegenfälle mit identischem Gerätebericht; Tastatur, Fundstelle und Rückweg`);
      }
      for (const [slug,title,fragments,foreign] of [
        ['kitchen-manual','Küche · Handvorrang',[/keinen Aus-Auftrag/,/kit-manual-trace/,/fixture-vacancy-r2/],/fan-normal/],
        ['kitchen-gap','Küche · Lichtmeldung ohne Regelspur',[/Licht meldete „aus“/,/Ursache bleibt offen/,/kit-recorder-report/],/fixture-vacancy-r2|kit-manual-trace/],
        ['bath-fan','Bad · Lüfternachlauf',[/regulären Nachlauf/,/fixture-fan-r1/,/fan-normal-trace/,/10:13:00Z/,/fan-normal-off/],/kit-manual|kit-recorder|Sicherheitslauf/],
      ]) {
        await follow(title,resolved(`chat/room-evidence/${slug}`),true);
        const article = page.getByRole('article');
        await article.getByRole('heading',{name:title,exact:true}).waitFor();
        const projection = await article.innerText();
        for (const fragment of fragments) assert.match(projection,fragment);
        assert.match(projection,/Physische Wirkung ist nicht belegt/);
        assert.doesNotMatch(projection,foreign);
        assert.equal((await page.reload()).status(),200);
        assert.equal(await article.innerText(),projection);
      }
      for (const target of ['chat/room-evidence/kitchen-gap','chat/room-evidence/kitchen-manual',roomIndex,originalStyx]) {
        await page.goBack();
        await page.waitForURL(resolved(target));
      }
      assert.deepEqual(await stages.getByRole('link').evaluateAll(ls=>ls.map(a=>a.href)),originalCitations);
      if (expectOptical) {
        await follow('Fundstelle: Player-Rückmeldung',originalCitations.at(-1),true);
        await page.getByRole('heading',{name:'Quellbeleg',exact:true}).waitFor();
        await follow('Zurück zu Styx',originalStyx,true);
      }
      assert.equal(context.pages().length,1);
      console.log(`${width}px ${base.pathname}: SoundCloud-Styx → Küche (Handvorrang, offene Ursache) → Bad (Nachlauf) → gleicher SoundCloud-Beleg im selben Tab`);
    }
    await follow('Meine Zonen',base.href);
    await page.locator('#ps-zone-grid article').first().waitFor();
    if (coffee) {
      await follow(entry, previewTarget, true);
      const full = resolved('inspector/coffee?window=ca000000000000000000000000000001');
      const partial = resolved('inspector/coffee?window=ca000000000000000000000000000002');
      await follow('Synthetische Kaffeeschutz-Diagnose öffnen', full, true);
      await page.getByRole('heading',{level:1,name:'Bestandsinspektor · Kaffeeschutz',exact:true}).waitFor();
      const complete = await main.innerText();
      assert.match(complete,/Keine Live-Alarmanzeige/);
      assert.match(complete,/Schutzentscheidung[\s\S]*Abschaltbefehl aufgerufen[\s\S]*Geräterückmeldung meldet „Aus“/);
      assert.match(complete,/Versand ausdrücklich protokolliert[\s\S]*Empfang am Handy nicht belegt[\s\S]*Quittierung protokolliert/);
      assert.equal(await main.getByRole('button').count(),0);
      const citations = () => main.getByRole('link',{name:/^Fundstelle:/}).evaluateAll(ls=>ls.map(a=>a.href));
      const all = await citations();
      assert.equal(new Set(all).size,6);
      assert.equal((await page.reload()).status(),200);
      assert.equal(await main.innerText(),complete);
      if (process.env.PILOTSUITE_COFFEE_SCREENSHOTS) {
        const filename = `${width}-${base.pathname.split('/').filter(Boolean).at(-1)}-full.png`;
        await page.screenshot({path:path.join(process.env.PILOTSUITE_COFFEE_SCREENSHOTS,filename),fullPage:true});
      }
      await follow('Fundstelle: Quittierungsprotokoll', all[5], true);
      assert.match(await main.innerText(),/Quittierung protokolliert[\s\S]*Synthetisches Quittierungsprotokoll[\s\S]*Snapshot SHA-256/);
      await follow('Zurück zum Belegfenster',full,true);
      await follow('Verkürztes Beispiel öffnen',partial,true);
      const clipped = await main.innerText();
      assert.match(clipped,/Kein Gerätebericht in diesem Belegfenster[\s\S]*Kein Versandprotokoll in diesem Belegfenster[\s\S]*Empfang am Handy nicht belegt[\s\S]*Kein Quittierungsbeleg in diesem Belegfenster/);
      assert.doesNotMatch(clipped,/meldet „Aus“|Versand ausdrücklich protokolliert|Quittierung protokolliert|fehlgeschlagen|nicht gesendet/);
      const clippedCitations = await citations();
      assert.deepEqual(clippedCitations.map(url=>new URL(url).pathname),all.slice(0,3).map(url=>new URL(url).pathname));
      if (process.env.PILOTSUITE_COFFEE_SCREENSHOTS) {
        const filename = `${width}-${base.pathname.split('/').filter(Boolean).at(-1)}-partial.png`;
        await page.screenshot({path:path.join(process.env.PILOTSUITE_COFFEE_SCREENSHOTS,filename),fullPage:true});
      }
      await follow('Fundstelle: Befehlsaufruf',clippedCitations[2],true);
      assert.match(await main.innerText(),/Abschaltbefehl aufgerufen[\s\S]*Synthetisches Befehlsprotokoll/);
      await follow('Zurück zum Belegfenster',partial,true);
      assert.equal(await main.innerText(),clipped);
      await follow('Vollständiges Beispiel öffnen',full,true);
      assert.deepEqual(await citations(),all);
      await follow('Zur Bestandsvorschau',previewTarget,true);
      assert.equal(await main.innerText(),snapshot);
      await follow('Meine Zonen',base.href);
      assert.equal(context.pages().length,1);
      console.log(`${width}px ${base.pathname}: Kaffeeschutz · vollständiges und verkürztes Belegfenster, 6/3 Fundstellen, Tastatur, Reload und Rückweg`);
    }
    assert.deepEqual(bad, []);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(failedResponses, []);
    for (const suffix of ['assets/workspace.js','api/v1/zones','api/v1/chat/incidents/0000000000000000000000000000006f']) {
      assert.ok(requests.some(([, , p])=>p === `${base.pathname}${suffix}`),suffix);
    }
    console.log(`${width}px ${base.pathname}: Meine Zonen → Bestand → 3 Zonen per ID (2 Konfliktzonen + Kontrolle; kein Rohlink/Export) → SoundCloud (Lücke / Pause / Ablehnung) → Styx und Quellbeleg; Direktaufruf, Reload und API geprüft; ${requests.length} Browser-GET`);
  } catch (error) {
    if (pageErrors.length || failedResponses.length) console.error({pageErrors,failedResponses});
    throw error;
  } finally { await context.close(); }
}

module.exports = {withApp};

if (require.main === module) (async () => {
  const browser = await chromium.launch(process.env.PILOTSUITE_CHROMIUM ? {executablePath:process.env.PILOTSUITE_CHROMIUM} : {});
  try {
    console.log(`Chromium ${browser.version()}`);
    for (const prefix of legacy ? ['/incident-lab'] : ['/api/hassio_ingress/synthetic-a','/different-synthetic-prefix']) {
      const ledger = await withApp(prefix, async base=>{
        for (const width of [1280,360]) await journey(browser,base,width);
      });
      if (!legacy) {
        const parsed = JSON.parse(ledger);
        const {requests:rows,outbound_connect_attempts,catalog_unchanged} = parsed;
        assert.equal(outbound_connect_attempts,0);
        assert.equal(catalog_unchanged,true);
        assert.ok(rows.length >= 40);
        assert.ok(rows.every(([method,p,status])=>['GET','HEAD'].includes(method) && p.startsWith(`${prefix}/`) && [200,304].includes(status)),JSON.stringify(rows));
        assert.ok(rows.some(([,p])=>p.startsWith(`${prefix}/chat/incident-sources/`)));
        assert.ok(rows.some(([,p])=>p === `${prefix}/api/v1/zones?structure=1`));
        assert.equal(rows.some(([,p])=>p.startsWith(`${prefix}/chat/room-evidence`)),rooms);
        assert.equal(rows.some(([,p])=>p.startsWith(`${prefix}/inspector/soundcloud?`)),expectInspector);
        assert.equal(rows.some(([,p])=>p.startsWith(`${prefix}/inspector/coffee/sources/`)),coffee);
        assert.equal(rows.some(([,p])=>p.startsWith(`${prefix}/chat/room-evidence/optical`)),expectOptical);
        if (process.env.PILOTSUITE_INGRESS_LEDGER_DIR) {
          const filename = prefix.slice(1).replaceAll('/','-') + '.json';
          writeFileSync(path.join(process.env.PILOTSUITE_INGRESS_LEDGER_DIR,filename),JSON.stringify(parsed,null,2)+'\n');
        }
        console.log(`${prefix}: ${rows.length} HTTP-Lesezugriffe, 0 Schreibanfragen, keine abgewiesene Browserroute; 0 App-Outbound, Kataloge unverändert, Port geschlossen`);
      }
    }
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
