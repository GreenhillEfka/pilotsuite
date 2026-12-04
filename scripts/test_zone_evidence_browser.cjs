'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {chromium} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

async function check(browser, width, prefix) {
  const child = spawn(process.env.PYTHON || 'python3.14', ['scripts/zone_evidence_browser_fixture.py', prefix],
    {env:{PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR,PYTHONPATH:'pilotsuite',PYTHONDONTWRITEBYTECODE:'1'},stdio:['pipe','pipe','inherit']});
  const exited=once(child,'exit');
  const reader=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const read=async()=>JSON.parse((await reader.next()).value);
  const command=async s=>{ child.stdin.write(s+'\n');return read(); };
  let context;
  try {
    const {url,kitchen,pantry,revision}=await read();
    const original=await command('snapshot');
    context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
    const page=await context.newPage();page.setDefaultTimeout(5000);
    const blocked=[], errors=[];
    await context.route('**/*',route=>{
      const r=route.request();
      if(r.url().startsWith(url)&&r.method()==='GET'&&!new URL(r.url()).searchParams.has('verify'))return route.continue();
      blocked.push([r.method(),r.url()]);return route.abort();
    });
    page.on('pageerror',err=>errors.push(err.message));
    const panel=page.locator('#ps-zone-evidence');
    const button=panel.getByRole('button',{name:'Zonenbelege lesen',exact:true});
    const scope=(id,rev)=>`api/v1/zones/${id}/zone-evidence?zone_revision=${rev}`;
    async function tab(target) {
      await target.waitFor({state:'visible'});
      for(let n=0;n<100;n++) {
        if(await target.evaluate(el=>el===document.activeElement)) {
          const info=await target.evaluate(el=>{
            const r=el.getBoundingClientRect();const hit=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);
            return [el.matches(':focus-visible'),el.contains(hit),r.left,r.right,innerWidth];
          });
          assert(info[0]&&info[1]&&info[2]>=0&&info[3]<=info[4],JSON.stringify(info));
          return n;
        }
        await page.keyboard.press('Tab');
      }
      assert.fail('Not reachable by Tab: '+await target.textContent());
    }
    async function press(target) {const n=await tab(target);await page.keyboard.press('Enter');return n;}
    async function opening(id) {
      await press(page.locator(`[data-ps-zone="${id}"]`));
      assert.equal(await page.locator(':focus').getAttribute('id'),'ps-view-title');
      await button.waitFor();
      await page.waitForFunction(()=>!document.querySelector('#ps-zone-evidence button').disabled);
      await page.waitForFunction(()=>document.querySelector('#ps-zone-evidence button').getAttribute('aria-disabled')!=='true');
    }
    async function refresh(id,rev) {
      const pending=page.waitForResponse(r=>r.url()===url+scope(id,rev));
      await press(button);const response=await pending;
      assert.equal(response.status(),200);return response.json();
    }
    const shown=async re=>{await panel.getByText(re).first().waitFor();};
    await page.goto(url);
    await opening(kitchen);
    assert(await panel.evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('#ps-zone-presence')) & Node.DOCUMENT_POSITION_FOLLOWING)));
    assert.equal((await command('snapshot')).reads,0,'PS-021: no automatic historical run query');
    const first=await refresh(kitchen,revision);
    assert.equal(first.event.at,'2026-11-20T10:16:00Z');
    assert.equal(first.event.ref,'kit-recorder-event');
    assert(!first.event.evidence.some(r=>r.kind==='device_report'));
    const disclosure=panel.getByText('Fundstelle öffnen',{exact:true});
    const tabs=await press(disclosure);
    assert(await disclosure.evaluate(el=>el.parentElement.open));
    await shown(/Regelspur.*Ursache/);
    await shown(/Ziel noch festlegen/);
    await shown(/Vorschau: Aus/);await shown(/Angeforderter Wechsel: Ein/);await shown(/Bestätigter Zustand: nicht bestätigt/);
    for (const [minute, ref, proof] of [['08','manual',/Handvorrang wurde respektiert/],
                                        ['12','automatic',/hat die Regel einen Aus-Auftrag ausgelöst/],
                                        ['21','foreign',/Regelspur.*Ursache offen/]]) {
      await command('latest-'+minute);
      const observed=await refresh(kitchen,revision);
      assert.equal(observed.event.ref,`kit-${ref}-event`);
      assert.equal(observed.event.trace_confirmed,ref!=='foreign');
      assert(observed.event.evidence.every(row=>row.scope.zone_id===kitchen&&row.scope.zone_revision===revision));
      await press(disclosure);await shown(proof);
    }
    await command('latest-16');
    await command('zero');await refresh(kitchen,revision);await shown(/Ziel: 0 % ausdrücklich bestätigt/);
    await shown(/kein Zielquotient.*keine zusätzliche Lichtanforderung/i);
    await command('positive');await refresh(kitchen,revision);await shown(/Nicht berechenbar/);await shown(/202 lx.*fixture.kitchen_meter/);
    await shown(/Eigenlicht.*kein Abschaltgrund/);await shown(/E0\/E100-Entwurf.*keine laufende Regel/);
    await shown(/Bestätigter Zustand: Ein/);
    await command('outage');await refresh(kitchen,revision);await shown(/Bestätigter Zustand: nicht bestätigt/);await shown(/Beleglücke/);
    const failed=await command('snapshot');
    await page.waitForTimeout(300);
    assert.equal((await command('snapshot')).reads,failed.reads,'no automatic retry');
    await command('positive');await refresh(kitchen,revision);
    for (const [label, expected] of [['Styx öffnen',`zone=${kitchen}`],['Verlauf öffnen','timeline=30m']]) {
      const link=panel.getByRole('link',{name:label,exact:true});
      const href=await link.getAttribute('href');assert(href.includes(expected)&&href.includes(`revision=${revision}`));
    }
    await press(panel.getByRole('button',{name:'Inspektor öffnen',exact:true}));
    assert.equal(await page.locator(':focus').getAttribute('id'),'org-load');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    // Hold a real HTTP receipt after the server has materialized it, then switch the browser scope.
    let deliver, received;
    const held=new Promise(resolve=>{received=resolve;});
    const gate=new Promise(resolve=>{deliver=resolve;});
    await page.route(url+scope(kitchen,revision),async route=>{
      const response=await route.fetch();received();await gate;await route.fulfill({response});
    },{times:1});
    await press(button);await held;
    await press(page.getByRole('link',{name:'Habituszonen',exact:true}).filter({visible:true}).first());
    await opening(pantry);
    const next=await refresh(pantry,1);
    assert.equal(next.optical.measurement.value,0);await shown(/Rohmessung: 0 lx/);await shown(/Ziel noch festlegen/);
    const late=page.waitForResponse(r=>r.url()===url+scope(kitchen,revision));deliver();await late;
    assert(!(await panel.textContent()).includes('fixture.kitchen_meter'));
    await command('lux-target');await refresh(pantry,1);
    await shown(/Ziel: 315 lx ausdrücklich bestätigt/);await shown(/Messwert \/ Luxziel: 0 %/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
    const sameEpoch=await command('snapshot');assert.equal(original.database,sameEpoch.database);
    await press(page.getByRole('link',{name:'Habituszonen',exact:true}).filter({visible:true}).first());
    await opening(kitchen);await command('positive');await refresh(kitchen,revision);
    const label=width===320?'Verlauf öffnen':'Styx öffnen';
    const jump=panel.getByRole('link',{name:label,exact:true});
    const chatArrival=page.waitForURL(/\/chat\?/);
    await press(jump);await chatArrival;
    await page.waitForFunction(()=>['brain-question','brain-run'].includes(document.activeElement.id));
    assert.equal(new URL(page.url()).searchParams.get('zone'),kitchen);
    assert.equal(new URL(page.url()).searchParams.get('revision'),String(revision));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    await page.goto(url+'#ps-cockpit');await opening(kitchen);
    let deliverOld, receiveOld;
    const holdingOld=new Promise(resolve=>{receiveOld=resolve;});
    const provideOld=new Promise(resolve=>{deliverOld=resolve;});
    await page.route(url+scope(kitchen,revision),async route=>{
      const response=await route.fetch();assert.equal(response.status(),200);
      const old=await response.json();assert.equal(old.change.confirmed.value,'on');
      receiveOld();await provideOld;await route.fulfill({response});
    },{times:1});
    await press(button);await holdingOld;
    const advanced=await command('advance-revision');assert.equal(advanced.revision,revision+1);
    const afterEdit=await command('snapshot');
    // Externally advance the fixture, then run one real background GET cycle in this document.
    // The operator's native refresh action would request a new HA snapshot and is out of scope.
    await page.evaluate(()=>load({background:true}));
    await page.locator('#ps-structure-body').getByRole('heading',{name:'Küche · neue Revision',exact:true}).waitFor();
    const newest=await refresh(kitchen,advanced.revision);assert.equal(newest.change,null);
    const oldArrival=page.waitForResponse(r=>r.url()===url+scope(kitchen,revision));deliverOld();
    assert.equal((await (await oldArrival).json()).change.confirmed.value,'on');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await shown(/Beleglücke/);
    assert(!(await panel.textContent()).includes('Bestätigter Zustand'));
    const final=await command('snapshot');assert.equal(afterEdit.database,final.database);
    assert.equal(final.writes,0);assert.equal(final.outbound,0);assert.deepEqual([errors,blocked],[[],[]]);
    console.log(JSON.stringify({width,prefix,focusTabs:tabs,chat:label,reads:final.reads,gets:final.gets,writes:final.writes,outbound:final.outbound}));
  } finally {await context?.close();child.stdin.end();await exited;}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.PILOTSUITE_CHROMIUM});
  try {for(const prefix of ['', '/prefix'])for(const width of [1280,320,360])await check(browser,width,prefix);}
  finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
