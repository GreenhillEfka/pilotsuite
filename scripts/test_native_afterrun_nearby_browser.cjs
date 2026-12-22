'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=fs.readFileSync(path.resolve(__dirname,'../custom_components/pilotsuite_single_action/afterrun_review_view.js'));
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
  for(const width of [1280,320]){
    const page=await browser.newPage({viewport:{width,height:820}});
    await page.setContent('<!doctype html><meta charset="utf-8"><main></main>');
    await page.evaluate(async uri=>{
      const mod=await import(uri),host=document.querySelector('main');
      const variants=[9,10,11,12,13].map(minutes=>({minutes,score:86-minutes/20,
        covered_returns:8,missed_returns:2,mean_unoccupied_seconds:180}));
      const payload={status:'preview',execution_available:false,score_policy:'short_return_80_unoccupied_hold_20_v1',
        baseline:5,maximum:11,cases:12,returns:10,variants,horizon_seconds:780,
        example:{occupied_seconds:900,recorded_timer_seconds:660,return_within_window_seconds:640}};
      if(mod.drawNearbyCaps(host,{...payload,execution_available:true})!==null)throw Error('wrong capability');
      if(mod.drawNearbyCaps(host,{...payload,variants:variants.slice(3)})!==null)throw Error('current cap missing');
      mod.drawAfterrunReview(host,{baseline:5,candidate:6,replay:{sufficient_coverage:false},nearby:payload});
    },'data:text/javascript;base64,'+source.toString('base64'));
    await page.getByText('11 Min. (aktuell)',{exact:true}).waitFor();
    await page.getByText(/Belegtes Beispiel:.*Rückkehr nach/).waitFor();
    assert.equal(await page.getByRole('table').getByRole('row').count(),6);
    assert.equal(await page.getByRole('button').count(),0);
    await page.getByText('Kein ausreichend besserer Wert. Aktuelle Obergrenze beibehalten.').waitFor();
    await page.evaluate(async uri=>{
      const mod=await import(uri),host=document.querySelector('main');
      host.replaceChildren();
      window.capRequests=[];window.capResponses=[];window.originals=[];
      const scope={anchor:'binary_sensor.lab',rule:'automation.lab',helper:'input_number.cap',
        path:'action/0/choose/6/sequence/0'};
      window.mount=mod.mountProgressiveCapComparison(host,{...scope,currentMinutes:11,isCurrent:()=>true,
        openOriginal(entity){originals.push(entity);},
        readComparison(request){capRequests.push(request);return new Promise(resolve=>capResponses.push(resolve));}});
      window.respond=(index,maximum,indicative=false)=>{
        const variants=Array.from({length:5},(_,i)=>({minutes:maximum-2+i,score:87-i/20,covered_returns:8,
          missed_returns:2,mean_unoccupied_seconds:180+(i-2)*20}));
        const mode=indicative?'indicative_preview':'preview';
        capResponses[index]({...scope,status:mode,execution_available:false,comparison:{status:mode,
          ...(indicative?{basis:'recorder_indicative',suggested_minutes:null}:{}),
          execution_available:false, score_policy:'short_return_80_unoccupied_hold_20_v1',baseline:5,maximum,
          cases:12,returns:10,variants}});
      };
    },'data:text/javascript;base64,'+source.toString('base64'));
    await page.waitForFunction(()=>capRequests.length===1);
    const liveCap=minutes=>page.getByText(`Aktuelle Obergrenze im HA-Helfer: ${minutes} Min.`,{exact:true});
    await liveCap(11).waitFor();
    assert.equal(await page.getByRole('table').count(),0,'known HA value is visible before a model has returned');
    const bounds=await liveCap(11).boundingBox();
    assert.ok(bounds.height>0&&bounds.x>=0&&bounds.x+bounds.width<=width,'current helper value fits the viewport');
    await page.evaluate(()=>{mount.updateCurrentMinutes(11);mount.updateCurrentMinutes(12);});
    await page.waitForFunction(()=>capRequests.length===2);
    await liveCap(12).waitFor();
    assert.equal(await liveCap(11).count(),0);
    await page.evaluate(()=>respond(0,11));
    assert.equal(await page.getByText('11 Min. (aktuell)',{exact:true}).count(),0);
    assert.equal(await liveCap(12).isVisible(),true);
    await page.evaluate(()=>respond(1,12,true));
    await page.getByText('12 Min. (aktuell)',{exact:true}).waitFor();
    await page.getByText('Keine Empfehlung aus dieser Recorder-Vorschau.').waitFor();
    assert.deepEqual(await page.evaluate(()=>capRequests.map(Object.keys)),[
      ['anchor','rule','helper','path'],['anchor','rule','helper','path'],
    ]);
    await page.getByText('8 Min. weniger',{exact:true}).waitFor();
    assert.deepEqual(await page.getByRole('button').allTextContents(),['Vorschau neu berechnen','Aktuellen Helfer in Home Assistant öffnen']);
    await page.getByRole('button',{name:'Aktuellen Helfer in Home Assistant öffnen'}).click();
    assert.deepEqual(await page.evaluate(()=>originals),['input_number.cap']);
    assert.equal(await page.evaluate(()=>capRequests.length),2);
    const refresh=page.getByRole('button',{name:'Vorschau neu berechnen'});
    await refresh.press('Enter');
    await page.getByText('Vergleich wird gelesen …',{exact:true}).waitFor();
    assert.equal(await refresh.getAttribute('aria-disabled'),'true');
    assert.equal(await refresh.evaluate(el=>document.activeElement===el),true);
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>capRequests.length),3,'a second keypress never duplicates a pending read');
    await page.evaluate(()=>respond(2,12,true));
    await page.getByText('12 Min. (aktuell)',{exact:true}).waitFor();
    assert.equal(await refresh.evaluate(el=>document.activeElement===el),true);
    await page.evaluate(()=>mount.updateCurrentMinutes(13));
    await page.waitForFunction(()=>capRequests.length===4);
    await page.evaluate(()=>capResponses[3](null));
    await page.getByText('Für diesen Regelschritt ist noch kein belegter Vergleich verfügbar.',{exact:true}).waitFor();
    assert.equal(await liveCap(13).isVisible(),true,'read failure must not hide a currently verified helper');
    assert.equal(await page.getByRole('table').count(),0,'no stale comparison remains after failure');
    await page.evaluate(()=>mount.updateCurrentMinutes(null));
    await page.getByText('Aktuelle Obergrenze nicht bestätigt.',{exact:true}).waitFor();
    assert.equal(await liveCap(13).count(),0);
    assert.equal(await page.getByRole('button',{name:'Vorschau neu berechnen'}).isDisabled(),true);
    assert.equal(await page.evaluate(()=>capRequests.length),4,'invalid/restored helper does not read or write');
    await page.close();
    console.log(width+': verified helper cap stays visible independently of the read-only preview; unknown and delayed results fail closed');
  }
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
