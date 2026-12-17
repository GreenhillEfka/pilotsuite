const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const {mkdtemp,rm}=require('node:fs/promises');
const path=require('node:path');
const {tmpdir}=require('node:os');
const {chromium,devices}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');

(async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'w39-all-'));
 const py=spawn(process.env.PYTHON||'python3',[path.join(__dirname,'zone_light_configuration_browser_fixture.py'),dir],{
  env:{...process.env,PYTHONPATH:path.resolve(__dirname,'../pilotsuite'),PYTHONDONTWRITEBYTECODE:'1'},stdio:['pipe','pipe','inherit']});
 const lines=createInterface({input:py.stdout});
 const closed=once(py,'close');
 const read=()=>Promise.race([once(lines,'line').then(([s])=>JSON.parse(s)),closed.then(([code])=>{throw Error(`fixture exited ${code}`);})]);
 const deadline=setTimeout(()=>py.kill(),45000);
 let browser;
 const send=command=>{const p=read();py.stdin.write(command+'\n');return p;};
 const ledger=()=>send('ledger');
 try{
  const {url,store}=await read();assert(Object.keys(store).length);
  browser=await chromium.launch();console.log('Chromium',browser.version());
  const expected=[[/Lux-Grenzwert: 0\.00 lx/,/Gemeinsam verwendet/,/Wertebereich: 0–100 lx · Schritt 0\.25 lx/],[/Sollhelligkeit: 45\.0 %/,/Lux-Grenzwert: 0\.00 lx/],
   [/40 lx · Festwert/,/Vorschau gesperrt: Festwert in der Regel/],[/0 % · Festwert/,/ausgeschaltet/],[/HA-Quelle nicht verfügbar/],[/Vorschau gesperrt: Native Helper-Identität ist mehrdeutig/],
   [/Kein eindeutig belegter/],[/Kein eindeutig belegter/],[/0\.00 lx/,/use_blueprint\/input\/brightness_ref/],
   [/Regelstand geändert/],[/HA-Quelle nicht verfügbar/],[/Zonenzuordnung nicht eindeutig/],[/native Einheit stimmt nicht/]];
  for(const [name,opts] of [['Desktop',{viewport:{width:1280,height:900}}],['Mobil',devices['iPhone 13']]]){
   await send('restore-range');
   const before=await ledger();
   const ctx=await browser.newContext({...opts,serviceWorkers:'block'});
   const p=await ctx.newPage();p.setDefaultTimeout(5000);
   const errors=[], blocked=[];p.on('pageerror',err=>errors.push(err.message));
   await p.route('**/*',r=>{if(r.request().method()==='GET'&&r.request().url().startsWith(url))return r.continue();blocked.push(r.request().url());return r.abort();});
   const response=p.waitForResponse(r=>r.url()===url+'api/v1/habitus-inventory');
   await p.goto(url);const res=await response;assert.equal(res.status(),200);const payload=await res.json();
   assert.equal(payload.items.length,13);assert(payload.items.every(z=>z.light_configuration),'zone light configuration absent');
   for(let i=1;i<=13;i++){
    const zone=p.locator(`details.ps-habitus-branch[data-anchor-id="binary_sensor.anchor_${i}"]`);
    const opener=zone.locator(':scope > summary');await opener.focus();await p.keyboard.press('Enter');
    const slot=zone.locator('[data-ps-light-configuration]');await slot.waitFor();
    const trigger=slot.locator(':scope > summary');await trigger.focus();await p.keyboard.press('Enter');
    for(const re of expected[i-1])assert.match(await slot.innerText(),re,`zone ${i}`);
    const ranged=[1,2,9].includes(i);
    assert.equal(await slot.getByRole('button',{name:'Lux-Vorschau öffnen'}).count(),Number(ranged));
    assert.equal(await slot.locator('input,form').count(),0);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=Math.ceil(innerWidth)),true);
    await opener.click();
   }
   const refs=payload.items.flatMap(z=>z.light_configuration.entries);
   const first=payload.items.find(z=>z.anchor_id==='binary_sensor.anchor_1').light_configuration;
   assert.equal(first.entries[0].range.revision,first.rules[0].revision);
   assert.match(first.entries[0].range.binding,/^[0-9a-f]{64}$/);
   const openZone=async()=>{
    const zone=p.locator('details.ps-habitus-branch[data-anchor-id="binary_sensor.anchor_1"]');
    if(!await zone.evaluate(n=>n.open))await zone.locator(':scope > summary').press('Enter');
    const slot=zone.locator('[data-ps-light-configuration]');
    if(!await slot.evaluate(n=>n.open))await slot.locator(':scope > summary').press('Enter');
    return slot;
   };
   const slot=await openZone();
   const start=slot.getByRole('button',{name:'Lux-Vorschau öffnen'});
   await start.press('Enter');
   const value=slot.getByRole('spinbutton',{name:'Vorgeschlagener Grenzwert (lx)'});
   const check=slot.getByRole('button',{name:'Alt und Neu vergleichen'});
   for(const invalid of ['-0.25','100.25','0.3','']){
    await value.fill(invalid);await check.click();
    assert.equal(await slot.getByText(/^Aktuell: .* → Vorschlag:/).count(),0);
   }
   for(const valid of ['100','0.25','0']){
    await value.fill(valid);await check.click();
    await slot.getByText(`Aktuell: 0.00 lx → Vorschlag: ${valid} lx`,{exact:true}).waitFor();
    await slot.getByRole('button',{name:'Zurück zum Entwurf'}).press('Enter');
    assert.equal(await value.inputValue(),valid);
   }
   await slot.getByRole('button',{name:'Abbrechen'}).press('Enter');
   assert.equal(await value.count(),0);
   assert.equal(await start.evaluate(el=>el===document.activeElement),true);
   await start.press('Enter');assert.equal(await value.inputValue(),'0.00');
   await value.fill('10.25');await check.click();
   await send('remove-range');
   const refreshed=p.waitForResponse(r=>r.url()===url+'api/v1/habitus-inventory');
   await p.getByRole('button',{name:'HA-Zonen erneut lesen'}).click();
   const updated=await (await refreshed).json();
   const blueprint=updated.items.find(z=>z.anchor_id==='binary_sensor.anchor_9').light_configuration;
   assert.equal(blueprint.rules[0].state,'revision_changed');
   assert.deepEqual(blueprint.entries,[]);
   const current=await openZone();
   await current.getByText(/Vorschau gesperrt: Nativer Wertebereich nicht belegt/).waitFor();
   assert.equal(await current.getByText(/Vorschlag: 10\.25/).count(),0);
   assert.equal(refs.filter(e=>e.scope==='shared').length,3);
   assert(refs.filter(e=>e.scope==='shared').every(e=>e.affected_zones.length===3));
   assert(refs.every(e=>!Object.hasOwn(e,'_identity')&&!Object.hasOwn(e,'helper_registry_id')));
   const after=await ledger();assert.deepEqual(after.mutations,[]);assert.deepEqual(after.store,store);
   assert.equal(after.calls.length-before.calls.length,22);
   assert.equal(new Set(after.calls.slice(before.calls.length)).size,11);
   assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
   console.log(`${name}: 13/13 Zonen; Vorschau/Bereich/Schritt/0, Abbruch, Entzug; 2×11 Regel-Leseaufrufe, keine weiteren Requests für den Entwurf, 0 Mutationen, SQLite unverändert`);
   await ctx.close();
  }
 }finally{clearTimeout(deadline);await browser?.close();py.stdin.end();await closed;await rm(dir,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
