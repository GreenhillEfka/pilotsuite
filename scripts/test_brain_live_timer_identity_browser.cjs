'use strict';
// Actual full panel Native/App, synthetic authenticated workspace and current path.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'},origin='https://live-timer.fixture';
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/');await page.clock.install();
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  await page.evaluate(async app=>{
   const {BrainScene}=await import('/brain-scene-v5.js');
   const original=BrainScene.prototype.setScope;
   BrainScene.prototype.setScope=function(...args){window.actualBrainScene=this;return original.apply(this,args);};
  },packaged);
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.office',other='binary_sensor.other',timer='timer.fixture',input='binary_sensor.motion',rule='automation.fixture',output='light.fixture';
   const identity={anchor,entity:timer,registry_id:'a'.repeat(32),owner_registry_id:'b'.repeat(32),area_id:'office',label_id:'office'};
   window.anchor=anchor;window.timer=timer;window.rule=rule;window.output=output;window.input=input;window.ops=[];window.hold=true;window.releasePath=null;window.caseMode='exact';window.panel=el;
   const stamp=new Date().toISOString(),due=new Date(Date.now()+120000).toISOString(),ctx='actual-proof';
   const states={
    [anchor]:{entity_id:anchor,state:'off',attributes:{device_class:'occupancy'}},
    [other]:{entity_id:other,state:'off',attributes:{device_class:'occupancy'}},
    [input]:{entity_id:input,state:'off',attributes:{device_class:'motion'}},
    [rule]:{entity_id:rule,state:'on',last_changed:new Date(Date.parse(stamp)-60000).toISOString(),attributes:{id:'fixture_rule'}},
    [output]:{entity_id:output,state:'off',attributes:{}},
    [timer]:{entity_id:timer,state:'idle',attributes:{}}
   };
   window.idleStates=states;
   window.activeStates={...states,[input]:{...states[input],state:'on'},
    [timer]:{entity_id:timer,state:'active',last_updated:stamp,context:{id:ctx},attributes:{finishes_at:due}},
    [output]:{entity_id:output,state:'on',last_updated:stamp,context:{id:ctx},attributes:{}}};
   window.putStates=value=>{el.hass={...el.ha,states:value};};
   const zones=[{anchor,name:'Arbeitsbereich',state:'off'},{anchor:other,name:'Andere Zone',state:'off'}];
   const connection=Object.assign(new EventTarget(),{connected:true,subscribeEvents:async()=>()=>{}});
   const watchCameraRegistry=()=>({ready:Promise.resolve(true),stop(){}});
   el.hass={connection,user:{id:'fixture',is_admin:true},entities:{},states,panels:{'pilotsuite-zone':{title:'PilotSuite',url_path:'pilotsuite-zone'}},
    ...(app?{panelContract:{legacy:false,mode:'native'},watchCameraRegistry}:{}),
    callWS:async req=>{
     ops.push(req);const type=req.type.split('/').at(-1);
     if(type==='workspace'){
      if(!req.anchor)return {zones};
      const items=[{entity:timer,name:'Echter Timer',state:'idle'}];
      const sidecar={schema:'pilotsuite/passive-timer-identities/1',anchor,items:[{...identity}],truncated:false};
      if(caseMode==='duplicate')sidecar.items.push({...identity});
      if(caseMode==='wrongOwner')sidecar.items[0].owner_registry_id='c'.repeat(32);
      if(caseMode==='wrongArea')sidecar.items[0].area_id='other';
      if(caseMode==='wrongTag')sidecar.items[0].label_id='other';
      if(caseMode==='badSchema')sidecar.schema='unexpected';
      if(caseMode==='extra')sidecar.items[0].extra='unknown';
      if(caseMode==='initialReplaced')sidecar.items[0].registry_id='c'.repeat(32);
      return {zone:req.anchor===anchor?'Arbeitsbereich':'Andere Zone',presence:'off',
        members:[{entity:output,name:'Lampe'}],sensors:{items:[{entity:input,name:'Bewegung',state:'off',unit:null}],truncated:false},
        device_scope:{devices:[],passive_original_timers:{schema:'pilotsuite/passive-original-timers/1',anchor,items,truncated:false},
          ...(caseMode==='noInitial'?{}:{passive_timer_identities:sidecar})}};
     }
     if(type==='brain_topology')return {rules:[{entity:rule,name:'Regel',sources:[{kind:'state',entity:input}],targets:[output],timer_targets:[timer],
      steps:[{path:'action/0',targets:[timer]},{path:'action/1',targets:[output]}]}]};
     if(type==='brain_runs'){
      const path={input,rule,timer,light:output,finishes_at:due,timer_updated:stamp,light_updated:stamp,timer_context:ctx,light_context:ctx,
       ...(caseMode==='noCurrent'?{}:{timer_identity:{...identity}})};
      if(caseMode==='wrongCurrent')path.timer_identity.registry_id='d'.repeat(32);
      const response={runs:[],active_paths:[path]};
      if(hold)return new Promise(resolve=>window.releasePath=()=>resolve(response));
      return response;
     }
     if(type==='history_during_period')return {};
     throw Error('unexpected '+type);
    }};el.openView('brain',{anchor});
  },packaged);
  const panel=host.locator('.brain-panel'),map=panel.locator('.brain-figure'),timerPin=map.locator('[data-brain-live-timer]'),
   active=panel.locator('.brain-active-path-row'),edges=map.locator('.brain-running-path');
  const counts=()=>page.evaluate(()=>ops.map(row=>row.type.split('/').at(-1)));
  await panel.getByText('Zonenkarte: Arbeitsbereich',{exact:true}).waitFor();await page.waitForFunction(()=>typeof releasePath==='function');
  assert.equal(await timerPin.count(),0,'initial idle sidecar never creates a map node');
  const rulePin=map.locator('[data-brain-key="automation.fixture"]'),ruleList=panel.locator('[data-brain-configured-rule="automation.fixture"]');
  const index=panel.locator('.brain-index');if(!(await index.evaluate(el=>el.open)))await index.locator('summary').press('Enter');
  await panel.getByRole('button',{name:'Links drehen',exact:true}).press('Enter');
  const camera=await page.evaluate(()=>({...actualBrainScene.camera}));
  await ruleList.focus();assert(await ruleList.evaluate(el=>el.getRootNode().activeElement===el),'fixture focus established before active path');
  await host.evaluate(()=>{window.originalFocus=document.querySelector('ps-zone-action').shadowRoot.activeElement;putStates(activeStates);});
  assert.equal(await timerPin.count(),0,'stream alone does not activate');
  const before=await counts();
  await page.evaluate(()=>{releasePath();releasePath=null;hold=false;});
  await active.waitFor();await timerPin.waitFor();assert.equal(await timerPin.count(),1);
  assert.equal(await edges.count(),3);
  const proof=await page.evaluate(()=>actualBrainScene.semanticGraph.proof.running);
  assert.deepEqual(proof.sort(),[['binary_sensor.motion','automation.fixture'],['automation.fixture','light.fixture'],['automation.fixture','timer.fixture']].sort());
  assert.deepEqual(await page.evaluate(()=>({...actualBrainScene.camera})),camera,'camera pose preserved');
  assert.equal(await timerPin.getAttribute('data-brain-key'),'timer.fixture');
  assert.equal(await timerPin.getAttribute('aria-hidden'),'true');assert.equal(await timerPin.getAttribute('tabindex'),'-1');
  assert.equal(await timerPin.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
  assert.equal(await panel.locator('[data-brain-inventory-entity="timer.fixture"],[data-brain-node-entity="timer.fixture"]').count(),0);
  assert(await ruleList.evaluate(el=>el.getRootNode().activeElement===el&&el===window.originalFocus),'existing keyboard focus preserved');
  assert.deepEqual(await counts(),before);
  await panel.getByText('Zusätzlich im aktuellen Pfad belegt: 1 Nachlauf-Timer.',{exact:false}).waitFor();
  await panel.getByRole('button',{name:'Kompakten Ausschnitt anzeigen',exact:true}).press('Enter');
  await timerPin.waitFor({state:'detached'});
  await panel.getByRole('button',{name:'Alle zugeordneten Kartenpunkte anzeigen',exact:true}).press('Enter');
  await timerPin.waitFor();assert.deepEqual(await counts(),before);
  // No stream-only recreation after actual rule off, even if it is then on.
  await host.evaluate(()=>putStates({...activeStates,[rule]:{...activeStates[rule],state:'off'}}));
  await timerPin.waitFor({state:'detached'});await active.waitFor({state:'detached'});assert.equal(await edges.count(),0);
  await host.evaluate(()=>putStates(activeStates));assert.equal(await timerPin.count(),0);assert.equal(await active.count(),0);assert.equal(await edges.count(),0);assert.deepEqual(await counts(),before);
  async function reopen(mode='exact'){
   await host.evaluate((el,mode)=>{window.caseMode=mode;window.hold=false;el.openView('brain',{anchor:'binary_sensor.other'});},mode);
   await panel.getByText('Zonenkarte: Andere Zone',{exact:true}).waitFor();
   await host.evaluate(el=>el.openView('brain',{anchor}));
   await panel.getByText('Zonenkarte: Arbeitsbereich',{exact:true}).waitFor();
   await active.waitFor();
  }
  for(const mode of ['noInitial','noCurrent','duplicate','wrongOwner','wrongArea','wrongTag','badSchema','extra','initialReplaced','wrongCurrent']){
   await reopen(mode);assert.equal(await timerPin.count(),0,mode);assert.equal(await edges.count(),2,mode);
  }
  for(const [entity,flag,value] of [['timer.fixture','restored',null],['light.fixture','assumed_state','false'],['automation.fixture','restored',true]]){
   await reopen();await timerPin.waitFor();const beforeFlags=await counts();
   await host.evaluate((el,{entity,flag,value})=>putStates({...activeStates,[entity]:{...activeStates[entity],attributes:{...activeStates[entity].attributes,[flag]:value}}}),{entity,flag,value});
   await timerPin.waitFor({state:'detached'});await host.evaluate(()=>putStates(activeStates));
   assert.equal(await timerPin.count(),0);assert.deepEqual(await counts(),beforeFlags);
  }
  await reopen();await timerPin.waitFor();const beforeExpiry=await counts(),wall=await page.evaluate(()=>Date.now());
  await page.clock.setSystemTime(new Date(wall-60000));await page.clock.runFor(16000);
  await timerPin.waitFor({state:'detached'});assert.deepEqual(await counts(),beforeExpiry);
  await page.clock.setSystemTime(new Date(wall+16000));
  await reopen();await timerPin.waitFor();
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  await timerPin.waitFor({state:'detached'});await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
  await host.evaluate(()=>putStates(activeStates));assert.equal(await timerPin.count(),0);
  await reopen();await timerPin.waitFor();
  await host.evaluate(el=>{el.hass={...el.ha,user:{id:'fixture',is_admin:false}};});await timerPin.waitFor({state:'detached'});
  await host.evaluate(el=>{el.hass={...el.ha,user:{id:'fixture',is_admin:true}};});
  await reopen();await timerPin.waitFor();
  await host.evaluate(el=>{el.hass={...el.ha,entities:{replacement:{}}};});await timerPin.waitFor({state:'detached'});
  await host.evaluate(()=>putStates(activeStates));assert.equal(await timerPin.count(),0);
  assert.equal(await page.evaluate(()=>ops.filter(row=>row.type.includes('call_service')||row.type.endsWith('/inspect')).length),0);
  console.log((packaged?'App':'Native')+' '+width+': exact three rule edges, idle-to-active fresh proof only, camera/focus stable, strict flags/expiry rollback/role/registry/hidden withdrawal, no actions or new read');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
