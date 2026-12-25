'use strict';
// Actual stock HA host + optionally actual embedded App/PKCE, disposable
// Supervisor ingress metadata only is intercepted. No device or household IO.
const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path'),fs=require('node:fs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'..'),width=Number(process.env.PROBE_WIDTH||1280),packaged=process.env.PROBE_SURFACE==='app',probeCase=process.env.PROBE_CASE||'base';
assert(['base','role','held-role','owner','bfcache'].includes(probeCase));const ownerCase=probeCase==='owner',naturalReady=process.env.PROBE_READY==='natural';
if(probeCase==='bfcache')assert(naturalReady,'browser history probe uses natural-ready source');
function start(exe,script,args,prefix){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const lines=readline.createInterface({input:child.stdout});
 function receive(prefix,timeout=150000){return new Promise((ok,fail)=>{
  const stop=()=>{clearTimeout(timer);lines.off('line',line);child.off('exit',exit);};
  const exit=()=>{stop();fail(Error('fixture exited'));};
  const line=raw=>{if(!raw.startsWith(prefix))return;stop();ok(JSON.parse(prefix.startsWith('{')?raw:raw.slice(prefix.length)));};
  const timer=setTimeout(()=>{stop();fail(Error('fixture timeout: '+prefix));},timeout);lines.on('line',line);child.once('exit',exit);
 });}
 return {child,lines,receive,ready:receive(prefix)};
}
(async()=>{
 let browser;
 const args=['--historical-pin-browser',...(packaged?['--historical-pin-app-browser']:[]),...(ownerCase?['--historical-pin-owner-browser']:[]),...(naturalReady?['--historical-pin-natural-ready']:[])];
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/test_disposable_ha_active_path.py',args,'PILOTSUITE_PROTOCOL:');
 const temp=packaged?fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-historical-pin-app-host-')):null;
 const app=packaged?start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[temp,'empty'],'{"workspace"'):null;
 const command=async(op,opaque='')=>{const promise=core.receive('PILOTSUITE_ACK:',20000);core.child.stdin.write(op+(opaque?' '+opaque:'')+'\n');const result=await promise;assert.equal(result.op,op);return result;};
 try{
  const [fixture,ap]=await Promise.all([core.ready,app?.ready??Promise.resolve(null)]),origin='http://127.0.0.1:'+fixture.port;
  assert(['2026.12.2','2026.12.3'].includes(fixture.version)&&fixture.default_gate_off===!naturalReady&&fixture.natural_ready===naturalReady&&fixture.owner===ownerCase);
  if(naturalReady){assert.equal(fixture.source_ready,true,'true source readiness, no fixture gate flip');assert.equal(fixture.natural_ready_checks,true);
   console.log('PASS natural-ready exact stock admin/owner capability; reader/watch denied, ordinary topology/runs intact, legacy nonce-less and unmatched watch denied');}
  const appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname;
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  // Stock frontend cold narrow login has separately known limitations;
  // warm at real desktop then verify actual target viewport after login.
  const context=await browser.newContext({viewport:{width:Math.max(width,1280),height:900},locale:'en-US'});
  if(probeCase==='bfcache')await context.addInitScript(()=>{
   window.__psHistoryPageShow={last:null};
   addEventListener('pagehide',()=>{window.__psHistoryPageShow.last=null;});
   addEventListener('pageshow',event=>{window.__psHistoryPageShow.last=event.persisted===true;});
  });
  const page=await context.newPage();page.setDefaultTimeout(25000);
  const watches=[],unsubs=[],opted=[],ordinary=[],writes=[],mock=[],notices=[],broad=[],serverCloses=[],auths=new Map();let serial=0,socketNo=0,held=null,hold=false;const servers=new Map();
  const forbiddenPinStock=new Set(['automation_reloaded','user_updated','user_removed']);
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const connection=++socketNo,server=socket.connectToServer();servers.set(connection,{server,socket});
   const active=new Map(),eventIds=new Map();
   if(ownerCase)server.onClose((code,reason)=>{serverCloses.push({connection,at:performance.now()});
     // This is the actual server-originated closure, not a forced client close.
     void socket.close({code,reason}).catch(()=>{});});
   socket.onMessage(raw=>{
    const r=typeof raw==='string'?JSON.parse(raw):null;let result;
    if(ownerCase&&r?.type==='auth'&&typeof r.access_token==='string'){
     // Only issuer ID from this disposable login, never retain/send the bearer.
     let id=null;try{id=JSON.parse(Buffer.from(r.access_token.split('.')[1],'base64url').toString('utf8')).iss;}catch{}
     if(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id))auths.set(connection,{id,confirmed:false});
    }
    if(packaged&&r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
    else if(packaged&&r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(packaged&&r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
    else if(packaged&&r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
    if(r?.type==='pilotsuite_single_action/historical_pin_watch'){
     assert.equal(r.anchor,fixture.anchor);assert.equal(r.rule,fixture.rule);assert.match(r.nonce,/^[a-f0-9]{32}$/);
     assert.deepEqual(Object.keys(r).sort(),['anchor','id','nonce','rule','type']);
     const w={connection,id:r.id,type:r.type,nonce:r.nonce,sent:++serial};watches.push(w);active.set(r.id,w);eventIds.set(r.id,w);
    }else if(r?.type==='subscribe_events'&&forbiddenPinStock.has(r.event_type)){
     broad.push({connection,type:r.event_type});
    }else if(r?.type==='unsubscribe_events'){
     const unsub={connection,id:r.id,subscription:r.subscription,sent:++serial};unsubs.push(unsub);active.set(r.id,unsub);
    }else if(r?.historical_pin_rule){
     assert.equal(r.historical_pin_rule,fixture.rule);assert.equal(r.anchor,fixture.anchor);
     assert(['pilotsuite_single_action/brain_topology','pilotsuite_single_action/brain_runs'].includes(r.type));
     assert.match(r.historical_pin_nonce,/^[a-f0-9]{32}$/);assert.deepEqual(Object.keys(r).sort(),['anchor','historical_pin_nonce','historical_pin_rule','id','type']);
     const entry={connection,id:r.id,type:r.type,nonce:r.historical_pin_nonce,sent:++serial};opted.push(entry);active.set(r.id,entry);
    }else if(r?.type?.startsWith('pilotsuite_single_action/')||r?.type==='history/history_during_period')ordinary.push({connection,type:r.type,anchor:r.anchor});
    if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
       /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants|change)$/.test(r?.type??''))writes.push(r.type);
    server.send(raw);
   });
   server.onMessage(raw=>{
    const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
    const messages=Array.isArray(decoded)?decoded:[decoded];let delayed=null;
    for(const r of messages){
     if(ownerCase&&r?.type==='auth_ok'&&auths.has(connection))auths.get(connection).confirmed=true;
     if(r?.type==='event'&&eventIds.has(r.id)){
      assert.deepEqual(Object.keys(r).sort(),['event','id','type']);assert.deepEqual(r.event,{invalidated:true});
      notices.push({connection,id:r.id,observed:++serial,at:performance.now()});
     } // Never log or store an event payload or context.
     if(r?.type==='result'&&active.has(r.id)){
      const entry=active.get(r.id);active.delete(r.id);entry.ack=++serial;entry.success=r.success;entry.error=r.error?.code??null;
      if(entry.type?.endsWith('/brain_topology')){
       const rule=r.result?.rules?.find(row=>row.entity===fixture.rule);entry.witness=rule?.historical_pin_revision;
      }else if(entry.type?.endsWith('/brain_runs')){
       entry.witness=r.result?.runs?.find(row=>row.rule===fixture.rule)?.historical_pin_revision;
       if(hold&&r.success){assert(!held&&!delayed);delayed=r;hold=false;}
      }
     }
    }
    // Real stock frames may coalesce unrelated events/results. Forward all
    // original non-target objects in relative order, hold only the unchanged
    // exact selected result in its original scalar/array protocol format.
    if(delayed){
     if(Array.isArray(decoded)){
      const remaining=messages.filter(row=>row!==delayed);if(remaining.length)socket.send(JSON.stringify(remaining));
      held=()=>socket.send(JSON.stringify([delayed]));
     }else held=()=>socket.send(raw);
     return;
    }
    socket.send(raw);
   });
  });
  await context.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
   if(appURL&&u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});}
   return r.continue();
  });
  async function loginHost({afterRevocation=false}={}){
   const username=page.locator('input[name="username"]');
   if(afterRevocation){
    // Stock HA may itself navigate after token loss. Wait for its actual
    // login view before any deliberate navigation, never clear stored auth.
    try{await username.waitFor({timeout:12000});}
    catch{
     const safe=await page.evaluate(()=>({path:location.pathname,ready:document.readyState,
       connected:document.querySelector('home-assistant')?.hass?.connection?.connected===true,
       hasLogin:!!document.querySelector('input[name="username"]')})).catch(()=>null);
     console.log('Disposable fresh authorization current view '+JSON.stringify(safe));
     if(!await username.isVisible())await page.goto(origin+'/profile/general',{waitUntil:'domcontentloaded'});
    }
   }else await page.goto(origin+'/profile/general');
   await username.fill(fixture.username);await page.locator('input[name="password"]').fill(fixture.password);
   await page.getByRole('button',{name:/^(log in|sign in)$/i}).press('Enter');
   await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
   return page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);
  }
  const actor=await loginHost();assert(actor);
  let view=page;
  async function loginApp(){
   await page.goto(origin+'/fixture_pilot_app');const ha=page.locator('ha-panel-app');await ha.waitFor();view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');
   await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
   const close=view.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
   const connect=view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([page.waitForEvent('popup'),connect.click()]);
   await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
   if(await field.isVisible()){await field.fill(fixture.username);await login.locator('input[name="password"]').fill(fixture.password);await login.locator('input[name="password"]').press('Enter');}
   assert(mock.includes('supervisor/ingress/info'));
  }
  if(packaged)await loginApp();else{await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});}
  const panel=view.locator('ps-zone-action').first();await panel.waitFor({timeout:60000});
  await panel.evaluate(async(node,{actor,packaged})=>{
   const until=Date.now()+15000;while(!node.ha?.connection?.connected&&Date.now()<until)await new Promise(r=>setTimeout(r,25));
   if(node.ha?.user?.id!==actor||!node.ha?.connection?.connected||node.ha.user.is_admin!==true||(node.dataset.pilotAppShell==='true')!==packaged)throw Error('wrong actual actor/connection');
  },{actor,packaged});
  if(ownerCase)assert.equal(await panel.evaluate(n=>n.ha.user.is_owner),true);
  await page.setViewportSize({width,height:900});assert.equal(page.viewportSize().width,width);
  const showMenu=async()=>{if(packaged){const toggle=view.getByRole('button',{name:'Menü öffnen',exact:true});if(await toggle.isVisible())await toggle.click();}};
  const status=panel.locator('.brain-historical-pin-status'),historic=panel.locator('.brain-historical-selection'),pin=()=>panel.getByRole('button',{name:'Spur festhalten',exact:true});
  const card=panel.locator('[data-ps-zone-overview] > li > button.ps-zone-open');
  async function enterZone(){
   const runs=panel.locator('.ps-zone-runs');
   if(!await card.first().isVisible()&&!await runs.isVisible()){
    if(packaged){await showMenu();const branch=view.locator('.ps-sidebar-zones');if(!await branch.evaluate(el=>el.open))await branch.locator('summary').click();await branch.getByRole('link',{name:'Zonenübersicht',exact:true}).click();}
    else await panel.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'Habitus-Zonen',exact:true}).press('Enter');
   }
   // Stock native navigation can retain its exact currently selected zone.
   // Accept only the real visible zone card or exact selected run section.
   try{
    await Promise.race([card.first().waitFor(),runs.waitFor()]);
    if(await card.first().isVisible()){assert.equal(await card.count(),1);await card.first().press('Enter');}
    await runs.waitFor();assert.deepEqual(await panel.evaluate(n=>[n.anchor,n.ha.user.id]),[fixture.anchor,actor]);
   }catch(error){
    const actual=await panel.evaluate((n,actor)=>({scope:n.anchor??null,view:n.nativeView??null,offline:!!n.offline,connected:n.ha?.connection?.connected===true,
      sameActor:n.ha?.user?.id===actor,admin:n.ha?.user?.is_admin===true,headings:[...n.shadowRoot.querySelectorAll('h1,h2')].slice(0,6).map(el=>el.textContent.slice(0,100)),
      zoneCards:n.shadowRoot.querySelectorAll('[data-ps-zone-overview] > li > button.ps-zone-open').length,runSections:n.shadowRoot.querySelectorAll('.ps-zone-runs').length}),actor).catch(()=>null);
    console.error('Disposable fixture reentry actual view '+JSON.stringify(actual));throw error;
   }
  }
  async function openHistorical(){
   await enterZone();const runs=panel.locator('.ps-zone-runs');if(!await runs.evaluate(el=>el.open))await runs.locator('summary').press('Enter');
   const open=runs.getByRole('button',{name:'Regelschritt im Brain ansehen · Chain Fixture',exact:true}).first();await open.waitFor();await open.press('Enter');
   await historic.getByText(/Historischer Regelschritt:/).waitFor();await pin().waitFor();
   assert.equal(await panel.evaluate(n=>n.ha.user.id),actor);
   assert.equal(await panel.locator('.brain-verified-live').count(),0);
  }
  async function settled(predicate,timeout=8000){const end=performance.now()+timeout;while(!predicate()&&performance.now()<end)await new Promise(r=>setTimeout(r,20));assert(predicate(),'wire condition not met');}
  async function startPin({heldRead=false}={}){
   const w=watches.length,o=opted.length,u=ordinary.length,s=unsubs.length,b=broad.length,started=performance.now();hold=heldRead;await pin().press('Enter');
   try{await settled(()=>opted.length===o+2&&opted.slice(o).every(entry=>entry.success===true));}
   catch(error){console.error('Disposable pin ACK diagnostic '+JSON.stringify({watch:watches.slice(w).map(({type,success,error})=>({type,success,error})),
      opted:opted.slice(o).map(({type,success,error})=>({type,success,error})),status:await status.textContent().catch(()=>null)}));throw error;}
   const current=opted.slice(o),connection=current[0].connection,newWatches=watches.slice(w);
   assert.equal(current[1].connection,connection);assert.deepEqual(new Set(current.map(item=>item.type)),new Set(['pilotsuite_single_action/brain_topology','pilotsuite_single_action/brain_runs']));
   assert.equal(newWatches.length,1,'one exactly actor-bound custom watch');const watch=newWatches[0];assert.equal(watch.connection,connection);
   assert(watch.success===true&&watch.ack<Math.min(...current.map(item=>item.sent)),'notify ACK before opt-in read');
   assert(current.every(item=>item.nonce===watch.nonce));assert.equal(broad.length,b,'no added stock broad reload/user watch');
   assert.equal(current[0].witness,current[1].witness);assert.match(current[0].witness,/^[a-f0-9]{64}$/);
   assert.equal(ordinary.length,u,'no extra ordinary workspace/history read from pin');
   if(heldRead)await settled(()=>!!held);else{
    await status.getByText(/Spur festgehalten · Laufbeginn/).waitFor();
    assert(!(await status.innerText()).includes(current[0].witness));assert.equal(await panel.locator('.brain-verified-live').count(),0);
   }
   return {connection,watch,current,u,s,b,started};
  }
  const matchingNotices=scope=>notices.filter(n=>n.connection===scope.connection&&n.id===scope.watch.id);
  async function drained(pinScope,{allowSocketClose=false}={}){
   if(!allowSocketClose){
    await settled(()=>unsubs.slice(pinScope.s).some(u=>u.connection===pinScope.connection&&u.subscription===pinScope.watch.id&&u.ack));
    const [unsub,...duplicates]=unsubs.slice(pinScope.s).filter(u=>u.connection===pinScope.connection&&u.subscription===pinScope.watch.id);
    assert.equal(duplicates.length,0);assert(unsub.success===true||unsub.error==='not_found'&&matchingNotices(pinScope).length===1,
      'explicit unsubscribe succeeded or server had already cleaned exact invalidated subscription');
   }
   assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
   assert.equal(opted.at(-1),pinScope.current[1],'no automatic opt-in');assert.equal(broad.length,pinScope.b);
  }
  if(probeCase==='bfcache'){
   await openHistorical();const transition=await startPin();
   function capturePinWire(scope){
    assert.equal(opted.at(-1),scope.current[1]);
    return {o:opted.length,last:opted.at(-1),w:watches.length,b:broad.length};
   }
   function unchangedPinWire(before,phase){
    assert.equal(opted.length,before.o,'no automatic opt-in '+phase);
    assert.equal(opted.at(-1),before.last,'exact previous opt-in identity '+phase);
    assert.equal(watches.length,before.w,'no automatic actor-bound watch '+phase);
    assert.equal(broad.length,before.b,'no automatic broad watch '+phase);
   }
   async function navigateAwayAndBack(scope){
    await panel.evaluate(n=>{n.ownerDocument.defaultView.__psHistoryPanel=n;});
    const before=capturePinWire(scope);
    const priorHistoryReads=ordinary.filter(entry=>['pilotsuite_single_action/brain_runs','pilotsuite_single_action/brain_topology'].includes(entry.type)).length;
    await page.goto(origin+'/profile/general');await page.goBack({waitUntil:'domcontentloaded'});
    const persisted=await page.waitForFunction(()=>typeof window.__psHistoryPageShow?.last==='boolean',{},{timeout:20000}).then(handle=>handle.jsonValue());
    // waitForFunction only returns a boolean predicate, read actual event flag.
    const topPersisted=await page.evaluate(()=>window.__psHistoryPageShow?.last===true);
    assert.equal(persisted,true); // the observed event really occurred
    const sameOwnerDocument=topPersisted&&await panel.evaluate((n,actor)=>n.ownerDocument.defaultView.__psHistoryPanel===n&&n.ha.user.id===actor&&
        n.ownerDocument.defaultView.__psHistoryPageShow?.last===true,actor).catch(()=>false);
    const actualPersisted=!!sameOwnerDocument;
    unchangedPinWire(before,'after browser Back');
    assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
    if(actualPersisted){
     assert.equal(ordinary.filter(entry=>['pilotsuite_single_action/brain_runs','pilotsuite_single_action/brain_topology'].includes(entry.type)).length,priorHistoryReads);
     console.log('PASS actual pageshow.persisted=true, old pin/held generation not revived; no automatic historical read');
    }else console.log('LIMIT actual navigate-away/Back '+(topPersisted?'persisted top only; same owner document not observed':'pageshow.persisted=false')+'; real mounted BFCache restore unavailable on this stock host/headless run');
    return {actualPersisted,before};
   }
   const {actualPersisted:persisted,before:transitionWire}=await navigateAwayAndBack(transition);
   // If the normal page transition discarded authentication, explicitly
   // authorize through existing real login UI, never inject tokens.
   async function restoreHost(){
    if(!await panel.isVisible()||!await panel.evaluate(n=>n.ha?.connection?.connected===true).catch(()=>false)){
     if(packaged)await loginApp();else{
      const authenticated=await page.evaluate(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true);
      if(!authenticated)assert.equal(await loginHost({afterRevocation:true}),actor);
      await page.goto(origin+'/pilotsuite-zone');
     }
    }
    await panel.waitFor({timeout:60000});await panel.evaluate(async(n,actor)=>{const end=Date.now()+15000;while(!n.ha?.connection?.connected&&Date.now()<end)await new Promise(r=>setTimeout(r,25));
      if(!n.ha?.connection?.connected||n.ha.user.id!==actor)throw Error('fresh stock actor not confirmed after Back');},actor);
    assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
   }
   await restoreHost();await command('run');await openHistorical();
   unchangedPinWire(transitionWire,'after Back host restoration and historical reentry');
   let fresh=await startPin({heldRead:persisted});
   if(persisted){
    const {actualPersisted:heldPersisted,before:heldWire}=await navigateAwayAndBack(fresh);
    assert(held);try{await Promise.resolve(held());}catch{}held=null;
    assert.equal(await status.getByText(/Spur festgehalten/).count(),0);unchangedPinWire(heldWire,'after held response release');
    if(!heldPersisted)console.log('LIMIT second held-read Back did not persist; same-mounted synthetic proof retained');
    await restoreHost();await command('run');await openHistorical();
    unchangedPinWire(heldWire,'after held Back host restoration and historical reentry');fresh=await startPin();
   }
   await panel.getByRole('button',{name:'Spur lösen',exact:true}).press('Enter');await drained(fresh);
   console.log('PASS fresh deliberate pin after actual browser Back; no automatic old pin restored');
  }else if(probeCase==='base'){
  await openHistorical();const first=await startPin();const reload=await command('reload');assert.equal(reload.reload_events,1);assert.equal(reload.service_count,1);
  await settled(()=>matchingNotices(first).length===1);await drained(first);
  assert.equal(ordinary.length,first.u);console.log('PASS real same-session actor-bound watch ACK before exact two nonce reads, actual unrelated stock reload fixed notice and exact lease cleanup; no extra read');
  await command('run');await openHistorical();const pending=await startPin({heldRead:true});const reload2=await command('reload');assert.equal(reload2.reload_events,2);
  await settled(()=>matchingNotices(pending).length===1);await drained(pending);
  held();held=null;await historic.getByText(/Historischer Beleg nicht mehr aktuell/).waitFor();assert.equal(await status.getByText(/Spur festgehalten/).count(),0);assert.equal(ordinary.length,pending.u);
  console.log('PASS hold actual response through real reload notice, no resurrection or added reads');
  if(packaged){
   await command('run');await openHistorical();const utility=await startPin();
   await showMenu();await view.getByRole('link',{name:'Dokumentation',exact:true}).click();await view.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).waitFor();
   await drained(utility);await view.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
   await command('run');await openHistorical();const utilityHeld=await startPin({heldRead:true});await showMenu();await view.getByRole('link',{name:'Dokumentation',exact:true}).click();
   await drained(utilityHeld);held();held=null;await view.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
   console.log('PASS actual embedded App utility switch on open and held pin, same actor/socket, no revival');
  }
  await command('run');await openHistorical();const expiry=await startPin();await status.getByText(/Spur festgehalten/).waitFor({state:'hidden',timeout:16000});await drained(expiry);assert(performance.now()-expiry.started>=14000&&performance.now()-expiry.started<16000);assert.equal(ordinary.length,expiry.u);
  console.log('PASS bounded real monotonic expiry; no poll or extra read');
  await command('run');await openHistorical();const visibility=await startPin();
  const other=await context.newPage();await other.bringToFront();
  const actuallyHidden=await panel.evaluate(n=>n.ownerDocument.hidden).catch(()=>true);
  if(actuallyHidden){await drained(visibility);console.log('PASS observed real host visibility withdrawal');}
  else console.log('LIMIT headless WebKit did not report background owner document hidden; synthetic visibility proof only');
  await other.close();await page.bringToFront();
  if(!actuallyHidden){await panel.getByRole('button',{name:'Spur lösen',exact:true}).press('Enter');await drained(visibility);}
  await command('run');await openHistorical();const disconnected=await startPin();
  await servers.get(disconnected.connection).socket.close({code:1001,reason:'disposable fixture socket withdrawal'});
  await status.getByText(/Spur festgehalten/).waitFor({state:'hidden',timeout:16000});
  assert.equal(opted.at(-1),disconnected.current[1]);
  // Read only the resulting real frontend connection, not force a facade or token.
  await panel.evaluate(async(n,actor)=>{const end=Date.now()+15000;while(!n.ha?.connection?.connected&&Date.now()<end)await new Promise(r=>setTimeout(r,25));
    if(!n.ha?.connection?.connected||n.ha.user.id!==actor)throw Error('real reconnect not confirmed');},actor);
  assert.equal(await status.getByText(/Spur festgehalten/).count(),0);console.log('PASS actual physical socket close withdraws pin; same actor after reconnect, no opt-in revival');
  }else if(ownerCase){
   await openHistorical();const ownerReload=await startPin();const reload=await command('reload');assert.equal(reload.reload_events,1);assert.equal(reload.service_count,1);
   await settled(()=>matchingNotices(ownerReload).length===1);await drained(ownerReload);assert.equal(ordinary.length,ownerReload.u);
   console.log('PASS actual stock OWNER normal login, exact actor-bound pin and real unrelated reload withdrawal');
   await command('run');await openHistorical();const revoked=await startPin();const auth=auths.get(revoked.connection);
   assert(auth?.confirmed,'actual pin socket did not authenticate with a captured finite owner issuer');
   const beforeAuth=socketNo,tokenRemovedAt=performance.now(),removed=await command('remove_owner_token',auth.id);assert.equal(removed.owner_token_removed,true);
   await settled(()=>serverCloses.some(item=>item.connection===revoked.connection&&item.at>=tokenRemovedAt));
   await status.getByText(/Spur festgehalten/).waitFor({state:'hidden',timeout:3000});assert.equal(opted.at(-1),revoked.current[1]);
   console.log('PASS actual stock refresh-token removal closed genuine exact physical pin socket; no forced client close before proof, pin withdrawn');
   // Re-authenticate in the same browser context, without clearing storage
   // or injecting tokens. No new explicit historical pin action is taken.
   await page.setViewportSize({width:Math.max(width,1280),height:900});
   if(packaged)await loginApp();else{assert.equal(await loginHost({afterRevocation:true}),actor);await page.goto(origin+'/pilotsuite-zone');}
   await panel.waitFor({timeout:60000});await panel.evaluate(async(n,actor)=>{
    const end=Date.now()+15000;while(!n.ha?.connection?.connected&&Date.now()<end)await new Promise(r=>setTimeout(r,25));
    if(!n.ha?.connection?.connected||n.ha.user?.id!==actor||n.ha.user.is_owner!==true)throw Error('fresh stock owner authorization not confirmed');
   },actor);
   await settled(()=>[...auths].some(([id,item])=>id>beforeAuth&&item.confirmed&&item.id!==auth.id));
   await page.setViewportSize({width,height:900});assert.equal(await status.getByText(/Spur festgehalten/).count(),0);assert.equal(opted.at(-1),revoked.current[1]);
   console.log('PASS fresh normal authorization same OWNER and same browser context, no historical pin or read revived');
  }else{
  const heldRole=probeCase==='held-role';await openHistorical();const role=await startPin({heldRead:heldRole});
  const unrelated=await command('unrelated_user');assert.equal(unrelated.viewer_admin,false);assert.equal(unrelated.admin,true);
  await page.waitForTimeout(200);assert.equal(matchingNotices(role).length,0,'unrelated real user update must not emit pin notice');
  assert.equal(await status.getByText(/Spur festgehalten/).count(),heldRole?0:1);assert.equal(ordinary.length,role.u);
  if(heldRole)assert.equal(await panel.getByRole('button',{name:'Spur lösen',exact:true}).count(),1);
  const demotedAt=performance.now(),demoted=await command('revoke');assert.equal(demoted.admin,false);
  await settled(()=>matchingNotices(role).length===1,1000);
  const eventLatency=matchingNotices(role)[0].at-demotedAt;
  if(heldRole)await historic.getByText(/Historischer Beleg nicht mehr aktuell/).waitFor({timeout:1000});
  else await status.getByText(/Spur festgehalten/).waitFor({state:'hidden',timeout:1000});
  const uiLatency=performance.now()-demotedAt;
  const observedRole=await panel.evaluate(n=>n.ha?.user?.is_admin??null).catch(()=>null);
  assert(eventLatency>=0&&eventLatency<1000&&uiLatency<1000,'actor-bound role revocation must withdraw within 1 second');
  await drained(role);assert.equal(ordinary.length,role.u);
  if(heldRole){assert(held);held();held=null;await historic.getByText(/Historischer Beleg nicht mehr aktuell/).waitFor();
    assert.equal(await panel.getByRole('button',{name:'Spur lösen',exact:true}).count(),0);assert.equal(await status.getByText(/Spur festgehalten/).count(),0);}
  await command('restore_admin');await page.waitForTimeout(200);assert.equal(await status.getByText(/Spur festgehalten/).count(),0);
  assert.equal(matchingNotices(role).length,1);assert.equal(opted.at(-1),role.current[1]);assert.equal(ordinary.length,role.u);
  console.log('PASS real unrelated stock user change no notice; real actor admin loss one fixed notice after '+Math.round(eventLatency)+'ms, '+(heldRole?'held attempt withdrawn':'pin hidden')+' after '+Math.round(uiLatency)+'ms, client role at withdrawal='+String(observedRole)+'; restore and '+(heldRole?'late actual response':'old receipt')+' no revival');
  }
  assert.equal(writes.length,0,'no browser service/device/registry commands');assert.equal((await command('audit')).service_count,0);
  assert.equal(context.pages().length,1);console.log('PASS actual '+(packaged?'embedded App with real PKCE (Supervisor ingress stub)':'stock native host')+' '+width+'px warm login '+probeCase+' '+(naturalReady?'natural-ready':'staged override')+'; protocol/role limitations noted');
 }finally{
  await browser?.close();const exitAfter=proc=>proc.exitCode!==null?Promise.resolve(proc.exitCode):new Promise(ok=>proc.once('exit',ok));
  const jobs=[core,...(app?[app]:[])],done=jobs.map(item=>exitAfter(item.child));for(const item of jobs)item.child.stdin.end();
  const exits=await Promise.all(done);for(const item of jobs)item.lines.close();if(temp)fs.rmSync(temp,{recursive:true,force:true});assert(exits.every(code=>code===0),'fixtures cleanly close');
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
