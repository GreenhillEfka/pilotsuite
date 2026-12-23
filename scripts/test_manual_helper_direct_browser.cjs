'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':bundled?'brain-v7.js':'native_brain.js','brain-scene-v5.js':bundled?'brain-scene-v5.js':'shared_brain_scene.js','zone-activity-v2.js':bundled?'zone-activity-v2.js':'zone_activity_panel.js'};
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://manual-helper.fixture/**',route=>{
   const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.goto('http://manual-helper.fixture/');await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  await page.locator('ps-zone-action').evaluate((host,app)=>{
   const anchor='binary_sensor.demo',helper='input_boolean.manual_demo',light='light.demo',connection=Object.assign(new EventTarget(),{connected:true});
   if(app)host.dataset.pilotAppShell='true';
   const fixture=window.fixture={calls:[],originals:[],mode:'exact',prepared:null,confirmed:0};window.host=host;
   const actionStamp='2026-01-01T10:00:00+00:00',revision='a'.repeat(64),state={entity_id:helper,state:'off',context:{id:'initial'},last_updated:actionStamp,attributes:{}};
   const hass={connection,user:{id:'fixture',is_admin:true},panelContract:{legacy:false},states:{[helper]:state,[light]:{entity_id:light,state:'on',attributes:{}},[anchor]:{entity_id:anchor,state:'on',attributes:{device_class:'occupancy'}}},callWS:async req=>{
    fixture.calls.push(req);const op=req.type.split('/').pop();
    if(op==='workspace'){
     if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'on'}]};assertAnchor(req);
     const sample=hass.states[helper],mapping={helper:fixture.mode==='foreign'?'input_boolean.foreign':helper,targets:[fixture.mode==='target'?'light.foreign':light],
      ...(fixture.mode==='readonly'?{}:{control:{revision:fixture.mode==='revision'?'b'.repeat(64):revision,value:sample.state,reported:sample.last_updated}})};
     return {zone:'Testzone',presence:'on',members:[...(fixture.mode==='readonly'?[]:[{entity:helper,name:'Manueller Modus'}]),{entity:light,name:'Fixture light'}],sensors:{items:[],truncated:false},thermostats:[],vacuums:[],scenes:[],
       ...(fixture.mode==='removed'?{}:{manual_lighting:mapping,device_scope:{manual_lighting:mapping,devices:[]}})};
    }
    if(op==='brain_topology'){assertAnchor(req);return {rules:[]};}
    if(op==='brain_runs')return {runs:[],active_paths:[]};if(op==='zone_activity')return {zone:anchor,timeline:[],actions:[]};
    if(op==='inspect'&&req.entity===helper){assertAnchor(req);const sample=hass.states[helper];return {entity:helper,name:'Fixture manual',zone:'Testzone',value:sample.state,revision,reported:sample.last_updated,context:sample.context.id,actions:fixture.mode==='denied'?[]:['turn_on','turn_off']};}
    if(op==='inspect'&&req.entity===light){assertAnchor(req);return {entity:light,name:'Fixture light',zone:'Testzone',value:'on',revision:'f'.repeat(64),reported:actionStamp,actions:[]};}
    if(op==='preview'&&req.entity===helper){assertAnchor(req);if(fixture.mode==='denied'||req.revision!==revision||req.reported!==hass.states[helper].last_updated||req.action!=='turn_on')throw Error('refused');fixture.prepared=req;return {proof:'fixture-manual-proof'};}
    if(op==='confirm'&&req.proof==='fixture-manual-proof'){
      if(fixture.mode==='denied'||fixture.prepared?.reported!==hass.states[helper].last_updated)throw Error('refused');
      fixture.confirmed++;fixture.update('on','2026-01-01T10:01:00+00:00','submitted');return {status:'submitted',context:'submitted'};
    }
    throw Error('unavailable fixture: '+req.type);
   }};
   function assertAnchor(req){if(req.anchor!==anchor)throw Error('wrong anchor');}
   fixture.update=(value,stamp=actionStamp,context='external')=>{hass.states={...hass.states,[helper]:{...state,state:value,last_updated:stamp,context:{id:context}}};host.hass={...hass};};
   document.addEventListener('hass-more-info',event=>fixture.originals.push(event.detail.entityId));host.hass=hass;
   host.openView('zones',{anchor});
  },bundled);
  const panel=page.locator('ps-zone-action'),card=panel.locator('[data-ps-manual-helper="input_boolean.manual_demo"]');await card.waitFor();
  const open=card.getByRole('button',{name:'Manuellen Helfer öffnen',exact:true});await open.waitFor();await card.getByText('Aus',{exact:true}).waitFor();
  const counts=()=>page.evaluate(()=>({writes:fixture.calls.filter(req=>/preview|confirm|call_service|\/change$/.test(req.type)).length,originals:fixture.originals.length}));
  for(const mode of ['foreign','target','revision','removed','denied']){
   await page.evaluate(mode=>fixture.mode=mode,mode);await open.click();await page.waitForFunction(()=>!host.shadowRoot.querySelector('[data-ps-manual-helper] button').disabled);
   assert.deepEqual(await counts(),{writes:0,originals:0});
  }
  await page.evaluate(()=>fixture.mode='exact');await page.evaluate(()=>fixture.update('on'));await open.click();await card.getByText('Zuordnung oder Zustand nicht mehr bestätigt. Öffne die Zone erneut.',{exact:true}).waitFor();assert.deepEqual(await counts(),{writes:0,originals:0});await page.evaluate(()=>fixture.update('off'));
  await open.click();
  if(bundled){await card.getByRole('button',{name:'Einschalten prüfen',exact:true}).waitFor();assert.deepEqual(await counts(),{writes:0,originals:0});await card.getByRole('button',{name:'Helfer schließen'}).click();}
  else{await page.waitForFunction(()=>fixture.originals.length===1);assert.deepEqual(await counts(),{writes:0,originals:1});}
  const mini=panel.locator('[data-ps-mini-brain]');await mini.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
  const pin=panel.locator('.brain-figure [data-brain-key="input_boolean.manual_demo"]');await pin.waitFor();await pin.click();
  if(bundled){await mini.getByRole('button',{name:'Einschalten prüfen',exact:true}).waitFor();await mini.getByRole('button',{name:'Helfer schließen'}).click();}
  else await page.waitForFunction(()=>fixture.originals.length===2);
  await page.evaluate(()=>host.showNativeBrain('binary_sensor.demo'));await panel.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();await pin.waitFor();
  await pin.click();
  if(bundled){
   const on=panel.getByRole('button',{name:'Einschalten prüfen',exact:true});await on.waitFor();await on.click();const confirm=panel.getByRole('button',{name:'Jetzt bestätigen',exact:true});await confirm.waitFor();assert.equal(await page.evaluate(()=>fixture.confirmed),0);assert.equal((await counts()).writes,1);
   await confirm.click();await page.waitForFunction(()=>fixture.confirmed===1);assert.equal((await counts()).writes,2);
   assert.equal(await page.evaluate(()=>fixture.calls.filter(req=>req.type.endsWith('/preview')&&req.entity!=='input_boolean.manual_demo').length),0);
   await panel.getByRole('button',{name:'Helfer schließen'}).click();
  }else await page.waitForFunction(()=>fixture.originals.length===3);
  assert.equal(await page.evaluate(()=>fixture.calls.filter(req=>/call_service|\/change$/.test(req.type)).length),0);
  // Mere marker and no direct current CONTROL_LABEL membership stays read-only.
  await page.evaluate(()=>{fixture.mode='readonly';void host.showNativeBrain('binary_sensor.demo');});await pin.waitFor();
  assert.equal(await pin.getAttribute('aria-hidden'),'true');
  console.log((bundled?'App packed':'Native')+' '+width+': manual helper exact Zone/Mini/Full, stale/foreign/revoked denied, one deliberate existing fixture confirmation only');await page.close();
 }}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
