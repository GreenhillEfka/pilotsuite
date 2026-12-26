'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const names=['Arbeitsbereich','Außenbereich','Badbereich','Eingangsbereich','Erdkellerbereich','Gangbereich','Kochbereich','Miras Zimmer','Schlafbereich','Terrassenbereich','Werkstatt','Whirlpoolbereich','Wohnbereich'];
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=name=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
const assets={
 'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js',
 'brain-anatomy-renderer-v1.js':'brain_anatomy_renderer.js','brain-anatomy-paint-v1.js':'brain_anatomy_paint.js',
 'brain-anatomy-slots-v1.js':'brain_anatomy_slots.js','brain-anatomy-preferences-v1.js':'brain_anatomy_preferences.js',
 'brain-anatomy-vertices-v1.bin':'brain-anatomy-vertices-v1.bin','brain-anatomy-indices-v1.bin':'brain-anatomy-indices-v1.bin',
 'brain-anatomy-segments-v1.json':'brain-anatomy-segments-v1.json'};
// Only the exact immutable volume files requested by the existing authored
// complete roster and its deliberately selected zone. No new HA authority.
const volumeFiles=view=>['vertices.bin','indices.bin','ranges.json'].map(part=>'brain-volume-r48-v1-'+view+'.'+part);
const overviewVolume=volumeFiles('overview');
function allowedVolume(name,url,method,mainFrame,body,origin,phase,slot,seen){
 return method==='GET'&&mainFrame===true&&body===null&&url===origin+'/'+name&&Array.isArray(seen)&&!seen.includes(name)&&
  (phase==='overview'&&slot===null&&overviewVolume.includes(name)||
   phase==='selected'&&Number.isInteger(slot)&&slot>=0&&slot<13&&volumeFiles('slot-'+slot).includes(name));
}
const ranges=JSON.parse(fs.readFileSync(source('brain-volume-r48-v1-overview.ranges.json'),'utf8')).map(row=>({count:row.count,offset:row.start*2}));
const colors=JSON.parse(fs.readFileSync(source('brain-anatomy-segments-v1.json'),'utf8')).slice(0,13).map(row=>row.color);
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
   page.setDefaultTimeout(9500);
   const origin='https://native-brain.test',instance='e'.repeat(64),actor='synthetic-actor';
   let volumePhase='overview',selectedSlot=null,volumeDenied=0,volumePhaseStart=0;const volumeSeen=[];
   await page.route(origin+'/**',req=>{
    const request=req.request(),name=new URL(request.url()).pathname.slice(1),file=assets[name];
    if(name.startsWith('brain-volume-r48-v1-')){
     let admitted=false;try{admitted=allowedVolume(name,request.url(),request.method(),request.frame()===page.mainFrame(),request.postDataBuffer(),origin,volumePhase,selectedSlot,volumeSeen.slice(volumePhaseStart));}catch{}
     if(!admitted){volumeDenied++;return req.abort();}
     volumeSeen.push(name);return req.fulfill({path:source(name),contentType:name.endsWith('.json')?'application/json':'application/octet-stream'});
    }
    if(file)return req.fulfill({path:source(file),contentType:name.endsWith('.bin')?'application/octet-stream':name.endsWith('.json')?'application/json':'application/javascript'});
    return req.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
   });
   await page.goto(origin+'/');
   await page.addScriptTag({path:source('zone.js')});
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
   const overview=panel.locator('.brain-figure');
   const confirmOverview=async(start=0)=>{
    const sessionOnly=await page.evaluate(()=>typeof navigator.locks?.request!=='function');
    const provenance=sessionOnly?'Anatomische Zonenfarben aus aktueller Zonenliste (nur diese Sitzung, nicht gespeichert)':'Anatomische Zonenfarben aus bestätigter Browser-Zuordnung';
    await panel.getByText(provenance+' · Kräftigere Farbe = Anwesenheit gemeldet. · Zonenmarker auf zugeordneten Modellsegmenten; Geräte und Regelstruktur schematisch. HRA, Kristen Browne/Heidi Schlehlein (2023), CC BY 4.0 · DOI 10.48539/HBM929.XKCL.339.',{exact:true}).waitFor();
    await overview.locator(':scope[data-anatomy-underlay="true"][data-anatomy-anchored][data-anatomy-fully-bound]').waitFor();
    await overview.locator('canvas.brain-anatomy-underlay').waitFor({state:'visible'});
    assert.equal(volumePhase,'overview');assert.equal(selectedSlot,null);
    assert.deepEqual(volumeSeen.slice(start).sort(),[...overviewVolume].sort());assert.equal(volumeDenied,0);
    assert.deepEqual(await page.evaluate(()=>draws.slice(-13).map(({count,offset})=>({count,offset}))),ranges,'actual same R48 range draw roster');
    assert.deepEqual(await overview.locator('[data-zone-volume]').evaluateAll(nodes=>Object.fromEntries(nodes.map(el=>[el.dataset.zoneVolume,el.getAttribute('fill')]))),Object.fromEntries(colors.map((color,i)=>['binary_sensor.test_zone_'+i,color])));
    const raw=await page.evaluate(key=>localStorage.getItem(key),'pilotsuite.brain-anatomy-slots.v1:'+actor+':'+instance);
    if(sessionOnly)assert.equal(raw,null,'session-only mapping must not persist');
    else assert.deepEqual(JSON.parse(raw),{schema:1,meshRevision:'hra-exterior-v1.3-z13-quadric-v1',assignments:colors.map((_,i)=>['registry:'+String(i).padStart(32,'0'),i])});
   };
   const confirmSelected=async(anchor,slot,start)=>{
    assert.equal(volumePhase,'selected');assert.equal(selectedSlot,slot);assert.equal(anchor,'binary_sensor.test_zone_'+slot);
    await overview.locator(':scope[data-anatomy-mini="true"][data-anatomy-underlay="true"]').waitFor();
    await overview.locator('canvas.brain-anatomy-underlay').waitFor({state:'visible'});
    const sessionOnly=await page.evaluate(()=>typeof navigator.locks?.request!=='function');
    const provenance=sessionOnly?'Dieselbe anatomische Zone · aktuelle Zonenliste (nicht gespeichert)':'Dieselbe anatomische Zone';
    const basic=provenance+' · Zugeordnete Entitäten auf diesem Modellsegment (symbolisch, keine physischen Geräteorte); Gruppen und Regelstruktur schematisch.';
    const note=await panel.locator('.brain-mini-anatomy-status').textContent();
    assert([basic+' HRA, CC BY 4.0.',basic+' · Helligkeitsimpuls des Segments nur bei belegtem laufendem Pfad oder kurz neu beobachtetem Regelschritt. Anwesenheit bleibt separat. HRA, CC BY 4.0.'].includes(note));
    assert.deepEqual(volumeSeen.slice(start).sort(),volumeFiles('slot-'+slot).sort());assert.equal(volumeDenied,0);
    // The chosen exact R48 slot draw joins its complete range at offset zero.
    const count=JSON.parse(fs.readFileSync(source('brain-volume-r48-v1-slot-'+slot+'.ranges.json'),'utf8')).reduce((n,row)=>n+row.count,0);
    assert(Number.isInteger(count)&&count>0);const tint=[1,3,5].map(i=>parseInt(colors[slot].slice(i,i+2),16)/255);
    assert.deepEqual(await page.evaluate(()=>draws.slice(-1).map(({count,offset,tint})=>({count,offset,tint}))),[{count,offset:0,tint}],'actual current selected R48 draw and exact mapped tint');
   };
   await confirmOverview();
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
   const listShortcut=panel.getByRole('button',{name:'Alle 13 Zonennamen ansehen',exact:true});
   const beforeJump=await page.evaluate(()=>calls.length);
   await listShortcut.focus();await listShortcut.press('Enter');
   const nameIndex=panel.locator('.brain-index');
   assert(await nameIndex.evaluate(el=>el.open&&el.querySelector('summary')===el.getRootNode().activeElement));
   assert.equal(await nameIndex.locator('.brain-overview-name').count(),13);
   assert.deepEqual((await nameIndex.locator('.brain-overview-name').allTextContents()).sort(),[...names].sort());
   if(process.env.PS_SCREENSHOT_DIR)await page.screenshot({path:process.env.PS_SCREENSHOT_DIR+'/named-index-'+width+'.png'});
   assert.equal(await page.evaluate(()=>calls.length),beforeJump,'local navigation must not reread HA');
   const bad=panel.getByRole('button',{name:'In Badbereich zoomen',exact:true});await bad.focus();
   await panel.locator('.brain-zone-focus').getByText('Badbereich',{exact:true}).waitFor();
   const selectedStart=volumeSeen.length;volumePhase='selected';selectedSlot=2;volumePhaseStart=selectedStart;
   await bad.press('Enter');await panel.getByRole('heading',{name:'Zonenkarte: Badbereich',exact:true}).waitFor();
   await confirmSelected('binary_sensor.test_zone_2',2,selectedStart);
   const oldStage=await overview.elementHandle();assert(oldStage&&await oldStage.evaluate(el=>el.isConnected));
   volumePhase='closed';selectedSlot=null;
   try{
    await page.evaluate(()=>{window.rename=true;window.host.openView('zones');});
    const detached=await page.waitForFunction(el=>!el.isConnected,oldStage);await detached.dispose();
   }finally{await oldStage.dispose();}
   const reopenStart=volumeSeen.length;volumePhase='overview';volumePhaseStart=reopenStart;
   await page.evaluate(()=>window.host.openView('brain'));
   await panel.getByRole('button',{name:'In Umbenanntes Testbad zoomen',exact:true}).waitFor();
   await confirmOverview(reopenStart);
   assert.deepEqual(await shapes.evaluateAll(nodes=>Object.fromEntries(nodes.map(el=>[el.dataset.zoneVolume,el.getAttribute('fill')]))),fills);
   console.log(width+': 13 named distinct anatomical slots, '+reachable+' directly accessible map points, exact keyboard jump/rename preserves colors, presence is not a run');
   volumePhase='closed';selectedSlot=null;await page.close();assert.equal(volumeDenied,0,'no unrequested volume asset');
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
