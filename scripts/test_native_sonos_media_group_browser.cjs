'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const root=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
 const assets={'zone-media-detail-v1.js':'zone_media_detail.js','brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
 try{for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://sonos-zone.fixture/**',route=>{
   const asset=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return asset?route.fulfill({contentType:'text/javascript',path:path.join(root,asset)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.goto('http://sonos-zone.fixture/');await page.addScriptTag({path:path.join(root,'zone.js')});
  await page.locator('ps-zone-action').evaluate(host=>{
   const anchor='binary_sensor.fixture_zone',id='media_player.exclusive',peer='media_player.foreign';
   const stamp='2026-01-03T10:00:00+00:00',members=[{entity:id,name:'Fixture Sonos'}];
   const state=(entity,group)=>({entity_id:entity,state:'playing',last_updated:stamp,
      attributes:{source:'Radio',source_list:['Radio','Streaming'],volume_level:.25,group_members:group}});
   const states={[id]:state(id,[id]),[peer]:state(peer,[peer])};
   window.calls=[];window.originals=[];document.addEventListener('hass-more-info',event=>originals.push(event.detail.entityId));
   const connection=Object.assign(new EventTarget(),{connected:true});
   host.hass={connection,user:{id:'fixture',is_admin:true},states,panelContract:{legacy:false},callWS:async req=>{
    calls.push(req);
    if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Fixture Zone',presence:'on',members,readings:[],sensors:{items:[]},
     ...(req.include_device_scope?{device_scope:{players:[id],media_capabilities:{[id]:{play:true,pause:true,volume:true,source:true,sonos_group_singleton:true}}}}:{})}: {zones:[{anchor,name:'Fixture Zone',state:'on'}]};
    if(req.type.endsWith('/zone_media_command'))return {submitted:true};
    return {};
   }};
   let seq=0;
   window.change=(targetGroup,peerGroup,extra={})=>{
    const h=host.ha,r=h.states[id],p=h.states[peer],revision='2026-01-03T10:00:'+String(++seq).padStart(2,'0')+'+00:00';
    host.hass={...h,states:{...h.states,[id]:{...r,last_updated:revision,attributes:{...r.attributes,group_members:targetGroup,...extra}},
      [peer]:{...p,last_updated:revision,attributes:{...p.attributes,group_members:peerGroup}}}};
   };
   host.openView('zones',{anchor});
  });
  const card=page.locator('[data-ps-zone-media-card="media_player.exclusive"]');
  const source=card.getByRole('combobox',{name:'Quelle'}),apply=card.getByRole('button',{name:'Quelle übernehmen'});
  const commands=()=>page.evaluate(()=>calls.filter(row=>row.type.endsWith('/zone_media_command')));
  await source.waitFor();await source.selectOption('Streaming');
  await page.evaluate(()=>change(['media_player.exclusive'],['media_player.foreign'],{media_title:'New title'}));
  assert.equal(await source.inputValue(),'Streaming');assert(await apply.isEnabled());
  assert.deepEqual(await commands(),[]);
  await page.evaluate(()=>change(['media_player.foreign','media_player.exclusive'],['media_player.foreign','media_player.exclusive']));
  assert.equal(await source.count(),0);assert.equal(await apply.count(),0);assert.equal(await card.getByRole('button',{name:'Pause'}).count(),0);
  const volume=card.getByRole('slider',{name:'Lautstärke'});
  await volume.press('ArrowRight');await card.getByText('Befehl gesendet.').waitFor();
  assert.deepEqual((await commands()).map(row=>row.kind),['volume']);
  await page.evaluate(()=>change(['media_player.exclusive'],['media_player.foreign','media_player.exclusive']));
  await source.waitFor();assert.equal(await source.inputValue(),'Radio');assert(await apply.isDisabled());
  await source.selectOption('Streaming');await apply.click();
  await card.getByText('Befehl ohne Bestätigung. Zustand bitte prüfen.').waitFor();
  assert.deepEqual((await commands()).map(row=>row.kind),['volume']);
  await page.evaluate(()=>change(['media_player.exclusive'],['media_player.foreign']));
  assert.equal(await source.inputValue(),'Radio');assert(await apply.isDisabled());
  await source.selectOption('Streaming');await apply.click();await card.getByText('Befehl gesendet.').waitFor();
  assert.deepEqual((await commands()).map(row=>[row.kind,row.entity]),[['volume','media_player.exclusive'],['source','media_player.exclusive']]);
  assert.equal(await page.evaluate(()=>calls.some(row=>row.type==='call_service'||row.type.includes('join'))),false);
  await page.close();
  console.log('PASS native Sonos media group '+width+': draft preserved only singleton, grouped and reverse denied, speaker-local volume, no join');
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
