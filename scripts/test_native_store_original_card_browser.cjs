'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{for(const app of [false,true])for(const width of [320,1280]){
 const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
 const source=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
 await page.route('http://store-original.fixture/**',route=>new URL(route.request().url()).pathname==='/zone.js'?route.fulfill({contentType:'text/javascript; charset=utf-8',path:path.join(source,app?'zone-v27.js':'zone.js')}):route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><script src="/zone.js"></script>'}));
 await page.route(url=>url.hostname!=='store-original.fixture',route=>route.abort());await page.goto('http://store-original.fixture/');
 await page.evaluate(app=>{
  const entity='update.renamed_fixture',foreign='update.foreign_fixture',installed='0.1.0-alpha.136',latest='0.1.0-alpha.999',reported='2026-12-23T09:00:00.123456+00:00',context='fixture-context';
  const row={source:'ha_update_entity',state:'available',entity_id:entity,installed_version:installed,latest_version:latest};
  const proof={schema:'pilotsuite/native-store-original/1',entity,registry_id:'a'.repeat(32),installed_version:installed,latest_version:latest,features:29,reported,context};
  const state={entity_id:entity,state:'on',attributes:{installed_version:installed,latest_version:latest,supported_features:29,in_progress:false},last_updated:reported,context:{id:context}};
  const panel=document.createElement('ps-zone-action');panel.start=()=>{};panel.offline=false;if(app)panel.dataset.pilotAppShell='true';window.panel=panel;
  const connection=Object.assign(new EventTarget(),{connected:true});panel.ha={user:{id:'fixture',is_admin:true},connection,states:{[entity]:state,[foreign]:{...state,entity_id:foreign}},panels:{},config:{components:['hassio']}};
  window.calls=[];window.originals=[];window.pending=[];document.addEventListener('hass-more-info',event=>originals.push({entity:event.detail.entityId,focused:event.target===panel}));
  panel.call=(op,args)=>{calls.push(op);if(op==='workspace')return Promise.resolve({zones:[]});if(op==='workspace_diagnostics')return new Promise(resolve=>pending.push(resolve));throw Error('fixture must never invoke an install service '+op);};
  window.respond=mode=>{const reply={integration_version:'0.1.10',native_protocol:3,runtime_attested:true,core_version:'2026.12.2',app_store_entry:row,
    ...(mode==='denied'?{}:{app_store_original:mode==='foreign'?{...proof,entity:foreign}:mode==='changed'?{...proof,registry_id:'b'.repeat(32)}:mode==='unsupported'?{...proof,features:2}:proof})};pending.shift()(reply);};
  window.resetActor=()=>{panel.hass={...panel.ha,user:{id:'fixture',is_admin:true},states:{...panel.ha.states,[entity]:state}};};
  document.body.append(panel);void panel.showNativeSettings(null);
 },app);
 const section=page.getByRole('region',{name:'Version und Sicherungen'}),read=section.getByRole('button',{name:'PilotSuite-Status prüfen'}),original=section.getByRole('button',{name:'Original-App-Updatekarte öffnen'});
 const respond=async(mode='ready')=>{await page.waitForFunction(()=>pending.length===1);await page.evaluate(mode=>respond(mode),mode);};
 const refresh=async(mode='ready')=>{await read.click();await respond(mode);await section.getByText('Status gelesen.',{exact:true}).waitFor();
  assert.equal(await section.getByText('Native Integration · Marketplace',{exact:true}).count(),1);
  assert.equal(await section.getByText('Nicht geprüft: Zuständigkeit, installierte und angebotene Paketversion, ausstehender Neustart und Veröffentlichung.',{exact:true}).count(),1);
  assert.equal(await section.getByText('App-Store-Eintrag · installiert laut Home Assistant',{exact:true}).count(),1);
  assert.equal(await section.getByText('App-Store-Eintrag · angeboten laut Home Assistant',{exact:true}).count(),1);
  assert.equal(await section.getByText('0.1.0-alpha.136',{exact:true}).count(),1);
  assert.equal(await section.getByText('0.1.0-alpha.999',{exact:true}).count(),1);
  assert.equal(await section.getByText('0.1.10',{exact:true}).count(),1);
  assert.equal(await section.getByText(/Status lesen und App-Update allein erfordern keinen Core-Neustart/).count(),1);
  assert.equal(await section.getByRole('button',{name:'Original-Updatekarte öffnen',exact:true}).count(),0);
 };
 await section.waitFor();assert.equal(await section.getByText('Native Integration · Marketplace',{exact:true}).count(),1);
 assert.equal(await section.getByText('Nicht geprüft: Zuständigkeit, installierte und angebotene Paketversion, ausstehender Neustart und Veröffentlichung.',{exact:true}).count(),1);
 assert.deepEqual(await page.evaluate(()=>calls),['workspace']);await refresh();
 if(app){assert.equal(await original.count(),0);assert.deepEqual(await page.evaluate(()=>originals),[]);console.log(width+': packaged App has no native original update affordance');await page.close();continue;}
 const fallback=section.getByRole('link',{name:'Installierte Apps in Home Assistant öffnen'});assert.equal(await fallback.getAttribute('href'),'/config/apps/installed');assert.equal(await fallback.getAttribute('target'),null);
 await original.waitFor();assert.deepEqual(await page.evaluate(()=>originals),[]);await original.click();await respond();
 await section.getByText('Original-App-Updatekarte geöffnet. Kein Update durch PilotSuite ausgelöst.',{exact:true}).waitFor();assert.deepEqual(await page.evaluate(()=>originals.map(row=>row.entity)),['update.renamed_fixture']);assert.equal(await page.evaluate(()=>calls.filter(op=>op==='workspace_diagnostics').length),2);
 for(const mode of ['foreign','changed','denied','unsupported']){
  await refresh();await original.click();await respond(mode);await section.getByText(/Update-Zuordnung nicht mehr bestätigt/).waitFor();assert(await original.isDisabled());assert.equal(await page.evaluate(()=>originals.length),1);
 }
 await refresh();await original.click();await page.waitForFunction(()=>pending.length===1);await page.evaluate(()=>{const id='update.renamed_fixture';panel.hass={...panel.ha,states:{...panel.ha.states,[id]:{...panel.ha.states[id],context:{id:'different'}}}};});await respond();await section.getByText(/Update-Zuordnung nicht mehr bestätigt/).waitFor();assert.equal(await page.evaluate(()=>originals.length),1);
 await page.evaluate(()=>resetActor());await refresh();await original.click();await page.waitForFunction(()=>pending.length===1);await page.evaluate(()=>{panel.hass={...panel.ha,user:{id:'fixture',is_admin:false}};});await respond();assert.equal(await original.count(),0);assert.equal(await page.evaluate(()=>originals.length),1);
 await page.evaluate(()=>resetActor());await page.evaluate(()=>panel.showNativeSettings(null));await refresh('denied');assert.equal(await original.count(),0);assert.equal(await fallback.getAttribute('href'),'/config/apps/installed');assert.deepEqual(await page.evaluate(()=>[...new Set(calls)].sort()),['workspace','workspace_diagnostics']);assert.equal(page.context().pages().length,1);
 console.log(width+': native exact original update event only after fresh matching proof; fallback same tab, foreign/stale/denied/unsupported/revoked blocked, no service call');await page.close();
}}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
