'use strict';
// Synthetic browser scope; real shared Mini read gate, original finder, exact
// direct-device proof, and existing open callback. No physical Home Assistant.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:720}});
  await page.route('http://device-shortcuts.test/**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='device-shortcuts.test',r=>r.abort());await page.goto('http://device-shortcuts.test/');
  await page.addScriptTag({path:path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js')});
  const host=page.locator('ps-zone-action');await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';const anchor='binary_sensor.demo',oid='a'.repeat(32);
   const ids=['light.first','light.second','light.foreign','light.duplicate'];
   const rows=ids.map((entity,i)=>({entity,name:'Lamp '+(i+1)}));
   const claims=ids.map((entity,i)=>({entity,registry_id:String(i+1).repeat(32),device_id:String(i+5).repeat(32),label_id:'zone'}));
   const data={zone:'Demo',visual_id:'registry:'+oid,visual_instance_id:'c'.repeat(64),members:rows,sensors:{truncated:false,items:[]},
    label_membership:{truncated:false,items:ids.map((entity,i)=>({entity,relation:i===2?'shared_assignment':'assignment',label_ids:['zone']}))}};
   const scope={...data,device_scope:{devices:claims.map(row=>({id:row.device_id,entities:[row.entity]})),standalone:[],
     device_original_identities:{schema:'pilotsuite/device-original-identities/1',anchor,owner_registry_id:oid,items:[...claims,claims[3]]}}};
   const states=Object.fromEntries(ids.map(entity=>[entity,{entity_id:entity,state:'on',attributes:{}}]));
   const registry=Object.fromEntries([[anchor,{entity_id:anchor,id:oid,labels:['habitus_zone','zone']}],...claims.map(row=>[row.entity,
     {entity_id:row.entity,id:row.registry_id,device_id:row.device_id,labels:['zone']}])]);
   const connection=Object.assign(new EventTarget(),{connected:true});let watch=null;
   const ha={user:{id:'fixture',is_admin:true},states,connection,panelContract:{mode:'native',legacy:false},
     ...(app?{watchNativeBrainScope:invalidate=>{let live=true;watch=()=>{live=false;invalidate();};return {ready:Promise.resolve(true),current:()=>live,stop:()=>{live=false;}};}}:{entities:registry})};
   el.ha=ha;el.offline=false;el.anchor=anchor;el.draw('Demo','');
   window.reads=[];window.opens=[];el.call=async(...args)=>{reads.push(args);return scope;};
   const shared=el.zoneBrainReadScope(anchor,el.seq),section=document.createElement('section'),grid=document.createElement('div'),heading=document.createElement('h2');
   section.append(heading,grid);el.shadowRoot.append(section);
   const original=document.createElement('div');original.textContent='Existing first card';original.dataset.fixtureCard='';grid.append(original);
   let receipt=null;const listeners=new Set();const publish=value=>{receipt=value;for(const listener of listeners)listener();};
   shared.onInvalidate(()=>publish(null));
   el.mountWorkspaceDeviceFinder(section,'Licht',rows,row=>{opens.push(row.entity);
    const card=row.entity===ids[0]?original:document.createElement('div');if(card!==original){card.dataset.fixtureCard='';card.textContent='Normal queued card';grid.append(card);}card.tabIndex=-1;card.focus();
   },{data,anchor,seq:el.seq,receipt:{get:()=>receipt,listen:callback=>listeners.add(callback)}});
   window.receiveMini=async()=>{const authority=el.brainOriginalAuthority(el.seq);let dense=null;const value=await shared.readDeviceScope('mini',{retryRegistry:true,onDenseReceipt:ready=>dense=ready});
      publish({scope:value,current:()=>authority()&&shared.current()&&dense?.()===true});};
   window.revoke=()=>{if(app)watch();else {el.nativeZoneMenuRegistry=(el.nativeZoneMenuRegistry??0)+1;section.querySelector('details').syncShortcutScope();}};
   window.restore=()=>{section.querySelector('details').syncShortcutScope();};
   window.changeRole=admin=>{ha.user={id:'fixture',is_admin:admin};section.querySelector('details').syncShortcutScope();};
   window.changeZone=zone=>{el.anchor=zone;section.querySelector('details').syncShortcutScope();};
   window.replaceSocket=()=>{ha.connection=Object.assign(new EventTarget(),{connected:true});section.querySelector('details').syncShortcutScope();};
   window.sameCard=()=>grid.firstElementChild===original;
   window.changeState=()=>{ha.states={...ha.states,[ids[0]]:{...ha.states[ids[0]],state:'off'}};section.querySelector('details').syncShortcutScope();};
   window.storageBefore=JSON.stringify({...localStorage});
   window.currentFocus=()=>el.shadowRoot.activeElement?.textContent;
  },app);
  const finder=host.locator('.ps-device-finder');await finder.locator('summary').click();await finder.locator('input').fill('Lamp');
  assert.equal(await finder.locator('[data-ps-device-shortcut-pin]').count(),0);
  await page.evaluate(()=>receiveMini());assert.equal(await finder.locator('[data-ps-device-shortcut-pin]').count(),2);
  const first=finder.getByRole('button',{name:'Lamp 1 für diese Ansicht anheften oder lösen'});
  const second=finder.getByRole('button',{name:'Lamp 2 für diese Ansicht anheften oder lösen'});
  await first.focus();await first.press('Space');await second.click();
  const pins=finder.locator('[data-ps-device-shortcuts]');assert.equal(await pins.locator('li').count(),2);
  await page.evaluate(()=>changeState());assert.equal(await pins.locator('li').count(),2);
  await pins.getByRole('button',{name:'Lamp 1',exact:true}).click();assert.equal(await page.evaluate(()=>currentFocus()),'Existing first card');
  await pins.getByRole('button',{name:'Lamp 2',exact:true}).click();assert.equal(await page.evaluate(()=>currentFocus()),'Normal queued card');
  assert.equal(await page.evaluate(()=>sameCard()),true);assert.deepEqual(await page.evaluate(()=>opens),['light.first','light.second']);
  assert.equal(await page.evaluate(()=>reads.length),1);assert.equal(await page.evaluate(()=>JSON.stringify({...localStorage})===storageBefore),true);
  await pins.getByRole('button',{name:'Sprungmarken zurücksetzen'}).click();assert.equal(await pins.locator('li').count(),0);
  await first.click();assert.equal(await pins.locator('li').count(),1);
  await page.evaluate(()=>{window.oldPin=document.querySelector('ps-zone-action').shadowRoot.querySelector('[data-ps-device-shortcuts] li button');revoke();});
  assert.equal(await pins.isVisible(),false);assert.equal(await finder.locator('[data-ps-device-shortcut-pin]').count(),0);
  await page.evaluate(()=>{restore();oldPin.click();});assert.equal(await pins.isVisible(),false);assert.equal(await page.evaluate(()=>opens.length),2);
  assert.equal(await page.evaluate(()=>reads.length),1);
  // Only a new deliberate normal Mini receipt can offer fresh shortcuts.
  await page.evaluate(()=>receiveMini());await first.click();assert.equal(await pins.locator('li').count(),1);
  await page.evaluate(()=>changeRole(false));assert.equal(await pins.isVisible(),false);
  await page.evaluate(()=>changeRole(true));assert.equal(await pins.isVisible(),false);
  await page.evaluate(()=>receiveMini());await first.click();
  await page.evaluate(()=>changeZone('binary_sensor.foreign'));assert.equal(await pins.isVisible(),false);
  await page.evaluate(()=>changeZone('binary_sensor.demo'));await finder.locator('input').fill('Lamp 1');assert.equal(await pins.isVisible(),false);assert.equal(await finder.locator('[data-ps-device-shortcut-pin]').count(),0);
  await page.evaluate(()=>receiveMini());await first.click();
  await page.evaluate(()=>replaceSocket());assert.equal(await pins.isVisible(),false);
  assert.equal(await page.evaluate(()=>reads.length),4);assert.equal(await page.evaluate(()=>opens.length),2);
  assert.equal(await page.evaluate(()=>sameCard()),true);assert.equal(await page.evaluate(()=>JSON.stringify({...localStorage})===storageBefore),true);
  assert.ok(await finder.evaluate(node=>node.getBoundingClientRect().right<=innerWidth&&node.scrollWidth<=node.clientWidth+1));
  console.log(width+': '+(app?'App':'Native')+' exact two eligible finder rows, existing mounted/queued callback, keyboard/reset/focus, no extra read/storage, stale revoke');
  await page.close();
 }
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
