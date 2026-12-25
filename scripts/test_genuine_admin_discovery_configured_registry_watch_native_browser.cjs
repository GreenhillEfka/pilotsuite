'use strict';
// Opt-in both-gates staged API bridge only, actual stock auth/socket, no discovery UI.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {createHash}=require('node:crypto'),{spawn}=require('node:child_process'),readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'disposable_ha_fixture.py'),'--native-browser','--native-sidebar','--native-staged-configured-discovery-registry-watch'],{stdio:['pipe','pipe','inherit']});
 const exit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 const lines=readline.createInterface({input:child.stdout}),messages=[];let waiter=null,browser;
 lines.on('line',line=>{if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;const payload=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));if(waiter&&waiter.predicate(payload)){const cb=waiter;waiter=null;clearTimeout(cb.timer);cb.resolve(payload);}else messages.push(payload);});
 const receive=(predicate,timeout=10000)=>new Promise((resolve,reject)=>{const index=messages.findIndex(predicate);if(index>=0){resolve(messages.splice(index,1)[0]);return;}assert.equal(waiter,null);const timer=setTimeout(()=>{waiter=null;reject(Error('Disposable fixture response timeout'));},timeout);waiter={predicate,resolve,timer};void exit.then(()=>{if(waiter?.timer===timer){waiter=null;clearTimeout(timer);reject(Error('Disposable fixture exited'));}});});
 const command=async operation=>{const pending=receive(row=>row.admin_discovery_audit===operation);child.stdin.write(JSON.stringify({operation})+'\n');return pending;};
 try{
  const data=await receive(row=>typeof row.port==='number',150000),scope=data.admin_discovery;
  const version=process.env.PILOTSUITE_EXPECTED_CORE||'2026.12.3',width=Number(process.env.PROBE_WIDTH||1280);assert.equal(data.version,version);assert(['2026.12.2','2026.12.3'].includes(version));assert([320,1280].includes(width));assert(scope&&scope.visible.length===550&&new Set(scope.visible).size===550);
  const source=path.resolve(__dirname,'../custom_components/pilotsuite_single_action'),hash=b=>createHash('sha256').update(b).digest('hex'),canonical=fs.readFileSync(path.join(source,'native.py'));
  assert.equal(hash(canonical),scope.canonical_gate_sha);assert.equal(canonical.toString().split('ADMIN_ZONE_DISCOVERY_READY = False').length,2);
  assert.equal(canonical.toString().split('NATIVE_MANAGEMENT_WATCH_READY = False').length,2);
  assert.equal(hash(Buffer.from(canonical.toString().replace('ADMIN_ZONE_DISCOVERY_READY = False','ADMIN_ZONE_DISCOVERY_READY = True').replace('NATIVE_MANAGEMENT_WATCH_READY = False','NATIVE_MANAGEMENT_WATCH_READY = True'))),scope.copied_gate_sha);
  assert.equal(hash(fs.readFileSync(path.join(source,'zone_membership_review.py'))),scope.projector_sha);
  assert(scope.configured);for(const [name,sha] of Object.entries(scope.configured.loaded_sha))assert.equal(hash(fs.readFileSync(path.join(source,name))),sha);
  const origin='http://127.0.0.1:'+data.port;browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const requests=[],results=[],auths=[],routes=[],unexpected=[],expectedCalls=[],watchEvents=[],watchRequests=[];let nextSocket=0,wireOrder=0;
  const parse=raw=>{const v=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;return Array.isArray(v)?v:[v];};
  async function login(credentials,tag,admin,actor){
   const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320});
   await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
   await context.routeWebSocket(url=>url.host===new URL(origin).host&&url.pathname==='/api/websocket',socket=>{const server=socket.connectToServer(),sid=++nextSocket,ids=new Map();routes.push({tag,sid});
    socket.onMessage(raw=>{for(const r of parse(raw)){if(!r?.type||r.type==='auth')continue;
      if(r.type==='pilotsuite_single_action/native_management_watch')watchRequests.push({tag,sid,id:r.id,keys:Object.keys(r).sort()});
      if(r.type==='auth/current_user'||r.type==='pilotsuite_single_action/workspace'||r.type==='pilotsuite_single_action/native_management_watch'||r.type==='unsubscribe_events'){
       const record={tag,sid,id:r.id,type:r.type,discovery:Object.hasOwn(r,'admin_zone_discovery'),configured:r.admin_zone_discovery?.query==='fixture_configured_discovery',order:++wireOrder,keys:Object.keys(r).sort()};requests.push(record);ids.set(r.id,record);
      }
      if(r.type==='history/history_during_period'||r.type==='call_service'||/^config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/.test(r.type))unexpected.push({tag,type:r.type});
    }server.send(raw);});
    server.onMessage(raw=>{for(const r of parse(raw)){if(r?.type==='auth_ok')auths.push({tag,sid});if(r?.type==='event'&&watchRequests.some(w=>w.tag===tag&&w.sid===sid&&w.id===r.id))watchEvents.push({tag,sid,id:r.id,event:r.event});const record=ids.get(r?.id);if(record&&r.type==='result'){results.push({record,success:r.success===true,order:++wireOrder,hasResult:Object.hasOwn(r,'result'),hasDiscoveryPayload:!!r.result&&Object.hasOwn(r.result,'admin_zone_discovery')});ids.delete(r.id);}}socket.send(raw);});
   });
   const page=await context.newPage();page.setDefaultTimeout(25000);await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(credentials.username);await page.locator('input[name="password"]').fill(credentials.password);
   const submitted=page.waitForResponse(r=>r.request().method()==='POST'&&/^\/auth\/login_flow\/[A-Za-z0-9]+$/.test(new URL(r.url()).pathname));await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();assert.equal((await(await submitted).json()).type,'create_entry');
   await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true,null,{timeout:60000});
   const current=await page.evaluate(()=>document.querySelector('home-assistant').hass.callWS({type:'auth/current_user'}));assert.equal(current.id,actor);assert.equal(current.is_admin,admin);
   return {page,context,tag,actor};
  }
  const admin=await login(data.browser,'admin',true,scope.actor);
  const entry=admin.page.locator('ha-sidebar a[href="/pilotsuite-zone"]');await entry.waitFor();assert.equal(await entry.count(),1);await entry.click();
  const host=admin.page.locator('ps-zone-action').first();await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();await admin.page.setViewportSize({width,height:900});
  const initialHost=await host.evaluate(el=>{const ha=document.querySelector('home-assistant').hass;const socket=ha.connection.socket;if(!(socket instanceof WebSocket)||socket.readyState!==WebSocket.OPEN)throw Error("Expected actual exposed open HA socket");window.discoveryWitness={document,panel:el,connection:ha.connection,socket,actor:ha.user.id};return {same:el.ha.connection===ha.connection,actor:ha.user.id};});assert.equal(initialHost.same,true);assert.equal(initialHost.actor,scope.actor);
  let popups=0,secondLogins=0;admin.page.on('popup',()=>popups++);admin.page.on('request',req=>{const p=new URL(req.url()).pathname;if(p==='/auth/authorize'||p.startsWith('/auth/login_flow'))secondLogins++;});
  const activeSocket=requests.filter(r=>r.tag==='admin'&&r.type==='pilotsuite_single_action/workspace').at(-1)?.sid;assert(activeSocket&&auths.some(r=>r.tag==='admin'&&r.sid===activeSocket));
  const adminRouteCounts=()=>({routes:routes.filter(r=>r.tag==='admin').length,auths:auths.filter(r=>r.tag==='admin').length});const initialRouteCounts=adminRouteCounts();
  const call=async(client,request)=>client.page.evaluate(async request=>{try{return {success:true,result:await document.querySelector('home-assistant').hass.callWS(request)}}catch(error){return {success:false,code:String(error?.code??'unknown')}}},request);
  const currentRole=async (client,expected)=>{const r=await call(client,{type:'auth/current_user'});assert(r.success);assert.equal(r.result.id,client.actor);assert.equal(r.result.is_admin,expected);};
  const sameSession=async()=>{const r=await admin.page.evaluate(()=>{const ha=document.querySelector('home-assistant').hass,w=window.discoveryWitness;return {doc:document===w.document,panel:w.panel.isConnected&&w.panel.ha?.connection===ha.connection,connection:ha.connection===w.connection,socket:ha.connection.socket===w.socket&&w.socket.readyState===WebSocket.OPEN,actor:ha.user.id===w.actor,connected:ha.connection.connected===true};});assert.deepEqual(r,{doc:true,panel:true,connection:true,socket:true,actor:true,connected:true});assert.deepEqual(adminRouteCounts(),initialRouteCounts);assert.equal(popups,0);assert.equal(secondLogins,0);assert.equal(admin.context.pages().length,1);};
  const audit=async (operation='discovery-audit',isAdmin=true,roleEvents=0,registryEvents=0)=>{const a=await command(operation);assert.deepEqual(a,{admin_discovery_audit:operation,admin:isAdmin,owner:false,registry_events:registryEvents,services:0,role_events:roleEvents,canonical_gate:false,copied_gate:true});};
  const base={query:'fixture_discovery',domain:'light',limit:50};
  const discovery=async(client,options,extra={})=>{expectedCalls.push(client.tag);return call(client,{type:'pilotsuite_single_action/workspace',anchor:scope.anchor,admin_zone_discovery:options,...extra});};
  const good=async(options=base)=>{const result=await discovery(admin,options);assert.equal(result.success,true);const page=result.result.admin_zone_discovery;assert.deepEqual(Object.keys(result.result),['admin_zone_discovery']);assert.equal(page.schema,'pilotsuite/admin-zone-discovery/1');assert.equal(page.anchor,scope.anchor);assert.equal(page.status,'available');assert.equal(page.total,550);assert(page.items.length<=50);assert.equal(Object.keys(page).sort().join(','),'anchor,items,next_offset,revision,schema,status,total');for(const item of page.items)assert.equal(Object.keys(item).sort().join(','),'disposition,domain,entity,name,reasons');return page;};
  const denied=async(client,options,extra={})=>{const r=await discovery(client,options,extra);assert.equal(r.success,false);assert(['unavailable','changed','invalid_format'].includes(r.code),r.code);};
  const configuredOpts={query:'fixture_configured_discovery',domain:'automation',limit:50};
  const configuredReview=async(roleEvents=0,registryEvents=0)=>{
   const src=scope.configured.sources,leaves=scope.configured.leaves;
   const ack=results.filter(r=>r.record.tag==='admin'&&r.record.type==='pilotsuite_single_action/native_management_watch'&&r.success).at(-1);assert(ack&&ack.record.sid===activeSocket);
   const collect=async options=>{const response=await discovery(admin,options);assert.equal(response.success,true);const value=response.result.admin_zone_discovery;assert.equal(value.schema,'pilotsuite/admin-zone-discovery/1');assert.equal(value.anchor,scope.anchor);assert.equal(value.status,'available');assert.equal(value.next_offset,null);assert.equal(value.revision,null);const sent=requests.filter(r=>r.tag==='admin'&&r.configured).at(-1);assert(sent&&sent.sid===activeSocket&&sent.order>ack.order,'ACK before deliberate configured read');return value.items;};
   const rows=await collect(configuredOpts),scene=await collect({...configuredOpts,domain:'scene'});
   assert.deepEqual(rows.map(item=>item.entity).sort(),[src.local,src.cross,src.delete,src.disabled].sort());assert.deepEqual(scene.map(item=>item.entity),[src.scene]);
   const expected=(local,other,role,unresolved)=>({basis:'literal_configured_subset',zone_basis:'registry_assignment_or_unique_area_candidate',runtime_proven:false,complete:false,local,other,unresolved,roles:[role]});
   const find=key=>rows.find(item=>item.entity===src[key]);
   assert.equal(find('local').disposition,'review');assert.deepEqual(find('local').configured_evidence,expected(1,0,'target',true));assert(find('local').reasons.includes('configured_local_reference'));
   assert.equal(find('cross').disposition,'review');assert.deepEqual(find('cross').configured_evidence,expected(1,1,'target',true));assert(find('cross').reasons.includes('configured_cross_zone'));
   assert.equal(find('delete').disposition,'excluded');assert(find('delete').reasons.includes('marked_for_review'));assert.deepEqual(find('delete').configured_evidence,expected(1,0,'target',true));
   assert.equal(find('disabled').disposition,'unrelated');assert(!Object.hasOwn(find('disabled'),'configured_evidence'));
   assert.equal(scene[0].disposition,'review');assert.deepEqual(scene[0].configured_evidence,expected(1,1,'scene_member',true));
   const payload=JSON.stringify([...rows,...scene]);for(const entity of Object.values(leaves))assert(!payload.includes(entity),'configured reference entity disclosed');assert(!payload.includes(src.hidden));
   await sameSession();await audit('discovery-audit',true,roleEvents,registryEvents);
  };
  const review=async(client,expected,mustSucceed=true)=>{const r=await call(client,{type:'pilotsuite_single_action/workspace',anchor:scope.anchor,include_zone_membership_review:true});
    if(expected){assert(r.success);assert.deepEqual(r.result.admin_zone_discovery_supported,{schema:'pilotsuite/admin-zone-discovery/1',anchor:scope.anchor,page_size:50});}
    else {if(mustSucceed)assert(r.success);if(r.success)assert(!Object.hasOwn(r.result,'admin_zone_discovery_supported'));}
    return r;
  };
  const openWatch=async(client,label)=>{const r=await client.page.evaluate(async label=>{try{
    const connection=document.querySelector('home-assistant').hass.connection;
    window.discoveryWatchHandles??={};window.discoveryWatchNotices??={};window.discoveryWatchNotices[label]=[];
    const stop=await connection.subscribeMessage(event=>window.discoveryWatchNotices[label].push(event),{type:'pilotsuite_single_action/native_management_watch'},{resubscribe:false});
    if(typeof stop!=='function')throw Error('missing unsubscribe');
    window.discoveryWatchHandles[label]=stop;return true;
  }catch{return false;}},label);assert(r===true);};
  const closeWatch=async(client,label)=>{assert(await client.page.evaluate(async label=>{const stop=window.discoveryWatchHandles[label];if(typeof stop!=='function')return false;delete window.discoveryWatchHandles[label];await stop();return true;},label));};
  assert.equal(requests.filter(r=>r.discovery).length,0,'no automatic discovery read');assert.equal(watchRequests.length,0,'no automatic management watch');await audit();
  await review(admin,false);await denied(admin,base);await denied(admin,configuredOpts);await openWatch(admin,'first');await review(admin,true);
  const ordinary=await call(admin,{type:'pilotsuite_single_action/workspace'});assert(ordinary.success&&Array.isArray(ordinary.result.zones)&&!Object.hasOwn(ordinary.result,'admin_zone_discovery'));
  await configuredReview();
  const found=[];let page=await good(),first=page,pageCount=1;assert.equal(page.items.length,50);found.push(...page.items);assert.equal(first.next_offset,50);assert.match(first.revision,/^[a-f0-9]{64}$/);
  while(page.next_offset!==null){assert(pageCount<11);const old=page;assert.equal(old.next_offset,pageCount*50);page=await good({...base,offset:old.next_offset,revision:old.revision});pageCount++;assert.equal(page.items.length,50);found.push(...page.items);assert.equal(page.next_offset,pageCount===11?null:pageCount*50);assert.notEqual(page.revision,old.revision);if(old===first)await denied(admin,{...base,offset:old.next_offset,revision:old.revision});}
  assert.equal(pageCount,11);assert.equal(found.length,550);assert.equal(page.revision,null);assert.deepEqual(found.map(r=>r.entity).sort(),[...scope.visible].sort());assert.equal(new Set(found.map(r=>r.entity)).size,550);
  assert.equal(found.find(r=>r.entity==='light.fixture_discovery_000').disposition,'assigned');assert.equal(found.find(r=>r.entity==='light.fixture_discovery_001').disposition,'review');assert(found.find(r=>r.entity==='light.fixture_discovery_001').reasons.includes('other_zone_tag'));assert.equal(found.find(r=>r.entity==='light.fixture_discovery_002').disposition,'suggested');
  let pending=await good();await denied(admin,{...base,offset:100,revision:pending.revision});await denied(admin,{...base,offset:50,revision:pending.revision});
  pending=await good();await denied(admin,{...base,query:'different',offset:50,revision:pending.revision});await denied(admin,{...base,offset:50,revision:pending.revision});
  await denied(admin,{...base,offset:50});await denied(admin,{...base,limit:51});await denied(admin,base,{include_zone_membership_review:true});await denied(admin,base,{anchor:'binary_sensor.protocol_presence'});
  const other=await login(data.browser,'other-admin',true,scope.actor),reader=await login(data.browser.discovery_reader,'reader',false,scope.reader);await openWatch(other,'other');await review(other,true);await review(reader,false,false);
  pending=await good();await denied(other,{...base,offset:50,revision:pending.revision});await denied(reader,base);await denied(reader,{...base,offset:50,revision:pending.revision});await good({...base,offset:50,revision:pending.revision});
  pending=await good();await closeWatch(admin,'first');await review(admin,false);await denied(admin,{...base,offset:50,revision:pending.revision});await openWatch(admin,'second');await review(admin,true);await denied(admin,{...base,offset:50,revision:pending.revision});
  pending=await good();await audit('discovery-revoke',false,1);await currentRole(admin,false);await sameSession();await admin.page.waitForFunction(()=>window.discoveryWatchNotices.second.length===1);assert.deepEqual(await admin.page.evaluate(()=>window.discoveryWatchNotices.second),[{invalidated:true}]);await other.page.waitForFunction(()=>window.discoveryWatchNotices.other.length===1);assert.deepEqual(await other.page.evaluate(()=>window.discoveryWatchNotices.other),[{invalidated:true}]);await review(admin,false,false);await denied(admin,{...base,offset:50,revision:pending.revision});await denied(admin,base);
  await audit('discovery-restore',true,2);await currentRole(admin,true);await sameSession();await review(admin,false);await denied(admin,{...base,offset:50,revision:pending.revision});await denied(admin,base);await openWatch(admin,'third');await review(admin,true);await denied(admin,{...base,offset:50,revision:pending.revision});await good();
  pending=await good();const started=performance.now();await admin.page.waitForTimeout(61000);assert(performance.now()-started>=60000);await sameSession();await denied(admin,{...base,offset:50,revision:pending.revision});await good();await audit('discovery-audit',true,2);
  // A single deliberate inert registry rename after the earlier zero-registry
  // checks. Second actor socket has a fresh ordinary UNBOUND watch: no
  // discovery read or capability review there until it is closed.
  await currentRole(other,true);await openWatch(other,'unbound');
  const configuredPending=await discovery(admin,{...configuredOpts,limit:1});assert(configuredPending.success);const pendingPage=configuredPending.result.admin_zone_discovery;assert.equal(pendingPage.next_offset,1);assert.match(pendingPage.revision,/^[a-f0-9]{64}$/);assert(pendingPage.items[0].configured_evidence);
  const configuredContinuation={...configuredOpts,limit:1,offset:1,revision:pendingPage.revision};
  await audit('discovery-registry-mutate',true,2,1);
  await admin.page.waitForFunction(()=>window.discoveryWatchNotices.third.length===1);
  assert.deepEqual(await admin.page.evaluate(()=>window.discoveryWatchNotices.third),[{invalidated:true}]);
  await sameSession();await review(admin,false);
  await denied(admin,configuredContinuation);await denied(admin,configuredOpts);await denied(admin,base);
  assert.deepEqual(await other.page.evaluate(()=>window.discoveryWatchNotices.unbound),[]);
  await closeWatch(other,'unbound');
  await openWatch(admin,'fourth');await review(admin,true);
  await denied(admin,configuredContinuation);await configuredReview(2,1);
  const renamed=await discovery(admin,{query:'fixture_discovery_002',domain:'light',limit:50});
  assert.equal(renamed.success,true);const renamedPage=renamed.result.admin_zone_discovery;
  assert.equal(renamedPage.schema,'pilotsuite/admin-zone-discovery/1');assert.equal(renamedPage.anchor,scope.anchor);
  assert.equal(renamedPage.status,'available');assert.equal(renamedPage.total,1);
  assert.equal(renamedPage.next_offset,null);assert.equal(renamedPage.revision,null);
  assert.equal(renamedPage.items.length,1);assert.equal(renamedPage.items[0].entity,'light.fixture_discovery_002');
  assert.equal(renamedPage.items[0].name,'Fixture Discovery Renamed');
  await audit('discovery-audit',true,2,1);
  const final=await call(admin,{type:'pilotsuite_single_action/workspace'});assert(final.success&&Array.isArray(final.result.zones)&&!Object.hasOwn(final.result,'admin_zone_discovery'));assert.deepEqual(final.result.zones.map(r=>r.anchor).sort(),ordinary.result.zones.map(r=>r.anchor).sort());
  await sameSession();await closeWatch(admin,'fourth');await review(admin,false);assert.deepEqual(unexpected,[]);const actual=requests.filter(r=>r.discovery);assert.deepEqual(actual.map(r=>r.tag),expectedCalls);assert.equal(results.filter(r=>r.record.discovery).length,actual.length);
  assert(results.filter(r=>r.record.discovery&&!r.success).every(r=>!r.hasResult&&!r.hasDiscoveryPayload),'denied discovery must not carry a page payload');
  assert(actual.filter(r=>r.tag==='admin').every(r=>r.sid===activeSocket));assert(actual.some(r=>r.tag==='other-admin'&&r.sid!==activeSocket&&auths.some(a=>a.tag===r.tag&&a.sid===r.sid)));assert(actual.some(r=>r.tag==='reader'&&r.sid!==activeSocket&&auths.some(a=>a.tag===r.tag&&a.sid===r.sid)));
  assert.equal(watchRequests.length,6);assert(watchRequests.every(w=>w.keys.join(',')==='id,type'));assert.equal(results.filter(r=>r.record.type==='pilotsuite_single_action/native_management_watch'&&r.success).length,6);const adminWatches=watchRequests.filter(w=>w.tag==='admin');assert.equal(adminWatches.length,4);assert(adminWatches.every(w=>w.sid===activeSocket));assert.deepEqual(watchEvents.filter(w=>w.tag==='admin'),[{tag:'admin',sid:activeSocket,id:adminWatches[1].id,event:{invalidated:true}},{tag:'admin',sid:activeSocket,id:adminWatches[2].id,event:{invalidated:true}}]);const otherWatch=watchRequests.find(w=>w.tag==='other-admin');assert(otherWatch.sid!==activeSocket);assert.deepEqual(watchEvents.filter(w=>w.tag==='other-admin'),[{tag:'other-admin',sid:otherWatch.sid,id:otherWatch.id,event:{invalidated:true}}]);assert.equal(watchEvents.length,3);
  console.log('PASS staged native configured discovery registry invalidation on management watch',JSON.stringify({core:version,width,stockNativePanel:true,registryCandidates:found.length,exactUniquePages:pageCount,adminRouteCounts:initialRouteCounts,sameExposedRoutedSocket:true,oneUseReplayDenied:true,foreignSocketDenied:true,readerDenied:true,actualRoleRevokeRestoreOldPageDenied:true,realExpirySeconds:61,ordinaryWorkspaceRetained:true,postSetupRegistryEvents:1,explicitInertRename:true,unboundOrdinaryWatchSurvived:true,registryInvalidationOldPageDenied:true,freshRenamedEntityRead:true,services:0,historyRequests:0,discoveryRequests:actual.length,canonicalGate:false,copiedGate:true,canonicalManagementGate:false,copiedManagementGate:true,managementWatchRequests:watchRequests.length,watchReopenOldPageDenied:true,fixedOwnRoleInvalidation:true,typedCapabilityUnderLiveAckOnly:true,configuredReferences:true,deniedPagePayloadAbsent:true,configuredOldPageRetired:true,scope:'configured_literal_subset_stock_identity_ack_registry_withdrawal_no_execution_assignment_UI_or_unseen_ABA_claim'}));
  await Promise.all([reader.context.close(),other.context.close(),admin.context.close()]);
 }finally{
  await browser?.close();try{child.stdin.end();}catch{}let timer;const stopped=await Promise.race([exit,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})]);clearTimeout(timer);lines.close();if(!stopped){child.kill();throw Error('Disposable fixture failed to stop');}assert.deepEqual(stopped,{code:0,signal:null});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
