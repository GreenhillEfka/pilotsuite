'use strict';
// Actual native and packaged App renderer, synthetic scoped workspace only.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280,1920]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'},origin='https://sensor-report-times.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/pilotsuite-zone');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('body > ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.office',bath='binary_sensor.bath',owner='a'.repeat(32);
   const rows=[{entity:'sensor.temp',name:'Temperatur Referenz',unit:'°C',state:'21.5',kind:'temperature',value:21.5},
    {entity:'sensor.humidity',name:'Feuchte Sensor',unit:'%',state:'48',kind:'humidity',value:48},
    {entity:'sensor.lux',name:'Helligkeit',unit:'lx',state:'150',kind:'illuminance',value:150}, {entity:'sensor.coverage',name:'Abdeckung',unit:'%',state:'60',kind:'coverage',value:60}];
   const registry=Object.fromEntries([[anchor,{entity_id:anchor,id:owner,labels:['habitus_zone','zone']}],...rows.map((row,i)=>[row.entity,{entity_id:row.entity,id:String(i+1).repeat(32),labels:['zone']}])]);
   const stamp=(n)=>'2026-12-24T05:10:0'+n+'.123456+00:00',stateStamp=(n)=>app?stamp(n):'2026-12-24T05:10:0'+n+'.123Z';
   const states=Object.fromEntries(rows.map(row=>[row.entity,{entity_id:row.entity,state:row.state,attributes:{unit_of_measurement:row.unit,device_class:row.kind},last_changed:stateStamp(1),last_updated:stateStamp(2),...(app?{last_reported:stateStamp(3)}:{})}]));
   states[anchor]={entity_id:anchor,state:'on',attributes:{}};states['light.layout_light']={entity_id:'light.layout_light',state:'off',attributes:{supported_color_modes:['onoff']}};states[bath]={entity_id:bath,state:'unknown',attributes:{}};
   window.baseStates=states;window.baseRegistry=registry;window.anchor=anchor;window.fixtureCalls=[];window.reportMode='good';window.holdWorkspace=false;window.releaseWorkspace=null;
   const items=rows.map((row,i)=>({entity:row.entity,registry_id:registry[row.entity].id,state_status:'reported',
    time_status:'observed',last_changed:stamp(1),last_updated:stamp(2),last_reported:stamp(3)}));
   const connection=Object.assign(new EventTarget(),{connected:true});window.panel=el;
   window.metricWatchers=new Set();window.metricWatchMode='ready';
   const watch=invalidate=>{const ticket={invalidate,live:true};metricWatchers.add(ticket);return {ready:Promise.resolve(metricWatchMode==='ready'),current:()=>ticket.live&&metricWatchers.has(ticket),stop:()=>{ticket.live=false;metricWatchers.delete(ticket);}};};
   window.invalidateMetric=()=>{for(const t of [...metricWatchers])t.invalidate();};
   window.updateMetricHass=changes=>{if(app){Object.assign(el.ha,changes);el.hass=el.ha;}else el.hass={...el.ha,...changes};};
   el.hass={connection,user:{id:'fixture',is_admin:app},...(app?{watchNativeBrainScope:watch}:{entities:registry}),states,panels:{'pilotsuite-zone':{title:'PilotSuite',url_path:'pilotsuite-zone'}},...(app?{panelContract:{legacy:false,mode:'native'}}:{}),
    callWS:async req=>{
     fixtureCalls.push({type:req.type,anchor:req.anchor,keys:Object.keys(req)});
     if(req.type.endsWith('/workspace')){
      if(!req.anchor)return {zones:[{anchor,name:'Arbeitsbereich',state:'unknown'},{anchor:bath,name:'Badbereich',state:'unknown'}]};
      if(req.include_history_sources)return {history_sources:req.anchor===anchor?rows:[],subrooms:[]};
      if(req.anchor!==anchor)return {zone:'Badbereich',presence:'unknown',readings:[],members:[],sensors:{items:[],truncated:false},subrooms:[]};
      const mode=reportMode,report={schema:'pilotsuite/zone-sensor-report-times/1',basis:'ha_state_machine_timestamps_only',anchor,owner_registry_id:owner,evaluated_at:stamp(4),
       coverage:'complete_authorized_roster',truncated:false,items:items.map(x=>({...x}))};
      if(mode==='foreign')report.items[0].entity='sensor.foreign';
      if(mode==='duplicate')report.items[1].registry_id=report.items[0].registry_id;
      if(mode==='owner')report.owner_registry_id='b'.repeat(32);
      if(mode==='wrong-id')report.items[0].registry_id='f'.repeat(32);
      if(mode==='date')report.items[0].last_updated='2026-02-31T05:10:02.123456+00:00';
      if(mode==='future')report.items[0].last_reported=stamp(5);
      if(mode==='status')report.items[0].time_status='partial';
      if(mode==='ordering')report.items[0].last_changed=stamp(3);
      if(mode==='extra')report.items[0].score=1;
      if(mode==='partial-roster'){report.coverage='partial_authorized_roster';report.items.pop();}
      if(mode==='truncated'){report.coverage='partial_authorized_roster';report.truncated=true;report.items=[];}
      const data={zone:'Arbeitsbereich',visual_id:'registry:'+owner,presence:'on',readings_origin:'existing_zone_summary',
        readings:rows,sensors:{items:rows,truncated:false},
        label_membership:{truncated:false,items:rows.map(row=>({entity:row.entity,relation:'assignment',label_ids:['zone']}))},members:[{entity:'light.layout_light',name:'Leuchte'}],subrooms:[],scenes:[],
        ...(mode==='old'?{}:{sensor_report_times:report})};
      if(holdWorkspace)return new Promise(resolve=>window.releaseWorkspace=()=>resolve(data));
      return data;
     }
     if(req.type.endsWith('/inspect'))return {entity:'light.layout_light',name:'Leuchte',zone:'Arbeitsbereich',value:'off',revision:'fixture',reported:'fixture-time',aggregate:false,context:'fixture-off',action:'turn_on'};
     if(req.type==='history/history_during_period'){
      const at=Date.parse(req.start_time)/1000+60;
      return Object.fromEntries(req.entity_ids.map(id=>{const row=rows.find(x=>x.entity===id);if(!row)throw Error('wrong history ID');return [id,[{s:row.state,lu:at,a:{unit_of_measurement:row.unit}},{s:String(row.value+1),lu:at+10,a:{unit_of_measurement:row.unit}}]];}));
     }
     return {};
    }};
   history.replaceState({psNativeHostZone:{view:'zones',anchor,room:null,actor:'fixture'}},'');
   el.openView('zones',{anchor});
  },packaged);

  const grid=host.locator('.metric-grid').first();
  await grid.locator('[data-ps-sensor-report-times]').nth(3).waitFor();
  await grid.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>{const g=panel.shadowRoot.querySelector('.metric-grid');return g&&[...g.querySelectorAll('.ps-inline-history-plot')].every(x=>!x.textContent.includes('Verlauf beim Anzeigen')&&!x.textContent.includes('Verlauf wird geladen'));});
  await grid.locator('.ps-inline-history-plot svg').nth(3).waitFor();
  const result=await grid.evaluate(g=>{const cards=[...g.children];window.originalMetricCards=cards;window.originalCharts=[...g.querySelectorAll('.ps-inline-history-plot svg')];return {custom:[...g.querySelectorAll('*')].filter(n=>n.localName.includes('-')).map(n=>n.localName),original:cards.map(c=>c.dataset.psMetricKind)};});
  assert.equal(result.custom.length,0);assert.deepEqual(result.original,['illuminance','temperature','humidity','coverage']);
  const pin=kind=>grid.locator('[data-ps-metric-pin='+kind+']');
  const order=()=>grid.evaluate(g=>[...g.children].map(c=>c.dataset.psMetricKind));
  await host.getByText('Messwertreihenfolge für diese Ansicht. Nicht gespeichert.').waitFor();
  const live=host.getByRole('group',{name:'Leuchte',exact:true});await live.waitFor();
  await live.getByRole('button',{name:'Einschalten',exact:true}).waitFor();
  await host.evaluate(el=>{window.originalDevice=Array.from(el.shadowRoot.querySelectorAll('ps-zone-action')).find(c=>c.embedded?.entity==='light.layout_light');if(!originalDevice)throw Error('missing real device control');});
  const baseline=await page.evaluate(()=>fixtureCalls.slice());
  await pin('illuminance').focus();await page.keyboard.press('Space');
  assert.deepEqual(await order(),['illuminance','temperature','humidity','coverage']);
  assert.equal(await pin('illuminance').evaluate(b=>b===panel.shadowRoot.activeElement),true);
  await pin('coverage').focus();await page.keyboard.press('Space');
  assert.deepEqual(await order(),['illuminance','coverage','temperature','humidity']);
  assert.equal(await pin('coverage').evaluate(b=>b===panel.shadowRoot.activeElement),true);
  await grid.getByRole('button',{name:'Ausleuchtungsgrad · Ist nach oben'}).focus();await page.keyboard.press('Space');
  assert.deepEqual(await order(),['coverage','illuminance','temperature','humidity']);
  assert.equal(await grid.getByRole('button',{name:'Ausleuchtungsgrad · Ist nach oben'}).evaluate(b=>b===panel.shadowRoot.activeElement),true);
  await grid.getByRole('button',{name:'Ausleuchtungsgrad · Ist nach unten'}).focus();await page.keyboard.press('Space');
  assert.deepEqual(await order(),['illuminance','coverage','temperature','humidity']);
  await page.keyboard.press('Tab');assert.equal(await grid.evaluate(g=>g.contains(panel.shadowRoot.activeElement)&&panel.shadowRoot.activeElement.closest('[data-ps-metric-kind]')?.dataset.psMetricKind),'temperature');
  await host.getByRole('button',{name:'Messwertansicht zurücksetzen'}).click();assert.deepEqual(await order(),result.original);
  assert.equal(await grid.evaluate(g=>originalMetricCards.every((c,i)=>g.children[i]===c)&&originalCharts.every((c,i)=>[...g.querySelectorAll('.ps-inline-history-plot svg')][i]===c)),true);
  await pin('humidity').click();
  await host.evaluate(()=>{updateMetricHass({states:{...baseStates,'sensor.humidity':{...baseStates['sensor.humidity'],state:'unknown'}}});});
  assert.equal(await grid.locator('[data-ps-metric-pin]').count(),0);
  assert.deepEqual(await order(),result.original);
  assert.deepEqual(await page.evaluate(()=>fixtureCalls.slice()),baseline);
  assert.equal(await host.evaluate(el=>originalDevice.isConnected&&Array.from(el.shadowRoot.querySelectorAll('ps-zone-action')).includes(originalDevice)),true);
  assert.equal(await page.evaluate(()=>fixtureCalls.some(x=>x.type==='call_service'||x.type.endsWith('/confirm'))),false);
  const reopen=async()=>{await host.evaluate((el,app)=>{updateMetricHass({user:{id:'fixture',is_admin:app},...(app?{}:{entities:baseRegistry}),states:baseStates});el.openView('zones',{anchor});},packaged);await grid.locator('[data-ps-sensor-report-times]').nth(3).waitFor();await pin('humidity').waitFor();await pin('humidity').click();};
  await reopen();await host.evaluate((el,app)=>{el.workspaceLabelInteracted=true;if(app)invalidateMetric();else updateMetricHass({entities:{...baseRegistry,'sensor.humidity':{...baseRegistry['sensor.humidity'],id:'f'.repeat(32)}}});},packaged);assert.equal(await grid.locator('[data-ps-metric-pin]').count(),0);
  await reopen();await host.evaluate((el,app)=>updateMetricHass({user:{id:'fixture',is_admin:!app}}),packaged);assert.equal(await grid.locator('[data-ps-metric-pin]').count(),0);
  await reopen();await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});assert.equal(await grid.locator('[data-ps-metric-pin]').count(),0);
  await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});assert.equal(await grid.locator('[data-ps-metric-pin]').count(),0);
  await reopen();await host.evaluate(el=>el.openView('zones',{anchor:'binary_sensor.bath'}));await host.getByRole('heading',{name:'Badbereich',exact:true}).waitFor();assert.equal(await host.locator('[data-ps-metric-pin]').count(),0);
  // Actual App without registry uses current trusted watch. Denied watch
  // or Native missing registry leaves ordinary cards, no report/pin control.
  await host.evaluate((el,app)=>{if(app){metricWatchMode='denied';}else{const absent={...el.ha};delete absent.entities;el.hass=absent;}el.openView('zones',{anchor});},packaged);
  await host.getByRole('heading',{name:'Arbeitsbereich',exact:true}).waitFor();assert.equal(await grid.locator('[data-ps-sensor-report-times]').count(),0);assert.equal(await grid.locator('[data-ps-metric-pin]').count(),0);
  console.log(`${packaged?'App actual-shaped no registry':'Native'} ${width}: plain original 4 cards, explicit session pins and reset, keyboard focus/tab order retained, unknown receipt withdraws, actual chart SVG and light control identities retained, no extra WS calls (${baseline.length})`);
  await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
