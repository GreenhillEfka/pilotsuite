'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const root=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
 const assets={'zone-media-detail-v1.js':'zone_media_detail.js','brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
 try{for(const width of [320,1280])for(const legacy of [false,true]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://media-zone.fixture/**',route=>{
   const asset=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return asset?route.fulfill({contentType:'text/javascript',path:path.join(root,asset)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.goto('http://media-zone.fixture/');await page.addScriptTag({path:path.join(root,'zone.js')});
  await page.locator('ps-zone-action').evaluate((host,legacy)=>{
   const anchor='binary_sensor.fixture_zone',tv='media_player.fixture_tv',other='media_player.fixture_receiver';
   const stamp='2026-01-03T10:00:00+00:00',members=[{entity:tv,name:'Fixture TV'},{entity:other,name:'Andere Medienentität'}];
   const states={[tv]:{entity_id:tv,state:'playing',last_updated:stamp,attributes:{device_class:'tv',source:'HDMI 1',source_list:['HDMI 1','Streaming'],volume_level:.25}},
    [other]:{entity_id:other,state:'off',last_updated:stamp,attributes:{device_class:'tv',source:'HDMI 2'}}};
   window.calls=[];window.originals=[];document.addEventListener('hass-more-info',event=>originals.push(event.detail.entityId));
   const connection=Object.assign(new EventTarget(),{connected:true});
   host.hass={connection,user:{id:'fixture',is_admin:true},states,panelContract:{legacy},callWS:async req=>{
    calls.push(req);
    if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Fixture Zone',presence:'on',members,readings:[],sensors:{items:[]},
     ...(req.include_device_scope?{device_scope:{players:[tv],media_capabilities:{[tv]:{play:true,pause:true,volume:true,source:true,turn_off:true}}}}:{})}: {zones:[{anchor,name:'Fixture Zone',state:'on'}]};
    if(req.type.endsWith('/zone_media_command')){if(!window.revoked)return {submitted:true};throw Object.assign(Error('revoked'),{code:'unavailable'});}
    return {};
   }};
   host.openView('zones',{anchor});
  },legacy);
  const tv=page.locator('[data-ps-zone-media-card="media_player.fixture_tv"]'),other=page.locator('[data-ps-zone-media-card="media_player.fixture_receiver"]');
  await tv.getByText('Wiedergabe · Quelle: HDMI 1',{exact:true}).waitFor();await other.getByText('Aus',{exact:true}).waitFor();
  const mediaGroup=page.getByRole('region',{name:'Mediengeräte',exact:true});assert.equal(await mediaGroup.count(),1);assert.equal(await mediaGroup.locator('[data-ps-zone-media-card]').count(),2);
  // The current intentional zone order is presence → summary → primary
  // controls (including media) → Mini-Brain, not media before status.
  assert(await mediaGroup.evaluate(section=>{const root=section.getRootNode(),context=root.querySelector('.ps-zone-summary'),presence=root.querySelector('.ps-zone-presence-first');
   return !!presence&&!!context&&!!(presence.compareDocumentPosition(context)&Node.DOCUMENT_POSITION_FOLLOWING)&&!!(context.compareDocumentPosition(section)&Node.DOCUMENT_POSITION_FOLLOWING);}),
   'presence and the exact zone summary precede the regular media controls');
  const commands=()=>page.evaluate(()=>calls.filter(row=>row.type.endsWith('/zone_media_command')));
  assert.deepEqual(await commands(),[]);
  const scopeReads=()=>page.evaluate(()=>calls.filter(row=>row.type.endsWith('/workspace')&&row.include_device_scope).map(row=>row.anchor));
  const mini=page.locator('[data-ps-mini-brain]');
  if(!legacy){await mini.getByRole('heading',{name:'Zonenkarte: Fixture Zone',exact:true}).waitFor();
   assert(await mediaGroup.evaluate(section=>{const mini=section.getRootNode().querySelector('[data-ps-mini-brain]');return !!mini&&!!(section.compareDocumentPosition(mini)&Node.DOCUMENT_POSITION_FOLLOWING);}),
    'the existing primary media section still precedes Mini-Brain');}
  assert.deepEqual(await scopeReads(),legacy?[]:['binary_sensor.fixture_zone']);
  assert.equal(await other.getByRole('group',{name:'Mediensteuerung',exact:true}).count(),0);
  const tvOriginal=tv.getByRole('button',{name:'Details in Home Assistant: Fixture TV',exact:true});
  assert.equal(await tvOriginal.textContent(),'Details in Home Assistant');
  await tvOriginal.click();assert.deepEqual(await page.evaluate(()=>originals),['media_player.fixture_tv']);
  assert.deepEqual(await commands(),[]);assert.equal(browser.contexts().flatMap(c=>c.pages()).length,1);
  if(legacy){assert.equal(await tv.getByRole('group',{name:'Mediensteuerung',exact:true}).count(),0);}
  else{
   const apply=tv.getByRole('button',{name:'Quelle übernehmen'});assert(await apply.isDisabled());
   const source=tv.getByRole('combobox',{name:'Quelle'}),beforePassive=await scopeReads();
   const change=async attributes=>page.locator('ps-zone-action').evaluate((host,attributes)=>{
    const id='media_player.fixture_tv',h=host.ha,row=h.states[id];
    host.hass={...h,states:{...h.states,[id]:{...row,last_updated:'2026-01-03T10:00:05+00:00',attributes:{...row.attributes,...attributes}}}};
   },attributes);
   await source.focus();await source.selectOption('Streaming');assert.deepEqual(await commands(),[]);
   await change({media_title:'Nächster Titel'});
   await tv.getByText('Wiedergabe · Nächster Titel · Quelle: HDMI 1',{exact:true}).waitFor();
   assert.equal(await source.inputValue(),'Streaming','a title-only event may not erase the waiting choice');
   assert(await source.evaluate(el=>el.getRootNode().activeElement===el));
   assert(await apply.isEnabled());assert.deepEqual(await commands(),[]);assert.deepEqual(await scopeReads(),beforePassive);
   await change({source:'Streaming'});
   await tv.getByText('Wiedergabe · Nächster Titel · Quelle: Streaming',{exact:true}).waitFor();
   assert.equal(await source.inputValue(),'Streaming');assert(await apply.isDisabled());
   await change({source:'HDMI 1'});
   await tv.getByText('Wiedergabe · Nächster Titel · Quelle: HDMI 1',{exact:true}).waitFor();
   assert.equal(await source.inputValue(),'HDMI 1');assert(await apply.isDisabled());
   await source.selectOption('Streaming');
   await change({media_title:'Angebot geändert',source_list:['HDMI 1']});
   await tv.getByText('Wiedergabe · Angebot geändert · Quelle: HDMI 1',{exact:true}).waitFor();
   assert.equal(await source.inputValue(),'HDMI 1');assert(await apply.isDisabled());
   await change({media_title:'Angebot verfügbar',source_list:['HDMI 1','Streaming']});
   await tv.getByText('Wiedergabe · Angebot verfügbar · Quelle: HDMI 1',{exact:true}).waitFor();
   assert.equal(await source.inputValue(),'HDMI 1');assert(await apply.isDisabled());
   await source.selectOption('Streaming');assert.deepEqual(await commands(),[]);
   await apply.click();await tv.getByText('Befehl gesendet.').waitFor();
   assert.deepEqual((await commands()).map(({anchor,entity,kind,source})=>({anchor,entity,kind,source})),[{anchor:'binary_sensor.fixture_zone',entity:'media_player.fixture_tv',kind:'source',source:'Streaming'}]);
   assert.equal((await commands())[0].revision,'2026-01-03T10:00:05+00:00','only the current HA revision can be submitted');
   await tv.getByRole('button',{name:'Pause'}).click();await tv.getByText('Befehl gesendet.').waitFor();
   assert.equal((await commands()).length,2);
   await page.evaluate(()=>window.revoked=true);await tv.getByRole('button',{name:'Ausschalten'}).click();
   await tv.getByText('Befehl ohne Bestätigung. Zustand bitte prüfen.').waitFor();assert.equal((await commands()).length,3);
   const summary=mini.locator(':scope > summary');await summary.click();await mini.locator('.brain-panel').waitFor({state:'detached'});
   await summary.click();await mini.getByRole('heading',{name:'Zonenkarte: Fixture Zone',exact:true}).waitFor();
   assert.deepEqual(await scopeReads(),['binary_sensor.fixture_zone','binary_sensor.fixture_zone']);
   assert.equal((await commands()).length,3);
  }
  assert.equal(await page.evaluate(()=>calls.filter(row=>row.type==='call_service').length),0);
  console.log(width+': '+(legacy?'legacy read-only media':'modern scoped TV source/pause/power and revoked refusal')+' in regular zone; no action on open/selection');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
