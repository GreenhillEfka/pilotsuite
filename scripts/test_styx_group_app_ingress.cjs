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
 const modes=[['320', '--direct-styx-menu'], ['1280', '--direct-styx-menu']];
 let failed=0;
 for(const [width,mode] of modes){
  const child=spawnSync(process.execPath,[path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'--main-app',mode],{
   cwd:root,env:{...process.env,PROBE_WIDTH:width,PILOTSUITE_QA_WEB_GENERATION:generation},stdio:'inherit'});
  if(child.error||child.signal||child.status!==0)failed++;
 }
 console.log('Current genuine direct Styx LOCAL only, both widths; Chat and old delayed text reply remain separate HOLD: '+(modes.length-failed)+'/'+modes.length);
 if(failed)process.exitCode=1;
}else{
// Actual App Ingress, mocked stock and legacy Home Assistant sockets. No model sends.
const assert=require('node:assert/strict');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process');
const readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync('/tmp/ps-styx-menu-app-');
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
  const app=new URL(data.workspace),zone='binary_sensor.office_anchor';
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const pendingReply=process.env.PILOTSUITE_EXPECT_STYX_LATE_REPLY==='1';
  for(const width of [1280,320])for(const mode of ['stock','legacy']){
   const context=await browser.newContext({hasTouch:width<800,viewport:{width,height:900}});
   const calls=[],writes=[];let auth=0,sockets=0;
   context.on('request',req=>{
    if(req.method()!=='GET'&&!req.url().endsWith('/auth/token'))writes.push(req.url());
   });
   const turns=[];let releaseReply;
   if(pendingReply){
    const settings={primary:{provider:'ollama_local',model:'installed:1'},fallback:null,revision:'fixture-0',
      default_local_model:'installed:1',providers:{ollama_local:{status:'ready',models:['installed:1']},
       openai:{status:'not_configured',models:[]},ollama_cloud:{status:'not_configured',models:[]}},recommendations:[]};
    await context.route(new URL('api/v1/chat/settings',app).href,route=>{
     assert.equal(route.request().method(),'GET');return route.fulfill({json:settings});
    });
    await context.route(new URL('api/v1/chat',app).href,async route=>{
     assert.equal(route.request().method(),'POST');turns.push(route.request().postDataJSON());
     if(turns.length===1)await new Promise(resolve=>{releaseReply=resolve;});
     try{
      await route.fulfill({json:{answer:turns.length===1?'Verspätete Testantwort':'Aktuelle Testantwort',
       provider:'ollama_local',model:'installed:1',mode:'local',fallback_reason:null}});
     }catch{/* Deliberate UI abort may close the original route. */}
    });
   }
   await context.route(app.origin+'/auth/authorize?**',route=>{
    auth++;
    const req=new URL(route.request().url()),callback=new URL(req.searchParams.get('redirect_uri'));
    callback.searchParams.set('state',req.searchParams.get('state'));callback.searchParams.set('code','isolated-fixture-code');
    return route.fulfill({contentType:'text/html',body:`<meta http-equiv="refresh" content="0;url=${callback.href.replaceAll('&','&amp;')}">`});
   });
   await context.route(app.origin+'/auth/token',route=>route.fulfill({json:{access_token:'isolated-fixture-access',expires_in:60}}));
   await context.routeWebSocket(app.origin.replace('http','ws')+'/api/websocket',socket=>{
    sockets++;socket.send(JSON.stringify({type:'auth_required'}));
    socket.onMessage(msg=>{
     const row=JSON.parse(msg);calls.push(row.type);
     if(row.type==='auth'){socket.send(JSON.stringify({type:'auth_ok'}));return;}
     const send=(result,error)=>socket.send(JSON.stringify({id:row.id,type:'result',success:!error,result,error}));
     if(row.type==='auth/current_user')send({id:'fixture-actor',is_admin:true});
     else if(row.type==='subscribe_events')send(null);
     else if(row.type==='get_config')send({time_zone:'Europe/Berlin'});
     else if(row.type==='get_states')send([
      {entity_id:zone,state:'on',attributes:{device_class:'occupancy',friendly_name:'Laborbüro'}}]);
     else if(row.type==='pilotsuite_single_action/workspace'&&mode==='legacy'){
      if(row.include_device_scope===true||row.include_zone_membership_review===true)send(undefined,{code:'invalid_format'});
      else send(row.anchor===zone?{anchor:zone,zone:'Laborbüro',presence:'on',members:[],sensors:{items:[]}}:
        {zones:[{anchor:zone,name:'Laborbüro',state:'on'}]});
     }else send(undefined,{code:'unknown_command',message:'not installed in fixture'});
    });
   });
   const page=await context.newPage();page.setDefaultTimeout(10000);
   await page.goto(app.href);
   const button=page.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});
   const closeRelease=page.locator('#app-release-notice[open] #app-release-close');
   await button.waitFor();if(await closeRelease.count())await closeRelease.click();
   await button.click();
   const zonesHeading=page.locator('#ps-view-title');
   const stock=page.getByRole('button',{name:'Bestand aus Home Assistant lesen',exact:true});
   const native=page.locator('#ps-native-workspace ps-zone-action');
   await (mode==='stock'?stock:native).waitFor();
   await zonesHeading.evaluate(el=>el.ownerDocument.styxMenuFixture='same');
   const menu=page.locator('.ps-menu-toggle'),group=page.locator('.ps-sidebar-styx');
   const reveal=async()=>{if(await menu.getAttribute('aria-expanded')!=='true')await menu.click();};
   await reveal();
   assert.equal(await group.count(),1);
   const summary=group.locator('summary');
   assert.equal(await summary.textContent(),'Styx');
   const chat=group.getByRole('link',{name:'Chat',exact:true});
   const local=group.getByRole('link',{name:'Zonenauskunft',exact:true});
   assert.equal(await chat.count(),0);assert.equal(await local.count(),0);
   await summary.focus();await page.keyboard.press('Enter');
   assert.equal(await chat.getAttribute('href'),'chat');
   assert.equal(await local.getAttribute('href'),'#ps-native-styx');
   assert.equal(await page.locator('.ps-nav a[href="chat"]').count(),1);
   assert.equal(await page.locator('.ps-nav a[href="#ps-native-styx"]').count(),1);
   await chat.click();
   await page.frameLocator('dialog[open] iframe[title="Styx"]').getByRole('link',{name:'Zu den Habituszonen'}).waitFor();
   if(pendingReply){
    const child=page.frameLocator('dialog[open] iframe[title="Styx"]');
    const prompt=child.getByRole('textbox',{name:'Deine Nachricht',exact:true});
    const send=child.getByRole('button',{name:'Senden',exact:true});
    await prompt.fill('Synthetische freie Frage');
    await send.click();
    const until=Date.now()+2500;
    while(!releaseReply&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(releaseReply);
    await child.getByRole('link',{name:'Styx-Einstellungen',exact:true}).click();
    await child.getByRole('heading',{name:'Styx-Einstellungen',exact:true}).waitFor();
    releaseReply();
    await child.getByRole('link',{name:'Zurück zum Chat',exact:true}).click();
    await prompt.waitFor();
    await child.locator('#chat-form[aria-busy="false"]').waitFor();
    assert.equal(await prompt.inputValue(),'Synthetische freie Frage','late response must not clear draft');
    assert.equal(await child.getByText('Verspätete Testantwort',{exact:true}).count(),0);
    assert.deepEqual(turns,[{messages:[{role:'user',content:'Synthetische freie Frage'}],cloud_consent:false,settings_revision:'fixture-0'}]);
    await prompt.fill('Neue synthetische Frage');
    await send.click();
    await child.getByText('Aktuelle Testantwort',{exact:true}).waitFor();
    assert.deepEqual(turns[1],{messages:[{role:'user',content:'Neue synthetische Frage'}],cloud_consent:false,settings_revision:'fixture-0'});
    assert.equal(turns.length,2);
    assert.equal(auth,1);assert.equal(sockets,1);
    assert.ok(!calls.some(type=>/call_service|conversation|process/.test(type)));
    assert.deepEqual(writes,Array(2).fill(new URL('api/v1/chat',app).href));
    console.log(`PASS Styx delayed local fixture ${mode} ${width}: settings exit invalidates pending reply; explicit new send only`);
    await context.close();
    continue;
   }
   await page.goBack();
   await page.getByRole('dialog',{name:'Styx',exact:true}).waitFor({state:'hidden'});
   assert.equal(await page.evaluate(()=>document.activeElement?.textContent),width<800?'Menü öffnen':'Chat');
   await reveal();
   await local.click();
   await zonesHeading.filter({hasText:'Styx · Zonenauskunft'}).waitFor();
   if(mode==='stock')await page.getByText('Die lokale Styx-Zonenauskunft benötigt die PilotSuite-Anbindung.',{exact:false}).waitFor();
   assert.equal(await group.locator('a[href="#ps-native-styx"]').getAttribute('aria-current'),'page');
   await page.goBack();
   await (mode==='stock'?stock:native).waitFor();
   assert.equal(await zonesHeading.evaluate(el=>el.ownerDocument.styxMenuFixture),'same');
   assert.equal(auth,1);assert.equal(sockets,1);
   assert.ok(!calls.some(type=>/call_service|conversation|process/.test(type)));
   assert.deepEqual(writes,[]);
   await context.close();
   console.log(`PASS Styx submenu in actual App Ingress ${mode} ${width}: both scoped routes, same session and focus; no send`);
  }
 }finally{clearTimeout(timer);await browser?.close();proc.kill();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});

}
