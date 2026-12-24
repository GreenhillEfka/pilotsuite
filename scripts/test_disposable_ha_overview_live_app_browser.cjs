'use strict';
// Genuine isolated Core + actual embedded App host. Only Supervisor metadata/ingress transport is simulated.
const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path'),fs=require('node:fs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'..'),width=Number(process.env.PROBE_WIDTH||320);
(async()=>{
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'test_disposable_ha_active_path.py'),'--overview-live-browser','--overview-live-app-browser'],
  {cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const lines=readline.createInterface({input:child.stdout});
 const tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-overview-app-host-'));
 const app=spawn(process.env.PYTHON,[path.join(__dirname,'stock_entry_browser_fixture.py'),tmp,'empty'],
  {cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const appLines=readline.createInterface({input:app.stdout});
 const appReady=new Promise((ok,fail)=>{
   const timer=setTimeout(()=>fail(Error('App fixture startup timeout')),150000);
   app.once('exit',()=>{clearTimeout(timer);fail(Error('App fixture exited'));});
   appLines.on('line',line=>{if(line.startsWith('{"workspace"')){clearTimeout(timer);ok(JSON.parse(line));}});
 });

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
  const [a,b]=fixture.anchors,origin='http://127.0.0.1:'+fixture.port,appURL=new URL((await appReady).workspace),ingress=appURL.pathname;
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({viewport:{width,height:900},locale:'en-US',hasTouch:width===320});const page=await context.newPage();page.setDefaultTimeout(25000);
  const aggregates=[],selected=[],other=[],writes=[],pending=new Map();let maxPending=0;
  let socketId=0;
  const traceSent=(raw,connection)=>{
    const row=typeof raw==='string'?JSON.parse(raw):null;if(!row)return;
    if(row.type==='call_service'||row.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||/pilotsuite_single_action\/(?:confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|end_preview)$/.test(row.type??''))writes.push(row.type);
    if(row.type==='pilotsuite_single_action/brain_overview_active_paths'){
     const entry={id:row.id,connection,anchors:row.anchors,start:performance.now()};aggregates.push(entry);pending.set(connection+':'+row.id,entry);maxPending=Math.max(maxPending,pending.size);
    }else if(row.type==='pilotsuite_single_action/brain_runs')selected.push({anchor:row.anchor,time:performance.now()});
    else if(row.type==='history/history_during_period'||row.type?.endsWith('/brain_topology')||row.type?.endsWith('/zone_activity'))other.push({type:row.type,anchor:row.anchor});
  };
  const traceReceived=(raw,connection)=>{
    const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
    for(const row of Array.isArray(decoded)?decoded:[decoded]){
     if(!row)continue;const key=connection+':'+row.id,entry=pending.get(key);
     if(row.type==='result'&&entry){entry.success=row.success;entry.zones=row.result?.zones;entry.end=performance.now();pending.delete(key);}
    }
  };
  const mock=[];
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const connection=++socketId,server=socket.connectToServer();socket.onMessage(raw=>{
    const r=typeof raw==='string'?JSON.parse(raw):null;let result;
    if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
    else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
    else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
    traceSent(raw,connection);server.send(raw);
   });
   server.onMessage(raw=>{traceReceived(raw,connection);socket.send(raw);});
  });
  await context.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
    if(u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});}
    return r.continue();
  });
  await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(fixture.username);
  await page.locator('input[name="password"]').fill(fixture.password);await page.getByRole('button',{name:/^(log in|sign in)$/i}).press('Enter');
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  const actor=await page.evaluate(()=>document.querySelector('home-assistant')?.hass?.user?.id);assert(actor);
  await page.goto(origin+'/fixture_pilot_app');
  const ha=page.locator('ha-panel-app');await ha.waitFor();
  const view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});
  assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
  const close=view.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
  const connect=view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([page.waitForEvent('popup'),connect.click()]);
  await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
  if(await field.isVisible()){await field.fill(fixture.username);await login.locator('input[name="password"]').fill(fixture.password);await login.locator('input[name="password"]').press('Enter');}
  const panel=view.locator('ps-zone-action').first();await panel.waitFor({timeout:60000});
  await panel.evaluate(async(node,actor)=>{
   const w=node.ownerDocument.defaultView;
   const until=Date.now()+15000;while(!node.ha?.connection?.connected&&Date.now()<until)await new Promise(r=>setTimeout(r,25));
   if(node.ha?.user?.id!==actor||!node.ha?.connection?.connected||node.dataset.pilotAppShell!=='true')throw Error('actual App actor/connection not admitted');
   const {BrainScene}=await import(new URL('assets/app-panel/brain-scene-v5.js',w.location.href).href);
   const original=BrainScene.prototype.setScope;
   BrainScene.prototype.setScope=function(...args){w.actualBrainScene=this;return original.apply(this,args);};
  },actor);
  assert.equal(context.pages().length,1);assert(mock.includes('supervisor/ingress/info'));
  const showMenu=async()=>{const toggle=view.getByRole('button',{name:'Menü öffnen',exact:true});if(await toggle.isVisible())await toggle.click();};
  const brain=view.getByRole('link',{name:'3D-Brain',exact:true});
  async function enterBrain(){await showMenu();await brain.click();}
  const proof=anchor=>panel.locator('[data-brain-key="'+anchor+'"][data-overview-current-path]');
  const row=anchor=>panel.locator('[data-brain-key="'+anchor+'"]');
  async function waitProof(anchor){
   await proof(anchor).waitFor({state:'attached'});
   const label=await row(anchor).getAttribute('data-brain-zone-name');assert(label);
   // CSS relative to this list row, not a Playwright has-locator rooted
   // at the panel again. The exact label is taken from the same spatial pin.
   const item=panel.locator('.brain-overview-zone:has(button[aria-label='+JSON.stringify('In '+label+' zoomen')+'])');
   assert.equal(await item.count(),1);
   assert.equal(await item.locator('.brain-overview-name').textContent(),label);
   await item.locator('.brain-overview-current-path[data-proof="active"]').waitFor({state:'visible'});
   assert.equal(await item.locator('.brain-overview-current-path').textContent(),'1 belegter aktueller Pfad');
  }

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
  assert.equal(aggregates.length,0);const otherBefore=other.length;await enterBrain();
  await panel.getByText('Karte aller Habituszonen',{exact:true}).waitFor();await waitAggregate(0);
  await waitProof(a);assert.equal(await proof(b).count(),0);
  samePath(current(a)[0],first.selected[a].active_paths[0]);assert.equal(current(b).length,0);
  // A named spatial marker can be hidden by clipping/overlap at 320px.
  // The actual visible index status must already be present, and deliberate
  // camera rotation must reveal the exact marked pin without altering scope.
  const cameraRotateBefore=aggregates.length;
  for(let turn=0;turn<24&&!(await proof(a).isVisible());turn++){
   await panel.getByRole('button',{name:'Links drehen',exact:true}).press('Enter');await page.waitForTimeout(100);
  }
  assert(await proof(a).isVisible(),'actual active region cannot be revealed by rotation');
  assert.equal(aggregates.length,cameraRotateBefore);assert.equal(selected.length,0);assert.equal(other.length,otherBefore);
  console.log('PASS actual active named index and spatial region marker visible after deliberate camera rotation');
  const initialSocket=aggregates[0].connection;
  // Wait a real full lease and automatic renewal; second motion occurs AFTER initial window.
  await waitAggregate(1);assert(aggregates[1].start-aggregates[0].start>=14990);
  const second=await command('run_b');assert.equal(second.selected[b].active_paths.length,1);
  assert(performance.now()-aggregates[0].start>=15000,'second genuine event must occur after initial window');
  await waitAggregate(2);await waitProof(b);await waitProof(a);
  samePath(current(b)[0],second.selected[b].active_paths[0]);assert.equal(current(a).length,1);
  assert.equal(selected.length,0);assert.equal(other.length,otherBefore,'overview never fans out history or topology');
  console.log(fixture.version,'App-host',width,'PASS real second event after initial 15s, same connection renewed, exact independent rule/timer/output witness');
  const disabled=await command('disable_b');
  assert.equal(disabled.states['automation.overview_fixture'].state,'off');
  assert.equal(disabled.states['timer.overview_fixture'].state,'active');assert.equal(disabled.states['light.alternate_fixture'].state,'on');
  assert.equal(disabled.selected[b].active_paths.length,0);assert(disabled.selected[b].runs.length>0,'historical trace retained');
  await waitAggregate(3);await proof(b).waitFor({state:'detached'});await waitProof(a);assert.equal(current(b).length,0);
  console.log(fixture.version,'App-host',width,'PASS real disabled rule clears at next aggregate; old timer/output remain and historical receipt retained');
  // Record re-enable semantics independently; continue to cover remaining boundaries even if this fails.
  const enabled=await command('enable_b');assert.equal(enabled.states['automation.overview_fixture'].state,'on');
  await waitAggregate(4);
  const reenabledRevived=enabled.selected[b].active_paths.length!==0||current(b).length!==0||await proof(b).count()!==0;
  if(reenabledRevived)console.error('FAIL real re-enable without fresh event revives old context; previous and current timer/output context unchanged:',
   JSON.stringify({historical:enabled.selected[b].runs.length,selected:enabled.selected[b].active_paths.length,aggregate:current(b).length}));
  else console.log('PASS re-enable alone does not revive old active path');
  const fresh=await command('run_b');assert.equal(fresh.selected[b].active_paths.length,1);
  await waitAggregate(5);await waitProof(b);samePath(current(b)[0],fresh.selected[b].active_paths[0]);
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
  const mapLinks=await panel.evaluate(node=>node.ownerDocument.defaultView.actualBrainScene.semanticGraph.proof.running);
  assert.deepEqual(mapLinks.sort(),[['binary_sensor.overview_motion','automation.overview_fixture'],['automation.overview_fixture','light.alternate_fixture'],['automation.overview_fixture','timer.overview_fixture']].sort());
  const index=zone.locator('.brain-index');if(!(await index.evaluate(el=>el.open)))await index.locator('summary').press('Enter');
  const ruleList=zone.locator('[data-brain-configured-rule="automation.overview_fixture"]');
  await zone.getByRole('button',{name:'Links drehen',exact:true}).press('Enter');
  const camera=await panel.evaluate(node=>({...node.ownerDocument.defaultView.actualBrainScene.camera}));
  await ruleList.focus();
  assert(await ruleList.evaluate(el=>{window.originalFocus=el;return el.getRootNode().activeElement===el;}));
  const changed=await command('manual_b_off');assert.equal(changed.selected[b].active_paths.length,0);
  await zone.locator('[data-brain-live-timer]').waitFor({state:'detached'});
  assert.equal(await zone.locator('.brain-running-path').count(),0);
  assert.deepEqual(await panel.evaluate(node=>({...node.ownerDocument.defaultView.actualBrainScene.camera})),camera);
  assert(await ruleList.evaluate(el=>el===window.originalFocus&&el.getRootNode().activeElement===el));
  assert.deepEqual(selected.map(item=>item.anchor),[b]);assert.equal(aggregates.length,latest);
  const resumed=await command('run_b');assert.equal(resumed.selected[b].active_paths.length,1);
  console.log('PASS exact directed links only, true output departure removes proof without camera/focus displacement or extra read');

  // Reopen overview on same browser connection; registry reassignment terminally withdraws verified counts.
  await zone.getByRole('button',{name:'Gesamtübersicht',exact:true}).press('Enter');await panel.getByText('Karte aller Habituszonen',{exact:true}).waitFor();
  await waitAggregate(latest);await waitProof(b);
  await command('reassign_b');await proof(b).waitFor({state:'detached'});await proof(a).waitFor({state:'detached'});
  const stopped=aggregates.length;await page.waitForTimeout(16000);assert.equal(aggregates.length,stopped,'registry invalidation stops all automatic aggregate renewals');
  await command('restore_b');await page.waitForTimeout(16000);assert.equal(aggregates.length,stopped);assert.equal(await proof(b).count(),0);assert.equal(await proof(a).count(),0);
  console.log('PASS genuine output reassignment withdraws, stops aggregate and remains withdrawn after actual registry restoration until deliberate navigation');
  // Deliberate new navigation after terminal registry invalidation.
  await showMenu();const branch=view.locator('.ps-sidebar-zones');if(!await branch.evaluate(el=>el.open))await branch.locator('summary').click();await branch.getByRole('link',{name:'Zonenübersicht',exact:true}).click();
  await enterBrain();await panel.getByText('Karte aller Habituszonen',{exact:true}).waitFor();
  await waitAggregate(stopped);await waitProof(b);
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
  await browser?.close();const exitAfter=proc=>proc.exitCode!==null?Promise.resolve(proc.exitCode):new Promise(ok=>proc.once('exit',ok));
  const childExit=exitAfter(child),appExit=exitAfter(app);child.stdin.end();app.stdin.end();
  const exits=await Promise.all([childExit,appExit]);lines.close();appLines.close();fs.rmSync(tmp,{recursive:true,force:true});assert.deepEqual(exits,[0,0],'both fixtures cleanly closed');
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
