/* Genuine isolated Core frontend: anatomical Full/Mini and original detail; no household or device command. */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
(async()=>{
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'disposable_ha_fixture.py'),'--native-browser','--native-sidebar'],{stdio:['pipe','pipe','inherit']});
 let browser;
 const lines=readline.createInterface({input:child.stdout});
 const messages=[];let waiter=null;
 lines.on('line',line=>{if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;const payload=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));if(waiter&&waiter.predicate(payload)){const cb=waiter;waiter=null;clearTimeout(cb.timer);cb.resolve(payload);}else messages.push(payload);});
 const receive=(predicate,timeout=10000)=>new Promise((resolve,reject)=>{
  const index=messages.findIndex(predicate);if(index>=0){resolve(messages.splice(index,1)[0]);return;}
  assert.equal(waiter,null);const timer=setTimeout(()=>{waiter=null;reject(Error('Disposable fixture response timeout'));},timeout);waiter={predicate,resolve,timer};
 });
 try{
  const data=await receive(row=>typeof row.port==='number',150000);assert(data.version.startsWith('2026.12.'));
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const origin='http://127.0.0.1:'+data.port;
  const page=await browser.newPage({viewport:{width:1280,height:900},locale:'en-US'});page.setDefaultTimeout(20000);
  const scopedReads=[],chartProofs=[],serviceWrites=[];page.on('websocket',socket=>socket.on('framesent',frame=>{
   if(typeof frame.payload!=='string')return;const row=JSON.parse(frame.payload);
   // The independent visibility-driven inline sensor graphs may finish
   // Recorder membership pre/post checks while the user navigates Brain.
   // Preserve the strict no-extra Brain-scope assertion, separating only
   // these explicit history-source proofs and checking their exact anchor.
   if(row.type==='pilotsuite_single_action/workspace'&&row.include_history_sources===true)chartProofs.push(row);
   else if(['pilotsuite_single_action/workspace','pilotsuite_single_action/brain_topology'].includes(row.type))scopedReads.push(row);
   if(row.type==='call_service')serviceWrites.push(row.domain+'.'+row.service);
  }));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin+'/profile/general');
  await page.locator('input[name="username"]').fill(data.browser.username);
  await page.locator('input[name="password"]').fill(data.browser.password);
  const submitted=page.waitForResponse(response=>response.request().method()==='POST'&&/^\/auth\/login_flow\/[A-Za-z0-9]+$/.test(new URL(response.url()).pathname));
  await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();
  assert.equal((await (await submitted).json()).type,'create_entry');
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true,null,{timeout:60000});
  const entry=page.locator('ha-sidebar a[href="/pilotsuite-zone"]');await entry.waitFor();assert.equal(await entry.count(),1);
  await entry.click();const host=page.locator('ps-zone-action').first();
  await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
  const route=()=>new URL(page.url()).pathname;
  const nav=host.getByRole('navigation',{name:'PilotSuite',exact:true});
  // The host's sandbox cannot start analytics multicast; explicitly complete the
  // genuine Core singleton in the isolated lab, without exposing its UUID.
  child.stdin.write('{"operation":"native_visual_cache_ready"}\n');
  await receive(row=>row.native_visual_cache_ready===true);
  await page.evaluate(()=>{window.originalEvents=[];document.addEventListener('hass-more-info',event=>originalEvents.push(event.detail.entityId));});
  for(const width of (process.env.PS_ANATOMY_WIDTHS||'320,1280').split(',').map(Number)){
   await page.setViewportSize({width,height:900});
   const ws=await page.evaluate(()=>document.querySelector('home-assistant').hass.callWS({type:'pilotsuite_single_action/workspace'}));
   assert.match(ws.visual_instance_id,/^[0-9a-f]{64}$/,'real completed cache supplies opaque visual scope');
   const row=ws.zones.find(row=>row.anchor===data.native[0].anchor);
   assert.match(row.visual_id,/^registry:[0-9a-f]{32}$/);
   await nav.getByRole('button',{name:'3D-Brain',exact:true}).click();
   await host.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor({timeout:30000});
   assert(await host.locator('.brain-figure canvas.brain-anatomy-underlay').isVisible());
   const fill=await host.locator('[data-zone-volume="'+row.anchor+'"]').getAttribute('fill');
   assert.match(fill,/^#[0-9a-f]{6}$/i);
   await nav.getByRole('button',{name:'Habitus-Zonen',exact:true}).click();
   await host.locator('[data-ps-zone-overview], [data-ps-mini-brain]').first().waitFor();
   const overview=host.locator('[data-ps-zone-overview]');
   if(await overview.count())await overview.getByRole('button',{name:/^native presence 0(?:\s|$)/}).click();
   const mini=host.locator('[data-ps-mini-brain]');
   const status=mini.getByText(/Dieselbe anatomische Zone/),canvas=mini.locator('canvas.brain-anatomy-underlay');
   const order=await mini.evaluate(el=>{
    const root=el.getRootNode(),title=root.querySelector('h1'),presence=root.querySelector('.ps-zone-presence-first'),
      nav=root.querySelector('.ps-location-nav'),overview=root.querySelector('.ps-zone-summary');
    const before=(a,b)=>!!a&&!!b&&(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING)!==0;
    return {priority:before(title,presence)&&before(presence,el)&&before(el,nav)&&before(nav,overview),
      oneMini:root.querySelectorAll('[data-ps-mini-brain]').length,
      onePresence:root.querySelectorAll('[data-ps-presence-anchor]').length,
      width:el.getBoundingClientRect().right<=innerWidth};
   });
   assert.deepEqual(order,{priority:true,oneMini:1,onePresence:1,width:true});
   const zoneCrumb=mini.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'native presence 0',exact:true});
   const assertSegment=async()=>{await status.waitFor({timeout:30000});assert(await mini.evaluate(el=>el.open));assert(await canvas.isVisible());
    assert.equal(await mini.locator('.brain-overview-swatch[data-zone-key="'+row.anchor+'"] circle').getAttribute('fill'),fill);};
   await assertSegment();
   const layout=await mini.evaluate(el=>{
    const panel=el.querySelector('.brain-panel'),map=panel.querySelector('.brain-figure'),help=panel.querySelector('#ps-mini-brain-map-help'),
      attribution=panel.querySelector('.brain-mini-anatomy-status'),cue=panel.querySelector('.brain-active-path-cue');
    return {mapAboveHelp:!!help&&map.getBoundingClientRect().bottom<=help.getBoundingClientRect().top,
     mapAboveAttribution:!!attribution&&map.getBoundingClientRect().bottom<=attribution.getBoundingClientRect().top,
     cueFirst:!!cue&&(cue.compareDocumentPosition(map)&Node.DOCUMENT_POSITION_FOLLOWING)!==0,
     helpAssociation:map.getAttribute('aria-describedby')===help?.id};
   });
   assert.deepEqual(layout,{mapAboveHelp:true,mapAboveAttribution:true,cueFirst:true,helpAssociation:true});
   const readCount=scopedReads.length,chartProofCount=chartProofs.length;
   await canvas.evaluate(el=>el.dataset.fixtureIdentity='original');
   await zoneCrumb.click();
   await assertSegment();
   assert.equal(await canvas.getAttribute('data-fixture-identity'),'original','current breadcrumb must not recreate or discard the surface');
   const index=mini.locator('details.brain-index');if(!await index.evaluate(el=>el.open))await index.locator('summary').click();
   const rule=index.getByRole('button',{name:/Automation · /}).first();await rule.click();
   await mini.locator('.brain-panel[data-brain-level="rule"]').waitFor();await canvas.waitFor({state:'detached'});
   await zoneCrumb.click();await mini.locator('.brain-panel[data-brain-level="zone"]').waitFor();await assertSegment();
   assert.equal(await canvas.count(),1);assert.equal(scopedReads.length,readCount,'semantic return must reuse the current scoped Brain projection');
   assert(chartProofs.slice(chartProofCount).every(proof=>proof.anchor===row.anchor),'independent inline Recorder scope checks stay in the exact zone');
   const pin=mini.locator('.native-brain-markers button[data-brain-key="sensor.native_brain_temperature"]');
   for(let i=0;i<24&&!await pin.isVisible();i++)await mini.getByRole('button',{name:'Rechts drehen',exact:true}).click();
   assert(await pin.isVisible());await pin.focus();await pin.press('+');
   const original=mini.getByRole('button',{name:'Entitätsdetails: Native Brain Temperature',exact:true});await original.waitFor();
   await page.evaluate(()=>window.originalEvents=[]);
   await original.click();const modal=page.locator('ha-more-info-dialog');
   await page.waitForFunction(()=>window.originalEvents.includes('sensor.native_brain_temperature'),null,{timeout:5000});
   await modal.waitFor({state:'attached'});
   // HA groups this original entity under its area heading. Check the actual
   // opened adaptive modal and exact original entity identity, not its title.
   const adaptive=modal.locator('ha-adaptive-dialog[open]');await adaptive.waitFor({state:'attached'});
   assert.deepEqual(await page.evaluate(()=>window.originalEvents),['sensor.native_brain_temperature']);
   assert.equal(await modal.evaluate(el=>el._entityId),'sensor.native_brain_temperature');
   assert(await adaptive.locator('ha-more-info-info').isVisible());
   await page.keyboard.press('Escape');await adaptive.waitFor({state:'detached'});
   assert(await original.evaluate(el=>el.getRootNode().activeElement===el));
   assert.equal(route(),'/pilotsuite-zone');assert.equal(page.context().pages().length,1);
   console.log(`PASS genuine Core ${data.version} ${width}px: colored Full and automatic identical Mini; current breadcrumb preserves canvas; rule return restores exact color without scope read; original sensor dialog returns same focus, no second tab`);
  }
  assert.deepEqual(serviceWrites,[],'no service commands during actual navigation');
  child.stdin.write('{"operation":"native_light_audit"}\n');const audit=await receive(row=>'native_light_calls'in row);assert.equal(audit.native_light_calls,0);
  await page.close();
 }finally{if(browser)await browser.close();try{child.stdin.write('{"operation":"stop"}\n');child.stdin.end();}catch{}lines.close();child.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
