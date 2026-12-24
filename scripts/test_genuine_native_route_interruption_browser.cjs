/* Genuine isolated Core frontend with normal native login/entry and Recorder control.
 * No generated evidence/accelerated clock; production gate remains false. */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {spawn}=require('node:child_process'),readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
(async()=>{
 const version=process.env.PILOTSUITE_EXPECTED_CORE||'2026.12.3';
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'check_core_native_motion_pair_registration.py'),'--expected-core',version,'--browser-probe'],{stdio:['pipe','pipe','inherit']});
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
 const ask=(operation,predicate)=>{const pending=receive(predicate);child.stdin.write(JSON.stringify({operation})+'\n');return pending;};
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
  for(const width of [320,1280]){
   await page.setViewportSize({width,height:900});
   const history=host.getByText('Historische Bewegungswege',{exact:true});
   const details=history.locator('..');if(!await details.evaluate(el=>el.open))await history.click();
   await host.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();
   await host.getByRole('combobox',{name:'Habituszone',exact:true}).selectOption(data.pair[0]);
   const peer=host.getByLabel('Zweite Habituszone für den Lernabgleich');await peer.selectOption(data.pair[1]);
   const read=host.getByRole('button',{name:'Lernstatus lesen',exact:true});
   await read.waitFor();const before=operations().length;assert.equal(before,width===320?0:5,'opening/choosing pair never reads learning status automatically');
   await read.click();await host.getByText('Keine Lernfreigabe für diese Zuordnung.',{exact:true}).waitFor();
   await host.getByLabel('Lernfreigabe für diese Zuordnung erteilen').check();
   await host.getByRole('button',{name:'Lernfreigabe speichern'}).click();
   // Re-enrollment after a failed observation must preserve that failure
   // until the next deliberate Start; it cannot re-label it as a valid report.
   await host.getByText(width===320?'Lernfreigabe vorhanden. Keine automatische Beobachtung.':'Beobachtung konnte nicht vollständig abgeglichen werden. Keine neue Lernsumme gespeichert.',{exact:true}).waitFor();
   const start=host.getByRole('button',{name:'15 Minuten Lernbeobachtung starten'}),stop=host.getByRole('button',{name:'Beobachtung stoppen'});
   await start.click();await stop.waitFor({state:'visible'});
   assert.equal(await host.getByText('0 vollständig abgeglichene Beobachtungsfenster.',{exact:true}).count(),1);
   const interrupted=await ask('interrupt',row=>row.interrupted===true);assert(interrupted.recorder_enabled);
   assert.deepEqual(operations().slice(before),['status','enroll','start'],'Recorder control does not trigger a new finite read');
   await read.click();await host.getByText('Beobachtung konnte nicht vollständig abgeglichen werden. Keine neue Lernsumme gespeichert.',{exact:true}).waitFor();
   assert.equal(await stop.isVisible(),false);assert(await start.isVisible()&&await start.isEnabled());
   assert.equal(await host.getByText('0 vollständig abgeglichene Beobachtungsfenster.',{exact:true}).count(),1);
   assert.equal(await host.getByText(/passende Folgen/).count(),0);
   await host.getByRole('button',{name:'Lernfreigabe widerrufen'}).click();
   await host.getByText('Keine Lernfreigabe für diese Zuordnung.',{exact:true}).waitFor();
   assert.equal(await start.isVisible(),false);assert.equal(await stop.isVisible(),false);
   assert.deepEqual(operations().slice(before),['status','enroll','start','status','revoke']);
   const audit=await ask('audit',row=>row.audit===true);
   assert.deepEqual(audit,{audit:true,windows:0,enrolled:false,review:null,recorder_controls:width===320?2:4,other_services:0});
   assert.equal(popupCount,0);assert.deepEqual(secondLogins,[]);assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
   assert(!requests.some(req=>req?.type==='call_service'||/^pilotsuite_single_action\/(confirm|scene_)/.test(req?.type??'')));
   console.log('PASS genuine Core '+version+' '+width+'px native Wegkarte: deliberate pair status/enroll/start, actual Recorder disable+enable interrupted, no new aggregate, stop hidden, restart available, revoke, no device action');
  }
  await page.close();
 }finally{
  if(browser)await browser.close();
  try{child.stdin.write('{"operation":"stop"}\n');child.stdin.end();}catch{}
  let timer;const exited=await Promise.race([childExit,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})]);clearTimeout(timer);
  lines.close();if(!exited){child.kill();throw Error('Disposable Core did not stop cleanly');}
  assert.deepEqual(exited,{code:0,signal:null},'disposable Core shuts down and removes its copied fixture');
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
