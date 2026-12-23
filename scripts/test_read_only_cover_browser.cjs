'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':bundled?'brain-v7.js':'native_brain.js','brain-scene-v5.js':bundled?'brain-scene-v5.js':'shared_brain_scene.js','zone-activity-v2.js':bundled?'zone-activity-v2.js':'zone_activity_panel.js'};
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://cover.fixture/**',route=>{
   const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.goto('http://cover.fixture/');await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  await page.locator('ps-zone-action').evaluate((host,app)=>{
   const anchor='binary_sensor.demo',entity='cover.demo',connection=Object.assign(new EventTarget(),{connected:true});
   if(app)host.dataset.pilotAppShell='true';
   const fixture=window.fixture={calls:[],originals:[],revoked:false};window.host=host;
   const cover={entity,name:'Testbeschattung',kind:'shade',state:'open',position:40,revision:'a'.repeat(64),original:true};
   const sample={entity_id:entity,state:'open',attributes:{device_class:'shade',current_position:40,supported_features:15}};
   const hass={connection,user:{id:'fixture',is_admin:true},panelContract:{legacy:false},states:{[entity]:sample},callWS:async req=>{
    fixture.calls.push(req);const op=req.type.split('/').pop();
    if(op==='workspace'){
     if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'on'}]};assertAnchor(req);
     return {zone:'Testzone',presence:'on',members:[],sensors:{items:[],truncated:false},thermostats:[],vacuums:[],scenes:[],
       covers:fixture.revoked?[]:[{...cover,state:hass.states[entity].state,position:hass.states[entity].attributes.current_position}],device_scope:{devices:[{id:'dev',name:'Testbeschattung',entities:[entity,'cover.foreign']}]}};
    }
    if(op==='brain_topology'){assertAnchor(req);return {rules:[]};}
    if(op==='brain_runs')return {runs:[],active_paths:[]};if(op==='zone_activity')return {zone:anchor,timeline:[],actions:[]};
    throw Error('unavailable fixture: '+req.type);
   }};
   function assertAnchor(req){if(req.anchor!==anchor)throw Error('wrong anchor');}
   fixture.update=(state,kind='shade',position=40,restored=false)=>{hass.states={...hass.states,[entity]:{...sample,state,attributes:{...sample.attributes,device_class:kind,current_position:position,restored}}};host.hass={...hass};};
   document.addEventListener('hass-more-info',event=>fixture.originals.push(event.detail.entityId));host.hass=hass;
   host.openView('zones',{anchor});
  },bundled);
  const panel=page.locator('ps-zone-action'),card=panel.locator('[data-ps-cover-card="cover.demo"]');await card.waitFor();
  await card.getByText('Offen · 40 %',{exact:true}).waitFor();
  assert.equal(await card.locator('[data-ps-entity-glyph="cover"]').count(),1);
  const original=card.getByRole('button',{name:'Originalentität öffnen',exact:true});
  if(bundled){assert.equal(await original.count(),0);await card.getByText('Nur Zustandsanzeige').waitFor();}
  else{
   await original.click();await page.waitForFunction(()=>fixture.originals.length===1);
   await page.evaluate(()=>fixture.revoked=true);await original.click();await card.getByText('Zuordnung oder Berechtigung nicht mehr bestätigt.').waitFor();
   assert.deepEqual(await page.evaluate(()=>fixture.originals),['cover.demo']);await page.evaluate(()=>fixture.revoked=false);
  }
  await page.evaluate(()=>fixture.update('open','shade',200));await card.getByText('Offen',{exact:true}).waitFor();
  await page.evaluate(()=>fixture.update('unknown'));await card.getByText('Nicht verfügbar',{exact:true}).waitFor();
  if(!bundled)assert(await original.isDisabled());
  await page.evaluate(()=>fixture.update('open','garage'));await card.getByText('Nicht verfügbar',{exact:true}).waitFor();
  await page.evaluate(()=>fixture.update('open','shade',40,true));await card.getByText('Nicht verfügbar',{exact:true}).waitFor();
  await page.evaluate(()=>fixture.update('open'));
  await panel.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
  await panel.locator('[data-brain-key="device:dev"]').click();
  await panel.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
  const mini=panel.locator('.brain-cover-report[data-brain-cover="cover.demo"]');await mini.getByText('Offen · 40 %').waitFor();
  assert.equal(await panel.locator('[data-brain-key="cover.foreign"]').count(),0);
  if(!bundled){const pin=panel.locator('[data-brain-key="cover.demo"]');await pin.click();await page.waitForFunction(()=>fixture.originals.length===2);}
  await page.evaluate(()=>host.showNativeBrain('binary_sensor.demo'));
  await panel.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
  await panel.locator('[data-brain-key="device:dev"]').click();await panel.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
  const full=panel.locator('.brain-cover-report[data-brain-cover="cover.demo"]');await full.getByText('Offen · 40 %').waitFor();
  if(!bundled){const pin=panel.locator('[data-brain-key="cover.demo"]');await pin.click();await page.waitForFunction(()=>fixture.originals.length===3);}
  await page.evaluate(()=>fixture.update('closing','shade',25));await full.getByText('Schließt · 25 %').waitFor();
  assert.equal(await panel.locator('[data-brain-key="cover.foreign"]').count(),0);
  assert.equal(await page.evaluate(()=>fixture.calls.filter(req=>/confirm|preview|command|\/cover$|call_service/.test(req.type)).length),0);
  assert.deepEqual(await page.evaluate(()=>fixture.originals),bundled?[]:['cover.demo','cover.demo','cover.demo']);
  console.log((bundled?'App packaged':'Native')+' '+width+': direct read-only cover across Zone/Mini/Full, stale/class/revoked denied, no movement');await page.close();
 }}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
