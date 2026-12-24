'use strict';
// Genuine stock HA's 13 registered zones; only called by existing host harness.
const assert=require('node:assert/strict');
module.exports=async({page,view,panel,packaged,width,actor,data,fixture,brainWire,writes,context,mock})=>{
 const exactAnchors=data.native.map(row=>row.anchor).sort();assert.equal(exactAnchors.length,13);assert.equal(new Set(exactAnchors).size,13);
 const owner=await panel.evaluate(node=>({actor:node.ha?.user?.id,admin:node.ha?.user?.is_admin,connected:node.ha?.connection?.connected,app:node.dataset.pilotAppShell==='true'}));
 assert.deepEqual(owner,{actor,admin:true,connected:true,app:packaged});
 if(packaged)assert(mock.includes('supervisor/ingress/info'));assert.equal(context.pages().length,1);
 await page.emulateMedia({reducedMotion:'reduce'});
 if(packaged){
  const show=view.getByRole('button',{name:'Menü öffnen',exact:true});if(await show.isVisible())await show.click();
  await view.getByRole('link',{name:'3D-Brain',exact:true}).click();
 }else await panel.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'3D-Brain',exact:true}).click();
 await panel.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor({timeout:30000});
 const map=panel.locator('.brain-figure'),level=panel.locator('.brain-panel[data-brain-level="overview"]');
 await map.waitFor();await map.scrollIntoViewIfNeeded();
 const pins=map.locator('[data-brain-zone-name]');
 const roster=await pins.evaluateAll(nodes=>nodes.map(el=>({anchor:el.dataset.brainKey,name:el.dataset.brainZoneName,hidden:el.hidden})));
 assert.deepEqual(roster.map(row=>row.anchor).sort(),exactAnchors);assert.equal(new Set(roster.map(row=>row.name)).size,13);
 assert.equal(await map.locator('[data-zone-volume]').count(),13);
 const target=roster.find(row=>row.hidden);assert(target,'real 13-zone roster must expose a hidden marker for this regression');
 const exactPin=map.locator('[data-brain-key='+JSON.stringify(target.anchor)+']');
 const item=panel.locator('.brain-overview-zone:has(button[aria-label='+JSON.stringify(target.name+' auf Karte zeigen')+'])');
 assert.equal(await item.count(),1);assert.equal(await item.locator('.brain-overview-name').textContent(),target.name);
 const control=item.getByRole('button',{name:target.name+' auf Karte zeigen',exact:true});
 const reset=panel.locator('[data-camera=reset]'),right=panel.locator('[data-camera=ArrowRight]');
 const before=JSON.stringify(brainWire);
 const checkNoRead=()=>{assert.equal(JSON.stringify(brainWire),before,'presentation issued a new scoped/aggregate/Recorder request');assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);};
 const checkOverview=async()=>{assert.equal(await level.count(),1);assert.deepEqual((await pins.evaluateAll(nodes=>nodes.map(el=>el.dataset.brainKey))).sort(),exactAnchors);};
 // Actual exact hidden list row, no automatic drill; focus transferred to actual map hit target.
 await control.focus();assert(await exactPin.evaluate(el=>el.hidden));
 await control.press('Enter');await exactPin.waitFor({state:'visible'});
 assert(await exactPin.evaluate(el=>{const rect=el.getBoundingClientRect(),root=el.getRootNode(),hit=root.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
  return root.activeElement===el&&(hit===el||el.contains(hit))&&rect.width>=44&&rect.height>=44;}));
 await checkOverview();checkNoRead();
 console.log(data.version,packaged?'App-host':'Native',width,'PASS actual 13 registered zones, hidden exact named row reveal visible reachable pin/focus; no drill/read/action');
 // Ordinary camera flight interrupted by actual manual camera control.
 await page.emulateMedia({reducedMotion:'no-preference'});await reset.click();
 await control.focus();await control.press('Enter');await map.locator(':scope[data-brain-flight=active]').waitFor();
 await right.click();await page.waitForTimeout(520);
 assert.equal(await map.getAttribute('data-brain-flight'),null);assert.equal(await exactPin.evaluate(el=>el.getRootNode().activeElement===el),false);
 await checkOverview();checkNoRead();
 // New deliberate flight completes independently.
 await reset.click();await control.focus();await control.press('Enter');await map.locator(':scope[data-brain-flight=active]').waitFor();
 await map.locator(':scope[data-brain-flight=active]').waitFor({state:'detached'});
 assert(await exactPin.evaluate(el=>!el.hidden&&el.getRootNode().activeElement===el));
 await checkOverview();checkNoRead();
 console.log('PASS actual manual interruption and new exact completion keep scope/focus and zero additional reads');
 // Hold precisely the first real reveal RAF callback, not the underlying
 // product path or any authoritative state. This avoids a 420ms race with
 // genuine HA session revocation: authorization is revoked by Core itself.
 await reset.click();
 await panel.evaluate(async(node,packaged)=>{
  const w=node.ownerDocument.defaultView,stage=node.shadowRoot.querySelector('.brain-figure');
  const url=packaged?new URL('assets/app-panel/brain-scene-v5.js',w.location.href).href:new URL('/pilotsuite-single-action/brain-scene-v5.js',w.location.href).href;
  const {BrainScene}=await import(url),original=BrainScene.prototype.flyTo;
  w.fixtureHeldReveal=null;
  BrainScene.prototype.flyTo=function(key,options){
   if(this.stage!==stage||options?.revealNamed!==true)return original.call(this,key,options);
   const raf=w.requestAnimationFrame;let intercepted=false;
   w.requestAnimationFrame=fn=>{if(intercepted)return raf.call(w,fn);intercepted=true;w.fixtureHeldReveal=fn;return -991;};
   try{return original.call(this,key,options);}finally{w.requestAnimationFrame=raf;BrainScene.prototype.flyTo=original;}
  };
 },packaged);
 await control.focus();await control.press('Enter');await map.locator(':scope[data-brain-flight=active]').waitFor();
 const oldPin=await exactPin.elementHandle(),oldMap=await map.elementHandle();
 assert(await oldMap.evaluate(el=>typeof el.ownerDocument.defaultView.fixtureHeldReveal==='function'));
 checkNoRead();
 const revoked=await fixture('session_revoke');assert.equal(revoked.service_calls,0);
 // Genuine stock auth closes the old session; allow its real asynchronous delivery.
 const deadline=Date.now()+15000;
 while(Date.now()<deadline){
  if(await oldMap.evaluate(el=>!el.isConnected||!el.hasAttribute('data-brain-flight')).catch(()=>true))break;
  await page.waitForTimeout(40);
 }
 // Execute the previously held presentation callback only if its actual
 // owning document remains; the product must refuse obsolete focus.
 const stale=await oldMap.evaluate(el=>{const w=el.ownerDocument.defaultView,fn=w.fixtureHeldReveal;
  w.fixtureHeldReveal=null;if(typeof fn==='function')fn(w.performance.now());return el.isConnected&&el.hasAttribute('data-brain-flight');}).catch(()=>false);
 assert.equal(stale,false,'revoked real actor left an obsolete camera flight active');
 assert.equal(await oldPin.evaluate(el=>el.isConnected&&el.getRootNode().activeElement===el).catch(()=>false),false,'obsolete actor focused old exact marker');
 assert.deepEqual(writes,[]);assert.equal(brainWire.slice(JSON.parse(before).length).filter(row=>row.type.endsWith('/brain_runs')||row.type.endsWith('/brain_topology')||row.anchor!==null).length,0);
 console.log('PASS genuine authenticated HA session revoked during held presentation flight; old scope/marker never gains focus and no scoped read/action');
};
