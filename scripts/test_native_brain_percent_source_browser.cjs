'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':bundled?'brain-v7.js':'native_brain.js','brain-scene-v5.js':bundled?'brain-scene-v5.js':'shared_brain_scene.js','zone-activity-v2.js':bundled?'zone-activity-v2.js':'zone_activity_panel.js'};
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://percent-source.fixture/**',route=>{
   const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.goto('http://percent-source.fixture/');await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  await page.locator('ps-zone-action').evaluate((host,app)=>{
   const anchor='binary_sensor.demo',helper='input_number.percent_demo',sensor='sensor.lux_demo',rule='automation.percent_demo',connection=Object.assign(new EventTarget(),{connected:true});
   if(app)host.dataset.pilotAppShell='true';
   const fixture=window.fixture={calls:[],originals:[],mode:'exact'};window.host=host;
   const evidence={entity:helper,name:'Zielwert Arbeitszimmer',rule,rule_name:'Zielwert geändert',kind:'percent_trigger',percent:40,unit:'%',config_revision:'a'.repeat(64),binding_revision:'b'.repeat(64)};
   const topology={entity:rule,name:evidence.rule_name,sources:[{entity:helper,kind:'state'}],targets:['light.fixture'],steps:[{path:'action/0',targets:['light.fixture']}]};
   const state={entity_id:helper,state:'40',attributes:{unit_of_measurement:'%',editable:true,min:0,max:100,step:5}};
   const hass={connection,user:{id:'fixture',is_admin:true},panelContract:{legacy:false},states:{[helper]:state,[sensor]:{entity_id:sensor,state:'10',attributes:{device_class:'illuminance',unit_of_measurement:'lx'}},[anchor]:{entity_id:anchor,state:'on',attributes:{device_class:'occupancy'}}},callWS:async req=>{
    fixture.calls.push(req);const op=req.type.split('/').pop();
    if(op==='workspace'){
     if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'on'}]};assertAnchor(req);
     const row={...evidence,percent:Number(hass.states[helper].state)};
     if(fixture.mode==='foreign')row.entity='input_number.foreign';
     if(fixture.mode==='race')row.config_revision='c'.repeat(64);
     if(fixture.mode==='binding')row.binding_revision='d'.repeat(64);
     if(fixture.mode==='trigger')delete row.kind;
     return {zone:'Testzone',presence:'on',members:[{entity:helper,name:evidence.name}],sensors:{items:[],truncated:false},thermostats:[],vacuums:[],scenes:[],rule_parameters:fixture.mode==='removed'?[]:[row]};
    }
    if(op==='brain_topology'){assertAnchor(req);return {rules:[fixture.mode==='topology'?{...topology,sources:[{entity:helper,kind:'numeric_state'}]}:topology]};}
    if(op==='brain_runs')return {runs:[],active_paths:[]};if(op==='zone_activity')return {zone:anchor,timeline:[],actions:[]};
    if(op==='inspect'&&req.entity===helper){assertAnchor(req);return {entity:helper,name:evidence.name,zone:'Testzone',value:hass.states[helper].state,unit:'%',parameter:'set_percent',bounds:[0,100,5],revision:evidence.binding_revision};}
    throw Error('unavailable fixture: '+req.type);
   }};
   function assertAnchor(req){if(req.anchor!==anchor)throw Error('wrong anchor');}
   fixture.update=(value,unit='%')=>{hass.states={...hass.states,[helper]:{...state,state:String(value),attributes:{...state.attributes,unit_of_measurement:unit}}};host.hass={...hass};};
   document.addEventListener('hass-more-info',event=>fixture.originals.push(event.detail.entityId));host.hass=hass;
   void host.showNativeBrain(anchor,null,{rule});
  },bundled);
  const panel=page.locator('ps-zone-action'),stage=panel.locator('.brain-figure'),pin=stage.locator('[data-brain-key="input_number.percent_demo"][data-node-type="helper"]');
  await pin.waitFor();assert.match(await pin.getAttribute('title'),/Ausleuchtungsziel.*40 %/);assert.equal(await stage.locator('.brain-rule-association').count(),0);assert.equal(await stage.locator('[data-brain-key="input_number.percent_demo"]').count(),1);
  assert.equal(await stage.locator('.brain-verified-edge,.brain-running-path').count(),0);
  const initialCalls=await page.evaluate(()=>fixture.calls.length);
  for(const mode of ['foreign','race','binding','removed','topology']){
   await page.evaluate(mode=>fixture.mode=mode,mode);await pin.click();
   await page.waitForFunction(()=>!host.shadowRoot.querySelector('[data-brain-key="input_number.percent_demo"][data-node-type="helper"]').disabled);
   assert.deepEqual(await page.evaluate(()=>fixture.originals),[]);assert(await pin.isVisible());
  }
  await panel.getByText('Zuordnung des Original-Helfers nicht mehr bestätigt.',{exact:true}).waitFor();
  await page.evaluate(()=>fixture.mode='exact');
  await page.evaluate(()=>fixture.update(45));assert.match(await pin.getAttribute('title'),/45 % · Regel neu öffnen/);
  const stale=await page.evaluate(()=>fixture.calls.length);await pin.click();await panel.getByText('Helferwert nicht mehr bestätigt. Öffne die Regel erneut.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>fixture.calls.length),stale);
  await page.evaluate(()=>fixture.update(40));await pin.click();
  const editor=panel.getByRole('spinbutton',{name:/Ausleuchtungsziel/});
  if(bundled){await editor.waitFor();assert.equal(await editor.inputValue(),'40');await panel.getByRole('button',{name:'Zurück zur Regel im Brain',exact:true}).click();await pin.waitFor();assert(await pin.evaluate(el=>el.getRootNode().activeElement===el));}
  else{await page.waitForFunction(()=>fixture.originals.length===1);assert.deepEqual(await page.evaluate(()=>fixture.originals),['input_number.percent_demo']);}
  await page.evaluate(()=>{host.anchor='binary_sensor.demo';host.room=null;host.workspace=true;void host.showWorkspace();});
  await panel.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();await stage.locator('[data-brain-key="automation.percent_demo"]').click();await pin.waitFor();assert.match(await pin.getAttribute('title'),/40 %/);
  await pin.click();
  if(bundled){await editor.waitFor();assert.equal(await editor.inputValue(),'40');await panel.getByRole('button',{name:'Zurück zur Habitus-Zone',exact:true}).click();await panel.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();}
  else await page.waitForFunction(()=>fixture.originals.length===2);
  // Ordinary rule editor is unchanged and remains the same existing regulator.
  await page.evaluate(()=>host.showNativeRules('binary_sensor.demo',null,'automation.percent_demo'));
  await panel.getByText('Zielwert Arbeitszimmer',{exact:true}).first().click();await editor.waitFor();assert.equal(await editor.inputValue(),'40');
  await page.evaluate(()=>{fixture.mode='trigger';void host.showNativeBrain('binary_sensor.demo',null,{rule:'automation.percent_demo'});});
  await panel.getByText('Regelkarte: Zielwert geändert',{exact:true}).waitFor();assert.equal(await pin.count(),0);
  assert(!await page.evaluate(()=>fixture.calls.some(req=>/parameter|preview|confirm|afterrun_trial|call_service/.test(req.type))));
  assert(await page.evaluate(l=>fixture.calls.length>l,initialCalls));
  console.log((bundled?'App packed':'Native')+' '+width+': literal percent state-trigger source (no downstream claim), exact native original or same scoped editor, stale/foreign/revised/removed/missing proof denied; no writes');await page.close();
 }}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
