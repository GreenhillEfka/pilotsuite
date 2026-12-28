'use strict';
const {assertDenseRelationGeometry}=require('./brain_projection_geometry_assert.cjs');
// Genuine dense Brain read-only coverage in actual isolated stock HA Native/App.
// In App only existing Supervisor metadata/ingress transport is simulated.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const zoneSecondaryHomonyms=process.argv.includes('--zone-secondary-homonyms');
if(zoneSecondaryHomonyms)assert(!process.argv.includes('--inventory-homonyms')&&process.env.PROBE_SURFACE==='native'&&
 ['320','1280'].includes(process.env.PROBE_WIDTH),'explicit one Native width for genuine grouped secondaries');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-dense-stock-host-'));
const PREFIX='PILOTSUITE_PROTOCOL:';
const inventoryHomonyms=process.argv.includes('--inventory-homonyms');
// The ordinary Native secondary-host mount owns one existing passive
// inspect per card. No device action, extra workspace read or App emulation.
function zoneSecondaryReadGate(anchor,connection,rows,acceptedIds){
 const expected=new Map(rows.map(row=>[row.entity,row]));
 assert.equal(expected.size,rows.length);
 const seen=new Map(),reads=[];let denied=0;
 return {
  accept(req,session){
   if(req?.type==='ping'&&session===connection&&Number.isSafeInteger(req.id)&&req.id>0&&Object.keys(req).sort().join(',')==='id,type')return true;
   if(session!==connection||req?.type!=='pilotsuite_single_action/inspect'||!Number.isSafeInteger(req.id)||req.id<=0||
      Object.keys(req).sort().join(',')!=='anchor,entity,id,type'||req.anchor!==anchor||!expected.has(req.entity)||
      seen.has(req.entity)||acceptedIds.has(req.id)){
    denied++;return false;
   }
   const row={entity:req.entity,id:req.id,results:0,valid:false};acceptedIds.add(req.id);seen.set(req.entity,row);reads.push(row);return true;
  },
  result(response,session){
   if(session!==connection||response?.type!=='result')return;
   const row=reads.find(row=>row.id===response.id);if(!row)return;
   row.results++;
   const d=response.result,expectedRow=expected.get(row.entity);
   row.valid=response.success===true&&d?.entity===row.entity&&d.value==='off'&&d.name===expectedRow.name&&
    Array.isArray(d.actions)&&d.actions.length===0&&d.action===null&&d.parameter==null;
  },
  assertComplete(){
   assert.equal(denied,0,'no unexpected outgoing request in grouped secondary phase');
   assert.equal(reads.length,expected.size,'one ordinary current inspect per mounted secondary');
   assert(reads.every(row=>row.results===1&&row.valid),'exact genuine completed read-only fixture inspect for every mounted secondary');
  }
 };
}
async function assertNativeZoneSecondaryHomonyms({page,rootPanel,scope,actor,width,groupWire,quiet,fixture,writes,context,popupCount}){
 const receipt=scope.zone_secondaries,pair=scope.homonyms;assert.equal(receipt?.rows.length,5);assert.equal(pair?.length,2);
 const rows=receipt.rows,allIds=rows.map(row=>row.entity),secondaries=rows.slice(1),primaryRow=rows[0];
 assert(/^[a-f0-9]{32}$/.test(receipt.device_id)&&rows.every((row,i)=>scope.ids.includes(row.entity)&&
  /^[a-f0-9]{32}$/.test(row.registry_id)&&row.state==='off'&&row.entity.endsWith('_0'+i)));
 assert.equal(new Set(allIds).size,5);assert.equal(new Set(rows.map(row=>row.registry_id)).size,5);
 assert.deepEqual(pair,rows.slice(-2));assert(pair.every(row=>row.name==='Fixture Dense Identical Outlet'));
 assert.equal(new Set(rows.slice(0,3).map(row=>row.name)).size,3);
 const group=rootPanel.locator('[data-ps-grouped-device="'+receipt.device_id+'"]');await group.waitFor();
 assert.equal(await group.count(),1);
 const details=group.locator('details.ps-compact-device-secondary'),summary=details.locator(':scope > summary');
 assert.equal(await summary.textContent(),'Weitere Entitäten (4)');assert.equal(await details.evaluate(el=>el.open),false);
 const cards=group.locator('ps-zone-action[data-ps-device-card]');assert.equal(await cards.count(),1);
 const primary=await cards.elementHandle();assert(primary);
 const finder=rootPanel.getByRole('region',{name:'Schalter und Steckdosen',exact:true}).locator('.ps-device-finder');
 assert.equal(await finder.count(),1);await finder.waitFor();
 const search=finder.getByRole('searchbox',{name:'Gerät suchen · Schalter und Steckdosen',exact:true});
 const choice=row=>finder.getByRole('button',{name:row.name+' ('+row.entity+')',exact:true});
 const exactChoice=async row=>{const el=choice(row);await el.waitFor();assert.equal(await el.count(),1);
  assert.equal(await el.locator(':scope > span').first().innerText(),row.name+' ('+row.entity+')');};
 const owner=await rootPanel.evaluateHandle((panel,{actor,anchor,device,ids})=>{
  const doc=panel.ownerDocument,w=doc.defaultView,ha=panel.ha,loc=panel.workspaceLocation();
  if(!panel.isConnected||panel.dataset.pilotAppShell==='true'||ha?.panelContract?.borrowedOriginalOnly===true||ha?.panelContract?.legacy===true||
     ha?.user?.id!==actor||ha.user.is_admin!==true||ha.connection?.connected!==true||panel.nativeView!==null||
     loc.anchor!==anchor||loc.room!==null||doc.hidden||
     !ids.every(id=>ha.entities?.[id]?.entity_id===id&&ha.entities[id].device_id===device&&!ha.entities[id].disabled_by&&!ha.entities[id].hidden_by&&
      ha.states?.[id]?.entity_id===id&&ha.states[id].state==='off'))throw Error('wrong actual selected Native owner/registry/state');
  return {panel,doc,ha,conn:ha.connection,registry:ha.entities,legacy:ha.panelContract?.legacy,borrowed:ha.panelContract?.borrowedOriginalOnly,actor,anchor,device,ids,seq:panel.seq,url:w.location.href,history:w.history.length};
 },{actor,anchor:scope.anchor,device:receipt.device_id,ids:allIds});
 const current=()=>rootPanel.evaluate((panel,w)=>{
  const loc=panel.workspaceLocation(),doc=panel.ownerDocument,win=doc.defaultView;
  return panel===w.panel&&doc===w.doc&&panel.isConnected&&panel.dataset.pilotAppShell!=='true'&&panel.ha.user.id===w.actor&&panel.ha.user.is_admin===true&&
   panel.ha.panelContract?.legacy===w.legacy&&w.legacy!==true&&panel.ha.panelContract?.borrowedOriginalOnly===w.borrowed&&w.borrowed!==true&&
   panel.ha.connection===w.conn&&w.conn.connected===true&&panel.ha.entities===w.registry&&
   panel.seq===w.seq&&panel.nativeView===null&&loc.anchor===w.anchor&&loc.room===null&&!doc.hidden&&
   w.ids.every(id=>panel.ha.entities[id]?.entity_id===id&&panel.ha.entities[id].device_id===w.device&&!panel.ha.entities[id].disabled_by&&!panel.ha.entities[id].hidden_by&&
    panel.ha.states[id]?.entity_id===id&&panel.ha.states[id].state==='off')&&
   win.location.href===w.url&&win.history.length===w.history;
 },owner);
 const samePrimary=()=>primary.evaluate((el,{anchor,entity})=>el.isConnected&&el.embedded?.anchor===anchor&&el.embedded?.entity===entity&&
  el===el.parentElement.querySelector(':scope > ps-zone-action[data-ps-device-card]'),{anchor:scope.anchor,entity:primaryRow.entity});
 const physical=async()=>{
  const mounted=details.locator('ps-zone-action[data-ps-device-card]');assert.equal(await mounted.count(),4);
  const handles=await mounted.elementHandles(),identity=await mounted.evaluateAll(els=>els.map(el=>el.embedded?.entity));
  assert.deepEqual(identity,secondaries.map(row=>row.entity));
  for(const [i,row] of secondaries.entries()){
   const card=mounted.nth(i),name=pair.some(item=>item.entity===row.entity)?row.name+' ('+row.entity+')':row.name;
   await card.getByRole('heading',{name,exact:true}).waitFor();await card.getByText('Aus',{exact:true}).waitFor();
   assert.equal(await card.getAttribute('aria-label'),name);
   const original=card.getByRole('button',{name:'Entitätsdetails: '+name,exact:true});await original.waitFor();
   assert.equal(await original.count(),1);assert.equal(await original.textContent(),'Entitätsdetails');assert.equal(await original.isEnabled(),true);
   assert.equal(await card.locator('[data-device-command]').count(),0);
   assert(await card.evaluate((el,{anchor,entity,width})=>{
    const box=el.getBoundingClientRect();return el.isConnected&&el.embedded?.anchor===anchor&&el.embedded?.entity===entity&&
     box.width>0&&box.left>=-.5&&box.right<=width+.5;
   },{anchor:scope.anchor,entity:row.entity,width}));
  }
  return handles;
 };
 const before=await fixture('audit');assert.deepEqual(before.zone_secondaries,receipt);assert.equal(before.service_calls,0);
 const old=[];let reopened=[];
 try{
  await quiet();assert(await current());assert(await samePrimary());
  const counters=groupWire.begin();
  const phase=async(expected,action)=>{
   groupWire.arm(expected);await action();await quiet();groupWire.assertPhase();assert(await current());assert(await samePrimary());
   assert.equal(writes.length,0);assert.equal(context.pages().length,1);assert.equal(popupCount(),0);
  };
  await phase([],async()=>{
   await finder.locator(':scope > summary').press('Enter');await search.fill('Fixture Dense Identical Outlet');
   await finder.getByText('2 Geräte gefunden.',{exact:true}).waitFor();
   for(const row of pair)await exactChoice(row);
   await search.press('Enter');assert.equal(await details.evaluate(el=>el.open),false);
   assert.equal(await details.locator('ps-zone-action[data-ps-device-card]').count(),0);
   await search.press('ArrowDown');assert(await choice(pair[0]).evaluate(el=>el.getRootNode().activeElement===el));
   await choice(pair[0]).press('Escape');assert(await search.evaluate(el=>el.getRootNode().activeElement===el));
  });
  await phase(secondaries,async()=>{
   await summary.press('Enter');assert.equal(await details.evaluate(el=>el.open),true);
   await details.locator('ps-zone-action[data-ps-device-card]').last().waitFor();old.push(...await physical());
  });
  await phase([],async()=>{
   await summary.press('Enter');await details.locator('ps-zone-action[data-ps-device-card]').last().waitFor({state:'detached'});
   assert.equal(await details.evaluate(el=>el.open),false);
   for(const handle of old)assert.equal(await handle.evaluate(el=>el.isConnected),false);
   assert.equal(await search.inputValue(),'Fixture Dense Identical Outlet');
   for(const row of pair)await exactChoice(row);
  });
  await phase(secondaries,async()=>{
   await choice(pair[1]).press('Enter');assert.equal(await details.evaluate(el=>el.open),true);
   await details.locator('ps-zone-action[data-ps-device-card]').last().waitFor();reopened=await physical();
   const target=details.locator('ps-zone-action[data-ps-device-card]').nth(3);
   assert(await target.evaluate((el,entity)=>el.embedded?.entity===entity&&el.getRootNode().activeElement===el,pair[1].entity));
   for(const handle of old)assert.equal(await handle.evaluate(el=>el.isConnected),false);
   for(const row of pair)await exactChoice(row);
   assert.equal(await search.inputValue(),'Fixture Dense Identical Outlet');
  });
  const after=await fixture('audit');assert.deepEqual(after.zone_secondaries,receipt);assert.equal(after.service_calls,0);groupWire.end(counters);
  console.log('Native grouped secondary homonyms witness '+width+' exact five registry rows, distinct Finder/card/Original labels, manual open and Finder reopen, same primary and focused intended secondary, two four-inspect windows, no other request or service');
 }finally{groupWire.stop();for(const handle of [...old,...reopened])await handle.dispose();await primary.dispose();await owner.dispose();}
}
function start(exe,script,args,prefix){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const out=readline.createInterface({input:child.stdout});
 function wait(predicate,timeout=150000){return new Promise((ok,fail)=>{
  const stop=()=>{clearTimeout(timer);out.off('line',line);child.off('exit',exit);};
  const exit=()=>{stop();fail(Error('fixture exited'));};
  const line=raw=>{if(!raw.startsWith(prefix))return;const payload=JSON.parse(prefix===PREFIX?raw.slice(prefix.length):raw);if(predicate(payload)){stop();ok(payload);}};
  const timer=setTimeout(()=>{stop();fail(Error('fixture timeout'));},timeout);out.on('line',line);child.once('exit',exit);
 });}
 return {child,wait,ready:wait(data=>prefix===PREFIX?!!data.browser:!!data.workspace)};
}
// Existing Full homonym journey only. Start at the first ordinary physical
// shell control (not at the hidden skip), then use trusted keyboard traversal.
// No test tabindex, synthetic keyboard event, navigation or HA call.
async function assertCurrentContentSkip({page,view,rootPanel,brain,packaged,actor,anchor,counters,settle}){
 const skip=packaged?view.locator('body > button.skip-link'):rootPanel.locator('button.ps-workspace-content-skip');
 assert.equal(await skip.count(),1);
 if(packaged)assert.equal(await rootPanel.locator('button.ps-workspace-content-skip').count(),0);
 assert.equal(await skip.textContent(),'Zum aktuellen Inhalt');
 const heading=brain.locator('h2#ps-brain-map-heading'),overview=brain.getByRole('button',{name:'Gesamtübersicht',exact:true});
 await heading.waitFor();assert.equal(await heading.count(),1);assert.equal(await heading.textContent(),'Zonenkarte: native presence 2');
 const before=counters(),owner=await rootPanel.evaluateHandle((panel,{actor,anchor})=>{
  const doc=panel.ownerDocument,w=doc.defaultView,receipt=panel.brainNavigationReceipt,location=panel.workspaceLocation?.();
  if(!panel.isConnected||panel.ha?.user?.id!==actor||panel.ha?.user?.is_admin!==true||panel.ha?.connection?.connected!==true||
     panel.nativeView!=='brain'||panel.brainResume?.anchor!==anchor||panel.anchor!==anchor||panel.room!==null||
     receipt?.anchor!==anchor||receipt.current()!==true||location?.anchor!==anchor||location.room!==null||doc.hidden)throw Error('wrong current Full owner');
  return {panel,doc,conn:panel.ha.connection,actor,anchor,receipt,seq:panel.seq,url:w.location.href,history:w.history.length};
 },{actor,anchor});
 const current=()=>rootPanel.evaluate((panel,w)=>{
  const doc=panel.ownerDocument,win=doc.defaultView,location=panel.workspaceLocation?.();
  return panel===w.panel&&doc===w.doc&&panel.isConnected&&panel.ha.connection===w.conn&&w.conn.connected===true&&
   panel.ha.user.id===w.actor&&panel.ha.user.is_admin===true&&panel.nativeView==='brain'&&panel.brainResume?.anchor===w.anchor&&
   panel.anchor===w.anchor&&panel.room===null&&panel.brainNavigationReceipt===w.receipt&&w.receipt.current()===true&&
   location?.anchor===w.anchor&&location.room===null&&panel.seq===w.seq&&!doc.hidden&&win.location.href===w.url&&win.history.length===w.history;
 },owner);
 let control;
 try{
  control=await skip.evaluateHandle(el=>{
   const root=el.getRootNode(),win=el.ownerDocument.defaultView;
   const sequential=n=>{const style=win.getComputedStyle(n),box=n.getBoundingClientRect();
    return n.tabIndex>=0&&!n.matches(':disabled')&&!n.closest('[hidden],[inert],[aria-hidden=true]')&&
     style.display!=='none'&&style.visibility==='visible'&&box.width>0&&box.height>0;};
   const ordered=[...root.querySelectorAll('button,a[href],summary,input,select,textarea,[tabindex]')].filter(sequential);
   return ordered[0]===el?ordered[1]??null:null;
  });
  const next=control.asElement();assert(next,'skip is the first sequentially eligible local shell control');
  await next.focus();assert(await next.evaluate(el=>el.getRootNode().activeElement===el),'existing next local control focused');assert(await current());
  assert(await skip.evaluate(el=>{const win=el.ownerDocument.defaultView,box=el.getBoundingClientRect(),style=win.getComputedStyle(el);
   return el.getRootNode().activeElement!==el&&box.width<=1&&box.height<=1&&
    ((style.clipPath&&style.clipPath!=='none')||(style.clip&&style.clip!=='auto'));}),'skip not persistently painted');
  const focused=()=>skip.evaluate(el=>{const win=el.ownerDocument.defaultView,box=el.getBoundingClientRect(),style=win.getComputedStyle(el);
   return el.getRootNode().activeElement===el&&el.matches(':focus-visible')&&style.visibility==='visible'&&style.opacity!=='0'&&style.clipPath==='none'&&style.clip==='auto'&&
    parseFloat(style.outlineWidth)>=2&&style.outlineStyle!=='none'&&box.width>0&&box.height>=44&&box.left>=-.5&&box.right<=win.innerWidth+.5&&box.top>=-.5&&box.bottom<=win.innerHeight+.5;});
  await page.keyboard.press('Shift+Tab');assert(await focused(),'genuine local predecessor is visible keyboard skip');assert(await current());
  await page.keyboard.press('Tab');assert(await next.evaluate(el=>el.getRootNode().activeElement===el),'next Tab returns to the same existing local control');assert(await current());
  await page.keyboard.press('Shift+Tab');assert(await focused());assert(await current());await page.keyboard.press('Enter');
  assert(await heading.evaluate(el=>{const win=el.ownerDocument.defaultView,box=el.getBoundingClientRect(),style=win.getComputedStyle(el);
   for(let n=el;n;n=n.parentElement??n.getRootNode()?.host){const s=win.getComputedStyle(n);
    if(n.matches('[hidden],[inert],[aria-hidden=true]')||s.display==='none'||s.visibility!=='visible'||s.opacity==='0'||s.contentVisibility==='hidden')return false;}
   return el.getRootNode().activeElement===el&&el.matches(':focus-visible')&&style.visibility==='visible'&&
    box.width>0&&box.height>0&&box.right>0&&box.left<win.innerWidth&&box.top>=-.5&&box.bottom<=win.innerHeight+.5;}),'same visible current Full heading, not a stale or hidden root');
  assert(await current());await page.keyboard.press('Tab');
  assert(await overview.evaluate(el=>el.getRootNode().activeElement===el),'next Tab enters current Full workspace controls');
  await settle(before.scoped);
  assert(await current());assert.deepEqual(counters(),before,'local keyboard jump does not change owner, route or any browser traffic');
 }finally{await control?.dispose();await owner.dispose();}
}
async function assertStockOriginalKeyboardBoundary(page,modal,dialog,closeModal,skip){
 const original=await dialog.elementHandle();assert(original);
 const cycle=[];
 const same=(left,right)=>left.evaluate((el,prior)=>el===prior,right);
 const active=async()=>{
  assert(await dialog.evaluate((el,old)=>el===old&&el.isConnected,original),'same connected open stock dialog');
  assert.equal(await skip.evaluate(el=>el.getRootNode().activeElement===el),false,'background skip cannot take focus');
  const handle=await modal.evaluateHandle(node=>{
   let el=node.ownerDocument.activeElement;
   while(el?.shadowRoot?.activeElement)el=el.shadowRoot.activeElement;
   for(let n=el;n;n=n.parentNode??n.host??null)if(n===node)return el;
   return null;
  });
  if(!handle.asElement()){await handle.dispose();throw Error('genuine keyboard traversal left the stock dialog');}
  return handle;
 };
 try{
  // Start at the already existing visible Close control. Walk real physical
  // focus, not a guessed DOM order or synthetic keyboard event. A closed
  // cycle with a distinct physical member proves forward and reverse wrapping.
  await closeModal.focus();
  assert(await closeModal.evaluate(node=>{
   let el=node.ownerDocument.activeElement;while(el?.shadowRoot?.activeElement)el=el.shadowRoot.activeElement;
   for(let n=el;n;n=n.parentNode??n.host??null)if(n===node)return true;
   return false;
  }),'existing physical Close control must own initial focus');
  cycle.push(await active());
  let wrapped=false;
  for(let i=0;i<32;i++){
   await page.keyboard.press('Tab');const next=await active();
   try{
    if(await same(next,cycle[0])){assert(cycle.length>1,'forward cycle needs a distinct actual focus target');wrapped=true;break;}
    for(const previous of cycle)assert.equal(await same(next,previous),false,'focus repeated before returning to Close');
    cycle.push(next);continue;
   }finally{if(cycle.at(-1)!==next)await next.dispose();}
  }
  assert(wrapped,'actual stock forward focus cycle must wrap within 32 Tab presses');
  for(let i=cycle.length-1;i>=0;i--){
   await page.keyboard.press('Shift+Tab');const next=await active();
   try{assert(await same(next,cycle[i]),'actual reverse focus cycle must exactly wrap over the same physical controls');}
   finally{await next.dispose();}
  }
 }finally{for(const element of cycle)await element.dispose();await original.dispose();}
}
(async()=>{
 let browser;
 const mode=process.env.PROBE_SURFACE||'both',widths=process.env.PROBE_WIDTH?[Number(process.env.PROBE_WIDTH)]:[320,1280];
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host',inventoryHomonyms?'--native-dense-brain-homonyms':zoneSecondaryHomonyms?'--native-dense-brain-zone-secondary-homonyms':'--native-dense-brain'],PREFIX);
 const app=mode==='native'?null:start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app?.ready??Promise.resolve(null)]),origin='http://127.0.0.1:'+data.port,
   appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname,scope=data.dense_brain;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&scope.ids.length>=46&&new Set(scope.ids).size===scope.ids.length&&/^[a-f0-9]{32}$/.test(scope.registry_id));
  const fixture=async value=>{const reply=core.wait(row=>row.native_dense_brain===value,10000);core.child.stdin.write(JSON.stringify({operation:'native_dense_brain',value})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const packaged of [false,true].filter(appSurface=>mode==='both'||mode===(appSurface?'app':'native')))for(const width of widths){
   const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320,reducedMotion:'reduce'}),page=await context.newPage();page.setDefaultTimeout(25000);
   const requests=[],results=[],writes=[],mock=[],served={};let popupCount=0,wireCount=0,httpCount=0;
   if(inventoryHomonyms)context.on('request',()=>{httpCount++;});
   let zoneConnections=0,zoneGuard=null,zoneHTTP=0,zoneHTTPDenied=0,zoneOrdinaryStart=false;
   const zoneOrdinaryPending=new Map(),zoneOrdinary=[],zoneGuards=[],zoneReadIds=new Set();
   if(zoneSecondaryHomonyms)context.on('request',()=>{zoneHTTP++;});
   const groupWire={
    startZone(){zoneOrdinaryStart=true;},
    begin(){assert(zoneSecondaryHomonyms&&zoneOrdinary.length===1&&zoneOrdinary[0].success===true&&Number.isInteger(zoneOrdinary[0].connection)&&zoneOrdinaryPending.size===0);
     assert(scope.zone_secondaries.rows.every(row=>zoneOrdinary[0].members.filter(member=>member.entity===row.entity&&member.name===row.name).length===1));zoneOrdinaryStart=false;return {http:zoneHTTP};},
    arm(rows){if(zoneGuard)zoneGuard.assertComplete();zoneGuard=zoneSecondaryReadGate(scope.anchor,zoneOrdinary[0].connection,rows,zoneReadIds);zoneGuards.push(zoneGuard);},
    assertPhase(){zoneGuard.assertComplete();},
    end(before){for(const gate of zoneGuards)gate.assertComplete();assert.equal(zoneHTTP,before.http,'no additional browser HTTP in grouped secondary interaction');assert.equal(zoneHTTPDenied,0);},
    final(){if(zoneSecondaryHomonyms){assert.equal(zoneGuards.length,4);for(const gate of zoneGuards)gate.assertComplete();}},
    stop(){zoneGuard=null;}
   };
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const server=socket.connectToServer(),scoped=new Map(),connection=++zoneConnections;
    socket.onMessage(raw=>{
     const r=typeof raw==='string'?JSON.parse(raw):null;let result;
     if(inventoryHomonyms&&r?.type!=='ping')wireCount++;
     if(zoneSecondaryHomonyms&&zoneGuard&&!zoneGuard.accept(r,connection)){
      if(Number.isInteger(r?.id))socket.send(JSON.stringify({id:r.id,type:'result',success:false,error:{code:'fixture_scope',message:'Unexpected grouped-secondary request'}}));return;
     }
     if(zoneSecondaryHomonyms&&zoneOrdinaryStart&&r?.type==='pilotsuite_single_action/workspace'&&r.anchor===scope.anchor&&
        Object.keys(r).sort().join(',')==='anchor,id,type')zoneOrdinaryPending.set(connection+':'+r.id,{connection});
     if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
     else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
     else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
     else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
     if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
     if(r?.type?.startsWith('pilotsuite_single_action/')||r?.type==='history/history_during_period'){
      const request={type:r.type,anchor:r.anchor??null,device:r.include_device_scope===true,rule:r.include_rule_parameters===true};requests.push(request);scoped.set(r.id,request);
     }
     if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
        /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(r?.type??''))writes.push(r.type);
     server.send(raw);
    });
    server.onMessage(raw=>{
     // Stock HA may coalesce a registry event and its response in a JSON
     // array. Observe each exact result without changing the forwarded frame.
     const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
     for(const r of Array.isArray(decoded)?decoded:[decoded]){
      if(zoneSecondaryHomonyms&&r?.type==='result'){
       for(const gate of zoneGuards)gate.result(r,connection);
       const key=connection+':'+r.id,entry=zoneOrdinaryPending.get(key);
       if(entry){zoneOrdinary.push({connection:entry.connection,success:r.success===true,members:Array.isArray(r.result?.members)?r.result.members:[]});zoneOrdinaryPending.delete(key);}
      }
     }
     for(const r of Array.isArray(decoded)?decoded:[decoded])if(r?.type==='result'&&scoped.has(r.id)){
      results.push({request:scoped.get(r.id),success:r.success,error:r.error?.code??null,result:r.result});scoped.delete(r.id);
     }
     socket.send(raw);
    });
   });
   await context.route('**/*',async r=>{
    if(zoneSecondaryHomonyms&&zoneGuard){zoneHTTPDenied++;return r.abort();}
    const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
    if(appURL&&u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];const body=Buffer.from(await f.arrayBuffer());if(inventoryHomonyms&&f.status===200&&/\/(zone-v27|brain-v7)\.js$/.test(u.pathname))served[path.basename(u.pathname)]=createHash('sha256').update(body).digest('hex');return r.fulfill({status:f.status,headers,body});}
    return r.continue();
   });
   await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(data.browser.username);await page.locator('input[name="password"]').fill(data.browser.password);
   await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
   const actor=await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);
   let view=page;
   if(packaged){
    await page.goto(origin+'/fixture_pilot_app');const ha=page.locator('ha-panel-app');await ha.waitFor();view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');
    await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
    const close=view.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
    const connect=view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([page.waitForEvent('popup'),connect.click()]);
    await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
    if(await field.isVisible()){await field.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
    await view.getByRole('button',{name:/^native presence 0/}).first().waitFor({timeout:30000});assert.equal(context.pages().length,1);
    const brainLink=view.getByRole('link',{name:'3D-Brain',exact:true});if(!await brainLink.isVisible())await view.getByRole('button',{name:'Menü öffnen',exact:true}).click();await brainLink.click();
   }else{
    await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
    await page.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'3D-Brain',exact:true}).click();
   }
   page.on('popup',()=>popupCount++);
   const rootPanel=view.locator('ps-zone-action').first(),brain=rootPanel.locator('.brain-panel');
   await brain.getByRole('heading',{name:'Karte aller Habituszonen'}).waitFor();
   await brain.getByRole('button',{name:'In native presence 2 zoomen',exact:true}).click();
   await brain.getByRole('heading',{name:'Zonenkarte: native presence 2'}).waitFor();
   if(width!==1280){await page.setViewportSize({width,height:900});await page.waitForTimeout(300);}
   const sort=ids=>[...ids].sort(),group=id=>/^(sensor|binary_sensor)\./.test(id)?'sensors':/^(light|switch)\./.test(id)?'lights':/^input_|^timer\.|^counter\.|^schedule\./.test(id)?'helpers':/^automation\./.test(id)?'automations': /^(media_player|remote)\./.test(id)?'media':/^(climate|humidifier)\./.test(id)?'climate':/^fan\./.test(id)?'ventilation':/^vacuum\./.test(id)?'cleaning':/^camera\./.test(id)?'cameras':/^cover\./.test(id)?'covers':/^scene\./.test(id)?'scenes':/^script\./.test(id)?'services':'other';
   const stage=surface=>surface.locator('.brain-figure'),toggle=surface=>surface.locator('[data-brain-map-density-toggle]');
   const exactReads=async (n,where)=>{await page.waitForTimeout(100);assert.deepEqual(requests.slice(n),[],where+': '+JSON.stringify(requests.slice(n)));};
   const quiet=async()=>{let prior=-1,stable=0;for(let i=0;i<80;i++){await page.waitForTimeout(125);const current=requests.length;if(current===prior)stable++;else stable=0;prior=current;if(stable>=8)return current;}throw Error('existing workspace reads did not settle');};
   function expectedFromActual(after=0){
    const matching=results.slice(after).filter(row=>row.request.anchor===scope.anchor&&row.success===true);
    const workspace=matching.filter(row=>row.request.type.endsWith('/workspace')&&row.request.device&&Array.isArray(row.result?.members)&&Array.isArray(row.result?.sensors?.items)).at(-1)?.result;
    const topology=matching.filter(row=>row.request.type.endsWith('/brain_topology')&&Array.isArray(row.result?.rules)).at(-1)?.result;
    assert(workspace&&topology,'actual scoped workspace and topology responses present');assert.equal(workspace.sensors.truncated,false);
    const ids=new Set([...workspace.members.map(row=>row.entity),...workspace.sensors.items.map(row=>row.entity),
     ...(workspace.device_scope?.devices??[]).flatMap(row=>row.entities),...(workspace.device_scope?.players??[]),...topology.rules.map(row=>row.entity)]);
    assert(ids.size>40&&ids.size<100,JSON.stringify([...ids]));
    const rule=topology.rules.find(row=>row.entity===scope.rule);assert(rule,'actual loaded fixture automation is scoped');
    assert(rule.sources.some(row=>row.entity===scope.trigger));assert(rule.targets.includes(scope.target));
    return ids;
   }
   async function allPages(surface,expected,label){
    const map=stage(surface);assert.equal(await map.getAttribute('data-brain-coverage-map'),null);
    await toggle(surface).press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'groups');
    assert.match(await surface.locator('[data-brain-coverage-status]').textContent(),new RegExp('^'+expected.size+' geladene bestätigte Entitäten'));
    const keys=await map.locator('[data-brain-coverage-group]').evaluateAll(nodes=>nodes.map(el=>el.dataset.brainCoverageGroup));
    assert.deepEqual(sort(keys),sort(new Set([...expected].map(group))));
    const seen=[];let pages=0,relations=0,maxEdges=0;
    for(const key of keys){
     const groupMarker=map.locator('[data-brain-coverage-group="'+key+'"]');assert(!await groupMarker.evaluate(el=>el.hidden));
     assert.equal(await groupMarker.locator('strong').textContent(),[...expected].filter(id=>group(id)===key).length+' Entitäten');
     await groupMarker.press('Enter');assert.equal(await map.getAttribute('data-brain-coverage-map'),'page');
     while(true){
      const primary=await map.locator('[data-brain-coverage-role="primary"]').evaluateAll(els=>els.map(el=>el.dataset.brainKey));
      assert(primary.every(id=>expected.has(id)&&group(id)===key));seen.push(...primary);pages++;
      while(true){
       const rows=await map.locator('[data-brain-key]').evaluateAll(els=>els.map(el=>({id:el.dataset.brainKey,hidden:el.hidden})));assert(rows.length<=40&&rows.every(row=>expected.has(row.id)));
       assert.equal(new Set(rows.map(row=>row.id)).size,rows.length);
       const geometry=await assertDenseRelationGeometry(surface,map);
       maxEdges=Math.max(maxEdges,geometry.known);relations++;
       const rel=surface.locator('[data-pager="coverage-relations"]').getByRole('button',{name:'Weitere Verbindungen',exact:true});if(!await rel.count()||!await rel.isEnabled())break;await rel.press('Enter');
      }
      const next=surface.locator('[data-pager="coverage-entities"]').getByRole('button',{name:'Weitere Kartenpunkte',exact:true});if(!await next.count()||!await next.isEnabled())break;await next.press('Enter');
     }
     await surface.locator('[data-brain-coverage-back]').press('Enter');
    }
    assert.deepEqual(sort(seen),sort(expected));assert.equal(new Set(seen).size,expected.size);
    assert(maxEdges>=2,'real configured trigger and target topology relationships represented');
    console.log(data.version,packaged?'App':'Native',width,label,expected.size,'exact actual scope IDs across',pages,'entity and',relations,'relation pages; max actual configured edges',maxEdges);
   }
   await toggle(brain).waitFor();let expected=expectedFromActual();assert.deepEqual(scope.ids.filter(id=>!expected.has(id)),[],'missing fixture IDs from actual admitted workspace; actual size='+expected.size+'; extra='+JSON.stringify([...expected].filter(id=>!scope.ids.includes(id))));
   if(inventoryHomonyms){
    const pair=scope.homonyms;assert.equal(pair?.length,2);assert.equal(new Set(pair.map(row=>row.entity)).size,2);assert.equal(new Set(pair.map(row=>row.registry_id)).size,2);
    assert(pair.every(row=>expected.has(row.entity)&&row.name==='Fixture Dense Identical Outlet'&&row.state==='off'));
    const initial=await fixture('audit');assert.deepEqual(initial.homonyms,pair);assert.equal(initial.service_calls,0);
    const beforeGroup=await quiet();
    const counters=()=>({wire:wireCount,http:httpCount,scoped:requests.length,writes:writes.length,pages:context.pages().length,hostURL:page.url()});
    const jump=()=>assertCurrentContentSkip({page,view,rootPanel,brain,packaged,actor,anchor:scope.anchor,counters,
     settle:n=>exactReads(n,'current content skip settled')});
    await jump();await exactReads(beforeGroup,'current keyboard content jump, no extra read');
    await toggle(brain).press('Enter');assert.equal(await stage(brain).getAttribute('data-brain-coverage-map'),'groups');
    const inventory=brain.locator('[data-brain-complete-inventory]');await inventory.waitFor();
    assert.equal(await inventory.getByRole('button',{name:'Fixture Dense Identical Outlet: Entitätsdetails öffnen',exact:true}).count(),0);
    const uniq=inventory.locator('[data-brain-inventory-entity="'+scope.trigger+'"]');await uniq.waitFor();assert.equal(await uniq.locator('.brain-inventory-identity').count(),0);
    const prior=await rootPanel.evaluate((panel,{actor,anchor,ids,packaged})=>{
     const w=panel.ownerDocument.defaultView,parent=packaged?w.parent:w,root=parent.document.querySelector('home-assistant');
     assertHost();function assertHost(){if(panel.ha.user.id!==actor||root.hass.user.id!==actor||panel.brainResume?.anchor!==anchor||!panel.ha.connection.connected||!root.hass.connection.connected||
       ids.some(id=>panel.ha.states[id]?.entity_id!==id||panel.ha.states[id].state!=='off'||panel.ha.states[id].attributes?.friendly_name!=='Fixture Dense Identical Outlet'||packaged&&!panel.appOwnedEntityHost(w,actor,id)))throw Error('wrong genuine App/native actor, state or stock host');}
     w.inventoryHomonymProbe={panel,doc:panel.ownerDocument,conn:panel.ha.connection,root,hostConn:root.hass.connection,actor,anchor:panel.brainResume.anchor,seq:panel.seq,events:[],url:w.location.href,hostURL:parent.location.href};
     parent.addEventListener('hass-more-info',event=>{if(!packaged||event.composedPath().includes(w.frameElement))w.inventoryHomonymProbe.events.push(event.detail.entityId);},true);
     return parent.location.href;
    },{actor,anchor:scope.anchor,ids:pair.map(row=>row.entity),packaged});
    await exactReads(beforeGroup,'confirmed inventory toggle/identity, no new read');
    const modal=page.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]'),closeModal=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();
    for(const entry of pair){
     const row=inventory.locator('[data-brain-inventory-entity="'+entry.entity+'"]'),label=row.locator('.brain-inventory-identity'),opener=row.getByRole('button',{name:entry.name+' ('+entry.entity+'): Entitätsdetails öffnen',exact:true});
     await label.waitFor();assert.equal(await label.textContent(),entry.entity);assert.equal(await row.locator('.brain-inventory-value').textContent(),'Aus');
     assert(await row.evaluate(el=>{const a=el.querySelector('.brain-inventory-identity').getBoundingClientRect(),b=el.getBoundingClientRect();return a.left>=b.left-.5&&a.right<=b.right+.5&&el.scrollWidth<=el.clientWidth+2&&el.querySelector('button').getBoundingClientRect().height>=44;}));
     await opener.focus();const n=await quiet();await opener.press('Enter');
     await dialog.waitFor({state:'attached'});await closeModal.waitFor({state:'visible'});assert.equal(await modal.evaluate(node=>node._entityId??node.entityId),entry.entity);
     assert.equal(await rootPanel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true}).count(),0);
     const modalBefore=counters(),skip=packaged?view.locator('body > button.skip-link'):rootPanel.locator('button.ps-workspace-content-skip');
     await assertStockOriginalKeyboardBoundary(page,modal,dialog,closeModal,skip);
     await exactReads(modalBefore.scoped,'stock modal keyboard traversal, no extra read');
     assert.deepEqual(counters(),modalBefore,'stock modal keyboard traversal does not leave or reload the current dialog');
     await closeModal.click();await dialog.waitFor({state:'detached'});await page.waitForURL(prior,{timeout:5000});
     await opener.evaluate(el=>new Promise((resolve,reject)=>{const end=Date.now()+2500;const poll=()=>el.getRootNode().activeElement===el?resolve():Date.now()>end?reject(Error('stock original focus not restored')):setTimeout(poll,20);poll();}));
     const delta=requests.slice(n);assert.equal(delta.length,packaged?1:0,JSON.stringify(delta));if(packaged){assert.equal(delta[0].type,'pilotsuite_single_action/workspace');assert.equal(delta[0].anchor,scope.anchor);}
     assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);assert.equal(popupCount,0);
    }
    const afterOriginals=await quiet();await jump();await exactReads(afterOriginals,'post-Original content jump, no extra read');
    const identity=await rootPanel.evaluate((panel,packaged)=>{const w=panel.ownerDocument.defaultView,q=w.inventoryHomonymProbe,parent=packaged?w.parent:w;return {panel:q.panel===panel,doc:q.doc===panel.ownerDocument,connection:q.conn===panel.ha.connection&&q.conn.connected===true,actor:q.actor===panel.ha.user.id&&q.actor===q.root.hass.user.id,host:q.hostConn===q.root.hass.connection&&q.root===parent.document.querySelector('home-assistant'),scope:q.anchor===panel.brainResume?.anchor&&q.seq===panel.seq,url:q.url===w.location.href&&q.hostURL===parent.location.href,events:q.events};},packaged);
    assert.deepEqual(identity,{panel:true,doc:true,connection:true,actor:true,host:true,scope:true,url:true,events:pair.map(row=>row.entity)});
    const final=await fixture('audit');assert.deepEqual(final.homonyms,pair);assert.equal(final.service_calls,0);
    if(packaged)for(const name of ['zone-v27.js','brain-v7.js'])assert.equal(served[name],createHash('sha256').update(fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/app-panel',name))).digest('hex'));
    console.log('PASS genuine homonymous confirmed inventory',data.version,packaged?'App':'Native',width,'two distinct real same-name/same-state registered outlets, visible exact IDs and distinct accessible original actions, exact actual stock modal and return focus, same actor/socket/doc/URLs, ordinary deliberate scope read only, zero services');
    await context.close();continue;
   }
   let n=await quiet();await allPages(brain,expected,'Full');await exactReads(n,'Full group/page');assert.deepEqual(writes,[]);
   // Exact existing Original from a confirmed group (actual stock modal), no action.
   await stage(brain).locator('[data-brain-coverage-group="lights"]').press('Enter');
   const opener=stage(brain).locator('[data-brain-key="'+scope.original+'"]');await opener.waitFor({state:'attached'});
   const prior=await rootPanel.evaluate((panel,{actor,id,packaged})=>{
    const w=panel.ownerDocument.defaultView,parent=packaged?w.parent:w,root=parent.document.querySelector('home-assistant');
    if(packaged&&!panel.appOwnedEntityHost(w,actor,id))throw Error('actual App owning stock host not recognized');
    w.denseProbe={panel,doc:panel.ownerDocument,conn:panel.ha.connection,root,hostConn:root.hass.connection,actor,events:[]};
    parent.addEventListener('hass-more-info',event=>{if(!packaged||event.composedPath().includes(w.frameElement))w.denseProbe.events.push(event.detail.entityId);},true);
    return parent.location.href;
   },{actor,id:scope.original,packaged});
   n=await quiet();await opener.press('Enter');const modal=page.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]'),closeModal=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();
   await dialog.waitFor({state:'attached'});await closeModal.waitFor({state:'visible'});assert.equal(await modal.evaluate(node=>node._entityId??node.entityId),scope.original);
   await closeModal.click();await dialog.waitFor({state:'detached'});await page.waitForURL(prior,{timeout:5000});
   await opener.evaluate(el=>new Promise((resolve,reject)=>{const end=Date.now()+2500;const poll=()=>el.getRootNode().activeElement===el?resolve():Date.now()>end?reject(Error('stock original focus not restored')):setTimeout(poll,20);poll();}));
   const identity=await rootPanel.evaluate(panel=>{const w=panel.ownerDocument.defaultView,q=w.denseProbe,root=q.root;return {panel:q.panel===panel,doc:q.doc===panel.ownerDocument,connection:q.conn===panel.ha.connection&&q.conn.connected===true,actor:q.actor===panel.ha.user.id&&q.actor===root.hass.user.id,host:q.hostConn===root.hass.connection,events:q.events};});
   assert.deepEqual(identity,{panel:true,doc:true,connection:true,actor:true,host:true,events:[scope.original]});
   const delta=requests.slice(n);assert.equal(delta.length,packaged?1:0,JSON.stringify(delta));if(packaged){assert.equal(delta[0].type,'pilotsuite_single_action/workspace');assert.equal(delta[0].anchor,scope.anchor);}
   assert.equal(context.pages().length,1);assert.equal(popupCount,0);assert.deepEqual(writes,[]);
   console.log(data.version,packaged?'App':'Native',width,'exact stock Original',scope.original,'returned exact keyboard focus and actual session/URL, deliberate reads',delta.length);
   // Real Entity Registry update in isolated Core, no mocked browser authority.
   const oldBrain=await brain.elementHandle();const oldPage=await brain.locator('[data-brain-coverage-back]').elementHandle();
   n=await quiet();const revoked=await fixture('registry_revoke');assert.equal(revoked.admitted,false);assert.equal(revoked.same_device,false);assert.equal(revoked.service_calls,0);
   await brain.getByRole('heading',{name:'Zonenzuordnung nicht mehr bestätigt'}).waitFor({timeout:20000});
   assert.equal(await oldBrain.evaluate(el=>el.isConnected),true,'same mounted Brain withdraws actual registry revocation');
   assert.equal(await brain.locator('[data-brain-complete-inventory],.brain-region,[data-brain-key]').count(),0);assert.equal(await oldPage.evaluate(el=>el.isConnected),false);
   const retry=rootPanel.getByRole('button',{name:'Zone im Brain neu lesen',exact:true});await retry.waitFor();await oldPage.evaluate(el=>el.click());await exactReads(n,'Full actual revoke and stale page (baseline before event)');
   let r=results.length;await retry.click();await brain.getByRole('heading',{name:'Zonenkarte: native presence 2'}).waitFor();await toggle(brain).waitFor();expected=expectedFromActual(r);assert(!expected.has(scope.revoke));
   const restored=await fixture('restore');assert.equal(restored.admitted,true);assert.equal(restored.same_device,true);await retry.waitFor();r=results.length;await retry.click();await toggle(brain).waitFor();expected=expectedFromActual(r);assert.deepEqual(scope.ids.filter(id=>!expected.has(id)),[],'missing fixture IDs from actual admitted workspace; actual size='+expected.size+'; extra='+JSON.stringify([...expected].filter(id=>!scope.ids.includes(id))));
   console.log(data.version,packaged?'App':'Native',width,'actual registry revoke cleared same mounted Brain and stale page; explicit re-read removed member; actual restore+explicit re-read recovered');
   // Existing Habitus-Zone menu and Mini-Brain (no new test transport).
   if(zoneSecondaryHomonyms)groupWire.startZone();
   if(packaged){const branch=view.locator('.ps-sidebar-zones');if(!await branch.isVisible())await view.getByRole('button',{name:'Menü öffnen',exact:true}).click();await branch.waitFor();if(!await branch.evaluate(el=>el.open))await branch.locator(':scope > summary').click();await branch.getByRole('link',{name:'Zonenübersicht',exact:true}).click();}
   else await rootPanel.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'Habitus-Zonen',exact:true}).click();
   const overview=rootPanel.locator('[data-ps-zone-overview]');await rootPanel.locator('[data-ps-zone-overview], [data-ps-mini-brain]').first().waitFor();
   r=results.length;
   if(await overview.count())await overview.getByRole('button',{name:/^native presence 2(?:\s|$)/}).click();
   if(zoneSecondaryHomonyms)await assertNativeZoneSecondaryHomonyms({page,rootPanel,scope,actor,width,groupWire,quiet,fixture,writes,context,popupCount:()=>popupCount});
   const mini=rootPanel.locator('[data-ps-mini-brain]');await mini.waitFor();if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
   await mini.getByRole('heading',{name:'Zonenkarte: native presence 2'}).waitFor();await toggle(mini).waitFor();
   expected=expectedFromActual(r);assert.deepEqual(scope.ids.filter(id=>!expected.has(id)),[],'missing fixture IDs from actual admitted workspace; actual size='+expected.size+'; extra='+JSON.stringify([...expected].filter(id=>!scope.ids.includes(id))));n=await quiet();await allPages(mini,expected,'Mini');await exactReads(n,'Mini group/page');
   // The existing Mini disclosure remains mounted while its exact selected
   // renderer is withdrawn. No automatic re-read or old page resurrection.
   await stage(mini).locator('[data-brain-coverage-group="sensors"]').press('Enter');
   const priorMini=await mini.elementHandle(),oldMiniPage=await mini.locator('[data-brain-coverage-back]').elementHandle();
   const miniRevoke=await fixture('registry_revoke');assert.equal(miniRevoke.admitted,false);assert.equal(miniRevoke.same_device,false);assert.equal(miniRevoke.service_calls,0);
   await mini.getByText('Zonenzuordnung nicht mehr aktuell. Bitte erneut lesen.',{exact:true}).waitFor({timeout:20000});
   assert.equal(await priorMini.evaluate(el=>el.isConnected&&el.open),true);assert.equal(await mini.locator('.brain-region,[data-brain-complete-inventory]').count(),0);
   assert.equal(await oldMiniPage.evaluate(el=>el.isConnected),false);await oldMiniPage.evaluate(el=>el.click());await exactReads(n,'Mini stale page after actual revoke');
   const miniRetry=mini.getByRole('button',{name:'Zonenstruktur neu lesen',exact:true});r=results.length;await miniRetry.click();await toggle(mini).waitFor();expected=expectedFromActual(r);assert(!expected.has(scope.revoke));
   const miniRestore=await fixture('restore');assert.equal(miniRestore.admitted,true);assert.equal(miniRestore.same_device,true);await miniRetry.waitFor();r=results.length;await miniRetry.click();await toggle(mini).waitFor();expected=expectedFromActual(r);assert.deepEqual(scope.ids.filter(id=>!expected.has(id)),[]);
   console.log(data.version,packaged?'App':'Native',width,'actual registry revoke kept existing Mini disclosure mounted, removed old graph/page, no auto read, explicit fresh reread and restore');
   const audit=await fixture('audit');assert.equal(audit.service_calls,0);assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);assert.equal(popupCount,0);
   groupWire.final();
   console.log('PASS genuine dense Brain',data.version,packaged?'App':'Native',width,'Full+Mini actual scope and registry revoke/recovery; no per-page extra scoped/Recorder read or device/service command');
   await context.close();
   groupWire.final();if(zoneSecondaryHomonyms)console.log('PASS genuine Native grouped secondary homonyms '+width+' after existing dense case and context close');
  }
 }finally{await browser?.close();for(const f of [core,app].filter(Boolean)){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
