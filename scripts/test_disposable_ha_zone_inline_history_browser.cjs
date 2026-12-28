/* Actual isolated pinned Core, normal native sidebar, real Recorder; no control. */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
(async()=>{
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'disposable_ha_fixture.py'),'--native-browser','--native-sidebar','--native-zone-history'],{stdio:['pipe','pipe','inherit']});
 let browser;
 const lines=readline.createInterface({input:child.stdout});
 const messages=[];let waiter=null;
 lines.on('line',line=>{if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;const payload=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));if(waiter&&waiter.predicate(payload)){const cb=waiter;waiter=null;clearTimeout(cb.timer);cb.resolve(payload);}else messages.push(payload);});
 const receive=(predicate,timeout=10000)=>new Promise((resolve,reject)=>{
  const index=messages.findIndex(predicate);if(index>=0){resolve(messages.splice(index,1)[0]);return;}
  assert.equal(waiter,null);const timer=setTimeout(()=>{waiter=null;reject(Error('Disposable fixture response timeout'));},timeout);waiter={predicate,resolve,timer};
 });
 try{
  const data=await receive(row=>typeof row.port==='number',150000);assert.equal(data.version,process.env.PILOTSUITE_EXPECTED_CORE||'2026.12.3');
  const composite=process.argv.includes('--brain-original-composite');
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const origin='http://127.0.0.1:'+data.port;
  const page=await browser.newPage({viewport:{width:1280,height:900},locale:'en-US'});page.setDefaultTimeout(20000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const requests=[];await page.routeWebSocket(url=>url.host===new URL(origin).host&&url.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer();socket.onMessage(raw=>{
    const req=typeof raw==='string'?JSON.parse(raw):null;if(req?.type!=='auth')requests.push(req);
    server.send(raw);
   });
  });
  await page.goto(origin+'/profile/general');
  await page.locator('input[name="username"]').fill(data.browser.username);await page.locator('input[name="password"]').fill(data.browser.password);
  const submitted=page.waitForResponse(response=>response.request().method()==='POST'&&/^\/auth\/login_flow\/[A-Za-z0-9]+$/.test(new URL(response.url()).pathname));
  await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();assert.equal((await (await submitted).json()).type,'create_entry');
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true,null,{timeout:60000});
  const secondLogins=[];let popups=0;
  page.on('request',req=>{const pathname=new URL(req.url()).pathname;if(pathname==='/auth/authorize'||pathname.startsWith('/auth/login_flow'))secondLogins.push(pathname);});
  page.on('popup',()=>popups++);
  const entry=page.locator('ha-sidebar a[href="/pilotsuite-zone"]');await entry.waitFor();assert.equal(await entry.count(),1);await entry.click();
  const host=page.locator('ps-zone-action').first();await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
  const nav=host.getByRole('navigation',{name:'PilotSuite',exact:true});
  const ids=['sensor.native_zone_00_temperatur','sensor.native_zone_00_luftfeuchtigkeit','sensor.native_zone_00_helligkeit','sensor.native_zone_00_raumausleuchtung'];
  const co2='sensor.native_fixture_co2';
  {
   const scopes=await page.evaluate(async anchors=>{const h=document.querySelector('home-assistant').hass;
    return await Promise.all(anchors.map(anchor=>h.callWS({type:'pilotsuite_single_action/workspace',anchor,include_history_sources:true})));},data.native.slice(0,3).map(row=>row.anchor));
   const [first,second,foreign]=scopes,contains=(scope,id)=>scope.display_history_sources.items.filter(row=>row.entity===id);
   for(const [index,scope] of scopes.entries()){assert.equal(scope.display_history_sources.anchor,data.native[index].anchor);assert.equal(scope.display_history_sources.schema,'pilotsuite/display-history-sources/1');}
   for(const scope of [first,second]){assert.deepEqual(contains(scope,ids[0]),[{entity:ids[0],unit:'°C'}]);assert.equal(scope.history_sources.some(row=>row.entity===ids[0]),false);}
   assert.deepEqual(contains(first,co2),[{entity:co2,unit:'ppm'}]);assert.equal(first.history_sources.some(row=>row.entity===co2),false);
   assert.equal(contains(second,co2).length,0);assert.equal(contains(foreign,co2).length+contains(foreign,ids[0]).length,0);
  }
  for(const width of [320,1280]){
   await page.setViewportSize({width,height:900});await nav.getByRole('button',{name:'Habitus-Zonen',exact:true}).click();
   const begin=requests.length;
   await host.getByRole('button',{name:/^native presence 0(?:\s|$)/}).first().click();
   await host.getByRole('heading',{name:'native presence 0',exact:true}).waitFor();
   const grid=host.locator('.metric-grid[aria-label="Zusammengefasste Zonenwerte"]');
   const firstPlot=grid.locator('[data-ps-metric-kind="temperature"] .ps-inline-history-plot svg');
   assert.deepEqual(await grid.locator(':scope > div').evaluateAll(cards=>cards.map(c=>c.dataset.psMetricKind)),['illuminance','temperature','humidity','coverage']);
   // Keep the intended region in view through asynchronous layout and
   // resize. Native summary is above Mini-Brain; the existing Recorder
   // batch/one read per entity assertions below remain unchanged.
   for(let attempt=0;attempt<5;attempt++){
    await grid.scrollIntoViewIfNeeded();
    try{await firstPlot.waitFor({timeout:6000});break;}
    catch(error){if(attempt===4||error.name!=='TimeoutError')throw error;}
   }
   for(const kind of ['temperature','humidity','illuminance','coverage']){
    const card=grid.locator(`[data-ps-metric-kind="${kind}"]`);
    await card.locator('.ps-inline-history-plot svg').waitFor({timeout:30000});
    await card.locator('svg .brain-native-history-curve').waitFor({state:'attached'});
    const curve=await card.locator('svg .brain-native-history-curve').getAttribute('d');assert.equal(curve.match(/M/g).length,2,'actual unavailable sample splits curve');
    assert(await card.evaluate(el=>{const box=el.getBoundingClientRect();return box.left>=0&&box.right<=innerWidth;}));
    const reference=card.locator('.ps-light-reference');
    if(kind==='illuminance'||kind==='coverage'){
     const sourceName=await card.locator('[data-ps-sensor-reading]').getAttribute('title');
     assert(sourceName);
     assert.equal(await reference.textContent(),'Referenz: '+sourceName+(kind==='coverage'?' · Messwert, kein Sollwert':''));
     assert(await reference.evaluate(el=>el.clientWidth>=el.scrollWidth));
    }else assert.equal(await reference.count(),0);
   }
   const all=host.locator('.ps-workspace-sensors');const reading=all.locator(`[data-ps-sensor-reading="${co2}"]`);await reading.scrollIntoViewIfNeeded();
   const tile=all.locator('dl>div').filter({has:page.locator(`[data-ps-sensor-reading="${co2}"]`)});await tile.locator('.ps-sensor-compact-history svg').waitFor();
   assert.equal((await tile.locator('svg .brain-native-history-curve').getAttribute('d')).match(/M/g).length,2);
   const history=requests.slice(begin).filter(req=>req?.type==='history/history_during_period');
   assert.equal(history.filter(req=>req.entity_ids.some(id=>ids.includes(id))).length,1);
   assert.deepEqual(history.find(req=>req.entity_ids.some(id=>ids.includes(id))).entity_ids.slice().sort(),ids.slice().sort());
   for(const id of [...ids,co2])assert.equal(history.flatMap(req=>req.entity_ids).filter(item=>item===id).length,1);
   assert(history.every(req=>Date.parse(req.end_time)-Date.parse(req.start_time)===21600000&&req.entity_ids.length<=8));
   assert.equal(requests.slice(begin).filter(req=>['call_service','pilotsuite_single_action/preview','pilotsuite_single_action/confirm'].includes(req?.type)).length,0);
   if(composite){
    const entity=ids[0],name='Fixture zone temperature',anchor=data.native[0].anchor;
    const chart=grid.locator('[data-ps-metric-kind="temperature"] .ps-inline-history-plot svg');
    const endpoint=chart.locator('text[data-ps-history-end-label]');await endpoint.waitFor();
    assert.match(await endpoint.textContent(),/21,4.*°C/);
    assert.equal(await page.evaluate(entity=>document.querySelector('home-assistant').hass.states[entity].state,entity),'21.4');
    const zoneChart=await chart.elementHandle();
    const checkOriginal=async brain=>{
      const before=requests.length,pin=brain.locator('.native-brain-markers button[data-brain-key="'+entity+'"]');
      await pin.waitFor({state:'visible'});await pin.press('+');
      const quick=brain.getByRole('region',{name:'Verlauf: '+name,exact:true});await quick.locator('svg').waitFor();
      const original=quick.getByRole('button',{name:'Entitätsdetails: '+name,exact:true});await original.waitFor();
      const stage=await brain.evaluate(node=>({level:node.dataset.brainLevel,camera:node.querySelector('.brain-drawing')?.getAttribute('viewBox')}));
      const afterChart=requests.length;
      await original.press('Enter');
      const modal=page.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
      // Stock adaptive surface renders ha-bottom-sheet or ha-dialog. On
      // mobile the custom element hosts may have zero geometry, while the
      // stock slotted header close button is visible and usable.
      await dialog.waitFor({state:'attached'});
      const nativeClose=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();await nativeClose.waitFor({state:'visible'});
      // Actual HA title uses the registered area/name rather than our fixture
      // friendly name. Prove the open stock component's exact entity ID plus
      // the visible native dialog heading, not merely a dispatched event.
      const modalEntity=await modal.evaluate(node=>({entity:node._entityId??node.entityId,
        heading:node.shadowRoot?.textContent?.replace(/\s+/g,' ').trim()??''}));
      assert.equal(modalEntity.entity,entity,JSON.stringify(modalEntity));
      assert.match(modalEntity.heading,/Native Zone 00/);
      assert.equal(await page.evaluate(entity=>document.querySelector('home-assistant').hass.states[entity].attributes.friendly_name,entity),name);
      await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
      assert.equal(await original.evaluate(el=>el.getRootNode().activeElement===el),true,'original HA modal returns exact focus');
      assert.deepEqual(await brain.evaluate(node=>({level:node.dataset.brainLevel,camera:node.querySelector('.brain-drawing')?.getAttribute('viewBox')})),stage);
      assert(await quick.locator('svg').isVisible(),'selected sensor chart still visible after native modal closes');
      const localHistory=requests.slice(before,afterChart).filter(req=>req?.type==='history/history_during_period');
      assert.equal(localHistory.filter(req=>req.entity_ids?.includes(entity)).length,1,'one selected sensor history read');
      assert(localHistory.every(req=>req.entity_ids?.length<=8&&req.entity_ids.every(id=>id===entity)));
      const modalHistory=requests.slice(afterChart).filter(req=>req?.type==='history/history_during_period');
      assert(modalHistory.every(req=>req.entity_ids?.length===1&&req.entity_ids[0]===entity),'HA original modal may only request same sensor');
      await quick.getByRole('button',{name:'Verlauf schließen',exact:true}).press('Enter');
      await quick.waitFor({state:'hidden'});assert.equal(await pin.evaluate(el=>el.getRootNode().activeElement===el),true);
    };
    const mini=host.locator('[data-ps-mini-brain] .brain-panel');await mini.waitFor();
    await checkOriginal(mini);assert(await zoneChart.evaluate(el=>el.isConnected&&!!el.querySelector('[data-ps-history-end-label]')));
    await host.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
    const full=host.locator('.brain-panel[data-brain-level="zone"]');await full.waitFor();
    await checkOriginal(full);
    await page.evaluate(()=>history.back());await host.getByRole('heading',{name:'native presence 0',exact:true}).waitFor();
    for(let attempt=0;attempt<5;attempt++){await grid.scrollIntoViewIfNeeded();try{await endpoint.waitFor({timeout:6000});break;}catch(error){if(attempt===4||error.name!=='TimeoutError')throw error;}}
    assert.match(await endpoint.textContent(),/21,4.*°C/);assert.equal(await host.evaluate(el=>el.anchor),anchor);
    await page.evaluate(()=>history.back());await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
    assert.deepEqual(secondLogins,[]);assert.equal(popups,0);assert.equal(page.context().pages().length,1);assert.equal(await entry.count(),1);
    assert.equal(requests.slice(begin).filter(req=>['call_service','pilotsuite_single_action/preview','pilotsuite_single_action/confirm'].includes(req?.type)).length,0);
    assert(requests.slice(begin).filter(req=>req?.type==='pilotsuite_single_action/workspace'&&req.anchor).every(req=>req.anchor===anchor));
    console.log(`COMPOSITE PASS genuine Core ${data.version} ${width}px: one sidebar/login, automatic Recorder endpoint, Mini/Full exact HA sensor dialog, focus/camera/Back/zone chart retained, no service/window`);
   }else{
    await nav.getByRole('button',{name:'Habitus-Zonen',exact:true}).click();await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
   }
   assert.equal(await host.locator('.ps-inline-history-plot svg').count(),0,'old zone charts removed on leave');
   console.log(`PASS genuine Core ${data.version} ${width}px: automatic 4 reference graphs one bounded shared read + generic CO2, recorded gaps, no writes, leave clears`);
  }
  if(composite){const audit=receive(row=>'native_light_calls'in row);child.stdin.write('{"operation":"native_light_audit"}\n');assert.equal((await audit).native_light_calls,0);}
  await page.close();
 }finally{if(browser)await browser.close();if(child.exitCode===null){try{child.stdin.end('{"operation":"stop"}\n');}catch{}await Promise.race([new Promise(resolve=>child.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,3000))]);if(child.exitCode===null)child.kill();}lines.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
