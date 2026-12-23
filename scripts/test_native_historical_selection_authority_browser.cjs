'use strict';
// Real native view, synthetic scoped historical read; no household or commands.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),root=path.resolve(__dirname,'../custom_components/pilotsuite_single_action'),origin='http://historical-authority.fixture';
  await page.route(origin+'/**',route=>{
   const leaf=new URL(route.request().url()).pathname.split('/').pop(),file={'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'}[leaf];
   return file?route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.origin!==origin,route=>route.abort());
  await page.goto(origin+'/pilotsuite-zone');await page.addScriptTag({path:path.join(root,'zone.js')});
  const panel=page.locator('ps-zone-action');
  await panel.evaluate(el=>{
   const anchor='binary_sensor.office',rule='automation.historical',input='binary_sensor.motion',target='light.fixture';
   const row={status:'confirmed_run',input,rule,action_path:'action/0',started:new Date().toISOString(),action_dispatch:'unconfirmed',effect:'unconfirmed',resolved_targets:[target]};
   window.calls=[];window.hold=null;window.panel=el;
   const connection=Object.assign(new EventTarget(),{connected:true});
   const hass={connection,user:{id:'fixture',is_admin:true},entities:{revision:1},states:{[input]:{entity_id:input,state:'off',attributes:{friendly_name:'Bewegung'}},[target]:{entity_id:target,state:'off',attributes:{friendly_name:'Tischlampe'}},[rule]:{entity_id:rule,state:'on',attributes:{friendly_name:'Historische Regel'}}},panels:{'pilotsuite-zone':{title:'PilotSuite',url_path:'pilotsuite-zone'}},callWS:async req=>{
    calls.push(req);
    if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Arbeitszimmer',presence:'off',members:[{entity:target,name:'Tischlampe'}],sensors:{items:[],truncated:false},device_scope:{devices:[]},rule_parameters:[]}: {zones:[{anchor,name:'Arbeitszimmer'}]};
    if(req.type.endsWith('/brain_topology'))return{rules:[{entity:rule,name:'Historische Regel',sources:[{kind:'state',entity:input}],targets:[target],steps:[{path:'action/0',targets:[target]}]}]};
    if(req.type.endsWith('/brain_runs'))return new Promise(resolve=>window.hold=()=>{window.hold=null;resolve({runs:[row],active_paths:[]});});
    throw Error(req.type);
   }};
   el.hass=hass;
   window.begin=()=>{window.hold=null;void el.showNativeBrain(anchor,row);};
   window.role=admin=>el.hass={...el.ha,user:{id:'fixture',is_admin:admin}};
   window.hide=hidden=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});document.dispatchEvent(new Event('visibilitychange'));};
   window.registry=()=>el.hass={...el.ha,entities:{revision:Date.now()}};
  });
  const selection=panel.locator('.brain-historical-selection');
  const begin=async()=>{await page.evaluate(()=>window.begin());await page.waitForFunction(()=>typeof hold==='function');};
  const invalid=async()=>{
   await selection.getByText('Historischer Beleg nicht mehr aktuell. Bitte erneut prüfen.',{exact:true}).waitFor();
   assert.equal(await panel.locator('.brain-verified-history,.brain-verified-live').count(),0);
   assert.equal(await panel.getByText(/Historischer Regelschritt: Bewegung/).count(),0);
  };
  for(const action of ['role','restored-role','visibility','registry']){
   await begin();
   await page.evaluate(action=>{
    if(action==='role')window.role(false);
    if(action==='restored-role'){window.role(false);window.role(true);}
    if(action==='visibility'){window.hide(true);window.hide(false);}
    if(action==='registry')window.registry();
   },action);
   await invalid();await page.evaluate(()=>window.hold());await page.waitForTimeout(100);
   await invalid();
   if(action==='role')await page.evaluate(()=>window.role(true));
  }
  // An explicitly requested fresh lookup still shows the historical path,
  // never live. Later withdrawal removes both text and proof strokes.
  await begin();await page.evaluate(()=>window.hold());
  await selection.getByText(/Historischer Regelschritt: Bewegung/).waitFor();
  assert(await panel.locator('.brain-verified-history').count()>0);
  assert.equal(await panel.locator('.brain-verified-live').count(),0);
  await page.evaluate(()=>window.role(false));await invalid();
  assert.equal(await page.evaluate(()=>calls.filter(row=>row.type.endsWith('/brain_runs')).length),5);
  assert(await page.evaluate(()=>calls.every(row=>['workspace','brain_topology','brain_runs'].includes(row.type.split('/').pop()))));
  assert.equal(page.context().pages().length,1);await page.close();console.log(width+': held historical selection cannot revive under role/registry/visibility withdrawal, fresh explicit selection works; no actions');
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
