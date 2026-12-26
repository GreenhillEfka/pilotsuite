'use strict';
// Actual packaged Full Brain and real immutable WebGL assets, synthetic
// already-authorized roster/selected timer witnesses only. No HA or commands.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'../pilotsuite/pilotsuite/web/app-panel'),origin='https://brain-recovered-anatomy.fixture';
const assets=new Set(['brain-v7.js','brain-scene-v5.js','brain-anatomy-renderer-v1.js','brain-anatomy-paint-v1.js','brain-anatomy-slots-v1.js','brain-anatomy-vertices-v1.bin','brain-anatomy-indices-v1.bin','brain-anatomy-segments-v1.json']);
const segments=JSON.parse(fs.readFileSync(path.join(root,'brain-anatomy-segments-v1.json'),'utf8'));
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===320,reducedMotion:'reduce'});page.setDefaultTimeout(12000);
  try{
   const requests=[],failures=[];let outside=0,unexpected=0;page.on('pageerror',error=>failures.push(error.name));
   await page.route(origin+'/**',route=>{const url=new URL(route.request().url()),name=url.pathname.slice(1);if(assets.has(name)&&!url.search){requests.push(name);return route.fulfill({path:path.join(root,name),contentType:name.endsWith('.bin')?'application/octet-stream':name.endsWith('.json')?'application/json':'application/javascript'});}if(url.pathname==='/'&&!url.search)return route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><main id="map"></main>'});unexpected++;return route.abort();});
   await page.route(url=>url.origin!==origin,route=>{outside++;return route.abort();});await page.goto(origin+'/');
   await page.evaluate(async({segments})=>{
    const ui=await import('/brain-v7.js'),{BrainScene}=await import('/brain-scene-v5.js');
    const originalScope=BrainScene.prototype.setScope;BrainScene.prototype.setScope=function(...args){window.actualScene=this;return originalScope.apply(this,args);};
    const locations=new WeakMap(),uniform=WebGLRenderingContext.prototype.uniform3f,getLocation=WebGLRenderingContext.prototype.getUniformLocation,draw=WebGLRenderingContext.prototype.drawElements;window.draws=[];
    WebGLRenderingContext.prototype.getUniformLocation=function(program,name){const value=getLocation.call(this,program,name);if(value)locations.set(value,name);return value;};
    WebGLRenderingContext.prototype.uniform3f=function(location,...values){if(locations.get(location)==='baseColor')this.fixtureTint=values;return uniform.call(this,location,...values);};
    WebGLRenderingContext.prototype.drawElements=function(mode,count,type,offset){draws.push({count,offset,tint:this.fixtureTint});return draw.call(this,mode,count,type,offset);};
    const anchor='binary_sensor.fixture_zone_0',input='binary_sensor.fixture_motion',rule='automation.fixture',timer='timer.fixture',output='light.fixture';
    const roster=Array.from({length:13},(_,i)=>({anchor:'binary_sensor.fixture_zone_'+i,name:i===0?'Fixture Arbeitsbereich':'Fixture Zone '+i,visual_id:'registry:'+String(i).padStart(32,'0')}));
    const record={schema:1,meshRevision:'hra-exterior-v1.3-z13-quadric-v1',assignments:roster.map((row,i)=>[row.visual_id,i])};let selected=false,revoked=false;
    const overview={record,visualIds:roster.map(row=>row.visual_id),palette:roster.map((row,i)=>[row.anchor,segments[i].color]),presenceSlots:roster.map((row,i)=>[row.anchor,i]),source:'browser-session',revision:null,overviewCurrent:()=>!revoked};
    const identity={anchor,entity:timer,registry_id:'a'.repeat(32),owner_registry_id:'b'.repeat(32),area_id:'fixture_area',label_id:'fixture_label'};
    const topology={entity:rule,name:'Fixture Regel',sources:[{kind:'state',entity:input}],targets:[output],timer_targets:[timer],steps:[{path:'action/0',targets:[timer]},{path:'action/1',targets:[output]}],conditions:[],incomplete:false};
    const members=[{entity:output,name:'Fixture Lampe'}],sensors=[{entity:input,name:'Fixture Bewegung',state:'off',unit:null}];
    const state=(id,value,attributes={},stamp=new Date().toISOString())=>({entity_id:id,state:value,attributes,last_updated:stamp,last_changed:stamp,context:{id:'a'.repeat(32)}});
    const idle=Object.fromEntries(roster.map(row=>[row.anchor,state(row.anchor,'off')]));Object.assign(idle,{[input]:state(input,'off',{device_class:'motion'}),[rule]:state(rule,'on'),[timer]:state(timer,'idle'),[output]:state(output,'off')});
    window.counts={drill:0,overview:0,scopeRead:0,history:0,original:0,entity:0,command:0};
    window.brain=ui.mountNativeBrain(document.querySelector('#map'),roster,{defaultAnatomy:true,observePaths:true,prepareAnatomy:async()=>overview,memberName:id=>id,
     selectionScopeCurrent:id=>selected&&!revoked&&id===anchor,passiveTimerScopeCurrent:id=>selected&&!revoked&&id===anchor,
     onDrill:id=>{if(id!==anchor)throw Error('wrong fixture anchor');counts.drill++;selected=true;brain.showZone(anchor,[topology],sensors,true,false,members,{devices:[],standalone:[],players:[],cameras:[],passive_original_timers:{schema:'pilotsuite/passive-original-timers/1',anchor,items:[{entity:timer,name:'Fixture Timer',state:'idle'}],truncated:false},passive_timer_identities:{schema:'pilotsuite/passive-timer-identities/1',anchor,items:[identity],truncated:false},inventoryCoverage:{sensorsIncomplete:false,topologyUnavailable:false,denseScopeWatched:true}});brain.updateSensors(idle);if(!brain.showZoneAnatomy({record,selectedVisualId:roster[0].visual_id,selectedColor:segments[0].color,source:'browser-session',revision:null},()=>selected&&!revoked))throw Error('selected anatomy binding rejected');},
     onOverview:()=>{counts.overview++;selected=false;},loadRegistrySearch:()=>{counts.scopeRead++;},onSensorDetail:()=>{counts.history++;},onOriginalEntity:()=>{counts.original++;},canOpenOriginalEntity:()=>false,onEntityDetails:()=>{counts.entity++;},canEntityDetails:()=>false,createDeviceControl:()=>{counts.command++;return null;}});
    brain.updateSensors(idle);
    window.inject=()=>{const now=new Date().toISOString(),due=new Date(Date.now()+2500).toISOString(),ctx='a'.repeat(32),states={...idle,[input]:state(input,'on',{device_class:'motion'},now),[timer]:state(timer,'active',{finishes_at:due},now),[output]:state(output,'on',{},now),[rule]:state(rule,'on',{},now)};brain.updateSensors(states);
     if(!brain.showActivePaths(anchor,[{input,rule,timer,light:output,finishes_at:due,timer_updated:now,light_updated:now,timer_context:ctx,light_context:ctx,timer_identity:identity}]))throw Error('path rejected');};
    window.retireAnatomy=()=>{revoked=true;brain.clearZoneAnatomy();};
   },{segments});
   const map=page.locator('#map'),stage=map.locator('.brain-figure'),canvas=stage.locator('canvas.brain-anatomy-underlay'),timerPin=stage.locator('[data-brain-live-timer]');
   await stage.locator(':scope[data-anatomy-fully-bound][data-anatomy-anchored][data-anatomy-underlay="true"]').waitFor();await canvas.waitFor({state:'visible'});
   const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255),full=await page.evaluate(()=>draws.slice(-14));assert.equal(full.length,14);
   for(let i=0;i<14;i++){assert.equal(full[i].count,segments[i].count);assert.equal(full[i].offset,segments[i].start*2);assert.deepEqual(full[i].tint,rgb(segments[i].color));}
   await map.getByRole('button',{name:'In Fixture Arbeitsbereich zoomen',exact:true}).click();await map.getByRole('heading',{name:'Zonenkarte: Fixture Arbeitsbereich',exact:true}).waitFor();
   await stage.locator(':scope[data-anatomy-mini="true"][data-anatomy-underlay="true"][data-brain-complete-map]').waitFor();await canvas.waitFor({state:'visible'});assert.equal(await timerPin.count(),0);
   const expected={count:segments[0].count,offset:segments[0].start*2,tint:rgb(segments[0].color)};
   await page.waitForFunction(expected=>{const last=draws.at(-1);return JSON.stringify(last)===JSON.stringify(expected);},expected);
   await page.evaluate(()=>{window.savedCanvas=document.querySelector('canvas.brain-anatomy-underlay');window.savedRenderer=actualScene.anatomyRenderer;window.savedPose={...actualScene.camera};window.draws.length=0;});
   const before=[...requests];await page.evaluate(()=>inject());await timerPin.waitFor({state:'attached'});
   const observed=await page.evaluate(()=>({same:savedCanvas===document.querySelector('canvas.brain-anatomy-underlay')&&savedRenderer===actualScene.anatomyRenderer&&savedCanvas.isConnected&&!savedCanvas.hidden,pose:JSON.stringify(savedPose)===JSON.stringify(actualScene.camera),timer:actualScene.scope.nodes.find(row=>row.button.dataset.brainKey==='timer.fixture')?.world,expected:actualScene.anatomyRenderer?.pointForSelectedEntity('timer.fixture'),draws:[...draws]}));
   assert(observed.same&&observed.pose);assert(observed.timer&&observed.expected);assert.deepEqual(observed.timer,observed.expected);assert(observed.draws.length&&observed.draws.every(row=>JSON.stringify(row)===JSON.stringify(expected)));assert.deepEqual(requests,before);
   await timerPin.waitFor({state:'detached',timeout:8000});assert(await page.evaluate(()=>savedCanvas===document.querySelector('canvas.brain-anatomy-underlay')&&savedRenderer===actualScene.anatomyRenderer&&savedCanvas.isConnected&&!savedCanvas.hidden&&JSON.stringify(savedPose)===JSON.stringify(actualScene.camera)));
   assert.deepEqual(await page.evaluate(()=>draws).then(rows=>rows.every(row=>JSON.stringify(row)===JSON.stringify(expected))),true);assert.deepEqual(requests,before);
   await page.evaluate(()=>retireAnatomy());assert.equal(await canvas.count(),0);assert(await page.evaluate(()=>!savedCanvas.isConnected));assert.deepEqual(requests,before);
   assert.deepEqual(await page.evaluate(()=>counts),{drill:1,overview:0,scopeRead:0,history:0,original:0,entity:0,command:0});assert.equal(outside,0);assert.equal(unexpected,0);assert.deepEqual(failures,[]);await page.evaluate(()=>brain.dispose());
   console.log(`PASS recovered packaged App ${width} actual 14 full ranges to same one selected, admitted timer add/expiry retains canvas and segment centroid, retired scope clears, zero extra IO/action`);
  }finally{await page.close();}
 }
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
