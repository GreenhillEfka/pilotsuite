'use strict';
// Extract real product code; all DOM, actor attestation and host transport fake.
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const model=require('../pilotsuite/pilotsuite/web/workspace-model.js'),src=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const start=src.indexOf(' const borrowedSlug='),end=src.indexOf(' async function nativeAvailability(',start);assert(start>0&&end>start);
const replyStart=src.indexOf(' function projectNativeDialogReply('),replyEnd=src.indexOf(' async function readOwningStyxMeasurement(',replyStart);assert(replyStart>0&&replyEnd>replyStart);
const borrowedSource=src.slice(start,end)+'\n'+src.slice(replyStart,replyEnd);
const slug='0d79c5e8_pilotsuite',actor='a'.repeat(32),anchor='binary_sensor.fixture',entity='light.fixture',ns='pilotsuite_single_action/',origin='https://ha.example.invalid',ingress='/api/hassio_ingress/'+'b'.repeat(43)+'/';
const plain=v=>JSON.parse(JSON.stringify(v));
function fixture(flags={}){
 const events=[],ticks=new Map();let timerSerial=0,timerStarts=0,timerStops=0;const socket={readyState:1},connection=new EventTarget(),document=new EventTarget(),parentDoc=new EventTarget(),parent=new EventTarget(),window=new EventTarget();
 connection.connected=true;connection.socket=socket;let close=0,token=0;connection.close=()=>close++;Object.defineProperty(connection,'auth',{get(){token++;throw Error('no token');}});
 const user={id:actor,is_admin:true},config={version:'2026.12.3'},desc={url_path:slug,component_name:'app',config:{addon:slug},require_admin:true};
 const diag={core_version:config.version,integration_version:model.nativeBuild.version,native_entry:flags.nativeEntry===true,...(flags.retirementGuard===true?{native_retirement_guard:true}:{}),runtime_attested:true,native_protocol:model.nativeBuild.protocol,native_backend_build:model.nativeBuild.backend};
 const zones={zones:[{anchor,name:'Fixture',state:'on'}]},selected=flags.selected??{zone:'Fixture',presence:'on',members:[{entity,name:'Lamp'},{entity:'climate.fixture',name:'Climate'}],sensors:{items:[],truncated:false}};
 const states={[anchor]:{entity_id:anchor,state:'on'},[entity]:{entity_id:entity,state:'on'},'climate.fixture':{entity_id:'climate.fixture',state:'heat'},'light.foreign':{entity_id:'light.foreign',state:'on'}};
 const entities=Object.fromEntries([anchor,entity,'climate.fixture','light.foreign'].map(id=>[id,{entity_id:id,platform:'fixture',hidden:false,disabled:false}]));
 if(flags.activity){selected.device_scope=flags.activity.scope;Object.assign(states,flags.activity.states);}
 if(flags.stockExtras){const media='media_player.fixture',sw='switch.fixture',climate='climate.fixture';selected.members.push({entity:media,name:'Media'},{entity:sw,name:'Outlet'});selected.thermostats=[{entity:climate,name:'Climate'}];config.unit_system={temperature:'°C'};
  states[media]={entity_id:media,state:'playing',attributes:{supported_features:1|4|1024|2048|4096|16384,volume_level:0,source:'TV',source_list:['TV','HDMI 1']}};entities[media]={entity_id:media,platform:'androidtv'};entities['media_player.peer']={entity_id:'media_player.peer',platform:'sonos'};states['media_player.peer']={entity_id:'media_player.peer',state:'playing',attributes:{}};
  states[sw]={entity_id:sw,state:'off',attributes:{device_class:'outlet'}};entities[sw]={entity_id:sw,platform:'fixture'};
  states[climate]={entity_id:climate,state:'heat',attributes:{supported_features:1,temperature:21,min_temp:5,max_temp:30}};
  states[entity]={entity_id:entity,state:'on',attributes:{supported_color_modes:['brightness'],brightness:127}};
 }
 if(flags.optical){const lux='sensor.fixture_lux';zones.zones[0].visual_id='registry:'+'a'.repeat(32);zones.zones[0].light_summary=[{entity:lux,kind:'illuminance',unit:'lx',registry_id:'c'.repeat(32),label_id:'fixture',reading_origin:'unique_assigned_light'}];entities[anchor]={entity_id:anchor,id:'a'.repeat(32),labels:['fixture','habitus_zone']};entities[lux]={entity_id:lux,id:'c'.repeat(32),labels:['fixture'],platform:'template'};states[lux]={entity_id:lux,state:'0',attributes:{device_class:'illuminance',unit_of_measurement:'lx'}};}
 if(flags.climateOverview){const t='sensor.fixture_temperature',h='sensor.fixture_humidity';zones.zones[0].climate_summary=[{entity:t,kind:'temperature',unit:'°C',registry_id:'d'.repeat(32),label_id:'fixture'},{entity:h,kind:'humidity',unit:'%',registry_id:'e'.repeat(32),label_id:'fixture'}];for(const d of zones.zones[0].climate_summary){entities[d.entity]={entity_id:d.entity,id:d.registry_id,labels:['fixture'],platform:'fixture'};states[d.entity]={entity_id:d.entity,state:d.kind==='temperature'?'21.5':'53',attributes:{device_class:d.kind,unit_of_measurement:d.unit,private:'never'}};}if(flags.climateOverview==='only')delete zones.zones[0].light_summary;if(flags.badClimate)flags.badClimate(zones.zones[0]);}
 if(flags.searchOverview){zones.zones[0].search_lights=[{entity,name:'Lamp'}];zones.zones[0].search_cards_partial=true;entities[entity].labels=['fixture'];if(flags.searchOverview==='only')delete zones.zones[0].light_summary;if(flags.searchOverview==='history')zones.zones[0].search_history=[{entity:'sensor.fixture_temperature',unit:'°C',name:'Temperature'}];}
 const root={isConnected:true,shadowRoot:{},hass:{connection,user,config,panels:{[slug]:desc},states,entities,callService:async(...a)=>{events.push(['service',...a]);await flags.onService?.(f,a);}},parentNode:{}};
 if(flags.nativeEntry===true||flags.retirementClaim===true)root.hass.panels['pilotsuite-zone']={component_name:'custom',url_path:'pilotsuite-zone',config:{pilotsuite_control_protocol:model.nativeBuild.protocol,...((flags.retirementClaim??flags.retirementGuard)===true?{pilotsuite_workspace_retirement_watch:true}:{}),_panel_custom:{name:'ps-zone-action',module_url:'/pilotsuite-single-action/zone-v27.js',embed_iframe:false,trust_external:false}}};
 class N extends EventTarget{constructor(tag,text=''){super();this.tag=tag;this.textContent=text;this.children=[];this.isConnected=true;this.disabled=false;this.attrs={};}append(...rows){for(const row of rows)row.parent=this;this.children.push(...rows);}replaceChildren(...rows){for(const row of rows)row.parent=this;this.children=rows;}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(row=>row!==this);}setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];}getClientRects(){return this.isConnected?[1]:[];}contains(node){return this===node||this.children.some(child=>child.contains?.(node));}getRootNode(){return document;}get valueAsNumber(){return Number(this.value);}}
 const E=(tag,text='')=>new N(tag,text),B=(label,fn)=>Object.assign(E('button',label),{click:fn});
 const panel={localName:'ha-panel-app',isConnected:true,panel:desc,parentNode:{},shadowRoot:{querySelector:()=>frame}},frame={localName:'iframe',isConnected:true,ownerDocument:parentDoc,contentDocument:document,contentWindow:window,getRootNode:()=>({host:panel})};
 document.hidden=false;parentDoc.hidden=false;parentDoc.querySelector=()=>root;parent.document=parentDoc;parent.Object=Object;parent.Array=Array;parent.location={origin,pathname:'/'+slug};parent.MutationObserver=class{observe(){}disconnect(){}};
 window.parent=parent;window.top=parent;window.frameElement=frame;window.document=document;
 const location={origin,pathname:ingress};const sandbox={window,document,location, E,B,ingressNative:true,EventTarget,Event,AbortController,setTimeout,clearTimeout,performance,setInterval:(fn,delay)=>{assert.equal(delay,1000);timerStarts++;ticks.set(++timerSerial,fn);return timerSerial;},clearInterval:id=>{if(ticks.delete(id))timerStops++;},URL,M:model,nativeBase:origin+ingress,view:'native-zones',nativeHost:{hidden:false},appUtility:null,nativeFacade:null,nativeConnecting:null,zoneNavOverview:null,zoneNavStatus:null,clearNativeZoneSidebar(){},updateConnectionSettings(){},nativePanel:{anchor,seq:1},exactZone:x=>typeof x==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(x)?x:null,
  fetch:async(url,options)=>{events.push('attest');assert.equal(url.href,origin+ingress+'api/v1/app-host-session');assert.equal(options.method,'POST');assert.equal(options.redirect,'error');assert.equal(options.credentials,'same-origin');assert.deepEqual(plain(options.headers),{'X-PilotSuite-Expected-Actor':actor});await flags.onAttest?.(f);return {ok:flags.attest!==false,status:flags.attest===false?403:200,headers:new Map([['content-type','application/json']]),json:async()=>({status:flags.attest===false?'unavailable':'available'})};}};
 if(flags.housePresence){if(flags.housePresence!=='mixed')delete zones.zones[0].light_summary;zones.presence_observation={basis:'authorized_workspace_presence_anchors_only',status:'observed',visible_anchors:1,present:1,absent:0,unknown:0};states[anchor]={entity_id:anchor,state:'on',attributes:{device_class:'occupancy'}};flags.badPresence?.(zones,entities);}
 connection.sendMessagePromise=async function(req){assert.equal(this,connection);events.push(req.type+(req.anchor?':'+req.anchor:req.include_overview_light_summary?':optical':''));if(flags.stockMutates)req.id=events.length;await flags.onSend?.(f,req);if(req.type==='auth/current_user')return flags.user??user;if(req.type===ns+'workspace_diagnostics')return flags.diag??diag;if(flags.historyReply&&(req.type==='history/history_during_period'||req.type===ns+'workspace'&&req.include_history_sources===true))return flags.historyReply(req);if(req.type===ns+'workspace')return req.anchor?selected:req.include_overview_light_summary?zones:{...zones,zones:zones.zones.map(r=>{const {light_summary,climate_summary,...base}=r;return base;})};if(req.type===ns+'brain_runs')return flags.activity?.response??{runs:[],active_paths:[]};if(req.type===ns+'brain_topology')return flags.activity?.topology??flags.topology??{rules:[{entity:'automation.fixture',name:'Rule',targets:[entity,'light.foreign']}]};if(req.type===ns+'vacuum'&&flags.vacuumReply)return flags.vacuumReply(req);if(req.type===ns+'scene_existing'&&flags.sceneReply)return flags.sceneReply(req);if([ns+'scene_capture_preview',ns+'scene_difference',ns+'scene_preview',ns+'managed_scene_catalog'].includes(req.type)&&flags.sceneReadReply)return flags.sceneReadReply(req);if(req.type===ns+'confirm'&&flags.sceneConfirmReply)return flags.sceneConfirmReply(req);if([ns+'managed_scene_prepare',ns+'managed_scene_confirm',ns+'managed_scene_status'].includes(req.type)&&flags.managedSceneReply)return flags.managedSceneReply(req);if(req.type===ns+'dialog')return flags.styxReply?flags.styxReply(req):{code:'measurement',answer:'Fixture: Temperatur 21,5 °C. Aktueller eindeutig zugeordneter Messwert. Kein Geräteauftrag.',choices:[]};throw Error('unexpected command');};
 const watches=[],stops=[],retirementWatches=[],retirementStops=[];
 if(flags.watch||flags.retirementGuard||flags.retirementClaim)connection.subscribeMessage=async (callback,message,options)=>{
  if(message.type===ns+'native_workspace_retirement_watch'){
   assert.deepEqual(plain(message),{type:ns+'native_workspace_retirement_watch'});assert.equal(options.resubscribe,false);assert.equal(typeof options.preCheck,'function');
   if(options.preCheck()!==true)throw Error('retirement preCheck');const row={callback,message,options};retirementWatches.push(row);events.push('retirement-watch');
   await flags.holdRetirement?.(row,retirementWatches.length);if(flags.retirementDeny)throw {code:'unavailable'};if(flags.retirementNoHandle)return null;
   return async()=>{retirementStops.push(row);if(flags.retirementOffMissing)throw {code:'not_found'};};
  }
  assert.equal(flags.watch,true);assert.equal(message.type,'subscribe_events');assert.equal(options.resubscribe,false);assert.equal(typeof options.preCheck,'function');
  if(options.preCheck()!==true)throw Error('preCheck');const row={callback,message,options};watches.push(row);await flags.holdWatch?.(row,watches.length);
  return async()=>{stops.push(row);await flags.holdStop?.(row,stops.length);};
 };
 const f={events,watches,stops,retirementWatches,retirementStops,tick:()=>[...ticks.values()].forEach(fn=>fn()),timers:()=>({starts:timerStarts,stops:timerStops,active:ticks.size}),root,panel,frame,document,parentDoc,parent,connection,socket,sandbox,assertPassive(){assert.equal(close,0);assert.equal(token,0);},run:()=>vm.runInNewContext(borrowedSource+';borrowNativeHost(()=>true,()=>{},'+(flags.optical===true)+')',sandbox),begin:()=>vm.runInNewContext(borrowedSource+';beginBorrowedHost();nativeConnecting;',sandbox),retire:()=>vm.runInNewContext('retireBorrowedFacade()',sandbox)};return f;
}
const startEvents=['attest','auth/current_user',ns+'workspace_diagnostics',ns+'workspace'];
test('actual borrowed path exact host handshake, one overview, selected, original no extra native read',async()=>{
 const f=fixture(),facade=await f.run();assert(facade);assert.equal(facade.panelContract.borrowedOriginalOnly,true);assert.equal(facade.panelContract.nativeEntry,false);assert.deepEqual(f.events,startEvents);
 assert.deepEqual(plain((await facade.callWS({type:ns+'workspace'})).zones),[{anchor,name:'Fixture',state:'on'}]);assert.deepEqual(f.events,startEvents);
 assert.equal((await facade.callWS({type:ns+'workspace',anchor})).zone,'Fixture');const selected=[...startEvents,'attest','auth/current_user',ns+'workspace:'+anchor];assert.deepEqual(f.events,selected);
 assert.equal(facade.states[entity].entity_id,entity);assert.equal(facade.states['light.foreign'],undefined);
 for(const id of [entity,'climate.fixture'])assert.deepEqual(plain(await facade.verifyZoneDetails({anchor,entity:id,isCurrent:()=>true})),{anchor,entity:id});
 assert.deepEqual(f.events,[...selected,'attest','auth/current_user','attest','auth/current_user']);
 const prior=f.events.length;assert.equal(await facade.verifyZoneDetails({anchor,entity:'light.foreign',isCurrent:()=>true}),false);for(const type of ['call_service',ns+'preview',ns+'confirm',ns+'zone_media_command'])await assert.rejects(facade.callWS({type}));assert.equal(f.events.length,prior);
 assert.notEqual(facade.connection,f.connection);facade.retireBorrowed();assert.equal(facade.connection.connected,false);f.assertPassive();
});
test('denied attestation / wrong current actor / native build mismatch do not expose facade',async()=>{for(const flags of [{attest:false},{user:{id:'c'.repeat(32),is_admin:true}},{diag:{core_version:'2026.12.3',integration_version:'old',native_entry:false}}]){const f=fixture(flags);assert.equal(await f.run(),null);f.assertPassive();}});
test('wrong actual owning host or disconnected/hidden never attests',async()=>{for(const change of [f=>f.frame.contentWindow={},f=>f.panel.panel.config.addon='bad',f=>f.parent.location.pathname='/other',f=>f.socket.readyState=3,f=>f.document.hidden=true,f=>f.root.hass.user={id:actor,is_admin:false}]){const f=fixture();change(f);assert.equal(await f.run(),null);assert.deepEqual(f.events,[]);}});
test('observed visibility retirement is sticky across restore; no parent close',async()=>{const f=fixture(),facade=await f.run();f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));f.document.hidden=false;assert.equal(facade.connection.connected,false);await assert.rejects(facade.callWS({type:ns+'workspace'}));assert.deepEqual(f.events,startEvents);f.assertPassive();});
test('held exact selected request A-to-B-to-A sequence cannot expose stale result',async()=>{let entered,release;const pending=new Promise(ok=>entered=ok),wait=new Promise(ok=>release=ok);const f=fixture({onSend:async(f,r)=>{if(r.anchor){entered();await wait;}}});const facade=await f.run();await facade.callWS({type:ns+'workspace'});const work=facade.callWS({type:ns+'workspace',anchor});await pending;f.sandbox.nativePanel.seq+=2;release();await assert.rejects(work);assert.equal(await facade.verifyZoneDetails({anchor,entity,isCurrent:()=>true}),false);f.assertPassive();});
test('product actual borrowed code has no popup, parent navigation, generic host connection exposure or token',()=>{const source=src.slice(start,end);assert.doesNotMatch(source,/window\.open\(|postMessage\(|\.auth\b|access_token|\.conn\.close\(/);assert.match(source,/borrowedOriginalOnly:true/);});

test('actual pending attempt retired on leave before held attestation, A-to-B-to-A cannot revive',async()=>{let entered,release;const pending=new Promise(ok=>entered=ok),wait=new Promise(ok=>release=ok);const f=fixture({onAttest:async()=>{entered();await wait;}});const result=f.begin();await pending;f.sandbox.view='native-brain';f.retire();f.sandbox.view='native-zones';release();assert.equal(await result,null);assert.equal(f.sandbox.nativeConnecting,null);assert.deepEqual(f.events,['attest']);f.assertPassive();});

const settle=()=>new Promise(ok=>setImmediate(ok));
test('recovered owning light uses exact selected native member, current stock State, one deliberate stock service',async()=>{
 const f=fixture({watch:true}),facade=await f.run();await facade.callWS({type:ns+'workspace'});await facade.callWS({type:ns+'workspace',anchor});
 f.root.hass.states[entity].attributes={};
 assert.equal(facade.mountBorrowedStockControl({anchor,entity:'light.foreign',name:'Foreign',isCurrent:()=>true}),null);
 const host=facade.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(host);const before=f.events.length;
 assert.equal(host.children[0].children[0].textContent,'Ausschalten');host.children[0].children[0].click();await settle();
 assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','light','turn_off',{entity_id:entity}]]);f.assertPassive();
});
test('recovered owning control denies stale registry, group, scope and held actor before service',async()=>{
 const denied=fixture({watch:true}),facade=await denied.run();await facade.callWS({type:ns+'workspace'});await facade.callWS({type:ns+'workspace',anchor});denied.root.hass.states[entity].attributes={};
 denied.root.hass.entities[entity].platform='group';assert.equal(facade.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),null);denied.root.hass.entities[entity].platform='fixture';
 const host=facade.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(host);denied.root.hass.entities={...denied.root.hass.entities};const before=denied.events.length;host.children[0].children[0].click();await settle();assert.equal(denied.events.length,before);
 let release,hold=false;const gate=new Promise(ok=>release=ok),held=fixture({watch:true,onAttest:()=>hold?gate:undefined}),scope=await held.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});held.root.hass.states[entity].attributes={};
 const card=scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(card);hold=true;card.children[0].children[0].click();await settle();held.sandbox.nativePanel.seq++;release();await settle();assert(!held.events.some(x=>Array.isArray(x)&&x[0]==='service'));held.assertPassive();
});

test('recovered light stale displayed sample cannot send; deliberate fresh activation uses exact current direction',async()=>{
 const f=fixture({watch:true}),facade=await f.run();await facade.callWS({type:ns+'workspace'});await facade.callWS({type:ns+'workspace',anchor});f.root.hass.states[entity].attributes={};
 const host=facade.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),old=host.children[0].children[0];
 f.root.hass.states[entity]={entity_id:entity,state:'off',attributes:{}};const before=f.events.length;old.click();await settle();assert.equal(f.events.length,before);
 assert.equal(host.children[0].children[0],old);assert.equal(old.textContent,'Einschalten');const press=new Event('pointerdown');Object.defineProperties(press,{button:{value:0},isPrimary:{value:true}});old.dispatchEvent(press);old.click();await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','light','turn_on',{entity_id:entity}]]);facade.retireBorrowed();old.click();await settle();assert.equal(f.events.filter(x=>Array.isArray(x)&&x[0]==='service').length,1);
});
test('borrowed workspace attaches exact stock card before mounting shortcut with connected scope',()=>{const zone=fs.readFileSync(path.join(__dirname,'../custom_components/pilotsuite_single_action/zone.js'),'utf8'),start=zone.indexOf('  async showBorrowedWorkspace('),end=zone.indexOf('  async showWorkspace(',start),slice=zone.slice(start,end);assert.match(slice,/card\.append\(control\);body\.append\(card\);\s*const inline=ha\.mountBorrowedStockControl\(/);assert.match(slice,/isCurrent:\(\)=>current\(\)&&\(!scopedSection\|\|mount\.current\(\)\)&&control\.isConnected&&card\.isConnected/);});

test('physical stock flight survives local retirement and does not permit same-state remount duplicate',async()=>{
 let release,paused=false;const gate=new Promise(ok=>release=ok),f=fixture({watch:true,onService:()=>paused?gate:undefined}),scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});f.root.hass.states[entity].attributes={};
 const make=()=>scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});const first=make();paused=true;first.children[0].children[0].click();await settle();assert.equal(f.events.filter(x=>Array.isArray(x)&&x[0]==='service').length,1);
 f.sandbox.window.dispatchEvent(new Event('pagehide')); // local operation and owning facade retire, physical service remains held
 // Same shell cannot recreate an admitted stale scope. This direct extraction deliberately tests the shared physical fence and uncertainty separately.
 assert.equal(f.sandbox.nativeConnecting,null);assert.equal(vm.runInNewContext('Boolean(owningStockPhysicalFlight)',f.sandbox),true);
 release();await settle();assert.equal(vm.runInNewContext('Boolean(owningStockPhysicalFlight)',f.sandbox),false);assert.equal(f.events.filter(x=>Array.isArray(x)&&x[0]==='service').length,1);
});

test('stock same sample remains fenced after send; only fresh reported State permits next exact command',async()=>{
 const f=fixture({watch:true}),scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});f.root.hass.states[entity].attributes={};
 const make=()=>scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});const first=make();first.children[0].children[0].click();await settle();assert.equal(first.children[1].textContent,'Befehl an Home Assistant gesendet.');const before=f.events.length;const second=make();second.children[0].children[0].click();await settle();assert.equal(f.events.length,before);assert.equal(second.children[1].textContent,'Noch kein neuer Gerätezustand. Kein weiterer Befehl gesendet.');
 f.root.hass.states[entity]={entity_id:entity,state:'off',attributes:{}};second.children[0].children[0].click();await settle();assert.equal(f.events.length,before);second.children[0].children[0].click();await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','light','turn_on',{entity_id:entity}]]);
});

test('shared selected registry watch must ACK all four before scoped read and action; actual registry event withdraws same stale map',async()=>{
 let release;const gate=new Promise(ok=>release=ok),f=fixture({watch:true,holdWatch:(_,count)=>count===4?gate:undefined}),scope=await f.run();await scope.callWS({type:ns+'workspace'});f.root.hass.states[entity].attributes={};
 const prior=f.events.length,wait=scope.callWS({type:ns+'workspace',anchor});await settle();
 assert.deepEqual(f.watches.map(x=>x.message.event_type),['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated']);assert(!f.events.slice(prior).includes(ns+'workspace:'+anchor));
 assert.equal(scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),null);
 release();await wait;const card=scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(card);const before=f.events.length;
 f.watches[1].callback({});card.children[0].children[0].click();await settle();assert.equal(f.events.length,before);assert.equal(scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),null);assert.equal(f.stops.length,4);
});
test('missing physical watch preserves passive old Original only, no active action',async()=>{const f=fixture(),scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});f.root.hass.states[entity].attributes={};assert.equal(scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),null);assert.deepEqual(plain(await scope.verifyZoneDetails({anchor,entity,isCurrent:()=>true})),{anchor,entity});});

const turn=()=>new Promise(ok=>setImmediate(ok));
function registryFixture(f){const pending=[],removals=[];f.connection.subscribeMessage=function(callback,message,options){assert.equal(this,f.connection);assert.deepEqual(plain(message),{type:'subscribe_events',event_type:message.event_type});assert.equal(options.resubscribe,false);assert.equal(options.preCheck(),true);let resolve,reject;const ack=new Promise((ok,no)=>{resolve=ok;reject=no;});const row={callback,event:message.event_type,resolve:()=>resolve(()=>new Promise(done=>removals.push({row,done}))),reject};pending.push(row);return ack;};return {pending,removals};}
async function waitForCount(rows,n){for(let i=0;i<100&&rows.length<n;i++)await turn();assert.equal(rows.length,n);}
test('owning selected scope exact four ACK before read, shared local callback and sticky registry retirement',async()=>{const f=fixture(),watch=registryFixture(f),facade=await f.run();await facade.callWS({type:ns+'workspace'});const work=facade.callWS({type:ns+'workspace',anchor});await waitForCount(watch.pending,4);assert.deepEqual(watch.pending.map(x=>x.event),['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated']);assert.deepEqual(f.events,[...startEvents,'attest','auth/current_user']);watch.pending.slice(0,3).forEach(x=>x.resolve());await turn();assert(!f.events.includes(ns+'workspace:'+anchor));watch.pending[3].resolve();assert.equal((await work).zone,'Fixture');let ready=0,retired=0;const args={anchor,seq:1,isCurrent:()=>true,onReady:()=>ready++,onRetire:()=>retired++};assert.equal(facade.registerBorrowedBinarySnapshot(args),true);assert.equal(ready,1);assert.equal(facade.registerBorrowedBinarySnapshot(args),false);assert.equal(watch.pending.length,4);watch.pending[0].callback({data:{entity_id:entity}});assert.equal(retired,1);assert.equal(await facade.verifyZoneDetails({anchor,entity,isCurrent:()=>true}),false);assert.equal(watch.removals.length,4);const fresh=facade.callWS({type:ns+'workspace',anchor});await turn();assert.equal(watch.pending.length,4);watch.removals.slice(0,3).forEach(x=>x.done());await turn();assert.equal(watch.pending.length,4);watch.removals[3].done();await waitForCount(watch.pending,8);watch.pending.slice(4).forEach(x=>x.resolve());await fresh;assert.equal(facade.registerBorrowedBinarySnapshot(args),true);assert.equal(ready,2);facade.retireBorrowed();assert.equal(retired,2);await waitForCount(watch.removals,8);watch.removals.slice(4).forEach(x=>x.done());f.assertPassive();});
test('held same-seq selected replacement drains every late ACK before one new physical watch set',async()=>{const f=fixture(),watch=registryFixture(f),facade=await f.run();await facade.callWS({type:ns+'workspace'});const old=facade.callWS({type:ns+'workspace',anchor});const oldResult=assert.rejects(old);await waitForCount(watch.pending,4);const fresh=facade.callWS({type:ns+'workspace',anchor});await turn();assert.equal(watch.pending.length,4);watch.pending.forEach(x=>x.resolve());await oldResult;await waitForCount(watch.removals,4);assert(!f.events.includes(ns+'workspace:'+anchor));watch.removals.slice(0,3).forEach(x=>x.done());await turn();assert.equal(watch.pending.length,4);watch.removals[3].done();await waitForCount(watch.pending,8);watch.pending.slice(4).forEach(x=>x.resolve());await fresh;assert.equal(f.events.filter(x=>x===ns+'workspace:'+anchor).length,1);facade.retireBorrowed();await waitForCount(watch.removals,8);watch.removals.slice(4).forEach(x=>x.done());f.assertPassive();});
test('supported denied registry watch never falls back to selected read or light action; definite deny permits explicit fresh scope after teardown',async()=>{const f=fixture(),watch=registryFixture(f),scope=await f.run();await scope.callWS({type:ns+'workspace'});const first=scope.callWS({type:ns+'workspace',anchor}),denied=assert.rejects(first);await waitForCount(watch.pending,4);watch.pending[0].reject({code:'unauthorized'});watch.pending.slice(1).forEach(x=>x.resolve());await denied;await waitForCount(watch.removals,3);assert(!f.events.includes(ns+'workspace:'+anchor));assert.equal(scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),null);const fresh=scope.callWS({type:ns+'workspace',anchor});await turn();assert.equal(watch.pending.length,4);watch.removals.forEach(x=>x.done());await waitForCount(watch.pending,8);watch.pending.slice(4).forEach(x=>x.resolve());await fresh;scope.retireBorrowed();await waitForCount(watch.removals,7);watch.removals.slice(3).forEach(x=>x.done());});
test('unknown physical subscription result poisons this exact socket and does not retry',async()=>{const f=fixture(),watch=registryFixture(f),scope=await f.run();await scope.callWS({type:ns+'workspace'});const first=scope.callWS({type:ns+'workspace',anchor}),denied=assert.rejects(first);await waitForCount(watch.pending,4);watch.pending[0].reject(Error('uncertain'));watch.pending.slice(1).forEach(x=>x.resolve());await denied;await waitForCount(watch.removals,3);watch.removals.forEach(x=>x.done());await turn();await assert.rejects(scope.callWS({type:ns+'workspace',anchor}));assert.equal(watch.pending.length,4);assert(!f.events.includes(ns+'workspace:'+anchor));});

test('lost supported registry method cannot fall back to passive original after selection',async()=>{const f=fixture({watch:true}),scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});delete f.connection.subscribeMessage;assert.equal(await scope.verifyZoneDetails({anchor,entity,isCurrent:()=>true}),false);assert.equal(scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),null);await settle();assert.equal(f.stops.length,4);});
test('actual registry event during held direct actor recheck prevents stock light service even when State and map unchanged',async()=>{let release,hold=false;const gate=new Promise(ok=>release=ok),f=fixture({watch:true,onAttest:()=>hold?gate:undefined}),scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});f.root.hass.states[entity].attributes={};const card=scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(card);hold=true;card.children[0].children[0].click();await settle();f.watches[0].callback({});release();await settle();assert(!f.events.some(x=>Array.isArray(x)&&x[0]==='service'));assert.equal(f.stops.length,4);});
test('supported subscribe loss cannot enter a fresh passive fallback selection',async()=>{const f=fixture({watch:true}),scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});delete f.connection.subscribeMessage;const before=f.events.filter(x=>x===ns+'workspace:'+anchor).length;await assert.rejects(scope.callWS({type:ns+'workspace',anchor}));assert.equal(f.events.filter(x=>x===ns+'workspace:'+anchor).length,before);});
test('local shared snapshot callback throw and synchronous retirement are not granted',async()=>{const f=fixture({watch:true}),scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});const base={anchor,seq:1,isCurrent:()=>true,onReady(){},onRetire(){}};assert.equal(scope.registerBorrowedBinarySnapshot({...base,isCurrent(){throw Error('fixture');}}),false);assert.equal(scope.registerBorrowedBinarySnapshot({...base,onReady(){scope.retireBorrowed();}}),false);});

const brainWorkspace={type:ns+'workspace',anchor,include_device_scope:true,include_rule_parameters:true},topologyRequest={type:ns+'brain_topology',anchor};
function enterBrain(f){f.sandbox.view='native-brain';f.sandbox.nativePanel.nativeView='brain';f.sandbox.nativePanel.brainResume={anchor};f.sandbox.nativePanel.seq++;}
test('current owning Brain uses one shared physical lease, exact typed pair, no foreign State/action, stock wire id private',async()=>{const f=fixture({watch:true,stockMutates:true}),scope=await f.run();await scope.callWS({type:ns+'workspace'});enterBrain(f);await scope.callWS({type:ns+'workspace'});let retired=0;const t=scope.beginBorrowedReadScope({route:'brain',anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true,onRetire:()=>retired++});assert(t);await assert.rejects(scope.callWS(brainWorkspace));assert.equal(await t.ready,true);assert(t.current());const before=f.events.length;const [data,graph]=await Promise.all([scope.callWS(brainWorkspace),scope.callWS(topologyRequest)]);assert.equal(data.zone,'Fixture');assert.equal(graph.rules.length,1);assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'workspace:'+anchor,ns+'brain_topology:'+anchor]);assert.equal(f.watches.length,4);assert(!Object.hasOwn(brainWorkspace,'id'));assert(!Object.hasOwn(topologyRequest,'id'));assert.equal(scope.states['light.foreign'],undefined);assert.equal(scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),null);for(const r of [{...brainWorkspace,admin_zone_discovery:true},{...topologyRequest,include_stop_review:true},{type:'call_service'},topologyRequest])await assert.rejects(scope.callWS(r));f.watches[0].callback({});assert.equal(retired,1);assert.equal(t.current(),false);assert.equal(scope.states[entity],undefined);await settle();assert.equal(f.stops.length,4);f.assertPassive();});
test('owning typed branch operation captions stay literal read metadata on the existing exact pair, no stock control or extra wire',async()=>{
 const raw={rules:[{entity:'automation.fixture',name:'Rule',targets:[entity,'light.foreign'],steps:[
   {path:'action/0',targets:[entity],configured_operation:'turn_on'},{path:'action/1',targets:[entity],configured_operation:'turn_off'},
   {path:'action/2',targets:['light.foreign']}]}]},f=fixture({watch:true,topology:raw}),scope=await f.run();
 await scope.callWS({type:ns+'workspace'});enterBrain(f);await scope.callWS({type:ns+'workspace'});
 const t=scope.beginBorrowedReadScope({route:'brain',anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true});assert(t);await t.ready;
 const before=f.events.length;const [,graph]=await Promise.all([scope.callWS(brainWorkspace),scope.callWS(topologyRequest)]);
 assert.deepEqual(plain(graph),raw);assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'workspace:'+anchor,ns+'brain_topology:'+anchor]);
 assert.equal(scope.states['light.foreign'],undefined);assert.equal(scope.canBorrowedBrainOriginal({anchor,entity:'light.foreign'}),false);
 assert.equal(scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),null);
 await assert.rejects(scope.callWS({type:'call_service',domain:'light',service:'turn_on',target:{entity_id:entity}}));
 assert.equal(f.events.length,before+4);scope.retireBorrowed();f.assertPassive();
});
test('owning selected Brain malformed foreign realm topology rejects without invoking accessors or granting stale State',async()=>{let calls=0;const raw={rules:[{entity:'automation.fixture',name:'Rule'}]};Object.defineProperty(raw.rules[0],'targets',{enumerable:true,get(){calls++;return [entity];}});const f=fixture({watch:true,topology:raw}),scope=await f.run();await scope.callWS({type:ns+'workspace'});enterBrain(f);const t=scope.beginBorrowedReadScope({route:'brain',anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true});assert(t);await t.ready;await assert.rejects(scope.callWS(topologyRequest));assert.equal(calls,0);assert.equal(t.current(),false);assert.equal(scope.states[entity],undefined);f.assertPassive();});

test('current Brain Original is exact selected workspace State only and same fresh stock actor; graph-only foreign stays passive',async()=>{const f=fixture({watch:true}),scope=await f.run();await scope.callWS({type:ns+'workspace'});enterBrain(f);await scope.callWS({type:ns+'workspace'});const t=scope.beginBorrowedReadScope({route:'brain',anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true});await t.ready;await Promise.all([scope.callWS(brainWorkspace),scope.callWS(topologyRequest)]);const before=f.events.length;assert.equal(scope.canBorrowedBrainOriginal({anchor,entity:'light.foreign'}),false);assert.equal(scope.canBorrowedBrainOriginal({anchor,entity}),true);assert.equal(await scope.verifyBorrowedBrainOriginal({anchor,entity:'light.foreign',isCurrent:()=>true}),false);assert.equal(f.events.length,before);assert.deepEqual(plain(await scope.verifyBorrowedBrainOriginal({anchor,entity,isCurrent:()=>true})),{anchor,entity});assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);f.sandbox.nativePanel.seq++;assert.equal(scope.states[entity],undefined);assert.equal(await scope.verifyBorrowedBrainOriginal({anchor,entity,isCurrent:()=>true}),false);await settle();assert.equal(f.stops.length,4);});
test('same owner route transition retires selected ticket but not owning facade for Brain and Zones',()=>{const events=[],box={view:'native-zones',borrowedReadRoutes:new Set(['native-zones','native-brain']),borrowedPending:null,nativeRulesSection:null,nativeFacade:{panelContract:{borrowedOriginalOnly:true},withdrawBorrowedReadScope(){events.push('scope')}},nativePanel:{withdrawScheduleWindows(){},withdrawSensorReportTimes(){},withdrawSensorHealth(){},withdrawHousePresence(){},withdrawDepartureScope(){}},title:{},subtitle:{},sidebar:{querySelectorAll:()=>[]},zoneEditorMenuLink:null,zoneLabelsMenuLink:null,styxNav:null,nativeLocation:()=>null,retireDirectOriginal:()=>{},retireBorrowedFacade:()=>events.push('facade'),markNativeZoneSidebar:()=>{}};const i=src.indexOf(' function markNativeRoute('),j=src.indexOf(' function navigate(',i);vm.runInNewContext(src.slice(i,j),box);box.markNativeRoute('native-brain',{anchor});assert.equal(box.view,'native-brain');assert.deepEqual(events,['scope']);box.markNativeRoute('native-brain',{anchor});assert.deepEqual(events,['scope']);box.markNativeRoute('native-zones',{anchor});assert.deepEqual(events,['scope','scope']);box.borrowedAppFrame=()=>false;box.markNativeRoute('native-settings',{anchor});assert.equal(events.at(-1),'facade');});
test('current owning config projects only stock temperature unit scalar',async()=>{const f=fixture(),scope=await f.run();f.root.hass.config.unit_system={temperature:'°F',length:'mi'};assert.deepEqual(plain(scope.config),{version:'2026.12.3',unit_system:{temperature:'°F'}});f.root.hass.config.unit_system.temperature='bad';assert.deepEqual(plain(scope.config),{version:'2026.12.3',unit_system:{temperature:null}});f.root.hass.config.unit_system=['°F'];assert.deepEqual(plain(scope.config),{version:'2026.12.3'});f.root.hass.config.unit_system=Object.create({temperature:'°F'});assert.deepEqual(plain(scope.config),{version:'2026.12.3'});scope.retireBorrowed();assert.deepEqual(plain(scope.config),{version:'2026.12.3'});});
test('shared snapshot initial callback cannot recursively spend another admission',async()=>{const f=fixture({watch:true}),scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});let ready=0;const args={anchor,seq:1,isCurrent:()=>true,onReady:()=>ready++,onRetire(){}};assert.equal(scope.registerBorrowedBinarySnapshot({...args,isCurrent(){assert.equal(scope.registerBorrowedBinarySnapshot(args),true);return true;}}),false);assert.equal(ready,1);});
test('Brain Original cannot be admitted from partial typed pair while topology reply held',async()=>{let entered,release;const waiting=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok),f=fixture({watch:true,onSend:async(_,r)=>{if(r.type===ns+'brain_topology'){entered();await gate;}}}),scope=await f.run();await scope.callWS({type:ns+'workspace'});enterBrain(f);await scope.callWS({type:ns+'workspace'});const t=scope.beginBorrowedReadScope({route:'brain',anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true});await t.ready;const topology=scope.callWS(topologyRequest);await waiting;await scope.callWS(brainWorkspace);assert.equal(scope.canBorrowedBrainOriginal({anchor,entity}),false);assert.equal(await scope.verifyBorrowedBrainOriginal({anchor,entity,isCurrent:()=>true}),false);release();await topology;assert.equal(scope.canBorrowedBrainOriginal({anchor,entity}),true);scope.retireBorrowed();});

async function extraScope(flags={}){const f=fixture({watch:true,stockExtras:true,...flags}),scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});return {f,scope,mount:id=>scope.mountBorrowedStockControl({anchor,entity:id,name:id,isCurrent:()=>true})};}
test('current owning media exact capability controls and source choice: one explicit stock command, no default',async()=>{const {f,mount}=await extraScope(),id='media_player.fixture',card=mount(id);assert(card);const c=card.children[0],before=f.events.length;const pause=c.children.find(x=>x.textContent==='Pause');const stop=c.children.find(x=>x.textContent.includes('Stoppen'));const source=c.children.find(x=>x.children[0]?.tag==='select')?.children[0];const volume=c.children.find(x=>x.children[0]?.tag==='input')?.children[0];assert(pause&&stop&&source&&volume);assert.equal(volume.value,'0');assert.equal(source.value,'TV');assert.deepEqual(source.children.map(x=>x.value),['TV','HDMI 1']);assert.equal(f.events.length,before);source.value='HDMI 1';source.dispatchEvent(new Event('change'));await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','media_player','select_source',{entity_id:id,source:'HDMI 1'}]]);});
test('media pure exact feature/platform/group/original source guard, STOP only playing AndroidTV',async()=>{const {f}=await extraScope();const evalIn=code=>vm.runInNewContext(code,f.sandbox);f.sandbox.hass=f.root.hass;f.sandbox.id='media_player.fixture';assert.equal(evalIn('directMediaCommand(directMediaBasis(hass,id),id,"stop").service'),'media_stop');assert.equal(evalIn('directMediaCommand(directMediaBasis(hass,id),id,"volume",0).data.volume_level'),0);assert.equal(evalIn('directMediaCommand(directMediaBasis(hass,id),id,"source","TV")'),null);f.root.hass.entities[f.sandbox.id].platform='universal';assert.equal(evalIn('directMediaBasis(hass,id)'),null);f.root.hass.entities[f.sandbox.id].platform='fixture';assert.equal(evalIn('directMediaCommand(directMediaBasis(hass,id),id,"stop")'),null);f.root.hass.states[f.sandbox.id].attributes.group_members=['media_player.fixture','media_player.other'];assert.equal(evalIn('directMediaBasis(hass,id)'),null);});
test('light slider actual percentage and climate plus/minus native reported step, exact current service only',async()=>{const {f,mount}=await extraScope(),light=mount(entity),climate=mount('climate.fixture'),sw=mount('switch.fixture');assert(light&&climate&&sw);const slider=light.children[0].children.find(x=>x.children[0]?.tag==='input').children[0],before=f.events.length;assert.equal(slider.value,'50');slider.value='75';slider.dispatchEvent(new Event('input'));assert.equal(f.events.length,before);slider.dispatchEvent(new Event('change'));await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','light','turn_on',{entity_id:entity,brightness:191}]]);const plus=climate.children[0].children.find(x=>x.textContent==='+');plus.click();await settle();assert.deepEqual(plain(f.events.at(-1)),['service','climate','set_temperature',{entity_id:'climate.fixture',temperature:21.5}]);sw.children[0].children[0].click();await settle();assert.deepEqual(plain(f.events.at(-1)),['service','switch','turn_on',{entity_id:'switch.fixture'}]);});

test('current source same immutable sample fence is separate from pause/volume; unsupported mutation still denied',async()=>{const {f,mount}=await extraScope(),id='media_player.fixture',card=mount(id);const controls=card.children[0],source=()=>controls.children.find(x=>x.children[0]?.tag==='select')?.children[0];source().value='HDMI 1';source().dispatchEvent(new Event('change'));await settle();const before=f.events.length;source().value='HDMI 1';source().dispatchEvent(new Event('change'));await settle();assert.equal(f.events.length,before);controls.children.find(x=>x.textContent==='Pause').click();await settle();assert.deepEqual(plain(f.events.at(-1)),['service','media_player','media_pause',{entity_id:id}]);});
test('exact thermostat absent step defaults and explicit invalid step denies, AndroidTV peer denies STOP/step',async()=>{const {f}=await extraScope(),id='media_player.fixture';f.sandbox.hass=f.root.hass;f.sandbox.id=id;const expr=code=>vm.runInNewContext(code,f.sandbox);assert.equal(expr('directClimateCommand(directClimateBasis(hass,"climate.fixture"),"climate.fixture","plus").data.temperature'),21.5);f.root.hass.states['climate.fixture'].attributes.target_temp_step=null;assert.equal(expr('directClimateBasis(hass,"climate.fixture")'),null);f.root.hass.entities['media_player.peer']={entity_id:'media_player.peer',platform:'fixture'};f.root.hass.states['media_player.peer']={entity_id:'media_player.peer',state:'playing',attributes:{group_members:[id,'media_player.peer']}};assert.equal(expr('directMediaCommand(directMediaBasis(hass,id),id,"stop")'),null);assert.equal(expr('directMediaCommand(directMediaBasis(hass,id),id,"volume_up")'),null);});

test('Sonos non-volume requires exact own singleton and no registered Sonos peer claim, native source grammar exact',async()=>{const {f}=await extraScope(),id='media_player.fixture',e=f.root.hass.entities[id],state=f.root.hass.states[id];f.sandbox.hass=f.root.hass;f.sandbox.id=id;const read=code=>vm.runInNewContext(code,f.sandbox);e.platform='sonos';assert.equal(read('directMediaCommand(directMediaBasis(hass,id),id,"pause")'),null);assert.equal(read('directMediaCommand(directMediaBasis(hass,id),id,"source","HDMI 1")'),null);assert.equal(read('directMediaCommand(directMediaBasis(hass,id),id,"volume",10).service'),'volume_set');state.attributes.group_members=[id];assert.equal(read('directMediaCommand(directMediaBasis(hass,id),id,"pause").service'),'media_pause');f.root.hass.entities['media_player.peer']={entity_id:'media_player.peer',platform:'sonos'};f.root.hass.states['media_player.peer']={entity_id:'media_player.peer',state:'playing',attributes:{group_members:[id,'media_player.peer']}};assert.equal(read('directMediaCommand(directMediaBasis(hass,id),id,"pause")'),null);delete f.root.hass.states['media_player.peer'].attributes.group_members;for(const list of [Array.from({length:65},(_,i)=>'s'+i),['TV','x'.repeat(121)],['TV','bad\x01'],Object.assign(['TV','HDMI 1'],{extra:'x'})]){state.attributes.source_list=list;assert.equal(read('directMediaBasis(hass,id).sourceChoices'),null);}});
test('Sonos contradictory registered peer appearing during held actor blocks exact playback and source',async()=>{for(const kind of ['pause','source']){let release,hold=false;const gate=new Promise(ok=>release=ok),{f,mount}=await extraScope({onAttest:()=>hold?gate:undefined}),id='media_player.fixture';f.root.hass.entities[id].platform='sonos';f.root.hass.states[id].attributes.group_members=[id];f.root.hass.entities['media_player.peer']={entity_id:'media_player.peer',platform:'sonos'};f.root.hass.states['media_player.peer']={entity_id:'media_player.peer',state:'playing',attributes:{}};const card=mount(id);assert(card);hold=true;if(kind==='pause')card.children[0].children.find(x=>x.textContent==='Pause').click();else{const source=card.children[0].children.find(x=>x.children[0]?.tag==='select').children[0];source.value='HDMI 1';source.dispatchEvent(new Event('change'));}await settle();f.root.hass.states['media_player.peer'].attributes.group_members=[id,'media_player.peer'];release();await settle();assert(!f.events.some(x=>Array.isArray(x)&&x[0]==='service'));}});

test('owning light focused toggle follows actual state in place without turning an old held off gesture into on',async()=>{
 const {f,scope,mount}=await extraScope(),card=mount(entity),controls=card.children[0],toggle=controls.children[0],range=()=>controls.children.find(x=>x.children[0]?.tag==='input'),services=()=>f.events.filter(x=>Array.isArray(x)&&x[0]==='service');const sample=f.root.hass.states[entity],oldRange=range();assert.equal(toggle.textContent,'Ausschalten');assert(oldRange);
 const press=new Event('pointerdown');Object.defineProperties(press,{button:{value:0},isPrimary:{value:true}});f.document.activeElement=toggle;toggle.dispatchEvent(press);const before=f.events.length;f.root.hass.states[entity]={...sample,state:'off'};f.tick();assert.equal(toggle.textContent,'Einschalten');assert.equal(controls.children[0],toggle);assert.equal(f.document.activeElement,toggle);assert.equal(range(),undefined);assert.equal(f.events.length,before);
 toggle.click();await settle();assert.equal(services().length,0,'held off must not become on');assert.equal(controls.children[0],toggle);toggle.dispatchEvent(press);toggle.click();await settle();assert.equal(services().length,1);assert.deepEqual(plain(services()[0]),['service','light','turn_on',{entity_id:entity}]);assert.equal(toggle.textContent,'Einschalten','ACK alone cannot make light on');
 f.root.hass.states[entity]={...sample,attributes:{...sample.attributes,brightness:191}};f.tick();assert.equal(toggle.textContent,'Ausschalten');assert.equal(range().children[0].value,'75');assert.equal(controls.children[0],toggle);assert.equal(f.document.activeElement,toggle);
 f.root.hass.states[entity]={...sample,state:'unavailable'};f.tick();assert.equal(toggle.textContent,'Lichtzustand nicht verfügbar');assert(toggle.disabled);assert.equal(range(),undefined);toggle.click();await settle();assert.equal(services().length,1);
 f.root.hass.states[entity]=sample;f.tick();assert.equal(toggle.textContent,'Ausschalten');assert(!toggle.disabled);assert.equal(controls.children[0],toggle);const old=f.root.hass.entities[entity];f.root.hass.entities[entity]={...old};f.tick();assert.equal(toggle.textContent,'Lichtzustand nicht mehr bestätigt');assert(toggle.disabled);assert.equal(range(),undefined);f.root.hass.entities[entity]=old;f.tick();toggle.click();await settle();assert.equal(services().length,1);scope.retireBorrowed();
});
test('owning light same-value or changed-value valid ABA cannot revive held toggle direction',async()=>{for(const changed of [true,false]){const {f,scope,mount}=await extraScope(),card=mount(entity),toggle=card.children[0].children[0],sample=f.root.hass.states[entity],services=()=>f.events.filter(x=>Array.isArray(x)&&x[0]==='service');const press=new Event('keydown');Object.defineProperties(press,{key:{value:' '},repeat:{value:false}});toggle.dispatchEvent(press);f.root.hass.states[entity]={...sample,state:changed?'off':'on'};f.tick();f.root.hass.states[entity]=sample;f.tick();assert.equal(card.children[0].children[0],toggle);toggle.click();await settle();assert.equal(services().length,0,'observed valid ABA must retire held toggle proof');toggle.dispatchEvent(press);toggle.click();await settle();assert.equal(services().length,1);assert.deepEqual(plain(services()[0]),['service','light','turn_off',{entity_id:entity}]);scope.retireBorrowed();}});
test('owning light held activation during pending failed predispatch cannot queue direction',async()=>{for(const gesture of ['pointerdown','keydown']){let begin=false,release;const gate=new Promise(ok=>release=ok),{f,scope,mount}=await extraScope({onAttest:async()=>{if(begin){await gate;throw Error('fixture predispatch unattested');}}}),card=mount(entity),controls=card.children[0],toggle=controls.children[0],services=()=>f.events.filter(x=>Array.isArray(x)&&x[0]==='service');f.document.activeElement=toggle;begin=true;toggle.click();await settle();assert.equal(toggle.attrs['aria-disabled'],'true');assert.equal(toggle.disabled,false);const press=new Event(gesture);Object.defineProperties(press,gesture==='pointerdown'?{button:{value:0},isPrimary:{value:true}}:{key:{value:' '},repeat:{value:false}});toggle.dispatchEvent(press);begin=false;release();await settle();assert.equal(controls.children[0],toggle);assert.equal(f.document.activeElement,toggle);assert.equal(toggle.attrs['aria-disabled'],undefined);assert.equal(services().length,0);toggle.click();await settle();assert.equal(services().length,0);toggle.dispatchEvent(press);toggle.click();await settle();assert.equal(services().length,1);assert.deepEqual(plain(services()[0]),['service','light','turn_off',{entity_id:entity}]);scope.retireBorrowed();}});
test('owning light dim range keeps existing focused edit and stale change fence',async()=>{const {f,scope,mount}=await extraScope(),card=mount(entity),controls=card.children[0],slider=controls.children.find(x=>x.children[0]?.tag==='input').children[0],sample=f.root.hass.states[entity],services=()=>f.events.filter(x=>Array.isArray(x)&&x[0]==='service');f.document.activeElement=slider;slider.value='80';slider.dispatchEvent(new Event('input'));f.root.hass.states[entity]={...sample,attributes:{...sample.attributes,brightness:191}};f.tick();assert.equal(controls.children.find(x=>x.children[0]?.tag==='input').children[0],slider);assert.equal(slider.value,'80');assert.equal(services().length,0);slider.dispatchEvent(new Event('change'));await settle();assert.equal(services().length,0,'stale focused range change must not send');assert.equal(controls.children.find(x=>x.children[0]?.tag==='input').children[0].value,'75');slider.dispatchEvent(new Event('change'));await settle();assert.equal(services().length,0);scope.retireBorrowed();});
test('owning light focused dim withdrawal clears old toggle and range; exact valid state can only admit new slider',async()=>{for(const invalid of ['unavailable','brightness-withdrawn']){const {f,scope,mount}=await extraScope(),card=mount(entity),controls=card.children[0],toggle=controls.children[0],range=()=>controls.children.find(x=>x.children[0]?.tag==='input'),slider=range().children[0],sample=f.root.hass.states[entity],services=()=>f.events.filter(x=>Array.isArray(x)&&x[0]==='service');f.document.activeElement=slider;slider.value='80';slider.dispatchEvent(new Event('input'));
 f.root.hass.states[entity]=invalid==='unavailable'?{...sample,state:'unavailable'}:{...sample,attributes:{supported_color_modes:['onoff']}};f.tick();assert.equal(controls.children[0],toggle);assert.equal(toggle.textContent,invalid==='unavailable'?'Lichtzustand nicht verfügbar':'Ausschalten');assert.equal(toggle.disabled,invalid==='unavailable');assert.equal(range(),undefined);assert(slider.disabled);slider.dispatchEvent(new Event('change'));await settle();assert.equal(services().length,0);
 f.root.hass.states[entity]=sample;f.tick();assert(range());assert.notEqual(range().children[0],slider);assert.equal(range().children[0].value,'50');assert.equal(toggle.textContent,'Ausschalten');assert.equal(controls.children[0],toggle);slider.dispatchEvent(new Event('change'));await settle();assert.equal(services().length,0);scope.retireBorrowed();}});
test('owning light focused valid dim edit cannot send observed changed sample ABA even at same displayed value',async()=>{for(const changed of [true,false]){const {f,scope,mount}=await extraScope(),card=mount(entity),controls=card.children[0],range=()=>controls.children.find(x=>x.children[0]?.tag==='input'),slider=range().children[0],sample=f.root.hass.states[entity],services=()=>f.events.filter(x=>Array.isArray(x)&&x[0]==='service');f.document.activeElement=slider;slider.value='80';slider.dispatchEvent(new Event('input'));f.root.hass.states[entity]={...sample,attributes:{...sample.attributes,brightness:changed?191:127}};f.tick();assert.equal(range().children[0],slider);assert.equal(slider.value,'80');f.root.hass.states[entity]=sample;f.tick();slider.dispatchEvent(new Event('change'));await settle();assert.equal(services().length,0,'observed changed sample cannot revive edited dim basis');assert(slider.disabled);assert.notEqual(range().children[0],slider);assert.equal(range().children[0].value,'50');slider.dispatchEvent(new Event('change'));await settle();assert.equal(services().length,0);scope.retireBorrowed();}});
test('one owning selected local clock refreshes multiple exact devices only when State identity changes, no HA IO',async()=>{const {f,scope,mount}=await extraScope(),light=mount(entity),climate=mount('climate.fixture'),media=mount('media_player.fixture');assert(light&&climate&&media);assert.deepEqual(f.timers(),{starts:1,stops:0,active:1});const before=f.events.length;const l=()=>light.children[0].children.find(x=>x.children[0]?.tag==='input').children[0],temp=()=>climate.children[0].children[1],vol=()=>media.children[0].children.find(x=>x.children[0]?.tag==='input').children[0];assert.equal(l().value,'50');assert.equal(temp().textContent,'Soll 21 °C');assert.equal(vol().value,'0');const unchanged=l();f.tick();assert.equal(l(),unchanged);f.root.hass.states[entity]={...f.root.hass.states[entity],attributes:{...f.root.hass.states[entity].attributes,brightness:191}};f.root.hass.states['climate.fixture']={...f.root.hass.states['climate.fixture'],attributes:{...f.root.hass.states['climate.fixture'].attributes,temperature:24.125,target_temp_step:.125}};f.root.hass.states['media_player.fixture']={...f.root.hass.states['media_player.fixture'],attributes:{...f.root.hass.states['media_player.fixture'].attributes,volume_level:.5}};f.tick();assert.equal(l().value,'75');assert.equal(temp().textContent,'Soll 24,125 °C');assert.equal(vol().value,'50');assert.equal(f.events.length,before);const oldRange=l();scope.retireBorrowed();assert.deepEqual(f.timers(),{starts:1,stops:1,active:0});assert(oldRange.disabled);assert(!light.children[0].children.some(x=>x.children[0]?.tag==='input'));assert(vol().disabled);});
test('owning climate focused arrows follow actual HA readback with stable focus and pending flight, never optimistic',async()=>{
 let release,hold=false;const gate=new Promise(ok=>release=ok),{f,mount}=await extraScope({onService:()=>hold?gate:undefined}),id='climate.fixture',card=mount(id),controls=card.children[0],minus=controls.children[0],target=controls.children[1],plus=controls.children[2];
 const update=(temperature,extra={})=>{f.root.hass.states[id]={...f.root.hass.states[id],attributes:{...f.root.hass.states[id].attributes,temperature,...extra}};f.tick();};
 const services=()=>f.events.filter(x=>Array.isArray(x)&&x[0]==='service');f.document.activeElement=plus;const before=f.events.length;update(24);assert.equal(target.textContent,'Soll 24 °C');assert.equal(controls.children[2],plus);assert.equal(f.document.activeElement,plus);assert.equal(f.events.length,before);
 hold=true;plus.click();await settle();assert.equal(services().length,1);assert.deepEqual(plain(services()[0]),['service','climate','set_temperature',{entity_id:id,temperature:24.5}]);assert.equal(target.textContent,'Soll 24 °C');assert.equal(plus.attrs['aria-disabled'],'true');assert.equal(minus.attrs['aria-disabled'],'true');assert.equal(plus.disabled,false);plus.click();await settle();assert.equal(services().length,1);
 update(25);assert.equal(target.textContent,'Soll 24 °C');assert.equal(controls.children[2],plus);hold=false;release();await settle();assert.equal(target.textContent,'Soll 25 °C');assert.equal(controls.children[2],plus);assert.equal(f.document.activeElement,plus);assert.equal(plus.attrs['aria-disabled'],undefined);
 plus.click();await settle();assert.equal(services().length,2);assert.deepEqual(plain(services()[1]),['service','climate','set_temperature',{entity_id:id,temperature:25.5}]);assert.equal(target.textContent,'Soll 25 °C');plus.click();await settle();assert.equal(services().length,2,'no new exact HA State, no repeated service');
 update(26);assert.equal(target.textContent,'Soll 26 °C');f.connection.dispatchEvent(new Event('disconnected'));assert.deepEqual(f.timers(),{starts:1,stops:1,active:0});assert(plus.disabled&&minus.disabled);assert.equal(target.textContent,'Sollwert nicht mehr bestätigt');plus.click();await settle();assert.equal(services().length,2);
});
test('owning climate held pointer or key keeps old sample fence while current display updates; invalid sample withdraws until fresh read',async()=>{
 for(const gesture of ['pointerdown','keydown']){const {f,scope,mount}=await extraScope(),id='climate.fixture',card=mount(id),controls=card.children[0],minus=controls.children[0],target=controls.children[1],plus=controls.children[2],services=()=>f.events.filter(x=>Array.isArray(x)&&x[0]==='service');
  const sample=f.root.hass.states[id];f.document.activeElement=plus;const event=new Event(gesture);Object.defineProperties(event,gesture==='pointerdown'?{button:{value:0},isPrimary:{value:true}}:{key:{value:' '},repeat:{value:false}});plus.dispatchEvent(event);
  f.root.hass.states[id]={...sample,attributes:{...sample.attributes,temperature:27}};const before=f.events.length;f.tick();assert.equal(target.textContent,'Soll 27 °C');assert.equal(controls.children[2],plus);assert.equal(f.events.length,before);plus.click();await settle();assert.equal(services().length,0,'held old sample cannot command changed HA target');assert.equal(controls.children[2],plus);assert.equal(f.document.activeElement,plus);
  plus.click();await settle();assert.equal(services().length,1);assert.deepEqual(plain(services()[0]),['service','climate','set_temperature',{entity_id:id,temperature:27.5}]);
  f.root.hass.states[id]={...sample,state:'unavailable'};f.tick();assert.equal(target.textContent,'Sollwert nicht verfügbar');assert(minus.disabled&&plus.disabled);plus.click();await settle();assert.equal(services().length,1);
  f.root.hass.states[id]={...sample,attributes:{...sample.attributes,temperature:28}};f.tick();assert.equal(target.textContent,'Soll 28 °C');assert(!plus.disabled);assert.equal(controls.children[2],plus);const old=f.root.hass.entities[id];f.root.hass.entities[id]={...old};f.tick();assert.equal(target.textContent,'Sollwert nicht mehr bestätigt');assert(plus.disabled);f.root.hass.entities[id]=old;f.tick();plus.click();await settle();assert.equal(services().length,1);scope.retireBorrowed();
 }
});

test('owning climate canceled or unavailable held activation cannot be rebound after exact State returns',async()=>{for(const mode of ['pointercancel','blur','unavailable']){const {f,scope,mount}=await extraScope(),id='climate.fixture',card=mount(id),plus=card.children[0].children[2],sample=f.root.hass.states[id],services=()=>f.events.filter(x=>Array.isArray(x)&&x[0]==='service');const press=new Event('pointerdown');Object.defineProperties(press,{button:{value:0},isPrimary:{value:true}});plus.dispatchEvent(press);if(mode==='unavailable'){f.root.hass.states[id]={...sample,state:'unavailable'};f.tick();assert(plus.disabled);f.root.hass.states[id]=sample;f.tick();assert(!plus.disabled);}else plus.dispatchEvent(new Event(mode));plus.click();await settle();assert.equal(services().length,0,mode);const key=new Event('keydown',{cancelable:true});Object.defineProperties(key,{key:{value:'Enter'},repeat:{value:true}});plus.dispatchEvent(key);assert(key.defaultPrevented);plus.dispatchEvent(press);plus.click();await settle();assert.equal(services().length,1);scope.retireBorrowed();}});

test('owning climate observed valid ABA and same-value new State cannot revive a held activation',async()=>{for(const changed of [true,false]){const {f,scope,mount}=await extraScope(),id='climate.fixture',card=mount(id),plus=card.children[0].children[2],sample=f.root.hass.states[id],services=()=>f.events.filter(x=>Array.isArray(x)&&x[0]==='service');const press=new Event('pointerdown');Object.defineProperties(press,{button:{value:0},isPrimary:{value:true}});plus.dispatchEvent(press);f.root.hass.states[id]={...sample,attributes:{...sample.attributes,temperature:changed?23:21}};f.tick();f.root.hass.states[id]=sample;f.tick();plus.click();await settle();assert.equal(services().length,0,'observed valid ABA must retire held proof, even unchanged visible value');plus.dispatchEvent(press);plus.click();await settle();assert.equal(services().length,1);scope.retireBorrowed();}});
test('owning climate held activation begun during pending predispatch cannot queue a command after failure',async()=>{for(const gesture of ['pointerdown','keydown']){let begin=false,release;const gate=new Promise(ok=>release=ok),{f,scope,mount}=await extraScope({onAttest:async()=>{if(begin){await gate;throw Error('fixture predispatch unattested');}}}),id='climate.fixture',card=mount(id),minus=card.children[0].children[0],plus=card.children[0].children[2],services=()=>f.events.filter(x=>Array.isArray(x)&&x[0]==='service');begin=true;plus.click();await settle();assert.equal(minus.attrs['aria-disabled'],'true');const press=new Event(gesture);Object.defineProperties(press,gesture==='pointerdown'?{button:{value:0},isPrimary:{value:true}}:{key:{value:' '},repeat:{value:false}});minus.dispatchEvent(press);begin=false;release();await settle();assert.equal(services().length,0);assert.equal(minus.attrs['aria-disabled'],undefined);minus.click();await settle();assert.equal(services().length,0,'gesture during pending is deny-only and cannot queue after failure');minus.dispatchEvent(press);minus.click();await settle();assert.equal(services().length,1);scope.retireBorrowed();}});

test('owning climate pending physical flight stops permanently on disconnect, no late focus or reenable',async()=>{let release;const gate=new Promise(ok=>release=ok),{f,mount}=await extraScope({onService:()=>gate}),id='climate.fixture',card=mount(id),controls=card.children[0],plus=controls.children[2],target=controls.children[1];f.document.activeElement=plus;plus.click();await settle();assert.equal(plus.attrs['aria-disabled'],'true');f.root.hass.states[id]={...f.root.hass.states[id],attributes:{...f.root.hass.states[id].attributes,temperature:25}};f.tick();assert.equal(controls.children[2],plus);assert.equal(target.textContent,'Soll 21 °C');f.connection.dispatchEvent(new Event('disconnected'));assert.deepEqual(f.timers(),{starts:1,stops:1,active:0});release();await settle();assert(plus.disabled);assert.equal(target.textContent,'Sollwert nicht mehr bestätigt');assert.equal(f.events.filter(x=>Array.isArray(x)&&x[0]==='service').length,1);});

test('shared local clock stops last detached card, excludes foreign State and old scope never revives',async()=>{const {f,scope,mount}=await extraScope(),a=mount(entity),b=mount('climate.fixture'),initial=a.children[0].children[0];f.tick();f.root.hass.states['light.foreign']={entity_id:'light.foreign',state:'off'};f.tick();assert.equal(a.children[0].children[0],initial);assert.deepEqual(f.timers(),{starts:1,stops:0,active:1});a.isConnected=false;f.tick();assert.equal(f.timers().active,1);assert(initial.disabled);b.isConnected=false;f.tick();assert.deepEqual(f.timers(),{starts:1,stops:1,active:0});const fresh=mount(entity);assert(fresh);assert.deepEqual(f.timers(),{starts:2,stops:1,active:1});const before=f.events.length;f.watches[0].callback({});assert.deepEqual(f.timers(),{starts:2,stops:2,active:0});assert(fresh.children[0].children[0].disabled);fresh.children[0].children[0].click();f.tick();await settle();assert.equal(f.events.length,before);assert.equal(scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),null);});

test('shared local direct controls probe registered peer group claims even without selected State identity change; no HA IO',async()=>{const {f,mount}=await extraScope(),id='media_player.fixture';f.root.hass.entities[id].platform='sonos';f.root.hass.states[id].attributes.group_members=[id];const card=mount(id);assert(card);const c=card.children[0],pause=()=>c.children.find(x=>x.textContent==='Pause'),source=()=>c.children.find(x=>x.children[0]?.tag==='select'),volume=()=>c.children.find(x=>x.children[0]?.tag==='input');f.tick();assert(pause()&&source()&&volume());const sample=f.root.hass.states[id],old=pause(),before=f.events.length;f.root.hass.states['media_player.peer']={entity_id:'media_player.peer',state:'playing',attributes:{group_members:[id,'media_player.peer']}};f.tick();assert.equal(f.root.hass.states[id],sample);assert.equal(pause(),undefined);assert.equal(source(),undefined);assert(volume());old.click();await settle();assert.equal(f.events.length,before);f.root.hass.states['media_player.peer']={entity_id:'media_player.peer',state:'playing',attributes:{}};f.tick();assert(pause()&&source());assert.equal(f.events.length,before);assert.equal(f.timers().starts,1);});


test('opaque owning report receipt exact current ticket, no raw registry and no extra wire',async()=>{
 const sensor='sensor.fixture_water',climate='climate.fixture',rid='2'.repeat(32),owner='3'.repeat(32),tag='zone';
 const selected={zone:'Fixture',presence:'on',visual_id:'registry:'+owner,members:[{entity,name:'Lamp'}],sensors:{items:[{entity:sensor,state:'10',name:'Water',unit:'L'}],truncated:false},label_membership:{truncated:false,items:[{entity:sensor,relation:'assignment',label_ids:[tag]},{entity:climate,relation:'assignment',label_ids:[tag]}]},thermostats:[{entity:climate,name:'Heater',revision:'a'.repeat(64)}],sensor_report_times:{schema:'pilotsuite/zone-sensor-report-times/1',anchor,owner_registry_id:owner,truncated:false,coverage:'complete_authorized_roster',items:[{entity:sensor,registry_id:rid}]},window_climate_observation:{schema:'pilotsuite/window-climate-observation/1',anchor,climate:[{entity:climate,action:'heating'}]}};
 const f=fixture({watch:true,selected});Object.assign(f.root.hass.entities,{[anchor]:{entity_id:anchor,id:owner,labels:['habitus_zone',tag]},[sensor]:{entity_id:sensor,id:rid,labels:[tag]},[climate]:{entity_id:climate,labels:[tag]}});f.root.hass.states[sensor]={entity_id:sensor,state:'10',attributes:{device_class:'water',unit_of_measurement:'L',state_class:'total_increasing'}};
 const facade=await f.run();await facade.callWS({type:ns+'workspace'});const data=await facade.callWS({type:ns+'workspace',anchor});assert.equal(data,selected);const before=f.events.length;let receipt=null,retired=0,mounted=0;
 const base={anchor,seq:1,data,isCurrent:()=>true,onReady:r=>receipt=r,onRetire:()=>retired++};
 assert.equal(facade.registerBorrowedBinarySnapshot({...base,data:{...data}}),false);assert.equal(receipt,null);
 assert.equal(facade.registerBorrowedBinarySnapshot(base),true);assert(receipt);assert.equal(receipt.kind,'app');assert.equal(receipt.borrowed,true);assert.equal(receipt.active(),true);assert.equal(receipt.current(sensor),true);assert.equal(receipt.current('sensor.foreign'),false);
 assert.equal(receipt.registryRow(sensor,rid,tag),true);assert.equal(receipt.registryRow(sensor,'4'.repeat(32),tag),false);assert.equal(receipt.registryRow(sensor,rid,'other'),false);assert.equal(receipt.registryRow(anchor,owner,tag,true),true);
 assert.equal(receipt.registryRow(sensor,rid,tag,true),false);const token=receipt.climateWitness(climate,tag);assert(token);assert.deepEqual(Object.keys(token),[]);assert.equal(receipt.climateWitness(climate,tag),token);assert.equal(receipt.climateWitness('climate.foreign',tag),null);
 assert(!('entities' in receipt)&&!('registry' in receipt));assert.equal(receipt.take(()=>mounted++),true);assert.equal(receipt.take(()=>mounted++),false);assert.equal(facade.registerBorrowedBinarySnapshot(base),false);
 f.root.hass.entities[sensor].labels=[];assert.equal(receipt.current(sensor),false);f.root.hass.entities[sensor].labels=[tag];f.watches[0].callback({});assert.equal(receipt.active(),false);assert.equal(receipt.current(sensor),false);assert.equal(receipt.climateWitness(climate,tag),null);assert.equal(retired,1);assert.equal(mounted,1);assert.equal(f.events.length,before);assert.equal(f.watches.length,4);f.assertPassive();
});

test('recursive callback spend cannot be overwritten by outer registration',async()=>{
 const f=fixture({watch:true}),facade=await f.run();await facade.callWS({type:ns+'workspace'});await facade.callWS({type:ns+'workspace',anchor});
 let inner=0,outer=0,retired=0;const args={anchor,seq:1,isCurrent:()=>true,onReady:()=>inner++,onRetire:()=>retired++};
 assert.equal(facade.registerBorrowedBinarySnapshot({...args,isCurrent(){assert.equal(facade.registerBorrowedBinarySnapshot(args),true);return true;},onReady:()=>outer++}),false);
 assert.equal(inner,1);assert.equal(outer,0);assert.equal(retired,0);f.watches[0].callback({});assert.equal(retired,1);
});


test('owning exact automatic history pre/read/post shared display scope, no broad transport',async()=>{
 const meter='sensor.fixture_water',foreign='sensor.foreign',selected={zone:'Fixture',presence:'on',members:[{entity,name:'Lamp'}],sensors:{truncated:false,items:[{entity:meter,name:'Water',unit:'L',state:'10'}]}};
 const display={display_history_sources:{schema:'pilotsuite/display-history-sources/1',anchor,items:[{entity:meter,unit:'L'}]},history_sources:[]};
 const requests=[];let post=display,scopeReads=0;const f=fixture({watch:true,selected,historyReply:async req=>{requests.push(plain(req));if(req.type===ns+'workspace'&&req.include_history_sources===true)return ++scopeReads%2===1?display:post;if(req.type==='history/history_during_period')return {[meter]:[{lu:Date.parse(req.start_time)/1000+1,s:'10',lc:0,a:{unit_of_measurement:'L',secret:'never'}}]};throw Error('unexpected history');}});
 f.root.hass.entities[meter]={entity_id:meter,labels:['zone']};f.root.hass.states[meter]={entity_id:meter,state:'10',attributes:{unit_of_measurement:'L'}};
 const facade=await f.run();await facade.callWS({type:ns+'workspace'});await facade.callWS({type:ns+'workspace',anchor});const base={anchor,seq:1,rows:[{entity:meter,unit:'L'}],isCurrent:()=>true};
 const result=await facade.readBorrowedHistory(base);assert(result);assert.deepEqual(plain(result.admitted),[meter]);assert.deepEqual(plain(result.response),{[meter]:[{lu:result.start+1,s:'10',a:{unit_of_measurement:'L'}}]});assert.equal(result.end-result.start,21600);
 assert.deepEqual(requests.map(r=>r.type),[ns+'workspace','history/history_during_period',ns+'workspace']);assert.deepEqual(requests[0],{type:ns+'workspace',anchor,include_history_sources:true});assert.deepEqual(requests[2],requests[0]);assert.deepEqual(requests[1].entity_ids,[meter]);for(const k of ['include_start_time_state','significant_changes_only','minimal_response','no_attributes'])assert.equal(requests[1][k],false);assert.equal(f.watches.length,4);
 const before=requests.length;assert.equal(await facade.readBorrowedHistory({...base,rows:[{entity:foreign,unit:'L'}]}),null);assert.equal(await facade.readBorrowedHistory({...base,rows:[{entity:meter,unit:'kWh'}]}),null);assert.equal(await facade.readBorrowedHistory({...base,rows:[{entity:meter,unit:'L',extra:true}]}),null);assert.equal(requests.length,before);
 await assert.rejects(facade.callWS({type:'history/history_during_period',entity_ids:[meter]}));await assert.rejects(facade.callWS({type:ns+'workspace',anchor,include_history_sources:true}));
 f.root.hass.states[meter].state='unknown';delete f.root.hass.states[meter].attributes.unit_of_measurement;assert(await facade.readBorrowedHistory(base));
 f.root.hass.states[meter].attributes.unit_of_measurement='kWh';assert.equal(await facade.readBorrowedHistory(base),null);f.root.hass.states[meter].attributes.unit_of_measurement='L';
 post={...display,display_history_sources:{...display.display_history_sources,items:[]}};assert.equal(await facade.readBorrowedHistory(base),null);f.watches[0].callback({});assert.equal(await facade.readBorrowedHistory(base),null);f.assertPassive();
});

test('held physical Recorder read fences replacement selected ticket until raw settlement',async()=>{
 const meter='sensor.fixture_water',selected={zone:'Fixture',presence:'on',members:[],sensors:{truncated:false,items:[{entity:meter,name:'Water',unit:'L',state:'10'}]}},display={display_history_sources:{schema:'pilotsuite/display-history-sources/1',anchor,items:[{entity:meter,unit:'L'}]}};
 let entered,release,history=0;const first=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok);
 const f=fixture({watch:true,selected,historyReply:async req=>{if(req.type===ns+'workspace')return display;if(++history===1){entered();await gate;}return {[meter]:[]};}});
 f.root.hass.entities[meter]={entity_id:meter,labels:['zone']};f.root.hass.states[meter]={entity_id:meter,state:'10',attributes:{unit_of_measurement:'L'}};
 const facade=await f.run();await facade.callWS({type:ns+'workspace'});await facade.callWS({type:ns+'workspace',anchor});
 const args={anchor,seq:1,rows:[{entity:meter,unit:'L'}],isCurrent:()=>true};const old=facade.readBorrowedHistory(args);await first;
 await facade.callWS({type:ns+'workspace',anchor});const fresh=facade.readBorrowedHistory(args);await turn();assert.equal(history,1);release();assert.equal(await old,null);assert(await fresh);assert.equal(history,2);f.assertPassive();
});

test('held history caller descriptor mutation cannot change admitted source',async()=>{
 const meter='sensor.fixture_water',selected={zone:'Fixture',presence:'on',members:[],sensors:{truncated:false,items:[{entity:meter,name:'Water',unit:'L',state:'10'}]}},display={display_history_sources:{schema:'pilotsuite/display-history-sources/1',anchor,items:[{entity:meter,unit:'L'}]}};
 let entered,release,scopes=0;const first=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok);
 const f=fixture({watch:true,selected,historyReply:async req=>{if(req.type===ns+'workspace'){if(++scopes===1){entered();await gate;}return display;}assert.deepEqual(plain(req.entity_ids),[meter]);return {[meter]:[]};}});
 f.root.hass.entities[meter]={entity_id:meter,labels:['zone']};f.root.hass.states[meter]={entity_id:meter,state:'10',attributes:{unit_of_measurement:'L'}};
 const facade=await f.run();await facade.callWS({type:ns+'workspace'});await facade.callWS({type:ns+'workspace',anchor});
 const row={entity:meter,unit:'L'},pending=facade.readBorrowedHistory({anchor,seq:1,rows:[row],isCurrent:()=>true});await first;row.entity='sensor.foreign';row.unit='kWh';release();assert.deepEqual(plain((await pending).admitted),[meter]);f.assertPassive();
});

test('actual local State delivery helper shares one timer with dirty-only observation and direct probe, sticky scope retirement',()=>{
 const i=src.indexOf(' function createBorrowedStateDelivery('),j=src.indexOf(' function directStockRegistry(',i);assert(i>0&&j>i);
 let tick,starts=0,stops=0,report=0,probe=0,retired=0,defer=false;
 const box={selected:true,row:{state:'on'},setInterval:(fn,delay)=>{assert.equal(delay,1000);tick=fn;starts++;return starts;},clearInterval:()=>{tick=null;stops++;},reportChange:()=>{report++;return !defer;},directProbe:()=>{probe++;},retire:()=>retired++};
 vm.runInNewContext(src.slice(i,j)+`;var delivery=createBorrowedStateDelivery(()=>selected,()=>new Map([['light.fixture',row]]));var observation=delivery.join(()=>selected,reportChange,retire);var direct=delivery.join(()=>selected,directProbe,retire,true);`,box);
 assert.equal(starts,1);tick();assert.equal(report,1);assert.equal(probe,1);tick();assert.equal(report,1);assert.equal(probe,2);
 box.row={state:'off'};defer=true;tick();assert.equal(report,2);assert.equal(probe,3);defer=false;tick();assert.equal(report,3);assert.equal(probe,4);tick();assert.equal(report,3);
 box.selected=false;tick();assert.equal(stops,1);assert.equal(retired,2);assert.equal(tick,null);box.selected=true;assert.equal(vm.runInNewContext('delivery.join(()=>true,reportChange,retire)',box),null);assert.equal(starts,1);assert.equal(retired,2);
});

test('actual opaque selected report receipt and direct card share one current State delivery; stale report/control retire together',async()=>{
 const meter='sensor.fixture_water',rid='2'.repeat(32),owner='3'.repeat(32),tag='zone';let release,hold=false;const gate=new Promise(ok=>release=ok);
 const selected={zone:'Fixture',presence:'on',visual_id:'registry:'+owner,members:[{entity,name:'Lamp'}],sensors:{items:[{entity:meter,state:'10',name:'Water',unit:'L'}],truncated:false},label_membership:{truncated:false,items:[{entity:meter,relation:'assignment',label_ids:[tag]}]},sensor_report_times:{schema:'pilotsuite/zone-sensor-report-times/1',anchor,owner_registry_id:owner,truncated:false,coverage:'complete_authorized_roster',items:[{entity:meter,registry_id:rid}]}};
 const f=fixture({watch:true,selected,onService:()=>hold?gate:undefined});Object.assign(f.root.hass.entities,{[anchor]:{entity_id:anchor,id:owner,labels:['habitus_zone',tag]},[meter]:{entity_id:meter,id:rid,labels:[tag]}});f.root.hass.states[meter]={entity_id:meter,state:'10',attributes:{device_class:'water',unit_of_measurement:'L',state_class:'total_increasing'}};f.root.hass.states[entity].attributes={};
 const facade=await f.run();await facade.callWS({type:ns+'workspace'});const data=await facade.callWS({type:ns+'workspace',anchor});const card=facade.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(card);let receipt,reportLease,stopped=0,disposed=0,mounted=0;const observed=[];
 const args={anchor,seq:1,data,isCurrent:()=>true,onReady:r=>{receipt=r;assert(receipt.active());assert(receipt.take(()=>mounted++));reportLease=receipt.watchState(()=>{assert(receipt.current(meter));observed.push(facade.states[meter].state);},()=>stopped++);assert(reportLease);assert.equal(receipt.watchState(()=>{},()=>{}),null);},onRetire:()=>disposed++};assert.equal(facade.registerBorrowedBinarySnapshot(args),true);assert.deepEqual(f.timers(),{starts:1,stops:0,active:1});const before=f.events.length;
 f.tick();assert.deepEqual(observed,['10']);f.root.hass.states['light.foreign']={entity_id:'light.foreign',state:'off'};f.tick();assert.deepEqual(observed,['10']);
 f.root.hass.states[meter]={...f.root.hass.states[meter],state:'11'};f.tick();assert.deepEqual(observed,['10','11']);assert.equal(f.events.length,before);
 hold=true;const button=card.children[0].children[0];button.click();await settle();assert.equal(button.attrs['aria-disabled'],'true');button.click();await settle();assert.equal(f.events.filter(x=>Array.isArray(x)&&x[0]==='service').length,1);f.root.hass.states[meter]={...f.root.hass.states[meter],state:'12'};f.tick();assert.deepEqual(observed,['10','11','12']);assert.equal(f.events.filter(x=>Array.isArray(x)&&x[0]==='service').length,1);
 f.watches[0].callback({});assert.deepEqual(f.timers(),{starts:1,stops:1,active:0});assert.equal(stopped,1);assert.equal(disposed,1);assert.equal(mounted,1);assert.equal(receipt.active(),false);assert.equal(receipt.watchState(()=>{},()=>{}),null);assert(button.disabled);release();await settle();assert(button.disabled);assert.equal(f.events.filter(x=>Array.isArray(x)&&x[0]==='service').length,1);f.tick();assert.deepEqual(observed,['10','11','12']);assert.equal(f.stops.length,4);f.assertPassive();
});


test('owning Zone Brain jump is exact current selected ticket only, no IO, stale registry and callback reentry deny',async()=>{
 const f=fixture({watch:true}),scope=await f.run(),args={anchor,seq:1,isCurrent:()=>true};
 await scope.callWS({type:ns+'workspace'});assert.equal(scope.canOpenBorrowedBrainZone(args),false);
 await scope.callWS({type:ns+'workspace',anchor});const before=f.events.length;
 assert.equal(scope.canOpenBorrowedBrainZone(args),true);assert.equal(scope.canOpenBorrowedBrainZone({...args,anchor:'binary_sensor.foreign'}),false);assert.equal(scope.canOpenBorrowedBrainZone({...args,seq:99}),false);
 for(const fn of [()=>false,()=>1,()=>{throw Error('fixture')}])assert.equal(scope.canOpenBorrowedBrainZone({...args,isCurrent:fn}),false);
 assert.equal(f.events.length,before);
 assert.equal(scope.canOpenBorrowedBrainZone({...args,isCurrent(){f.watches[0].callback({});return true;}}),false);
 assert.equal(scope.canOpenBorrowedBrainZone(args),false);await settle();assert.equal(f.stops.length,4);f.assertPassive();
});

const styxQuestion='Wie ist die Temperatur in Fixture?';const styxToken='d'.repeat(64);
function enterStyx(f){f.sandbox.view='native-styx';f.sandbox.nativePanel.nativeView='styx';f.sandbox.nativePanel.isConnected=true;f.sandbox.nativePanel.seq++;}
test('current owning Styx local typed question uses one fresh same actor and existing deterministic native dialog only',async()=>{const f=fixture({watch:true,stockMutates:true}),scope=await f.run();await scope.callWS({type:ns+'workspace'});enterStyx(f);const before=f.events.length;const req={type:ns+'dialog',question:styxQuestion};const reply=await scope.callWS(req);assert.equal(reply.code,'measurement');assert(reply.answer.includes('21,5 °C'));assert.deepEqual(plain(reply.choices),[]);assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'dialog']);assert(!Object.hasOwn(req,'id'));assert.equal(f.watches.length,0);assert.equal(f.timers().starts,0);for(const request of [{...req,anchor},{...req,provider:'external'},{...req,question:''},{...req,selection:styxToken},{type:'call_service'},{type:ns+'workspace'}])await assert.rejects(scope.callWS(request));assert.equal(f.events.length,before+3);f.assertPassive();});
test('owning Styx accepts exact previously offered opaque choice for same question once, no arbitrary replay/foreign route',async()=>{let calls=0;const f=fixture({watch:true,styxReply:req=>++calls===1?{code:'ambiguous',answer:'Welche Zone meinst du? Kein Geräteauftrag.',choices:[{name:'Fixture',selection:styxToken}]}:{code:'presence',answer:'Fixture: Das Präsenzsignal ist aktiv. Kein Geräteauftrag.',choices:[]}}),scope=await f.run();enterStyx(f);const q={type:ns+'dialog',question:'Ist die Präsenz in Fixture aktiv?'};const first=await scope.callWS(q);assert.equal(first.choices[0].selection,styxToken);await assert.rejects(scope.callWS({...q,question:q.question+' anders',selection:styxToken}));assert.equal(calls,1);const chosen=await scope.callWS({...q,selection:styxToken});assert.equal(chosen.code,'presence');await assert.rejects(scope.callWS({...q,selection:styxToken}));f.sandbox.view='native-zones';await assert.rejects(scope.callWS(q));assert.equal(calls,2);f.assertPassive();});
test('late owning Styx reply after route exit never revives or admits old choice; same socket flight held',async()=>{let entered,release;const pending=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok),f=fixture({watch:true,onSend:async(_,r)=>{if(r.type===ns+'dialog'){entered();await gate;}}}),scope=await f.run();enterStyx(f);const old=scope.callWS({type:ns+'dialog',question:styxQuestion}),denied=assert.rejects(old);assert.equal(await Promise.race([pending.then(()=>true),old.then(()=>false,()=>false)]),true);await assert.rejects(scope.callWS({type:ns+'dialog',question:styxQuestion}));scope.withdrawBorrowedReadScope();f.sandbox.view='native-zones';enterStyx(f);await assert.rejects(scope.callWS({type:ns+'dialog',question:styxQuestion}));release();await denied;assert.equal(f.events.filter(x=>x===ns+'dialog').length,1);f.assertPassive();});
test('owning local Styx rejects malformed result fields/accessors and never exposes provider output',async()=>{let getterCalls=0;const malformed={code:'measurement',answer:'No local receipt',choices:[]};Object.defineProperty(malformed,'choices',{enumerable:true,get(){getterCalls++;return [];}});const f=fixture({watch:true,styxReply:()=>malformed}),scope=await f.run();enterStyx(f);await assert.rejects(scope.callWS({type:ns+'dialog',question:styxQuestion}));assert.equal(getterCalls,0);assert.equal(f.events.filter(x=>x===ns+'dialog').length,1);f.assertPassive();});


test('borrowed compressed Recorder projection keeps exact numeric zero, gaps and binary type only',()=>{
 const context={};vm.runInNewContext(src.slice(src.indexOf(' function projectBorrowedRecorderRows('),src.indexOf(' function borrowedReportReceipt(',src.indexOf(' function projectBorrowedRecorderRows(')))+';this.project=projectBorrowedRecorderRows;',context);
 const renderer=fs.readFileSync(path.join(__dirname,'../custom_components/pilotsuite_single_action/native_brain.js'),'utf8'),start=renderer.indexOf('function nativeNumericHistoryValue('),end=renderer.indexOf('/* Use the exact same measurement notation',start),bst=renderer.indexOf('export function summarizeNativeBinaryHistory('),bend=renderer.indexOf('function drawBinaryTimeline(',bst);
 vm.runInNewContext(renderer.slice(start,end).replace('export function','function')+renderer.slice(bst,bend).replace('export function','function')+';this.numeric=summarizeNativeHistory;this.binary=summarizeNativeBinaryHistory;',context);
 const raw=[{lu:0,s:'0',a:{unit_of_measurement:'L',secret:'never',device_class:'water'},lc:0,context:'private'},{lu:1,s:'unknown',a:{unit_of_measurement:'L'}},{lu:2,s:'-0.1',a:{unit_of_measurement:'L',restored:false}},{lu:3,s:'100',a:{unit_of_measurement:'m³'}},{lu:4,s:'5',a:{unit_of_measurement:'L',assumed_state:0}},{lu:5,s:'6',a:{unit_of_measurement:'L'}},{lu:6,s:'secret-not-number',a:{unit_of_measurement:'L'}},{lu:7,s:'9',a:Object.create({unit_of_measurement:'L'})},{lu:8,s:'2',a:{unit_of_measurement:'L',device_class:0}},{lu:99,s:'9',a:{unit_of_measurement:'L'}}];let gets=0;raw.push({lu:9,s:'1',a:Object.defineProperty({},'unit_of_measurement',{get(){gets++;return 'L';}})});
 const out=plain(context.project(raw,'L',0,10));assert.equal(gets,0);assert.equal(out.length,10);assert.deepEqual(out[0],{lu:0,s:'0',a:{unit_of_measurement:'L',device_class:'water'}});assert.deepEqual(out[2],{lu:2,s:'-0.1',a:{unit_of_measurement:'L',restored:false}});assert.deepEqual(out[5],{lu:5,s:'6',a:{unit_of_measurement:'L'}});for(const i of [1,3,4,6,7,8,9])assert.equal(out[i].s,'unknown');assert(!JSON.stringify(out).includes('secret'));assert(!JSON.stringify(out).includes('context'));
 const summary=plain(context.numeric(out,'L',0,10));assert.deepEqual(summary.samples,[{t:0,value:0,run:0},{t:2,value:-0.1,run:1},{t:5,value:6,run:2}]);assert.equal(summary.hasRejectedReports,true);assert.equal(summary.count,3);
 const binary=plain(context.project([{lu:1,s:'on',a:{device_class:'motion',secret:'never'}},{lu:2,s:'off',a:{device_class:'occupancy'}},{lu:3,s:'off',a:{device_class:'motion',unit_of_measurement:undefined}},{lu:4,s:'off',a:{device_class:'motion',assumed_state:false}}],null,0,10));assert.deepEqual(plain(context.binary(binary,'motion',0,10)),[{t:1,state:'on'},{t:2,state:'unknown'},{t:3,state:'unknown'},{t:4,state:'off'}]);assert(!JSON.stringify(binary).includes('secret'));
});

test('borrowed raw Recorder response accepts only own enumerable requested arrays and original series cap',async()=>{
 const meter='sensor.fixture_water',selected={zone:'Fixture',presence:'on',members:[],sensors:{truncated:false,items:[{entity:meter,name:'Water',unit:'L',state:'10'}]}},display={display_history_sources:{schema:'pilotsuite/display-history-sources/1',anchor,items:[{entity:meter,unit:'L'}]}};
 let mode='getter',gets=0;const f=fixture({watch:true,selected,historyReply:async req=>{
  if(req.type===ns+'workspace')return display;
  const lu=Date.parse(req.start_time)/1000+1;
  if(mode==='getter')return Object.defineProperty({},meter,{enumerable:true,get(){gets++;return [];}});
  if(mode==='symbol')return {[meter]:[],[Symbol('foreign')]:[]};
  if(mode==='hidden')return Object.defineProperty({},meter,{enumerable:false,value:[]});
  if(mode==='oversize')return {[meter]:Array.from({length:10001},()=>({lu:-1,s:'10'}))};
  return {[meter]:[{lu,s:' 10 ',a:{unit_of_measurement:'L'}}]};
 }});
 f.root.hass.entities[meter]={entity_id:meter,labels:['zone']};f.root.hass.states[meter]={entity_id:meter,state:'10',attributes:{unit_of_measurement:'L'}};
 const facade=await f.run();await facade.callWS({type:ns+'workspace'});await facade.callWS({type:ns+'workspace',anchor});
 const args={anchor,seq:1,rows:[{entity:meter,unit:'L'}],isCurrent:()=>true};
 for(mode of ['getter','symbol','hidden','oversize'])assert.equal(await facade.readBorrowedHistory(args),null,mode);
 assert.equal(gets,0);mode='valid';const valid=await facade.readBorrowedHistory(args);assert(valid);assert.equal(valid.response[meter][0].s,' 10 ');f.assertPassive();
});

function activeFixture(){
 const timer='timer.fixture',rule='automation.fixture',ctx='exact-fixture-context',now=new Date().toISOString(),due=new Date(Math.ceil((Date.now()+60000)/1000)*1000).toISOString().replace('.000Z','+00:00');
 const identity={anchor,entity:timer,registry_id:'c'.repeat(32),owner_registry_id:'d'.repeat(32),area_id:'fixture',label_id:'fixture'};
 const scope={passive_original_timers:{schema:'pilotsuite/passive-original-timers/1',anchor,items:[{entity:timer,name:'Timer',state:'active'}],truncated:false},passive_timer_identities:{schema:'pilotsuite/passive-timer-identities/1',anchor,items:[identity],truncated:false}};
 const topology={rules:[{entity:rule,name:'Rule',sources:[{kind:'state',entity:anchor}],targets:[entity],timer_targets:[timer],steps:[{path:'action/1',targets:[entity]}]}]};
 const path={input:anchor,rule,timer,light:entity,finishes_at:due,timer_updated:now,light_updated:now,timer_context:ctx,light_context:ctx,timer_identity:identity,step_number:2,output_step:'action/1'};
 const states={ [timer]:{entity_id:timer,state:'active',last_updated:now,context:{id:ctx},attributes:{finishes_at:due}},[rule]:{entity_id:rule,state:'on',last_changed:new Date(Date.parse(now)-60000).toISOString(),last_updated:now,context:{id:'rule-context'},attributes:{}},[entity]:{entity_id:entity,state:'on',last_updated:now,context:{id:ctx},attributes:{secret:'not copied'}}};
 return {timer,rule,scope,topology,states,response:{runs:[],active_paths:[path]}};
}
async function activityScope(flags={}){
 const spec=activeFixture(),f=fixture({watch:true,activity:spec,...flags}),scope=await f.run();await scope.callWS({type:ns+'workspace'});enterBrain(f);await scope.callWS({type:ns+'workspace'});
 const args={anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true};const ticket=scope.beginBorrowedReadScope({route:'brain',...args});await ticket.ready;
 return {spec,f,scope,args,ticket,pair:()=>Promise.all([scope.callWS(brainWorkspace),scope.callWS(topologyRequest)])};
}
async function miniActivityScope(flags={}){
 const spec=activeFixture();Object.assign(spec.scope,{devices:[],players:[],cameras:[],standalone:[]});flags.configure?.(spec);
 const f=fixture({watch:true,activity:spec,...flags}),scope=await f.run();await scope.callWS({type:ns+'workspace'});
 const data=await scope.callWS({type:ns+'workspace',anchor}),args={anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true};
 assert(scope.registerBorrowedBinarySnapshot({...args,onReady(){},onRetire(){}}));
 const handle=scope.beginBorrowedMini({...args,data,onRetire(){}});assert(handle);assert(await handle.ready);
 return {spec,f,scope,args,handle};
}
test('owning Mini activity uses only its completed private structural pair and original selected clock',async()=>{
 const x=await miniActivityScope(),{spec,f,scope,args,handle}=x;let live=true,retired=0;
 const structural=handle.snapshot();assert.equal(structural.scope.device_scope.passive_timer_identities.items[0].entity,spec.timer);
 assert.equal(await scope.readBorrowedBrainActivity(args),null,'general facade cannot grant Mini activity');
 assert.equal(scope.states[spec.timer],undefined);assert.equal(scope.states[spec.rule],undefined);
 const ordinary=handle.watchState(()=>true);assert(ordinary);const before=f.events.length;
 const mounted={isCurrent:()=>live,onChange(){},onRetire(){retired++;}};
 const watch=handle.watchActivity(mounted);assert(watch);assert.equal(handle.watchActivity(mounted),null);
 assert.deepEqual(f.timers(),{starts:1,stops:0,active:1});const proof=await handle.readActivity({...mounted,reason:'initial'});
 assert.equal(proof.paths.length,1);assert.deepEqual(plain(proof.paths[0]),spec.response.active_paths[0]);assert.equal(f.watches.length,4);
 assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'brain_runs:'+anchor]);
 assert.equal(scope.states[spec.timer],undefined);assert.equal(scope.states[spec.rule],undefined);assert.equal(await scope.verifyZoneDetails({anchor,entity:spec.timer,isCurrent:()=>true}),false);
 live=false;watch.stop();assert.equal(retired,1);assert.equal(handle.getActivity(mounted),null);assert.equal(f.timers().active,1);
 f.watches[0].callback({});assert.equal(handle.current(),false);assert.equal(f.timers().active,0);await settle();assert.equal(f.stops.length,4);f.assertPassive();
});
test('owning Mini no eligible configured timer or foreign target stays structural without trace reads',async()=>{
 for(const bad of ['no-timer','no-target','no-source','foreign-target','duplicate-rule','duplicate-source','duplicate-target','duplicate-timer']){
  const x=await miniActivityScope({configure(spec){const rule=spec.topology.rules[0];if(bad==='no-timer')rule.timer_targets=[];if(bad==='no-target')rule.targets=[];if(bad==='no-source')rule.sources=[];if(bad==='foreign-target')rule.targets=['light.foreign'];if(bad==='duplicate-rule')spec.topology.rules.push({...rule});if(bad==='duplicate-source')rule.sources.push({...rule.sources[0]});if(bad==='duplicate-target')rule.targets.push(rule.targets[0]);if(bad==='duplicate-timer')rule.timer_targets.push(rule.timer_targets[0]);}});
  const before=x.f.events.length;assert.equal(x.handle.activityAvailable(),false);assert.equal(x.handle.watchActivity({isCurrent:()=>true,onChange(){},onRetire(){}}),null);
  assert.equal(await x.handle.readActivity({isCurrent:()=>true,reason:'manual'}),null);assert.equal(x.f.events.length,before);assert.equal(x.f.watches.length,4);x.scope.retireBorrowed();
 }
});
test('owning Mini reopening retires old proof, keeps exact clock and one physical lane',async()=>{
 const x=await miniActivityScope();let now=1000;x.f.sandbox.performance={now:()=>now};assert(x.handle.watchState(()=>true));
 const reasons=[],old={isCurrent:()=>true,onChange(){},onRetire(){}},first=x.handle.watchActivity(old);assert(first);
 assert(await x.handle.readActivity({...old,reason:'initial'}));first.stop();assert.equal(x.handle.getActivity(old),null);
 const fresh={isCurrent:()=>true,onChange:r=>reasons.push(r),onRetire(){}},next=x.handle.watchActivity(fresh);assert(next);
 assert.equal(await x.handle.readActivity({...fresh,reason:'initial'}),null,'existing cooldown remains across local close');now+=1501;x.f.tick();assert.equal(reasons.at(-1),'initial');
 assert.equal(await x.handle.readActivity({...old,reason:'manual'}),null,'retired render cannot reuse new activity reader');
 assert(await x.handle.readActivity({...fresh,reason:'initial'}));assert.equal(x.f.events.filter(e=>e===ns+'brain_runs:'+anchor).length,2);
 assert.deepEqual(x.f.timers(),{starts:1,stops:0,active:1});assert.equal(x.f.watches.length,4);x.scope.retireBorrowed();assert.equal(x.f.timers().active,0);
});
test('owning Mini late held activity cannot resurrect after local close or registry revoke',async()=>{
 let entered,release;const ready=new Promise(ok=>entered=ok),held=new Promise(ok=>release=ok);
 const x=await miniActivityScope({onSend:async(_,r)=>{if(r.type===ns+'brain_runs'){entered();await held;}}});
 let live=true;const mount={isCurrent:()=>live,onChange(){},onRetire(){}},watch=x.handle.watchActivity(mount);assert(watch);
 const read=x.handle.readActivity({...mount,reason:'initial'});await ready;assert.equal(await x.handle.readActivity({...mount,reason:'manual'}),null);
 live=false;watch.stop();x.f.watches[0].callback({});release();assert.equal(await read,null);assert.equal(x.handle.getActivity(mount),null);
 assert.equal(x.f.events.filter(e=>e===ns+'brain_runs:'+anchor).length,1);await settle();assert.equal(x.f.stops.length,4);x.f.assertPassive();
});
test('Full selected Brain stopped watch remains one-shot under its still-current ticket',async()=>{
 const x=await activityScope();await x.pair();const args={...x.args,onChange(){},onRetire(){}};
 const first=x.scope.watchBorrowedBrainActivity(args);assert(first);assert(await x.scope.readBorrowedBrainActivity({...x.args,reason:'initial'}));first.stop();
 assert.equal(x.scope.watchBorrowedBrainActivity(args),null);assert(x.ticket.current());assert.deepEqual(x.f.timers(),{starts:1,stops:1,active:0});x.scope.retireBorrowed();
});
test('owning active trace needs completed exact pair; one automatic read with selected registry lease, minimal temporary witnesses not general State grants',async()=>{
 const x=await activityScope(),{spec,f,scope,args}=x;
 assert.equal(await scope.readBorrowedBrainActivity(args),null);await assert.rejects(scope.callWS({type:ns+'brain_runs',anchor}));await x.pair();const before=f.events.length;
 const r=await scope.readBorrowedBrainActivity(args);assert(r);assert.equal(r.paths.length,1);assert.deepEqual(plain(r.paths[0]),spec.response.active_paths[0]);
 assert.deepEqual(Object.keys(r.states).sort(),[spec.timer,spec.rule,entity].sort());assert.equal(r.states[spec.rule].last_changed,spec.states[spec.rule].last_changed);assert.deepEqual(plain(r.states[entity].attributes),{});assert.equal(scope.states[spec.timer],undefined);assert.equal(scope.states[spec.rule],undefined);assert.equal(scope.canBorrowedBrainOriginal({anchor,entity:spec.timer}),false);
 assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'brain_runs:'+anchor]);assert.equal(f.watches.length,4);assert(scope.getBorrowedBrainActivity(args));
 f.root.hass.states[spec.rule]={...f.root.hass.states[spec.rule],state:'off'};assert.equal(scope.getBorrowedBrainActivity(args),null);f.root.hass.states[spec.rule]=spec.states[spec.rule];assert.equal(scope.getBorrowedBrainActivity(args),null);
 scope.retireBorrowed();f.assertPassive();
});
test('owning held active trace cannot enter a newer rule enable interval; its private timestamp never becomes general State',async()=>{
 let entered,release;const ready=new Promise(ok=>entered=ok),held=new Promise(ok=>release=ok);
 const x=await activityScope({onSend:async(_,r)=>{if(r.type===ns+'brain_runs'){entered();await held;}}});await x.pair();
 const read=x.scope.readBorrowedBrainActivity(x.args);await ready;
 const old=x.f.root.hass.states[x.spec.rule],changed=new Date(Date.parse(x.spec.response.active_paths[0].timer_updated)+1).toISOString();
 x.f.root.hass.states[x.spec.rule]={...old,last_changed:changed,last_updated:changed};release();
 assert.equal(await read,null);assert.equal(x.scope.getBorrowedBrainActivity(x.args),null);assert.equal(x.scope.states[x.spec.rule],undefined);
 x.scope.retireBorrowed();x.f.assertPassive();
});
test('owning active trace wrong context/foreign graph target/incomplete identity never grants a pulse',async()=>{
 for(const bad of ['context','foreign','identity','path','getter']){
  const x=await activityScope();await x.pair();
  if(bad==='context')x.spec.response.active_paths[0].light_context='other';
  if(bad==='foreign')x.spec.response.active_paths[0].light='light.foreign';
  if(bad==='identity')x.spec.response.active_paths[0].timer_identity={...x.spec.response.active_paths[0].timer_identity,registry_id:'e'.repeat(32)};
  if(bad==='path')x.spec.response.active_paths[0].output_step='action/0';
  if(bad==='getter')Object.defineProperty(x.spec.response.active_paths[0],'light',{get(){assert.fail('getter invoked');},enumerable:true});
  assert.equal(await x.scope.readBorrowedBrainActivity(x.args),null);assert.equal(x.scope.getBorrowedBrainActivity(x.args),null);x.scope.retireBorrowed();
 }
});
test('held owning active trace only one physical read, registry retirement drops late response',async()=>{
 let entered,release;const ready=new Promise(ok=>entered=ok),held=new Promise(ok=>release=ok);
 const x=await activityScope({onSend:async(_,r)=>{if(r.type===ns+'brain_runs'){entered();await held;}}});await x.pair();
 const first=x.scope.readBorrowedBrainActivity(x.args);await ready;assert.equal(await x.scope.readBorrowedBrainActivity(x.args),null);x.f.watches[0].callback({});release();assert.equal(await first,null);assert.equal(x.scope.getBorrowedBrainActivity(x.args),null);assert.equal(x.f.events.filter(e=>e===ns+'brain_runs:'+anchor).length,1);await settle();assert.equal(x.f.stops.length,4);
});
test('timed out activity remains one physical fence across selected replacements until actual settlement',async()=>{
 let entered,release;const ready=new Promise(ok=>entered=ok),held=new Promise(ok=>release=ok);
 const x=await activityScope({onSend:async(_,r)=>{if(r.type===ns+'brain_runs'){entered();await held;}}});await x.pair();
 const real=x.f.sandbox.setTimeout;x.f.sandbox.setTimeout=(fn,ms,...args)=>real(fn,ms===12000?1:ms,...args);
 const first=x.scope.readBorrowedBrainActivity(x.args);await ready;assert.equal(await first,null);
 x.ticket.stop();await settle();const next=x.scope.beginBorrowedReadScope({route:'brain',...x.args});assert(next);assert.equal(await next.ready,true);await x.pair();
 assert.equal(await x.scope.readBorrowedBrainActivity(x.args),null);assert.equal(x.f.events.filter(e=>e===ns+'brain_runs:'+anchor).length,1);release();await settle();assert.equal(x.scope.getBorrowedBrainActivity(x.args),null);
 assert(await x.scope.readBorrowedBrainActivity(x.args));assert.equal(x.f.events.filter(e=>e===ns+'brain_runs:'+anchor).length,2);x.scope.retireBorrowed();x.f.assertPassive();
});
test('shared selected Brain clock probes exact activity witness changes and monotonic deadline without HA IO',async()=>{
 const x=await activityScope();await x.pair();let now=1000;x.f.sandbox.performance={now:()=>now};
 assert(await x.scope.readBorrowedBrainActivity(x.args));let updates=0,retired=0;
 const watch=x.scope.watchBorrowedBrainActivity({...x.args,onChange(){updates++;x.scope.getBorrowedBrainActivity(x.args);},onRetire(){retired++;}});
 assert(watch);assert.equal(x.scope.watchBorrowedBrainActivity({...x.args,onChange(){},onRetire(){}}),null);
 assert.deepEqual(x.f.timers(),{starts:1,stops:0,active:1});const before=x.f.events.length;
 x.f.tick();assert.equal(updates,1);assert(x.scope.getBorrowedBrainActivity(x.args));
 // Even in-place parent State mutation with identical object references must retire proof.
 x.f.root.hass.states[x.spec.rule].state='off';x.f.tick();assert.equal(updates,2);assert.equal(x.scope.getBorrowedBrainActivity(x.args),null);
 x.f.root.hass.states[x.spec.rule].state='on';now+=2000;assert(await x.scope.readBorrowedBrainActivity(x.args));const after=x.f.events.length;assert.equal(after,before+3);
 now+=15001;x.f.tick();assert.equal(x.scope.getBorrowedBrainActivity(x.args),null);assert.equal(x.f.events.length,after);
 x.f.watches[0].callback({});assert.deepEqual(x.f.timers(),{starts:1,stops:1,active:0});assert.equal(retired,1);x.f.tick();assert.equal(retired,1);assert.equal(x.f.events.length,after);
});
test('owning exact activity state requires own shape and stock timestamp precision',async()=>{
 for(const bad of ['inherited','short-fraction','nonfinite','foreign-attrs']){
  const x=await activityScope();await x.pair();const state=x.f.root.hass.states[x.spec.timer],row=x.spec.response.active_paths[0];
  if(bad==='inherited'){delete state.state;Object.setPrototypeOf(state,{state:'active'});}
  if(bad==='short-fraction'){state.last_updated='2026-12-25T18:00:00.1Z';row.timer_updated='2026-12-25T18:00:00.100Z';}
  if(bad==='nonfinite'){state.last_updated='2026-99-99T18:00:00.100Z';row.timer_updated=state.last_updated;}
  if(bad==='foreign-attrs'){const attrs=state.attributes;delete state.attributes;Object.setPrototypeOf(state,{attributes:attrs});}
  assert.equal(await x.scope.readBorrowedBrainActivity(x.args),null,bad);x.scope.retireBorrowed();
 }
});
test('actual backend ISO whole-second update matches exact zero milliseconds only',async()=>{
 for(const fraction of ['000','001']){
  const x=await activityScope();await x.pair();const state=x.f.root.hass.states[x.spec.timer],row=x.spec.response.active_paths[0];
  // This deliberately retrospective fixed timer report must belong to an
  // already enabled rule, not activeFixture's wall-clock-relative interval.
  x.f.root.hass.states[x.spec.rule].last_changed='2026-12-25T17:59:59.999Z';
  state.last_updated='2026-12-25T18:00:00.'+fraction+'Z';row.timer_updated='2026-12-25T18:00:00+00:00';
  const proof=await x.scope.readBorrowedBrainActivity(x.args);assert.equal(Boolean(proof),fraction==='000');x.scope.retireBorrowed();
 }
 // An exactly matching zero-ms timer report still cannot qualify a rule
 // interval starting at the same or a later stock millisecond.
 for(const changed of ['2026-12-25T18:00:00.000Z','2026-12-25T18:00:00.001Z']){
  const x=await activityScope();await x.pair();const state=x.f.root.hass.states[x.spec.timer],row=x.spec.response.active_paths[0];
  x.f.root.hass.states[x.spec.rule].last_changed=changed;
  state.last_updated='2026-12-25T18:00:00.000Z';row.timer_updated='2026-12-25T18:00:00+00:00';
  assert.equal(await x.scope.readBorrowedBrainActivity(x.args),null,changed);x.scope.retireBorrowed();
 }
});
test('one shared activity clock renews only current positive proof, failure sticks until a new explicit timer marker',async()=>{
 const x=await activityScope();await x.pair();let now=1000;x.f.sandbox.performance={now:()=>now};const reasons=[];
 assert(x.scope.watchBorrowedBrainActivity({...x.args,onChange:reason=>reasons.push(reason),onRetire(){}}));
 assert(await x.scope.readBorrowedBrainActivity({...x.args,reason:'initial'}));fTick();
 function fTick(){x.f.tick();}
 assert.equal(reasons.at(-1),null);const before=x.f.events.length;
 now+=11999;fTick();assert.equal(reasons.at(-1),null);now++;fTick();assert.equal(reasons.at(-1),'renew');
 x.spec.response.active_paths[0].light_context='invalid';assert.equal(await x.scope.readBorrowedBrainActivity({...x.args,reason:'renew'}),null);
 assert(x.scope.getBorrowedBrainActivity(x.args),'previous current proof remains until original expiry');
 fTick();assert.equal(reasons.at(-1),null);now+=3001;fTick();assert.equal(x.scope.getBorrowedBrainActivity(x.args),null);assert.equal(reasons.at(-1),null);
 assert.equal(x.f.events.length,before+3);assert.equal(x.f.timers().starts,1);
 // The existing selected timer starts with a new context/due. Marker only
 // wakes the exact trace reader; no pulse without fresh response proof.
 const state=x.f.root.hass.states[x.spec.timer];x.f.root.hass.states[x.spec.timer]={...state,context:{id:'new-context'}};
 now+=2000;fTick();assert.equal(reasons.at(-1),'timer');assert.equal(x.scope.getBorrowedBrainActivity(x.args),null);
 x.spec.response.active_paths=[];assert(await x.scope.readBorrowedBrainActivity({...x.args,reason:'timer'}));fTick();assert.equal(reasons.at(-1),null);
 now+=16000;fTick();assert.equal(reasons.at(-1),null);assert.equal(x.f.events.length,before+6);assert.equal(x.f.watches.length,4);x.scope.retireBorrowed();
});
test('successful renewal keeps prior proof while physically held, exact new receipt extends once; stale marker drops held renewal',async()=>{
 let hold=false,entered,release;let ready=new Promise(ok=>entered=ok),held=new Promise(ok=>release=ok);
 const x=await activityScope({onSend:async(_,r)=>{if(hold&&r.type===ns+'brain_runs'){entered();await held;}}});await x.pair();let now=0;x.f.sandbox.performance={now:()=>now};let reason;
 assert(x.scope.watchBorrowedBrainActivity({...x.args,onChange:r=>reason=r,onRetire(){}}));assert(await x.scope.readBorrowedBrainActivity({...x.args,reason:'initial'}));
 now=12000;x.f.tick();assert.equal(reason,'renew');hold=true;const renewing=x.scope.readBorrowedBrainActivity({...x.args,reason:'renew'});await ready;assert(x.scope.getBorrowedBrainActivity(x.args));assert.equal(await x.scope.readBorrowedBrainActivity({...x.args,reason:'renew'}),null);release();assert(await renewing);
 now=15001;x.f.tick();assert(x.scope.getBorrowedBrainActivity(x.args));assert.equal(reason,null);
 // A later held renewal loses its rule witness. No stale receipt may revive.
 now=24000;ready=new Promise(ok=>entered=ok);held=new Promise(ok=>release=ok);x.f.tick();assert.equal(reason,'renew');
 const old=x.scope.readBorrowedBrainActivity({...x.args,reason:'renew'});await ready;const rule=x.f.root.hass.states[x.spec.rule];x.f.root.hass.states[x.spec.rule]={...rule,state:'off'};x.f.tick();assert.equal(x.scope.getBorrowedBrainActivity(x.args),null);x.f.root.hass.states[x.spec.rule]=rule;release();assert.equal(await old,null);assert.equal(x.scope.getBorrowedBrainActivity(x.args),null);x.scope.retireBorrowed();
});

function enterHabitusSettings(f){f.sandbox.view='native-settings';const p=f.sandbox.nativePanel;p.nativeView='settings';p.nativeSection='habitus';p.settingsAnchor=anchor;p.seq++;}
const habitusWorkspace={type:ns+'workspace',anchor};
test('current owning Habitus-Engine one ACKed plain selected snapshot, exact passive role states only, no action/Original grant',async()=>{const helper='input_boolean.dynamic',mood='input_boolean.mood',data={zone:'Fixture',presence:'on',members:[{entity:helper,name:'Dynamic'},{entity:mood,name:'Mood'}],lighting_preferences:{dynamic:{entity:helper,state:'off'},mood:{entity:mood,state:'on'}}};const f=fixture({watch:true,stockMutates:true,selected:data}),scope=await f.run();await scope.callWS({type:ns+'workspace'});enterHabitusSettings(f);for(const [id,state] of [[helper,'off'],[mood,'on']]){f.root.hass.states[id]={entity_id:id,state,attributes:{}};f.root.hass.entities[id]={entity_id:id,platform:'input_boolean'};}let retired=0;const t=scope.beginBorrowedReadScope({route:'settings',anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true,onRetire:()=>retired++});assert(t);await assert.rejects(scope.callWS(habitusWorkspace));assert.equal(await t.ready,true);assert(t.current());const before=f.events.length;const result=await scope.callWS(habitusWorkspace);assert.deepEqual(plain(result),{zone:'Fixture',presence:'on',lighting_preferences:{dynamic:'off',mood:'on'}});assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'workspace:'+anchor]);assert.equal(f.watches.length,4);assert(!Object.hasOwn(habitusWorkspace,'id'));assert.equal(scope.states[helper],undefined);assert.equal(scope.states[mood],undefined);assert.equal(scope.canBorrowedBrainOriginal({anchor,entity:helper}),false);assert.equal(await scope.verifyZoneDetails({anchor,entity:helper,isCurrent:()=>true}),false);for(const r of [{...habitusWorkspace,include_rule_parameters:true},{...habitusWorkspace,include_zone_membership_review:true},{type:ns+'brain_topology',anchor},{type:'call_service'},habitusWorkspace])await assert.rejects(scope.callWS(r));f.watches[0].callback({});assert.equal(retired,1);assert.equal(t.current(),false);await settle();assert.equal(f.stops.length,4);f.assertPassive();});
test('Habitus-Engine lacks scope or exact role witness, mismatches and foreign helpers remain unknown, no State grant',async()=>{const helper='input_boolean.dynamic',mood='input_boolean.foreign',data={zone:'Fixture',presence:'on',members:[{entity:helper}],lighting_preferences:{dynamic:{entity:helper,state:'off'},mood:{entity:mood,state:'on'}}};const f=fixture({watch:true,selected:data}),scope=await f.run();await scope.callWS({type:ns+'workspace'});enterHabitusSettings(f);for(const id of [helper,mood]){f.root.hass.states[id]={entity_id:id,state:'on',attributes:{}};f.root.hass.entities[id]={entity_id:id,platform:'input_boolean'};}await assert.rejects(scope.callWS(habitusWorkspace));f.sandbox.nativePanel.nativeSection=null;assert.equal(scope.beginBorrowedReadScope({route:'settings',anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true}),null);f.sandbox.nativePanel.nativeSection='habitus';const t=scope.beginBorrowedReadScope({route:'settings',anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true});assert(t);assert.equal(await t.ready,true);assert.deepEqual(plain(await scope.callWS(habitusWorkspace)),{zone:'Fixture',presence:'on',lighting_preferences:{dynamic:null,mood:null}});assert.equal(scope.states[mood],undefined);scope.retireBorrowed();f.assertPassive();});
test('cold owning Habitus-Engine title and passive caption, ordinary settings still editable',()=>{for(const owns of [true,false]){const box={view:'native-settings',borrowedReadRoutes:new Set(['native-zones','native-brain','native-styx','native-settings']),borrowedPending:null,nativeRulesSection:null,nativeFacade:null,nativePanel:null,title:{},subtitle:{},sidebar:{querySelectorAll:()=>[]},zoneEditorMenuLink:null,zoneLabelsMenuLink:null,styxNav:null,nativeLocation:()=>null,retireDirectOriginal:()=>{},retireBorrowedFacade:()=>{},markNativeZoneSidebar:()=>{},borrowedAppFrame:()=>owns};const i=src.indexOf(' function markNativeRoute('),j=src.indexOf(' function navigate(',i);vm.runInNewContext(src.slice(i,j),box);box.markNativeRoute('native-settings',null);assert.equal(box.title.textContent,owns?'Habitus-Engine':'Zoneneinstellungen');assert.equal(box.subtitle.textContent,owns?'Vorhandene Lichtautomatik pro Zone lesen. Keine Änderung.':'Vorhandene Einstellungen pro Zone prüfen und ändern.');}});

test('optical cold typed once, held ACK, private state and retirement',async()=>{
 let release;const gate=new Promise(ok=>release=ok),f=fixture({watch:true,optical:true,holdWatch:(_,n)=>n===4?gate:undefined});f.sandbox.nativePanel=null;
 const work=f.run();for(let i=0;i<5;i++)await settle();assert.equal(f.watches.length,4);assert(!f.events.includes(ns+'workspace:optical'));release();
 const facade=await work;assert(facade);assert.deepEqual(f.events,['attest','auth/current_user',ns+'workspace_diagnostics',ns+'workspace:optical']);assert(!facade.panelContract.initialZones[0].light_summary);
 f.sandbox.nativePanel={anchor:null,seq:1};const data=await facade.callWS({type:ns+'workspace'});assert.equal(f.events.length,4);
 let receipt,retired=0;assert(facade.registerBorrowedOverviewRead({seq:1,data,isCurrent:()=>true,onReady:r=>receipt=r,onRetire:()=>retired++}));const d=data.zones[0].light_summary[0];
 assert.equal(receipt.sample(anchor,d).state,'0');assert.equal(facade.states[d.entity],undefined);assert.equal(facade.registerBorrowedOverviewRead({seq:1,data,isCurrent:()=>true,onReady(){},onRetire(){}}),false);
 let changed=0;assert(receipt.watchState(()=>{changed++;return true;},()=>{}));f.tick();f.root.hass.states[d.entity]={...f.root.hass.states[d.entity],state:'42'};f.tick();assert.equal(changed,2);assert.equal(receipt.sample(anchor,d).state,'42');assert.equal(f.events.length,4);
 f.watches[0].callback({});assert.equal(retired,1);assert.equal(receipt.sample(anchor,d),null);assert.equal(f.timers().active,0);await settle();assert.equal(f.stops.length,4);f.assertPassive();
});
test('optical held ACK retired before send uses one plain bootstrap, no typed read',async()=>{
 let release;const gate=new Promise(ok=>release=ok),f=fixture({watch:true,optical:true,holdWatch:(_,n)=>n===4?gate:undefined});f.sandbox.nativePanel=null;const work=f.run();for(let i=0;i<5;i++)await settle();f.watches[0].callback({});const facade=await work;assert(facade);release();await settle();assert.deepEqual(f.events,startEvents);f.sandbox.nativePanel={anchor:null,seq:1};const data=await facade.callWS({type:ns+'workspace'});assert(!data.zones[0].light_summary);assert.equal(f.stops.length,4);f.assertPassive();
});
test('optical held response registry withdrawal strips data, no second read',async()=>{
 let entered,release;const pending=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok),f=fixture({watch:true,optical:true,onSend:async(_,r)=>{if(r.include_overview_light_summary){entered();await gate;}}});f.sandbox.nativePanel=null;const work=f.run();await pending;f.watches[0].callback({});release();const facade=await work;assert(facade);f.sandbox.nativePanel={anchor:null,seq:1};const data=await facade.callWS({type:ns+'workspace'});assert(!data.zones[0].light_summary);assert.equal(f.events.filter(x=>x===ns+'workspace:optical').length,1);assert.equal(f.events.filter(x=>x===ns+'workspace').length,0);f.assertPassive();
});
test('optical warm overview retires selected lane before one typed request',async()=>{
 const f=fixture({watch:true,optical:true});f.sandbox.nativePanel={anchor,seq:1};const facade=await f.run();assert(facade);await facade.callWS({type:ns+'workspace'});await facade.callWS({type:ns+'workspace',anchor});assert.equal(f.watches.length,4);
 f.sandbox.nativePanel={anchor:null,seq:2};const data=await facade.callWS({type:ns+'workspace'});assert.equal(f.watches.length,8);assert.equal(f.stops.length,4);assert.equal(f.events.filter(x=>x===ns+'workspace:optical').length,1);
 let receipt;assert(facade.registerBorrowedOverviewRead({seq:2,data,isCurrent:()=>true,onReady:r=>receipt=r,onRetire(){}}));assert.equal(receipt.sample(anchor,data.zones[0].light_summary[0]).state,'0');facade.retireBorrowed();f.assertPassive();
});
test('optical UI disposal withdraws only exact own watch; old dispose cannot revoke successor',async()=>{const f=fixture({watch:true,optical:true});f.sandbox.nativePanel=null;const facade=await f.run();f.sandbox.nativePanel={anchor:null,seq:1};const data=await facade.callWS({type:ns+'workspace'});let receipt,retired=0;assert(facade.registerBorrowedOverviewRead({seq:1,data,isCurrent:()=>true,onReady:r=>receipt=r,onRetire:()=>retired++}));receipt.dispose();await settle();assert.equal(f.stops.length,4);assert.equal(retired,1);f.sandbox.nativePanel={anchor,seq:2};await facade.callWS({type:ns+'workspace',anchor});assert.equal(f.watches.length,8);receipt.dispose();assert.equal(facade.states[entity].entity_id,entity);assert.equal(f.stops.length,4);facade.retireBorrowed();f.assertPassive();});

async function fanScope({state='off',mask=32,platform='fixture',admitted=true,onAttest}={}){const id='fan.fixture',selected={zone:'Fixture',presence:'on',members:[...(admitted?[{entity:id,name:'Fan'}]:[]),{entity,name:'Lamp'}],sensors:{items:[],truncated:false}},f=fixture({watch:true,selected,onAttest});f.root.hass.entities[id]={entity_id:id,platform};f.root.hass.states[id]={entity_id:id,state,attributes:{supported_features:mask}};f.root.hass.states[entity].attributes={};const scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});return{f,scope,id,mount:()=>scope.mountBorrowedStockControl({anchor,entity:id,name:'Fan',isCurrent:()=>true})};}
test('current owning fan exact direction capabilities, shared display clock, only explicit single entity stock actions',async()=>{const {f,scope,id,mount}=await fanScope(),card=mount(),light=scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(card&&light);const controls=card.children[0],button=()=>controls.children[0];assert.equal(button().textContent,'Einschalten');assert.equal(button().attrs['aria-label'],'Lüftung einschalten: Fan');assert.equal(controls.children.length,1);assert.deepEqual(f.timers(),{starts:1,stops:0,active:1});const before=f.events.length;button().click();await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','fan','turn_on',{entity_id:id}]]);f.root.hass.states[id]={entity_id:id,state:'on',attributes:{supported_features:16}};f.tick();assert.equal(button().textContent,'Ausschalten');button().click();await settle();assert.deepEqual(plain(f.events.filter(x=>Array.isArray(x)&&x[0]==='service')),[['service','fan','turn_on',{entity_id:id}],['service','fan','turn_off',{entity_id:id}]]);scope.retireBorrowed();assert.equal(f.timers().active,0);assert(button().disabled);f.assertPassive();});
test('fan direction unsupported/group/foreign deny and exact capability removal during held actor leaves no send; restored mask only fresh click',async()=>{for(const scenario of [{mask:16},{mask:1},{mask:null},{state:'unknown'},{platform:'group'},{admitted:false}]){const x=await fanScope(scenario);assert.equal(x.mount(),null,JSON.stringify(scenario));assert(!x.f.events.some(Array.isArray));x.scope.retireBorrowed();}let release,hold=false;const gate=new Promise(ok=>release=ok),{f,scope,id,mount}=await fanScope({onAttest:()=>hold?gate:undefined}),card=mount();assert(card);const old=card.children[0].children[0];hold=true;old.click();await settle();f.root.hass.states[id]={entity_id:id,state:'off',attributes:{supported_features:1}};release();await settle();f.tick();assert.equal(card.children[0].children.length,0);assert(!f.events.some(x=>Array.isArray(x)&&x[0]==='service'));f.root.hass.states[id]={entity_id:id,state:'off',attributes:{supported_features:32}};f.tick();assert.equal(card.children[0].children.length,1);const before=f.events.length;old.click();await settle();assert.equal(f.events.length,before);f.watches[0].callback({});assert(card.children[0].children[0].disabled);scope.retireBorrowed();f.assertPassive();});
async function vacuumScope({mask=8192|4|16,state='idle',actions=['start','pause','return_to_base'],revision='a'.repeat(64),admitted=true,duplicate=false,platform='fixture',onAttest,onSend,vacuumReply=()=>({status:'submitted'})}={}){const id='vacuum.fixture',row={entity:id,name:'Vacuum',state,revision,actions},selected={zone:'Fixture',presence:'on',members:[],vacuums:admitted?(duplicate?[row,{...row}]:[row]):[],sensors:{items:[],truncated:false}},f=fixture({watch:true,selected,onAttest,onSend,vacuumReply});f.root.hass.entities[id]={entity_id:id,platform};f.root.hass.states[id]={entity_id:id,state,attributes:{supported_features:mask}};const scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});return{f,scope,id,row,mount:()=>scope.mountBorrowedStockControl({anchor,entity:id,name:'Vacuum',isCurrent:()=>true})};}
test('current owning vacuum direct deliberate typed native action only, one shared physical fence and exact receipt',async()=>{const requests=[];const {f,scope,id,row,mount}=await vacuumScope({onSend:(_,req)=>{if(req.type===ns+'vacuum')requests.push(plain(req));}}),card=mount();assert(card);const c=card.children[0],start=()=>c.children.find(x=>x.textContent==='Reinigung starten'),pause=()=>c.children.find(x=>x.textContent==='Pausieren');assert(start());assert(!pause());const before=f.events.length;start().click();await settle();assert.deepEqual(requests,[{type:ns+'vacuum',anchor,entity:id,revision:row.revision,action:'start',expected_state:'idle'}]);assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'vacuum:'+anchor]);assert(!f.events.some(x=>Array.isArray(x)&&x[0]==='service'));start().click();await settle();assert.equal(requests.length,1);f.root.hass.states[id]={entity_id:id,state:'cleaning',attributes:{supported_features:8192|4|16}};f.tick();assert(pause());assert(!start());pause().click();await settle();assert.deepEqual(requests[1],{type:ns+'vacuum',anchor,entity:id,revision:row.revision,action:'pause',expected_state:'cleaning'});await assert.rejects(scope.callWS(requests[1]));assert.equal(requests.length,2);scope.retireBorrowed();assert.equal(f.timers().active,0);f.assertPassive();});
test('vacuum exact native receipt/capability/registry/foreign/held actor deny; same sample uncertain cannot repeat',async()=>{for(const scenario of [{actions:['clean_spot']},{actions:['start','start']},{revision:null},{admitted:false},{duplicate:true},{platform:'group'},{mask:4,state:'idle'},{state:'unavailable'}]){const x=await vacuumScope(scenario);assert.equal(x.mount(),null,JSON.stringify(scenario));assert(!x.f.events.includes(ns+'vacuum:'+anchor));x.scope.retireBorrowed();}let release,hold=false;const gate=new Promise(ok=>release=ok),{f,scope,id,mount}=await vacuumScope({onAttest:()=>hold?gate:undefined}),card=mount();assert(card);hold=true;card.children[0].children.find(x=>x.textContent==='Reinigung starten').click();await settle();f.root.hass.states[id].attributes.supported_features=4;release();await settle();assert(!f.events.includes(ns+'vacuum:'+anchor));scope.retireBorrowed();const held=[];let finish;const pending=new Promise(ok=>finish=ok),x=await vacuumScope({vacuumReply:req=>{held.push(plain(req));return pending;}}),a=x.mount();assert(a);a.children[0].children.find(n=>n.textContent==='Reinigung starten').click();await settle();assert.equal(held.length,1);const b=x.mount();assert(b);b.children[0].children.find(n=>n.textContent==='Zur Ladestation').click();await settle();assert.equal(held.length,1);finish({status:'uncertain'});await settle();b.children[0].children.find(n=>n.textContent==='Zur Ladestation').click();await settle();assert.equal(held.length,1);assert(!x.f.events.some(Array.isArray));x.scope.retireBorrowed();x.f.assertPassive();});


test('owning climate-only overview uses same one typed read/watch, exact private temp/humidity, no extra IO',async()=>{
 const f=fixture({watch:true,optical:true,climateOverview:'only'});f.sandbox.nativePanel=null;const facade=await f.run();assert(facade);assert.equal(f.watches.length,4);assert(!facade.panelContract.initialZones[0].climate_summary);
 f.sandbox.nativePanel={anchor:null,seq:1};const data=await facade.callWS({type:ns+'workspace'});assert.equal(f.events.length,4);let receipt,retired=0;assert(facade.registerBorrowedOverviewRead({seq:1,data,isCurrent:()=>true,onReady:r=>receipt=r,onRetire:()=>retired++}));const [t,h]=data.zones[0].climate_summary;
 assert.deepEqual(plain(receipt.sample(anchor,t)),{entity_id:t.entity,state:'21.5',attributes:{device_class:'temperature',unit_of_measurement:'°C'}});assert.equal(receipt.sample(anchor,h).state,'53');assert.equal(facade.states[t.entity],undefined);assert.equal(facade.states[h.entity],undefined);
 let changed=0;assert(receipt.watchState(()=>{changed++;return true;},()=>{}));f.tick();f.root.hass.states[t.entity]={...f.root.hass.states[t.entity],state:'unknown'};f.tick();assert.equal(receipt.sample(anchor,t).state,'unknown');f.root.hass.states[h.entity]={...f.root.hass.states[h.entity],state:'unavailable'};f.tick();assert.equal(receipt.sample(anchor,h).state,'unavailable');assert.equal(changed,3);assert.equal(f.timers().active,1);assert.equal(f.events.length,4);
 f.watches[0].callback({});assert.equal(retired,1);assert.equal(receipt.sample(anchor,t),null);assert.equal(receipt.sample(anchor,h),null);assert.equal(f.timers().active,0);await settle();assert.equal(f.stops.length,4);f.assertPassive();
});
test('mixed optical/climate exact same receipt rejects malformed cross-field data without grant',async()=>{
 const f=fixture({watch:true,optical:true,climateOverview:'mixed'});f.sandbox.nativePanel=null;let facade=await f.run();f.sandbox.nativePanel={anchor:null,seq:1};let data=await facade.callWS({type:ns+'workspace'}),receipt;assert(facade.registerBorrowedOverviewRead({seq:1,data,isCurrent:()=>true,onReady:r=>receipt=r,onRetire(){}}));assert.equal(receipt.sample(anchor,data.zones[0].light_summary[0]).state,'0');assert.equal(receipt.sample(anchor,data.zones[0].climate_summary[0]).state,'21.5');facade.retireBorrowed();
 for(const badClimate of [z=>{z.climate_summary[0].reading_origin='unique_assigned_light';},z=>{z.climate_summary[0].unit='lx';},z=>{z.climate_summary[0]=z.light_summary[0];},z=>{z.climate_summary.push({...z.climate_summary[0]});},z=>{z.climate_summary[1].registry_id='f'.repeat(32);}]){const x=fixture({watch:true,optical:true,climateOverview:'mixed',badClimate});x.sandbox.nativePanel=null;facade=await x.run();x.sandbox.nativePanel={anchor:null,seq:1};data=await facade.callWS({type:ns+'workspace'});let mounted=0;assert.equal(facade.registerBorrowedOverviewRead({seq:1,data,isCurrent:()=>true,onReady(){mounted++;},onRetire(){}}),false);assert.equal(mounted,0);assert.equal(facade.states['sensor.fixture_temperature'],undefined);await settle();assert.equal(x.stops.length,4);x.assertPassive();}
});
test('held climate-only typed response withdrawal strips climate and optical before mount, no second read',async()=>{
 let entered,release;const pending=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok),f=fixture({watch:true,optical:true,climateOverview:'only',onSend:async(_,r)=>{if(r.include_overview_light_summary){entered();await gate;}}});f.sandbox.nativePanel=null;const work=f.run();await pending;f.watches[0].callback({});release();const facade=await work;f.sandbox.nativePanel={anchor:null,seq:1};const data=await facade.callWS({type:ns+'workspace'});assert(!data.zones[0].climate_summary);assert(!data.zones[0].light_summary);assert.equal(f.events.filter(x=>x===ns+'workspace:optical').length,1);assert.equal(f.events.filter(x=>x===ns+'workspace').length,0);f.assertPassive();
});

async function dashboardSceneScope({rowPatch={},state='unknown',admitted=true,duplicate=false,dry=false,platform='homeassistant',onAttest,onSend,sceneReply=()=>({status:'submitted'})}={}){const id='scene.fixture',row={entity:id,name:'Scene',revision:'a'.repeat(64),from_dashboard:true,view:'fixture-room',...rowPatch},selected={zone:'Fixture',presence:'on',members:[],scenes:admitted?(duplicate?[row,{...row}]:[row]):[],dry_scenes:dry?[{...row,dry_only:true}]:[],sensors:{items:[],truncated:false}},f=fixture({watch:true,selected,onAttest,onSend,sceneReply});f.root.hass.entities[id]={entity_id:id,platform};f.root.hass.states[id]={entity_id:id,state,attributes:{entity_id:['light.fixture','light.foreign']}};const scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});return{f,scope,id,row,mount:()=>scope.mountBorrowedStockControl({anchor,entity:id,name:'Scene',isCurrent:()=>true})};}
test('current owning direct existing dashboard scene exact native action only, unknown at first activation legitimate, no generic stock call',async()=>{const requests=[];const {f,scope,id,row,mount}=await dashboardSceneScope({onSend:(_,req)=>{if(req.type===ns+'scene_existing')requests.push(plain(req));}}),card=mount();assert(card);const c=card.children[0],start=()=>c.children[0];assert.equal(start().textContent,'Szene starten');assert.equal(c.children.length,1);const before=f.events.length;start().click();await settle();assert.deepEqual(requests,[{type:ns+'scene_existing',anchor,entity:id,revision:row.revision,view:'fixture-room',execute:true}]);assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'scene_existing:'+anchor]);assert(!f.events.some(x=>Array.isArray(x)&&x[0]==='service'));start().click();await settle();assert.equal(requests.length,1);await assert.rejects(scope.callWS(requests[0]));assert.equal(requests.length,1);scope.retireBorrowed();assert.equal(f.timers().active,0);f.assertPassive();});
test('ordinary/dry/copy/missing/duplicate/malformed/unavailable dashboard scene denied; held actor registry withdrawal and physical uncertain fence',async()=>{for(const scenario of [{rowPatch:{from_dashboard:false}},{rowPatch:{dry_only:true}},{rowPatch:{copy:true}},{rowPatch:{revision:null}},{rowPatch:{view:'../bad'}},{admitted:false},{duplicate:true},{dry:true},{state:'unavailable'},{platform:'group'}]){const x=await dashboardSceneScope(scenario);assert.equal(x.mount(),null,JSON.stringify(scenario));assert(!x.f.events.includes(ns+'scene_existing:'+anchor));x.scope.retireBorrowed();}let release,hold=false;const gate=new Promise(ok=>release=ok),{f,scope,mount}=await dashboardSceneScope({onAttest:()=>hold?gate:undefined}),card=mount();assert(card);hold=true;card.children[0].children[0].click();await settle();f.watches[0].callback({});release();await settle();assert(!f.events.includes(ns+'scene_existing:'+anchor));scope.retireBorrowed();let finish;const pending=new Promise(ok=>finish=ok),held=[],x=await dashboardSceneScope({sceneReply:req=>{held.push(plain(req));return pending;}}),a=x.mount();assert(a);a.children[0].children[0].click();await settle();assert.equal(held.length,1);const b=x.mount();assert(b);b.children[0].children[0].click();await settle();assert.equal(held.length,1);finish({status:'uncertain'});await settle();b.children[0].children[0].click();await settle();assert.equal(held.length,1);assert(!x.f.events.some(Array.isArray));x.scope.retireBorrowed();});

test('unique assigned climate origin is exact passive same receipt, light origin cannot cross field',async()=>{
 const f=fixture({watch:true,optical:true,climateOverview:'mixed',badClimate:z=>{z.climate_summary[1].reading_origin='unique_assigned_climate';}});f.sandbox.nativePanel=null;const facade=await f.run();f.sandbox.nativePanel={anchor:null,seq:1};const data=await facade.callWS({type:ns+'workspace'});let receipt;assert(facade.registerBorrowedOverviewRead({seq:1,data,isCurrent:()=>true,onReady:r=>receipt=r,onRetire(){}}));const hum=data.zones[0].climate_summary[1];assert.equal(receipt.sample(anchor,hum).state,'53');assert.equal(facade.states[hum.entity],undefined);assert.equal(f.events.length,4);f.watches[0].callback({});assert.equal(receipt.sample(anchor,hum),null);await settle();assert.equal(f.stops.length,4);f.assertPassive();
 const x=fixture({watch:true,optical:true,climateOverview:'mixed',badClimate:z=>{z.light_summary[0].reading_origin='unique_assigned_climate';}});x.sandbox.nativePanel=null;const bad=await x.run();x.sandbox.nativePanel={anchor:null,seq:1};const rows=await bad.callWS({type:ns+'workspace'});let mounted=0;assert.equal(bad.registerBorrowedOverviewRead({seq:1,data:rows,isCurrent:()=>true,onReady(){mounted++;},onRetire(){}}),false);assert.equal(mounted,0);await settle();assert.equal(x.stops.length,4);x.assertPassive();
});


test('passive vacuum keeps existing Originals, denies foreign and revoked witnesses, never gains command scope',async()=>{
 const id='vacuum.shared',label='fixture';
 for(const relation of ['shared_service','service_zone']){
  const items=[['light.passive','shared_assignment'],['media_player.portable','shared_service'],
   ['switch.passive','assignment'],[id,relation]].map(([entity,relation],i)=>({entity,relation,name:entity,registry_id:'bcde'[i].repeat(32)}));
  const selected={zone:'Fixture',presence:'on',visual_id:'registry:'+'a'.repeat(32),members:[],vacuums:[],
   sensors:{items:[],truncated:false},original_inventory:{schema:'pilotsuite/workspace-originals/1',anchor,truncated:false,items},
   label_membership:{truncated:false,items:items.map(({entity,relation})=>({entity,relation,label_ids:[label]}))}};
  const flags={watch:true,selected},f=fixture(flags),hass=f.root.hass;
  hass.entities[anchor]={entity_id:anchor,platform:'binary_sensor',labels:['habitus_zone',label]};
  for(const row of items){
   hass.entities[row.entity]={entity_id:row.entity,platform:'fixture',id:row.registry_id,labels:[label,'other']};
   hass.states[row.entity]={entity_id:row.entity,state:row.entity===id?'docked':'on',attributes:{}};
  }
  const facade=await f.run();await facade.callWS({type:ns+'workspace'});
  const data=await facade.callWS({type:ns+'workspace',anchor}),query={anchor,seq:1,data};
  const request={anchor,entity:id,isCurrent:()=>true};
  assert.deepEqual(plain(facade.borrowedPassiveOriginals(query)),items.map(({entity,name,relation})=>({entity,name,relation})));
  assert.deepEqual(plain(facade.borrowedPassiveOriginals({...query,seq:0})),[]);
  assert.equal(facade.states[id],undefined);
  assert.equal(facade.mountBorrowedStockControl(request),null);
  assert.equal(await facade.verifyZoneDetails(request),false);
  const before=f.events.length;
  assert.equal(await facade.verifyBorrowedPassiveOriginal({...request,anchor:'binary_sensor.other'}),false);
  assert.equal(await facade.verifyBorrowedPassiveOriginal({...request,entity:'vacuum.foreign'}),false);
  assert.deepEqual(plain(await facade.verifyBorrowedPassiveOriginal(request)),{anchor,entity:id});
  assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);
  flags.onSend=(_,req)=>{if(req.type==='auth/current_user'){
   if(relation==='shared_service')hass.entities[id].labels=['other'];
   else hass.entities[id]={...hass.entities[id],id:'f'.repeat(32)};
  }};
  assert.equal(await facade.verifyBorrowedPassiveOriginal(request),false);
  assert.deepEqual(plain(facade.borrowedPassiveOriginals(query)).map(row=>row.entity),items.slice(0,3).map(row=>row.entity));
  assert.deepEqual(f.events.slice(before),['attest','auth/current_user','attest','auth/current_user']);
  assert.equal(f.events.some(e=>Array.isArray(e)&&e[0]==='service'||e===ns+'vacuum'||e==='call_service'),false);
  f.assertPassive();
 }
});
test('typed passive shared originals are separate from generic State and direct command grants',async()=>{
 const id='media_player.portable',rid='b'.repeat(32),label='fixture',row={entity:id,registry_id:rid,name:'Portable',relation:'shared_service'};
 const selected={zone:'Fixture',presence:'on',visual_id:'registry:'+'a'.repeat(32),members:[{entity,name:'Lamp'}],sensors:{items:[],truncated:false},label_membership:{truncated:false,items:[{entity:id,label_ids:[label],relation:'shared_service'},{entity,label_ids:[label],relation:'assignment'}]},original_inventory:{schema:'pilotsuite/workspace-originals/1',anchor,truncated:false,items:[row,{entity,registry_id:'c'.repeat(32),name:'Lamp',relation:'assignment'}]}};
 const f=fixture({watch:true,selected});f.root.hass.entities[anchor]={entity_id:anchor,platform:'binary_sensor',labels:['habitus_zone',label]};f.root.hass.entities[id]={entity_id:id,platform:'sonos',labels:[label,'other']};f.root.hass.states[id]={entity_id:id,state:'playing',attributes:{}};const facade=await f.run();await facade.callWS({type:ns+'workspace'});const data=await facade.callWS({type:ns+'workspace',anchor});
 assert.deepEqual(plain(facade.borrowedPassiveOriginals({anchor,seq:1,data})),[{entity:id,name:'Portable',relation:'shared_service'}]);assert.equal(facade.states[id],undefined);assert.equal(facade.mountBorrowedStockControl({anchor,entity:id,name:'Portable',isCurrent:()=>true}),null);assert.equal(await facade.verifyZoneDetails({anchor,entity:id,isCurrent:()=>true}),false);
 const before=f.events.length;assert.deepEqual(plain(await facade.verifyBorrowedPassiveOriginal({anchor,entity:id,isCurrent:()=>true})),{anchor,entity:id});assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);
 assert.deepEqual(plain(facade.borrowedPassiveOriginals({anchor,seq:1,data:{...data}})),[]);const owner=f.root.hass.entities[anchor];owner.labels=['habitus_zone'];assert.equal(await facade.verifyBorrowedPassiveOriginal({anchor,entity:id,isCurrent:()=>true}),false);owner.labels=['habitus_zone',label];assert.deepEqual(plain(facade.borrowedPassiveOriginals({anchor,seq:1,data})),[]);f.watches[0].callback({});assert.deepEqual(plain(facade.borrowedPassiveOriginals({anchor,seq:1,data})),[]);assert.equal(await facade.verifyBorrowedPassiveOriginal({anchor,entity:id,isCurrent:()=>true}),false);assert.equal(f.events.length,before+2);assert.equal(f.stops.length,4);f.assertPassive();
});
async function sceneReadScope(flags={}){const scene='scene.fixture',revision='a'.repeat(64),selected={zone:'Fixture',presence:'on',members:[{entity,name:'Lamp'}],scenes:[{entity:scene,name:'Scene',revision,targets:1}],sensors:{items:[],truncated:false}};const f=fixture({watch:true,selected,sceneReadReply:req=>req.type===ns+'scene_capture_preview'?{anchor,rows:[{entity,name:'Lamp',state:{state:'off'}}],excluded:0,writable:true,managed_save:{authorized:true}}:{entity:scene,revision,rows:[{entity,name:'Lamp',status:'changed',current:{state:'off'},target:{state:'on',color_mode:'onoff'}}],scene_live_test:{authorized:true}},...flags});f.root.hass.states[entity]={entity_id:entity,state:'off',attributes:{}};f.root.hass.states[scene]={entity_id:scene,state:'unknown',attributes:{entity_id:[entity]}};f.root.hass.entities[scene]={entity_id:scene,platform:'homeassistant'};const scope=await f.run();await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});return{f,scope,scene,revision,request:(kind,extra={})=>scope.readBorrowedScene({kind,anchor,seq:1,isCurrent:()=>true,...extra})};}
test('current owning scene snapshot and static comparison exact selected light scope, no proof/write/capability or extra watch',async()=>{const {f,scope,scene,revision,request}=await sceneReadScope(),before=f.events.length;const capture=await request('capture');assert.deepEqual(plain(capture),{anchor,rows:[{entity,name:'Lamp',state:{state:'off'}}],excluded:0,writable:false});assert.deepEqual(plain(await request('difference',{entity:scene})),{entity:scene,revision,rows:[{entity,name:'Lamp',status:'changed',current:{state:'off'},target:{state:'on',color_mode:'onoff'}}]});assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'scene_capture_preview:'+anchor,'attest','auth/current_user',ns+'scene_difference:'+anchor]);assert.equal(f.watches.length,4);for(const [kind,extra] of [['capture',{entity}],['difference',{entity:'scene.foreign'}],['confirm',{}],['difference',{entity:scene,revision:'b'.repeat(64)}]])assert.equal(await request(kind,extra),null);await assert.rejects(scope.callWS({type:ns+'scene_difference',anchor,entity:scene,revision}));assert(!f.events.some(Array.isArray));scope.retireBorrowed();f.assertPassive();});
test('scene read receipt rejects foreign/malformed/accessor and stale held scope; no generic query or revival',async()=>{let getter=0;for(const kind of ['foreign','malformed','getter','contradiction']){const {f,scope,scene,request}=await sceneReadScope({sceneReadReply:req=>{if(req.type===ns+'scene_capture_preview'){const row={entity:kind==='foreign'?'light.foreign':entity,name:'Lamp',state:{state:'off'}};if(kind==='getter')Object.defineProperty(row,'state',{enumerable:true,get(){getter++;return {state:'off'}}});if(kind==='malformed')row.state={state:'on',brightness:999};return {anchor,rows:[row],excluded:0};}return {entity:scene,revision:'a'.repeat(64),rows:[{entity,name:'Lamp',status:'unchanged',current:{state:'off'},target:{state:'on',color_mode:'onoff'}}]};}});assert.equal(await request(kind==='contradiction'?'difference':'capture',kind==='contradiction'?{entity:scene}:{}),null);scope.retireBorrowed();f.assertPassive();}assert.equal(getter,0);let entered,release;const ready=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok),{f,scope,request}=await sceneReadScope({sceneReadReply:async()=>{entered();await gate;return {anchor,rows:[{entity,name:'Lamp',state:{state:'off'}}],excluded:0};}});const old=request('capture');await ready;assert.equal(await request('capture'),null);f.watches[0].callback({});release();assert.equal(await old,null);assert.equal(await request('capture'),null);assert.equal(f.events.filter(x=>x===ns+'scene_capture_preview:'+anchor).length,1);scope.retireBorrowed();f.assertPassive();});

test('typed passive shared switches are separate from generic State and direct command grants',async()=>{
 const id='switch.soundcloud',rid='b'.repeat(32),label='fixture',row={entity:id,registry_id:rid,name:'Portable',relation:'shared_assignment'};
 const selected={zone:'Fixture',presence:'on',visual_id:'registry:'+'a'.repeat(32),members:[{entity,name:'Lamp'}],sensors:{items:[],truncated:false},label_membership:{truncated:false,items:[{entity:id,label_ids:[label],relation:'shared_assignment'},{entity,label_ids:[label],relation:'assignment'}]},original_inventory:{schema:'pilotsuite/workspace-originals/1',anchor,truncated:false,items:[row,{entity,registry_id:'c'.repeat(32),name:'Lamp',relation:'assignment'}]}};
 const f=fixture({watch:true,selected});f.root.hass.entities[anchor]={entity_id:anchor,platform:'binary_sensor',labels:['habitus_zone',label]};f.root.hass.entities[id]={entity_id:id,platform:'template',labels:[label,'other']};f.root.hass.states[id]={entity_id:id,state:'playing',attributes:{}};const facade=await f.run();await facade.callWS({type:ns+'workspace'});const data=await facade.callWS({type:ns+'workspace',anchor});
 assert.deepEqual(plain(facade.borrowedPassiveOriginals({anchor,seq:1,data})),[{entity:id,name:'Portable',relation:'shared_assignment'}]);assert.equal(facade.states[id],undefined);assert.equal(facade.mountBorrowedStockControl({anchor,entity:id,name:'Portable',isCurrent:()=>true}),null);assert.equal(await facade.verifyZoneDetails({anchor,entity:id,isCurrent:()=>true}),false);
 const before=f.events.length;assert.deepEqual(plain(await facade.verifyBorrowedPassiveOriginal({anchor,entity:id,isCurrent:()=>true})),{anchor,entity:id});assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);
 assert.deepEqual(plain(facade.borrowedPassiveOriginals({anchor,seq:1,data:{...data}})),[]);const owner=f.root.hass.entities[anchor];owner.labels=['habitus_zone'];assert.equal(await facade.verifyBorrowedPassiveOriginal({anchor,entity:id,isCurrent:()=>true}),false);owner.labels=['habitus_zone',label];assert.deepEqual(plain(facade.borrowedPassiveOriginals({anchor,seq:1,data})),[]);f.watches[0].callback({});assert.deepEqual(plain(facade.borrowedPassiveOriginals({anchor,seq:1,data})),[]);assert.equal(await facade.verifyBorrowedPassiveOriginal({anchor,entity:id,isCurrent:()=>true}),false);assert.equal(f.events.length,before+2);assert.equal(f.stops.length,4);f.assertPassive();
});
test('selected cover Original must have explicit current backend original eligibility, no generic bypass',async()=>{const id='cover.test';for(const flag of [false,null,undefined,true]){const row={entity:id,name:'Cover',revision:'a'.repeat(64),state:'open',kind:'blind',position:50};if(flag!==undefined)row.original=flag;const selected={zone:'Fixture',presence:'on',members:[],covers:[row],sensors:{items:[],truncated:false}},f=fixture({watch:true,selected});f.root.hass.entities[id]={entity_id:id,platform:'fixture'};f.root.hass.states[id]={entity_id:id,state:'open',attributes:{device_class:'blind',current_position:50}};const facade=await f.run();await facade.callWS({type:ns+'workspace'});await facade.callWS({type:ns+'workspace',anchor});const before=f.events.length,result=await facade.verifyZoneDetails({anchor,entity:id,isCurrent:()=>true});if(flag===true){assert.deepEqual(plain(result),{anchor,entity:id});assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);}else{assert.equal(result,false);assert.equal(f.events.length,before);}assert.equal(facade.mountBorrowedStockControl({anchor,entity:id,name:'Cover',isCurrent:()=>true}),null);facade.retireBorrowed();f.assertPassive();}});

test('owning Styx accepts exact reported device_state only as passive deterministic reply',async()=>{
 const answer={code:'device_state',answer:'Fixture · Lamp: Home Assistant meldet ausgeschaltet. Kein Geräteauftrag.',choices:[]};
 const f=fixture({watch:true,styxReply:()=>answer}),scope=await f.run();enterStyx(f);const before=f.events.length;
 const req={type:ns+'dialog',question:'Ist das Licht in Fixture an?'};
 assert.deepEqual(plain(await scope.callWS(req)),answer);
 assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'dialog']);
 const token={name:'Fixture',selection:styxToken};answer.choices=[token];await assert.rejects(scope.callWS(req));
 answer.choices=[];answer.answer='Fixture ausgeschaltet';await assert.rejects(scope.callWS(req));
 answer.answer='Fixture: Kein Geräteauftrag.';answer.code='service_called';await assert.rejects(scope.callWS(req));
 assert.deepEqual(f.events.slice(before),Array.from({length:4},()=>['attest','auth/current_user',ns+'dialog']).flat());assert.equal(f.watches.length,0);assert.equal(f.timers().starts,0);f.assertPassive();
});


const sceneReceipt='Q'.repeat(32),sceneUid='pilotsuite_'+'e'.repeat(32),captureCapability={schema:'pilotsuite/managed-scene-save/1',authorized:true,anchor,actor};
function managedCapture(cap=captureCapability){return {anchor,rows:[{entity,name:'Lamp',state:{state:'off'}}],excluded:0,writable:true,managed_save:cap,managed_edited_save:{authorized:true},scene_live_test:{authorized:true}};}
function managedReply(req){if(req.type===ns+'managed_scene_prepare')return {status:'ready',anchor,receipt:sceneReceipt,seconds:30,name:req.name,selected:req.selected,rows:[{entity,state:{state:'off'}}]};if(req.type===ns+'managed_scene_confirm')return {status:'stored_registration_pending',sceneUid};return {status:'available',anchor,receipt:sceneReceipt,sceneUid,entity:'scene.fixture_saved'};}
test('enrolled owning scene snapshot exact deliberate prepare, one confirm and status; edited/live remain unavailable',async()=>{const {f,scope,request}=await sceneReadScope({sceneReadReply:()=>managedCapture(),managedSceneReply:managedReply}),before=f.events.length,capture=await request('capture'),managed=capture.managed;assert.equal(capture.writable,true);assert(managed);assert.equal(capture.managed_edited_save,undefined);assert.equal(capture.scene_live_test,undefined);assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'scene_capture_preview:'+anchor]);const ask={anchor,name:'Fixture',selected:[entity]};assert.equal(await managed.prepare({...ask,selected:['light.foreign']}),null);assert.equal(await managed.submit({anchor,receipt:sceneReceipt,confirmed:true}),null);const prepared=await managed.prepare(ask);assert.equal(prepared.status,'ready');assert(prepared.receipt===sceneReceipt);assert.equal(await managed.submit({anchor,receipt:sceneReceipt,confirmed:false}),null);assert.equal((await managed.submit({anchor,receipt:sceneReceipt,confirmed:true})).status,'stored_registration_pending');assert.equal(await managed.submit({anchor,receipt:sceneReceipt,confirmed:true}),null);assert.equal((await managed.read({anchor,receipt:sceneReceipt,sceneUid})).status,'available');assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'scene_capture_preview:'+anchor,'attest','auth/current_user',ns+'managed_scene_prepare:'+anchor,'attest','auth/current_user',ns+'managed_scene_confirm:'+anchor,'attest','auth/current_user',ns+'managed_scene_status:'+anchor]);assert.equal(f.watches.length,4);for(const type of ['managed_scene_prepare','managed_scene_confirm','managed_scene_edited_prepare','managed_scene_edited_confirm','scene_live_prepare','scene_preview','confirm'])await assert.rejects(scope.callWS({type:ns+type}));scope.retireBorrowed();assert.equal(await managed.read({anchor,receipt:sceneReceipt,sceneUid}),null);f.assertPassive();});
test('draft capture comparison is closed read-only, preserves exact independent snapshot, and never grants changed or foreign state',async()=>{
 let changed=false,foreign=false;const readyState=()=>changed?{state:'on',color_mode:'onoff'}:{state:'off'};
 const {f,scope,request}=await sceneReadScope({sceneReadReply:()=>({...managedCapture(),rows:[{entity:foreign?'light.foreign':entity,name:'Lamp',state:readyState()}]}),managedSceneReply:req=>req.type===ns+'managed_scene_prepare'?{...managedReply(req),rows:[{entity,state:readyState()}]}:managedReply(req)});
 const before=f.events.length,capture=await request('capture'),old=capture.managed,ask={anchor,name:'Fixture',selected:[entity]};
 assert.equal((await old.prepare(ask)).status,'ready');const comparison=await request('capture_compare');assert.deepEqual(plain(comparison),{anchor,rows:[{entity,name:'Lamp',state:{state:'off'}}],excluded:0,writable:false});assert.equal(comparison.managed,undefined);
 assert.equal(await request('capture_compare',{entity}),null);assert.equal(await request('capture_compare',{seq:2}),null);
 assert.equal((await old.submit({anchor,receipt:sceneReceipt,confirmed:true})).status,'stored_registration_pending');assert.equal((await old.read({anchor,receipt:sceneReceipt,sceneUid})).status,'available');
 changed=true;assert.equal((await request('capture_compare')).rows[0].state.state,'on');assert.equal(await old.prepare(ask),null,'comparison never updates earlier immutable captured state');assert.equal(await old.submit({anchor,receipt:sceneReceipt,confirmed:true}),null);
 foreign=true;assert.equal(await request('capture_compare'),null);foreign=false;const newer=await request('capture');assert(newer.managed);assert.equal(await old.prepare(ask),null,'deliberate new current snapshot retires old writable client');assert.equal((await newer.managed.prepare(ask)).status,'ready');
 f.watches[0].callback({});assert.equal(await request('capture_compare'),null);assert.equal(await newer.managed.submit({anchor,receipt:sceneReceipt,confirmed:true}),null);assert.equal(f.events.slice(before).filter(x=>x===ns+'scene_capture_preview:'+anchor).length,5);assert.equal(f.events.filter(x=>x===ns+'managed_scene_confirm:'+anchor).length,1);scope.retireBorrowed();f.assertPassive();
});
test('held draft comparison cannot strand a deliberate snapshot save in false uncertain storage',async()=>{
 let hold=false,entered,release;const started=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok);
 const {f,scope,request}=await sceneReadScope({sceneReadReply:async()=>{if(hold){entered();await gate;}return managedCapture();},managedSceneReply:managedReply}),managed=(await request('capture')).managed;
 const ask={anchor,name:'Fixture',selected:[entity]};assert.equal((await managed.prepare(ask)).status,'ready');
 const statusSource=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/app-panel/managed_scene_save_status.js'),'utf8').replace('export function ','function '),mount=new Function(statusSource+';return mountManagedSceneSaveStatus')();
 class Node{constructor(tag){this.tag=tag;this.ownerDocument=doc;this.children=[];}append(...rows){this.children.push(...rows);}replaceChildren(...rows){this.children=rows;}setAttribute(){}remove(){}}
 const doc={createElement:tag=>new Node(tag)},host=new Node('main'),walk=n=>[n,...n.children.flatMap(walk)],button=text=>walk(host).find(n=>n.tag==='button'&&n.textContent===text);
 let result;const ui=mount(host,{submit:async fields=>(result=await managed.submit(fields)),read:fields=>managed.read(fields)});ui.open({anchor,receipt:sceneReceipt});assert(ui.canReplace());
 hold=true;const compare=request('capture_compare');await started;button('Szene speichern').onclick();await new Promise(ok=>setImmediate(ok));
 assert.deepEqual(plain(result),{status:'unavailable'});assert(ui.canReplace(),'known undelivered click requires new preview, not uncertain status');assert(walk(host).some(n=>n.textContent==='Vorschau nicht mehr gültig. Bitte neu prüfen.'));assert.equal(button('Status prüfen'),undefined);
 assert.equal(f.events.filter(x=>x===ns+'managed_scene_confirm:'+anchor).length,0);release();assert.equal((await compare).writable,false);hold=false;
 assert.equal(await managed.submit({anchor,receipt:sceneReceipt,confirmed:true}),null,'old known refused receipt cannot send later');
 const next=(await request('capture')).managed;assert(next);assert.equal((await next.prepare(ask)).status,'ready');assert.equal(f.events.filter(x=>x===ns+'managed_scene_confirm:'+anchor).length,0);ui.destroy();scope.retireBorrowed();f.assertPassive();
});
test('managed snapshot denies malformed/foreign capability, changed proof and held actor/physical save retirement',async()=>{for(const cap of [{...captureCapability,actor:'foreign'},{...captureCapability,extra:true},{...captureCapability,authorized:false}]){const {scope,request}=await sceneReadScope({sceneReadReply:()=>managedCapture(cap)});const row=await request('capture');assert.equal(row.writable,false);assert.equal(row.managed,undefined);scope.retireBorrowed();}const wrong=await sceneReadScope({sceneReadReply:()=>managedCapture(),managedSceneReply:req=>({...managedReply(req),rows:[{entity,state:{state:'on',color_mode:'onoff'}}]})}),old=await wrong.request('capture');assert.equal(await old.managed.prepare({anchor,name:'Fixture',selected:[entity]}),null);assert.equal(await old.managed.submit({anchor,receipt:sceneReceipt,confirmed:true}),null);wrong.scope.retireBorrowed();let entered,release;const ready=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok),held=await sceneReadScope({sceneReadReply:()=>managedCapture(),managedSceneReply:async req=>{if(req.type===ns+'managed_scene_confirm'){entered();await gate;}return managedReply(req);}}),capture=await held.request('capture'),m=capture.managed;assert(await m.prepare({anchor,name:'Fixture',selected:[entity]}));const pending=m.submit({anchor,receipt:sceneReceipt,confirmed:true});await ready;assert.equal(await m.submit({anchor,receipt:sceneReceipt,confirmed:true}),null);assert.equal(await held.request('capture'),null);held.f.watches[0].callback({});release();assert.equal(await pending,null);assert.equal(await m.read({anchor,receipt:sceneReceipt,sceneUid}),null);assert.equal(held.f.events.filter(e=>e===ns+'managed_scene_confirm:'+anchor).length,1);held.scope.retireBorrowed();held.f.assertPassive();});

test('managed capture unknown write result stays single-shot, null status handle from stock UI works and no accessor executes',async()=>{let invoked=0;const {scope,request}=await sceneReadScope({sceneReadReply:()=>managedCapture(),managedSceneReply:req=>{if(req.type===ns+'managed_scene_confirm')throw Error('uncertain');return managedReply(req);}}),m=(await request('capture')).managed;const bad={anchor,name:'Fixture',selected:[entity]};Object.defineProperty(bad,'selected',{enumerable:true,get(){invoked++;return [entity]}});assert.equal(await m.prepare(bad),null);assert.equal(invoked,0);assert(await m.prepare({anchor,name:'Fixture',selected:[entity]}));assert.equal(await m.submit({anchor,receipt:sceneReceipt,confirmed:true}),null);assert.equal(await m.submit({anchor,receipt:sceneReceipt,confirmed:true}),null);assert.equal(await m.read({anchor,receipt:sceneReceipt,sceneUid}),null);assert.equal((await m.read({anchor,receipt:sceneReceipt,sceneUid:null})).status,'available');scope.retireBorrowed();});

const sceneActivationProof='P'.repeat(32);
function activationPreview(){return {proof:sceneActivationProof,targets:1,name:'Scene',comparison:{entity:'scene.fixture',revision:'a'.repeat(64),rows:[{entity,name:'Lamp',status:'changed',current:{state:'off'},target:{state:'on',color_mode:'onoff'}}]}};}
test('ordinary owning scene requires exact existing permission preview and explicit one-shot confirm, no exposed proof or generic command',async()=>{const {f,scope,scene,request}=await sceneReadScope({sceneReadReply:activationPreview,sceneConfirmReply:req=>{assert(req.proof===sceneActivationProof);assert.deepEqual(Object.keys(req).sort(),['proof','type']);return {status:'submitted',context:'fixture_context'};}}),before=f.events.length,result=await request('preview',{entity:scene});assert(result);assert.equal(result.entity,scene);assert.equal(result.rows.length,1);assert.equal(result.proof,undefined);assert.equal(typeof result.activation.submit,'function');assert.equal(result.activation.remaining()>0,true);assert.equal(await result.activation.submit(false),null);assert.deepEqual(plain(await result.activation.submit(true)),{status:'submitted'});assert.equal(await result.activation.submit(true),null);assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'scene_preview:'+anchor,'attest','auth/current_user',ns+'confirm']);assert.equal(f.watches.length,4);await assert.rejects(scope.callWS({type:ns+'confirm',proof:sceneActivationProof}));await assert.rejects(scope.callWS({type:ns+'scene_preview',anchor,entity:scene,revision:'a'.repeat(64)}));scope.retireBorrowed();f.assertPassive();});
test('ordinary scene preview with foreign/malformed target, changed current scene or retired held actor cannot confirm',async()=>{for(const bad of [{...activationPreview(),proof:'invalid'},{...activationPreview(),comparison:{...activationPreview().comparison,rows:[{...activationPreview().comparison.rows[0],entity:'light.foreign'}]}},{...activationPreview(),comparison:undefined}]){const {scope,scene,request}=await sceneReadScope({sceneReadReply:()=>bad});assert.equal(await request('preview',{entity:scene}),null);scope.retireBorrowed();}let wait=false,release,entered;const pending=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok),{f,scope,scene,request}=await sceneReadScope({sceneReadReply:activationPreview,onAttest:()=>{if(wait){entered();return gate;}}});const act=(await request('preview',{entity:scene})).activation;wait=true;const work=act.submit(true);await pending;f.watches[0].callback({});release();assert.equal(await work,null);assert.equal(await act.submit(true),null);assert(!f.events.includes(ns+'confirm'));scope.retireBorrowed();const other=await sceneReadScope({sceneReadReply:activationPreview}),p=(await other.request('preview',{entity:other.scene})).activation;other.f.root.hass.states[other.scene]={...other.f.root.hass.states[other.scene]};assert.equal(await p.submit(true),null);assert(!other.f.events.includes(ns+'confirm'));other.scope.retireBorrowed();});

test('new native scene preview supersedes older proof; compare must be known, actual post-submit scene State update is not a fabricated failure',async()=>{const {f,scope,scene,request}=await sceneReadScope({sceneReadReply:activationPreview,sceneConfirmReply:()=>{f.root.hass.states[scene]={entity_id:scene,state:'2026-12-25T00:00:00Z',attributes:{entity_id:[entity]}};return {status:'submitted',context:'fixture_context'};}}),old=(await request('preview',{entity:scene})).activation,newer=(await request('preview',{entity:scene})).activation;assert.equal(old.remaining(),0);assert.equal(await old.submit(true),null);assert.deepEqual(plain(await newer.submit(true)),{status:'submitted'});assert.equal(f.events.filter(x=>x===ns+'confirm').length,1);scope.retireBorrowed();const unknown=await sceneReadScope({sceneReadReply:()=>({...activationPreview(),comparison:{...activationPreview().comparison,rows:[{entity,name:'Lamp',status:'unknown',current:null,target:{state:'on',color_mode:'onoff'}}]}})});assert.equal(await unknown.request('preview',{entity:unknown.scene}),null);assert(!unknown.f.events.includes(ns+'confirm'));unknown.scope.retireBorrowed();});

test('current owning artwork exact stock same-entity proxy grammar, no external/foreign/alternate path or query',async()=>{
 const {f}=await extraScope(),id='media_player.fixture',path='/api/media_player_proxy/'+id;
 const check=value=>{f.sandbox.artEntity=id;f.sandbox.artPicture=value;return vm.runInNewContext('owningMediaArtwork(artEntity,artPicture)',f.sandbox);};
 for(const value of [path,path+'?cache=track1',path+'?token=fixture-only&cache=track1'])assert.equal(check(value),value);
 for(const value of [null,{},'https://ha.example.invalid'+path,'https://foreign.example'+path,'//ha.example.invalid'+path,'/api/media_player_proxy/media_player.foreign?cache=a',path+'/browse_media/music/a',path+'#x',path+'?cache=a&cache=b',path+'?token=a&forged=b',path+'?cache=%0a',path+'?token=',path+'?token='+('x'.repeat(513)),path+'?cache=a b',path+'?cache=x\\y','/api/media_player_proxy/../media_player.fixture?cache=a'])assert.equal(check(value),null);
 f.assertPassive();
});
test('current owning same-entity cover uses shared selected local delivery, stable image and controls, sticky error and withdrawal',async()=>{
 const {f,scope,mount}=await extraScope(),id='media_player.fixture',path='/api/media_player_proxy/'+id,initial=f.root.hass.states[id];
 const update=(patch={})=>{const sample=f.root.hass.states[id];f.root.hass.states[id]={...sample,attributes:{...sample.attributes,...patch}};};
 update({entity_picture:path+'?cache=track1',media_title:'Fixture Titel'});
 const card=mount(id);assert(card);const controls=card.children[0],pause=()=>controls.children.find(x=>x.textContent==='Pause'),pane=()=>card.children.find(x=>Object.hasOwn(x.attrs,'data-ps-owning-media-presentation')),img=()=>pane()?.children.find(x=>x.tag==='img');const before=f.events.length;
 assert(pane());assert.equal(img(),undefined,'not before attached owning delivery');const oldPause=pause();f.tick();const first=img();assert(first);assert.equal(first.src,origin+path+'?cache=track1');assert.equal(first.alt,'Albumcover');assert.equal(first.referrerPolicy,'no-referrer');assert.equal(first.loading,'lazy');assert.equal(pause(),oldPause);assert.equal(f.timers().starts,1);
 for(let n=0;n<20;n++){update();f.tick();assert.equal(img(),first);assert.equal(pause(),oldPause);}assert.equal(f.events.length,before);
 update({media_title:'Neuer Titel'});f.tick();assert(img()&&img()!==first);const second=img();assert.equal(pause(),oldPause);
 update({entity_picture:'/api/media_player_proxy/media_player.foreign?cache=track1'});f.tick();assert.equal(img(),undefined);assert.equal(pane().children[0].textContent,'Albumcover nicht verfügbar');
 let getterCalls=0;const badAttrs={...f.root.hass.states[id].attributes};Object.defineProperty(badAttrs,'entity_picture',{enumerable:true,get(){getterCalls++;return path;}});f.root.hass.states[id]={...f.root.hass.states[id],attributes:badAttrs};f.tick();assert.equal(getterCalls,0);assert.equal(img(),undefined);
 f.root.hass.states[id]={...initial,attributes:{...initial.attributes,entity_picture:path+'?cache=track2',media_title:'Neuer Titel'}};f.tick();const third=img();assert(third&&third!==second);third.onerror();assert.equal(img(),undefined);assert.equal(pane().children[0].textContent,'Albumcover nicht verfügbar');for(let n=0;n<4;n++){update();f.tick();assert.equal(img(),undefined,'same failed key never retries');}
 update({entity_picture:path+'?cache=track3'});f.tick();const fourth=img();assert(fourth);assert.equal(fourth.src,origin+path+'?cache=track3');
 f.root.hass.states[id]={...f.root.hass.states[id],state:'off'};f.tick();assert.equal(img(),undefined);assert.equal(pane().hidden,true);
 f.root.hass.states[id]={...initial,attributes:{...initial.attributes,entity_picture:path+'?cache=track3',media_title:'Neuer Titel'}};f.tick();assert(img()&&img()!==fourth);
 f.watches[0].callback({});f.tick();assert.equal(img(),undefined);assert.equal(pane().hidden,true);assert.equal(f.timers().active,0);update();f.tick();assert.equal(img(),undefined);assert.equal(f.events.length,before);scope.retireBorrowed();f.assertPassive();
});

const catalogEntity='scene.fixture_saved';
async function catalogScope(enabled=true,reply){const selected={zone:'Fixture',presence:'on',members:[{entity,name:'Lamp'}],scenes:[],sensors:{items:[],truncated:false},managed_scene_catalog:enabled};const f=await sceneReadScope({selected,sceneReadReply:reply??(()=>({schema:'pilotsuite/managed-scene-catalog/1',authorized:true,actor,anchor,status:'available',rows:[{zone:anchor,uid:sceneUid,entity:catalogEntity,name:'Fixture Saved'}]}))});f.f.root.hass.entities[catalogEntity]={entity_id:catalogEntity,platform:'pilotsuite_single_action',unique_id:sceneUid};f.f.root.hass.states[catalogEntity]={entity_id:catalogEntity,state:'unknown',attributes:{}};return f;}
test('enrolled owning saved scene catalog explicit exact current actor/zone rows, no new state/control/Original grant',async()=>{const {f,scope,request}=await catalogScope(),before=f.events.length,result=await request('catalog');assert.deepEqual(plain(result),{schema:'pilotsuite/managed-scene-catalog/1',authorized:true,actor,anchor,status:'available',rows:[{zone:anchor,uid:sceneUid,entity:catalogEntity,name:'Fixture Saved'}]});assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'managed_scene_catalog:'+anchor]);assert.equal(f.watches.length,4);assert.equal(scope.states[catalogEntity],undefined);assert.equal(scope.mountBorrowedStockControl({anchor,entity:catalogEntity,name:'Fixture Saved',isCurrent:()=>true}),null);assert.equal(await scope.verifyZoneDetails({anchor,entity:catalogEntity,isCurrent:()=>true}),false);await assert.rejects(scope.callWS({type:ns+'managed_scene_catalog',anchor}));scope.retireBorrowed();assert.equal(await request('catalog'),null);f.assertPassive();});
test('saved scene catalog unoffered/mismatched actor or foreign platform/UID/duplicate rows denied with no hidden access',async()=>{const denied=await catalogScope(false),before=denied.f.events.length;assert.equal(await denied.request('catalog'),null);assert.equal(denied.f.events.length,before);denied.scope.retireBorrowed();const row={zone:anchor,uid:sceneUid,entity:catalogEntity,name:'Fixture Saved'},body={schema:'pilotsuite/managed-scene-catalog/1',authorized:true,actor,anchor,status:'available',rows:[row]};for(const answer of [{...body,actor:'foreign'},{...body,rows:[row,row]},{...body,rows:[{...row,uid:'pilotsuite_'+'f'.repeat(32)}]},{...body,rows:[{...row,entity:'scene.foreign'}]}]){const {scope,request}=await catalogScope(true,()=>answer);assert.equal(await request('catalog'),null);scope.retireBorrowed();}const changed=await catalogScope();changed.f.root.hass.entities[catalogEntity].platform='homeassistant';assert.equal(await changed.request('catalog'),null);changed.scope.retireBorrowed();});

test('owning selected Brain exact typed camera Original only, completed pair, fresh actor and sticky registry withdrawal',async()=>{
 const id='camera.fixture',foreign='camera.foreign',label='fixture',owner='a'.repeat(32);
 async function cameraScope({ids=[id],bad=false,hold}={}){const selected={zone:'Fixture',presence:'on',visual_id:'registry:'+owner,members:[],sensors:{items:[],truncated:false},device_scope:{cameras:ids}},f=fixture({watch:true,selected,onAttest:hold});f.root.hass.entities[anchor]={entity_id:anchor,platform:'template',hidden:undefined,labels:['habitus_zone',label]};for(const camera of [id,foreign]){f.root.hass.entities[camera]={entity_id:camera,platform:'generic',hidden:undefined,labels:bad?['other']:[label]};f.root.hass.states[camera]={entity_id:camera,state:'idle',attributes:{}};}const scope=await f.run();await scope.callWS({type:ns+'workspace'});enterBrain(f);await scope.callWS({type:ns+'workspace'});const t=scope.beginBorrowedReadScope({route:'brain',anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true});await t.ready;await scope.callWS(brainWorkspace);assert(!scope.canBorrowedBrainOriginal({anchor,entity:id}));await scope.callWS(topologyRequest);return{f,scope,t};}
 const {f,scope}=await cameraScope();const before=f.events.length;assert.equal(scope.canBorrowedBrainOriginal({anchor,entity:id}),true);assert.equal(scope.canBorrowedBrainOriginal({anchor,entity:foreign}),false);assert.equal(await scope.verifyBorrowedBrainOriginal({anchor,entity:foreign,isCurrent:()=>true}),false);assert.equal(f.events.length,before);assert.deepEqual(plain(await scope.verifyBorrowedBrainOriginal({anchor,entity:id,isCurrent:()=>true})),{anchor,entity:id});assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);assert.equal(scope.mountBorrowedStockControl({anchor,entity:id,name:'Camera',isCurrent:()=>true}),null);await assert.rejects(scope.callWS({type:ns+'zone_camera_stream',anchor,entity:id}));f.root.hass.entities[id].labels=['other'];assert(!scope.canBorrowedBrainOriginal({anchor,entity:id}));f.root.hass.entities[id].labels=[label];assert(!scope.canBorrowedBrainOriginal({anchor,entity:id}));f.watches[0].callback({});assert.equal(await scope.verifyBorrowedBrainOriginal({anchor,entity:id,isCurrent:()=>true}),false);await settle();assert.equal(f.stops.length,4);f.assertPassive();
 for(const opts of [{ids:[id,id]},{ids:[]},{bad:true}]){const x=await cameraScope(opts);assert(!x.scope.canBorrowedBrainOriginal({anchor,entity:id}));x.scope.retireBorrowed();x.f.assertPassive();}
});

test('owning Habitus existing timer choice shares exact settings ticket and never admits generic State or action',async()=>{
 const id='timer.existing',proof={anchor,entity:id,registry_id:'c'.repeat(32),owner_registry_id:'a'.repeat(32),area_id:'fixture',label_id:'fixture'};
 const observation={schema:'pilotsuite/passive-original-timers/1',anchor,items:[{entity:id,name:'Original Timer',state:'idle'}],truncated:false};
 for(const bad of [false,true]){const data={zone:'Fixture',presence:'on',members:[],existing_timer_observation:observation,existing_timer_identities:{schema:'pilotsuite/passive-timer-identities/1',anchor,items:[proof],truncated:false}};
 const f=fixture({watch:true,selected:data}),facade=await f.run();await facade.callWS({type:ns+'workspace'});enterHabitusSettings(f);f.root.hass.entities[anchor]={entity_id:anchor,id:proof.owner_registry_id,platform:'fixture',area_id:'fixture',labels:['fixture','habitus_zone']};f.root.hass.entities[id]={entity_id:id,id:proof.registry_id,platform:'timer',area_id:'fixture',labels:['fixture']};f.root.hass.states[id]={entity_id:id,state:bad?'active':'idle',attributes:{}};
 const req={type:ns+'workspace',anchor,include_existing_timers:true};await assert.rejects(facade.callWS(req));const t=facade.beginBorrowedReadScope({route:'settings',anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true});assert(t);assert.equal(await t.ready,true);
 const start=f.events.length,result=await facade.callWS(req);assert.deepEqual(plain(result.existing_timer_observation??null),bad?null:observation);assert.equal(result.existing_timer_identities,undefined);assert.equal(facade.states[id],undefined);assert.deepEqual(f.events.slice(start),['attest','auth/current_user',ns+'workspace:'+anchor]);assert.equal(f.watches.length,4);assert.equal(await facade.verifyZoneDetails({anchor,entity:id,isCurrent:()=>true}),false);await assert.rejects(facade.callWS(req));facade.retireBorrowed();await settle();assert.equal(f.stops.length,4);f.assertPassive();}
});
test('owning Habitus empty existing timer receipt still requires exact empty identity envelope',async()=>{for(const bad of [false,true]){const data={zone:'Fixture',presence:'on',members:[],existing_timer_observation:{schema:'pilotsuite/passive-original-timers/1',anchor,items:[],truncated:false},existing_timer_identities:{schema:bad?'foreign':'pilotsuite/passive-timer-identities/1',anchor,items:[],truncated:false}};const f=fixture({watch:true,selected:data}),facade=await f.run();enterHabitusSettings(f);const t=facade.beginBorrowedReadScope({route:'settings',anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true});assert(t);assert.equal(await t.ready,true);const result=await facade.callWS({type:ns+'workspace',anchor,include_existing_timers:true});assert.deepEqual(plain(result.existing_timer_observation??null),bad?null:data.existing_timer_observation);facade.retireBorrowed();await settle();assert.equal(f.stops.length,4);f.assertPassive();}});
test('owning Habitus existing timer independently validates both passive stock registry rows',async()=>{
 const id='timer.existing',proof={anchor,entity:id,registry_id:'c'.repeat(32),owner_registry_id:'a'.repeat(32),area_id:'fixture',label_id:'fixture'},report={schema:'pilotsuite/passive-original-timers/1',anchor,items:[{entity:id,name:'Original Timer',state:'idle'}],truncated:false};
 for(const rowName of ['owner','timer'])for(const [mode,valid] of [['normal',true],['hiddenAccessor',false],['hiddenTrue',false],['hidden',false],['inheritedHidden',false],['hiddenNonenumerable',false],['area',false],['label',false],['duplicate',false],['category',false],['categoryAccessor',false],['inheritedCategory',false],['categoryNonenumerable',false]]){
 const data={zone:'Fixture',presence:'on',members:[],existing_timer_observation:report,existing_timer_identities:{schema:'pilotsuite/passive-timer-identities/1',anchor,items:[proof],truncated:false}};
 const f=fixture({watch:true,selected:data}),facade=await f.run();enterHabitusSettings(f);const owner={entity_id:anchor,id:proof.owner_registry_id,platform:'template',area_id:'fixture',labels:['fixture','habitus_zone'],hidden:undefined,entity_category:undefined},timer={entity_id:id,id:proof.registry_id,platform:'timer',area_id:'fixture',labels:['fixture'],hidden:undefined,entity_category:undefined};
 const row=rowName==='owner'?owner:timer;let accessed=0;
 if(mode==='hiddenAccessor')Object.defineProperty(row,'hidden',{enumerable:true,get(){accessed++;throw Error('must not inspect')}});if(mode==='hiddenTrue')row.hidden=true;if(mode==='hidden')row.hidden_by='user';if(mode==='inheritedHidden'){delete row.hidden;Object.setPrototypeOf(row,{hidden:undefined});}if(mode==='hiddenNonenumerable')Object.defineProperty(row,'hidden',{enumerable:false,value:undefined});if(mode==='area')row.area_id='other';if(mode==='label')row.labels=[];if(mode==='duplicate')row.labels.push('fixture');if(mode==='category')row.entity_category='diagnostic';if(mode==='categoryAccessor')Object.defineProperty(row,'entity_category',{enumerable:true,get(){accessed++;throw Error('must not inspect')}});if(mode==='inheritedCategory'){delete row.entity_category;Object.setPrototypeOf(row,{entity_category:undefined});}if(mode==='categoryNonenumerable')Object.defineProperty(row,'entity_category',{enumerable:false,value:undefined});
 f.root.hass.entities[anchor]=owner;f.root.hass.entities[id]=timer;f.root.hass.states[id]={entity_id:id,state:'idle',attributes:{}};
 const ticket=facade.beginBorrowedReadScope({route:'settings',anchor,seq:f.sandbox.nativePanel.seq,isCurrent:()=>true});assert(ticket);assert.equal(await ticket.ready,true);const before=f.events.length,result=await facade.callWS({type:ns+'workspace',anchor,include_existing_timers:true});assert.deepEqual(plain(result.existing_timer_observation??null),valid?report:null,rowName+' '+mode);assert.equal(accessed,0);assert.equal(facade.states[id],undefined);assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'workspace:'+anchor]);facade.retireBorrowed();await settle();assert.equal(f.stops.length,4);f.assertPassive();}
});

test('owning house presence-only receipt shares current overview lease not a separate read',async()=>{
 const f=fixture({watch:true,optical:true,housePresence:true});f.sandbox.nativePanel=null;const facade=await f.run();f.sandbox.nativePanel={anchor:null,seq:1};const data=await facade.callWS({type:ns+'workspace'});let receipt,retired=0;
 assert(facade.registerBorrowedOverviewRead({seq:1,data,isCurrent:()=>true,onReady:r=>receipt=r,onRetire:()=>retired++}));assert.equal(receipt.presence.present,1);assert.equal(receipt.samplePresence(anchor).state,'on');assert.equal(receipt.samplePresence('binary_sensor.foreign'),null);
 let changed=0;assert(receipt.watchState(()=>{changed++;return true;},()=>{}));assert.equal(f.timers().active,1);f.tick();f.root.hass.states[anchor]={...f.root.hass.states[anchor],state:'off'};f.tick();assert.equal(receipt.samplePresence(anchor).state,'off');assert.equal(changed,2);
 f.root.hass.states[anchor]={...f.root.hass.states[anchor],attributes:{device_class:'motion'}};f.tick();assert.equal(receipt.samplePresence(anchor),null);assert(receipt.presenceCurrent());
 f.root.hass.states[anchor]={...f.root.hass.states[anchor],attributes:{device_class:'occupancy',restored:0}};f.tick();assert.equal(receipt.samplePresence(anchor),null);
 assert.equal(f.events.length,4);f.watches[0].callback({});assert.equal(retired,1);assert.equal(receipt.presenceCurrent(),false);assert.equal(f.timers().active,0);await settle();assert.equal(f.stops.length,4);f.assertPassive();
 for(const badPresence of [z=>z.presence_observation.present=2,z=>z.zones[0].visual_id='registry:'+'b'.repeat(32),z=>z.zones[0].state='bad',(_z,e)=>delete e[anchor].labels,(_z,e)=>e[anchor].labels.push('habitus_zone')]){const x=fixture({watch:true,optical:true,housePresence:true,badPresence});x.sandbox.nativePanel=null;const f2=await x.run();x.sandbox.nativePanel={anchor:null,seq:1};const rows=await f2.callWS({type:ns+'workspace'});let mounted=0;assert.equal(f2.registerBorrowedOverviewRead({seq:1,data:rows,isCurrent:()=>true,onReady:r=>mounted++,onRetire(){}}),false);assert.equal(mounted,0);await settle();assert.equal(x.stops.length,4);x.assertPassive();}
});

test('owning house presence mixed with metrics keeps same one observer and malformed optional presence independent',async()=>{
 for(const bad of [false,true]){const f=fixture({watch:true,optical:true,housePresence:'mixed',badPresence:bad?z=>z.presence_observation.unknown=2:undefined});f.sandbox.nativePanel=null;const facade=await f.run();f.sandbox.nativePanel={anchor:null,seq:1};const data=await facade.callWS({type:ns+'workspace'});let receipt;assert(facade.registerBorrowedOverviewRead({seq:1,data,isCurrent:()=>true,onReady:r=>receipt=r,onRetire(){}}));
 const d=data.zones[0].light_summary[0];assert.equal(receipt.sample(anchor,d).state,'0');assert.equal(receipt.presenceCurrent(),!bad);assert.equal(receipt.samplePresence(anchor)?.state,bad?undefined:'on');let changes=0;assert(receipt.watchState(()=>{changes++;return true;},()=>{}));assert.equal(f.timers().active,1);f.tick();f.root.hass.states[d.entity]={...f.root.hass.states[d.entity],state:'42'};f.tick();assert.equal(receipt.sample(anchor,d).state,'42');assert.equal(changes,2);assert.equal(f.watches.length,4);assert.equal(f.events.length,4);facade.retireBorrowed();await settle();assert.equal(f.stops.length,4);f.assertPassive();}
});

test('direct assigned ordinary switch remains passive Original without action eligibility or presence',async()=>{
 const id='switch.direct_original',direct='switch.outlet',rid='b'.repeat(32),label='fixture',row={entity:id,registry_id:rid,name:'Direct Original',relation:'assignment'};
 for(const presence of ['on','unknown']){
  const members=presence==='on'?[{entity:direct,name:'Outlet'}]:[];
  const items=[row,...(members.length?[{entity:direct,registry_id:'c'.repeat(32),name:'Outlet',relation:'assignment'}]:[])];
  const selected={zone:'Fixture',presence,visual_id:'registry:'+'a'.repeat(32),members,sensors:{items:[],truncated:false},label_membership:{truncated:false,items:items.map(r=>({entity:r.entity,label_ids:[label],relation:'assignment'}))},original_inventory:{schema:'pilotsuite/workspace-originals/1',anchor,truncated:false,items}};
  const f=fixture({watch:true,selected});f.root.hass.entities[anchor]={entity_id:anchor,platform:'template',labels:['habitus_zone',label]};f.root.hass.entities[id]={entity_id:id,platform:'fixture',labels:[label]};f.root.hass.states[id]={entity_id:id,state:'off',attributes:{}};f.root.hass.entities[direct]={entity_id:direct,platform:'fixture',labels:[label]};f.root.hass.states[direct]={entity_id:direct,state:'on',attributes:{device_class:'outlet'}};
  const facade=await f.run();await facade.callWS({type:ns+'workspace'});const data=await facade.callWS({type:ns+'workspace',anchor});
  assert.deepEqual(plain(facade.borrowedPassiveOriginals({anchor,seq:1,data})),[{entity:id,name:'Direct Original',relation:'assignment'}]);assert.equal(facade.states[id],undefined);assert.equal(facade.mountBorrowedStockControl({anchor,entity:id,name:'Direct Original',isCurrent:()=>true}),null);assert.equal(await facade.verifyZoneDetails({anchor,entity:id,isCurrent:()=>true}),false);
  assert.equal(await facade.verifyBorrowedPassiveOriginal({anchor,entity:'switch.foreign',isCurrent:()=>true}),false);assert.equal(await facade.verifyBorrowedPassiveOriginal({anchor,entity:direct,isCurrent:()=>true}),false);
  const before=f.events.length;assert.deepEqual(plain(await facade.verifyBorrowedPassiveOriginal({anchor,entity:id,isCurrent:()=>true})),{anchor,entity:id});assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);
  f.root.hass.entities[id].labels=['foreign'];assert.equal(await facade.verifyBorrowedPassiveOriginal({anchor,entity:id,isCurrent:()=>true}),false);f.root.hass.entities[id].labels=[label];assert.deepEqual(plain(facade.borrowedPassiveOriginals({anchor,seq:1,data})),[]);f.watches[0].callback({});assert.equal(await facade.verifyBorrowedPassiveOriginal({anchor,entity:id,isCurrent:()=>true}),false);assert.equal(f.events.length,before+2);await settle();assert.equal(f.stops.length,4);f.assertPassive();
 }
});

test('owning sidebar scenes and rules use the already scoped workspace lease, not an unavailable or generic transport',async()=>{
 for(const route of ['native-rules','native-scenes']){
  const f=fixture({watch:true}),scope=await f.run(),p=f.sandbox.nativePanel;
  assert.equal(vm.runInNewContext('borrowedReadRoutes.has("'+route+'")',f.sandbox),true);
  f.sandbox.view=route;p.isConnected=true;p.nativeView='rules';p.nativeSection=route==='native-scenes'?'scenes':'rules';p.rulesAnchor=anchor;p.seq++;
  await scope.callWS({type:ns+'workspace'});
  const before=f.events.length;
  assert.equal((await scope.callWS({type:ns+'workspace',anchor})).zone,'Fixture');
  assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'workspace:'+anchor]);
  assert.equal(f.watches.length,4);
  let retired=0;assert.equal(scope.registerBorrowedBinarySnapshot({anchor,seq:p.seq,isCurrent:()=>true,onReady(){},onRetire(){retired++;}}),true);
  assert.equal(scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),null);
  assert.equal(await scope.verifyZoneDetails({anchor,entity,isCurrent:()=>true}),false);
  for(const req of [{type:ns+'brain_topology',anchor},{type:ns+'workspace',anchor,include_rule_parameters:true},{type:'call_service'},{type:ns+'workspace',anchor:'binary_sensor.foreign'}])await assert.rejects(scope.callWS(req));
  p.nativeSection=route==='native-scenes'?'rules':'scenes';
  assert.equal(scope.states[entity],undefined);assert.equal(retired,1);await settle();assert.equal(f.stops.length,4);f.assertPassive();
 }
});
test('pending owning selected scene reply cannot attach to switched rules section',async()=>{
 let entered,release;const waiting=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok);
 const f=fixture({watch:true,onSend:async(_,r)=>{if(r.anchor){entered();await gate;}}}),scope=await f.run(),p=f.sandbox.nativePanel;
 f.sandbox.view='native-scenes';p.isConnected=true;p.nativeView='rules';p.nativeSection='scenes';p.rulesAnchor=anchor;p.seq++;
 await scope.callWS({type:ns+'workspace'});
 const request=scope.callWS({type:ns+'workspace',anchor});const settled=assert.rejects(request);
 await Promise.race([waiting,settled]);p.nativeSection='rules';f.sandbox.view='native-rules';p.seq++;release();await settled;
 assert.equal(scope.states[entity],undefined);assert.equal(scope.registerBorrowedBinarySnapshot({anchor,seq:p.seq,isCurrent:()=>true,onReady(){},onRetire(){}}),false);
});
test('owning scenes route reuses explicit typed catalog and closes it from rules; no report/other controls',async()=>{
 const selected={zone:'Fixture',presence:'on',members:[{entity,name:'Lamp'}],scenes:[],managed_scene_catalog:true};
 const f=fixture({watch:true,selected,sceneReadReply:()=>({schema:'pilotsuite/managed-scene-catalog/1',authorized:true,actor,anchor,status:'available',rows:[]})}),scope=await f.run(),p=f.sandbox.nativePanel;
 f.sandbox.view='native-scenes';p.isConnected=true;p.nativeView='rules';p.nativeSection='scenes';p.rulesAnchor=anchor;p.seq++;
 const data=await scope.callWS({type:ns+'workspace',anchor});
 assert.equal(scope.registerBorrowedBinarySnapshot({anchor,seq:p.seq,data,isCurrent:()=>true,onReady(){},onRetire(){}}),false);
 const before=f.events.length;
 const req={kind:'catalog',anchor,seq:p.seq,isCurrent:()=>true};
 assert.equal((await scope.readBorrowedScene(req)).status,'available');
 assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'managed_scene_catalog:'+anchor]);
 f.sandbox.view='native-rules';p.nativeSection='rules';p.seq++;
 await scope.callWS({type:ns+'workspace',anchor});
 assert.equal(await scope.readBorrowedScene({...req,seq:p.seq}),null);
 assert.equal(scope.states[entity],undefined);
 assert.equal(scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),null);
 f.assertPassive();scope.retireBorrowed();
});

test('search-only cold overview retains one existing receipt and retires exact search authority',async()=>{
 const f=fixture({watch:true,optical:true,searchOverview:'only'});f.sandbox.nativePanel=null;const facade=await f.run();assert(facade);assert(!facade.panelContract.initialZones[0].search_lights);f.sandbox.nativePanel={anchor:null,seq:1};
 const data=await facade.callWS({type:ns+'workspace'});let receipt,retired=0;assert(facade.registerBorrowedOverviewRead({seq:1,data,isCurrent:()=>true,onReady:r=>receipt=r,onRetire:()=>retired++}));
 const row=data.zones[0],light=row.search_lights[0];assert(receipt.canSearch(anchor,light));assert.equal(receipt.canSearch(anchor,{...light}),false);assert.equal(receipt.canSearch('binary_sensor.foreign',light),false);
 f.watches[0].callback({});assert.equal(receipt.canSearch(anchor,light),false);await settle();assert.equal(retired,1);assert.equal(f.stops.length,4);assert.deepEqual(f.events,['attest','auth/current_user',ns+'workspace_diagnostics',ns+'workspace:optical']);f.assertPassive();
});
test('held cold search receipt revoked before reply strips all search names and partial status',async()=>{
 let entered,release;const pending=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok),f=fixture({watch:true,optical:true,searchOverview:'history',climateOverview:'mixed',onSend:async(_,r)=>{if(r.include_overview_light_summary){entered();await gate;}}});f.sandbox.nativePanel=null;const work=f.run();await pending;f.watches[0].callback({});release();const facade=await work;f.sandbox.nativePanel={anchor:null,seq:1};const data=await facade.callWS({type:ns+'workspace'});
 for(const key of ['search_lights','search_history','search_cards_partial','light_summary','climate_summary'])assert(!Object.hasOwn(data.zones[0],key));
 assert.equal(f.events.filter(x=>x===ns+'workspace:optical').length,1);assert.equal(f.events.filter(x=>x===ns+'workspace').length,0);f.assertPassive();
});
test('explicit search history is exact climate descriptor only; tampering or fallback cannot gain search authority',async()=>{
 const f=fixture({watch:true,optical:true,searchOverview:'history',climateOverview:'mixed'});f.sandbox.nativePanel=null;const facade=await f.run();f.sandbox.nativePanel={anchor:null,seq:1};const data=await facade.callWS({type:ns+'workspace'});let receipt;assert(facade.registerBorrowedOverviewRead({seq:1,data,isCurrent:()=>true,onReady:r=>receipt=r,onRetire(){}}));const row=data.zones[0],history=row.search_history[0];assert(receipt.canSearch(anchor,history));history.unit='K';assert.equal(receipt.canSearch(anchor,history),false);assert.equal(facade.states[history.entity],undefined);facade.retireBorrowed();f.assertPassive();
 const x=fixture({watch:true,optical:true,searchOverview:'history',climateOverview:'mixed',badClimate:z=>{z.climate_summary[0].reading_origin='unique_assigned_climate';}});x.sandbox.nativePanel=null;const fall=await x.run();x.sandbox.nativePanel={anchor:null,seq:1};const fallData=await fall.callWS({type:ns+'workspace'});let r;assert(fall.registerBorrowedOverviewRead({seq:1,data:fallData,isCurrent:()=>true,onReady:v=>r=v,onRetire(){}}));assert.equal(r.canSearch(anchor,fallData.zones[0].search_history[0]),false);assert(r.canSearch(anchor,fallData.zones[0].search_lights[0]));fall.retireBorrowed();x.assertPassive();
});

test('search-only owner replacement, changed roster or exact visual identity retires before registry event',async()=>{
 for(const change of [
   (f,data)=>{f.root.hass.entities[anchor]={...f.root.hass.entities[anchor]};},
   (_f,data)=>{data.zones=[{...data.zones[0]}];},
   (_f,data)=>{data.zones[0]={...data.zones[0]};},
   (_f,data)=>{data.zones[0].visual_id='registry:'+'f'.repeat(32);},
   (_f,data)=>{data.zones[0].name='Different owner';}
 ]){
  const f=fixture({watch:true,optical:true,searchOverview:'only'});f.sandbox.nativePanel=null;const facade=await f.run();f.sandbox.nativePanel={anchor:null,seq:1};const data=await facade.callWS({type:ns+'workspace'});let receipt;assert(facade.registerBorrowedOverviewRead({seq:1,data,isCurrent:()=>true,onReady:r=>receipt=r,onRetire(){}}));const light=data.zones[0].search_lights[0];assert(receipt.canSearch(anchor,light));change(f,data);assert.equal(receipt.canSearch(anchor,light),false);facade.retireBorrowed();f.assertPassive();
 }
});

const retiredNativeDescriptor=()=>({component_name:'custom',url_path:'pilotsuite-zone',config:{pilotsuite_workspace_retired:true,_panel_custom:{name:'ps-native-workspace-retired',module_url:'/pilotsuite-single-action/workspace-retired-v1.js'}}});
test('current real retired native workspace marker denies stale borrowed admission and held stock direct send without changing ordinary host authority',async()=>{
 const denied=fixture({watch:true});denied.root.hass.panels['pilotsuite-zone']=retiredNativeDescriptor();
 assert.equal(await denied.run(),null);assert.deepEqual(denied.events,[]);denied.assertPassive();
 let release,hold=false;const gate=new Promise(ok=>release=ok),f=fixture({watch:true,onAttest:()=>hold?gate:undefined}),scope=await f.run();
 await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});f.root.hass.states[entity].attributes={};
 const control=scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(control);
 const originalRegistry=f.root.hass.entities,originalActor=f.root.hass.user.id;
 hold=true;control.children[0].children[0].click();await settle();
 f.root.hass.panels={...f.root.hass.panels,'pilotsuite-zone':retiredNativeDescriptor()};
 release();await settle();assert.equal(scope.connection.connected,false);assert.equal(f.root.hass.entities,originalRegistry);assert.equal(f.root.hass.user.id,originalActor);
 assert(!f.events.some(x=>Array.isArray(x)&&x[0]==='service'));assert.equal(scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true}),null);
 // The explicit real native retirement marker denies stale native Originals
 // and return paths too; ordinary App installs without that marker still
 // use their existing real HA session. The old borrowed scope stays retired.
 assert.equal(vm.runInNewContext('borrowedHost()',f.sandbox),null);
 delete f.root.hass.panels['pilotsuite-zone'];assert(vm.runInNewContext('borrowedHost()',f.sandbox));assert.equal(scope.connection.connected,false);await assert.rejects(scope.callWS({type:ns+'workspace'}));f.assertPassive();
});


test('exact owned retirement marker blocks old direct Original click and saved utility reentry; ordinary absent or active native descriptor still permits host',async()=>{
 const f=fixture(),scope=await f.run();assert(scope);
 const owner=vm.runInNewContext('borrowedHost()',f.sandbox);assert(owner);
 for(const descriptor of [{component_name:'custom',url_path:'pilotsuite-zone',config:{pilotsuite_control_protocol:3}},{component_name:'custom',url_path:'pilotsuite-zone'},{...retiredNativeDescriptor(),config:{pilotsuite_workspace_retired:true,_panel_custom:{name:'unrelated',module_url:'/wrong'}}}]){f.root.hass.panels['pilotsuite-zone']=descriptor;assert(vm.runInNewContext('borrowedHost()',f.sandbox));}
 const control=vm.runInNewContext("directAppOverview=true;view='cockpit';directOriginalButton('light.fixture','Lamp');",f.sandbox);assert(control);
 f.root.hass.panels['pilotsuite-zone']=retiredNativeDescriptor();const before=f.events.length;
 control.children[0].click();await settle();assert.equal(f.events.length,before);assert.equal(vm.runInNewContext('borrowedHost()',f.sandbox),null);
 const reopen=[];Object.assign(f.sandbox,{view:'native-zones',nativeFacade:null,nativeConnecting:null,borrowedAttempted:true,closeChatLocalStyx(){},syncNativeRender(){},openNativeView(...a){reopen.push(a)},nativeRoutes:{'native-zones':'zones'},appUtility:{inFlow:false,dialog:{close(){},remove(){}},borrowedReturn:{route:'native-zones',basis:owner,location:{anchor}}}});
 const a=src.indexOf(' function closeAppUtility('),b=src.indexOf(' function returnFromAppUtility(',a);assert(a>=0&&b>a);
 vm.runInNewContext(src.slice(a,b)+';closeAppUtility();',f.sandbox);assert.deepEqual(reopen,[]);assert.equal(f.sandbox.borrowedAttempted,true);
 scope.retireBorrowed();f.assertPassive();
});
test('held direct Original attestation is rechecked at observed real retirement before current user or dialog',async()=>{
 let release,hold=false;const gate=new Promise(ok=>release=ok),f=fixture({onAttest:()=>hold?gate:undefined}),scope=await f.run();assert(scope);
 const control=vm.runInNewContext("directAppOverview=true;view='cockpit';directOriginalButton('light.fixture','Lamp');",f.sandbox);assert(control);
 const before=f.events.length;hold=true;control.children[0].click();await settle();assert.deepEqual(f.events.slice(before),['attest']);
 f.root.hass.panels['pilotsuite-zone']=retiredNativeDescriptor();release();await settle();assert.deepEqual(f.events.slice(before),['attest']);
 assert.equal(vm.runInNewContext('borrowedHost()',f.sandbox),null);scope.retireBorrowed();f.assertPassive();
});


async function configOwnedControl(flags={}){
 const f=fixture({watch:true,nativeEntry:true,retirementGuard:true,...flags}),scope=await f.run();assert(scope);assert.equal(scope.panelContract.nativeEntry,true);
 await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});f.root.hass.states[entity].attributes={};
 const control=scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(control);return {f,scope,control};
}
test('config-entry owning stock direct control requires one existing exact active native liveness read before service',async()=>{
 const {f,scope,control}=await configOwnedControl(),before=f.events.length;
 control.children[0].children[0].click();await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',ns+'workspace_diagnostics',['service','light','turn_off',{entity_id:entity}]]);scope.retireBorrowed();f.assertPassive();
});
test('already adopted config-entry scope denies missing or foreign native descriptor before any new stock action and stays retired',async()=>{
 for(const kind of ['missing','foreign']){
  const {f,scope,control}=await configOwnedControl(),old=f.root.hass.panels['pilotsuite-zone'],before=f.events.length;
  if(kind==='missing')delete f.root.hass.panels['pilotsuite-zone'];else f.root.hass.panels['pilotsuite-zone']={...old,config:{...old.config,_panel_custom:{...old.config._panel_custom,module_url:'/foreign'}}};
  control.children[0].children[0].click();await settle();assert.equal(f.events.length,before);assert.equal(scope.connection.connected,false);f.root.hass.panels['pilotsuite-zone']=old;
  assert.equal(scope.connection.connected,false);assert(vm.runInNewContext('borrowedHost()',f.sandbox));f.assertPassive();
 }
});
test('failed marker replacement with unchanged native descriptor cannot use previously admitted stock control after source revocation',async()=>{
 let revoked=false;const {f,scope,control}=await configOwnedControl({onSend:(_,r)=>{if(revoked&&r.type===ns+'workspace_diagnostics')throw Error('unavailable');}});
 const descriptor=f.root.hass.panels['pilotsuite-zone'],actorBefore=f.root.hass.user.id,registry=f.root.hass.entities,before=f.events.length;revoked=true;
 control.children[0].children[0].click();await settle();assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'workspace_diagnostics']);assert.equal(scope.connection.connected,false);assert.equal(f.root.hass.panels['pilotsuite-zone'],descriptor);assert.equal(f.root.hass.user.id,actorBefore);assert.equal(f.root.hass.entities,registry);assert(!f.events.some(x=>Array.isArray(x)&&x[0]==='service'));f.assertPassive();
});
test('held config-entry native liveness reply cannot submit on subsequently changed scope or observed retirement',async()=>{
 for(const kind of ['scope','descriptor','marker']){
  let hold=false,release,entered;const pending=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok),{f,scope,control}=await configOwnedControl({onSend:async(_,r)=>{if(hold&&r.type===ns+'workspace_diagnostics'){entered();await gate;}}});
  hold=true;control.children[0].children[0].click();await pending;
  if(kind==='scope')f.sandbox.nativePanel.seq++;if(kind==='descriptor')delete f.root.hass.panels['pilotsuite-zone'];if(kind==='marker')f.root.hass.panels['pilotsuite-zone']=retiredNativeDescriptor();
  release();await settle();assert(!f.events.some(x=>Array.isArray(x)&&x[0]==='service'));scope.retireBorrowed();f.assertPassive();
 }
});


test('config-entry with staged retirement capability absent keeps ordinary existing control wire contract unchanged',async()=>{
 const f=fixture({watch:true,nativeEntry:true}),scope=await f.run();assert(scope);assert.equal(scope.panelContract.nativeEntry,true);
 await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});f.root.hass.states[entity].attributes={};
 const control=scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(control);const before=f.events.length;
 control.children[0].children[0].click();await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','light','turn_off',{entity_id:entity}]]);scope.retireBorrowed();f.assertPassive();
});


test('selected zero-sensor state-only presence feed shares one local timer, exact route and sticky watch retirement',async()=>{
 const ownerId='e'.repeat(32),f=fixture({watch:true,selected:{zone:'Fixture',presence:'on',visual_id:'registry:'+ownerId,members:[{entity,name:'Lamp'}],sensors:{items:[],truncated:false}}}),events=[],args={anchor,seq:1,isCurrent:()=>true,onRetire:()=>events.push('retire')};
 Object.assign(f.root.hass.entities[anchor],{id:ownerId,labels:['habitus_zone','fixture']});const scope=await f.run();
 await scope.callWS({type:ns+'workspace'});const data=await scope.callWS({type:ns+'workspace',anchor});
 assert.equal(scope.registerBorrowedBinarySnapshot({...args,data,onReady(){assert.fail('no report receipt in zero-sensor zone');}}),false);
 f.root.hass.states[anchor]={entity_id:anchor,state:'on',attributes:{}};
 let presence;const before=f.events.length;
 assert.equal(scope.registerBorrowedBinarySnapshot({...args,onReady(receipt,fallback){assert.equal(receipt,null);presence=fallback;assert(presence.current(anchor));assert.equal(presence.current('binary_sensor.foreign'),false);assert(presence.watchState(()=>events.push(scope.states[anchor].state),()=>events.push('stop')));assert.equal(presence.watchState(()=>{},()=>{}),null);}}),true);
 assert.equal(scope.registerBorrowedBinarySnapshot({...args,onReady(){assert.fail('already spent');}}),false);
 f.root.hass.states[entity].attributes={};const stock=scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(stock);
 assert.deepEqual(f.timers(),{starts:1,stops:0,active:1});f.tick();assert.deepEqual(events,['on']);
 f.root.hass.states[anchor]={entity_id:anchor,state:'off',attributes:{}};f.tick();assert.deepEqual(events,['on','off']);
 f.root.hass.states[anchor]={entity_id:anchor,state:'unknown',attributes:{}};f.tick();assert.deepEqual(events,['on','off','unknown']);
 assert.equal(f.events.length,before);assert.equal(f.watches.length,4);f.watches[0].callback({});
 assert.equal(presence.current(anchor),false);assert.equal(presence.watchState(()=>{},()=>{}),null);assert.deepEqual(f.timers(),{starts:1,stops:1,active:0});assert.deepEqual(events,['on','off','unknown','stop','retire']);assert.equal(f.stops.length,4);f.assertPassive();
});

test('selected fallback presence never belongs to scoped scenes/rules or survives anchor registry mutation/ABA',async()=>{
 for(const route of ['native-scenes','native-rules']){
  const f=fixture({watch:true}),host=await f.run(),panel=f.sandbox.nativePanel;
  f.sandbox.view=route;panel.isConnected=true;panel.nativeView='rules';panel.rulesAnchor=anchor;panel.nativeSection=route==='native-scenes'?'scenes':'rules';panel.seq++;
  await host.callWS({type:ns+'workspace'});await host.callWS({type:ns+'workspace',anchor});
  assert.equal(host.registerBorrowedBinarySnapshot({anchor,seq:panel.seq,isCurrent:()=>true,onReady(receipt,fallback){assert.equal(receipt,null);assert.equal(fallback,null);},onRetire(){}}),true);
  assert.deepEqual(f.timers(),{starts:0,stops:0,active:0});host.retireBorrowed();f.assertPassive();
 }
 const ownerId='e'.repeat(32),data={zone:'Fixture',presence:'on',visual_id:'registry:'+ownerId,members:[],sensors:{items:[],truncated:false}};
 const f=fixture({watch:true,selected:data}),row=f.root.hass.entities[anchor];Object.assign(row,{id:ownerId,labels:['habitus_zone','fixture']});
 const host=await f.run();await host.callWS({type:ns+'workspace'});await host.callWS({type:ns+'workspace',anchor});
 let scope,retired=0;assert.equal(host.registerBorrowedBinarySnapshot({anchor,seq:1,isCurrent:()=>true,onReady(_r,p){scope=p;assert(p.watchState(()=>{},()=>retired++));},onRetire(){}}),true);
 row.labels=['foreign'];assert.equal(scope.current(anchor),false);row.labels=['habitus_zone','fixture'];assert.equal(scope.current(anchor),false);
 f.tick();assert.equal(retired,1);assert.deepEqual(f.timers(),{starts:1,stops:1,active:0});host.retireBorrowed();f.assertPassive();
 for(const [selected,mutate] of [[data,r=>r.id='f'.repeat(32)],[data,r=>r.labels=['foreign']],[{...data,visual_id:undefined},()=>{}],[{...data,sensors:{items:[{entity:'sensor.other'}],truncated:false}},()=>{}],[{...data,sensors:{items:[],truncated:true}},()=>{}],[{...data,sensors:{items:[],truncated:undefined}},()=>{}]]){
  const bad=fixture({watch:true,selected});Object.assign(bad.root.hass.entities[anchor],{id:ownerId,labels:['habitus_zone','fixture']});mutate(bad.root.hass.entities[anchor]);
  const facade=await bad.run();await facade.callWS({type:ns+'workspace'});await facade.callWS({type:ns+'workspace',anchor});
  assert.equal(facade.registerBorrowedBinarySnapshot({anchor,seq:1,isCurrent:()=>true,onReady(_r,p){assert.equal(p.current(anchor),false);assert.equal(p.watchState(()=>{},()=>{}),null);},onRetire(){}}),true);
  assert.deepEqual(bad.timers(),{starts:0,stops:0,active:0});facade.retireBorrowed();bad.assertPassive();
 }
});

test('owning ordinary reported switch has exact direct stock toggle each way, no implicit or foreign command',async()=>{
 const id='switch.fixture',{f,scope,mount}=await extraScope();
 f.root.hass.states[id].attributes={device_class:'switch'};
 const before=f.events.length,card=mount(id);assert(card);assert.equal(card.children[0].children.length,1);assert.equal(card.children[0].children[0].textContent,'Einschalten');assert.equal(f.events.length,before);
 card.children[0].children[0].click();await settle();
 assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','switch','turn_on',{entity_id:id}]]);
 f.root.hass.states[id]={entity_id:id,state:'on',attributes:{device_class:'switch'}};f.tick();
 assert.equal(card.children[0].children[0].textContent,'Ausschalten');const after=f.events.length;
 card.children[0].children[0].click();await settle();
 assert.deepEqual(plain(f.events.slice(after)),['attest','auth/current_user',['service','switch','turn_off',{entity_id:id}]]);
 const other='switch.foreign';f.root.hass.states[other]={entity_id:other,state:'off',attributes:{device_class:'switch'}};f.root.hass.entities[other]={entity_id:other,platform:'fixture'};assert.equal(mount(other),null);
 scope.retireBorrowed();f.assertPassive();
});

test('owning ordinary switch exact own class and non-group State; class change while actor held or registry revoke cannot send stale action',async()=>{
 const id='switch.fixture';
 for(const attributes of [{},{device_class:'unknown'},Object.create({device_class:'switch'}),Object.create({device_class:'outlet'}),{device_class:'switch',entity_id:['switch.peer']},{device_class:'switch',restored:true}]){
  const {f,scope,mount}=await extraScope();f.root.hass.states[id].attributes=attributes;assert.equal(mount(id),null);assert(!f.events.some(x=>Array.isArray(x)&&x[0]==='service'));scope.retireBorrowed();
 }
 for(const platform of ['group','template']){
  const {f,scope,mount}=await extraScope();f.root.hass.entities[id].platform=platform;f.root.hass.states[id].attributes={device_class:'switch'};assert.equal(mount(id),null);assert(!f.events.some(x=>Array.isArray(x)&&x[0]==='service'));scope.retireBorrowed();
 }
 for(const revoked of [false,true]){
  let release,hold=false;const gate=new Promise(ok=>release=ok),{f,scope,mount}=await extraScope({onAttest:()=>hold?gate:undefined});
  f.root.hass.states[id].attributes={device_class:'switch'};const card=mount(id);assert(card);const old=card.children[0].children[0];assert(old);
  hold=true;old.click();await settle();if(revoked)f.watches[0].callback({});else f.root.hass.states[id].attributes.device_class='outlet';release();await settle();
  assert(!f.events.some(x=>Array.isArray(x)&&x[0]==='service'));scope.retireBorrowed();f.assertPassive();
 }
});

test('owning admitted media live note callback shares stock local delivery even without parent report feed',async()=>{
 const {f,scope}=await extraScope(),id='media_player.fixture',events=[],before=f.events.length;
 f.root.hass.states[id].attributes.media_title='Vorher';
 const card=scope.mountBorrowedStockControl({anchor,entity:id,name:'TV',isCurrent:()=>true,onMediaState:live=>events.push([live,live?scope.states[id].state:null])});
 assert(card);assert.deepEqual(f.timers(),{starts:1,stops:0,active:1});f.tick();assert.deepEqual(events,[[true,'playing']]);
 f.root.hass.states[id]={...f.root.hass.states[id],state:'standby'};f.tick();assert.deepEqual(events,[[true,'playing'],[true,'standby']]);assert.equal(card.children[0].children.length,0);
 f.root.hass.states[id]={...f.root.hass.states[id],state:'playing',attributes:{...f.root.hass.states[id].attributes,media_title:'Nachher'}};f.tick();assert.deepEqual(events,[[true,'playing'],[true,'standby'],[true,'playing']]);
 assert.equal(f.events.length,before);f.watches[0].callback({});assert.deepEqual(events,[[true,'playing'],[true,'standby'],[true,'playing'],[false,null]]);assert.deepEqual(f.timers(),{starts:1,stops:1,active:0});f.tick();assert.equal(events.length,4);f.assertPassive();
});

// The live status lease is private to the exact admitted member; a lost row
// or observed marker is terminal even without a registry watch event yet.
test('owning live media note exact member witness rejects foreign/ABA and requires fresh selection',async()=>{
 const id='media_player.fixture';
 for(const change of [h=>{h.entities[id]={...h.entities[id],id:'replacement'};},h=>{h.entities[id].labels=['foreign'];},h=>{h.entities[id].platform='sonos';},h=>{h.entities[id].hidden_by='user';},h=>{h.entities={...h.entities};}]){
  const {f,scope}=await extraScope(),h=f.root.hass,registry=h.entities,row=registry[id],save={...row},before=f.events.length;
  const witness=scope.borrowedMediaNoteWitness({anchor,seq:1,entity:id});assert.equal(witness(),true);
  assert.equal(scope.borrowedMediaNoteWitness({anchor,seq:1,entity:'media_player.foreign'}),null);
  assert.equal(scope.borrowedMediaNoteWitness({anchor,seq:2,entity:id}),null);
  change(h);h.states[id]={...h.states[id],attributes:{...h.states[id].attributes,media_title:'Foreign'}};assert.equal(witness(),false);
  h.entities=registry;registry[id]=row;for(const k of Object.keys(row))delete row[k];Object.assign(row,save);assert.equal(witness(),false);
  assert.equal(scope.borrowedMediaNoteWitness({anchor,seq:1,entity:id}),null);assert.equal(f.events.length,before);
  await scope.callWS({type:ns+'workspace',anchor});const fresh=scope.borrowedMediaNoteWitness({anchor,seq:1,entity:id});assert.equal(fresh(),true);assert.equal(witness(),false);scope.retireBorrowed();assert.equal(fresh(),false);f.assertPassive();
 }
});

// Exercise the actual normal navigate/owning-host prelude together, not a
// hand-written equivalent. Only the unrelated DOM presentation is fake.
async function normalSettingsJourney({adopt=true,...flags}={}){
 const options={watch:true,...flags,...(!adopt?{attest:false}:{})},f=fixture(options),scope=await f.run(),calls=[];
 if(!adopt){assert.equal(scope,null);options.attest=true;f.sandbox.nativePanel=null;} // explicit later retry is possible, but no prior admitted lease
 if(adopt){
  assert(scope?.connection.connected);await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});
  f.root.hass.states[entity].attributes={};f.sandbox.nativeFacade=scope;
 }
 let dirtyNow=false;
 const node=()=>({hidden:true,isConnected:true,textContent:'',children:[],focus(){},replaceChildren(...nodes){this.children=nodes;},append(...nodes){this.children.push(...nodes);},querySelectorAll(){return [];}});
 const overview={href:'#ps-native-zones'},status=node(),settingsSection=node(),nativeHost=node();nativeHost.hidden=false;nativeHost.append=child=>{nativeHost.children.push(child);calls.push('neutral');};
 Object.assign(f.sandbox,{view:'native-zones',nativeFacade:scope,nativeConnecting:null,nativeHost,nativeOpenSerial:0,
  stockView:null,nativeRoutes:{'native-zones':'zones','native-brain':'brain'},nativeRulesSection:null,nativeAuthError:null,nativeCloseDetail:null,companionEmbeddedPopupUnavailable:()=>false,companionPopupNotice:'',
  nativeLocation:()=>null,zoneNavOverview:overview,zoneNavStatus:status,zoneNavList:node(),appScopedEditor:()=>false,zoneEditorMenuLink:null,zoneLabelsMenuLink:null,styxNav:null,
  context:node(),cockpit:node(),setup:node(),docs:node(),connectionSection:settingsSection,title:node(),subtitle:node(),
  sidebar:{querySelectorAll:()=>[]},prefs:{},names:{config:'Einstellungen',cockpit:'Habituszonen',documentation:'Dokumentation'},
  canonical:true,operatorPreview:false,productEvidence:false,inventoryRequested:false,
  dirty:()=>dirtyNow,say:text=>{if(text)calls.push(['say',text]);},savePrefs(){},render(){},cancelNativeRecovery(){},updateSceneEditorHandoff(){},clearStockView(){},clearGraphReturn(){},
  markNativeZoneSidebar(){},zoneHistory:()=>({}),history:{replaceState(){}},$:()=>node(),A:(label,next)=>({label,next}),
  openDirectAppOverview:()=>calls.push('fallback'),enableDirectAppOverview:()=>calls.push('fallback-enabled')});
 vm.runInNewContext('borrowedAttempted=true;',f.sandbox);
 const routeStart=src.indexOf(' function markNativeRoute('),routeEnd=src.indexOf(' function route(',routeStart);
 const openStart=src.indexOf(' async function openNativeView('),openEnd=src.indexOf("  const loading=E('p',nativeFacade?",openStart);
 assert(routeStart>0&&routeEnd>routeStart&&openStart>0&&openEnd>openStart);
 vm.runInNewContext(src.slice(routeStart,routeEnd)+'\n'+src.slice(openStart,openEnd)+'\nreturn nativeConnecting??nativeFacade;\n}',f.sandbox);
 if(adopt){
  const a=src.indexOf(' function restoreBorrowedNativeOverview('),b=src.indexOf(' function directOverviewCurrent(',a);
  if(a>=0&&b>a)vm.runInNewContext(src.slice(a,b)+';restoreBorrowedNativeOverview(nativeFacade);',f.sandbox);
 }
 const nav=(next,options={})=>f.sandbox.navigate(next,{hash:false,...options});
 return {f,scope,calls,nav,overview,status,settingsSection,nativeHost,options,setDirty:value=>dirtyNow=value,
  attempted:()=>vm.runInNewContext('borrowedAttempted',f.sandbox),pending:()=>f.sandbox.nativeConnecting};
}
test('P0 normal settings menu return reattests same confirmed owning session, never resumes its old selected scope or falls back',async()=>{
 const j=await normalSettingsJourney(),{f,scope}=j;
 const card=scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(card);
 const beforeLeave=f.events.length;assert.equal(j.nav('config'),true);assert.equal(scope.connection.connected,false);assert.equal(j.attempted(),true);assert.equal(j.settingsSection.hidden,false);assert.equal(f.events.length,beforeLeave);
 await assert.rejects(scope.callWS({type:ns+'workspace',anchor}));
 const before=f.events.length;card.children[0].children[0].click();await settle();assert.equal(f.events.length,before);
 // Normal primary Zonenübersicht link carries no special connectionReturn.
 assert.equal(j.nav('native-zones',{nativeZone:{anchor:null,room:null}}),true);
 assert(j.pending(),'normal menu did not re-arm owning session');const fresh=await j.pending();assert(fresh?.connection.connected&&fresh!==scope);
 assert.deepEqual(j.calls,[]);assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'workspace_diagnostics',ns+'workspace:optical']);
 assert.equal(scope.connection.connected,false);await assert.rejects(scope.callWS({type:ns+'workspace'}));fresh.retireBorrowed();f.assertPassive();
});
test('P0 normal owning return stays one-shot, exact same actor/socket/frame/retirement guard, no automatic retry after denial',async()=>{
 for(const mutation of ['socket','actor','admin','send','root','frame','route','hidden','retired']){
  const j=await normalSettingsJourney(),{f,scope}=j;assert(j.nav('config'));
  const original={socket:f.connection.socket,user:f.root.hass.user,frame:f.frame.contentWindow,panel:f.root.hass.panels['pilotsuite-zone'],send:f.connection.sendMessagePromise,root:f.parentDoc.querySelector,route:f.parent.location.pathname,hidden:f.document.hidden};
  if(mutation==='socket')f.connection.socket={readyState:1};
  if(mutation==='actor')f.root.hass.user={id:'c'.repeat(32),is_admin:true};
  if(mutation==='admin')f.root.hass.user={id:actor,is_admin:false};
  if(mutation==='send')f.connection.sendMessagePromise=async()=>{throw Error('wrong sender');};
  if(mutation==='root')f.parentDoc.querySelector=()=>({...f.root});
  if(mutation==='frame')f.frame.contentWindow={};
  if(mutation==='route')f.parent.location.pathname='/other';
  if(mutation==='hidden')f.document.hidden=true;
  if(mutation==='retired')f.root.hass.panels['pilotsuite-zone']=retiredNativeDescriptor();
  const before=f.events.length;assert(j.nav('native-zones',{nativeZone:{anchor:null,room:null}}));assert.equal(j.pending(),null);assert.deepEqual(j.calls,['neutral'],mutation);assert.equal(f.events.length,before,mutation);assert.equal(scope.connection.connected,false);assert(!j.nativeHost.children[0].children.some(node=>node.textContent==='Mit Home Assistant verbinden'),mutation);
  Object.assign(f.connection,{socket:original.socket,sendMessagePromise:original.send});f.root.hass.user=original.user;f.frame.contentWindow=original.frame;f.parentDoc.querySelector=original.root;f.parent.location.pathname=original.route;f.document.hidden=original.hidden;
  if(original.panel===undefined)delete f.root.hass.panels['pilotsuite-zone'];else f.root.hass.panels['pilotsuite-zone']=original.panel;
  assert(j.nav('config'));assert(j.nav('native-zones',{nativeZone:{anchor:null,room:null}}));assert.equal(j.pending(),null);assert.deepEqual(j.calls,['neutral','neutral']);assert.equal(f.events.length,before);f.assertPassive();
 }
});
test('P0 normal settings witness survives reselecting same settings and dirty refusal but not an unconfirmed prior borrow',async()=>{
 const j=await normalSettingsJourney();assert(j.nav('config'));assert(j.nav('config'));const before=j.f.events.length;j.setDirty(true);
 assert.equal(j.nav('native-zones',{nativeZone:{anchor:null,room:null}}),false);assert.equal(j.f.events.length,before);assert.equal(j.pending(),null);
 j.setDirty(false);assert(j.nav('native-zones',{nativeZone:{anchor:null,room:null}}));assert(j.pending());const fresh=await j.pending();assert(fresh?.connection.connected);fresh.retireBorrowed();j.f.assertPassive();
 const denied=await normalSettingsJourney({adopt:false});assert(denied.nav('config'));const old=denied.f.events.length;assert(denied.nav('native-zones'));assert.equal(denied.pending(),null);assert.equal(denied.f.events.length,old);assert.deepEqual(denied.calls,['fallback']);
 // Existing explicitly labelled settings connection retry remains available.
 assert(denied.nav('config'));assert(denied.nav('native-zones',{connectionReturn:true}));assert(denied.pending());const retry=await denied.pending();assert(retry?.connection.connected);retry.retireBorrowed();denied.f.assertPassive();
});
test('P0 only a newly confirmed native owning facade restores primary Habitus menu from direct fallback',async()=>{
 const j=await normalSettingsJourney(),{f,scope,overview,status}=j;
 // Invoke the exact product fallback and restoration functions, not the
 // navigation stub. Reset is legal only for the current admitted owner.
 const a=src.indexOf(' function enableDirectAppOverview('),b=src.indexOf(' function directOverviewCurrent(',a);assert(a>0&&b>a);
 vm.runInNewContext(src.slice(a,b),f.sandbox);
 vm.runInNewContext('borrowedNativeConfirmed=false;enableDirectAppOverview();',f.sandbox);assert.equal(overview.href,'#ps-cockpit');
 vm.runInNewContext('restoreBorrowedNativeOverview(null);',f.sandbox);assert.equal(overview.href,'#ps-cockpit');
 vm.runInNewContext('restoreBorrowedNativeOverview({panelContract:{borrowedOriginalOnly:true,mode:"native"},connection:{connected:true}});',f.sandbox);assert.equal(overview.href,'#ps-cockpit');
 const realStatus=scope.panelContract.nativeStatus;scope.panelContract.nativeStatus={...realStatus,backendBuild:'0'.repeat(64)};
 vm.runInNewContext('restoreBorrowedNativeOverview(nativeFacade);',f.sandbox);assert.equal(overview.href,'#ps-cockpit');
 scope.panelContract.nativeStatus=realStatus;
 vm.runInNewContext('restoreBorrowedNativeOverview(nativeFacade);',f.sandbox);assert.equal(overview.href,'#ps-native-zones');assert.equal(vm.runInNewContext('directAppOverview',f.sandbox),false);assert.match(status.textContent,/Habitus-Zonen/);assert.match(src,/nativeFacade=facade;nativeConnecting=null;restoreBorrowedNativeOverview\(facade\);updateConnectionSettings\(\);/);
 vm.runInNewContext('enableDirectAppOverview();',f.sandbox);assert.equal(overview.href,'#ps-native-zones');assert.equal(vm.runInNewContext('directAppOverview',f.sandbox),true);
 scope.retireBorrowed();f.assertPassive();
});

test('P0 confirmed native mode keeps failed ordinary return neutral until an explicit fresh retry; no automatic reads or cockpit hop',async()=>{
 const j=await normalSettingsJourney(),{f,scope}=j;assert(j.nav('config'));const before=f.events.length;
 j.options.attest=false;assert(j.nav('native-zones'));const attempted=j.pending();assert(attempted);assert.equal(await attempted,null);assert.deepEqual(f.events.slice(before),['attest']);
 // The production openNativeView clears a failed pending promise and
 // re-enters its prelude. Exercise that exact prelude, with no new borrow.
 f.sandbox.nativeConnecting=null;await f.sandbox.openNativeView('native-zones');assert.deepEqual(j.calls,['neutral']);assert.equal(j.pending(),null);assert.deepEqual(f.events.slice(before),['attest']);
 assert.equal(j.overview.href,'#ps-native-zones');assert.equal(scope.connection.connected,false);
 const retry=j.nativeHost.children[0].children.find(node=>node.textContent==='Bestehende HA-Sitzung erneut prüfen');assert(retry&&typeof retry.click==='function');
 j.options.attest=true;retry.click();assert(j.pending());const renewed=await j.pending();assert(renewed?.connection.connected&&renewed!==scope);assert.deepEqual(f.events.slice(before),['attest','attest','auth/current_user',ns+'workspace_diagnostics',ns+'workspace:optical']);renewed.retireBorrowed();f.assertPassive();
});
test('P0 discarded captured settings witness cannot re-arm from presentation preference after explicit retirement',async()=>{
 const j=await normalSettingsJourney(),{f,scope}=j;assert(j.nav('config'));const before=f.events.length;
 vm.runInNewContext('retireBorrowedFacade();',f.sandbox); // pagehide or unrelated real departure
 assert(j.nav('native-zones'));assert.equal(j.pending(),null);assert.deepEqual(j.calls,['neutral']);assert.equal(f.events.length,before);assert.equal(scope.connection.connected,false);f.assertPassive();
});

test('P0 unrelated native route consumes settings witness without rearming any Brain route or replaying old zone scope',async()=>{
 const j=await normalSettingsJourney(),{f,scope}=j;assert(j.nav('config'));const before=f.events.length;
 assert(j.nav('native-brain'));assert.equal(j.pending(),null);assert.equal(f.events.length,before);assert.equal(scope.connection.connected,false);
 assert(j.nav('config'));assert(j.nav('native-zones'));assert.equal(j.pending(),null);assert.deepEqual(j.calls,['neutral']);assert.equal(f.events.length,before);f.assertPassive();
});

test('grouped presentation joins only exact admitted stock registry device IDs, no extra wire and sticky stale loss',async()=>{
 const f=fixture({watch:true,stockExtras:true}),facade=await f.run(),id='1'.repeat(32),other='2'.repeat(32),secondary='switch.fixture',media='media_player.fixture';
 for(const key of [entity,secondary,media,'light.foreign'])f.root.hass.entities[key].device_id=id;
 f.root.hass.entities['climate.fixture'].device_id=other;
 await facade.callWS({type:ns+'workspace'});const data=await facade.callWS({type:ns+'workspace',anchor});
 const prior=f.events.length,groups=facade.borrowedDeviceGroups({anchor,seq:1,data});
 assert.equal(groups.length,1);assert.deepEqual(plain(groups[0].entities),[entity,media,secondary]);assert.equal(groups[0].id,id);assert(groups[0].current());assert.equal(f.events.length,prior);
 assert.equal(facade.borrowedDeviceGroups({anchor,seq:1,data:{...data}}).length,0);assert.equal(facade.borrowedDeviceGroups({anchor,seq:2,data}).length,0);
 f.root.hass.entities[secondary].device_id=other;assert.equal(groups[0].current(),false);f.root.hass.entities[secondary].device_id=id;assert.equal(groups[0].current(),false);assert.equal(facade.borrowedDeviceGroups({anchor,seq:1,data}).length,0);assert.equal(f.events.length,prior);
 facade.retireBorrowed();f.assertPassive();
});

// Full selected trace receipts and rule markers: same physical reader, no new State grant.
test('P0 selected borrowed exact current run receipt is retained without timer',async()=>{
 const x=await activityScope();x.spec.topology.rules[0].timer_targets=[];x.spec.response.active_paths=[];
 const row={status:'confirmed_run',input:anchor,rule:x.spec.rule,action_path:'action/1',started:new Date(Date.now()-1000).toISOString(),action_dispatch:'unconfirmed',effect:'unconfirmed',resolved_targets:[entity]};
 x.spec.response.runs=[row];await x.pair();const proof=await x.scope.readBorrowedBrainActivity(x.args);
 assert(proof);assert.deepEqual(plain(proof.runs??[]),[row]);assert.equal(proof.paths.length,0);assert.equal(x.scope.states[x.spec.rule],undefined);x.scope.retireBorrowed();x.f.assertPassive();
});
test('P0 selected borrowed newer exact automation marker is event-driven trace wake without timer',async()=>{
 const x=await activityScope();x.spec.topology.rules[0].timer_targets=[];x.spec.response.active_paths=[];
 const row=x.f.root.hass.states[x.spec.rule];row.attributes.last_triggered=new Date(Date.now()-2000).toISOString();await x.pair();
 let now=1000;const reasons=[];x.f.sandbox.performance={now:()=>now};
 assert(x.scope.watchBorrowedBrainActivity({...x.args,onChange:r=>reasons.push(r),onRetire(){}}));
 assert(await x.scope.readBorrowedBrainActivity({...x.args,reason:'initial'}));x.f.tick();assert.equal(reasons.at(-1),null);
 const before=x.f.events.length;row.attributes.last_triggered=new Date(Date.now()-1000).toISOString();now+=1600;x.f.tick();
 assert.equal(reasons.at(-1),'rule');assert.equal(x.f.events.length,before);
 assert(await x.scope.readBorrowedBrainActivity({...x.args,reason:'rule'}));assert.deepEqual(x.f.events.slice(before),['attest','auth/current_user',ns+'brain_runs:'+anchor]);
 now+=1600;x.f.tick();assert.equal(reasons.at(-1),null);assert.equal(x.f.watches.length,4);assert.equal(x.f.timers().starts,1);x.scope.retireBorrowed();x.f.assertPassive();
});
test('P0 selected borrowed trace rejects extra effect, foreign source/step, duplicate or stale receipts; target leaves remain scoped',async()=>{
 for(const kind of ['effect','foreign-source','missing-step','duplicate','stale','extra','foreign-target','null-targets']){
  const x=await activityScope();x.spec.response.active_paths=[];
  const row={status:'confirmed_run',input:anchor,rule:x.spec.rule,action_path:'action/1',started:new Date(Date.now()-1000).toISOString(),action_dispatch:'unconfirmed',effect:'unconfirmed',resolved_targets:[entity]};
  if(kind==='effect')row.effect='confirmed';if(kind==='foreign-source')row.input='binary_sensor.foreign';if(kind==='missing-step')row.action_path='action/0';if(kind==='stale')row.started=new Date(Date.now()-901000).toISOString();if(kind==='extra')row.secret='x';if(kind==='foreign-target')row.resolved_targets=['light.foreign'];if(kind==='null-targets')row.resolved_targets=null;
  x.spec.response.runs=kind==='duplicate'?[row,{...row}]:[row];await x.pair();const proof=await x.scope.readBorrowedBrainActivity(x.args);assert(proof);
  if(kind==='foreign-target')assert.deepEqual(plain(proof.runs),[{...row,resolved_targets:[]}]);else assert.equal(proof.runs,null,kind);
  x.scope.retireBorrowed();x.f.assertPassive();
 }
});

test('P0 selected borrowed rule markers require own confirmed advancing value, no duplicate read or stale reply',async()=>{
 let hold=false,entered,release;const ready=new Promise(ok=>entered=ok),held=new Promise(ok=>release=ok);
 const x=await activityScope({onSend:async(_,r)=>{if(hold&&r.type===ns+'brain_runs'){entered();await held;}}});
 x.spec.topology.rules[0].timer_targets=[];x.spec.response.active_paths=[];
 const row=x.f.root.hass.states[x.spec.rule];row.attributes.last_triggered=null;await x.pair();let now=1000;const reasons=[];x.f.sandbox.performance={now:()=>now};
 assert(x.scope.watchBorrowedBrainActivity({...x.args,onChange:r=>reasons.push(r),onRetire(){}}));assert(await x.scope.readBorrowedBrainActivity({...x.args,reason:'initial'}));
 now+=1600;x.f.tick();assert.equal(reasons.at(-1),null);
 const a=new Date(Date.now()-2000).toISOString(),b=new Date(Date.now()-1000).toISOString();
 row.attributes.last_triggered=a;x.f.tick();assert.equal(reasons.at(-1),'rule');hold=true;const read=x.scope.readBorrowedBrainActivity({...x.args,reason:'rule'});await ready;
 row.attributes.last_triggered=b;x.f.tick();assert.equal(await x.scope.readBorrowedBrainActivity({...x.args,reason:'rule'}),null);release();assert.equal(await read,null);
 hold=false;now+=1600;x.f.tick();assert.equal(reasons.at(-1),'rule');assert(await x.scope.readBorrowedBrainActivity({...x.args,reason:'rule'}));
 const count=x.f.events.length;now+=1600;x.f.tick();assert.equal(reasons.at(-1),null);row.attributes.last_triggered=a;x.f.tick();assert.equal(reasons.at(-1),null);row.attributes.last_triggered=b;x.f.tick();assert.equal(reasons.at(-1),null);
 delete row.attributes.last_triggered;x.f.tick();assert.equal(reasons.at(-1),null);row.attributes.last_triggered=b;x.f.tick();assert.equal(reasons.at(-1),null);
 assert.equal(x.f.events.length,count);assert.equal(x.f.timers().starts,1);x.scope.retireBorrowed();x.f.assertPassive();
});
test('P0 selected borrowed timer plus rule marker wakes one existing physical read',async()=>{
 const x=await activityScope(),row=x.f.root.hass.states[x.spec.rule],timer=x.f.root.hass.states[x.spec.timer];row.attributes.last_triggered=null;await x.pair();let now=1000;const reasons=[];x.f.sandbox.performance={now:()=>now};
 assert(x.scope.watchBorrowedBrainActivity({...x.args,onChange:r=>reasons.push(r),onRetire(){}}));assert(await x.scope.readBorrowedBrainActivity({...x.args,reason:'initial'}));
 const before=x.f.events.length;row.attributes.last_triggered=new Date(Date.now()-1000).toISOString();timer.context.id='next';x.spec.response.active_paths=[];
 now+=1600;x.f.tick();assert.equal(reasons.at(-1),'timer');assert(await x.scope.readBorrowedBrainActivity({...x.args,reason:'timer'}));now+=1600;x.f.tick();assert.equal(reasons.at(-1),null);
 assert.equal(x.f.events.length,before+3);assert.equal(x.f.watches.length,4);x.scope.retireBorrowed();x.f.assertPassive();
});

test('P0 selected borrowed Core start marker with positive current waits for exact completion, no polling or replay',async()=>{
 const x=await activityScope(),row=x.f.root.hass.states[x.spec.rule];x.spec.topology.rules[0].timer_targets=[];x.spec.response.active_paths=[];
 row.attributes.last_triggered=null;row.attributes.current=0;await x.pair();let now=1000;const reasons=[];x.f.sandbox.performance={now:()=>now};
 assert(x.scope.watchBorrowedBrainActivity({...x.args,onChange:r=>reasons.push(r),onRetire(){}}));assert(await x.scope.readBorrowedBrainActivity({...x.args,reason:'initial'}));
 const before=x.f.events.length,stamp=new Date(Date.now()-1000).toISOString();now+=1600;row.attributes.last_triggered=stamp;row.attributes.current=1;x.f.tick();assert.equal(reasons.at(-1),null);
 for(let i=0;i<5;i++){now+=1600;x.f.tick();assert.equal(reasons.at(-1),null);}assert.equal(x.f.events.length,before);
 row.attributes.current=0;x.f.tick();assert.equal(reasons.at(-1),'rule');assert(await x.scope.readBorrowedBrainActivity({...x.args,reason:'rule'}));assert.deepEqual(x.f.events.slice(before),['attest','auth/current_user',ns+'brain_runs:'+anchor]);
 now+=1600;x.f.tick();assert.equal(reasons.at(-1),null);row.attributes.current=1;x.f.tick();row.attributes.current=0;x.f.tick();assert.equal(reasons.at(-1),null);
 const newest=new Date(Date.now()).toISOString();row.attributes.last_triggered=newest;row.attributes.current=1;x.f.tick();assert.equal(reasons.at(-1),null);
 delete row.attributes.current;x.f.tick();assert.equal(reasons.at(-1),null);row.attributes.current=0;x.f.tick();assert.equal(reasons.at(-1),null);
 assert.equal(x.f.events.length,before+3);assert.equal(x.f.timers().starts,1);x.scope.retireBorrowed();x.f.assertPassive();
});

// Test-first: the exact owning App adopts one deny-only source lease, never
// an extra action authority. Native gate is private TRUE in these source fakes.
const guardedAppFlags={watch:true,nativeEntry:true,retirementGuard:true};
const watchExpected=f=>vm.runInNewContext('borrowedNativeGuardExpected',f.sandbox);
test('owning retirement watch is one private ACK before facade publication, notice retires selected four and old actions without new transport',async()=>{
 let release;const gate=new Promise(ok=>release=ok),f=fixture({...guardedAppFlags,holdRetirement:()=>gate,retirementOffMissing:true});
 let delivered=false;const pending=f.begin().then(result=>{delivered=true;return result;});
 await waitForCount(f.retirementWatches,1);assert.equal(delivered,false);assert.equal(f.sandbox.nativeFacade,null);assert.deepEqual(f.events,[...startEvents,'retirement-watch']);
 release();const scope=await pending;assert(scope?.connection.connected);assert.equal(watchExpected(f),true);
 await scope.callWS({type:ns+'workspace'});await scope.callWS({type:ns+'workspace',anchor});assert.equal(f.watches.length,4);f.root.hass.states[entity].attributes={};
 const card=scope.mountBorrowedStockControl({anchor,entity,name:'Lamp',isCurrent:()=>true});assert(card);
 const before=f.events.length;await assert.rejects(scope.callWS({type:ns+'native_workspace_retirement_watch'}));assert.equal(f.events.length,before);
 const descriptor=f.root.hass.panels['pilotsuite-zone'],originalSocket=f.connection.socket;let disconnected=0;scope.connection.addEventListener('disconnected',()=>disconnected++);
 f.retirementWatches[0].callback({revoked:true});assert.equal(scope.connection.connected,false);assert.deepEqual(plain(scope.states),{});assert.equal(disconnected,1);
 card.children[0].children[0].click();assert.equal(await scope.verifyZoneDetails({anchor,entity,isCurrent:()=>true}),false);await assert.rejects(scope.callWS({type:ns+'workspace',anchor}));await settle();
 assert.equal(f.events.length,before);assert.equal(f.stops.length,4);assert.deepEqual(f.retirementStops,f.retirementWatches);
 assert.equal(f.connection.socket,originalSocket);assert.equal(f.root.hass.panels['pilotsuite-zone'],descriptor);f.retirementWatches[0].callback({revoked:true});scope.retireBorrowed();assert.equal(disconnected,1);assert.equal(f.retirementStops.length,1);f.assertPassive();
});
test('owning retirement watch held ACK loses to source notice, stale owner, departure or timeout; exact late handle once',async()=>{
 for(const scenario of ['pre-ACK-notice','malformed','actor','socket','route','leave','timeout']){
  let release;const gate=new Promise(ok=>release=ok),f=fixture({...guardedAppFlags,holdRetirement:()=>gate});
  const timers=new Map();let seq=0;f.sandbox.setTimeout=(fn,ms)=>{timers.set(++seq,{fn,ms});return seq;};f.sandbox.clearTimeout=id=>timers.delete(id);
  const pending=f.begin();await waitForCount(f.retirementWatches,1);const row=f.retirementWatches[0];
  if(scenario==='pre-ACK-notice')row.callback({revoked:true});
  else if(scenario==='malformed')row.callback({revoked:false});
  else if(scenario==='actor')f.root.hass.user={id:'c'.repeat(32),is_admin:true};
  else if(scenario==='socket')f.connection.socket={readyState:1};
  else if(scenario==='route')f.parent.location.pathname='/foreign';
  else if(scenario==='leave')f.retire();
  else{assert.equal(timers.size,1);const [id,timer]=[...timers][0];assert.equal(timer.ms,7000);timers.delete(id);timer.fn();}
  if(['pre-ACK-notice','malformed','leave','timeout'].includes(scenario))assert.equal(await pending,null,scenario);
  release();assert.equal(await pending,null,scenario);await settle();assert.equal(f.retirementStops.length,1,scenario);assert.equal(f.watches.length,0);assert.equal(timers.size,0);
  row.callback({revoked:true});assert.equal(f.retirementStops.length,1);f.assertPassive();
 }
});
test('owning retirement watch mismatch/unknown/duplicate cannot silently return an interactive facade or grant a generic route',async()=>{
 for(const options of [{retirementClaim:false},{retirementGuard:false,retirementClaim:true},{retirementDeny:true},{retirementNoHandle:true},{nativeEntry:false,retirementClaim:true}]){
  const f=fixture({...guardedAppFlags,...options});assert.equal(await f.run(),null,JSON.stringify(options));assert.equal(watchExpected(f),true);assert.equal(f.watches.length,0);assert.equal(f.retirementStops.length,0);f.assertPassive();
 }
 for(const change of [f=>delete f.connection.subscribeMessage,f=>f.root.hass.panels['pilotsuite-zone'].config.pilotsuite_control_protocol++]){const f=fixture(guardedAppFlags);change(f);assert.equal(await f.run(),null);assert.equal(watchExpected(f),true);assert.equal(f.retirementWatches.length,0);f.assertPassive();}
 const old=fixture({watch:true,nativeEntry:true}),scope=await old.run();assert(scope?.connection.connected);assert.equal(old.retirementWatches.length,0);assert.equal(watchExpected(old),false);assert.deepEqual(old.events,startEvents);scope.retireBorrowed();old.assertPassive();
});
test('owning retirement old notice cannot affect new explicit same-actor/settings return, ordinary cockpit remains independent',async()=>{
 const j=await normalSettingsJourney(guardedAppFlags),{f,scope}=j;assert.equal(f.retirementWatches.length,1);const old=f.retirementWatches[0];
 const before=f.events.length;assert(j.nav('config'));assert.equal(scope.connection.connected,false);assert.deepEqual(f.retirementStops,[old]);assert.equal(f.events.length,before);
 assert(j.nav('native-zones'));const fresh=await j.pending();assert(fresh?.connection.connected&&fresh!==scope);assert.equal(f.retirementWatches.length,2);
 assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'workspace_diagnostics',ns+'workspace:optical','retirement-watch']);
 old.callback({revoked:true});assert(fresh.connection.connected);assert.equal(scope.connection.connected,false);assert.equal(f.retirementStops.length,1);
 const now=f.events.length;f.retirementWatches[1].callback({invalid:true});assert.equal(fresh.connection.connected,false);assert.deepEqual(plain(fresh.states),{});assert.equal(f.events.length,now);assert.equal(f.retirementStops.length,2);
 // A deny-only latch is not a new global stock session gate.
 assert(vm.runInNewContext('borrowedHost()',f.sandbox));f.assertPassive();
});
test('owning retirement expected denial stays neutral, not automatic cockpit/standalone or repeated borrow; explicit retry only',async()=>{
 const j=await normalSettingsJourney({...guardedAppFlags,adopt:false}),{f}=j;assert.equal(watchExpected(f),true);
 assert(j.nav('config'));const before=f.events.length;assert(j.nav('native-zones'));assert.equal(j.pending(),null);assert.deepEqual(j.calls,['neutral']);assert.equal(f.events.length,before);
 const retry=j.nativeHost.children[0].children.find(node=>node.textContent==='Bestehende HA-Sitzung erneut prüfen');assert(retry&&typeof retry.click==='function');
 retry.click();const scope=await j.pending();assert(scope?.connection.connected);assert.deepEqual(f.events.slice(before),['attest','auth/current_user',ns+'workspace_diagnostics',ns+'workspace:optical','retirement-watch']);scope.retireBorrowed();f.assertPassive();
});

test('owning retirement observed expectation cannot silently degrade to unguarded facade in same App document',async()=>{
 const flags={...guardedAppFlags},f=fixture(flags),scope=await f.run();assert(scope?.connection.connected);f.retirementWatches[0].callback({revoked:true});
 delete f.root.hass.panels['pilotsuite-zone'].config.pilotsuite_workspace_retirement_watch;
 flags.diag={core_version:'2026.12.3',integration_version:model.nativeBuild.version,native_entry:true,runtime_attested:true,native_protocol:model.nativeBuild.protocol,native_backend_build:model.nativeBuild.backend};
 const before=f.events.length;const next=await vm.runInNewContext('borrowNativeHost(()=>true)',f.sandbox);assert.equal(next,null);
 assert.equal(f.events.length,before);assert.equal(watchExpected(f),true);assert.equal(f.retirementWatches.length,1);f.assertPassive();
});
test('owning retirement raw marker presence is denial even for malformed or mixed descriptors; absent old gate remains unchanged',async()=>{
 for(const bad of [
  c=>{c.config._panel_custom.module_url='/foreign.js';},
  c=>{c.component_name='foreign';},
  c=>{c.config.pilotsuite_workspace_retirement_watch=false;},
  c=>{c.config.pilotsuite_workspace_retirement_watch='true';},
  c=>{c.config.pilotsuite_workspace_retirement_watch=null;},
  c=>{c.config.pilotsuite_workspace_retired=true;},
  c=>{c.config.pilotsuite_workspace_retired=true;c.config._panel_custom={name:'ps-native-workspace-retired',module_url:'/pilotsuite-single-action/workspace-retired-v1.js',embed_iframe:false,trust_external:false};}
 ]){
  const f=fixture({watch:true,nativeEntry:true,retirementClaim:true});const panel=f.root.hass.panels['pilotsuite-zone'];bad(panel);
  assert.equal(await f.run(),null);assert.equal(watchExpected(f),true);assert.equal(f.retirementWatches.length,0);assert.deepEqual(f.events,[]);f.assertPassive();
 }
 const old=fixture({watch:true,nativeEntry:true}),scope=await old.run();assert(scope?.connection.connected);
 const descriptor=old.root.hass.panels['pilotsuite-zone'];descriptor.config.pilotsuite_workspace_retirement_watch=true;descriptor.config._panel_custom.module_url='/foreign.js';
 const before=old.events.length;assert.equal(scope.connection.connected,false);assert.equal(watchExpected(old),true);assert.equal(old.events.length,before);
 delete descriptor.config.pilotsuite_workspace_retirement_watch;descriptor.config._panel_custom.module_url='/pilotsuite-single-action/zone-v27.js';
 assert.equal(await vm.runInNewContext('borrowNativeHost(()=>true)',old.sandbox),null);assert.equal(old.events.length,before);old.assertPassive();
});

test('owning retirement stale old owner cannot latch a different new stock actor or route before its own deliberate borrow',async()=>{
 const f=fixture({watch:true,nativeEntry:true}),scope=await f.run();assert(scope?.connection.connected);
 f.root.hass.user={id:'c'.repeat(32),is_admin:true};f.root.hass.panels['pilotsuite-zone'].config.pilotsuite_workspace_retirement_watch=true;
 const before=f.events.length;assert.equal(scope.connection.connected,false);assert.equal(watchExpected(f),false);assert.equal(f.events.length,before);
 assert.equal(await vm.runInNewContext('borrowNativeHost(()=>false)',f.sandbox),null);assert.equal(watchExpected(f),false);f.assertPassive();
});

// Full Brain history authority only. DOM/Event realm below is inert source
// simulation: a weak-brand native-event getter and explicit currentTarget.
// Real pointer/keyboard trusted Event remains a separate browser acceptance.
const bhA='sensor.fixture_temperature',bhB='sensor.fixture_humidity';
const bhRows=[{entity:bhA,name:'Temperature',unit:'°C',state:'21.5'},{entity:bhB,name:'Humidity',unit:'%',state:'42'}];
async function fullHistoryFixture({mutate=null,incomplete=false,reply=null,onAttest=null}={}){
 const selected={zone:'Fixture',presence:'on',members:[],sensors:{truncated:false,items:bhRows.map(r=>({...r}))}};
 mutate?.(selected);const requests=[];
 const display={display_history_sources:{schema:'pilotsuite/display-history-sources/1',anchor,items:bhRows.map(({entity,unit})=>({entity,unit}))}};
 const f=fixture({watch:true,selected,onAttest,historyReply:async req=>{requests.push(plain(req));if(reply)return reply(req,display);if(req.type===ns+'workspace')return display;const id=req.entity_ids[0],r=bhRows.find(x=>x.entity===id);return {[id]:[{lu:Date.parse(req.start_time)/1000+1,s:r.state,a:{unit_of_measurement:r.unit,secret:'never'}}]};}});
 for(const r of bhRows){f.root.hass.entities[r.entity]={entity_id:r.entity,labels:['fixture'],platform:'template',hidden:false,disabled:false};f.root.hass.states[r.entity]={entity_id:r.entity,state:r.state,attributes:{unit_of_measurement:r.unit}};}
 const facade=await f.run();await facade.callWS({type:ns+'workspace'});enterBrain(f);await facade.callWS({type:ns+'workspace'});
 const p=f.sandbox.nativePanel,doc=f.document;const brand=new WeakMap();
 class LocalEvent{constructor(origin,{trusted=true,type='click',target=origin,path=[origin]}={}){brand.set(this,{trusted,type,target,path});}get currentTarget(){if(!brand.has(this))throw TypeError('brand');return brand.get(this).target;}get isTrusted(){return brand.get(this)?.trusted===true;}get type(){return brand.get(this)?.type;}composedPath(){if(!brand.has(this))throw TypeError('brand');return brand.get(this).path;}}
 class LocalButton{}
 const shadow={contains:n=>n?.getRootNode()===shadow};
 p.ownerDocument=doc;p.shadowRoot=shadow;p.isConnected=true;doc.defaultView={Event:LocalEvent,HTMLButtonElement:LocalButton};doc.visibilityState='visible';
 const rect=()=>[{}];const view={ownerDocument:doc,dataset:{brainLevel:'zone'},isConnected:true,hidden:false,getRootNode:()=>shadow,getClientRects:rect,closest:()=>null,contains:n=>n===view||n===detail||n===origin||n===chart||n===section,querySelectorAll:s=>s==='.brain-selection-detail'?[detail]:[]};
 const detail={ownerDocument:doc,isConnected:true,hidden:true,getRootNode:()=>shadow,getClientRects:rect,closest:()=>detail.hidden?detail:null,contains:n=>n===chart||n===section,querySelectorAll:s=>s==='[data-ps-history-detail]'&&chart?[chart]:[]};
 let origin=null,chart=null,section=null;
 function click(entity=bhA,unit=bhRows.find(r=>r.entity===entity)?.unit,opts={}){
  view.dataset.brainLevel='zone';detail.hidden=true;if(chart)chart.isConnected=false;chart=null;section=null;
  origin=Object.assign(new LocalButton(),{ownerDocument:doc,isConnected:true,disabled:false,hidden:false,dataset:{brainSensorHistoryLaunch:entity},getRootNode:()=>shadow,getClientRects:rect,closest:s=>s==='.brain-panel'?view:null});
  const ev=new LocalEvent(origin,opts);return {entity,unit,origin,event:ev};
 }
 function chartMount(){origin.isConnected=false;view.dataset.brainLevel='sensor';detail.hidden=false;section={ownerDocument:doc,localName:'section',parentElement:detail,getAttribute:k=>k==='aria-label'?'Aufgezeichneter Verlauf':null};chart={ownerDocument:doc,localName:'div',parentElement:section,isConnected:true,dataset:{psHistoryDetail:''},getRootNode:()=>shadow,getClientRects:rect,closest:()=>null};return {slot:detail,chart};}
 const t=facade.beginBorrowedReadScope({route:'brain',anchor,seq:p.seq,isCurrent:()=>true});assert(t);assert.equal(await t.ready,true);const scope=await facade.callWS(brainWorkspace);if(!incomplete)await facade.callWS(topologyRequest);
 function prepare(args=click()){return t.prepareHistory(args);}
 function mount(launch,args){const m=chartMount();return launch.mount({...m,entity:args.entity,unit:args.unit});}
 return {f,facade,t,scope,requests,click,prepare,mount,view,detail,p,chart:()=>chart,close:()=>{if(chart)chart.isConnected=false;view.dataset.brainLevel='zone';}};
}
test('owning Full deliberate history only exact private trusted launch and one physical mount; existing singleton6h routine',async()=>{
 const h=await fullHistoryFixture(),args=h.click(),launch=h.prepare(args);assert(launch);assert.equal(h.requests.length,0);
 const mount=h.mount(launch,args);assert(mount&&mount.current());assert.equal(launch.mount({slot:h.detail,chart:h.chart(),entity:bhA,unit:'°C'}),null);
 const before=h.f.events.length,result=await mount.read(()=>true);assert(result);assert.deepEqual(plain(result.admitted),[bhA]);assert.equal(result.end-result.start,21600);assert.equal(result.response[bhA][0].s,'21.5');assert.equal(result.response[bhA][0].a.secret,undefined);
 assert.deepEqual(h.requests.map(r=>r.type),[ns+'workspace','history/history_during_period',ns+'workspace']);assert.deepEqual(h.requests[1].entity_ids,[bhA]);assert.deepEqual(h.f.events.slice(before),['attest','auth/current_user',ns+'workspace:'+anchor,'history/history_during_period','attest','auth/current_user',ns+'workspace:'+anchor]);
 assert.equal(await mount.read(()=>true),null);assert.equal(h.requests.length,3);assert.equal(await h.facade.readBorrowedHistory({anchor,seq:h.p.seq,rows:[{entity:bhA,unit:'°C'}],isCurrent:()=>true}),null);await assert.rejects(h.facade.callWS({type:ns+'workspace',anchor,include_history_sources:true}));assert.equal(h.requests.length,3);assert.equal(h.f.watches.length,4);h.f.assertPassive();
});
test('owning Full history no forged/boolean/synthetic event, wrong physical target/path, foreign or mismatched unit, incomplete/truncated/duplicate receipt',async()=>{
 for(const bad of [{trusted:false},{type:'pointerenter'},{target:{}},{path:[]}]){const h=await fullHistoryFixture();assert.equal(h.prepare(h.click(bhA,'°C',bad)),null);assert.equal(h.requests.length,0);}
 const h=await fullHistoryFixture();const args=h.click();assert.equal(h.prepare({...args,event:{isTrusted:true,currentTarget:args.origin,composedPath:()=>[args.origin]}}),null);assert.equal(h.prepare({...args,event:true}),null);assert.equal(h.prepare(h.click('sensor.foreign','°C')),null);assert.equal(h.prepare(h.click(bhA,'°F')),null);args.origin.disabled=true;assert.equal(h.prepare(args),null);assert.equal(h.requests.length,0);
 for(const opts of [{incomplete:true},{mutate:d=>d.sensors.truncated=true},{mutate:d=>d.sensors.items.push({...d.sensors.items[0]})},{mutate:d=>{const r=d.sensors.items[0];delete r.unit;Object.setPrototypeOf(r,{unit:'°C'});}}]){const x=await fullHistoryFixture(opts);assert.equal(x.prepare(x.click()),null);assert.equal(x.requests.length,0);}
});
test('owning Full history captured immutable exact receipt/registry identity; unused launch expires, hidden/rebuilt chart cannot revive',async()=>{
 const h=await fullHistoryFixture();h.scope.sensors.items[0].unit='°F';assert.equal(h.prepare(h.click(bhA,'°F')),null);
 const args=h.click(),launch=h.prepare(args);assert(launch);await Promise.resolve();assert.equal(h.mount(launch,args),null);assert.equal(h.requests.length,0);
 const a=h.click(),l=h.prepare(a),m=h.mount(l,a);assert(m);h.close();assert.equal(m.current(),false);h.view.dataset.brainLevel='sensor';h.chart().isConnected=true;assert.equal(m.current(),false);assert.equal(await m.read(()=>true),null);
 const r=await fullHistoryFixture();r.f.root.hass.entities[bhA].labels.push('other');assert.equal(r.prepare(r.click()),null);assert.equal(r.requests.length,0);
 const w=await fullHistoryFixture();w.f.watches[0].callback({});assert.equal(w.prepare(w.click()),null);assert.equal(w.requests.length,0);
});
test('owning Full history held A retires before B; exact old physical Recorder settles then B, no stale post or grant',async()=>{
 let began,release;const first=new Promise(ok=>began=ok),gate=new Promise(ok=>release=ok);
 const h=await fullHistoryFixture({reply:async(req,display)=>{if(req.type===ns+'workspace')return display;const id=req.entity_ids[0];if(id===bhA){began();await gate;}const r=bhRows.find(x=>x.entity===id);return {[id]:[{lu:Date.parse(req.start_time)/1000+1,s:r.state,a:{unit_of_measurement:r.unit}}]};}});
 const a=h.click(),la=h.prepare(a),ma=h.mount(la,a);assert(ma);const pa=ma.read(()=>true);await first;
 const b=h.click(bhB,'%'),lb=h.prepare(b),mb=h.mount(lb,b);assert(mb);const pb=mb.read(()=>true);await settle();assert.equal(h.requests.length,2);assert.equal(ma.current(),false);release();assert.equal(await pa,null);const result=await pb;assert.deepEqual(plain(result.admitted),[bhB]);assert.deepEqual(h.requests.map(r=>r.type),[ns+'workspace','history/history_during_period',ns+'workspace','history/history_during_period',ns+'workspace']);assert.deepEqual(h.requests.filter(r=>r.type==='history/history_during_period').map(r=>r.entity_ids),[[bhA],[bhB]]);h.f.assertPassive();
});
test('owning Full history invalidated while actor/read held: no later stale transport or revival',async()=>{
 let hold=false,began,release;const entered=new Promise(ok=>began=ok),gate=new Promise(ok=>release=ok);
 const h=await fullHistoryFixture({onAttest:()=>{if(hold){began();return gate;}}});const a=h.click(),l=h.prepare(a),m=h.mount(l,a);assert(m);hold=true;const pending=m.read(()=>true);await entered;h.f.document.hidden=true;h.f.document.dispatchEvent(new Event('visibilitychange'));h.f.document.hidden=false;release();assert.equal(await pending,null);assert.equal(h.requests.length,0);assert.equal(m.current(),false);h.f.assertPassive();
});
test('owning Full history trusted event and mount are each single-use, exact physical old opener must detach',async()=>{
 const h=await fullHistoryFixture(),a=h.click(),first=h.prepare(a);assert(first);assert.equal(h.prepare(a),null);
 assert.equal(first.mount({slot:h.detail,chart:{},entity:bhA,unit:'°C'}),null);assert.equal(h.mount(first,a),null);assert.equal(h.requests.length,0);
 const b=h.click(),lb=h.prepare(b);assert(lb);assert.equal(h.mount(lb,{...b,unit:'°F'}),null);assert.equal(h.requests.length,0);
 const c=h.click(),lc=h.prepare(c);assert(lc);const mc=h.mount(lc,c);assert(mc&&mc.current());mc.stop();assert.equal(await mc.read(()=>true),null);assert.equal(h.requests.length,0);
});
test('owning Full history exact owner/registry/sample proof and backend pre/post denial; no revived receipt',async()=>{
 for(const change of [h=>{h.f.root.hass.entities[anchor].labels=['changed'];},h=>{h.f.root.hass.entities={...h.f.root.hass.entities};},h=>{h.f.root.hass.states[bhA].attributes.unit_of_measurement='°F';}]){
  const h=await fullHistoryFixture(),a=h.click(),l=h.prepare(a),m=h.mount(l,a);assert(m);change(h);assert.equal(m.current(),false);assert.equal(await m.read(()=>true),null);assert.equal(h.requests.length,0);
 }
 for(const when of ['pre','post']){let scopes=0;const h=await fullHistoryFixture({reply:(r,display)=>{if(r.type===ns+'workspace'){scopes++;if(when==='pre'||scopes===2)return {display_history_sources:{...display.display_history_sources,items:[]}};return display;}return {[bhA]:[]};}});
  const a=h.click(),m=h.mount(h.prepare(a),a);assert.equal(await m.read(()=>true),null);assert.equal(h.requests.length,when==='pre'?1:3);
 }
});
