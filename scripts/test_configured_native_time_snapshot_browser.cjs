'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const files={'/zone.js':'zone.js','/brain-v7.js':'native_brain.js','/brain-scene-v5.js':'shared_brain_scene.js','/afterrun-review-v1.js':'afterrun_review_view.js','/zone-activity-v2.js':'zone_activity_panel.js'};
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const app of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://operation.fixture/**',route=>{const url=new URL(route.request().url());if(url.pathname==='/fixture')return route.fulfill({contentType:'text/html',body:'<meta charset=utf-8><script src="/zone.js"></script>'});
    const name=files[url.pathname];return name?route.fulfill({contentType:'application/javascript',path:path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action',app?(url.pathname==='/zone.js'?'zone-v27.js':url.pathname.slice(1)):name)}):route.abort();});
  await page.goto('http://operation.fixture/fixture');
  await page.evaluate(app=>{const anchor='binary_sensor.demo',rule='automation.alpha',at=app?'2026-12-24T10:00:00.123456Z':'2026-12-24T10:00:00.123Z',connection=Object.assign(new EventTarget(),{connected:true,haVersion:'2026.12.2'});
   const states={[anchor]:{entity_id:anchor,state:'on',attributes:{}},[rule]:{entity_id:rule,state:'on',last_updated:at,last_changed:at,context:{id:'first'},attributes:{id:'alpha',mode:'queued',current:3,max:5}}};
   const entities={[anchor]:{entity_id:anchor,area_id:'demo',labels:['habitus_zone','demo'],platform:'fixture'},[rule]:{entity_id:rule,area_id:'demo',labels:['demo'],platform:'automation'}};
   const rows=[{entity:rule,editor_id:'alpha',state:'on',name:'Alpha',sources:[],targets:[],steps:[]}];
   window.calls=[];window.hold=false;window.pending=null;window.watches=[];window.watchOK=true;window.bad=null;
   window.answer=()=>{const op={mode:'queued',reported_runs:3,configured_max:5,state_updated_at:app?'2026-12-24T10:00:00.123456+00:00':'2026-12-24T10:00:00.123488+00:00',native_state_updated_ms:Date.parse('2026-12-24T10:00:00.123Z')};const rules=structuredClone(rows);let key=rule;
     if(bad==='id')rules[0].editor_id='other';if(bad==='duplicate')rules.push({...rules[0]});if(bad==='time')op.state_updated_at='2026-12-24T10:00:00.123457+00:00';if(bad==='mode')op.mode='parallel';if(bad==='count')op.reported_runs=2;if(bad==='entity')key='automation.foreign';if(bad==='state')rules[0].state='off';if(bad==='max')op.configured_max=4;if(bad==='native-adjacent')op.native_state_updated_ms++;if(bad==='native-missing')delete op.native_state_updated_ms;if(bad==='native-bool')op.native_state_updated_ms=true;if(bad==='native-range')op.native_state_updated_ms=8640000000000001;if(bad==='native-type')op.native_state_updated_ms='123';
     if(bad==='exact')op.state_updated_at=at;
     if(bad==='app-coarse')op.state_updated_at='2026-12-24T10:00:00.123488+00:00';
     if(bad==='op-distant')op.state_updated_at='2022-12-24T10:00:00.123488+00:00';
     if(bad==='op-adjacent-later')op.state_updated_at='2026-12-24T10:00:00.124001+00:00';
     if(bad==='op-adjacent-earlier')op.state_updated_at='2026-12-24T10:00:00.122999+00:00';
     if(bad==='op-ambiguous-boundary')op.state_updated_at='2026-12-24T10:00:00.124000+00:00';
     // Actual stock State both 2026.12.2/.3: raw 1.001,
     // datetime.fromtimestamp(raw, UTC) exact .001000, int(raw*1000)=1000.
     if(bad==='float-boundary'){op.state_updated_at='1970-01-01T00:00:01.001000+00:00';op.native_state_updated_ms=1000;}
     const plan={at:new Date(Date.now()+3600000).toISOString(),zone:'Europe/Berlin',evaluated_at:new Date().toISOString(),state_updated_at:op.state_updated_at};
     if(bad==='plan-extra')plan.extra='no';if(bad==='plan-missing')delete plan.zone;if(bad==='plan-foreign-time')plan.state_updated_at='2026-12-24T10:00:00.123489Z';
     if(bad==='plan-invalid-date')plan.at='2026-02-31T12:00:00Z';if(bad==='plan-zone')plan.zone='Unknown/Bad';
     if(bad==='plan-horizon')plan.at=new Date(Date.now()+27*3600000).toISOString();if(bad==='plan-order')plan.evaluated_at=plan.at;
     if(bad==='plan-short')plan.at=new Date(Date.now()+4000).toISOString();
     if(bad==='plan-type')plan.zone=42;
     rules[0].configured_next_time=plan;window.plan=plan;window.returnedRule=rules[0];
     return {rules,rule_operations:{schema:'pilotsuite/rule-operations/1',rows:{[key]:op}}};};
   const watch=invalidate=>{const ticket={invalidate,stopped:false};watches.push(ticket);return {ready:Promise.resolve(watchOK),current:()=>watchOK&&!ticket.stopped,stop(){ticket.stopped=true;}};};
   const opt={user:{id:'fixture',is_admin:true},connection,states,config:{version:'2026.12.2'},panelContract:{legacy:false},...(app?{watchNativeRuleScope:watch,watchNativeBrainScope:watch}:{entities}),panels:{},async callWS(req){const key=req.type.split('/').pop();calls.push([key,req.anchor??null]);
    if(key==='workspace')return req.anchor?{zone:'Testzone',members:[],scenes:[],rule_parameters:[],subrooms:[],sensors:{items:[],truncated:false},device_scope:{devices:[],players:[],cameras:[]}}:{zones:[{anchor,name:'Testzone',state:'on'}]};
    if(key==='brain_topology'){const result=answer();if(hold)return new Promise(resolve=>pending=()=>resolve(result));return result;}
    if(key==='brain_runs')return {runs:[],active_paths:[]};if(key==='zone_activity')return {zone:anchor,timeline:[],actions:[]};throw Error('unexpected '+key);}};
   const panel=document.createElement('ps-zone-action');panel.start=()=>{};if(app)panel.dataset.pilotAppShell='true';window.panel=panel;window.opt=opt;panel.hass=opt;if(app)document.body.append(panel);else{const stock=document.createElement('home-assistant');stock.hass=opt;stock.append(panel);document.body.append(stock);window.stock=stock;}
   window.openRules=()=>panel.showNativeRules(anchor,null,null,{section:'rules'});window.openBrain=()=>panel.showNativeBrain(anchor,null,{rule});
   window.changed=()=>{opt.states[rule]={...opt.states[rule]};panel.hass={...opt,states:{...opt.states}};};window.invalidate=()=>{for(const t of [...watches])if(!t.stopped)t.invalidate();};window.openBrain();
  },app);

  const panel=page.locator('ps-zone-action'),snapshot=panel.locator('[data-brain-configured-time-snapshot]'),live=panel.locator('[data-brain-configured-next-time]'),heading=panel.getByRole('heading',{name:'Regelkarte: Alpha',exact:true});
  async function positive(){await heading.waitFor();await snapshot.waitFor({state:'visible'});assert.match(await snapshot.textContent(),/^Konfigurierter Zeitpunkt beim Abruf \(Stand .*\): .*Europe\/Berlin.*Native-Zeitabgleich auf Millisekunden begrenzt; keine Live-Prognose oder Ausführung bestätigt\.$/);assert(!await live.isVisible());assert.equal(await snapshot.count(),1);assert(await snapshot.evaluate(el=>el.scrollWidth<=el.clientWidth+1));}
  const calls=()=>page.evaluate(()=>window.calls);
  async function fresh(bad=null){await page.evaluate(b=>{window.bad=b;openBrain();},bad);await heading.or(panel.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true})).waitFor();}
  async function hidden(before){await snapshot.waitFor({state:'hidden'});assert(!await snapshot.isVisible());assert.deepEqual(await calls(),before);}
  await heading.waitFor().catch(async err=>{console.log(await panel.evaluate(el=>el.shadowRoot.innerText??el.shadowRoot.textContent),await calls());throw err;});
  if(app){
    await live.waitFor({state:'visible'});assert.equal(await snapshot.count(),0);
    await fresh('app-coarse');await live.waitFor({state:'hidden'});assert.equal(await snapshot.count(),0);
    console.log('App '+width+' exact note unchanged and same-ms mismatch never gains Native fallback');await page.close();continue;
  }
  await positive();
  const baseline=await calls();assert(baseline.filter(([key,anchor])=>key==='brain_topology'&&anchor==='binary_sensor.demo').length===1);
  assert(!await panel.locator('.brain-verified-edge,.brain-running-path').count());
  await page.evaluate(()=>changed());await hidden(baseline);
  await fresh('exact');await live.waitFor({state:'visible'});assert(!await snapshot.isVisible());
  for(const bad of ['id','duplicate','mode','count','entity','state','max','native-bool','native-range','native-type','native-missing','native-adjacent',
      'op-distant','op-adjacent-later','op-adjacent-earlier','op-ambiguous-boundary','plan-extra','plan-missing','plan-foreign-time','plan-invalid-date','plan-zone','plan-horizon','plan-order','plan-short','plan-type']){
    await fresh(bad);await snapshot.waitFor({state:'hidden'});assert(!await snapshot.isVisible(),bad);
  }
  // Proven binary64 boundary permitted, not generic adjacent-ms tolerance.
  await page.evaluate(()=>{window.originalState=opt.states['automation.alpha'];opt.states['automation.alpha']={...originalState,last_changed:'1970-01-01T00:00:01.000Z',last_updated:'1970-01-01T00:00:01.000Z'};panel.hass={...opt};});
  await fresh('float-boundary');await positive();
  await page.evaluate(()=>{opt.states['automation.alpha']=originalState;panel.hass={...opt};});await snapshot.waitFor({state:'hidden'});
  await page.evaluate(()=>{bad=null;hold=true;pending=null;openBrain();});await page.waitForFunction(()=>typeof pending==='function');
  const held=await calls();await page.evaluate(()=>{const original=opt.states['automation.alpha'];changed();opt.states['automation.alpha']=original;panel.hass={...opt,states:{...opt.states}};hold=false;pending();pending=null;});
  await heading.waitFor();await hidden(held);
  // Same object mutations and replacement of the precise returned context.
  for(const mutate of ['plan','replace-plan','editor']){
    await fresh();await positive();const before=await calls();await page.evaluate(m=>{if(m==='plan')plan.zone='UTC';else if(m==='replace-plan')returnedRule.configured_next_time={...plan};else returnedRule.editor_id='other';panel.hass={...opt};},mutate);await hidden(before);
  }
  await page.evaluate(()=>{opt.config.version='2026.12.1';opt.connection.haVersion='2026.12.1';panel.hass={...opt};});await fresh();assert(!await snapshot.isVisible());
  await page.evaluate(()=>{opt.config.version='2026.12.2';opt.connection.haVersion='2026.12.2';stock.hass=opt;panel.hass={...opt};});
  // Selection retirement on actual Back to the same already-read zone.
  await fresh();await positive();let before=await calls();
  await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Testzone',exact:true}).click();
  await panel.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
  const marker=panel.locator('[data-brain-configured-rule="automation.alpha"]');if(!await marker.isVisible())await marker.evaluate(el=>el.closest('details').open=true);
  await marker.click();await heading.waitFor();await hidden(before);
  // Old draw completing after fresh deliberate selection cannot clear fresh lease.
  await page.evaluate(()=>{hold=true;pending=null;openBrain();});await page.waitForFunction(()=>typeof pending==='function');
  await page.evaluate(()=>{window.oldResponse=pending;hold=false;pending=null;openBrain();});await positive();
  before=await calls();await page.evaluate(()=>{window.freshLease=panel.ruleOperationProof;oldResponse();oldResponse=null;});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await positive();assert.equal(await page.evaluate(()=>panel.ruleOperationProof===freshLease),true);assert.deepEqual(await calls(),before);
  for(const invalidate of ['area','owner','role','actor','socket','hidden','page','utility']){
    await fresh();await positive();before=await calls();
    await page.evaluate(kind=>{
      if(kind==='area'||kind==='owner'){const row=opt.entities[kind==='area'?'automation.alpha':'binary_sensor.demo'];row.area_id='other';panel.hass={...opt};row.area_id='demo';panel.hass={...opt};}
      else if(kind==='actor'||kind==='role'){panel.hass={...opt,user:{id:kind==='actor'?'other':'fixture',is_admin:kind==='actor'}};panel.hass={...opt};}
      else if(kind==='socket'){panel.hass={...opt,connection:Object.assign(new EventTarget(),{connected:true,haVersion:'2026.12.2'})};panel.hass={...opt};}
      else if(kind==='hidden'){Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;}
      else if(kind==='page'){window.dispatchEvent(new PageTransitionEvent('pagehide'));window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));}
      else {opt.panels['pilotsuite-dokumentation']={url_path:'pilotsuite-dokumentation'};panel.hass={...opt};void panel.openNativeUtility('pilotsuite-dokumentation',panel.shadowRoot.querySelector('button'));}
    },invalidate);
    await hidden(before);
    if(invalidate==='utility')await page.evaluate(()=>panel.closeNativeUtility(false));
  }
  await fresh();await positive();before=await calls();await snapshot.waitFor({state:'hidden',timeout:17000});await hidden(before);
  assert((await calls()).every(([key])=>['workspace','brain_topology','brain_runs','zone_activity'].includes(key)));
  console.log('Native '+width+' dated snapshot only, exact note exclusive, malformed/foreign/precision/held/selection/old callback/registry/actor/socket/page/utility/expiry, no added request or pulse');
  await page.close();
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
