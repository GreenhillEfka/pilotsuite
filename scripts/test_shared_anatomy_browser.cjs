'use strict';
// Two independent browser storage partitions using the actual native and
// packaged App product modules, with a synthetic already-attested server record.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
const bundled=path.resolve(__dirname,'../pilotsuite/pilotsuite/web/app-panel');
const mesh='hra-exterior-v1.3-z13-quadric-v1';
const colors=JSON.parse(fs.readFileSync(path.join(source,'brain-anatomy-segments-v1.json'),'utf8')).map(row=>row.color);
const instance='a'.repeat(64),actor='same-fixture-actor';
const a='binary_sensor.fixture_a',b='binary_sensor.fixture_b',c='binary_sensor.fixture_c',unknown='binary_sensor.fixture_unknown',alias='binary_sensor.fixture_alias';
const va='registry:'+'b'.repeat(32),vb='registry:'+'c'.repeat(32),vc='registry:'+'a'.repeat(32);
const make=(anchor,name,visual_id)=>({anchor,name,state:'off',...(visual_id?{visual_id}:{})});
const envelope=(assignments,scope=instance,status='ready')=>({schema:'pilotsuite/anatomy-shared/1',scope,status,revision:'d'.repeat(64),record:{schema:1,meshRevision:mesh,assignments}});
const origin='https://shared-anatomy.fixture';
const assets={'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js','brain-anatomy-renderer-v1.js':'brain_anatomy_renderer.js',
 'brain-anatomy-paint-v1.js':'brain_anatomy_paint.js','brain-anatomy-slots-v1.js':'brain_anatomy_slots.js','brain-anatomy-preferences-v1.js':'brain_anatomy_preferences.js',
 'brain-anatomy-vertices-v1.bin':'brain-anatomy-vertices-v1.bin','brain-anatomy-indices-v1.bin':'brain-anatomy-indices-v1.bin','brain-anatomy-segments-v1.json':'brain-anatomy-segments-v1.json'};
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  const fixtures=[];
  for(const [width,app] of [[1280,false],[320,true]]){
   const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();page.setDefaultTimeout(12000);
   const root=app?bundled:source;
   await page.route(origin+'/**',req=>{
    const name=new URL(req.request().url()).pathname.slice(1),file=assets[name];
    if(file)return req.fulfill({path:path.join(root,app?name:file),contentType:name.endsWith('.bin')?'application/octet-stream':name.endsWith('.json')?'application/json':'application/javascript'});
    return req.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
   });
   await page.route(url=>url.origin!==origin,route=>route.abort());
   await page.goto(origin+'/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
   const roster=app?[make(b,'Umbenannte Zone B',vb),make(a,'Umbenannte Zone A',va),make(c,'Neue Zone C',vc)]:
    [make(a,'Zone A',va),make(b,'Zone B',vb)];
   const mapping=envelope([[va,0],[vb,1]]),conflictingLocal=JSON.stringify({schema:1,meshRevision:mesh,assignments:[[va,8],[vb,9]]});
   await page.evaluate(({roster,mapping,instance,actor,app,conflictingLocal})=>{
    window.roster=roster;window.mapping=mapping;window.calls=[];
    window.localKey='pilotsuite.brain-anatomy-slots.v1:'+actor+':'+instance;
    if(app)localStorage.setItem(localKey,conflictingLocal);
    window.expectedLocal=app?conflictingLocal:null;
    const host=document.querySelector('ps-zone-action'),connection=Object.assign(new EventTarget(),{connected:true});
    const states=Object.fromEntries(roster.map(row=>[row.anchor,{entity_id:row.anchor,state:'off',attributes:{device_class:'presence'}}]));
    window.host=host;
    host.hass={connection,user:{id:actor,is_admin:true},states,callWS:async req=>{
     calls.push(req);
     if(req.type.endsWith('/workspace')){
      if(!req.anchor)return {zones:roster===window.roster?roster:window.roster,visual_instance_id:instance,visual_slot_mapping:window.mapping};
      const row=window.roster.find(value=>value.anchor===req.anchor);
      const source=window.mapping,slot=source.record?.assignments.filter(entry=>entry[0]===row?.visual_id)??[];
      return {zone:row?.name??'Unknown',presence:'off',members:[],sensors:{items:[],truncated:false},subrooms:[],scenes:[],thermostats:[],vacuums:[],
       visual_id:row?.visual_id,visual_instance_id:instance,visual_slot_mapping:{...source,record:{...source.record,assignments:slot}}};
     }
     if(req.type.endsWith('/brain_topology'))return {rules:[]};return {};
    }};
    host.openView('brain');
   },{roster,mapping,instance,actor,app,conflictingLocal});
   const panel=page.locator('ps-zone-action'),toggle=panel.getByRole('checkbox',{name:'Anatomische Kontur (neutrale Vorschau)',exact:true});
   const open=async()=>{await toggle.waitFor();await toggle.check();await panel.getByText(/Anatomische Zonenfarben aus bestätigter gemeinsamer PilotSuite-Zuordnung/).waitFor();await panel.locator('canvas.brain-anatomy-underlay').waitFor();};
   const fill=id=>panel.locator('[data-zone-volume="'+id+'"]').getAttribute('fill');
   const local=()=>page.evaluate(()=>localStorage.getItem(localKey)===expectedLocal);
   await open();assert.equal(await fill(a),colors[0]);assert.equal(await fill(b),colors[1]);if(app)assert.equal(await fill(c),colors[13]);assert.equal(await local(),true);
   // Mini must read the projection for the exact visual ID and preserve the
   // same color in this storage partition, without introducing local state.
   const name=roster.find(row=>row.anchor===a).name;
   await panel.getByRole('button',{name:'In '+name+' zoomen',exact:true}).click();
   await panel.getByRole('button',{name:'Zone bedienen',exact:true}).click();
   const mini=panel.locator('[data-ps-mini-brain]');await mini.getByText(/gemeinsame PilotSuite-Zuordnung/).waitFor();
   assert.equal(await mini.locator('.brain-overview-swatch[data-zone-key="'+a+'"] circle').getAttribute('fill'),colors[0]);
   assert.equal(await local(),true);
   fixtures.push({page,panel,toggle,open,fill,local,width,context});
  }
  for(const f of fixtures){
   // Server has now accepted one new slot; the older placements survive
   // even though the new ID sorts ahead of both older identities.
   await f.page.evaluate(({roster,mapping})=>{window.roster=roster;window.mapping=mapping;window.host.openView('brain');},
    {roster:[make(c,'Neu',vc),make(b,'B Alias',vb),make(a,'A Alias',va),make(unknown,'Unbekannt')],mapping:envelope([[vc,2],[va,0],[vb,1]])});
   await f.open();assert.equal(await f.fill(a),colors[0]);assert.equal(await f.fill(b),colors[1]);assert.equal(await f.fill(c),colors[2]);assert.equal(await f.fill(unknown),colors[13]);assert.equal(await f.local(),true);
   // Two anchors claim the same identity: neither gets its formerly
   // assigned color. A different uniquely confirmed identity retains it.
   await f.page.evaluate(({roster,mapping})=>{window.roster=roster;window.mapping=mapping;window.host.openView('brain');},
    {roster:[make(a,'A',va),make(alias,'A doppelt',va),make(b,'B',vb),make(c,'C',vc)],mapping:envelope([[vc,2],[vb,1]])});
   await f.open();assert.equal(await f.fill(a),colors[13]);assert.equal(await f.fill(alias),colors[13]);assert.equal(await f.fill(b),colors[1]);assert.equal(await f.fill(c),colors[2]);
   // Invalid/stale shared projection must never fall back to a conflicting
   // browser-local record, even on the device that has one.
   await f.page.evaluate(({roster,mapping})=>{window.roster=roster;window.mapping=mapping;window.host.openView('brain');},
    {roster:[make(a,'Zone A',va),make(b,'Zone B',vb)],mapping:envelope([[va,0],[vb,0]])});
   await f.toggle.waitFor();await f.toggle.check();await f.panel.getByText(/Gemeinsame Zuordnung nicht bestätigt · neutrale Anatomie/).waitFor();
   assert.equal(await f.fill(a),colors[13]);assert.equal(await f.fill(b),colors[13]);assert.equal(await f.local(),true);
   await f.page.evaluate(mapping=>{window.mapping=mapping;window.host.openView('brain');},envelope([[va,0],[vb,1]],'f'.repeat(64)));
   await f.toggle.waitFor();await f.toggle.check();await f.panel.getByText(/Gemeinsame Zuordnung nicht bestätigt · neutrale Anatomie/).waitFor();
   assert.equal(await f.fill(a),colors[13]);assert.equal(await f.local(),true);
   // A previous actor's late visual preparation cannot attach a shared
   // anatomical surface or create/edit any local preference.
   await f.page.evaluate(mapping=>{window.mapping=mapping;window.host.openView('brain');},envelope([[va,0],[vb,1]]));
   await f.toggle.waitFor();
   let release,seen;const hit=new Promise(resolve=>{seen=resolve;});
   await f.page.route(origin+'/brain-anatomy-segments-v1.json',async req=>{
    await new Promise(resolve=>{release=resolve;seen();});
    try{await req.fulfill({path:path.join(f.width===320?bundled:source,'brain-anatomy-segments-v1.json'),contentType:'application/json'});}catch{}
   });
   await f.toggle.check();await hit;
   await f.page.evaluate(()=>{window.host.hass={...window.host.ha,user:{id:'fixture-revoked',is_admin:false}};});
   release();await f.page.waitForTimeout(100);
   assert.equal(await f.panel.locator('canvas.brain-anatomy-underlay').count(),0);assert.equal(await f.local(),true);
   console.log(f.width+': actual '+(f.width===320?'packaged App':'native')+' renderer, isolated storage, shared Full/Mini stable colors, rename/order/new/unknown/duplicate conflict neutral; no local overwrite');
   await f.context.close();
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
