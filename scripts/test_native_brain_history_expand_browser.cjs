'use strict';
// Actual native custom element and scoped history workflow in a local fixture.
const assert=require('node:assert/strict'),path=require('node:path');
const semantic=process.env.PILOTSUITE_TEST_SEMANTIC_HISTORY==='1';
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const root=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
 const assets={'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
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
   await page.addScriptTag({path:path.join(root,'zone.js')});
   const host=page.locator('ps-zone-action');
   await host.evaluate(el=>{
    const anchor='binary_sensor.test_zone',sensor={entity:'sensor.test_lux',name:'Lux Test',unit:'lx',state:'21'};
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
        return {[sensor.entity]:[{s:'20',lu:at,a:{unit_of_measurement:'lx'}},{s:'21',lu:at+10,a:{unit_of_measurement:'lx'}}]};
       }
       throw Error('Fixture has no other operations');
      }};
    window.openZone();
   });
   const calls=()=>page.evaluate(()=>fixtureCalls.filter(req=>req.type==='history/history_during_period').length);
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
    const history=panel.getByRole('region',{name:'Verlauf: Lux Test',exact:true});
    await history.locator('svg').waitFor();
    assert.equal(await calls(),before+1);assert.equal(await history.locator('circle').count(),2);
    let staleDetails;
    if(semantic){
     await pin.press('+');await page.waitForTimeout(500);assert.equal(await calls(),before+1);
     const original=history.getByRole('button',{name:'Entitätsdetails: Lux Test',exact:true});await original.waitFor();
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
   const panel=host.locator('.brain-panel');
   const pin=panel.locator('.native-brain-markers button[data-brain-key="sensor.test_lux"]');
   const beforeStale=await calls();
   await page.evaluate(()=>{window.holdHistory=true;});
   await pin.press(semantic?'+':'Enter');
   const pinned=panel.getByRole('region',{name:'Verlauf: Lux Test',exact:true});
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
    const expired=await pinned.getByRole('button',{name:'Entitätsdetails: Lux Test',exact:true}).elementHandle();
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
