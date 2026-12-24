'use strict';
// Actual compact native/packaged zone chart renderer and one local cursor.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===320});page.setDefaultTimeout(7500);
  const root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'};
  const origin='https://zone-gallery-cursor.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/pilotsuite-zone');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const a='binary_sensor.office',b='binary_sensor.bath',number=(entity,name,kind,unit,value)=>({entity,name,kind,unit,value,state:String(value)});
   const reference=[number('sensor.temp','Temperatur','temperature','°C',21),number('sensor.humidity','Luftfeuchte','humidity','%',56)];
   const gallery=[number('sensor.co2','Kohlendioxid','carbon_dioxide','ppm',450),number('sensor.power','Leistung','power','W',7),
    number('sensor.energy','Energie','energy','kWh',24.5),{entity:'binary_sensor.motion',name:'Bewegung',kind:'motion',unit:null,state:'on'},
    ...Array.from({length:3},(_,i)=>({entity:'sensor.note_'+i,name:'Status '+i,unit:null,state:'bereit'}))];
   const bath=[number('sensor.bath_power','Bad Leistung','power','W',9),number('sensor.bath_co2','Bad Kohlendioxid','carbon_dioxide','ppm',500)];
   const byZone={[a]:[...reference,...gallery],[b]:bath},all=Object.values(byZone).flat(),zones=[{anchor:a,name:'Arbeitsbereich',state:'on'},{anchor:b,name:'Badbereich',state:'off'}];
   const states=Object.fromEntries(all.map(row=>[row.entity,{entity_id:row.entity,state:row.state,attributes:{...(row.kind?{device_class:row.kind}:{}),...(row.unit===null?{}:{unit_of_measurement:row.unit})}}]));
   for(const zone of zones)states[zone.anchor]={entity_id:zone.anchor,state:zone.state,attributes:{}};
   const room={path:'room-one',name:'Schreibtisch',entities:['sensor.co2','sensor.power','binary_sensor.motion']};
   window.fixtureCalls=[];window.panel=el;window.base=null;window.target=null;window.co2Source=null;
   history.replaceState({psNativeHostZone:{view:'zones',anchor:a,room:null,actor:'fixture'}},'');
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},states,panels:{'pilotsuite-zone':{title:'PilotSuite',url_path:'pilotsuite-zone'}},
    callWS:async req=>{fixtureCalls.push(req);
     if(req.type.endsWith('/workspace')){
      if(!req.anchor)return {zones};const rows=byZone[req.anchor];if(!rows)throw Error('wrong anchor');
      const history_sources=rows.filter(row=>row.unit!==null||row.entity==='binary_sensor.motion');
      const subrooms=req.anchor===a?[room]:[];
      if(req.include_history_sources)return req.anchor===a?{history_sources:history_sources.filter(r=>r.entity!=='sensor.co2'),display_history_sources:{schema:'pilotsuite/display-history-sources/1',anchor:a,items:rows.map(({entity,unit})=>({entity,unit}))},subrooms}:{history_sources,subrooms};
      return {zone:zones.find(z=>z.anchor===req.anchor).name,presence:zones.find(z=>z.anchor===req.anchor).state,
       readings:req.anchor===a?reference:[],readings_origin:'existing_zone_summary',sensors:{items:rows,truncated:false},members:[],subrooms};
     }
     if(req.type==='history/history_during_period'){
      const start=Date.parse(req.start_time)/1000,end=Date.parse(req.end_time)/1000;
      if(window.base===null){window.base=start+2025;window.target=base+50.123456;}
      return Object.fromEntries(req.entity_ids.map(id=>{
       const row=all.find(r=>r.entity===id);if(!row)throw Error('foreign entity');
       if(id==='binary_sensor.motion')return [id,[{lu:target,s:'on',a:{device_class:'motion'}},{lu:target+20,s:'off',a:{device_class:'motion'}}]];
       const sample=(t,v)=>({lu:t,s:String(v),a:{unit_of_measurement:row.unit}});
       if(id==='sensor.co2'){
        const response=[...Array.from({length:300},(_,i)=>sample(base+i+1,450)),sample(target,450),sample(base+3600,450)];
        window.co2Source={response,start,end};return [id,response];
       }
       if(id==='sensor.energy')return [id,[sample(target-.125,24),sample(target+.125,24.5)]];
       const value=id==='sensor.power'?0:row.value-1;
       return [id,[sample(target,value),sample(base+3600,row.value)]];
      }));
     }
     if(req.type.endsWith('/zone_activity'))return {zone:req.anchor,timeline:[],actions:[]};
     if(req.type.endsWith('/zone_buttons'))return {actions:[]};
     if(req.type.endsWith('/end_status'))return {available:false};
     throw Error('unsupported '+req.type);
    }};
  });
  const cursor=host.getByRole('region',{name:'Gemeinsamer Messzeitpunkt'}),toggle=cursor.getByRole('button',{name:'Messzeitpunkt vergleichen',exact:true});
  const range=cursor.getByRole('slider',{name:'Aufgezeichneter Messzeitpunkt'}),gallery=host.locator('.ps-workspace-sensors');
  const mirror=gallery.getByRole('group',{name:'Messzeitpunkt für weitere Sensorwerte'}),genericLink=id=>gallery.locator('.ps-sensor-inline-link').filter({has:page.locator(`[data-ps-sensor-compact="${id}"]`)});
  const ref=kind=>host.locator(`[data-ps-metric-kind="${kind}"] .ps-inline-history-plot`),plot=id=>host.locator(`[data-ps-sensor-compact="${id}"]`);
  const inspect=chart=>chart.evaluate(el=>{const line=el.querySelector('[data-ps-history-cursor-line]'),point=el.querySelector('[data-ps-history-cursor-point]'),end=el.querySelector('[data-ps-history-end-point]'),note=el.closest('button')?.querySelector('[data-ps-history-cursor-note]');return {line:line?Number(line.dataset.time):null,value:point?Number(point.dataset.value):null,end:end?[end.dataset.time,end.dataset.value]:null,note:note?.textContent??''};});
  const summaryDescription=chart=>chart.evaluate(el=>{
   const button=el.closest('button'),note=button?.querySelector('[data-ps-history-summary-note]'),tokens=(button?.getAttribute('aria-describedby')??'').split(/\s+/).filter(Boolean);
   return {note:note?.textContent??null,hidden:note?.hidden??null,display:note?getComputedStyle(note).display:null,linked:!!note&&tokens.includes(note.id)&&button.getRootNode().getElementById(note.id)===note,
     stale:tokens.some(id=>id.startsWith('ps-history-summary-note-')&&!button.getRootNode().getElementById(id)),tokens,name:button?.getAttribute('aria-label')};
  });
  const ready=()=>cursor.locator(':scope > button:not([disabled])').waitFor();
  const activate=()=>width===320?toggle.tap():toggle.press('Enter');
  const select=async t=>{await range.press('Home');for(let i=0;i<32;i++){
   if((await inspect(ref('temperature'))).line===t)return;await range.press('ArrowRight');
  }throw Error('exact timestamp unavailable '+t);};
  const calls=()=>page.evaluate(()=>fixtureCalls.slice());
  await host.getByRole('heading',{name:'Arbeitsbereich',level:1,exact:true}).waitFor();await host.locator('.metric-grid').scrollIntoViewIfNeeded();
  await ref('humidity').locator('[data-ps-history-end-point]').waitFor();await ready();
  assert.equal(await cursor.count(),1);assert.equal(await gallery.locator('.ps-summary-history-cursor').count(),0,'one controller before reference cards');
  const before=await summaryDescription(ref('temperature'));
  assert.match(before.note,/2 passende Messwert-Aufzeichnungen.*20 °C bis 21 °C/);assert(before.linked&&before.hidden&&!before.stale);assert.equal(before.display,'none');assert.match(before.note,/Durchgängige Abdeckung nicht belegt/);
  assert.equal(before.name,'Verlauf: Temperatur');
  const target=await page.evaluate(()=>window.target);await activate();await select(target);
  const after=await summaryDescription(ref('temperature'));assert.equal(after.note,before.note);assert(after.linked&&after.hidden&&!after.stale);assert(after.tokens.some(id=>id.startsWith('ps-summary-cursor-note-')));
  await ref('temperature').evaluate(el=>{
   const button=el.closest('button'),external=document.createElement('span');external.hidden=true;external.id='fixture-extra-description';external.textContent='Externer Hinweis';button.append(external);button.setAttribute('aria-describedby',button.getAttribute('aria-describedby')+' '+external.id);
  });
  assert.equal((await inspect(ref('temperature'))).value,20);
  // Ordinary visibility still owns loading. A selected timestamp can already
  // exist while the user scrolls the remaining numeric cards into view.
  for(const id of ['sensor.co2','sensor.power','sensor.energy','binary_sensor.motion']){await plot(id).scrollIntoViewIfNeeded();await plot(id).locator('svg').waitFor();}
  const stable=await calls();const requested=stable.filter(req=>req.type==='history/history_during_period').flatMap(req=>req.entity_ids).sort();
  assert.deepEqual(requested,['sensor.temp','sensor.humidity','sensor.co2','sensor.power','sensor.energy','binary_sensor.motion'].sort(),'each existing authorized chart read once, unitless rows excluded');
  assert.equal(await page.evaluate(async()=>{const {summarizeNativeHistory}=await import('/brain-v7.js');const {response,start,end}=co2Source;return summarizeNativeHistory(response,'ppm',start,end).samples.some(s=>s.t===target);}),false,'the chosen shared exact point is omitted by visual downsampling');
  assert.deepEqual(await Promise.all(['sensor.co2','sensor.power','sensor.energy'].map(async id=>{const p=await inspect(plot(id));return [p.line,p.value];})),[[target,450],[target,0],[target,null]],'existing full loaded records, zero and no nearest/interpolation');
  assert.equal((await inspect(plot('sensor.energy'))).note,'Kein eindeutiger Messwert zu diesem Zeitpunkt.');
  assert.equal(await genericLink('sensor.co2').locator('[data-ps-history-cursor-note]').evaluate(el=>!!el.closest('[role=status]')),false,'generic readout does not reannounce the whole plot on slider input');
  assert(await genericLink('sensor.co2').getAttribute('aria-describedby'));
  assert.equal(await mirror.locator('time').getAttribute('datetime'),await cursor.locator('time').getAttribute('datetime'));
  await mirror.getByRole('button',{name:'Messzeitpunkt ändern',exact:true}).press('Enter');
  assert.equal(await range.evaluate(el=>el.getRootNode().activeElement===el),true,'gallery jump focuses the same existing exact slider');assert.equal(await range.count(),1);
  const mutations=await host.evaluate(async el=>{
   const nodes=[...el.shadowRoot.querySelectorAll('.ps-summary-history-cursor,.ps-history-cursor-gallery-context,[data-ps-history-cursor-note],[data-ps-history-cursor-layer]')];let changes=0;
   const observer=new MutationObserver(records=>changes+=records.length);for(const node of nodes)observer.observe(node,{subtree:true,attributes:true,childList:true,characterData:true});
   el.hass={...el.ha,states:{...el.ha.states,'sensor.unrelated':{entity_id:'sensor.unrelated',state:'1',attributes:{}}}};await Promise.resolve();changes+=observer.takeRecords().length;observer.disconnect();return changes;
  });assert.equal(mutations,0,'unrelated state update leaves displayed cursor and exact time unchanged');
  assert.equal((await inspect(plot('binary_sensor.motion'))).line,null);assert.equal((await inspect(plot('binary_sensor.motion'))).note,'');
  const endpoints=await Promise.all(['sensor.co2','sensor.power','sensor.energy'].map(async id=>(await inspect(plot(id))).end));
  const search=gallery.getByRole('searchbox',{name:'Sensorwerte suchen',exact:true});await search.fill('Leistung');
  assert.equal(await genericLink('sensor.co2').locator('[data-ps-history-cursor-note]').count(),0);assert.equal(await plot('sensor.energy').locator('[data-ps-history-cursor-line]').count(),0);
  assert.equal((await inspect(plot('sensor.power'))).value,0);assert.equal(await range.isVisible(),true);
  await search.fill('Status 1');assert.equal(await mirror.isVisible(),false);assert.equal(await gallery.locator('[data-ps-history-cursor-note]').count(),0);assert.equal((await inspect(ref('temperature'))).line,target);
  await search.fill('');assert.equal(await mirror.isVisible(),true);assert.equal((await inspect(plot('sensor.co2'))).value,450);assert.equal((await inspect(plot('sensor.energy'))).value,null);
  const summary=gallery.locator('summary').first();await summary.press('Enter');
  await page.waitForFunction(()=>!panel.shadowRoot.querySelector('.ps-workspace-sensors [data-ps-history-cursor-note]'));
  assert.equal((await inspect(ref('temperature'))).line,target);assert.equal(await range.isVisible(),true);
  await summary.press('Enter');await genericLink('sensor.co2').locator('[data-ps-history-cursor-note]').waitFor();
  assert.equal((await inspect(plot('sensor.co2'))).value,450);
  assert.deepEqual(await Promise.all(['sensor.co2','sensor.power','sensor.energy'].map(async id=>(await inspect(plot(id))).end)),endpoints,'cursor and filtering never replace the existing last point');
  if(process.env.PILOTSUITE_VISUAL_SCREENSHOTS)await gallery.screenshot({path:path.join(process.env.PILOTSUITE_VISUAL_SCREENSHOTS,`gallery-cursor-${packaged?'app':'native'}-${width}.png`)});
  const earliest=await page.evaluate(()=>base+1);await select(earliest);
  assert.equal((await inspect(plot('sensor.co2'))).line,earliest);assert.equal((await inspect(ref('temperature'))).value,null);
  const changed=await summaryDescription(ref('temperature'));assert(changed.tokens.includes('fixture-extra-description')&&changed.linked);
  await summary.press('Enter');await range.waitFor({state:'hidden'});
  assert.equal(await host.locator('[data-ps-history-cursor-line]').count(),0,'removing the sole source of this exact timestamp clears comparison');
  const closed=await summaryDescription(ref('temperature'));assert(closed.linked&&closed.tokens.includes('fixture-extra-description'));assert(!closed.tokens.some(id=>id.startsWith('ps-summary-cursor-note-')));
  await summary.press('Enter');assert.equal(await range.isVisible(),false);assert.deepEqual(await calls(),stable,'comparison and visible gallery filter/collapse/reopen send no reads');
  await toggle.press('Enter');await select(target);
  await page.evaluate(()=>panel.openView('zones',{anchor:'binary_sensor.office',room:'room-one'}));
  await host.getByRole('heading',{name:'Schreibtisch',level:1,exact:true}).waitFor();await plot('sensor.co2').scrollIntoViewIfNeeded();await plot('sensor.co2').locator('svg').waitFor();
  assert.equal(await cursor.count(),0,'subroom does not inherit or create full-zone comparison');assert.equal(await host.locator('[data-ps-history-cursor-line]').count(),0);
  await page.goBack();await host.getByRole('heading',{name:'Arbeitsbereich',level:1,exact:true}).waitFor();await host.locator('.metric-grid').scrollIntoViewIfNeeded();await ready();assert.equal(await range.isVisible(),false);
  await page.evaluate(()=>panel.openView('zones',{anchor:'binary_sensor.bath',room:null}));
  await host.getByRole('heading',{name:'Badbereich',level:1,exact:true}).waitFor();
  for(const id of ['sensor.bath_power','sensor.bath_co2']){await plot(id).scrollIntoViewIfNeeded();await plot(id).locator('svg').waitFor();}
  await ready();assert.equal(await cursor.count(),1);assert.equal(await gallery.locator('.ps-summary-history-cursor').count(),1,'generic-only full zone uses one controller inside its gallery');assert.equal(await mirror.count(),0,'generic-only view has no duplicate time context or control');
  await activate();assert.equal((await inspect(plot('sensor.bath_power'))).value,9);assert.equal((await inspect(plot('sensor.bath_co2'))).value,500);
  const genericOnlyCalls=await calls();await summary.press('Enter');await range.waitFor({state:'hidden'});
  await page.waitForFunction(()=>!panel.shadowRoot.querySelector('[data-ps-history-cursor-line]'));
  await summary.press('Enter');await ready();assert.equal(await range.isVisible(),false,'generic-only collapse ends comparison');assert.deepEqual(await calls(),genericOnlyCalls);
  await activate();const identityCalls=await calls(),latest=(await inspect(plot('sensor.bath_power'))).end;
  await page.evaluate(({time,value})=>{
   const id='sensor.bath_power',sample=panel.ha.states[id];window.exactPower={...sample,state:value,last_updated:new Date(Number(time)*1000).toISOString()};
   panel.hass={...panel.ha,states:{...panel.ha.states,[id]:{...exactPower,entity_id:'sensor.foreign_power'}}};
  },{time:latest[0],value:latest[1]});
  const powerReading=host.locator('[data-ps-sensor-reading="sensor.bath_power"]');
  assert.equal(await powerReading.textContent(),'Nicht bestätigt');assert.equal(await powerReading.isVisible(),true);
  assert.equal(await plot('sensor.bath_power').locator('svg,[data-ps-history-end-point]').count(),0);
  const invalid=await summaryDescription(plot('sensor.bath_power'));assert.equal(invalid.note,null);assert(!invalid.stale);assert(!invalid.tokens.some(id=>id.startsWith('ps-history-summary-note-')));
  assert.equal(await host.locator('[data-ps-history-cursor-line]').count(),0);assert.equal(await range.isVisible(),false);
  assert.deepEqual(await calls(),identityCalls);
  await page.evaluate(()=>{panel.hass={...panel.ha,states:{...panel.ha.states,'sensor.bath_power':exactPower}};});
  assert.equal(await powerReading.textContent(),latest[1]+' W');assert.equal(await powerReading.isVisible(),true);
  assert.equal(await plot('sensor.bath_power').locator('svg').count(),0);assert.deepEqual(await calls(),identityCalls);
  await page.evaluate(()=>panel.openView('zones',{anchor:'binary_sensor.bath',room:null}));
  for(const id of ['sensor.bath_power','sensor.bath_co2']){await plot(id).scrollIntoViewIfNeeded();await plot(id).locator('svg').waitFor();}
  await ready();assert.equal(await range.isVisible(),false);
  const renewed=await summaryDescription(plot('sensor.bath_power'));assert(renewed.linked&&renewed.hidden);
  await activate();const revocationCalls=await calls();await page.evaluate(()=>{const sample=panel.ha.states['sensor.bath_power'];panel.hass={...panel.ha,states:{...panel.ha.states,'sensor.bath_power':{...sample,attributes:{...sample.attributes,unit_of_measurement:'wrong'}}}};});
  assert.equal(await range.isVisible(),false);assert.equal(await host.locator('[data-ps-history-cursor-line]').count(),0);assert.equal(await plot('sensor.bath_power').locator('[data-ps-history-end-point]').count(),0);
  const revoked=await summaryDescription(plot('sensor.bath_power'));assert.equal(revoked.note,null);assert(!revoked.stale);assert(!revoked.tokens.some(id=>id.startsWith('ps-history-summary-note-')));
  assert.deepEqual(await calls(),revocationCalls);assert.equal(await toggle.isDisabled(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);assert.equal(page.context().pages().length,1);
  const finalCalls=await calls();assert(finalCalls.every(req=>req.type==='history/history_during_period'||req.type==='pilotsuite_single_action/workspace'||req.type.endsWith('/zone_activity')||req.type.endsWith('/zone_buttons')||req.type.endsWith('/end_status')));
  console.log(`${packaged?'App packaged':'Native'} ${width}: one zone cursor, dense original point and zero, binary excluded, filter/collapse scoped, subroom/Back reset, generic-only and unit invalidation; no duplicate/read on comparison`);await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
