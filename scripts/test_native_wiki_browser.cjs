'use strict';
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
(async()=>{
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'disposable_ha_fixture.py'),
  '--native-browser','--native-sidebar','--native-wiki-nav'],{stdio:['pipe','pipe','inherit']});
 let browser;
 try {
  const data=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Disposable Core startup timeout')),150000);
   child.once('exit',()=>{clearTimeout(timer);reject(Error('Disposable Core exited'));});
   readline.createInterface({input:child.stdout}).on('line',line=>{
    if(line.startsWith('PILOTSUITE_PROTOCOL:')){clearTimeout(timer);resolve(JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length)));}
   });
  });
  const origin='http://127.0.0.1:'+data.port;
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const page=await browser.newPage({viewport:{width:1250,height:844},hasTouch:true,locale:'en-US'});
  const foreign=[];
  await page.route('**/*',route=>{
   if(new URL(route.request().url()).origin===origin)return route.continue();
   foreign.push(route.request().url());return route.abort();
  });
  await page.goto(origin+'/profile/general');
  await page.locator('input[name="username"]').fill(data.browser.username);
  await page.locator('input[name="password"]').fill(data.browser.password);
  await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  const auth=[];
  page.on('request',req=>{
   const pathname=new URL(req.url()).pathname;
   if(pathname.startsWith('/auth/authorize')||pathname.startsWith('/auth/login_flow')||pathname.startsWith('/api/hassio_ingress/'))
    auth.push(pathname);
  });
  const house=page.locator('ha-sidebar a[href="/pilotsuite-zone"]');
  await house.click();
  const host=page.locator('ps-zone-action');
  await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
  assert.equal(await house.count(),1);
  assert.equal(await page.locator('ha-sidebar a[href="/pilotsuite-dokumentation"],ha-sidebar a[href="/pilotsuite-swagger"]').count(),0);
  const nav=host.getByRole('navigation',{name:'PilotSuite',exact:true});
  await nav.getByRole('button',{name:'Einstellungen',exact:true}).click();
  await host.getByRole('button',{name:'PilotSuite-Status prüfen',exact:true}).click();
  const status=host.getByRole('status').filter({hasText:'PilotSuite-Integration'});
  await status.getByText('0.1.10',{exact:true}).waitFor();
  await status.getByText('Bestehende YAML-Einrichtung',{exact:true}).waitFor();
  const diagnostics=await page.evaluate(()=>document.querySelector('home-assistant').hass.callWS({
   type:'pilotsuite_single_action/workspace_diagnostics'}));
  assert.deepEqual(Object.keys(diagnostics).sort(),
   ['backup','core_version','integration_version','light_http','managed_scenes','native_entry','swagger','wiki']);
  assert.equal(diagnostics.wiki,true);assert.equal(diagnostics.swagger,true);
  await nav.getByRole('button',{name:'Zonen',exact:true}).click();
  await host.getByRole('button',{name:/^native presence 0(?:\s|$)/i}).click();
  const zone=page.getByRole('heading',{name:'native presence 0',exact:true});
  await zone.waitFor();
  await nav.getByRole('link',{name:'Dokumentation',exact:true}).click();
  await page.waitForURL(origin+'/pilotsuite-dokumentation');
  await page.getByRole('heading',{name:'PilotSuite · Dokumentation',exact:true}).waitFor();
  const wiki=page.locator('ps-native-wiki');
  await wiki.getByRole('heading',{name:'Soll / Ist: fünf Lieferstränge'}).waitFor();
  for(const width of [320,393]){
   await page.setViewportSize({width,height:844});
   const info=wiki.getByRole('navigation',{name:'Dokumentation-Inhaltsverzeichnis'});
   const layout=await info.evaluate(async (el,targetWidth)=>{
    const view=el.ownerDocument.defaultView,tree=el.getRootNode();
    const box=node=>{
     const {left,right,height}=node.getBoundingClientRect();
     return {left,right,height,client:node.clientWidth,scroll:node.scrollWidth};
    };
    const nextFrame=()=>new Promise(resolve=>view.requestAnimationFrame(resolve));
    let last='',stableFrames=0,current;
    for(let i=0;i<60;i++){
     await nextFrame();
     current={viewport:view.innerWidth,outer:el.ownerDocument.documentElement.clientWidth,
      host:box(tree.host),main:box(tree.querySelector('main')),nav:box(el),
      links:[...el.querySelectorAll('a')].map(box)};
     // Wait for HA's viewport/drawer reflow, not for the overflow assertion to
     // pass. An actually overflowing layout must still fail once settled.
     const dimensions=JSON.stringify([current.viewport,current.outer,
       ...[current.host,current.main,current.nav].map(({left,right,client})=>[left,right,client])]);
     if(current.viewport!==targetWidth||current.nav.client===0){stableFrames=0;last='';continue;}
     stableFrames=dimensions===last?stableFrames+1:1;
     last=dimensions;
     if(stableFrames>=4)break;
    }
    return {stableFrames,...current};
   },width);
   const detail=JSON.stringify(layout);
   assert.ok(layout.stableFrames>=4 && layout.viewport===width,
     `native Wiki did not reach a stable ${width}px viewport: ${detail}`);
   for(const name of ['host','main','nav']){
    const box=layout[name];
    assert.ok(box.client>0&&box.scroll<=box.client+1&&box.left>=-1&&box.right<=width+1,
      `native Wiki ${name} overflow at ${width}px: ${detail}`);
   }
   assert.ok(layout.links.length>=6&&layout.links.every(box=>box.height>=44&&
     box.left>=layout.nav.left-1&&box.right<=layout.nav.right+1),
     `native Wiki links must stay visible and touch-sized at ${width}px: ${detail}`);
   console.log(`native Wiki ${width}px: navigation ${layout.nav.client}/${layout.nav.scroll}px, ${layout.links.length} usable links`);
  }
  await wiki.getByRole('link',{name:'API, Swagger und MCP'}).click();
  assert.equal(new URL(page.url()).hash,'','local contents navigation does not affect the House history');
  await page.goBack();
  await page.waitForURL(origin+'/pilotsuite-zone');
  await zone.waitFor();
  await nav.getByRole('link',{name:'Swagger',exact:true}).click();
  await page.waitForURL(origin+'/pilotsuite-swagger');
  await page.getByRole('heading',{name:'PilotSuite · Swagger',exact:true}).waitFor();
  await page.getByRole('button',{name:'PilotSuite-App REST · Referenz',exact:true}).click();
  const appCatalog=page.locator('[data-app-swagger]');
  await appCatalog.locator('[data-path="/api/v1/chat"]').waitFor();
  await appCatalog.locator('[data-path="/api/v1/chat/settings"]').first().waitFor();
  assert.equal(await appCatalog.getByRole('button',{name:/Try it out|Authorize/}).count(),0);

  assert.equal(await page.getByRole('link',{name:'Zurück zu PilotSuite',exact:true}).getAttribute('href'),'/pilotsuite-zone');
  assert.deepEqual(auth,[],'no second login or Ingress through the house');
  assert.deepEqual(foreign,[]);
  console.log('PASS native house → bundled Wiki and Swagger on one HA browser login; one sidebar, narrow layout, scoped browser Back.');
 }finally{if(browser)await browser.close();child.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
