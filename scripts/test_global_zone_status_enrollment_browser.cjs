'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{for(const app of [false,true])for(const width of [320,1280]){
 const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
 const source=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
 await page.route('http://global-zone.fixture/**',route=>new URL(route.request().url()).pathname==='/zone.js'?route.fulfill({contentType:'text/javascript; charset=utf-8',path:path.join(source,app?'zone-v27.js':'zone.js')}):route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><script src="/zone.js"></script>'}));
 await page.route(url=>url.hostname!=='global-zone.fixture',route=>route.abort());await page.goto('http://global-zone.fixture/');
 await page.evaluate(app=>{
  const anchor='binary_sensor.fixture_zone',other='binary_sensor.other_zone';
  const panel=document.createElement('ps-zone-action');panel.start=()=>{};panel.offline=false;if(app)panel.dataset.pilotAppShell='true';window.panel=panel;
  const connection=Object.assign(new EventTarget(),{connected:true});
  panel.ha={user:{id:'fixture',is_admin:true},connection,states:{},panelContract:{legacy:false}};
  window.calls=[];window.pending=[];window.gate=false;
  panel.call=(op,args)=>{
   calls.push([op,args]);if(op==='workspace')return Promise.resolve({zone:args.anchor===other?'Other':'Fixture',presence:'off',members:[],sensors:{items:[],truncated:false},subrooms:[],scenes:[],rule_parameters:[],global_zone_status_ready:gate});
   if(op==='global_zone_status')return new Promise((resolve,reject)=>pending.push({resolve,reject}));
   throw Error('unexpected operation '+op);
  };
  window.open=()=>panel.showNativeSettings(anchor);
  window.switchZone=()=>panel.showNativeSettings(other);
  window.answer=(mode='not_enrolled',rev='a')=>pending.shift().resolve({status:mode,revision:rev.repeat(64),global_system_access:true,
   enroll_available:true,revoke_available:mode!=='not_enrolled'});
  document.body.append(panel);void window.open();
 },app);
 const section=page.locator('[data-ps-section="settings-global-zone-status"]'),read=section.getByRole('button',{name:'Freigabestatus lesen'}),
  enroll=section.getByRole('button',{name:'Globale Lesezugriffe freigeben'}),revoke=section.getByRole('button',{name:'Globale Lesezugriffe widerrufen'}),
  consent=section.getByRole('checkbox');
 const requests=()=>page.evaluate(()=>calls.filter(([op])=>op==='global_zone_status').map(([,args])=>args));
 const pending=()=>page.waitForFunction(()=>window.pending.length===1);
 const answer=(mode,rev)=>page.evaluate(([mode,rev])=>answer(mode,rev),[mode,rev]);
 await page.getByRole('heading',{name:'Einstellungen',exact:true}).waitFor();await page.waitForTimeout(100);
 assert.equal(await section.count(),0);assert.equal((await requests()).length,0);
 await page.evaluate(()=>{gate=true;void open();});await section.waitFor();
 assert.equal((await requests()).length,0);assert(await enroll.isDisabled());assert(await revoke.isDisabled());
 assert.match(await section.innerText(),/ALLE Core-Systemaufrufer/);
 await read.click();await pending();await answer('not_enrolled','a');await section.getByText('Keine globale Freigabe für diese Zone.',{exact:true}).waitFor();
 assert(await enroll.isDisabled());await consent.check();assert.equal((await requests()).length,1);
 await enroll.click();await pending();
 assert.deepEqual((await requests()).at(-1),{anchor:'binary_sensor.fixture_zone',operation:'enroll',revision:'a'.repeat(64),confirmed:true});
 await answer('active','b');await section.getByText('Globale Lesezugriffe für diese Zone aktiv.',{exact:true}).waitFor();assert(await enroll.isDisabled());
 await revoke.click();await pending();assert.deepEqual((await requests()).at(-1),{anchor:'binary_sensor.fixture_zone',operation:'revoke',revision:'b'.repeat(64),confirmed:true});
 await answer('not_enrolled','c');await section.getByText('Keine globale Freigabe für diese Zone.',{exact:true}).waitFor();
 await read.click();await pending();await page.evaluate(()=>void switchZone());await page.getByText('Zone: Other',{exact:false}).first().waitFor();
 await answer('active','d');await page.waitForTimeout(100);assert(await enroll.isDisabled());assert(await revoke.isDisabled());assert.equal(await section.getByText('Globale Lesezugriffe für diese Zone aktiv.',{exact:true}).count(),0);
 await read.click();await pending();await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});await answer('not_enrolled','e');
 await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});assert(await enroll.isDisabled());
 await read.click();await pending();await page.evaluate(()=>{panel.hass={...panel.ha,user:{...panel.ha.user,is_admin:false}};});await answer('not_enrolled','f');await page.waitForTimeout(100);assert(await enroll.isDisabled());
 assert.deepEqual((await requests()).map(row=>row.operation),['status','enroll','revoke','status','status','status']);
 console.log((app?'App packaged':'Native')+' '+width+': gate false no card/request, explicit global disclosure+checkbox, exact scope/revision enrollment/revoke, stale/hidden/role discard, no polling');
 await page.close();
}}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
