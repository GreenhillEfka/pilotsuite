'use strict';
// Actual stock Core + original HA host. Supervisor Ingress metadata and
// trusted-peer boundary are test-only simulations, never a deployment proof.
const assert=require('node:assert/strict');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path');
const root=path.resolve(__dirname,'..'),prefix='PILOTSUITE_PROTOCOL:',width=Number(process.env.PROBE_WIDTH||1280);
function start(exe,script,prefix=''){
 const child=spawn(exe,[script],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const queue=[],waiters=[];
 readline.createInterface({input:child.stdout}).on('line',line=>{
  if(prefix&&!line.startsWith(prefix)||!prefix&&!line.startsWith('{'))return;
  let data;try{data=JSON.parse(line.slice(prefix.length));}catch{return;}
  const waiter=waiters.shift();if(waiter)waiter(data);else queue.push(data);
 });
 return {child,send:value=>child.stdin.write(JSON.stringify(value)+'\n'),receive:(ms=120000)=>queue.length?Promise.resolve(queue.shift()):new Promise((resolve,reject)=>{
  const deadline=setTimeout(()=>reject(Error('fixture receipt timed out')),ms);
  waiters.push(data=>{clearTimeout(deadline);resolve(data);});
  child.once('exit',()=>{clearTimeout(deadline);reject(Error('fixture exited'));});
 })};
}
async function stop(f){if(!f)return;f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}
(async()=>{
 let b,core,app,stage='setup';
 try{
  core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/app_direct_core_fixture.py',prefix);
  const data=await core.receive();assert.equal(data.native_absent,true);
  const origin='http://127.0.0.1:'+data.port;
  app=start(process.env.PYTHON,'scripts/app_direct_stock_app_fixture.py');
  app.send(Object.fromEntries(['port','owner','token','area','temperature','anchor','light'].map(k=>[k,data[k]])));
  const ap=await app.receive(),appURL=new URL(ap.workspace),ingress=appURL.pathname;
  b=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const c=await b.newContext({viewport:{width,height:900},locale:'en-US',userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Home Assistant/2026.12 Mobile/HomeAssistant, like Safari'}),p=await c.newPage();p.setDefaultTimeout(25000);
  let liveActor=null,afterLogin=false,afterAppReady=false,popups=0,authRequests=0,custom=[],customResults=[],writes=[],inventory=null,inventoryReads=0,historyReads=0,mocks=[];
  c.on('page',page=>{if(page!==p&&afterLogin)popups++;});
  const httpEvidence=[],consoleEvidence={typeError:0,referenceError:0,otherError:0,failedHostCheck:0};
  p.on('pageerror',error=>{const key=error.name==='TypeError'?'typeError':error.name==='ReferenceError'?'referenceError':'otherError';consoleEvidence[key]++;});

  await c.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),pending=new Map();
   server.onMessage(raw=>{
    let decoded;try{decoded=typeof raw==='string'?JSON.parse(raw):null;}catch{}
    for(const row of Array.isArray(decoded)?decoded:[decoded])if(row?.type==='result'&&pending.has(row.id)){customResults.push({type:pending.get(row.id),success:row.success,code:row.error?.code});pending.delete(row.id);}
    socket.send(raw);
   });
   socket.onMessage(raw=>{
    let r;try{r=typeof raw==='string'?JSON.parse(raw):null;}catch{}
    let result;
    if(r?.type==='supervisor/ingress/session'&&r.slug==='0d79c5e8_pilotsuite')result={session:'fixture-only-session'};
    else if(r?.type==='supervisor/ingress/info'&&r.slug==='0d79c5e8_pilotsuite')result={name:'Fixture PilotSuite App',slug:'0d79c5e8_pilotsuite',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
    else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){mocks.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
    if(afterLogin&&typeof r?.type==='string'){
     if(r.type.startsWith('pilotsuite_single_action/')){custom.push({type:r.type,selected:Object.hasOwn(r,'anchor')});pending.set(r.id,r.type);}
     if(r.type==='call_service'||/^config\/(?:entity|label|device|area)_registry\/(?:create|update|delete|remove)$/.test(r.type))writes.push(r.type);
    }
    server.send(raw);
   });
  });
  await c.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url());
   if(u.origin!==origin)return r.abort();
   if(afterLogin&&u.pathname.startsWith('/auth/')){
    let appInitiated=false;try{appInitiated=new URL(req.frame().url()).pathname.startsWith(ingress);}catch{}
    if(afterAppReady||appInitiated)authRequests++;
   }
   if(!u.pathname.startsWith(ingress))return r.continue();
   if(liveActor!==data.owner)return r.abort();
   if(u.pathname.startsWith(ingress+'api/v1/')&&['app-host-session','habitus-inventory','history'].includes(u.pathname.split('/').at(-1))){
    const current=await p.evaluate(()=>{const h=document.querySelector('home-assistant')?.hass;return {actor:h?.user?.id,admin:h?.user?.is_admin,connected:h?.connection?.connected===true};});
    if(current.actor!==data.owner||current.admin!==true||!current.connected){consoleEvidence.failedHostCheck++;return r.abort();}
   }
   const headers={'X-Fixture-Verified-Owner':liveActor};
   for(const key of ['x-pilotsuite-expected-actor','sec-fetch-site','content-type','x-pilotsuite-session-handoff']){
    const value=req.headers()[key];if(value!==undefined)headers[key]=value;
   }
   const response=await fetch(appURL.origin+u.pathname+u.search,{method:req.method(),headers,body:req.postDataBuffer()??undefined,redirect:'manual'});
   const returned=Object.fromEntries(response.headers);delete returned['content-encoding'];delete returned['content-length'];
   const body=Buffer.from(await response.arrayBuffer());
   if(u.pathname===ingress+'api/v1/app-host-session'){
    let doc;try{doc=JSON.parse(body);}catch{}
    httpEvidence.push({kind:'attestation',status:response.status,receipt:['available','unavailable'].includes(doc?.status)?doc.status:'other'});
   }
   if(u.pathname===ingress+'api/v1/habitus-inventory'){
    inventoryReads++;if(response.ok)inventory=JSON.parse(body);
    let doc;try{doc=JSON.parse(body);}catch{}
    httpEvidence.push({kind:'inventory',status:response.status,receipt:['current','label_missing','limit_exceeded','unavailable','lab_snapshot','lab_snapshot_unavailable'].includes(doc?.source_status)?doc.source_status:doc?.error==='authority_unavailable'?'authority_unavailable':'other',total:Number.isSafeInteger(doc?.total)?doc.total:null});
   }
   if(u.pathname===ingress+'api/v1/zones/'+ap.zone_id+'/history')historyReads++;
   return r.fulfill({status:response.status,headers:returned,body});
  });
  stage='one-stock-owner-login';
  await p.goto(origin+'/profile/general');
  await p.locator('input[name="username"]').fill(data.browser.username);
  await p.locator('input[name="password"]').fill(data.browser.password);
  const loginResponse=p.waitForResponse(r=>r.request().method()==='POST'&&/\/auth\/login_flow\//.test(new URL(r.url()).pathname));
  await p.getByRole('button',{name:/^(log in|sign in)$/i}).click();
  assert.equal((await (await loginResponse).json()).type,'create_entry');
  await p.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  liveActor=await p.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert.equal(liveActor,data.owner);afterLogin=true;
  const stock=await p.evaluate(async()=>{
   const h=document.querySelector('home-assistant').hass;
   const panels=await h.connection.sendMessagePromise({type:'get_panels'});
   return {nativeAbsent:!Object.hasOwn(panels,'pilotsuite-zone'),componentAbsent:!h.config.components.includes('pilotsuite_single_action'),actor:h.user.id};
  });
  assert.deepEqual(stock,{nativeAbsent:true,componentAbsent:true,actor:data.owner});
  await p.goto(origin+'/0d79c5e8_pilotsuite');
  const ha=p.locator('ha-panel-app');await ha.waitFor();
  const frame=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');await frame.locator('body.ps-workspace-ready').waitFor({timeout:60000});
  assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);afterAppReady=true;
  const close=frame.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
  stage='direct-app-cockpit';
  const branch=frame.locator('.ps-habitus-branch[data-anchor-id="'+data.anchor+'"]');
  async function cockpitEvidence(){return frame.locator('body').evaluate((body,{anchor,ingress})=>{
    const d=body.ownerDocument,w=d.defaultView,branch=d.querySelector('.ps-habitus-branch[data-anchor-id="'+anchor+'"]'),secondary=d.querySelector('[data-ps-inventory-secondary]'),
      cockpit=d.querySelector('#ps-cockpit'),native=d.querySelector('#ps-native-workspace'),inventory=d.querySelector('#ps-habitus-inventory'),status=inventory?.querySelector('[role=status]')?.textContent??'';
    const visible=el=>!!el&&el.getClientRects().length>0,notice=d.querySelector('#ps-notice'),
      noticeText=notice?.textContent??'',retry=[...native?.querySelectorAll('button')??[]].find(b=>b.textContent==='Zur App-Zonenübersicht');
    return {notice:!visible(notice)?'hidden':noticeText==='Offene Änderungen zuerst speichern oder abbrechen.'?'dirty_block':noticeText?'other':'empty',
      retryVisible:visible(retry),fallbackPreparing:native?.textContent.includes('Die vorhandenen App-Daten werden vorbereitet.')===true,pathMatches:w.location.pathname===ingress,hash:['#ps-cockpit','#ps-native-zones'].includes(w.location.hash)?w.location.hash:'other',
      cockpitVisible:visible(cockpit),nativeVisible:visible(native),branchAttached:!!branch,branchVisible:visible(branch),secondaryPresent:!!secondary,secondaryOpen:secondary?.open??null,
      inventoryVisible:visible(inventory),inventoryStatus:/^\d+ Habituszonen$/.test(status)?'zone_count':status.startsWith('Habitus-Bestand wird gelesen')?'pending':status.startsWith('HA-Bestand nicht lesbar')?'unreadable':status.startsWith('Habitus-Quelllabel fehlt')?'label_missing':status?'other':'empty',
      nativeStatus:native?.textContent.includes('Home-Assistant-Verbindung wird geprüft')?'pending':native?.textContent.includes('nicht verbunden')?'disconnected':native?.textContent.includes('nicht bestätigt')?'unconfirmed':'other'};
   },{anchor:data.anchor,ingress}).catch(()=>({unavailable:true}));}
  const receipt=async()=>{const dom=await cockpitEvidence();console.log('DIRECT_STOCK_DIAGNOSTIC '+JSON.stringify({dom,httpEvidence,custom,customResults,consoleEvidence,popups,authRequests}));return dom;};
  try{await branch.waitFor({state:'attached',timeout:60000});await receipt();}catch(error){await receipt();throw error;}
  // Primary room tile is the actual user-facing navigation. Do not open the
  // separate existing secondary diagnostic disclosure just to find a row.
  const secondary=frame.locator('[data-ps-inventory-secondary]');
  assert.equal(await secondary.count(),1);assert.equal(await secondary.evaluate(el=>el.open),false);
  const rooms=frame.locator('.ps-rooms'),tile=rooms.locator('.ps-room-tile[data-room="'+data.anchor+'"]');
  await tile.waitFor({state:'visible'});assert.equal(await tile.count(),1);
  const readsBeforeSelection=inventoryReads;assert.equal(readsBeforeSelection,1);
  await tile.click();assert.equal(await tile.getAttribute('aria-current'),'true');
  assert.equal(await rooms.getAttribute('data-chosen'),data.anchor);
  const primaryInventory=rooms.locator('.ps-room-inventory');
  await primaryInventory.waitFor({state:'visible'});assert.equal(await primaryInventory.evaluate(el=>el.open),true);
  assert.equal(inventoryReads,readsBeforeSelection);assert.equal(await secondary.evaluate(el=>el.open),false);

  // Direct automatic fallback, not a fixture-injected hash or forced UI.
  assert.equal(await branch.evaluate(el=>el.ownerDocument.location.hash),'#ps-cockpit');
  assert.equal(inventoryReads,1);assert.equal(inventory?.source_status,'current');assert.equal(inventory.native_readings,true);
  const rows=inventory.items.filter(row=>row.anchor_id===data.anchor);assert.equal(rows.length,1);
  const [zone]=rows;assert.equal(zone.native_anchor_valid,true);
  const projected=zone.physical_inventory.entities;
  for(const [entity,value] of [[data.light,'off'],[data.temperature,'18.75']]){
   const exact=projected.filter(row=>row.id===entity);assert.equal(exact.length,1);assert.equal(exact[0].reading.state,value);
   assert(exact[0].relations.some(r=>r.kind==='native_membership'));
  }
  assert.equal(await frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).count(),0);
  const prior=await rooms.evaluate(el=>{
   const w=el.ownerDocument.defaultView,host=w.parent.document.querySelector('home-assistant');
   w.directFixtureWitness={document:w.document,parentDocument:w.parent.document,frame:w.frameElement,host,connection:host.hass.connection,socket:host.hass.connection.socket,actor:host.hass.user.id};
   return {path:w.parent.location.pathname,url:w.parent.location.href};
  });
  stage='original-stock-entity-primary';
  const member=primaryInventory.locator('.ps-room-item[data-member="'+data.light+'"]');
  const original=member.getByRole('button',{name:'Home-Assistant-Original: Direct Fixture Light',exact:true});
  await original.waitFor({state:'visible'});assert.equal(await original.count(),1);assert.equal(await rooms.getByRole('button',{name:'Home-Assistant-Original: Direct Fixture Light',exact:true}).filter({visible:true}).count(),1);
  const geometry=await original.evaluate(el=>{
   const row=el.closest('.ps-room-item'),a=el.getBoundingClientRect(),r=row.getBoundingClientRect(),doc=el.ownerDocument;
   return {positive:a.width>0&&a.height>0,inside:a.left>=r.left-1&&a.right<=r.right+1&&a.top>=r.top-1&&a.bottom<=r.bottom+1,
    noHorizontalOverflow:doc.documentElement.scrollWidth<=doc.documentElement.clientWidth+1};
  });
  assert.deepEqual(geometry,{positive:true,inside:true,noHorizontalOverflow:true});
  assert.equal(await secondary.evaluate(el=>el.open),false);await original.click();
  const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
  await dialog.waitFor({state:'attached'});assert.equal(await modal.evaluate(el=>el._entityId??el.entityId),data.light);
  const settingsLabel=await p.evaluate(()=>document.querySelector('home-assistant').hass.localize('ui.dialogs.more_info_control.settings'));assert(settingsLabel);
  const settings=modal.getByRole('button',{name:settingsLabel,exact:true}).filter({visible:true});await settings.waitFor();assert.equal(await settings.count(),1);
  assert.equal(await frame.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true}).count(),0);
  await settings.click();
  const editor=modal.locator('ha-more-info-settings entity-registry-settings entity-registry-settings-editor');
  await editor.waitFor({state:'visible'});assert.equal(await editor.evaluate(el=>el.entry?.entity_id),data.light);
  const nameInput=editor.locator('ha-input.name'),field=nameInput.locator('wa-input input');await field.waitFor({state:'visible'});
  assert.equal(await field.count(),1);assert(await field.isEditable());
  const originalEntry=await editor.evaluate(el=>({entity:el.entry?.entity_id,name:el.entry?.name}));
  const priorName=await field.inputValue(),temporaryName=priorName+' fixture unsaved';
  await field.fill(temporaryName);assert.equal(await field.inputValue(),temporaryName);
  await nameInput.evaluate((el,value)=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.value===value?resolve():Date.now()>end?reject(Error('stock editor did not reflect unsaved input')):setTimeout(poll,20);poll();}),temporaryName);
  await field.fill(priorName);assert.equal(await field.inputValue(),priorName);
  await nameInput.evaluate((el,value)=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.value===value?resolve():Date.now()>end?reject(Error('stock editor did not restore original input')):setTimeout(poll,20);poll();}),priorName);
  assert.deepEqual(await editor.evaluate(el=>({entity:el.entry?.entity_id,name:el.entry?.name})),originalEntry);
  await modal.locator('ha-icon-button-prev[slot=headerNavigationIcon]').click();await modal.locator('ha-more-info-info').waitFor({state:'visible'});await editor.waitFor({state:'detached'});
  const nativeClose=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();
  await nativeClose.waitFor({state:'visible'});await nativeClose.click();await dialog.waitFor({state:'detached'});
  await p.waitForURL(prior.url);
  await original.evaluate(el=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.getRootNode().activeElement===el?resolve():Date.now()>end?reject(Error('Original opener focus not restored')):setTimeout(poll,20);poll();}));
  assert.equal(await rooms.evaluate(el=>{
   const w=el.ownerDocument.defaultView,v=w.directFixtureWitness,host=w.parent.document.querySelector('home-assistant');
   return v.document===w.document&&v.parentDocument===w.parent.document&&v.frame===w.frameElement&&v.host===host&&v.connection===host.hass.connection&&v.socket===host.hass.connection.socket&&v.socket?.readyState===1&&v.actor===host.hass.user.id&&host.hass.connection.connected===true;
  }),true);
  stage='existing-recorder-route';
  // Deliberate direct API read via this actual App (not a UI-chart claim).
  const history=await rooms.evaluate(async(el,{zid,revision,start,end})=>{
   const w=el.ownerDocument.defaultView,r=await w.fetch('api/v1/zones/'+encodeURIComponent(zid)+'/history',{
    method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({start,end,mode:'states',revision})});
   return {status:r.status,body:await r.json()};
  },{zid:ap.zone_id,revision:ap.revision,start:data.start,end:data.end});
  assert.equal(history.status,200);assert.equal(history.body.zone_id,ap.zone_id);assert.equal(history.body.revision,ap.revision);
  assert.equal(history.body.activity,null);assert.equal(history.body.raw_activation_count,null);
  assert.equal(history.body.trends.basis,'sampled_recorded_states');
  const [source]=history.body.trends.sources;assert.equal(history.body.trends.sources.length,1);
  assert.equal(source.entity_id,data.temperature);assert.equal(source.unit,'°C');assert(source.record_count>=3);
  assert.equal(historyReads,1);
  stage='audit';
  assert.equal(authRequests,0);assert.equal(popups,0);assert.equal(c.pages().length,1);assert.equal(new URL(p.url()).pathname,prior.path);
  assert.deepEqual(writes,[]);
  // Stock without the component can receive at most the initial existing
  // capability diagnostics and must never issue a native write/selected read.
  const probes=['pilotsuite_single_action/workspace','pilotsuite_single_action/workspace_diagnostics'];
  assert.deepEqual(custom.map(row=>row.type).sort(),probes);assert(custom.every(row=>!row.selected));
  assert.deepEqual(customResults.map(row=>row.type).sort(),probes);assert(customResults.every(row=>row.success===false&&row.code==='unknown_command'));
  app.send({operation:'audit'});const aa=await app.receive(5000);
  assert.equal(aa.audit.history,1);assert.equal(aa.audit.inventory,inventoryReads);assert.equal(aa.audit.owner_checks,2*(aa.audit.inventory+1)+aa.audit.attest);assert.equal(aa.audit.attest,2);
  core.send({operation:'audit'});const actual=await core.receive(5000);
  assert.deepEqual(actual,{audit:{services:0,registry:0},registry_unchanged:true,native_absent:true,light_unchanged:true,temperature_unchanged:true});
  console.log('PASS direct stock App '+width+' marked; genuine one owner login; selected visible primary zone and exact original stock modal/editable settings/return; actual stock Registry and Recorder selected read; no native integration, no second login/popup/write; Supervisor boundary simulated; custom capability attempts '+custom.length);
  await c.close();
 }catch(error){console.error('Direct stock fixture failed at '+stage+': '+error.name);throw error;}
 finally{await b?.close();await Promise.all([stop(core),stop(app)]);}
})().catch(error=>{console.error(error.name);process.exitCode=1;});
