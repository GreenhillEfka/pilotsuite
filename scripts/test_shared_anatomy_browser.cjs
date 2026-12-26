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
const overviewSymbolic='Zonenfarben aus bestätigter gemeinsamer PilotSuite-Zuordnung · Symbolische Karte; keine räumliche Atlaszuordnung.';
const selectedSymbolic='Zonenfarbe aus bestätigter gemeinsamer PilotSuite-Zuordnung · Symbolische Karte; keine räumliche Atlaszuordnung.';
const unavailableSymbolic='Gemeinsame Zuordnung nicht bestätigt · neutrale symbolische Karte; keine räumliche Atlaszuordnung.';
// Actual mounted symbolic map, not a loaded anatomical volume or neutral GL.
function readSymbolicFlags(stage){
 return {connected:stage.isConnected,canvases:stage.querySelectorAll('canvas').length,
  underlay:stage.hasAttribute('data-anatomy-underlay'),anchored:stage.hasAttribute('data-anatomy-anchored'),fullyBound:stage.hasAttribute('data-anatomy-fully-bound')};
}
function assertSymbolicFlags(frame){assert.deepEqual(frame,{connected:true,canvases:0,underlay:false,anchored:false,fullyBound:false});}
function readSymbolicFill(el){
 const style=getComputedStyle(el),box=el.getBoundingClientRect(),fill=el.getAttribute('fill');
 const rgb=/^#[0-9a-f]{6}$/i.test(fill??'')?[1,3,5].map(i=>parseInt(fill.slice(i,i+2),16)):null;
 const actual=typeof style.fill==='string'?style.fill.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i):null;
 const painted=!!rgb&&(style.fill?.toLowerCase()===fill.toLowerCase()||actual&&rgb.every((v,i)=>v===Number(actual[i+1])));
 let left=box.left,right=box.right,top=box.top,bottom=box.bottom;
 const positive=()=>[left,right,top,bottom].every(Number.isFinite)&&right>left&&bottom>top;
 const clips=v=>['hidden','clip','scroll','auto','overlay'].includes(v);
 let visible=!!painted&&el.isConnected&&positive()&&Number(style.fillOpacity)>0;
 // A computed hue and own rect are not evidence of paint if a composed
 // stage/card ancestor is transparent, hidden or clips the entire shape.
 // This is a conservative positive rect intersection, not pixel occlusion.
 for(let node=el;visible&&node;node=node.assignedSlot??node.parentElement??node.getRootNode()?.host??null){
  const css=getComputedStyle(node),normal=[css.clipPath,css.webkitClipPath,css.maskImage,css.webkitMaskImage,css.filter].every(v=>!v||v==='none')&&
   (!css.clip||css.clip==='auto')&&(!css.contentVisibility||css.contentVisibility==='visible');
  visible=normal&&node.isConnected&&css.display!=='none'&&css.visibility==='visible'&&Number(css.opacity)>0;
  if(!visible||node===el)continue;
  const containment=/\b(?:paint|strict|content)\b/.test(css.contain??'');
  const clipX=containment||clips(css.overflowX),clipY=containment||clips(css.overflowY);
  if(!clipX&&!clipY)continue;
  const r=node.getBoundingClientRect();
  const sx=node.offsetWidth>0?r.width/node.offsetWidth:1,sy=node.offsetHeight>0?r.height/node.offsetHeight:1;
  const x=r.left+node.clientLeft*sx,y=r.top+node.clientTop*sy;
  if(clipX){left=Math.max(left,x);right=Math.min(right,r.right,x+node.clientWidth*sx);}
  if(clipY){top=Math.max(top,y);bottom=Math.min(bottom,r.bottom,y+node.clientHeight*sy);}
  visible=positive();
 }
 return {fill,visible:!!visible};
}
function callWitness(actor,admin,op,fields={}){return {actor,admin,request:{type:'pilotsuite_single_action/'+op,...fields}};}
function assertPriorSymbolicCalls(rows,actor,anchor){
 // The earlier synthetic fixture has only these existing normal read
 // shapes (including initial House and automatic selected-zone reads).
 // The single normal full-zone visit also mounts its existing Zonenende
 // status section, even with no configured controls or automation runs.
 // This is the one read-only end_status, not end_preview or execution.
 const endRead=callWitness(actor,true,'end_status',{anchor});
 const allowed=[callWitness(actor,true,'workspace'),callWitness(actor,true,'workspace',{include_overview_context:true}),
  callWitness(actor,true,'workspace',{anchor}),callWitness(actor,true,'workspace',{anchor,include_device_scope:true,include_rule_parameters:true}),
  callWitness(actor,true,'brain_topology',{anchor}),callWitness(actor,true,'brain_runs',{anchor}),
  callWitness(actor,true,'zone_activity',{anchor}),callWitness(actor,true,'zone_buttons',{anchor}),endRead];
 const exact=(a,b)=>a&&b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(b).every(key=>a[key]===b[key]);
 const matches=(row,w)=>row&&Object.keys(row).length===3&&row.actor===w.actor&&row.admin===w.admin&&exact(row.request,w.request);
 assert(rows.length>0&&rows.every(row=>allowed.some(w=>matches(row,w))),
  'earlier symbolic fixture may only dispatch its exact old-actor passive reads');
 assert.equal(rows.filter(row=>matches(row,endRead)).length,1,'one existing selected-zone end status read');
}
function assertHeldMetadataTerminal(state){
 assert.equal(state.events.length,1,'one exact held Request terminal event');
 const terminal=state.events[0];
 assert.equal(terminal.afterRevocationStarted,true,'terminal event belongs to retired metadata');
 if(terminal.kind==='finished'){
  assert.equal(terminal.ok,true,'exact held 200 response finished');assert.equal(state.fulfill,'fulfilled');return 'finished';
 }
 // Match WebKit's own pinned request-failure cancellation predicate.
 // A generic route.fulfill rejection is not a cancellation witness.
 assert.equal(terminal.kind,'failed');assert.equal(terminal.cancelled,true,'exact held request cancellation');
 assert(['fulfilled','rejected'].includes(state.fulfill));return 'cancelled';
}
function beginRetiredSymbolicWatch({actor,revoked,labels,oldColors}){
 const host=window.host,root=host.shadowRoot,stages=root.querySelectorAll('.brain-figure'),oldStage=stages[0];
 if(host.ha.user.id!==actor||host.ha.user.is_admin!==true||stages.length!==1||!oldStage.isConnected)throw Error('old actor physical symbolic mount not current');
 const colors=new Map(oldColors),geometry='canvas.brain-anatomy-underlay,[data-anatomy-underlay],[data-anatomy-anchored],[data-anatomy-fully-bound]';
 const statuses='.brain-anatomy-status,.brain-mini-anatomy-status',fills='[data-zone-volume],.brain-overview-swatch[data-zone-key] circle';
 const staleFill=(node,value=node?.getAttribute?.('fill'))=>{
  const id=node?.getAttribute?.('data-zone-volume')??node?.parentElement?.getAttribute?.('data-zone-key');
  return colors.has(id)&&value===colors.get(id);
 };
 const staleStatus=node=>node?.matches?.(statuses)&&labels.includes(node.textContent);
 const staleNode=node=>node===oldStage||node?.contains?.(oldStage)||node?.matches?.(geometry)||staleFill(node)||staleStatus(node)||
  !!node?.querySelector?.(geometry)||[...node?.querySelectorAll?.(statuses)??[]].some(staleStatus)||[...node?.querySelectorAll?.(fills)??[]].some(n=>staleFill(n));
 host.hass={...host.ha,user:{id:revoked,is_admin:false}};
 const faults=new Set();let samples=0;
 const inspect=(records=[])=>{
  samples++;
  if(window.host!==host||host.shadowRoot!==root||!host.isConnected||host.ha.user.id!==revoked||host.ha.user.is_admin!==false)faults.add('actor');
  if(oldStage.isConnected||root.contains(oldStage))faults.add('mount');
  if(root.querySelector(geometry))faults.add('geometry');
  if([...root.querySelectorAll(statuses)].some(staleStatus))faults.add('source');
  if([...root.querySelectorAll(fills)].some(n=>staleFill(n)))faults.add('palette');
  // Also examine delivered changes; do not hide an observed intermediate
  // stale value merely because the final snapshot is already neutral.
  for(const record of records){
   if(record.type==='childList'&&[...record.addedNodes,...record.removedNodes].some(staleNode))faults.add('mutation');
   if(record.type==='attributes'&&record.attributeName==='fill'&&staleFill(record.target,record.oldValue))faults.add('palette');
   if(record.type==='attributes'&&['data-anatomy-underlay','data-anatomy-anchored','data-anatomy-fully-bound'].includes(record.attributeName)&&record.oldValue!==null)faults.add('geometry');
   if(record.type==='characterData'&&labels.includes(record.oldValue)&&record.target.parentElement?.matches(statuses))faults.add('source');
  }
  return {samples,faults:[...faults]};
 };
 const observer=new MutationObserver(records=>inspect(records));
 observer.observe(root,{subtree:true,childList:true,attributes:true,attributeOldValue:true,characterData:true,characterDataOldValue:true});
 const immediate=inspect();
 window.retiredSymbolicWatch={sample:()=>inspect(observer.takeRecords()),finish:()=>{const result=inspect(observer.takeRecords());observer.disconnect();delete window.retiredSymbolicWatch;return result;}};
 return immediate;
}
async function bounded(promise,label){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label)),12000);})]);}finally{clearTimeout(timer);}}
const assets={'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js','brain-anatomy-renderer-v1.js':'brain_anatomy_renderer.js',
 'brain-anatomy-paint-v1.js':'brain_anatomy_paint.js','brain-anatomy-slots-v1.js':'brain_anatomy_slots.js','brain-anatomy-preferences-v1.js':'brain_anatomy_preferences.js',
 'brain-anatomy-vertices-v1.bin':'brain-anatomy-vertices-v1.bin','brain-anatomy-indices-v1.bin':'brain-anatomy-indices-v1.bin','brain-anatomy-segments-v1.json':'brain-anatomy-segments-v1.json'};
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  const fixtures=[];
  for(const [width,app] of [[1280,false],[320,true]]){
   const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();page.setDefaultTimeout(12000);
   const root=app?bundled:source,geometryAttempts=[];
   await page.route(origin+'/**',req=>{
    const name=new URL(req.request().url()).pathname.slice(1),file=assets[name];
    // This deliberately partial fixture never admits old or R48 geometry.
    // The existing metadata/model preference Javascript remains unchanged.
    if(name.startsWith('brain-volume-r48-v1-')||name==='brain-anatomy-vertices-v1.bin'||name==='brain-anatomy-indices-v1.bin'){
     geometryAttempts.push(name.startsWith('brain-volume-r48-v1-')?'volume':'legacy');return req.abort();
    }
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
     calls.push({actor:host.ha.user.id,admin:host.ha.user.is_admin,request:structuredClone(req)});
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
   const verifySymbolic=async(scope,expected,selected=false)=>{
    await scope.getByText(expected,{exact:true}).waitFor({state:'visible'});
    const status=scope.locator(selected?'.brain-mini-anatomy-status':'.brain-anatomy-status');
    assert.equal(await status.count(),1);assert.equal(await status.textContent(),expected);assert.equal(await status.isVisible(),true);
    const stage=scope.locator('.brain-figure');assert.equal(await stage.count(),1);
    await stage.waitFor({state:'visible'});assertSymbolicFlags(await stage.evaluate(readSymbolicFlags));
    assert.deepEqual(geometryAttempts,[],'partial mapping cannot request geometry');
   };
   const open=async(expected=overviewSymbolic)=>{
    // The real default preparation resolves a symbolic assignment, leaving
    // the anatomical preview checkbox unchecked (no geometry was loaded).
    await toggle.waitFor();await verifySymbolic(panel,expected);assert.equal(await toggle.isChecked(),false);
   };
   const fill=async id=>{const shape=panel.locator('[data-zone-volume="'+id+'"]');assert.equal(await shape.count(),1);
    const actual=await shape.evaluate(readSymbolicFill);assert.equal(actual.visible,true,'visible symbolic fill for '+id);return actual.fill;};
   const local=()=>page.evaluate(()=>{
    const keys=Object.keys(localStorage).filter(key=>key.startsWith('pilotsuite.brain-anatomy-slots.v1:')).sort();
    return localStorage.getItem(localKey)===expectedLocal&&JSON.stringify(keys)===JSON.stringify(expectedLocal===null?[]:[localKey]);
   });
   await open();assert.equal(await fill(a),colors[0]);assert.equal(await fill(b),colors[1]);if(app)assert.equal(await fill(c),colors[13]);assert.equal(await local(),true);
   // Mini must read the projection for the exact visual ID and preserve the
   // same color in this storage partition, without introducing local state.
   const name=roster.find(row=>row.anchor===a).name;
   await panel.getByRole('button',{name:'In '+name+' zoomen',exact:true}).click();
   await panel.getByRole('heading',{name:'Zonenkarte: '+name,exact:true}).waitFor();
   await verifySymbolic(panel,selectedSymbolic,true);
   const fullColor=panel.locator('.brain-overview-swatch[data-zone-key="'+a+'"] circle');
   assert.equal(await fullColor.count(),1);assert.deepEqual(await fullColor.evaluate(readSymbolicFill),{fill:colors[0],visible:true});assert.equal(await local(),true);
   await panel.getByRole('button',{name:'Zone bedienen',exact:true}).click();
   const mini=panel.locator('[data-ps-mini-brain]');await verifySymbolic(mini,selectedSymbolic,true);
   const miniColor=mini.locator('.brain-overview-swatch[data-zone-key="'+a+'"] circle');
   assert.equal(await miniColor.count(),1);assert.deepEqual(await miniColor.evaluate(readSymbolicFill),{fill:colors[0],visible:true});
   assert.equal(await local(),true);
   fixtures.push({page,panel,toggle,open,fill,local,width,context,geometryAttempts});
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
   await f.open();assert.equal(await f.fill(a),colors[13]);assert.equal(await f.fill(alias),colors[13]);assert.equal(await f.fill(b),colors[1]);assert.equal(await f.fill(c),colors[2]);assert.equal(await f.local(),true);
   // Invalid/stale shared projection must never fall back to a conflicting
   // browser-local record, even on the device that has one.
   await f.page.evaluate(({roster,mapping})=>{window.roster=roster;window.mapping=mapping;window.host.openView('brain');},
    {roster:[make(a,'Zone A',va),make(b,'Zone B',vb)],mapping:envelope([[va,0],[vb,0]])});
   await f.open(unavailableSymbolic);
   assert.equal(await f.fill(a),colors[13]);assert.equal(await f.fill(b),colors[13]);assert.equal(await f.local(),true);
   await f.page.evaluate(mapping=>{window.mapping=mapping;window.host.openView('brain');},envelope([[va,0],[vb,1]],'f'.repeat(64)));
   await f.open(unavailableSymbolic);
   assert.equal(await f.fill(a),colors[13]);assert.equal(await f.fill(b),colors[13]);assert.equal(await f.local(),true);
   // A previous actor's late visual preparation cannot attach a shared
   // anatomical surface or create/edit any local preference.
   // Arm before the existing fresh overview, since preparation now starts
   // automatically. Hold one genuine metadata request from the old actor.
   const prior=await f.page.evaluate(()=>window.calls.slice());
   assertPriorSymbolicCalls(prior,actor,a);
   const oldRead=callWitness(actor,true,'workspace'),revoked='fixture-revoked';
   const newRead=callWitness(revoked,false,'workspace',{include_overview_context:true});
   const assertCalls=async(expected)=>assert.deepEqual(await f.page.evaluate(()=>window.calls),expected);
   let release,seen,resolveRoute,resolveTerminal,held=0,lateDenied=0,fulfill=null,armed=true,heldRequest=null,revocationStarted=false;
   const hit=new Promise(resolve=>{seen=resolve;}),done=new Promise(resolve=>{resolveRoute=resolve;}),terminal=new Promise(resolve=>{resolveTerminal=resolve;});
   const events=[];
   const onFinished=request=>{if(request!==heldRequest)return;
    const event={kind:'finished',afterRevocationStarted:revocationStarted,ok:false};events.push(event);
    void request.response().then(response=>{event.ok=response?.request()===request&&response.status()===200&&!request.failure();},()=>{}).finally(resolveTerminal);
   };
   const onFailed=request=>{if(request!==heldRequest)return;
    const failure=request.failure(),cancelled=typeof failure?.errorText==='string'&&failure.errorText.includes('cancelled');
    events.push({kind:'failed',afterRevocationStarted:revocationStarted,cancelled});resolveTerminal();
   };
   f.page.on('requestfinished',onFinished);f.page.on('requestfailed',onFailed);
   const metadata=origin+'/brain-anatomy-segments-v1.json';
   const holdRoute=async req=>{
    const request=req.request();let admitted=false;
    try{admitted=armed&&!held&&request.method()==='GET'&&request.url()===metadata&&request.frame()===f.page.mainFrame()&&request.postDataBuffer()===null;}catch{}
    if(!admitted){lateDenied++;return req.abort();}
    held++;heldRequest=request;await new Promise(resolve=>{release=resolve;seen();});
    try{await req.fulfill({path:path.join(f.width===320?bundled:source,'brain-anatomy-segments-v1.json'),contentType:'application/json'});fulfill='fulfilled';}
    catch{fulfill='rejected';}finally{resolveRoute();}
   };
   await f.page.route(metadata,holdRoute);
   let lateOutcome;
   try{
    await f.page.evaluate(mapping=>{window.mapping=mapping;window.host.openView('brain');},envelope([[va,0],[vb,1]]));
    await f.toggle.waitFor();await bounded(hit,'old actor metadata request not reached');assert.equal(held,1);
    await assertCalls([...prior,oldRead]);assert.equal(events.length,0,'old request still held before revoke');
    revocationStarted=true;
    const immediate=await f.page.evaluate(beginRetiredSymbolicWatch,{actor,revoked,labels:[overviewSymbolic,selectedSymbolic,unavailableSymbolic],oldColors:[[a,colors[0]],[b,colors[1]]]});
    assert.deepEqual(immediate,{samples:1,faults:[]},'old symbolic mount and source withdrawn before release');
    await assertCalls([...prior,oldRead,newRead]);
    armed=false;release();
    await bounded(Promise.all([done,terminal]),'exact old metadata terminal missing');
    lateOutcome=assertHeldMetadataTerminal({events,fulfill});
    const settled=await f.page.evaluate(()=>window.retiredSymbolicWatch.sample());assert.deepEqual(settled.faults,[]);
    await f.page.waitForTimeout(100);
    const observed=await f.page.evaluate(()=>window.retiredSymbolicWatch.finish());
    assert(observed.samples>=3);assert.deepEqual(observed.faults,[],'retired symbolic scope never revived in observed DOM mutations or checkpoints');
    await assertCalls([...prior,oldRead,newRead]);
    assert.equal(lateDenied,0);assert.equal(held,1);assert.equal(events.length,1);
   }finally{
    armed=false;release?.();
    f.page.off('requestfinished',onFinished);f.page.off('requestfailed',onFailed);
   }
   for(const status of [overviewSymbolic,selectedSymbolic,unavailableSymbolic])assert.equal(await f.panel.getByText(status,{exact:true}).isVisible(),false);
   for(const [id,color] of [[a,colors[0]],[b,colors[1]]]){const shape=f.panel.locator('[data-zone-volume="'+id+'"]');if(await shape.count())assert.notEqual(await shape.getAttribute('fill'),color,'revoked current symbolic assignment withdrawn');}
   assert.equal(await f.panel.locator('canvas.brain-anatomy-underlay,[data-anatomy-underlay],[data-anatomy-anchored],[data-anatomy-fully-bound]').count(),0);
   assert.deepEqual(f.geometryAttempts,[]);assert.equal(await f.local(),true);
   console.log(f.width+': actual '+(f.width===320?'packaged mirror':'native')+' renderer, isolated storage, shared symbolic Full/Mini stable colors, rename/order/new/unknown/duplicate conflict neutral; no geometry or local overwrite; held stale metadata '+lateOutcome);
   await f.context.close();
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
