'use strict';
// Local production Native/App Brain renderer; no household or action.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
async function checkFixedDaily(browser){
 for(const app of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:820}});
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  await page.route('http://daily.fixture/**',route=>{
   const name=new URL(route.request().url()).pathname.split('/').pop();
   const asset={'brain-v7.js':app?'brain-v7.js':'native_brain.js','brain-scene-v5.js':app?'brain-scene-v5.js':'shared_brain_scene.js'}[name];
   return asset?route.fulfill({contentType:'text/javascript',path:path.join(root,asset)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='daily.fixture',route=>route.abort());
  await page.goto('http://daily.fixture/');
  await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
  await page.evaluate(app=>{
   const el=document.querySelector('ps-zone-action');if(app)el.dataset.pilotAppShell='true';
   const anchor='binary_sensor.test_zone',entity='automation.daily_fixture',now=new Date().toISOString();
   const precise=now.replace('Z','123+00:00');
   const next={at:new Date(Date.now()+3600000).toISOString(),zone:'Europe/Berlin',evaluated_at:now,state_updated_at:precise};
   const rule={entity,name:'Zeitregel',state:'on',sources:[{kind:'time'}],targets:[],steps:[],configured_next_time:next};
   const state={entity_id:entity,state:'on',last_updated:precise.replace('+00:00','Z'),attributes:{}};
   window.calls=[];window.rule=rule;window.panel=el;window.state=state;window.configuredTimeWatch=null;
   // Authored browser fixture: emulate only the existing App registry-watch
   // lifetime; the production selected read still owns ACK/current/stop.
   // No synthetic registry map and no extra HA business request.
   const watchNativeBrainScope=invalidate=>{
     let stopped=false,confirmed=false;
     const handle={ready:Promise.resolve().then(()=>{confirmed=!stopped;return confirmed;}),
       current:()=>confirmed&&!stopped,stop:()=>{stopped=true;confirmed=false;}};
     window.configuredTimeWatch=handle;return handle;
   };
   el.hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states:{[entity]:state},
    ...(app?{panelContract:{mode:'native',legacy:false},watchNativeBrainScope}:{}),
    callWS:async req=>{
     calls.push(req);
     const type=req.type.split('/').at(-1);
     if(type==='workspace')return req.anchor?{zone:'Testzone',members:[],sensors:{items:[]},scenes:[]}:{zones:[{anchor,name:'Testzone',state:'off'}]};
     if(type==='brain_topology')return {rules:[rule]};
     if(type==='brain_runs')return {runs:[],active_paths:[]};
     throw Error('Unsupported request '+type);
    }};
   window.open=()=>el.showNativeBrain(anchor,null,{rule:entity});window.open();
  },app);
  const note=page.locator('[data-brain-configured-next-time]');
  await note.waitFor({state:'visible'});
  if(app)assert.equal(await page.evaluate(()=>window.configuredTimeWatch?.current()===true),true);
  assert.match(await note.textContent(),/^Zum Stand .*nächster konfigurierter Zeitpunkt: .*Europe\/Berlin.*Bedingungen können die Ausführung verhindern\.$/);
  async function fresh(){
   await page.evaluate(()=>{panel.ha={...panel.ha,user:{id:'fixture',is_admin:true}};window.open();});
   await note.waitFor({state:'visible'});
   if(app)assert.equal(await page.evaluate(()=>window.configuredTimeWatch?.current()===true),true);
   return page.evaluate(()=>calls.length);
  }
  async function withdrawn(before){
   await note.waitFor({state:'hidden'});assert.equal(await note.textContent(),'');
   await page.evaluate(()=>panel.brainSensorFeed({[state.entity_id]:state}));
   assert.equal(await note.isVisible(),false);assert.equal(await page.evaluate(()=>calls.length),before);
  }
  let before=await page.evaluate(()=>calls.length);
  // Same millisecond, different microsecond: must not alias.
  await page.evaluate(()=>panel.brainSensorFeed({[state.entity_id]:{...state,last_updated:state.last_updated.replace('123Z','124Z')}}));
  await withdrawn(before);
  before=await fresh();
  await page.evaluate(()=>panel.brainSensorFeed({[state.entity_id]:{...state,state:'off'}}));
  await withdrawn(before);
  before=await fresh();
  await page.evaluate(()=>panel.brainRegistryInvalidate());
  await withdrawn(before);
  before=await fresh();
  await page.evaluate(()=>{
   Object.defineProperty(document,'hidden',{configurable:true,value:true});
   document.dispatchEvent(new Event('visibilitychange'));
   Object.defineProperty(document,'hidden',{configurable:true,value:false});
  });
  await withdrawn(before);
  before=await fresh();
  await page.evaluate(()=>{panel.ha={...panel.ha,user:{id:'other',is_admin:true}};panel.brainSensorFeed({[state.entity_id]:state});});
  await withdrawn(before);
  await page.evaluate(()=>{rule.configured_next_time={...rule.configured_next_time,at:new Date(Date.now()+2500).toISOString()};});
  before=await fresh();
  await note.waitFor({state:'hidden',timeout:4500});
  await withdrawn(before);
  // Repeated same-state updates cannot defer the accepted absolute deadline.
  await page.evaluate(()=>{rule.configured_next_time={...rule.configured_next_time,at:new Date(Date.now()+2500).toISOString()};});
  before=await fresh();
  await page.evaluate(()=>{window.repeated=setInterval(()=>panel.brainSensorFeed({[state.entity_id]:state}),120);});
  await note.waitFor({state:'hidden',timeout:4500});
  await page.evaluate(()=>clearInterval(window.repeated));await withdrawn(before);
  // A return to the zone must retire this timer: newly selected rule note survives the old deadline.
  await page.evaluate(()=>{rule.configured_next_time={...rule.configured_next_time,at:new Date(Date.now()+2500).toISOString()};});
  await fresh();
  await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Testzone',exact:true}).click();
  await page.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
  await page.evaluate(()=>{rule.configured_next_time={...rule.configured_next_time,at:new Date(Date.now()+3600000).toISOString()};});
  before=await fresh();
  await page.waitForTimeout(3000);assert.equal(await note.isVisible(),true,'old selection deadline cannot remove current note');
  assert.equal(await page.evaluate(()=>calls.length),before);
  // A namesake state at the right map key is not the selected automation.
  await page.evaluate(()=>panel.brainSensorFeed({[state.entity_id]:{...state,entity_id:'automation.foreign'}}));
  await withdrawn(before);
  assert(await page.evaluate(()=>calls.every(row=>['workspace','brain_topology','brain_runs'].includes(row.type.split('/').at(-1)))));
  console.log('PASS '+(app?'App':'Native')+' '+width+' exact UTC microseconds, identity/role/visibility withdrawal, quiet and repeated-update deadlines, old selection timer inert, no new requests');
  await page.close();
 }
}
module.exports={checkFixedDaily};
if(require.main===module)(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{await checkFixedDaily(browser);}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
