'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:820}});
   page.setDefaultTimeout(7500);
   const transport=[];
   await page.route('**/*',r=>{transport.push(r.request().url());return r.abort();});
   await page.setContent('<main><h1>Ereigniszeitleiste</h1><ol></ol></main>');
   const module=fs.readFileSync(path.join(__dirname,'../custom_components/pilotsuite_single_action/zone_timeline_run_proof.js'),'utf8');
   await page.addScriptTag({content:module.replace('export function','function')});
   await page.evaluate(()=>{
    const receipt='A'.repeat(32);
    const rows=[
     {label:'Eindeutig belegtes Ereignis',receipt},
     {label:'Gleicher Zeitpunkt, manuelle Schaltung'},
     {label:'Gleicher Zeitpunkt, kein eindeutiger Beleg'},
     {label:'Nachbarzone'},
     {label:'Mehrfach zugeordnet'},
     {label:'Frühere Zonenrevision'},
     {label:'Ungültige Referenz',receipt:'action/0/action/1'}
    ];
    window.fixture={reads:[],control:null,receipt};
    const read=selection=>{
     fixture.reads.push(selection);
     return new Promise(resolve=>{fixture.reply=resolve;});
    };
    for(const row of rows){
     const item=document.createElement('li');item.textContent=row.label;document.querySelector('ol').append(item);
     const proof=createZoneTimelineRunProof({document,receipt:row.receipt,read});
     if(proof){fixture.control=proof;item.append(proof.element);}
    }
   });
   const row=page.getByRole('listitem').filter({hasText:'Eindeutig belegtes Ereignis'});
   const button=row.locator('button[aria-controls]');
   const evidence=row.getByRole('region',{name:'Laufbeleg',exact:true});
   const back=evidence.getByRole('button',{name:'Zurück zum Ereignis',exact:true});
   assert.equal(await page.getByRole('button',{name:'Laufbeleg öffnen',exact:true}).count(),1);
   assert.equal(await page.evaluate(()=>fixture.reads.length),0,'opening the timeline is passive');
   const geometry=await button.boundingBox();
   assert.ok(geometry.height>=44&&geometry.x>=0&&geometry.x+geometry.width<=width);
   await button.focus();
   await button.press('Enter');
   await button.evaluate(e=>e.click());
   assert.equal(await page.evaluate(()=>fixture.reads.length),1,'duplicate activation during load never reads a second time');
   const receipt=await page.evaluate(()=>fixture.receipt);
   assert.deepEqual(await page.evaluate(()=>fixture.reads[0]),{receipt});
   await page.evaluate(()=>fixture.reply({status:'verified',action:'turn_on'}));
   await evidence.getByText('Die Regelspur belegt einen Einschalt-Schritt.',{exact:true}).waitFor();
   assert.equal(await evidence.getByRole('heading').evaluate(e=>e.getRootNode().activeElement===e),true);
   await back.press('Enter');
   assert.equal(await evidence.isVisible(),false);
   assert.equal(await button.evaluate(e=>e.getRootNode().activeElement===e),true);
   assert.equal(await page.evaluate(()=>fixture.reads.length),1,'return does not reread');

   await button.press('Enter');
   await page.evaluate(()=>fixture.reply({status:'verified',action:'turn_on',context_id:'CONTEXT-DO-NOT-SHOW',
    run:'RUN-DO-NOT-SHOW',path:'PATH-DO-NOT-SHOW',ref:'REF-DO-NOT-SHOW',text:'TEXT-DO-NOT-SHOW'}));
   await evidence.getByText(/Kein eindeutig passender Laufbeleg verfügbar/).waitFor();
   assert.equal(await evidence.getByText('Die Regelspur belegt einen Einschalt-Schritt.',{exact:true}).count(),0);
   await back.press('Enter');
   assert.equal(await button.textContent(),'Laufbeleg erneut prüfen');
   await button.press('Enter');
   await back.press('Enter');
   await button.evaluate(e=>e.click());
   assert.equal(await page.evaluate(()=>fixture.reads.length),3,'close/return does not unlock or start a still-pending read');
   await page.evaluate(()=>fixture.reply({status:'verified',action:'turn_off'}));
   await page.waitForFunction(()=>document.querySelector('.ps-timeline-run-proof button').getAttribute('aria-disabled')===null);
   assert.equal(await page.getByText('Die Regelspur belegt einen Ausschalt-Schritt.',{exact:true}).count(),0);
   assert.equal(await button.evaluate(e=>e.getRootNode().activeElement===e),true);

   await button.press('Enter');
   await page.evaluate(()=>fixture.reply({status:'verified',action:'turn_off'}));
   await evidence.getByText('Die Regelspur belegt einen Ausschalt-Schritt.',{exact:true}).waitFor();
   await back.press('Enter');
   await button.press('Enter');
   await page.evaluate(()=>fixture.reply({status:'unavailable'}));
   await evidence.getByText(/Laufbeleg nicht mehr verfügbar/).waitFor();
   await back.press('Enter');
   assert.equal(await button.textContent(),'Laufbeleg nicht verfügbar');
   assert.equal(await button.getAttribute('aria-disabled'),'true');
   assert.equal(await button.evaluate(e=>e.getRootNode().activeElement===e),true);
   await button.evaluate(e=>e.click());
   assert.deepEqual(await page.evaluate(()=>fixture.reads),Array.from({length:5},()=>({receipt})));
   const dom=await row.evaluate(e=>e.innerHTML);
   assert.doesNotMatch(dom,/CONTEXT-DO-NOT-SHOW|RUN-DO-NOT-SHOW|PATH-DO-NOT-SHOW|REF-DO-NOT-SHOW|TEXT-DO-NOT-SHOW/);
   assert.ok(!dom.includes(receipt),'the token is not written to DOM text or attributes');
   assert.deepEqual(transport,[]);
   console.log(width+': opaque receipt only, allowlisted readable reply, no context in DOM or payload, keyboard and stale guards');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
