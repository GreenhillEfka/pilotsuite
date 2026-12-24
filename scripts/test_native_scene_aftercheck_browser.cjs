'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
try{for(const app of [false,true])for(const width of [320,1280]){
 const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
 const folder=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
 await page.route('http://scene-aftercheck.fixture/**',route=>new URL(route.request().url()).pathname==='/zone.js'?
   route.fulfill({contentType:'text/javascript; charset=utf-8',path:path.join(folder,app?'zone-v27.js':'zone.js')}):
   route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><script src="/zone.js"></script>'}));
 await page.route(url=>url.hostname!=='scene-aftercheck.fixture',route=>{throw Error('unexpected network '+route.request().url());});
 await page.goto('http://scene-aftercheck.fixture/');
 await page.clock.install({time:new Date('2026-12-24T07:40:00Z')});
 await page.clock.pauseAt(new Date('2026-12-24T07:40:01Z'));
 await page.evaluate(app=>{
  const anchor='binary_sensor.anchor',revision='a'.repeat(64),actor={id:'fixture',is_admin:true};
  const panel=document.createElement('ps-zone-action');panel.start=()=>{};panel.offline=false;
  if(app)panel.dataset.pilotAppShell='true';window.panel=panel;
  let connection;
  window.calls=[];window.mode='good';window.hold=false;window.releaseReview=null;window.releaseConfirm=null;window.fixtureHidden=false;
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>fixtureHidden});
  Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>fixtureHidden?'hidden':'visible'});
  window.setHidden=value=>{fixtureHidden=value;document.dispatchEvent(new Event('visibilitychange'));};
  const row=(entity,label,extra)=>({entity,name:label,revision,targets:2,...extra});
  window.scope={anchor,entity:'scene.first',revision};
  const recordId='b'.repeat(32);window.recordId=recordId;
  panel.call=(op,payload)=>{
    calls.push([op,{...payload}]);
    if(op==='scene_preview'){
      const preview={name:payload.entity,proof:'proof-'+payload.entity,targets:2};
      if(payload.observe_aftercheck===true){
        preview.aftercheck_available=mode!=='unsupported';
        if(preview.aftercheck_available)preview.aftercheck_id=mode==='malformed'?'invalid-id':recordId;
      }
      return Promise.resolve(preview);
    }
    if(op==='confirm'){
      if(mode==='pending_confirm')return new Promise(resolve=>window.releaseConfirm=()=>resolve({status:'submitted'}));
      return Promise.resolve({status:mode==='failed'?'unknown':'submitted'});
    }
    if(op==='scene_existing')return Promise.resolve({status:'submitted'});
    if(op==='workspace')return Promise.resolve({scenes:[row('scene.first','First',{aftercheck_preview_supported:false})]});
    if(op==='scene_difference'&&payload.include_scene_aftercheck===true){
      const response={entity:payload.entity,revision,rows:[{entity:'light.one',name:'Arbeitslicht'},{entity:'light.two',name:'Leselicht'}],
       aftercheck:{status:'unknown',coverage:'original_onoff_leaves_only',aftercheck_id:mode==='foreign'?'c'.repeat(32):recordId,
        rows:[{entity:'light.one',status:'reached_currently_target'},{entity:'light.two',status:'unknown'}]}};
      if(mode==='collecting')response.aftercheck={status:'collecting',aftercheck_id:recordId};
      if(mode==='duplicate')response.aftercheck.rows[1]={entity:'light.one',status:'reached_then_changed'};
      if(mode==='wrong_scene')response.entity='scene.foreign';
      if(mode==='then_changed'){response.aftercheck.rows[1].status='reached_then_changed';response.aftercheck.status='observed';}
      if(hold)return new Promise(resolve=>window.releaseReview=()=>resolve(response));
      return Promise.resolve(response);
    }
    throw Error('unexpected operation '+op);
  };
  document.body.append(panel);
  window.reset=(kind='normal')=>{
    panel.sceneAftercheckFlow?.clear();panel.shadowRoot.replaceChildren();panel.seq++;
    connection=Object.assign(new EventTarget(),{connected:true});
    panel.ha={user:actor,connection,states:{},entities:{},panels:{}};
    panel.anchor=anchor;panel.room=null;panel.nativeView=null;panel.rulesAnchor=null;panel.offline=false;
    mode='good';hold=false;releaseReview=null;releaseConfirm=null;fixtureHidden=false;calls=[];
    const first=row('scene.first','First',kind==='old'?{}:kind==='dashboard'?{from_dashboard:true,view:'fixture',aftercheck_preview_supported:true}:
      kind==='dry'?{dry_only:true,aftercheck_preview_supported:true}:kind==='copy'?{copy:true,aftercheck_preview_supported:true}:{aftercheck_preview_supported:true});
    panel.mountScene(anchor,first,panel.seq);
    if(kind==='normal')panel.mountScene(anchor,row('scene.second','Second',{aftercheck_preview_supported:true}),panel.seq);
  };
  window.withdrawRegistry=()=>{panel.hass={...panel.ha,entities:{}};};
  window.withdrawActor=()=>{panel.hass={...panel.ha,user:{id:'other',is_admin:true}};};
  window.disconnect=()=>{connection.connected=false;connection.dispatchEvent(new Event('disconnected'));};
  window.reset();
 },app);
 const read=()=>page.evaluate(()=>calls);
 const reset=async(kind='normal')=>page.evaluate(kind=>reset(kind),kind);
 const card=()=>page.locator('section.ps-device-frame').filter({has:page.getByRole('heading',{name:'First',exact:true})});
 const open=()=>card().getByRole('button',{name:'Szenenvorschau öffnen: First',exact:true}).click();
 const yes=()=>card().getByRole('button',{name:'Jetzt starten',exact:true}).click();
 const review=()=>card().getByRole('button',{name:'Ergebnis prüfen',exact:true});
 const result=()=>card().locator('[data-ps-scene-aftercheck]');
 const advance=ms=>page.clock.runFor(ms);
 const scope=await page.evaluate(()=>window.scope),id=await page.evaluate(()=>recordId);
 const expected=[['scene_preview',{...scope,observe_aftercheck:true}],['confirm',{proof:'proof-scene.first'}]];
 await open();assert.deepEqual(await read(),expected.slice(0,1));
 await yes();assert.deepEqual(await read(),expected);
 assert.equal(await review().isDisabled(),true);
 await advance(1999);assert.equal(await review().isDisabled(),true);assert.deepEqual(await read(),expected);
 await advance(1);assert.equal(await review().isEnabled(),true);
 await review().click();
 await result().getByText(/Arbeitslicht: Ziel im kurzen HA-Beobachtungsfenster erreicht/).waitFor();
 await result().getByText('Leselicht: Nicht belegt',{exact:true}).waitFor();
 assert.deepEqual(await read(),[...expected,['scene_difference',{...scope,include_scene_aftercheck:true,aftercheck_id:id}]]);
 assert.equal(await review().isDisabled(),true);
 await review().evaluate(el=>el.dispatchEvent(new Event('click')));assert.equal((await read()).length,3);
 await advance(58000);assert.equal(await result().count(),0);
 // Delayed successful submission: the observer begins during confirm.
 // Clicking after two seconds from the original click is not enough.
 await reset();await page.evaluate(()=>mode='pending_confirm');await open();await yes();await page.waitForFunction(()=>!!releaseConfirm);
 await advance(5000);assert.equal(await review().count(),0);assert.deepEqual(await read(),expected);
 await page.evaluate(()=>releaseConfirm());await review().waitFor();assert.equal(await review().isDisabled(),true);
 await advance(1999);assert.equal(await review().isDisabled(),true);assert.deepEqual(await read(),expected);
 await advance(1);assert.equal(await review().isEnabled(),true);
 await review().click();await result().getByText(/Arbeitslicht: Ziel im kurzen HA-Beobachtungsfenster erreicht/).waitFor();
 assert.deepEqual(await read(),[...expected,['scene_difference',{...scope,include_scene_aftercheck:true,aftercheck_id:id}]]);
 await advance(53000);assert.equal(await result().count(),0);
 // A late successful receipt never extends the original sixty-second cap.
 await reset();await page.evaluate(()=>mode='pending_confirm');await open();await yes();await page.waitForFunction(()=>!!releaseConfirm);
 await advance(58000);await page.evaluate(()=>releaseConfirm());
 await card().getByText(/Nachkontrolle nicht mehr im Zeitfenster möglich/).waitFor();
 assert.equal(await review().count(),0);assert.deepEqual(await read(),expected);
 await reset();await page.evaluate(()=>mode='pending_confirm');await open();await yes();await page.waitForFunction(()=>!!releaseConfirm);
 await advance(57000);await page.evaluate(()=>releaseConfirm());await review().waitFor();
 await advance(2000);assert.equal(await review().isEnabled(),true);
 await advance(1000);assert.equal(await review().count(),0);assert.deepEqual(await read(),expected);
 // Missing/unsupported/malformed observer data do not retry or arm old path.
 for(const mode of ['unsupported','malformed']){
  await reset();await page.evaluate(mode=>window.mode=mode,mode);await open();
  await card().getByText(/Nachkontrolle nicht verfügbar/).waitFor();await yes();
  assert.equal(await result().count(),0);assert.deepEqual(await read(),expected);
 }
 await reset('old');await open();await yes();assert.deepEqual(await read(),[['scene_preview',scope],expected[1]]);
 await reset('copy');await open();await yes();assert.deepEqual(await read(),[['scene_preview',scope],expected[1]]);
 await reset('dashboard');await card().getByRole('button',{name:'Szene starten: First'}).click();
 assert.deepEqual(await read(),[['scene_existing',{...scope,view:'fixture',execute:true}]]);
 await reset('dry');assert.equal(await card().getByRole('button',{name:/Szenenvorschau öffnen|Szene starten/}).count(),0);
 assert.deepEqual(await read(),[]);
 // Cancel, failed submit, superseded preview and no automatic result read.
 await reset();await open();await card().getByRole('button',{name:'Abbrechen'}).click();
 await advance(60000);assert.deepEqual(await read(),expected.slice(0,1));assert.equal(await result().count(),0);
 await reset();await page.evaluate(()=>mode='failed');await open();await yes();
 await card().getByText(/Auftrag nicht bestätigt/).waitFor();assert.equal(await card().getByRole('button',{name:'Szenenvorschau öffnen: First'}).isDisabled(),true);
 await advance(60000);
 assert.deepEqual(await read(),expected);assert.equal(await result().count(),0);
 await reset();await page.evaluate(()=>mode='pending_confirm');await open();await yes();await page.waitForFunction(()=>!!releaseConfirm);
 await page.evaluate(()=>setHidden(true));assert.equal(await card().getByRole('button',{name:'Szenenvorschau öffnen: First'}).isDisabled(),true);
 await page.evaluate(()=>{releaseConfirm();setHidden(false);});await advance(60000);
 assert.deepEqual(await read(),expected);assert.equal(await result().count(),0);
 await reset();await open();await page.getByRole('button',{name:'Szenenvorschau öffnen: Second'}).click();
 assert.equal(await card().getByRole('button',{name:'Jetzt starten',exact:true}).count(),0);assert.equal((await read()).length,2);
 // Foreign/malformed/collecting receipt is neutral, never repeated.
 for(const mode of ['foreign','collecting','duplicate','wrong_scene']){
  await reset();await page.evaluate(mode=>window.mode=mode,mode);await open();await yes();await advance(2000);await review().click();
  await result().getByText('Nachkontrolle nicht bestätigt. Keine automatische Wiederholung.',{exact:true}).waitFor();
  assert.equal(await result().locator('li').count(),0);assert.equal((await read()).length,3);
 }
 await reset();await page.evaluate(()=>mode='then_changed');await open();await yes();await advance(2000);
 // Wall-clock jump does not alter monotonic deadline.
 await page.clock.setSystemTime(new Date('2026-12-22T01:00:00Z'));await review().click();
 await result().getByText('Leselicht: Ziel beobachtet, danach geändert',{exact:true}).waitFor();
 // The ready control disappears on scope loss and no late response renders.
 for(const method of ['withdrawRegistry','withdrawActor','disconnect','hide','card','draw','expiry']){
  await reset();await open();await yes();await advance(2000);
  await page.evaluate(()=>{hold=true;});await review().click();await page.waitForFunction(()=>!!releaseReview);
  if(method==='expiry')await advance(58000);
  else await page.evaluate(method=>{
    if(method==='hide')setHidden(true);
    else if(method==='card'){panel.shadowRoot.querySelector('section.ps-device-frame').remove();panel.sceneAftercheckFlow?.sync();}
    else if(method==='draw')panel.draw('Neue Ansicht','Fixture');
    else window[method]();
  },method);
  await page.evaluate(()=>releaseReview());
  await page.evaluate(()=>Promise.resolve());
  assert.equal(await result().count(),0,method);
  assert.equal(await page.evaluate(()=>panel.sceneAftercheckFlow===null),true,method);
  assert.equal((await read()).length,3);
 }
 // No result query after expiry even if client stays on card.
 await reset();await open();await yes();await advance(60000);
 assert.equal(await review().count(),0);assert.deepEqual(await read(),expected);
 assert.equal(page.context().pages().length,1);
 console.log((app?'App':'Native')+' '+width+': exact optional scene preview/confirm/one explicit 2–60s receipt, monotonic expiry, default/dry/dashboard/copy unchanged, stale/cancel/foreign/unknown fail closed, no retry/poll');
 await page.close();
}}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
