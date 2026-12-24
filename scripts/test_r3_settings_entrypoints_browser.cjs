// Canonical Ingress app and local SQLite; only Home Assistant responses are synthetic.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {mkdtemp, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium,webkit} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

async function run(){
 const dir=await mkdtemp(path.join(tmpdir(),'ps-r3-settings-'));
 const child=spawn(process.env.PYTHON || 'python3',[path.join(__dirname,'r3_recorder_settings_browser_fixture.py'),dir],
  {env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:path.resolve(__dirname,'../pilotsuite')},stdio:['pipe','pipe','inherit']});
 const exit=once(child,'close');
 const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
 let browser,timer;
 try {
  const item=await Promise.race([lines.next(),new Promise((_,fail)=>timer=setTimeout(()=>fail(Error('App did not start')),12000))]);
  clearTimeout(timer);
  assert(!item.done,'fixture did not start');
  const {url}=JSON.parse(item.value);
  const local=new URL(url).origin;
  browser=process.env.PILOTSUITE_BROWSER_ENGINE==='webkit'
   ?await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH})
   :await chromium.launch({executablePath:process.env.PILOTSUITE_CHROMIUM_PATH});
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
   page.setDefaultTimeout(7500);
   page.on('pageerror',error=>console.error('pageerror:',error));
   const actions=[],outside=[];
   await page.route('**/*',route=>{
    const req=route.request();
    if(new URL(req.url()).origin!==local){outside.push(new URL(req.url()).origin);return route.abort();}
    if(req.method()!=='GET'){actions.push(req.method()+' '+new URL(req.url()).pathname);return route.abort();}
    return route.continue();
   });
   async function settings(){
    await page.goto(url+'#ps-config');
    const section=page.getByRole('region',{name:'Einstellungen in PilotSuite'});
    await section.waitFor();
    assert.equal(await section.locator('li').first().locator('summary').textContent(),'Habitus-Engine');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
    return section;
   }
   for(const [name,target,id] of [
    ['Styx','chat#styx-settings','#styx-settings-heading'],
    ['PilotSuite & Updates','maintenance#maintenance-updates','#maintenance-updates'],
    ['Sicherungen','maintenance#maintenance-backups','#maintenance-backups'],
    ['Diagnose','maintenance','#maintenance-updates'],
   ]){
    const section=await settings();
    const entry=section.getByRole('link',{name,exact:true});
    await entry.focus();
    assert(await entry.evaluate(el=>document.activeElement===el));
    const originRoute=page.url();
    await entry.press('Enter');
    if(target.startsWith('maintenance#')){
     const modal=page.locator('main section.ps-app-utility-in-flow'),frame=page.frameLocator('iframe.ps-app-utility-frame');
     await modal.waitFor();await frame.locator(id).waitFor({state:'attached'});
     assert.equal(await modal.getAttribute('aria-label'),'Diagnose');
     assert.equal(await page.locator('dialog.ps-app-utility').count(),0);
     assert(await modal.evaluate(el=>el.parentElement.localName==='main'&&!el.closest('dialog')));
     assert.equal(await frame.locator('html').evaluate(el=>el.ownerDocument.location.href),new URL(target,url).href);
     assert.equal(page.url(),originRoute,'maintenance section opens in the existing App');
     await modal.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).press('Enter');
     await modal.waitFor({state:'detached'});
     assert.equal(page.url(),originRoute);
     assert(await entry.evaluate(el=>document.activeElement===el),'same settings entry restored');
    }else{
     await page.waitForFunction(expected=>location.href===expected,new URL(target,url).href);
     await page.locator(id).waitFor({state:'attached'});
    }
   }
   const report=await settings();
   await report.getByText('Habitus-Engine',{exact:true}).press('Enter');
   const unwired=process.env.PILOTSUITE_TEST_UNWIRED_RECORDER==='1';
   const runtimeReply=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/api/v1/status')&&r.status()===200);
   await report.getByRole('button',{name:'Lernstatus prüfen'}).press('Enter');
   await runtimeReply;
   await report.getByText('Live-Erfassung nicht bereit: Verbindung oder aktueller Zustand fehlt.',{exact:true}).waitFor();
   await report.getByText(unwired?'Historische Lichtauswertung: Recorder-Quelle noch nicht angebunden.':'Historische Lichtauswertung: Quelle konfiguriert; Befunde separat lesen.',{exact:true}).waitFor();
   const requestReport=report.getByRole('button',{name:'Lokale Lichtbefunde lesen'});
   const reply=code=>page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/api/v1/habitus-light-review')&&r.status()===code);
   let pending=reply(503);await requestReport.press('Enter');await pending;
   await report.getByText('Lichtbefunde derzeit nicht verfügbar. Es wurde nichts geändert.',{exact:true}).waitFor();
   assert.equal(await report.getByText('light.fixture',{exact:true}).count(),0);
   if(!unwired){
   pending=reply(200);await requestReport.press('Enter');await pending;
   await report.getByText('light.fixture',{exact:true}).waitFor();
   assert.match(await report.innerText(),/Manuell ergänzt: 0/);
   assert.match(await report.innerText(),/Nicht ergänzt: 0/);
   assert.match(await report.innerText(),/Unklar: 1/);
   assert.match(await report.innerText(),/Unabhängig abgedeckte Beobachtungen: 0/);
   assert.match(await report.innerText(),/Kein Vorschlag/);
   }
   assert.deepEqual(actions,[],'settings navigation does not submit changes');
   assert.deepEqual(outside,[],'settings navigation does not contact a provider');
   await page.close();
   console.log(width+': canonical settings links open via keyboard; no writes or provider calls');
  }
 } finally {
  clearTimeout(timer);
  await browser?.close();
  child.stdin.end();
  const kill=setTimeout(()=>child.kill('SIGKILL'),3000);
  try{await exit;}finally{clearTimeout(kill);await rm(dir,{recursive:true,force:true});}
 }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
