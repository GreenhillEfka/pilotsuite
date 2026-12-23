'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280])for(const legacy of [false,true]){
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets=app?{'brain-v7.js':'brain-v7.js','brain-scene-v5.js':'brain-scene-v5.js'}:{'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  await page.route('http://registry-search.fixture/**',route=>{
   const file=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return file?route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='registry-search.fixture',route=>route.abort());
  await page.goto('http://registry-search.fixture/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
  await page.locator('ps-zone-action').evaluate((host,legacy)=>{
   const a='binary_sensor.office',b='binary_sensor.bath',sensor='sensor.temperature',device='dev-001';
   window.calls=[];window.hold=false;window.release=null;const connection=Object.assign(new EventTarget(),{connected:true});
   host.hass={connection,user:{id:'fixture',is_admin:false},panelContract:{legacy},states:{[sensor]:{entity_id:sensor,state:'20',attributes:{friendly_name:'Türtemperatur',device_class:'temperature'}},'sensor.foreign':{entity_id:'sensor.foreign',state:'21',attributes:{friendly_name:'Fremdwert'}}},callWS:async req=>{
    calls.push(req);
    if(req.type.endsWith('/workspace')){
     if(req.include_brain_search){if(legacy)throw Error('unsupported');const payload={brain_search:{partial:true,scopes:[{anchor:a,members:[{entity:sensor,name:'Türtemperatur'}],rules:[],devices:[{id:device,name:'Sensorgerät für die Obergeschoss-Verbindungstür mit Luftqualitätsmessung',entities:[sensor]}]},{anchor:b,members:[{entity:sensor,name:'Türtemperatur'}],rules:[],devices:[]}]}};
      if(window.hold)return new Promise(resolve=>window.release=()=>resolve(payload));return payload;}
     if(!req.anchor)return {zones:[{anchor:a,name:'Arbeitsbüro'},{anchor:b,name:'Bad'}]};
     if(req.anchor===a)return {zone:'Arbeitsbüro',presence:'off',members:[],sensors:{items:[{entity:sensor,name:'Türtemperatur',state:'20',unit:'°C'}]},device_scope:{devices:[{id:device,name:'Sensorgerät für die Obergeschoss-Verbindungstür mit Luftqualitätsmessung',entities:[sensor]}]}};
     return {zone:'Bad',presence:'off',members:[],sensors:{items:[]}};
    }if(req.type.endsWith('/brain_topology'))return {rules:[]};throw Error('unexpected command');
   }};host.openView('brain');
  },legacy);
  const search=page.locator('.brain-zone-search'),input=search.getByRole('searchbox'),button=search.getByRole('button',{name:'Alle zugeordneten Zonen durchsuchen'}),results=search.locator('.brain-search-results button');
  await input.waitFor();let before=await page.evaluate(()=>calls.length);
  await input.fill('Arbeitsbuero');assert.equal(await results.count(),1);assert.match(await results.first().textContent(),/Arbeitsbüro/);
  assert.equal(await page.evaluate(()=>calls.length),before);await input.fill('Temperatur');assert.equal(await results.count(),0);assert.equal(await page.evaluate(()=>calls.length),before);
  if(legacy){assert.equal(await button.isVisible(),false);await page.close();console.log(`${app?'App':'Native'} ${width} legacy: no new registry read`);continue;}
  // A deliberate delayed catalogue refresh must not strand keyboard focus on
  // the document when its existing result remains an exact result.
  await input.fill('Arbeitsbuero');
  await page.evaluate(()=>{window.hold=true;window.release=null;});
  await button.click();await page.waitForFunction(()=>typeof window.release==='function');
  await input.press('ArrowDown');
  const officeResult=results.getByText('Arbeitsbüro',{exact:true});
  assert.equal(await officeResult.evaluate(el=>el.closest('button')===el.getRootNode().activeElement),true);
  await page.evaluate(()=>{window.hold=false;window.release();});
  const indexReady=search.getByText('Zuordnungsindex teilweise verfügbar. Treffer können fehlen.',{exact:true});
  await indexReady.waitFor();
  assert.equal(await officeResult.evaluate(el=>el.closest('button')===el.getRootNode().activeElement),true,
    'an exact same ordered result keeps keyboard focus across catalogue repaint');
  assert.equal(await page.evaluate(()=>calls.length),before+1);
  before++;
  await input.fill('Temperatur');
  await button.click();await search.getByText('Zuordnungsindex teilweise verfügbar. Treffer können fehlen.',{exact:true}).waitFor();
  assert.equal(await results.count(),2);assert.equal(await page.evaluate(()=>calls.length),before+1);
  await input.fill('Tuertemperatur');assert.equal(await results.count(),2);assert.equal(await page.evaluate(()=>calls.length),before+1);
  assert.equal(await page.locator('[data-brain-search-hit]').count(),0,'shared spelling match never auto-selects');
  await input.fill('Fremdwert');assert.equal(await results.count(),0);
  await input.fill('Sensorgeraet');assert.equal(await results.count(),1);
  assert.match(await results.first().textContent(),/Obergeschoss-Verbindungstür.*Arbeitsbüro.*dev-001/);
  const targetBounds=await results.first().boundingBox();assert(targetBounds.x>=0&&targetBounds.x+targetBounds.width<=width&&targetBounds.height>=44);
  await input.press('ArrowDown');await page.keyboard.press('Enter');
  await page.locator('[data-brain-search-hit][data-brain-key="device:dev-001"]').waitFor({state:'attached'});
  assert.equal(await page.locator('.brain-figure').evaluate(el=>el.getRootNode().activeElement===el),true);

  assert.equal(await page.evaluate(()=>calls.length),before+2);
  await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht'}).click();await input.fill('Tuertemperatur');
  const bath=results.filter({hasText:'Bad'});
  assert.equal(await bath.count(),1);
  assert.equal(await results.filter({hasText:'Arbeitsbüro'}).count(),1);
  await input.press('ArrowDown');
  if(!await bath.evaluate(el=>el.getRootNode().activeElement===el))await page.keyboard.press('ArrowDown');
  assert.equal(await bath.evaluate(el=>el.getRootNode().activeElement===el),true);
  await page.keyboard.press('Enter');
  await search.getByText('Zuordnung nicht mehr bestätigt. Kein Punkt ausgewählt.',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-brain-search-hit]').count(),0);
  await input.fill('Temperatur');await page.evaluate(()=>window.hold=true);await button.click();await page.waitForFunction(()=>!!window.release);
  await page.evaluate(()=>{window.mockHidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.mockHidden});document.dispatchEvent(new Event('visibilitychange'));window.release();});
  await page.waitForTimeout(100);assert.equal(await results.count(),0);
  assert(await page.evaluate(()=>calls.every(row=>row.type.endsWith('/workspace')||row.type.endsWith('/brain_topology'))));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.close();console.log(`${app?'App':'Native'} ${width}: deliberate one registry read; shared identity separate, cross-zone revalidated, stale discarded`);
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
