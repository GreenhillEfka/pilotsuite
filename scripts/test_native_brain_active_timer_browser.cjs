const assert=require('node:assert/strict');
const {captureActiveMarkerIdentity,verifyActiveMarkerLayout,readCompactMarkerGeometry}=require('./brain_active_marker_layout_assert.cjs');
const {authoredLayoutHTML,RULES:LAYOUT_RULES}=require('./brain_active_marker_layout_fixture.cjs');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {once}=require('node:events');
const useChromium=process.env.PILOTSUITE_BROWSER_ENGINE==='chromium';
const usePackagedApp=process.argv.includes('--packaged-app');
const layoutOnly=process.argv.includes('--active-marker-layout');
if(layoutOnly)assert(!useChromium&&!process.env.PILOTSUITE_PLAYWRIGHT&&!process.env.PILOTSUITE_WEBKIT_PATH&&process.argv.slice(2).every(a=>a==='--active-marker-layout'||a==='--packaged-app')&&new Set(process.argv.slice(2)).size===process.argv.slice(2).length,'exact authored installed CI WebKit layout-only mode');
const {webkit,chromium}=require(layoutOnly?'playwright':process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=path.resolve(__dirname,usePackagedApp?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');

(async()=>{
  const keys=['binary_sensor.room_a','binary_sensor.room_b'];
  const hostFixture=`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
    <main id="mount"></main><script type="module">
    import {mountNativeBrain} from '/native_brain.js';
    const zones=${JSON.stringify(keys)}.map((anchor,i)=>({anchor,name:'Testzone '+(i+1)}));
    const inactive=(n)=>({entity:'automation.r'+n,name:'Regel '+n,
      sources:n===1?[{kind:'state',entity:'sensor.fixture_lux'}]:[],
      targets:[],steps:[]});
    const denseTargets=Array.from({length:11},(_,i)=>'light.output_'+i).concat('timer.after_hours');
    const active={entity:'automation.after_hours',name:'Nachlaufregel',sources:[],targets:denseTargets,
      conditions:[{scope:'global',items:[{kind:'numeric_state',entities:['sensor.fixture_lux'],below:24}]},
        {scope:'action/0/choose/0',items:[{kind:'or',children:[{kind:'state',entities:['binary_sensor.fixture_presence'],state:'on'},{kind:'time'}]}]}],
      timer_targets:['timer.after_hours'],steps:Array.from({length:10},(_,i)=>({path:'action/'+i,targets:i===9?denseTargets:i===0?['timer.after_hours']:[]}))};
    const second={entity:'automation.second_timer',name:'Zweite Regel',sources:[],targets:['timer.second'],
      timer_targets:['timer.second'],steps:[{path:'action/0',targets:['timer.second']}]};
    const running={entity:'automation.r0',name:'Sichtbare Laufregel',
      sources:[{kind:'state',entity:'sensor.fixture_lux'}],targets:['timer.running','light.unlinked','switch.fixture_socket'],
      steps:[{path:'action/0',targets:['timer.running']},{path:'action/1',targets:['light.unlinked']},{path:'action/0/then/1',targets:['light.unlinked']}]};
    const another={entity:'automation.r1',name:'Zweite sichtbare Laufregel',
      sources:[{kind:'state',entity:'binary_sensor.other_input'}],targets:['timer.other_running','light.other_light'],steps:[{path:'action/0/choose/3/sequence/2',targets:['light.other_light']}]};
    const inventories=[[running,another,...[2,3].map(inactive),active,second],[]];
    let brain;
    brain=mountNativeBrain(document.querySelector('#mount'),zones,{
      onSelect:()=>{},onOriginalEntity:entity=>{window.originalEntity=entity;},onSensorDetail:async(anchor,row,host,options)=>{
        if(!options?.quick&&row.entity==='sensor.long_history'){const recorded=document.createElement('p');recorded.textContent='Aufgezeichneter Verlauf';host.append(recorded);return;}
        window.quickLoad=(window.quickLoad||0)+1;
        if(!options?.quick||anchor!==zones[0].anchor||row.entity!=='sensor.fixture_lux')throw Error('wrong preview');
        host.textContent='Verlauf der letzten sechs Stunden';
      },memberName:id=>id==='timer.after_hours'?'Nachlaufzeit':id,
      onDrill:anchor=>{window.fixtureDrillCount=(window.fixtureDrillCount??0)+1;return brain.showZone(anchor,inventories[zones.findIndex(row=>row.anchor===anchor)],anchor===zones[0].anchor?[{entity:'sensor.fixture_lux',name:'Helligkeit',unit:'lx'}]:[],true,false,anchor===zones[0].anchor?[{entity:'light.unlinked',name:'Manuell schaltbare Testleuchte'},{entity:'switch.manual_only',name:'Manuelle Steckdose'}]:[]);}
    });
    window.openLongSensorHistory=()=>{
      const sensor={entity:'sensor.long_history',name:'TemperaturSensorMitEinemSehrLangenZusammengelegtenRaumnamen',unit:'°C'};
      brain.showZone(zones[0].anchor,inventories[0],[sensor]);
      if(!brain.showAssignedSensor(zones[0].anchor,sensor.entity,sensor.unit))throw Error('direct history not recognized');
    };
    window.testVerifiedReceipt=(live,anchor='binary_sensor.room_a',step='action/9')=>brain.showRun(anchor,live,{
      input:'sensor.fixture_lux',rule:active.entity,action_path:step,started:new Date().toISOString(),
      resolved_targets:['light.output_1']
    });
    window.testManyReceipts=()=>brain.showRecentRuns('binary_sensor.room_a',[
      {input:'sensor.fixture_lux',rule:active.entity,action_path:'action/9',started:new Date().toISOString(),resolved_targets:['light.output_1']},
      {input:'binary_sensor.fixture_motion',rule:second.entity,action_path:'action/0',started:new Date(Date.now()-10000).toISOString()},
      {input:'binary_sensor.fixture_motion',rule:second.entity,action_path:'action/99',started:new Date().toISOString()}
    ]);
    window.clearVerifiedReceipt=()=>brain.clearRun();
    window.openReceiptRule=live=>brain.showAttestedStep('binary_sensor.room_a',{
      input:'sensor.fixture_lux',rule:active.entity,action_path:'action/9',started:live?new Date().toISOString():'2026-12-24T23:59:55Z',
      resolved_targets:['light.output_1']
    },live);
    const ruleEnabledAt=new Date(Date.now()-60000).toISOString();
    const timers=Object.fromEntries([running,another,second].map(row=>[row.entity,{entity_id:row.entity,state:'on',last_changed:ruleEnabledAt,attributes:{id:row.entity.split('.')[1]}}]));
    window.testLight=(state,attributes={},context='fixture_manual')=>{
      timers['light.unlinked']={entity_id:'light.unlinked',state,attributes,context:{id:context}};brain.updateSensors({...timers});
    };
    window.testSwitch=(state,attributes={})=>{
      timers['switch.manual_only']={state,attributes,context:{id:'manual_switch_fixture'}};brain.updateSensors({...timers});
    };
    window.testActivePaths=(age=60000,distinct=false,waiting=false,steps=[])=>{
      const ends=new Date(Date.now()+age).toISOString(),reported=new Date().toISOString();
      timers['timer.running']={entity_id:'timer.running',state:'active',last_updated:reported,attributes:{finishes_at:ends}};
      timers['light.unlinked']={entity_id:'light.unlinked',state:'on',attributes:{},context:{id:'fixture_rule'}};
      const current={input:'sensor.fixture_lux',rule:running.entity,timer:'timer.running',light:'light.unlinked',finishes_at:ends,timer_updated:reported,...(waiting!==false?{waiting}:{}),step_number:steps[0]};
      timers['timer.other_running']={entity_id:'timer.other_running',state:'active',last_updated:reported,attributes:{finishes_at:ends}};
      timers['light.other_light']={entity_id:'light.other_light',state:'on',attributes:{}};
      const next=distinct==='shared'?{...current,light:'light.other_light',step_number:steps[1]}:distinct?{input:'binary_sensor.other_input',rule:another.entity,timer:'timer.other_running',
        light:'light.other_light',finishes_at:ends,timer_updated:reported}:{...current,rule:second.entity};
      brain.updateSensors({...timers});
      brain.showActivePaths('binary_sensor.room_a',[current,current,next]);
    };
    window.changeOffPageWaiting=()=>{
      const expires=timers['timer.running'].attributes.finishes_at;
      const path={input:'sensor.fixture_lux',rule:running.entity,timer:'timer.running',light:'light.unlinked',finishes_at:expires,timer_updated:timers['timer.running'].last_updated};
      brain.showActivePaths('binary_sensor.room_a',[path,{...path,rule:second.entity,waiting:true}]);
    };
    window.testBranchContext=(pathA,pathB)=>{
      window.testActivePaths(60000,true);
      brain.showActivePaths('binary_sensor.room_a',[
        {input:'sensor.fixture_lux',rule:running.entity,timer:'timer.running',light:'light.unlinked',
          finishes_at:timers['timer.running'].attributes.finishes_at,timer_updated:timers['timer.running'].last_updated,step_number:2,output_step:pathA},
        {input:'binary_sensor.other_input',rule:another.entity,timer:'timer.other_running',light:'light.other_light',
          finishes_at:timers['timer.other_running'].attributes.finishes_at,timer_updated:timers['timer.other_running'].last_updated,step_number:3,output_step:pathB}
      ]);
    };
    window.clearActivePaths=()=>brain.clearActivePaths();
    window.beginActivePaths=()=>brain.beginActivePaths('binary_sensor.room_a');
    window.emptyActivePaths=hadPaths=>brain.showActivePaths('binary_sensor.room_a',[],{snapshotHadPaths:hadPaths});
    window.testTimer=(state,attributes={},name='after_hours')=>{
      timers['timer.'+name]={state,attributes};brain.updateSensors({...timers});
    };
    </script>`;
  const selectedFixture=layoutOnly?authoredLayoutHTML():hostFixture;
  const files={'/native_brain.js':usePackagedApp?'brain-v7.js':'native_brain.js','/brain-scene-v5.js':usePackagedApp?'brain-scene-v5.js':'shared_brain_scene.js'};
  if(layoutOnly){
    const {runAuthoredLayoutOnly}=require('./brain_active_marker_layout_runtime.cjs');
    const passed=await runAuthoredLayoutOnly({webkit,surface:usePackagedApp?'packaged-app':'native',source,files,html:selectedFixture,exercise:async(page,origin,acceptFrame,mark)=>{
        mark('initial-page');await page.goto(origin+'/');const panel=page.locator('.brain-panel'),scene=panel.locator('.brain-figure');
        mark('initial-drill');await panel.getByRole('button',{name:'In Layoutzone zoomen',exact:true}).click();
        await panel.getByRole('heading',{name:'Zonenkarte: Layoutzone',exact:true}).waitFor();
        mark('initial-map');assert.equal(await scene.getAttribute('data-brain-complete-map'),'');assert.equal(await scene.getAttribute('data-brain-coverage-map'),null);
        assert.equal(await panel.getAttribute('data-brain-level'),'zone');
        mark('initial-owner');assert.deepEqual(await page.evaluate(()=>window.layoutReceipt.status()),{drills:1,phase:0,current:true});
        mark('initial-roster');assert.deepEqual((await scene.locator('button.brain-region[data-node-type="rule"]').evaluateAll(els=>els.map(e=>e.dataset.brainKey))).sort(),LAYOUT_RULES.map(r=>r.key));
        assert.equal(await scene.locator('.brain-rule-node-caption > .brain-rule-node-caption-label').count(),2);
        mark('initial-viewport');await page.waitForFunction(()=>window.innerWidth===320&&Math.abs(document.querySelector('.brain-drawing').viewBox.baseVal.width-document.querySelector('.brain-figure').getBoundingClientRect().width)<1);
        mark('initial-identity');const identity=await captureActiveMarkerIdentity(scene);
        try{
          mark('initial-proof');const mapView=await scene.locator('.brain-drawing').getAttribute('viewBox');
          const pulses=()=>scene.locator('button.brain-region[data-node-type="rule"]').evaluateAll(nodes=>nodes.filter(n=>getComputedStyle(n).animationName==='ps-brain-current-proof-pulse').map(n=>n.dataset.brainKey).sort());
          assert.deepEqual(await pulses(),[]);assert.equal(await scene.locator('.brain-live-path-number').count(),0);
          mark('publish');assert.equal(await page.evaluate(()=>window.layoutReceipt.publish()),true);
          const numbers=scene.locator('.brain-live-path-number'),list=panel.locator('.brain-active-paths');
          mark('two-roster');assert.deepEqual(await list.locator('.brain-active-path-identity strong').allTextContents(),['Pfad 1','Pfad 2']);
          for(const width of [1280,320]){
            mark('frame-geometry');await page.emulateMedia({reducedMotion:'reduce'});const record=await verifyActiveMarkerLayout(page,scene,identity,width,'two'),reducedMatches=await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches),reducedPulses=await pulses(),outline=await numbers.evaluateAll((nodes,expected)=>nodes.length===expected.length&&nodes.every((n,i)=>n.textContent===expected[i][1]&&n.closest('.brain-region')?.dataset.brainKey===expected[i][0]&&parseFloat(getComputedStyle(n.closest('.brain-region')).outlineWidth)===2),[['automation.r0','1'],['automation.r1','2']]);
            mark('frame-reduced');assert.equal(reducedMatches,true);assert.deepEqual(reducedPulses,[]);assert.equal(outline,true);
            mark('frame-normal');await page.emulateMedia({reducedMotion:'no-preference'});const normalMatches=await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches),normalPulses=await pulses();assert.equal(normalMatches,false);assert.deepEqual(normalPulses,LAYOUT_RULES.map(r=>r.key));
            mark('frame-keyframes');const keyframes=await numbers.evaluateAll((nodes,expected)=>nodes.length===expected.length&&nodes.every((n,i)=>{const marker=n.closest('.brain-region');if(n.textContent!==expected[i][1]||marker?.dataset.brainKey!==expected[i][0])return false;const a=marker.getAnimations().find(x=>x.animationName==='ps-brain-current-proof-pulse'),f=a?.effect?.getKeyframes()??[];return a?.playState==='running'&&f.some(x=>x.outlineOffset==='3px')&&f.some(x=>x.outlineOffset==='6px');}),[['automation.r0','1'],['automation.r1','2']]);assert.equal(keyframes,true);
            mark('frame-receipt');acceptFrame({...record,reduced:{matches:reducedMatches,pulses:reducedPulses,outline},normal:{matches:normalMatches,pulses:normalPulses,keyframes}});
          }
          mark('two-return');const twoMapViewRestored=await scene.locator('.brain-drawing').getAttribute('viewBox')===mapView;assert.equal(twoMapViewRestored,true);
          mark('retire-first');await page.evaluate(()=>window.layoutReceipt.retireFirst());
          mark('remaining-roster');assert.deepEqual(await list.locator('.brain-active-path-identity strong').allTextContents(),['Pfad 2']);
          for(const width of [1280,320]){
            mark('frame-geometry');await page.emulateMedia({reducedMotion:'reduce'});const record=await verifyActiveMarkerLayout(page,scene,identity,width,'remaining'),reducedMatches=await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches),reducedPulses=await pulses(),outline=await numbers.evaluateAll((nodes,expected)=>nodes.length===expected.length&&nodes.every((n,i)=>n.textContent===expected[i][1]&&n.closest('.brain-region')?.dataset.brainKey===expected[i][0]&&parseFloat(getComputedStyle(n.closest('.brain-region')).outlineWidth)===2),[['automation.r1','2']]);
            mark('frame-reduced');assert.equal(reducedMatches,true);assert.deepEqual(reducedPulses,[]);assert.equal(outline,true);
            mark('frame-normal');await page.emulateMedia({reducedMotion:'no-preference'});const normalMatches=await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches),normalPulses=await pulses();assert.equal(normalMatches,false);assert.deepEqual(normalPulses,['automation.r1']);
            mark('frame-keyframes');const keyframes=await numbers.evaluateAll((nodes,expected)=>nodes.length===expected.length&&nodes.every((n,i)=>{const marker=n.closest('.brain-region');if(n.textContent!==expected[i][1]||marker?.dataset.brainKey!==expected[i][0])return false;const a=marker.getAnimations().find(x=>x.animationName==='ps-brain-current-proof-pulse'),f=a?.effect?.getKeyframes()??[];return a?.playState==='running'&&f.some(x=>x.outlineOffset==='3px')&&f.some(x=>x.outlineOffset==='6px');}),[['automation.r1','2']]);assert.equal(keyframes,true);
            mark('frame-receipt');acceptFrame({...record,reduced:{matches:reducedMatches,pulses:reducedPulses,outline},normal:{matches:normalMatches,pulses:normalPulses,keyframes}});
          }
          mark('remaining-return');const oneMapViewRestored=await scene.locator('.brain-drawing').getAttribute('viewBox')===mapView;assert.equal(oneMapViewRestored,true);
          mark('final-owner');const layoutStatus=await page.evaluate(()=>window.layoutReceipt.status());assert.deepEqual(layoutStatus,{drills:1,phase:2,current:true});
          return {...layoutStatus,twoMapViewRestored,oneMapViewRestored};
        }finally{await identity.dispose();}
    }});if(!passed)process.exitCode=1;return;
  }
  const server=http.createServer(async(req,res)=>{
    if(req.url==='/'){res.writeHead(200,{'content-type':'text/html'}).end(selectedFixture);return;}
    if(!Object.hasOwn(files,req.url)){res.writeHead(404).end();return;}
    try {res.writeHead(200,{'content-type':'text/javascript'}).end(await fs.readFile(path.join(source,files[req.url])));}
    catch {res.end();}
  }).listen(0,'127.0.0.1');
  let browser;
  try{
    await once(server,'listening');browser=useChromium?await chromium.launch({executablePath:process.env.PILOTSUITE_CHROMIUM_PATH}):await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
    const page=await browser.newPage({viewport:{width:393,height:852},hasTouch:true});
    const runtimeErrors=[];page.on('pageerror',error=>runtimeErrors.push(error.message));
    await page.goto('http://127.0.0.1:'+server.address().port);
    const narrow=await browser.newPage({viewport:{width:320,height:852},hasTouch:true});
    await narrow.goto('http://127.0.0.1:'+server.address().port);
    const regionMap=narrow.locator('.brain-figure');
    const visibleRegion=narrow.locator('.native-brain-markers button:not([hidden])').first();
    await visibleRegion.focus();
    await regionMap.locator('.brain-zone-hull.is-focused').waitFor();
    assert.equal(await regionMap.locator('.brain-zone-focus').textContent(),await visibleRegion.textContent());
    assert.ok((await visibleRegion.boundingBox()).width>=44);
    const geometry320=()=>regionMap.locator('.brain-zone-hull').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('d')).join(''));
    const regionGeometry=await geometry320();
    await regionMap.press('ArrowRight');
    const changedRegion=await geometry320();
    assert.notEqual(changedRegion,regionGeometry);
    assert.equal(await regionMap.locator('.brain-edge').count(),0);
    assert.equal(await narrow.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await narrow.getByRole('button',{name:'Ansicht zurücksetzen'}).click();
    await narrow.close();

    const scene=page.locator('.brain-figure');
    await scene.locator('.brain-objects g[transform]').first().waitFor({state:'attached'});
    await scene.locator('.native-brain-markers button[data-brain-zone-name]:not([hidden])').first().waitFor();
    const trackpad=await scene.evaluate(stage=>{
      const snapshot=()=>stage.querySelector('.brain-objects').innerHTML;
      const wheel=()=>{const event=new WheelEvent('wheel',{deltaY:-9,ctrlKey:true,cancelable:true,bubbles:true});stage.dispatchEvent(event);return event.defaultPrevented;};
      const gesture=(type,scale)=>{const event=new Event(type,{cancelable:true,bubbles:true});Object.defineProperty(event,'scale',{value:scale});stage.dispatchEvent(event);return event.defaultPrevented;};
      const before=snapshot(),unfocusedConsumed=wheel(),unfocusedSame=snapshot()===before;
      stage.focus({preventScroll:true});
      const wheelConsumed=wheel(),wheelChanged=snapshot()!==before;
      const starting=snapshot();const safariStart=gesture('gesturestart',1),safariDrag=gesture('gesturechange',1.14);
      const safariChanged=snapshot()!==starting;
      const held=snapshot();wheel();
      const noDouble=snapshot()===held;
      gesture('gestureend',1.14);
      return {unfocusedConsumed,unfocusedSame,wheelConsumed,wheelChanged,safariStart,safariDrag,safariChanged,noDouble};
    });
    assert.deepEqual(trackpad,{unfocusedConsumed:false,unfocusedSame:true,wheelConsumed:true,wheelChanged:true,
      safariStart:true,safariDrag:true,safariChanged:true,noDouble:true});
    await page.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();

    const pinch=async(box,spread=true)=>{
      await scene.evaluate((stage,{box,spread})=>{
        const x=box.x+box.width/2,y=box.y+box.height/2;
        // The browser routes real device capture; it has no active contacts
        // for dispatched PointerEvents in this synthetic threshold test.
        stage.setPointerCapture=()=>{};
        const emit=(type,id,dx)=>stage.dispatchEvent(new PointerEvent(type,{
          bubbles:true,pointerType:'touch',pointerId:id,button:0,clientX:x+dx,clientY:y,
        }));
        const from=spread?16:31,to=spread?31:14;
        emit('pointerdown',1,-from);emit('pointerdown',2,from);
        emit('pointermove',1,-to);emit('pointermove',2,to);
        emit('pointerup',1,-to);emit('pointerup',2,to);
      },{box,spread});
    };
    // A pinch on empty map space can adjust the view but must not guess a zone.
    const empty=await scene.evaluate(stage=>{
      const stageBox=stage.getBoundingClientRect();
      const markers=[...stage.querySelectorAll('.native-brain-markers button:not([hidden])')].map(el=>el.getBoundingClientRect());
      return [36,stageBox.width-36].flatMap(dx=>[36,stageBox.height-36].map(dy=>({x:stageBox.x+dx,y:stageBox.y+dy,width:0,height:0})))
        .find(({x,y})=>markers.every(box=>x<box.left-38||x>box.right+38||y<box.top-38||y>box.bottom+38));
    });
    assert.ok(empty,'there is empty space away from all zone markers');
    const beforeEmpty=await scene.locator('.brain-zone-hull').first().getAttribute('d');
    await pinch(empty);
    assert.equal(await page.locator('.brain-panel').getAttribute('data-brain-level'),'overview');
    assert.notEqual(await scene.locator('.brain-zone-hull').first().getAttribute('d'),beforeEmpty,'empty-space pinch still zooms geometrically');
    await page.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();
    const marker=page.locator('.native-brain-markers button:not([hidden])').first();
    await marker.scrollIntoViewIfNeeded();
    const hit=await marker.boundingBox();
    await scene.evaluate(node=>{window.fixtureContinuityStage=node;});
    await scene.evaluate((stage,{x,y})=>{
      stage.setPointerCapture=()=>{};
      window.emitPinch=(type,id,dx)=>stage.dispatchEvent(new PointerEvent(type,{
        bubbles:true,pointerType:'touch',pointerId:id,button:0,clientX:x+dx,clientY:y,
      }));
      emitPinch('pointerdown',1,-16);emitPinch('pointerdown',2,16);
      emitPinch('pointermove',1,-21);emitPinch('pointermove',2,21);
    },{x:hit.x+hit.width/2,y:hit.y+hit.height/2});
    await page.locator('.brain-panel[data-brain-level="zone"]').waitFor();
    assert.equal(await scene.evaluate(node=>node===window.fixtureContinuityStage&&node.isConnected),true);
    const geometry=()=>page.locator('.brain-objects g[transform]').first().getAttribute('transform');
    const beforeMove=await geometry();
    await page.evaluate(()=>{
      emitPinch('pointermove',1,-25);emitPinch('pointermove',2,25);
      emitPinch('pointerup',1,-25);emitPinch('pointerup',2,25);
    });
    assert.notEqual(await geometry(),beforeMove,'same two contacts still drive the zone camera after authorized data arrives');
    const mapRule=page.locator('.native-brain-markers button[data-node-type="rule"]:not([hidden])').first();
    await mapRule.scrollIntoViewIfNeeded();
    const ruleHit=await mapRule.boundingBox();
    await scene.evaluate((stage,{x,y})=>{
      stage.setPointerCapture=()=>{};
      window.emitRulePinch=(type,id,dx)=>stage.dispatchEvent(new PointerEvent(type,{
        bubbles:true,pointerType:'touch',pointerId:id,button:0,clientX:x+dx,clientY:y,
      }));
      emitRulePinch('pointerdown',1,-16);emitRulePinch('pointerdown',2,16);
      emitRulePinch('pointermove',1,-21);emitRulePinch('pointermove',2,21);
    },{x:ruleHit.x+ruleHit.width/2,y:ruleHit.y+ruleHit.height/2});
    await page.locator('.brain-panel[data-brain-level="rule"]').waitFor();
    assert.equal(await scene.evaluate(node=>node===window.fixtureContinuityStage),true);
    const ruleGeometry=await geometry();
    await page.evaluate(()=>{
      emitRulePinch('pointermove',1,-18);emitRulePinch('pointermove',2,18);
      emitRulePinch('pointerup',1,-18);emitRulePinch('pointerup',2,18);
    });
    assert.notEqual(await geometry(),ruleGeometry,'held pinch remains active in the selected rule');
    // Rule maps are leaves: outward zoom changes the camera, not the
    // selected rule. The held gesture above can already be at the camera
    // limit, so establish the deliberate existing reset's distance-5 pose
    // before independently testing the next gesture. No timing-only wait.
    await page.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();
    const ruleLevel=()=>page.locator('.brain-panel').getAttribute('data-brain-level');
    const ruleGeometryAll=()=>scene.locator('.brain-objects g[transform]').evaluateAll(nodes=>
      nodes.map(node=>[node.getAttribute('transform'),node.querySelector('circle')?.getAttribute('r')]));
    assert.equal(await ruleLevel(),'rule');
    assert.equal(await scene.evaluate(node=>node===window.fixtureContinuityStage&&node.isConnected),true);
    const beforeRuleZoomOut=await geometry(),beforeRuleProjection=await ruleGeometryAll();
    const originalBefore=await page.evaluate(()=>({entity:window.originalEntity??null,drills:window.fixtureDrillCount??0}));
    await pinch(await scene.boundingBox(),false);
    assert.equal(await ruleLevel(),'rule');
    assert.notEqual(await geometry(),beforeRuleZoomOut,'outward rule pinch still moves the camera');
    const maxRuleProjection=await ruleGeometryAll();
    assert.notDeepEqual(maxRuleProjection,beforeRuleProjection,'actual projected positions and radii change');
    // This 62→28 span from the reset distance reaches the upper clamp (8).
    // Repeating outward there must neither move the camera nor drill.
    await pinch(await scene.boundingBox(),false);
    assert.equal(await ruleLevel(),'rule');
    assert.deepEqual(await ruleGeometryAll(),maxRuleProjection,'outward at upper clamp is stable');
    // Move back inside the range with a real inward pinch away from any
    // visible marker, not a click or an implicit scope transition.
    const emptyRule=await scene.evaluate(stage=>{
      const stageBox=stage.getBoundingClientRect();
      const markers=[...stage.querySelectorAll('.native-brain-markers button:not([hidden])')].map(el=>el.getBoundingClientRect());
      return [36,stageBox.width-36].flatMap(dx=>[36,stageBox.height-36].map(dy=>({x:stageBox.x+dx,y:stageBox.y+dy,width:0,height:0})))
        .find(({x,y})=>markers.every(box=>x<box.left-38||x>box.right+38||y<box.top-38||y>box.bottom+38));
    });
    assert.ok(emptyRule,'there is empty rule-map space away from all visible markers');
    await pinch(emptyRule);
    assert.equal(await ruleLevel(),'rule');
    const inwardRuleProjection=await ruleGeometryAll();
    assert.notDeepEqual(inwardRuleProjection,maxRuleProjection,'inward rule pinch leaves upper clamp');
    await pinch(await scene.boundingBox(),false);
    assert.equal(await ruleLevel(),'rule');
    assert.notDeepEqual(await ruleGeometryAll(),inwardRuleProjection,'outward again moves inside rule leaf');
    assert.deepEqual(await ruleGeometryAll(),maxRuleProjection,'outward returns exactly to upper clamp');
    assert.deepEqual(await page.evaluate(()=>({entity:window.originalEntity??null,drills:window.fixtureDrillCount??0})),originalBefore,'no scope read or original entity opened by rule pinch');
    assert.equal(await scene.evaluate(node=>node===window.fixtureContinuityStage&&node.isConnected),true);
    console.log('PASS actual rule-camera projection: deliberate reset, outward motion, stable clamp, inward motion, exact outward return; same stage/rule, no scope read/original action');
    // The explicit zone crumb is still the authorized return path.
    await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Testzone 1',exact:true}).click();
    await page.locator('.brain-panel[data-brain-level="zone"]').waitFor();
    await scene.scrollIntoViewIfNeeded();
    await pinch(await scene.boundingBox(),false);
    await page.locator('.brain-panel[data-brain-level="overview"]').waitFor();
    await page.locator('.native-brain-markers button').first().click();
    await page.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();
    const light=page.locator('.native-brain-markers [data-brain-key="light.unlinked"]');
    await light.waitFor();
    assert.equal(await light.locator('.brain-light-badge').isVisible(),false);
    assert.equal(await light.evaluate(el=>getComputedStyle(el,':after').content.includes('💡')),true);
    await page.setViewportSize({width:320,height:780});
    // The WebKit ResizeObserver updates the map after setViewportSize resolves.
    // Wait for that real render; keep the exact 44px and viewport checks below.
    await page.waitForFunction(()=>{
      const svg=document.querySelector('.brain-drawing'),stage=svg?.closest('.brain-figure');
      return window.innerWidth===320&&svg&&stage&&svg.viewBox.baseVal.width<=320&&
        Math.abs(svg.viewBox.baseVal.width-stage.getBoundingClientRect().width)<1;
    });
    const socket=scene.locator('[data-brain-key="switch.fixture_socket"]');
    for(const colorScheme of ['light','dark']){
      await page.emulateMedia({colorScheme});
      assert.equal(await socket.getAttribute('data-node-glyph'),'switch');
      assert.equal(await socket.evaluate(el=>{
        const r=el.getBoundingClientRect(),icon=getComputedStyle(el,':after');
        return icon.content.includes('⏻')&&r.width>=44&&r.left>=0&&r.right<=window.innerWidth;
      }),true);
      assert.equal(await socket.getAttribute('data-light-state'),null);
      assert.equal(await scene.locator('path.brain-running-path').count(),0);
    }
    await page.emulateMedia({colorScheme:'light'});
    await page.setViewportSize({width:393,height:852});
    await page.waitForFunction(()=>Number(document.querySelector('.brain-drawing').getAttribute('viewBox').split(' ')[2])>350);
    const manualSwitch=scene.locator('[data-brain-key="switch.manual_only"]');
    await manualSwitch.waitFor();
    await page.evaluate(()=>window.testSwitch('on',{brightness:199}));
    await manualSwitch.getByText('Ein',{exact:true}).waitFor();
    assert.match(await manualSwitch.getAttribute('aria-label'),/Manuelle Steckdose · Ein$/);
    assert.equal(await scene.locator('path.brain-running-path').count(),0);
    await page.evaluate(()=>window.testSwitch('off'));
    await manualSwitch.getByText('Aus',{exact:true}).waitFor();
    await page.evaluate(()=>window.testSwitch('on',{restored:true}));
    await manualSwitch.locator('.brain-light-badge').waitFor({state:'hidden'});
    console.log('PASS Brain reads an independently assigned manual switch without creating a rule path');

    const lightUpdateViewBox=await page.locator('.brain-drawing').getAttribute('viewBox');
    await page.evaluate(()=>window.testLight('on',{brightness:153}));
    await light.getByText('Ein · 60 %',{exact:true}).waitFor();
    assert.match(await light.getAttribute('aria-label'),/Ein · 60 %$/);
    assert.equal(await page.locator('.brain-verified-live').count(),0);
    await page.evaluate(()=>window.testLight('on',{brightness:undefined}));
    await light.getByText('Ein',{exact:true}).waitFor();
    await page.evaluate(()=>window.testLight('on',{brightness:256}));
    await light.getByText('Ein',{exact:true}).waitFor();
    await page.evaluate(()=>window.testLight('off',{brightness:153}));
    await light.getByText('Aus',{exact:true}).waitFor();
    await page.evaluate(()=>window.testLight('unavailable',{brightness:153}));
    await light.locator('.brain-light-badge').waitFor({state:'hidden'});
    assert.equal(await light.getAttribute('data-light-state'),null);
    assert.equal(await page.locator('.brain-drawing').getAttribute('viewBox'),lightUpdateViewBox);
    const activePaths=page.locator('.brain-active-paths'),activeEdges=page.locator('path.brain-running-path');
    const currentPulseRules=()=>scene.locator('button.brain-region[data-node-type="rule"]').evaluateAll(nodes=>
      nodes.filter(node=>getComputedStyle(node).animationName==='ps-brain-current-proof-pulse').map(node=>node.dataset.brainKey).sort());
    await page.setViewportSize({width:320,height:780});
    const activeStatus=activePaths.getByRole('status');
    const activeCue=page.locator('.brain-active-path-cue');
    await activeCue.waitFor({state:'hidden'});
    await activeStatus.getByText('Kein aktueller Live-Stand verfügbar.').waitFor();
    assert.deepEqual(await currentPulseRules(),[],'timer-only or no current proof has no rule pulse');
    await page.evaluate(()=>window.beginActivePaths());
    await activeStatus.getByText('Aktueller Stand wird geprüft …').waitFor();
    await page.evaluate(()=>window.emptyActivePaths(false));
    await activeStatus.getByText('Derzeit kein laufender Pfad belegt.').waitFor();
    await page.evaluate(()=>window.emptyActivePaths(true));
    await activeStatus.getByText('Kein aktueller Live-Stand verfügbar.').waitFor();
    await page.evaluate(()=>window.testActivePaths());
    await activePaths.waitFor();
    assert.equal(await activePaths.locator('li').count(),2,'same tuple dedupes; off-page rule remains listed');
    await activeCue.getByText('2 belegte, laufende Pfade · Zur Pfadliste',{exact:true}).waitFor();
    await activeCue.press('Enter');
    const activeHeading=activePaths.getByRole('heading',{name:'Belegte, laufende Pfade',exact:true});
    assert(await activeHeading.evaluate(el=>document.activeElement===el));

    const waitingLabel=activePaths.locator('.brain-active-path-waiting');
    assert.equal(await waitingLabel.count(),0,'legacy paths without waiting have no added status');
    for(const colorScheme of ['light','dark']){
      await page.emulateMedia({colorScheme});
      await page.evaluate(()=>window.testActivePaths(60000,true,true));
      const waitingRow=activePaths.locator('.brain-active-path-row').filter({has:page.locator('.brain-active-path-waiting')});
      await waitingRow.getByText('Regel wartet',{exact:true}).waitFor();
      assert.equal(await waitingLabel.count(),1);
      assert.equal(await activePaths.locator('.brain-active-path-row').count(),2);
      assert.match(await waitingRow.locator('.brain-active-path-expiry').innerText(),/Regel wartet · Nachlauf bis/);
      assert.equal(await waitingLabel.evaluate(el=>{
        const r=el.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=window.innerWidth;
      }),true);
    }
    await page.emulateMedia({colorScheme:'light'});
    await page.evaluate(()=>window.testActivePaths(60000,true,'true'));
    assert.equal(await waitingLabel.count(),0,'only literal true can mark a rule waiting');
    await page.evaluate(()=>window.testActivePaths());
    const secondPath=activePaths.locator('.brain-active-path-row').filter({hasText:'Zweite Regel'});
    await secondPath.getByText('Pfad 2 · Nicht im Kartenausschnitt',{exact:true}).waitFor();
    assert.deepEqual(await secondPath.locator('dt').allTextContents(),['Auslöser','Regel','Nachlauf','Licht']);
    assert.deepEqual(await secondPath.locator('dd').allTextContents(),['sensor.fixture_lux','Zweite Regel','timer.running','light.unlinked']);
    const offPageJump=secondPath.getByRole('button',{name:'Regel öffnen: Zweite Regel',exact:true});
    await offPageJump.focus();
    await page.evaluate(()=>window.changeOffPageWaiting());
    assert.equal(await offPageJump.evaluate(el=>el.getRootNode().activeElement===el),true);
    await offPageJump.press('Enter');
    await page.getByText('Regelkarte: Zweite Regel',{exact:true}).waitFor();
    assert.equal(await scene.evaluate(el=>el.getRootNode().activeElement===el),true);
    await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Testzone 1',exact:true}).click();
    await secondPath.getByRole('button',{name:'Regel öffnen: Zweite Regel',exact:true}).waitFor();
    console.log('PASS opens the proven rule directly even outside the current map page');
    assert.ok(Number.isFinite(Date.parse(await secondPath.locator('time').getAttribute('datetime'))));
    assert.equal(await secondPath.evaluate(el=>[...el.querySelectorAll('dd,time')].every(node=>{
      const rect=node.getBoundingClientRect();
      return rect.left>=0&&rect.right<=window.innerWidth&&node.scrollWidth<=node.clientWidth;
    })),true);
    const mapView=await page.locator('.brain-drawing').getAttribute('viewBox');
    await page.evaluate(()=>window.testActivePaths(60000,true));
    const numbers=scene.locator('.brain-live-path-number');
    assert.deepEqual(await numbers.allTextContents(),['1','2']);
    assert.equal(await activeEdges.count(),6);
    for(const motion of ['reduce','no-preference']){
      await page.emulateMedia({reducedMotion:motion});
      assert.deepEqual(await currentPulseRules(),motion==='reduce'?[]:['automation.r0','automation.r1']);
      assert(await numbers.evaluateAll(nodes=>nodes.every(node=>parseFloat(getComputedStyle(node.closest('.brain-region')).outlineWidth)===2)),
        'exact mapped active rule remains outlined without motion');
      if(motion==='no-preference')assert(await numbers.evaluateAll(nodes=>nodes.every(node=>{
        const animation=node.closest('.brain-region').getAnimations().find(a=>a.animationName==='ps-brain-current-proof-pulse');
        const frames=animation?.effect?.getKeyframes()??[];
        return animation?.playState==='running'&&frames.some(frame=>frame.outlineOffset==='3px')&&frames.some(frame=>frame.outlineOffset==='6px');
      })),'actual mapped rule pulse uses distinct non-color outline positions');
    }
    await activePaths.locator('.brain-active-path-row').filter({hasText:'Zweite sichtbare Laufregel'})
      .getByText('Pfad 2',{exact:true}).waitFor();
    assert.equal(await numbers.evaluateAll(nodes=>nodes.every(node=>{
      const r=node.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=window.innerWidth;
    })),true);
    // Original compact/off-page fixture has no full caption contract.
    // Preserve its direct badge and current proof checks at both widths.
    for(const viewportWidth of [1280,320]){
      await page.setViewportSize({width:viewportWidth,height:780});
      await page.waitForFunction(width=>window.innerWidth===width&&Math.abs(document.querySelector('.brain-drawing').viewBox.baseVal.width-document.querySelector('.brain-figure').getBoundingClientRect().width)<1,viewportWidth);
      assert.deepEqual(await numbers.allTextContents(),['1','2']);
      assert.deepEqual(await numbers.evaluateAll(readCompactMarkerGeometry),[
        {id:'automation.r0',number:'1',direct:true,fit:true},
        {id:'automation.r1',number:'2',direct:true,fit:true}
      ]);
      assert.deepEqual(await currentPulseRules(),['automation.r0','automation.r1']);
    }
    assert.equal(await page.locator('.brain-drawing').getAttribute('viewBox'),mapView);
    await page.evaluate(()=>window.testLight('off'));
    assert.deepEqual(await numbers.allTextContents(),['2'],'the remaining path retains its number');
    assert.deepEqual(await currentPulseRules(),['automation.r1'],'invalidated rule stops pulsing, remaining proof stays');
    await activePaths.locator('.brain-active-path-row').getByText('Pfad 2',{exact:true}).waitFor();
    for(const viewportWidth of [1280,320]){
      await page.setViewportSize({width:viewportWidth,height:780});
      await page.waitForFunction(width=>window.innerWidth===width&&Math.abs(document.querySelector('.brain-drawing').viewBox.baseVal.width-document.querySelector('.brain-figure').getBoundingClientRect().width)<1,viewportWidth);
      assert.deepEqual(await numbers.allTextContents(),['2']);
      assert.deepEqual(await numbers.evaluateAll(readCompactMarkerGeometry),[{id:'automation.r1',number:'2',direct:true,fit:true}]);
      assert.deepEqual(await currentPulseRules(),['automation.r1']);
    }
    assert.equal(await page.locator('.brain-drawing').getAttribute('viewBox'),mapView);
    const branchCues=activePaths.locator('.brain-active-path-branch-cue');
    for(const colorScheme of ['light','dark']){
      await page.emulateMedia({colorScheme});
      await page.evaluate(()=>window.testBranchContext('action/0/then/1','action/0/choose/3/sequence/2'));
      assert.deepEqual(await branchCues.allTextContents(),['Aktion 1 · Dann 2','Aktion 1 · Auswahl 4 · Schritt 3']);
      assert.equal(await activePaths.locator('.brain-active-path-exact-step').count(),0,'no timer-step caption without exact timer receipt');
      const jump=activePaths.getByRole('button',{name:'Zu Schritt 2: light.unlinked',exact:true});
      assert.equal(await jump.getAttribute('aria-description'),'Aktion 1 · Dann 2');
      await jump.press('Shift+Tab');
      await page.keyboard.press('Tab');
      const marker=await jump.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return {fits:r.height>=44&&r.left>=0&&r.right<=window.innerWidth,focus:getComputedStyle(el).outlineStyle};
      });
      assert.deepEqual(marker,{fits:true,focus:'solid'});
      assert.equal(await branchCues.evaluateAll(nodes=>nodes.every(el=>el.getBoundingClientRect().right<=window.innerWidth)),true);
    }
    await page.emulateMedia({colorScheme:'light'});
    await page.evaluate(()=>window.testBranchContext('action/1','action/0/else/2'));
    assert.equal(await branchCues.count(),0,'flat and unsupported branches do not get a branch cue');
    assert.deepEqual(await activePaths.locator('.brain-active-path-exact-step').allTextContents(),['Aktion 2']);
    assert.equal(await activePaths.getByRole('button',{name:'Zu Schritt 2: light.unlinked',exact:true}).count(),1);
    await page.evaluate(()=>window.clearActivePaths());
    await page.evaluate(()=>window.testActivePaths(60000,true));
    await page.evaluate(()=>window.testLight('off'));
    const shared=activePaths.locator('.brain-active-path-shared-timer');
    const steps=activePaths.locator('.brain-active-path-output-step');
    assert.equal(await steps.count(),0,'legacy payloads do not get an inferred step');
    for(const colorScheme of ['light','dark']){
      await page.emulateMedia({colorScheme});
      await page.evaluate(()=>window.clearActivePaths());
      await page.evaluate(()=>window.testActivePaths(60000,'shared',false,[2,5]));
      assert.deepEqual(await steps.allTextContents(),['Schritt 2','Schritt 5']);
      const paths=activePaths.locator('.brain-active-path-row');
      assert.deepEqual(await paths.locator('.brain-active-path-identity strong').allTextContents(),['Pfad 1','Pfad 2']);
      assert.deepEqual(await paths.locator('dd:last-child').allTextContents(),[
        'sensor.fixture_lux','Sichtbare Laufregel','timer.running','light.unlinked Schritt 2',
        'sensor.fixture_lux','Sichtbare Laufregel','timer.running','light.other_light Schritt 5',
      ]);
      assert.equal(await steps.evaluateAll(nodes=>nodes.every(node=>{
        const r=node.getBoundingClientRect();return r.left>=0&&r.right<=window.innerWidth&&node.scrollWidth<=node.clientWidth;
      })),true);
    }
    await page.emulateMedia({colorScheme:'light'});
    await page.evaluate(()=>window.testActivePaths(60000,'shared',false,['2',6]));
    assert.equal(await steps.count(),0,'invalid or non-integer step numbers remain hidden');
    await page.evaluate(()=>window.clearActivePaths());
    await page.evaluate(()=>window.testActivePaths(60000,true));
    await page.evaluate(()=>window.testLight('off'));

    assert.equal(await shared.count(),0,'different rules do not imply shared ownership');
    for(const colorScheme of ['light','dark']){
      await page.emulateMedia({colorScheme});
      await page.evaluate(()=>window.clearActivePaths());
      await page.evaluate(()=>window.testActivePaths(60000,'shared'));
      await shared.first().getByText('Gemeinsamer Nachlauf',{exact:true}).waitFor();
      assert.equal(await shared.count(),2);
      assert.equal(await activePaths.locator('.brain-active-path-row').count(),2);
      assert.equal(await shared.evaluateAll(rows=>rows.every(node=>{
        const r=node.getBoundingClientRect();return r.left>=0&&r.right<=window.innerWidth&&node.scrollWidth<=node.clientWidth;
      })),true);
      await page.evaluate(()=>window.testLight('off'));
      assert.equal(await shared.count(),0,'an invalidated output cannot leave a shared-timer label behind');
      assert.equal(await activePaths.locator('.brain-active-path-row').count(),1);
      await activePaths.locator('.brain-active-path-row').getByText('Pfad 2',{exact:true}).waitFor();
      await page.evaluate(()=>window.testLight('on'));
      assert.equal(await shared.count(),0,'manual reactivation does not reconstruct proof');
    }
    await page.emulateMedia({colorScheme:'light'});
    await page.evaluate(()=>window.clearActivePaths());

    await page.evaluate(()=>window.testActivePaths());
    await page.setViewportSize({width:393,height:852});
    assert.equal(await activeEdges.count(),3);
    assert.equal(await scene.getAttribute('data-active-light-paths'),'');
    // The animation redraws each SVG path. Read both sets in one snapshot
    // rooted at the stable canvas, not through handles to individual paths.
    const edgeStyles=await scene.evaluate(el=>({
      active:[...el.querySelectorAll('path.brain-running-path')].map(edge=>getComputedStyle(edge).opacity),
      configured:[...el.querySelectorAll('path.brain-configured-edge')].map(edge=>getComputedStyle(edge).opacity),
    }));
    const layers=await scene.evaluate(el=>[...el.querySelectorAll('path.brain-running-path,path.brain-configured-edge')]
      .map(edge=>edge.classList.contains('brain-running-path')));
    assert.ok(layers.includes(false),'fixture includes visibly configured and running paths together');
    assert.deepEqual(layers.slice(-3),[true,true,true],'running paths paint after configured paths');
    assert.deepEqual(edgeStyles.active,['1','1','1']);
    assert.ok(edgeStyles.configured.some(opacity=>opacity&&Number(opacity)<1),JSON.stringify(edgeStyles));
    // A user must be able to tell the two paths apart without their hue.
    const cues=await scene.evaluate(el=>{
      const style=selector=>getComputedStyle(el.querySelector(selector));
      const live=style('path.brain-running-path'),configured=style('path.brain-configured-edge');
      return {liveWidth:parseFloat(live.strokeWidth),configuredWidth:parseFloat(configured.strokeWidth),
        liveDash:live.strokeDasharray,configuredDash:configured.strokeDasharray};
    });
    assert.ok(cues.liveWidth>cues.configuredWidth,'live path remains visibly thicker');
    assert.notEqual(cues.liveDash,cues.configuredDash,'line patterns differ independently of color');

    await page.evaluate(()=>window.testLight('off'));
    await activePaths.locator('.brain-active-path-row').first().waitFor({state:'hidden'});
    assert.equal(await activeEdges.count(),0);
    assert.equal(await numbers.count(),0);
    assert.equal(await scene.getAttribute('data-active-light-paths'),null);
    assert.deepEqual(await currentPulseRules(),[],'removed active proof stops every new rule pulse');
    await page.evaluate(()=>window.testLight('on'));
    assert.equal(await activeEdges.count(),0,'unrelated light on cannot restore invalidated proof');
    await page.evaluate(()=>window.testActivePaths());
    await activePaths.waitFor();
    await page.evaluate(()=>window.testLight('on',{brightness:204},'fixture_manual_context'));
    await activePaths.locator('.brain-active-path-row').first().waitFor({state:'hidden'});
    await page.evaluate(()=>window.testLight('on',{},'fixture_rule'));
    assert.equal(await activeEdges.count(),0,'even a matching context cannot resurrect an invalidated receipt');
    await page.evaluate(()=>window.testActivePaths(1300));
    await activePaths.waitFor();
    await activePaths.locator('.brain-active-path-row').first().waitFor({state:'hidden',timeout:3500});
    assert.equal(await activeEdges.count(),0,'lease expires without a state event');
    assert.deepEqual(await currentPulseRules(),[],'expired proof cannot pulse');
    console.log('PASS current proof mapped rule pulse: exact two rules only; reduced-motion static, timer-only/invalidated/expired no stale pulse');
    await page.evaluate(()=>window.testActivePaths());
    await activePaths.waitFor();
    await page.evaluate(()=>window.clearActivePaths());
    await activePaths.locator('.brain-active-path-row').first().waitFor({state:'hidden'});
    const lane=page.locator('.brain-verified-lane');
    await lane.waitFor({state:'hidden'});
    await page.evaluate(()=>window.testVerifiedReceipt(true));
    await lane.getByRole('heading',{name:'Letzte belegte Läufe'}).waitFor();
    assert.match(await lane.innerText(),/sensor\.fixture_lux → Nachlaufregel → Regelschritt 10 → Ziel aus Regelspur: light\.output_1/);
    assert.match(await lane.innerText(),/Gerätebefehl und Wirkung sind nicht belegt/);
    assert.equal(await page.locator('.brain-panel').getAttribute('data-brain-level'),'zone');
    await page.evaluate(()=>window.testVerifiedReceipt(false));
    assert.doesNotMatch(await lane.innerText(),/Neu bestätigt/);
    const context=page.locator('.brain-rule-receipt-note');
    for(const width of [1280,320]){
      await page.setViewportSize({width,height:852});
      assert.equal(await page.evaluate(()=>window.openReceiptRule(false)),true);
      const dated=await page.evaluate(()=>new Date('2026-12-24T23:59:55Z').toLocaleString('de-DE',{dateStyle:'short',timeStyle:'medium'}));
      await context.getByText('Historische Regelspur · Laufbeginn '+dated+' · Kein Nachweis für den aktuellen Gerätezustand.',{exact:true}).waitFor();
      assert((await lane.innerText()).includes(dated),'same exact historical run date and time also appear in the existing receipt lane');
      await page.locator('.brain-drawing .brain-verified-history').first().waitFor();
      const legend=page.getByRole('region',{name:'Legende der Karte'});
      await legend.getByText('Historisch belegter Regelweg',{exact:true}).waitFor();
      assert.equal(await legend.locator('.brain-legend-verified').isVisible(),false);
      const oldDash=await page.locator('.brain-drawing .brain-verified-history').first().evaluate(el=>getComputedStyle(el).strokeDasharray);
      assert.notEqual(oldDash,'none');
      assert.equal(await page.locator('.brain-verified-live').count(),0);
      assert.ok(await context.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      assert.deepEqual(await currentPulseRules(),[],'historical trace is not a current path pulse');
      console.log('PASS current proof historical sentinel '+width+': no current rule pulse from dated trace');
      assert.equal(await page.evaluate(()=>window.openReceiptRule(true)),true);
      await context.getByText('Neu bestätigt · Kein Nachweis für den aktuellen Gerätezustand.',{exact:true}).waitFor();
      assert.ok(await page.locator('.brain-verified-live').count()>0);
      await legend.getByText('Neu bestätigter Regelweg',{exact:true}).waitFor();
      assert.equal(await legend.locator('.brain-legend-verified-history').isVisible(),false);
      const newDash=await page.locator('.brain-drawing path.brain-verified-edge.brain-verified-live').first().evaluate(el=>getComputedStyle(el).strokeDasharray);
      assert.notEqual(newDash,oldDash);
      await page.evaluate(()=>window.clearVerifiedReceipt());
      await context.waitFor({state:'hidden'});
      assert.equal(await legend.locator('.brain-legend-verified').isVisible(),false);
      assert.equal(await legend.locator('.brain-legend-verified-history').isVisible(),false);
    }
    await page.setViewportSize({width:393,height:852});
    await page.getByRole('button',{name:'Testzone 1',exact:true}).click();
    await page.evaluate(()=>window.testManyReceipts());
    await lane.getByText(/binary_sensor.fixture_motion → Zweite Regel → Regelschritt 1/).waitFor();
    assert.equal(await lane.locator('li').count(),2);
    assert.doesNotMatch(await lane.innerText(),/Neu bestätigt/);
    await page.evaluate(()=>window.clearVerifiedReceipt());
    await page.evaluate(()=>window.testVerifiedReceipt(true,'binary_sensor.room_b'));
    await lane.waitFor({state:'hidden'});
    await page.evaluate(()=>window.testVerifiedReceipt(true,'binary_sensor.room_a','action/99'));
    await lane.waitFor({state:'hidden'});
    await page.evaluate(()=>window.clearVerifiedReceipt());
    const quickMarker=page.locator('.native-brain-markers button[data-brain-key="sensor.fixture_lux"]');
    assert.equal(await quickMarker.getAttribute('data-node-glyph'),'sensor');
    assert.match(await quickMarker.getAttribute('aria-label'),/^Helligkeit.*: Verlauf anzeigen$/);
    assert.match(await quickMarker.evaluate(el=>getComputedStyle(el,':after').content),/◉/);
    const before=await page.locator('.brain-drawing').getAttribute('viewBox');
    await quickMarker.focus();
    await page.getByRole('tooltip').getByText('Verlauf der letzten sechs Stunden').waitFor();
    assert.equal(await page.evaluate(()=>window.quickLoad),1);
    await quickMarker.press('Escape');
    await page.getByRole('tooltip').waitFor({state:'hidden'});
    await quickMarker.press('Enter');
    const pinnedReading=page.getByRole('region',{name:'Verlauf: Helligkeit',exact:true});
    await pinnedReading.getByText('Verlauf der letzten sechs Stunden').waitFor();
    assert.equal(await page.evaluate(()=>window.originalEntity),undefined,'original-backed marker opens history, not HA more-info');
    assert.equal(await page.locator('.brain-panel').getAttribute('data-brain-level'),'zone');
    assert.equal(await page.locator('.brain-drawing').getAttribute('viewBox'),before);
    await quickMarker.tap();
    await pinnedReading.waitFor({state:'hidden'});
    const panel=page.locator('.brain-panel'), region=page.getByRole('region',{name:'Aktive Timer dieser Zone'});
    const later=page.getByRole('button',{name:'Weitere Automationen',exact:true});
    await later.waitFor();await later.focus();
    await page.evaluate(()=>window.testTimer('paused'));
    assert.equal(await region.count(),0);
    await page.evaluate(()=>window.testTimer('active',{assumed_state:true}));
    assert.equal(await region.count(),0);
    await page.evaluate(()=>window.testTimer('active'));
    await region.waitFor();
    assert.equal(await later.evaluate(el=>document.activeElement===el),true);
    assert.equal(await page.locator('[data-brain-key="automation.after_hours"]').count(),0);
    const firstJump=region.getByRole('button',{name:'Zu Nachlaufregel · Schritt 10 · Nachlaufzeit'});
    const nextJump=region.getByRole('button',{name:'Zu Zweite Regel · timer.second'});
    const feedback=panel.locator('.brain-timer-feedback');
    await page.setViewportSize({width:320,height:780});
    assert.equal(await firstJump.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.height>=44&&r.left>=0&&r.right<=window.innerWidth&&getComputedStyle(el.parentElement).display==='grid';
    }),true,'timer rule links fit a narrow viewport and remain touch-sized');
    assert.equal(await region.locator('.brain-timer-end').textContent(),'Endzeit nicht gemeldet');
    const countdown=region.locator('.brain-timer-countdown');
    assert.equal(await countdown.isVisible(),false);
    await page.evaluate(()=>window.testTimer('active',{finishes_at:new Date(Date.now()+2200).toISOString()}));
    await countdown.waitFor({state:'visible'});
    assert.match(await countdown.textContent(),/^Noch 0:0[1-3]$/);
    await countdown.getByText('Endzeit erreicht · Statusmeldung ausstehend').waitFor();
    assert.equal(await region.count(),1,'the browser timer never pretends that HA changed state');
    // Simulate a suspended view by moving only the clock read by the UI and
    // delivering the visibility/state events. No HA server reconnect is implied.
    await page.evaluate(()=>{
      const now=Date.now(),read=Date.now;
      let hidden=true;
      Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
      window.jumpTimerClock=delta=>{Date.now=()=>now+delta;};
      window.setTimerPageHidden=value=>{
        hidden=value;
        document.dispatchEvent(new Event('visibilitychange'));
      };
      window.clearTimerClock=()=>{Date.now=read;delete document.hidden;};
      window.testTimer('active',{finishes_at:new Date(now+2500).toISOString()});
      window.testLight('on',{brightness:128});
      window.setTimerPageHidden(true);
      window.jumpTimerClock(15000);
      window.setTimerPageHidden(false);
    });
    assert.match(await countdown.textContent(),/^Endzeit erreicht/);
    const retainedLamp=page.locator('.native-brain-markers [data-brain-key="light.unlinked"]');
    assert.equal(await retainedLamp.getAttribute('data-light-state'),'on','expiry is not lamp state');
    await page.evaluate(()=>window.testTimer('active',{finishes_at:new Date(Date.now()+65000).toISOString()}));
    assert.equal(await countdown.textContent(),'Noch 1:05','fresh extension replaces expired text without a click');
    await page.evaluate(()=>{
      window.setTimerPageHidden(true);
      window.jumpTimerClock(120000);
      window.testTimer('idle');
      window.setTimerPageHidden(false);
      window.clearTimerClock();
    });
    assert.equal(await region.count(),0,'a fresh cancellation received while hidden stays cancelled');
    assert.equal(await retainedLamp.getAttribute('data-light-state'),'on');
    await page.evaluate(()=>window.testTimer('active'));
    assert.equal(await countdown.isVisible(),false);
    await page.setViewportSize({width:393,height:852});
    await page.evaluate(()=>window.testTimer('active',{},'second'));
    await region.getByText('Home Assistant meldet diese Timer als aktiv. Welcher Regelschritt sie gestartet hat, ist daraus nicht ersichtlich.',{exact:true}).waitFor();
    assert.equal(await region.locator('li+li').evaluate(el=>getComputedStyle(el).borderTopStyle),'solid');
    const timerNames=()=>region.locator('.brain-timer-label').allTextContents();
    assert.deepEqual(await timerNames(),['Nachlaufzeit','timer.second'],'unreported end times retain their original order');
    await firstJump.focus();
    await page.evaluate(()=>window.testTimer('active',{finishes_at:'2040-01-02T09:10:00Z'},'second'));
    assert.deepEqual(await timerNames(),['timer.second','Nachlaufzeit'],'reported end appears before unknown');
    await page.evaluate(()=>window.testTimer('active',{finishes_at:'2040-01-02T09:08:00Z'}));
    assert.deepEqual(await timerNames(),['Nachlaufzeit','timer.second'],'next reported end comes first');
    assert.equal(await firstJump.evaluate(el=>document.activeElement===el),true,'live reordering preserves keyboard focus');
    await page.evaluate(()=>window.testTimer('idle'));
    assert.equal(await nextJump.evaluate(el=>document.activeElement===el),true);
    assert.equal(await feedback.textContent(),'Nachlaufzeit · Nachlauf nicht mehr aktiv.');
    await page.evaluate(()=>window.testTimer('unknown',{},'second'));
    assert.equal(await panel.locator('.brain-index summary').evaluate(el=>document.activeElement===el),true);
    assert.equal(await feedback.textContent(),'timer.second · Aktiver Nachlauf nicht mehr bestätigt.');
    await page.evaluate(()=>window.testTimer('active'));
    await firstJump.focus();
    assert.equal(await feedback.textContent(),'');
    await later.focus();
    await page.evaluate(()=>window.testTimer('idle'));
    assert.equal(await later.evaluate(el=>document.activeElement===el),true);
    assert.equal(await feedback.textContent(),'');
    await page.evaluate(()=>window.testTimer('active'));
    const earlyJump=region.getByRole('button',{name:'Zu Nachlaufregel · Schritt 1 · Nachlaufzeit'});
    await earlyJump.click();
    await page.getByText('Regelschritte 1–8 von 10').waitFor();
    await firstJump.click();
    const conditions=page.getByRole('region',{name:'Konfigurierte Bedingungen'});
    await conditions.getByText('Grenzwert · sensor.fixture_lux · unter 24 lx',{exact:true}).waitFor();
    await conditions.getByText('Schritt 1 · Auswahl 1',{exact:true}).waitFor();
    assert.doesNotMatch(await conditions.textContent(),/action\//);
    await conditions.getByText('Mindestens eine muss zutreffen (ODER)',{exact:true}).waitFor();
    await conditions.getByText('Zustand · binary_sensor.fixture_presence · Ein',{exact:true}).waitFor();
    await conditions.getByText(/Kein Nachweis/).waitFor();
    const conditionPin=panel.locator('[data-condition-marker="configured"]');
    assert.equal(await conditionPin.count(),1,'one badge is attached to the existing rule node, with no sequenced condition node');
    await conditionPin.focus();
    await conditionPin.press('Enter');
    assert.equal(await conditions.evaluate(el=>document.activeElement===el),true);
    assert.equal(await panel.getAttribute('data-brain-level'),'rule');
    const conditionListButton=panel.locator('.native-brain-list').getByRole('button',{name:/Konfigurierte Bedingungen anzeigen/});
    await panel.locator('.brain-index summary').click();
    await conditionListButton.press('Enter');
    assert.equal(await conditions.evaluate(el=>document.activeElement===el),true);
    assert.equal(await page.locator('path.brain-verified-live').count(),0);


    assert.equal(await panel.getAttribute('data-brain-level'),'rule');
    await page.getByText('Regelschritte 9–10 von 10').waitFor();
    const density=panel.locator('.brain-density-note');
    assert.match(await density.textContent(),/Ausschnitt.*Ziele: 4/);
    await density.waitFor({state:'visible'});
    assert.equal(await panel.locator('[data-node-type="output"]').count(),8);
    assert.equal(await panel.locator('[data-brain-key="timer.after_hours"]').getAttribute('data-node-glyph'),'timer');
    assert.equal(await panel.locator('[data-brain-key="branch:action/9"]').getAttribute('data-node-glyph'),'rule');
    assert.equal(await panel.locator('[data-brain-key="timer.after_hours"]').count(),1,
      'a timer is not displaced by the first eight configured light targets');
    await page.locator('path.brain-timer-active').first().waitFor({state:'visible'});
    await page.evaluate(()=>window.testTimer('idle'));
    await page.locator('path.brain-timer-active').first().waitFor({state:'detached'});
    await region.waitFor({state:'hidden'});
    await page.evaluate(()=>window.testTimer('active'));
    await region.waitFor();
    await page.getByRole('button',{name:'Gesamtübersicht',exact:true}).click();
    await page.locator('.native-brain-markers button').nth(1).click();
    assert.equal(await panel.getAttribute('data-brain-level'),'zone');
    assert.equal(await region.count(),0,'active state does not borrow a timer from a different zone');
    await density.waitFor({state:'hidden'});
    await page.setViewportSize({width:320,height:780});
    for(const dark of [false,true]){
      await page.emulateMedia({colorScheme:dark?'dark':'light'});
      await page.evaluate(dark=>{
        document.documentElement.style.setProperty('--primary-color',dark?'#7fdbc5':'#006c61');
        document.documentElement.style.setProperty('--secondary-background-color',dark?'#273a44':'#eef4f7');
      },dark);
      await page.keyboard.press('Tab');
      await page.evaluate(()=>window.openLongSensorHistory());
      const heading=panel.getByRole('heading',{name:/TemperaturSensorMitEinemSehrLangen/});
      await heading.waitFor();
      assert.equal(await panel.getAttribute('data-brain-level'),'sensor');
      assert.equal(await heading.evaluate(el=>{
        const r=el.getBoundingClientRect(),s=getComputedStyle(el);
        return el.getRootNode().activeElement===el&&s.outlineStyle==='solid'&&s.outlineWidth==='2px'&&
          r.left>=0&&r.right<=window.innerWidth&&el.scrollWidth<=el.clientWidth;
      }),true,'native direct sensor history focuses the wrapped exact sensor heading');
      await page.getByText('Aufgezeichneter Verlauf',{exact:true}).waitFor();
    }
    assert.deepEqual(runtimeErrors,[]);
    if(usePackagedApp)console.log('PASS packaged App mirror: exact isolated mounted Brain visual fixture (not owning-app ingress).');
    console.log('PASS '+(useChromium?'Chromium':'WebKit')+': active timer across rule pages, correct action branch, focus recovery on targeted expiry, idle removes the edge, another zone has no borrowed timer.');
  }finally{await browser?.close();server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
