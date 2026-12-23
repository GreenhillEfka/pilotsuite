'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const script=await fs.readFile(path.join(__dirname,'../custom_components/pilotsuite_single_action/afterrun_review_view.js'));
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.setContent('<main></main>');
   await page.evaluate(async src=>{
    const {drawAfterrunReview,mountAfterrunTrial}=await import('data:text/javascript;base64,'+src);
    window.review=(section)=>drawAfterrunReview(document.querySelector('main'),section);
    window.openTrial=()=>{
     window.calls=[];
     mountAfterrunTrial(document.querySelector('main'),{anchor:'binary_sensor.a',rule:'automation.r',
      helper:'input_number.h',path:'action/0/choose/0/sequence/0',minutes:10,isCurrent:()=>true,
      readTrial:async req=>{window.calls.push(req);return req.operation==='open'?{available:false}:{
       available:true,state:'metadata_only',baseline:10,candidate:req.candidate,starts:'2026-01-01T10:00:00Z',
       expires:'2026-01-03T10:00:00Z',applied:false,observed_count:0};}});
    };
   },script.toString('base64'));
   await page.evaluate(()=>window.review({baseline:10,candidate:5}));
   await page.getByText('Zu wenig vergleichbare Fälle. Keine Empfehlung.').waitFor();
   await page.getByText('Keine bestätigte Übernahme.',{exact:false}).waitFor();
   const rendered={baseline:10,candidate:5,replay:{sufficient_coverage:true,eligible:8,counts:{
    shorter_empty_timer:4,return_coverage_changed:2,unchanged:2,indeterminate:1}},
    trial:{state:'observing',applied:true,observed_ids:['case-1','case-2']}};
   await page.evaluate(input=>window.review(input),rendered);
   await page.getByText('Rückkehr anders abgedeckt').waitFor();
   await page.getByText('2 bestätigte Fälle nach der Übernahme im nativen Editor.').waitFor();
   assert.equal(await page.getByRole('button').count(),0);
   const quality={schema:'pilotsuite/afterrun-quality/1',policy:'return_80_empty_hold_20_v1',status:'qualified_preview',
      qualified:8,returns:4,no_action:4,excluded:0,execution_available:false,
      baseline:{minutes:10,score:7,covered_returns:3,missed_returns:1,empty_hold_permille:838},
      candidate:{minutes:5,score:5,covered_returns:2,missed_returns:2,empty_hold_permille:432}};
   // Contract scores recomputed from exactly the published integer metrics.
   quality.candidate.score=6;
   await page.evaluate(input=>window.review(input),{...rendered,quality});
   await page.getByText(/Original · 10 Min.: 7\/10/).waitFor();
   await page.getByText(/Variante · 5 Min.: 6\/10/).waitFor();
   assert.equal(await page.getByRole('button').count(),0);
   await page.evaluate(input=>window.review(input),{...rendered,quality:{...quality,candidate:{...quality.candidate,score:10}}});
   await page.getByText(/Kein Qualitätsindex:/).waitFor();
   assert.equal(await page.getByText(/10\/10/).count(),0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.evaluate(input=>window.review({...input,trial:{state:'helper_changed'}}),rendered);
   await page.getByText('Regel oder Helfer wurde verändert.',{exact:false}).waitFor();
   assert.equal(await page.getByText('2 bestätigte Fälle',{exact:false}).count(),0);
   await page.evaluate(()=>window.openTrial());
   await page.getByText('Keine Testphase vorgemerkt.').waitFor();
   const start=page.getByRole('button',{name:'Testphase vormerken'});
   await page.getByLabel('Dauer (Tage)').fill('15');
   await start.click();
   assert.deepEqual((await page.evaluate(()=>window.calls)).map(r=>r.operation),['open']);
   await page.getByLabel('Dauer (Tage)').fill('2');
   await page.getByLabel('Testwert (Minuten)').fill('7');
   await start.click();
   await page.getByText('Kein Helferwert geändert, keine Beobachtungen erfasst.',{exact:false}).waitFor();
   assert.equal(await start.isDisabled(),true);
   assert.deepEqual((await page.evaluate(()=>window.calls))[1],{
     anchor:'binary_sensor.a',rule:'automation.r',helper:'input_number.h',path:'action/0/choose/0/sequence/0',
     operation:'start',candidate:7,days:2});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.close();
  }
  console.log('WebKit: paired simulation and observed trial separated; insufficient and stale evidence safe');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
