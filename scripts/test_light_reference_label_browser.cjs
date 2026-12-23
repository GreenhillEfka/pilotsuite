'use strict';
// Exact native and packaged App presentation: synthetic workspace/Recorder.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const dir=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const page=await browser.newPage({viewport:{width,height:900}}),origin='http://reference-label.fixture';
  await page.route(origin+'/**',route=>{
   const name=new URL(route.request().url()).pathname.split('/').pop();
   if(['brain-v7.js','brain-scene-v5.js'].includes(name))return route.fulfill({contentType:'text/javascript',path:path.join(dir,packaged?name:name==='brain-v7.js'?'native_brain.js':'shared_brain_scene.js')});
   return route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.origin!==origin,route=>route.abort());
  await page.goto(origin+'/');await page.addScriptTag({path:path.join(dir,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,packaged)=>{
   if(packaged)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.reference_zone';
   const name='Helligkeitsreferenz mit langem Namen am Arbeitstisch',coverage='Raumausleuchtung Referenz';
   const a={kind:'illuminance',entity:'sensor.lux',name,unit:'lx',value:0,state:'0'};
   const b={kind:'coverage',entity:'sensor.coverage',name:coverage,unit:'%',value:25,state:'25'};
   const readings=[a,b];
   const states=Object.fromEntries(readings.map(row=>[row.entity,{entity_id:row.entity,state:row.state,attributes:{unit_of_measurement:row.unit,device_class:row.kind}}]));
   window.ops=[];window.seen=0;window.mode='verified';
   const report=row=>({status:'observed',entity:row.entity,unit:row.unit,value:row.value});
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},states,
    ...(packaged?{panelContract:{legacy:false,mode:'native'}}:{}),callWS:async req=>{
     ops.push(req);
     if(req.type.endsWith('/workspace')){
      if(req.include_history_sources)return {history_sources:readings};
      const mode=window.mode;window.seen++;
      return {zone:'Referenzzone',presence:'off',readings,members:[],sensors:{items:[],truncated:false},subrooms:[],
       ...(mode==='absent'?{}:{light_observation:{basis:'workspace_reference_readings_only',
        illuminance:mode==='wrong'?{...report(a),entity:'sensor.foreign'}:report(a),
        coverage:mode==='wrong'?{...report(b),value:26}:report(b)}})};
     }
     if(req.type==='history/history_during_period'){
      const at=Date.parse(req.start_time)/1000+60;
      return Object.fromEntries(readings.filter(row=>req.entity_ids.includes(row.entity)).map(row=>[row.entity,[{s:row.state,lu:at,a:{unit_of_measurement:row.unit}}]]));
     }
     return {};
    }};
   window.openCase=mode=>{window.mode=mode;const previous=window.seen;el.openView('zones',{anchor});return previous;};
   window.openCase('verified');
  },packaged);
  const grid=host.locator('.metric-grid');
  await grid.scrollIntoViewIfNeeded();await grid.locator('.ps-inline-history-plot svg').first().waitFor();
  const labels=grid.locator('.ps-light-reference');
  assert.deepEqual(await labels.allTextContents(),['Referenz: Helligkeitsreferenz mit langem Namen am Arbeitstisch','Referenz: Raumausleuchtung Referenz · Messwert, kein Sollwert']);
  assert(await labels.evaluateAll(nodes=>nodes.every(el=>el.clientWidth>=el.scrollWidth)));
  for(const mode of ['wrong','absent']){
   const previous=await page.evaluate(mode=>window.openCase(mode),mode);
   await page.waitForFunction(count=>window.seen>count,previous);
   await grid.scrollIntoViewIfNeeded();await grid.locator('.ps-inline-history-plot svg').first().waitFor();
   assert.equal(await labels.count(),0,'unexpected or absent evidence must not produce a reference label');
  }
  assert.equal(await page.evaluate(()=>ops.filter(row=>row.type==='history/history_during_period').length),3);
  assert.equal(await page.evaluate(()=>ops.filter(row=>row.type==='call_service').length),0);
  await page.close();console.log((packaged?'App':'Native')+' '+width+': zero lux, exact label fit, missing and mismatched evidence omitted; normal chart stays, no extra recorder/write');
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
