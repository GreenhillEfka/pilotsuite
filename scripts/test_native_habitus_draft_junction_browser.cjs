'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=file=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action/',file);
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===320&&process.argv.includes('--pointer-only')});
  page.setDefaultTimeout(5000);
  const assets={'brain-motion-routes-v1.js':'brain_motion_routes_view.js','brain-v7.js':'native_brain.js',
    'brain-scene-v5.js':'shared_brain_scene.js','habitus-native-preview-v1.js':'habitus_native_preview.js'};
  await page.route('http://pilot-fixture.test/**',r=>{
   const name=new URL(r.request().url()).pathname.slice(1);
   return assets[name]?r.fulfill({contentType:'application/javascript',path:source(assets[name])}):
     r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.goto('http://pilot-fixture.test/');
  await page.addScriptTag({path:source('zone.js')});
  await page.evaluate(()=>{
   const zones=[{anchor:'binary_sensor.fixture_a',name:'Arbeitszimmer',state:'on'},
                {anchor:'binary_sensor.fixture_b',name:'Flur',state:'off'}];
   const actor='fixture-admin',ids=['light.fixture_x','light.fixture_y','light.fixture_z'];
   const connection=Object.assign(new EventTarget(),{connected:true});
   const panel=document.querySelector('ps-zone-action');
   window.receipts=[];window.denySecond=false;window.noCoverage=false;window.capAnchor=null;window.finiteReady=false;
   panel.hass={connection,user:{id:actor,is_admin:true},config:{time_zone:'Europe/Berlin'},states:{
     'light.fixture_x':{attributes:{friendly_name:'Leuchte X'}},
     'light.fixture_y':{attributes:{friendly_name:'Leuchte Y'}},
   },async callWS(req){
    const type=req.type.split('/').pop();window.receipts.push([type,req.anchor??null,req.include_habitus_availability===true,req.operation??null]);
    if(type==='workspace'&&!req.anchor)return {zones};
    if(type==='brain_motion_routes'){
      const report={schema:'pilotsuite-motion-routes/1',recorded_inputs:2,assigned_inputs:2,
        window_start:Date.parse('2026-12-21T10:00:00Z')/1000,window_end:Date.parse('2026-12-21T16:00:00Z')/1000,
        proposal_review:{schema:'pilotsuite-motion-proposals/1',status:'coverage_unverified',proposals:[]},
        topology_configured:true,zones:[{a:zones[0].anchor,b:zones[1].anchor,confirmed:true,a_to_b:2,b_to_a:1}]};
      return window.deferRoutes?new Promise(resolve=>{window.finishRoutes=()=>resolve({...report,recorded_inputs:0});}):report;
    }
    if(type==='brain_topology')return {rules:[]};
    if(type==='manual_light_observation'){
      if(req.anchor!==zones[1].anchor)throw Error('wrong observation scope');
      if(req.operation==='stop')return {status:'stopped'};
      if(req.operation!=='read')throw Error('wrong observation operation');
      if(window.observationExpired)return {status:'unavailable'};
      return {status:'observing',positive_count:3,attested_arrival_count:3,complete_coverage:false,
        arrival_draft_readiness:{minimum_distinct_completed_arrivals:3,targets:[
          {entity:ids[0],attested_completed_arrivals:3,ready_for_review:true}
        ]}};
    }
    if(type==='workspace'){
     const row=zones.find(x=>x.anchor===req.anchor);
     if(!row)throw Error('wrong anchor');
     return {zone:row.name,readings:[],members:(window.denySecond?[ids[0]]:ids).map(entity=>({entity})),
       sensors:{items:[]},scenes:[],subrooms:[],rule_parameters:[],manual_light_observation:true,...(window.finiteReady?{habitus_finite_learning:true}:{}),
       ...(window.noCoverage
         ?req.include_habitus_availability===true?{habitus_availability:{schema:'pilotsuite/habitus-availability/1',
           anchor:window.capAnchor||row.anchor,actor,status:'coverage_unavailable'}}:{}
         :{habitus_preview:{schema:'pilotsuite/habitus-preview/1',anchor:row.anchor,actor,authorized:true,
         revision:'fixture-rev',preview:{status:'preview',apply_supported:false,definition:{
           triggers:[{trigger:'state',entity_id:row.anchor,from:'off',to:'on'}],
           conditions:[],actions:[{action:'light.turn_on',target:{entity_id:ids}}],
         }}}})};
    }
    throw Error('unexpected command '+type);
   }};
  });
  async function go(target){
   const brainNav=page.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'3D-Brain'});
   if(await brainNav.getAttribute('aria-pressed')!=='true')await brainNav.click();
   await page.getByText('Historische Bewegungswege',{exact:true}).click();
   await page.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();
   await page.getByText('Kein Vorschlag: vollständige zeitliche Abdeckung ist nicht nachgewiesen.').waitFor();
   await page.getByRole('combobox',{name:'Habituszone',exact:false}).selectOption(target);
   const name=target.endsWith('_b')?'Flur':'Arbeitszimmer';
   await page.getByRole('button',{name:'Automationen der Zone '+name+' öffnen'}).click();
  }
  await page.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'3D-Brain'}).click();
  const heading=page.getByText('Historische Bewegungswege',{exact:true});
  const load=page.getByRole('button',{name:'Letzte sechs Stunden laden'});
  const reads=()=>page.evaluate(()=>window.receipts.filter(([op])=>op==='brain_motion_routes').length);
  if(process.argv.includes('--contextual-only')){
   await page.getByRole('button',{name:'In Flur zoomen',exact:true}).press('Enter');
   await page.getByRole('heading',{name:'Zonenkarte: Flur',exact:true}).waitFor();
   const context=page.getByRole('button',{name:'Übergabe / Wegkarte prüfen',exact:true});
   const back=page.getByRole('button',{name:'Zurück zur Zonenkarte: Flur',exact:true});
   const count=await reads();await context.press('Enter');await load.waitFor();
   assert.equal(await reads(),count,'context only opens the existing disclosure, no automatic history read');
   assert.equal(await load.evaluate(el=>el.getRootNode().activeElement===el),true);
   assert.equal(await back.textContent(),'Zurück zur Zonenkarte: Flur','selected source is visible even before the historical read');
   const bounds=await back.boundingBox();assert(bounds.x>=0&&bounds.x+bounds.width<=width&&bounds.height>=44);
   await load.press('Enter');const chooser=page.getByRole('combobox',{name:'Habituszone',exact:false});await chooser.waitFor();
   assert.equal(await chooser.inputValue(),'binary_sensor.fixture_b');assert.equal(await reads(),count+1);
   await page.getByText('Hinaus → Arbeitszimmer: 1 (100 %)',{exact:true}).waitFor();
   assert.equal(await page.locator('.brain-verified-live').count(),0,'historical route never becomes a live Brain path');
   if(process.env.PILOTSUITE_VISUAL_SCREENSHOTS)await page.locator('details').filter({has:heading}).screenshot({path:path.join(process.env.PILOTSUITE_VISUAL_SCREENSHOTS,'brain-route-context-'+width+'.png')});
   await chooser.selectOption('binary_sensor.fixture_a');await back.press('Enter');await load.waitFor({state:'hidden'});
   assert.equal(await context.evaluate(el=>el.getRootNode().activeElement===el),true);
   await context.press('Enter');await chooser.waitFor();assert.equal(await chooser.inputValue(),'binary_sensor.fixture_b');
   assert.equal(await reads(),count+1,'reopening uses already loaded map and resets exact selected zone');
   // Context change/revocation must not leave the old scoped return active.
   const stale=await context.elementHandle();
   await page.evaluate(()=>{const panel=document.querySelector('ps-zone-action');panel.hass={...panel.ha,user:{id:'fixture-admin',is_admin:false}};});
   await load.waitFor({state:'hidden'});await stale.evaluate(el=>el.click());assert.equal(await load.isVisible(),false);assert.equal(await reads(),count+1);
   assert.equal(page.context().pages().length,1);assert.equal(await page.evaluate(()=>receipts.some(([op])=>['preview','confirm','call_service','automation_yaml'].includes(op))),false);
   console.log(width+': exact selected-zone Wegkarte context, explicit single read, correct direction, reused loaded map, return focus and revoked stale action inert');
   await page.close();continue;
  }
  await heading.press('Enter');
  if(process.argv.includes('--pointer-only')){
    await load.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    const hit=()=>load.evaluate(el=>{
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return {x,y,w:r.width,h:r.height,hit:el.getRootNode().elementFromPoint(x,y)===el,
        disabled:el.matches(':disabled,[aria-disabled="true"]')};
    });
    const first=await hit();
    await page.waitForTimeout(100);
    const second=await hit();
    assert.deepEqual(first,second,'idle pointer geometry must not shift');
    assert(first.hit&&first.w>0&&first.h>0&&!first.disabled,JSON.stringify(first));
    if(width===320)await page.touchscreen.tap(first.x,first.y);
    else await page.mouse.click(first.x,first.y);
    await page.getByText(/Zuletzt geladener Stand · 21.12.26, 11:00 bis 21.12.26, 17:00/).waitFor();
    assert.equal(await reads(),1,'one unforced click/tap starts exactly one read');
    console.log(width+': unforced pointer activation and exact historical interval');
    await page.close();
    continue;
  }
  if(process.argv.includes('--fast-reopen')){
    await load.press('Enter');
    const prior=page.getByText(/Aufzeichnungen für 2 von 2/);
    await prior.waitFor();
    await page.evaluate(()=>window.deferRoutes=true);
    await load.press('Enter');
    await page.getByText(/Sensorfolgen werden gelesen.*Zuletzt geladener Stand · 21.12.26, 11:00 bis 21.12.26, 17:00/).waitFor();
    await heading.evaluate(el=>{
      const disclosure=el.parentElement;
      disclosure.open=false;disclosure.open=true;
      window.finishRoutes();window.deferRoutes=false;
    });
    await page.waitForTimeout(100);
    assert.equal(await prior.count(),1,'coalesced close/reopen must preserve the prior completed report');
    assert.equal(await page.getByText(/Aufzeichnungen für 0 von 2/).count(),0);
    assert.equal(await load.isEnabled(),true);
    assert.equal(await reads(),2,'reopening must not trigger another read');
    console.log(width+': closing and reopening before the browser toggle event discards the old response');
    await page.close();
    continue;
  }
  for(const previous of [false,true]){
    if(previous){
      const beforePointer=await reads();
      await load.press('Enter');
      await page.getByText(/Aufzeichnungen für 2 von 2/).waitFor();
      await page.getByText(/Zuletzt geladener Stand · 21.12.26, 11:00 bis 21.12.26, 17:00/).waitFor();
      assert.equal(await reads(),beforePointer+1,'idle click or touch must initiate exactly one read');
    }
    await page.evaluate(()=>window.deferRoutes=true);
    await load.press('Enter');
    await page.getByText(/Sensorfolgen werden gelesen/).waitFor();
    assert.equal(await load.evaluate(el=>el.getRootNode().activeElement===el),true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await heading.evaluate(el=>el.getRootNode().activeElement?.outerHTML.slice(0,200)),
      await heading.evaluate(el=>el.outerHTML.slice(0,200)), 'reverse tab should reach the disclosure');
    await heading.press('Enter');
    await page.evaluate(()=>{window.finishRoutes();window.deferRoutes=false;});
    const before=await reads();
    await heading.press('Enter');
    assert.equal(await heading.evaluate(el=>el.getRootNode().activeElement===el),true);
    await heading.press('Tab');
    assert.equal(await load.evaluate(el=>el.getRootNode().activeElement===el),true);
    assert.equal(await load.isEnabled(),true);
    assert.equal(await page.getByText(/Aufzeichnungen für 0 von 2/).count(),0);
    assert.equal(await page.getByText(/Aufzeichnungen für 2 von 2/).count(),previous?1:0);
    assert.equal(await reads(),before,'reopen must not automatically reread');
  }
  await heading.press('Enter');
  await go('binary_sensor.fixture_b');
  await page.getByRole('heading',{name:'Habitus-Entwurf prüfen'}).waitFor();
  assert.equal(await page.getByText('Leuchte Y',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Geprüften Vorschlag öffnen'}).click();
  await page.getByText('Ungespeichert · reine Vorschau',{exact:true}).waitFor();
  assert.equal(await page.getByText('Leuchte Y',{exact:true}).first().isVisible(),true);
  const draft=page.getByRole('region',{name:'Habitus-Regelvorschlag'});
  await draft.getByRole('checkbox',{name:'light.fixture_z'}).uncheck();
  await draft.getByRole('button',{name:'Geprüften YAML-Entwurf vorbereiten'}).click();
  const yaml=draft.getByRole('textbox',{name:'Ungespeicherter YAML-Entwurf'});
  await yaml.waitFor();
  assert.match(await yaml.inputValue(),/entity_id: binary_sensor.fixture_b/);
  assert.match(await yaml.inputValue(),/light.fixture_x[\s\S]*light.fixture_y/);
  assert.doesNotMatch(await yaml.inputValue(),/light.fixture_z/);
  assert.equal(await yaml.getAttribute('readonly'),'');
  assert.equal(await draft.getByRole('button',{name:/speichern|aktivieren/i}).count(),0);
  await page.evaluate(()=>{window.denySecond=true;});
  await draft.getByRole('button',{name:'Geprüften YAML-Entwurf vorbereiten'}).click();
  await draft.getByText('Beleg oder Zonenzuordnung hat sich geändert. Kein YAML-Entwurf vorbereitet.').waitFor();
  assert.equal(await yaml.isVisible(),false);
  assert(await page.evaluate(()=>window.receipts.some(([type,anchor])=>type==='workspace'&&anchor==='binary_sensor.fixture_b')));
  const readsBefore=await page.evaluate(()=>window.receipts.filter(([op])=>op==='brain_motion_routes').length);
  await page.evaluate(()=>{window.denySecond=true;});
  await page.getByRole('button',{name:'Zurück zur Wegkarte'}).click();
  const chooser=page.getByRole('combobox',{name:'Habituszone',exact:false});
  await chooser.waitFor();
  assert.equal(await chooser.inputValue(),'binary_sensor.fixture_b');
  assert.equal(await page.evaluate(()=>window.receipts.filter(([op])=>op==='brain_motion_routes').length),readsBefore+1);
  assert.equal(await page.getByText('Ungespeichert · reine Vorschau',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Automationen der Zone Flur öffnen'}).click();
  await page.getByText(/Kein bestätigter Entwurf für diese Zone/).waitFor();
  await page.evaluate(()=>{window.noCoverage=true;window.capAnchor='binary_sensor.fixture_a';});
  await go('binary_sensor.fixture_b');
  await page.getByText(/Bewegungswege allein sind kein Automationsvorschlag/).waitFor();
  await page.evaluate(()=>{window.capAnchor=null;});
  await go('binary_sensor.fixture_b');
  await page.getByText(/durchgängige Auswertung von Ankünften/).waitFor();
  await page.evaluate(()=>window.finiteReady=true);await go('binary_sensor.fixture_b');
  await page.getByText(/bewusst gestartete begrenzte Lernbeobachtung ist in der Habitus-Engine verfügbar/).waitFor();
  assert.equal(await page.getByRole('button',{name:'Geprüften Vorschlag öffnen'}).isVisible(),false);
  const availabilityReads=await page.evaluate(()=>window.receipts.filter(([op,,flag])=>op==='workspace'&&flag));
  assert(availabilityReads.length>=3&&availabilityReads.every(([,id])=>id==='binary_sensor.fixture_b'));
  assert.equal(await page.getByRole('button',{name:'Geprüften Vorschlag öffnen'}).isVisible(),false);
  assert((await page.evaluate(()=>window.receipts)).every(([type])=>['workspace','brain_motion_routes','brain_topology'].includes(type)));
  const inspect=page.getByRole('button',{name:'Beobachtung prüfen'});
  const lifecycle=page.getByRole('status').filter({hasText:'Beobachtung beim letzten Abruf aktiv.'});
  const confirmations=page.getByText('Bisher in dieser Beobachtung bestätigt: 3 manuelle Einschaltungen.',{exact:true});
  const diagnosis=page.getByText(/^Diagnose: 3 belegte Ankünfte/);
  const review=page.getByRole('button',{name:/Entwurf prüfen: Leuchte X/});
  await inspect.click();
  await lifecycle.waitFor();
  await confirmations.waitFor();
  await diagnosis.waitFor();
  await review.click();
  const observationDraft=page.getByRole('textbox',{name:'Ungespeicherter Lichtregel-Entwurf'});
  await observationDraft.waitFor();
  assert.match(await observationDraft.inputValue(),/entity_id: binary_sensor.fixture_b/);
  assert.match(await observationDraft.inputValue(),/entity_id: light.fixture_x/);
  assert.equal(await observationDraft.getAttribute('readonly'),'');
  const operations=()=>page.evaluate(()=>window.receipts.filter(([type])=>type==='manual_light_observation')
    .map(([,anchor,,operation])=>[anchor,operation]));
  const scoped=ops=>ops.map(op=>['binary_sensor.fixture_b',op]);
  assert.deepEqual(await operations(),scoped(['read','read']));
  await page.getByRole('button',{name:'Beobachtung beenden'}).click();
  await page.getByRole('status').filter({hasText:'Beobachtung beendet.'}).waitFor();
  assert.equal(await confirmations.count()+await diagnosis.count()+await review.count(),0);
  assert.equal(await observationDraft.isVisible(),false);
  await inspect.click();
  await lifecycle.waitFor();
  await confirmations.waitFor();
  await diagnosis.waitFor();
  await page.evaluate(()=>{window.observationExpired=true;});
  await inspect.click();
  await page.getByRole('status').filter({hasText:'Keine laufende Beobachtung bestätigt.'}).waitFor();
  assert.equal(await confirmations.count()+await diagnosis.count()+await review.count(),0);
  assert.equal(await observationDraft.isVisible(),false);
  assert.deepEqual(await operations(),scoped(['read','read','stop','read','read']));
  console.log(`native Wegkarte → scoped Habitus editor and distinct observation lifecycle/counts; stop/expiry clear old findings at ${width}px`);
  await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
