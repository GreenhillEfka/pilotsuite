'use strict';
// Actual stock HA host: owning App 3D-Brain visible regression, no action.
// Supervisor Ingress metadata/transport and actor-attestation HTTP only mocked.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-borrowed-app-host-')),slug='0d79c5e8_pilotsuite';
function start(exe,script,args,prefix){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const out=readline.createInterface({input:child.stdout});
 const wait=(predicate,timeout=150000)=>new Promise((ok,no)=>{
  const clear=()=>{clearTimeout(timer);out.off('line',line);child.off('exit',exit);};
  const exit=()=>{clear();no(Error('fixture exited'));};
  const line=raw=>{if(!raw.startsWith(prefix))return;const payload=JSON.parse(prefix==='PILOTSUITE_PROTOCOL:'?raw.slice(prefix.length):raw);if(predicate(payload)){clear();ok(payload);}};
  const timer=setTimeout(()=>{clear();no(Error('fixture timeout'));},timeout);out.on('line',line);child.once('exit',exit);
 });return {child,wait,ready:wait(row=>!!row.browser||!!row.workspace)};
}
(async()=>{
 const mode=process.env.PROBE_VISUAL_MODE||'warm';assert(['warm','cold'].includes(mode));const cold=mode==='cold';
 let b;const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-sidebar','--native-handoff-app'],'PILOTSUITE_PROTOCOL:'),app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,appURL=new URL(ap.workspace),ingress=appURL.pathname;
  assert.equal(data.version,process.env.PILOTSUITE_EXPECTED_CORE,'exact pinned Core');
  const out=core.wait(row=>row.handoff_panel==='hidden',10000);core.child.stdin.write(JSON.stringify({operation:'handoff_panel',value:'hidden'})+'\n');assert.equal((await out).visible,false);
  if(!cold){const visual=core.wait(row=>row.native_visual_cache_ready===true,10000);core.child.stdin.write('{"operation":"native_visual_cache_ready"}\n');assert.deepEqual(await visual,{native_visual_cache_ready:true});}
  b=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const width=Number(process.env.PROBE_WIDTH||1280);assert([320,1280].includes(width));const c=await b.newContext({viewport:{width,height:900},locale:'en-US',userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Home Assistant/2026.12 Mobile/HomeAssistant, like Safari'}),p=await c.newPage();p.setDefaultTimeout(25000);
  const writes=[],reads=[],auth=[],oauthHTTP=[],childAuthHTTP=[],attests=[],brainAssets=[],pendingWorkspace=new Map(),workspaceReceipts=[],wire=[],tracked=new Map(),topologyReceipts=[];
  const registryTypes=['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'];let currentActor=null,nextSocket=0,preAppAuth=null,appAuthBaseline=null,popups=0;
  p.on('popup',()=>popups++);
  await c.addInitScript(()=>{
   Object.defineProperty(navigator,'locks',{value:undefined,configurable:true});
   const storageOps={read:0,write:0};for(const [method,kind] of [['getItem','read'],['setItem','write'],['removeItem','write']]){const original=Storage.prototype[method];Storage.prototype[method]=function(key,...args){if(typeof key==='string'&&key.startsWith('pilotsuite.brain-anatomy-slots.v1:'))storageOps[kind]++;return original.call(this,key,...args);};}window.fixtureAnatomyStorageOps=()=>({...storageOps});
   const P=WebGLRenderingContext.prototype,clear=P.clear,draw=P.drawElements,frames=new WeakMap();
   P.clear=function(mask){if(this.canvas.classList.contains('brain-anatomy-underlay'))frames.set(this.canvas,[]);return clear.call(this,mask);};
   P.drawElements=function(mode,count,type,offset){const rows=frames.get(this.canvas);if(rows&&rows.length<15)rows.push({mode,count,type,offset});return draw.call(this,mode,count,type,offset);};
   window.fixtureOwningBrainFrame=canvas=>frames.get(canvas);
  });
  await c.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),socketId=++nextSocket;socket.onMessage(raw=>{
    const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
    const batch=Array.isArray(decoded)?decoded:[decoded],forward=[];
    for(const r of batch){let result;
    if(r?.type==='supervisor/ingress/session'&&r.slug===slug)result={session:'fixture-only-session'};
    else if(r?.type==='supervisor/ingress/info'&&r.slug===slug)result={name:'Fixture PilotSuite App',slug,state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
    else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));continue;}
    if(r?.type==='auth')auth.push(socketId); // Never retain token.
    if(r?.type?.startsWith('pilotsuite_single_action/'))reads.push({socketId,type:r.type,anchor:r.anchor??null});
    if(r?.type==='subscribe_events'&&registryTypes.includes(r.event_type)||r?.type==='unsubscribe_events'||r?.type==='auth/current_user'||r?.type==='pilotsuite_single_action/workspace'||r?.type==='pilotsuite_single_action/brain_topology'){
     const req={socketId,id:r.id,type:r.type,event:r.event_type,subscription:r.subscription,anchor:r.anchor??null,keys:Object.keys(r).filter(key=>key!=='id').sort(),order:wire.length};tracked.set(socketId+':'+r.id,req);wire.push({kind:'request',req,order:wire.length});
    }
    if(r?.type==='pilotsuite_single_action/workspace')pendingWorkspace.set(socketId+':'+r.id,{socketId,anchor:r.anchor??null});
    if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
       /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(r?.type??''))writes.push({socketId,type:r.type,domain:r.domain??null,service:r.service??null,entity:r.service_data?.entity_id??r.target?.entity_id??null});
    forward.push(r);}
    if(forward.length===batch.length)server.send(raw);
    else if(forward.length)server.send(JSON.stringify(Array.isArray(decoded)?forward:forward[0]));
   });server.onMessage(raw=>{const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;for(const row of Array.isArray(decoded)?decoded:[decoded]){const k=socketId+':'+row?.id,trackedReq=tracked.get(k);if(trackedReq&&row?.type==='result'){wire.push({kind:'result',req:trackedReq,success:row.success===true,actorMatch:trackedReq.type==='auth/current_user'?row.result?.id===currentActor&&row.result?.is_admin===true:null,order:wire.length});if(trackedReq.type==='pilotsuite_single_action/brain_topology'&&row.success===true)topologyReceipts.push({req:trackedReq,rules:Array.isArray(row.result?.rules)?row.result.rules.map(r=>({name:r.name,entity:r.entity,targets:r.targets})):null});}const req=pendingWorkspace.get(k);if(!req||row?.type!=='result')continue;pendingWorkspace.delete(k);workspaceReceipts.push({...req,success:row.success===true,instance:row.result?.visual_instance_id??null,instancePresent:Object.hasOwn(row.result??{},'visual_instance_id'),mappingPresent:Object.hasOwn(row.result??{},'visual_slot_mapping'),visual:row.result?.visual_id??null,zones:Array.isArray(row.result?.zones)?row.result.zones.map(r=>({anchor:r.anchor,visual_id:r.visual_id})):null});}socket.send(raw);});
  });
  await c.route('**/*',async r=>{
   const request=r.request(),u=new URL(request.url());if(u.origin!==origin)return r.abort();
   if(u.pathname===ingress+'assets/app-panel/brain-v7.js')brainAssets.push(true);
   if(u.pathname==='/auth/token'||u.pathname==='/auth/authorize'){oauthHTTP.push(u.pathname);try{if(request.frame().parentFrame())childAuthHTTP.push(u.pathname);}catch{/* unowned navigation cannot prove child auth; full counts remain strict */}}
   if(u.pathname===ingress+'api/v1/app-host-session'){
    assert.equal(request.method(),'POST');assert.equal(request.headers()['x-pilotsuite-expected-actor'],currentActor);assert.equal(request.postData(),null);assert.equal(u.search,'');
    assert.equal(request.headers()['x-pilotsuite-open-native'],undefined);if(appAuthBaseline===null){assert(preAppAuth);assert.equal(auth.length,preAppAuth.sockets+1,'only normal owning host reload auth');assert.equal(oauthHTTP.length,preAppAuth.http,'no additional OAuth HTTP');assert.deepEqual(childAuthHTTP,[]);appAuthBaseline={sockets:auth.length,http:oauthHTTP.length,socketId:auth.at(-1)};}
    attests.push(true);return r.fulfill({status:200,contentType:'application/json',headers:{'cache-control':'no-store'},body:'{"status":"available"}'});
   }
   if(u.pathname.startsWith(ingress)){
    const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});
   }return r.continue();
  });
  await p.goto(origin+'/profile/general');await p.locator('input[name="username"]').fill(data.browser.username);await p.locator('input[name="password"]').fill(data.browser.password);
  await p.getByRole('button',{name:/^(log in|sign in)$/i}).click();await p.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  currentActor=await p.evaluate(()=>document.querySelector('home-assistant').hass.user.id);preAppAuth={sockets:auth.length,http:oauthHTTP.length};
  await p.goto(origin+'/'+slug);const ha=p.locator('ha-panel-app');await ha.waitFor();const frame=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');
  await frame.locator('body.ps-workspace-ready').waitFor({timeout:60000});const close=frame.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
  const zone=frame.getByRole('button',{name:/^native presence 0/}).first();await zone.waitFor({timeout:60000});
  const panel=frame.locator('#ps-native-workspace ps-zone-action').first();assert(appAuthBaseline&&appAuthBaseline.socketId!==undefined);
  assert.equal(await frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).count(),0);
  assert.deepEqual(await ha.evaluate(app=>{
   const root=document.querySelector('home-assistant'),hass=root.hass;
   window.borrowedHostWitness={root,document,panel:app,connection:hass.connection,socket:hass.connection.socket,actor:hass.user.id,frame:app.shadowRoot.querySelector('iframe')};
   window.borrowedNavEvents=[];window.addEventListener('message',e=>{if(e.data?.type==='home-assistant/navigate')borrowedNavEvents.push(e.data.type);});
   return {visible:hass.panels['pilotsuite-zone']?.show_in_sidebar===true,admin:hass.user.is_admin,open:hass.connection.socket?.readyState===WebSocket.OPEN};
  }),{visible:false,admin:true,open:true});
  const appIdentity=await panel.evaluate(el=>{const w=el.ownerDocument.defaultView;w.borrowedAppWitness={panel:el,document:el.ownerDocument,local:el.ha.connection,actor:el.ha.user.id};return {actor:el.ha.user.id,connected:el.ha.connection.connected,borrowed:el.ha.panelContract.borrowedOriginalOnly,nativeEntry:el.ha.panelContract.nativeEntry,rawHost:el.ha.connection===w.parent.document.querySelector('home-assistant').hass.connection};});
  assert.deepEqual(appIdentity,{actor:currentActor,connected:true,borrowed:true,nativeEntry:false,rawHost:false});
  const sameHost=async()=>{assert(await p.evaluate(()=>{const root=document.querySelector('home-assistant'),w=borrowedHostWitness,app=w.panel;return app.isConnected&&root===w.root&&document===w.document&&root.hass.connection===w.connection&&w.connection.socket===w.socket&&w.socket.readyState===WebSocket.OPEN&&root.hass.user.id===w.actor&&app.shadowRoot.querySelector('iframe')===w.frame&&borrowedNavEvents.length===0;}));assert(await frame.locator('body').evaluate(el=>el.ownerDocument===el.ownerDocument.defaultView.borrowedAppWitness.document));assert.equal(new URL(p.url()).pathname,'/'+slug);assert.equal(popups,0);assert.equal(c.pages().length,1);assert.equal(auth.length,appAuthBaseline.sockets);assert.equal(oauthHTTP.length,appAuthBaseline.http);assert.deepEqual(childAuthHTTP,[]);assert.deepEqual(writes,[]);};
  const menu=frame.getByRole('link',{name:'3D-Brain',exact:true});if(!await menu.isVisible())await frame.getByRole('button',{name:'Menü öffnen',exact:true}).click();assert.equal(await menu.count(),1);await menu.click();
  const blocked=frame.locator('#ps-native-workspace [data-ps-native-unavailable]'),brain=frame.locator('#ps-native-workspace .brain-panel');
  const outcome=await Promise.race([blocked.waitFor({state:'visible',timeout:20000}).then(()=> 'neutral'),brain.getByRole('heading',{name:'Karte aller Habituszonen',exact:true}).waitFor({state:'visible',timeout:20000}).then(()=> 'brain')]);
  await sameHost();
  if(outcome==='neutral'){
   assert.equal(await blocked.count(),1);assert.equal(await blocked.getAttribute('role'),'status');
   assert.equal(await blocked.textContent(),'Die native PilotSuite-Anbindung für diese Ansicht ist derzeit nicht bestätigt. Ob die Home-Assistant-Sitzung oder die Integration die Ursache ist, lässt sich hier nicht feststellen.');
   const support=frame.locator('#ps-native-workspace [data-ps-native-unavailable-actions]');
   assert.equal(await support.getByRole('link',{name:'PilotSuite & Verbindung',exact:true}).getAttribute('href'),'#ps-config');
   assert.equal(await support.getByRole('link',{name:'Version und Update',exact:true}).getAttribute('href'),'maintenance#maintenance-updates');
   assert.equal(await brain.count(),0);assert.equal(brainAssets.length,0);assert.equal(await frame.locator('body').evaluate(el=>el.ownerDocument.defaultView.location.hash),'#ps-native-brain');
   console.log('ACTUAL owning App Brain route neutral (same existing stock host, zero Brain-module requests, no new login/popup/write)');
   assert.fail('User-visible 3D-Brain route must display the actual map, not an unavailable receipt');
  }
  assert.equal(await brain.count(),1);assert(brainAssets.length>=1);
  assert(await panel.evaluate((el,actor)=>{const w=el.ownerDocument.defaultView.borrowedAppWitness;return w.panel===el&&w.document===el.ownerDocument&&w.local===el.ha.connection&&w.actor===actor&&el.ha.user.id===actor&&el.ha.connection.connected===true;},currentActor));
  const overview=workspaceReceipts.filter(row=>row.anchor===null&&row.success).at(-1);assert(overview&&overview.socketId===appAuthBaseline.socketId&&overview.zones?.length===13);assert.deepEqual(overview.zones.map(r=>[r.anchor,r.visual_id]).sort(),data.native.map(r=>[r.anchor,r.visual_id]).sort());
  if(cold)assert(!overview.instancePresent&&!overview.mappingPresent,'cold actual stock has no completed instance or shared mapping');else assert(overview.instancePresent&&/^[a-f0-9]{64}$/.test(overview.instance??''));
  console.log('PASS actual owning Brain normal menu visible; '+mode+' exact current stock roster');
  const segments=JSON.parse(fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action/brain-anatomy-segments-v1.json'),'utf8'));
  const canvas=brain.locator('canvas.brain-anatomy-underlay');await canvas.waitFor({state:'visible',timeout:30000});
  const actualFrame=async n=>canvas.evaluate((el,n)=>new Promise((resolve,reject)=>{const end=performance.now()+12000;const poll=()=>{const rows=el.ownerDocument.defaultView.fixtureOwningBrainFrame(el);if(rows?.length===n&&!el.hidden)return resolve(rows);if(performance.now()>end)return reject(Error('actual visible Brain frame unavailable; draws='+((Array.isArray(rows)&&rows.length<=15)?rows.length:'none')+'; hidden='+Boolean(el.hidden)+'; anchored='+Boolean(el.closest('[data-anatomy-underlay]'))));requestAnimationFrame(poll);};poll();}),n);
  const all=await actualFrame(14);assert.deepEqual(all.map(r=>[r.mode,r.type,r.count,r.offset]),segments.map(r=>[4,5123,r.count,r.start*2]));
  const swatches=await brain.locator('.brain-overview-swatch[data-zone-key] circle').evaluateAll(nodes=>nodes.map(el=>[el.parentNode.dataset.zoneKey,el.getAttribute('fill')]));assert.equal(swatches.length,13);assert.equal(new Set(swatches.map(row=>row[1])).size,13);assert.deepEqual(swatches.map(row=>row[0]).sort(),data.native.map(r=>r.anchor).sort());assert(swatches.every(row=>segments.slice(0,13).some(segment=>segment.color===row[1])));
  assert.equal(reads.filter(r=>r.type==='pilotsuite_single_action/brain_overview_active_paths').length,0);assert.equal(reads.filter(r=>r.type==='pilotsuite_single_action/brain_topology').length,0);
  const anchor=data.native[0].anchor,color=swatches.find(row=>row[0]===anchor)[1],segment=segments.find(row=>row.color===color),start=reads.length,selectedWire=wire.length,selectedAttests=attests.length;
  await brain.getByRole('button',{name:'In native presence 0 zoomen',exact:true}).click();await brain.getByRole('heading',{name:'Zonenkarte: native presence 0',exact:true}).waitFor();
  assert.deepEqual((await actualFrame(1)).map(r=>[r.mode,r.type,r.count,r.offset]),[[4,5123,segment.count,segment.start*2]]);
  const selected=workspaceReceipts.filter(row=>row.anchor===anchor&&row.success).at(-1);assert(selected&&selected.socketId===appAuthBaseline.socketId&&selected.instance===overview.instance&&selected.visual===data.native[0].visual_id);
  const scope=reads.slice(start);assert.equal(scope.filter(r=>r.type==='pilotsuite_single_action/workspace'&&r.anchor===anchor).length,1);assert.equal(scope.filter(r=>r.type==='pilotsuite_single_action/brain_topology'&&r.anchor===anchor).length,1);assert(scope.every(r=>r.socketId===appAuthBaseline.socketId&&r.anchor===anchor&&['pilotsuite_single_action/workspace','pilotsuite_single_action/brain_topology','pilotsuite_single_action/brain_runs'].includes(r.type)));assert.equal(scope.length,2,'exact passive typed pair only');if(cold)assert(!selected.instancePresent&&!selected.mappingPresent);
  const selectedStage=wire.slice(selectedWire),lease=selectedStage.filter(x=>x.kind==='request'&&x.req.type==='subscribe_events');
  assert.equal(lease.length,4);assert.deepEqual(lease.map(x=>x.req.event).sort(),registryTypes.slice().sort());
  assert(lease.every(x=>x.req.socketId===appAuthBaseline.socketId));assert.equal(new Set(lease.map(x=>x.req.id)).size,4);
  const pair=selectedStage.filter(x=>x.kind==='request'&&['pilotsuite_single_action/workspace','pilotsuite_single_action/brain_topology'].includes(x.req.type));
  assert.equal(pair.length,2);const ws=pair.find(x=>x.req.type.endsWith('/workspace')),topo=pair.find(x=>x.req.type.endsWith('/brain_topology'));
  assert.deepEqual(ws.req.keys,['anchor','include_device_scope','include_rule_parameters','type']);assert.deepEqual(topo.req.keys,['anchor','type']);
  const actorProof=selectedStage.filter(x=>x.kind==='result'&&x.req.type==='auth/current_user'&&x.req.socketId===appAuthBaseline.socketId);
  assert.equal(actorProof.length,1);assert(actorProof[0].success&&actorProof[0].actorMatch);assert.equal(attests.length,selectedAttests+1);
  assert(lease.every(x=>selectedStage.some(y=>y.kind==='result'&&y.req===x.req&&y.success&&y.order<actorProof[0].order)));
  assert(pair.every(x=>x.req.socketId===appAuthBaseline.socketId&&x.req.anchor===anchor&&x.order>actorProof[0].order&&selectedStage.some(y=>y.kind==='result'&&y.req===x.req&&y.success)));
  const graph=topologyReceipts.find(row=>row.req===topo.req);assert(graph&&Array.isArray(graph.rules)&&graph.rules.length>0&&graph.rules.some(r=>r.name==='Pilot Native Topology Fixture'));
  const light=data.native[0].light,foreign=data.native[1].light;assert.notEqual(light,foreign);
  const inventory=brain.locator('[data-brain-complete-inventory]');await inventory.waitFor({state:'visible'});assert.equal(await inventory.count(),1);
  if(!await inventory.evaluate(el=>el.open))await inventory.locator('summary').click();
  const row=inventory.locator('[data-brain-inventory-entity="'+light+'"]'),next=inventory.getByRole('button',{name:'Weitere Entitäten',exact:true});
  for(let page=0;!(await row.count())&&page<3;page++){assert.equal(await next.count(),1);assert(await next.isVisible()&&await next.isEnabled());assert.equal(await inventory.locator('[data-brain-inventory-entity]').count(),128);await next.click();}
  await row.waitFor({state:'visible'});assert.equal(await row.count(),1);assert.equal(await inventory.locator('[data-brain-inventory-entity="'+foreign+'"]').count(),0);
  const original=row.getByRole('button',{name:/Entitätsdetails öffnen$/});await original.waitFor({state:'visible'});assert.equal(await original.count(),1);assert(await original.isEnabled());
  const before=reads.length,beforeAttest=attests.length,beforeWire=wire.length;
  await original.click();const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');await dialog.waitFor({state:'attached'});
  await p.waitForFunction(id=>{const el=document.querySelector('home-assistant')?.shadowRoot?.querySelector('ha-more-info-dialog');return el&&(el._entityId??el.entityId)===id&&!!el.shadowRoot?.querySelector('ha-adaptive-dialog[open]');},light);
  assert.equal(await modal.evaluate(el=>el._entityId??el.entityId),light);assert.equal(reads.length,before);assert.equal(attests.length,beforeAttest+1);
  const originalActor=wire.slice(beforeWire).filter(x=>x.kind==='result'&&x.req.type==='auth/current_user');assert.equal(originalActor.length,1);assert(originalActor[0].success&&originalActor[0].actorMatch&&originalActor[0].req.socketId===appAuthBaseline.socketId);
  const settingsLabel=await p.evaluate(()=>document.querySelector('home-assistant').hass.localize('ui.dialogs.more_info_control.settings'));assert(settingsLabel);
  const settings=modal.getByRole('button',{name:settingsLabel,exact:true}).filter({visible:true});await settings.waitFor();assert.equal(await settings.count(),1);const settingsWire=wire.length;await settings.click();
  const editor=modal.locator('ha-more-info-settings entity-registry-settings entity-registry-settings-editor');await editor.waitFor({state:'visible'});assert.equal(await editor.evaluate(el=>el.entry?.entity_id),light);
  const nameHost=editor.locator('ha-input.name'),input=nameHost.locator('wa-input input');await input.waitFor({state:'visible'});assert.equal(await input.count(),1);assert(await input.isEditable());
  const originalEntry=await editor.evaluate(el=>({entity:el.entry.entity_id,name:el.entry.name})),name=await input.inputValue();
  const fieldValue=value=>nameHost.evaluate((el,v)=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.value===v?resolve():Date.now()>end?reject(Error('stock editor value not confirmed')):setTimeout(poll,20);poll();}),value);
  await input.fill(name+' fixture unsaved');assert.equal(await input.inputValue(),name+' fixture unsaved');await fieldValue(name+' fixture unsaved');await input.fill(name);assert.equal(await input.inputValue(),name);await fieldValue(name);assert.deepEqual(await editor.evaluate(el=>({entity:el.entry.entity_id,name:el.entry.name})),originalEntry);
  await modal.locator('ha-icon-button-prev[slot=headerNavigationIcon]').click();await modal.locator('ha-more-info-info').waitFor({state:'visible'});await editor.waitFor({state:'detached'});
  const closeOriginal=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true});await closeOriginal.waitFor();assert.equal(await closeOriginal.count(),1);await closeOriginal.click();await dialog.waitFor({state:'detached'});
  await p.waitForFunction(()=>!location.search.includes('more-info-entity-id')&&!history.state?.dialog);
  await original.evaluate(el=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.getRootNode().activeElement===el?resolve():Date.now()>end?reject(Error('exact direct Brain Original opener focus not restored')):setTimeout(poll,20);poll();}));
  // Stock HA settings lazily installs one label-registry observer of its
  // own. It is not the selected PilotSuite four-event lease and must retire
  // on the same physical socket before the selected lease is retired.
  const selectedIds=lease.map(x=>x.req.id),stockWatches=()=>wire.slice(settingsWire).filter(x=>x.kind==='request'&&x.req.type==='subscribe_events');
  const stockDeadline=Date.now()+15000;
  while(stockWatches().length===0){if(Date.now()>stockDeadline)throw Error('stock settings label observer missing');await new Promise(resolve=>setTimeout(resolve,25));}
  const stock=stockWatches();assert.equal(stock.length,1);const stockId=stock[0].req.id;
  assert.equal(stock[0].req.event,'label_registry_updated');assert.equal(stock[0].req.socketId,appAuthBaseline.socketId);assert(!selectedIds.includes(stockId));
  const stockAck=()=>wire.find(x=>x.kind==='result'&&x.req===stock[0].req&&x.success);
  const stockStop=()=>wire.find(x=>x.kind==='result'&&x.req.type==='unsubscribe_events'&&x.req.subscription===stockId&&x.req.socketId===appAuthBaseline.socketId&&x.success);
  while(!stockAck()||!stockStop()){if(Date.now()>stockDeadline)throw Error('stock settings label observer ACK or unsubscribe missing');await new Promise(resolve=>setTimeout(resolve,25));}
  assert(stockStop().order>stockAck().order);assert.equal(wire.filter(x=>x.kind==='request'&&x.req.type==='unsubscribe_events'&&x.req.subscription===stockId&&x.req.socketId===appAuthBaseline.socketId).length,1);
  assert.equal(wire.slice(selectedWire).filter(x=>x.kind==='request'&&x.req.type==='subscribe_events').length,5);
  assert.equal(stockWatches().length,1);assert(!wire.slice(selectedWire).some(x=>x.kind==='request'&&x.req.type==='unsubscribe_events'&&selectedIds.includes(x.req.subscription)&&x.req.socketId===appAuthBaseline.socketId));
  assert.equal(reads.length,before);assert.equal(attests.length,beforeAttest+1);await sameHost();
  console.log('PASS actual owning selected Brain exact four stock registry ACK + single actor/typed pair; real stock Original/editable name unsaved restore/Back/focus, independent stock label observer ACK retired, no extra native read or command');
  await brain.getByRole('button',{name:'Gesamtübersicht',exact:true}).press('Enter');await brain.getByRole('heading',{name:'Karte aller Habituszonen',exact:true}).waitFor();assert.deepEqual((await actualFrame(14)).map(r=>[r.mode,r.type,r.count,r.offset]),all.map(r=>[r.mode,r.type,r.count,r.offset]));
  const retired=lease.map(x=>x.req.id),until=Date.now()+5000;
  while(!retired.every(id=>wire.some(x=>x.kind==='result'&&x.req.type==='unsubscribe_events'&&x.req.subscription===id&&x.req.socketId===appAuthBaseline.socketId&&x.success))){if(Date.now()>until)throw Error('exact four physical registry unsubscribe ACKs missing on overview return');await new Promise(resolve=>setTimeout(resolve,25));}
  assert(retired.every(id=>wire.filter(x=>x.kind==='request'&&x.req.type==='unsubscribe_events'&&x.req.subscription===id&&x.req.socketId===appAuthBaseline.socketId).length===1));
  await sameHost();if(cold){assert.deepEqual(await frame.locator('body').evaluate(el=>el.ownerDocument.defaultView.fixtureAnatomyStorageOps()),{read:0,write:0});assert(workspaceReceipts.filter(row=>row.success).every(row=>!row.instancePresent&&!row.mappingPresent));}assert.equal(reads.filter(r=>r.type==='pilotsuite_single_action/brain_overview_active_paths').length,0);const audit=core.wait(row=>row.borrowed_original_light_audit===true,10000);core.child.stdin.write('{"operation":"borrowed_original_light_audit"}\n');assert.equal((await audit).calls,0);
  console.log('PASS actual owning stock App '+width+' ordinary 3D-Brain menu '+mode+' → 13 named real GL segments → exact selected segment → overview, same doc/actor/socket, no aggregate gate, no new login/popup/write');await c.close();
 }finally{const failures=[];try{await b?.close();}catch(err){failures.push(err);}for(const f of [core,app]){try{if(f.child.exitCode===null&&f.child.signalCode===null){const exited=new Promise(ok=>f.child.once('exit',ok));f.child.stdin.end();const timer=setTimeout(()=>f.child.kill('SIGKILL'),15000);try{await exited;}finally{clearTimeout(timer);}}assert.equal(f.child.exitCode,0);}catch(err){failures.push(err);}}fs.rmSync(tmp,{recursive:true,force:true});if(failures.length)throw new AggregateError(failures,'disposable cleanup failed');}
})().catch(err=>{console.error(err);process.exitCode=1;});
