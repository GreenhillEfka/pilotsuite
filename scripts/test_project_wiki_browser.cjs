const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {chromium,webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'ps-project-wiki-'));
 const child=spawn(process.env.PYTHON||'python3',[path.join(__dirname,'zone_workspace_browser_fixture.py'),dir],
  {env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:path.resolve(__dirname,'../pilotsuite')},stdio:['pipe','pipe','inherit']});
 const done=once(child,'close');
 const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
 let browser,timer;
 try{
  const {value}=await Promise.race([lines.next(),new Promise((_,no)=>timer=setTimeout(()=>no(Error('Fixture startup')),12000))]);
  clearTimeout(timer);
  const {url}=JSON.parse(value);
  const wk=process.env.PILOTSUITE_BROWSER_ENGINE==='webkit';
  browser=await (wk?webkit:chromium).launch({executablePath:wk?process.env.PILOTSUITE_WEBKIT_PATH:process.env.PILOTSUITE_CHROMIUM});
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:900}});
   page.setDefaultTimeout(7500);
   const writes=[],utilityDocuments=[];
   // Deliberately keep the existing initial selection GET in flight.
   // This is a read, not an unsaved change: the real keyboard Settings
   // intent must survive exactly this ordering, without a second click.
   let initialReadHeld=false,releaseInitialRead;
   const initialReadGate=new Promise(resolve=>releaseInitialRead=resolve);
   await page.route('**/*',async route=>{
    const req=route.request();
    const requestUrl=new URL(req.url());
    if(requestUrl.origin===new URL(url).origin&&req.resourceType()==='document'&&
       ['dokumentation','swagger'].some(name=>requestUrl.pathname===new URL(name,url).pathname))utilityDocuments.push(requestUrl.pathname);
    if(new URL(req.url()).origin!==new URL(url).origin || req.method()!=='GET'){
     writes.push(req.method()+' '+req.url());return route.abort();
    }
    if(!initialReadHeld&&requestUrl.pathname.startsWith('/api/v1/selections/')){
     initialReadHeld=true;await initialReadGate;
    }
    return route.continue();
   });
   await page.goto(url);
   const version=await page.locator('#app-installed-version').textContent();
   const sidebar=page.locator('#ps-sidebar');
   await sidebar.waitFor({state:'attached'});
   if(!await sidebar.isVisible())await page.getByRole('button',{name:'Menü öffnen',exact:true}).press('Enter');
   const settings=sidebar.getByText('Einstellungen',{exact:true});
   const config=sidebar.getByRole('link',{name:'PilotSuite & Verbindung',exact:true});
   if(!await config.isVisible())await settings.press('Enter');
   await page.waitForFunction(()=>selectionReadActive===true&&selectionBusy===true&&!selectionDraft?.dirty);
   assert(initialReadHeld,'the real initial inventory read is pending');
   const settingsPage=page.getByRole('region',{name:'Einstellungen in PilotSuite'});
   try {
    await config.press('Enter');
    assert.equal(await page.locator('#ps-notice').textContent(),'Zonenbestand wird gelesen. Einstellungen werden danach geöffnet.');
    assert.equal(await settingsPage.isVisible(),false,'the existing dirty/write gate remains active until the actual read completes');
   } finally {releaseInitialRead();}
   await settingsPage.waitFor();
   assert.deepEqual(await settingsPage.locator('a').allTextContents().then(labels=>labels.slice(0,4)),
    ['Styx','PilotSuite & Updates','Sicherungen','Diagnose']);
   if(!await sidebar.isVisible())await page.getByRole('button',{name:'Menü öffnen',exact:true}).press('Enter');
   const appRoute=page.url();
   const link=sidebar.getByRole('link',{name:'Dokumentation',exact:true});
   const response=page.waitForResponse(r=>r.url()===new URL('dokumentation',url).href&&r.status()===200);
   await link.press('Enter');await response;
   const modal=page.locator('dialog.ps-app-utility');
   const frame=page.frameLocator('iframe.ps-app-utility-frame');
   await frame.getByRole('heading',{name:'PilotSuite · Dokumentation',exact:true}).waitFor();
   assert.equal(await modal.getAttribute('aria-label'),'Dokumentation');
   assert.equal(page.url(),appRoute,'Wiki must stay in the App document');
   assert.equal(await frame.locator('[data-wiki-runtime]').textContent(),version);
   assert.equal(await frame.locator('#lieferstand dt').count(),5);
   assert((await frame.locator('figure').count())>=4);
   const changelog=frame.locator('#aenderungsverlauf');
   const release=changelog.getByLabel('Version auswählen');
   const notes=require('node:fs').readFileSync(path.resolve(__dirname,'../pilotsuite/CHANGELOG.md'),'utf8');
   const versions=[...notes.matchAll(/^## \[(\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?)\] - \d{4}-\d{2}-\d{2}$/gm)].map(item=>item[1]);
   assert.equal(await release.inputValue(),versions[0]);
   assert.deepEqual(await release.locator('option').evaluateAll(options=>options.map(option=>option.value)),versions);
   assert(await release.evaluate(el=>el.getBoundingClientRect().height>=44));
   await release.focus();await release.selectOption('0.1.0-alpha.31');
   assert(await release.evaluate(el=>el.ownerDocument.activeElement===el));
   const entry=notes.match(/^## \[0\.1\.0-alpha\.31\] - [^\n]+\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
   const reading=changelog.locator('[data-ps-release-notes]');
   assert.equal(await reading.textContent(),entry[1].trim());
   assert(await reading.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert.deepEqual(await release.evaluate(el=>el.ownerDocument.defaultView.performance.getEntriesByType('resource')
     .map(entry=>new URL(entry.name).pathname.split('/').pop()).sort()),
    ['appearance.js','styles.css','workspace-model.js'],'picker must not fetch another asset or data document');
   await changelog.locator('summary').click();
   assert(notes.includes('## [0.1.0-alpha.31]'));
   assert.equal(await changelog.locator('pre').textContent(),notes);
   assert(await changelog.locator('pre').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   const toc=frame.getByRole('navigation',{name:'Dokumentation-Inhaltsverzeichnis'});
   await toc.getByRole('link',{name:'Abläufe und Zustände'}).press('Enter');
   assert(await frame.locator('#ablaeufe').evaluate(el=>el.ownerDocument.activeElement===el),'local jump focuses the exact section');
   assert.equal(page.url(),appRoute,'local Wiki jump must not add a top-level navigation');
   assert(await frame.locator('html').evaluate(el=>el.scrollWidth <= el.ownerDocument.defaultView.innerWidth+1));
   await frame.getByRole('link',{name:'Zurück zu PilotSuite',exact:true}).press('Enter');
   await modal.waitFor({state:'detached'});
   assert.equal(page.url(),appRoute);
   await sidebar.waitFor({state:'attached'});
   if(!await sidebar.isVisible())await page.getByRole('button',{name:'Menü öffnen',exact:true}).press('Enter');
   await page.waitForFunction(()=>!document.getElementById('refresh')?.disabled);
   const swagger=sidebar.getByRole('link',{name:'Swagger',exact:true});
   await swagger.press('Enter');
   await modal.waitFor();
   try {await frame.locator('.opblock').first().waitFor({timeout:15000});} catch(error){console.error(width,page.url(),await frame.locator('#swagger-status').textContent(),await frame.locator('.opblock').count());throw error;}
   assert.equal(await modal.getAttribute('aria-label'),'Swagger');
   await frame.getByRole('button',{name:'Geprüfte REST-Lesetests'}).press('Enter');
   await page.waitForFunction(()=>document.querySelector('iframe.ps-app-utility-frame')?.contentDocument?.querySelectorAll('.opblock').length===7);
   assert(await frame.locator('html').evaluate(el=>el.scrollWidth <= el.ownerDocument.defaultView.innerWidth+1),'Swagger overflows horizontally');
   await frame.getByRole('link',{name:'Zur Projekt-Dokumentation',exact:true}).press('Enter');
   await frame.getByRole('heading',{name:'PilotSuite · Dokumentation',exact:true}).waitFor();
   assert.equal(await modal.getAttribute('aria-label'),'Dokumentation');
   assert.equal(page.url(),appRoute,'peer utility must stay in the same App');
   await modal.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).press('Enter');
   await modal.waitFor({state:'detached'});
   assert.equal(page.url(),appRoute);
   assert.deepEqual(writes,[]);
   assert.deepEqual(utilityDocuments,['dokumentation','swagger','dokumentation'].map(name=>new URL(name,url).pathname));
   await page.close();
   console.log(width+': internal documentation link, version, flows, return, no writes');
  }
 }finally{
  clearTimeout(timer);await browser?.close();child.stdin.end();
  const kill=setTimeout(()=>child.kill('SIGKILL'),3000);
  try{await done;}finally{clearTimeout(kill);await rm(dir,{recursive:true,force:true});}
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
