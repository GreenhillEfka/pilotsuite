'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const page=await browser.newPage({viewport:{width,height:900}}),origin='http://dry-atmosphere.fixture';
  const imported=[];
  await page.route(origin+'/**',route=>{
   const name=new URL(route.request().url()).pathname.split('/').pop();
   if(name.endsWith('.js'))imported.push(name);
   return route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.origin!==origin,route=>route.abort());
  await page.goto(origin+'/');await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.demo_zone',id='scene.cozy',light='light.fixture',revision='a'.repeat(64),name='Gemütliches Regenlicht';
   const zones=[{anchor,name:'Testzone',state:'off'}];
   const scene={entity:id,revision,name,targets:1};
   const states={[anchor]:{entity_id:anchor,state:'off'},[light]:{entity_id:light,state:'on',attributes:{brightness:166}},
    'weather.regional':{entity_id:'weather.regional',state:'rainy',attributes:{forecast:[{condition:'sunny'}]}},
    'weather.mirror':{entity_id:'weather.mirror',state:'rainy'},
    'sensor.local_rain_gauge':{entity_id:'sensor.local_rain_gauge',state:'unavailable'}};
   window.ops=[];window.mode='good';window.fixture=el;window.late=null;
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states,entities:{},
    ...(app?{panelContract:{legacy:false,mode:'native'}}:{}),callWS:async req=>{
     ops.push(req);const op=req.type.split('/').pop();
     if(op==='workspace'){
      if(!req.anchor)return {zones};
      if(req.anchor!==anchor)throw Error('wrong anchor');
      if(req.include_atmosphere_preview||req.include_intent_preview){
       const manual=['rain_atmosphere','work'].includes(req.include_intent_preview);
       if(manual&&Object.hasOwn(req,'include_atmosphere_preview'))throw Error('manual intent requested weather');
       if(mode==='old')return {};
       const basis=manual?'explicit_selected_zone_intent':'explicit_zone_rain_scene_reference';
       const intent=manual?{intent:mode==='wrong_intent'?'rain_atmosphere':req.include_intent_preview}:{};
       const key=manual?'intent_preview':'atmosphere_preview';
       if(mode==='none')return {[key]:{basis,...intent,status:'no_suggestion'}};
       const preview={type:'pilotsuite_single_action/scene_difference',anchor,entity:id,revision};
       if(mode==='foreign')preview.anchor='binary_sensor.foreign';
       if(mode==='changed')preview.revision='b'.repeat(64);
       if(mode==='token')preview.proof='not-dry';
       const reply={[key]:{basis,...intent,status:manual?'matched':'suggestion',...(manual?{}:{condition:'rainy'}),name,preview}};
       if(mode==='late')return new Promise(resolve=>window.late=()=>resolve(reply));
       return reply;
      }
      return {zone:'Testzone',presence:'off',sensors:{items:[],truncated:false},members:[],scenes:mode==='duplicate'?[scene,scene]:[scene]};
     }
     if(op==='scene_difference'){
      if(req.anchor!==anchor||req.entity!==id||req.revision!==revision||Object.hasOwn(req,'include_overlap_review'))throw Error('unexpected or non-dry scene read');
      const reply={entity:id,revision,rows:[{entity:light,name:'Fixture light',status:'changed',current:{state:'on',brightness:166},target:{state:'off'}}],
       overlap_revision:'c'.repeat(64),scene_live_test:{schema:'present-but-not-used'}};
      if(mode==='late_diff')return new Promise(resolve=>window.late=()=>resolve(reply));
      return reply;
     }
     return {};
    }};
   window.openCase=value=>{window.mode=value;el.openView('zones',{anchor});};
   window.openCase('good');
  },bundled);
  const scope=host.locator('.ps-atmosphere-preview'),action=scope.getByRole('button',{name:'Atmosphäre-Vorschau prüfen',exact:true});
  const card=host.locator('section.ps-device-frame').filter({hasText:'Gemütliches Regenlicht'});
  const reads=()=>page.evaluate(()=>ops.filter(row=>row.type.endsWith('/scene_difference')||row.include_atmosphere_preview||row.include_intent_preview).map(row=>row.include_intent_preview?'intent':row.include_atmosphere_preview?'proof':'difference'));
  await action.waitFor();assert.deepEqual(await reads(),[]);
  await action.press('Enter');await card.getByText('Fixture light: Ein · 65 % → Aus · Weicht vom Ziel ab',{exact:true}).waitFor();
  await scope.getByText('Bei der Prüfung meldete die Wetterreferenz Regen. Kein Nachweis einer lokalen Regenmessung. Gemütliches Regenlicht · Nur Soll-Ist-Abgleich geöffnet. Es wird nichts gestartet.',{exact:true}).waitFor();
  assert.equal(await card.locator('[data-ps-scene-draft]').count(),0);
  assert.equal(await card.getByRole('button',{name:'Wer steuert dieses Ziel noch?',exact:true}).count(),0);
  assert.deepEqual(await reads(),['proof','difference']);
  const summary=card.getByText('Aktueller Soll-Ist-Abgleich',{exact:true});
  assert(await summary.evaluate(el=>el.getRootNode().activeElement===el&&el.getBoundingClientRect().right<=innerWidth));
  assert.equal(imported.some(name=>name.includes('scene')),false);
  await action.press('Enter');await scope.getByText(/Soll-Ist-Abgleich ist bereits geöffnet/).waitFor();
  assert.deepEqual(await reads(),['proof','difference','proof']);
  for(const mode of ['none','foreign','changed','token','duplicate','old']){
   await page.evaluate(mode=>openCase(mode),mode);await action.waitFor();const before=(await reads()).length;
   await action.press('Enter');await scope.getByText(/Keine eindeutig bestätigte Atmosphäre-Vorschau verfügbar/).waitFor();
   assert.deepEqual((await reads()).slice(before),['proof']);
   assert.equal(await card.getByText(/Fixture light:/).count(),0);
  }
  await page.evaluate(()=>openCase('late'));await action.press('Enter');await page.waitForFunction(()=>window.late!==null);
  const before=await reads();await page.evaluate(()=>{fixture.hass={...fixture.ha,entities:{}};late();});
  assert.deepEqual(await reads(),before);assert.equal(await card.getByText(/Fixture light:/).count(),0);
  // The pending proof belongs to the foreground gesture. Returning from a
  // hidden document must not revive it into a new comparison read.
  await page.evaluate(()=>{window.late=null;openCase('late');});await action.press('Enter');await page.waitForFunction(()=>window.late!==null);
  const hiddenReads=await reads();
  await page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));late();
  });
  await page.waitForTimeout(100);
  assert.deepEqual(await reads(),hiddenReads,'completed old foreground proof must not open another comparison after visibility loss');
  assert.equal(await card.getByText(/Fixture light:/).count(),0);
  assert.equal(await action.isDisabled(),true);
  await scope.getByText(/Absichtszuordnung nicht mehr bestätigt/).waitFor();
  for(const reason of ['role','registry_missing','disconnect']){
   await page.evaluate(()=>{window.late=null;openCase('late');});await action.press('Enter');await page.waitForFunction(()=>window.late!==null);
   const count=await reads();
   await page.evaluate(reason=>{
    if(reason==='role'){fixture.hass={...fixture.ha,user:{id:'fixture',is_admin:false}};fixture.hass={...fixture.ha,user:{id:'fixture',is_admin:true}};}
    else if(reason==='registry_missing'){const original=fixture.ha.entities;fixture.hass={...fixture.ha,entities:undefined};fixture.hass={...fixture.ha,entities:original};}
    else{fixture.ha.connection.dispatchEvent(new Event('disconnected'));}
    late();
   },reason);
   await page.waitForTimeout(100);assert.deepEqual(await reads(),count);assert.equal(await card.getByText(/Fixture light:/).count(),0);
   // Disconnect may replace the whole view; both an absent and a disabled
   // control are inert. Subsequent scenarios explicitly reopen the zone.
   if(await action.count())assert.equal(await action.isDisabled(),true);
   if(reason==='disconnect')await page.evaluate(()=>fixture.ha.connection.dispatchEvent(new Event('ready')));
  }
  await page.evaluate(()=>{window.late=null;openCase('late_diff');});await action.press('Enter');await page.waitForFunction(()=>window.late!==null);
  await page.evaluate(()=>{fixture.hass={...fixture.ha,entities:{}};late();});
  assert.equal(await card.getByText(/Fixture light:/).count(),0);
  await page.evaluate(()=>{window.late=null;fixture.hass={...fixture.ha,states:{...fixture.ha.states,'weather.regional':{entity_id:'weather.regional',state:'unavailable'}}};openCase('good');});
  const intent=scope.getByRole('button',{name:'Regen-Atmosphäre selbst wählen',exact:true});await intent.waitFor();
  const start=(await reads()).length;await intent.press('Enter');
  await card.getByText('Fixture light: Ein · 65 % → Aus · Weicht vom Ziel ab',{exact:true}).waitFor();
  await scope.getByText('Regen-Atmosphäre ausdrücklich gewählt. Kein Wetterbezug erforderlich. Gemütliches Regenlicht · Nur Soll-Ist-Abgleich geöffnet. Es wird nichts gestartet.',{exact:true}).waitFor();
  assert.deepEqual((await reads()).slice(start),['intent','difference']);
  assert.equal(await card.locator('[data-ps-scene-draft]').count(),0);
  assert.equal(await card.getByRole('button',{name:'Wer steuert dieses Ziel noch?',exact:true}).count(),0);
  for(const mode of ['none','foreign','changed','token','duplicate','old']){
   await page.evaluate(mode=>openCase(mode),mode);await intent.waitFor();const before=(await reads()).length;
   await intent.press('Enter');await scope.getByText(/Keine eindeutig zugeordnete Regen-Atmosphäre verfügbar/).waitFor();
   assert.deepEqual((await reads()).slice(before),['intent']);
   assert.equal(await card.getByText(/Fixture light:/).count(),0);
  }
  await page.evaluate(()=>{window.late=null;openCase('late');});await intent.press('Enter');await page.waitForFunction(()=>window.late!==null);
  const oldIntent=await reads();await page.evaluate(()=>{fixture.hass={...fixture.ha,entities:{}};late();});
  assert.deepEqual(await reads(),oldIntent);assert.equal(await card.getByText(/Fixture light:/).count(),0);
  await page.evaluate(()=>{window.late=null;openCase('good');});
  const work=scope.getByRole('button',{name:'Arbeit selbst wählen',exact:true});await work.waitFor();
  const workStart=(await reads()).length;await work.press('Enter');
  await card.getByText('Fixture light: Ein · 65 % → Aus · Weicht vom Ziel ab',{exact:true}).waitFor();
  await scope.getByText('Arbeit ausdrücklich gewählt. Gemütliches Regenlicht · Nur Soll-Ist-Abgleich geöffnet. Es wird nichts gestartet.',{exact:true}).waitFor();
  assert.deepEqual((await reads()).slice(workStart),['intent','difference']);
  assert.equal(await card.locator('[data-ps-scene-draft]').count(),0);
  assert.equal(await card.getByRole('button',{name:'Wer steuert dieses Ziel noch?',exact:true}).count(),0);
  for(const mode of ['none','foreign','changed','token','duplicate','old','wrong_intent']){
   await page.evaluate(mode=>openCase(mode),mode);await work.waitFor();const before=(await reads()).length;
   await work.press('Enter');await scope.getByText(/Keine eindeutig zugeordnete Arbeits-Szene verfügbar/).waitFor();
   assert.deepEqual((await reads()).slice(before),['intent']);
   assert.equal(await card.getByText(/Fixture light:/).count(),0);
  }
  await page.evaluate(()=>{window.late=null;openCase('late');});await work.press('Enter');await page.waitForFunction(()=>window.late!==null);
  const oldWork=await reads();await page.evaluate(()=>{fixture.hass={...fixture.ha,entities:{}};late();});
  assert.deepEqual(await reads(),oldWork);assert.equal(await card.getByText(/Fixture light:/).count(),0);
  await page.evaluate(()=>{window.late=null;openCase('good');});
  await work.press('Enter');await card.getByText(/Fixture light:/).waitFor();const beforeHide=await reads(),stale=await work.elementHandle();
  await page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));
  });
  await stale.evaluate(el=>el.click());assert.equal(await work.isDisabled(),true);
  await scope.getByText(/Absichtszuordnung nicht mehr bestätigt/).waitFor();
  assert.equal(await card.getByText(/Fixture light:/).count(),0);assert.deepEqual(await reads(),beforeHide);
  await page.evaluate(()=>openCase('good'));await work.press('Enter');await card.getByText(/Fixture light:/).waitFor();
  assert.deepEqual((await reads()).slice(beforeHide.length),['intent','difference']);
  assert(!await page.evaluate(()=>ops.some(row=>/call_service|\/confirm|\/scene_preview|\/scene_existing|scene_live/.test(row.type))));
  assert.equal(browser.contexts().flatMap(c=>c.pages()).length,1);
  console.log((bundled?'App packed':'Native')+' '+width+': deliberate rain/work scene proof and same dry comparison; foreign/duplicate/token/late denied, no draft, grant or act');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
