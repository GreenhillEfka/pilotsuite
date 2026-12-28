'use strict';
// Actual native/packaged compact zone charts. Synthetic authorized HA data only.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===320});page.setDefaultTimeout(7500);
  const root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'};
  const origin='https://summary-cursor.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/pilotsuite-zone');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const a='binary_sensor.office',b='binary_sensor.bath';
   const byZone={[a]:[{entity:'sensor.temp',name:'Temperatur',kind:'temperature',unit:'°C',value:21},
     {entity:'sensor.humidity',name:'Luftfeuchte',kind:'humidity',unit:'%',value:57},
     {entity:'sensor.lux',name:'Helligkeit',kind:'illuminance',unit:'lux',value:42},
     {entity:'sensor.coverage',name:'Ausleuchtungsgrad',kind:'coverage',unit:'%',value:62}],
    [b]:[{entity:'sensor.bath_temp',name:'Bad Temperatur',kind:'temperature',unit:'°C',value:25},
      {entity:'sensor.bath_humidity',name:'Bad Luftfeuchte',kind:'humidity',unit:'%',value:70}]};
   const zones=[{anchor:a,name:'Arbeitsbereich',state:'on'},{anchor:b,name:'Badbereich',state:'off'}];
   const all=Object.values(byZone).flat(),states=Object.fromEntries(all.map(row=>[row.entity,{entity_id:row.entity,state:String(row.value),attributes:{...(row.kind==='coverage'?{}:{device_class:row.kind}),unit_of_measurement:row.unit}}]));
   for(const zone of zones)states[zone.anchor]={entity_id:zone.anchor,state:zone.state,attributes:{}};
   window.fixtureCalls=[];window.historyStarts={};window.panel=el;window.holdInitial=true;window.releaseInitial=null;
   history.replaceState({psNativeHostZone:{view:'zones',anchor:a,room:null,actor:'fixture'}},'');
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},states,panels:{'pilotsuite-zone':{title:'PilotSuite',url_path:'pilotsuite-zone'}},
    callWS:async req=>{fixtureCalls.push(req);
     if(req.type.endsWith('/workspace')){
      if(!req.anchor)return {zones};const rows=byZone[req.anchor];if(!rows)throw Error('wrong anchor');
      if(req.include_history_sources)return req.anchor===a?{history_sources:rows.filter(r=>r.entity!=='sensor.temp'),display_history_sources:{schema:'pilotsuite/display-history-sources/1',anchor:a,items:rows.map(({entity,unit})=>({entity,unit}))}}:{history_sources:rows};
      return {zone:zones.find(z=>z.anchor===req.anchor).name,presence:zones.find(z=>z.anchor===req.anchor).state,readings:rows,readings_origin:'existing_zone_summary',sensors:{items:rows.map(r=>({...r,state:String(r.value)}))},members:[]};
     }
     if(req.type==='history/history_during_period'){
      if(window.holdInitial)await new Promise(resolve=>window.releaseInitial=()=>{window.holdInitial=false;resolve();});
      const at=Date.parse(req.start_time)/1000+60.123456,mid=at+1.5,end=at+3600;
      return Object.fromEntries(req.entity_ids.map(id=>{
       const row=all.find(r=>r.entity===id);if(!row)throw Error('foreign entity');historyStarts[id]={at,mid,end};
       const sample=(t,v)=>({lu:t,s:String(v),a:{unit_of_measurement:row.unit}});
       const earlier=id==='sensor.coverage'?[sample(mid,0)]:id==='sensor.humidity'?[sample(at,54),sample(at,55)]:[sample(at,row.value-1)];
       if(id==='sensor.lux')earlier.push(sample(mid,'unavailable'));
       return [id,[...earlier,sample(end,row.value)]];
      }));
     }
     if(req.type.endsWith('/zone_activity'))return {zone:req.anchor,timeline:[],actions:[]};
     if(req.type.endsWith('/zone_buttons'))return {actions:[]};
     if(req.type.endsWith('/end_status'))return {available:false};
     throw Error('unsupported '+req.type);
    }};
  });
  const cursor=host.getByRole('region',{name:'Gemeinsamer Messzeitpunkt'}),toggle=cursor.getByRole('button',{name:'Messzeitpunkt vergleichen',exact:true});
  const range=cursor.getByRole('slider',{name:'Aufgezeichneter Messzeitpunkt'}),card=kind=>host.locator(`[data-ps-metric-kind="${kind}"]`);
  // Compare readings by their metric identity, and assert the current
  // intentional visual order separately (the shared cursor is not ordering authority).
  const expectedOrder=['illuminance','temperature','humidity','coverage'];
  const pointValues=rows=>Object.fromEntries(Object.entries(rows).map(([kind,row])=>[kind,row.value]));
  const latestValues={illuminance:42,temperature:21,humidity:57,coverage:62};
  const points=()=>host.evaluate(el=>Object.fromEntries([...el.shadowRoot.querySelectorAll('.metric-grid [data-ps-metric-kind]')].map(c=>{
   const line=c.querySelector('[data-ps-history-cursor-line]'),point=c.querySelector('[data-ps-history-cursor-point]'),end=c.querySelector('[data-ps-history-end-point]'),note=c.querySelector('[data-ps-history-cursor-note]');
   return [c.dataset.psMetricKind,{line:line?Number(line.dataset.time):null,value:point?Number(point.dataset.value):null,end:end?[end.dataset.time,end.dataset.value]:null,note:note?.textContent??'',live:c.querySelector('[data-ps-sensor-reading]')?.textContent??''}];
  })));
  await host.getByRole('heading',{name:'Arbeitsbereich',level:1,exact:true}).waitFor();await host.locator('.metric-grid').scrollIntoViewIfNeeded();
  await toggle.waitFor();assert.equal(await toggle.isDisabled(),true,'comparison is visible but disabled while history is pending');
  const toolbarGeometry=()=>cursor.evaluate(el=>({height:el.getBoundingClientRect().height,offset:el.nextElementSibling.getBoundingClientRect().top-el.getBoundingClientRect().top}));
  const initialToolbar=await toolbarGeometry();await page.waitForFunction(()=>typeof window.releaseInitial==='function');await page.evaluate(()=>window.releaseInitial());
  await card('coverage').locator('[data-ps-history-end-point]').waitFor();await cursor.locator(':scope > button:not([disabled])').waitFor();
  assert.deepEqual(await toolbarGeometry(),initialToolbar,'ready state does not insert or move the toolbar/chart grid');
  const start=await page.evaluate(()=>historyStarts['sensor.temp']);const before=await points(),calls=await page.evaluate(()=>fixtureCalls.slice());
  assert.deepEqual(await host.locator('.metric-grid [data-ps-metric-kind]').evaluateAll(cards=>cards.map(c=>c.dataset.psMetricKind)),expectedOrder,'exact current Lux-first metric order without duplicate cards');
  assert.deepEqual(Object.keys(before),expectedOrder);
  assert.equal(await host.locator('[data-ps-history-cursor-line]').count(),0,'no automatic comparison');
  const temperatureLink=card('temperature').getByRole('button',{name:'Verlauf: Temperatur',exact:true});
  const summary=await temperatureLink.evaluate(el=>{
   const note=el.querySelector('[data-ps-history-summary-note]');window.initialSummaryNote=note;
   return {id:note?.id,text:note?.textContent,hidden:note?.hidden,display:note&&getComputedStyle(note).display,tokens:(el.getAttribute('aria-describedby')??'').split(/\s+/).filter(Boolean)};
  });
  assert.match(summary.id,/^ps-history-summary-note-[1-9][0-9]*$/);
  assert.match(summary.text,/2 passende Messwert-Aufzeichnungen.*20 °C bis 21 °C/);assert.match(summary.text,/Durchgängige Abdeckung nicht belegt/);
  assert.equal(summary.hidden,true);assert.equal(summary.display,'none');assert.deepEqual(summary.tokens,[summary.id]);
  if(width===320)await toggle.tap();else await toggle.press('Enter');
  assert.equal(await range.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  assert.deepEqual(pointValues(await points()),latestValues,'selected latest exact values by metric identity');
  await range.press('Home');const first=await points();
  assert(Object.values(first).every(p=>p.line===start.at),'all reference charts use the same absolute timestamp');
  assert.deepEqual(pointValues(first),{illuminance:41,temperature:20,humidity:null,coverage:null},'conflicting and absent exact samples are never guessed');
  assert(first.humidity.note.includes('Kein eindeutiger Messwert')&&first.coverage.note.includes('Kein eindeutiger Messwert'));
  assert.equal(first.temperature.note,'Gewählter Messzeitpunkt: 20 °C');
  const combined=await temperatureLink.evaluate(el=>{
   const note=el.querySelector('[data-ps-history-summary-note]'),cursor=el.querySelector('[data-ps-history-cursor-note]');
   return {tokens:(el.getAttribute('aria-describedby')??'').split(/\s+/).filter(Boolean),same:note===window.initialSummaryNote,text:note?.textContent,cursor:cursor?.id,linked:!!note&&el.getRootNode().getElementById(note.id)===note&&!!cursor&&el.getRootNode().getElementById(cursor.id)===cursor};
  });
  // The actual renderer registers the four reference charts in this order.
  // Temperature is the second reference, not the former first chart.
  const ids=await host.locator('.metric-grid [data-ps-metric-kind]').evaluateAll(cards=>cards.map(c=>[c.dataset.psMetricKind,c.querySelector('[data-ps-history-cursor-note]')?.id]));
  assert.deepEqual(ids,expectedOrder.map((kind,i)=>[kind,'ps-summary-cursor-note-'+(i+1)]),'one distinct exact cursor note per reference');
  assert.deepEqual(combined,{tokens:[summary.id,'ps-summary-cursor-note-2'],same:true,text:summary.text,cursor:'ps-summary-cursor-note-2',linked:true});
  await range.press('ArrowRight');const mid=await points();
  assert(Object.values(mid).every(p=>p.line===start.mid));assert.deepEqual(pointValues(mid),{illuminance:null,temperature:null,humidity:null,coverage:0},'in-between and unavailable samples are not interpolated');
  assert.deepEqual(Object.keys(mid),expectedOrder);assert(Object.entries(mid).every(([kind,p])=>JSON.stringify(p.end)===JSON.stringify(before[kind].end)&&p.live===before[kind].live),'current value/endpoint untouched for the exact same metric');
  const dateTime=await cursor.locator('time').getAttribute('datetime');assert.equal(dateTime,new Date(Math.floor(start.mid)*1000).toISOString().replace('.000Z','.'+String(start.mid).split('.')[1]+'Z'));
  assert((await range.getAttribute('aria-valuetext')).includes(','+String(start.mid).split('.')[1]),'exact fractional timestamp exposed to keyboard users');
  if(process.env.PILOTSUITE_VISUAL_SCREENSHOTS)await host.locator('.ps-zone-summary').screenshot({path:path.join(process.env.PILOTSUITE_VISUAL_SCREENSHOTS,`cursor-${packaged?'app':'native'}-${width}.png`)});
  if(width===320){const bounds=await range.boundingBox();await range.tap({position:{x:bounds.width-3,y:bounds.height/2}});assert.deepEqual(pointValues(await points()),latestValues,'touch chooses actual endpoint timestamp');}
  await range.press('Escape');assert.equal(await range.isVisible(),false);assert.equal(await toggle.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(await host.locator('[data-ps-history-cursor-note]').count(),0);assert.equal(await host.locator('[data-ps-history-cursor-line]').count(),0);
  assert.deepEqual(await temperatureLink.evaluate(el=>{
   const note=el.querySelector('[data-ps-history-summary-note]');return {id:note?.id,text:note?.textContent,same:note===window.initialSummaryNote,tokens:(el.getAttribute('aria-describedby')??'').split(/\s+/).filter(Boolean)};
  }),{id:summary.id,text:summary.text,same:true,tokens:[summary.id]});
  await toggle.press('Enter');await page.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await toggle.isDisabled(),true);assert.equal(await host.locator('[data-ps-history-cursor-line]').count(),0);
  await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});await cursor.locator(':scope > button:not([disabled])').waitFor();assert.equal(await range.isVisible(),false);
  assert.deepEqual(await page.evaluate(()=>fixtureCalls),calls,'choosing, touching, clearing and hide/return do not reread any source');
  await toggle.press('Enter');await page.evaluate(()=>panel.openView('zones',{anchor:'binary_sensor.bath',room:null}));
  await host.getByRole('heading',{name:'Badbereich',level:1,exact:true}).waitFor();await host.locator('.metric-grid').scrollIntoViewIfNeeded();await cursor.locator(':scope > button:not([disabled])').waitFor();
  assert.equal(await range.isVisible(),false);assert.equal(await host.locator('[data-ps-history-cursor-line]').count(),0);
  await page.goBack();await host.getByRole('heading',{name:'Arbeitsbereich',level:1,exact:true}).waitFor();await host.locator('.metric-grid').scrollIntoViewIfNeeded();await cursor.locator(':scope > button:not([disabled])').waitFor();
  assert.equal(await range.isVisible(),false,'Back restores zone without old comparison');await toggle.press('Enter');
  const identityCalls=await page.evaluate(()=>fixtureCalls.slice());
  const endpoint=(await points()).temperature.end;
  await page.evaluate(({time,value})=>{
   const sample=panel.ha.states['sensor.temp'];window.exactTemp={...sample,state:value,last_updated:new Date(Number(time)*1000).toISOString()};
   panel.hass={...panel.ha,states:{...panel.ha.states,'sensor.temp':{...exactTemp,entity_id:'sensor.foreign_temperature'}}};
  },{time:endpoint[0],value:endpoint[1]});
  const reading=card('temperature').locator('[data-ps-sensor-reading]');
  assert.equal(await reading.textContent(),'Nicht bestätigt');assert.equal(await reading.isVisible(),true);
  assert.equal(await card('temperature').locator('.ps-inline-history-plot svg,[data-ps-history-end-point],[data-ps-history-cursor-line],[data-ps-history-cursor-note],[data-ps-history-summary-note]').count(),0);
  assert.equal(await temperatureLink.getAttribute('aria-describedby'),null);
  assert.deepEqual(await page.evaluate(()=>fixtureCalls),identityCalls);
  await page.evaluate(()=>{const {entity_id,...missing}=exactTemp;panel.hass={...panel.ha,states:{...panel.ha.states,'sensor.temp':missing}};});
  assert.equal(await reading.textContent(),'Nicht bestätigt');
  await page.evaluate(()=>{const own={...panel.ha.states};delete own['sensor.temp'];panel.hass={...panel.ha,states:Object.assign(Object.create({'sensor.temp':exactTemp}),own)};});
  assert.equal(await reading.textContent(),'Nicht bestätigt');
  await page.evaluate(()=>{panel.hass={...panel.ha,states:{...panel.ha.states,'sensor.temp':exactTemp}};});
  assert.equal(await reading.textContent(),endpoint[1]+' °C');assert.equal(await reading.isVisible(),true);
  assert.equal(await card('temperature').locator('[data-ps-history-end-point]').count(),0);
  assert.deepEqual(await page.evaluate(()=>fixtureCalls),identityCalls);
  await page.evaluate(()=>panel.openView('zones',{anchor:'binary_sensor.office',room:null}));
  // Reopening retains the normal viewport. A chart below it must not read
  // until the user actually scrolls to the card (especially compact App).
  await card('temperature').scrollIntoViewIfNeeded();
  await card('temperature').locator('[data-ps-history-end-point]').waitFor();await cursor.locator(':scope > button:not([disabled])').waitFor();
  const freshReads=await page.evaluate(start=>fixtureCalls.slice(start).filter(req=>req.type==='history/history_during_period'),identityCalls.length);
  assert(freshReads.every(req=>req.entity_ids.length<=8));assert.equal(freshReads.flatMap(req=>req.entity_ids).filter(id=>id==='sensor.temp').length,1);
  assert.equal(await range.isVisible(),false);await toggle.press('Enter');
  const unitCalls=await page.evaluate(()=>fixtureCalls.slice());
  await page.evaluate(()=>{const sample=panel.ha.states['sensor.temp'];panel.hass={...panel.ha,states:{...panel.ha.states,
    'sensor.temp':{...sample,attributes:{...sample.attributes,unit_of_measurement:'wrong'}}}};});
  assert.equal(await range.isVisible(),false);assert.equal(await host.locator('[data-ps-history-cursor-line]').count(),0,'changed unit invalidates all compared points');
  assert.equal(await card('temperature').locator('[data-ps-history-end-point]').count(),0);assert.deepEqual(await page.evaluate(()=>fixtureCalls),unitCalls);
  await toggle.press('Enter');const stale=await range.elementHandle();
  await page.evaluate(()=>{panel.hass={...panel.ha,user:{id:'other-fixture',is_admin:false}};});
  await stale.evaluate(el=>{el.value='0';el.dispatchEvent(new Event('input',{bubbles:true}));});
  assert.equal(await host.locator('[data-ps-history-cursor-line]').count(),0);assert.equal(await range.isVisible(),false,'actor change clears cursor and stale input is inert');
  const allCalls=await page.evaluate(()=>fixtureCalls);assert(allCalls.every(req=>req.type==='history/history_during_period'||req.type==='pilotsuite_single_action/workspace'||req.type.endsWith('/zone_activity')||req.type.endsWith('/zone_buttons')||req.type.endsWith('/end_status')),JSON.stringify(allCalls.map(req=>req.type)));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);assert.equal(page.context().pages().length,1);
  console.log(`${packaged?'App packaged':'Native'} ${width}: exact shared cursor, absent/ambiguous samples, current endpoints untouched, no reads on slider/clear/hide, Back and actor reset`);await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
