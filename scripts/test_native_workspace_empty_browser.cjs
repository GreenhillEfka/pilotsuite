'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  const page=await browser.newPage({viewport:{width:320,height:700}});
  await page.route('**/*',r=>r.abort());
  await page.setContent('<ps-zone-action></ps-zone-action>');
  await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
  await page.locator('ps-zone-action').evaluate(host=>{
    host.ha={user:{id:'fixture',is_admin:true},panels:{'pilotsuite-dokumentation':{url_path:'pilotsuite-dokumentation'}}};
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
  await page.locator('ps-zone-action').evaluate(host=>{
    host.call=async()=>{throw Error('offline fixture');};
    void host.showWorkspace();
  });
  await guide.waitFor({state:'detached'});
  assert.equal(await page.getByText('Keine bestätigten Habitus-Zonen verfügbar.',{exact:true}).count(),0);
  console.log('320: empty confirmed zones provides read-only admin guidance; failed fetch stays distinct');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
