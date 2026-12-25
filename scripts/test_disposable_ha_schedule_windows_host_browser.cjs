'use strict';
// Genuine disposable stock HA frontend/Core, native selected-zone path only.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path');
const root=path.resolve(__dirname,'..'),PREFIX='PILOTSUITE_PROTOCOL:';
function start(){
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,['scripts/disposable_ha_fixture.py','--native-browser','--native-schedule-windows'],
  {cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const out=readline.createInterface({input:child.stdout});
 function wait(predicate,timeout=150000){return new Promise((ok,fail)=>{
  const stop=()=>{clearTimeout(timer);out.off('line',line);child.off('exit',exit);};
  const exit=()=>{stop();fail(Error('fixture exited'));};
  const line=raw=>{if(!raw.startsWith(PREFIX))return;const payload=JSON.parse(raw.slice(PREFIX.length));if(predicate(payload)){stop();ok(payload);}};
  const timer=setTimeout(()=>{stop();fail(Error('fixture timeout'));},timeout);out.on('line',line);child.once('exit',exit);
 });}
 return {child,wait,ready:wait(data=>!!data.browser)};
}
(async()=>{
 let browser;const core=start(),width=Number(process.env.PROBE_WIDTH||320);
 try{
  const data=await core.ready,origin='http://127.0.0.1:'+data.port,scope=data.schedule_windows;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&scope.rows&&scope.owner_id);
  const fixture=async value=>{const reply=core.wait(row=>row.native_schedule_windows===value,10000);core.child.stdin.write(JSON.stringify({operation:'native_schedule_windows',value})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({viewport:{width,height:900},locale:'en-US'}),page=await context.newPage();page.setDefaultTimeout(25000);
  const requests=[],results=[],writes=[];
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),scoped=new Set();
   socket.onMessage(raw=>{
    const r=typeof raw==='string'?JSON.parse(raw):null;
    if(r?.type==='pilotsuite_single_action/workspace'&&r.anchor===scope.anchor&&Object.keys(r).sort().join(',')==='anchor,id,type'){
     requests.push(r.id);scoped.add(r.id);
    }
    if(r?.type?.includes('schedule_windows')||r?.type?.includes('schedule/get_schedule'))throw Error('new schedule query');
    if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
      /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(r?.type??''))writes.push(r.type);
    server.send(raw);
   });
   server.onMessage(raw=>{
    const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
    for(const r of Array.isArray(decoded)?decoded:[decoded])if(r?.type==='result'&&scoped.has(r.id)){
     results.push({success:r.success,sidecar:r.result?.schedule_windows??null});scoped.delete(r.id);
    }
    socket.send(raw);
   });
  });
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(data.browser.username);await page.locator('input[name="password"]').fill(data.browser.password);
  await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
  const panel=page.locator('ps-zone-action').first();await page.getByRole('button',{name:/^native presence 2/}).first().click();
  await panel.getByRole('heading',{name:'native presence 2',exact:true}).waitFor();
  const windows=panel.locator('[data-ps-zone-schedule-windows]'),adjacent=windows.getByText(/Fixture schedule adjacent · Ein · Nächster geplanter Wechsel: Aus/);
  try{await adjacent.waitFor();}catch(e){console.error('Schedule display proof unavailable',JSON.stringify({results,requests}));throw e;}
  await windows.getByText(/Fixture schedule empty · Aus · Beim Abruf kein Zeitfenster eingerichtet/).waitFor();
  const sidecar=results.at(-1)?.sidecar;assert(sidecar&&sidecar.anchor===scope.anchor&&sidecar.owner_registry_id===scope.owner_id);
  assert.deepEqual(sidecar.items.map(r=>r.entity).sort(),[scope.rows.adjacent.entity,scope.rows.empty.entity].sort());
  const a=sidecar.items.find(r=>r.entity===scope.rows.adjacent.entity);
  assert.equal(a.registry_id,scope.rows.adjacent.id);assert.equal(a.next_change,scope.next_change);assert.equal(a.stock_boundary,scope.boundary);
  assert(Date.parse(a.stock_boundary)<Date.parse(a.next_change));
  assert(Date.parse(a.valid_until)<=Date.parse(a.stock_boundary));
  assert.equal(await windows.locator('time').getAttribute('datetime'),scope.next_change);
  assert.equal(requests.length,1);assert.deepEqual(writes,[]);
  const revoked=await fixture('revoke');assert(!revoked.admitted&&revoked.id===scope.rows.adjacent.id&&revoked.service_calls===0);
  await windows.waitFor({state:'detached'});assert.equal(requests.length,1);
  const restored=await fixture('restore');assert(restored.admitted&&restored.id===revoked.id);
  // Wait for genuine HA frontend registry restoration before deliberate reread.
  const deadline=Date.now()+15000;
  while(Date.now()<deadline&&!await panel.evaluate((node,s)=>node.ha.entities?.[s.rows.adjacent.entity]?.labels?.includes(s.tag),scope))await page.waitForTimeout(50);
  assert(await panel.evaluate((node,s)=>node.ha.entities?.[s.rows.adjacent.entity]?.labels?.includes(s.tag),scope));
  await panel.evaluate((node,s)=>node.openView('zones',{anchor:s.anchor}),scope);await adjacent.waitFor();assert.equal(requests.length,2);
  await panel.evaluate((node,a)=>node.openView('zones',{anchor:a}),data.native[3].anchor);await panel.getByRole('heading',{name:'native presence 3',exact:true}).waitFor();assert.equal(await adjacent.count(),0);
  await panel.evaluate((node,s)=>node.openView('zones',{anchor:s.anchor}),scope);await adjacent.waitFor();assert.equal(requests.length,3);
  const session=await fixture('session_revoke');assert.equal(session.service_calls,0);
  await windows.waitFor({state:'detached'});assert.deepEqual(writes,[]);
  console.log(data.version+' Native '+width+': stock Schedule YAML exact identity, adjacent ON boundary distinct from next OFF, empty explicit, foreign/shared/collision denied, real registry/zone/session withdrawal, zero new schedule query or service');
 }finally{await browser?.close();core.child.stdin.end();await new Promise(ok=>core.child.exitCode!==null?ok():core.child.once('exit',ok));}
})().catch(error=>{console.error(error);process.exitCode=1;});
