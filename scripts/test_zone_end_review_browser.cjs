'use strict';
// Actual zone entry UI on both packaged surfaces. Existing end execution path
// remains unavailable; a selected admin deliberately performs read-only review.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}}),root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const origin='https://zone-review.fixture';
  await page.route(origin+'/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,legacy)=>{
   const anchor='binary_sensor.office';window.ops=[];window.hold=false;window.denied=false;window.foreign=false;window.partial=false;window.adopted=false;window.rolesAdopted=false;
   const connection=Object.assign(new EventTarget(),{connected:true});
   el.hass={connection,user:{id:'fixture',is_admin:true},states:{},panelContract:{legacy},callWS:async req=>{
    ops.push(req);
    if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Arbeitsbereich',presence:'off',members:[],sensors:{items:[],truncated:false}}:{zones:[{anchor,name:'Arbeitsbereich',state:'off'}]};
    if(req.type.endsWith('/end_status'))return adopted?{available:true}:rolesAdopted?{available:false,name:'Original Abschaltskript',grant_binding:{zone:anchor,entity:'script.original_end',registry:'registry-id',revision:'binding-revision'}}:{available:false,dashboard_candidate:{entity:'script.original_end',name:'Original Abschaltskript'}};
    if(req.type.endsWith('/end_adoption')){
     if(req.anchor!==anchor||req.entity!=='script.original_end'||req.registry_id!=='registry-id')throw Error('wrong scope');
     if(req.operation==='preview')return {status:'preview',anchor,entity:req.entity,registry_id:req.registry_id,proof:'a'.repeat(32),seconds:60,missing_roles:['pilotsuite_control','pilotsuite_zone_end']};
     if(req.operation==='confirm'&&req.proof==='a'.repeat(32)){
      window.rolesAdopted=true;if(partial)return {status:'roles_adopted_grant_unconfirmed'};
      window.adopted=true;return {status:'adopted',anchor,entity:req.entity,registry_id:req.registry_id};
     }throw Error('wrong operation');
    }
    if(req.type.endsWith('/review_end_adoption')){
     if(JSON.stringify(req.anchors)!==JSON.stringify([anchor]))throw Error('wrong anchor');
     if(denied)throw Error('denied');
     const reply={read_only:true,rows:[{anchor:foreign?'binary_sensor.other':anchor,entity:'script.original_end',name:'Original Abschaltskript',registry_id:'registry-id',status:rolesAdopted?'explicit_grant_required':'explicit_role_not_verified',missing_roles:rolesAdopted?[]:['pilotsuite_control','pilotsuite_zone_end']}]};
     if(hold)return new Promise(resolve=>window.release=()=>resolve(reply));return reply;
    }
    if(req.type.endsWith('/zone_activity')||req.type.endsWith('/zone_buttons'))return {};
    throw Error('unexpected '+req.type);
   }};
   el.openView('zones',{anchor});
  },packaged);
  const section=host.getByRole('region',{name:'Zonenende',exact:true});
  const review=section.getByRole('button',{name:'Vorhandenes Abschaltskript prüfen'});
  await review.waitFor();assert.equal(await page.evaluate(()=>ops.filter(row=>row.type.endsWith('/review_end_adoption')).length),0);
  assert.equal(await section.getByRole('button',{name:'Zone beenden',exact:true}).count(),0);
  await review.press('Enter');await section.getByText('Original Abschaltskript (script.original_end)',{exact:true}).waitFor();
  await section.getByText('Fehlende Rollen: pilotsuite_control, pilotsuite_zone_end',{exact:true}).waitFor();
  await section.getByText(/Nur Prüfung; kein Skript gestartet/).waitFor();
  assert(await section.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
  const start=section.getByRole('button',{name:'Originalskript für diese Zone übernehmen',exact:true});
  const confirm=section.getByRole('button',{name:'Übernahme und persönliche Freigabe bestätigen',exact:true});
  assert.equal(await page.evaluate(()=>ops.filter(row=>row.type.endsWith('/end_adoption')).length),0);
  await start.press('Enter');await confirm.waitFor();
  await section.getByText(/nur für dein Konto freigeben. Kein Skript starten/).waitFor();
  await section.getByRole('button',{name:'Abbrechen',exact:true}).click();
  assert.equal(await page.evaluate(()=>ops.filter(row=>row.type.endsWith('/end_adoption')).map(row=>row.operation).join(',')),'preview');
  await page.evaluate(()=>window.partial=true);await start.click();await confirm.click();
  await section.getByText(/Rollen übernommen; persönliche Ausführungsfreigabe nicht bestätigt/).waitFor();
  assert.equal(await start.isDisabled(),true);assert.equal(await confirm.count(),0);
  await section.getByRole('button',{name:'Zonenstatus neu laden'}).click();await review.waitFor();
  await section.getByRole('button',{name:'Abschaltskript für mich freigeben'}).waitFor();
  await review.click();await section.getByText('Beide Rollen am Skript vorhanden.',{exact:true}).waitFor();assert.equal(await start.count(),0);
  // Test fixture independently removes the roles before a new setup; never
  // treat partial adoption as a retry or automatically request a grant.
  await page.evaluate(()=>{window.partial=false;window.rolesAdopted=false;document.querySelector('ps-zone-action').openView('zones',{anchor:'binary_sensor.office'});});
  await review.waitFor();await review.click();await start.waitFor();await start.click();await confirm.click();
  await section.getByText('Originalskript übernommen und persönliche Ausführungsfreigabe bestätigt. Kein Skript gestartet.',{exact:true}).waitFor();
  assert.equal(await section.getByRole('button',{name:'Zone beenden',exact:true}).count(),0);
  await section.getByRole('button',{name:'Zonenstatus neu laden'}).click();await section.getByRole('button',{name:'Zone beenden',exact:true}).waitFor();
  assert.equal(page.context().pages().length,1);
  await page.evaluate(()=>{window.adopted=false;window.rolesAdopted=false;document.querySelector('ps-zone-action').openView('zones',{anchor:'binary_sensor.office'});});
  await review.waitFor();
  const failure=section.getByText('Abschaltskript-Prüfung nicht bestätigt. Keine Änderung durchgeführt.',{exact:true});
  await page.evaluate(()=>window.foreign=true);await review.click();await failure.waitFor();
  await page.evaluate(()=>{window.foreign=false;window.denied=true;});await review.click();await failure.waitFor();
  await page.evaluate(()=>{window.denied=false;window.hold=true;});await review.click();await page.waitForFunction(()=>!!window.release);
  await host.evaluate(el=>el.openView('zones',{anchor:null}));await page.evaluate(()=>release());
  await host.getByText('Arbeitsbereich',{exact:true}).first().waitFor();assert.equal(await section.count(),0);
  const ops=await page.evaluate(()=>window.ops.map(row=>row.type.split('/').pop()));assert(ops.every(op=>['workspace','end_status','review_end_adoption','end_adoption','zone_buttons','zone_activity','brain_topology','brain_runs'].includes(op)),JSON.stringify(ops));
  console.log(`${packaged?'App':'Native'} ${width}: exact admin review and explicit adoption/cancel/partial/reload, no execution, denied/foreign/late responses rejected`);await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
