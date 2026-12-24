'use strict';
// Genuine isolated HA frontend and App host. Only Supervisor metadata/ingress
// transport is simulated, as in the existing original-card host fixture.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-offmap-stock-host-'));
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
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host','--native-offmap-original'],PREFIX);
 const app=mode==='native'?null:start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app?.ready??Promise.resolve(null)]),origin='http://127.0.0.1:'+data.port,
   appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname,scope=data.offmap;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&/^[a-f0-9]{32}$/.test(scope.device_id));
  const fixture=async value=>{const reply=core.wait(row=>row.native_offmap_original===value,10000);core.child.stdin.write(JSON.stringify({operation:'native_offmap_original',value})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const packaged of [false,true].filter(appSurface=>mode==='both'||mode===(appSurface?'app':'native')))for(const width of widths){
   const context=await browser.newContext({viewport:{width,height:900},locale:'en-US'}),page=await context.newPage();page.setDefaultTimeout(25000);
   const requests=[],results=[],writes=[],mock=[];let popupCount=0;
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const server=socket.connectToServer(),scoped=new Map();
    socket.onMessage(raw=>{
     const r=typeof raw==='string'?JSON.parse(raw):null;let result;
     if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
     else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
     else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
     else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
     if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
     if(r?.type==='pilotsuite_single_action/workspace'&&r.anchor===scope.anchor){
      const request={type:r.type,anchor:r.anchor,device:r.include_device_scope===true,rule:r.include_rule_parameters===true};requests.push(request);scoped.set(r.id,request);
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
      results.push({request:scoped.get(r.id),success:r.success,error:r.error?.code??null});scoped.delete(r.id);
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
   await brain.getByRole('button',{name:'Geräte im Brain auswählen'}).click();
   const device=brain.locator('[data-brain-search-device="'+scope.device_id+'"]');await device.locator('summary').click();
   await device.getByRole('button',{name:'Gerät im Brain öffnen'}).click();
   await brain.getByRole('heading',{name:'Gerätekarte: Fixture Off-map Device'}).waitFor();
   const index=brain.locator('[data-brain-device-inventory]');await index.getByText('Geräteentitäten im bestätigten Umfang · 45').waitFor();
   for(let i=0;i<2;i++)await index.getByRole('button',{name:'Weitere Geräteentitäten'}).click();
   await index.getByText('33–45 von 45').waitFor();
   const originals=[scope.sensor,scope.switch].map(entity=>index.locator('[data-brain-device-entity="'+entity+'"]').getByRole('button',{name:/^Originalentität öffnen:/}));
   for(const button of originals)await button.waitFor({state:'visible'});
   const prior=await rootPanel.evaluate((panel,{actor,sensor,packaged})=>{
    const view=panel.ownerDocument.defaultView,parent=packaged?view.parent:view;
    if(packaged&&!panel.appOwnedEntityHost(view,actor,sensor))throw Error('genuine owning stock host not recognized');
    view.offmapDocument=panel.ownerDocument;view.offmapPanel=panel;view.offmapConnection=panel.ha.connection;view.offmapEvents=0;
    parent.addEventListener('hass-more-info',event=>{if(!packaged||event.composedPath().includes(view.frameElement))view.offmapEvents++;},true);
    return {href:parent.location.href,path:parent.location.pathname};
   },{actor,sensor:scope.sensor,packaged});
   const modal=page.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]'),closeModal=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();
   for(const [i,entity] of [scope.sensor,scope.switch].entries()){
    const before=requests.length,beforeResults=results.length,opener=originals[i];await opener.focus();await opener.click();
    await dialog.waitFor({state:'attached'});await closeModal.waitFor({state:'visible'});assert.equal(await modal.evaluate(node=>node._entityId??node.entityId),entity);
    assert.equal(requests.length,before+1);assert.deepEqual(requests.at(-1),{type:'pilotsuite_single_action/workspace',anchor:scope.anchor,device:true,rule:false});
    assert.equal(results.length,beforeResults+1);assert.equal(results.at(-1).success,true);
    assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id),actor);assert.equal(new URL(page.url()).pathname,prior.path);
    assert.equal(await rootPanel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true}).count(),0);
    const during=await rootPanel.evaluate(panel=>{const w=panel.ownerDocument.defaultView;return {sameDocument:w.offmapDocument===panel.ownerDocument,samePanel:w.offmapPanel===panel,sameConnection:w.offmapConnection===panel.ha.connection,connected:panel.ha.connection.connected===true,events:w.offmapEvents};});
    assert.deepEqual(during,{sameDocument:true,samePanel:true,sameConnection:true,connected:true,events:i+1});
    await closeModal.click();await dialog.waitFor({state:'detached'});await page.waitForURL(prior.href,{timeout:5000});
    await opener.evaluate(el=>new Promise((resolve,reject)=>{const end=Date.now()+2000;const poll=()=>el.getRootNode().activeElement===el?resolve():Date.now()>end?reject(Error('stock original focus not restored')):setTimeout(poll,20);poll();}));
    assert.equal(context.pages().length,1);assert.equal(popupCount,0);assert.deepEqual(writes,[]);
   }
   // Actual Core registry change during the one deliberate fresh Workspace read,
   // after the initial scope but before its existing second authorization pass.
   const arm=await fixture('arm');assert.equal(arm.armed,true);assert.equal(arm.service_calls,0);
   const before=requests.length,beforeResults=results.length;await originals[0].click();
   const deadline=Date.now()+15000;while(results.length<beforeResults+1&&Date.now()<deadline)await page.waitForTimeout(50);
   const audit=await fixture('audit');assert.equal(audit.changed,true);assert.equal(audit.armed,false);assert.equal(audit.same_device,false);assert.equal(audit.service_calls,0);
   assert.equal(requests.length,before+1);assert.equal(results.length,beforeResults+1,JSON.stringify({requests:requests.slice(before),results:results.slice(beforeResults),audit}));assert.equal(results.at(-1).error,'changed');
   assert.equal(await dialog.count(),0);assert.equal(await rootPanel.evaluate(panel=>panel.ownerDocument.defaultView.offmapEvents),2);
   assert.equal(await rootPanel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true}).count(),0);
   assert.equal(context.pages().length,1);assert.equal(popupCount,0);assert.deepEqual(writes,[]);
   const restored=await fixture('restore');assert.equal(restored.same_device,true);assert.equal(restored.service_calls,0);
   console.log(`${data.version} ${packaged?'App':'Native'} ${width}: genuine stock HA modal exact off-map sensor and switch, one scoped Workspace per click, same actor/document/socket and native close URL/focus; real mid-read device reassignment denied (changed), no fallback/command/popup`);
   await context.close();
  }
 }finally{await browser?.close();for(const f of [core,app].filter(Boolean)){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
