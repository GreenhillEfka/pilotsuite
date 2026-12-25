'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.route('http://house-weather.fixture/**',route=>route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='house-weather.fixture',route=>route.abort());
  await page.goto('http://house-weather.fixture/');await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.demo_zone',id='weather.exact',other='weather.foreign',
    connection=Object.assign(new EventTarget(),{connected:true}),basis='explicit_native_house_weather_reference';
   const present='binary_sensor.demo_present',unclear='binary_sensor.demo_unknown';
   const zones=[{anchor,name:'Testzone',state:'off'},{anchor:present,name:'Anwesende Zone',state:'on'},{anchor:unclear,name:'Unbekannte Zone',state:'unknown'}];
   const presence_observation={basis:'authorized_workspace_presence_anchors_only',status:'partial',visible_anchors:3,present:1,absent:1,unknown:1};
   const states={[anchor]:{entity_id:anchor,state:'off',attributes:{device_class:'presence'}},[present]:{entity_id:present,state:'on',attributes:{device_class:'presence'}},
    [unclear]:{entity_id:unclear,state:'unknown',attributes:{device_class:'presence'}},[id]:{entity_id:id,state:'sunny',last_changed:'2026-12-23T10:00:00Z',last_reported:'2026-12-23T12:40:00Z',last_updated:'2026-12-23T12:34:56.123456Z',attributes:{temperature:987}},[other]:{entity_id:other,state:'fog'},'weather.mirror':{entity_id:'weather.mirror',state:'rainy'},
     'sensor.local_rain_gauge':{entity_id:'sensor.local_rain_gauge',state:'unavailable'}};
   window.ops=[];window.mode='good';window.houseWatches=[];
   const watchNativeBrainScope=invalidate=>{
    const w={active:true,invalidate};houseWatches.push(w);
    return {ready:Promise.resolve(true),current:()=>w.active,stop:()=>{w.active=false;}};
   };
   window.houseRegistryEvent=()=>{for(const w of houseWatches.filter(w=>w.active))w.invalidate();};
   window.houseWatchCount=()=>({joined:houseWatches.length,active:houseWatches.filter(w=>w.active).length});
   el.hass={connection,user:{id:'fixture',is_admin:app},config:{time_zone:'Europe/Berlin'},states,entities:{},...(app?{panelContract:{legacy:false,mode:'native'},watchNativeBrainScope}:{}),
    callWS:async req=>{
     ops.push(req);if(!req.type.endsWith('/workspace')||req.anchor)throw Error('unexpected query');
     const result={zones,...(mode==='weather-only'?{}:{presence_observation}),...(mode==='old'?{}:{weather_observation:mode==='unknown'?
       {basis,status:'unknown'}:{basis,status:'observed',entity:id,condition:'sunny'}})};
     if(window.holdOverview)return new Promise(resolve=>window.releaseOverview=()=>resolve(result));
     return result;
    }};
   window.change=(state,attributes={},last_updated)=>{el.hass={...el.ha,states:{...el.ha.states,[id]:{entity_id:id,state,attributes,...(last_updated===undefined?{}:{last_updated})}}};};
   window.weatherIdentityCase=mode=>{
    const verified={entity_id:id,state:'sunny',last_updated:'2026-12-23T12:37:00Z',attributes:{}},next={...el.ha.states,[id]:verified};
    if(mode==='foreign')next[id]={...verified,entity_id:other};
    else if(mode==='inherited-id'){const {entity_id,...own}=verified;next[id]=Object.assign(Object.create({entity_id}),own);}
    else if(mode==='inherited-key'){delete next[id];Object.setPrototypeOf(next,{[id]:verified});}
    else if(mode==='missing-attributes'){const {attributes,...own}=verified;next[id]=own;}
    else if(mode==='bad-attributes')next[id]={...verified,attributes:[]};
    else if(mode==='inherited-time'){const {last_updated,...own}=verified;next[id]=Object.assign(Object.create({last_updated}),own);}
    el.hass={...el.ha,states:next};
   };
   window.mixedPresence=restored=>{el.hass={...el.ha,states:{...el.ha.states,[present]:{...states[present],attributes:{device_class:'presence',restored}}}};};
   window.missingRegistry=()=>{const original=el.ha.entities;el.hass={...el.ha,entities:undefined};el.hass={...el.ha,entities:original};};
   window.withdraw=()=>{el.hass={...el.ha,entities:{}};};
   window.openCase=mode=>{window.mode=mode;const previous=ops.length;el.openView('zones');return previous;};
   window.openHeld=()=>{window.holdOverview=true;window.releaseOverview=null;openCase('good');};
   window.finishHeld=reason=>{if(reason==='missing')missingRegistry();else if(reason==='registry')houseRegistryEvent();else withdraw();window.holdOverview=false;releaseOverview();};
   window.houseRole=admin=>{el.hass={...el.ha,user:{...el.ha.user,is_admin:admin}};};
   window.houseNoWatch=missing=>{el.ha.watchNativeBrainScope=missing?undefined:watchNativeBrainScope;};
   el.openView('zones');
  },bundled);
  const weather=host.locator('[data-ps-house-weather]');
  await weather.getByText('Sonnig',{exact:true}).waitFor();assert.equal(await weather.count(),1);
  await weather.getByText('Wetterreferenz · gemeldet:',{exact:true}).waitFor();
  const coverage=host.locator('[data-ps-presence-coverage]');
  await coverage.getByText('Datenabdeckung: 2/3 sichtbare Zonen mit bekanntem Anwesenheitszustand',{exact:true}).waitFor();
  const stamp=weather.locator('.ps-house-weather-time'),time=stamp.locator('time');
  assert.equal(await time.getAttribute('datetime'),'2026-12-23T12:34:56.123456Z');assert.match(await time.textContent(),/23\.12\.26.*13:34:56/);
  assert.match(await stamp.textContent(),/^HA-Aktualisierung:/);assert.match(await stamp.getAttribute('title'),/nicht Messzeit/);assert.equal(await time.evaluate(el=>!!el.closest('[role=status]')),false,'update time is not a repeated condition announcement');
  if(process.env.PILOTSUITE_VISUAL_SCREENSHOTS)await weather.screenshot({path:path.join(process.env.PILOTSUITE_VISUAL_SCREENSHOTS,'weather-axis-after-'+(bundled?'app':'native')+'-'+width+'.png')});
  assert(await weather.evaluate(el=>el.clientWidth>=el.scrollWidth));
  assert.doesNotMatch(await weather.textContent(),/987|Nebel/);
  const reads=await page.evaluate(()=>ops.length);
  if(bundled){assert.deepEqual(await page.evaluate(()=>houseWatchCount()),{joined:2,active:1});assert.deepEqual(await page.evaluate(()=>houseWatches.map(w=>w.active)),[false,true]);}
  await page.evaluate(()=>change('rainy',{forecast:[{condition:'sunny'}]},'2026-12-23T13:35:00+01:00'));await weather.getByText('Regen',{exact:true}).waitFor();
  assert.equal(await time.getAttribute('datetime'),'2026-12-23T13:35:00+01:00');assert.match(await time.textContent(),/13:35:00/);
  assert.doesNotMatch(await weather.textContent(),/Sonnig|Nebel|rain_gauge|mirror/);
  const noise=await weather.evaluate(async el=>{const condition=el.querySelector('[role=status]');let mutations=0;
   const observer=new MutationObserver(records=>mutations+=records.length);observer.observe(condition,{subtree:true,attributes:true,childList:true,characterData:true});
   window.change('rainy',{},'2026-12-23T13:36:00+01:00');await Promise.resolve();mutations+=observer.takeRecords().length;observer.disconnect();return mutations;});
  assert.equal(noise,0,'timestamp-only HA update does not announce unchanged weather again');assert.match(await time.textContent(),/13:36:00/);
  await page.evaluate(()=>change('rainy',{restored:true},'2026-12-23T13:36:00+01:00'));await weather.getByText('Nicht verfügbar',{exact:true}).waitFor();
  assert.equal(await stamp.isVisible(),false);assert.equal(await time.getAttribute('datetime'),null);assert.equal(await time.textContent(),'');
  await page.evaluate(()=>change('not-a-weather-state',{},'2026-12-23T13:36:00+01:00'));await weather.getByText('Nicht verfügbar',{exact:true}).waitFor();assert.equal(await stamp.isVisible(),false);
  await page.evaluate(()=>change('sunny'));await weather.getByText('Sonnig',{exact:true}).waitFor();
  await stamp.getByText('Zeitpunkt unbekannt',{exact:true}).waitFor();assert.equal(await time.isVisible(),false);
  for(const invalid of ['2026-02-30T12:34:56Z','2026-12-23T12:34:56','2026-12-23T24:34:56Z','not-a-time']){
   await page.evaluate(stamp=>change('sunny',{},stamp),invalid);await stamp.getByText('Zeitpunkt unbekannt',{exact:true}).waitFor();assert.equal(await time.getAttribute('datetime'),null);
  }
  await page.evaluate(()=>change('sunny',{},'2026-12-23T12:37:00Z'));assert.match(await time.textContent(),/13:37:00/);
  for(const mode of ['foreign','inherited-id','inherited-key','missing-attributes','bad-attributes']){
   await page.evaluate(mode=>weatherIdentityCase(mode),mode);
   assert.equal(await weather.getByText('Nicht verfügbar',{exact:true}).count(),1,mode);
   assert.equal(await stamp.isVisible(),false);assert.equal(await time.getAttribute('datetime'),null);assert.equal(await time.textContent(),'');
   await page.evaluate(()=>weatherIdentityCase('exact'));await weather.getByText('Sonnig',{exact:true}).waitFor();
  }
  await page.evaluate(()=>weatherIdentityCase('inherited-time'));
  await weather.getByText('Sonnig',{exact:true}).waitFor();
  await stamp.getByText('Zeitpunkt unbekannt',{exact:true}).waitFor();assert.equal(await time.getAttribute('datetime'),null);
  await page.evaluate(()=>weatherIdentityCase('exact'));
  await page.evaluate(()=>mixedPresence(true));await coverage.getByText('Datenabdeckung: 1/3 sichtbare Zonen mit bekanntem Anwesenheitszustand',{exact:true}).waitFor();
  await weather.getByText('Sonnig',{exact:true}).waitFor();
  await page.evaluate(()=>mixedPresence(false));await coverage.getByText('Datenabdeckung: 2/3 sichtbare Zonen mit bekanntem Anwesenheitszustand',{exact:true}).waitFor();
  await page.evaluate(()=>missingRegistry());
  assert.equal(await coverage.count(),0,'temporary loss of registry source cannot restore old presence coverage');
  await weather.getByText('Nicht verfügbar',{exact:true}).waitFor();assert.equal(await stamp.isVisible(),false);assert.equal(await time.getAttribute('datetime'),null);
  assert.equal(await page.evaluate(()=>ops.length),reads);
  await page.evaluate(()=>openCase('good'));await weather.getByText('Sonnig',{exact:true}).waitFor();
  await coverage.getByText('Datenabdeckung: 2/3 sichtbare Zonen mit bekanntem Anwesenheitszustand',{exact:true}).waitFor();
  const beforeWithdraw=await page.evaluate(()=>ops.length);
  assert.equal(beforeWithdraw,reads+1);
  await page.evaluate(()=>withdraw());await weather.getByText('Nicht verfügbar',{exact:true}).waitFor();assert.equal(await stamp.isVisible(),false);assert.equal(await time.getAttribute('datetime'),null);assert.equal(await coverage.count(),0);
  assert.equal(await page.evaluate(()=>ops.length),beforeWithdraw);
  for(const mode of ['unknown','old']){
   const baseline=await page.evaluate(mode=>openCase(mode),mode);
   await page.waitForFunction(count=>ops.length>count,baseline);await host.getByRole('button',{name:/^Testzone/}).waitFor();
   if(mode==='unknown'){await weather.getByText('Nicht verfügbar',{exact:true}).waitFor();assert.equal(await stamp.isVisible(),false);assert.equal(await time.getAttribute('datetime'),null);}else assert.equal(await weather.count(),0);
  }
  for(const reason of ['missing','replacement',...(bundled?['registry']:[])]){
   await page.evaluate(()=>openHeld());await page.waitForFunction(()=>!!window.releaseOverview);
   const count=await page.evaluate(()=>ops.length);
   await page.evaluate(reason=>finishHeld(reason),reason);
   await host.getByRole('button',{name:/^Testzone/}).waitFor();
   assert.equal(await coverage.count(),0,'held overview response cannot re-authorize coverage after registry source changes');
   assert.equal(await weather.getByText('Nicht verfügbar',{exact:true}).count(),1);
   assert.equal(await stamp.isVisible(),false);assert.equal(await time.getAttribute('datetime'),null);
   await page.evaluate(()=>{weatherIdentityCase('exact');mixedPresence(false);});
   assert.equal(await coverage.count(),0);assert.equal(await weather.getByText('Nicht verfügbar',{exact:true}).count(),1);
   assert.equal(await page.evaluate(()=>ops.length),count);
   await page.evaluate(()=>openCase('good'));await weather.getByText('Sonnig',{exact:true}).waitFor();
   await coverage.getByText('Datenabdeckung: 2/3 sichtbare Zonen mit bekanntem Anwesenheitszustand',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>ops.length),count+1);
  }
  if(bundled){
   const count=()=>page.evaluate(()=>houseWatchCount());
   const cards=host.locator('[data-ps-zone-overview] [data-ps-presence-anchor]');
   const withdrawn=async()=>{
    assert.equal(await weather.getByText('Nicht verfügbar',{exact:true}).count(),1,'old weather reference must withdraw in the existing same-socket registry callback');
    assert.equal(await stamp.isVisible(),false);assert.equal(await time.getAttribute('datetime'),null);assert.equal(await time.textContent(),'');
    assert.equal(await coverage.count(),0);assert.equal(await cards.count(),3);assert.equal((await count()).active,0);
   };
   const fresh=async(mode='good')=>{
    const before=await count(),reads=await page.evaluate(()=>ops.length);await page.evaluate(mode=>openCase(mode),mode);
    await weather.getByText('Sonnig',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>ops.length),reads+1);
    assert.equal((await count()).joined,before.joined+1);assert.equal((await count()).active,1);
    if(mode==='weather-only')assert.equal(await coverage.count(),0);else await coverage.waitFor();
   };
   assert.equal((await count()).active,1);const beforeEvent=await page.evaluate(()=>ops.length),beforeWatch=await count();
   await page.evaluate(()=>houseRegistryEvent());await withdrawn();
   await page.evaluate(()=>{weatherIdentityCase('exact');houseRegistryEvent();});await withdrawn();assert.equal(await page.evaluate(()=>ops.length),beforeEvent);assert.equal((await count()).joined,beforeWatch.joined);
   await fresh('weather-only');const beforeOnly=await page.evaluate(()=>ops.length);await page.evaluate(()=>houseRegistryEvent());await withdrawn();assert.equal(await page.evaluate(()=>ops.length),beforeOnly);
   await fresh();const beforeReader=await page.evaluate(()=>ops.length);await page.evaluate(()=>houseRole(false));await withdrawn();
   await page.evaluate(()=>openCase('good'));await cards.last().waitFor();await withdrawn();assert.equal(await page.evaluate(()=>ops.length),beforeReader+1);
   await page.evaluate(()=>{houseRole(true);houseNoWatch(true);openCase('good');});await cards.last().waitFor();await withdrawn();assert.equal(await page.evaluate(()=>ops.length),beforeReader+2);
   await page.evaluate(()=>houseNoWatch(false));await fresh();await host.evaluate(el=>el.remove());assert.equal((await count()).active,0);
   console.log('PASS synthetic single shared House watcher for measured weather and presence axes',width,'held reply/mounted marker invalidate, exact condition/time neutral and no revive, weather-only one watch, missing/read-only neutral, no added query');
  }
  assert(await page.evaluate(()=>ops.every(req=>req.type.endsWith('/workspace')&&!req.anchor)));
  console.log((bundled?'App packed':'Native')+' '+width+': authorized observed weather, actual HA-state update time and timezone, missing/invalid/restored/revoked/old fallback, unchanged condition status, no extra query');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
