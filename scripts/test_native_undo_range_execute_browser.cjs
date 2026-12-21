'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=fs.readFileSync(path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone_activity_panel.js'));
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    const page=await browser.newPage();
    await page.setContent('<!doctype html><meta charset="utf-8"><main></main>');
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
            return {status:'stopped',atomic:false,items:actions.map(({id},i)=>({
              id,entity:'light.leaf_'+i,status:['restored',outcome==='mixed'?'unconfirmed':'changed','not_attempted'][i]}))};
          }});
        current.update({zone:'binary_sensor.lab',actions});
      };
      mount();
    },'data:text/javascript;base64,'+source.toString('base64'));
    assert.deepEqual(await page.evaluate(()=>requests),[]);
    const check=page.getByRole('button',{name:'Sammel-Undo prüfen'});
    const confirm=()=>page.getByRole('button',{name:/Aktionen rückgängig machen/});
    await check.click();
    await page.getByRole('slider').fill('3');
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
    await confirm().click();
    await page.getByText('Rückgängig gestoppt. Zustände zuerst prüfen.').waitFor();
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
    await page.evaluate(()=>mount());
    await check.click();
    await page.evaluate(()=>{current.destroy();reply();});
    assert.equal(await confirm().count(),0);
    console.log('PASS explicit range UI: stale/cancel/close safe, one confirm, partial results and uncertain no retry');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
