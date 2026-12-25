'use strict';
// Actual stock HA config-entry and owning App PKCE host. Only test Supervisor
// metadata/ingress transport is simulated. Genuine current visible-house presence aggregate and registry withdrawal.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-house-weather-stock-'));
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
 const version=process.env.PILOTSUITE_EXPECTED_CORE||process.env.PS_CORE_VERSION||'2026.12.3',width=Number(process.env.PROBE_WIDTH||1280);assert(['2026.12.2','2026.12.3'].includes(version));assert.equal(width,1280);
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-sidebar','--native-app-host','--native-house-weather-app'],PREFIX);
 const app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,appURL=new URL(ap.workspace),ingress=appURL.pathname,scope=data.app_house_presence;
  assert.equal(data.version,version);assert(scope);assert(scope.anchors.length===13&&new Set(scope.anchors).size===13&&scope.target===scope.anchors[0]&&scope.change===scope.anchors[1]);
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  for(const name of ['native.py','house_presence_observation.py','house_weather_observation.py','zone.js'])assert.equal(scope.source_hashes[name],hash(fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action',name))));
  const ask=operation=>{const reply=core.wait(r=>r.weather_audit===operation,10000);core.child.stdin.write(JSON.stringify({operation})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320,reducedMotion:width===320?'reduce':'no-preference'}),page=await context.newPage();page.setDefaultTimeout(25000);
  const requests=[],results=[],writes=[],mock=[],auths=[],served={};let popupCount=0,nextSocket=0,holdMatch=false,heldRelease=null;const registryEvents=[],forbidden=[],registryWire=[],activeRegistry=new Map();const registryTypes=new Set(['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated']);
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),scoped=new Map(),eventTypes=new Map(),socketId=++nextSocket;
   socket.onMessage(raw=>{
    const r=typeof raw==='string'?JSON.parse(raw):null;let result;if(r?.type==='auth')auths.push(socketId);if(r?.type==='subscribe_events'){
      eventTypes.set(r.id,r.event_type);
      if(registryTypes.has(r.event_type)){activeRegistry.set(socketId+':'+r.id,{socketId,event:r.event_type});registryWire.push({socketId,event:r.event_type,type:'subscribe',id:r.id});}
    }else if(r?.type==='unsubscribe_events'){
      const key=socketId+':'+r.subscription,previous=activeRegistry.get(key);
      if(previous){activeRegistry.delete(key);registryWire.push({socketId,event:previous.event,type:'unsubscribe',id:r.subscription});}
    }
    if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
    else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
    else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
    if(r?.type?.startsWith('pilotsuite_single_action/')||r?.type==='history/history_during_period'){
     const request={socketId,type:r.type,anchor:r.anchor,entity:r.entity,revision:r.revision,operation:r.operation,peer:r.peer,intent:r.include_intent_preview,atmosphere:r.include_atmosphere_preview,keys:Object.keys(r).sort()};requests.push(request);scoped.set(r.id,request);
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
   const relative=u.pathname.startsWith(ingress)?u.pathname.slice(ingress.length):u.pathname;
   if(u.pathname.startsWith(ingress)&&!['GET','HEAD'].includes(r.request().method())||/(?:^|\/)(?:api\/(?:styx|hermes|chat|providers?|models|assist)|v1\/(?:chat\/completions|models))/.test(relative)){forbidden.push(relative);return r.abort();}
   if(u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers),body=Buffer.from(await f.arrayBuffer());delete headers['content-encoding'];delete headers['content-length'];const name=['workspace.js','zone-v27.js'].find(name=>u.pathname.endsWith('/'+name));if(name&&f.ok)served[name]=hash(body);return r.fulfill({status:f.status,headers,body});}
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
  await page.goto(origin+'/fixture_pilot_app');const ha=page.locator('ha-panel-app');await ha.waitFor();const view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');
  await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
  const close=view.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
  const connect=view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([page.waitForEvent('popup'),connect.click()]);
  await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
  if(await field.isVisible()){await field.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
  const panel=view.locator('ps-zone-action').first();await panel.getByRole('button',{name:/^native presence 11(?:\s|$)/i}).first().waitFor({timeout:30000});assert.equal(context.pages().length,1);
  if(width!==1280){await page.setViewportSize({width,height:900});await page.waitForTimeout(300);}page.on('popup',()=>popupCount++);
  const contract=await panel.evaluate(el=>({mode:el.ha.panelContract?.mode,nativeEntry:el.ha.panelContract?.nativeEntry,legacy:el.ha.panelContract?.legacy,admin:el.ha.user?.is_admin,connected:el.ha.connection?.connected}));
  console.log('actual App contract',JSON.stringify(contract),'core',version,'width',width);
  assert.deepEqual(contract,{mode:'native',nativeEntry:true,legacy:false,admin:true,connected:true});
  assert.equal(await panel.evaluate(el=>{el.ownerDocument.defaultView.fixtureRoute={panel:el,document:el.ownerDocument,connection:el.ha.connection,actor:el.ha.user.id};return el.ha.user.id;}),actor);
  const sameHost=async()=>{assert.deepEqual(await panel.evaluate(el=>{const prior=el.ownerDocument.defaultView.fixtureRoute;return {panel:prior?.panel===el,document:prior?.document===el.ownerDocument,socket:prior?.connection===el.ha.connection,actor:prior?.actor===el.ha.user.id,connected:el.ha.connection.connected===true};}),{panel:true,document:true,socket:true,actor:true,connected:true});assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id),actor);assert.equal(context.pages().length,1);assert.equal(popupCount,0);};
  const overview=panel.locator('[data-ps-zone-overview]'),summary=panel.locator('[data-ps-presence-summary]'),coverage=summary.locator('[data-ps-presence-coverage]');
  const weather=panel.locator('[data-ps-house-weather]'),stamp=weather.locator('.ps-house-weather-time'),time=stamp.locator('time');
  const readRequests=()=>requests.filter(r=>r.type==='pilotsuite_single_action/workspace'&&!r.anchor),lastRead=()=>results.filter(x=>readRequests().includes(x.request)&&x.success).at(-1);
  const audit=async op=>{const a=await ask(op);assert.deepEqual(a.services,[]);return a;};
  const noOther=()=>{assert.deepEqual(writes,[]);assert.deepEqual(forbidden,[]);};
  const exactWire=(entry,receipt)=>{
    assert(entry?.success);assert.deepEqual(entry.result.weather_observation,receipt.weather);assert.deepEqual(entry.result.presence_observation,receipt.house.presence_observation);
    const normalized=rows=>rows.map(({anchor,state,visual_id})=>({anchor,state,visual_id})).sort((a,b)=>a.anchor.localeCompare(b.anchor));
    assert.deepEqual(normalized(entry.result.zones),normalized(receipt.house.zones));
  };
  const full=async()=>{await coverage.getByText('Datenabdeckung: 12/13 sichtbare Zonen mit bekanntem Anwesenheitszustand',{exact:true}).waitFor();assert.deepEqual(await summary.locator('[data-presence-summary-state]').allTextContents(),['1 mit gemeldeter Anwesenheit','11 ohne gemeldete Anwesenheit','1 unbekannt']);assert.equal(await overview.locator('[data-ps-presence-anchor]').count(),13);};
  const condition=async(label,receipt)=>{
    await weather.getByText(label,{exact:true}).waitFor();
    assert(await stamp.isVisible());const rendered=await time.getAttribute('datetime');assert(rendered);
    const normalize=x=>{const m=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/.exec(x);assert(m);return m[1]+'.'+(m[2]||'').padEnd(6,'0')+'Z';};
    assert.equal(normalize(rendered),normalize(receipt.snapshot.updated));
    const actual=await panel.evaluate((el,entity)=>{const s=el.ha.states[entity];return {entity:s.entity_id,state:s.state,updated:s.last_updated,context:s.context?.id};},receipt.snapshot.entity);
    assert.equal(actual.entity,receipt.snapshot.entity);assert.equal(actual.state,receipt.snapshot.state);assert.equal(normalize(actual.updated),normalize(receipt.snapshot.updated));assert.equal(actual.context,receipt.snapshot.context);
  };
  const neutralWeather=async()=>{await weather.getByText('Nicht verfügbar',{exact:true}).waitFor();assert.equal(await stamp.isVisible(),false);assert.equal(await time.getAttribute('datetime'),null);assert.equal(await time.textContent(),'');};
  const withdrawn=async()=>{await neutralWeather();await summary.waitFor({state:'detached'});assert.equal(await coverage.count(),0);assert.equal(await overview.locator('[data-ps-presence-anchor]').count(),13);};
  const initial=await audit('weather-audit');assert.deepEqual(initial.snapshot,scope.weather_before);assert.deepEqual(initial.weather,scope.weather_receipt);assert.deepEqual(initial.house,scope.receipt);assert.deepEqual(initial.registry_events,[]);
  await full();await condition('Sonnig',initial);exactWire(lastRead(),initial);const physical=lastRead().request.socketId;assert.equal(auths.filter(id=>id===physical).length,1);await sameHost();noOther();
  const facade=await panel.evaluate(el=>({hasRegistry:el.ha.entities!==undefined&&el.ha.entities!==null,actor:el.ha.user.id,connected:el.ha.connection.connected}));assert.equal(facade.hasRegistry,false);assert.equal(facade.actor,actor);assert(facade.connected);
  const active=()=>Array.from(activeRegistry.values()).filter(v=>v.socketId===physical).map(v=>v.event).sort();
  const exactSet=[...registryTypes].sort();
  assert.deepEqual(active(),exactSet);
  const watchBaseline=registryWire.length,baseline=readRequests().length,allBaseline=requests.length;
  const rain=await audit('weather-rain');assert.deepEqual(rain.house,initial.house);assert.deepEqual(rain.registry_events,[]);assert.equal(rain.snapshot.state,'rainy');assert.notEqual(rain.snapshot.context,initial.snapshot.context);assert.notEqual(rain.snapshot.updated,initial.snapshot.updated);
  assert.deepEqual({...rain.snapshot,state:initial.snapshot.state,updated:initial.snapshot.updated,context:initial.snapshot.context},initial.snapshot);assert.equal(rain.weather.condition,'rainy');await condition('Regen',rain);await full();assert.equal(readRequests().length,baseline);assert.equal(registryWire.length,watchBaseline);noOther();await sameHost();
  const beforeEvents=registryEvents.length,revoked=await audit('weather-revoke');assert(revoked.revoked);assert.deepEqual(revoked.snapshot,{...rain.snapshot,labels:[]});assert.deepEqual(revoked.house,rain.house);assert.deepEqual(revoked.weather,{basis:'explicit_native_house_weather_reference',status:'unknown'});
  const expectedEvents=[{type:'entity_registry_updated',id:rain.snapshot.entity,action:'update'}];assert.deepEqual(revoked.registry_events,expectedEvents);
  await withdrawn();assert.equal(readRequests().length,baseline);
  const notice=registryEvents.slice(beforeEvents).filter(x=>x.socketId===physical&&x.type==='entity_registry_updated'&&x.entity===rain.snapshot.entity&&x.action==='update');assert.equal(notice.length,1);assert.deepEqual(active(),[]);
  const freshLink=view.getByRole('link',{name:'Zonenübersicht',exact:true});if(!await freshLink.isVisible())await view.getByRole('navigation',{name:'Arbeitsbereiche',exact:true}).getByText('Habitus-Zonen',{exact:true}).click();
  await freshLink.waitFor();await freshLink.click();await full();await neutralWeather();assert.equal(readRequests().length,baseline+1);exactWire(lastRead(),revoked);assert.equal(lastRead().request.socketId,physical);assert.deepEqual(active(),exactSet);
  const restoreEvents=registryEvents.length,restored=await audit('weather-restore');assert(!restored.revoked);assert.deepEqual(restored.snapshot,rain.snapshot);assert.deepEqual(restored.house,rain.house);assert.deepEqual(restored.weather,rain.weather);assert.deepEqual(restored.registry_events,[...expectedEvents,...expectedEvents]);
  await withdrawn();assert.equal(readRequests().length,baseline+1);assert.equal(registryEvents.slice(restoreEvents).filter(x=>x.socketId===physical&&x.type==='entity_registry_updated'&&x.entity===rain.snapshot.entity&&x.action==='update').length,1);assert.deepEqual(active(),[]);
  await freshLink.click();await full();await condition('Regen',restored);assert.equal(readRequests().length,baseline+2);exactWire(lastRead(),restored);assert.equal(lastRead().request.socketId,physical);assert.deepEqual(active(),exactSet);
  const final=await audit('weather-audit');assert.deepEqual(final.snapshot,restored.snapshot);assert.deepEqual(final.weather,restored.weather);assert.deepEqual(final.house,restored.house);assert.deepEqual(final.registry_events,restored.registry_events);
  // Exactly one existing four-event subscription set per deliberate fresh scope;
  // no duplicate physical subscribe or extra node query after established baseline.
  const expectedWire=['unsubscribe','subscribe','unsubscribe','subscribe'];
  for(const event of registryTypes){const seq=registryWire.slice(watchBaseline).filter(x=>x.socketId===physical&&x.event===event).map(x=>x.type);assert.deepEqual(seq,expectedWire);}
  assert.equal(requests.length,allBaseline+2);assert(requests.slice(allBaseline).every(r=>r.type==='pilotsuite_single_action/workspace'&&!r.anchor&&r.socketId===physical));assert.equal(auths.filter(id=>id===physical).length,1);await sameHost();noOther();
  for(const [name,file] of [['workspace.js','pilotsuite/pilotsuite/web/workspace.js'],['zone-v27.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']])assert.equal(served[name],hash(fs.readFileSync(path.join(root,file))));
  console.log('PASS genuine current House weather and presence single shared watch',version,width,'stock inert sunny→rainy, actual source marker revoke/restore same State and registry ID, exact weather condition/time and presence withdrawn, two deliberate reads and one four-event set each, no services/provider');await context.close();
 }finally{
  await browser?.close();for(const f of [core,app]){try{f.child.stdin.end();}catch{}let timer;const exited=await Promise.race([f.exit,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})]);clearTimeout(timer);f.out.close();if(!exited){f.child.kill();throw Error('Disposable fixture failed to stop');}assert.deepEqual(exited,{code:0,signal:null});}fs.rmSync(tmp,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
