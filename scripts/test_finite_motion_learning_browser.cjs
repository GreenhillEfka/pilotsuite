'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const freshRequalifiedCTA=process.argv.includes('--fresh-requalified-cta');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const width of [320,1280])for(const app of [false,true]){
  if(process.env.PS_FINITE_ROUTE_CASE&&process.env.PS_FINITE_ROUTE_CASE!==(app?'app':'native')+width)continue;
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const base=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const source=app?'zone-v27.js':'zone.js',routeModule=app?'brain-motion-routes-v1.js':'brain_motion_routes_view.js';
  await page.route('http://motion.fixture/**',route=>{
    const name=new URL(route.request().url()).pathname.slice(1);
    const assets={'brain-motion-routes-v1.js':routeModule,'brain-v7.js':app?'brain-v7.js':'native_brain.js',
      'brain-scene-v5.js':app?'brain-scene-v5.js':'shared_brain_scene.js'};
    return assets[name]?route.fulfill({contentType:'application/javascript',path:path.join(base,assets[name])}):
      route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.goto('http://motion.fixture/');await page.addScriptTag({path:path.join(base,source)});
  await page.evaluate(app=>{
    const host=document.querySelector('ps-zone-action');
    const a='binary_sensor.demo_a',b='binary_sensor.demo_b',zones=[{anchor:a,name:'Arbeitszimmer',state:'on',visual_id:'registry:'+'a'.repeat(32)},{anchor:b,name:'Flur',state:'off',visual_id:'registry:'+'b'.repeat(32)}];
    const scene='scene.fixture_arrival',leaf='light.fixture_arrival',revision='c'.repeat(64);
    window.visibleRule=false;window.sceneReadPending=false;
    const connection=Object.assign(new EventTarget(),{connected:true});
    host.ha={user:{id:'demo',is_admin:true},config:{time_zone:'Europe/Berlin'},connection,states:{[a]:{entity_id:a,state:'on',attributes:{device_class:'presence'}},[b]:{entity_id:b,state:'off',attributes:{device_class:'occupancy'}},
      [scene]:{entity_id:scene,state:'2026-12-01',attributes:{}},[leaf]:{entity_id:leaf,state:'off',attributes:{}}},panels:{},
     ...(app?{panelContract:{legacy:false,mode:'native'}}:{})};
    host.offline=false;host.workspace=true;
    window.calls=[];window.enrolled=false;window.observing=false;window.completed=false;window.interrupted=false;
    const review={schema:'pilotsuite-motion-proposals/1',status:'reconciled_observation',observed_minutes:15,max_gap_seconds:45,
      proposals:[[a,b],[b,a]].map(([from,to])=>({from,to,observed_follows:3,counterexamples:2,censored:1,distinct_minute_bins:2,next_analysis:'review_existing_zone_rules'}))};
    const payload=()=>({kind:'route',pair:[a,b],sensors:['binary_sensor.motion_a','binary_sensor.motion_b'],
      status:observing?'observing':enrolled?(interrupted?'incomplete':'enrolled'):'available',revision:'a'.repeat(64),duration_seconds:900,
      summary:{windows:completed?1:0,review:completed&&enrolled&&!observing&&!interrupted?review:null},
      ...(observing?{ends_at:new Date(Date.now()+900000).toISOString()}:{})});
    host.call=async(operation,args)=>{
      calls.push({operation,args});
      if(operation==='workspace')return args.anchor?{zone:zones.find(row=>row.anchor===args.anchor).name,
        visual_id:zones.find(row=>row.anchor===args.anchor).visual_id,members:[],sensors:{items:[]},
        scenes:args.anchor===b?[{entity:scene,name:'Ankunftslicht',revision,targets:1},
          {entity:'scene.fixture_dashboard',name:'Dashboard',revision,from_dashboard:true,view:'fixture'}]:[],subrooms:[],rule_parameters:[]}:{zones};
      if(operation==='brain_topology')return {rules:window.visibleRule&&args.anchor===b?[{entity:'automation.fixture_arrival',name:'Vorhandenes Ankunftslicht',state:'on',sources:[{kind:'state',entity:b}],targets:[scene]}]:[]};
      if(operation==='scene_difference'){
        if(JSON.stringify(args)!==JSON.stringify({anchor:b,entity:scene,revision}))throw Error('wrong dry comparison');
        const values={entity:scene,revision,rows:[{entity:leaf,name:'Ankunftslicht',status:'changed',current:{state:'off'},target:{state:'on'}}]};
        return window.sceneReadPending?new Promise(resolve=>window.releaseScene=()=>resolve(values)):values;
      }
      if(operation==='brain_motion_routes')return {schema:'pilotsuite-motion-routes/1',assigned_inputs:2,recorded_inputs:2,
        finite_route_learning:true,zones:[{a,b,a_to_b:3,b_to_a:3}],places:[]};
      if(operation!=='finite_learning'||args.anchor!==a||args.peer!==b)throw Error('wrong route');
      if(args.operation==='enroll')enrolled=true;
      if(args.operation==='revoke'){enrolled=false;observing=false;interrupted=false;}
      if(args.operation==='start'){observing=true;interrupted=false;return new Promise(resolve=>window.release=()=>resolve(payload()));}
      if(args.operation==='stop')observing=false;
      if(args.operation==='status'&&window.holdStatus)return new Promise(resolve=>window.releaseStatus=()=>resolve(payload()));
      return payload();
    };
    void host.showNativeBrain(null);
  },app);
  await page.getByText('Historische Bewegungswege',{exact:true}).click();
  await page.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();
  const reviewPair=page.getByRole('button',{name:'Übergabe Arbeitszimmer nach Flur prüfen'});
  await reviewPair.waitFor();
  const beforeReview=await page.evaluate(()=>calls.length);
  await reviewPair.click();
  const handover=page.locator('[data-ps-handover-review]');
  assert.match(await handover.textContent(),/3 historische Sensorfolgen.*Keine qualifizierte automatische Übergabe/);
  assert.equal(await page.evaluate(()=>calls.length),beforeReview,'manual handover plan makes no queries or commands');
  await handover.getByRole('button',{name:'Prüfplan schließen'}).click();
  assert.equal(await handover.count(),0);
  assert.equal(await reviewPair.evaluate(node=>node.getRootNode().activeElement===node),true);
  const select=page.getByLabel('Zweite Habituszone für den Lernabgleich');
  await select.selectOption('binary_sensor.demo_b');
  const read=page.getByRole('button',{name:'Lernstatus lesen'});
  await read.waitFor();
  assert.equal(await page.evaluate(()=>calls.filter(row=>row.operation==='finite_learning').length),0);
  await read.click();await page.getByText('Keine Lernfreigabe für diese Zuordnung.').waitFor();
  await page.getByLabel('Lernfreigabe für diese Zuordnung erteilen').check();
  await page.getByRole('button',{name:'Lernfreigabe speichern'}).click();
  await page.getByText('Lernfreigabe vorhanden. Keine automatische Beobachtung.').waitFor();
  await page.getByRole('button',{name:'15 Minuten Lernbeobachtung starten'}).click();
  await page.waitForFunction(()=>!!window.release);await page.evaluate(()=>window.release());
  await page.getByRole('button',{name:'Beobachtung stoppen'}).waitFor();
  await page.evaluate(()=>{window.observing=false;window.interrupted=true;window.release=null;});
  await read.click();await page.getByText('Beobachtung konnte nicht vollständig abgeglichen werden. Keine neue Lernsumme gespeichert.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Beobachtung stoppen'}).isVisible(),false);
  assert.equal(await page.getByText(/3 passende Folgen · 2 Gegenbeispiele/).count(),0);
  await page.getByRole('button',{name:'15 Minuten Lernbeobachtung starten'}).click();
  await page.waitForFunction(()=>!!window.release);await page.evaluate(()=>window.release());
  await page.getByRole('button',{name:'Beobachtung stoppen'}).click();
  await page.getByRole('button',{name:'15 Minuten Lernbeobachtung starten'}).waitFor();
  await page.evaluate(()=>window.completed=true);await read.click();
  await page.getByText(/binary_sensor.demo_a → binary_sensor.demo_b: 3 passende Folgen · 2 Gegenbeispiele/).waitFor();
  const finiteSection=page.getByRole('heading',{name:'Begrenzte Lernbeobachtung · Wegkarte'}).locator('..');
  const currentReview=finiteSection.getByRole('button',{name:'Vorhandene Regeln und Nachlauf-Helfer prüfen',exact:true}).first();
  await currentReview.evaluate(el=>window.oldFiniteReview=el);
  await page.evaluate(()=>window.holdStatus=true);await read.click();await page.waitForFunction(()=>!!window.releaseStatus);
  const pendingCount=await page.evaluate(()=>calls.length);
  await page.evaluate(()=>window.oldFiniteReview.click());
  assert.equal(await page.evaluate(()=>calls.length),pendingCount,'pending reread link must be inert');
  await page.evaluate(()=>{window.holdStatus=false;window.releaseStatus();});
  await currentReview.waitFor();await page.waitForFunction(()=>!window.oldFiniteReview.isConnected);
  const detachedCount=await page.evaluate(()=>calls.length);
  await page.evaluate(()=>window.oldFiniteReview.click());
  assert.equal(await page.evaluate(()=>calls.length),detachedCount,'detached old reread link must be inert');
  await currentReview.evaluate(el=>window.revokedFiniteReview=el);
  await page.getByRole('button',{name:'Lernfreigabe widerrufen'}).click();
  await page.getByText('Keine Lernfreigabe für diese Zuordnung.').waitFor();
  assert.equal(await page.getByText(/3 passende Folgen · 2 Gegenbeispiele/).count(),0);
  const revokedCount=await page.evaluate(()=>calls.length);
  await page.evaluate(()=>window.revokedFiniteReview.click());
  assert.equal(await page.evaluate(()=>calls.length),revokedCount,'revoked detached link must be inert');
  assert.deepEqual(await page.evaluate(()=>calls.filter(row=>row.operation==='finite_learning').map(row=>row.args.operation)),
    ['status','enroll','start','status','start','stop','status','status','revoke']);
  await reviewPair.click();
  const beforeInvalidate=await page.evaluate(()=>calls.length);
  await page.evaluate(()=>{const panel=document.querySelector('ps-zone-action');panel.nativeZoneMenuRegistry=(panel.nativeZoneMenuRegistry??0)+1;panel.brainSensorFeed?.(panel.ha.states);});
  assert.equal(await handover.count(),0,'registry revision invalidates old handover review');
  assert.equal(await reviewPair.count(),0);
  assert.equal(await page.evaluate(()=>calls.length),beforeInvalidate,'invalidating manual review does not issue queries');
  assert.equal(await page.evaluate(()=>calls.filter(row=>row.operation==='brain_motion_routes').length),1);
  async function openHandoverScene(){
    const review=page.getByRole('button',{name:'Übergabe Arbeitszimmer nach Flur prüfen'});
    await review.waitFor();await review.click();
    await page.locator('[data-ps-handover-review]').getByRole('button',{name:'Zielzone · Automationen und Szenen prüfen'}).click();
    await page.getByRole('heading',{name:'Zonenübergabe · manueller Automationsentwurf'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Als Übergabeziel prüfen: Dashboard'}).count(),0);
    return page.getByRole('button',{name:'Als Übergabeziel prüfen: Ankunftslicht'});
  }
  await page.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();
  let choose=await openHandoverScene();await choose.waitFor();
  const beforeCompare=await page.evaluate(()=>calls.length);await choose.click();
  const draft=page.getByRole('region',{name:'Übergabe-Automationsentwurf'});
  await draft.waitFor();assert.match(await draft.textContent(),/nicht ausführbar.*binary_sensor.demo_b · Aus → Ein.*binary_sensor.demo_a · Aus.*scene.fixture_arrival.*Nicht gespeichert oder aktiviert/);
  assert.deepEqual(await page.evaluate(before=>calls.slice(before).map(row=>row.operation),beforeCompare),['scene_difference']);
  assert.equal(await draft.locator('textarea').count(),0);
  const routeZone=page.getByRole('combobox',{name:'Habituszone',exact:true});
  const routeReads=()=>page.evaluate(()=>calls.filter(row=>row.operation==='brain_motion_routes').length);
  const backToRoute=async expected=>{
    const before=await routeReads();
    await page.getByRole('button',{name:'Zurück zur Wegkarte'}).click();await routeZone.waitFor();
    assert.equal(await routeZone.inputValue(),expected,'return preserves the selected waymap zone, not the editor target');
    assert.equal(await routeReads(),before+1,'normal return reads the fresh route once, no added query');
    assert.equal(await handover.count(),0,'old review/draft is never reopened automatically');
  };
  await backToRoute('binary_sensor.demo_a');
  // Reverse historical direction has a different original selection.
  await routeZone.selectOption('binary_sensor.demo_b');
  await page.getByRole('button',{name:'Übergabe Flur nach Arbeitszimmer prüfen'}).click();
  await handover.getByText('Manueller Prüfplan · Flur → Arbeitszimmer',{exact:true}).waitFor();
  await handover.getByRole('button',{name:'Zielzone · Automationen und Szenen prüfen'}).click();
  await page.getByText(/Keine eindeutig bestätigte native Lichtszene/).waitFor();
  assert.equal(await draft.count(),0);await backToRoute('binary_sensor.demo_b');
  await routeZone.selectOption('binary_sensor.demo_a');

  await page.evaluate(()=>window.visibleRule=true);choose=await openHandoverScene();await choose.click();
  await draft.waitFor();assert.match(await draft.textContent(),/Vorhandene Regeln zuerst prüfen.*Keine neue Automation vorgeschlagen/);
  assert.equal(await draft.getByRole('button',{name:'Vorhandenes Ankunftslicht'}).count(),1);
  assert.equal(await draft.getByText('Manueller Automationsentwurf · nicht ausführbar').count(),0);
  await draft.getByRole('button',{name:'Vorhandenes Ankunftslicht'}).click();
  assert.equal(await page.evaluate(()=>document.querySelector('ps-zone-action').shadowRoot.activeElement?.textContent.includes('Vorhandenes Ankunftslicht')),true);
  await page.evaluate(()=>{const panel=document.querySelector('ps-zone-action');panel.nativeZoneMenuRegistry=(panel.nativeZoneMenuRegistry??0)+1;
    for(const node of panel.shadowRoot.querySelectorAll('[data-ps-scope-dry]'))node.syncDryComparison?.();});
  assert.equal(await draft.count(),0);assert.equal(await choose.count(),0);
  await backToRoute('binary_sensor.demo_a');
  await page.evaluate(()=>{window.visibleRule=false;window.sceneReadPending=true;});choose=await openHandoverScene();await choose.click();
  await page.waitForFunction(()=>!!window.releaseScene);
  await choose.click();
  await page.evaluate(()=>{const panel=document.querySelector('ps-zone-action');panel.nativeZoneMenuRegistry=(panel.nativeZoneMenuRegistry??0)+1;
    for(const node of panel.shadowRoot.querySelectorAll('[data-ps-scope-dry]'))node.syncDryComparison?.();window.releaseScene();});
  await page.waitForTimeout(100);
  assert.equal(await draft.count(),0);assert.equal(await choose.count(),0);
  await backToRoute('binary_sensor.demo_a');
  await page.evaluate(()=>{window.visibleRule=false;window.sceneReadPending=false;});
  await page.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();
  await page.getByLabel('Zweite Habituszone für den Lernabgleich').selectOption('binary_sensor.demo_b');
  await read.click();await page.getByText('Keine Lernfreigabe für diese Zuordnung.').waitFor();
  await page.getByLabel('Lernfreigabe für diese Zuordnung erteilen').check();
  await page.getByRole('button',{name:'Lernfreigabe speichern'}).click();
  await currentReview.waitFor();
  const dryBefore=await page.evaluate(()=>calls.filter(row=>row.operation==='scene_difference').length);
  await currentReview.click();
  await page.getByRole('heading',{name:'Zonenübergabe · manueller Automationsentwurf'}).waitFor();
  const finiteChoose=page.getByRole('button',{name:'Als Übergabeziel prüfen: Ankunftslicht'});
  await finiteChoose.waitFor();assert.equal(await page.evaluate(()=>calls.filter(row=>row.operation==='scene_difference').length),dryBefore);
  await finiteChoose.click();await draft.waitFor();
  assert.match(await draft.textContent(),/binary_sensor.demo_b · Aus → Ein.*binary_sensor.demo_a · Aus.*scene.fixture_arrival/);
  assert.equal(await page.evaluate(()=>calls.filter(row=>row.operation==='scene_difference').length),dryBefore+1);
  await backToRoute('binary_sensor.demo_a');
  await page.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();
  await page.getByLabel('Zweite Habituszone für den Lernabgleich').selectOption('binary_sensor.demo_b');
  await page.evaluate(()=>window.visibleRule=true);await read.click();await currentReview.waitFor();
  await currentReview.click();await finiteChoose.waitFor();await finiteChoose.click();await draft.waitFor();
  assert.match(await draft.textContent(),/Vorhandene Regeln zuerst prüfen.*Keine neue Automation vorgeschlagen/);
  assert.equal(await draft.getByRole('button',{name:'Vorhandenes Ankunftslicht'}).count(),1);
  assert.equal(await draft.getByText('Manueller Automationsentwurf · nicht ausführbar').count(),0);
  await backToRoute('binary_sensor.demo_a');
  await page.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();
  await page.getByLabel('Zweite Habituszone für den Lernabgleich').selectOption('binary_sensor.demo_b');
  await read.click();await currentReview.waitFor();
  // Finite reverse proposal B→A appears in the currently selected A view.
  // Return must restore that actual A view (not hardcode pair.from=B).
  await finiteSection.getByRole('button',{name:'Vorhandene Regeln und Nachlauf-Helfer prüfen',exact:true}).nth(1).click();
  await page.getByText(/Keine eindeutig bestätigte native Lichtszene/).waitFor();
  await backToRoute('binary_sensor.demo_a');
  await page.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();
  await page.getByLabel('Zweite Habituszone für den Lernabgleich').selectOption('binary_sensor.demo_b');
  await read.click();await currentReview.waitFor();
  await currentReview.evaluate(el=>window.registryStaleFiniteCTA=el);
  await read.evaluate(el=>window.registryStaleFiniteRead=el);
  await select.evaluate(el=>window.registryStalePeer=el);
  const registryBaseline=await page.evaluate(()=>calls.length);
  await page.evaluate(()=>{const panel=document.querySelector('ps-zone-action');panel.nativeZoneMenuRegistry=(panel.nativeZoneMenuRegistry??0)+1;panel.brainSensorFeed?.(panel.ha.states);});
  await finiteSection.waitFor({state:'detached'});
  assert.equal(await select.count(),0);
  assert.equal(await page.getByText(/3 passende Folgen · 2 Gegenbeispiele/).count(),0);
  await page.evaluate(()=>{window.registryStaleFiniteCTA.click();window.registryStaleFiniteRead.click();
    window.registryStalePeer.value='binary_sensor.demo_b';window.registryStalePeer.dispatchEvent(new Event('change'));});
  assert.equal(await page.evaluate(()=>calls.length),registryBaseline,'retired finite controls make no command/read/editor navigation');
  await page.evaluate(()=>{const panel=document.querySelector('ps-zone-action');panel.nativeZoneMenuRegistry=(panel.nativeZoneMenuRegistry??0)+1;panel.brainSensorFeed?.(panel.ha.states);});
  await routeZone.selectOption('binary_sensor.demo_b');await routeZone.selectOption('binary_sensor.demo_a');
  assert.equal(await select.count(),0,'registry continuation and navigation alone do not revive the lease');
  assert.equal(await page.evaluate(()=>calls.length),registryBaseline);
  await page.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();await select.waitFor();
  assert.equal(await page.evaluate(()=>calls.length),registryBaseline+1,'fresh deliberate history only');
  await select.selectOption('binary_sensor.demo_b');await read.waitFor();
  assert.equal(await page.evaluate(()=>calls.length),registryBaseline+1,'choose only, no automatic status');
  await read.click();await currentReview.waitFor();
  assert.equal(await page.evaluate(()=>calls.length),registryBaseline+2,'deliberate status only');
  if(freshRequalifiedCTA){
    // Use this freshly qualified CTA, not an earlier positive route lease.
    await page.evaluate(()=>window.visibleRule=false);
    const freshBaseline=await page.evaluate(()=>calls.length);
    await page.evaluate(()=>window.registryStaleFiniteCTA.click());
    assert.equal(await page.evaluate(()=>calls.length),freshBaseline,'stale CTA still inert after fresh authority');
    await currentReview.click();
    await page.getByRole('heading',{name:'Zonenübergabe · manueller Automationsentwurf'}).waitFor();
    await finiteChoose.waitFor();
    const editorReads=await page.evaluate(before=>calls.slice(before),freshBaseline);
    assert.deepEqual(editorReads.map(row=>row.operation).sort(),['brain_topology','workspace']);
    assert(editorReads.every(row=>row.args.anchor==='binary_sensor.demo_b'),'one existing target editor pair');
    await finiteChoose.click();await draft.waitFor();
    assert.match(await draft.textContent(),/nicht ausführbar.*binary_sensor.demo_b · Aus → Ein.*binary_sensor.demo_a · Aus.*scene.fixture_arrival.*Nicht gespeichert oder aktiviert/);
    assert.deepEqual(await page.evaluate(before=>calls.slice(before),freshBaseline+2),[
      {operation:'scene_difference',args:{anchor:'binary_sensor.demo_b',entity:'scene.fixture_arrival',revision:'c'.repeat(64)}}]);
    assert.equal(await draft.locator('textarea').count(),0);
    await backToRoute('binary_sensor.demo_a');
    await page.evaluate(()=>window.visibleRule=true);
    await page.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();await select.waitFor();
    await select.selectOption('binary_sensor.demo_b');await read.waitFor();
    await read.click();await currentReview.waitFor();
    console.log((app?'App mirror':'Native')+width+': fresh registry-qualified CTA reached exact target/editor and one deliberate dry comparison; old CTA inert, no added commands');
  }
  await page.evaluate(()=>{const panel=document.querySelector('ps-zone-action');panel.nativeZoneMenuRegistry=(panel.nativeZoneMenuRegistry??0)+1;panel.brainSensorFeed?.(panel.ha.states);});
  await finiteSection.waitFor({state:'detached'});
  await routeZone.selectOption('binary_sensor.demo_b');
  await page.getByRole('button',{name:'Automationen der Zone Flur öffnen'}).click();
  await page.getByRole('heading',{name:'Vorhandenes Ankunftslicht',exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Zonenübergabe · manueller Automationsentwurf'}).count(),0,'ordinary deliberate rule navigation remains after invalidation');
  assert.equal(await finiteChoose.count(),0);

  assert.deepEqual(await page.evaluate(()=>calls.filter(row=>row.operation==='scene_difference').map(row=>row.args.entity)),Array(freshRequalifiedCTA?6:5).fill('scene.fixture_arrival'));
  assert.equal(await page.evaluate(()=>calls.some(row=>['scene_preview','scene_existing','confirm','automation_yaml'].includes(row.operation))),false);
  await page.close();console.log((app?'App':'Native')+width+': finite learning and manual scene-based handover, exact dry reads, existing-rule reuse and revocation');
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
