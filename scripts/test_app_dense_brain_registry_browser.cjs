'use strict';
// Actual embedded App panel lifecycle with explicit synthetic authenticated registry-watch facade.
// No Core or household; pure transport ownership tested separately.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
for(const app of [true])for(const width of [320,1280]){
 if(process.env.PS_DENSE_CASE&&process.env.PS_DENSE_CASE!==(app?'app':'native')+width)continue;
 const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===320,reducedMotion:width===320?'reduce':'no-preference'});
 page.setDefaultTimeout(10000);
 const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action'),
  assets={'brain-v7.js':app?'brain-v7.js':'native_brain.js','brain-scene-v5.js':app?'brain-scene-v5.js':'shared_brain_scene.js'},origin='https://dense-coverage.fixture';
 await page.route(origin+'/**',req=>{const file=assets[new URL(req.request().url()).pathname.split('/').pop()];return file?
  req.fulfill({path:path.join(root,file),contentType:'application/javascript'}):req.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style>'+(app?'<ps-zone-action data-pilot-app-shell="true"></ps-zone-action>':'<ps-zone-action></ps-zone-action>')});});
 await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
 const host=page.locator('body > ps-zone-action');
 await host.evaluate((el,app)=>{
  window.host=el;window.ops=[];window.originals=[];window.verifies=[];window.heldVerify=null;window.verifyRelease=null;window.total=144;window.missingTopology=false;window.registryMode='hold';window.registryTickets=[];window.holdWorkspace=false;window.pendingWorkspace=null;
  window.emitRegistry=()=>{for(const t of [...registryTickets])if(!t.stopped)t.invalidate();};
  const watch=invalidate=>{const t={invalidate,stopped:false,resolve:null};registryTickets.push(t);
   const ready=registryMode==='hold'?new Promise(resolve=>t.resolve=resolve):Promise.resolve(registryMode==='ready');
   return {ready,stop(){t.stopped=true;t.resolve?.(false);}};};
  const anchor='binary_sensor.office',other='binary_sensor.other',domains=['sensor','sensor','binary_sensor','light','switch','input_number','input_boolean','fan'];
  const roster=Array.from({length:160},(_,i)=>({entity:domains[i%domains.length]+'.fixture_'+String(i).padStart(3,'0'),name:[100,108].includes(i)?'Gleichnamiger Schalter':'Fixture '+String(i).padStart(3,'0')}));
  const stateFor=row=>({entity_id:row.entity,state:row.entity.startsWith('sensor.')?'20':'off',attributes:{friendly_name:row.name,...(row.entity.startsWith('sensor.')?{unit_of_measurement:'°C',device_class:'temperature'}:{})}});
  const states=Object.fromEntries(roster.map(row=>[row.entity,stateFor(row)]));
  for(const zone of [anchor,other])states[zone]={entity_id:zone,state:'off',attributes:{device_class:'occupancy'}};
  states['sensor.foreign']={entity_id:'sensor.foreign',state:'999',attributes:{friendly_name:'Foreign sensor',unit_of_measurement:'°C'}};
  states['light.foreign']={entity_id:'light.foreign',state:'on',attributes:{friendly_name:'Foreign light'}};
  for(let i=0;i<8;i++){const entity='automation.fixture_'+i;states[entity]={entity_id:entity,state:'on',attributes:{friendly_name:'Fixture Regel '+i}};}
  window.model=()=>{
   const ruleCount=total>=100?8:1,entities=(total>=100?roster:roster.filter(r=>!r.entity.startsWith('fan.'))).slice(0,total-ruleCount),sensors=entities.filter(r=>/^(sensor|binary_sensor)\./.test(r.entity)),members=entities.filter(r=>!/^(sensor|binary_sensor)\./.test(r.entity));
   const helpers=members.filter(r=>/^input_(boolean|number)\./.test(r.entity)),lights=members.filter(r=>/^(light|switch)\./.test(r.entity));
   const rules=Array.from({length:ruleCount},(_,i)=>({entity:'automation.fixture_'+i,name:'Fixture Regel '+i,state:'on',incomplete:false,
    sources:sensors.slice(0,total>=100?24:8).concat({entity:'sensor.foreign'}).map(r=>({kind:'state',entity:r.entity})),
    targets:lights.slice(0,total>=100?20:8).map(r=>r.entity).concat('light.foreign'),
    conditions:[{scope:'global',items:[{kind:'state',entities:[helpers[i%helpers.length].entity],state:'on'}]}]}));
   return {entities,sensors,members,rules,ids:entities.map(r=>r.entity).concat(missingTopology?[]:rules.map(r=>r.entity))};
  };
  const conn=Object.assign(new EventTarget(),{connected:true}),user={id:'fixture',is_admin:true};
  const verify=async req=>{verifies.push(req.entity);if(heldVerify===req.entity)await new Promise(resolve=>window.verifyRelease=resolve);return req.isCurrent()&&model().members.some(r=>r.entity===req.entity);};
  el.hass={connection:conn,user,states,entities:{},panelContract:{mode:'native',legacy:false},callWS:async req=>{
   ops.push(req);const m=model();
   if(req.type.endsWith('/workspace')){const result=req.anchor?
    {zone:req.anchor===anchor?'Arbeitsbereich':'Nebenbereich',presence:'off',members:m.members,sensors:{items:m.sensors.map(r=>({...r,unit:r.entity.startsWith('sensor.')?'°C':null})),truncated:false},
     device_scope:{devices:[],standalone:[],players:[],cameras:[]},subrooms:[],scenes:[],thermostats:[],vacuums:[],
     ...(req.include_history_sources?{history_sources:m.sensors.map(r=>({entity:r.entity,unit:r.entity.startsWith('sensor.')?'°C':null}))}:{})}:
    {zones:[{anchor,name:'Arbeitsbereich',state:'off'},{anchor:other,name:'Nebenbereich',state:'off'}]};
    if(req.include_device_scope===true&&holdWorkspace){holdWorkspace=false;await new Promise(resolve=>window.pendingWorkspace=resolve);}
    return result;}
   if(req.type.endsWith('/brain_topology'))return missingTopology?{}:{rules:m.rules};
   if(req.type.endsWith('/brain_runs'))return {runs:[]};
   if(req.type==='history/history_during_period')return Object.fromEntries(req.entity_ids.map(id=>[id,[]]));
   return {};
  },...(app?{watchNativeBrainScope:watch,verifyBrainDetails:verify,verifyZoneDetails:verify}:{})};
  document.addEventListener('hass-more-info',e=>originals.push(e.detail.entityId));el.openView('brain',{anchor});
 },app);
 const full=host.locator('.brain-panel'),toggle=surface=>surface.locator('[data-brain-map-density-toggle]'),stage=surface=>surface.locator('.brain-figure'),
  scoped=()=>page.evaluate(()=>ops.filter(row=>row.type.endsWith('/workspace')&&row.anchor&&row.include_device_scope===true).length);
 const waitWatch=async n=>page.waitForFunction(n=>registryTickets.length>=n,n);
 const count=()=>page.evaluate(()=>registryTickets.length);
 const retry=host.getByRole('button',{name:'Zone im Brain neu lesen',exact:true});
 // Assigning hass starts House before entering Full. Its logical watch must be
 // retired, not counted or resolved as the Full watch. Bind the actual live
 // ticket by index; no automatic scoped read may precede its acknowledgement.
 const initialTicket=await page.waitForFunction(()=>{
  const active=registryTickets.map((ticket,index)=>({ticket,index})).filter(row=>!row.ticket.stopped);
  return host.nativeView==='brain'&&registryTickets.length===2&&registryTickets[0].stopped&&active.length===1&&
    active[0].index===1&&typeof active[0].ticket.resolve==='function'?active[0].index:false;
 });
 const initialFull=await initialTicket.jsonValue();await initialTicket.dispose();assert.equal(initialFull,1);assert.equal(await scoped(),0);
 await page.evaluate(index=>{const ticket=registryTickets[index];if(ticket.stopped||typeof ticket.resolve!=='function')throw Error('Full watch no longer active');window.holdWorkspace=true;ticket.resolve(true);},initialFull);
 await page.waitForFunction(()=>typeof pendingWorkspace==='function');assert.equal(await scoped(),1);
 assert.equal(await page.evaluate(index=>!registryTickets[index].stopped,initialFull),true);
 // Registry changes before the held workspace response: no old projection may be published.
 await page.evaluate(()=>{window.total=143;window.registryMode='ready';emitRegistry();pendingWorkspace();pendingWorkspace=null;});
 await retry.waitFor();await page.waitForTimeout(100);assert.equal(await page.evaluate(index=>registryTickets[index].stopped,initialFull),true);assert.equal(await full.locator('[data-brain-complete-inventory],[data-brain-coverage-map]').count(),0);assert.equal(await scoped(),1);
 await retry.click();await full.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();await toggle(full).waitFor();assert.equal(await scoped(),2);
 await toggle(full).press('Enter');assert.match(await full.locator('[data-brain-coverage-status]').textContent(),/^143 geladene bestätigte Entitäten/);
 await stage(full).locator('[data-brain-coverage-group="lights"]').press('Enter');
 const oldPin=await stage(full).locator('[data-brain-key="light.fixture_003"]').elementHandle(),oldBack=await full.locator('[data-brain-coverage-back]').elementHandle();
 await page.evaluate(()=>window.heldVerify='light.fixture_003');await stage(full).locator('[data-brain-key="light.fixture_003"]').press('Enter');await page.waitForFunction(()=>typeof verifyRelease==='function');
 const oldPanel=await full.elementHandle(),before=await scoped();
 await page.evaluate(()=>{window.total=142;emitRegistry();heldVerify=null;verifyRelease();verifyRelease=null;});
 await full.getByRole('heading',{name:'Zonenzuordnung nicht mehr bestätigt'}).waitFor();assert(await oldPanel.evaluate(el=>el.isConnected));assert.equal(await oldPin.evaluate(el=>el.isConnected),false);
 await oldPin.evaluate(el=>el.click());await oldBack.evaluate(el=>el.click());await page.waitForTimeout(120);
 assert.equal(await host.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'}).count(),0);assert.equal(await host.locator('[data-brain-complete-inventory],.brain-region').count(),0);
 assert.equal(await scoped(),before);assert.equal(await page.evaluate(()=>ops.filter(row=>row.type.endsWith('/inspect')).length),0);
 await retry.click();await toggle(full).waitFor();await toggle(full).press('Enter');assert.match(await full.locator('[data-brain-coverage-status]').textContent(),/^142 geladene bestätigte Entitäten/);
 // Replaced generation: an old invalidation is harmless to the fresh exact view.
 await page.evaluate(index=>registryTickets[index].invalidate(),initialFull);assert.equal(await stage(full).getAttribute('data-brain-coverage-map'),'groups');
 console.log('App',width,'Full exact pre-read watch/held response invalidation, held original denied, same mounted neutral, stale event and explicit fresh recovery, no extra query');
 // Mini uses the existing shared device projection owner. Registry readiness must
 // precede the shared read even if another normal consumer would start it.
 const topologyReads=()=>page.evaluate(()=>ops.filter(row=>row.type.endsWith('/brain_topology')&&row.anchor==='binary_sensor.office').length);
 const oldWatches=await count(),oldReads=await scoped(),oldTopology=await topologyReads();await page.evaluate(()=>{registryMode='hold';host.openView('zones',{anchor:'binary_sensor.office'});});
 const mini=host.locator('[data-ps-mini-brain]');await mini.waitFor();await waitWatch(oldWatches+1);
 assert.equal(await scoped(),oldReads);assert.equal(await topologyReads(),oldTopology);
 // Registry notice in the pre-ACK gap must not dispatch either deep read.
 await page.evaluate(()=>{registryMode='ready';emitRegistry();registryTickets.at(-1).resolve?.(true);});
 await mini.getByText('Zonenzuordnung nicht mehr aktuell. Bitte erneut lesen.',{exact:true}).waitFor();
 assert.equal(await scoped(),oldReads);assert.equal(await topologyReads(),oldTopology);assert.equal(await toggle(mini).count(),0);
 await mini.getByRole('button',{name:'Zonenstruktur neu lesen',exact:true}).click();
 await mini.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();await toggle(mini).waitFor();
 assert.equal(await scoped(),oldReads+1);assert.equal(await topologyReads(),oldTopology+1);await toggle(mini).press('Enter');await stage(mini).locator('[data-brain-coverage-group="sensors"]').press('Enter');
 const miniRead=await scoped(),miniInspect=await page.evaluate(()=>ops.filter(r=>r.type.endsWith('/inspect')).length),staleMini=await mini.locator('[data-brain-coverage-back]').elementHandle();await page.evaluate(()=>{registryMode='denied';total=141;emitRegistry();});
 await mini.getByText('Zonenzuordnung nicht mehr aktuell. Bitte erneut lesen.',{exact:true}).waitFor();assert.equal(await mini.locator('.brain-region,[data-brain-complete-inventory]').count(),0);
 await staleMini.evaluate(el=>el.click());assert.equal(await scoped(),miniRead);assert.equal(await page.evaluate(()=>ops.filter(r=>r.type.endsWith('/inspect')).length),miniInspect);
 // An optional watch denial preserves the ordinary compact workspace but not new dense disclosure.
 const graph=mini.getByRole('button',{name:'Zonenstruktur neu lesen',exact:true});await graph.click();await mini.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
 assert.equal(await toggle(mini).count(),0);assert.equal(await scoped(),miniRead+1);assert.equal(await stage(mini).getAttribute('data-brain-coverage-map'),null);
 // Only another deliberate close/reopen starts a fresh watch and existing Mini read.
 const watchAfterDenied=await count();await page.evaluate(()=>{registryMode='ready';});await mini.locator('summary').first().click();await page.waitForFunction(()=>!host.shadowRoot.querySelector('[data-ps-mini-brain]').open);await mini.locator('summary').first().click();
 await waitWatch(watchAfterDenied+1);await toggle(mini).waitFor();await toggle(mini).press('Enter');assert.match(await mini.locator('[data-brain-coverage-status]').textContent(),/^141 geladene bestätigte Entitäten/);
 assert.equal(await scoped(),miniRead+2);
 // A real panel utility pause invokes existing lifecycle; the watch stops
 // and no stale Mini graph reappears while the current document remains.
 const watchBeforePause=await count(),readsBeforePause=await scoped();await page.evaluate(()=>host.pauseBrainActivity());
 await mini.getByText('Zonenzuordnung nicht mehr aktuell. Bitte erneut lesen.',{exact:true}).waitFor();assert.equal(await scoped(),readsBeforePause);assert.equal(await count(),watchBeforePause);
 assert(await page.evaluate(()=>registryTickets.at(-1).stopped));
 console.log('App',width,'Mini shared watch-before-read, actual registry withdrawal, optional failure ordinary compact only, deliberate fresh recovery, utility stop; no duplicate scoped reads/actions');
 await page.close();
}
}finally{await browser.close()}})().catch(error=>{console.error(error);process.exitCode=1;});
