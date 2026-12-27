'use strict';
// Isolated browser fixture: exercises the production Brain, not a household or HA Core.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {once}=require('node:events');
const {webkit,chromium}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
const routes={'/brain.js':'native_brain.js','/brain-scene-v5.js':'shared_brain_scene.js',
  '/zone-media-detail-v1.js':'zone_media_detail.js','/zone-camera-detail-v1.js':'zone_camera_detail.js'};
const fixture=`
import {mountNativeBrain} from '/brain.js';
const anchor='binary_sensor.work';
const revision='2026-12-21T08:30:00+00:00';
const members=[{entity:'light.desk',name:'Retrolampe'},{entity:'light.other',name:'Andere Lampe'}];
const inventory={entity_labels:{'media_player.office':['Audio','<b>Lesen</b>'],'light.external':['Fremdes Label']},manual_lighting:{helper:'input_boolean.test_manual',targets:['light.desk','light.external']},players:['media_player.office'],devices:[{
 id:'desk',name:'Arbeitsplatz',entities:['light.desk','sensor.temp','sensor.humidity']
}]};
const states={
 'light.desk':{entity_id:'light.desk',state:'on',attributes:{brightness:128}},
 'light.other':{state:'on',attributes:{}},
 'light.external':{state:'on',attributes:{}},
 'sensor.temp':{state:'21.4',attributes:{device_class:'temperature',unit_of_measurement:'°C'}},
 'sensor.humidity':{state:'0',attributes:{device_class:'humidity',unit_of_measurement:'%'}},
 'media_player.office':{entity_id:'media_player.office',state:'playing',attributes:{media_title:'Testtitel',volume_level:.25}},
 'media_player.other':{state:'playing',attributes:{media_title:'Fremder Titel'}}
};
window.sent=[];window.opened=[];window.parameters=[];window.mediaSent=[];window.cameraCalls=[];
const zones=[{anchor,name:'Arbeitsbereich'},...Array.from({length:12},(_,i)=>({anchor:'binary_sensor.zone_'+i,name:'Testzone '+i}))];
HTMLVideoElement.prototype.canPlayType=()=> 'maybe';
const brain=mountNativeBrain(document.querySelector('main'),zones,{
 embedded:location.search==='?mini',onSelect:()=>{},onDrill:id=>{
  (window.drilledZones??=[]).push(id);
  window.beforeDrill=[...document.querySelectorAll('[data-zone-volume]')].map(p=>[p.dataset.zoneVolume,p.getAttribute('fill'),p.getAttribute('d')]);
  show();
 },memberName:id=>id,
 onOriginalEntity:id=>window.opened.push(id),
 onMediaAction:request=>{window.mediaSent.push(request);return {submitted:true};},
 cameraAdapter:{
   access:async(anchor,entity)=>{window.cameraCalls.push(['auth',anchor,entity]);return {
     anchor,entity,authorized:window.allowCamera===true,revision:'camera-fixture',canStream:true
   };},
   snapshot:async ({anchor,entity,revision})=>{window.cameraCalls.push(['still',anchor,entity]);return {
     anchor,entity,revision,authorized:true,blob:new Blob([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJElEQVR4nGMQ2bKTpohh1IJRC0YtGLVg1IJRC0YtGLVgaFgAAPG2gz2WlWA3AAAAAElFTkSuQmCC'),c=>c.charCodeAt(0))],{type:'image/png'})
   };},
   stream:({anchor,entity})=>{window.cameraCalls.push(['stream',anchor,entity]);return null;},
 },
 onRuleParameter:(zone,row,path,origin,camera)=>{
   window.parameters.push([zone,row.entity,path]);window.restore={path,helper:row.entity,camera};
 },
 createDeviceControl:(zone,row)=>{
   const button=document.createElement('button');button.textContent='Bedienen '+row.name;
   button.onclick=()=>window.sent.push([zone,row.entity]);return button;
 }
});
const crowdedRule={entity:'automation.crowded',name:'Regel mit vielen Zielen',sources:[],steps:[],
 targets:[...Array.from({length:12},(_,i)=>'light.unrelated_'+i),'light.desk']};
window.showGlyphFixture=()=>{
 states['sensor.temp']={state:'21.4',attributes:{device_class:'temperature',unit_of_measurement:'°C'}};
 states['sensor.fixture_lux']={state:'55',attributes:{device_class:'illuminance',unit_of_measurement:'lx'}};
 states['sensor.fixture_deviation']={state:'0',attributes:{}};
 states['switch.fixture_outlet']={entity_id:'switch.fixture_outlet',state:'on',attributes:{device_class:'outlet'}};
 states['switch.fixture_generic']={entity_id:'switch.fixture_generic',state:'off',attributes:{device_class:'switch'}};
 states['camera.fixture_glyph']={entity_id:'camera.fixture_glyph',state:'idle',attributes:{}};
 brain.showZone(anchor,[],[
 {entity:'sensor.temp',name:'Temperatur',state:'21.4',unit:'°C'},
 {entity:'sensor.fixture_lux',name:'Helligkeit',state:'55',unit:'lx'},
 {entity:'sensor.fixture_deviation',name:'Automatikabweichung Arbeitsbereich',state:'0',unit:null}
 ],true,false,[...members,{entity:'switch.fixture_outlet',name:'Steckdose'},{entity:'switch.fixture_generic',name:'Schalter'}],
 {...inventory,cameras:['camera.fixture_glyph'],devices:[...inventory.devices,
 {id:'outlet',name:'Steckdose',entities:['switch.fixture_outlet']},
 {id:'generic',name:'Schalter',entities:['switch.fixture_generic']}]});
 brain.updateSensors(states);
};
window.invalidateOutlet=()=>{states['switch.fixture_outlet']={entity_id:'switch.fixture_outlet',state:'on',attributes:{device_class:'outlet',restored:true}};brain.updateSensors(states);};
window.invalidateDeviation=()=>{states['sensor.fixture_deviation']={state:'unavailable',attributes:{}};brain.updateSensors(states);};
window.showCrowded=()=>brain.showZone(anchor,[crowdedRule],[],true,false,members,inventory);
window.showPower=()=>{
 const put=(id,value,device_class,unit,flags={})=>states[id]={entity_id:id,state:value,attributes:{device_class,unit_of_measurement:unit,...flags}};
 put('switch.power_outlet','on','outlet',null);
 put('sensor.power_now','12.5','power','W');
 put('sensor.power_energy','24.7','energy','kWh',{state_class:'total_increasing'});
 put('sensor.power_bad','6','energy','W',{state_class:'total'});
 put('sensor.power_absent','unavailable','power','W');
 put('sensor.power_foreign','900','power','W');
 brain.showZone(anchor,[],[],true,false,[{entity:'switch.power_outlet',name:'Messsteckdose'}],{
 devices:[{id:'power',name:'Messsteckdose',entities:['switch.power_outlet','sensor.power_now','sensor.power_energy','sensor.power_bad','sensor.power_absent']},
 {id:'foreign',name:'Fremdgerät',entities:['sensor.power_foreign']}]
 });
 brain.updateSensors(states);
};
window.profileEnergy=()=>{
 const scopedMembers=[],devices=[];
 for(let i=0;i<16;i++){
   const outlet='switch.profile_'+i,sensor='sensor.profile_'+i;
   scopedMembers.push({entity:outlet,name:'Messsteckdose '+i});
   devices.push({id:'profile_'+i,name:'Messgerät '+i,entities:[outlet,sensor,sensor]});
   states[outlet]={entity_id:outlet,state:'on',attributes:{device_class:'outlet'}};
   states[sensor]={entity_id:sensor,state:String(i),attributes:{device_class:'power',unit_of_measurement:'W',state_class:'measurement'}};
 }
 brain.showZone(anchor,[],[],true,false,scopedMembers, {devices});
 brain.updateSensors(states);
};
window.measureEnergy=()=>{
 const output=()=>[...document.querySelectorAll('.brain-device-energy')].map(n=>n.textContent);
 const start=output(),counts=[window.energyMemberProbes,window.energyEntityProbes];
 const commands=[window.sent.length,window.opened.length,window.parameters.length,window.mediaSent.length,window.cameraCalls.length];
 for(let i=0;i<20;i++)brain.updateSensors({...states,['sensor.unrelated']:{entity_id:'sensor.unrelated',state:String(i),attributes:{}}});
 return {start,end:output(),probes:[window.energyMemberProbes-counts[0],window.energyEntityProbes-counts[1]],
  noActions:JSON.stringify(commands)===JSON.stringify([window.sent.length,window.opened.length,window.parameters.length,window.mediaSent.length,window.cameraCalls.length])};
};
window.setPowerOutlet=(entity='switch.power_outlet',deviceClass='outlet',flags={})=>{
 states['switch.power_outlet']={entity_id:entity,state:'on',attributes:{device_class:deviceClass,...flags}};brain.updateSensors({...states});
};
window.setPowerMetadata=(state,stateClass,deviceClass='power',unit='W')=>{states['sensor.power_now']={entity_id:'sensor.power_now',state,attributes:{device_class:deviceClass,unit_of_measurement:unit,state_class:stateClass}};brain.updateSensors({...states});};
window.setSignedPower=(declared)=>{states['sensor.power_now']={...states['sensor.power_now'],state:'-12.5',attributes:{device_class:'power',unit_of_measurement:'W',...(declared?{state_class:'measurement'}:{})}};states['sensor.power_energy'].state='-7';brain.updateSensors({...states});};
window.invalidatePower=()=>{states['sensor.power_now'].state='unavailable';states['sensor.power_energy'].attributes.restored=true;brain.updateSensors({...states});};
window.showSensorOnly=()=>brain.showZone(anchor,[],[],true,false,[],{devices:[{id:'air',name:'Raumfühler',entities:['sensor.temp']}]});
window.showCamera=(allowed)=>{
 window.allowCamera=allowed;
 states['camera.office']={entity_id:'camera.office',state:'idle',attributes:{}};
 brain.showZone(anchor,[],[],true,false,members,{...inventory,cameras:['camera.office'],devices:[]});
 brain.updateSensors(states);
};

window.hideCamera=()=>{states['camera.office']={entity_id:'camera.office',state:'unavailable',attributes:{}};brain.updateSensors(states);};
window.showMediaDevice=(canControl=false)=>{
 states['media_player.office']={entity_id:'media_player.office',state:'playing',last_updated:revision,attributes:{media_title:'Zonentitel',source:'TV',volume_level:0}};
 brain.showZone(anchor,[],[],true,false,members,{...inventory,media_capabilities:canControl?{'media_player.office':{pause:true,volume:true}}:{},devices:[{
   id:'radio',name:'Zonenplayer',entities:['media_player.office','media_player.other']
 }]});
 brain.updateSensors(states);
};

window.showAfterrun=()=>{
 const rule={entity:'automation.timer_rule',name:'Nachlauf Arbeitsbereich',sources:[],targets:[],steps:[
   {path:'action/0/choose/0/sequence/0',targets:['light.desk']},{path:'action/2',targets:['light.other']}
 ]};
 brain.showZone(anchor,[rule],[],true,false,members,{...inventory,parameters:[
   {kind:'afterrun_minutes',minutes:10,entity:'input_number.afterrun',rule:rule.entity,step_paths:[rule.steps[0].path]},
   {kind:'afterrun_minutes',minutes:7,entity:'input_number.foreign',rule:'automation.other',step_paths:[rule.steps[1].path]}
 ]});
 brain.showConfiguredRule(anchor,rule.entity);
 window.restoreAfterrun=(helper)=>brain.showConfiguredRule(anchor,rule.entity,{...window.restore,helper:helper??window.restore.helper});

};

function show(){brain.showZone(anchor,[],[],true,false,members,inventory);}
window.pause=()=>{states['media_player.office']={state:'paused',attributes:{}};brain.updateSensors(states)};
window.overview=()=>brain.showOverview();
window.presence=(state,attributes={})=>{
  states[anchor]={entity_id:anchor,state,attributes};brain.updateSensors(states);
};
window.manual=(state,attributes={})=>{
  states['input_boolean.test_manual']={entity_id:'input_boolean.test_manual',state,attributes};brain.updateSensors(states);
};
window.loseTemp=()=>{delete states['sensor.temp'];brain.updateSensors(states);};
show();brain.updateSensors(states);window.fixtureReady=true;
`;
const server=http.createServer(async(req,res)=>{
  try{
    // Camera snapshots are scoped blob URLs, not external network images.
    // Keep the original strict script/style/default policy and permit this
    // exact browser-native image transport in the isolated test document.
    res.setHeader('content-security-policy',"default-src 'self'; style-src 'self'; img-src 'self' blob:");
    if(req.url==='/'||req.url==='/?mini'){res.setHeader('content-type','text/html');return res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script type="module" src="/fixture.js"></script>');}
    if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(fixture);}
    if(!Object.hasOwn(routes,req.url)){res.statusCode=404;return res.end();}
    res.setHeader('content-type','text/javascript');
    let body=await fs.readFile(path.join(source,routes[req.url]));
    if(req.url==='/brain.js'&&process.argv.includes('--energy-profile')){
      let instrumented=body.toString();
      const old='row=>entities.includes(row.entity)&&',indexed='id=>memberIds.has(id)&&',build='members.map(row=>row.entity)';
      if(instrumented.includes(old))instrumented=instrumented.replace(old,'row=>(window.energyMemberProbes++,entities.includes(row.entity))&&');
      else{
        assert(instrumented.includes(indexed)&&instrumented.includes(build),'instrument exact indexed membership sites');
        instrumented=instrumented.replace(indexed,'id=>(window.energyEntityProbes++,memberIds.has(id))&&').replace(build,'members.map(row=>(window.energyMemberProbes++,row.entity))');
      }
      body='window.energyMemberProbes=0;window.energyEntityProbes=0;\n'+instrumented;
    }
    res.end(body);
  }catch{res.statusCode=500;res.end();}
});
(async()=>{
  server.listen(0,'127.0.0.1');await once(server,'listening');
  let browser;
  try{
    browser=process.env.PILOTSUITE_BROWSER_ENGINE==='chromium'?
      await chromium.launch({executablePath:process.env.PILOTSUITE_CHROMIUM_PATH}):
      await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
    for(const width of [1280,320]){
      const page=await browser.newPage({viewport:{width,height:900}});
      const errors=[];page.on('pageerror',error=>errors.push(String(error)));
      await page.goto('http://127.0.0.1:'+server.address().port);
      await page.waitForFunction(()=>window.fixtureReady,{},{timeout:5000});
      if(process.argv.includes('--energy-profile')){
        await page.evaluate(()=>window.profileEnergy());
        await page.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
        const requests=[];const track=req=>requests.push(req.url());page.on('request',track);
        const result=await page.evaluate(()=>window.measureEnergy());
        await page.waitForTimeout(100);page.off('request',track);assert.deepEqual(requests,[],'unrelated state frames issue no new browser request');
        assert.equal(result.start.length,16);assert.equal(result.start.every((text,i)=>text.includes('Aktuelle Leistung (sensor.profile_'+i+'): '+i+' W')),true);
        assert.deepEqual(result.start,result.end);assert.equal(result.noActions,true);
        const expected=process.env.PILOTSUITE_EXPECT_BASELINE_ENERGY==='1'?[2720,0]:[320,320];
        assert.deepEqual(result.probes,expected);
        console.log(width+': actual Brain 16 devices ×20 unchanged frames, [scoped row probes, entity lookup probes] '+JSON.stringify(result.probes)+'; identical readings, zero actions');
        await page.close();continue;
      }
      await page.evaluate(()=>window.overview());
      const volumes=page.locator('.brain-zone-hull');
      await page.waitForFunction(()=>document.querySelectorAll('.brain-zone-hull').length===13);
      const swatches=page.locator('.brain-overview-swatch circle');
      assert.equal(await swatches.count(),13);
      const fills=await swatches.evaluateAll(rows=>rows.map(row=>row.getAttribute('fill')).sort());
      assert.equal(new Set(fills).size,13);
      assert.deepEqual(fills,await volumes.evaluateAll(rows=>rows.map(row=>row.getAttribute('fill')).sort()));
      const caption=page.locator('.brain-overview-name').filter({hasText:'Arbeitsbereich'});
      assert.equal(await caption.textContent(),'Arbeitsbereich');
      assert.equal(await caption.locator('svg').getAttribute('aria-hidden'),'true');
      const fullName=page.getByRole('button',{name:'In Arbeitsbereich zoomen',exact:true});
      const focusName=page.locator('.brain-zone-focus');
      const area=page.locator('.brain-zone-hull[data-zone-volume="binary_sensor.work"]');
      const shape=await area.getAttribute('d');
      for(const colorScheme of ['light','dark']){
        await page.emulateMedia({colorScheme});
        await fullName.focus();
        await focusName.getByText('Arbeitsbereich',{exact:true}).waitFor();
        assert.equal(await area.evaluate(el=>el.classList.contains('is-focused')),true);
        assert.equal(await area.getAttribute('d'),shape,'focus does not move the hull');
        assert.equal(await page.locator('.brain-panel').getAttribute('data-brain-level'),'overview');
        await page.locator('.brain-figure').focus();
        assert.equal(await area.evaluate(el=>el.classList.contains('is-focused')),false);
      }

      const mapControls=page.getByRole('group',{name:'Kartenansicht bedienen',exact:true});
      await mapControls.getByRole('button',{name:'Heranzoomen',exact:true}).waitFor();
      assert.equal(await page.getByRole('group',{name:'Kamera bedienen',exact:true}).count(),0);
      const legend=page.getByRole('region',{name:'Legende der Karte',exact:true});
      const explanation=legend.getByText('Die Farbe kennzeichnet die Zone. Eine kräftigere Segmentfarbe zeigt gemeldete Anwesenheit. Ein umrandeter Zonenpunkt zeigt einen belegten laufenden Pfad.',{exact:true});
      const legendHelp=legend.locator('summary');
      assert.equal(await legend.locator('.brain-legend-list > li:visible').count(),0,'overview shows no unused evidence types until help opens');
      assert.equal(await explanation.isVisible(),false,'help does not push controls by default');
      const cameraGeometry=()=>page.locator('.brain-camera').evaluate(element=>{
        const {top,height}=element.getBoundingClientRect();
        return {position:top+scrollY,height};
      });
      const cameraBefore=await cameraGeometry();
      await legendHelp.press('Enter');
      await explanation.waitFor();
      const bounds=await explanation.boundingBox();
      assert.ok(bounds.height>0&&bounds.x>=0&&bounds.x+bounds.width<=width,'legend copy fits the viewport');
      assert.deepEqual(await cameraGeometry(),cameraBefore,'revealing help keeps map controls in place');
      await legend.getByText('Sensorwert geändert',{exact:true}).waitFor();
      await legend.getByText('Pfad läuft',{exact:true}).waitFor();
      await legend.getByText('Historisch belegter Regelweg',{exact:true}).waitFor();
      await legend.getByText('Neu bestätigter Regelweg',{exact:true}).waitFor();
      await legend.getByText('Nachlauf aktiv',{exact:true}).waitFor();
      await legend.getByText('Manueller Modus · Licht an',{exact:true}).waitFor();
      await legend.getByText(/Sie zeigt weder eine Person noch die Ursache des Einschaltens/).waitFor();
      const sample=kind=>legend.locator('.brain-legend-'+kind+' .brain-legend-sample')
        .evaluate(el=>getComputedStyle(el,'::before').backgroundImage);
      assert.match(await sample('manual'),/255, 209, 135/);
      assert.notEqual(await sample('manual'),await sample('target'),'short manual dashes differ from the trace target');
      assert.notEqual(await sample('manual'),await sample('configured'),'manual is not configured-only structure');
      assert.notEqual(await sample('verified-history'),await sample('verified'),'historical pattern differs from newly confirmed solid');

      await legendHelp.press('Enter');
      assert.equal(await explanation.isVisible(),false);
      await legend.locator('.brain-legend-verified-history').waitFor({state:'hidden'});
      const volumeData=()=>volumes.evaluateAll(paths=>paths.map(p=>[
        p.dataset.zoneVolume,p.getAttribute('fill'),p.getAttribute('d')
      ]));
      const presencePin=page.locator('.native-brain-markers button[data-brain-key="binary_sensor.work"]');
      const presenceHull=page.locator('.brain-zone-hull[data-zone-volume="binary_sensor.work"]');
      const animation=()=>presencePin.evaluate(el=>getComputedStyle(el,'::after').animationName);
      await page.evaluate(()=>window.presence('on'));
      assert.equal(await presencePin.getAttribute('data-presence-arrival'),null);
      assert.equal(await presenceHull.getAttribute('data-presence'),'on');
      assert.equal(await presencePin.getAttribute('aria-description'),'Anwesend');
      if(width===320)await page.emulateMedia({reducedMotion:'reduce'});
      await page.evaluate(()=>{window.presence('off');window.presence('on');});
      const animated=width!==320&&!await presencePin.evaluate(el=>el.hidden);
      assert.equal(await presencePin.getAttribute('data-presence-arrival'),animated?'':null);
      assert.equal(await animation(),animated?'ps-zone-arrival':'none');
      assert.equal(await presenceHull.getAttribute('data-presence'),'on');assert.equal(await presencePin.getAttribute('aria-description'),'Anwesend');
      await page.evaluate(()=>window.presence('on',{restored:true}));
      assert.equal(await presencePin.getAttribute('data-presence-arrival'),null);
      assert.equal(await presenceHull.getAttribute('data-presence'),'unknown');
      assert.equal(await presencePin.getAttribute('aria-description'),'Anwesenheit unbekannt');
      const first=await volumeData();
      assert.equal(new Set(first.map(row=>row[1])).size,13,'each zone in the 13-zone fixture has its own color');
      let returnedView=first;
      const stage=page.locator('.brain-figure');
      if(width===1280){
        for(let i=0;i<6;i++)await stage.press('ArrowRight');
        const turned=await volumeData();
        assert.equal(turned.length,13);
        assert.notDeepEqual(turned.map(row=>row[0]),first.map(row=>row[0]));
        const expected=new Map(first.map(row=>[row[0],row.slice(1)]));
        for(const [key,fill,shape] of turned){
          assert.equal(fill,expected.get(key)[0]);
          assert.notEqual(shape,expected.get(key)[1]);
        }
        const pin=page.locator('.native-brain-markers button[data-brain-key="binary_sensor.work"]');
        for(let i=0;i<24&&!(await pin.isVisible());i++)await stage.press('ArrowRight');
        returnedView=await volumeData();
        await stage.evaluate(el=>el.blur());
        assert.equal(await stage.evaluate(el=>el.contains(document.activeElement)),false);
        await pin.hover();
        assert.equal(await pin.evaluate(el=>el.dispatchEvent(new WheelEvent('wheel',{
          deltaY:-120,ctrlKey:true,bubbles:true,cancelable:true
        }))),true);
        const wheel=deltaY=>pin.evaluate((el,deltaY)=>{
          const box=el.getBoundingClientRect();
          return el.dispatchEvent(new WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true,
            clientX:box.left+box.width/2,clientY:box.top+box.height/2}));
        },deltaY);
        // Unfocused, unlabeled map remains normal page scroll. An exact
        // visible zone hover is the deliberate new zoom target, no click.
        assert.equal(await stage.evaluate(el=>el.dispatchEvent(new WheelEvent('wheel',{deltaY:-12,bubbles:true,cancelable:true}))),true,'blank scroll stays native');
        assert.deepEqual(await volumeData(),returnedView);
        await page.getByText('Über einem Zonennamen oder einer farbigen Modellregion nach innen scrollen, um stufenlos in diese Zone zu zoomen.',{exact:false}).waitFor();
        assert.equal(await wheel(-12),false,'inward scroll over exact zone is consumed');
        const zoom1=await volumeData();
        assert.notDeepEqual(zoom1,returnedView);
        assert.equal(await pin.evaluate(el=>el.getRootNode().activeElement===el),true);
        assert.equal(await wheel(-12),false);
        assert.notDeepEqual(await volumeData(),zoom1);
        await page.getByRole('heading',{name:'Karte aller Habituszonen'}).waitFor();
        await wheel(24);
        const roundHull=rows=>rows.map(([key,fill,shape])=>[
          key,fill,shape.replace(/-?\d+(?:\.\d+)?/g,value=>Number(value).toFixed(6))
        ]);
        assert.deepEqual(roundHull(await volumeData()),roundHull(returnedView));
        returnedView=await volumeData();
        // One continuous authored hover transaction: keep the original
        // physical pointer and dispatch both steps without a locator/heading
        // round trip that can move it to a new gesture or exceed 350 ms.
        const entryGesture=await pin.evaluate(el=>{
          const hulls=()=>[...el.ownerDocument.querySelectorAll('.brain-zone-hull')].map(p=>[
            p.dataset.zoneVolume,p.getAttribute('fill'),p.getAttribute('d')
          ]);
          const box=el.getBoundingClientRect(),clientX=box.left+box.width/2,clientY=box.top+box.height/2;
          const before=hulls(),tick=()=>el.dispatchEvent(new WheelEvent('wheel',{
            deltaY:-80,bubbles:true,cancelable:true,clientX,clientY
          }));
          const started=performance.now(),first=tick(),middle=hulls();
          const middleLevel=el.ownerDocument.querySelector('.brain-panel').getAttribute('data-brain-level');
          const middleDrills=(window.drilledZones??[]).slice(),elapsed=performance.now()-started;
          const second=tick();
          return {before,middle,first,second,middleLevel,middleDrills,elapsed};
        });
        assert.deepEqual(entryGesture.before,returnedView,'overview pose at start of continuous hover');
        assert.equal(entryGesture.first,false);
        assert.equal(entryGesture.middleLevel,'overview');
        assert.deepEqual(entryGesture.middleDrills,[],'first inward step does not drill');
        assert.notDeepEqual(entryGesture.middle,entryGesture.before,'first inward step changes the map');
        assert(entryGesture.elapsed<350,'continuous hover fixture must exercise the same bounded gesture');
        assert.equal(entryGesture.second,false);
        await page.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor({timeout:5000});
        assert.deepEqual(await page.evaluate(()=>window.drilledZones),['binary_sensor.work'],'exact hovered zone only');
        assert.equal(await page.evaluate(()=>window.sent.length),0,'navigation is not a device action');
        const thresholdOrbit=await page.evaluate(()=>window.beforeDrill);
        // onDrill runs AFTER the final inward draw. That transient entry
        // pose must not replace the exact pregesture overview bookmark.
        assert.notDeepEqual(thresholdOrbit,entryGesture.before,'threshold draw differs from overview before gesture');
        assert.notDeepEqual(thresholdOrbit,entryGesture.middle,'second inward step changes the map before drill');
        await stage.focus();
        const zoomOut=()=>stage.evaluate(el=>el.dispatchEvent(new WheelEvent('wheel',{deltaY:160,bubbles:true,cancelable:true})));
        assert.equal(await zoomOut(),false);
        assert.equal(await zoomOut(),false);
        await page.getByRole('heading',{name:'Karte aller Habituszonen'}).waitFor();
        assert.deepEqual(await volumeData(),entryGesture.before,'outward threshold restores exact pregesture overview orbit');
        returnedView=await volumeData();
        await page.getByRole('button',{name:'In Arbeitsbereich zoomen',exact:true}).click();
        await page.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
      }else await page.getByRole('button',{name:'In Arbeitsbereich zoomen',exact:true}).click();
      assert.equal(await volumes.count(),0);
      await page.getByText('Zugeordnete Leuchten und Schalter lassen sich dort bedienen', {exact:false}).waitFor();
      const tags=page.getByRole('checkbox',{name:'Tags anzeigen'});
      const tagChips=page.locator('.brain-tag-chip:not([hidden])');
      assert.equal(await tags.isChecked(),false);
      assert.equal(await tagChips.count(),0);
      await tags.check();
      assert.equal(await tagChips.first().textContent(),'Audio +1');
      assert.match(await page.locator('[data-brain-key="media_player.office"]').getAttribute('aria-description'),/<b>Lesen<\/b>/);
      assert.equal(await page.locator('.brain-tag-list b').count(),0);
      assert.equal(await page.getByText('Fremdes Label').count(),0);
      await tags.uncheck();
      assert.equal(await tagChips.count(),0);
      assert.equal(await page.locator('[data-brain-key="media_player.office"]').getAttribute('aria-description'),null);
      const manualEdges=page.locator('.brain-manual-path');
      assert.equal(await manualEdges.count(),0);
      await page.evaluate(()=>window.manual('on'));
      assert.equal(await manualEdges.count(),1);
      assert.equal(await manualEdges.evaluate(el=>getComputedStyle(el).stroke),'rgb(255, 209, 135)');
      assert.match(await manualEdges.evaluate(el=>getComputedStyle(el).strokeDasharray),/2px,? 4px/);
      assert.equal(await page.locator('.brain-verified-edge,.brain-running-path').count(),0);
      assert.match(await page.getByText('Kein Nachweis',{exact:false}).textContent(),/1 zugeordnete/);
      await page.evaluate(()=>window.manual('on',{restored:true}));
      assert.equal(await manualEdges.count(),0);
      await page.evaluate(()=>window.manual('off'));
      assert.equal(await manualEdges.count(),0);
      const device=page.locator('.native-brain-markers button[data-node-type="device"]');
      const media=page.locator('.native-brain-markers button[data-node-glyph="media"]');
      assert.match(await media.getAttribute('aria-label'),/Testtitel · 25 %/);
      assert.equal(await page.locator('.brain-configured-edge').count(),0);
      if(width===1280){
        await stage.focus(); // Camera wheel behavior depends on focus inside the scene.
        const light=page.locator('.native-brain-markers button[data-brain-key="light.desk"]');
        const noOpen=await light.evaluate(el=>el.dispatchEvent(new WheelEvent('wheel',{deltaY:-120,bubbles:true,cancelable:true})));
        assert.equal(noOpen,false); // focused canvas still zooms, but never opens the light's dialog
        assert.deepEqual(await page.evaluate(()=>window.opened),[]);
        await light.click();
        assert.deepEqual(await page.evaluate(()=>window.opened),['light.desk']);
        await page.evaluate(()=>{window.opened.length=0;});
      }
      assert.equal(await page.getByText('Fremder Titel').count(),0);
      await page.evaluate(()=>window.pause());
      assert.equal(await media.getAttribute('aria-label'),'media_player.office · Pausiert');
      if(width===1280){
        await device.press('Enter');
        assert.equal(await page.locator('.brain-scoped-device').getAttribute('open'),'');
        await device.press('+');
      }else{
        await page.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
        assert.equal(await page.locator('.brain-zone-device-index').getAttribute('open'),'');
        assert.deepEqual(await page.evaluate(()=>window.sent),[]);
        await page.locator('.brain-scoped-device > summary').click();
        await page.getByRole('button',{name:'Gerät im Brain öffnen'}).click();
      }
      await page.getByRole('heading',{name:'Gerätekarte: Arbeitsplatz'}).waitFor();
      assert.match(await page.locator('.brain-device-readings:not([hidden])').textContent(),/21,4 °C Temperatur · 0 % Luftfeuchte/);
      const temp=page.locator('.native-brain-markers button[data-brain-key="sensor.temp"]');
      const humidity=page.locator('.native-brain-markers button[data-brain-key="sensor.humidity"]');
      assert.equal(await temp.locator('.brain-sensor-value').textContent(),'21,4 °C');
      assert.equal(await temp.getAttribute('title'),'sensor.temp · 21,4 °C');
      assert.equal(await humidity.locator('.brain-sensor-value').textContent(),'0 %');
      if(width===1280){
        await temp.click();
        assert.deepEqual(await page.evaluate(()=>window.opened),['sensor.temp']);
        await page.evaluate(()=>{window.opened.length=0;});
      }
      await page.evaluate(()=>window.loseTemp());
      assert.equal(await temp.locator('.brain-sensor-value').textContent(),'—');
      assert.equal(await temp.getAttribute('aria-label'),'sensor.temp · Messwert nicht verfügbar: Verlauf anzeigen');
      assert.equal(await page.getByRole('button',{name:'Bedienen Andere Lampe'}).count(),0);
      assert.deepEqual(await page.evaluate(()=>window.sent),[]);
      await page.getByRole('region',{name:'Gerätesteuerung im Brain'}).getByRole('button',{name:'Bedienen Retrolampe'}).click();
      assert.deepEqual(await page.evaluate(()=>window.sent),[['binary_sensor.work','light.desk']]);
      await page.locator('.native-brain-markers button[data-brain-key="light.desk"]').click();
      assert.deepEqual(await page.evaluate(()=>window.opened),['light.desk']);
      await page.locator('.native-brain-crumbs').getByRole('button',{name:'Arbeitsbereich'}).click();
      await page.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
      if(width===1280){
        assert.equal(await page.evaluate(()=>document.activeElement?.dataset.brainKey),'device:desk');
      }else{
        assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'Gerät im Brain öffnen');
        assert.equal(await page.locator('.brain-scoped-device').getAttribute('open'),'');
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.evaluate(()=>window.showGlyphFixture());
      const pin=id=>page.locator('.brain-region[data-brain-key="'+id+'"]');
      for(const [id,glyph] of [['sensor.temp','temperature'],['sensor.fixture_lux','illuminance'],['light.desk','light']]){
        assert.equal(await pin(id).getAttribute('data-node-glyph'),glyph);
        assert.notEqual(await pin(id).evaluate(el=>getComputedStyle(el,':after').content),'none');
      }
      for(const [id,glyph,emoji] of [['switch.fixture_outlet','outlet','🔌'],['device:outlet','outlet','🔌'],
        ['switch.fixture_generic','switch','⏻'],['device:generic','switch','⏻'],
        ['media_player.office','media','🔊'],['device:camera.fixture_glyph','camera','📷']]){
        assert.equal(await pin(id).getAttribute('data-node-glyph'),glyph);
        assert.ok((await pin(id).evaluate(el=>getComputedStyle(el,':after').content)).includes(emoji));
      }
      assert.equal(await pin('switch.fixture_outlet').getAttribute('data-switch-state'),'on');
      assert.equal(await pin('switch.fixture_generic').getAttribute('data-switch-state'),'off');
      assert.deepEqual(await page.evaluate(()=>window.cameraCalls),[]);
      await page.evaluate(()=>window.invalidateOutlet());
      assert.equal(await pin('switch.fixture_outlet').getAttribute('data-node-glyph'),'switch');
      assert.equal(await pin('device:outlet').getAttribute('data-node-glyph'),'switch');
      assert.equal(await pin('switch.fixture_outlet').getAttribute('data-switch-state'),null);
      const deviation=pin('sensor.fixture_deviation');
      assert.match(await deviation.getAttribute('aria-label'), /Automatikabweichung Arbeitsbereich · 0:/);
      await page.evaluate(()=>window.invalidateDeviation());
      assert.match(await deviation.getAttribute('aria-label'), /Messwert nicht verfügbar/);
      await page.evaluate(()=>window.showPower());
      await page.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
      const powerSummary=page.locator('.brain-scoped-device').filter({hasText:'Messsteckdose'}).locator('.brain-device-energy');
      await powerSummary.waitFor({state:'visible'});
      assert.match(await powerSummary.textContent(),/Leistungswert gemeldet · Messsemantik nicht bestätigt \(sensor.power_now\): 12,5 W/);
      assert.match(await powerSummary.textContent(),/Energiezähler \(kumuliert\) \(sensor.power_energy\): 24,7 kWh/);
      assert.doesNotMatch(await powerSummary.textContent(),/900|power_bad|power_absent/);
      assert.deepEqual(await powerSummary.locator('[data-energy-kind]').evaluateAll(rows=>rows.map(row=>[row.dataset.energyKind,row.querySelector('.brain-energy-value').textContent])),[['power','12,5 W'],['energy','24,7 kWh']]);
      assert(await powerSummary.locator('[data-energy-kind]').evaluateAll(rows=>rows.length===2&&rows[1].getBoundingClientRect().top>rows[0].getBoundingClientRect().top&&rows.every(row=>row.scrollWidth<=row.clientWidth)));

      const beforePowerOpen=await page.evaluate(()=>window.sent.length);
      await page.evaluate(()=>window.setPowerMetadata('0','measurement'));assert.match(await powerSummary.textContent(),/Aktuelle Leistung \(sensor.power_now\): 0 W/);
      for(const [state,stateClass,deviceClass] of [['unavailable','measurement','power'],['7','measurement','energy'],['7','total','power'],['7','total_increasing','power']]){
        await page.evaluate(args=>window.setPowerMetadata(...args),[state,stateClass,deviceClass]);
        assert.equal(await powerSummary.locator('[data-energy-kind="power"]').count(),0,'unavailable or conflicting source never appears as actual power');
        assert.match(await powerSummary.textContent(),/24,7 kWh/);
      }
      await page.evaluate(()=>window.setPowerMetadata('12.5',null));assert.match(await powerSummary.textContent(),/Leistungswert gemeldet · Messsemantik nicht bestätigt \(sensor.power_now\): 12,5 W/);
      for(const args of [['switch.foreign','outlet',{}],['switch.power_outlet','switch',{}],['switch.power_outlet','outlet',{restored:true}],['switch.power_outlet','outlet',{assumed_state:true}]]){
        await page.evaluate(args=>window.setPowerOutlet(...args),args);
        assert.equal(await powerSummary.locator('[data-energy-kind]').count(),0,'outlet identity and reliable current class remain required after each update');
        await page.evaluate(()=>window.setPowerOutlet());assert.match(await powerSummary.textContent(),/12,5 W.*24,7 kWh/);
      }
      assert.equal(await page.evaluate(()=>window.sent.length),beforePowerOpen,'state-only metadata changes cause no additional commands');
      const powerDevice=page.locator('.brain-scoped-device').filter({hasText:'Messsteckdose'});
      await powerDevice.locator('summary').click();
      await powerDevice.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
      await page.locator('.brain-device-energy').waitFor();
      assert.match(await page.locator('.brain-device-energy').textContent(),/12,5 W.*24,7 kWh/);
      assert.equal(await page.evaluate(()=>window.sent.length),beforePowerOpen);
      await page.evaluate(()=>window.setSignedPower(true));
      assert.match(await page.locator('.brain-device-energy').textContent(),/Gerätewerte aus Home Assistant:.*-12,5 W.*Flussrichtung nicht belegt/);
      assert.doesNotMatch(await page.locator('.brain-device-energy').textContent(),/kWh|Einspeisung|Verbrauch|Am Gerät gemessen/);
      assert.equal(await page.evaluate(()=>window.sent.length),beforePowerOpen);
      await page.evaluate(()=>window.setSignedPower(false));
      assert.equal(await page.locator('.brain-device-energy').isVisible(),false);
      await page.evaluate(()=>window.invalidatePower());
      assert.equal(await page.locator('.brain-device-energy').isVisible(),false);
      assert.equal(await page.locator('.brain-device-energy').textContent(),'');
      await page.evaluate(()=>window.showSensorOnly());
      await page.getByText('Öffne eine Gerätekarte für Messwerte und Originalentitäten.').waitFor();
      await page.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
      await page.locator('.brain-scoped-device > summary').click();
      await page.getByRole('button',{name:'Gerät im Brain öffnen'}).click();
      await page.getByRole('heading',{name:'Gerätekarte: Raumfühler'}).waitFor();
      assert.equal(await page.getByRole('region',{name:'Gerätesteuerung im Brain'}).count(),0);
      assert.deepEqual(await page.evaluate(()=>window.sent),[['binary_sensor.work','light.desk']]);
      await page.evaluate(()=>window.showCrowded());
      const complete=page.locator('[data-brain-complete-inventory]');
      assert.equal(await complete.getAttribute('open'),'');
      assert.equal(await complete.locator('[data-brain-inventory-entity="automation.crowded"]').count(),1);
      assert.equal(await complete.locator('[data-brain-inventory-entity^="light.unrelated_"]').count(),0,'foreign rule targets are not zone inventory');
      await complete.getByRole('button',{name:'Regel mit vielen Zielen: Regelkarte öffnen',exact:true}).press('Enter');
      await page.getByRole('heading',{name:'Regelkarte: Regel mit vielen Zielen'}).waitFor();
      assert.equal(await complete.count(),0,'selected rule withdraws zone inventory');
      assert.deepEqual(await page.evaluate(()=>window.sent),[['binary_sensor.work','light.desk']]);
      await page.evaluate(()=>window.showCrowded());
      await page.locator('.brain-zone-device-index > summary').click();
      await page.locator('.brain-scoped-device > summary').click();
      await page.getByRole('button',{name:'Gerät im Brain öffnen'}).click();
      await page.locator('.brain-configured-edge').first().waitFor({state:'attached'});
      assert.equal(await page.locator('.brain-configured-edge').count(),1);
      assert.equal(await page.locator('[data-brain-key^="light.unrelated_"]').count(),0);
      await page.locator('.native-brain-crumbs').getByRole('button',{name:'Gesamtübersicht'}).click();
      await volumes.first().waitFor({state:'attached'});
      assert.deepEqual(await volumeData(),returnedView); // restore orbit, not just colors
      await page.getByRole('button',{name:'In Arbeitsbereich zoomen',exact:true}).click();
      await page.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
      assert.equal((await page.evaluate(()=>window.sent)).length,1);
      await page.evaluate(()=>window.showAfterrun());
      await page.getByRole('heading',{name:'Regelkarte: Nachlauf Arbeitsbereich'}).waitFor();
      const index=page.locator('.brain-index');
      if(await index.getAttribute('open')===null)await index.locator('summary').click();
      const step=page.getByRole('button',{name:'Regelschritt 1 hervorheben',exact:true});
      const second=page.getByRole('button',{name:'Regelschritt 2 hervorheben',exact:true});
      assert.equal(await step.getAttribute('aria-pressed'),'false');
      await step.press('Enter');
      assert.equal(await step.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.brain-configured-edge[data-step-focus="selected"]').count(),2);
      assert.equal(await page.locator('.brain-configured-edge[data-step-focus="other"]').count(),2);
      assert.equal(await page.locator('.brain-verified-edge,.brain-running-path').count(),0);
      await second.click();
      assert.equal(await step.getAttribute('aria-pressed'),'false');
      assert.equal(await second.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.brain-configured-edge[data-step-focus="selected"]').count(),2);
      await second.press('Enter');
      assert.equal(await page.locator('[data-step-focus]').count(),0);
      assert.equal((await page.evaluate(()=>window.sent)).length,1);
      const helper=page.getByRole('button',{name:'Nachlauf · 10 Min. im Editor öffnen'});
      assert.equal(await helper.count(),1);
      assert.equal(await page.getByRole('button',{name:'Nachlauf · 7 Min. im Editor öffnen'}).count(),0);
      await stage.press('ArrowRight');
      const positions=()=>page.locator('.brain-objects g[transform]').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('transform')));
      const saved=await positions();
      await helper.click();
      assert.deepEqual(await page.evaluate(()=>window.parameters),[['binary_sensor.work','input_number.afterrun','action/0/choose/0/sequence/0']]);
      await stage.press('ArrowLeft');
      assert.notDeepEqual(await positions(),saved);
      assert.equal(await page.evaluate(()=>window.restoreAfterrun()),true);
      assert.deepEqual(await positions(),saved);
      assert.equal(await page.evaluate(()=>document.activeElement?.dataset.brainHelper),'input_number.afterrun');
      assert.equal(await page.evaluate(()=>window.restoreAfterrun('input_number.other')),false);
      await page.evaluate(()=>window.showMediaDevice());
      await page.locator('.brain-zone-device-index > summary').click();
      await page.locator('.brain-scoped-device > summary').click();
      await page.getByRole('button',{name:'Gerät im Brain öffnen'}).click();
      const mediaPanel=page.locator('.ps-media-detail');
      await mediaPanel.getByText('Wiedergabe · Zonentitel · Quelle: TV',{exact:true}).waitFor();
      await mediaPanel.getByText('Lautstärke 0 %',{exact:true}).waitFor();
      assert.equal(await page.locator('.ps-media-detail').count(),1);
      assert.equal(await mediaPanel.getByRole('button').count(),0);
      assert.equal((await page.evaluate(()=>window.sent)).length,1);
      await page.locator('.native-brain-crumbs').getByRole('button',{name:'Arbeitsbereich'}).click();
      assert.equal(await mediaPanel.count(),0);
      await page.evaluate(()=>window.showMediaDevice(true));
      await page.locator('.brain-zone-device-index > summary').click();
      await page.locator('.brain-scoped-device > summary').click();
      await page.getByRole('button',{name:'Gerät im Brain öffnen'}).click();
      const pause=mediaPanel.getByRole('button',{name:'Pause',exact:true});
      await pause.waitFor();
      assert.deepEqual(await page.evaluate(()=>window.mediaSent),[]);
      await pause.click();
      assert.deepEqual(await page.evaluate(()=>window.mediaSent),[{
        anchor:'binary_sensor.work',entity:'media_player.office',revision:'2026-12-21T08:30:00+00:00',kind:'pause'
      }]);
      assert.equal(await mediaPanel.getByRole('group',{name:'Fernbedienung'}).count(),0);

      const cameraOpen=async allowed=>{
        await page.evaluate(value=>window.showCamera(value),allowed);
        await page.locator('.brain-zone-device-index > summary').click();
        await page.locator('.brain-scoped-device > summary').click();
        await page.getByRole('button',{name:'Gerät im Brain öffnen'}).click();
      };
      assert.deepEqual(await page.evaluate(()=>window.cameraCalls),[]);
      await cameraOpen(false);
      await page.getByText('Kameradetail derzeit nicht verfügbar.',{exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.cameraCalls),[['auth','binary_sensor.work','camera.office']]);
      await cameraOpen(true);
      // The fixture provides a real decodable PNG, but no browser receipt;
      // neither the camera capture time nor the receive time is inferred.
      await page.getByText('Standbild (kein Livebild) · Abrufzeit im Browser unbekannt · Aufnahmezeit unbekannt.',{exact:true}).waitFor();
      assert.equal(await page.locator('.ps-camera-detail img').count(),1);
      assert(await page.locator('.ps-camera-detail img').evaluate(image=>image.complete&&image.naturalWidth===32&&image.naturalHeight===24));
      const cameraLive=page.getByRole('button',{name:'In Kamera zoomen · Livebild',exact:true});
      await cameraLive.waitFor();
      assert.deepEqual((await page.evaluate(()=>window.cameraCalls)).slice(1),[
        ['auth','binary_sensor.work','camera.office'],['still','binary_sensor.work','camera.office']
      ]);
      await cameraLive.click();
      await page.getByRole('button',{name:'Zurück zum Standbild',exact:true}).waitFor();
      await page.getByText('Standbild (kein Livebild) · Abrufzeit im Browser unbekannt · Aufnahmezeit unbekannt. Livebild nicht verfügbar.',{exact:true}).waitFor();
      assert.equal(await page.locator('.ps-camera-detail video').count(),0);
      assert(await page.locator('.ps-camera-detail img').evaluate(image=>image.complete&&image.naturalWidth===32&&image.naturalHeight===24));
      assert.deepEqual((await page.evaluate(()=>window.cameraCalls)).slice(3),[
        ['auth','binary_sensor.work','camera.office'],['still','binary_sensor.work','camera.office'],['stream','binary_sensor.work','camera.office']
      ]);
      await page.getByRole('button',{name:'Zurück zum Standbild',exact:true}).click();
      // The fixture provides a real decodable PNG, but no browser receipt;
      // neither the camera capture time nor the receive time is inferred.
      await page.getByText('Standbild (kein Livebild) · Abrufzeit im Browser unbekannt · Aufnahmezeit unbekannt.',{exact:true}).waitFor();
      assert.equal(await page.locator('.ps-camera-detail img').count(),1);
      assert(await page.locator('.ps-camera-detail img').evaluate(image=>image.complete&&image.naturalWidth===32&&image.naturalHeight===24));
      assert.deepEqual((await page.evaluate(()=>window.cameraCalls)).slice(6),[
        ['auth','binary_sensor.work','camera.office'],['still','binary_sensor.work','camera.office']
      ]);
      await page.evaluate(()=>window.hideCamera());await page.getByText('Kamera derzeit nicht verfügbar.',{exact:true}).waitFor();
      assert.equal(await page.locator('.ps-camera-detail img,.ps-camera-detail video').count(),0);
      assert.equal(await cameraLive.count(),0);
      await page.locator('.native-brain-crumbs').getByRole('button',{name:'Arbeitsbereich'}).click();
      assert.equal(await page.locator('.ps-camera-detail').count(),0);
      assert.deepEqual(errors,[]);
      await page.close();
      console.log(width+': device zoom, exact entities, media status, no command on open, return verified');
    }
    const mini=await browser.newPage({viewport:{width:1280,height:900}});
    await mini.goto('http://127.0.0.1:'+server.address().port+'/?mini');
    await mini.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
    assert.equal(await mini.locator('.native-brain-crumbs').getByRole('button',{name:'Gesamtübersicht'}).count(),0);
    const stage=mini.locator('.brain-figure');
    await stage.press('-');await stage.press('-');
    assert.equal(await mini.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).count(),1);
    assert.deepEqual(await mini.evaluate(()=>window.sent),[]);
    await mini.close();
    console.log('Mini profile: scoped renderer stays within its zone and performs no action.');
  }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
