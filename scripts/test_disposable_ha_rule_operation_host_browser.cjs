'use strict';
// Genuine stock rule operation snapshots in actual isolated stock HA Native/App.
// In App only existing Supervisor metadata/ingress transport is simulated.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-rule-operation-stock-host-'));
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
 const mode=process.env.PROBE_SURFACE||'both',widths=process.env.PROBE_WIDTH?[Number(process.env.PROBE_WIDTH)]:[320,1280];
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host','--native-rule-operation'],PREFIX);
 const app=mode==='native'?null:start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app?.ready??Promise.resolve(null)]),origin='http://127.0.0.1:'+data.port,
   appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname,scope=data.rule_operation;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&scope.reader_denied===true&&scope.historical_shape===true&&Object.keys(scope.roles).length===6);assert(Object.values(scope.roles).every(row=>/^[a-f0-9]{32}$/.test(row.registry_id)));
  const fixture=async value=>{const reply=core.wait(row=>row.native_rule_operation===value,10000);core.child.stdin.write(JSON.stringify({operation:'native_rule_operation',value})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const packaged of [false,true].filter(appSurface=>mode==='both'||mode===(appSurface?'app':'native')))for(const width of widths){
   const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320,reducedMotion:'reduce'}),page=await context.newPage();page.setDefaultTimeout(25000);
   const requests=[],results=[],writes=[],mock=[],fileReads=[];let popupCount=0;
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const server=socket.connectToServer(),scoped=new Map();
    socket.onMessage(raw=>{
     const r=typeof raw==='string'?JSON.parse(raw):null;let result;
     if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
     else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
     else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
     else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
     if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
     if(r?.type?.includes('blueprint'))fileReads.push(r.type);
     if(r?.type?.startsWith('pilotsuite_single_action/')||r?.type==='history/history_during_period'){
      const request={type:r.type,anchor:r.anchor??null,device:r.include_device_scope===true,rule:r.include_rule_parameters===true};requests.push(request);scoped.set(r.id,request);
     }
     if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
        /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(r?.type??''))writes.push(r.type);
     server.send(raw);
    });
    server.onMessage(raw=>{
     // Stock HA may coalesce a registry event and its response in a JSON
     // array. Observe each exact result without changing the forwarded frame.
     const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
     for(const r of Array.isArray(decoded)?decoded:[decoded])if(r?.type==='result'&&scoped.has(r.id)){
      results.push({request:scoped.get(r.id),success:r.success,error:r.error?.code??null,result:r.result});scoped.delete(r.id);
     }
     socket.send(raw);
    });
   });
   await context.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
    if(/blueprints?\/|automation_origin\.yaml/i.test(u.pathname)){fileReads.push(u.pathname);return r.abort();}
    if(appURL&&u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});}
    return r.continue();
   });
   await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(data.browser.username);await page.locator('input[name="password"]').fill(data.browser.password);
   await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
   const actor=await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);
   let view=page;
   if(packaged){
    await page.goto(origin+'/fixture_pilot_app');const ha=page.locator('ha-panel-app');await ha.waitFor();view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');
    await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
    const close=view.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
    const connect=view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([page.waitForEvent('popup'),connect.click()]);
    await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
    if(await field.isVisible()){await field.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
    await view.getByRole('button',{name:/^native presence 0/}).first().waitFor({timeout:30000});assert.equal(context.pages().length,1);
    const rulesLink=view.getByRole('link',{name:'Automationen',exact:true});if(!await rulesLink.isVisible())await view.getByRole('button',{name:'Menü öffnen',exact:true}).click();await rulesLink.click();
   }else{
    await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
    await page.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'Automationen',exact:true}).click();
   }
   page.on('popup',()=>popupCount++);
   const rootPanel=view.locator('ps-zone-action').first(),card=role=>rootPanel.locator('.zone-rule-card').filter({has:view.getByRole('heading',{name:scope.roles[role].name,exact:true})}),note=role=>card(role).locator('[data-ps-rule-operation]');
   const zoneButton=rootPanel.getByRole('button',{name:/^native presence 2(?:\s|$)/});await zoneButton.waitFor();
   const exact=['single','queued','parallel','restart'];const snapshot=()=>rootPanel.evaluate((panel,roles)=>Object.fromEntries(Object.entries(roles).map(([role,entry])=>{const s=panel.ha.states[entry.entity];return [role,{entity:s?.entity_id,state:s?.state,updated:s?.last_updated,id:s?.attributes?.id,mode:s?.attributes?.mode,count:s?.attributes?.current,max:s?.attributes?.max}];})),scope.roles);
   const before=await snapshot(),initialRequests=requests.length,initialResults=results.length;await zoneButton.click();await card('queued').waitFor();
   if(width!==1280){await page.setViewportSize({width,height:900});await page.waitForTimeout(300);}
   const after=await snapshot(),matching=results.slice(initialResults).filter(row=>row.request.type.endsWith('/brain_topology')&&row.request.anchor===scope.anchor&&row.success===true);
   assert.equal(matching.length,1,JSON.stringify(matching.map(row=>row.request)));const returned=matching[0].result;
   assert.equal(returned.rule_operations.schema,'pilotsuite/rule-operations/1');for(const role of exact){const e=scope.roles[role],actual=returned.rule_operations.rows[e.entity];assert.deepEqual(actual,scope.expected[e.entity]);assert.equal(returned.rules.find(row=>row.entity===e.entity).editor_id,e.editor_id);}
   assert(!returned.rule_operations.rows[scope.roles.foreign.entity]&&!returned.rule_operations.rows[scope.roles.hidden.entity]);assert.equal(await card('foreign').count(),0);assert.equal(await card('hidden').count(),0);
   assert.equal(requests.slice(initialRequests).filter(r=>r.type.endsWith('/brain_topology')&&r.anchor===scope.anchor).length,1);assert.deepEqual(writes,[]);
   const actualHost=await rootPanel.evaluate(panel=>{const h=panel.ownerDocument.querySelector('home-assistant');return {hasRegistry:!!panel.ha.entities,hostSameActor:h?.hass?.user?.id===panel.ha.user.id,hostSameConnection:h?.hass?.connection===panel.ha.connection,version:panel.ha.config?.version,connectionVersion:panel.ha.connection?.haVersion};});
   const actualRegistry=actualHost.hasRegistry;assert.equal(actualRegistry,!packaged);if(!packaged)assert(actualHost.hostSameActor&&actualHost.hostSameConnection&&actualHost.version===data.version&&actualHost.connectionVersion===data.version,JSON.stringify(actualHost));
   const visible={};for(const role of exact)visible[role]=await note(role).isVisible();
   console.log(data.version,packaged?'App':'Native',width,'genuine backend exact runtime single1 queued2-off parallel2 restart1; historical structural shape same; reader/foreign/hidden denied; actual registry map',actualRegistry,'visible',JSON.stringify(visible),'State timestamps before/after',JSON.stringify({before,after,returned:scope.expected}),'source',JSON.stringify(scope.source_hashes));
   assert.equal(after.queued.state,'off');assert.equal(after.queued.count,2);assert.equal(after.parallel.count,2);
   for(const role of exact){const op=scope.expected[scope.roles[role].entity];if(packaged){assert.equal(before[role].updated,op.state_updated_at);assert.equal(after[role].updated,op.state_updated_at);}else{assert.match(before[role].updated,/\.\d{3}Z$/);assert.match(after[role].updated,/\.\d{3}Z$/);assert.equal(Date.parse(before[role].updated),op.native_state_updated_ms);assert.equal(Date.parse(after[role].updated),op.native_state_updated_ms);}}
   const allVisible=exact.every(role=>visible[role]);
   if(allVisible){const label=await note('queued').textContent();if(!packaged)assert.match(label,/HA-Serverstand bei Strukturabruf.*Native-Zeitabgleich auf Millisekunden begrenzt; keine lückenlose Aktualität oder Ausführung bestätigt/);else assert.match(label,/HA-Stand bei Strukturabruf.*Momentaufnahme, keine Aussage über Ausführungserfolg/);assert.match(label,/Warteschlange: 2 gemeldete Lauf-\/Warteinstanz\(en\) zusammen · konfiguriertes Maximum 5/);assert.match(await note('single').textContent(),/Einzelbetrieb: 1 gemeldete Laufinstanz/);assert.match(await note('restart').textContent(),/Neustart: 1 gemeldete Laufinstanz/);assert.match(await note('parallel').textContent(),/Parallelbetrieb: 2 gemeldete Laufinstanz/);}
   // Prove actual lease expiry before any fixture registry mutation; a
   // concurrent stock registry refresh would correctly withdraw it earlier.
   const expiryBase=requests.length,expiryStart=Date.now();await note('queued').waitFor({state:'hidden',timeout:17000});
   const elapsed=Date.now()-expiryStart;assert(elapsed>=10000&&elapsed<=17000,'unexpected actual display lease '+elapsed);assert.deepEqual(requests.slice(expiryBase),[]);assert.deepEqual(writes,[]);
   console.log('actual finite display expiry',elapsed,'ms, no automatic scoped read/action, before registry mutation; stock host',JSON.stringify(actualHost));
   // Same existing card->Brain drill; no rule operation transport of its own.
   const brainBase=requests.length,brainResult=results.length;await card('queued').getByRole('button',{name:'Regel im Brain ansehen'}).click();await rootPanel.getByText('Regelkarte: '+scope.roles.queued.name,{exact:true}).waitFor();
   const brainNote=rootPanel.locator('[data-brain-rule-operation]');const brainVisible=await brainNote.isVisible();
   const brainMatching=results.slice(brainResult).filter(row=>row.request.type.endsWith('/brain_topology')&&row.request.anchor===scope.anchor&&row.success===true);assert.equal(brainMatching.length,1);assert.deepEqual(brainMatching[0].result.rule_operations.rows[scope.roles.queued.entity],scope.expected[scope.roles.queued.entity]);
   assert.equal(await rootPanel.locator('.brain-verified-edge,.brain-running-path').count(),0);assert.deepEqual(writes,[]);assert.equal(requests.slice(brainBase).filter(row=>row.type.endsWith('/brain_topology')).length,1);
   if(brainVisible){const label=await brainNote.textContent();assert.match(label,/Warteschlange: 2 gemeldete Lauf-\/Warteinstanz/);if(!packaged)assert.match(label,/Native-Zeitabgleich auf Millisekunden begrenzt; keine lückenlose Aktualität oder Ausführung bestätigt/);else assert(!label.includes('Millisekunden'));}
   const n=requests.length,originalRegistry=actualRegistry?await rootPanel.evaluate((panel,id)=>panel.ha.entities?.[id]?.area_id,scope.roles.queued.entity):null;
   const moved=await fixture('registry_reassign');assert.equal(moved.admitted,false);assert.equal(moved.same_runtime,true);assert.equal(moved.service_calls,0);
   await brainNote.waitFor({state:'hidden',timeout:10000});assert.equal(await brainNote.isVisible(),false);assert.equal(requests.slice(n).filter(row=>row.type.endsWith('/brain_topology')).length,0);assert.deepEqual(writes,[]);
   if(actualRegistry){const until=Date.now()+7000;let displaced=null;while(Date.now()<until){displaced=await rootPanel.evaluate((panel,id)=>panel.ha.entities?.[id]?.area_id,scope.roles.queued.entity);if(displaced&&displaced!==originalRegistry)break;await page.waitForTimeout(50);}assert(displaced&&displaced!==originalRegistry,'actual stock registry area mutation not yet reflected');await rootPanel.evaluate((panel,id)=>{window.fixtureMovedRegistry={map:panel.ha.entities,row:panel.ha.entities[id]};},scope.roles.queued.entity);}
   const restoreStart=Date.now(),restored=await fixture('restore');assert.equal(restored.admitted,true);assert.equal(restored.same_runtime,true);assert.equal(restored.service_calls,0);assert.equal(await brainNote.isVisible(),false);
   if(actualRegistry){const until=Date.now()+7000;let observed;while(Date.now()<until){observed=await rootPanel.evaluate((panel,id)=>({area:panel.ha.entities?.[id]?.area_id,mapReplaced:panel.ha.entities!==window.fixtureMovedRegistry.map,rowReplaced:panel.ha.entities?.[id]!==window.fixtureMovedRegistry.row}),scope.roles.queued.entity);if(observed.area===originalRegistry&&(observed.mapReplaced||observed.rowReplaced))break;await page.waitForTimeout(50);}assert(observed?.area===originalRegistry&&(observed.mapReplaced||observed.rowReplaced),JSON.stringify(observed));console.log('actual stock registry restoration delivered',Date.now()-restoreStart,'ms, map/row replacement',JSON.stringify({map:observed.mapReplaced,row:observed.rowReplaced}));}
   assert.equal(await brainNote.isVisible(),false);assert.equal(requests.slice(n).filter(row=>row.type.endsWith('/brain_topology')).length,0);assert.deepEqual(writes,[]);
   console.log('actual selected Brain',brainVisible,'one existing topology, no fake path, registry withdrawal/reassignment no auto topology or commands, lifecycle stable');
   if(!allVisible||!brainVisible){console.log('SAFE_OMISSION: valid backend rows but exact frontend witness not visible; no weakened match.');assert.fail('actual stock frontend visibility acceptance incomplete');}
   const audit=await fixture('audit');assert.equal(audit.service_calls,0);assert.equal(audit.same_runtime,true);
   console.log('PASS genuine rule operation visible',data.version,packaged?'App':'Native',width,'stock runtime counts/combined queue off, selected Brain note and actual registry withdrawal + expiry, zero action');await context.close();
  }
 }finally{await browser?.close();for(const f of [core,app].filter(Boolean)){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
