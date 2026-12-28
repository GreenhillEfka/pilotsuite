'use strict';
// Actual native and packaged App renderer, synthetic scoped workspace only.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'},origin='https://sensor-report-times.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/pilotsuite-zone');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.office',bath='binary_sensor.bath',owner='a'.repeat(32);
   const rows=[{entity:'sensor.temp',name:'Temperatur Referenz',unit:'°C',state:'21.5',kind:'temperature',value:21.5},
    {entity:'sensor.humidity',name:'Feuchte Sensor',unit:'%',state:'48',kind:'humidity',value:48},
    {entity:'binary_sensor.window',name:'Fenster',unit:'',state:'unknown'}];
   const registry=Object.fromEntries([[anchor,{entity_id:anchor,id:owner,area_id:'office_area',labels:['habitus_zone','zone']}],...rows.map((row,i)=>[row.entity,{entity_id:row.entity,id:String(i+1).repeat(32),labels:['zone']}])]);
   const areas={office_area:{area_id:'office_area',labels:['zone']}};
   const stamp=(n)=>'2026-12-24T05:10:0'+n+'.123456+00:00',stateStamp=(n)=>app?stamp(n):'2026-12-24T05:10:0'+n+'.123Z';
   const states=Object.fromEntries(rows.map(row=>[row.entity,{entity_id:row.entity,state:row.state,attributes:{unit_of_measurement:row.unit,device_class:row.kind},last_changed:stateStamp(1),last_updated:stateStamp(2),...(app?{last_reported:stateStamp(3)}:{})}]));
   states[anchor]={entity_id:anchor,state:'unknown',attributes:{}};states[bath]={entity_id:bath,state:'unknown',attributes:{}};
   window.baseStates=states;window.baseRegistry=registry;window.anchor=anchor;window.fixtureCalls=[];window.reportMode='good';window.holdWorkspace=false;window.releaseWorkspace=null;
   const items=rows.map((row,i)=>({entity:row.entity,registry_id:registry[row.entity].id,state_status:i===2?'unknown':'reported',
    time_status:i===0?'observed':i===1?'partial':'unknown',last_changed:i===2?null:stamp(1),last_updated:i===2?null:stamp(2),last_reported:i===0?stamp(3):null}));
   const connection=Object.assign(new EventTarget(),{connected:true});window.panel=el;
   window.reportWatchers=new Set();window.reportWatchMode='ready';window.reportWatchHeld=[];
   const watch=invalidate=>{const ticket={invalidate,live:true};reportWatchers.add(ticket);return {ready:reportWatchMode==='held'?new Promise(r=>reportWatchHeld.push(r)):Promise.resolve(reportWatchMode==='ready'),current:()=>ticket.live&&reportWatchers.has(ticket),stop:()=>{ticket.live=false;reportWatchers.delete(ticket);}};};
   window.invalidateReports=()=>{for(const t of [...reportWatchers])t.invalidate();};
   window.updateReportHass=(changes)=>{if(app){Object.assign(el.ha,changes);el.hass=el.ha;}else el.hass={...el.ha,...changes};};
   el.hass={connection,user:{id:'fixture',is_admin:app},...(app?{watchNativeBrainScope:watch}:{entities:registry,areas}),states,panels:{'pilotsuite-zone':{title:'PilotSuite',url_path:'pilotsuite-zone'}},...(app?{panelContract:{legacy:false,mode:'native'}}:{}),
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
      if(mode==='retag')report.items[0].registry_id=owner;
      if(mode==='wrong-id')report.items[0].registry_id='f'.repeat(32);
      if(mode==='date')report.items[0].last_updated='2026-02-31T05:10:02.123456+00:00';
      if(mode==='future')report.items[0].last_reported=stamp(5);
      if(mode==='status')report.items[0].time_status='partial';
      if(mode==='ordering')report.items[0].last_changed=stamp(3);
      if(mode==='extra')report.items[0].score=1;
      if(mode==='partial-roster'){report.coverage='partial_authorized_roster';report.items.pop();}
      if(mode==='truncated'){report.coverage='partial_authorized_roster';report.truncated=true;report.items=[];}
      if(mode==='repeat')report.items[0].last_reported=stamp(4);
      const data={zone:'Arbeitsbereich',visual_id:'registry:'+owner,presence:'unknown',readings_origin:'existing_zone_summary',
        readings:[mode==='aggregate'?{...rows[0],value:22}:rows[0]],sensors:{items:rows,truncated:false},
        label_membership:{truncated:false,items:rows.map(row=>({entity:row.entity,relation:'assignment',label_ids:['zone']}))},members:[],subrooms:[],scenes:[],
        ...(mode==='old'?{}:{sensor_report_times:report})};
      if(holdWorkspace)return new Promise(resolve=>window.releaseWorkspace=()=>resolve(data));
      return data;
     }
     if(req.type==='history/history_during_period')return Object.fromEntries(req.entity_ids.map(id=>[id,[]]));
     return {};
    }};
   history.replaceState({psNativeHostZone:{view:'zones',anchor,room:null,actor:'fixture'}},'');
   el.openView('zones',{anchor});
  },packaged);
  const report=host.locator('[data-ps-sensor-report-times]'),temp=host.locator('[data-ps-metric-kind=temperature] [data-ps-sensor-report-times]'),gallery=host.locator('.ps-workspace-sensors [data-ps-sensor-report-times]');
  const requests=()=>page.evaluate(()=>fixtureCalls.filter(x=>x.type.endsWith('/workspace')&&x.keys.length===2&&x.anchor===anchor));
  const open=async(mode='good')=>{await host.evaluate((el,mode)=>{window.reportMode=mode;el.openView('zones',{anchor});},mode);await host.getByRole('heading',{name:'Arbeitsbereich',exact:true}).waitFor();};
  await temp.waitFor();assert.equal(await report.count(),3);assert.equal(await gallery.count(),2);
  assert.equal((await requests()).length,1);assert.deepEqual((await requests())[0].keys.sort(),['anchor','type']);
  const before=await requests();await temp.locator('summary').click();
  await temp.getByText('HA-Meldestand beim Abruf',{exact:true}).waitFor();
  assert.equal(await temp.locator('time').count(),4);assert.deepEqual(await temp.locator('time').evaluateAll(nodes=>nodes.map(x=>x.getAttribute('datetime'))),
    ['2026-12-24T05:10:04.123456+00:00','2026-12-24T05:10:03.123456+00:00','2026-12-24T05:10:02.123456+00:00','2026-12-24T05:10:01.123456+00:00']);
  await temp.getByText(/kein Nachweis einer physischen Messung/).waitFor();
  await gallery.nth(0).locator('summary').click();await gallery.nth(0).getByText(/Teilweise belegt/).waitFor();assert.equal(await gallery.nth(0).locator('time').count(),3);
  await gallery.nth(1).locator('summary').click();await gallery.nth(1).getByText(/Nicht bestätigt/).first().waitFor();assert.equal(await gallery.nth(1).locator('time').count(),1);
  assert.deepEqual(await requests(),before);
  for(const node of await report.all())assert(await node.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1));
  assert.equal(await report.evaluateAll(nodes=>nodes.some(node=>node.outerHTML.includes('a'.repeat(32))||node.outerHTML.includes('1'.repeat(32)))),false);
  // One changed state only withdraws that exact snapshot, never resurrects on restore.
  await host.evaluate(el=>{updateReportHass({states:{...baseStates,'sensor.temp':{...baseStates['sensor.temp'],state:'22'}}});});
  await temp.waitFor({state:'detached'});assert.equal(await gallery.count(),2);
  await host.evaluate(el=>{updateReportHass({states:baseStates});});assert.equal(await temp.count(),0);assert.deepEqual(await requests(),before);
  // Current registry replacement withdraws immediately and cannot recover old scope.
  await host.evaluate((el,app)=>{el.workspaceLabelInteracted=true;if(app)invalidateReports();else updateReportHass({entities:{...baseRegistry,'sensor.temp':{...baseRegistry['sensor.temp'],id:'f'.repeat(32)}}});},packaged);
  await report.first().waitFor({state:'detached'});assert.equal(await report.count(),0);
  await host.evaluate((el,app)=>{if(!app)updateReportHass({entities:baseRegistry});},packaged);assert.equal(await report.count(),0);
  for(const invalid of ['old','foreign','duplicate','owner',...(packaged?['retag']:['wrong-id']),'date','future','status','ordering','extra','truncated']){
   await open(invalid);assert.equal(await report.count(),0,invalid);
  }
  await open('partial-roster');await temp.waitFor();assert.equal(await report.count(),2);
  await open('aggregate');assert.equal(await temp.count(),0);assert.equal(await gallery.count(),2);
  await open();await temp.waitFor();const beforeHidden=await requests();
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  await report.first().waitFor({state:'detached'});await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await report.count(),0);assert.deepEqual(await requests(),beforeHidden);
  // A different actor/connection or zone clears prior evidence.
  await open();await temp.waitFor();await host.evaluate((el,app)=>{updateReportHass({user:{id:'fixture',is_admin:!app}});},packaged);
  await report.first().waitFor({state:'detached'});await host.evaluate((el,app)=>{updateReportHass({user:{id:'fixture',is_admin:app}});},packaged);
  assert.equal(await report.count(),0);await open();await temp.waitFor();
  await host.evaluate(el=>el.openView('zones',{anchor:'binary_sensor.bath'}));await host.getByRole('heading',{name:'Badbereich',exact:true}).waitFor();assert.equal(await report.count(),0);
  // A late response cannot capture a replacement registry into old evidence.
  await host.evaluate(el=>{holdWorkspace=true;el.openView('zones',{anchor});});await page.waitForFunction(()=>typeof releaseWorkspace==='function');
  await host.evaluate((el,app)=>{if(app)invalidateReports();else{updateReportHass({entities:{...baseRegistry}});updateReportHass({entities:baseRegistry});}holdWorkspace=false;releaseWorkspace();releaseWorkspace=null;},packaged);
  await host.getByRole('heading',{name:'Arbeitsbereich',exact:true}).waitFor();assert.equal(await report.count(),0);
  // Actual App without registry map uses the shared watch; denied watch only withholds clocks.
  if(packaged){
   await open();await temp.waitFor();assert.equal(await page.evaluate(()=>!!panel.ha.entities),false);
   // Optional exposed App registry must corroborate, never override the
   // authenticated scope or contradict exact owner/member identity.
   for(const kind of ['entity-id','entity-tag','owner-id','hidden','disabled']){
    const count=(await requests()).length;
    await host.evaluate((el,kind)=>{const rows={...baseRegistry};const id=kind==='owner-id'?anchor:'sensor.temp';rows[id]={...rows[id]};
      if(kind.endsWith('-id'))rows[id].id='f'.repeat(32);if(kind==='entity-tag')rows[id].labels=['foreign'];
      if(kind==='hidden')rows[id].hidden_by='user';if(kind==='disabled')rows[id].disabled_by='user';
      updateReportHass({entities:rows});},kind);
    assert.equal((await requests()).length,count);await open();assert.equal(await report.count(),0,kind);assert.equal((await requests()).length,count+1);
   }
   await host.evaluate(el=>{delete el.ha.entities;el.hass=el.ha;});await open();await temp.waitFor();
   // Held ordinary response may not attach a prior report to a same-value replacement State.
   await host.evaluate(el=>{holdWorkspace=true;el.openView('zones',{anchor});});await page.waitForFunction(()=>typeof releaseWorkspace==='function');
   await host.evaluate(()=>{updateReportHass({states:{...baseStates,'sensor.temp':{...baseStates['sensor.temp']}}});updateReportHass({states:baseStates});holdWorkspace=false;releaseWorkspace();releaseWorkspace=null;});
   await host.getByRole('heading',{name:'Arbeitsbereich',exact:true}).waitFor();assert.equal(await report.count(),0);
   await open();await temp.waitFor();
   const prior=await requests();await page.evaluate(()=>invalidateReports());await report.first().waitFor({state:'detached'});assert.deepEqual(await requests(),prior);
   await open('repeat');await temp.waitFor();await temp.locator('summary').click();assert.equal(await temp.locator('time').nth(1).getAttribute('datetime'),'2026-12-24T05:10:04.123456+00:00');
   await page.evaluate(()=>{reportWatchMode='denied';});await open();assert.equal(await report.count(),0);assert.equal(await page.evaluate(()=>reportWatchers.size),0);
   await page.evaluate(()=>{reportWatchMode='held';});await open();assert.equal(await report.count(),0);assert.equal(await page.evaluate(()=>!!panel.pendingAppReportTimes||!!panel.disposeSensorReportTimes),false);
   await host.evaluate(el=>{el.withdrawSensorReportTimes();el.disposeZoneBrainReads?.();});
   assert.equal(await page.evaluate(()=>reportWatchers.size),0);
  }else{await host.evaluate(el=>{const absent={...el.ha};delete absent.entities;el.hass=absent;});await open();assert.equal(await report.count(),0);}
  assert.equal(await page.evaluate(()=>fixtureCalls.some(x=>x.type==='call_service'||x.type.includes('sensor_report_times'))),false);
  console.log(`${packaged?'App':'Native'} ${width}: exact server snapshot only, concrete reference/gallery, partial/unknown, malformed/foreign/old hidden, state/registry/actor/hidden/zone and late response withdrawal, no new read/service`);await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
