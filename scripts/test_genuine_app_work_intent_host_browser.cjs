'use strict';
// Actual stock HA config-entry and owning App PKCE host. Only test Supervisor
// metadata/ingress transport is simulated. Genuine explicit dry work intention.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-work-intent-stock-'));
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
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-sidebar','--native-app-host','--native-work-intent-app'],PREFIX);
 const app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,appURL=new URL(ap.workspace),ingress=appURL.pathname,scope=data.app_work_intent;
  assert.equal(data.version,version);assert(scope);assert(scope.anchor&&scope.scene&&scope.leaf&&/^[a-f0-9]{64}$/.test(scope.revision));
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  for(const name of ['native.py','scene_scope.py','house_weather_observation.py','zone.js'])assert.equal(scope.source_hashes[name],hash(fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action',name))));
  const ask=(operation,predicate)=>{const reply=core.wait(predicate,10000);core.child.stdin.write(JSON.stringify({operation})+'\n');return reply;};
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
      if(holdMatch&&request.type==='pilotsuite_single_action/workspace'&&request.anchor===scope.anchor&&request.intent==='work'){
       assert(r.success===true&&r.result?.intent_preview?.status==='matched'&&!heldRelease);holdMatch=false;held=true;heldRelease=()=>socket.send(JSON.stringify(Array.isArray(decoded)?[r]:r));continue;
      }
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
  const zone=panel.getByRole('button',{name:/^native presence 11(?:\s|$)/i}).first();await zone.click();await panel.getByRole('heading',{name:'native presence 11',exact:true}).waitFor();await sameHost();
  const contextArea=panel.locator('.ps-atmosphere-preview'),work=contextArea.getByRole('button',{name:'Arbeit selbst wählen',exact:true});
  const card=panel.locator('section.ps-device-frame').filter({has:view.getByRole('heading',{name:'Fixture Work Intent Scene',exact:true})});
  const summary=card.getByText('Aktueller Soll-Ist-Abgleich',{exact:true}),difference=summary.locator('..');
  const row=card.getByText('Fixture Work Intent Light: Aus → Ein · Weicht vom Ziel ab',{exact:true});
  const intents=()=>requests.filter(r=>r.type==='pilotsuite_single_action/workspace'&&r.intent==='work'),compares=()=>requests.filter(r=>r.type==='pilotsuite_single_action/scene_difference'&&r.entity===scope.scene);
  const noOther=()=>{assert.equal(requests.filter(r=>r.intent&&r.intent!=='work'||r.atmosphere).length,0);assert.deepEqual(writes,[]);assert.deepEqual(forbidden,[]);};
  const audit=async op=>{const a=await ask(op,r=>r.work_intent_audit===op);assert.deepEqual(a.snapshot,scope.snapshot);assert.deepEqual(a.services,[]);return a;};
  const initial=await audit('work-intent-audit');assert(initial.marked&&initial.revision===scope.revision);assert.deepEqual(initial.registry_events,[]);
  await work.waitFor();assert.equal(intents().length,0);assert.equal(compares().length,0);assert.equal(await row.count(),0);
  const exactOffer=entry=>{assert(entry?.success);const offer=entry.result.intent_preview;assert.deepEqual(Object.keys(entry.result),['intent_preview']);assert.deepEqual(offer,{basis:'explicit_selected_zone_intent',intent:'work',status:'matched',name:'Fixture Work Intent Scene',preview:{type:'pilotsuite_single_action/scene_difference',anchor:scope.anchor,entity:scope.scene,revision:scope.revision}});};
  const baseSuccess=async(expected,expectedIntents=expected)=>{
   await row.waitFor();await contextArea.getByText('Arbeit ausdrücklich gewählt. Fixture Work Intent Scene · Nur Soll-Ist-Abgleich geöffnet. Es wird nichts gestartet.',{exact:true}).waitFor();
   assert.equal(intents().length,expectedIntents);assert.equal(compares().length,expected);
   const offer=intents().at(-1),comp=compares().at(-1);assert.deepEqual(offer.keys,['anchor','id','include_intent_preview','type']);assert.deepEqual(comp.keys,['anchor','entity','id','revision','type']);
   exactOffer(results.find(x=>x.request===offer));assert.equal(comp.anchor,scope.anchor);assert.equal(comp.revision,scope.revision);assert.equal(comp.socketId,offer.socketId);
   const compared=results.find(x=>x.request===comp);assert(compared?.success);assert.equal(compared.result.entity,scope.scene);assert.equal(compared.result.revision,scope.revision);
   assert.deepEqual(compared.result.rows.map(x=>({entity:x.entity,current:x.current.state,target:x.target.state,status:x.status})),[{entity:scope.leaf,current:'off',target:'on',status:'changed'}]);
   assert(await summary.evaluate(el=>el.getRootNode().activeElement===el));assert.equal(await card.locator('[data-ps-scene-draft]').count(),0);assert.equal(await card.getByRole('button',{name:'Wer steuert dieses Ziel noch?',exact:true}).count(),0);noOther();await sameHost();return offer.socketId;
  };
  await work.click();const socket=await baseSuccess(1);assert.equal(auths.filter(id=>id===socket).length,1);assert.deepEqual(await audit('work-intent-audit'),initial);
  console.log('PASS genuine work intention exact dry preview before registry withdrawal',version,width,'one deliberate work match + one exact existing scene comparison; same actor/socket, no service');
  await summary.click();await row.waitFor({state:'detached'});await difference.evaluate(el=>{if(el.open)throw Error('comparison not closed by user');});assert.equal(await row.count(),0);
  holdMatch=true;await work.click();for(let i=0;!heldRelease&&i<100;i++)await page.waitForTimeout(50);assert(heldRelease,'actual matched server reply not observed');
  assert.equal(intents().length,2);assert.equal(compares().length,1);const held=intents().at(-1);assert.equal(held.socketId,socket);exactOffer(results.find(x=>x.request===held));
  const eventBefore=registryEvents.length,revoked=await audit('work-intent-revoke');assert.equal(revoked.marked,false);assert.notEqual(revoked.revision,scope.revision);
  assert.deepEqual(revoked.registry_events,[{type:'entity_registry_updated',id:scope.scene,action:'update'}]);
  const delivered=()=>registryEvents.slice(eventBefore).some(x=>x.socketId===socket&&x.type==='entity_registry_updated'&&x.entity===scope.scene&&x.action==='update');
  for(let i=0;!delivered()&&i<100;i++)await page.waitForTimeout(50);assert(delivered(),'real registry event not observed on existing socket');
  const beforeRelease={compares:compares().length,disabled:await work.isDisabled(),diffOpen:await difference.evaluate(el=>el.open)};
  heldRelease();heldRelease=null;await page.waitForTimeout(500);
  const afterRelease={compares:compares().length,disabled:await work.isDisabled(),diffOpen:await difference.evaluate(el=>el.open),oldRows:await row.count(),text:await contextArea.innerText()};
  const checked=await audit('work-intent-audit');assert.equal(checked.marked,false);assert.deepEqual(checked.registry_events,revoked.registry_events);noOther();await sameHost();
  console.log('actual held work marker withdrawal',version,width,JSON.stringify({beforeRelease,afterRelease,delivered:true,extraComparison:compares().length-1,compareResults:results.filter(x=>x.request.type==='pilotsuite_single_action/scene_difference'&&x.request.entity===scope.scene).map(x=>({success:x.success,error:x.error}))}));
  assert.equal(afterRelease.compares,1,'held pre-revoke match must not create another comparison');assert(afterRelease.disabled);assert(!afterRelease.diffOpen);assert.equal(afterRelease.oldRows,0);
  const restored=await audit('work-intent-restore');assert(restored.marked&&restored.revision===scope.revision);assert.deepEqual(restored.registry_events,[...revoked.registry_events,{type:'entity_registry_updated',id:scope.scene,action:'update'}]);
  await page.waitForTimeout(300);assert.equal(compares().length,1);assert(await work.isDisabled());assert.equal(await row.count(),0);
  await panel.getByRole('button',{name:'Alle Zonen',exact:true}).click();await zone.waitFor();await zone.click();await panel.getByRole('heading',{name:'native presence 11',exact:true}).waitFor();await work.waitFor();assert(!await work.isDisabled());
  await work.click();assert.equal(await baseSuccess(2,3),socket); // one held attempt is in addition to the two successful comparisons
  assert.equal(intents().length,3);assert.equal(compares().length,2);assert.equal(auths.filter(id=>id===socket).length,1);
  const final=await audit('work-intent-audit');assert.deepEqual(final.registry_events,restored.registry_events);assert(final.marked&&final.revision===scope.revision);await sameHost();
  for(const [name,file] of [['workspace.js','pilotsuite/pilotsuite/web/workspace.js'],['zone-v27.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']])assert.equal(served[name],hash(fs.readFileSync(path.join(root,file))));
  console.log('PASS genuine work intention held marker revoke and explicit recovery',version,width,'actual same-socket registry event, no stale dry read, restore alone inert; fresh ordinary read restores deliberate preview, no services');await context.close();
 }finally{
  await browser?.close();for(const f of [core,app]){try{f.child.stdin.end();}catch{}let timer;const exited=await Promise.race([f.exit,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})]);clearTimeout(timer);f.out.close();if(!exited){f.child.kill();throw Error('Disposable fixture failed to stop');}assert.deepEqual(exited,{code:0,signal:null});}fs.rmSync(tmp,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
