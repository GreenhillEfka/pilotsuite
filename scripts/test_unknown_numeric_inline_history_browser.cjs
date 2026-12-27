'use strict';
// Actual shared native/App renderers; synthetic exact roster, history and state events.
const assert=require('node:assert/strict'),path=require('node:path');
const scroll=process.argv.includes('--label-scroll');
const progressive=scroll||process.env.PILOTSUITE_TEST_PROGRESSIVE_SENSOR_HISTORY==='1';
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const native=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
 const app=path.resolve(__dirname,'../pilotsuite/pilotsuite/web/app-panel');
 try{for(const isApp of [false,true])for(const room of scroll?[false]:[false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}}),origin='http://unknown-history.fixture';
  await page.route(origin+'/**',route=>{
   const leaf=new URL(route.request().url()).pathname.split('/').pop();
   if(leaf==='brain-v7.js'||leaf==='brain-scene-v5.js')return route.fulfill({contentType:'text/javascript',path:path.join(isApp?app:native,isApp?leaf:leaf==='brain-v7.js'?'native_brain.js':'shared_brain_scene.js')});
   return route.fulfill({contentType:'text/html',...(scroll?{headers:{'Content-Security-Policy':"style-src 'self'"}}:{}),body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.origin!==origin,route=>route.abort());
  await page.goto(origin+'/');await page.addScriptTag({path:path.join(isApp?app:native,isApp?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,{isApp,room,progressive,scroll})=>{
   if(isApp)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.demo',power='sensor.unknown_power',co2='sensor.unavailable_co2',bad='sensor.invalid_unit',none='sensor.no_unit',other='sensor.other_room';
   const rows=[{entity:power,name:'Leistung temporär unbekannt',unit:'W',state:'unknown'},{entity:co2,name:'CO2 nicht verfügbar',unit:'ppm',state:'unavailable'},
    {entity:bad,name:'Ungültige Einheit',unit:'<x>',state:'unknown'},{entity:none,name:'Keine Einheit',unit:null,state:'unavailable'},
    {entity:other,name:'Andere Zone',unit:'W',state:'unknown'}];
   const extra=progressive?Array.from({length:10},(_,i)=>'sensor.aux_'+i):[];
   rows.push(...extra.map((entity,i)=>({entity,name:'Weiterer Messwert '+(i+1),unit:'W',state:'15'})));
   if(scroll)for(const row of rows)row.name='Messwert: '+row.name;
   const states=Object.fromEntries(rows.map(row=>[row.entity,{entity_id:row.entity,state:row.state,attributes:{unit_of_measurement:row.unit}}]));
   window.ops=[];window.hold=false;window.release=null;window.scopeLost=false;
   // The current Native health aggregate requires the same own area-map
   // and registry witness that stock Home Assistant provides before the
   // selected roster read. App reader absence is still deliberate.
   const nativeRegistry=Object.fromEntries([[anchor,{entity_id:anchor,area_id:'fixture_area',labels:['habitus_zone','old']}],
     ...rows.map(row=>[row.entity,{entity_id:row.entity,labels:['old']}])]);
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},states,
     ...(isApp?{entities:{[anchor]:{labels:['habitus_zone','old']}},panelContract:{legacy:false,mode:'native'}}:
       {entities:nativeRegistry,areas:{fixture_area:{area_id:'fixture_area',labels:['old']}}}),callWS:async req=>{
      ops.push(req);
      if(req.type.endsWith('/workspace')){
       if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
       const subrooms=[{path:'room-one',name:'Teilraum Eins',entities:[power,co2,bad,none,...extra]}];
       if(req.include_history_sources)return {history_sources:rows.filter(row=>row.entity!==other && !(window.scopeLost&&row.entity===power)),subrooms};
       return {zone:'Testzone',presence:'off',sensors:{items:rows,truncated:false},members:[],subrooms};
      }
      if(req.type==='history/history_during_period'){
       assertFixture(req.entity_ids.length<=8&&req.entity_ids.every(id=>[power,co2,...extra].includes(id)));
       const at=Date.parse(req.start_time)/1000+60,response={};for(const id of req.entity_ids){const unit=rows.find(row=>row.entity===id).unit;
        response[id]=[{s:'10',lu:at,a:{unit_of_measurement:unit}},{s:'unknown',lu:at+10,a:{unit_of_measurement:unit}},{s:'99',lu:at+20,a:{unit_of_measurement:unit,restored:true}},{s:'20',lu:at+30,a:{unit_of_measurement:unit}}];}
       if(window.hold)return new Promise(resolve=>window.release=()=>resolve(response));return response;
      }
      throw Error('unexpected operation');
     }};
   function assertFixture(ok){if(!ok)throw Error('wrong history ID');}
   window.recover=()=>{el.hass={...el.ha,states:{...el.ha.states,[power]:{...el.ha.states[power],state:'15'}}};};
   window.reopen=()=>el.openView('zones',{anchor,...(room?{room:'room-one'}:{})});window.reopen();
  },{isApp,room,progressive,scroll});
  const list=host.locator('.ps-workspace-sensors');const graph=id=>list.locator(`[data-ps-sensor-compact="${id}"]`);
  const power='sensor.unknown_power',co2='sensor.unavailable_co2';
  await list.waitFor();
  // Ordinary workspace mount uses the existing complete visible-zone roster,
  // not just the separately admitted history sources or a subroom subset.
  // The App reader deliberately has no authorized membership witness.
  const health=host.locator('[data-ps-zone-sensor-health]');
  const extraCount=progressive?10:0;
  if(room)assert.equal(await health.count(),0,'whole-zone sensor status must not appear in a subroom');
  else if(isApp)assert.equal(await health.count(),0,'App reader without a membership witness must not mount the aggregate');
  else await health.getByText(extraCount+' gemeldet · 2 nicht verfügbar · 3 unbekannt ('+(5+extraCount)+' zugeordnete Sensoren).',{exact:true}).waitFor();
  for(const id of [power,co2]){await graph(id).scrollIntoViewIfNeeded();await graph(id).locator('svg').waitFor();assert.equal(await graph(id).locator('circle').count(),2);assert.equal((await graph(id).locator('path').getAttribute('d')).match(/M/g).length,2);}
  const current=id=>list.locator(`[data-ps-sensor-reading="${id}"]`);
  assert.equal(await current(power).textContent(),'Unbekannt (HA)');assert.equal(await current(co2).textContent(),'Nicht verfügbar');
  for(const id of ['sensor.invalid_unit','sensor.no_unit'])assert.equal(await graph(id).count(),0);
  if(room)assert.equal(await graph('sensor.other_room').count(),0);
  const calls=()=>page.evaluate(()=>ops.filter(op=>op.type==='history/history_during_period'));
  const exact=[power,co2,...(progressive?Array.from({length:10},(_,i)=>'sensor.aux_'+i):[])];
  if(progressive)for(const id of exact.slice(2)){await graph(id).scrollIntoViewIfNeeded();await graph(id).locator('svg').waitFor();}
  const seen=await calls();assert.deepEqual(seen.flatMap(req=>req.entity_ids).sort(),exact.sort());
  assert(seen.every(req=>req.entity_ids.length<=8));
  if(progressive)assert(seen.length>=2,'progressive reads remain bounded');
  if(scroll){
   // Exercise the new auto-open Mini renderer, not an earlier empty slot.
   await page.waitForFunction(()=>{const mini=document.querySelector('ps-zone-action').shadowRoot.querySelector('[data-ps-mini-brain]');return mini?.open&&mini.lastElementChild?.childNodes.length>0;});
   const measured=await host.evaluate(async(el)=>{
    const node=el.shadowRoot.querySelector('[data-ps-sensor-reading="sensor.aux_9"]');const input=el.shadowRoot.querySelector('.ps-sensor-search input');
    const frame=()=>new Promise(r=>requestAnimationFrame(r));node.scrollIntoView({block:'center'});await frame();
    const pos=()=>({y:scrollY,target:node.getBoundingClientRect().top});const before=pos();const n=ops.length;
    for(let i=0;i<20;i++)el.hass={...el.ha,states:{...el.ha.states,['sensor.unrelated']:{state:String(i)}}};
    const id='sensor.aux_9';el.hass={...el.ha,states:{...el.ha.states,[id]:{...el.ha.states[id],state:'71'}}};await frame();
    const after=pos(),value=node.textContent,reads=ops.length-n;
    // Real local search edit retains all visible cards but prevents a silent
    // registry-driven redraw over the user's draft or focus.
    input.value='Messwert';input.dispatchEvent(new Event('input',{bubbles:true}));input.focus({preventScroll:true});
    await frame();const labelBefore=pos(),seq=el.seq,anchor=el.anchor,start=ops.length;
    const mini=el.shadowRoot.querySelector('[data-ps-mini-brain]'),miniBody=mini.lastElementChild;
    const miniBefore=mini.getBoundingClientRect().height,miniWasOffscreen=mini.open&&mini.getBoundingClientRect().bottom<=0&&miniBody.childNodes.length>0;
    const charts=[...el.shadowRoot.querySelectorAll('[data-ps-sensor-compact]')].filter(chart=>chart.querySelector('svg'));
    const heights=charts.map(chart=>chart.getBoundingClientRect().height);
    const cards=charts.map(chart=>chart.closest('[data-compact-history]')),dimensions=cards.map(card=>[card.getBoundingClientRect().height,card.getBoundingClientRect().width]);
    el.hass={...el.ha,entities:{[anchor]:{labels:['habitus_zone','new']}}};
    await new Promise(r=>setTimeout(r,350));await frame();
    return {before,after,value,reads,labelBefore,labelAfter:pos(),labelReads:ops.length-start,sameSeq:el.seq===seq,
      focus:el.shadowRoot.activeElement===input,draft:input.value,old:node.isConnected,
      miniWasOffscreen,miniNeutral:miniBody.childNodes.length===0&&!!mini.style.minBlockSize&&Math.abs(mini.getBoundingClientRect().height-miniBefore)<=1,
      charts:charts.length,cleared:charts.every(chart=>chart.childNodes.length===1&&chart.textContent==='Verlauf nicht bestätigt'&&!chart.querySelector('svg,[data-ps-history-end-point]')),
      dimensions,afterDimensions:cards.map(card=>[card.getBoundingClientRect().height,card.getBoundingClientRect().width]),geometry:charts.every((chart,i)=>Math.abs(chart.getBoundingClientRect().height-heights[i])<=1)};
   });
   console.log(`label-scroll ${isApp?'App':'Native'} ${width}: ${measured.labelBefore.y} -> ${measured.labelAfter.y}, ${measured.charts} cleared charts, no new reads`);
   if(isApp)assert.equal(await health.count(),0,'App reader still has no authorized aggregate after registry mutation');
   else{
    await health.getByText('Sensorstatus nicht mehr aktuell.',{exact:true}).waitFor();
    assert.equal((await health.locator('span').allTextContents()).join(''),'','old sensor counts and hint are withdrawn');
   }
   assert.deepEqual(measured.afterDimensions,measured.dimensions);
   assert(measured.before.y>0);assert.deepEqual(measured.after,measured.before);assert.equal(measured.value,'71 W');assert.equal(measured.reads,0);
   assert(Math.abs(measured.labelAfter.y-measured.labelBefore.y)<=1);assert(Math.abs(measured.labelAfter.target-measured.labelBefore.target)<=1);
   assert.equal(measured.labelReads,0);assert(measured.sameSeq&&measured.focus&&measured.old&&measured.cleared&&measured.geometry);assert.equal(measured.draft,'Messwert');assert(measured.charts>=2);
   assert(measured.miniWasOffscreen&&measured.miniNeutral,'offscreen Mini-Brain retained only geometry, not stale nodes');
   // A deliberate close clears the neutral Mini reserve without a read.
   const mini=host.locator('[data-ps-mini-brain]');const beforeClose=await page.evaluate(()=>ops.length);
   await mini.evaluate(el=>{el.open=false;});
   await page.waitForFunction(()=>!document.querySelector('ps-zone-action').shadowRoot.querySelector('[data-ps-mini-brain]').style.minBlockSize);
   assert.equal(await page.evaluate(()=>ops.length),beforeClose);
   // A deliberate normal reopen has new charts, not a retained reserve or
   // stale endpoint. The existing scoped history scheduler reads afresh.
   await page.evaluate(()=>window.reopen());await graph(power).scrollIntoViewIfNeeded();await graph(power).locator('svg').waitFor();
   assert.equal(await host.evaluate(el=>[...el.shadowRoot.querySelectorAll('[data-ps-sensor-compact]')].some(chart=>chart.style.minBlockSize||chart.closest('[data-compact-history]')?.style.minBlockSize)),false);
   assert.equal(await graph(power).locator('circle').count(),2);
   if(isApp)assert.equal(await health.count(),0,'App reader deliberate reopen must not grant an aggregate');
   assert.equal((await page.evaluate(()=>ops)).filter(req=>['call_service','pilotsuite_single_action/preview','pilotsuite_single_action/confirm'].includes(req.type)).length,0);
   await page.close();continue;
  }
  const chartLink=list.getByRole('button',{name:'Verlauf: Leistung temporär unbekannt',exact:true});
  assert.equal(await chartLink.locator('svg').count(),1,'the automatic chart itself is the history entry');
  await chartLink.focus();
  assert(await chartLink.evaluate(el=>el.getRootNode().activeElement===el&&el.getBoundingClientRect().height>=44&&el.getBoundingClientRect().right<=innerWidth),'history entry is reachable and fits the viewport');
  await page.evaluate(()=>window.recover());await current(power).getByText('15 W',{exact:true}).waitFor();assert.equal((await calls()).length,seen.length);
  if(room||isApp)assert.equal(await health.count(),0);
  else await health.getByText((1+extraCount)+' gemeldet · 2 nicht verfügbar · 2 unbekannt ('+(5+extraCount)+' zugeordnete Sensoren).',{exact:true}).waitFor();
  assert.equal(await graph(power).locator('circle').count(),2,'recovery does not fabricate a new sample or query');
  await page.evaluate(()=>{window.hold=true;window.reopen();});await graph(power).scrollIntoViewIfNeeded();await page.waitForFunction(()=>!!window.release);
  await page.evaluate(()=>{window.scopeLost=true;window.hold=false;window.release();window.release=null;});
  await graph(power).getByText('Verlauf nicht bestätigt',{exact:true}).waitFor();assert.equal(await graph(power).locator('svg').count(),0);
  assert.equal(await graph(power).locator('circle').count(),0);
  if(isApp)assert.equal(await health.count(),0,'App reader held history must not grant an aggregate');
  assert.equal((await page.evaluate(()=>ops)).filter(req=>['call_service','pilotsuite_single_action/preview','pilotsuite_single_action/confirm'].includes(req.type)).length,0);
  console.log(`${isApp?'App':'Native'} ${room?'subroom':'zone'} ${width}: unknown/unavailable numeric prior history, exact scoped lease, recovery no extra read, stale scope denies`);await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
