'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
 const page=await browser.newPage({viewport:{width,height:820}});
  const source=name=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
  const assets={'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
  await page.route('http://brain-jump.test/**',r=>{
   const asset=assets[new URL(r.request().url()).pathname.slice(1)];
   return asset?r.fulfill({contentType:'application/javascript',path:source(asset)}):
     r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='brain-jump.test',r=>r.abort());
  await page.goto('http://brain-jump.test/');
  await page.addScriptTag({path:source('zone.js')});
  await page.locator('ps-zone-action').evaluate(host=>{
   const current=Object.assign(new EventTarget(),{connected:true}),anchor='binary_sensor.arbeitszimmer';
   window.ops=[];window.originals=[];document.addEventListener('hass-more-info',e=>originals.push(e.detail.entityId));
   const light='light.fixture';
   host.hass={connection:current,user:{id:'fixture',is_admin:false},states:{[light]:{entity_id:light,state:'off',attributes:{friendly_name:'Testlicht'}}},callWS:async req=>{
    window.ops.push(req);
    if(req.type.endsWith('/brain_topology'))return {rules:[]};
    return req.anchor?{zone:'Arbeitszimmer\u00a0ZONENPRÄSENZ\u00a0',presence:'off',members:[{entity:light,name:'Testlicht'}],sensors:{items:[]}}:
      {zones:[{anchor,name:'Arbeitszimmer\u00a0ZONENPRÄSENZ\u00a0',state:'off'}]};
   }};
   host.openView('brain',{anchor});
   window.disconnect=()=>current.dispatchEvent(new Event('disconnected'));
   window.reconnect=()=>current.dispatchEvent(new Event('ready'));
  });
  const scene=page.getByRole('heading',{name:'Zonenkarte: Arbeitszimmer',exact:true});
  await scene.waitFor();
  const mapSize=await page.locator('.brain-figure').evaluate(el=>{
   const r=el.getBoundingClientRect(),host=el.getRootNode().host;
   return {w:r.width,h:r.height,left:r.left,right:r.right,layout:el.closest('.brain-panel').dataset.brainLayout,host:host.hasAttribute('data-ps-brain-workspace')};
  });
  assert.equal(mapSize.layout,'primary');assert.equal(mapSize.host,true);
  assert(mapSize.w>=(width===1280?1000:240)&&mapSize.h>=(width===1280?500:390),JSON.stringify(mapSize));
  assert(mapSize.left>=0&&mapSize.right<=width);
  const original=page.locator('[data-brain-key="light.fixture"]');
  const before=await page.evaluate(()=>ops.length);await original.click();
  assert.deepEqual(await page.evaluate(()=>originals),['light.fixture']);
  assert.equal(await page.evaluate(()=>ops.length),before);assert.equal(browser.contexts().flatMap(c=>c.pages()).length,1);
  await page.evaluate(()=>window.disconnect());
  await page.getByText('Verbindung getrennt',{exact:true}).waitFor();
  await page.evaluate(()=>window.reconnect());
  await scene.waitFor();
  assert.equal(await page.evaluate(()=>window.ops.filter(req=>req.anchor==='binary_sensor.arbeitszimmer').length),2);
  assert.equal(await page.evaluate(()=>window.ops.every(req=>req.type.endsWith('/workspace'))),true);
  await page.locator('ps-zone-action').evaluate(host=>{
   host.hass={...host.ha,user:{id:'fixture-admin',is_admin:true}};host.openView('brain');
  });
  const activity=page.getByRole('region',{name:'Live-Aktivität und Regelspuren'});
  await activity.getByRole('button',{name:'Live beobachten',exact:true}).waitFor();
  const positions=await page.locator('ps-zone-action').evaluate(host=>{
   const root=host.shadowRoot,tools=root.querySelector('.ps-brain-activity-controls');
   return [tools.getBoundingClientRect().bottom,root.querySelector('.brain-figure').getBoundingClientRect().top];
  });
  assert.ok(positions[0]<=positions[1],'live controls precede the map');
  assert.equal(await page.evaluate(()=>window.ops.every(req=>req.type.endsWith('/workspace'))),true,
               'overview does not automatically start observation');
  await page.getByRole('button',{name:'In Arbeitszimmer zoomen',exact:true}).click();
  await scene.waitFor();
  await activity.getByText('Regelspuren lesen oder Live-Beobachtung bewusst starten.',{exact:true}).waitFor();
  assert.equal(await activity.getByRole('button',{name:'Live beobachten',exact:true}).getAttribute('aria-pressed'),'false');
  assert.equal(await page.evaluate(()=>window.ops.every(req=>req.type.endsWith('/workspace')||req.type.endsWith('/brain_topology'))),true,
               'entering the zone does not automatically start recurring trace reads');
  console.log(`Brain anchor-only handoff and reconnect restore the same zone with only scoped reads at ${width}px`);
  await page.close();
 }
  for(const app of [false,true])for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:820}});
   const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
   const assets={'brain-v7.js':app?'brain-v7.js':'native_brain.js','brain-scene-v5.js':app?'brain-scene-v5.js':'shared_brain_scene.js'};
   await page.route('http://brain-scope.fixture/**',route=>{const name=assets[new URL(route.request().url()).pathname.slice(1)];
    return name?route.fulfill({contentType:'application/javascript',path:path.join(root,name)}):route.fulfill({contentType:'text/html',body:app?'<ps-zone-action data-pilot-app-shell="true"></ps-zone-action>':'<ps-zone-action></ps-zone-action>'});});
   await page.route(url=>url.hostname!=='brain-scope.fixture',r=>r.abort());await page.goto('http://brain-scope.fixture/');
   await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
   await page.evaluate(()=>{
    const host=document.querySelector('ps-zone-action'),anchor='binary_sensor.anchor',light='light.fixture';
    window.ops=[];window.originals=[];window.verifies=[];window.hold=false;window.release=null;window.panel=host;
    document.addEventListener('hass-more-info',e=>originals.push(e.detail.entityId));
    const scope={zone:'Testzone',presence:'off',members:[{entity:light,name:'Fixture light'}],sensors:{items:[],truncated:false},scenes:[],device_scope:{devices:[]}};
    const verify=async req=>{verifies.push([req.anchor,req.entity]);if(window.holdVerify)return new Promise(resolve=>window.releaseVerify=()=>resolve(true));return req.isCurrent()?true:null;};
    host.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},entities:{[light]:{entity_id:light}},states:{[light]:{entity_id:light,state:'off',attributes:{friendly_name:'Fixture light'}}},verifyBrainDetails:verify,verifyZoneDetails:verify,
      async callWS(req){ops.push(req);if(req.type.endsWith('/workspace')){
       if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
       if(window.hold&&req.include_device_scope)return new Promise(resolve=>window.release=()=>resolve(scope));return scope;}
       if(req.type.endsWith('/brain_topology'))return {rules:[]};return {};}};
    window.openView=view=>host.openView(view,{anchor});window.registry=()=>host.hass={...host.ha,entities:{...host.ha.entities}};window.role=admin=>host.hass={...host.ha,user:{id:'fixture',is_admin:admin}};window.openView('brain');
   });
   const panel=page.locator('ps-zone-action'),pin=()=>panel.locator('[data-brain-key="light.fixture"]'),mini=panel.locator('[data-ps-mini-brain]');
   const originalCount=()=>page.evaluate(()=>originals.length+verifies.length);
   const wsCount=()=>page.evaluate(()=>ops.length);
   const click=async target=>{
    await target.click();if(app){const dialog=panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'});await dialog.waitFor();await dialog.getByRole('button',{name:'Details schließen'}).click();}
   };
   await pin().waitFor();await click(pin());const before=await originalCount(),beforeRead=await wsCount();const stale=await pin().elementHandle();
   await page.evaluate(()=>window.registry());await stale.evaluate(el=>el.click());
   assert.equal(await originalCount(),before,'connected old zone pin must not expose raw still-readable entity after registry change');assert.equal(await wsCount(),beforeRead);
   const retry=panel.getByRole('button',{name:'Zone im Brain neu lesen'});await retry.waitFor();
   await page.evaluate(()=>{window.hold=true;window.release=null;});await retry.click();await page.waitForFunction(()=>!!window.release);
   await page.evaluate(()=>{window.registry();window.hold=false;window.release();});await page.waitForTimeout(100);
   await stale.evaluate(el=>el.click());assert.equal(await originalCount(),before,'stale pending drill cannot revive original');
   await retry.click();await pin().waitFor();await click(pin());assert.equal(await originalCount(),before+1);
   const stable=await pin().elementHandle(),stableCount=await originalCount(),stableReads=await wsCount();
   await page.evaluate(()=>{window.role(true);window.role(false);});await stable.evaluate(el=>el.click());
   assert.equal(await originalCount(),stableCount,'same actor role restore cannot resurrect cached scope');assert.equal(await wsCount(),stableReads);
   await retry.click();await pin().waitFor();
   if(app){
    await pin().click();await panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'}).waitFor();await page.evaluate(()=>window.registry());assert.equal(await panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'}).count(),0);
    await retry.click();await pin().waitFor();await page.evaluate(()=>{window.holdVerify=true;window.releaseVerify=null;});await pin().click();await page.waitForFunction(()=>!!window.releaseVerify);
    const pendingVerify=await originalCount();await page.evaluate(()=>{window.registry();window.holdVerify=false;window.releaseVerify();});await page.waitForTimeout(100);
    assert.equal(await panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'}).count(),0);assert.equal(await originalCount(),pendingVerify);
   }
   await page.evaluate(()=>window.openView('zones'));await mini.locator('[data-brain-key="light.fixture"]').waitFor();
   const miniPin=mini.locator('[data-brain-key="light.fixture"]');await click(miniPin);
   const miniBefore=await originalCount(),miniReads=await wsCount(),oldMini=await miniPin.elementHandle();
   await page.evaluate(()=>window.registry());await oldMini.evaluate(el=>el.click());assert.equal(await originalCount(),miniBefore,'old Mini association inert');assert.equal(await wsCount(),miniReads);
   const miniRetry=mini.getByRole('button',{name:'Zonenstruktur neu lesen'});
   await page.evaluate(()=>{window.hold=true;window.release=null;});await miniRetry.click();await page.waitForFunction(()=>!!window.release);
   await page.evaluate(()=>{window.registry();window.hold=false;window.release();});await page.waitForTimeout(100);
   assert.equal(await miniPin.count(),0,'late Mini projection cannot restore old pins');assert.equal(await originalCount(),miniBefore);
   await miniRetry.click();await miniPin.waitFor();await click(miniPin);assert.equal(await originalCount(),miniBefore+1);
   const lastMini=await miniPin.elementHandle(),lastCount=await originalCount(),lastReads=await wsCount();
   await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});
   await lastMini.evaluate(el=>el.click());assert.equal(await originalCount(),lastCount);assert.equal(await wsCount(),lastReads);await miniRetry.waitFor();
   assert.equal(page.context().pages().length,1);assert(await page.evaluate(()=>ops.every(req=>['workspace','brain_topology','brain_runs','zone_activity','zone_buttons','inspect','end_status'].includes(req.type.split('/').pop()))));
   console.log((app?'App ':'Native ')+width+': scoped originals after zone registry invalidation, deliberate reread, pending drill denial and Mini parity');await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
