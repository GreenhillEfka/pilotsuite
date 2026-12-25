'use strict';
// Actual stock HA config-entry and owning App PKCE host. Only test Supervisor
// metadata/ingress transport is simulated. The production motion gate stays OFF.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-app-manual-route-stock-'));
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
 const version=process.env.PILOTSUITE_EXPECTED_CORE||process.env.PS_CORE_VERSION||'2026.12.3',width=Number(process.env.PROBE_WIDTH||1280);assert([320,1280].includes(width));
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-sidebar','--native-app-host','--native-manual-route-app'],PREFIX);
 const app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,appURL=new URL(ap.workspace),ingress=appURL.pathname,scope=data.app_manual_route;
  assert.equal(data.version,version);assert(scope);assert.equal(scope.gate,false);assert.equal(scope.pair.length,2);assert.equal(scope.sensors.length,2);assert(scope.scene&&scope.rule&&scope.leaf);
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  for(const name of ['native.py','native_finite_learning.py','native_motion_proposal_source.py','brain_motion_routes_view.js','zone.js'])assert.equal(scope.source_hashes[name],hash(fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action',name))));
  const ask=(operation,predicate)=>{const reply=core.wait(predicate,10000);core.child.stdin.write(JSON.stringify({operation})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320,reducedMotion:width===320?'reduce':'no-preference'}),page=await context.newPage();page.setDefaultTimeout(25000);
  const requests=[],results=[],writes=[],mock=[],auths=[],served={};let popupCount=0,nextSocket=0;
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),scoped=new Map(),socketId=++nextSocket;
   socket.onMessage(raw=>{
    const r=typeof raw==='string'?JSON.parse(raw):null;let result;if(r?.type==='auth')auths.push(socketId);
    if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
    else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
    else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
    if(r?.type?.startsWith('pilotsuite_single_action/')||r?.type==='history/history_during_period'){
     const request={socketId,type:r.type,anchor:r.anchor,entity:r.entity,revision:r.revision,operation:r.operation,peer:r.peer};requests.push(request);scoped.set(r.id,request);
    }
    if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
       /^pilotsuite_single_action\/(?:confirm|preview|parameter|temperature|zone_media_command|vacuum|scene_(?!difference$)|automation_yaml|end_preview|confirm_grants|zone_label_membership)/.test(r?.type??''))writes.push(r.type);
    server.send(raw);
   });
   server.onMessage(raw=>{
    const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
    for(const r of Array.isArray(decoded)?decoded:[decoded]){
     if(r?.type==='result'&&scoped.has(r.id)){results.push({request:scoped.get(r.id),success:r.success,error:r.error?.code??null,result:r.result});scoped.delete(r.id);}
    }
    socket.send(raw);
   });
  });
  await context.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
   if(u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers),body=Buffer.from(await f.arrayBuffer());delete headers['content-encoding'];delete headers['content-length'];const name=['workspace.js','zone-v27.js','brain-motion-routes-v1.js'].find(name=>u.pathname.endsWith('/'+name));if(name&&f.ok)served[name]=hash(body);return r.fulfill({status:f.status,headers,body});}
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
  console.log('actual App contract',JSON.stringify(contract),'core',version,'width',width,'gate',scope.gate);
  assert.deepEqual(contract,{mode:'native',nativeEntry:true,legacy:false,admin:true,connected:true});
  assert.equal(await panel.evaluate(el=>{el.ownerDocument.defaultView.fixtureRoute={panel:el,document:el.ownerDocument,connection:el.ha.connection,actor:el.ha.user.id};return el.ha.user.id;}),actor);
  const sameHost=async()=>{assert.deepEqual(await panel.evaluate(el=>{const prior=el.ownerDocument.defaultView.fixtureRoute;return {panel:prior?.panel===el,document:prior?.document===el.ownerDocument,socket:prior?.connection===el.ha.connection,actor:prior?.actor===el.ha.user.id,connected:el.ha.connection.connected===true};}),{panel:true,document:true,socket:true,actor:true,connected:true});assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id),actor);assert.equal(context.pages().length,1);assert.equal(popupCount,0);};
  const brainLink=view.getByRole('link',{name:'3D-Brain',exact:true});if(!await brainLink.isVisible())await view.getByRole('button',{name:'Menü öffnen',exact:true}).click();await brainLink.click();
  await panel.getByRole('heading',{name:'Karte aller Habituszonen'}).waitFor();await sameHost();
  const routeReads=()=>requests.filter(r=>r.type==='pilotsuite_single_action/brain_motion_routes'),dryReads=()=>requests.filter(r=>r.type==='pilotsuite_single_action/scene_difference'),finiteReads=()=>requests.filter(r=>r.type==='pilotsuite_single_action/finite_learning');
  assert.equal(routeReads().length,0);assert.equal(dryReads().length,0);assert.equal(finiteReads().length,0);
  const observed=await ask('observe-manual',r=>r.manual_observed===true);assert.equal(observed.recorded_inputs,2);
  const history=panel.getByText('Historische Bewegungswege',{exact:true});const details=history.locator('..');if(!await details.evaluate(el=>el.open))await history.click();
  await panel.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();const routeZone=panel.getByRole('combobox',{name:'Habituszone',exact:true});await routeZone.waitFor();await routeZone.selectOption(scope.pair[0]);
  const routeReply=()=>results.filter(r=>r.request.type==='pilotsuite_single_action/brain_motion_routes').at(-1);
  const assertOrdinary=()=>{const answer=routeReply();assert(answer?.success);const r=answer.result;assert.equal(r.schema,'pilotsuite-motion-routes/1');assert.equal(r.assigned_inputs,2);assert.equal(r.recorded_inputs,2);assert.equal(r.window_end-r.window_start,21600);assert.equal(r.max_gap_seconds,45);
   assert.deepEqual(r.zones,[{a:scope.pair[0],b:scope.pair[1],confirmed:false,a_to_b:1,b_to_a:1}]);assert.deepEqual(r.sensor_sequences,[{from:scope.sensors[0],to:scope.sensors[1],count:1},{from:scope.sensors[1],to:scope.sensors[0],count:1}]);
   assert.deepEqual(r.proposal_review,{schema:'pilotsuite-motion-proposals/1',status:'coverage_unverified',proposals:[]});assert(!Object.hasOwn(r,'finite_route_learning'));return answer.request.socketId;};
  const owningSocket=assertOrdinary();assert.equal(routeReads().length,1);assert.equal(await panel.getByLabel('Zweite Habituszone für den Lernabgleich').count(),0);assert.equal(await panel.getByText('Kein Vorschlag: vollständige zeitliche Abdeckung ist nicht nachgewiesen.',{exact:true}).count(),1);
  const name=anchor=>routeZone.locator(`option[value="${anchor}"]`).textContent(),sourceName=await name(scope.pair[0]),targetName=await name(scope.pair[1]);
  const review=panel.locator('[data-ps-handover-review]'),reviewButton=panel.getByRole('button',{name:`Übergabe ${sourceName} nach ${targetName} prüfen`,exact:true}),target=review.getByRole('button',{name:'Zielzone · Automationen und Szenen prüfen',exact:true});
  await reviewButton.click();await review.getByRole('heading',{name:`Manueller Prüfplan · ${sourceName} → ${targetName}`,exact:true}).waitFor();assert.match(await review.textContent(),/1 historische Sensorfolgen.*Kein Nachweis von Abgang, Ankunft oder Personenweg.*Keine qualifizierte automatische Übergabe/);assert.equal(routeReads().length,1);assert.equal(dryReads().length,0);
  await target.click();await panel.getByRole('heading',{name:'Zonenübergabe · manueller Automationsentwurf',exact:true}).waitFor();const choose=panel.getByRole('button',{name:'Als Übergabeziel prüfen: Route manual arrival fixture',exact:true});await choose.waitFor();assert.equal(dryReads().length,0);
  await choose.click();const draft=panel.getByRole('region',{name:'Übergabe-Automationsentwurf',exact:true});await draft.waitFor();await draft.getByRole('heading',{name:'Vorhandene Regeln zuerst prüfen',exact:true}).waitFor();const existing=draft.getByRole('button',{name:'Route manual existing fixture',exact:true});await existing.waitFor();assert.match(await draft.textContent(),/Keine neue Automation vorgeschlagen/);assert.equal(await draft.locator('textarea').count(),0);
  const [compare]=dryReads();assert.equal(dryReads().length,1);assert.equal(compare.anchor,scope.pair[1]);assert.equal(compare.entity,scope.scene);assert.match(compare.revision,/^[a-f0-9]{64}$/);assert.equal(compare.socketId,owningSocket);
  const compared=results.find(r=>r.request===compare);assert(compared?.success);assert.equal(compared.result.entity,scope.scene);assert.equal(compared.result.revision,compare.revision);assert.deepEqual(compared.result.rows.map(row=>({entity:row.entity,current:row.current.state,target:row.target.state,status:row.status})),[{entity:scope.leaf,current:'off',target:'on',status:'changed'}]);
  // Let ordinary selected-view setup reads settle before attributing any
  // transport to the actual existing-rule focus action.
  const quiet=async()=>{let prior=-1,stable=0;for(let i=0;i<60;i++){await page.waitForTimeout(100);const count=requests.length;if(count===prior)stable++;else stable=0;prior=count;if(stable>=8)return count;}throw Error('ordinary selected-view reads did not settle');};
  const beforeFocus=await quiet();await existing.click();assert(await panel.evaluate(el=>el.shadowRoot.activeElement?.textContent.includes('Route manual existing fixture')));assert.deepEqual(requests.slice(beforeFocus),[]);await sameHost();
  assert.deepEqual(writes,[]);assert.equal(finiteReads().length,0);assert.equal(routeReads().length,1);
  const originalAudit=await ask('manual-audit',r=>r.manual_audit===true);assert.deepEqual(originalAudit,{manual_audit:true,gate:false,profiles:0,registry_updates:[],service_calls:0});
  await panel.getByRole('button',{name:'Zurück zur Wegkarte',exact:true}).click();await routeZone.waitFor();assert.equal(await routeZone.inputValue(),scope.pair[0]);assert.equal(routeReads().length,2);assert.equal(assertOrdinary(),owningSocket);assert.equal(await review.count(),0);assert.equal(await draft.count(),0);assert.equal(dryReads().length,1);await sameHost();
  assert.equal(auths.filter(id=>id===owningSocket).length,1);assert(routeReads().every(r=>r.socketId===owningSocket));assert.deepEqual(writes,[]);assert.equal(finiteReads().length,0);
  for(const [name,file] of [['workspace.js','pilotsuite/pilotsuite/web/workspace.js'],['zone-v27.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'],['brain-motion-routes-v1.js','pilotsuite/pilotsuite/web/app-panel/brain-motion-routes-v1.js']])assert.equal(served[name],hash(fs.readFileSync(path.join(root,file))));
  assert.deepEqual(await ask('manual-audit',r=>r.manual_audit===true),originalAudit);
  console.log('PASS genuine gate-OFF ordinary App manual route',version,width,'actual Recorder both directions each1, coverage_unverified/no finite proposals or enrollment; explicit target native scene one dry read, existing rule focus, correct return selection/one fresh read, same panel/document/actor/socket, zero writes or services',JSON.stringify({...scope.source_hashes,...served}));
  await context.close();
 }finally{
  await browser?.close();for(const f of [core,app]){try{f.child.stdin.end();}catch{}let timer;const exited=await Promise.race([f.exit,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})]);clearTimeout(timer);f.out.close();if(!exited){f.child.kill();throw Error('Disposable fixture failed to stop');}assert.deepEqual(exited,{code:0,signal:null});}fs.rmSync(tmp,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
