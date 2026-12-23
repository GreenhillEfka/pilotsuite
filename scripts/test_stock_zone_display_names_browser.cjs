'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const web=path.resolve(__dirname,'../pilotsuite/pilotsuite/web');
 const assets=new Set(['stock-brain.js','stock-habitus-inventory.js','stock-brain-motion.js','stock-scene-preview.js','app-panel/brain-scene-v5.js','workspace.css']);
 try{for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://stock-zone-name.fixture/**',route=>{
   const name=new URL(route.request().url()).pathname.slice(1);
   return assets.has(name)?route.fulfill({contentType:name.endsWith('.css')?'text/css':'text/javascript',path:path.join(web,name)}):route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><link rel="stylesheet" href="/workspace.css"><div id="inventory"></div><main></main>'});
  });
  await page.goto('http://stock-zone-name.fixture/');
  await page.evaluate(async()=>{
   const ids=['binary_sensor.room','binary_sensor.other','binary_sensor.third'];
   const names=['Arbeitsbereich.\u00a0ZONENPRÄSENZ.\u00a0','Zonenpräsenz Archiv','Zonenpräsenz'];
   window.rawNames=names;window.calls=[];
   const states=Object.fromEntries(ids.map((entity_id,i)=>[entity_id,{entity_id,state:'on',attributes:{device_class:'occupancy',friendly_name:names[i]}}]));
   window.states=states;
   const tags=ids.map((_,i)=>'zone_'+i);
   const registry=ids.map((entity_id,i)=>({entity_id,labels:['habitus_zone',tags[i]],area_id:tags[i]}));
   const response={'config/entity_registry/list':registry,'config/label_registry/list':[{label_id:'habitus_zone'},...tags.map(label_id=>({label_id}))],
    'config/area_registry/list':tags.map(tag=>({area_id:tag,labels:[tag]}))};
   const facade={states,connection:{connected:true},async callWS(req){calls.push(req);if(!response[req.type])throw Error('unexpected');return response[req.type];}};
   const inventory=await import('/stock-habitus-inventory.js'),brain=await import('/stock-brain.js');
   inventory.mountStockHabitusInventory(document.querySelector('#inventory'),{facade});brain.mountStockBrain(document.querySelector('main'),{facade});
  });
  await page.getByRole('button',{name:'Bestand aus Home Assistant lesen'}).click();
  const inventory=page.locator('#inventory');await inventory.getByText('Arbeitsbereich · Anwesend',{exact:true}).waitFor();
  assert.equal(await inventory.getByText('Zonenpräsenz Archiv · Anwesend',{exact:true}).count(),1);
  assert.equal(await inventory.getByText('Zonenpräsenz · Anwesend',{exact:true}).count(),1);
  await page.getByRole('button',{name:'Habitus-Zonen aus Home Assistant lesen'}).click();
  const pin=page.locator('[data-brain-key="binary_sensor.room"]');await pin.waitFor();
  assert.equal(await pin.getAttribute('title'),'Arbeitsbereich');
  assert.equal(await page.locator('[data-brain-key="binary_sensor.other"]').getAttribute('title'),'Zonenpräsenz Archiv');
  assert.equal(await page.locator('[data-brain-key="binary_sensor.third"]').getAttribute('title'),'Zonenpräsenz');
  await page.locator('[data-stock-list-key="binary_sensor.room"]').click();
  await page.getByRole('heading',{name:'3D-Brain · Arbeitsbereich',exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>Object.values(states).map(row=>row.attributes.friendly_name)),await page.evaluate(()=>rawNames));
  assert(await page.evaluate(()=>calls.every(req=>['config/entity_registry/list','config/label_registry/list','config/area_registry/list'].includes(req.type))));
  console.log(width+': actual stock inventory/Brain exact clean zone labels, raw state unchanged and only read calls');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
