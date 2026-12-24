'use strict';
// Actual full panel and actual Mini renderer with synthetic authorized projection.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'},origin='https://passive-timer.fixture';
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action><main></main>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const anchor='binary_sensor.office';window.ops=[];window.dense=false;
   const report=[{entity:'timer.idle_fixture',name:'Inaktiver Timer',state:'idle'},{entity:'timer.active_fixture',name:'Aktiver Timer',state:'active'},{entity:'timer.paused_fixture',name:'Pausierter Timer',state:'paused'}];
   const dense=Array.from({length:32},(_,i)=>({entity:'timer.dense_'+i,name:'Timer '+i,state:'idle'}));
   window.report=report;window.denseReport=dense;window.anchor=anchor;
   const rows=[...report,...dense],states=Object.fromEntries(rows.map(row=>[row.entity,{entity_id:row.entity,state:row.state,attributes:{}}]));
   states['sensor.foreign']={entity_id:'sensor.foreign',state:'999',attributes:{}};window.states=states;
   window.scope=()=>({schema:'pilotsuite/passive-original-timers/1',anchor,items:window.dense?dense:report,truncated:window.dense});
   const connection=Object.assign(new EventTarget(),{connected:true});window.connection=connection;
   el.hass={connection,user:{id:'fixture',is_admin:true},entities:{},states,callWS:async req=>{
    ops.push(req);
    if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Arbeitsbereich',presence:'off',members:[],sensors:{items:[],truncated:false},device_scope:{devices:[],passive_original_timers:scope()}}:{zones:[{anchor,name:'Arbeitsbereich',state:'off'}]};
    if(req.type.endsWith('/brain_topology'))return {rules:[]};
    throw Error('unexpected '+req.type);
   }};el.openView('brain',{anchor});
  });
  const panel=host.locator('.brain-panel'),section=panel.locator('[data-brain-passive-timers]'),row=id=>section.locator(`[data-brain-passive-timer="${id}"] .brain-inventory-value`);
  await section.getByRole('heading',{name:'Original-Timer im bestätigten Umfang · 3'}).waitFor();
  assert.equal(await row('timer.idle_fixture').textContent(),'Inaktiv');assert.equal(await row('timer.active_fixture').textContent(),'Aktiv');assert.equal(await row('timer.paused_fixture').textContent(),'Pausiert');
  assert.equal(await section.getByRole('button').count(),0);
  assert.equal(await panel.locator('[data-brain-inventory-entity^="timer."],.brain-region[data-brain-key^="timer."],.brain-running-path,.brain-readback-pulse').count(),0);
  const initial=await page.evaluate(()=>ops.length);
  await host.evaluate(el=>{el.hass={...el.ha,states:{...states,'timer.active_fixture':{entity_id:'timer.active_fixture',state:'idle',attributes:{}}}};});
  await row('timer.active_fixture').getByText('Nicht mehr bestätigt').waitFor();
  await host.evaluate(el=>{el.hass={...el.ha,states:{...states}};});
  assert.equal(await row('timer.active_fixture').textContent(),'Nicht mehr bestätigt');assert.equal(await page.evaluate(()=>ops.length),initial);
  await host.evaluate(el=>{el.hass={...el.ha,user:{id:'fixture',is_admin:false}};});
  await section.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>ops.length),initial);
  await host.evaluate(el=>{window.dense=true;el.hass={...el.ha,user:{id:'fixture',is_admin:true},states:{...states}};el.openView('brain',{anchor});});
  await section.getByRole('heading',{name:'Original-Timer im bestätigten Umfang · 32'}).waitFor();
  await section.getByText('Begrenzte Anzeige: erste 32 bestätigte Timer',{exact:false}).waitFor();
  assert.equal(await section.locator('[data-brain-passive-timer]').count(),32);
  const bounds=await section.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+.5&&[...el.querySelectorAll('li')].every(row=>row.scrollWidth<=row.clientWidth+1);});assert(bounds);
  await host.evaluate(el=>{el.hass={...el.ha,entities:{refreshed:{}}};});
  await section.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>ops.filter(row=>!['workspace','brain_topology'].includes(row.type.split('/').pop())).length),0);
  console.log(`${packaged?'App':'Native'} ${width} full: exact idle/active/paused snapshot, no generic graph/control, stream/role/registry withdrawal, 32 cap, no new query`);
  // Direct production Mini renderer; in full Zone host, its authority also
  // withdraws through the existing Mini mounted-view current() guard.
  await page.evaluate(async()=>{
    const {mountNativeBrain}=await import('/brain-v7.js');window.miniCurrent=true;
    const mini=mountNativeBrain(document.querySelector('main'),[{anchor,name:'Fixture'}],{embedded:true,onSelect:()=>{},onDrill:()=>{},
      memberName:id=>id,passiveTimerScopeCurrent:id=>id===anchor&&miniCurrent});
    window.mini=mini;
    mini.showZone(anchor,[],[],false,false,[],{devices:[],passive_original_timers:{schema:'pilotsuite/passive-original-timers/1',anchor,items:report,truncated:false}});
    mini.updateSensors(states);
  });
  const miniSection=page.locator('main [data-brain-passive-timers]');
  await miniSection.getByRole('heading',{name:'Original-Timer im bestätigten Umfang · 3'}).waitFor();
  assert.equal(await miniSection.locator('[data-brain-passive-timer="timer.paused_fixture"] .brain-inventory-value').textContent(),'Pausiert');
  await page.evaluate(()=>{mini.updateSensors({...states,'timer.paused_fixture':{entity_id:'timer.paused_fixture',state:'paused',attributes:{restored:true}}});});
  assert.equal(await miniSection.locator('[data-brain-passive-timer="timer.paused_fixture"] .brain-inventory-value').textContent(),'Nicht mehr bestätigt');
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  await miniSection.waitFor({state:'detached'});
  await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));mini.updateSensors(states);});
  assert.equal(await miniSection.count(),0);assert.equal(await page.evaluate(()=>ops.filter(row=>!['workspace','brain_topology'].includes(row.type.split('/').pop())).length),0);
  console.log(`${packaged?'App':'Native'} ${width} Mini: passive snapshot, restored-state and hidden withdrawal, no revival or commands`);await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
