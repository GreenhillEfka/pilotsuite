'use strict';
// Genuine isolated stock HA frontend and App owning iframe. Only Supervisor metadata/ingress is simulated.
// Explicit native editor membership preview/save/readback; no physical household or service action.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-app-zone-editor-stock-host-'));
const PREFIX='PILOTSUITE_PROTOCOL:';
function start(exe,script,args,prefix){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const out=readline.createInterface({input:child.stdout});
 function wait(predicate,timeout=150000){return new Promise((ok,fail)=>{
  const stop=()=>{clearTimeout(timer);out.off('line',line);child.off('exit',exit);};
  const exit=()=>{stop();fail(Error('fixture exited'));};
  const line=raw=>{if(!raw.startsWith(prefix))return;const payload=JSON.parse(prefix===PREFIX?raw.slice(prefix.length):raw);if(predicate(payload)){stop();ok(payload);}};
  const timer=setTimeout(()=>{stop();fail(Error('fixture timeout'));},timeout);out.on('line',line);child.once('exit',exit);
 });}
 return {child,wait,ready:wait(data=>prefix===PREFIX?!!data.browser:!!data.workspace)};
}
(async()=>{
 let browser;
 const width=Number(process.env.PROBE_WIDTH||1280);assert([320,1280].includes(width));
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-sidebar','--native-app-host','--native-zone-editor-app'],PREFIX);
 const app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app?.ready??Promise.resolve(null)]),origin='http://127.0.0.1:'+data.port,
   appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname,scope=data.app_zone_editor;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope?.stock_config_entry_loaded&&scope.reader_denied&&scope.reader_review_absent&&scope.before.entity===scope.candidate&&/^[a-f0-9]{32}$/.test(scope.before.device)&&/^[a-f0-9]{32}$/.test(scope.before.registry_id)&&scope.before.labels.includes(scope.other_tag)&&scope.before.labels.includes(scope.metadata)&&!scope.before.labels.includes(scope.tag));
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  for(const name of ['native.py','zone.js','zone_membership_review.py'])assert.equal(scope.source_hashes[name],hash(fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action',name))));
  const served={};
  const audit=async()=>{const reply=core.wait(row=>row.native_app_zone_editor_audit===true,10000);core.child.stdin.write('{"operation":"native_app_zone_editor_audit"}\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  {
   const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320,reducedMotion:width===320?'reduce':'no-preference'}),page=await context.newPage();page.setDefaultTimeout(25000);
   const requests=[],results=[],writes=[],mock=[];let popupCount=0,holdNextPreview=false,heldRelease=null,nextSocket=0;const authentications=[];
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const server=socket.connectToServer(),scoped=new Map(),socketId=++nextSocket;
    socket.onMessage(raw=>{
     const r=typeof raw==='string'?JSON.parse(raw):null;let result;if(r?.type==='auth')authentications.push(socketId);
     if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
     else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
     else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
     else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
     if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
     if(r?.type?.startsWith('pilotsuite_single_action/')||r?.type?.startsWith('config/label_registry/')||r?.type==='history/history_during_period'){
      const request={socketId,type:r.type,anchor:r.anchor,entity:r.entity,action:r.action,review:r.include_zone_membership_review===true,desired:r.present};requests.push(request);scoped.set(r.id,request);
     }
     if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
        /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(r?.type??''))writes.push(r.type);
     server.send(raw);
    });
    server.onMessage(raw=>{
     // Stock HA may coalesce a registry event and its response in a JSON
     // array. Observe unchanged frames except the single deliberate held preview result.
     const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
     const messages=Array.isArray(decoded)?decoded:[decoded],forward=[];let held=false;
     for(const r of messages){
      if(r?.type==='result'&&scoped.has(r.id)){
       const request=scoped.get(r.id);results.push({request,success:r.success,error:r.error?.code??null,result:r.result});scoped.delete(r.id);
       if(holdNextPreview&&request.type==='pilotsuite_single_action/zone_label_membership'&&request.action==='preview'&&request.anchor===scope.anchor&&request.entity===scope.candidate){
        assert(!heldRelease&&r.success===true);holdNextPreview=false;held=true;heldRelease=()=>socket.send(JSON.stringify(Array.isArray(decoded)?[r]:r));continue;}
      }
      forward.push(r);
     }
     if(!held)socket.send(raw);else if(forward.length)socket.send(JSON.stringify(Array.isArray(decoded)?forward:forward[0]));
    });
   });
   await context.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
    if(appURL&&u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers),body=Buffer.from(await f.arrayBuffer());delete headers['content-encoding'];delete headers['content-length'];const name=['workspace.js','zone-v27.js'].find(name=>u.pathname.endsWith('/'+name));if(name&&f.ok)served[name]=hash(body);return r.fulfill({status:f.status,headers,body});}
    return r.continue();
   });
   await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(data.browser.username);await page.locator('input[name="password"]').fill(data.browser.password);
   await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
   const actor=await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);
   let view;
    await page.goto(origin+'/fixture_pilot_app');const ha=page.locator('ha-panel-app');await ha.waitFor();view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');
    await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
    const close=view.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
    const connect=view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([page.waitForEvent('popup'),connect.click()]);
    await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
    if(await field.isVisible()){await field.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
    await view.getByRole('button',{name:/^native presence 0/}).first().waitFor({timeout:30000});assert.equal(context.pages().length,1);
   if(width!==1280){await page.setViewportSize({width,height:900});await page.waitForTimeout(300);}
   page.on('popup',()=>popupCount++);
   const panel=view.locator('ps-zone-action').first();
   const contract=await panel.evaluate(el=>({mode:el.ha.panelContract?.mode,nativeEntry:el.ha.panelContract?.nativeEntry,legacy:el.ha.panelContract?.legacy,admin:el.ha.user?.is_admin,connected:el.ha.connection?.connected}));
   console.log('actual App contract',JSON.stringify(contract),'core',data.version,'width',width);
   const menu=view.locator('.ps-menu-toggle'),branch=view.locator('.ps-sidebar-zone-editor');
   const openBranch=async()=>{if(await menu.getAttribute('aria-expanded')==='false')await menu.click();if(!await branch.evaluate(el=>el.open))await branch.locator('summary').click();};
   if(contract.mode!=='native'||contract.nativeEntry!==true||contract.legacy!==false){
    await openBranch();
    const fallback=branch.getByRole('link',{name:'Habitus-Zonen öffnen (Editor nicht verfügbar)',exact:true});
    console.log('actual unavailable editor/fallback',await branch.innerText(),await fallback.count());
    assert.equal(await branch.getByRole('link',{name:'Geräte verwalten',exact:true}).count(),0);throw Error('Actual App native editor contract not available; no injected capability or write');
   }
   assert(contract.admin&&contract.connected);assert.equal(served['workspace.js'],hash(fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/workspace.js'))));assert.equal(served['zone-v27.js'],hash(fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/app-panel/zone-v27.js'))));const appActor=await panel.evaluate(el=>{const w=el.ownerDocument.defaultView;w.fixtureEditorHost={panel:el,document:el.ownerDocument,connection:el.ha.connection,actor:el.ha.user.id};return el.ha.user.id;});assert.equal(appActor,actor);
   const sameHost=()=>panel.evaluate(el=>{const prior=el.ownerDocument.defaultView.fixtureEditorHost;return {panel:prior?.panel===el,document:prior?.document===el.ownerDocument,socket:prior?.connection===el.ha.connection,actor:prior?.actor===el.ha.user.id,connected:el.ha.connection.connected===true};});
   const exactHost=async()=>{assert.deepEqual(await sameHost(),{panel:true,document:true,socket:true,actor:true,connected:true});assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id),actor);assert.equal(context.pages().length,1);assert.equal(popupCount,0);};
   // On the narrow actual App viewport only the in-drawer close button
   // remains reachable while the overlay is open. Do not open the drawer
   // on the positive path until the exact zone card has been selected.
   if(width===320&&await menu.getAttribute('aria-expanded')==='true'){
    const drawer=view.locator('#ps-sidebar'),closeDrawer=drawer.locator('.ps-menu-close');assert(await closeDrawer.isVisible());await closeDrawer.click();
    assert.equal(await menu.getAttribute('aria-expanded'),'false');await drawer.waitFor({state:'hidden'});
   }
   await view.getByRole('button',{name:/^native presence 0(?:\s|$)/}).first().click();await panel.getByRole('heading',{name:'native presence 0',exact:true}).waitFor();
   const devices=branch.getByRole('link',{name:'Geräte verwalten',exact:true}),labels=branch.getByRole('link',{name:'Labels verwalten',exact:true});
   const member=panel.getByRole('region',{name:'Entitäten und Zonen-Tags',exact:true});assert(/^light\.[a-z0-9_]+$/.test(scope.candidate));const pick=member.getByRole('button',{name:new RegExp(scope.candidate.replace('.','\\.')+'$')});
   const inspect=member.getByRole('button',{name:'Native Tag-Zuordnung prüfen',exact:true}),prepare=member.getByRole('button',{name:'Hinzufügen vorbereiten',exact:true}),save=member.getByRole('button',{name:'Tag-Änderung in Home Assistant speichern',exact:true});
   const membershipRequests=()=>requests.filter(r=>r.type==='pilotsuite_single_action/zone_label_membership');
   const snapshot=async expected=>{const a=await audit();assert.deepEqual(a.snapshot,expected);assert.equal(a.service_calls,0);assert.deepEqual(a.services,[]);return a;};
   const singleUpdate=[{type:'entity_registry_updated',id:scope.candidate,action:'update'}];
   const loadEditor=async()=>{await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();assert.equal(await panel.getByRole('heading',{name:'Labels verwalten',exact:true}).count(),0);
    if(!await member.count())await panel.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}).click();await member.waitFor();
    const matchingReply=results.filter(item=>item.success&&item.request.type==='pilotsuite_single_action/workspace'&&item.request.anchor===scope.anchor&&item.request.review).at(-1),matching=matchingReply?.result;
    if(matching?.zone_membership_review?.schema!=='pilotsuite/zone-membership-review/1'||matching.zone_membership_review.anchor!==scope.anchor){
     console.log('actual review missing; fallback text',await member.innerText());assert.equal(await inspect.count(),0);throw Error('Actual App scoped native membership review absent; no write');}
    return {result:matching,socketId:matchingReply.request.socketId};};
   const pickNew=async()=>{await member.getByRole('combobox',{name:'Zuordnung zur Zone'}).selectOption('new');await member.getByRole('searchbox',{name:'Name oder Entitäts-ID'}).fill(scope.candidate);await pick.click();await inspect.click();await prepare.waitFor();};
   const showLabels=async()=>{await openBranch();await labels.click();await panel.getByRole('heading',{name:'Labelverwaltung',exact:true}).waitFor();const heading=panel.getByRole('heading',{name:'Labels verwalten',exact:true});await heading.waitFor();assert(await heading.evaluate(el=>el.getRootNode().activeElement===el));assert.equal(await panel.getByRole('heading',{name:'Geräte und Entitäten',exact:true}).count(),0);assert.equal(await view.locator('body').evaluate(el=>el.ownerDocument.defaultView.location.hash),'#ps-native-editor');await exactHost();};
   await openBranch();await devices.click();const initialRead=await loadEditor(),initial=initialRead.result,editorSocket=initialRead.socketId;assert(editorSocket>0);
   const candidateRow=initial.zone_membership_review.candidates.filter(row=>row.entity===scope.candidate);assert.equal(candidateRow.length,1);assert.deepEqual(candidateRow[0].labels.map(x=>x.id).sort(),scope.before.labels);
   assert(!initial.label_membership.items.some(row=>row.entity===scope.candidate&&row.label_ids.includes(scope.tag)));await exactHost();assert.deepEqual((await snapshot(scope.before)).updates,[]);
   // Hold the original genuine preview response, then leave the device view.
   // Preserve the remaining genuine batched messages unchanged in relative order.
   await pickNew();holdNextPreview=true;await prepare.click();for(let i=0;!heldRelease&&i<100;i++)await page.waitForTimeout(50);assert(heldRelease,'actual preview reply was not observed');
   assert.deepEqual((await snapshot(scope.before)).updates,[]);await showLabels();heldRelease();heldRelease=null;await page.waitForTimeout(300);assert.equal(await save.count(),0);
   assert.deepEqual(membershipRequests().map(r=>r.action),['inspect','preview']);assert.deepEqual((await snapshot(scope.before)).updates,[]);
   // Real global registry read, no device changes and no separate tab.
   await panel.getByRole('button',{name:'Vorhandene HA-Labels lesen',exact:true}).click();await panel.getByRole('searchbox',{name:'HA-Labels suchen'}).fill(scope.tag);
   await panel.getByRole('list',{name:'Vorhandene HA-Labels'}).getByText('Native Zone 00 · '+scope.tag,{exact:true}).waitFor();await exactHost();
   // Actual history Back in the owning iframe returns the exact selected editor.
   await view.locator('body').evaluate(el=>el.ownerDocument.defaultView.history.back());await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
   assert.equal(await view.locator('body').evaluate(el=>el.ownerDocument.defaultView.history.state?.psNativeEditor?.anchor),scope.anchor);await loadEditor();await exactHost();
   assert.equal(await save.count(),0);assert.deepEqual(membershipRequests().map(r=>r.action),['inspect','preview']);
   await pickNew();await prepare.click();await member.getByText('Vorschau: '+scope.candidate+' · direkten Tag '+scope.tag+' hinzufügen. Andere Tags und Geräte-Zuordnungen bleiben erhalten.',{exact:true}).waitFor();
   assert.deepEqual((await snapshot(scope.before)).updates,[]);assert.equal(membershipRequests().filter(r=>r.action==='save').length,0);
   await save.click();const confirmed=panel.getByText('Native Tag-Zuordnung bestätigt. Mitgliederliste neu gelesen.',{exact:true}),interrupted=member.getByText('Speicherung nicht bestätigt. Bitte native Zuordnung erneut prüfen.',{exact:true});await confirmed.or(interrupted).waitFor();
   const after={...scope.before,labels:[...scope.before.labels,scope.tag].sort()};assert.deepEqual((await snapshot(after)).updates,singleUpdate);
   if(await interrupted.isVisible()){
    assert.equal(await save.count(),0);await inspect.click();await member.getByText(scope.candidate+' · '+scope.tag+' ist zugeordnet.',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'Andere Zone auswählen',exact:true}).click();await panel.locator('[data-ps-section="zone-editor-devices"]').getByRole('button',{name:/^native presence 0(?:\s|$)/}).click();await member.waitFor();
   }
   const refreshedRead=await loadEditor(),refreshed=refreshedRead.result;assert.equal(refreshedRead.socketId,editorSocket);const shared=refreshed.zone_membership_review.candidates.filter(row=>row.entity===scope.candidate);assert.equal(shared.length,1);assert.deepEqual(shared[0].labels.map(x=>x.id).sort(),after.labels);assert(refreshed.label_membership.items.some(row=>row.entity===scope.candidate&&row.label_ids.length===1&&row.label_ids[0]===scope.tag&&row.relation==='shared_assignment'));
   await member.getByRole('combobox',{name:'Zuordnung zur Zone'}).selectOption('existing');await member.getByRole('searchbox',{name:'Name oder Entitäts-ID'}).fill(scope.candidate);
   const filters=member.getByRole('combobox',{name:'Nach vorhandenem HA-Tag filtern'});for(const tag of [scope.tag,scope.other_tag,scope.metadata]){await filters.selectOption(tag);await pick.waitFor();assert.equal(await pick.count(),1);}
   assert.equal(membershipRequests().filter(r=>r.action==='save').length,1);const actions=membershipRequests().map(r=>r.action);assert.deepEqual(actions.slice(0,5),['inspect','preview','inspect','preview','save']);assert(actions.length===5||actions.length===6&&actions[5]==='inspect');assert(membershipRequests().every(r=>r.anchor===scope.anchor&&r.entity===scope.candidate&&r.socketId===editorSocket));
   assert(requests.filter(r=>r.type==='config/label_registry/list'||r.type==='pilotsuite_single_action/workspace'&&r.anchor===scope.anchor&&r.review).every(r=>r.socketId===editorSocket));assert.equal(authentications.filter(id=>id===editorSocket).length,1);
   assert.deepEqual((await snapshot(after)).updates,singleUpdate);assert.deepEqual(writes,[]);await exactHost();console.log('PASS genuine App editor',data.version,width,'single explicit native registry update; legitimate shared membership under both original tags and generic metadata; area/exact non-null device registry ID/State/context unchanged; actual reader denied editor plus review; held real preview retired on Labels/Back, no replay; distinct headings same panel/document/actor/socket, one retained tab, exactly one global registry update and zero global service events; copied source',JSON.stringify({...scope.source_hashes,...served}));
   await context.close();
  }
 }finally{await browser?.close();for(const f of [core,app].filter(Boolean)){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
