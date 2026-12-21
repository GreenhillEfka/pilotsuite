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
      const actions=[1,2,3].map((n)=>({id:'action'+n,at:'2026-12-21T11:00:00Z',label:'Licht '+n}));
      window.current=mod.mountZoneActivity(host,{timeZone:'UTC',
        onRangePreview(request){
          requests.push(request);
          return new Promise(resolve=>window.reply=()=>{
            resolve({status:'preview_only',execution_available:false,
              actions:request.ids.map((id,i)=>({id,at:actions[i].at,entity:'light.leaf_'+i}))});
          });
        }});
      current.update({zone:'binary_sensor.lab',actions});
    },'data:text/javascript;base64,'+source.toString('base64'));
    assert.deepEqual(await page.evaluate(()=>requests),[]);
    await page.getByRole('button',{name:'Sammel-Undo prüfen'}).click();
    await page.getByRole('slider').fill('3');
    await page.evaluate(()=>reply());
    assert.equal(await page.getByText('Nur Vorschau. Sammel-Undo ist nicht freigeschaltet.').count(),0);
    await page.getByRole('button',{name:'Sammel-Undo prüfen'}).click();
    await page.evaluate(()=>reply());
    await page.getByText('Nur Vorschau. Sammel-Undo ist nicht freigeschaltet.').waitFor();
    assert.equal(await page.getByText(/Ein → Aus/).count(),3);
    const buttons=await page.getByRole('button').allTextContents();
    assert.deepEqual(buttons,['Sammel-Undo prüfen']);
    assert.deepEqual(await page.evaluate(()=>requests),[
      {zone:'binary_sensor.lab',ids:['action1','action2']},
      {zone:'binary_sensor.lab',ids:['action1','action2','action3']},
    ]);
    console.log('PASS range preview: passive open, stale response dropped, exact three items, no execution control');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
