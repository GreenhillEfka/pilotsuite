const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {mkdtemp, rm} = require('node:fs/promises');
const path = require('node:path');
const {tmpdir} = require('node:os');
const {chromium, devices} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

(async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'w39-rule-browser-'));
 const root=path.resolve(__dirname,'..');
 const py=spawn(process.env.PYTHON || 'python3',[path.join(__dirname,'light_dependencies_browser_fixture.py'),dir],{
  env:{PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR,PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:path.join(root,'pilotsuite')},
  stdio:['pipe','pipe','inherit']});
 const lines=createInterface({input:py.stdout});
 const closed=once(py,'close');
 const read=()=>Promise.race([once(lines,'line').then(([s])=>JSON.parse(s)),closed.then(([code])=>{throw Error(`fixture exited ${code}`);})]);
 const command=async name=>{const reply=read();py.stdin.write(name+'\n');return reply;};
 let browser;
 const deadline=setTimeout(()=>py.kill(),45000);
 try{
  const {url,store}=await read(); assert(Object.keys(store).length>0,'SQLite ledger must not be empty');
  browser=await chromium.launch();console.log('Chromium',browser.version());
  for(const [label,opts] of [['Desktop',{viewport:{width:1280,height:900}}],['Mobil',devices['iPhone 13']]]){
   await command('verified');
   const context=await browser.newContext({...opts,serviceWorkers:'block'});
   const page=await context.newPage();page.setDefaultTimeout(5000);
   const errors=[], attempted=[];page.on('pageerror',err=>errors.push(err.message));
   await page.route('**/*',r=>{const req=r.request();if(req.method()==='GET'&&req.url().startsWith(url))return r.continue();attempted.push(req.url());return r.abort();});
   const zone=page.locator('details.ps-habitus-branch[data-anchor-id="binary_sensor.office_anchor"]');
   const note=zone.locator('[data-ps-light-dependencies]');
   const neighbor=page.locator('details.ps-habitus-branch[data-anchor-id="binary_sensor.store_anchor"]');
   const refresh=async mode=>{
    await command(mode);
    const response=page.waitForResponse(r=>r.url()===url+'api/v1/habitus-inventory');
    await page.getByRole('button',{name:'HA-Zonen erneut lesen'}).click();
    const received=await response;assert.equal(received.status(),200);return received.json();
   };
   const initial=page.waitForResponse(r=>r.url()===url+'api/v1/habitus-inventory');
   const before=await command('ledger');
   await page.goto(url);const body=await (await initial).json();
   const opener=zone.locator(':scope > summary');await opener.focus();await page.keyboard.press('Enter');
   assert.equal(await zone.evaluate(el=>el.open),true);
   assert.equal(await note.isVisible(),true,'missing read-only dependency notice in the existing zone');
   const docs=zone.locator('[data-ps-inline-zone-doc]');
   await docs.locator(':scope > summary').press('Enter');
   assert.equal(await docs.getByRole('button',{name:'Automation · automation.office_light',exact:true}).isVisible(),true);
   assert.equal(await neighbor.locator('[data-ps-inline-zone-doc]').count(),0);
   const ruleNav=page.locator('.ps-nav a[href="#ps-documentation"]');
   assert.equal(await ruleNav.count(),1);
   assert.equal((await ruleNav.textContent()).trim(),'Automationen & Szenen');
   assert.equal(body.items.find(z=>z.anchor_id==='binary_sensor.office_anchor').light_dependencies.state,'confirmed');
   const summary=note.locator('summary');await summary.focus();await page.keyboard.press('Enter');
   const content=await note.innerText();
   assert.match(content,/Konfigurierter Grenzwert: 70 lx · kein Messwert/);
   assert.match(content,/Direkt belegt.*Unterschreitungsprüfung.*Startfreigabe/s);
   assert.match(content,/Schutz im belegten Regelstand.*Automatikfreigabe.*Pause/s);
   assert.match(content,/Gemeinsam genutzt: nicht nachgewiesen.*Unbekannt: weitere Verbraucher/s);
   assert.equal(await note.locator('button,input,form,a').count(),0);
   assert.equal(await neighbor.locator('[data-ps-light-dependencies]').count(),0);
   assert.equal(await summary.evaluate(el=>el===document.activeElement),true);
   assert.equal((await command('ledger')).reads,before.reads+1,'opening must not read HA again');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= Math.ceil(innerWidth)),true);
   for(const [mode,expected] of [['missing','missing'],['ambiguous','ambiguous'],['replacement','mismatch'],['unavailable','confirmed']]){
    const fresh=await refresh(mode);assert.equal(fresh.items.find(z=>z.anchor_id==='binary_sensor.office_anchor').light_dependencies.state,expected);
    if(!await zone.evaluate(el=>el.open))await opener.click();
    await note.waitFor();if(!await note.evaluate(el=>el.open))await summary.click();
    const text=await note.innerText();assert.doesNotMatch(text,/70 lx/);
    if(mode==='unavailable')assert.match(text,/Grenzwert derzeit nicht lesbar/);else {assert.match(text,/Unbekannt/);assert.doesNotMatch(text,/Startfreigabe|Automatikfreigabe/);}
   }
   for(const [mode,expected] of [['zero',0],['wrong-unit',null]]){
    const fresh=await refresh(mode);assert.equal(fresh.items.find(z=>z.anchor_id==='binary_sensor.office_anchor').light_dependencies.threshold_lx,expected);
    if(!await zone.evaluate(el=>el.open))await opener.click();
    if(!await note.evaluate(el=>el.open))await summary.click();
    assert.match(await note.innerText(),expected===0?/Grenzwert: 0 lx · kein Messwert/:/Grenzwert derzeit nicht lesbar/);
   }
   const withdrawn=await refresh('unpinned');assert(withdrawn.items.every(z=>!z.light_dependencies));await note.waitFor({state:'detached'});
   await refresh('verified');await note.waitFor({state:'attached'});
   const after=await command('ledger');assert.equal(after.reads,before.reads+9);assert.deepEqual(after.store,store);assert.deepEqual(after.mutations,[]);
   assert.deepEqual(errors,[]);assert.deepEqual(attempted,[]);
   console.log(`${label}: PASS (echtes Inventory-GET, Fokus, Wert/Regel/Schutz, fehlend/mehrdeutig/ersetzt, gelöschter Pin, Wiederkehr, SQLite unverändert)`);
   await context.close();
  }
 } finally {clearTimeout(deadline);await browser?.close();py.stdin.end();await closed;await rm(dir,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
