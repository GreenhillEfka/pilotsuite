'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engine=process.env.PILOTSUITE_BROWSER_ENGINE||'webkit';
const browserType=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright')[engine];
const root=path.resolve(__dirname,'..');
const files=path.join(root,'custom_components/pilotsuite_single_action');
const bundled=JSON.parse(fs.readFileSync(path.join(files,'project_wiki.json')));
assert.equal(bundled.changelog,fs.readFileSync(path.join(root,'CHANGELOG.md'),'utf8'));
(async()=>{
 const browser=await browserType.launch({executablePath:process.env.PILOTSUITE_WIKI_BROWSER_PATH||process.env.PILOTSUITE_WEBKIT_PATH,
   ...(engine==='chromium'?{args:['--no-sandbox']}:{})});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:820}}),seen=[];
   page.setDefaultTimeout(7500);
   await page.route('http://wiki.test/**',r=>{
    const route=new URL(r.request().url()).pathname;seen.push(route);
    return route.endsWith('project-wiki-v1.json')?r.fulfill({json:bundled}):
      r.fulfill({contentType:'text/html',body:'<ps-native-wiki></ps-native-wiki>'});
   });
   const token='a'.repeat(32);
   await page.goto('http://wiki.test/pilotsuite-dokumentation?ps-return='+token);
   await page.addScriptTag({path:path.join(files,'native_wiki.js')});
   const wiki=page.locator('ps-native-wiki');
   // The four historical native steps remain bundled, but this figure is
   // deliberately labeled historical after the direct App-owner transition.
   const zones=wiki.locator('#zonen');
   const caption='Historischer nativer Zuordnungsweg (nicht für den direkten App-Einstieg)';
   const howTo=zones.locator('figure').filter({hasText:caption});
   await howTo.waitFor();assert.equal(await howTo.count(),1);
   assert.equal(await howTo.locator('figcaption').textContent(),caption);
   assert.equal(await howTo.locator('ol > li').count(),4);
   const direct=zones.locator('p').filter({hasText:'Direkte App:'});
   assert.equal(await direct.count(),1);
   assert.equal(await direct.locator('strong').textContent(),'Direkte App:');
   assert.equal(await direct.textContent(),'Direkte App: Im Zonen-Editor die gewünschte Zone und eine Entität wählen, das Home-Assistant-Original öffnen und dort unter Einstellungen das passende HA-Label zuweisen oder entfernen. Weitere Labels bleiben im Home-Assistant-Original verwaltbar. PilotSuite speichert hier kein eigenes Label-Profil.');
   assert.equal(await direct.locator('a').count(),0);
   for(const label of ['Geräte und Entitäten öffnen','Native Tag-Zuordnung prüfen','Tag-Änderung in Home Assistant speichern','Mitgliederliste neu gelesen.'])assert((await howTo.textContent()).includes(label));
   assert((await howTo.textContent()).includes('tatsächlich geladene kompatible native Anbindung'));
   assert.equal(await howTo.locator('a').count(),0,'validated original how-to remains in the same wiki');
   const architecture=wiki.locator('#architektur');await architecture.waitFor();
   const currentArchitecture=architecture.locator('figure').filter({hasText:'Direkter Datenweg: lesen, abgleichen, anzeigen'});
   assert.equal(await currentArchitecture.count(),1);
   assert.equal(await currentArchitecture.locator('figcaption').textContent(),'Direkter Datenweg: lesen, abgleichen, anzeigen');
   assert.deepEqual(await currentArchitecture.locator('ol > li').allTextContents(),[
    'Home Assistant führt Entitätsregister, Bereiche, Geräte, Labels und Nutzerrechte.',
    'Die PilotSuite-App liest direkt über die bereits angemeldete und bestätigte Home-Assistant-Sitzung den für diese Sitzung erlaubten Ausschnitt. Dafür sind keine zweite Anmeldung und keine zusätzliche PilotSuite-Native-Integration erforderlich.',
    'Recorder und Regelspuren ergänzen getrennt historische Beobachtungen und belegte Regelabläufe, soweit Quelle und Zuordnung tatsächlich bestätigt sind.',
    'Die PilotSuite-Oberfläche stellt Zone, Geräte, Zustände und belegte Beziehungen dar. Die Karte selbst sendet keine Gerätebefehle.']);
   assert.deepEqual(await architecture.locator('dl > dt').allTextContents(),['App und Ingress','Home Assistant','Historische native PilotSuite-Anbindung','Styx','Wartung']);
   assert.deepEqual((await architecture.locator('dl > dd').allTextContents()).slice(0,3),[
    'Ein Bedienweg innerhalb der bestehenden Home-Assistant-Sitzung: Oberfläche, lokale PilotSuite-Daten, Einstellungen, Darstellung und Diagnose. Originaldialoge und verfügbare Aktionen bleiben an bestätigte Zuordnung, aktuelle Rechte und den tatsächlich unterstützten Home-Assistant-Pfad gebunden.',
    'Quelle für Originalentitäten, Zustände, bestehende Regeln und Helfer sowie Nutzerrechte. Fehlt die bestätigte Sitzung oder Zuordnung, bleibt die betroffene Ansicht neutral. PilotSuite eröffnet keine zweite Anmeldung und baut kein zweites Geräte- oder Labelregister auf.',
    'Der ältere separate native Einstieg und dessen Prüf- und Bedienwege gehören zur historischen Vergleichsbasis, nicht zum direkten App-Datenweg. Er ist keine Voraussetzung für die PilotSuite-App. Bestehende Altbestände bleiben bis zum gesondert geprüften Umstieg unangetastet; es erfolgt keine automatische Entfernung.']);
   assert.equal(await architecture.locator('a').count(),0);
   assert.doesNotMatch(await architecture.textContent(),/Die native PilotSuite-Anbindung an Home Assistant liest/);
   assert.doesNotMatch(await architecture.textContent(),/Companion/);
   const jump=wiki.getByRole('link',{name:'Änderungsverlauf',exact:true});await jump.focus();await jump.press('Enter');
   assert(await wiki.getByRole('heading',{name:'Änderungsverlauf',exact:true}).evaluate(el=>el===el.getRootNode().activeElement));
   if(process.env.PILOTSUITE_WIKI_SCREENSHOTS)await page.screenshot({path:path.join(process.env.PILOTSUITE_WIKI_SCREENSHOTS,`wiki-${width}.png`)});
   const release=wiki.getByLabel('Version auswählen');
   const versionHeadings=[...bundled.changelog.matchAll(/^## \[(\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?)\] - \d{4}-\d{2}-\d{2}$/gm)].map(item=>item[1]);
   assert(versionHeadings.length>100,'fixture exercises long history');
   assert.equal(await release.inputValue(),versionHeadings[0]);
   assert.deepEqual(await release.locator('option').evaluateAll(options=>options.map(option=>option.value)),versionHeadings);
   assert(await release.evaluate(el=>el.getBoundingClientRect().height>=44));
   const oldRelease='0.1.0-alpha.31';
   await release.focus();
   await release.selectOption(oldRelease);
   const displayed=wiki.locator('[data-ps-release-notes]');
   const lines=bundled.changelog.match(/^## \[0\.1\.0-alpha\.31\] - [^\n]+\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
   assert(lines);
   assert.equal(await displayed.textContent(),lines[1].trim());
   assert(await displayed.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&getComputedStyle(el).fontFamily!=='monospace'));
   assert(await release.evaluate(el=>el===el.getRootNode().activeElement));
   const summary=wiki.locator('summary').filter({hasText:'Vollständigen Changelog anzeigen'});
   assert.equal(await wiki.locator('pre').textContent(),'');
   await summary.focus();await summary.press('Enter');
   await page.waitForFunction(()=>Boolean(document.querySelector('ps-native-wiki').shadowRoot.querySelector('pre').textContent));
   assert.equal(await wiki.locator('pre').textContent(),bundled.changelog);
   assert(await wiki.locator('pre').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert.equal(await wiki.getByRole('link',{name:/zurück zu pilotsuite/i}).first().getAttribute('href'),'/pilotsuite-zone?ps-return='+token);
   assert.deepEqual(seen,['/pilotsuite-dokumentation','/pilotsuite-single-action/project-wiki-v1.json']);
   seen.length=0;const nextToken='b'.repeat(32);
   await page.goto('http://wiki.test/pilotsuite-dokumentation?ps-return='+nextToken+'#aenderungsverlauf');
   await page.addScriptTag({path:path.join(files,'native_wiki.js')});
   await wiki.locator('pre').waitFor({state:'visible'});assert.equal(await wiki.locator('pre').textContent(),bundled.changelog);
   assert(await wiki.getByRole('heading',{name:'Änderungsverlauf',exact:true}).evaluate(el=>el===el.getRootNode().activeElement));
   assert.equal(await wiki.getByRole('link',{name:/zurück zu pilotsuite/i}).first().getAttribute('href'),'/pilotsuite-zone?ps-return='+nextToken);
   assert.deepEqual(seen,['/pilotsuite-dokumentation','/pilotsuite-single-action/project-wiki-v1.json']);
   console.log(width+': document index focus, full changelog, no horizontal overflow/extra fetch, scoped return intact');
   if(process.env.PILOTSUITE_WIKI_SCREENSHOTS)await page.screenshot({path:path.join(process.env.PILOTSUITE_WIKI_SCREENSHOTS,`wiki-deep-${width}.png`)});
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
