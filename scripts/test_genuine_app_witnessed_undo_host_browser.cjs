'use strict';
// Actual stock HA config-entry and owning App PKCE host. Only test Supervisor
// metadata/ingress transport is simulated. Genuine explicit witnessed direct Undo in an isolated stock Core.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-witnessed-undo-stock-'));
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
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-sidebar','--native-app-host','--native-witnessed-undo-app'],PREFIX);
 const app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,appURL=new URL(ap.workspace),ingress=appURL.pathname,scope=data.app_undo;
  assert.equal(data.version,version);assert(scope);assert(scope.anchor&&scope.entities.length===6&&new Set(scope.entities).size===6);
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  for(const name of ['native.py','executor.py','native_scene_live_test.py','zone.js','zone_activity_panel.js'])assert.equal(scope.source_hashes[name],hash(fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action',name))));
  const gate=fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action/native_direct_undo_timeline.py'));assert.equal(hash(gate),scope.canonical_gate_hash);const gateText=gate.toString();assert.equal(gateText.split('DIRECT_WITNESSED_UNDO_READY=False').length,2);assert.equal(hash(Buffer.from(gateText.replace('DIRECT_WITNESSED_UNDO_READY=False','DIRECT_WITNESSED_UNDO_READY=True'))),scope.staged_gate_hash);assert.equal(scope.source_hashes['native_direct_undo_timeline.py'],scope.staged_gate_hash);
  const ask=(operation,entity)=>{const reply=core.wait(r=>r.undo_audit===operation,10000);core.child.stdin.write(JSON.stringify({operation,...(entity?{entity}:{})})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320,reducedMotion:width===320?'reduce':'no-preference'}),page=await context.newPage();page.setDefaultTimeout(25000);
  const requests=[],results=[],writes=[],mock=[],auths=[],served={};let popupCount=0,nextSocket=0,holdMatch=false,heldRelease=null;const registryEvents=[],forbidden=[];
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),scoped=new Map(),eventTypes=new Map(),socketId=++nextSocket;
   socket.onMessage(raw=>{
    const r=typeof raw==='string'?JSON.parse(raw):null;let result;if(r?.type==='auth')auths.push(socketId);if(r?.type==='subscribe_events')eventTypes.set(r.id,r.event_type);
    if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
    else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
    else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
    if(r?.type?.startsWith('pilotsuite_single_action/')||r?.type==='history/history_during_period'){
     const request={socketId,type:r.type,anchor:r.anchor,entity:r.entity,revision:r.revision,operation:r.operation,action:r.action,reported:r.reported,proof:r.proof,selected:r.selected,receipt:r.receipt,confirmed:r.confirmed,keys:Object.keys(r).sort()};requests.push(request);scoped.set(r.id,request);
    }
    if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
       /^pilotsuite_single_action\/(?:confirm|preview|parameter|temperature|zone_media_command|vacuum|scene_(?!difference$)|automation_yaml|end_preview|confirm_grants|zone_label_membership|zone_witnessed_undo_confirm|zone_undo_range_)/.test(r?.type??''))writes.push(r.type);
    if(/(?:styx|hermes|provider|model|conversation|llm|chat)/i.test(r?.type??'')||/undo[-_]latest/i.test(r?.type??'')||/undo[-_]latest/i.test(r?.action??'')){forbidden.push(r.type);return;}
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
   if(u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers),body=Buffer.from(await f.arrayBuffer());delete headers['content-encoding'];delete headers['content-length'];const name=['workspace.js','zone-v27.js','zone-activity-v2.js'].find(name=>u.pathname.endsWith('/'+name));if(name&&f.ok)served[name]=hash(body);return r.fulfill({status:f.status,headers,body});}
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
  const zone=panel.getByRole('button',{name:/^native presence 11(?:\s|$)/i}).first();await zone.click();await panel.getByRole('heading',{name:'native presence 11',exact:true}).waitFor();await sameHost();
  const activity=panel.locator('.ps-zone-activity'),witnessed=activity.locator('section').filter({has:view.getByRole('heading',{name:'Nachgewiesene Rückgängig-Aktionen (bis zu fünf)',exact:true})});
  const listRequests=()=>requests.filter(r=>r.type==='pilotsuite_single_action/zone_witnessed_undo');
  const restoreRequests=()=>requests.filter(r=>r.type==='pilotsuite_single_action/zone_witnessed_undo_confirm');
  const forwards=()=>requests.filter(r=>r.type==='pilotsuite_single_action/preview');
  const confirmations=()=>requests.filter(r=>r.type==='pilotsuite_single_action/confirm');
  const result=r=>results.find(x=>x.request===r);
  const serviceTarget=v=>Array.isArray(v)&&v.length===1?v[0]:v;
  const audit=async(op='undo-audit',entity)=>{const a=await ask(op,entity);assert.deepEqual(a.registry_events,[]);return a;};
  const initial=await audit();assert.deepEqual(initial.snapshot,scope.before);assert.deepEqual(initial.services,[]);
  const allGrants=Object.fromEntries(scope.entities.map(e=>[e,['turn_off','turn_on']]));
  assert.deepEqual(initial.grants,scope.grants_before);assert(Number.isInteger(initial.grants.epoch)&&initial.grants.epoch>0);assert.deepEqual(initial.grants.grants,allGrants);
  for(const [i,e] of scope.entities.entries()){
    const s=initial.snapshot[e];assert.equal(s.state,'off');assert.match(s.id,/^[a-f0-9]{32}$/);assert.equal(s.unique_id,'fixture_undo_light_'+String(i+1).padStart(2,'0'));assert.equal(s.device,null);assert.match(s.revision,/^[a-f0-9]{64}$/);assert(s.area&&s.labels.includes('pilotsuite_control'));
  }
  const cap=()=>results.filter(x=>x.request.type==='pilotsuite_single_action/zone_activity'&&x.request.anchor===scope.anchor&&x.success).at(-1)?.result;
  await witnessed.getByRole('button',{name:'Rückgängig-Verfügbarkeit prüfen',exact:true}).waitFor();
  await witnessed.getByText('Keine aktuell nachgewiesene rückgängig machbare Aktion.',{exact:true}).waitFor();
  assert.equal(cap().witnessed_undo_available,true);assert.equal(cap().witnessed_undo_mode,'direct_only');assert.equal(Object.hasOwn(cap(),'undo_range_preview'),false);
  assert.equal(await witnessed.getByRole('checkbox').count(),0);
  const observedContexts=new Map();let physical;
  for(const [i,entity] of scope.entities.entries()){
    const name='Fixture Undo Light '+String(i+1).padStart(2,'0');
    const card=view.locator('ps-zone-action').filter({has:view.getByRole('heading',{name,exact:true})}).last();
    const on=card.getByRole('button',{name:'Einschalten',exact:true});await on.waitFor();
    assert.equal(forwards().length,i);assert.equal(confirmations().length,i);
    await on.click();await card.locator('button[data-device-command="turn_off"][data-primary="true"]').waitFor();
    const pre=forwards().at(-1),confirm=confirmations().at(-1),proved=result(pre),receipt=result(confirm);
    assert.equal(forwards().length,i+1);assert.equal(confirmations().length,i+1);assert(proved?.success&&receipt?.success);
    assert.equal(pre.anchor,scope.anchor);assert.equal(pre.entity,entity);assert.equal(pre.action,'turn_on');assert.equal(pre.revision,scope.before[entity].revision);assert.equal(pre.reported,scope.before[entity].updated);assert.equal(confirm.proof,proved.result.proof);
    assert.equal(receipt.result.status,'submitted');assert.match(receipt.result.undo_candidate,/^[A-Za-z0-9_-]{32}$/);
    physical??=pre.socketId;assert.equal(pre.socketId,physical);assert.equal(confirm.socketId,physical);
    observedContexts.set(entity,receipt.result.context);
    const a=await audit();assert.deepEqual(a.grants,initial.grants);assert.equal(a.services.length,i+1);const call=a.services.at(-1);
    assert.equal(call.domain,'light');assert.equal(call.service,'turn_on');assert.equal(serviceTarget(call.entity),entity);assert.equal(call.context,receipt.result.context);
    assert.equal(a.snapshot[entity].state,'on');assert.equal(a.snapshot[entity].context,receipt.result.context);
    for(const [j,key] of scope.entities.entries())assert.equal(a.snapshot[key].state,j<=i?'on':'off');await sameHost();
  }
  assert.equal(auths.filter(id=>id===physical).length,1);const other=await audit('undo-other-socket');assert.equal(other.other_empty,true);assert.equal(other.services.length,6);
  // Refresh existing real Recorder activity before inspecting new witnessed rows.
  const beforeRefresh=listRequests().length;await panel.getByRole('button',{name:'Zonenverlauf aktualisieren',exact:true}).click();
  const boxes=witnessed.getByRole('checkbox');await boxes.last().waitFor();assert.equal(await boxes.count(),5);
  const observed=listRequests().at(-1),observedResult=result(observed);assert.equal(listRequests().length,beforeRefresh+1);assert.equal(observed.socketId,physical);assert.equal(observed.selected,undefined);
  assert(observedResult.success&&observedResult.result.status==='observed'&&observedResult.result.batch_execution_available===false&&observedResult.result.partial===false);
  const expected=scope.entities.slice(1).reverse(),rows=observedResult.result.actions;assert.deepEqual(rows.map(x=>x.entity),expected);
  assert(rows.every(x=>x.from==='on'&&x.to==='off'&&/^[A-Za-z0-9_-]{32}$/.test(x.id)));assert.equal(new Set(rows.map(x=>x.id)).size,5);
  assert(![...observedContexts.values()].some(ctx=>JSON.stringify(observedResult.result).includes(ctx)));
  const labels=await boxes.evaluateAll(els=>els.map(el=>el.parentElement.textContent));assert.deepEqual(labels.map((label,i)=>label.includes(expected[i])),Array(5).fill(true));
  const recorder=cap();assert(recorder&&Array.isArray(recorder.actions));assert.deepEqual(recorder.actions.map(r=>({label:r.label,reversible:r.reversible})),expected.map(entity=>({label:entity+' · Aus → Ein',reversible:false})));assert.equal(await activity.locator('.ps-zone-activity-log').getByRole('checkbox').count(),0);assert.equal(await activity.locator('.ps-zone-activity-log').getByRole('button',{name:/Rückgängig/}).count(),0);
  const check=witnessed.getByRole('button',{name:'Auswahl als Vorschau prüfen',exact:true}),single=witnessed.getByRole('button',{name:'Einzeln rückgängig machen',exact:true});
  await boxes.first().check();await boxes.last().check();await check.click();
  await witnessed.getByText('Nur Vorschau; mehrere Aktionen werden nicht gemeinsam ausgeführt.',{exact:true}).waitFor();
  assert.equal(await single.count(),0);const multi=listRequests().at(-1),multiReply=result(multi);assert.deepEqual(multi.selected,[rows[0].id,rows[4].id]);assert(multiReply.success&&multiReply.result.status==='preview_only'&&multiReply.result.batch_execution_available===false);assert.equal(multiReply.result.actions.length,2);
  assert.deepEqual(new Set(multiReply.result.actions.map(x=>x.entity)),new Set([expected[0],expected[4]]));assert.equal(restoreRequests().length,0);assert.equal(confirmations().length,6);
  assert(!requests.some(r=>/undo[-_]latest|zone_undo_range_|scene_/.test(r.type)||/undo[-_]latest/.test(r.action??'')));
  const beforeSingle=await audit();assert.deepEqual(beforeSingle.grants,initial.grants);assert.deepEqual(beforeSingle.services,other.services);assert.deepEqual(beforeSingle.snapshot,other.snapshot);
  for(const key of scope.entities){assert.equal(beforeSingle.snapshot[key].state,'on');assert.equal(beforeSingle.snapshot[key].context,observedContexts.get(key));}
  await boxes.first().uncheck();await check.click();await single.waitFor();assert.deepEqual(listRequests().at(-1).selected,[rows[4].id]);
  await single.click();await witnessed.getByText('Zurückgesetzt und durch aktuellen Zustand bestätigt.',{exact:true}).waitFor();
  assert.equal(restoreRequests().length,1);const restored=restoreRequests()[0];assert.equal(restored.socketId,physical);assert.equal(restored.receipt,rows[4].id);assert.equal(restored.confirmed,true);assert.equal(result(restored).result.status,'restored');
  const after=await audit();assert.equal(after.services.length,7);assert.equal(after.services[6].domain,'light');assert.equal(after.services[6].service,'turn_off');assert.equal(serviceTarget(after.services[6].entity),expected[4]);assert.equal(after.snapshot[expected[4]].state,'off');assert.equal(after.snapshot[expected[4]].context,after.services[6].context);
  assert.deepEqual(after.grants,initial.grants);
  for(const key of scope.entities.filter(e=>e!==expected[4]))assert.deepEqual(after.snapshot[key],beforeSingle.snapshot[key]);
  const {state:oldState,context:oldContext,updated:oldUpdated,...oldIdentity}=beforeSingle.snapshot[expected[4]];
  const {state:newState,context:newContext,updated:newUpdated,...newIdentity}=after.snapshot[expected[4]];
  assert.equal(oldState,'on');assert.equal(newState,'off');assert.notEqual(newContext,oldContext);assert.notEqual(newUpdated,oldUpdated);assert.deepEqual(newIdentity,oldIdentity);
  await witnessed.getByRole('button',{name:'Rückgängig-Verfügbarkeit prüfen',exact:true}).click();await boxes.first().waitFor();assert.equal(await boxes.count(),5);
  const refreshed=result(listRequests().at(-1)).result.actions;assert.equal(refreshed.length,5);assert.deepEqual(refreshed.map(x=>x.entity),[...expected.slice(0,4),scope.entities[0]]);const doomed=refreshed[0];assert.equal(doomed.entity,expected[0]);
  await boxes.first().check();await check.click();await single.waitFor();assert.deepEqual(listRequests().at(-1).selected,[doomed.id]);
  const revoked=await audit('undo-revoke',doomed.entity);assert.equal(revoked.services.length,7);assert.deepEqual(revoked.snapshot,after.snapshot);
  assert(revoked.grants.epoch>after.grants.epoch);assert.deepEqual(revoked.grants.grants,{...allGrants,[doomed.entity]:['turn_on']});
  // Normal visible confirm if retained; backend must deny. If UI has already withdrawn it, do not synthesize a click.
  if(await single.isVisible()&&!await single.isDisabled()){
    await single.click();await witnessed.getByText(/Nicht bestätigt/).waitFor();assert.equal(restoreRequests().length,2);const denied=result(restoreRequests()[1]);assert.equal(restoreRequests()[1].receipt,doomed.id);assert(denied&&!denied.success||denied?.result?.status==='unavailable');
  }else assert.equal(restoreRequests().length,1);
  const deniedAudit=await audit();assert.deepEqual(deniedAudit.services,after.services);assert.deepEqual(deniedAudit.snapshot,after.snapshot);assert.deepEqual(deniedAudit.grants,revoked.grants);
  const regranted=await audit('undo-regrant',doomed.entity);assert.equal(regranted.services.length,7);assert.deepEqual(regranted.snapshot,after.snapshot);assert(regranted.grants.epoch>revoked.grants.epoch);assert.deepEqual(regranted.grants.grants,allGrants);
  await witnessed.getByRole('button',{name:'Rückgängig-Verfügbarkeit prüfen',exact:true}).click();await witnessed.getByText('Keine aktuell nachgewiesene rückgängig machbare Aktion.',{exact:true}).waitFor();assert.equal(await boxes.count(),0);assert.equal(await single.count(),0);assert.deepEqual(result(listRequests().at(-1)).result.actions,[]);
  const final=await audit();assert.deepEqual(final.snapshot,after.snapshot);assert.deepEqual(final.services,after.services);assert.deepEqual(final.grants,regranted.grants);assert.equal(forwards().length,6);assert.equal(confirmations().length,6);
  assert.deepEqual(writes.filter(type=>!['pilotsuite_single_action/preview','pilotsuite_single_action/confirm','pilotsuite_single_action/zone_witnessed_undo_confirm'].includes(type)),[]);assert.deepEqual(forbidden,[]);assert(!requests.some(r=>/undo[-_]latest|zone_undo_range_|scene_/.test(r.type)||/undo[-_]latest/.test(r.action??'')));
  assert(requests.filter(r=>['pilotsuite_single_action/preview','pilotsuite_single_action/confirm','pilotsuite_single_action/zone_witnessed_undo','pilotsuite_single_action/zone_witnessed_undo_confirm'].includes(r.type)).every(r=>r.socketId===physical));
  await sameHost();for(const [name,file] of [['workspace.js','pilotsuite/pilotsuite/web/workspace.js'],['zone-v27.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'],['zone-activity-v2.js','pilotsuite/pilotsuite/web/app-panel/zone-activity-v2.js']])assert.equal(served[name],hash(fs.readFileSync(path.join(root,file))));
  console.log('PASS genuine staged direct Undo actual stock App',version,width,'six actual inert direct actions, exact newest five, multi preview only, one exact single inverse, revoke/regrant no revival, separate socket empty, Recorder observational');await context.close();
 }finally{
  await browser?.close();for(const f of [core,app]){try{f.child.stdin.end();}catch{}let timer;const exited=await Promise.race([f.exit,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})]);clearTimeout(timer);f.out.close();if(!exited){f.child.kill();throw Error('Disposable fixture failed to stop');}assert.deepEqual(exited,{code:0,signal:null});}fs.rmSync(tmp,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
