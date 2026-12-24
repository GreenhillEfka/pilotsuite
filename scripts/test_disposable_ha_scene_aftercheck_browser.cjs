/* Genuine stock HA Native browser with exact disposable PilotSuite.
 * Default false + explicitly staged finite observer; only inert local scenes.
 * No browser/provider/household connection outside the isolated loopback Core.
 */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {spawn}=require('node:child_process'),readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const mono=()=>performance.now();
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
 const staged=process.argv.includes('--staged');
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'test_disposable_ha_active_path.py'),
    '--scene-aftercheck-browser',staged?'--scene-aftercheck-runtime':'--scene-aftercheck'],{stdio:['pipe','pipe','inherit']});
 const lines=readline.createInterface({input:child.stdout});
 let browser;
 const ended=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 function message(prefix,timeout=30000){
  return new Promise((resolve,reject)=>{
   const cleanup=()=>{clearTimeout(timer);lines.off('line',receive);child.off('exit',onExit);};
   const timer=setTimeout(()=>{cleanup();reject(Error(prefix+' timeout'));},timeout);
   function receive(line){if(!line.startsWith(prefix))return;cleanup();resolve(JSON.parse(line.slice(prefix.length)));}
   function onExit(code,signal){cleanup();reject(Error(prefix+' fixture exited '+code+'/'+signal));}
   lines.on('line',receive);child.once('exit',onExit);
  });
 }
 async function command(op,extra={}){
  const next=message('PILOTSUITE_ACK:');child.stdin.write(JSON.stringify({op,...extra})+'\n');
  const reply=await next;assert.equal(reply.op,op);return reply;
 }
 try{
  const fixture=await message('PILOTSUITE_PROTOCOL:',120000),origin='http://127.0.0.1:'+fixture.port;
  assert.equal(fixture.staged,staged);assert(['2026.12.2','2026.12.3'].includes(fixture.version));
  const scope=fixture.scope;assert(/^scene\.[a-z0-9_]+$/.test(scope.entity));
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const widths=process.env.PROBE_WIDTH?[Number(process.env.PROBE_WIDTH)]:[320,1280];
  for(const width of widths){
   const initial=await command('reset');assert.equal(initial.scene_calls,0);assert.equal(initial.event_count,0);
   const context=await browser.newContext({viewport:{width,height:900},locale:'en-US',hasTouch:width===320}),page=await context.newPage();
   page.setDefaultTimeout(25000);
   const requests=[],results=[],scenes=[],forbidden=[];let socketNumber=0,held=false,deliveredAt=0,serverReceiptAt=0,delayConfirm=staged;
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const n=++socketNumber,server=socket.connectToServer(),tracked=new Map();let queue=[],holding=false;
    const decode=raw=>{try{return JSON.parse(typeof raw==='string'?raw:Buffer.from(raw).toString('utf8'));}catch{return null;}};
    socket.onMessage(raw=>{
     const r=decode(raw);
     if(r?.type==='pilotsuite_single_action/workspace')tracked.set(r.id,{type:r.type,anchor:r.anchor});
     if(r&&['pilotsuite_single_action/scene_preview','pilotsuite_single_action/confirm','pilotsuite_single_action/scene_difference'].includes(r.type)){
      const req={n,...r};requests.push(req);tracked.set(r.id,req);
     }
     if(r?.type==='call_service'||/^config\/(?:entity|label|area|device)_registry\/(?:create|update|delete|remove)$/.test(r?.type??'')||
       /^pilotsuite_single_action\/(?:scene_existing|scene_capture_preview|scene_live_start|managed_scene_prepare|managed_scene_confirm)$/.test(r?.type??''))forbidden.push(r.type);
     server.send(raw);
    });
    server.onMessage(raw=>{
     const decoded=decode(raw);let holdThis=false;
     for(const r of Array.isArray(decoded)?decoded:[decoded])if(r?.type==='result'&&tracked.has(r.id)){
      const req=tracked.get(r.id);tracked.delete(r.id);
      if(req.type.endsWith('/workspace')){
       if(req.anchor===scope.anchor&&r.success){
        const scene=r.result?.scenes?.filter(row=>row.entity===scope.entity);
        if(scene?.length===1)scenes.push({cap:scene[0].aftercheck_preview_supported,revision:scene[0].revision});
       }
      }else{
       results.push({req,success:r.success,result:r.result,error:r.error?.code});
       if(req.type.endsWith('/confirm')&&r.success&&r.result?.status==='submitted'&&delayConfirm){
        delayConfirm=false;holdThis=true;serverReceiptAt=mono();
       }
      }
     }
     // Forward the HA frames byte-for-byte, in original order. Only the
     // successful actual confirm reply is held once (transport timing test).
     if(holding){queue.push(raw);return;}
     if(holdThis){
      holding=true;held=true;queue.push(raw);
      setTimeout(()=>{deliveredAt=mono();for(const frame of queue)socket.send(frame);queue=[];holding=false;},3000);
      return;
     }
     socket.send(raw);
    });
   });
   await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   await page.goto(origin+'/profile/general');
   await page.locator('input[name="username"]').fill(fixture.username);
   await page.locator('input[name="password"]').fill(fixture.password);
   await page.getByRole('button',{name:/^(log in|sign in)$/i}).press('Enter');
   await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
   const actor=await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);
   async function showZone(){
    await page.goto(origin+'/pilotsuite-zone?zone='+encodeURIComponent(scope.anchor));
    await page.getByRole('heading',{name:'Aftercheck fixture',exact:true}).waitFor();
    assert(scenes.length&&scenes.at(-1).revision===scope.revision);
    assert.equal(scenes.at(-1).cap,staged?true:undefined);
   }
   await showZone();
   const panel=page.locator('ps-zone-action').first();
   await panel.evaluate(el=>{window.sceneProofPanel=el;window.sceneProofDocument=el.ownerDocument;window.sceneProofConnection=el.ha.connection;});
   const card=()=>panel.locator('section.ps-device-frame').filter({has:page.getByRole('heading',{name:'Aftercheck fixture',exact:true})});
   const open=()=>card().getByRole('button',{name:'Szenenvorschau öffnen: Aftercheck fixture',exact:true}).press('Enter');
   const yes=()=>card().getByRole('button',{name:'Jetzt starten',exact:true}).press('Enter');
   const review=()=>card().getByRole('button',{name:'Ergebnis prüfen',exact:true});
   const resultPanel=()=>card().locator('[data-ps-scene-aftercheck]');
   const pick=type=>requests.filter(row=>row.type===comp(type));
   function comp(type){return 'pilotsuite_single_action/'+type;}
   function expectScope(req,observe){
    assert.equal(req.anchor,scope.anchor);assert.equal(req.entity,scope.entity);assert.equal(req.revision,scope.revision);
    assert.equal(req.observe_aftercheck,observe);
   }
   async function waitResult(predicate,timeout=10000){
    const until=mono()+timeout;while(mono()<until){const found=results.find(predicate);if(found)return found;await sleep(20);}
    throw Error('exact fixture browser result not received');
   }
   const before=await command('audit');assert.equal(before.scene_calls,0);
   await open();const preview=await waitResult(row=>row.req.type===comp('scene_preview'));
   assert.equal(preview.success,true);expectScope(preview.req,staged?true:undefined);
   assert.equal(pick('confirm').length,0);
   if(!staged){
    assert.equal(preview.result.aftercheck_id,undefined);
    assert.equal(preview.result.aftercheck_available,undefined);
    await card().getByRole('button',{name:'Abbrechen',exact:true}).press('Enter');
    assert.equal(await review().count(),0);
    const audit=await command('audit');assert.equal(audit.scene_calls,0);assert.equal(audit.event_count,0);
    assert.equal(pick('scene_difference').length,0);assert.deepEqual(forbidden,[]);
    console.log(width+': genuine stock native default gate false; no capability, no observer preview flag, no scene start or result read');
    await context.close();continue;
   }
   const firstId=preview.result.aftercheck_id;assert(/^[a-f0-9]{32}$/.test(firstId));
   assert.equal(preview.result.aftercheck_available,true);assert.notEqual(firstId,preview.result.proof);
   await yes();
   const confirm=await waitResult(row=>row.req.type===comp('confirm'));
   assert.equal(confirm.success,true);assert.equal(confirm.result.status,'submitted');
   assert.equal(confirm.req.proof,preview.result.proof);assert.equal(confirm.req.n,preview.req.n);
   assert(held);assert.equal(await review().count(),0,'no review until actual delayed receipt');
   const foreign=await command('foreign',{id:firstId});assert.equal(foreign.foreign_denied,true);
   const audit=await command('audit',{context:confirm.result.context});
   assert.equal(audit.scene_calls,1);assert.equal(audit.exact_reached,2);assert.equal(audit.targets_current,true);
   await review().waitFor();assert(deliveredAt-serverReceiptAt>=2900,'real receipt delayed, no fabricated event');
   assert.equal(await review().isDisabled(),true);
   await page.waitForTimeout(900);assert.equal(await review().isDisabled(),true);assert.equal(pick('scene_difference').length,0);
   await page.waitForFunction(el=>!el.disabled,await review().elementHandle(),{timeout:8000});
   assert(mono()-deliveredAt>=1950,'receipt-based window, not click based');
   assert.equal(pick('scene_difference').length,0);
   await review().press('Enter');
   const inspected=await waitResult(row=>row.req.type===comp('scene_difference'));
   assert.equal(inspected.success,true);expectScope(inspected.req,undefined);
   assert.equal(inspected.req.include_scene_aftercheck,true);assert.equal(inspected.req.aftercheck_id,firstId);
   assert.equal(inspected.req.n,preview.req.n);assert.equal(inspected.result.aftercheck.aftercheck_id,firstId);
   assert.equal(inspected.result.aftercheck.status,'observed');
   assert.deepEqual(new Set(inspected.result.aftercheck.rows.map(row=>row.status)),new Set(['reached_currently_target']));
   await resultPanel().getByText(/Kurzes beobachtetes HA-Zustandsfenster, kein Nachweis der physischen Gerätewirkung/).waitFor();
   assert.equal(await resultPanel().locator('li').count(),2);assert.equal(await review().isDisabled(),true);
   assert.equal(pick('scene_difference').length,1);assert.deepEqual(forbidden,[]);
   assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id),actor);
   assert.equal(await panel.evaluate(el=>window.sceneProofPanel===el&&window.sceneProofDocument===el.ownerDocument&&window.sceneProofConnection===el.ha.connection),true);
   const endedAudit=await command('audit',{context:confirm.result.context});
   // The genuine stock frontend itself owns one state stream after login.
   // The finite observer must release its extra listener, not that host stream.
   assert.equal(endedAudit.state_listener_delta,before.state_listener_delta);
   assert.equal(endedAudit.scene_calls,1);assert.equal(endedAudit.exact_reached,2);
   // Independent fresh invocation then actual role / registry withdrawal.
   // If the host has not published the metadata event yet, a deliberate
   // attempted result must still be denied by the backend, never fabricated.
   for(const withdrawal of ['registry_revoke','revoke']){
    await command('reset');await showZone();
    const starts=pick('scene_preview').length,confirmCount=pick('confirm').length,reviewCount=pick('scene_difference').length;
    await open();await yes();
    const submitted=await waitResult(row=>row.req.type===comp('confirm')&&row.req===pick('confirm').at(confirmCount));
    assert.equal(pick('scene_preview').length,starts+1);assert.equal(submitted.result.status,'submitted');
    const changed=await command(withdrawal);assert.equal(changed.scene_calls,1);
    await page.waitForTimeout(2200);
    assert.equal(pick('scene_difference').length,reviewCount,'no background read on invalidation');
    if(await review().count()&&await review().isEnabled()){
      await review().press('Enter');
      const denied=await waitResult(row=>row.req.type===comp('scene_difference')&&row.req===pick('scene_difference').at(reviewCount));
      assert(!denied.success||denied.result.aftercheck?.status==='unknown');
      await resultPanel().getByText(/Nachkontrolle nicht bestätigt/).waitFor({timeout:5000}).catch(()=>{});
    }
    assert.equal(await resultPanel().locator('li').count(),0,'no stale aftercheck leaf evidence following withdrawal');
    assert(pick('scene_difference').length<=reviewCount+1);
    assert.deepEqual(forbidden,[]);
   }
   assert.equal(context.pages().length,1);
   console.log(width+': genuine stock native observed exact original scene leaves after deliberately delayed submitted receipt; same authenticated socket, one explicit result, foreign/revoked/registry denied, no added action or polling; isolated fixture only');
   await context.close();
  }
  await browser.close();browser=null;child.stdin.end();
  const outcome=await Promise.race([ended,sleep(15000).then(()=>null)]);
  assert(outcome&&outcome.code===0,JSON.stringify(outcome));
 }finally{
  await browser?.close();
  if(child.exitCode===null){child.stdin.end();child.kill();}
  lines.close();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
