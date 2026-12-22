const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {once}=require('node:events');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=path.resolve(__dirname,'../pilotsuite/pilotsuite/web');
const assets={
 '/stock-brain.js':path.join(source,'stock-brain.js'),
 '/stock-scene-preview.js':path.join(source,'stock-scene-preview.js'),
 '/stock-brain-motion.js':path.join(source,'stock-brain-motion.js'),
 '/workspace.css':path.join(source,'workspace.css'),
 '/stock-habitus-inventory.js':path.join(source,'stock-habitus-inventory.js'),
 '/app-panel/brain-scene-v5.js':process.env.PILOTSUITE_SCENE_PATH||path.join(source,'app-panel/brain-scene-v5.js')
};
const server=http.createServer((req,res)=>{
 if(req.url.startsWith('/?more-info-entity-id='))return res.end('Isolated original Home Assistant detail');
 if(Object.hasOwn(assets,req.url))return res.writeHead(200,{'content-type':req.url.endsWith('.css')?'text/css':'text/javascript'}).end(fs.readFileSync(assets[req.url]));
 res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(`<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/workspace.css"><main></main><script type=module>
 import {mountStockBrain} from '/stock-brain.js';
 const types=window.stockTypes={
 'config/entity_registry/list':[{entity_id:'binary_sensor.room',labels:['habitus_zone','room'],area_id:'r'},
 {entity_id:'light.fixture',id:'lightfixture',device_id:'fixture1',platform:'hue',translation_key:'hue_light',modified_at:1,labels:['room']},
 {entity_id:'light.second',id:'lightsecond',device_id:'fixture2',platform:'hue',translation_key:'hue_light',modified_at:1,labels:['room']},
 {entity_id:'light.group',id:'lightgroup',device_id:'group1',platform:'hue',translation_key:'hue_group',modified_at:1,labels:['room']},
 {entity_id:'binary_sensor.motion_a',labels:['room']},{entity_id:'sensor.temperature',labels:['room']},
 {entity_id:'binary_sensor.other',labels:['habitus_zone','other'],area_id:'o'},{entity_id:'binary_sensor.motion_b',labels:['other']}],
 'config/label_registry/list':[{label_id:'habitus_zone'},{label_id:'room'},{label_id:'other'}],
 'config/area_registry/list':[{area_id:'r',labels:['room']},{area_id:'o',labels:['other']}]
 };
 const states={'binary_sensor.room':{entity_id:'binary_sensor.room',state:'on',attributes:{device_class:'occupancy'}},
 'light.fixture':{entity_id:'light.fixture',state:'on',attributes:{friendly_name:'Testlicht',brightness:191}},
 'light.second':{entity_id:'light.second',state:'off',attributes:{friendly_name:'Zweites Licht',brightness:255}},
 'light.group':{entity_id:'light.group',state:'on',attributes:{friendly_name:'Gruppe'}},

 'binary_sensor.other':{entity_id:'binary_sensor.other',state:'off',attributes:{device_class:'presence'}},
 'sensor.temperature':{entity_id:'sensor.temperature',state:'21.5',attributes:{friendly_name:'Testtemperatur',unit_of_measurement:'°C'}},
 'binary_sensor.motion_a':{entity_id:'binary_sensor.motion_a',state:'off',attributes:{device_class:'motion'}},
 'binary_sensor.motion_b':{entity_id:'binary_sensor.motion_b',state:'off',attributes:{device_class:'motion'}}};
 if(location.search==='?stress=1'){
   for(let i=1;i<=11;i++){
    const tag='stress_'+i,id='binary_sensor.synthetic_'+String(i).padStart(2,'0');
    types['config/entity_registry/list'].push({entity_id:id,labels:['habitus_zone',tag],area_id:tag,
      name:'Synthetischer Habitus-Funktionsbereich mit langem Namen '+i});
    types['config/label_registry/list'].push({label_id:tag});
    types['config/area_registry/list'].push({area_id:tag,labels:[tag]});
    states[id]={entity_id:id,attributes:{device_class:'presence'},state:i%2?'on':'off'};
   }
 }
 window.stockStates=states;
 window.calls=[];window.appActive=true;window.guards=0;window.stops=0;
 const connection=new EventTarget();connection.connected=true;
 let invalidation;
 window.invalidateStock=()=>invalidation?.();
 window.sendStock=(id,state)=>{states[id]={...states[id],state};
  connection.dispatchEvent(new CustomEvent('stock-state-available',{detail:id}));};
 mountStockBrain(document.querySelector('main'),{active:()=>window.appActive,facade:{states,connection,watchStockBrainScope(callback){
  window.guards++;invalidation=callback;return {ready:Promise.resolve(true),stop(){invalidation=null;window.stops++;}};
 },async callWS(req){
 calls.push(req.type);
 if(req.type==='history/history_during_period'){
   if(req.entity_ids.join(',')==='light.fixture')return {'light.fixture':[{lu:Date.now()/1000-60,s:'off'}]};
   if(req.entity_ids.join(',')==='sensor.temperature'){
    if(window.pauseTemperature)await new Promise(ok=>window.releaseTemperature=ok);
    return {'sensor.temperature':[{lu:Date.now()/1000-60,s:'20.50'},{lu:Date.now()/1000-30,s:'unavailable'}]};
   }
   if(req.entity_ids.join(',')!=='binary_sensor.motion_a,binary_sensor.motion_b')throw Error('wrong history scope');
   const now=Date.now()/1000;return {
    'binary_sensor.motion_a':[{lu:now-120,s:'off'},{lu:now-30,s:'on'}],
    'binary_sensor.motion_b':[{lu:now-100,s:'off'},{lu:now-10,s:'on'}]};
 }
 if(!Object.hasOwn(types,req.type))throw Error('unexpected command');return types[req.type];}}});
 </script>`);
}).listen(0,'127.0.0.1');
(async()=>{let b;try{
 await once(server,'listening');
 b=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const width=Number(process.env.PILOTSUITE_VIEWPORT||393),colorScheme=process.env.PILOTSUITE_COLOR_SCHEME||'light';
 const page=await b.newPage({hasTouch:width<600,viewport:{width,height:852},colorScheme});page.setDefaultTimeout(5000);
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.getByRole('button',{name:'Habitus-Zonen aus Home Assistant lesen'}).click();
 const map=page.locator('.brain-figure');
 const shapes=map.locator('.brain-cortex');
 await shapes.first().waitFor();
 const geometry=()=>shapes.evaluateAll(rows=>rows.map(row=>row.getAttribute('d')));
 const colors=await map.locator('.brain-zone-hull').evaluateAll(hulls=>hulls.map(hull=>{
  const style=getComputedStyle(hull);return {color:style.fill,opacity:Number(style.fillOpacity),presence:hull.dataset.presence,stroke:style.strokeWidth};
 }));
 assert.equal(colors.length,2);
 assert.equal(new Set(colors.map(item=>item.color)).size,2,'each renderer color must survive the stock stylesheet');
 assert.ok(colors.every(item=>item.opacity>=.7));
 assert.equal(colors.find(item=>item.presence==='on')?.stroke,'2px');
 assert.equal(colors.find(item=>item.presence==='off')?.stroke,'1px');
 const noGestureCalls=await page.evaluate(()=>calls.length);
 const overviewHeading=page.getByRole('heading',{name:'3D-Brain · Habitus-Zonen'});
 const wheel=(deltaY,ctrlKey=false)=>map.evaluate((el,{deltaY,ctrlKey})=>
  el.dispatchEvent(new WheelEvent('wheel',{deltaY,ctrlKey,bubbles:true,cancelable:true})),{deltaY,ctrlKey});
 const unfocused=await geometry();
 assert.equal(await wheel(-12),true,'unfocused scroll stays with the browser');
 assert.equal(await wheel(-18,true),true,'unfocused control-wheel stays with the browser');
 assert.deepEqual(await geometry(),unfocused);
 await page.getByRole('button',{name:'Karte für Zoom fokussieren',exact:true}).click();
 assert.equal(await map.evaluate(el=>document.activeElement===el),true);
 assert.equal(await wheel(-12),false);
 const first=await geometry();assert.notDeepEqual(first,unfocused);
 assert.equal(await wheel(-12),false);assert.notDeepEqual(await geometry(),first);
 const beforeCtrl=await geometry();assert.equal(await wheel(-18,true),false);
 assert.notDeepEqual(await geometry(),beforeCtrl);
 const safari=(type,scale)=>map.evaluate((el,{type,scale})=>{
  const event=new Event(type,{bubbles:true,cancelable:true});Object.defineProperty(event,'scale',{value:scale});
  return el.dispatchEvent(event);
 },{type,scale});
 const beforeSafari=await geometry();
 assert.equal(await safari('gesturestart',1),false);
 assert.equal(await safari('gesturechange',1.08),false);
 assert.notDeepEqual(await geometry(),beforeSafari);
 assert.equal(await safari('gestureend',1.08),false);
 await overviewHeading.waitFor();
 if(width>=600){
  const beforeMouse=await geometry();
  const box=await map.boundingBox();
  await page.mouse.move(box.x+10,box.y+10);
  await page.mouse.wheel(0,32);
  await page.waitForFunction(path=>document.querySelector('.brain-cortex').getAttribute('d')!==path,beforeMouse[0]);
 }
 await page.getByRole('button',{name:'Ansicht zurücksetzen'}).click();
 const beforeTouch=await geometry();
 const touched=await map.evaluate(el=>{
  const original=el.setPointerCapture;
  // Browser synthetic pointer events lack platform pointer capture.
  el.setPointerCapture=()=>{};
  const box=el.getBoundingClientRect(),at=(type,id,x)=>el.dispatchEvent(new PointerEvent(type,{
    bubbles:true,pointerType:'touch',pointerId:id,button:0,clientX:box.x+x,clientY:box.y+14,
  }));
  const path=()=>el.querySelector('.brain-cortex').getAttribute('d');
  try{
   at('pointerdown',10,20);at('pointerdown',11,80);
   at('pointermove',11,93);const first=path();at('pointermove',11,105);const second=path();
   at('pointerup',10,20);at('pointerup',11,105);
   const pin=el.querySelector('button[data-brain-key]:not([hidden])');
   const clickSuppressed=!pin.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
   return {first,second,clickSuppressed};
  }finally{el.setPointerCapture=original;}
 });
 assert.notEqual(touched.first,beforeTouch[0]);assert.notEqual(touched.first,touched.second);
 assert.equal(touched.clickSuppressed,true);await overviewHeading.waitFor();
 assert.equal(await page.evaluate(()=>calls.length),noGestureCalls,'zoom alone does not read or select a zone');
 await page.getByRole('button',{name:'Ansicht zurücksetzen'}).click();
 const start=await geometry();
 await page.getByRole('button',{name:'Heranzoomen'}).click();
 assert.notDeepEqual(await geometry(),start);
 const zoomed=await geometry();
 await map.locator('button[data-brain-key="binary_sensor.room"]').click();
 await page.getByRole('heading',{name:'3D-Brain · binary_sensor.room'}).waitFor();
 await page.getByRole('list',{name:'Vollständige Liste'}).getByRole('button',{name:/Testlicht/}).click();
 const inspection=page.getByRole('region',{name:'Ausgewählte Entität'});
 await inspection.getByText('Momentaufnahme: Testlicht · Ein · 75 %',{exact:true}).waitFor();
 const openTemperature=()=>page.getByRole('list',{name:'Vollständige Liste'}).getByRole('button',{name:/Testtemperatur/}).click();
 await openTemperature();
 await inspection.getByText('Momentaufnahme: Testtemperatur · 21.5 °C',{exact:true}).waitFor();
 const nativeHistory=()=>page.evaluate(()=>calls.filter(type=>type==='history/history_during_period').length);
 assert.equal(await nativeHistory(),0);
 const mapBeforeHistory=await geometry();
 await inspection.getByRole('button',{name:'Verlauf ansehen',exact:true}).click();
 const panel=inspection.getByRole('region',{name:'Verlauf: Testtemperatur'});
 await panel.getByText(/· 20\.50$/).waitFor();
 await panel.getByText(/· Lücke$/).waitFor();
 assert.equal(await panel.getByText(/20\.50.*°C/).count(),0);
 assert.equal(await nativeHistory(),1);
 assert.deepEqual(await geometry(),mapBeforeHistory);
 await inspection.getByRole('button',{name:'Verlauf schließen',exact:true}).click();
 assert.equal(await panel.count(),0);
 await page.evaluate(()=>window.pauseTemperature=true);
 await inspection.getByRole('button',{name:'Verlauf ansehen',exact:true}).click();
 await page.waitForFunction(()=>typeof window.releaseTemperature==='function');
 await page.getByRole('list',{name:'Vollständige Liste'}).getByRole('button',{name:/Testlicht/}).click();
 await page.evaluate(()=>window.releaseTemperature());
 assert.equal(await panel.count(),0);
 assert.equal(await inspection.getByText(/20\.50/).count(),0);
 await inspection.getByRole('button',{name:'Verlauf ansehen',exact:true}).click();
 await inspection.getByRole('region',{name:'Verlauf: Testlicht'}).getByText(/· Aus$/).waitFor();
 await inspection.getByRole('button',{name:'Verlauf schließen',exact:true}).click();
 const countBefore=await page.evaluate(()=>calls.length);
 const popupPromise=page.waitForEvent('popup');
 await inspection.getByRole('button',{name:'In Home Assistant steuern',exact:true}).click();
 const popup=await popupPromise;
 await popup.waitForURL(/more-info-entity-id=light.fixture$/);
 assert.equal(await popup.evaluate(()=>window.opener),null);
 assert.equal(await popup.evaluate(()=>document.referrer),'');
 assert.equal(await page.evaluate(()=>calls.length),countBefore+3);
 await popup.close();
 for(const target of ['binary_sensor.motion_a','Gruppe']){
  await page.getByRole('list',{name:'Vollständige Liste'}).getByRole('button',{name:new RegExp(target)}).click();
  assert.equal(await inspection.getByRole('button',{name:'In Home Assistant steuern',exact:true}).count(),0);
  await inspection.getByRole('button',{name:'Original in Home Assistant öffnen',exact:true}).waitFor();
 }
 await page.getByRole('list',{name:'Vollständige Liste'}).getByRole('button',{name:/Testlicht/}).click();
 await page.evaluate(()=>window.stockTypes['config/entity_registry/list'].find(row=>row.entity_id==='light.fixture').labels=[]);
 await inspection.getByRole('button',{name:'In Home Assistant steuern',exact:true}).click();
 await inspection.getByText('Original im aktuellen Bestand nicht bestätigt.',{exact:true}).waitFor();
 await page.evaluate(()=>window.stockTypes['config/entity_registry/list'].find(row=>row.entity_id==='light.fixture').labels=['room']);
 assert.equal(await map.locator('.brain-edge').count(),0);
 const observation=page.getByRole('region',{name:'Momentane Zonenaktivität'});
 assert.equal(await page.evaluate(()=>window.guards),0);
 const priorReadCount=await page.evaluate(()=>calls.length);
 await page.evaluate(()=>sendStock('light.fixture','off'));
 await inspection.getByText('Momentaufnahme: Testlicht · Ein · 75 %',{exact:true}).waitFor();
 await inspection.getByText(/Stand beim Auswählen/).waitFor();
 assert.equal(await page.evaluate(()=>calls.length),priorReadCount);
 await page.evaluate(()=>sendStock('light.fixture','on'));
 await observation.getByRole('button',{name:'Zonenaktivität für 30 Sekunden beobachten'}).click();
 const current=observation.getByRole('list',{name:'Aktuelle Zustände'});
 await current.getByText('Testlicht · Ein · 75 %',{exact:true}).waitFor();
 await inspection.getByText('Gemeldeter Live-Zustand: Testlicht · Ein · 75 %',{exact:true}).waitFor();
 await page.evaluate(()=>sendStock('light.fixture','off'));
 await inspection.getByText('Gemeldeter Live-Zustand: Testlicht · Aus',{exact:true}).waitFor();
 await page.evaluate(()=>sendStock('light.fixture','on'));
 await inspection.getByText('Gemeldeter Live-Zustand: Testlicht · Ein · 75 %',{exact:true}).waitFor();
 const wsCount=await page.evaluate(()=>calls.length);
 await page.evaluate(()=>sendStock('binary_sensor.motion_b','on'));
 assert.equal(await current.getByText(/motion_b/).count(),0);
 await page.evaluate(()=>sendStock('binary_sensor.motion_a','on'));
 await current.getByText('binary_sensor.motion_a · Ein · gerade geändert',{exact:true}).waitFor();
 const changed=map.locator('[data-brain-key="binary_sensor.motion_a"]');
 await changed.getByText(/Ein · geändert/).waitFor();
 assert.equal(await changed.evaluate(marker=>getComputedStyle(marker,'::before').borderTopColor),'rgb(255, 188, 101)');
 assert.equal(await changed.evaluate(marker=>getComputedStyle(marker,'::before').borderTopWidth),'2px');
 assert.equal(await map.locator('.brain-edge').count(),0);
 assert.equal(await page.evaluate(()=>calls.length),wsCount);
 await page.evaluate(()=>invalidateStock());
 await observation.getByText(/Zuordnungen wurden geändert/).waitFor();
 await inspection.getByText(/Zustand nicht mehr verfügbar/).waitFor();
 assert.equal(await inspection.getByText(/Gemeldeter Live-Zustand/).count(),0);
 await page.getByRole('list',{name:'Vollständige Liste'}).getByRole('button',{name:/Testlicht/}).click();
 await inspection.getByText(/Zuordnungen haben sich möglicherweise geändert/).waitFor();
 assert.equal(await inspection.getByRole('button',{name:'In Home Assistant steuern'}).count(),0);
 assert.equal(await current.getByRole('listitem').count(),0);
 assert.equal(await map.locator('[data-stock-state-changed]').count(),0);
 assert.equal(await page.evaluate(()=>window.stops),1);
 await page.evaluate(()=>sendStock('binary_sensor.motion_a','off'));
 await observation.getByRole('button',{name:'Zonenaktivität für 30 Sekunden beobachten'}).click();
 await current.getByText('binary_sensor.motion_a · Aus',{exact:true}).waitFor();
 const preview=page.locator('details').filter({has:page.getByText('Szenenvorschau · nur Lichtzustände',{exact:true})});
 await preview.locator('summary').click();
 assert.equal(await preview.getByRole('checkbox').count(),2);
 assert.equal(await preview.getByRole('checkbox',{name:'Gruppe',exact:true}).count(),0);
 await preview.getByRole('checkbox',{name:'Testlicht',exact:true}).check();
 await preview.getByRole('checkbox',{name:'Zweites Licht',exact:true}).check();
 await preview.getByRole('button',{name:'Momentaufnahme prüfen'}).click();
 await preview.getByText('Testlicht · Ein · 75 %',{exact:true}).waitFor();
 await preview.getByText('Zweites Licht · Aus',{exact:true}).waitFor();

 await page.getByRole('button',{name:'Zur Übersicht'}).click();
 await shapes.first().waitFor();
 assert.equal(await page.evaluate(()=>window.stops),2);
 assert.deepEqual(await geometry(),zoomed);
 assert.deepEqual(await page.evaluate(()=>[...new Set(calls)].sort()),[
  'config/area_registry/list','config/entity_registry/list','config/label_registry/list','history/history_during_period']);
 await page.getByText('Wegkarte · Beobachtete Sensorfolgen',{exact:true}).click();
 await page.getByLabel('Erste Zone').selectOption('binary_sensor.room');
 await page.getByLabel('Zweite Zone').selectOption('binary_sensor.other');
 assert.equal(await nativeHistory(),3);
 await page.getByRole('button',{name:'Vergleich lesen',exact:true}).click();
 const directions=page.getByRole('list',{name:'Beobachtete Folgen je Richtung'});
 await directions.getByText('1 beobachtete Folge',{exact:true}).waitFor();
 assert.equal(await directions.getByText('0 beobachtete Folgen',{exact:true}).count(),1);
 assert.deepEqual(await directions.getByRole('listitem').evaluateAll(nodes=>nodes.map(node=>node.textContent)),[
  'binary_sensor.room→binary_sensor.other1 beobachtete Folge','binary_sensor.other→binary_sensor.room0 beobachtete Folgen']);
 assert.equal(await directions.getByRole('img',{name:'gefolgt von'}).count(),2);
 assert.ok(await directions.evaluate(el=>el.scrollWidth<=el.clientWidth));
 assert.equal(await map.locator('.brain-edge').count(),0);
 await page.getByLabel('Zweite Zone').selectOption('binary_sensor.room');
 assert.equal(await directions.count(),0,'changing the pair clears any old result');
 assert.equal(await nativeHistory(),4);
 await page.goto('http://127.0.0.1:'+server.address().port+'/?stress=1');
 await page.getByRole('button',{name:'Habitus-Zonen aus Home Assistant lesen'}).click();
 const list13=page.getByRole('list',{name:'Vollständige Liste'});
 await list13.getByRole('button',{name:/langem Namen 11/}).waitFor();
 assert.equal(await list13.getByRole('button').count(),13);
 assert.ok(await list13.evaluate(el=>el.scrollWidth<=el.clientWidth));
 const inventory=()=>map.locator('.brain-zone-hull').evaluateAll(nodes=>Object.fromEntries(nodes.map(el=>
  [el.dataset.zoneVolume,{fill:getComputedStyle(el).fill,d:el.getAttribute('d'),presence:el.dataset.presence}])));
 const beforeRoster=await inventory();
 assert.equal(Object.keys(beforeRoster).length,13);
 assert.equal(new Set(Object.values(beforeRoster).map(zone=>zone.fill)).size,13);
 const priorText=await list13.innerText();
 await page.evaluate(()=>{
  const id='binary_sensor.synthetic_01';
  window.stockTypes['config/entity_registry/list'].find(row=>row.entity_id===id).name='A: Umbenannter Habitus-Funktionsbereich mit sehr langem Namen';
  window.stockStates[id].state='off';
 });
 await page.getByRole('button',{name:'Zuordnungen erneut prüfen'}).click();
 await list13.getByRole('button',{name:/Umbenannter Habitus-Funktionsbereich/}).waitFor();
 assert.notEqual(await list13.innerText(),priorText);
 const afterRoster=await inventory();
 assert.equal(afterRoster['binary_sensor.synthetic_01'].presence,'off');
 for(const [id,before] of Object.entries(beforeRoster)){
  assert.equal(afterRoster[id]?.fill,before.fill,'color stable after name/order/state update: '+id);
  assert.equal(afterRoster[id]?.d,before.d,'position stable after name/order/state update: '+id);
 }
 assert.equal(await map.locator('.brain-edge').count(),0);
 assert.equal(await list13.getByRole('button').count(),13);
 assert.ok(await list13.evaluate(el=>el.scrollWidth<=el.clientWidth));
 console.log('Stock Brain: 13 named distinct symbolic regions do not change color/position on rename or state update');

 }finally{await b?.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
