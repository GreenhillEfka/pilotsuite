'use strict';
// Actual native Rule YAML editor and Dashboard link; synthetic HA WS and
// stock-like same-document anchor interception, never a real HA write.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const failures=[];
 try{for(const width of [320,1280])for(const scenario of ['clean','offline','clean-rule','dirty','pending']){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===320}),origin='https://native-dashboard-draft.fixture';
  const expected=width===320?'/home':'/lovelace';
  page.setDefaultTimeout(7500);
  await page.route(origin+'/**',req=>req.fulfill({contentType:'text/html',body:'<home-assistant></home-assistant>'}));
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/pilotsuite-zone');
  await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
  await page.evaluate(({width,scenario})=>{
   const ha=document.querySelector('home-assistant'),root=ha.attachShadow({mode:'open'}),main=document.createElement('home-assistant-main'),panel=document.createElement('ps-zone-action');
   root.append(main);main.append(panel);main.toggleAttribute('modal',width===320);
   const anchor='binary_sensor.office',rule='automation.fixture',connection=Object.assign(new EventTarget(),{connected:true});
   const panels={'pilotsuite-zone':{title:'PilotSuite',url_path:'pilotsuite-zone',component_name:'custom',config:{pilotsuite_control_protocol:3,_panel_custom:{name:'ps-zone-action',module_url:'/pilotsuite-single-action/zone-v27.js',embed_iframe:false,trust_external:false}}},
    lovelace:{component_name:'lovelace',url_path:'lovelace',require_admin:false,config:width===320?null:{mode:'storage'}},home:{component_name:'home',url_path:'home',require_admin:false}};
   window.panel=panel;window.ha=ha;window.routes=[];window.calls=[];window.originalDocument=document;window.originalConnection=connection;window.releaseSave=null;
   const facade={connection,user:{id:'fixture',is_admin:true},states:{[anchor]:{entity_id:anchor,state:'off',attributes:{device_class:'presence'}}},entities:{},panels,dockedSidebar:'auto',panelContract:{legacy:false},
    async callWS(req){
     const op=req.type.split('/').pop();calls.push([op,req.operation??null,req.entity??null,req.anchor??null]);
     if(op==='workspace')return req.anchor?{zone:'Arbeitszimmer',presence:'off',members:[],sensors:{items:[],truncated:false},scenes:[],rule_parameters:[],subrooms:[]}:{zones:[{anchor,name:'Arbeitszimmer',state:'off'}]};
     if(op==='brain_topology')return {rules:[{entity:rule,editor_id:'fixture',name:'Testautomation',sources:[],targets:[],steps:[]}]};
     if(op==='automation_yaml'&&req.entity===rule){
      if(req.operation==='read')return {yaml:'alias: Testautomation\n',revision:'fixture'};
      if(req.operation==='preview')return {diff:'synthetic exact edit',proof:'fixture-preview'};
      if(req.operation==='save')return new Promise(resolve=>window.releaseSave=()=>resolve({status:'saved_reloaded',yaml:'alias: Edited\n',revision:'fixture-2'}));
     }
     if(op==='brain_runs')return {runs:[],active_paths:[]};
     throw Error('unexpected '+op);
    }};
   window.originalFacade=facade;ha.hass=facade;panel.narrow=width===320;panel.hass=facade;
   // Same existing stock-router anchor semantics as the prior Dashboard fixture.
   window.addEventListener('click',e=>{if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;const a=e.composedPath().find(n=>n.tagName==='A');if(!a||a.target||a.hasAttribute('download')||a.rel==='external')return;const u=new URL(a.href);if(u.origin!==location.origin)return;e.preventDefault();routes.push(u.pathname);history.pushState({},'',u.pathname);dispatchEvent(new CustomEvent('location-changed',{detail:{replace:false}}));});
   if(scenario==='dirty'||scenario==='pending'||scenario==='clean-rule')panel.openView('rules',{anchor,section:'rules'});
  },{width,scenario});
  const host=page.locator('ps-zone-action'),exit=host.getByRole('link',{name:'Zum Home Assistant-Dashboard',exact:true});
  const guard=host.getByRole('region',{name:'Ungespeicherte Änderungen',exact:true});
  const trace=()=>page.evaluate(()=>calls.slice()),routes=()=>page.evaluate(()=>window.routes.slice());
  const saves=()=>page.evaluate(()=>calls.filter(row=>row[0]==='automation_yaml'&&row[1]==='save').length);
  try{
   if(scenario==='clean'||scenario==='offline'||scenario==='clean-rule'){
    if(scenario==='clean-rule'){
     await host.getByText('Erweitert: YAML',{exact:true}).click();
     const field=host.getByRole('textbox',{name:'YAML der Originalregel: Testautomation'});await field.waitFor();
     assert.equal(await field.inputValue(),'alias: Testautomation\n');
    }else await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
    await exit.waitFor();
    if(scenario==='offline')await host.evaluate(el=>{el.offline=true;});
    const before=await trace();await exit.press('Enter');assert.deepEqual(await routes(),[expected]);
    assert.deepEqual(await trace(),before);assert.equal(await saves(),0);assert.equal(await guard.isVisible(),false);
   }else{
    await host.getByText('Erweitert: YAML',{exact:true}).click();
    const field=host.getByRole('textbox',{name:'YAML der Originalregel: Testautomation'});await field.waitFor();
    await field.fill('alias: Edited\n');await host.getByText(/Ungespeicherter YAML-Entwurf/).waitFor();
    if(scenario==='pending'){
     await host.getByRole('button',{name:'YAML prüfen',exact:true}).click();
     await host.getByRole('button',{name:'Geprüfte Regel speichern',exact:true}).click();
     await page.waitForFunction(()=>typeof releaseSave==='function');
     assert.equal(await saves(),1);
    }
    const before=await trace();await exit.press('Enter');
    const actual={routes:await routes(),guard:await guard.isVisible(),field:await field.inputValue(),saves:await saves()};
    console.log('dashboard draft',width,scenario,JSON.stringify(actual));
    assert.deepEqual(actual,{routes:[],guard:true,field:'alias: Edited\n',saves:scenario==='pending'?1:0});
    assert.deepEqual(await trace(),before,'dashboard click never sends another WS request');
    const stay=guard.getByRole('button',{name:'Im Editor bleiben',exact:true}),discard=guard.getByRole('button',{name:'Entwürfe verwerfen und weiter',exact:true,includeHidden:true});
    assert(await stay.evaluate(el=>el.getRootNode().activeElement===el),'guard focuses stay, never silently exits');
    if(scenario==='pending'){
     assert.equal(await discard.isVisible(),false);await guard.getByText(/Eine Regel wird noch gespeichert/).waitFor();
     await stay.click();assert(await exit.evaluate(el=>el.getRootNode().activeElement===el));
     await page.evaluate(()=>releaseSave());await host.getByText(/Originalregel gespeichert, zurückgelesen und neu geladen/).waitFor();
     await exit.press('Enter');assert.deepEqual(await routes(),[expected]);assert.equal(await saves(),1);assert.deepEqual(await trace(),before);
    }else{
     await stay.click();assert(await exit.evaluate(el=>el.getRootNode().activeElement===el));
     assert.equal(await field.inputValue(),'alias: Edited\n');assert.deepEqual(await routes(),[]);
     // After a deliberate leave request, stale host identity or descriptor
     // must not redirect even if the existing guard receives its confirm.
     for(const change of ['actor','connection','descriptor']){
      await exit.press('Enter');await guard.waitFor();
      await page.evaluate(change=>{ha.hass=change==='actor'?{...originalFacade,user:{id:'foreign',is_admin:true}}:change==='connection'?{...originalFacade,connection:Object.assign(new EventTarget(),{connected:true})}:{...originalFacade,panels:{...originalFacade.panels,lovelace:{...originalFacade.panels.lovelace,config:{mode:'unrecognized'}}}};},change);
      await discard.click();assert.deepEqual(await routes(),[]);assert.equal(await field.inputValue(),'alias: Edited\n');
      await page.evaluate(()=>ha.hass=originalFacade);
     }
     await exit.press('Enter');await guard.waitFor();await discard.click();
     assert.deepEqual(await routes(),[expected]);assert.deepEqual(await trace(),before);assert.equal(await saves(),0);
    }
   }
   assert.equal(await page.evaluate(()=>originalDocument===document&&originalConnection===panel.ha.connection),true);
   assert.equal(page.context().pages().length,1);console.log('PASS',width,scenario,'same stock route, guard where applicable, no new page or unintended write');
  }catch(error){failures.push({width,scenario,error:String(error)});console.log('RED',width,scenario,String(error));}
  await page.close();
 }}finally{await browser.close();}
 assert.deepEqual(failures,[],'native Dashboard recovery respects existing dirty/pending guard');
})().catch(err=>{console.error(err);process.exitCode=1;});
