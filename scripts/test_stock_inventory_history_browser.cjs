const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),{once}=require('node:events');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=fs.readFileSync('pilotsuite/pilotsuite/web/stock-habitus-inventory.js');
const server=http.createServer((req,res)=>{
 if(req.url==='/stock.js')return res.writeHead(200,{'content-type':'text/javascript'}).end(source);
 if(req.url.startsWith('/?more-info'))return res.end('Fixture original');
 res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(`<main></main><script type=module>
 import {mountStockHabitusInventory} from '/stock.js';
 const types={
 'config/entity_registry/list':[{entity_id:'binary_sensor.room',labels:['habitus_zone','room'],area_id:'r'},
 {entity_id:'light.fixture',labels:['room']},{entity_id:'sensor.fixture',labels:['room']}],
 'config/label_registry/list':[{label_id:'habitus_zone'},{label_id:'room'}],
 'config/area_registry/list':[{area_id:'r',labels:['room']}]
 };
 const states={'binary_sensor.room':{entity_id:'binary_sensor.room',state:'on',attributes:{device_class:'occupancy'}},
 'light.fixture':{entity_id:'light.fixture',state:'on',attributes:{friendly_name:'Testlicht',brightness:200}},'sensor.fixture':{entity_id:'sensor.fixture',state:'24.5',attributes:{friendly_name:'Testtemperatur',unit_of_measurement:'°C'}}};
 window.calls=[];window.appActive=true;
 mountStockHabitusInventory(document.querySelector('main'),{active:()=>window.appActive,facade:{states,async callWS(req){
 calls.push(req);
 if(req.type==='history/history_during_period')return req.entity_ids[0]==='light.fixture'?{'light.fixture':[{lu:Date.now()/1000-60,s:'unavailable'}]}:{'sensor.fixture':[{lu:Date.now()/1000-120,s:'22.50'},{lu:Date.now()/1000-60,s:'unknown'}]};
 return types[req.type];}}});
 </script>`);
}).listen(0,'127.0.0.1');
(async()=>{let b;try{
 await once(server,'listening');
 b=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const context=await b.newContext({hasTouch:true,viewport:{width:393,height:852}}),page=await context.newPage();
 const origin='http://127.0.0.1:'+server.address().port;
 await page.goto(origin);
 await page.getByRole('button',{name:'Bestand aus Home Assistant lesen'}).click();
 await page.getByText('binary_sensor.room · Anwesend').click();
 await page.getByText('Testlicht',{exact:true}).click();
 await page.getByText('Momentaufnahme: Ein · 78 %').waitFor();
 assert.equal((await page.evaluate(()=>calls)).length,3);
 await page.getByRole('button',{name:'Lichtverlauf der letzten 2 Stunden lesen'}).click();
 await page.getByText(/· Lücke/).waitFor();
 await page.getByText('Testtemperatur',{exact:true}).click();
 await page.getByText('Momentaufnahme: 24.5 °C').waitFor();
 await page.getByRole('button',{name:'Sensorverlauf der letzten 2 Stunden lesen'}).click();
 await page.getByText(/· 22\.50$/).waitFor();
 await page.getByText('Aufgezeichnete Rohwerte ohne historische Einheit.',{exact:false}).waitFor();
 const history=(await page.evaluate(()=>calls)).filter(x=>x.type==='history/history_during_period');
 assert.deepEqual(history.map(x=>x.entity_ids),[['light.fixture'],['sensor.fixture']]);
 console.log('WebKit stock snapshots, individual explicit light and numeric histories PASS');
 }finally{await b?.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
