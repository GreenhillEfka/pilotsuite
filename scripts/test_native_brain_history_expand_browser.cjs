'use strict';
// Actual native custom element and scoped history workflow in a local fixture.
const assert=require('node:assert/strict'),path=require('node:path');
const semantic=process.env.PILOTSUITE_TEST_SEMANTIC_HISTORY==='1';
const app=process.env.PILOTSUITE_TEST_PACKAGED_HISTORY==='1';
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
 const assets={'brain-v7.js':app?'brain-v7.js':'native_brain.js','brain-scene-v5.js':app?'brain-scene-v5.js':'shared_brain_scene.js'};
 try{
  for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:820}});
   await page.route('http://history-expand.fixture/**',route=>{
    const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
    return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):
      route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
   });
   await page.route(url=>url.hostname!=='history-expand.fixture',route=>route.abort());
   await page.goto('http://history-expand.fixture/');
   await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
   const host=page.locator('ps-zone-action');
   await host.evaluate((el,closeProfile)=>{
    const anchor='binary_sensor.test_zone',sensor={entity:'sensor.test_lux',name:'Helligkeit am großen Fenster gegenüber dem Durchgang zur Arbeitszimmergalerie',unit:'lx',state:'21'};
    const rule={entity:'automation.fixture_rule',name:'Testregel',sources:[{kind:'state',entity:sensor.entity}],targets:[],steps:[]};
    const states={[sensor.entity]:{entity_id:sensor.entity,state:sensor.state,attributes:{device_class:'illuminance',unit_of_measurement:sensor.unit}}};
    window.fixtureCalls=[];window.historyAllowed=true;window.holdHistory=false;
    window.nativeOriginals=[];document.addEventListener('hass-more-info',event=>nativeOriginals.push(event.detail.entityId));
    window.openFull=()=>el.openView('brain',{anchor});
    window.openRule=()=>el.openView('brain',{anchor,rule:rule.entity});
    window.openZone=()=>el.openView('zones',{anchor});
    window.invalidateSensor=()=>el.hass={...el.ha,states:{...el.ha.states,[sensor.entity]:{...states[sensor.entity],attributes:{device_class:'illuminance',unit_of_measurement:'wrong'}}}};
    el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states,
      callWS:async req=>{
       fixtureCalls.push(req);
       if(req.type.endsWith('/workspace')){
        if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
        if(req.include_history_sources)return {history_sources:historyAllowed?[sensor]:[]};
        return {zone:'Testzone',presence:'off',sensors:{items:[sensor]},members:[]};
       }
       if(req.type.endsWith('/brain_topology'))return {rules:[rule]};
       if(req.type==='history/history_during_period'){
        if(holdHistory)await new Promise(resolve=>{window.releaseHistory=resolve;});
        const at=Date.parse(req.start_time)/1000+60;
        return {[sensor.entity]:[{s:'20',lu:at,a:{unit_of_measurement:'lx'}},
          ...(window.sparseDetail?[{s:'unavailable',lu:at+5,a:{unit_of_measurement:'lx'}}]:[]),
          {s:'21',lu:at+10,a:{unit_of_measurement:'lx'}}]};
       }
       throw Error('Fixture has no other operations');
      }};
    if(closeProfile){
     window.metrics=new Set();const add=EventTarget.prototype.addEventListener,remove=EventTarget.prototype.removeEventListener;
     EventTarget.prototype.addEventListener=function(type,fn,...args){if(this===document&&type==='visibilitychange')metrics.add(fn);return add.call(this,type,fn,...args);};
     EventTarget.prototype.removeEventListener=function(type,fn,...args){if(this===document&&type==='visibilitychange')metrics.delete(fn);return remove.call(this,type,fn,...args);};
     window.openFull();
    }else window.openZone();
   },process.argv.includes('--close-listener-profile'));
   const calls=()=>page.evaluate(()=>fixtureCalls.filter(req=>req.type==='history/history_during_period').length);
   if(process.argv.includes('--close-listener-profile')){
    const panel=host.locator('.brain-panel'),pin=panel.locator('.native-brain-markers button[data-brain-key="sensor.test_lux"]');
    await pin.waitFor();await page.waitForTimeout(100);
    const stats=()=>page.evaluate(()=>({listeners:metrics.size,raw:fixtureCalls.filter(x=>x.type==='history/history_during_period').length,proof:fixtureCalls.filter(x=>x.include_history_sources).length}));
    const baseline=await stats();assert.deepEqual({raw:baseline.raw,proof:baseline.proof},{raw:0,proof:0});
    await page.evaluate(()=>holdHistory=true);await pin.press('Enter');
    const history=panel.getByRole('region',{name:'Verlauf: Helligkeit am großen Fenster gegenüber dem Durchgang zur Arbeitszimmergalerie',exact:true});
    await page.waitForFunction(()=>typeof releaseHistory==='function');
    assert.deepEqual(await stats(),{listeners:baseline.listeners+1,raw:1,proof:1});
    await history.getByRole('button',{name:'Verlauf schließen',exact:true}).click();await history.waitFor({state:'hidden'});
    assert.deepEqual(await stats(),{listeners:baseline.listeners,raw:1,proof:1});
    await pin.press('Enter');await history.waitFor();await page.waitForTimeout(150);
    assert.deepEqual(await stats(),{listeners:baseline.listeners,raw:1,proof:1},'reopened quick detail must still await original raw lease');
    await page.evaluate(()=>{holdHistory=false;releaseHistory();});await history.locator('svg').waitFor();
    assert.deepEqual(await stats(),{listeners:baseline.listeners,raw:2,proof:3});
    await history.getByRole('button',{name:'Verlauf schließen',exact:true}).click();
    const index=panel.locator('.brain-index');if(!await index.evaluate(el=>el.open))await index.locator('summary').first().press('Enter');
    await page.evaluate(()=>{holdHistory=true;releaseHistory=null;});
    await index.getByRole('button',{name:'Verlauf: Helligkeit am großen Fenster gegenüber dem Durchgang zur Arbeitszimmergalerie',exact:true}).press('Enter');
    await page.waitForFunction(()=>typeof releaseHistory==='function');
    assert.deepEqual(await stats(),{listeners:baseline.listeners+1,raw:3,proof:4});
    await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Testzone',exact:true}).press('Enter');
    assert.deepEqual(await stats(),{listeners:baseline.listeners,raw:3,proof:4});
    await page.evaluate(()=>{holdHistory=false;releaseHistory();});await page.waitForTimeout(100);
    assert.deepEqual(await stats(),{listeners:baseline.listeners,raw:3,proof:4});
    assert.equal(await panel.locator('[data-ps-history-detail] svg').count(),0);
    console.log(`${app?'App packaged':'Native'} ${width}: pending quick and deep close release visibility listener immediately, raw lease retained until settlement, no stale postflight/chart; exact reopen read`);
    await page.close();continue;
   }
   const mini=host.locator('[data-ps-mini-brain]');
   if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
   for(const mode of ['mini','full','rule']){
    if(mode==='full')await page.evaluate(()=>window.openFull());
    if(mode==='rule')await page.evaluate(()=>window.openRule());
    const panel=(mode==='mini'?mini:host).locator('.brain-panel');
    const pin=panel.locator('.native-brain-markers button[data-brain-key="sensor.test_lux"]');
    await pin.waitFor();const before=await calls();
    const camera=await panel.locator('.brain-drawing').getAttribute('viewBox');
    await pin.press(semantic?'+':'Enter');
    const history=panel.getByRole('region',{name:'Verlauf: Helligkeit am großen Fenster gegenüber dem Durchgang zur Arbeitszimmergalerie',exact:true});
    await history.locator('svg').waitFor();
    assert.equal(await calls(),before+1);assert.equal(await history.locator('circle').count(),2);
    let staleDetails;
    if(semantic){
     await pin.press('+');await page.waitForTimeout(500);assert.equal(await calls(),before+1);
     const original=history.getByRole('button',{name:'Entitätsdetails: Helligkeit am großen Fenster gegenüber dem Durchgang zur Arbeitszimmergalerie',exact:true});await original.waitFor();
     staleDetails=await original.elementHandle();
     const beforeOriginal=await page.evaluate(()=>({events:nativeOriginals.length,reads:fixtureCalls.length}));
     await original.press('Enter');
     assert.deepEqual(await page.evaluate(()=>nativeOriginals.slice(-1)),['sensor.test_lux']);
     assert.equal(await page.evaluate(()=>nativeOriginals.length),beforeOriginal.events+1);
     assert.equal(await page.evaluate(()=>fixtureCalls.length),beforeOriginal.reads);
     assert.equal(await history.locator('circle').count(),2);
     assert.ok((await original.boundingBox()).height>=44);
    }

    const grow=history.getByRole('button',{name:'Verlauf vergrößern',exact:true});
    await grow.click();
    const shrink=history.getByRole('button',{name:'Verlauf verkleinern',exact:true});
    assert.equal(await shrink.getAttribute('aria-pressed'),'true');
    assert.equal(await history.evaluate(el=>el.hasAttribute('data-expanded')&&el.getBoundingClientRect().right<=innerWidth),true);
    assert.equal(await panel.locator('.brain-drawing').getAttribute('viewBox'),camera);
    assert.equal(await calls(),before+1);
    await shrink.click();assert.equal(await calls(),before+1);
    if(semantic)await pin.press('-');else await history.getByRole('button',{name:'Verlauf schließen',exact:true}).click();
    await history.waitFor({state:'hidden'});
    if(staleDetails){const before=await page.evaluate(()=>nativeOriginals.length);await staleDetails.evaluate(el=>el.click());assert.equal(await page.evaluate(()=>nativeOriginals.length),before);}

    assert(await pin.evaluate(el=>el.getRootNode().activeElement===el));
    // WebKit can deliver pointer-enter when closing the overlay exposes the
    // underlying pin. Force that event as well as natural layout delivery.
    await pin.dispatchEvent('pointerenter',{pointerType:'mouse'});
    await page.waitForTimeout(500);assert.equal(await calls(),before+1);
    assert.equal(await panel.locator('.brain-quick-history').isVisible(),false,'explicit dismissal also suppresses synthetic hover');
    assert.equal(await panel.locator('.brain-drawing').getAttribute('viewBox'),camera);
    console.log(width+': '+mode+' native history enlarge/shrink/close same map, one existing scoped read, exact focus return');
   }
   await page.evaluate(()=>window.openFull());
   const full=host.locator('.brain-panel');
   await full.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
   const index=full.locator('.brain-index');
   if(!await index.evaluate(el=>el.open))await index.locator('summary').first().press('Enter');
   const launch=index.getByRole('button',{name:'Verlauf: Helligkeit am großen Fenster gegenüber dem Durchgang zur Arbeitszimmergalerie',exact:true});
   const readBeforeDetail=await calls();
   await page.evaluate(()=>window.sparseDetail=true);
   await launch.press('Enter');
   await full.getByRole('heading',{name:'Sensorverlauf',exact:true}).waitFor();
   const detailChart=full.getByRole('region',{name:'Aufgezeichneter Verlauf',exact:true}).getByRole('img');
   await detailChart.waitFor();
   await full.locator('.brain-sensor-current').getByText('21 lx',{exact:true}).waitFor();
   const detailHeading=full.locator('.brain-sensor-history-heading');
   assert.equal(await detailHeading.evaluate(el=>el.getRootNode().activeElement===el),true);
   assert(await full.evaluate(el=>{
    const detail=el.querySelector('.brain-selection-detail'),crumb=el.querySelector('.native-brain-crumbs'),search=el.querySelector('.brain-zone-search');
    const activity=el.getRootNode().querySelector('.ps-brain-activity-controls');
    const before=(a,b)=>!!a&&!!b&&!!(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING);
    const history=detail.querySelector('[aria-label="Aufgezeichneter Verlauf"]'),original=[...detail.querySelectorAll('button')].find(button=>button.textContent.includes('In Home Assistant öffnen'));
    return crumb.nextElementSibling===detail&&detail.nextElementSibling===search&&before(detail.querySelector('.brain-sensor-history-heading'),history)&&(!original||before(history,original))&&before(detail,activity)&&history.getBoundingClientRect().top<search.getBoundingClientRect().top;
   }),'selected chart is directly after the breadcrumb and before global search, traces and optional original action');
   const detailBounds=await detailHeading.boundingBox();
   assert(detailBounds.x>=0&&detailBounds.x+detailBounds.width<=width,'long exact sensor name remains readable');
   const curve=await detailChart.locator('.brain-native-history-curve').getAttribute('d');
   assert.equal((curve.match(/M/g)||[]).length,2,'a recorder gap is a true break, not an interpolation');
   assert.equal(await detailChart.locator('circle').count(),2);
   assert.equal(await calls(),readBeforeDetail+1);
   await full.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Testzone',exact:true}).press('Enter');
   await full.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
   assert(await full.evaluate(el=>el.lastElementChild===el.querySelector('.brain-selection-detail')&&!!(el.getRootNode().querySelector('.ps-brain-activity-controls').compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)),'normal map and trace controls restored on return');
   assert.equal(await launch.evaluate(el=>el.getRootNode().activeElement===el),true,
    'keyboard return restores the exact sensor history launch');
   assert.equal(await calls(),readBeforeDetail+1,'return does not reread sensor history');
   console.log(width+': '+(app?'packaged App renderer':'native')+' deep sensor, exact list return, long name and live unit, gaps preserved, no extra read');
   await page.evaluate(()=>{window.sparseDetail=false;window.openRule();});
   await full.getByRole('heading',{name:'Regelkarte: Testregel',exact:true}).waitFor();
   if(!await index.evaluate(el=>el.open))await index.locator('summary').first().press('Enter');
   const ruleBefore=await calls();
   const ruleLaunch=index.locator('[data-brain-sensor-history-launch="sensor.test_lux"]');
   await ruleLaunch.press('Enter');
   await full.getByRole('region',{name:'Aufgezeichneter Verlauf',exact:true}).getByRole('img').waitFor();
   await full.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Testregel',exact:true}).press('Enter');
   await full.getByRole('heading',{name:'Regelkarte: Testregel',exact:true}).waitFor();
   assert.equal(await ruleLaunch.evaluate(el=>el.getRootNode().activeElement===el),true);
   assert.equal(await calls(),ruleBefore+1,'rule return does not reread sensor history');
   const panel=host.locator('.brain-panel');
   const pin=panel.locator('.native-brain-markers button[data-brain-key="sensor.test_lux"]');
   const beforeStale=await calls();
   await page.evaluate(()=>{window.holdHistory=true;});
   await pin.press(semantic?'+':'Enter');
   const pinned=panel.getByRole('region',{name:'Verlauf: Helligkeit am großen Fenster gegenüber dem Durchgang zur Arbeitszimmergalerie',exact:true});
   await page.waitForFunction(()=>typeof window.releaseHistory==='function');
   await pinned.getByRole('button',{name:'Verlauf vergrößern',exact:true}).click();
   if(semantic)await pin.press('-');else await pinned.getByRole('button',{name:'Verlauf schließen',exact:true}).click();
   await page.evaluate(()=>{window.holdHistory=false;window.releaseHistory();});
   await pinned.waitFor({state:'hidden'});
   await page.waitForTimeout(500);assert.equal(await calls(),beforeStale+1);
   assert.equal(await panel.locator('.brain-quick-history svg').count(),0,'late history cannot repopulate closed chart');
   await page.evaluate(()=>{window.historyAllowed=false;});
   await pin.press(semantic?'+':'Enter');
   await pinned.getByText('Der aufgezeichnete Verlauf ist für diese Sensorzuordnung nicht bestätigt.',{exact:true}).waitFor();
   await pinned.getByRole('button',{name:'Verlauf vergrößern',exact:true}).click();
   assert.equal(await calls(),beforeStale+1,'an unconfirmed sensor has no history request');
   assert.equal(await pinned.locator('svg').count(),0);
   if(semantic)await pin.press('-');else await pinned.getByRole('button',{name:'Verlauf schließen',exact:true}).click();
   if(semantic){
    await page.evaluate(()=>{window.historyAllowed=true;window.holdHistory=true;window.releaseHistory=null;});
    await pin.press('+');await page.waitForFunction(()=>typeof window.releaseHistory==='function');
    await page.evaluate(()=>{window.historyAllowed=false;window.holdHistory=false;window.releaseHistory();});
    await pinned.getByText('Der aufgezeichnete Verlauf ist für diese Sensorzuordnung nicht bestätigt.',{exact:true}).waitFor();
    assert.equal(await pinned.locator('svg').count(),0,'scope changed during read: no chart');
    await pin.press('-');await pinned.waitFor({state:'hidden'});
    assert.equal(await calls(),beforeStale+2);
    await page.evaluate(()=>window.historyAllowed=true);await pin.press('+');
    await pinned.locator('svg').waitFor();
    const expired=await pinned.getByRole('button',{name:'Entitätsdetails: Helligkeit am großen Fenster gegenüber dem Durchgang zur Arbeitszimmergalerie',exact:true}).elementHandle();
    const events=await page.evaluate(()=>nativeOriginals.length);
    await page.evaluate(()=>window.invalidateSensor());
    await pinned.waitFor({state:'hidden'});
    await expired.evaluate(el=>el.click());
    assert.equal(await page.evaluate(()=>nativeOriginals.length),events);
    assert.equal(await calls(),beforeStale+3);
   }
   console.log(width+': closing enlarged pending history drops stale response; revoked scope does not query history');
   const ops=await page.evaluate(()=>fixtureCalls);
   assert(ops.every(req=>!req.type.includes('command')&&!['call_service','pilotsuite_single_action/preview','pilotsuite_single_action/confirm'].includes(req.type)));
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
