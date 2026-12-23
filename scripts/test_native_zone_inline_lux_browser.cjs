'use strict';
// Native custom element, isolated real WebKit; only synthetic read results.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const root=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
 const assets={'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
 try{
  for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:820}});
   await page.route('http://inline-lux.fixture/**',route=>{
    const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
    return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):
      route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
   });
   await page.route(url=>url.hostname!=='inline-lux.fixture',route=>route.abort());
   await page.goto('http://inline-lux.fixture/');
   await page.addScriptTag({path:path.join(root,'zone.js')});
   const host=page.locator('ps-zone-action');
   await host.evaluate(el=>{
    const anchor='binary_sensor.test_zone',lux='sensor.test_lux',temp='sensor.test_temperature',humid='sensor.test_humidity';
    const rows=[{entity:lux,name:'Lux Test',kind:'illuminance',unit:'lux',value:42},
      {entity:temp,name:'Temperatur Test',kind:'temperature',unit:'°C',value:20},
      {entity:humid,name:'Feuchte Test',kind:'humidity',unit:'%',value:55}];
    const allRows=[...rows,{entity:'sensor.test_window_lux',name:'Helligkeit am Fenster',kind:'illuminance',unit:'lux',value:184},
      {entity:'sensor.test_desk_temperature',name:'Temperatur am Schreibtisch',kind:'temperature',unit:'°C',value:21.5}];
    const states=Object.fromEntries(allRows.map(row=>[row.entity,{entity_id:row.entity,state:String(row.value),attributes:{device_class:row.kind,unit_of_measurement:row.unit}}]));
    states[anchor]={entity_id:anchor,state:'on',attributes:{}};
    window.fixtureCalls=[];
    el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},states,
      callWS:async req=>{
       fixtureCalls.push(req);
       if(req.type.endsWith('/workspace')){
        if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'on'}]};
        if(req.include_history_sources)return {history_sources:allRows};
        return {zone:'Testzone',presence:'on',readings:rows,sensors:{items:allRows.map(row=>({...row,state:String(row.value)}))},members:[]};
       }
       if(req.type==='history/history_during_period'){
        const at=Date.parse(req.start_time)/1000+60;
        return Object.fromEntries(allRows.map(row=>[row.entity,[{s:String(row.value-1),lu:at,a:{unit_of_measurement:row.unit}},{s:'unavailable',lu:at+2700,a:{unit_of_measurement:row.unit}},{s:String(row.value),lu:at+7200,a:{unit_of_measurement:row.unit}}]]));
       }
       throw Error('Fixture has no other operations');
      }};
    el.openView('zones',{anchor});
   });
   const chart=host.getByRole('button',{name:'Verlauf: Lux Test',exact:true});
   await chart.scrollIntoViewIfNeeded();await chart.locator('svg').waitFor();
   assert.equal(await host.locator('[data-ps-sensor-reading="sensor.test_lux"]').first().textContent(),'42 lux');
   assert.equal(await chart.locator('circle').count(),2);
   const calls=await page.evaluate(()=>fixtureCalls);
   const history=calls.filter(req=>req.type==='history/history_during_period');
   assert.equal(history.length,1);assert.deepEqual(history[0].entity_ids,['sensor.test_lux','sensor.test_temperature','sensor.test_humidity']);
   assert.equal(Date.parse(history[0].end_time)-Date.parse(history[0].start_time),21600000);
   assert.equal(calls.filter(req=>req.include_history_sources).length,2);
   assert(calls.every(req=>!req.type.includes('command')&&!['call_service','pilotsuite_single_action/preview','pilotsuite_single_action/confirm'].includes(req.type)));
   assert(await chart.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
   const dots=chart.locator('svg .brain-native-history-curve');
   assert.equal((await dots.getAttribute('d')).match(/M/g).length,2,'missing data must split the recorded curve');
   assert.equal(await chart.locator('svg text').count(),4,'axes contain value and time ticks');
   const badges=host.locator('.ps-zone-presence').filter({hasText:'Anwesend'});
   assert(await badges.count()>0);
   for(const badge of await badges.all()){
    const wrapping=await badge.evaluate(el=>{
     const text=[...el.childNodes].find(n=>n.nodeType===3);const range=new Range();
     range.selectNodeContents(text);return range.getClientRects().length;
    });
    assert.equal(wrapping,1,'Anwesend stays on one line');
   }
   const sensorPanel=host.locator('.ps-workspace-sensors');
   const summary=sensorPanel.locator('summary');
   if(!(await sensorPanel.evaluate(el=>el.open)))await summary.click();
   const gallery=sensorPanel.locator('dl'),tile=gallery.locator(':scope > div').first();
   await tile.scrollIntoViewIfNeeded();
   await tile.locator('.ps-sensor-compact-history svg').waitFor();
   const tileBox=await tile.boundingBox();
   assert(tileBox.width<=305&&tileBox.x+tileBox.width<=width,'gallery plot card is bounded at desktop and mobile');
   const nextBox=await gallery.locator(':scope > div').nth(1).boundingBox();
   assert(width===1280?Math.abs(nextBox.y-tileBox.y)<2:nextBox.y>tileBox.y,'cards form desktop columns and stack at 320px');
   if(process.env.PILOTSUITE_VISUAL_SCREENSHOTS){
    await sensorPanel.screenshot({path:path.join(process.env.PILOTSUITE_VISUAL_SCREENSHOTS,'sensor-cards-'+width+'.png')});
    await badges.first().screenshot({path:path.join(process.env.PILOTSUITE_VISUAL_SCREENSHOTS,'presence-'+width+'.png')});
   }
   console.log(width+': native zone exact lux chart (lux unit), one six-hour triple read, no write');await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
