'use strict';
// Actual shared Native and Docker App zone modules. Isolated mocked capability only.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  try{
   await page.route('http://scene-live.fixture/**',route=>new URL(route.request().url()).pathname.endsWith('/zone-scene-capture-v1.js')?
      route.fulfill({contentType:'application/javascript',path:path.join(root,app?'zone-scene-capture-v1.js':'zone_scene_capture_view.js')}):
      route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
   await page.route(url=>url.hostname!=='scene-live.fixture',route=>route.abort());
   await page.goto('http://scene-live.fixture/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
   await page.locator('ps-zone-action').evaluate(host=>{
    const anchor='binary_sensor.fixture_zone',entity='light.fixture_a',scene='scene.original',revision='scene-r1';
    const connection=Object.assign(new EventTarget(),{connected:true});window.ws=[];window.hold=false;window.release=null;window.power='off';window.withdraw=false;window.mutate=false;
    const actor={id:'operator',is_admin:true};window.actor=actor;
    const capability={schema:'pilotsuite/scene-live-test/1',authorized:true,actor:actor.id,anchor};
    const states={[entity]:{entity_id:entity,state:'off',attributes:{supported_color_modes:['onoff']}}};
    host.hass={connection,user:actor,states,callWS:async req=>{
     ws.push(req);const {type,...fields}=req;
     if(type.endsWith('/workspace'))return req.anchor?{zone:'Testzone',presence:'off',members:[{entity,name:'Schreibtisch'}],sensors:{items:[]},scenes:[{entity:scene,name:'Original',revision,targets:1}]}:{zones:[{anchor,name:'Testzone',state:'off'}]};
     if(type.endsWith('/scene_capture_preview'))return {anchor,rows:[{entity,name:'Schreibtisch',state:{state:power}}],scene_live_test:window.withdraw?{...capability,actor:'foreign'}:capability};
     if(type.endsWith('/scene_difference'))return {entity:scene,revision,rows:[{entity: 'light.fixture_a',name:'Schreibtisch',status:'changed',current:{state:power},target:{state:'on'}}],scene_live_test:capability};
     if(type.endsWith('/scene_live_prepare')){
      const answer={status:'ready',anchor,entity,from:'off',to:'on',seconds:10,receipt:'r'.repeat(32),fingerprint:'a'.repeat(64)};
      if(window.hold)return new Promise(resolve=>window.release=()=>resolve(answer));
      return answer;
     }
     if(type.endsWith('/scene_live_confirm')){if(!fields.confirmed||fields.receipt!=='r'.repeat(32)||fields.fingerprint!=='a'.repeat(64)||JSON.stringify(fields.desired)!==JSON.stringify([{entity,state:'on'}]))throw Error('wrong payload');window.power='on';return {status:'observed',undo:'u'.repeat(32),seconds:60,entity};}
     if(type.endsWith('/scene_live_undo')){if(!fields.confirmed||fields.receipt!=='u'.repeat(32))throw Error('wrong undo');if(window.mutate)return {status:'unavailable'};window.power='off';return {status:'restored'};}
     return {};
    }};host.openView('zones',{anchor});
   });
   const zone=page.locator('ps-zone-action').locator('[data-ps-section="scene"]'),disclosure=zone.getByText('So gefällt’s mir · Szenenvorschau',{exact:true});
   await disclosure.click();const draft=zone.locator('[data-ps-scene-draft]').first();await draft.locator('summary').click();
   const writes=()=>page.evaluate(()=>ws.filter(r=>r.type.includes('/scene_live_')).map(r=>r.type.split('/').at(-1)));
   const target=draft.getByRole('combobox',{name:'Sollzustand: Schreibtisch'}),review=draft.getByRole('button',{name:'Live-Test prüfen'}),confirm=draft.getByRole('button',{name:'Live-Test bestätigen · Licht einschalten'}),undo=draft.getByRole('button',{name:'Rückgängig bestätigen · Licht ausschalten'});
   assert(await review.isDisabled());await target.selectOption('on');assert.deepEqual(await writes(),[]);
   await draft.getByRole('button',{name:'Entwurf mit aktuellem Licht vergleichen'}).click();await draft.getByText('Nur Vorschau des Entwurfs. Nichts geschaltet oder gespeichert.').waitFor();assert.deepEqual(await writes(),[]);
   await page.evaluate(()=>window.hold=true);await review.click();await page.waitForFunction(()=>!!window.release);await target.selectOption('off');await page.evaluate(()=>{window.hold=false;window.release();});assert.equal(await confirm.isVisible(),false);
   await target.selectOption('on');await review.click();await confirm.waitFor();assert.equal(await page.evaluate(()=>power),'off');
   await target.selectOption('off');assert.equal(await confirm.isVisible(),false);await target.selectOption('on');await review.click();await confirm.waitFor();
   await confirm.click();await undo.waitFor();assert.equal(await page.evaluate(()=>power),'on');assert.deepEqual(await writes(),['scene_live_prepare','scene_live_prepare','scene_live_prepare','scene_live_confirm']);
   await undo.click();await draft.getByText('Vorheriger Zustand bestätigt: Aus. Keine Szene geändert.').waitFor();assert.equal(await page.evaluate(()=>power),'off');
   await review.click();await confirm.waitFor();await confirm.click();await undo.waitFor();await page.evaluate(()=>window.mutate=true);await undo.click();await draft.getByText(/Rückgängig abgelehnt/).waitFor();assert.equal(await page.evaluate(()=>power),'on');
   assert.equal(await undo.isVisible(),false);assert(await draft.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
   await disclosure.click();await page.evaluate(()=>{window.withdraw=true;window.power='off';});await disclosure.click();await draft.locator('summary').click();assert.equal(await review.count(),0,'foreign actor capability withheld');
   assert(await page.evaluate(()=>ws.every(row=>!['call_service','pilotsuite_single_action/confirm','pilotsuite_single_action/managed_scene_prepare','pilotsuite_single_action/managed_scene_confirm','pilotsuite_single_action/scene_preview'].includes(row.type))));
   console.log(`${app?'App':'Native'} ${width}: dry vs explicit live vs undo, stale draft/foreign capability withheld, negative inverse, no implicit save or submit`);
  }finally{await page.close();}
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
