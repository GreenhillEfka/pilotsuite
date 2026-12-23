'use strict';
// Actual native and generated shared component, synthetic scoped inputs only.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:720}});
  await page.route('http://sensor-health.test/**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='sensor-health.test',r=>r.abort());await page.goto('http://sensor-health.test/');
  await page.addScriptTag({path:path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js')});
  const host=page.locator('ps-zone-action');await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';const anchor='binary_sensor.demo';
   const ids=['known','unavailable','unknown','missing','restored','assumed','wrong'];
   const rows=ids.map(name=>({entity:'sensor.'+name,name,state:name==='known'?'0':'unknown',unit:'W'}));
   const sample=(name,state,extra={})=>({entity_id:'sensor.'+name,state,attributes:{unit_of_measurement:'W',...extra}});
   const states={
    'sensor.known':sample('known','0'),'sensor.unavailable':sample('unavailable','unavailable'),
    'sensor.unknown':sample('unknown','unknown'),'sensor.restored':sample('restored','12',{restored:true}),
    'sensor.assumed':sample('assumed','17',{assumed_state:true}),'sensor.wrong':sample('foreign','40'),
    'sensor.foreign':sample('foreign','99')
   };
   const connection=Object.assign(new EventTarget(),{connected:true});
   const user={id:'fixture',is_admin:true};
   el.ha={user,states,connection};el.offline=false;el.anchor=anchor;
   window.calls=[];window.routes=[];
   el.call=(...args)=>{calls.push(args);throw Error('no extra read');};
   el.showNativeBrain=(...args)=>routes.push(args);
   el.draw('Fixture Zone','');
   const {context,evidence}=el.workspaceZoneContext(anchor,{zone:'Fixture Zone'},null,{defer:true});
   el.shadowRoot.append(context);
   window.mount=(roster={items:rows,truncated:false})=>el.mountZoneSensorHealth(anchor,roster,el.seq,context,evidence);
   window.health=mount();
   assertNoBad();
   function assertNoBad(){
    el.ha.panelContract={legacy:true};if(mount()!==null)throw Error('legacy roster');
    delete el.ha.panelContract;
    if(mount({items:rows,truncated:true})!==null||mount({items:[rows[0],rows[0]],truncated:false})!==null||
       mount({items:[{...rows[0],entity:'light.no'}],truncated:false})!==null||
       mount({items:[],truncated:false})!==null)throw Error('bad roster');
   }
   const link=el.workspaceHistoryButton(anchor,null,rows[1]);context.append(link);
   window.readOnly=()=>{el.ha.user={id:'reader',is_admin:false};el.historyScopeGeneration=(el.historyScopeGeneration??0)+1;el.syncWorkspacePresence();};
   window.refresh=()=>{health.remove();window.health=mount();};
   window.setCurrent=()=>{el.ha.states={...states,'sensor.unavailable':sample('unavailable','0')};el.syncWorkspacePresence();};
   window.invalidate=()=>{el.nativeZoneMenuRegistry=(el.nativeZoneMenuRegistry??0)+1;el.syncWorkspacePresence();};
  },app);
  const health=host.locator('[data-ps-zone-sensor-health]');
  await health.getByText('1 gemeldet · 1 nicht verfügbar · 5 unbekannt (7 zugeordnete Sensoren).',{exact:true}).waitFor();
  await health.getByText(/Keine|keine Geräte- oder Automationsdiagnose/).waitFor();
  await health.getByText(/Wenn dieser Sensor ausfällt/).waitFor();
  assert.ok(await health.evaluate(el=>el.getBoundingClientRect().right<=innerWidth&&el.scrollWidth<=el.clientWidth+1));
  assert.deepEqual(await page.evaluate(()=>calls),[]);
  const link=host.getByRole('button',{name:'Verlauf: unavailable',exact:true});assert.match(await link.getAttribute('aria-description'),/Regelverwendung/);
  await link.click();
  assert.deepEqual(await page.evaluate(()=>routes),[['binary_sensor.demo',null,{entity:'sensor.unavailable',unit:'W',room:null}]]);
  await page.evaluate(()=>setCurrent());
  await health.getByText('2 gemeldet · 0 nicht verfügbar · 5 unbekannt (7 zugeordnete Sensoren).',{exact:true}).waitFor();
  const before=await health.boundingBox();
  await page.evaluate(()=>readOnly());await health.getByText('Sensorstatus nicht mehr aktuell.',{exact:true}).waitFor();
  assert.equal(await health.locator('span').allTextContents().then(x=>x.join('')),'');
  assert.equal((await health.boundingBox()).height,before.height);
  await page.evaluate(()=>setCurrent());await health.getByText('Sensorstatus nicht mehr aktuell.',{exact:true}).waitFor();
  await page.evaluate(()=>refresh());await health.getByText('2 gemeldet · 0 nicht verfügbar · 5 unbekannt (7 zugeordnete Sensoren).',{exact:true}).waitFor();
  assert.equal(await health.getByText(/Wenn dieser Sensor ausfällt/).count(),0);
  await page.evaluate(()=>invalidate());await health.getByText('Sensorstatus nicht mehr aktuell.',{exact:true}).waitFor();
  assert.equal(await health.locator('span').allTextContents().then(x=>x.join('')),'');
  assert.deepEqual(await page.evaluate(()=>calls),[]);
  console.log(width+': '+(app?'packaged App':'native')+' scoped sensor-status counts, unknown distinct, permission/registry invalidation, existing exact detail route, zero reads/actions');await page.close();
 }
}finally{await browser.close();}})().catch(err=>{console.error(err);process.exitCode=1;});
