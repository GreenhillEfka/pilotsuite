'use strict';
// Genuine configured rule feedback in actual isolated stock HA Native/App.
// In App only existing Supervisor metadata/ingress transport is simulated.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-feedback-stock-host-'));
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
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host','--native-rule-feedback'],PREFIX);
 const app=mode==='native'?null:start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app?.ready??Promise.resolve(null)]),origin='http://127.0.0.1:'+data.port,
   appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname,scope=data.feedback_ui;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&scope.reader_denied===true&&Object.keys(scope.roles).length===10&&Object.keys(scope.leaves).length===3);assert(Object.values(scope.roles).every(row=>/^[a-f0-9]{32}$/.test(row.registry_id)));
  const fixture=async value=>{const reply=core.wait(row=>row.native_feedback_ui===value,10000);core.child.stdin.write(JSON.stringify({operation:'native_feedback_ui',value})+'\n');return reply;};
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
     if(r?.type?.includes('blueprint')||r?.type?.includes('automation_yaml'))fileReads.push(r.type);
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
    if(/blueprints?\/|automations?\.yaml|config\/automation\/config/i.test(u.pathname)){fileReads.push(u.pathname);return r.abort();}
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
   const X='switch.chain_fixture',Y='light.chain_fixture',F='light.alternate_fixture',A=scope.roles.feedback_a.entity,B=scope.roles.feedback_b.entity,S=scope.roles.feedback_self.entity;
   const exactSummary=rootPanel.getByRole('region',{name:'Mögliche konfigurierte Regel-Rückkopplung',exact:true});
   const zoneButton=rootPanel.getByRole('button',{name:/^native presence 2(?:\s|$)/});await zoneButton.waitFor();
   const initialRequests=requests.length,initialResults=results.length;await zoneButton.click();
   const count2='2 mögliche konfigurierte Kette(n) in dieser Zone.',count1='1 mögliche konfigurierte Kette(n) in dieser Zone.';
   const opposing='Gegengerichtete Zustände in der Kette möglich.',self='Erneuter Zustandswechsel nicht belegt; gleichlautende Befehle können wirkungslos bleiben.';
   await exactSummary.getByText(count2,{exact:false}).waitFor();
   if(width!==1280){await page.setViewportSize({width,height:900});await page.waitForTimeout(300);}
   const quiet=async()=>{let prior=-1,stable=0;for(let i=0;i<60;i++){await page.waitForTimeout(100);const current=requests.length;if(current===prior)stable++;else stable=0;prior=current;if(stable>=8)return current;}throw Error('existing workspace reads did not settle');};
   const edge=(from,dest,entity,value)=>({from_rule:from,to_rule:dest,entity,to:value,action_path:'action/0',trigger_index:0});
   const expected=[{opposing_states:true,edges:[edge(A,B,X,'on'),edge(B,A,X,'off')]},{opposing_states:false,edges:[edge(S,S,Y,'on')]}];
   const checkResponse=(start,{two=true}={})=>{
    const matching=results.slice(start).filter(row=>row.request.type.endsWith('/brain_topology')&&row.request.anchor===scope.anchor&&row.success===true);
    assert.equal(matching.length,1,JSON.stringify(matching.map(row=>row.request)));const returned=matching[0].result,rules=returned.rules,report=returned.feedback_review;
    assert.equal(report.anchor,scope.anchor);assert.equal(report.schema,'pilotsuite/configured-feedback/1');assert.equal(report.coverage,'loaded_enabled_direct_subset');assert.equal(report.incomplete,true);assert.equal(report.truncated,false);
    assert.deepEqual(report.cycles,two?expected:[expected[1]]);assert(!JSON.stringify(returned).includes('_feedback_facts'));assert(!JSON.stringify(report).includes(F));
    const admitted=Object.fromEntries(rules.map(row=>[row.entity,row]));for(const role of ['feedback_a','feedback_b','feedback_self','feedback_off','feedback_disabled','feedback_attr','feedback_dynamic','feedback_foreign_leaf']){
      const row=admitted[scope.roles[role].entity];assert(row&&row.editor_id===scope.roles[role].editor_id,JSON.stringify(row));
    }
    assert(!admitted[scope.roles.feedback_foreign_rule.entity]&&!admitted[scope.roles.feedback_hidden.entity]);
   };
   checkResponse(initialResults);assert.equal(await exactSummary.getByText(opposing,{exact:true}).count(),1);assert.equal(await exactSummary.getByText(self,{exact:true}).count(),1);
   const summaryText=await exactSummary.textContent();assert.match(summaryText,/Momentaufnahme geladener eingeschalteter Regeln/);assert.match(summaryText,/erneute Zustandsänderung und Gerätewirkung sind nicht bestätigt/);assert.match(summaryText,/Keine Aktivierung oder Sperre/);
   assert.match(summaryText,/switch\.chain_fixture → Ein/);assert.match(summaryText,/switch\.chain_fixture → Aus/);assert.match(summaryText,/light\.chain_fixture → Ein/);assert(!summaryText.includes(F));
   assert.equal(await card('feedback_foreign_rule').count(),0);assert.equal(await card('feedback_hidden').count(),0);
   assert.equal(requests.slice(initialRequests).filter(r=>r.type.endsWith('/brain_topology')&&r.anchor===scope.anchor).length,1);
   let n=await quiet();const jump=exactSummary.getByRole('button',{name:'Zur Regelkarte: '+scope.roles.feedback_b.name,exact:true});await jump.click();
   assert(await card('feedback_b').evaluate(el=>el.getRootNode().activeElement===el));const search=rootPanel.getByRole('searchbox');await search.fill(scope.roles.feedback_self.name);assert.equal(await jump.isVisible(),false);await search.fill('');assert.equal(await jump.isVisible(),true);
   assert.deepEqual(requests.slice(n),[]);assert.deepEqual(fileReads,[]);assert.deepEqual(writes,[]);
   const samePanel=await rootPanel.elementHandle(),sameCard=await card('feedback_b').elementHandle(),prior=await rootPanel.evaluate((panel,id)=>({actor:panel.ha.user.id,connected:panel.ha.connection.connected,hasRegistry:!!panel.ha.entities,ruleId:panel.ha.states[id]?.attributes?.id??null}),B);
   assert.equal(prior.actor,actor);assert.equal(prior.connected,true);assert.equal(prior.ruleId,scope.roles.feedback_b.editor_id);
   console.log(data.version,packaged?'App':'Native',width,'genuine initial two configured chains, exact opposing/self disclaimers, jump and filter no added requests, actual foreign/hidden/reader denied; actual registry facade',prior.hasRegistry);
   n=await quiet();const moved=await fixture('registry_reassign');assert.deepEqual(moved,{native_feedback_ui:'registry_reassign',admitted:false,same_runtime:true,service_calls:0,runs:0});
   const deadline=Date.now()+10000;let stale=await exactSummary.getByText(opposing,{exact:true}).isVisible();while(Date.now()<deadline&&stale){await page.waitForTimeout(100);stale=await exactSummary.getByText(opposing,{exact:true}).isVisible();}
   assert.equal(await samePanel.evaluate(el=>el.isConnected),true);assert.equal(await sameCard.evaluate(el=>el.isConnected),true);assert.deepEqual(requests.slice(n),[],'no automatic reread');
   const actualState=await rootPanel.evaluate((panel,id)=>({ruleId:panel.ha.states[id]?.attributes?.id,leaf:panel.ha.states['switch.chain_fixture']?.state,registry:panel.ha.entities?.['switch.chain_fixture']?.area_id??null}),B);
   assert.equal(actualState.ruleId,scope.roles.feedback_b.editor_id);assert.equal(actualState.leaf,'off');const currentSummary=await exactSummary.isVisible();
   console.log('actual registry reassignment',JSON.stringify({stale,currentSummary,actualState,requests:requests.slice(n)}));
   if(packaged)assert.equal(currentSummary,false,'App typed registry invalidation must withdraw whole feedback panel');
   const selectAgain=rootPanel.getByRole('button',{name:'Andere Zone wählen',exact:true});await selectAgain.click();await zoneButton.waitFor();const again=results.length;await zoneButton.click();await exactSummary.getByText(count1,{exact:false}).waitFor();
   checkResponse(again,{two:false});assert.equal(await exactSummary.getByText(opposing,{exact:true}).count(),0);assert.equal(await exactSummary.getByText(self,{exact:true}).count(),1);
   assert.deepEqual(fileReads,[]);assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);assert.equal(popupCount,0);
   const audit=await fixture('audit');assert.equal(audit.service_calls,0);assert.equal(audit.runs,0);
   console.log('actual explicit fresh rule feedback only admitted self path, no raw config/file/extra action, zero services and traces, all real leaves off');
   const restored=await fixture('restore');assert.equal(restored.admitted,true);assert.equal(restored.same_runtime,true);
   assert(!stale,'Actual registry reassignment left same-mounted stale opposing feedback');
   console.log('PASS genuine configured feedback UI',data.version,packaged?'App':'Native',width);
   await context.close();
  }
 }finally{await browser?.close();for(const f of [core,app].filter(Boolean)){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
