// Real canonical Workspace, product asset, synthetic Ingress prefix and disposable SQLite.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {mkdirSync} = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');
const [python, work] = process.argv.slice(2);
const fixtureFile = path.join(__dirname, 'test_learning_stop.py');
const stopName = 'Aktivitätslernen stoppen';
const isEntry = url => new URL(url).pathname.endsWith('/learning-entry');
const children = new Set();
const trace = (value) => console.log(JSON.stringify(value));

async function start(dir, mode) {
  mkdirSync(dir, {recursive:true});
  const child = spawn(python, [fixtureFile, dir, mode], {stdio:['pipe','pipe','inherit']});
  children.add(child);
  const closed = once(child, 'close');
  child.once('close', () => children.delete(child));
  const reader = createInterface({input:child.stdout});
  let timer;
  const url = await Promise.race([once(reader, 'line').then(([line]) => new URL(line)),
    closed.then(([code]) => {throw Error(`App exited during startup: ${code}`);}),
    new Promise((_, reject) => {timer = setTimeout(() => reject(Error('App startup timed out')), 8000);})
  ]).finally(() => clearTimeout(timer));
  assert.equal(url.hostname, '127.0.0.1');
  const call = async (leaf = '/__fixture', method = 'GET') => {
    const response = await fetch(new URL(leaf, url), {method, signal:AbortSignal.timeout(6000)});
    assert.equal(response.status, 200);
    return response.json();
  };
  return {url, call, async close() {
    child.stdin.end();
    assert.deepEqual(await closed, [0, null]);
  }};
}

async function browserFixture(browser, app, width, run) {
  const context = await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
  const page = await context.newPage();
  const outside = [];
  const requests = [];
  const errors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', e => errors.push(String(e)));
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === app.url.origin && url.pathname.startsWith(app.url.pathname)) return route.continue();
    outside.push(url.origin); return route.abort();
  });
  page.on('request', request => { if (isEntry(request.url())) requests.push(request.method()); });
  try {
    await page.goto(app.url.href);
    const inventory = page.getByRole('button', {name:'HA-Zonen erneut lesen'});
    await inventory.press('Enter');
    const branch = id => page.locator(`.ps-habitus-branch[data-anchor-id="binary_sensor.anchor_${id}"]`);
    await branch('b').locator(':scope > summary').waitFor();
    await branch('a').locator(':scope > summary').press('Enter');
    const storage = async () => ({context:await context.storageState({indexedDB:true}),
      session:await page.evaluate(() => Object.entries(sessionStorage))});
    const before = await app.call();
    const store = await storage();
    assert.deepEqual(requests, []);
    const a = branch('a');
    const open = a.getByRole('button', {name:'Lernstatus öffnen'});
    await open.press('Enter');
    const heading = a.getByRole('heading', {name:'Lernstatus'});
    await heading.waitFor();
    const focused = async locator => locator.evaluate(e => e.ownerDocument.activeElement === e);
    await page.waitForFunction(() => document.activeElement?.textContent === 'Lernstatus');
    assert(await focused(heading));
    await run({page, a, app, requests, before, store, storage, heading, focused});
    assert.deepEqual(outside, []);
    assert.deepEqual(errors, []);
    assert.deepEqual((await app.call()).native_attempts, []);
  } finally { await context.close(); }
}

async function preview(page, a, focused) {
  const start = a.getByRole('button', {name:stopName});
  await page.keyboard.press('Tab');
  assert(await focused(start));
  await page.keyboard.press('Enter');
  const copy = a.getByText('Stoppen ist kein Löschen:', {exact:false});
  assert(await focused(copy));
  await page.keyboard.press('Tab');
  const cancel = a.getByRole('button', {name:'Abbrechen'});
  assert(await focused(cancel));
  return {start,cancel};
}

async function integrated(browser, work) {
  const app = await start(path.join(work, 'integrated'), 'integrated');
  try {
    await browserFixture(browser, app, 390, async ({page,a,focused,before}) => {
      const editor = await page.context().newPage();
      const errors = [];
      editor.on('pageerror', error => errors.push(String(error)));
      editor.setDefaultTimeout(6000);
      const name = editor.locator('#zone-name');
      await editor.goto(app.url.href);
      const openEditor = async () => {
        await editor.getByRole('navigation', {name:'Arbeitsbereiche'}).getByRole('link', {name:'Habituszonen'}).press('Enter');
        await editor.getByRole('button', {name:'HA-Zonen erneut lesen'}).press('Enter');
        const row = editor.locator('.ps-habitus-branch[data-anchor-id="binary_sensor.anchor_a"]');
        const summary = row.locator(':scope > summary');
        await summary.waitFor();
        if (!await row.evaluate(el => el.open)) await summary.press('Enter');
        await row.getByRole('button', {name:'Lokale Zuordnungen prüfen und bearbeiten'}).press('Enter');
        await editor.locator('#zone-label-load:not([disabled])').waitFor();
        await name.fill('Synthetische Zone A geprüft');
      };
      const save = async (revision,status) => {
        const response = editor.waitForResponse(r => r.url() === new URL('api/v1/zones/test_a',app.url).href && r.request().method() === 'PATCH');
        await editor.getByRole('button', {name:'Zone speichern'}).press('Enter');
        const reply = await response;
        assert.equal(reply.status(),status,await reply.text());
        const sent = reply.request().postDataJSON();
        assert.equal(sent.structure_only,true);
        assert.deepEqual(sent.graph_origin,{zone_id:'test_a',anchor_id:'binary_sensor.anchor_a',revision});
      };
      await openEditor();
      assert.deepEqual((await app.call()).sql,before.sql);
      await page.bringToFront();
      await preview(page,a,focused);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await a.getByText('Sammlung gestoppt.',{exact:false}).waitFor();
      const stopped = await app.call();
      const revision = stopped.rows_a.zones[0][1];
      assert.equal(revision,before.rows_a.zones[0][1]+1);
      await editor.bringToFront();
      await save(revision-1,409);
      await editor.getByText(/Entwurf bleibt erhalten/).waitFor();
      assert.equal(await name.inputValue(),'Synthetische Zone A geprüft');
      assert.deepEqual((await app.call()).sql,stopped.sql);

      await editor.locator('#zone-cancel').press('Enter');
      await openEditor();
      await save(revision,200);
      await editor.getByText(/Zonenstruktur gespeichert/).waitFor();
      const saved = await app.call();
      assert.equal(saved.rows_a.zones[0][1],revision+1);
      assert.deepEqual([saved.a.learning,saved.a.context_learning],[false,false]);
      assert.deepEqual(saved.a.roles,before.a.roles);
      for (const key of ['activity_evidence','activity_context','pattern_feedback']) {
        assert.deepEqual(saved.rows_a[key],before.rows_a[key]);
      }
      assert.deepEqual(saved.b,before.b);
      assert.deepEqual(saved.rows_b,before.rows_b);

      await editor.locator('#zone-edit:not([disabled])').waitFor();
      const maintenanceUrl = new URL('maintenance',app.url);
      await editor.locator('a[href="maintenance"]:visible').first().press('Enter');
      await editor.waitForURL(url => url.pathname === maintenanceUrl.pathname);
      await editor.locator('#savepoint-create:not([disabled])').waitFor();
      await editor.locator('#savepoint-label').fill('Synthetischer Integrationsstand');
      await editor.locator('#savepoint-create').press('Enter');
      const opener = editor.getByRole('button',{name:'Wiederherstellung prüfen'}).and(editor.locator('button:enabled'));
      await opener.waitFor();
      const previewResponse = editor.waitForResponse(r => r.url().endsWith('/preview') && r.request().method() === 'POST');
      await opener.press('Enter');
      const previewReply = await previewResponse;
      // A partial local savepoint must not be used to restore graph-managed structures.
      assert.equal(previewReply.status(),400,await previewReply.text());
      await editor.getByText(/zur vollständigen Wiederherstellung die native PilotSuite-App-Sicherung verwenden/).waitFor();
      assert.equal(await editor.locator('#restore-review').isVisible(),false);
      const after = await app.call();
      assert.deepEqual(after.sql,saved.sql);
      assert.deepEqual(after.native_attempts,[]);
      assert.deepEqual(errors,[]);
      const edits = after.ledger.filter(r => !['GET','HEAD'].includes(r.method));
      assert.deepEqual(edits.map(r => [r.method,r.path.slice(app.url.pathname.length).replace(/savepoints\/[^/]+\/preview$/,'savepoints/<id>/preview'),r.status]),[
        ['PATCH','api/v1/zones/test_a/learning-entry',200], ['PATCH','api/v1/zones/test_a',409],
        ['PATCH','api/v1/zones/test_a',200], ['POST','api/v1/maintenance/savepoints',201],
        ['POST','api/v1/maintenance/savepoints/<id>/preview',400],
      ]);
      trace({mode:'integrated',width:390,revision:[revision-1,revision,revision+1],
        staleDraftRetained:true,learningOffAfterEdit:true,bUnchanged:true,partialRestoreRefused:400,restoreWrites:0,nativeAttempts:0});
    });
  } finally { await app.close(); }
}

(async () => {
  const browser = await chromium.launch({args:['--disable-background-networking'],
    ...(process.env.PILOTSUITE_CHROMIUM ? {executablePath:process.env.PILOTSUITE_CHROMIUM} : {})});
  try {
    if (process.env.PILOTSUITE_INTEGRATED_BROWSER_ONLY === '1') {
      await integrated(browser,work);
      return;
    }
    const stock = await start(path.join(work,'stock'), 'stock');
    await browserFixture(browser, stock, 390, async ({a, requests, before, storage, store}) => {
      assert.equal(await a.getByRole('button',{name:stopName}).count(), 0);
      await a.getByText('Stopp hier nicht verfügbar:',{exact:false}).waitFor();
      assert.deepEqual((await stock.call()).sql, before.sql);
      assert.deepEqual(await storage(), store);
      assert.deepEqual(requests, ['GET']);
      trace({mode:'stock',width:390,entry:requests,noStop:true,noWrites:true});
    });
    await stock.close();
    if (process.env.PILOTSUITE_LEARNING_STOP_STOCK_ONLY === '1') return;

    for (const width of [1280,390]) {
      const dir = path.join(work,`stop-${width}`);
      const active = await start(dir, 'active');
      await browserFixture(browser, active, width, async ({page,a,app,requests,before,store,storage,heading,focused}) => {
        await a.getByText('Aktivitätslernen: sammelt Aktivierungen',{exact:true}).waitFor();
        await a.getByText('Lichtkontext: bereits freigegeben',{exact:true}).waitFor();
        const {start} = await preview(page,a,focused);
        await page.keyboard.press('Enter');
        assert(await focused(start));
        assert.deepEqual(requests, ['GET']);
        assert.deepEqual((await app.call()).sql,before.sql);
        assert.deepEqual(await storage(),store);

        await page.keyboard.press('Enter');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        const confirm = a.getByRole('button',{name:'Sammlung jetzt stoppen'});
        assert(await focused(confirm));
        assert(await confirm.evaluate(e => {
          const r=e.getBoundingClientRect();
          return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }), 'focused confirmation is not visible/hit-testable');
        if (process.env.PILOTSUITE_LEARNING_STOP_SCREENSHOTS) {
          await page.screenshot({path:path.join(process.env.PILOTSUITE_LEARNING_STOP_SCREENSHOTS, `confirm-${width}.png`)});
        }
        if (width === 390) await page.keyboard.press('Enter');
        else await confirm.dblclick();
        await a.getByText('Sammlung gestoppt.',{exact:false}).waitFor();
        assert(await focused(heading));
        await a.getByText('Aktivitätslernen: ausgeschaltet',{exact:true}).waitFor();
        await a.getByText('Lichtkontext: nicht freigegeben',{exact:true}).waitFor();
        assert.equal(await a.getByRole('button',{name:/freigeben|stoppen/i}).count(),0);
        assert.equal(await page.locator('#learning-section:visible').count(),0);
        assert.deepEqual(await storage(),store);
        assert.deepEqual(requests,['GET','PATCH','GET']);
        const after = await app.call();
        assert.deepEqual(after.a,{...before.a,learning:false,context_learning:false});
        assert.deepEqual(after.b,before.b);
        assert.deepEqual(after.rows_b,before.rows_b);
        for (const k of Object.keys(before.rows_a).filter(key => !['zones','selection_journal'].includes(key))) {
          assert.deepEqual(after.rows_a[k],before.rows_a[k]);
        }
        assert.equal(after.rows_a.activity_evidence.length,1);
        assert.equal(after.rows_a.pattern_feedback.length,1);
        assert.equal(after.rows_a.zones[0][1],before.rows_a.zones[0][1]+1);
        assert.deepEqual(after.ledger.filter(r => isEntry(new URL(r.path,app.url))).map(r => [r.method,r.status]),
          [['GET',200],['PATCH',200],['GET',200]]);
        assert.deepEqual(after.ledger.filter(r => !['GET','HEAD'].includes(r.method)).map(r=>r.method),['PATCH']);
        trace({mode:'stop',width,requests,revision:[before.rows_a.zones[0][1],after.rows_a.zones[0][1]],retained:1,feedback:1,bUnchanged:true,storageUnchanged:true,nativeAttempts:0});
      });
      const old = await active.call();
      await active.close();
      const restarted = await start(dir,'restart');
      await browserFixture(browser,restarted,width,async ({a,before,requests}) => {
        assert.notEqual(before.pid,old.pid);
        await a.getByText('Aktivitätslernen: ausgeschaltet',{exact:true}).waitFor();
        await a.getByText('Lichtkontext: nicht freigegeben',{exact:true}).waitFor();
        assert.deepEqual(before.a,old.a);
        assert.deepEqual(before.b,old.b);
        for (const k of ['activity_evidence','activity_context','pattern_feedback','zones','selection_journal']) {
          assert.deepEqual(before.rows_a[k],old.rows_a[k]);
        }
        assert.deepEqual(await restarted.call('/__fixture/pulse','POST'),{a:false,b:true});
        assert.deepEqual(requests,['GET']);
        const after = await restarted.call();
        assert.deepEqual(after.rows_a.activity_evidence,old.rows_a.activity_evidence);
        assert.equal(after.rows_b.activity_evidence.length, 1);
        trace({mode:'cold',width,oldPid:old.pid,pid:before.pid,pulseA:false,pulseB:true,nativeAttempts:0});
      });
      await restarted.close();
    }

    const revoked = await start(path.join(work,'revoked'),'active');
    await browserFixture(browser,revoked,390,async ({page,a,app,requests,before,focused}) => {
      await preview(page,a,focused);
      await app.call('/__fixture/revoke','POST');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      const gap = a.getByText('Stopp nicht bestätigt.',{exact:false});
      await gap.waitFor();
      assert(await focused(gap));
      assert.deepEqual(requests,['GET','PATCH']);
      const after = await app.call();
      assert.deepEqual(after.sql,before.sql);
      assert.equal(after.ledger.find(r=>r.method==='PATCH').status,409);
      trace({mode:'revoked-after-confirmation-open',width:390,status:409,sqliteUnchanged:true});
    });
    await revoked.close();
    await integrated(browser,work);
  } finally {
    for (const child of children) child.stdin.end();
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
