'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/afterrun_review_view.js'],['App mirror','pilotsuite/pilotsuite/web/app-panel/afterrun-review-v1.js']])for(const width of [320,1280]){
   const src=(await fs.readFile(path.join(__dirname,'..',file))).toString('base64');
   const page=await browser.newPage({viewport:{width,height:900}});
   try{
    await page.setContent('<main><input aria-label="Originalregler" value="12"><div id="review"></div></main>');
    await page.evaluate(async src=>{
     const {mountAfterrunEditorComparison}=await import('data:text/javascript;base64,'+src);
     const anchor='binary_sensor.demo',rule='automation.demo',helper='input_number.demo',stepPath='action/0/choose/0/sequence/0';
     const base={helper,minutes:12,grid:[6,24,3],reported:'2026-12-24T11:00:00Z'};
     window.fixture={base,basis:base,reads:[],hold:false,pending:null};
     const state=window.fixture;
     mountAfterrunEditorComparison(document.querySelector('#review'),{anchor,rule,helper,path:stepPath,minutes:12,isCurrent:()=>true,
      scope:()=>[{kind:'afterrun_minutes',minutes:12,rule,entity:helper,step_paths:[stepPath]}],readBasis:()=>state.basis,
      readReview:req=>{state.reads.push(req);const reply={...req,baseline:12,replay:{eligible:0,sufficient_coverage:false,counts:{}}};return state.hold?new Promise(resolve=>state.pending=()=>resolve(reply)):reply;}});
     state.root=document.querySelector('[data-ps-afterrun-comparison]');
     window.changeBasis=which=>{state.basis=which==='missing'?null:which==='changed'?{...base,grid:[0,40,4],reported:'2026-12-24T11:00:01Z'}:base;state.root.syncAfterrun();};
    },src);
    const input=page.getByRole('spinbutton',{name:'Vergleichswert (Minuten)'}),button=page.getByRole('button',{name:'Nachlauf simulieren'}),status=page.getByRole('status');
    const grid=()=>input.evaluate(el=>[el.min,el.max,el.step]);const count=()=>page.evaluate(()=>fixture.reads.length);
    const unavailable='Aktueller Nachlauf-Helfer nicht bestätigt. Öffne den Regler erneut.';
    assert.deepEqual(await grid(),['6','24','3']);assert.equal(await count(),0);
    await input.fill('13');await button.click();await page.getByText(/gültigen Helferraster/).waitFor();assert.equal(await count(),0);
    await input.fill('15');await button.click();await page.getByText('Ausgangswert: 12 Min. · Variante: 15 Min.').waitFor();assert.equal(await count(),1);
    await page.evaluate(()=>changeBasis('missing'));
    assert.equal(await input.isDisabled(),true);assert.equal(await button.isDisabled(),true);assert.deepEqual(await grid(),['','','']);assert.equal(await status.textContent(),unavailable);
    assert.equal(await page.getByText('Ausgangswert: 12 Min. · Variante: 15 Min.').count(),0);
    await page.evaluate(async()=>{const button=fixture.root.querySelector('button');await button.onclick();fixture.root.syncAfterrun();fixture.root.syncAfterrun();});assert.equal(await count(),1);assert.equal(await status.textContent(),unavailable);
    await page.evaluate(()=>changeBasis('initial'));assert.equal(await input.isDisabled(),false);assert.equal(await button.isDisabled(),false);assert.equal(await count(),1);
    await page.evaluate(()=>{fixture.hold=true;});await input.fill('18');await button.click();await page.waitForFunction(()=>typeof fixture.pending==='function');assert.equal(await count(),2);
    await page.evaluate(()=>changeBasis('missing'));assert.equal(await input.isDisabled(),true);assert.equal(await button.isDisabled(),true);assert.deepEqual(await grid(),['','','']);assert.equal(await status.textContent(),unavailable);
    await page.evaluate(async()=>{fixture.pending();await new Promise(resolve=>setTimeout(resolve,0));});
    assert.equal(await page.getByText('Ausgangswert: 12 Min. · Variante: 18 Min.').count(),0);assert.equal(await input.isDisabled(),true);assert.equal(await button.isDisabled(),true);assert.equal(await status.textContent(),unavailable);assert.equal(await count(),2);
    await page.evaluate(()=>{fixture.hold=false;changeBasis('changed');});assert.deepEqual(await grid(),['8','28','4']);assert.equal(await input.isDisabled(),false);assert.equal(await button.isDisabled(),false);assert.equal(await count(),2);
    await input.fill('15');await button.click();await page.getByText(/gültigen Helferraster/).waitFor();assert.equal(await count(),2);
    await input.fill('28');await button.click();await page.getByText('Ausgangswert: 12 Min. · Variante: 28 Min.').waitFor();
    const calls=await page.evaluate(()=>fixture.reads);assert.deepEqual(calls.map(r=>r.candidate),[15,18,28]);assert(calls.every(r=>JSON.stringify(Object.keys(r).sort())===JSON.stringify(['anchor','candidate','helper','path','rule'])&&r.anchor==='binary_sensor.demo'&&r.rule==='automation.demo'&&r.helper==='input_number.demo'&&r.path==='action/0/choose/0/sequence/0'));
    assert.equal(await page.getByRole('textbox',{name:'Originalregler'}).inputValue(),'12');
    console.log('PASS afterrun invalid basis browser',JSON.stringify({surface,width,immediateDisabled:true,oldGridCleared:true,oldOutputRetired:true,heldReplyRetired:true,deliberateRestoredGrid:[8,28,4],exactReads:3,invalidOrRecoveryAutoReads:0,originalValueUnchanged:true}));
   }finally{await page.close();}
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
