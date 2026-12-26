'use strict';
// Exact Native renderer with synthetic authorized responses and actor notice.
// Genuine stock actor/registry/permission behavior remains a separate fixture.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
try{for(const width of [320,1280]){
 const page=await browser.newPage({viewport:{width,height:844}});page.setDefaultTimeout(7500);
 const origin='https://native-management-devices.fixture';await page.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));await page.route(u=>u.hostname!=='native-management-devices.fixture',r=>r.abort());await page.goto(origin+'/pilotsuite-zone');
 await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
 await page.evaluate(()=>{
  const panel=document.querySelector('ps-zone-action'),anchor='binary_sensor.anchor',entity='light.known';
  window.panel=panel;window.anchor=anchor;window.calls=[];window.watches=[];window.stops=0;window.hold=null;window.release=null;window.missingReview=false;
  const connection=Object.assign(new EventTarget(),{connected:true,subscribeMessage(notice,req,options){
   calls.push(req);if(req.type!=='pilotsuite_single_action/native_management_watch'||Object.keys(req).length!==1||options.resubscribe!==false||!options.preCheck())throw Error('wrong watch');
   return new Promise((resolve,reject)=>watches.push({notice,ack:()=>resolve(()=>{stops++;}),reject}));
  }});
  const panels={'pilotsuite-zone':{title:'PilotSuite',config:{pilotsuite_native_management_watch:true}}};
  window.originalPanels=panels;window.originalDocument=document;window.originalConnection=connection;
  const row={anchor,entity,label:'fixture_zone',present:true,revision:'a'.repeat(64)};
  const passive={zone:'Testzone',members:[{entity,name:'Testlampe'}],label_membership:{truncated:false,items:[{entity,label_ids:['fixture_zone']}]},presence:'off'};
  const review={schema:'pilotsuite/zone-membership-review/1',anchor,candidates:[{entity:'light.candidate',name:'Nur Admin Kandidat',labels:[]}],suggestions:[]};
  const delay=(kind,answer)=>hold===kind?new Promise(resolve=>window.release=()=>{hold=null;release=null;resolve(answer);}):answer;
  window.data={...passive,zone_membership_review:review};
  panel.hass={connection,user:{id:'fixture',is_admin:false},states:{},entities:{},panels,async callWS(req){
   calls.push(req);
   if(req.type.endsWith('/workspace')){
    if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
    if(req.anchor!==anchor)throw Error('wrong anchor');
    if(req.include_rule_parameters===true){
     if(req.include_zone_membership_review!==true)throw Error('existing Settings readiness request changed');
     return delay('settings',{...passive,presence:'unknown',global_zone_status_ready:true,zone_membership_review:review});
    }
    if(req.include_zone_membership_review===true)return delay('review',missingReview?passive:{...passive,zone_membership_review:review});
    return passive;
   }
   if(req.type==='pilotsuite_single_action/zone_label_membership'){
    if(req.anchor!==anchor||req.entity!==entity)throw Error('wrong member');
    if(req.action==='inspect')return delay('inspect',row);
    if(req.action==='preview'&&req.present===false&&req.revision===row.revision)return delay('preview',{...row,desired:false,preview:'once'});
    if(req.action==='save'&&req.present===false&&req.revision===row.revision&&req.preview==='once'){
     if(hold!=='save')passive.label_membership={truncated:false,items:[]};
     return delay('save',{...row,present:false,revision:'b'.repeat(64)});
    }
   }
   throw Error('unexpected '+JSON.stringify(req));
  }};
  window.role=admin=>{panel.hass={...panel.ha,user:{id:'fixture',is_admin:admin}};};
  window.prepare=()=>panel.showNativeZoneEditor(anchor);
 });
 const host=page.locator('ps-zone-action'),heading=host.getByRole('heading',{name:'Geräte verwalten',level:1,exact:true});
 const open=host.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}),edit=host.getByRole('button',{name:'Tag-Zuordnungen bearbeiten',exact:true});
 const inspect=host.getByRole('button',{name:'Native Tag-Zuordnung prüfen',exact:true}),input=host.getByRole('textbox',{name:'Entität hinzufügen oder Tag-Zuordnung ändern',exact:true});
 const preview=host.getByRole('button',{name:'Entfernen vorbereiten',exact:true}),save=host.getByRole('button',{name:'Tag-Änderung in Home Assistant speichern',exact:true});
 const region=host.getByRole('region',{name:'Entitäten und Zonen-Tags',exact:true});
 const calls=()=>page.evaluate(()=>window.calls.slice()),count=async()=> (await calls()).length;
 const neutral=async()=>{await heading.waitFor();assert.equal(await inspect.count(),0);assert.equal(await save.count(),0);assert.equal(await host.locator('[data-ps-membership-authority]').count(),0);assert.equal(await page.evaluate(()=>history.state?.psNativeHostZone?.section),undefined);};
 const passive=async()=>{await page.evaluate(()=>prepare());await open.click();await region.waitFor();assert.equal(await inspect.count(),0);assert.equal(await host.getByText('Nur Admin Kandidat', {exact:true}).count(),0);};
 const begin=async()=>{
  await passive();const n=await count(),w=await page.evaluate(()=>watches.length);
  assert.deepEqual((await calls()).at(-1),{type:'pilotsuite_single_action/workspace',anchor:'binary_sensor.anchor'});
  await edit.click();await page.waitForFunction(w=>watches.length===w+1,w);
  assert.equal(await count(),n+1);assert.equal(await inspect.count(),0);
  assert.deepEqual((await calls()).at(-1),{type:'pilotsuite_single_action/native_management_watch'});return w;
 };
 const ack=async w=>{await page.evaluate(w=>watches[w].ack(),w);await inspect.waitFor();assert.deepEqual((await calls()).at(-1),{type:'pilotsuite_single_action/workspace',anchor:'binary_sensor.anchor',include_zone_membership_review:true});};
 const choose=async()=>{await input.fill('light.known');await inspect.click();};
 const notice=async w=>page.evaluate(w=>watches[w].notice({invalidated:true}),w);
 const prepareSave=async()=>{await choose();await preview.waitFor();await preview.click();await save.waitFor();};
 await passive();assert.equal(await edit.count(),0);assert.equal(await page.evaluate(()=>watches.length),0);
 await page.evaluate(()=>role(true));assert.equal(await edit.count(),0,'role restore alone does not remount edit UI');
 let w=await begin();const pending=await count();await notice(w);await neutral();await page.evaluate(w=>watches[w].ack(),w);assert.equal(await count(),pending);assert.equal(await inspect.count(),0);
 w=await begin();await page.evaluate(()=>hold='review');await page.evaluate(w=>watches[w].ack(),w);await page.waitForFunction(()=>!!release);
 let held=await count();await notice(w);await neutral();await page.evaluate(()=>release());assert.equal(await count(),held);assert.equal(await inspect.count(),0);
 w=await begin();await page.evaluate(w=>watches[w].reject(Error('denied')),w);await neutral();assert.equal(await page.evaluate(()=>panel.nativeManagementLease===null),true);
 w=await begin();await page.evaluate(()=>missingReview=true);await page.evaluate(w=>watches[w].ack(),w);await page.waitForFunction(()=>panel.nativeManagementLease===null);await neutral();assert.equal(await inspect.count(),0);await page.evaluate(()=>missingReview=false);
 for(const stage of ['inspect','preview','save']){
  w=await begin();await ack(w);
  if(stage==='inspect'){await page.evaluate(()=>hold='inspect');await choose();}
  else if(stage==='preview'){await choose();await preview.waitFor();await page.evaluate(()=>hold='preview');await preview.click();}
  else {await prepareSave();await page.evaluate(()=>hold='save');await save.click();}
  await page.waitForFunction(()=>!!release);held=await count();await notice(w);await neutral();
  if(stage==='save')await host.getByText('Speicherung nicht bestätigt. Bitte Register erneut prüfen, nicht erneut speichern.',{exact:true}).waitFor();
  await page.evaluate(()=>release());assert.equal(await count(),held);assert.equal(await save.count(),0);
 }
 w=await begin();await ack(w);await prepareSave();const oldSave=await save.elementHandle(),before=await count();
 await notice(w);await neutral();await oldSave.evaluate(el=>el.click());assert.equal(await count(),before,'old detached save cannot send');
 await page.evaluate(()=>{role(false);role(true);});assert.equal(await count(),before);assert.equal(await inspect.count(),0);
 // A mounted device edit is not a history destination; passive restore retires
 // even on exact same editor location, with no read or auto rewatch.
 w=await begin();await ack(w);const depth=await page.evaluate(()=>history.length),back=await count();
 await page.evaluate(()=>dispatchEvent(new PopStateEvent('popstate',{state:history.state})));await neutral();assert.equal(await page.evaluate(()=>history.length),depth);assert.equal(await count(),back);
 w=await begin();await ack(w);const hidden=await count();
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});await neutral();assert.equal(await count(),hidden);
 w=await begin();await ack(w);await page.evaluate(()=>hold='inspect');await choose();await page.waitForFunction(()=>!!release);const disconnected=await count();
 await page.evaluate(()=>{originalConnection.connected=false;originalConnection.dispatchEvent(new Event('disconnected'));});
 await host.getByRole('heading',{name:'Verbindung getrennt',exact:true}).waitFor();await page.evaluate(()=>{release();originalConnection.connected=true;originalConnection.dispatchEvent(new Event('ready'));});await neutral();assert.equal(await count(),disconnected);
 // One normal admitted save retains the existing confirmed reload path while
 // the same watch is live; it neither re-arms a watch nor duplicates a read.
 w=await begin();await ack(w);await prepareSave();const successBefore=await count();await save.click();
 await host.getByText('Native Tag-Zuordnung bestätigt. Mitgliederliste neu gelesen.',{exact:true}).waitFor();
 assert.equal(await count(),successBefore+2);assert.equal(await page.evaluate(()=>watches.length),w+1);
 assert.deepEqual((await calls()).slice(successBefore).map(r=>[r.type,r.action??null,r.include_zone_membership_review??null]),[
  ['pilotsuite_single_action/zone_label_membership','save',null],['pilotsuite_single_action/workspace',null,true]]);
 await notice(w);await neutral();assert.equal(await count(),successBefore+2);
 w=await begin();await ack(w);await prepareSave();const catalogSave=await save.elementHandle();await page.evaluate(()=>hold='save');await save.click();await page.waitForFunction(()=>!!release);const revoked=await count();
 await page.evaluate(()=>{panel.hass={...panel.ha,panels:{},user:{id:'fixture',is_admin:false}};});
 await host.getByRole('heading',{name:'Verwaltung nicht verfügbar',level:1,exact:true}).waitFor();await host.getByText('Speicherung nicht bestätigt. Bitte Register erneut prüfen, nicht erneut speichern.',{exact:true}).waitFor();
 await page.evaluate(()=>{release();panel.hass={...panel.ha,panels:originalPanels,user:{id:'fixture',is_admin:true}};});assert.equal(await count(),revoked);assert.equal(await inspect.count(),0);
 // Actual Settings renderer retains the pre-existing scoped request needed
 // for global readiness; membership candidates and edit handlers are never mounted.
 await page.evaluate(()=>void panel.showNativeSettings(anchor));await region.waitFor();
 await host.getByRole('heading',{name:'Globale Lesezugriffe für Automationen',exact:true}).waitFor();
 assert.deepEqual((await calls()).at(-1),{type:'pilotsuite_single_action/workspace',anchor:'binary_sensor.anchor',include_rule_parameters:true,include_zone_membership_review:true,include_existing_timers:true});
 assert.equal(await inspect.count(),0);assert.equal(await edit.count(),0);assert.equal(await host.getByText('Nur Admin Kandidat',{exact:true}).count(),0);assert.equal(await count(),revoked+1);
 // Even a held Settings reply containing the former admin candidate list
 // cannot mount handlers after role change or restore; no data minimization claim.
 await page.evaluate(()=>{hold='settings';void panel.showNativeSettings(anchor);});await page.waitForFunction(()=>!!release);
 const settingsHeld=await count();assert.equal(settingsHeld,revoked+2);
 await page.evaluate(()=>{role(false);release();});await region.waitFor();
 assert.equal(await inspect.count(),0);assert.equal(await edit.count(),0);assert.equal(await host.getByText('Nur Admin Kandidat',{exact:true}).count(),0);
 await catalogSave.evaluate(el=>el.click());await page.evaluate(()=>role(true));
 assert.equal(await count(),settingsHeld);assert.equal(await inspect.count(),0);assert.equal(await save.count(),0);
 assert.equal(await page.evaluate(()=>originalDocument===document&&originalConnection===panel.ha.connection),true);
 assert.equal((await calls()).filter(r=>r.type==='pilotsuite_single_action/zone_label_membership'&&r.action==='save').length,3,'only exact three deliberate simulated saves, no retry');
 console.log(width+': staged Native Devices reader passive, exact ACK before existing review, held ACK/review/inspect/preview/save and catalog/hidden/passive Back withdrawal, no revive/extra read, Settings passive, three explicit simulated saves only (one confirmed reload)');
 await page.close();
}}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
