'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const mismatches=[];
 try{for(const bundled of [false,true])for(const width of [320,1280])for(const unit of ['°C','°F']){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===320});page.setDefaultTimeout(12000);
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':bundled?'brain-v7.js':'native_brain.js','brain-scene-v5.js':bundled?'brain-scene-v5.js':'shared_brain_scene.js','zone-activity-v2.js':bundled?'zone-activity-v2.js':'zone_activity_panel.js'};
  const origin='https://qualified-temperature.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/pilotsuite-zone');
  await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,{app,unit})=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.demo_zone',id='sensor.fixture_temperature',name='Fixture Temperature';
   const connection=Object.assign(new EventTarget(),{connected:true}),base={entity:id,name,kind:'temperature',unit:unit};
   const states={[anchor]:{entity_id:anchor,state:'on',attributes:{device_class:'presence'}},[id]:{entity_id:id,state:'30',last_updated:new Date().toISOString(),attributes:{device_class:'temperature',unit_of_measurement:unit}}};
   const zones=[{anchor,name:'Laborbüro',state:'on'}];
   window.ops=[];window.historyEnd=null;window.historyRaw=unit==='°C'?'-300':'-500';window.panel=el;
   const callWS=async req=>{
    ops.push(req);
    if(req.type.endsWith('/workspace')){
     if(!req.anchor)return {zones};assertZone(req.anchor);
     if(req.include_history_sources)return {history_sources:[{entity:id,unit:unit}]};
     const raw=el.ha.states[id].state,n=Number(raw),qualified=raw!=='unknown'&&raw!=='unavailable'&&Number.isFinite(n)&&n>=(unit==='°C'?-273.15:-459.67);
     return {zone:'Laborbüro',presence:'on',readings:qualified?[{...base,value:n}]:[],readings_origin:'existing_zone_summary',sensors:{items:[{entity:id,name,unit:unit,state:raw}],truncated:false},members:[]};
    }
    if(req.type==='history/history_during_period'){
     if(req.entity_ids.length!==1||req.entity_ids[0]!==id)throw Error('wrong history scope');
     const t=Math.floor(Date.parse(req.start_time)/1000)+120;window.historyEnd=new Date(t*1000).toISOString();
     return {[id]:[{lu:t-60,s:'12',a:{unit_of_measurement:unit}},{lu:t,s:window.historyRaw,a:{unit_of_measurement:unit}}]};
    }
    if(req.type.endsWith('/zone_activity'))return {zone:req.anchor,timeline:[],actions:[]};
    if(req.type.endsWith('/zone_buttons'))return {actions:[]};
    if(req.type.endsWith('/end_status'))return {available:false};
    throw Error('unexpected '+req.type);
   };
   function assertZone(v){if(v!==anchor)throw Error('wrong zone');}
   el.hass={connection,user:{id:'fixture',is_admin:false},config:{time_zone:'UTC'},states,entities:{},...(app?{panelContract:{legacy:false,mode:'native'}}:{}),callWS};
   window.temperature=(raw,stamp=null)=>{const sample={entity_id:id,state:String(raw),last_updated:stamp??new Date().toISOString(),attributes:{device_class:'temperature',unit_of_measurement:unit}};el.hass={...el.ha,states:{...el.ha.states,[id]:sample}};};
   el.openView('zones');
  },{app:bundled,unit});
  const bad=unit==='°C'?'-300':'-500',boundary=unit==='°C'?'-273.15':'-459.67',fmt=raw=>new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(Number(raw))+' '+unit;
  const zone=host.getByRole('button',{name:/^Laborbüro(?:\s|$)/}).first();await zone.waitFor();
  const card=host.locator('.metric-grid [data-ps-metric-kind="temperature"]'),metric=card.locator('[data-ps-sensor-reading="sensor.fixture_temperature"]');
  for(const [raw,text,valid] of [[bad,'Nicht bestätigt',false],[boundary,fmt(boundary),true],['-20',fmt('-20'),true],['0',fmt('0'),true]]){
   await page.evaluate(raw=>{window.historyRaw=raw;temperature('30');},raw);
   await zone.click();await host.getByRole('heading',{name:'Laborbüro',exact:true}).waitFor();await metric.waitFor();assert.equal(await metric.textContent(),fmt('30'));
   await card.scrollIntoViewIfNeeded();const endpoint=card.locator('[data-ps-history-end-point]');await endpoint.waitFor({timeout:30000});assert.equal(await endpoint.getAttribute('data-value'),raw);
   const before=await page.evaluate(()=>ops.length),stamp=await page.evaluate(()=>historyEnd);assert(stamp);
   await page.evaluate(({raw,stamp})=>temperature(raw,stamp),{raw,stamp});
   const actualText=await metric.textContent();if(actualText!==text)mismatches.push(`${bundled?'App':'Native'} ${width} ${unit} ${raw}: qualified current expected=${text}, actual=${actualText}`);
   const shown=await metric.isVisible();if(shown===valid)mismatches.push(`${bundled?'App':'Native'} ${width} ${unit} ${raw}: expected current visible=${!valid}, actual=${shown}`);
   assert.equal(await endpoint.getAttribute('data-value'),raw,'literal raw endpoint unchanged');assert.equal(await page.evaluate(()=>ops.length),before);
   await page.evaluate(()=>temperature('30'));assert.equal(await metric.textContent(),fmt('30'));assert(await metric.isVisible(),'different current value must remain visible');assert.equal(await page.evaluate(()=>ops.length),before);
   await host.getByRole('button',{name:'Alle Zonen',exact:true}).click();await zone.waitFor();
  }
  await page.evaluate(bad=>{historyRaw=bad;temperature(bad);},bad);await zone.click();await host.getByRole('heading',{name:'Laborbüro',exact:true}).waitFor();assert.equal(await card.count(),0,'fresh invalid qualified reference withheld');
  const raw=host.locator('.ps-workspace-sensors [data-ps-sensor-reading="sensor.fixture_temperature"]');await raw.waitFor();assert.equal(await raw.textContent(),bad+' '+unit);
  await raw.scrollIntoViewIfNeeded();const rawEnd=host.locator('.ps-workspace-sensors [data-ps-history-end-point]');await rawEnd.waitFor({timeout:30000});assert.equal(await rawEnd.getAttribute('data-value'),bad);
  const afterRaw=await page.evaluate(()=>ops.length);await page.evaluate(()=>temperature('-1'));assert.equal(await raw.textContent(),'-1 '+unit);assert.equal(await page.evaluate(()=>ops.length),afterRaw);
  assert(await page.evaluate(()=>ops.every(r=>['pilotsuite_single_action/workspace','pilotsuite_single_action/zone_activity','pilotsuite_single_action/zone_buttons','pilotsuite_single_action/end_status','history/history_during_period'].includes(r.type))));
  console.log('qualified temperature',bundled?'App packed':'Native',width,unit,'raw endpoint and read bounds retained; visibility discrepancies',JSON.stringify(mismatches));await page.close();
 }}finally{await browser.close();}
 assert.deepEqual(mismatches,[],'invalid qualified live badge must stay visible; valid exact duplicate may hide');
})().catch(err=>{console.error(err);process.exitCode=1;});
