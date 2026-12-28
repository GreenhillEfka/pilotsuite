'use strict';
// Actual Native/App gallery from a synthetic exact zone scope. No household.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const originalScope=process.argv.includes('--original-scope');
const owningMetrics=process.argv.includes('--owning-metrics'),sensorTopics=process.argv.includes('--sensor-topics');assert([originalScope,owningMetrics,sensorTopics].filter(Boolean).length<=1);
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of originalScope?[false]:[false,true])for(const width of originalScope||owningMetrics||sensorTopics?[320,1280]:[320,393,1280,1920]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'};
  const origin='https://sensor-gallery.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/pilotsuite-zone');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  if(sensorTopics){
   // Actual shared selected renderer; synthetic already-admitted exact State images only.
   const anchor='binary_sensor.office',definitions=[['sensor.power','Strom','power','W'],['sensor.temp','Raumtemperatur','temperature','°C'],['binary_sensor.motion','Bewegung','motion',null],['sensor.co2','CO2','carbon_dioxide','ppm'],['binary_sensor.smoke','Rauch','smoke',null],['sensor.lux','Helligkeit mit langem Namen','illuminance','lx'],['sensor.water','Wasser','water','L'],['sensor.unknown','Unbekannte Klasse',null,null],['sensor.restored','Restore','humidity','%'],['binary_sensor.window','Fenster','window',null],['sensor.flow','Durchfluss','volume_flow_rate','L/min']];
   await host.evaluate(async(el,{anchor,definitions})=>{el.dataset.pilotAppShell='true';el.style.setProperty('--ps-native-max-width','1200px');window.topicFixtureCalls=[];
    const rows=definitions.map(([entity,name,kind,unit])=>({entity,name,unit,state:entity.startsWith('binary_sensor.')?'off':'3'})),states=Object.fromEntries(definitions.map(([entity,name,kind,unit])=>[entity,{entity_id:entity,state:entity.startsWith('binary_sensor.')?'off':'3',attributes:{...(kind?{device_class:kind}:{}),...(unit?{unit_of_measurement:unit}:{}),...(entity==='sensor.restored'?{restored:true}:{})}}]));
    el.anchor=anchor;el.ha={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states,panelContract:{mode:'native',legacy:false,borrowedOriginalOnly:true},verifyZoneDetails:async req=>{topicFixtureCalls.push(req);throw Error('unexpected original');},callWS:async req=>{topicFixtureCalls.push(req);return {zone:'Testzone',presence:'on',members:[],readings:[],sensors:{items:rows,truncated:false}};}};
    await el.showBorrowedWorkspace();}, {anchor,definitions});
   const gallery=host.locator('.ps-workspace-sensors');await gallery.waitFor();const groups=gallery.locator('.ps-sensor-topics>section');assert.equal(await groups.count(),8);
   const expected=[['comfort','Raumklima und Licht (2)',['sensor.temp','sensor.lux']],['air','Luft und Umwelt (1)',['sensor.co2']],['energy','Energie (1)',['sensor.power']],['water','Wasser (1)',['sensor.water']],['presence','Präsenz und Bewegung (1)',['binary_sensor.motion']],['contacts','Öffnungen (1)',['binary_sensor.window']],['alerts','Meldungen (1)',['binary_sensor.smoke']],['other','Weitere Sensorwerte (3)',['sensor.unknown','sensor.restored','sensor.flow']]];
   const proof=await gallery.evaluate(el=>({overflow:el.scrollWidth>el.clientWidth+1,groups:[...el.querySelectorAll('.ps-sensor-topics>section')].map(section=>[section.dataset.psSensorTopic,section.querySelector('h3').textContent,[...section.querySelectorAll('[data-ps-sensor-reading]')].map(n=>n.dataset.psSensorReading)]),cards:[...el.querySelectorAll('.ps-sensor-topics dl>div')].map(card=>{const r=card.getBoundingClientRect(),b=card.querySelector('.ps-native-entity-details').getBoundingClientRect();return {width:r.width,y:r.y,fit:card.scrollWidth<=card.clientWidth+1&&b.left>=r.left-.5&&b.right<=r.right+.5&&b.width>=44&&b.height>=44};})}));
   assert.deepEqual(proof.groups,expected);assert.equal(proof.cards.length,definitions.length);assert.equal(proof.overflow,false);assert(proof.cards.every(card=>card.fit&&card.width<=306));if(width===320)assert(proof.cards[1].y>proof.cards[0].y);
   for(const [entity,name] of definitions)assert.equal(await gallery.getByRole('button',{name:'Home-Assistant-Details: '+name,exact:true}).count(),1);
   const original=await gallery.getByRole('button',{name:'Home-Assistant-Details: Raumtemperatur',exact:true}).elementHandle();assert(original);
   const search=gallery.getByRole('searchbox',{name:'Sensorwerte suchen'});await search.fill('Raumtemperatur');assert.equal(await groups.filter({visible:true}).count(),1);assert.equal(await groups.filter({visible:true}).locator('h3').textContent(),'Raumklima und Licht (1)');await gallery.getByText('1 von 11 Sensorwerten',{exact:true}).waitFor();
   await gallery.getByRole('button',{name:'Suche leeren',exact:true}).click();assert.equal(await groups.filter({visible:true}).count(),8);await gallery.getByText('11 von 11 Sensorwerten',{exact:true}).waitFor();assert.equal(await original.evaluate(button=>button.isConnected&&button===button.getRootNode().querySelector('[aria-label="Home-Assistant-Details: Raumtemperatur"]')),true);
   assert.deepEqual(await page.evaluate(()=>topicFixtureCalls),[{type:'pilotsuite_single_action/workspace',anchor}]);assert.equal(page.context().pages().length,1);console.log('PASS '+(packaged?'App':'Native')+' '+width+' eight functional topics, one original per card, search counts, same DOM and no extra query');await page.close();continue;
  }
  if(owningMetrics){
   // Mount the actual selected renderer, with one already-admitted synthetic
   // selected response. Direct plain metrics must match the capped gallery.
   const samples=[{entity:'sensor.lux',kind:'illuminance',name:'SehrLangerUntrennbarerHelligkeitsSensorName',value:123456789012345,unit:'lx'},
    {entity:'sensor.humidity',kind:'humidity',name:'Feuchtigkeit',value:55,unit:'%'},{entity:'sensor.temperature',kind:'temperature',name:'Temperatur',value:21.5,unit:'°C'},
    {entity:'sensor.coverage',kind:'coverage',name:'Raumausleuchtung',value:48,unit:'%'}];
   const anchor='binary_sensor.office';
   await host.evaluate(el=>{el.dataset.pilotAppShell='true';el.style.setProperty('--ps-native-max-width','1200px');window.metricFixtureCalls=[];},null);
   for(const size of [1,2,4]){
    await host.evaluate(async(el,{samples,anchor,size})=>{const selected=samples.slice(0,size);window.metricFixtureCalls=[];
     el.anchor=anchor;el.ha={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states:Object.fromEntries(selected.map(row=>[row.entity,{entity_id:row.entity,state:String(row.value),attributes:{unit_of_measurement:row.unit,...(row.kind==='coverage'?{}:{device_class:row.kind})}}])),panelContract:{mode:'native',legacy:false,borrowedOriginalOnly:true},callWS:async req=>{metricFixtureCalls.push(req);return {zone:'Testzone',presence:'on',members:[],readings:selected,sensors:{items:[],truncated:false}};}};
     await el.showBorrowedWorkspace();}, {samples,anchor,size});
    const grid=host.locator('dl.metric-grid[aria-label="Zonenwerte"]');await grid.waitFor({state:'visible'});assert.equal(await grid.count(),1);
    const geo=await grid.evaluate(el=>{const g=el.getBoundingClientRect(),cards=[...el.children].map(card=>{const r=card.getBoundingClientRect(),dt=card.querySelector('dt'),dd=card.querySelector('dd'),a=dt.getBoundingClientRect(),b=dd.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,fit:card.scrollWidth<=card.clientWidth+1&&a.left>=r.left-.5&&a.right<=r.right+.5&&b.left>=r.left-.5&&b.right<=r.right+.5&&a.bottom<=b.top+.5,label:dt.textContent,source:card.querySelector('.ps-light-reference')?.textContent,glyph:dt.querySelector('.ps-entity-glyph')?.getAttribute('aria-hidden'),value:dd.textContent,entity:dd.dataset.psSensorReading};});return {width:g.width,overflow:el.scrollWidth>el.clientWidth+1,display:getComputedStyle(el).display,cards};});
    assert.equal(geo.display,'flex');assert.equal(geo.cards.length,size);assert.equal(geo.overflow,false);assert(geo.cards.every(card=>card.fit&&card.width>=Math.min(190,geo.width-1)&&card.width<=305));
    assert.deepEqual(geo.cards.map(card=>[card.entity,card.label,card.source,card.glyph,card.value]),samples.slice(0,size).sort((a,b)=>['illuminance','temperature','humidity','coverage'].indexOf(a.kind)-['illuminance','temperature','humidity','coverage'].indexOf(b.kind)).map(row=>[row.entity,({illuminance:'Helligkeit',humidity:'Luftfeuchte',temperature:'Temperatur',coverage:'Ausleuchtungsgrad · Ist'})[row.kind],'Messquelle: '+row.name+(row.kind==='coverage'?' · Messwert, kein Sollwert':''),'true',new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(row.value)+' '+row.unit]));if(width===1280)assert(geo.width>=600&&geo.cards[0].width<=305,'wide owning viewport cannot stretch one metric');
    if(width===320&&size>1)assert(geo.cards[1].y>geo.cards[0].y,'mobile wraps cards');
    assert.deepEqual(await page.evaluate(()=>metricFixtureCalls),[{type:'pilotsuite_single_action/workspace',anchor}]);
    console.log('PASS '+(packaged?'App':'Native')+' '+width+' owning metric cards '+size+' capped, wrapped, exact data and no extra query');
   }
   await page.close();continue;
  }
  await host.evaluate((el,originalScope)=>{
   const anchor='binary_sensor.office';window.fixtureCalls=[];window.size=1;
   const rows=Array.from({length:8},(_,i)=>({entity:'sensor.fixture_'+i,name:i%2?'SehrLangerUntrennbarerSensorNameZusatzFuerMesswert'+i:'Temperatur '+i,
     unit:i%2?'abcdefghijklmno':'°C',state:i%2?'123456789012345':'21.5'}));
   const states=Object.fromEntries(rows.map(row=>[row.entity,{entity_id:row.entity,state:row.state,attributes:{unit_of_measurement:row.unit}}]));
   window.originalEvents=[];window.sensorMoved=false;
   if(originalScope)document.addEventListener('hass-more-info',event=>originalEvents.push(event.detail.entityId));
   const entities=originalScope?{[anchor]:{entity_id:anchor,labels:['habitus_zone','office']},...Object.fromEntries(rows.map(row=>[row.entity,{entity_id:row.entity,labels:['office']}]))}:undefined;
   window.originalRegistry=entities;
   const admitted=()=>rows.slice(0,size).filter(row=>!window.sensorMoved||row.entity!=='sensor.fixture_0');
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},states,...(originalScope?{entities}:{}),callWS:async req=>{
    fixtureCalls.push(req);
    if(req.type.endsWith('/workspace')){
     if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
     if(req.include_history_sources)return {history_sources:admitted(),subrooms:[]};
     return {zone:'Testzone',presence:'off',sensors:{items:admitted(),truncated:false},members:[],subrooms:[]};
    }
    if(req.type==='history/history_during_period'){
     const at=Date.parse(req.start_time)/1000+60,response={};
     for(const id of req.entity_ids){const entry=rows.find(row=>row.entity===id);if(!entry)throw Error('foreign entity');response[id]=[{s:'0',lu:at,a:{unit_of_measurement:entry.unit}},{s:'unknown',lu:at+10,a:{unit_of_measurement:entry.unit}},{s:entry.state,lu:at+30,a:{unit_of_measurement:entry.unit}}];}return response;
    }return {};
   }};
  },originalScope);
  if(originalScope){
   await host.evaluate(el=>el.openView('zones',{anchor:'binary_sensor.office'}));
   const list=host.locator('.ps-workspace-sensors'),sensor=list.getByRole('button',{name:'Home-Assistant-Details: Temperatur 0',exact:true});
   const graph=list.locator('[data-ps-sensor-compact="sensor.fixture_0"]');await graph.scrollIntoViewIfNeeded();await graph.locator('svg').waitFor();await sensor.waitFor();
   const old=await sensor.elementHandle();assert(old);await sensor.focus();await sensor.press('Enter');
   assert.deepEqual(await page.evaluate(()=>originalEvents),['sensor.fixture_0']);
   const changed=await host.evaluate(el=>{
    const prior=el.ha.states['sensor.fixture_0'],seq=el.seq,reads=fixtureCalls.length;
    window.sensorMoved=true;el.hass={...el.ha,entities:{...originalRegistry,['sensor.fixture_0']:{entity_id:'sensor.fixture_0',labels:['other_zone']}}};
    return {sameState:el.ha.states['sensor.fixture_0']===prior,seq:el.seq===seq,reads:fixtureCalls.length-reads};
   });
   assert.deepEqual(changed,{sameState:true,seq:true,reads:0});assert(await old.evaluate(el=>el.isConnected));
   const before=await page.evaluate(()=>fixtureCalls.length);await old.evaluate(el=>el.click());
   const afterMove=await page.evaluate(()=>({events:originalEvents.slice(),calls:fixtureCalls.length}));
   await host.evaluate(el=>{window.sensorMoved=false;el.hass={...el.ha,entities:originalRegistry};});
   await old.evaluate(el=>el.click());const afterRestore=await page.evaluate(()=>({events:originalEvents.slice(),calls:fixtureCalls.length}));
   console.log('native sensor original '+width+' '+JSON.stringify({changed,afterMove,afterRestore,before}));
   assert.deepEqual(afterMove,{events:['sensor.fixture_0'],calls:before},'stale mounted sensor original blocked, no extra query');
   assert.deepEqual(afterRestore,{events:['sensor.fixture_0'],calls:before},'registry restoration cannot revive an old selected row');
   await host.evaluate(el=>el.openView('zones',{anchor:'binary_sensor.office'}));await sensor.waitFor();
   await old.evaluate(el=>el.click());await sensor.press('Enter');assert.deepEqual(await page.evaluate(()=>originalEvents),['sensor.fixture_0','sensor.fixture_0']);
   assert.equal(await page.evaluate(()=>fixtureCalls.filter(r=>['call_service','pilotsuite_single_action/preview','pilotsuite_single_action/confirm'].includes(r.type)).length),0);
   assert.equal(page.context().pages().length,1);console.log('PASS native '+width+' exact current selected sensor original, stale registry and restored old row inert, explicit fresh view only');await page.close();continue;
  }
  for(const size of [1,2,6,8]){
   await host.evaluate((el,size)=>{window.size=size;window.fixtureCalls=[];el.openView('zones',{anchor:'binary_sensor.office'});},size);
   const list=host.locator('.ps-workspace-sensors');await list.waitFor();
   for(let i=0;i<size;i++){const chart=list.locator(`[data-ps-sensor-compact="sensor.fixture_${i}"]`);await chart.scrollIntoViewIfNeeded();await chart.locator('svg').waitFor();}
   const geo=await list.evaluate(el=>{
    const grid=el.querySelector('dl'),cards=[...grid.children].filter(row=>!row.hidden),box=node=>node.getBoundingClientRect();
    const rows=cards.map(row=>{const r=box(row),name=box(row.querySelector('dt')),value=box(row.querySelector('dd')),svg=box(row.querySelector('svg'));return {x:r.x,y:r.y,w:r.width,h:r.height,nameWidth:name.width,valueWidth:value.width,fit:row.scrollWidth<=row.clientWidth+2&&svg.left>=r.left&&svg.right<=r.right&&name.right<=value.left+.5&&value.right<=r.right+.5,plotW:svg.width,plotH:svg.height};});
    return {rows,grid:box(grid).width,overflow:el.scrollWidth>el.clientWidth+2};
   });
   console.log(`${packaged?'App':'Native'} ${width} ${size}: ${JSON.stringify(geo)}`);
   assert.equal(geo.rows.length,size);assert(!geo.overflow);assert(geo.rows.every(row=>row.fit&&row.nameWidth>=32&&row.plotW>=100&&row.plotH>0&&row.w<=306));
   for(let i=1;i<geo.rows.length;i++){const a=geo.rows[i-1],b=geo.rows[i];if(Math.abs(a.y-b.y)<2)assert(b.x-a.x-a.w<=12,'sparse inter-card gap');}
   const reads=await page.evaluate(()=>fixtureCalls.filter(req=>req.type==='history/history_during_period').flatMap(req=>req.entity_ids));assert.equal(reads.length,size);assert.equal(new Set(reads).size,size);
  }
  await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
