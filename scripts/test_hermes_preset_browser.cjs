// Actual canonical app, synthetic HA: explicit Hermes catalogue check, never a provider.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {mkdtemp, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium,webkit} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');
async function run(){
 const dir=await mkdtemp(path.join(tmpdir(),'ps-hermes-preset-'));
 const child=spawn(process.env.PYTHON || 'python3',[path.join(__dirname,'r3_recorder_settings_browser_fixture.py'),dir],
  {env:{...process.env,PILOTSUITE_TEST_UNWIRED_RECORDER:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:path.resolve(__dirname,'../pilotsuite')},stdio:['pipe','pipe','inherit']});
 const exit=once(child,'close');
 const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
 let browser,timer;
 try {
  const item=await Promise.race([lines.next(),new Promise((_,fail)=>timer=setTimeout(()=>fail(Error('App did not start')),12000))]);
  clearTimeout(timer);assert(!item.done);
  const {url}=JSON.parse(item.value),local=new URL(url).origin;
  browser=process.env.PILOTSUITE_BROWSER_ENGINE==='webkit'
   ?await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH})
   :await chromium.launch({executablePath:process.env.PILOTSUITE_CHROMIUM_PATH});
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
   const requests=[];let simulated={status:'denied'};await page.route('**/*',route=>{
     const r=route.request();requests.push([r.method(),r.url()]);
     if(new URL(r.url()).origin!==local)return route.abort();
     if(r.method()==='GET')return route.continue();
     if(r.method()==='POST'&&new URL(r.url()).pathname.endsWith('/api/v1/chat/hermes-models')){
       assert.equal(r.postData(),null);assert.equal(r.headers()['x-pilotsuite-chat'],'1');
       return simulated?route.fulfill({contentType:'application/json',body:JSON.stringify(simulated)}):route.continue();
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
   await button.click();await page.getByText('Verbindungstest nur für bestätigte Administratoren im Ingress.',{exact:true}).waitFor();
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
   await page.reload();await preset.waitFor();assert.equal(await origin.inputValue(),'https://homeassistant.local:8443');
   assert(requests.every(([method,r])=>new URL(r).origin===local&&(method==='GET'||(method==='POST'&&new URL(r).pathname.endsWith('/api/v1/chat/hermes-models')))));
   assert.equal(requests.filter(([method])=>method==='POST').length,5);
   assert(!requests.some(([,r])=>r.includes('/v1/models')||r.includes('fixture.invalid')));
   await page.close();console.log(`${width}: fixed TLS preset, explicit check, denied actor/connected/untrusted outcomes; no automatic or external calls`);
  }
 } finally {
  clearTimeout(timer);await browser?.close();child.stdin.end();const kill=setTimeout(()=>child.kill('SIGKILL'),3000);
  try{await exit;}finally{clearTimeout(kill);await rm(dir,{recursive:true,force:true});}
 }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
