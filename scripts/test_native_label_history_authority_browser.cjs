'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 let failures=0;
 try{for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:844}});page.setDefaultTimeout(7500);
  try{
   const origin='https://native-label-history.fixture',anchor='binary_sensor.anchor';
   await page.route(origin+'/**',req=>req.fulfill({contentType:'text/html',body:'<ha-sidebar><a href="/pilotsuite-zone">PilotSuite</a></ha-sidebar><ps-zone-action></ps-zone-action>'}));
   await page.route(url=>url.hostname!=='native-label-history.fixture',r=>r.abort());await page.goto(origin+'/pilotsuite-zone');
   await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
   await page.evaluate(anchor=>{
    const panel=document.querySelector('ps-zone-action'),connection=Object.assign(new EventTarget(),{connected:true});window.panel=panel;window.calls=[];
    panel.hass={connection,user:{id:'fixture',is_admin:true},states:{},panels:{'pilotsuite-zone':{title:'PilotSuite'}},async callWS(req){
     calls.push(req);if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Testzone',members:[{entity:'light.known',name:'Testlampe'}],label_membership:{truncated:false,items:[{entity:'light.known',label_ids:['zone_tag']}]}}:{zones:[{anchor,name:'Testzone',state:'off'}]};
     throw Error('unexpected '+JSON.stringify(req));
    }};
    window.originalConnection=connection;window.originalDocument=document;window.role=admin=>panel.hass={...panel.ha,user:{id:'fixture',is_admin:admin}};
   },anchor);
   const panel=page.locator('ps-zone-action'),nav=panel.getByRole('navigation',{name:'PilotSuite',exact:true});
   await nav.waitFor();await panel.evaluate((el,anchor)=>el.showNativeZoneEditor(anchor),anchor);
   const editor=nav.getByRole('button',{name:'Geräte verwalten',exact:true}),label=nav.getByRole('button',{name:'Labels verwalten',exact:true});
   const heading=panel.getByRole('heading',{name:'Geräte verwalten',level:1,exact:true}),labelsHeading=panel.getByRole('heading',{name:'Labels verwalten',exact:true});
   await heading.waitFor();await label.click();await labelsHeading.waitFor();
   assert.equal(await label.getAttribute('aria-pressed'),'true');
   assert.equal(await page.evaluate(()=>history.state.psNativeHostZone.section),'labels');
   await editor.click();await heading.waitFor();assert.equal(await editor.getAttribute('aria-pressed'),'true');
   const before=await page.evaluate(()=>calls.length),length=await page.evaluate(()=>history.length);
   await page.evaluate(()=>role(false));await page.goBack();
   await heading.waitFor();
   const actual=await page.evaluate(()=>({view:panel.nativeView,section:panel.nativeSection,stored:history.state.psNativeHostZone.section,admin:panel.ha.user.is_admin,actor:panel.ha.user.id,connection:panel.ha.connection===originalConnection,document:document===originalDocument,reads:calls.length,history:history.length}));
   console.log(width+'px same-actor revoked Back '+JSON.stringify({...actual,pressed:await editor.getAttribute('aria-pressed'),labels:await label.count()}));
   assert.equal(await editor.getAttribute('aria-pressed'),'true','visible Geräte view has its canonical current navigation');
   assert.equal(actual.section,null,'revoked prior Labels history must normalize active section');
   assert.equal(actual.stored,undefined,'withdrawn Labels history entry no longer carries privileged destination');
   assert.equal(actual.view,'editor');assert.equal(actual.admin,false);assert.equal(actual.actor,'fixture');assert(actual.connection&&actual.document);
   assert.equal(await label.count(),0);assert.equal(await labelsHeading.count(),0);assert.equal(actual.reads,before);assert.equal(actual.history,length);assert.equal(page.url(),origin+'/pilotsuite-zone');
   await panel.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}).click();
   const members=panel.getByRole('region',{name:'Entitäten und Zonen-Tags'});await members.waitFor();
   assert.deepEqual(await page.evaluate(before=>calls.slice(before),before),[{type:'pilotsuite_single_action/workspace',anchor}]);
   assert.equal(await members.getByRole('button',{name:'Native Tag-Zuordnung prüfen'}).count(),0,'reader cannot access admin write');
   await page.evaluate(()=>role(true));assert.equal(await labelsHeading.count(),0,'role restoration never revives older label view/draft automatically');
   await page.goForward();await page.goBack();await heading.waitFor();
   assert.equal(await labelsHeading.count(),0,'traversing normalized history after role restoration does not reopen withdrawn Labels');
   assert.equal(await page.evaluate(()=>history.state.psNativeHostZone.section),undefined);
   assert.equal(await page.evaluate(()=>calls.length),before+1);assert.equal(await page.evaluate(()=>originalDocument===document&&originalConnection===panel.ha.connection),true);
   console.log(width+'px PASS one passive Back, one deliberate read, zero write or role replay');
  }catch(error){failures++;console.error(width+'px FAIL',error);}
  finally{await page.close();}
 }}finally{await browser.close();}
 if(failures)process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
