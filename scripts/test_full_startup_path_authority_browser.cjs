'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const app of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets=app?{'zone.js':'zone-v27.js','brain-v7.js':'brain-v7.js','brain-scene-v5.js':'brain-scene-v5.js'}:{'zone.js':'zone.js','brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
  await page.route('http://startup-path.fixture/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<script src="/zone.js"></script>'});});
  await page.route(url=>url.hostname!=='startup-path.fixture',route=>route.abort());await page.goto('http://startup-path.fixture/');
  await page.clock.install();
  await page.evaluate(app=>{
   const anchor='binary_sensor.fixture_zone',light='light.fixture',timer='timer.fixture',rule='automation.fixture_rule',idle='automation.fixture_idle';
   const stamp=new Date().toISOString(),expires=new Date(Date.now()+120000).toISOString();
   const states={[anchor]:{entity_id:anchor,state:'on',attributes:{}},[light]:{entity_id:light,state:'on',last_updated:stamp,context:{id:'light-context'},attributes:{}},[timer]:{entity_id:timer,state:'active',last_updated:stamp,context:{id:'timer-context'},attributes:{finishes_at:expires}},[rule]:{entity_id:rule,state:'on',last_changed:new Date(Date.parse(stamp)-60000).toISOString(),attributes:{id:'fixture_rule'}},[idle]:{entity_id:idle,state:'on',attributes:{}}};
   const scope={zone:'Fixture Zone',presence:'on',members:[{entity:light,name:'Fixturelicht'}],sensors:{items:[]}};
   const row={entity:rule,name:'Fixtureregel',sources:[{entity:anchor,kind:'state'}],targets:[timer,light],timer_targets:[timer],steps:[{path:'action/0',targets:[timer,light]}]};
   const topology={rules:[row,{...row,entity:idle,name:'Nur aktiviert',targets:[light],timer_targets:[],steps:[{path:'action/0',targets:[light]}]}]};
   const report={runs:[{status:'confirmed_run',input:anchor,rule:idle,action_path:'action/0',started:stamp,action_dispatch:'unconfirmed',effect:'unconfirmed'}],active_paths:[{input:anchor,rule,timer,light,finishes_at:expires,timer_updated:stamp,timer_context:'timer-context',light_updated:stamp,light_context:'light-context'}]};
   const connection=Object.assign(new EventTarget(),{connected:true});window.commands=[];window.pending=[];const panel=document.createElement('ps-zone-action');window.fixture=panel;panel.start=()=>{};panel.offline=false;if(app)panel.dataset.pilotAppShell='true';
   panel.ha={user:{id:'fixture-actor',is_admin:true},connection,states,panelContract:{legacy:false}};
   panel.call=(op,args)=>{commands.push([op,args]);if(args.anchor&&args.anchor!==anchor)throw Error('wrong scope');if(op==='workspace')return Promise.resolve(args.anchor?scope:{zones:[{anchor,name:'Fixture Zone',state:'on'},{anchor:'binary_sensor.other_zone',name:'Other',state:'off'}]});if(op==='brain_topology')return Promise.resolve(topology);if(op==='brain_runs')return new Promise(resolve=>pending.push(()=>resolve(report)));throw Error('unexpected operation '+op);};
   document.body.append(panel);window.open=()=>panel.showNativeBrain(anchor);void window.open();
  },app);
  const cue=page.locator('.brain-active-path-cue'),map=page.locator('.brain-figure'),reads=()=>page.evaluate(()=>commands.filter(([op])=>op==='brain_runs'));
  async function pending(){await page.waitForFunction(()=>window.pending.length===1);}
  async function resolve(){await page.evaluate(()=>window.pending.shift()());}
  async function reopen(){await page.evaluate(()=>void window.open());await pending();}
  await pending();assert.deepEqual(await reads(),[['brain_runs',{anchor:'binary_sensor.fixture_zone'}]]);
  // Immutable HA state envelope updates must not discard a valid causal context.
  await page.evaluate(()=>{fixture.hass={...fixture.ha,states:{...fixture.ha.states}};});await resolve();
  await cue.getByText('1 belegter, laufender Pfad · Zur Pfadliste',{exact:true}).waitFor();
  await page.getByText('Aktive Pfade beim Öffnen geprüft',{exact:true}).waitFor();assert.equal(await page.locator('.brain-active-path-row').getByText('Nur aktiviert').count(),0);
  assert(await map.locator('path.brain-running-path').count()>0);assert(await map.locator('path.brain-configured-edge').count()>0);
  await page.clock.runFor(16000);await cue.waitFor({state:'hidden'});assert.equal(await map.locator('path.brain-running-path').count(),0);assert.equal((await reads()).length,1);
  await reopen();await resolve();await cue.waitFor();
  await page.evaluate(()=>{fixture.hass={...fixture.ha,user:{...fixture.ha.user,is_admin:false}};});await cue.waitFor({state:'hidden'});assert.equal((await reads()).length,2);
  await page.evaluate(()=>{fixture.hass={...fixture.ha,user:{...fixture.ha.user,is_admin:true}};});
  await reopen();await page.evaluate(()=>{fixture.ha.connection.dispatchEvent(new Event('disconnected'));});await resolve();await page.clock.runFor(100);assert.equal(await cue.isVisible(),false);
  await reopen();await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});await resolve();await page.clock.runFor(100);assert.equal(await cue.isVisible(),false);
  await reopen();await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht',exact:true}).click();await resolve();await page.clock.runFor(100);assert.equal(await cue.isVisible(),false);
  assert.equal((await reads()).length,5);assert.deepEqual(await page.evaluate(()=>[...new Set(commands.map(([op])=>op))].sort()),['brain_runs','brain_topology','workspace']);
  console.log((app?'packaged App':'native')+' '+width+': initial selected scoped path without trigger, enabled/history distinct, expired/revoked/late disconnect/hidden/backzoom denied, no added reads or writes');await page.close();
 }
}finally{await browser.close();}})().catch(err=>{console.error(err);process.exitCode=1;});
