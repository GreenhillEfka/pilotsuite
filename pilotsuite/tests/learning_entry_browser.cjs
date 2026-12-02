// Chromium drives the product asset against the real Alpha.94 test app.
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

(async () => {
  const base = new URL(process.argv[2]);
  assert.equal(base.hostname, '127.0.0.1');
  const row = {zone_id:'test_zone', anchor_id:'binary_sensor.anchor', revision:Number(process.argv[3]),
    status:'bound', reason:'saved_label_and_anchor_confirmed'};
  const browser = await chromium.launch(process.env.PILOTSUITE_CHROMIUM ? {executablePath:process.env.PILOTSUITE_CHROMIUM} : {});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(5000);
    const requests = [];
    await page.route('**/*', route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
    page.on('request', request => {
      if (request.url().includes('/learning-entry?')) requests.push([request.method(), request.postDataJSON()]);
    });
    await page.goto(base.href);
    await page.addScriptTag({url:new URL('assets/learning-entry.js', base).href});
    await page.evaluate(row => {
      const root = document.createElement('main');
      root.innerHTML = '<section id="zone-overview"><div id="w13-test-entry"></div><div id="w13-test-denied"></div></section>';
      document.querySelector('main').replaceWith(root);
      window.PilotSuiteLearningEntry.mount(document.getElementById('w13-test-entry'), row,
        {source:'home_assistant_entity_registry:habitus_zone',source_status:'current',items:[row]});
      const denied = {...row, status:'ambiguous'};
      window.PilotSuiteLearningEntry.mount(document.getElementById('w13-test-denied'), denied,
        {source:'home_assistant_entity_registry:habitus_zone',source_status:'current',items:[denied]});
    }, row);
    const entry = page.locator('#w13-test-entry');
    assert.equal(await page.locator('#w13-test-denied button').count(), 0);
    assert.deepEqual(requests, []);
    await entry.getByRole('button', {name:'Lernstatus öffnen'}).press('Enter');
    await entry.getByText('Aktivitätslernen: ausgeschaltet', {exact:true}).waitFor();
    assert.deepEqual(requests.map(([method]) => method), ['GET']);
    const save = entry.getByRole('button', {name:'Aktivitätslernen freigeben'});
    assert.equal(await save.isDisabled(), true);
    const consent = entry.getByRole('checkbox');
    assert.equal(await consent.isChecked(), false);
    await consent.press('Space');
    assert.deepEqual(requests.map(([method]) => method), ['GET']);
    await save.press('Enter');
    await entry.getByText('Aktivitätslernen freigegeben. Lichtkontext bleibt aus.', {exact:true}).waitFor();
    assert.equal(await entry.getByRole('checkbox').count(), 0);
    assert.deepEqual(requests.map(([method]) => method), ['GET','POST','GET']);
    assert.deepEqual(requests[1][1], {activity_learning:true,context_learning:false});
    assert.equal(await page.locator('#learning-section').count(), 0); // isolated host, no legacy editor
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
