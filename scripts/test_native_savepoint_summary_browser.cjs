'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=fs.readFileSync(path.join(__dirname,'../custom_components/pilotsuite_single_action/native_savepoint_summary.js'),'utf8').replace('export function','function');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:700},locale:'en-US'});
   await page.route('**/*',r=>r.abort());
   await page.setContent('<main id="card"></main><a href="#apps">App-Verwaltung in Home Assistant öffnen</a>');
   await page.addScriptTag({content:source});
   await page.evaluate(()=>{
    const card=document.querySelector('#card');
    let teardown=mountSavepointSummary(card);
    window.test={calls:0,authorized:true,useSource:(timeZone='Europe/Berlin')=>{
      teardown();
      window.test.authorized=true;
      teardown=mountSavepointSummary(card,{timeZone,
        active:()=>window.test.authorized,
        onFocusLost:()=>document.querySelector('a').focus(),
        read:()=>{window.test.calls++;return new Promise(resolve=>window.test.resolve=resolve);}});
    },revoke:()=>{window.test.authorized=false;teardown.refreshScope();},remove:()=>teardown()};
   });
   const status=page.getByRole('status');
   await page.getByText('PilotSuite-App nicht verbunden.',{exact:false}).waitFor();
   assert.equal(await page.getByRole('button').count(),0);
   await page.evaluate(()=>window.test.useSource());
   const read=page.getByRole('button',{name:'Speicherpunkte anzeigen'});
   await page.keyboard.press('Tab');
   assert.equal(await read.evaluate(el=>document.activeElement===el),true);
   await page.keyboard.press('Enter');
   await page.getByText('Speicherpunkte werden gelesen …').waitFor();
   await page.keyboard.press('Enter');
   assert.equal(await page.evaluate(()=>window.test.calls),1);
   await page.evaluate(()=>window.test.resolve({status:'available',count:0,unreadable_count:0,latest_at:null}));
   await page.getByText('Keine lokalen PilotSuite-Speicherpunkte vorhanden.').waitFor();
   assert.equal(await read.evaluate(el=>document.activeElement===el),true);
   await page.keyboard.press('Tab');
   assert.equal(await page.getByRole('link').evaluate(el=>document.activeElement===el),true);
   await read.click();
   await page.evaluate(()=>window.test.resolve({status:'available',count:1,unreadable_count:1,latest_at:null}));
   await page.getByText('Mindestens ein Speicherpunkt ist nicht lesbar oder mit dieser Version nicht kompatibel.').waitFor();
   assert.equal(await page.getByRole('button').count(),1);
   await read.click();
   await page.evaluate(()=>{window.test.remove();window.test.resolve({status:'available',count:1,unreadable_count:0,latest_at:'2026-12-21T18:00:00Z'});});
   assert.equal(await status.count(),0);
   await page.evaluate(()=>window.test.useSource());
   await read.click();
   await page.evaluate(()=>window.test.resolve({status:'available',count:3,unreadable_count:0,latest_at:'2026-12-21T18:00:00Z'}));
   await page.getByText('3 lokale Speicherpunkte', {exact:false}).waitFor();
   await read.press('Enter');
   await page.getByText('Speicherpunkte werden gelesen …').waitFor();
   await page.evaluate(()=>{window.test.revoke();window.test.resolve({status:'available',count:4,unreadable_count:0,latest_at:'2026-12-21T19:00:00Z'});});
   assert.equal(await status.textContent(),'');
   assert.equal(await read.count(),0);
   assert.equal(await page.getByRole('link').evaluate(el=>document.activeElement===el),true);
   assert.equal(await page.getByText(/4 lokale Speicherpunkte/).count(),0);

   for(const [zone,date,time] of [['Europe/Berlin','02.07.26','00:30'],['UTC','01.07.26','22:30']]){
     await page.evaluate(zone=>window.test.useSource(zone),zone);
     await read.click();
     await page.evaluate(()=>window.test.resolve({status:'available',count:1,unreadable_count:0,latest_at:'2026-07-01T22:30:00Z'}));
     await page.getByText('1 lokaler Speicherpunkt · erstellt '+date+', '+time+'.',{exact:true}).waitFor();
   }
   console.log(width+': polling-free read, focus, stale result, singular and local date across midnight');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
