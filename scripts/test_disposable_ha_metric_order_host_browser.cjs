'use strict';
// Genuine isolated Core + stock native HA frontend; ordinary selected
// workspace only. No simulated registry, state stream or report payload.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path');
const root=path.resolve(__dirname,'..'),PREFIX='PILOTSUITE_PROTOCOL:';
function start(exe,script,args){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const out=readline.createInterface({input:child.stdout});
 function wait(predicate,timeout=150000){return new Promise((ok,fail)=>{
  const stop=()=>{clearTimeout(timer);out.off('line',line);child.off('exit',exit);};
  const exit=()=>{stop();fail(Error('fixture exited'));};
  const line=raw=>{if(!raw.startsWith(PREFIX))return;const payload=JSON.parse(raw.slice(PREFIX.length));if(predicate(payload)){stop();ok(payload);}};
  const timer=setTimeout(()=>{stop();fail(Error('fixture timeout'));},timeout);out.on('line',line);child.once('exit',exit);
 });}
 return {child,wait,ready:wait(data=>!!data.browser)};
}
(async()=>{
 let browser;const widths=process.env.PROBE_WIDTH?[Number(process.env.PROBE_WIDTH)]:[320,1280];
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host','--native-metric-order']);
 try{
  const data=await core.ready,origin='http://127.0.0.1:'+data.port,scope=data.sensor_comparison;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&scope.ref&&scope.peer&&scope.humidity&&scope.lux&&scope.owner_id);
  const fixture=async value=>{const reply=core.wait(row=>row.native_sensor_comparison===value,10000);core.child.stdin.write(JSON.stringify({operation:'native_sensor_comparison',value})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const width of widths){
   const initial=await fixture('restore');assert(initial.admitted&&initial.service_calls===0);
   const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US'}),page=await context.newPage();page.setDefaultTimeout(25000);
   const requests=[],results=[],writes=[],allReads=[],allWS=[];let popupCount=0;
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const server=socket.connectToServer(),scoped=new Map();
    socket.onMessage(raw=>{
     const r=typeof raw==='string'?JSON.parse(raw):null;
     if(r?.type&&r.type!=='ping')allWS.push(r.type);
     if(r?.type==='pilotsuite_single_action/workspace'){
      const keys=Object.keys(r).sort();allReads.push({type:r.type,anchor:r.anchor,keys});
      if(r.anchor===scope.anchor&&keys.join(',')==='anchor,id,type'){requests.push({anchor:r.anchor,keys});scoped.set(r.id,true);}
     }
     if(r?.type?.includes('sensor_report_times')||Object.keys(r??{}).some(key=>key==='sensor_report_times'))throw Error('new report request');
     if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
        /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(r?.type??''))writes.push(r.type);
     server.send(raw);
    });
    server.onMessage(raw=>{
     const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
     for(const r of Array.isArray(decoded)?decoded:[decoded])if(r?.type==='result'&&scoped.has(r.id)){
      results.push({success:r.success,error:r.error?.code??null,sidecar:r.result?.sensor_report_times??null});scoped.delete(r.id);
     }
     socket.send(raw);
    });
   });
   await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(data.browser.username);await page.locator('input[name="password"]').fill(data.browser.password);
   await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
   const actor=await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);
   await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
   page.on('popup',()=>popupCount++);
   const panel=page.locator('ps-zone-action').first();await page.getByRole('button',{name:/^native presence 2/}).first().click();
   await panel.getByRole('heading',{name:'native presence 2',exact:true}).waitFor();

   // Warm real desktop HA sidebar route; then select requested viewport.
   if(width!==1280)await page.setViewportSize({width,height:900});
   const grid=panel.locator('.ps-zone-summary .metric-grid'),pin=kind=>grid.locator('[data-ps-metric-pin='+kind+']');
   await pin('humidity').waitFor();await pin('illuminance').waitFor();
   const selected=results.at(-1)?.sidecar;assert(selected&&selected.anchor===scope.anchor&&selected.owner_registry_id===scope.owner_id);
   for(const id of [scope.humidity,scope.lux]){
    const row=selected.items.find(x=>x.entity===id);assert(row&&row.registry_id===initial.registry_ids[id]);
    assert.deepEqual([row.last_changed,row.last_updated,row.last_reported],[initial.changes[id].last_changed,initial.changes[id].last_updated,initial.reports[id]]);
   }
   const initialNodes=await grid.evaluate((g,scope)=>{
    const cards=[...g.children];window.metricProof={grid:g,cards,doc:g.ownerDocument,root:g.getRootNode(),panel:g.getRootNode().host};
    const ha=metricProof.panel.ha;metricProof.connection=ha.connection;
    return {kinds:cards.map(c=>c.dataset.psMetricKind),rows:cards.map(c=>c.querySelector('[data-ps-sensor-reading]')?.dataset.psSensorReading),registry:!!ha.entities,actor:ha.user.id};
   },scope);
   assert.deepEqual(initialNodes.kinds,['illuminance','humidity']);assert.deepEqual(initialNodes.rows,[scope.lux,scope.humidity]);
   assert.equal(initialNodes.actor,actor);assert(initialNodes.registry);
   await grid.scrollIntoViewIfNeeded();
   // Allow the existing viewport-triggered chart target to complete, once;
   // pinning is not allowed to start/duplicate a history request.
   await page.waitForFunction(()=>{const g=metricProof.grid;return [...g.querySelectorAll('.ps-inline-history-plot')].every(x=>!x.textContent.includes('Verlauf beim Anzeigen')&&!x.textContent.includes('Verlauf wird geladen'));});
   const baseline=allWS.slice(),ordinary=requests.length,storage=await page.evaluate(()=>JSON.stringify(Object.entries(localStorage)));
   assert.equal(ordinary,1);
   const order=()=>grid.evaluate(g=>[...g.children].map(c=>c.dataset.psMetricKind));
   await pin('illuminance').focus();await page.keyboard.press('Space');assert.deepEqual(await order(),['illuminance','humidity']);assert.equal(await pin('illuminance').getAttribute('aria-pressed'),'true');
   assert(await pin('illuminance').evaluate(b=>b===b.getRootNode().activeElement));
   await pin('humidity').focus();await page.keyboard.press('Space');
   await grid.getByRole('button',{name:'Luftfeuchte nach oben'}).focus();await page.keyboard.press('Space');
   assert.deepEqual(await order(),['humidity','illuminance']);
   assert(await grid.getByRole('button',{name:'Luftfeuchte nach oben'}).evaluate(b=>b===b.getRootNode().activeElement));
   await grid.getByRole('button',{name:'Luftfeuchte nach unten'}).focus();await page.keyboard.press('Space');
   assert.deepEqual(await order(),['illuminance','humidity']);
   await panel.getByRole('button',{name:'Messwertansicht zurücksetzen'}).click();assert.deepEqual(await order(),initialNodes.kinds);
   assert(await grid.evaluate(g=>metricProof.cards.every((c,i)=>g.children[i]===c)&&metricProof.doc===g.ownerDocument&&metricProof.connection===metricProof.panel.ha.connection));
   await pin('illuminance').click();
   assert.deepEqual(allWS.slice(baseline.length),[],'pinning opened a new WS request');
   assert.equal(await page.evaluate(()=>JSON.stringify(Object.entries(localStorage))),storage,'pinning changed localStorage');
   const unknown=await fixture('metric_unknown');assert.equal(unknown.service_calls,0);
   await pin('illuminance').waitFor({state:'detached'});assert.deepEqual(await order(),initialNodes.kinds);
   assert.equal(requests.length,ordinary);
   const restore=await fixture('restore');assert(restore.admitted);
   await page.waitForFunction(id=>metricProof.panel.ha.states[id]?.state==='48',scope.humidity);
   assert.equal(await grid.locator('[data-ps-metric-pin]').count(),0,'old controls resurrected');
   const reopen=async()=>{await panel.evaluate((node,scope)=>node.openView('zones',{anchor:scope.anchor}),scope);await pin('humidity').waitFor();await pin('illuminance').waitFor();};
   await reopen();await pin('illuminance').click();
   const revoke=await fixture('metric_registry_revoke');assert.equal(revoke.service_calls,0);
   await pin('illuminance').waitFor({state:'detached'});assert.deepEqual(await order(),initialNodes.kinds);
   const restoreRegistry=await fixture('restore');assert(restoreRegistry.admitted);
   await page.waitForFunction(scope=>{const el=metricProof.panel,owner=el.ha.entities?.[scope.anchor],lux=el.ha.entities?.[scope.lux],tag=owner?.labels?.find(x=>x!=='habitus_zone');return !!tag&&lux?.labels?.includes(tag)===true;},scope);
   await reopen();await pin('illuminance').click();
   await panel.evaluate((node,target)=>node.openView('zones',{anchor:target}),data.native[3].anchor);
   await panel.getByRole('heading',{name:'native presence 3',exact:true}).waitFor();assert.equal(await panel.locator('[data-ps-metric-pin]').count(),0);
   await reopen();await pin('illuminance').click();
   const revokedSession=await fixture('session_revoke');assert.equal(revokedSession.service_calls,0);
   await panel.locator('[data-ps-metric-pin]').first().waitFor({state:'detached'});assert.deepEqual(writes,[]);assert.equal(popupCount,0);
   assert(!allWS.some(x=>x.includes('metric_order')));
   console.log(data.version+' genuine Native '+width+': stock desktop entry'+(width===320?' then actual resize':'')+', exact humidity/lux HA roster and report IDs, keyboard/DOM original pins/reorder/reset, zero additional WS and no localStorage profile, unknown/registry/zone/real session revoke, no service/window');
   await context.close();
  }
 }finally{await browser?.close();core.child.stdin.end();await new Promise(ok=>core.child.exitCode!==null?ok():core.child.once('exit',ok));}
})().catch(error=>{console.error(error);process.exitCode=1;});
