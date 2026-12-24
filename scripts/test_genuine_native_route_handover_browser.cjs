/* Genuine isolated Core frontend with normal native login/entry and Recorder control.
 * No generated evidence/accelerated clock; production gate remains false. */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {spawn}=require('node:child_process'),readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
(async()=>{
 const version=process.env.PILOTSUITE_EXPECTED_CORE||'2026.12.3';
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'check_core_native_motion_pair_registration.py'),'--expected-core',version,'--browser-probe','--browser-complete-handover'],{stdio:['pipe','pipe','inherit']});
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
  const timer=setTimeout(()=>{waiter=null;reject(Error('Disposable browser fixture response timeout'));},timeout);
  waiter={predicate,resolve,timer};
 });
 const ask=(operation,predicate,timeout)=>{const pending=receive(predicate,timeout);child.stdin.write(JSON.stringify({operation})+'\n');return pending;};
 try{
  const data=await receive(row=>typeof row.port==='number',150000);assert.equal(data.version,version);
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const origin='http://127.0.0.1:'+data.port,page=await browser.newPage({viewport:{width:1280,height:900},locale:'en-US'});page.setDefaultTimeout(20000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const requests=[];await page.routeWebSocket(url=>url.host===new URL(origin).host&&url.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer();socket.onMessage(raw=>{
    const req=typeof raw==='string'?JSON.parse(raw):null;
    if(req?.type!=='auth')requests.push(req);
    server.send(raw);
   });
  });
  await page.goto(origin+'/profile/general');
  await page.locator('input[name="username"]').fill(data.browser.username);await page.locator('input[name="password"]').fill(data.browser.password);
  const submitted=page.waitForResponse(response=>response.request().method()==='POST'&&/^\/auth\/login_flow\/[A-Za-z0-9]+$/.test(new URL(response.url()).pathname));
  await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();
  assert.equal((await (await submitted).json()).type,'create_entry');
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true,null,{timeout:60000});
  const secondLogins=[];page.on('request',req=>{const pathname=new URL(req.url()).pathname;if(pathname==='/auth/authorize'||pathname.startsWith('/auth/login_flow'))secondLogins.push(pathname);});
  const entry=page.locator('ha-sidebar a[href="/pilotsuite-zone"]');await entry.waitFor();await entry.click();
  const host=page.locator('ps-zone-action').first();await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
  await host.getByRole('button',{name:'3D-Brain',exact:true}).click();
  const operations=()=>requests.filter(req=>req?.type==='pilotsuite_single_action/finite_learning').map(req=>req.operation);
  let popupCount=0;page.on('popup',()=>popupCount++);
  const width=1280;
  await page.setViewportSize({width,height:900});
  const history=host.getByText('Historische Bewegungswege',{exact:true});
  const details=history.locator('..');if(!await details.evaluate(el=>el.open))await history.click();
  await host.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();
  await host.getByRole('combobox',{name:'Habituszone',exact:true}).selectOption(data.pair[0]);
  await host.getByLabel('Zweite Habituszone für den Lernabgleich').selectOption(data.pair[1]);
  const read=host.getByRole('button',{name:'Lernstatus lesen',exact:true});await read.waitFor();
  assert.equal(operations().length,0,'pair selection never reads learning status automatically');
  await read.click();await host.getByText('Keine Lernfreigabe für diese Zuordnung.',{exact:true}).waitFor();
  await host.getByLabel('Lernfreigabe für diese Zuordnung erteilen').check();
  await host.getByRole('button',{name:'Lernfreigabe speichern'}).click();
  await host.getByText('Lernfreigabe vorhanden. Keine automatische Beobachtung.',{exact:true}).waitFor();
  await host.getByRole('button',{name:'15 Minuten Lernbeobachtung starten'}).click();
  await host.getByRole('button',{name:'Beobachtung stoppen'}).waitFor();
  assert.equal(await host.getByText('0 vollständig abgeglichene Beobachtungsfenster.',{exact:true}).count(),1);
  const witness=await ask('observe',row=>row.observed===true,960000);
  assert(witness.seconds>=905);
  assert.deepEqual(operations(),['status','enroll','start']);
  await read.click();
  await host.getByText('1 vollständig abgeglichene Beobachtungsfenster.',{exact:true}).waitFor();
  const proposals=host.getByRole('button',{name:'Vorhandene Regeln und Nachlauf-Helfer prüfen',exact:true});
  await proposals.first().waitFor();assert.equal(await proposals.count(),2);
  const descriptions=await proposals.evaluateAll(nodes=>nodes.map(node=>node.previousElementSibling.textContent));
  assert.equal(descriptions.filter(x=>x.startsWith(data.pair[0]+' → '+data.pair[1]+':')).length,1);
  assert.equal(descriptions.filter(x=>x.startsWith(data.pair[1]+' → '+data.pair[0]+':')).length,1);
  const before=()=>requests.filter(req=>req?.type==='pilotsuite_single_action/scene_difference').length;
  assert.equal(before(),0);
  await proposals.nth(descriptions.findIndex(x=>x.startsWith(data.pair[0]+' → '+data.pair[1]+':'))).click();
  await host.getByRole('heading',{name:'Zonenübergabe · manueller Automationsentwurf'}).waitFor();
  const choose=host.getByRole('button',{name:'Als Übergabeziel prüfen: Route arrival fixture',exact:true});
  await choose.waitFor();assert.equal(before(),0);
  await choose.click();
  const draft=host.getByRole('region',{name:'Übergabe-Automationsentwurf'});await draft.waitFor();
  await draft.getByRole('heading',{name:'Vorhandene Regeln zuerst prüfen'}).waitFor();
  await draft.getByRole('button',{name:'Route existing fixture',exact:true}).waitFor();
  assert.equal(await draft.getByText(/Keine neue Automation vorgeschlagen/).count(),1);
  assert.equal(before(),1);
  const comparison=requests.find(req=>req?.type==='pilotsuite_single_action/scene_difference');
  assert.equal(comparison.anchor,data.pair[1]);assert.equal(comparison.entity,data.scene);
  assert.match(comparison.revision,/^[a-f0-9]{64}$/);
  assert.deepEqual(operations(),['status','enroll','start','status']);
  const audit=await ask('audit-complete',row=>row.audit_complete===true);
  assert.deepEqual(audit,{audit_complete:true,windows:1,proposals:2,services:0});
  assert.equal(popupCount,0);assert.deepEqual(secondLogins,[]);assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
  assert(!requests.some(req=>req?.type==='call_service'||/^pilotsuite_single_action\/(confirm|scene_(?!difference$))/.test(req?.type??'')));
  console.log('PASS genuine native authenticated UI 900s Recorder window, two directional proposals, existing rule/static scene, exact one read-only scene_difference, zero services');
  await page.close();
 }finally{
  if(browser)await browser.close();
  try{child.stdin.write('{"operation":"stop"}\n');child.stdin.end();}catch{}
  let timer;const exited=await Promise.race([childExit,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})]);clearTimeout(timer);
  lines.close();if(!exited){child.kill();throw Error('Disposable Core did not stop cleanly');}
  assert.deepEqual(exited,{code:0,signal:null},'disposable Core shuts down and removes its copied fixture');
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
