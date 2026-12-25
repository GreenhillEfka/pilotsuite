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
