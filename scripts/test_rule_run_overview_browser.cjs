'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
 for(const bundled of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://rule-overview.fixture/**',route=>route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='rule-overview.fixture',route=>route.abort());
  await page.goto('http://rule-overview.fixture/');
  const asset=bundled?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js';
  await page.addScriptTag({path:path.resolve(__dirname,asset)});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,bundled)=>{
   const office='binary_sensor.office',hall='binary_sensor.hall';
   const connection=Object.assign(new EventTarget(),{connected:true});
   const states={'binary_sensor.fixture_motion':{attributes:{friendly_name:'Test-Bewegung'}}};
   const rules=(prefix,i)=>'automation.'+prefix+'_'+i;
   window.calls=[];window.hold=false;window.pending=[];
   function makeRow(prefix,i){
    return {status:'confirmed_run',input:'binary_sensor.fixture_motion',rule:rules(prefix,i),
     action_path:'action/'+i,started:new Date(Date.now()-1000*i).toISOString(),
     action_dispatch:'unconfirmed',effect:'unconfirmed',resolved_targets:['light.fixture'],raw_context:'must-not-render'};
   }
   const rows={office:Array.from({length:5},(_,i)=>makeRow('office',i+1)),hall:[makeRow('hall',1)]};
   for(const [prefix,list] of Object.entries(rows))for(const [i,row] of list.entries())
    states[row.rule]={attributes:{friendly_name:prefix==='office'?'Büroregel '+(i+1):'Gangregel'}};
   const options={connection,user:{id:'fixture-owner',is_admin:true},states,panels:{},panelContract:{legacy:false},
    async callWS(req){
     const key=req.type.split('/').pop();calls.push([key,req.anchor??null]);
     if(key==='workspace'){
      if(!req.anchor)return {zones:[{anchor:office,name:'Büro'},{anchor:hall,name:'Gang'}]};
      return {zone:req.anchor===office?'Büro':'Gang',members:[],scenes:[],rule_parameters:[],subrooms:[]};
     }
     if(key==='brain_topology')return {rules:[]};
     if(key==='brain_runs'){
      const data={runs:rows[req.anchor===office?'office':'hall'],active_paths:[]};
      if(window.hold)return new Promise(resolve=>pending.push(()=>resolve(data)));
      return data;
     }
     throw Error('unexpected command');
    }};
   if(bundled)el.dataset.pilotAppShell='true';
   el.hass=options;window.panel=el;window.options=options;
   el.openView('rules',{anchor:office});
  },bundled);
  const scope=host.locator('.ps-rule-runs'),opener=scope.getByText('Laufübersicht dieser Zone',{exact:true});
  const summary=await opener.boundingBox();
  assert(summary.height>=44&&summary.x>=0&&summary.x+summary.width<=width);
  const reads=()=>page.evaluate(()=>calls.filter(row=>row[0]==='brain_runs'));
  assert.deepEqual(await reads(),[]);
  await opener.focus();await opener.press('Enter');
  await scope.getByText('4 bestätigte Regelspuren geladen.',{exact:true}).waitFor();
  assert.deepEqual(await reads(),[['brain_runs','binary_sensor.office']]);
  assert.equal(await scope.getByText('Büroregel 5',{exact:true}).count(),0);
  assert.equal(await scope.getByText('Gangregel',{exact:true}).count(),0);
  assert.equal(await scope.getByText('Gerätebefehl und Wirkung nicht belegt.',{exact:true}).count(),4);
  const proof=scope.locator('.ps-run-evidence').first();
  await proof.getByText('Laufbeleg ansehen',{exact:true}).click();
  await proof.getByText('Laufbeleg bestätigt · Momentaufnahme.',{exact:true}).waitFor();
  assert.equal(await proof.getByText('Nicht bestätigt',{exact:true}).count(),2);
  assert.equal(await scope.getByText('must-not-render',{exact:true}).count(),0);
  assert.deepEqual(await reads(),[['brain_runs','binary_sensor.office'],['brain_runs','binary_sensor.office']]);
  await opener.click();
  // The details element closes before its toggle handler removes the run list.
  await scope.locator('li').first().waitFor({state:'detached'});
  assert.equal(await scope.evaluate(details=>details.open),false);
  assert.equal(await scope.locator('li').count(),0);
  await page.evaluate(()=>{window.hold=true;});
  await opener.click();await page.waitForFunction(()=>pending.length===1);
  await page.evaluate(()=>{panel.openView('rules',{anchor:'binary_sensor.hall'});pending.shift()();hold=false;});
  await opener.waitFor();
  assert.equal(await scope.getByText('Büroregel 1',{exact:true}).count(),0);
  await opener.click();await scope.getByText('Gangregel',{exact:true}).waitFor();
  assert.deepEqual(await reads(),[
   ['brain_runs','binary_sensor.office'],['brain_runs','binary_sensor.office'],
   ['brain_runs','binary_sensor.office'],['brain_runs','binary_sensor.hall'],
  ]);
  await page.evaluate(()=>{panel.hass={...options,user:{id:'fixture-owner',is_admin:false}};});
  await scope.waitFor({state:'hidden'});assert.equal(await scope.getByText('Gangregel',{exact:true}).count(),0);
  await page.evaluate(()=>{panel.hass={...options,user:{id:'other',is_admin:true}};});
  assert.equal(await scope.getByText('Gangregel',{exact:true}).count(),0);
  assert.equal(browser.contexts().flatMap(c=>c.pages()).length,1);
  console.log((bundled?'App asset ':'Native ')+width+': deliberate bounded same-zone overview, exact existing proof, switch/downgrade/logout invalidate, no action');
  await page.close();
 }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
