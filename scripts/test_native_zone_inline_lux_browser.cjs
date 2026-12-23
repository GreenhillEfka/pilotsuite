'use strict';
// Native custom element, isolated real WebKit; only synthetic read results.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const root=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
 const assets={'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
 try{
  for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:820}});
   await page.route('http://inline-lux.fixture/**',route=>{
    const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
    return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):
      route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
   });
   await page.route(url=>url.hostname!=='inline-lux.fixture',route=>route.abort());
   await page.goto('http://inline-lux.fixture/');
   await page.addScriptTag({path:path.join(root,'zone.js')});
   const host=page.locator('ps-zone-action');
   await host.evaluate(el=>{
    const anchor='binary_sensor.test_zone',lux='sensor.test_lux',temp='sensor.test_temperature',humid='sensor.test_humidity';
    const rows=[{entity:lux,name:'Lux Test',kind:'illuminance',unit:'lux',value:42},
      {entity:temp,name:'Temperatur Test',kind:'temperature',unit:'°C',value:20},
      {entity:humid,name:'Feuchte Test',kind:'humidity',unit:'%',value:55},
      {entity:'sensor.test_coverage',name:'Ausleuchtungsgrad Test',kind:'coverage',unit:'%',value:62}];
    const allRows=[...rows,{entity:'sensor.test_window_lux',name:'Helligkeit am Fenster',kind:'illuminance',unit:'lux',value:184},
      {entity:'sensor.test_desk_temperature',name:'Temperatur am Schreibtisch',kind:'temperature',unit:'°C',value:21.5}];
    const states=Object.fromEntries(allRows.map(row=>[row.entity,{entity_id:row.entity,state:String(row.value),attributes:{...(row.kind==='coverage'?{}:{device_class:row.kind}),unit_of_measurement:row.unit}}]));
    states[anchor]={entity_id:anchor,state:'on',attributes:{}};
    window.fixtureCalls=[];
    el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:false},states,
      callWS:async req=>{
       fixtureCalls.push(req);
       if(req.type.endsWith('/workspace')){
        if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'on'}]};
        if(req.include_history_sources)return {history_sources:allRows};
        return {zone:'Testzone',presence:'on',readings:rows,sensors:{items:allRows.map(row=>({...row,state:String(row.value)}))},members:[]};
       }
       if(req.type==='history/history_during_period'){
        const at=Date.parse(req.start_time)/1000+60;
        return Object.fromEntries(allRows.filter(row=>req.entity_ids.includes(row.entity)).map(row=>[row.entity,[{s:String(row.value-1),lu:at,a:{unit_of_measurement:row.unit}},{s:'unavailable',lu:at+2700,a:{unit_of_measurement:row.unit}},{s:String(row.value),lu:at+7200,a:{unit_of_measurement:row.unit}}]]));
       }
       throw Error('Fixture has no other operations');
      }};
    el.openView('zones',{anchor});
   });
   const chart=host.getByRole('button',{name:'Verlauf: Lux Test',exact:true});
   await chart.scrollIntoViewIfNeeded();await chart.locator('svg').waitFor();
   assert.equal(await host.locator('[data-ps-sensor-reading="sensor.test_lux"]').first().textContent(),'42 lux');
   assert.equal(await chart.locator('circle').count(),2);
   await host.getByRole('button',{name:'Verlauf: Ausleuchtungsgrad Test',exact:true}).locator('svg').waitFor();
   const calls=await page.evaluate(()=>fixtureCalls);
   const requestHistory=rows=>rows.filter(req=>req.type==='history/history_during_period');
   const summaryIds=['sensor.test_lux','sensor.test_temperature','sensor.test_humidity','sensor.test_coverage'];
   const detailIds=['sensor.test_window_lux','sensor.test_desk_temperature'];
   const assertHistory=(reads,expected)=>{
    for(const request of reads){
     assert(request.entity_ids.length>0);
     assert.equal(Date.parse(request.end_time)-Date.parse(request.start_time),21600000);
    }
    const ids=reads.flatMap(req=>req.entity_ids);
    assert.deepEqual([...ids].sort(),[...expected].sort(),'each exact entity is requested once and no unscoped entity is read');
    assert.deepEqual(reads.filter(req=>req.entity_ids.some(id=>summaryIds.includes(id))).map(req=>req.entity_ids),[summaryIds],
      'the four scope-confirmed summary metrics share one exact request');
   };
   const alreadyVisible=requestHistory(calls);
   const visibleDetails=detailIds.filter(id=>alreadyVisible.some(req=>req.entity_ids.includes(id)));
   assertHistory(alreadyVisible,[...summaryIds,...visibleDetails]);
   assert(calls.every(req=>!req.type.includes('command')&&!['call_service','pilotsuite_single_action/preview','pilotsuite_single_action/confirm'].includes(req.type)));
   assert(await chart.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
   const summaryGrid=host.locator('.ps-zone-summary .metric-grid');
   const summaryCards=await summaryGrid.locator(':scope > div').evaluateAll(cards=>cards.map(card=>{
     const b=card.getBoundingClientRect(),svg=card.querySelector('.ps-inline-history-plot svg'),plot=svg?.getBoundingClientRect();
     const reading=card.querySelector('[data-ps-sensor-reading]'),text=reading&&[...reading.childNodes].find(n=>n.nodeType===3);
     const range=text?card.ownerDocument.createRange():null;if(range)range.selectNodeContents(text);
     const lines=range?[...range.getClientRects()].filter(r=>r.width>0).length:0;
     return {kind:card.getAttribute("data-ps-metric-kind"),reading:reading?.textContent,x:b.x,y:b.y,w:b.width,right:b.right,plot:plot?.width??0,lines};
   }));
   assert.equal(summaryCards.length,4);assert(summaryCards.every(card=>card.w>=224-.5&&card.w<=305&&card.plot>=180&&card.x>=0&&card.right<=width));
   for(const [kind,value] of Object.entries({illuminance:'42 lux',temperature:'20 °C',humidity:'55 %',coverage:'62 %'})){
    const card=summaryCards.find(card=>card.kind===kind);assert(card,kind+' metric exists');
    assert.equal(card.reading,value);assert.equal(card.lines,1,kind+' number and unit stay together');
   }
   assert(width===1280?Math.abs(summaryCards[0].y-summaryCards[1].y)<2&&summaryCards[2].y>summaryCards[0].y&&Math.abs(summaryCards[2].y-summaryCards[3].y)<2:
    summaryCards.slice(1).every((card,i)=>card.y>summaryCards[i].y),'desktop reference graphs form readable pairs; narrow viewport stacks them');
   const dots=chart.locator('svg .brain-native-history-curve');
   assert.equal((await dots.getAttribute('d')).match(/M/g).length,2,'missing data must split the recorded curve');
   assert.equal(await chart.locator('svg text:not([data-ps-history-end-label])').count(),4,'axes contain value and time ticks');
   assert.equal(await chart.locator('svg text[data-ps-history-end-label]').count(),1,'one permanent endpoint label accompanies the four ticks');
   const badges=host.locator('.ps-zone-presence').filter({hasText:'Anwesend'});
   assert(await badges.count()>0);
   for(const badge of await badges.all()){
    const wrapping=await badge.evaluate(el=>{
     const text=[...el.childNodes].find(n=>n.nodeType===3);const range=new Range();
     range.selectNodeContents(text);return range.getClientRects().length;
    });
    assert.equal(wrapping,1,'Anwesend stays on one line');
   }
   const sensorPanel=host.locator('.ps-workspace-sensors');
   const summary=sensorPanel.locator('summary');
   if(!(await sensorPanel.evaluate(el=>el.open)))await summary.click();
   const gallery=sensorPanel.locator('dl'),tile=gallery.locator(':scope > div').first();
   await tile.scrollIntoViewIfNeeded();
   await tile.locator('.ps-sensor-compact-history svg').waitFor();
   const tileBox=await tile.boundingBox();
   assert(tileBox.width<=305&&tileBox.x+tileBox.width<=width,'gallery plot card is bounded at desktop and mobile');
   const nextBox=await gallery.locator(':scope > div').nth(1).boundingBox();
   assert(width===1280?Math.abs(nextBox.y-tileBox.y)<2:nextBox.y>tileBox.y,'cards form desktop columns and stack at 320px');
   if(process.env.PILOTSUITE_VISUAL_SCREENSHOTS){
    await sensorPanel.screenshot({path:path.join(process.env.PILOTSUITE_VISUAL_SCREENSHOTS,'sensor-cards-'+width+'.png')});
    await badges.first().screenshot({path:path.join(process.env.PILOTSUITE_VISUAL_SCREENSHOTS,'presence-'+width+'.png')});
   }
   // The extended second sensor may already be visible on a wide layout
   // or needs to be scrolled into view on a narrow one. Either way it is
   // a distinct eligible history target, not a second summary read.
   const last=gallery.locator(':scope > div').nth(1).locator('.ps-sensor-compact-history');
   await last.scrollIntoViewIfNeeded();await last.locator('svg').waitFor();
   const finalCalls=await page.evaluate(()=>fixtureCalls);
   const finalHistory=requestHistory(finalCalls);
   assertHistory(finalHistory,[...summaryIds,...detailIds]);
   const scopedReads=finalCalls.filter(req=>req.include_history_sources||req.type==='history/history_during_period');
   assert.deepEqual(scopedReads.map(req=>req.include_history_sources?'check':'history'),
    finalHistory.flatMap(()=>['check','history','check']),'each bounded batch is bracketed by its own scoped authority rechecks');
   assert(scopedReads.filter(req=>req.include_history_sources).every(req=>req.anchor==='binary_sensor.test_zone'));
   const passive=new Set(['history/history_during_period','pilotsuite_single_action/workspace',
    'pilotsuite_single_action/zone_activity','pilotsuite_single_action/zone_buttons','pilotsuite_single_action/end_status']);
   assert(finalCalls.every(req=>passive.has(req.type)&&!('kind' in req)&&!('proof' in req)),
    'the only operations are explicitly enumerated passive reads');
   // Existing metric renderer must not call a negative lux reference valid,
   // but the raw sensor detail retains the real value. Zero remains valid.
   assert.deepEqual(await host.evaluate(el=>{
    const ref={entity:'sensor.test_lux',kind:'illuminance',unit:'lux'};
    const metric=document.createElement('span'),raw=document.createElement('span');
    el.mountWorkspaceReading(metric,ref,{metric:true});
    el.mountWorkspaceReading(raw,ref);
    const set=value=>{
     const sample={[ref.entity]:{state:String(value),attributes:{device_class:'illuminance',unit_of_measurement:'lux'}}};
     metric.syncReading(sample);raw.syncReading(sample);return [metric.textContent,raw.textContent];
    };
    return [set(-0.5),set(0),set(21.5)];
   }),[['Nicht bestätigt','-0,5 lux'],['0 lux','0 lux'],['21,5 lux','21,5 lux']]);
   assert.deepEqual(await page.evaluate(()=>fixtureCalls),finalCalls,'local validation sends no additional calls');
   console.log(width+': scoped history batches: '+JSON.stringify(finalHistory.map(req=>req.entity_ids)));
   console.log(width+': native zone exact lux chart (lux unit), one six-hour four-metric read, no write');await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
