'use strict';
// Synthetic exact current scope, actual Native/App renderer, no household.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}}),root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'},origin='https://device-roster.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const anchor='binary_sensor.office';window.ops=[];window.dense=false;
   const roster=Array.from({length:130},(_,i)=>({entity:(i===0?'light.':i===1?'input_boolean.':'sensor.')+'fixture_'+String(i).padStart(3,'0'),name:'Fixture '+String(i).padStart(3,'0')}));
   const states=Object.fromEntries(roster.map((row,i)=>[row.entity,{entity_id:row.entity,state:i<2?'on':String(i),attributes:i<2?{friendly_name:row.name}:{friendly_name:row.name,device_class:'temperature',unit_of_measurement:'°C'}}]));
   states['sensor.foreign']={entity_id:'sensor.foreign',state:'999',attributes:{friendly_name:'Fremdgerät',unit_of_measurement:'°C'}};
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states,callWS:async req=>{
    ops.push(req);
    if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Arbeitsbereich',presence:'off',members:roster.slice(0,2),
     sensors:{items:roster.slice(2,dense?130:40).map(row=>({...row,unit:'°C'})),truncated:false},
     device_scope:{devices:[{id:'desk',name:'Arbeitsplatz',entities:[...roster.slice(0,dense?130:40).map(row=>row.entity),roster[0].entity]}]}}:{zones:[{anchor,name:'Arbeitsbereich',state:'off'}]};
    if(req.type.endsWith('/brain_topology'))return {rules:[]};
    if(req.type.endsWith('/inspect'))return {};
    throw Error('unexpected '+req.type);
   }};el.openView('brain',{anchor});
  });
  const panel=host.locator('.brain-panel'),inventory=panel.locator('[data-brain-device-inventory]'),row=id=>inventory.locator(`[data-brain-device-entity="${id}"]`);
  async function enterDevice(){
   await panel.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
   await panel.getByRole('button',{name:'Geräte im Brain auswählen'}).click();
   await panel.locator('[data-brain-search-device="desk"] summary').click();await panel.getByRole('button',{name:'Gerät im Brain öffnen'}).click();
   await panel.getByRole('heading',{name:'Gerätekarte: Arbeitsplatz'}).waitFor();
  }
  await enterDevice();
  await inventory.getByText('Geräteentitäten im bestätigten Umfang · 40').waitFor();
  await inventory.getByText('32 in der Karte · 8 weitere im Namensindex.').waitFor();
  assert.equal(await inventory.locator('[data-brain-device-entity]').count(),16);
  const initial=await page.evaluate(()=>ops.length);
  const first=row('light.fixture_000').getByRole('button',{name:'Karteneintrag fokussieren: Fixture 000'});
  await first.press('Enter');
  assert.equal(await page.evaluate(()=>ops.length),initial);
  await inventory.getByRole('button',{name:'Weitere Geräteentitäten'}).press('Enter');
  await inventory.getByText('17–32 von 40').waitFor();
  await inventory.getByRole('button',{name:'Weitere Geräteentitäten'}).press('Enter');
  await inventory.getByText('33–40 von 40').waitFor();
  assert.equal(await row('sensor.fixture_039').locator('.brain-inventory-value').textContent(),'39 °C');
  assert.equal(await row('sensor.fixture_039').getByRole('button').count(),0);
  assert.equal(await row('sensor.foreign').count(),0);
  assert.equal(await inventory.locator('[data-brain-device-entity]').count(),8);
  assert.equal(await page.evaluate(()=>ops.length),initial);
  const bounds=await inventory.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+.5&&[...el.querySelectorAll('li')].every(row=>row.scrollWidth<=row.clientWidth+1);});assert(bounds);
  await inventory.getByRole('button',{name:'Vorige Geräteentitäten'}).press('Enter');
  await inventory.getByText('17–32 von 40').waitFor();
  await inventory.getByRole('button',{name:'Vorige Geräteentitäten'}).press('Enter');
  await inventory.getByText('1–16 von 40').waitFor();
  await first.evaluate(el=>{window.staleDeviceRoster=el;});
  await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Arbeitsbereich',exact:true}).click();
  await panel.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
  await page.evaluate(()=>window.staleDeviceRoster.click());
  assert.equal(await inventory.count(),0);
  await page.evaluate(()=>{window.dense=true;document.querySelector('ps-zone-action').openView('brain',{anchor:'binary_sensor.office'});});
  await enterDevice();
  await inventory.getByText('Geräteentitäten im bestätigten Umfang · 128').waitFor();
  await inventory.getByText('Begrenzter Geräteumfang: 128 von 130 gelieferten Zuordnungen angezeigt.',{exact:false}).waitFor();
  const denseInitial=await page.evaluate(()=>ops.length);
  for(let i=0;i<7;i++)await inventory.getByRole('button',{name:'Weitere Geräteentitäten'}).press('Enter');
  await inventory.getByText('113–128 von 128').waitFor();
  assert.equal(await row('sensor.fixture_127').count(),1);assert.equal(await row('sensor.fixture_129').count(),0);
  assert.equal(await page.evaluate(()=>ops.length),denseInitial);
  assert.equal(await page.evaluate(()=>ops.filter(row=>!['workspace','brain_topology','inspect'].includes(row.type.split('/').pop())).length),0);
  console.log(`${packaged?'App':'Native'} ${width}: exact 40 roster, 32 map + 8 passive, 128/130 limit disclosed, local 16-page navigation and stale focus no reads/commands`);await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
