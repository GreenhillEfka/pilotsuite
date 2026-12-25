'use strict';
// Synthetic Native/App presentation only; no HA connection or scheduler.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const transport=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const shared=transport.slice(transport.indexOf(' function createSharedRegistryWatch('),transport.indexOf(' async function nativeSocket('));
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:720}});
  await page.route('http://schedule-window.test/**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='schedule-window.test',r=>r.abort());await page.goto('http://schedule-window.test/');
  await page.addScriptTag({path:path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js')});
  await page.addScriptTag({content:shared+'\nwindow.makeScheduleHub=createSharedRegistryWatch;'});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';const anchor='binary_sensor.demo',entity='schedule.demo',owner='a'.repeat(32),id='b'.repeat(32);
   const registry={[anchor]:{entity_id:anchor,id:owner,labels:['habitus_zone','demo']},[entity]:{entity_id:entity,id,labels:['demo']}};
   const connection=Object.assign(new EventTarget(),{connected:true}),user={id:'fixture',is_admin:true};
   const instant=n=>new Date(n).toISOString().replace('Z','+00:00');
   let current=true,outer=true,watchMode='ready',mini=null,activePhysical=null;
   window.physicalStarts=0;window.physicalStops=0;
   const hub=window.makeScheduleHub(invalidate=>{
    let resolve;const held=new Promise(ok=>{resolve=ok;});
    window.physicalStarts++;const ticket={invalidate,resolve,stopped:false};activePhysical=ticket;
    return {ready:watchMode==='held'||watchMode==='timeout'?held:Promise.resolve(watchMode!=='denied'),stop(){
      if(ticket.stopped)throw Error('double physical stop');ticket.stopped=true;window.physicalStops++;
      if(activePhysical===ticket)activePhysical=null;
    }};
   },()=>connection.connected);
   const watch=invalidate=>{
    let stopped=false;const own=hub.join(()=>{if(!stopped)invalidate();});
    const stop=()=>{if(stopped)return;stopped=true;own.stop();};
    const live=()=>{if(stopped)return false;if(!outer){stop();return false;}return own.current();};
    return {ready:own.ready.then(ok=>ok&&outer&&!stopped),current:live,stop};
   };
   const registryEvent=()=>activePhysical?.invalidate('entity_registry_updated',{entity_id:entity});
   const baseline=()=>{el.withdrawScheduleWindows();el.withdrawSensorReportTimes();el.withdrawDepartureScope();el.withdrawSensorHealth();mini?.stop();mini=null;outer=true;watchMode='ready';current=true;connection.connected=true;};
   window.calls=[];el.call=(...args)=>{calls.push(args);throw Error('no reads or actions');};
   el.ha={user,states:{},connection,...(app?{panelContract:{mode:'native',legacy:false},watchNativeBrainScope:watch,watchDepartureScope:watch}:{entities:registry})};
   if(app&&Object.hasOwn(el.ha,'entities'))throw Error('fabricated App registry');el.offline=false;el.anchor=anchor;
   el.draw('Fixture Zone','');const {context,evidence}=el.workspaceZoneContext(anchor,{zone:'Fixture Zone'},null,{defer:true});
   el.shadowRoot.append(context);
   window.mount=async(overrides={},deadline=10000,hold=null,membership=null)=>{
    baseline();if(hold==='watch-denied')watchMode='denied';if(hold==='watch-held-revoke')watchMode='held';if(hold==='watch-timeout')watchMode='timeout';
    const now=Date.now(),boundary=instant(now+deadline);
    el.ha.states={[entity]:{entity_id:entity,state:'on',attributes:{next_event:boundary}}};
    const row={entity,registry_id:id,tag:'demo',name:'Zeitplan Büro',state:'on',next_state:'off',next_change:instant(now+60000),
      valid_until:boundary,stock_boundary:boundary,...overrides};
    const scope={entities:app?undefined:registry,current:()=>current};
    scope.schedule=el.captureWorkspaceScheduleScope(anchor,scope);
    el.pendingScheduleWindows=scope.schedule;
    if(app&&hold==='watch-held-revoke'){const old=activePhysical;registryEvent();old.resolve(true);}
    if(scope.schedule?.ready)await scope.schedule.ready;
    if(app&&hold==='share'){
      const starts=window.physicalStarts;mini=hub.join(()=>{});if(!await mini.ready||window.physicalStarts!==starts)throw Error('duplicate physical registry set');
      const sample='sensor.fixture_report',stamp='2026-12-24T05:10:01.123456+00:00',row={entity:sample,unit:'°C',state:'21.5'};
      el.ha.states[sample]={entity_id:sample,state:row.state,attributes:{unit_of_measurement:row.unit},last_changed:stamp,last_updated:stamp,last_reported:stamp};
      scope.appReport=el.captureAppWorkspaceStateScope(anchor,el.seq,scope,'report');
      if(!await scope.appReport.ready||window.physicalStarts!==starts)throw Error('duplicate report physical registry set');
      const reports=el.mountWorkspaceReportTimes(anchor,{visual_id:'registry:'+owner,sensors:{items:[row],truncated:false},label_membership:{items:[{entity:sample,relation:'assignment',label_ids:['demo']}],truncated:false},
        sensor_report_times:{schema:'pilotsuite/zone-sensor-report-times/1',basis:'ha_state_machine_timestamps_only',anchor,owner_registry_id:owner,evaluated_at:stamp,coverage:'complete_authorized_roster',truncated:false,items:[{entity:sample,registry_id:'c'.repeat(32),state_status:'reported',time_status:'observed',last_changed:stamp,last_updated:stamp,last_reported:stamp}]}},el.seq,scope,()=>{});
      const card=document.createElement('div');context.append(card);reports.append(card,row);reports.finish();
      if(!card.querySelector('[data-ps-sensor-report-times]'))throw Error('actual shared report card absent');
      const leaf='switch.fixture_leave',scene='scene.fixture_leave';
      for(const id of [anchor,leaf,scene])el.ha.states[id]={entity_id:id,state:'off',attributes:{},last_changed:stamp,last_updated:stamp,last_reported:stamp};
      scope.departure=el.captureAppWorkspaceStateScope(anchor,el.seq,scope,'departure');
      if(!await scope.departure.ready||window.physicalStarts!==starts)throw Error('duplicate departure physical registry set');
      const departure=el.departureWorkspaceContext(anchor,{departure_review_supported:true,visual_id:'registry:'+owner,scenes:[{entity:scene}],members:[{entity:leaf,name:'Fixture leaf'}],label_membership:{truncated:false,items:[{entity:leaf,relation:'assignment',label_ids:['demo']},{entity:scene,relation:'assignment',label_ids:['demo']}]}},undefined,scope.current,scope.departure);
      if(!departure?.current())throw Error('shared departure context absent');
      scope.health=el.captureAppWorkspaceStateScope(anchor,el.seq,scope,'health');
      if(!await scope.health.ready||window.physicalStarts!==starts)throw Error('duplicate health physical registry set');
      const health=el.mountZoneSensorHealth(anchor,{items:[row],truncated:false},el.seq,context,evidence,{scope:scope.health,data:{visual_id:'registry:'+owner,label_membership:{truncated:false,items:[{entity:sample,relation:'assignment',label_ids:['demo']}]}}});
      if(!health?.textContent.includes('1 gemeldet'))throw Error('shared health receipt absent');
    }
    if(hold==='state')el.ha.states[entity]={...el.ha.states[entity]};
    if(hold==='registry'){if(app)registryEvent();else registry[entity]={...registry[entity]};}
    if(hold==='absent')delete el.ha.states[entity].attributes.next_event;
    if(hold==='assumed')el.ha.states[entity].attributes.assumed_state=null;
    const result=el.mountWorkspaceScheduleWindows(anchor,{visual_id:'registry:'+owner,
      label_membership:membership??{items:[{entity,relation:'assignment',label_ids:['demo']}],truncated:false},schedule_windows:{
      schema:'pilotsuite/zone-schedule-windows/1',anchor,owner_registry_id:owner,evaluated_at:instant(now),items:[row]}},
      el.seq,scope,context,evidence);
    if(scope.schedule?.kind==='app'&&!scope.schedule.taken())scope.schedule.dispose();
    el.pendingScheduleWindows=null;return !!result;
   };
   window.mountEmpty=async(mode='valid')=>{
    baseline();const now=Date.now(),attrs=mode==='absent'?{}:{next_event:null};
    if(mode==='assumed')attrs.assumed_state=null;
    el.ha.states={[entity]:{entity_id:entity,state:'off',attributes:attrs}};
    const scope={entities:app?undefined:registry,current:()=>current};scope.schedule=el.captureWorkspaceScheduleScope(anchor,scope);
    if(scope.schedule?.ready)await scope.schedule.ready;
    const result=el.mountWorkspaceScheduleWindows(anchor,{visual_id:'registry:'+owner,label_membership:{items:[{entity,relation:'assignment',label_ids:['demo']}],truncated:false},schedule_windows:{
      schema:'pilotsuite/zone-schedule-windows/1',anchor,owner_registry_id:owner,evaluated_at:instant(now),items:[
        {entity,registry_id:id,tag:'demo',name:'Zeitplan Büro',state:'off',next_state:null,next_change:null,stock_boundary:null,valid_until:instant(now+10000)}]}},
      el.seq,scope,context,evidence);
    if(scope.schedule?.kind==='app'&&!scope.schedule.taken())scope.schedule.dispose();return !!result;
   };
   window.withdraw=()=>{current=false;el.syncScheduleWindows?.();};
   window.change=()=>{el.ha.states={...el.ha.states,[entity]:{...el.ha.states[entity],state:'off'}};el.syncScheduleWindows?.();};
   window.replace=()=>{if(app)registryEvent();else{registry[entity].id='c'.repeat(32);el.syncScheduleWindows?.();registry[entity].id=id;}};
   window.disconnect=()=>connection.dispatchEvent(new Event('disconnected'));
   window.outerStop=()=>{outer=false;el.syncScheduleWindows?.();outer=true;el.syncScheduleWindows?.();};
   window.utility=()=>{el.withdrawScheduleWindows();el.syncScheduleWindows?.();};
   window.stopMini=()=>{mini?.stop();mini=null;};
   window.beginFull=mode=>{
    baseline();el.disposeZoneBrainReads?.();el.disposeZoneBrainReads=null;
    watchMode=mode;const boundary=instant(Date.now()+60000),next=instant(Date.now()+120000);
    el.ha.states={[anchor]:{entity_id:anchor,state:'on',attributes:{}},[entity]:{entity_id:entity,state:'on',attributes:{next_event:boundary}}};
    // Keep actual showWorkspace/draw/linked shared owner/capture/mount. Stub
    // unrelated device, history, Brain and automation renderers only.
    for(const name of ['mountNativeMiniBrain','mountWorkspaceRuns','mountWorkspaceJumps','mountNativeZoneActivity',
      'mountWorkspaceHabitusPreview','mountManualLightObservation','mountWorkspaceSensorComparison','mountWorkspaceSharedServices',
      'mountWorkspaceCameraCards','mountWorkspaceLocationNav','queueWorkspaceLabelRefresh'])el[name]=()=>{};
    el.beginHabitusPreviewScope=()=>null;el.mountZoneDashboardButtons=()=>Promise.resolve();
    window.calls=[];window.fullReply=null;
    el.call=(op,args)=>{
      calls.push([op,args]);
      if(op==='end_status'&&args.anchor===anchor&&Object.keys(args).length===1)return Promise.resolve({available:false});
      if(op!=='workspace'||args.anchor!==anchor||Object.keys(args).length!==1)throw Error('unexpected ordinary read');
      const now=Date.now(),payload={zone:'Fixture Zone',presence:'on',visual_id:'registry:'+owner,members:[],readings:[],sensors:{items:[],truncated:false},
        label_membership:{items:[{entity,relation:'assignment',label_ids:['demo']}],truncated:false},
        schedule_windows:{schema:'pilotsuite/zone-schedule-windows/1',anchor,owner_registry_id:owner,evaluated_at:instant(now),items:[
          {entity,registry_id:id,tag:'demo',name:'Zeitplan Büro',state:'on',next_state:'off',next_change:next,valid_until:boundary,stock_boundary:boundary}]}};
      return new Promise(resolve=>{window.fullReply=()=>resolve(payload);});
    };
    window.fullPromise=el.showWorkspace();
   };
   window.fullReady=()=>activePhysical?.resolve(true);
   window.fullInvalidate=()=>registryEvent();
   window.fullClean=()=>{el.withdrawScheduleWindows();el.disposeZoneBrainReads?.();el.disposeZoneBrainReads=null;};
   return window.mount();
  },app);
  const win=host.locator('[data-ps-zone-schedule-windows]');
  await win.getByText(/Zeitplan Büro · Ein · Nächster geplanter Wechsel: Aus/).waitFor();
  assert.ok(await win.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1));
  assert.equal(await win.getByRole('button').count(),0);
  await page.evaluate(()=>withdraw());assert.equal(await win.count(),0);
  await page.evaluate(()=>mount());await page.evaluate(()=>change());assert.equal(await win.count(),0);
  await page.evaluate(()=>mount());await page.evaluate(()=>replace());assert.equal(await win.count(),0);
  await page.evaluate(()=>mount());await page.evaluate(()=>disconnect());assert.equal(await win.count(),0);
  await page.evaluate(()=>mount({next_state:'on'}));assert.equal(await win.count(),0);
  await page.evaluate(()=>mount({entity:'schedule.foreign'}));assert.equal(await win.count(),0);
  for(const held of ['state','registry','absent','assumed']){await page.evaluate(held=>mount({},10000,held),held);assert.equal(await win.count(),0);}
  await page.evaluate(()=>mountEmpty());await win.getByText(/kein Zeitfenster eingerichtet/).waitFor();await page.evaluate(()=>withdraw());
  for(const mode of ['absent','assumed']){await page.evaluate(mode=>mountEmpty(mode),mode);assert.equal(await win.count(),0);}
  if(app){
    for(const mode of ['watch-denied','watch-held-revoke','watch-timeout']){
      await page.evaluate(mode=>mount({},10000,mode),mode);assert.equal(await win.count(),0);
    }
    for(const membership of [{items:[],truncated:false},{items:[{entity:'schedule.demo',relation:'shared_assignment',label_ids:['demo']}],truncated:false},
      {items:[{entity:'schedule.demo',relation:'assignment',label_ids:['other']}],truncated:false},{items:[{entity:'schedule.demo',relation:'assignment',label_ids:['demo']}],truncated:true}]){
      await page.evaluate(m=>mount({},10000,null,m),membership);assert.equal(await win.count(),0);
    }
    await page.evaluate(()=>mount({},10000,'share'));await win.waitFor({state:'visible'});
    const before=await page.evaluate(()=>({starts:physicalStarts,stops:physicalStops}));
    await page.evaluate(()=>utility());assert.equal(await win.count(),0);
    assert.deepEqual(await page.evaluate(()=>({starts:physicalStarts,stops:physicalStops})),before,'Mini still owns same physical set');
    await page.evaluate(()=>stopMini());assert.equal(await page.evaluate(()=>physicalStops),before.stops,'Meldeuhr still owns same physical set');
    await host.locator('[data-ps-sensor-report-times]').waitFor();await host.evaluate(el=>el.withdrawSensorReportTimes());assert.equal(await page.evaluate(()=>physicalStops),before.stops,'Departure still owns same physical set');
    await host.evaluate(el=>el.withdrawDepartureScope());assert.equal(await page.evaluate(()=>physicalStops),before.stops,'Health still owns same physical set');
    await host.locator('[data-ps-zone-sensor-health]').getByText(/1 gemeldet/).waitFor();await host.evaluate(el=>el.withdrawSensorHealth());assert.equal(await page.evaluate(()=>physicalStops),before.stops+1);
    await page.evaluate(()=>mount());await win.waitFor({state:'visible'});await page.evaluate(()=>outerStop());assert.equal(await win.count(),0);
    assert.equal(await page.evaluate(()=>physicalStarts),await page.evaluate(()=>physicalStops));
  }
  await page.evaluate(()=>mount({},2450));await win.waitFor({state:'visible'});
  await win.waitFor({state:'detached',timeout:1500});
  assert.deepEqual(await page.evaluate(()=>calls),[]);
  if(app){
    const starts=await page.evaluate(()=>physicalStarts);
    await page.evaluate(()=>beginFull('held'));
    assert.equal(await page.evaluate(()=>calls.length),0,'ordinary read must wait for actual watch readiness');
    await page.evaluate(()=>fullReady());
    await page.waitForFunction(()=>typeof fullReply==='function');
    assert.deepEqual(await page.evaluate(()=>calls),[['workspace',{anchor:'binary_sensor.demo'}]]);
    await page.evaluate(async()=>{fullReply();await fullPromise;});await win.waitFor({state:'visible'});
    assert.equal(await page.evaluate(()=>physicalStarts),starts+1,'whole showWorkspace schedule+Mini one physical set');
    assert.deepEqual(await page.evaluate(()=>calls),[['workspace',{anchor:'binary_sensor.demo'}],['end_status',{anchor:'binary_sensor.demo'}]]);
    await page.evaluate(()=>fullClean());assert.equal(await win.count(),0);
    await page.evaluate(()=>beginFull('held'));assert.equal(await page.evaluate(()=>calls.length),0);
    await page.evaluate(()=>fullReady());await page.waitForFunction(()=>typeof fullReply==='function');
    await page.evaluate(async()=>{fullInvalidate();fullReply();await fullPromise;});
    assert.equal(await win.count(),0);assert.deepEqual(await page.evaluate(()=>calls),[["workspace",{anchor:"binary_sensor.demo"}],["end_status",{anchor:"binary_sensor.demo"}]]);
    await page.evaluate(()=>fullClean());
    await page.evaluate(()=>beginFull('denied'));await page.waitForFunction(()=>typeof fullReply==='function');
    await page.evaluate(async()=>{fullReply();await fullPromise;});
    assert.equal(await win.count(),0);assert.deepEqual(await page.evaluate(()=>calls),[["workspace",{anchor:"binary_sensor.demo"}],["end_status",{anchor:"binary_sensor.demo"}]]);
    await page.evaluate(()=>fullClean());
  }
  console.log(width+': '+(app?'packaged App':'native')+' scoped schedule read-only preview; deadline/state/registry/disconnect withdraw, invalid/foreign/held same-value State+registry replacement denied, explicit empty/null only; real-shaped App missing registry, watch-before-read and logical ready/denied/held/timeout/refcount/view teardown; zero added Schedule reads/actions, ordinary workspace/end_status unchanged');
  await page.close();
 }
}finally{await browser.close();}})().catch(err=>{console.error(err);process.exitCode=1;});
