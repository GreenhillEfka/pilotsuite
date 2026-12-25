'use strict';
// Actual Native/App renderer and production App scope verifier in a synthetic
// admitted fixture. Stock host handoff is an inert stand-in, not genuine Core.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const start=source.indexOf('   const brainEntityScope='),end=source.indexOf('   // The app already owns',start);
assert(start>=0&&end>start);const verifier=source.slice(start,end);
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const packaged of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const files={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'},origin='https://offmap.fixture';
  const outside=[];await page.route(origin+'/**',route=>{const file=files[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>{outside.push(route.request().url());return route.abort();});await page.goto(origin+'/');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,{packaged,verifier})=>{
   const anchor='binary_sensor.office',device='d'.repeat(32),otherDevice='e'.repeat(32),owner='a'.repeat(32),target='sensor.fixture_039',shared='sensor.fixture_038';
   const roster=Array.from({length:40},(_,i)=>({entity:(i===0?'light.':i>=33&&i<=37?'switch.':'sensor.')+'fixture_'+String(i).padStart(3,'0'),name:[36,37].includes(i)?'Gleichnamiger Schalter':[1,32].includes(i)?'Seitenübergreifend':'Fixture '+String(i).padStart(3,'0')}));
   const states=Object.fromEntries(roster.map((row,i)=>[row.entity,{entity_id:row.entity,state:i===0||i>=33&&i<=37?'on':String(i),attributes:i===0||i>=33&&i<=37?{friendly_name:row.name}:{friendly_name:row.name,device_class:'temperature',unit_of_measurement:'°C'}}]));
   states['sensor.foreign']={entity_id:'sensor.foreign',state:'999',attributes:{friendly_name:'Fremdgerät',unit_of_measurement:'°C'}};
   window.fixture={ops:[],originals:[],release:null,hold:false,mode:'normal',hostUnavailable:false,verifierWrapperReads:0};
   const conn=Object.assign(new EventTarget(),{connected:true}),panelContract={mode:'native',legacy:false};
   const payload=()=>{
    const mode=fixture.mode,ownerRegistry=mode==='ownerReplaced'?'b'.repeat(32):owner,tag=mode==='tagChanged'?'else':'office';
    const ids=roster.map(row=>row.entity),deviceID=mode==='deviceReplaced'?otherDevice:device;
    const devices=[{id:deviceID,name:'Arbeitsplatz',entities:mode==='deviceMoved'?ids.filter(id=>id!==target):[...ids]}];
    if(mode==='deviceMoved')devices.push({id:otherDevice,name:'Anderes Gerät',entities:[target]});
    if(mode==='duplicateGroup')devices.push({id:device,name:'Doppelt',entities:[target]});
    if(mode==='duplicateEntity')devices[0].entities.push(target);
    const items=roster.filter(row=>row.entity!==shared&&!(mode==='deny'&&row.entity===target)).map((row,i)=>({entity:row.entity,
      registry_id:mode==='replaced'&&row.entity===target?'f'.repeat(32):(i+32).toString(16).padStart(32,'0'),
      device_id:mode==='deviceMoved'&&row.entity===target?otherDevice:deviceID,label_id:tag}));
    if(mode==='duplicateIdentity')items.push({...items.find(row=>row.entity===target)});
    if(mode==='malformed')items.find(row=>row.entity===target).registry_id='not-a-registry-id';
    return {zone:'Arbeitsbereich',presence:'off',visual_id:'registry:'+ownerRegistry,members:roster.filter(row=>/^(light|switch)\./.test(row.entity)),
      sensors:{items:roster.filter(row=>row.entity.startsWith('sensor.')&&(mode!=='sourceMissing'||row.entity!==target)).map(row=>({...row,unit:'°C'})),truncated:mode==='truncated'},
      label_membership:{truncated:false,items:roster.map(row=>({entity:row.entity,label_ids:[tag],relation:row.entity===shared||mode==='shared'&&row.entity===target?'shared_assignment':'assignment'}))},
      device_scope:{devices,standalone:[],...(mode==='missingIdentity'?{}:{device_original_identities:{schema:'pilotsuite/device-original-identities/1',anchor,
       owner_registry_id:ownerRegistry,items}})}};
   };
   const callWS=async req=>{
    fixture.ops.push(req);
    if(req.type.endsWith('/workspace')){
     if(!req.anchor)return {zones:[{anchor,name:'Arbeitsbereich',state:'off'}]};
     if(fixture.hold){fixture.hold=false;return new Promise(resolve=>fixture.release=()=>resolve(payload()));}
     if(fixture.mode==='invalidFormat')throw Object.assign(Error('Changed contract'),{code:'invalid_format'});
     return payload();
    }
    if(req.type.endsWith('/brain_topology'))return {rules:[]};
    if(req.type.endsWith('/brain_runs'))return {runs:[]};
    if(req.type.endsWith('/inspect'))return {};
    throw Error('unexpected '+req.type);
   };
   const facade={connection:conn,user:{id:'fixture',is_admin:true},states,callWS,panelContract};
   if(packaged){
    el.dataset.pilotAppShell='true';
    const make=Function('facade','nativeFacade','conn','panelContract','historyStreamComplete','view','appUtility','nativePanel','exactZone','callWS','call',
     verifier+';return async request=>{const scope=brainEntityScope(request);if(!scope?.current())return false;const result=await scope.verify(false);return scope.current()&&!!result;};');
    facade.verifyBrainDetails=make(facade,facade,conn,panelContract,true,'native-brain',null,el,id=>id===anchor,req=>{fixture.verifierWrapperReads++;return callWS(req);},callWS);
    el.openAppOwnedOriginal=async ({entity,current})=>{if(!current())return 'unavailable';fixture.originals.push(entity);return fixture.hostUnavailable?'unavailable':'opened';};
   }else document.addEventListener('hass-more-info',event=>fixture.originals.push(event.detail.entityId));
   el.hass=facade;window.panel=el;window.ids={anchor,target,shared};el.openView('brain',{anchor});
  },{packaged,verifier});
  const panel=host.locator('.brain-panel'),inventory=panel.locator('[data-brain-device-inventory]'),row=id=>inventory.locator(`[data-brain-device-entity="${id}"]`);
  const target=row('sensor.fixture_039').getByRole('button',{name:'Originalentität öffnen: Fixture 039',exact:true});
  const reads=()=>page.evaluate(()=>fixture.ops.filter(r=>r.type.endsWith('/workspace')).length),total=()=>page.evaluate(()=>fixture.ops.length),originalCount=()=>page.evaluate(()=>fixture.originals.length);
  async function enterDevice(){
   await panel.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
   await panel.getByRole('button',{name:'Geräte im Brain auswählen'}).click();
   await panel.locator('[data-brain-search-device="'+'d'.repeat(32)+'"] summary').click();
   await panel.getByRole('button',{name:'Gerät im Brain öffnen'}).click();
   await panel.getByRole('heading',{name:'Gerätekarte: Arbeitsplatz'}).waitFor();
  }
  async function pageThree(){for(let i=0;i<2;i++)await inventory.getByRole('button',{name:'Weitere Geräteentitäten'}).press('Enter');await inventory.getByText('33–40 von 40').waitFor();}
  await enterDevice();const initial=await reads();
  const identity=async id=>{const item=row(id),label=item.locator('.brain-inventory-identity');await label.waitFor();assert.equal(await label.textContent(),id);assert(await item.evaluate(el=>{const a=el.querySelector('.brain-inventory-identity').getBoundingClientRect(),b=el.getBoundingClientRect(),button=el.querySelector('button');return a.left>=b.left-.5&&a.right<=b.right+.5&&el.scrollWidth<=el.clientWidth+2&&(!button||button.getBoundingClientRect().height>=44);}),id);};
  await identity('sensor.fixture_001');assert.equal(await row('sensor.fixture_032').count(),0);assert.equal(await row('light.fixture_000').locator('.brain-inventory-identity').count(),0);
  assert.match(await row('sensor.fixture_001').getByRole('button').getAttribute('aria-label'),/Seitenübergreifend \(sensor\.fixture_001\)$/);
  await pageThree();assert.equal(await reads(),initial);await identity('sensor.fixture_032');assert.equal(await row('sensor.fixture_001').count(),0);
  for(const id of ['switch.fixture_036','switch.fixture_037']){
   await identity(id);const item=row(id),button=item.getByRole('button',{name:'Originalentität öffnen: Gleichnamiger Schalter ('+id+')',exact:true});
   assert.equal(await item.locator('strong').textContent(),'Gleichnamiger Schalter');assert.equal(await item.locator('.brain-inventory-value').textContent(),'Ein');
   const n=await originalCount(),before=await reads(),beforeTotal=await total();await button.press('Enter');await page.waitForFunction(count=>fixture.originals.length===count,n+1);
   assert.equal(await page.evaluate(()=>fixture.originals.at(-1)),id);assert.equal(await reads(),before+1);assert.equal(await total(),beforeTotal+1);
   if(packaged)await page.evaluate(()=>panel.closeAppEntityDetails(true));
   assert.equal(await button.evaluate(el=>el.getRootNode().activeElement===el),true);
  }
  await page.evaluate(()=>fixture.originals=[]);
  console.log(packaged?'App':'Native',width,'large-device inventory exact IDs visible and accessible across pages, two homonyms each one existing scoped Original read and correct focus; unique unchanged');
  if(process.env.PS_INVENTORY_HOMONYM_ONLY){await page.close();continue;}
  await target.waitFor();assert.equal(await row('sensor.fixture_038').getByRole('button').count(),0);assert.equal(await row('sensor.foreign').count(),0);
  assert.equal(await row('sensor.fixture_039').locator('.brain-inventory-value').textContent(),'39 °C');
  let before=await reads(),priorTotal=await total();await target.press('Enter');await page.waitForFunction(()=>fixture.originals.length===1);
  assert.equal(await reads(),before+1);assert.equal(await total(),priorTotal+1);assert.deepEqual(await page.evaluate(()=>fixture.ops.filter(r=>r.type.endsWith('/workspace')).at(-1)),
   {type:'pilotsuite_single_action/workspace',anchor:'binary_sensor.office',include_device_scope:true});
  assert.deepEqual(await page.evaluate(()=>fixture.originals),['sensor.fixture_039']);
  if(packaged)await page.evaluate(()=>panel.closeAppEntityDetails(true)); // fixture stand-in for existing stock host close callback
  assert.equal(await target.evaluate(el=>el.getRootNode().activeElement===el),true);
  for(const mode of ['deny','replaced','ownerReplaced','deviceReplaced','deviceMoved','tagChanged','shared','duplicateGroup','duplicateEntity','duplicateIdentity','sourceMissing','malformed','truncated','missingIdentity','invalidFormat']){
   await page.evaluate(mode=>fixture.mode=mode,mode);before=await reads();await target.press('Enter');
   await page.waitForFunction(n=>fixture.ops.filter(r=>r.type.endsWith('/workspace')).length===n,before+1);
   await page.waitForTimeout(100);assert.equal(await originalCount(),1,mode);assert.equal(await reads(),before+1,mode);
   assert.equal(await host.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'}).count(),0);
  }
  await page.evaluate(()=>{fixture.mode='normal';fixture.hold=true;fixture.release=null;});before=await reads();
  await target.press('Enter');await page.waitForFunction(()=>!!fixture.release);await target.press('Enter');assert.equal(await reads(),before+1);
  // Paged-off opener becomes detached, so late admitted proof must not open anything.
  await target.evaluate(el=>window.staleOffmap=el);await inventory.getByRole('button',{name:'Vorige Geräteentitäten'}).press('Enter');
  await page.evaluate(()=>{fixture.release();window.staleOffmap.click();});await page.waitForTimeout(100);
  assert.equal(await reads(),before+1);assert.equal(await originalCount(),1);
  await inventory.getByRole('button',{name:'Weitere Geräteentitäten'}).press('Enter');await target.waitFor();
  for(const kind of ['actor','socket','state','legacy']){
   await page.evaluate(()=>{fixture.hold=true;fixture.release=null;});before=await reads();await target.press('Enter');await page.waitForFunction(()=>!!fixture.release);
   await page.evaluate(kind=>{
    if(kind==='actor'){window.oldActor=panel.ha.user;panel.ha.user={...oldActor,id:'other-actor'};}
    else if(kind==='socket'){window.oldConnection=panel.ha.connection;panel.ha.connection=Object.assign(new EventTarget(),{connected:true});}
    else if(kind==='legacy'){panel.ha.panelContract.legacy=true;}
    else {window.oldState=panel.ha.states[ids.target];panel.ha.states[ids.target]={...oldState,entity_id:'sensor.foreign'};}
    fixture.release();
   },kind);await page.waitForTimeout(100);assert.equal(await originalCount(),1,kind);assert.equal(await reads(),before+1,kind);
   await page.evaluate(kind=>{if(kind==='actor')panel.ha.user=oldActor;else if(kind==='socket')panel.ha.connection=oldConnection;else if(kind==='legacy')panel.ha.panelContract.legacy=false;else panel.ha.states[ids.target]=oldState;},kind);
  }
  await page.evaluate(()=>{fixture.hostUnavailable=true;});before=await reads();priorTotal=await total();
  const switchOriginal=row('switch.fixture_037').getByRole('button',{name:'Originalentität öffnen: Gleichnamiger Schalter (switch.fixture_037)',exact:true});
  await switchOriginal.press('Enter');await page.waitForFunction(()=>fixture.originals.length===2);
  assert.equal(await reads(),before+1);assert.equal(await total(),priorTotal+1,'stock-only switch must not inspect/create a fallback control');
  if(packaged){await host.getByText('Home-Assistant-Originaldialog hier nicht verfügbar.').waitFor();assert.equal(await host.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'}).count(),0);}
  before=await reads();priorTotal=await total();await target.press('Enter');await page.waitForFunction(()=>fixture.originals.length===3);
  assert.equal(await reads(),before+1);assert.equal(await total(),priorTotal+1);if(packaged){await host.getByText('Home-Assistant-Originaldialog hier nicht verfügbar.').waitFor();assert.equal(await host.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'}).count(),0);}
  await page.evaluate(()=>{fixture.hold=true;fixture.release=null;});before=await reads();await target.press('Enter');await page.waitForFunction(()=>!!fixture.release);
  await page.evaluate(()=>{panel.nativeZoneMenuRegistry=(panel.nativeZoneMenuRegistry??0)+1;fixture.release();});await page.waitForTimeout(100);
  assert.equal(await originalCount(),3);assert.equal(await reads(),before+1);
  await target.evaluate(el=>el.click());assert.equal(await reads(),before+1);
  await page.evaluate(()=>{fixture.mode='missingIdentity';panel.openView('brain',{anchor:ids.anchor});});await enterDevice();await pageThree();
  assert.equal(await row('sensor.fixture_039').getByRole('button').count(),0);
  assert.deepEqual(await page.evaluate(()=>fixture.ops.filter(r=>!['workspace','brain_topology','brain_runs','inspect'].includes(r.type.split('/').pop()))),[]);
  assert.equal(page.context().pages().length,1);assert.deepEqual(outside,[]);assert.equal(await page.evaluate(()=>fixture.verifierWrapperReads),0,'device Original bypasses legacy-retry verifier wrapper');
  console.log(`${packaged?'App':'Native'} ${width}: exact 40 device roster, off-map Original one fresh Workspace read, exact owner/entity/device/tag identities; same-ID replacement, group corruption, shared/foreign/missing, stale page/actor/socket/state/registry denied; no action/new tab/fallback.`);await page.close();
 }
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
