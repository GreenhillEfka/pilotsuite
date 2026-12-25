'use strict';
// Actual stock HA native config-entry host, staged direct Undo only in disposable Core.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-witnessed-undo-native-stock-'));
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
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-sidebar','--native-witnessed-undo-native'],PREFIX);
 try{
  const data=await core.ready,origin='http://127.0.0.1:'+data.port,scope=data.app_undo;
  assert.equal(data.version,version);assert(scope);assert(scope.anchor&&scope.entities.length===2&&new Set(scope.entities).size===2);
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  for(const name of ['native.py','executor.py','native_scene_live_test.py','zone.js','zone_activity_panel.js'])assert.equal(scope.source_hashes[name],hash(fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action',name))));
  const gate=fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action/native_direct_undo_timeline.py'));assert.equal(hash(gate),scope.canonical_gate_hash);const gateText=gate.toString();assert.equal(gateText.split('DIRECT_WITNESSED_UNDO_READY=False').length,2);assert.equal(hash(Buffer.from(gateText.replace('DIRECT_WITNESSED_UNDO_READY=False','DIRECT_WITNESSED_UNDO_READY=True'))),scope.staged_gate_hash);assert.equal(scope.source_hashes['native_direct_undo_timeline.py'],scope.staged_gate_hash);
  const ask=(operation,entity)=>{const reply=core.wait(r=>r.undo_audit===operation,10000);core.child.stdin.write(JSON.stringify({operation,...(entity?{entity}:{})})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320,reducedMotion:width===320?'reduce':'no-preference'}),page=await context.newPage();page.setDefaultTimeout(25000);
  const requests=[],results=[],writes=[],auths=[],served={};let popupCount=0,nextSocket=0;const registryEvents=[],forbidden=[];
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),scoped=new Map(),eventTypes=new Map(),socketId=++nextSocket;
   socket.onMessage(raw=>{
    const r=typeof raw==='string'?JSON.parse(raw):null;if(r?.type==='auth')auths.push(socketId);if(r?.type==='subscribe_events')eventTypes.set(r.id,r.event_type);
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

    for(const r of Array.isArray(decoded)?decoded:[decoded]){
     if(r?.type==='event'&&eventTypes.has(r.id))registryEvents.push({socketId,type:eventTypes.get(r.id),entity:r.event?.data?.entity_id,action:r.event?.data?.action});
     if(r?.type==='result'&&scoped.has(r.id)){
      const request=scoped.get(r.id);results.push({request,success:r.success,error:r.error?.code??null,result:r.result});scoped.delete(r.id);

     }

    }
    socket.send(raw);
   });
  });
  const nativeAssets=[];
  context.on('response',response=>{const url=new URL(response.url());if(url.origin!==origin||!response.ok())return;
    const name=['zone-v27.js','zone-activity-v2.js'].find(x=>url.pathname==='/pilotsuite-single-action/'+x);
    if(name)nativeAssets.push(response.body().then(bytes=>{served[name]=hash(bytes);}));
  });
  await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
    if(/(?:^|\/)(?:api\/(?:styx|hermes|chat|providers?|models|assist)|v1\/(?:chat\/completions|models))/.test(u.pathname)){forbidden.push(u.pathname);return r.abort();}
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
  await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
  const view=page,panel=view.locator('ps-zone-action').first();await panel.getByRole('button',{name:/^native presence 11(?:\s|$)/i}).first().waitFor({timeout:30000});
  if(width!==1280){await page.setViewportSize({width,height:900});await page.waitForTimeout(300);}page.on('popup',()=>popupCount++);
  const contract=await panel.evaluate(el=>({admin:el.ha.user?.is_admin,connected:el.ha.connection?.connected}));
  console.log('actual Native contract',JSON.stringify(contract),'core',version,'width',width);assert.deepEqual(contract,{admin:true,connected:true});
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
  const audit=(op='undo-audit',entity)=>ask(op,entity);
  const initial=await audit();assert.deepEqual(initial.snapshot,scope.before);assert.deepEqual(initial.services,[]);assert.deepEqual(initial.registry_events,[]);
  assert.deepEqual(initial.grants,scope.grants_before);assert(Number.isInteger(initial.grants.epoch)&&initial.grants.epoch>0);
  assert.deepEqual(initial.grants.grants,Object.fromEntries(scope.entities.map(e=>[e,['turn_off','turn_on']])));
  const [first,second]=scope.entities,events=[{type:'entity_registry_updated',id:first,action:'update'}];
  const cap=()=>results.filter(x=>x.request.type==='pilotsuite_single_action/zone_activity'&&x.request.anchor===scope.anchor&&x.success).at(-1)?.result;
  const refresh=witnessed.getByRole('button',{name:'Rückgängig-Verfügbarkeit prüfen',exact:true}),boxes=witnessed.getByRole('checkbox');
  const check=witnessed.getByRole('button',{name:'Auswahl als Vorschau prüfen',exact:true}),single=witnessed.getByRole('button',{name:'Einzeln rückgängig machen',exact:true});
  const empty=async()=>{await witnessed.getByText('Keine aktuell nachgewiesene rückgängig machbare Aktion.',{exact:true}).waitFor();assert.equal(await boxes.count(),0);assert.equal(await single.count(),0);};
  await refresh.waitFor();await empty();assert.equal(cap().witnessed_undo_available,true);assert.equal(cap().witnessed_undo_mode,'direct_only');assert.equal(Object.hasOwn(cap(),'undo_range_preview'),false);
  let physical;
  const forward=async(index,before)=>{
    const entity=scope.entities[index],name='Fixture Undo Light '+String(index+1).padStart(2,'0');
    const card=view.locator('ps-zone-action').filter({has:view.getByRole('heading',{name,exact:true})}).last();
    const on=card.getByRole('button',{name:'Einschalten',exact:true});await on.waitFor();assert.equal(forwards().length,index);assert.equal(confirmations().length,index);
    await on.click();await card.locator('button[data-device-command="turn_off"][data-primary="true"]').waitFor();
    const pre=forwards().at(-1),confirm=confirmations().at(-1),proved=result(pre),receipt=result(confirm);
    assert.equal(forwards().length,index+1);assert.equal(confirmations().length,index+1);assert(proved?.success&&receipt?.success);
    assert.equal(pre.anchor,scope.anchor);assert.equal(pre.entity,entity);assert.equal(pre.action,'turn_on');assert.equal(pre.revision,before.snapshot[entity].revision);assert.equal(pre.reported,before.snapshot[entity].updated);assert.equal(confirm.proof,proved.result.proof);
    assert.equal(receipt.result.status,'submitted');assert.match(receipt.result.undo_candidate,/^[A-Za-z0-9_-]{32}$/);
    physical??=pre.socketId;assert.equal(pre.socketId,physical);assert.equal(confirm.socketId,physical);
    const a=await audit();assert.deepEqual(a.grants,before.grants);assert.deepEqual(a.registry_events,before.registry_events);assert.equal(a.services.length,before.services.length+1);assert.deepEqual(a.services.slice(0,-1),before.services);const call=a.services.at(-1);
    assert.equal(call.domain,'light');assert.equal(call.service,'turn_on');assert.equal(serviceTarget(call.entity),entity);assert.equal(call.context,receipt.result.context);assert.equal(a.snapshot[entity].state,'on');assert.equal(a.snapshot[entity].context,call.context);
    assert.deepEqual({...a.snapshot[entity],state:before.snapshot[entity].state,context:before.snapshot[entity].context,updated:before.snapshot[entity].updated},before.snapshot[entity]);
    for(const other of scope.entities.filter(e=>e!==entity))assert.deepEqual(a.snapshot[other],before.snapshot[other]);await sameHost();return a;
  };
  const select=async entity=>{
    await panel.getByRole('button',{name:'Zonenverlauf aktualisieren',exact:true}).click();
    await boxes.first().waitFor();assert.equal(await boxes.count(),1);
    const observed=listRequests().at(-1),r=result(observed);assert.equal(observed.socketId,physical);assert.equal(observed.selected,undefined);
    assert(r.success&&r.result.status==='observed'&&r.result.batch_execution_available===false&&r.result.partial===false);
    assert.deepEqual(r.result.actions.map(row=>row.entity),[entity]);const row=r.result.actions[0];assert.equal(row.from,'on');assert.equal(row.to,'off');
    assert((await boxes.first().evaluate(el=>el.parentElement.textContent)).includes(entity));
    await boxes.first().check();await check.click();await single.waitFor();const asked=listRequests().at(-1);assert.deepEqual(asked.selected,[row.id]);assert.equal(asked.socketId,physical);
    return row;
  };
  const original=await forward(0,initial),old=await select(first);
  assert.deepEqual((await audit()).snapshot,original.snapshot);assert.equal((await audit()).services.length,1);
  const revoked=await audit('undo-registry-revoke',first);assert.deepEqual(revoked.registry_events,events);assert.deepEqual(revoked.services,original.services);assert.deepEqual(revoked.grants,original.grants);
  assert.deepEqual(revoked.snapshot[first],{...original.snapshot[first],labels:['pilotsuite_control'],revision:null});assert.deepEqual(revoked.snapshot[second],original.snapshot[second]);
  // Registry invalidation may already withdraw the UI. Never synthesize a click.
  const confirmBefore=restoreRequests().length;
  if(await single.isVisible()&&!await single.isDisabled()){
    await single.click();await witnessed.getByText(/Nicht bestätigt/).waitFor();
    const attempted=restoreRequests().at(-1);assert.equal(restoreRequests().length,confirmBefore+1);assert.equal(attempted.receipt,old.id);assert.equal(attempted.socketId,physical);const denied=result(attempted);assert(denied&&!denied.success||denied?.result?.status==='unavailable');
  }else assert.equal(restoreRequests().length,confirmBefore);
  assert.deepEqual((await audit()).services,original.services);
  const restore=await audit('undo-registry-restore',first);assert.deepEqual(restore.registry_events,[...events,...events]);assert.deepEqual(restore.snapshot,original.snapshot);assert.deepEqual(restore.grants,original.grants);assert.deepEqual(restore.services,original.services);
  // Only deliberate normal navigation/refresh; no old witness after restoration.
  await panel.getByRole('button',{name:'Alle Zonen',exact:true}).click();await zone.waitFor();await zone.click();await panel.getByRole('heading',{name:'native presence 11',exact:true}).waitFor();await refresh.waitFor();await refresh.click();await empty();assert.deepEqual(result(listRequests().at(-1)).result.actions,[]);
  assert.deepEqual((await audit()).services,original.services);await sameHost();
  const fresh=await forward(1,restore),valid=await select(second);assert.notEqual(valid.id,old.id);
  const before=await audit();assert.deepEqual(before.snapshot,fresh.snapshot);assert.deepEqual(before.services,fresh.services);
  const restoredBefore=restoreRequests().length;await single.click();await witnessed.getByText('Zurückgesetzt und durch aktuellen Zustand bestätigt.',{exact:true}).waitFor();
  assert.equal(restoreRequests().length,restoredBefore+1);const operation=restoreRequests().at(-1);assert.equal(operation.receipt,valid.id);assert.equal(operation.socketId,physical);assert.equal(operation.confirmed,true);assert.equal(result(operation).result.status,'restored');
  const final=await audit();assert.deepEqual(final.registry_events,restore.registry_events);assert.deepEqual(final.grants,restore.grants);assert.equal(final.services.length,3);assert.deepEqual(final.services.slice(0,2),fresh.services);const inverse=final.services[2];assert.equal(inverse.domain,'light');assert.equal(inverse.service,'turn_off');assert.equal(serviceTarget(inverse.entity),second);assert.equal(final.snapshot[second].state,'off');assert.equal(final.snapshot[second].context,inverse.context);assert.notEqual(final.snapshot[second].context,fresh.snapshot[second].context);assert.notEqual(final.snapshot[second].updated,fresh.snapshot[second].updated);
  assert.deepEqual({...final.snapshot[second],state:fresh.snapshot[second].state,context:fresh.snapshot[second].context,updated:fresh.snapshot[second].updated},fresh.snapshot[second]);assert.deepEqual(final.snapshot[first],fresh.snapshot[first]);
  assert.deepEqual(forbidden,[]);assert.deepEqual(writes.filter(type=>!['pilotsuite_single_action/preview','pilotsuite_single_action/confirm','pilotsuite_single_action/zone_witnessed_undo_confirm'].includes(type)),[]);
  assert(requests.filter(r=>['pilotsuite_single_action/preview','pilotsuite_single_action/confirm','pilotsuite_single_action/zone_witnessed_undo','pilotsuite_single_action/zone_witnessed_undo_confirm'].includes(r.type)).every(r=>r.socketId===physical));assert.equal(auths.filter(id=>id===physical).length,1);await sameHost();
  await Promise.all(nativeAssets);assert.equal(served['zone-v27.js'],scope.source_hashes['zone.js']);assert.equal(served['zone-activity-v2.js'],scope.source_hashes['zone_activity_panel.js']);
  console.log('PASS genuine staged Native direct Undo',version,width,'two actual stock inert forwards, registry revoke/restore while selected no stale inverse or revival, fresh one exact inverse, only three audited services');await context.close();
 }finally{
  await browser?.close();for(const f of [core]){try{f.child.stdin.end();}catch{}let timer;const exited=await Promise.race([f.exit,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})]);clearTimeout(timer);f.out.close();if(!exited){f.child.kill();throw Error('Disposable fixture failed to stop');}assert.deepEqual(exited,{code:0,signal:null});}fs.rmSync(tmp,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
