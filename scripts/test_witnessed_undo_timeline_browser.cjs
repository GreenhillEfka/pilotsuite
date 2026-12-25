'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 const heldRestore=process.argv.includes('--held-restore');
 try{
 for(const file of ['custom_components/pilotsuite_single_action/zone_activity_panel.js','pilotsuite/pilotsuite/web/app-panel/zone-activity-v2.js'])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:800}});
  const app=file.includes('/app-panel/');
  const zoneFile=app?'pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'custom_components/pilotsuite_single_action/zone.js';
  await page.route('http://witness-fixture.test/**',r=>new URL(r.request().url()).pathname.endsWith('/zone-activity-v2.js')?
    r.fulfill({contentType:'application/javascript',body:fs.readFileSync(file)}):
    r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.goto('http://witness-fixture.test/');
  await page.addScriptTag({path:zoneFile});
  await page.locator('ps-zone-action').evaluate((host,{direct,heldRestore})=>{
    window.calls=[];window.holdRestore=heldRestore;window.releaseRestore=null;
    const zone='binary_sensor.demo',rows=['A','B'].map((key,i)=>({id:key.repeat(32),entity:'light.demo_'+i,at:'2026-12-21T11:00:00Z',from:'on',to:'off'}));
    host.ha={user:{id:'fixture',is_admin:true},config:{time_zone:'Europe/Berlin'},connection:Object.assign(new EventTarget(),{connected:true})};
    host.anchor=zone;host.offline=false;
    host.call=async(operation,args)=>{
      if(operation==='zone_activity')return {zone,witnessed_undo_available:true,...(direct?{witnessed_undo_mode:'direct_only'}:{}),actions:[{id:'recorder',label:'Nur Recorder',at:rows[0].at,reversible:true}]};
      if(operation==='zone_witnessed_undo'){
        calls.push(['read',args.selected??null]);return {status:args.selected?'preview_only':'observed',anchor:zone,batch_execution_available:false,partial:direct,actions:args.selected?rows.filter(r=>args.selected.includes(r.id)):rows};
      }
      if(operation===(direct?'zone_witnessed_undo_confirm':'scene_live_undo')){
        calls.push(['undo',args]);
        if(window.holdRestore){window.holdRestore=false;return new Promise(resolve=>window.releaseRestore=()=>resolve({status:'restored'}));}
        return {status:heldRestore?'unconfirmed':'restored'};
      }
      throw Error('unexpected operation');
    };
    host.mountNativeZoneActivity(zone,{},host.seq);
  },{direct:process.argv.includes('--direct-only'),heldRestore});
  if(process.argv.includes('--direct-only'))await page.getByText('Weitere ältere Nachweise wurden im begrenzten Abruf nicht geprüft.',{exact:true}).waitFor();
  await page.getByRole('checkbox').first().check();await page.getByRole('checkbox').last().check();
  await page.getByRole('button',{name:'Auswahl als Vorschau prüfen'}).click();
  await page.getByText('Nur Vorschau; mehrere Aktionen werden nicht gemeinsam ausgeführt.').waitFor();
  assert.equal(await page.getByRole('button',{name:'Einzeln rückgängig machen'}).count(),0);
  assert.equal((await page.evaluate(()=>calls)).filter(a=>a[0]==='undo').length,0);
  await page.getByRole('checkbox').last().uncheck();
  await page.getByRole('button',{name:'Auswahl als Vorschau prüfen'}).click();
  const load=page.getByRole('button',{name:'Rückgängig-Verfügbarkeit prüfen'}),check=page.getByRole('button',{name:'Auswahl als Vorschau prüfen'}),confirm=page.getByRole('button',{name:'Einzeln rückgängig machen'});
  const checkboxes=page.getByRole('checkbox');
  const stale=heldRestore?await checkboxes.last().elementHandle():null;
  const staleCheck=heldRestore?await check.elementHandle():null,staleConfirm=heldRestore?await confirm.elementHandle():null;
  await confirm.click();
  let pendingCalls;
  if(heldRestore){
   await page.waitForFunction(()=>typeof window.releaseRestore==='function');
   assert(await load.isDisabled());assert(await check.isDisabled());assert(await confirm.isDisabled());
   assert(await checkboxes.first().isDisabled());assert(await checkboxes.last().isDisabled());
   pendingCalls=await page.evaluate(()=>calls);
   assert.deepEqual(pendingCalls,[['read',null],['read',['A'.repeat(32),'B'.repeat(32)]],['read',['A'.repeat(32)]],['undo',{anchor:'binary_sensor.demo',receipt:'A'.repeat(32),confirmed:true}]]);
   // Old handlers cannot open another selection, even if a stale DOM event
   // reaches a disabled checkbox or a retained confirmation handler.
   await stale.evaluate(el=>{el.checked=true;el.dispatchEvent(new Event('change'));});
   await staleCheck.evaluate(el=>el.dispatchEvent(new Event('click')));
   await staleConfirm.evaluate(el=>el.dispatchEvent(new Event('click')));
   assert.deepEqual(await page.evaluate(()=>calls),pendingCalls);
   await page.evaluate(()=>{window.releaseRestore();window.releaseRestore=null;});
  }
  await page.getByText('Zurückgesetzt und durch aktuellen Zustand bestätigt.').waitFor();
  assert.deepEqual((await page.evaluate(()=>calls)).filter(a=>a[0]==='undo'),[['undo',{anchor:'binary_sensor.demo',receipt:'A'.repeat(32),confirmed:true}]]);
  if(heldRestore){
   assert(await load.isEnabled());assert(await check.isDisabled());assert(await checkboxes.first().isDisabled());assert(await checkboxes.last().isDisabled());
   await stale.evaluate(el=>{el.checked=true;el.dispatchEvent(new Event('change'));});
   await staleCheck.evaluate(el=>el.dispatchEvent(new Event('click')));
   await staleConfirm.evaluate(el=>el.dispatchEvent(new Event('click')));
   assert.deepEqual(await page.evaluate(()=>calls),pendingCalls);
   await load.click();await checkboxes.last().waitFor();
   assert.equal(await stale.evaluate(el=>el.isConnected),false);
   assert(await checkboxes.first().isEnabled());assert(await checkboxes.last().isEnabled());
   assert.deepEqual(await page.evaluate(()=>calls),[...pendingCalls,['read',null]]);
   await checkboxes.last().check();await check.click();await confirm.click();
   await page.getByText('Nicht bestätigt. Zustand prüfen; kein automatischer Wiederholungsversuch.',{exact:true}).waitFor();
   assert.deepEqual(await page.evaluate(()=>calls),[...pendingCalls,['read',null],['read',['B'.repeat(32)]],['undo',{anchor:'binary_sensor.demo',receipt:'B'.repeat(32),confirmed:true}]]);
   assert(await load.isEnabled());assert(await check.isDisabled());assert(await checkboxes.first().isDisabled());assert(await checkboxes.last().isDisabled());
   console.log(width+': held restore locks old selection and stale handlers; only explicit fresh availability admits next receipt; uncertain outcome no retry');
  }
  await page.locator('ps-zone-action').evaluate(host=>host.disposeNativeZoneActivity());await page.close();
  console.log('PASS witnessed undo shared renderer',file,width);
 }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
