'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:720}});
   page.setDefaultTimeout(5000);
   const source=name=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
   await page.route('http://timeline-fixture.test/**',r=>new URL(r.request().url()).pathname==='/zone-activity-v2.js'?
    r.fulfill({contentType:'application/javascript',path:source('zone_activity_panel.js')}):
    r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
   await page.route(url=>url.hostname!=='timeline-fixture.test',r=>r.abort());
   await page.goto('http://timeline-fixture.test/');
   await page.addScriptTag({path:source('zone.js')});
   await page.locator('ps-zone-action').evaluate(host=>{
    host.ha={user:{id:'fixture',is_admin:true},config:{time_zone:'Europe/Berlin'}};
    host.anchor='binary_sensor.demo';host.offline=false;
    window.reads=[];
    host.call=(operation,args)=>new Promise(resolve=>window.reads.push({operation,args,resolve}));
    host.mountNativeZoneActivity(host.anchor,{},host.seq);
   });
   const summary=page.getByText('Ereigniszeitleiste und Schaltaktionen',{exact:true});
   const readCount=()=>page.evaluate(()=>window.reads.length);
   assert.equal(await readCount(),0);
   await summary.press('Enter');
   assert.equal(await summary.evaluate(el=>el.getRootNode().activeElement===el),true);
   await page.waitForFunction(()=>window.reads.length===1);
   await summary.evaluate(el=>{const d=el.parentElement;d.open=false;d.open=true;});
   await page.waitForFunction(()=>window.reads.length===2);
   await page.evaluate(()=>{
    const at=new Date().toISOString();
    window.reads[0].resolve({zone:'binary_sensor.demo',timeline:[{at,label:'Altes Ergebnis',kind:'Zustand'}]});
    window.reads[1].resolve({zone:'binary_sensor.demo',timeline:[{at,label:'Neues Ergebnis',kind:'Zustand'}]});
   });
   await page.getByRole('listitem').filter({hasText:'Neues Ergebnis'}).waitFor();
   assert.equal(await page.getByRole('listitem').filter({hasText:'Altes Ergebnis'}).count(),0);
   assert.deepEqual(await page.evaluate(()=>window.reads.map(r=>[r.operation,r.args])),
    Array(2).fill(['zone_activity',{anchor:'binary_sensor.demo'}]));
   await summary.press('Enter');
   assert.equal(await summary.evaluate(el=>el.getRootNode().activeElement===el),true);
   await page.getByRole('listitem').filter({hasText:'Neues Ergebnis'}).waitFor({state:'detached'});
   assert.equal(await readCount(),2);
   await page.close();
   console.log(width+': only the reopened timeline read is rendered, no follow-up on close');
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
