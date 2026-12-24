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
      label_membership:{truncated:false,items:known.map(([entity])=>({entity,relation:'assignment',label_ids:[entity==='light.foreign'?'foreign':tag]}))}};
   el.ha={user:{id:'fixture',is_admin:true},states,entities,connection:Object.assign(new EventTarget(),{connected:true})};
   el.offline=false;el.anchor=anchor;el.room=null;el.nativeView=null;
   window.reads=[];window.originals=[];window.opened=0;
   el.addEventListener('hass-more-info',event=>originals.push(event.detail.entityId));window.open=()=>{opened++;throw Error('window');};
   el.call=(operation,args)=>new Promise(resolve=>reads.push({operation,args,resolve}));
   window.fixture={el,anchor,scene,rev,data,entities,states,state,known};
   window.mount=(options={})=>{
      const {normal=false,capability=true,registry=true}=options;
      el.ha.user={id:'fixture',is_admin:normal?false:true};
      el.ha.entities=registry?entities:undefined;
      const presented={...data,departure_review_supported:capability};
      el.draw('Szenen','Fixture');
      const node=document.createElement('section');el.shadowRoot.append(node);
      const context=el.departureWorkspaceContext(anchor,presented,el.ha.entities,()=>true);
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
   window.mount();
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
  await choose();assert.equal(await compare.isEnabled(),true);
  // Mutual exclusion must be explicit, not a pre-selected exemption.
  await group('Ladegerät').getByLabel('Bewusst ausgenommen',{exact:true}).check();
  assert.equal(await group('Ladegerät').getByLabel('Prüfen',{exact:true}).isChecked(),false);
  await group('Ladegerät').getByLabel('Prüfen',{exact:true}).check();
  await submit();
  await review.getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor();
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
  // Scene State replacement withdraws even a completed result, and requires
  // a fresh ordinary comparison (no unobserved background revision read).
  await discover();await choose();await submit();
  await review.getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor();
  n=await page.evaluate(()=>reads.length);
  await page.evaluate(()=>{const {el,state,scene}=fixture;el.ha.states={...el.ha.states,[scene]:state(scene,'unknown')};sync();});
  assert.equal(await review.getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).count(),0);
  assert.equal(await open.isDisabled(),true);assert.equal(await page.evaluate(()=>reads.length),n);
  await page.evaluate(()=>{fixture.el.ha.states=fixture.states;mount();});await inspect();
  // Registry/actor lifecycle invalidates a delayed choice result.
  n=await page.evaluate(()=>reads.length);await open.click();await page.waitForFunction(n=>reads.length===n+1,n);
  await page.evaluate(n=>{fixture.el.ha.user={id:'other',is_admin:true};sync();reads[n].resolve(choiceResponse());},n);
  assert.equal(await review.count(),0);assert.equal(await page.evaluate(()=>reads.length),n+1);
  // No coverage in an older backend or App-like facade with no registry.
  for(const options of [{capability:false},{registry:false}]){
    await page.evaluate(options=>mount(options),options);
    const before=await page.evaluate(()=>reads.length);await summary.click();await page.waitForFunction(n=>reads.length===n+1,before);
    await page.evaluate(n=>reads[n].resolve(report),before);
    await card.getByText('Szenenlicht: Aus → Aus · Entspricht dem Ziel', {exact:true}).waitFor();
    assert.equal(await review.count(),0);assert.equal(await page.evaluate(()=>reads.length),before+1);
  }
  // Existing normal static scene uses identical two deliberate modes, no
  // mixed-only flag or hidden action/overlap invocation.
  await page.evaluate(()=>mount({normal:true}));await inspect();
  n=await page.evaluate(()=>reads.length);await open.click();await page.waitForFunction(n=>reads.length===n+1,n);
  const args=await page.evaluate(n=>reads[n].args,n);assert(!Object.hasOwn(args,'mixed_dry_only'));
  await page.evaluate(n=>{fixture.el.ha.entities={...fixture.el.ha.entities};sync();reads[n].resolve(choiceResponse());},n);
  assert.equal(await review.count(),0);
  if(!app&&width===320){
    // Larger roster is explicitly shortlisted, never silently truncated
    // and never permits arbitrary entity input.
    await page.evaluate(()=>{
      const {data,entities,states,state}=fixture;
      for(let i=0;i<30;i++){const entity='light.extra_'+i,name='Zusatz '+i;
        data.members.push({entity,name});data.label_membership.items.push({entity,relation:'assignment',label_ids:['zone']});
        entities[entity]={entity_id:entity,labels:['zone']};states[entity]=state(entity,'off');}
      fixture.el.ha.states=states;mount();
    });
    await inspect();n=await page.evaluate(()=>reads.length);await open.click();
    assert.equal(await page.evaluate(()=>reads.length),n,'shortlist opening performs no read');
    const load=review.getByRole('button',{name:'Auswahl laden',exact:true});
    assert.equal(await load.isDisabled(),true);
    await review.getByLabel('Ladegerät',{exact:true}).check();
    await review.getByLabel('Zusatz 29',{exact:true}).check();
    await load.click();await page.waitForFunction(n=>reads.length===n+1,n);
    assert.deepEqual(await page.evaluate(n=>reads[n].args.departure_choices.candidates,n),['switch.charger','light.extra_29']);
    await page.evaluate(n=>{const v=choiceResponse();v.departure_choices.choices=[{entity:'switch.charger',proof:'a'.repeat(64)},{entity:'light.extra_29',proof:'b'.repeat(64)}];reads[n].resolve(v);},n);
    await compare.waitFor();assert.equal(await review.locator('input:checked').count(),0);
  }
  console.log((app?'App mirrored (synthetic registry)':'Native')+' '+width+': two deliberate scoped coverage reads, unchecked roles, exact selected/exempt result, no out-of-scope disclosure/action/window/retry, stale state/actor/registry and absent authority withdraw');
  await page.close();
 }
}finally{await browser.close();}})().catch(err=>{console.error(err);process.exitCode=1;});
