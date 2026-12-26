'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const files=app?{'brain.js':'brain-v7.js','brain-scene-v5.js':'brain-scene-v5.js'}:{'brain.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});page.setDefaultTimeout(7500);
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  await page.route('http://brain-gate.fixture/**',route=>{
   const name=new URL(route.request().url()).pathname.split('/').pop(),file=files[name];
   if(file)return route.fulfill({contentType:'text/javascript',path:path.join(root,file)});
   return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width, initial-scale=1"><main id="mount"></main>'});
  });
  await page.route(url=>url.hostname!=='brain-gate.fixture',route=>route.abort());
  await page.goto('http://brain-gate.fixture/');
  await page.evaluate(async()=>{
    const {mountNativeBrain}=await import('/brain.js');
    const anchor='binary_sensor.demo',input='sensor.demo_lux',rule='automation.demo',timer='timer.demo',output='light.demo';
    const outlet='switch.demo_outlet',media='media_player.demo',manual='input_boolean.demo_manual',
      power='sensor.demo_w',energy='sensor.demo_energy',temperature='sensor.demo_temperature';
    const rows=[{entity:rule,name:'Testregel',sources:[{kind:'state',entity:input}],targets:[timer,output],
      timer_targets:[timer],steps:[{path:'action/0',targets:[timer]},{path:'action/1',targets:[output]}]}];
    window.brain=mountNativeBrain(document.querySelector('#mount'),[{anchor,name:'Testzone'}],{
      onSelect:()=>{},onDrill:()=>{},memberName:id=>id,onOriginalEntity:()=>{},observePaths:true});
    brain.showZone(anchor,rows,[{entity:input,name:'Helligkeit',unit:'lx'}],true,false,
      [{entity:output,name:'Testlicht'},{entity:outlet,name:'Teststeckdose'}],{
       players:[media],devices:[{id:'desk',name:'Testgerät',entities:[output,power,energy,temperature]},
        {id:'outlet',name:'Teststeckdose',entities:[outlet]},{id:'media',name:'Testmediengerät',entities:[media]}],
       manual_lighting:{helper:manual,targets:[output]}});
    window.fixture={anchor,input,rule,timer,output,outlet,media,manual,power,energy,temperature};
    const sample=(id,state,attributes={})=>({entity_id:id,state,attributes});
    // The existing active-path adapter requires a live enabled rule interval
    // strictly preceding the timer proof, not merely a configured rule row.
    const ruleSince=new Date(Date.now()-60000).toISOString();
    window.states={
      [rule]:{...sample(rule,'on'),last_changed:ruleSince,last_updated:ruleSince},
      [input]:sample(input,'50',{device_class:'illuminance',unit_of_measurement:'lx'}),
      [outlet]:sample(outlet,'on',{device_class:'outlet'}),
      [media]:sample(media,'playing',{media_title:'Vorheriger Titel',volume_level:.25}),
      [manual]:sample(manual,'on'),
      [power]:sample(power,'42',{device_class:'power',unit_of_measurement:'W'}),
      [energy]:sample(energy,'1.2',{device_class:'energy',unit_of_measurement:'kWh',state_class:'total_increasing'}),
      [temperature]:sample(temperature,'21.5',{device_class:'temperature',unit_of_measurement:'°C'}),
    };
    window.seed=(ms=60000)=>{
      const at=new Date().toISOString(),ends=new Date(Date.now()+ms).toISOString(),context='fixture_rule';
      states[timer]={...sample(timer,'active',{finishes_at:ends}),last_updated:at,context:{id:context}};
      states[output]={...sample(output,'on'),last_updated:at,context:{id:context}};
      brain.updateSensors({...states});
      brain.showActivePaths(anchor,[{input,rule,timer,light:output,finishes_at:ends,
        timer_updated:at,timer_context:context,light_updated:at,light_context:context}]);
    };
    seed();
  });
  const scene=page.locator('.brain-figure'),active=scene.locator('path.brain-running-path');
  await active.first().waitFor({state:'attached'});assert.equal(await active.count(),3);
  assert.deepEqual(await active.evaluateAll(paths=>paths.map(p=>{
    if(!p.getAttribute('d')?.trim())throw Error('empty current path');
    return [p.dataset.brainEdgeFrom,p.dataset.brainEdgeTo].join('→');
  }).sort()),['automation.demo→light.demo','automation.demo→timer.demo','sensor.demo_lux→automation.demo']);
  assert.equal(await scene.getAttribute('data-active-light-paths'),'');
  assert.equal(await page.locator('.brain-active-path-row').count(),1);
  // Let the initial layout/ResizeObserver settle. Compare full references,
  // not serialized markup that might disguise gratuitous DOM recreation.
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const unchanged=await scene.evaluate(stage=>{
    const ref=[...stage.querySelectorAll('path.brain-running-path')];
    const d=ref.map(p=>p.getAttribute('d'));
    let replaced=0;
    const observer=new MutationObserver(()=>{}),root=document.querySelector('#mount');
    observer.observe(root,{attributes:true,childList:true,subtree:true,characterData:true});
    // Freeze only the synchronous burst's clock so a legitimate one-second
    // countdown change cannot be mistaken for an unrelated state mutation.
    const realNow=Date.now,now=realNow(),realSchedule=window.setTimeout;let scheduled=0;
    Date.now=()=>now;window.setTimeout=function(...args){scheduled++;return realSchedule.apply(window,args);};
    let primeUnexpected=0,primeReplaced=false,primeScheduled=0;
    try{
      // The rendered countdown may still be one tick behind the real clock
      // between the initial layout and this synchronous measurement. Settle
      // it at the exact same frozen timestamp. Only its changed text is
      // permitted here; every other derived mutation remains a failure.
      brain.updateSensors({...states});
      primeScheduled=scheduled;
      const settled=[...stage.querySelectorAll('path.brain-running-path')];
      primeReplaced=settled.length!==ref.length||settled.some((p,j)=>p!==ref[j]);
      for(const record of observer.takeRecords()){
        const target=record.target instanceof Element?record.target:record.target.parentElement;
        if(!target?.closest('.brain-region,.brain-device-readings,.brain-light-value,.brain-active-timers,.brain-timer-note,.brain-active-path-cue'))continue;
        if(record.type!=='childList'||!target.classList.contains('brain-timer-countdown')||
           [...record.addedNodes,...record.removedNodes].some(node=>node.nodeType!==Node.TEXT_NODE))primeUnexpected++;
      }
      scheduled=0;
      for(let i=0;i<100;i++){
      brain.updateSensors({...states,'sensor.unrelated':{state:String(i),attributes:{unit_of_measurement:'W'}}});
      const next=[...stage.querySelectorAll('path.brain-running-path')];
      if(next.some((p,j)=>p!==ref[j])||next.length!==ref.length)replaced++;
    }}finally{Date.now=realNow;window.setTimeout=realSchedule;}
    const counts={};
    const derived=observer.takeRecords().filter(record=>{
      const target=record.target instanceof Element?record.target:record.target.parentElement;
      if(!target?.closest('.brain-region,.brain-device-readings,.brain-light-value,.brain-active-timers,.brain-timer-note,.brain-active-path-cue'))return false;
      const key=record.attributeName||record.type;
      counts[key]=(counts[key]??0)+1;return true;
    });observer.disconnect();
    window.edgeBefore=ref[0];
    return {replaced,d,after:ref.map(p=>p.getAttribute('d')),derived:derived.length,counts,scheduled,primeUnexpected,primeReplaced,primeScheduled};
  });
  assert.equal(unchanged.primeUnexpected,0,'only a legitimate countdown text update may occur at frozen-clock settling');
  assert.equal(unchanged.primeReplaced,false);assert.equal(unchanged.primeScheduled,0);
  assert.equal(unchanged.replaced,0);assert.deepEqual(unchanged.after,unchanged.d);
  console.log(`${app?'App':'Native'} ${width}: measured derived DOM mutations=${unchanged.derived}`,unchanged.counts);
  assert.equal(unchanged.derived,0,'unchanged derived device, sensor, manual and timer presentation must not mutate');
  assert.equal(unchanged.scheduled,0,'unchanged absolute deadlines and countdown need no new timer scheduling');
  // In-place fixture updates deliberately rule out an object-identity cache.
  await page.evaluate(()=>{states[fixture.input].state='77';states[fixture.power].state='43';states[fixture.temperature].state='22.5';
    states[fixture.media].attributes.media_title='Neuer Titel';states[fixture.media].state='paused';states[fixture.manual].state='off';
    states[fixture.outlet].attributes.restored=true;brain.updateSensors({...states});});
  assert.match(await scene.locator('[data-brain-key="sensor.demo_lux"]').getAttribute('title'),/77 lx/);
  assert.match(await scene.locator('[data-brain-key="media_player.demo"]').getAttribute('title'),/Pausiert.*Neuer Titel/);
  const readings=await page.locator('.brain-device-readings').allTextContents();
  assert.ok(readings.some(value=>value.includes('43 W')));assert.ok(readings.some(value=>value.includes('22,5 °C')));
  assert.equal(await page.locator('.brain-timer-note').filter({hasText:'Manueller Modus'}).isVisible(),false);
  assert.equal(await scene.locator('[data-brain-key="device:outlet"]').getAttribute('data-node-glyph'),'switch');
  const countdown=page.locator('.brain-timer-countdown').first();const beforeTick=await countdown.textContent();
  await page.waitForFunction(before=>document.querySelector('.brain-timer-countdown')?.textContent!==before,beforeTick,{timeout:3500});
  await scene.press('ArrowRight');
  assert.equal(await scene.evaluate(stage=>stage.querySelector('path.brain-running-path')!==window.edgeBefore),true);
  assert.notDeepEqual(await active.evaluateAll(paths=>paths.map(p=>p.getAttribute('d'))),unchanged.d);
  await page.evaluate(()=>{states[fixture.output]={state:'off',attributes:{},context:{id:'manual'}};brain.updateSensors({...states});});
  assert.equal(await active.count(),0,'target revocation clears immediately');
  await page.evaluate(()=>{states[fixture.output]={state:'on',attributes:{},context:{id:'fixture_rule'}};brain.updateSensors({...states});});
  assert.equal(await active.count(),0,'unrelated state event cannot resurrect proof');
  await page.evaluate(()=>seed());assert.equal(await active.count(),3);
  await page.evaluate(()=>{states[fixture.timer]={state:'idle',attributes:{}};brain.updateSensors({...states});});
  assert.equal(await active.count(),0,'timer revocation clears immediately');
  await page.evaluate(()=>seed(1000));assert.equal(await active.count(),3);
  await active.first().waitFor({state:'detached',timeout:3500});
  assert.equal(await active.count(),0,'expiry clears without state event');
  // The same actual renderer, embedded and full, with real DOM/CSS and a
  // browser clock: changing OS preference must not replace or extend evidence.
  await page.evaluate(()=>brain.dispose());
  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(()=>Date.now())+100);
  for(const embedded of [false,true]){
   await page.emulateMedia({reducedMotion:'reduce'});
   await page.evaluate(async embedded=>{
    const {mountNativeBrain}=await import('/brain.js');
    const anchor='binary_sensor.demo',entity='sensor.motion_fixture';
    const calls=[];window.motionCalls=calls;
    window.brain=mountNativeBrain(document.querySelector('#mount'),[{anchor,name:'Testzone'}],{
      embedded,onSelect:()=>calls.push('select'),onDrill:()=>calls.push('drill'),memberName:id=>id,
      onOriginalEntity:()=>calls.push('original'),onSensorDetail:()=>calls.push('history')});
    brain.showZone(anchor,[],[{entity,name:'Messsensor',unit:'lx'}],false,false,[],{devices:[]});
    const report=(value,attributes={})=>brain.updateSensors({[entity]:{entity_id:entity,state:value,
      attributes:{device_class:'illuminance',unit_of_measurement:'lx',...attributes}}});
    window.motionReport=report;report('10');
   },embedded);
   const pin=page.locator('[data-brain-key="sensor.motion_fixture"]'),pulse=page.locator('.brain-live-input-pulse');
   const pulseLegend=page.getByRole('region',{name:'Legende der Karte'}).getByText('Sensorwert geändert',{exact:true});
   await pin.waitFor({state:'attached'});assert.equal(await pulse.count(),0);
   await page.evaluate(()=>motionReport('11'));assert.equal(await pulse.count(),1);
   await pulseLegend.waitFor();
   const appearance=()=>pulse.evaluate(el=>{
    const pin=document.querySelector('[data-brain-key="sensor.motion_fixture"]');
    const svg=getComputedStyle(el),html=getComputedStyle(pin,'::after');
    const legend=getComputedStyle(document.querySelector('.brain-legend-pulse .brain-legend-sample'),'::before');
    return {fill:svg.fill,filter:svg.filter,dash:svg.strokeDasharray,animation:svg.animationName,shadow:html.boxShadow,border:html.borderStyle,
      pinAnimation:html.animationName,legendBorder:legend.borderStyle,legendColor:legend.backgroundColor};
   });
   const reduced=await appearance();assert.equal(reduced.fill,'none');assert.equal(reduced.filter,'none');assert.equal(reduced.shadow,'none');
   assert.equal(reduced.animation,'none');assert.equal(reduced.pinAnimation,'none');assert.notEqual(reduced.dash,'none');assert.equal(reduced.border,'dashed');assert.equal(reduced.legendBorder,'dashed');
   await page.evaluate(()=>{window.motionNode=document.querySelector('.brain-live-input-pulse');});
   await page.emulateMedia({reducedMotion:'no-preference'});
   const normal=await appearance();assert.notEqual(normal.fill,'none');assert.notEqual(normal.filter,'none');assert.notEqual(normal.shadow,'none');
   assert.equal(normal.dash,'none');assert.notEqual(normal.border,'dashed');assert.notEqual(normal.legendBorder,'dashed');
   assert.notEqual(normal.legendColor,reduced.legendColor);
   assert.equal(await page.evaluate(()=>motionNode===document.querySelector('.brain-live-input-pulse')),true);
   assert.equal(await pulseLegend.isVisible(),true);
   await page.clock.runFor(750);
   await page.emulateMedia({reducedMotion:'reduce'});assert.deepEqual(await appearance(),reduced);
   assert.equal(await page.evaluate(()=>motionNode===document.querySelector('.brain-live-input-pulse')),true);
   await page.clock.runFor(750);assert.equal(await pulse.count(),0);assert.equal(await pulseLegend.isVisible(),false);
   await page.evaluate(()=>motionReport('11'));assert.equal(await pulse.count(),0,'same state is not new activity');
   await page.evaluate(()=>motionReport('12',{restored:true}));assert.equal(await pulse.count(),0,'restored state cannot create activity');
   assert.deepEqual(await page.evaluate(()=>motionCalls),[]);
   await page.evaluate(()=>brain.dispose());
   console.log(`${app?'App':'Native'} ${width} ${embedded?'Mini':'full'}: quiet dashed current sensor cue responds to dynamic OS preference, same evidence/legend/lifetime, no command or read`);
  }
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(`${app?'App':'Native'} ${width}: 100 unrelated state maps -> zero semantic edge replacements; camera redraw, target/timer revocation and expiry passed`);
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
