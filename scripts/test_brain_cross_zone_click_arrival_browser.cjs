'use strict';
// Actual canonical/packaged renderers with synthetic, deliberately scoped
// source/destination data. No HA, policy grant, service or hardware.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const sourceAnchor='binary_sensor.source',targetAnchor='binary_sensor.target',targetEntity='light.target';
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
try{for(const app of [false,true])for(const width of [320,1280]){
 const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
 const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===320,reducedMotion:'no-preference'}),errors=[],unexpected=[];
 page.on('pageerror',err=>errors.push(err.message));
 await page.route('http://cross-zone-arrival.fixture/**',route=>{
  const file=new URL(route.request().url()).pathname;
  if(file==='/brain.js')return route.fulfill({contentType:'text/javascript',path:path.join(root,app?'brain-v7.js':'native_brain.js')});
  if(file==='/brain-scene-v5.js')return route.fulfill({contentType:'text/javascript',path:path.join(root,app?'brain-scene-v5.js':'shared_brain_scene.js')});
  if(file==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main>'});
  unexpected.push(file);return route.abort();
 });
 await page.route(url=>url.hostname!=='cross-zone-arrival.fixture',route=>{unexpected.push('external');return route.abort();});
 await page.goto('http://cross-zone-arrival.fixture/');
 await page.evaluate(async({sourceAnchor,targetAnchor,targetEntity})=>{
  const {mountNativeBrain}=await import('/brain.js');
  const rule={entity:'automation.fixture_rule',name:'Quellregel',sources:[{kind:'state',entity:'binary_sensor.source'}],
   targets:[targetEntity],target_zones:{[targetEntity]:targetAnchor}};
  const destinationRule={entity:'automation.destination_rule',name:'Zielregel',sources:[{kind:'state',entity:'binary_sensor.target'}],targets:['light.target_member']};
  const sourceRows=[{entity:sourceAnchor,name:'Quelle'}],targetRows=[{entity:targetAnchor,name:'Ziel'},{entity:'light.target_member',name:'Ziellicht'}];
  // The actual configured cross-zone target is intentionally not an admitted
  // original in the newly read target's synthetic projection.
  const scope={devices:[],players:[],cameras:[],inventoryCoverage:{topologyUnavailable:false,sensorsIncomplete:false}};
  window.operations=[];window.activeAnchor=sourceAnchor;window.authorized=true;window.pendingDrill=null;
  window.brain=mountNativeBrain(document.querySelector('main'),[{anchor:sourceAnchor,name:'Quellzone'},{anchor:targetAnchor,name:'Zielzone'}],{
   selectionScopeCurrent:anchor=>authorized&&anchor===activeAnchor,observePaths:false,memberName:id=>id,
   onDrill:anchor=>{operations.push(['drill',anchor]);return new Promise(resolve=>{if(pendingDrill)throw Error('duplicate drill');window.pendingDrill={anchor,resolve};});},
   onSelect:id=>operations.push(['select',id]),onOriginalEntity:id=>operations.push(['original',id]),
   onSensorDetail:(id,row)=>operations.push(['history',id,row?.entity])});
  const show=anchor=>{
   window.activeAnchor=anchor;
   if(anchor===sourceAnchor)brain.showZone(anchor,[rule],[],true,false,sourceRows,scope);
   else brain.showZone(anchor,[destinationRule],[],true,false,targetRows,scope);
  };
  window.openSource=()=>{
   if(pendingDrill)throw Error('old held drill');
   window.authorized=true;
   // Reset the existing destination bookmark through its normal camera
   // control, then return to the exact source's existing rule card.
   show(targetAnchor);document.querySelector('[data-camera=reset]').click();
   show(sourceAnchor);assertRule();
  };
  function assertRule(){if(!brain.showConfiguredRule(sourceAnchor,rule.entity))throw Error('fixture rule unavailable');}
  window.renderDestination=()=>{if(pendingDrill?.anchor!==targetAnchor)throw Error('wrong destination');show(targetAnchor);};
  window.releaseDestination=()=>{const p=pendingDrill;if(!p)throw Error('no pending drill');window.pendingDrill=null;p.resolve();};
  window.pose=()=>{
   const stage=document.querySelector('.brain-figure'),r=stage.getBoundingClientRect();
   return [...stage.querySelectorAll('button.brain-region[data-brain-key]')].map(pin=>{
    const p=pin.getBoundingClientRect();return pin.hidden?[pin.dataset.brainKey,true]:
      [pin.dataset.brainKey,Math.round((p.left+p.width/2-r.left)*10)/10,Math.round((p.top+p.height/2-r.top)*10)/10,false];
   });
  };
  window.watchFlight=()=>{
   const stage=document.querySelector('.brain-figure'),w={active:false,frames:[],max:0};window.flightWitness=w;
   const until=performance.now()+800;
   const sample=stamp=>{
    if(stage.hasAttribute('data-brain-flight')){w.active=true;const snapshot=JSON.stringify(pose());if(w.frames.at(-1)!==snapshot)w.frames.push(snapshot);}
    if(stamp<until)requestAnimationFrame(sample);
    else w.done=true;
   };
   requestAnimationFrame(sample);
  };
  openSource();
 },{sourceAnchor,targetAnchor,targetEntity});
 const stage=page.locator('.brain-figure'),marker=stage.locator('[data-brain-key="light.target"]'),listEntry=page.locator('.brain-index [data-brain-node-entity="light.target"] button');
 const sourceHeading=page.getByRole('heading',{name:'Regelkarte: Quellregel',exact:true}),targetHeading=page.getByRole('heading',{name:'Zonenkarte: Zielzone',exact:true});
 const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const operations=()=>page.evaluate(()=>operations.slice());
 const activate=async node=>width===320?node.tap():node.click();
 async function prepare(){
  await page.evaluate(()=>openSource());await sourceHeading.waitFor();await frame();
  assert.equal(await marker.count(),1);assert.equal(await marker.getAttribute('data-node-type'),'output');
  assert.equal(await listEntry.count(),1);
  assert.equal(await stage.getAttribute('data-brain-flight'),null);
 }
 async function pointer(){
  for(const action of ['reset','ArrowLeft','ArrowRight','-','ArrowLeft','ArrowLeft']){
   await page.locator('[data-camera="'+action+'"]').click();await frame();
   await marker.scrollIntoViewIfNeeded();
   const hit=await marker.evaluate(pin=>{
    if(pin.hidden||pin.disabled||pin.tabIndex<0)return null;
    const r=pin.getBoundingClientRect(),x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);
    const stage=pin.closest('.brain-figure');
    const hits=[...new Set(pin.getRootNode().elementsFromPoint(x,y).map(n=>n.closest?.('button[data-brain-key]'))
      .filter(n=>n&&stage.contains(n)&&!n.hidden&&n.tabIndex>=0))];
    return hits.length===1&&hits[0]===pin?{x,y}:null;
   });
   if(hit){if(width===320)await page.touchscreen.tap(hit.x,hit.y);else await page.mouse.click(hit.x,hit.y);return;}
  }
  assert.fail('exact target marker not uniquely reachable');
 }
 async function named(){
  const index=page.locator('.brain-index');
  if(!await index.evaluate(el=>el.open))await index.locator('summary').first().press('Enter');
  await listEntry.press('Enter');
 }
 async function arrived(){await page.evaluate(()=>renderDestination());await targetHeading.waitFor();await frame();
  assert.equal(await stage.locator('[data-brain-key="light.target"]').count(),0,'no guessed entity in destination projection');
  assert.equal(await stage.getAttribute('data-brain-flight'),null);
  const at=await page.evaluate(()=>pose());assert(at.some(row=>row[0]==='light.target_member'&&row.at(-1)===false));
  return at;
 }
 async function positive(label,click){
  await prepare();const before=(await operations()).length;await click();
  assert.deepEqual((await operations()).slice(before),[['drill',targetAnchor]]);
  const origin=await arrived();
  await page.evaluate(()=>{watchFlight();releaseDestination();});
  await page.waitForFunction(()=>flightWitness.done);
  const witness=await page.evaluate(()=>flightWitness);
  assert(witness.active&&witness.frames.length>=2,label+' actual interpolated frames');
  assert.equal(await stage.getAttribute('data-brain-flight'),null);
  assert.notDeepEqual(await page.evaluate(()=>pose()),origin,label+' actual changed geometry');
  assert.deepEqual((await operations()).slice(before),[['drill',targetAnchor]]);
  assert.equal(await targetHeading.isVisible(),true);
  console.log(app?'App':'Native',width,label,'one deliberate existing drill and actual intermediate camera frames');
 }
 await positive('cross-zone marker',pointer);
 await positive('cross-zone named row',named);
 for(const label of ['manual','revoked']){
  await prepare();const before=(await operations()).length;await named();
  assert.deepEqual((await operations()).slice(before),[['drill',targetAnchor]]);
  if(label==='manual')await activate(page.locator('[data-camera=ArrowRight]'));
  const original=await arrived();
  if(label==='revoked')await page.evaluate(()=>window.authorized=false);
  await page.evaluate(()=>{watchFlight();releaseDestination();});
  await page.waitForFunction(()=>flightWitness.done);
  assert.equal(await page.evaluate(()=>flightWitness.active),false,label+' pending arrival did not fly');
  assert.deepEqual(await page.evaluate(()=>pose()),original,label+' exact destination geometry unchanged');
  assert.deepEqual((await operations()).slice(before),[['drill',targetAnchor]]);
  console.log(app?'App':'Native',width,'sentinel '+label,'no stale camera arrival, no added request/action');
 }
 assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 await page.close();
}}
finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
