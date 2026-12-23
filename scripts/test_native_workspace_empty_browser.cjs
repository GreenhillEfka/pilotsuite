'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:700}}),requests=[];
  const root=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
  await page.route('http://empty-zone.fixture/**',r=>{
    const pathname=new URL(r.request().url()).pathname;requests.push(pathname);
    if(pathname==='/pilotsuite-zone')return r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
    if(pathname==='/pilotsuite-single-action/wiki-v1.js')return r.fulfill({contentType:'text/javascript',path:path.join(root,'native_wiki.js')});
    if(pathname==='/pilotsuite-single-action/project-wiki-v1.json')return r.fulfill({contentType:'application/json',path:path.join(root,'project_wiki.json')});
    return r.abort();
  });
  await page.route(url=>url.hostname!=='empty-zone.fixture',r=>r.abort());
  await page.goto('http://empty-zone.fixture/pilotsuite-zone');
  await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
  await page.locator('ps-zone-action').evaluate(host=>{
    host.ha={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},panels:{'pilotsuite-dokumentation':{url_path:'pilotsuite-dokumentation'}}};
    host.offline=false;host.workspace=true;
    host.call=async()=>({zones:[]});
    void host.showWorkspace();
  });
  const guide=page.getByRole('link',{name:'PilotSuite-Dokumentation öffnen',exact:true});
  await guide.waitFor();
  assert.equal(await guide.getAttribute('href'),'/pilotsuite-dokumentation');
  await page.getByText(/im Inhaltsverzeichnis „Zonen, Geräte und Labels“ wählen/).waitFor();
  await page.getByText('Keine bestätigten Habitus-Zonen verfügbar.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:/Zone anlegen/}).count(),0);
  await guide.click();
  const dialog=page.getByRole('dialog',{name:'Dokumentation',exact:true});
  const section=dialog.getByRole('link',{name:'Zonen, Geräte und Labels',exact:true});
  await section.waitFor();await section.click();
  const wikiHeading=dialog.getByRole('heading',{name:'Zonen, Geräte und Labels',exact:true});
  assert(await wikiHeading.evaluate(el=>el.getRootNode().activeElement===el.closest('section')));
  assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');assert.equal(page.context().pages().length,1);
  await dialog.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();
  assert.equal(await dialog.count(),0);assert(await guide.evaluate(el=>el.getRootNode().activeElement===el));
  assert.deepEqual(requests,['/pilotsuite-zone','/pilotsuite-single-action/wiki-v1.js','/pilotsuite-single-action/project-wiki-v1.json']);
  await page.locator('ps-zone-action').evaluate(host=>{
    host.call=async()=>{throw Error('offline fixture');};
    void host.showWorkspace();
  });
  await guide.waitFor({state:'detached'});
  assert.equal(await page.getByText('Keine bestätigten Habitus-Zonen verfügbar.',{exact:true}).count(),0);
  console.log(width+': empty-zone admin guidance opens actual in-panel Wiki, exact return focus, same route/window; failed fetch stays distinct');await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
