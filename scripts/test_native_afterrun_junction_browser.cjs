'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const legacyWayfinding=process.argv.includes('--legacy-rule-wayfinding');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=file=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',file);
const files={'/zone.js':'zone.js','/brain-v7.js':'native_brain.js','/brain-scene-v5.js':'shared_brain_scene.js',
  '/afterrun-review-v1.js':'afterrun_review_view.js'};
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    for(const width of [1280,320]){
      const page=await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(7500);
      await page.route('http://r2-fixture.test/**',route=>{
        const routePath=new URL(route.request().url()).pathname;
        if(routePath==='/fixture')return route.fulfill({contentType:'text/html; charset=utf-8',
          body:'<meta charset=utf-8><script src="/zone.js"></script>'});
        const file=files[routePath];
        return file?route.fulfill({contentType:'application/javascript',path:source(file)}):route.abort();
      });
      await page.goto('http://r2-fixture.test/fixture');
      const ids={anchor:'binary_sensor.fixture_zone',rule:'automation.fixture_timer',helper:'input_number.fixture_minutes',
        path:'action/0/choose/0/sequence/0',legacyWayfinding};
      await page.evaluate(ids=>{
        const {anchor,rule,helper,path}=ids, actor='fixture-admin';
        const zones=[{anchor,name:'Arbeitszimmer',state:'on'},
          {anchor:'binary_sensor.fixture_other',name:'Andere Zone',state:'off'}];
        const parameter={name:'Original-Nachlauf',entity:helper,rule,rule_name:'Nachlauf Arbeitszimmer',
          ...(ids.legacyWayfinding?{}:{kind:'afterrun_minutes',minutes:10,step_paths:[path]})};
        const rules=[{entity:rule,name:parameter.rule_name,sources:[{entity:anchor,kind:'state'}],
          targets:['timer.fixture'],timer_targets:['timer.fixture'],steps:[{path,targets:['timer.fixture']}],
          conditions:[{scope:'global',items:[{kind:'state',entities:[anchor],state:'on'}]},
            {scope:'action/0/choose/0',items:[{kind:'disabled'}]}],conditions_incomplete:true}];
        const panel=document.createElement('ps-zone-action');
        panel.start=()=>{};
        window.panel=panel;window.calls=[];window.errors=[];
        const connection=Object.assign(new EventTarget(),{connected:true});
        const serve=async req=>{
          const {type:full,...data}=req,type=full.split('/').pop();
          window.calls.push([type,data]);
          if(type==='workspace'&&!data.anchor)return {zones};
          if(data.anchor!==anchor){window.errors.push([type,data]);throw Error('wrong anchor');}
          if(type==='workspace')return {zone:'Arbeitszimmer',members:[{entity:helper,name:parameter.name}],
            readings:[],scenes:[],subrooms:[],sensors:{items:[]},rule_parameters:[parameter]};
          if(type==='brain_topology')return {rules};
          if(type==='brain_runs')return {runs:[],active_paths:[]};
          if(type==='inspect'&&data.entity===helper)return {entity:helper,name:parameter.name,zone:'Arbeitszimmer',
            value:panel.ha.states[helper].state,unit:'min',parameter:'set_minutes',bounds:[5,30,1],revision:'fixture'};
          if((type==='afterrun_review'||type==='afterrun_trial')&&['anchor','rule','helper','path'].every(key=>data[key]===ids[key])){
            if(type==='afterrun_review')return {...data,baseline:10,replay:{eligible:0,sufficient_coverage:false,counts:{}}};
            if(data.basis_protocol!==1)throw Error('missing basis protocol');
            if(data.operation==='open')return {available:false,basis_protocol:1,basis:{digest:'a'.repeat(64),minutes:Number(panel.ha.states[helper].state),grid:[5,30,1],reported:panel.ha.states[helper].last_updated}};
            if(data.operation==='start')return {available:true,basis_protocol:1,state:'metadata_only',baseline:Number(panel.ha.states[helper].state),
              candidate:data.candidate,starts:'2026-01-01T10:00:00Z',expires:'2026-01-03T10:00:00Z',
              applied:false,observed_count:0};
          }
          window.errors.push([type,data]);throw Error('unexpected command '+type);
        };
        panel.ha={user:{id:actor,is_admin:true},connection,panelContract:{legacy:ids.legacyWayfinding},states:{
          [anchor]:{entity_id:anchor,state:'on',attributes:{}},
          [helper]:{entity_id:helper,state:'10',last_updated:'2026-01-01T10:00:00Z',attributes:{unit_of_measurement:'min',min:5,max:30,step:1}}
        },callWS:serve};
        document.body.append(panel);
        void panel.showNativeBrain(anchor,null,ids.legacyWayfinding?null:{rule});
      },ids);
      const verifyConfiguredRead=async()=>{
        // Modern Brain deliberately loads its bounded trace view once on entry;
        // configured conditions must not trigger another read or any action.
        if(!legacyWayfinding)await page.waitForFunction(()=>calls.some(([op])=>op==='brain_runs'));
        const runsBefore=await page.evaluate(()=>calls.filter(([op])=>op==='brain_runs'));
        assert.equal(runsBefore.length,legacyWayfinding?0:1);
        assert(runsBefore.every(([,data])=>data.anchor===ids.anchor));
        const visible=page.getByRole('button',{name:'Auslöser, Bedingungen und Ziele',exact:true});
        await visible.waitFor();
        assert(await visible.evaluate(el=>Boolean(el.compareDocumentPosition(el.getRootNode().querySelector('.brain-figure'))&
          Node.DOCUMENT_POSITION_FOLLOWING)));
        const summary=page.locator('.brain-configured-targets>summary');
        assert.equal(await summary.evaluate(el=>el.parentElement.open),false,'targets stay collapsed during ordinary zoom');
        await visible.press('Enter');
        const panel=page.getByRole('region',{name:'Konfigurierte Bedingungen',exact:true});
        assert(await panel.evaluate(el=>el.getRootNode().activeElement===el));
        await panel.getByText('Konfigurierte Auslöser',{exact:true}).waitFor();
        await panel.getByText('Zustand · fixture zone',{exact:true}).waitFor();
        await panel.getByText('Vor der Ausführung',{exact:true}).waitFor();
        await panel.getByText('Zustand · fixture zone · Ein',{exact:true}).waitFor();
        await panel.getByText('Schritt 1 · Auswahl 1',{exact:true}).waitFor();
        await panel.getByText('Deaktiviert',{exact:true}).waitFor();
        await panel.getByText('Weitere oder komplexe Details sind in der Karte nicht aufgelöst.',{exact:true}).waitFor();
        assert.equal(await summary.evaluate(el=>el.parentElement.open),true,'explicit all-sections shortcut reveals targets');
        await panel.getByText('Schritt 1 · Auswahl 1 · Teilaktion 1 · fixture',{exact:true}).waitFor();
        await panel.getByText('Das sind Ziele aus der Konfiguration, keine bestätigten Geräteaktionen.',{exact:true}).waitFor();
        await panel.getByRole('button',{name:'Zur Regelkarte',exact:true}).click();
        assert(await visible.evaluate(el=>el.getRootNode().activeElement===el));
        assert.deepEqual(await page.evaluate(()=>calls.filter(([op])=>op==='brain_runs')),runsBefore);
        assert.equal(await page.evaluate(()=>calls.some(([op])=>/parameter|preview|confirm|afterrun_trial/.test(op))),false);
      };
      if(legacyWayfinding){
        await page.getByText('Zonenkarte: Arbeitszimmer',{exact:true}).waitFor();
        const guide=page.getByText('Grau gestrichelt: konfiguriert. Gedämpft gestrichelt: historische Regelspur. Grün durchgehend: neu bestätigt. Türkis gemustert: belegter, laufender Pfad.',{exact:true});
        await guide.waitFor();
        const rules=page.getByRole('button',{name:'Regeln dieser Zone anzeigen',exact:true});
        assert(await rules.evaluate(el=>Boolean(el.compareDocumentPosition(el.getRootNode().querySelector('.brain-figure'))&
          Node.DOCUMENT_POSITION_FOLLOWING)));
        await rules.click();
        const entry=page.locator('button[data-brain-configured-rule="automation.fixture_timer"]');
        assert.equal(await entry.evaluate(el=>el.getRootNode().activeElement===el),true);
        await entry.press('Enter');
        await page.getByText('Regelkarte: Nachlauf Arbeitszimmer',{exact:true}).waitFor();
        await guide.waitFor();
        await verifyConfiguredRead();
        assert.equal(await page.locator('.brain-verified-edge,.brain-running-path').count(),0);
        await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Arbeitszimmer',exact:true}).click();
        await page.getByText('Zonenkarte: Arbeitszimmer',{exact:true}).waitFor();
        assert.equal(await entry.evaluate(el=>el.getRootNode().activeElement===el),true);
        assert.equal(await page.evaluate(()=>window.calls.some(([op])=>op==='brain_runs')),false);
        await page.close();
        console.log(width+': legacy rule list visible before map; precise scoped rule and back to same focus without trace read');
        continue;
      }
      await page.getByText('Regelkarte: Nachlauf Arbeitszimmer',{exact:true}).waitFor();
      await verifyConfiguredRead();
      const stage=page.locator('.brain-figure'), positions=()=>page.locator('.brain-objects g[transform]')
        .evaluateAll(rows=>rows.map(row=>row.getAttribute('transform')));
      await stage.press('ArrowRight');
      const saved=await positions();assert(saved.length>0);
      const original=page.getByRole('button',{name:'Nachlauf · 10 Min. im Editor öffnen'});
      if(!(await original.isVisible()))await page.locator('.brain-index summary').click();
      await original.press('Enter');
      await page.getByRole('heading',{name:'Automationseditor · Arbeitszimmer'}).waitFor();
      const backToBrain=page.getByRole('button',{name:'Zurück zur Regel im Brain',exact:true});
      const positionsAtEntry=await backToBrain.evaluate(el=>{
        const focus=el.getRootNode().activeElement.getBoundingClientRect(),back=el.getBoundingClientRect();
        return {focusY:focus.y,backY:back.y,backBottom:back.bottom,viewport:innerHeight};
      });
      assert(positionsAtEntry.backY>=0&&positionsAtEntry.backBottom<=positionsAtEntry.viewport,
        'same-rule return is visible next to the deep-linked focused helper: '+JSON.stringify(positionsAtEntry));
      assert.equal(await backToBrain.evaluate(el=>el.nextElementSibling?.querySelector('summary')===el.getRootNode().activeElement),true);
      await page.keyboard.press('Shift+Tab');
      assert.equal(await backToBrain.evaluate(el=>el.getRootNode().activeElement===el),true);
      await page.keyboard.press('Tab');
      assert.equal(await backToBrain.evaluate(el=>el.nextElementSibling.querySelector('summary')===el.getRootNode().activeElement),true);
      if(process.env.PS_SCREENSHOT_DIR)await page.screenshot({path:process.env.PS_SCREENSHOT_DIR+'/rule-return-'+width+'.png'});
      const actual=page.getByRole('spinbutton',{name:/Gemeinsame Minutenbasis/});
      assert.equal(await actual.inputValue(),'10');
      await page.getByText('Keine Testphase vorgemerkt.').waitFor();
      await page.getByRole('spinbutton',{name:'Vergleichswert (Minuten)'}).fill('12');
      await page.getByRole('button',{name:'Nachlauf simulieren'}).click();
      await page.getByText('Zu wenig vergleichbare Fälle. Keine Empfehlung.').waitFor();
      const trialStart=page.getByRole('button',{name:'Testphase vormerken'});
      // A real HA state update changes the original helper while the old
      // editor remains open. Its stale basis cannot authorize metadata.
      await page.evaluate(ids=>{panel.hass={...panel.ha,states:{...panel.ha.states,[ids.helper]:{
        ...panel.ha.states[ids.helper],state:'12',last_updated:'2026-01-01T10:01:00Z'}}};},ids);
      assert.equal(await trialStart.isDisabled(),true,'old 10-minute basis cannot start at current 12');
      assert.equal(await page.evaluate(()=>calls.filter(([op,data])=>op==='afterrun_trial'&&data.operation==='start').length),0);
      const group=page.locator('summary').filter({hasText:'Original-Nachlauf'});
      await group.click();await trialStart.waitFor({state:'detached'});
      await group.click();await page.getByText('Keine Testphase vorgemerkt.').waitFor();
      assert.equal(await page.getByRole('spinbutton',{name:'Testwert (Minuten)'}).inputValue(),'11');

      await page.getByRole('spinbutton',{name:'Testwert (Minuten)'}).fill('7');
      await page.getByRole('spinbutton',{name:'Dauer (Tage)'}).fill('2');
      await page.getByRole('button',{name:'Testphase vormerken'}).click();
      await page.getByText('Kein Helferwert geändert, keine Beobachtungen erfasst.',{exact:false}).waitFor();
      assert.equal(await actual.inputValue(),'12');
      await page.getByText(/Ausgangswert: 12 Min\./).waitFor();
      await page.evaluate(ids=>{panel.hass={...panel.ha,states:{...panel.ha.states,[ids.helper]:{
        ...panel.ha.states[ids.helper],state:'10',last_updated:'2026-01-01T10:02:00Z'}}};},ids);
      await backToBrain.press('Enter');
      await page.getByText('Regelkarte: Nachlauf Arbeitszimmer',{exact:true}).waitFor();
      await page.waitForFunction(()=>panel.shadowRoot.activeElement?.dataset.brainHelper==='input_number.fixture_minutes');
      assert.deepEqual(await positions(),saved);
      const receipt=await page.evaluate(ids=>({helpers:window.calls.filter(([op])=>op==='afterrun_review'||op==='afterrun_trial'),
        errors:window.errors,state:panel.ha.states[ids.helper].state,actor:panel.ha.user.id}),ids);
      const {legacyWayfinding:_,...scope}=ids;
      assert.deepEqual(receipt.helpers,[['afterrun_trial',{...scope,operation:'open',basis_protocol:1}],['afterrun_review',{...scope,candidate:12}],
        ['afterrun_trial',{...scope,operation:'open',basis_protocol:1}],['afterrun_trial',{...scope,operation:'start',basis_protocol:1,candidate:7,days:2,expected_basis:'a'.repeat(64)}]]);
      assert.deepEqual(receipt.errors,[]);
      assert.equal(receipt.state,'10');
      assert.equal(receipt.actor,'fixture-admin');
      await page.close();
      console.log(width+': native Brain → exact original timer editor → scoped metadata → same path, focus, camera');
    }
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
