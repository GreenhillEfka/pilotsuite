'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':bundled?'brain-v7.js':'native_brain.js','brain-scene-v5.js':bundled?'brain-scene-v5.js':'shared_brain_scene.js'};
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://glyph.fixture/**',route=>{
   const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action><main id="full"></main><main id="mini"></main>'});
  });
  await page.route(url=>url.hostname!=='glyph.fixture',route=>route.abort());
  await page.goto('http://glyph.fixture/');await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  await page.locator('ps-zone-action').evaluate(async el=>{
   const anchor='binary_sensor.demo',rows=[['temperature','°C'],['humidity','%'],['power','W'],['energy','kWh'],['carbon_dioxide','ppm'],['illuminance','lx']].map(([kind,unit])=>({entity:'sensor.'+kind,name:'Fixture '+kind,kind,unit,state:'12'}));
   const states=Object.fromEntries(rows.map(row=>[row.entity,{entity_id:row.entity,state:row.state,attributes:{device_class:row.kind,unit_of_measurement:row.unit}}]));
   const hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},states,callWS:async req=>{
    if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Testzone',presence:'off',sensors:{items:rows,truncated:false},members:[]}: {zones:[{anchor,name:'Testzone',state:'off'}]};
    if(req.type==='history/history_during_period')return {};
    throw Error('unavailable fixture: '+req.type);
   }};
   el.hass=hass;el.openView('zones',{anchor});const {mountNativeBrain}=await import('/brain-v7.js');
   const brains=['full','mini'].map(id=>mountNativeBrain(document.getElementById(id),[{anchor,name:'Testzone'}],{embedded:id==='mini',onSelect:()=>{},onDrill:()=>{},onOriginalEntity:()=>{},memberName:id=>id}));
   for(const brain of brains){brain.showZone(anchor,[],rows,true,false,[],{});brain.updateSensors(states);}
   window.measureGlyphs=async(changed=false)=>{
    const observer=new MutationObserver(()=>{});
    for(const target of [el.shadowRoot,...document.querySelectorAll('main')])observer.observe(target,{subtree:true,attributes:true,attributeFilter:['data-ps-entity-glyph','data-ps-glyph-symbol','data-node-glyph']});
    const original=hass.states;
    for(let i=0;i<(changed?1:100);i++){
     hass.states={...original,'sensor.unrelated':{state:String(i),attributes:{}}};
     if(changed)hass.states['sensor.power']={...original['sensor.power'],attributes:{device_class:'energy',unit_of_measurement:'kWh'}};
     el.hass={...hass};for(const brain of brains)brain.updateSensors(hass.states);
    }
    const result=observer.takeRecords().map(record=>({attribute:record.attributeName,scope:record.target.closest('[data-ps-mini-brain]')?'zone-mini':record.target.closest('main')?.id??'zone',entity:record.target.closest('[data-brain-key]')?.dataset.brainKey??record.target.closest('dt')?.textContent}));observer.disconnect();return result;
   };
  });
  const panel=page.locator('ps-zone-action'),list=panel.locator('.ps-workspace-sensors');await list.waitFor();
  for(const [kind,key] of [['temperature','temperature'],['humidity','humidity'],['power','power'],['energy','energy'],['carbon_dioxide','carbon_dioxide'],['illuminance','illuminance']]){
   const icon=list.locator('dt').filter({hasText:'Fixture '+kind}).locator('.ps-entity-glyph');
   assert.equal(await icon.getAttribute('data-ps-entity-glyph'),key);
   assert.equal(await icon.getAttribute('aria-hidden'),'true');assert.notEqual(await icon.evaluate(el=>getComputedStyle(el,':before').content),'none');
   for(const id of ['full','mini']){
    const pin=page.locator('#'+id+' .brain-region[data-brain-key="sensor.'+kind+'"]');
    assert.equal(await pin.getAttribute('data-node-glyph'),key);assert.notEqual(await pin.evaluate(el=>getComputedStyle(el,':after').content),'none');
   }
  }
  const realMini=panel.locator('[data-ps-mini-brain] .brain-region[data-brain-key="sensor.power"]');
  await realMini.waitFor();assert.equal(await realMini.getAttribute('data-node-glyph'),'power');
  assert.deepEqual(await page.evaluate(()=>measureGlyphs()),[]);
  const mutations=await page.evaluate(()=>measureGlyphs(true));assert.deepEqual(mutations.map(row=>[row.scope,row.attribute]).sort(),[['full','data-node-glyph'],['mini','data-node-glyph'],['zone','data-ps-entity-glyph'],['zone','data-ps-glyph-symbol'],['zone-mini','data-node-glyph']].sort());
  assert(mutations.every(row=>row.entity==='sensor.power'||row.entity?.includes('Fixture power')));
  assert.equal(await realMini.getAttribute('data-node-glyph'),'sensor');
  assert.equal(await list.locator('dt').filter({hasText:'Fixture power'}).locator('.ps-entity-glyph').getAttribute('data-ps-entity-glyph'),'sensor');
  for(const id of ['full','mini'])assert.equal(await page.locator('#'+id+' .brain-region[data-brain-key="sensor.power"]').getAttribute('data-node-glyph'),'sensor');
  console.log((bundled?'App packaged modules':'native')+' '+width+': Zone/Mini/Full icon parity, exact unit mismatch neutral, 100 snapshots 0 writes, change '+mutations.length+' writes');await page.close();
 }}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
