'use strict';
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),{once}=require('node:events');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=fs.readFileSync('pilotsuite/pilotsuite/web/stock-habitus-inventory.js');
const paths=[];
const server=http.createServer((req,res)=>{
 paths.push(req.url);
 if(req.url==='/stock.js')return res.writeHead(200,{'content-type':'text/javascript; charset=utf-8'}).end(source);
 if(req.url.startsWith('/?more-info'))return res.end('Fixture original');
 res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(`<meta charset=utf-8><main></main><script type=module>
 import {mountStockHabitusInventory} from '/stock.js';
 const anchor='binary_sensor.room';
 const states=Object.fromEntries([
 [anchor,'on',{device_class:'occupancy'}],
 ['media_player.player','playing',{friendly_name:'Testplayer',media_title:'Stück',source:'Radio',volume_level:.34,entity_picture:'/forbidden-image'}],
 ['climate.thermostat','heat',{friendly_name:'Thermostat',current_temperature:20.5,temperature:22,hvac_action:'idle'}],
 ['switch.outlet','off',{friendly_name:'Testdose',device_class:'outlet'}],
 ['switch.other','on',{friendly_name:'Testschalter'}],
 ['vacuum.cleaner','docked',{friendly_name:'Roboter',battery_level:72}],
 ['vacuum.unknown','unavailable',{friendly_name:'Nicht erreichbarer Roboter',battery_level:42}],
 ['camera.overview','streaming',{friendly_name:'Testkamera',entity_picture:'/forbidden-camera'}]
 ].map(([entity_id,state,attributes])=>[entity_id,{entity_id,state,attributes}]));
 const types={
 'config/entity_registry/list':[{entity_id:anchor,labels:['habitus_zone','room'],area_id:'r'},
 ...Object.keys(states).filter(id=>id!==anchor).map(entity_id=>({entity_id,labels:['room']}))],
 'config/label_registry/list':[{label_id:'habitus_zone'},{label_id:'room'}],
 'config/area_registry/list':[{area_id:'r',labels:['room']}]
 };
 window.calls=[];
 mountStockHabitusInventory(document.querySelector('main'),{facade:{states,config:{unit_system:{temperature:'°C'}},async callWS(req){
 calls.push(req.type);if(!types[req.type])throw Error('unexpected command');return types[req.type];}}});
 </script>`);
}).listen(0,'127.0.0.1');
(async()=>{let b;try{
 await once(server,'listening');
 b=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 for(const width of [1280,320]){
  const context=await b.newContext({hasTouch:width===320,viewport:{width,height:900}}),page=await context.newPage();
  page.setDefaultTimeout(7500);
  const original='http://127.0.0.1:'+server.address().port;
  await page.goto(original);
  assert.deepEqual(await page.evaluate(()=>calls),[]);
  await page.getByRole('button',{name:'Bestand aus Home Assistant lesen'}).click();
  await page.getByText('binary_sensor.room · Anwesend').click();
  for(const [name,expected] of [
   ['Testplayer',['Momentaufnahme: Wiedergabe','Stück','Radio','34 %']],
   ['Thermostat',['Momentaufnahme: Modus: Heizen','Wartet','20.5 °C','22 °C']],
   ['Testdose',['Momentaufnahme: Aus','Steckdose']],
   ['Testschalter',['Momentaufnahme: Ein']],
   ['Roboter',['Momentaufnahme: An der Station','72 %']],
   ['Nicht erreichbarer Roboter',['Momentaufnahme: Unbekannt']],
   ['Testkamera',['Kamera nur in Home Assistant öffnen. Keine Vorschau in PilotSuite.']],
  ]){
   const summary=page.getByText(name,{exact:true});await summary.click();
   for(const text of expected)await summary.locator('..').getByText(text,{exact:true}).waitFor();
   assert.deepEqual(await summary.locator('..').getByRole('button').allTextContents(),['Original in Home Assistant öffnen']);
  }
  assert.equal(await page.getByText('42 %',{exact:true}).count(),0);
  assert.equal(await page.getByText('Momentaufnahme: streaming',{exact:true}).count(),0);
  assert.equal((await page.evaluate(()=>calls)).length,3);
  assert(!paths.some(url=>url.includes('forbidden')));
  const popup=page.waitForEvent('popup');
  await page.getByText('Testkamera',{exact:true}).locator('..').getByRole('button',{name:'Original in Home Assistant öffnen'}).click();
  await (await popup).waitForURL(original+'/?more-info-entity-id=camera.overview');
  assert.equal((await page.evaluate(()=>calls)).length,6);
  assert.equal(await page.getByText('Testkamera',{exact:true}).locator('..').getAttribute('open'),'');
  await context.close();
  console.log(width+': passive current device details, no extra reads, explicit original camera handoff');
 }
}finally{await b?.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
