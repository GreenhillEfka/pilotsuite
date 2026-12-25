'use strict';
// Actual Native/App renderer and production panel lifecycle, synthetic
// authorized workspace/topology; no Core, household or service action.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
for(const app of [false,true])for(const width of [320,1280]){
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
  window.host=el;window.ops=[];window.originals=[];window.verifies=[];window.heldVerify=null;window.verifyRelease=null;window.total=39;window.missingTopology=false;
  const anchor='binary_sensor.office',other='binary_sensor.other',domains=['sensor','sensor','binary_sensor','light','switch','input_number','input_boolean','fan'];
  const roster=Array.from({length:160},(_,i)=>({entity:domains[i%domains.length]+'.fixture_'+String(i).padStart(3,'0'),name:[100,108].includes(i)?'Gleichnamiger Schalter':[0,135].includes(i)?'Seitenübergreifend':'Fixture '+String(i).padStart(3,'0')}));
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
   if(req.type.endsWith('/workspace'))return req.anchor?
    {zone:req.anchor===anchor?'Arbeitsbereich':'Nebenbereich',presence:'off',members:m.members,sensors:{items:m.sensors.map(r=>({...r,unit:r.entity.startsWith('sensor.')?'°C':null})),truncated:false},
     device_scope:{devices:[],standalone:[],players:[],cameras:[]},subrooms:[],scenes:[],thermostats:[],vacuums:[],
     ...(req.include_history_sources?{history_sources:m.sensors.map(r=>({entity:r.entity,unit:r.entity.startsWith('sensor.')?'°C':null}))}:{})}:
    {zones:[{anchor,name:'Arbeitsbereich',state:'off'},{anchor:other,name:'Nebenbereich',state:'off'}]};
   if(req.type.endsWith('/brain_topology'))return missingTopology?{}:{rules:m.rules};
   if(req.type.endsWith('/brain_runs'))return {runs:[]};
   if(req.type==='history/history_during_period')return Object.fromEntries(req.entity_ids.map(id=>[id,[]]));
   return {};
  },...(app?{watchNativeBrainScope:()=>({ready:Promise.resolve(true),stop(){}}),verifyBrainDetails:verify,verifyZoneDetails:verify}:{})};
  document.addEventListener('hass-more-info',e=>originals.push(e.detail.entityId));el.openView('brain',{anchor});
 },app);
 const sort=rows=>[...rows].sort(),groupOf=id=>/^(sensor|binary_sensor)\./.test(id)?'sensors':/^(light|switch)\./.test(id)?'lights':
  /^input_|^timer\.|^counter\.|^schedule\./.test(id)?'helpers':/^automation\./.test(id)?'automations':'other';
 const stage=scope=>scope.locator('.brain-figure'),toggle=scope=>scope.locator('[data-brain-map-density-toggle]');
 const currentNodes=scope=>stage(scope).locator('.brain-region[data-brain-key]'),projectionRows=scope=>currentNodes(scope).evaluateAll(rows=>rows.map(node=>({id:node.dataset.brainKey,role:node.dataset.brainCoverageRole??null,hidden:node.hidden})));
 const counts=()=>page.evaluate(()=>ops.length);
 const noAdded=async n=>{const delta=await page.evaluate(n=>ops.slice(n).map(r=>r.type),n);assert.deepEqual(delta,[],JSON.stringify(delta));};
 async function open(mode,total,missing=false,anchor='binary_sensor.office'){
  await page.evaluate(({mode,total,missing,anchor})=>{window.total=total;window.missingTopology=missing;host.openView(mode==='full'?'brain':'zones',{anchor});},{mode,total,missing,anchor});
  let scope=host;if(mode==='mini'){scope=host.locator('[data-ps-mini-brain]');await scope.waitFor();if(!await scope.evaluate(el=>el.open))await scope.locator('summary').first().click();}
  await scope.getByRole('heading',{name:'Zonenkarte: '+(anchor.endsWith('office')?'Arbeitsbereich':'Nebenbereich')}).waitFor();
  await currentNodes(scope).first().waitFor({state:'attached'});await page.waitForTimeout(100);return scope;
 }
 if(!process.env.PS_INVENTORY_HOMONYM_ONLY)for(const total of [39,40,41]){
  const scope=await open('full',total),map=stage(scope),n=await counts();
  if(total<=40){assert.equal(await map.getAttribute('data-brain-complete-map'),'');assert.equal(await currentNodes(scope).count(),total);
   assert.equal(await map.getAttribute('data-brain-coverage-map'),null);await toggle(scope).press('Enter');
   assert.equal(await map.getAttribute('data-brain-complete-map'),null);await toggle(scope).press('Enter');
   assert.equal(await currentNodes(scope).count(),total);assert.equal(await map.getAttribute('data-brain-coverage-map'),null);
  }else{
   assert.equal(await map.getAttribute('data-brain-complete-map'),null);assert((await currentNodes(scope).count())<total);
   await toggle(scope).press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');
   await scope.getByText('41 geladene bestätigte Entitäten',{exact:false}).first().waitFor();await toggle(scope).press('Enter');
   assert.equal(await map.getAttribute('data-brain-coverage-map'),null);
  }
  await noAdded(n);
 }
 for(const mode of ['full','mini']){
  let scope=await open(mode,144),map=stage(scope),n=await counts();
  assert.equal(await map.getAttribute('data-brain-coverage-map'),null);
  const model=await page.evaluate(()=>model()),expected=new Set(model.ids);
  const expectedGroups=new Map(['sensors','lights','helpers','automations','other'].map(key=>[key,sort([...expected].filter(id=>groupOf(id)===key))]));
  await toggle(scope).press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');
  assert.match(await scope.locator('[data-brain-coverage-status]').textContent(),/^144 geladene bestätigte Entitäten · 8 geladene Automationen/);
  // Homonyms in the whole loaded inventory (including another page) must
  // not be visually/verbally interchangeable even when their states match.
  const inventory=scope.locator('[data-brain-complete-inventory]'),inventoryRow=id=>inventory.locator('[data-brain-inventory-entity="'+id+'"]');
  const identity=async id=>{
   const row=inventoryRow(id),label=row.locator('.brain-inventory-identity');await label.waitFor();assert.equal(await label.textContent(),id);
   assert(await row.evaluate(el=>{const identity=el.querySelector('.brain-inventory-identity'),a=identity.getBoundingClientRect(),b=el.getBoundingClientRect(),button=el.querySelector('button');return a.left>=b.left-.5&&a.right<=b.right+.5&&el.scrollWidth<=el.clientWidth+2&&(!button||button.getBoundingClientRect().height>=44);}),id);
  };
  const unique=inventoryRow('sensor.fixture_001');assert.equal(await unique.locator('.brain-inventory-identity').count(),0);assert.equal(await unique.getByRole('button').getAttribute('aria-label'),'Fixture 001: Verlauf öffnen');
  await identity('sensor.fixture_000');assert.equal(await inventoryRow('fan.fixture_135').count(),0);
  assert.equal(await inventoryRow('sensor.fixture_000').getByRole('button').getAttribute('aria-label'),'Seitenübergreifend (sensor.fixture_000): Verlauf öffnen');
  await inventory.getByRole('button',{name:'Weitere Entitäten',exact:true}).press('Enter');await identity('fan.fixture_135');assert.equal(await inventoryRow('sensor.fixture_000').count(),0);
  await inventory.getByRole('button',{name:'Vorige Entitäten',exact:true}).press('Enter');await noAdded(n);
  for(const id of ['switch.fixture_100','switch.fixture_108']){
   await identity(id);const row=inventoryRow(id),action=row.getByRole('button',{name:'Gleichnamiger Schalter ('+id+'): Entitätsdetails öffnen',exact:true});
   assert.equal(await row.locator('.brain-inventory-value').textContent(),'Aus');
   assert.equal(await action.textContent(),'Gleichnamiger Schalter');const before=await counts();await action.press('Enter');
   if(app){const dialog=host.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'});await dialog.waitFor();assert.equal(await page.evaluate(()=>verifies.at(-1)),id);await dialog.getByRole('button',{name:'Details schließen'}).click();await dialog.waitFor({state:'detached'});
    const delta=await page.evaluate(n=>ops.slice(n),before);assert.equal(delta.length,1);assert.equal(delta[0].type,'pilotsuite_single_action/inspect');assert.equal(delta[0].entity,id);assert.equal(delta[0].anchor,'binary_sensor.office');}
   else{assert.equal(await page.evaluate(()=>originals.at(-1)),id);await noAdded(before);}
  }
  await page.evaluate(()=>{window.originals=[];window.verifies=[];});n=await counts();
  console.log(app?'App':'Native',width,mode,'inventory exact homonym IDs visible/accessibly distinct, across pages, unique unchanged; exact original routes and ordinary request bounds');
  if(process.env.PS_INVENTORY_HOMONYM_ONLY)continue;
  const groupPins=await map.locator('[data-brain-coverage-group]').evaluateAll(nodes=>nodes.map(pin=>{
   const stage=pin.closest('.brain-figure').getBoundingClientRect(),caption=pin.querySelector('.brain-coverage-caption'),r=caption.getBoundingClientRect();
   return {key:pin.dataset.brainCoverageGroup,count:caption.querySelector('strong').textContent,hidden:pin.hidden,
    fit:r.left>=stage.left-.5&&r.right<=stage.right+.5&&r.top>=stage.top-.5&&r.bottom<=stage.bottom+.5};
  }));
  assert.equal(groupPins.length,5);assert(groupPins.every(row=>!row.hidden&&row.fit),JSON.stringify(groupPins));
  for(const row of groupPins)assert.equal(row.count,expectedGroups.get(row.key).length+' Entitäten');
  assert.equal(await map.locator('.brain-rule-association,.brain-configured-edge,.brain-running-path,.brain-verified-live').count(),0);
  const seen=[],knownPageLinks=[],groupPages=[];let hiddenMarkers=0;
  for(const [key,expectedGroup] of expectedGroups){
   const group=map.locator('[data-brain-coverage-group="'+key+'"]');
   await group.press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'page');
   const groupPager=scope.locator('[data-pager="coverage-entities"]'),relPager=scope.locator('[data-pager="coverage-relations"]');
   let primaryPage=0;
   while(true){
    const first=await projectionRows(scope),primary=first.filter(row=>row.role==='primary').map(row=>row.id);
    assert.deepEqual(sort(primary),expectedGroup.slice(primaryPage*24,(primaryPage+1)*24));seen.push(...primary);
    assert(primary.length<=24);let relationPage=0;
    while(true){
     const rows=await projectionRows(scope),all=rows.map(row=>row.id);
     assert.equal(new Set(all).size,all.length);assert(all.every(id=>expected.has(id)));assert(rows.length<=40);
     assert.deepEqual(sort(rows.filter(row=>row.role==='primary').map(row=>row.id)),sort(primary));
     assert(rows.filter(row=>row.role==='context').length<=16);hiddenMarkers+=rows.filter(row=>row.hidden).length;
     assert.deepEqual(sort(await scope.locator('[data-brain-node-entity][data-brain-coverage-role]').evaluateAll(nodes=>nodes.map(el=>el.dataset.brainNodeEntity))),sort(all));
     const note=await scope.locator('[data-brain-coverage-links]').textContent(),match=note.match(/^(\d+) bekannte konfigurierte Verbindungen eingezeichnet · (\d+) weitere/);
     assert(match,note);assert(Number(match[1])<=128);
     assert.equal(await map.locator('.brain-rule-association').count(),Number(match[1]));
     assert.equal(await map.locator('.brain-running-path,.brain-verified-live,.brain-timer-active').count(),0);
     knownPageLinks.push(Number(match[1]));relationPage++;
     const next=relPager.getByRole('button',{name:'Weitere Verbindungen',exact:true});
     if(!await next.count()||!await next.isEnabled())break;assert(relationPage<64);await next.press('Enter');
    }
    groupPages.push([key,primaryPage,relationPage]);primaryPage++;
    const next=groupPager.getByRole('button',{name:'Weitere Kartenpunkte',exact:true});
    if(!await next.count()||!await next.isEnabled())break;assert(primaryPage<32);await next.press('Enter');
   }
   await scope.locator('[data-brain-coverage-back]').press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');
  }
  assert.deepEqual(sort(seen),sort(expected));assert.equal(new Set(seen).size,seen.length);assert(knownPageLinks.some(n=>n>0));assert(groupPages.some(row=>row[2]>1));
  assert.equal(await map.locator('[data-brain-key="light.foreign"],[data-brain-key="sensor.foreign"]').count(),0);
  await noAdded(n);
  // Detached previous page sensor marker AND existing list history action cannot reopen.
  await map.locator('[data-brain-coverage-group="sensors"]').press('Enter');
  const staleSensor=await map.locator('[data-brain-key="sensor.fixture_000"]').elementHandle(),staleHistory=await scope.locator('[data-brain-sensor-history-launch="sensor.fixture_000"]').first().elementHandle();
  await scope.locator('[data-brain-coverage-back]').press('Enter');const staleCount=await counts();
  await staleSensor.evaluate(el=>el.click());await staleHistory.evaluate(el=>el.click());await page.waitForTimeout(140);
  assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');await noAdded(staleCount);
  // Return to the exact existing rule card and its previous dense page.
  await map.locator('[data-brain-coverage-group="automations"]').press('Enter');
  const beforeRule=await projectionRows(scope);await map.locator('[data-brain-key="automation.fixture_0"]').press('Enter');
  await scope.getByRole('heading',{name:'Regelkarte: Fixture Regel 0'}).waitFor();
  await scope.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Arbeitsbereich',exact:true}).click();
  assert.equal(await map.getAttribute('data-brain-coverage-map'),'page');
  assert.deepEqual(await projectionRows(scope),beforeRule);
  await scope.locator('[data-brain-coverage-back]').press('Enter');
  // Deliberate exact light Original follows existing Native/App verification,
  // with no new authority or automatic query from the dense page.
  await map.locator('[data-brain-coverage-group="lights"]').press('Enter');
  const light=expectedGroups.get('lights').find(id=>id.startsWith('light.'));
  const lightPin=map.locator('[data-brain-key="'+light+'"]');
  const beforeOriginal=await counts();
  await lightPin.press('Enter');
  if(app){
   const dialog=host.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'});await dialog.waitFor();
   assert.deepEqual(await page.evaluate(()=>verifies),[light]);await dialog.getByRole('button',{name:'Details schließen'}).click();await dialog.waitFor({state:'detached'});
  }else assert.deepEqual(await page.evaluate(()=>originals),[light]);
  if(app){const deliberate=await page.evaluate(n=>ops.slice(n),beforeOriginal);assert.equal(deliberate.length,1,JSON.stringify(deliberate));assert.equal(deliberate[0].type,'pilotsuite_single_action/inspect');assert.equal(deliberate[0].entity,light);assert.equal(deliberate[0].anchor,'binary_sensor.office');}
  else await noAdded(beforeOriginal);
  if(app&&width===320){
   await scope.locator('[data-pager="coverage-entities"]').getByRole('button',{name:'Weitere Kartenpunkte',exact:true}).press('Enter');
   const exact='switch.fixture_100',peer='switch.fixture_108';
   const first=map.locator('[data-brain-key="'+exact+'"]'),second=map.locator('[data-brain-key="'+peer+'"]');
   assert.equal(await first.getAttribute('title'),'Gleichnamiger Schalter · Aus');assert.equal(await second.getAttribute('title'),'Gleichnamiger Schalter · Aus');assert.match(await first.getAttribute('aria-description'),/switch\.fixture_100/);assert.match(await second.getAttribute('aria-description'),/switch\.fixture_108/);
   await page.evaluate(id=>window.heldVerify=id,exact);const beforeLate=await counts();
   await first.press('Enter');await page.waitForFunction(()=>typeof verifyRelease==='function');
   const backControl=scope.locator('[data-brain-coverage-back]');await backControl.press('Enter');
   await page.evaluate(()=>{heldVerify=null;verifyRelease();verifyRelease=null;});await page.waitForTimeout(100);
   assert.equal(await host.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'}).count(),0);await noAdded(beforeLate);
   assert.deepEqual(await page.evaluate(()=>verifies),[light,exact]);
   assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');
   const focus=await page.evaluate(()=>host.shadowRoot.activeElement?.outerHTML??'');assert(focus.includes('brain-')&&!focus.includes(peer),focus);
   await page.keyboard.press('Tab');assert(await page.evaluate(()=>!!host.shadowRoot.activeElement));
   await map.locator('[data-brain-coverage-group="lights"]').press('Enter');
  }
  // Scope replacement withdraws the dense page and never replays a stale
  // detached navigation callback against the new zone.
  const stale=await scope.locator('[data-brain-coverage-back]').elementHandle(),staleToggle=await toggle(scope).elementHandle();
  scope=await open(mode,144,false,'binary_sensor.other');map=stage(scope);
  const afterScope=await counts();assert.equal(await map.getAttribute('data-brain-coverage-map'),null);
  assert.equal(await stale.evaluate(el=>el.isConnected),false);await stale.evaluate(el=>el.click());await staleToggle.evaluate(el=>el.click());
  assert.equal(await map.getAttribute('data-brain-coverage-map'),null);assert.equal(await scope.getByRole('heading',{name:'Zonenkarte: Nebenbereich'}).count(),1);await noAdded(afterScope);
  await toggle(scope).press('Enter');await staleToggle.evaluate(el=>el.click());assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');await noAdded(afterScope);
  console.log(app?'App':'Native',width,mode,'144 exact primary IDs across groups/pages,',groupPages.length,'entity pages,',knownPageLinks.length,'relation pages,',hiddenMarkers,'hidden marker occurrences (all listed), bounded configured edges, zero added scope reads/actions, existing exact rule/original return, stale scope inert');
  await page.evaluate(()=>{window.originals=[];window.verifies=[];});
 }
 if(process.env.PS_INVENTORY_HOMONYM_ONLY){await page.close();continue;}
 // Missing topology does not claim zero total configured relationships.
 let scope=await open('full',144,true);await toggle(scope).press('Enter');
 assert.match(await scope.locator('[data-brain-coverage-status]').textContent(),/Regel- und Verbindungsumfang unbekannt/);
 assert(!/0 bekannte lokale konfigurierte/.test(await scope.locator('[data-brain-coverage-status]').textContent()));
 await scope.locator('[data-brain-coverage-group="sensors"]').press('Enter');
 assert.match(await scope.locator('[data-brain-coverage-links]').textContent(),/Verbindungsumfang unbekannt/);
 assert.equal(await stage(scope).locator('.brain-rule-association,.brain-running-path').count(),0);
 const oldButton=await scope.locator('[data-brain-coverage-back]').elementHandle();
 await page.evaluate(()=>{host.hass={...host.ha,user:{...host.ha.user,id:'different-fixture'}};});
 assert.equal(await oldButton.evaluate(el=>el.isConnected),false);const afterActor=await counts();await oldButton.evaluate(el=>el.click());await noAdded(afterActor);
 assert.equal(await host.locator('[data-brain-coverage-map]').count(),0);
 // Same-mounted actual renderer boundary: loss of the exact current scope
 // while a dense-origin rule remains open withdraws metadata, not compact.
 await page.evaluate(async()=>{
  const ui=await import('/brain-v7.js'),m=model(),slot=document.createElement('div');slot.id='same-mount';document.body.append(slot);
  window.scopeOk=true;window.sameCalls=0;window.sameRegistry=null;window.same=ui.mountNativeBrain(slot,[{anchor:'binary_sensor.office',name:'Arbeitsbereich'}],{
   selectionScopeCurrent:id=>scopeOk&&id==='binary_sensor.office',memberName:id=>id,onDrill:()=>{sameCalls++;},
   onOriginalEntity:()=>{sameCalls++;},canOpenOriginalEntity:()=>scopeOk,
   onSensorDetail:()=>{sameCalls++;},watchRegistrySearch:clear=>{window.sameRegistry=clear;return ()=>{};},observePaths:false});
  m.rules[0].steps=[{path:'action/0',targets:['light.fixture_003']}];window.sameRows=m;window.sameDraw=()=>same.showZone('binary_sensor.office',sameRows.rules,sameRows.sensors,false,false,sameRows.members,
   {devices:[],players:[],cameras:[],inventoryCoverage:{sensorsIncomplete:false,topologyUnavailable:false}});sameDraw();
 });
 const same=page.locator('#same-mount');await toggle(same).press('Enter');await same.locator('[data-brain-coverage-group="sensors"]').press('Enter');
 const livePager=same.locator('[data-pager="coverage-entities"]').getByRole('button',{name:'Weitere Kartenpunkte',exact:true});assert(await livePager.isEnabled());
 await page.evaluate(()=>{window.scopeOk=false;});await livePager.press('Enter');
 await same.getByRole('heading',{name:'Zonenzuordnung nicht mehr bestätigt'}).waitFor();
 assert.equal(await same.locator('[data-brain-complete-inventory],.brain-region,[data-brain-key]').count(),0);assert.equal(await page.evaluate(()=>sameCalls),0);
 await page.evaluate(()=>{scopeOk=true;sameDraw();});await toggle(same).press('Enter');await same.locator('[data-brain-coverage-group="automations"]').press('Enter');
 await same.locator('[data-brain-key="automation.fixture_0"]').press('Enter');await same.getByRole('heading',{name:'Regelkarte: Fixture Regel 0'}).waitFor();
 const staleCrumb=await same.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht'}).elementHandle();
 await page.evaluate(()=>same.showRecentRuns('binary_sensor.office',[{rule:'automation.fixture_0',input:'sensor.fixture_000',action_path:'action/0',started:new Date().toISOString(),resolved_targets:['light.fixture_003']} ]));
 assert.match(await same.locator('.brain-verified-lane').textContent(),/Fixture Regel 0/);assert(await same.locator('.brain-verified-lane').isVisible());
 await page.evaluate(()=>{scopeOk=false;same.updateSensors({});});
 await same.getByRole('heading',{name:'Zonenzuordnung nicht mehr bestätigt'}).waitFor();
 assert.equal(await same.locator('[data-brain-complete-inventory],.brain-region,[data-brain-key]').count(),0);
 assert(!(await same.textContent()).includes('Fixture Regel 0'));assert.equal(await page.evaluate(()=>sameCalls),0);
 assert.equal(await same.locator('.brain-verified-lane li').count(),0);assert.equal(await same.locator('.brain-active-timer').count(),0);
 await staleCrumb.evaluate(el=>el.click());assert.equal(await same.getByRole('heading',{name:'Zonenzuordnung nicht mehr bestätigt'}).count(),1);
 await page.evaluate(()=>{same.updateSensors({});same.showZone('binary_sensor.office',sameRows.rules,sameRows.sensors,false,true);});
 assert.match(await same.textContent(),/Aktueller Umfang nicht verfügbar/);assert.equal(await same.locator('.brain-region').count(),0);
 await page.evaluate(()=>{scopeOk=true;sameDraw();});await same.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
 assert.equal(await stage(same).getAttribute('data-brain-coverage-map'),null);await toggle(same).press('Enter');
 await same.locator('[data-brain-coverage-group="sensors"]').press('Enter');
 await same.locator('[data-brain-sensor-history-launch="sensor.fixture_000"]').first().press('Enter');await same.getByRole('heading',{name:'Sensorverlauf'}).waitFor();
 const priorCalls=await page.evaluate(()=>sameCalls);
 await page.evaluate(()=>{window.scopeOk=false;window.sameRegistry();});
 await same.getByRole('heading',{name:'Zonenzuordnung nicht mehr bestätigt'}).waitFor();
 assert.equal(await same.locator('[data-brain-complete-inventory],.brain-region,[data-brain-key]').count(),0);assert.equal(await page.evaluate(()=>sameCalls),priorCalls);
 assert.equal(await same.getByRole('heading',{name:'Sensorverlauf'}).count(),0);
 await page.evaluate(()=>{same.dispose();document.querySelector('#same-mount').remove();});
 await page.close();
}
}finally{await browser.close()}})().catch(error=>{console.error(error);process.exitCode=1;});
