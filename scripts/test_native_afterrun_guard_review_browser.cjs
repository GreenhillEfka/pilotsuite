'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=fs.readFileSync(path.resolve(__dirname,'../custom_components/pilotsuite_single_action/afterrun_guard_review_view.js'));
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    const page=await browser.newPage();
    await page.setContent('<!doctype html><meta charset="utf-8"><main></main>');
    await page.evaluate(async uri=>{
      const mod=await import(uri),host=document.querySelector('main');
      window.requests=[];
      const roles=['manual_override','productive_hold','forgetting_safeguard'];
      mod.mountAfterrunGuardReview(host,{anchor:'binary_sensor.lab',rule:'automation.lab',helper:'input_number.lab',
        path:'action/0/choose/0/sequence/0',isCurrent:()=>true,labelFor:id=>id,async request(body){
          requests.push(body);
          if(body.operation==='choices')return {status:'review_only',active:false,
            choices:roles.map((role,i)=>({role,entity:'input_boolean.g'+i}))};
          if(body.operation==='preview')return {status:'review_only',active:false,proof:'a'.repeat(32),
            guards:roles.map(role=>({role,...body.selection[role]}))};
          return {status:'review_only',active:false};
        }});
    },'data:text/javascript;base64,'+source.toString('base64'));
    await page.getByText('Schutzsignale für den Nachlauf prüfen',{exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>requests),[]);
    await page.getByRole('button',{name:'Schutzsignale laden'}).click();
    await page.getByText('Für jedes Schutzsignal Entität und freien Zustand auswählen.').waitFor();
    assert.equal(await page.getByRole('button',{name:'Zuordnung prüfen'}).isDisabled(),true);
    for(let i=0;i<3;i++){
      await page.locator('select').nth(2*i).selectOption('input_boolean.g'+i);
      await page.locator('select').nth(2*i+1).selectOption('off');
    }
    await page.getByRole('button',{name:'Zuordnung prüfen'}).click();
    await page.getByRole('button',{name:'Prüfung speichern'}).waitFor();
    await page.locator('select').nth(1).selectOption('on');
    assert.equal(await page.getByRole('button',{name:'Prüfung speichern'}).count(),0);
    await page.getByRole('button',{name:'Zuordnung prüfen'}).click();
    await page.getByRole('button',{name:'Prüfung speichern'}).click();
    await page.getByText('Prüfung gespeichert. Die Beobachtung ist nicht aktiv.').waitFor();
    assert.deepEqual(await page.evaluate(()=>requests.map(o=>o.operation)),['choices','preview','preview','confirm']);
    assert.equal(await page.getByRole('button',{name:'Beobachtung starten'}).count(),0);
    console.log('PASS passive native safeguard UI: no automatic request, selection fence, explicit save, no start');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
