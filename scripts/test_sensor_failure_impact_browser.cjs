'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const page=await browser.newPage({viewport:{width,height:900}}),origin='http://sensor-impact.fixture';
  const assets={'brain-v7.js':bundled?'brain-v7.js':'native_brain.js','brain-scene-v5.js':bundled?'brain-scene-v5.js':'shared_brain_scene.js'};
  await page.route(origin+'/**',route=>{
   const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.origin!==origin,route=>route.abort());
  await page.goto(origin+'/pilotsuite-zone');await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.demo_zone',id='sensor.exact_lux',other='sensor.exact_lux_other',room='office';
   const sensor={entity:id,name:'Arbeitszimmerfenster mit langem Sensor-Namen',unit:'lx',state:'0'};
   const otherSensor={...sensor,entity:other};
   const states={[id]:{entity_id:id,state:'0',attributes:{friendly_name:sensor.name,device_class:'illuminance',unit_of_measurement:'lx'}},
    [other]:{entity_id:other,state:'unavailable',attributes:{device_class:'illuminance',unit_of_measurement:'lx'}}};
   const direct={entity:'automation.direct_dependency',name:'Direkte Lichtregel',sources:[{kind:'numeric_state',entity:id}],targets:[],steps:[],
    conditions:[{scope:'global',items:[{kind:'and',children:[{kind:'state',entities:[id]}]}]},
     {scope:'action/0/choose/0',items:[{kind:'numeric_state',entities:[id]}]}]};
   const foreign={...direct,entity:'automation.homonym',name:'Andere Lichtregel',sources:[{kind:'state',entity:other}],conditions:[
    {scope:'global',items:[{kind:'template',entities:[id]},{kind:'state',entities:[other]}]}]};
   window.ops=[];window.originals=[];window.mode='good';window.fixture=el;window.late=null;let failed=false;
   document.addEventListener('hass-more-info',event=>window.originals.push(event.detail.entityId));
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states,...(app?{}:{entities:{}}),
    ...(app?{panelContract:{legacy:false,mode:'native'},watchNativeBrainScope:invalidate=>{let live=true;return {ready:Promise.resolve(true),current:()=>live,stop:()=>{live=false;}};},verifyBrainDetails:async req=>{
     window.originals.push(req.entity);return req.anchor===anchor&&req.entity===id&&req.isCurrent();
    }}:{}),callWS:async req=>{
     ops.push(req);const op=req.type.split('/').pop();
     if(op==='workspace'){
      if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
      if(req.anchor!==anchor)throw Error('wrong anchor');
      const subrooms=[{path:room,name:'Arbeitszimmer',entities:[id]}];
      if(req.include_history_sources)return {history_sources:[sensor,otherSensor],subrooms};
      return {zone:'Testzone',presence:'off',visual_id:'registry:'+'a'.repeat(32),label_membership:{truncated:false,items:[sensor,otherSensor].map(row=>({entity:row.entity,relation:'assignment',label_ids:['zone']}))},sensors:{items:[sensor,otherSensor],truncated:false},members:[],subrooms};
     }
     if(op==='brain_topology'){
      if(req.anchor!==anchor)throw Error('wrong anchor');
      if(mode==='retry'&&!failed){failed=true;throw Error('temporary');}
      if(mode==='retry')return new Promise(resolve=>window.late=()=>resolve({rules:[direct,foreign]}));
      return {rules:mode==='empty'?[foreign]:[direct,foreign]};
     }
     if(req.type==='history/history_during_period'){
      const at=Date.parse(req.start_time)/1000+60;
      return Object.fromEntries(req.entity_ids.map(entity=>[entity,[{s:'0',lu:at,a:{unit_of_measurement:'lx'}}]]));
     }
     return {};
    }};
   window.openCase=(value,useOther=false)=>{
    window.mode=value;failed=false;void el.showNativeBrain(anchor,null,{entity:useOther?other:id,unit:'lx',room});
   };
   window.openZone=()=>el.openView('zones',{anchor});window.openZone();
  },bundled);
  const scope=host.locator('[data-ps-sensor-failure-impact]');
  const check=scope.getByRole('button',{name:'Wenn dieser Sensor ausfällt',exact:true});
  const detail=host.getByRole('heading',{name:'Sensorverlauf',exact:true});
  const history=host.locator('[data-ps-history-detail] svg');
  const counts=()=>page.evaluate(()=>ops.filter(row=>row.type.endsWith('/brain_topology')).length);
  // The actual Systemgesundheit summary points into the ordinary sensor
  // gallery; open the exact chart, use the same selected-scope original
  // affordance, then the affected rule and return to the same zone.
  const health=host.locator('[data-ps-zone-sensor-health]');
  await health.getByText('1 gemeldet · 1 nicht verfügbar · 0 unbekannt (2 zugeordnete Sensoren).',{exact:true}).waitFor();
  await health.getByText(/Wenn dieser Sensor ausfällt/).waitFor();
  const exactChart=host.locator('[data-ps-sensor-compact="sensor.exact_lux"]');
  await exactChart.scrollIntoViewIfNeeded();await exactChart.locator('svg').waitFor();
  await exactChart.click();await detail.waitFor();await history.waitFor();
  const original=bundled?host.getByRole('button',{name:'Details in PilotSuite: Arbeitszimmerfenster mit langem Sensor-Namen',exact:true}):
   host.getByRole('button',{name:'In Home Assistant öffnen: Arbeitszimmerfenster mit langem Sensor-Namen',exact:true});
  await original.press('Enter');
  if(bundled){const dialog=host.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'});
   await dialog.getByText('sensor.exact_lux',{exact:true}).waitFor();
   await dialog.getByText('Arbeitszimmerfenster mit langem Sensor-Namen',{exact:true}).waitFor();
   await dialog.getByRole('button',{name:'Details schließen'}).click();
   assert.equal(await original.evaluate(el=>el.getRootNode().activeElement===el),true);
  }
  assert.deepEqual(await page.evaluate(()=>originals),['sensor.exact_lux']);
  const initialGraph=await counts();await check.press('Enter');
  await scope.getByRole('button',{name:'Regel im Brain öffnen: Direkte Lichtregel',exact:true}).press('Enter');
  await host.getByText('Regelkarte: Direkte Lichtregel',{exact:true}).waitFor();
  assert.equal(await counts(),initialGraph);
  if(!bundled)await page.goBack();else await host.getByRole('button',{name:'Zone bedienen',exact:true}).click();
  await health.getByText('1 gemeldet · 1 nicht verfügbar · 0 unbekannt (2 zugeordnete Sensoren).',{exact:true}).waitFor();
  assert.equal(page.context().pages().length,1);assert.equal(await scope.count(),0);
  assert(!await page.evaluate(()=>ops.some(row=>/call_service|\/preview|\/confirm/.test(row.type))));
  await page.evaluate(()=>{window.ops=[];openCase('good');});
  await detail.waitFor();await history.waitFor();assert.equal(await counts(),1);
  assert.equal(await scope.getByRole('link').count(),0);
  assert.equal(await host.getByText('0 lx',{exact:true}).first().count(),1);
  await check.press('Enter');
  const impact=scope.getByText('Direkter Auslöser · Direkte Hauptbedingung · Direkte Bedingung im Regelschritt',{exact:true});
  await impact.waitFor();assert(await impact.evaluate(el=>el.clientWidth>=el.scrollWidth));
  assert.equal(await scope.getByText(/Gesamtzone dieses Teilraums/).count(),1);
  assert.equal(await scope.getByText(/Andere Lichtregel/).count(),0);
  assert.equal(await counts(),1,'reuse the exact selected-zone graph, not another topology read');
  await scope.getByRole('button',{name:'Regel im Brain öffnen: Direkte Lichtregel',exact:true}).press('Enter');
  await host.getByText('Regelkarte: Direkte Lichtregel',{exact:true}).waitFor();assert.equal(await counts(),1);
  await page.evaluate(()=>openCase('empty'));await detail.waitFor();await check.press('Enter');
  await scope.getByText('Keine direkte Verwendung im gelesenen Regelausschnitt belegt.',{exact:true}).waitFor();
  // A completed negative result is still selected-zone evidence. A hidden
  // document invalidates the existing Brain drill authority immediately.
  const hiddenReads=await counts();
  await page.evaluate(()=>{
   Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));
   Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal(await scope.getByText('Keine direkte Verwendung im gelesenen Regelausschnitt belegt.',{exact:true}).count(),0);
  assert.equal(await scope.getByText('Sensorzuordnung nicht mehr aktuell.',{exact:true}).count(),1);
  assert.equal(await counts(),hiddenReads);
  await page.evaluate(()=>openCase('retry'));await detail.waitFor();await check.press('Enter');
  await page.waitForFunction(()=>window.late!==null);
  const second=await counts();
  await check.evaluate(el=>el.click());assert.equal(await counts(),second,'one explicit retry only');
  await page.evaluate(()=>{fixture.hass={...fixture.ha,entities:{}};late();});
  await scope.getByText('Sensorzuordnung nicht mehr aktuell.',{exact:true}).waitFor();
  assert.equal(await impact.count(),0);
  await page.evaluate(()=>openCase('good',true));
  await host.getByText('Dieser Sensor ist hier nicht mehr eindeutig zugeordnet oder lesbar.',{exact:true}).waitFor();
  assert.equal(await scope.count(),0);assert.equal(browser.contexts().flatMap(c=>c.pages()).length,1);
  assert(!await page.evaluate(()=>ops.some(row=>/call_service|\/preview|\/confirm/.test(row.type))));
  console.log((bundled?'App packed':'Native')+' '+width+': direct sensor impact, exact trigger/main/step, zero, scoped same-map rule link and one lazy retry, room/revocation denied');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
