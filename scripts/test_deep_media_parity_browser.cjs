'use strict';
// Actual native Zone / Mini / Full media UI with synthetic exact scoped native command receipts only.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280]){
 const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
 const assets={'brain-v7.js':app?'brain-v7.js':'native_brain.js','brain-scene-v5.js':app?'brain-scene-v5.js':'shared_brain_scene.js','zone-media-detail-v1.js':app?'zone-media-detail-v1.js':'zone_media_detail.js'};
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://deep-media.fixture/**',route=>{
   const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):route.fulfill({contentType:'text/html',body:app?'<ps-zone-action data-pilot-app-shell="true"></ps-zone-action>':'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='deep-media.fixture',route=>route.abort());
  await page.goto('http://deep-media.fixture/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const anchor='binary_sensor.demo_zone',id='media_player.fixture_tv',sonos='media_player.fixture_sonos';
   const members=[{entity:id,name:'Test Fire TV'},{entity:sonos,name:'Test Sonos'}];
   const state=(entity_id,name,revision,title)=>({entity_id,state:'playing',last_updated:revision,attributes:{friendly_name:name,
    media_title:title,supported_features:entity_id===id?1024:4,source:'Radio',source_list:['Radio','Streaming','HDMI 3 · '+('Langer bestätigter Quellenname '.repeat(3)).trim()],volume_level:.25}});
   const states={[id]:state(id,'Test Fire TV','2026-01-03T10:00:00+00:00','Titel'),[sonos]:state(sonos,'Test Sonos','2026-01-03T10:00:00+00:00','Sonos Titel')};
   window.calls=[];window.accepted=0;window.revoked=false;window.denied=false;window.hold=false;window.release=null;
   const hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states,entities:{[id]:{entity_id:id},[sonos]:{entity_id:sonos}},
    callWS:async req=>{
     calls.push(req);
     if(req.type.endsWith('/workspace')){
      if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'on'}]};
      const result={zone:'Testzone',presence:'on',members,sensors:{items:[],truncated:false},
       ...(req.include_device_scope?{device_scope:{players:[id,sonos],devices:[{id:'tv',name:'Test Fire TV',entities:[id]},{id:'sonos',name:'Test Sonos',entities:[sonos]}],
        media_capabilities:window.denied?{}:{[id]:{pause:true,play:true,volume_up:true,volume_down:true,source:true,remote:{authorized:true,anchor,player:id,entity:'remote.fixture_tv',keys:['home','back']}},[sonos]:{play:true,pause:true,volume:true}}}}:{})};
      if(req.include_device_scope&&window.hold)return new Promise(resolve=>window.release=()=>resolve(result));
      return result;
     }
     if(req.type.endsWith('/brain_topology'))return {rules:[]};
     if(req.type.endsWith('/zone_media_command')){
      if(req.anchor!==anchor||req.entity!==id||req.revision!==hass.states[id].last_updated||!['pause','volume_up','volume_down'].includes(req.kind)||window.revoked)throw Error('refused fixture');
      accepted++;return {submitted:true};
     }
     return {};
    }};
   const update=(revision,title,restored=false)=>{
    hass.states={...hass.states,[id]:{...state(id,'Test Fire TV',revision,title),attributes:{...state(id,'Test Fire TV',revision,title).attributes,restored}}};
    el.hass={...el.ha,states:hass.states};
   };
   window.updateMedia=update;window.openFull=()=>el.openView('brain',{anchor});window.openZone=()=>el.openView('zones',{anchor});
   window.registry=()=>el.hass={...el.ha,entities:{...el.ha.entities}};
   window.role=admin=>el.hass={...el.ha,user:{id:'fixture',is_admin:admin}};
   window.hide=()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));};
   el.hass=hass;window.openZone();
  });
  const commands=()=>page.evaluate(()=>calls.filter(row=>row.type.endsWith('/zone_media_command')));
  const scopeReads=()=>page.evaluate(()=>calls.filter(row=>row.type.endsWith('/workspace')&&row.include_device_scope).length);
  let title='Titel';
  for(const [index,mode] of ['zone','mini','full'].entries()){
   let scope=host,card;
   if(mode==='zone'){
    card=host.locator('[data-ps-zone-media-card="media_player.fixture_tv"]');
    await card.getByRole('button',{name:'Pause'}).waitFor();
    const sonosCard=host.locator('[data-ps-zone-media-card="media_player.fixture_sonos"]');
    await sonosCard.getByText('Wiedergabe · Sonos Titel · Quelle: Radio',{exact:true}).waitFor();await sonosCard.getByRole('button',{name:'Pause'}).waitFor();
    assert.equal(await scopeReads(),1);
   }else{
    if(mode==='mini'){scope=host.locator('[data-ps-mini-brain]');if(!await scope.evaluate(el=>el.open))await scope.locator('summary').first().click();}
    else await page.evaluate(()=>window.openFull());
    const pin=scope.locator('.native-brain-markers button[data-brain-key="device:tv"]');await pin.waitFor();
    const beforeReads=await scopeReads(),beforeCommands=(await commands()).length;
    await pin.press('+');card=scope.locator('.brain-deep-media');await card.getByRole('button',{name:'Pause'}).waitFor();
    assert.equal(await scopeReads(),beforeReads);assert.equal((await commands()).length,beforeCommands);
    assert.equal(await card.count(),1);
   }
   await card.getByText('Wiedergabe · '+title+' · Quelle: Radio',{exact:true}).waitFor();
   assert.equal(await card.getByRole('slider',{name:/Lautstärke/}).count(),0);
   await card.getByText('Lautstärke 25 %',{exact:true}).waitFor();
   assert(await card.getByRole('button',{name:'Leiser',exact:true}).isEnabled());assert(await card.getByRole('button',{name:'Lauter',exact:true}).isEnabled());
   const source=card.getByRole('combobox',{name:'Quelle',exact:true});await source.focus();
   const geometry=await source.evaluate(el=>{
    const control=el.getBoundingClientRect(),card=el.closest('.ps-media-detail').getBoundingClientRect();
    const style=getComputedStyle(el),label=getComputedStyle(el.closest('label'));
    return {left:control.left,right:control.right,height:control.height,parentLeft:card.left,parentRight:card.right,
      viewport:innerWidth,font:style.fontSize,labelFont:label.fontSize,focus:el.getRootNode().activeElement===el};
   });
   if(process.env.PILOTSUITE_SCREENSHOTS)await card.screenshot({path:path.join(process.env.PILOTSUITE_SCREENSHOTS,`source-${width}-${mode}.png`)});
   console.log(width+': '+mode+' long source geometry '+JSON.stringify(geometry));
   assert(geometry.focus&&geometry.height>=44&&geometry.font===geometry.labelFont&&geometry.left>=geometry.parentLeft&&
      geometry.right<=geometry.parentRight+1&&geometry.right<=geometry.viewport+1,'readable source dropdown stays in its own card and is an adequate focused touch target');
   assert.equal(await source.inputValue(),'Radio');
   assert.equal(await card.getByRole('group',{name:'Fernbedienung'}).getByRole('button',{name:'Home',exact:true}).count(),1);
   const before=await commands(),old=await card.getByRole('button',{name:'Pause'}).elementHandle();
   title='Titel '+index;
   await page.evaluate(({revision,title})=>window.updateMedia(revision,title),{revision:'2026-01-03T10:00:0'+(index+1)+'+00:00',title});
   await card.getByText('Wiedergabe · '+title+' · Quelle: Radio',{exact:true}).waitFor();
   await old.evaluate(el=>el.click());assert.equal((await commands()).length,before.length);
   await card.getByRole('button',{name:'Pause'}).click();await card.getByText('Befehl gesendet.',{exact:true}).waitFor();
   assert.equal((await commands()).length,before.length+1);assert.equal(await page.evaluate(()=>accepted),index+1);
   if(mode!=='zone'){
    const stale=await card.getByRole('button',{name:'Pause'}).elementHandle();
    await scope.locator('.native-brain-crumbs').getByRole('button',{name:'Testzone',exact:true}).click();
    assert.equal(await scope.locator('.brain-deep-media').count(),0);await stale.evaluate(el=>el.click());
    assert.equal((await commands()).length,before.length+1);
    const sonosPin=scope.locator('.native-brain-markers button[data-brain-key="device:sonos"]');await sonosPin.press('+');
    const sonos=scope.locator('.brain-deep-media');await sonos.getByText('Wiedergabe · Sonos Titel · Quelle: Radio',{exact:true}).waitFor();
    await sonos.getByRole('button',{name:'Pause'}).waitFor();assert.equal(await sonos.count(),1);
    assert.equal((await commands()).length,before.length+1);
    await scope.locator('.native-brain-crumbs').getByRole('button',{name:'Testzone',exact:true}).click();
   }
   console.log(width+': native '+mode+' identical title/source/volume/remote, one explicit scoped pause, stale/close no command');
  }
  // Denied binding: selected player remains truthful read-only and no action.
  await page.evaluate(()=>{window.denied=true;window.openFull();});
  const pin=host.locator('.native-brain-markers button[data-brain-key="device:tv"]');await pin.press('+');
  const denied=host.locator('.brain-deep-media');await denied.getByText('Wiedergabe · '+title+' · Quelle: Radio',{exact:true}).waitFor();
  assert.equal(await denied.getByRole('button',{name:'Pause'}).count(),0);
  assert.equal(await denied.getByRole('group',{name:'Mediensteuerung'}).count(),0);
  assert.equal((await commands()).length,3);assert.equal(await page.evaluate(()=>calls.filter(row=>row.type==='call_service').length),0);
  // A membership revision without any player readback change must withdraw actions.
  await page.evaluate(()=>{window.denied=false;window.openZone();});
  const tv=host.locator('[data-ps-zone-media-card="media_player.fixture_tv"]');
  await tv.getByRole('button',{name:'Pause'}).waitFor();
  const prior=await tv.getByRole('button',{name:'Pause'}).elementHandle(),before=await scopeReads();
  await page.evaluate(()=>window.registry());await prior.evaluate(el=>el.click());
  assert.equal((await commands()).length,3,'old zone membership cannot send with unchanged player revision');
  assert.equal(await scopeReads(),before);assert.equal(await tv.getByRole('button',{name:'Pause'}).count(),0);
  await page.evaluate(()=>window.openZone());await tv.getByRole('button',{name:'Pause'}).click();await tv.getByText('Befehl gesendet.',{exact:true}).waitFor();
  assert.equal((await commands()).length,4);
  // Held projection cannot revive after a role roundtrip or document visibility loss.
  for(const reason of ['role','hidden']){
   await page.evaluate(()=>{window.hold=true;window.release=null;window.openZone();});await page.waitForFunction(()=>!!window.release);
   const count=await scopeReads();
   await page.evaluate(reason=>{if(reason==='role'){window.role(false);window.role(true);}else window.hide();window.hold=false;window.release();},reason);
   await page.waitForTimeout(100);
   assert.equal(await tv.getByRole('button',{name:'Pause'}).count(),0);
   assert.equal((await commands()).length,4);assert.equal(await scopeReads(),count);
   await page.evaluate(()=>window.openZone());await tv.getByRole('button',{name:'Pause'}).waitFor();
  }
  await page.evaluate(()=>window.openFull());await pin.press('+');
  const full=host.locator('.brain-deep-media');await full.getByRole('button',{name:'Pause'}).waitFor();
  const old=await full.getByRole('button',{name:'Pause'}).elementHandle(),fullReads=await scopeReads();
  await page.evaluate(()=>window.registry());await old.evaluate(el=>el.click());
  assert.equal((await commands()).length,4,'old full Brain membership cannot send with unchanged player revision');
  assert.equal(await scopeReads(),fullReads);assert.equal(await full.getByRole('button',{name:'Pause'}).count(),0);
  const retry=host.getByRole('button',{name:'Zone im Brain neu lesen'});await retry.click();
  await pin.press('+');await full.getByRole('button',{name:'Pause'}).click();await full.getByText('Befehl gesendet.',{exact:true}).waitFor();
  assert.equal((await commands()).length,5);
  for(const reason of ['role','hidden']){
   const stale=await full.getByRole('button',{name:'Pause'}).elementHandle(),count=await scopeReads();
   await page.evaluate(reason=>{if(reason==='role'){window.role(false);window.role(true);}else window.hide();},reason);
   await stale.evaluate(el=>el.click());assert.equal((await commands()).length,5);
   assert.equal(await scopeReads(),count);assert.equal(await full.getByRole('button',{name:'Pause'}).count(),0);
   await page.evaluate(()=>{window.hold=true;window.release=null;});await retry.click();await page.waitForFunction(()=>!!window.release);
   const heldReads=await scopeReads();
   await page.evaluate(reason=>{if(reason==='role'){window.role(false);window.role(true);}else window.hide();window.hold=false;window.release();},reason);
   await page.waitForTimeout(100);
   assert.equal(await full.getByRole('button',{name:'Pause'}).count(),0);
   assert.equal((await commands()).length,5);assert.equal(await scopeReads(),heldReads);
   await retry.click();await pin.press('+');await full.getByRole('button',{name:'Pause'}).waitFor();
  }
  await full.getByRole('button',{name:'Lauter',exact:true}).click();await full.getByText('Befehl gesendet.',{exact:true}).waitFor();
  await full.getByRole('button',{name:'Leiser',exact:true}).click();await full.getByText('Befehl gesendet.',{exact:true}).waitFor();
  assert.deepEqual((await commands()).slice(-2).map(({kind,entity,value})=>({kind,entity,value})),[
   {kind:'volume_up',entity:'media_player.fixture_tv',value:undefined},{kind:'volume_down',entity:'media_player.fixture_tv',value:undefined}]);
  assert.equal((await commands()).length,7);
  const oldStep=await full.getByRole('button',{name:'Lauter',exact:true}).elementHandle();
  await page.evaluate(()=>{const el=document.querySelector('ps-zone-action'),h=el.ha,id='media_player.fixture_tv',row=h.states[id];el.hass={...h,states:{...h.states,[id]:{...row,attributes:{...row.attributes,group_members:[id,'media_player.foreign']}}}};});
  await oldStep.evaluate(el=>el.click());assert.equal((await commands()).length,7);assert.equal(await full.getByRole('button',{name:'Lauter',exact:true}).count(),0);
  await page.evaluate(()=>{const el=document.querySelector('ps-zone-action'),h=el.ha,id='media_player.fixture_tv',row=h.states[id];el.hass={...h,states:{...h.states,[id]:{...row,attributes:{...row.attributes,group_members:null,supported_features:0}}}};});
  await oldStep.evaluate(el=>el.click());assert.equal((await commands()).length,7);assert.equal(await full.getByRole('button',{name:'Lauter',exact:true}).count(),0);
  assert.equal(page.context().pages().length,1);assert.equal(await page.evaluate(()=>calls.filter(row=>row.type==='call_service').length),0);
  console.log((app?'App ':'Native ')+width+': revoked zone/full media controls, stale held projection and deliberate reopen verified');
  await page.close();
 }}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
