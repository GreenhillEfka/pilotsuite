'use strict';
// Genuine stock App owning iframe and real HA PKCE. Existing Supervisor
// metadata/ingress mock only; no registry injection. Positive UI is required,
// proving the current absent-authority blocker before any subsequent scenario.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {spawn}=require('node:child_process'),readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const mono=()=>performance.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
 const width=Number(process.env.PROBE_WIDTH||320),mixed=process.env.PROBE_SCENE_MODE==='mixed';
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'test_disposable_ha_active_path.py'),'--departure-coverage-browser','--departure-coverage-app-browser',...(mixed?['--departure-coverage-app-mixed-target-negative']:[])],{stdio:['pipe','pipe','inherit']});
 const lines=readline.createInterface({input:child.stdout});let browser;
 const tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-departure-app-host-'));
 const app=spawn(process.env.PYTHON,[path.join(__dirname,'stock_entry_browser_fixture.py'),tmp,'empty'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PYTHONPATH:path.resolve(__dirname,'../pilotsuite')},stdio:['pipe','pipe','inherit']});
 const appLines=readline.createInterface({input:app.stdout});
 const appEnded=new Promise(resolve=>app.once('exit',(code,signal)=>resolve({code,signal})));
 const appReady=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('App fixture timeout')),120000);app.once('exit',(code)=>{clearTimeout(timer);reject(Error('App fixture exited '+code));});appLines.on('line',line=>{if(line.startsWith('{"workspace"')){clearTimeout(timer);resolve(JSON.parse(line));}});});
 const ended=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 function message(prefix,timeout=30000){return new Promise((resolve,reject)=>{
  const cleanup=()=>{clearTimeout(timer);lines.off('line',receive);child.off('exit',onExit);};
  const timer=setTimeout(()=>{cleanup();reject(Error(prefix+' timeout'));},timeout);
  function receive(line){if(!line.startsWith(prefix))return;cleanup();resolve(JSON.parse(line.slice(prefix.length)));}
  function onExit(code,signal){cleanup();reject(Error(prefix+' fixture exited '+code+'/'+signal));}
  lines.on('line',receive);child.once('exit',onExit);
 });}
 async function command(op){const next=message('PILOTSUITE_ACK:');child.stdin.write(JSON.stringify({op})+'\n');
  const reply=await next;assert.equal(reply.op,op);assert.equal(reply.service_calls,0);assert.equal(reply.recorder,false);return reply;}
 try{
  const [fixture,ap]=await Promise.all([message('PILOTSUITE_PROTOCOL:',120000),appReady]),origin='http://127.0.0.1:'+fixture.port,appURL=new URL(ap.workspace),ingress=appURL.pathname;
  assert(['2026.12.2','2026.12.3'].includes(fixture.version));
  const scene=mixed?fixture.mixed:fixture.normal,revision=mixed?fixture.mixed_revision:fixture.normal_revision,
    sceneName=mixed?'Departure mixed fixture':'Departure normal fixture';
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  // Login/warm native sidebar at desktop; only then resize for 320. This
  // is a genuine stock Native narrow view, not a cold physical iPhone boot.
  const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US'}),page=await context.newPage();
  page.setDefaultTimeout(25000);
  const requests=[],results=[],workspaces=[],forbidden=[],history=[];let omitCapability=false,popupCount=0,socketNumber=0,holdMode=null,held=null;const mocked=[];
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const n=++socketNumber,server=socket.connectToServer(),tracked=new Map();
    const decode=raw=>{try{return JSON.parse(typeof raw==='string'?raw:Buffer.from(raw).toString('utf8'));}catch{return null;}};
    socket.onMessage(raw=>{
      const r=decode(raw);let result;
      if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
      else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
      else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
      else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
      if(result!==undefined){mocked.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
      if(r?.type==='pilotsuite_single_action/scene_difference'){const req={n,...r};requests.push(req);tracked.set(r.id,req);}
      if(r?.type==='pilotsuite_single_action/workspace')tracked.set(r.id,{type:r.type,anchor:r.anchor,keys:Object.keys(r).sort()});
      if(r?.type==='call_service'||/^config\/(?:entity|label|area|device)_registry\/(?:create|update|delete|remove)$/.test(r?.type??'')||
         /^pilotsuite_single_action\/(?:scene_preview|confirm|scene_existing|scene_capture_preview|scene_live_start|managed_scene_prepare|managed_scene_confirm|end_preview|preview|parameter|temperature|zone_media_command|vacuum)$/.test(r?.type??''))forbidden.push(r.type);
      if(/history|recorder/.test(r?.type??''))history.push(r.type);
      server.send(raw);
    });
    server.onMessage(raw=>{
      const decoded=decode(raw);let changed=false;const intercepted=new Set();
      for(const r of Array.isArray(decoded)?decoded:[decoded])if(r?.type==='result'&&tracked.has(r.id)){
        const req=tracked.get(r.id);tracked.delete(r.id);
        if(req.type.endsWith('/workspace')){
          if(req.anchor===fixture.anchor&&r.success){
            const ordinary=req.keys.join(',')==='anchor,id,type';
            workspaces.push({cap:r.result?.departure_review_supported,members:r.result?.members?.map(row=>row.entity),visual_id:r.result?.visual_id,scenes:[...(r.result?.scenes??[]),...(r.result?.dry_scenes??[])].map(row=>({entity:row.entity,revision:row.revision,targets:row.targets})),keys:req.keys,ordinary,omitted:omitCapability&&ordinary});
            if(omitCapability&&ordinary){delete r.result.departure_review_supported;changed=true;}
          }
        }else{results.push({req,success:r.success,result:r.result,error:r.error?.code});
          if(holdMode&&(holdMode==='choices'?req.departure_choices:req.departure_coverage)){
            assert(!held);intercepted.add(r);const payload=JSON.stringify(Array.isArray(decoded)?[r]:r);held=()=>socket.send(payload);holdMode=null;
          }
        }
      }
      if(intercepted.size){if(Array.isArray(decoded)){const remaining=decoded.filter(row=>!intercepted.has(row));if(remaining.length)socket.send(JSON.stringify(remaining));}return;}
      socket.send(changed?JSON.stringify(decoded):raw);
    });
  });
  await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
    if(u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});}
    return r.continue();});
  await page.goto(origin+'/profile/general');
  await page.locator('input[name="username"]').fill(fixture.username);
  await page.locator('input[name="password"]').fill(fixture.password);
  await page.getByRole('button',{name:/^(log in|sign in)$/i}).press('Enter');
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  const actor=await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);
  await page.goto(origin+'/fixture_pilot_app');const ha=page.locator('ha-panel-app');await ha.waitFor();const view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');
  await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
  const closeNotice=view.locator('#app-release-notice[open] #app-release-close');if(await closeNotice.count())await closeNotice.click();
  const connect=view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([page.waitForEvent('popup'),connect.click()]);
  await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
  if(await field.isVisible()){await field.fill(fixture.username);await login.locator('input[name="password"]').fill(fixture.password);await login.locator('input[name="password"]').press('Enter');}
  const panel=view.locator('ps-zone-action').first();await panel.getByRole('button',{name:/^anchor/i}).first().waitFor({timeout:30000});assert.equal(context.pages().length,1);
  page.on('popup',()=>popupCount++);
  await panel.getByRole('button',{name:/^anchor/i}).first().click();
  const card=()=>panel.locator('section.ps-device-frame').filter({has:view.getByRole('heading',{name:sceneName,exact:true})});
  await card().waitFor({timeout:60000});
  if(width!==1280)await page.setViewportSize({width,height:900});
  const identity=await panel.evaluate((node,{fixture,actor})=>{
    if(node.ha.user.id!==actor||node.anchor!==fixture.anchor)throw Error('wrong live actor/zone');
    const map=node.ha.entities;return {map:!!map,entries:[fixture.anchor,fixture.normal,fixture.mixed,fixture.light,fixture.target,fixture.active,fixture.exempt,fixture.unknown,fixture.outside_off].map(id=>{
      const row=map?.[id];return {entity:id,entity_id:row?.entity_id,id:row?.id??row?.registry_id??null,labels:row?.labels??null};})};
  },{fixture,actor});
  // Genuine App currently has no map. Do not inject a registry to get past
  // the positive UI assertion; the verified backend workspace/scene is next.
  if(identity.map)for(const entry of identity.entries){assert.equal(entry.entity_id,entry.entity);assert(entry.labels?.includes(fixture.tag),entry);
    const expected=entry.entity===fixture.anchor?fixture.owner_registry_id:fixture.registry_ids[entry.entity];
    if(entry.id!==null&&expected)assert.equal(entry.id,expected);}
  const ordinaryWorkspaces=()=>workspaces.filter(row=>row.ordinary);
  assert(ordinaryWorkspaces().at(-1)?.cap===true,'actual ordinary selected workspace capability missing: '+JSON.stringify(workspaces));
  const initialWorkspace=ordinaryWorkspaces().at(-1);assert.equal(initialWorkspace.visual_id,'registry:'+fixture.owner_registry_id);
  assert([fixture.light,fixture.target,fixture.active,fixture.exempt,fixture.unknown,fixture.outside_off].every(id=>initialWorkspace.members.includes(id)));
  assert(!initialWorkspace.members.includes('switch.departure_foreign'));assert(initialWorkspace.scenes.some(row=>row.entity===scene&&row.revision===revision&&row.targets===(mixed?2:1)));
  console.log('Actual App stock ordinary workspace exact actor/anchor/static scene/capability/candidates, registry map present='+identity.map+' '+fixture.version+' '+width);
  const summary=()=>card().getByText('Aktueller Soll-Ist-Abgleich',{exact:true});
  const review=()=>card().locator('[data-ps-departure-review]');
  const open=()=>review().getByRole('button',{name:'Abschaltabdeckung prüfen',exact:true});
  const compare=()=>review().getByRole('button',{name:'Auswahl vergleichen',exact:true});
  const group=name=>review().getByRole('group',{name,exact:true});
  const coverageCalls=()=>requests.filter(req=>req.departure_choices||req.departure_coverage);
  async function waitResult(predicate,timeout=15000){const until=mono()+timeout;while(mono()<until){
    const row=results.find(predicate);if(row)return row;await sleep(20);
  }throw Error('exact real departure response not received');}
  async function ordinary(){
    const before=requests.length,choicesBefore=coverageCalls().length;await summary().click();
    const baseline=await waitResult(r=>r.req.entity===scene&&!r.req.departure_choices&&!r.req.departure_coverage&&requests.indexOf(r.req)>=before);
    assert(baseline.success&&baseline.result.entity===scene&&baseline.result.revision===revision);
    assert.deepEqual(new Set(baseline.result.rows.map(row=>row.entity)),new Set(mixed?[fixture.light,fixture.target]:[fixture.light]));
    assert(baseline.result.rows.every(row=>row.target.state==='off'));
    await card().getByText(/Momentaufnahme: Ist → Szenenziel/).waitFor();
    assert.equal(coverageCalls().length,choicesBefore,'no discovery on existing ordinary comparison');
    console.log('Actual ordinary scene response confirmed exact static off targets; no departure discovery or write yet');
    try{await open().waitFor();}
    catch(error){console.error('Coverage mount diagnostic',JSON.stringify({identity,workspaces,requests,status:await review().count(),
      current:await panel.evaluate(node=>({anchor:node.anchor,nativeView:node.nativeView,room:node.room,registry:!!node.ha.entities})),forbidden,coverageCalls:coverageCalls().length}));throw error;}
    assert.equal(coverageCalls().length,choicesBefore,'no discovery on existing ordinary comparison');
  }
  async function discover(){
    const count=coverageCalls().length;await open().click();await compare().waitFor();
    assert.equal(coverageCalls().length,count+1);
    const req=coverageCalls().at(-1);assert(req.departure_choices&&req.anchor===fixture.anchor&&req.entity===scene&&req.revision===revision);
    assert.equal(req.mixed_dry_only,mixed?true:undefined);
    assert(!req.departure_choices.candidates.includes('switch.departure_foreign'));
    const reply=await waitResult(r=>r.req===req);
    assert(reply.success&&reply.result.departure_choices.schema==='pilotsuite/departure-choices/1');
    assert.equal(await review().locator('input:checked').count(),0);
    return reply;
  }
  async function compareChoice(roles){
    for(const [name,role] of roles)await group(name).getByLabel(role==='exempt'?'Bewusst ausgenommen':'Prüfen',{exact:true}).check();
    const count=coverageCalls().length;await compare().click();
    const reply=await waitResult(r=>r.req.departure_coverage&&coverageCalls().indexOf(r.req)>=count);
    assert.equal(coverageCalls().length,count+1);assert(reply.success,reply.error);
    return reply.result.departure_coverage;
  }
  async function expectState(entity,state){const until=mono()+15000;while(mono()<until){if(await panel.evaluate((node,{entity,state})=>node.ha.states?.[entity]?.state===state,{entity,state}))return;await sleep(100);}throw Error('App state update not observed');}
  if(mixed){
    // Mixed domain with a saved ON target is an ordinary dry comparison,
    // never a partial departure review of only its OFF target.
    assert(initialWorkspace.scenes.some(row=>row.entity===fixture.mixed_on&&row.revision===fixture.mixed_on_revision&&row.targets===2));
    const negative=panel.locator('section.ps-device-frame').filter({has:view.getByRole('heading',{name:'Departure mixed on/off fixture',exact:true})});
    const before=requests.length,beforeCoverage=coverageCalls().length;await negative.getByText('Aktueller Soll-Ist-Abgleich',{exact:true}).click();
    const baseline=await waitResult(r=>r.req.entity===fixture.mixed_on&&!r.req.departure_choices&&!r.req.departure_coverage&&requests.indexOf(r.req)>=before);
    assert(baseline.success&&baseline.req.mixed_dry_only===true&&baseline.result.entity===fixture.mixed_on&&baseline.result.revision===fixture.mixed_on_revision&&baseline.result.dry_only===true);
    assert.deepEqual(Object.fromEntries(baseline.result.rows.map(row=>[row.entity,row.target.state])),{[fixture.light]:'off',[fixture.target]:'on'});
    await negative.getByText(/Momentaufnahme: Ist → Szenenziel/).waitFor();
    assert.equal(await negative.locator('[data-ps-departure-review]').count(),0);assert.equal(coverageCalls().length,beforeCoverage);assert.deepEqual(forbidden,[]);
    console.log('Actual mixed on/off scene ordinary exact, departure coverage withheld, no discovery/action');
  }
  const historyBeforeCoverage=history.length;await ordinary();await discover();
  if(mixed){
    assert.equal(await group('Chain fixture').getByLabel('Bewusst ausgenommen · Bereits Szenenziel',{exact:true}).isEnabled(),false);
    assert.equal(await group('Departure target').getByLabel('Bewusst ausgenommen · Bereits Szenenziel',{exact:true}).isEnabled(),false);
  }
  const changed=await command('unknown');assert.equal(changed.unknown_state,'unavailable');
  await expectState(fixture.unknown,'unavailable');
  const result=await compareChoice([['Chain fixture','check'],...(mixed?[['Departure target','check']]:[]),['Departure charger','check'],['Departure exempt','exempt'],['Departure unknown','check'],['Alternate fixture','check']]);
  assert.deepEqual(Object.fromEntries(result.rows.map(row=>[row.entity,[row.status,row.current_state,row.scene_target]])),{
    [fixture.light]:['covered','off','off'],...(mixed?{[fixture.target]:['covered','off','off']}:{}),[fixture.active]:['outside-on','on',null],
    [fixture.exempt]:['exempt','on',null],[fixture.unknown]:['unknown',null,null],[fixture.outside_off]:['outside-off','off',null]});
  await review().getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor();
  assert.equal(coverageCalls().length,2);if(mixed){assert(coverageCalls().every(req=>req.mixed_dry_only===true));assert.equal(await review().getByText('In der Szene enthalten · HA-Zustand: Aus',{exact:true}).count(),2);}
  assert.equal(await review().getByText('Bewusst ausgenommen · HA-Zustand: Ein',{exact:true}).count(),1);
  assert.equal(await review().getByText('Außerhalb der Szene · Zustand unbekannt · HA-Zustand: Nicht bestätigt',{exact:true}).count(),1);
  assert.equal(await review().evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  assert.equal(history.length,historyBeforeCoverage,'coverage itself must not read history');
  assert.deepEqual(forbidden,[]);
  // Actual selected original state update withdraws, never re-reads.
  await command('state_off');await review().getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor({state:'detached'});
  assert.equal(coverageCalls().length,2);
  await command('restore');
  await expectState(fixture.active,'on');
  await discover();await compareChoice([['Departure charger','check']]);
  await review().getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor();
  const beforeRevoke=coverageCalls().length;await command('registry_revoke');
  await review().getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor({state:'detached'});
  assert.equal(coverageCalls().length,beforeRevoke);
  await command('restore');
  // Held actual authorized choice response, same-mounted registry revoke.
  // Only delay the correlated genuine response, all other stock frames flow.
  await panel.evaluate((node,target)=>node.openView('zones',{anchor:target}),fixture.anchor);await card().waitFor();await ordinary();
  holdMode='choices';const beforeHeldChoices=coverageCalls().length;await open().click();
  await waitResult(r=>r.req.departure_choices&&coverageCalls().indexOf(r.req)>=beforeHeldChoices);assert(held);
  await command('registry_revoke');const releaseChoice=held;held=null;releaseChoice();await sleep(300);
  assert.equal(await compare().isVisible(),false);assert.equal(coverageCalls().length,beforeHeldChoices+1);
  await command('restore');await panel.evaluate((node,target)=>node.openView('zones',{anchor:target}),fixture.anchor);await card().waitFor();await ordinary();await discover();
  await group('Departure charger').getByLabel('Prüfen',{exact:true}).check();holdMode='coverage';const beforeHeldCoverage=coverageCalls().length;await compare().click();
  await waitResult(r=>r.req.departure_coverage&&coverageCalls().indexOf(r.req)>=beforeHeldCoverage);assert(held);
  await command('registry_revoke');const releaseCoverage=held;held=null;releaseCoverage();await sleep(300);
  assert.equal(await review().getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).count(),0);assert.equal(coverageCalls().length,beforeHeldCoverage+1);
  await command('restore');
  await panel.evaluate((node,target)=>node.openView('zones',{anchor:target}),fixture.foreign_anchor);
  await panel.getByRole('heading',{name:/departure foreign anchor/i}).waitFor();
  assert.equal(await review().count(),0);
  // Negative compatibility fixture: only the optional workspace capability
  // is omitted from a real stock response, not a fake successful proof.
  omitCapability=true;
  await panel.evaluate((node,target)=>node.openView('zones',{anchor:target}),fixture.anchor);
  await card().waitFor();
  const beforeOld=coverageCalls().length;await summary().click();
  await card().getByText(/Momentaufnahme: Ist → Szenenziel/).waitFor();
  assert(ordinaryWorkspaces().at(-1)?.cap===true&&ordinaryWorkspaces().at(-1)?.omitted===true,JSON.stringify(workspaces));
  assert.equal(await review().count(),0);assert.equal(coverageCalls().length,beforeOld);
  omitCapability=false;
  await panel.evaluate((node,target)=>node.openView('zones',{anchor:target}),fixture.anchor);
  await card().waitFor();await ordinary();await discover();await compareChoice([['Departure charger','check']]);
  await review().getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor();
  // Hold a fresh real coverage response while the actual authenticated
  // session is revoked. No fabricated actor role or replacement registry.
  await discover();await group('Departure charger').getByLabel('Prüfen',{exact:true}).check();
  holdMode='coverage';const beforeSession=coverageCalls().length;await compare().click();
  await waitResult(r=>r.req.departure_coverage&&coverageCalls().indexOf(r.req)>=beforeSession);assert(held);
  await command('session_revoke');const releaseSession=held;held=null;try{releaseSession();}catch{} // real socket may already have closed
  await review().getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor({state:'detached'});
  assert.equal(coverageCalls().length,beforeSession+1);assert.deepEqual(forbidden,[]);assert.equal(popupCount,0);
  const audit=await command('audit');assert.equal(audit.service_calls,0);assert.equal(audit.recorder,false);
  console.log('PASS '+fixture.version+' genuine stock App '+width+' '+(mixed?'mixed':'normal')+' selected departure UI; explicit reads, selected/exempt/unavailable/outside, held actual registry revoke, state/zone/session drift, no service/Recorder/coverage poll');
  await context.close();
 }finally{await browser?.close();child.stdin.end();app.stdin.end();const [done,appDone]=await Promise.all([ended,appEnded]);fs.rmSync(tmp,{recursive:true,force:true});assert.equal(done.code,0);assert.equal(appDone.code,0);}
})().catch(err=>{console.error(err);process.exitCode=1;});
