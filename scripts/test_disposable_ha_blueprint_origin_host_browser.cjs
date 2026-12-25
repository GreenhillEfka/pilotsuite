'use strict';
// Genuine Blueprint provenance rule cards in actual isolated stock HA Native/App.
// In App only existing Supervisor metadata/ingress transport is simulated.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-blueprint-stock-host-'));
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
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host','--native-blueprint-origin'],PREFIX);
 const app=mode==='native'?null:start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app?.ready??Promise.resolve(null)]),origin='http://127.0.0.1:'+data.port,
   appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname,scope=data.blueprint_origin;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&scope.reader_denied===true&&scope.path==='fixture/automation_origin.yaml'&&Object.keys(scope.roles).length===7);assert(Object.values(scope.roles).every(row=>/^[a-f0-9]{32}$/.test(row.registry_id)));
  const fixture=async value=>{const reply=core.wait(row=>row.native_blueprint_origin===value,10000);core.child.stdin.write(JSON.stringify({operation:'native_blueprint_origin',value})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const packaged of [false,true].filter(appSurface=>mode==='both'||mode===(appSurface?'app':'native')))for(const width of widths){
   const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320,reducedMotion:'reduce'}),page=await context.newPage();page.setDefaultTimeout(25000);
   const requests=[],results=[],writes=[],mock=[],fileReads=[];let popupCount=0;
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const server=socket.connectToServer(),scoped=new Map();
    socket.onMessage(raw=>{
     const r=typeof raw==='string'?JSON.parse(raw):null;let result;
     if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
     else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
     else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
     else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
     if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
     if(r?.type?.includes('blueprint'))fileReads.push(r.type);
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
    if(/blueprints?\/|automation_origin\.yaml/i.test(u.pathname)){fileReads.push(u.pathname);return r.abort();}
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
    const rulesLink=view.getByRole('link',{name:'Automationen',exact:true});if(!await rulesLink.isVisible())await view.getByRole('button',{name:'Menü öffnen',exact:true}).click();await rulesLink.click();
   }else{
    await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
    await page.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'Automationen',exact:true}).click();
   }
   page.on('popup',()=>popupCount++);
   const rootPanel=view.locator('ps-zone-action').first(),card=role=>rootPanel.locator('.zone-rule-card').filter({has:view.getByRole('heading',{name:scope.roles[role].name,exact:true})}),note=role=>card(role).locator('[data-ps-rule-blueprint]');
   const exactPath=scope.path,secret='fixture-input-must-not-leak';
   const zoneButton=rootPanel.getByRole('button',{name:/^native presence 2(?:\s|$)/});await zoneButton.waitFor();
   const initialRequests=requests.length,initialResults=results.length;await zoneButton.click();await note('first').waitFor();
   if(width!==1280){await page.setViewportSize({width,height:900});await page.waitForTimeout(300);}
   const text=async role=>await note(role).count()?((await note(role).isVisible())?await note(role).textContent():null):null;
   const expected=(count)=>'Geladener Blueprint-Verweis (Momentaufnahme): '+exactPath+' · '+count+(count===1?' passende Regelkarte dieser Zone':' passende Regelkarten dieser Zone')+' mit gleichem Verweis.';
   const quiet=async()=>{let prior=-1,stable=0;for(let i=0;i<60;i++){await page.waitForTimeout(100);const current=requests.length;if(current===prior)stable++;else stable=0;prior=current;if(stable>=8)return current;}throw Error('existing workspace reads did not settle');};
   const checkResponse=(start,{two=true}={})=>{
    const matching=results.slice(start).filter(row=>row.request.type.endsWith('/brain_topology')&&row.request.anchor===scope.anchor&&row.success===true);
    assert.equal(matching.length,1,JSON.stringify(matching.map(row=>row.request)));const returned=matching[0].result,rules=returned.rules;
    assert(!JSON.stringify(returned).includes(secret));assert(!JSON.stringify(returned).includes('raw_blueprint_inputs'));
    const admitted=Object.fromEntries(rules.map(row=>[row.entity,row]));for(const role of ['first',...(two?['second']:[])]){
      const row=admitted[scope.roles[role].entity];assert(row&&row.blueprint_reference===exactPath&&row.editor_id===scope.roles[role].editor_id,JSON.stringify(row));
    }
    if(two)assert.equal(admitted[scope.roles.second.entity].state,'off');else assert(!admitted[scope.roles.second.entity]);
    assert(!admitted[scope.roles.foreign.entity]&&!admitted[scope.roles.hidden.entity]);for(const role of ['ordinary','extra_one','extra_two'])assert(admitted[scope.roles[role].entity]&&!Object.hasOwn(admitted[scope.roles[role].entity],'blueprint_reference'));
    assert.equal(rules.filter(row=>row.blueprint_reference===exactPath).length,two?2:1);
   };
   checkResponse(initialResults);assert.equal(await text('first'),expected(2));assert.equal(await text('second'),expected(2));assert.equal(await text('ordinary'),'Blueprint-Herkunft nicht bestätigt.');
   assert.equal(await card('foreign').count(),0);assert.equal(await card('hidden').count(),0);assert(!await rootPanel.getByText(secret,{exact:false}).count());assert.deepEqual(fileReads,[]);
   assert.equal(requests.slice(initialRequests).filter(r=>r.type.endsWith('/brain_topology')&&r.anchor===scope.anchor).length,1);
   // Existing filter updates only the visible-card count, never reads a file or topology again.
   let n=await quiet();const search=rootPanel.getByRole('searchbox');await search.fill('Küche');assert.equal(await text('first'),expected(1));assert.equal(await card('second').isVisible(),false);await search.fill('');assert.equal(await text('first'),expected(2));assert.equal(await text('second'),expected(2));
   assert.deepEqual(requests.slice(n),[]);assert.deepEqual(fileReads,[]);assert.deepEqual(writes,[]);
   const samePanel=await rootPanel.elementHandle(),sameCard=await card('second').elementHandle(),prior=await rootPanel.evaluate((panel,id)=>({actor:panel.ha.user.id,connected:panel.ha.connection.connected,hasRegistry:!!panel.ha.entities,ruleId:panel.ha.states[id]?.attributes?.id??null}),scope.roles.second.entity);
   assert.equal(prior.actor,actor);assert.equal(prior.connected,true);assert.equal(prior.ruleId,scope.roles.second.editor_id);
   console.log(data.version,packaged?'App':'Native',width,'genuine initial two admitted same-path rules, actual on/off/ordinary/foreign/hidden reader denied, search 1/reset2 no additional read/file/action; actual registry facade',prior.hasRegistry);
   n=await quiet();const moved=await fixture('registry_reassign');assert.deepEqual(moved,{native_blueprint_origin:'registry_reassign',admitted:false,same_runtime:true,service_calls:0,runs:0});
   // A real label+area move never changes the loaded automation's identity.
   // The existing card must withdraw old scope instead of retaining the path.
   const deadline=Date.now()+10000;let secondText=await text('second'),firstText=await text('first');
   while(Date.now()<deadline&&(secondText?.includes(exactPath)||firstText===expected(2))){await page.waitForTimeout(100);secondText=await text('second');firstText=await text('first');}
   assert.equal(await samePanel.evaluate(el=>el.isConnected),true);assert.equal(await sameCard.evaluate(el=>el.isConnected),true);
   const actualState=await rootPanel.evaluate((panel,id)=>({id:panel.ha.states[id]?.attributes?.id,registry:panel.ha.entities?.[id]?.area_id??null}),scope.roles.second.entity);
   assert.equal(actualState.id,scope.roles.second.editor_id,'registry move did not replace automation identity');
   const stale=secondText?.includes(exactPath)||firstText===expected(2);assert.deepEqual(requests.slice(n),[],'no automatic reread');
   console.log('actual registry reassignment',JSON.stringify({stale:!!stale,second:secondText,first:firstText,actualState,requests:requests.slice(n)}));
   // Explicit fresh existing zone selection must omit moved rule and show count1;
   // this remains useful genuine evidence even when previous stale view is RED.
   const selectAgain=rootPanel.getByRole('button',{name:'Andere Zone wählen',exact:true});await selectAgain.click();await zoneButton.waitFor();const again=results.length;await zoneButton.click();await note('first').waitFor();
   checkResponse(again,{two:false});assert.equal(await text('first'),expected(1));assert.equal(await card('second').count(),0);assert.equal(await text('ordinary'),'Blueprint-Herkunft nicht bestätigt.');assert.deepEqual(fileReads,[]);assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);assert.equal(popupCount,0);
   const audit=await fixture('audit');assert.equal(audit.service_calls,0);assert.equal(audit.runs,0);
   console.log('actual explicit fresh rule cards omit moved rule, admitted same-path count1, no raw inputs or file/API reads, zero service/automation');
   const restored=await fixture('restore');assert.equal(restored.admitted,true);assert.equal(restored.same_runtime,true);
   assert(!stale,'Actual registry reassignment left same-mounted stale Blueprint path/count: '+JSON.stringify({secondText,firstText,actualState}));
   console.log('PASS genuine Blueprint rule-card UI',data.version,packaged?'App':'Native',width,'exact loaded provenance and count, search, registry withdrawal and explicit reread');
   await context.close();
  }
 }finally{await browser?.close();for(const f of [core,app].filter(Boolean)){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
