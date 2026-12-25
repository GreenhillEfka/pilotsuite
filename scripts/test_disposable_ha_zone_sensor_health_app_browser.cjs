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
 let browser;const tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-health-roster-app-host-'));
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host','--native-metric-order'],PREFIX);
 const app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,scope=data.sensor_comparison,appURL=new URL(ap.workspace),ingress=appURL.pathname;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&scope.ref&&scope.peer&&scope.humidity&&scope.lux&&scope.owner_id);
  const fixture=async value=>{const reply=core.wait(row=>row.native_sensor_comparison===value,10000);
   core.child.stdin.write(JSON.stringify({operation:'native_sensor_comparison',value})+'\n');return reply;};
  const initial=await fixture('restore');assert(initial.admitted&&initial.metric_lux_admitted&&initial.service_calls===0);
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320}),page=await context.newPage();page.setDefaultTimeout(25000);
  const selected=[],readerReads=[],allWorkspace=[],writes=[],mock=[],allWS=[],pending=new Map();let socketId=0;
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const connection=++socketId,server=socket.connectToServer();
   socket.onMessage(raw=>{
    const row=typeof raw==='string'?JSON.parse(raw):null;let result;
    if(row?.type&&row.type!=='ping')allWS.push({connection,type:row.type});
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
    if(row?.type?.includes('sensor_report_times')||row?.type?.includes('metric_order')||Object.hasOwn(row??{},'sensor_report_times'))
      throw Error('new report query');
    if(row?.type==='call_service'||row?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
      /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(row?.type??''))writes.push(row.type);
    server.send(raw);
   });
   server.onMessage(raw=>{
    const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
    for(const row of Array.isArray(decoded)?decoded:[decoded]){
     const key=connection+':'+row?.id,entry=pending.get(key);
     if(row?.type==='result'&&entry){entry.success=row.success;entry.sidecar=row.result?.sensor_report_times??null;entry.roster=row.result?.sensors?{truncated:row.result.sensors.truncated,items:row.result.sensors.items.map(r=>({entity:r.entity,state:r.state,unit:r.unit}))}:null;pending.delete(key);}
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
   w.reportFixtureDocument=node.ownerDocument;w.reportFixturePanel=node;w.reportFixtureSocket=node.ha.connection;
   return node.ownerDocument.location.pathname;
  },actor);
  assert.equal(hostIdentity,ingress);assert.equal(context.pages().length,1);assert(mock.includes('supervisor/ingress/info'));
  const sameSocket=async()=>assert(await panel.evaluate((node,a)=>{
   const w=node.ownerDocument.defaultView;return node.ha?.user?.id===a&&w.reportFixtureDocument===node.ownerDocument&&w.reportFixturePanel===node&&w.reportFixtureSocket===node.ha.connection&&node.ha.connection.connected&&!Object.hasOwn(node.ha,'entities');
  },actor));
  const expected=[scope.ref,scope.peer,scope.humidity,scope.lux].sort();
  const lastProof=count=>{
   assert.equal(selected.length,count);const last=selected.at(-1),proof=last?.sidecar;
   assert(last?.success&&proof?.anchor===scope.anchor&&proof.owner_registry_id===scope.owner_id);
   assert(selected.every(x=>x.connection===selected[0].connection));
   assert.equal(last.roster?.truncated,false);assert.deepEqual(last.roster.items.map(r=>r.entity).sort(),expected);
   assert.deepEqual(proof.items.map(r=>r.entity).sort(),expected);
   for(const id of expected){const row=proof.items.find(r=>r.entity===id);assert(row&&row.registry_id===initial.registry_ids[id]);}
   return proof;
  };
  await zone.click();await panel.getByRole('heading',{name:'native presence 2',exact:true}).waitFor();
  if(width!==1280)await page.setViewportSize({width,height:900});
  const health=panel.locator('[data-ps-zone-sensor-health]'),grid=panel.locator('.ps-zone-summary .metric-grid'),pin=kind=>grid.locator('[data-ps-metric-pin='+kind+']');
  const good='4 gemeldet · 0 nicht verfügbar · 0 unbekannt (4 zugeordnete Sensoren).',unknownText='3 gemeldet · 0 nicht verfügbar · 1 unbekannt (4 zugeordnete Sensoren).',stale='Sensorstatus nicht mehr aktuell.';
  await health.getByText(good,{exact:true}).waitFor();await pin('illuminance').waitFor();lastProof(1);await sameSocket();
  const unknown=await fixture('metric_unknown');assert.equal(unknown.service_calls,0);
  await health.getByText(unknownText,{exact:true}).waitFor();await pin('illuminance').waitFor({state:'detached'});assert.equal(selected.length,1);await sameSocket();
  const restored=await fixture('restore');assert(restored.admitted&&restored.metric_lux_admitted);
  await health.getByText(good,{exact:true}).waitFor();assert.equal(await grid.locator('[data-ps-metric-pin]').count(),0);assert.equal(selected.length,1);await sameSocket();
  const reopen=async count=>{await panel.evaluate((node,a)=>node.openView('zones',{anchor:a}),scope.anchor);await health.getByText(good,{exact:true}).waitFor();await pin('illuminance').waitFor();lastProof(count);await sameSocket();};
  // Deliberate new ordinary scope so the existing clock/pin witness is live
  // before the actual membership withdrawal. No synthetic registry event.
  await reopen(2);
  const luxClock=grid.locator('[data-ps-metric-kind=illuminance] [data-ps-sensor-report-times]');await luxClock.waitFor();
  const revoke=await fixture('metric_registry_revoke');assert.equal(revoke.metric_lux_admitted,false);assert.equal(revoke.registry_ids[scope.lux],initial.registry_ids[scope.lux]);assert.equal(revoke.service_calls,0);
  await luxClock.waitFor({state:'detached'});await pin('illuminance').waitFor({state:'detached'});assert.equal(selected.length,2);await sameSocket();
  // Existing authenticated clock/pin withdrawal proves the actual shared
  // registry event was received. The health counter must not retain an
  // obsolete roster, even without any sensor State event.
  try{await health.getByText(stale,{exact:true}).waitFor({timeout:5000});}
  catch(e){console.error('Genuine App health stale-roster diagnostic',JSON.stringify({health:await health.textContent(),clockCount:await luxClock.count(),pinCount:await grid.locator('[data-ps-metric-pin]').count(),selected,registryAdmitted:revoke.metric_lux_admitted,sameRegistryId:revoke.registry_ids[scope.lux]===initial.registry_ids[scope.lux],writes}));throw e;}
  assert.equal(await health.getByText(good,{exact:true}).count(),0);assert.equal(await health.locator('span').allTextContents().then(x=>x.join('')),'');assert.equal(selected.length,2);
  const restoreRegistry=await fixture('restore');assert(restoreRegistry.metric_lux_admitted&&restoreRegistry.registry_ids[scope.lux]===initial.registry_ids[scope.lux]);
  assert.equal(await health.getByText(stale,{exact:true}).count(),1);assert.equal(await grid.locator('[data-ps-metric-pin]').count(),0);assert.equal(selected.length,2);await sameSocket();
  await reopen(3);assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);
  console.log(data.version+' genuine App '+width+': exact four-sensor roster and live unknown counts, actual same-ID registry revoke withdraws report-clock/pins and health roster, restore cannot revive stale health, deliberate fresh read recovers exact roster, three same-socket ordinary selected reads, no automatic read/action');await context.close();
 }finally{await browser?.close();for(const f of [core,app]){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
