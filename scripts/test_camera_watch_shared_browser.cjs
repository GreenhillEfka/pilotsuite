'use strict';
// Actual two-camera selected-device view and existing scoped adapter. Only
// synthetic transport callbacks/blobs; no hardware/network camera requests.
const assert=require('node:assert/strict'),path=require('node:path');const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{for(const width of [320,1280])for(const app of [false,true]){
const page=await browser.newPage({viewport:{width,height:900}});const src=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');const files=app?{'brain-v7.js':'brain-v7.js','brain-scene-v5.js':'brain-scene-v5.js','zone-camera-detail-v1.js':'zone-camera-detail-v1.js'}:{'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js','zone-camera-detail-v1.js':'zone_camera_detail.js'};
await page.route('http://watch.fixture/**',r=>{const file=files[new URL(r.request().url()).pathname.split('/').pop()];return file?r.fulfill({contentType:'text/javascript',path:path.resolve(src,file)}):r.fulfill({contentType:'text/html',body:'<main></main><ps-zone-action></ps-zone-action>'});});await page.route(url=>url.hostname!=='watch.fixture'&&!(url.protocol==='blob:'&&url.origin==='http://watch.fixture'),r=>r.abort());await page.goto('http://watch.fixture/');await page.addScriptTag({path:path.resolve(src,app?'zone-v27.js':'zone.js')});
await page.evaluate(async app=>{
 const panel=document.querySelector('ps-zone-action');window.panel=panel;if(app)panel.dataset.pilotAppShell='true';const {mountNativeBrain}=await import('/brain-v7.js');
 const anchor='binary_sensor.demo',ids=['camera.a','camera.b'];const types=['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'];const subs=new Map();window.opened=0;window.stopped=0;window.photo=0;window.access=0;let seq=0;window.scope={};window.events=[];
 function subscribe(cb,type){const id=++seq;opened++;subs.set(id,{cb,type});return()=>{if(subs.delete(id))stopped++;};}
 const conn=Object.assign(new EventTarget(),{connected:true,subscribeEvents:async(cb,type)=>subscribe(cb,type)});
 const blob=()=>new Blob([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJElEQVR4nGMQ2bKTpohh1IJRC0YtGLVg1IJRC0YtGLVgaFgAAPG2gz2WlWA3AAAAAElFTkSuQmCC'),c=>c.charCodeAt(0))],{type:'image/png'});
 const states=Object.fromEntries(ids.map(id=>[id,{entity_id:id,state:'idle',attributes:{friendly_name:id}}]));
 panel.ha={user:{id:'fixture',is_admin:true},connection:conn,states,panelContract:{legacy:false},fetchWithAuth:async()=>{photo++;return {ok:true,blob:async()=>blob()};},watchCameraRegistry(cb){const disposers=types.map(type=>subscribe(event=>cb(type,event.data),type));return {ready:Promise.resolve(true),stop:()=>disposers.forEach(stop=>stop())};},readScopedCameraSnapshot:async req=>{if(!req.isCurrent())return null;photo++;return {...req,authorized:true,blob:blob()};}};
 panel.anchor=anchor;panel.offline=false;panel.call=async(op,args)=>{if(op!=='zone_camera_access'||args.anchor!==anchor||!ids.includes(args.entity))throw Error('wrong scope');access++;return {...args,authorized:true,revision:'r1',canStream:false,scope_watch:{schema:'pilotsuite/camera-watch/1',entity_ids:[anchor,args.entity],registry_ids:['anchor',args.entity+'-id'],area_ids:['office'],device_ids:[],label_ids:['habitus_zone','office']}};};
 window.emit=(type,data)=>{for(const {cb,type:t} of [...subs.values()])if(t===type)cb({data});};window.active=()=>subs.size;
 const adapter=panel.scopedCameraAdapter((zone,entity)=>zone===anchor&&ids.includes(entity),()=>window.scope);window.adapter=adapter;
 const brain=mountNativeBrain(document.querySelector('main'),[{anchor,name:'Zone'}],{onSelect:()=>{},onDrill:()=>{},memberName:id=>id,cameraAdapter:adapter});window.brain=brain;
 brain.showZone(anchor,[],[],true,false,[],{cameras:ids,devices:[{id:'dual',name:'Dual camera',entities:ids}]});brain.updateSensors(states);
},app);
await page.locator('[data-brain-key="device:dual"]').press('+');await page.waitForFunction(()=>document.querySelectorAll('.brain-deep-camera img').length===2);const measured=await page.evaluate(()=>({opened,active:active(),photo,access}));assert.deepEqual(measured,{opened:4,active:4,photo:2,access:app?2:4});
await page.evaluate(()=>emit('entity_registry_updated',{action:'update',entity_id:'camera.a',changes:{labels:['office']}}));await page.waitForFunction(()=>document.querySelectorAll('.brain-deep-camera img').length===1);assert.equal(await page.evaluate(()=>active()),4,'other camera keeps its same transport');assert.equal(await page.evaluate(()=>opened),4);
await page.locator('.native-brain-crumbs').getByRole('button',{name:'Zone',exact:true}).click();assert.equal(await page.evaluate(()=>active()),0);assert.equal(await page.evaluate(()=>stopped),4);
// New selected projection must not share old subscribers. Exercise the exact
// adapter's same-session scope boundary, late callback and last close.
const lifecycle=await page.evaluate(async()=>{
 const record=name=>(type)=>events.push([name,type]);
 const a=adapter.watch(record('old'));await a.ready;const b=adapter.watch(record('same'));await b.ready;
 const before={opened,active:active()};a.stop();emit('label_registry_updated',{label_id:'office'});
 scope={};const c=adapter.watch(record('new'));assertFixture(await c.ready);const changed={opened,active:active(),events:[...events]};
 emit('label_registry_updated',{label_id:'office'});panel.ha.connection.dispatchEvent(new Event('disconnected'));c.stop();b.stop();
 function assertFixture(v){if(!v)throw Error('watch not ready');}
 return {before,changed,final:{active:active(),events:[...events],stopped}};
});assert.deepEqual(lifecycle.before,{opened:8,active:4});assert.deepEqual(lifecycle.changed,{opened:12,active:4,events:[['same','label_registry_updated'],['same','disconnected']]});
assert.deepEqual(lifecycle.final,{active:0,events:[['same','label_registry_updated'],['same','disconnected'],['new','label_registry_updated'],['new','disconnected']],stopped:12});
// Stop both subscribers while initial delivery promises are unresolved.
const late=await page.evaluate(async app=>{
 let pending=[],live=0;const subscribe=()=>new Promise(resolve=>pending.push(()=>{live++;resolve(()=>live--);}));
 if(app)panel.ha.watchCameraRegistry=()=>{let closed=false;const stops=[];const ready=Promise.all(Array.from({length:4},()=>subscribe().then(stop=>{if(closed)stop();else stops.push(stop);}))).then(()=>!closed);return {ready,stop:()=>{closed=true;stops.splice(0).forEach(stop=>stop());}};};
 else panel.ha.connection.subscribeEvents=subscribe;
 const x=adapter.watch(()=>events.push(['late','event'])),y=adapter.watch(()=>events.push(['late','event']));await Promise.resolve();
 const count=pending.length;x.stop();y.stop();pending.forEach(resolve=>resolve());const ready=await Promise.all([x.ready,y.ready]);return {count,live,ready};
},app);assert.deepEqual(late,{count:4,live:0,ready:[false,false]});
console.log(`${width} ${app?'App':'Native'}: two cameras, ${measured.opened} transport subscriptions (baseline8), individual image/access unchanged; exact per-entity invalidation, last close, new scope, disconnect, late pending released`);await page.close();
}}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
