'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320])for(const app of [false,true]){
   const page=await browser.newPage({viewport:{width,height:720}});
   page.setDefaultTimeout(5000);
   const source=name=>app?path.resolve(__dirname,'../pilotsuite/pilotsuite/web/app-panel',name==='zone.js'?'zone-v27.js':'zone-activity-v2.js'):
    path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
   await page.route('http://timeline-fixture.test/**',r=>new URL(r.request().url()).pathname==='/zone-activity-v2.js'?
    r.fulfill({contentType:'application/javascript',path:source('zone_activity_panel.js')}):
    r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
   await page.route(url=>url.hostname!=='timeline-fixture.test',r=>r.abort());
   await page.goto('http://timeline-fixture.test/');
   await page.addScriptTag({path:source('zone.js')});
   await page.locator('ps-zone-action').evaluate((host,app)=>{
    if(app)host.dataset.pilotAppShell='true';
    host.ha={user:{id:'fixture',is_admin:true},config:{time_zone:'Europe/Berlin'},connection:Object.assign(new EventTarget(),{connected:true})};
    host.anchor='binary_sensor.demo';host.offline=false;
    window.reads=[];
    host.call=(operation,args)=>new Promise(resolve=>window.reads.push({operation,args,resolve}));
    host.mountNativeZoneActivity(host.anchor,{timeline_run_preview:true},host.seq);
   },app);
   const summary=page.getByText('Ereigniszeitleiste und Schaltaktionen',{exact:true});
   const readCount=()=>page.evaluate(()=>window.reads.length);
   await page.waitForFunction(()=>window.reads.length===1);
   assert.equal(await summary.evaluate(el=>el.parentElement.open),true);
   assert.deepEqual(await page.evaluate(()=>window.reads.map(r=>[r.operation,r.args])),[['zone_activity',{anchor:'binary_sensor.demo'}]]);
   await summary.evaluate(el=>{const d=el.parentElement;d.open=false;d.open=true;});
   await page.waitForFunction(()=>window.reads.length===2);
   await page.evaluate(()=>{
    const at='2026-01-01T10:00:00Z';
    const report={schema:'pilotsuite/habitus-observed-recorder/1',source:'ha_recorder',start:'2026-01-01T08:00:00Z',end:at,
      light_entities:3,series_with_known_gaps:1,presence_starts:2,light_ons:4,starts_with_near_light_on:1,near_light_ons:2,coverage_confirmed:false,origin:'unknown'};
    window.reads[0].resolve({zone:'binary_sensor.demo',timeline:[{at,label:'Altes Ergebnis',kind:'Zustand'}],habitus_observed:{...report,presence_starts:9}});
    window.reads[1].resolve({zone:'binary_sensor.demo',timeline:[{at,label:'Neues Ergebnis',kind:'Zustand'}],habitus_observed:report});
   });
   await page.getByRole('listitem').filter({hasText:'Neues Ergebnis'}).waitFor();
   assert.equal(await page.getByRole('listitem').filter({hasText:'Altes Ergebnis'}).count(),0);
   await page.getByRole('heading',{name:'Habitus · Historische Beobachtung'}).waitFor();
   await page.getByText('2 beobachtete Anwesenheitsbeginne · 4 beobachtete Licht-Einschaltungen.',{exact:true}).waitFor();
   assert.equal(await page.getByText('9 beobachtete Anwesenheitsbeginne',{exact:false}).count(),0);
   await page.getByText('Vollständigkeit und Ursprung nicht bestätigt.',{exact:false}).waitFor();
   await page.getByText('Quelle: Home Assistant Recorder',{exact:false}).waitFor();
   assert.deepEqual(await page.evaluate(()=>window.reads.map(r=>[r.operation,r.args])),
    [['zone_activity',{anchor:'binary_sensor.demo'}],['zone_activity',{anchor:'binary_sensor.demo',...(app?{}:{run_proofs:true})}]]);
   await summary.press('Enter');
   assert.equal(await summary.evaluate(el=>el.getRootNode().activeElement===el),true);
   await page.getByRole('listitem').filter({hasText:'Neues Ergebnis'}).waitFor({state:'detached'});
   assert.equal(await readCount(),2);
   assert.equal(await page.getByRole('heading',{name:'Habitus · Historische Beobachtung'}).count(),0);
   await summary.press('Enter');await page.waitForFunction(()=>window.reads.length===3);
   await page.evaluate(()=>window.reads[2].resolve({zone:'binary_sensor.demo',timeline:[],habitus_observed:{schema:'pilotsuite/habitus-observed-recorder/1',source:'ha_recorder',coverage_confirmed:true}}));
   await page.getByText('Letzte zwei Stunden · Aufgezeichnete Zustandswechsel',{exact:true}).waitFor();
   assert.equal(await page.getByRole('heading',{name:'Habitus · Historische Beobachtung'}).count(),0);
   assert.equal(await readCount(),3);
   await page.close();
   console.log(width+' '+(app?'App module':'native')+': one auto-load then deliberate '+(app?'plain':'proof-enabled')+' refresh; same scoped history renders observed-only Recorder aggregate; stale/invalid cleared, no follow-up on close');
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
