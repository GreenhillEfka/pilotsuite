'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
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
        path:'action/0/choose/0/sequence/0'};
      await page.evaluate(ids=>{
        const {anchor,rule,helper,path}=ids, actor='fixture-admin';
        const zones=[{anchor,name:'Arbeitszimmer',state:'on'},
          {anchor:'binary_sensor.fixture_other',name:'Andere Zone',state:'off'}];
        const parameter={kind:'afterrun_minutes',minutes:10,name:'Original-Nachlauf',entity:helper,rule,
          rule_name:'Nachlauf Arbeitszimmer',step_paths:[path]};
        const rules=[{entity:rule,name:parameter.rule_name,sources:[{entity:anchor,kind:'state'}],
          targets:['timer.fixture'],timer_targets:['timer.fixture'],steps:[{path,targets:['timer.fixture']}]}];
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
            value:'10',unit:'min',parameter:'set_minutes',bounds:[5,30,1],revision:'fixture'};
          if((type==='afterrun_review'||type==='afterrun_trial')&&['anchor','rule','helper','path'].every(key=>data[key]===ids[key])){
            if(type==='afterrun_review')return {...data,baseline:10,replay:{eligible:0,sufficient_coverage:false,counts:{}}};
            if(data.operation==='open')return {available:false};
            if(data.operation==='start')return {available:true,state:'metadata_only',baseline:10,
              candidate:data.candidate,starts:'2026-01-01T10:00:00Z',expires:'2026-01-03T10:00:00Z',
              applied:false,observed_count:0};
          }
          window.errors.push([type,data]);throw Error('unexpected command '+type);
        };
        panel.ha={user:{id:actor,is_admin:true},connection,states:{
          [anchor]:{entity_id:anchor,state:'on',attributes:{}},
          [helper]:{entity_id:helper,state:'10',attributes:{unit_of_measurement:'min'}}
        },callWS:serve};
        document.body.append(panel);
        void panel.showNativeBrain(anchor,null,{rule});
      },ids);
      await page.getByText('Regelkarte: Nachlauf Arbeitszimmer',{exact:true}).waitFor();
      const stage=page.locator('.brain-figure'), positions=()=>page.locator('.brain-objects g[transform]')
        .evaluateAll(rows=>rows.map(row=>row.getAttribute('transform')));
      await stage.press('ArrowRight');
      const saved=await positions();assert(saved.length>0);
      const original=page.getByRole('button',{name:'Nachlauf · 10 Min. im Editor öffnen'});
      if(!(await original.isVisible()))await page.locator('.brain-index summary').click();
      await original.click();
      await page.getByRole('heading',{name:'Automationseditor · Arbeitszimmer'}).waitFor();
      const actual=page.getByRole('spinbutton',{name:/Gemeinsame Minutenbasis/});
      assert.equal(await actual.inputValue(),'10');
      await page.getByText('Keine Testphase vorgemerkt.').waitFor();
      await page.getByRole('spinbutton',{name:'Vergleichswert (Minuten)'}).fill('12');
      await page.getByRole('button',{name:'Nachlauf simulieren'}).click();
      await page.getByText('Zu wenig vergleichbare Fälle. Keine Empfehlung.').waitFor();
      await page.getByRole('spinbutton',{name:'Testwert (Minuten)'}).fill('7');
      await page.getByRole('spinbutton',{name:'Dauer (Tage)'}).fill('2');
      await page.getByRole('button',{name:'Testphase vormerken'}).click();
      await page.getByText('Kein Helferwert geändert, keine Beobachtungen erfasst.',{exact:false}).waitFor();
      assert.equal(await actual.inputValue(),'10');
      await page.getByRole('button',{name:'Zurück zur Regel im Brain',exact:true}).click();
      await page.getByText('Regelkarte: Nachlauf Arbeitszimmer',{exact:true}).waitFor();
      await page.waitForFunction(()=>panel.shadowRoot.activeElement?.dataset.brainHelper==='input_number.fixture_minutes');
      assert.deepEqual(await positions(),saved);
      const receipt=await page.evaluate(ids=>({helpers:window.calls.filter(([op])=>op==='afterrun_review'||op==='afterrun_trial'),
        errors:window.errors,state:panel.ha.states[ids.helper].state,actor:panel.ha.user.id}),ids);
      assert.deepEqual(receipt.helpers,[['afterrun_trial',{...ids,operation:'open'}],['afterrun_review',{...ids,candidate:12}],
        ['afterrun_trial',{...ids,operation:'start',candidate:7,days:2}]]);
      assert.deepEqual(receipt.errors,[]);
      assert.equal(receipt.state,'10');
      assert.equal(receipt.actor,'fixture-admin');
      await page.close();
      console.log(width+': native Brain → exact original timer editor → scoped metadata → same path, focus, camera');
    }
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
