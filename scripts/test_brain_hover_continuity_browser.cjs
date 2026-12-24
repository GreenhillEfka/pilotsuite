'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const names=['Arbeitsbereich','Außenbereich','Badbereich','Eingangsbereich','Erdkellerbereich','Gangbereich','Kochbereich','Miras Zimmer','Schlafbereich','Terrassenbereich','Werkstatt','Whirlpoolbereich','Wohnbereich'];
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=name=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
const appSource=name=>path.resolve(__dirname,'../pilotsuite/pilotsuite/web/app-panel',name);
const assets={
 'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js',
 'brain-anatomy-renderer-v1.js':'brain_anatomy_renderer.js','brain-anatomy-paint-v1.js':'brain_anatomy_paint.js',
 'brain-anatomy-slots-v1.js':'brain_anatomy_slots.js','brain-anatomy-preferences-v1.js':'brain_anatomy_preferences.js',
 'brain-anatomy-vertices-v1.bin':'brain-anatomy-vertices-v1.bin','brain-anatomy-indices-v1.bin':'brain-anatomy-indices-v1.bin',
 'brain-anatomy-segments-v1.json':'brain-anatomy-segments-v1.json'};
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const app of [false,true])for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
   page.setDefaultTimeout(9500);
   const origin='https://native-brain.test',instance='e'.repeat(64),actor='synthetic-actor';
   await page.route(origin+'/**',req=>{
    const name=new URL(req.request().url()).pathname.slice(1),file=assets[name];
    if(file)return req.fulfill({path:app?appSource(name):source(file),contentType:name.endsWith('.bin')?'application/octet-stream':name.endsWith('.json')?'application/json':'application/javascript'});
    return req.fulfill({contentType:'text/html',body:app?'<ps-zone-action data-pilot-app-shell="true"></ps-zone-action>':'<ps-zone-action></ps-zone-action>' });
   });
   await page.goto(origin+'/');
   await page.addScriptTag({path:app?appSource('zone-v27.js'):source('zone.js')});
   await page.evaluate(({instance,actor,names})=>{
    const roster=names.map((name,i)=>({anchor:'binary_sensor.test_zone_'+i,name,state:'off',visual_id:'registry:'+String(i).padStart(32,'0')}));
    window.draws=[];window.calls=[];
    const draw=WebGLRenderingContext.prototype.drawElements,uniform=WebGLRenderingContext.prototype.uniform3f;
    WebGLRenderingContext.prototype.uniform3f=function(location,...values){
     if(values.every(x=>x>=0&&x<=1.23))this.lastTint=values;
     return uniform.call(this,location,...values);
    };
    WebGLRenderingContext.prototype.drawElements=function(mode,count,type,offset){
     window.draws.push({count,offset,tint:this.lastTint});return draw.call(this,mode,count,type,offset);
    };
    const host=document.querySelector('ps-zone-action'),connection=Object.assign(new EventTarget(),{connected:true});
    const states=Object.fromEntries(roster.map(row=>[row.anchor,{entity_id:row.anchor,state:'off',attributes:{device_class:'presence'}}]));states[roster[2].anchor].state='on';
    host.hass={connection,user:{id:actor,is_admin:true},states,callWS:async req=>{
     calls.push(req);
     if(req.type.endsWith('/workspace')){
      if(!req.anchor)return {zones:window.rename?roster.map((row,i)=>i===2?{...row,name:'Umbenanntes Testbad'}:row).reverse():roster,visual_instance_id:instance};
      const zone=roster.find(row=>row.anchor===req.anchor);
      return {zone:zone.name,presence:states[zone.anchor].state,members:[],sensors:{items:[],truncated:false},subrooms:[],scenes:[],thermostats:[],vacuums:[],
       visual_id:zone.visual_id,visual_instance_id:instance};
     }
     if(req.type.endsWith('/brain_topology'))return {rules:[]};
     return {};
    }};
    host.openView('brain');
    window.host=host;
   },{instance,actor,names});
   const panel=page.locator('ps-zone-action');
   await panel.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor();
   const overview=panel.locator('.brain-figure');
   const pins=overview.locator('.brain-region');
   assert.equal(await pins.count(),13);
   const shapes=overview.locator('[data-zone-volume]');
   assert.equal(await shapes.count(),13);
   const fills=await shapes.evaluateAll(nodes=>Object.fromEntries(nodes.map(el=>[el.dataset.zoneVolume,el.getAttribute('fill')])));
   assert.equal(new Set(Object.values(fills)).size,13);
   if(process.env.PS_SCREENSHOT_DIR)await overview.screenshot({path:process.env.PS_SCREENSHOT_DIR+'/dense-'+width+'.png'});
   await overview.scrollIntoViewIfNeeded();
   const geometry=await pins.evaluateAll(nodes=>{
    const visible=nodes.filter(el=>!el.hidden);
    return {names:nodes.map(el=>el.dataset.brainZoneName),visible:visible.map(el=>{
     const rect=el.getBoundingClientRect();const hit=el.getRootNode().elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
     return {name:el.dataset.brainZoneName,content:getComputedStyle(el,'::after').content,x:rect.x,y:rect.y,width:rect.width,height:rect.height,reachable:hit===el||el.contains(hit)};
    })};
   });
   assert.deepEqual(geometry.names.sort(),[...names].sort());
   const reachable=geometry.visible.filter(row=>row.reachable).length;
   assert(reachable>0,'at least one label has an actual hit target: '+JSON.stringify(geometry));
   assert(geometry.visible.every(row=>row.content===JSON.stringify(row.name)&&row.width>=44&&row.height>=44),'real names and bounded touch targets');
   const rects=geometry.visible;
   assert(rects.every((a,i)=>rects.slice(i+1).every(b=>a.x+a.width<=b.x+.5||b.x+b.width<=a.x+.5||a.y+a.height<=b.y+.5||b.y+b.height<=a.y+.5)),'visible name rectangles do not overlap');
   assert.equal(await overview.locator('[data-zone-presence="on"]').count(),1,'one observed zone presence');
   assert.equal(await panel.locator('[data-overview-current-path]').count(),0,'presence does not manufacture an active run');
   const before=await page.evaluate(()=>calls.length);
   // Blank canvas without intentional focus still scrolls the page.
   assert.equal(await overview.evaluate(stage=>{
    stage.getRootNode().querySelector('[data-camera=reset]').focus();
    const box=stage.getBoundingClientRect();
    return stage.dispatchEvent(new WheelEvent('wheel',{deltaY:-80,bubbles:true,cancelable:true,clientX:box.left+2,clientY:box.top+2}));
   }),true);
   assert.equal(await page.evaluate(()=>calls.length),before);
   const sequence=await overview.evaluate((stage,width)=>{
    const root=stage.getRootNode(),hit=(x,y)=>root.elementFromPoint(x,y)?.closest('button[data-brain-zone-name]');
    const candidates=[...stage.querySelectorAll('button[data-brain-zone-name]:not([hidden])')];
    const original=width===320?candidates.find(el=>el.dataset.brainZoneName==='Schlafbereich'):
     candidates.find(el=>{const box=el.getBoundingClientRect();return hit(box.x+box.width/2,box.y+box.height/2)===el;});
    if(!original)throw Error('fixture marker');
    const box=original.getBoundingClientRect(),x=box.x+box.width/2,y=box.y+box.height*(width===320?.9:.5);
    if(hit(x,y)!==original)throw Error('original not hit');
    const wheel=target=>target.dispatchEvent(new WheelEvent('wheel',{deltaY:-80,bubbles:true,cancelable:true,clientX:x,clientY:y}));
    const first=wheel(original),requestCount=calls.length;
    const secondHit=hit(x,y),second=wheel(secondHit??stage);
    return {selected:original.dataset.brainZoneName,anchor:original.dataset.brainKey,first,second,requestCount,replacement:secondHit?.dataset.brainZoneName??null};
   },width);
   assert.equal(sequence.first,false);assert.equal(sequence.second,false);
   assert.equal(sequence.requestCount,before,'first camera step issues no read');
   if(width===320)assert.equal(sequence.replacement,'Whirlpoolbereich','actual different label moved under unchanged pointer');
   await panel.getByText(/^Zonenkarte:/).waitFor();
   const title=await panel.getByText(/^Zonenkarte:/).textContent();
   assert.equal(title,'Zonenkarte: '+sequence.selected,'fixed pointer retains exact initially selected zone, not moved neighbor; '+JSON.stringify(sequence));
   assert.deepEqual(await page.evaluate(n=>calls.slice(n).filter(req=>req.type.endsWith('/brain_topology')).map(req=>req.anchor),before),[sequence.anchor]);
   assert.deepEqual(await page.evaluate(n=>calls.slice(n).filter(req=>req.type.endsWith('/workspace')&&req.include_device_scope).map(req=>req.anchor),before),[sequence.anchor]);
   assert.equal(await page.evaluate(n=>calls.slice(n).filter(req=>req.type.includes('call_service')||req.type.endsWith('/inspect')).length,before),0);
   // An actual pointer movement far from its original pixel starts a new target.
   await page.evaluate(()=>{window.host.openView('zones');window.host.openView('brain');});
   await panel.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor();
   await overview.scrollIntoViewIfNeeded();
   const movedBefore=await page.evaluate(()=>calls.length);
   const moved=await overview.evaluate(stage=>{
    const root=stage.getRootNode(),hit=(x,y)=>root.elementFromPoint(x,y)?.closest('button[data-brain-zone-name]');
    const candidates=()=>[...stage.querySelectorAll('button[data-brain-zone-name]:not([hidden])')].map(el=>{
     const box=el.getBoundingClientRect();return {el,x:box.x+box.width/2,y:box.y+box.height/2};
    }).filter(row=>hit(row.x,row.y)===row.el);
    const first=candidates()[0];
    const wheel=row=>row.el.dispatchEvent(new WheelEvent('wheel',{deltaY:-80,bubbles:true,cancelable:true,clientX:row.x,clientY:row.y}));
    wheel(first);
    const next=candidates().find(row=>row.el!==first.el&&Math.hypot(row.x-first.x,row.y-first.y)>24);
    if(!next)throw Error('no distinct reachable marker');
    next.el.dispatchEvent(new PointerEvent('pointermove',{pointerType:'mouse',bubbles:true,clientX:next.x,clientY:next.y}));
    wheel(next);
    return {selected:next.el.dataset.brainZoneName,anchor:next.el.dataset.brainKey};
   });
   await panel.getByText('Zonenkarte: '+moved.selected,{exact:true}).waitFor();
   assert.deepEqual(await page.evaluate(n=>calls.slice(n).filter(req=>req.type.endsWith('/brain_topology')).map(req=>req.anchor),movedBefore),[moved.anchor]);
   assert.deepEqual(await page.evaluate(n=>calls.slice(n).filter(req=>req.type.endsWith('/workspace')&&req.include_device_scope).map(req=>req.anchor),movedBefore),[moved.anchor]);
   assert.equal(await page.evaluate(()=>calls.filter(req=>req.type.includes('call_service')||req.type.endsWith('/inspect')).length),0);
   console.log((app?'App':'Native')+' '+width+': '+JSON.stringify(sequence)+' exact fixed-pointer zone, changed pointer selects '+moved.selected+', blank page scroll retained; each one scoped read, no actions');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
