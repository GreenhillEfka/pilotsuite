'use strict';
// Actual native Mini custom element, synthetic permission and command service.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const app of [false,true])for(const width of [320,1280]){
   const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
   const assets={'brain-v7.js':app?'brain-v7.js':'native_brain.js','brain-scene-v5.js':app?'brain-scene-v5.js':'shared_brain_scene.js'};
   const page=await browser.newPage({viewport:{width,height:820}});
   await page.route('http://mini-control.fixture/**',route=>{
    const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
    return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):
      route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
   });
   await page.route(url=>url.hostname!=='mini-control.fixture',route=>route.abort());
   await page.goto('http://mini-control.fixture/');
   await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
   const host=page.locator('ps-zone-action');
   await host.evaluate(el=>{
    const anchor='binary_sensor.test_zone',light='light.fixture',outlet='switch.fixture_outlet';
    const items=[{entity:light,name:'Beleuchtung für den Durchgang hinter dem Eingang zur Arbeitszimmergalerie'},{entity:outlet,name:'Fixturesteckdose'}];
    const states=Object.fromEntries(items.map(row=>[row.entity,{entity_id:row.entity,state:row.entity===light?'off':'on',
      context:{id:'base-'+row.entity},last_updated:'2026-01-03T10:00:00+00:00',attributes:{friendly_name:row.name,device_class:row.entity===outlet?'outlet':undefined}}]));
    const connection=Object.assign(new EventTarget(),{connected:true});window.fixtureCalls=[];window.revoked=false;window.originals=[];document.addEventListener('hass-more-info',e=>originals.push(e.detail.entityId));let pending=null,serial=0;
    const facade={connection,user:{id:'fixture',is_admin:true},states,callWS:async req=>{
      fixtureCalls.push(req);
      if(req.type.endsWith('/workspace')){
        if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
        if(req.anchor!==anchor)throw Error('wrong anchor');
        return {zone:'Testzone',presence:'off',sensors:{items:[]},members:items,device_scope:{devices:items.map(row=>({id:row.entity,name:row.name,entities:[row.entity]}))}};
      }
      if(req.type.endsWith('/brain_topology'))return {rules:[]};
      if(req.type.endsWith('/inspect')){
        const row=items.find(item=>item.entity===req.entity),sample=states[req.entity];
        if(req.anchor!==anchor||!row)throw Error('wrong entity');
        return {entity:row.entity,zone:'Testzone',name:row.name,value:sample.state,reported:sample.last_updated,revision:'rev-'+row.entity,context:sample.context.id,actions:['turn_on','turn_off']};
      }
      if(req.type.endsWith('/preview')){
        const sample=states[req.entity];
        if(revoked)throw Object.assign(Error('revoked'),{code:'refused'});
        if(req.anchor!==anchor||!sample||req.revision!=='rev-'+req.entity||req.reported!==sample.last_updated||pending)throw Error('wrong scope/revision');
        pending={...req,proof:'proof-'+(++serial)};return {proof:pending.proof};
      }
      if(req.type.endsWith('/confirm')){
        if(!pending||req.proof!==pending.proof)throw Error('wrong proof');
        const {entity,action}=pending;pending=null;
        const sample=states[entity],context='command-'+serial;
        states[entity]={...sample,state:action==='turn_on'?'on':'off',context:{id:context},last_updated:'2026-01-03T10:00:0'+serial+'+00:00'};
        el.hass={...facade,states:{...states}};
        return {status:'submitted',context};
      }
      throw Error('Unsupported fixture operation');
    }};
    el.hass=facade;el.openView('zones',{anchor});
   });
   const regular=host.locator('[data-ps-device-card][data-ps-device-kind=light]').first();
   const regularDetails=regular.getByRole('button',{name:'Entitätsdetails: Beleuchtung für den Durchgang hinter dem Eingang zur Arbeitszimmergalerie',exact:true});await regularDetails.waitFor();
   // The ordinary zone card is independently state-subscribed. Retain its
   // exact instance before the Mini mounts another card for the same light.
   await regular.evaluate(el=>window.fixtureRegularLight=el);
   const regularSettled=command=>page.waitForFunction(command=>{
     const el=window.fixtureRegularLight,tile=el?.deviceTile;
     return el?.isConnected&&tile?.current&&!tile.dirty&&!tile.blocked&&
       el.shadowRoot.querySelector('[data-device-command="'+command+'"]')!==null;
   },command);
   await regularSettled('turn_on');
   const beforeRegular=await page.evaluate(()=>fixtureCalls.length);await regularDetails.click();
   assert.equal(await page.evaluate(()=>originals.at(-1)),'light.fixture');
   assert.equal(await page.evaluate(()=>fixtureCalls.length),beforeRegular);assert.equal(browser.contexts().flatMap(c=>c.pages()).length,1);
   const mini=host.locator('[data-ps-mini-brain]');if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
   await mini.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
   const count=()=>page.evaluate(()=>fixtureCalls.filter(req=>req.type.endsWith('/confirm')).length);
   const reads=()=>page.evaluate(()=>fixtureCalls.filter(req=>req.type.endsWith('/preview')).length);
   const list=mini.locator('.brain-zone-device-index');await list.locator('summary').first().click();
   for(const [name,action] of [['Beleuchtung für den Durchgang hinter dem Eingang zur Arbeitszimmergalerie','Einschalten'],['Fixturesteckdose','Ausschalten']]){
    const device=list.locator('.brain-scoped-device').filter({hasText:name});
    await device.locator('summary').click();await device.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
    const card=mini.locator('.brain-device-controls ps-zone-action');
    const button=card.getByRole('button',{name:action,exact:true});await button.waitFor();
    const before=await count();assert.equal(await reads(),before);assert.equal(await card.count(),1);
    assert.equal(await card.getAttribute('data-ps-device-kind'),name==='Beleuchtung für den Durchgang hinter dem Eingang zur Arbeitszimmergalerie'?'light':'outlet');
    const key=name==='Beleuchtung für den Durchgang hinter dem Eingang zur Arbeitszimmergalerie'?'light.fixture':'switch.fixture_outlet';
    const requestCount=await page.evaluate(()=>fixtureCalls.length);
    await mini.locator('[data-brain-key="'+key+'"]').click();
    assert.equal(await page.evaluate(()=>originals.at(-1)),key);
    assert.equal(await page.evaluate(()=>fixtureCalls.length),requestCount);
    assert.equal(browser.contexts().flatMap(c=>c.pages()).length,1);
    await button.press('Enter');
    const reverse=card.getByRole('button',{name:action==='Einschalten'?'Ausschalten':'Einschalten',exact:true});
    await reverse.waitFor();
    const title=card.getByRole('heading',{name,exact:true});
    const box=await title.boundingBox();
    assert(box.x>=0&&box.x+box.width<=width,'full original name fits its card');
    const readback=card.locator('.device-state');
    assert.equal(await readback.evaluate(el=>el.getRootNode().activeElement===el),true,
      'keyboard reaches the verified device-state badge, not another switching command');
    await page.keyboard.press('Enter');
    assert.equal(await count(),before+1,'held Enter on the readback never toggles twice');
    await page.keyboard.press('Tab');
    assert.equal(await reverse.evaluate(el=>el.getRootNode().activeElement===el),true,
      'the next deliberate action is a keyboard step away');
    assert.equal(await count(),before+1);
    // The light command also invalidates the independent ordinary card. Its
    // scheduled authorized inspection must finish before measuring zero reads
    // from the next original-dialog click. Do not ignore any request in that
    // click's assertion and do not weaken the exact command counts below.
    if(name==='Beleuchtung für den Durchgang hinter dem Eingang zur Arbeitszimmergalerie')await regularSettled('turn_off');
    if(name==='Fixturesteckdose'){
      await page.evaluate(()=>window.revoked=true);await card.getByRole('button',{name:'Einschalten',exact:true}).press('Enter');
      await card.getByText('Schalten derzeit nicht möglich.',{exact:false}).waitFor();assert.equal(await count(),before+1);
      assert.equal(await readback.evaluate(el=>el.getRootNode().activeElement===el),true);
    }
    await mini.locator('.native-brain-crumbs').getByRole('button',{name:'Testzone',exact:true}).click();
    await mini.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
   }
   assert.equal(await count(),2);assert.equal(await reads(),3);
   assert.equal(await page.evaluate(()=>fixtureCalls.filter(req=>req.type==='call_service').length),0);
   console.log((app?'packaged App renderer ': 'native ')+width+': Mini exact light/outlet one deliberate command each; revoked denied, no direct service');await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
