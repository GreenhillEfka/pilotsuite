'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
// Exact controller functions with only unrelated App shell services stubbed.
// The scene UI and selected panel are the existing real renderer.
const workspace=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const utilitySource=workspace.slice(workspace.indexOf(' function openAppUtility('),workspace.indexOf(' const toggle=B('));
const navigateSource=workspace.slice(workspace.indexOf(' function navigate(next,'),workspace.indexOf(' function route(hash)'));
const retirementSource=workspace.slice(workspace.indexOf(' function retireBorrowedFacade('),workspace.indexOf(' function beginBorrowedHost('))+workspace.slice(workspace.indexOf(' function retireDirectOriginal('),workspace.indexOf(' function enableDirectAppOverview('))+workspace.slice(workspace.indexOf(' const directStockRuleRoute='),workspace.indexOf(' async function nativeAvailability('));
assert(retirementSource.includes('directOriginalOperation=null')&&retirementSource.includes('borrowedGeneration++')&&retirementSource.includes(' function directSettingsReturnOwner(')&&retirementSource.includes(' function retireAppStockOwner('));
assert(utilitySource.includes('nativePanel?.pauseBrainActivity?.()')&&navigateSource.includes('nativeHost.hidden=true'));
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const comparisonOnly=process.argv.includes('--preview-comparison');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
try{for(const app of [false,true])for(const width of [320,1280]){
 const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
 const folder=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
 await page.route('http://scene-aftercheck.fixture/**',route=>new URL(route.request().url()).pathname==='/zone.js'?
   route.fulfill({contentType:'text/javascript; charset=utf-8',path:path.join(folder,app?'zone-v27.js':'zone.js')}):
   new URL(route.request().url()).pathname==='/pilotsuite-single-action/wiki-v1.js'?
   route.fulfill({contentType:'text/javascript',body:"customElements.define('ps-native-wiki',class extends HTMLElement{});"}):
   route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><script src="/zone.js"></script>'}));
 await page.route(url=>url.hostname!=='scene-aftercheck.fixture',route=>{throw Error('unexpected network '+route.request().url());});
 await page.goto('http://scene-aftercheck.fixture/');
 await page.clock.install({time:new Date('2026-12-24T07:40:00Z')});
 await page.clock.pauseAt(new Date('2026-12-24T07:40:01Z'));
 await page.evaluate(({app,comparisonOnly})=>{
  const anchor='binary_sensor.anchor',revision='a'.repeat(64),actor={id:'fixture',is_admin:true};
  const panel=document.createElement('ps-zone-action');panel.start=()=>{};panel.offline=false;
  if(app)panel.dataset.pilotAppShell='true';window.panel=panel;
  let connection;
  window.calls=[];window.mode='good';window.hold=false;window.releaseReview=null;window.releaseConfirm=null;window.fixtureHidden=false;
  window.holdPreview=false;window.releasePreview=null;window.comparisonRetire=null;
  window.wire=[];window.watchHooks=new Set();window.watchMode='ready';window.releaseWatch=null;window.oldWatch=null;
  const subscribeWatch=(reference,notify)=>{
    if(JSON.stringify(Object.keys(reference).sort())!==JSON.stringify(['aftercheck_id','anchor','entity','revision']))throw Error('wrong watch shape');
    if(reference.anchor!==anchor||reference.entity!=='scene.first'||reference.revision!==revision||reference.aftercheck_id!=='b'.repeat(32))
      throw Error('wrong watch identity');
    wire.push('watch');watchHooks.add(notify);oldWatch=notify;
    const remove=()=>{watchHooks.delete(notify);wire.push('stop');};
    const ack=()=>{wire.push('ack');return remove;};
    if(watchMode==='deny'){remove();return Promise.reject(Error('watch denied'));}
    if(watchMode==='held')return new Promise(resolve=>window.releaseWatch=()=>resolve(ack()));
    return Promise.resolve(ack());
  };
  const appWatch=(reference,notify)=>{
    let stopped=false,remove=null;
    const stop=()=>{if(stopped)return;stopped=true;remove?.();};
    const ready=subscribeWatch(reference,()=>{if(!stopped){stop();notify();}}).then(fn=>{
      if(stopped){fn();return false;}remove=fn;return true;
    },()=>{stop();return false;});
    return {ready,stop};
  };
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>fixtureHidden});
  Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>fixtureHidden?'hidden':'visible'});
  window.setHidden=value=>{fixtureHidden=value;document.dispatchEvent(new Event('visibilitychange'));};
  const row=(entity,label,extra)=>({entity,name:label,revision,targets:2,...extra});
  window.scope={anchor,entity:'scene.first',revision};
  const recordId='b'.repeat(32);window.recordId=recordId;
  panel.call=(op,payload)=>{
    calls.push([op,{...payload}]);wire.push(op);
    if(op==='scene_preview'){
      const preview={name:payload.entity,proof:'proof-'+payload.entity,targets:2};
      if(payload.observe_aftercheck===true){
        preview.aftercheck_available=mode!=='unsupported';
        if(preview.aftercheck_available)preview.aftercheck_id=mode==='malformed'?'invalid-id':recordId;
      }
      if(comparisonOnly){
        preview.comparison={entity:payload.entity,revision,rows:[
          {entity:'light.one',name:'Arbeitslicht',status:'changed',current:{state:'on',brightness:128},target:{state:'off'}},
          {entity:'light.two',name:'Leselicht',status:'unknown',current:null,target:{state:'on'}}]};
        if(mode==='old-comparison')delete preview.comparison;
        if(mode==='wrong-comparison')preview.comparison.revision='b'.repeat(64);
        if(mode==='duplicate-comparison')preview.comparison.rows[1]={...preview.comparison.rows[0]};
        if(holdPreview)return new Promise(resolve=>window.releasePreview=()=>resolve(preview));
      }
      return Promise.resolve(preview);
    }
    if(op==='confirm'){
      if(mode==='pending_confirm')return new Promise(resolve=>window.releaseConfirm=()=>resolve({status:'submitted'}));
      return Promise.resolve({status:mode==='failed'?'unknown':'submitted'});
    }
    if(op==='scene_existing')return Promise.resolve({status:'submitted'});
    if(op==='workspace')return Promise.resolve({scenes:[row('scene.first','First',{aftercheck_watch_supported:false})]});
    if(op==='scene_difference'&&payload.include_scene_aftercheck===true){
      const response={entity:payload.entity,revision,rows:[{entity:'light.one',name:'Arbeitslicht'},{entity:'light.two',name:'Leselicht'}],
       aftercheck:{status:'unknown',coverage:'original_onoff_leaves_only',aftercheck_id:mode==='foreign'?'c'.repeat(32):recordId,
        rows:[{entity:'light.one',status:'reached_currently_target'},{entity:'light.two',status:'unknown'}]}};
      if(mode==='collecting')response.aftercheck={status:'collecting',aftercheck_id:recordId};
      if(mode==='duplicate')response.aftercheck.rows[1]={entity:'light.one',status:'reached_then_changed'};
      if(mode==='wrong_scene')response.entity='scene.foreign';
      if(mode==='then_changed'){response.aftercheck.rows[1].status='reached_then_changed';response.aftercheck.status='observed';}
      if(mode==='unknown_all_reached')response.aftercheck.rows[1].status='reached_then_changed';
      if(mode==='observed_with_unknown')response.aftercheck.status='observed';
      if(mode==='all_unknown')response.aftercheck.rows[0].status='unknown';
      if(hold)return new Promise(resolve=>window.releaseReview=()=>resolve(response));
      return Promise.resolve(response);
    }
    throw Error('unexpected operation '+op);
  };
  document.body.append(panel);
  window.reset=(kind='normal')=>{
    if(comparisonOnly)panel.withdrawDepartureScope();
    panel.sceneAftercheckFlow?.clear();panel.disposeBrain?.();panel.disposeBrain=null;panel.shadowRoot.replaceChildren();panel.seq++;
    connection=Object.assign(new EventTarget(),{connected:true,subscribeMessage:(notify,{type,...reference},options)=>{
      if(type!=='pilotsuite_single_action/scene_aftercheck_watch'||options.resubscribe!==false||options.preCheck()!==true)
        throw Error('wrong native watch options');
      return subscribeWatch(reference,notify);
    }});
    panel.ha={user:actor,connection,states:{},entities:{},panels:{},...(app?{watchSceneAftercheck:appWatch}:{})};
    panel.anchor=anchor;panel.room=null;panel.nativeView=null;panel.rulesAnchor=null;panel.offline=false;
    mode='good';hold=false;releaseReview=null;releaseConfirm=null;fixtureHidden=false;calls=[];
    holdPreview=false;releasePreview=null;comparisonRetire=null;
    wire=[];watchHooks.clear();watchMode='ready';releaseWatch=null;oldWatch=null;
    const first=row('scene.first','First',kind==='comparison'?{}:kind==='old'?{aftercheck_preview_supported:true}:kind==='no-watch'?{aftercheck_watch_supported:true}:kind==='dashboard'?{from_dashboard:true,view:'fixture',aftercheck_watch_supported:true}:
      kind==='dry'?{dry_only:true,aftercheck_watch_supported:true}:kind==='copy'?{copy:true,aftercheck_watch_supported:true}:{aftercheck_watch_supported:true});
    if(kind==='no-watch'){if(app)delete panel.ha.watchSceneAftercheck;else delete connection.subscribeMessage;}
    if(kind==='comparison'){
      panel.ha.panelContract={mode:'native',legacy:false};
      let live=true,taken=false,retire=null;
      const appScope={active:()=>live,taken:()=>taken,take:fn=>{if(!live||taken)return false;taken=true;retire=fn;return true;},
        sync(){},dispose(){if(!live)return;live=false;retire?.();}};
      window.comparisonRetire=()=>appScope.dispose();
      const scope=panel.ordinarySavedSceneDryScope({scenes:[first]},()=>true,appScope);
      panel.mountScene(anchor,first,panel.seq,panel.shadowRoot,{ordinaryDryCurrent:scope?.(first)});
    }else panel.mountScene(anchor,first,panel.seq);
    if(kind==='normal')panel.mountScene(anchor,row('scene.second','Second',{aftercheck_watch_supported:true}),panel.seq);
  };
  window.withdrawRegistry=()=>{panel.hass={...panel.ha,entities:{}};};
  window.withdrawActor=()=>{panel.hass={...panel.ha,user:{id:'other',is_admin:true}};};
  window.disconnect=()=>{connection.connected=false;connection.dispatchEvent(new Event('disconnected'));};
  window.reset();
 },{app,comparisonOnly});
 if(app)await page.evaluate(({utilitySource,navigateSource,retirementSource})=>{
  window.sceneShellController=new Function('nativePanel',`
   let appUtility=null,view='native-scenes',directOriginalOperation=null,borrowedGeneration=0,pendingDirectOverview=null,borrowedPending=null,nativeConnecting=null;
   // This is the legacy renderer lifecycle fixture, not a direct stock owner.
   let appStockAttempt=null,appStockDenied=false,appStockStarted=false,appStockSettingsReturn=null,directMiniPoseOffer=null;
   let borrowedSettingsReturn=null,appRulesChooser=null;
   const noOwner=()=>{throw Error('scene lifecycle fixture cannot acquire an owner');};
   const directStockHost=noOwner,borrowedHost=noOwner;
   const localUtilities=true,appUtilityRoutes={dokumentation:'Dokumentation'},nativeBase=location.origin+'/';
   const settingsMaintenanceLinks=new Map(),nativeRoutes={'native-scenes':'rules'},ingressNative=true;
   const E=(tag,text='',css='')=>{const el=document.createElement(tag);el.textContent=text;el.className=css;return el;};
   const B=(label,click)=>{const el=E('button',label);el.onclick=click;return el;};
   const sidebar=E('nav'),main=E('main'),nativeHost=nativePanel,context=E('div'),cockpit=E('div'),setup=E('div'),docs=E('div'),subtitle=E('p');
   const title=E('h1'),prefs={},names={config:'Einstellungen'},canonical=true,operatorPreview=false,connectionSection=null,productEvidence=false;
   const M={primaryView:next=>next},els=new Map(),$=key=>{if(!els.has(key))els.set(key,E('div'));return els.get(key);};
   const cancelNativeRecovery=()=>{},clearStockView=()=>{},nativeFacade={},updateSwaggerHandoff=()=>{},updateMaintenanceAttestation=()=>{};
   const updateSceneEditorHandoff=()=>{},updateConnectionSettings=()=>{},clearNativeZoneSidebar=()=>{},clearGraphReturn=()=>{},savePrefs=()=>{},say=()=>{},render=()=>{},dirty=()=>false;
   const markNativeRoute=next=>{view=next;},markNativeZoneSidebar=()=>{},openNativeView=()=>{},nativeLocation=()=>null;
   const returnFromAppUtility=()=>closeAppUtility(),closeAppUtility=()=>{appUtility?.dialog.remove();appUtility=null;};
   const zoneHistory=()=>({}),openNativeSwagger=()=>{};
   ${retirementSource}
   ${utilitySource}
   ${navigateSource}
   return {utility:()=>openAppUtility('dokumentation',document.body,{push:false}),leave:()=>navigate('config',{hash:false})&&view==='config'&&nativeHost.hidden,
           returned:()=>{closeAppUtility();return navigate('native-scenes',{hash:false})&&view==='native-scenes'&&!nativeHost.hidden;},isUtilityOpen:()=>!!appUtility?.dialog.open};
  `)(panel);
 },{utilitySource,navigateSource,retirementSource});
 const read=()=>page.evaluate(()=>calls);
 const watchWire=()=>page.evaluate(()=>wire.slice());
 const reset=async(kind='normal')=>page.evaluate(kind=>reset(kind),kind);
 const card=()=>page.locator('section.ps-device-frame').filter({has:page.getByRole('heading',{name:'First',exact:true})});
 const open=()=>card().getByRole('button',{name:'Szenenvorschau öffnen: First',exact:true}).click();
 const yes=()=>card().getByRole('button',{name:'Jetzt starten',exact:true}).click();
 const review=()=>card().getByRole('button',{name:'Ergebnis prüfen',exact:true});
 const result=()=>card().locator('[data-ps-scene-aftercheck]');
 const advance=ms=>page.clock.runFor(ms);
 // Count only this mounted scene flow's scheduled wake callback, scoped to
 // a synchronous batch of real HA setter feeds under the existing fake clock.
 const unchangedFeeds=async phase=>{
  const counts=await page.evaluate(()=>{
   const flow=panel.sceneAftercheckFlow;if(!flow?.current())throw Error('scene authority not current');
   const originalSet=window.setTimeout,originalClear=window.clearTimeout,ids=new Set();
   let sets=0,clears=0;
   window.setTimeout=function(fn,...args){
    const id=originalSet.call(this,fn,...args);
    if(fn===flow.sync||fn.name==='sceneAftercheckWake'){ids.add(id);sets++;}
    return id;
   };
   window.clearTimeout=function(id){if(ids.delete(id))clears++;return originalClear.call(this,id);};
   try{
    for(let i=0;i<100;i++){panel.hass={...panel.ha,states:panel.ha.states};if(panel.sceneAftercheckFlow!==flow||!flow.current())throw Error('unchanged authority withdrawn');}
    return {sets,clears};
   }finally{window.setTimeout=originalSet;window.clearTimeout=originalClear;}
  });
  console.log((app?'App':'Native')+' '+width+' scene unchanged feed timer '+phase,JSON.stringify(counts));
  assert.deepEqual(counts,{sets:0,clears:0},phase+' should retain the existing absolute wake');
 };
 const scope=await page.evaluate(()=>window.scope),id=await page.evaluate(()=>recordId);
 const expected=[['scene_preview',{...scope,observe_aftercheck:true}],['confirm',{proof:'proof-scene.first'}]];
 if(comparisonOnly){
  const comparison=()=>card().locator('.ps-scene-confirm details[data-ps-scope-dry]');
  const commandGroup=()=>card().locator('.ps-scene-confirm');
  const cancel=()=>card().getByRole('button',{name:'Abbrechen',exact:true}).click();
  const onlyPreview=()=>read().then(actual=>assert.deepEqual(actual,[['scene_preview',scope]]));
  const neutral=async()=>{
   await comparison().getByText('Soll-Ist-Abgleich nicht bestätigt. Keine Gerätewirkung belegt.',{exact:true}).waitFor();
   assert.equal(await comparison().locator('li').count(),0);
   assert.equal(await comparison().getByText(/Arbeitslicht|Leselicht/).count(),0);
   assert.equal(await commandGroup().getByRole('button',{name:'Jetzt starten',exact:true}).count(),1,'existing proof confirmation remains distinct');
   await onlyPreview();
  };
  const visible=async()=>{
   await comparison().getByText('Arbeitslicht: Ein · 50 % → Aus · Weicht vom Ziel ab',{exact:true}).waitFor();
   await comparison().getByText('Leselicht: Nicht vergleichbar → Ein · Nicht vergleichbar',{exact:true}).waitFor();
   await comparison().getByText('Momentaufnahme: Ist → Szenenziel. Noch nicht gestartet; keine Gerätewirkung belegt.',{exact:true}).waitFor();
   assert.equal(await comparison().locator('li').count(),2);await onlyPreview();
  };
  const retire=method=>page.evaluate(method=>{
   if(method==='hidden'){setHidden(true);setHidden(false);}
   else if(method==='pagehide')dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
   else if(method==='map'){const map=panel.ha.entities;panel.hass={...panel.ha,entities:undefined};panel.hass={...panel.ha,entities:map};}
   else if(method==='role'){const user=panel.ha.user;panel.hass={...panel.ha,user:{...user,is_admin:false}};panel.hass={...panel.ha,user};}
   else if(method==='watch')comparisonRetire();
   else throw Error('unexpected retirement');
  },method);
  await reset('comparison');await open();await visible();await cancel();assert.equal(await commandGroup().count(),0);await onlyPreview();
  for(const mode of ['old-comparison','wrong-comparison','duplicate-comparison']){
   await reset('comparison');await page.evaluate(mode=>window.mode=mode,mode);await open();await neutral();await cancel();await onlyPreview();
  }
  for(const method of ['hidden','pagehide','map','role',...(app?['watch']:[])])for(const stage of ['held','mounted']){
   await reset('comparison');if(stage==='held')await page.evaluate(()=>holdPreview=true);
   await open();
   if(stage==='held')await page.waitForFunction(()=>!!releasePreview);else await visible();
   await retire(method);if(stage==='held')await page.evaluate(()=>releasePreview());
   await neutral();
   await page.evaluate(()=>{setHidden(false);dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
   await neutral();await cancel();await onlyPreview();
   assert.equal(await card().locator('details[data-ps-scope-dry]').count(),0,'operation comparison/marker removed after cancel');
  }
  await reset('comparison');await open();await visible();await advance(10000);assert.equal(await commandGroup().count(),0);await onlyPreview();
  assert.equal(await card().locator('details[data-ps-scope-dry]').count(),0);
  assert.deepEqual(await watchWire(),['scene_preview']);assert.equal(page.context().pages().length,1);
  console.log((app?'App':'Native')+' '+width+' PASS synthetic mounted scene confirmation current→target, unknown neutral, held/mounted hidden/pagehide/map/role'+(app?'/existing witness':'')+' retirement, explicit fresh read only, no command/watch/extra read');await page.close();continue;
 }
 await open();assert.deepEqual(await read(),expected.slice(0,1));
 await unchangedFeeds('preview/confirm');assert.deepEqual(await read(),expected.slice(0,1));
 await yes();assert.deepEqual(await read(),expected);
 assert.equal(await review().isDisabled(),true);
 await unchangedFeeds('waiting');assert.deepEqual(await read(),expected);
 await advance(1999);assert.equal(await review().isDisabled(),true);assert.deepEqual(await read(),expected);
 await advance(1);assert.equal(await review().isEnabled(),true);
 await unchangedFeeds('ready');assert.deepEqual(await read(),expected);
 assert.deepEqual(await watchWire(),['scene_preview','confirm'],'no automatic watch or review');
 await review().click();
 await result().getByText(/Arbeitslicht: Ziel im kurzen HA-Beobachtungsfenster erreicht/).waitFor();
 await result().getByText('Leselicht: Nicht belegt',{exact:true}).waitFor();
 assert.deepEqual(await read(),[...expected,['scene_difference',{...scope,include_scene_aftercheck:true,aftercheck_id:id}]]);
 assert.equal(await review().isDisabled(),true);
 assert.deepEqual(await watchWire(),['scene_preview','confirm','watch','ack','scene_difference']);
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
 await reset('no-watch');await open();await yes();assert.deepEqual(await read(),[['scene_preview',scope],expected[1]]);
 assert.equal(await result().count(),0);assert.deepEqual(await watchWire(),['scene_preview','confirm']);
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
 // The server aggregate relation is an iff, in both directions. No
 // contradictory row evidence may reach the rendered positive labels.
 for(const mode of ['unknown_all_reached','observed_with_unknown']){
  await reset();await page.evaluate(mode=>window.mode=mode,mode);await open();await yes();await advance(2000);
  assert.deepEqual(await watchWire(),['scene_preview','confirm'],'no proactive observation request');
  await review().click();
  await result().getByText('Nachkontrolle nicht bestätigt. Keine automatische Wiederholung.',{exact:true}).waitFor();
  assert.equal(await result().locator('li').count(),0);
  assert.equal(await result().getByText(/Ziel .*erreicht|Ziel beobachtet/).count(),0);
  assert.equal(await review().isDisabled(),true);
  assert.deepEqual(await read(),[...expected,['scene_difference',{...scope,include_scene_aftercheck:true,aftercheck_id:id}]]);
  assert.deepEqual(await watchWire(),['scene_preview','confirm','watch','ack','scene_difference','stop']);
  await review().evaluate(el=>el.dispatchEvent(new Event('click')));
  await advance(58000);assert.equal(await result().count(),0);
  assert.equal((await read()).length,3);assert.deepEqual(await watchWire(),['scene_preview','confirm','watch','ack','scene_difference','stop']);
 }
 await reset();await page.evaluate(()=>mode='all_unknown');await open();await yes();await advance(2000);await review().click();
 await result().getByText('Arbeitslicht: Nicht belegt',{exact:true}).waitFor();
 await result().getByText('Leselicht: Nicht belegt',{exact:true}).waitFor();
 assert.equal(await result().locator('li').count(),2);assert.equal(await result().getByText(/Ziel .*erreicht|Ziel beobachtet/).count(),0);
 assert.deepEqual(await read(),[...expected,['scene_difference',{...scope,include_scene_aftercheck:true,aftercheck_id:id}]]);
 assert.deepEqual(await watchWire(),['scene_preview','confirm','watch','ack','scene_difference']);
 await advance(58000);assert.equal(await result().count(),0);
 console.log((app?'App':'Native')+' '+width+' scene reciprocal aggregate contradictions rejected; valid all-unknown retained; exact ACK/read/stop and no retry');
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
 // Same-mounted lifecycle: ordinary page transitions withdraw both visible
 // evidence and a held receipt, without depending on visibility or actor change.
 // The actual Mini pause hook is installed with an unavailable graph authority
 // (no graph read), then called exactly as the App utility does.
 for(const method of ['pagehide','persisted-pageshow',...(app?['utility-pause','app-controller-utility','app-controller-leave']:['native-utility'])])for(const state of ['displayed','held']){
  await reset();
  if(method==='utility-pause')await page.evaluate(()=>{
    panel.mountNativeMiniBrain(scope.anchor,{},panel.seq,null,()=>false);
    if(typeof panel.pauseBrainActivity!=='function')throw Error('actual Mini pause hook absent');
  });
  await open();await yes();await advance(2000);
  if(state==='held')await page.evaluate(()=>{hold=true;});
  await review().click();
  if(state==='held')await page.waitForFunction(()=>!!releaseReview);
  else await result().getByText(/Arbeitslicht: Ziel im kurzen HA-Beobachtungsfenster erreicht/).waitFor();
  const prior=await page.evaluate(()=>{window.sceneLifecycleScope={panel,seq:panel.seq,connection:panel.ha.connection,actor:panel.ha.user.id};return calls.length;});
  assert.equal(prior,3);
  assert.deepEqual(await page.evaluate(method=>{
    if(method==='pagehide')dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    else if(method==='persisted-pageshow')dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    else if(method==='native-utility'){
      panel.ha.panels['pilotsuite-dokumentation']={url_path:'pilotsuite-dokumentation'};
      const opener=document.createElement('button');panel.shadowRoot.append(opener);
      void panel.openNativeUtility('pilotsuite-dokumentation',opener);
      if(!panel.nativeUtility?.dialog?.open)throw Error('actual native utility did not open');
    }else if(method==='app-controller-utility'||method==='app-controller-leave'){
      if(typeof panel.pauseBrainActivity==='function')throw Error('ordinary Scenes unexpectedly has a Brain hook');
      if(method==='app-controller-utility'){
        if(!sceneShellController.utility()||!sceneShellController.isUtilityOpen())throw Error('App utility controller did not open');
      }else if(!sceneShellController.leave()||!panel.hidden)throw Error('App controller did not leave native host');
    }else panel.pauseBrainActivity();
    return [panel===sceneLifecycleScope.panel,panel.isConnected,panel.seq===sceneLifecycleScope.seq,
      panel.ha.connection===sceneLifecycleScope.connection,panel.ha.user.id===sceneLifecycleScope.actor,document.hidden];
  },method),[true,true,true,true,true,false]);
  assert.equal(await result().count(),0,method+': withdrawn synchronously');
  assert.equal(await page.evaluate(()=>panel.sceneAftercheckFlow===null),true);
  if(state==='held')await page.evaluate(()=>releaseReview());
  await page.evaluate(()=>{dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
  await advance(1);assert.equal(await result().count(),0,method+': no revival');
  if(method==='native-utility'){
    await page.evaluate(()=>panel.closeNativeUtility());
    assert.equal(await result().count(),0,'no revival after native utility return');
  }
  assert.equal((await read()).length,prior);
  if(method.startsWith('app-controller-')){
   assert.equal(await page.evaluate(()=>sceneShellController.returned()),true);
   assert.equal(await result().count(),0,'no revival on ordinary App reentry');
   assert.equal((await read()).length,prior);
  }
  // Fresh deliberate operation is still possible after the invalidated review.
  await card().getByRole('button',{name:'Szenenvorschau öffnen: First'}).click();
  assert.equal((await read()).length,prior+1);
  await card().getByRole('button',{name:'Abbrechen'}).click();
 }
 // Exact notification watch ACK is mandatory before the sole read.
 for(const stage of ['held-ack','denied-ack','late-ack','displayed','held-result']){
  await reset();await open();await yes();await advance(2000);
  assert.deepEqual(await watchWire(),['scene_preview','confirm']);
  if(stage==='held-ack'||stage==='late-ack')await page.evaluate(()=>watchMode='held');
  if(stage==='denied-ack')await page.evaluate(()=>watchMode='deny');
  if(stage==='held-result')await page.evaluate(()=>hold=true);
  await review().click();
  if(stage==='held-ack'||stage==='late-ack'){
   await page.waitForFunction(()=>!!releaseWatch);assert.deepEqual(await read(),expected);
   if(stage==='held-ack'){
    await advance(2499);assert.deepEqual(await read(),expected);await page.evaluate(()=>releaseWatch());
    await result().getByText(/Arbeitslicht: Ziel im kurzen HA-Beobachtungsfenster erreicht/).waitFor();
    assert.deepEqual(await watchWire(),['scene_preview','confirm','watch','ack','scene_difference']);
   }else{
    await advance(2500);assert.equal(await result().count(),0);
    await page.evaluate(()=>releaseWatch());await advance(1);
    assert.deepEqual(await read(),expected);assert.equal(await page.evaluate(()=>watchHooks.size),0);
    assert.equal(await result().count(),0);continue;
   }
  }else if(stage==='denied-ack'){
   await card().getByText(/Nachkontrolle nicht bestätigt/).waitFor();
   assert.deepEqual(await read(),expected);assert.equal(await page.evaluate(()=>watchHooks.size),0);continue;
  }else if(stage==='held-result')await page.waitForFunction(()=>!!releaseReview);
  else await result().getByText(/Arbeitslicht: Ziel im kurzen HA-Beobachtungsfenster erreicht/).waitFor();
  assert.equal(await page.evaluate(()=>watchHooks.size),1);
  // Fixed notice from the server with intentionally unchanged stale actor facade.
  await page.evaluate(()=>{window.savedNotice=oldWatch;oldWatch({invalidated:true});});
  assert.equal(await result().count(),0);
  if(stage==='held-result')await page.evaluate(()=>releaseReview());
  await advance(1);assert.equal(await result().count(),0);assert.equal(await page.evaluate(()=>watchHooks.size),0);
  assert.equal((await read()).length,3);
  await reset();await open();await yes();await advance(2000);await review().click();
  await result().getByText(/Arbeitslicht: Ziel im kurzen HA-Beobachtungsfenster erreicht/).waitFor();
  await page.evaluate(()=>savedNotice({invalidated:true}));assert.equal(await result().locator('li').count(),2);
 }
 // No result query after expiry even if client stays on card.
 await reset();await open();await yes();await advance(60000);
 assert.equal(await review().count(),0);assert.deepEqual(await read(),expected);
 assert.equal(page.context().pages().length,1);
 console.log((app?'App':'Native')+' '+width+': exact optional scene preview/confirm/one explicit 2–60s receipt, monotonic expiry, default/dry/dashboard/copy unchanged, stale/cancel/foreign/unknown fail closed, no retry/poll');
 await page.close();
}}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
