'use strict';
// Actual native Zone + Mini/Full Brain, only synthetic same-origin camera transport.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const root=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
 const assets={'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js','zone-camera-detail-v1.js':'zone_camera_detail.js'};
 try{for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://camera-semantic.fixture/**',async route=>{
   const request=new URL(route.request().url()),name=assets[request.pathname.split('/').pop()];
   if(request.pathname.startsWith('/api/hls/')){await new Promise(r=>setTimeout(r,2000));return route.abort().catch(()=>{});}
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='camera-semantic.fixture'&&!(url.protocol==='blob:'&&url.origin==='http://camera-semantic.fixture'),route=>route.abort());
  await page.goto('http://camera-semantic.fixture/');await page.addScriptTag({path:path.join(root,'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const anchor='binary_sensor.demo_zone',id='camera.fixture',revision='native-camera-fixture';
   const sample={entity_id:id,state:'idle',attributes:{friendly_name:'Testkamera'}};
   const states={[id]:sample};
   const scope_watch={schema:'pilotsuite/camera-watch/1',entity_ids:[anchor,id],registry_ids:['anchor-id','camera-id'],
    area_ids:['office-area'],device_ids:['camera-device'],label_ids:['habitus_zone','office']};
   const registryCallbacks=new Map(),connection=Object.assign(new EventTarget(),{connected:true,
    subscribeEvents:async (callback,type)=>{registryCallbacks.set(type,callback);return ()=>registryCallbacks.delete(type);}});
   window.emitRegistry=(type,data)=>registryCallbacks.get(type)?.({data});
   window.activeRegistry=()=>registryCallbacks.size;
   window.cameraCalls=[];window.cameraAllowed=true;window.holdAccess=false;window.releaseAccess=null;
   const supports=HTMLMediaElement.prototype.canPlayType;
   HTMLMediaElement.prototype.canPlayType=function(type){return type==='application/vnd.apple.mpegurl'?'maybe':supports.call(this,type);};
   HTMLMediaElement.prototype.play=()=>Promise.resolve();
   const hass={connection,user:{id:'fixture',is_admin:true},states,
    fetchWithAuth:async url=>{
     cameraCalls.push(['snapshot',url]);
     if(url!=='/api/camera_proxy/'+id)throw Error('wrong camera');
     const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJElEQVR4nGMQ2bKTpohh1IJRC0YtGLVg1IJRC0YtGLVgaFgAAPG2gz2WlWA3AAAAAElFTkSuQmCC'),c=>c.charCodeAt(0));
     return {ok:true,blob:async()=>new Blob([bytes],{type:'image/png'})};
    },
    callWS:async req=>{
     window.cameraRecovery?.reads.push({...req});
     if(req.type.endsWith('/workspace')){
      if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
      return {zone:'Testzone',presence:'off',sensors:{items:[],truncated:false},members:[],
       ...(req.include_device_scope?{device_scope:{cameras:[id],devices:[{id:'cam',name:'Testkamera',entities:[id]}]}}:{})};
     }
     if(req.type.endsWith('/brain_topology'))return {rules:[]};
     if(req.type.endsWith('/zone_camera_access')){
      cameraCalls.push(['access',req.anchor,req.entity]);
      if(req.anchor!==anchor||req.entity!==id)throw Error('wrong scope');
      if(holdAccess){holdAccess=false;await new Promise(resolve=>window.releaseAccess=resolve);}
      return {anchor,entity:id,revision,authorized:cameraAllowed,canStream:true,scope_watch};
     }
     if(req.type.endsWith('/zone_camera_stream')){
      cameraCalls.push(['stream',req.anchor,req.entity]);
      if(req.anchor!==anchor||req.entity!==id||req.revision!==revision||!cameraAllowed)throw Error('wrong scope');
      return {anchor,entity:id,revision,authorized:true,path:'/api/hls/'+'a'.repeat(64)+'/master_playlist.m3u8'};
     }
     throw Error('unavailable fixture: '+req.type);
    }};
   el.hass=hass;window.openFull=()=>el.openView('brain',{anchor});
   window.changeRole=()=>el.hass={...hass,user:{...hass.user,is_admin:false}};
   window.invalidate=()=>{hass.states={...hass.states,[id]:{...sample,state:'unavailable'}};el.hass={...hass};};
   el.openView('zones',{anchor});
  });
  const streams=()=>page.evaluate(()=>cameraCalls.filter(row=>row[0]==='stream').length);
  for(const mode of ['mini','full']){
   let scope=host;
   if(mode==='mini'){scope=host.locator('[data-ps-mini-brain]');if(!await scope.evaluate(el=>el.open))await scope.locator('summary').first().click();}
   else await page.evaluate(()=>window.openFull());
   const device=scope.locator('.native-brain-markers button[data-brain-key="device:cam"]');await device.waitFor();
   const before=await streams();await device.hover();assert.equal(await streams(),before);await device.press('+');
   const detail=scope.locator('.brain-deep-camera');try{await detail.getByRole('img',{name:'Standbild der Kamera',exact:true}).waitFor();}catch(e){console.error(await page.evaluate(()=>cameraCalls),await scope.textContent());throw e;}assert.equal(await streams(),before);assert.deepEqual(await detail.locator('img').evaluate(img=>[img.naturalWidth,img.naturalHeight]),[32,24]);assert.match(await detail.locator('.ps-camera-detail [role=status]').textContent(),/Abruf im Browser: .*Aufnahmezeit unbekannt/);
   const pin=scope.locator('.native-brain-markers button[data-brain-key="camera.fixture"]');
   await pin.press('+');const video=detail.locator('video');await video.waitFor({state:'attached'});
   assert.equal(await streams(),before+1);assert.equal(await video.getAttribute('src'),'/api/hls/'+'a'.repeat(64)+'/master_playlist.m3u8');
   await pin.press('+');assert.equal(await streams(),before+1);
   const untouched=await page.evaluate(()=>cameraCalls.length);
   await page.evaluate(()=>{emitRegistry('entity_registry_updated',{action:'update',entity_id:'camera.foreign',changes:{labels:['elsewhere']}});
    emitRegistry('area_registry_updated',{action:'update',area_id:'different',changes:{labels:['office']}});
    emitRegistry('entity_registry_updated',{action:'update',entity_id:'camera.fixture',changes:{name:'Renamed'}});});
   await page.waitForTimeout(100);assert.equal(await video.count(),1);
   assert.equal(await page.evaluate(()=>cameraCalls.length),untouched);assert.equal(await page.evaluate(()=>activeRegistry()),4);
   const previous=await video.elementHandle();await pin.press('-');
   assert.equal(await video.count(),0);assert.equal(await previous.getAttribute('src'),null);
   await detail.getByRole('img',{name:'Standbild der Kamera',exact:true}).waitFor();
   await page.evaluate(()=>{window.holdAccess=true;window.releaseAccess=null;});await pin.press('+');
   await page.waitForFunction(()=>typeof window.releaseAccess==='function');
   await page.evaluate(()=>emitRegistry('area_registry_updated',{action:'update',area_id:'office-area',changes:{labels:['office']}}));
   await detail.getByText('Kamerazugriff oder Zuordnung geändert. Standbild bei Bedarf erneut öffnen.',{exact:true}).waitFor();
   assert.equal(await detail.locator('img,video').count(),0);assert.equal(await page.evaluate(()=>activeRegistry()),0);
   await page.evaluate(()=>window.releaseAccess());await page.waitForTimeout(100);
   assert.equal(await video.count(),0);assert.equal(await streams(),before+1);
   await pin.press('+');assert.equal(await streams(),before+1,'registry invalidation needs explicit preview');
   await detail.getByRole('button',{name:'Standbild erneut öffnen',exact:true}).click();await detail.locator('img').waitFor({state:'attached'});
   await pin.press('+');await video.waitFor({state:'attached'});assert.equal(await streams(),before+2);
   const liveHandle=await video.elementHandle();
   await page.evaluate(()=>{window.cameraAllowed=false;emitRegistry('entity_registry_updated',{action:'update',entity_id:'camera.fixture',changes:{labels:['office']}});});
   assert.equal(await video.count(),0);assert.equal(await liveHandle.getAttribute('src'),null);assert.equal(await detail.locator('img').count(),0);
   assert.equal(await page.evaluate(()=>activeRegistry()),0);
   await pin.press('+');assert.equal(await streams(),before+2);
   await page.evaluate(()=>window.cameraAllowed=true);
   await detail.getByRole('button',{name:'Standbild erneut öffnen',exact:true}).click();await detail.locator('img').waitFor({state:'attached'});
   await pin.press('+');await video.waitFor({state:'attached'});assert.equal(await streams(),before+3);
   const hiddenVideo=await video.elementHandle();
   const miniCalls=mode==='mini'?await page.evaluate(()=>cameraCalls.length):null;
   if(mode==='full')await page.evaluate(()=>{window.cameraRecovery={reads:[],offset:cameraCalls.length};});
   await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
   assert.equal(await hiddenVideo.getAttribute('src'),null);
   assert.equal(await detail.locator('video,img').count(),0);
   await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
   assert.equal(await detail.locator('video,img').count(),0);assert.equal(await streams(),before+3);assert.equal(await page.evaluate(()=>activeRegistry()),0);
   if(mode==='mini'){
    const reread=scope.getByRole('button',{name:'Zonenstruktur neu lesen',exact:true});
    await reread.click({trial:true}); // Check actionability without requesting another projection.
    assert.equal(await reread.evaluate(el=>el.closest('details')?.open&&typeof el.onclick==='function'),true);
    assert.equal(await detail.count(),0);
    assert.deepEqual(await page.evaluate(()=>[cameraCalls.length,activeRegistry()]),[miniCalls,0]);
   }
   console.log(width+': native '+mode+' camera exact dependency watch, unrelated/name-only stable, relevant/pending/hidden teardown, no duplicate');
  }
  const detail=host.locator('.brain-deep-camera'),pin=host.locator('.native-brain-markers button[data-brain-key="camera.fixture"]');
  // Hiding retires the Full selection. Only a deliberate reread can restore its device marker.
  const recovery=()=>page.evaluate(()=>[window.cameraRecovery.reads,cameraCalls.slice(window.cameraRecovery.offset),activeRegistry()]);
  const reread=host.getByRole('button',{name:'Zone im Brain neu lesen',exact:true});
  await reread.waitFor();assert.equal(await detail.count(),0);assert.deepEqual(await recovery(),[[],[],0]);
  await reread.click();
  const device=host.locator('.native-brain-markers button[data-brain-key="device:cam"]');await device.waitFor();
  const anchor='binary_sensor.demo_zone',entity='camera.fixture';
  const reads=[{type:'pilotsuite_single_action/workspace',anchor,include_device_scope:true,include_rule_parameters:true},
   {type:'pilotsuite_single_action/brain_topology',anchor}];
  assert.equal(await detail.count(),0);assert.deepEqual(await recovery(),[reads,[],0]);
  await page.evaluate(()=>window.cameraAllowed=false);
  await device.press('+');
  await detail.getByText('Kameradetail derzeit nicht verfügbar.',{exact:true}).waitFor();
  const before=await streams();await pin.press('+');assert.equal(await streams(),before);
  await page.evaluate(()=>window.cameraAllowed=true);
  assert.deepEqual(await recovery(),[[...reads,{type:'pilotsuite_single_action/zone_camera_access',anchor,entity}],[['access',anchor,entity]],0]);
  assert.equal(await detail.locator('img,video').count(),0);
  await detail.getByRole('button',{name:'Standbild erneut öffnen',exact:true}).click();await detail.locator('img').waitFor({state:'attached'});
  assert.equal(await streams(),before);
  await pin.press('+');await detail.locator('video').waitFor({state:'attached'});
  const roleVideo=await detail.locator('video').elementHandle();await page.evaluate(()=>window.changeRole());
  assert.equal(await host.locator('.ps-camera-detail video,.ps-camera-detail img').count(),0);assert.equal(await roleVideo.getAttribute('src'),null);assert.equal(await streams(),before+1);assert.equal(await page.evaluate(()=>activeRegistry()),0);
  assert.equal(page.context().pages().length,1);await page.close();
 }}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
