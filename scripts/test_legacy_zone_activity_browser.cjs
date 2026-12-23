'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=file=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',file);
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    for(const width of [1280,320]){
      const page=await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(7500);
      await page.route('http://r5-legacy-fixture.test/**',route=>{
        const file=new URL(route.request().url()).pathname;
        if(file==='/fixture')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset=utf-8><script src="/zone.js"></script>'});
        if(file==='/zone.js')return route.fulfill({contentType:'application/javascript; charset=utf-8',path:source('zone.js')});
        if(file==='/zone-activity-v2.js')return route.fulfill({contentType:'application/javascript; charset=utf-8',path:source('zone_activity_panel.js')});
        return route.abort();
      });
      await page.goto('http://r5-legacy-fixture.test/fixture');
      await page.evaluate(()=>{
        const panel=document.createElement('ps-zone-action'),anchor='binary_sensor.room';
        panel.start=()=>{};panel.anchor=anchor;
        const connection=Object.assign(new EventTarget(),{connected:true});
        window.calls=[];window.mode='good';window.pending=[];
        panel.ha={user:{id:'fixture'},connection,panelContract:{legacy:true},readLegacyZoneActivity(options){
          window.calls.push(options.anchor);
          return mode==='good'?{zone:anchor,timeline:[{at:'2026-01-01T01:00:00Z',label:'Tischlampe · Aus',kind:'Beobachtet'}],
            actions:[],gaps:1,truncated:false}:new Promise(resolve=>{window.pending.push({resolve,options});});
        }};
        panel.call=()=>{throw Error('Legacy UI must not call native WS');};
        document.body.append(panel);panel.mountNativeZoneActivity(anchor,{},panel.seq);
      });
      const disclosure=page.getByText('Beobachteter Zonenverlauf',{exact:true});
      assert.equal(await disclosure.evaluate(el=>el.parentElement.open),true);
      await page.waitForFunction(()=>window.calls.length===1);
      assert.deepEqual(await page.evaluate(()=>window.calls),['binary_sensor.room']);
      await page.getByText('Tischlampe · Aus',{exact:false}).waitFor();
      await page.getByText('Datenlücken erkannt.',{exact:false}).waitFor();
      assert.equal(await page.getByRole('heading',{name:'Letzte fünf Schaltaktionen'}).count(),0);
      assert.equal(await page.getByRole('button',{name:/Rückgängig/}).count(),0);
      await page.evaluate(()=>{window.mode='delayed';});
      await page.getByRole('button',{name:'Zonenverlauf aktualisieren'}).click();
      await disclosure.click();await disclosure.click();
      await page.waitForFunction(()=>window.pending.length===2);
      await page.evaluate(()=>{
        if(window.pending[0].options.isCurrent())throw Error('Stale request was current');
        window.pending[0].resolve({zone:'binary_sensor.room',timeline:[
          {at:'2026-01-01T01:00:00Z',label:'Veralteter Eintrag',kind:'Beobachtet'}],actions:[],gaps:0,truncated:false});
        window.pending[1].resolve({zone:'binary_sensor.room',timeline:[{at:'2026-01-01T01:00:00Z',label:'Neuer Eintrag',kind:'Beobachtet'}],actions:[],gaps:0,truncated:false});
      });
      await page.getByText('Neuer Eintrag',{exact:false}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.calls),Array(3).fill('binary_sensor.room'));
      await page.getByRole('button',{name:'Zonenverlauf aktualisieren'}).waitFor();
      assert.equal(await page.getByText('Veralteter Eintrag',{exact:false}).count(),0);
      await page.close();
      console.log(width+': one automatic read, deliberate refresh/reopen, observed-only timeline, visible gaps and stale discard');
    }
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
