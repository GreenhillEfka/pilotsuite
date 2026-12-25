'use strict';
// Actual embedded PilotSuite App on disposable real HA/Core. Only stock
// Supervisor metadata/ingress transport is simulated, never HA auth or WS.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..'),PREFIX='PILOTSUITE_PROTOCOL:';
const width=Number(process.env.PROBE_WIDTH||1280);
function start(exe,script,args,prefix){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const out=readline.createInterface({input:child.stdout});
 function wait(predicate,timeout=150000){return new Promise((ok,fail)=>{
  const stop=()=>{clearTimeout(timer);out.off('line',line);child.off('exit',exit);};
  const exit=()=>{stop();fail(Error('fixture exited'));};
  const line=raw=>{if(!raw.startsWith(prefix))return;const payload=JSON.parse(raw.slice(prefix===PREFIX?PREFIX.length:0));if(predicate(payload)){stop();ok(payload);}};
  const timer=setTimeout(()=>{stop();fail(Error('fixture timeout'));},timeout);out.on('line',line);child.once('exit',exit);
 });}
 return {child,wait,ready:wait(data=>prefix===PREFIX?!!data.browser:!!data.workspace)};
}
(async()=>{
 let browser;const tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-device-shortcuts-fresh-document-'));
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host','--native-device-shortcuts'],PREFIX);
 const app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,scope=data.device_shortcuts,appURL=new URL(ap.workspace),ingress=appURL.pathname;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope?.anchor&&scope.owner_id&&Object.keys(scope.rows).length===8);
  const fixture=async value=>{const reply=core.wait(row=>row.device_shortcut_audit===value,10000);
   core.child.stdin.write(JSON.stringify({operation:'device_shortcut_audit',value})+'\n');return reply;};
  const initial=await fixture('audit');assert(initial.admitted&&initial.registry_id===scope.rows['7'].registry_id&&initial.services.length===0);assert(Object.values(initial.states).every(state=>state==='off'));
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320}),page=await context.newPage();page.setDefaultTimeout(25000);
  const selected=[],deviceReads=[],allWorkspace=[],writes=[],mock=[],allWS=[],watchAcks=[],pending=new Map();let socketId=0;
  await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   const connection=++socketId,server=socket.connectToServer();
   socket.onMessage(raw=>{
    const row=typeof raw==='string'?JSON.parse(raw):null;let result;
    if(row?.type&&row.type!=='ping')allWS.push({connection,type:row.type,id:row.id});
    if(row?.type==='subscribe_events'&&['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'].includes(row.event_type))
     watchAcks.push({connection,id:row.id,event:row.event_type,order:allWS.length});
    if(row?.type==='supervisor/ingress/session'&&row.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
    else if(row?.type==='supervisor/ingress/info'&&row.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(row?.type==='supervisor/ingress/validate_session'&&row.session==='fixture-only-session')result={};
    else if(row?.type==='supervisor/api'&&row.endpoint==='/ingress/panels')result={panels:{}};
    if(result!==undefined){mock.push(row.type);socket.send(JSON.stringify({id:row.id,type:'result',success:true,result}));return;}
    if(row?.type==='pilotsuite_single_action/workspace'){
     const entry={id:row.id,connection,anchor:row.anchor,keys:Object.keys(row).sort(),order:allWS.length};
     allWorkspace.push(entry);
     if(row.anchor===scope.anchor&&entry.keys.join(',')==='anchor,id,type'){selected.push(entry);pending.set(connection+':'+row.id,entry);}
     if(row.anchor===scope.anchor&&row.include_device_scope===true){deviceReads.push(entry);pending.set(connection+':'+row.id,entry);}
    }
    if(row?.type?.includes('device_shortcut'))throw Error('new shortcut query');
    if(row?.type==='call_service'||row?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
      /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(row?.type??''))writes.push(row.type);
    server.send(raw);
   });
   server.onMessage(raw=>{
    const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
    for(const row of Array.isArray(decoded)?decoded:[decoded]){
     const key=connection+':'+row?.id,entry=pending.get(key);
     if(row?.type==='result'){
      const watch=watchAcks.find(item=>item.connection===connection&&item.id===row.id);
      if(watch){watch.success=row.success;watch.ackOrder=allWS.length;}
      if(entry){
       entry.success=row.success;entry.proof=row.result?.device_scope?.device_original_identities??null;
       entry.members=row.result?.members?.map(r=>r.entity)??null;
       entry.visualId=row.result?.visual_id??null;entry.visualInstance=row.result?.visual_instance_id??null;
       entry.visualInstanceOwn=!!row.result&&Object.hasOwn(row.result,'visual_instance_id');
       entry.membership=row.result?.label_membership??null;entry.sensorsTruncated=row.result?.sensors?.truncated??null;
       entry.devices=row.result?.device_scope?.devices??null;entry.standalone=row.result?.device_scope?.standalone??null;
       pending.delete(key);
      }
     }
    }
    socket.send(raw);
   });
  });
  await context.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
   if(u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);
    delete headers['content-encoding'];delete headers['content-length'];
    return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});}
   return r.continue();
  });
  await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(data.browser.username);
  await page.locator('input[name="password"]').fill(data.browser.password);await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  const actor=await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);
  await page.goto(origin+'/fixture_pilot_app');
  const ha=page.locator('ha-panel-app');await ha.waitFor();
  const view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});
  assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
  const close=view.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
  const connect=view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([page.waitForEvent('popup'),connect.click()]);
  await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
  if(await field.isVisible()){await field.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
  const zone=view.getByRole('button',{name:/^native presence 0/}).first();await zone.waitFor({timeout:30000});
  const panel=view.locator('ps-zone-action').first();await panel.waitFor();
  const hostIdentity=await panel.evaluate(async(node,a)=>{
   const w=node.ownerDocument.defaultView,deadline=Date.now()+15000;
   while(!node.ha?.connection?.connected&&Date.now()<deadline)await new Promise(r=>setTimeout(r,25));
   if(node.ha?.user?.id!==a||!node.ha?.connection?.connected||node.dataset.pilotAppShell!=='true')throw Error('actual App actor/connection not admitted');
   w.reportFixtureDocument=node.ownerDocument;w.reportFixturePanel=node;w.reportFixtureSocket=node.ha.connection;
   return node.ownerDocument.location.pathname;
  },actor);
  assert.equal(hostIdentity,ingress);assert.equal(context.pages().length,1);assert(mock.includes('supervisor/ingress/info'));
  const sameSocket=async()=>assert(await panel.evaluate((node,a)=>{
   const w=node.ownerDocument.defaultView;return node.ha?.user?.id===a&&w.reportFixtureDocument===node.ownerDocument&&w.reportFixturePanel===node&&w.reportFixtureSocket===node.ha.connection&&node.ha.connection.connected&&!Object.hasOwn(node.ha,'entities');
  },actor));
  await zone.click();await panel.getByRole('heading',{name:'native presence 0',exact:true}).waitFor();
  if(width!==1280)await page.setViewportSize({width,height:900});
  const lightSection=panel.getByRole('region',{name:'Licht',exact:true}),finder=lightSection.locator('.ps-device-finder'),
   cards=lightSection.locator('ps-zone-action[data-ps-device-card]'),mounted=cards.filter({has:view.getByRole('heading',{name:'ZZ Fixture Leuchte 1',exact:true})}),
   queued=cards.filter({has:view.getByRole('heading',{name:'ZZ Fixture Leuchte 7',exact:true})});
  const search=finder.getByRole('searchbox',{name:'Gerät suchen · Licht',exact:true}),pins=finder.locator('[data-ps-device-shortcuts]'),
   pin=n=>finder.getByRole('button',{name:'ZZ Fixture Leuchte '+n+' für diese Ansicht anheften oder lösen',exact:true}),
   jump=n=>pins.getByRole('button',{name:'ZZ Fixture Leuchte '+n,exact:true});
  try{await mounted.waitFor();}
  catch(error){
   console.error('Genuine shortcut mounted-card diagnostic',JSON.stringify({
    cards:await cards.evaluateAll(nodes=>nodes.map(node=>({label:node.getAttribute('aria-label'),entity:node.embedded?.entity??null}))),
    finderCount:await finder.count(),
    selected:selected.map(row=>({connection:row.connection,id:row.id,success:row.success,members:row.members})),
    deviceReads:deviceReads.map(row=>({connection:row.connection,id:row.id,success:row.success,proofCount:row.proof?.items?.length??null,members:row.members}))
   }));
   throw error;
  }
  assert.equal(await queued.count(),0);assert.equal(await cards.count(),6);
  await finder.locator('summary').click();await search.fill('Leuchte 1');
  const proof=()=>{
   const last=deviceReads.filter(r=>r.success&&r.proof).at(-1);assert(last&&last.connection===selected[0].connection);
   const p=last.proof;assert.equal(p.schema,'pilotsuite/device-original-identities/1');assert.equal(p.anchor,scope.anchor);assert.equal(p.owner_registry_id,scope.owner_id);
   for(const n of ['1','7']){assert.equal(p.items.filter(row=>row.entity===scope.rows[n].entity).length,1);assert.deepEqual(p.items.find(row=>row.entity===scope.rows[n].entity),scope.rows[n]);}
   return last;
  };
  const existingResponseSummary=entry=>({connection:entry.connection,id:entry.id,order:entry.order,success:entry.success,
   visualIdPresent:typeof entry.visualId==='string',visualIdMatchesOwner:entry.visualId==='registry:'+scope.owner_id,
   visualInstancePresent:typeof entry.visualInstance==='string',visualInstance64hex:/^[a-f0-9]{64}$/.test(entry.visualInstance??''),
   sameVisualInstanceAsOrdinary:typeof entry.visualInstance==='string'&&entry.visualInstance===selected[0]?.visualInstance,
   membershipTruncated:entry.membership?.truncated??null,sensorsTruncated:entry.sensorsTruncated,
   proofSchema:entry.proof?.schema??null,proofAnchorMatches:entry.proof?.anchor===scope.anchor,proofOwnerMatches:entry.proof?.owner_registry_id===scope.owner_id,
   lamps:['1','7'].map(n=>{
    const expected=scope.rows[n],matches=entry.proof?.items?.filter(row=>row.entity===expected.entity)??[],
     groups=entry.devices?.filter(group=>group.id===expected.device_id)??[];
    return {n,memberCount:entry.members?.filter(id=>id===expected.entity).length??null,
     labelRows:entry.membership?.items?.filter(row=>row.entity===expected.entity).map(row=>({relation:row.relation,label_ids:row.label_ids}))??null,
     groupCount:groups.length,groupInFirst128:!!groups.length&&entry.devices.slice(0,128).includes(groups[0]),
     entityInFirst128:!!groups.length&&groups[0].entities.slice(0,128).includes(expected.entity),
     groupEntityCount:entry.devices?.reduce((sum,group)=>sum+group.entities.filter(id=>id===expected.entity).length,0)??null,
     standalone:entry.standalone?.includes(expected.entity)??null,proofCount:matches.length,
     exactProof:matches.length===1&&Object.keys(expected).every(key=>matches[0][key]===expected[key])};
   })});
  const diagnose=async phase=>console.error('Genuine shortcut admission '+phase,JSON.stringify({
    selected:selected.map(existingResponseSummary),deviceReads:deviceReads.map(existingResponseSummary),watchAcks,
    sameHost:await panel.evaluate((node,a)=>{const w=node.ownerDocument.defaultView;return node.ha?.user?.id===a&&w.reportFixturePanel===node&&w.reportFixtureSocket===node.ha.connection&&w.reportFixtureDocument===node.ownerDocument&&node.ha.connection.connected&&!Object.hasOwn(node.ha,'entities');},actor),
    mini:await panel.locator('[data-ps-mini-brain]').evaluateAll(nodes=>nodes.map(node=>({open:node.open,status:node.querySelector('p[role=status]')?.textContent??null}))),
    finder:await finder.evaluate(node=>({open:node.open,text:node.innerText,pinCount:node.querySelectorAll('[data-ps-device-shortcut-pin]').length}))
  }));
  await diagnose('before-pin');
  try{
   if(deviceReads.some(row=>row.success&&row.proof))proof();
   await pin(1).waitFor();
  }catch(error){await diagnose('failure');throw error;}
  proof();assert.equal(selected.length,1);await sameSocket();
  await mounted.evaluate(node=>{node.ownerDocument.defaultView.shortcutCard=node;});
  // Existing automatic Mini, trace, chart and card warmup is separate from
  // the pin operations. Wait for a bounded quiet outgoing-WS window.
  const quiet=async()=>{let prior=allWS.length;for(let i=0;i<30;i++){await new Promise(r=>setTimeout(r,200));if(allWS.length===prior)return prior;prior=allWS.length;}throw Error('ordinary warmup not quiet');};
  const storage=()=>panel.evaluate(node=>JSON.stringify({...node.ownerDocument.defaultView.localStorage}));
  const startWS=await quiet(),stored=await storage();
  await pin(1).focus();await pin(1).press('Space');
  await search.fill('Leuchte 7');await pin(7).click();await jump(1).waitFor();await jump(7).waitFor();
  assert.equal(await pins.locator('li').count(),2);assert.equal(await queued.count(),0);
  assert.equal(allWS.length,startWS,'pin/typing must not add outgoing WS requests');assert.equal(await storage(),stored);
  await jump(1).click();assert(await mounted.evaluate(node=>node===node.ownerDocument.defaultView.shortcutCard&&node.getRootNode().activeElement===node));
  await jump(7).click();await queued.waitFor();assert(await queued.evaluate(node=>node.getRootNode().activeElement===node));
  assert.equal(await queued.count(),1);assert.equal(await cards.count(),7);
  assert(await mounted.evaluate(node=>node===node.ownerDocument.defaultView.shortcutCard));await sameSocket();
  const beforeRevoke=selected.length,beforeDevice=deviceReads.length;assert.equal(beforeRevoke,1);
  const old=await pins.evaluate(node=>{node.ownerDocument.defaultView.oldShortcut=node.querySelector('li button');return !!node.ownerDocument.defaultView.oldShortcut;});assert(old);
  const revoked=await fixture('revoke');assert.equal(revoked.admitted,false);assert.equal(revoked.registry_id,scope.rows['7'].registry_id);assert.deepEqual(revoked.services,[]);
  await pins.waitFor({state:'hidden'});assert.equal(await finder.locator('[data-ps-device-shortcut-pin]').count(),0);
  assert.equal(selected.length,beforeRevoke);assert.equal(deviceReads.length,beforeDevice);await sameSocket();
  const restored=await fixture('restore');assert(restored.admitted&&restored.registry_id===scope.rows['7'].registry_id);assert.deepEqual(restored.services,[]);
  await panel.evaluate(node=>node.ownerDocument.defaultView.oldShortcut.click());
  await search.fill('Leuchte 1');assert.equal(await pins.isVisible(),false);assert.equal(await finder.locator('[data-ps-device-shortcut-pin]').count(),0);
  assert.equal(selected.length,beforeRevoke);assert.equal(deviceReads.length,beforeDevice);
  await panel.getByRole('button',{name:'Alle Zonen',exact:true}).click();await zone.waitFor();await zone.click();
  await panel.getByRole('heading',{name:'native presence 0',exact:true}).waitFor();await mounted.waitFor();
  if(!await search.isVisible())await finder.locator('summary').click();await search.fill('Leuchte 7');await pin(7).waitFor();
  assert.equal(selected.length,2);assert(deviceReads.length>beforeDevice);proof();await sameSocket();assert.equal(await pins.locator('li').count(),0);
  const audit=await fixture('audit');assert.deepEqual(audit.services,[]);assert(Object.values(audit.states).every(state=>state==='off'));assert.deepEqual(writes,[]);
  assert.equal(context.pages().length,1);
  console.log(data.version+' genuine App '+width+': direct light finder shortcuts use actual Mini identity receipt, mounted card/focus preserved, queued card deliberate normal open, pin-window zero outgoing non-ping WS and iframe-localStorage delta, actual same-ID registry revoke/restore no revival, fresh ordinary scope clears pins, no service call');
  // Separate lifetime control. The original, still genuinely active
  // document keeps a pin during ordinary finder search changes only.
  assert(await panel.evaluate(node=>!node.ownerDocument.hidden&&node.ownerDocument.visibilityState==='visible'));
  await mounted.evaluate(node=>{node.ownerDocument.defaultView.sameDocShortcutCard=node;});
  await search.fill('Leuchte 1');await pin(1).waitFor();
  const originalWS=await quiet(),originalStorage=await storage();
  await pin(1).click();await jump(1).waitFor();
  await search.fill('Leuchte 7');await search.fill('Leuchte 1');
  assert.equal(await pins.locator('li').count(),1);await jump(1).click();
  assert(await mounted.evaluate(node=>node===node.ownerDocument.defaultView.sameDocShortcutCard&&node.getRootNode().activeElement===node&&!node.ownerDocument.hidden));
  assert.equal(await queued.count(),0);assert.equal(await cards.count(),6);
  assert.equal(allWS.length,originalWS);assert.equal(await storage(),originalStorage);
  assert.equal(selected.length,2);await sameSocket();
  const previousAudit=await fixture('audit');assert.deepEqual(previousAudit.services,[]);
  const oldConnection=selected[0].connection,oldDeviceCount=deviceReads.length;
  assert(selected.every(row=>row.connection===oldConnection&&row.visualInstanceOwn===false));
  // A normal new browser page in the same context. No opener, no copied
  // state/sessionStorage/identity. HA stock auth and App PKCE as offered.
  const second=await context.newPage();assert.equal(await second.opener(),null);
  second.setDefaultTimeout(25000);
  await second.goto(origin+'/fixture_pilot_app');
  const loginField=second.locator('input[name="username"]'),secondHA=second.locator('ha-panel-app');
  const signedIn=await Promise.race([secondHA.waitFor({timeout:60000}).then(()=>true),loginField.waitFor({timeout:60000}).then(()=>false)]);
  if(!signedIn){await loginField.fill(data.browser.username);await second.locator('input[name="password"]').fill(data.browser.password);await second.getByRole('button',{name:/^(log in|sign in)$/i}).click();await secondHA.waitFor({timeout:60000});}
  const secondView=secondHA.frameLocator('iframe[title="Fixture PilotSuite App"]');await secondView.locator('body.ps-workspace-ready').waitFor({timeout:60000});
  assert.equal(await secondHA.locator('iframe').getAttribute('sandbox'),null);
  const release2=secondView.locator('#app-release-notice[open] #app-release-close');if(await release2.count())await release2.click();
  const freshZone=secondView.getByRole('button',{name:/^native presence 0/}).first(),freshConnect=secondView.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});
  const already=await Promise.race([freshZone.waitFor({timeout:60000}).then(()=>true),freshConnect.waitFor({timeout:60000}).then(()=>false)]);
  if(!already){
   const [popup]=await Promise.all([second.waitForEvent('popup'),freshConnect.click()]);
   await popup.waitForURL(u=>u.pathname==='/auth/authorize');const field=popup.locator('input[name="username"]');await field.waitFor({timeout:15000});
   if(await field.isVisible()){await field.fill(data.browser.username);await popup.locator('input[name="password"]').fill(data.browser.password);await popup.locator('input[name="password"]').press('Enter');}
   await freshZone.waitFor({timeout:30000});
  }
  const freshPanel=secondView.locator('ps-zone-action').first();await freshPanel.waitFor();
  assert(await freshPanel.evaluate(async(node,a)=>{const w=node.ownerDocument.defaultView,deadline=Date.now()+15000;
   while(!node.ha?.connection?.connected&&Date.now()<deadline)await new Promise(r=>setTimeout(r,25));
   if(node.ha?.user?.id!==a||node.ha?.user?.is_admin!==true||!node.ha.connection.connected||Object.hasOwn(node.ha,'entities')||node.dataset.pilotAppShell!=='true'||
      w.reportFixtureDocument||w.sameDocShortcutCard||w.oldShortcut||w===w.top)return false;
   w.freshDocument=node.ownerDocument;w.freshPanel=node;w.freshSocket=node.ha.connection;return true;
  },actor));
  assert.equal(await freshPanel.evaluate(node=>node.ownerDocument.location.pathname),ingress);
  assert.equal(context.pages().length,2);
  await freshZone.click();await freshPanel.getByRole('heading',{name:'native presence 0',exact:true}).waitFor();if(width!==1280)await second.setViewportSize({width,height:900});
  const freshSection=freshPanel.getByRole('region',{name:'Licht',exact:true}),freshFinder=freshSection.locator('.ps-device-finder'),
   freshCards=freshSection.locator('ps-zone-action[data-ps-device-card]'),
   freshMounted=freshCards.filter({has:secondView.getByRole('heading',{name:'ZZ Fixture Leuchte 1',exact:true})}),
   freshQueued=freshCards.filter({has:secondView.getByRole('heading',{name:'ZZ Fixture Leuchte 7',exact:true})}),
   freshSearch=freshFinder.getByRole('searchbox',{name:'Gerät suchen · Licht',exact:true}),freshPins=freshFinder.locator('[data-ps-device-shortcuts]'),
   freshPin=freshFinder.getByRole('button',{name:'ZZ Fixture Leuchte 1 für diese Ansicht anheften oder lösen',exact:true});
  await freshMounted.waitFor();assert.equal(await freshQueued.count(),0);assert.equal(await freshCards.count(),6);
  const freshHiddenInput=freshFinder.locator('input[type=search]');
  assert.equal(await freshHiddenInput.count(),1);assert.equal(await freshHiddenInput.inputValue(),'');
  assert.equal(await freshFinder.evaluate(node=>node.open),false);assert.equal(await freshPins.locator('li').count(),0);
  assert(await freshMounted.evaluate(node=>node.getRootNode().activeElement!==node));
  await freshFinder.locator('summary').click();await freshSearch.fill('Leuchte 1');await freshPin.waitFor();
  assert.equal(selected.length,3);const third=selected[2],freshConnection=third.connection;
  assert.notEqual(freshConnection,oldConnection);assert.equal(third.visualInstanceOwn,false);assert.equal(third.visualId,'registry:'+scope.owner_id);
  const freshDevice=deviceReads.filter(row=>row.connection===freshConnection&&row.success&&row.proof).at(-1);
  assert(freshDevice&&deviceReads.length>oldDeviceCount);assert.equal(freshDevice.visualInstanceOwn,false);assert.equal(freshDevice.visualId,third.visualId);
  assert.equal(freshDevice.proof.schema,'pilotsuite/device-original-identities/1');assert.equal(freshDevice.proof.anchor,scope.anchor);assert.equal(freshDevice.proof.owner_registry_id,scope.owner_id);
  for(const n of ['1','7']){assert.equal(freshDevice.proof.items.filter(row=>row.entity===scope.rows[n].entity).length,1);assert.deepEqual(freshDevice.proof.items.find(row=>row.entity===scope.rows[n].entity),scope.rows[n]);}
  const freshACK=watchAcks.filter(row=>row.connection===freshConnection&&row.success===true&&row.ackOrder<third.order);
  assert.equal(new Set(freshACK.map(row=>row.event)).size,4);
  assert.equal(await freshPins.locator('li').count(),0);
  await freshMounted.evaluate(node=>{node.ownerDocument.defaultView.newShortcutCard=node;});
  await quiet();const freshWS=allWS.filter(row=>row.connection===freshConnection).length,
    freshStorage=await freshPanel.evaluate(node=>JSON.stringify({...node.ownerDocument.defaultView.localStorage}));
  await freshPin.click();const freshJump=freshPins.getByRole('button',{name:'ZZ Fixture Leuchte 1',exact:true});await freshJump.waitFor();await freshJump.click();
  assert(await freshMounted.evaluate(node=>node===node.ownerDocument.defaultView.newShortcutCard&&node.getRootNode().activeElement===node));
  assert.equal(await freshQueued.count(),0);assert.equal(allWS.filter(row=>row.connection===freshConnection).length,freshWS);
  assert.equal(await freshPanel.evaluate(node=>JSON.stringify({...node.ownerDocument.defaultView.localStorage})),freshStorage);
  assert(await freshPanel.evaluate((node,a)=>{const w=node.ownerDocument.defaultView;return node.ha?.user?.id===a&&w.freshDocument===node.ownerDocument&&w.freshPanel===node&&w.freshSocket===node.ha.connection&&node.ha.connection.connected;},actor));
  const finalAudit=await fixture('audit');assert.deepEqual(finalAudit.services,[]);assert(Object.values(finalAudit.states).every(state=>state==='off'));assert.deepEqual(writes,[]);
  assert.equal(selected.length,3);assert.equal(context.pages().length,2);
  console.log(data.version+' genuine App '+width+': separate normal no-opener authenticated document, same actor/zone/exact cold-cache device proof and distinct physical socket; same-document search retains pin/card, fresh document no carried pin/search/focus/queued mount, fresh deliberate pin/jump, zero operation-window non-ping WS/storage delta, no service. Prior page visibility lifetime not asserted.');
  await context.close();
 }finally{await browser?.close();for(const f of [core,app]){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
