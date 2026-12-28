'use strict';
// Actual stock HA config-entry and owning App PKCE host. Only test Supervisor
// metadata/ingress transport is simulated. Genuine current visible-house presence aggregate and registry withdrawal.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-qualified-humidity-stock-'));
const PREFIX='PILOTSUITE_PROTOCOL:';
function start(exe,script,args,prefix){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const exit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal}))),out=readline.createInterface({input:child.stdout});
 const messages=[];let waiter=null;
 out.on('line',raw=>{if(!raw.startsWith(prefix)){if(prefix===PREFIX)console.log(raw);return;}
  const row=JSON.parse(prefix===PREFIX?raw.slice(prefix.length):raw);if(waiter&&waiter.predicate(row)){const cb=waiter;waiter=null;clearTimeout(cb.timer);cb.resolve(row);}else messages.push(row);});
 function wait(predicate,timeout=150000){return new Promise((resolve,reject)=>{
  const i=messages.findIndex(predicate);if(i>=0){resolve(messages.splice(i,1)[0]);return;}
  assert.equal(waiter,null);const timer=setTimeout(()=>{waiter=null;reject(Error('fixture response timeout'));},timeout);waiter={predicate,resolve,timer};
  void exit.then(()=>{if(waiter?.timer===timer){waiter=null;clearTimeout(timer);reject(Error('fixture exited'));}});
 });}
 return {child,wait,exit,out,ready:wait(data=>prefix===PREFIX?!!data.browser:!!data.workspace)};
}
(async()=>{
 let browser;
 const version=process.env.PILOTSUITE_EXPECTED_CORE||process.env.PS_CORE_VERSION||'2026.12.3',width=Number(process.env.PROBE_WIDTH||1280),packaged=(process.env.PROBE_SURFACE||'app')==='app';assert(['2026.12.2','2026.12.3'].includes(version));assert([320,1280].includes(width));
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-sidebar',...(packaged?['--native-app-host']:[]),'--native-qualified-humidity'],PREFIX);
 const app=packaged?start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"'):null;
 try{
  const [data,ap]=await Promise.all([core.ready,app?.ready]),origin='http://127.0.0.1:'+data.port,appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname,scope=data.qualified_humidity;
  assert.equal(data.version,version);assert(scope);assert(scope.anchor&&scope.owner_id&&/^sensor\.[a-z0-9_]+_luftfeuchtigkeit$/.test(scope.initial.entity));
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  for(const name of ['native.py','zone.js'])assert.equal(scope.source_hashes[name],hash(fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action',name))));
  const ask=(operation,value)=>{const reply=core.wait(r=>r.humidity_audit===operation,10000);core.child.stdin.write(JSON.stringify({operation,...(value!==undefined?{value}:{})})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320,reducedMotion:width===320?'reduce':'no-preference'}),page=await context.newPage();page.setDefaultTimeout(25000);
  const requests=[],results=[],writes=[],mock=[],auths=[],served={};const nativeAssets=[];if(!packaged)context.on('response',response=>{const url=new URL(response.url());if(url.origin===origin&&response.ok()&&url.pathname==='/pilotsuite-single-action/zone-v27.js')nativeAssets.push(response.body().then(bytes=>{served['zone-v27.js']=hash(bytes);}));});let popupCount=0,nextSocket=0,holdMatch=false,heldRelease=null;const registryEvents=[],forbidden=[];
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),scoped=new Map(),eventTypes=new Map(),socketId=++nextSocket;
   socket.onMessage(raw=>{
    const r=typeof raw==='string'?JSON.parse(raw):null;let result;if(r?.type==='auth')auths.push(socketId);if(r?.type==='subscribe_events')eventTypes.set(r.id,r.event_type);
    if(packaged&&r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
    else if(packaged&&r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(packaged&&r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
    else if(packaged&&r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
    if(r?.type?.startsWith('pilotsuite_single_action/')||r?.type==='history/history_during_period'){
     const request={socketId,type:r.type,anchor:r.anchor,entity:r.entity,revision:r.revision,operation:r.operation,peer:r.peer,intent:r.include_intent_preview,atmosphere:r.include_atmosphere_preview,entity_ids:r.entity_ids,keys:Object.keys(r).sort()};requests.push(request);scoped.set(r.id,request);
    }
    if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
       /^pilotsuite_single_action\/(?:confirm|preview|parameter|temperature|zone_media_command|vacuum|scene_(?!difference$)|automation_yaml|end_preview|confirm_grants|zone_label_membership)/.test(r?.type??''))writes.push(r.type);
    if(/(?:styx|hermes|provider|model|conversation|llm|chat)/i.test(r?.type??'')){forbidden.push(r.type);return;}
    server.send(raw);
   });
   server.onMessage(raw=>{
    const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
    const forward=[];let held=false;
    for(const r of Array.isArray(decoded)?decoded:[decoded]){
     if(r?.type==='event'&&eventTypes.has(r.id))registryEvents.push({socketId,type:eventTypes.get(r.id),entity:r.event?.data?.entity_id,action:r.event?.data?.action});
     if(r?.type==='result'&&scoped.has(r.id)){
      const request=scoped.get(r.id);results.push({request,success:r.success,error:r.error?.code??null,result:r.result});scoped.delete(r.id);

     }
     forward.push(r);
    }
    if(!held)socket.send(raw);else if(forward.length)socket.send(JSON.stringify(Array.isArray(decoded)?forward:forward[0]));
   });
  });
  await context.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
   const relative=(packaged&&u.pathname.startsWith(ingress))?u.pathname.slice(ingress.length):u.pathname;
   if((packaged&&u.pathname.startsWith(ingress))&&!['GET','HEAD'].includes(r.request().method())||/(?:^|\/)(?:api\/(?:styx|hermes|chat|providers?|models|assist)|v1\/(?:chat\/completions|models))/.test(relative)){forbidden.push(relative);return r.abort();}
   if((packaged&&u.pathname.startsWith(ingress))){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers),body=Buffer.from(await f.arrayBuffer());delete headers['content-encoding'];delete headers['content-length'];const name=['workspace.js','zone-v27.js'].find(name=>u.pathname.endsWith('/'+name));if(name&&f.ok)served[name]=hash(body);return r.fulfill({status:f.status,headers,body});}
   return r.continue();
  });
  await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(data.browser.username);await page.locator('input[name="password"]').fill(data.browser.password);
  let loginStatus=null,loginType=null;
  try{
   const submitted=page.waitForResponse(response=>response.request().method()==='POST'&&/^\/auth\/login_flow\/[A-Za-z0-9]+$/.test(new URL(response.url()).pathname));
   await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();
   const response=await submitted;loginStatus=response.status();loginType=(await response.json()).type;
   assert.equal(loginType,'create_entry');
   await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true,null,{timeout:60000});
  }catch(error){
   const state=await page.evaluate(()=>({pathname:location.pathname,hasHomeAssistant:!!document.querySelector('home-assistant'),connected:document.querySelector('home-assistant')?.hass?.connection?.connected===true,admin:document.querySelector('home-assistant')?.hass?.user?.is_admin===true})).catch(()=>null);
   console.log('stock login diagnosis',JSON.stringify({status:loginStatus,type:['create_entry','form','abort'].includes(loginType)?loginType:loginType===null?null:'other',state}));throw error;
  }
  const actor=await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);
  let view=page;
  if(packaged){
    await page.goto(origin+'/fixture_pilot_app');const ha=page.locator('ha-panel-app');await ha.waitFor();view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');
    await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
    const close=view.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
    const connect=view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([page.waitForEvent('popup'),connect.click()]);
    await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
    if(await field.isVisible()){await field.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
  }else{
    await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
  }
  const panel=view.locator('ps-zone-action').first();await panel.getByRole('button',{name:/^native presence 2(?:\s|$)/i}).first().waitFor({timeout:30000});assert.equal(context.pages().length,1);
  if(width!==1280){await page.setViewportSize({width,height:900});await page.waitForTimeout(300);}page.on('popup',()=>popupCount++);
  const contract=await panel.evaluate(el=>({mode:el.ha.panelContract?.mode,nativeEntry:el.ha.panelContract?.nativeEntry,legacy:el.ha.panelContract?.legacy,admin:el.ha.user?.is_admin,connected:el.ha.connection?.connected}));
  console.log('actual humidity host contract',JSON.stringify(contract),'core',version,'width',width,'App',packaged);
  assert(contract.admin&&contract.connected);if(packaged)assert.deepEqual(contract,{mode:'native',nativeEntry:true,legacy:false,admin:true,connected:true});
  assert.equal(await panel.evaluate(el=>{el.ownerDocument.defaultView.fixtureRoute={panel:el,document:el.ownerDocument,connection:el.ha.connection,actor:el.ha.user.id};return el.ha.user.id;}),actor);
  const sameHost=async()=>{assert.deepEqual(await panel.evaluate(el=>{const prior=el.ownerDocument.defaultView.fixtureRoute;return {panel:prior?.panel===el,document:prior?.document===el.ownerDocument,socket:prior?.connection===el.ha.connection,actor:prior?.actor===el.ha.user.id,connected:el.ha.connection.connected===true};}),{panel:true,document:true,socket:true,actor:true,connected:true});assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id),actor);assert.equal(context.pages().length,1);assert.equal(popupCount,0);};
  const id=scope.initial.entity,zone=panel.getByRole('button',{name:/^native presence 2(?:\s|$)/i}).first(),overviewValue=zone.locator('[data-ps-sensor-reading="'+id+'"]'),overviewItem=overviewValue.locator('..');
  const overview=()=>requests.filter(r=>r.type==='pilotsuite_single_action/workspace'&&!r.anchor);
  const primary=()=>requests.filter(r=>r.type==='pilotsuite_single_action/workspace'&&r.anchor===scope.anchor&&r.keys.join(',')==='anchor,id,type');
  const scoped=()=>requests.filter(r=>r.type==='pilotsuite_single_action/workspace');
  const result=r=>results.find(x=>x.request===r);
  const audit=async(op='humidity-audit',value)=>{const a=await ask(op,value);assert.deepEqual(a.registry_events,[]);assert.deepEqual(a.services,[]);assert.equal(a.snapshot.id,scope.initial.id);return a;};
  const known=raw=>['0','57','100'].includes(raw),text=raw=>raw==='unknown'?'Unbekannt (HA)':known(raw)?raw+' %':'Nicht bestätigt';
  const noOther=()=>{assert.deepEqual(writes,[]);assert.deepEqual(forbidden,[]);};
  const initial=await audit();assert.deepEqual(initial.snapshot,scope.initial);
  await overviewValue.filter({hasText:/^57 %$/}).waitFor();await zone.waitFor();
  const physical=overview().at(-1).socketId;assert.equal(auths.filter(x=>x===physical).length,1);
  const initialWire=result(overview().at(-1));assert(initialWire?.success);assert(initialWire.result.zones.find(r=>r.anchor===scope.anchor).climate_summary.some(r=>r.entity===id&&r.kind==='humidity'));
  const checkLiveState=async a=>{
    const loc=await panel.evaluate((el,entity)=>{const s=el.ha.states[entity];return {state:s.state,entity:s.entity_id,context:s.context?.id,updated:s.last_updated};},id);
    assert.equal(loc.state,a.snapshot.state);assert.equal(loc.entity,id);assert.equal(loc.context,a.snapshot.context);assert.equal(Date.parse(loc.updated),Date.parse(a.snapshot.updated));
  };
  const change=async raw=>{const a=await audit('humidity-change',raw);await panel.evaluate((el,{id,raw})=>{if(el.ha.states[id]?.state===raw)return;return new Promise((ok,fail)=>{const start=performance.now(),timer=setInterval(()=>{if(el.ha.states[id]?.state===raw){clearInterval(timer);ok();}else if(performance.now()-start>10000){clearInterval(timer);fail(Error('actual stock State not observed'));}},25);});},{id,raw});await checkLiveState(a);return a;};
  const verifyOverview=async raw=>{
    await overviewValue.filter({hasText:(raw==='unknown'?/^Unbekannt \(HA\)$/:new RegExp('^'+text(raw)+'$'))}).waitFor({state:'attached'});
    assert.equal(await overviewValue.textContent(),text(raw));assert.equal(await overviewItem.isVisible(),raw==='unknown'||known(raw));
  };
  const baseline=scoped().length;
  for(const raw of ['-1','0','101','100','999','unknown','57']){await change(raw);await verifyOverview(raw);assert.equal(scoped().length,baseline);await sameHost();}
  await zone.click();await panel.getByRole('heading',{name:'native presence 2',exact:true}).waitFor();
  const card=panel.locator('.metric-grid [data-ps-metric-kind="humidity"]'),metric=card.locator('[data-ps-sensor-reading="'+id+'"]');
  await metric.waitFor();assert.equal(await metric.textContent(),'57 %');
  const selected=result(primary().at(-1));assert(selected?.success&&selected.request.socketId===physical);assert(selected.result.readings.some(r=>r.entity===id&&r.kind==='humidity'&&r.value===57));
  // The actual Native 320 viewport starts the existing chart's pre/post
  // source checks after the metric text mounts. Warm that one chart before
  // measuring State-transition I/O; no other or repeated scope is admitted.
  if(!packaged){
    const primaryIndex=requests.indexOf(selected.request);assert(primaryIndex>=0);
    await card.scrollIntoViewIfNeeded();
    const endpoint=card.locator('[data-ps-history-end-point]');await endpoint.waitFor({timeout:30000});
    const late=requests.slice(primaryIndex+1).filter(r=>r.type==='pilotsuite_single_action/workspace');
    console.log('actual Native chart warmup scoped request keys',JSON.stringify(late.map(r=>({keys:r.keys,anchor:r.anchor,socketId:r.socketId}))));
    assert.equal(late.length,3);
    const deviceKeys=['anchor','id','include_device_scope','include_rule_parameters','type'],historyKeys=['anchor','id','include_history_sources','type'];
    assert.equal(late.filter(r=>r.keys.join(',')===deviceKeys.join(',')).length,1);
    assert.equal(late.filter(r=>r.keys.join(',')===historyKeys.join(',')).length,2);
    for(const r of late){assert.equal(r.anchor,scope.anchor);assert.equal(r.socketId,physical);assert(result(r)?.success);}
    const histories=requests.slice(primaryIndex+1).filter(r=>r.type==='history/history_during_period');
    assert.equal(histories.length,1);assert.deepEqual(histories[0].entity_ids,[id]);assert(result(histories[0])?.success);
  }
  const selectedScope=scoped().length;
  for(const raw of ['-1','0','101','100','999','unknown','57']){
    await change(raw);await metric.filter({hasText:(raw==='unknown'?/^Unbekannt \(HA\)$/:new RegExp('^'+text(raw)+'$'))}).waitFor({state:'attached'});
    assert.equal(await metric.textContent(),text(raw));assert(await metric.isVisible());if(scoped().length!==selectedScope)console.log('unexpected live scoped delta',JSON.stringify(scoped().slice(selectedScope).map(r=>({keys:r.keys,anchor:r.anchor,socketId:r.socketId}))));assert.equal(scoped().length,selectedScope);await sameHost();
  }
  await change('999');assert.equal(await metric.textContent(),'Nicht bestätigt');
  const recorded=await audit('humidity-history');for(const raw of ['-1','0','101','100','999','57'])assert(recorded.history.some(r=>r.state===raw),'actual Recorder missing '+raw);
  const beforeReopen=primary().length;
  await panel.getByRole('button',{name:'Alle Zonen',exact:true}).click();await zone.waitFor();assert.equal(await overviewItem.isVisible(),false);await zone.click();await panel.getByRole('heading',{name:'native presence 2',exact:true}).waitFor();
  assert.equal(primary().length,beforeReopen+1);const invalid=result(primary().at(-1));assert(invalid?.success&&invalid.request.socketId===physical);
  assert(!invalid.result.readings.some(r=>r.kind==='humidity'));assert.equal(invalid.result.sensors.items.find(r=>r.entity===id).state,'999');assert.equal(await card.count(),0);
  const raw=panel.locator('.ps-workspace-sensors [data-ps-sensor-reading="'+id+'"]');await raw.waitFor();assert.equal(await raw.textContent(),'999 %');
  const currentScope=scoped().length;await change('-1');await raw.filter({hasText:/^-1 %$/}).waitFor();assert.equal(scoped().length,currentScope);await change('57');
  await raw.filter({hasText:/^57 %$/}).waitFor();assert.equal(await card.count(),0);assert.equal(scoped().length,currentScope);
  await panel.getByRole('button',{name:'Alle Zonen',exact:true}).click();await zone.waitFor();await verifyOverview('57');await zone.click();await panel.getByRole('heading',{name:'native presence 2',exact:true}).waitFor();
  await metric.waitFor();assert.equal(await metric.textContent(),'57 %');const final=result(primary().at(-1));assert(final?.success&&final.request.socketId===physical&&final.result.readings.some(r=>r.entity===id&&r.value===57));
  const finalAudit=await audit('humidity-history');assert.equal(finalAudit.snapshot.state,'57');for(const raw of ['-1','0','101','100','999','57'])assert(finalAudit.history.some(r=>r.state===raw));
  assert.equal(primary().length,beforeReopen+2);assert(primary().every(r=>r.socketId===physical));assert.equal(auths.filter(x=>x===physical).length,1);await sameHost();noOther();
  if(packaged)for(const [name,file] of [['workspace.js','pilotsuite/pilotsuite/web/workspace.js'],['zone-v27.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']])assert.equal(served[name],hash(fs.readFileSync(path.join(root,file))));
  else{await Promise.all(nativeAssets);assert.equal(served['zone-v27.js'],scope.source_hashes['zone.js']);}
  console.log('PASS genuine qualified humidity',version,width,packaged?'App':'Native','actual registered stock HA State -1/101/999 neutral qualified, 0/100 valid, raw current and actual literal Recorder samples preserved, fresh invalid excludes summary and valid reopen recovers, no additional scoped reads on live changes, same actor/socket/doc and zero services');await context.close();
 }finally{
  await browser?.close();for(const f of [core,app].filter(Boolean)){try{f.child.stdin.end();}catch{}let timer;const exited=await Promise.race([f.exit,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})]);clearTimeout(timer);f.out.close();if(!exited){f.child.kill();throw Error('Disposable fixture failed to stop');}assert.deepEqual(exited,{code:0,signal:null});}fs.rmSync(tmp,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
