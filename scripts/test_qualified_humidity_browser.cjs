'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===320});page.setDefaultTimeout(12000);
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':bundled?'brain-v7.js':'native_brain.js','brain-scene-v5.js':bundled?'brain-scene-v5.js':'shared_brain_scene.js','zone-activity-v2.js':bundled?'zone-activity-v2.js':'zone_activity_panel.js'};
  const origin='https://qualified-humidity.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/pilotsuite-zone');
  await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.demo_zone',id='sensor.fixture_humidity',name='Fixture Humidity';
   const connection=Object.assign(new EventTarget(),{connected:true}),base={entity:id,name,kind:'humidity',unit:'%'};
   const states={[anchor]:{entity_id:anchor,state:'on',attributes:{device_class:'presence'}},[id]:{entity_id:id,state:'57',last_updated:new Date().toISOString(),attributes:{device_class:'humidity',unit_of_measurement:'%'}}};
   const zones=[{anchor,name:'Laborbüro',state:'on',climate_summary:[{entity:id,kind:'humidity',unit:'%'}]}];
   window.ops=[];window.historyEnd=null;window.panel=el;
   const callWS=async req=>{
    ops.push(req);
    if(req.type.endsWith('/workspace')){
     if(!req.anchor)return {zones};assertZone(req.anchor);
     if(req.include_history_sources)return {history_sources:[{entity:id,unit:'%'}]};
     const raw=el.ha.states[id].state,n=Number(raw),qualified=raw!=='unknown'&&raw!=='unavailable'&&Number.isFinite(n)&&n>=0&&n<=100;
     return {zone:'Laborbüro',presence:'on',readings:qualified?[{...base,value:n}]:[],readings_origin:'existing_zone_summary',sensors:{items:[{entity:id,name,unit:'%',state:raw}],truncated:false},members:[]};
    }
    if(req.type==='history/history_during_period'){
     if(req.entity_ids.length!==1||req.entity_ids[0]!==id)throw Error('wrong history scope');
     const t=Math.floor(Date.parse(req.start_time)/1000)+120;window.historyEnd=new Date(t*1000).toISOString();
     return {[id]:[{lu:t-60,s:'-1',a:{unit_of_measurement:'%'}},{lu:t,s:'101',a:{unit_of_measurement:'%'}}]};
    }
    if(req.type.endsWith('/zone_activity'))return {zone:req.anchor,timeline:[],actions:[]};
    if(req.type.endsWith('/zone_buttons'))return {actions:[]};
    if(req.type.endsWith('/end_status'))return {available:false};
    throw Error('unexpected '+req.type);
   };
   function assertZone(v){if(v!==anchor)throw Error('wrong zone');}
   el.hass={connection,user:{id:'fixture',is_admin:false},config:{time_zone:'UTC'},states,entities:{},...(app?{panelContract:{legacy:false,mode:'native'}}:{}),callWS};
   window.humidity=(raw,stamp=null)=>{const sample={entity_id:id,state:String(raw),last_updated:stamp??new Date().toISOString(),attributes:{device_class:'humidity',unit_of_measurement:'%'}};el.hass={...el.ha,states:{...el.ha.states,[id]:sample}};};
   el.openView('zones');
  },bundled);
  const zone=host.getByRole('button',{name:/^Laborbüro(?:\s|$)/}).first(),overviewValue=host.locator('.ps-zone-climate-item [data-ps-sensor-reading="sensor.fixture_humidity"]'),overviewItem=overviewValue.locator('..');
  await overviewValue.filter({hasText:/^57 %$/}).waitFor();await zone.waitFor();const overviewReads=await page.evaluate(()=>ops.length);
  for(const [raw,text,known] of [['-1','Nicht bestätigt',false],['0','0 %',true],['101','Nicht bestätigt',false],['100','100 %',true],['999','Nicht bestätigt',false],['unknown','Nicht bestätigt',false],['57','57 %',true]]){
   await page.evaluate(raw=>humidity(raw),raw);assert.equal(await overviewValue.textContent(),text,'overview '+raw);assert.equal(await overviewItem.isVisible(),known,'overview visibility '+raw);assert.equal(await page.evaluate(()=>ops.length),overviewReads);
  }
  await zone.click();await host.getByRole('heading',{name:'Laborbüro',exact:true}).waitFor();
  const card=host.locator('.metric-grid [data-ps-metric-kind="humidity"]'),metric=card.locator('[data-ps-sensor-reading="sensor.fixture_humidity"]');await metric.waitFor();assert.equal(await metric.textContent(),'57 %');
  await card.scrollIntoViewIfNeeded();const endpoint=card.locator('[data-ps-history-end-point]');await endpoint.waitFor({timeout:30000});assert.equal(await endpoint.getAttribute('data-value'),'101');
  const before=await page.evaluate(()=>ops.length),stamp=await page.evaluate(()=>historyEnd);assert(stamp);
  for(const [raw,text] of [['-1','Nicht bestätigt'],['0','0 %'],['101','Nicht bestätigt'],['100','100 %'],['999','Nicht bestätigt'],['unknown','Nicht bestätigt'],['57','57 %']]){
   await page.evaluate(({raw,stamp})=>humidity(raw,raw==='101'?stamp:null),{raw,stamp});
   assert.equal(await metric.textContent(),text,'selected '+raw);assert(await metric.isVisible(),'qualified current badge hidden for '+raw);
   assert.equal(await endpoint.getAttribute('data-value'),'101','literal raw history remains unchanged');assert.equal(await page.evaluate(()=>ops.length),before);
  }
  // The actual duplicate-current timestamp case is explicitly 101; a fresh
  // read while outside the range removes only qualified summary, not raw card.
  await page.evaluate(()=>humidity('999'));assert.equal(await metric.textContent(),'Nicht bestätigt');
  await host.getByRole('button',{name:'Alle Zonen',exact:true}).click();await zone.waitFor();assert.equal(await overviewItem.isVisible(),false);
  await zone.click();await host.getByRole('heading',{name:'Laborbüro',exact:true}).waitFor();assert.equal(await card.count(),0);
  const raw=host.locator('.ps-workspace-sensors [data-ps-sensor-reading="sensor.fixture_humidity"]');await raw.waitFor();assert.equal(await raw.textContent(),'999 %');
  await raw.scrollIntoViewIfNeeded();const rawEnd=host.locator('.ps-workspace-sensors [data-ps-history-end-point]');await rawEnd.waitFor({timeout:30000});assert.equal(await rawEnd.getAttribute('data-value'),'101');
  const afterRaw=await page.evaluate(()=>ops.length);await page.evaluate(()=>humidity('-1'));assert.equal(await raw.textContent(),'-1 %');assert.equal(await page.evaluate(()=>ops.length),afterRaw);
  assert(await page.evaluate(()=>ops.every(r=>['pilotsuite_single_action/workspace','pilotsuite_single_action/zone_activity','pilotsuite_single_action/zone_buttons','pilotsuite_single_action/end_status','history/history_during_period'].includes(r.type))));
  console.log('PASS qualified relative humidity',bundled?'App packed':'Native',width,'0/100 valid; -1/101/999 unknown qualified only, live/history exact duplicate does not hide neutral, raw current/recorded endpoint retained, no added live read/action');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
