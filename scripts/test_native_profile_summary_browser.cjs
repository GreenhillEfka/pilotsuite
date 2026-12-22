'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:720}});
   await page.route('http://profile-fixture.test/**',r=>new URL(r.request().url()).pathname==='/card.js'?
    r.fulfill({contentType:'application/javascript',path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/native_profile_summary.js')}):
    r.fulfill({contentType:'text/html',body:'<main><h2 tabindex="-1">Zone</h2><div id="seat"></div><button>Licht einstellen</button></main>'}));
   await page.route(url=>url.hostname!=='profile-fixture.test',r=>r.abort());
   await page.goto('http://profile-fixture.test/');
   await page.evaluate(async()=>{
    const {mountProfileSummary}=await import('/card.js');
    window.profile={reads:0,active:true};
    window.profile.mount=adapter=>mountProfileSummary(document.querySelector('#seat'),{
     active:()=>window.profile.active,onFocusLost:()=>document.querySelector('h2').focus(),
     read:adapter?()=>new Promise((resolve,reject)=>{window.profile.reads++;window.profile.answer=resolve;window.profile.fail=reject;}):undefined});
    window.profile.dispose=window.profile.mount(true);
   });
   const card=page.getByRole('region',{name:'PilotSuite-Profil'}),read=card.getByRole('button',{name:'Profil anzeigen'}),status=card.getByRole('status');
   assert.equal(await page.evaluate(()=>window.profile.reads),0);
   for(const [fixture,expected] of [
    [{status:'matched',name:'Testprofil',evaluation_active:false},'Testprofil · Auswertung pausiert.'],
    [{status:'empty'},'Für diese Zone ist kein PilotSuite-Profil gespeichert.'],
    [{status:'ambiguous'},'Für diese Zone ist kein Profil eindeutig zugeordnet.'],
    [null,'Gespeichertes Profil nicht verfügbar. Ob ein Profil vorhanden ist, bleibt offen.'],
   ]){
    const count=await page.evaluate(()=>window.profile.reads);
    await read.press('Enter');
    await status.getByText('Profil wird gelesen …').waitFor();
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>window.profile.reads),count+1);
    await page.evaluate(f=>window.profile.answer(f),fixture);
    await status.getByText(expected,{exact:true}).waitFor();
    assert.equal(await read.evaluate(b=>document.activeElement===b),true);
   }
   await read.press('Enter');
   await page.evaluate(()=>window.profile.answer({status:'matched',name:'Testprofil',evaluation_active:true}));
   await status.getByText('Testprofil · Auswertung aktiv.',{exact:true}).waitFor();
   await read.press('Enter');
   await page.evaluate(()=>window.profile.fail(new Error('App unavailable')));
   await status.getByText(/Gespeichertes Profil nicht verfügbar/).waitFor();
   assert.equal(await card.getByText('Testprofil · Auswertung aktiv.').count(),0);
   assert.equal(await read.evaluate(b=>document.activeElement===b),true);
   assert.equal(await read.isEnabled(),true);
   await read.press('Enter');
   await page.evaluate(()=>{
    window.profile.active=false;
    window.profile.dispose.refreshScope();
    window.profile.answer({status:'matched',name:'Alte Zone',evaluation_active:true});
   });
   assert.equal(await card.count(),0);
   assert.equal(await page.getByText('Alte Zone').count(),0);
   assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Zone');
   await page.evaluate(()=>{window.profile.active=true;window.profile.mount(false);});
   await status.getByText(/Gespeichertes Profil nicht verfügbar/).waitFor();
   assert.equal(await card.getByRole('button').count(),0);
   assert.equal(await page.getByRole('button',{name:'Licht einstellen'}).isEnabled(),true);
   await page.close();
   console.log(width+': profile states, explicit reading, keyboard focus and stale response disposal');
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
