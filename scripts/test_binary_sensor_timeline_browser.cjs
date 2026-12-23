'use strict';
// Actual native Zone / Mini / Full renderer, synthetic scoped state and Recorder.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const root=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
 const roomMode=process.env.PILOTSUITE_TEST_SUBROOM_HISTORY==='1';
 const assets={'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
 try{for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://binary-timeline.fixture/**',route=>{
   const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='binary-timeline.fixture',route=>route.abort());
  await page.goto('http://binary-timeline.fixture/');await page.addScriptTag({path:path.join(root,'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,roomMode)=>{
   const anchor='binary_sensor.demo_zone',id='binary_sensor.fixture_motion',bad='binary_sensor.fixture_door';
   const rows=[{entity:id,name:'Testbewegung',unit:null,state:'on'},{entity:bad,name:'Nicht geprüfte Tür',unit:null,state:'on'}];
   const states={[id]:{entity_id:id,state:'on',attributes:{device_class:'motion'}},[bad]:{entity_id:bad,state:'on',attributes:{device_class:'door'}}};
   window.calls=[];window.historyAllowed=true;window.hold=false;window.release=null;window.nativeOriginals=[];
   const hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states,callWS:async req=>{
    calls.push(req);
    if(req.type.endsWith('/workspace')){
     if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
     const subrooms=[{path:'room-one',name:'Teilraum Eins',entities:[id]}];
     if(req.include_history_sources)return {history_sources:historyAllowed?rows:[],subrooms};
     return {zone:'Testzone',presence:'off',sensors:{items:rows,truncated:false},members:[],subrooms};
    }
    if(req.type.endsWith('/brain_topology'))return {rules:[]};
    if(req.type==='history/history_during_period'){
     if(req.entity_ids.length!==1||req.entity_ids[0]!==id)throw Error('wrong scope');
     if(hold)await new Promise(resolve=>window.release=resolve);
     const t=Date.parse(req.start_time)/1000+60;
     return {[id]:[{s:'on',lu:t,a:{device_class:'motion'}},{s:'off',lu:t+30,a:{device_class:'motion'}},
      {s:'unavailable',lu:t+60,a:{device_class:'motion'}},{s:'on',lu:t+90,a:{device_class:'door'}},
      {s:'on',lu:t+120,a:{device_class:'motion'}}]};
    }
    throw Error('unavailable fixture: '+req.type);
   }};
   el.hass=hass;
   window.openFull=()=>el.openView('brain',{anchor});
   window.invalidate=()=>{hass.states={...hass.states,[id]:{...states[id],attributes:{device_class:'door'}}};el.hass={...hass};};
   document.addEventListener('hass-more-info',event=>nativeOriginals.push(event.detail.entityId));
   el.openView('zones',{anchor,...(roomMode?{room:'room-one'}:{})});
  },roomMode);
  const calls=()=>page.evaluate(()=>window.calls.filter(row=>row.type==='history/history_during_period').length);
  const check=async chart=>{
   await chart.waitFor();assert.deepEqual(await chart.locator('circle[data-state]').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-state'))),['on','off','unknown','unknown','on']);
   assert.equal(await chart.locator('path').count(),0);
   assert.ok(await chart.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  };
  const compact=host.locator('[data-ps-sensor-compact="binary_sensor.fixture_motion"]');
  await compact.scrollIntoViewIfNeeded();await check(compact.locator('[data-ps-binary-timeline]'));assert.equal(await calls(),1);
  assert.equal(await host.locator('[data-ps-sensor-compact="binary_sensor.fixture_door"]').count(),0);
  if(roomMode){console.log(width+': actual native room binary timeline, unknown gaps without interpolation');await page.close();continue;}
  for(const mode of ['mini','full']){
   let scope=host;
   if(mode==='mini'){scope=host.locator('[data-ps-mini-brain]');if(!await scope.evaluate(el=>el.open))await scope.locator('summary').first().click();}
   else await page.evaluate(()=>window.openFull());
   const pin=scope.locator('.native-brain-markers button[data-brain-key="binary_sensor.fixture_motion"]');await pin.waitFor();
   const before=await calls();await pin.press('+');
   const region=scope.getByRole('region',{name:'Verlauf: Testbewegung',exact:true});await check(region.locator('[data-ps-binary-timeline]'));
   assert.equal(await calls(),before+1);
   await pin.press('+');await page.waitForTimeout(500);assert.equal(await calls(),before+1);
   const detail=region.getByRole('button',{name:'Entitätsdetails: Testbewegung'});await detail.click();assert.deepEqual(await page.evaluate(()=>nativeOriginals.slice(-1)),['binary_sensor.fixture_motion']);
   await pin.press('-');await region.waitFor({state:'hidden'});assert.equal(await calls(),before+1);
   console.log(width+': native '+mode+' exact binary timeline, unknown gap markers, no interpolation/duplicate history');
  }
  const pin=host.locator('.native-brain-markers button[data-brain-key="binary_sensor.fixture_motion"]'),region=host.getByRole('region',{name:'Verlauf: Testbewegung',exact:true});
  const before=await calls();await page.evaluate(()=>window.historyAllowed=false);await pin.press('+');
  await region.getByText('Der aufgezeichnete Verlauf ist für diese Sensorzuordnung nicht bestätigt.',{exact:true}).waitFor();assert.equal(await calls(),before);
  await pin.press('-');await page.evaluate(()=>{window.historyAllowed=true;window.hold=true;});
  await pin.press('+');await page.waitForFunction(()=>typeof window.release==='function');
  await page.evaluate(()=>{window.historyAllowed=false;window.hold=false;window.release();});
  await region.getByText('Der aufgezeichnete Verlauf ist für diese Sensorzuordnung nicht bestätigt.',{exact:true}).waitFor();assert.equal(await region.locator('svg').count(),0);
  await pin.press('-');await page.evaluate(()=>window.historyAllowed=true);await pin.press('+');await check(region.locator('[data-ps-binary-timeline]'));
  await page.evaluate(()=>window.invalidate());await region.waitFor({state:'hidden'});
  assert.equal(await host.locator('.brain-quick-history svg').count(),0);assert.equal(await calls(),before+2);
  assert((await page.evaluate(()=>window.calls)).every(req=>!req.type.includes('command')&&!['call_service','pilotsuite_single_action/preview','pilotsuite_single_action/confirm'].includes(req.type)));
  await page.close();
 }}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
