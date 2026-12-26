'use strict';
// Synthetic admitted topology; actual Native/App panel, no household.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}}),root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'},origin='https://device-rules.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const anchor='binary_sensor.office';window.ops=[];
   const members=[{entity:'light.desk',name:'Lampe'},{entity:'input_number.threshold',name:'Grenzwert'}],sensors=[{entity:'sensor.temp',name:'Temperatur',unit:'°C'}];
   const states={'input_number.threshold':{entity_id:'input_number.threshold',state:'20',attributes:{}},'light.desk':{entity_id:'light.desk',state:'on',attributes:{}},'sensor.temp':{entity_id:'sensor.temp',state:'21',attributes:{unit_of_measurement:'°C'}}};
   const rules=Array.from({length:5},(_,i)=>({entity:'automation.light_'+i,name:'Lichtregel '+i,sources:[],targets:['light.desk'],steps:[]}));
   rules.push({entity:'automation.guard',name:'Temperaturbedingung',sources:[],targets:[],steps:[],conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp']}]}]});
   rules.push({entity:'automation.nested',name:'Verschachtelte Temperaturbedingung',sources:[],targets:[],steps:[],conditions:[{scope:'action/2',items:[{kind:'and',children:[{kind:'numeric_state',entities:['sensor.temp','sensor.foreign']}]}]}]});
   rules.push({entity:'automation.threshold',name:'Dynamischer Grenzwert',sources:[],targets:[],steps:[],conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'numeric_state',entities:['sensor.foreign'],above:'input_number.threshold',below:'input_number.foreign'}]}]});
   rules.push({entity:'automation.ninth',name:'Neunte Regel',sources:[],targets:['light.desk'],steps:[]});
   rules.push({entity:'automation.disabled',name:'Deaktiviert',sources:[],targets:[],steps:[],conditions:[{scope:'global',items:[{kind:'disabled',entities:['sensor.temp']}]}]});
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states,callWS:async req=>{
    ops.push(req);
    if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Arbeitsbereich',presence:'off',members,sensors:{items:sensors,truncated:false},device_scope:{devices:[{id:'desk',name:'Arbeitsplatz',entities:['light.desk','sensor.temp','input_number.threshold']}]}}:{zones:[{anchor,name:'Arbeitsbereich',state:'off'}]};
    if(req.type.endsWith('/brain_topology'))return {rules};
    if(req.type.endsWith('/inspect'))return {};
    if(req.type.endsWith('/brain_runs'))return {runs:[]};
    throw Error('unexpected '+req.type);
   }};el.openView('brain',{anchor});
  });
  const panel=host.locator('.brain-panel'),pin=id=>panel.locator(`.brain-region[data-brain-key="${id}"]`);
  await panel.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
  await panel.getByRole('button',{name:'Geräte im Brain auswählen'}).click();
  await panel.locator('[data-brain-search-device="desk"] summary').click();await panel.getByRole('button',{name:'Gerät im Brain öffnen'}).click();
  await panel.getByRole('heading',{name:'Gerätekarte: Arbeitsplatz'}).waitFor();
  await panel.getByRole('heading',{name:'Zugeordnete Automationen · 9 bestätigt · Gesamtumfang unbekannt'}).waitFor();
  assert.equal(await panel.locator('[data-brain-device-rule]').count(),9);
  await panel.getByText('Bedingungsgrenzwert: Grenzwert',{exact:false}).waitFor();
  assert.equal(await pin('automation.ninth').count(),0);
  const ruleGeometry=await panel.locator('.brain-figure').evaluate(el=>{
   const box=el.getBoundingClientRect();return [...el.querySelectorAll('.brain-region[data-brain-key^="automation."]')].map(pin=>{
    const rect=pin.getBoundingClientRect();return {id:pin.dataset.brainKey,visible:!pin.hidden&&pin.getAttribute('aria-hidden')!=='true',fit:rect.left>=box.left-.5&&rect.right<=box.right+.5&&rect.top>=box.top-.5&&rect.bottom<=box.bottom+.5};
   });
  });
  assert.equal(ruleGeometry.length,8);assert(ruleGeometry.every(row=>row.visible&&row.fit),JSON.stringify(ruleGeometry));
  await panel.getByText('Automationen: 1',{exact:false}).first().waitFor();
  const initial=await page.evaluate(()=>ops.length);
  await panel.locator('[data-brain-device-rule="automation.ninth"]').focus();
  assert.equal(await pin('automation.light_4').count(),1);assert.equal(await pin('automation.guard').count(),1);assert.equal(await pin('automation.nested').count(),1);
  assert.equal(await panel.locator('.brain-rule-association').count(),3);
  const associationLegend=panel.locator('[data-legend-kind=association]');await associationLegend.waitFor({state:'visible'});assert.equal(await associationLegend.count(),1);assert.match(await associationLegend.textContent(),/keine Ausführung bestätigt/);
  const associationPaint=await panel.evaluate(el=>{const edge=el.querySelector('.brain-rule-association'),sample=el.querySelector('[data-legend-kind=association] .brain-legend-sample'),rect=sample.getBoundingClientRect();return {stroke:getComputedStyle(edge).stroke,dashed:getComputedStyle(edge).strokeDasharray,swatch:getComputedStyle(sample,'::before').backgroundImage,box:rect.width>0&&rect.height>0,active:!el.querySelector('[data-legend-kind=active-path]').hidden};});
  assert.equal(associationPaint.stroke,'rgb(230, 198, 255)');assert.match(associationPaint.dashed,/1\.5px.*4px/);assert.match(associationPaint.swatch,/repeating-linear-gradient.*rgb\(230, 198, 255\).*1\.5px.*5\.5px/);assert(associationPaint.box);assert.equal(associationPaint.active,false);
assert.equal(await pin('automation.threshold').count(),1);assert.equal(await pin('input_number.foreign').count(),0);assert.equal(await pin('sensor.foreign').count(),0);
  assert.equal(await page.evaluate(()=>ops.length),initial,JSON.stringify(await page.evaluate(()=>ops)));assert.equal(await panel.locator('.brain-running-path,.brain-readback-pulse').count(),0);
  await panel.locator('[data-brain-device-rule="automation.ninth"]').press('Enter');await panel.getByRole('heading',{name:'Regelkarte: Neunte Regel'}).waitFor();
  assert.equal(await page.evaluate(()=>ops.filter(row=>row.type.endsWith('/brain_topology')).length),1);
  assert.equal(await page.evaluate(()=>ops.filter(row=>row.type.endsWith('/inspect')).length),1);
  assert.equal(await page.evaluate(()=>ops.filter(row=>!['workspace','brain_topology','inspect','brain_runs'].includes(row.type.split('/').pop())).length),0);
  console.log(`${packaged?'App':'Native'} ${width}: nine configured device relationships, bounded eight map, ninth exact named entry, threshold helper, no added topology/inspect or effects`);await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
