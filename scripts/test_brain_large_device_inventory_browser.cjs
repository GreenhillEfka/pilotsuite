'use strict';
// Synthetic exact current scope, actual Native/App renderer, no household.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});const focusFailures=[];
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===320,reducedMotion:width===320?'reduce':'no-preference'}),root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  page.setDefaultTimeout(9000);
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'},origin='https://device-roster.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style>'+(packaged?'<ps-zone-action data-pilot-app-shell="true"></ps-zone-action>':'<ps-zone-action></ps-zone-action>')});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('body > ps-zone-action');
  await host.evaluate((el,packaged)=>{
   const anchor='binary_sensor.office';window.ops=[];window.dense=false;
   const roster=Array.from({length:130},(_,i)=>({entity:(i===0?'light.':i===1?'input_boolean.':'sensor.')+'fixture_'+String(i).padStart(3,'0'),name:'Fixture '+String(i).padStart(3,'0')}));
   const states=Object.fromEntries(roster.map((row,i)=>[row.entity,{entity_id:row.entity,state:i<2?'on':String(i),attributes:i<2?{friendly_name:row.name}:{friendly_name:row.name,device_class:'temperature',unit_of_measurement:'°C'}}]));
   states['sensor.foreign']={entity_id:'sensor.foreign',state:'999',attributes:{friendly_name:'Fremdgerät',unit_of_measurement:'°C'}};
   window.watchers=[];window.revoke=()=>{for(const t of watchers)if(!t.stopped)t.invalidate();};
   const watchNativeBrainScope=invalidate=>{const t={invalidate,stopped:false};watchers.push(t);return {ready:Promise.resolve(true),current:()=>!t.stopped,stop(){t.stopped=true;}};};
   const entities={[anchor]:{entity_id:anchor,area_id:'office',labels:['habitus_zone','office']},[roster[0].entity]:{entity_id:roster[0].entity,area_id:'office',labels:['office']}};
   window.options={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states,panelContract:{legacy:false,mode:'native'},...(packaged?{watchNativeBrainScope}:{entities}),callWS:async req=>{
    ops.push(req);
    if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Arbeitsbereich',presence:'off',members:roster.slice(0,2),
     sensors:{items:roster.slice(2,dense?130:40).map(row=>({...row,unit:'°C'})),truncated:false},
     device_scope:{devices:[{id:'desk',name:'Arbeitsplatz',entities:[...roster.slice(0,dense?130:40).map(row=>row.entity),roster[0].entity]}]}}:{zones:[{anchor,name:'Arbeitsbereich',state:'off'}]};
    if(req.type.endsWith('/brain_topology'))return {rules:[]};
    if(req.type.endsWith('/inspect'))return {};
    throw Error('unexpected '+req.type);
   }};el.hass=window.options;el.openView('brain',{anchor});
  },packaged);
  const panel=host.locator('.brain-panel'),inventory=panel.locator('[data-brain-device-inventory]'),row=id=>inventory.locator(`[data-brain-device-entity="${id}"]`);
  async function enterDevice(){
   await panel.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
   const outer=panel.locator('details.brain-zone-device-index'),device=panel.locator('[data-brain-search-device="desk"]');
   if(!await outer.evaluate(n=>n.open))await panel.getByRole('button',{name:'Geräte im Brain auswählen'}).click();
   if(!await device.evaluate(n=>n.open))await device.locator('summary').click();await device.getByRole('button',{name:'Gerät im Brain öffnen'}).click();
   await panel.getByRole('heading',{name:'Gerätekarte: Arbeitsplatz'}).waitFor();
  }
  await enterDevice();
  await inventory.getByText('Geräteentitäten im bestätigten Umfang · 40').waitFor();
  await inventory.getByText('32 in der Karte · 8 weitere im Namensindex.').waitFor();
  assert.equal(await inventory.locator('[data-brain-device-entity]').count(),16);
  const initial=await page.evaluate(()=>ops.length);
  const stage=panel.locator('.brain-figure'),geometry=()=>stage.locator('.brain-region[data-brain-key]').evaluateAll(markers=>markers.map(m=>{const box=m.closest('.brain-figure').getBoundingClientRect(),r=m.getBoundingClientRect();return m.hidden?[m.dataset.brainKey,true]:[m.dataset.brainKey,Math.round(r.left+r.width/2-box.left-box.width/2),Math.round(r.top+r.height/2-box.top-box.height/2),false];}));
  const first=row('light.fixture_000').getByRole('button',{name:'Karteneintrag fokussieren: Fixture 000'});
  await panel.locator('[data-camera=reset]').click();await panel.locator('[data-camera=ArrowLeft]').click();const prior=await geometry(),point=prior.find(r=>r[0]==='light.fixture_000');
  assert(point&&!point[3]&&point[1]!==true&&(Math.abs(point[1])>2||Math.abs(point[2])>2),JSON.stringify(point));
  const status=inventory.locator('[data-brain-device-map-focus-status]');
  // Wait for the existing animation's bounded terminal, not a wall-clock
  // sleep: a delayed animation frame may still be active after 600 ms.
  const centered=async id=>{await panel.locator('.brain-figure:not([data-brain-flight])').waitFor({state:'attached',timeout:2000});const result=(await geometry()).find(r=>r[0]===id);assert(result&&result[1]!==true&&!result[3]&&Math.abs(result[1])<=2&&Math.abs(result[2])<=2,JSON.stringify(result));assert.equal(await stage.getAttribute('data-brain-flight'),null);assert(await stage.locator(`button[data-brain-key="${id}"]`).evaluate(m=>m.getRootNode().activeElement===m));assert.equal(await panel.getByRole('heading',{name:'Gerätekarte: Arbeitsplatz'}).count(),1);assert.match(await status.textContent(),/auf der Karte fokussiert/);return result;};
  await first.press('Enter');let center;
  try{center=await centered('light.fixture_000');assert.notDeepEqual(await geometry(),prior,'roster focus must move camera');}
  catch(error){focusFailures.push(`${packaged?'App':'Native'} ${width}: ${error.message}`);console.log('FOCUS RED',packaged?'App':'Native',width,'prior',JSON.stringify(point),'after',JSON.stringify(center));}
  assert.equal(await page.evaluate(()=>ops.length),initial);
  // Build two genuinely visible, exact mapped points at the SAME camera
  // distance. Centering one translates the other outside the viewport;
  // the latter was originally reachable at this projection and zoom.
  await panel.locator('[data-camera=reset]').click();await panel.locator('[data-camera=ArrowLeft]').click();
  for(let i=0;i<8;i++)await panel.locator('[data-camera="+"]').click();
  let pair=null;
  for(let orbit=0;!pair&&orbit<6;orbit++){
    const [w,h]=await stage.evaluate(el=>[el.clientWidth,el.clientHeight]),visible=(await geometry()).filter(r=>r[1]!==true&&/^(?:light|input_boolean|sensor)\.fixture_0(?:[0-2]\d|3[01])$/.test(r[0]));
    const pairs=[];for(const a of visible)for(const b of visible){if(a===b)continue;const overflow=Math.max(Math.abs(b[1]-a[1])-w/2,Math.abs(b[2]-a[2])-h/2);if(overflow>4)pairs.push({a,b,overflow});}
    pairs.sort((a,b)=>b.overflow-a.overflow);pair=pairs[0]??null;if(!pair)await panel.locator('[data-camera=ArrowLeft]').click();
  }
  assert(pair,'no actual visible point pair whose camera translation clips the second');let onSecond=false;
  const pageButton=async id=>{const second=Number(id.split('_').at(-1))>=16;if(second!==onSecond){await inventory.getByRole('button',{name:second?'Weitere Geräteentitäten':'Vorige Geräteentitäten'}).press('Enter');onSecond=second;}return row(id).getByRole('button',{name:/Karteneintrag fokussieren/});};
  const aButton=await pageButton(pair.a[0]);await aButton.press('Enter');await centered(pair.a[0]);
  const clipped=await stage.locator(`button[data-brain-key="${pair.b[0]}"]`).evaluate(m=>{const el=m.closest('.brain-figure'),x=parseFloat(m.style.left),y=parseFloat(m.style.top),w=el.clientWidth,h=el.clientHeight;return {id:m.dataset.brainKey,hidden:m.hidden,x,y,w,h,overflow:Math.max(-x,x-w,-y,y-h)};});
  assert(clipped.hidden&&clipped.overflow>0,JSON.stringify(clipped));const beforeClipped=await geometry(),bButton=await pageButton(pair.b[0]);
  if(width===320)await bButton.tap();else await bButton.click();await centered(pair.b[0]);assert.notDeepEqual(await geometry(),beforeClipped);assert.match(await status.textContent(),/auf der Karte fokussiert/);assert.equal(await page.evaluate(()=>ops.length),initial,'presentation focus may not trigger a history read');
  if(onSecond)await inventory.getByRole('button',{name:'Vorige Geräteentitäten'}).press('Enter');
  console.log(packaged?'App':'Native',width,'actual rotated light',JSON.stringify(point),'→',JSON.stringify(center),'+ actually clipped mapped point',JSON.stringify(clipped),'center and keyboard focus; no reads');
  // A deliberately nonvisible renderer retains the named list, with
  // explicit fallback and no camera/action. This simulates map unavailability.
  await stage.evaluate(el=>{el.hidden=true;});await first.press('Enter');assert.match(await status.textContent(),/Karteneintrag derzeit nicht erreichbar/);assert.equal(await page.evaluate(()=>ops.length),initial);await stage.evaluate(el=>{el.hidden=false;});
  await panel.locator('[data-camera=reset]').click();await panel.locator('[data-camera=ArrowLeft]').click();
  if(width===1280){
   await first.click();assert.equal(await stage.getAttribute('data-brain-flight'),'active');await panel.locator('[data-camera=ArrowRight]').click();const manual=await geometry();await page.waitForTimeout(600);assert.deepEqual(await geometry(),manual);assert.equal(await stage.getAttribute('data-brain-flight'),null);assert.equal(await stage.locator('button[data-brain-key="light.fixture_000"]').evaluate(m=>m.getRootNode().activeElement===m),false);
   await first.click();assert.equal(await stage.getAttribute('data-brain-flight'),'active');await inventory.getByRole('button',{name:'Weitere Geräteentitäten'}).press('Enter');await inventory.getByText('17–32 von 40').waitFor();const paging=await geometry();await page.waitForTimeout(600);assert.deepEqual(await geometry(),paging);assert.equal(await stage.getAttribute('data-brain-flight'),null);
  }else await inventory.getByRole('button',{name:'Weitere Geräteentitäten'}).press('Enter');
  await inventory.getByText('17–32 von 40').waitFor();
  await inventory.getByRole('button',{name:'Weitere Geräteentitäten'}).press('Enter');
  await inventory.getByText('33–40 von 40').waitFor();
  assert.equal(await row('sensor.fixture_039').locator('.brain-inventory-value').textContent(),'39 °C');
  assert.equal(await row('sensor.fixture_039').getByRole('button').count(),0);
  assert.equal(await row('sensor.foreign').count(),0);
  assert.equal(await inventory.locator('[data-brain-device-entity]').count(),8);
  assert.equal(await page.evaluate(()=>ops.length),initial);
  const bounds=await inventory.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+.5&&[...el.querySelectorAll('li')].every(row=>row.scrollWidth<=row.clientWidth+1);});assert(bounds);
  await inventory.getByRole('button',{name:'Vorige Geräteentitäten'}).press('Enter');
  await inventory.getByText('17–32 von 40').waitFor();
  await inventory.getByRole('button',{name:'Vorige Geräteentitäten'}).press('Enter');
  await inventory.getByText('1–16 von 40').waitFor();
  await first.evaluate(el=>{window.staleDeviceRoster=el;});
  if(width===1280){await panel.locator('[data-camera=reset]').click();await first.click();assert.equal(await stage.getAttribute('data-brain-flight'),'active');}
  await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Arbeitsbereich',exact:true}).click();
  await panel.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();const backPose=await geometry();
  await page.evaluate(()=>window.staleDeviceRoster.click());await page.waitForTimeout(600);assert.deepEqual(await geometry(),backPose);assert.equal(await stage.getAttribute('data-brain-flight'),null);
  assert.equal(await inventory.count(),0);assert.equal(await page.evaluate(()=>ops.length),initial);
  await enterDevice();await inventory.getByText('32 in der Karte · 8 weitere im Namensindex.').waitFor();const revokedBase=await page.evaluate(()=>ops.length);
  await panel.locator('[data-camera=reset]').click();await panel.locator('[data-camera=ArrowLeft]').click();await first.click();if(width===1280)assert.equal(await stage.getAttribute('data-brain-flight'),'active');
  await host.evaluate((el,packaged)=>{if(packaged)window.revoke();else el.hass={...window.options,entities:{...window.options.entities}};},packaged);const revokedPose=await geometry();await page.waitForTimeout(600);assert.deepEqual(await geometry(),revokedPose);assert.equal(await stage.getAttribute('data-brain-flight'),null);assert.equal(await page.evaluate(()=>ops.length),revokedBase);
  await page.evaluate(()=>{window.dense=true;document.querySelector('ps-zone-action').openView('brain',{anchor:'binary_sensor.office'});});
  await enterDevice();
  await inventory.getByText('Geräteentitäten im bestätigten Umfang · 128').waitFor();
  await inventory.getByText('Begrenzter Geräteumfang: 128 von 130 gelieferten Zuordnungen angezeigt.',{exact:false}).waitFor();
  const denseInitial=await page.evaluate(()=>ops.length);
  for(let i=0;i<7;i++)await inventory.getByRole('button',{name:'Weitere Geräteentitäten'}).press('Enter');
  await inventory.getByText('113–128 von 128').waitFor();
  assert.equal(await row('sensor.fixture_127').count(),1);assert.equal(await row('sensor.fixture_129').count(),0);
  assert.equal(await page.evaluate(()=>ops.length),denseInitial);
  assert.equal(await page.evaluate(()=>ops.filter(row=>!['workspace','brain_topology','inspect'].includes(row.type.split('/').pop())).length),0);
  console.log(`${packaged?'App':'Native'} ${width}: exact 40 roster, 32 map + 8 passive, 128/130 limit disclosed, local 16-page navigation and stale focus no reads/commands`);await page.close();
 }assert.deepEqual(focusFailures,[],'actual named roster camera alignment');}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
