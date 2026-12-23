'use strict';
// Actual shared zone element, synthetic current membership and delayed Recorder.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const native=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
 const app=path.resolve(__dirname,'../pilotsuite/pilotsuite/web/app-panel');
 try{for(const mode of ['native','app'])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}}),root=mode==='app'?app:native;
  const names={'brain-v7.js':mode==='app'?'brain-v7.js':'native_brain.js','brain-scene-v5.js':mode==='app'?'brain-scene-v5.js':'shared_brain_scene.js'};
  await page.route('http://history-lease.fixture/**',route=>{
   const name=names[new URL(route.request().url()).pathname.split('/').pop()];
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):
    route.fulfill({contentType:'text/html',body:'<ps-zone-action'+(mode==='app'?' data-pilot-app-shell="true"':'')+'></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='history-lease.fixture',route=>route.abort());
  await page.goto('http://history-lease.fixture/');await page.addScriptTag({path:path.join(root,mode==='app'?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const anchor='binary_sensor.test_zone',power='sensor.fixture_power',co2='sensor.fixture_co2';
   const rows=[{entity:power,name:'Leistung',unit:'W',state:'15.5'},{entity:co2,name:'CO2',unit:'ppm',state:'500'}];
   const states=Object.fromEntries(rows.map(row=>[row.entity,{entity_id:row.entity,state:row.state,attributes:{unit_of_measurement:row.unit}}]));
   const connection=Object.assign(new EventTarget(),{connected:true});window.ops=[];window.pending=[];window.running=0;window.maximum=0;
   const make=(actor,conn)=>({connection:conn,user:{id:actor,is_admin:false},states,callWS:async req=>{
    ops.push({actor,req});
    if(req.type.endsWith('/workspace')){
     if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
     const subrooms=[{path:'one',name:'Teilraum Eins',entities:window.revoked?[co2]:[power,co2]}];
     if(req.include_history_sources)return {history_sources:rows,subrooms};
     return {zone:'Testzone',presence:'off',sensors:{items:rows,truncated:false},members:[],subrooms};
    }
    if(req.type==='history/history_during_period'){
     const at=Date.parse(req.start_time)/1000+60,response={};
     for(const id of req.entity_ids){const entry=rows.find(row=>row.entity===id);assertId(entry);response[id]=[{s:'1',lu:at,a:{unit_of_measurement:entry.unit}},{s:'2',lu:at+10,a:{unit_of_measurement:entry.unit}}];}
     running++;maximum=Math.max(maximum,running);
     return new Promise(resolve=>pending.push({actor,req,release:(value=response)=>{running--;resolve(value);}}));
    }throw Error('unexpected fixture command '+req.type);
   }});
   function assertId(entry){if(!entry)throw Error('unexpected entity');}
   window.changeActor=()=>el.hass=make('second',connection);
   window.changeConnection=()=>el.hass=make('second',Object.assign(new EventTarget(),{connected:true}));
   el.hass=make('first',connection);el.openView('zones',{anchor,room:'one'});
  });
  const list=host.locator('.ps-workspace-sensors');await list.waitFor();
  const link=list.getByRole('button',{name:'Verlauf: Leistung',exact:true});await link.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>pending.length===1);
  await link.click();
  const detail=host.getByRole('region',{name:'Aufgezeichneter Verlauf',exact:true});await detail.waitFor();
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(()=>running),1,'detail must wait for delayed inline read on exact connection');
  await page.evaluate(()=>pending.shift().release());
  await page.waitForFunction(()=>pending.length===1);
  assert.deepEqual(await page.evaluate(()=>pending[0].req.entity_ids),['sensor.fixture_power']);
  assert.equal(await page.evaluate(()=>Date.parse(pending[0].req.end_time)-Date.parse(pending[0].req.start_time)),86400000);
  await page.evaluate(()=>pending.shift().release());await detail.locator('svg').waitFor();
  assert.equal(await page.evaluate(()=>maximum),1);
  const proofCount=()=>page.evaluate(()=>ops.filter(entry=>entry.req.include_history_sources).length);
  const period=detail.getByRole('combobox',{name:'Zeitraum',exact:true});
  // In-flight raw detail from the old actor must never issue a postflight
  // against the changed session. The old DOM and its data must disappear.
  await period.selectOption('6');await page.waitForFunction(()=>pending.length===1);
  const beforeActor=await proofCount();
  await page.evaluate(()=>{changeActor();pending.shift().release();});
  await page.waitForTimeout(150);
  assert.equal(await proofCount(),beforeActor,'old detail never rechecks under replacement actor');
  assert.equal(await detail.locator('svg').count(),0);
  // A queued detail detached by a changed connection must never even begin
  // its scoped preflight or Recorder request after the old lease settles.
  await host.evaluate(el=>el.openView('zones',{anchor:'binary_sensor.test_zone',room:'one'}));
  await list.waitFor();await link.scrollIntoViewIfNeeded();await page.waitForFunction(()=>pending.length===1);
  await link.click();await detail.waitFor();
  const beforeConnection=await proofCount();
  await page.evaluate(()=>{changeConnection();pending.shift().release();});
  await page.waitForTimeout(150);
  assert.equal(await proofCount(),beforeConnection,'stale queued detail never rechecks under replacement connection');
  assert.equal(await page.evaluate(()=>pending.length),0);
  // Current actor, current room, independent pre/post proof. Removing the
  // exact room membership during the explicit read rejects its result.
  await host.evaluate(el=>el.openView('zones',{anchor:'binary_sensor.test_zone',room:'one'}));
  await list.waitFor();await link.scrollIntoViewIfNeeded();await page.waitForFunction(()=>pending.length===1);
  await link.click();await detail.waitFor();await page.evaluate(()=>pending.shift().release());
  await page.waitForFunction(()=>pending.length===1);
  await page.evaluate(()=>{window.revoked=true;pending.shift().release();});
  await detail.getByText('Der aufgezeichnete Verlauf ist für diese Sensorzuordnung nicht bestätigt.',{exact:true}).waitFor();
  assert.equal(await detail.locator('svg').count(),0);
  await page.evaluate(()=>{window.revoked=false;});
  await period.selectOption('6');await page.waitForFunction(()=>pending.length===1);
  await page.evaluate(()=>pending.shift().release({'sensor.fixture_power':Array(20001).fill({s:'1'})}));
  await detail.getByText('Der aufgezeichnete Verlauf konnte gerade nicht geladen werden.',{exact:true}).waitFor();
  assert.equal(await detail.locator('svg').count(),0);
  await period.selectOption('24');await page.waitForFunction(()=>pending.length===1);
  const beforeHidden=await proofCount();
  await page.evaluate(()=>{window.mockHidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.mockHidden});
    document.dispatchEvent(new Event('visibilitychange'));pending.shift().release();window.mockHidden=false;
    document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;});
  await page.waitForTimeout(100);assert.equal(await proofCount(),beforeHidden,'hidden explicit request never postflights');
  assert.equal(await detail.locator('svg').count(),0);
  assert.equal(await page.evaluate(()=>maximum),1);
  console.log(mode+' '+width+': explicit detail serialized, old actor/connection/hidden discarded, exact room reproof, cap denied');
  await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
