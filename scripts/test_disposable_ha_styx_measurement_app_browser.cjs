'use strict';
// Actual embedded PilotSuite App on disposable real HA/Core. Only stock
// Supervisor metadata/ingress transport is simulated, never HA auth or WS.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..'),PREFIX='PILOTSUITE_PROTOCOL:';
const width=Number(process.env.PROBE_WIDTH||320);
function start(exe,script,args,prefix){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const out=readline.createInterface({input:child.stdout});
 function wait(predicate,timeout=150000){return new Promise((ok,fail)=>{
  const stop=()=>{clearTimeout(timer);out.off('line',line);child.off('exit',exit);};
  const exit=()=>{stop();fail(Error('fixture exited'));};
  const line=raw=>{if(!raw.startsWith(prefix))return;const payload=JSON.parse(raw.slice(prefix===PREFIX?PREFIX.length:0));if(predicate(payload)){stop();ok(payload);}};
  const timer=setTimeout(()=>{stop();fail(Error('fixture timeout'));},timeout);out.on('line',line);child.once('exit',exit);
 });}
 return {child,wait,ready:wait(data=>prefix===PREFIX?!!data.browser:!!data.workspace)};
}
(async()=>{
 let browser;const tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-styx-local-app-host-'));
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host','--native-styx-measurement'],PREFIX);
 const app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,scope=data.styx_measurement,appURL=new URL(ap.workspace),ingress=appURL.pathname;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&scope.anchor&&scope.owner_id&&scope.other_owner_id&&scope.registry_id&&scope.temperature);
  assert.equal(scope.area,'Arbeitsbereich');assert.equal(scope.state,'21.5');assert.equal(scope.unit,'°C');assert.equal(scope.presence,'unknown');assert(scope.shared_generic&&scope.service_calls===0);
  assert.notEqual(scope.owner_id,scope.other_owner_id);
  const audit=async()=>{const reply=core.wait(row=>!!row.styx_measurement_audit,10000);core.child.stdin.write(JSON.stringify({operation:'styx_measurement_audit'})+'\n');return (await reply).styx_measurement_audit;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({viewport:{width,height:900},locale:'en-US',hasTouch:width===320}),page=await context.newPage();page.setDefaultTimeout(25000);
  const dialogs=[],allWorkspace=[],writes=[],mock=[],forbiddenHTTP=[],externalBlocked=[],pending=new Map();let socketId=0;
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const connection=++socketId,server=socket.connectToServer();
   socket.onMessage(raw=>{
    const row=typeof raw==='string'?JSON.parse(raw):null;let result;
    if(row?.type==='supervisor/ingress/session'&&row.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
    else if(row?.type==='supervisor/ingress/info'&&row.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(row?.type==='supervisor/ingress/validate_session'&&row.session==='fixture-only-session')result={};
    else if(row?.type==='supervisor/api'&&row.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){mock.push(row.type);socket.send(JSON.stringify({id:row.id,type:'result',success:true,result}));return;}
    if(row?.type==='pilotsuite_single_action/workspace')allWorkspace.push({connection,keys:Object.keys(row).sort()});
    if(row?.type==='pilotsuite_single_action/dialog'){
      const entry={id:row.id,connection,question:row.question,keys:Object.keys(row).sort()};dialogs.push(entry);pending.set(connection+':'+row.id,entry);
    }
    if(/(?:styx|hermes|provider|model|conversation)/i.test(row?.type??'')||row?.type?.startsWith('history/')){
      writes.push(row.type);throw Error('unexpected provider/history operation');
    }
    if(row?.type==='call_service'||row?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
      /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(row?.type??'')){writes.push(row.type);throw Error('unexpected action');}
    server.send(raw);
   });
   server.onMessage(raw=>{
    const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
    for(const row of Array.isArray(decoded)?decoded:[decoded]){
     const key=connection+':'+row?.id,entry=pending.get(key);
     if(row?.type==='result'&&entry){entry.success=row.success;entry.result=row.result??null;pending.delete(key);}
    }
    socket.send(raw);
   });
  });
  await context.routeWebSocket(u=>u.host!==new URL(origin).host||u.pathname!=='/api/websocket',socket=>{forbiddenHTTP.push('non-HA websocket');socket.close({code:1008,reason:'fixture scope'});});
  await context.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==origin){externalBlocked.push(u.origin);return r.abort();}
   const relative=u.pathname.startsWith(ingress)?u.pathname.slice(ingress.length):u.pathname;
   if(u.pathname.startsWith(ingress)&&!['GET','HEAD'].includes(r.request().method())||/(?:^|\/)(?:api\/(?:styx|hermes|chat|providers?|models|assist)|v1\/(?:chat\/completions|models)|chat(?:\/|$)|models(?:\/|$))/.test(relative)){forbiddenHTTP.push(relative);return r.abort();}
   if(u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);
    delete headers['content-encoding'];delete headers['content-length'];
    return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});}
   return r.continue();
  });
  await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(data.browser.username);
  await page.locator('input[name="password"]').fill(data.browser.password);await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  const actor=await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);
  await page.goto(origin+'/fixture_pilot_app');
  const ha=page.locator('ha-panel-app');await ha.waitFor();
  const view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});
  assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
  const close=view.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
  const connect=view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([page.waitForEvent('popup'),connect.click()]);
  await login.waitForURL(u=>u.pathname==='/auth/authorize');const loginField=login.locator('input[name="username"]');await loginField.waitFor({timeout:15000});
  if(await loginField.isVisible()){await loginField.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
  const panel=view.locator('ps-zone-action').first();await panel.waitFor();
  // Wait actual existing overview request/render before local navigation,
  // not a synthetic call or a selected-zone history request.
  await panel.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
  const hostIdentity=await panel.evaluate(async(node,a)=>{
   const w=node.ownerDocument.defaultView,deadline=Date.now()+15000;
   while(!node.ha?.connection?.connected&&Date.now()<deadline)await new Promise(r=>setTimeout(r,25));
   if(node.ha?.user?.id!==a||!node.ha?.connection?.connected||node.dataset.pilotAppShell!=='true')throw Error('actual App actor/connection not admitted');
   w.reportFixtureDocument=node.ownerDocument;w.reportFixturePanel=node;w.reportFixtureSocket=node.ha.connection;
   return node.ownerDocument.location.pathname;
  },actor);
  assert.equal(hostIdentity,ingress);assert.equal(context.pages().length,1);assert(mock.includes('supervisor/ingress/info'));
  assert.deepEqual(dialogs,[]);
  // On narrow layouts the real App intentionally collapses the sidebar.
  // Use its visible control, not a forced click or direct route.
  if(width<=800){const menu=view.locator('.ps-menu-toggle');await menu.waitFor();
   if(await menu.getAttribute('aria-expanded')==='false')await menu.click();
   assert.equal(await menu.getAttribute('aria-expanded'),'true');}
  const branch=view.locator('.ps-sidebar-styx');await branch.waitFor();if(await branch.getAttribute('open')===null)await branch.locator('summary').click();
  await branch.getByRole('link',{name:'Zonenauskunft',exact:true}).click();
  const field=view.getByRole('textbox',{name:'Frage zur Zone',exact:true}),send=view.getByRole('button',{name:'Auskunft prüfen',exact:true});
  await field.waitFor();assert.deepEqual(dialogs,[]);assert.deepEqual(forbiddenHTTP,[]);assert.deepEqual(writes,[]);
  const sameSocket=async()=>assert(await panel.evaluate((node,a)=>{
   const w=node.ownerDocument.defaultView;return node.ha?.user?.id===a&&w.reportFixtureDocument===node.ownerDocument&&w.reportFixturePanel===node&&w.reportFixtureSocket===node.ha.connection&&node.ha.connection.connected;
  },actor));
  await sameSocket();
  const question='Wie hoch ist die Temperatur im Arbeitsbereich?';
  await field.fill(question);assert.deepEqual(dialogs,[]);await send.click();
  const answer='Arbeitsbereich: Temperatur 21,5 °C. Aktueller eindeutig zugeordneter Messwert. Kein Geräteauftrag.';
  await view.getByText(answer,{exact:true}).waitFor();
  assert.equal(dialogs.length,1);const entry=dialogs[0];assert.deepEqual(entry.keys,['id','question','type']);assert.equal(entry.question,question);assert(entry.success);assert(allWorkspace.some(row=>row.connection===entry.connection),'dialog must use existing App workspace socket');
  assert.deepEqual(entry.result,{code:'measurement',answer,choices:[]});
  assert.equal(await panel.locator('[data-verdict="measurement"]').textContent(),answer);await sameSocket();
  const after=await audit();assert.deepEqual(after,scope);assert.equal(context.pages().length,1);
  assert.deepEqual(forbiddenHTTP,[]);assert.deepEqual(writes,[]);assert.equal(dialogs.length,1);
  console.log(data.version+' genuine App '+width+': stock HA host+PKCE, actual isolated Arbeitsbereich unknown occupancy and shared non-zone metadata, exact current inert 21.5 °C receipt, one explicit same-session local Styx dialog, exact rendered 21,5 °C, no provider/history/service/action; external origins blocked, bootstrap workspace reads separate ('+allWorkspace.length+')');
  await context.close();
 }finally{await browser?.close();for(const f of [core,app]){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
