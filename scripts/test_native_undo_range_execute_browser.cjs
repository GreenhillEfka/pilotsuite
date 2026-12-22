'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=fs.readFileSync(path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone_activity_panel.js'));
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    for(const width of [1280,320]){
    const page=await browser.newPage({viewport:{width,height:720}});
    await page.setContent('<!doctype html><meta charset="utf-8"><button>Außerhalb</button><main></main>');
    await page.evaluate(async uri=>{
      const mod=await import(uri),host=document.querySelector('main');
      window.requests=[];
      const actions=[1,2,3].map(n=>({id:'action'+n,at:'2026-12-21T11:00:0'+n+'Z',label:'Licht '+n}));
      window.mount=({mode='ready',outcome='partial'}={})=>{
        window.current?.destroy();
        window.current=mod.mountZoneActivity(host,{timeZone:'UTC',
          async onRangePreview(request){
            requests.push({kind:'preview',...request});
            const render=()=>({status:mode==='ready'?'confirmation_ready':'preview_only',
              execution_available:mode==='ready',atomic:false,confirmation_required:true,
              receipt:'w'.repeat(32),fingerprint:'a'.repeat(64),
              actions:request.ids.map((id,i)=>({id,at:actions[i].at,entity:'light.leaf_'+i}))});
            return new Promise(resolve=>window.reply=()=>resolve(render()));
          },
          async onRangeConfirm(payload){
            requests.push({kind:'confirm',...payload});
            if(outcome==='uncertain')throw Error('response lost');
            const result={status:'stopped',atomic:false,items:actions.map(({id},i)=>({
              id,entity:'light.leaf_'+i,status:['restored',outcome==='mixed'?'unconfirmed':'changed','not_attempted'][i]}))};
            if(outcome==='deferred')return new Promise(resolve=>window.finishConfirm=()=>resolve(result));
            return result;
          }});
        current.update({zone:'binary_sensor.lab',actions});
      };
      mount();
    },'data:text/javascript;base64,'+source.toString('base64'));
    assert.deepEqual(await page.evaluate(()=>requests),[]);
    const check=page.getByRole('button',{name:'Sammel-Undo prüfen'});
    const confirm=()=>page.getByRole('button',{name:/Aktionen rückgängig machen/});
    const range=page.getByRole('slider',{name:'Anzahl der letzten Aktionen:'});
    assert.equal(await range.getAttribute('aria-valuetext'),'Letzte 2 Aktionen');
    await check.click();
    await range.fill('3');
    assert.equal(await range.getAttribute('aria-valuetext'),'Letzte 3 Aktionen');
    await page.evaluate(()=>reply());
    assert.equal(await confirm().count(),0);
    await check.click();
    await page.evaluate(()=>reply());
    await confirm().waitFor();
    assert.equal(await page.evaluate(()=>requests.some(x=>x.kind==='confirm')),false);
    await page.getByRole('button',{name:'Abbrechen'}).click();
    assert.equal(await confirm().count(),0);
    await check.click();
    await page.evaluate(()=>reply());
    await confirm().press('Enter');
    const result=page.getByRole('status').filter({hasText:'Rückgängig gestoppt. Zustände zuerst prüfen.'});
    await result.waitFor();
    assert.equal(await result.evaluate(el=>document.activeElement===el),true);
    assert.equal(await page.getByText(/Zurückgesetzt und geprüft/).count(),1);
    assert.equal(await page.getByText(/Zustand oder Freigabe geändert/).count(),1);
    assert.equal(await page.getByText(/Nicht versucht/).count(),1);
    assert.equal(await confirm().count(),0);
    assert.equal(await check.isDisabled(),true);
    assert.deepEqual(await page.evaluate(()=>requests.filter(x=>x.kind==='confirm')),[{
      kind:'confirm',zone:'binary_sensor.lab',receipt:'w'.repeat(32),fingerprint:'a'.repeat(64),confirmed:true}]);
    await page.evaluate(()=>mount({outcome:'uncertain'}));
    await check.click();
    await page.evaluate(()=>reply());
    await confirm().click();
    await page.getByText(/Ergebnis nicht bestätigt/).waitFor();
    assert.equal(await check.isDisabled(),true);
    assert.equal(await page.evaluate(()=>requests.filter(x=>x.kind==='confirm').length),2);
    await page.evaluate(()=>mount({outcome:'mixed'}));
    await check.click();
    await page.getByRole('slider').fill('3');
    await check.click();
    await page.evaluate(()=>reply());
    await confirm().click();
    await page.getByText('Rückgängig gestoppt. Zustände zuerst prüfen.').waitFor();
    assert.equal(await page.getByText(/Zurückgesetzt und geprüft/).count(),1);
    assert.equal(await page.getByText(/Wirkung nicht bestätigt/).count(),1);
    assert.equal(await page.getByText(/Nicht versucht/).count(),1);
    assert.equal(await check.isDisabled(),true);
    await page.evaluate(()=>mount({outcome:'deferred'}));
    await check.click();
    await page.getByRole('slider').fill('3');
    await check.click();
    await page.evaluate(()=>reply());
    await confirm().press('Enter');
    const waiting=page.getByRole('status').filter({hasText:'Bestätigt. Gerätezustände werden geprüft'});
    await waiting.waitFor();
    assert.equal(await waiting.evaluate(el=>document.activeElement===el),true);
    const outside=page.getByRole('button',{name:'Außerhalb',exact:true});
    await outside.focus();
    await page.evaluate(()=>finishConfirm());
    await result.waitFor();
    assert.equal(await outside.evaluate(el=>document.activeElement===el),true);
    await page.evaluate(()=>mount());
    await check.click();
    await page.evaluate(()=>{current.destroy();reply();});
    assert.equal(await confirm().count(),0);
    console.log(width+': range accepts one confirmation, reports partial/uncertain results and never steals moved focus');
    await page.close();
    }
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
