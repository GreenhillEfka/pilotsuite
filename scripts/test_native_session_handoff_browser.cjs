'use strict';
// The current App does not expose a native migration probe or its own PKCE.
// This explicit current mode proves both denied mock shapes and a genuine
// stock HA owning session. Do not count the former as the positive test.
// The exact historical routine diagnostic/PKCE oracle remains below.
if(process.argv.includes('--current-direct')){
 const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
 const {spawn,spawnSync}=require('node:child_process'),{once}=require('node:events'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 assert.deepEqual(process.argv.slice(2),['--current-direct']);
 assert(process.env.HA_PROTOCOL_PYTHON&&process.env.PYTHON,'current test requires already provisioned pinned HA Core and App Python');
 const root=path.resolve(__dirname,'..'),meta=JSON.parse(fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/app_asset_identity.json'),'utf8'));
 assert.equal(meta.schema,'pilotsuite-app-web-assets-v1');assert.equal(meta.app_panel_generation?.version,'0.1.0-alpha.145');
 const generation=meta.app_panel_generation?.generation;
 assert(/^[a-f0-9]{64}$/.test(generation??'')&&!/^0+$/.test(generation));
 if(process.env.PILOTSUITE_QA_WEB_GENERATION)assert.equal(process.env.PILOTSUITE_QA_WEB_GENERATION,generation);
 const sha=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
 const names=['styles.css','workspace.css','rooms.css','workspace-model.js','selections.js','release-header.js','app.js','learning-entry.js','light-dependencies.js','rooms.js','native-habitus-layout.js','workspace.js'];
 const pins=new Map(names.map(name=>{
  const rows=meta.files.filter(row=>row.path===name);assert.equal(rows.length,1);
  const raw=fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web',name));
  assert.deepEqual({path:name,bytes:raw.length,sha256:sha(raw)},rows[0]);
  return ['assets/'+name+'?v=0.1.0-alpha.145',rows[0]];
 }));
 const genuine=path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs');
 assert(fs.readFileSync(genuine,'utf8').includes("const directAuthContract=process.argv.includes('--direct-auth-contract');"),'genuine direct auth V2 fixture must be integrated');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ps-current-direct-handoff-'));
 const child=spawn(process.env.PYTHON,['scripts/stock_entry_browser_fixture.py',tmp,'empty'],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const actor='a'.repeat(32),hostPath='/0d79c5e8_pilotsuite';
 (async()=>{
  let browser,deniedCount=0;
  try{
   const reader=readline.createInterface({input:child.stdout});
   const info=await new Promise((ok,no)=>{const timeout=setTimeout(()=>no(Error('App startup timeout')),15000);child.once('exit',()=>no(Error('App exited')));reader.on('line',line=>{if(line.startsWith('{"workspace"')){clearTimeout(timeout);ok(JSON.parse(line));}});});
   const app=new URL(info.workspace),prefix=app.pathname;browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
   for(const protocol of ['http','https'])for(const width of [320,1280])for(const trusted of [false,true]){
    const context=await browser.newContext({viewport:{width,height:900}}),origin=protocol+'://handoff.fixture';
    const blocked=[],auth=[],inventory=[],handoff=[],attest=[],sockets=[],requests=[],seen=new Set();
    let page,documentFrame=null,parents=0,documents=0;
    try{
     await context.addInitScript(()=>{window.open=()=>{window.popupAttempt=(window.popupAttempt||0)+1;return null;};});
     await context.routeWebSocket(()=>true,socket=>{sockets.push(true);socket.close();});
     await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url()),kind=url.pathname,f=request.frame();
      if(url.origin!==origin){blocked.push('foreign origin');return route.abort();}
      if(kind===hostPath||kind==='/host'){
       if(request.method()!=='GET'||url.search||kind!==(trusted?hostPath:'/host')||f!==page.mainFrame()||!request.isNavigationRequest()||request.redirectedFrom()||++parents!==1){blocked.push('host method or navigation');return route.abort();}
       return route.fulfill({contentType:'text/html',body:`<main id="view"></main><script>
        window.messages=[];window.frameMounts=0;
        const native={url_path:'pilotsuite-zone',component_name:'custom',title:'PilotSuite',require_admin:true,default_visible:true,show_in_sidebar:true,config:{pilotsuite_control_protocol:3,_panel_custom:{name:'ps-zone-action',module_url:'/pilotsuite-single-action/zone-v27.js',embed_iframe:false,trust_external:false}}};
        const root=document.createElement('home-assistant');root.attachShadow({mode:'open'});document.body.append(root);
        root.hass={connection:{connected:true},user:{id:${JSON.stringify(actor)},is_admin:true},config:{version:'2026.12.3'},panels:{'pilotsuite-zone':native}};
        window.identity=root.hass;
        const frame=document.createElement('iframe');frame.title='PilotSuite';frame.style='width:100%;height:800px';frame.src=${JSON.stringify(prefix)};
        const view=document.querySelector('#view');
        if(${trusted}){const app=document.createElement('ha-panel-app');app.panel={url_path:'0d79c5e8_pilotsuite',component_name:'app',config:{addon:'0d79c5e8_pilotsuite'}};app.attachShadow({mode:'open'}).append(frame);view.append(app);}
        else view.append(frame);
        window.source=frame;window.frameMounts++;
        addEventListener('message',e=>{if(e.source!==window.source?.contentWindow||e.origin!==location.origin)return;window.messages.push(e.data);});
       </script>`});
      }
      if(/(?:^|\/)auth(?:\/|$)/.test(kind))auth.push({method:request.method(),path:kind});
      if(kind===prefix+'api/v1/habitus-inventory'||kind===prefix+'assets/stock-habitus-inventory.js')inventory.push(request.method());
      if(kind===prefix+'api/v1/native-session-handoff')handoff.push(request.method());
      if(kind===prefix+'api/v1/app-host-session')attest.push(request.method());
      if(request.method()!=='GET'||request.postDataBuffer()?.length||request.redirectedFrom()){blocked.push('out-of-scope request');return route.abort();}
      if(kind===prefix&&!url.search&&request.isNavigationRequest()&&f.parentFrame()===page.mainFrame()&&!documentFrame&&++documents===1)documentFrame=f;
      else if(!documentFrame||f!==documentFrame||request.isNavigationRequest()||!pins.has((kind+url.search).slice(prefix.length))||!kind.startsWith(prefix)){
       blocked.push('non-bootstrap');return route.abort();
      }
      const asset=kind===prefix?null:(kind+url.search).slice(prefix.length);
      if(asset&&seen.has(asset)){blocked.push('duplicate bootstrap');return route.abort();}
      const response=await fetch(app.origin+kind+url.search,{redirect:'manual'}),headers=Object.fromEntries(response.headers),body=Buffer.from(await response.arrayBuffer());
      if(response.status!==200){blocked.push('bootstrap response');return route.abort();}
      if(asset){const pin=pins.get(asset);if(body.length!==pin.bytes||sha(body)!==pin.sha256){blocked.push('bootstrap bytes');return route.abort();}seen.add(asset);}
      requests.push(kind);delete headers['content-encoding'];delete headers['content-length'];
      return route.fulfill({status:response.status,headers,body});
     });
     page=await context.newPage();page.setDefaultTimeout(7500);page.on('websocket',()=>sockets.push(true));
     await page.goto(origin+(trusted?hostPath:'/host'));
     const frame=page.frameLocator('iframe[title="PilotSuite"]'),close=frame.locator('#app-release-notice[open] #app-release-close');
     const panel=frame.locator('#ps-native-workspace'),retry=panel.getByRole('button',{name:'Bestehende HA-Sitzung erneut prüfen',exact:true});
     const neutral='Die bestehende Home-Assistant-Sitzung oder der aktuelle Zonenbestand konnte nicht bestätigt werden. Es wird keine zweite Anmeldung geöffnet.';
     await panel.getByRole('status').filter({hasText:neutral}).waitFor();if(await close.count())await close.click();
     const check=async()=>{
      await retry.waitFor();assert.equal(await retry.count(),1);
      assert.equal(await panel.getByRole('status').textContent(),neutral);
      assert.equal(await panel.getByRole('link',{name:'PilotSuite & Verbindung',exact:true}).getAttribute('href'),'#ps-config');
      assert.equal(await frame.locator('#ps-cockpit:visible').count(),0);
      assert.deepEqual(await documentFrame.evaluate(()=>({hash:location.hash,state:history.state,search:location.search})),{hash:'#ps-native-zones',state:{psNativeZone:{anchor:null,room:null}},search:''});
      assert.equal(await panel.evaluate(el=>el.ownerDocument.defaultView.isSecureContext),protocol==='https');
      assert.equal(await panel.evaluate(el=>el.ownerDocument.defaultView.popupAttempt||0),0);
      for(const name of ['Nativen Einstieg prüfen (keine Anmeldung)','Nativen PilotSuite-Einstieg öffnen','Mit Home Assistant verbinden'])assert.equal(await frame.getByRole('button',{name,exact:true}).count(),0,name);
      assert.equal(await frame.getByRole('heading',{name:'Home Assistant nicht verbunden',exact:true}).count(),0);
      assert.deepEqual([auth,inventory,handoff,attest,sockets,blocked],[[],[],[],[],[],[]]);
      assert.equal(await page.evaluate(()=>messages.length),0);assert.equal(await page.evaluate(()=>window.frameMounts),1);
      assert.equal(await page.locator('iframe[title="PilotSuite"]').count(),1);assert.equal(context.pages().length,1);
      assert.equal(new URL(page.url()).pathname,trusted?hostPath:'/host');
     };
     await check();const prior=await panel.evaluate(el=>{el.ownerDocument.handoffDocMarker={};return true;});assert(prior);
     const baseline=requests.length;
     const explicitRetry=async()=>{
      const old=await retry.elementHandle();assert(old);
      try{await retry.click();await documentFrame.waitForFunction(button=>!button.isConnected,old);await check();}
      finally{await old.dispose();}
      assert.equal(requests.length,baseline,'retry must not read or authenticate an unverified owner');assert(await panel.evaluate(el=>!!el.ownerDocument.handoffDocMarker));
     };
     await explicitRetry();
     await page.evaluate(()=>identity.user={id:'b'.repeat(32),is_admin:false});await explicitRetry();
     await page.evaluate(actor=>{identity.user={id:actor,is_admin:true};delete identity.panels['pilotsuite-zone'];},actor);await explicitRetry();
     await page.waitForTimeout(800);await check();assert.equal(requests.length,baseline);
     assert.equal(parents,1);assert.equal(documents,1);
     for(const name of ['workspace.js','workspace-model.js','app.js'])assert(seen.has('assets/'+name+'?v=0.1.0-alpha.145'));
     deniedCount++;console.log(`${protocol} ${width} ${trusted?'owner-shaped host':'generic iframe'}: exact denied current App, three explicit retries, zero inventory, native migration, OAuth, or popup`);
    }finally{await context.close();}
   }
  }finally{
   await browser?.close();
   if(child.exitCode===null){const exited=once(child,'exit');child.stdin.end();const timer=setTimeout(()=>child.kill('SIGKILL'),15000);try{const [code,signal]=await exited;assert.deepEqual([code,signal],[0,null]);}finally{clearTimeout(timer);}}
   fs.rmSync(tmp,{recursive:true,force:true});
  }
  assert.equal(deniedCount,8);
  // The actual owner is independently authenticated in real isolated stock
  // Home Assistant Core. Its exact physical App frame and existing-session
  // attestation must pass; a denied mock cannot fulfill this requirement.
  let passed=0;
  for(const width of ['320','1280']){
   const run=spawnSync(process.execPath,[genuine,'--main-app','--direct-auth-contract'],{cwd:root,env:{...process.env,PROBE_WIDTH:width,PILOTSUITE_QA_WEB_GENERATION:generation},stdio:'inherit'});
   if(!run.error&&!run.signal&&run.status===0)passed++;
  }
  assert.equal(passed,2,'both genuine current stock HA owner widths must pass independently of denied mocks');
  console.log('Current Ingress no second login: denied mocks 8/8; genuine current stock owner 2/2; no native migration');
 })().catch(error=>{console.error(error);process.exitCode=1;});
}else{
'use strict';
// Actual App HTML/JS with exact stock-host-shaped mock (not genuine HA or
// Supervisor) and explicit mock availability receipt. Server protocol and
// actual stock HA host navigation are independently exercised.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),{once}=require('node:events'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ps-native-handoff-'));
const child=spawn(process.env.PYTHON||'python',['scripts/stock_entry_browser_fixture.py',tmp,'empty'],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
const actor='a'.repeat(32),hostPath='/0d79c5e8_pilotsuite';
(async()=>{let browser;
 try{
  const lines=readline.createInterface({input:child.stdout});
  const info=await new Promise((ok,no)=>{const t=setTimeout(()=>no(Error('App startup timeout')),15000);child.once('exit',()=>no(Error('App exited')));lines.on('line',line=>{if(line.startsWith('{"workspace"')){clearTimeout(t);ok(JSON.parse(line));}});});
  const app=new URL(info.workspace),prefix=app.pathname;browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const protocol of ['http','https'])for(const width of [320,1280])for(const trusted of [false,true]){
   const context=await browser.newContext({viewport:{width,height:900}}),origin=protocol+'://handoff.fixture';let available=false,delayed=null,release=null,checks=[],unexpected=0;
   const inventory=[],authRequests=[],sockets=[];
   await context.addInitScript(()=>{window.open=()=>{window.popupAttempt=(window.popupAttempt||0)+1;return null;};});
   await context.route(origin+'/**',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname===hostPath||url.pathname==='/host')return route.fulfill({contentType:'text/html',body:`<main id="view"></main><script>
      window.messages=[];window.frameMounts=0;window.trusted=${trusted};
      const actor=${JSON.stringify(actor)},hostPath=${JSON.stringify(trusted?hostPath:'/host')},prefix=${JSON.stringify(prefix)};
      const native={url_path:'pilotsuite-zone',component_name:'custom',title:'PilotSuite',require_admin:true,default_visible:true,show_in_sidebar:true,config:{pilotsuite_control_protocol:3,_panel_custom:{name:'ps-zone-action',module_url:'/pilotsuite-single-action/zone-v27.js',embed_iframe:false,trust_external:false}}};
      const root=document.createElement('home-assistant');root.attachShadow({mode:'open'});document.body.append(root);
      root.hass={connection:{connected:true},user:{id:actor,is_admin:true},config:{version:'2026.12.3'},panels:{'pilotsuite-zone':native}};
      window.identity=root.hass;window.source=null;
      function render(){const view=document.querySelector('#view');view.replaceChildren();if(location.pathname===hostPath){
        const frame=document.createElement('iframe');frame.title='PilotSuite';frame.style='width:100%;height:800px';frame.src=prefix;
        if(trusted){const app=document.createElement('ha-panel-app');app.panel={url_path:'0d79c5e8_pilotsuite',component_name:'app',config:{addon:'0d79c5e8_pilotsuite'}};app.attachShadow({mode:'open'}).append(frame);view.append(app);}
        else view.append(frame);
        window.source=frame;window.frameMounts++;
      }else if(location.pathname==='/pilotsuite-zone'){const h=document.createElement('h1');h.textContent='PilotSuite native destination (host fixture)';view.append(h);}}
      addEventListener('message',e=>{if(e.source!==window.source?.contentWindow||e.origin!==location.origin)return;window.messages.push(e.data);if(e.data.type==='home-assistant/navigate'){history.pushState(null,'',e.data.path);render();}});
      addEventListener('popstate',render);render();</script>`});
    if(url.pathname===prefix+'api/v1/native-session-handoff'){
     assert.equal(request.method(),'POST');assert.equal(request.headers()['x-pilotsuite-session-handoff'],'1');assert.equal(request.postData(),null);
     const opening=request.headers()['x-pilotsuite-open-native'];
     assert.equal(request.headers()['x-pilotsuite-host-actor'],opening?actor:undefined);assert.equal(opening,opening?'1':undefined);
     checks.push(opening?'open':'probe');
     if(delayed){await new Promise(resolve=>release=resolve);delayed=null;release=null;}
     return route.fulfill({status:available?200:403,contentType:'application/json',body:JSON.stringify({status:available?'available':'unavailable',path:'https://must-not-follow.invalid/'})});
    }
    if(/(?:^|\/)auth(?:\/|$)/.test(url.pathname))authRequests.push(request.method());
    if(url.pathname.startsWith(prefix)){
     const response=await fetch(app.origin+url.pathname+url.search,{redirect:'manual'}),headers=Object.fromEntries(response.headers);delete headers['content-encoding'];delete headers['content-length'];
     if(url.pathname===prefix+'api/v1/habitus-inventory')inventory.push({method:request.method(),status:response.status});
     return route.fulfill({status:response.status,headers,body:Buffer.from(await response.arrayBuffer())});
    }
    unexpected++;return route.abort();
   });
   const page=await context.newPage();page.on('websocket',()=>sockets.push(true));await page.goto(origin+(trusted?hostPath:'/host'));const frame=page.frameLocator('iframe');const close=frame.locator('#app-release-notice[open] #app-release-close');
   // This owner-shaped mock deliberately has no actual authenticated socket,
   // descriptor or App-owner receipt. Neither it nor insecure HTTP may offer
   // a second login or fabricate inventory access. Only the ordinary secure
   // generic frame still exposes the explicit legacy compatibility diagnostic.
   if(trusted||protocol==='http'){
    const cockpit=frame.locator('#ps-cockpit');await cockpit.waitFor({state:'visible'});if(await close.count())await close.click();
    await cockpit.getByText('HA-Bestand nicht lesbar. Die Zahl der Zonen ist unbekannt.',{exact:true}).waitFor();
    assert.equal(await cockpit.evaluate(el=>el.ownerDocument.defaultView.location.hash),'#ps-cockpit');
    assert.equal(await cockpit.evaluate(el=>el.ownerDocument.defaultView.isSecureContext),protocol==='https');
    for(const name of ['Nativen Einstieg prüfen (keine Anmeldung)','Nativen PilotSuite-Einstieg öffnen','Mit Home Assistant verbinden'])assert.equal(await frame.getByRole('button',{name,exact:true}).count(),0,name);
    assert.equal(await frame.getByRole('heading',{name:'Home Assistant nicht verbunden',exact:true}).count(),0);
    assert.equal(await cockpit.evaluate(el=>el.ownerDocument.defaultView.popupAttempt||0),0);
    assert.deepEqual(inventory,[{method:'GET',status:403}]);assert.deepEqual(checks,[]);assert.deepEqual(authRequests,[]);assert.deepEqual(sockets,[]);
    assert.equal(await page.evaluate(()=>messages.length),0);assert.equal(await page.evaluate(()=>window.frameMounts),1);
    assert.equal(await page.locator('iframe').count(),1);assert.equal(new URL(page.url()).pathname,trusted?hostPath:'/host');
    assert.equal(context.pages().length,1);assert.equal(unexpected,0);
    await context.close();console.log(`${protocol} ${width} ${trusted?'owner-shaped host':'generic iframe'}: same-App overview, denied inventory, no extra login or migration`);continue;
   }
   const button=frame.getByRole('button',{name:'Nativen Einstieg prüfen (keine Anmeldung)',exact:true});await button.waitFor();if(await close.count())await close.click();
   const open=frame.getByRole('button',{name:'Nativen PilotSuite-Einstieg öffnen',exact:true});
   const connect=frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});
   assert.equal(await button.evaluate(el=>el.ownerDocument.defaultView.isSecureContext),protocol==='https');
   await frame.getByText(/Die Verfügbarkeitsprüfung allein meldet diese App nicht an/).waitFor();
   assert.equal(await button.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=el.ownerDocument.defaultView.innerWidth+.5&&el.scrollWidth<=el.clientWidth+2;}),true);
   assert.equal(await connect.isVisible(),protocol==='https','actual existing login is visible immediately in HTTPS, absent on insecure HTTP');
   assert.deepEqual(checks,[]);await button.click();await frame.getByText(/Kein kompatibler nativer PilotSuite-Einstieg bestätigt/).waitFor();
   assert.deepEqual(checks,['probe']);assert.equal(await page.evaluate(()=>messages.filter(x=>x.type==='home-assistant/navigate').length),0);
   available=true;await button.click();await frame.getByText(/Nativer PilotSuite-Einstieg bestätigt. Diese App ist dadurch nicht verbunden/).waitFor();
   assert.deepEqual(checks,['probe','probe']);assert.equal(await page.evaluate(()=>messages.filter(x=>x.type==='home-assistant/navigate').length),0);
   assert.equal(await page.locator('iframe').count(),1);assert.equal(await page.evaluate(()=>window.frameMounts),1);
   assert.equal(await frame.getByRole('heading',{name:'Home Assistant nicht verbunden',exact:true}).isVisible(),true);
   assert.equal(await button.evaluate(el=>el.ownerDocument.defaultView.popupAttempt||0),0);
   if(await open.isVisible()){
    // Exact prior reproducer: the old primary action migrates the parent
    // and leaves this App unauthenticated. A regression must fail visibly.
    assert(trusted);await open.click();await page.getByText('PilotSuite native destination (host fixture)',{exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');assert.deepEqual(checks,['probe','probe','open']);
    assert.deepEqual(await page.evaluate(()=>messages),[{type:'home-assistant/navigate',path:'/pilotsuite-zone'}]);
    console.log('RED prior routine connection migrated the parent while App was disconnected',protocol,width);
    assert.fail('routine connection must not offer native parent migration');
   }
   assert.equal(await open.count(),0);
   available=true;delayed=true;await button.click();
   for(let i=0;!release&&i<100;i++)await page.waitForTimeout(10);assert(release);
   await page.evaluate(()=>identity.user={id:'b'.repeat(32),is_admin:false});release();
   await frame.getByText(/Nativer PilotSuite-Einstieg bestätigt. Diese App ist dadurch nicht verbunden/).waitFor();
   assert.deepEqual(checks,['probe','probe','probe']);assert.equal(await page.evaluate(()=>messages.length),0);
   assert.equal(await open.count(),0);assert.equal(await page.evaluate(()=>window.frameMounts),1);
   await page.evaluate(actor=>{identity.user={id:actor,is_admin:true};delete identity.panels['pilotsuite-zone'];},actor);
   available=false;await button.click();await frame.getByText(/Kein kompatibler nativer PilotSuite-Einstieg bestätigt/).waitFor();
   assert.deepEqual(checks,['probe','probe','probe','probe']);assert.equal(await page.evaluate(()=>messages.length),0);
   assert.equal(await open.count(),0);
   if(protocol==='https'){
    assert.equal(await connect.getAttribute('class'),'ps-native-connect-action','the ordinary App authentication is the primary action');
    assert.equal(await frame.getByRole('link',{name:'Diese PilotSuite im Browser öffnen',exact:true}).count(),0);
    await connect.click();await frame.getByText(/Bitte erlaube das Anmeldefenster für Home Assistant/).waitFor();
    assert.equal(await frame.locator('body').evaluate(el=>el.ownerDocument.defaultView.popupAttempt||0),1,'one blocked attempt; no automatic second window');
   }else{
    assert.equal(await connect.count(),0);
    await frame.getByText(/Öffne Home Assistant mit einer vertrauenswürdigen HTTPS-Adresse/i).waitFor();
    assert.equal(await frame.locator('body').evaluate(el=>el.ownerDocument.defaultView.popupAttempt||0),0);
   }
   assert.equal(await page.evaluate(()=>messages.length),0);assert.equal(await page.evaluate(()=>window.frameMounts),1);
   assert.equal(new URL(page.url()).pathname,trusted?hostPath:'/host');
   assert.equal(await frame.getByRole('heading',{name:'Home Assistant nicht verbunden',exact:true}).isVisible(),true);
   assert.deepEqual(checks,['probe','probe','probe','probe']);
   assert.equal(context.pages().length,1);assert.equal(unexpected,0);
   await context.close();console.log(`${protocol} ${width} ${trusted?'owner-shaped host':'generic iframe'}: diagnostic-only, no native migration, secure primary existing login/one blocked attempt, insecure HTTP no popup, same disconnected App`);
  }
 }finally{await browser?.close();if(child.exitCode===null){const exited=once(child,'exit');child.stdin.end();const timer=setTimeout(()=>child.kill('SIGKILL'),15000);try{await exited;}finally{clearTimeout(timer);}}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});

}
