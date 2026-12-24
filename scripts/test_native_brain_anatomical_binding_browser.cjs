'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=name=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
const appSource=name=>path.resolve(__dirname,'../pilotsuite/pilotsuite/web/app-panel',name);
const assets={
 'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js',
 'brain-anatomy-renderer-v1.js':'brain_anatomy_renderer.js','brain-anatomy-paint-v1.js':'brain_anatomy_paint.js',
 'brain-anatomy-slots-v1.js':'brain_anatomy_slots.js','brain-anatomy-preferences-v1.js':'brain_anatomy_preferences.js',
 'brain-anatomy-vertices-v1.bin':'brain-anatomy-vertices-v1.bin','brain-anatomy-indices-v1.bin':'brain-anatomy-indices-v1.bin',
 'brain-anatomy-segments-v1.json':'brain-anatomy-segments-v1.json'};
const vertices=fs.readFileSync(source('brain-anatomy-vertices-v1.bin')),indices=fs.readFileSync(source('brain-anatomy-indices-v1.bin'));
const segments=JSON.parse(fs.readFileSync(source('brain-anatomy-segments-v1.json')));
function trianglePoint(slot){
 const {start,count,center}=segments.find(row=>row.id===slot);
 let best=Infinity,point=null;
 const vertex=index=>{const offset=indices.readUInt32LE(index*4)*24;return [0,4,8].map(n=>vertices.readFloatLE(offset+n));};
 for(let index=start;index<start+count;index+=3){
  const [a,b,c]=[vertex(index),vertex(index+1),vertex(index+2)];
  const u=b.map((value,k)=>value-a[k]),v=c.map((value,k)=>value-a[k]);
  if(u[1]*v[2]===u[2]*v[1]&&u[2]*v[0]===u[0]*v[2]&&u[0]*v[1]===u[1]*v[0])continue;
  const candidate=a.map((value,k)=>(value+b[k]+c[k])/3);
  const distance=candidate.reduce((sum,value,k)=>sum+(value-center[k])**2,0);
  if(distance<best){point=candidate;best=distance;}
 }
 assert(point,'actual triangle available for slot');
 return point;
}
function projectedPoint(point,projection,width,height){
 const {modelCenter:center,modelScale:[scale],rotation:[cy,sy,cp,sp],lens:[distance,xFocal,yFocal],pan:[panX,panY]}=projection;
 const [x,y,z]=point.map((value,k)=>(value-center[k])*scale);
 const side=cy*x+sy*z,forward=cy*z-sy*x,depth=distance-sp*y-cp*forward;
 return {x:(1+side*xFocal/depth+panX)*width/2,y:(1-(cp*y-sp*forward)*yFocal/depth-panY)*height/2};
}
function visibleRange(range,projection){
 const {modelCenter:center,modelScale:[scale],rotation:[cy,sy,cp,sp],lens:[distance,xFocal,yFocal],pan:[panX,panY]}=projection;
 let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
 for(let i=range.offset/2;i<range.offset/2+range.count;i++){
  const start=indices.readUInt32LE(i*4)*24;
  const [x,y,z]=[0,4,8].map((offset,k)=>(vertices.readFloatLE(start+offset)-center[k])*scale);
  const side=cy*x+sy*z,forward=cy*z-sy*x,depth=distance-(sp*y+cp*forward);
  assert(depth>0,'selected mesh lies in front of camera');
  const sx=side*xFocal/depth+panX,syScreen=(cp*y-sp*forward)*yFocal/depth+panY;
  minX=Math.min(minX,sx);maxX=Math.max(maxX,sx);minY=Math.min(minY,syScreen);maxY=Math.max(maxY,syScreen);
 }
 return {minX,maxX,minY,maxY};
}

(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const app of [false,true])for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const origin='https://native-brain.test',instance='e'.repeat(64),actor='synthetic-actor';
   const anchor='binary_sensor.synthetic_zone',visual='registry:'+'b'.repeat(32),other='registry:'+'a'.repeat(32);
   const key='pilotsuite.brain-anatomy-slots.v1:'+actor+':'+instance;
   await page.route(origin+'/**',req=>{
    const name=new URL(req.request().url()).pathname.slice(1),file=assets[name];
    if(file)return req.fulfill({path:app?appSource(name):source(file),contentType:name.endsWith('.bin')?'application/octet-stream':name.endsWith('.json')?'application/json':'application/javascript'});
    return req.fulfill({contentType:'text/html',body:app?'<ps-zone-action data-pilot-app-shell="true"></ps-zone-action>':'<ps-zone-action></ps-zone-action>'});
   });
   await page.goto(origin+'/');
   await page.addScriptTag({path:app?appSource('zone-v27.js'):source('zone.js')});
   await page.evaluate(({instance,actor,anchor,visual,other})=>{
    window.draws=[];window.calls=[];
    const glPrototype=WebGLRenderingContext.prototype,draw=glPrototype.drawElements,locationOf=glPrototype.getUniformLocation,locations=new WeakMap();
    glPrototype.getUniformLocation=function(program,name){const result=locationOf.call(this,program,name);if(result)locations.set(result,name);return result;};
    for(const method of ['uniform1f','uniform2f','uniform3f','uniform4f']){
     const assign=glPrototype[method];
     glPrototype[method]=function(location,...values){
      const name=locations.get(location);
      if(name==='baseColor')this.lastTint=values;
      else if(name){this.projection??={};this.projection[name]=values;}
      return assign.call(this,location,...values);
     };
    }
    WebGLRenderingContext.prototype.drawElements=function(mode,count,type,offset){
     window.draws.push({count,offset,tint:this.lastTint});window.lastProjection=this.projection;return draw.call(this,mode,count,type,offset);
    };
    window.scopeInstance=instance;window.missing=false;
    const host=document.querySelector('ps-zone-action'),connection=Object.assign(new EventTarget(),{connected:true});
    const roster=Array.from({length:18},(_,i)=>({entity:(i<8?'sensor.':i<13?'light.':'input_boolean.')+'fixture_inventory_'+i,name:'Fixture Inventar '+i}));
    const states={[anchor]:{entity_id:anchor,state:'off',attributes:{device_class:'presence'}}};
    for(const [i,row] of roster.entries())states[row.entity]={entity_id:row.entity,state:i<8?String(i):'on',attributes:i<8?{unit_of_measurement:'°C',device_class:'temperature'}:{}};
    host.hass={connection,user:{id:actor,is_admin:true},states,entities:{[anchor]:{}},panelContract:{mode:'native',nativeEntry:true},callWS:async req=>{
     calls.push(req);
     if(req.type.endsWith('/workspace')){
      if(!req.anchor){
       const reply={zones:[{anchor,name:'Testzone',state:'off',visual_id:visual},{anchor:'binary_sensor.other_zone',name:'Andere Zone',state:'off',...(!window.partial?{visual_id:other}:{})}],
        ...(!window.missing?{visual_instance_id:window.scopeInstance}:{})};
       if(window.holdOverview){window.holdOverview=false;await new Promise(resolve=>{window.releaseOverview=resolve;});}
       return reply;
      }
      return {zone:'Testzone',presence:'off',members:roster.slice(8),sensors:{items:window.rosterIncomplete?[]:roster.slice(0,8).map((row,i)=>({...row,state:String(i),unit:'°C'})),truncated:!!window.rosterIncomplete},subrooms:[],scenes:[],thermostats:[],vacuums:[],
       ...(!window.missing?{visual_id:visual,visual_instance_id:window.scopeInstance}:{})};
     }
     if(req.type.endsWith('/brain_topology'))return window.rosterIncomplete?{}:{rules:[]};
     return {};
    }};
    window.host=host;
   },{instance,actor,anchor,visual,other});
   const panel=page.locator('ps-zone-action'),toggle=panel.getByRole('checkbox',{name:'Anatomische Kontur (neutrale Vorschau)',exact:true});
   const record=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
   // Ordinary first entry is the Habitus overview, not the separate Brain.
   const zoneList=panel.locator('[data-ps-zone-overview]');
   await zoneList.waitFor();
   const seeded=await record();assert.deepEqual(seeded?.assignments,[[other,0],[visual,1]]);
   assert.equal(await page.evaluate(()=>calls.filter(req=>req.type.endsWith('/workspace')&&!req.anchor).length),1,'same existing overview read');
   await zoneList.locator('button').filter({hasText:'Testzone'}).first().click();
   const firstMini=panel.locator('[data-ps-mini-brain]');
   const complete=firstMini.locator('[data-brain-complete-inventory]');
   await complete.waitFor();
   assert.equal(await complete.getAttribute('open'),'');
   assert.equal(await complete.locator('[data-brain-inventory-entity]').count(),18);
   for(let i=0;i<18;i++)assert.equal(await complete.getByText('Fixture Inventar '+i,{exact:true}).count(),1);
   assert.match(await complete.locator('[data-brain-inventory-entity="sensor.fixture_inventory_7"]').textContent(),/7 °C/);
   await page.evaluate(()=>{const ha=window.host.ha,key='sensor.fixture_inventory_7';window.savedInventory=ha.states[key];window.host.hass={...ha,states:{...ha.states,[key]:{...ha.states[key],entity_id:'sensor.foreign'}}};});
   assert.match(await complete.locator('[data-brain-inventory-entity="sensor.fixture_inventory_7"]').textContent(),/Nicht verfügbar/);
   await page.evaluate(()=>{const ha=window.host.ha;window.host.hass={...ha,states:{...ha.states,'sensor.fixture_inventory_7':window.savedInventory}};});
   assert.match(await complete.locator('[data-brain-inventory-entity="sensor.fixture_inventory_7"]').textContent(),/7 °C/);
   assert.match(await complete.locator('[data-brain-inventory-entity="input_boolean.fixture_inventory_17"]').textContent(),/Ein/);
   assert(await complete.locator('.brain-inventory-entry').evaluateAll(rows=>rows.every(row=>row.scrollWidth<=row.clientWidth+2)),'bounded inventory rows fit');
   await firstMini.getByText(/Dieselbe anatomische Zone/).waitFor();
   const startRange=(await page.evaluate(()=>draws)).at(-1);
   const taller=firstMini.locator('.brain-figure');
   assert.equal(await taller.getAttribute('data-brain-mini-viewport'),'');
   const geometry=await taller.evaluate(el=>({height:el.clientHeight,width:el.clientWidth,minimum:parseFloat(getComputedStyle(el).minHeight),
    canvas:el.querySelector('canvas').getBoundingClientRect().toJSON(),stage:el.getBoundingClientRect().toJSON()}));
   assert(geometry.height>=Math.floor(geometry.minimum)-2&&geometry.height>=(width===320?480:550),JSON.stringify(geometry));
   assert(Math.abs(geometry.canvas.width-geometry.width)<=2&&Math.abs(geometry.canvas.height-geometry.height)<=2,'one stage/canvas size');
   const bounds=visibleRange(startRange,await page.evaluate(()=>lastProjection));
   assert(bounds.minX>=-1&&bounds.maxX<=1&&bounds.minY>=-1&&bounds.maxY<=1,'selected mesh is not clipped at home: '+JSON.stringify(bounds));
   assert.deepEqual(await page.evaluate(()=>calls.filter(req=>req.type.endsWith('/brain_topology')).map(req=>req.anchor)),[anchor]);
   assert.deepEqual(await record(),seeded);
   const beforeIncomplete=await page.evaluate(()=>calls.filter(req=>req.type.endsWith('/brain_topology')).length);
   await page.evaluate(a=>{window.rosterIncomplete=true;host.openView('zones',{anchor:a});},anchor);
   await complete.getByText(/Sensorliste unvollständig/).waitFor();
   await complete.getByText(/Regelstruktur nicht verfügbar/).waitFor();
   assert.equal(await complete.locator('[data-brain-inventory-entity]').count(),10);
   assert.equal(await complete.locator('summary').textContent(),'Zugeordnete Entitäten im bestätigten Umfang · 10');
   assert.equal(await page.evaluate(()=>calls.filter(req=>req.type.endsWith('/brain_topology')).length),beforeIncomplete+1);
   await page.evaluate(()=>{window.rosterIncomplete=false;});
   // A delayed complete-looking reply cannot initialize a different record
   // after the exact registry reference was absent and restored.
   const replacement='f'.repeat(64),replacementKey=key.replace(instance,replacement);
   await page.evaluate(value=>{scopeInstance=value;holdOverview=true;host.openView('zones',{anchor:null,room:null});},replacement);
   await page.waitForFunction(()=>typeof releaseOverview==='function');
   await page.evaluate(()=>{const h=host.ha;host.hass={...h,entities:undefined};host.hass=h;releaseOverview();delete window.releaseOverview;});
   await zoneList.waitFor();
   assert.equal(await page.evaluate(k=>localStorage.getItem(k),replacementKey),null);
   // No Web Locks: no first-ever assignment, even from a full roster.
   await page.evaluate(()=>{window.originalLocks=navigator.locks;Object.defineProperty(navigator,'locks',{configurable:true,value:undefined});
     host.openView('zones',{anchor:null,room:null});});
   await zoneList.waitFor();
   assert.equal(await page.evaluate(k=>localStorage.getItem(k),replacementKey),null);
   await page.evaluate(()=>Object.defineProperty(navigator,'locks',{configurable:true,value:originalLocks}));
   // A conflicting same-origin holder must not leave the overview's lock
   // request queued when it times out, is hidden, or navigates away.
   const waitLock=async(predicate,message)=>{
    for(let i=0;i<100;i++){if(await predicate())return;await page.waitForTimeout(30);}
    assert.fail(message);
   };
   for(const cause of ['timeout','visibility','navigation']){
    await page.evaluate(k=>new Promise(resolve=>{
     void navigator.locks.request(k,{mode:'exclusive'},()=>new Promise(release=>{window.releaseHolder=release;resolve();}));
    }),replacementKey);
    await page.evaluate(()=>host.openView('zones',{anchor:null,room:null}));
    await waitLock(()=>page.evaluate(async k=>(await navigator.locks.query()).pending.some(row=>row.name===k),replacementKey),'overview lock queued');
    if(cause==='visibility')await page.evaluate(()=>{
     Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));
     delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));
    });
    if(cause==='navigation')await page.evaluate(a=>host.openView('zones',{anchor:a,room:null}),anchor);
    await waitLock(()=>page.evaluate(async k=>!(await navigator.locks.query()).pending.some(row=>row.name===k),replacementKey),'overview lock cancelled by '+cause);
    assert(await page.evaluate(async k=>(await navigator.locks.query()).held.some(row=>row.name===k),replacementKey),'test holder remains held');
    await page.evaluate(()=>{releaseHolder();delete window.releaseHolder;});
    await waitLock(()=>page.evaluate(async k=>!(await navigator.locks.query()).held.some(row=>row.name===k),replacementKey),'test holder released');
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),replacementKey),null,'no late assignment after '+cause);
   }
   await page.evaluate(value=>{scopeInstance=value;calls.length=0;host.openView('brain');},instance);
   await toggle.waitFor();
   assert.equal(await toggle.isChecked(),true);
   const before=await page.evaluate(()=>calls.length);
   await panel.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor();
   assert.equal(await page.evaluate(()=>calls.length),before);
   const first=await record();assert.deepEqual(first.assignments,[[other,0],[visual,1]]);
   const full=(await page.evaluate(()=>draws)).slice(-14);
   assert.equal(full.length,14);
   assert.deepEqual(startRange,full[1],'first ordinary Mini used the exact same selected range and color');
   assert.deepEqual(full[1].tint,[0x24/255,0xb6/255,0xa6/255]);
   assert.equal(await panel.locator('[data-zone-volume="'+anchor+'"]').getAttribute('fill'),'#24b6a6');
   const figure=panel.locator('.brain-figure'),hulls=figure.locator('.brain-zone-hull');
   assert.equal(await figure.getAttribute('data-anatomy-fully-bound'),'');
   assert(await hulls.evaluateAll(rows=>rows.every(el=>getComputedStyle(el).fillOpacity==='0')),'successful fully bound anatomy has no competing symbolic fills');
   assert.equal(await figure.getAttribute('data-anatomy-anchored'),'');
   const namedPins=figure.locator('[data-brain-zone-name]');
   assert.deepEqual((await namedPins.evaluateAll(nodes=>nodes.map(el=>[el.dataset.brainZoneName,getComputedStyle(el,'::after').content]))).sort(),
    [['Andere Zone','"Andere Zone"'],['Testzone','"Testzone"']]);
   assert.deepEqual((await panel.locator('.brain-overview-name').allTextContents()).sort(),['Andere Zone','Testzone']);
   const exactPosition=async()=>{
    const geometry=await figure.evaluate(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,
      pins:[...el.querySelectorAll('[data-brain-zone-name]')].map(pin=>({name:pin.dataset.brainZoneName,x:parseFloat(pin.style.left),y:parseFloat(pin.style.top)}))}));
    const projection=await page.evaluate(()=>lastProjection);
    for(const pin of geometry.pins){
     const expected=projectedPoint(trianglePoint(pin.name==='Testzone'?1:0),projection,geometry.width,geometry.height);
     assert(Math.abs(pin.x-expected.x)<1&&Math.abs(pin.y-expected.y)<1,'zone label follows its actual mesh triangle: '+JSON.stringify({pin,expected}));
    }
    return geometry.pins;
   };
   const anchoredPositions=await exactPosition();
   await panel.getByRole('button',{name:'Links drehen',exact:true}).click();
   assert.notDeepEqual(await exactPosition(),anchoredPositions,'rotation moves the same exact mapped triangle');
   await panel.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();
   await exactPosition();
   const exactPin=panel.getByRole('button',{name:'In Testzone zoomen',exact:true});await exactPin.focus();
   const focused=figure.locator('.brain-zone-hull.is-focused');assert.equal(await focused.count(),1);
   assert(await focused.evaluate(el=>getComputedStyle(el).fillOpacity==='0'&&getComputedStyle(el).strokeOpacity==='1'&&getComputedStyle(el).strokeDasharray!=='none'));
   await toggle.focus();await toggle.uncheck();assert.equal(await figure.getAttribute('data-anatomy-fully-bound'),null);
   assert.equal(await figure.getAttribute('data-anatomy-anchored'),null);
   assert(await hulls.evaluateAll(rows=>rows.every(el=>Number(getComputedStyle(el).fillOpacity)>0)),'explicit symbolic fallback keeps its actual filled regions');
   await toggle.check();await panel.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor();
   assert.equal(await figure.getAttribute('data-anatomy-fully-bound'),'');

   // Existing state feed is the sole source. Verify actual mesh range tint,
   // not CSS or a badge standing in for the anatomical segment.
   const feed=state=>page.evaluate(({anchor,state})=>{
     const h=host.ha;host.hass={...h,states:{...h.states,[anchor]:{entity_id:anchor,...state}}};
   },{anchor,state});
   const tints=()=>page.evaluate(({offset,count})=>draws.filter(r=>r.offset===offset&&r.count===count).slice(-8).map(r=>r.tint),full[1]);
   const requestCount=await page.evaluate(()=>calls.length);
   await feed({state:'on',attributes:{}});
   await page.waitForTimeout(600);
   const animated=await tints();
   assert(new Set(animated.map(JSON.stringify)).size>1,'verified active mesh segment pulses');
   const untouched=await page.evaluate(({offset,count})=>draws.filter(r=>r.offset===offset&&r.count===count).slice(-8).map(r=>r.tint),full[0]);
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

   // Exact real-renderer hover wheel carries the same selective native
   // zone read across the semantic threshold, without a click or page jump.
   const namedZone=figure.locator('[data-brain-zone-name="Testzone"]');
   for(let i=0;i<24&&!(await namedZone.isVisible());i++)await panel.getByRole('button',{name:'Links drehen',exact:true}).click();
   await namedZone.waitFor();
   await figure.scrollIntoViewIfNeeded();
   const beforeWheel=await page.evaluate(()=>calls.length);
   const wheel=deltaY=>namedZone.evaluate((el,deltaY)=>{const box=el.getBoundingClientRect();
    return el.dispatchEvent(new WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true,clientX:box.left+box.width/2,clientY:box.top+box.height/2}));
   },deltaY);
   assert.equal(await wheel(-80),false);
   assert.equal(await page.evaluate(()=>calls.length),beforeWheel,'first camera step issues no native read');
   assert.equal(await wheel(-80),false);
   await panel.getByText('Zonenkarte: Testzone',{exact:true}).waitFor();
   assert.deepEqual(await page.evaluate(n=>calls.slice(n).filter(req=>req.type.endsWith('/brain_topology')).map(req=>req.anchor),beforeWheel),[anchor]);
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
   assert.equal(await figure.getAttribute('data-anatomy-anchored'),null);
   assert.equal(await figure.getAttribute('data-anatomy-underlay'),'true');
   assert(await hulls.evaluateAll(rows=>rows.length>0&&rows.every(el=>Number(getComputedStyle(el).fillOpacity)>0)),'partial anatomy retains symbolic fills');
   await figure.locator('canvas.brain-anatomy-underlay').evaluate(el=>el.dispatchEvent(new Event('webglcontextlost',{cancelable:true})));
   await panel.getByText(/Anatomische Kontur nicht verfügbar/).waitFor();
   assert.equal(await figure.getAttribute('data-anatomy-underlay'),null);
   assert.equal(await figure.getAttribute('data-anatomy-anchored'),null);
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
   console.log((app?'App mirror ':'Native ')+width+': first Habitus overview allocation, exact taller Mini range, withdrawn lock denial, named Full marker on exact mesh triangle, same full/Mini range and color, mismatch neutral, existing scoped reads only');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
