'use strict';
// Actual native and generated shared component, synthetic scoped inputs only.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:720}});
  await page.route('http://sensor-health.test/**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='sensor-health.test',r=>r.abort());await page.goto('http://sensor-health.test/');
  await page.addScriptTag({path:path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js')});
  const host=page.locator('ps-zone-action');await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';const anchor='binary_sensor.demo';
   const ids=['known','unavailable','unknown','missing','restored','assumed','wrong'];
   const rows=ids.map(name=>({entity:'sensor.'+name,name,state:name==='known'?'0':'unknown',unit:'W'}));
   const sample=(name,state,extra={})=>({entity_id:'sensor.'+name,state,attributes:{unit_of_measurement:'W',...extra}});
   const states={
    'sensor.known':sample('known','0'),'sensor.unavailable':sample('unavailable','unavailable'),
    'sensor.unknown':sample('unknown','unknown'),'sensor.restored':sample('restored','12',{restored:true}),
    'sensor.assumed':sample('assumed','17',{assumed_state:true}),'sensor.wrong':sample('foreign','40'),
    'sensor.foreign':sample('foreign','99')
   };
   const connection=Object.assign(new EventTarget(),{connected:true});
   const user={id:'fixture',is_admin:true};
   const watches=new Set();window.healthWatchMode='ready';window.invalidateHealth=()=>{for(const t of [...watches])t.invalidate();};
   const watch=invalidate=>{const t={invalidate,live:true};watches.add(t);return {ready:healthWatchMode==='held'?new Promise(resolve=>window.releaseHealthWatch=resolve):Promise.resolve(healthWatchMode==='ready'),current:()=>t.live,stop(){t.live=false;watches.delete(t);}};};
   const nativeRegistry=Object.fromEntries([[anchor,{entity_id:anchor,area_id:'fixture_area',labels:['habitus_zone','zone']}],...rows.map(row=>[row.entity,{entity_id:row.entity,labels:['zone']}])]);
   el.ha={user,states,connection,...(app?{panelContract:{mode:'native',legacy:false},watchNativeBrainScope:watch}:{entities:nativeRegistry,areas:{fixture_area:{area_id:'fixture_area',labels:['zone']}}})};el.offline=false;el.anchor=anchor;
   window.calls=[];window.routes=[];
   el.call=(...args)=>{calls.push(args);throw Error('no extra read');};
   el.showNativeBrain=(...args)=>routes.push(args);
   el.draw('Fixture Zone','');
   const {context,evidence}=el.workspaceZoneContext(anchor,{zone:'Fixture Zone'},null,{defer:true});
   el.shadowRoot.append(context);
   const data={visual_id:'registry:'+'a'.repeat(32),label_membership:{truncated:false,items:rows.map(r=>({entity:r.entity,relation:'assignment',label_ids:['zone']}))}};
   const nativeHealth=(zone,seq)=>{
    const authority=el.workspaceHistoryAuthority(seq),entities=el.ha.entities,registry=el.nativeZoneMenuRegistry??0;let withdrawn=false;
    const current=()=>{if(!authority.current()||el.ha.entities!==entities||(el.nativeZoneMenuRegistry??0)!==registry)withdrawn=true;return !withdrawn;};
    return el.captureNativeWorkspaceHealthScope(zone,seq,{entities,current});
   };
   window.mount=async(roster={items:rows,truncated:false},payload=data,held=false)=>{
     const scope=app?el.captureAppWorkspaceStateScope(anchor,el.seq,{current:()=>true},'health'):nativeHealth(anchor,el.seq);
     if(scope?.ready)await scope.ready;if(held)await new Promise(resolve=>window.releaseHealthResponse=resolve);const result=el.mountZoneSensorHealth(anchor,roster,el.seq,context,evidence,{scope,data:payload});
     if(scope&&!scope.taken())scope.dispose();return result;
   };
   window.assertNoBad=async()=>{
    const prior=el.ha.panelContract;el.ha.panelContract={legacy:true};if(await mount()!==null)throw Error('legacy roster');
    el.ha.panelContract=prior;
    if(await mount({items:rows,truncated:true})!==null||await mount({items:[rows[0],rows[0]],truncated:false})!==null||
       await mount({items:[{...rows[0],entity:'light.no'}],truncated:false})!==null||await mount({items:[],truncated:false})!==null)throw Error('bad roster');
    if(app&&await mount({items:rows,truncated:false},{...data,label_membership:{...data.label_membership,truncated:true}})!==null)throw Error('incomplete membership');
   };
   window.startHealth=async()=>{await assertNoBad();window.health=await mount();};
   const link=el.workspaceHistoryButton(anchor,null,rows[1]);context.append(link);
   window.readOnly=()=>{el.ha.user={id:'reader',is_admin:false};el.historyScopeGeneration=(el.historyScopeGeneration??0)+1;el.mountedHealthScope?.sync();el.syncWorkspacePresence();};
   window.refresh=async()=>{el.withdrawSensorHealth();health?.remove();window.health=await mount();};
   window.setCurrent=()=>{el.ha.states={...states,'sensor.unavailable':sample('unavailable','0')};el.syncWorkspacePresence();};
   window.invalidate=()=>{if(app)invalidateHealth();else el.nativeZoneMenuRegistry=(el.nativeZoneMenuRegistry??0)+1;el.syncWorkspacePresence();};
   window.admin=()=>{el.ha.user={id:'fixture',is_admin:true};};
   window.healthAbsent=()=>!Object.hasOwn(el.ha,'entities');
   window.heldHealth=async()=>{el.withdrawSensorHealth();health?.remove();window.releaseHealthResponse=null;window.health=await mount({items:rows,truncated:false},data,true);};
   window.sharedHealth=async()=>{el.withdrawSensorHealth();health?.remove();const payload={...data,label_membership:{...data.label_membership,items:data.label_membership.items.map((row,i)=>i===0?{...row,relation:'shared_assignment'}:row)}};window.health=await mount({items:rows,truncated:false},payload);};
   window.liveMissing=()=>{const next={...el.ha.states};delete next['sensor.known'];el.ha.states=next;el.syncWorkspacePresence();};
   window.twoZoneHealth=async()=>{
     // Model two deliberate ordinary workspace responses with the same shared
     // State object. Only membership in A is revoked; B remains assigned.
     const a='binary_sensor.demo_a',b='binary_sensor.demo_b',shared='sensor.known',ordinary='sensor.unavailable';
     el.ha.states={...el.ha.states,[ordinary]:sample('unavailable','unknown')};
     const sharedState=el.ha.states[shared],ordinaryState=el.ha.states[ordinary];
     const currentStates=el.ha.states;let aShared=true;
     if(!app){el.ha.areas={a:{area_id:'a',labels:['zone_a']},b:{area_id:'b',labels:['zone_b']}};el.ha.entities={...nativeRegistry,[a]:{entity_id:a,area_id:'a',labels:['habitus_zone','zone_a']},[b]:{entity_id:b,area_id:'b',labels:['habitus_zone','zone_b']},
       [shared]:{entity_id:shared,labels:['zone_a','zone_b']},[ordinary]:{entity_id:ordinary,labels:['zone_a']}};}
     const reads=[];let active=null,activeContext=null;
     const open=async(zone,held=false)=>{
       el.withdrawSensorHealth();active?.remove();activeContext?.remove();
       el.anchor=zone;el.seq++;const seq=el.seq;
       const {context,evidence}=el.workspaceZoneContext(zone,{zone},null,{defer:true});
       el.shadowRoot.append(context);activeContext=context;
       const scope=app?el.captureAppWorkspaceStateScope(zone,seq,{current:()=>el.anchor===zone&&el.seq===seq},'health'):nativeHealth(zone,seq);
       if(!scope||app&&await scope.ready!==true)throw Error('health witness not ready');
       reads.push(zone);const ids=zone===a?(aShared?[shared,ordinary]:[ordinary]):[shared];
       const payload={visual_id:'registry:'+(zone===a?'a':'b').repeat(32),label_membership:{truncated:false,items:ids.map(entity=>({entity,relation:entity===shared&&aShared?'shared_assignment':'assignment',label_ids:[zone===a?'zone_a':'zone_b']}))}};
       const roster={truncated:false,items:ids.map(entity=>({entity,state:currentStates[entity].state,unit:'W',name:entity}))};
       if(held)await new Promise(resolve=>window.releaseTwoZoneResponse=resolve);
       const result=el.mountZoneSensorHealth(zone,roster,seq,context,evidence,{scope,data:payload});
       if(!scope.taken())scope.dispose();active=result;return result;
     };
     window.twoZoneReads=reads;
     const first=await open(a);if(!first?.textContent.includes('1 gemeldet · 0 nicht verfügbar · 1 unbekannt (2 zugeordnete Sensoren).'))throw Error('initial A missing member');
     window.releaseTwoZoneResponse=null;const pending=open(a,true);
     // Wait for the stale A response to be captured, then publish the existing
     // shared registry invalidation without replacing either State object.
     while(!window.releaseTwoZoneResponse)await new Promise(resolve=>setTimeout(resolve,0));
     aShared=false;
     if(app)invalidateHealth();else{el.ha.entities={...el.ha.entities,[shared]:{entity_id:shared,labels:['zone_b']}};el.pendingHealthScope?.sync();}
     window.releaseTwoZoneResponse();
     if(await pending!==null)throw Error('stale A roster revived');
     if(reads.length!==2)throw Error('unexpected automatic read after A removal');
     if(el.ha.states!==currentStates||el.ha.states[shared]!==sharedState||el.ha.states[ordinary]!==ordinaryState)throw Error('state identity changed');
     const fresh=await open(a);if(!fresh?.textContent.includes('0 gemeldet · 0 nicht verfügbar · 1 unbekannt (1 zugeordnete Sensoren).'))throw Error('fresh A roster wrong');
     const retained=await open(b);if(!retained?.textContent.includes('1 gemeldet · 0 nicht verfügbar · 0 unbekannt (1 zugeordnete Sensoren).')||el.ha.states[shared]!==sharedState)throw Error('B lost shared State');
     if(JSON.stringify(reads)!==JSON.stringify([a,a,a,b]))throw Error('unexpected deliberate read count');
     return {reads,sameSharedState:el.ha.states[shared]===sharedState,retainedB:retained.textContent};
   };
   window.contradiction=async kind=>{
     const display=Object.fromEntries([[anchor,{entity_id:anchor,id:'a'.repeat(32),labels:['habitus_zone','zone']}],...rows.map((r,i)=>[r.entity,{entity_id:r.entity,id:String(i+1).repeat(32),labels:['zone']}])]);
     const payload={...data,sensor_report_times:{schema:'pilotsuite/zone-sensor-report-times/1',anchor,owner_registry_id:'a'.repeat(32),items:rows.map((r,i)=>({entity:r.entity,registry_id:String(i+1).repeat(32)}))}};
     if(kind==='owner')display[anchor].id='f'.repeat(32);if(kind==='label')display[rows[0].entity].labels=['foreign'];if(kind==='identity')display[rows[0].entity].id='f'.repeat(32);
     if(kind==='hidden')display[rows[0].entity].hidden_by='user';if(kind==='contradictory-id')display[rows[0].entity].registry_id='f'.repeat(32);el.ha.entities=display;
     const result=await mount({items:rows,truncated:false},payload);delete el.ha.entities;return !!result;
   };
  },app);
  await page.evaluate(()=>startHealth());
  const health=host.locator('[data-ps-zone-sensor-health]');
  await health.getByText('1 gemeldet · 1 nicht verfügbar · 5 unbekannt (7 zugeordnete Sensoren).',{exact:true}).waitFor();
  await health.getByText(/Keine|keine Geräte- oder Automationsdiagnose/).waitFor();
  await health.getByText(/Wenn dieser Sensor ausfällt/).waitFor();
  assert.ok(await health.evaluate(el=>el.getBoundingClientRect().right<=innerWidth&&el.scrollWidth<=el.clientWidth+1));
  assert.deepEqual(await page.evaluate(()=>calls),[]);
  const link=host.getByRole('button',{name:'Verlauf: unavailable',exact:true});assert.match(await link.getAttribute('aria-description'),/Regelverwendung/);
  await link.click();
  assert.deepEqual(await page.evaluate(()=>routes),[['binary_sensor.demo',null,{entity:'sensor.unavailable',unit:'W',room:null}]]);
  await page.evaluate(()=>setCurrent());
  await health.getByText('2 gemeldet · 0 nicht verfügbar · 5 unbekannt (7 zugeordnete Sensoren).',{exact:true}).waitFor();
  const before=await health.boundingBox();
  await page.evaluate(()=>readOnly());await health.getByText('Sensorstatus nicht mehr aktuell.',{exact:true}).waitFor();
  assert.equal(await health.locator('span').allTextContents().then(x=>x.join('')),'');
  assert.equal((await health.boundingBox()).height,before.height);
  await page.evaluate(()=>setCurrent());await health.getByText('Sensorstatus nicht mehr aktuell.',{exact:true}).waitFor();
  if(app){await page.evaluate(()=>refresh());assert.equal(await health.count(),0);await page.evaluate(()=>admin());await page.evaluate(()=>refresh());assert(await page.evaluate(()=>healthAbsent()));}
  else{await page.evaluate(()=>refresh());}
  await health.getByText('2 gemeldet · 0 nicht verfügbar · 5 unbekannt (7 zugeordnete Sensoren).',{exact:true}).waitFor();
  assert.equal(await health.getByText(/Wenn dieser Sensor ausfällt/).count(),app?1:0);
  await page.evaluate(()=>invalidate());await health.getByText('Sensorstatus nicht mehr aktuell.',{exact:true}).waitFor();
  assert.equal(await health.locator('span').allTextContents().then(x=>x.join('')),'');
  assert.deepEqual(await page.evaluate(()=>calls),[]);
  if(app){
    // Same-state restoration alone after an actual logical event never revives.
    await page.evaluate(()=>setCurrent());await health.getByText('Sensorstatus nicht mehr aktuell.',{exact:true}).waitFor();
    await page.evaluate(()=>refresh());await health.getByText('2 gemeldet · 0 nicht verfügbar · 5 unbekannt (7 zugeordnete Sensoren).',{exact:true}).waitFor();
    await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
    await health.getByText('Sensorstatus nicht mehr aktuell.',{exact:true}).waitFor();
    await page.evaluate(()=>{healthWatchMode='held';window.pendingHealth=refresh();});await page.waitForFunction(()=>typeof releaseHealthWatch==='function');
    await page.evaluate(async()=>{invalidateHealth();releaseHealthWatch(true);await pendingHealth;});assert.equal(await health.count(),0);
    await page.evaluate(()=>{healthWatchMode='ready';});await page.evaluate(()=>refresh());await health.getByText('2 gemeldet · 0 nicht verfügbar · 5 unbekannt (7 zugeordnete Sensoren).',{exact:true}).waitFor();
    await page.evaluate(()=>{healthWatchMode='denied';});await page.evaluate(()=>refresh());assert.equal(await health.count(),0);
    await page.evaluate(()=>{healthWatchMode='ready';window.pendingHealth=heldHealth();});await page.waitForFunction(()=>typeof releaseHealthResponse==='function');
    await page.evaluate(async()=>{invalidateHealth();releaseHealthResponse();await pendingHealth;});assert.equal(await health.count(),0);
    // State replacement/absence while the ordinary response is held is
    // a live health observation, not an identity failure.
    await page.evaluate(()=>{window.pendingHealth=heldHealth();});await page.waitForFunction(()=>typeof releaseHealthResponse==='function');
    await page.evaluate(async()=>{liveMissing();releaseHealthResponse();await pendingHealth;});await health.getByText('1 gemeldet · 0 nicht verfügbar · 6 unbekannt (7 zugeordnete Sensoren).',{exact:true}).waitFor();
    await page.evaluate(()=>setCurrent());await health.getByText('2 gemeldet · 0 nicht verfügbar · 5 unbekannt (7 zugeordnete Sensoren).',{exact:true}).waitFor();
    await page.evaluate(()=>sharedHealth());await health.getByText('2 gemeldet · 0 nicht verfügbar · 5 unbekannt (7 zugeordnete Sensoren).',{exact:true}).waitFor();
    await page.evaluate(()=>invalidateHealth());
    for(const kind of ['owner','label','identity','hidden','contradictory-id'])assert.equal(await page.evaluate(kind=>contradiction(kind),kind),false,kind);
  }
  const twoZone=await page.evaluate(()=>twoZoneHealth());
  assert.deepEqual(twoZone.reads,['binary_sensor.demo_a','binary_sensor.demo_a','binary_sensor.demo_a','binary_sensor.demo_b']);
  assert.equal(twoZone.sameSharedState,true);assert.match(twoZone.retainedB,/1 gemeldet · 0 nicht verfügbar · 0 unbekannt/);
  assert.deepEqual(await page.evaluate(()=>calls),[]);
  console.log(width+': '+(app?'packaged App':'native')+' scoped sensor-status counts, unknown distinct, permission/registry invalidation, existing exact detail route, zero reads/actions');await page.close();
 }
}finally{await browser.close();}})().catch(err=>{console.error(err);process.exitCode=1;});
