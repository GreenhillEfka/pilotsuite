'use strict';
// Genuine Home Assistant stock owning host and normal App PKCE; only
// Supervisor ingress metadata/transport and availability HTTP are mocked.
// Exact server peer/version/actor tests remain the backend API suite.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-native-open-host-')),slug='0d79c5e8_pilotsuite';
function start(exe,script,args,prefix){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const out=readline.createInterface({input:child.stdout});
 const wait=(predicate,timeout=150000)=>new Promise((ok,no)=>{
  const clear=()=>{clearTimeout(timer);out.off('line',line);child.off('exit',exit);};
  const exit=()=>{clear();no(Error('fixture exited'));};
  const line=raw=>{if(!raw.startsWith(prefix))return;const payload=JSON.parse(prefix==='PILOTSUITE_PROTOCOL:'?raw.slice(prefix.length):raw);if(predicate(payload)){clear();ok(payload);}};
  const timer=setTimeout(()=>{clear();no(Error('fixture timeout'));},timeout);out.on('line',line);child.once('exit',exit);
 });
 return {child,wait,ready:wait(row=>!!row.browser||!!row.workspace)};
}
(async()=>{
 let b;const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-sidebar','--native-handoff-app'],'PILOTSUITE_PROTOCOL:'),
 app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,appURL=new URL(ap.workspace),ingress=appURL.pathname;
  const panelMode=async value=>{const out=core.wait(row=>row.handoff_panel===value,10000);core.child.stdin.write(JSON.stringify({operation:'handoff_panel',value})+'\n');return out;};
  b=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const width=Number(process.env.PROBE_WIDTH||1280),c=await b.newContext({viewport:{width:1280,height:900},locale:'en-US'}),p=await c.newPage();p.setDefaultTimeout(25000);
  const writes=[],mock=[],auth=[],oauthHTTP=[],navigation=[],probes=[],probeOpens=[],workspace=[];
  let probeStatus=200,hold=false,release=null,currentActor=null,nextSocket=0;
  await c.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),socketId=++nextSocket;socket.onMessage(raw=>{
    const r=typeof raw==='string'?JSON.parse(raw):null;let result;
    if(r?.type==='supervisor/ingress/session'&&r.slug===slug)result={session:'fixture-only-session'};
    else if(r?.type==='supervisor/ingress/info'&&r.slug===slug)result={name:'Fixture PilotSuite App',slug,state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
    else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
    if(r?.type==='auth')auth.push(socketId); // never retain or log the access token
    if(r?.type==='pilotsuite_single_action/workspace')workspace.push({socketId,anchor:r.anchor??null,keys:Object.keys(r).sort()});
    if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
      /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(r?.type??''))writes.push(r.type);
    server.send(raw);
   });
  });
  await c.route('**/*',async r=>{
   const request=r.request(),u=new URL(request.url());if(u.origin!==origin)return r.abort();
   if(u.pathname==='/auth/token'||u.pathname==='/auth/authorize')oauthHTTP.push(u.pathname);
   if(u.pathname===ingress+'api/v1/native-session-handoff'){
    assert.equal(request.method(),'POST');assert.equal(request.headers()['x-pilotsuite-session-handoff'],'1');assert.equal(request.postData(),null);
    const status=probeStatus,open=request.headers()['x-pilotsuite-open-native'];
    if(open!==undefined){assert.equal(open,'1');assert.equal(request.headers()['x-pilotsuite-host-actor'],currentActor);}else assert.equal(request.headers()['x-pilotsuite-host-actor'],undefined);
    probes.push(status);probeOpens.push(open!==undefined);if(hold)await new Promise(ok=>release=ok);
    return r.fulfill({status,contentType:'application/json',body:JSON.stringify({status:status===200?'available':'unavailable'})});
   }
   if(u.pathname.startsWith(ingress)){
    const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);
    delete headers['content-encoding'];delete headers['content-length'];
    return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});
   }return r.continue();
  });
  await p.goto(origin+'/profile/general');await p.locator('input[name="username"]').fill(data.browser.username);await p.locator('input[name="password"]').fill(data.browser.password);
  await p.getByRole('button',{name:/^(log in|sign in)$/i}).click();
  await p.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  await p.goto(origin+'/'+slug);
  const ha=p.locator('ha-panel-app');await ha.waitFor();
  const frame=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');await frame.locator('body.ps-workspace-ready').waitFor({timeout:60000});
  if(width!==1280)await p.setViewportSize({width,height:900});
  const close=frame.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
  const probe=frame.getByRole('button',{name:'Nativen Einstieg prüfen (keine Anmeldung)',exact:true}),
    launch=frame.getByRole('button',{name:'Nativen PilotSuite-Einstieg öffnen',exact:true}),
    sign=frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});
  await sign.waitFor();await probe.waitFor();assert.equal(await launch.count(),0);assert.equal(await sign.getAttribute('class'),'ps-native-connect-action');
  assert.equal(await sign.evaluate(b=>b.ownerDocument.defaultView.isSecureContext),true,'loopback HTTP is secure context; not physical insecure HTTP evidence');
  const sameHost=await p.evaluate(()=>{
   const root=document.querySelector('home-assistant'),hass=root.hass,panel=hass.panels['pilotsuite-zone'];
   window.handoffWitness={root,connection:hass.connection,actor:hass.user.id};
   window.handoffEvents=[];window.addEventListener('message',e=>{if(e.data?.type==='home-assistant/navigate')handoffEvents.push({path:e.data.path,origin:e.origin});});
   return {actor:hass.user.id,descriptor:panel};
  });
  currentActor=sameHost.actor;
  assert.equal(sameHost.descriptor.url_path,'pilotsuite-zone');assert.equal(sameHost.descriptor.component_name,'custom');
  assert.equal(sameHost.descriptor.default_visible,true);assert.equal(sameHost.descriptor.show_in_sidebar,true);
  assert.equal(sameHost.descriptor.require_admin,true);assert.equal(sameHost.descriptor.config.pilotsuite_control_protocol,3);
  assert.equal(sameHost.descriptor.config._panel_custom.name,'ps-zone-action');
  await frame.locator('body').evaluate(el=>{el.ownerDocument.defaultView.handoffAppWitness='same ingress document until deliberate switch';});
  const baselineAuth=auth.length,baselineHTTP=oauthHTTP.length;
  const noNav=async()=>{assert.equal(new URL(p.url()).pathname,'/'+slug);assert.equal(await p.evaluate(()=>handoffEvents.length),0);assert.equal(c.pages().length,1);assert.equal(await frame.locator('body').evaluate(el=>el.ownerDocument.defaultView.handoffAppWitness),'same ingress document until deliberate switch');};
  // Availability alone never changes view or creates a new login.
  await probe.click();await frame.getByText(/Diese App ist dadurch nicht verbunden/).waitFor();await noNav();assert.deepEqual(probes,[200]);
  // Denied/held diagnostic checks never migrate the owning App host.
  probeStatus=403;await probe.click();await frame.getByText(/^Kein kompatibler nativer PilotSuite-Einstieg bestätigt/).waitFor();await noNav();assert.deepEqual(probes,[200,403]);
  probeStatus=200;hold=true;await probe.click();const deadline=Date.now()+10000;while(!release&&Date.now()<deadline)await new Promise(ok=>setTimeout(ok,20));assert(release);
  const hidden=await panelMode('hidden');assert.equal(hidden.visible,false);
  await p.waitForFunction(()=>document.querySelector('home-assistant').hass.panels['pilotsuite-zone']?.show_in_sidebar===false);
  hold=false;release();release=null;await frame.getByText(/Diese App ist dadurch nicht verbunden/).waitFor();await noNav();assert.deepEqual(probes,[200,403,200]);
  const wrong=await panelMode('wrong_protocol');assert.equal(wrong.protocol,999);
  await p.waitForFunction(()=>document.querySelector('home-assistant').hass.panels['pilotsuite-zone']?.config?.pilotsuite_control_protocol===999);
  probeStatus=403;await probe.click();await frame.getByText(/^Kein kompatibler nativer PilotSuite-Einstieg bestätigt/).waitFor();await noNav();
  const restored=await panelMode('visible');assert(restored.visible&&restored.protocol===3);
  await p.waitForFunction(()=>{const row=document.querySelector('home-assistant').hass.panels['pilotsuite-zone'];return row?.show_in_sidebar===true&&row.config?.pilotsuite_control_protocol===3;});
  await noNav();assert.equal(await launch.count(),0);assert.equal(await sign.getAttribute('class'),'ps-native-connect-action');
  assert.deepEqual(probes,[200,403,200,403]);assert.deepEqual(probeOpens,[false,false,false,false]);assert.equal(auth.length,baselineAuth);assert.equal(oauthHTTP.length,baselineHTTP);
  // One deliberate existing stock PKCE login, not a native panel migration.
  let popupCount=0;p.on('popup',()=>popupCount++);
  const [login]=await Promise.all([p.waitForEvent('popup'),sign.click()]);
  await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
  if(await field.isVisible()){await field.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
  const zone=frame.getByRole('button',{name:/^native presence 0/}).first();await zone.waitFor({timeout:30000});
  assert.equal(c.pages().length,1);assert.equal(popupCount,1);await noNav();
  assert.equal(await frame.getByRole('heading',{name:'Home Assistant nicht verbunden',exact:true}).count(),0);
  const appPanel=frame.locator('ps-zone-action').first();
  const prior=await appPanel.evaluate(el=>{const w=el.ownerDocument.defaultView;w.actualAppSession={panel:el,document:el.ownerDocument,connection:el.ha.connection,actor:el.ha.user.id};return {actor:el.ha.user.id,connected:el.ha.connection.connected,nativeEntry:el.ha.panelContract?.nativeEntry,mode:el.ha.panelContract?.mode,legacy:el.ha.panelContract?.legacy};});
  // Existing handoff fixture is YAML-owned, not the native_workspace ConfigEntry.
  assert.deepEqual(prior,{actor:sameHost.actor,connected:true,nativeEntry:false,mode:'native',legacy:false});
  assert.equal(auth.length,baselineAuth+1);const appSocket=auth.at(-1);assert(!auth.slice(0,baselineAuth).includes(appSocket));
  await zone.click();await appPanel.getByRole('heading',{name:'native presence 0',exact:true}).waitFor();
  assert(workspace.some(x=>x.anchor===data.native[0].anchor&&x.socketId===appSocket),'actual App workspace data absent');
  assert(await appPanel.evaluate((el,{anchor,actor})=>{const w=el.ownerDocument.defaultView.actualAppSession;return w.panel===el&&w.document===el.ownerDocument&&w.connection===el.ha.connection&&w.actor===actor&&el.ha.user.id===actor&&el.ha.connection.connected===true&&el.anchor===anchor;},{anchor:data.native[0].anchor,actor:sameHost.actor}));
  assert(await p.evaluate(()=>{const root=document.querySelector('home-assistant'),proof=handoffWitness;return root===proof.root&&root.hass.connection===proof.connection&&root.hass.user.id===proof.actor;}));
  await noNav();assert.equal(auth.length,baselineAuth+1);assert(oauthHTTP.slice(baselineHTTP).includes('/auth/authorize'));assert(oauthHTTP.slice(baselineHTTP).includes('/auth/token'));
  assert.equal(popupCount,1);assert.deepEqual(writes,[]);assert.deepEqual(probeOpens,[false,false,false,false]);
  console.log(data.version+' genuine stock owning App '+width+': diagnostic-only held/denied no migration, one deliberate existing stock PKCE, actual same App document/actor/connection/native workspace data, same parent host and URL, zero service/extra login; Supervisor transport/availability mocked');
  await c.close();
 }finally{await b?.close();for(const f of [core,app]){if(f.child.exitCode===null){f.child.stdin.end();await new Promise(ok=>f.child.once('exit',ok));}}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
