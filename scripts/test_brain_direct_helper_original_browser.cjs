'use strict';
// Actual renderer and App scope verifier with synthetic admitted workspace;
// no genuine host modal, no home commands or navigation.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const start=source.indexOf('   const brainEntityScope='),end=source.indexOf('   // The app already owns',start);
assert(start>=0&&end>start);
const verifier=source.slice(start,end);
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const files={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'},origin='https://helper.fixture';
  const outside=[];await page.route(origin+'/**',route=>{const file=files[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>{outside.push(route.request().url());return route.abort();});await page.goto(origin+'/');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,{packaged,verifier})=>{
   const anchor='binary_sensor.office',boolean='input_boolean.ready',number='input_number.limit',manual='input_boolean.manual',shared='input_boolean.shared',foreign='input_boolean.foreign';
   window.fixture={ops:[],originals:[],release:null,hold:false,deny:false,hostUnavailable:false,scopeChanged:false,replaced:false,ownerReplaced:false,missingIdentity:false};
   const members=[{entity:boolean,name:'Bereit'},{entity:number,name:'Grenzwert'},{entity:manual,name:'Manuell'},{entity:shared,name:'Geteilt'}];
   const state=(id,value)=>({entity_id:id,state:value,attributes:{friendly_name:members.find(row=>row.entity===id)?.name??id}});
   const states={[boolean]:state(boolean,'on'),[number]:state(number,'20'),[manual]:state(manual,'off'),[shared]:state(shared,'on'),[foreign]:state(foreign,'on')};
   const conn=Object.assign(new EventTarget(),{connected:true}),panelContract={mode:'native',legacy:false};
   const payload=()=>({zone:'Arbeitsbereich',presence:'off',members:members.filter(row=>!fixture.deny||row.entity!==boolean),
     label_membership:{truncated:false,items:members.map(row=>({entity:row.entity,label_ids:[fixture.scopeChanged&&row.entity===boolean?'moved':'office'],relation:row.entity===shared?'shared_assignment':'assignment'}))},
     sensors:{items:[],truncated:false},device_scope:{devices:[],manual_lighting:{helper:manual,targets:['light.fixture']},
      ...(fixture.missingIdentity?{}:{helper_original_identities:{schema:'pilotsuite/helper-original-identities/1',anchor,owner_registry_id:(fixture.ownerReplaced?'e':'d').repeat(32),items:[
       {entity:boolean,registry_id:(fixture.replaced?'c':'a').repeat(32),label_id:fixture.scopeChanged?'moved':'office'},
       {entity:number,registry_id:'b'.repeat(32),label_id:'office'}]}})}});
   const callWS=async req=>{
    fixture.ops.push(req);
    if(req.type.endsWith('/workspace')){
     if(!req.anchor)return {zones:[{anchor,name:'Arbeitsbereich',state:'off'}]};
     if(fixture.hold){fixture.hold=false;return new Promise(resolve=>fixture.release=()=>resolve(payload()));}
     return payload();
    }
    if(req.type.endsWith('/brain_topology'))return {rules:[]};
    if(req.type.endsWith('/brain_runs'))return {runs:[]};
    throw Error('unexpected '+req.type);
   };
   const facade={connection:conn,user:{id:'fixture',is_admin:true},states,callWS,panelContract};
   if(packaged){
    el.dataset.pilotAppShell='true';
    const make=Function('facade','nativeFacade','conn','panelContract','historyStreamComplete','view','appUtility','nativePanel','exactZone','callWS',
      verifier+';return async request=>{const scope=brainEntityScope(request);if(!scope?.current())return false;const result=await scope.verify(false);return scope.current()&&!!result;};');
    facade.verifyBrainDetails=make(facade,facade,conn,panelContract,true,'native-brain',null,el,id=>id===anchor,callWS);
    el.openAppOwnedOriginal=async ({entity,current})=>{
     if(!current())return 'unavailable';fixture.originals.push(entity);return fixture.hostUnavailable?'unavailable':'opened';
    };
   }else document.addEventListener('hass-more-info',event=>fixture.originals.push(event.detail.entityId));
   el.hass=facade;window.panel=el;window.ids={boolean,number,manual,shared,foreign};
   el.openView('brain',{anchor});
  },{packaged,verifier});
  const panel=host.locator('.brain-panel'),pin=id=>panel.locator(`.brain-region[data-brain-key="${id}"]`);
  await panel.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
  await pin('input_boolean.ready').waitFor();
  assert.equal(await pin('input_boolean.foreign').count(),0);
  const originalCount=()=>page.evaluate(()=>fixture.originals.length),reads=()=>page.evaluate(()=>fixture.ops.filter(r=>r.type.endsWith('/workspace')).length);
  let before=await reads();
  await pin('input_boolean.shared').evaluate(el=>el.click());await page.waitForTimeout(100);
  assert.equal(await reads(),before);assert.equal(await originalCount(),0);
  await pin('input_boolean.manual').evaluate(el=>el.click());await page.waitForTimeout(100);
  assert.equal(await reads(),before);assert.equal(await originalCount(),0);
  await pin('input_boolean.ready').press('Enter');await page.waitForFunction(()=>fixture.originals.length===1);
  assert.equal(await reads(),before+1);
  assert.deepEqual(await page.evaluate(()=>fixture.originals),['input_boolean.ready']);
  if(packaged)await page.evaluate(()=>panel.closeAppEntityDetails(true)); // synthetic stand-in for existing native host close callback
  assert.equal(await pin('input_boolean.ready').evaluate(el=>el.getRootNode().activeElement===el),true);
  before=await reads();await pin('input_number.limit').press('Enter');await page.waitForFunction(()=>fixture.originals.length===2);
  assert.equal(await reads(),before+1);
  if(packaged)await page.evaluate(()=>panel.closeAppEntityDetails(true));
  assert.deepEqual(await page.evaluate(()=>fixture.originals),['input_boolean.ready','input_number.limit']);
  // Current workspace denial without browser invalidation proves a fresh read.
  await page.evaluate(()=>fixture.deny=true);before=await reads();await pin('input_boolean.ready').press('Enter');
  await host.getByText('Dieses Original ist in der aktuellen Zone nicht bestätigt.',{exact:false}).or(host.getByText('Diese Entität ist in der aktuellen Zone nicht bestätigt.')).first().waitFor();
  assert.equal(await reads(),before+1);assert.equal(await originalCount(),2);
  await page.evaluate(()=>{fixture.deny=false;fixture.scopeChanged=true;});before=await reads();await pin('input_boolean.ready').press('Enter');
  await page.waitForFunction(()=>!panel.appEntityDialog?.helperPending);await page.waitForTimeout(100);
  assert.equal(await reads(),before+1);assert.equal(await originalCount(),2);
  // Same entity ID and exact zone label, but replaced immutable registry ID
  // with no client invalidation or state change. Must deny from one fresh read.
  await page.evaluate(()=>{fixture.scopeChanged=false;fixture.replaced=true;});before=await reads();
  await pin('input_boolean.ready').press('Enter');await page.waitForTimeout(150);
  assert.equal(await reads(),before+1);assert.equal(await originalCount(),2);
  // Old backend / missing identity never authorizes a fallback.
  await page.evaluate(()=>{fixture.replaced=false;fixture.ownerReplaced=true;});before=await reads();
  await pin('input_boolean.ready').press('Enter');await page.waitForTimeout(150);
  assert.equal(await reads(),before+1);assert.equal(await originalCount(),2);
  await page.evaluate(()=>{fixture.ownerReplaced=false;fixture.missingIdentity=true;});before=await reads();
  await pin('input_boolean.ready').press('Enter');await page.waitForTimeout(150);
  assert.equal(await reads(),before+1);assert.equal(await originalCount(),2);
  await page.evaluate(()=>{fixture.missingIdentity=false;fixture.hold=true;fixture.release=null;});before=await reads();
  await pin('input_boolean.ready').press('Enter');await page.waitForFunction(()=>!!fixture.release);
  await pin('input_boolean.ready').press('Enter');assert.equal(await reads(),before+1);
  await page.evaluate(()=>{panel.ha.states[ids.boolean]={...panel.ha.states[ids.boolean],entity_id:'input_boolean.foreign'};fixture.release();});
  await page.waitForTimeout(150);assert.equal(await originalCount(),2);
  await page.evaluate(()=>{panel.ha.states[ids.boolean]={...panel.ha.states[ids.boolean],entity_id:ids.boolean};});
  for(const kind of ['actor','socket']){
   await page.evaluate(()=>{fixture.hold=true;fixture.release=null;});before=await reads();
   await pin('input_boolean.ready').press('Enter');await page.waitForFunction(()=>!!fixture.release);
   await page.evaluate(kind=>{
    if(kind==='actor'){window.oldActor=panel.ha.user;panel.ha.user={...oldActor,id:'other-actor'};}
    else {window.oldConnection=panel.ha.connection;panel.ha.connection=Object.assign(new EventTarget(),{connected:true});}
    fixture.release();
   },kind);
   await page.waitForTimeout(150);assert.equal(await originalCount(),2);assert.equal(await reads(),before+1);
   await page.evaluate(kind=>{if(kind==='actor')panel.ha.user=oldActor;else panel.ha.connection=oldConnection;},kind);
  }
  await page.evaluate(()=>{fixture.hostUnavailable=true;});
  before=await reads();await pin('input_boolean.ready').press('Enter');await page.waitForFunction(()=>fixture.originals.length===3);
  assert.equal(await reads(),before+1);
  if(packaged){await host.getByText('Home-Assistant-Originaldialog hier nicht verfügbar.').waitFor();assert.equal(await host.getByRole('dialog',{name:'Entitätsdetails in PilotSuite'}).count(),0);}
  await page.evaluate(()=>{fixture.hold=true;fixture.release=null;});before=await reads();
  await pin('input_boolean.ready').press('Enter');await page.waitForFunction(()=>!!fixture.release);
  await page.evaluate(()=>{panel.nativeZoneMenuRegistry=(panel.nativeZoneMenuRegistry??0)+1;fixture.release();});
  await page.waitForTimeout(150);assert.equal(await originalCount(),3);assert.equal(await reads(),before+1);
  await pin('input_boolean.ready').evaluate(el=>el.click());assert.equal(await reads(),before+1);assert.equal(await originalCount(),3);
  before=await reads();
  await page.evaluate(()=>{fixture.missingIdentity=true;window.oldHelperPin=panel.shadowRoot.querySelector('[data-brain-key="input_boolean.ready"]');panel.openView('brain',{anchor:'binary_sensor.office'});});
  await page.waitForFunction(n=>fixture.ops.filter(r=>r.type.endsWith('/workspace')).length>n,before);
  await panel.getByRole('heading',{name:'Zonenkarte: Arbeitsbereich'}).waitFor();
  await page.waitForFunction(()=>{const node=panel.shadowRoot.querySelector('[data-brain-key="input_boolean.ready"]');return node&&node!==oldHelperPin;});
  await pin('input_boolean.ready').waitFor();
  before=await reads();await pin('input_boolean.ready').evaluate(el=>el.click());await page.waitForTimeout(100);
  assert.equal(await reads(),before);assert.equal(await originalCount(),3);
  assert.deepEqual(await page.evaluate(()=>fixture.ops.filter(r=>!['workspace','brain_topology','brain_runs'].includes(r.type.split('/').pop()))),[]);
  assert.equal(page.context().pages().length,1);assert.deepEqual(outside,[]);
  console.log(`${packaged?'App':'Native'} ${width}: exact helper and owner registry IDs, one fresh scoped read; same-ID/tag replacement, missing identity, shared/manual/foreign, stale actor/socket/registry denied; no action/new tab or fallback dialog`);
  await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
