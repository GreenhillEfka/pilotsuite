'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const anchor='binary_sensor.demo',entity='automation.alpha';
const sample=(state='on',id='alpha',attrs={})=>({entity_id:entity,state,attributes:{id,...attrs}});
const on='In HA eingeschaltet',off='In HA ausgeschaltet',unknown='HA-Status unbekannt';

for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/web/app-panel/zone-v27.js']]){
 class Node{
  constructor(){this.children=[];this.dataset={};this.isConnected=true;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  get firstElementChild(){return this.children[0];}
  dispatchEvent(){} after(){} setAttribute(){} addEventListener(){} removeEventListener(){}
 }
 const doc=Object.assign(new Node(),{createElement:()=>new Node(),querySelector:()=>null,hidden:false});
 const source=fs.readFileSync(path.join(__dirname,file),'utf8');
 const Panel=vm.runInNewContext(source+'\n;PilotSuiteAction',
  {HTMLElement:Node,CustomEvent:class{},customElements:{get:()=>true},document:doc,window:{},performance,setTimeout,clearTimeout});
 async function render({editor=true,editorId='alpha',initial=sample(),during,duplicate=false,noRegistry=false,withFeedback=false,watchOK=true,legacy=false}={}){
  const calls=[],rule={entity,name:'Alpha',state:'on',...(editor?{editor_id:editorId}:{})};
  const ha={user:{id:'owner',is_admin:true},connection:{connected:true},states:{[entity]:initial},panelContract:{legacy}};
  if(surface==='App')ha.watchNativeRuleScope=fn=>{let current=watchOK;ha.invalidate=()=>{current=false;fn();};ha.dropWatch=()=>{current=false;};return {ready:Promise.resolve(watchOK),current:()=>current,stop(){current=false;}};};
  else if(!noRegistry)ha.entities=Object.fromEntries([anchor,entity].map(id=>[id,{entity_id:id,labels:['demo']}]));
  if(withFeedback){ha.states['light.fixture']={entity_id:'light.fixture',state:'on',attributes:{}};
   if(ha.entities)ha.entities['light.fixture']={entity_id:'light.fixture',labels:['demo']};}
  const panel=Object.assign(Object.create(Panel.prototype),{ownerDocument:doc,ha,seq:0,shadowRoot:new Node(),isConnected:true,
   dataset:surface==='App'?{pilotAppShell:'true'}:{},draw(){},mountZoneViewNavigation(){},mountWorkspaceRuns(){},
   showZoneReadFailure(){assert.fail('rule view failed');},
   async call(op){
    calls.push(op);
    if(op==='workspace')return {zone:'Demo'};
    assert.equal(op,'brain_topology');
    if(typeof during==='function')during(ha,panel);else if(during)ha.states={[entity]:during};
    return {rules:duplicate?[rule,{...rule}]:[rule]};
   }});
  const start=source.indexOf('  set hass(hass){'),end=source.indexOf('  nativeAppearanceScope(){',start);
  assert(start>=0&&end>start);
  const setter=Object.getOwnPropertyDescriptor(new Function('return ({'+source.slice(start,end)+'});')(),'hass').set;
  if(surface==='Native'&&!noRegistry){ha.devices={};ha.areas={};}
  Object.assign(panel,{start(){},syncNativeAppearance(){},syncNativeZoneJumps(){},syncExistingTimerSettings(){},syncHouseWeatherChoices(){},observeWorkspaceRegistryLabels(){},syncDeviceTile(){},syncWorkspacePresence(){},
    syncSensorComparison(){},syncSensorReportTimes(){},syncScheduleWindows(){},syncNativeSensorOriginalScope(){},syncNativeHostExit(){},syncMiniOriginalScope(){},workspaceRetirementObserved(){return false;},nativeRetirementScopeCurrent(){return true;}});
  panel.shadowRoot.querySelectorAll=()=>[];
  panel.applyHass=()=>setter.call(panel,ha);
  panel.applyHass();
  if(surface==='Native'&&!noRegistry)assert(panel.gatewayEpoch?.entities.has(ha.entities));
  await panel.showNativeRules(anchor,null,null,{section:'rules'});
  const card=panel.shadowRoot.children.find(n=>n.className==='zone-rule-card');
  const badges=card.firstElementChild.children.filter(n=>n.className==='ps-rule-enabled');
  panel.shadowRoot.querySelectorAll=sel=>sel==='[data-ps-rule-enabled]'?badges:[];
  const sync=value=>{
   ha.states={[entity]:value};panel.ruleBlueprints?.sync();
   for(const b of badges)b.syncState(ha.states);
   assert.deepEqual(calls,['workspace','brain_topology']);
   return badges[0].textContent;
  };
  assert.ok(badges.length);assert.deepEqual(calls,['workspace','brain_topology']);
  return {badges,sync,ha,panel};
 }
 test(surface+' activation follows only the loaded rule, never its replacement',async()=>{
  const {badges:[badge],sync}=await render();
  assert.equal(badge.textContent,on);assert.match(badge.title,/keine Aussage über einen Regellauf/);
  assert.equal(sync(sample('off')),off);
  for(const row of [sample('unknown'),sample('unavailable'),sample('on','alpha',{restored:true}),sample('off','alpha',{assumed_state:true})])
   assert.equal(sync(row),unknown);
  assert.equal(sync(sample()),on);
  assert.equal(sync(sample('on','other')),unknown);
  assert.equal(sync(sample('off','other')),unknown);
  assert.equal(sync(sample()),unknown,'a stale card needs a fresh read');
  assert.equal((await render()).badges[0].textContent,on);
  assert.equal((await render({during:sample('off')})).badges[0].textContent,off);
 });
 test(surface+' mismatched or malformed evidence cannot confirm an enabled badge',async()=>{
  for(const during of [sample('on','other'),sample('off',''),sample('on','alpha',{restored:0}),
    {...sample(),attributes:Object.create({id:'alpha'})},Object.create(sample()),
    sample('on','alpha',{assumed_state:null}),{...sample(),entity_id:'automation.other'}])
   assert.equal((await render({during})).badges[0].textContent,unknown);
  for(const editorId of ['other','',null,123])
   assert.equal((await render({editorId})).badges[0].textContent,unknown);
  const {badges:[current],ha,sync}=await render();
  const stale=ha.states;assert.equal(sync(sample('off')),off);
  current.syncState(stale);assert.equal(current.textContent,unknown);
  ha.user.id='different';assert.equal(sync(sample()),unknown);
  for(const badge of (await render({duplicate:true})).badges)assert.equal(badge.textContent,unknown);
 });

 test(surface+' read-only producer deliberately omits exact editor identity; no invented status',async()=>{
  const {badges:[badge],sync}=await render({editor:false});
  assert.equal(badge.textContent,unknown);assert.equal(sync(sample('off')),unknown);
  assert.equal(sync(sample('on','replacement')),unknown);assert.equal(sync(sample()),unknown);
  for(const during of [sample('on','other'),sample('off'),{...sample(),attributes:{}}])
   assert.equal((await render({editor:false,during})).badges[0].textContent,unknown);
  assert.equal((await render({editor:false,initial:Object.create(sample()),during:sample()})).badges[0].textContent,unknown);
  assert.equal((await render({editor:false,initial:{...sample(),attributes:Object.create({id:'alpha'})},during:sample()})).badges[0].textContent,unknown);
 });
 test(surface+' writable current registry invalidation retires badge immediately and sticky',async()=>{
  const {badges:[badge],sync,ha}=await render();
  assert.equal(badge.textContent,on);
  if(surface==='App'){ha.invalidate();assert.equal(badge.textContent,unknown,'observed registry retirement clears writable badge');}
  else{ha.entities[entity].labels=[];assert.equal(sync(sample()),unknown,'removed from same zone');ha.entities[entity].labels=['demo'];}
  assert.equal(sync(sample('off')),unknown,'restore must not revive closed registry lease');
  assert.equal((await render()).badges[0].textContent,on);
 });
 test(surface+' exact writable prior own identity required, malformed initial never binds',async()=>{
  for(const initial of [Object.create(sample()),{...sample(),attributes:Object.create({id:'alpha'})}])
   assert.equal((await render({initial,during:sample()})).badges[0].textContent,unknown);
  const x=await render({initial:sample('unavailable')});
  assert.equal(x.badges[0].textContent,unknown);assert.equal(x.sync(sample('off')),off);
 });
 test(surface+' observed held-read writable identity ABA cannot bind on restore',async()=>{
  const x=await render({withFeedback:true,during:(ha,panel)=>{
   const prior=ha.states;assert(panel.pendingRuleFeedback?.sync);
   ha.states={...prior,[entity]:sample('on','replacement')};panel.pendingRuleFeedback.sync();
   ha.states=prior;panel.pendingRuleFeedback.sync();
  }});
  assert.equal(x.badges[0].textContent,unknown);assert.equal(x.sync(sample()),unknown);
 });
 test(surface+' mounted loss is sticky, ordinary same identity unknown recovery stays',async()=>{
  const x=await render();
  assert.equal(x.sync(sample('unavailable')),unknown);assert.equal(x.sync(sample('off')),off);
  x.ha.user.id='different';assert.equal(x.sync(sample()),unknown);
  x.ha.user.id='owner';assert.equal(x.sync(sample()),unknown);
  const y=await render();y.panel.ruleBlueprints.clear();
  assert.equal(y.badges[0].textContent,unknown);assert.equal(y.sync(sample()),unknown);
 });
 if(surface==='Native')test('Native absent own registry cannot bind; fresh normal scope can',async()=>{
  assert.equal((await render({noRegistry:true})).badges[0].textContent,unknown);
  assert.equal((await render({noRegistry:true,editor:false})).badges[0].textContent,unknown);
  assert.equal((await render()).badges[0].textContent,on);
 });
 else test('owning App exact existing watch required; missing or retired watch stays unknown',async()=>{
  assert.equal((await render({watchOK:false})).badges[0].textContent,unknown);
  assert.equal((await render({legacy:true})).badges[0].textContent,unknown);
  const x=await render();x.ha.dropWatch();
  assert.equal(x.sync(sample()),unknown);assert.equal(x.sync(sample('off')),unknown);
 });
 test(surface+' mounted malformed own identity is an observed loss; exact old identity does not revive',async()=>{
   for(const malformed of [{...sample('unavailable'),attributes:{}},{...sample(),attributes:Object.create({id:'alpha'})},Object.create(sample()),{...sample(),attributes:{id:null}}]){
     const x=await render();assert.equal(x.sync(malformed),unknown);
     assert.equal(x.sync(sample()),unknown);
   }
   const y=await render();assert.equal(y.sync(sample('unavailable')),unknown);assert.equal(y.sync(sample('unknown')),unknown);
   assert.equal(y.sync(sample()),on);assert.equal(y.sync(sample('off')),off);
 });
 if(surface==='Native'){
   const observedMapLoss=(ha,panel)=>{
     const registry=ha.entities,epoch=panel.gatewayEpoch;assert(epoch?.entities.has(registry));
     let getterCalls=0;Object.defineProperty(ha,'entities',{configurable:true,enumerable:true,get(){getterCalls++;Object.defineProperty(ha,'entities',{configurable:true,enumerable:true,writable:true,value:registry});return registry;}});
     panel.applyHass();
     assert.equal(panel.gatewayEpoch,null);assert.equal(getterCalls,1);assert.equal(Object.getOwnPropertyDescriptor(ha,'entities').value,registry);
     panel.applyHass();assert(panel.gatewayEpoch?.entities.has(registry));assert.notEqual(panel.gatewayEpoch,epoch);
   };
   test('Native actual setter observed own registry map loss is sticky before and after restoring map',async()=>{
     const x=await render();assert.equal(x.badges[0].textContent,on);observedMapLoss(x.ha,x.panel);
     assert.equal(x.badges[0].textContent,unknown);assert.equal(x.sync(sample()),unknown);
     const fresh=await render();assert.equal(fresh.badges[0].textContent,on);
   });
   test('Native actual setter observed own registry map loss while held also retires captured epoch',async()=>{
     const x=await render({during:observedMapLoss});
     assert.equal(x.badges[0].textContent,unknown);assert.equal(x.sync(sample()),unknown);
   });
 }

}
