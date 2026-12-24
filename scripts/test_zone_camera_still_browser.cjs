'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{for(const width of process.env.PILOTSUITE_CAMERA_STILL_WIDTH?[Number(process.env.PILOTSUITE_CAMERA_STILL_WIDTH)]:[320,1280]){
 const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
 const source=path.resolve(__dirname,'../custom_components/pilotsuite_single_action'),assets={'zone.js':'zone.js','brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js','zone-camera-detail-v1.js':'zone_camera_detail.js'};
 await page.route('http://zone-still.fixture/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?route.fulfill({contentType:'text/javascript; charset=utf-8',path:path.join(source,file)}):route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><script src="/zone.js"></script>'});});
 await page.route(url=>url.hostname!=='zone-still.fixture'&&!(url.protocol==='blob:'&&url.origin==='http://zone-still.fixture'),route=>route.abort());await page.goto('http://zone-still.fixture/');
 await page.evaluate(()=>{
  const anchor='binary_sensor.demo_zone',ids=['camera.fixture_a','camera.fixture_b'],duplicate='camera.duplicate';
  const states={[anchor]:{entity_id:anchor,state:'off',attributes:{}}};for(const id of [...ids,duplicate])states[id]={entity_id:id,state:'idle',attributes:{friendly_name:id}};
  const scope={zone:'Fixture Zone',presence:'off',members:[],sensors:{items:[],truncated:false},subrooms:[],scenes:[]};
  const projection={...scope,device_scope:{cameras:[...ids,duplicate,duplicate],devices:ids.map((id,i)=>({id:'cam'+i,name:id,entities:[id]}))}};
  const panel=document.createElement('ps-zone-action');panel.start=()=>{};panel.anchor=anchor;panel.offline=false;window.panel=panel;
  window.calls=[];window.cameraAllowed=true;window.badImage=false;window.omitProof=false;window.hold=false;window.release=null;const callbacks=new Map();window.activeRegistry=()=>callbacks.size;
  window.emitRegistry=(type,data)=>callbacks.get(type)?.({data});const connection=Object.assign(new EventTarget(),{connected:true,subscribeEvents:async(cb,type)=>{callbacks.set(type,cb);return ()=>callbacks.delete(type);}});
  panel.ha={user:{id:'fixture',is_admin:true},connection,states,panelContract:{legacy:false},fetchWithAuth:async url=>{
   calls.push(['snapshot',url]);const id=url.split('/').at(-1);assertFixture(ids.includes(id));
   if(hold){hold=false;await new Promise(resolve=>window.release=resolve);}
   const broken=window.badImage;window.badImage=false;const png=broken?new Uint8Array([1,2,3]):Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJElEQVR4nGMQ2bKTpohh1IJRC0YtGLVg1IJRC0YtGLVgaFgAAPG2gz2WlWA3AAAAAElFTkSuQmCC'),c=>c.charCodeAt(0));return {ok:true,blob:async()=>new Blob([png],{type:'image/png'})};}};
  function assertFixture(ok){if(!ok)throw Error('fixture scope');}
  panel.call=async(op,args)=>{calls.push([op,args]);if(args.anchor)assertFixture(args.anchor===anchor);
   if(op==='workspace')return args.anchor?args.include_device_scope?projection:scope:{zones:[{anchor,name:'Fixture Zone',state:'off'}]};
   if(op==='brain_topology')return {rules:[]};if(op==='brain_runs')return {runs:[],active_paths:[]};
   if(op==='zone_camera_access'){assertFixture(ids.includes(args.entity));if(!cameraAllowed)throw Error('denied');const id=args.entity;return {anchor,entity:id,revision:'fixture-revision',authorized:true,canStream:true,...(!omitProof?{scope_watch:{schema:'pilotsuite/camera-watch/1',entity_ids:[anchor,id],registry_ids:['anchor-id',id+'-id'],area_ids:['office-area'],device_ids:[id+'-device'],label_ids:['habitus_zone','office']}}:{})};}
   throw Error('unsupported synthetic command '+op);
  };document.body.append(panel);window.openZone=()=>panel.showWorkspace();void openZone();
 });
 const card=page.locator('[data-ps-zone-camera-card="camera.fixture_a"]'),second=page.locator('[data-ps-zone-camera-card="camera.fixture_b"]');
 const pictures=()=>page.locator('[data-ps-zone-camera-card] img'),counts=()=>page.evaluate(()=>({photos:calls.filter(([op])=>op==='snapshot').length,access:calls.filter(([op])=>op==='zone_camera_access').length,scopes:calls.filter(([op,args])=>op==='workspace'&&args.include_device_scope).length,stream:calls.filter(([op])=>op==='zone_camera_stream').length}));
 await card.waitFor();assert.equal(await page.locator('[data-ps-zone-camera-card]').count(),2);await card.scrollIntoViewIfNeeded();
 try{await card.locator('img').waitFor();}catch(e){console.error(width,await counts(),await card.textContent(),await second.textContent());throw e;}assert.equal(await pictures().count(),1);assert.deepEqual(await counts(),{photos:1,access:3,scopes:1,stream:0});
 assert.deepEqual(await card.locator('img').evaluate(img=>[img.naturalWidth,img.naturalHeight]),[32,24]);
 const receipt=card.locator('.ps-camera-detail [role=status]');assert.match(await receipt.textContent(),/Abruf im Browser: .*Aufnahmezeit unbekannt/);const shown=await receipt.textContent();
 const src=await card.locator('img').getAttribute('src');await card.getByRole('button',{name:'Standbild vergrößern'}).click();assert.equal(await card.locator('img').getAttribute('src'),src);await card.getByRole('button',{name:'Standbild verkleinern'}).click();assert.deepEqual(await counts(),{photos:1,access:3,scopes:1,stream:0});assert.equal(await receipt.textContent(),shown);
 await page.evaluate(()=>emitRegistry('entity_registry_updated',{action:'update',entity_id:'camera.foreign',changes:{labels:['elsewhere']}}));assert.equal(await pictures().count(),1);
 await second.scrollIntoViewIfNeeded();if(!await second.locator('img').count())await second.getByRole('button',{name:'Standbild anzeigen'}).click();await second.locator('img').waitFor();assert.equal(await pictures().count(),1);assert.equal((await counts()).photos,2);
 await page.evaluate(()=>{window.cameraAllowed=false;emitRegistry('entity_registry_updated',{action:'update',entity_id:'camera.fixture_b',changes:{labels:['office']}});});await second.locator('img').waitFor({state:'detached'});assert.equal(await page.evaluate(()=>activeRegistry()),0);
 await second.getByRole('button',{name:'Standbild anzeigen'}).click();await second.getByText('Standbild nicht verfügbar.',{exact:true}).waitFor();assert.equal((await counts()).photos,2);
 await page.evaluate(()=>{window.cameraAllowed=true;window.omitProof=true;});await second.getByRole('button',{name:'Standbild anzeigen'}).click();await second.getByText('Standbild nicht verfügbar.',{exact:true}).waitFor();assert.equal((await counts()).photos,2);
 await page.evaluate(()=>{window.omitProof=false;window.hold=true;});await second.getByRole('button',{name:'Standbild anzeigen'}).click();await page.waitForFunction(()=>typeof window.release==='function');
 await page.evaluate(()=>{emitRegistry('area_registry_updated',{action:'update',area_id:'office-area',changes:{labels:['office']}});window.release();});await page.waitForTimeout(100);assert.equal(await pictures().count(),0);assert.equal((await counts()).photos,3);
 await second.getByRole('button',{name:'Standbild anzeigen'}).click();await second.locator('img').waitFor();await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});assert.equal(await pictures().count(),0);assert.equal(await page.evaluate(()=>activeRegistry()),0);
 await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});await page.waitForTimeout(100);assert.equal((await counts()).photos,4);
 // A transport-successful malformed bitmap must not become a visible still.
 await page.evaluate(()=>window.badImage=true);await second.getByRole('button',{name:'Standbild anzeigen'}).click();
 await second.getByText('Standbild nicht verfügbar.',{exact:true}).waitFor();assert.equal((await counts()).photos,5);
 assert.equal(await pictures().count(),0);assert.equal(await second.locator('.ps-camera-detail').count(),0);assert.equal(await page.evaluate(()=>activeRegistry()),0);
 // Leaving the ordinary selected route must clear its image and watch,
 // not automatically fetch a private image in the Full Brain.
 await second.getByRole('button',{name:'Standbild anzeigen'}).click();await second.locator('img').waitFor();
 const beforeFull=(await counts()).photos;await page.evaluate(()=>void panel.showNativeBrain('binary_sensor.demo_zone'));
 await page.getByText('Zonenkarte: Fixture Zone',{exact:true}).waitFor();assert.equal(await pictures().count(),0);assert.equal(await page.evaluate(()=>activeRegistry()),0);assert.equal((await counts()).photos,beforeFull);
 // Re-entering the same selected view establishes a new scope; actor loss
 // removes the current image and watch without opening a different route.
 await page.evaluate(()=>void openZone());await card.waitFor();await card.scrollIntoViewIfNeeded();
 if(!await card.locator('img').count()&&await second.locator('img').count())await card.getByRole('button',{name:'Standbild anzeigen'}).click();await card.locator('img').waitFor();
 await page.evaluate(()=>{panel.hass={...panel.ha,user:{...panel.ha.user,is_admin:false}};});assert.equal(await pictures().count(),0);assert.equal(await page.evaluate(()=>activeRegistry()),0);assert.equal((await counts()).stream,0);assert.equal(page.context().pages().length,1);
 console.log(width+': actual native zone still-only single visible budget, duplicate neutral, shared inventory, expand reuses same image, denied/late/watch/hidden/role released');await page.close();
}}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
