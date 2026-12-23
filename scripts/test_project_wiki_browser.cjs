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
   const writes=[];
   await page.route('**/*',route=>{
    const req=route.request();
    if(new URL(req.url()).origin!==new URL(url).origin || req.method()!=='GET'){
     writes.push(req.method()+' '+req.url());return route.abort();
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
   await config.press('Enter');
   const settingsPage=page.getByRole('region',{name:'Einstellungen in PilotSuite'});
   await settingsPage.waitFor();
   assert.deepEqual(await settingsPage.locator('a').allTextContents().then(labels=>labels.slice(0,4)),
    ['Styx','PilotSuite & Updates','Sicherungen','Diagnose']);
   if(!await sidebar.isVisible())await page.getByRole('button',{name:'Menü öffnen',exact:true}).press('Enter');
   const link=sidebar.getByRole('link',{name:'Dokumentation',exact:true});
   const response=page.waitForResponse(r=>r.url()===new URL('dokumentation',url).href&&r.status()===200);
   await link.press('Enter');await response;
   await page.getByRole('heading',{name:'PilotSuite · Dokumentation',exact:true}).waitFor();
   assert.equal(await page.locator('[data-wiki-runtime]').textContent(),version);
   assert.equal(await page.locator('#lieferstand dt').count(),5);
   assert((await page.locator('figure').count())>=4);
   const changelog=page.locator('#aenderungsverlauf');await changelog.locator('summary').click();
   const notes=require('node:fs').readFileSync(path.resolve(__dirname,'../pilotsuite/CHANGELOG.md'),'utf8');
   assert.equal(await changelog.locator('pre').textContent(),notes);
   assert(await changelog.locator('pre').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   const toc=page.getByRole('navigation',{name:'Dokumentation-Inhaltsverzeichnis'});
   await toc.getByRole('link',{name:'Abläufe und Zustände'}).press('Enter');
   assert.equal(new URL(page.url()).hash,'#ablaeufe');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
   await page.getByRole('link',{name:'Zurück zu PilotSuite',exact:true}).press('Enter');
   await page.waitForURL(url);
   await sidebar.waitFor({state:'attached'});
   if(!await sidebar.isVisible())await page.getByRole('button',{name:'Menü öffnen',exact:true}).press('Enter');
   await page.waitForFunction(()=>!document.getElementById('refresh')?.disabled);
   const swagger=sidebar.getByRole('link',{name:'Swagger',exact:true});
   await swagger.press('Enter');
   await page.waitForURL(new URL('swagger',url).href);
   try {await page.locator('.opblock').first().waitFor({timeout:15000});} catch(error){console.error(width,page.url(),await page.locator('#swagger-status').textContent(),await page.locator('.opblock').count());throw error;}
   await page.getByRole('button',{name:'Geprüfte REST-Lesetests'}).press('Enter');
   await page.waitForFunction(()=>document.querySelectorAll('.opblock').length===7);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),'Swagger overflows horizontally');
   await page.getByRole('link',{name:'Zur Projekt-Dokumentation',exact:true}).press('Enter');
   await page.waitForURL(new URL('dokumentation',url).href);
   await page.getByRole('heading',{name:'PilotSuite · Dokumentation',exact:true}).waitFor();
   assert.deepEqual(writes,[]);
   await page.close();
   console.log(width+': internal documentation link, version, flows, return, no writes');
  }
 }finally{
  clearTimeout(timer);await browser?.close();child.stdin.end();
  const kill=setTimeout(()=>child.kill('SIGKILL'),3000);
  try{await done;}finally{clearTimeout(kill);await rm(dir,{recursive:true,force:true});}
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
