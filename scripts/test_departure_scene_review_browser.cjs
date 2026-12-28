'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const origin='http://departure-ui.test/';
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
try{
 for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.route(origin+'**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='departure-ui.test',r=>r.abort());await page.goto(origin);
  await page.addScriptTag({path:path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.demo',scene='scene.leave',rev='a'.repeat(64),owner='f'.repeat(32),tag='zone';
   const known=[['light.covered','Szenenlicht','off'],['switch.target','Gespeichertes Ziel','off'],
     ['switch.charger','Ladegerät','on'],['switch.exempt','Dauerbetrieb','on'],['switch.unknown','Unbekannte Steckdose','unavailable'],
     ['light.outside','Leselampe','off'],['light.group','Gruppenkandidat','off'],['light.foreign','Nicht hier','on']];
   const entities=Object.fromEntries([anchor,scene,...known.map(r=>r[0])].map(entity=>[entity,{entity_id:entity,
      labels:entity===anchor?[tag,'habitus_zone']:entity==='light.foreign'?['foreign']:[tag]}]));
   const state=(entity,value)=>({entity_id:entity,state:value,last_updated:'2026-12-24T05:00:00Z',last_changed:'2026-12-24T05:00:00Z',attributes:{}});
   const states=Object.fromEntries([[anchor,'off'],[scene,'unknown'],...known.map(r=>[r[0],r[2]])].map(([entity,value])=>[entity,state(entity,value)]));
   const data={departure_review_supported:true,visual_id:'registry:'+owner,members:known.map(([entity,name])=>({entity,name})),
      label_membership:{truncated:false,items:[{entity:scene,relation:'assignment',label_ids:[tag]},...known.filter(([entity])=>!app||entity!=='light.foreign').map(([entity])=>({entity,relation:'assignment',label_ids:[entity==='light.foreign'?'foreign':tag]}))]}};
   const watches=new Set();window.watchMode='ready';window.invalidateDeparture=()=>{for(const t of [...watches])t.invalidate();};
   const watch=invalidate=>{const t={invalidate,live:true};watches.add(t);return {ready:watchMode==='held'?new Promise(resolve=>window.releaseDepartureWatch=resolve):Promise.resolve(watchMode==='ready'),current:()=>t.live,stop(){t.live=false;watches.delete(t);}};};
   el.ha={user:{id:'fixture',is_admin:true},states,...(app?{panelContract:{mode:'native',legacy:false},watchDepartureScope:watch}:{entities}),connection:Object.assign(new EventTarget(),{connected:true})};
   el.offline=false;el.anchor=anchor;el.room=null;el.nativeView=null;
   window.reads=[];window.originals=[];window.opened=0;
   el.addEventListener('hass-more-info',event=>originals.push(event.detail.entityId));window.open=()=>{opened++;throw Error('window');};
   el.call=(operation,args)=>new Promise(resolve=>reads.push({operation,args,resolve}));
   window.fixture={el,anchor,scene,rev,data,entities,states,state,known};
   window.mount=async(options={})=>{
      const {normal=false,capability=true,registry=!app,denied=false,route='zone'}=options;
      el.ha.user={id:'fixture',is_admin:app||!normal};
      if(registry)el.ha.entities=entities;else delete el.ha.entities;
      watchMode=denied?'denied':'ready';el.nativeView=route==='scene'?'rules':null;el.rulesAnchor=route==='scene'?anchor:null;el.nativeSection=route==='scene'?'scenes':null;
      const presented={...data,departure_review_supported:capability,scenes:[{entity:scene}]};
      el.draw('Szenen','Fixture');
      const node=document.createElement('section');el.shadowRoot.append(node);
      const scope=app?el.captureAppWorkspaceStateScope(anchor,el.seq,{current:()=>true},'departure'):null;
      if(scope?.ready)await scope.ready;
      const context=el.departureWorkspaceContext(anchor,presented,el.ha.entities,()=>true,scope);if(scope&&!scope.taken())scope.dispose();
      el.mountScene(anchor,{entity:scene,name:'Abschaltszene',revision:rev,targets:normal?1:2,...(!normal?{dry_only:true}:{})},el.seq,node,{departureContext:context});
      window.report={entity:scene,revision:rev,...(!normal?{dry_only:true}:{}),rows:[
        {entity:'light.covered',name:'Szenenlicht',current:{state:'off'},target:{state:'off'},status:'unchanged'},
        ...(!normal?[{entity:'switch.target',name:'Gespeichertes Ziel',current:{state:'off'},target:{state:'off'},status:'unchanged'}]:[])]};
   };
   window.sync=()=>el.shadowRoot.querySelector('details[data-ps-scope-dry]')?.syncDryComparison();
   window.choiceResponse=(extra=false)=>({entity:scene,revision:rev,departure_choices:{schema:'pilotsuite/departure-choices/1',
      scene_proof:'e'.repeat(32)+'.12345.'+'f'.repeat(64),expires_in_seconds:120,
      choices:[...known.filter(r=>!['light.foreign','light.group'].includes(r[0])).map((r,i)=>({entity:r[0],proof:(i+1).toString(16).repeat(64)})),
        ...(extra?[{entity:'light.foreign',proof:'a'.repeat(64)}]:[])]}});
   window.coverageResponse=(extra=false)=>({entity:scene,revision:rev,departure_coverage:{schema:'pilotsuite/departure-coverage/1',basis:'explicit_selected_zone_leaves_only',rows:[
      {entity:'light.covered',status:'covered',current_state:'off',scene_target:'off'},
      {entity:'switch.charger',status:'outside-on',current_state:'on',scene_target:null},
      {entity:'switch.exempt',status:'exempt',current_state:'on',scene_target:null},
      {entity:'switch.unknown',status:'unknown',current_state:null,scene_target:null},
      {entity:'light.outside',status:'outside-off',current_state:'off',scene_target:null},
      ...(extra?[{entity:'light.foreign',status:'outside-on',current_state:'on',scene_target:null}]:[])]}});
   return window.mount();
  },app);
  const card=host.locator('section.ps-device-frame'),summary=card.getByText('Aktueller Soll-Ist-Abgleich',{exact:true});
  const open=card.getByRole('button',{name:'Abschaltabdeckung prüfen',exact:true});
  const review=card.locator('[data-ps-departure-review]');
  const compare=review.getByRole('button',{name:'Auswahl vergleichen',exact:true});
  const group=name=>review.getByRole('group',{name,exact:true});
  const inspect=async()=>{
    const before=await page.evaluate(()=>reads.length);
    await summary.click();await page.waitForFunction(n=>reads.length===n+1,before);
    await page.evaluate(n=>reads[n].resolve(report),before);
    await open.waitFor();
    assert.equal(await page.evaluate(()=>reads.length),before+1,'ordinary comparison alone never discovers choices');
  };
  const discover=async(extra=false)=>{
    const before=await page.evaluate(()=>reads.length);
    await open.click();await page.waitForFunction(n=>reads.length===n+1,before);
    await page.evaluate(({before,extra})=>reads[before].resolve(choiceResponse(extra)),{before,extra});
    if(!extra)await compare.waitFor();
  };
  const choose=async()=>{
    await group('Szenenlicht').getByLabel('Prüfen',{exact:true}).check();
    await group('Ladegerät').getByLabel('Prüfen',{exact:true}).check();
    await group('Dauerbetrieb').getByLabel('Bewusst ausgenommen',{exact:true}).check();
    await group('Unbekannte Steckdose').getByLabel('Prüfen',{exact:true}).check();
    await group('Leselampe').getByLabel('Prüfen',{exact:true}).check();
  };
  const submit=async(extra=false)=>{
    const before=await page.evaluate(()=>reads.length);
    await compare.click();await page.waitForFunction(n=>reads.length===n+1,before);
    await page.evaluate(({before,extra})=>reads[before].resolve(coverageResponse(extra)),{before,extra});
  };
  assert.equal(await page.evaluate(()=>reads.length),0);
  await inspect();await discover();
  assert.equal(await review.locator('input:checked').count(),0);
  assert.equal(await compare.isDisabled(),true);
  assert.equal(await group('Szenenlicht').getByLabel(/Bewusst ausgenommen/).isDisabled(),true);
  assert.equal(await group('Gruppenkandidat').count(),0);assert.equal(await group('Nicht hier').count(),0);
  const reset=review.getByRole('button',{name:'Auswahl zurücksetzen und neu prüfen',exact:true});
  const exempt=group('Dauerbetrieb').getByLabel('Bewusst ausgenommen',{exact:true});
  await exempt.check();assert.equal(await reset.isVisible(),true);
  await exempt.uncheck();assert.equal(await open.isVisible(),true);assert.equal(await compare.isDisabled(),true);
  await choose();assert.equal(await compare.isEnabled(),true);
  assert.equal(await reset.isVisible(),true);
  // Mutual exclusion must be explicit, not a pre-selected exemption.
  await group('Ladegerät').getByLabel('Bewusst ausgenommen',{exact:true}).check();
  assert.equal(await group('Ladegerät').getByLabel('Prüfen',{exact:true}).isChecked(),false);
  await group('Ladegerät').getByLabel('Prüfen',{exact:true}).check();
  await submit();
  await review.getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor();
  assert.equal(await open.isVisible(),true);
  assert.equal(await review.getByText('Bewusst ausgenommen · HA-Zustand: Ein',{exact:true}).count(),1);
  assert.equal(await review.getByText('Außerhalb der Szene · Zustand unbekannt · HA-Zustand: Nicht bestätigt',{exact:true}).count(),1);
  assert.equal(await review.getByText('Gespeichertes Ziel',{exact:true}).count(),0);
  assert.deepEqual(await page.evaluate(()=>reads.map(r=>r.operation)),['scene_difference','scene_difference','scene_difference']);
  const calls=await page.evaluate(()=>reads.map(r=>r.args));
  assert.deepEqual(calls[0],{anchor:'binary_sensor.demo',entity:'scene.leave',revision:'a'.repeat(64),mixed_dry_only:true});
  assert.deepEqual(calls[1].departure_choices.candidates,['light.covered','switch.target','switch.charger','switch.exempt','switch.unknown','light.outside','light.group']);
  assert.deepEqual(Object.fromEntries(calls[2].departure_coverage.selected.map(r=>[r.entity,r.role])),
    {'light.covered':'check','switch.charger':'check','switch.exempt':'exempt','switch.unknown':'check','light.outside':'check'});
  assert.equal(await review.locator('[data-proof],[data-scene-proof]').count(),0,'proofs stay in closure');
  assert.equal(await review.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'no horizontal overflow');
  if(!app){
    await review.getByRole('button',{name:'Home-Assistant-Original: Ladegerät',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>originals),['switch.charger']);
    assert.equal(await page.evaluate(()=>reads.length),3);
  }else assert.equal(await review.getByRole('button',{name:/Home-Assistant-Original/}).count(),0,'no original link without existing verification adapter');
  assert.equal(await page.evaluate(()=>opened),0);
  // Current selected State replacement withdraws the at-read result; no
  // automatic retry or phantom updated status.
  await page.evaluate(()=>{const {el,state}=fixture;el.ha.states={...el.ha.states,'switch.charger':state('switch.charger','off')};sync();});
  assert.equal(await review.getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>reads.length),3);
  await page.evaluate(()=>{fixture.el.ha.states=fixture.states;});
  if(app){await page.evaluate(()=>mount());await inspect();}
  // Malformed discovery and response must not expose out-of-scope rows.
  await discover(true);await review.getByText('Keine eindeutig bestätigte Abschaltabdeckung verfügbar.',{exact:true}).waitFor();
  assert.equal(await review.getByText('Nicht hier',{exact:true}).count(),0);
  await discover();await choose();await submit(true);
  await review.getByText('Abschaltabdeckung nicht aktuell bestätigt. Bei Bedarf erneut prüfen.',{exact:true}).waitFor();
  assert.equal(await review.getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).count(),0);
  // A selected State changes during the held compare response; the
  // original proof's pending presentation is retired, not refreshed.
  await discover();await choose();
  let n=await page.evaluate(()=>reads.length);await compare.click();await page.waitForFunction(n=>reads.length===n+1,n);
  await page.evaluate(n=>{const {el,state}=fixture;el.ha.states={...el.ha.states,'switch.charger':state('switch.charger','off')};sync();reads[n].resolve(coverageResponse());},n);
  assert.equal(await review.getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>reads.length),n+1);
  await page.evaluate(()=>{fixture.el.ha.states=fixture.states;});
  if(app){await page.evaluate(()=>mount());await inspect();}
  // Scene State replacement withdraws even a completed result, and requires
  // a fresh ordinary comparison (no unobserved background revision read).
  await discover();await choose();await submit();
  await review.getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor();
  n=await page.evaluate(()=>reads.length);
  await page.evaluate(()=>{const {el,state,scene}=fixture;el.ha.states={...el.ha.states,[scene]:state(scene,'unknown')};sync();});
  assert.equal(await review.getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).count(),0);
  assert.equal(await open.isDisabled(),true);assert.equal(await page.evaluate(()=>reads.length),n);
  await page.evaluate(()=>{fixture.el.ha.states=fixture.states;return mount();});await inspect();
  // Registry/actor lifecycle invalidates a delayed choice result.
  n=await page.evaluate(()=>reads.length);await open.click();await page.waitForFunction(n=>reads.length===n+1,n);
  await page.evaluate(n=>{fixture.el.ha.user={id:'other',is_admin:true};sync();reads[n].resolve(choiceResponse());},n);
  assert.equal(await review.count(),0);assert.equal(await page.evaluate(()=>reads.length),n+1);
  // No coverage in an older backend or App-like facade with no registry.
  for(const options of [{capability:false},app?{denied:true}:{registry:false}]){
    await page.evaluate(options=>mount(options),options);
    const before=await page.evaluate(()=>reads.length);await summary.click();await page.waitForFunction(n=>reads.length===n+1,before);
    await page.evaluate(n=>reads[n].resolve(report),before);
    await card.getByText('Szenenlicht: Aus → Aus · Entspricht dem Ziel', {exact:true}).waitFor();
    assert.equal(await review.count(),0);assert.equal(await page.evaluate(()=>reads.length),before+1);
  }
  // Existing normal static scene uses identical two deliberate modes, no
  // mixed-only flag or hidden action/overlap invocation.
  await page.evaluate(app=>mount({normal:true,route:app?'scene':'zone'}),app);await inspect();
  await discover();await choose();await submit();await review.getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor();
  const normalCalls=await page.evaluate(()=>reads.slice(-3).map(r=>r.args));assert(normalCalls.every(args=>!Object.hasOwn(args,'mixed_dry_only')));
  await page.evaluate(app=>mount({normal:true,route:app?'scene':'zone'}),app);await inspect();
  n=await page.evaluate(()=>reads.length);await open.click();await page.waitForFunction(n=>reads.length===n+1,n);
  const args=await page.evaluate(n=>reads[n].args,n);assert(!Object.hasOwn(args,'mixed_dry_only'));
  await page.evaluate(n=>{if(fixture.el.dataset.pilotAppShell==='true')invalidateDeparture();else fixture.el.ha.entities={...fixture.el.ha.entities};sync();reads[n].resolve(choiceResponse());},n);
  assert.equal(await review.count(),0);
  if(app){
    // A real candidate can report unavailable after discovery, before any
    // selected-state read. Its opaque backend identity remains valid; capture
    // the actual new state at the deliberate coverage request, not the older
    // ordinary workspace or discovery receipt. Unselected changes don't
    // poison the pool. No implicit read, selection or action.
    await page.evaluate(()=>{fixture.el.ha.states=fixture.states;return mount();});await inspect();const prior=await page.evaluate(()=>reads.length);await discover();
    await page.evaluate(()=>{const {el,state}=fixture;el.ha.states={...el.ha.states,'switch.charger':state('switch.charger','unavailable'),'switch.target':state('switch.target','on')};sync();});
    assert.equal(await page.evaluate(()=>reads.length),prior+1);await choose();
    await compare.click();await page.waitForFunction(n=>reads.length===n+2,prior);
    await page.evaluate(n=>{const response=coverageResponse();const row=response.departure_coverage.rows.find(r=>r.entity==='switch.charger');row.current_state=null;row.status='unknown';reads[n+1].resolve(response);},prior);
    await review.getByText('Außerhalb der Szene · Zustand unbekannt · HA-Zustand: Nicht bestätigt',{exact:true}).first().waitFor();
    assert.equal(await review.getByText('Außerhalb der Szene · Zustand unbekannt · HA-Zustand: Nicht bestätigt',{exact:true}).count(),2);assert.equal(await page.evaluate(()=>reads.length),prior+2);
    // Held discovery is still sticky even if the exact prior sample returns.
    await page.evaluate(()=>{fixture.el.ha.states=fixture.states;return mount();});await inspect();const held=await page.evaluate(()=>reads.length);await open.click();await page.waitForFunction(n=>reads.length===n+1,held);
    await page.evaluate(n=>{const {el,state,states}=fixture;el.ha.states={...states,'switch.charger':state('switch.charger','on')};sync();el.ha.states=states;sync();reads[n].resolve(choiceResponse());},held);
    assert.equal(await compare.count(),0);assert.equal(await page.evaluate(()=>reads.length),held+1);
    // Contradictory actual exposed registry never borrows the absent-map fallback.
    for(const kind of ['owner','scene','target']){
      await page.evaluate(async kind=>{const {entities,anchor,scene}=fixture,id=kind==='owner'?anchor:kind==='scene'?scene:'light.covered';
        const original=entities[id];entities[id]={...original,...(kind==='owner'?{id:'0'.repeat(32)}:{labels:['foreign']})};await mount({registry:true});entities[id]=original;},kind);
      // In-place restoration must not promote the same prior render. Keep the
      // contradictory row mounted until the ordinary comparison has resolved.
      // For owner, pool is absent; scene/target contradiction is checked at mount.
      await page.evaluate(kind=>{const {entities,anchor,scene}=fixture,id=kind==='owner'?anchor:kind==='scene'?scene:'light.covered';window.departureOld=entities[id];entities[id]={...entities[id],...(kind==='owner'?{id:'0'.repeat(32)}:{labels:['foreign']})};},kind);
      const prior=await page.evaluate(()=>reads.length);await summary.click();await page.waitForFunction(n=>reads.length===n+1,prior);
      await page.evaluate(n=>reads[n].resolve(report),prior);await card.getByText('Szenenlicht: Aus → Aus · Entspricht dem Ziel',{exact:true}).waitFor();assert.equal(await review.count(),0);assert.equal(await page.evaluate(()=>reads.length),prior+1);
      await page.evaluate(kind=>{const {entities,anchor,scene}=fixture,id=kind==='owner'?anchor:kind==='scene'?scene:'light.covered';entities[id]=window.departureOld;},kind);
    }
    await page.evaluate(()=>mount());await inspect();const before=await page.evaluate(()=>reads.length);await open.click();await page.waitForFunction(n=>reads.length===n+1,before);
    await page.evaluate(n=>{fixture.el.withdrawDepartureScope();reads[n].resolve(choiceResponse());},before);
    assert.equal(await review.count(),0);assert.equal(await page.evaluate(()=>reads.length),before+1);
    // Real selected-route read entrypoints must wait for the existing watch
    // before ordinary workspace dispatch. A superseded response mounts nothing.
    for(const route of ['zone','scene']){
      const start=await page.evaluate(route=>{const {el,anchor}=fixture;el.ha.user={id:'fixture',is_admin:true};delete el.ha.entities;el.ha.states=fixture.states;
        el.withdrawDepartureScope();watchMode='held';window.releaseDepartureWatch=null;window.routeReads=[];window.routeResponses=[];
        el.beginHabitusPreviewScope=()=>null;el.call=(op,args)=>{routeReads.push({op,args});return new Promise(resolve=>routeResponses.push(resolve));};
        if(route==='zone'){el.nativeView=null;el.room=null;el.anchor=anchor;window.routeRun=el.showWorkspace();}
        else window.routeRun=el.showNativeRules(anchor,null,null,{section:'scenes'});
        return routeReads.length;},route);
      assert.equal(start,0);
      await page.waitForFunction(()=>typeof releaseDepartureWatch==='function');assert.equal(await page.evaluate(()=>routeReads.length),0);
      await page.evaluate(()=>releaseDepartureWatch(true));await page.waitForFunction(()=>routeReads.some(r=>r.op==='workspace'));
      const calls=await page.evaluate(()=>routeReads);assert.deepEqual(calls.filter(r=>r.op==='workspace'),[{op:'workspace',args:{anchor:'binary_sensor.demo'}}]);
      await page.evaluate(async()=>{fixture.el.seq++;fixture.el.withdrawDepartureScope();for(const resolve of routeResponses)resolve({});await routeRun;});
      assert.equal(await review.count(),0);
    }
  }
  if(!app&&width===320){
    // Larger roster is explicitly shortlisted, never silently truncated
    // and never permits arbitrary entity input.
    await page.evaluate(()=>{
      const {data,entities,states,state}=fixture;
      for(let i=0;i<30;i++){const entity='light.extra_'+i,name='Zusatz '+i;
        data.members.push({entity,name});data.label_membership.items.push({entity,relation:'assignment',label_ids:['zone']});
        entities[entity]={entity_id:entity,labels:['zone']};states[entity]=state(entity,'off');}
      fixture.el.ha.states=states;return mount();
    });
    await inspect();n=await page.evaluate(()=>reads.length);await open.click();
    assert.equal(await page.evaluate(()=>reads.length),n,'shortlist opening performs no read');
    const load=review.getByRole('button',{name:'Auswahl laden',exact:true});
    assert.equal(await load.isDisabled(),true);
    await review.getByLabel('Ladegerät',{exact:true}).check();
    await review.getByLabel('Zusatz 29',{exact:true}).check();
    const resetList=review.getByRole('button',{name:'Auswahl zurücksetzen',exact:true});
    assert.equal(await resetList.isVisible(),true);
    await load.click();await page.waitForFunction(n=>reads.length===n+1,n);
    assert.deepEqual(await page.evaluate(n=>reads[n].args.departure_choices.candidates,n),['switch.charger','light.extra_29']);
    await page.evaluate(n=>{const v=choiceResponse();v.departure_choices.choices=[{entity:'switch.charger',proof:'a'.repeat(64)},{entity:'light.extra_29',proof:'b'.repeat(64)}];reads[n].resolve(v);},n);
    await compare.waitFor();assert.equal(await review.locator('input:checked').count(),0);
    assert.equal(await resetList.isVisible(),true);
    const exception=group('Ladegerät').getByLabel('Bewusst ausgenommen',{exact:true});
    await exception.check();await exception.uncheck();
    assert.equal(await compare.isDisabled(),true);assert.equal(await resetList.isVisible(),true);
    await resetList.click();assert.equal(await open.isVisible(),true);assert.equal(await load.isDisabled(),true);
    assert.equal(await page.evaluate(()=>reads.length),n+1);
  }
  console.log((app?'App actual-shaped (no registry)':'Native')+' '+width+': two deliberate scoped coverage reads, unchecked roles, exact selected/exempt result, no out-of-scope disclosure/action/window/retry, stale state/actor/registry and absent authority withdraw');
  await page.close();
 }
}finally{await browser.close();}})().catch(err=>{console.error(err);process.exitCode=1;});
