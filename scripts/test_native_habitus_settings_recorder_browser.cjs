'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320])for(const app of [false,true]){
   const page=await browser.newPage({viewport:{width,height:820}});page.setDefaultTimeout(7500);
   const source=name=>app?path.resolve(__dirname,'../pilotsuite/pilotsuite/web/app-panel',name==='zone.js'?'zone-v27.js':'zone-activity-v2.js'):
    path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
   const outside=[];
   await page.route('http://settings-fixture.test/**',r=>new URL(r.request().url()).pathname==='/zone-activity-v2.js'?
    r.fulfill({contentType:'application/javascript',path:source('zone_activity_panel.js')}):
    r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
   await page.route(url=>url.hostname!=='settings-fixture.test',r=>{outside.push(r.request().url());return r.abort();});
   await page.goto('http://settings-fixture.test/');await page.addScriptTag({path:source('zone.js')});
   await page.locator('ps-zone-action').evaluate((host,app)=>{
    const connection=Object.assign(new EventTarget(),{connected:true});
    host.ha={user:{id:'fixture',is_admin:true},config:{time_zone:'Europe/Berlin'},connection,states:{},panels:{},
      ...(app?{panelContract:{legacy:false,mode:'native'}}:{})};
    host.workspace=true;host.offline=false;
    window.anchor='binary_sensor.demo';window.other='binary_sensor.second';window.host=host;window.calls=[];window.reads=[];
    host.call=(operation,args)=>{
     calls.push({operation,args});
     if(operation==='workspace')return Promise.resolve(args.anchor?{zone:args.anchor===anchor?'Testzone':'Andere Zone',presence:'on',members:[],dashboard_parameters:[],...(args.anchor===anchor?{habitus_observation_hours:[2,6]}:{})}:{zones:[]});
     if(operation==='zone_activity')return new Promise((resolve,reject)=>reads.push({operation,args,resolve,reject}));
     throw Error(operation);
    };
    window.make=(zone=anchor)=>({zone,timeline:[{at:'2026-01-01T10:00:00Z',label:'Nicht anzeigen',kind:'Zustand'}],actions:[{id:'secret-fixture-action',reversible:true}],
      habitus_observed:{schema:'pilotsuite/habitus-observed-recorder/1',source:'ha_recorder',start:'2026-01-01T08:00:00Z',end:'2026-01-01T10:00:00Z',light_entities:3,series_with_known_gaps:1,presence_starts:2,light_ons:4,starts_with_near_light_on:1,near_light_ons:2,coverage_confirmed:false,origin:'unknown'}});
    void host.showNativeSettings(anchor);
   },app);
   const panel=page.getByRole('region',{name:'Habitus-Engine',exact:true}),button=panel.getByRole('button',{name:'Historische Beobachtung lesen'});
   await panel.waitFor();assert.equal(await page.evaluate(()=>reads.length),0);
   await button.focus();await button.press('Enter');await button.evaluate(e=>e.click());
   await page.waitForFunction(()=>reads.length===1);
   await page.evaluate(()=>reads[0].resolve(make()));
   await panel.getByText('2 beobachtete Anwesenheitsbeginne · 4 beobachtete Licht-Einschaltungen.',{exact:true}).waitFor();
   await panel.getByText('Vollständigkeit und Ursprung nicht bestätigt.',{exact:false}).waitFor();
   await panel.getByText('Musterhäufigkeit: nicht bewertbar. Historische Recorder-Daten allein belegen keine vollständige Lernbeobachtung.',{exact:true}).waitFor();
   assert.equal(await panel.getByText('Nicht anzeigen',{exact:true}).count(),0);
   assert.equal(await panel.getByRole('button',{name:/Rückgängig|Schalten|Speichern/}).count(),0);
   const period=panel.getByLabel('Zeitraum');assert.equal(await period.inputValue(),'2');
   await period.selectOption('6');assert.equal(await page.evaluate(()=>reads.length),1);
   assert.equal(await panel.getByText('2 beobachtete Anwesenheitsbeginne',{exact:false}).count(),0);
   await button.press('Enter');await page.waitForFunction(()=>reads.length===2);assert(await period.isDisabled());
   await page.evaluate(()=>{const report=make(),summary=report.habitus_observed;summary.start='2026-01-01T04:00:00Z';report.observation_hours=6;
    summary.starts_with_near_light_on=2;
    summary.light_patterns={schema:'pilotsuite/habitus-arrival-light-patterns/1',arrival_series_known_gap:false,lights:[
      {entity:'light.repeat',light_ons:2,near_light_ons:2,arrival_starts_with_near_light_on:2,light_series_known_gap:false},
      {entity:'light.other',light_ons:2,near_light_ons:0,arrival_starts_with_near_light_on:0,light_series_known_gap:false},
      {entity:'light.gap',light_ons:0,near_light_ons:0,arrival_starts_with_near_light_on:0,light_series_known_gap:true}
    ]};reads[1].resolve(report);});
   await panel.getByText('2 beobachtete Anwesenheitsbeginne · 4 beobachtete Licht-Einschaltungen.',{exact:true}).waitFor();
   await panel.getByRole('heading',{name:'Beobachtete Lichtmuster je Entität'}).waitFor();
   await panel.getByText('Wiederholt beobachtete zeitliche Nähe. Keine Lücke erkannt; Vollständigkeit nicht belegt.',{exact:true}).waitFor();
   await panel.getByText('Keine Wiederholung nachgewiesen. Bekannte Lücken in Anwesenheits- oder Lichtreihe.',{exact:true}).waitFor();
   await period.selectOption('2');assert.equal(await page.evaluate(()=>reads.length),2);
   await button.press('Enter');await page.waitForFunction(()=>reads.length===3);
   await page.evaluate(()=>reads[2].resolve(make(other)));
   await panel.getByText('Keine auswertbare Recorder-Beobachtung für diese Zone verfügbar.',{exact:true}).waitFor();
   assert.equal(await panel.getByText('2 beobachtete Anwesenheitsbeginne',{exact:false}).count(),0);
   await button.press('Enter');await page.waitForFunction(()=>reads.length===4);
   await page.evaluate(()=>host.showNativeSettings(other));await panel.waitFor();
   await page.evaluate(()=>reads[3].resolve(make(anchor)));
   assert.equal(await panel.getByText('2 beobachtete Anwesenheitsbeginne',{exact:false}).count(),0);
   await panel.getByRole('button',{name:'Historische Beobachtung lesen'}).press('Enter');await page.waitForFunction(()=>reads.length===5);
   await page.evaluate(()=>reads[4].reject(Error('unavailable')));
   await panel.getByText('Keine auswertbare Recorder-Beobachtung für diese Zone verfügbar.',{exact:true}).waitFor();
   assert.deepEqual(await page.evaluate(()=>calls.filter(r=>r.operation==='zone_activity').map(r=>r.args)),
    [{anchor:'binary_sensor.demo'},{anchor:'binary_sensor.demo',observation_hours:6},{anchor:'binary_sensor.demo'},{anchor:'binary_sensor.demo'},{anchor:'binary_sensor.second'}]);
   assert(await page.evaluate(()=>calls.every(r=>['workspace','zone_activity'].includes(r.operation))));
   assert.ok(await panel.evaluate(e=>e.getBoundingClientRect().right<=innerWidth));assert.deepEqual(outside,[]);
   if(app){
    await page.evaluate(()=>{host.ha.panelContract={legacy:true};host.showNativeSettings(anchor);});
    await panel.getByText('Recorder-Auswertung ist mit dieser Anbindung nicht verfügbar.',{exact:true}).waitFor();
    assert(await panel.getByRole('button',{name:'Historische Beobachtung lesen'}).isDisabled());
    assert.equal(await page.evaluate(()=>reads.length),5);
   }

   await page.close();console.log(`${width} ${app?'App module':'native'}: explicit Settings 2h/6h read, no timeline/action, stale/failed discarded, no extra calls`);
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
