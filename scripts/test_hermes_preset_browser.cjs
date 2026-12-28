// Actual canonical app, synthetic HA: explicit Hermes catalogue check, never a provider.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {mkdtemp, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium,webkit} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');
// Observe one real held browser fetch without replacing its response, clock or
// AbortController. The existing nested fixture wrapper still owns the hold.
function installHermesDeadlineProbe(){
 const button=document.getElementById('styx-hermes-test');
 if(!button?.isConnected||window.hermesDeadlineProbe)throw Error('Missing unique Hermes deadline witness');
 const probe=window.hermesDeadlineProbe={clickedAt:null,dispatchedAt:null,abortAt:null,signal:null,abortEvents:0,returned:false,jsonReads:0};
 button.addEventListener('click',event=>{
  if(event.isTrusted===true&&event.target===button)probe.clickedAt=performance.now();
 },{capture:true,once:true});
 const previous=window.fetch;
 window.fetch=async(...args)=>{
  if(args[0]!=='api/v1/chat/hermes-models')return previous(...args);
  window.fetch=previous; // Exactly one observed catalogue request, no fresh interception.
  probe.dispatchedAt=performance.now();probe.signal=args[1]?.signal;
  if(!(probe.signal instanceof AbortSignal)||probe.signal.aborted)throw Error('Missing live Hermes AbortSignal');
  probe.signal.addEventListener('abort',()=>{probe.abortEvents++;probe.abortAt=performance.now();},{once:true});
  const response=await previous(...args);
  const json=response.json;
  const observedJson=function(...args){probe.jsonReads++;return json.apply(this,args);};
  Object.defineProperty(response,'json',{configurable:true,value:observedJson});
  if(Object.getOwnPropertyDescriptor(response,'json')?.value!==observedJson||response.json!==observedJson)throw Error('Missing exact Hermes response observer');
  probe.returned=true;
  return response;
 };
}
function readHermesDeadlineProbe(){
 const p=window.hermesDeadlineProbe;
 return {clickedAt:p.clickedAt,dispatchedAt:p.dispatchedAt,abortAt:p.abortAt,signalPresent:p.signal instanceof AbortSignal,
  aborted:p.signal?.aborted===true,abortEvents:p.abortEvents,returned:p.returned,jsonReads:p.jsonReads,
  releasePending:typeof window.releaseHermes==='function'};
}
async function releaseHermesDeadlineProbe(){
 window.releaseHermes();window.releaseHermes=null;
 // Resolve the inner hold, outer observing fetch and actual listener's fetch
 // continuation in order. A stale decode would synchronously increment jsonReads.
 for(let i=0;i<4;i++)await Promise.resolve();
}
function assertHermesDeadlineProbe(p,phase){
 assert(['pending','expired','released'].includes(phase));
 assert(Number.isFinite(p.clickedAt)&&Number.isFinite(p.dispatchedAt)&&p.dispatchedAt>=p.clickedAt);
 assert.equal(p.signalPresent,true);assert.equal(p.jsonReads,0);
 assert.equal(p.returned,phase==='released');assert.equal(p.releasePending,phase!=='released');
 if(phase==='pending'){
  assert.equal(p.abortAt,null);assert.equal(p.aborted,false);assert.equal(p.abortEvents,0);
 }else{
  assert(Number.isFinite(p.abortAt)&&p.abortAt>=p.dispatchedAt&&p.abortAt-p.clickedAt>=20000,'actual trusted-click deadline elapsed');
  assert.equal(p.aborted,true);assert.equal(p.abortEvents,1);
 }
}
async function run(){
 const dir=await mkdtemp(path.join(tmpdir(),'ps-hermes-preset-'));
 const actualDenied=process.env.PILOTSUITE_TEST_HERMES_DENIED_ROUTE==='1';
 const child=spawn(process.env.PYTHON || 'python3',[path.join(__dirname,'r3_recorder_settings_browser_fixture.py'),dir],
  {env:{...process.env,PILOTSUITE_TEST_UNWIRED_RECORDER:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:path.resolve(__dirname,'../pilotsuite')},stdio:['pipe','pipe','inherit']});
 const exit=once(child,'close');
 const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
 let browser,timer,terminal;
 try {
  const item=await Promise.race([lines.next(),new Promise((_,fail)=>timer=setTimeout(()=>fail(Error('App did not start')),12000))]);
  clearTimeout(timer);assert(!item.done);
  const {url}=JSON.parse(item.value),local=new URL(url).origin;
  browser=process.env.PILOTSUITE_BROWSER_ENGINE==='webkit'
   ?await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH})
   :await chromium.launch({executablePath:process.env.PILOTSUITE_CHROMIUM_PATH});
  let realDenialCount=0;
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
   const requests=[];let simulated=actualDenied?null:{status:'denied'},httpStatus=200;await page.route('**/*',route=>{
     const r=route.request();requests.push([r.method(),r.url()]);
     if(new URL(r.url()).origin!==local)return route.abort();
     if(r.method()==='GET')return route.continue();
     if(r.method()==='POST'&&new URL(r.url()).pathname.endsWith('/api/v1/chat/hermes-models')){
       assert.equal(r.postData(),null);assert.equal(r.headers()['x-pilotsuite-chat'],'1');
       if(!simulated&&actualDenied){
         const headers=r.headers();assert.equal(headers['x-remote-user-id'],undefined);assert.equal(headers['x-remote-user-groups'],undefined);assert.equal(headers.authorization,undefined);
       }
       return simulated?route.fulfill({status:httpStatus,contentType:'application/json',body:JSON.stringify(simulated)}):route.continue();
     }
     return route.abort();
   });
   await page.goto(new URL('chat#styx-settings',url).href);
   const preset=page.getByRole('region',{name:'Hermes Agent (lokal) · OpenAI-kompatibel'});
   await preset.waitFor();
   const origin=preset.getByLabel('Hermes HTTPS-Adresse'),key=preset.getByLabel('Hermes API-Passwort (in HA-Konfiguration)');
   assert.equal(await origin.inputValue(),'https://homeassistant.local:8443');
   assert.equal(await key.inputValue(),'');assert(await key.isDisabled());
   const manual=preset.getByRole("button",{name:"Manuelle Hermes-Nachricht senden"});
   assert(await manual.isDisabled());
   await preset.getByText(/Passwort ausschließlich unter Home Assistant.*Hermes \(lokal\) · API-Passwort/).waitFor();
   await preset.getByText(/Manuelle Hermes-Nachrichten sind noch nicht freigegeben/).waitFor();
   await preset.getByText(/Kein gültiger separater Hermes-Anschluss in der App-Konfiguration bestätigt/).waitFor();
   await preset.getByText(/Auch eine erfolgreiche Modellliste ist kein Chat-Test/).waitFor();
   assert.equal(await origin.getAttribute('readonly'),'');
   assert.equal(await origin.inputValue(),'https://homeassistant.local:8443');
   assert(!requests.some(([method])=>method==='POST'));
   const button=preset.getByRole('button',{name:'Modellliste testen',exact:true});
   const realDenied=actualDenied?page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).origin===local&&new URL(r.url()).pathname==='/api/v1/chat/hermes-models'):null;
   await button.click();
   if(realDenied){
    const reply=await realDenied;assert.equal(reply.status(),403);assert.deepEqual(await reply.json(),{status:'denied'});
    assert.equal(reply.headers()['cache-control'],'no-store');realDenialCount++;
   }
   await page.getByText('Verbindungstest nur für bestätigte Administratoren im Ingress.',{exact:true}).waitFor();
   assert(await manual.isDisabled());assert.equal(await key.inputValue(),'');assert(await key.isDisabled());
   simulated={status:'connected',model_count:2};
   await button.click();await page.getByText('Modellliste bestätigt: 2 Modelle. Kein Chat getestet.',{exact:true}).waitFor();
   simulated={status:'connected',model_count:0};
   await button.click();await page.getByText('Modellliste erreichbar, aber kein Modell verfügbar. Kein Chat getestet.',{exact:true}).waitFor();
   assert(await manual.isDisabled());
   simulated={status:'tls_untrusted'};
   await button.click();await page.getByText('HTTPS-Zertifikat oder Hostname nicht bestätigt. Vertrauenswürdige Hermes-CA in der App-Konfiguration eintragen oder Zertifikat korrigieren.',{exact:true}).waitFor();
   simulated={status:'invalid_ca'};
   await button.click();await page.getByText('CA-Eintrag ungültig. Nur ein öffentliches CA-Zertifikat im PEM-Format eintragen.',{exact:true}).waitFor();
   assert.equal(await key.inputValue(),'');
   assert.equal(requests.filter(([method])=>method==='POST').length,5);
   assert.equal(await page.locator('#styx-primary-provider option[value="hermes"]').count(),0);
   assert.equal(await page.locator('#styx-fallback-provider option[value="hermes"]').count(),0);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
   // Delay delivery of an actual routed synthetic response to the page even
   // if abort is called after the network response; no real provider is used.
   await page.evaluate(()=>{
     const fetchReal=window.fetch;
     window.fetch=async(...args)=>{
       const response=await fetchReal(...args);
       if(String(args[0]).endsWith('/api/v1/chat/hermes-models')||String(args[0])==='api/v1/chat/hermes-models'){
         if(window.holdHermes){window.holdHermes=false;await new Promise(resolve=>window.releaseHermes=resolve);}
       }
       return response;
     };
   });
   const neutral=()=>preset.getByText(/Kein gültiger separater Hermes-Anschluss in der App-Konfiguration bestätigt/).waitFor();
   const held=async(count=2)=>{
     simulated={status:'connected',model_count:count};
     await page.evaluate(()=>{window.releaseHermes=null;window.holdHermes=true;});
     await button.click();await page.waitForFunction(()=>typeof window.releaseHermes==='function');
   };
   const release=()=>page.evaluate(()=>{window.releaseHermes();window.releaseHermes=null;});
   const beforeLifecycle=requests.filter(([method])=>method==='POST').length;
   await held();await page.getByRole('link',{name:'Zurück zum Chat'}).click();
   await page.getByRole('link',{name:'Styx-Einstellungen'}).click();await preset.waitFor();
   await release();await neutral();assert(await button.isEnabled());
   assert.equal(requests.filter(([method])=>method==='POST').length,beforeLifecycle+1);
   await held();await page.evaluate(()=>{
     Object.defineProperty(document,'hidden',{configurable:true,value:true});
     document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;
     document.dispatchEvent(new Event('visibilitychange'));
   });await release();await neutral();assert(await button.isEnabled());
   await held();await page.evaluate(()=>{window.dispatchEvent(new Event('pagehide'));window.dispatchEvent(new Event('pageshow'));});
   await release();await neutral();assert(await button.isEnabled());
   assert.equal(requests.filter(([method])=>method==='POST').length,beforeLifecycle+3);
   httpStatus=403;simulated={status:'connected',model_count:2};
   await button.click();await preset.getByText('Verbindung nicht bestätigt. HTTPS-Zertifikat und Anschluss prüfen.',{exact:true}).waitFor();
   httpStatus=403;simulated={status:'authority_unavailable'};
   await button.click();await preset.getByText('Aktuelle Administratorberechtigung oder geprüfte Home-Assistant-Version nicht bestätigt.',{exact:true}).waitFor();
   httpStatus=200;simulated={status:'connected',model_count:2,unexpected:'ignored'};
   await button.click();await preset.getByText('Verbindung nicht bestätigt. HTTPS-Zertifikat und Anschluss prüfen.',{exact:true}).waitFor();
   simulated={status:'connected',model_count:2};
   await button.click();await preset.getByText('Modellliste bestätigt: 2 Modelle. Kein Chat getestet.',{exact:true}).waitFor();
   assert(await manual.isDisabled());assert.equal(await key.inputValue(),'');
   assert.equal(requests.filter(([method])=>method==='POST').length,beforeLifecycle+7);
   // One compact viewport is sufficient for the unchanged JS deadline;
   // preserve every preceding 1280/320 case and avoid two real 20-second waits.
   if(width===320){
    const beforeDeadline=requests.filter(([method])=>method==='POST').length;
    await page.evaluate(installHermesDeadlineProbe);
    await held(7);
    assert(await preset.getByText('Administrator und Hermes-Modellliste werden geprüft …',{exact:true}).isVisible());
    assert(await button.isDisabled());
    assertHermesDeadlineProbe(await page.evaluate(readHermesDeadlineProbe),'pending');
    assert.equal(requests.filter(([method])=>method==='POST').length,beforeDeadline+1);
    const timeoutNote=preset.getByText('Zeitlimit beim Prüfen. Modellliste nicht bestätigt. Keine automatische Wiederholung.',{exact:true});
    await timeoutNote.waitFor();
    assert(await button.isEnabled());
    assertHermesDeadlineProbe(await page.evaluate(readHermesDeadlineProbe),'expired');
    assert.equal(requests.filter(([method])=>method==='POST').length,beforeDeadline+1);
    await page.evaluate(releaseHermesDeadlineProbe);
    assert(await timeoutNote.isVisible());assert(await button.isEnabled());
    assertHermesDeadlineProbe(await page.evaluate(readHermesDeadlineProbe),'released');
    assert.equal(requests.filter(([method])=>method==='POST').length,beforeDeadline+1);
    simulated={status:'connected',model_count:3};
    await button.click();
    await preset.getByText('Modellliste bestätigt: 3 Modelle. Kein Chat getestet.',{exact:true}).waitFor();
    assert(await button.isEnabled());assert(await manual.isDisabled());assert.equal(await key.inputValue(),'');
    assertHermesDeadlineProbe(await page.evaluate(readHermesDeadlineProbe),'released');
    assert.equal(requests.filter(([method])=>method==='POST').length,beforeDeadline+2);
    console.log('320: actual browser catalogue deadline, held synthetic response retired, explicit fresh count, no automatic retry');
   }
   await page.reload();await preset.waitFor();assert.equal(await origin.inputValue(),'https://homeassistant.local:8443');
   assert(requests.every(([method,r])=>new URL(r).origin===local&&(method==='GET'||(method==='POST'&&new URL(r).pathname.endsWith('/api/v1/chat/hermes-models')))));
   assert.equal(requests.filter(([method])=>method==='POST').length,beforeLifecycle+7+(width===320?2:0));
   assert(!requests.some(([,r])=>r.includes('/v1/models')||r.includes('fixture.invalid')));
   if(actualDenied){
    child.stdin.write('snapshot\n');let snapshotTimer;
    try{
     const item=await Promise.race([lines.next(),new Promise((_,fail)=>snapshotTimer=setTimeout(()=>fail(Error('Missing denial ledger')),10000))]);
     assert(!item.done);const ledger=JSON.parse(item.value);
     assert.deepEqual(ledger.writes,Array.from({length:realDenialCount},()=>({method:'POST',path:'/api/v1/chat/hermes-models',status:403})));
     assert.deepEqual(ledger.ha_writes,[]);
     console.log(`${width}: real canonical no-actor HTTP403 no-store, exact one deliberate endpoint request, zero HA fixture writes; remaining responses synthetic`);
    }finally{clearTimeout(snapshotTimer);}
   }
   await page.close();console.log(`${width}: fixed TLS preset, explicit check, denied actor/connected/untrusted outcomes; no automatic or external calls`);
  }
 } finally {
  clearTimeout(timer);await browser?.close();child.stdin.end();const kill=setTimeout(()=>child.kill('SIGKILL'),3000);
  try{terminal=await exit;}finally{clearTimeout(kill);await rm(dir,{recursive:true,force:true});}
 }
 assert.deepEqual(terminal,[0,null]);
 console.log('RETAINED_OWNER_COMPLETE hermes-preset-gated');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
