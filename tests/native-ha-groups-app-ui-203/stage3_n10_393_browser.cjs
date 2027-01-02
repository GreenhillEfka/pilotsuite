'use strict';
// Native HA host + installed current App; no fixture-side DOM dialog or
// fabricated registry response. Only the Supervisor ingress boundary is
// represented by test transport, as in the repository's genuine host tests.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto'),fs=require('node:fs/promises'),p=require('node:path');
const {spawn}=require('node:child_process');
const {HostBoundary}=require('./n10_host_boundary.cjs');
const {NativeHTTP}=require('./n10_native_http.cjs');
const {publicOutcome}=require('./n10_public_outcome.cjs');
const {RejectedNativeReadDiagnostic}=require('./n10_http_diagnostic.cjs');
const assets=new Set(Object.keys(require('./product-source-n10.json').asset_mapping));
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const root=__dirname,dir=p.resolve(process.argv[2]||'stage3-proof');
const prefix='/api/hassio_ingress/ps-group-ui-fixture/';
const {fixtureChannel}=require('./n10_fixture_ipc.cjs');
function child(exe,script,marker,env){
 const proc=spawn(exe,['-B',p.join(root,script)],{env,stdio:['pipe','pipe','inherit']});
 return fixtureChannel(proc,marker,{core:marker==='STAGE3_CORE:'});
}
const width=393;
async function key(locator){await locator.waitFor({state:'visible'});await locator.focus();
 assert.equal(await locator.evaluate(el=>el.getRootNode().activeElement===el),true);
 await locator.press('Enter');
}
async function openDetails(locator){
 await locator.waitFor({state:'visible'});
 if(!await locator.evaluate(el=>el.open))await key(locator.locator(':scope > summary'));
}
const wait=async pred=>{const deadline=Date.now()+15000;while(!await pred()){
 if(Date.now()>deadline)throw Error('timed out waiting for actual fixture state');
 await new Promise(r=>setTimeout(r,40));}};
(async()=>{
 await fs.mkdir(dir,{recursive:false,mode:0o700});
 let phase='core_start',completed=false,diagnosticError,loginStep='not_started';
 const rejectedNativeRead=new RejectedNativeReadDiagnostic();
 const denied=[];
 const env={PATH:process.env.PATH,HOME:process.env.HOME,LANG:'C.UTF-8',PYTHONDONTWRITEBYTECODE:'1',PYTHONNOUSERSITE:'1',PYTHONPATH:process.env.PS_STAGE3_TEST_IMPORT_PATH};
 let core,app,browser,ctx;
 let socketSerial=0;
 const hostTrace=[],appHTTP=[],supervisor=[],forbidden=denied;
 try{
  core=child(process.env.HA_PROTOCOL_PYTHON,'stage3_core_fixture.py','STAGE3_CORE:',env);
  const seed=await core.read();rejectedNativeRead.pinCatalog(seed.frontend_asset_hashes);phase='app_start';
  const origin='http://127.0.0.1:'+seed.port;
  app=child(process.env.PS_STAGE3_PRODUCT_PYTHON,'stage3_installed_web.py','STAGE3_APP:',env);
  const appReady=await app.ask({port:seed.port,owner:seed.owner,token:seed.token,rooms:seed.rooms,lux:seed.lux,allowed_entities:seed.allowed_entities,product:process.env.PS_STAGE3_PRODUCT_REPO});
  const appOrigin='http://127.0.0.1:'+appReady.port;phase='browser_start';
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  ctx=await browser.newContext({viewport:{width,height:852},locale:'en-US',serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage();page.setDefaultTimeout(25000);
  let browserActor=null,hold=false,release=null,held=null,activeHost=null;
  const hostSources=[],claimedSockets=new Set();
  const nativeHTTP=new NativeHTTP(origin,seed.slug,seed.browser);
  // Source restriction is installed in every frame before native code.
  // The actual product iframe is not granted the parent HA WebSocket.
  await ctx.addInitScript(({origin})=>{
   const Native=window.WebSocket,nonce=crypto.randomUUID?.()??String(performance.timeOrigin);
   const audit={nonce,attempts:[]};
   Object.defineProperty(window,'__n10NativeSocketAudit',{value:audit});
   window.WebSocket=new Proxy(Native,{construct(target,args,newTarget){
    const u=new URL(String(args[0]),location.href),
      allowed=window===window.top&&location.origin===origin&&u.origin===origin.replace('http:','ws:')&&u.pathname==='/api/websocket'&&!u.search&&!u.hash;
    audit.attempts.push({index:audit.attempts.length,url:u.href,parent:window===window.top,allowed});
    if(!allowed)throw new Error('test guard: only native parent fixture WebSocket');
    return Reflect.construct(target,args,newTarget);
   }});
  },{origin});
  page.on('worker',()=>forbidden.push('unproven browser worker provenance'));
  await ctx.routeWebSocket(u=>u.origin===origin.replace('http:','ws:')&&u.pathname==='/api/websocket',async socket=>{
   // Same URL by itself is insufficient: require exactly one distinct
   // ordinary parent constructor observed before forwarding this connection.
   let observed;
   try{observed=await page.evaluate(()=>({
    origin:location.origin,parent:window===window.top,proof:window.__n10NativeSocketAudit
   }));}catch(err){forbidden.push('native parent source unavailable');socket.close();return;}
   const unseen=observed?.proof?.attempts?.filter(a=>a.allowed&&a.parent&&!claimedSockets.has(observed.proof.nonce+':'+a.index))??[];
   if(observed?.origin!==origin||!observed.parent||unseen.length!==1){
    forbidden.push('unproved native parent socket');socket.close();return;
   }
   const attempt=unseen[0],sourceId=observed.proof.nonce+':'+attempt.index;
   claimedSockets.add(sourceId);const connection=++socketSerial;hostSources.push({sourceId,connection,parent:true,url:attempt.url});
   const server=socket.connectToServer(),host=new HostBoundary({
    source:'verified_native_parent',connection,owner:seed.owner,
    entities:seed.allowed_entities,trace:hostTrace,supervisor,slug:seed.slug,
    session:'synthetic-fixture-session',prefix});
   activeHost=host;
   socket.onMessage(raw=>{
    try{host.send(JSON.parse(raw),()=>server.send(raw),reply=>socket.send(JSON.stringify(reply)));}
    catch(err){forbidden.push(String(err.message));socket.close();}
   });
   server.onMessage(raw=>{
    try{const parsed=JSON.parse(raw);for(const row of Array.isArray(parsed)?parsed:[parsed])host.receive(row);socket.send(raw);}
    catch(err){forbidden.push(String(err.message));socket.close();}
   });
   socket.onClose(()=>{try{host.close();}catch(err){forbidden.push(String(err.message));}});
  });
  await ctx.route('**/*',async route=>{
   const request=route.request(),u=new URL(request.url());
   if(u.origin!==origin){forbidden.push('foreign browser HTTP origin');return route.abort();}
   if(u.pathname.startsWith(prefix)){
    const requestFrame=request.frame();
    const frameSource=requestFrame.parentFrame()===page.mainFrame()&&
       (requestFrame.url().startsWith(origin+prefix)||(request.isNavigationRequest()&&requestFrame.url()==='about:blank'));
    if(!frameSource||browserActor!==seed.owner||activeHost?.ownerVerified!==true){forbidden.push('unproven App ingress frame and owner');return route.abort();}
    const target=u.pathname.slice(prefix.length),method=request.method();
    let body;
    if(method==='POST'){
      body=request.postDataJSON()??{};
      if(!['snapshot','zone-services','original','events'].includes(target)){
        forbidden.push(target);return route.abort();
      }
      if(target==='zone-services'&&!['presence-source-review','reference-role'].includes(body.mode)){
        forbidden.push(body.mode);return route.abort();
      }
     }else if(!['GET','HEAD'].includes(method)||u.search||!(target===''||assets.has(target))){
       forbidden.push('unknown App static request');return route.abort();
     }
    const headers={'X-Remote-User-Id':browserActor,'X-Remote-User-Groups':'system-admin','X-Forwarded-Prefix':prefix.slice(0,-1)};
    for(const k of ['content-type','x-pilotsuite-view','x-pilotsuite-window','x-pilotsuite-label-review','sec-fetch-mode','sec-fetch-site','origin','referer']){
      const v=request.headers()[k];if(v!==undefined)headers[k]=v;
    }
    // Same-origin HTTPS accounting is supplied by the actual loopback WebKit;
    // no fabricated owner or selected scope is used.
    if(!headers['sec-fetch-site']&&!headers['sec-fetch-mode']){
      headers['Host']=new URL(origin).host;headers['X-Forwarded-Host']=headers['Host'];
      headers['X-Forwarded-Proto']='http';headers['X-Hass-Source']='core.ingress';
      headers['X-Ingress-Path']=prefix.slice(0,-1);headers['Origin']=origin;headers['Referer']=origin+'/';
    }
    const reply=await fetch(appOrigin+'/'+target+u.search,{method,headers,body:request.postDataBuffer()??undefined,redirect:'manual'});
    const bytes=Buffer.from(await reply.arrayBuffer()),outHeaders=Object.fromEntries(reply.headers);
    delete outHeaders['content-encoding'];delete outHeaders['content-length'];
    const record={path:target,method,status:reply.status,request:body};
    if(method==='POST'){record.response=JSON.parse(bytes.toString());appHTTP.push(record);}
    if(hold&&target==='zone-services'&&body?.mode==='presence-source-review'){
      assert.equal(held,null);held=record;await new Promise(ok=>release=ok);
    }
    if(target==='original'&&record.response?.status==='verified'){
      assert(activeHost&&browserActor===seed.owner);activeHost.enterOriginal(record,seed.lux.entity);
    }
    return route.fulfill({status:reply.status,headers:outHeaders,body:bytes});
   }
   let disposition;
   try{disposition=nativeHTTP.check(request);}
   catch(err){
     rejectedNativeRead.observe(request,origin,page.mainFrame(),loginStep,err);
     forbidden.push(String(err.message));return route.abort();
   }
   if(disposition.startsWith('fixture_')){
     // Preserve actual native response, record only lifecycle metadata.
     const response=await route.fetch();
     const bytes=await response.body();
     nativeHTTP.observe(request,disposition,response,JSON.parse(bytes.toString()));
     return route.fulfill({response,body:bytes});
   }
   return route.continue();
  });
  phase='native_login';loginStep='navigate_profile';await page.goto(origin+'/profile/general');
  loginStep='username_field';await page.locator('input[name="username"]').fill(seed.browser.username);
  loginStep='password_field';await page.locator('input[name="password"]').fill(seed.browser.password);
  loginStep='submit_fixture_login';await key(page.getByRole('button',{name:/^(log in|sign in)$/i}));
  loginStep='await_native_connection';await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true);
  const attest=async()=>{
    // Real native auth/current_user request from the actual host, not a
    // fabricated identity or a cross-frame source inference.
    const actor=await page.evaluate(async()=>{
      const hass=document.querySelector('home-assistant').hass;
      const native=await hass.callWS({type:'auth/current_user'});
      if(native.id!==hass.user.id||native.is_admin!==true)throw Error('owner mismatch');
      return native.id;
    });
    assert.equal(actor,seed.owner);assert(activeHost);activeHost.confirmOwner(actor);return actor;
  };
  loginStep='owner_attestation';browserActor=await attest();phase='native_host';loginStep='host_panel_navigation';
  // Navigate genuinely, without a fixture-side parent route event.
  // A new native socket must establish its own owner proof before any
  // isolated Supervisor metadata or App request is admitted.
  await page.goto(origin+'/'+seed.slug);
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true);
  browserActor=await attest();
  const ha=page.locator('ha-panel-app');await ha.waitFor();
  const frame=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');
  await frame.locator('#ps-zones').waitFor({timeout:60000});
  phase='presence_module';const panel=frame.locator('#ps-module-body'),seen=[],roleButtons={};
  const buttonNames=locator=>locator.locator('button').evaluateAll(nodes=>nodes.filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden').map(e=>(e.innerText||e.getAttribute('aria-label')||'').trim()));
  const nav=id=>frame.locator('#ps-zones button[data-module="'+id+'"]');
  const menu=()=>frame.getByRole('button',{name:'Menü',exact:true});
  async function pick(room){
   await key(menu());
   const select=frame.locator('.ps-zone-choice select');await select.selectOption(room.zone_id);
   const button=frame.getByRole('button',{name:/^Zone öffnen/});
   if(await button.isVisible())await key(button);
   await nav('presence').waitFor({state:'visible'});
  }
  async function module(id){
   await key(nav(id));await panel.locator('[data-topic-return="'+id+'"]').waitFor({state:'visible'});
   await openDetails(panel.locator('[data-module-setup-entry="'+id+'"]'));
  }
  const first=seed.rooms[0],second=seed.rooms[1];
  await pick(first);
  await module('presence');
  const presence=panel.locator('[data-presence-source-draft]');await openDetails(presence);
  assert((await presence.innerText()).includes(first.presence));seen.push('presence');roleButtons.presence=await buttonNames(presence);
  const checks=presence.locator('[data-presence-source-choice]');
  assert(await checks.count()>=2);
  // Distinct response from the old active zone, held intact by the browser
  // transport after the actual backend has already produced it.
  phase='stale_scope';hold=true;
  const check=presence.getByRole('button',{name:'Auswirkungen am bestehenden Anker prüfen',exact:true});
  await key(check);await wait(()=>held!==null&&release!==null);
  assert.equal(held.response.status,'presence_source_review');
  assert.equal(held.response.zone_id,first.zone_id);
  await pick(second);await module('presence');
  const now=panel.locator('[data-presence-source-draft]');await openDetails(now);
  assert((await now.innerText()).includes(second.presence));
  const targets=()=>now.locator('[data-presence-source-choice]').evaluateAll(nodes=>nodes.map(e=>({member:e.dataset.presenceSourceChoice,checked:e.checked})));
  const actualScope=await frame.locator('.ps-zone-choice select').inputValue();assert.equal(actualScope,second.zone_id);
  const before=await targets();hold=false;release();release=null;
  await page.waitForTimeout(500);
  const after=await targets();
  assert.deepEqual(after,before);
  assert(!(await now.innerText()).includes(first.presence));
  await pick(first);
  phase='climate_module';await module('climate');
  for(const [role,id] of [['temperature',first.temperature],['humidity',first.humidity]]){
   const details=panel.locator('[data-climate-measurement-preview="'+role+'"]');
   await openDetails(details);
   assert((await details.innerText()).includes(id));
   seen.push(role);roleButtons[role]=await buttonNames(details);
  }
  phase='house_lux';await key(menu());await key(frame.locator('[data-page="settings"]'));
  await key(frame.locator('[data-house-setting="weather"]'));
  const box=frame.locator('[data-outer-lux-draft]');await box.waitFor({state:'visible'});
  assert((await box.innerText()).includes(seed.lux.entity));seen.push('house_lux');roleButtons.house_lux=await buttonNames(box);
  const commitAvailable=Object.values(roleButtons).flat().some(text=>/speichern|zuordnen|übernehmen|bestätigen|erstellen|hinzufügen/i.test(text));assert.equal(commitAvailable,false,'unexpected group-role commit control');
  phase='native_original';const opener=box.getByRole('button',{name:'Original in HA öffnen',exact:true});
  assert.equal(await opener.count(),1);
  await opener.focus();const focusedBefore=await opener.evaluate(e=>{e.ownerDocument.defaultView.__n10ExactOpener=e;return e.getRootNode().activeElement===e;});
  assert(focusedBefore);await key(opener);
  const dialog=page.locator('ha-more-info-dialog'),actual=dialog.locator('ha-adaptive-dialog[open]');
  await actual.waitFor({state:'attached'});
  await page.waitForFunction(id=>{const el=document.querySelector('home-assistant')?.shadowRoot?.querySelector('ha-more-info-dialog');
   return el&&(el._entityId??el.entityId)===id&&!!el.shadowRoot?.querySelector('ha-adaptive-dialog[open]');},seed.lux.entity);
  assert(appHTTP.some(r=>r.path==='original'&&r.response?.status==='verified'&&r.response.entity_id===seed.lux.entity));
  await page.screenshot({path:p.join(dir,'N10-393-open.png')});
  phase='focus_return';await page.keyboard.press('Escape');
  await actual.waitFor({state:'detached'});
  activeHost.leaveOriginal(seed.lux.entity);
  await wait(()=>opener.evaluate(e=>e.isConnected&&e.getRootNode().activeElement===e&&e.ownerDocument.defaultView.__n10ExactOpener===e));
  await page.screenshot({path:p.join(dir,'N10-393-return.png')});
  assert.deepEqual(seen.sort(),['house_lux','humidity','presence','temperature']);
  assert.deepEqual(forbidden,[]);
  const iframeSocketAttempts=await frame.locator('body').evaluate(el=>el.ownerDocument.defaultView.__n10NativeSocketAudit?.attempts??null);
  assert.deepEqual(iframeSocketAttempts,[]);
  // Close the genuine browser/host connection, then inspect independent
  // native state and trace. No live subscription silently disappears from proof.
  phase='native_audit';await ctx.close();ctx=null;
  const native=await core.ask({operation:'audit'}),product=await app.ask({operation:'audit'});
  assert.deepEqual(native.before,native.after);assert.deepEqual(native.events,[]);assert.deepEqual(native.remaining_flows,[]);
  assert.deepEqual(product.forbidden,[]);assert.equal(product.write_plans,0);
  // Deliberately raw, complete independent traces; not coerced into the
  // old 66-case oracle's narrower transport schema.
  const screenshots=Object.fromEntries(await Promise.all(['open','return'].map(async name=>{const path='N10-393-'+name+'.png';return[name,{path,sha256:createHash('sha256').update(await fs.readFile(p.join(dir,path))).digest('hex')}]})));
  const openerIdentity=first.zone_id+'|'+seed.lux.entity+'|native-original-opener';
  const proof=JSON.stringify({
    case:'PS-GROUP-N10-393',status:'BACKEND_UI_EVIDENCE_ONLY_PENDING_UNCHANGED_ORACLE',
    viewport:width,visible_roles:seen,keyboard_entry:true,focused_before_open:openerIdentity,
    focused_after_return:openerIdentity,actual_original_entity:seed.lux.entity,
    actual_targets_before_stale_response:before,actual_targets_after_stale_response:after,
    selected_zone_during_stale_response:actualScope,expected_selected_zone:second.zone_id,roleButtons,commitAvailable,screenshots,
    fixture:{owner:browserActor,entities:seed.allowed_entities,rooms:seed.rooms,lux:seed.lux},native,product,hostTrace,hostSources,iframeSocketAttempts,nativeHTTP:nativeHTTP.trace,appHTTP,supervisor,forbidden
  },null,2);
  assert(!proof.includes(seed.token)&&!proof.includes(seed.browser.password),'fixture credential in proof');
  await fs.writeFile(p.join(dir,'N10-393-observed.json'),proof,{flag:'wx',mode:0o600});
  completed=true;phase='observations_complete';
 }catch(err){
  // Do not print raw errors, login/HTTP bodies, traces or browser sessions.
  diagnosticError=err;process.exitCode=2;
 }finally{
  const coreReport=core?.report();
  try{await ctx?.close();await browser?.close();}catch{completed=false;process.exitCode=2;}
  for(const f of [app,core])if(f?.proc.pid&&f.proc.exitCode===null&&f.proc.signalCode===null){
    f.proc.stdin.end();await new Promise(ok=>{const time=setTimeout(()=>{f.proc.kill('SIGKILL');ok();},7000);f.proc.once('exit',()=>{clearTimeout(time);ok();});});
  }
  await fs.writeFile(p.join(dir,'outcome.json'),JSON.stringify(publicOutcome({phase,complete:completed,denied,error:diagnosticError,core:coreReport,nativeHttp:rejectedNativeRead.report()}),null,2),{flag:'wx',mode:0o600});
 }
})().catch(()=>{console.error('N10 fixture test did not produce safe outcome');process.exitCode=2;});
