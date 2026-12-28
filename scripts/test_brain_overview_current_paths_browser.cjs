'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
// Exercise the exact packaged socket request/result/close seam, not a second timeout model.
const ws=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const transport={call:ws.slice(ws.indexOf('  function call(message,registryHook=null){'),ws.indexOf('  function watchHabitusRegistry(invalidate){')),
 result:ws.split('\n').find(line=>line.includes("m.type==='result'&&pending.has(m.id)")),
 close:ws.split('\n').find(line=>line.includes('for(const slot of pending.values())')),
 timing:ws.match(/const nativeBootstrapTimeout=\d+,nativeRequestTimeout=\d+;/)?.[0]};
assert.ok(transport.call.includes('function call(')&&transport.result&&transport.close&&transport.timing);
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});const identityFailures=[];try{
 for(const app of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets=app?{'zone.js':'zone-v27.js','brain-v7.js':'brain-v7.js','brain-scene-v5.js':'brain-scene-v5.js'}:{'zone.js':'zone.js','brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
  await page.route('http://overview-path.fixture/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<script src="/zone.js"></script>'});});
  await page.route(url=>url.hostname!=='overview-path.fixture',route=>route.abort());await page.goto('http://overview-path.fixture/');
  await page.clock.install();
  await page.evaluate(({app,transport})=>{
    const anchors=['binary_sensor.one','binary_sensor.two','binary_sensor.unknown'];
    const stamp=new Date().toISOString(),expires=new Date(Date.now()+3600000).toISOString();
    const states=Object.fromEntries(anchors.map(entity=>[entity,{entity_id:entity,state:'on',attributes:{}}]));
    const paths=['one','two'].map(key=>{
      const timer='timer.'+key,output='light.'+key,context='ctx-'+key;
      states[timer]={entity_id:timer,state:'active',last_updated:stamp,context:{id:context},attributes:{finishes_at:expires}};
      states[output]={entity_id:output,state:'on',last_updated:stamp,context:{id:context},attributes:{}};
      return {timer,output,finishes_at:expires,timer_updated:stamp,output_updated:stamp,timer_context:context,output_context:context};
    });
    const good={schema:'pilotsuite/overview-active-paths/1',zones:[
      {anchor:anchors[0],status:'observed',paths:[paths[0]]},
      {anchor:anchors[1],status:'observed',paths:[paths[1]]},
      {anchor:anchors[2],status:'unverified',paths:[]}]};
    window.good=good;window.anchors=anchors;window.commands=[];window.pending=[];window.gate=false;
    const panel=document.createElement('ps-zone-action');window.fixture=panel;panel.start=()=>{};panel.offline=false;if(app)panel.dataset.pilotAppShell='true';
    window.watches=new Map();window.watchBlocked=false;window.subscribeCount=0;window.unsubscribeCount=0;
    const subscribe=(callback,type)=>{
      if(watchBlocked)return Promise.reject(Error('denied'));
      const key=++subscribeCount;watches.set(key,{callback,type});
      return Promise.resolve(()=>{if(watches.delete(key))unsubscribeCount++;});
    };
    const connection=Object.assign(new EventTarget(),{connected:true,subscribeEvents:subscribe});
    panel.ha={watchCameraRegistry:callback=>{
      const actor=panel.ha?.user?.id,watchConnection=panel.ha?.connection,stops=[];let stopped=false,confirmed=false;
      const ownerCurrent=()=>panel.isConnected&&typeof actor==='string'&&!!actor&&panel.ha?.user?.id===actor&&
        panel.ha.user.is_admin===true&&panel.ha.connection===watchConnection&&watchConnection===connection&&
        connection.connected===true&&panel.ha.panelContract?.legacy!==true&&!document.hidden;
      const stop=()=>{if(stopped)return;stopped=true;stops.splice(0).forEach(stop=>stop());};
      const current=()=>{if(stopped)return false;if(!ownerCurrent()){stop();return false;}return confirmed;};
      const ready=Promise.all(['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'].map(type=>subscribe(event=>callback(type,event.data),type).then(stop=>{if(stopped)stop();else stops.push(stop);}))).then(()=>{
        if(stopped||!ownerCurrent()){stop();return false;}confirmed=true;return true;
      },()=>{stop();return false;});
      return {ready,current,stop};
    },user:{id:'fixture-actor',is_admin:true},connection,states,panelContract:{legacy:false}};
    const raw=(message,resolve,reject)=>{
      const {type,id,...args}=message,op=type.replace('pilotsuite_single_action/','');
      commands.push([op,args]);
      if(op==='workspace')return resolve(args.anchor?{zone:'One',presence:'on',members:[],sensors:{items:[]}}:
        {zones:anchors.map((anchor,index)=>({anchor,name:['One','Two','Unknown'][index],state:'on'})),overview_active_paths_ready:gate});
      if(op==='brain_topology')return resolve({rules:[]});
      if(op==='brain_overview_active_paths')return pending.push({resolve,reject});
      if(op==='fixture_generic_timeout')return;
      throw Error('unexpected operation '+op);
    };
    if(app){
      // Actual production socket call and result/close branches in an inert transport harness.
      const build=new Function('conn','raw',`let serial=0,subscribeId=null;const pending=new Map(),registryHooks=new Map();
        const nativeBootstrapTypes=new Set();${transport.timing}
        const socket={send(payload){const m=JSON.parse(payload);raw(m,
          result=>receive({type:'result',id:m.id,success:true,result}),
          error=>receive({type:'result',id:m.id,success:false,error:{message:error.message}}));}};
        ${transport.call}
        function receive(m){${transport.result}}
        function close(){${transport.close};pending.clear();registryHooks.clear();}
        return {call,close,size:()=>pending.size};`);
      const actual=build(connection,raw);window.transportPending=actual.size;
      panel.ha.callWS=actual.call;connection.addEventListener('disconnected',actual.close);
    }else panel.ha.callWS=message=>new Promise((resolve,reject)=>raw(message,resolve,reject));
    document.body.append(panel);window.open=()=>panel.showNativeBrain();void window.open();
  },{app,transport});
  const statuses=page.locator('.brain-overview-current-path:visible');
  const markers=page.locator('[data-overview-current-path]');
  const reads=()=>page.evaluate(()=>commands.filter(([op])=>op==='brain_overview_active_paths'));
  const ready=()=>page.waitForFunction(()=>pending.length===1);
  const resolve=(kind='good')=>page.evaluate(kind=>{
    const p=pending.shift(),report=JSON.parse(JSON.stringify(good));
    if(kind==='deny'){p.reject(Error('denied'));return;}
    if(kind==='partial')report.zones.pop();
    if(kind==='overflow')report.zones[0].paths=Array(65).fill(report.zones[0].paths[0]);
    if(kind==='foreign')report.zones[2].anchor='binary_sensor.forbidden';
    if(kind==='zero')report.zones[1].paths=[];
    p.resolve(report);
  },kind);
  async function reopen(){
    await page.evaluate(()=>void window.open());await page.clock.runFor(100);
    if(!await page.evaluate(()=>pending.length))await page.clock.runFor(15000);
    await ready();
  }
  await page.getByText('Karte aller Habituszonen',{exact:true}).waitFor();await page.clock.runFor(100);
  assert.equal((await reads()).length,0);assert.equal(await statuses.count(),0);
  await page.evaluate(()=>{gate=true;});await reopen();
  assert.deepEqual(await reads(),[['brain_overview_active_paths',{anchors:['binary_sensor.one','binary_sensor.two','binary_sensor.unknown']}]]);
  await resolve();await page.getByText('1 belegter aktueller Pfad',{exact:true}).first().waitFor();
  assert.equal(await markers.count(),2);assert.equal(await statuses.getByText('Aktive Pfade nicht bestätigt',{exact:true}).count(),1);
  const legend=page.getByRole('region',{name:'Legende der Karte'});
  const outline=legend.getByText('Umrandeter Zonenpunkt · belegter aktueller Pfad',{exact:true});
  const noEdges=legend.getByText('Keine Verbindungen in diesem Kartenausschnitt eingezeichnet.',{exact:true});
  assert.equal(await outline.isVisible(),true,'a visible current-path outline must be explained in the map legend');
  assert.equal(await noEdges.isVisible(),false,'the overview must not suggest no visualization while proof outlines are drawn');
  assert.equal(await legend.getByText('Historisch belegter Regelweg',{exact:true}).isVisible(),false);
  for(const [theme,surface,accent] of [
    ['light','#ffffff','#006c61'],['dark','#171f2d','#63dcce'],
  ]){
    await page.emulateMedia({colorScheme:theme});
    await page.evaluate(([surface,accent])=>{
      fixture.style.setProperty('--card-background-color',surface);
      fixture.style.setProperty('--primary-color',accent);
    },[surface,accent]);
    const sample=legend.locator('[data-legend-kind=overview-current] .brain-legend-sample');
    const ink=await sample.evaluate(node=>getComputedStyle(node,'::before').borderTopColor);
    assert.equal(ink,await markers.first().evaluate(node=>getComputedStyle(node).outlineColor));
    const box=await outline.boundingBox();
    assert.ok(box.width>0&&box.x>=0&&box.x+box.width<=width,'legend text remains inside the viewport '+theme);
    if(process.env.PS_SCREENSHOT_DIR)await legend.screenshot({
      path:process.env.PS_SCREENSHOT_DIR+'/overview-legend-'+(app?'app':'native')+'-'+width+'-'+theme+'.png'
    });
  }
  // Real-shaped HA State objects, deliberately malformed identity at one
  // already-authorized map key. Feed the actual production Brain listener;
  // no change to receipt inputs (timer/output), no new request or actuation.
  const key='binary_sensor.one',presencePin=page.locator('.brain-region[data-brain-key="'+key+'"]'),
    presenceHull=page.locator('.brain-zone-hull[data-zone-volume="'+key+'"]'),
    occupancy=page.locator('.brain-overview-zone').filter({has:page.getByRole('button',{name:'In One zoomen',exact:true})}).locator('.brain-overview-presence');
  const scopeReads=await page.evaluate(()=>commands.length);
  const stateFeed=kind=>page.evaluate(kind=>{
    const key='binary_sensor.one',base={...fixture.ha.states},row={entity_id:key,state:'on',attributes:{}};
    if(kind==='off')base[key]={...row,state:'off'};
    else if(kind==='foreign')base[key]={...row,entity_id:'binary_sensor.foreign'};
    else if(kind==='missing-id')base[key]={state:'on',attributes:{}};
    else if(kind==='inherited'){delete base[key];Object.setPrototypeOf(base,{[key]:row});}
    else if(kind==='restored')base[key]={...row,attributes:{restored:true}};
    else base[key]=row;
    fixture.hass={...fixture.ha,states:base};
  },kind);
  const presence=async()=>({
    pin:await presencePin.getAttribute('data-zone-presence'),
    arrival:await presencePin.getAttribute('data-presence-arrival')!==null,
    hull:await presenceHull.getAttribute('data-presence'),
    aria:await presencePin.getAttribute('aria-description'),
    list:await occupancy.textContent(),
    count:await page.locator('p').filter({hasText:/^\d+ anwesend · \d+ nicht anwesend · \d+ unbekannt$/}).textContent(),
    ruleProof:await markers.count()
  });
  const expected=(state,arrival=false)=>({pin:state,arrival,hull:state,
    aria:state==='unknown'?'Anwesenheit unbekannt':state==='off'?'Nicht anwesend':'Anwesend',
    list:state==='unknown'?'Anwesenheit unbekannt':state==='off'?'Nicht anwesend':'Anwesend',
    count:state==='unknown'?'2 anwesend · 0 nicht anwesend · 1 unbekannt':state==='off'?'2 anwesend · 1 nicht anwesend · 0 unbekannt':'3 anwesend · 0 nicht anwesend · 0 unbekannt',ruleProof:2});
  const check=(actual,wanted,note)=>{
    try{assert.deepEqual(actual,wanted,note);}catch(error){identityFailures.push((app?'App':'Native')+' '+width+' '+note+' '+JSON.stringify(actual));}
  };
  for(const kind of ['foreign','missing-id','inherited','restored']){
    await stateFeed('off');check(await presence(),expected('off'),kind+' exact off');
    await stateFeed(kind);const observed=await presence();
    console.log('presence identity',app?'App':'Native',width,kind,JSON.stringify(observed));
    check(observed,expected('unknown'),kind+' must not light or animate an unrelated zone');
    await stateFeed('exact');check(await presence(),expected('on'),kind+' valid return from unknown must not imply arrival');
  }
  const pinVisible=()=>presencePin.evaluate(el=>{
    const rect=el.getBoundingClientRect(),stage=el.closest('.brain-figure'),bounds=stage?.getBoundingClientRect(),style=getComputedStyle(el);
    return !!bounds&&el.isConnected&&!el.hidden&&!el.closest('[hidden]')&&!document.hidden&&
      style.display!=='none'&&style.visibility==='visible'&&rect.width>0&&rect.height>0&&
      rect.left<bounds.right&&rect.right>bounds.left&&rect.top<bounds.bottom&&rect.bottom>bounds.top;
  });
  const revealPresence=async()=>{
    if(!await pinVisible()){
      await page.getByRole('button',{name:'One auf Karte zeigen',exact:true}).click();
      await page.clock.runFor(600);await presencePin.waitFor({state:'visible'});
    }
    assert.equal(await pinVisible(),true,'exact projected presence marker must be visible before a real transition');
  };
  // The actual product retires arrival cues on matchMedia change. Wait for
  // native media-change delivery (not just one virtual-clock millisecond)
  // before making a fresh off→on transition on the already admitted marker.
  const setMotion=async value=>{
    await page.evaluate(value=>{
      const query=matchMedia('(prefers-reduced-motion: no-preference)'),wanted=value==='no-preference';
      const observation={query,wanted,delivered:query.matches===wanted};
      window.fixtureMotionObservation=observation;
      if(!observation.delivered)query.addEventListener('change',event=>{
        observation.delivered=event.matches===wanted;
      },{once:true});
    },value);
    await page.emulateMedia({reducedMotion:value});
    await page.waitForFunction(()=>{const row=window.fixtureMotionObservation;
      return row?.delivered===true&&row.query.matches===row.wanted;});
    await page.clock.runFor(34);
  };
  for(const motion of ['reduce','no-preference']){
    await setMotion(motion);await revealPresence();
    await stateFeed('off');check(await presence(),expected('off'),'exact visible off before arrival');
    assert.equal(await pinVisible(),true,'off feed must not retire the projected marker');
    await stateFeed('exact');check(await presence(),expected('on',motion==='no-preference'),'exact off→on; static presence without an animation in reduced motion');
    assert.equal(await pinVisible(),true,'on feed must keep the projected marker visible');
    assert.equal(await presencePin.getAttribute('data-presence-arrival')!==null,motion==='no-preference','fresh visible normal-motion cue must really be armed');
    const animation=await presencePin.evaluate(el=>getComputedStyle(el,'::after').animationName);
    assert.equal(animation,motion==='reduce'?'none':'ps-zone-arrival');
    if(motion==='reduce'){
      await setMotion('no-preference');
      check(await presence(),expected('on'),'changing preference never replays an old arrival');
      assert.equal(await presencePin.evaluate(el=>getComputedStyle(el,'::after').animationName),'none');
      await setMotion('reduce');
    }else{
      await page.clock.runFor(1001);check(await presence(),expected('on'),'arrival retires at the existing one-second visual duration');
      assert.equal(await presencePin.evaluate(el=>getComputedStyle(el,'::after').animationName),'none');
    }
    const expectedPulse=motion==='reduce'?'none':'ps-brain-current-proof-pulse';
    assert.deepEqual(await markers.evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).animationName)),[expectedPulse,expectedPulse]);
    assert.deepEqual(await page.locator('.brain-region[data-brain-zone-name]:not([data-overview-current-path])')
      .evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).animationName)),['none']);
    assert(await markers.evaluateAll(nodes=>nodes.every(el=>parseFloat(getComputedStyle(el).outlineWidth)===2)),
      'current proof remains marked with reduced motion');
    if(motion==='no-preference')console.log('current proof pulse CSS diagnostic',app?'App':'Native',width,JSON.stringify(await markers.evaluateAll(nodes=>nodes.map(el=>{
      const style=getComputedStyle(el),rect=el.getBoundingClientRect();
      const names=['ps-brain-current-proof-pulse','ps-zone-arrival','none'];
      return {id:['binary_sensor.one','binary_sensor.two'].includes(el.dataset.brainKey)?el.dataset.brainKey:'other',
        hidden:el.hidden,visible:style.display!=='none'&&style.visibility==='visible'&&rect.width>0&&rect.height>0,
        rect:[Math.round(rect.width),Math.round(rect.height)],computed:names.includes(style.animationName)?style.animationName:'other',
        animations:el.getAnimations().slice(0,8).map(animation=>({name:names.includes(animation.animationName)?animation.animationName:'other',
          playState:['idle','running','paused','finished'].includes(animation.playState)?animation.playState:'other',pending:animation.pending===true,
          offsets:(animation.effect?.getKeyframes()??[]).slice(0,8).map(frame=>typeof frame.outlineOffset==='string'&&/^[-0-9.]{1,10}(?:px)?$/u.test(frame.outlineOffset)?frame.outlineOffset:
            Object.hasOwn(frame,'outlineOffset')?'other':'absent')}))};
    }))));
    if(motion==='no-preference'){
      // An accepted hidden marker has the authored CSS name but no
      // visible animation. Verify each exact proof while actually visible;
      // use the existing named reveal for a genuinely occluded marker.
      const observed=new Set();
      const sample=async()=>{
        const rows=await markers.evaluateAll(nodes=>nodes.map(el=>{
          const style=getComputedStyle(el),r=el.getBoundingClientRect();
          const visible=!el.hidden&&style.display!=='none'&&style.visibility==='visible'&&r.width>0&&r.height>0;
          const animation=el.getAnimations().find(a=>a.animationName==='ps-brain-current-proof-pulse');
          const offsets=animation?.effect?.getKeyframes().map(frame=>frame.outlineOffset)??[];
          return {id:el.dataset.brainKey,visible,pulse:!!animation,running:animation?.playState==='running',offsets};
        }));
        assert.deepEqual(rows.map(row=>row.id).sort(),['binary_sensor.one','binary_sensor.two']);
        for(const row of rows){
          if(!row.visible){assert.equal(row.pulse,false,'occluded proof has no visible animation');continue;}
          assert.equal(row.pulse&&row.running,true,'visible exact proof marker animates');
          assert.deepEqual(row.offsets,['3px','6px','3px'],'actual current overview pulse has exact non-color keyframes');
          observed.add(row.id);
        }
      };
      await sample();
      for(const [id,name] of [['binary_sensor.one','One'],['binary_sensor.two','Two']]){
        if(observed.has(id))continue;
        const reveal=page.getByRole('button',{name:name+' auf Karte zeigen',exact:true});
        await reveal.click();
        await page.clock.runFor(600);
        await page.locator('.brain-region[data-brain-key="'+id+'"][data-overview-current-path]').waitFor({state:'visible'});
        await sample();
        assert(observed.has(id),'deliberate exact named reveal exposes the existing proof animation');
      }
      assert.deepEqual([...observed].sort(),['binary_sensor.one','binary_sensor.two']);
      assert.equal(await page.evaluate(()=>commands.length),scopeReads,'named proof reveal uses existing map, no new query');
    }
  }
  await stateFeed('restored');await stateFeed('exact');
  assert.equal(await page.evaluate(()=>commands.length),scopeReads);
  assert.equal(await markers.count(),2,'separate exact active-rule proof must survive presence identity updates');
  await page.evaluate(()=>{fixture.hass={...fixture.ha,states:{...fixture.ha.states,'light.two':{...fixture.ha.states['light.two'],context:{id:'manual'}}}};});
  assert.equal(await markers.count(),1);
  // Wall clock rollback cannot extend physical proof lease or renew cadence.
  const wall=await page.evaluate(()=>Date.now());await page.clock.setSystemTime(new Date(wall-60000));
  await page.clock.runFor(16000);assert.equal(await markers.count(),0);assert.equal((await reads()).length,2);
  assert.equal(await page.locator('.brain-region[data-brain-zone-name]').evaluateAll(nodes=>nodes.some(el=>getComputedStyle(el).animationName==='ps-brain-current-proof-pulse')),false);
  console.log('PASS current proof overview pulse '+(app?'App':'Native')+' '+width+': two exact proof markers animate; reduced-motion static, unknown/context/expiry no stale pulse, existing request cadence');
  await resolve('zero');await page.getByText('Kein belegter aktueller Pfad',{exact:true}).waitFor();
  await page.clock.setSystemTime(new Date(wall+16000));
  // The next aggregate replaces the proof, and a pending request remains single-flight.
  await page.clock.runFor(15000);await ready();const pendingCount=(await reads()).length;
  await page.evaluate(()=>{window.genericTimeout=false;void fixture.call('fixture_generic_timeout',{}).catch(()=>{genericTimeout=true;});});
  await page.clock.runFor(14000);assert.equal(await page.evaluate(()=>genericTimeout),true,'generic UI timeout still active');
  await page.clock.runFor(46000);assert.equal((await reads()).length,pendingCount);assert.equal(await markers.count(),0);
  assert.equal(await page.evaluate(()=>pending.length),1,'raw aggregate still pending after generic timeout');
  if(app)assert.equal(await page.evaluate(()=>transportPending()),1,'production App socket slot still present');
  await resolve();await page.clock.runFor(100);assert.equal(await markers.count(),0,'expired response cannot revive proof');
  assert.equal(await outline.isVisible(),false);assert.equal(await noEdges.isVisible(),true);
  await reopen();await resolve('zero');await page.getByText('Kein belegter aktueller Pfad',{exact:true}).waitFor();assert.equal(await markers.count(),1);
  for(const kind of ['deny','partial','overflow','foreign']){await reopen();await resolve(kind);await page.clock.runFor(100);assert.equal(await markers.count(),0);assert.equal(await statuses.count(),3);}
  await reopen();await page.evaluate(()=>{fixture.hass={...fixture.ha,user:{...fixture.ha.user,is_admin:false}};});await resolve();await page.clock.runFor(100);assert.equal(await markers.count(),0);
  await page.evaluate(()=>{fixture.hass={...fixture.ha,user:{...fixture.ha.user,is_admin:true}};});
  await reopen();await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});await resolve();await page.clock.runFor(100);assert.equal(await markers.count(),0);
  await reopen();await page.evaluate(()=>{fixture.ha.connection.dispatchEvent(new Event('disconnected'));});await resolve();await page.clock.runFor(100);assert.equal(await markers.count(),0);
  await reopen();await page.getByRole('button',{name:'In One zoomen',exact:true}).click();await resolve();await page.clock.runFor(100);assert.equal(await markers.count(),0);
  assert.equal(await page.evaluate(()=>watches.size),0,'drill must release registry watches');
  await page.clock.runFor(30000);assert.equal(await page.evaluate(()=>pending.length),0);
  // Real registry changes terminally withdraw proof and stop renewals until an explicit fresh overview.
  await reopen();await resolve();await page.getByText('1 belegter aktueller Pfad',{exact:true}).first().waitFor();
  await page.evaluate(()=>{for(const entry of [...watches.values()])if(entry.type==='area_registry_updated')entry.callback({data:{action:'update'}});});
  assert.equal(await markers.count(),0);assert.equal(await page.evaluate(()=>watches.size),0);
  const afterRegistry=(await reads()).length;await page.clock.runFor(30000);assert.equal((await reads()).length,afterRegistry);
  // Cannot read if registry subscriptions are not confirmed.
  await page.evaluate(()=>{watchBlocked=true;void window.open();});await page.clock.runFor(1000);
  assert.equal((await reads()).length,afterRegistry);assert.equal(await markers.count(),0);
  // Across a replacement overview on the same connection, no overlapping physical request.
  await page.evaluate(()=>{
    watchBlocked=false;const due=new Date(Date.now()+240000).toISOString();
    good.zones[0].paths[0].finishes_at=due;fixture.ha.states['timer.one'].attributes.finishes_at=due;
  });await reopen();
  const beforeReplacement=(await reads()).length;await page.evaluate(()=>void window.open());
  await page.clock.runFor(60000);assert.equal((await reads()).length,beforeReplacement);assert.equal(await page.evaluate(()=>pending.length),1);
  if(app)assert.equal(await page.evaluate(()=>transportPending()),1,'raw App slot survives remount and transport timeout horizon');
  await resolve();await page.clock.runFor(15000);await ready();assert.equal((await reads()).length,beforeReplacement+1);
  await resolve('zero');await page.getByText('Kein belegter aktueller Pfad',{exact:true}).waitFor();
  // Forward wall jump invalidates expired HA path, without advancing elapsed request cadence.
  assert.equal(await markers.count(),1);
  const due=await page.evaluate(()=>Date.parse(good.zones[0].paths[0].finishes_at));
  await page.clock.setSystemTime(new Date(due+1000));
  await page.evaluate(()=>fixture.brainSensorFeed(fixture.ha.states));assert.equal(await markers.count(),0);
  assert.equal((await reads()).length,beforeReplacement+1);
  // Even a quick successful physical response cannot bypass the per-connection cadence by remounting.
  await page.evaluate(()=>void window.open());await page.clock.runFor(1000);
  assert.equal((await reads()).length,beforeReplacement+1);assert.equal(await markers.count(),0);
  await page.clock.runFor(15000);await ready();assert.equal((await reads()).length,beforeReplacement+2);
  await resolve('zero');
  assert.equal(await page.evaluate(()=>commands.filter(([op])=>op==='brain_runs').length),0);
  assert.deepEqual(await page.evaluate(()=>[...new Set(commands.map(([op])=>op))].sort()),['brain_overview_active_paths','brain_topology','fixture_generic_timeout','workspace']);
  console.log((app?'packaged App':'native')+' '+width+': gate defaults to no request; one physical aggregate per global 15-second window; 60s raw pending across replacement, production App slot survives its real 45s transport timeout horizon, generic timeout retained; two observed paths, unknown vs zero, expiry, context drift, denial, partial/overflow/foreign, revoked/hidden/disconnected/drill late discarded, no history fanout');
  await page.close();
 }
 assert.deepEqual(identityFailures,[],'exact own-key HA presence identity across Native/App widths');
}finally{await browser.close();}})().catch(err=>{console.error(err);process.exitCode=1;});
