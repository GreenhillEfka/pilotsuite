'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const [width,admin] of [[1280,true],[320,true],[320,false]]){
   const page=await browser.newPage({viewport:{width,height:844}});
   page.setDefaultTimeout(8000);
   const origin='https://native-editor.test';
   await page.route(origin+'/**',req=>req.fulfill({contentType:'text/html',body:'<ha-sidebar><a href="/pilotsuite-zone">PilotSuite</a></ha-sidebar><ps-zone-action></ps-zone-action>'}));
   const init=admin=>{
    const panel=document.querySelector('ps-zone-action');
    window.calls=[];
    panel.hass={user:{id:'fixture',is_admin:admin},panels:{'pilotsuite-zone':{title:'PilotSuite'}},
     connection:Object.assign(new EventTarget(),{connected:true}),states:{},
     callWS:async req=>{
      window.calls.push(req);
      if(req.type.endsWith('/workspace')){
       if(req.anchor)return {zone:req.anchor.endsWith('first')?'Erste Zone':'Andere Zone',presence:'unknown',
        members:[{name:'Bekannte Lampe',entity:'light.known'}],zone_membership_review:{
         schema:'pilotsuite/zone-membership-review/1',anchor:req.anchor,candidates:[
          {name:'Andere Lampe',entity:'light.other',labels:[{id:'energy',name:'Energie'}]}]}};
       return {zones:[{name:'Erste Zone',anchor:'binary_sensor.first',state:'on'},
        {name:'Andere Zone',anchor:'binary_sensor.other',state:'off'}]};
      }
      throw Error('unexpected '+JSON.stringify(req));
     }};
   };
   const open=async()=>{
    await page.goto(origin+'/pilotsuite-zone');
    await page.addScriptTag({path:path.join(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
    await page.evaluate(init,admin);
   };
   await open();
   const house=page.locator('ha-sidebar a');
   assert.equal(await house.count(),1);
   const panel=page.locator('ps-zone-action');
   await panel.getByRole('button',{name:/^Erste Zone(?:\s|$)/}).click();
   await panel.getByRole('heading',{name:'Erste Zone',exact:true}).waitFor();
   const nav=panel.getByRole('navigation',{name:'PilotSuite',exact:true});
   const items=await nav.getByRole('button').allTextContents();
   assert.equal(items.indexOf('Zonen-Editor')+1,items.indexOf('Einstellungen'));
   assert.equal(items.filter(name=>name==='Zonen-Editor').length,1);
   const editor=nav.getByRole('button',{name:'Zonen-Editor',exact:true});
   const callCount=()=>page.evaluate(()=>window.calls.length);
   const before=await callCount();
   await editor.click();
   await panel.getByRole('heading',{name:'Zonen-Editor',exact:true}).waitFor();
   assert.equal(await callCount(),before,'opening the menu performs no Home Assistant request');
   assert.equal(await editor.getAttribute('aria-pressed'),'true');
   assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
   const labels=panel.getByRole('link',{name:'Tags in Home Assistant verwalten',exact:true});
   assert.equal(await labels.count(),admin?1:0);
   if(admin)assert.equal(await labels.getAttribute('href'),'/config/labels');
   assert.equal(await panel.getByRole('link',{name:'Tags an Home-Assistant-Entitäten zuweisen',exact:true}).count(),admin?1:0);
   await panel.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}).click();
   const members=panel.getByRole('region',{name:'Entitäten und Zonen-Tags'});
   await members.waitFor();
   assert.equal(await members.getByRole('combobox',{name:'Nach vorhandenem HA-Tag filtern'}).count(),admin?1:0);
   assert.equal(await callCount(),before+1);
   const req=await page.evaluate(()=>window.calls.at(-1));
   assert.equal(req.anchor,'binary_sensor.first');
   assert.equal(req.include_zone_membership_review,admin?true:undefined);
   await panel.getByRole('button',{name:'Andere Zone auswählen',exact:true}).click();
   await panel.getByRole('button',{name:'Andere Zone',exact:true}).click();
   await members.waitFor();
   assert.equal(await page.evaluate(()=>window.calls.at(-1).anchor),'binary_sensor.other');
   assert.equal(await page.evaluate(()=>window.calls.some(req=>!req.type.endsWith('/workspace'))),false);
   await page.goBack();
   await panel.getByRole('heading',{name:'Zonen-Editor',exact:true}).waitFor();
   assert.equal(await members.count(),0,'history restores only the passive editor context');
   await page.goBack();
   await panel.getByRole('heading',{name:'Erste Zone',exact:true}).waitFor();
   await panel.evaluate(el=>el.showNativeSettings('binary_sensor.other'));
   await panel.getByText('Zone: Andere Zone · Entitäten, Tags und vorhandene Lichtautomatik.',{exact:true}).waitFor();
   const beforeSettings=await callCount();
   await editor.click();
   assert.equal(await callCount(),beforeSettings);
   await panel.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}).click();
   await members.waitFor();
   assert.equal(await page.evaluate(()=>window.calls.at(-1).anchor),'binary_sensor.other','editor inherits current Settings zone, not stale overview selection');
   console.log(width+'px admin='+admin+': one PilotSuite entry, passive editor, correct scoped read, native label permissions, Browser Back');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
