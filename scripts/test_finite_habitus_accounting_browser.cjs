'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.route('http://accounting.fixture/**',route=>route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='accounting.fixture',route=>route.abort());
  await page.goto('http://accounting.fixture/');await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.demo_zone',entity='light.demo',connection=Object.assign(new EventTarget(),{connected:true});
   const data={basis:'accepted_scoped_finite_observations_only',enrolled_lights:1,completed_windows:4,
    accepted_arrival_episodes:9,utc_day_allocated_episodes:6,utc_day_unallocated_episodes:3,
    distinct_prior_utc_days:2,latest_utc_day_episodes:1,continuous_coverage:'unavailable',performance_quality:'unavailable'};
   el.ha={connection,user:{id:'fixture',is_admin:true},states:{},panelContract:{legacy:false}};
   el.offline=false;el.nativeView='settings';el.settingsAnchor=anchor;
   window.ops=[];window.mode='good';window.fixture=el;
   el.call=async(op,args)=>{
    ops.push([op,args]);if(op!=='finite_learning'||args.operation!=='status'||args.anchor!==anchor)throw Error('not read-only current scope');
    const summary={windows:4,episodes:9,per_light:[{entity,attested_manual_arrivals:1}]};
    if(mode!=='old')summary.observation_accounting={...data,...(mode==='invalid'?{utc_day_unallocated_episodes:30}:
     mode==='unknown'?{utc_day_allocated_episodes:0,utc_day_unallocated_episodes:9,distinct_prior_utc_days:null,latest_utc_day_episodes:null}:{})};
    return {status:'enrolled',revision:'a'.repeat(64),duration_seconds:900,lights:[entity],summary};
   };
   const body=document.createElement('main');el.shadowRoot.replaceChildren(body);
   el.mountFiniteLearning(anchor,body,el.seq);
  },bundled);
  const read=host.getByRole('button',{name:'Lernstatus lesen',exact:true});
  assert.equal(await page.evaluate(()=>ops.length),0,'opening the panel must not read or start observation');
  await read.press('Enter');
  const list=host.locator('.ps-finite-accounting');
  await list.waitFor();assert.deepEqual(await list.locator('dd').allTextContents(),['4','9','2','3']);
  assert(await list.evaluate(el=>el.clientWidth>=el.scrollWidth&&[...el.children].every(row=>row.clientWidth>=row.scrollWidth)));
  await host.getByText('Nur abgeglichene Beobachtungen. Keine durchgehende Abdeckung und keine Aussage zur Qualität.',{exact:true}).waitFor();
  assert.equal(await host.getByText(/4 abgeglichene Beobachtungsfenster/).count(),0);
  await page.evaluate(()=>mode='unknown');await read.press('Enter');
  await list.getByText('Unbekannt',{exact:true}).waitFor();assert.deepEqual(await list.locator('dd').allTextContents(),['4','9','Unbekannt','9']);
  for(const mode of ['old','invalid']){
   await page.evaluate(value=>window.mode=value,mode);await read.press('Enter');
   await host.getByText('4 abgeglichene Beobachtungsfenster · 9 vollständig ausgewertete beobachtete Anwesenheitsbeginne.',{exact:true}).waitFor();
   assert.equal(await list.count(),0);
  }
  await page.evaluate(()=>fixture.ha.connection.dispatchEvent(new Event('disconnected')));
  assert.equal(await list.count(),0);
  assert.deepEqual(await page.evaluate(()=>ops),Array.from({length:4},()=>['finite_learning',{anchor:'binary_sensor.demo_zone',operation:'status'}]));
  console.log((bundled?'App packed':'Native')+' '+width+': completed windows, day evidence and unknown; legacy/invalid fallback and no additional read or write');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
