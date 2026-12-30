'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=name=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
const appSource=name=>path.resolve(__dirname,'../pilotsuite/pilotsuite/web/app-panel',name);
const assets={
 'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js',
 'brain-anatomy-renderer-v1.js':'brain_anatomy_renderer.js','brain-anatomy-paint-v1.js':'brain_anatomy_paint.js',
 'brain-anatomy-slots-v1.js':'brain_anatomy_slots.js','brain-anatomy-preferences-v1.js':'brain_anatomy_preferences.js',
 'brain-anatomy-vertices-v1.bin':'brain-anatomy-vertices-v1.bin','brain-anatomy-indices-v1.bin':'brain-anatomy-indices-v1.bin',
 'brain-anatomy-segments-v1.json':'brain-anatomy-segments-v1.json'};
// brainZoneAnchors places these two fixed keys at positions 13 and 28.
function projectedPin(key,yaw,width,height){
 const x=key==='binary_sensor.synthetic_zone' ? .51 : -.51,y=.13,z=-.37;
 const a=yaw*Math.PI/180,b=9*Math.PI/180;
 const side=Math.cos(a)*x+Math.sin(a)*z,forward=Math.cos(a)*z-Math.sin(a)*x;
 const depth=5-Math.sin(b)*y-Math.cos(b)*forward;
 assert(depth>0);
 const scale=1.48*Math.min(width,height)/depth;
 return [width/2+side*scale,height/2-(Math.cos(b)*y-Math.sin(b)*forward)*scale];
}

(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const app of [false,true])for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const origin='https://native-brain.test',instance='e'.repeat(64),actor='synthetic-actor';
   const anchor='binary_sensor.synthetic_zone',visual='registry:'+'b'.repeat(32),other='registry:'+'a'.repeat(32);
   const key='pilotsuite.brain-anatomy-slots.v1:'+actor+':'+instance;
   const meshes=[];
   await page.route(origin+'/**',req=>{
    const name=new URL(req.request().url()).pathname.slice(1),file=assets[name];
    if(name.endsWith('.bin')||name.endsWith('.ranges.json'))meshes.push(name);
    if(file)return req.fulfill({path:app?appSource(name):source(file),contentType:name.endsWith('.bin')?'application/octet-stream':name.endsWith('.json')?'application/json':'application/javascript'});
    return req.fulfill({contentType:'text/html',body:app?'<ps-zone-action data-pilot-app-shell="true"></ps-zone-action>':'<ps-zone-action></ps-zone-action>'});
   });
   await page.goto(origin+'/');
   await page.addScriptTag({path:app?appSource('zone-v27.js'):source('zone.js')});
   await page.evaluate(({instance,actor,anchor,visual,other})=>{
    window.calls=[];window.framesByCanvas=new WeakMap();
    const gl=WebGLRenderingContext.prototype,draw=gl.drawElements,uniform=gl.uniform3f,locate=gl.getUniformLocation;
    gl.getUniformLocation=function(program,name){
     const location=locate.call(this,program,name);if(name==='baseColor')this.base=location;return location;
    };
    gl.uniform3f=function(location,...rgb){
     if(location===this.base)this.tint=rgb;return uniform.call(this,location,...rgb);
    };
    gl.drawElements=function(mode,count,type,offset){
     const result=draw.call(this,mode,count,type,offset);
     window.framesByCanvas.set(this.canvas,[count,offset,this.tint]);return result;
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
   const otherKey='binary_sensor.other_zone',color='#24b6a6';
   const symbolic=async(root,selected=true)=>{
    const expected=(selected?'Zonenfarbe':'Zonenfarben')+' aus bestätigter Browser-Zuordnung · Symbolische Karte; keine räumliche Atlaszuordnung.';
    const note=root.locator(selected?'.brain-mini-anatomy-status':'.brain-anatomy-status');
    await note.filter({hasText:expected}).waitFor();
    assert.equal(await note.textContent(),expected);
    const stage=root.locator('.brain-figure');
    assert(await stage.isVisible());
    assert(await stage.evaluate(el=>!el.matches('[data-anatomy-fully-bound],[data-anatomy-anchored],[data-anatomy-underlay]')&&!el.querySelector('canvas')));
    if(selected){
     const crumb=root.locator('.native-brain-crumbs [aria-current="location"]');
     assert.equal(await crumb.textContent(),'Testzone');
     const dot=crumb.locator('.brain-overview-swatch[data-zone-key="'+anchor+'"] circle');
     assert(await dot.isVisible());assert.equal(await dot.getAttribute('fill'),color);
    }
   };
   await symbolic(firstMini);
   assert.deepEqual(meshes,[]);
   const taller=firstMini.locator('.brain-figure');
   assert.equal(await taller.getAttribute('data-brain-mini-viewport'),'');
   const geometry=await taller.evaluate(el=>({height:el.clientHeight,width:el.clientWidth,minimum:parseFloat(getComputedStyle(el).minHeight),
    drawing:el.querySelector('svg.brain-drawing').getBoundingClientRect().toJSON()}));
   assert(geometry.height>=Math.floor(geometry.minimum)-2&&geometry.height>=(width===320?480:550),JSON.stringify(geometry));
   assert(geometry.width>0&&Math.abs(geometry.drawing.width-geometry.width)<=2&&Math.abs(geometry.drawing.height-geometry.height)<=2,'one stage/SVG size');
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
   // The navigation case opens an unassigned Mini. Its neutral mesh can
   // finish after the overview lock is released. Account for both files
   // and the actual neutral draw before measuring the next Full view.
   const priorMini=panel.locator('[data-ps-mini-brain]');
   await priorMini.getByText(/Neutrale Gesamtkontur · Segmentzuordnung nicht bestätigt/).waitFor();
   const priorCanvas=priorMini.locator('canvas.brain-anatomy-underlay');
   assert(await priorCanvas.isVisible());
   assert.deepEqual(await priorCanvas.evaluate(el=>window.framesByCanvas.get(el)),[154542,0,[.25,.34,.46]]);
   assert.deepEqual([...meshes].sort(),['brain-anatomy-indices-v1.bin','brain-anatomy-vertices-v1.bin']);
   assert.equal(await page.evaluate(k=>localStorage.getItem(k),replacementKey),null);
   // Capture the automatic check before the symbolic result clears the box.
   const bounded=async(promise,label)=>{
    let timer;
    try{return await Promise.race([promise,new Promise((_,reject)=>{
     timer=setTimeout(()=>reject(new Error('timeout: '+label)),10000);
    })]);}finally{clearTimeout(timer);}
   };
   const holdSegments=async()=>{
    const name='brain-anatomy-segments-v1.json',url=origin+'/'+name;
    let enter,release,done,fail;
    const hit=new Promise(resolve=>{enter=resolve;}),gate=new Promise(resolve=>{release=resolve;});
    const complete=new Promise((resolve,reject)=>{done=resolve;fail=reject;});
    await page.route(url,async route=>{
     const request=route.request();
     let end;
     const terminal=new Promise(resolve=>{end=resolve;});
     const finished=r=>{if(r===request)end('finished');};
     const failed=r=>{if(r===request)end('failed');};
     page.on('requestfinished',finished);page.on('requestfailed',failed);
     enter(request);
     try{
      await gate;
      assert.equal(request.url(),url);assert.equal(request.method(),'GET');
      // Read the exact fixture asset separately: a real file error is
      // never excused by the intentionally cancelled browser request.
      const body=require('node:fs').readFileSync(app?appSource(name):source(name));
      let fulfillmentError=null;
      try{await route.fulfill({status:200,body,contentType:'application/json'});}
      catch(error){fulfillmentError=error;}
      if(await bounded(terminal,'metadata terminal')==='failed'){
       // Only the same exact held request's terminal cancellation qualifies,
       // even when fulfilling the already retired route itself rejected.
       assert.match(request.failure()?.errorText??'',/^(?:Load request )?cancelled$/);
      }else{
       if(fulfillmentError)throw fulfillmentError;
       const response=await request.response();
       assert.equal(response?.request(),request);assert.equal(response.status(),200);
       assert.equal(await response.finished(),null);assert.equal(request.failure(),null);
      }
      done(request);
     }catch(error){fail(error);}
     finally{page.off('requestfinished',finished);page.off('requestfailed',failed);}
    },{times:1});
    return {hit,release,complete};
   };
   const noPaint=async count=>{
    assert.equal(await panel.locator('.brain-anatomy-status:visible,.brain-mini-anatomy-status:visible,canvas.brain-anatomy-underlay,[data-anatomy-underlay],[data-anatomy-anchored],[data-anatomy-fully-bound]').count(),0);
    assert(await panel.locator('.brain-zone-hull,.brain-overview-swatch circle').evaluateAll(nodes=>
     nodes.every(el=>!['#24b6a6','#66b0f3','#8291a8'].includes(el.getAttribute('fill')?.toLowerCase()))));
    assert.equal(meshes.length,count);
   };
   const releaseAndSettle=async(held,count)=>{
    await noPaint(count);
    held.release();
    assert.equal(await bounded(held.complete,'metadata completion'),await held.hit);
    await noPaint(count);
    await bounded(page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))),'two paint frames');
    await noPaint(count);
   };
   const pending=await holdSegments(),meshStart=meshes.length;
   await page.evaluate(value=>{scopeInstance=value;calls.length=0;host.openView('brain');},instance);
   await toggle.waitFor();await bounded(pending.hit,'initial metadata route');
   assert.equal(await toggle.isChecked(),true);
   const before=await page.evaluate(()=>calls.length);
   const figure=panel.locator('.brain-figure'),hulls=figure.locator('.brain-zone-hull');
   const filled=async()=>assert(await hulls.evaluateAll(rows=>rows.length===2&&rows.every(el=>
    el.getBoundingClientRect().width>0&&Number(getComputedStyle(el).fillOpacity)>0)));
   await toggle.uncheck();await releaseAndSettle(pending,meshStart);
   assert.equal(await toggle.isChecked(),false);
   assert.equal(await panel.locator('.brain-anatomy-status').isVisible(),false);
   await filled();
   const overview=async otherColor=>{
    await symbolic(panel,false);assert.equal(await toggle.isChecked(),false);await filled();
    for(const [key,fill] of [[anchor,color],[otherKey,otherColor]]){
     assert.equal(await figure.locator('[data-zone-volume="'+key+'"]').getAttribute('fill'),fill);
     assert.equal(await panel.locator('.brain-overview-name [data-zone-key="'+key+'"] circle').getAttribute('fill'),fill);
    }
   };
   await toggle.click();await overview('#66b0f3');
   assert.equal(await page.evaluate(()=>calls.length),before);
   const first=await record();assert.deepEqual(first.assignments,[[other,0],[visual,1]]);
   assert.deepEqual(first,seeded);assert.equal(meshes.length,meshStart);
   const namedPins=figure.locator('[data-brain-zone-name]');
   assert.deepEqual((await namedPins.evaluateAll(nodes=>nodes.map(el=>[el.dataset.brainZoneName,getComputedStyle(el,'::after').content]))).sort(),
    [['Andere Zone','"Andere Zone"'],['Testzone','"Testzone"']]);
   assert.deepEqual((await panel.locator('.brain-overview-name').allTextContents()).sort(),['Andere Zone','Testzone']);
   const exactPosition=async yaw=>{
    const {width,height,pins}=await figure.evaluate(el=>{
     const {width,height}=el.querySelector('svg.brain-drawing').viewBox.baseVal;
     return {width,height,pins:[...el.querySelectorAll('[data-brain-zone-name]')].map(pin=>
      [pin.dataset.brainKey,pin.dataset.brainZoneName,parseFloat(pin.style.left),parseFloat(pin.style.top)])};
    });
    assert.deepEqual(pins.map(([key,name])=>[key,name]).sort(),[[otherKey,'Andere Zone'],[anchor,'Testzone']]);
    for(const [key,,x,y] of pins){
     const [px,py]=projectedPin(key,yaw,width,height);
     assert(Math.abs(x-px)<1&&Math.abs(y-py)<1,'symbolic position '+key);
    }
    return pins;
   };
   const home=await exactPosition(57);
   await panel.getByRole('button',{name:'Links drehen',exact:true}).click();
   assert.notDeepEqual(await exactPosition(42),home);
   await panel.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();
   await exactPosition(57);
   const exactPin=panel.getByRole('button',{name:'In Testzone zoomen',exact:true});await exactPin.focus();
   const focused=figure.locator('.brain-zone-hull.is-focused');assert.equal(await focused.count(),1);
   assert.equal(await focused.getAttribute('data-zone-volume'),anchor);
   assert(await focused.evaluate(el=>{const s=getComputedStyle(el);return Number(s.fillOpacity)>0&&s.strokeOpacity==='1'&&parseFloat(s.strokeWidth)===2;}));
   await toggle.focus();assert.equal(await focused.count(),0);
   const namedZone=figure.locator('[data-brain-zone-name="Testzone"]');
   for(let i=0;i<24&&!(await namedZone.isVisible());i++)await panel.getByRole('button',{name:'Links drehen',exact:true}).click();
   await namedZone.waitFor();await figure.scrollIntoViewIfNeeded();
   await page.emulateMedia({reducedMotion:'no-preference'});
   // The other anchor has an overview row but no current HA state.
   const presence=async(state,attributes={},arrival=false)=>{
    const expected=attributes.assumed_state||attributes.restored?'unknown':state;
    const result=await namedZone.evaluate((pin,{anchor,state,attributes})=>{
     const h=host.ha;
     host.hass={...h,states:{...h.states,[anchor]:{entity_id:anchor,state,attributes}}};
     const style=getComputedStyle(pin,'::after');
     return [pin.dataset.zonePresence,pin.hasAttribute('data-presence-arrival'),style.animationName,
      style.backgroundColor==='rgb(9, 107, 137)',pin.getAttribute('aria-description')];
    },{anchor,state,attributes});
    const label={on:'Anwesend',off:'Nicht anwesend',unknown:'Anwesenheit unbekannt'}[expected];
    assert.deepEqual(result,[expected,arrival,arrival?'ps-zone-arrival':'none',expected==='on',label]);
    const row=panel.locator('.brain-overview-zone').filter({has:page.locator('[data-zone-key="'+anchor+'"]')});
    assert.equal(await row.locator('.brain-overview-presence').textContent(),label);
    assert.equal(await figure.locator('[data-zone-volume="'+anchor+'"]').getAttribute('data-presence'),expected);
    assert.equal(await figure.locator('[data-zone-volume="'+otherKey+'"]').getAttribute('data-presence'),'unknown');
    assert.equal(await figure.locator('[data-brain-zone-name="Andere Zone"][data-presence-arrival]').count(),0);
    await overview('#66b0f3');
   };
   const requestCount=await page.evaluate(()=>calls.length);
   await presence('on',{},true);
   await page.emulateMedia({reducedMotion:'reduce'});
   await page.waitForFunction(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
   await figure.locator('[data-presence-arrival]').waitFor({state:'detached'});
   await presence('on');await presence('off');await presence('on');
   await presence('on',{assumed_state:true});
   await presence('on',{restored:true});
   await presence('unknown');await presence('off');
   assert.equal(await page.evaluate(()=>calls.length),requestCount,'no extra HA reads');
   await page.emulateMedia({reducedMotion:'no-preference'});

   // Two wheel ticks over one visible marker, with no read on the first.
   const beforeWheel=await page.evaluate(()=>calls.length);
   const wheel=deltaY=>namedZone.evaluate((el,deltaY)=>{const box=el.getBoundingClientRect();
    return el.dispatchEvent(new WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true,clientX:box.left+box.width/2,clientY:box.top+box.height/2}));
   },deltaY);
   assert.equal(await wheel(-80),false);
   assert.equal(await page.evaluate(()=>calls.length),beforeWheel,'first camera step issues no native read');
   assert.equal(await wheel(-80),false);
   await panel.getByText('Zonenkarte: Testzone',{exact:true}).waitFor();
   assert.deepEqual(await page.evaluate(n=>calls.slice(n).filter(req=>req.type.endsWith('/brain_topology')).map(req=>req.anchor),beforeWheel),[anchor]);
   assert.deepEqual(await record(),first);
   if(app){
    // No registry watch in this synthetic App shell. The drill cannot
    // inherit a verified assignment from the overview.
    assert.equal(await page.evaluate(()=>typeof host.ha.watchNativeBrainScope),'undefined');
    const selected=panel.locator('.brain-panel[data-brain-level="zone"]');
    await selected.waitFor();
    assert.equal(await selected.locator('.brain-mini-anatomy-status,canvas,[data-anatomy-underlay],[data-anatomy-anchored],[data-anatomy-fully-bound]').count(),0);
    assert.equal(await selected.locator('.brain-overview-swatch circle[fill="#24b6a6"],.brain-overview-swatch circle[fill="#66b0f3"]').count(),0);
   }else await symbolic(panel);
   await panel.getByRole('button',{name:'Zone bedienen',exact:true}).click();
   const mini=panel.locator('[data-ps-mini-brain]');
   await mini.locator(':scope > summary').waitFor();
   await symbolic(mini);assert.equal(meshes.length,meshStart);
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
   const neutral=async since=>{
    await mini.locator(':scope > summary').click();
    await mini.getByText(/Zonenstruktur und aktuelle Entitäten\./).waitFor();
    await mini.getByText(/Neutrale Gesamtkontur · Segmentzuordnung nicht bestätigt/).waitFor();
    assert.equal(await mini.locator('canvas').count(),1);
    const canvas=mini.locator('canvas.brain-anatomy-underlay');
    assert(await canvas.isVisible());
    assert.deepEqual(await canvas.evaluate(el=>window.framesByCanvas.get(el)),[154542,0,[.25,.34,.46]]);
    const dot=mini.locator('.native-brain-crumbs [data-zone-key="'+anchor+'"] circle');
    assert(await dot.isVisible());assert.notEqual(await dot.getAttribute('fill'),color);
    assert.deepEqual(await page.evaluate(n=>calls.slice(n).map(req=>[req.type.split('/').at(-1),req.anchor]).sort(),since),[['brain_topology',anchor],['workspace',anchor]]);
   };
   await neutral(beforeGraph);
   await mini.locator(':scope > summary').click();
   await mini.locator('.brain-panel').waitFor({state:'detached'});
   await neutral(beforeGraph+2);
   // Only the unconfirmed neutral Mini still has a canvas in this fixture.
   await mini.locator('canvas.brain-anatomy-underlay').evaluate(el=>el.dispatchEvent(new Event('webglcontextlost',{cancelable:true})));
   assert.equal(await mini.locator('canvas,.brain-mini-anatomy-status').count(),0);
   assert(await mini.locator('svg.brain-drawing').isVisible());
   assert.equal(await page.evaluate(()=>calls.length),beforeGraph+4);
   assert.deepEqual(await record(),first);
   assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('pilotsuite.brain-anatomy-slots.v1:')).length),1);
   // Full13 must separately exercise mesh projection, selected bounds,
   // per-slot paint, dashed focus and context loss on the actual R48 canvas.
   const partialStart=meshes.length;
   await page.evaluate(()=>{window.scopeInstance='e'.repeat(64);window.partial=true;window.host.openView('brain');});
   await toggle.waitFor();await overview('#8291a8');
   assert.deepEqual(await record(),first);assert.equal(meshes.length,partialStart);
   // The same immutable metadata request must still be cancellable on revoke.
   const revoked=await holdSegments();
   await page.evaluate(()=>{window.partial=false;window.scopeInstance='f'.repeat(64);window.host.openView('brain');});
   await toggle.waitFor();await bounded(revoked.hit,'revoke metadata route');assert.equal(await toggle.isChecked(),true);
   await page.evaluate(()=>{window.host.hass={...window.host.ha,user:{id:'revoked-fixture-actor',is_admin:false}};});
   await releaseAndSettle(revoked,partialStart);
   assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('pilotsuite.brain-anatomy-slots.v1:')).length),1);
   assert.deepEqual(await record(),first);
   assert.equal(await panel.locator('canvas.brain-anatomy-underlay').count(),0);
   assert.equal(await panel.locator('.brain-anatomy-status:visible,.brain-mini-anatomy-status:visible').count(),0);
   assert.equal(await panel.locator('.brain-overview-swatch circle[fill="'+color+'"]').count(),0);
   assert.equal(meshes.length,partialStart);
   console.log((app?'App mirror, unwatched drill ':'Native, confirmed drill ')+width+': exact symbolic colors, projection, focus, presence, Mini, lock denial, neutral context loss, revoked scope, no extra reads');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
