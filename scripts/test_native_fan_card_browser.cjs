'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('https://native-fan.fixture/**',route=>route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.goto('https://native-fan.fixture/pilotsuite-zone');
  await page.addScriptTag({path:path.join(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
  await page.locator('ps-zone-action').evaluate(host=>{
   const anchor='binary_sensor.demo',fan='fan.demo',connection=Object.assign(new EventTarget(),{connected:true});
   const sample={entity_id:fan,state:'off',context:{id:'initial'},last_updated:'2026-01-01T10:00:00Z',attributes:{friendly_name:'Testlüfter',supported_features:48,percentage:0}};
   const fixture=window.fixture={calls:[],originals:[],prepared:null,accepted:0,denied:false};let states={[fan]:sample,[anchor]:{entity_id:anchor,state:'on',attributes:{device_class:'presence'}}};
   const hass={user:{id:'fixture',is_admin:false},panels:{'pilotsuite-zone':{title:'PilotSuite'}},connection,states,callWS:async req=>{
    fixture.calls.push(req);const command=req.type.split('/').pop();
    if(command==='workspace')return req.anchor===anchor?{zone:'Testzone',presence:'on',members:[{entity:fan,name:'Testlüfter'}],thermostats:[],vacuums:[],sensors:{items:[],truncated:false},scenes:[]}:{zones:[{anchor,name:'Testzone',state:'on'}]};
    if(command==='zone_buttons')return {actions:[]};if(command==='end_status')return {available:false};
    if(command==='inspect'){if(req.entity!==fan||req.anchor!==anchor)throw Error('wrong scope');const row=hass.states[fan];return {entity:fan,name:'Testlüfter',zone:'Testzone',revision:'fan-revision',value:row.state,context:row.context.id,reported:row.last_updated,actions:fixture.denied?[]:['turn_on','turn_off']};}
    if(command==='preview'){if(req.entity!==fan||req.anchor!==anchor||req.revision!=='fan-revision'||req.reported!==hass.states[fan].last_updated||fixture.denied)throw Error('wrong scope or refused');fixture.prepared=req;return {proof:'one'};}
    if(command==='confirm'){if(req.proof!=='one'||fixture.denied||fixture.prepared.reported!==hass.states[fan].last_updated)throw Error('refused');fixture.accepted++;fixture.update('on','2026-01-01T10:01:00Z',55,'submitted');return {status:'submitted',context:'submitted'};}
    throw Error('unexpected '+req.type);
   }};
   fixture.update=(state,stamp,pct,context='external')=>{hass.states={...hass.states,[fan]:{...hass.states[fan],state,last_updated:stamp,context:{id:context},attributes:{...hass.states[fan].attributes,percentage:pct}}};host.hass={...hass};};
   document.addEventListener('hass-more-info',event=>fixture.originals.push(event.detail.entityId));host.hass=hass;
  });
  const panel=page.locator('ps-zone-action').first();await panel.getByRole('button',{name:/^Testzone(?:\s|$)/}).click();
  const card=panel.locator('ps-zone-action[data-ps-device-kind="fan"]'),on=card.getByRole('button',{name:'Einschalten prüfen',exact:true}),off=card.getByRole('button',{name:'Ausschalten prüfen',exact:true});await on.waitFor();
  const original=card.getByRole('button',{name:'Entitätsdetails: Testlüfter',exact:true});await original.waitFor();const before=await page.evaluate(()=>fixture.calls.length);
  await original.click();assert.deepEqual(await page.evaluate(()=>fixture.originals),['fan.demo']);assert.equal(await page.evaluate(()=>fixture.calls.length),before);
  await on.click();const confirm=card.getByRole('button',{name:'Jetzt bestätigen',exact:true});await confirm.waitFor();assert.equal(await page.evaluate(()=>fixture.accepted),0);await confirm.click();
  await card.getByText('Ein · 55 % Drehzahl',{exact:true}).waitFor();await off.waitFor();assert.equal(await page.evaluate(()=>fixture.accepted),1);
  await off.click();await confirm.waitFor();const stale=await confirm.elementHandle();await page.evaluate(()=>fixture.update('on','2026-01-01T10:02:00Z',60));
  await card.evaluate(el=>new Promise((resolve,reject)=>{let end=Date.now()+2500;const wait=()=>el.ha.states['fan.demo']?.attributes?.percentage===60?resolve():Date.now()>end?reject(Error('fan state not updated')):setTimeout(wait,10);wait();}));
  await stale.evaluate(el=>el.click());await card.getByText(/Zuordnung, Zustand oder Freigabe geändert/).waitFor();assert.equal(await page.evaluate(()=>fixture.calls.filter(req=>req.type.endsWith('/confirm')).length),1);
  await page.evaluate(()=>fixture.denied=true);await card.getByRole('button',{name:'Zustand neu lesen',exact:true}).click();await card.getByText('Nur lesen.',{exact:true}).waitFor();assert.equal(await off.count(),0);assert.equal(await card.getByRole('slider').count(),0);
  assert.equal(await page.evaluate(()=>fixture.calls.filter(req=>req.type==='call_service'||req.type.endsWith('/parameter')).length),0);
  console.log(width+': actual native fan card original event, exact native confirmation, read-only reported speed and stale/denied no write');await page.close();
 }}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
