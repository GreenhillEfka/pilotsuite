'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:700}});
   await page.route('**/*',r=>r.abort());
   await page.setContent('<ps-zone-action></ps-zone-action>');
   await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
   await page.locator('ps-zone-action').evaluate(host=>{
    const row={entity:'sensor.temp',name:'Temperatur',unit:'°C'},readings=document.createElement('main');
    host.shadowRoot.append(readings);
    const chart={drawNativeSensorHistory(node,rows,_row,_start,_end,hours){
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('role','img');svg.setAttribute('aria-label',hours+' Stunden Historie');
      node.append(svg);
    }};
    window.test={pending:[],live(value){
      host.ha.states[row.entity]={state:value,attributes:{unit_of_measurement:'°C'},last_updated:new Date().toISOString()};
      const current=readings.querySelector('[data-ps-sensor-reading]');
      current?.syncReading(host.ha.states);
    }};
    host.ha={states:{},callWS:()=>new Promise(resolve=>window.test.pending.push(resolve))};
    host.call=async()=>({history_sources:[row]});
    host.offline=false;
    window.test.live('19');
    void host.showBrainSensorDetail('binary_sensor.demo',row,readings,chart,host.seq);
   });
   const current=page.locator('.brain-sensor-current');
   const history=page.getByRole('region',{name:'Aufgezeichneter Verlauf'});
   const select=history.getByRole('combobox',{name:'Zeitraum',exact:true});
   const status=history.getByRole('status');
   const complete=()=>page.evaluate(()=>window.test.pending.shift()({'sensor.temp':[]}));
   await page.waitForFunction(()=>window.test.pending.length===1);await complete();
   await select.selectOption('6');
   await page.waitForFunction(()=>window.test.pending.length===1);await complete();
   await history.getByRole('img',{name:'6 Stunden Historie'}).waitFor();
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
   await history.getByRole('img',{name:'24 Stunden Historie'}).waitFor();
   assert.equal(await status.textContent(),'Verlauf geladen.');
   assert.equal(await select.evaluate(el=>el.getRootNode().activeElement===el),true);
   console.log(width+': current readings stay readable, only requested history is a status, focus stays');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
