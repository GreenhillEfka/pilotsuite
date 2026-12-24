'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const {execFileSync}=require('node:child_process'),{createHash}=require('node:crypto');
async function legacyCompatibility(browser){
 // Opt-in local qualification from the verified published Alpha139 tree,
 // not an embedded copy of old code or a new regular CI dependency.
 const cwd=path.resolve(__dirname,'..');
 const published='106876a6375bd5992a371f607893c07ce00ade59';
 const legacy=execFileSync('git',['show',published+':pilotsuite/pilotsuite/web/app-panel/afterrun-review-v1.js'],{cwd});
 assert.equal(createHash('sha256').update(legacy).digest('hex'),'50e23e8633d2525d14ed4a449209726ebed22e208fe6aff83c3388b9baf94719');
 const data=JSON.parse(execFileSync(process.env.PYTHON||'python3',['-c',`
import asyncio,json,sys
from datetime import timedelta
sys.path.insert(0,'pilotsuite/tests')
from test_afterrun_trial_store import TrialStoreTests, A, package
from importlib import import_module
async def run():
    fixture=TrialStoreTests()
    await fixture.asyncSetUp()
    module=import_module(package.__name__+'.afterrun_trial_store')
    request=dict(operation='open',anchor=A[0],rule=A[1],helper=A[3],path='action/1/then/0')
    async def resolve(*_):return await fixture.authorize(A)('one')
    async def call(data):return await module.afterrun_trial_request(data,actor='one',session='session',resolve=resolve,trials=fixture.store,now=lambda:fixture.now)
    empty=await call(request)
    marked=dict(request,basis_protocol=1)
    basis=(await call(marked))['basis']['digest']
    await call(dict(marked,operation='start',candidate=5,days=2,expected_basis=basis))
    active=await call(request)
    fixture.now+=timedelta(days=2)
    expired=await call(request)
    assert fixture.storage.writes==1
    print(json.dumps(dict(empty=empty,active=active,expired=expired)))
asyncio.run(run())
`],{cwd,encoding:'utf8'}));
 for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.setContent('<main></main>');
  await page.evaluate(async({src,data})=>{
   const {mountAfterrunTrial}=await import('data:text/javascript;base64,'+src);
   window.oldTrial=kind=>{
    const main=document.querySelector('main');main.replaceChildren();window.oldCalls=[];
    mountAfterrunTrial(main,{anchor:'binary_sensor.a',rule:'automation.rule',helper:'input_number.h',path:'action/1/then/0',
     minutes:10,isCurrent:()=>true,readTrial:async req=>{oldCalls.push(req);return data[kind];}});
   };
  },{src:legacy.toString('base64'),data});
  const button=page.getByRole('button',{name:'Testphase vormerken'});
  for(const kind of ['empty','active','expired']){
   await page.evaluate(kind=>oldTrial(kind),kind);
   const expected=kind==='active'?/Testphase vorgemerkt: 5 Min./:/Vormerkung konnte für diesen Regler nicht bestätigt werden/;
   await page.getByText(expected).waitFor();
   assert.equal(await button.isDisabled(),true);
   await button.evaluate(el=>el.click());
   assert.deepEqual(await page.evaluate(()=>oldCalls.map(r=>[r.operation,Object.hasOwn(r,'basis_protocol')])),[['open',false]]);
  }
  await page.close();
  console.log(width+': exact published Alpha139 UI reads active metadata, refuses false empty/expired start affordance; zero START from all legacy responses');
 }
}
(async()=>{
 const script=await fs.readFile(path.join(__dirname,'../custom_components/pilotsuite_single_action/afterrun_review_view.js'));
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  if(process.argv.includes('--legacy-compat')){await legacyCompatibility(browser);return;}
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.setContent('<main></main>');
   await page.evaluate(async src=>{
    const {drawAfterrunReview,mountAfterrunTrial}=await import('data:text/javascript;base64,'+src);
    window.review=(section)=>drawAfterrunReview(document.querySelector('main'),section);
    window.openTrial=(minutes=10,mode='normal',grid=[5,30,1])=>{
     window.calls=[];window.authorized=true;window.trialMode=mode;window.releaseTrial=null;
     window.trialBasis={helper:'input_number.h',minutes,grid,reported:'2026-01-01T10:00:00Z'};
     const main=document.querySelector('main');main.replaceChildren();
     mountAfterrunTrial(main,{anchor:'binary_sensor.a',rule:'automation.r',
      helper:'input_number.h',path:'action/0/choose/0/sequence/0',
      isCurrent:()=>window.authorized,readBasis:()=>window.trialBasis,
      readTrial:async req=>{
       window.calls.push(req);
       if(mode==='old-server')throw Error('unknown field');
       const result={available:true,basis_protocol:1,state:'metadata_only',
        baseline:mode==='old'||mode==='mismatch'?10:window.trialBasis.minutes,
        candidate:req.candidate??7,starts:'2026-01-01T10:00:00Z',
        expires:'2026-01-03T10:00:00Z',applied:false,observed_count:0};
       if(req.operation==='open'){
        const basis={digest:'a'.repeat(64),minutes:mode==='wrong-basis'?12:window.trialBasis.minutes,
          grid:window.trialBasis.grid,reported:window.trialBasis.reported.replace('Z','+00:00')};
        if(mode==='legacy')return {available:false};
        if(mode==='unmarked-basis')return {available:false,basis};
        if(mode==='expired')return {...result,state:'expired',basis};
        return mode==='old'?{...result,basis}:{available:false,basis,basis_protocol:1};
       }
       if(mode==='delay')return new Promise(resolve=>window.releaseTrial=()=>resolve(result));
       return result;
      }});
     window.syncTrial=()=>main.querySelector('[data-ps-afterrun-comparison]')?.syncAfterrun?.();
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
     operation:'start',basis_protocol:1,candidate:7,days:2,expected_basis:'a'.repeat(64)});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   // Explicit old receipt is historical even though the newly read helper is 12.
   await page.evaluate(()=>openTrial(12,'old'));
   await page.getByText(/Damals vorgemerkter Ausgangswert: 10 Min. \(kein aktueller Messwert\)/).waitFor();
   assert(await start.isDisabled());
   await page.evaluate(()=>openTrial(12,'mismatch'));
   await page.getByText('Keine Testphase vorgemerkt.').waitFor();
   await page.getByLabel('Testwert (Minuten)').fill('7');await start.click();
   await page.getByText(/Vormerkung nicht bestätigt/).waitFor();
   assert.equal(await page.getByText(/Testphase vorgemerkt:/).count(),0);
   await page.evaluate(()=>openTrial(10,'expired'));
   await page.getByText(/Vormerkung abgelaufen: 7 Min./).waitFor();
   assert.equal(await start.isDisabled(),false,'only marked expired history with exact current basis permits a new trial');
   assert.deepEqual((await page.evaluate(()=>calls)).map(row=>[row.operation,row.basis_protocol]),[['open',1]]);
   for(const mode of ['legacy','wrong-basis','unmarked-basis']){
    await page.evaluate(mode=>openTrial(10,mode),mode);
    await page.getByText(/Keine aktuelle serverseitige Basisbestätigung/).waitFor();
    assert(await start.isDisabled());
    assert.deepEqual((await page.evaluate(()=>calls)).map(row=>row.operation),['open']);
   }
   // A previous server may reject the new field. No retry or fallback.
   await page.evaluate(()=>openTrial(10,'old-server'));
   await page.getByText('Vormerkung konnte für diesen Regler nicht bestätigt werden.').waitFor();
   assert(await start.isDisabled());
   assert.deepEqual((await page.evaluate(()=>calls)).map(row=>[row.operation,row.basis_protocol]),[['open',1]]);
   // Grid [6,30,2] permits 10/14, not 11. Never dispatch a bad candidate.
   await page.evaluate(()=>openTrial(12,'normal',[6,30,2]));
   await page.getByText('Keine Testphase vorgemerkt.').waitFor();
   await page.getByLabel('Testwert (Minuten)').fill('11');await start.click();
   assert.deepEqual((await page.evaluate(()=>calls)).map(row=>row.operation),['open']);
   // A delayed successful-looking metadata reply after state, actor or tab
   // withdrawal must never be shown as a current receipt, even if restored.
   for(const kind of ['basis','actor','hidden']){
    await page.evaluate(()=>openTrial(10,'delay'));
    await page.getByText('Keine Testphase vorgemerkt.').waitFor();
    await page.getByLabel('Testwert (Minuten)').fill('7');await start.click();
    await page.waitForFunction(()=>!!window.releaseTrial);
    await page.evaluate(kind=>{
     if(kind==='basis'){const old=trialBasis;trialBasis={...old,minutes:12,reported:'2026-01-01T10:05:00Z'};syncTrial();trialBasis=old;syncTrial();}
     if(kind==='actor'){authorized=false;syncTrial();authorized=true;syncTrial();}
     if(kind==='hidden'){Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;}
     releaseTrial();
    },kind);
    await page.getByText(/Aktuelle Minutenbasis oder Freigabe nicht mehr bestätigt/).waitFor();
    assert(await start.isDisabled());
    assert.equal(await page.getByText(/Testphase vorgemerkt:/).count(),0);
    assert.deepEqual((await page.evaluate(()=>calls)).map(r=>r.operation),['open','start']);
   }
   await page.close();
  }
  console.log('WebKit: paired simulation and observed trial separated; insufficient and stale evidence safe');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
