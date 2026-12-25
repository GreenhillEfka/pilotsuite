'use strict';
// Actual Native/packaged App renderer in isolated synthetic authenticated
// panel fixture. Native is nested in two real open shadow hosts like HA's
// enclosing host; this is not stock Core/frontend or a household session.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const app of [true,false])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:820},reducedMotion:'reduce'}),origin='https://mini-retired-focus.fixture';
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action'),assets={'brain-v7.js':app?'brain-v7.js':'native_brain.js','brain-scene-v5.js':app?'brain-scene-v5.js':'shared_brain_scene.js'};
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'application/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><button id="outside">Andere Oberfläche</button><div id="ha-shell"></div>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/');
  await page.evaluate(app=>{
   const panel=document.createElement('ps-zone-action');if(app){panel.dataset.pilotAppShell='true';document.body.append(panel);}
   else{const shell=document.querySelector('#ha-shell').attachShadow({mode:'open'}),layout=document.createElement('div');layout.id='ha-panel';shell.append(layout);layout.attachShadow({mode:'open'}).append(panel);}
  },app);await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');await host.evaluate(panel=>{
   window.panel=panel;window.ops=[];window.originals=[];window.verifies=[];const anchor='binary_sensor.anchor',light='light.fixture';
   document.addEventListener('hass-more-info',e=>originals.push(e.detail.entityId));
   const scope={zone:'Testzone',presence:'off',members:[{entity:light,name:'Fixture light'}],sensors:{items:[],truncated:false},scenes:[],device_scope:{devices:[]}};
   const verify=async req=>{verifies.push([req.anchor,req.entity]);return req.isCurrent()?true:null;};
   panel.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},entities:{[light]:{entity_id:light}},states:{[light]:{entity_id:light,state:'off',attributes:{friendly_name:'Fixture light'}}},verifyBrainDetails:verify,verifyZoneDetails:verify,
      async callWS(req){ops.push(req);if(req.type.endsWith('/workspace'))return req.anchor?scope:{zones:[{anchor,name:'Testzone',state:'off'}]};if(req.type.endsWith('/brain_topology'))return {rules:[]};return {};}};
   window.registry=()=>{const before=panel.ha.states[light];panel.hass={...panel.ha,entities:{...panel.ha.entities}};return panel.ha.states[light]===before;};
   panel.openView('zones',{anchor});
  });
  const mini=host.locator('[data-ps-mini-brain]'),pin=mini.locator('[data-brain-key="light.fixture"]'),retry=mini.getByRole('button',{name:'Zonenstruktur neu lesen',exact:true});
  await pin.waitFor();await pin.focus();
  const focused=await pin.evaluate(el=>({owned:el.getRootNode().activeElement===el,outer:el.ownerDocument.activeElement?.id||el.ownerDocument.activeElement?.localName}));
  assert(focused.owned);assert.equal(focused.outer,app?'ps-zone-action':'ha-shell');
  const old=await pin.elementHandle(),before=await page.evaluate(()=>({ops:ops.length,originals:originals.length,verifies:verifies.length}));
  assert(await page.evaluate(()=>registry()));await retry.waitFor();assert.equal(await pin.count(),0);assert.equal(await old.evaluate(el=>el.isConnected),false);
  const after=await retry.evaluate(el=>({focused:el.getRootNode().activeElement===el,outer:el.ownerDocument.activeElement?.id||el.ownerDocument.activeElement?.localName}));
  assert.equal(await page.evaluate(()=>ops.length),before.ops);await old.evaluate(el=>el.click());assert.deepEqual(await page.evaluate(()=>({ops:ops.length,originals:originals.length,verifies:verifies.length})),before);
  console.log((app?'App embedded':'Native nested')+' '+width+' owned retirement '+JSON.stringify({focused,after,before}));assert(after.focused,'existing neutral Mini reread receives lost focus without query');
  await retry.press('Enter');await pin.waitFor();assert.equal(await page.evaluate(()=>ops.filter(r=>r.type.endsWith('/workspace')&&r.anchor==='binary_sensor.anchor'&&r.include_device_scope===true).length),1);
  // Focus owned by another surface must not move when the old graph retires.
  const outside=page.locator('#outside');await outside.focus();const second=await page.evaluate(()=>({ops:ops.length,originals:originals.length,verifies:verifies.length}));
  assert(await page.evaluate(()=>registry()));await retry.waitFor();assert.equal(await pin.count(),0);assert(await outside.evaluate(el=>el.ownerDocument.activeElement===el));assert.deepEqual(await page.evaluate(()=>({ops:ops.length,originals:originals.length,verifies:verifies.length})),second);
  assert.equal(page.context().pages().length,1);console.log((app?'App embedded':'Native nested')+' '+width+' explicit recovery only, other surface focus retained, zero auto read/action/page');await page.close();
 }
}finally{await browser.close()}})().catch(error=>{console.error(error);process.exitCode=1;});
