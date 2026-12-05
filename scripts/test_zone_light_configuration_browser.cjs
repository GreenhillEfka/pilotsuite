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
 const ledger=()=>{const p=read();py.stdin.write('ledger\n');return p;};
 try{
  const {url,store}=await read();assert(Object.keys(store).length);
  browser=await chromium.launch();console.log('Chromium',browser.version());
  const expected=[[/Lux-Grenzwert: 0\.00 lx/,/Gemeinsam verwendet/],[/Sollhelligkeit: 45\.0 %/,/Lux-Grenzwert: 0\.00 lx/],
   [/40 lx · Festwert/],[/0 % · Festwert/,/ausgeschaltet/],[/HA-Quelle nicht verfügbar/],[/mehrdeutig/],
   [/Kein eindeutig belegter/],[/Kein eindeutig belegter/],[/0\.00 lx/,/use_blueprint\/input\/brightness_ref/],
   [/Regelstand geändert/],[/HA-Quelle nicht verfügbar/],[/Zonenzuordnung nicht eindeutig/],[/native Einheit stimmt nicht/]];
  for(const [name,opts] of [['Desktop',{viewport:{width:1280,height:900}}],['Mobil',devices['iPhone 13']]]){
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
    assert.equal(await slot.locator('input,button,form').count(),0);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=Math.ceil(innerWidth)),true);
    await opener.click();
   }
   const refs=payload.items.flatMap(z=>z.light_configuration.entries);
   assert.equal(refs.filter(e=>e.scope==='shared').length,3);
   assert(refs.filter(e=>e.scope==='shared').every(e=>e.affected_zones.length===3));
   assert(refs.every(e=>!Object.hasOwn(e,'_identity')&&!Object.hasOwn(e,'helper_registry_id')));
   const after=await ledger();assert.deepEqual(after.mutations,[]);assert.deepEqual(after.store,store);
   assert.equal(after.calls.length-before.calls.length,11);
   assert.equal(new Set(after.calls.slice(before.calls.length)).size,11);
   assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
   console.log(`${name}: 13/13 Zonen; 11 eindeutige Regel-GET-Äquivalente, gemeinsamer Helper in 3 Zonen, 0 Mutationen, SQLite unverändert`);
   await ctx.close();
  }
 }finally{clearTimeout(deadline);await browser?.close();py.stdin.end();await closed;await rm(dir,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
