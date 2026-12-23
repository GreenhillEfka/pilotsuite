'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets=app?{'brain-v7.js':'brain-v7.js','brain-scene-v5.js':'brain-scene-v5.js'}:{'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
  if(!app)for(const file of ['styx_native_text_panel.js','styx_native_text_client.js','styx_conversation_workspace.js','styx_provider_disclosure.js'])assets[file]=file;
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});page.setDefaultTimeout(7500);
  await page.route('http://brain-styx.fixture/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.hostname!=='brain-styx.fixture',route=>route.abort());
  await page.goto('http://brain-styx.fixture/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
  await page.locator('ps-zone-action').evaluate((host,app)=>{
   if(app)host.dataset.pilotAppShell='true';
   const anchor='binary_sensor.office',light='light.fixture';const connection=Object.assign(new EventTarget(),{connected:true});
   window.calls=[];window.handoffs=[];window.hold=false;window.release=null;
   host.addEventListener('ps-native-brain-styx-chat',event=>handoffs.push({keys:Object.keys(event.detail),opener:event.detail.opener.textContent}));
   host.hass={connection,user:{id:'fixture',is_admin:true},panels:{'pilotsuite-zone':{title:'PilotSuite',config:{pilotsuite_styx_text_preview:true}}},
    panelContract:{legacy:false,mode:'native',nativeEntry:true},states:{[light]:{entity_id:light,state:'off',attributes:{friendly_name:'Testlicht'}}},callWS:async req=>{
     calls.push(req);
     if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Arbeitszimmer',presence:'off',members:[{entity:light,name:'Testlicht'}],sensors:{items:[]}}:{zones:[{anchor,name:'Arbeitszimmer',state:'off'}]};
     if(req.type.endsWith('/brain_topology'))return {rules:[]};
     if(req.type.endsWith('/dialog')){const reply={answer:'Lokale Antwort',code:'presence',choices:[]};return window.hold?new Promise(resolve=>window.release=()=>resolve(reply)):reply;}
     if(req.type.endsWith('/styx_text_catalogue'))return {available:true,catalogue:'a'.repeat(32),providers:[{id:'ollama',name:'Testanbieter',scope:'external',agents:[{id:'conversation.fixture',name:'Testagent',textOnly:true}]}]};
     throw Error('unexpected command');
    }};host.openView('brain');
  },app);
  const host=page.locator('ps-zone-action'),search=host.locator('.brain-zone-search'),input=search.getByRole('searchbox');
  await input.waitFor();await host.getByRole('button',{name:'In Arbeitszimmer zoomen',exact:true}).click();
  await host.getByRole('heading',{name:'Zonenkarte: Arbeitszimmer',exact:true}).waitFor();await input.fill('Testlicht');
  await search.getByRole('button',{name:'Im Brain finden: Testlicht · Arbeitszimmer · light.fixture',exact:true}).click();
  const marker=host.locator('[data-brain-search-hit][data-brain-key="light.fixture"]');await marker.waitFor({state:'attached'});
  const geometry=()=>marker.evaluate(el=>[el.style.left,el.style.top]);const original=await geometry();
  await input.fill('Ist die Präsenz im Büro aktiv?');const before=await page.evaluate(()=>calls.length);
  await search.getByRole('button',{name:'Styx im Brain öffnen',exact:true}).click();
  const assistant=host.getByRole('region',{name:'Styx im Brain',exact:true});await assistant.waitFor();
  const field=assistant.getByRole('textbox',{name:'Frage zur Zone',exact:true});assert.equal(await field.inputValue(),'');
  await assistant.getByRole('button',{name:'Suchtext als lokale Frage übernehmen',exact:true}).click();
  assert.equal(await field.inputValue(),'Ist die Präsenz im Büro aktiv?');assert.equal(await page.evaluate(()=>calls.length),before);
  // Reopen selected marker before submitting a question: same view, no new route.
  await input.fill('Testlicht');await search.getByRole('button',{name:'Im Brain finden: Testlicht · Arbeitszimmer · light.fixture',exact:true}).click();
  await marker.waitFor({state:'attached'});assert.deepEqual(await geometry(),original);assert.equal(await field.inputValue(),'Ist die Präsenz im Büro aktiv?');
  if(app){await assistant.getByRole('button',{name:'Freien Styx-Chat öffnen',exact:true}).click();
   assert.deepEqual(await page.evaluate(()=>handoffs),[{keys:['opener'],opener:'Freien Styx-Chat öffnen'}]);assert.equal(await page.evaluate(()=>calls.length),before);
  }else{
   const check=assistant.getByRole('button',{name:'Verfügbare Textanbieter prüfen',exact:true});await check.waitFor();
   assert.equal(await page.evaluate(()=>calls.length),before);await check.click();await assistant.getByRole('button',{name:'Chat',exact:true}).click();
   assert.equal(await assistant.getByRole('textbox',{name:'Deine Nachricht'}).inputValue(),'');
   assert.equal(await page.evaluate(()=>calls.filter(row=>row.type.endsWith('/styx_text_catalogue')).length),1);
  }
  await page.evaluate(()=>window.hold=true);await assistant.getByRole('button',{name:'Auskunft prüfen',exact:true}).click();await page.waitForFunction(()=>!!window.release);
  assert.equal(await page.evaluate(()=>calls.filter(row=>row.type.endsWith('/dialog')).length),1);
  await assistant.getByRole('button',{name:'Styx schließen',exact:true}).click();await page.evaluate(()=>window.release());
  assert.equal(await assistant.isVisible(),false);assert.equal(await host.getByText('Lokale Antwort',{exact:true}).count(),0);
  await marker.waitFor({state:'attached'});assert.deepEqual(await geometry(),original);
  assert(await page.evaluate(()=>calls.every(row=>/\/(workspace|brain_topology|dialog|styx_text_catalogue)$/.test(row.type))));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.close();
  console.log(`${app?'App module':'Native'} ${width}: Brain Styx same surface, explicit local draft, no provider send and camera retained; late result discarded`);
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
