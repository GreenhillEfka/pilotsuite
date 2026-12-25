'use strict';
// Synthetic cold-cache scope; actual pre-primary feature handles and Mini
// read gate, actual shortcut finder, no Home Assistant queries by pinning.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:720}});
  await page.route('http://device-shortcut-primary.test/**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='device-shortcut-primary.test',r=>r.abort());await page.goto('http://device-shortcut-primary.test/');
  await page.addScriptTag({path:path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js')});
  const host=page.locator('ps-zone-action');await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';const anchor='binary_sensor.demo',oid='a'.repeat(32),entity='light.first';
   const row={entity,name:'Lamp'},claim={entity,registry_id:'b'.repeat(32),device_id:'d'.repeat(32),label_id:'zone'};
   const data={zone:'Demo',visual_id:'registry:'+oid,members:[row],sensors:{truncated:false,items:[]},
    label_membership:{truncated:false,items:[{entity,relation:'assignment',label_ids:['zone']}]}};
   const scope={...data,device_scope:{devices:[{id:claim.device_id,entities:[entity]}],standalone:[],
     device_original_identities:{schema:'pilotsuite/device-original-identities/1',anchor,owner_registry_id:oid,items:[claim]}}};
   const connection=Object.assign(new EventTarget(),{connected:true}),watches=new Set();
   let mode='ready',releaseReady=null;
   const watch=invalidate=>{const token={live:true,invalidate};watches.add(token);
    const ready=mode==='held'?new Promise(resolve=>releaseReady=resolve):Promise.resolve(mode==='ready');
    return {ready,current:()=>token.live,stop(){token.live=false;watches.delete(token);}};};
   const ha={user:{id:'fixture',is_admin:true},states:{[entity]:{entity_id:entity,state:'off',attributes:{}}},
    connection,panelContract:{mode:'native',legacy:false},...(app?{watchNativeBrainScope:watch}:{entities:{
      [anchor]:{entity_id:anchor,id:oid,labels:['habitus_zone','zone']},
      [entity]:{entity_id:entity,id:claim.registry_id,device_id:claim.device_id,labels:['zone']}}})};
   el.ha=ha;el.offline=false;el.anchor=anchor;el.draw('Demo','');
   window.reads=[];window.opens=[];el.call=async(...args)=>{reads.push(args);return args[1]?.include_device_scope?scope:data;};
   let sameSeq=el.seq,section=null;
   let primary=null,receipt=null,held=null,handles=null,shared=null;const callbacks=new Set();
   const publish=value=>{receipt=value;for(const callback of callbacks)callback();};
   const mountFinder=()=>{section=document.createElement('section');section.append(document.createElement('h2'),document.createElement('div'));el.shadowRoot.append(section);
    el.mountWorkspaceDeviceFinder(section,'Licht',[row],value=>opens.push(value.entity),
      {data,anchor,seq:sameSeq,receipt:{get:()=>receipt,listen:callback=>callbacks.add(callback)}});};
   mountFinder();
   window.newView=()=>{for(const handle of handles??[])handle.dispose();shared?.dispose();shared=null;receipt=null;primary=null;callbacks.clear();section.remove();sameSeq=++el.seq;mountFinder();};
   const sync=()=>section.querySelector('details').syncShortcutScope();
   const guard=()=>el.brainOriginalAuthority(sameSeq);
   const report=()=>({current:guard()});
   const capture=async (reportScope,feature='health')=>{
     const h=el.captureAppWorkspaceStateScope(anchor,sameSeq,reportScope,feature);
     if(h)await h.ready;return h;
   };
   const latch=rs=>el.captureWorkspaceShortcutPrimary(anchor,sameSeq,rs,guard(),()=>publish(null));
   const require=(value,label)=>{if(!value)throw Error(label);};
   window.negative=async()=>{
    const digest='c'.repeat(64),present={...data,visual_instance_id:digest},presentMini={...scope,visual_instance_id:digest},
      valid=(a,b,p)=>el.workspaceShortcutInstance(a,b,p);
    require(valid(present,presentMini,()=>false),'present exact refused');
    for(const [a,b] of [[present,scope],[data,presentMini],
     [{...data,visual_instance_id:null},{...scope,visual_instance_id:null}],
     [{...data,visual_instance_id:undefined},{...scope,visual_instance_id:undefined}],
     [{...data,visual_instance_id:'broken'},{...scope,visual_instance_id:'broken'}],
     [present,{...scope,visual_instance_id:'e'.repeat(64)}],
     [Object.assign(Object.create({visual_instance_id:digest}),data),scope],
     [Object.assign(Object.create({visual_instance_id:digest}),data),Object.assign(Object.create({visual_instance_id:digest}),scope)]])require(!valid(a,b,()=>true),'invalid instance admitted');
    require(!valid(data,scope,()=>false),'absent no witness');
    if(!app){require(!valid(data,scope,()=>true),'native absent admitted');return;}
    let rs=report();require(!latch(rs)(),'no handle admitted');
    mode='held';rs=report();held=el.captureAppWorkspaceStateScope(anchor,sameSeq,rs,'health');rs.health=held;
    const early=latch(rs);require(!early(),'held ACK admitted');releaseReady(true);await held.ready;require(!early(),'late ACK revived');held.dispose();
    mode='held';rs=report();rs.health=el.captureAppWorkspaceStateScope(anchor,sameSeq,rs,'health');const expired=latch(rs);require(!expired(),'unready admitted before timeout');require(await rs.health.ready===false,'held watch did not expire');releaseReady(true);require(!expired(),'expired late ACK revived');
    mode='denied';rs=report();rs.health=await capture(rs);require(!latch(rs)(),'denied admitted');rs.health?.dispose();
    mode='ready';rs=report();rs.health=await capture(rs);const gone=latch(rs);require(gone(),'ready witness refused');rs.health.dispose();require(!gone(),'disposed witness revived');
    // Keep an original surviving handle, but no replacement handle can rescue
    // this ordinary scope after the last original one disappears.
    rs=report();rs.health=await capture(rs);rs.appReport=await capture(rs,'health');const two=latch(rs);require(two(),'two witnesses refused');
    rs.health.dispose();require(two(),'surviving original lost');rs.appReport.dispose();require(!two(),'both disposed');
    rs.health=await capture(rs);require(!two(),'new handle revived old scope');rs.health.dispose();
    // Model a held ordinary response, actual captured handles and shared
    // invalidation before the response returns. No later Mini may repair it.
    rs=report();rs.health=await capture(rs);const heldPrimary=latch(rs);require(heldPrimary(),'held ordinary initial');
    let release;const pending=new Promise(resolve=>release=resolve);
    for(const t of [...watches])if(t.live){t.live=false;t.invalidate();}
    release(data);await pending;require(!heldPrimary(),'held ordinary registry gap revived');
    rs.health=await capture(rs);require(!heldPrimary(),'later original-looking membership revived held ordinary');rs.health.dispose();
    // An observed role, actor, connection, registry or utility gap is sticky
    // even if the same visible fields are subsequently restored.
    for(const kind of ['role','actor','connection','registry','utility','hidden']){
      rs=report();rs.health=await capture(rs);const current=latch(rs);require(current(),'initial '+kind);
      const oldUser=ha.user,oldConnection=ha.connection,oldMap=ha.entities,oldView=el.nativeView;
      if(kind==='role')ha.user={...oldUser,is_admin:false};
      if(kind==='actor')ha.user={...oldUser,id:'foreign'};
      if(kind==='connection')ha.connection=Object.assign(new EventTarget(),{connected:true});
      if(kind==='registry')ha.entities={};
      if(kind==='utility')el.nativeView='settings';
      if(kind==='hidden')Object.defineProperty(document,'hidden',{configurable:true,value:true});
      require(!current(),'gap not detected '+kind);
      ha.user=oldUser;ha.connection=oldConnection;if(oldMap===undefined)delete ha.entities;else ha.entities=oldMap;el.nativeView=oldView;
      if(kind==='hidden')delete document.hidden;
      require(!current(),'ABA revived '+kind);rs.health.dispose();
    }
   };
   window.readPrimary=async()=>{
    const rs=report();rs.health=await capture(rs);rs.appReport=await capture(rs,'health');handles=[rs.health,rs.appReport];
    primary=latch(rs);if(!primary())throw Error('cold-cache primary witness unavailable');
    const ordinary=await el.call('workspace',{anchor});if(ordinary!==data)throw Error('wrong ordinary fixture response');
    return true;
   };
   window.readMini=async()=>{
    if(!shared){shared=el.zoneBrainReadScope(anchor,sameSeq);shared.onInvalidate(()=>publish(null));}
    let dense=null;const authority=guard(),value=await shared.readDeviceScope('mini',{retryRegistry:true,onDenseReceipt:ready=>dense=ready});
    publish({scope:value,primaryCurrent:primary,current:()=>primary?.()===true&&authority()&&shared.current()&&dense?.()===true});
   };
   window.disposeFirst=()=>handles[0].dispose();
   window.disposeLast=()=>{
    if(!handles[1].take(()=>{throw Error('fixture mounted cleanup throws');},new Set([anchor])))throw Error('fixture mounted cleanup not attached');
    let notified=0;handles[1].onDispose(()=>{throw Error('fixture notification throws');});handles[1].onDispose(()=>notified++);
    try{handles[1].dispose();}catch(error){if(error.message==='fixture mounted cleanup throws'){handles[1].dispose();return notified===1;}throw error;}
    throw Error('mounted cleanup exception swallowed');
   };
   window.revokeAll=()=>{for(const t of [...watches])if(t.live){t.live=false;t.invalidate();}};
   window.restore=()=>sync();
   window.readCount=()=>reads.length;
   window.oldScope=()=>primary?.()===true;
   window.offerWithoutPrimary=()=>publish({scope,primaryCurrent:()=>false,current:()=>true});
  },app);
  const finder=host.locator('.ps-device-finder');await finder.locator('summary').click();await finder.locator('input').fill('Lamp');
  await page.evaluate(()=>negative());
  const pin=finder.getByRole('button',{name:'Lamp für diese Ansicht anheften oder lösen'}),box=finder.locator('[data-ps-device-shortcuts]');
  await page.evaluate(()=>offerWithoutPrimary());assert.equal(await pin.count(),0);
  if(app){
    await page.evaluate(()=>readPrimary());await page.evaluate(()=>readMini());await pin.waitFor();await pin.click();
    assert.equal(await box.locator('li').count(),1);assert.equal(await page.evaluate(()=>readCount()),2);
    await page.evaluate(()=>disposeFirst());assert.equal(await box.locator('li').count(),1);
    // Last captured handle disposes with NO new HA state event; local disposal
    // notification must remove the mounted pin immediately.
    assert.equal(await page.evaluate(()=>{window.oldPin=document.querySelector('ps-zone-action').shadowRoot.querySelector('[data-ps-device-shortcuts] li button');return disposeLast();}),true);
    assert.equal(await box.isVisible(),false);assert.equal(await page.evaluate(()=>oldScope()),false);assert.equal(await pin.count(),0);
    await page.evaluate(()=>{restore();oldPin.click();});assert.equal(await page.evaluate(()=>opens.length),0);
    await page.evaluate(()=>readMini());assert.equal(await pin.count(),0);assert.equal(await page.evaluate(()=>readCount()),3);
    // New deliberate primary and Mini read may display an empty fresh finder.
    await page.evaluate(()=>newView());if(!await finder.locator('input').isVisible())await finder.locator('summary').click();await finder.locator('input').fill('Lamp');
    await page.evaluate(()=>readPrimary());await page.evaluate(()=>readMini());await pin.waitFor();assert.equal(await box.locator('li').count(),0);
    await page.evaluate(()=>oldPin.click());assert.equal(await page.evaluate(()=>opens.length),0);
    await pin.click();await page.evaluate(()=>revokeAll());assert.equal(await box.isVisible(),false);assert.equal(await pin.count(),0);
    await page.evaluate(()=>restore());assert.equal(await pin.count(),0);assert.equal(await page.evaluate(()=>readCount()),5);
  }
  console.log(width+': '+(app?'App':'Native')+' exact present digest and cold-cache scope negatives; '+(app?'original pre-primary witness, disposal, fresh view and registry ABA':'native absent rejected'));
  await page.close();
 }
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
