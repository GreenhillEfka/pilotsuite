'use strict';
// Actual packaged local App, no HA credentials or service invocation.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {spawn}=require('node:child_process'),readline=require('node:readline'),{once}=require('node:events');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-utility-root-'));
 const child=spawn(process.env.PYTHON||'python',['scripts/stock_entry_browser_fixture.py',tmp,'empty'],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const exit=once(child,'close');exit.catch(()=>{}); // Await the original promise at cleanup.
 let browser,terminal;
 try{
  const data=await new Promise((ok,fail)=>{const timeout=setTimeout(()=>fail(Error('Disposable fixture timeout')),15000);child.once('exit',code=>{clearTimeout(timeout);fail(Error('fixture exit '+code));});readline.createInterface({input:child.stdout}).on('line',line=>{if(line.startsWith('{"workspace"')){clearTimeout(timeout);ok(JSON.parse(line));}});});
  const base=new URL(data.root);browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const width of [320,1280]){
   const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();page.setDefaultTimeout(7500);
   const writes=[];await page.route('**/*',route=>{const req=route.request();if(new URL(req.url()).origin!==base.origin)return route.abort();if(req.method()!=='GET'){writes.push(req.method());return route.abort();}return route.continue();});
   await page.goto(base.href);await page.locator('body.ps-workspace-ready').waitFor();
   const sidebar=page.locator('#ps-sidebar'),menu=page.locator('.ps-menu-toggle');
   const closeMenu=sidebar.getByRole('button',{name:'Menü schließen',exact:true});
   await menu.evaluate(el=>{window.psMenuControlIdentity=el;});
   const assertMenu=async open=>{
    assert.equal(await menu.count(),1);
    assert.deepEqual(await menu.evaluate(el=>({same:window.psMenuControlIdentity===el,inside:el.parentElement?.id==='ps-sidebar',
      first:el.parentElement?.firstElementChild===el,header:!!el.closest('.topbar'),control:el.getAttribute('aria-controls'),
      expanded:el.getAttribute('aria-expanded'),closeClass:el.classList.contains('ps-menu-close'),hit:el.getBoundingClientRect().height>=44})),
      {same:true,inside:open,first:true,header:!open,control:'ps-sidebar',expanded:String(open),closeClass:open,hit:true});
    assert.equal(await page.getByRole('button',{name:'Menü schließen',exact:true}).count(),open?1:0);
    assert.equal(await page.getByRole('button',{name:'Menü öffnen',exact:true}).count(),open?0:1);
   };
   await assertMenu(await sidebar.isVisible());
   if(await sidebar.isVisible())await closeMenu.click();
   await assertMenu(false);
   await menu.focus();await menu.press('Enter');await sidebar.waitFor();
   await assertMenu(true);
   assert.equal(await closeMenu.evaluate(el=>el===document.activeElement),true,
    'opening the menu by keyboard enters the sidebar so Tab reaches its links');
   await page.keyboard.press('Tab');
   assert.equal(await sidebar.evaluate(el=>el.contains(document.activeElement)),true);
   if(process.env.PILOTSUITE_VISUAL_SCREENSHOTS)
    await sidebar.screenshot({path:path.join(process.env.PILOTSUITE_VISUAL_SCREENSHOTS,'stage3-sidebar-'+width+'.png')});
   await page.keyboard.press('Escape');
   assert.equal(await sidebar.isVisible(),false);
   assert.equal(await menu.evaluate(el=>el===document.activeElement),true);
   await assertMenu(false);
   const showMenu=async()=>{if(!await sidebar.isVisible())await menu.click();};
   const original=page.url();
   for(const [caption,title,route] of [['Styx','Styx','chat'],['Diagnose','Diagnose','maintenance'],['Dokumentation','Dokumentation','dokumentation'],['Änderungsverlauf','Dokumentation','dokumentation#aenderungsverlauf'],['Swagger','Swagger','swagger']]){
    await showMenu();const link=sidebar.getByRole('link',{name:caption,exact:true});await link.click();
    const modal=page.getByRole(caption==='Diagnose'?'region':'dialog',{name:title,exact:true});await modal.waitFor();
    if(caption==='Diagnose'){assert.equal(await page.locator('dialog.ps-app-utility').count(),0);assert(await modal.evaluate(el=>el.parentElement.localName==='main'&&!el.closest('dialog')));await showMenu();assert(await sidebar.isVisible());if(width<800)await closeMenu.click();}
    assert.equal(new URL(await modal.locator('iframe').getAttribute('src'),base).href,new URL(route,base).href);
    assert.equal(page.url(),original);assert.equal(context.pages().length,1);
    if(caption==='Dokumentation'){
     const handbook=modal.frameLocator('iframe');await handbook.getByRole('heading',{name:'Schnellstart',exact:true}).waitFor();
     for(const label of ['Verbindung, Anmeldung und Versionen','3D-Brain, Mini-Brain und Suche','Geräte und Sensoren bedienen','Hilfe bei fehlenden Funktionen'])
      await handbook.getByRole('heading',{name:label,exact:true}).waitFor();
     assert.equal(await handbook.locator('#lieferstand dt').count(),5);
     assert(await handbook.locator('body').evaluate(el=>el.ownerDocument.documentElement.scrollWidth<=el.ownerDocument.defaultView.innerWidth+1));
     assert(await handbook.locator('nav a').evaluateAll(nodes=>nodes.every(el=>el.getBoundingClientRect().height>=44)));
     await handbook.getByRole('link',{name:'Hilfe bei fehlenden Funktionen',exact:true}).click();
     assert.equal(page.url(),original);assert.equal(context.pages().length,1);
     await handbook.locator('#aenderungsverlauf summary').click();
     const notes=fs.readFileSync(path.join(root,'pilotsuite/CHANGELOG.md'),'utf8');
     assert.equal(await handbook.locator('#aenderungsverlauf pre').textContent(),notes);
    }
    if(caption==='Änderungsverlauf'){
     const history=modal.frameLocator('iframe').locator('#aenderungsverlauf details');await history.locator('pre').waitFor({state:'visible'});
     assert.equal(await history.locator('pre').textContent(),fs.readFileSync(path.join(root,'pilotsuite/CHANGELOG.md'),'utf8'));
    }
    await modal.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();await modal.waitFor({state:'hidden'});
    const focus=width<800?menu:link;assert(await focus.evaluate(el=>document.activeElement===el));
   }
   // The in-flow maintenance page leaves the navigation usable. Switching
   // utility pages and Browser Back restore the prior embedded page without
   // a second document or a stale visible underlying workspace.
   await showMenu();await sidebar.getByRole('link',{name:'Diagnose',exact:true}).click();
   const diagnosis=page.getByRole('region',{name:'Diagnose',exact:true});await diagnosis.waitFor();
   await showMenu();await sidebar.getByRole('link',{name:'Styx',exact:true}).click();
   await page.getByRole('dialog',{name:'Styx',exact:true}).waitFor();assert.equal(await diagnosis.count(),0);
   await page.goBack();await diagnosis.waitFor();assert.equal(await page.getByRole('dialog',{name:'Styx',exact:true}).count(),0);
   await diagnosis.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();await diagnosis.waitFor({state:'detached'});
   assert.equal(await page.locator('main.ps-maintenance-in-flow').count(),0);
   // Normal route A, Diagnose, different normal hash B, then Back twice.
   await showMenu();await sidebar.getByRole('link',{name:'Habituszonen',exact:true}).click();
   await page.waitForURL('**/#ps-cockpit');
   await showMenu();await sidebar.getByRole('link',{name:'Diagnose',exact:true}).click();await diagnosis.waitFor();
   await showMenu();await sidebar.getByRole('link',{name:'Zonendokumentation',exact:true}).click();
   await page.waitForURL('**/#ps-documentation');await diagnosis.waitFor({state:'detached'});
   await page.goBack();await page.waitForURL('**/#ps-cockpit');await diagnosis.waitFor();
   // Drain the hashchange task rather than accepting a transient visible region.
   await page.waitForFunction(()=>history.state?.psAppUtility==='maintenance'&&document.querySelector('main.ps-maintenance-in-flow'));
   await page.goBack();await diagnosis.waitFor({state:'detached'});
   assert.equal(await page.locator('main.ps-maintenance-in-flow').count(),0);
   assert.equal(new URL(page.url()).hash,'#ps-cockpit');
   await showMenu();assert.equal(await sidebar.getByRole('link',{name:'Habituszonen',exact:true}).getAttribute('aria-current'),'page');
   assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);console.log(width+': actual standalone App utilities preserve one document/page and exact return focus, no writes');await context.close();
  }
 }finally{await browser?.close();child.stdin.end();try{terminal=await exit;}finally{fs.rmSync(tmp,{recursive:true,force:true});}}
 assert.deepEqual(terminal,[0,null]);
 console.log('RETAINED_OWNER_COMPLETE standalone-utility-navigation');
})().catch(err=>{console.error(err);process.exitCode=1;});
