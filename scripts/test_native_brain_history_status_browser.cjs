'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:700}});
   const assets={'native_brain.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
   await page.route('http://pilot-history-fixture.test/**',r=>{
    const asset=assets[new URL(r.request().url()).pathname.slice(1)];
    return asset?r.fulfill({contentType:'application/javascript',
      path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action',asset)}):
      r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
   });
   await page.route(url=>url.hostname!=='pilot-history-fixture.test',r=>r.abort());
   await page.goto('http://pilot-history-fixture.test/');
   await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
   await page.locator('ps-zone-action').evaluate(async host=>{
    const row={entity:'sensor.temp',name:'Temperatur',unit:'°C'},readings=document.createElement('main');
    host.shadowRoot.append(readings);
    const chart=await import('/native_brain.js');
    window.test={pending:[],calls:0,live(value,entity=row.entity){
      host.ha.states[row.entity]={entity_id:entity,state:value,attributes:{unit_of_measurement:'°C'},last_updated:new Date().toISOString()};
      const current=readings.querySelector('[data-ps-sensor-reading]');
      current?.syncReading(host.ha.states);
      readings.querySelector('[data-ps-history-detail]')?.syncReading(host.ha.states);
    },reopen(){
      readings.replaceChildren();void host.showBrainSensorDetail('binary_sensor.demo',row,readings,chart,host.seq);
    }};
    host.ha={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},states:{},callWS:()=>new Promise(resolve=>{window.test.calls++;window.test.pending.push(resolve);})};
    host.call=async()=>({history_sources:[row]});
    host.offline=false;
    window.test.live('19');
    void host.showBrainSensorDetail('binary_sensor.demo',row,readings,chart,host.seq);
   });
   const current=page.locator('.brain-sensor-current');
   const history=page.getByRole('region',{name:'Aufgezeichneter Verlauf'});
   const select=history.getByRole('combobox',{name:'Zeitraum',exact:true});
   const status=history.getByRole('status');
   const complete=()=>page.evaluate(()=>{
    const now=Math.floor(Date.now()/1000),a={unit_of_measurement:'°C'};
    window.test.pending.shift()({'sensor.temp':[{s:'18.5',lu:now-3600,a},{s:'19',lu:now-1800,a}]});
   });
   await page.waitForFunction(()=>window.test.pending.length===1);await complete();
   await select.selectOption('6');
   await page.waitForFunction(()=>window.test.pending.length===1);await complete();
   await history.getByRole('img',{name:'Temperatur · Verlauf der letzten 6 Stunden'}).waitFor();
   await select.focus();await select.selectOption('24');
   await history.getByText('Aufzeichnungen der letzten 24 Stunden werden gelesen …').waitFor();
   await page.evaluate(()=>window.test.live('20'));
   await current.getByText('20 °C',{exact:true}).waitFor();
   await page.evaluate(()=>window.test.live('21'));
   await current.getByText('21 °C',{exact:true}).waitFor();
   assert.equal(await current.evaluate(el=>!!el.closest('[role="status"],[aria-live]')),false);
   assert.equal(await status.count(),1);
   assert.equal(await history.getByRole('img').count(),0);
   await page.waitForFunction(()=>window.test.pending.length===1);await complete();
   await history.getByRole('img',{name:'Temperatur · Verlauf der letzten 24 Stunden'}).waitFor();
   assert.equal(await status.textContent(),'Verlauf geladen.');
   assert.equal(await select.evaluate(el=>el.getRootNode().activeElement===el),true);
   await page.evaluate(()=>window.test.live('unavailable'));
   await select.selectOption('6');
   await page.waitForFunction(()=>window.test.pending.length===1);await complete();
   await history.getByRole('img',{name:'Temperatur · Verlauf der letzten 6 Stunden'}).waitFor();
   assert.equal(await status.textContent(),'Verlauf geladen.');
   assert.doesNotMatch(await current.textContent(),/21 °C/);
   console.log(width+': genuine history renderer still draws older fixture measurements when the current sensor is unavailable');
   console.log(width+': current readings stay readable, only requested history is a status, focus stays');
   const identityCalls=await page.evaluate(()=>window.test.calls);
   await page.evaluate(()=>window.test.live('21','sensor.foreign_temperature'));
   assert.equal(await current.locator('[data-ps-sensor-reading]').textContent(),'Nicht bestätigt');
   assert.equal(await current.locator('time').isVisible(),false);
   assert.equal(await history.getByRole('img').count(),0);
   assert.equal(await select.isDisabled(),true);
   assert.match(await status.textContent(),/nicht mehr bestätigt/);
   await page.evaluate(()=>{window.test.live('21');document.querySelector('ps-zone-action').shadowRoot.querySelector('select[aria-label="Zeitraum"]').dispatchEvent(new Event('change'));});
   assert.equal(await current.locator('[data-ps-sensor-reading]').textContent(),'21 °C');
   assert.equal(await history.getByRole('img').count(),0);
   assert.equal(await page.evaluate(()=>window.test.calls),identityCalls);
   await page.evaluate(()=>window.test.reopen());await page.waitForFunction(()=>window.test.pending.length===1);
   await page.evaluate(()=>window.test.live('21','sensor.foreign_temperature'));
   await complete();await page.waitForTimeout(100);
   assert.equal(await history.getByRole('img').count(),0);assert.equal(await select.isDisabled(),true);
   await page.evaluate(()=>window.test.live('21'));assert.equal(await history.getByRole('img').count(),0);
   assert.equal(await page.evaluate(()=>window.test.calls),identityCalls+1,'stale pending detail cannot reread after exact state restoration');
   await page.evaluate(()=>window.test.reopen());await page.waitForFunction(()=>window.test.pending.length===1);await complete();
   await history.getByRole('img',{name:'Temperatur · Verlauf der letzten 24 Stunden'}).waitFor();
   assert.equal(await page.evaluate(()=>window.test.calls),identityCalls+2);
   console.log(width+': foreign current sensor identity withdraws deep history and held response; exact state restoration needs deliberate fresh detail');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
