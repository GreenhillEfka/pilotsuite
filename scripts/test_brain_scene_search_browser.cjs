'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets=app?{'brain-v7.js':'brain-v7.js','brain-scene-v5.js':'brain-scene-v5.js'}:{'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  await page.route('http://scene-search.fixture/**',route=>{
   const file=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return file?route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='scene-search.fixture',route=>route.abort());
  await page.goto('http://scene-search.fixture/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
  await page.locator('ps-zone-action').evaluate(host=>{
   const a='binary_sensor.office',b='binary_sensor.bath',id='scene.fixture_scene';
   const original={entity:id,name:'Abendstimmung',revision:'a'.repeat(64),targets:1};
   window.calls=[];window.hold=false;window.release=null;window.denied=false;
   const hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},panelContract:{legacy:false},entities:{},states:{},callWS:async req=>{
    calls.push(req);
    if(req.type.endsWith('/workspace')){
     if(!req.anchor)return {zones:[{anchor:a,name:'Arbeitszimmer',search_scenes:[original]},{anchor:b,name:'Bad',search_scenes:[original]}]};
     const data={zone:req.anchor===a?'Arbeitszimmer':'Bad',presence:'off',members:[],sensors:{items:[]},scenes:req.anchor===a&&!window.denied?[original]:req.anchor===b?[original,{...original,from_dashboard:true,view:'bath',revision:'b'.repeat(64)}]:[]};
     if(window.hold)return new Promise(resolve=>window.release=()=>resolve(data));return data;
    }throw Error('unexpected fixture operation '+req.type);
   }};
   host.hass=hass;window.revoke=()=>{window.denied=true;host.hass={...hass,entities:{changed:Math.random()}};};host.openView('brain');
  });
  page.setDefaultTimeout(7500);
  const search=page.locator('.brain-zone-search'),input=search.getByRole('searchbox'),results=search.locator('.brain-search-results button'),card=page.getByRole('region',{name:'Ausgewählte Szene',exact:true});
  await input.waitFor();const before=await page.evaluate(()=>calls.length);await input.fill('Abendstimmung');
  assert.equal(await results.count(),2);assert.equal(await card.isVisible(),false);assert.equal(await page.evaluate(()=>calls.length),before);
  await results.filter({hasText:'Arbeitszimmer'}).click();await card.getByRole('heading',{name:'Abendstimmung',exact:true}).waitFor();
  await card.getByRole('button',{name:'Szenenvorschau öffnen: Abendstimmung',exact:true}).waitFor();
  assert.equal(await card.getByRole('heading',{name:'Szene in Arbeitszimmer',exact:true}).evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(await page.evaluate(()=>calls.length),before+1);assert.equal(await card.locator('details[open]').count(),0);
  assert.equal(await page.locator('[data-brain-search-hit]').count(),0,'no fictional scene neuron');
  await card.getByRole('button',{name:'Zurück zur Zonenkarte',exact:true}).click();await card.waitFor({state:'hidden'});assert.equal(await search.getByText('Abendstimmung · bestätigte Szene der Zone geöffnet. Nicht gestartet.',{exact:true}).isVisible(),false);
  await input.fill('Abendstimmung');await results.filter({hasText:'Arbeitszimmer'}).click();await card.waitFor();
  await page.evaluate(()=>window.revoke());await card.waitFor({state:'hidden'});assert.equal(await card.locator('button').count(),0);assert.equal(await search.getByText('Abendstimmung · bestätigte Szene der Zone geöffnet. Nicht gestartet.',{exact:true}).isVisible(),false);
  await page.getByRole('heading',{name:'Zonenzuordnung nicht mehr bestätigt',exact:true}).waitFor();
  const revokedCount=await page.evaluate(()=>calls.length);await input.fill('Abendstimmung');assert.equal(await page.evaluate(()=>calls.length),revokedCount);assert.equal(await results.filter({hasText:'Arbeitszimmer'}).count(),1);
  await results.filter({hasText:'Arbeitszimmer'}).click();await search.getByText('Zuordnung nicht mehr bestätigt. Kein Punkt ausgewählt.',{exact:true}).waitFor();assert.equal(await card.isVisible(),false);assert.equal(await card.locator('button').count(),0);assert.equal(await page.evaluate(()=>calls.length),revokedCount+1);assert.equal(await page.evaluate(()=>calls.at(-1).anchor),'binary_sensor.office');
  await input.fill('Abendstimmung');assert.equal(await results.filter({hasText:'Arbeitszimmer'}).count(),0);await results.filter({hasText:'Bad'}).click();await search.getByText('Zuordnung nicht mehr bestätigt. Kein Punkt ausgewählt.',{exact:true}).waitFor();assert.equal(await card.isVisible(),false);
  await page.evaluate(()=>{window.denied=false;});const reopenCount=await page.evaluate(()=>calls.length);await page.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'3D-Brain',exact:true}).click();await page.getByRole('heading',{name:'Karte aller Habituszonen',exact:true}).waitFor();assert.equal(await page.evaluate(()=>calls.length),reopenCount+1);assert.equal(await page.evaluate(()=>calls.at(-1).anchor??null),null);
  await input.fill('Abendstimmung');await page.evaluate(()=>{window.hold=true;});await results.filter({hasText:'Arbeitszimmer'}).click();await page.waitForFunction(()=>!!window.release);
  await page.evaluate(()=>{window.revoke();window.release();window.release=null;});
  await page.waitForTimeout(100);assert.equal(await card.isVisible(),false);assert.equal(await card.locator('button').count(),0);
  assert(await page.evaluate(()=>calls.every(row=>row.type.endsWith('/workspace'))));assert.equal(browser.contexts().length,1);
  await page.close();console.log(`${app?'App packaged':'Native'} ${width}: exact original scene card passive, ambiguous duplicate/late/revoke denied, no scene operations`);
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
