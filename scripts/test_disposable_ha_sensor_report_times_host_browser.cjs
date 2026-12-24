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
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host','--native-sensor-report-times']);
 try{
  const data=await core.ready,origin='http://127.0.0.1:'+data.port,scope=data.sensor_comparison;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&scope.ref&&scope.peer&&scope.humidity&&scope.owner_id);
  const fixture=async value=>{const reply=core.wait(row=>row.native_sensor_comparison===value,10000);core.child.stdin.write(JSON.stringify({operation:'native_sensor_comparison',value})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const width of widths){
   const initial=await fixture('restore');assert(initial.admitted&&initial.service_calls===0);
   const context=await browser.newContext({viewport:{width,height:900},locale:'en-US'}),page=await context.newPage();page.setDefaultTimeout(25000);
   const requests=[],results=[],writes=[],allReads=[];let popupCount=0;
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const server=socket.connectToServer(),scoped=new Map();
    socket.onMessage(raw=>{
     const r=typeof raw==='string'?JSON.parse(raw):null;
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
   const clocks=panel.locator('[data-ps-sensor-report-times]'),card=id=>panel.locator('[data-ps-sensor-reading="'+id+'"]').locator('..').locator('[data-ps-sensor-report-times]');
   const allIds=[scope.ref,scope.peer,scope.humidity];
   const identity=await panel.evaluate((node,{scope,actor})=>{
    if(node.ha.user.id!==actor||node.anchor!==scope.anchor)throw Error('wrong actor/zone');
    const map=node.ha.entities;return {map:!!map,entries:[scope.anchor,scope.ref,scope.peer,scope.humidity].map(id=>{const r=map?.[id];return {key:id,entity_id:r?.entity_id,id:r?.id??r?.registry_id??null,labels:r?.labels??null};})};
   },{scope,actor});
   // The genuine stock registry may omit the registry ID from its display
   // row. Capture only that actual shape, never synthesize an ID.
   assert(identity.map,'actual stock registry display map unavailable');
   const sidecar=results.at(-1)?.sidecar;assert(sidecar&&sidecar.anchor===scope.anchor&&sidecar.owner_registry_id===scope.owner_id);
   for(const row of identity.entries){assert.equal(row.entity_id,row.key);const expected=row.key===scope.anchor?scope.owner_id:initial.registry_ids[row.key];if(row.id!==null)assert.equal(row.id,expected);}
   console.log('Stock registry evidence',JSON.stringify({version:data.version,width,map:identity.map,entries:identity.entries,owner:scope.owner_id,ids:initial.registry_ids}));
   try{for(const id of allIds)await card(id).waitFor();}
   catch(error){console.error('Report-clock diagnostic',JSON.stringify({identity,sidecar,requests,results,status:await clocks.count()}));throw error;}
   assert.equal(await clocks.count(),3);assert.equal(requests.length,1);assert.equal(results.length,1);
   const snapshot={};
   for(const id of allIds){
    const row=sidecar.items.find(x=>x.entity===id);assert(row&&row.registry_id===initial.registry_ids[id]);
    assert.deepEqual([row.last_changed,row.last_updated,row.last_reported],[initial.changes[id].last_changed,initial.changes[id].last_updated,initial.reports[id]]);
    await card(id).locator('summary').click();
    const stamps=await card(id).locator('time').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('datetime')));
    assert.deepEqual(stamps,[sidecar.evaluated_at,row.last_reported,row.last_updated,row.last_changed]);snapshot[id]=stamps;
    assert(await card(id).evaluate(node=>node.scrollWidth<=node.clientWidth+1&&node.getBoundingClientRect().right<=innerWidth+1));
   }
   assert.equal(await panel.locator('[data-ps-metric-kind=humidity] [data-ps-sensor-report-times]').count(),1);
   const prior=await panel.evaluate(node=>{const w=node.ownerDocument.defaultView;w.reportDoc=node.ownerDocument;w.reportPanel=node;w.reportSocket=node.ha.connection;return w.location.href;});
   // Identical stock report is not a state_changed event. The existing
   // snapshot stays the same, never claims a fresher physical measurement.
   const browserMarks=()=>panel.evaluate((node,ids)=>ids.map(id=>{const state=node.ha.states[id];return {entity:state?.entity_id,state:state?.state,last_changed:state?.last_changed,last_updated:state?.last_updated,last_reported:state?.last_reported};}),allIds);
   const beforeRepeat=await browserMarks(),repeat=await fixture('repeat_report');assert.deepEqual(repeat.changes,initial.changes);
   assert.deepEqual(await browserMarks(),beforeRepeat,'stock display unexpectedly changed on identical report');
   for(const id of allIds){assert(repeat.reports[id]>initial.reports[id]);assert.deepEqual(await card(id).locator('time').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('datetime'))),snapshot[id]);}
   assert.equal(requests.length,1);
   // Only a new deliberate normal navigation reads a new server snapshot.
   // No parallel state_reported feed, poll or inferred time.
   await panel.evaluate((node,scope)=>node.openView('zones',{anchor:scope.anchor}),scope);
   await card(scope.humidity).waitFor();assert.equal(requests.length,2);assert.equal(results.length,2);
   const reread=results.at(-1)?.sidecar;assert(reread&&reread.evaluated_at>sidecar.evaluated_at);
   for(const id of allIds){
    const row=reread.items.find(x=>x.entity===id);assert(row&&row.registry_id===initial.registry_ids[id]);
    assert.deepEqual([row.last_changed,row.last_updated,row.last_reported],[initial.changes[id].last_changed,initial.changes[id].last_updated,repeat.reports[id]]);
    await card(id).locator('summary').click();
    assert.deepEqual(await card(id).locator('time').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('datetime'))),[reread.evaluated_at,repeat.reports[id],initial.changes[id].last_updated,initial.changes[id].last_changed]);
   }
   assert.deepEqual(await browserMarks(),beforeRepeat);assert.equal(requests.length,2);
   console.log('Identical report then deliberate ordinary reread',JSON.stringify({version:data.version,width,before:initial.reports,after:repeat.reports,changes:repeat.changes,stock:beforeRepeat}));
   // True attribute-only update then changed value withdraw each prior card.
   const update=await fixture('attribute_change');
   assert.equal(update.changes[scope.ref].last_changed,repeat.changes[scope.ref].last_changed);
   assert(update.changes[scope.ref].last_updated>repeat.changes[scope.ref].last_updated);
   await card(scope.ref).waitFor({state:'detached'});assert.equal(await clocks.count(),2);
   const changed=await fixture('state_change');assert(changed.changes[scope.peer].last_changed>update.changes[scope.peer].last_changed);
   await card(scope.peer).waitFor({state:'detached'});assert.equal(await clocks.count(),1);
   assert.equal(requests.length,2);assert.deepEqual(writes,[]);assert.equal(popupCount,0);
   // Actual stock registry event revokes one member. Existing map replacement
   // invalidates all snapshot cards; no new query is started by this feature.
   const revoked=await fixture('registry_revoke');assert(!revoked.admitted&&revoked.service_calls===0);
   await clocks.first().waitFor({state:'detached'});assert.equal(await clocks.count(),0);assert.equal(requests.length,2);
   const still=await panel.evaluate(node=>{const w=node.ownerDocument.defaultView;return {doc:w.reportDoc===node.ownerDocument,panel:w.reportPanel===node,socket:w.reportSocket===node.ha.connection,href:w.location.href,anchor:node.anchor};});
   assert.deepEqual(still,{doc:true,panel:true,socket:true,href:prior,anchor:scope.anchor});
   // Deliberate existing route re-open obtains a fresh ordinary workspace.
   const restoredAgain=await fixture('restore');assert(restoredAgain.admitted);
   // The server registry mutation is not the stock browser registry stream.
   // Wait for the actual restored label and state to arrive before the
   // deliberate re-open; never render against a newer registry after dispatch.
   const restoreDeadline=Date.now()+15000;
   let restoredDisplay=false;
   while(Date.now()<restoreDeadline){
    restoredDisplay=await panel.evaluate((node,scope)=>{
     const owner=node.ha.entities?.[scope.anchor],peer=node.ha.entities?.[scope.peer];
     const tag=owner?.labels?.find(label=>label!=='habitus_zone');
     return !!tag&&peer?.labels?.includes(tag)===true&&node.ha.states?.[scope.peer]?.state==='73.4';
    },scope);
    if(restoredDisplay)break;await page.waitForTimeout(50);
   }
   assert(restoredDisplay,'stock display did not restore actual peer registry label and state');
   await panel.evaluate((node,scope)=>node.openView('zones',{anchor:scope.anchor}),scope);
   try{await card(scope.humidity).waitFor();}catch(error){console.error('Restored report diagnostic',JSON.stringify({results:results.slice(-1),requests,display:await panel.evaluate((node,scope)=>({labels:node.ha.entities?.[scope.peer]?.labels,state:node.ha.states?.[scope.peer]?.state}),scope)}));throw error;}
   assert.equal(requests.length,3);
   await panel.evaluate((node,target)=>node.openView('zones',{anchor:target}),data.native[3].anchor);
   await panel.getByRole('heading',{name:'native presence 3',exact:true}).waitFor();assert.equal(await clocks.count(),0);
   await panel.evaluate((node,scope)=>node.openView('zones',{anchor:scope.anchor}),scope);await card(scope.humidity).waitFor();assert.equal(requests.length,4);
   // Revocation targets this genuine authenticated local browser session.
   const revokedSession=await fixture('session_revoke');assert.equal(revokedSession.service_calls,0);
   await clocks.first().waitFor({state:'detached'});assert.equal(await clocks.count(),0);assert.deepEqual(writes,[]);assert.equal(popupCount,0);
   console.log(data.version+' Native '+width+': genuine stock registry/display and exact server state timestamps, concrete gallery/reference, identical report remains old snapshot until deliberate ordinary reread advances only last_reported, observed attribute and value changes withdraw, registry/zone/real session revoke, no extra report reads or actions');
   await context.close();
  }
 }finally{await browser?.close();core.child.stdin.end();await new Promise(ok=>core.child.exitCode!==null?ok():core.child.once('exit',ok));}
})().catch(error=>{console.error(error);process.exitCode=1;});
