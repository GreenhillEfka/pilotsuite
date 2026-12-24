'use strict';
// Genuine isolated Core + stock HA Native browser. Gate enabled only in child.
const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'..'),width=Number(process.env.PROBE_WIDTH||320);
(async()=>{
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'test_disposable_ha_active_path.py'),'--overview-live-browser'],
  {cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const lines=readline.createInterface({input:child.stdout});
 let browser;
 function receive(prefix,timeout=120000){
  return new Promise((ok,fail)=>{
   const clean=()=>{clearTimeout(timer);lines.off('line',line);child.off('exit',exit);};
   const exit=()=>{clean();fail(Error('fixture exited'));};
   const line=text=>{if(!text.startsWith(prefix))return;clean();ok(JSON.parse(text.slice(prefix.length)));};
   const timer=setTimeout(()=>{clean();fail(Error(prefix+' timeout'));},timeout);lines.on('line',line);child.once('exit',exit);
  });
 }
 async function command(op){const ack=receive('PILOTSUITE_ACK:');child.stdin.write(op+'\n');const result=await ack;assert.equal(result.op,op);return result;}
 try{
  const fixture=await receive('PILOTSUITE_PROTOCOL:');assert(fixture.gate_default_denied);assert(['2026.12.2','2026.12.3'].includes(fixture.version));
  const [a,b]=fixture.anchors,origin='http://127.0.0.1:'+fixture.port;
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const page=await browser.newPage({viewport:{width,height:900},locale:'en-US',hasTouch:width===320});page.setDefaultTimeout(25000);
  const aggregates=[],selected=[],other=[],writes=[],pending=new Map();let maxPending=0;
  let socketId=0;
  page.on('websocket',socket=>{
   const connection=++socketId;
   socket.on('framesent',frame=>{
    if(typeof frame.payload!=='string')return;const row=JSON.parse(frame.payload);
    if(row.type==='call_service'||/pilotsuite_single_action\/(?:confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|end_preview)$/.test(row.type??''))writes.push(row.type);
    if(row.type==='pilotsuite_single_action/brain_overview_active_paths'){
     const entry={id:row.id,connection,anchors:row.anchors,start:performance.now()};aggregates.push(entry);pending.set(connection+':'+row.id,entry);maxPending=Math.max(maxPending,pending.size);
    }else if(row.type==='pilotsuite_single_action/brain_runs')selected.push({anchor:row.anchor,time:performance.now()});
    else if(row.type==='history/history_during_period'||row.type?.endsWith('/brain_topology')||row.type?.endsWith('/zone_activity'))other.push({type:row.type,anchor:row.anchor});
   });
   socket.on('framereceived',frame=>{
    if(typeof frame.payload!=='string')return;const decoded=JSON.parse(frame.payload);
    for(const row of Array.isArray(decoded)?decoded:[decoded]){
     const key=connection+':'+row.id,entry=pending.get(key);
     if(row.type==='result'&&entry){entry.success=row.success;entry.zones=row.result?.zones;entry.end=performance.now();pending.delete(key);}
    }
   });
  });
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(fixture.username);
  await page.locator('input[name="password"]').fill(fixture.password);await page.getByRole('button',{name:/^(log in|sign in)$/i}).press('Enter');
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true);
  await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
  // Test-only capture of actual renderer, no product state or pose mutation.
  await page.evaluate(async()=>{
   const {BrainScene}=await import('/pilotsuite-single-action/brain-scene-v5.js');
   const original=BrainScene.prototype.setScope;
   BrainScene.prototype.setScope=function(...args){window.actualBrainScene=this;return original.apply(this,args);};
  });
  const panel=page.locator('ps-zone-action'),nav=page.getByRole('navigation',{name:'PilotSuite',exact:true}),brain=nav.getByRole('button',{name:'3D-Brain',exact:true});
  const proof=anchor=>panel.locator('[data-brain-key="'+anchor+'"][data-overview-current-path]');
  const row=anchor=>panel.locator('[data-brain-key="'+anchor+'"]');
  const current=anchor=>{const entry=aggregates.filter(item=>item.success===true).at(-1);return entry?.zones?.find(item=>item.anchor===anchor)?.paths??[];};
  async function waitAggregate(index){
   const deadline=performance.now()+22000;
   while(!aggregates[index]?.end&&performance.now()<deadline)await new Promise(r=>setTimeout(r,20));
   assert(aggregates[index]?.end,'physical aggregate '+index+' not settled');return aggregates[index];
  }
  function samePath(aggregate,trace){
   assert.deepEqual(aggregate,{timer:trace.timer,output:trace.light,finishes_at:trace.finishes_at,
    timer_updated:trace.timer_updated,output_updated:trace.light_updated,timer_context:trace.timer_context,output_context:trace.light_context});
  }
  const first=await command('run_a');assert.equal(first.selected[a].active_paths.length,1);assert.equal(first.selected[b].active_paths.length,0);
  assert.equal(aggregates.length,0);const otherBefore=other.length;await brain.press('Enter');
  await panel.getByText('Karte aller Habituszonen',{exact:true}).waitFor();await waitAggregate(0);
  await proof(a).waitFor();assert.equal(await proof(b).count(),0);
  samePath(current(a)[0],first.selected[a].active_paths[0]);assert.equal(current(b).length,0);
  const initialSocket=aggregates[0].connection;
  // Wait a real full lease and automatic renewal; second motion occurs AFTER initial window.
  await waitAggregate(1);assert(aggregates[1].start-aggregates[0].start>=14990);
  const second=await command('run_b');assert.equal(second.selected[b].active_paths.length,1);
  assert(performance.now()-aggregates[0].start>=15000,'second genuine event must occur after initial window');
  await waitAggregate(2);await proof(b).waitFor();await proof(a).waitFor();
  samePath(current(b)[0],second.selected[b].active_paths[0]);assert.equal(current(a).length,1);
  assert.equal(selected.length,0);assert.equal(other.length,otherBefore,'overview never fans out history or topology');
  console.log(fixture.version,width,'PASS real second event after initial 15s, same connection renewed, exact independent rule/timer/output witness');
  const disabled=await command('disable_b');
  assert.equal(disabled.states['automation.overview_fixture'].state,'off');
  assert.equal(disabled.states['timer.overview_fixture'].state,'active');assert.equal(disabled.states['light.alternate_fixture'].state,'on');
  assert.equal(disabled.selected[b].active_paths.length,0);assert(disabled.selected[b].runs.length>0,'historical trace retained');
  await waitAggregate(3);await proof(b).waitFor({state:'detached'});await proof(a).waitFor();assert.equal(current(b).length,0);
  console.log(fixture.version,width,'PASS real disabled rule clears at next aggregate; old timer/output remain and historical receipt retained');
  // Record re-enable semantics independently; continue to cover remaining boundaries even if this fails.
  const enabled=await command('enable_b');assert.equal(enabled.states['automation.overview_fixture'].state,'on');
  await waitAggregate(4);
  const reenabledRevived=enabled.selected[b].active_paths.length!==0||current(b).length!==0||await proof(b).count()!==0;
  if(reenabledRevived)console.error('FAIL real re-enable without fresh event revives old context; previous and current timer/output context unchanged:',
   JSON.stringify({historical:enabled.selected[b].runs.length,selected:enabled.selected[b].active_paths.length,aggregate:current(b).length}));
  else console.log('PASS re-enable alone does not revive old active path');
  const fresh=await command('run_b');assert.equal(fresh.selected[b].active_paths.length,1);
  await waitAggregate(5);await proof(b).waitFor();samePath(current(b)[0],fresh.selected[b].active_paths[0]);
  assert.notEqual(fresh.selected[b].active_paths[0].timer_context,second.selected[b].active_paths[0].timer_context);
  assert.equal(selected.length,0);assert.equal(other.length,otherBefore);
  const latest=aggregates.length;
  // Deliberate selected drill reads actual rule identity and live edges; global counts never carry rule ID.
  const label=await row(b).getAttribute('data-brain-zone-name');assert(label);
  await panel.getByRole('button',{name:'In '+label+' zoomen',exact:true}).press('Enter');
  const zone=panel.locator('.brain-panel[data-brain-level="zone"]');await zone.waitFor();
  const lane=zone.locator('.brain-active-paths'),active=lane.locator('.brain-active-path-row');await active.waitFor();
  assert.equal(await active.count(),1);assert.deepEqual(await lane.locator('dt').allTextContents(),['Auslöser','Regel','Nachlauf','Licht']);
  assert.match(await active.textContent(),/Overview Fixture/i);assert.match(await active.textContent(),/Alternate fixture/i);
  await zone.locator('.brain-running-path').first().waitFor();
  const mapProof=await zone.evaluate(el=>({edges:el.querySelectorAll('.brain-running-path').length,
   nodes:[...el.querySelectorAll('[data-brain-key]')].map(node=>[node.dataset.brainKey,node.dataset.nodeType,!!node.hidden])}));
  const incompleteGraph=mapProof.edges!==3;
  const timerIdentity=fresh.selected[b].active_paths[0].timer_identity;
  assert.equal(timerIdentity?.entity,"timer.overview_fixture");assert.equal(timerIdentity?.anchor,b);
  assert.equal(await zone.locator("[data-brain-live-timer]").count(),1);
  assert.deepEqual(selected.map(item=>item.anchor),[b]);assert.equal(aggregates.length,latest);
  if(incompleteGraph)console.error('FAIL selected exact rule lane but fewer than 3 actual graph edges: '+JSON.stringify(mapProof));
  else console.log('PASS exact selected rule and exactly 3 live path edges, no extra aggregate in selected zone');
  const mapLinks=await page.evaluate(()=>actualBrainScene.semanticGraph.proof.running);
  assert.deepEqual(mapLinks.sort(),[['binary_sensor.overview_motion','automation.overview_fixture'],['automation.overview_fixture','light.alternate_fixture'],['automation.overview_fixture','timer.overview_fixture']].sort());
  const index=zone.locator('.brain-index');if(!(await index.evaluate(el=>el.open)))await index.locator('summary').press('Enter');
  const ruleList=zone.locator('[data-brain-configured-rule="automation.overview_fixture"]');
  await zone.getByRole('button',{name:'Links drehen',exact:true}).press('Enter');
  const camera=await page.evaluate(()=>({...actualBrainScene.camera}));
  await ruleList.focus();
  assert(await ruleList.evaluate(el=>{window.originalFocus=el;return el.getRootNode().activeElement===el;}));
  const changed=await command('manual_b_off');assert.equal(changed.selected[b].active_paths.length,0);
  await zone.locator('[data-brain-live-timer]').waitFor({state:'detached'});
  assert.equal(await zone.locator('.brain-running-path').count(),0);
  assert.deepEqual(await page.evaluate(()=>({...actualBrainScene.camera})),camera);
  assert(await ruleList.evaluate(el=>el===window.originalFocus&&el.getRootNode().activeElement===el));
  assert.deepEqual(selected.map(item=>item.anchor),[b]);assert.equal(aggregates.length,latest);
  const resumed=await command('run_b');assert.equal(resumed.selected[b].active_paths.length,1);
  console.log('PASS exact directed links only, true output departure removes proof without camera/focus displacement or extra read');

  // Reopen overview on same browser connection; registry reassignment terminally withdraws verified counts.
  await zone.getByRole('button',{name:'Gesamtübersicht',exact:true}).press('Enter');await panel.getByText('Karte aller Habituszonen',{exact:true}).waitFor();
  await waitAggregate(latest);await proof(b).waitFor();
  await command('reassign_b');await proof(b).waitFor({state:'detached'});await proof(a).waitFor({state:'detached'});
  const stopped=aggregates.length;await page.waitForTimeout(16000);assert.equal(aggregates.length,stopped,'registry invalidation stops all automatic aggregate renewals');
  await command('restore_b');
  console.log('PASS genuine output reassignment withdraws and stops aggregate, no auto revival');
  // Deliberate new navigation after terminal registry invalidation.
  await nav.getByRole('button',{name:'Habitus-Zonen',exact:true}).press('Enter');
  await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
  await brain.press('Enter');await panel.getByText('Karte aller Habituszonen',{exact:true}).waitFor();
  await waitAggregate(stopped);await proof(b).waitFor();
  const demotedAt=performance.now(),demoted=await command('revoke');assert.equal(demoted.admin,false);
  await proof(b).waitFor({state:'detached'});await proof(a).waitFor({state:'detached'});
  const revokeMs=performance.now()-demotedAt;assert(revokeMs<18000,'revocation exceeds bounded next lease');
  await command('restore_admin');
  console.log('PASS real user role demotion withdraws overview proof after '+Math.round(revokeMs)+'ms (not claimed instant)');
  assert.equal(maxPending,1);assert.equal(writes.length,0,'no browser service/device calls');
  for(const entry of aggregates){assert.equal(entry.connection,initialSocket);assert.deepEqual(new Set(entry.anchors),new Set([a,b]));}
  for(let i=1;i<aggregates.length;i++)assert(aggregates[i].start-aggregates[i-1].start>=14990,'one physical aggregate per 15-second monotonic window');
  console.log('PASS exact same authenticated physical connection, max one pending, bounded 15s cadence, no browser commands');
  if(reenabledRevived||incompleteGraph)throw Error('real product residual: re-enable='+reenabledRevived+', incomplete graph='+incompleteGraph);
 }finally{
  await browser?.close();child.stdin.end();lines.close();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
