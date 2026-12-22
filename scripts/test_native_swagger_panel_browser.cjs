'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const dir=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try {
  const page=await browser.newPage();
  const origin='http://127.0.0.1:18443';
  const requests=[];
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   requests.push([route.request().method(),url.pathname]);
   assert.equal(url.origin,origin);
   if(url.pathname==='/pilotsuite-swagger')return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8"><ps-native-swagger></ps-native-swagger>
    <script src="/pilotsuite-single-action/swagger/panel-v1.js"></script><script>
    window.calls=[];let state='off';const node=document.querySelector('ps-native-swagger');
    node.panel={config:{pilotsuite_native_light_http:${!url.searchParams.has('reference')}}};
    node.hass={user:{id:'fixture'},connection:{},callApi:async(method,url,body)=>{
      calls.push({method,url,body});
      const action=state==='off'?'turn_on':'turn_off';
      if(url.endsWith('/inspect'))return {...body,status:'read',value:state,action,revision:'r1',reported:'t1'};
      if(url.endsWith('/preview'))return {...body,status:'preview',receipt:'only-one'};
      if(url.endsWith('/confirm')){state=state==='off'?'on':'off';return {status:'submitted'};}
      throw Error('unexpected');
    }};
    </script>`});
   if(url.pathname.endsWith('/panel-v1.js'))return route.fulfill({path:path.join(dir,'native_swagger.js'),contentType:'application/javascript; charset=utf-8'});
   if(url.pathname.endsWith('/swagger-ui-bundle.js'))return route.fulfill({path:path.join(dir,'swagger_native/swagger-ui-bundle.js'),contentType:'application/javascript; charset=utf-8'});
   if(url.pathname.endsWith('/swagger-ui.css'))return route.fulfill({path:path.join(dir,'swagger_native/swagger-ui.css'),contentType:'text/css'});
   if(url.pathname.endsWith('/app-openapi.json'))return route.fulfill({path:path.join(dir,'swagger_native/app-openapi.json'),contentType:'application/json'});
   if(url.pathname.endsWith('/openapi.json'))return route.fulfill({json:{openapi:'3.0.3',info:{title:'Native light fixture',version:'1'},paths:{}}});
   return route.abort();
  });
  await page.goto(origin+'/pilotsuite-swagger');
  await page.locator('[data-swagger] .info .title').filter({hasText:'Native light fixture'}).waitFor({timeout:15000});
  assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  assert.equal(requests.filter(([,url])=>url.endsWith('app-openapi.json')).length,0);
  const appMode=page.getByRole('button',{name:'PilotSuite-App REST · Referenz',exact:true});
  await appMode.click();
  const appCatalog=page.locator('[data-app-swagger]');
  await appCatalog.locator('.info .title').filter({hasText:'PilotSuite-App REST · Referenz'}).waitFor();
  await appCatalog.locator('[data-path="/api/v1/chat"]').waitFor();
  await appCatalog.locator('[data-path="/api/v1/chat/settings"]').first().waitFor();
  assert.equal(await page.getByRole('button',{name:'Schaltung bestätigen'}).isVisible(),false);
  assert.equal(await appCatalog.getByRole('button',{name:/Try it out|Authorize/}).count(),0);
  assert.deepEqual(await page.evaluate(()=>window.calls),[],'App reference never uses HOME Assistant credentials or operations');
  assert.equal(requests.filter(([,url])=>url.endsWith('app-openapi.json')).length,1);
  assert.equal(requests.some(([method,url])=>method!=='GET'||url.startsWith('/api/v1/')),false);
  const lightWorkflow=page.getByRole('button',{name:'Zur Lichtprüfung',exact:true});
  await page.getByText(/^Nur zum Nachschlagen:/).waitFor();
  await lightWorkflow.click();
  const nativeHeading=page.getByRole('heading',{name:'Native Licht-API',exact:true});
  assert.equal(await nativeHeading.evaluate(el=>document.activeElement===el),true);
  assert.deepEqual(await page.evaluate(()=>window.calls),[],'opening the controlled workflow does not inspect or switch');
  await page.getByRole('list',{name:'Schritte der Lichtprüfung',exact:true}).waitFor();
  await page.getByRole('heading',{name:'Nativer API-Vertrag · Referenz',exact:true}).waitFor();
  await page.locator('[data-swagger] .info .title').filter({hasText:'Native light fixture'}).waitFor();
  assert.equal(await page.locator('[data-swagger]').getByRole('button',{name:/Try it out|Authorize/}).count(),0);
  assert.equal(await page.getByRole('link',{name:'Zurück zu PilotSuite'}).getAttribute('href'),'/pilotsuite-zone');
  await page.getByLabel('Habituszonen-Anker').fill('binary_sensor.lab');
  await page.getByLabel('Licht-Entität').fill('light.demo');
  const read=page.getByRole('button',{name:'Zustand lesen'});
  const preview=page.getByRole('button',{name:'Vorschau'});
  const confirm=page.getByRole('button',{name:'Schaltung bestätigen'});
  await read.click();await preview.click();
  await page.getByText('Vorschau: light.demo einschalten.').waitFor();
  assert.equal((await page.evaluate(()=>calls)).length,2);
  await page.getByLabel('Licht-Entität').fill('light.other');
  assert.equal(await confirm.isDisabled(),true);
  await appMode.click();
  await lightWorkflow.click();
  assert.equal(await preview.isDisabled(),true);
  assert.equal(await confirm.isDisabled(),true);
  assert.equal((await page.evaluate(()=>calls)).length,2,'switching views cannot reuse an old preview or send again');
  await page.getByLabel('Licht-Entität').fill('light.demo');
  await read.click();await preview.click();await confirm.click();
  assert.equal(await confirm.isDisabled(),true);
  await read.click();
  await page.getByText('light.demo: Ein.',{exact:true}).waitFor();
  const recorded=await page.evaluate(()=>calls);
  assert.deepEqual(recorded.filter(row=>row.url.endsWith('/confirm')),[{method:'POST',
    url:'pilotsuite_single_action/light/confirm',body:{zone:'binary_sensor.lab',entity:'light.demo',
      receipt:'only-one',confirmed:true}}]);
  requests.length=0;
  await page.goto(origin+'/pilotsuite-swagger?reference');
  await page.locator('[data-app-swagger] [data-path="/api/v1/chat"]').waitFor();
  assert.equal(await page.getByRole('button',{name:'Native Licht-API',exact:true}).isDisabled(),true);
  assert.equal(await page.getByText('Die interaktive Licht-API ist auf diesem Home Assistant nicht eingerichtet.').isVisible(),true);
  assert.equal(await lightWorkflow.count(),0,'no call-to-action when the workflow is not configured');
  await page.getByText(/Die Lichtprüfung ist nur verfügbar/).waitFor();
  await page.evaluate(()=>document.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true})));
  assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  assert.equal(requests.some(([method,url])=>method!=='GET'||url.startsWith('/api/')),false);
  console.log('PASS native Swagger panel: local bundle, exact workflow, stale selection, no implicit or repeat dispatch');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
