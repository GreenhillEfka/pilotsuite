'use strict';
// Actual stock HA host, native integration data and HA-owned original modal.
// Supervisor Ingress metadata/transport and actor-attestation HTTP only mocked.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-borrowed-app-host-')),slug='0d79c5e8_pilotsuite';
function start(exe,script,args,prefix){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const out=readline.createInterface({input:child.stdout});
 const wait=(predicate,timeout=150000)=>new Promise((ok,no)=>{
  const clear=()=>{clearTimeout(timer);out.off('line',line);child.off('exit',exit);};
  const exit=()=>{clear();no(Error('fixture exited'));};
  const line=raw=>{if(!raw.startsWith(prefix))return;const payload=JSON.parse(prefix==='PILOTSUITE_PROTOCOL:'?raw.slice(prefix.length):raw);if(predicate(payload)){clear();ok(payload);}};
  const timer=setTimeout(()=>{clear();no(Error('fixture timeout'));},timeout);out.on('line',line);child.once('exit',exit);
 });return {child,wait,ready:wait(row=>!!row.browser||!!row.workspace)};
}
(async()=>{
 const climateMetrics=process.env.PS_BORROWED_CLIMATE_OVERVIEW==='1',optical=climateMetrics||process.env.PS_BORROWED_OPTICAL_OVERVIEW==='1';
 let b;const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-sidebar',climateMetrics?'--native-handoff-app-optical-climate':optical?'--native-handoff-app-optical':'--native-handoff-app'],'PILOTSUITE_PROTOCOL:'),app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,appURL=new URL(ap.workspace),ingress=appURL.pathname;
  assert.equal(data.version,'2026.12.3','single representative pinned Core');
  const out=core.wait(row=>row.handoff_panel==='hidden',10000);core.child.stdin.write(JSON.stringify({operation:'handoff_panel',value:'hidden'})+'\n');assert.equal((await out).visible,false);
  b=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const width=Number(process.env.PROBE_WIDTH||1280);assert([320,1280].includes(width));const c=await b.newContext({viewport:{width,height:900},locale:'en-US',userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Home Assistant/2026.12 Mobile/HomeAssistant, like Safari'}),p=await c.newPage();p.setDefaultTimeout(25000);
  const writes=[],reads=[],auth=[],oauthHTTP=[],childAuthHTTP=[],attests=[],opticalSubs=[],opticalOffs=[],opticalRecorder=[],opticalReplies=new Map();let opticalCoalescedResults=0,opticalWatchStart=null;let currentActor=null,nextSocket=0,preAppAuth=null,appAuthBaseline=null,popups=0;
  p.on('popup',()=>popups++);
  await c.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),socketId=++nextSocket;if(optical)server.onMessage(raw=>{const frame=typeof raw==='string'?JSON.parse(raw):null,rows=Array.isArray(frame)?frame:[frame];for(const r of rows)if(r?.type==='result'&&Number.isSafeInteger(r.id)&&[...opticalSubs,...opticalOffs].some(row=>row.socketId===socketId&&row.id===r.id)){opticalReplies.set(socketId+':'+r.id,{success:r.success===true});if(rows.length>1)opticalCoalescedResults++;}socket.send(raw);});socket.onMessage(raw=>{
    const r=typeof raw==='string'?JSON.parse(raw):null;let result;
    if(r?.type==='supervisor/ingress/session'&&r.slug===slug)result={session:'fixture-only-session'};
    else if(r?.type==='supervisor/ingress/info'&&r.slug===slug)result={name:'Fixture PilotSuite App',slug,state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
    else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
    if(r?.type==='auth')auth.push(socketId); // Never retain token.
    if(r?.type?.startsWith('pilotsuite_single_action/'))reads.push({socketId,type:r.type,anchor:r.anchor??null,...(optical?{optical:r.include_overview_light_summary===true,keys:Object.keys(r).sort()}: {})});
    if(optical&&r?.type==='subscribe_events'&&['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'].includes(r.event_type))opticalSubs.push({socketId,id:r.id,type:r.event_type});
    if(optical&&r?.type==='history/history_during_period')opticalRecorder.push(socketId);
    if(optical&&r?.type==='unsubscribe_events')opticalOffs.push({socketId,id:r.id,subscription:r.subscription});
    if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
       /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(r?.type??''))writes.push({socketId,type:r.type,domain:r.domain??null,service:r.service??null,entity:r.service_data?.entity_id??r.target?.entity_id??null});
    server.send(raw);
   });
  });
  await c.route('**/*',async r=>{
   const request=r.request(),u=new URL(request.url());if(u.origin!==origin)return r.abort();
   if(u.pathname==='/auth/token'||u.pathname==='/auth/authorize'){oauthHTTP.push(u.pathname);try{if(request.frame().parentFrame())childAuthHTTP.push(u.pathname);}catch{/* unowned navigation cannot prove child auth; full counts remain strict */}}
   if(u.pathname===ingress+'api/v1/app-host-session'){
    assert.equal(request.method(),'POST');assert.equal(request.headers()['x-pilotsuite-expected-actor'],currentActor);assert.equal(request.postData(),null);assert.equal(u.search,'');
    assert.equal(request.headers()['x-pilotsuite-open-native'],undefined);if(appAuthBaseline===null){assert(preAppAuth);assert.equal(auth.length,preAppAuth.sockets+1,'only normal owning host reload auth');assert.equal(oauthHTTP.length,preAppAuth.http,'no additional OAuth HTTP');assert.deepEqual(childAuthHTTP,[]);appAuthBaseline={sockets:auth.length,http:oauthHTTP.length,socketId:auth.at(-1)};}
    if(optical&&opticalWatchStart===null)opticalWatchStart=opticalSubs.length;attests.push(true);return r.fulfill({status:200,contentType:'application/json',headers:{'cache-control':'no-store'},body:'{"status":"available"}'});
   }
   if(u.pathname.startsWith(ingress)){
    const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});
   }return r.continue();
  });
  await p.goto(origin+'/profile/general');await p.locator('input[name="username"]').fill(data.browser.username);await p.locator('input[name="password"]').fill(data.browser.password);
  await p.getByRole('button',{name:/^(log in|sign in)$/i}).click();await p.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  currentActor=await p.evaluate(()=>document.querySelector('home-assistant').hass.user.id);preAppAuth={sockets:auth.length,http:oauthHTTP.length};
  await p.goto(origin+'/'+slug);const ha=p.locator('ha-panel-app');await ha.waitFor();const frame=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');
  await frame.locator('body.ps-workspace-ready').waitFor({timeout:60000});const close=frame.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
  const zone=frame.getByRole('button',{name:/^native presence 0/}).first();await zone.waitFor({timeout:60000});
  const panel=frame.locator('#ps-native-workspace ps-zone-action').first();assert(appAuthBaseline&&appAuthBaseline.socketId!==undefined);
  assert.equal(await frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).count(),0);
  assert.deepEqual(await ha.evaluate(app=>{
   const root=document.querySelector('home-assistant'),hass=root.hass;
   window.borrowedHostWitness={root,document,panel:app,connection:hass.connection,socket:hass.connection.socket,actor:hass.user.id,frame:app.shadowRoot.querySelector('iframe')};
   window.borrowedNavEvents=[];window.addEventListener('message',e=>{if(e.data?.type==='home-assistant/navigate')borrowedNavEvents.push(e.data.type);});
   return {visible:hass.panels['pilotsuite-zone']?.show_in_sidebar===true,admin:hass.user.is_admin,open:hass.connection.socket?.readyState===WebSocket.OPEN};
  }),{visible:false,admin:true,open:true});
  const appIdentity=await panel.evaluate(el=>{const w=el.ownerDocument.defaultView;w.borrowedAppWitness={panel:el,document:el.ownerDocument,local:el.ha.connection,actor:el.ha.user.id};return {actor:el.ha.user.id,connected:el.ha.connection.connected,borrowed:el.ha.panelContract.borrowedOriginalOnly,nativeEntry:el.ha.panelContract.nativeEntry,rawHost:el.ha.connection===w.parent.document.querySelector('home-assistant').hass.connection};});
  assert.deepEqual(appIdentity,{actor:currentActor,connected:true,borrowed:true,nativeEntry:false,rawHost:false});
  if(optical){
    const spec=data.optical_overview;assert(spec);const lux=panel.locator('[data-ps-sensor-reading="'+spec.lux+'"]'),cov=panel.locator('[data-ps-sensor-reading="'+spec.coverage+'"]');
    await lux.waitFor({state:'visible'});assert.equal(await lux.count(),1);assert.equal(await lux.textContent(),'150 lx');assert.equal(await cov.count(),2);for(const node of await cov.all())assert.equal(await node.textContent(),'55 %');
    const climateNodes=[];if(climateMetrics){assert(spec.climate);for(const [kind,text] of [['temperature','21,5 °C'],['humidity','53 %']]){const n=panel.locator('[data-ps-sensor-reading="'+spec.climate[kind]+'"]');await n.waitFor({state:'visible'});assert.equal(await n.count(),1);assert.equal(await n.textContent(),text);climateNodes.push(n);}}else assert(!spec.climate);
    assert(await panel.evaluate((el,spec)=>{const a=el.ha.states;return a[spec.lux]===undefined&&a[spec.coverage]===undefined&&Object.values(spec.climate??{}).every(id=>a[id]===undefined);},spec));
    const cards=await panel.evaluate((el,spec)=>[...el.shadowRoot.querySelectorAll('.ps-zone-open')].map(card=>({name:card.querySelector('strong')?.textContent,ids:[...card.querySelectorAll('[data-ps-sensor-reading]')].map(n=>n.dataset.psSensorReading)})),spec);
    const z0=cards.find(r=>/^native presence 0$/i.test(r.name));assert(z0);assert.deepEqual(z0.ids,[]);assert.equal(cards.filter(r=>r.ids.some(id=>id===spec.lux||id===spec.coverage)).length,2);const z1=cards.find(r=>/^native presence 1$/i.test(r.name)),z2=cards.find(r=>/^native presence 2$/i.test(r.name));assert(z1&&z2);assert.deepEqual(z1.ids,[...(climateMetrics?[spec.climate.temperature,spec.climate.humidity]:[]),spec.lux,spec.coverage]);assert.deepEqual(z2.ids,[spec.coverage]);
    for(const node of [lux,...await cov.all(),...climateNodes])assert(await node.evaluate(el=>{const b=el.getBoundingClientRect();return b.width>0&&b.x>=0&&b.right<=innerWidth+.5;}));
    assert.deepEqual(reads.map(r=>[r.type,r.anchor,r.optical]),[['pilotsuite_single_action/workspace_diagnostics',null,false],['pilotsuite_single_action/workspace',null,true]]);assert.deepEqual(reads[1].keys,['id','include_overview_light_summary','type']);
    const ownWatches=opticalSubs.slice(opticalWatchStart).filter(r=>r.socketId===appAuthBaseline.socketId);assert.equal(ownWatches.length,4);assert.deepEqual(ownWatches.map(r=>r.type).sort(),['area_registry_updated','device_registry_updated','entity_registry_updated','label_registry_updated']);assert(ownWatches.every(r=>opticalReplies.get(r.socketId+':'+r.id)?.success===true));
    const step=async value=>{const reply=core.wait(row=>row.borrowed_optical_overview===value,10000);core.child.stdin.write(JSON.stringify({operation:'borrowed_optical_overview',value})+'\n');const got=await reply;assert.equal(got.native_light_calls,0);assert.equal(got.services,0);return got;};
    for(const [mode,expected] of [['changed','151 lx'],['unavailable','Nicht verfügbar'],['unknown','Unbekannt (HA)'],['baseline','150 lx']]){await step(mode);await lux.evaluate((el,text)=>new Promise((resolve,reject)=>{const end=Date.now()+5000;const poll=()=>el.textContent===text?resolve():Date.now()>end?reject(Error('optical actual State did not update')):setTimeout(poll,30);poll();}),expected);assert.equal(reads.length,2);}
    if(climateMetrics){for(const [index,mode,expected] of [[0,'temp_changed','22,2 °C'],[0,'temp_unknown','Unbekannt (HA)'],[0,'temp_restore','21,5 °C'],[1,'humidity_changed','56 %'],[1,'humidity_unavailable','Nicht verfügbar'],[1,'humidity_restore','53 %']]){await step(mode);await climateNodes[index].evaluate((el,text)=>new Promise((resolve,reject)=>{const end=Date.now()+5000;const poll=()=>el.textContent===text?resolve():Date.now()>end?reject(Error('climate actual State did not update')):setTimeout(poll,30);poll();}),expected);assert.equal(reads.length,2);}assert.equal(await lux.textContent(),'150 lx');for(const n of await cov.all())assert.equal(await n.textContent(),'55 %');}
    await step('revoke');await lux.waitFor({state:'detached'});assert.equal(await cov.count(),0);for(const n of climateNodes)await n.waitFor({state:'detached'});const offCurrent=()=>ownWatches.every(r=>opticalOffs.some(off=>off.socketId===r.socketId&&off.subscription===r.id&&opticalReplies.get(off.socketId+':'+off.id)?.success===true));const offDeadline=Date.now()+5000;while(!offCurrent()&&Date.now()<offDeadline)await new Promise(ok=>setTimeout(ok,20));const offAudit={owned:ownWatches.length,offMatched:ownWatches.filter(r=>opticalOffs.some(off=>off.socketId===r.socketId&&off.subscription===r.id)).length,ackSuccess:ownWatches.filter(r=>opticalOffs.some(off=>off.socketId===r.socketId&&off.subscription===r.id&&opticalReplies.get(off.socketId+':'+off.id)?.success===true)).length,ackDenied:ownWatches.filter(r=>opticalOffs.some(off=>off.socketId===r.socketId&&off.subscription===r.id&&opticalReplies.get(off.socketId+':'+off.id)?.success===false)).length,coalescedKnownResults:opticalCoalescedResults};console.log('Optical registry OFF categorical audit:',JSON.stringify(offAudit));assert(offCurrent());
    await step('restore');await p.waitForTimeout(1200);assert.equal(await lux.count(),0);assert.equal(await cov.count(),0);for(const n of climateNodes)assert.equal(await n.count(),0);assert.equal(reads.length,2);assert.deepEqual(writes,[]);assert.deepEqual(opticalRecorder,[]);const audit=await step('audit');assert.equal(audit.registry_events,2);
    assert(await p.evaluate(()=>{const root=document.querySelector('home-assistant'),w=borrowedHostWitness,app=w.panel;return app.isConnected&&root===w.root&&document===w.document&&root.hass.connection===w.connection&&w.connection.socket===w.socket&&w.socket.readyState===WebSocket.OPEN&&root.hass.user.id===w.actor&&app.shadowRoot.querySelector('iframe')===w.frame&&borrowedNavEvents.length===0;}));
    assert(await panel.evaluate(el=>{const w=el.ownerDocument.defaultView.borrowedAppWitness;return w.panel===el&&w.document===el.ownerDocument&&w.local===el.ha.connection&&w.actor===el.ha.user.id&&el.anchor===null;}));
    assert.equal(auth.length,appAuthBaseline.sockets);assert.equal(oauthHTTP.length,appAuthBaseline.http);assert.equal(attests.length,1);assert.equal(popups,0);assert.equal(c.pages().length,1);assert.deepEqual(childAuthHTTP,[]);assert(reads.every(r=>r.socketId===appAuthBaseline.socketId));
    if(climateMetrics)console.log(data.version+' genuine owning climate overview '+width+' PASS: exact configured temperature/humidity alongside direct Lux/shared classless coverage; same typed scope/watch and no additional read, State update/unknown/unavailable and sticky retire');
    console.log(data.version+' genuine owning optical overview '+width+' PASS: exact direct Lux and shared classless coverage, ambiguous other Lux absent, one typed bootstrap and four registry ACK/OFF, actual State update/unknown/unavailable, sticky withdrawal, same actor/socket/doc and zero writes; Supervisor/attestation mocked');await c.close();return;
  }
  const {anchor,light}=data.native[0];await zone.click();await panel.getByRole('heading',{name:/^native presence 0$/}).waitFor();
  const cards=panel.locator('ps-zone-action[data-ps-device-kind="light"]');await cards.first().waitFor();
  // Resolve exact already-mounted entity by embedded scope in actual shared renderer.
  const card=await panel.evaluate((el,{anchor,light})=>{const rows=[...el.shadowRoot.querySelectorAll('ps-zone-action[data-ps-device-kind="light"]')].filter(row=>row.embedded?.anchor===anchor&&row.embedded?.entity===light);if(rows.length!==1)return null;const item=rows[0];item.dataset.psBorrowedFixtureTarget='';return {id:item.embedded.entity,buttons:item.shadowRoot.querySelectorAll('[data-device-command]').length};},{anchor,light});assert.deepEqual(card,{id:light,buttons:0});
  const original=panel.locator('ps-zone-action[data-ps-borrowed-fixture-target]').getByRole('button',{name:/Entitätsdetails:/});await original.waitFor();
  const before=reads.length,beforeAttest=attests.length;await original.click();
  const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');await dialog.waitFor({state:'attached'});
  await p.waitForFunction(id=>{const row=document.querySelector('home-assistant')?.shadowRoot?.querySelector('ha-more-info-dialog');return row&&(row._entityId??row.entityId)===id&&!!row.shadowRoot?.querySelector('ha-adaptive-dialog[open]');},light);
  assert.equal(await modal.evaluate(el=>el._entityId??el.entityId),light);assert.equal(reads.length,before,'opening original must not reread native workspace or issue device command');assert.equal(attests.length,beforeAttest+1);
  assert.deepEqual(writes,[],'opening an original is passive');
  // One deliberate stock UI control, not a PilotSuite command. The isolated
  // Core replaces light.turn_on with an inert exact-target service.
  const control=modal.locator('ha-state-control-toggle ha-control-switch').getByRole('switch');await control.waitFor({state:'visible'});assert.equal(await control.getAttribute('aria-checked'),'false');
  await control.press('Space');await control.waitFor({state:'visible'});await p.waitForFunction(id=>document.querySelector('home-assistant').hass.states[id]?.state==='on',light);
  const audited=core.wait(row=>row.borrowed_original_light_audit===true,10000);core.child.stdin.write('{"operation":"borrowed_original_light_audit"}\n');assert.deepEqual(await audited,{borrowed_original_light_audit:true,calls:1,matching_readback:true,actor_match:true});
  assert.deepEqual(writes,[{socketId:appAuthBaseline.socketId,type:'call_service',domain:'light',service:'turn_on',entity:light}]);
  // Actual same stock modal settings/editor; open and inspect only, no save.
  const settingsLabel=await p.evaluate(()=>document.querySelector('home-assistant').hass.localize('ui.dialogs.more_info_control.settings'));assert(settingsLabel);
  const settings=modal.getByRole('button',{name:settingsLabel,exact:true}).filter({visible:true});await settings.waitFor();assert.equal(await settings.count(),1);await settings.click();
  const editor=modal.locator('ha-more-info-settings entity-registry-settings entity-registry-settings-editor');await editor.waitFor({state:'visible'});assert.equal(await editor.evaluate(el=>el.entry?.entity_id),light);
  const nameInput=editor.locator('ha-input.name'),field=nameInput.locator('wa-input input');await field.waitFor({state:'visible'});assert.equal(await field.count(),1);assert(await field.isEditable());
  const originalEntry=await editor.evaluate(el=>({entity:el.entry?.entity_id,name:el.entry?.name}));
  const priorName=await field.inputValue(),temporaryName=priorName+' fixture unsaved';
  await field.fill(temporaryName);assert.equal(await field.inputValue(),temporaryName);
  await nameInput.evaluate((el,value)=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.value===value?resolve():Date.now()>end?reject(Error('stock editor did not reflect unsaved input')):setTimeout(poll,20);poll();}),temporaryName);
  await field.fill(priorName);assert.equal(await field.inputValue(),priorName);
  await nameInput.evaluate((el,value)=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.value===value?resolve():Date.now()>end?reject(Error('stock editor did not restore original input')):setTimeout(poll,20);poll();}),priorName);
  assert.deepEqual(await editor.evaluate(el=>({entity:el.entry?.entity_id,name:el.entry?.name})),originalEntry);
  const registrySettings=modal.locator('ha-more-info-settings entity-registry-settings');
  const footer=await registrySettings.evaluate(el=>[...el.shadowRoot.querySelectorAll('.buttons > ha-button')].map(button=>({labelMatches:button.textContent.trim()===el.hass.localize('ui.dialogs.entity_registry.editor.update'),disabled:button.disabled===true,visibleBox:!!(button.getBoundingClientRect().width&&button.getBoundingClientRect().height)})));
  console.log('Stock settings footer booleans only (no submit):',JSON.stringify(footer));
  await modal.locator('ha-icon-button-prev[slot=headerNavigationIcon]').click();await modal.locator('ha-more-info-info').waitFor({state:'visible'});await editor.waitFor({state:'detached'});
  const closeOriginal=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();await closeOriginal.waitFor({state:'visible'});await closeOriginal.click();await dialog.waitFor({state:'detached'});
  await p.waitForFunction(()=>!location.search.includes('more-info-entity-id')&&!history.state?.dialog);
  await original.evaluate(el=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.getRootNode().activeElement===el?resolve():Date.now()>end?reject(Error('exact original opener focus not restored')):setTimeout(poll,20);poll();}));
  assert(await p.evaluate(()=>{const root=document.querySelector('home-assistant'),w=borrowedHostWitness,app=w.panel;return app.isConnected&&root===w.root&&document===w.document&&root.hass.connection===w.connection&&w.connection.socket===w.socket&&w.socket.readyState===WebSocket.OPEN&&root.hass.user.id===w.actor&&app.shadowRoot.querySelector('iframe')===w.frame&&borrowedNavEvents.length===0;}));
  assert(await panel.evaluate((el,{anchor,actor})=>{const w=el.ownerDocument.defaultView.borrowedAppWitness;return w.panel===el&&w.document===el.ownerDocument&&w.local===el.ha.connection&&w.actor===actor&&el.ha.connection.connected===true&&el.anchor===anchor;},{anchor,actor:currentActor}));
  assert.equal(new URL(p.url()).pathname,'/'+slug);assert.equal(popups,0);assert.equal(c.pages().length,1);assert.equal(auth.length,appAuthBaseline.sockets);assert.equal(oauthHTTP.length,appAuthBaseline.http);assert.deepEqual(childAuthHTTP,[]);assert.deepEqual(writes,[{socketId:appAuthBaseline.socketId,type:'call_service',domain:'light',service:'turn_on',entity:light}]);
  assert(reads.length>=3&&reads.every(row=>row.socketId===appAuthBaseline.socketId));assert.deepEqual(reads.map(row=>[row.type,row.anchor]),[['pilotsuite_single_action/workspace_diagnostics',null],['pilotsuite_single_action/workspace',null],['pilotsuite_single_action/workspace',anchor]]);
  console.log(data.version+' genuine stock owning App '+width+' (synthetic Companion UA marker): existing host session only, hidden native entry, actual current zone and HA-owned original card, one inert stock control with same actor/context, stock editable name changed locally and reverted without registry write, same App/host document/actor/routed socket, no additional login/popup/native read or other action; trusted Ingress and attestation mocked');
  await c.close();
 }finally{await b?.close();for(const f of [core,app])if(f.child.exitCode===null){f.child.stdin.end();await new Promise(ok=>f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
