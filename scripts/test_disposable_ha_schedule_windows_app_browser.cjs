'use strict';
// Actual embedded PilotSuite App on disposable real HA/Core. Only stock
// Supervisor metadata/ingress transport is simulated, never HA auth or WS.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..'),PREFIX='PILOTSUITE_PROTOCOL:';
const width=Number(process.env.PROBE_WIDTH||320);
function start(exe,script,args,prefix){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const out=readline.createInterface({input:child.stdout});
 function wait(predicate,timeout=150000){return new Promise((ok,fail)=>{
  const stop=()=>{clearTimeout(timer);out.off('line',line);child.off('exit',exit);};
  const exit=()=>{stop();fail(Error('fixture exited'));};
  const line=raw=>{if(!raw.startsWith(prefix))return;const payload=JSON.parse(raw.slice(prefix===PREFIX?PREFIX.length:0));if(predicate(payload)){stop();ok(payload);}};
  const timer=setTimeout(()=>{stop();fail(Error('fixture timeout'));},timeout);out.on('line',line);child.once('exit',exit);
 });}
 return {child,wait,ready:wait(data=>prefix===PREFIX?!!data.browser:!!data.workspace)};
}
(async()=>{
 let browser;const tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-schedule-app-host-'));
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host','--native-schedule-windows'],PREFIX);
 const app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,scope=data.schedule_windows,appURL=new URL(ap.workspace),ingress=appURL.pathname;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&scope.rows&&scope.owner_id&&scope.reader_token);
  const fixture=async value=>{const reply=core.wait(row=>row.native_schedule_windows===value,value==='arm_short'?140000:10000);
   core.child.stdin.write(JSON.stringify({operation:'native_schedule_windows',value})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({viewport:{width,height:900},locale:'en-US',hasTouch:width===320}),page=await context.newPage();page.setDefaultTimeout(25000);
  const selected=[],readerReads=[],allWorkspace=[],writes=[],mock=[],pending=new Map();let socketId=0;
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const connection=++socketId,server=socket.connectToServer();
   socket.onMessage(raw=>{
    const row=typeof raw==='string'?JSON.parse(raw):null;let result;
    if(row?.type==='supervisor/ingress/session'&&row.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
    else if(row?.type==='supervisor/ingress/info'&&row.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(row?.type==='supervisor/ingress/validate_session'&&row.session==='fixture-only-session')result={};
    else if(row?.type==='supervisor/api'&&row.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){mock.push(row.type);socket.send(JSON.stringify({id:row.id,type:'result',success:true,result}));return;}
    if(row?.type==='pilotsuite_single_action/workspace'){
     const entry={id:row.id,connection,anchor:row.anchor,keys:Object.keys(row).sort()};
     allWorkspace.push(entry);
     if(row.anchor===scope.anchor&&entry.keys.join(',')==='anchor,id,type'){
      (row.id===990001?readerReads:selected).push(entry);pending.set(connection+':'+row.id,entry);
     }
    }
    if(row?.type?.includes('schedule_windows')||row?.type?.includes('schedule/get_schedule')||Object.hasOwn(row??{},'schedule_windows'))
      throw Error('new schedule query');
    if(row?.type==='call_service'||row?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
      /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(row?.type??''))writes.push(row.type);
    server.send(raw);
   });
   server.onMessage(raw=>{
    const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
    for(const row of Array.isArray(decoded)?decoded:[decoded]){
     const key=connection+':'+row?.id,entry=pending.get(key);
     if(row?.type==='result'&&entry){entry.success=row.success;entry.sidecar=row.result?.schedule_windows??null;pending.delete(key);}
    }
    socket.send(raw);
   });
  });
  await context.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
   if(u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);
    delete headers['content-encoding'];delete headers['content-length'];
    return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});}
   return r.continue();
  });
  await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(data.browser.username);
  await page.locator('input[name="password"]').fill(data.browser.password);await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  const actor=await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);
  await page.goto(origin+'/fixture_pilot_app');
  const ha=page.locator('ha-panel-app');await ha.waitFor();
  const view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});
  assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
  const close=view.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
  const connect=view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([page.waitForEvent('popup'),connect.click()]);
  await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
  if(await field.isVisible()){await field.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
  const zone=view.getByRole('button',{name:/^native presence 2/}).first();await zone.waitFor({timeout:30000});
  const panel=view.locator('ps-zone-action').first();await panel.waitFor();
  const hostIdentity=await panel.evaluate(async(node,a)=>{
   const w=node.ownerDocument.defaultView,deadline=Date.now()+15000;
   while(!node.ha?.connection?.connected&&Date.now()<deadline)await new Promise(r=>setTimeout(r,25));
   if(node.ha?.user?.id!==a||!node.ha?.connection?.connected||node.dataset.pilotAppShell!=='true')throw Error('actual App actor/connection not admitted');
   w.scheduleFixtureDocument=node.ownerDocument;w.scheduleFixturePanel=node;w.scheduleFixtureSocket=node.ha.connection;
   return node.ownerDocument.location.pathname;
  },actor);
  assert.equal(hostIdentity,ingress);assert.equal(context.pages().length,1);assert(mock.includes('supervisor/ingress/info'));
  const windows=panel.locator('[data-ps-zone-schedule-windows]'),adjacent=windows.getByText(/Fixture schedule adjacent · Ein · Nächster geplanter Wechsel: Aus/),
   empty=windows.getByText(/Fixture schedule empty · Aus · Beim Abruf kein Zeitfenster eingerichtet/);
  const waitActual=async(predicate,arg,timeout=15000)=>{
   const deadline=Date.now()+timeout;
   while(Date.now()<deadline){if(await panel.evaluate(predicate,arg))return;await page.waitForTimeout(50);}
   assert(await panel.evaluate(predicate,arg),'actual App state did not settle');
  };
  const sameSocket=async()=>assert(await panel.evaluate((node,a)=>{
   const w=node.ownerDocument.defaultView;return node.ha?.user?.id===a&&w.scheduleFixtureDocument===node.ownerDocument&&w.scheduleFixturePanel===node&&
      w.scheduleFixtureSocket===node.ha.connection&&node.ha.connection.connected;
  },actor));
  function lastProof(count){
   assert.equal(selected.length,count);const last=selected.at(-1),proof=last?.sidecar;
   assert(last?.success&&proof?.anchor===scope.anchor&&proof.owner_registry_id===scope.owner_id);
   assert(selected.every(x=>x.connection===selected[0].connection));
   return proof;
  }
  async function checkAdjacent(proof,boundary,nextChange){
   const a=proof.items.find(r=>r.entity===scope.rows.adjacent.entity);
   assert(a&&a.registry_id===scope.rows.adjacent.id&&a.next_state==='off'&&a.state==='on');
   assert.equal(a.next_change,nextChange);assert.equal(a.stock_boundary,boundary);
   assert(Date.parse(a.valid_until)<=Date.parse(a.stock_boundary));
   const time=adjacent.locator('time');assert.equal(await time.getAttribute('datetime'),nextChange);
   assert.equal(await time.textContent(),await time.evaluate((el,instant)=>new Date(instant).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'}),nextChange));
   return a;
  }
  const open=anchor=>panel.evaluate((node,a)=>node.openView('zones',{anchor:a}),anchor);
  await zone.click();await panel.getByRole('heading',{name:'native presence 2',exact:true}).waitFor();
  try{await adjacent.waitFor();await empty.waitFor();}catch(e){console.error('App Schedule display unavailable',JSON.stringify({selected,allWorkspace}));throw e;}
  let proof=lastProof(1);
  assert.deepEqual(proof.items.map(r=>r.entity).sort(),[scope.rows.adjacent.entity,scope.rows.empty.entity].sort());
  await checkAdjacent(proof,scope.boundary,scope.next_change);
  await sameSocket();

  // Actual separate stock read-only actor: direct authenticated native read,
  // not host impersonation or a fake App UI (HA App host requires admin).
  const readResult=await page.evaluate(({token,anchor})=>new Promise((resolve,reject)=>{
   const url=new URL('/api/websocket',location.href);url.protocol='ws:';
   const socket=new WebSocket(url),timeout=setTimeout(()=>{socket.close();reject(Error('reader timeout'));},10000);
   socket.onmessage=event=>{for(const r of [].concat(JSON.parse(event.data))){
    if(r.type==='auth_required')socket.send(JSON.stringify({type:'auth',access_token:token}));
    else if(r.type==='auth_ok')socket.send(JSON.stringify({id:990001,type:'pilotsuite_single_action/workspace',anchor}));
    else if(r.type==='result'&&r.id===990001){clearTimeout(timeout);socket.close();resolve({success:r.success,sidecar:r.result?.schedule_windows??null});}
    else if(r.type==='auth_invalid'){clearTimeout(timeout);socket.close();reject(Error('reader auth invalid'));}
   }};
   socket.onerror=()=>{clearTimeout(timeout);reject(Error('reader socket error'));};
  }),{token:scope.reader_token,anchor:scope.anchor});
  assert(readResult.success&&readResult.sidecar?.anchor===scope.anchor);
  assert.deepEqual(readResult.sidecar.items.map(r=>r.entity).sort(),[scope.rows.adjacent.entity,scope.rows.empty.entity].sort());
  assert.equal(readerReads.length,1);assert.notEqual(readerReads[0].connection,selected[0].connection);assert.equal(selected.length,1);
  await sameSocket();

  const revoked=await fixture('revoke');assert(!revoked.admitted&&revoked.id===scope.rows.adjacent.id&&revoked.service_calls===0);
  await windows.waitFor({state:'detached'});assert.equal(selected.length,1);
  const restored=await fixture('restore');assert(restored.admitted&&restored.id===revoked.id);
  // Actual App facade has no HA registry map. Restoration alone must
  // not resurrect the card or trigger a workspace read. A deliberate
  // reopen proves restored membership via the fresh authoritative sidecar.
  assert.equal(await windows.count(),0);assert.equal(selected.length,1);await sameSocket();
  await open(scope.anchor);await adjacent.waitFor();await empty.waitFor();proof=lastProof(2);
  assert.deepEqual(proof.items.map(r=>r.entity).sort(),[scope.rows.adjacent.entity,scope.rows.empty.entity].sort());
  await checkAdjacent(proof,scope.boundary,scope.next_change);await sameSocket();
  await open(data.native[3].anchor);await panel.getByRole('heading',{name:'native presence 3',exact:true}).waitFor();assert.equal(await adjacent.count(),0);
  assert.equal(selected.length,2);

  const short=await fixture('arm_short');assert(short.service_calls===0&&short.admitted&&short.state==='on');
  await waitActual((node,s)=>node.ha.states?.[s.id]?.state==='on'&&Date.parse(node.ha.states[s.id].attributes.next_event)===Date.parse(s.boundary),
   {id:scope.rows.adjacent.entity,boundary:short.boundary});
  await open(scope.anchor);await adjacent.waitFor();await empty.waitFor();proof=lastProof(3);
  const firstShort=await checkAdjacent(proof,short.boundary,short.next_change);
  assert.equal(firstShort.valid_until,short.boundary);
  // Capture actual DOM removal event before the stock boundary; no clock
  // alteration, no product mutation. Margin is observed, not a guarantee.
  await panel.evaluate((node,id)=>{
   const w=node.ownerDocument.defaultView,root=node.shadowRoot;
   const candidate=[...root.querySelectorAll('[data-ps-zone-schedule-windows] p')].find(row=>row.textContent.startsWith('Fixture schedule adjacent ·'));
   if(!candidate)throw Error('exact short schedule node absent');
   w.scheduleExpiryProof=null;
   const observer=new MutationObserver(()=>{
    if(candidate.isConnected)return;
    const source=node.ha.states?.[id];
    w.scheduleExpiryProof={at:Date.now(),state:source?.state,boundary:source?.attributes?.next_event};
    observer.disconnect();
   });observer.observe(root,{childList:true,subtree:true});
  },scope.rows.adjacent.entity);
  await adjacent.waitFor({state:'detached',timeout:45000});assert.equal(selected.length,3);
  const expiry=await panel.evaluate(node=>node.ownerDocument.defaultView.scheduleExpiryProof);
  assert(expiry&&expiry.state==='on'&&Date.parse(expiry.boundary)===Date.parse(short.boundary));
  const margin=Date.parse(short.boundary)-expiry.at;assert(margin>0&&margin<=6000,margin);
  await waitActual((node,s)=>node.ha.states?.[s.id]?.state==='on'&&Date.parse(node.ha.states[s.id].attributes.next_event)===Date.parse(s.nextChange),
   {id:scope.rows.adjacent.entity,nextChange:short.next_change},15000);
  assert.equal(await adjacent.count(),0);assert.equal(selected.length,3);await sameSocket();
  await open(scope.anchor);await adjacent.waitFor();await empty.waitFor();proof=lastProof(4);
  await checkAdjacent(proof,short.next_change,short.next_change);

  const unloaded=await fixture('unload_empty');
  assert.equal(unloaded.empty_registry_id,scope.rows.empty.id);assert.equal(unloaded.empty_state,'unavailable');assert.equal(unloaded.empty_restored,true);
  assert.equal(unloaded.service_calls,0);
  await waitActual((node,id)=>node.ha.states?.[id]?.state==='unavailable'&&node.ha.states[id].attributes.restored===true,scope.rows.empty.entity);
  await empty.waitFor({state:'detached'});assert.equal(selected.length,4);
  // Deliberate new ordinary read cannot resurrect the unavailable stock helper.
  await open(scope.anchor);await adjacent.waitFor();proof=lastProof(5);
  assert.deepEqual(proof.items.map(r=>r.entity),[scope.rows.adjacent.entity]);assert.equal(await empty.count(),0);
  await sameSocket();
  const session=await fixture('session_revoke');assert.equal(session.service_calls,0);
  await windows.waitFor({state:'detached'});assert.deepEqual(writes,[]);assert.equal(selected.length,5);
  console.log(data.version+' App '+width+': genuine stock HA host+PKCE, exact Schedule identity/time, read-only actor isolated, registry/zone/session withdrawal; real timer margin '+margin+'ms then stock next_event transition without revival, native unload unavailable/restored withheld; exactly five deliberate same-socket zone reads, no schedule query/service');
  await context.close();
 }finally{await browser?.close();for(const f of [core,app]){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
