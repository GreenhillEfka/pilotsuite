'use strict';
// Actual Native/App renderer and production panel lifecycle, synthetic
// authorized workspace/topology; no Core, household or service action.
const assert=require('node:assert/strict'),path=require('node:path');
const {assertDenseRelationGeometry}=require('./brain_projection_geometry_assert.cjs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const relationOnly=process.argv.includes('--relation-list'),standaloneScenes=process.argv.includes('--standalone-scenes'),standaloneDevices=process.argv.includes('--standalone-devices'),topicGroups=process.argv.includes('--topic-groups');
assert([relationOnly,standaloneScenes,standaloneDevices,topicGroups].filter(Boolean).length<=1,'choose one focused fixture mode');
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
 await host.evaluate((el,{app,relationOnly,standaloneScenes,standaloneDevices,topicGroups})=>{
  window.host=el;window.ops=[];window.originals=[];window.verifies=[];window.heldVerify=null;window.verifyRelease=null;window.total=39;window.missingTopology=false;
  const anchor='binary_sensor.office',other='binary_sensor.other',domains=topicGroups?['sensor','binary_sensor','light','switch','input_number','input_boolean','media_player','remote','climate','humidifier','fan','vacuum','camera','cover','scene','script','lock']:['sensor','sensor','binary_sensor','light','switch','input_number','input_boolean','fan'];
  const roster=Array.from({length:160},(_,i)=>({entity:domains[i%domains.length]+'.fixture_'+String(i).padStart(3,'0'),name:relationOnly&&[0,3].includes(i)?'Gleichnamiger Bezug':[100,108].includes(i)?'Gleichnamiger Schalter':[0,135].includes(i)?'Seitenübergreifend':'Fixture '+String(i).padStart(3,'0')}));
  const stateFor=row=>({entity_id:row.entity,state:row.entity.startsWith('sensor.')?'20':'off',attributes:{friendly_name:row.name,...(row.entity.startsWith('sensor.')?{unit_of_measurement:'°C',device_class:'temperature'}:{})}});
  const states=Object.fromEntries(roster.map(row=>[row.entity,stateFor(row)]));
  for(const zone of [anchor,other])states[zone]={entity_id:zone,state:'off',attributes:{device_class:'occupancy'}};
  states['sensor.foreign']={entity_id:'sensor.foreign',state:'999',attributes:{friendly_name:'Foreign sensor',unit_of_measurement:'°C'}};
  states['light.foreign']={entity_id:'light.foreign',state:'on',attributes:{friendly_name:'Foreign light'}};
  for(let i=0;i<8;i++){const entity='automation.fixture_'+i;states[entity]={entity_id:entity,state:'on',attributes:{friendly_name:'Fixture Regel '+i}};}
  const scene=(entity,patch={})=>({entity:'scene.'+entity,name:'Scene '+entity,revision:'a'.repeat(64),targets:1,...patch});
  const scenes=[scene('good',{name:'Abendlicht',aftercheck_watch_supported:true}),scene('uncorroborated'),
   scene('malformed',{targets:0}),scene('duplicate'),scene('duplicate'),scene('bad_revision',{revision:'bad'}),
   scene('copy',{copy:true}),scene('flag',{aftercheck_watch_supported:false})];
  const standalone=['scene.good','scene.foreign','scene.malformed','scene.duplicate','scene.bad_revision','scene.copy','scene.flag'];
  for(const id of [...standalone,'scene.uncorroborated'])states[id]={entity_id:id,state:'off',attributes:{friendly_name:'Fixture scene'}};
  const climate=(id,patch={})=>({entity:'climate.'+id,name:'Klima '+id,revision:'b'.repeat(64),...patch});
  const vacuum=(id,patch={})=>({entity:'vacuum.'+id,name:'Sauger '+id,revision:'b'.repeat(64),state:'docked',actions:['start','pause'],...patch});
  const thermostats=[climate('standalone'),climate('uncorroborated'),climate('duplicate'),climate('duplicate'),
   climate('bad_revision',{revision:'bad'}),climate('extra',{state:'heat'}),climate('ambiguous')];
  const vacuums=[vacuum('standalone'),vacuum('empty_actions',{actions:[]}),vacuum('uncorroborated'),vacuum('duplicate'),vacuum('duplicate'),
   vacuum('bad_revision',{revision:'bad'}),vacuum('bad_state',{state:'unknown'}),vacuum('bad_action',{actions:['turn_on']}),
   vacuum('repeat_action',{actions:['pause','pause']}),vacuum('ambiguous')];
  const deviceStandalone=['climate.standalone','vacuum.standalone','vacuum.empty_actions','climate.foreign','vacuum.foreign',
   'climate.duplicate','vacuum.duplicate','climate.bad_revision','vacuum.bad_revision','climate.extra','vacuum.bad_state',
   'vacuum.bad_action','vacuum.repeat_action','climate.ambiguous','climate.ambiguous','vacuum.ambiguous','vacuum.ambiguous'];
  const groupedClimate=climate('grouped'),groupedVacuum=vacuum('grouped'),grouped=[groupedClimate.entity,groupedVacuum.entity];
  if(standaloneDevices)for(const row of [...thermostats,...vacuums,groupedClimate,groupedVacuum])states[row.entity]={entity_id:row.entity,
   state:row.entity.startsWith('climate.')?'heat':'docked',attributes:{friendly_name:row.name}};
  if(standaloneDevices)for(const id of ['climate.foreign','vacuum.foreign'])states[id]={entity_id:id,state:'off',attributes:{friendly_name:'Foreign fixture'}};
  window.model=()=>{
   const ruleCount=total>=100?8:1,entities=(total>=100?roster:roster.filter(r=>!r.entity.startsWith('fan.'))).slice(0,total-ruleCount),sensors=entities.filter(r=>/^(sensor|binary_sensor)\./.test(r.entity)),members=entities.filter(r=>!/^(sensor|binary_sensor)\./.test(r.entity));
   const helpers=members.filter(r=>/^input_(boolean|number)\./.test(r.entity)),lights=members.filter(r=>/^(light|switch)\./.test(r.entity));
   const rules=Array.from({length:ruleCount},(_,i)=>({entity:'automation.fixture_'+i,name:'Fixture Regel '+i,state:'on',incomplete:false,
    sources:sensors.slice(0,total>=100?24:8).concat({entity:'sensor.foreign'}).map(r=>({kind:'state',entity:r.entity})),
    targets:lights.slice(0,total>=100?20:8).map(r=>r.entity).concat('light.foreign',...((standaloneScenes||standaloneDevices)&&i===0?['scene.good','scene.foreign','scene.uncorroborated']:[]),...(standaloneDevices&&i===0?['climate.standalone','vacuum.standalone','vacuum.empty_actions','climate.foreign','vacuum.foreign','climate.uncorroborated','vacuum.uncorroborated',...(total>=100?grouped:[])]:[])),
    conditions:[{scope:'global',items:[{kind:'state',entities:[helpers[i%helpers.length].entity],state:'on'},...(relationOnly&&i===0?[{kind:'numeric_state',entities:[sensors[0].entity],above:helpers.find(row=>row.entity.startsWith('input_number.')).entity}]:[])]}]}));
   return {entities,sensors,members,rules,ids:entities.map(r=>r.entity).concat(missingTopology?[]:rules.map(r=>r.entity))};
  };
  const conn=Object.assign(new EventTarget(),{connected:true}),user={id:'fixture',is_admin:true};
  const verify=async req=>{verifies.push(req.entity);if(heldVerify===req.entity)await new Promise(resolve=>window.verifyRelease=resolve);return req.isCurrent()&&model().members.some(r=>r.entity===req.entity);};
  el.hass={connection:conn,user,states,entities:{},panelContract:{mode:'native',legacy:false},callWS:async req=>{
   ops.push(req);const m=model();
   if(req.type.endsWith('/workspace'))return req.anchor?
    {zone:req.anchor===anchor?'Arbeitsbereich':'Nebenbereich',presence:'off',members:m.members,sensors:{items:m.sensors.map(r=>({...r,unit:r.entity.startsWith('sensor.')?'°C':null})),truncated:false},
     device_scope:{devices:standaloneDevices&&req.anchor===anchor&&total>=100?[{id:'climate-vacuum-device',name:'Grouped device',entities:grouped}]:[],
      standalone:(standaloneScenes||standaloneDevices)&&req.anchor===anchor?[...standalone,...(standaloneDevices?deviceStandalone:[])]:[],players:[],cameras:[]},
     subrooms:[],scenes:(standaloneScenes||standaloneDevices)&&req.anchor===anchor?scenes:[],
     thermostats:standaloneDevices&&req.anchor===anchor?[...thermostats,...(total>=100?[groupedClimate]:[])]:[],
     vacuums:standaloneDevices&&req.anchor===anchor?[...vacuums,...(total>=100?[groupedVacuum]:[])]:[],
     ...(req.include_history_sources?{history_sources:m.sensors.map(r=>({entity:r.entity,unit:r.entity.startsWith('sensor.')?'°C':null}))}:{})}:
    {zones:[{anchor,name:'Arbeitsbereich',state:'off'},{anchor:other,name:'Nebenbereich',state:'off'}]};
   if(req.type.endsWith('/brain_topology'))return missingTopology?{}:{rules:m.rules};
   if(req.type.endsWith('/brain_runs'))return {runs:[]};
   if(req.type==='history/history_during_period')return Object.fromEntries(req.entity_ids.map(id=>[id,[]]));
   return {};
  },...(app?{watchNativeBrainScope:()=>({ready:Promise.resolve(true),stop(){}}),verifyBrainDetails:verify,verifyZoneDetails:verify}:{})};
  document.addEventListener('hass-more-info',e=>originals.push(e.detail.entityId));el.openView('brain',{anchor});
 },{app,relationOnly,standaloneScenes,standaloneDevices,topicGroups});
 const sort=rows=>[...rows].sort(),groupOf=id=>/^(sensor|binary_sensor)\./.test(id)?'sensors':/^(light|switch)\./.test(id)?'lights':
  /^input_|^timer\.|^counter\.|^schedule\./.test(id)?'helpers':/^automation\./.test(id)?'automations': /^(media_player|remote)\./.test(id)?'media':/^(climate|humidifier)\./.test(id)?'climate':/^fan\./.test(id)?'ventilation':/^vacuum\./.test(id)?'cleaning':/^camera\./.test(id)?'cameras':/^cover\./.test(id)?'covers':/^scene\./.test(id)?'scenes':/^script\./.test(id)?'services':'other';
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
 if(topicGroups){
  // Already-admitted synthetic mixed-domain workspace only; not a claim of
  // new backend admission, a physical device or a real household.
  const topics=[['sensors','Sensoren',['sensor','binary_sensor']],['lights','Leuchten und Schalter',['light','switch']],['helpers','Helfer',['input_number','input_boolean']],['automations','Automationen',['automation']],['media','Medien',['media_player','remote']],['climate','Klima',['climate','humidifier']],['ventilation','Lüftung',['fan']],['cleaning','Reinigung',['vacuum']],['cameras','Kameras',['camera']],['covers','Beschattung',['cover']],['scenes','Szenen',['scene']],['services','Dienste und Skripte',['script']],['other','Weitere Entitäten',['lock']]];
  for(const mode of ['full','mini']){
   const scope=await open(mode,144),map=stage(scope),n=await counts(),expected=sort((await page.evaluate(()=>model())).ids);
   assert.equal(expected.length,144);assert.equal(new Set(expected).size,144);
   const groups=topics.map(([key,label,domains])=>({key,label,ids:expected.filter(id=>domains.includes(id.split('.')[0]))}));
   assert(groups.every(row=>row.ids.length>0&&row.ids.length<=24));assert.deepEqual(sort(groups.flatMap(row=>row.ids)),expected);
   await toggle(scope).press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');
   assert.match(await scope.locator('[data-brain-coverage-status]').textContent(),/^144 geladene bestätigte Entitäten · 8 geladene Automationen/);
   const pins=map.locator('[data-brain-coverage-group]');assert.equal(await pins.count(),13);
   const seen=[];
   for(const group of groups){
    const pin=map.locator('[data-brain-coverage-group="'+group.key+'"]');assert.equal(await pin.count(),1);
    assert(await pin.isVisible());assert.match(await pin.getAttribute('aria-label'),new RegExp('^'+group.label));
    assert.equal(await pin.locator('.brain-coverage-caption strong').textContent(),group.ids.length+' Entitäten');
    assert(await pin.evaluate(el=>{const r=el.querySelector('.brain-coverage-caption').getBoundingClientRect(),stage=el.closest('.brain-figure').getBoundingClientRect();return r.width>0&&r.height>0&&r.left>=stage.left-1&&r.right<=stage.right+1&&r.top>=stage.top-1&&r.bottom<=stage.bottom+1;}));
    await pin.press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'page');
    const primary=(await projectionRows(scope)).filter(row=>row.role==='primary').map(row=>row.id);assert.deepEqual(sort(primary),group.ids);seen.push(...primary);
    assert.equal(await map.locator('.brain-running-path,.brain-verified-live').count(),0);
    await scope.locator('[data-brain-coverage-back]').press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');
   }
   assert.deepEqual(sort(seen),expected);assert.equal(new Set(seen).size,144);
   const inventory=scope.locator('[data-brain-complete-inventory]'),ids=[],keys=new Set();assert.match(await inventory.locator('summary').first().textContent(),/ · 144$/);
   for(let pageIndex=0;pageIndex<2;pageIndex++){
    const rows=await inventory.locator('section[data-brain-inventory-group]').evaluateAll(nodes=>nodes.map(el=>({key:el.dataset.brainInventoryGroup,label:el.querySelector('h4').textContent,ids:[...el.querySelectorAll('[data-brain-inventory-entity]')].map(row=>row.dataset.brainInventoryEntity)})));
    for(const row of rows){const group=groups.find(group=>group.key===row.key);assert(group);assert.equal(row.label,group.label);assert(row.ids.every(id=>group.ids.includes(id)));keys.add(row.key);ids.push(...row.ids);}
    assert.equal(new Set(ids).size,ids.length);assert.equal(ids.length,pageIndex===0?128:144);
    if(pageIndex===0)await inventory.getByRole('button',{name:'Weitere Entitäten',exact:true}).press('Enter');
   }
   assert.deepEqual(sort(ids),expected);assert.equal(keys.size,13);assert(await inventory.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert.deepEqual(await page.evaluate(()=>[originals,verifies]),[[],[]]);await noAdded(n);
   console.log('PASS mounted topic groups',app?'App':'Native',width,mode,'13 exact categories; 144 unique admitted IDs and 8 rules in actual map and 128+16 inventory pages, no extra query/action');
  }
  await page.close();continue;
 }
 if(standaloneDevices){
  const valid=new Map([['scene.good','Abendlicht'],['climate.standalone','Klima standalone'],['vacuum.standalone','Sauger standalone'],['vacuum.empty_actions','Sauger empty_actions']]);
  const grouped=['climate.grouped','vacuum.grouped'];
  const invalid=['scene.foreign','scene.uncorroborated','scene.malformed','scene.duplicate','scene.bad_revision','scene.copy','scene.flag',
   'climate.foreign','climate.uncorroborated','climate.duplicate','climate.bad_revision','climate.extra','climate.ambiguous',
   'vacuum.foreign','vacuum.uncorroborated','vacuum.duplicate','vacuum.bad_revision','vacuum.bad_state','vacuum.bad_action','vacuum.repeat_action','vacuum.ambiguous'];
  const inventorySelector=id=>'[data-brain-inventory-entity="'+id+'"]',markerSelector=id=>'[data-brain-key="'+id+'"]';
  const absent=async(scope,ids)=>{for(const id of ids)assert.equal(await scope.locator(inventorySelector(id)+','+markerSelector(id)).count(),0,id);};
  const expectRows=async(scope,total,hasGrouped)=>{
   const inventory=scope.locator('[data-brain-complete-inventory]'),seen=[];
   assert.match(await inventory.locator('summary').first().textContent(),new RegExp(' · '+total+'$'));
   const previous=inventory.getByRole('button',{name:'Vorige Entitäten',exact:true}),next=inventory.getByRole('button',{name:'Weitere Entitäten',exact:true});
   while(await previous.count()&&await previous.isEnabled())await previous.press('Enter');
   let pages=0;
   while(true){
    assert(++pages<=2,'existing bounded roster pages');
    const pageIds=await inventory.locator('[data-brain-inventory-entity]').evaluateAll(rows=>rows.map(row=>row.dataset.brainInventoryEntity));seen.push(...pageIds);
    for(const [id,name] of valid)if(pageIds.includes(id)){
     const row=inventory.locator(inventorySelector(id));assert.equal(await row.count(),1);
     assert.equal(await row.locator('strong').textContent(),name);assert.equal(await row.locator('button,a,[role=button]').count(),0,id);
    }
    // Existing grouped device entries remain in the original authority
    // roster, not downgraded/duplicated into passive inventory.
    if(hasGrouped)for(const id of grouped)if(pageIds.includes(id)){
     const row=inventory.locator(inventorySelector(id));assert.equal(await row.count(),1);
     assert.equal(await row.getByRole('button').count(),1,id);
    }
    if(!await next.count()||!await next.isEnabled())break;await next.press('Enter');
   }
   assert.equal(seen.length,total);assert.equal(new Set(seen).size,total);
   for(const id of valid.keys())assert(seen.includes(id),id);
   for(const id of grouped)assert.equal(seen.includes(id),hasGrouped,id);
   for(const id of invalid)assert(!seen.includes(id),id);
  };
  const passiveMarkers=async(scope,map,subset=valid)=>{
   const stale=[];
   for(const [id,name] of subset){
    const pin=map.locator(markerSelector(id)),listed=scope.locator('[data-brain-node-entity="'+id+'"]');
    assert.equal(await pin.count(),1,id);assert.match(await pin.getAttribute('title'),new RegExp('^'+name));
    assert.equal(await listed.count(),1,id);assert((await listed.textContent()).includes(name));
    assert.equal(await listed.locator('button,a,[role=button]').count(),0,id);
    stale.push(await pin.elementHandle());await pin.evaluate(el=>el.click());
   }
   assert.equal(await scope.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).count(),1);
   return stale;
  };
  let scope=await open('full',36),map=stage(scope),n=await counts();
  assert.equal(await map.getAttribute('data-brain-complete-map'),'');
  assert.equal(await currentNodes(scope).count(),40);await expectRows(scope,40,false);
  assert.match(await scope.locator('.brain-map-rule-note').filter({hasText:'40 Kartenpunkte'}).textContent(),/^40 Kartenpunkte · 21 konfigurierte Beziehungen innerhalb dieser Zone\./);
  await passiveMarkers(scope,map);await absent(scope,invalid);
  assert.equal(await map.locator('.brain-running-path,.brain-verified-live').count(),0);
  await noAdded(n);assert.deepEqual(await page.evaluate(()=>[originals,verifies]),[[],[]]);
  console.log(app?'App':'Native',width,'full-small standalone climate/vacuum/scene exact40, 21 configured, passive no read/action');
  for(const mode of ['full','mini']){
   scope=await open(mode,144);map=stage(scope);n=await counts();
   await expectRows(scope,150,true);
   await toggle(scope).press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');
   assert.match(await scope.locator('[data-brain-coverage-status]').textContent(),/^150 geladene bestätigte Entitäten · 8 geladene Automationen/);
   const exact=new Set([...valid.keys(),...grouped]),stale=[];
   assert.equal(await map.locator('[data-brain-coverage-group="ventilation"] strong').textContent(),'17 Entitäten');
   for(const [key,count] of [['climate',2],['cleaning',3],['scenes',1]]){
    await map.locator('[data-brain-coverage-group="'+key+'"]').press('Enter');
    const relevant=[...exact].filter(id=>groupOf(id)===key),primary=await map.locator('[data-brain-coverage-role="primary"]').evaluateAll(rows=>rows.map(row=>row.dataset.brainKey));
    assert.deepEqual(sort(primary),sort(relevant));assert.equal(primary.length,count);assert.equal(new Set(primary).size,count);
    await expectRows(scope,150,true);
    const disclosure=scope.locator('[data-brain-coverage-relation-list]');await disclosure.locator('summary').press('Enter');
    for(const id of relevant){
     const edge=disclosure.locator('[data-brain-coverage-from="automation.fixture_0"][data-brain-coverage-to="'+id+'"]');
     assert.equal(await edge.count(),1,id);assert.equal(await edge.locator('.brain-coverage-relation-roles').textContent(),'Ziel');
     if(valid.has(id))assert((await edge.locator('.brain-coverage-relation-path').textContent()).endsWith(' → '+valid.get(id)),id);
    }
    assert.equal(await disclosure.locator('[data-brain-coverage-from]').count(),count);
    await absent(scope,invalid);assert.equal(await map.locator('.brain-running-path,.brain-verified-live').count(),0);
    stale.push(...await passiveMarkers(scope,map,new Map([...valid].filter(([id])=>groupOf(id)===key))));
    if(key!=='scenes')await scope.locator('[data-brain-coverage-back]').press('Enter');
   }
   await noAdded(n);assert.deepEqual(await page.evaluate(()=>[originals,verifies]),[[],[]]);
   assert.deepEqual(await page.evaluate(mode=>{
    const before=host.ha.user.id,connection=host.ha.connection,next='fixture-device-replacement-'+mode;
    if(before===next)throw Error('distinct fixture actor required');
    host.hass={...host.ha,user:{...host.ha.user,id:next}};
    return {changed:host.ha.user.id!==before&&host.ha.user.id===next,sameConnection:host.ha.connection===connection};
   },mode),{changed:true,sameConnection:true});
   await scope.locator(markerSelector('scene.good')).waitFor({state:'detached'});
   await absent(scope,exact);
   const retired=await counts();for(const old of stale){assert.equal(await old.evaluate(el=>el.isConnected),false);await old.evaluate(el=>el.click());}
   await noAdded(retired);assert.deepEqual(await page.evaluate(()=>[originals,verifies]),[[],[]]);
   scope=await open(mode,144,false,'binary_sensor.other');await absent(scope,exact);
   await toggle(scope).press('Enter');
   assert.match(await scope.locator('[data-brain-coverage-status]').textContent(),/^144 geladene bestätigte Entitäten · 8 geladene Automationen/);
   console.log(app?'App':'Native',width,mode,'dense standalone climate/vacuum/scene exact150 (4 passive+2 existing grouped), 6 literal targets, malformed/foreign/missing omitted, stale actor withdrawn, other144, zero added reads/actions');
  }
  await page.close();continue;
 }
 if(standaloneScenes){
  const valid='scene.good',invalid=['scene.foreign','scene.uncorroborated','scene.malformed','scene.duplicate','scene.bad_revision','scene.copy','scene.flag'];
  const absent=async scope=>{for(const id of invalid)assert.equal(await scope.locator('[data-brain-key="'+id+'"],[data-brain-inventory-entity="'+id+'"]').count(),0,id);};
  const expectRow=async(scope,total)=>{
   const inventory=scope.locator('[data-brain-complete-inventory]'),row=inventory.locator('[data-brain-inventory-entity="'+valid+'"]');
   assert.match(await inventory.locator('summary').first().textContent(),new RegExp(' · '+total+'$'));
   if(!await row.count())await inventory.getByRole('button',{name:'Weitere Entitäten',exact:true}).press('Enter');
   assert.equal(await row.count(),1);assert.equal(await row.locator('strong').textContent(),'Abendlicht');
   assert.equal(await row.locator('button,a,[role="button"]').count(),0,'passive scene inventory, no control or jump');
   await absent(scope);return row;
  };
  // Actual panel Full complete map: one additional distinct named scene and
  // one additional existing configured target. No extra reads or command
  // from the passive roster or its marker.
  let scope=await open('full',39),map=stage(scope),n=await counts();
  assert.equal(await map.getAttribute('data-brain-complete-map'),'');
  assert.equal(await currentNodes(scope).count(),40);await expectRow(scope,40);
  assert.match(await scope.locator('.brain-map-rule-note').filter({hasText:'40 Kartenpunkte'}).textContent(),/^40 Kartenpunkte · 18 konfigurierte Beziehungen innerhalb dieser Zone\./);
  const marker=map.locator('[data-brain-key="'+valid+'"]');assert.equal(await marker.count(),1);
  assert.match(await marker.getAttribute('title'),/^Abendlicht/);
  const named=scope.locator('[data-brain-node-entity="'+valid+'"]');
  assert.equal(await named.count(),1);assert.match(await named.textContent(),/Abendlicht/);assert.equal(await named.locator('button,a,[role=button]').count(),0);
  const before=await map.locator('.brain-rule-association,.brain-running-path,.brain-verified-live').count();
  await marker.evaluate(el=>el.click());assert.equal(await scope.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).count(),1);assert.equal(await map.locator('.brain-rule-association,.brain-running-path,.brain-verified-live').count(),before);
  await noAdded(n);assert.deepEqual(await page.evaluate(()=>[originals,verifies]),[[],[]]);
  console.log(app?'App':'Native',width,'full-small standalone scene exact 40, passive row and marker, zero command/read');
  for(const mode of ['full','mini']){
   scope=await open(mode,144);map=stage(scope);n=await counts();
   await expectRow(scope,145);
   await toggle(scope).press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');
   assert.match(await scope.locator('[data-brain-coverage-status]').textContent(),/^145 geladene bestätigte Entitäten · 8 geladene Automationen/);
   await map.locator('[data-brain-coverage-group="scenes"]').press('Enter');
   const sceneMarker=map.locator('[data-brain-key="'+valid+'"]');
   // The existing group pages are 24 primary entries. Search the exact
   // page through the existing pager rather than assuming scene sort order.
   const pager=scope.locator('[data-pager="coverage-entities"]').getByRole('button',{name:'Weitere Kartenpunkte',exact:true});
   while(!await sceneMarker.count()){assert(await pager.count()&&await pager.isEnabled());await pager.press('Enter');}
   assert.equal(await sceneMarker.getAttribute('data-brain-coverage-role'),'primary');
   await expectRow(scope,145);
   const disclosure=scope.locator('[data-brain-coverage-relation-list]');
   const edge=disclosure.locator('[data-brain-coverage-from="automation.fixture_0"][data-brain-coverage-to="'+valid+'"]');
   assert.equal(await edge.count(),1);await disclosure.locator('summary').press('Enter');
   assert.equal(await edge.locator('.brain-coverage-relation-roles').textContent(),'Ziel');
   assert.match(await edge.locator('.brain-coverage-relation-path').textContent(),/ → Abendlicht$/);
   await absent(scope);
   assert.equal(await map.locator('.brain-running-path,.brain-verified-live').count(),0);
   const stale=await sceneMarker.elementHandle();const listed=scope.locator('[data-brain-node-entity="'+valid+'"]');assert.equal(await listed.count(),1);assert.match(await listed.textContent(),/Abendlicht/);assert.equal(await listed.locator('button,a,[role=button]').count(),0);
   await sceneMarker.evaluate(el=>el.click());assert.equal(await scope.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).count(),1);await noAdded(n);
   assert.deepEqual(await page.evaluate(()=>[originals,verifies]),[[],[]]);
   const actorChange=await page.evaluate(mode=>{
    const before=host.ha.user.id,connection=host.ha.connection,next='fixture-replacement-'+mode;
    if(before===next)throw Error('distinct fixture actor required');
    host.hass={...host.ha,user:{...host.ha.user,id:next}};
    return {changed:host.ha.user.id!==before&&host.ha.user.id===next,sameConnection:host.ha.connection===connection};
   },mode);
   assert.deepEqual(actorChange,{changed:true,sameConnection:true});
   await scope.locator('[data-brain-inventory-entity="'+valid+'"],[data-brain-key="'+valid+'"]').first().waitFor({state:'detached'});
   assert.equal(await stale.evaluate(el=>el.isConnected),false);
   assert.equal(await scope.locator('[data-brain-inventory-entity="'+valid+'"],[data-brain-key="'+valid+'"]').count(),0);
   const retired=await counts();await stale.evaluate(el=>el.click());await noAdded(retired);
   assert.deepEqual(await page.evaluate(()=>[originals,verifies]),[[],[]]);
   // Actual different authorized selected scope lacks the scene; do not
   // replay the old presentation after actor replacement/reentry.
   scope=await open(mode,144,false,'binary_sensor.other');
   assert.equal(await scope.locator('[data-brain-inventory-entity="'+valid+'"],[data-brain-key="'+valid+'"]').count(),0);
   await toggle(scope).press('Enter');
   assert.match(await scope.locator('[data-brain-coverage-status]').textContent(),/^144 geladene bestätigte Entitäten · 8 geladene Automationen/);
   console.log(app?'App':'Native',width,mode,'dense standalone scene exact 145, literal target and passive row; malformed/foreign/missing omitted, stale actor scope withdrawn, other zone exact 144, zero added reads/actions');
  }
  await page.close();continue;
 }
 if(!relationOnly&&!process.env.PS_INVENTORY_HOMONYM_ONLY)for(const total of [39,40,41]){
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
  const expectedGroups=new Map(['sensors','lights','helpers','automations','media','climate','ventilation','cleaning','cameras','covers','scenes','services','other'].map(key=>[key,sort([...expected].filter(id=>groupOf(id)===key))]).filter(([,ids])=>ids.length));
  await toggle(scope).press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');
  assert.match(await scope.locator('[data-brain-coverage-status]').textContent(),/^144 geladene bestätigte Entitäten · 8 geladene Automationen/);
  if(relationOnly){
   assert.equal(await scope.locator('[data-brain-coverage-relation-list]').count(),0,'aggregate groups have no drawn relationships');
   const roles=new Set();let totalLinks=0,pageCount=0;
   await map.locator('[data-brain-coverage-group="automations"]').press('Enter');
   const expectedPages=await page.evaluate(async()=>{
    const ui=await import('/brain-v7.js'),m=model(),p=ui.brainDenseCoverageProjection({anchor:'binary_sensor.office',entities:m.entities.map(row=>row.entity),rules:m.rules,coverage:{topologyUnavailable:false,sensorsIncomplete:false,deviceScopeIncomplete:false}});
    const first=ui.brainDenseCoveragePage(p,'automations',0,0),labels={trigger:'Auslöser',condition:'Bedingung',threshold:'Schwellenwert',target:'Ziel'};
    const names=new Map([...m.entities,...m.rules].map(row=>[row.entity,row.name])),counts=new Map();for(const id of p.groups.flatMap(group=>group.ids)){const name=names.get(id)||id;counts.set(name,(counts.get(name)??0)+1);}
    const format=id=>{const name=names.get(id)||id;return counts.get(name)>1?name+' ('+id+')':name;};
    return Array.from({length:first.relationPageCount},(_,i)=>ui.brainDenseCoveragePage(p,'automations',0,i).links.map(edge=>({from:edge.from,to:edge.to,path:format(edge.from)+' → '+format(edge.to),roles:edge.roles.map(role=>labels[role]).join(' · ')})));
   });
   const disclosure=scope.locator('[data-brain-coverage-relation-list]');
   for(const expected of expectedPages){
    await disclosure.waitFor();assert.equal(await disclosure.evaluate(el=>el.open),false,'each new page disclosure is compact');
    assert.match(await disclosure.locator('summary').textContent(),new RegExp(' · '+expected.length+'$'));await disclosure.locator('summary').press('Enter');
    assert(await disclosure.evaluate(el=>el.open));const actual=await disclosure.locator('li[data-brain-coverage-from]').evaluateAll(rows=>rows.map(row=>({from:row.dataset.brainCoverageFrom,to:row.dataset.brainCoverageTo,path:row.querySelector('.brain-coverage-relation-path').textContent,roles:row.querySelector('.brain-coverage-relation-roles').textContent})));
    assert.deepEqual(actual,expected);assert(actual.length<=128);
    const geometry=await assertDenseRelationGeometry(scope,map);assert.equal(geometry.known,actual.length);
    if(pageCount===0){
      await scope.getByRole('button',{name:'Links drehen',exact:true}).press('Enter');
      const rotated=await assertDenseRelationGeometry(scope,map);assert.equal(rotated.known,geometry.known);assert.equal(rotated.other,geometry.other);
      await scope.getByRole('button',{name:'Rechts drehen',exact:true}).press('Enter');
      assert.deepEqual(await assertDenseRelationGeometry(scope,map),geometry,'return camera recovers exact projected relationship count');
    }
    assert.equal(await map.locator('.brain-running-path,.brain-verified-live').count(),0);
    assert(await disclosure.evaluate(el=>{const rect=el.getBoundingClientRect();return rect.left>=0&&rect.right<=innerWidth+.5&&el.scrollWidth<=el.clientWidth+1&&el.querySelector('summary').getBoundingClientRect().height>=44&&[...el.querySelectorAll('li')].every(row=>row.scrollWidth<=row.clientWidth+1);}));
    for(const row of actual)for(const role of row.roles.split(' · '))roles.add(role);totalLinks+=actual.length;pageCount++;
    const next=scope.locator('[data-pager="coverage-relations"]').getByRole('button',{name:'Weitere Verbindungen',exact:true});if(pageCount<expectedPages.length){assert(await next.isEnabled());await next.press('Enter');}
   }
   assert.deepEqual([...roles].sort(),['Auslöser','Bedingung','Schwellenwert','Ziel'].sort());assert(expectedPages.flat().some(row=>row.path.includes('Gleichnamiger Bezug (sensor.fixture_000)')));assert(expectedPages.flat().some(row=>row.path.includes('Gleichnamiger Bezug (light.fixture_003)')));assert(pageCount>1);await noAdded(n);
   await scope.locator('[data-brain-coverage-back]').press('Enter');assert.equal(await disclosure.count(),0);await noAdded(n);
   console.log(app?'App':'Native',width,mode,pageCount,'relation pages',totalLinks,'exact directed configured roles, no duplicate read/action/live edge, compact and bounded');continue;
  }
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
  assert.equal(groupPins.length,expectedGroups.size);assert.deepEqual(sort(groupPins.map(row=>row.key)),sort(expectedGroups.keys()));assert(groupPins.every(row=>!row.hidden&&row.fit),JSON.stringify(groupPins));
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
     const geometry=await assertDenseRelationGeometry(scope,map);
     assert.equal(await map.locator('.brain-running-path,.brain-verified-live,.brain-timer-active').count(),0);
     knownPageLinks.push(geometry.known);relationPage++;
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
 if(relationOnly||process.env.PS_INVENTORY_HOMONYM_ONLY){await page.close();continue;}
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
