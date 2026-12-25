'use strict';
// Actual packaged App or canonical native renderer; synthetic authorized WS and watch adapter only.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
// Exercise the exact packaged facade watch/result/event/stop seam with
// synthetic websocket frames, not a second production transport or stock Core.
const ws=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const callCode=ws.slice(ws.indexOf('  function call(message,registryHook=null){'),ws.indexOf('  function watchHabitusRegistry(invalidate){'));
const watchCode=ws.slice(ws.indexOf('  function watchHabitusRegistry(invalidate){'),ws.indexOf('  try{\n   await complete;'));
const facadeCode=ws.slice(ws.indexOf('    watchHistoricalPin:({anchor,rule,nonce}={},invalidate)=>'),ws.indexOf('    watchStockBrainScope:invalidate=>'));
const resultCode=ws.split('\n').find(line=>line.includes("m.type==='result'&&pending.has(m.id)"));
const eventCode=ws.slice(ws.indexOf("   if(m.type==='event'&&registryHooks.has(m.id))"),ws.indexOf("   if(m.type==='event'&&m.id===subscribeId)"));
assert.ok(callCode.includes('function call(')&&watchCode.includes('function watchRegistryTypes(')&&facadeCode.includes('watchHistoricalPinScope')&&resultCode&&eventCode.includes('m.event?.data'));
async function verifyAppWire(){
 const harness=new Function(`const registryHooks=new Map(),pending=new Map(),sent=[];let serial=0,subscribeId=null;
 const conn={connected:true},socket={send:value=>sent.push(JSON.parse(value))},nativeBootstrapTypes=new Set();
 const nativeBootstrapTimeout=12000,nativeRequestTimeout=45000,user={is_admin:true},panelContract={mode:'native',legacy:false};
 const document={hidden:false};let appUtility=false;const facade={${facadeCode}},nativeFacade=facade;
 ${callCode}${watchCode}
 function receive(m){${resultCode}${eventCode}}
 return {watch:facade.watchHistoricalPin,sceneWatch:facade.watchSceneAftercheck,sent,pending,registryHooks,receive,conn,user,panelContract,document,setUtility:value=>appUtility=value};`)();
 const h=harness;let notices=[];const scope={anchor:'binary_sensor.office',rule:'automation.historical',nonce:'a'.repeat(32)};
 const watch=h.watch(scope,(...args)=>notices.push(args));assert.equal(h.sent.length,1);
 const id=h.sent[0].id;assert.deepEqual(h.sent[0],{type:'pilotsuite_single_action/historical_pin_watch',...scope,id});
 let ready=false;watch.ready.then(value=>{ready=value;});await Promise.resolve();assert.equal(ready,false);
 h.receive({type:'result',id,success:true});assert.equal(await watch.ready,true);
 h.receive({type:'event',id,event:{invalidated:true}});assert.deepEqual(notices,[[]]);
 watch.stop();const unsub=h.sent[1];assert.equal(unsub.type,'unsubscribe_events');assert.equal(unsub.subscription,id);
 h.receive({type:'result',id:unsub.id,success:true});h.receive({type:'event',id,event:{data:{private:'discard'}}});assert.deepEqual(notices,[[]]);
 const held=h.watch(scope,()=>notices.push('late')),heldId=h.sent[2].id;held.stop();h.receive({type:'event',id:heldId,event:{data:{}}});
 h.receive({type:'result',id:heldId,success:true});assert.equal(await held.ready,false);
 const late=h.sent[3];assert.equal(late.type,'unsubscribe_events');assert.equal(late.subscription,heldId);h.receive({type:'result',id:late.id,success:true});
 assert.equal(h.registryHooks.size,0);assert.equal(h.pending.size,0);assert.deepEqual(notices,[[]]);
 for(const actor of ['role','legacy','hidden','utility','disconnect']){
  h.user.is_admin=actor!=='role';h.panelContract.legacy=actor==='legacy';h.document.hidden=actor==='hidden';h.setUtility(actor==='utility');h.conn.connected=actor!=='disconnect';
  assert.equal(h.watch(scope,()=>{}),null);
 }
 assert.equal(h.sent.length,4);
 h.user.is_admin=true;h.panelContract.legacy=false;h.setUtility(false);h.conn.connected=true;h.document.hidden=false;
 const scene={anchor:scope.anchor,entity:'scene.fixture',revision:'a'.repeat(64),aftercheck_id:'b'.repeat(32)};
 const sw=h.sceneWatch(scene,(...args)=>notices.push(args));assert(sw);
 const sid=h.sent.at(-1).id;assert.deepEqual(h.sent.at(-1),{type:'pilotsuite_single_action/scene_aftercheck_watch',...scene,id:sid});
 h.receive({type:'result',id:sid,success:true});assert.equal(await sw.ready,true);
 h.receive({type:'event',id:sid,event:{invalidated:true}});assert.deepEqual(notices,[[],[]]);
 const stop=h.sent.at(-1);assert.equal(stop.subscription,sid);h.receive({type:'result',id:stop.id,success:true});
 const lateScene=h.sceneWatch(scene,()=>notices.push('bad'));const lateId=h.sent.at(-1).id;lateScene.stop();
 h.receive({type:'result',id:lateId,success:true});assert.equal(await lateScene.ready,false);
 const lateStop=h.sent.at(-1);assert.equal(lateStop.subscription,lateId);h.receive({type:'result',id:lateStop.id,success:true});
 for(const key of Object.keys(scene))assert.equal(h.sceneWatch({...scene,[key]:'bad'},()=>{}),null);
 assert.equal(h.sceneWatch({...scene,extra:'forbidden'},()=>{}),null);
 const malformed=h.sceneWatch(scene,(...args)=>notices.push(args)),malformedId=h.sent.at(-1).id;
 h.receive({type:'result',id:malformedId,success:true});assert.equal(await malformed.ready,true);
 // Malformed notice fails closed; no event content is passed to the renderer.
 h.receive({type:'event',id:malformedId,event:{data:{private:'discard'}}});
 const malformedStop=h.sent.at(-1);assert.equal(malformedStop.subscription,malformedId);
 h.receive({type:'result',id:malformedStop.id,success:true});
 assert.equal(h.registryHooks.size,0);assert.equal(h.pending.size,0);assert.deepEqual(notices,[[],[],[]]);
 console.log('App exact facade transport: typed independent historical/scene fixed watch IDs, no event payload, late ACK cleanup, unsupported authority denied');
}
(async()=>{
 await verifyAppWire();
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),root=path.resolve(__dirname,'..'),origin='http://historical-pin.fixture';
  const dir=path.join(root,app?'pilotsuite/pilotsuite/web/app-panel':'custom_components/pilotsuite_single_action');
  const files=app?{'brain-v7.js':'brain-v7.js','brain-scene-v5.js':'brain-scene-v5.js'}:{'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
  await page.route(origin+'/**',route=>{
   const leaf=new URL(route.request().url()).pathname.split('/').pop(),file=files[leaf];
   return file?route.fulfill({contentType:'text/javascript',path:path.join(dir,file)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.origin!==origin,route=>route.abort());
  await page.goto(origin+'/pilotsuite-zone');await page.clock.install();await page.addScriptTag({path:path.join(dir,app?'zone-v27.js':'zone.js')});
  const panel=page.locator('ps-zone-action');
  await panel.evaluate((el,app)=>{
   const anchor='binary_sensor.office',rule='automation.historical',input='binary_sensor.motion',target='light.fixture';
   const row={status:'confirmed_run',input,rule,action_path:'action/0',started:new Date().toISOString(),action_dispatch:'unconfirmed',effect:'unconfirmed',resolved_targets:[target]};
   const topology={entity:rule,name:'Historische Regel',sources:[{kind:'state',entity:input}],targets:[target],steps:[{path:'action/0',targets:[target]}]};
   const token='a'.repeat(64),registry=['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'];
   window.calls=[];window.hold=null;window.panel=el;window.watchEvents=[];window.hooks=new Map();window.pendingWatches=[];
   window.capable=true;window.opt='valid';window.watchMode='ready';
   const subscribe=(callback,type)=>{
    watchEvents.push('start:'+type);const key={callback,type};hooks.set(type,key);
    const remove=()=>{if(hooks.get(type)===key)hooks.delete(type);watchEvents.push('stop:'+type);};
    if(watchMode==='deny'&&type==='historical_pin_watch'){remove();return Promise.reject(Error('denied'));}
    if(watchMode==='held')return new Promise(resolve=>pendingWatches.push(()=>resolve(remove)));
    return Promise.resolve(remove);
   };
   const watchTypes=(types,callback)=>{
    let stopped=false;const removers=[];
    const ready=Promise.all(types.map(type=>subscribe(()=>{if(!stopped)callback(type);},type).then(remove=>{if(stopped)remove();else removers.push(remove);}))).then(()=>!stopped,()=>false);
    return {ready,stop(){stopped=true;removers.splice(0).forEach(remove=>remove());}};
   };
   const connection=Object.assign(new EventTarget(),{connected:true,subscribeEvents:subscribe,subscribeMessage:(callback,msg,options)=>{
    if(msg.type!=='pilotsuite_single_action/historical_pin_watch'||msg.anchor!==anchor||msg.rule!==rule||!(/^[a-f0-9]{32}$/.test(msg.nonce))||options.resubscribe!==false||options.preCheck()!==true)throw Error('wrong watch scope');
    window.lastWatchNonce=msg.nonce;return subscribe(callback,'historical_pin_watch');}});
   if(app)el.dataset.pilotAppShell='true';
   const hass={connection,user:{id:'fixture',is_admin:true},...(app?{panelContract:{legacy:false,mode:'native'},
      watchCameraRegistry:cb=>watchTypes(registry,cb),watchHistoricalPin:(msg,cb)=>{if(msg.anchor!==anchor||msg.rule!==rule||!(/^[a-f0-9]{32}$/.test(msg.nonce)))throw Error('wrong scope');window.lastWatchNonce=msg.nonce;return watchTypes(['historical_pin_watch'],cb);}}:{entities:{revision:1}}),
    states:{[input]:{entity_id:input,state:'off',attributes:{friendly_name:'Bewegung'}},[target]:{entity_id:target,state:'off',attributes:{friendly_name:'Tischlampe'}},
      [rule]:{entity_id:rule,state:'on',last_changed:row.started,last_updated:row.started,attributes:{id:'fixture-automation',friendly_name:'Historische Regel'}}},
    panels:{'pilotsuite-zone':{title:'PilotSuite',url_path:'pilotsuite-zone'}},callWS:async req=>{
      calls.push(req);const pin=req.historical_pin_rule===rule;if(pin&&req.historical_pin_nonce!==window.lastWatchNonce)throw Error('wrong nonce');
      if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Arbeitszimmer',presence:'off',members:[{entity:target,name:'Tischlampe'}],sensors:{items:[],truncated:false},device_scope:{devices:[]},rule_parameters:[]}: {zones:[{anchor,name:'Arbeitszimmer'}],...(capable?{historical_pin_supported:true}:{})};
      if(req.type.endsWith('/brain_topology'))return{rules:[{...topology,...(pin?{historical_pin_revision:opt==='mismatch'?'b'.repeat(64):token}:{}),...(pin&&opt==='changed-graph'?{name:'Andere Struktur'}:{})}]};
      if(req.type.endsWith('/brain_runs')){
       if(!pin)return {runs:[row],active_paths:[]};
       const proof={...row,historical_pin_revision:token,...(opt==='targets'?{resolved_targets:['light.other']}:{} )};
       const body={runs:opt==='duplicate'?[proof,{...proof,resolved_targets:['light.other']}]:[proof],active_paths:[]};
       if(opt==='held')return new Promise(resolve=>window.hold=()=>{window.hold=null;resolve(body);});
       return body;
      }
      throw Error(req.type);
    }};
   el.hass=hass;
   window.begin=()=>{window.hold=null;void el.showNativeBrain(anchor,row);};
   window.fire=type=>hooks.get(type==='unrelated_actor'?'unrelated_actor':'historical_pin_watch')?.callback({invalidated:true});
   window.role=admin=>el.hass={...el.ha,user:{id:'fixture',is_admin:admin}};
   window.hide=hidden=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});document.dispatchEvent(new Event('visibilitychange'));};
   window.releaseWatches=()=>pendingWatches.splice(0).forEach(ready=>ready());
   window.replaceRule=()=>el.hass={...el.ha,states:{...el.ha.states,[rule]:{...el.ha.states[rule],attributes:{...el.ha.states[rule].attributes}}}};
   window.link=connected=>{connection.connected=connected;connection.dispatchEvent(new Event(connected?'ready':'disconnected'));};
  },app);
  const status=panel.locator('.brain-historical-pin-status'),historical=panel.locator('.brain-historical-selection'),pin=()=>panel.getByRole('button',{name:'Spur festhalten',exact:true});
  const begin=async()=>{await page.evaluate(()=>window.begin());await historical.getByText(/Historischer Regelschritt: Bewegung/).waitFor();};
  const noLive=async()=>assert.equal(await panel.locator('.brain-verified-live').count(),0);
  const requests=()=>page.evaluate(()=>calls.filter(row=>row.historical_pin_rule).length);
  const noHooks=async()=>page.waitForFunction(()=>hooks.size===0);
  // Sharing the existing exact adapter hub adds only the fifth reload
  // event, and releasing a pin does not stop another registry consumer.
  assert.deepEqual(await page.evaluate(async()=>{
   const ticket={},adapter=window.panel.scopedCameraAdapter(()=>false,()=>ticket),other=adapter.watch(()=>{}),pin=adapter.watchHistoricalPin('binary_sensor.office','automation.historical','a'.repeat(32),()=>{});
   const ready=await Promise.all([other.ready,pin.ready]),before=hooks.size;pin.stop();const after=hooks.size;other.stop();return [ready,before,after,hooks.size];
  }),[[true,true],5,4,0]);
  await page.evaluate(()=>capable=false);await begin();assert.equal(await pin().count(),0);assert.equal(await requests(),0);
  await page.evaluate(()=>{capable=true;watchMode='held';});await begin();await pin().click();
  await page.waitForFunction(()=>pendingWatches.length===1);assert.equal(await requests(),0);
  await page.evaluate(()=>releaseWatches());await status.getByText(/Spur festgehalten · Laufbeginn/).waitFor();assert.equal(await requests(),2);await noLive();
  assert.equal(await page.evaluate(()=>hooks.size),1);
  await panel.getByRole('button',{name:'Spur lösen',exact:true}).click();await noHooks();await historical.getByText(/Historischer Regelschritt: Bewegung/).waitFor();
  await page.evaluate(()=>{watchMode='deny';});await pin().click();await status.getByText(/Festhalten nicht verfügbar/).waitFor();await noHooks();assert.equal(await requests(),2);
  await historical.getByText(/Historischer Regelschritt: Bewegung/).waitFor();
  await page.evaluate(()=>watchMode='held');await pin().click();await page.waitForFunction(()=>pendingWatches.length===1);
  await page.clock.fastForward(2501);await status.getByText(/Festhalten nicht verfügbar/).waitFor();assert.equal(await requests(),2);
  await page.evaluate(()=>releaseWatches());await noHooks();
  await historical.getByText(/Historischer Regelschritt: Bewegung/).waitFor();
  await page.evaluate(()=>watchMode='ready');
  for(const opt of ['mismatch','duplicate','targets','changed-graph']){
   await page.evaluate(opt=>window.opt=opt,opt);await pin().click();await status.getByText(/Laufbeleg passt nicht eindeutig/).waitFor();await noHooks();await noLive();
  }
  await page.evaluate(()=>opt='held');await pin().click();await page.waitForFunction(()=>typeof hold==='function');
  await page.evaluate(()=>fire('automation_reloaded'));await noHooks();
  await page.evaluate(()=>hold());await historical.getByText(/Historischer Beleg nicht mehr aktuell/).waitFor();assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
  await page.evaluate(()=>{opt='valid';});await begin();await pin().click();await status.getByText(/Spur festgehalten/).waitFor();
  await page.evaluate(()=>replaceRule());await status.getByText(/Spur nicht mehr bestätigt/).waitFor();await noHooks();
  await begin();await pin().click();await status.getByText(/Spur festgehalten/).waitFor();
  await page.evaluate(()=>fire('entity_registry_updated'));await noHooks();await historical.getByText(/Historischer Beleg nicht mehr aktuell/).waitFor();
  await begin();await pin().click();await status.getByText(/Spur festgehalten/).waitFor();
  await page.evaluate(()=>{hide(true);hide(false);});await noHooks();assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
  await begin();await pin().click();await status.getByText(/Spur festgehalten/).waitFor();
  // A real server notice must withdraw even while client role stays stale.
  await page.evaluate(()=>fire('unrelated_actor'));assert.equal(await status.getByText(/Spur festgehalten/).count(),1);
  await page.evaluate(()=>fire('actor_changed'));await noHooks();assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
  await begin();await pin().click();await status.getByText(/Spur festgehalten/).waitFor();
  await page.evaluate(()=>{role(false);role(true);});await noHooks();assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
  // BFCache lifecycle can preserve the entire document/actor/connection.
  // Dispatch only actual page-transition event shape; no hidden event, no
  // unmount or scope change to accidentally cover the old mounted hazard.
  for(const phase of ['pagehide','pageshow-only','held','offer']){
   await begin();if(phase==='held')await page.evaluate(()=>opt='held');
   if(phase!=='offer'){
    await pin().click();if(phase==='held')await page.waitForFunction(()=>typeof hold==='function');
    else await status.getByText(/Spur festgehalten/).waitFor();
   }
   const before=await page.evaluate(()=>calls.length);
   const unchanged=await page.evaluate(phase=>{const el=window.panel,seq=el.seq,root=el.shadowRoot,actor=el.ha.user.id,connection=el.ha.connection;
    if(phase!=='pageshow-only')dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    return [el.isConnected,el.seq===seq,el.shadowRoot===root,el.ha.user.id===actor,el.ha.connection===connection,document.hidden,hooks.size];
   },phase);
   assert.deepEqual(unchanged,[true,true,true,true,true,false,0]);
   if(phase==='held')await page.evaluate(()=>{hold();opt='valid';});
   await historical.getByText(/Historischer Beleg nicht mehr aktuell/).waitFor();await noHooks();
   assert.equal(await status.getByText(/Spur festgehalten/).count(),0);assert.equal(await pin().count(),0);assert.equal(await page.evaluate(()=>calls.length),before);
  }
  await begin();await pin().click();await status.getByText(/Spur festgehalten/).waitFor();
  await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Arbeitszimmer',exact:true}).click();
  await noHooks();assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
  await begin();await pin().click();await status.getByText(/Spur festgehalten/).waitFor();
  await page.evaluate(()=>{link(false);link(true);});await noHooks();assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
  await begin();await pin().click();await status.getByText(/Spur festgehalten/).waitFor();
  // Wall clock rollback does not extend the local monotonic pin lease.
  await page.clock.setSystemTime(new Date(Date.now()-3600000));await page.clock.fastForward(15001);
  await status.getByText(/Spur abgelaufen/).waitFor();await noHooks();
  if(app){
   // The real App utility switch calls this same mounted panel hook, not
   // a DOM unmount, actor change or document visibility transition.
   await begin();await pin().click();await status.getByText(/Spur festgehalten/).waitFor();
   const before=await requests();
   assert.deepEqual(await page.evaluate(()=>{const el=window.panel,seq=el.seq,root=el.shadowRoot;el.pauseBrainActivity();return [el.isConnected,el.seq===seq,el.shadowRoot===root,hooks.size];}),[true,true,true,0]);
   assert.equal(await status.getByText(/Spur festgehalten/).count(),0);assert.equal(await pin().count(),0);assert.equal(await requests(),before);
   await historical.getByText(/Historischer Regelschritt: Bewegung/).waitFor();
   await page.evaluate(()=>opt='held');await begin();await pin().click();await page.waitForFunction(()=>typeof hold==='function');
   const heldCount=await requests();
   assert.deepEqual(await page.evaluate(()=>{const el=window.panel,seq=el.seq,root=el.shadowRoot;el.pauseBrainActivity();return [el.isConnected,el.seq===seq,el.shadowRoot===root,hooks.size];}),[true,true,true,0]);
   await page.evaluate(()=>{hold();opt='valid';});await noHooks();
   assert.equal(await status.getByText(/Spur festgehalten/).count(),0);assert.equal(await pin().count(),0);assert.equal(await requests(),heldCount);
   await historical.getByText(/Historischer Regelschritt: Bewegung/).waitFor();
  }
  await begin();await pin().click();await status.getByText(/Spur festgehalten/).waitFor();
  await page.evaluate(()=>window.panel.disposeBrain?.());await noHooks();assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
  assert(await page.evaluate(()=>calls.every(row=>['workspace','brain_topology','brain_runs'].includes(row.type.split('/').pop()))));
  assert.equal(await page.evaluate(()=>calls.filter(row=>row.historical_pin_rule&&row.type.endsWith('/workspace')).length),0);
  await noLive();
  if(app){
   // Actual Full Brain pause function on the unchanged mounted panel: the
   // same hook the embedded App utility calls. Scene wire is synthetic.
   for(const heldScene of [false,true]){
    await begin();
    await page.evaluate(heldScene=>{
     const el=window.panel,anchor='binary_sensor.office',entity='scene.utility_fixture',revision='a'.repeat(64),id='b'.repeat(32);
     const original=el.call.bind(el);window.sceneUtilityCalls=[];window.sceneUtilityRelease=null;
     el.call=(operation,payload)=>{
      if(!['scene_preview','confirm','scene_difference'].includes(operation))return original(operation,payload);
      sceneUtilityCalls.push([operation,payload]);
      if(operation==='scene_preview')return Promise.resolve({name:'Utility Scene',targets:1,proof:'utility-fixture-proof',aftercheck_available:true,aftercheck_id:id});
      if(operation==='confirm')return Promise.resolve({status:'submitted'});
      const result={entity,revision,rows:[{entity:'light.fixture',name:'Fixture'}],
        aftercheck:{status:'observed',coverage:'original_onoff_leaves_only',aftercheck_id:id,rows:[{entity:'light.fixture',status:'reached_currently_target'}]}};
      if(heldScene)return new Promise(resolve=>window.sceneUtilityRelease=()=>resolve(result));
      return Promise.resolve(result);
     };
     el.ha.watchSceneAftercheck=(reference,notify)=>{
      if(reference.anchor!==anchor||reference.entity!==entity||reference.revision!==revision||reference.aftercheck_id!==id)
        throw Error('wrong Full scene watch');
      return {ready:Promise.resolve(true),stop(){}};
     };
     el.mountScene(anchor,{name:'Utility Scene',entity,revision,targets:1,aftercheck_watch_supported:true},el.seq,el.shadowRoot,{scopeCurrent:()=>true});
    },heldScene);
    const card=panel.locator('section.ps-device-frame').filter({has:page.getByRole('heading',{name:'Utility Scene',exact:true})});
    await card.getByRole('button',{name:'Szenenvorschau öffnen: Utility Scene'}).click();await card.getByRole('button',{name:'Jetzt starten'}).click();
    await page.clock.runFor(2000);await card.getByRole('button',{name:'Ergebnis prüfen'}).click();
    if(heldScene)await page.waitForFunction(()=>typeof sceneUtilityRelease==='function');
    else await card.getByText(/Fixture: Ziel im kurzen HA-Beobachtungsfenster erreicht/).waitFor();
    assert.deepEqual(await page.evaluate(()=>{
     const el=window.panel,seq=el.seq,root=el.shadowRoot,actor=el.ha.user.id,connection=el.ha.connection;
     el.pauseBrainActivity();
     return [el.isConnected,el.seq===seq,el.shadowRoot===root,el.ha.user.id===actor,el.ha.connection===connection,document.hidden,el.sceneAftercheckFlow===null,sceneUtilityCalls.length];
    }),[true,true,true,true,true,false,true,3]);
    if(heldScene)await page.evaluate(()=>sceneUtilityRelease());
    await page.clock.runFor(1);
    assert.equal(await card.locator('[data-ps-scene-aftercheck]').count(),0);
    assert.equal(await page.evaluate(()=>sceneUtilityCalls.length),3);
   }
   console.log('App '+width+': exact Full Brain pause on displayed/held scene receipt, same actor/socket/seq, no late result or added read');
  }
  await page.close();console.log((app?'App':'Native')+width+': explicit same-scope ACK, exact proof, unsupported/watch/held/revoke and cleanup; no commands or pin workspace reads');
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
