'use strict';
// Genuine existing fixed daily configured-time preview on isolated stock HA Native/App.
// In App only existing Supervisor metadata/ingress transport is simulated.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-fixed-daily-stock-host-'));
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
 const mode=process.env.PROBE_SURFACE||'app',widths=[Number(process.env.PROBE_WIDTH||1280)];assert(['app','native'].includes(mode)&&[320,1280].includes(widths[0]));
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-sidebar','--native-app-host','--native-fixed-daily'],PREFIX);
 const app=mode==='native'?null:start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app?.ready??Promise.resolve(null)]),origin='http://127.0.0.1:'+data.port,
   appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname,scope=data.fixed_daily;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&scope.receipt.state==='on'&&/^[a-f0-9]{32}$/.test(scope.receipt.registry_id));
  const hash=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  for(const [name,digest] of Object.entries(scope.source_hashes))assert.equal(hash(fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action',name))),digest);
  const fixture=async()=>{const reply=core.wait(row=>!!row.fixed_daily_audit,10000);core.child.stdin.write(JSON.stringify({operation:'fixed-daily-audit'})+'\n');return (await reply).fixed_daily_audit;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const packaged of [false,true].filter(appSurface=>mode==='both'||mode===(appSurface?'app':'native')))for(const width of widths){
   const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320,reducedMotion:'reduce'}),page=await context.newPage();page.setDefaultTimeout(25000);
   const requests=[],results=[],writes=[],mock=[],fileReads=[];let popupCount=0,nextSocket=0;const auths=[],served={},nativeAssets=[];
   if(!packaged)context.on('response',response=>{
    const url=new URL(response.url());if(url.origin!==origin||!response.ok())return;
    const matched=['zone-v27.js','brain-v7.js'].find(name=>url.pathname==='/pilotsuite-single-action/'+name);
    if(matched)nativeAssets.push(response.body().then(bytes=>{served[matched]=hash(bytes);}));
   });
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const server=socket.connectToServer(),scoped=new Map(),socketId=++nextSocket;
    socket.onMessage(raw=>{
     const r=typeof raw==='string'?JSON.parse(raw):null;let result;if(r?.type==='auth')auths.push(socketId);
     if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
     else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
     else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
     else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
     if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
     if(r?.type?.includes('blueprint'))fileReads.push(r.type);
     if(r?.type?.startsWith('pilotsuite_single_action/')||r?.type==='history/history_during_period'){
      const request={socketId,type:r.type,anchor:r.anchor??null,device:r.include_device_scope===true,rule:r.include_rule_parameters===true,monotonic:performance.now()};requests.push(request);scoped.set(r.id,request);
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
    if(appURL&&u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];const body=Buffer.from(await f.arrayBuffer());const name=['workspace.js','zone-v27.js','brain-v7.js'].find(x=>u.pathname.endsWith('/'+x));if(name&&f.ok)served[name]=hash(body);return r.fulfill({status:f.status,headers,body});}
    return r.continue();
   });
   await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(data.browser.username);await page.locator('input[name="password"]').fill(data.browser.password);
   const submitted=page.waitForResponse(r=>r.request().method()==='POST'&&/^\/auth\/login_flow\/[A-Za-z0-9]+$/.test(new URL(r.url()).pathname));await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();assert.equal((await (await submitted).json()).type,'create_entry');await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true,null,{timeout:60000});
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
   const panel=view.locator('ps-zone-action').first();const zone=panel.getByRole('button',{name:/^native presence 2(?:\s|$)/});await zone.waitFor();
   const initialHost=await panel.evaluate(el=>{const w=el.ownerDocument.defaultView;w.fixtureDaily={panel:el,document:el.ownerDocument,connection:el.ha.connection,actor:el.ha.user.id};return {actor:el.ha.user.id,admin:el.ha.user.is_admin,connected:el.ha.connection.connected,nativeEntry:el.ha.panelContract?.nativeEntry,mode:el.ha.panelContract?.mode,legacy:el.ha.panelContract?.legacy};});
   assert.equal(initialHost.actor,actor);assert(initialHost.admin&&initialHost.connected);if(packaged)assert(initialHost.nativeEntry===true&&initialHost.mode==='native'&&initialHost.legacy===false);
   const sameHost=async()=>{assert.deepEqual(await panel.evaluate(el=>{const prior=el.ownerDocument.defaultView.fixtureDaily;return {panel:prior.panel===el,document:prior.document===el.ownerDocument,connection:prior.connection===el.ha.connection,actor:prior.actor===el.ha.user.id,connected:el.ha.connection.connected===true};}),{panel:true,document:true,connection:true,actor:true,connected:true});assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id),actor);assert.equal(context.pages().length,1);assert.equal(popupCount,0);};
   const receipt=scope.receipt,card=panel.locator('.zone-rule-card').filter({has:view.getByRole('heading',{name:receipt.name,exact:true})});
   await zone.click();await card.waitFor();if(width!==1280){await page.setViewportSize({width,height:900});await page.waitForTimeout(300);}
   await sameHost();const beforeBrain=results.length,wireBefore=requests.length;
   await card.getByRole('button',{name:'Regel im Brain ansehen'}).click();await panel.getByText('Regelkarte: '+receipt.name,{exact:true}).waitFor();
   const matching=results.slice(beforeBrain).filter(row=>row.request.type.endsWith('/brain_topology')&&row.request.anchor===scope.anchor&&row.success===true);assert.equal(matching.length,1);assert.equal(requests.slice(wireBefore).filter(row=>row.type.endsWith('/brain_topology')&&row.anchor===scope.anchor).length,1);
   const rule=matching[0].result.rules.find(row=>row.entity===receipt.entity);assert.equal(rule.editor_id,'fixture_fixed_daily');const planned=rule.configured_next_time;
   assert.equal(planned.zone,'UTC');assert.equal(planned.at,receipt.deadline);assert.equal(planned.state_updated_at,receipt.state_updated);assert(Date.parse(planned.evaluated_at)<Date.parse(planned.at));
   // Capture exact existing rule State after deliberate selection; the lease
   // remains untouched. Frontend ref identity is observable only in this host.
   const stateSnapshot=(capture=false)=>panel.evaluate((el,{id,capture,packaged})=>{
    const s=el.ha.states[id],proof=el.ownerDocument.defaultView.fixtureDaily;
    if(capture)proof.ruleState=s;
    return {entity:s.entity_id,state:s.state,updated:s.last_updated,id:s.attributes.id,context:s.context?.id,
      mode:s.attributes.mode,count:s.attributes.current,same:packaged?null:proof.ruleState===s};
   },{id:receipt.entity,capture,packaged});
   const actualState=await stateSnapshot(true);assert.equal(actualState.entity,receipt.entity);assert.equal(actualState.state,'on');assert.equal(actualState.id,'fixture_fixed_daily');
   assert.equal(actualState.context,receipt.context);assert.equal(actualState.mode,receipt.mode);assert.equal(actualState.count,receipt.reported_runs);if(!packaged)assert(actualState.same);
   const operations=matching[0].result.rule_operations;
   assert.equal(operations.schema,'pilotsuite/rule-operations/1');const op=operations.rows[receipt.entity];
   assert.equal(op.state_updated_at,planned.state_updated_at);assert.equal(op.mode,actualState.mode);assert.equal(op.reported_runs,actualState.count);
   assert.equal(op.native_state_updated_ms,receipt.native_ms);assert.equal(Math.trunc(receipt.raw_timestamp*1000),receipt.native_ms);
   const normalize=x=>{const m=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/.exec(x);assert(m);return m[1]+'.'+(m[2]||'').padEnd(6,'0')+'Z';};
   const note=panel.locator('[data-brain-configured-next-time]'),snapshot=panel.locator('[data-brain-configured-time-snapshot]');await note.waitFor({state:'attached'});await sameHost();
   const exactMarker=normalize(actualState.updated)===normalize(planned.state_updated_at),visible=await note.isVisible(),snapshotVisible=await snapshot.isVisible();
   console.log('actual fixed daily stock witness',data.version,mode,width,JSON.stringify({actualState,planned,exactMarker,visible,snapshotVisible,op,raw:receipt.raw_timestamp,nativeMs:receipt.native_ms}));
   assert.deepEqual(await fixture(),receipt);assert.deepEqual(writes,[]);
   const deadline=Date.parse(planned.at),remaining=deadline-Date.now();assert(remaining>(packaged?8000:20000)&&remaining<151000,'insufficient genuine expiry window: '+remaining);
   const expiryBase=requests.length;let ended,elapsed;
   if(packaged){
    assert.equal(await snapshot.count(),0);assert(exactMarker&&visible,'App exact configured-time note must remain visible');
    assert.match(await note.textContent(),/^Zum Stand .*nächster konfigurierter Zeitpunkt: .*UTC.*Bedingungen können die Ausführung verhindern\.$/);
    await note.waitFor({state:'hidden',timeout:remaining+6000});ended=Date.now();assert(ended>=deadline-250&&ended<=deadline+6000,'actual deadline withdrawal not established');assert.equal(await note.textContent(),'');
   }else{
    // Same exact stock State receipt, canonical+raw coherence, nonexact
    // Native marker only. Ambiguous genuine samples are retained as a safe
    // incomplete acceptance outcome, never adjusted or generated anew.
    assert(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(actualState.updated));
    assert.equal(Date.parse(actualState.updated),receipt.native_ms);
    const canonical=normalize(op.state_updated_at),canonicalMS=Date.parse(canonical),
      millis=Math.trunc(Number(String(Date.parse(canonical.slice(0,19)+'Z')/1000)+'.'+canonical.slice(-7,-1))*1000),
      coherence=millis===receipt.native_ms&&(canonicalMS===receipt.native_ms||canonical.slice(-7,-1).endsWith('000')&&canonicalMS===receipt.native_ms+1);
    if(exactMarker||!coherence){assert.equal(snapshotVisible,false);console.log('SAFE_OMISSION: distinct nonexact coherent Native stock witness unavailable',JSON.stringify({exactMarker,coherence}));assert.fail('genuine stock distinct dated Native snapshot acceptance incomplete');}
    assert.equal(visible,false);assert.equal(await note.textContent(),'');
    await snapshot.waitFor({state:'visible'});
    const expected=await panel.evaluate((el,p)=>{
      const clock=new Intl.DateTimeFormat('de-DE',{timeZone:p.zone,timeStyle:'medium'}),date=new Intl.DateTimeFormat('de-DE',{timeZone:p.zone,dateStyle:'medium',timeStyle:'medium'});
      return 'Konfigurierter Zeitpunkt beim Abruf (Stand '+clock.format(new Date(p.evaluated_at))+'): '+date.format(new Date(p.at))+' ('+p.zone+') · Native-Zeitabgleich auf Millisekunden begrenzt; keine Live-Prognose oder Ausführung bestätigt.';
    },planned);
    assert.equal(await snapshot.textContent(),expected);
    const operation=panel.locator('[data-brain-rule-operation]');await operation.waitFor({state:'visible'});
    await snapshot.waitFor({state:'hidden',timeout:16000});
    ended=Date.now();elapsed=performance.now()-matching[0].request.monotonic;
    // The operation lease starts just before this existing request. Allow
    // only test scheduling tolerance, require genuine quiet lease expiry
    // instead of an immediate withdrawal due to lost authority.
    assert(elapsed>=12000&&elapsed<=16000,'actual existing lease expiry not established: '+elapsed);
    assert(ended<deadline,'dated snapshot outlived configured target');
    assert.equal(await operation.isVisible(),false);assert.equal(await snapshot.textContent(),'');assert.equal(await note.isVisible(),false);
   }
   assert.deepEqual(await stateSnapshot(),actualState);assert.deepEqual(await fixture(),receipt);await sameHost();assert.deepEqual(writes,[]);assert.equal(requests.slice(expiryBase).filter(row=>row.type.endsWith('/brain_topology')||row.type.endsWith('/workspace')||row.type==='history/history_during_period').length,0);
   if(!packaged){await Promise.all(nativeAssets);assert.equal(served['zone-v27.js'],scope.source_hashes['zone.js']);assert.equal(served['brain-v7.js'],scope.source_hashes['native_brain.js']);}
   const owningSocket=matching[0].request.socketId;assert.equal(auths.filter(id=>id===owningSocket).length,1);
   if(packaged)for(const [name,file] of [['workspace.js','pilotsuite/pilotsuite/web/workspace.js'],['zone-v27.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'],['brain-v7.js','pilotsuite/pilotsuite/web/app-panel/brain-v7.js']])assert.equal(served[name],hash(fs.readFileSync(path.join(root,file))));
   console.log('PASS genuine fixed daily configured time',data.version,mode,width,packaged?'actual stock literal UTC, explicit exact selected note and natural deadline':'actual stock literal UTC, explicit distinct dated Native snapshot and natural finite display lease',packaged?ended-deadline:elapsed,'ms; same exact actor/panel/document/socket, unchanged State/ref/registry and zero services, no expiry topology/history or execution forecast');await context.close();
  }
 }finally{await browser?.close();for(const f of [core,app].filter(Boolean)){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
