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
    await page.evaluate(source.replace('export function','function')+`
      const zones=[{key:'a',label:'Arbeitszimmer'},{key:'b',label:'Flur'},{key:'c',label:'Bad'}];
      const report={schema:'pilotsuite-motion-routes/1',zones:[
        {a:'a',b:'b',confirmed:true,a_to_b:3,b_to_a:0},
        {a:'a',b:'c',confirmed:false,a_to_b:1,b_to_a:2},
        {a:'a',b:'foreign',confirmed:true,a_to_b:10,b_to_a:20}
      ],places:[{a:{zone:'a',room:'Oben'},b:{zone:'b',room:'Treppe'},confirmed:true,a_to_b:3,b_to_a:0}]};
      window.openedZones=[];
      window.view=mountBrainMotionRoutes(document.querySelector('main'),{zones,zone:'a',report,
        onOpenZone:key=>window.openedZones.push(key)});

    `);
    const frequency=page.getByText('Balken und Prozentwerte zeigen den Anteil an allen beobachteten Abfolgen je Richtung für die gewählte Zone im Berichtszeitraum. Sie zeigen keine Live-Aktivität.',{exact:true});
    await frequency.waitFor();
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
    assert.equal(await page.getByText('Bad / Dusche → Bad / WC: 0',{exact:true}).isVisible(),true);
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
    await page.evaluate(()=>window.view.destroy());
    assert.equal(await page.locator('[data-ps-motion-routes]').count(),0);
    console.log(width+': WebKit historical route shares, opposite direction, same scope, unchanged no-data and cleanup');
    await page.close();
  };
  try{
    for(const app of [false,true])for(const width of [1280,320])await check(width,app);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
