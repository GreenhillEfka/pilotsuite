'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':bundled?'brain-v7.js':'native_brain.js','brain-scene-v5.js':bundled?'brain-scene-v5.js':'shared_brain_scene.js','zone-activity-v2.js':bundled?'zone-activity-v2.js':'zone_activity_panel.js'};
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://lux-condition.fixture/**',route=>{
   const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.goto('http://lux-condition.fixture/');await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  await page.locator('ps-zone-action').evaluate((host,{app,scanProfile})=>{
   const anchor='binary_sensor.demo',helper='input_number.lux_demo',sensor='sensor.lux_demo',rule='automation.lux_demo',connection=Object.assign(new EventTarget(),{connected:true});
   if(app)host.dataset.pilotAppShell='true';
   const fixture=window.fixture={calls:[],originals:[],mode:'exact'};window.host=host;
   const evidence={entity:helper,name:'Original-Lux-Grenze',rule,rule_name:'Licht bei Dunkelheit',kind:'lux_condition',lx:25,unit:'lx',condition_scope:'global',condition_index:0,condition_sensor:sensor,condition_bound:'below',config_revision:'a'.repeat(64),binding_revision:'b'.repeat(64)};
   const topology={entity:rule,name:evidence.rule_name,sources:[{entity:anchor,kind:'state'}],targets:['light.fixture'],steps:[{path:'action/0',targets:['light.fixture']}],conditions:[{scope:'global',items:[{kind:'numeric_state',entities:[sensor],below:helper}]}]};
   const extra=scanProfile?Array.from({length:7},(_,i)=>({...evidence,entity:`input_number.extra_lux_${i}`,condition_sensor:`sensor.extra_lux_${i}`,condition_index:i+1,name:`Lux ${i}`})):[];
   topology.conditions[0].items.push(...extra.map(e=>({kind:'numeric_state',entities:[e.condition_sensor],below:e.entity})));
   const state={entity_id:helper,state:'25',attributes:{unit_of_measurement:'lx',min:0,max:100,step:5}};
   const hass={connection,user:{id:'fixture',is_admin:true},panelContract:{legacy:false},states:{[helper]:state,[sensor]:{entity_id:sensor,state:'10',attributes:{device_class:'illuminance',unit_of_measurement:'lx'}},[anchor]:{entity_id:anchor,state:'on',attributes:{device_class:'occupancy'}}},callWS:async req=>{
    fixture.calls.push(req);const op=req.type.split('/').pop();
    if(op==='workspace'){
     if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'on'}]};assertAnchor(req);
     const row={...evidence,lx:Number(hass.states[helper].state)};
     if(fixture.mode==='foreign')row.condition_sensor='sensor.foreign';
     if(fixture.mode==='race')row.config_revision='c'.repeat(64);
     if(fixture.mode==='binding')row.binding_revision='d'.repeat(64);
     if(fixture.mode==='trigger')delete row.kind;
     return {zone:'Testzone',presence:'on',members:[{entity:helper,name:evidence.name}],sensors:{items:[],truncated:false},thermostats:[],vacuums:[],scenes:[],rule_parameters:fixture.mode==='removed'?[]:[row,...extra]};
    }
    if(op==='brain_topology'){assertAnchor(req);return {rules:[fixture.mode==='topology'?{...topology,conditions:[{scope:'global',items:[{kind:'numeric_state',entities:[sensor],above:helper}]}]}:topology]};}
    if(op==='brain_runs')return {runs:[],active_paths:[]};if(op==='zone_activity')return {zone:anchor,timeline:[],actions:[]};
    if(op==='inspect'&&req.entity===helper){assertAnchor(req);return {entity:helper,name:evidence.name,zone:'Testzone',value:hass.states[helper].state,unit:'lx',parameter:'set_lux',bounds:[0,100,5],revision:evidence.binding_revision};}
    throw Error('unavailable fixture: '+req.type);
   }};
   function assertAnchor(req){if(req.anchor!==anchor)throw Error('wrong anchor');}
   fixture.update=(value,unit='lx')=>{hass.states={...hass.states,[helper]:{...state,state:String(value),attributes:{...state.attributes,unit_of_measurement:unit}}};host.hass={...hass};};
   document.addEventListener('hass-more-info',event=>fixture.originals.push(event.detail.entityId));host.hass=hass;
   void host.showNativeBrain(anchor,null,{rule});
  },{app:bundled,scanProfile:process.argv.includes('--scan-profile')});
  const panel=page.locator('ps-zone-action'),stage=panel.locator('.brain-figure'),pin=stage.locator('[data-brain-key="helper:input_number.lux_demo"]');
  await pin.waitFor();assert.match(await pin.getAttribute('title'),/25 lx/);assert.equal(await stage.locator('.brain-rule-association').count(),process.argv.includes('--scan-profile')?9:2);
  assert.equal(await stage.locator('.brain-verified-edge,.brain-running-path').count(),0);
  if(process.argv.includes('--scan-profile')){
   const stats=await page.evaluate(()=>{
    const q=Element.prototype.querySelectorAll;let scans=0,visits=0;
    const snapshot=()=>[...host.shadowRoot.querySelectorAll('[data-node-type="helper"],[data-brain-helper-entry]')].map(el=>[el.dataset.brainKey||el.dataset.brainHelperEntry,el.title,el.getAttribute('aria-label'),el.textContent]);
    const before=fixture.calls.length,previous=snapshot();
    Element.prototype.querySelectorAll=function(selector){const rows=q.call(this,selector);
     if(selector==='[data-node-type="helper"]'||selector==='[data-brain-helper-entry]'){scans++;visits+=rows.length;}return rows;};
    try{for(let i=0;i<20;i++)host.brainSensorFeed({...host.ha.states,'sensor.unrelated':{state:String(i)}});}
    finally{Element.prototype.querySelectorAll=q;}
    return {scans,visits,unchanged:JSON.stringify(snapshot())===JSON.stringify(previous),helperPins:host.shadowRoot.querySelectorAll('[data-node-type="helper"]').length,reads:fixture.calls.length-before};
   });
   assert.deepEqual(stats,{scans:40,visits:320,unchanged:true,helperPins:8,reads:0});
   await page.evaluate(()=>fixture.update(30));assert.match(await pin.getAttribute('title'),/30 lx · Regel neu öffnen/);
   await page.evaluate(()=>fixture.update(30,'W'));assert.match(await pin.getAttribute('title'),/Wert nicht verfügbar/);
   console.log(`${bundled?'App packed':'Native'} ${width}: 20 state refreshes, scans 320→40, visits 2560→320, exact visible values preserved, current change/invalid unit handled, no reads`);
   await page.close();continue;
  }
  const ruleMarker=stage.locator('[data-brain-key="automation.lux_demo"]'), conditionPanel=panel.locator('.brain-condition-map');
  await ruleMarker.focus();await ruleMarker.press('Enter');
  assert(await conditionPanel.evaluate(el=>el.getRootNode().activeElement===el),'rule marker focuses the configuration section');
  await conditionPanel.getByRole('button',{name:'Zur Regelkarte',exact:true}).press('Enter');
  assert(await ruleMarker.evaluate(el=>el.getRootNode().activeElement===el),'return restores the exact original rule marker');
  const configButton=panel.getByRole('button',{name:'Auslöser, Bedingungen und Ziele',exact:true});
  await configButton.press('Enter');await conditionPanel.getByRole('button',{name:'Zur Regelkarte',exact:true}).press('Enter');
  assert(await configButton.evaluate(el=>el.getRootNode().activeElement===el),'toolbar return preserves toolbar origin');
  const initialCalls=await page.evaluate(()=>fixture.calls.length);
  for(const mode of ['foreign','race','binding','removed','topology']){
   await page.evaluate(mode=>fixture.mode=mode,mode);await pin.click();
   await page.waitForFunction(()=>!host.shadowRoot.querySelector('[data-brain-key="helper:input_number.lux_demo"]').disabled);
   assert.deepEqual(await page.evaluate(()=>fixture.originals),[]);assert(await pin.isVisible());
  }
  await panel.getByText('Zuordnung des Original-Helfers nicht mehr bestätigt.',{exact:true}).waitFor();
  await page.evaluate(()=>fixture.mode='exact');
  await page.evaluate(()=>fixture.update(30));assert.match(await pin.getAttribute('title'),/30 lx · Regel neu öffnen/);
  const stale=await page.evaluate(()=>fixture.calls.length);await pin.click();await panel.getByText('Helferwert nicht mehr bestätigt. Öffne die Regel erneut.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>fixture.calls.length),stale);
  await page.evaluate(()=>fixture.update(25));await pin.click();
  const editor=panel.getByRole('spinbutton',{name:/Vorhandene Lux-Grenze/});
  if(bundled){await editor.waitFor();assert.equal(await editor.inputValue(),'25');await panel.getByRole('button',{name:'Zurück zur Regel im Brain',exact:true}).click();await pin.waitFor();assert(await pin.evaluate(el=>el.getRootNode().activeElement===el));}
  else{await page.waitForFunction(()=>fixture.originals.length===1);assert.deepEqual(await page.evaluate(()=>fixture.originals),['input_number.lux_demo']);}
  await page.evaluate(()=>{host.anchor='binary_sensor.demo';host.room=null;host.workspace=true;void host.showWorkspace();});
  await panel.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();await stage.locator('[data-brain-key="automation.lux_demo"]').click();await pin.waitFor();assert.match(await pin.getAttribute('title'),/25 lx/);
  await pin.click();
  if(bundled){await editor.waitFor();assert.equal(await editor.inputValue(),'25');await panel.getByRole('button',{name:'Zurück zur Habitus-Zone',exact:true}).click();await panel.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();}
  else await page.waitForFunction(()=>fixture.originals.length===2);
  // Ordinary rule editor is unchanged and remains the same existing regulator.
  await page.evaluate(()=>host.showNativeRules('binary_sensor.demo',null,'automation.lux_demo'));
  await panel.getByText('Original-Lux-Grenze',{exact:true}).first().click();await editor.waitFor();assert.equal(await editor.inputValue(),'25');
  await page.evaluate(()=>{fixture.mode='trigger';void host.showNativeBrain('binary_sensor.demo',null,{rule:'automation.lux_demo'});});
  await panel.getByText('Regelkarte: Licht bei Dunkelheit',{exact:true}).waitFor();assert.equal(await pin.count(),0);
  assert(!await page.evaluate(()=>fixture.calls.some(req=>/parameter|preview|confirm|afterrun_trial|call_service/.test(req.type))));
  assert(await page.evaluate(l=>fixture.calls.length>l,initialCalls));
  console.log((bundled?'App packed':'Native')+' '+width+': literal Lux condition synapse, exact native original or same scoped editor, stale/foreign/revised/removed/trigger denied; no writes');await page.close();
 }}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
