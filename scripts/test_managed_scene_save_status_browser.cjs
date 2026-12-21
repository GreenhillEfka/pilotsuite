'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
  const text=await fs.readFile(path.join(__dirname,'../custom_components/pilotsuite_single_action/managed_scene_save_status.js'));
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try {
    const page=await browser.newPage({viewport:{width:320,height:900}});
    await page.setContent('<main></main>');
    await page.evaluate(async src=>{
      window.sent=[];window.reads=[];
      window.uid='pilotsuite_'+'a'.repeat(32);
      const {mountManagedSceneSaveStatus}=await import('data:text/javascript;base64,'+src);
      window.panel=mountManagedSceneSaveStatus(document.querySelector('main'),{
        submit:async data=>{window.sent.push(data);return await new Promise((ok,no)=>{window.saved=ok;window.failed=no;});},
        read:async data=>{window.reads.push(data);return {...data,sceneUid:window.uid,entity:'scene.test',status:'available'};}
      });
      window.open=(anchor,token)=>panel.open({anchor,receipt:token.repeat(32)});
      window.open('work','a');
    },text.toString('base64'));
    await page.evaluate(()=>{
      const button=document.querySelector('button');
      button.click();button.click();window.open('work','a');
    });
    await page.getByText('Szene wird gespeichert …').waitFor();
    assert.equal(await page.evaluate(()=>window.sent.length),1);
    await page.evaluate(()=>window.saved({status:'stored_registration_pending',sceneUid:window.uid}));
    await page.getByText('Gespeichert. Home Assistant hat die Szene noch nicht als verfügbar bestätigt.').waitFor();
    assert.equal(await page.getByRole('button',{name:'Szene speichern'}).count(),0);
    await page.getByRole('button',{name:'Status prüfen'}).click();
    await page.getByText('Szene in Home Assistant verfügbar.').waitFor();
    assert.equal(await page.getByRole('button').count(),0);
    await page.evaluate(()=>window.open('work','b'));
    await page.getByRole('button',{name:'Szene speichern'}).click();
    await page.evaluate(()=>window.failed(new Error('transport')));
    await page.getByText('Speichern nicht bestätigt. Bitte Status prüfen, nicht erneut speichern.').waitFor();
    assert.equal(await page.getByRole('button',{name:'Szene speichern'}).count(),0);
    await page.evaluate(()=>window.open('work','c'));
    await page.getByRole('button',{name:'Szene speichern'}).click();
    await page.evaluate(()=>{
      window.open('hall','d');
      window.saved({status:'stored_registration_pending',sceneUid:window.uid});
    });
    await page.getByText('Übernimm den geprüften Entwurf als Szene. Speichern schaltet nichts.').waitFor();
    assert.equal(await page.getByText('Gespeichert. Home Assistant hat die Szene noch nicht als verfügbar bestätigt.').count(),0);
    await page.evaluate(()=>{window.open('work','c');});
    await page.getByText('Speichern nicht bestätigt. Bitte Status prüfen, nicht erneut speichern.').waitFor();
    assert.equal(await page.evaluate(()=>window.sent.length),3);
    assert.deepEqual(await page.evaluate(()=>window.sent.map(x=>[x.anchor,x.confirmed])),
      [['work',true],['work',true],['work',true]]);
    assert.equal(await page.evaluate(()=>window.reads.length),1);
    console.log('WebKit: pending/save-only, stored vs registration, explicit refresh, uncertain no resend and stale zone ignored');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
