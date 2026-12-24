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
    if(url.pathname.startsWith(prefix)){
     const response=await fetch(app.origin+url.pathname+url.search,{redirect:'manual'}),headers=Object.fromEntries(response.headers);delete headers['content-encoding'];delete headers['content-length'];
     return route.fulfill({status:response.status,headers,body:Buffer.from(await response.arrayBuffer())});
    }
    unexpected++;return route.abort();
   });
   const page=await context.newPage();await page.goto(origin+(trusted?hostPath:'/host'));const frame=page.frameLocator('iframe');const close=frame.locator('#app-release-notice[open] #app-release-close');
   const button=frame.getByRole('button',{name:'Nativen Einstieg prüfen (keine Anmeldung)',exact:true});await button.waitFor();if(await close.count())await close.click();
   const open=frame.getByRole('button',{name:'Nativen PilotSuite-Einstieg öffnen',exact:true});
   const connect=frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});
   assert.equal(await button.evaluate(el=>el.ownerDocument.defaultView.isSecureContext),protocol==='https');
   await frame.getByText(/Die Verfügbarkeitsprüfung allein meldet diese App nicht an/).waitFor();
   assert.equal(await button.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=el.ownerDocument.defaultView.innerWidth+.5&&el.scrollWidth<=el.clientWidth+2;}),true);
   assert.equal(await connect.isVisible(),protocol==='https','actual existing login is visible immediately in HTTPS, absent on insecure HTTP');
   assert.equal(await open.isVisible(),trusted,'only actual owner-shaped exact host may offer native navigation');
   assert.deepEqual(checks,[]);await button.click();await frame.getByText(/Kein kompatibler nativer PilotSuite-Einstieg bestätigt/).waitFor();
   assert.deepEqual(checks,['probe']);assert.equal(await page.evaluate(()=>messages.filter(x=>x.type==='home-assistant/navigate').length),0);
   available=true;await button.click();await frame.getByText(/Nativer PilotSuite-Einstieg bestätigt. Diese App ist dadurch nicht verbunden/).waitFor();
   assert.deepEqual(checks,['probe','probe']);assert.equal(await page.evaluate(()=>messages.filter(x=>x.type==='home-assistant/navigate').length),0);
   assert.equal(await page.locator('iframe').count(),1);assert.equal(await page.evaluate(()=>window.frameMounts),1);
   assert.equal(await frame.getByRole('heading',{name:'Home Assistant nicht verbunden',exact:true}).isVisible(),true);
   assert.equal(await button.evaluate(el=>el.ownerDocument.defaultView.popupAttempt||0),0);
   if(trusted){
    // Denied and stale opening leave the App frame and existing host intact.
    available=false;await open.click();await frame.getByText(/Kein kompatibler nativer PilotSuite-Einstieg bestätigt/).waitFor();
    assert.deepEqual(checks,['probe','probe','open']);assert.equal(new URL(page.url()).pathname,hostPath);
    available=true;delayed=true;await open.click();await page.waitForTimeout(20);
    for(let i=0;!release&&i<100;i++)await page.waitForTimeout(10);assert(release);
    await page.evaluate(()=>identity.user={id:'b'.repeat(32),is_admin:true});release();
    await frame.getByText(/Kein kompatibler nativer PilotSuite-Einstieg bestätigt/).waitFor();
    assert.deepEqual(checks,['probe','probe','open','open']);assert.equal(await page.evaluate(()=>messages.length),0);
    // No action/extra probe on a locally revoked role; restore the same
    // original fixture identity, then test genuine click path in this mock.
    await page.evaluate(actor=>identity.user={id:actor,is_admin:false},actor);await open.click();
    await frame.getByText(/Der ursprüngliche native Einstieg ist nicht mehr bestätigt/).waitFor();assert.equal(checks.length,4);
    await page.evaluate(actor=>identity.user={id:actor,is_admin:true},actor);await open.click();
    await page.getByText('PilotSuite native destination (host fixture)',{exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');assert.deepEqual(checks,['probe','probe','open','open','open']);
    assert.deepEqual(await page.evaluate(()=>messages),[{type:'home-assistant/navigate',path:'/pilotsuite-zone'}]);assert.equal(await page.locator('iframe').count(),0);
    await page.goBack();await frame.getByRole('heading',{name:'Home Assistant nicht verbunden',exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,hostPath);assert.equal(await page.evaluate(()=>window.frameMounts),2);assert.equal(checks.length,5,'return does not initiate a connection automatically');
   }
   assert.equal(context.pages().length,1);assert.equal(unexpected,0);
   await context.close();console.log(`${protocol} ${width} ${trusted?'owner-shaped host':'generic iframe'}: distinct diagnostic, visible secure login, explicit exact native open only from scoped mock host, denied/stale safe, no popup`);
  }
 }finally{await browser?.close();if(child.exitCode===null){const exited=once(child,'exit');child.stdin.end();const timer=setTimeout(()=>child.kill('SIGKILL'),15000);try{await exited;}finally{clearTimeout(timer);}}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
