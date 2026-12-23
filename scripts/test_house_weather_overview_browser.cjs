'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.route('http://house-weather.fixture/**',route=>route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='house-weather.fixture',route=>route.abort());
  await page.goto('http://house-weather.fixture/');await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.demo_zone',id='weather.exact',other='weather.foreign',
    connection=Object.assign(new EventTarget(),{connected:true}),basis='explicit_native_house_weather_reference';
   const states={[anchor]:{entity_id:anchor,state:'off'},[id]:{entity_id:id,state:'sunny',attributes:{temperature:987}},[other]:{entity_id:other,state:'fog'},'weather.mirror':{entity_id:'weather.mirror',state:'rainy'},
     'sensor.local_rain_gauge':{entity_id:'sensor.local_rain_gauge',state:'unavailable'}};
   window.ops=[];window.mode='good';
   el.hass={connection,user:{id:'fixture',is_admin:false},states,entities:{},...(app?{panelContract:{legacy:false,mode:'native'}}:{}),
    callWS:async req=>{
     ops.push(req);if(!req.type.endsWith('/workspace')||req.anchor)throw Error('unexpected query');
     return {zones:[{anchor,name:'Testzone',state:'off'}],...(mode==='old'?{}:{weather_observation:mode==='unknown'?
       {basis,status:'unknown'}:{basis,status:'observed',entity:id,condition:'sunny'}})};
    }};
   window.change=(state,attributes={})=>{el.hass={...el.ha,states:{...el.ha.states,[id]:{entity_id:id,state,attributes}}};};
   window.withdraw=()=>{el.hass={...el.ha,entities:{}};};
   window.openCase=mode=>{window.mode=mode;const previous=ops.length;el.openView('zones');return previous;};
   el.openView('zones');
  },bundled);
  const weather=host.locator('[data-ps-house-weather]');
  await weather.getByText('Sonnig',{exact:true}).waitFor();assert.equal(await weather.count(),1);
  await weather.getByText('Wetterreferenz · gemeldet:',{exact:true}).waitFor();
  assert(await weather.evaluate(el=>el.clientWidth>=el.scrollWidth));
  assert.doesNotMatch(await weather.textContent(),/987|Nebel/);
  const reads=await page.evaluate(()=>ops.length);
  await page.evaluate(()=>change('rainy',{forecast:[{condition:'sunny'}]}));await weather.getByText('Regen',{exact:true}).waitFor();
  assert.doesNotMatch(await weather.textContent(),/Sonnig|Nebel|rain_gauge|mirror/);
  await page.evaluate(()=>change('rainy',{restored:true}));await weather.getByText('Nicht verfügbar',{exact:true}).waitFor();
  await page.evaluate(()=>change('not-a-weather-state'));await weather.getByText('Nicht verfügbar',{exact:true}).waitFor();
  await page.evaluate(()=>change('sunny'));await weather.getByText('Sonnig',{exact:true}).waitFor();
  await page.evaluate(()=>withdraw());await weather.getByText('Nicht verfügbar',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>ops.length),reads);
  for(const mode of ['unknown','old']){
   const baseline=await page.evaluate(mode=>openCase(mode),mode);
   await page.waitForFunction(count=>ops.length>count,baseline);await host.getByRole('button',{name:/^Testzone/}).waitFor();
   if(mode==='unknown')await weather.getByText('Nicht verfügbar',{exact:true}).waitFor();else assert.equal(await weather.count(),0);
  }
  assert(await page.evaluate(()=>ops.every(req=>req.type.endsWith('/workspace')&&!req.anchor)));
  console.log((bundled?'App packed':'Native')+' '+width+': authorized observed weather, current update, restored/unknown/revoked/old fallback, no extra query');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
