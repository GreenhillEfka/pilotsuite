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
  const data=await receive(row=>typeof row.port==='number',150000);assert.equal(data.version,'2026.12.3');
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
  const entry=page.locator('ha-sidebar a[href="/pilotsuite-zone"]');await entry.waitFor();await entry.click();
  const host=page.locator('ps-zone-action').first();await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
  const nav=host.getByRole('navigation',{name:'PilotSuite',exact:true});
  const ids=['sensor.native_zone_00_temperatur','sensor.native_zone_00_luftfeuchtigkeit','sensor.native_zone_00_helligkeit','sensor.native_zone_00_raumausleuchtung'];
  const co2='sensor.native_fixture_co2';
  for(const width of [320,1280]){
   await page.setViewportSize({width,height:900});await nav.getByRole('button',{name:'Habitus-Zonen',exact:true}).click();
   const begin=requests.length;
   await host.getByRole('button',{name:/^native presence 0(?:\s|$)/}).first().click();
   await host.getByRole('heading',{name:'native presence 0',exact:true}).waitFor();
   const grid=host.locator('.metric-grid[aria-label="Zusammengefasste Zonenwerte"]');
   const firstPlot=grid.locator('[data-ps-metric-kind="temperature"] .ps-inline-history-plot svg');
   // The asynchronously populated Mini-Brain above this grid can push it
   // below the viewport after the initial scroll, especially after resize.
   // Keep the intended region in view like a user; do not require a query
   // for an offscreen card or relax the Recorder assertions below.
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
   await nav.getByRole('button',{name:'Habitus-Zonen',exact:true}).click();await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
   assert.equal(await host.locator('.ps-inline-history-plot svg').count(),0,'old zone charts removed on leave');
   console.log(`PASS genuine Core ${data.version} ${width}px: automatic 4 reference graphs one bounded shared read + generic CO2, recorded gaps, no writes, leave clears`);
  }
  await page.close();
 }finally{if(browser)await browser.close();try{child.stdin.write('{"operation":"stop"}\n');child.stdin.end();}catch{}lines.close();child.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
