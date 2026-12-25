'use strict';
// Actual current HTML marker hit-testing; no invented overlap, hardware or HA.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{for(const app of [false,true])for(const width of [320,1280]){
const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===320,reducedMotion:width===320?'reduce':'no-preference'}),root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action'),origin='https://brain-hit-choice.fixture';page.setDefaultTimeout(9000);
const assets={'brain-v7.js':app?'brain-v7.js':'native_brain.js','brain-scene-v5.js':app?'brain-scene-v5.js':'shared_brain_scene.js'};
await page.route(origin+'/**',req=>{const file=assets[new URL(req.request().url()).pathname.split('/').pop()];return file?req.fulfill({path:path.join(root,file),contentType:'application/javascript'}):req.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style>'+(app?'<ps-zone-action data-pilot-app-shell="true"></ps-zone-action>':'<ps-zone-action></ps-zone-action>')});});await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});

const panel=page.locator('ps-zone-action');await panel.evaluate(el=>{
 const anchor='binary_sensor.office';window.ops=[];window.host=el;window.originals=[];
 const roster=Array.from({length:6},(_,i)=>({entity:'light.fixture_'+i,name:'Fixture '+i}));
 const states=Object.fromEntries(roster.map(row=>[row.entity,{entity_id:row.entity,state:'off',attributes:{friendly_name:row.name}}]));
 states['camera.fixture']={entity_id:'camera.fixture',state:'idle',attributes:{friendly_name:'Fixture Kamera'}};
 const devices=[{id:'desk',name:'Schreibtisch',entities:['light.fixture_0','light.fixture_1']},{id:'other',name:'Nebenplatz',entities:['light.fixture_2','light.fixture_3']},{id:'camera',name:'Kamera',entities:['camera.fixture']}];
 el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states,entities:{},panelContract:{mode:'native',legacy:false},callWS:async req=>{
  ops.push(req);if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Arbeitsbereich',presence:'off',members:roster.concat({entity:'camera.fixture',name:'Fixture Kamera'}),sensors:{items:[],truncated:false},device_scope:{devices,cameras:['camera.fixture']},subrooms:[],scenes:[],thermostats:[],vacuums:[]}: {zones:[{anchor,name:'Arbeitsbereich',state:'off'}]};
  if(req.type.endsWith('/brain_topology'))return {rules:[]};if(req.type.endsWith('/brain_runs'))return {runs:[]};return {};
 }};
 document.addEventListener('hass-more-info',e=>originals.push(e.detail.entityId));el.openView('brain',{anchor});
});
const stage=scope=>scope.locator('.brain-figure');
const geometry=scope=>stage(scope).locator('.brain-region[data-brain-key]').evaluateAll(markers=>markers.map(m=>{const s=m.closest('.brain-figure').getBoundingClientRect(),r=m.getBoundingClientRect();return m.hidden?[m.dataset.brainKey,true]:[m.dataset.brainKey,Math.round(r.left+r.width/2-s.left-s.width/2),Math.round(r.top+r.height/2-s.top-s.height/2),false];}));
const row=(scope,id)=>scope.locator('details[data-brain-search-device="'+id+'"]'),outer=scope=>scope.locator('details.brain-zone-device-index');
async function open(mode){
 await page.evaluate(mode=>host.openView(mode==='full'?'brain':'zones',{anchor:'binary_sensor.office'}),mode);
 let scope=panel;if(mode==='mini'){scope=panel.locator('[data-ps-mini-brain]');await scope.waitFor();if(!await scope.evaluate(el=>el.open))await scope.locator('summary').first().click();}
 await scope.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();await stage(scope).locator('button[data-brain-key="device:desk"]').waitFor({state:'attached'});await page.waitForTimeout(100);return scope;
}
async function hit(scope,id){
 return stage(scope).evaluate((el,id)=>{el.scrollIntoView({block:'center'});const root=el.getRootNode(),m=[...el.querySelectorAll('button[data-brain-key]')].find(x=>x.dataset.brainKey===id);if(!m||m.hidden||m.tabIndex<0)return null;
 const r=m.getBoundingClientRect(),x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2),hits=[...new Set(root.elementsFromPoint(x,y).map(n=>n.closest?.('button[data-brain-key]')).filter(n=>n&&el.contains(n)&&!n.hidden&&n.tabIndex>=0))];return hits.length===1&&hits[0]===m?{x,y}:null;},id);
}
async function target(scope,id){
 await scope.locator('[data-camera=reset]').click();let point=await hit(scope,id);
 for(let i=0;!point&&i<24;i++){await scope.locator('[data-camera=ArrowLeft]').click();point=await hit(scope,id);}
 assert(point,'no genuine unique current target '+id);return point;
}
async function click(point){if(width===320)await page.touchscreen.tap(point.x,point.y);else await page.mouse.click(point.x,point.y);}
const wait=()=>page.waitForTimeout(600),calls=()=>page.evaluate(()=>ops.length),originals=()=>page.evaluate(()=>originals.slice());
async function opened(scope,id){assert.equal(await outer(scope).evaluate(n=>n.open),true);assert.equal(await row(scope,id).evaluate(n=>n.open),true);}
async function center(scope,id){await wait();const r=(await geometry(scope)).find(x=>x[0]==='device:'+id);assert(r&&r[3]===false&&Math.abs(r[1])<=2&&Math.abs(r[2])<=2,JSON.stringify(r));}
for(const mode of ['full','mini']){
 let scope=await open(mode),point=await target(scope,'device:desk'),prior=await geometry(scope),baseline=await calls();
 if(width===1280){await page.mouse.move(point.x,point.y);await wait();assert.deepEqual(await geometry(scope),prior,'hover alone must not change camera');}
 await click(point);await opened(scope,'desk');await center(scope,'desk');assert.notDeepEqual(await geometry(scope),prior);
 assert.equal(await row(scope,'desk').locator('summary').evaluate(n=>n.getRootNode().activeElement===n),true);
 assert.equal(await row(scope,'desk').getByRole('button',{name:'Gerät im Brain öffnen'}).count(),1);
 // Closing by actual summary click restores prior camera, preserving native details semantics.
 await row(scope,'desk').locator('summary').click();await wait();assert.equal(await row(scope,'desk').evaluate(n=>n.open),false);assert.deepEqual(await geometry(scope),prior);
 assert.equal(await calls(),baseline);assert.deepEqual(await originals(),[]);
 point=await target(scope,'device:desk');prior=await geometry(scope);await click(point);await center(scope,'desk');await outer(scope).locator(':scope > summary').click();await wait();assert.equal(await outer(scope).evaluate(n=>n.open),false);assert.deepEqual(await geometry(scope),prior);
 // Early genuine collapse must restore even if animation had not settled.
 point=await target(scope,'device:desk');prior=await geometry(scope);await click(point);await opened(scope,'desk');
 const earlyFlight=await stage(scope).evaluate(el=>el.hasAttribute('data-brain-flight'));
 await row(scope,'desk').locator('summary').click();await wait();assert.deepEqual(await geometry(scope),prior);assert.equal(await stage(scope).evaluate(el=>el.hasAttribute('data-brain-flight')),false);
 // A different list row/operation cancels without stale restore.
 point=await target(scope,'device:desk');prior=await geometry(scope);await click(point);await center(scope,'desk');const focused=await geometry(scope);
 await row(scope,'other').locator('summary').click();await row(scope,'desk').locator('summary').click();await wait();assert.deepEqual(await geometry(scope),focused);assert.notDeepEqual(focused,prior);
 // Rapid other-row activation cancels even a not-yet-settled flight.
 point=await target(scope,'device:desk');await click(point);await opened(scope,'desk');
 const rapidFlight=await stage(scope).evaluate(el=>el.hasAttribute('data-brain-flight'));
 await row(scope,'other').locator('summary').click();const canceled=await geometry(scope);await row(scope,'desk').locator('summary').click();await wait();
 assert.deepEqual(await geometry(scope),canceled);assert.equal(await stage(scope).evaluate(el=>el.hasAttribute('data-brain-flight')),false);
 if(width===1280)assert(earlyFlight||rapidFlight,'real animated flight observed before immediate collapse/other-row');
 // Manual camera control cancels prior binding; collapse must not undo it.
 point=await target(scope,'device:desk');prior=await geometry(scope);await click(point);await center(scope,'desk');await scope.locator('[data-camera=ArrowLeft]').click();const manual=await geometry(scope);await row(scope,'desk').locator('summary').click();await wait();assert.deepEqual(await geometry(scope),manual);assert.notDeepEqual(manual,prior);
 if(mode==='full'){
  // Deliberate keyboard search is an intervening operation, not a close.
  const search=scope.getByRole('searchbox',{name:'Brain durchsuchen',exact:true});
  point=await target(scope,'device:desk');prior=await geometry(scope);await click(point);await center(scope,'desk');
  const inputFocused=await geometry(scope);await search.fill('Schreibtisch');await row(scope,'desk').locator('summary').click();await wait();assert.deepEqual(await geometry(scope),inputFocused);assert.notDeepEqual(inputFocused,prior);
  // Escape can cancel independently even with an existing search term.
  point=await target(scope,'device:desk');prior=await geometry(scope);await click(point);await center(scope,'desk');
  const escapeFocused=await geometry(scope);await search.press('Escape');await row(scope,'desk').locator('summary').click();await wait();assert.deepEqual(await geometry(scope),escapeFocused);assert.notDeepEqual(escapeFocused,prior);
 }
 if(app){
  // The actual App utility path pauses the existing renderer without
  // requiring its remount. A later old details collapse cannot restore.
  point=await target(scope,'device:desk');prior=await geometry(scope);await click(point);await center(scope,'desk');
  const pausedPose=await geometry(scope),sameRow=await row(scope,'desk').elementHandle(),pauseBefore=await calls();
  await page.locator('body > ps-zone-action').evaluate(el=>{if(el!==window.host||typeof el.pauseBrainActivity!=='function')throw Error('missing exact root App pause hook');el.pauseBrainActivity();});
  assert.equal(await sameRow.evaluate(el=>el.isConnected&&el.open),true);assert.deepEqual(await geometry(scope),pausedPose);
  await row(scope,'desk').locator('summary').click();await wait();assert.deepEqual(await geometry(scope),pausedPose);assert.notDeepEqual(pausedPose,prior);assert.equal(await calls(),pauseBefore);
 }
 assert.equal(await calls(),baseline,'all ordinary list operations add no reads');
 if(mode==='full'){
  // Same-row semantic drill restores prior zone bookmark before entering.
  point=await target(scope,'device:desk');prior=await geometry(scope);await click(point);await center(scope,'desk');
  const beforeDrill=await calls();assert.equal(beforeDrill,baseline);
  await row(scope,'desk').getByRole('button',{name:'Gerät im Brain öffnen'}).click();await scope.getByRole('heading',{name:'Gerätekarte: Schreibtisch'}).waitFor();await wait();
  await scope.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Arbeitsbereich'}).click();await scope.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();assert.deepEqual(await geometry(scope),prior);
  const drillReads=await page.evaluate(n=>ops.slice(n),beforeDrill);console.log('existing semantic device controls reads',JSON.stringify(drillReads));
  assert.deepEqual(drillReads,[0,1].map(i=>({type:'pilotsuite_single_action/inspect',anchor:'binary_sensor.office',entity:'light.fixture_'+i})),'only existing exact deep-device control inspections');baseline=await calls();
 }
 // Programmatic list activation preserves current ordinary behavior, doesn't create camera focus.
 point=await target(scope,'device:desk');prior=await geometry(scope);
 await stage(scope).locator('button[data-brain-key="device:desk"]').evaluate(n=>n.click());await opened(scope,'desk');await wait();assert.deepEqual(await geometry(scope),prior);
 // Camera device marker only opens its existing list; no focus or still/live route.
 point=await target(scope,'device:camera');prior=await geometry(scope);await click(point);await opened(scope,'camera');await wait();assert.deepEqual(await geometry(scope),prior);
 const delta=await page.evaluate(n=>ops.slice(n).map(r=>r.type),baseline);console.log('actual baseline delta',JSON.stringify(delta));assert.equal(await calls(),baseline);assert.deepEqual(await originals(),[]);
 // Actual view lifecycle disposes the exact old details and its toggle.
 point=await target(scope,'device:desk');await click(point);await center(scope,'desk');
 const old=await row(scope,'desk').elementHandle();await page.evaluate(mode=>host.openView(mode==='full'?'zones':'brain',{anchor:'binary_sensor.office'}),mode);
 scope=await open(mode);await scope.locator('[data-camera=ArrowLeft]').click();const newPose=await geometry(scope),afterScope=await calls();
 assert.equal(await old.evaluate(el=>el.isConnected),false);await old.evaluate(el=>{el.open=false;el.dispatchEvent(new Event('toggle'));});await wait();
 assert.deepEqual(await geometry(scope),newPose);assert.equal(await calls(),afterScope);assert.deepEqual(await originals(),[]);
 console.log(app?'App':'Native',width,mode,'device list exact marker focus; early child/outer collapse, rapid other-row, manual, semantic prior bookmark, stale scope, untrusted and camera exclusion; zero ordinary added reads/actions');
}
await page.close();
}}finally{await browser.close()}})().catch(error=>{console.error(error);process.exitCode=1;});
