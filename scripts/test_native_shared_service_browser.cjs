'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.route('http://shared-service.test/**',r=>r.request().url().endsWith('/')?
     r.fulfill({contentType:'text/html',body:'<main></main>'}):r.abort());
   await page.goto('http://shared-service.test/');
   await page.addScriptTag({path:path.join(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
   await page.evaluate(()=>{
    const panel=document.createElement('ps-zone-action');panel.start=()=>{};panel.syncNativeAppearance=()=>{};
    document.querySelector('main').append(panel);
    const connection=Object.assign(new EventTarget(),{connected:true});
    const a='binary_sensor.a',b='binary_sensor.b',c='binary_sensor.c';
    const ids=['media_player.move','media_player.twin','vacuum.serving'];
    const state=id=>({entity_id:id,state:id.startsWith('vacuum')?'docked':'idle',attributes:{friendly_name:'Same Name'}});
    const states=Object.fromEntries([...ids,'media_player.foreign'].map(id=>[id,state(id)]));
    window.calls=[];window.opened=[];window.panel=panel;window.defer=false;window.block=false;
    const scoped=anchor=>({zone:anchor,presence:'unknown',members:[],vacuums:[],covers:[],thermostats:[],scenes:[],subrooms:[],readings:[],sensors:{items:[],truncated:false},
      label_membership:{truncated:false,items:anchor===c||window.block?[]:[...ids,'media_player.missing'].map(entity=>({entity,label_ids:[anchor===a?'a':'b'],relation:'shared_service'}))}});
    panel.ha={user:{id:'fixture',is_admin:false},connection,states,callWS:async req=>{
      calls.push(req);
      if(req.type.endsWith('/workspace')){
       if(window.defer){window.defer=false;return await new Promise(resolve=>window.reply=()=>resolve(scoped(req.anchor)));}
       return scoped(req.anchor);
      }
      if(req.type.endsWith('/zone_activity'))return {zone:req.anchor,events:[]};
      throw Error('unapproved '+req.type);
    }};
    window.addEventListener('hass-more-info',event=>opened.push(event.detail.entityId));
    panel.workspace=true;window.goto=async anchor=>{panel.anchor=anchor;panel.room=null;await panel.showWorkspace();};
    window.goto(a);
   });
   const group=page.getByRole('region',{name:'In mehreren Zonen genutzt'});
   const button=id=>group.getByRole('button',{name:'Original-Entität öffnen: '+id,exact:true});
   await group.waitFor();
   assert.equal(await page.locator('[data-ps-shared-service="media_player.missing"]').count(),0);
   assert.equal(await button('media_player.foreign').count(),0);
   assert.equal(await group.getByRole('button').count(),3);
   const refresh=await page.evaluate(async()=>{
    const cards=[...panel.shadowRoot.querySelectorAll('[data-ps-shared-service]')];
    const names=cards.map(card=>card.querySelector('h3 span:last-child'));
    const records=[];const observer=new MutationObserver(changes=>records.push(...changes));
    names.forEach(node=>observer.observe(node,{childList:true,characterData:true,subtree:true}));
    const n=calls.length;
    for(let i=0;i<20;i++)panel.hass={...panel.ha,states:{...panel.ha.states,['sensor.unrelated']:{state:String(i)}}};
    await Promise.resolve(); records.push(...observer.takeRecords());const unchanged=records.length;
    records.length=0;const id='media_player.move';const existing=panel.ha.states[id];
    panel.hass={...panel.ha,states:{...panel.ha.states,[id]:{...existing,attributes:{...existing.attributes,friendly_name:'Changed Name'}}}};
    await Promise.resolve();records.push(...observer.takeRecords());const changed=records.length;
    const result={unchanged,changed,names:names.map(node=>node.textContent),reads:calls.length-n};observer.disconnect();
    panel.hass={...panel.ha,states:{...panel.ha.states,[id]:existing}};return result;
   });
   console.log('shared service name refresh '+width+': '+JSON.stringify(refresh));
   assert.deepEqual(refresh.names,['Changed Name','Same Name','Same Name']);assert.equal(refresh.reads,0);
   assert.equal(refresh.unchanged,0);assert.equal(refresh.changed,1);
   await button('media_player.move').click();
   await page.waitForFunction(()=>opened.length===1);
   await button('media_player.twin').click();
   await page.waitForFunction(()=>opened.length===2);
   await page.evaluate(()=>goto('binary_sensor.b'));
   await button('media_player.move').waitFor();
   await button('media_player.move').click();
   await page.waitForFunction(()=>opened.length===3);
   await button('vacuum.serving').click();
   await page.waitForFunction(()=>opened.length===4);
   assert.deepEqual(await page.evaluate(()=>opened),['media_player.move','media_player.twin','media_player.move','vacuum.serving']);
   // Withdrawal during the explicit fresh scoped request must not open.
   await page.evaluate(()=>{window.defer=true;window.reply=null;});
   await button('media_player.move').click();
   await page.waitForFunction(()=>typeof reply==='function');
   await page.evaluate(()=>{window.block=true;reply();});
   assert.equal(await page.locator('[data-ps-shared-service="media_player.move"]').count(),0);
   assert.equal(await page.evaluate(()=>opened.length),4);
   // Late response in a different view cannot open a stale original card.
   await page.evaluate(async()=>{window.block=false;await goto('binary_sensor.b');window.defer=true;window.reply=null;});
   await button('media_player.move').click();
   await page.waitForFunction(()=>typeof reply==='function');
   await page.evaluate(async()=>{let finish=reply;await goto('binary_sensor.c');finish();});
   assert.equal(await group.count(),0);
   assert.equal(await page.evaluate(()=>opened.length),4);
   assert.equal(await page.evaluate(()=>calls.every(req=>/\/(workspace|zone_activity)$/.test(req.type)&&req.anchor)),true);
   assert.equal(await page.evaluate(()=>calls.some(req=>req.type.includes('control')||req.type.includes('command')||req.type.includes('service'))),false);
   // Same native entity cannot show up as an app-shell approximation.
   await page.evaluate(async()=>{panel.dataset.pilotAppShell='true';await goto('binary_sensor.a');});
   assert.equal(await group.count(),0);
   await page.close();
   console.log('PASS native shared service '+width+': two zones, exact original IDs, no commands, stale/unreadable/foreign hidden');
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
