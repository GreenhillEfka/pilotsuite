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
 let browser;const tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-metric-order-app-host-'));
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
     if(row?.type==='result'&&entry){entry.success=row.success;entry.sidecar=row.result?.sensor_report_times??null;pending.delete(key);}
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
   const w=node.ownerDocument.defaultView;return node.ha?.user?.id===a&&w.reportFixtureDocument===node.ownerDocument&&w.reportFixturePanel===node&&w.reportFixtureSocket===node.ha.connection&&node.ha.connection.connected;
  },actor));
  const lastProof=count=>{
   assert.equal(selected.length,count);const last=selected.at(-1),proof=last?.sidecar;
   assert(last?.success&&proof?.anchor===scope.anchor&&proof.owner_registry_id===scope.owner_id);
   assert(selected.every(x=>x.connection===selected[0].connection));
   for(const id of [scope.humidity,scope.lux]){const row=proof.items.find(r=>r.entity===id);assert(row&&row.registry_id===initial.registry_ids[id]);}
   return proof;
  };
  await zone.click();await panel.getByRole('heading',{name:'native presence 2',exact:true}).waitFor();
  if(width!==1280)await page.setViewportSize({width,height:900});
  const grid=panel.locator('.ps-zone-summary .metric-grid'),pin=kind=>grid.locator('[data-ps-metric-pin='+kind+']');
  const selectedProof=lastProof(1);for(const id of [scope.humidity,scope.lux]){const row=selectedProof.items.find(x=>x.entity===id);assert.deepEqual([row.last_changed,row.last_updated,row.last_reported],[initial.changes[id].last_changed,initial.changes[id].last_updated,initial.reports[id]]);}
  try{await pin('humidity').waitFor();await pin('illuminance').waitFor();}catch(e){console.error('Genuine App metric order diagnostic',JSON.stringify({selected,grid:await grid.count(),clocks:await grid.locator('[data-ps-sensor-report-times]').count(),pins:await grid.locator('[data-ps-metric-pin]').count(),states:await panel.evaluate((node,scope)=>({map:!!node.ha.entities,ids:[scope.humidity,scope.lux].map(id=>node.ha.states[id]?.entity_id)}),scope)}));throw e;}
  const initialNodes=await grid.evaluate(g=>{
   const w=g.ownerDocument.defaultView,cards=[...g.children];w.metricProof={grid:g,cards,doc:g.ownerDocument,root:g.getRootNode(),panel:g.getRootNode().host};
   const ha=w.metricProof.panel.ha;w.metricProof.connection=ha.connection;
   return {kinds:cards.map(c=>c.dataset.psMetricKind),rows:cards.map(c=>c.querySelector('[data-ps-sensor-reading]')?.dataset.psSensorReading),registry:!!ha.entities,actor:ha.user.id};
  });
  assert.deepEqual(initialNodes.kinds,['illuminance','humidity']);assert.deepEqual(initialNodes.rows,[scope.lux,scope.humidity]);assert.equal(initialNodes.actor,actor);assert.equal(initialNodes.registry,false);await sameSocket();
  // Wait actual existing viewport chart load/terminal fallback before measuring
  // pinning. Never inject Recorder data or assume a chart SVG exists.
  await grid.scrollIntoViewIfNeeded();const deadline=Date.now()+15000;
  const chartsReady=()=>grid.evaluate(g=>{const nodes=[...g.querySelectorAll('.ps-inline-history-plot')];return nodes.length===2&&nodes.every(x=>!x.textContent.includes('Verlauf beim Anzeigen')&&!x.textContent.includes('Verlauf wird geladen'));});
  while(!await chartsReady()&&Date.now()<deadline)await page.waitForTimeout(50);assert(await chartsReady());
  const chartShape=await grid.evaluate(g=>{const w=g.ownerDocument.defaultView;w.metricProof.plots=[...g.querySelectorAll('.ps-inline-history-plot')];w.metricProof.svg=[...g.querySelectorAll('.ps-inline-history-plot svg')];w.metricProof.storage=JSON.stringify(Object.entries(w.localStorage));return {plots:w.metricProof.plots.length,svg:w.metricProof.svg.length};});
  assert.equal(chartShape.plots,2);
  const baseline=allWS.length,ordinary=selected.length;assert.equal(ordinary,1);
  const order=()=>grid.evaluate(g=>[...g.children].map(c=>c.dataset.psMetricKind));
  await pin('illuminance').focus();await page.keyboard.press('Space');assert.deepEqual(await order(),['illuminance','humidity']);assert.equal(await pin('illuminance').getAttribute('aria-pressed'),'true');
  assert(await pin('illuminance').evaluate(b=>b===b.getRootNode().activeElement));
  await pin('humidity').focus();await page.keyboard.press('Space');await grid.getByRole('button',{name:'Luftfeuchte nach oben'}).focus();await page.keyboard.press('Space');assert.deepEqual(await order(),['humidity','illuminance']);
  assert(await grid.getByRole('button',{name:'Luftfeuchte nach oben'}).evaluate(b=>b===b.getRootNode().activeElement));
  await grid.getByRole('button',{name:'Luftfeuchte nach unten'}).focus();await page.keyboard.press('Space');assert.deepEqual(await order(),['illuminance','humidity']);
  await panel.getByRole('button',{name:'Messwertansicht zurücksetzen'}).click();assert.deepEqual(await order(),initialNodes.kinds);
  assert(await grid.evaluate(g=>{const p=g.ownerDocument.defaultView.metricProof;return p.cards.every((c,i)=>g.children[i]===c)&&p.doc===g.ownerDocument&&p.connection===p.panel.ha.connection&&p.plots.every((n,i)=>g.querySelectorAll('.ps-inline-history-plot')[i]===n)&&p.svg.every((n,i)=>g.querySelectorAll('.ps-inline-history-plot svg')[i]===n); }));
  await pin('illuminance').click();assert.deepEqual(allWS.slice(baseline),[],'pinning opened a new WS request');
  assert(await grid.evaluate(g=>{const w=g.ownerDocument.defaultView;return JSON.stringify(Object.entries(w.localStorage))===w.metricProof.storage;}),'pinning changed App localStorage');
  const unknown=await fixture('metric_unknown');assert.equal(unknown.service_calls,0);await pin('illuminance').waitFor({state:'detached'});assert.deepEqual(await order(),initialNodes.kinds);assert.equal(selected.length,ordinary);
  const restore=await fixture('restore');assert(restore.admitted);const restoredDeadline=Date.now()+15000;const humidityRestored=()=>panel.evaluate((node,id)=>node.ha.states[id]?.state==='48',scope.humidity);
  while(!await humidityRestored()&&Date.now()<restoredDeadline)await page.waitForTimeout(50);assert(await humidityRestored());assert.equal(await grid.locator('[data-ps-metric-pin]').count(),0);assert.equal(selected.length,ordinary);
  const reopen=async count=>{await panel.evaluate((node,a)=>node.openView('zones',{anchor:a}),scope.anchor);await pin('humidity').waitFor();await pin('illuminance').waitFor();lastProof(count);await sameSocket();};
  await reopen(2);await pin('illuminance').click();const revoke=await fixture('metric_registry_revoke');assert.equal(revoke.service_calls,0);assert.equal(revoke.metric_lux_admitted,false);assert.equal(revoke.registry_ids[scope.lux],initial.registry_ids[scope.lux]);
  await pin('illuminance').waitFor({state:'detached'});assert.deepEqual(await order(),initialNodes.kinds);assert.equal(selected.length,2);
  const restoreRegistry=await fixture('restore');assert(restoreRegistry.admitted&&restoreRegistry.metric_lux_admitted);assert.equal(restoreRegistry.registry_ids[scope.lux],initial.registry_ids[scope.lux]);assert.equal(await grid.locator('[data-ps-metric-pin]').count(),0);assert.equal(selected.length,2);
  await reopen(3);await pin('illuminance').click();await panel.evaluate((node,target)=>node.openView('zones',{anchor:target}),data.native[3].anchor);await panel.getByRole('heading',{name:'native presence 3',exact:true}).waitFor();assert.equal(await panel.locator('[data-ps-metric-pin]').count(),0);assert.equal(selected.length,3);
  await reopen(4);await pin('illuminance').click();const session=await fixture('session_revoke');assert.equal(session.service_calls,0);await panel.locator('[data-ps-metric-pin]').first().waitFor({state:'detached'});assert.equal(selected.length,4);assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);
  console.log(data.version+' genuine App '+width+': stock HA host+PKCE'+(width===320?' warm desktop then resize':'')+', exact humidity/lux HA roster/report IDs, original metric and '+chartShape.plots+' terminal plot nodes ('+chartShape.svg+' SVG), keyboard pins/reorder/reset, zero added WS/localStorage while pinning, unknown/registry/zone/session withdrawal, four deliberate same-socket reads, no service/window');await context.close();
 }finally{await browser?.close();for(const f of [core,app]){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
