'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets=app?{'brain-v7.js':'brain-v7.js','brain-scene-v5.js':'brain-scene-v5.js','afterrun-review-v1.js':'afterrun-review-v1.js'}:{'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js','afterrun-review-v1.js':'afterrun_review_view.js'};
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});page.setDefaultTimeout(7500);
  await page.route('http://helper-search.fixture/**',route=>{
   const file=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return file?route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='helper-search.fixture',route=>route.abort());
  await page.goto('http://helper-search.fixture/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
  await page.locator('ps-zone-action').evaluate((host,app)=>{
   if(app)host.dataset.pilotAppShell='true';
   const a='binary_sensor.office',b='binary_sensor.bath',h='input_number.minutes',lux='input_number.lux',p='input_number.percent',sensor='sensor.lux';
   const ar='automation.timer',lr='automation.lux',pr='automation.percent',dup='automation.other_timer',path='action/0/choose/0/sequence/0';
   const revision={config_revision:'a'.repeat(64),binding_revision:'b'.repeat(64)};
   const params=[{entity:h,name:'Nachlaufzeit',kind:'afterrun_minutes',minutes:10,rule:ar,step_paths:[path]},
    {entity:lux,name:'Luxgrenze',kind:'lux_condition',rule:lr,lx:25,unit:'lx',condition_scope:'global',condition_index:0,condition_sensor:sensor,condition_bound:'below',...revision},
    {entity:p,name:'Ausleuchtungsziel',kind:'percent_trigger',rule:pr,percent:40,unit:'%',...revision}];
   const rules=[{entity:ar,name:'Nachlaufregel',sources:[{entity:a,kind:'state'}],targets:['timer.fixture'],steps:[{path,targets:['timer.fixture']}]},
    {entity:lr,name:'Luxregel',sources:[{entity:a,kind:'state'}],targets:['light.fixture'],steps:[{path:'action/0',targets:['light.fixture']}],conditions:[{scope:'global',items:[{kind:'numeric_state',entities:[sensor],below:lux}]}]},
    {entity:pr,name:'Zielregel',sources:[{entity:p,kind:'state'}],targets:['light.fixture'],steps:[{path:'action/0',targets:['light.fixture']}]}];
   window.calls=[];window.hold=false;window.release=null;window.denied=false;
   const hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},panelContract:{legacy:false},entities:{},states:{},callWS:async req=>{
    calls.push(req);
    if(req.type.endsWith('/workspace')){
     if(req.include_brain_search)return {brain_search:{partial:false,scopes:[{anchor:a,members:[{entity:h,name:'Nachlaufzeit'}],rules:[],devices:[]},{anchor:b,members:[{entity:h,name:'Nachlaufzeit'}],rules:[],devices:[]}]}};
     if(!req.anchor)return {zones:[{anchor:a,name:'Arbeitszimmer'},{anchor:b,name:'Bad'}]};
     const data={zone:req.anchor===a?'Arbeitszimmer':'Bad',presence:'off',members:[],sensors:{items:[]},scenes:[],rule_parameters:window.denied?[]:req.anchor===a?params:[params[0],{...params[0],rule:dup}]};
     if(window.hold)return new Promise(resolve=>window.release=()=>resolve(data));return data;
    }
    if(req.type.endsWith('/brain_topology'))return {rules:req.anchor===a?rules:[rules[0],{...rules[0],entity:dup,name:'Zweite Regel'}]};
    if(req.type.endsWith('/brain_runs'))return {runs:[],active_paths:[]};
    throw Error('unexpected fixture operation '+req.type);
   }};
   host.hass=hass;window.revoke=()=>{window.denied=true;host.hass={...hass,entities:{changed:Math.random()}};};host.openView('brain');
  },app);
  const search=page.locator('.brain-zone-search'),input=search.getByRole('searchbox'),results=search.locator('.brain-search-results button');
  await input.waitFor();await input.fill('Nachlaufzeit');await search.getByRole('button',{name:'Alle zugeordneten Zonen durchsuchen'}).click();await search.getByText('Zuordnungsindex gelesen. Treffer sind vorläufig.',{exact:true}).waitFor();
  assert.equal(await results.count(),2);assert.equal(await page.locator('[data-brain-search-hit]').count(),0);
  await results.filter({hasText:'Arbeitszimmer'}).click();await page.locator('[data-brain-key="helper:input_number.minutes"][data-brain-search-hit]').waitFor({state:'attached'});
  for(const [name,key] of [['Luxgrenze','helper:input_number.lux'],['Ausleuchtungsziel','input_number.percent']]){
   await input.fill(name);assert.equal(await results.count(),1);assert.match(await results.first().textContent(),/Original-Helfer/);await results.click();
   await page.locator('[data-brain-key="'+key+'"][data-brain-search-hit]').waitFor({state:'attached'});
  }
  await page.evaluate(()=>window.revoke());assert.equal(await page.locator('[data-brain-search-hit]').count(),0);
  assert.equal(await search.getByText('Ausleuchtungsziel · Original-Helfer in Zielregel markiert.',{exact:true}).isVisible(),false);
  await page.evaluate(()=>window.denied=false);
  await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht'}).click();
  await input.fill('Nachlaufzeit');await search.getByRole('button',{name:'Alle zugeordneten Zonen durchsuchen'}).click();await search.getByText('Zuordnungsindex gelesen. Treffer sind vorläufig.',{exact:true}).waitFor();await results.filter({hasText:'Bad'}).click();await search.getByText('Zuordnung nicht mehr bestätigt. Kein Punkt ausgewählt.',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-brain-search-hit]').count(),0);
  await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht'}).click();
  await input.fill('Nachlaufzeit');await page.evaluate(()=>window.hold=true);await results.filter({hasText:'Arbeitszimmer'}).click();await page.waitForFunction(()=>!!window.release);
  await page.evaluate(()=>{window.revoke();window.release();window.release=null;});await page.waitForTimeout(100);
  assert.equal(await page.locator('[data-brain-search-hit]').count(),0);await input.fill('Nachlaufzeit');assert.equal(await results.count(),0);
  assert(await page.evaluate(()=>calls.every(row=>['workspace','brain_topology','brain_runs'].includes(row.type.split('/').pop()))));
  await page.close();console.log(`${app?'App packaged':'Native'} ${width}: exact original Nachlauf/Lux/percent helper search, unlabelled current rule evidence, ambiguity/late revoke rejected, no inspect/control`);
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
