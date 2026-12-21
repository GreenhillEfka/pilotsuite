'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=fs.readFileSync(path.resolve(__dirname,'../custom_components/pilotsuite_single_action/managed_scene_grant_view.js'));
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    const page=await browser.newPage();
    await page.setContent('<!doctype html><meta charset="utf-8"><main></main>');
    await page.evaluate(async uri=>{
      const mod=await import(uri),host=document.querySelector('main');
      window.requests=[];
      const actor='admin-fixture',anchor='binary_sensor.demo',uid='pilotsuite_'+'a'.repeat(32);
      const opts={actor,anchor,deviceId:'b'.repeat(32),isCurrent:()=>true,rules:[{entity:'automation.demo',name:'Testregel'}],
        catalog:{schema:'pilotsuite/managed-scene-catalog/1',authorized:true,status:'available',actor,anchor,
          rows:[{zone:anchor,uid,name:'Leselicht'}]},
        async request(body){
          requests.push(body);
          const echo={anchor:body.anchor,automation:body.automation,scene_uid:body.scene_uid,step:body.step};
          if(body.operation==='preview')return {...echo,status:'preview',proof:'a'.repeat(32)};
          if(body.operation==='confirm')return {...echo,status:'enrolled'};
          return {status:'revoked'};
        }};
      if(mod.mountManagedSceneGrant(host,{...opts,actor:'foreign'})!==null)throw Error('wrong actor');
      mod.mountManagedSceneGrant(host,opts);
    },'data:text/javascript;base64,'+source.toString('base64'));
    assert.deepEqual(await page.evaluate(()=>requests),[]);
    assert.equal(await page.getByRole('button',{name:'Freigabe vorbereiten'}).isDisabled(),true);
    await page.locator('select').nth(0).selectOption('automation.demo');
    await page.locator('select').nth(1).selectOption('pilotsuite_'+'a'.repeat(32));
    await page.getByText('Geräteaktion für den HA-Editor anzeigen').click();
    assert.match(await page.locator('pre').innerText(),/type: activate_enrolled_managed_scene/);
    assert.deepEqual(await page.evaluate(()=>requests),[]);
    await page.locator('input').fill('1');
    const preview=page.getByRole('button',{name:'Freigabe vorbereiten'});
    await preview.click();
    await page.getByRole('button',{name:'Freigabe speichern'}).waitFor();
    await page.locator('input').fill('2');
    assert.equal(await page.getByRole('button',{name:'Freigabe speichern'}).count(),0);
    await preview.click();
    await page.getByRole('button',{name:'Freigabe speichern'}).click();
    await page.getByText('Freigabe gespeichert. Kein Start ausgelöst.').waitFor();
    await page.getByRole('button',{name:'Widerruf vorbereiten'}).click();
    await page.getByRole('button',{name:'Freigabe widerrufen'}).click();
    await page.getByText('Freigabe widerrufen.').waitFor();
    const recorded=await page.evaluate(()=>requests.map(({operation,step,confirmed})=>[operation,step,confirmed??false]));
    assert.deepEqual(recorded,[['preview',0,false],['preview',1,false],['confirm',1,true],['revoke',1,true]]);
    console.log('PASS scene grant view: actor guard, cancellation on selection and explicit save/revoke');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
