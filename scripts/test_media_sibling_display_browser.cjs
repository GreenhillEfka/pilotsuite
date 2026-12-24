'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets={'brain-v7.js':app?'brain-v7.js':'native_brain.js','brain-scene-v5.js':app?'brain-scene-v5.js':'shared_brain_scene.js','zone-media-detail-v1.js':app?'zone-media-detail-v1.js':'zone_media_detail.js'};
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://media-siblings.fixture/**',route=>{
   const name=assets[new URL(route.request().url()).pathname.split('/').pop()];
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):route.fulfill({contentType:'text/html',body:app?'<ps-zone-action data-pilot-app-shell="true"></ps-zone-action>':'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='media-siblings.fixture',route=>route.abort());
  await page.goto('http://media-siblings.fixture/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const anchor='binary_sensor.demo_zone',first='media_player.first',second='media_player.second',third='media_player.same_name_other_device';
   const shared='a'.repeat(32),other='b'.repeat(32),tag='zone',stamp='2026-01-03T10:00:00+00:00';
   const members=[first,second,third].map(entity=>({entity,name:'Gleicher Name'}));
   const registry=()=>Object.fromEntries([first,second,third].map(entity=>[entity,{entity_id:entity,device_id:entity===third?other:shared,area_id:'work_area',platform:'demo',id:entity===first?'1'.repeat(32):'2'.repeat(32),labels:[tag]}]));
   const state=(entity,state,attrs)=>({entity_id:entity,state,last_updated:stamp,attributes:{friendly_name:'Gleicher Name',...attrs}});
   const states={[first]:state(first,'playing',{media_title:'Fernsehbild',supported_features:16385,source:'TV'}),
    [second]:state(second,'idle',{supported_features:4,volume_level:.25}),[third]:state(third,'playing',{media_title:'Anderer Raum',supported_features:1})};
   const caps={[first]:{pause:true,play:true,remote:{authorized:true,anchor,player:first,entity:'remote.first',registry_id:'a'.repeat(32),keys:['home']}},[second]:{volume:true},[third]:{pause:true}};
   window.calls=[];window.sent=[];window.mode='good';
   const projection=()=>{const result={zone:'Testzone',presence:'on',members,sensors:{items:[],truncated:false},
    label_membership:{truncated:false,items:[first,second,third].map(entity=>({entity,relation:'service_zone',label_ids:[tag]}))},
    device_scope:{players:[first,second,third],devices:[{id:shared,name:'Ein physisches Gerät',entities:[first,second]},{id:other,name:'Andere Hardware',entities:[third]}],standalone:[],media_capabilities:caps}};
    if(mode==='ambiguous')result.device_scope.devices[1].entities.push(second);
    if(mode==='shared')result.label_membership.items[1].relation='shared_service';
    if(mode==='single')result.device_scope.devices[0].entities=[first];
    return result;
   };
   const h={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:true},states,entities:registry(),panelContract:{legacy:false},
    callWS:async req=>{
     calls.push(req);
     if(req.type.endsWith('/workspace'))return req.anchor?projection():{zones:[{anchor,name:'Testzone',state:'on'}]};
     if(req.type.endsWith('/brain_topology'))return {rules:[]};
     if(req.type.endsWith('/zone_media_command')){sent.push(req);return {submitted:true};}
     return {};
    }};
   window.openZone=()=>el.openView('zones',{anchor});window.openFull=()=>el.openView('brain',{anchor});
   window.changeState=(entity,attrs)=>{const prior=el.ha.states[entity];el.hass={...el.ha,states:{...el.ha.states,[entity]:{...prior,attributes:{...prior.attributes,...attrs}}}};};
   window.changeRegistry=kind=>{
    const entities=registry();if(kind==='absent'){el.hass={...el.ha,entities:undefined};return;}
    if(kind==='hidden')entities[second].hidden=true;
    if(kind==='foreign')entities[second].device_id=other;
    el.hass={...el.ha,entities};
   };
   window.inPlaceMove=()=>{el.ha.entities[second].device_id=other;el.hass={...el.ha,states:{...el.ha.states}};};
   window.inPlaceLabel=()=>{el.ha.entities[second].labels.push('foreign');el.hass={...el.ha,states:{...el.ha.states}};};
   window.inPlaceMarker=kind=>{
    if(kind==='area')el.ha.entities[second].area_id='other_area';
    else if(kind==='platform')el.ha.entities[second].platform='other_platform';
    else if(kind==='id')el.ha.entities[second].id='3'.repeat(32);
    else if(kind==='replacement')el.ha.entities[second]={...el.ha.entities[second],labels:[...el.ha.entities[second].labels]};
    else throw Error('marker');
    el.hass={...el.ha,states:{...el.ha.states}};
   };
   window.role=admin=>el.hass={...el.ha,user:{id:'fixture',is_admin:admin}};
   window.actor=actor=>el.hass={...el.ha,user:{id:actor,is_admin:true}};
   el.hass=h;window.openZone();
  });
  const a='media_player.first',b='media_player.second',c='media_player.same_name_other_device';
  const selector='[data-ps-zone-media-card="'+a+'"]',first=host.locator(selector),second=host.locator('[data-ps-zone-media-card="'+b+'"]');
  const group=host.locator('.ps-media-siblings'),calls=()=>page.evaluate(()=>calls.length),sent=()=>page.evaluate(()=>sent);
  async function checkSummary(summary,secondStatus='Bereit · Gemeldet: Lautstärke-Wert'){
   await summary.waitFor();assert.equal(await summary.count(),1);
   assert.deepEqual(await summary.locator('[data-media-sibling]').evaluateAll(nodes=>nodes.map(el=>el.dataset.mediaSibling)),[a,b]);
   assert.equal(await summary.locator('code').allTextContents().then(x=>x.join(',')),a+','+b);
   assert.equal(await summary.locator('[data-media-sibling="'+a+'"] [data-media-sibling-status]').textContent(),'Wiedergabe · Fernsehbild · Gemeldet: Wiedergabe/Pause');
   assert.equal(await summary.locator('[data-media-sibling="'+b+'"] [data-media-sibling-status]').textContent(),secondStatus);
   assert.equal(await summary.locator('[data-media-sibling="'+c+'"],[data-media-sibling="remote.first"]').count(),0);
   const fit=await summary.evaluate(el=>({right:el.getBoundingClientRect().right,scroll:el.scrollWidth,width:el.clientWidth,viewport:innerWidth}));
   assert(fit.right<=fit.viewport+1&&fit.scroll<=fit.width+1,JSON.stringify(fit));
  }
  await first.getByRole('button',{name:'Pause'}).waitFor();await second.getByRole('slider').waitFor();
  await checkSummary(group);let n=await calls();
  await group.getByRole('button',{name:'Zur Originalkarte: '+b,exact:true}).click();
  assert(await second.locator('.ps-media-detail h3').evaluate(el=>el.getRootNode().activeElement===el));assert.equal(await calls(),n);assert.deepEqual(await sent(),[]);
  await first.getByRole('button',{name:'Pause'}).click();await first.getByText('Befehl gesendet.').waitFor();
  await second.getByRole('slider').press('ArrowRight');await second.getByText('Befehl gesendet.').waitFor();
  assert.deepEqual((await sent()).map(row=>[row.entity,row.kind]),[[a,'pause'],[b,'volume']]);
  assert.equal(await host.locator('[data-ps-zone-media-card="'+c+'"]').getByRole('button',{name:'Pause'}).count(),1);
  n=await calls();await page.evaluate(()=>changeState('media_player.second',{assumed_state:true}));
  await checkSummary(group,'Zustand nur angenommen.');assert.equal(await second.getByRole('slider').count(),0);assert.equal(await calls(),n);
  await page.evaluate(()=>changeState('media_player.second',{assumed_state:false}));await checkSummary(group);assert.equal(await calls(),n);
  // Current display registry may be changed in place. No grouped stale text/selection.
  await page.evaluate(()=>inPlaceMove());await group.waitFor({state:'detached'});assert.equal(await calls(),n);
  await page.evaluate(()=>{changeRegistry('good');openZone();});await checkSummary(group);n=await calls();
  await page.evaluate(()=>inPlaceLabel());await group.waitFor({state:'detached'});assert.equal(await calls(),n);
  for(const kind of ['area','platform','id','replacement']){
   await page.evaluate(()=>{changeRegistry('good');openZone();});await checkSummary(group);n=await calls();
   const stale=await group.getByRole('button',{name:'Zur Originalkarte: '+b,exact:true}).elementHandle();
   await first.getByRole('button',{name:'Pause'}).focus();
   await page.evaluate(kind=>inPlaceMarker(kind),kind);await group.waitFor({state:'detached'});
   await stale.evaluate(el=>el.click());assert.equal(await calls(),n);assert.equal((await sent()).length,2);
   assert.equal(await second.locator('.ps-media-detail h3').evaluate(el=>el.getRootNode().activeElement===el),false);
  }
  // Current registry replacement is handled by the existing lifecycle; explicit reopen only.
  for(const kind of ['hidden','foreign','absent']){
   await page.evaluate(kind=>{changeRegistry(kind);openZone();},kind);await first.getByText('Wiedergabe · Fernsehbild · Quelle: TV').waitFor();
   assert.equal(await group.count(),0);assert.equal(await first.getByRole('button',{name:'Pause'}).count(),1);
  }
  for(const kind of ['ambiguous','shared','single']){
   await page.evaluate(kind=>{changeRegistry('good');window.mode=kind;openZone();},kind);
   await first.getByText('Wiedergabe · Fernsehbild · Quelle: TV').waitFor();assert.equal(await group.count(),0);
  }
  await page.evaluate(()=>{window.mode='good';openZone();});await checkSummary(group);
  await page.evaluate(()=>role(false));await group.waitFor({state:'detached'});
  await page.evaluate(()=>{role(true);openZone();});await checkSummary(group);
  await page.evaluate(()=>actor('other-actor'));await group.waitFor({state:'detached'});
  await page.evaluate(()=>{actor('fixture');openZone();});await checkSummary(group);
  // The actual Mini and Full renderers reuse the same summary and existing cards.
  const key='device:'+'a'.repeat(32),mini=host.locator('[data-ps-mini-brain]');
  if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
  for(const mode of ['mini','full']){
   if(mode==='full')await page.evaluate(()=>openFull());
   const scope=mode==='mini'?mini:host;
   const pin=scope.locator('.native-brain-markers button[data-brain-key="'+key+'"]');await pin.waitFor();
   const before=await calls();await pin.press('+');
   const summary=scope.locator('.brain-deep-media-siblings .ps-media-siblings');await checkSummary(summary);
   const cards=scope.locator('.brain-deep-media');assert.equal(await cards.count(),2);
   await summary.getByRole('button',{name:'Zur Originalkarte: '+b,exact:true}).click();
   assert(await cards.filter({hasText:'Lautstärke'}).locator('.ps-media-detail h3').last().evaluate(el=>el.getRootNode().activeElement===el));
   assert.equal(await calls(),before);assert.equal((await sent()).length,2);
   if(mode==='full'){const stale=await summary.getByRole('button',{name:'Zur Originalkarte: '+b,exact:true}).elementHandle();await page.evaluate(()=>inPlaceMarker('replacement'));await summary.waitFor({state:'detached'});await stale.evaluate(el=>el.click());assert.equal(await calls(),before);}
   await scope.locator('.native-brain-crumbs').getByRole('button',{name:'Testzone',exact:true}).click();assert.equal(await summary.count(),0);
  }
  await page.evaluate(()=>{changeRegistry('absent');openFull();});
  const absentPin=host.locator('.native-brain-markers button[data-brain-key="'+key+'"]');await absentPin.waitFor();await absentPin.press('+');
  await host.locator('.brain-deep-media').first().getByRole('button',{name:'Pause'}).waitFor();
  assert.equal(await host.locator('.brain-deep-media-siblings .ps-media-siblings').count(),0);
  assert.equal((await sent()).length,2);assert.equal(await page.evaluate(()=>calls.filter(row=>row.type==='call_service').length),0);
  console.log((app?'App renderer':'Native renderer')+' '+width+': exact current physical sibling relation/IDs, same-name different device excluded; status/caps independent, one-click focus existing original, exact direct actions unchanged; absent map/foreign/hidden/shared/ambiguous/assumed/revoked plus in-place area/platform/id and replacement row fail closed; Zone/Mini/Full no extra query; actual App absent map remains ordinary cards');
  await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
