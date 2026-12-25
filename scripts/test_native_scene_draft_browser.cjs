'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=name=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280]){
  const asset=name=>app?path.resolve(__dirname,'../pilotsuite/pilotsuite/web/app-panel',name):source(name);
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.route('http://scene-draft.fixture/**',route=>{
   const name=new URL(route.request().url()).pathname;
   if(name==='/zone-scene-capture-v1.js')return route.fulfill({contentType:'application/javascript',path:asset(app?'zone-scene-capture-v1.js':'zone_scene_capture_view.js')});
   return route.fulfill({contentType:'text/html',body:app?'<ps-zone-action data-pilot-app-shell="true"></ps-zone-action>':'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='scene-draft.fixture',r=>r.abort());
  await page.goto('http://scene-draft.fixture/');
  await page.evaluate(()=>{
   const RealObserver=window.MutationObserver;window.mutationObservers=[];
   window.MutationObserver=class extends RealObserver{
    constructor(callback){const stats={callback:callback.name,calls:0,records:0,elapsed:0,targets:[],active:true};
     super((records,observer)=>{stats.calls++;stats.records+=records.length;const start=performance.now();try{return callback(records,observer);}finally{stats.elapsed+=performance.now()-start;}});
     this.stats=stats;mutationObservers.push(stats);}
    observe(target,options){this.stats.targets.push([target,{...options}]);this.stats.active=true;return super.observe(target,options);}
    disconnect(){this.stats.active=false;return super.disconnect();}
   };
  });
  await page.addScriptTag({path:asset(app?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const anchor='binary_sensor.fixture_zone',light='light.fixture_a',other='light.fixture_b',scene='scene.fixture_saved',revision='fixture-revision';
   const connection=Object.assign(new EventTarget(),{connected:true});
   const list=[{entity:light,name:'Arbeitslicht',state:{state:'off'}},{entity:other,name:'Leselicht',state:{state:'on',brightness:100,color_mode:'brightness'}}];
   const stored=[{entity:light,name:'Arbeitslicht',status:'changed',current:{state:'off'},target:{state:'on',brightness:120}},
     {entity:other,name:'Leselicht',status:'changed',current:{state:'on',brightness:100},target:{state:'off'}}];
   window.stored=stored;window.calls=[];window.hold=false;window.release=null;window.withdraw=false;
   el.hass={connection,user:{id:'fixture',is_admin:true},states:{
     [light]:{entity_id:light,state:'off',attributes:{supported_color_modes:['brightness']}},
     [other]:{entity_id:other,state:'on',attributes:{brightness:100,supported_color_modes:['brightness']}}
   },callWS:async req=>{
    calls.push(req);
    if(req.type.endsWith('/workspace'))return req.anchor?
      {zone:'Testzone',presence:'off',members:list.map(({entity,name})=>({entity,name})),sensors:{items:[]},scenes:[{entity:scene,name:'Gespeicherte Testszene',revision,targets:2}]}:{zones:[{anchor,name:'Testzone',state:'off'}]};
    if(req.type.endsWith('/scene_capture_preview')){
     const result={anchor,rows:window.withdraw?[list[1]]:list,excluded:0,writable:false,draft_overlap_capability:{schema:'pilotsuite/draft-overlap/1',anchor,actor:'fixture',scope_revision:'a'.repeat(64)}};
     if(req.draft_overlap){const target=req.draft_overlap.find(row=>row.entity===light);result.draft_overlap=window.withdraw?{desired:req.draft_overlap,status:'unknown',scope_revision:null}:
       {desired:req.draft_overlap,status:'observed',scope_revision:window.scopeMismatch?'b'.repeat(64):'a'.repeat(64),coverage:'literal_zone_rules_only',truncated:false,rows:target?.state==='on'?[{rule:'automation.fixture',rule_name:'Testregel',entity:light,direction:'off'}]:[]};}
     if(window.hold)return new Promise(resolve=>window.release=()=>resolve(result));
     return result;
    }
    if(req.type.endsWith('/scene_difference')){
     const result={entity:scene,revision,rows:window.copyChangedOriginal?stored.map((row,i)=>i===0?{...row,target:{state:'off'}}:row):stored};
     if(req.include_overlap_review)result.overlap_revision='c'.repeat(64);
     if(req.draft_overlap){
       if(req.overlap_revision!=='c'.repeat(64)||req.anchor!==anchor||req.entity!==scene||req.revision!==revision)throw Error('wrong copy scope');
       const selected=req.draft_overlap.find(row=>row.entity===light);
       result.draft_overlap={desired:req.draft_overlap,status:'observed',scope_revision:window.copyMismatch?'d'.repeat(64):'c'.repeat(64),
         coverage:'literal_zone_rules_only',truncated:false,rows:selected?.state==='off'?[{rule:'automation.fixture_copy',rule_name:'Testregel Kopie',entity:light,direction:'on'}]:[]};
       if(window.copyHold)return new Promise(resolve=>window.releaseCopy=()=>resolve(result));
     }
     if(window.holdOriginal&&!req.draft_overlap)return new Promise(resolve=>window.releaseOriginal=()=>resolve(result));
     return result;
    }
    if(req.type.endsWith('/end_status'))return {available:false};
    if(req.type.endsWith('/inspect'))return {};
    return {};
   }};
   el.openView('zones',{anchor});
  });
  const scene=host.locator('[data-ps-section="scene"]'),disclosure=scene.getByText('So gefällt’s mir · Szenenvorschau',{exact:true});
  await disclosure.click();
  const draft=scene.locator('[data-ps-scene-draft]').first();
  await draft.locator('summary').click();
  const calls=()=>page.evaluate(()=>window.calls.filter(row=>row.type.endsWith('/scene_capture_preview')||row.type.endsWith('/scene_difference')).map(row=>row.type));
  assert.deepEqual(await calls(),['pilotsuite_single_action/scene_capture_preview']);
  const target=draft.getByRole('combobox',{name:'Sollzustand: Arbeitslicht'});
  await target.selectOption('on');
  await draft.getByRole('checkbox',{name:'Helligkeit vorgeben: Arbeitslicht'}).check();
  await draft.getByRole('slider',{name:'Sollhelligkeit: Arbeitslicht'}).fill('128');
  await draft.getByRole('combobox',{name:'Sollzustand: Leselicht'}).selectOption('off');
  assert.equal((await calls()).length,1);
  const review=draft.getByRole('button',{name:'Entwurf mit aktuellem Licht vergleichen'});
  await review.click();
  const diff=draft.getByRole('list',{name:'Soll-Ist-Vergleich des Szenenentwurfs'});
  await diff.getByText('Arbeitslicht: Aus → Ein · 50 % · Ändert sich',{exact:true}).waitFor();
  await diff.getByText(/Leselicht: Ein · 39 % → Aus · Ändert sich/).waitFor();
  assert.equal((await calls()).length,2);
  const overlap=draft.getByRole('region',{name:'Statischer Regelabgleich des Entwurfs'});
  await overlap.getByText('Testregel · Arbeitslicht · Regelziel Aus',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.calls.filter(row=>row.draft_overlap).map(row=>row.draft_overlap)),[[{entity:'light.fixture_a',state:'on',brightness:128},{entity:'light.fixture_b',state:'off'}]]);
  assert.deepEqual(await page.evaluate(()=>window.calls.filter(row=>row.draft_overlap).map(row=>row.draft_overlap_scope)),['a'.repeat(64)]);
  await page.evaluate(()=>{window.scopeMismatch=true;});await review.click();
  await overlap.getByText('Regelabgleich nicht bestätigt.',{exact:true}).waitFor();
  assert.equal(await overlap.locator('li').count(),0,'wrong scope echo must not display matches');
  await page.evaluate(()=>{window.scopeMismatch=false;});await review.click();await overlap.getByText('Testregel · Arbeitslicht · Regelziel Aus',{exact:true}).waitFor();
  await page.evaluate(()=>{window.hiddenFixture=false;Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.hiddenFixture?'hidden':'visible'});window.hold=true;window.release=null;});
  await review.click();await page.waitForFunction(()=>!!window.release);
  await page.evaluate(()=>{window.hiddenFixture=true;document.dispatchEvent(new Event('visibilitychange'));window.hold=false;window.release();});
  assert.equal(await overlap.locator('li').count(),0);
  const afterHide=(await calls()).length;await page.evaluate(()=>{window.hiddenFixture=false;document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal((await calls()).length,afterHide,'showing page does not trigger fresh request');
  await review.click();await overlap.getByText('Testregel · Arbeitslicht · Regelziel Aus',{exact:true}).waitFor();
  await page.evaluate(()=>{window.hiddenFixture=true;document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await overlap.locator('li').count(),0,'displayed overlap cleared on hide');
  await page.evaluate(()=>{window.hiddenFixture=false;document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await draft.getByRole('button',{name:/Szene speichern|Jetzt starten|Live-Test/}).count(),0);
  assert.equal(await draft.evaluate(el=>el.getBoundingClientRect().right<=innerWidth),true);
  await page.evaluate(()=>{window.hold=true;window.release=null;});
  const beforeKeyboard=(await calls()).length;await review.press('Enter');await page.waitForFunction(()=>!!window.release);
  assert.equal(await review.evaluate(el=>el.getRootNode().activeElement===el),true,
    'keyboard focus stays on the draft comparison while its read is pending');
  assert.equal(await review.getAttribute('aria-disabled'),'true');
  await page.keyboard.press('Enter');
  assert.equal((await calls()).length,beforeKeyboard+1,'repeated Enter does not read again');
  await page.evaluate(()=>{window.hold=false;window.release();});
  await diff.getByText('Arbeitslicht: Aus → Ein · 50 % · Ändert sich',{exact:true}).waitFor();
  assert.equal(await review.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(await review.getAttribute('aria-disabled'),null);
  await page.evaluate(()=>{window.hold=true;window.release=null;});
  await review.press('Enter');await page.waitForFunction(()=>!!window.release);
  await target.selectOption('off');await page.evaluate(()=>{window.hold=false;window.release();});
  await review.waitFor();assert.equal(await diff.locator('li').count(),0,'edited draft invalidates delayed comparison');
  assert.equal(await overlap.locator('li').count(),0,'edited draft invalidates delayed static rule review');
  await page.evaluate(()=>window.withdraw=true);await review.click();
  await diff.getByText(/Arbeitslicht: Nicht vergleichbar → Aus · Nicht vergleichbar/).waitFor();
  await overlap.getByText('Regelabgleich nicht bestätigt.',{exact:true}).waitFor();
  const card=scene.locator('section.ps-device-frame').filter({hasText:'Gespeicherte Testszene'});
  const comparison=card.getByText('Aktueller Soll-Ist-Abgleich',{exact:true});
  await page.evaluate(()=>window.holdOriginal=true);
  await comparison.press('Enter');await page.waitForFunction(()=>!!window.releaseOriginal);
  await page.evaluate(()=>{const panel=document.querySelector('ps-zone-action');panel.nativeZoneMenuRegistry=(panel.nativeZoneMenuRegistry??0)+1;
    for(const node of panel.shadowRoot.querySelectorAll('[data-ps-scope-dry]'))node.syncDryComparison?.();window.holdOriginal=false;window.releaseOriginal();});
  await page.waitForTimeout(100);
  assert.equal(await card.locator('details[open]').count(),0,'registry change closes pending ordinary comparison');
  assert.equal(await card.getByText(/Momentaufnahme: Ist/).count(),0,'old scene rows not displayed');
  const readsBefore=await calls(),watcherStart=await page.evaluate(()=>mutationObservers.length);
  await comparison.press('Enter');
  await card.getByText('Momentaufnahme: Ist → Szenenziel. Dieser Vergleich startet nichts und belegt nicht, ob die Ziele nach einem Start erreicht wurden.',{exact:true}).waitFor();
  await card.getByText('Arbeitslicht: Aus → Ein · 47 % · Weicht vom Ziel ab',{exact:true}).waitFor();
  assert.deepEqual((await calls()).slice(readsBefore.length),['pilotsuite_single_action/scene_difference']);
  const profile=await page.evaluate(async start=>{
   const host=document.querySelector('ps-zone-action'),root=host.shadowRoot;
   const choices=mutationObservers.slice(start).filter(row=>row.targets.some(([target,opts])=>target===root&&opts.childList));
   if(choices.length!==1)throw Error('comparison watcher count '+choices.length);
   const entry=choices[0];window.sceneWatcher=entry;
   const prior={calls:entry.calls,records:entry.records,elapsed:entry.elapsed};
   const badge=root.querySelector('[data-ps-presence-anchor]');if(!badge)throw Error('presence badge absent');
   const anchor=badge.dataset.psPresenceAnchor;let actualChanges=0;
   for(let i=0;i<40;i++){
    const before=badge.textContent;
    host.hass={...host.ha,states:{...host.ha.states,[anchor]:{entity_id:anchor,state:i%2?'off':'on',attributes:{}}}};
    if(badge.textContent!==before)actualChanges++;
    await new Promise(resolve=>setTimeout(resolve,0));
   }
   return {actualChanges,calls:entry.calls-prior.calls,records:entry.records-prior.records,elapsed:entry.elapsed-prior.elapsed,
     subtree:entry.targets.some(([,opts])=>opts.subtree)};
  },watcherStart);
  console.log((app?'App ':'Native ')+width+' unrelated actual presence mutations '+JSON.stringify(profile));
  assert.equal(profile.actualChanges,40);assert.deepEqual((await calls()).slice(readsBefore.length),['pilotsuite_single_action/scene_difference']);
  assert.equal(profile.calls,0,'unrelated actual card mutations do not wake comparison watcher');assert.equal(profile.records,0);assert.equal(profile.subtree,false);
  const copy=card.locator('[data-ps-scene-draft]');await copy.locator('summary').click();
  assert.equal(await copy.getByRole('combobox',{name:'Sollzustand: Arbeitslicht'}).inputValue(),'on');
  const copyOverlap=copy.getByRole('region',{name:'Statischer Regelabgleich des Entwurfs'});
  assert.equal(await copyOverlap.count(),app?0:1,'only an original native saved-scene token enables the COPY static review');
  const copyState=copy.getByRole('combobox',{name:'Sollzustand: Arbeitslicht'});
  await copyState.selectOption('off');
  await copy.getByRole('checkbox',{name:'Im Entwurf: Leselicht'}).uncheck();
  const copyReview=copy.getByRole('button',{name:'Entwurf mit aktuellem Licht vergleichen'});
  await copyReview.click();
  await copy.getByText('Arbeitslicht: Aus → Aus · Unverändert',{exact:true}).waitFor();
  if(!app){
    const matched=copyOverlap.getByText('Testregel Kopie · Arbeitslicht · Regelziel Ein',{exact:true});await matched.waitFor();
    const sent=()=>page.evaluate(()=>calls.filter(row=>row.type.endsWith('/scene_difference')&&row.draft_overlap));
    const first=await sent();assert.equal(first.length,1);assert.deepEqual(first[0].draft_overlap,[{entity:'light.fixture_a',state:'off'}]);
    assert.equal(first[0].overlap_revision,'c'.repeat(64));
    await page.evaluate(()=>window.copyMismatch=true);await copyReview.click();await copyOverlap.getByText('Regelabgleich nicht bestätigt.',{exact:true}).waitFor();assert.equal(await matched.count(),0);
    await page.evaluate(()=>{window.copyMismatch=false;window.copyChangedOriginal=true;});await copyReview.click();
    await copy.getByText('Aktueller Vergleich nicht bestätigt. Nichts geschaltet.',{exact:true}).waitFor();assert.equal(await matched.count(),0);
    await page.evaluate(()=>{window.copyChangedOriginal=false;window.copyHold=true;window.releaseCopy=null;});
    await copyReview.click();await page.waitForFunction(()=>!!window.releaseCopy);
    const pendingCount=(await sent()).length;await copyReview.press('Enter');assert.equal((await sent()).length,pendingCount);
    await copyState.selectOption('on');await page.evaluate(()=>{window.copyHold=false;window.releaseCopy();});
    assert.equal(await copyOverlap.locator('li').count(),0,'edited copy discards late matching rule result');
    await copyState.selectOption('off');await copyReview.click();await matched.waitFor();
    await page.evaluate(()=>{window.hiddenFixture=true;document.dispatchEvent(new Event('visibilitychange'));});assert.equal(await matched.count(),0);
    assert.equal(await card.locator('details[open]').count(),0,'completed original and COPY withdrawn together on hide');
    const hiddenCount=(await sent()).length;await page.evaluate(()=>{window.hiddenFixture=false;document.dispatchEvent(new Event('visibilitychange'));});
    assert.equal((await sent()).length,hiddenCount);
    await comparison.press('Enter');await copy.locator('summary').click();
    await copyState.selectOption('off');await copy.getByRole('checkbox',{name:'Im Entwurf: Leselicht'}).uncheck();
    await page.evaluate(()=>{window.copyHold=true;window.releaseCopy=null;});
    const staleButton=await copyReview.elementHandle();
    await copyReview.click();await page.waitForFunction(()=>!!window.releaseCopy);
    await page.evaluate(()=>{const panel=document.querySelector('ps-zone-action');panel.nativeZoneMenuRegistry=(panel.nativeZoneMenuRegistry??0)+1;
      for(const node of panel.shadowRoot.querySelectorAll('[data-ps-scope-dry]'))node.syncDryComparison?.();window.copyHold=false;window.releaseCopy();});
    assert.equal(await matched.count(),0,'withdrawn registry invalidates pending COPY static result');
    assert.equal(await copy.count(),0,'withdrawn original removes entire copy draft');
    const withdrawnCount=(await sent()).length;await staleButton.evaluate(el=>el.click());
    assert.equal((await sent()).length,withdrawnCount,'detached copy action must not issue another read');
  }else assert.equal(await page.evaluate(()=>calls.filter(row=>row.type.endsWith('/scene_difference')&&row.draft_overlap).length),0);

  // Every mode: ordinary scene preview also withdraws on actor/role, hide and disconnect,
  // and a fresh deliberate comparison reads exactly once rather than replaying.
  if(await card.locator('details[open]').count())await comparison.press('Enter');
  for(const revoke of ['actor','role','scope','hidden','disconnect']){
    const before=(await calls()).length;
    await page.evaluate(()=>{window.holdOriginal=true;window.releaseOriginal=null;});
    await comparison.press('Enter');await page.waitForFunction(()=>!!window.releaseOriginal);
    await page.evaluate(revoke=>{const panel=document.querySelector('ps-zone-action');const original=panel.ha.user;
      if(revoke==='actor')panel.ha.user={...original,id:'different'};
      if(revoke==='role')panel.ha.user={...original,is_admin:false};
      if(revoke==='scope')panel.historyScopeGeneration=(panel.historyScopeGeneration??0)+1;
      if(revoke==='hidden'){window.hiddenFixture=true;document.dispatchEvent(new Event('visibilitychange'));}
      if(revoke==='disconnect'){panel.ha.connection.connected=false;panel.ha.connection.dispatchEvent(new Event('disconnected'));}
      for(const node of panel.shadowRoot.querySelectorAll('[data-ps-scope-dry]'))node.syncDryComparison?.();
      window.holdOriginal=false;window.releaseOriginal();panel.ha.user=original;window.hiddenFixture=false;panel.ha.connection.connected=true;
    },revoke);
    await page.waitForTimeout(50);
    assert.equal(await card.locator('details[open]').count(),0,revoke+' closes comparison');
    assert.equal(await copy.count(),0);assert.equal(await card.getByText(/Momentaufnahme: Ist/).count(),0);
    assert.equal((await calls()).length,before+1);
    if(revoke==='disconnect'){
      await host.getByText('Verbindung getrennt',{exact:true}).waitFor();
      const sceneReads=(await calls()).filter(type=>type.endsWith('/scene_difference')).length;
      await page.evaluate(()=>document.querySelector('ps-zone-action').ha.connection.dispatchEvent(new Event('ready')));
      await disclosure.click();
      await comparison.waitFor();
      assert.equal((await calls()).filter(type=>type.endsWith('/scene_difference')).length,sceneReads,'reconnect does not repeat original scene comparison');
    }
  }
  const beforeFresh=(await calls()).length;
  await comparison.press('Enter');await card.getByText(/Momentaufnahme: Ist/).waitFor();
  assert.equal((await calls()).length,beforeFresh+1);
  // Completed normal preview is also retired on a real visibility event.
  await page.evaluate(()=>{window.hiddenFixture=true;document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await card.locator('details[open]').count(),0);assert.equal(await copy.count(),0);
  await page.evaluate(()=>{window.hiddenFixture=false;document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal((await calls()).length,beforeFresh+1);
  await comparison.press('Enter');await card.getByText(/Momentaufnahme: Ist/).waitFor();
  await copy.waitFor();const beforeDisconnect=(await calls()).filter(type=>type.endsWith('/scene_difference')).length;
  const completed=await card.locator('details[open]').elementHandle();
  await page.evaluate(()=>{const connection=document.querySelector('ps-zone-action').ha.connection;connection.connected=false;connection.dispatchEvent(new Event('disconnected'));});
  assert.equal(await completed.evaluate(el=>el.open),false,'completed disclosure is cleared even when detached by host disconnect');
  assert.equal(await completed.evaluate(el=>el.textContent.includes('Momentaufnahme')),false);
  await page.evaluate(()=>{const connection=document.querySelector('ps-zone-action').ha.connection;connection.connected=true;connection.dispatchEvent(new Event('ready'));});
  await disclosure.click();await comparison.waitFor();
  assert.equal((await calls()).filter(type=>type.endsWith('/scene_difference')).length,beforeDisconnect,'no automatic comparison after reconnect');
  assert.equal(await page.evaluate(()=>window.sceneWatcher.active),false,'closed original observer unsubscribed');
  // Removing/reattaching the card itself, or any of its ancestor containers,
  // must retire the comparison even if the final DOM is connected again.
  for(const move of ['card','ancestor']){
    const before=(await calls()).length;await comparison.press('Enter');await card.getByText(/Momentaufnahme: Ist/).waitFor();await copy.waitFor();
    const old=await card.locator('details[open]').elementHandle();
    await card.evaluate((el,move)=>{const container=move==='card'?el:el.parentNode;const parent=container.parentNode;const next=container.nextSibling;container.remove();parent.insertBefore(container,next);},move);
    await page.waitForTimeout(20);
    assert.equal(await old.evaluate(el=>el.open),false,move+' movement invalidates original comparison');
    assert.equal(await old.evaluate(el=>el.textContent.includes('Momentaufnahme')),false);
    assert.equal(await copy.count(),0);assert.equal((await calls()).length,before+1);
  }
  if(app){
    // Separate actual-shaped modern App selected-zone case. The real ordinary
    // workspace read returns saved scenes but no departure coverage capability.
    // Reuse only the existing typed selected-zone registry witness.
    await page.evaluate(async()=>{
      const el=document.querySelector('ps-zone-action'),anchor='binary_sensor.fixture_zone',scene='scene.fixture_saved';
      const watches=new Set();window.ordinaryWatchJoins=0;window.ordinaryWatchStops=0;
      el.ha.panelContract={mode:'native',legacy:false};
      el.ha.states={...el.ha.states,[anchor]:{entity_id:anchor,state:'off',attributes:{device_class:'presence'}},[scene]:{entity_id:scene,state:'unknown',attributes:{}}};
      el.ha.watchDepartureScope=invalidate=>{
        const ticket={invalidate,active:true};watches.add(ticket);ordinaryWatchJoins++;
        return {ready:Promise.resolve(true),current:()=>ticket.active,stop(){if(ticket.active){ticket.active=false;ordinaryWatchStops++;watches.delete(ticket);}}};
      };
      window.ordinaryRegistryEvent=()=>{for(const t of [...watches])t.invalidate();};
      window.ordinaryWatchCount=()=>watches.size;
      window.holdOriginal=false;window.releaseOriginal=null;await el.showWorkspace();
    });
    await comparison.waitFor();assert.equal(await page.evaluate(()=>ordinaryWatchJoins),1);assert.equal(await page.evaluate(()=>ordinaryWatchCount()),1);
    const before=(await calls()).length;
    await page.evaluate(()=>{window.holdOriginal=true;window.releaseOriginal=null;});
    await comparison.press('Enter');await page.waitForFunction(()=>!!window.releaseOriginal);
    await page.evaluate(()=>{ordinaryRegistryEvent();window.holdOriginal=false;window.releaseOriginal();});
    await card.getByText('Aktueller Soll-Ist-Abgleich nicht mehr bestätigt. Öffne die Zone erneut.',{exact:true}).waitFor();
    assert.equal(await card.locator('details[open]').count(),0);assert.equal(await copy.count(),0);assert.equal(await card.getByText(/Momentaufnahme: Ist/).count(),0);
    assert.equal(await page.evaluate(()=>ordinaryWatchCount()),0);assert.equal(await page.evaluate(()=>ordinaryWatchStops),1);
    await comparison.press('Enter');await page.waitForTimeout(100);
    assert.equal((await calls()).length,before+1,'old card cannot re-read after registry revoke');
    await page.evaluate(()=>ordinaryRegistryEvent());
    assert.equal((await calls()).length,before+1,'restoration/event alone cannot read or revive');
    await page.evaluate(()=>document.querySelector('ps-zone-action').showWorkspace());await comparison.waitFor();
    assert.equal(await page.evaluate(()=>ordinaryWatchJoins),2);assert.equal(await page.evaluate(()=>ordinaryWatchCount()),1);
    assert.equal((await calls()).length,before+1,'fresh ordinary zone load does not auto compare');
    await comparison.press('Enter');await card.getByText(/Momentaufnahme: Ist/).waitFor();await copy.waitFor();
    assert.equal((await calls()).length,before+2);
    await page.evaluate(()=>ordinaryRegistryEvent());
    await card.getByText('Aktueller Soll-Ist-Abgleich nicht mehr bestätigt. Öffne die Zone erneut.',{exact:true}).waitFor();
    assert.equal(await copy.count(),0);assert.equal(await card.locator('details[open]').count(),0);
    assert.equal(await page.evaluate(()=>ordinaryWatchStops),2);assert.equal((await calls()).length,before+2);
    console.log('Modern App ordinary selected-zone saved scene witness: held and displayed copy retired, no auto read, explicit fresh view only');
    // Controlled lifecycle events while the document remains visible. This
    // is not a claim that the stock browser put this document into BFCache.
    // The existing Workspace app's pagehide handler forgets its token, not
    // its live facade; the selected-zone receipt must independently retire.
    for(const phase of ['held','displayed']){
      await page.evaluate(()=>document.querySelector('ps-zone-action').showWorkspace());await comparison.waitFor();
      const joins=await page.evaluate(()=>ordinaryWatchJoins),stops=await page.evaluate(()=>ordinaryWatchStops);
      assert.equal(await page.evaluate(()=>ordinaryWatchCount()),1);
      await page.evaluate(phase=>{window.holdOriginal=phase==='held';window.releaseOriginal=null;},phase);
      await comparison.press('Enter');
      if(phase==='held')await page.waitForFunction(()=>!!window.releaseOriginal);
      else{await card.getByText(/Momentaufnahme: Ist/).waitFor();await copy.waitFor();}
      const delta=await page.evaluate(()=>({calls:window.calls.length,visible:document.visibilityState==='visible'&&!document.hidden}));assert(delta.visible);
      await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
      if(phase==='held')await page.evaluate(()=>{window.holdOriginal=false;window.releaseOriginal();});
      await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
      const observed=await page.evaluate(()=>({joins:ordinaryWatchJoins,stops:ordinaryWatchStops,watches:ordinaryWatchCount(),calls:window.calls.length}));
      console.log('ordinary App scene pagehide',phase,width,JSON.stringify({observed,joinDelta:observed.joins-joins,stopDelta:observed.stops-stops,callsDelta:observed.calls-delta.calls,open:await card.locator('details[open]').count(),copy:await copy.count()}));
      assert.deepEqual(observed,{joins,stops:stops+1,watches:0,calls:delta.calls},'pagehide retires only existing scope, no rejoin/read');
      await card.getByText('Aktueller Soll-Ist-Abgleich nicht mehr bestätigt. Öffne die Zone erneut.',{exact:true}).waitFor();
      assert.equal(await card.locator('details[open]').count(),0);assert.equal(await copy.count(),0);assert.equal(await card.getByText(/Momentaufnahme: Ist/).count(),0);
      await comparison.press('Enter');await page.waitForTimeout(100);
      assert.equal(await page.evaluate(()=>window.calls.length),delta.calls,'pageshow/old card never automatically reacquires');
      assert.equal(await page.evaluate(()=>ordinaryWatchCount()),0);
      await page.evaluate(()=>document.querySelector('ps-zone-action').showWorkspace());await comparison.waitFor();
      assert.equal(await page.evaluate(()=>ordinaryWatchJoins),joins+1);assert.equal(await page.evaluate(()=>ordinaryWatchCount()),1);
      const fresh=(await calls()).length;await comparison.press('Enter');await card.getByText(/Momentaufnahme: Ist/).waitFor();await copy.waitFor();
      assert.equal((await calls()).length,fresh+1,'fresh deliberate selected-zone comparison restores exact authorized data');
      await page.evaluate(()=>ordinaryRegistryEvent());
      await card.getByText('Aktueller Soll-Ist-Abgleich nicht mehr bestätigt. Öffne die Zone erneut.',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>ordinaryWatchCount()),0);
    }
  }
  assert.equal(await page.evaluate(()=>window.stored[0].target.state),'on','original untouched');
  assert(await page.evaluate(()=>calls.every(row=>!['call_service','pilotsuite_single_action/confirm','pilotsuite_single_action/managed_scene_prepare','pilotsuite_single_action/managed_scene_confirm','pilotsuite_single_action/scene_preview'].includes(row.type))));
  await page.close();console.log((app?'packaged App ':'native ')+width+': local scene draft and exact saved copy, on/off/dim compare, stale/revoked honest, original untouched and zero writes');
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
