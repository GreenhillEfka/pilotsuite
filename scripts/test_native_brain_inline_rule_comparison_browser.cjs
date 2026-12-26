'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const legacyWayfinding=false;
const branchOnly=process.argv.includes('--branch-accessibility');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=(file,app)=>path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action',file);
const files={'/zone.js':'zone.js','/brain-v7.js':'native_brain.js','/brain-scene-v5.js':'shared_brain_scene.js',
  '/afterrun-review-v1.js':'afterrun_review_view.js','/zone-activity-v2.js':'zone_activity_panel.js'};
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    for(const app of [false,true])for(const width of [1280,320]){
      const page=await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(7500);
      await page.route('http://r2-fixture.test/**',route=>{
        const routePath=new URL(route.request().url()).pathname;
        if(routePath==='/fixture')return route.fulfill({contentType:'text/html; charset=utf-8',
          body:'<meta charset=utf-8><script src="/zone.js"></script>'});
        const file=app?({'/zone.js':'zone-v27.js','/brain-v7.js':'brain-v7.js','/brain-scene-v5.js':'brain-scene-v5.js','/afterrun-review-v1.js':'afterrun-review-v1.js','/zone-activity-v2.js':'zone-activity-v2.js'}[routePath]):files[routePath];
        return file?route.fulfill({contentType:'application/javascript',path:source(file,app)}):route.abort();
      });
      await page.goto('http://r2-fixture.test/fixture');
      const ids={anchor:'binary_sensor.fixture_zone',rule:'automation.fixture_timer',helper:'input_number.fixture_minutes',
        path:'action/0/choose/0/sequence/0',legacyWayfinding,app};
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
        panel.start=()=>{};if(ids.app)panel.dataset.pilotAppShell='true';
        window.panel=panel;window.calls=[];window.errors=[];window.fixtureRules=rules;window.fixtureParameters=[parameter];window.moreInfo=[];
        panel.addEventListener("hass-more-info",e=>moreInfo.push(e.detail.entityId));
        const connection=Object.assign(new EventTarget(),{connected:true});
        const serve=async req=>{
          const {type:full,...data}=req,type=full.split('/').pop();
          window.calls.push([type,data]);
          if(type==='workspace'&&!data.anchor)return {zones};
          if(data.anchor!==anchor){window.errors.push([type,data]);throw Error('wrong anchor');}
          if(type==='workspace')return {zone:'Arbeitszimmer',members:[{entity:helper,name:parameter.name}],
            readings:[],scenes:[],subrooms:[],sensors:{items:[]},rule_parameters:fixtureParameters};
          if(type==='brain_topology')return {rules};
          if(type==='brain_runs')return {runs:[],active_paths:[]};
          if(type==='zone_activity')return {zone:anchor,timeline:[],actions:[]};
          if(type==='inspect'&&data.entity===helper)return {entity:helper,name:parameter.name,zone:'Arbeitszimmer',
            value:'10',unit:'min',parameter:'set_minutes',bounds:[5,30,1],revision:'fixture'};
          if((type==='afterrun_review'||type==='afterrun_trial')&&['anchor','rule','helper','path'].every(key=>data[key]===ids[key])){
            if(type==='afterrun_review')return {...data,baseline:10,replay:{eligible:0,sufficient_coverage:false,counts:{}},
              quality:{schema:'pilotsuite/afterrun-quality/1',policy:'return_80_empty_hold_20_v1',status:'evidence_source_unavailable',qualified:0,returns:0,no_action:0,excluded:0,baseline:null,candidate:null,execution_available:false},
              observed_return_gaps:{schema:'pilotsuite/afterrun-observed-gaps/1',source:'ha_recorder',start:'2026-01-01T10:00:00Z',end:'2026-01-01T12:00:00Z',
                observed:3,gaps:1,initial_sample:true,baseline:10,grid:[5,30,1],
                variants:[1,1,1,2,2].map((covered,i)=>({offset:i-2,minutes:i+8,eligible:true,covered})),selected:{minutes:data.candidate,eligible:true,covered:2}}};
            if(data.operation==='open')return {available:false};
            if(data.operation==='start')return {available:true,state:'metadata_only',baseline:10,
              candidate:data.candidate,starts:'2026-01-01T10:00:00Z',expires:'2026-01-03T10:00:00Z',
              applied:false,observed_count:0};
          }
          window.errors.push([type,data]);throw Error('unexpected command '+type);
        };
        panel.ha={user:{id:actor,is_admin:true},connection,panelContract:{legacy:ids.legacyWayfinding},states:{
          [anchor]:{entity_id:anchor,state:'on',attributes:{}},
          [helper]:{entity_id:helper,state:'10',last_updated:'2026-01-01T12:00:00Z',attributes:{unit_of_measurement:'min',min:5,max:30,step:1}}
        },callWS:serve};
        document.body.append(panel);
        void panel.showNativeBrain(anchor,null,ids.legacyWayfinding?null:{rule});
      },ids);
      const stage=page.locator('.brain-figure'), positions=()=>page.locator('.brain-objects g[transform]')
        .evaluateAll(rows=>rows.map(row=>row.getAttribute('transform')));
      await page.getByText('Regelkarte: Nachlauf Arbeitszimmer',{exact:true}).waitFor();
      const inline=page.getByRole('region',{name:'Nachlaufvergleich im Brain',exact:true});
      const compare=inline.getByRole('button',{name:'Nachlauf simulieren'});await compare.waitFor();
      await inline.getByText('Original-Helfer: Original-Nachlauf (input_number.fixture_minutes)',{exact:true}).waitFor();
      const mapKeys=await stage.locator('.brain-region').evaluateAll(nodes=>nodes.map(el=>[el.dataset.brainKey,el.dataset.nodeType,el.hidden]));
      const expected=[ids.anchor,ids.rule,'branch:'+ids.path,'timer.fixture','condition:global','condition:action/0/choose/0','helper:'+ids.helper];
      assert.deepEqual(mapKeys.map(row=>row[0]).sort(),expected.sort());
      assert(mapKeys.every(row=>!row[2]),JSON.stringify(mapKeys));
      assert.equal(await stage.locator('.brain-rule-node-caption').count(),7);
      const branch=stage.locator('.brain-region[data-brain-key="branch:'+ids.path+'"]'),caption=branch.locator('.brain-rule-node-caption');
      assert.equal(await branch.count(),1);await caption.waitFor({state:'visible'});const pathLabel='Aktion 1 · Auswahl 1 · Schritt 1';
      assert.equal(await caption.textContent(),pathLabel);assert.equal(await caption.getAttribute('aria-hidden'),'true');assert.equal(await branch.getAttribute('title'),'Regelschritt 1 · '+pathLabel);assert.equal(await branch.getAttribute('aria-hidden'),'true');assert.equal(await branch.getAttribute('tabindex'),'-1');assert.equal(await branch.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
      const index=page.locator('.brain-index'),step=index.locator('[data-brain-list-step="branch:'+ids.path+'"]');
      if(branchOnly&&!await index.evaluate(el=>el.open))await index.locator(':scope > summary').click();
      const action=step.getByRole('button',{name:'Regelschritt 1 hervorheben',exact:true,includeHidden:!branchOnly});assert.equal(await action.count(),1);assert.equal(await action.getAttribute('aria-description'),pathLabel);assert.equal(await action.getAttribute('aria-pressed'),'false');assert.equal(await step.locator('.brain-configured-step-label').textContent(),pathLabel);
      // The exact scoped configured graph retains the disabled choice node
      // as a neutral caption; it does not draw an association to a disabled branch.
      assert.equal(await stage.locator('.brain-rule-association').count(),2);
      const pairs=await stage.evaluate((el,{rule,helper,path})=>{const points=key=>{const pin=[...el.querySelectorAll('.brain-region')].find(row=>row.dataset.brainKey===key);return [parseFloat(pin.style.left),parseFloat(pin.style.top)];},expected=[['condition:global',rule],['helper:'+helper,'branch:'+path]].map(([from,to])=>[...points(from),...points(to)]),actual=[...el.querySelectorAll('.brain-rule-association')].map(edge=>{const parts=edge.getAttribute('d').match(/[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi);return parts?.map(Number);});return {exact:actual.length===2&&expected.every(row=>row.every(Number.isFinite)&&actual.filter(a=>a?.length===4&&a.every((x,i)=>Math.abs(x-row[i])<.001)).length===1)};},ids);assert.equal(pairs.exact,true,'exact global condition and helper-to-step projected endpoints');
      const disabled=stage.locator('.brain-region[data-brain-key="condition:action/0/choose/0"] .brain-rule-node-caption');await disabled.waitFor({state:'visible'});assert.match(await disabled.textContent(),/deaktiviert/);
      assert.equal(await stage.locator('.brain-verified-edge,.brain-running-path').count(),0);
      assert.equal(await stage.locator('.brain-rule-association').evaluateAll(nodes=>nodes.every(el=>/^M[^M]+$/.test(el.getAttribute('d')))),true);
      assert.equal(await inline.evaluate(el=>el.getBoundingClientRect().top>=el.getRootNode().querySelector('.brain-figure').getBoundingClientRect().bottom),true);
      if(branchOnly){
        await action.scrollIntoViewIfNeeded();await action.waitFor({state:'visible'});await step.locator('.brain-configured-step-label').waitFor({state:'visible'});await action.focus();assert(await action.evaluate(el=>el.getRootNode().activeElement===el));
        assert.equal(await page.evaluate(()=>calls.filter(([op])=>!['workspace','brain_topology','brain_runs','zone_activity','inspect'].includes(op)).length),0);
        assert.equal(await page.evaluate(()=>calls.filter(([op])=>op==='brain_topology').length),1);
        console.log('PASS '+(app?'App':'Native')+' '+width+' exact visible configured branch path and accessible highlight action, decorative map pin inert and no action sent');await page.close();continue;
      }
      const before=await page.evaluate(()=>calls.length),shape=await positions();
      await page.getByRole('button',{name:'Heranzoomen',exact:true}).click();
      assert.notDeepEqual(await positions(),shape);
      await page.getByRole('button',{name:'Gesamte Regel einpassen',exact:true}).click();
      assert.deepEqual(await positions(),shape);

      assert.equal(await page.evaluate(()=>calls.filter(([op])=>op==='afterrun_review'||op==='afterrun_trial').length),0);
      await inline.getByRole('spinbutton',{name:'Vergleichswert (Minuten)'}).fill('11');
      await compare.click();
      await inline.getByText('Zu wenig vergleichbare Fälle. Keine Empfehlung.').waitFor();
      const observed=inline.getByRole('region',{name:'Aufgezeichnete Präsenz-Rückkehrabstände',exact:true});
      await observed.getByText('Geschlossene aufgezeichnete Intervalle: 3.',{exact:true}).waitFor();
      await observed.getByText('+1 Min. · 11 Min. · 2 von 3 innerhalb der Schwelle · 1 mehr als beim Basiswert',{exact:true}).waitFor();
      await observed.getByText(/Keine Qualitätsbewertung/).waitFor();
      await inline.getByRole('region',{name:'Nachlauf-Qualitätsindex'}).getByText(/Kein Qualitätsindex:/).waitFor();
      assert.equal(await observed.getByRole('listitem').count(),5);
      assert.deepEqual(await positions(),shape);assert(await stage.isVisible());
      const scope={anchor:ids.anchor,rule:ids.rule,helper:ids.helper,path:ids.path,candidate:11};
      assert.deepEqual(await page.evaluate(before=>calls.slice(before),before),[['afterrun_review',scope]]);
      await page.evaluate(ids=>{const sample=panel.ha.states[ids.helper];panel.hass={...panel.ha,states:{...panel.ha.states,
        [ids.helper]:{...sample,attributes:{...sample.attributes,max:28}}}};},ids);
      await observed.waitFor({state:'detached'});assert(await compare.isVisible());
      assert.deepEqual(await page.evaluate(before=>calls.slice(before),before),[['afterrun_review',scope]]);
      await page.evaluate(ids=>{panel.ha.states[ids.helper]={...panel.ha.states[ids.helper],state:'12'};panel.brainSensorFeed(panel.ha.states);},ids);
      await inline.getByText('Zuordnung oder Helferwert nicht mehr bestätigt. Öffne die Regel erneut.',{exact:true}).waitFor();
      assert.equal(await compare.count(),0);assert.equal(await inline.locator('[data-afterrun-review]').count(),0);
      assert.deepEqual(await page.evaluate(before=>calls.slice(before),before),[['afterrun_review',scope]]);
      await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Arbeitszimmer',exact:true}).click();
      await page.getByText('Zonenkarte: Arbeitszimmer',{exact:true}).waitFor();assert.equal(await inline.count(),0);
      assert.deepEqual(await page.evaluate(()=>window.errors),[]);
      assert.equal(await page.evaluate(()=>calls.filter(([op])=>/parameter|preview|confirm|afterrun_trial/.test(op)).length),0);
      // A helper pin is an explicit action, not the read-only simulation shortcut.
      await page.evaluate(ids=>{panel.ha.states[ids.helper]={...panel.ha.states[ids.helper],state:'10'};
        void panel.showNativeBrain(ids.anchor,null,{rule:ids.rule});},ids);
      await page.getByText('Regelkarte: Nachlauf Arbeitszimmer',{exact:true}).waitFor();
      const helperPin=stage.locator('[data-node-type="helper"]');
      await helperPin.waitFor();assert.match(await helperPin.getAttribute('title'),/10 Min[.]/);
      await page.evaluate(()=>window.savedParameters=fixtureParameters.splice(0));
      await helperPin.click();await page.getByText('Zuordnung des Original-Helfers nicht mehr bestätigt.',{exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(()=>moreInfo),[]);
      await page.evaluate(ids=>{fixtureParameters.push({...savedParameters[0],entity:'input_number.foreign'});},ids);
      await helperPin.click();await page.waitForFunction(()=>!panel.shadowRoot.querySelector('[data-node-type="helper"]').disabled);
      assert.deepEqual(await page.evaluate(()=>moreInfo),[]);
      await page.evaluate(()=>fixtureParameters.splice(0,1,...savedParameters));
      const staleCalls=await page.evaluate(ids=>{panel.ha.states[ids.helper]={...panel.ha.states[ids.helper],state:'12'};return calls.length;},ids);
      await helperPin.click();await page.getByText('Helferwert nicht mehr bestätigt. Öffne die Regel erneut.',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>calls.length),staleCalls);
      assert.deepEqual(await page.evaluate(()=>moreInfo),[]);
      await page.evaluate(ids=>{panel.ha.states[ids.helper]={...panel.ha.states[ids.helper],state:'10'};},ids);
      await helperPin.click();
      if(app){
        await page.getByRole('heading',{name:'Automationseditor · Arbeitszimmer'}).waitFor();
        await page.getByText('Original-Nachlauf',{exact:true}).first().waitFor();
        await page.getByRole('button',{name:'Zurück zur Regel im Brain'}).click();
        await page.getByText('Regelkarte: Nachlauf Arbeitszimmer',{exact:true}).waitFor();
        assert.deepEqual(await page.evaluate(()=>moreInfo),[]);
      }else{
        await page.waitForFunction(()=>moreInfo.length===1);
        assert.deepEqual(await page.evaluate(()=>moreInfo),[ids.helper]);
        assert(await stage.isVisible());
      }
      assert.equal(await page.evaluate(()=>calls.filter(([op,data])=>/parameter|preview|confirm/.test(op)||op==='afterrun_trial'&&data.operation!=='open').length),0);
      // Same exact projected helper on the selected zone's Mini-Brain rule.
      await page.evaluate(ids=>{panel.anchor=ids.anchor;panel.room=null;panel.workspace=true;void panel.showWorkspace();},ids);
      await page.getByText('Mini-Brain für diese Zone',{exact:true}).waitFor();
      await page.getByRole('heading',{name:'Zonenkarte: Arbeitszimmer',exact:true}).waitFor();
      await stage.locator('[data-node-type="rule"]').click();
      await helperPin.waitFor();
      assert.match(await helperPin.getAttribute('title'),/10 Min[.]/);
      await helperPin.click();
      if(app){
        await page.getByRole('button',{name:'Zurück zur Habitus-Zone'}).waitFor();
        await page.getByRole('button',{name:'Zurück zur Habitus-Zone'}).click();
        await page.getByText('Mini-Brain für diese Zone',{exact:true}).waitFor();
      }else{
        await page.waitForFunction(()=>moreInfo.length===2);
        assert.deepEqual(await page.evaluate(()=>moreInfo),[ids.helper,ids.helper]);
      }
      // A legacy/incomplete exact rule can stay selected without fabricating a flow.
      await page.evaluate(ids=>{
        fixtureRules[0]={entity:ids.rule,name:'Nachlauf Arbeitszimmer',sources:[],targets:[],steps:[],incomplete:true};
        void panel.showNativeBrain(ids.anchor,null,{rule:ids.rule});
      },ids);
      await page.getByText('Regelkarte: Nachlauf Arbeitszimmer',{exact:true}).waitFor();
      await page.getByText(/Für diese Regel sind keine konkreten Kartenverbindungen verfügbar/).waitFor();
      assert.equal(await stage.locator('.brain-region').count(),1);
      assert.equal(await stage.locator('.brain-rule-association,.brain-configured-edge,.brain-verified-edge').count(),0);
      assert.equal(await inline.count(),0);

      await page.close();console.log((app?'App':'Native')+' '+width+': inline comparison plus Full/Mini exact helper click, stale/foreign/removed denied, native original or scoped App editor, no writes');
    }
    await require('./test_fixed_daily_preview_browser.cjs').checkFixedDaily(browser);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
