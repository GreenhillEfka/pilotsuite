'use strict';
// Native production element with only synthetic current membership and Recorder rows.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const root=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
 const roomMode=process.env.PILOTSUITE_TEST_SUBROOM_HISTORY==='1';
 const assets={'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
 try{for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.route('http://generic-history.fixture/**',route=>{
   const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):
    route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='generic-history.fixture',route=>route.abort());
  await page.goto('http://generic-history.fixture/');await page.addScriptTag({path:path.join(root,'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,roomMode)=>{
   const anchor='binary_sensor.test_zone',power='sensor.fixture_power',co2='sensor.fixture_co2',energy='sensor.fixture_energy';
   const rows=[{entity:power,name:'Leistung',unit:'W',state:'15.5'},
    {entity:co2,name:'CO2',unit:'ppm',state:'500'},{entity:energy,name:'Energie',unit:'kWh',state:'1.234'},
    {entity:'binary_sensor.fixture_presence',name:'Bewegung',unit:'%',state:'on'},
    {entity:'sensor.fixture_unknown',name:'Unbekannt',unit:'W',state:'unknown'},
    {entity:'sensor.fixture_text',name:'Text',unit:'<x>',state:'12'},
    {entity:'sensor.fixture_bulk_6',name:'Übersicht Fixture 6',unit:null,state:'6'},
    {entity:'sensor.fixture_bulk_7',name:'Übersicht Fixture 7',unit:null,state:'7'}];
   const states=Object.fromEntries(rows.map(row=>[row.entity,{entity_id:row.entity,state:row.state,attributes:{unit_of_measurement:row.unit}}]));
   window.ops=[];window.revoke=energy;window.delay=false;window.release=null;
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},states,callWS:async req=>{
     ops.push(req);
     if(req.type.endsWith('/workspace')){
      if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
      const subrooms=[{path:'room-one',name:'Teilraum Eins',entities:window.roomRevoked?[]:[power,co2,energy]}];
      if(req.include_history_sources)return {history_sources:rows.filter(row=>row.entity!==window.revoke),subrooms};
      return {zone:'Testzone',presence:'off',sensors:{items:rows,truncated:false},members:[],subrooms};
     }
     if(req.type==='history/history_during_period'){
      if(req.entity_ids.length>8)throw Error('oversize synthetic query');
      const at=Date.parse(req.start_time)/1000+60,response={};
      for(const id of req.entity_ids){const entry=rows.find(row=>row.entity===id);if(!entry)throw Error('unexpected synthetic entity');
       response[id]=[{s:'0',lu:at,a:{unit_of_measurement:entry.unit}},{s:'unknown',lu:at+10,a:{unit_of_measurement:entry.unit}},
       {s:'99',lu:at+20,a:{unit_of_measurement:'wrong'}},{s:'1.5',lu:at+30,a:{unit_of_measurement:entry.unit}}];}
      if(window.delay)return new Promise(resolve=>window.release=()=>resolve(response));
      return response;
     }throw Error('unexpected synthetic command');
   }};
   el.openView('zones',{anchor,...(roomMode?{room:'room-one'}:{})});
  },roomMode);
  const list=host.locator('.ps-workspace-sensors'),proofs=()=>page.evaluate(()=>ops.filter(req=>req.include_history_sources).length),
    count=()=>page.evaluate(()=>ops.filter(req=>req.type==='history/history_during_period').length);
  await list.waitFor();assert.equal(await list.evaluate(el=>el.open),true);
  for(const name of ['Bewegung','Unbekannt','Text'])assert.equal(await list.getByRole('button',{name:'Kurzverlauf: '+name}).count(),0);
  assert.equal(await list.getByRole('button',{name:'Verlauf: Text',exact:true}).count(),0);
  const chart=id=>list.locator('[data-ps-sensor-compact="'+id+'"]');
  for(const id of ['sensor.fixture_power','sensor.fixture_co2']){
   await chart(id).scrollIntoViewIfNeeded();await chart(id).locator('svg').waitFor();
   assert.equal(await chart(id).locator('circle').count(),2);
   assert.equal((await chart(id).locator('path').getAttribute('d')).match(/M/g).length,2);
   const last=chart(id).locator('[data-ps-history-end-point]'),label=chart(id).locator('[data-ps-history-end-label]');
   assert.equal(await last.getAttribute('data-value'),'1.5');
   assert.equal(await label.textContent(),'1,5 '+(id.endsWith('power')?'W':'ppm'));
   assert.equal(await chart(id).locator('[data-ps-history-end-balloon]').count(),1);
   assert.equal(await chart(id).evaluate(el=>{
     const svg=el.querySelector('svg'),dot=svg.querySelector('[data-ps-history-end-point]'),badge=svg.querySelector('[data-ps-history-end-balloon]'),label=svg.querySelector('[data-ps-history-end-label]'),b=badge.getBBox(),t=label.getBBox();
     return el.getBoundingClientRect().right<=innerWidth&&b.x>Number(dot.getAttribute('cx'))&&t.x>=b.x&&t.x+t.width<=b.x+b.width+.5&&b.x+b.width<=240&&b.y>=0&&b.y+b.height<=65;
   }),true);
  }
  await chart('sensor.fixture_energy').scrollIntoViewIfNeeded();await chart('sensor.fixture_energy').getByText('Verlauf nicht bestätigt',{exact:true}).waitFor();
  if(!roomMode){await chart('sensor.fixture_unknown').scrollIntoViewIfNeeded();await chart('sensor.fixture_unknown').locator('svg').waitFor();}
  const initialCalls=await page.evaluate(()=>ops.filter(req=>req.type==='history/history_during_period'));
  assert.deepEqual(initialCalls.flatMap(req=>req.entity_ids).sort(),['sensor.fixture_co2','sensor.fixture_power',...(!roomMode?['sensor.fixture_unknown']:[])].sort());
  assert(initialCalls.every(req=>Date.parse(req.end_time)-Date.parse(req.start_time)===21600000));
  assert.equal(await list.getByRole('button',{name:/Kurzverlauf:/}).count(),0);
  const initialCount=await count();
  const powerReading=list.locator('[data-ps-sensor-reading="sensor.fixture_power"]');
  assert.equal(await powerReading.isVisible(),true);
  assert.equal(await powerReading.getAttribute('data-ps-history-distinct'),'');
  const exactTime=Number(await chart('sensor.fixture_power').locator('[data-ps-history-end-point]').getAttribute('data-time'));
  await host.evaluate((el,t)=>{
    const id='sensor.fixture_power',next={...el.ha.states[id],state:'1.5',last_updated:new Date(t*1000).toISOString()};
    el.hass={...el.ha,states:{...el.ha.states,[id]:next}};
  },exactTime);
  await powerReading.waitFor({state:'hidden'});
  await host.evaluate(el=>{const id='sensor.fixture_power';el.hass={...el.ha,states:{...el.ha.states,[id]:{...el.ha.states[id],state:'unknown'}}};});
  await powerReading.waitFor({state:'visible'});assert.equal(await powerReading.textContent(),'Nicht bestätigt');
  assert.equal(await powerReading.getAttribute('data-ps-history-distinct'),'');
  await host.evaluate(el=>{const id='sensor.fixture_power';el.hass={...el.ha,states:{...el.ha.states,[id]:{...el.ha.states[id],state:'15.5'}}};});
  await powerReading.waitFor({state:'visible'});assert.equal(await powerReading.textContent(),'15.5 W');
  assert.equal(await count(),initialCount,'current update does not trigger a new history read');
  if(roomMode){
   assert.equal(await list.getByText('Bewegung',{exact:true}).count(),0);
   const link=list.getByRole('button',{name:'Verlauf: Leistung',exact:true});
   assert(await link.evaluate(el=>{
    const row=el.closest('[data-history-available]'),label=row.querySelector('dt'),value=row.querySelector('dd');
    const chart=row.querySelector('.ps-sensor-compact-history'),details=row.querySelector('.ps-native-entity-details'),svg=el.querySelector('svg'),box=node=>node.getBoundingClientRect();
    const fits=node=>{if(!node)return false;const b=box(node);return b.left>=0&&b.right<=innerWidth&&b.width>0&&b.height>0;};
    const name=box(label),reading=box(value),control=box(el),plot=chart&&box(chart),original=details&&box(details),drawing=svg&&box(svg);
    // The automatic plot is the original history button's content, not a
    // separate graph below that button. Verify actual order and containment.
    return chart&&details&&svg&&chart.contains(el)&&el.contains(svg)&&[row,label,value,details,el,chart,svg].every(fits)&&control.height>=44&&original.height>=44&&
      name.right<=reading.left&&Math.abs(name.top-reading.top)<2&&
      original.top>=Math.max(name.bottom,reading.bottom)-.5&&control.top>=original.bottom-.5&&
      plot.left<=control.left+.5&&plot.right>=control.right-.5&&plot.top<=control.top+.5&&plot.bottom>=control.bottom-.5&&
      drawing.left>=control.left-.5&&drawing.right<=control.right+.5&&drawing.top>=control.top-.5&&drawing.bottom<=control.bottom+.5;
   }),'current value stays beside the sensor name; original details and the clickable history plot stack within bounds below');
   await host.evaluate(el=>{window.delay=true;el.openView('zones',{anchor:'binary_sensor.test_zone',room:'room-one'});});
   await chart('sensor.fixture_power').scrollIntoViewIfNeeded();await page.waitForFunction(()=>!!window.release);
   await page.evaluate(()=>{window.roomRevoked=true;window.delay=false;window.release();window.release=null;});
   await chart('sensor.fixture_power').getByText('Verlauf nicht bestätigt',{exact:true}).waitFor();
   assert.equal(await chart('sensor.fixture_power').locator('svg').count(),0);assert.equal(await count(),initialCount+1);
   await host.evaluate(el=>{window.roomRevoked=false;el.openView('zones',{anchor:'binary_sensor.test_zone',room:'room-one'});});
   await chart('sensor.fixture_power').scrollIntoViewIfNeeded();await chart('sensor.fixture_power').locator('svg').waitFor();
   await list.getByRole('button',{name:'Verlauf: Leistung',exact:true}).click();
   await host.getByRole('region',{name:'Aufgezeichneter Verlauf',exact:true}).locator('svg').waitFor();
   assert.deepEqual((await page.evaluate(()=>ops.filter(req=>req.type==='history/history_during_period'))).at(-1).entity_ids,['sensor.fixture_power']);
   console.log(width+': room-only automatic numeric history, revoked roster drops late payload, detailed history retained');await page.close();continue;
  }
  // A modern long sensor roster is already open; search is available on
  // entry and pure unitless rows must never start Recorder history.
  const search=list.getByRole('searchbox',{name:'Sensorwerte suchen',exact:true});await search.waitFor();
  await search.fill('ubersicht 6');await list.getByRole('status').filter({hasText:/^1 von /}).waitFor();
  assert.equal(await list.locator('dl>div:visible').count(),1);
  assert.match(await list.locator('dl>div:visible').first().textContent(),/Übersicht Fixture 6/);
  await search.fill('not a matching sensor');await list.getByRole('status').filter({hasText:'Keine passenden Sensorwerte.'}).waitFor();
  assert.equal(await list.locator('dl>div:visible').count(),0);
  await list.getByRole('button',{name:'Suche leeren',exact:true}).click();
  assert.equal(await list.locator('dl>div:visible').count(),8);assert.equal(await search.evaluate(el=>el.getRootNode().activeElement===el),true);
  await list.locator('summary').click();assert.equal(await list.evaluate(el=>el.open),false);
  await list.locator('summary').click();assert.equal(await list.evaluate(el=>el.open),true);
  await page.waitForTimeout(100);assert.equal(await count(),initialCount,'filter, clear and reopen do not fetch unitless or previously loaded history');
  // Hidden views discard pending data; foreground visibility can resume a bounded read.
  await host.evaluate(el=>{window.delay=true;el.openView('zones',{anchor:'binary_sensor.test_zone'});});
  await list.waitFor();await chart('sensor.fixture_power').scrollIntoViewIfNeeded();await page.waitForFunction(()=>!!window.release);
  await page.evaluate(()=>{window.mockHidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.mockHidden});
    document.dispatchEvent(new Event('visibilitychange'));window.delay=false;window.release();window.release=null;});
  await page.waitForTimeout(100);
  assert.equal(await chart('sensor.fixture_power').locator('svg').count(),0);
  assert.equal(await count(),initialCount+1);
  const powerReads=()=>page.evaluate(()=>ops.filter(req=>req.type==='history/history_during_period'&&req.entity_ids.includes('sensor.fixture_power')).length);
  const hiddenPowerReads=await powerReads();
  await page.evaluate(()=>{window.mockHidden=false;document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;});
  await page.waitForFunction(()=>!document.hidden&&document.visibilityState==='visible');
  await page.waitForTimeout(300);
  const visibility=await chart('sensor.fixture_power').evaluate(el=>{
    const target=el.closest('[data-compact-history]'),r=target.getBoundingClientRect();
    return {visible:r.top<innerHeight&&r.bottom>0&&r.left<innerWidth&&r.right>0,top:r.top,bottom:r.bottom,viewport:innerHeight};
  });
  if(!visibility.visible){
    assert.equal(await powerReads(),hiddenPowerReads,'an offscreen card does not read merely because the document becomes visible');
    assert.equal(await chart('sensor.fixture_power').locator('svg').count(),0);
    await chart('sensor.fixture_power').scrollIntoViewIfNeeded();
  }
  await chart('sensor.fixture_power').locator('svg').waitFor();
  assert.equal(await powerReads(),hiddenPowerReads+1,'visible target resumes exactly one bounded sensor read');
  assert.equal(await chart('sensor.fixture_power').locator('[data-ps-history-end-point]').getAttribute('data-value'),'1.5');
  console.log(width+': actual foreground card '+JSON.stringify(visibility)+'; one resumed power history read');
  // Re-enter during a sent read; new view must wait for the same-connection lease.
  await host.evaluate(el=>{window.delay=true;el.openView('zones',{anchor:'binary_sensor.test_zone'});});
  await list.waitFor();await chart('sensor.fixture_power').scrollIntoViewIfNeeded();await page.waitForFunction(()=>!!window.release);
  const pendingCount=await count();
  await host.evaluate(el=>el.openView('zones',{anchor:null}));
  await host.getByText('Testzone',{exact:true}).first().waitFor();
  assert.equal(await chart('sensor.fixture_power').count(),0);
  await host.evaluate(el=>el.openView('zones',{anchor:'binary_sensor.test_zone'}));
  await list.waitFor();await chart('sensor.fixture_power').scrollIntoViewIfNeeded();await page.waitForTimeout(150);
  assert.equal(await chart('sensor.fixture_power').locator('svg').count(),0);
  assert.equal(await count(),pendingCount,'no overlap across views on same connection');
  await page.evaluate(()=>{window.delay=false;window.release();window.release=null;});
  await chart('sensor.fixture_power').locator('svg').waitFor();
  // Generic Brain route uses exactly the same unit and scope, and opens history deliberately.
  await list.getByRole('button',{name:'Verlauf: Leistung',exact:true}).click();
  await host.getByRole('region',{name:'Aufgezeichneter Verlauf',exact:true}).locator('svg').waitFor();
  assert.equal((await host.locator('.brain-native-history-curve').getAttribute('d')).match(/M/g).length,2);
  const historyRegion=host.getByRole('region',{name:'Aufgezeichneter Verlauf',exact:true});
  const visibleRange=historyRegion.locator('p.brain-history-summary'),description=historyRegion.locator('svg desc');
  await visibleRange.waitFor();assert.match(await visibleRange.textContent(),/Aufgezeichnete Spanne: 0 W bis 1,5 W/);
  assert.equal(await visibleRange.count(),1);assert.equal(await description.count(),1);
  assert.match(await description.textContent(),/Aufgezeichnete Spanne: 0 W bis 1,5 W/);assert.equal(await description.isVisible(),false);
  const calls=await page.evaluate(()=>ops.filter(req=>req.type==='history/history_during_period'));
  assert.deepEqual(calls.at(-1).entity_ids,['sensor.fixture_power']);
  assert.equal(Date.parse(calls.at(-1).end_time)-Date.parse(calls.at(-1).start_time),86400000);
  const beforePin=await count();
  await host.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Testzone',exact:true}).click();
  const pin=host.locator('.brain-region[data-brain-key="sensor.fixture_power"]');
  await pin.waitFor();await pin.focus();await page.waitForTimeout(600);
  assert.equal(await count(),beforePin,'generic Brain focus does not perform hidden Recorder read');
  await pin.press('Enter');
  await host.locator('.brain-quick-history').getByRole('region',{name:'Aufgezeichneter Verlauf'}).locator('svg').waitFor();
  assert.equal(await count(),beforePin+1);
  await page.close();console.log(width+': automatic visible W/ppm/kWh scoped batches, no duplicate, revoked and stale discard, native Brain detail');
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
