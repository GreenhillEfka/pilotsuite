'use strict';
const {assertDenseRelationGeometry}=require('./brain_projection_geometry_assert.cjs');
// Genuine dense Brain read-only coverage in actual isolated stock HA Native/App.
// In App only existing Supervisor metadata/ingress transport is simulated.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-dense-stock-host-'));
const PREFIX='PILOTSUITE_PROTOCOL:';
const inventoryHomonyms=process.argv.includes('--inventory-homonyms');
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
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host',inventoryHomonyms?'--native-dense-brain-homonyms':'--native-dense-brain'],PREFIX);
 const app=mode==='native'?null:start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app?.ready??Promise.resolve(null)]),origin='http://127.0.0.1:'+data.port,
   appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname,scope=data.dense_brain;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&scope.ids.length>=46&&new Set(scope.ids).size===scope.ids.length&&/^[a-f0-9]{32}$/.test(scope.registry_id));
  const fixture=async value=>{const reply=core.wait(row=>row.native_dense_brain===value,10000);core.child.stdin.write(JSON.stringify({operation:'native_dense_brain',value})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const packaged of [false,true].filter(appSurface=>mode==='both'||mode===(appSurface?'app':'native')))for(const width of widths){
   const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320,reducedMotion:'reduce'}),page=await context.newPage();page.setDefaultTimeout(25000);
   const requests=[],results=[],writes=[],mock=[],served={};let popupCount=0;
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const server=socket.connectToServer(),scoped=new Map();
    socket.onMessage(raw=>{
     const r=typeof raw==='string'?JSON.parse(raw):null;let result;
     if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
     else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
     else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
     else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
     if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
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
    if(appURL&&u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];const body=Buffer.from(await f.arrayBuffer());if(inventoryHomonyms&&f.status===200&&/\/(zone-v27|brain-v7)\.js$/.test(u.pathname))served[path.basename(u.pathname)]=createHash('sha256').update(body).digest('hex');return r.fulfill({status:f.status,headers,body});}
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
    const brainLink=view.getByRole('link',{name:'3D-Brain',exact:true});if(!await brainLink.isVisible())await view.getByRole('button',{name:'Menü öffnen',exact:true}).click();await brainLink.click();
   }else{
    await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
    await page.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'3D-Brain',exact:true}).click();
   }
   page.on('popup',()=>popupCount++);
   const rootPanel=view.locator('ps-zone-action').first(),brain=rootPanel.locator('.brain-panel');
   await brain.getByRole('heading',{name:'Karte aller Habituszonen'}).waitFor();
   await brain.getByRole('button',{name:'In native presence 2 zoomen',exact:true}).click();
   await brain.getByRole('heading',{name:'Zonenkarte: native presence 2'}).waitFor();
   if(width!==1280){await page.setViewportSize({width,height:900});await page.waitForTimeout(300);}
   const sort=ids=>[...ids].sort(),group=id=>/^(sensor|binary_sensor)\./.test(id)?'sensors':/^(light|switch)\./.test(id)?'lights':/^input_|^timer\.|^counter\.|^schedule\./.test(id)?'helpers':/^automation\./.test(id)?'automations': /^(media_player|remote)\./.test(id)?'media':/^(climate|humidifier)\./.test(id)?'climate':/^fan\./.test(id)?'ventilation':/^vacuum\./.test(id)?'cleaning':/^camera\./.test(id)?'cameras':/^cover\./.test(id)?'covers':/^scene\./.test(id)?'scenes':/^script\./.test(id)?'services':'other';
   const stage=surface=>surface.locator('.brain-figure'),toggle=surface=>surface.locator('[data-brain-map-density-toggle]');
   const exactReads=async (n,where)=>{await page.waitForTimeout(100);assert.deepEqual(requests.slice(n),[],where+': '+JSON.stringify(requests.slice(n)));};
   const quiet=async()=>{let prior=-1,stable=0;for(let i=0;i<80;i++){await page.waitForTimeout(125);const current=requests.length;if(current===prior)stable++;else stable=0;prior=current;if(stable>=8)return current;}throw Error('existing workspace reads did not settle');};
   function expectedFromActual(after=0){
    const matching=results.slice(after).filter(row=>row.request.anchor===scope.anchor&&row.success===true);
    const workspace=matching.filter(row=>row.request.type.endsWith('/workspace')&&row.request.device&&Array.isArray(row.result?.members)&&Array.isArray(row.result?.sensors?.items)).at(-1)?.result;
    const topology=matching.filter(row=>row.request.type.endsWith('/brain_topology')&&Array.isArray(row.result?.rules)).at(-1)?.result;
    assert(workspace&&topology,'actual scoped workspace and topology responses present');assert.equal(workspace.sensors.truncated,false);
    const ids=new Set([...workspace.members.map(row=>row.entity),...workspace.sensors.items.map(row=>row.entity),
     ...(workspace.device_scope?.devices??[]).flatMap(row=>row.entities),...(workspace.device_scope?.players??[]),...topology.rules.map(row=>row.entity)]);
    assert(ids.size>40&&ids.size<100,JSON.stringify([...ids]));
    const rule=topology.rules.find(row=>row.entity===scope.rule);assert(rule,'actual loaded fixture automation is scoped');
    assert(rule.sources.some(row=>row.entity===scope.trigger));assert(rule.targets.includes(scope.target));
    return ids;
   }
   async function allPages(surface,expected,label){
    const map=stage(surface);assert.equal(await map.getAttribute('data-brain-coverage-map'),null);
    await toggle(surface).press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');
    assert.match(await surface.locator('[data-brain-coverage-status]').textContent(),new RegExp('^'+expected.size+' geladene bestätigte Entitäten'));
    const keys=await map.locator('[data-brain-coverage-group]').evaluateAll(nodes=>nodes.map(el=>el.dataset.brainCoverageGroup));
    assert.deepEqual(sort(keys),sort(new Set([...expected].map(group))));
    const seen=[];let pages=0,relations=0,maxEdges=0;
    for(const key of keys){
     const groupMarker=map.locator('[data-brain-coverage-group="'+key+'"]');assert(!await groupMarker.evaluate(el=>el.hidden));
     assert.equal(await groupMarker.locator('strong').textContent(),[...expected].filter(id=>group(id)===key).length+' Entitäten');
     await groupMarker.press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'page');
     while(true){
      const primary=await map.locator('[data-brain-coverage-role="primary"]').evaluateAll(els=>els.map(el=>el.dataset.brainKey));
      assert(primary.every(id=>expected.has(id)&&group(id)===key));seen.push(...primary);pages++;
      while(true){
       const rows=await map.locator('[data-brain-key]').evaluateAll(els=>els.map(el=>({id:el.dataset.brainKey,hidden:el.hidden})));assert(rows.length<=40&&rows.every(row=>expected.has(row.id)));
       assert.equal(new Set(rows.map(row=>row.id)).size,rows.length);
       const geometry=await assertDenseRelationGeometry(surface,map);
       maxEdges=Math.max(maxEdges,geometry.known);relations++;
       const rel=surface.locator('[data-pager="coverage-relations"]').getByRole('button',{name:'Weitere Verbindungen',exact:true});if(!await rel.count()||!await rel.isEnabled())break;await rel.press('Enter');
      }
      const next=surface.locator('[data-pager="coverage-entities"]').getByRole('button',{name:'Weitere Kartenpunkte',exact:true});if(!await next.count()||!await next.isEnabled())break;await next.press('Enter');
     }
     await surface.locator('[data-brain-coverage-back]').press('Enter');
    }
    assert.deepEqual(sort(seen),sort(expected));assert.equal(new Set(seen).size,expected.size);
    assert(maxEdges>=2,'real configured trigger and target topology relationships represented');
    console.log(data.version,packaged?'App':'Native',width,label,expected.size,'exact actual scope IDs across',pages,'entity and',relations,'relation pages; max actual configured edges',maxEdges);
   }
   await toggle(brain).waitFor();let expected=expectedFromActual();assert.deepEqual(scope.ids.filter(id=>!expected.has(id)),[],'missing fixture IDs from actual admitted workspace; actual size='+expected.size+'; extra='+JSON.stringify([...expected].filter(id=>!scope.ids.includes(id))));
   if(inventoryHomonyms){
    const pair=scope.homonyms;assert.equal(pair?.length,2);assert.equal(new Set(pair.map(row=>row.entity)).size,2);assert.equal(new Set(pair.map(row=>row.registry_id)).size,2);
    assert(pair.every(row=>expected.has(row.entity)&&row.name==='Fixture Dense Identical Outlet'&&row.state==='off'));
    const initial=await fixture('audit');assert.deepEqual(initial.homonyms,pair);assert.equal(initial.service_calls,0);
    const beforeGroup=await quiet();await toggle(brain).press('Enter');assert.equal(await stage(brain).getAttribute('data-brain-coverage-map'),'groups');
    const inventory=brain.locator('[data-brain-complete-inventory]');await inventory.waitFor();
    assert.equal(await inventory.getByRole('button',{name:'Fixture Dense Identical Outlet: Entitätsdetails öffnen',exact:true}).count(),0);
    const uniq=inventory.locator('[data-brain-inventory-entity="'+scope.trigger+'"]');await uniq.waitFor();assert.equal(await uniq.locator('.brain-inventory-identity').count(),0);
    const prior=await rootPanel.evaluate((panel,{actor,anchor,ids,packaged})=>{
     const w=panel.ownerDocument.defaultView,parent=packaged?w.parent:w,root=parent.document.querySelector('home-assistant');
     assertHost();function assertHost(){if(panel.ha.user.id!==actor||root.hass.user.id!==actor||panel.brainResume?.anchor!==anchor||!panel.ha.connection.connected||!root.hass.connection.connected||
       ids.some(id=>panel.ha.states[id]?.entity_id!==id||panel.ha.states[id].state!=='off'||panel.ha.states[id].attributes?.friendly_name!=='Fixture Dense Identical Outlet'||packaged&&!panel.appOwnedEntityHost(w,actor,id)))throw Error('wrong genuine App/native actor, state or stock host');}
     w.inventoryHomonymProbe={panel,doc:panel.ownerDocument,conn:panel.ha.connection,root,hostConn:root.hass.connection,actor,anchor:panel.brainResume.anchor,seq:panel.seq,events:[],url:w.location.href,hostURL:parent.location.href};
     parent.addEventListener('hass-more-info',event=>{if(!packaged||event.composedPath().includes(w.frameElement))w.inventoryHomonymProbe.events.push(event.detail.entityId);},true);
     return parent.location.href;
    },{actor,anchor:scope.anchor,ids:pair.map(row=>row.entity),packaged});
    await exactReads(beforeGroup,'confirmed inventory toggle/identity, no new read');
    const modal=page.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]'),closeModal=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();
    for(const entry of pair){
     const row=inventory.locator('[data-brain-inventory-entity="'+entry.entity+'"]'),label=row.locator('.brain-inventory-identity'),opener=row.getByRole('button',{name:entry.name+' ('+entry.entity+'): Entitätsdetails öffnen',exact:true});
     await label.waitFor();assert.equal(await label.textContent(),entry.entity);assert.equal(await row.locator('.brain-inventory-value').textContent(),'Aus');
     assert(await row.evaluate(el=>{const a=el.querySelector('.brain-inventory-identity').getBoundingClientRect(),b=el.getBoundingClientRect();return a.left>=b.left-.5&&a.right<=b.right+.5&&el.scrollWidth<=el.clientWidth+2&&el.querySelector('button').getBoundingClientRect().height>=44;}));
     await opener.focus();const n=await quiet();await opener.press('Enter');
     await dialog.waitFor({state:'attached'});await closeModal.waitFor({state:'visible'});assert.equal(await modal.evaluate(node=>node._entityId??node.entityId),entry.entity);
     assert.equal(await rootPanel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true}).count(),0);
     await closeModal.click();await dialog.waitFor({state:'detached'});await page.waitForURL(prior,{timeout:5000});
     await opener.evaluate(el=>new Promise((resolve,reject)=>{const end=Date.now()+2500;const poll=()=>el.getRootNode().activeElement===el?resolve():Date.now()>end?reject(Error('stock original focus not restored')):setTimeout(poll,20);poll();}));
     const delta=requests.slice(n);assert.equal(delta.length,packaged?1:0,JSON.stringify(delta));if(packaged){assert.equal(delta[0].type,'pilotsuite_single_action/workspace');assert.equal(delta[0].anchor,scope.anchor);}
     assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);assert.equal(popupCount,0);
    }
    const identity=await rootPanel.evaluate((panel,packaged)=>{const w=panel.ownerDocument.defaultView,q=w.inventoryHomonymProbe,parent=packaged?w.parent:w;return {panel:q.panel===panel,doc:q.doc===panel.ownerDocument,connection:q.conn===panel.ha.connection&&q.conn.connected===true,actor:q.actor===panel.ha.user.id&&q.actor===q.root.hass.user.id,host:q.hostConn===q.root.hass.connection&&q.root===parent.document.querySelector('home-assistant'),scope:q.anchor===panel.brainResume?.anchor&&q.seq===panel.seq,url:q.url===w.location.href&&q.hostURL===parent.location.href,events:q.events};},packaged);
    assert.deepEqual(identity,{panel:true,doc:true,connection:true,actor:true,host:true,scope:true,url:true,events:pair.map(row=>row.entity)});
    const final=await fixture('audit');assert.deepEqual(final.homonyms,pair);assert.equal(final.service_calls,0);
    if(packaged)for(const name of ['zone-v27.js','brain-v7.js'])assert.equal(served[name],createHash('sha256').update(fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/app-panel',name))).digest('hex'));
    console.log('PASS genuine homonymous confirmed inventory',data.version,packaged?'App':'Native',width,'two distinct real same-name/same-state registered outlets, visible exact IDs and distinct accessible original actions, exact actual stock modal and return focus, same actor/socket/doc/URLs, ordinary deliberate scope read only, zero services');
    await context.close();continue;
   }
   let n=await quiet();await allPages(brain,expected,'Full');await exactReads(n,'Full group/page');assert.deepEqual(writes,[]);
   // Exact existing Original from a confirmed group (actual stock modal), no action.
   await stage(brain).locator('[data-brain-coverage-group="lights"]').press('Enter');
   const opener=stage(brain).locator('[data-brain-key="'+scope.original+'"]');await opener.waitFor({state:'attached'});
   const prior=await rootPanel.evaluate((panel,{actor,id,packaged})=>{
    const w=panel.ownerDocument.defaultView,parent=packaged?w.parent:w,root=parent.document.querySelector('home-assistant');
    if(packaged&&!panel.appOwnedEntityHost(w,actor,id))throw Error('actual App owning stock host not recognized');
    w.denseProbe={panel,doc:panel.ownerDocument,conn:panel.ha.connection,root,hostConn:root.hass.connection,actor,events:[]};
    parent.addEventListener('hass-more-info',event=>{if(!packaged||event.composedPath().includes(w.frameElement))w.denseProbe.events.push(event.detail.entityId);},true);
    return parent.location.href;
   },{actor,id:scope.original,packaged});
   n=await quiet();await opener.press('Enter');const modal=page.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]'),closeModal=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();
   await dialog.waitFor({state:'attached'});await closeModal.waitFor({state:'visible'});assert.equal(await modal.evaluate(node=>node._entityId??node.entityId),scope.original);
   await closeModal.click();await dialog.waitFor({state:'detached'});await page.waitForURL(prior,{timeout:5000});
   await opener.evaluate(el=>new Promise((resolve,reject)=>{const end=Date.now()+2500;const poll=()=>el.getRootNode().activeElement===el?resolve():Date.now()>end?reject(Error('stock original focus not restored')):setTimeout(poll,20);poll();}));
   const identity=await rootPanel.evaluate(panel=>{const w=panel.ownerDocument.defaultView,q=w.denseProbe,root=q.root;return {panel:q.panel===panel,doc:q.doc===panel.ownerDocument,connection:q.conn===panel.ha.connection&&q.conn.connected===true,actor:q.actor===panel.ha.user.id&&q.actor===root.hass.user.id,host:q.hostConn===root.hass.connection,events:q.events};});
   assert.deepEqual(identity,{panel:true,doc:true,connection:true,actor:true,host:true,events:[scope.original]});
   const delta=requests.slice(n);assert.equal(delta.length,packaged?1:0,JSON.stringify(delta));if(packaged){assert.equal(delta[0].type,'pilotsuite_single_action/workspace');assert.equal(delta[0].anchor,scope.anchor);}
   assert.equal(context.pages().length,1);assert.equal(popupCount,0);assert.deepEqual(writes,[]);
   console.log(data.version,packaged?'App':'Native',width,'exact stock Original',scope.original,'returned exact keyboard focus and actual session/URL, deliberate reads',delta.length);
   // Real Entity Registry update in isolated Core, no mocked browser authority.
   const oldBrain=await brain.elementHandle();const oldPage=await brain.locator('[data-brain-coverage-back]').elementHandle();
   n=await quiet();const revoked=await fixture('registry_revoke');assert.equal(revoked.admitted,false);assert.equal(revoked.same_device,false);assert.equal(revoked.service_calls,0);
   await brain.getByRole('heading',{name:'Zonenzuordnung nicht mehr bestätigt'}).waitFor({timeout:20000});
   assert.equal(await oldBrain.evaluate(el=>el.isConnected),true,'same mounted Brain withdraws actual registry revocation');
   assert.equal(await brain.locator('[data-brain-complete-inventory],.brain-region,[data-brain-key]').count(),0);assert.equal(await oldPage.evaluate(el=>el.isConnected),false);
   const retry=rootPanel.getByRole('button',{name:'Zone im Brain neu lesen',exact:true});await retry.waitFor();await oldPage.evaluate(el=>el.click());await exactReads(n,'Full actual revoke and stale page (baseline before event)');
   let r=results.length;await retry.click();await brain.getByRole('heading',{name:'Zonenkarte: native presence 2'}).waitFor();await toggle(brain).waitFor();expected=expectedFromActual(r);assert(!expected.has(scope.revoke));
   const restored=await fixture('restore');assert.equal(restored.admitted,true);assert.equal(restored.same_device,true);await retry.waitFor();r=results.length;await retry.click();await toggle(brain).waitFor();expected=expectedFromActual(r);assert.deepEqual(scope.ids.filter(id=>!expected.has(id)),[],'missing fixture IDs from actual admitted workspace; actual size='+expected.size+'; extra='+JSON.stringify([...expected].filter(id=>!scope.ids.includes(id))));
   console.log(data.version,packaged?'App':'Native',width,'actual registry revoke cleared same mounted Brain and stale page; explicit re-read removed member; actual restore+explicit re-read recovered');
   // Existing Habitus-Zone menu and Mini-Brain (no new test transport).
   if(packaged){const branch=view.locator('.ps-sidebar-zones');if(!await branch.isVisible())await view.getByRole('button',{name:'Menü öffnen',exact:true}).click();await branch.waitFor();if(!await branch.evaluate(el=>el.open))await branch.locator(':scope > summary').click();await branch.getByRole('link',{name:'Zonenübersicht',exact:true}).click();}
   else await rootPanel.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'Habitus-Zonen',exact:true}).click();
   const overview=rootPanel.locator('[data-ps-zone-overview]');await rootPanel.locator('[data-ps-zone-overview], [data-ps-mini-brain]').first().waitFor();
   r=results.length;if(await overview.count())await overview.getByRole('button',{name:/^native presence 2(?:\s|$)/}).click();
   const mini=rootPanel.locator('[data-ps-mini-brain]');await mini.waitFor();if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
   await mini.getByRole('heading',{name:'Zonenkarte: native presence 2'}).waitFor();await toggle(mini).waitFor();
   expected=expectedFromActual(r);assert.deepEqual(scope.ids.filter(id=>!expected.has(id)),[],'missing fixture IDs from actual admitted workspace; actual size='+expected.size+'; extra='+JSON.stringify([...expected].filter(id=>!scope.ids.includes(id))));n=await quiet();await allPages(mini,expected,'Mini');await exactReads(n,'Mini group/page');
   // The existing Mini disclosure remains mounted while its exact selected
   // renderer is withdrawn. No automatic re-read or old page resurrection.
   await stage(mini).locator('[data-brain-coverage-group="sensors"]').press('Enter');
   const priorMini=await mini.elementHandle(),oldMiniPage=await mini.locator('[data-brain-coverage-back]').elementHandle();
   const miniRevoke=await fixture('registry_revoke');assert.equal(miniRevoke.admitted,false);assert.equal(miniRevoke.same_device,false);assert.equal(miniRevoke.service_calls,0);
   await mini.getByText('Zonenzuordnung nicht mehr aktuell. Bitte erneut lesen.',{exact:true}).waitFor({timeout:20000});
   assert.equal(await priorMini.evaluate(el=>el.isConnected&&el.open),true);assert.equal(await mini.locator('.brain-region,[data-brain-complete-inventory]').count(),0);
   assert.equal(await oldMiniPage.evaluate(el=>el.isConnected),false);await oldMiniPage.evaluate(el=>el.click());await exactReads(n,'Mini stale page after actual revoke');
   const miniRetry=mini.getByRole('button',{name:'Zonenstruktur neu lesen',exact:true});r=results.length;await miniRetry.click();await toggle(mini).waitFor();expected=expectedFromActual(r);assert(!expected.has(scope.revoke));
   const miniRestore=await fixture('restore');assert.equal(miniRestore.admitted,true);assert.equal(miniRestore.same_device,true);await miniRetry.waitFor();r=results.length;await miniRetry.click();await toggle(mini).waitFor();expected=expectedFromActual(r);assert.deepEqual(scope.ids.filter(id=>!expected.has(id)),[]);
   console.log(data.version,packaged?'App':'Native',width,'actual registry revoke kept existing Mini disclosure mounted, removed old graph/page, no auto read, explicit fresh reread and restore');
   const audit=await fixture('audit');assert.equal(audit.service_calls,0);assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);assert.equal(popupCount,0);
   console.log('PASS genuine dense Brain',data.version,packaged?'App':'Native',width,'Full+Mini actual scope and registry revoke/recovery; no per-page extra scoped/Recorder read or device/service command');
   await context.close();
  }
 }finally{await browser?.close();for(const f of [core,app].filter(Boolean)){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
