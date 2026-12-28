'use strict';
// Production routes on the disposable App fixture. Theme only: GET, same-origin.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const {mkdtemp,rm,mkdir}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {chromium,webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'..'),output=process.env.PILOTSUITE_SCREENSHOTS;
const palette={light:['#f3f6fb','#fff','#17617e','#6747ae','#135b49','#82430b'],dark:['#0a152c','#111d37','#43e7ff','#d89aff','#a4ebd0','#ffcf8d']};
const names=['--ps-bg','--ps-panel','--ps-accent','--ps-brand-violet','--ps-status-active','--ps-warn'];
const values=(el,n)=>n.map(k=>getComputedStyle(el).getPropertyValue(k).trim().toLowerCase());
(async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'ps-reference-theme-'));
 if(output)await mkdir(output,{recursive:true});
 const child=spawn(process.env.PYTHON||'python',['scripts/r3_recorder_settings_browser_fixture.py',dir],{cwd:root,env:{...process.env,PILOTSUITE_TEST_UNWIRED_RECORDER:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const exit=once(child,'close'),lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
 let browser,terminal;
 try{
  const {value}=await lines.next(),{url}=JSON.parse(value),origin=new URL(url).origin;
  browser=process.env.PILOTSUITE_BROWSER_ENGINE==='webkit'?await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH}):await chromium.launch({executablePath:process.env.PILOTSUITE_CHROMIUM_PATH,args:['--no-sandbox']});
  for(const width of [320,1280])for(const mode of ['light','dark']){
   const page=await browser.newPage({viewport:{width,height:900},colorScheme:mode==='light'?'dark':'light',reducedMotion:'reduce'}),outside=[];
   await page.route('**/*',r=>{if(new URL(r.request().url()).origin!==origin||r.request().method()!=='GET'){outside.push(r.request().url());return r.abort()}return r.continue()});
   await page.addInitScript(theme=>localStorage.setItem('pilotsuite.workspace.v1',JSON.stringify({theme})),mode);
   for(const [route,title] of [['dokumentation','PilotSuite · Dokumentation'],['belege','Belege und Wissen'],['maintenance','Versionen & Speicherpunkte'],['brain','Logikvisualisierung']]){
    await page.goto(new URL(route,url).href);await page.getByRole('heading',{name:title,exact:true}).waitFor();
    await page.waitForFunction(theme=>document.documentElement.dataset.psTheme===theme,mode);
    assert.deepEqual(await page.locator('html').evaluate(values,names),palette[mode]);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${route} ${width} overflow`);
    assert(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme===document.documentElement.dataset.psTheme));
    if(route==='dokumentation'||route==='belege'){
     assert.equal(await page.locator('.ps-reference-brand small').textContent(),'Beyond Smart Home');
     assert(await page.locator('header a').first().evaluate(el=>el.getBoundingClientRect().height>=44));
     assert(await page.locator('main>header').evaluate(el=>getComputedStyle(el).backgroundImage.startsWith('linear-gradient')));
    }
    if(output)await page.screenshot({path:path.join(output,`${route}-${mode}-${width}.png`),fullPage:true});
   }
   assert.deepEqual(outside,[]);await page.close();console.log(`${width} ${mode}: actual Wiki/evidence/maintenance/legacy Brain, exact shared palette and explicit preference, 44px, no overflow or writes`);
  }
  // CSS-only system fallback uses the same canonical dark rules without JS.
  const fallback=await browser.newPage({viewport:{width:320,height:900},colorScheme:'dark',javaScriptEnabled:false});
  await fallback.goto(new URL('dokumentation',url).href);
  assert.deepEqual(await fallback.locator('html').evaluate(values,names),palette.dark);await fallback.close();
 }finally{await browser?.close();child.stdin.end();const kill=setTimeout(()=>child.kill('SIGKILL'),3000);try{terminal=await exit}finally{clearTimeout(kill);await rm(dir,{recursive:true,force:true})}}
 assert.deepEqual(terminal,[0,null]);
 console.log('RETAINED_OWNER_COMPLETE standalone-theme');
})().catch(err=>{console.error(err);process.exitCode=1;});
