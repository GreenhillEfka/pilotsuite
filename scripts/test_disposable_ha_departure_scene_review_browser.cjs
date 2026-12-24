'use strict';
// Genuine stock Native HA. Only the compatibility-negative pass removes
// the optional capability from a real existing workspace response; the
// positive, authority and state/registry tests use unmodified HA frames.
const assert=require('node:assert/strict'),path=require('node:path');
const {spawn}=require('node:child_process'),readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const mono=()=>performance.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
 const width=Number(process.env.PROBE_WIDTH||320),mixed=process.env.PROBE_SCENE_MODE==='mixed';
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'test_disposable_ha_active_path.py'),'--departure-coverage-browser'],{stdio:['pipe','pipe','inherit']});
 const lines=readline.createInterface({input:child.stdout});let browser;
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
  const fixture=await message('PILOTSUITE_PROTOCOL:',120000),origin='http://127.0.0.1:'+fixture.port;
  assert(['2026.12.2','2026.12.3'].includes(fixture.version));
  const scene=mixed?fixture.mixed:fixture.normal,revision=mixed?fixture.mixed_revision:fixture.normal_revision,
    sceneName=mixed?'Departure mixed fixture':'Departure normal fixture';
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  // Login/warm native sidebar at desktop; only then resize for 320. This
  // is a genuine stock Native narrow view, not a cold physical iPhone boot.
  const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US'}),page=await context.newPage();
  page.setDefaultTimeout(25000);
  const requests=[],results=[],workspaces=[],forbidden=[],history=[];let omitCapability=false,popupCount=0,socketNumber=0;
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const n=++socketNumber,server=socket.connectToServer(),tracked=new Map();
    const decode=raw=>{try{return JSON.parse(typeof raw==='string'?raw:Buffer.from(raw).toString('utf8'));}catch{return null;}};
    socket.onMessage(raw=>{
      const r=decode(raw);
      if(r?.type==='pilotsuite_single_action/scene_difference'){const req={n,...r};requests.push(req);tracked.set(r.id,req);}
      if(r?.type==='pilotsuite_single_action/workspace')tracked.set(r.id,{type:r.type,anchor:r.anchor,keys:Object.keys(r).sort()});
      if(r?.type==='call_service'||/^config\/(?:entity|label|area|device)_registry\/(?:create|update|delete|remove)$/.test(r?.type??'')||
         /^pilotsuite_single_action\/(?:scene_preview|confirm|scene_existing|scene_capture_preview|scene_live_start|managed_scene_prepare|managed_scene_confirm|end_preview|preview|parameter|temperature|zone_media_command|vacuum)$/.test(r?.type??''))forbidden.push(r.type);
      if(/history|recorder/.test(r?.type??''))history.push(r.type);
      server.send(raw);
    });
    server.onMessage(raw=>{
      const decoded=decode(raw);let changed=false;
      for(const r of Array.isArray(decoded)?decoded:[decoded])if(r?.type==='result'&&tracked.has(r.id)){
        const req=tracked.get(r.id);tracked.delete(r.id);
        if(req.type.endsWith('/workspace')){
          if(req.anchor===fixture.anchor&&r.success){
            const ordinary=req.keys.join(',')==='anchor,id,type';
            workspaces.push({cap:r.result?.departure_review_supported,members:r.result?.members?.map(row=>row.entity),keys:req.keys,ordinary,omitted:omitCapability&&ordinary});
            if(omitCapability&&ordinary){delete r.result.departure_review_supported;changed=true;}
          }
        }else results.push({req,success:r.success,result:r.result,error:r.error?.code});
      }
      socket.send(changed?JSON.stringify(decoded):raw);
    });
  });
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  page.on('popup',()=>popupCount++);
  await page.goto(origin+'/profile/general');
  await page.locator('input[name="username"]').fill(fixture.username);
  await page.locator('input[name="password"]').fill(fixture.password);
  await page.getByRole('button',{name:/^(log in|sign in)$/i}).press('Enter');
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  const actor=await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);
  await page.goto(origin+'/pilotsuite-zone');
  await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
  const panel=page.locator('ps-zone-action').first();
  await panel.getByRole('button',{name:/^anchor/i}).first().click();
  const card=()=>panel.locator('section.ps-device-frame').filter({has:page.getByRole('heading',{name:sceneName,exact:true})});
  await card().waitFor({timeout:60000});
  if(width!==1280)await page.setViewportSize({width,height:900});
  const identity=await panel.evaluate((node,{fixture,actor})=>{
    if(node.ha.user.id!==actor||node.anchor!==fixture.anchor)throw Error('wrong live actor/zone');
    const map=node.ha.entities;return {map:!!map,entries:[fixture.anchor,fixture.normal,fixture.mixed,fixture.light,fixture.target,fixture.active,fixture.exempt,fixture.unknown,fixture.outside_off].map(id=>{
      const row=map?.[id];return {entity:id,entity_id:row?.entity_id,id:row?.id??row?.registry_id??null,labels:row?.labels??null};})};
  },{fixture,actor});
  assert(identity.map,'actual stock registry display map unavailable');
  for(const entry of identity.entries){assert.equal(entry.entity_id,entry.entity);assert(entry.labels?.includes(fixture.tag),entry);
    const expected=entry.entity===fixture.anchor?fixture.owner_registry_id:fixture.registry_ids[entry.entity];
    if(entry.id!==null&&expected)assert.equal(entry.id,expected);}
  const ordinaryWorkspaces=()=>workspaces.filter(row=>row.ordinary);
  assert(ordinaryWorkspaces().at(-1)?.cap===true,'actual ordinary selected workspace capability missing: '+JSON.stringify(workspaces));
  console.log('Stock native departure registry '+fixture.version+' '+width+' '+JSON.stringify(identity));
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
    await waitResult(r=>r.req.entity===scene&&!r.req.departure_choices&&!r.req.departure_coverage&&requests.indexOf(r.req)>=before);
    try{await open().waitFor();}
    catch(error){console.error('Coverage mount diagnostic',JSON.stringify({identity,workspaces,requests,status:await review().count(),
      current:await panel.evaluate(node=>({anchor:node.anchor,nativeView:node.nativeView,room:node.room,registry:!!node.ha.entities}))}));throw error;}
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
  const historyBeforeCoverage=history.length;await ordinary();await discover();
  const changed=await command('unknown');assert.equal(changed.unknown_state,'unavailable');
  await page.waitForFunction(({unknown})=>document.querySelector('home-assistant')?.hass?.states?.[unknown]?.state==='unavailable',fixture);
  const result=await compareChoice([['Chain fixture','check'],['Departure charger','check'],['Departure exempt','exempt'],['Departure unknown','check'],['Alternate fixture','check']]);
  assert.deepEqual(Object.fromEntries(result.rows.map(row=>[row.entity,[row.status,row.current_state,row.scene_target]])),{
    [fixture.light]:['covered','off','off'],[fixture.active]:['outside-on','on',null],
    [fixture.exempt]:['exempt','on',null],[fixture.unknown]:['unknown',null,null],[fixture.outside_off]:['outside-off','off',null]});
  await review().getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor();
  assert.equal(coverageCalls().length,2);assert.equal(await review().getByText('Bewusst ausgenommen · HA-Zustand: Ein',{exact:true}).count(),1);
  assert.equal(await review().getByText('Außerhalb der Szene · Zustand unbekannt · HA-Zustand: Nicht bestätigt',{exact:true}).count(),1);
  assert.equal(await review().evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  const beforeOriginalHistory=history.length;
  assert.equal(beforeOriginalHistory,historyBeforeCoverage,'coverage itself must not read history');
  await review().getByRole('button',{name:'Home-Assistant-Original: Departure charger',exact:true}).click();
  const modal=page.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
  await dialog.waitFor({state:'attached'});assert.equal(await modal.evaluate(node=>node._entityId??node.entityId),fixture.active);
  const close=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();
  await close.click();await dialog.waitFor({state:'detached'});
  assert.equal(coverageCalls().length,2);assert.deepEqual(forbidden,[]);
  const nativeModalHistory=history.length-beforeOriginalHistory;
  // Actual selected original state update withdraws, never re-reads.
  await command('state_off');await review().getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor({state:'detached'});
  assert.equal(coverageCalls().length,2);
  await command('restore');
  await page.waitForFunction(({active})=>document.querySelector('home-assistant')?.hass?.states?.[active]?.state==='on',fixture);
  await discover();await compareChoice([['Departure charger','check']]);
  await review().getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor();
  const beforeRevoke=coverageCalls().length;await command('registry_revoke');
  await review().getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor({state:'detached'});
  assert.equal(coverageCalls().length,beforeRevoke);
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
  const beforeSession=coverageCalls().length;await command('session_revoke');
  await review().getByText('Außerhalb der Szene · noch an · HA-Zustand: Ein',{exact:true}).waitFor({state:'detached'});
  assert.equal(coverageCalls().length,beforeSession);assert.deepEqual(forbidden,[]);assert.equal(popupCount,0);
  const audit=await command('audit');assert.equal(audit.service_calls,0);assert.equal(audit.recorder,false);
  console.log('PASS '+fixture.version+' genuine stock Native '+width+' '+(mixed?'mixed':'normal')+' selected departure UI, desktop warm'+(width===320?' then resize320':'')+
    '; explicit two actual reads per review, chosen/exempt/unavailable/outside, exact stock original modal, actual selected state/registry/zone/session drift, old capability omission, no service/Recorder/coverage poll; stock modal history requests='+nativeModalHistory);
  await context.close();
 }finally{await browser?.close();child.stdin.end();const done=await ended;assert.equal(done.code,0);}
})().catch(err=>{console.error(err);process.exitCode=1;});
