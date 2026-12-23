'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=file=>fs.readFileSync(path.join(__dirname,'../custom_components/pilotsuite_single_action',file),'utf8').replace('export function','function');

(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:700}});
   const origin='http://127.0.0.1:42981';
   const root='/api/hassio_ingress/'+ 'a'.repeat(43)+'/';
   const seen=[];
   let oldApp=false,unbound=false,noSession=false;
   await page.route('**/*',async r=>{
     const url=new URL(r.request().url());
     if(url.origin!==origin)return r.abort();
     if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:'<main></main>'});
     if(url.pathname!==root+'api/v1/maintenance/savepoint-summary')return r.abort();
     seen.push(r.request().method());
     assert.equal(r.request().headers()['x-pilotsuite-expected-actor'],'a'.repeat(32));
     return noSession?r.fulfill({status:401,body:'Unauthorized'}):oldApp?r.fulfill({status:404,body:'Not found'}):
       r.fulfill({json:{status:'available',...(unbound?{}:{actor_bound:true}),count:1,unreadable_count:0,latest_at:'2026-12-21T18:00:00Z'}});
   });
   await page.goto(origin+'/');
   await page.addScriptTag({content:source('native_savepoint_reader.js')});
   await page.addScriptTag({content:source('native_savepoint_summary.js')});
   await page.evaluate(root=>{
     const actor={admin:true,id:'a'.repeat(32),connection:{}};
     const read=createSavepointReader({
       currentActor:()=>actor,
       resolveAuthorizedRoot:async slug=>({slug,state:'started',root}),
       fetchLocal:(url,options)=>fetch(url,options),
     });
     mountSavepointSummary(document.querySelector('main'),{read,timeZone:'Europe/Berlin'});
   },root);
   assert.deepEqual(seen,[]);
   const button=page.getByRole('button',{name:'Speicherpunkte anzeigen'});
   await button.press('Enter');
   await page.getByText('1 lokaler Speicherpunkt · erstellt 21.12.26, 19:00.',{exact:true}).waitFor();
   oldApp=true;
   await button.press('Enter');
   await page.getByText('Speicherpunktübersicht nicht verfügbar.',{exact:false}).waitFor();
   oldApp=false;unbound=true;await button.press('Enter');
   await page.getByText('Speicherpunktübersicht nicht verfügbar.',{exact:false}).waitFor();
   noSession=true;await button.press('Enter');
   await page.getByText('Speicherpunktübersicht nicht verfügbar.',{exact:false}).waitFor();
   assert.deepEqual(seen,['GET','GET','GET','GET']);
   assert.equal(await page.getByText(/1 lokaler Speicherpunkt/).count(),0);
   assert.equal(await button.evaluate(el=>document.activeElement===el),true);
   console.log(`PASS ${width}: native reader synthetic same-origin App route, 404/401/unbound clear count, no auto read`);
   await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
