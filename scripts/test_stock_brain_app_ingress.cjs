// An explicit current owner mode. Legacy/default invocations below retain
// their exact historical assertions and fail rather than treating a denied
// ownerless Ingress as substantive coverage. CI must opt into current mode
// only alongside the documented comparator/missing-contract assessment.
if(process.argv.includes('--current-direct')){
 const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
 assert.deepEqual(process.argv.slice(2),['--current-direct']);
 const root=path.resolve(__dirname,'..'),meta=JSON.parse(fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/app_asset_identity.json'),'utf8'));
 assert.equal(meta.schema,'pilotsuite-app-web-assets-v1');
 assert.equal(meta.app_panel_generation?.version,'0.1.0-alpha.145');
 const generation=meta.app_panel_generation?.generation;
 assert(/^[a-f0-9]{64}$/.test(generation??'')&&!/^0+$/.test(generation));
 assert(process.env.HA_PROTOCOL_PYTHON,'current test requires the already provisioned pinned HA Core environment');
 assert(process.env.PYTHON,'current test requires the App Python environment');
 if(process.env.PILOTSUITE_QA_WEB_GENERATION)assert.equal(process.env.PILOTSUITE_QA_WEB_GENERATION,generation);
 const modes=[['320', '--brain-partial'], ['1280', '--brain-partial'], ['320', '--brain-complete'], ['1280', '--brain-complete']];
 let failed=0;
 for(const [width,mode] of modes){
  const child=spawnSync(process.execPath,[path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'--main-app',mode],{
   cwd:root,env:{...process.env,PROBE_WIDTH:width,PILOTSUITE_QA_WEB_GENERATION:generation},stdio:'inherit'});
  if(child.error||child.signal||child.status!==0)failed++;
 }
 console.log('Current genuine direct Brain, complete and partial both widths; historical stock module comparator remains separate: '+(modes.length-failed)+'/'+modes.length);
 if(failed)process.exitCode=1;
}else{
// Actual App server over a synthetic Supervisor proxy and stock read-only HA mocks.
const assert=require('node:assert/strict');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process');
const readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync('/tmp/ps-stock-brain-app-fixture-');
const proc=spawn(process.env.PYTHON||'python',['scripts/stock_entry_browser_fixture.py',tmp,'empty'],
 {cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
(async()=>{
 let browser,timer;
 try{
  const lines=readline.createInterface({input:proc.stdout});
  const data=await new Promise((ok,fail)=>{
   timer=setTimeout(()=>fail(Error('Disposable fixture timeout')),15000);
   proc.once('exit',code=>fail(Error('Disposable fixture exited '+code)));
   lines.on('line',line=>{if(line.startsWith('{"workspace"')){clearTimeout(timer);ok(JSON.parse(line));}});
  });
  const app=new URL(data.workspace),zone='binary_sensor.office_anchor',light='light.fixture';
  const reg={
   'config/label_registry/list':[{label_id:'habitus_zone'},{label_id:'office'}],
   'config/entity_registry/list':[{entity_id:zone,labels:['habitus_zone','office'],area_id:'office'},
    {entity_id:light,labels:['office'],area_id:'office'}],
   'config/area_registry/list':[{area_id:'office',name:'Laborbüro',labels:['office']}],
  };
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const width of [1280,320]){
   const context=await browser.newContext({hasTouch:true,viewport:{width,height:900}});
   const calls=[],modules=[],csp=[],subscriptions=new Map(),unsubscribed=[];
   let sendEvent;
   let auth=0,sockets=0;
   await context.route(app.origin+'/auth/authorize?**',route=>{
    auth++;
    const req=new URL(route.request().url()),callback=new URL(req.searchParams.get('redirect_uri'));
    callback.searchParams.set('state',req.searchParams.get('state'));callback.searchParams.set('code','isolated-fixture-code');
    return route.fulfill({contentType:'text/html',body:`<meta http-equiv="refresh" content="0;url=${callback.href.replaceAll('&','&amp;')}">`});
   });
   await context.route(app.origin+'/auth/token',route=>route.fulfill({json:{access_token:'isolated-fixture-access',expires_in:60}}));
   await context.routeWebSocket(app.origin.replace('http','ws')+'/api/websocket',socket=>{
    sendEvent=(type,data)=>{
     const entry=[...subscriptions].find(([,name])=>name===type);
     assert.ok(entry,'active subscription '+type);
     socket.send(JSON.stringify({type:'event',id:entry[0],event:{data}}));
    };
    sockets++;socket.send(JSON.stringify({type:'auth_required'}));
    socket.onMessage(msg=>{
     const row=JSON.parse(msg);calls.push(row.type);
     if(row.type==='auth'){socket.send(JSON.stringify({type:'auth_ok'}));return;}
     const send=(result,error)=>socket.send(JSON.stringify({id:row.id,type:'result',success:!error,result,error}));
     if(row.type==='auth/current_user')send({id:'fixture-actor',is_admin:true});
     else if(row.type==='subscribe_events'){subscriptions.set(row.id,row.event_type);send(null);}
     else if(row.type==='unsubscribe_events'){
      unsubscribed.push(subscriptions.get(row.subscription));
      assert.ok(subscriptions.delete(row.subscription));send(null);
     }
     else if(row.type==='get_config')send({time_zone:'Europe/Berlin'});
     else if(row.type==='get_states')send([
      {entity_id:zone,state:'on',attributes:{device_class:'occupancy',friendly_name:'Laborbüro'}},
      {entity_id:light,state:'off',attributes:{friendly_name:'Testlicht'}}]);
     else if(Object.hasOwn(reg,row.type))send(reg[row.type]);
     else send(undefined,{code:'unknown_command',message:'not installed in fixture'});
    });
   });
   async function expectSubscriptions(want){
    for(let i=0;i<30&&subscriptions.size!==want.length;i++)await new Promise(ok=>setTimeout(ok,20));
    assert.deepEqual([...subscriptions.values()].sort(),want.sort());
   }
   const page=await context.newPage();page.setDefaultTimeout(10000);
   await context.addInitScript(()=>{window.psStockCsp=[];document.addEventListener('securitypolicyviolation',e=>{
    window.psStockCsp.push({blocked:e.blockedURI,directive:e.effectiveDirective});
   });});
   context.on('request',req=>{
    const route=new URL(req.url()).pathname;
    if(/stock-brain|stock-habitus|app-panel/.test(route))modules.push(route);
   });
   await page.goto(app.href);
   const frame=page;
   const close=frame.locator('#app-release-notice[open] #app-release-close');
   const connect=frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});
   await connect.waitFor();if(await close.count())await close.click();
   await connect.click();
   try{await frame.getByRole('button',{name:'Bestand aus Home Assistant lesen',exact:true}).waitFor();}catch(error){console.log('stock mount',page.url(),auth,sockets,calls,(await page.locator('body').innerText()).slice(0,800));throw error;}
   await frame.locator('#ps-view-title').evaluate(el=>{el.ownerDocument.stockBrainMarker='same';});
   const menu=frame.locator('.ps-menu-toggle');
   const launch=frame.locator('a[href="#ps-native-brain"]');
   if(!await launch.isVisible()&&await menu.isVisible())await menu.click();
   await launch.click();
   const section=frame.locator('.stock-brain');
   const read=section.getByRole('button',{name:'Habitus-Zonen aus Home Assistant lesen',exact:true});
   await read.waitFor();
   assert.equal(calls.filter(type=>type.startsWith('config/')).length,0);
   assert.deepEqual(calls.filter(type=>type.startsWith('pilotsuite_single_action/')),
    ['pilotsuite_single_action/workspace_diagnostics','pilotsuite_single_action/workspace']);
   await read.click();
   const text=section.getByRole('list',{name:'Vollständige Liste'});
   await text.getByRole('button',{name:/Laborbüro/}).waitFor();
   assert.deepEqual(calls.filter(type=>type.startsWith('config/')).sort(),Object.keys(reg).sort());
   const stage=section.locator('.brain-figure');
   assert.equal(await stage.evaluate(el=>getComputedStyle(el).position),'relative');
   const mapSize=await stage.evaluate(el=>{const r=el.getBoundingClientRect();return {w:r.width,h:r.height,left:r.left,right:r.right};});
   assert(mapSize.w>=(width===1280?900:230)&&mapSize.h>=(width===1280?500:390),JSON.stringify(mapSize));
   assert(mapSize.left>=0&&mapSize.right<=width);
   const overviewEntry=text.getByRole('button',{name:/Laborbüro/});
   const geometry=()=>stage.locator('.brain-cortex').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('d')));
   await section.getByRole('button',{name:'Heranzoomen',exact:true}).click();
   const mapBefore=await geometry();
   const beforeEnter=calls.length;
   await overviewEntry.press('Enter');
   await text.getByRole('button',{name:/Testlicht/}).waitFor();
   assert.equal(await stage.evaluate(el=>document.activeElement===el),true);
   assert.deepEqual(calls.slice(beforeEnter).sort(),Object.keys(reg).sort());
   const backToOverview=section.getByRole('button',{name:'Zur Übersicht',exact:true});
   const beforeReturn=calls.length;
   await backToOverview.press('Enter');
   await overviewEntry.waitFor();
   assert.equal(await overviewEntry.evaluate(el=>document.activeElement===el),true);
   assert.deepEqual(await geometry(),mapBefore,'return restores the overview camera');
   assert.deepEqual(calls.slice(beforeReturn).sort(),Object.keys(reg).sort());
   const pin=stage.locator('button[data-brain-key="binary_sensor.office_anchor"]');
   await pin.press('Enter');
   await text.getByRole('button',{name:/Testlicht/}).waitFor();
   await backToOverview.press('Enter');
   await pin.waitFor();
   assert.equal(await pin.evaluate(el=>document.activeElement===el),true);
   await pin.press('Enter');
   await text.getByRole('button',{name:/Testlicht/}).waitFor();
   assert.equal(await section.getByText('Symbolische Karte aus direkten Labels. Keine Regelspur, kein Grundriss, keine Steuerung.').count(),1);
   csp.push(...await stage.evaluate(el=>el.ownerDocument.defaultView.psStockCsp));
   assert.ok(!csp.some(event=>event.directive==='style-src-elem'&&event.blocked==='inline'),JSON.stringify(csp));
   const registries=['area_registry_updated','device_registry_updated','entity_registry_updated','label_registry_updated'];
   assert.deepEqual([...subscriptions.values()],['state_changed']);
   const activity=section.getByRole('region',{name:'Momentane Zonenaktivität'});
   await activity.getByRole('button',{name:'Zonenaktivität für 30 Sekunden beobachten'}).click();
   await activity.getByText('Testlicht · Aus',{exact:true}).waitFor();
   assert.deepEqual([...subscriptions.values()].sort(),[...registries,'state_changed'].sort());
   const sent=calls.length;
   sendEvent('state_changed',{entity_id:'light.unrelated',new_state:{entity_id:'light.unrelated',state:'on',attributes:{}}});
   sendEvent('state_changed',{entity_id:light,new_state:{entity_id:light,state:'on',attributes:{brightness:128,friendly_name:'Testlicht'}}});
   await activity.getByText('Testlicht · Ein · 50 % · gerade geändert',{exact:true}).waitFor();
   assert.equal(calls.length,sent);assert.equal(await activity.getByText(/unrelated/).count(),0);
   sendEvent('label_registry_updated',{irrelevant:true});
   await activity.getByText(/Zuordnungen wurden geändert/).waitFor();
   assert.equal(await activity.getByRole('listitem').count(),0);
   await expectSubscriptions(['state_changed']);
   await activity.getByRole('button',{name:'Zonenaktivität für 30 Sekunden beobachten'}).click();
   await activity.getByText('Testlicht · Ein · 50 %',{exact:true}).waitFor();
   await page.goBack();
   await frame.getByRole('button',{name:'Bestand aus Home Assistant lesen',exact:true}).waitFor();
   assert.equal(await frame.locator('#ps-view-title').evaluate(el=>el.ownerDocument.stockBrainMarker),'same');
   await expectSubscriptions(['state_changed']);
   assert.deepEqual(unsubscribed.sort(),[...registries,...registries].sort());
   assert.equal(calls.filter(type=>type==='get_states').length,1);
   assert.equal(await connect.count(),0);assert.equal(auth,1);assert.equal(sockets,1);
   assert.ok(modules.some(url=>url.endsWith('assets/stock-brain.js')));
   assert.ok(modules.some(url=>url.endsWith('assets/app-panel/brain-scene-v5.js')));
   assert.ok(!calls.some(type=>/call_service|preview|confirm/.test(type)));
   if(!await frame.locator('.ps-sidebar-settings').isVisible()&&await menu.isVisible())await menu.click();
   const settingsSection=frame.locator('details.ps-sidebar-settings');
   if(!await settingsSection.evaluate(el=>el.open))await settingsSection.locator('summary').click();
   await settingsSection.getByRole('link',{name:'PilotSuite & Verbindung',exact:true}).click();
   const connection=frame.locator('#ps-connection-settings');
   await connection.getByRole('heading',{name:'Verbindung und Freigaben',exact:true}).waitFor();
   const summary=connection.locator('summary',{hasText:'Zwei PilotSuite-Einträge?'});
   const guide=summary.locator('..');
   const beforeGuide=calls.length;
   await summary.press('Enter');
   await guide.getByText('Die PilotSuite-App ist der gemeinsame Bedienweg. Die zusätzliche Integration liefert derzeit noch technische Funktionen im Hintergrund. Bis der vollständige Wechsel geprüft ist, bleibt der vorhandene Eintrag unverändert.',{exact:true}).waitFor();
   await guide.getByText('Bis dahin lass deine Seitenleiste unverändert. PilotSuite blendet nichts aus und deinstalliert nichts.',{exact:true}).waitFor();
   assert.equal(await guide.getByText(/über den du diese App geöffnet hast|Blende den älteren Einstieg/).count(),0);
   assert.equal(await guide.locator('a').count(),0);
   assert.equal(calls.length,beforeGuide,'opening local guidance needs no HA request');
   assert.equal(await connection.getByRole('button',{name:/Ausblenden|Deinstallieren/}).count(),0);
   await context.close();
   console.log(`PASS stock Brain in actual App Ingress ${width}: scoped explicit reads, static CSP-safe CSS, same session Back`);
  }
 }finally{clearTimeout(timer);await browser?.close();proc.kill();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});

}
