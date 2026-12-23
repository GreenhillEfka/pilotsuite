'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=name=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,1280])for(const reducedMotion of ['no-preference','reduce']){
   const page=await browser.newPage({viewport:{width,height:900},hasTouch:true,reducedMotion});
   const files={'/brain-v7.js':'native_brain.js','/brain-scene-v5.js':'shared_brain_scene.js'};
   await page.route('http://brain-search.test/**',r=>{const f=files[new URL(r.request().url()).pathname];
    return f?r.fulfill({contentType:'application/javascript',path:source(f)}):r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});});
   await page.route(url=>url.hostname!=='brain-search.test',r=>r.abort());
   await page.goto('http://brain-search.test/');await page.addScriptTag({path:source('zone.js')});
   await page.evaluate(()=>{
    const host=document.querySelector('ps-zone-action'),connection=Object.assign(new EventTarget(),{connected:true}),
      anchor='binary_sensor.office',other='binary_sensor.bath',light='light.fixture_lamp',sensor='sensor.fixture_temp';
    window.calls=[];
    host.hass={connection,user:{id:'fixture',is_admin:true},states:{
     [light]:{entity_id:light,state:'off',attributes:{friendly_name:'Testleuchte'}},
     [sensor]:{entity_id:sensor,state:'20',attributes:{friendly_name:'Temperatur',device_class:'temperature'}},
     'light.unrelated':{entity_id:'light.unrelated',state:'on',attributes:{friendly_name:'Fremdlicht'}},
     'media_player.move':{entity_id:'media_player.move',state:'idle',attributes:{friendly_name:'Sonos Move'}},
     'binary_sensor.stale_window':{entity_id:'binary_sensor.stale_window',state:'off',attributes:{friendly_name:'Altes Fenster'}},
    },callWS:async req=>{
     calls.push(req);
     if(req.type.endsWith('/workspace')){
      if(!req.anchor)return {zones:[{anchor,name:'Arbeitszimmer'},{anchor:other,name:'Bäder',players:['media_player.move'],windows:['binary_sensor.stale_window']}]};
      if(req.anchor===other)return {zone:'Bäder',presence:'off',members:[],sensors:{items:[],truncated:false},device_scope:{players:['media_player.move']}};
      return {zone:'Arbeitszimmer',presence:'off',members:[{entity:light,name:'Testleuchte'}],
       sensors:{items:[{entity:sensor,name:'Temperatur',unit:'°C',state:'20'}],truncated:false},
       device_scope:{devices:[{id:'dev-fixture',name:'Testgerät',entities:[light,sensor]}]}};
     }
     if(req.type.endsWith('/brain_topology'))return {rules:req.anchor===anchor?[{entity:'automation.fixture_rule',name:'Präsenzlicht',sources:[],targets:[light],steps:[],timer_targets:[]}]:[]};
     throw Error('Unexpected WS '+req.type);
    }};
    host.openView('brain');
   });
   const panel=page.locator('ps-zone-action'),search=panel.locator('.brain-zone-search'),result=search.locator('.brain-search-results button');
   const count=()=>page.evaluate(()=>calls.length);
   const stage=panel.locator('.brain-figure'),flight=panel.locator('.brain-figure[data-brain-flight]');
   const geometry=()=>stage.locator('.brain-region').evaluateAll(nodes=>nodes.map(el=>[el.dataset.brainKey,el.style.left,el.style.top]));
   const centered=async pin=>{
    await flight.waitFor({state:'detached'});
    const delta=await pin.evaluate(el=>{const box=el.closest('.brain-figure').getBoundingClientRect();return Math.hypot(parseFloat(el.style.left)-box.width/2,parseFloat(el.style.top)-box.height/2);});
    assert(delta<3,'selected projected point centered, delta='+delta);
   };
   const expectFlight=async()=>{if(reducedMotion==='reduce')assert.equal(await flight.count(),0);else await flight.waitFor();};
   await search.getByRole('searchbox',{name:'Brain durchsuchen'}).waitFor();
   let before=await count();
   await search.getByRole('searchbox').fill('temperatur');assert.equal(await result.count(),0);assert.equal(await count(),before);
   await search.getByRole('searchbox').fill('sonos move');assert.equal(await result.count(),1);
   await result.click();await panel.getByRole('heading',{name:'Zonenkarte: Bäder',exact:true}).waitFor();
   await panel.locator('[data-brain-search-hit][data-brain-key="media_player.move"]').waitFor({state:'attached'});
   await flight.waitFor({state:'detached'});
   assert.equal(await count(),before+2,'exact selected zone uses one normal workspace and topology read');
   await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht'}).click();
   before=await count();
   await search.getByRole('searchbox').fill('altes fenster');assert.equal(await result.count(),1);
   await result.click();await search.getByText('Zuordnung nicht mehr bestätigt. Kein Punkt ausgewählt.',{exact:true}).waitFor();
   assert.equal(await count(),before+2);assert.equal(await panel.locator('[data-brain-search-hit]').count(),0);
   await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht'}).click();
   before=await count();

   await search.getByRole('searchbox').fill('arbeitszimmer');
   assert.equal(await result.count(),1);
   await search.getByRole('searchbox').press('ArrowDown');assert.equal(await result.evaluate(el=>el.getRootNode().activeElement===el),true);
   await result.press('Enter');
   await panel.getByRole('heading',{name:'Zonenkarte: Arbeitszimmer',exact:true}).waitFor();
   assert.equal(await search.getByRole('searchbox',{name:'Brain durchsuchen'}).count(),1);
   await expectFlight();await flight.waitFor({state:'detached'});
   before=await count();
   await search.getByRole('searchbox').fill('temperatur');
   assert.equal(await result.count(),1);
   if(width===320)await result.tap();else await result.press('Enter');
   const sensorPin=panel.locator('[data-brain-search-hit][data-brain-key="sensor.fixture_temp"]');
   await sensorPin.waitFor({state:'attached'});await expectFlight();await centered(sensorPin);
   assert.equal(await count(),before,'locating sensor cannot trigger quick history');
   await search.getByRole('searchbox').fill('testleuchte');
   await result.click();
   const lightPin=panel.locator('[data-brain-search-hit][data-brain-key="light.fixture_lamp"]');
   await lightPin.waitFor({state:'attached'});await expectFlight();
   if(reducedMotion==='no-preference'){
    await stage.evaluate(el=>{el.focus();el.dispatchEvent(new WheelEvent('wheel',{deltaY:40,bubbles:true,cancelable:true}));});
    await flight.waitFor({state:'detached'});
    const cancelled=await geometry();await page.waitForTimeout(500);assert.deepEqual(await geometry(),cancelled);
   }else await centered(lightPin);
   assert.equal(await count(),before);
   await search.getByRole('searchbox').fill('testgerät');
   await result.click();
   await panel.locator('[data-brain-search-hit][data-brain-key="device:dev-fixture"]').waitFor({state:'attached'});await expectFlight();
   assert.equal(await count(),before);
   await search.getByRole('searchbox').fill('fremdlicht');assert.equal(await result.count(),0);
   await flight.waitFor({state:'detached'});const replaced=await geometry();
   if(reducedMotion==='no-preference'){await page.waitForTimeout(500);assert.deepEqual(await geometry(),replaced);}
   await search.getByRole('searchbox').fill('präsenzlicht');await result.click();
   await panel.getByRole('heading',{name:'Regelkarte: Präsenzlicht',exact:true}).waitFor();
   assert.equal(await count(),before);
   await search.getByRole('searchbox').fill('bader');await search.getByRole('button',{name:'Im Brain finden: Bäder · Bäder · binary_sensor.bath',exact:true}).click();
   await panel.getByRole('heading',{name:'Zonenkarte: Bäder',exact:true}).waitFor();
   before=await count();await search.getByRole('searchbox').fill('testleuchte');
   assert.equal(await result.count(),0);assert.equal(await count(),before);
   if(reducedMotion==='no-preference'){
    await search.getByRole('searchbox').fill('arbeitszimmer');await result.click();
    await panel.getByRole('heading',{name:'Zonenkarte: Arbeitszimmer',exact:true}).waitFor();await expectFlight();
    // Disconnect cancels the scoped renderer and cannot resurrect the map.
    await page.evaluate(()=>document.querySelector('ps-zone-action').ha.connection.dispatchEvent(new Event('disconnected')));
    await panel.getByText('Verbindung getrennt',{exact:true}).waitFor();
    await flight.waitFor({state:'detached'});await page.waitForTimeout(500);
    assert.equal(await panel.locator('.brain-figure').count(),0);
   }
   assert(await page.evaluate(()=>calls.every(req=>req.type.endsWith('/workspace')||req.type.endsWith('/brain_topology'))));
   await page.close();
   console.log(width+' '+reducedMotion+': exact native search flight, centered marker, manual/new-search cancel, no history/control, stale scope cleared');
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
