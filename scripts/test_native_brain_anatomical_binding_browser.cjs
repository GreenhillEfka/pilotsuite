'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=name=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
const assets={
 'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js',
 'brain-anatomy-renderer-v1.js':'brain_anatomy_renderer.js','brain-anatomy-paint-v1.js':'brain_anatomy_paint.js',
 'brain-anatomy-slots-v1.js':'brain_anatomy_slots.js','brain-anatomy-preferences-v1.js':'brain_anatomy_preferences.js',
 'brain-anatomy-vertices-v1.bin':'brain-anatomy-vertices-v1.bin','brain-anatomy-indices-v1.bin':'brain-anatomy-indices-v1.bin',
 'brain-anatomy-segments-v1.json':'brain-anatomy-segments-v1.json'};
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const origin='https://native-brain.test',instance='e'.repeat(64),actor='synthetic-actor';
   const anchor='binary_sensor.synthetic_zone',visual='registry:'+'b'.repeat(32),other='registry:'+'a'.repeat(32);
   const key='pilotsuite.brain-anatomy-slots.v1:'+actor+':'+instance;
   await page.route(origin+'/**',req=>{
    const name=new URL(req.request().url()).pathname.slice(1),file=assets[name];
    if(file)return req.fulfill({path:source(file),contentType:name.endsWith('.bin')?'application/octet-stream':name.endsWith('.json')?'application/json':'application/javascript'});
    return req.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
   });
   await page.goto(origin+'/');
   await page.addScriptTag({path:source('zone.js')});
   await page.evaluate(({instance,actor,anchor,visual,other})=>{
    window.draws=[];window.calls=[];
    const draw=WebGLRenderingContext.prototype.drawElements,uniform=WebGLRenderingContext.prototype.uniform3f;
    WebGLRenderingContext.prototype.uniform3f=function(location,...values){
     if(values.every(x=>x>=0&&x<=1.23))this.lastTint=values;
     return uniform.call(this,location,...values);
    };
    WebGLRenderingContext.prototype.drawElements=function(mode,count,type,offset){
     window.draws.push({count,offset,tint:this.lastTint});return draw.call(this,mode,count,type,offset);
    };
    window.scopeInstance=instance;window.missing=false;
    const host=document.querySelector('ps-zone-action'),connection=Object.assign(new EventTarget(),{connected:true});
    const states={[anchor]:{entity_id:anchor,state:'off',attributes:{device_class:'presence'}}};
    host.hass={connection,user:{id:actor,is_admin:true},states,callWS:async req=>{
     calls.push(req);
     if(req.type.endsWith('/workspace')){
      if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off',visual_id:visual},{anchor:'binary_sensor.other_zone',name:'Andere Zone',state:'off',...(!window.partial?{visual_id:other}:{})}],
       ...(!window.missing?{visual_instance_id:window.scopeInstance}:{})};
      return {zone:'Testzone',presence:'off',members:[],sensors:{items:[],truncated:false},subrooms:[],scenes:[],thermostats:[],vacuums:[],
       ...(!window.missing?{visual_id:visual,visual_instance_id:window.scopeInstance}:{})};
     }
     if(req.type.endsWith('/brain_topology'))return {rules:[]};
     return {};
    }};
    host.openView('brain');
    window.host=host;
   },{instance,actor,anchor,visual,other});
   const panel=page.locator('ps-zone-action'),toggle=panel.getByRole('checkbox',{name:'Anatomische Kontur (neutrale Vorschau)',exact:true});
   const record=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
   await toggle.waitFor();
   assert.equal(await toggle.isChecked(),true);
   const before=await page.evaluate(()=>calls.length);
   await panel.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor();
   assert.equal(await page.evaluate(()=>calls.length),before);
   const first=await record();assert.deepEqual(first.assignments,[[other,0],[visual,1]]);
   const full=(await page.evaluate(()=>draws)).slice(-14);
   assert.equal(full.length,14);
   assert.deepEqual(full[1].tint,[0x24/255,0xb6/255,0xa6/255]);
   assert.equal(await panel.locator('[data-zone-volume="'+anchor+'"]').getAttribute('fill'),'#24b6a6');
   const figure=panel.locator('.brain-figure'),hulls=figure.locator('.brain-zone-hull');
   assert.equal(await figure.getAttribute('data-anatomy-fully-bound'),'');
   assert(await hulls.evaluateAll(rows=>rows.every(el=>getComputedStyle(el).fillOpacity==='0')),'successful fully bound anatomy has no competing symbolic fills');
   const exactPin=panel.getByRole('button',{name:'In Testzone zoomen',exact:true});await exactPin.focus();
   const focused=figure.locator('.brain-zone-hull.is-focused');assert.equal(await focused.count(),1);
   assert(await focused.evaluate(el=>getComputedStyle(el).fillOpacity==='0'&&getComputedStyle(el).strokeOpacity==='1'&&getComputedStyle(el).strokeDasharray!=='none'));
   await toggle.focus();await toggle.uncheck();assert.equal(await figure.getAttribute('data-anatomy-fully-bound'),null);
   assert(await hulls.evaluateAll(rows=>rows.every(el=>Number(getComputedStyle(el).fillOpacity)>0)),'explicit symbolic fallback keeps its actual filled regions');
   await toggle.check();await panel.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor();
   assert.equal(await figure.getAttribute('data-anatomy-fully-bound'),'');

   // Existing state feed is the sole source. Verify actual mesh range tint,
   // not CSS or a badge standing in for the anatomical segment.
   const feed=state=>page.evaluate(({anchor,state})=>{
     const h=host.ha;host.hass={...h,states:{...h.states,[anchor]:{entity_id:anchor,...state}}};
   },{anchor,state});
   const tints=()=>page.evaluate(offset=>draws.filter(r=>r.offset===offset).slice(-8).map(r=>r.tint),full[1].offset);
   const requestCount=await page.evaluate(()=>calls.length);
   await feed({state:'on',attributes:{}});
   await page.waitForTimeout(600);
   const animated=await tints();
   assert(new Set(animated.map(JSON.stringify)).size>1,'verified active mesh segment pulses');
   const untouched=await page.evaluate(offset=>draws.filter(r=>r.offset===offset).slice(-8).map(r=>r.tint),full[0].offset);
   assert(untouched.every(t=>JSON.stringify(t)===JSON.stringify(full[0].tint)),'other segment unchanged');
   await page.emulateMedia({reducedMotion:'reduce'});
   await page.waitForFunction(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);await page.waitForTimeout(800);
   const stopped=await page.evaluate(()=>draws.length);
   await page.waitForTimeout(400);
   assert.equal(await page.evaluate(()=>draws.length),stopped,'reduced motion stops animation');
   assert.notDeepEqual((await tints()).at(-1),full[1].tint,'static presence emphasis');
   await feed({state:'on',attributes:{assumed_state:true}});
   assert.deepEqual((await tints()).at(-1),full[1].tint,'assumed presence is neutral');
   await feed({state:'on',attributes:{restored:true}});
   assert.deepEqual((await tints()).at(-1),full[1].tint,'restored presence is neutral');
   await feed({state:'off',attributes:{}});
   assert.deepEqual((await tints()).at(-1),full[1].tint);
   assert.equal(await page.evaluate(()=>calls.length),requestCount,'no extra HA reads');
   await page.emulateMedia({reducedMotion:'no-preference'});

   await panel.getByRole('button',{name:'In Testzone zoomen',exact:true}).click();
   await panel.getByText('Zonenkarte: Testzone',{exact:true}).waitFor();
   await panel.getByRole('button',{name:'Zone bedienen',exact:true}).click();
   const mini=panel.locator('[data-ps-mini-brain]');
   await mini.locator(':scope > summary').waitFor();
   await mini.getByText(/Dieselbe anatomische Zone/).waitFor();
   assert.deepEqual((await page.evaluate(()=>draws)).at(-1),full[1]);
   assert.equal(await mini.locator('.brain-overview-swatch[data-zone-key="'+anchor+'"] circle').getAttribute('fill'),'#24b6a6');
   assert.deepEqual(await record(),first);
   assert.equal(await mini.evaluate(el=>el.open),true);
   // The integrated selected-zone scheduler now opens and loads Mini once.
   // The earlier full-zone drill and the selected-zone Mini each have one
   // exact topology/device-scope request, with no extra manual graph read.
   assert.deepEqual(await page.evaluate(()=>calls.filter(req=>req.type.endsWith('/brain_topology')).map(req=>req.anchor)),[anchor,anchor]);
   assert.deepEqual(await page.evaluate(()=>calls.filter(req=>req.type.endsWith('/workspace')&&req.include_device_scope).map(req=>req.anchor)),[anchor,anchor]);
   assert.equal(await mini.getByRole('button',{name:'Regelstruktur und Gerätegruppen laden'}).isVisible(),false);
   await mini.locator(':scope > summary').click();
   await mini.locator('.brain-panel').waitFor({state:'detached'});
   const beforeGraph=await page.evaluate(()=>calls.length);
   await page.evaluate(()=>window.scopeInstance='f'.repeat(64));
   // A mismatch invalidates previously scoped anatomy on the next exact read.
   await mini.locator(':scope > summary').click();
   await mini.getByText(/Zonenstruktur und aktuelle Entitäten\./).waitFor();
   await mini.getByText(/Neutrale Gesamtkontur · Segmentzuordnung nicht bestätigt/).waitFor();
   assert.equal(await mini.locator('canvas').count(),1);
   assert.deepEqual(await page.evaluate(n=>calls.slice(n).map(req=>[req.type.split('/').at(-1),req.anchor]).sort(),beforeGraph),[['brain_topology',anchor],['workspace',anchor]]);
   await mini.locator(':scope > summary').click();
   await mini.locator('.brain-panel').waitFor({state:'detached'});
   await mini.locator(':scope > summary').click();
   await mini.getByText(/Zonenstruktur und aktuelle Entitäten\./).waitFor();
   await mini.getByText(/Neutrale Gesamtkontur · Segmentzuordnung nicht bestätigt/).waitFor();
   assert.equal(await mini.locator('canvas').count(),1);
   assert.deepEqual(await record(),first);
   assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('pilotsuite.brain-anatomy-slots.v1:')).length),1);
   // Partial identity must not suppress the existing symbolic zones even
   // when a neutral/partial anatomical underlay can still draw.
   await page.evaluate(()=>{window.scopeInstance='e'.repeat(64);window.partial=true;window.host.openView('brain');});
   await toggle.waitFor();await panel.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor();
   assert.equal(await figure.getAttribute('data-anatomy-fully-bound'),null);
   assert.equal(await figure.getAttribute('data-anatomy-underlay'),'true');
   assert(await hulls.evaluateAll(rows=>rows.length>0&&rows.every(el=>Number(getComputedStyle(el).fillOpacity)>0)),'partial anatomy retains symbolic fills');
   await figure.locator('canvas.brain-anatomy-underlay').evaluate(el=>el.dispatchEvent(new Event('webglcontextlost',{cancelable:true})));
   await panel.getByText(/Anatomische Kontur nicht verfügbar/).waitFor();
   assert.equal(await figure.getAttribute('data-anatomy-underlay'),null);
   assert.equal(await figure.getAttribute('data-anatomy-fully-bound'),null);
   assert(await hulls.evaluateAll(rows=>rows.length>0&&rows.every(el=>Number(getComputedStyle(el).fillOpacity)>0)),'lost WebGL context retains original symbolic map');
   // Suspend first metadata load under a new instance, then revoke the
   // authenticated actor before the old projection can create a preference.
   let release,seen;
   const hit=new Promise(resolve=>{seen=resolve;});
   await page.route(origin+'/brain-anatomy-segments-v1.json',async req=>{
    await new Promise(resolve=>{release=resolve;seen();});
    try{await req.fulfill({path:source('brain-anatomy-segments-v1.json'),contentType:'application/json'});}catch{}
   });
   await page.evaluate(()=>{window.partial=false;window.scopeInstance='f'.repeat(64);window.host.openView('brain');});
   await toggle.waitFor();assert.equal(await toggle.isChecked(),true);await hit;
   await page.evaluate(()=>{window.host.hass={...window.host.ha,user:{id:'revoked-fixture-actor',is_admin:false}};});
   release();
   await page.waitForTimeout(100);
   assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('pilotsuite.brain-anatomy-slots.v1:')).length),1);
   assert.deepEqual(await record(),first);
   assert.equal(await panel.locator('canvas.brain-anatomy-underlay').count(),0);
   console.log(width+': actual native HA panel fixture same full/Mini range and color, mismatch neutral, existing scoped reads only');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
