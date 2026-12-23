'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {readFileSync}=require('node:fs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    const page=await browser.newPage();
    await page.setContent('<!doctype html><meta charset="utf-8"><main></main>');
    await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
    await page.evaluate(()=>{
      window.calls=[];
      window.subject={
        ha:{user:{id:'fixture',is_admin:true},connection:Object.assign(new EventTarget(),{connected:true})},seq:1,anchor:'binary_sensor.lab',room:null,offline:false,
        workspaceSection(){return {body:document.querySelector('main')};},
        async call(route,request){
          calls.push([route,request]);
          if(request.operation==='start')return {status:'observing',minutes:15};
          if(request.operation==='stop')return {status:'stopped'};
          return new Promise(resolve=>window.answer=resolve);
        },
      };
      window.mount=enabled=>customElements.get('ps-zone-action').prototype.mountManualLightObservation.call(
        subject,subject.anchor,{manual_light_observation:enabled,members:[{entity:'light.lab'}]},subject.seq);
      mount(false);
    });
    assert.equal(await page.getByRole('button').count(),0);
    await page.evaluate(()=>mount(true));
    assert.deepEqual(await page.evaluate(()=>calls),[['manual_light_observation',{anchor:'binary_sensor.lab',operation:'read'}]]);
    await page.evaluate(()=>answer({status:'unavailable'}));
    await page.getByText('Keine laufende Beobachtung bestätigt.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Beobachtung starten'}).click();
    await page.getByRole('status').getByText('Beobachtung läuft für 15 Minuten.').waitFor();
    const read=page.getByRole('button',{name:'Beobachtung prüfen'});
    await read.click();
    await page.evaluate(()=>answer({status:'observing',positive_count:2,attested_arrival_count:1,complete_coverage:false}));
    await page.getByText('Diagnose: 1 belegte Ankunft mit manueller Lichtaktion. Keine Aussage über andere Ankünfte.').waitFor();
    await page.getByText(/Ein fehlender Beleg sagt nicht, dass kein Licht eingeschaltet wurde/).waitFor();
    assert.equal(await page.getByRole('button',{name:/Entwurf prüfen/}).count(),0);
    await read.click();
    await page.evaluate(()=>answer({status:'observing',positive_count:2,attested_arrival_count:3,complete_coverage:false}));
    await page.getByRole('status').getByText('Beobachtung beim letzten Abruf aktiv.').waitFor();
    await page.getByText('Bisher in dieser Beobachtung bestätigt: 2 manuelle Einschaltungen.',{exact:true}).waitFor();
    assert.equal(await page.getByText(/Diagnose:/).count(),0);
    await read.click();
    await page.evaluate(()=>{
      subject.anchor='binary_sensor.other';
      answer({status:'observing',positive_count:1,attested_arrival_count:1,complete_coverage:false});
    });
    assert.equal(await page.getByText('Bisher in dieser Beobachtung bestätigt: 1 manuelle Einschaltung.',{exact:true}).count(),0);
    assert.deepEqual(await page.evaluate(()=>calls),[
      ['manual_light_observation',{anchor:'binary_sensor.lab',operation:'read'}],
      ['manual_light_observation',{anchor:'binary_sensor.lab',operation:'start'}],
      ...Array.from({length:3},()=>['manual_light_observation',{anchor:'binary_sensor.lab',operation:'read'}]),
    ]);
    assert.equal(await page.getByText(/Diagnose:/).count(),0);
    await page.evaluate(()=>{subject.anchor='binary_sensor.lab';document.querySelector('main').replaceChildren();mount(true);});
    await page.waitForFunction(()=>calls.length===6);
    const eligible={status:'observing',positive_count:4,attested_arrival_count:3,complete_coverage:false,arrival_draft_readiness:{
      minimum_distinct_completed_arrivals:3,targets:[
        {entity:'light.lab',attested_completed_arrivals:3,ready_for_review:true},
        {entity:'light.other',attested_completed_arrivals:4,ready_for_review:true}
      ]}};
    const backend=process.env.PILOTSUITE_ARRIVAL_RESPONSE
      ?JSON.parse(readFileSync(process.env.PILOTSUITE_ARRIVAL_RESPONSE,'utf8')):eligible;
    await page.evaluate(result=>answer(result),backend);
    const review=page.getByRole('button',{name:/Entwurf prüfen: light.lab/});
    await review.waitFor();
    assert.equal(await page.getByText(/Noch kein Lichtentwurf verfügbar/).count(),0);
    assert.equal(await page.getByRole('button',{name:/Entwurf prüfen: light.other/}).count(),0);
    assert.equal(await page.locator('textarea').isVisible(),false);
    await review.click();
    await page.evaluate(result=>answer(result),{...eligible,arrival_draft_readiness:undefined});
    await page.getByText('Beleg nicht mehr bestätigt. Kein Entwurf vorbereitet.').waitFor();
    assert.equal(await page.locator('textarea').isVisible(),false);
    await review.click();
    await page.evaluate(result=>answer(result),eligible);
    await page.getByText('Nur prüfen oder kopieren. Keine Automation gespeichert oder aktiviert.').waitFor();
    assert.match(await page.locator('textarea').inputValue(),/entity_id: light.lab/);
    assert(await page.locator('textarea').evaluate(node=>node.readOnly));
    assert.deepEqual(await page.evaluate(()=>calls.map(([,req])=>req.operation)),['read','start','read','read','read','read','read','read']);
    console.log('PASS native Habitus panel: exact scoped positive diagnosis and unsaved draft with fresh proof');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
