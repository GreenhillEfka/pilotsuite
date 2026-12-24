'use strict';
// Actual Native/App panel and semantic map, only synthetic exact scoped reads.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}}),root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'},origin='https://complete-brain.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const anchor='binary_sensor.office';window.ops=[];window.dense=false;window.topologyMissing=false;
   const roster=Array.from({length:44},(_,i)=>({entity:(i<8?'sensor.':i<13?'light.':'input_boolean.')+'fixture_'+i,name:'Fixture '+i}));
   const states=Object.fromEntries(roster.map((row,i)=>[row.entity,{entity_id:row.entity,state:i<8?String(i):'on',attributes:i<8?{unit_of_measurement:'°C'}:{}}]));
   const rule={entity:'automation.fixture_rule',name:'Fixture Regel',sources:[{kind:'state',entity:'sensor.fixture_0'}],targets:['light.fixture_8','light.foreign'],conditions:[{scope:'global',items:[{kind:'state',entities:['input_boolean.fixture_17'],state:'on'}]}]};
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states,callWS:async req=>{
    ops.push(req);
    if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Arbeitsbereich',presence:'off',members:roster.slice(8,dense?44:18),sensors:{items:roster.slice(0,8).map(row=>({...row,unit:'°C'})),truncated:false},device_scope:{devices:[]}}:{zones:[{anchor,name:'Arbeitsbereich',state:'off'}]};
    if(req.type.endsWith('/brain_topology'))return topologyMissing?{}:{rules:[rule]};
    throw Error('unexpected '+req.type);
   }};
   el.openView('brain',{anchor});
  });
  const map=host.locator('.brain-figure'),panel=host.locator('.brain-panel'),pin=id=>panel.locator(`.brain-region[data-brain-key="${id}"]`);
  await panel.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();await host.getByText('19 Kartenpunkte · 3 konfigurierte Beziehungen innerhalb dieser Zone.',{exact:false}).waitFor();
  assert.equal(await map.getAttribute('data-brain-complete-map'),'');
  for(let i=0;i<18;i++){
   const id=(i<8?'sensor.':i<13?'light.':'input_boolean.')+'fixture_'+i;
   assert.equal(await pin(id).count(),1);assert.equal(await pin(id).locator('.brain-rule-node-caption').textContent(),'Fixture '+i);
  }
  assert.equal(await pin('light.foreign').count(),0);assert.equal(await pin('automation.fixture_rule').count(),1);
  const visible=await map.evaluate(el=>{const box=el.getBoundingClientRect();return [...el.querySelectorAll('.brain-region')].map(pin=>{const caption=pin.querySelector('.brain-rule-node-caption')?.getBoundingClientRect();return {id:pin.dataset.brainKey,visible:!pin.hidden,fit:caption&&caption.left>=box.left-.5&&caption.right<=box.right+.5&&caption.top>=box.top-.5&&caption.bottom<=box.bottom+.5};});});
  assert.equal(visible.length,19);assert(visible.every(row=>row.visible&&row.fit),JSON.stringify(visible));
  assert.equal(await panel.locator('.brain-rule-association').count(),1);
  assert.equal(await panel.locator('.brain-running-path,.brain-readback-pulse').count(),0);
  assert(await map.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+.5&&r.height>0;}));
  const initial=await page.evaluate(()=>ops.length);
  assert.equal(await page.evaluate(()=>ops.filter(row=>row.type.endsWith('/brain_topology')).length),1);
  await pin('automation.fixture_rule').press('Enter');
  await panel.getByRole('heading',{name:'Regelkarte: Fixture Regel'}).waitFor();
  await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Arbeitsbereich',exact:true}).click();
  await panel.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
  assert.equal(await pin('input_boolean.fixture_17').count(),1);

  await panel.getByRole('button',{name:'Kompakten Ausschnitt anzeigen'}).press('Enter');
  assert.equal(await map.getAttribute('data-brain-complete-map'),null);
  await panel.getByRole('button',{name:'Alle zugeordneten Kartenpunkte anzeigen'}).press('Enter');
  assert.equal(await pin('input_boolean.fixture_17').count(),1);assert.equal(await page.evaluate(()=>ops.length),initial);
  await page.evaluate(()=>{window.dense=true;document.querySelector('ps-zone-action').openView('brain',{anchor:'binary_sensor.office'});});
  await panel.getByText('Begrenzter Kartenausschnitt. Alle bestätigten Namen bleiben im Entitätenindex sichtbar.',{exact:true}).waitFor();
  assert.equal(await map.getAttribute('data-brain-complete-map'),null);
  assert.equal(await panel.locator('[data-brain-inventory-entity]').count(),45);
  assert((await panel.locator('.brain-region').count())<45);
  await page.evaluate(()=>{window.dense=false;window.topologyMissing=true;document.querySelector('ps-zone-action').openView('brain',{anchor:'binary_sensor.office'});});
  await panel.getByText('Regelstruktur nicht verfügbar. Lesbare Entitäten bleiben sichtbar.',{exact:false}).first().waitFor();
  assert.equal(await pin('automation.fixture_rule').count(),0);assert.equal(await pin('input_boolean.fixture_17').count(),1);
  await panel.getByText('18 Kartenpunkte · Regelstruktur nicht verfügbar; konfigurierte Beziehungen nicht bestimmbar.',{exact:true}).waitFor();
  assert.equal(await panel.getByText(/0 konfigurierte Beziehungen/).count(),0);
  assert.equal(await map.getAttribute('data-brain-complete-map'),'');
  const ops=await page.evaluate(()=>window.ops.map(row=>row.type.split('/').pop()));assert(ops.every(op=>['workspace','brain_topology'].includes(op)),JSON.stringify(ops));assert.equal(ops.filter(op=>op==='brain_topology').length,3);
  console.log(`${packaged?'App':'Native'} ${width}: exact 18 zone entities + rule, configured associations only, local density switch, dense 45 index fallback, topology unavailable honest, zero actions`);await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
