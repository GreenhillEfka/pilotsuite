'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const check=async (width,app)=>{
    const page=await browser.newPage({viewport:{width,height:900}});
    await page.setContent('<main></main>');
    // Force module execution with a generated standalone script; avoid file-URL import restrictions.
    const source=require('fs').readFileSync(path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/brain-motion-routes-v1.js':'../custom_components/pilotsuite_single_action/brain_motion_routes_view.js'),'utf8');
    await page.evaluate(source.replaceAll('export function','function')+`
      const zones=[{key:'a',label:'Arbeitszimmer'},{key:'b',label:'Flur'},{key:'c',label:'Bad'}];
      const report={schema:'pilotsuite-motion-routes/1',assigned_inputs:4,recorded_inputs:3,zone_coverage:[
        {anchor:'a',assigned:1,recorded:1,usable:1},{anchor:'b',assigned:1,recorded:1,usable:1},{anchor:'c',assigned:2,recorded:1,usable:1}
      ],zones:[
        {a:'a',b:'b',confirmed:true,a_to_b:3,b_to_a:0},
        {a:'a',b:'c',confirmed:false,a_to_b:1,b_to_a:2},
        {a:'a',b:'foreign',confirmed:true,a_to_b:10,b_to_a:20}
      ],places:[{a:{zone:'a',room:'Oben'},b:{zone:'b',room:'Treppe'},confirmed:true,a_to_b:3,b_to_a:0}]};
      window.projectHandover=manualHandoverSceneDraft;
      window.openedZones=[];window.reviewAuthorized=true;
      window.view=mountBrainMotionRoutes(document.querySelector('main'),{zones,zone:'a',report,
        onOpenZone:key=>window.openedZones.push(key),isReviewCurrent:()=>window.reviewAuthorized});

    `);
    const pure=await page.evaluate(()=>{
      const from='binary_sensor.demo_a',to='binary_sensor.demo_b',scene={entity:'scene.demo',revision:'a'.repeat(64),targets:1};
      const comparison={entity:scene.entity,revision:scene.revision,rows:[{entity:'light.demo',status:'changed',current:{state:'off'},target:{state:'on'}}]};
      const input={from,to,scene,comparison,rules:[]};
      return [projectHandover(input),projectHandover({...input,rules:[{entity:'automation.demo',targets:['light.demo']}]}),
        projectHandover({...input,scene:{...scene,from_dashboard:true}}),projectHandover({...input,scene:{...scene,dry_only:true}}),
        projectHandover({...input,comparison:{...comparison,revision:'b'.repeat(64)}}),projectHandover({...input,from:to}),
        projectHandover({...input,comparison:{...comparison,rows:[{...comparison.rows[0],status:'unknown',current:{state:'unknown'}}]}})];
    });
    assert.equal(pure[0].status,'manual_preview');assert.equal(pure[0].apply_supported,false);assert.equal(pure[0].required_manual_guard,'not_selected');
    assert.deepEqual(pure[1],{status:'review_existing',ruleIds:['automation.demo'],more:false});
    assert.deepEqual(pure.slice(2),[null,null,null,null,null]);
    const frequency=page.getByText('Balken und Prozentwerte zeigen den Anteil an allen beobachteten Abfolgen je Richtung für die gewählte Zone im Berichtszeitraum. Sie zeigen keine Live-Aktivität.',{exact:true});
    await frequency.waitFor();
    const coverage=page.locator('[data-ps-motion-coverage]');
    assert.match(await coverage.textContent(),/Aufzeichnungen für 3 von 4.*1 ohne Aufzeichnungsreihe.*keine lückenlose Abdeckung/);
    const coverageBox=await coverage.boundingBox();assert(coverageBox.width<=width&&coverageBox.x>=0&&coverageBox.x+coverageBox.width<=width);
    const bounds=await frequency.boundingBox();
    assert.ok(bounds.height>0&&bounds.x>=0&&bounds.x+bounds.width<=width,'frequency explanation stays within the viewport');
    assert.equal(await page.getByText('Hinaus → Flur: 3 (75 %)').count(),1);
    const graphics=page.locator('svg[data-ps-directional-route]');
    assert.equal(await graphics.count(),2);
    const lines=await graphics.evaluateAll(nodes=>nodes.map(node=>Array.from(node.querySelectorAll('line'),line=>[line.getAttribute('stroke-width'),line.getAttribute('stroke'),line.getAttribute('stroke-dasharray')])));
    assert.deepEqual(lines,[[['2.75','#087c8e','5 4'],['8','#b45309','5 4']],[['6.25','#087c8e',null],['1','#88939d','5 4']]]);
    if(process.env.PS_SCREENSHOT_DIR)await page.screenshot({path:process.env.PS_SCREENSHOT_DIR+'/historical-directions-'+(app?'app':'native')+'-'+width+'.png'});
    assert.equal(await page.getByText('Beobachtete Folge · räumlich nicht bestätigt').count(),1);
    assert.equal(await page.getByText('foreign').count(),0);
    const review=page.getByRole('button',{name:'Übergabe Arbeitszimmer nach Flur prüfen'});
    assert.equal(await review.count(),1);
    assert.equal(await page.getByRole('button',{name:'Übergabe Arbeitszimmer nach Bad prüfen'}).count(),1);
    assert.equal(await page.locator('[data-ps-handover-review]').count(),0);
    await review.click();
    const plan=page.locator('[data-ps-handover-review]');
    assert.match(await plan.textContent(),/3 historische Sensorfolgen.*Kein Nachweis von Abgang, Ankunft oder Personenweg/);
    assert.match(await plan.textContent(),/Quelle bei weiterer oder unbekannter Belegung erhalten.*Geteilte Medien nicht übernehmen/);
    assert.match(await plan.textContent(),/Eine gleichwertige Regel nicht duplizieren/);
    assert.deepEqual(await page.evaluate(()=>window.openedZones),[],'opening manual plan performs no editor navigation');
    await plan.getByRole('button',{name:'Quellzone · Automationen und Szenen prüfen'}).click();
    await plan.getByRole('button',{name:'Zielzone · Automationen und Szenen prüfen'}).click();
    assert.deepEqual(await page.evaluate(()=>window.openedZones),['a','b'],'only deliberate exact original editor callbacks');
    await plan.getByRole('button',{name:'Prüfplan schließen'}).click();
    assert.equal(await plan.count(),0);
    assert.equal(await review.evaluate(node=>document.activeElement===node),true);
    await review.click();
    await page.evaluate(()=>{window.reviewAuthorized=false;window.view.invalidateReview();});
    assert.equal(await plan.count(),0);assert.equal(await review.count(),0);
    await page.evaluate(()=>{window.reviewAuthorized=true;window.openedZones=[];});
    await page.getByText('Teilräume',{exact:true}).click();
    assert.equal(await page.getByText('Arbeitszimmer / Oben ↔ Flur / Treppe',{exact:true}).isVisible(),true);
    await page.getByRole('button',{name:'Bewegungswege für Flur anzeigen'}).click();
    assert.equal(await page.getByRole('combobox',{name:'Habituszone'}).inputValue(),'b');
    assert.equal(await page.getByText('Hinein ← Arbeitszimmer: 3 (100 %)',{exact:true}).count(),1);
    assert.match(await page.getByRole('status').textContent(),/kein Beweis für eine Sackgasse/);
    await page.getByRole('combobox',{name:'Habituszone'}).selectOption('c');
    assert.equal(await page.getByText('Hinaus → Arbeitszimmer: 2 (100 %)').count(),1);
    assert.deepEqual(await page.evaluate(()=>window.openedZones),[]);
    await page.getByRole('button',{name:'Automationen der Zone Bad öffnen'}).click();
    assert.deepEqual(await page.evaluate(()=>window.openedZones),['c']);
    await page.evaluate(()=>window.view.update({
      schema:'pilotsuite-motion-routes/1',zones:[],places:[
        {a:{zone:'c',room:'Dusche'},b:{zone:'c',room:'WC'},confirmed:true,a_to_b:0,b_to_a:0},
        {a:{zone:'foreign',room:'Verdeckt'},b:{zone:'c',room:'WC'},confirmed:true,a_to_b:90,b_to_a:0}
      ]
    }));
    assert.equal(await page.getByText('Bad / Dusche ↔ Bad / WC',{exact:true}).isVisible(),true);
    assert.equal(await page.getByText('Bad / Dusche → Bad / WC: Aufzeichnung nicht bestätigt',{exact:true}).isVisible(),true);
    assert.equal(await page.getByText('Verdeckt',{exact:false}).count(),0);
    assert.match(await page.getByRole('status').textContent(),/Wege innerhalb der Zone/);
    await page.evaluate(()=>window.rooms={
      schema:'pilotsuite-motion-routes/1',zones:[],places:[
        {a:{zone:'c',room:'Dusche'},b:{zone:'c',room:'WC'},confirmed:true,a_to_b:0,b_to_a:0},
        {a:{zone:'c',room:'Badregal'},b:{zone:'c',room:'WC'},confirmed:false,a_to_b:1,b_to_a:0}
      ]
    });
    await page.evaluate(()=>window.view.update(window.rooms));
    const room=page.getByRole('combobox',{name:'Teilraum'});
    await room.selectOption('Dusche');
    assert.equal(await page.getByText('1 räumlich bestätigt · 0 nur beobachtet',{exact:true}).isVisible(),true);
    assert.equal(await page.getByText('Bad / Badregal ↔ Bad / WC',{exact:true}).count(),0);
    await page.evaluate(()=>window.view.update({...window.rooms,places:window.rooms.places.slice(1)}));
    assert.equal(await room.inputValue(),'');
    assert.equal(await page.getByText('0 räumlich bestätigt · 1 nur beobachtet',{exact:true}).isVisible(),true);
    assert.equal(await page.getByText('Kein Vorschlag: vollständige zeitliche Abdeckung ist nicht nachgewiesen.').count(),1);
    await page.evaluate(()=>window.view.update({schema:'pilotsuite-motion-routes/1',zones:[],places:[],
      proposal_review:{schema:'pilotsuite-motion-proposals/1',status:'reconciled_observation',observed_minutes:5,max_gap_seconds:45,
      proposals:[{from:'c',to:'b',observed_follows:3,counterexamples:2,censored:1,distinct_minute_bins:2,next_analysis:'review_existing_zone_rules'},
        {from:'b',to:'c',observed_follows:4,counterexamples:1,censored:0,distinct_minute_bins:3,next_analysis:'review_existing_zone_rules'}]}}));
    assert.equal(await page.getByText(/3 passende Folgen · 2 Gegenbeispiele/).count(),1);
    await page.getByRole('button',{name:'Vorhandene Regeln und Nachlauf-Helfer in Flur prüfen'}).click();
    assert.deepEqual(await page.evaluate(()=>window.openedZones),['c','b']);
    await page.evaluate(()=>window.view.update({schema:'pilotsuite-motion-routes/1',zones:[{a:'c',b:'a',confirmed:true,a_to_b:3,b_to_a:0},{a:'a',b:'c',confirmed:false,a_to_b:9,b_to_a:1}]}));
    assert.equal(await page.getByText('Mehrdeutige Verbindungen sind aus dieser Ansicht ausgeschlossen.',{exact:true}).count(),1);
    assert.equal(await page.locator('svg[data-ps-directional-route]').count(),0);
    assert.equal(await page.getByRole('button',{name:/Übergabe .* prüfen/}).count(),0,'ambiguous pair cannot offer a review');
    await page.evaluate(()=>window.view.update({schema:'pilotsuite-motion-routes/1',assigned_inputs:2,recorded_inputs:0,
      zones:[{a:'c',b:'a',confirmed:true,a_to_b:0,b_to_a:0},{a:'c',b:'b',confirmed:false,a_to_b:3,b_to_a:1}],places:[]}));
    assert.match(await coverage.textContent(),/Aufzeichnungen für 0 von 2.*Keine Aussage über Bewegungen/);
    assert.equal(await page.getByText('Hinaus → Arbeitszimmer: Aufzeichnung nicht bestätigt',{exact:true}).count(),1);
    assert.equal(await page.locator('meter').count(),0);
    await page.evaluate(()=>window.partial={
      schema:'pilotsuite-motion-routes/1',assigned_inputs:3,recorded_inputs:2,
      zone_coverage:[{anchor:'a',assigned:1,recorded:0,usable:0},{anchor:'b',assigned:1,recorded:1,usable:1},{anchor:'c',assigned:1,recorded:1,usable:1}],
      zones:[{a:'a',b:'b',confirmed:true,a_to_b:0,b_to_a:0},{a:'b',b:'c',confirmed:true,a_to_b:0,b_to_a:0}]
    });
    await page.evaluate(()=>window.view.update(window.partial));
    await page.getByRole('combobox',{name:'Habituszone'}).selectOption('a');
    assert.equal(await page.getByText('Hinaus → Flur: Aufzeichnung nicht bestätigt',{exact:true}).count(),1);
    await page.getByRole('combobox',{name:'Habituszone'}).selectOption('b');
    assert.equal(await page.getByText('Hinaus → Bad: 0 beobachtet aus vorhandenen Reihen',{exact:true}).count(),1);
    assert.equal(await page.getByText('Hinein ← Bad: 0 beobachtet aus vorhandenen Reihen',{exact:true}).count(),1);
    assert.equal(await page.getByText('Hinaus → Arbeitszimmer: Aufzeichnung nicht bestätigt',{exact:true}).count(),1);
    await page.evaluate(()=>window.view.update({...partial,zones:[partial.zones[0],{...partial.zones[1],a_to_b:2,b_to_a:1}]}));
    assert.equal(await page.getByText('Hinaus → Bad: 2',{exact:true}).count(),1);
    assert.equal(await page.getByText('Hinein ← Bad: 1',{exact:true}).count(),1);
    assert.equal(await page.locator('meter').count(),0,'partial view suppresses shares and comparative width');
    assert(await page.locator('svg[data-ps-directional-route] line').evaluateAll(nodes=>nodes.every(el=>el.getAttribute('stroke-width')==='1')));
    for(const mode of ['legacy','malformed','restored']){
      await page.evaluate(mode=>{
        const zone_coverage=mode==='legacy'?undefined:mode==='malformed'?[{...partial.zone_coverage[0],anchor:'foreign'},...partial.zone_coverage.slice(1)]:
          partial.zone_coverage.map(row=>row.anchor==='b'?{...row,usable:0}:row);
        view.update({...partial,zone_coverage,zones:[{...partial.zones[1],b_to_a:1}]});
      },mode);
      assert.equal(await page.getByText('Hinein ← Bad: 1',{exact:true}).count(),1);
      assert.equal(await page.getByText('Hinaus → Bad: Aufzeichnung nicht bestätigt',{exact:true}).count(),1);
      assert.equal(await page.locator('meter').count(),0);
    }
    await page.getByRole('combobox',{name:'Habituszone'}).selectOption('c');
    await page.evaluate(()=>window.view.update({schema:'pilotsuite-motion-routes/1',assigned_inputs:2,recorded_inputs:0,
      zones:[{a:'c',b:'a',confirmed:true,a_to_b:0,b_to_a:0},{a:'c',b:'b',confirmed:false,a_to_b:3,b_to_a:1}],places:[]}));
    assert.match(await page.getByRole('status').textContent(),/Bewegungen sind nicht beurteilbar/);
    assert.equal(await page.locator('svg[data-ps-directional-route]').count(),1,'zero confirmed topology stays gray; contradictory counts removed');
    assert.deepEqual(await page.locator('svg[data-ps-directional-route] line').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('stroke'))),['#88939d','#88939d']);
    await page.evaluate(()=>window.view.update({schema:'pilotsuite-motion-routes/1',assigned_inputs:2,recorded_inputs:2,zones:[],places:[]}));
    assert.match(await coverage.textContent(),/Aufzeichnungen für 2 von 2.*keine lückenlose Abdeckung/);
    await page.evaluate(()=>window.view.update({schema:'pilotsuite-motion-routes/1',assigned_inputs:0,recorded_inputs:0,zones:[],places:[]}));
    assert.match(await coverage.textContent(),/Keine bestätigten zugeordneten Sensoren/);
    await page.evaluate(()=>window.view.update({schema:'pilotsuite-motion-routes/1',assigned_inputs:1,recorded_inputs:2,zones:[],places:[]}));
    assert.match(await coverage.textContent(),/Aufzeichnungsabdeckung unbekannt/);
    await page.evaluate(()=>window.view.update(null));
    assert.match(await page.getByRole('status').textContent(),/Keine auswertbare/);
    assert.equal(await page.locator('section ul').count(),0);
    assert.equal(await page.locator('section meter').count(),0);
    assert.equal(await frequency.isVisible(),true);
    await page.evaluate(()=>window.view.update(null,[{key:'a',label:'Arbeitszimmer'}]));
    assert.equal(await page.getByRole('button',{name:'Automationen der Zone Bad öffnen'}).count(),0);
    await page.getByRole('button',{name:'Automationen der Zone Arbeitszimmer öffnen'}).click();
    assert.deepEqual(await page.evaluate(()=>window.openedZones),['c','b','a']);
    await page.evaluate(()=>window.view.update(null,[]));
    assert.equal(await page.getByRole('button',{name:/Automationen der Zone/}).count(),0);
    const longZone='Obergeschoss mit Büro und gemeinsamem Musik- und Medienbereich';
    const longRoom='Durchgang am großen Fenster gegenüber dem gemeinsamen Büro';
    await page.evaluate(({longZone,longRoom})=>window.view.update({
      schema:'pilotsuite-motion-routes/1',assigned_inputs:2,recorded_inputs:2,
      zones:[{a:'a',b:'b',confirmed:true,a_to_b:3,b_to_a:1}],
      places:[{a:{zone:'b',room:longRoom},b:{zone:'a',room:'Flur'},confirmed:true,a_to_b:1,b_to_a:3}],
    },[{key:'a',label:'Arbeitszimmer'},{key:'b',label:longZone}]),{longZone,longRoom});
    const zoneSelect=page.getByRole('combobox',{name:'Habituszone',exact:true});
    const boundsWithin=async control=>{
      const box=await control.boundingBox();
      assert.ok(box.x>=0&&box.x+box.width<=width&&box.height>=44,
        'Route chooser remains a visible 44px target: '+JSON.stringify(box));
    };
    await boundsWithin(zoneSelect);
    const edge=page.getByRole('button',{name:'Bewegungswege für '+longZone+' anzeigen'});
    await edge.press('Enter');
    assert.equal(await zoneSelect.inputValue(),'b');
    assert.equal(await zoneSelect.evaluate(node=>document.activeElement===node),true);
    assert.ok(await page.getByText('Hinaus → Arbeitszimmer: 1 (100 %)',{exact:true}).isVisible());
    assert.ok(await page.getByText('Hinein ← Arbeitszimmer: 3 (100 %)',{exact:true}).isVisible());
    await page.getByText('Teilräume',{exact:true}).press('Enter');
    const longRoomSelect=page.getByRole('combobox',{name:'Teilraum',exact:true});
    await boundsWithin(longRoomSelect);
    await longRoomSelect.selectOption({label:longRoom});
    assert.equal(await longRoomSelect.inputValue(),longRoom);
    const selectedRoom=longZone+' / '+longRoom;
    assert.ok(await page.getByText(selectedRoom+' → Arbeitszimmer / Flur: 1',{exact:true}).isVisible());
    assert.ok(await page.getByText('Arbeitszimmer / Flur → '+selectedRoom+': 3',{exact:true}).isVisible());
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    if(process.env.PS_SCREENSHOT_DIR)await page.screenshot({path:process.env.PS_SCREENSHOT_DIR+'/historical-directions-long-'+(app?'app':'native')+'-'+width+'.png'});
    await page.evaluate(()=>window.view.destroy());
    assert.equal(await page.locator('[data-ps-motion-routes]').count(),0);
    console.log(width+': WebKit historical route shares, opposite direction, same scope, unchanged no-data and cleanup');
    await page.close();
  };
  try{
    for(const app of [false,true])for(const width of [1280,320])await check(width,app);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
