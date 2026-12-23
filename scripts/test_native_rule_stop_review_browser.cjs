'use strict';
// Actual native and packaged module, isolated state/authority fixture, no HA device.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:720}});
  await page.route('http://stop-review.test/**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='stop-review.test',r=>r.abort());await page.goto('http://stop-review.test/');
  await page.addScriptTag({path:path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js')});
  const host=page.locator('ps-zone-action');await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.demo',rule='automation.demo',condition='binary_sensor.allowed',revision='a'.repeat(64);
   el.ha={user:{id:'fixture',is_admin:true},states:{[rule]:{state:'on'},[condition]:{state:'off',attributes:{friendly_name:'Türkontakt'}}},entities:{},connection:Object.assign(new EventTarget(),{connected:true})};
   el.rulesAnchor=anchor;el.offline=false;window.reads=[];window.report={anchor,rule,revision,condition,coverage:'retained_qualified_only',status:'observed',qualified:2,blocked:1,passed:1,oldest:'2026-01-02T10:00:00Z'};
   el.call=(operation,args)=>new Promise(resolve=>window.reads.push({operation,args,resolve}));
   const node=document.createElement('section');node.dataset.testRule='';el.shadowRoot.append(node);
   el.mountRuleStopReview(anchor,{entity:rule,stop_review:{condition,revision}},node,el.seq);
  },app);
  const button=host.getByRole('button',{name:'Stoppgründe prüfen',exact:true});
  assert.equal(await page.evaluate(()=>reads.length),0);
  if(app){assert.equal(await button.count(),0);await page.close();continue;}
  await button.click();assert.equal(await button.isDisabled(),true);
  await page.evaluate(()=>reads[0].resolve(report));
  const text=host.getByText(/Türkontakt: 1 blockiert · 1 Bedingung erfüllt/);await text.waitFor();
  assert.deepEqual(await page.evaluate(()=>reads.map(r=>[r.operation,r.args])),[['rule_stop_review',{anchor:'binary_sensor.demo',rule:'automation.demo',revision:'a'.repeat(64)}]]);
  assert.match(await text.textContent(),/keine vollständige Laufstatistik/);
  await button.click();await page.evaluate(()=>{const el=document.querySelector('ps-zone-action');el.shadowRoot.querySelector('[data-test-rule]').hidden=true;});
  await page.waitForFunction(()=>!document.querySelector('ps-zone-action').ruleStopReviewActive);await page.evaluate(()=>reads[1].resolve(report));
  await page.evaluate(()=>{document.querySelector('ps-zone-action').shadowRoot.querySelector('[data-test-rule]').hidden=false;});assert.equal(await text.count(),0);
  await button.click();await page.evaluate(()=>{const el=document.querySelector('ps-zone-action');el.ha.user.is_admin=false;el.ruleStopReviewActive.sync();reads[2].resolve(report);});
  await page.waitForFunction(()=>!document.querySelector('ps-zone-action').ruleStopReviewActive);assert.equal(await text.count(),0);
  await button.click();assert.equal(await page.evaluate(()=>reads.length),3);
  await page.evaluate(()=>document.querySelector('ps-zone-action').ha.user.is_admin=true);await button.click();
  await page.evaluate(()=>{const el=document.querySelector('ps-zone-action');el.ha.states['automation.demo']={state:'on'};el.ruleStopReviewActive.sync();reads[3].resolve(report);});
  await page.waitForFunction(()=>!document.querySelector('ps-zone-action').ruleStopReviewActive);assert.equal(await text.count(),0);
  assert.equal(await page.evaluate(()=>reads.length),4);console.log(width+': actual native rule control, one deliberate read, stale hide/role/rule state discarded; no auto calls');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
