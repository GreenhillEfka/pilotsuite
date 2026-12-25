'use strict';
// Genuine isolated HA frontend and App host. Only Supervisor metadata/ingress
// transport is simulated, as in the existing original-card host fixture.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-sensor-compare-stock-host-'));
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
 const reveal=process.env.PROBE_BRAIN_REVEAL==='1',siblings=process.env.PROBE_MEDIA_SIBLINGS==='1';assert(!(reveal&&siblings));
 const mode=process.env.PROBE_SURFACE||'both',widths=process.env.PROBE_WIDTH?[Number(process.env.PROBE_WIDTH)]:[320,1280];
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host',siblings?'--native-media-siblings':reveal?'--native-sensor-report-times':'--native-sensor-comparison'],PREFIX);
 const app=mode==='native'?null:start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app?.ready??Promise.resolve(null)]),origin='http://127.0.0.1:'+data.port,
   appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname,scope=data.sensor_comparison;
  assert(['2026.12.2','2026.12.3'].includes(data.version));if(siblings)assert(data.media_siblings);else assert(scope&&scope.ref&&scope.peer);
  const fixture=async value=>{const reply=core.wait(row=>row.native_sensor_comparison===value,10000);core.child.stdin.write(JSON.stringify({operation:'native_sensor_comparison',value})+'\n');return reply;};
  const mediaFixture=async value=>{const reply=core.wait(row=>row.native_media_siblings===value,10000);core.child.stdin.write(JSON.stringify({operation:'native_media_siblings',value})+'\n');return reply;};
  if(reveal){
   const ready=core.wait(row=>row.native_visual_cache_ready===true,10000);
   core.child.stdin.write(JSON.stringify({operation:'native_visual_cache_ready'})+'\n');await ready;
   assert.equal(data.native.length,13);
  }
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const packaged of [false,true].filter(appSurface=>mode==='both'||mode===(appSurface?'app':'native')))for(const width of widths){
   if(siblings){const restored=await mediaFixture('restore');assert(restored.service_calls===0&&restored.entity_calls===0);}else{const restored=await fixture('restore');assert(restored.admitted&&restored.service_calls===0);}
   const context=await browser.newContext({viewport:{width,height:900},locale:'en-US'}),page=await context.newPage();page.setDefaultTimeout(25000);
   const requests=[],results=[],writes=[],mock=[],recorder=[],brainWire=[],mediaEvidence=[];let popupCount=0,holdComparison=false,held=null;
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const server=socket.connectToServer(),scoped=new Map(),mediaScopes=new Map();
    socket.onMessage(raw=>{
     const r=typeof raw==='string'?JSON.parse(raw):null;let result;
     if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
     else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
     else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
     else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
     if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
     if(!siblings&&r?.type==='pilotsuite_single_action/workspace'&&r.anchor===scope.anchor){
      const request={choices:r.sensor_comparison_choices===true,choicesWitness:r.sensor_comparison_choices_witness===true,witness:r.sensor_comparison_witness===true,lease:typeof r.sensor_comparison_lease==='string'&&/^[0-9a-f]{64}$/.test(r.sensor_comparison_lease),pair:r.sensor_comparison?{reference:r.sensor_comparison.reference.entity,peer:r.sensor_comparison.peer.entity}:null};
      if(request.choices||request.pair){requests.push(request);scoped.set(r.id,request);}
     }
     if(r?.type==='history/history_during_period'||r?.type?.endsWith('/zone_activity'))recorder.push(r.type);
     if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
        /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(r?.type??''))writes.push(r.type);
     if((reveal||siblings)&&(r?.type==='history/history_during_period'||/^pilotsuite_single_action\/(?:workspace|brain_topology|brain_runs|brain_overview_active_paths|zone_activity|brain_motion_routes)$/.test(r?.type??'')))brainWire.push({type:r.type,anchor:r.anchor??null});
     if(siblings&&r?.type==='pilotsuite_single_action/workspace'&&r.anchor===data.media_siblings.anchor&&r.include_device_scope===true)mediaScopes.set(r.id,true);
     server.send(raw);
    });
    server.onMessage(raw=>{
     // Stock HA may coalesce a registry event and its response in a JSON
     // array. Observe each exact result without changing the forwarded frame.
     const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
     if(siblings)for(const r of Array.isArray(decoded)?decoded:[decoded])if(r?.type==='result'&&mediaScopes.has(r.id)){
      const ds=r.result?.device_scope;
      mediaEvidence.push({success:r.success,players:ds?.players,devices:ds?.devices,capabilities:ds?.media_capabilities,labels:r.result?.label_membership,members:r.result?.members});mediaScopes.delete(r.id);
     }
     for(const r of Array.isArray(decoded)?decoded:[decoded])if(r?.type==='result'&&scoped.has(r.id)){
      const request=scoped.get(r.id);
      results.push({request,success:r.success,error:r.error?.code??null,witness:r.result?.sensor_comparison_witness??null,choiceWitness:r.result?.sensor_comparison_choices_witness?{items:r.result.sensor_comparison_choices_witness.items,expires:r.result.sensor_comparison_choices_witness.expires_in_seconds}:null});scoped.delete(r.id);
      if(holdComparison&&request.pair&&r.success){
       // Hold only the exact existing comparison result, never forge a frame.
       assert(!Array.isArray(decoded)||decoded.length===1,'unexpected coalesced receipt');assert(!held);
       held=()=>socket.send(raw);holdComparison=false;return;
      }
     }
     socket.send(raw);
    });
   });
   await context.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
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
   }else{
    await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});

   }
   page.on('popup',()=>popupCount++);
   const panel=view.locator('ps-zone-action').first();
   if(siblings){
    await require('./assert_disposable_ha_media_siblings.cjs')({page,view,panel,packaged,width,actor,data,mediaFixture,brainWire,mediaEvidence,writes,context,mock});
    await context.close();continue;
   }
   if(reveal){
    await require('./assert_disposable_ha_brain_named_reveal.cjs')({page,view,panel,packaged,width,actor,data,fixture,brainWire,writes,context,mock});
    await context.close();continue;
   }
   await view.getByRole('button',{name:/^native presence 2/}).first().click();
   await panel.getByRole('heading',{name:'native presence 2',exact:true}).waitFor();
   const section=panel.locator('[data-ps-sensor-comparison]'),overview=section.locator('summary'),read=section.getByRole('button',{name:'Sensoren auswählen',exact:true}),
     reference=section.getByLabel('Referenz',{exact:true}),peer=section.getByLabel('Vergleichssensor',{exact:true}),compare=section.getByRole('button',{name:'Vergleichen',exact:true}),
     result=section.getByRole('heading',{name:'Bestätigte Momentaufnahme der HA-Meldungen'});
   await section.waitFor();await overview.scrollIntoViewIfNeeded();
   // Ordinary zone loading/visibility may request existing activity/graphs;
   // no comparison request is allowed before explicit operator interaction.
   await page.waitForTimeout(500);assert.deepEqual(requests,[]);
   const recorderBefore=recorder.length;
   const prior=await panel.evaluate((node,{anchor,actor})=>{const w=node.ownerDocument.defaultView;
     if(node.anchor!==anchor||node.ha.user.id!==actor)throw Error('wrong native zone/actor');
     w.compareDoc=node.ownerDocument;w.comparePanel=node;w.compareSocket=node.ha.connection;return w.location.href;},{anchor:scope.anchor,actor});
   await overview.press('Enter');assert.deepEqual(requests,[]);
   const choosePair=async()=>{
    const count=requests.length;await read.press('Enter');await section.getByText('Wähle beide Sensoren selbst aus.').waitFor();
    assert.equal(requests.length,count+1);assert.deepEqual(requests.at(-1),{choices:true,choicesWitness:true,witness:false,lease:false,pair:null});
    assert.equal(results.at(-1).choiceWitness.expires,60);assert.equal(await reference.inputValue(),'');assert.equal(await peer.inputValue(),'');
    assert.equal(await reference.locator('option[value="'+scope.ref+'"]').textContent(),'Fixture Compare Reference (°C)');
    assert.equal(await reference.locator('option[value="'+scope.peer+'"]').textContent(),'Fixture Compare Peer (°F)');
    await reference.selectOption(scope.ref);await peer.selectOption(scope.peer);assert.equal(requests.length,count+1);
    return results.at(-1).choiceWitness.items;
   };
   const choiceWitness=await choosePair();assert.equal(requests.length,1);
   const cached=()=>panel.evaluate((node,scope)=>[scope.ref,scope.peer].map(id=>{const s=node.ha.states[id];return {id,state:s?.state,last_changed:s?.last_changed,last_updated:s?.last_updated,last_reported:s?.last_reported};}),scope);
   const beforeReport=await fixture('audit'),beforeCache=await cached(),newReport=await fixture('repeat_report');
   assert.deepEqual(newReport.changes,beforeReport.changes);
   for(const id of [scope.ref,scope.peer])assert(newReport.reports[id]>beforeReport.reports[id]);
   const afterCache=await cached();
   assert.deepEqual(afterCache,beforeCache,'identical value/attributes unexpectedly updated frontend state');
   if(packaged)assert(afterCache.some(row=>typeof row.last_reported==='string'&&row.last_reported<newReport.reports[row.id]),'missing genuine older cached App report');
   else{
    // Do not infer native precision from the screen size or success alone.
    // Stock compressed frontend strings must be exact millisecond floors
    // of the actual independent server witnesses, with genuine lost digits.
    let lostPrecision=false;
    for(const row of afterCache)for(const field of ['last_changed','last_updated']){
     const exact=newReport.changes[row.id][field];assert(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}\+00:00$/.test(exact));
     assert.equal(row[field],exact.replace(/(\.\d{3})\d{3}\+00:00$/,'$1Z'));
     lostPrecision ||= exact.slice(-9,-6)!=='000';
    }
    assert(lostPrecision,'fixture did not expose actual native precision loss');
   }
   console.log('Precision evidence',JSON.stringify({version:data.version,surface:packaged?'App':'Native',width,cached:afterCache,changes:newReport.changes,reports:newReport.reports}));
   await compare.press('Enter');try{await result.waitFor();}catch(error){
    console.error('Comparison diagnostic',JSON.stringify({requests,results,status:await section.locator('[role=status]').textContent(),states:await panel.evaluate((node,scope)=>[scope.ref,scope.peer].map(id=>{const s=node.ha.states[id];return {id:s?.entity_id,state:s?.state,last_changed:s?.last_changed,last_updated:s?.last_updated,last_reported:s?.last_reported,unit:s?.attributes?.unit_of_measurement};}),scope),audit:await fixture('audit')}));throw error;
   }assert.equal(requests.length,2);
   assert.deepEqual(requests[1],{choices:false,choicesWitness:false,witness:true,lease:true,pair:{reference:scope.ref,peer:scope.peer}});
   await section.getByText('+3 °C',{exact:true}).waitFor();await section.getByText('Referenz: Fixture Compare Reference',{exact:true}).waitFor();
   await section.getByText('Vergleichssensor: Fixture Compare Peer',{exact:true}).waitFor();assert.equal(await section.locator('time').count(),2);
   const stamps=await fixture('audit');const actualStamps=await section.locator('time').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('datetime')));
   assert.deepEqual(actualStamps,[stamps.reports[scope.ref],stamps.reports[scope.peer]]);
   for(const [role,id] of [['reference',scope.ref],['peer',scope.peer]]){
    assert.deepEqual(results.at(-1).witness[role],{entity:id,...stamps.changes[id]});
    assert.deepEqual(choiceWitness.find(row=>row.entity===id),results.at(-1).witness[role]);
   }
   await section.getByText(/Server-Momentaufnahme geprüft, keine dauerhaft aktuelle Anzeige/).waitFor();
   assert.equal(stamps.service_calls,0);assert.equal(recorder.length,recorderBefore);
   const still=await panel.evaluate(node=>{const w=node.ownerDocument.defaultView;return {doc:w.compareDoc===node.ownerDocument,panel:w.comparePanel===node,socket:w.compareSocket===node.ha.connection,href:w.location.href,anchor:node.anchor};});
   assert.deepEqual(still,{doc:true,panel:true,socket:true,href:prior,anchor:scope.anchor});
   assert.equal(context.pages().length,1);assert.equal(popupCount,0);assert.deepEqual(writes,[]);
   assert.equal(await reference.isVisible(),false);assert(await section.locator('button[data-ps-action-primary]').isDisabled());
   const beforeChange=requests.length;await fixture('state_change');await result.waitFor({state:'detached'});assert.equal(requests.length,beforeChange);
   await choosePair();await compare.press('Enter');await result.waitFor();await section.getByText('+4 °C',{exact:true}).waitFor();assert.equal(requests.length,beforeChange+2);
   // A selected lease cannot survive an observed before-click state change and return.
   await choosePair();const priorABA=requests.length;
   await fixture('restore_value');
   const abaRestore=Date.now()+10000;while((await cached())[1].state!=='73.4'&&Date.now()<abaRestore)await page.waitForTimeout(20);
   assert.equal((await cached())[1].state,'73.4');
   await fixture('state_change');
   const abaChange=Date.now()+10000;while((await cached())[1].state!=='75.2'&&Date.now()<abaChange)await page.waitForTimeout(20);
   assert.equal((await cached())[1].state,'75.2');
   await compare.press('Enter');await section.getByText(/Aktuelle Sensorzustände nicht bestätigt/).waitFor();
   assert.equal(requests.length,priorABA);assert.equal(await reference.isVisible(),false);assert.equal(await result.count(),0);
   // Withhold only the genuine server snapshot while a real changed and then
   // restored state arrives through stock HA. The older receipt must stay hidden.
   await choosePair();holdComparison=true;const heldStart=requests.length;
   await compare.press('Enter');
   const heldDeadline=Date.now()+15000;while(!held&&Date.now()<heldDeadline)await page.waitForTimeout(20);
   assert(held,'no real comparison receipt held');
   await fixture('restore_value');
   const restoredDeadline=Date.now()+10000;while((await cached())[1].state!=='73.4'&&Date.now()<restoredDeadline)await page.waitForTimeout(20);
   assert.equal((await cached())[1].state,'73.4');
   await fixture('state_change');
   const changedDeadline=Date.now()+10000;while((await cached())[1].state!=='75.2'&&Date.now()<changedDeadline)await page.waitForTimeout(20);
   assert.equal((await cached())[1].state,'75.2');
   held();held=null;await section.getByText(/Die Zustandsmeldung hat sich während des Abrufs geändert/).waitFor();
   assert.equal(await result.count(),0);assert.equal(requests.length,heldStart+1);
   // Actual Registry revocation after the production existing_subrooms await.
   await choosePair();const arm=await fixture('arm');assert.equal(arm.armed,true);const start=requests.length,startResults=results.length;
   await compare.press('Enter');const deadline=Date.now()+15000;while(results.length<startResults+1&&Date.now()<deadline)await page.waitForTimeout(50);
   const audit=await fixture('audit');assert(audit.changed&&!audit.armed&&!audit.admitted);assert.equal(audit.service_calls,0);
   assert.equal(requests.length,start+1);assert.equal(results.length,startResults+1);assert.equal(results.at(-1).error,'changed');
   await result.waitFor({state:'detached'});await reference.waitFor({state:'hidden'});
   assert.equal(requests.length,start+1);assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);assert.equal(popupCount,0);
   console.log(`${data.version} ${packaged?'App':'Native'} ${width}: genuine sensor choices and signed comparison, exactly two deliberate workspace requests, exact choice/pair lease witnesses, actual last_reported and cached Native/App corroboration, one-use and pre-click/held-receipt ABA denial, no extra history/service, same actor/document/socket, real report change withdrawn and mid-await Registry removal denied (changed), no automatic retry`);
   await context.close();
  }
 }finally{await browser?.close();for(const f of [core,app].filter(Boolean)){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
