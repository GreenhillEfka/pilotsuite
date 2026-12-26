'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const nativeRoot=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
const appRoot=path.resolve(__dirname,'../pilotsuite/pilotsuite/web/app-panel');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280]){
  const root=app?appRoot:nativeRoot,assets=app?{'brain-v7.js':'brain-v7.js','brain-scene-v5.js':'brain-scene-v5.js'}:{'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
  Object.assign(assets,{'brain-anatomy-renderer-v1.js':app?'brain-anatomy-renderer-v1.js':'brain_anatomy_renderer.js','brain-anatomy-vertices-v1.bin':'brain-anatomy-vertices-v1.bin','brain-anatomy-indices-v1.bin':'brain-anatomy-indices-v1.bin'});
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://mini-paths.fixture/**',route=>{
   const file=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return file?route.fulfill({contentType:file.endsWith('.bin')?'application/octet-stream':'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='mini-paths.fixture',route=>route.abort());
  await page.goto('http://mini-paths.fixture/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
  await page.locator('ps-zone-action').evaluate(host=>{
   const anchor='binary_sensor.fixture_zone',light='light.fixture',timer='timer.fixture',rule='automation.fixture_rule';
   const stamp=new Date().toISOString(),expires=new Date(Date.now()+120000).toISOString();
   const states={[anchor]:{entity_id:anchor,state:'on',attributes:{}},[light]:{entity_id:light,state:'on',last_updated:stamp,context:{id:'light-context'},attributes:{}},
    [timer]:{entity_id:timer,state:'active',last_updated:stamp,context:{id:'timer-context'},attributes:{finishes_at:expires}},[rule]:{entity_id:rule,state:'on',last_changed:new Date(Date.parse(stamp)-60000).toISOString(),attributes:{id:'fixture_rule'}}};
   const scope={zone:'Fixture Zone',presence:'on',members:[{entity:light,name:'Fixturelicht'}],sensors:{items:[]}};
   const topology={rules:[{entity:rule,name:'Fixtureregel',sources:[{entity:anchor,kind:'state'}],targets:[timer,light],timer_targets:[timer],steps:[{path:'action/0',targets:[timer,light]}]}]};
   const report={runs:[],active_paths:[{input:anchor,rule,timer,light,finishes_at:expires,timer_updated:stamp,timer_context:'timer-context',light_updated:stamp,light_context:'light-context'}]};
   const connection=Object.assign(new EventTarget(),{connected:true});window.commands=[];window.pending=[];window.fixture=host;
   host.ha={user:{id:'fixture-actor',is_admin:true},connection,states,panelContract:{legacy:false}};
   host.anchor=anchor;host.offline=false;
   host.call=(op,args)=>{commands.push([op,args]);if(args.anchor!==anchor)throw Error('wrong scope');
    if(op==='workspace')return Promise.resolve(scope);if(op==='brain_topology')return Promise.resolve(topology);
    if(op==='brain_runs')return new Promise(resolve=>pending.push(()=>resolve(report)));throw Error('unexpected operation');};
   const shared=host.zoneBrainReadScope(anchor,host.seq);host.mountNativeMiniBrain(anchor,scope,host.seq,shared);host.mountWorkspaceRuns(anchor,host.seq,shared);
  });
  const mini=page.locator('[data-ps-mini-brain]'),disclosure=mini.locator('summary').first();
  const reads=()=>page.evaluate(()=>commands.filter(([op])=>op==='brain_runs').length);
  await mini.getByRole('heading',{name:'Zonenkarte: Fixture Zone',exact:true}).waitFor();
  const cue=mini.locator('.brain-active-path-cue');
  await page.waitForFunction(()=>pending.length===1);
  await page.evaluate(()=>pending.shift()());
  await cue.getByText('1 belegter, laufender Pfad · Zur Pfadliste',{exact:true}).waitFor();
  await page.getByText('Keine bestätigte Regelspur in den letzten 15 Minuten.',{exact:true}).waitFor();
  assert.equal(await reads(),1);
  await page.evaluate(()=>{fixture.ha.connection.dispatchEvent(new Event('disconnected'));});
  await cue.waitFor({state:'hidden'});
  await page.getByText('Regelspuren nicht aktuell.',{exact:true}).waitFor();
  await disclosure.click();
  await mini.locator('.brain-panel').waitFor({state:'detached'});
  assert.equal(await reads(),1);
  assert.deepEqual(await page.evaluate(()=>Array.from(new Set(commands.map(([op])=>op))).sort()),['brain_runs','brain_topology','workspace']);
  await page.evaluate(()=>{
    fixture.disposeBrain?.();fixture.shadowRoot.replaceChildren();commands.length=0;
    fixture.ha.panelContract={legacy:true};
    fixture.mountNativeMiniBrain(fixture.anchor,{zone:'Legacy Zone',members:[],sensors:{items:[]}},fixture.seq);
    fixture.mountWorkspaceRuns(fixture.anchor,fixture.seq);
  });
  assert.equal(await page.locator('[data-ps-mini-brain]').evaluate(el=>el.open),true);
  await page.getByText('Neutrale Gesamtkontur · Segmentzuordnung nicht bestätigt · Knotenpositionen weiterhin symbolisch. HRA, CC BY 4.0.',{exact:true}).waitFor();
  assert(await page.locator('[data-ps-mini-brain] canvas.brain-anatomy-underlay').isVisible());
  if(process.env.PS_SCREENSHOT_DIR)await page.screenshot({path:process.env.PS_SCREENSHOT_DIR+'/mini-default-'+(app?'app':'native')+'-'+width+'.png'});
  assert.equal(await page.locator('.ps-zone-runs').evaluate(el=>el.open),false);
  assert.deepEqual(await page.evaluate(()=>commands),[]);
  // Modern entry auto-opens and reads once; an injected failure never
  // produces a timestamp. Explicit retry reuses the same exact scope.
  await page.evaluate(()=>{
    fixture.disposeBrain?.();fixture.shadowRoot.replaceChildren();commands.length=0;pending.length=0;
    fixture.ha.panelContract={legacy:false};fixture.ha.connection=Object.assign(new EventTarget(),{connected:true});
    const original=fixture.call;let fail=true;
    fixture.call=(op,args)=>{if(op==='brain_runs'&&fail){fail=false;commands.push([op,args]);return Promise.reject(Error('fixture initial read'));}return original(op,args);};
    const shared=fixture.zoneBrainReadScope(fixture.anchor,fixture.seq);fixture.mountWorkspaceRuns(fixture.anchor,fixture.seq,shared);
  });
  const evidence=page.locator('.ps-zone-runs');
  assert.equal(await evidence.evaluate(el=>el.open),true);
  await evidence.getByText('Regelspuren für diese Zone konnten nicht abgerufen werden.',{exact:true}).waitFor();
  assert.equal(await evidence.locator('.ps-run-check time').count(),0);assert.equal(await reads(),1);
  const refresh=evidence.getByRole('button',{name:'Regelspuren aktualisieren',exact:true});await refresh.press('Enter');
  await page.waitForFunction(()=>pending.length===1);await page.evaluate(()=>pending.shift()());
  await evidence.getByText('Keine bestätigte Regelspur in den letzten 15 Minuten.',{exact:true}).waitFor();
  await evidence.locator('.ps-run-check time[datetime]').waitFor();assert.equal(await reads(),2);
  assert.equal(await refresh.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.deepEqual(await page.evaluate(()=>commands.map(([op,args])=>[op,args.anchor])),
    [['brain_runs','binary_sensor.fixture_zone'],['brain_runs','binary_sensor.fixture_zone']]);
  console.log((app?'App ':'native ')+width+': Mini and Runs shared automatic snapshot, disconnect/close discard, no writes');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
