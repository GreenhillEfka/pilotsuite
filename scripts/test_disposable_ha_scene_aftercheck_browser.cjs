/* Genuine stock HA Native browser with exact disposable PilotSuite.
 * Default false + explicitly staged finite observer; only inert local scenes.
 * No browser/provider/household connection outside the isolated loopback Core.
 */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {spawn}=require('node:child_process'),readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const mono=()=>performance.now();
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
 const natural=process.argv.includes('--natural-ready'),runtime=process.argv.includes('--staged'),previewComparison=process.argv.includes('--preview-comparison'),combinedBrain=process.argv.includes('--combined-scene-brain');
 assert(!combinedBrain||previewComparison);
 assert(!(natural&&runtime));const staged=natural||runtime,packaged=process.env.PROBE_SURFACE==='app',ownerCase=process.env.PROBE_CASE==='owner';
 assert(!ownerCase||staged);assert(!previewComparison||natural&&!packaged&&!ownerCase&&process.env.PROBE_WIDTH==='1280'&&process.env.PILOTSUITE_EXPECTED_CORE==='2026.12.3');
 const root=path.resolve(__dirname,'..');
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'test_disposable_ha_active_path.py'),
    '--scene-aftercheck-browser',natural?'--scene-aftercheck-natural-ready':runtime?'--scene-aftercheck-runtime':'--scene-aftercheck',
    ...(previewComparison?['--scene-preview-comparison-browser']:[]),...(packaged?['--scene-aftercheck-app-browser']:[]),...(ownerCase?['--scene-aftercheck-owner-browser']:[])],{stdio:['pipe','pipe','inherit']});
 const temp=packaged?fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-scene-aftercheck-app-host-')):null;
 const app=packaged?spawn(process.env.PYTHON,['scripts/stock_entry_browser_fixture.py',temp,'empty'],
   {cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']}):null;
 const appReady=app?new Promise((resolve,reject)=>{
  const lines=readline.createInterface({input:app.stdout}),timer=setTimeout(()=>reject(Error('App fixture timeout')),150000);
  app.once('exit',code=>{clearTimeout(timer);reject(Error('App fixture exited '+code));});
  lines.on('line',raw=>{if(raw.startsWith('{"workspace"')){clearTimeout(timer);resolve(JSON.parse(raw));}});
 }):Promise.resolve(null);
 const lines=readline.createInterface({input:child.stdout});
 let browser;
 const ended=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 function message(prefix,timeout=30000){
  return new Promise((resolve,reject)=>{
   const cleanup=()=>{clearTimeout(timer);lines.off('line',receive);child.off('exit',onExit);};
   const timer=setTimeout(()=>{cleanup();reject(Error(prefix+' timeout'));},timeout);
   function receive(line){if(!line.startsWith(prefix))return;cleanup();resolve(JSON.parse(line.slice(prefix.length)));}
   function onExit(code,signal){cleanup();reject(Error(prefix+' fixture exited '+code+'/'+signal));}
   lines.on('line',receive);child.once('exit',onExit);
  });
 }
 async function command(op,extra={}){
  const next=message('PILOTSUITE_ACK:');child.stdin.write(JSON.stringify({op,...extra})+'\n');
  const reply=await next;assert.equal(reply.op,op);return reply;
 }
 try{
  const [fixture,ap]=await Promise.all([message('PILOTSUITE_PROTOCOL:',120000),appReady]),origin='http://127.0.0.1:'+fixture.port;
  const appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname;
  assert.equal(fixture.staged,staged);assert.equal(fixture.owner,ownerCase);assert(['2026.12.2','2026.12.3'].includes(fixture.version));
  assert.equal(fixture.natural_ready,natural);assert.equal(fixture.test_override,!natural);
  const localSha=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action/native_scene_aftercheck.py'))).digest('hex');
  assert.equal(fixture.source_sha,localSha);
  if(natural){assert.equal(fixture.source_ready,true);assert.equal(fixture.natural_checks,true);}
  console.log('PASS exact copied scene observer source sha256='+fixture.source_sha+' source_ready='+fixture.source_ready+
   ' natural_ready='+natural+' explicit_test_override='+fixture.test_override);
  const scope=fixture.scope;assert(/^scene\.[a-z0-9_]+$/.test(scope.entity));
  if(previewComparison){
   assert.equal(fixture.version,process.env.PILOTSUITE_EXPECTED_CORE);assert.equal(fixture.preview_comparison,true);
   const names=['native.py','zone.js','scene_scope.py','zone_scene_snapshot.py'];assert.deepEqual(Object.keys(fixture.preview_sources).sort(),names.sort());
   for(const name of names)assert.equal(fixture.preview_sources[name],require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action',name))).digest('hex'));
  }
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const widths=process.env.PROBE_WIDTH?[Number(process.env.PROBE_WIDTH)]:[320,1280];
  for(const width of widths){
   const initial=await command('reset');assert.equal(initial.scene_calls,0);assert.equal(initial.event_count,0);
   const context=await browser.newContext({viewport:{width:Math.max(width,1280),height:900},locale:'en-US'}),page=await context.newPage();
   page.setDefaultTimeout(25000);
   const requests=[],results=[],scenes=[],forbidden=[],watches=new Map(),notices=[];let socketNumber=0,held=false,deliveredAt=0,serverReceiptAt=0,delayConfirm=staged,serial=0;
   let holdInspection=false,releaseInspection=null,holdPreviewComparison=false,releasePreviewComparison=null;const authenticatedSockets=new Set(),previewWorkspaceRequests=[],previewOverviewReceipts=[],brainRequests=[],brainReceipts=[];
   const serverCloses=[],auths=new Map(),mock=[];
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const n=++socketNumber,server=socket.connectToServer(),tracked=new Map();let queue=[],holding=false;
    if(ownerCase)server.onClose((code,reason)=>{serverCloses.push({n,at:mono()});void socket.close({code,reason}).catch(()=>{});});
    const decode=raw=>{try{return JSON.parse(typeof raw==='string'?raw:Buffer.from(raw).toString('utf8'));}catch{return null;}};
    socket.onMessage(raw=>{
     const r=decode(raw);let result;
     if(ownerCase&&r?.type==='auth'&&typeof r.access_token==='string'){
       let id=null;try{id=JSON.parse(Buffer.from(r.access_token.split('.')[1],'base64url').toString('utf8')).iss;}catch{}
       if(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id))auths.set(n,{id,confirmed:false});
     }
     if(packaged&&r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
     else if(packaged&&r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
     else if(packaged&&r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
     else if(packaged&&r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
     if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
     if(r?.type==='pilotsuite_single_action/workspace'){const req={type:r.type,anchor:r.anchor};if(combinedBrain&&r.include_device_scope===true&&r.include_rule_parameters===true){Object.assign(req,{n,id:r.id,device:true,rules:true});brainRequests.push(req);}tracked.set(r.id,req);if(previewComparison)previewWorkspaceRequests.push(r.anchor??null);}
     if(combinedBrain&&r?.type==='pilotsuite_single_action/brain_topology'){const req={n,id:r.id,type:r.type,anchor:r.anchor};brainRequests.push(req);tracked.set(r.id,req);}
     if(r&&['pilotsuite_single_action/scene_preview','pilotsuite_single_action/confirm','pilotsuite_single_action/scene_difference','pilotsuite_single_action/scene_aftercheck_watch'].includes(r.type)){
      const req={n,...r,sent:++serial};requests.push(req);tracked.set(r.id,req);
      if(req.type.endsWith('/scene_aftercheck_watch'))watches.set(n+':'+r.id,req);
     }
     if(r?.type==='call_service'||/^config\/(?:entity|label|area|device)_registry\/(?:create|update|delete|remove)$/.test(r?.type??'')||
       /^pilotsuite_single_action\/(?:scene_existing|scene_capture_preview|scene_live_start|managed_scene_prepare|managed_scene_confirm)$/.test(r?.type??''))forbidden.push(r.type);
     server.send(raw);
    });
    server.onMessage(raw=>{
     const decoded=decode(raw),messages=Array.isArray(decoded)?decoded:[decoded];let holdThis=false,heldInspection=null;
     for(const r of messages){
      if(r?.type==='auth_ok')authenticatedSockets.add(n);
      if(ownerCase&&r?.type==='auth_ok'&&auths.has(n))auths.get(n).confirmed=true;
      if(r?.type==='event'&&watches.has(n+':'+r.id)){
       assert.deepEqual(r.event,{invalidated:true});
       notices.push({req:watches.get(n+':'+r.id),at:mono()});
      }
      if(r?.type==='result'&&tracked.has(r.id)){
      const req=tracked.get(r.id);tracked.delete(r.id);
      if(req.type.endsWith('/workspace')){
       if(combinedBrain&&req.device===true&&req.rules===true)brainReceipts.push({req,success:r.success===true,scene:r.result?.scenes?.filter(row=>row.entity===scope.entity),standalone:r.result?.device_scope?.standalone?.filter(x=>x===scope.entity).length,grouped:(r.result?.device_scope?.devices??[]).flatMap(d=>d.entities??[]).filter(x=>x===scope.entity).length});
       if(previewComparison&&req.anchor===undefined&&r.success&&Array.isArray(r.result?.zones))
        previewOverviewReceipts.push(r.result.zones.map(row=>({anchor:row.anchor,name:row.name})));
       if(req.anchor===scope.anchor&&r.success){
        const scene=r.result?.scenes?.filter(row=>row.entity===scope.entity);
        if(scene?.length===1)scenes.push({cap:scene[0].aftercheck_watch_supported,legacy:scene[0].aftercheck_preview_supported,revision:scene[0].revision});
       }
      }else if(combinedBrain&&req.type.endsWith('/brain_topology')){brainReceipts.push({req,success:r.success===true});}
      else{
       results.push({req,success:r.success,result:r.result,error:r.error?.code,ack:++serial});
       if(previewComparison&&req.type.endsWith('/scene_preview')&&r.success&&holdPreviewComparison){
        holdPreviewComparison=false;heldInspection=r;
       }
       if(req.type.endsWith('/scene_difference')&&r.success&&req.include_scene_aftercheck===true&&holdInspection){
        holdInspection=false;heldInspection=r;
       }
       if(req.type.endsWith('/confirm')&&r.success&&r.result?.status==='submitted'&&delayConfirm){
        delayConfirm=false;holdThis=true;serverReceiptAt=mono();
       }
      }
      }
     }
     if(heldInspection){
      // Hold only the actual selected result. Preserve all other real frame
      // elements, in order, and the original array envelope if batched.
      const remaining=messages.filter(item=>item!==heldInspection);
      if(remaining.length)socket.send(JSON.stringify(Array.isArray(decoded)?remaining:remaining[0]));
      const release=()=>socket.send(JSON.stringify(Array.isArray(decoded)?[heldInspection]:heldInspection));
      if(previewComparison)releasePreviewComparison=release;else releaseInspection=release;
      return;
     }
     // Forward the HA frames byte-for-byte, in original order. Only the
     // successful actual confirm reply is held once (transport timing test).
     if(holding){queue.push(raw);return;}
     if(holdThis){
      holding=true;held=true;queue.push(raw);
      setTimeout(()=>{deliveredAt=mono();for(const frame of queue)socket.send(frame);queue=[];holding=false;},3000);
      return;
     }
     socket.send(raw);
    });
   });
   await context.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
    if(appURL&&u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);
     delete headers['content-encoding'];delete headers['content-length'];
     return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});}
    return r.continue();
   });
   async function loginHost({afterRevocation=false}={}){
    const username=page.locator('input[name="username"]');
    if(afterRevocation){
     try{await username.waitFor({timeout:12000});}
     catch{if(!await username.isVisible())await page.goto(origin+'/profile/general',{waitUntil:'domcontentloaded'});}
    }else await page.goto(origin+'/profile/general');
    await username.fill(fixture.username);await page.locator('input[name="password"]').fill(fixture.password);
    await page.getByRole('button',{name:/^(log in|sign in)$/i}).press('Enter');
    await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
    return page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);
   }
   const actor=await loginHost();assert(actor);let view=page;
   async function loginApp(){
    await page.goto(origin+'/fixture_pilot_app');const ha=page.locator('ha-panel-app');await ha.waitFor();
    view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});
    assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
    const close=view.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
    const [login]=await Promise.all([page.waitForEvent('popup'),view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).click()]);
    await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
    if(await field.isVisible()){await field.fill(fixture.username);await login.locator('input[name="password"]').fill(fixture.password);await login.locator('input[name="password"]').press('Enter');}
    assert(mock.includes('supervisor/ingress/info'));
   }
   if(packaged)await loginApp();
   const panel=()=>view.locator('ps-zone-action').first();
   async function showZone(){
    if(previewComparison){
     await page.goto(origin+'/pilotsuite-zone');
     assert.equal(scope.anchor,'binary_sensor.anchor');
     const zone=panel().locator('[data-ps-zone-overview] > li > button.ps-zone-open');
     const exact=zone.filter({has:page.locator('[data-ps-presence-anchor="binary_sensor.anchor"]')});
     await exact.waitFor();
     const entry=await panel().evaluate(el=>({hasQuery:!!el.ownerDocument.defaultView.location.search,jumpHost:el.nativeZoneJumpHost(),historyWindow:!!el.nativeZoneHistoryWindow(),sidebarTitle:el.ha.panels?.['pilotsuite-zone']?.title==='PilotSuite',anchorNull:el.anchor==null}));
     console.log('Scene preview ordinary stock sidebar entry',JSON.stringify(entry));
     assert.deepEqual(entry,{hasQuery:false,jumpHost:false,historyWindow:true,sidebarTitle:false,anchorNull:true});
     assert.deepEqual(previewOverviewReceipts.at(-1),[{anchor:scope.anchor,name:'anchor'}]);
     assert.equal(await zone.count(),1);assert.equal(await exact.count(),1);
     const title=exact.locator('strong');await title.waitFor();assert.equal(await title.textContent(),'anchor');
     console.log('Scene preview exact existing overview roster and typed visible anchor matched');
     await exact.press('Enter');
    }else if(!packaged)await page.goto(origin+'/pilotsuite-zone?zone='+encodeURIComponent(scope.anchor));
    else{
     const selected=panel().getByRole('heading',{name:'Aftercheck fixture',exact:true}),zone=panel().locator('[data-ps-zone-overview] > li > button.ps-zone-open');
     if(!await selected.isVisible()&&!await zone.first().isVisible()){
      const toggle=view.getByRole('button',{name:'Menü öffnen',exact:true});if(await toggle.isVisible())await toggle.click();
      const branch=view.locator('.ps-sidebar-zones');if(!await branch.evaluate(el=>el.open))await branch.locator('summary').click();
      await branch.getByRole('link',{name:'Zonenübersicht',exact:true}).click();
     }
     await Promise.race([selected.waitFor(),zone.first().waitFor()]);
     if(await zone.first().isVisible()){assert.equal(await zone.count(),1);await zone.first().press('Enter');}
    }
    await panel().getByRole('heading',{name:'Aftercheck fixture',exact:true}).waitFor();
    assert(scenes.length&&scenes.at(-1).revision===scope.revision);
    assert.equal(scenes.at(-1).cap,staged?true:undefined);assert.equal(scenes.at(-1).legacy,undefined);
    assert.deepEqual(await panel().evaluate(n=>[n.anchor,n.ha.user.id,n.ha.user.is_admin,n.dataset.pilotAppShell==='true']),[scope.anchor,actor,true,packaged]);
    if(ownerCase)assert.equal(await panel().evaluate(n=>n.ha.user.is_owner),true);
   }
   await showZone();await page.setViewportSize({width,height:900});
   await panel().evaluate(el=>{window.sceneProofPanel=el;window.sceneProofDocument=el.ownerDocument;window.sceneProofConnection=el.ha.connection;});
   const card=()=>panel().locator('section.ps-device-frame').filter({has:view.getByRole('heading',{name:'Aftercheck fixture',exact:true})});
   const open=()=>card().getByRole('button',{name:'Szenenvorschau öffnen: Aftercheck fixture',exact:true}).press('Enter');
   const yes=()=>card().getByRole('button',{name:'Jetzt starten',exact:true}).press('Enter');
   const review=()=>card().getByRole('button',{name:'Ergebnis prüfen',exact:true});
   const resultPanel=()=>card().locator('[data-ps-scene-aftercheck]');
   const pick=type=>requests.filter(row=>row.type===comp(type));
   function comp(type){return 'pilotsuite_single_action/'+type;}
   function expectScope(req,observe){
    assert.equal(req.anchor,scope.anchor);assert.equal(req.entity,scope.entity);assert.equal(req.revision,scope.revision);
    assert.equal(req.observe_aftercheck,observe);
   }
   async function waitResult(predicate,timeout=10000){
    const until=mono()+timeout;while(mono()<until){const found=results.find(predicate);if(found)return found;await sleep(20);}
    throw Error('exact fixture browser result not received');
   }
   const before=await command('audit');assert.equal(before.scene_calls,0);
   await open();const preview=await waitResult(row=>row.req.type===comp('scene_preview'));
   assert.equal(preview.success,true);expectScope(preview.req,staged?true:undefined);
   assert.equal(pick('confirm').length,0);
   if(previewComparison){
    const sameHost=()=>panel().evaluate(el=>window.sceneProofPanel===el&&window.sceneProofDocument===el.ownerDocument&&window.sceneProofConnection===el.ha.connection&&el.ha.connection.connected===true);
    const auditReadOnly=async()=>{const audit=await command('audit');assert.equal(audit.scene_calls,0);assert.equal(audit.event_count,0);
     assert.equal(audit.postsetup_services,0);assert.equal(audit.postsetup_registry,0);assert.equal(audit.initial_states_unchanged,true);return audit;};
    const checkWire=receipt=>{
     assert(receipt.success&&authenticatedSockets.has(receipt.req.n));expectScope(receipt.req,true);
     assert.equal(receipt.result.aftercheck_available,true);assert.match(receipt.result.aftercheck_id,/^[a-f0-9]{32}$/);
     assert.equal(receipt.result.targets,2);assert.equal(receipt.result.comparison.entity,scope.entity);assert.equal(receipt.result.comparison.revision,scope.revision);
     const rows=receipt.result.comparison.rows;assert.deepEqual(rows.map(row=>row.entity).sort(),Object.keys(fixture.targets).sort());
     for(const row of rows){assert.equal(row.target.state,fixture.targets[row.entity]);assert.equal(row.current.state,row.target.state==='on'?'off':'on');assert.equal(row.status,'changed');}
     return rows;
    };
    const comparison=()=>card().locator('.ps-scene-confirm details[data-ps-scope-dry]');
    const rows=checkWire(preview);assert.equal(await sameHost(),true);
    assert.deepEqual(await panel().evaluate((el,ids)=>ids.map(id=>[id,el.ha.states[id].state,el.ha.states[id].attributes.friendly_name??id]),rows.map(r=>r.entity)),
     rows.map(r=>[r.entity,r.current.state,r.name]));
    for(const row of rows){const describe=value=>value.state==='off'?'Aus':'Ein'+(Number.isInteger(value.brightness)?' · '+Math.round(value.brightness*100/255)+' %':'');
     await comparison().getByText(row.name+': '+describe(row.current)+' → '+describe(row.target)+' · Weicht vom Ziel ab',{exact:true}).waitFor();}
    await comparison().getByText('Momentaufnahme: Ist → Szenenziel. Noch nicht gestartet; keine Gerätewirkung belegt.',{exact:true}).waitFor();
    assert.equal(await comparison().locator('li').count(),2);await auditReadOnly();
    await card().getByRole('button',{name:'Abbrechen',exact:true}).press('Enter');assert.equal(await comparison().count(),0);
    assert.equal(pick('scene_preview').length,1);assert.equal(pick('confirm').length,0);
    holdPreviewComparison=true;await open();const heldPreview=await waitResult(row=>row.req===pick('scene_preview').at(1));
    checkWire(heldPreview);assert.equal(heldPreview.req.n,preview.req.n);assert.equal(holdPreviewComparison,false);assert(releasePreviewComparison);
    assert.equal(await comparison().count(),0,'actual response held before mount');
    const beforeNav=await card().evaluate(el=>{
     const panel=el.getRootNode().host,markers=el.querySelectorAll('details[data-ps-scope-dry]');
     window.sceneOldPreviewCard=el;window.sceneOldPreviewMarker=markers[0];window.sceneOldPreviewSeq=panel.seq;
     return {hasQuery:!!el.ownerDocument.defaultView.location.search,jumpHost:panel.nativeZoneJumpHost(),historyWindow:!!panel.nativeZoneHistoryWindow(),
      cardConnected:el.isConnected,markerCount:markers.length,markerHidden:markers[0]?.hidden===true};
    });
    console.log('Scene preview before actual overview destination',JSON.stringify(beforeNav));
    assert.deepEqual(beforeNav,{hasQuery:false,jumpHost:false,historyWindow:true,cardConnected:true,markerCount:1,markerHidden:true});
    const navWorkspaceBefore=previewWorkspaceRequests.length;
    // Real deliberate same-document panel navigation. Its normal overview
    // request is unrelated; no new scene read may be generated by release.
    await panel().getByRole('navigation',{name:'Navigation in dieser Zone',exact:true}).getByRole('button',{name:'Alle Zonen',exact:true}).press('Enter');
    await panel().getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
    await panel().locator('[data-ps-zone-overview]').waitFor();assert.equal(await sameHost(),true);
    assert.equal(await panel().evaluate(el=>el.ha.user.id),actor);
    const afterNav=await panel().evaluate(el=>({hasQuery:!!el.ownerDocument.defaultView.location.search,jumpHost:el.nativeZoneJumpHost(),historyWindow:!!el.nativeZoneHistoryWindow(),
      anchorNull:el.anchor===null,seqChanged:el.seq!==window.sceneOldPreviewSeq,
      oldCardConnected:window.sceneOldPreviewCard.isConnected,oldMarkerConnected:window.sceneOldPreviewMarker.isConnected,
      oldRootStillCurrent:window.sceneOldPreviewCard.getRootNode()===el.shadowRoot,rosterVisible:!!el.shadowRoot.querySelector('[data-ps-zone-overview]')?.getClientRects().length,
      focusInOldCard:window.sceneOldPreviewCard.contains(el.shadowRoot.activeElement)}));
    const navReads=previewWorkspaceRequests.slice(navWorkspaceBefore);
    console.log('Scene preview after actual overview destination',JSON.stringify({...afterNav,
      currentSceneCardCount:await card().count(),currentSceneCardVisible:await card().count()?await card().first().isVisible():false,
      overviewReads:navReads.filter(anchor=>anchor===null).length,selectedReads:navReads.filter(anchor=>anchor===scope.anchor).length}));
    assert.deepEqual(afterNav,{hasQuery:false,jumpHost:false,historyWindow:true,anchorNull:true,seqChanged:true,oldCardConnected:false,oldMarkerConnected:false,oldRootStillCurrent:false,rosterVisible:true,focusInOldCard:false});
    assert.equal(navReads.filter(anchor=>anchor===null).length,1);assert.equal(navReads.filter(anchor=>anchor===scope.anchor).length,0);
    assert.equal(await card().count(),0);
    const selectedBeforeRelease=previewWorkspaceRequests.filter(anchor=>anchor===scope.anchor).length;
    releasePreviewComparison();await page.waitForTimeout(250);
    assert.equal(previewWorkspaceRequests.filter(anchor=>anchor===scope.anchor).length,selectedBeforeRelease,'no selected scope re-read after held reply');
    assert.equal(await sameHost(),true);assert.equal(await card().count(),0);assert.equal(await panel().locator('.ps-scene-confirm').count(),0);
    assert.equal(pick('scene_preview').length,2);assert.equal(pick('confirm').length,0);assert.equal(pick('scene_difference').length,0);assert.equal(pick('scene_aftercheck_watch').length,0);assert.deepEqual(forbidden,[]);
    const audit=await auditReadOnly();assert.equal(audit.state_listener_delta,before.state_listener_delta);
    console.log('PASS genuine isolated stock Native scene preview current-to-target '+JSON.stringify({core:fixture.version,width,actualRows:2,sameActorSocketDocument:true,naturalReady:fixture.natural_ready,postsetupServices:0,postsetupRegistry:0,unchangedExactStates:true,explicitPreviewReads:2,heldOriginalReplyRetired:true,observationWatchReads:0,comparisonReadRequests:0,addedSelectedScopeReadsAfterRelease:0,commands:0,deliberateLocalAlleZonenNavigation:true,sidebarTitle:false}));
    if(combinedBrain){
     const checkSame=async()=>{assert.equal(await sameHost(),true);assert.deepEqual(await panel().evaluate(el=>[el.ha.user.id,el.ha.user.is_admin]),[actor,true]);assert(authenticatedSockets.has(preview.req.n));assert.equal(socketNumber,preview.req.n);assert.equal(context.pages().length,1);};
     const checkPair=(from,where)=>{const actual=brainRequests.slice(from).filter(row=>row.anchor===scope.anchor);const workspace=actual.filter(row=>row.device===true&&row.rules===true&&row.type===comp('workspace')),topology=actual.filter(row=>row.type===comp('brain_topology'));
      assert.equal(workspace.length,1,where+' exact device+rule workspace');assert.equal(topology.length,1,where+' exact topology');assert.equal(actual.length,2,where+' no duplicate selected structural reads');
      assert(actual.every(row=>row.n===preview.req.n));const w=brainReceipts.find(row=>row.req===workspace[0]),t=brainReceipts.find(row=>row.req===topology[0]);assert(w?.success&&t?.success,where+' actual selected receipts');
      assert.equal(w.standalone,1);assert.equal(w.grouped,0);assert.equal(w.scene?.length,1);const scene=w.scene[0];assert.deepEqual({entity:scene.entity,name:scene.name,revision:scene.revision,targets:scene.targets,watch:scene.aftercheck_watch_supported},{entity:scope.entity,name:'Aftercheck fixture',revision:scope.revision,targets:2,watch:true});assert(!['from_dashboard','dry_only','copy'].some(key=>Object.hasOwn(scene,key)));return actual.length;};
     const checkSceneMap=async(where,root)=>{const inventory=root.locator('[data-brain-complete-inventory]'),row=inventory.locator('[data-brain-inventory-entity="'+scope.entity+'"]');await row.waitFor({state:'attached'});assert.equal(await row.count(),1);assert.equal(await row.locator('strong').textContent(),'Aftercheck fixture');assert.equal(await row.locator('button,a,[role="button"]').count(),0);
      const marker=root.locator('.brain-figure [data-brain-key="'+scope.entity+'"]'),named=root.locator('[data-brain-node-entity="'+scope.entity+'"]');await marker.waitFor({state:'attached'});assert.equal(await marker.count(),1);assert.match(await marker.getAttribute('title'),/^Aftercheck fixture/);assert.equal(await named.count(),1);assert.match(await named.textContent(),/Aftercheck fixture/);assert.equal(await named.locator('button,a,[role="button"]').count(),0);
      const currentReads=brainRequests.length;if(!await inventory.evaluate(el=>el.open)){await inventory.locator('summary').press('Enter');await row.waitFor({state:'visible'});}else await row.waitFor({state:'visible'});
      await page.waitForTimeout(250);assert.equal(brainRequests.length,currentReads,where+' passive inventory no structural re-read');await checkSame();};
     await checkSame();const fullFrom=brainRequests.length;
     await panel().getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'3D-Brain',exact:true}).press('Enter');
     await panel().getByRole('heading',{name:'3D-Brain',exact:true}).waitFor();await panel().getByRole('button',{name:'In anchor zoomen',exact:true}).press('Enter');
     await panel().getByRole('heading',{name:'Zonenkarte: anchor',exact:true}).waitFor();await checkSceneMap('Full',panel());assert.equal(checkPair(fullFrom,'Full'),2);const fullReads=brainRequests.length;
     await panel().getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'Habitus-Zonen',exact:true}).press('Enter');
     await panel().getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();const overview=panel().locator('[data-ps-zone-overview] > li > button.ps-zone-open'),exact=overview.filter({has:page.locator('[data-ps-presence-anchor="binary_sensor.anchor"]')});await exact.waitFor();assert.equal(await overview.count(),1);assert.equal(await exact.count(),1);assert.equal(await exact.locator('strong').textContent(),'anchor');
     assert.equal(brainRequests.length,fullReads,'ordinary overview not another selected structural query');const miniFrom=brainRequests.length;await exact.press('Enter');
     const mini=panel().locator('[data-ps-mini-brain]');await mini.waitFor();if(!await mini.evaluate(el=>el.open)){await mini.locator('summary').press('Enter');}
     await mini.getByRole('heading',{name:'Zonenkarte: anchor',exact:true}).waitFor();const deep=mini.getByRole('button',{name:'Regelstruktur und Gerätegruppen laden',exact:true});if(await deep.isVisible())await deep.press('Enter');
     const miniInventory=mini.locator('[data-brain-complete-inventory]'),miniRow=miniInventory.locator('[data-brain-inventory-entity="'+scope.entity+'"]'),miniMap=mini.locator('.brain-figure'),miniMarker=miniMap.locator('[data-brain-key="'+scope.entity+'"]');
     await miniRow.waitFor({state:'attached'});assert.equal(await miniRow.count(),1);assert.equal(await miniRow.locator('strong').textContent(),'Aftercheck fixture');assert.equal(await miniRow.locator('button,a,[role="button"]').count(),0);assert.equal(await miniMarker.count(),0,'default Mini compact map omits standalone scene');
     assert.equal(checkPair(miniFrom,'Mini compact'),2);await checkSame();const miniDensityReads=brainRequests.length;
     const density=mini.getByRole('button',{name:'Alle geladenen Entitäten anzeigen',exact:true});await density.waitFor();assert.equal(await density.count(),1);await density.press('Enter');assert.equal(await miniMap.getAttribute('data-brain-coverage-map'),'groups');
     const scenes=miniMap.locator('[data-brain-coverage-group="scenes"]');await scenes.waitFor();assert.equal(await scenes.count(),1);await scenes.press('Enter');assert.equal(await miniMap.getAttribute('data-brain-coverage-map'),'page');
     await checkSceneMap('Mini density',mini);assert.equal(await miniMarker.getAttribute('data-brain-coverage-role'),'primary');assert.equal(brainRequests.length,miniDensityReads,'deliberate density and group navigation add no structural reads');assert.equal(checkPair(miniFrom,'Mini'),2);await checkSame();
     console.log('PASS Mini compact inventory and deliberate Scenes density group '+JSON.stringify({defaultInventory:true,defaultMarkerAbsent:true,exactPrimaryMarker:true,addedStructuralReads:0,sameActorDocumentSocket:true}));
     const finalBrainReads=brainRequests.length;await panel().getByRole('navigation',{name:'Navigation in dieser Zone',exact:true}).getByRole('button',{name:'Alle Zonen',exact:true}).press('Enter');await panel().getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();await panel().locator('[data-ps-zone-overview]').waitFor();assert.equal(await panel().evaluate(el=>el.anchor===null),true);assert.equal(await mini.count(),0);await page.waitForTimeout(250);assert.equal(brainRequests.length,finalBrainReads);await checkSame();
     assert.equal(pick('scene_preview').length,2);assert.equal(pick('confirm').length,0);assert.equal(pick('scene_difference').length,0);assert.equal(pick('scene_aftercheck_watch').length,0);assert.deepEqual(forbidden,[]);const combinedAudit=await auditReadOnly();assert.equal(combinedAudit.state_listener_delta,before.state_listener_delta);
     console.log('PASS genuine combined scene and standalone Brain '+JSON.stringify({core:fixture.version,width,actualSafeScene:true,fullStandaloneScene:true,miniStandaloneScene:true,exactSelectedStructuralReads:{full:2,mini:2},passiveInventoryAddedStructuralReads:0,sameActorDocumentSocket:true,postsetupServices:0,postsetupRegistry:0,unchangedExactStates:true,commands:0,strictSceneReceiptRetained:true,normalViewLifecycleReadsSeparate:true}));
    }
    await context.close();continue;
   }
   if(!staged){
    assert.equal(preview.result.aftercheck_id,undefined);
    assert.equal(preview.result.aftercheck_available,undefined);
    await card().getByRole('button',{name:'Abbrechen',exact:true}).press('Enter');
    assert.equal(await review().count(),0);
    const audit=await command('audit');assert.equal(audit.scene_calls,0);assert.equal(audit.event_count,0);
    assert.equal(pick('scene_difference').length,0);assert.equal(pick('scene_aftercheck_watch').length,0);assert.deepEqual(forbidden,[]);
    console.log(width+': genuine stock native explicit default-off fixture; no capability, no observer preview flag, no scene start or result read');
    await context.close();continue;
   }
   const firstId=preview.result.aftercheck_id;assert(/^[a-f0-9]{32}$/.test(firstId));
   assert.equal(preview.result.aftercheck_available,true);assert.notEqual(firstId,preview.result.proof);
   await yes();
   const confirm=await waitResult(row=>row.req.type===comp('confirm'));
   assert.equal(confirm.success,true);assert.equal(confirm.result.status,'submitted');
   assert.equal(confirm.req.proof,preview.result.proof);assert.equal(confirm.req.n,preview.req.n);
   assert(held);assert.equal(await review().count(),0,'no review until actual delayed receipt');
   const foreign=await command('foreign',{id:firstId});assert.equal(foreign.foreign_denied,true);
   const audit=await command('audit',{context:confirm.result.context});
   assert.equal(audit.scene_calls,1);assert.equal(audit.exact_reached,2);assert.equal(audit.targets_current,true);
   await review().waitFor();assert(deliveredAt-serverReceiptAt>=2900,'real receipt delayed, no fabricated event');
   assert.equal(await review().isDisabled(),true);
   await page.waitForTimeout(900);assert.equal(await review().isDisabled(),true);assert.equal(pick('scene_difference').length,0);
   await page.waitForFunction(el=>!el.disabled,await review().elementHandle(),{timeout:8000});
   assert(mono()-deliveredAt>=1950,'receipt-based window, not click based');
   assert.equal(pick('scene_difference').length,0);
   await review().press('Enter');
   const watched=await waitResult(row=>row.req.type===comp('scene_aftercheck_watch'));
   assert.equal(watched.success,true);expectScope(watched.req,undefined);
   assert.equal(watched.req.aftercheck_id,firstId);assert.equal(watched.req.n,preview.req.n);
   const inspected=await waitResult(row=>row.req.type===comp('scene_difference'));
   assert(watched.ack<inspected.req.sent,'actual watch ACK before one deliberate read');
   assert.equal(inspected.success,true);expectScope(inspected.req,undefined);
   assert.equal(inspected.req.include_scene_aftercheck,true);assert.equal(inspected.req.aftercheck_id,firstId);
   assert.equal(inspected.req.n,preview.req.n);assert.equal(inspected.result.aftercheck.aftercheck_id,firstId);
   assert.equal(inspected.result.aftercheck.status,'observed');
   assert.deepEqual(new Set(inspected.result.aftercheck.rows.map(row=>row.status)),new Set(['reached_currently_target']));
   await resultPanel().getByText(/Kurzes beobachtetes HA-Zustandsfenster, kein Nachweis der physischen Gerätewirkung/).waitFor();
   assert.equal(await resultPanel().locator('li').count(),2);assert.equal(await review().isDisabled(),true);
   assert.equal(pick('scene_difference').length,1);assert.deepEqual(forbidden,[]);
   assert.equal(await panel().evaluate(n=>n.ha.user.id),actor);
   assert.equal(await panel().evaluate(el=>window.sceneProofPanel===el&&window.sceneProofDocument===el.ownerDocument&&window.sceneProofConnection===el.ha.connection),true);
   const endedAudit=await command('audit',{context:confirm.result.context});
   // The genuine stock frontend itself owns one state stream after login.
   // The finite observer must release its extra listener, not that host stream.
   assert.equal(endedAudit.state_listener_delta,before.state_listener_delta);
   assert.equal(endedAudit.scene_calls,1);assert.equal(endedAudit.exact_reached,2);
   // Independent true actor/scope invalidation after already displayed
   // evidence or after the actual backend result is held in browser transport.
   for(const withdrawal of ownerCase?['registry_revoke','remove_owner_token']:['registry_revoke','revoke']){
    await command('reset');await showZone();
    const starts=pick('scene_preview').length,confirmCount=pick('confirm').length,
      reviewCount=pick('scene_difference').length,watchCount=pick('scene_aftercheck_watch').length;
    await open();await yes();
    const submitted=await waitResult(row=>row.req.type===comp('confirm')&&row.req===pick('confirm').at(confirmCount));
    assert.equal(pick('scene_preview').length,starts+1);assert.equal(submitted.result.status,'submitted');
    await review().waitFor();await page.waitForFunction(el=>!el.disabled,await review().elementHandle(),{timeout:8000});
    assert.equal(pick('scene_aftercheck_watch').length,watchCount);
    releaseInspection=null;holdInspection=withdrawal==='revoke';
    await review().press('Enter');
    const watch=await waitResult(row=>row.req===pick('scene_aftercheck_watch').at(watchCount));
    const evidence=await waitResult(row=>row.req===pick('scene_difference').at(reviewCount));
    assert(watch.success&&watch.ack<evidence.req.sent&&evidence.success&&evidence.result.aftercheck.status==='observed');
    if(withdrawal==='revoke'){assert.equal(holdInspection,false);assert(releaseInspection);assert.equal(await resultPanel().locator('li').count(),0);}
    else await resultPanel().locator('li').first().waitFor();
    const unrelated=await command('unrelated_user');assert.equal(unrelated.viewer_admin,false);assert.equal(unrelated.admin,true);
    await sleep(200);assert.equal(notices.filter(item=>item.req===watch.req).length,0,'unrelated actual user update');
    const started=mono();
    if(withdrawal==='remove_owner_token'){
     const auth=auths.get(watch.req.n);assert(auth?.confirmed,'actual exact owner issuer');
     const beforeAuth=socketNumber,removed=await command(withdrawal,{id:auth.id});assert(removed.owner_token_removed);
     const until=mono()+3000;while(mono()<until&&!serverCloses.some(item=>item.n===watch.req.n&&item.at>=started))await sleep(10);
     assert(serverCloses.some(item=>item.n===watch.req.n&&item.at>=started),'stock token removal closed actual exact socket');
     await resultPanel().waitFor({state:'detached',timeout:3000});
     const seen=pick('scene_difference').length,seenWatch=pick('scene_aftercheck_watch').length;
     await page.setViewportSize({width:Math.max(width,1280),height:900});
     if(packaged)await loginApp();else assert.equal(await loginHost({afterRevocation:true}),actor);
     await showZone();await page.setViewportSize({width,height:900});
     assert([...auths].some(([n,item])=>n>beforeAuth&&item.confirmed&&item.id!==auth.id));
     assert.equal(await resultPanel().count(),0);assert.equal(pick('scene_difference').length,seen);assert.equal(pick('scene_aftercheck_watch').length,seenWatch);
     console.log('PASS stock OWNER finite refresh-token removal, genuine server-originated exact physical socket close, fresh same OWNER auth no old watch/result revival');
     continue;
    }
    const changed=await command(withdrawal);assert.equal(changed.scene_calls,1);
    const until=mono()+1000;while(mono()<until&&!notices.some(item=>item.req===watch.req))await sleep(10);
    assert.equal(notices.filter(item=>item.req===watch.req).length,1,'fixed actual notice');
    assert(notices.find(item=>item.req===watch.req).at-started<1000,'actual notice within one second');
    await resultPanel().waitFor({state:'detached',timeout:1000});
    console.log(withdrawal+': actual notice/UI withdrawal '+Math.round(mono()-started)+'ms, same actor facade may still be admin');
    if(releaseInspection){try{releaseInspection();}catch{}releaseInspection=null;await page.waitForTimeout(100);}
    assert.equal(await resultPanel().locator('li').count(),0);
    assert.equal(pick('scene_difference').length,reviewCount+1);
    assert.equal(pick('scene_aftercheck_watch').length,watchCount+1);
    assert.deepEqual(forbidden,[]);
    if(withdrawal==='revoke'){
     const restored=await command('restore');assert(restored.admin);
     await sleep(200);assert.equal(await resultPanel().count(),0);assert.equal(pick('scene_difference').length,reviewCount+1);
     assert.equal(pick('scene_aftercheck_watch').length,watchCount+1);
     console.log('PASS actual restored role and late held receipt no revival or extra watch/read');
    }
   }
   assert.equal(context.pages().length,1);
   console.log(width+': genuine stock '+(packaged?'embedded App real PKCE (Supervisor ingress stub)':'native')+' warm login observed exact original scene leaves after deliberately delayed submitted receipt; same authenticated socket, one explicit result, foreign/revoked/registry denied, no added action or polling; isolated fixture only');
   await context.close();
  }
  await browser.close();browser=null;child.stdin.end();
  const outcome=await Promise.race([ended,sleep(15000).then(()=>null)]);
  assert(outcome&&outcome.code===0,JSON.stringify(outcome));
 }finally{
  await browser?.close();
  if(child.exitCode===null){child.stdin.end();child.kill();}
  if(app?.exitCode===null){app.stdin.end();app.kill();}
  if(temp)fs.rmSync(temp,{recursive:true,force:true});
  lines.close();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
