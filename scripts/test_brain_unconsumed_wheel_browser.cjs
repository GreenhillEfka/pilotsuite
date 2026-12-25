'use strict';
// Synthetic exact current scope, actual Native/App renderer, no household.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});const focusFailures=[];
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===320,reducedMotion:'no-preference'}),root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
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

  const blankWheel=ctrlKey=>stage.evaluate((map,ctrlKey)=>{
    const root=map.getRootNode();
    const before=map.getAttribute('data-brain-flight');
    const focused=map.contains(root.activeElement);
    const event=new WheelEvent('wheel',{deltaY:180,ctrlKey,bubbles:true,cancelable:true});
    const native=map.dispatchEvent(event);
    return {before,focused,native,prevented:event.defaultPrevented,after:map.getAttribute('data-brain-flight')};
  },ctrlKey);
  try{
   for(const ctrlKey of [false,true]){
    await panel.locator('[data-camera=reset]').click();await panel.locator('[data-camera=ArrowLeft]').click();
    // Hold only the actual interpolation callback, after the flight exists.
    // The test intentionally controls timing, rather than assuming a slow device.
    await page.evaluate(()=>{
      const original=requestAnimationFrame.bind(window);window.releaseHeldFrame=null;
      window.requestAnimationFrame=callback=>original(stamp=>{
        if(callback.name==='interpolate'&&!window.releaseHeldFrame){
          window.releaseHeldFrame=()=>{window.requestAnimationFrame=original;original(callback);};return;
        }callback(stamp);
      });
    });
    await first.press('Enter');await page.waitForFunction(()=>typeof releaseHeldFrame==='function');
    const sample=await blankWheel(ctrlKey);
    await page.evaluate(()=>releaseHeldFrame());
    console.log(packaged?'App':'Native',width,ctrlKey?'native control-wheel':'native page wheel',JSON.stringify(sample));
    assert.deepEqual(sample,{before:'active',focused:false,native:true,prevented:false,after:'active'},'unconsumed wheel must preserve flight');
    await centered('light.fixture_000');
    assert.equal(await page.evaluate(()=>ops.length),initial);
   }
   await panel.locator('[data-camera=reset]').click();await panel.locator('[data-camera=ArrowLeft]').click();
   await page.evaluate(()=>{
    const original=requestAnimationFrame.bind(window);window.releaseHeldFrame=null;
    window.requestAnimationFrame=callback=>original(stamp=>{
     if(callback.name==='interpolate'&&!window.releaseHeldFrame){window.releaseHeldFrame=()=>{window.requestAnimationFrame=original;original(callback);};return;}callback(stamp);
    });
   });
   await first.press('Enter');await page.waitForFunction(()=>typeof releaseHeldFrame==='function');
   const accepted=await stage.evaluate(map=>{map.focus({preventScroll:true});const event=new WheelEvent('wheel',{deltaY:180,bubbles:true,cancelable:true});return {before:map.getAttribute('data-brain-flight'),native:map.dispatchEvent(event),prevented:event.defaultPrevented,after:map.getAttribute('data-brain-flight')};});
   const manual=await geometry();await page.evaluate(()=>releaseHeldFrame());await page.waitForTimeout(100);
   assert.deepEqual(accepted,{before:'active',native:false,prevented:true,after:null});assert.deepEqual(await geometry(),manual);
   assert.equal(await page.evaluate(()=>ops.length),initial);
   console.log(packaged?'App':'Native',width,'accepted focused wheel cancels held flight; no scoped reads');
  }catch(error){focusFailures.push(`${packaged?'App':'Native'} ${width}: ${error.message}`);console.log('WHEEL RED',focusFailures.at(-1));}
  await page.close();
 }assert.deepEqual(focusFailures,[],'unconsumed wheel preserves exact intentional flight');}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
