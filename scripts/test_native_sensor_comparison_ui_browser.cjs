'use strict';
// Actual Zone panel Native and packaged App with synthetic authenticated workspace.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}}),root=path.resolve(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':packaged?'brain-v7.js':'native_brain.js','brain-scene-v5.js':packaged?'brain-scene-v5.js':'shared_brain_scene.js'},origin='https://sensor-comparison.fixture';
  await page.route(origin+'/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?
   route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style><ps-zone-action></ps-zone-action>'});});
  await page.route(url=>url.origin!==origin,route=>route.abort());await page.goto(origin+'/');
  await page.addScriptTag({path:path.join(root,packaged?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.office',bath='binary_sensor.bath',number=(entity,name,kind,unit,value)=>({entity,name,kind,unit,value,state:String(value)});
   const rows=[number('sensor.c','Temperatur Referenz','temperature','°C',20),number('sensor.f','Temperatur Vergleich','temperature','°F',73.4),
    number('sensor.other','Temperatur anderer Bereich','temperature','°C',22),number('sensor.ha','Feuchte Referenz','humidity','%',45),number('sensor.hb','Feuchte Vergleich','humidity','%',48),
    number('sensor.la','Lux Referenz','illuminance','lx',100),number('sensor.lb','Lux Vergleich','illuminance','lux',120)];
   const choices=rows.map((row,i)=>({entity:row.entity,kind:row.kind,unit:row.unit,proof:String(i+1).repeat(64)}));
   window.proofChoices=choices;window.fixtureCalls=[];window.watchEvents=[];window.watchers=new Map();window.panel=el;
   window.holdResult=false;window.releaseResult=null;window.holdChoices=false;window.releaseChoices=null;window.badChoices=false;window.badResult=false;window.badWitness=null;window.denyWatch=false;window.leaseNumber=0;window.activeLease=null;window.fixtureLeases=[];
   const byId=new Map(rows.map(row=>[row.entity,row])),zones=[{anchor,name:'Arbeitsbereich',state:'unknown'},{anchor:bath,name:'Badbereich',state:'unknown'}];
   const states=Object.fromEntries(rows.map(row=>[row.entity,{entity_id:row.entity,state:row.state,attributes:{friendly_name:row.name,device_class:row.kind,unit_of_measurement:row.unit},last_changed:app?'2026-12-24T05:09:58.123456+00:00':'2026-12-24T05:09:58.123Z',last_updated:app?'2026-12-24T05:09:59.654321+00:00':'2026-12-24T05:09:59.654Z',...(app?{last_reported:'2026-12-24T05:09:59.700000+00:00'}:{})}]));
   states[anchor]={entity_id:anchor,state:'unknown',attributes:{}};states[bath]={entity_id:bath,state:'unknown',attributes:{}};
   window.baseStates=states;window.anchor=anchor;
   const connection=Object.assign(new EventTarget(),{connected:true,subscribeEvents:async(cb,type)=>{
    watchEvents.push('start:'+type);if(denyWatch)throw Error('denied');watchers.set(type,cb);
    return ()=>{watchEvents.push('stop:'+type);watchers.delete(type);};
   }});window.connection=connection;
   const watchCameraRegistry=cb=>{watchEvents.push('start:app');if(denyWatch)return {ready:Promise.resolve(false),stop(){watchEvents.push('stop:app');}};
    watchers.set('app',cb);return {ready:Promise.resolve(true),stop(){watchEvents.push('stop:app');watchers.delete('app');}};};
   history.replaceState({psNativeHostZone:{view:'zones',anchor,room:null,actor:'fixture'}},'');
   el.hass={connection,user:{id:'fixture',is_admin:!!app},states,entities:{},panels:{'pilotsuite-zone':{title:'PilotSuite',url_path:'pilotsuite-zone'}},
    ...(app?{panelContract:{legacy:false,mode:'native'},watchCameraRegistry}:{}),
    callWS:async req=>{
     fixtureCalls.push({type:req.type,anchor:req.anchor,choices:req.sensor_comparison_choices===true,pair:req.sensor_comparison?{
      ref:req.sensor_comparison.reference.entity,peer:req.sensor_comparison.peer.entity}:null,keys:Object.keys(req)});
     if(req.type.endsWith('/workspace')){
      if(req.sensor_comparison_choices===true){
       if(req.sensor_comparison_choices_witness!==true)throw Error('choice witness required');
       activeLease=(++leaseNumber).toString(16).padStart(64,'0');fixtureLeases.push(activeLease);
       const selection={sensor_comparison_choices:{choices},sensor_comparison_choices_witness:{
        schema:'pilotsuite/sensor-comparison-choices-witness/1',basis:'ha_state_machine_change_timestamps_only',lease:activeLease,expires_in_seconds:60,truncated:badChoices==='truncated',
        items:choices.map(row=>({entity:row.entity,last_changed:'2026-12-24T05:09:58.123456+00:00',last_updated:'2026-12-24T05:09:59.654321+00:00'}))}};
       const proof=selection.sensor_comparison_choices_witness;
       if(badChoices==='missing')delete selection.sensor_comparison_choices_witness;
       if(badChoices==='duplicate')proof.items.push(proof.items[0]);
       if(badChoices==='foreign')proof.items[0]={...proof.items[0],entity:'sensor.foreign'};
       if(badChoices==='incomplete')proof.items.pop();
       if(badChoices==='malformed')proof.items[0]={...proof.items[0],last_updated:'2026-12-24T05:09:59.654Z'};
       if(badChoices==='badLease')proof.lease='x';
       if(holdChoices)return new Promise(resolve=>window.releaseChoices=()=>resolve(selection));
       return selection;
      }
      if(req.sensor_comparison){
       const {reference,peer}=req.sensor_comparison;
       if(req.sensor_comparison_witness!==true)throw Error('witness opt-in required');
       if(!activeLease||req.sensor_comparison_lease!==activeLease)throw Error('exact unused lease required');activeLease=null;
       for(const entry of [reference,peer])if(choices.find(row=>row.entity===entry.entity)?.proof!==entry.proof)throw Error('proof');
       if(reference.entity===peer.entity||peer.entity==='sensor.other')throw Error('scope');
       const a=byId.get(reference.entity),b=byId.get(peer.entity);
       if(a.kind!==b.kind)throw Error('kind');
       const read=(row,stamp)=>({entity:row.entity,value:row.value,unit:row.unit,last_reported:stamp});
       let peerValue=b.value;if(a.unit==='°C'&&b.unit==='°F')peerValue=(peerValue-32)*(5/9);else if(a.unit==='°F'&&b.unit==='°C')peerValue=peerValue*(9/5)+32;
       const witness=row=>({entity:row.entity,last_changed:'2026-12-24T05:09:58.123456+00:00',last_updated:'2026-12-24T05:09:59.654321+00:00'});
       const result={sensor_comparison:{schema:'pilotsuite/sensor-comparison/1',basis:'ha_state_machine_reports_only',location_basis:'same_effective_registered_area',kind:a.kind,
        reference:read(a,'2026-12-24T05:10:00.000000+00:00'),peer:read(b,'2026-12-24T05:10:10.000000+00:00'),comparison_unit:a.unit,difference_peer_minus_reference:badResult?999:peerValue-a.value,report_skew_seconds:10},
        sensor_comparison_witness:{schema:'pilotsuite/sensor-comparison-witness/1',basis:'ha_state_machine_change_timestamps_only',reference:witness(a),peer:witness(b)}};
       if(badWitness==='missing')delete result.sensor_comparison_witness;
       if(badWitness==='changed')result.sensor_comparison_witness.reference.last_changed='2026-12-24T05:09:58.123457+00:00';
       if(badWitness==='updated')result.sensor_comparison_witness.reference.last_updated='2026-12-24T05:09:59.654322+00:00';
       if(badWitness==='foreign')result.sensor_comparison_witness.reference.entity='sensor.other';
       if(badWitness==='ordering')result.sensor_comparison_witness.reference.last_updated='2026-12-24T05:10:00.000001+00:00';
       if(badWitness==='extra')result.sensor_comparison_witness.reference.extra='untrusted';
       if(badWitness==='malformed')result.sensor_comparison_witness.reference.last_changed='2026-12-24T05:09:58+00:00';
       if(badWitness==='extraSibling')result.untrusted=true;
       if(holdResult)return new Promise(resolve=>window.releaseResult=()=>resolve(result));
       return result;
      }
      if(!req.anchor)return {zones};
      const current=req.anchor===anchor?rows:[],subrooms=[];
      if(req.include_history_sources)return {history_sources:current,subrooms};
      return {zone:zones.find(z=>z.anchor===req.anchor).name,presence:'unknown',readings:current.slice(0,1),readings_origin:'existing_zone_summary',
        sensors:{items:current,truncated:false},label_membership:{truncated:false,items:current.map(row=>({entity:row.entity,relation:'assignment',label_ids:['local']}))},
        members:[],subrooms,scenes:[],thermostats:[],vacuums:[],device_scope:{devices:[]}};
     }
     if(req.type.endsWith('/brain_topology'))return {rules:[]};
     if(req.type.endsWith('/brain_runs'))return {runs:[]};
     if(req.type.endsWith('/zone_activity'))return {zone:req.anchor,timeline:[],actions:[]};
     if(req.type==='history/history_during_period')return Object.fromEntries(req.entity_ids.map(id=>[id,[]]));
     if(req.type.endsWith('/zone_buttons'))return {actions:[]};
     if(req.type.endsWith('/end_status'))return {available:false};
     throw Error('unsupported '+req.type);
    }};el.openView('zones',{anchor});
  },packaged);
  const section=host.locator('[data-ps-sensor-comparison]'),summary=section.locator('summary'),read=section.getByRole('button',{name:'Sensoren auswählen'}),ref=section.getByLabel('Referenz',{exact:true}),peer=section.getByLabel('Vergleichssensor',{exact:true}),compare=section.getByRole('button',{name:'Vergleichen',exact:true});
  const result=section.getByRole('heading',{name:'Bestätigte Momentaufnahme der HA-Meldungen'});
  const reads=()=>page.evaluate(()=>fixtureCalls.filter(req=>req.choices||req.pair));
  async function prepare(){
   if(!(await section.evaluate(el=>el.open)))await summary.press('Enter');
   await read.press('Enter');
   await section.getByText('Wähle beide Sensoren selbst aus.').waitFor();
   assert.equal(await ref.inputValue(),'');assert.equal(await peer.inputValue(),'');
  }
  async function select(a,b){await ref.selectOption(a);await peer.selectOption(b);}
  await section.waitFor();assert.equal((await reads()).length,0);assert.equal(await page.evaluate(()=>watchEvents.length),0);
  await summary.press('Enter');assert.equal((await reads()).length,0);assert.equal(await page.evaluate(()=>watchEvents.length),0);
  await prepare();assert.equal((await reads()).length,1);assert.equal(await page.evaluate(()=>watchers.size),packaged?1:4);
  assert.equal(await compare.isDisabled(),true);assert(await ref.evaluate(el=>el.getRootNode().activeElement===el));
  assert.equal(await section.evaluate(el=>proofChoices.some(row=>el.outerHTML.includes(row.proof))),false);
  await select('sensor.c','sensor.f');assert.equal((await reads()).length,1);
  assert.equal(await peer.locator('option[value="sensor.c"]').count(),0);assert.equal(await peer.locator('option[value="sensor.ha"]').count(),0);
  await compare.press('Enter');try{await result.waitFor({timeout:3000});}catch(error){console.error('first comparison',await section.locator('[role=status]').textContent(),await reads());throw error;}assert.equal((await reads()).length,2);
  assert(await result.evaluate(el=>el.getRootNode().activeElement===el));await section.getByText('+3 °C',{exact:true}).waitFor();await section.getByText('HA-Meldungen: 10 s',{exact:false}).waitFor();
  assert.equal(await section.locator('time').count(),2);assert.equal(await section.evaluate(el=>proofChoices.some(row=>el.outerHTML.includes(row.proof))),false);
  const fits=await section.evaluate(el=>{const box=el.getBoundingClientRect();return {ok:box.left>=0&&box.right<=innerWidth+.5&&el.scrollWidth<=el.clientWidth+1,box:[box.left,box.right,el.scrollWidth,el.clientWidth,innerWidth],overflow:[...el.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().right>innerWidth+.5||n.scrollWidth>n.clientWidth+1).map(n=>({tag:n.tagName,cls:n.className,width:n.clientWidth,scroll:n.scrollWidth,right:n.getBoundingClientRect().right}))};});assert(fits.ok,JSON.stringify(fits));
  assert.equal(await ref.isVisible(),false,'one-use selection consumed');
  const consumed=await reads();assert(await section.locator('button[data-ps-action-primary]').isDisabled());assert.deepEqual(await reads(),consumed);
  assert(!await section.evaluate(el=>fixtureLeases.some(token=>el.outerHTML.includes(token))));
  const fresh=async(a='sensor.c',b='sensor.f')=>{await prepare();await select(a,b);};
  await fresh('sensor.ha','sensor.hb');await compare.press('Enter');await result.waitFor();await section.getByText('+3 Prozentpunkte',{exact:true}).waitFor();
  await fresh('sensor.la','sensor.lb');await compare.press('Enter');await result.waitFor();await section.getByText('+20 lx',{exact:true}).waitFor();
  assert.equal((await reads()).length,6);
  const before=await reads();
  await host.evaluate(el=>{el.hass={...el.ha,states:{...baseStates,'sensor.la':{...baseStates['sensor.la'],state:'101'}}};});
  await result.waitFor({state:'detached'});assert.deepEqual(await reads(),before);
  await host.evaluate(el=>{el.hass={...el.ha,states:baseStates};});assert.equal(await result.count(),0);
  // A deliberately delayed receipt cannot be reused, and observed ABA is latched.
  for(const marker of ['timestamp','context','changed-and-restored']){
   await fresh();await page.evaluate(()=>holdResult=true);await compare.press('Enter');await page.waitForFunction(()=>typeof releaseResult==='function');
   const delayed=await reads();assert.equal(await ref.isVisible(),false);
   await host.evaluate((el,{marker,app})=>{
    const old=el.ha.states['sensor.c'];
    const update=marker==='context'?{context:{id:'next-context'}}:
      {last_updated:app?'2026-12-24T05:10:01.000000+00:00':'2026-12-24T05:10:01.000Z',...(app?{last_reported:'2026-12-24T05:10:01.000000+00:00'}:{})};
    el.hass={...el.ha,states:{...el.ha.states,'sensor.c':{...old,...update}}};
    if(marker==='changed-and-restored')el.hass={...el.ha,states:baseStates};
   },{marker,app:packaged});
   await page.evaluate(()=>{releaseResult();releaseResult=null;holdResult=false;});
   await section.getByText('Die Zustandsmeldung hat sich während des Abrufs geändert',{exact:false}).waitFor();
   assert.equal(await result.count(),0);assert.deepEqual(await reads(),delayed);assert.equal(await ref.isVisible(),false);
   await host.evaluate(el=>{el.hass={...el.ha,states:baseStates};});assert.equal(await result.count(),0);
  }
  for(const invalid of ['missing','duplicate','foreign','incomplete','malformed','badLease']){
   await page.evaluate(value=>badChoices=value,invalid);await read.press('Enter');await section.getByText('Sensorzuordnung nicht bestätigt.',{exact:false}).waitFor();
   assert.equal(await ref.isVisible(),false);assert.equal(await page.evaluate(()=>watchers.size),0);
  }
  await page.evaluate(()=>badChoices='truncated');await prepare();await section.getByText(/weitere nicht geladen/).waitFor();
  await page.evaluate(()=>badChoices=false);
  for(const invalid of ['missing','changed','updated','foreign','ordering','extra','malformed','extraSibling']){
   await fresh();await page.evaluate(value=>badWitness=value,invalid);await compare.press('Enter');
   await section.getByText('Keine eindeutig bestätigte Vergleichsmeldung.',{exact:false}).waitFor();
   assert.equal(await result.count(),0,'invalid witness '+invalid);assert.equal(await ref.isVisible(),false);
   await page.evaluate(()=>badWitness=null);
  }
  // Reject changed server value, same-millisecond server witness changes or malformed cache.
  await fresh();await page.evaluate(()=>badResult=true);await compare.press('Enter');await section.getByText('Keine eindeutig bestätigte Vergleichsmeldung.',{exact:false}).waitFor();await page.evaluate(()=>badResult=false);
  await fresh();
  await host.evaluate(el=>{el.hass={...el.ha,states:{...baseStates,'sensor.c':{...baseStates['sensor.c'],last_reported:'2026-12-24T05:10:00.000001+00:00'}}};});
  const altered=await reads();await compare.press('Enter');await section.getByText('Aktuelle Sensorzustände nicht bestätigt.',{exact:false}).waitFor();assert.deepEqual(await reads(),altered);
  await host.evaluate(el=>{el.hass={...el.ha,states:baseStates};});
  for(const key of ['last_changed','last_updated']){
   await fresh();await host.evaluate((el,key)=>{const entry={...baseStates['sensor.c']};delete entry[key];el.hass={...el.ha,states:{...baseStates,'sensor.c':entry}};},key);
   const count=(await reads()).length;await compare.press('Enter');await section.getByText('Aktuelle Sensorzustände nicht bestätigt.',{exact:false}).waitFor();
   assert.equal((await reads()).length,count);assert.equal(await result.count(),0);assert.equal(await ref.isVisible(),false);
   await host.evaluate(el=>{el.hass={...el.ha,states:baseStates};});
  }
  await fresh();const expiryReads=await reads();
  await host.evaluate(el=>{const now=performance.now();Object.defineProperty(performance,'now',{configurable:true,value:()=>now+61000});el.hass={...el.ha,states:{...el.ha.states}};});
  await ref.waitFor({state:'hidden'});assert.deepEqual(await reads(),expiryReads);assert.equal(await page.evaluate(()=>watchers.size),0);
  await page.evaluate(()=>{delete performance.now;});
  await fresh();await compare.press('Enter');await result.waitFor();const stable=await reads();
  await host.evaluate(el=>{const now=performance.now();Object.defineProperty(performance,'now',{configurable:true,value:()=>now+31000});el.hass={...el.ha,states:{...el.ha.states}};});
  await result.waitFor({state:'detached'});assert.deepEqual(await reads(),stable);await page.evaluate(()=>{delete performance.now;});
  await fresh();await compare.press('Enter');await result.waitFor();
  await page.evaluate(()=>{const cb=watchers.get('app')??watchers.get('entity_registry_updated');cb({data:{entity_id:'sensor.c'}});});
  await result.waitFor({state:'detached'});assert.equal(await ref.isVisible(),false);assert.equal(await page.evaluate(()=>watchers.size),0);
  // Explicit re-open of a different zone disposes choices and watchers.
  async function reopen(){
   await host.evaluate(el=>el.openView('zones',{anchor:'binary_sensor.bath'}));
   await section.waitFor({state:'detached'});
   await host.evaluate(el=>el.openView('zones',{anchor}));
   await section.waitFor();
  }
  await reopen();await summary.press('Enter');
  const beforeDenied=await reads();await page.evaluate(()=>denyWatch=true);await read.press('Enter');
  await section.getByText('Sensorzuordnung nicht bestätigt.',{exact:false}).waitFor();
  assert.deepEqual(await reads(),beforeDenied);assert.equal(await page.evaluate(()=>watchers.size),0);
  await page.evaluate(()=>{denyWatch=false;holdChoices=true;});await read.press('Enter');
  await page.waitForFunction(()=>typeof releaseChoices==='function');
  const awaitingChoices=await reads();await summary.press('Enter');await summary.press('Enter');
  await page.evaluate(()=>{releaseChoices();releaseChoices=null;holdChoices=false;});
  await page.waitForFunction(()=>panel.shadowRoot.querySelector('[data-ps-sensor-comparison] button').getAttribute('aria-disabled')==='false');
  assert.equal(await ref.isVisible(),false);assert.equal(await page.evaluate(()=>watchers.size),0);assert.deepEqual(await reads(),awaitingChoices);
  await prepare();await select('sensor.c','sensor.f');await compare.press('Enter');await result.waitFor();
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  await result.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>watchers.size),0);
  await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await result.count(),0);await reopen();
  await prepare();await select('sensor.c','sensor.f');await compare.press('Enter');await result.waitFor();
  await host.evaluate(el=>{el.hass={...el.ha,user:{id:'fixture',is_admin:!el.ha.user.is_admin}};});
  await result.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>watchers.size),0);
  await host.evaluate((el,app)=>{el.hass={...el.ha,user:{id:'fixture',is_admin:!!app}};},packaged);
  await reopen();await prepare();await select('sensor.c','sensor.f');await compare.press('Enter');await result.waitFor();
  await host.evaluate(el=>{el.ha.connection.connected=false;el.ha.connection.dispatchEvent(new Event('disconnected'));});
  await result.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>watchers.size),0);
  const keys=(await reads()).map(row=>row.keys.sort());
  for(const row of keys)assert.deepEqual(row,row.includes('sensor_comparison')?['anchor','sensor_comparison','sensor_comparison_lease','sensor_comparison_witness','type']:['anchor','sensor_comparison_choices','sensor_comparison_choices_witness','type']);
  assert.equal(await page.evaluate(()=>fixtureCalls.filter(req=>req.type.includes('call_service')||req.type.endsWith('/inspect')).length),0);
  console.log(`${packaged?'App':'Native'} ${width}: deliberate two-step exact pair, no proof DOM, no render/read retry, C/F/%/lx and timing, state/selection/expiry/registry/role/visibility/disconnect/zone withdrawal, denied watcher, late choices, older cached report accepted only with exact server lease witness + native coarse corroboration; one-use and expiry; same-value timestamp/context/restore, missing/malformed/mismatched witnesses and newer cached report rejected, no actions`);await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
