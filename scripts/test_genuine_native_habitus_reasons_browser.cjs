/* Explicit opt-in real 905s Native settings acceptance, pinned stock Core.
 * No seeded evidence, accelerated clock, product readiness change or services. */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {spawn}=require('node:child_process'),readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const version=process.env.PILOTSUITE_EXPECTED_CORE||'2026.12.3',width=Number(process.env.PROBE_WIDTH||1280);
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'test_genuine_native_habitus_reasons_core.py'),'--expected-core',version],{stdio:['pipe','pipe','inherit']});
 const childExit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 const lines=readline.createInterface({input:child.stdout}),messages=[];let waiter=null,browser;
 lines.on('line',line=>{
  if(!line.startsWith('PILOTSUITE_PROTOCOL:')){console.log(line);return;}
  const row=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));
  if(waiter&&waiter.predicate(row)){const cb=waiter;waiter=null;clearTimeout(cb.timer);cb.resolve(row);}else messages.push(row);
 });
 const receive=(predicate,timeout=20000)=>new Promise((resolve,reject)=>{
  const i=messages.findIndex(predicate);if(i>=0){resolve(messages.splice(i,1)[0]);return;}
  assert.equal(waiter,null);
  const timer=setTimeout(()=>{waiter=null;reject(Error('Disposable Habitus fixture response timeout'));},timeout);
  waiter={predicate,resolve,timer};
 });
 const ask=(operation,predicate,timeout)=>{const pending=receive(predicate,timeout);child.stdin.write(JSON.stringify({operation})+'\n');return pending;};
 try{
  const data=await receive(row=>typeof row.port==='number',150000);assert.equal(data.version,version);
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const origin='http://127.0.0.1:'+data.port,page=await browser.newPage({viewport:{width:1280,height:900},locale:'en-US'});page.setDefaultTimeout(20000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const requests=[],results=[];await page.routeWebSocket(url=>url.host===new URL(origin).host&&url.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),finite=new Map();
   socket.onMessage(raw=>{
    const req=typeof raw==='string'?JSON.parse(raw):null;
    if(req?.type!=='auth')requests.push(req);
    if(req?.type==='pilotsuite_single_action/finite_learning')finite.set(req.id,req);
    server.send(raw);
   });
   server.onMessage(raw=>{
    const res=typeof raw==='string'?JSON.parse(raw):null;
    if(res?.type==='result'&&finite.has(res.id)){results.push({request:finite.get(res.id),response:res});finite.delete(res.id);}
    socket.send(raw);
   });
  });
  await page.goto(origin+'/profile/general');
  await page.locator('input[name="username"]').fill(data.browser.username);await page.locator('input[name="password"]').fill(data.browser.password);
  const submitted=page.waitForResponse(response=>response.request().method()==='POST'&&/^\/auth\/login_flow\/[A-Za-z0-9]+$/.test(new URL(response.url()).pathname));
  await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();assert.equal((await (await submitted).json()).type,'create_entry');
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true,null,{timeout:60000});
  const secondLogins=[];page.on('request',req=>{const pathname=new URL(req.url()).pathname;if(pathname==='/auth/authorize'||pathname.startsWith('/auth/login_flow'))secondLogins.push(pathname);});
  let popupCount=0;page.on('popup',()=>popupCount++);
  // Proven genuine Native host harness starts with the normal stock desktop
  // sidebar, selects its unique registered entry, and only then resizes.
  // The actual Habitus feature runs at requested width; this is not cold
  // mobile entry acceptance, which remains a separate fixture limitation.
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.shadowRoot?.querySelector('home-assistant-main')?._sidebarNarrow===false);
  const entry=page.locator('ha-sidebar a[href="/pilotsuite-zone"]');await entry.waitFor();assert.equal(await entry.count(),1);await entry.click();
  const host=page.locator('ps-zone-action').first();await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
  await page.setViewportSize({width,height:900});
  if(width===320){
   await host.getByRole('button',{name:'Home Assistant-Menü öffnen',exact:true}).waitFor();
   await page.waitForFunction(()=>document.querySelector('home-assistant')?.shadowRoot?.querySelector('home-assistant-main')?._sidebarNarrow===true);
  }
  assert.equal(await page.evaluate(()=>window.innerWidth),width);
  assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
  console.log(`Core ${version}: stock registered desktop entry confirmed; actual Habitus UI viewport ${width}px`);
  await host.getByRole('button',{name:'Einstellungen',exact:true}).click();
  const zones=host.getByRole('list',{name:'Habitus-Zonen',exact:true});await zones.waitFor();
  await zones.getByRole('button',{name:/^Habitus reasons? fixture(?:\s|$)/i}).click();
  const panel=host.getByRole('region',{name:'Habitus-Engine',exact:true});
  await panel.getByRole('heading',{name:'Begrenzte Lernbeobachtung',exact:true}).waitFor();
  const operations=()=>requests.filter(req=>req?.type==='pilotsuite_single_action/finite_learning').map(req=>req.operation);
  const latestStatus=()=>{const {request,response}=results.filter(row=>row.request.operation==='status').at(-1);assert.equal(request.anchor,data.anchor);assert(response.success);return response.result;};
  const noProposal=async()=>{
   assert.equal(await panel.getByText('Vorschlag: Aufnahme',{exact:false}).count(),0);
   assert.equal(await panel.getByText(/Musterhäufigkeit: \d+\/10/).count(),0);
  };
  const read=panel.getByRole('button',{name:'Lernstatus lesen',exact:true});
  const start=panel.getByRole('button',{name:'15 Minuten Lernbeobachtung starten',exact:true});
  const stop=panel.getByRole('button',{name:'Beobachtung stoppen',exact:true});
  const available=panel.getByText('Keine Lernfreigabe für diese Zuordnung.',{exact:true});
  assert.deepEqual(operations(),[],'opening settings must not read or start learning');
  await read.click();await available.waitFor();assert.deepEqual(latestStatus().lights,[data.candidate,data.covered]);
  await panel.getByLabel('Lernfreigabe für diese Zuordnung erteilen').check();
  await panel.getByRole('button',{name:'Lernfreigabe speichern',exact:true}).click();
  await panel.getByText('Lernfreigabe vorhanden. Keine automatische Beobachtung.',{exact:true}).waitFor();
  await panel.getByText('Grund ohne Lernhinweis: Aktueller vollständiger Prüffall fehlt.',{exact:true}).waitFor();await noProposal();
  await start.click();await stop.waitFor();
  const witness=await ask('observe',row=>row.observed===true,960000);assert(witness.seconds>=905);
  assert.deepEqual(operations(),['status','enroll','start']);
  await read.click();
  await panel.getByText('Beobachtete Summen ohne Bewertung oder Vorschlag:',{exact:false}).waitFor();
  const list=panel.locator('.ps-finite-accounting');await list.waitFor();
  assert.deepEqual(await list.locator('dd').allTextContents(),['1','2','0']);
  await panel.getByText('Nur abgeglichene Beobachtungen. Keine durchgehende Abdeckung und keine Aussage zur Qualität.',{exact:true}).waitFor();
  const candidateReason='Grund ohne Lernhinweis: Weniger als zwei getrennte frühere UTC-Tage mit Einschaltung.';
  const coveredReason='Grund ohne Lernhinweis: Keine zusätzliche Leuchte zur geprüften Regel.';
  const candidateRow=panel.locator('li').filter({hasText:data.candidate}).filter({hasText:'Musterhäufigkeit:'});
  const coveredRow=panel.locator('li').filter({hasText:data.covered}).filter({hasText:'Musterhäufigkeit:'});
  await candidateRow.getByText(candidateReason,{exact:true}).waitFor();await coveredRow.getByText(coveredReason,{exact:true}).waitFor();
  const report=latestStatus(),summary=report.summary;assert.equal(report.status,'enrolled');assert.equal(summary.windows,1);assert.equal(summary.episodes,2);
  assert.equal(summary.review.status,'observed_only');assert.equal(summary.review.training_hit_days_basis,'distinct_prior_utc_days');
  assert.equal(summary.observation_accounting.distinct_prior_utc_days,0);assert.equal(summary.observation_accounting.continuous_coverage,'unavailable');
  assert.equal(summary.observation_accounting.performance_quality,'unavailable');
  for(const [key,reason,eligible] of [[data.candidate,'insufficient_prior_hit_days',true],[data.covered,'not_candidate',false]]){
   const row=summary.review.lights.find(r=>r.entity===key);assert(row);assert.equal(row.readiness_reason,reason);assert.equal(row.eligible_for_review,eligible);
   assert.equal(row.qualified_observations,2);assert.equal(row.manual,0);assert.equal(row.no_action,2);assert.equal(row.training_hit_days,0);
   assert.equal(row.recommend,false);assert.equal(row.pattern_quality.score,null);
  }
  await noProposal();await start.click();await stop.waitFor();
  assert.deepEqual(await ask('interrupt',row=>row.interrupted===true),{interrupted:true});
  await read.click();await panel.getByText('Beobachtung konnte nicht vollständig abgeglichen werden. Keine neue Lernsumme gespeichert.',{exact:true}).waitFor();
  await candidateRow.getByText('Grund ohne Lernhinweis: Aktueller vollständiger Prüffall fehlt.',{exact:true}).waitFor();
  await coveredRow.getByText(coveredReason,{exact:true}).waitFor();
  const interrupted=latestStatus();assert.equal(interrupted.status,'incomplete');assert.equal(interrupted.summary.windows,1);assert.equal(interrupted.summary.episodes,2);
  assert.equal(interrupted.summary.review.lights.find(row=>row.entity===data.candidate).readiness_reason,'incomplete_holdout');
  await noProposal();
  await panel.getByRole('button',{name:'Lernfreigabe widerrufen',exact:true}).click();await available.waitFor();await noProposal();
  await read.click();await available.waitFor();await panel.locator('button:not([disabled])').filter({hasText:'Lernstatus lesen'}).waitFor();
  await panel.getByText('Grund ohne Lernhinweis: Regelumfang oder Lernfreigabe nicht bestätigt.',{exact:true}).first().waitFor();
  assert.equal(latestStatus().status,'available');
  assert.equal(latestStatus().summary.observation_accounting,undefined);
  const audit=await ask('audit',row=>row.audited===true);assert.deepEqual(audit,{audited:true,windows:1,episodes:2,services:0,reader_denied:true});
  assert.deepEqual(operations(),['status','enroll','start','status','start','status','revoke','status']);
  assert(requests.filter(req=>req?.type==='pilotsuite_single_action/finite_learning').every(req=>req.anchor===data.anchor&&!('peer' in req)));
  assert(!requests.some(req=>req?.type==='call_service'||/^pilotsuite_single_action\/(confirm|preview|scene_|grant)/.test(req?.type??'')));
  assert.equal(popupCount,0);assert.deepEqual(secondLogins,[]);assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
  console.log(`PASS Core ${version} genuine Native ${width} Habitus full 905s Recorder, 2 arrivals, candidate/covered reasons, incomplete/revoke, zero services and no score/proposal or multi-day claim`);
  await page.close();
 }finally{
  if(browser)await browser.close();
  try{child.stdin.write('{"operation":"stop"}\n');child.stdin.end();}catch{}
  let timer;const exited=await Promise.race([childExit,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})]);clearTimeout(timer);
  lines.close();if(!exited){child.kill();throw Error('Disposable Core did not stop cleanly');}
  assert.deepEqual(exited,{code:0,signal:null},'disposable Core shuts down and removes its copied fixture');
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
