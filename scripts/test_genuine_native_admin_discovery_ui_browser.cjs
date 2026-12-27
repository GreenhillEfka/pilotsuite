'use strict';
// Genuine stock Native Devices UI only, two gates in disposable copy;
// preserve previous direct API proof separately, never create real actions.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {createHash}=require('node:crypto'),{spawn}=require('node:child_process'),readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const waitUntil=async(fn,label,timeout=14000)=>{const end=performance.now()+timeout;while(performance.now()<end){if(fn())return;await new Promise(r=>setTimeout(r,25));}throw Error('Timeout: '+label);};
// The distinct review case checks only a real shared direct label projection,
// never a state or control grant. The existing ordinary save probe stays separate.
function assertSharedReviewCandidate(item,candidate,assigned){
 assert.equal(item?.entity,candidate.entity);assert.equal(item.domain,'light');assert.equal(item.disposition,'review');
 assert.deepEqual(item.reasons,assigned?['direct_zone_tag','unique_area','other_zone_tag','multiple_zone_tags']:['unique_area','other_zone_tag']);
 assert(!Object.hasOwn(item,'configured_evidence'));
}
function sharedReviewProjection(value,candidate,anchor){
 const labels=value?.label_membership,originals=value?.original_inventory;
 if(labels?.truncated!==false||!Array.isArray(labels.items)||labels.items.length>512||
    originals?.schema!=='pilotsuite/workspace-originals/1'||typeof anchor!=='string'||!anchor||originals.anchor!==anchor||originals.truncated!==false||!Array.isArray(originals.items)||originals.items.length>512||
    !Array.isArray(value.members)||value.members.length>128)return null;
 return {labels:labels.items.filter(row=>row?.entity===candidate.entity),
  member:value.members.some(row=>row?.entity===candidate.entity),original:originals.items.some(row=>row?.entity===candidate.entity)};
}
function assertSharedReviewProjection(projection,candidate,assigned){
 assert.deepEqual(projection,{labels:assigned?[{entity:candidate.entity,label_ids:[candidate.label],relation:'shared_assignment'}]:[],member:false,original:false});
}
(async()=>{
 const ordinarySaveProbe=process.env.PROBE_DISCOVERY_EXPLICIT_SAVE==='1',sharedReviewSave=process.env.PROBE_DISCOVERY_SHARED_REVIEW_SAVE==='1';
 assert(!(ordinarySaveProbe&&sharedReviewSave),'Select exactly one disposable save case');
 if(sharedReviewSave){assert.equal(process.env.PILOTSUITE_EXPECTED_CORE||'2026.12.3','2026.12.3');assert.equal(Number(process.env.PROBE_WIDTH||1280),1280);}
 const saveProbe=ordinarySaveProbe||sharedReviewSave;
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'disposable_ha_fixture.py'),'--native-browser','--native-sidebar',sharedReviewSave?'--native-staged-configured-discovery-ui-shared-review-save':saveProbe?'--native-staged-configured-discovery-ui-save':'--native-staged-configured-discovery-ui'],{stdio:['pipe','pipe','inherit']});
 const exit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 const lines=readline.createInterface({input:child.stdout}),messages=[];let waiter=null,browser;
 lines.on('line',line=>{if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;const payload=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));if(waiter&&waiter.predicate(payload)){const cb=waiter;waiter=null;clearTimeout(cb.timer);cb.resolve(payload);}else messages.push(payload);});
 const receive=(predicate,timeout=10000)=>new Promise((resolve,reject)=>{const index=messages.findIndex(predicate);if(index>=0){resolve(messages.splice(index,1)[0]);return;}assert.equal(waiter,null);const timer=setTimeout(()=>{waiter=null;reject(Error('Disposable fixture response timeout'));},timeout);waiter={predicate,resolve,timer};void exit.then(()=>{if(waiter?.timer===timer){waiter=null;clearTimeout(timer);reject(Error('Disposable fixture exited'));}});});
 const command=async operation=>{const pending=receive(row=>row.admin_discovery_audit===operation);child.stdin.write(JSON.stringify({operation})+'\n');return pending;};
 try{
  const data=await receive(row=>typeof row.port==='number',150000),scope=data.admin_discovery;
  const version=process.env.PILOTSUITE_EXPECTED_CORE||'2026.12.3',width=Number(process.env.PROBE_WIDTH||1280);
  assert.equal(data.version,version);assert(['2026.12.2','2026.12.3'].includes(version));assert([320,1280].includes(width));assert(scope&&scope.visible.length===550&&new Set(scope.visible).size===550);assert.equal(scope.anchor,data.native[2].anchor);
  const source=path.resolve(__dirname,'../custom_components/pilotsuite_single_action'),hash=b=>createHash('sha256').update(b).digest('hex'),canonical=fs.readFileSync(path.join(source,'native.py'));
  assert.equal(hash(canonical),scope.canonical_gate_sha);
  for(const name of ['ADMIN_ZONE_DISCOVERY_READY','NATIVE_MANAGEMENT_WATCH_READY'])assert.equal(canonical.toString().split(name+' = False').length,2);
  assert.equal(hash(Buffer.from(canonical.toString().replace('ADMIN_ZONE_DISCOVERY_READY = False','ADMIN_ZONE_DISCOVERY_READY = True').replace('NATIVE_MANAGEMENT_WATCH_READY = False','NATIVE_MANAGEMENT_WATCH_READY = True'))),scope.copied_gate_sha);
  assert.equal(hash(fs.readFileSync(path.join(source,'zone.js'))),scope.zone_sha);
  assert.equal(hash(fs.readFileSync(path.join(source,'zone_membership_review.py'))),scope.projector_sha);
  const editorCandidate=scope.editor_candidate;assert(editorCandidate&&editorCandidate.entity==='light.fixture_discovery_002'&&editorCandidate.untagged===true&&typeof editorCandidate.label==='string'&&editorCandidate.label.length>0);
  const saveCandidate=scope.editor_save_candidate,saveEntity=sharedReviewSave?'light.fixture_discovery_001':'light.fixture_discovery_003';
  assert(saveProbe?saveCandidate?.entity===saveEntity&&saveCandidate.label===editorCandidate.label&&typeof saveCandidate.preserve==='string'&&saveCandidate.preserve!==saveCandidate.label:saveCandidate===undefined);
  if(sharedReviewSave)assert(typeof saveCandidate.other_zone_tag==='string'&&saveCandidate.other_zone_tag.length>0&&new Set([saveCandidate.label,saveCandidate.preserve,saveCandidate.other_zone_tag]).size===3);
  const saveQuery=saveEntity.slice('light.'.length);
  assert(scope.configured);for(const [name,sha] of Object.entries(scope.configured.loaded_sha))assert.equal(hash(fs.readFileSync(path.join(source,name))),sha);
  const origin='http://127.0.0.1:'+data.port;browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const routes=[],auths=[],requests=[],results=[],watchEvents=[],unexpected=[],membership=[];let nextSocket=0,order=0,holdArmed=false,held=null,holdError=null,releases=0;
  const parse=raw=>{const value=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;return Array.isArray(value)?value:[value];};
  await context.routeWebSocket(url=>url.host===new URL(origin).host&&url.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),sid=++nextSocket,ids=new Map(),watches=new Set();routes.push(sid);
   socket.onMessage(raw=>{for(const r of parse(raw)){
    if(!r?.type||r.type==='auth')continue;
    if(r.type==='pilotsuite_single_action/native_management_watch')watches.add(r.id);
    if(['auth/current_user','pilotsuite_single_action/workspace','pilotsuite_single_action/native_management_watch','unsubscribe_events'].includes(r.type)){
     const record={sid,id:r.id,type:r.type,anchor:r.anchor,review:r.include_zone_membership_review===true,options:r.admin_zone_discovery??null,keys:Object.keys(r).sort(),order:++order};requests.push(record);ids.set(r.id,record);
    }
    if(r.type==='pilotsuite_single_action/zone_label_membership'){
     const record={sid,id:r.id,type:r.type,anchor:r.anchor,entity:r.entity,action:r.action,revision:r.revision,present:r.present,...(r.action==='save'?{preview:r.preview}:{}),keys:Object.keys(r).sort(),order:++order};membership.push(record);ids.set(r.id,record);
     if(!['inspect','preview'].includes(r.action)&&!(saveProbe&&r.action==='save'&&r.entity===saveCandidate.entity))unexpected.push(r.type+':'+r.action);
    }
    if(r.type==='history/history_during_period'||r.type==='call_service'||/^config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/.test(r.type))unexpected.push(r.type);
   }server.send(raw);});
   server.onMessage(raw=>{
    const incoming=parse(raw);let matched=null;
    for(const r of incoming){
     if(r?.type==='auth_ok')auths.push(sid);
     if(r?.type==='event'&&watches.has(r.id))watchEvents.push({sid,id:r.id,event:r.event,order:++order});
     const record=ids.get(r?.id);
     if(record&&r.type==='result'){
      const result={record,success:r.success===true,order:++order,page:r.result?.admin_zone_discovery??null,capability:r.result?.admin_zone_discovery_supported??null,...(record.type==='pilotsuite_single_action/zone_label_membership'?{membership:r.result}: {}),
       ...(sharedReviewSave&&record.type==='pilotsuite_single_action/workspace'&&record.review&&record.anchor===scope.anchor&&record.options===null&&r.success===true?{sharedReview:sharedReviewProjection(r.result,saveCandidate,scope.anchor)}:{})};results.push(result);ids.delete(r.id);
      if(holdArmed&&record.options?.offset===50&&record.options?.query==='fixture_discovery'){
       holdArmed=false;matched=result;
      }
     }
    }
    if(matched){
     // Never split/re-encode a coalesced frame, alter authority or hold a
     // second result. An unsupported frame is forwarded and the test stops.
     if(incoming.length!==1||!matched.success||!matched.page||held){holdError='Exact completed Next response not individually deliverable';socket.send(raw);return;}
     held={result:matched,deliver:()=>{assert.equal(releases,0);releases++;socket.send(raw);}};return;
    }
    socket.send(raw);
   });
  });
  const page=await context.newPage();page.setDefaultTimeout(25000);
  await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(data.browser.username);await page.locator('input[name="password"]').fill(data.browser.password);
  const submitted=page.waitForResponse(r=>r.request().method()==='POST'&&/^\/auth\/login_flow\/[A-Za-z0-9]+$/.test(new URL(r.url()).pathname));
  await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();assert.equal((await(await submitted).json()).type,'create_entry');
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true,null,{timeout:60000});
  const identity=await page.evaluate(()=>document.querySelector('home-assistant').hass.callWS({type:'auth/current_user'}));
  assert.equal(identity.id,scope.actor);assert.equal(identity.is_admin,true);
  const entry=page.locator('ha-sidebar a[href="/pilotsuite-zone"]');await entry.waitFor();assert.equal(await entry.count(),1);await entry.click();
  const host=page.locator('ps-zone-action').first();await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();await page.setViewportSize({width,height:900});
  const initialHost=await host.evaluate(el=>{const ha=document.querySelector('home-assistant').hass,socket=ha.connection.socket;if(!(socket instanceof WebSocket)||socket.readyState!==WebSocket.OPEN)throw Error('Expected actual exposed open HA socket');window.discoveryWitness={document,panel:el,connection:ha.connection,socket,actor:ha.user.id};return {same:el.ha.connection===ha.connection,actor:ha.user.id};});
  assert.deepEqual(initialHost,{same:true,actor:scope.actor});
  let popups=0,secondLogins=0;page.on('popup',()=>popups++);page.on('request',req=>{const p=new URL(req.url()).pathname;if(p==='/auth/authorize'||p.startsWith('/auth/login_flow'))secondLogins++;});
  const activeSocket=requests.filter(r=>r.type==='pilotsuite_single_action/workspace').at(-1)?.sid;assert(activeSocket&&auths.includes(activeSocket));const initialCounts={routes:routes.length,auths:auths.length};
  const sameSession=async()=>{const r=await page.evaluate(()=>{const ha=document.querySelector('home-assistant').hass,w=window.discoveryWitness;return {doc:document===w.document,panel:w.panel.isConnected&&w.panel.ha?.connection===ha.connection,connection:ha.connection===w.connection,socket:ha.connection.socket===w.socket&&w.socket.readyState===WebSocket.OPEN,actor:ha.user.id===w.actor,connected:ha.connection.connected===true};});assert.deepEqual(r,{doc:true,panel:true,connection:true,socket:true,actor:true,connected:true});assert.deepEqual({routes:routes.length,auths:auths.length},initialCounts);assert.equal(popups+secondLogins,0);assert.equal(context.pages().length,1);};
  const audit=async(operation='discovery-audit',registryEvents=0)=>{const a=await command(operation);assert.deepEqual(a,{admin_discovery_audit:operation,admin:true,owner:false,registry_events:registryEvents,services:0,role_events:0,canonical_gate:false,copied_gate:true});};
  const watchCount=()=>requests.filter(r=>r.type==='pilotsuite_single_action/native_management_watch').length;
  const discoveryCount=()=>requests.filter(r=>r.options!==null).length;
  const counts=()=>({watch:watchCount(),discovery:discoveryCount(),workspace:requests.filter(r=>r.type==='pilotsuite_single_action/workspace').length});
  const exactPage=async(index,query,offset,priorRevision=null)=>{
   await waitUntil(()=>results.filter(r=>r.record.options!=null).length>=index,'actual page receipt');
   const r=results.filter(r=>r.record.options!=null)[index-1];assert(r.success&&r.page);
   assert.equal(r.record.sid,activeSocket);assert.equal(r.record.anchor,scope.anchor);
   assert.deepEqual(r.record.keys,['admin_zone_discovery','anchor','id','type']);
   const {revision,...options}=r.record.options;
   assert.deepEqual(options,{query,limit:50,...(offset?{offset}:{})});
   assert(offset?revision===priorRevision:revision===undefined,'Opaque continuation mismatch');
   assert.equal(r.page.schema,'pilotsuite/admin-zone-discovery/1');assert.equal(r.page.anchor,scope.anchor);assert.equal(r.page.status,'available');
   return r;
  };
  const nav=host.getByRole('navigation',{name:'PilotSuite',exact:true}),editor=nav.getByRole('button',{name:'Geräte verwalten',exact:true});
  const heading=host.getByRole('heading',{name:'Geräte verwalten',level:1,exact:true});
  const open=host.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}),edit=host.getByRole('button',{name:'Tag-Zuordnungen bearbeiten',exact:true});
  const region=host.getByRole('region',{name:'Entitäten und Zonen-Tags',exact:true}),input=host.getByRole('textbox',{name:'Entität hinzufügen oder Tag-Zuordnung ändern',exact:true});
  const discovery=host.locator('[data-ps-admin-discovery]'),query=discovery.locator('[data-ps-admin-discovery-query]'),search=discovery.locator('[data-ps-admin-discovery-search]'),next=discovery.locator('[data-ps-admin-discovery-next]');
  const choices=discovery.locator('[data-ps-admin-discovery-choose]'),rowLoc=discovery.locator('ul > li');
  const assertAnchor=async()=>{await page.waitForFunction(a=>{const w=window.discoveryWitness;return w.panel.nativeView==='editor'&&w.panel.zoneEditorAnchor===a&&history.state?.psNativeHostZone?.anchor===a;},scope.anchor);};
  const openWatched=async()=>{
   await heading.waitFor();await assertAnchor();const before=counts();assert.equal(await discovery.count(),0);
   await open.waitFor({state:'visible'});await open.click();await region.waitFor();assert.equal(await discovery.count(),0);assert.equal(watchCount(),before.watch);assert.equal(discoveryCount(),before.discovery);
   const passive=requests.filter(r=>r.type==='pilotsuite_single_action/workspace').slice(-1)[0];assert(passive.anchor===scope.anchor&&!passive.review&&passive.options===null);
   await edit.waitFor({state:'visible'});await edit.click();await discovery.waitFor({state:'visible'});
   assert.equal(watchCount(),before.watch+1);assert.equal(discoveryCount(),before.discovery);
   const watch=requests.filter(r=>r.type==='pilotsuite_single_action/native_management_watch').at(-1);
   const ack=results.find(r=>r.record===watch);assert(ack?.success&&watch.sid===activeSocket);assert.deepEqual(watch.keys,['id','type']);
   const review=results.filter(r=>r.record.type==='pilotsuite_single_action/workspace'&&r.record.review).at(-1);
   assert(review?.success&&review.record.anchor===scope.anchor&&review.record.sid===activeSocket&&review.record.order>ack.order);
   assert.deepEqual(review.capability,{schema:'pilotsuite/admin-zone-discovery/1',anchor:scope.anchor,page_size:50});
   assert.equal(await discovery.evaluate(el=>el.open),false);await discovery.locator('summary').click();await query.waitFor({state:'visible'});
   assert.equal(discoveryCount(),before.discovery);return {watch,ack,...(sharedReviewSave?{sharedReview:review.sharedReview}:{})};
  };
  await audit();assert.equal(discoveryCount(),0);assert.equal(watchCount(),0);
  // Enter Devices from the overview, not a zone details page that can
  // legitimately warm Recorder charts. Deliberate selected editor admission.
  const branch=nav.locator('details[data-ps-nav-branch="editor"]');await branch.waitFor({state:'visible'});assert.equal(await branch.count(),1);
  if(!await branch.evaluate(el=>el.open)){await branch.locator('summary').click();}
  await editor.waitFor({state:'visible'});await editor.click();await heading.waitFor();
  const selectZone=host.getByRole('button',{name:/^(Zone auswählen|Andere Zone auswählen)$/,exact:true});
  await selectZone.waitFor({state:'visible'});await selectZone.click();
  const desired=host.getByRole('button',{name:/^native presence 2(?:\s|$)/});
  await desired.waitFor({state:'visible'});assert.equal(await desired.count(),1);await desired.click();await region.waitFor();await assertAnchor();
  assert.equal(watchCount(),0);assert.equal(discoveryCount(),0);
  await editor.click();await open.waitFor({state:'visible'});const firstWatch=await openWatched();
  if(sharedReviewSave)assertSharedReviewProjection(firstWatch.sharedReview,saveCandidate,false);
  await query.fill('fixture_discovery');assert.equal(discoveryCount(),0);await search.click();
  const first=(await exactPage(1,'fixture_discovery',0)).page;
  assert.equal(first.total,550);assert.equal(first.items.length,50);assert.equal(first.next_offset,50);assert(typeof first.revision==='string'&&/^[a-f0-9]{64}$/.test(first.revision),'Opaque page witness missing');
  assert.equal(new Set(first.items.map(r=>r.entity)).size,50);assert(first.items.every(r=>scope.visible.includes(r.entity)));
  await page.waitForFunction(()=>window.discoveryWitness.panel.shadowRoot.querySelector('[data-ps-admin-discovery]')?.querySelectorAll('ul > li').length===50);
  assert.equal(await rowLoc.count(),50);assert.equal(await discovery.innerText().then(s=>s.includes(first.revision)),false);
  for(const item of first.items)assert.equal(await rowLoc.filter({hasText:item.entity}).count(),1);
  const eligible=first.items.find(r=>r.entity===editorCandidate.entity);assert(eligible&&eligible.disposition==='suggested'&&eligible.reasons.includes('unique_area')&&!eligible.reasons.includes('direct_zone_tag')&&!eligible.reasons.includes('device_zone_tag'));
  const choose=choices.filter({hasText:eligible.entity});assert.equal(await choose.count(),1);const beforeChoose=counts();await choose.click();assert.equal(await input.inputValue(),eligible.entity);assert.deepEqual(counts(),beforeChoose);assert.equal(membership.length,0);assert.equal(discoveryCount(),1);assert.deepEqual(unexpected,[]);
  const oldChoice=await choose.elementHandle(),oldDetails=await discovery.elementHandle(),beforeNext=counts();
  holdArmed=true;await next.click();await waitUntil(()=>held!==null||holdError!==null,'held successful Next');assert.equal(holdError,null);assert(held);
  const oldNext=await exactPage(2,'fixture_discovery',50,first.revision);assert(oldNext===held.result,'Held completed result identity mismatch');assert.equal(oldNext.page.total,550);assert.equal(oldNext.page.items.length,50);
  assert.equal(await rowLoc.count(),0);assert.equal(await next.isDisabled(),true);assert.equal(await oldChoice.evaluate(el=>el.isConnected),false);assert.equal(discoveryCount(),beforeNext.discovery+1);
  const beforeMutation=counts();await audit('discovery-registry-mutate',1);
  await waitUntil(()=>watchEvents.some(r=>r.id===firstWatch.watch.id&&r.sid===activeSocket),'fixed actual registry invalidation');
  const notice=watchEvents.find(r=>r.id===firstWatch.watch.id&&r.sid===activeSocket);assert.deepEqual(notice.event,{invalidated:true});assert(notice.order>held.result.order);
  await discovery.waitFor({state:'detached'});await heading.waitFor();assert.equal(await oldDetails.evaluate(el=>el.isConnected),false);await sameSession();
  assert.deepEqual(counts(),beforeMutation);assert.deepEqual(unexpected,[]);
  held.deliver();await page.waitForTimeout(600);assert.equal(releases,1);assert.equal(await discovery.count(),0);assert.equal(await oldDetails.evaluate(el=>el.isConnected),false);
  assert.deepEqual(counts(),beforeMutation);assert.deepEqual(unexpected,[]);await sameSession();
  const freshWatch=await openWatched();assert.notEqual(freshWatch.watch.id,firstWatch.watch.id);
  await query.fill('fixture_discovery_002');assert.equal(discoveryCount(),2);await search.click();const renamed=(await exactPage(3,'fixture_discovery_002',0)).page;assert.equal(renamed.total,1);assert.equal(renamed.items.length,1);assert.equal(renamed.items[0].entity,'light.fixture_discovery_002');assert.equal(renamed.items[0].name,'Fixture Discovery Renamed');
  await rowLoc.filter({hasText:'Fixture Discovery Renamed'}).waitFor();assert.equal(await rowLoc.count(),1);
  // The actual untagged area suggestion enters the already existing native
  // editor: choose is local only; inspect/preview require deliberate clicks.
  assert.equal(renamed.items[0].disposition,'suggested');assert(renamed.items[0].reasons.includes('unique_area'));
  const freshChoose=choices.filter({hasText:editorCandidate.entity}),beforePreview=counts();assert.equal(await freshChoose.count(),1);
  await freshChoose.click();assert.equal(await input.inputValue(),editorCandidate.entity);assert.deepEqual(counts(),beforePreview);assert.equal(membership.length,0);
  const inspect=region.getByRole('button',{name:'Native Tag-Zuordnung prüfen',exact:true}),prepare=region.getByRole('button',{name:'Hinzufügen vorbereiten',exact:true}),save=region.getByRole('button',{name:'Tag-Änderung in Home Assistant speichern',exact:true});
  await inspect.click();await prepare.waitFor({state:'visible'});assert.equal(membership.length,1);
  const inspected=membership[0],inspection=results.find(r=>r.record===inspected);
  assert(inspected.sid===activeSocket&&inspection?.success);assert.deepEqual(inspected.keys,['action','anchor','entity','id','type']);
  assert.equal(inspected.action,'inspect');assert.equal(inspected.anchor,scope.anchor);assert.equal(inspected.entity,editorCandidate.entity);
  const exactBinding={anchor:scope.anchor,entity:editorCandidate.entity,label:editorCandidate.label,present:false,revision:inspection.membership?.revision};
  assert(typeof exactBinding.revision==='string'&&/^[a-f0-9]{64}$/.test(exactBinding.revision));assert.deepEqual(inspection.membership,exactBinding);
  assert.equal(await save.count(),0);await prepare.click();await save.waitFor({state:'visible'});assert.equal(membership.length,2);
  const prepared=membership[1],preview=results.find(r=>r.record===prepared);
  assert(prepared.sid===activeSocket&&preview?.success);assert.deepEqual(prepared.keys,['action','anchor','entity','id','present','revision','type']);
  assert.equal(prepared.action,'preview');assert.equal(prepared.anchor,scope.anchor);assert.equal(prepared.entity,editorCandidate.entity);assert.equal(prepared.present,true);assert.equal(prepared.revision,exactBinding.revision);
  assert(typeof preview.membership?.preview==='string'&&preview.membership.preview.length===32);assert.deepEqual(preview.membership,{...exactBinding,desired:true,preview:preview.membership.preview});
  await region.getByText('Vorschau: '+editorCandidate.entity+' · direkten Tag '+editorCandidate.label+' hinzufügen. Andere Tags und Geräte-Zuordnungen bleiben erhalten.',{exact:true}).waitFor();
  assert(!(await region.innerText()).includes(preview.membership.preview));assert.deepEqual(counts(),beforePreview);await audit('discovery-audit',1);
  const retiredSave=await save.elementHandle();await region.getByRole('button',{name:'Abbrechen',exact:true}).click();
  await region.getByText('Abgebrochen. Nichts geändert.',{exact:true}).waitFor();assert.equal(await save.count(),0);assert.equal(await retiredSave.evaluate(el=>el.isConnected),false);
  assert.equal(membership.length,2);assert.deepEqual(counts(),beforePreview);assert.deepEqual(unexpected,[]);await audit('discovery-audit',1);await sameSession();

  await query.fill('fixture_configured_discovery');assert.equal(discoveryCount(),3);await search.click();const configured=(await exactPage(4,'fixture_configured_discovery',0)).page;
  const src=scope.configured.sources,leaves=scope.configured.leaves;
  const expectedIds=[src.local,src.cross,src.delete,src.disabled,src.scene,leaves.local,leaves.foreign].sort();
  assert.deepEqual(configured.items.map(r=>r.entity).sort(),expectedIds);assert.equal(configured.total,expectedIds.length);assert.equal(configured.next_offset,null);assert.equal(configured.revision,null);
  await page.waitForFunction(n=>window.discoveryWitness.panel.shadowRoot.querySelector('[data-ps-admin-discovery]')?.querySelectorAll('ul > li').length===n,expectedIds.length);
  const expected=(local,other,role)=>({basis:'literal_configured_subset',zone_basis:'registry_assignment_or_unique_area_candidate',runtime_proven:false,complete:false,local,other,unresolved:true,roles:[role]});
  for(const [key,disposition,local,other,role] of [['local','review',1,0,'target'],['cross','review',1,1,'target'],['delete','excluded',1,0,'target'],['scene','review',1,1,'scene_member']]){
   const item=configured.items.find(r=>r.entity===src[key]);assert.equal(item.disposition,disposition);assert.deepEqual(item.configured_evidence,expected(local,other,role));
   const li=rowLoc.filter({hasText:src[key]});assert.equal(await li.count(),1);const text=await li.innerText();
   assert(text.includes('Konfigurierte Verweise (Teilmenge): '+local+' mit Hinweis auf diese Zone, '+other+' auf andere Zonen.'));
   assert(text.includes('Weitere Bezüge nicht aufgelöst.'));assert(text.includes('Vollständige Zuordnung und Laufzeit nicht bestätigt.'));
   for(const leaf of Object.values(leaves)){assert(!JSON.stringify(item).includes(leaf));assert(!text.includes(leaf));}
   assert.equal(await li.locator('[data-ps-admin-discovery-choose]').count(),key==='delete'?0:1);
  }
  const disabled=configured.items.find(r=>r.entity===src.disabled);assert.equal(disabled.disposition,'unrelated');assert(!Object.hasOwn(disabled,'configured_evidence'));
  const disabledText=await rowLoc.filter({hasText:src.disabled}).innerText();assert(!disabledText.includes('Konfigurierte Verweise'));assert(!disabledText.includes('keine konfigurierten Verweise'));
  for(const hidden of [src.hidden,leaves.hidden]){assert(!JSON.stringify(configured).includes(hidden));assert(!(await discovery.innerText()).includes(hidden));}
  for(const leaf of [leaves.local,leaves.foreign]){const item=configured.items.find(r=>r.entity===leaf);assert(item);assert(!Object.hasOwn(item,'configured_evidence'));assert.equal(await rowLoc.filter({hasText:leaf}).count(),1);}
  await sameSession();await audit('discovery-audit',1);assert.deepEqual(unexpected,[]);assert.equal(watchCount(),2);assert.equal(discoveryCount(),4);assert.equal(watchEvents.length,1);assert.deepEqual(membership.map(r=>r.action),['inspect','preview']);
  assert(requests.filter(r=>r.options!==null).every(r=>r.sid===activeSocket));
  let explicitSaveReceipt=null;
  if(saveProbe){
   // Separate opt-in: one explicit native label write on a disposable inert
   // registry identity carrying a non-zone preservation label. No direct
   // fixture mutation after setup other than the existing renamed 002 row.
   await query.fill(saveQuery);assert.equal(discoveryCount(),4);await search.click();
   const candidatePage=(await exactPage(5,saveQuery,0)).page;
   assert.equal(candidatePage.total,1);const item=candidatePage.items[0];
   if(sharedReviewSave){
    assertSharedReviewCandidate(item,saveCandidate,false);
    const reviewRow=rowLoc.filter({hasText:saveCandidate.entity});await reviewRow.waitFor({state:'visible'});assert.equal(await reviewRow.count(),1);
    assert((await reviewRow.innerText()).includes('Zuordnung prüfen'));assert((await reviewRow.innerText()).includes('Eindeutiger HA-Bereich · Anderes Zonen-Tag'));assert(!(await reviewRow.innerText()).includes('Zuordnungsvorschlag'));
   }else assert(item.entity===saveCandidate.entity&&item.disposition==='suggested'&&item.reasons.includes('unique_area')&&!item.reasons.includes('direct_zone_tag'));
   const candidateButton=choices.filter({hasText:saveCandidate.entity});await candidateButton.waitFor({state:'visible'});assert.equal(await candidateButton.count(),1);
   const beforeSelect=counts();await candidateButton.click();assert.equal(await input.inputValue(),saveCandidate.entity);assert.deepEqual(counts(),beforeSelect);assert.equal(membership.length,2);
   await inspect.click();await prepare.waitFor({state:'visible'});assert.equal(membership.length,3);
   const inspected=membership[2],inspection=results.find(r=>r.record===inspected);
   assert(inspected.sid===activeSocket&&inspection?.success);assert.deepEqual(inspected.keys,['action','anchor','entity','id','type']);assert.equal(inspected.action,'inspect');assert.equal(inspected.anchor,scope.anchor);assert.equal(inspected.entity,saveCandidate.entity);
   const beforeBinding={anchor:scope.anchor,entity:saveCandidate.entity,label:saveCandidate.label,present:false,revision:inspection.membership?.revision};
   assert(typeof beforeBinding.revision==='string'&&/^[a-f0-9]{64}$/.test(beforeBinding.revision));assert.deepEqual(inspection.membership,beforeBinding);
   await prepare.click();await save.waitFor({state:'visible'});assert.equal(membership.length,4);
   const prepared=membership[3],proof=results.find(r=>r.record===prepared);
   assert(prepared.sid===activeSocket&&proof?.success);assert.deepEqual(prepared.keys,['action','anchor','entity','id','present','revision','type']);assert.equal(prepared.action,'preview');assert.equal(prepared.anchor,scope.anchor);assert.equal(prepared.entity,saveCandidate.entity);assert.equal(prepared.present,true);assert.equal(prepared.revision,beforeBinding.revision);
   assert(typeof proof.membership?.preview==='string'&&proof.membership.preview.length===32);assert.deepEqual(proof.membership,{...beforeBinding,desired:true,preview:proof.membership.preview});
   await region.getByText('Vorschau: '+saveCandidate.entity+' · direkten Tag '+saveCandidate.label+' hinzufügen. Andere Tags und Geräte-Zuordnungen bleiben erhalten.',{exact:true}).waitFor();
   assert(!(await region.innerText()).includes(proof.membership.preview));assert.deepEqual(counts(),beforeSelect);await audit('discovery-audit',1);
   let currentProof=proof,saveIndex=4;
   if(sharedReviewSave){
    // Cancel the actual review-only preview without mutation, then create
    // a separate deliberately fresh proof of the same selected membership.
    const cancelledSave=await save.elementHandle();await region.getByRole('button',{name:'Abbrechen',exact:true}).click();
    await region.getByText('Abgebrochen. Nichts geändert.',{exact:true}).waitFor();assert.equal(await save.count(),0);assert.equal(await cancelledSave.evaluate(el=>el.isConnected),false);
    assert.equal(membership.length,4);assert.deepEqual(counts(),beforeSelect);await audit('discovery-audit',1);
    await inspect.click();await prepare.waitFor({state:'visible'});assert.equal(membership.length,5);
    const again=membership[4],againResult=results.find(r=>r.record===again);
    assert(again.sid===activeSocket&&againResult?.success);assert.deepEqual(again.keys,['action','anchor','entity','id','type']);assert.equal(again.action,'inspect');assert.equal(again.anchor,scope.anchor);assert.equal(again.entity,saveCandidate.entity);assert.deepEqual(againResult.membership,beforeBinding);
    await prepare.click();await save.waitFor({state:'visible'});assert.equal(membership.length,6);
    const newPreview=membership[5],newProof=results.find(r=>r.record===newPreview);
    assert(newPreview.sid===activeSocket&&newProof?.success);assert.deepEqual(newPreview.keys,['action','anchor','entity','id','present','revision','type']);assert.equal(newPreview.action,'preview');assert.equal(newPreview.anchor,scope.anchor);assert.equal(newPreview.entity,saveCandidate.entity);assert.equal(newPreview.present,true);assert.equal(newPreview.revision,beforeBinding.revision);
    assert(typeof newProof.membership?.preview==='string'&&newProof.membership.preview.length===32&&newProof.membership.preview!==proof.membership.preview);
    assert.deepEqual(newProof.membership,{...beforeBinding,desired:true,preview:newProof.membership.preview});
    await region.getByText('Vorschau: '+saveCandidate.entity+' · direkten Tag '+saveCandidate.label+' hinzufügen. Andere Tags und Geräte-Zuordnungen bleiben erhalten.',{exact:true}).waitFor();
    assert(!(await region.innerText()).includes(newProof.membership.preview));assert.deepEqual(counts(),beforeSelect);await audit('discovery-audit',1);
    currentProof=newProof;saveIndex=6;
   }
   const beforeSave=counts(),beforeSaveRequest=requests.length,oldSave=await save.elementHandle(),oldSaveView=await discovery.elementHandle();
   await save.click();await waitUntil(()=>membership.length===saveIndex+1&&results.some(r=>r.record===membership[saveIndex])&&watchEvents.some(r=>r.sid===activeSocket&&r.id===freshWatch.watch.id),'actual save result and existing fixed registry invalidation');
   const applied=membership[saveIndex],application=results.find(r=>r.record===applied),invalidation=watchEvents.find(r=>r.sid===activeSocket&&r.id===freshWatch.watch.id);
   assert(applied.sid===activeSocket&&application?.success);assert.deepEqual(applied.keys,['action','anchor','entity','id','present','preview','revision','type']);assert.equal(applied.action,'save');assert.equal(applied.anchor,scope.anchor);assert.equal(applied.entity,saveCandidate.entity);assert.equal(applied.present,true);assert.equal(applied.revision,beforeBinding.revision);assert.equal(applied.preview,currentProof.membership.preview);
   assert.deepEqual(invalidation.event,{invalidated:true});assert(invalidation.order>applied.order&&application.order>applied.order);
   const afterBinding={...beforeBinding,present:true,revision:application.membership?.revision};
   assert(typeof afterBinding.revision==='string'&&/^[a-f0-9]{64}$/.test(afterBinding.revision)&&afterBinding.revision!==beforeBinding.revision);assert.deepEqual(application.membership,afterBinding);
   await discovery.waitFor({state:'detached'});await heading.waitFor();assert.equal(await oldSave.evaluate(el=>el.isConnected),false);assert.equal(await oldSaveView.evaluate(el=>el.isConnected),false);assert.equal(await save.count(),0);
   const neutralStatus=host.locator('[data-ps-section="zone-editor-devices"] [role="status"]');await neutralStatus.waitFor({state:'visible'});assert.equal(await neutralStatus.count(),1);
   const withdrawalText=await neutralStatus.innerText();assert(['Speicherung nicht bestätigt. Bitte Register erneut prüfen, nicht erneut speichern.','Admin-Freigabe nicht bestätigt. Geräte-Zuordnungen bewusst erneut prüfen.'].includes(withdrawalText),'Unexpected post-save authority presentation');

   // Existing successful Save may initiate its one same-anchor confirmation
   // read before the watch notice reaches UI; after observed notice none.
   const automaticConfirmation=requests.slice(beforeSaveRequest).filter(r=>r.type==='pilotsuite_single_action/workspace');
   assert(automaticConfirmation.length<=1);for(const read of automaticConfirmation)assert(read.sid===activeSocket&&read.anchor===scope.anchor&&read.review&&read.options===null&&read.order>application.order&&read.order<invalidation.order);
   assert.equal(watchCount(),beforeSave.watch);assert.equal(discoveryCount(),beforeSave.discovery);assert.equal(counts().workspace,beforeSave.workspace+automaticConfirmation.length);
   await page.waitForTimeout(600);assert.equal(membership.length,saveIndex+1);assert.deepEqual(counts(),{...beforeSave,workspace:beforeSave.workspace+automaticConfirmation.length});assert.deepEqual(unexpected,[]);await audit('discovery-audit',2);await sameSession();
   const readbackWatch=await openWatched();assert.notEqual(readbackWatch.watch.id,freshWatch.watch.id);
   if(sharedReviewSave)assertSharedReviewProjection(readbackWatch.sharedReview,saveCandidate,true);
   await query.fill(saveQuery);assert.equal(discoveryCount(),5);await search.click();const confirmedPage=(await exactPage(6,saveQuery,0)).page;
   assert.equal(confirmedPage.total,1);assert.equal(confirmedPage.items[0].entity,saveCandidate.entity);
   if(sharedReviewSave){
    assertSharedReviewCandidate(confirmedPage.items[0],saveCandidate,true);
    const reviewRow=rowLoc.filter({hasText:saveCandidate.entity});await reviewRow.waitFor({state:'visible'});assert.equal(await reviewRow.count(),1);
    assert((await reviewRow.innerText()).includes('Zuordnung prüfen'));assert((await reviewRow.innerText()).includes('Direktes Zonen-Tag · Eindeutiger HA-Bereich · Anderes Zonen-Tag · Mehrere Zonen-Tags'));assert(!(await reviewRow.innerText()).includes('Direkt zugeordnet'));
   }else{assert.equal(confirmedPage.items[0].disposition,'assigned');assert(confirmedPage.items[0].reasons.includes('direct_zone_tag'));}
   const confirmedChoose=choices.filter({hasText:saveCandidate.entity});await confirmedChoose.waitFor({state:'visible'});const beforeReadback=counts();await confirmedChoose.click();assert.equal(await input.inputValue(),saveCandidate.entity);assert.deepEqual(counts(),beforeReadback);assert.equal(membership.length,saveIndex+1);
   await inspect.click();await region.getByText(saveCandidate.entity+' · '+saveCandidate.label+' ist zugeordnet.',{exact:true}).waitFor();assert.equal(membership.length,saveIndex+2);
   const readback=membership[saveIndex+1],confirmed=results.find(r=>r.record===readback);assert(readback.sid===activeSocket&&confirmed?.success);assert.deepEqual(readback.keys,['action','anchor','entity','id','type']);assert.equal(readback.action,'inspect');assert.equal(readback.anchor,scope.anchor);assert.equal(readback.entity,saveCandidate.entity);assert.deepEqual(confirmed.membership,afterBinding);
   assert.deepEqual(membership.map(r=>r.action),sharedReviewSave?['inspect','preview','inspect','preview','inspect','preview','save','inspect']:['inspect','preview','inspect','preview','save','inspect']);assert.equal(await save.count(),0);assert.deepEqual(counts(),beforeReadback);assert.equal(watchCount(),3);assert.equal(watchEvents.length,2);assert.equal(discoveryCount(),6);assert.deepEqual(unexpected,[]);await audit('discovery-audit',2);await sameSession();
   explicitSaveReceipt={oneNativeSave:true,readbackPresent:true,otherLabelPreservedByActualRegistryAudit:true,identityPreservedByActualRegistryAudit:true,registryOnlyStateAbsenceUnchanged:true,withdrawalText,fixedWatchInvalidation:true,confirmationReadBeforeNotice:automaticConfirmation.length,oldButtonsRetired:true,disposableCleanupOnly:true,
    ...(sharedReviewSave?{reviewOnlyBeforeAndAfter:true,cancelledReviewPreviewNoWrite:true,freshReviewProof:true,otherZoneTagPreservedByActualRegistryAudit:true,sharedAssignmentReadback:true,noMemberOrOriginalBinding:true}:{})};
  }

  console.log('PASS staged native configured discovery UI',JSON.stringify({core:version,width,selectedAnchor:true,stockNativePanel:true,registryCandidates:first.total,firstPage:first.items.length,heldNextPage:oldNext.page.items.length,heldRawReleaseCount:releases,configuredRows:configured.items.length,typedCapabilityAfterWatchAck:true,explicitDiscoveryRequests:discoveryCount(),deliberateWatchRequests:watchCount(),sameExposedRoutedSocket:true,routeAuthCounts:initialCounts,eligibleTextboxOnly:true,untaggedUniqueAreaSuggestion:true,deliberateNativeMembershipInspectPreviewCancel:true,membershipRequests:membership.length,zeroLabelWrites:!saveProbe,explicitSaveReceipt,excludedNoChoose:true,staticConfiguredSourceSubsetOnly:true,rawConfiguredReferenceIdsNotInSourceRows:true,hiddenSourcesAbsent:true,postSetupRegistryEvents:saveProbe?2:1,services:0,historyRequests:0,roleEvents:0,noAutomaticRewatchOrRead:true,heldNextNeverRevived:true,canonicalGates:false,copiedGates:true,scope:'stock_native_UI_staged_only_no_household_Supervisor_unseen_ABA_unload_claim'}));
  await context.close();
 }finally{
  await browser?.close();try{child.stdin.end();}catch{}let timer;const stopped=await Promise.race([exit,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})]);clearTimeout(timer);lines.close();if(!stopped){child.kill();throw Error('Disposable fixture failed to stop');}assert.deepEqual(stopped,{code:0,signal:null});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
