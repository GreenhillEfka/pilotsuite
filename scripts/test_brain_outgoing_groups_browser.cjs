'use strict';
// Actual Native/packaged App renderer, existing scoped topology only. No HA.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),errors=[],unexpected=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('http://outgoing.fixture/**',route=>{
   const file=new URL(route.request().url()).pathname;
   if(file==='/brain.js')return route.fulfill({contentType:'text/javascript',path:path.join(root,app?'brain-v7.js':'native_brain.js')});
   if(file==='/brain-scene-v5.js')return route.fulfill({contentType:'text/javascript',path:path.join(root,app?'brain-scene-v5.js':'shared_brain_scene.js')});
   if(file==='/')return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width, initial-scale=1"><main></main>'});
   unexpected.push(file);return route.abort();
  });
  await page.route(url=>url.hostname!=='outgoing.fixture',route=>{unexpected.push(route.request().url());return route.abort();});
  await page.goto('http://outgoing.fixture/');
  await page.evaluate(async()=>{
   const {mountNativeBrain}=await import('/brain.js'),anchor='binary_sensor.source',east='binary_sensor.east',west='binary_sensor.west';
   window.operations=[];window.expected={east:[],west:[]};
   const rows=Array.from({length:4},(_,i)=>{
     const rule='automation.test_'+i,targets=Array.from({length:8},(_,j)=>'light.target_'+j),target_zones=Object.fromEntries(targets.map((target,j)=>[target,j<5?east:west]));
     for(const [j,target] of targets.entries())expected[j<5?'east':'west'].push(rule+'|'+target);
     target_zones['light.phantom']=east;target_zones['light.self']=anchor;target_zones['light.unverified']='binary_sensor.missing';
     return {entity:rule,name:'Regel '+i,sources:[{entity:'sensor.input_'+i,kind:'state'}],targets:[...targets,targets[0],'light.self','light.unverified'],target_zones};
   });
   window.brain=mountNativeBrain(document.querySelector('main'),[{anchor,name:'Quellzone'},{anchor:east,name:'Ost'},{anchor:west,name:'West'}],{
     onSelect:id=>operations.push(['select',id]),onDrill:id=>operations.push(['drill',id]),memberName:id=>id,observePaths:false,selectionScopeCurrent:id=>id===anchor});
   brain.showZone(anchor,rows,[],true,false,[]);
  });
  const group=page.getByRole('region',{name:'Konfigurierte Zielzonen'}),east=group.locator('[data-brain-target-zone="binary_sensor.east"]'),west=group.locator('[data-brain-target-zone="binary_sensor.west"]');
  await group.waitFor();assert.equal(await group.locator('details').count(),2);assert.equal(await group.locator('[data-brain-target-rule]').count(),0,'no dense hidden rows created before expansion');
  await east.getByText('Ost · 20 Regelziele',{exact:true}).waitFor();await west.getByText('West · 12 Regelziele',{exact:true}).waitFor();
  await group.getByText(/Ausgehende, konfigurierte Regelziele dieser Zone.*Keine Aussage über Rückrichtung/).waitFor();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.evaluate(()=>{window.mapRef=document.querySelector('.brain-figure');window.pathRefs=[...mapRef.querySelectorAll('path')];window.beforeGeometry=pathRefs.map(p=>p.getAttribute('d'));});
  const summary=east.locator('summary');await summary.focus();await summary.press('Enter');
  assert(await east.evaluate(el=>el.open&&document.activeElement===el.querySelector('summary')));
  const pairs=async detail=>detail.locator('[data-brain-target-rule]').evaluateAll(nodes=>nodes.map(el=>el.dataset.brainTargetRule+'|'+el.dataset.brainTargetEntity));
  await east.getByText('1–16 von 20 konfigurierten Regelzielen',{exact:true}).waitFor();
  const first=await pairs(east);assert.equal(first.length,16);
  await east.getByRole('button',{name:'Weitere Regelziele'}).press('Enter');
  const second=await pairs(east);assert.equal(second.length,4);assert.deepEqual([...first,...second].sort(),await page.evaluate(()=>expected.east.sort()));
  assert(await summary.evaluate(el=>document.activeElement===el),'terminal page returns keyboard focus to exact group');
  await summary.press('Enter');assert.equal(await east.evaluate(el=>el.open),false);
  await west.locator('summary').focus();await west.locator('summary').press('Enter');
  await west.getByText('1–12 von 12 konfigurierten Regelzielen',{exact:true}).waitFor();
  assert.deepEqual((await pairs(west)).sort(),await page.evaluate(()=>expected.west.sort()));
  assert(await west.locator('summary').evaluate(el=>document.activeElement===el));
  assert.equal(await group.getByText(/phantom|unverified|light\.self/).count(),0);
  assert(await group.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  assert(await page.evaluate(()=>document.querySelector('.brain-figure')===mapRef&&pathRefs.every((p,i)=>p.isConnected&&p.getAttribute('d')===beforeGeometry[i])),'local grouping preserves existing scene/camera paths');
  assert.deepEqual(await page.evaluate(()=>operations),[]);
  await west.getByRole('button',{name:'Zielzone West öffnen'}).press('Enter');
  assert.deepEqual(await page.evaluate(()=>operations),[['drill','binary_sensor.west']],'explicit original navigation still exists');
  await page.evaluate(()=>{brain.showConfiguredRule('binary_sensor.source','automation.test_0');});
  await page.getByRole('heading',{name:'Regelkarte: Regel 0',exact:true}).waitFor();
  await group.getByText('Ost · 5 Regelziele',{exact:true}).waitFor();await group.getByText('West · 3 Regelziele',{exact:true}).waitFor();
  await group.getByText(/Ausgehende, konfigurierte Regelziele dieser Regel/).waitFor();
  await page.evaluate(()=>brain.showZone('binary_sensor.source',[],[],true,false,[]));assert.equal(await group.count(),0,'no stale groups after scope changes');
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log(`${app?'App renderer':'Native'} ${width}: 32 exact outgoing configured pairs grouped in 2 disclosures; 16-row bounded reveal, unchanged camera, zero reads/actions`);
  await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
