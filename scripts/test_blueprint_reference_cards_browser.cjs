'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://blueprint.fixture/**',route=>route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='blueprint.fixture',route=>route.abort());await page.goto('http://blueprint.fixture/');
  const asset=bundled?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js';
  await page.addScriptTag({path:path.resolve(__dirname,asset)});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,bundled)=>{
   const anchor='binary_sensor.demo',connection=Object.assign(new EventTarget(),{connected:true}),states={},entities={};
   const rows=[['alpha','Alpha Küche','author/motion.yaml'],['beta','Beta Büro','author/motion.yaml'],['gamma','Gamma Küche','another/motion.yaml'],['none','Original ohne Verweis',null],['invalid','Ungültiger Verweis','../private.yaml'],['unbound','Fehlende Original-ID','author/motion.yaml'],['malformed','Ungültiger Zustand','author/motion.yaml'],['newline','Zeilenumbruch im Verweis','author\n/motion.yaml'],['long','Lange Regel','x'.repeat(60)+'/'+'y'.repeat(60)+'/'+'z'.repeat(55)+'.yaml']].map(([key,name,origin])=>{
    const entity='automation.'+key;states[entity]={entity_id:entity,state:'on',attributes:{id:key,friendly_name:name}};
    entities[entity]={entity_id:entity,area_id:'demo',labels:['demo'],platform:'automation'};
    if(key==='malformed')states[entity].attributes.restored=0;
    return {entity,name,...(key==='unbound'?{}:{editor_id:key}),sources:[],targets:[],...(origin?{blueprint_reference:origin}:{})};
   });
   entities[anchor]={entity_id:anchor,area_id:'demo',labels:['habitus_zone','demo'],platform:'fixture'};
   states[anchor]={entity_id:anchor,state:'on',attributes:{device_class:'occupancy'}};
   window.calls=[];window.rows=rows;window.holdBlueprint=false;window.pendingBlueprint=null;
   window.ruleWatchMode='ready';window.ruleWatches=[];window.emitRuleRegistry=()=>{for(const t of [...ruleWatches])if(!t.stopped)t.invalidate();};
   const watchNativeRuleScope=invalidate=>{const t={invalidate,stopped:false,resolve:null};ruleWatches.push(t);
    const ready=ruleWatchMode==='hold'?new Promise(resolve=>t.resolve=resolve):Promise.resolve(ruleWatchMode==='ready');
    return {ready,stop(){t.stopped=true;t.resolve?.(false);}};};
   const options={connection,user:{id:'fixture-owner',is_admin:true},states,...(bundled?{watchNativeRuleScope}:{entities}),panels:{},panelContract:{legacy:false},
    async callWS(req){const key=req.type.split('/').pop();calls.push([key,req.anchor??null]);
     if(key==='workspace')return req.anchor?{zone:'Testzone',members:[],scenes:[],rule_parameters:[],subrooms:[]}:{zones:[{anchor,name:'Testzone'}]};
     if(key==='brain_topology'){if(window.holdBlueprint)return new Promise(resolve=>window.pendingBlueprint=()=>resolve({rules:rows}));return {rules:rows};}
     if(key==='automation_yaml'&&req.entity==='automation.alpha'){
      if(req.operation==='read')return {yaml:'alias: Original\n',revision:'fixture'};
      if(req.operation==='preview')return {diff:'fixture diff',proof:'fixture-proof'};
      if(req.operation==='save')return new Promise((resolve,reject)=>window.rejectFixtureSave=()=>reject(Error('Fixture save not committed')));
     }throw Error('unexpected command');}};
   if(bundled)el.dataset.pilotAppShell='true';el.hass=options;window.panel=el;window.options=options;
   el.openView('rules',{anchor,section:'rules'});
  },bundled);
  const card=name=>host.locator('.zone-rule-card').filter({has:page.getByRole('heading',{name,exact:true})});
  const alpha=card('Alpha Küche').locator('[data-ps-rule-blueprint]'),beta=card('Beta Büro').locator('[data-ps-rule-blueprint]'),gamma=card('Gamma Küche').locator('[data-ps-rule-blueprint]');
  await alpha.waitFor();assert.match(await alpha.textContent(),/author\/motion\.yaml · 2 passende Regelkarten dieser Zone/);
  assert.match(await beta.textContent(),/2 passende Regelkarten dieser Zone/);assert.match(await gamma.textContent(),/another\/motion\.yaml · 1 passende Regelkarte dieser Zone/);
  for(const name of ['Original ohne Verweis','Ungültiger Verweis','Fehlende Original-ID','Ungültiger Zustand','Zeilenumbruch im Verweis'])assert.equal(await card(name).locator('[data-ps-rule-blueprint]').textContent(),'Blueprint-Herkunft nicht bestätigt.');
  assert.equal(await host.getByText('../private.yaml',{exact:false}).count(),0);
  const long=card('Lange Regel').locator('[data-ps-rule-blueprint]');assert(await long.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  const calls=()=>page.evaluate(()=>window.calls);const before=await calls();
  assert.equal(before.filter(x=>x[0]==='brain_topology').length,1);assert(!before.some(x=>x[0]!=='workspace'&&x[0]!=='brain_topology'));
  const search=host.getByRole('searchbox');await search.fill('Küche');
  assert.match(await alpha.textContent(),/ · 1 passende Regelkarte dieser Zone/);assert.equal(await beta.isVisible(),false);assert.match(await gamma.textContent(),/ · 1 passende Regelkarte dieser Zone/);
  await search.fill('');assert.match(await alpha.textContent(),/ · 2 passende Regelkarten dieser Zone/);assert.deepEqual(await calls(),before);
  await page.evaluate(bundled=>{const {panel,options}=window;
   if(bundled)options.states['automation.beta']={...options.states['automation.beta'],attributes:{id:'other'}};
   else options.entities['automation.beta'].area_id='other';
   panel.hass={...options,states:{...options.states}};
  },bundled);
  assert.equal(await beta.textContent(),'Blueprint-Herkunft nicht bestätigt.');assert.match(await alpha.textContent(),/ · 1 passende Regelkarte dieser Zone/);
  // Restore replacement explicitly, then hold the next exact topology response.
  await page.evaluate(bundled=>{const {panel,options}=window;
   if(bundled)options.states['automation.beta']={...options.states['automation.beta'],attributes:{id:'beta'}};
   else options.entities['automation.beta'].area_id='demo';
   panel.hass={...options,states:{...options.states}};window.holdBlueprint=true;
   panel.openView('rules',{anchor:'binary_sensor.demo',section:'rules'});
  },bundled);
  await page.waitForFunction(()=>typeof pendingBlueprint==='function');
  await page.evaluate(()=>{const {panel,options}=window;
   options.states['automation.alpha']={...options.states['automation.alpha'],attributes:{id:'replacement'}};
   panel.hass={...options,states:{...options.states}};window.pendingBlueprint();window.holdBlueprint=false;
  });
  await alpha.waitFor();assert.equal(await alpha.textContent(),'Blueprint-Herkunft nicht bestätigt.');
  assert.match(await beta.textContent(),/ · 1 passende Regelkarte dieser Zone/);
  // Old response neither reappears when the state changes back, nor after role loss.
  await page.evaluate(()=>{const {panel,options}=window;options.states['automation.alpha']={...options.states['automation.alpha'],attributes:{id:'alpha'}};panel.hass={...options,states:{...options.states}};});
  assert.equal(await alpha.textContent(),'Blueprint-Herkunft nicht bestätigt.');
  const afterHeld=await calls();assert.equal(afterHeld.filter(x=>x[0]==='brain_topology').length,2);
  if(bundled){
   const topologyCount=async()=> (await calls()).filter(x=>x[0]==='brain_topology').length;
   const watchCount=()=>page.evaluate(()=>ruleWatches.length),beforeWatch=await watchCount(),beforeRead=await calls();
   const retry=host.getByRole('button',{name:'Regelstruktur erneut laden',exact:true});
   // Exact existing scoped read waits for the registry event readiness.
   await page.evaluate(()=>{ruleWatchMode='hold';panel.openView('rules',{anchor:'binary_sensor.demo',section:'rules'});});
   await page.waitForFunction(n=>ruleWatches.length===n+1,beforeWatch);assert.deepEqual(await calls(),beforeRead);
   // Invalidation before ACK may not bless either pending response. Ordinary
   // rule cards still load after the optional readiness decision.
   await page.evaluate(()=>{ruleWatchMode='ready';emitRuleRegistry();ruleWatches.at(-1).resolve(true);});
   await card('Alpha Küche').waitFor();await retry.waitFor();assert.equal(await host.getByText(/Geladener Blueprint-Verweis/).count(),0);
   assert.equal(await topologyCount(),3);assert.equal(await page.evaluate(()=>ruleWatches.at(-1).stopped),true);
   await retry.click();await alpha.waitFor();assert.match(await alpha.textContent(),/2 passende Regelkarten/);
   const oldWatch=await watchCount();
   // Current same-mounted card withdrawal, no automatic read, old callback
   // cannot touch a new exact view; rule's ordinary card remains visible.
   const beforeRevoke=await calls(),sameCard=await card('Alpha Küche').elementHandle();
   await page.evaluate(()=>emitRuleRegistry());await retry.waitFor();assert.equal(await host.getByText(/Geladener Blueprint-Verweis/).count(),0);assert.equal(await sameCard.evaluate(el=>el.isConnected),true);assert.deepEqual(await calls(),beforeRevoke);
   await retry.click();await alpha.waitFor();assert.match(await alpha.textContent(),/2 passende Regelkarten/);
   await page.evaluate(n=>ruleWatches[n-1].invalidate(),oldWatch);assert.match(await alpha.textContent(),/2 passende Regelkarten/);
   // Held exact topology response invalidated after watcher ACK (no stale notes).
   await page.evaluate(()=>{holdBlueprint=true;panel.openView('rules',{anchor:'binary_sensor.demo',section:'rules'});});await page.waitForFunction(()=>typeof pendingBlueprint==='function');
   const heldCalls=await calls();await page.evaluate(()=>{emitRuleRegistry();pendingBlueprint();pendingBlueprint=null;holdBlueprint=false;});await card('Alpha Küche').waitFor();await retry.waitFor();assert.equal(await host.getByText(/Geladener Blueprint-Verweis/).count(),0);assert.deepEqual(await calls(),heldCalls);
   // Optional watch denial leaves ordinary rule cards, not stale provenance.
   await page.evaluate(()=>{ruleWatchMode='denied';});await retry.click();await card('Alpha Küche').waitFor();await retry.waitFor();assert.equal(await host.getByText(/Geladener Blueprint-Verweis/).count(),0);assert.equal(await card('Beta Büro').isVisible(),true);
   const deniedCalls=await calls();await page.waitForTimeout(100);assert.deepEqual(await calls(),deniedCalls);
   await page.evaluate(()=>{ruleWatchMode='ready';});await retry.click();await alpha.waitFor();assert.match(await alpha.textContent(),/2 passende Regelkarten/);
   const utilityCalls=await calls();await page.evaluate(()=>panel.ruleBlueprints.clear());await retry.waitFor();assert.equal(await host.getByText(/Geladener Blueprint-Verweis/).count(),0);assert.deepEqual(await calls(),utilityCalls);assert.equal(await page.evaluate(()=>ruleWatches.at(-1).stopped),true);
   await retry.click();await alpha.waitFor();assert.match(await alpha.textContent(),/2 passende Regelkarten/);
   // The newly introduced retry is an ordinary editor departure, not an
   // escape hatch around the existing actual YAML draft/save guard.
   await card('Alpha Küche').getByText('Erweitert: YAML',{exact:true}).click();
   const field=card('Alpha Küche').getByRole('textbox',{name:'YAML der Originalregel: Alpha Küche'});
   await field.fill('alias: Entwurf\n');
   await page.evaluate(()=>emitRuleRegistry());await retry.waitFor();
   const dirtyCalls=await calls(),guard=host.getByRole('region',{name:'Ungespeicherte Änderungen',exact:true});
   await retry.click();await guard.getByText(/ungespeicherte YAML-Entwürfe/).waitFor();
   await guard.getByRole('button',{name:'Im Editor bleiben'}).click();assert.equal(await field.inputValue(),'alias: Entwurf\n');assert.deepEqual(await calls(),dirtyCalls);
   // A deliberate mock save remains in flight, then fails without mutating any
   // rule; the same retry may not discard an active save or reread workspace.
   await card('Alpha Küche').getByRole('button',{name:'YAML prüfen'}).click();
   await card('Alpha Küche').getByRole('button',{name:'Geprüfte Regel speichern'}).click();
   await page.waitForFunction(()=>typeof rejectFixtureSave==='function');const savingCalls=await calls();
   await retry.click();await guard.getByText(/Eine Regel wird noch gespeichert/).waitFor();
   assert.equal(await guard.getByRole('button',{name:'Entwürfe verwerfen und weiter',includeHidden:true}).isVisible(),false);assert.deepEqual(await calls(),savingCalls);
   await guard.getByRole('button',{name:'Im Editor bleiben'}).click();await page.evaluate(()=>rejectFixtureSave());
   await field.waitFor({state:'visible'});assert.equal(await field.inputValue(),'alias: Entwurf\n');
   const beforeDiscard=await calls();await retry.click();await guard.getByText(/ungespeicherte YAML-Entwürfe/).waitFor();
   const staleRetry=await retry.elementHandle();await guard.getByRole('button',{name:'Entwürfe verwerfen und weiter'}).click();await alpha.waitFor();
   assert.deepEqual((await calls()).slice(beforeDiscard.length),[['workspace','binary_sensor.demo'],['brain_topology','binary_sensor.demo']]);
   const afterDiscard=await calls();await staleRetry.evaluate(el=>el.click());assert.deepEqual(await calls(),afterDiscard);
  }
  const beforeRoleLoss=await calls();await page.evaluate(()=>{window.panel.hass={...window.options,user:{id:'fixture-owner',is_admin:false}};});
  assert.equal(await host.getByText(/Geladener Blueprint-Verweis/).count(),0);assert.deepEqual(await calls(),beforeRoleLoss);
  await page.close();console.log((bundled?'App ':'Native ')+width+': existing rule cards exact path, filtered counts, unknown/malformed, width, held old response/replacement, missing ID/invalid flags, stale identity and role clear, App watch-before-read/held response/revoke/denial/utility and explicit retry, no additional query/action');
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
