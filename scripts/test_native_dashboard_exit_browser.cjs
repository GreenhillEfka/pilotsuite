'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});const failed=[];
 try{for(const scenario of [{width:320,narrow:true,dock:'auto',modal:true,mode:null},{width:1280,narrow:false,dock:'auto',modal:false,mode:'storage'},{width:1280,narrow:false,dock:'always_hidden',modal:true,mode:null},{width:1280,narrow:false,dock:'auto',modal:true,mode:'yaml'}]){
  const page=await browser.newPage({viewport:{width:scenario.width,height:844},hasTouch:scenario.width===320});page.setDefaultTimeout(7500);
  const origin='https://native-dashboard-exit.fixture';await page.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:'<home-assistant></home-assistant>'}));await page.route(u=>u.hostname!=='native-dashboard-exit.fixture',r=>r.abort());await page.goto(origin+'/pilotsuite-zone');
  await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
  await page.evaluate(scenario=>{
   const ha=document.querySelector('home-assistant'),root=ha.attachShadow({mode:'open'}),main=document.createElement('home-assistant-main'),panel=document.createElement('ps-zone-action');root.append(main);main.append(panel);main.toggleAttribute('modal',scenario.modal);
   const connection=Object.assign(new EventTarget(),{connected:true});window.panel=panel;window.main=main;window.ha=ha;window.calls=[];window.menu=[];window.routes=[];window.originalDocument=document;window.originalConnection=connection;
   const panels={'pilotsuite-zone':{title:'PilotSuite',url_path:'pilotsuite-zone',component_name:'custom',config:{pilotsuite_control_protocol:3,_panel_custom:{name:'ps-zone-action',module_url:'/pilotsuite-single-action/zone-v27.js',embed_iframe:false,trust_external:false}}},lovelace:{component_name:'lovelace',url_path:'lovelace',require_admin:false,config:scenario.mode===null?null:{mode:scenario.mode}},home:{component_name:'home',url_path:'home',require_admin:false}};
   const facade={connection,user:{id:'fixture',is_admin:true},states:{},panels,dockedSidebar:scenario.dock,async callWS(req){calls.push(req);return {zones:[{anchor:'binary_sensor.office',name:'Büro',state:'off'}]};}};
   ha.hass=facade;panel.narrow=scenario.narrow;panel.hass=facade;
   main.addEventListener('hass-toggle-menu',e=>menu.push(e.detail));
   // Exact same-document anchor-interception behavior of the pinned stock
   // frontend. This is a synthetic route test, not a genuine HA router.
   window.addEventListener('click',e=>{if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey)return;const a=e.composedPath().find(n=>n.tagName==='A');if(!a||a.target||a.hasAttribute('download')||a.rel==='external')return;const u=new URL(a.href);if(u.origin!==location.origin)return;e.preventDefault();routes.push(u.pathname);history.pushState({},'',u.pathname);dispatchEvent(new CustomEvent('location-changed',{detail:{replace:false}}));});
  },scenario);
  const panel=page.locator('ps-zone-action'),menu=panel.getByRole('button',{name:'Home Assistant-Menü öffnen',exact:true}),exit=panel.getByRole('link',{name:'Zum Home Assistant-Dashboard',exact:true});await panel.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
  const before=await page.evaluate(()=>calls.length),actual={menu:await menu.isVisible(),exit:await exit.count()};console.log(JSON.stringify({scenario,actual}));
  try{
   assert.equal(actual.menu,scenario.narrow||scenario.modal||scenario.dock==='always_hidden');assert.equal(actual.exit,1,'independent direct stock Dashboard recovery required');
   const expected=scenario.mode===null?'/home':'/lovelace';assert.equal(await exit.getAttribute('href'),expected);assert.equal(await exit.getAttribute('target'),null);assert((await exit.boundingBox()).height>=44);
   if(actual.menu){await menu.click();assert.deepEqual(await page.evaluate(()=>window.menu),[{open:true}]);assert.equal(await page.evaluate(()=>routes.length),0);}
   if(scenario.width===1280&&scenario.dock==='auto'){
    await page.evaluate(()=>main.toggleAttribute('modal',!main.hasAttribute('modal')));await page.waitForFunction(expected=>panel.shadowRoot.querySelector('.ps-native-ha-menu').hidden===expected,scenario.modal);
    await page.evaluate(()=>main.toggleAttribute('modal',!main.hasAttribute('modal')));await page.waitForFunction(expected=>panel.shadowRoot.querySelector('.ps-native-ha-menu').hidden===expected,!scenario.modal);
   }
   const oldExit=await exit.elementHandle();
   for(const changed of [{component_name:'custom',url_path:'lovelace',require_admin:false},null]){
    await page.evaluate(changed=>{window.originalFacade=ha.hass;const panels={...ha.hass.panels};if(changed)panels.lovelace=changed;else delete panels.lovelace;ha.hass={...ha.hass,panels};panel.hass=ha.hass;},changed);
    assert.equal(await exit.count(),0,'missing/foreign Lovelace descriptor never advertises recovery');await oldExit.evaluate(el=>el.click());assert.equal(await page.evaluate(()=>routes.length),0);
    await page.evaluate(()=>{ha.hass=originalFacade;panel.hass=originalFacade;});await exit.waitFor();assert.equal(await page.evaluate(()=>routes.length),0);
   }
   // In a bare alias case, missing/foreign Home or an admin-only Home
   // without an authorized role cannot expose any fallback route.
   if(scenario.mode===null){for(const changed of [null,{component_name:'custom',url_path:'home',require_admin:false},{component_name:'home',url_path:'different',require_admin:false},{component_name:'home',url_path:'home',require_admin:true}]){
    await page.evaluate(changed=>{window.originalFacade=ha.hass;const panels={...ha.hass.panels};if(changed)panels.home=changed;else delete panels.home;ha.hass={...ha.hass,panels,user:{id:'fixture',is_admin:false}};panel.hass=ha.hass;},changed);
    assert.equal(await exit.count(),0,'bare Lovelace requires authorized exact Home');await oldExit.evaluate(el=>el.click());assert.equal(await page.evaluate(()=>routes.length),0);
    await page.evaluate(()=>{ha.hass=originalFacade;panel.hass=originalFacade;});await exit.waitFor();assert.equal(await page.evaluate(()=>routes.length),0);
   }}
   // An owner-only Home removal must block a displayed bare-Home link;
   // configured Lovelace remains independent from the Home descriptor.
   await page.evaluate(()=>{window.originalFacade=ha.hass;const panels={...ha.hass.panels};delete panels.home;ha.hass={...ha.hass,panels};});
   if(scenario.mode===null){await oldExit.evaluate(el=>el.click());assert.equal(await page.evaluate(()=>routes.length),0,'fresh owner Home removal blocks stale link');}
   else{await page.evaluate(()=>panel.hass=ha.hass);assert.equal(await exit.getAttribute('href'),'/lovelace','configured stock Lovelace does not require Home');}
   await page.evaluate(()=>{ha.hass=originalFacade;panel.hass=originalFacade;});await exit.waitFor();
   await page.evaluate(()=>{window.originalFacade=ha.hass;const panels={...ha.hass.panels,lovelace:{...ha.hass.panels.lovelace,config:{mode:'unrecognized'}}};ha.hass={...ha.hass,panels};panel.hass=ha.hass;});assert.equal(await exit.count(),0,'unrecognized mode fails closed');await oldExit.evaluate(el=>el.click());assert.equal(await page.evaluate(()=>routes.length),0);
   await page.evaluate(()=>{ha.hass=originalFacade;panel.hass=originalFacade;});await exit.waitFor();
   // A local catalog update is not sufficient if the owning host still
   // has a different mode. Old links must not follow the newly chosen path.
   await page.evaluate(mode=>{window.originalFacade=ha.hass;const panels={...ha.hass.panels,lovelace:{...ha.hass.panels.lovelace,config:{mode}}};ha.hass={...ha.hass,panels};},scenario.mode==='storage'?'yaml':'storage');
   await oldExit.evaluate(el=>el.click());assert.equal(await page.evaluate(()=>routes.length),0,'owning host mode mismatch blocks stale displayed link');await page.evaluate(()=>ha.hass=originalFacade);
   await page.evaluate(()=>{window.originalFacade=ha.hass;ha.hass={...ha.hass,user:{id:'another',is_admin:true}};});await oldExit.evaluate(el=>el.click());assert.equal(await page.evaluate(()=>routes.length),0,'fresh host actor mismatch blocks stale displayed link');await page.evaluate(()=>ha.hass=originalFacade);
   await exit.press('Enter');assert.equal(new URL(page.url()).pathname,expected);assert.deepEqual(await page.evaluate(()=>routes),[expected]);
   await page.goBack();assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');await exit.press('Enter');assert.equal(new URL(page.url()).pathname,expected);assert.deepEqual(await page.evaluate(()=>routes),[expected,expected]);assert.equal(await page.evaluate(()=>originalDocument===document&&originalConnection===panel.ha.connection),true);assert.equal(await page.evaluate(()=>calls.length),before);assert.equal(page.context().pages().length,1);console.log('PASS '+scenario.width+' '+String(scenario.mode)+' exact '+expected+' twice; zero extra WS, stale descriptors and actor denied, same document/connection');
  }catch(err){failed.push({scenario,actual,message:String(err)});}
  await page.close();
 }}finally{await browser.close();}
 assert.deepEqual(failed,[],'native exit and modal host menu must remain available');
})().catch(err=>{console.error(err);process.exitCode=1;});
