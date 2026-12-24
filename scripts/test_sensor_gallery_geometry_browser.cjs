'use strict';
// Actual Native/App gallery from a synthetic exact zone scope. No household.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,393,1280,1920]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'};
  const origin='https://sensor-gallery.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/pilotsuite-zone');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const anchor='binary_sensor.office';window.fixtureCalls=[];window.size=1;
   const rows=Array.from({length:8},(_,i)=>({entity:'sensor.fixture_'+i,name:i%2?'SehrLangerUntrennbarerSensorNameZusatzFuerMesswert'+i:'Temperatur '+i,
     unit:i%2?'abcdefghijklmno':'°C',state:i%2?'123456789012345':'21.5'}));
   const states=Object.fromEntries(rows.map(row=>[row.entity,{entity_id:row.entity,state:row.state,attributes:{unit_of_measurement:row.unit}}]));
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},states,callWS:async req=>{
    fixtureCalls.push(req);
    if(req.type.endsWith('/workspace')){
     if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
     if(req.include_history_sources)return {history_sources:rows.slice(0,size),subrooms:[]};
     return {zone:'Testzone',presence:'off',sensors:{items:rows.slice(0,size),truncated:false},members:[],subrooms:[]};
    }
    if(req.type==='history/history_during_period'){
     const at=Date.parse(req.start_time)/1000+60,response={};
     for(const id of req.entity_ids){const entry=rows.find(row=>row.entity===id);if(!entry)throw Error('foreign entity');response[id]=[{s:'0',lu:at,a:{unit_of_measurement:entry.unit}},{s:'unknown',lu:at+10,a:{unit_of_measurement:entry.unit}},{s:entry.state,lu:at+30,a:{unit_of_measurement:entry.unit}}];}return response;
    }return {};
   }};
  });
  for(const size of [1,2,6,8]){
   await host.evaluate((el,size)=>{window.size=size;window.fixtureCalls=[];el.openView('zones',{anchor:'binary_sensor.office'});},size);
   const list=host.locator('.ps-workspace-sensors');await list.waitFor();
   for(let i=0;i<size;i++){const chart=list.locator(`[data-ps-sensor-compact="sensor.fixture_${i}"]`);await chart.scrollIntoViewIfNeeded();await chart.locator('svg').waitFor();}
   const geo=await list.evaluate(el=>{
    const grid=el.querySelector('dl'),cards=[...grid.children].filter(row=>!row.hidden),box=node=>node.getBoundingClientRect();
    const rows=cards.map(row=>{const r=box(row),name=box(row.querySelector('dt')),value=box(row.querySelector('dd')),svg=box(row.querySelector('svg'));return {x:r.x,y:r.y,w:r.width,h:r.height,nameWidth:name.width,valueWidth:value.width,fit:row.scrollWidth<=row.clientWidth+2&&svg.left>=r.left&&svg.right<=r.right&&name.right<=value.left+.5&&value.right<=r.right+.5,plotW:svg.width,plotH:svg.height};});
    return {rows,grid:box(grid).width,overflow:el.scrollWidth>el.clientWidth+2};
   });
   console.log(`${packaged?'App':'Native'} ${width} ${size}: ${JSON.stringify(geo)}`);
   assert.equal(geo.rows.length,size);assert(!geo.overflow);assert(geo.rows.every(row=>row.fit&&row.nameWidth>=32&&row.plotW>=100&&row.plotH>0&&row.w<=306));
   for(let i=1;i<geo.rows.length;i++){const a=geo.rows[i-1],b=geo.rows[i];if(Math.abs(a.y-b.y)<2)assert(b.x-a.x-a.w<=12,'sparse inter-card gap');}
   const reads=await page.evaluate(()=>fixtureCalls.filter(req=>req.type==='history/history_during_period').flatMap(req=>req.entity_ids));assert.equal(reads.length,size);assert.equal(new Set(reads).size,size);
  }
  await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
