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
 const user={id:actor,is_admin:true},config={version:flags.coreVersion??'2026.12.3'},desc={url_path:slug,component_name:'app',config:{addon:slug},require_admin:true};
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
 class N extends EventTarget{constructor(tag,text=''){super();this.tag=tag;this.textContent=text;this.children=[];this.isConnected=true;this.disabled=false;this.attrs={};this.dataset={};}append(...rows){for(const row of rows)row.parent=this;this.children.push(...rows);}replaceChildren(...rows){for(const row of rows)row.parent=this;this.children=rows;}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(row=>row!==this);}setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];}getClientRects(){return this.isConnected?[1]:[];}contains(node){return this===node||this.children.some(child=>child.contains?.(node));}getRootNode(){return document;}get valueAsNumber(){return Number(this.value);}}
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
test('owning active trace exact paired timer step and no inferred or contradictory step',async()=>{
 for(const kind of ['valid','old','missing-path','missing-number','wrong-number','same-output','other-branch','foreign-target','duplicate-step','extra-target','wait']){
  const x=await activityScope(),row=x.spec.response.active_paths[0],rule=x.spec.topology.rules[0];
  const step={path:'action/0',targets:[x.spec.timer]};rule.steps.unshift(step);
  if(kind!=='old')Object.assign(row,{timer_step_number:1,timer_step:'action/0'});
  if(kind==='missing-path')delete row.timer_step;
  if(kind==='missing-number')delete row.timer_step_number;
  if(kind==='wrong-number')row.timer_step_number=2;
  if(kind==='same-output')Object.assign(row,{timer_step_number:2,timer_step:'action/1'});
  if(kind==='other-branch')Object.assign(row,{timer_step:'action/0/then/0'});
  if(kind==='foreign-target')step.targets=['timer.foreign'];
  if(kind==='duplicate-step')rule.steps.unshift({...step});
  if(kind==='extra-target')step.targets.push(entity);
  if(kind==='wait')step.configured_operation='wait_template';
  await x.pair();const proof=await x.scope.readBorrowedBrainActivity(x.args);
  if(kind==='valid'||kind==='old'){assert(proof,kind);assert.deepEqual(plain(proof.paths[0]),row);}
  else{assert.equal(proof,null,kind);assert.equal(x.scope.getBorrowedBrainActivity(x.args),null);}
  assert.equal(x.f.events.filter(e=>e===ns+'brain_runs:'+anchor).length,1);x.scope.retireBorrowed();x.f.assertPassive();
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
 const options={...flags,attest:adopt}, {f,watch}=await directOwnerFixture(options),calls=[];
 let dirtyNow=false,opening=null;
 const make=f.sandbox.E,physical=flags.directRouteMount===true,routeEvents=[],historyRows=[],menuChanges=[],brainMounts=[],brainLoads=[],metadataMounts=[],styxMounts=[],sceneCaptureMounts=[],sceneCaptureObservers=[],sceneCaptureLoads=[];let cursor=0,clickHandler=null;
 const makeNode=(tag,text='')=>{
  const el=make(tag,text);el.hidden=false;el.style={};el.ownerDocument=f.document;el.focus=()=>{if(physical)f.document.activeElement=el;};el.querySelectorAll=()=>[];
  if(physical){
   el.tagName=tag.toUpperCase();el.nodeType=1;el.getAttribute=key=>el.attrs[key]??(key==='href'?el.href:null);
   if(flags.directStyxMount){el.setCustomValidity=value=>{el.validationMessage=value;};el.reportValidity=()=>{el.reported=true;};el.setSelectionRange=()=>{};}
   if(flags.directSceneCapture)el.select=()=>{el.selectedForCopy=(el.selectedForCopy??0)+1;};
   if(flags.directHabitusEngine){
    el.localName=tag.toLowerCase();el.getBoundingClientRect=()=>({width:el.isConnected&&!el.hidden?24:0,height:el.isConnected&&!el.hidden?16:0});
   }
   const add=el.addEventListener.bind(el);el.sourceEvents=new Map();el.addEventListener=(type,fn,...args)=>{el.sourceEvents.set(type,fn);return add(type,fn,...args);};
   Object.defineProperties(el,{parentElement:{get:()=>el.parent??null},parentNode:{get:()=>el===f.document.body?f.document:el.parent??null},isConnected:{get:()=>el===f.document.body||el.parent?.isConnected===true},firstElementChild:{get:()=>el.children[0]??null}});
   el.getRootNode=()=>{let node=el;while(node.parentNode)node=node.parentNode;return node;};
   el.append=(...rows)=>{for(const child of rows){if(flags.directSceneCapture&&typeof child==='string'){el.textContent+=child;continue;}if(child.parent)child.remove();child.parent=el;el.children.push(child);}};
   el.replaceChildren=(...rows)=>{for(const child of [...el.children])child.remove();el.children=[];el.append(...rows);};
   el.insertBefore=(child,relative)=>{if(child.parent)child.remove();const index=el.children.indexOf(relative);assert(index>=0);child.parent=el;el.children.splice(index,0,child);};
   el.remove=()=>{if(el.parent){const old=el.parent;old.children=old.children.filter(row=>row!==el);el.parent=null;if(flags.directSceneCapture||flags.directFavoritesObserver||flags.directSceneAftercheck)for(const watch of sceneCaptureObservers)if(watch.active&&watch.targets.has(old))watch.records.push({type:'childList',target:old,removedNodes:[el]});}};
   const descendants=node=>node.children.flatMap(child=>[child,...descendants(child)]);
   el.querySelectorAll=selector=>descendants(el).filter(child=>selector==='button'?child.tagName==='BUTTON':selector==='a'?child.tagName==='A':false);
   el.closest=selector=>{
    if(selector==='a'&&el.tagName==='A')return el;
    if(flags.directHabitusEngine&&selector==='[hidden],[aria-hidden="true"]'){for(let n=el;n;n=n.parentNode)if(n.hidden||n.attrs?.['aria-hidden']==='true')return n;}
    return null;
   };
   el.getClientRects=()=>el.isConnected&&!el.hidden?[{width:24,height:16}]:[];
  }
  if(flags.directSceneAftercheck)Object.defineProperty(el,'childNodes',{get:()=>el.children});
  return el;
 };
 f.document.createElement=tag=>makeNode(tag);
 if(flags.directSceneAftercheck)f.document.createTextNode=value=>{const node=makeNode('#text',value);node.nodeType=3;return node;};
 const node=()=>{const el=makeNode('div');el.hidden=true;return el;};
 const overview=makeNode('a'),status=node(),settingsSection=node(),nativeHost=node(),zoneNavList=node();overview.href='#ps-native-zones';nativeHost.hidden=false;
 Object.assign(f.sandbox,{E:makeNode,B:(label,fn)=>Object.assign(makeNode('button',label),{click:fn}),view:'native-zones',nativeFacade:null,nativeConnecting:null,nativeHost,nativeOpenSerial:0,
  stockView:null,nativeRoutes:{'native-zones':'zones','native-brain':'brain',...(physical?{'native-rules':'rules','native-scenes':'rules'}:{}),...(flags.directStyxMount?{'native-styx':'styx'}:{}),...(flags.directHabitusEngine?{'native-settings':'settings'}:{}),...(flags.directZoneEditor?{'native-editor':'editor'}:{})},nativeRulesSection:null,nativeAuthError:null,nativeCloseDetail:null,
  nativeLocation:()=>null,zoneNavOverview:overview,zoneNavStatus:status,zoneNavList,zoneNavRows:new Map(),zoneNavFacade:null,zoneNavPending:null,appScopedEditor:()=>false,zoneEditorMenuLink:null,zoneLabelsMenuLink:null,styxNav:null,
  context:node(),cockpit:node(),setup:node(),docs:node(),connectionSection:settingsSection,title:node(),subtitle:node(),
  sidebar:{querySelectorAll:()=>[]},prefs:{},names:{config:'Einstellungen',cockpit:'Habituszonen',documentation:'Dokumentation'},
  canonical:true,localUtilities:f.sandbox.location.pathname.endsWith('/'),operatorPreview:false,productEvidence:false,inventoryRequested:false,
  dirty:()=>dirtyNow,say:text=>{if(text)calls.push(['say',text]);},savePrefs(){},render(){},cancelNativeRecovery(){},updateSceneEditorHandoff(){},clearGraphReturn(){},
  zoneHistory:()=>({}),history:{replaceState(){}},$:()=>node(),A:(label,next)=>Object.assign(makeNode('a',label),{href:'#ps-'+next}),link:(label,href)=>Object.assign(makeNode('a',label),{href}),
  openDirectAppOverview(){assert.fail('no alternate cockpit');},enableDirectAppOverview(){assert.fail('no alternate cockpit');}});
 const chunk=(first,last)=>{const a=src.indexOf(first),b=src.indexOf(last,a+first.length);assert(a>0&&b>a);return src.slice(a,b);};
 if(physical){
  const doc=f.document;doc.body=makeNode('body');doc.defaultView=new EventTarget();
  Object.assign(doc.defaultView,{PilotSuiteWorkspaceModel:model,HTMLElement:doc.body.constructor,MutationObserver:class{observe(){}disconnect(){}takeRecords(){return [];}}});
   if(flags.directHabitusEngine||flags.directSetup)doc.defaultView.getComputedStyle=node=>({display:node.hidden?'none':'block',visibility:'visible'});
  if(flags.directSceneCapture||flags.directFavoritesObserver||flags.directSceneAftercheck){
   doc.defaultView.getComputedStyle=node=>({display:node.hidden?'none':'block',visibility:'visible'});
   doc.defaultView.MutationObserver=class{constructor(callback){this.callback=callback;this.targets=new Set();this.records=[];this.active=true;sceneCaptureObservers.push(this);}observe(node){this.targets.add(node);}disconnect(){this.active=false;this.records=[];}takeRecords(){return this.records.splice(0);}};
  }
  if(flags.directSceneCapture){
   const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/app-panel/zone_scene_capture_view.js'),'utf8');
   f.sandbox.directSceneCaptureLoad=()=>{
    sceneCaptureLoads.push(true);
    const ready=flags.sceneCaptureGate??Promise.resolve();
    return ready.then(()=>import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))).then(module=>({
     prepareDirectStockSceneDraft:module.prepareDirectStockSceneDraft,
     drawZoneSceneCapture(host,receipt,opts){const mounted=module.drawZoneSceneCapture(host,receipt,opts);sceneCaptureMounts.push({host,receipt,opts,mounted});return mounted;}
    }));
   };
  }
  if(flags.directStyxMount){
   doc.defaultView.getComputedStyle=node=>({display:node.hidden?'none':'block',visibility:'visible'});
   const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/app-panel/styx_conversation_workspace.js'),'utf8');
   f.sandbox.directStyxModulePromise=import('data:text/javascript;base64,'+Buffer.from(source).toString('base64')).then(module=>{
    const factory=()=>assert.fail('never mount general provider workspace');
    Object.defineProperty(factory,'mountLocal',{value:(parent,options)=>{
     const mounted=module.createStyxConversationWorkspace.mountLocal(parent,options);styxMounts.push({parent,options,mounted});return mounted;
    }});
    return {createStyxConversationWorkspace:factory};
   });
  }
  const sidebar=makeNode('aside'),navNode=makeNode('nav');doc.body.append(sidebar,nativeHost,settingsSection);sidebar.append(navNode);navNode.append(overview,zoneNavList);
  const loc={...f.sandbox.location,hash:'#ps-native-zones',href:origin+ingress+'#ps-native-zones'};f.sandbox.location=loc;
  const setURL=hash=>{if(typeof hash==='string'&&hash.startsWith('#')){loc.hash=hash;loc.href=origin+ingress+hash;}};
  historyRows.push({state:null,hash:loc.hash});
  const history={state:null,replaceState(state,_title,hash){this.state=state;setURL(hash);historyRows[cursor]={state,hash:loc.hash};routeEvents.push(['replace',plain(state)]);},
   pushState(state,_title,hash){this.state=state;setURL(hash);historyRows.splice(cursor+1);historyRows.push({state,hash:loc.hash});cursor++;routeEvents.push(['push',plain(state)]);}};
  const stockURL='data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-habitus-inventory.js'),'utf8')).toString('base64');
  const sceneSource=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-scene-preview.js'),'utf8');
  assert.equal(sceneSource.split("'./stock-habitus-inventory.js'").length,2);
  const ruleURL='data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-brain-rule-projection.js'),'utf8')).toString('base64');
  f.sandbox.directSceneModulePromise=import('data:text/javascript;base64,'+Buffer.from(sceneSource.replace("'./stock-habitus-inventory.js'",JSON.stringify(stockURL)).replace("'./stock-brain-rule-projection.js'",JSON.stringify(ruleURL))).toString('base64')).then(module=>
   flags.directMetadataMount?{mountDirectStockSceneRules(host,options){const entry={host,options};metadataMounts.push(entry);
   if(flags.directSceneActivation&&flags.onSceneFacts){
    const read=options.readSelectedFacts;
    return module.mountDirectStockSceneRules(host,{...options,readSelectedFacts:(request,custody)=>Promise.resolve(read(request,custody)).then(facts=>{flags.onSceneFacts(f,entry,request,custody,facts);return facts;})});
   }
   return module.mountDirectStockSceneRules(host,options);}}:module);
  if(flags.directBrainMount){
   // The actual Brain adapter and actual pure anatomy helper are executed.
   // Only the renderer import boundary is controlled (no WebGL/browser).
   const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-brain.js'),'utf8'),stock=await directStockModulePromise;
   const a=source.indexOf('export function createDirectStockBrainAnatomy('),b=source.indexOf('\nconst watchMs=',a),c=source.indexOf('export function mountDirectStockBrain(');assert(a>=0&&b>a&&c>b);
   const anatomy=new Function(source.slice(a,b).replace('export function','function')+'\nreturn createDirectStockBrainAnatomy;')();
   const actual=source.slice(c).replace('export function mountDirectStockBrain','function mountDirectStockBrain');assert.equal(actual.split("import('./app-panel/brain-v7.js')").length,2);
   const rendererImport=()=>new Promise(resolve=>{const deliver=()=>resolve({mountNativeBrain(surface,rows,opts){
    const view=doc.createElement('section'),entry={surface,view,rows,opts,drills:[],labels:[],updates:[],disposed:0,configured:[],runs:[],cleared:0};view.dataset.brainLevel='overview';surface.append(view);brainMounts.push(entry);
    // This inert route fixture has no physical mesh loader. Deliver the
    // real terminal fallback callback (no false ready canvas) so a requested
    // complete roster follows its normal one-use initial-selection path.
    if(opts.defaultAnatomy)queueMicrotask(()=>opts.onOverviewAnatomySettled());
    return {captureFailedDrillOverview(){return null;},showZone(...args){entry.drills.push(args);view.dataset.brainLevel='zone';opts.onLevelChange('zone');},showZoneAnatomy(){assert.fail('inert renderer has no verified geometry');},
     showConfiguredRule(anchor,entity){entry.configured.push([anchor,entity]);view.dataset.brainLevel='rule';opts.onLevelChange('rule');return true;},clearRun(){entry.cleared++;},
     showRun(...args){entry.runs.push(args);},historicalSelectionCurrent(){return true;},refreshOverviewRuleLink(){entry.overviewPair=opts.readOverviewRulePair?.();},updateZoneLabels(names){entry.labels.push(Object.fromEntries(names));},updateSensors(states){entry.updates.push(states);},dispose(){entry.disposed++;}};
   }});brainLoads.push(deliver);if(!flags.brainHoldRenderer)deliver();});
   const uri=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
   const ruleUri=()=>uri(fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-brain-rule-projection.js'),'utf8'));
   const ruleImport=()=>import(ruleUri());
   const traceImport=()=>{const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-brain-trace-projection.js'),'utf8');
    assert.equal(source.split("'./stock-brain-rule-projection.js'").length,2);return import(uri(source.replace("'./stock-brain-rule-projection.js'",JSON.stringify(ruleUri()))));};
   assert.equal(actual.split("import('./stock-brain-rule-projection.js')").length,2);assert.equal(actual.split("import('./stock-brain-trace-projection.js')").length,2);
   const mount=new Function('createDirectStockBrainAnatomy','zoneNavigationName','stockSnapshotText','invalidStockReading','directStockDeviceLayout','directStockSharedMediaSwitchIds','rendererImport','ruleImport','traceImport',
    actual.replace("import('./app-panel/brain-v7.js')",'rendererImport()').replace("import('./stock-brain-rule-projection.js')",'ruleImport()').replace("import('./stock-brain-trace-projection.js')",'traceImport()')+'\nreturn mountDirectStockBrain;')
    (anatomy,stock.zoneNavigationName,stock.stockSnapshotText,stock.invalidStockReading,stock.directStockDeviceLayout,stock.directStockSharedMediaSwitchIds,rendererImport,ruleImport,traceImport);
   f.sandbox.directBrainModule={mountDirectStockBrain(host,options){if(flags.directMetadataMount)metadataMounts.push({host,options});return mount(host,options);}};
  }
  Object.assign(f.sandbox,{sidebar,nav:navNode,history,smallScreen:{matches:flags.mobile===true},setMenu:open=>menuChanges.push(open),connectionZonesLink:null,
   zoneLabelsMenuLink:null,settingsMaintenanceLinks:new Map(),toggle:makeNode('button'),M:model});
  const add=doc.addEventListener.bind(doc);doc.addEventListener=(type,fn,...args)=>{if(type==='click')clickHandler=fn;return add(type,fn,...args);};
 }
 // Real direct owner and real route callbacks; only module resolution and DOM
 // are inert. Import resolves to the exact product stock module, not a facade.
 // The actual W and dynamically imported stock modules share one App
 // realm. The inert VM would otherwise copy arrays into another realm
 // than the exact module's strict trace validator.
 if(flags.directMetadataMount)f.sandbox.Array=Array;
 let exactRelevanceModule='';
 if(flags.directRelevanceJourney||flags.directZoneObservation){
  const inv=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-habitus-inventory.js'),'utf8');
  const exports=[...inv.matchAll(/^\s*export (?:async )?(?:function|const) ([a-zA-Z0-9_]+)/gm)].map(match=>match[1]);
  const body=inv.replace(/^(\s*)export (?=(?:async )?(?:function|const) )/gm,'$1');
  assert(!/^\s*export /m.test(body)&&exports.includes('readDirectStockZoneRelevanceBatch'));
  exactRelevanceModule=';directStockModule=(()=>{'+body+';return {'+exports.join(',')+'};})();';
 }
 let exactObservationLoader='';
 if(flags.directZoneObservation){
  f.parentDoc.defaultView={getComputedStyle:node=>({display:node.cssHidden?'none':'block',visibility:node.cssInvisible?'hidden':'visible'})};
  for(const node of [f.panel,f.frame]){node.hidden=false;node.closest=()=>node.hiddenAncestor?{}:null;node.getClientRects=()=>[{width:20,height:20}];}
  const history=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js'),'utf8').replace(/^export function /gm,'function ');
  assert(!/^\s*(import |export )/m.test(history));
  exactObservationLoader=';const testedZoneObservationModule=(()=>{'+history+';return {projectSelectedStockZoneHistory,reviewSelectedStockZoneObservation};})();'+
   'const originalDirectObservationOwner=ownDirectStockHost;ownDirectStockHost=(active,register,stock,camera,motion)=>originalDirectObservationOwner(active,register,stock,camera,motion,()=>Promise.resolve(testedZoneObservationModule));';
 }
 vm.runInNewContext(borrowedSource+exactRelevanceModule+exactObservationLoader+'\nloadDirectStockInventory=()=>Promise.resolve(directStockModule);\n'+
  (physical?"if(typeof loadDirectStockSceneRules==='function')loadDirectStockSceneRules=()=>directSceneModulePromise;\nif(typeof loadDirectStockBrain==='function'&&typeof directBrainModule!=='undefined')loadDirectStockBrain=()=>Promise.resolve(directBrainModule);\nif(typeof loadDirectStockStyx==='function'&&typeof directStyxModulePromise!=='undefined')loadDirectStockStyx=()=>directStyxModulePromise;\nif(typeof loadDirectStockSceneCapture==='function'&&typeof directSceneCaptureLoad!=='undefined')loadDirectStockSceneCapture=()=>directSceneCaptureLoad();\n":'')+
  chunk(' function clearStockView(',' let zoneNav,')+
  chunk(' function markNativeZoneSidebar(',' function loadNativeZoneSidebar(')+
  chunk(' function markNativeRoute(',' function route(')+
  chunk(' function appStockUnavailable(',' const topbar=')+
  (physical?chunk(' const zoneHistory=',' // Navigation only: restored data')+chunk(' function jumpNativeSidebarZone(',' function enterNativeSidebarZone(')+
   chunk(' function route(',' for(const id of [\'zone-new\',\'zone-edit\'])'):''),f.sandbox);
 const actualOpen=f.sandbox.openNativeView;
 f.sandbox.openNativeView=(...args)=>{opening=actualOpen(...args);return opening;};
 const nav=(next,opts={})=>{opening=null;return f.sandbox.navigate(next,{hash:false,...opts});};
 const finish=async(allow,from=watch.pending.length)=>{
  assert(opening&&typeof opening.then==='function');
  if(allow){await waitForCount(watch.pending,from+4);watch.pending.slice(from).forEach(row=>row.resolve());}
  await opening;return f.sandbox.nativeFacade;
 };
 const clear=async(from=0)=>{await waitForCount(watch.removals,from+4);watch.removals.slice(from).forEach(row=>row.done());await turn();};
 const neutral=()=>nativeHost.children.some(node=>node.attrs?.role==='status'&&/konnte nicht bestätigt/.test(node.textContent));
 const retry=()=>{const button=nativeHost.children.find(node=>node.textContent==='Bestehende HA-Sitzung erneut prüfen');assert(button&&typeof button.click==='function');button.click();opening=vm.runInNewContext('appStockAttempt?.promise',f.sandbox);};
 // Initial actual main route; no custom descriptor or native bootstrap.
 if(physical){assert(f.sandbox.navigate('native-zones',{restoreNative:true}));}else f.sandbox.openNativeView('native-zones');const scope=await finish(adopt,0);
 if(adopt){assert(scope?.connection.connected);assert.equal(scope.panelContract.appDirect,true);
   if(flags.directSetup==='missing_root_label'||flags.directSetup==='no_zone'){
    assert.equal(scope.panelContract.mode,'stock-setup');assert.equal(scope.readDirectStockPublication(),null);
   }else if(physical)assert(scope.readDirectStockPublication().zones.some(zone=>zone.id===anchor&&zone.members.some(member=>member.id===entity)));
   else assert.equal(scope.readDirectStockPublication().zones[0].members[0].id,entity);}
 else{assert.equal(scope,null);assert(neutral());options.attest=true;}
 const pop=async offset=>{assert(physical&&historyRows[cursor+offset]);cursor+=offset;const row=historyRows[cursor],loc=f.sandbox.location,previous=loc.hash;f.sandbox.history.state=row.state;loc.hash=row.hash;loc.href=origin+ingress+loc.hash;
  opening=null;const event=new Event('popstate');Object.defineProperty(event,'state',{value:row.state});f.sandbox.window.dispatchEvent(event);if(previous!==loc.hash)f.sandbox.window.dispatchEvent(new Event('hashchange'));if(opening)await opening;};
 const menu=async next=>{assert(physical&&clickHandler);const href='#ps-'+next;let a=f.sandbox.nav.querySelectorAll('a').find(item=>item.href===href);if(!a){a=makeNode('a');f.sandbox.nav.append(a);}a.href=a.hash=href;opening=null;
  clickHandler({target:a,preventDefault(){},stopImmediatePropagation(){}});if(opening)await opening;};
 const selectZone=async id=>{assert(physical);const button=zoneNavList.querySelectorAll('button').find(row=>row.dataset.zoneAnchor===id);assert(button);opening=null;button.click();if(opening)await opening;};
 const utilityMenu=(href,{trusted=true,intro=false}={})=>{
  assert(physical&&clickHandler);
  const a=makeNode('a');a.href=href;opening=null;
  if(intro){const closest=a.closest;a.closest=s=>s==='.ps-settings-intro'?settingsSection:closest(s);settingsSection.append(a);}
  else f.sandbox.nav.append(a);
  clickHandler({target:a,currentTarget:f.document,isTrusted:trusted,preventDefault(){},stopImmediatePropagation(){}});
  return f.sandbox.appUtility;
 };
 const directSelection=()=>vm.runInNewContext('stockView?.anchor??null',f.sandbox);
 return {f,watch,scope,calls,nav,overview,status,settingsSection,nativeHost,zoneNavList,options,finish,clear,neutral,retry,pop,menu,utilityMenu,selectZone,directSelection,routeEvents,historyRows,menuChanges,brainMounts,brainLoads,metadataMounts,styxMounts,sceneCaptureMounts,sceneCaptureObservers,sceneCaptureLoads,setDirty:value=>dirtyNow=value,
  attempted:()=>vm.runInNewContext('appStockStarted',f.sandbox),pending:()=>opening,
  wire:()=>f.events.slice(),denied:()=>vm.runInNewContext('appStockDenied',f.sandbox),
  stop:async(scope,offset=0)=>{scope.retireDirectStock();await clear(offset);f.assertPassive();}};
}
const directJourneyWire=['attest','auth/current_user','config/label_registry/list','config/area_registry/list','config/entity_registry/list'];
const directJourneyExpected=(actual)=>{assert.deepEqual(actual.slice(0,2),directJourneyWire.slice(0,2));assert.deepEqual(actual.slice(2).sort(),directJourneyWire.slice(2).sort());};
test('direct App admitted Core version rejects unsupported patches before wire and states pending HAOS/Ingress acceptance, not login',async()=>{
 for(const version of ['2026.12.2','2026.12.4','2027.1.0','2026.12.3b1']){
  const j=await normalSettingsJourney({adopt:false,coreVersion:version}),{f}=j;
  assert.deepEqual(f.events,[],version+' no attestation or registry read for unqualified host');assert(j.neutral());
  assert(j.nativeHost.children.some(node=>node.textContent.includes('Derzeit zugelassene direkte Kombination: Home Assistant Core 2026.12.3')&&node.textContent.includes('Supervisor 2026.12.4')&&node.textContent.includes('Vollständige HAOS-/Ingress-Abnahme noch offen')),version+' explicit admitted combination, not actual acceptance');
  assert(!j.nativeHost.children.some(node=>/Mit Home Assistant verbinden|Nativen Einstieg öffnen/.test(node.textContent)));f.assertPassive();
 }
 const j=await normalSettingsJourney({adopt:false,coreVersion:'2026.12.3'});
 assert.deepEqual(j.f.events,['attest'],'qualified version alone never confirms session');assert(j.neutral());j.f.assertPassive();
});
test('P0 normal settings menu return reattests same confirmed owning session, never resumes its old selected scope or falls back',async()=>{
 const j=await normalSettingsJourney(),{f,scope}=j,old=scope.readDirectStockPublication();
 const before=f.events.length;assert.equal(j.nav('config'),true);await j.clear();
 assert.equal(old.current(),false);assert.equal(scope.readDirectStockPublication(),null);assert(j.attempted());assert.equal(j.settingsSection.hidden,false);assert.equal(f.events.length,before);
 assert(j.nav('native-zones',{nativeZone:{anchor:null,room:null}}));const fresh=await j.finish(true,4);
 assert(fresh?.connection.connected&&fresh!==scope);assert.notEqual(fresh.readDirectStockPublication().current,old.current);assert.equal(old.current(),false);assert.deepEqual(j.calls,[]);
 directJourneyExpected(f.events.slice(before));assert.equal(j.overview.href,'#ps-native-zones');assert.equal(j.zoneNavList.children.length,1);await j.stop(fresh,4);
});
test('P0 normal owning return stays one-shot, exact same actor/socket/frame and real scope loss, no automatic retry after denial',async()=>{
 for(const mutation of ['socket','actor','admin','send','root','frame','route','hidden']){
  const j=await normalSettingsJourney(),{f,scope}=j;assert(j.nav('config'));await j.clear();
  const original={socket:f.connection.socket,user:f.root.hass.user,frame:f.frame.contentWindow,panel:f.root.hass.panels['pilotsuite-zone'],send:f.connection.sendMessagePromise,root:f.parentDoc.querySelector,route:f.parent.location.pathname,hidden:f.document.hidden};
  if(mutation==='socket')f.connection.socket={readyState:1};
  if(mutation==='actor')f.root.hass.user={id:'c'.repeat(32),is_admin:true};
  if(mutation==='admin')f.root.hass.user={id:actor,is_admin:false};
  if(mutation==='send')f.connection.sendMessagePromise=async()=>{throw Error('wrong sender');};
  if(mutation==='root')f.parentDoc.querySelector=()=>({...f.root});
  if(mutation==='frame')f.frame.contentWindow={};
  if(mutation==='route')f.parent.location.pathname='/other';
  if(mutation==='hidden')f.document.hidden=true;
  const before=f.events.length;assert(j.nav('native-zones',{nativeZone:{anchor:null,room:null}}));assert.equal(await j.finish(false),null,mutation);assert(j.denied(),mutation);
  assert.equal(f.events.length,before,mutation);assert.equal(scope.connection.connected,false);if(mutation!=='hidden')assert(j.neutral(),mutation);
  Object.assign(f.connection,{socket:original.socket,sendMessagePromise:original.send});f.root.hass.user=original.user;f.frame.contentWindow=original.frame;f.parentDoc.querySelector=original.root;f.parent.location.pathname=original.route;f.document.hidden=original.hidden;
  if(original.panel===undefined)delete f.root.hass.panels['pilotsuite-zone'];else f.root.hass.panels['pilotsuite-zone']=original.panel;
  assert(j.nav('config'));assert(j.nav('native-zones',{nativeZone:{anchor:null,room:null}}));assert.equal(await j.finish(false),null);assert(j.neutral());assert.equal(f.events.length,before);assert.equal(j.overview.href,'#ps-native-zones');f.assertPassive();
 }
});
test('direct migration marker settings return still requires fresh exact stock owner and never revives old lease',async()=>{
 const j=await normalSettingsJourney(),{f,scope}=j,old=scope.readDirectStockPublication();
 assert(j.nav('config'));await j.clear();assert.equal(old.current(),false);
 f.root.hass.panels['pilotsuite-zone']=retiredNativeDescriptor();const before=f.events.length;
 assert.equal(vm.runInNewContext('borrowedHost()',f.sandbox),null);
 assert(j.nav('native-zones',{nativeZone:{anchor:null,room:null}}));const fresh=await j.finish(true,4);
 assert(fresh?.connection.connected&&fresh!==scope);assert.equal(old.current(),false);
 directJourneyExpected(f.events.slice(before));assert.equal(f.retirementWatches.length,0);assert.equal(f.retirementStops.length,0);
 await j.stop(fresh,4);
});
test('P0 normal settings witness survives reselecting same settings and dirty refusal but not an unconfirmed prior borrow',async()=>{
 const j=await normalSettingsJourney();assert(j.nav('config'));await j.clear();assert(j.nav('config'));const before=j.f.events.length;j.setDirty(true);
 assert.equal(j.nav('native-zones',{nativeZone:{anchor:null,room:null}}),false);assert.equal(j.f.events.length,before);assert.equal(j.pending(),null);
 j.setDirty(false);assert(j.nav('native-zones',{nativeZone:{anchor:null,room:null}}));const fresh=await j.finish(true,4);assert(fresh?.connection.connected);directJourneyExpected(j.f.events.slice(before));await j.stop(fresh,4);
 const denied=await normalSettingsJourney({adopt:false});assert(denied.nav('config'));const old=denied.f.events.length;assert(denied.nav('native-zones'));assert.equal(await denied.finish(false),null);assert.equal(denied.f.events.length,old);assert(denied.neutral());
 // Existing explicitly labelled settings connection retry remains available.
 assert(denied.nav('config'));assert(denied.nav('native-zones',{connectionReturn:true}));const retry=await denied.finish(true,0);assert(retry?.connection.connected);directJourneyExpected(denied.f.events.slice(old));await denied.stop(retry);
});
test('P0 main owning direct facade populates primary Habitus menu without native attestation or alternate cockpit',async()=>{
 const j=await normalSettingsJourney(),{f,scope,overview}=j;
 assert.equal(overview.href,'#ps-native-zones');assert.equal(j.zoneNavList.children.length,1);
 assert.equal(j.zoneNavList.children[0].children[0].dataset.zoneAnchor,anchor);directJourneyExpected(f.events);assert(!f.root.hass.panels['pilotsuite-zone']);
 const before=f.events.length;await j.stop(scope);assert(j.neutral());assert.equal(j.zoneNavList.children.length,0);assert.equal(overview.href,'#ps-native-zones');assert.equal(f.events.length,before);
});
test('P0 confirmed direct mode keeps failed ordinary return neutral until an explicit fresh retry; no automatic reads or cockpit hop',async()=>{
 const j=await normalSettingsJourney(),{f,scope}=j;assert(j.nav('config'));await j.clear();const before=f.events.length;
 j.options.attest=false;assert(j.nav('native-zones'));assert.equal(await j.finish(false),null);assert.deepEqual(f.events.slice(before),['attest']);
 assert(j.nav('native-zones'));assert.equal(await j.finish(false),null);assert(j.neutral());assert.deepEqual(f.events.slice(before),['attest']);
 assert.equal(j.overview.href,'#ps-native-zones');assert.equal(scope.connection.connected,false);
 j.options.attest=true;j.retry();const renewed=await j.finish(true,4);assert(renewed?.connection.connected&&renewed!==scope);directJourneyExpected(f.events.slice(before+1));await j.stop(renewed,4);
});
test('P0 discarded captured settings witness cannot re-arm from presentation preference after explicit retirement',async()=>{
 const j=await normalSettingsJourney(),{f,scope}=j;assert(j.nav('config'));await j.clear();const before=f.events.length;
 vm.runInNewContext('retireBorrowedFacade();',f.sandbox);
 assert(j.nav('native-zones'));assert.equal(await j.finish(false),null);assert(j.neutral());assert.equal(f.events.length,before);assert.equal(scope.connection.connected,false);f.assertPassive();
});
test('P0 unrelated native route consumes settings witness without rearming any Brain route or replaying old zone scope',async()=>{
 const j=await normalSettingsJourney(),{f,scope}=j;assert(j.nav('config'));await j.clear();const before=f.events.length;
 assert(j.nav('native-brain'));assert.equal(await j.finish(false),null);assert(j.neutral());assert.equal(f.events.length,before);assert.equal(scope.connection.connected,false);
 assert(j.nav('config'));assert(j.nav('native-zones'));assert.equal(await j.finish(false),null);assert(j.neutral());assert.equal(f.events.length,before);f.assertPassive();
});

test('grouped presentation joins only exact admitted stock registry device IDs, no extra wire and sticky stale loss',async()=>{
 const id='1'.repeat(32),other='2'.repeat(32),secondary='switch.fixture',media='media_player.fixture';
 const selected={zone:'Fixture',presence:'on',members:[{entity,name:'Lamp',device_id:other},{entity:'climate.fixture',name:'Climate'}],sensors:{items:[],truncated:false}};
 const f=fixture({watch:true,stockExtras:true,selected}),facade=await f.run();
 // The additional plain-admin payload field is presentation information
 // for the direct App, not the borrowed host's registry admission.
 selected.members.find(row=>row.entity===secondary).device_id=other;
 for(const key of [entity,secondary,media,'light.foreign'])f.root.hass.entities[key].device_id=id;
 f.root.hass.entities['climate.fixture'].device_id=other;
 await facade.callWS({type:ns+'workspace'});const data=await facade.callWS({type:ns+'workspace',anchor});
 assert.equal(data.members.find(row=>row.entity===entity).device_id,other);
 assert.equal(data.members.find(row=>row.entity===secondary).device_id,other);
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
test('owning direct old registry notice cannot affect new explicit same-actor/settings return, no native retirement watch',async()=>{
 const j=await normalSettingsJourney(guardedAppFlags),{f,scope,watch}=j;assert.equal(f.retirementWatches.length,0);const old=watch.pending[0];
 const before=f.events.length;assert(j.nav('config'));await j.clear();assert.equal(scope.connection.connected,false);assert.equal(f.events.length,before);
 assert(j.nav('native-zones'));const fresh=await j.finish(true,4);assert(fresh?.connection.connected&&fresh!==scope);assert.equal(f.retirementWatches.length,0);
 directJourneyExpected(f.events.slice(before));old.callback({revoked:true});assert(fresh.connection.connected);assert.equal(scope.connection.connected,false);
 const now=f.events.length;watch.pending[4].callback({});assert.equal(fresh.connection.connected,false);assert.equal(fresh.readDirectStockPublication(),null);assert.equal(f.events.length,now);await j.clear(4);
 assert(vm.runInNewContext('borrowedHost()',f.sandbox));f.assertPassive();
});
test('owning direct expected denial stays neutral, not automatic cockpit/standalone or repeated borrow; explicit retry only',async()=>{
 const j=await normalSettingsJourney({...guardedAppFlags,adopt:false}),{f}=j;assert.equal(f.retirementWatches.length,0);
 assert(j.nav('config'));const before=f.events.length;assert(j.nav('native-zones'));assert.equal(await j.finish(false),null);assert(j.neutral());assert.equal(f.events.length,before);
 j.retry();const scope=await j.finish(true,0);assert(scope?.connection.connected);directJourneyExpected(f.events.slice(before));assert.equal(f.retirementWatches.length,0);await j.stop(scope);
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


const directStockModulePromise=import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-habitus-inventory.js'),'utf8')).toString('base64'));
async function directOwnerFixture(flags={}){
 const f=fixture(flags),watch=registryFixture(f),module=await directStockModulePromise;
 const originalE=f.sandbox.E;
 f.sandbox.E=(...args)=>{const node=originalE(...args);node.getClientRects=()=>node.isConnected?[{width:24,height:16}]:[];return node;};
 f.sandbox.B=(label,fn)=>Object.assign(f.sandbox.E('button',label),{click:fn});
 const rows={entities:[{entity_id:anchor,id:'a'.repeat(32),labels:['habitus_zone','fixture'],area_id:'x'},{entity_id:entity,id:'b'.repeat(32),labels:['fixture']},{entity_id:'sensor.foreign',labels:['foreign']}],
  labels:[{label_id:'habitus_zone'},{label_id:'fixture'},{label_id:'foreign'}],areas:[{area_id:'x',labels:['fixture']} ]};
 if(flags.directHabitusEngine)rows.labels.push({label_id:'pilotsuite_light_dynamic'},{label_id:'pilotsuite_light_mood'});
 if(flags.directZoneEnd)rows.labels.push({label_id:'pilotsuite_zone_end'});
 if(flags.directZoneEditor){
  Object.assign(rows.entities[1],{platform:'fixture',hidden_by:null,disabled_by:null});
  Object.assign(rows.entities[2],{id:'d'.repeat(32),platform:'fixture',hidden_by:null,disabled_by:null});
  Object.assign(f.root.hass.entities[entity],{platform:'fixture',labels:['fixture']});
  f.root.hass.entities['sensor.foreign']={entity_id:'sensor.foreign',platform:'fixture',labels:['foreign']};
 }
 if(flags.directEffectFixture)Object.assign(rows.entities[1],{platform:'fixture',unique_id:'unrelated_fixture',hidden_by:null,disabled_by:null});
 const byType={'config/entity_registry/list':'entities','config/label_registry/list':'labels','config/area_registry/list':'areas'};
 f.root.hass.states={[anchor]:{entity_id:anchor,state:'on',attributes:{device_class:'occupancy'}},[entity]:{entity_id:entity,state:'on',attributes:{brightness:128}},'sensor.foreign':{entity_id:'sensor.foreign',state:'21',attributes:{private:'never'}}};
 if(flags.directMembers)for(const [i,spec] of flags.directMembers.entries()){
  const row={entity_id:spec.id,id:spec.registryId??String(i+3).repeat(32),labels:spec.labels??['fixture'],platform:spec.platform,
   ...(spec.deviceId?{device_id:spec.deviceId,hidden_by:null,disabled_by:null}:{}),
   ...(spec.metadataId!==undefined?{unique_id:spec.metadataId,hidden_by:null,disabled_by:null}:{}),
   ...(flags.directCamera&&spec.id.startsWith('camera.')?{area_id:spec.areaId??null,device_id:spec.deviceId??null,hidden_by:null,disabled_by:null}:{}),
   ...(flags.directNumericHistory&&spec.id.startsWith('sensor.')?{hidden_by:null,disabled_by:null}:{}),
   ...(flags.directHabitusEngine?{area_id:spec.areaId??null,hidden_by:spec.hiddenBy??null,disabled_by:spec.disabledBy??null}:{}),
   ...(flags.directZoneEnd&&spec.id.startsWith('script.')?{area_id:spec.areaId??null,device_id:null,entity_category:null,hidden_by:spec.hiddenBy??null,disabled_by:spec.disabledBy??null}:{}),
   ...(flags.directEffectFixture||flags.directZoneEditor?{hidden_by:spec.hiddenBy??null,disabled_by:spec.disabledBy??null}:{}),...(flags.directSceneActivation&&spec.sceneLeaf?{translation_key:spec.translationKey??'hue_light',modified_at:1700000000,area_id:'x',hidden_by:spec.hiddenBy??null,disabled_by:spec.disabledBy??null}:{}),
   ...(flags.directSceneCapture&&spec.captureLeaf?{translation_key:spec.translationKey??'hue_light',modified_at:1700000000,hidden_by:spec.hiddenBy??null,disabled_by:spec.disabledBy??null}:{}),
   ...(flags.directSceneCapture&&spec.captureZWaveLeaf?{translation_key:spec.translationKey??null,modified_at:1700000000,hidden_by:spec.hiddenBy??null,disabled_by:spec.disabledBy??null,
    ...(spec.omitEntityCategory?{}:{entity_category:spec.entityCategory??null})}:{}),
   ...(flags.directSceneActivation&&spec.departureBinarySwitch?{translation_key:spec.translationKey??null,modified_at:1700000000,area_id:'x',hidden_by:spec.hiddenBy??null,disabled_by:spec.disabledBy??null}:{})};rows.entities.push(row);
  f.root.hass.entities[spec.id]={...row,hidden:!!((flags.directHabitusEngine||flags.directEffectFixture)&&spec.hiddenBy),disabled:!!((flags.directHabitusEngine||flags.directEffectFixture)&&spec.disabledBy)};
  if(flags.directZoneEditor&&Object.hasOwn(spec,'editorUid')){
   const live=f.root.hass.entities[spec.id];row.unique_id=spec.editorUid;
   if(!flags.editorCompactId)delete live.id;
   if(flags.editorUIDAccessor)Object.defineProperty(live,'unique_id',{enumerable:true,configurable:true,get(){assert.fail('never invoke compact UID getter');}});
   else if(Object.hasOwn(flags,'editorLiveUID'))live.unique_id=flags.editorLiveUID;
  }
  if(flags.directPlan){const live=f.root.hass.entities[spec.id];delete live.id;delete live.hidden_by;delete live.disabled_by;if(spec.liveId!==undefined)live.id=spec.liveId;}
  if(spec.metadataId!==undefined){const compact=f.root.hass.entities[spec.id];delete compact.id;delete compact.unique_id;delete compact.hidden_by;delete compact.disabled_by;}
  if(!flags.directHabitusEngine||!spec.missingState)f.root.hass.states[spec.id]={entity_id:spec.id,state:spec.state,attributes:{...spec.attrs}};
  if(spec.id.startsWith('climate.'))f.root.hass.config.unit_system={temperature:'°C'};
 }
 if(flags.directSecondZone){
  const row={entity_id:'binary_sensor.fixture_b',id:'f'.repeat(32),labels:['habitus_zone','fixture_b'],area_id:'y',name:flags.directZoneCollision?'Bu\u0308ro':'Fixture B'};
  rows.entities.push(row);rows.labels.push({label_id:'fixture_b'});rows.areas.push({area_id:'y',labels:['fixture_b']});
  f.root.hass.entities[row.entity_id]={...row,hidden:false,disabled:false};f.root.hass.states[row.entity_id]={entity_id:row.entity_id,state:'on',attributes:{device_class:'occupancy',friendly_name:'Fixture B'}};
  if(flags.directZoneCollision){
   f.root.hass.states[anchor].attributes.friendly_name='Büro';
   const c={entity_id:'binary_sensor.fixture_c',id:'e'.repeat(32),labels:['habitus_zone','fixture_c'],area_id:'z',name:'Büro ('+anchor+')'};
   rows.entities.push(c);rows.labels.push({label_id:'fixture_c'});rows.areas.push({area_id:'z',labels:['fixture_c']});
   f.root.hass.entities[c.entity_id]={...c,hidden:false,disabled:false};
   f.root.hass.states[c.entity_id]={entity_id:c.entity_id,state:'off',attributes:{device_class:'occupancy'}};
  }
 }
 if(flags.directPlan){
  f.sandbox.window.PilotSuiteNativeHabitusLayout=require('../pilotsuite/pilotsuite/web/native-habitus-layout.js');
  if(flags.directDevices)f.root.hass.devices=Object.fromEntries(flags.directDevices.map(row=>[row.id,{...row}]));
 }
 if(flags.directSceneActivation&&flags.directSceneDevices)f.root.hass.devices=Object.fromEntries(flags.directSceneDevices.map(row=>[row.id,{...row}]));
 if(flags.directSceneCapture){
  f.root.hass.devices=Object.fromEntries((flags.directDevices??[]).map(row=>[row.id,{...row}]));
  rows.entities.push({entity_id:'light.foreign',id:'ee'.repeat(16),labels:['foreign'],platform:'fixture',hidden_by:null,disabled_by:null});
  f.root.hass.entities['light.foreign']={entity_id:'light.foreign',platform:'fixture',labels:['foreign']};
 }
 if(flags.directPartial){
  const row={entity_id:'binary_sensor.hidden_root',id:'8'.repeat(32),labels:['habitus_zone','hidden_root'],hidden_by:'user',disabled_by:null};
  rows.labels.push({label_id:'hidden_root'});rows.entities.push(row);f.root.hass.entities[row.entity_id]={...row,hidden:true};
 }
  if(flags.directMotion){
   f.parent.location=new URL(origin+'/'+slug);
   for(const [i,row] of rows.entities.entries()){
    if(!row.id)row.id=(i+100).toString(16).padStart(32,'0');
    row.platform??='fixture';row.hidden_by??=null;row.disabled_by??=null;
    if(row.entity_id.startsWith('binary_sensor.'))row.unique_id??='motion/private/'+row.entity_id;
    const compact={entity_id:row.entity_id,platform:row.platform,labels:[...row.labels],hidden:row.hidden_by?true:undefined};
    if(row.area_id!==undefined)compact.area_id=row.area_id;
    f.root.hass.entities[row.entity_id]=compact;
   }
   f.sandbox.isSecureContext=true;f.sandbox.crypto=require('node:crypto').webcrypto;f.sandbox.TextEncoder=TextEncoder;
   const fetchAuth=f.sandbox.fetch;
   f.sandbox.fetch=async(url,options)=>{
    if(flags.relevanceLocalReply&&url.href===origin+ingress+'api/v1/motion-relevance-choice'){
     assert.deepEqual(plain(options.headers),{'Content-Type':'application/json','X-PilotSuite-Expected-Actor':actor});
     assert.equal(options.method,'POST');assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');assert.equal(options.credentials,'same-origin');
     assert.equal(options.signal,undefined,'never abort a dispatched local mutation as settlement');
      const body=JSON.parse(options.body);
      const roots=rows.entities.filter(row=>row.labels.includes('habitus_zone')&&row.labels.includes(body.label_id));
      assert.equal(roots.length,1);const root=roots[0];
      const rootDigest=require('node:crypto').createHash('sha256').update('PilotSuite motion candidate identity v1\0'+JSON.stringify([body.nonce,'binary_sensor',root.platform,root.unique_id])).digest('hex');
      assert.deepEqual(body.anchor,{entity:root.entity_id,digest:rootDigest});
      f.events.push(['relevance-local',body]);
     const reply=await flags.relevanceLocalReply(body);
     return {ok:reply.status===200,status:reply.status,headers:new Map([['content-type','application/json']]),json:async()=>reply.body};
    }
    if(url.href!==origin+ingress+'api/v1/motion-provenance')return fetchAuth(url,options);
    assert.deepEqual(plain(options.headers),{'Content-Type':'application/json','X-PilotSuite-Expected-Actor':actor});
    assert.equal(options.method,'POST');assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');assert.equal(options.credentials,'same-origin');
    const body=JSON.parse(options.body);f.events.push(['motion-local',body]);
    const result=await flags.motionLocalReply(body);
    return {ok:true,status:200,headers:new Map([['content-type','application/json']]),json:async()=>result};
   };
  }

 if(flags.directCamera){
  f.parent.location=new URL(origin+'/'+slug);f.parent.Response=Response;
  f.root.hass.areas=Object.fromEntries(rows.areas.map(row=>[row.area_id,{...row}]));
  f.root.hass.entities[anchor]={...rows.entities[0],hidden:false,disabled:false};
  f.root.hass.devices=Object.fromEntries((flags.cameraDevices??[]).map(row=>[row.id,{...row}]));
  f.root.hass.hassUrl=function(path){assert.equal(this,f.root.hass);return origin+path;};
  f.root.hass.fetchWithAuth=async function(path,options){
   assert.equal(this,f.root.hass);assert.deepEqual(Object.keys(options).sort(),['cache','credentials','method','redirect','signal']);
   assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.equal(options.credentials,'same-origin');
   assert(options.signal instanceof AbortSignal);
   f.events.push(['camera-snapshot',path]);return flags.cameraResponse?.(path,options)??new Response(null);
  };
  f.document.isConnected=true;f.document.defaultView={getComputedStyle:node=>({display:node.hidden?'none':'block',visibility:'visible'})};
  const baseE=f.sandbox.E;
  f.sandbox.E=(...args)=>{
   const node=baseE(...args);node.ownerDocument=f.document;
   Object.defineProperty(node,'parentNode',{get:()=>node.parent??null,configurable:true});
   Object.defineProperty(node,'isConnected',{get:()=>node.parent?.isConnected===true,configurable:true});
   node.remove=()=>{if(node.parent?.children)node.parent.children=node.parent.children.filter(row=>row!==node);node.parent=null;};
   node.getAttribute=key=>node.attrs[key]??null;
   if(args[0]==='video')node.canPlayType=type=>type==='application/vnd.apple.mpegurl'&&flags.cameraHls!==false?'probably':'';
   return node;
  };
  f.sandbox.directCameraModule=flags.cameraModule;
 }

  if(flags.directSetup){
   const mode=flags.directSetup;
   rows.entities.forEach((row,i)=>{
    row.id??=(i+12).toString(16).padStart(32,'0');row.platform??='fixture';
    if(mode!=='available')row.labels=row.labels.filter(tag=>tag!=='habitus_zone');
   });
   if(mode==='missing_root_label'||mode==='duplicate'||mode==='dangling'||mode==='malformed')rows.labels=rows.labels.filter(row=>row.label_id!=='habitus_zone');
   if(mode==='duplicate')rows.entities[2].id=rows.entities[1].id;
   if(mode==='dangling')rows.entities[0].labels.push('habitus_zone');
   if(mode==='malformed')delete rows.entities[2].id;
   f.root.hass.entities=Object.fromEntries(rows.entities.map(row=>[row.entity_id,{...row,labels:[...row.labels]}]));
   f.root.hass.areas=Object.fromEntries(rows.areas.map(row=>[row.area_id,{...row,labels:[...row.labels]}]));
   f.root.hass.labels=Object.fromEntries(rows.labels.map(row=>[row.label_id,{...row}]));
   f.parent.location=new URL(origin+'/'+slug);f.parent.history={state:null};f.setupMessages=[];
   f.parent.postMessage=function(message,targetOrigin){assert.equal(this,f.parent);f.setupMessages.push([plain(message),targetOrigin]);};
  }
 if(flags.directTimeline){
  for(const [i,row] of rows.entities.entries()){
   row.id??=(i+120).toString(16).padStart(32,'0');row.platform??='fixture';
   row.hidden_by??=null;row.disabled_by??=null;
   f.root.hass.entities[row.entity_id]={...row,labels:[...row.labels]};
  }
  f.parentDoc.defaultView={getComputedStyle:node=>({display:node.hidden?'none':'block',visibility:'visible'})};
  f.panel.ownerDocument=f.parentDoc;
  for(const node of [f.panel,f.frame])node.getClientRects=()=>[{width:200,height:180}];
 }
 if(flags.directNumericHistory){
  f.parent.location=new URL(origin+'/'+slug);
  f.document.isConnected=true;f.document.defaultView={getComputedStyle:node=>({display:node.hidden?'none':'block',visibility:'visible'})};
  const timelineObservers=[];
  if(flags.directTimeline)f.document.defaultView.MutationObserver=class{
   constructor(callback){this.callback=callback;this.targets=new Set();this.records=[];this.active=true;timelineObservers.push(this);}
   observe(node){this.targets.add(node);}
   takeRecords(){return this.records.splice(0);}
   disconnect(){this.active=false;this.records=[];this.targets.clear();}
  };
  const baseE=f.sandbox.E;
  const make=(...args)=>{
   const node=baseE(...args);node.ownerDocument=f.document;node.tagName=args[0].toUpperCase();
   if(flags.directAfterrun){
    node.nodeType=1;
    if(flags.afterrunTextNodes){
     // Optional inert DOM text-node witness. Keep the existing fake element
     // layout, but model actual Text identity, parent, characterData records
     // and removal so the production text-node branch is exercised.
     let textNode=null;
     const makeText=value=>{
      let data=String(value);const leaf={nodeType:3,ownerDocument:f.document,parent:node,childNodes:[],children:[],
       get parentNode(){return this.parent??null;},get isConnected(){return this.parent?.isConnected===true;},
       get textContent(){return data;},set textContent(value){this.data=value;},
       get data(){return data;},set data(value){data=String(value);for(const observer of timelineObservers)if(observer.active&&observer.targets.has(this))observer.records.push({type:'characterData',target:this});},
       remove(){const parent=this.parent;if(parent?._removeText?.(this)!==true&&parent?.children)parent.children=parent.children.filter(row=>row!==this);this.parent=null;
        for(const observer of timelineObservers)if(observer.active&&observer.targets.has(parent))observer.records.push({type:'childList',target:parent,removedNodes:[this]});}};
      return leaf;
     };
     node._removeText=leaf=>{if(textNode!==leaf)return false;textNode=null;return true;};
     const initial=node.textContent;if(initial)textNode=makeText(initial);
     Object.defineProperty(node,'textContent',{get:()=>textNode?.data??'',set:value=>{textNode?.remove();if(value!=='')textNode=makeText(value);},configurable:true});
     Object.defineProperty(node,'childNodes',{get:()=>[...(textNode?[textNode]:[]),...node.children]});
    }else Object.defineProperty(node,'childNodes',{get:()=>node.children});
   }
   Object.defineProperty(node,'parentNode',{get:()=>node.parent??null,configurable:true});
   Object.defineProperty(node,'isConnected',{get:()=>node.parent?.isConnected===true,configurable:true});
   node.remove=()=>{const parent=node.parent;if(parent?.children)parent.children=parent.children.filter(row=>row!==node);node.parent=null;
    for(const observer of timelineObservers)if(observer.active&&observer.targets.has(parent))observer.records.push({type:'childList',target:parent,removedNodes:[node]});};
   node.getAttribute=key=>node.attrs[key]??null;node.closest=()=>null;
   const priorReplace=node.replaceChildren.bind(node);node.replaceChildren=(...rows)=>{for(const child of node.children)child.parent=null;node.textContent='';priorReplace(...rows);};
   return node;
  };
  f.sandbox.E=make;f.sandbox.B=(label,fn)=>Object.assign(make('button',label),{click:fn});
  f.document.createElement=make;f.document.createElementNS=(_,tag)=>make(tag);
  const native=make('div');native.parent=f.document;f.sandbox.nativeHost=native;
  f.sandbox.directSensorHistoryModule=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js'),'utf8')).toString('base64'));
  const renderer=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/app-panel/brain-v7.js'),'utf8');
  f.sandbox.directSensorGraphModule=vm.runInNewContext(renderer.replace(/^import .*\n/,'').replaceAll('export function','function')+';({drawCompactSensorHistory})',{});
 }
 if(flags.metadataReply||flags.sceneMetadataReply)f.parent.location=new URL(origin+'/'+slug);
 if(flags.sceneMetadataReply)f.root.hass.callApi=async function(method,path){assert.equal(this,f.root.hass);f.events.push(['api',method,path]);return flags.sceneMetadataReply(method,path);};
 f.connection.sendMessagePromise=async function(request){assert.equal(this,f.connection);
  if(flags.subroomReply&&request.type==='lovelace/config'){
   assert.deepEqual(plain(request),{type:'lovelace/config',url_path:'habitus-zonen'});
   f.events.push(plain(request));return flags.subroomReply();
  }
  if(flags.directMotion&&request.type==='history/history_during_period'){f.events.push(plain(request));return flags.motionReply(request);}
  if(flags.directNumericHistory&&request.type==='history/history_during_period'){f.events.push(plain(request));return flags.sensorHistoryReply(request);}
  if(flags.metadataReply&&['automation/config','trace/list','trace/get'].includes(request.type)){f.events.push(plain(request));return flags.metadataReply(request);}
  if(flags.directCamera&&['camera/capabilities','camera/stream'].includes(request.type)){f.events.push(plain(request));return flags.cameraReply?.(request)??(request.type==='camera/capabilities'?{frontend_stream_types:['hls'],two_way_audio:false}:{url:'/api/hls/fixture/playlist.m3u8'});}
  assert.deepEqual(plain(Object.keys(request)),['type']);f.events.push(request.type);
  if(request.type==='auth/current_user')return flags.actorReply?await flags.actorReply(f.root.hass.user):f.root.hass.user;
  assert(Object.hasOwn(byType,request.type),'no custom WS or other call');
  await flags.holdRead?.(request);return rows[byType[request.type]];
 };
 f.sandbox.directStockModule=module;
 f.sandbox.directActive=true;
 f.sandbox.registeredRetire=null;
  const run=()=>{
   if(flags.directAfterrun){
    // Real selected source modules in the same realm as the App owner.
    const source=(leaf,exports)=>'(()=>{'+fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web',leaf),'utf8')
     .replace(/^(\s*)export (?=(?:async )?(?:function|const) )/gm,'$1')+';return {'+exports+'};})()';
    const inv=source('stock-habitus-inventory.js','readDirectStockRegistrySnapshot,projectDirectStockHabitus,classifyDirectStockZoneSetup');
    const rule=source('stock-brain-rule-projection.js','projectDirectStockAfterrunReference:typeof projectDirectStockAfterrunReference===\'function\'?projectDirectStockAfterrunReference:null');
    const renderer=source('app-panel/afterrun-review-v1.js','drawObservedGaps');
    return vm.runInNewContext(borrowedSource+';const afterrunStock='+inv+';const afterrunRule='+rule+';const afterrunRenderer='+renderer+
     ';ownDirectStockHost(()=>directActive,fn=>registeredRetire=fn,()=>Promise.resolve(afterrunStock),undefined,undefined,()=>Promise.resolve(directSensorHistoryModule),undefined,()=>Promise.resolve(afterrunRule),()=>Promise.resolve(afterrunRenderer))',f.sandbox);
   }
   if(flags.directNumericHistory)return vm.runInNewContext(borrowedSource+';ownDirectStockHost(()=>directActive,fn=>registeredRetire=fn,()=>Promise.resolve(directStockModule),undefined,undefined,()=>Promise.resolve(directSensorHistoryModule),()=>Promise.resolve(directSensorGraphModule))',f.sandbox);
   if(!flags.directMotion)return vm.runInNewContext(borrowedSource+';ownDirectStockHost(()=>directActive,fn=>registeredRetire=fn,()=>Promise.resolve(directStockModule)'+(flags.directCamera?',()=>Promise.resolve(directCameraModule)':'')+')',f.sandbox);
   // The genuine modules and owning workspace share the App realm in
   // production. Exact module bodies in the same VM realm, no permissive
   // cross-realm identity adapter or replacement projector/reducer.
   const inv=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-habitus-inventory.js'),'utf8');
   const motion=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-brain-motion.js'),'utf8');
   const deexport=source=>source.replace(/^(\s*)export (?=(?:async )?(?:function|const) )/gm,'$1');
   assert(!/^\s*export /m.test(deexport(inv)));
   const needle="import {zoneNavigationName,readStockHabitusInventory} from './stock-habitus-inventory.js';";
   assert.equal(motion.split(needle).length,2);
   const stockCode='(()=>{'+deexport(inv)+';return {readDirectStockRegistrySnapshot,projectDirectStockHabitus,readDirectStockMotionBatch,readDirectStockZoneRelevanceBatch,zoneNavigationName,readStockHabitusInventory};})()';
   const motionCode='(()=>{'+deexport(motion.replace(needle,'const {zoneNavigationName,readStockHabitusInventory}=localMotionStock;'))+';return {readStockMotionOverview};})()';
   return vm.runInNewContext(borrowedSource+';const localMotionStock='+stockCode+';const localMotionReader='+motionCode+
    ';ownDirectStockHost(()=>directActive,fn=>registeredRetire=fn,()=>Promise.resolve(localMotionStock),undefined,()=>Promise.resolve(localMotionReader))',f.sandbox);
  };

 return {f,watch,run};
}
async function finishDirectOwner(work,watch){await waitForCount(watch.pending,4);watch.pending.forEach(x=>x.resolve());return await work;}
async function finishDirectOff(watch,n){await waitForCount(watch.removals,n);watch.removals.forEach(x=>x.done());}
test('direct stock owner four ACK before only three reads, same current roster lease and live State replacement',async()=>{
 const {f,watch,run}=await directOwnerFixture(),work=run();await waitForCount(watch.pending,4);
 assert.deepEqual(f.events,['attest','auth/current_user']);
 assert.deepEqual(watch.pending.map(x=>x.event),['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated']);
 watch.pending.slice(0,3).forEach(x=>x.resolve());await turn();assert.equal(f.events.length,2);watch.pending[3].resolve();
 const scope=await work;assert(scope);assert.deepEqual(plain(scope.panelContract),{mode:'stock',appDirect:true});
 assert.equal(scope.callWS,undefined);assert.equal(scope.states,undefined);assert.equal(scope.connection.sendMessagePromise,undefined);
 const first=scope.readDirectStockPublication();assert(first.current());assert(first.completeRoster);assert.equal(first.zones.length,1);assert.equal(first.zones[0].members.length,1);
 assert.deepEqual(Object.keys(first).sort(),['completeRoster','current','status','zones']);assert(Object.isFrozen(first)&&Object.isFrozen(first.zones));
 let updates=0,retired=0;const listener=scope.watchDirectStockPublication(next=>{assert.equal(next.current,first.current);updates++;},()=>retired++);
 assert(listener);f.tick();const before=f.events.length;
 f.root.hass.states={...f.root.hass.states,[anchor]:{...f.root.hass.states[anchor],state:'off'}};
 f.tick();const next=scope.readDirectStockPublication();assert.equal(next.current,first.current);assert(first.current());assert(next.current());assert.equal(next.zones[0].presence,'off');assert.equal(first.zones[0].presence,'on');assert(updates>=2);
 assert.equal(f.events.length,before);assert.equal(before,5);
 watch.pending[1].callback({});assert.equal(first.current(),false);assert.equal(scope.readDirectStockPublication(),null);assert.equal(retired,1);
 await finishDirectOff(watch,4);f.assertPassive();
});
test('direct stock owner early registry event or denied ACK defeats late positive and no stock read',async()=>{
 for(const mode of ['event','deny']){
  const {f,watch,run}=await directOwnerFixture(),work=run();await waitForCount(watch.pending,4);
  if(mode==='event')watch.pending[0].callback({});else watch.pending[0].reject({code:'unauthorized'});
  for(const row of watch.pending.slice(mode==='event'?0:1))row.resolve();
  assert.equal(await work,null);assert.deepEqual(f.events,['attest','auth/current_user']);
  await finishDirectOff(watch,mode==='event'?4:3);f.assertPassive();
 }
});
test('direct stock owner observed actor socket registry visibility root and route loss sticky, no new requests',async()=>{
 for(const loss of ['actor','socket','registry','visibility','root','route']){
  const {f,watch,run}=await directOwnerFixture(),scope=await finishDirectOwner(run(),watch);assert(scope);
  const old=scope.readDirectStockPublication(),user=f.root.hass.user,states=f.root.hass.states,entities=f.root.hass.entities;
  if(loss==='actor')f.root.hass.user={...user,is_admin:false};
  if(loss==='socket')f.connection.socket={readyState:1};
  if(loss==='registry')f.root.hass.entities={...entities};
  if(loss==='visibility'){f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));}
  if(loss==='root'){const copy={...states};delete copy[anchor];f.root.hass.states=copy;}
  if(loss==='route')f.sandbox.directActive=false;
  assert.equal(old.current(),false);
  f.root.hass.user=user;f.connection.socket=f.socket;f.root.hass.entities=entities;f.document.hidden=false;f.root.hass.states=states;f.sandbox.directActive=true;
  assert.equal(old.current(),false);assert.equal(scope.readDirectStockPublication(),null);assert.equal(f.events.length,5);
  await finishDirectOff(watch,4);f.assertPassive();
 }
});
test('direct stock owner does not re-admit a lost member from same stored roster, explicit fresh owner only',async()=>{
 const {f,watch,run}=await directOwnerFixture(),scope=await finishDirectOwner(run(),watch),old=scope.readDirectStockPublication(),state=f.root.hass.states[entity];
 assert.equal(old.zones[0].members.length,1);delete f.root.hass.states[entity];
 assert.equal(scope.readDirectStockPublication(),null);assert.equal(old.current(),false);f.root.hass.states[entity]=state;
 assert.equal(scope.readDirectStockPublication(),null);assert.equal(old.current(),false);scope.retireDirectStock();
 await finishDirectOff(watch,4);f.assertPassive();
});
test('direct stock main owning Ingress route never invokes old native bootstrap or alternate cockpit',async()=>{
 const start=src.indexOf(' async function openNativeView('),end=src.indexOf(' const topbar=',start+1);
 assert(start>=0&&end>start);
 // Only the actual first branch is invoked in current Ingress. All customary
 // outer state/legacy functions are absent so accidental continuation fails.
 const calls=[],box={ingressNative:true,appRulesChooser:null,stockView:null,nativeFacade:null,nativeConnecting:null,nativeOpenSerial:0,nativeHost:{hidden:false},borrowedReadRoutes:new Set(['native-zones']),borrowedAppFrame:()=>true,borrowedAttempted:false,beginBorrowedHost(){calls.push('native-probe');throw Error('old native probe')},openAppDirectStockView:(...args)=>{calls.push(args);return 'direct';}};
 const fn=vm.runInNewContext(src.slice(start,end)+';openNativeView',box);
 assert.equal(await fn('native-zones',{anchor}), 'direct');
 assert.deepEqual(plain(calls),[['native-zones',{anchor}]]);
});

test('QA retained publication cannot authorize removed member',async()=>{
 const {f,watch,run}=await directOwnerFixture(),scope=await finishDirectOwner(run(),watch);assert(scope);
 const old=scope.readDirectStockPublication();assert.equal(old.zones[0].members[0].id,entity);
 delete f.root.hass.states[entity];const fresh=scope.readDirectStockPublication();
 const result={oldCurrent:old.current(),oldMembers:old.zones[0].members.length,freshMembers:fresh?.zones[0].members.length??null,wire:f.events.length};
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 assert.equal(result.oldCurrent,false,JSON.stringify(result));
});
test('QA observed current same-map registry member retirement is sticky',async()=>{
 const results=[];
 for(const mode of ["same-map row replacement","same-map row hidden","initial absent map later present"]){
  const {f,watch,run}=await directOwnerFixture(),scope=await finishDirectOwner(run(),watch);assert(scope);
  const old=scope.readDirectStockPublication(),prior=f.root.hass.entities[entity];
  if(mode==="same-map row replacement")f.root.hass.entities[entity]={...prior,labels:["foreign"]};
  if(mode==="same-map row hidden")prior.hidden_by="user";
  if(mode==="initial absent map later present")f.root.hass.areas={x:{area_id:"x",labels:["foreign"]}};
  const current=old.current();
  f.root.hass.entities[entity]=prior;delete prior.hidden_by;delete f.root.hass.areas;
  results.push({case:mode,current,afterRestore:old.current(),wire:f.events.length});
  scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
 assert.deepEqual(results.map(x=>[x.current,x.afterRestore]),[[false,false],[false,false],[false,false]],JSON.stringify(results));
});

test('direct stock label and area row mutation and initial contradictory parent map retire',async()=>{
 for(const mode of ['labels mutation','area row replacement','initial conflicting parent label']){
  const {f,watch,run}=await directOwnerFixture();
  if(mode==='area row replacement')f.root.hass.areas={x:{area_id:'x',labels:['fixture']}};
  if(mode==='initial conflicting parent label')f.root.hass.entities[entity].labels=['foreign'];
  if(mode==='labels mutation')f.root.hass.entities[entity].labels=['fixture'];
  const scope=await finishDirectOwner(run(),watch);
  if(mode==='initial conflicting parent label'){assert.equal(scope,null);await finishDirectOff(watch,4);f.assertPassive();continue;}
  assert(scope);
  const old=scope.readDirectStockPublication();
  if(mode==='labels mutation')f.root.hass.entities[entity].labels.push('foreign');
  if(mode==='area row replacement')f.root.hass.areas.x={area_id:'x',labels:['foreign']};
  assert.equal(old.current(),false);assert.equal(scope.readDirectStockPublication(),null);await finishDirectOff(watch,4);f.assertPassive();
 }
});

test('direct stock newly readable same declared member retires prior lease, deliberate reacquire only',async()=>{
 const {f,watch,run}=await directOwnerFixture(),state=f.root.hass.states[entity];delete f.root.hass.states[entity];
 const scope=await finishDirectOwner(run(),watch);assert(scope);const old=scope.readDirectStockPublication();assert.equal(old.zones[0].members.length,0);
 f.root.hass.states[entity]=state;assert.equal(old.current(),false);assert.equal(scope.readDirectStockPublication(),null);
 delete f.root.hass.states[entity];assert.equal(old.current(),false);await finishDirectOff(watch,4);f.assertPassive();
});

test('QA extra declared competitor becomes a current conflicting root',async()=>{
 const results=[];
 for(const when of ["before admission","after admission"]){
  const {f,watch,run}=await directOwnerFixture();
  const id="binary_sensor.competing",base={entity_id:id,id:"e".repeat(32),area_id:"x",labels:["foreign"]};
  f.root.hass.entities[id]={...base,labels:when==="before admission"?["habitus_zone","fixture"]:["foreign"],hidden_by:"user"};
  const send=f.connection.sendMessagePromise;f.connection.sendMessagePromise=async function(request){const value=await Reflect.apply(send,this,[request]);return request.type==="config/entity_registry/list"?[...value,base]:value;};
  const scope=await finishDirectOwner(run(),watch);
  if(!scope){results.push({when,current:false,afterRestore:false,wire:f.events.length});await finishDirectOff(watch,4);f.assertPassive();continue;}
  const old=scope.readDirectStockPublication();assert(old?.completeRoster);assert.equal(old.zones.length,1);
  if(when==="after admission")f.root.hass.entities[id].labels=["habitus_zone","fixture"];
  const current=old.current();f.root.hass.entities[id].labels=["foreign"];
  results.push({when,current,afterRestore:old.current(),wire:f.events.length});scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
 assert.deepEqual(results.map(x=>[x.current,x.afterRestore]),[[false,false],[false,false]],JSON.stringify(results));
});
test('QA extra startup registry descriptor error leaves neutral without any request',async()=>{
 const {f,watch,run}=await directOwnerFixture();
 Object.defineProperty(f.root.hass,"entities",{enumerable:true,get(){throw Error("unavailable current frontend map");}});
 let result,rejected=false;try{result=await run();}catch{rejected=true;}
 assert.equal(watch.pending.length,0);assert.equal(f.events.length,0);f.assertPassive();
 assert.equal(rejected,false,"must return controlled unavailable, not reject the direct route promise");assert.equal(result,null);
});

test('direct stock newly relevant parent-only member and area competitor retire without another read',async()=>{
 for(const mode of ['member','area']){
  const {f,watch,run}=await directOwnerFixture();
  if(mode==='area')f.root.hass.areas={x:{area_id:'x',labels:['fixture']},other:{area_id:'other',labels:['foreign']}};
  const scope=await finishDirectOwner(run(),watch);assert(scope);
  const old=scope.readDirectStockPublication();assert(old?.completeRoster);assert.equal(f.events.length,5);
  if(mode==='member')f.root.hass.entities['light.new']={entity_id:'light.new',labels:['fixture']};
  else f.root.hass.areas.other.labels=['fixture'];
  assert.equal(old.current(),false);assert.equal(scope.readDirectStockPublication(),null);
  if(mode==='member')delete f.root.hass.entities['light.new'];else f.root.hass.areas.other.labels=['foreign'];
  assert.equal(old.current(),false);assert.equal(f.events.length,5);await finishDirectOff(watch,4);f.assertPassive();
 }
});
test('direct stock startup subscribe descriptor failure is neutral before any request',async()=>{
 const {f,watch,run}=await directOwnerFixture();
 Object.defineProperty(f.connection,'subscribeMessage',{get(){throw Error('unavailable current frontend method');}});
 assert.equal(await run(),null);assert.equal(watch.pending.length,0);assert.equal(f.events.length,0);f.assertPassive();
});

// The new main direct owner exercises the existing stock control renderer;
// all actor/WS/service calls here are inert receiver-bound fixture spies.
const directActionSpecs=[
 {id:'switch.fixture',platform:'fixture',state:'off',attrs:{device_class:'outlet'},service:['switch','turn_on',{entity_id:'switch.fixture'}],caption:'Einschalten'},
 {id:'climate.fixture',platform:'fixture',state:'heat',attrs:{supported_features:1,min_temp:5,max_temp:30,temperature:21},service:['climate','set_temperature',{entity_id:'climate.fixture',temperature:21.5}],caption:'+'},
 {id:'media_player.fixture',platform:'androidtv',state:'paused',attrs:{supported_features:16384},service:['media_player','media_play',{entity_id:'media_player.fixture'}],caption:'Wiedergabe'},
 {id:'fan.fixture',platform:'fixture',state:'off',attrs:{supported_features:32},service:['fan','turn_on',{entity_id:'fan.fixture'}],caption:'Einschalten'},
];
const directActionMember=(scope,id)=>scope.readDirectStockPublication()?.zones[0].members.find(row=>row.id===id);
const clickSource=(button,trusted=true,target=button)=>button.click({isTrusted:trusted,currentTarget:target});
test('direct migration marker absent, retired, or inaccessible is not an owner grant or dependency',async()=>{
 for(const mode of ['retired','accessor','observed-change']){
  const {f,watch,run}=await directOwnerFixture();
  if(mode==='retired')f.root.hass.panels['pilotsuite-zone']=retiredNativeDescriptor();
  let legacyReads=0;if(mode==='accessor')Object.defineProperty(f.root.hass.panels,'pilotsuite-zone',{configurable:true,get(){legacyReads++;throw Error('legacy descriptor');}});
  const work=run();await turn();assert.deepEqual(f.events,['attest','auth/current_user'],mode);
  const scope=await finishDirectOwner(work,watch);assert(scope,mode);const lease=scope.readDirectStockPublication();
  assert(lease.current());assert.equal(scope.callWS,undefined);assert.equal(scope.states,undefined);assert.equal(f.events.length,5);
  const member=directActionMember(scope,entity),control=scope.mountDirectStockControl({anchor,entity,name:member.name,isCurrent:()=>true}),button=control.children[0].children[0];
  if(mode==='observed-change'){f.root.hass.panels['pilotsuite-zone']=retiredNativeDescriptor();f.tick();}
  assert.equal(legacyReads,0);assert(lease.current(),mode);
  const before=f.events.length;clickSource(button,false);await settle();assert.equal(f.events.length,before);
  clickSource(button);await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','light','turn_off',{entity_id:entity}]],mode);
  assert.equal(legacyReads,0);assert.equal(vm.runInNewContext('borrowedHost()',f.sandbox),null);
  if(mode==='accessor')assert.equal(legacyReads,1);
  const oldUser=f.root.hass.user;f.root.hass.user={...oldUser,is_admin:false};assert.equal(lease.current(),false);
  f.root.hass.user=oldUser;delete f.root.hass.panels['pilotsuite-zone'];
  assert.equal(lease.current(),false);assert.equal(scope.readDirectStockPublication(),null);clickSource(button);await settle();assert.equal(f.events.length,before+3);
  assert.equal(f.retirementWatches.length,0);assert.equal(f.retirementStops.length,0);await finishDirectOff(watch,4);f.assertPassive();
 }
});
test('direct migration marker cannot authorize foreign or refused actual stock actor, frame, socket or role',async()=>{
 for(const loss of ['actor','role','frame','socket','route','attest']){
  const {f,watch,run}=await directOwnerFixture({attest:loss!=='attest'});
  f.root.hass.panels['pilotsuite-zone']=retiredNativeDescriptor();
  if(loss==='actor')f.root.hass.user={id:'foreign',is_admin:true};
  if(loss==='role')f.root.hass.user={...f.root.hass.user,is_admin:false};
  if(loss==='frame')f.frame.contentWindow={};
  if(loss==='socket')f.connection.socket.readyState=0;
  if(loss==='route')f.parent.location.pathname='/other';
  assert.equal(await run(),null,loss);assert.deepEqual(f.events,loss==='attest'?['attest']:[],loss);
  assert.equal(watch.pending.length,0);assert.equal(f.retirementWatches.length,0);f.assertPassive();
 }
});
test('direct stock owner actual existing five controls, exact trusted selected stock service only',async()=>{
 const {f,watch,run}=await directOwnerFixture({directMembers:directActionSpecs}),scope=await finishDirectOwner(run(),watch);assert(scope);
 assert(!f.root.hass.panels['pilotsuite-zone']);assert.equal(scope.callWS,undefined);assert.equal(scope.states,undefined);assert.equal(scope.connection.sendMessagePromise,undefined);
 const specs=[{id:entity,caption:'Ausschalten',service:['light','turn_off',{entity_id:entity}]},...directActionSpecs];
 assert.equal(scope.mountDirectStockControl({anchor,entity:'sensor.foreign',name:'Foreign',isCurrent:()=>true}),null);
 for(const spec of specs){
  const member=directActionMember(scope,spec.id);assert(member);
  assert.equal(scope.mountDirectStockControl({anchor:'binary_sensor.foreign',entity:spec.id,name:member.name,isCurrent:()=>true}),null);
  const control=scope.mountDirectStockControl({anchor,entity:spec.id,name:member.name,isCurrent:()=>true});assert(control,spec.id);
  const button=control.children[0].children.find(node=>node.tag==='button'&&node.textContent===spec.caption);assert(button,spec.id);
  const before=f.events.length;clickSource(button,false);clickSource(button,true,{});await settle();assert.equal(f.events.length,before);
  clickSource(button);await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service',...spec.service]],spec.id);
  clickSource(button);await settle();assert.equal(f.events.length,before+3,'no repeat for same physical sample');
 }
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 assert.equal(f.timers().active,0);
});
test('direct stock owner held deliberate click observes State ABA and cannot send stale, fresh explicit current control only',async()=>{
 let hold=false,release;const gate=new Promise(ok=>release=ok);
 const {f,watch,run}=await directOwnerFixture({onAttest:()=>hold?gate:undefined}),scope=await finishDirectOwner(run(),watch);assert(scope);
 const member=directActionMember(scope,entity),control=scope.mountDirectStockControl({anchor,entity,name:member.name,isCurrent:()=>true}),button=control.children[0].children[0];
 const before=f.events.length,old=f.root.hass.states[entity];hold=true;clickSource(button);await settle();assert.deepEqual(f.events.slice(before),['attest']);
 f.root.hass.states[entity]={...old,state:'off'};f.tick();f.root.hass.states[entity]=old;hold=false;release();await settle();
 assert.deepEqual(f.events.slice(before),['attest']);assert(scope.connection.connected);assert(directActionMember(scope,entity));
 clickSource(control.children[0].children[0]);await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','attest','auth/current_user',['service','light','turn_off',{entity_id:entity}]]);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});
test('direct stock owner observed registry/member or exact card loss retires held control; no new authority',async()=>{
 for(const mode of ['labels','card','accessor']){
  let hold=false,release;const gate=new Promise(ok=>release=ok);
  const {f,watch,run}=await directOwnerFixture({onAttest:()=>hold?gate:undefined}),scope=await finishDirectOwner(run(),watch);assert(scope);
  let active=true;const member=directActionMember(scope,entity),control=scope.mountDirectStockControl({anchor,entity,name:member.name,isCurrent:()=>active}),button=control.children[0].children[0];
  const before=f.events.length;hold=true;clickSource(button);await settle();assert.deepEqual(f.events.slice(before),['attest']);
  if(mode==='labels')f.root.hass.entities[entity].labels=['foreign'];
  if(mode==='card')active=false;
  if(mode==='accessor')Object.defineProperty(f.root.hass.states[entity].attributes,'supported_features',{configurable:true,enumerable:true,get(){assert.fail('never invoke current capability getter');}});
  f.tick();hold=false;release();await settle();assert.deepEqual(f.events.slice(before),['attest'],mode);
  if(mode==='labels')delete f.root.hass.entities[entity].labels;
  if(mode==='card')active=true;
  if(mode==='accessor')delete f.root.hass.states[entity].attributes.supported_features;
  clickSource(button);await settle();assert.equal(f.events.length,before+1,mode);scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
});
// These are source-extraction DOM fixtures, not a loaded App package. Verify
// the two exact source markers agree first. Use an inert nonzero identity only
// to exercise present helper behavior while the package seed is unstamped.
function directSourcePackageIdentity(source,forceZero=false){
 const appReceipt=JSON.parse(source.match(/const PS_APP_PANEL_BUILD=Object.freeze\((\{[^\n]+\})\);/)[1]);
 assert.deepEqual(appReceipt,plain(model.appPanelBuild));
 const generation=forceZero?'0'.repeat(64):/^0{64}$/.test(appReceipt.generation)?'7'.repeat(64):appReceipt.generation;
 const receipt=Object.freeze({...appReceipt,generation});
 return {receipt,model:Object.freeze({...model,appPanelBuild:receipt})};
}
async function directOriginalSourceFixture(options={},original=entity,journey=null){
 const x=journey??await directOwnerFixture(options),{f,watch,run}=x;const base=origin+'/'+slug;f.parent.location=new URL(base);f.parent.history={state:null};
 let now=1000,serial=0,opened=false,modal=null;const timers=new Map(),focus=[],dialogs=[];
 const setTimeoutLocal=(fn,ms)=>{const id=++serial;timers.set(id,{fn,at:now+ms});return id;};
 const clearTimeoutLocal=id=>timers.delete(id);
 const advance=ms=>{const end=now+ms;while(true){const next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;const [id,t]=next;timers.delete(id);now=t.at;t.fn();}now=end;};
 class CE extends Event{constructor(type,options={}){super(type,options);this.detail=options.detail;}}
 f.parent.CustomEvent=CE;f.sandbox.window.focus=()=>focus.push('view');f.frame.focus=()=>focus.push('frame');
 const bound={_entityId:undefined,shadowRoot:{querySelector:q=>{assert.equal(q,'ha-adaptive-dialog[open]');return opened?{}:null;}}};
 f.root.shadowRoot.querySelector=selector=>{assert.equal(selector,'ha-more-info-dialog');return modal;};
 f.frame.dispatchEvent=event=>{assert.equal(event.type,'hass-more-info');assert.equal(event.detail.entityId,original);dialogs.push(original);f.parent.dispatchEvent(event);modal=bound;opened=true;bound._entityId=original;f.parent.location=new URL(base+'?more-info-entity-id='+original);f.parent.history.state={dialog:true};return true;};
 const scope=journey?.scope??await finishDirectOwner(run(),watch);assert(scope);
 // Exact existing packaged modal helper + actual package check. Only the
 // module loader and stock modal DOM are inert, not the modal lifecycle.
 const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js'),'utf8'),a=source.indexOf('async function openAppOwnedOriginalHost('),b=source.indexOf('// New volume geometry',a);assert(a>=0&&b>a);
 const helper=vm.runInNewContext(source.slice(a,b)+';openAppOwnedOriginalHost',{URL,Date:{now:()=>now},setTimeout:setTimeoutLocal,clearTimeout:clearTimeoutLocal});
 const identity=directSourcePackageIdentity(source,options.appReceipt==='zero'),appReceipt=identity.receipt;
 const packageClass={loadedPackageIdentity(){return model.nativeBuild;},loadedAppPackageIdentity(){return appReceipt;},openAppOwnedOriginalHost:helper},customElements={get:tag=>{assert.equal(tag,'ps-zone-action');return packageClass;}};
 if(options.appReceipt==='missing')delete packageClass.loadedAppPackageIdentity;
 if(options.appReceipt==='stale')packageClass.loadedAppPackageIdentity=()=>({...appReceipt,generation:'f'.repeat(64)});
 const la=src.indexOf(' async function loadAppNativePanel('),lb=src.indexOf('\n }',la)+3;assert(la>=0&&lb>la);
 const load=vm.runInNewContext(src.slice(la,lb)+';loadAppNativePanel',{URL,nativeBase:origin+ingress,M:identity.model,customElements});
 f.sandbox.customElements=customElements;f.sandbox.loadAppNativePanel=(_,appOwned)=>load(()=>Promise.resolve(),appOwned);
 const opener=f.sandbox.E('button','Original');opener.ownerDocument=f.document;opener.focus=()=>focus.push('opener');
 let active=true,settled=0;const ask=(trusted=true,target=opener)=>scope.openDirectStockOriginal({anchor,entity:original,opener,event:{isTrusted:trusted,currentTarget:target},isCurrent:()=>active,onSettled:()=>settled++});
 const close=()=>{bound._entityId=undefined;const evt=new CE('dialog-closed',{detail:{dialog:'ha-more-info-dialog'}});evt.composedPath=()=>[bound];f.parent.dispatchEvent(evt);opened=false;f.parent.location=new URL(base);f.parent.history.state=null;f.parent.dispatchEvent(new Event('popstate'));advance(120);};
 return {...x,scope,opener,ask,close,advance,timers,dialogs,focus,settled:()=>settled,retireCard:()=>{active=false;}};
}
test('direct migration marker does not replace genuine current stock Original receipt or modal lifecycle',async()=>{
 const j=await directOriginalSourceFixture(),{f,scope,watch,dialogs,focus}=j,before=f.events.length;
 f.root.hass.panels['pilotsuite-zone']=retiredNativeDescriptor();
 assert.equal(await j.ask(false),'unavailable');assert.equal(f.events.length,before);
 assert.equal(await j.ask(),'opened');assert.deepEqual(dialogs,[entity]);assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);
 j.close();assert.equal(j.settled(),1);assert.deepEqual(focus,['view','frame','opener']);assert.equal(j.timers.size,0);
 scope.retireDirectStock();await finishDirectOff(watch,4);assert.equal(f.retirementWatches.length,0);f.assertPassive();
});
test('direct stock owner real existing stock modal lifecycle one Original, exact close and focus, current actor only',async()=>{
 const j=await directOriginalSourceFixture(),{f,scope,watch,opener,dialogs,focus}=j,before=f.events.length;
 assert.equal(await j.ask(false),'unavailable');assert.equal(await j.ask(true,{}),'unavailable');assert.equal(f.events.length,before);
 assert.equal(await j.ask(),'opened');assert.deepEqual(dialogs,[entity]);assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);assert.equal(j.settled(),0);
 assert.equal(await j.ask(),'unavailable');assert.deepEqual(dialogs,[entity]);j.close();
 assert.equal(j.settled(),1);assert.deepEqual(focus,['view','frame','opener']);assert.equal(opener.disabled,false);assert.equal(j.timers.size,0);
 assert.equal(await j.ask(),'opened');assert.deepEqual(dialogs,[entity,entity]);j.retireCard();f.tick();
 assert.equal(j.settled(),2);assert.equal(j.timers.size,0);assert.deepEqual(focus,['view','frame','opener']);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});
test('direct stock owner held Original never opens after observed membership withdrawal, no revival or stale focus',async()=>{
 let hold=false,release;const gate=new Promise(ok=>release=ok);
 const j=await directOriginalSourceFixture({onAttest:()=>hold?gate:undefined}),{f,scope,watch}=j,before=f.events.length;
 hold=true;const pending=j.ask();await settle();assert.deepEqual(f.events.slice(before),['attest']);
 const old=f.root.hass.states[entity];delete f.root.hass.states[entity];f.tick();f.root.hass.states[entity]=old;hold=false;release();
 assert.equal(await pending,'unavailable');assert.deepEqual(f.events.slice(before),['attest']);assert.deepEqual(j.dialogs,[]);assert.deepEqual(j.focus,[]);assert.equal(j.settled(),1);assert.equal(scope.connection.connected,false);
 assert.equal(await j.ask(),'unavailable');await finishDirectOff(watch,4);f.assertPassive();
});

// The former native App-host browser path checked cross-origin, wrong actor,
// missing entity and a real foreign-zone member before opening its modal.
// Exercise those same boundaries of the current stock facade here without
// changing the actual Core owner/session used in the separate repeat test.
test('direct stock Original denies real other-zone and missing members, wrong owner and cross-origin before any dialog',async()=>{
 const peer='light.fixture_other_zone',peerAnchor='binary_sensor.fixture_b';
 for(const mode of ['foreign-zone','missing','actor','cross-origin','role','frame','foreign-reply']){
  let wrongReply=false;
  const j=await directOriginalSourceFixture({directSecondZone:true,directMembers:[{id:peer,platform:'fixture',state:'off',attrs:{},labels:['fixture_b']}],
   actorReply:user=>wrongReply?{id:'c'.repeat(32),is_admin:true}:user}),{f,scope,watch,opener}=j;
  const publication=scope.readDirectStockPublication();assert(publication?.completeRoster);
  assert(publication.zones.find(z=>z.id===peerAnchor)?.members.some(m=>m.id===peer));
  assert(!publication.zones.find(z=>z.id===anchor).members.some(m=>m.id===peer));
  const before=f.events.length;
  try{
   if(mode==='actor')f.root.hass.user={...f.root.hass.user,id:'c'.repeat(32)};
   if(mode==='role')f.root.hass.user={...f.root.hass.user,is_admin:false};
   if(mode==='cross-origin')f.parent.location=new URL('https://other.invalid/'+slug);
   if(mode==='frame')f.frame.contentWindow={};
   if(mode==='foreign-reply')wrongReply=true;
   const target=mode==='foreign-zone'?peer:mode==='missing'?'light.nonexistent_fixture':entity;
   const result=await scope.openDirectStockOriginal({anchor,entity:target,opener,event:{isTrusted:true,currentTarget:opener},isCurrent:()=>true,onSettled:()=>{}});
   assert.equal(result,'unavailable',mode);assert.deepEqual(j.dialogs,[],mode);assert.deepEqual(j.focus,[],mode);assert.equal(j.timers.size,0);
   const wire=f.events.slice(before).filter(v=>!String(v).startsWith('off:'));
   assert.deepEqual(wire,mode==='foreign-reply'?['attest','auth/current_user']:[],mode);
  }finally{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
 }
});
test('direct stock owner stale App package generation cannot open Original even though Native receipt matches',async()=>{
 for(const appReceipt of ['missing','stale','zero']){
  const j=await directOriginalSourceFixture({appReceipt}),{f,scope,watch,dialogs,focus}=j,before=f.events.length;
  assert.equal(await j.ask(),'unavailable',appReceipt);
  assert.deepEqual(f.events.slice(before),['attest','auth/current_user'],appReceipt);
  assert.deepEqual(dialogs,[],appReceipt);assert.deepEqual(focus,[],appReceipt);
  assert.equal(j.settled(),1);assert.equal(j.timers.size,0);
  scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
});
test('direct stock admitted neutral host recovers new local fan capability without another mount or read',async()=>{
 const spec={id:'fan.fixture',platform:'fixture',state:'off',attrs:{}};
 const {f,watch,run}=await directOwnerFixture({directMembers:[spec]}),scope=await finishDirectOwner(run(),watch);assert(scope);
 const member=directActionMember(scope,spec.id),control=scope.mountDirectStockControl({anchor,entity:spec.id,name:member.name,isCurrent:()=>true});assert(control);
 assert.equal(control.children[0].children.length,0);assert.match(control.children[1].textContent,/nicht verfügbar/);
 const before=f.events.length;f.root.hass.states[spec.id].attributes.supported_features=32;f.tick();
 assert.equal(f.events.length,before);const button=control.children[0].children[0];assert.equal(button.textContent,'Einschalten');
 clickSource(button);await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','fan','turn_on',{entity_id:spec.id}]]);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});

test('QA callback held exact origin detached before stock actor response',async()=>{
 const outcomes=[];
 for(const mode of ['detached','observed-detach-restore','zero-rect']){
  let hold=false,release;const gate=new Promise(ok=>release=ok);
  const {f,watch,run}=await directOwnerFixture({onAttest:()=>hold?gate:undefined}),scope=await finishDirectOwner(run(),watch);assert(scope);
  const member=directActionMember(scope,entity),control=scope.mountDirectStockControl({anchor,entity,name:member.name,isCurrent:()=>true}),button=control.children[0].children[0];
  const before=f.events.length;hold=true;clickSource(button);await settle();assert.deepEqual(f.events.slice(before),['attest']);
  if(mode==='zero-rect')button.getClientRects=()=>[];else button.isConnected=false;
  f.tick();if(mode==='observed-detach-restore')button.isConnected=true;
  hold=false;release();await settle();
  outcomes.push({mode,wire:plain(f.events.slice(before)),hostConnected:control.isConnected,originConnected:button.isConnected,scopeCurrent:scope.connection.connected});
  scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
 console.log('QA held physical origin '+JSON.stringify(outcomes));
 assert(outcomes.every(row=>row.wire.length===1),JSON.stringify(outcomes));
});

test('direct stock exact origin positive bounds and containment before and during held actor',async()=>{
 for(const mode of ['initial-zero-area','held-outside-restore']){
  let hold=false,release;const gate=new Promise(ok=>release=ok);
  const {f,watch,run}=await directOwnerFixture({onAttest:()=>hold?gate:undefined}),scope=await finishDirectOwner(run(),watch);assert(scope);
  const member=directActionMember(scope,entity),control=scope.mountDirectStockControl({anchor,entity,name:member.name,isCurrent:()=>true}),button=control.children[0].children[0],before=f.events.length;
  if(mode==='initial-zero-area'){
   const rects=button.getClientRects;button.getClientRects=()=>[{width:0,height:12}];clickSource(button);await settle();assert.equal(f.events.length,before);
   button.getClientRects=rects;clickSource(button);await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','light','turn_off',{entity_id:entity}]]);
  }else{
   hold=true;clickSource(button);await settle();assert.deepEqual(f.events.slice(before),['attest']);
   const group=control.children[0],children=group.children;group.children=[];assert(button.isConnected);f.tick();group.children=children;
   hold=false;release();await settle();assert.deepEqual(f.events.slice(before),['attest']);
  }
  scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
});

async function directSettingsUtilityJourney(route,mode='same',inspect=null){
 const j=await normalSettingsJourney(),{f,scope,watch}=j;assert(j.nav('config'));await j.clear();
 const saved=vm.runInNewContext('appStockSettingsReturn',f.sandbox);assert(saved&&saved.socket===f.socket);
 const before=f.events.length,trace=[];
 const markerMode=mode.startsWith('marker-'),records=[];let markerObserver=null,markerBeforeSrc=false;
 const oldMake=f.sandbox.E,make=(tag,text='')=>{const el=oldMake(tag,text);el.closest=()=>null;el.showModal=()=>{el.open=true;};el.close=()=>{el.open=false;};
  Object.defineProperties(el,{parentNode:{get:()=>el===f.document.body?f.document:el.parent??null},parentElement:{get:()=>el.parent??null}});
  if(tag==='iframe'&&markerMode){let value='';Object.defineProperty(el,'src',{get:()=>value,set:next=>{markerBeforeSrc=Object.hasOwn(el,'psDirectUpdatesCurrent');value=next;}});}
  return el;};
 f.sandbox.E=make;f.sandbox.B=(label,fn)=>Object.assign(make('button',label),{click:fn});f.document.body=make('body');
 f.sandbox.location=new URL(origin+ingress+'#ps-config');f.sandbox.nativeBase=origin+ingress;
 const historyRows=[{state:{existing:'settings-kept'},url:f.sandbox.location.href}],historyEvents=[];let cursor=0;
 const setURL=url=>{if(url!==undefined)f.sandbox.location.href=new URL(url,f.sandbox.location.href).href;};
 const traverse=step=>{const target=cursor+step;if(target<0||target>=historyRows.length)return;historyEvents.push(step<0?'back':'forward');
  queueMicrotask(()=>{cursor=target;setURL(historyRows[cursor].url);
   const event=new Event('popstate');Object.defineProperty(event,'state',{value:historyRows[cursor].state});f.sandbox.window.dispatchEvent(event);});};
 f.sandbox.history={get state(){return historyRows[cursor].state;},pushState(v,_title,url){setURL(url);historyRows.splice(cursor+1);historyRows.push({state:structuredClone(v),url:f.sandbox.location.href});cursor++;historyEvents.push('push');},
  replaceState(v,_title,url){setURL(url);historyRows[cursor]={state:structuredClone(v),url:f.sandbox.location.href};historyEvents.push('replace');},back(){traverse(-1);},forward(){traverse(1);}};
 f.sandbox.toggle=make('button','Menu');
 f.sandbox.main=make('main');f.sandbox.main.classList={add(){},remove(){}};f.document.body.append(f.sandbox.main);
 f.sandbox.window.MutationObserver=class{constructor(fn){markerObserver=this;this.fn=fn;}observe(){}disconnect(){}takeRecords(){return records.splice(0);}};
 for(const n of [f.panel,f.frame]){n.closest=()=>null;n.getClientRects=()=>[{width:20,height:20}];n.hidden=false;}
 f.parent.location.assign=()=>assert.fail('no external navigation');
 Object.assign(f.sandbox,{queueMicrotask,localUtilities:true,updateSwaggerHandoff(){},updateMaintenanceAttestation(){},closeChatLocalStyx(){},returnFromChatLocalStyx:()=>false,syncNativeRender(){},openNativeSwagger(){},
  bindOwningStyxMeasurement:u=>{trace.push(['measurement',!!u.chatOwnerBasis]);assert(!u.chatOwnerBasis);},
  bindMaintenanceUpdate(){assert.fail('direct owner must never call custom native Store diagnostics');},authReturnLocation:(_route,p)=>p});
 const part=(first,last)=>{const a=src.indexOf(first),b=src.indexOf(last,a+first.length);assert(a>=0&&b>a);return src.slice(a,b);};
 vm.runInNewContext(part(' const appUtilityRoutes=',' // Exact existing dialog receipt validation')+
  part(' function closeAppUtility(',' function bindHermesSetup(')+
  part(' function bindHermesSetup(',' function openAppUtility(')+
  part(' function openAppUtility(',' const toggle=')+
  part(' function route(hash){'," document.addEventListener('click',event=>{")+
  part(' function keepRuleHistoryDraft('," window.addEventListener('popstate'")+
  part(" window.addEventListener('popstate'"," window.addEventListener('hashchange'"),f.sandbox);
 const section=route==='chat'?'#styx-settings':'#maintenance-updates',opener=make('a','Settings link');
 if(mode==='marker-deny')f.connection.socket={readyState:1};
 assert(f.sandbox.openAppUtility(route,opener,{section}));const utility=f.sandbox.appUtility;
 if(mode==='marker-deny')f.connection.socket=f.socket;
 assert(utility&&utility.route===route&&utility.section===section);assert(!utility.chatOwnerBasis);assert(!utility.maintenanceOwnerBasis);
 const get=new Map(),node=id=>{if(!get.has(id))get.set(id,make('div'));return get.get(id);};
 const settings=node('styx-settings'),legacy=node('styx-hermes-legacy'),apps=node('styx-hermes-apps'),nativeCheck=node('styx-hermes-native-check');
 settings.append(legacy);legacy.append(apps);nativeCheck.hidden=true;apps.hidden=apps.disabled=true;
 const message=node('styx-hermes-native-message');message.elements=[node('styx-hermes-native-prompt'),node('styx-hermes-native-consent')];message.hidden=true;
 const child=new EventTarget();Object.assign(child,{URL:utility.frame.src,location:new URL(utility.frame.src),visibilityState:'visible',body:{dataset:{chatProduct:'true',...(mode==='native-marker'?{styxNativeHermes:'app-config'}:{})}},defaultView:new EventTarget(),getElementById:node});
 utility.frame.contentDocument=child;utility.frame.contentWindow=child.defaultView;child.defaultView.frameElement=utility.frame;
 if(mode==='native-marker')legacy.hidden=true;
 if(mode==='load-aba'){
  f.connection.socket={readyState:1};utility.frame.dispatchEvent(new Event('load'));f.connection.socket=f.socket;utility.frame.dispatchEvent(new Event('load'));
 }else{
  utility.frame.dispatchEvent(new Event('load'));
  if(mode==='mounted-aba'){f.root.hass.user={...f.root.hass.user,is_admin:false};f.tick();f.root.hass.user={id:actor,is_admin:true};}
  if(mode==='ready-aba')f.connection.dispatchEvent(new Event('ready'));
  if(mode==='visibility-aba'){f.parentDoc.hidden=true;f.parentDoc.dispatchEvent(new Event('visibilitychange'));f.parentDoc.hidden=false;f.parentDoc.dispatchEvent(new Event('visibilitychange'));}
  if(mode==='child-hidden'){child.visibilityState='hidden';child.dispatchEvent(new Event('visibilitychange'));child.visibilityState='visible';}
 }
 const marker=utility.frame.psDirectUpdatesCurrent;
 if(markerMode){
  assert(markerBeforeSrc&&Object.hasOwn(utility.frame,'psDirectUpdatesCurrent')&&typeof marker==='function','own marker installed before child src');
  if(inspect){assert.equal(marker(child),mode!=='marker-deny');
   f.document.defaultView={getComputedStyle:node=>({display:node.hidden?'none':'block',visibility:'visible'})};
   f.parentDoc.defaultView={getComputedStyle:node=>({display:node.hidden?'none':'block',visibility:'visible'})};
   utility.dialog.getAttribute=key=>utility.dialog.attrs[key]??null;utility.frame.getAttribute=key=>utility.frame.attrs[key]??null;
   await inspect({f,j,child,utility,marker,records,before});
  }
  if(mode==='marker-deny'){assert.equal(marker(child),false);assert.equal(f.sandbox.appUtility,utility);}
  else{
   if(!inspect)assert(marker(child));
   if(mode==='marker-child'){const foreign=new EventTarget();Object.assign(foreign,{URL:child.URL,defaultView:new EventTarget(),visibilityState:'visible'});foreign.defaultView.frameElement=utility.frame;
    utility.frame.contentDocument=foreign;utility.frame.contentWindow=foreign.defaultView;assert.equal(marker(foreign),false);utility.frame.contentDocument=child;utility.frame.contentWindow=child.defaultView;}
   if(mode==='marker-moved'){assert(markerObserver);records.push({type:'childList',removedNodes:[utility.frame]});assert.equal(marker(child),false);}
   if(mode==='marker-hidden'){child.visibilityState='hidden';child.dispatchEvent(new Event('visibilitychange'));child.visibilityState='visible';}
   if(mode==='marker-later'){
    // Observe physical loss, then the user deliberately opens a different
    // utility before the queued old close executes. The exact old History
    // entry must already be neutral and the newer entry must remain intact.
    records.push({type:'childList',removedNodes:[utility.frame]});assert.equal(marker(child),false);
    assert.deepEqual(historyRows[1].state,{existing:'settings-kept'});
    assert(f.sandbox.openAppUtility('maintenance',opener,{section:'#maintenance-backups'}));const later=f.sandbox.appUtility;
    await turn();assert.equal(f.sandbox.appUtility,later);assert.equal(cursor,2);assert.equal(f.sandbox.history.state.psAppUtilitySection,'#maintenance-backups');
    assert.deepEqual(historyEvents,['push','replace','push']);
    f.sandbox.history.back();await turn();assert.equal(cursor,1);assert.equal(f.sandbox.appUtility,null,'prior revoked entry cannot reopen from later utility');
   }else if(mode==='marker-foreign-history'){
    // Same visible route/section text is not entry identity. A replaced
    // unrelated entry must not be changed or traversed by the old close.
    f.sandbox.history.replaceState({existing:'foreign-entry',psAppUtility:'maintenance',psAppUtilitySection:'#maintenance-updates'},'',f.sandbox.location.href);
    const foreign=f.sandbox.history.state;records.push({type:'childList',removedNodes:[utility.frame]});assert.equal(marker(child),false);
    await turn();assert.equal(f.sandbox.appUtility,null);assert.equal(f.sandbox.history.state,foreign);assert.deepEqual(historyEvents,['push','replace']);
   }else if(mode!=='marker-same'){assert.equal(marker(child),false);await turn();assert.equal(f.sandbox.appUtility,null,'exact lost utility closed');
    console.log('AUTO_CLOSE_HISTORY '+JSON.stringify({mode,route:f.sandbox.history.state.psAppUtility,section:f.sandbox.history.state.psAppUtilitySection}));assert.equal(f.sandbox.history.state.psAppUtility,undefined,'closed utility must not leave the active utility entry');
    assert.deepEqual(historyEvents,['push','replace','back']);assert.equal(cursor,0);assert.deepEqual(historyRows[0].state,{existing:'settings-kept'});
    assert.deepEqual(historyRows[1].state,{existing:'settings-kept'});assert.equal(historyRows[0].url,historyRows[1].url);
    f.sandbox.history.forward();await turn();assert.equal(cursor,1);assert.equal(f.sandbox.appUtility,null,'Forward cannot reopen the revoked utility');
    f.sandbox.history.back();await turn();assert.equal(cursor,0);assert.equal(f.sandbox.appUtility,null,'Back remains the underlying Settings view');
   }
  }
 }
 assert(nativeCheck.hidden,'direct utility cannot activate the legacy native Hermes binder');if(route==='chat'&&mode==='same')assert(!apps.hidden&&!apps.disabled);
 assert.equal(f.events.length,before,'no utility actor or native/stock query');
 const valid=['same','native-marker','child-hidden','marker-same'].includes(mode);
 assert.equal(vm.runInNewContext('appStockSettingsReturn!==null',f.sandbox),valid,mode);
 f.sandbox.closeAppUtility();assert(!f.sandbox.appUtility);if(markerMode)assert.equal(marker(child),false);assert(j.nav('native-zones'));
 if(valid){const fresh=await j.finish(true,4);assert(fresh?.connection.connected&&fresh!==scope);directJourneyExpected(f.events.slice(before));await j.stop(fresh,4);}
 else{assert.equal(await j.finish(false),null,mode);assert(j.neutral());assert.equal(f.events.length,before,mode);}
 assert(!scope.connection.connected);f.assertPassive();
}
test('direct stock Settings utility same exact physical owner returns to Zones with fresh stock-only scope, no native Hermes/Store probe',async()=>{
 for(const route of ['chat','maintenance'])await directSettingsUtilityJourney(route);
 await directSettingsUtilityJourney('chat','native-marker');
 await directSettingsUtilityJourney('chat','child-hidden');
});
test('direct stock Settings utility observed physical owner loss cannot revive same-socket route',async()=>{
 for(const mode of ['load-aba','mounted-aba','ready-aba','visibility-aba'])await directSettingsUtilityJourney('chat',mode);
 for(const mode of ['load-aba','ready-aba','visibility-aba'])await directSettingsUtilityJourney('maintenance',mode);
});

const directManagementFlags={directRouteMount:true,directSecondZone:true,directMembers:[
 {id:'automation.fixture_rule_a',platform:'automation',state:'on',attrs:{friendly_name:'Rule A'}},
 {id:'scene.fixture_scene_a',platform:'scene',state:'2026-12-01T10:00:00+00:00',attrs:{friendly_name:'Scene A'}},
 {id:'scene.fixture_scene_b',platform:'scene',state:'unknown',attrs:{friendly_name:'Scene B'},labels:['fixture_b']},
]};
const routeText=node=>[node.textContent,...node.children.map(routeText)].join(' ');
const routeButton=(host,text)=>host.querySelectorAll('button').find(node=>node.textContent===text);
const BAnchor='binary_sensor.fixture_b';
test('direct Zone öffnen keeps the selected B in scenes and settings, no control, new wire or replay',async()=>{
 for(const mobile of [true,false]){
  const j=await normalSettingsJourney({...directManagementFlags,mobile,directHabitusEngine:true}),{f,scope}=j;
  const before=f.events.length;
  f.root.hass.states[anchor].attributes.friendly_name='Fixture B Zonenpräsenz';
  await j.menu('native-settings');await j.menu('native-zones');
  const label='Fixture B ('+BAnchor+')',buttons=j.nativeHost.querySelectorAll('button');
  const b=buttons.find(row=>row.attrs['aria-label']==='Zone öffnen: '+label);
  assert(b);assert.deepEqual(buttons.map(row=>row.textContent).sort(),['Filter zurücksetzen','Nur anwesende Zonen','Nur offene Fenster','Zone öffnen','Zone öffnen']);
  assert(buttons.some(row=>row.attrs['aria-label']==='Zone öffnen: Fixture B ('+anchor+')'));
  assert.equal(j.directSelection(),null);
  const search=()=>directFind(j.nativeHost,node=>node.tag==='input'&&node.type==='search');
  const windows=routeButton(j.nativeHost,'Nur offene Fenster');
  windows.onclick({isTrusted:true,currentTarget:windows});assert(b.parentNode.hidden);
  assert.match(routeText(j.nativeHost),/In 2 von 2 Zonen fehlen eindeutige Fenstermeldungen/);
  windows.onclick({isTrusted:true,currentTarget:windows});assert(!b.parentNode.hidden);
  const query='  SCÉNE   fixture_scene_b  ';search().value=query;search().oninput();
  assert(!b.parentNode.hidden);assert(buttons.find(row=>row!==b&&row.textContent==='Zone öffnen').parentNode.hidden);
  assert.equal(f.events.length,before);
  assert.deepEqual(j.zoneNavList.querySelectorAll('button').map(row=>row.textContent).sort(),
   ['Fixture B ('+anchor+')',label].sort());
  const go=()=>b.onclick({isTrusted:true,currentTarget:b}),n=j.historyRows.length;
  b.parentNode.open=true;j.setDirty(true);go();assert.equal(j.historyRows.length,n);
  j.setDirty(false);go();await j.pending();
  assert.equal(j.directSelection(),BAnchor);assert.equal(j.historyRows.length,n+1);
  assert.equal(routeButton(j.nativeHost,'Zone öffnen'),undefined);
  assert.equal(search().value,query);assert(!JSON.stringify(j.historyRows).includes('SCÉNE'));
  await j.menu('native-scenes');assert.equal(j.directSelection(),BAnchor);assert.match(routeText(j.nativeHost),/Scene B/);assert(routeText(j.nativeHost).includes(label));
  await j.menu('native-settings');assert.equal(j.directSelection(),BAnchor);assert(routeText(j.nativeHost).includes(label));
  go();assert.equal(j.historyRows.length,n+3);assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);
  await j.stop(scope);
 }
});
test('direct window filter follows the same owner publication with no navigation or wire',async()=>{
 const id='binary_sensor.north',j=await normalSettingsJourney({...directManagementFlags,directHabitusEngine:true,directMembers:[
  {id,platform:'fixture',state:'on',attrs:{device_class:'window'},labels:['fixture_b']},
 ]}),{f,scope}=j;
 await j.menu('native-settings');await j.menu('native-zones');
 const before=f.events.length,history=j.historyRows.length,windows=routeButton(j.nativeHost,'Nur offene Fenster');
 const buttons=j.nativeHost.querySelectorAll('button').filter(node=>node.textContent==='Zone öffnen');
 const b=buttons.find(node=>node.attrs['aria-label']==='Zone öffnen: Fixture B'),a=buttons.find(node=>node!==b);
 assert(a&&b&&windows);windows.onclick({isTrusted:true,currentTarget:windows});
 assert(a.parentNode.hidden&&!b.parentNode.hidden);assert.match(routeText(b.parentNode),/Fenster offen gemeldet/);
 f.root.hass.states[id].state='unavailable';f.tick();await j.pending();
 assert(a.parentNode.hidden&&b.parentNode.hidden);assert.doesNotMatch(routeText(b.parentNode),/Fenster offen gemeldet/);
 assert.equal(j.directSelection(),null);assert.equal(j.historyRows.length,history);assert.equal(f.events.length,before);
 await j.stop(scope);
});
async function directFavoriteJourney(mode,mobile=true){
 const j=await normalSettingsJourney({...directManagementFlags,mobile,directHabitusEngine:true,directFavoritesObserver:true}),{f,scope}=j;
 const key='pilotsuite.zone-favorites.v1:'+f.root.hass.user.id,foreign='binary_sensor.unlisted',writes=[];
 let raw=mode==='malformed'?'{}':JSON.stringify([BAnchor,foreign]),blocked=mode==='blocked',reads=0;
 const store=f.document.defaultView.localStorage={
  getItem(k){reads++;assert.equal(k,key);if(blocked)throw Error();return raw;},
  setItem(k,v){assert.equal(k,key);if(mode==='quota')throw Error();writes.push(JSON.parse(v));raw=v;}
 };
 if(mode==='observer-missing')f.document.defaultView.MutationObserver=undefined;
 f.root.hass.states[anchor].attributes.friendly_name='A';
 await j.menu('native-settings');await j.menu('native-zones');
 const pins=()=>j.nativeHost.querySelectorAll('button').filter(n=>n.className==='ps-zone-favorite-toggle');
 const click=(pin,trusted=true)=>pin.onclick({isTrusted:trusted,currentTarget:pin});
 return {j,f,scope,writes,pins,click,foreign,store,reads:()=>reads,block:()=>{blocked=true;}};
}
for(const mobile of [true,false])test('direct favorites reuse the HA actor store, filter, focus and unchanged zone route '+mobile,async()=>{
 const {j,f,scope,writes,pins,click,foreign}=await directFavoriteJourney('current',mobile);
 const before=f.events.length,history=j.historyRows.length;
 const [b,a]=pins();assert.equal(pins().length,2);assert.equal(writes.length,0);
 assert.equal(b.attrs['aria-label'],'Favorit: Fixture B');assert.equal(b.attrs['aria-pressed'],'true');
 const ordered=()=>j.nativeHost.querySelectorAll('button').filter(n=>n.textContent==='Zone öffnen');
 const [zoneB,zoneA]=ordered();assert.equal(zoneB.attrs['aria-label'],'Zone öffnen: Fixture B');
 const search=directFind(j.nativeHost,n=>n.tag==='input'&&n.type==='search');
 search.value='fixture_scene_a';search.oninput();assert(b.hidden&&!a.hidden);click(b);assert.equal(writes.length,0);
 search.value='';search.oninput();assert(!b.hidden);
 click(b,false);assert.equal(writes.length,0);
 b.focus();click(b);assert.equal(f.document.activeElement,b);assert.equal(b.attrs['aria-pressed'],'false');
 assert.equal(ordered()[0],zoneA);assert.equal(ordered()[1],zoneB);assert.deepEqual(writes,[[foreign]]);
 click(b);assert.equal(ordered()[0],zoneB);assert.equal(f.document.activeElement,b);
 assert.deepEqual(writes,[[foreign],[foreign,BAnchor]]);assert.equal(j.directSelection(),null);
 assert.equal(j.historyRows.length,history);assert.equal(f.events.length,before);
 zoneB.parentNode.open=true;click(zoneB);await j.pending();assert.equal(j.directSelection(),BAnchor);assert.equal(pins().length,0);
 click(b);assert.equal(writes.length,2);await j.pop(-1);
 assert.equal(pins()[0].attrs['aria-pressed'],'true');assert.equal(pins()[0].attrs['aria-label'],'Favorit: Fixture B');
 assert.equal(f.events.length,before);await j.stop(scope);
});
test('direct favorites deny blocked storage, failed save, moved host and observed actor loss',async()=>{
 for(const mode of ['blocked','malformed','quota','moved','pin','peer','actor']){
  const {j,f,scope,writes,pins,click}=await directFavoriteJourney(mode);
  const [pin]=pins(),before=f.events.length;
  if(mode==='blocked'||mode==='malformed')assert.equal(pins().length,0);
  else{
   assert(pin);
   if(mode==='actor'){
    const old=f.root.hass.user;f.root.hass.user={...old,id:'d'.repeat(32)};click(pin);f.root.hass.user=old;click(pin);
   }else if(mode==='moved'){
    const host=pin.parentNode.parentNode,parent=host.parentNode,other=f.document.createElement('div');
    parent.append(other);other.append(host);assert(pin.isConnected);click(pin);parent.append(host);click(pin);
   }else if(mode==='pin'||mode==='peer'){
    const parent=pin.parentNode,other=f.document.createElement('div'),moved=mode==='pin'?pin:pins()[1];
    parent.append(other);other.append(moved);click(pin);assertFavoriteRetired(moved);
    parent.append(moved);click(pin);assert.equal(moved.textContent,'');
   }else{click(pin);assert.equal(pin.attrs['aria-pressed'],'true');assert.match(routeText(j.nativeHost),/nicht gespeichert/);}
  }
  assert.equal(writes.length,0,mode);assert.equal(f.events.length,before);await j.stop(scope);
 }
});
function assertFavoriteRetired(pin){
 assert.equal(pin.textContent,'');assert.equal(pin.attrs['aria-label'],undefined);assert.equal(pin.attrs['aria-pressed'],undefined);
 assert.equal(pin.disabled,true);assert.equal(pin.hidden,true);assert.equal(pin.isConnected,false);
}
test('direct favorites retire displaced evidence on actor withdrawal and route navigation',async()=>{
 for(const mode of ['actor','route']){
  const {j,f,scope,writes,pins,click}=await directFavoriteJourney('current');
  const oldPins=pins(),[pin]=oldPins,before=f.events.length;
  const foreign=f.document.createElement('div'),untouched=f.document.createElement('p');untouched.textContent='foreign unaffected';
  f.document.body.append(foreign);foreign.append(untouched,pin);assert.equal(pin.textContent,'★');assert(pin.isConnected);
  if(mode==='actor'){f.root.hass.user={...f.root.hass.user,id:'d'.repeat(32)};f.tick();click(pin);}
  else{click(pin);await j.menu('native-settings');await j.pending();}
  assert.equal(writes.length,0);assert.equal(f.events.length,before);assert.equal(untouched.parentNode,foreign);assert.equal(untouched.textContent,'foreign unaffected');
  for(const old of oldPins)assertFavoriteRetired(old);
  await j.stop(scope);
 }
});
test('direct favorites detect observed pin or host ABA before storage access; preserve unrelated nodes and zone order',async()=>{
 for(const mode of ['pin','host','callback']){
  const {j,f,scope,writes,pins,click,reads}=await directFavoriteJourney('current');
  const oldPins=pins(),[b,a]=oldPins,content=b.parentNode,before=f.events.length,mark=reads();
  const zoneOrder=()=>content.children.filter(n=>n.tag==='details').map(n=>n.children[0].children[0].textContent);
  assert.match(zoneOrder()[0],/Fixture B/);
  const foreign=f.document.createElement('div'),untouched=f.document.createElement('p');untouched.textContent='untouched';f.document.body.append(foreign);foreign.append(untouched);
  const moved=mode==='host'?content.parentNode:a,parent=moved.parentNode;
  const observer=j.sceneCaptureObservers.find(x=>x.active&&x.targets.has(content));
  foreign.append(moved);parent.append(moved); // physical A→B→A before any user click
  if(mode==='callback'){assert(observer);observer.callback(observer.takeRecords());}else click(b);
  for(const old of oldPins)assertFavoriteRetired(old);
  assert.equal(writes.length,0);assert.equal(reads(),mark);assert.equal(f.events.length,before);
  assert.equal(untouched.parentNode,foreign);assert.equal(untouched.textContent,'untouched');
  assert.match(zoneOrder()[0],/^A ·/);assert.match(zoneOrder()[1],/Fixture B/);click(a);assert.equal(writes.length,0);
  await j.stop(scope);
 }
});
test('direct favorites do not expose stored preferences without observer or after store identity/read loss',async()=>{
 for(const mode of ['observer-missing','replaced','read-lost','method-replaced']){
  const {j,f,scope,writes,pins,click,reads,block,store}=await directFavoriteJourney(mode==='observer-missing'?mode:'current');
  const before=f.events.length,mark=reads(),oldPins=pins(),[pin]=oldPins;
  if(mode==='observer-missing'){assert.equal(mark,0);assert.equal(oldPins.length,0);}
  else{
   if(mode==='replaced')f.document.defaultView.localStorage={getItem(){assert.fail('never read replacement store');},setItem(){assert.fail('never write replacement store');}};
   else if(mode==='method-replaced')store.getItem=()=>assert.fail('never call replacement method');
   else block();
   click(pin);for(const old of oldPins)assertFavoriteRetired(old);
   assert.equal(reads(),mark+(mode==='read-lost'?1:0));click(pin);assert.equal(writes.length,0);
  }
  assert.equal(f.events.length,before);await j.stop(scope);
 }
});
for(const mode of ['store-property','get-method','set-method','getItem','getItem-aba','getItem-host'])test('direct favorites initial storage never reclaims displaced exact zone rows or observed ABA: '+mode,async()=>{
  const j=await normalSettingsJourney({...directManagementFlags,directHabitusEngine:true,directFavoritesObserver:true}),{f,scope}=j;
  try{
   await j.menu('native-settings');const before=f.events.length,key='pilotsuite.zone-favorites.v1:'+f.root.hass.user.id;
   const foreign=f.document.createElement('div'),untouched=f.document.createElement('p');untouched.textContent='foreign unaffected';
   f.document.body.append(foreign);foreign.append(untouched);
   let moved=null,previous=null,reads=0,writes=0,baseOrder=null;
   const move=()=>{
    if(moved)return;
    const zone=j.nativeHost.querySelectorAll('button').find(n=>n.textContent==='Zone öffnen'&&n.parentNode?.tag==='details'&&n.parentNode.children[0]?.children[0]);
    assert(zone,mode);const details=zone.parentNode,content=details.parentNode;
    baseOrder=content.children.filter(n=>n.tag==='details').map(n=>n);
    moved=mode==='getItem-host'?content.parentNode:details;previous=moved.parentNode;
    const next=previous.children[previous.children.indexOf(moved)+1];foreign.append(moved);if(mode==='getItem-aba'){if(next)previous.insertBefore(moved,next);else previous.append(moved);}
   };
   const get=k=>{reads++;assert.equal(k,key);if(mode.startsWith('getItem'))move();return JSON.stringify([BAnchor]);};
   const set=()=>{writes++;};const store={};
   Object.defineProperty(store,'getItem',{get(){if(mode==='get-method')move();return get;}});
   Object.defineProperty(store,'setItem',{get(){if(mode==='set-method')move();return set;}});
   Object.defineProperty(f.document.defaultView,'localStorage',{configurable:true,get(){if(mode==='store-property')move();return store;}});
   await j.menu('native-zones');assert(moved,mode);
   const pins=f.document.body.querySelectorAll('button').filter(n=>n.className==='ps-zone-favorite-toggle');
   assert.equal(pins.length,0,mode);assert.equal(moved.parentNode,mode==='getItem-aba'?previous:foreign,mode+' no reclaim');
   if(mode==='getItem-aba')assert.deepEqual(previous.children.filter(n=>n.tag==='details'),baseOrder,mode+' unchanged original order');
   assert.equal(untouched.parentNode,foreign);assert.equal(untouched.textContent,'foreign unaffected');
   assert.equal(reads,mode.startsWith('getItem')?1:0,mode);assert.equal(writes,0);assert.equal(f.events.length,before);
  }finally{await j.stop(scope);}
});
test('direct favorites every storage lookup/read/write has a live zone-edge witness, also after normal sorting',async()=>{
 const j=await normalSettingsJourney({...directManagementFlags,directHabitusEngine:true,directFavoritesObserver:true}),{f,scope}=j;
 try{
  await j.menu('native-settings');const key='pilotsuite.zone-favorites.v1:'+f.root.hass.user.id,before=f.events.length;
  let raw=JSON.stringify([BAnchor]),reads=0,writes=0,unwatched=0;
  const witnessed=()=>{
   const zone=j.nativeHost.querySelectorAll('button').find(n=>n.textContent==='Zone öffnen');assert(zone);
   const content=zone.parentNode.parentNode;
   if(!j.sceneCaptureObservers.some(w=>w.active&&w.targets.has(content)))unwatched++;
  };
  const get=k=>{witnessed();assert.equal(k,key);reads++;return raw;};
  const set=(k,v)=>{witnessed();assert.equal(k,key);writes++;raw=v;};const store={};
  Object.defineProperty(store,'getItem',{get(){witnessed();return get;}});Object.defineProperty(store,'setItem',{get(){witnessed();return set;}});
  Object.defineProperty(f.document.defaultView,'localStorage',{configurable:true,get(){witnessed();return store;}});
  await j.menu('native-zones');const pins=()=>j.nativeHost.querySelectorAll('button').filter(n=>n.className==='ps-zone-favorite-toggle');
  const [b]=pins();assert.equal(b.attrs['aria-pressed'],'true');assert.equal(reads,1);assert.equal(writes,0);
  b.onclick({isTrusted:true,currentTarget:b});assert.equal(b.attrs['aria-pressed'],'false');assert.equal(reads,2);assert.equal(writes,1);
  b.onclick({isTrusted:true,currentTarget:b});assert.equal(b.attrs['aria-pressed'],'true');assert.equal(reads,3);assert.equal(writes,2);
  assert.equal(unwatched,0,'no storage property or method lookup, read or write while zone witness is disconnected');assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});
test('direct main overview history has explicit null, same-hash Back/Forward retires old DOM and restores exact current selected zone',async()=>{
 const j=await normalSettingsJourney({...directManagementFlags,mobile:true}),{f,scope}=j;const before=f.events.length;
 assert.deepEqual(plain(j.historyRows[0].state),{psNativeZone:{anchor:null,room:null}});assert.equal(j.historyRows.length,1);assert.equal(j.directSelection(),null);
 const overviewSection=j.nativeHost.children[0];
 await j.selectZone(anchor);assert.equal(j.directSelection(),anchor);assert.equal(j.historyRows.length,2);
 assert.deepEqual(plain(j.historyRows[1].state),{psNativeZone:{anchor,room:null}});assert.equal(j.menuChanges.length,1);
 const selected=j.nativeHost.children[0];assert.notEqual(selected,overviewSection);assert(!overviewSection.isConnected);
 await j.pop(-1);assert.equal(j.directSelection(),null);assert(!selected.isConnected);assert.equal(j.historyRows.length,2);
 await j.pop(1);assert.equal(j.directSelection(),anchor);assert.equal(j.historyRows.length,2);
 assert.equal(f.sandbox.nativeFacade,scope);assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);await j.stop(scope);
});
test('direct same-anchor scene Back and Forward retain only the current unsaved draft without rewriting history',async()=>{
 for(const mobile of [true,false])for(const mode of ['edited','role','uid','detached','empty','other']){
  const x=await localCaptureFixture({mobile}),{j,f,scope}=x;
  try{
   for(const id of mode==='other'?[BAnchor,anchor]:[anchor]){
    const pick=routeButton(j.nativeHost,'Andere Habitus-Zone wählen');
    pick.click({isTrusted:true,currentTarget:pick});await j.pending();assert.equal(j.directSelection(),null);
    const choice=routeButton(j.nativeHost,scope.readDirectStockPublication().zones.find(z=>z.id===id).name);
    choice.click({isTrusted:true,currentTarget:choice});await j.pending();assert.equal(j.directSelection(),id);
   }
   if(mode==='empty'){const section=j.nativeHost.children[0];await j.pop(-2);assert(!section.isConnected);continue;}
   x.open();const m=await x.mounted(),ui=captureDraftControls(m);ui.open();
   const name=ui.draft.children.find(node=>node.tag==='label').children[0];
   name.value='Abendlicht';ui.choose(0);ui.choose(1);assert.equal(JSON.parse(ui.output.value).name,name.value);
   name.focus();assert.equal(f.document.activeElement,name);const yaml=ui.output.value,before=f.events.length,history=plain(j.historyRows),events=j.routeEvents.length;
   if(mode!=='other')assert.deepEqual(history.at(-1),history.at(-3));
   if(mode==='uid')f.root.hass.entities[captureKelvin].unique_id='wrong';
   if(mode==='role')f.root.hass.user={...f.root.hass.user,is_admin:false};
   if(mode==='detached')m.host.remove();
   await j.pop(-2);
   if(mode==='other')assert.equal(j.directSelection(),BAnchor);
   if(mode==='edited'){
    for(const direction of ['back','forward']){
     if(direction==='forward')await j.pop(2);
     assert.equal(m.host.isConnected,true,direction);assert.equal(ui.output.value,yaml);
     assert.equal(f.document.activeElement,name);assert(m.receipt.scopeCurrent());assert.equal(j.sceneCaptureMounts.length,1);
     assert.equal(j.directSelection(),anchor);assert.equal(f.events.length,before);
     assert.deepEqual(plain(j.historyRows),history);assert.equal(j.routeEvents.length,events);
    }
    await j.pop(-1);assert.equal(j.directSelection(),null);
   }
   assert.equal(ui.output.value,'');assert.equal(m.host.isConnected,false);assert.equal(m.receipt.scopeCurrent(),false);
  }finally{await j.stop(scope);}
 }
});
test('direct main actual selected Automation/Scene mounts keep current zone, deliberate picker and exact history, no extra wire or metadata',async()=>{
 const j=await normalSettingsJourney(directManagementFlags),{f,scope}=j;const before=f.events.length;
 await j.selectZone(anchor);const zoneSection=j.nativeHost.children[0];await j.menu('native-rules');assert.equal(j.directSelection(),anchor);assert(!zoneSection.isConnected);
 assert.match(routeText(j.nativeHost),/1 Automation direkt zugeordnet/);assert.match(routeText(j.nativeHost),/Rule A/);
 assert(!routeText(j.nativeHost).includes('Scene A'));const unavailableDetails=routeButton(j.nativeHost,'Konfiguration prüfen');assert(!unavailableDetails||unavailableDetails.hidden&&unavailableDetails.disabled);const original=routeButton(j.nativeHost,'Original in Home Assistant');assert(original&&!original.disabled);
 const ruleSection=j.nativeHost.children[0];await j.menu('native-scenes');assert.equal(j.directSelection(),anchor);assert(!ruleSection.isConnected);assert(!original.isConnected);
 assert.match(routeText(j.nativeHost),/Scene A/);assert(!routeText(j.nativeHost).includes('Scene B'));assert(!routeText(j.nativeHost).includes('Rule A'));
 const change=routeButton(j.nativeHost,'Andere Habitus-Zone wählen');assert(change);let n=j.historyRows.length;
 change.click({isTrusted:false,currentTarget:change});await turn();assert.equal(j.historyRows.length,n);
 change.click({isTrusted:true,currentTarget:change});await j.pending();assert.equal(j.directSelection(),null);assert(!change.isConnected);
 assert.equal(j.historyRows.length,n+1);assert.match(routeText(j.nativeHost),/Wähle zuerst eine Habitus-Zone/);
 change.click({isTrusted:true,currentTarget:change});await turn();assert.equal(j.historyRows.length,n+1);
 const choice=routeButton(j.nativeHost,'Fixture B')??j.nativeHost.querySelectorAll('button').find(node=>/Fixture B/i.test(node.textContent));assert(choice);
 choice.click({isTrusted:true,currentTarget:choice});await j.pending();assert.equal(j.directSelection(),BAnchor);
 assert.match(routeText(j.nativeHost),/Scene B/);assert(!routeText(j.nativeHost).includes('Scene A'));assert(!routeText(j.nativeHost).includes('Rule A'));
 assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeRules:{anchor:BAnchor,section:'scenes'}});
 const selectedScene=j.nativeHost.children[0];await j.pop(-1);assert.equal(j.directSelection(),null);assert(!selectedScene.isConnected);await j.pop(1);assert.equal(j.directSelection(),BAnchor);
 await j.menu('native-rules');assert.equal(j.directSelection(),BAnchor);assert.match(routeText(j.nativeHost),/0 Automationen direkt zugeordnet/);
 assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);assert.equal(f.sandbox.nativeFacade,scope);
 const currentMenus=f.sandbox.sidebar.querySelectorAll('a').filter(a=>a.attrs['aria-current']==='page');assert.equal(currentMenus.length,1);assert.equal(currentMenus[0].hash,'#ps-native-rules');
 await j.stop(scope);
});
test('direct main selected management Settings round-trip reattests exact owner, stale physical owner denies without new read',async()=>{
 for(const route of ['native-rules','native-scenes']){
  const j=await normalSettingsJourney(directManagementFlags),{f,scope}=j;await j.selectZone(anchor);await j.menu(route);
  const old=scope.readDirectStockPublication();assert(j.nav('config'));await j.clear();assert.equal(old.current(),false);const before=f.events.length;
  assert(j.nav(route,{nativeZone:{anchor,section:route==='native-rules'?'rules':'scenes'}}));const fresh=await j.finish(true,4);
  assert(fresh?.connection.connected&&fresh!==scope);assert.equal(j.directSelection(),anchor);directJourneyExpected(f.events.slice(before));await j.stop(fresh,4);
 }
 const j=await normalSettingsJourney(directManagementFlags),{f,scope}=j;await j.selectZone(anchor);await j.menu('native-scenes');assert(j.nav('config'));await j.clear();
 const before=f.events.length;f.connection.socket={readyState:1};assert(j.nav('native-scenes',{nativeZone:{anchor,section:'scenes'}}));assert.equal(await j.finish(false),null);
 assert(j.neutral());assert.equal(f.events.length,before);assert.equal(scope.connection.connected,false);f.assertPassive();
});
test('direct main foreign requested management anchor stays neutral and no stale selected member crosses route',async()=>{
 const j=await normalSettingsJourney(directManagementFlags),{f,scope}=j;
 await j.selectZone(anchor);const before=f.events.length;
 assert(j.nav('native-rules',{nativeZone:{anchor:'binary_sensor.foreign',section:'rules'}}));await j.pending();assert.equal(j.directSelection(),null);
 assert.match(routeText(j.nativeHost),/Wähle zuerst eine Habitus-Zone/);assert(!routeText(j.nativeHost).includes('Rule A'));assert(!routeButton(j.nativeHost,'Original in Home Assistant'));
 await j.menu('native-scenes');assert.equal(j.directSelection(),null);assert(!routeText(j.nativeHost).includes('Scene A'));
 assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);await j.stop(scope);
});

const directBrainFlags={...directManagementFlags,directBrainMount:true};
for(const route of ['native-scenes','native-rules','native-styx','native-brain'])test('direct main name-only delivery updates both colliding anchors in place on '+route,async()=>{
 const j=await normalSettingsJourney({...directBrainFlags,directStyxMount:true}),{f,scope}=j;
 try{
  const attributes=f.root.hass.states[anchor].attributes;
  attributes.friendly_name='Flur';await j.selectZone(anchor);await j.menu(route);await turn();f.tick();
  const before=f.events.length,count=j.historyRows.length,brain=j.brainMounts[0],styx=j.styxMounts[0];
  const sidebar=j.zoneNavList.querySelectorAll('button'),same=sidebar.find(b=>b.dataset.zoneAnchor===anchor);
  const label='Fixture B ('+anchor+')',peer='Fixture B ('+BAnchor+')';
  assert.equal(same.textContent,'Flur');same.focus();
  const first=j.nativeHost.children[0];
  for(const [raw,expected,other] of [['Fixture B',label,peer],['Flur','Flur','Fixture B']]){
   attributes.friendly_name=raw;f.tick();await turn();
   if(brain){
    assert.deepEqual(brain.labels.at(-1),{[anchor]:expected,[BAnchor]:other});
    assert.equal(brain.opts.memberName(anchor),expected);assert.equal(brain.opts.memberName(BAnchor),BAnchor);
    assert.equal(j.brainMounts.length,1);assert.equal(brain.drills.length,1);
   }else assert(routeText(j.nativeHost).includes((styx?'':' · ')+expected));
   if(styx)assert.deepEqual([j.styxMounts.length,styx.options.typed.anchor],[1,anchor]);
   assert.equal(same.textContent,expected);assert.equal(sidebar.find(b=>b!==same).textContent,other);
   assert.equal(j.nativeHost.children[0],first);assert.equal(f.document.activeElement,same);assert(same.isConnected);
   assert.equal(j.directSelection(),anchor);assert.equal(j.historyRows.length,count);
   assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);
  }
  await j.menu('native-zones');attributes.friendly_name='Später';f.tick();await turn();
  assert(!first.isConnected);assert(!routeText(first).includes('Später'));
  if(brain)assert.equal(brain.disposed,1);
 }finally{await j.stop(scope);}
});
test('direct main name-only Styx refresh preserves a draft but the next preset displays the current zone',async()=>{
 const j=await normalSettingsJourney(directStyxFlags),{f,scope}=j;
 try{
  const attrs=f.root.hass.states[anchor].attributes;attrs.friendly_name='Flur';await j.selectZone(anchor);await j.menu('native-styx');f.tick();
  const before=f.events.length,entry=j.styxMounts[0],form=styxForm(entry),preset=form.preset('Temperatur');
  form.input.value='Eigener Text';form.input.oninput();form.input.focus();
  attrs.friendly_name='Fixture B';f.tick();assert.equal(form.input.value,'Eigener Text');assert.equal(f.document.activeElement,form.input);
  preset.onclick({isTrusted:true,currentTarget:preset});
  assert.equal(form.input.value,'Wie ist die Temperatur in „Fixture B ('+anchor+')“?');
  assert.equal(entry.options.typed.name,'Flur');assert.equal(entry.options.typed.anchor,anchor);
  attrs.friendly_name='Küche';f.tick();preset.onclick({isTrusted:true,currentTarget:preset});
  assert.equal(form.input.value,'Wie ist die Temperatur in „Küche“?');
  await j.menu('native-zones');assert.equal(form.input.value,'');preset.onclick({isTrusted:true,currentTarget:preset});
  assert.equal(form.input.value,'');assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});
test('direct main name-only change cannot revive a retired Brain or a withdrawn owner',async()=>{
 const j=await normalSettingsJourney(directBrainFlags),{f,scope}=j;
 await j.menu('native-brain');await turn();f.tick();
 const [brain]=j.brainMounts,labels=brain.labels.length,mark=f.events.length;
 const actor=f.root.hass.user;f.root.hass.user={...actor,is_admin:false};
 f.root.hass.states[anchor].attributes.friendly_name='Nicht übernehmen';f.tick();await turn();
 f.root.hass.user=actor;f.tick();await turn();
 assert.equal(brain.labels.length,labels);assert.equal(brain.disposed,1);
 assert.equal(scope.readDirectStockPublication(),null);assert.equal(f.events.length,mark);
 await j.stop(scope);
});
test('direct main name-only chooser stays focused and selects original ID after collision',async()=>{
 const j=await normalSettingsJourney({...directBrainFlags,directStyxMount:true}),{f,scope}=j;
 try{
  const attrs=f.root.hass.states[anchor].attributes;attrs.friendly_name='Flur';await j.menu('native-styx');f.tick();
  const before=f.events.length,b=routeButton(j.nativeHost,'Flur');b.focus();
  attrs.friendly_name='Fixture B';f.tick();
  assert.equal(b.textContent,'Fixture B ('+anchor+')');assert.equal(f.document.activeElement,b);assert(b.isConnected);
  await styxChoose(j,b.textContent);assert.equal(j.directSelection(),anchor);assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});
for(const route of ['native-styx','native-brain'])test('direct main '+route+' uses the exact chooser labels but keeps anchor and typed name distinct',async()=>{
 const j=await normalSettingsJourney({...directBrainFlags,directStyxMount:true,directZoneCollision:true}),{f,scope}=j,before=f.events.length;
 const original='Büro ('+anchor+')',labels={[anchor]:original+' #2',[BAnchor]:'Bu\u0308ro ('+BAnchor+')','binary_sensor.fixture_c':original};
 assert.deepEqual(Object.fromEntries(j.zoneNavList.querySelectorAll('button').map(b=>[b.dataset.zoneAnchor,b.textContent])),labels);
 if(route==='native-styx'){
  await j.selectZone(anchor);await j.menu(route);
  const {typed}=j.styxMounts.at(-1).options;
  assert.equal(typed.anchor,anchor);assert.equal(typed.name,'Büro');
  assert(routeText(j.nativeHost).includes(labels[anchor]));
 }else{
  await j.menu(route);await turn();const {rows,opts}=j.brainMounts[0];
  assert.deepEqual(Object.fromEntries(rows.map(row=>[row.anchor,row.name])),labels);
  for(const [id,name] of Object.entries(labels))assert.equal(opts.memberName(id),name);
  opts.onDrill(anchor);
 }
 assert.equal(j.directSelection(),anchor);assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);await j.stop(scope);
});
const brainSourceClick=(entry,anchor)=>{
 const pane=entry.surface.parentNode,pointer={isTrusted:true,eventPhase:2,composedPath:()=>[entry.surface,pane]};
 pane.sourceEvents.get('click')(pointer);entry.opts.onSelect(anchor);
};
test('direct main Brain actual mount route preserves overview, selected B and same-hash history without extra stock reads or graph evidence',async()=>{
 const j=await normalSettingsJourney(directBrainFlags),{f,scope}=j,before=f.events.length;
 await j.menu('native-brain');await turn();assert.equal(j.brainMounts.length,1);const first=j.brainMounts[0];
 assert.equal(j.directSelection(),null);assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeSensor:{anchor:null}});
 assert.equal(first.rows.length,2);assert.equal(first.opts.defaultAnatomy,true);assert.equal(first.opts.observePaths,false);
 assert.equal(first.opts.prepareSensorHistory,undefined);assert.equal(first.opts.onRuleHelper,undefined);
 let historyCount=j.historyRows.length;first.opts.onDrill(BAnchor);assert.equal(j.directSelection(),BAnchor);
 assert.equal(j.historyRows.length,historyCount+1);assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeSensor:{anchor:BAnchor}});
 assert.deepEqual(first.drills.at(-1).slice(0,2),[BAnchor,[]]);assert(first.opts.selectionScopeCurrent(BAnchor));
 first.opts.onOverview();assert.equal(j.directSelection(),null);assert.equal(j.historyRows.length,historyCount+2);
 await j.pop(-1);await turn();assert.equal(first.disposed,1);assert.equal(j.brainMounts.length,2);
 assert.equal(j.directSelection(),BAnchor);assert.equal(j.historyRows.length,historyCount+2);
 const second=j.brainMounts[1];assert.equal(second.drills.at(-1)[0],BAnchor);assert(second.opts.selectionScopeCurrent(BAnchor));
 first.opts.onDrill(anchor);assert.equal(j.directSelection(),BAnchor);assert.equal(j.historyRows.length,historyCount+2);
 await j.pop(1);await turn();const third=j.brainMounts[2];assert(third);assert.equal(second.disposed,1);assert.equal(j.directSelection(),null);assert.equal(third.drills.length,0);
 third.opts.onDrill(BAnchor);assert.equal(j.directSelection(),BAnchor);await j.menu('native-scenes');
 assert.equal(third.disposed,1);assert.equal(j.directSelection(),BAnchor);assert.match(routeText(j.nativeHost),/Scene B/);assert(!routeText(j.nativeHost).includes('Scene A'));
 assert.equal(f.sandbox.nativeFacade,scope);assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);await j.stop(scope);
});
test('direct main Brain actual initial requested anchor commits once and trusted exact renderer Bedienen returns to same zone',async()=>{
 const j=await normalSettingsJourney(directBrainFlags),{f,scope}=j;await j.selectZone(anchor);const count=j.historyRows.length,before=f.events.length;
 await j.menu('native-brain');await turn();const first=j.brainMounts[0];assert(first);
 assert.equal(first.drills.at(-1)[0],anchor);assert.equal(j.directSelection(),anchor);assert.equal(j.historyRows.length,count+1);
 assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeSensor:{anchor}});
 first.opts.onSelect(anchor);await turn();assert.equal(j.historyRows.length,count+1);
 brainSourceClick(first,anchor);await j.pending();assert.equal(j.directSelection(),anchor);
 assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeZone:{anchor,room:null}});assert.equal(first.disposed,1);
 first.opts.onDrill(BAnchor);await turn();assert.equal(j.historyRows.length,count+2);assert.equal(j.directSelection(),anchor);
 await j.menu('native-brain');await turn();const second=j.brainMounts[1];assert(second);second.opts.onOverview();assert.equal(j.directSelection(),null);
 brainSourceClick(second,BAnchor);await j.pending();assert.equal(j.directSelection(),BAnchor);assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeZone:{anchor:BAnchor,room:null}});
 assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);await j.stop(scope);
});
test('direct main Brain held renderer import cannot repaint departed W route, no stale history or extra owner query',async()=>{
 const j=await normalSettingsJourney({...directBrainFlags,brainHoldRenderer:true}),{f,scope}=j;await j.selectZone(anchor);const before=f.events.length;
 await j.menu('native-brain');await turn();assert.equal(j.brainLoads.length,1);assert.equal(j.brainMounts.length,0);
 // A requested but not mounted Brain selection is not a current selected UI context.
 assert.equal(j.directSelection(),null);const oldSection=j.nativeHost.children[0];await j.menu('native-rules');assert.equal(j.directSelection(),null);assert(!oldSection.isConnected);
 const n=j.historyRows.length;j.brainLoads[0]();await turn();assert.equal(j.brainMounts.length,0);assert.equal(j.historyRows.length,n);
 assert.match(routeText(j.nativeHost),/Wähle zuerst eine Habitus-Zone/);assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);await j.stop(scope);
});

const firstDevice='c'.repeat(32),secondDevice='d'.repeat(32);
const physicalDevice=(id,name='Tisch')=>({id,name,name_by_user:null,disabled_by:null,entry_type:null,labels:[],area_id:null});
const groupedDirectMembers=()=>[
 {id:'sensor.group_lux',platform:'zha',state:'21',attrs:{device_class:'illuminance',unit_of_measurement:'lx'},deviceId:firstDevice,labels:['fixture','fixture_b']},
 {id:'light.group_lamp',platform:'zha',state:'on',attrs:{friendly_name:'Lampe',brightness:128},deviceId:firstDevice,labels:['fixture','fixture_b']},
 {id:'sensor.group_temp',platform:'zwave_js',state:'20.5',attrs:{device_class:'temperature',unit_of_measurement:'°C'},deviceId:secondDevice},
 {id:'switch.group_socket',platform:'zwave_js',state:'off',attrs:{device_class:'outlet'},deviceId:secondDevice},
];
const deviceFlags=()=>({directPlan:true,directSecondZone:true,directMembers:groupedDirectMembers(),directDevices:[physicalDevice(firstDevice),physicalDevice(secondDevice)]});
const planFor=(publication,id=anchor)=>publication.zones.find(zone=>zone.id===id)?.devicePlan;
test('direct stock complete owner devicePlan uses exact saved unique IDs and real compact device relation, same-name separate shared groups stable on State',async()=>{
 const {f,watch,run}=await directOwnerFixture(deviceFlags()),scope=await finishDirectOwner(run(),watch);assert(scope);
 const initial=scope.readDirectStockPublication();assert(initial.completeRoster);const plan=planFor(initial),shared=planFor(initial,'binary_sensor.fixture_b');assert(plan&&shared);
 const groups=Object.fromEntries(plain(plan.devices).map(row=>[row.id,row]));assert.deepEqual(Object.keys(groups).sort(),[firstDevice,secondDevice].sort());
 assert.deepEqual(groups[firstDevice],{id:firstDevice,name:'Tisch',entities:['light.group_lamp','sensor.group_lux']});
 assert.deepEqual(groups[secondDevice],{id:secondDevice,name:'Tisch',entities:['switch.group_socket','sensor.group_temp']});
 assert.deepEqual(plain(shared.devices),[groups[firstDevice]]);assert(plan.ungrouped.includes(entity));
 assert(Object.isFrozen(plan)&&Object.isFrozen(plan.devices)&&Object.isFrozen(plan.devices[0].entities));assert(!Object.hasOwn(f.root.hass.entities['light.group_lamp'],'id'));
 const before=f.events.length;f.root.hass.states={...f.root.hass.states,'light.group_lamp':{...f.root.hass.states['light.group_lamp'],state:'off'}};f.tick();
 const next=scope.readDirectStockPublication();assert.equal(next.current,initial.current);assert.equal(planFor(next),plan);assert.equal(planFor(next,'binary_sensor.fixture_b'),shared);assert(next.current());
 assert.equal(next.zones.find(zone=>zone.id===anchor).members.find(row=>row.id==='light.group_lamp').state,'off');assert.equal(f.events.length,before);assert.equal(before,5);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});
test('direct stock devicePlan duplicate full internal ID, disabled/service/absent device and partial roster never create unproven group',async()=>{
 for(const mode of ['duplicate','disabled','service','absent','partial']){
  const flags=deviceFlags();
  if(mode==='duplicate'){flags.directMembers[0].registryId='9'.repeat(32);flags.directMembers[1].registryId=flags.directMembers[0].registryId;}
  if(mode==='disabled')flags.directDevices[0].disabled_by='user';
  if(mode==='service')flags.directDevices[0].entry_type='service';
  if(mode==='absent')flags.directDevices.shift();
  if(mode==='partial')flags.directPartial=true;
  const {f,watch,run}=await directOwnerFixture(flags),scope=await finishDirectOwner(run(),watch);assert(scope,mode);const publication=scope.readDirectStockPublication();
  if(mode==='partial'){assert.equal(publication.completeRoster,false);assert.equal(planFor(publication),undefined);}
  else{assert(publication.completeRoster);const plan=planFor(publication);assert(plan,mode);assert.deepEqual(plain(plan.devices.map(row=>row.id)),[secondDevice],mode);
   assert(plan.ungrouped.includes('light.group_lamp'));assert(plan.ungrouped.includes('sensor.group_lux'));}
  assert.equal(f.events.length,5);scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
});
test('direct stock devicePlan mismatched optional live ID fails exact existing owner check; observed device/member loss cannot reparent or revive',async()=>{
 const wrong=deviceFlags();wrong.directMembers[0].liveId='7'.repeat(32);
 const denied=await directOwnerFixture(wrong),deniedWork=denied.run();assert.equal(await finishDirectOwner(deniedWork,denied.watch),null);
 assert.deepEqual(denied.f.events.slice(0,2),['attest','auth/current_user']);await finishDirectOff(denied.watch,4);denied.f.assertPassive();
 for(const mode of ['compact-row','device-moved','device-disabled','device-type','device-missing-appeared']){
  const flags=deviceFlags();if(mode==='device-missing-appeared')flags.directDevices.shift();
  const {f,watch,run}=await directOwnerFixture(flags),scope=await finishDirectOwner(run(),watch);assert(scope);
  const old=scope.readDirectStockPublication(),live=f.root.hass.entities['light.group_lamp'],device=f.root.hass.devices[firstDevice],before=f.events.length;
  let restore;
  if(mode==='compact-row'){f.root.hass.entities['light.group_lamp']={...live};restore=()=>{f.root.hass.entities['light.group_lamp']=live;};}
  if(mode==='device-moved'){live.device_id=secondDevice;restore=()=>{live.device_id=firstDevice;};}
  if(mode==='device-disabled'){device.disabled_by='user';restore=()=>{device.disabled_by=null;};}
  if(mode==='device-type'){device.entry_type='service';restore=()=>{device.entry_type=null;};}
  if(mode==='device-missing-appeared'){f.root.hass.devices[firstDevice]=physicalDevice(firstDevice);restore=()=>{delete f.root.hass.devices[firstDevice];};}
  assert.equal(old.current(),false,mode);restore();assert.equal(old.current(),false,mode);assert.equal(scope.readDirectStockPublication(),null);
  assert.equal(f.events.length,before);await finishDirectOff(watch,4);f.assertPassive();
 }
});

// Direct zone display order uses the real admitted group/model and initial DOM,
 // not a duplicate device list. Test both a full and a partial roster.
for(const partial of [false,true])test('direct zone device ordering primary singleton/group before passive devices, stable custody '+partial,async()=>{
 const specs=[
  ['sensor.order_battery','A Akku',firstDevice,'100',{device_class:'battery',unit_of_measurement:'%'}],
  ['sensor.order_temperature','A Temperatur',firstDevice,'21',{device_class:'temperature',unit_of_measurement:'°C'}],
  ['light.order_group','M Licht',secondDevice,'on',{brightness:128}],
  ['sensor.order_group_lux','M Lux',secondDevice,'24',{device_class:'illuminance',unit_of_measurement:'lx'}],
  ['sensor.order_lux','B Helligkeit',null,'0',{device_class:'illuminance',unit_of_measurement:'lx'}],
  ['light.order_single','Z Licht',null,'off',{supported_color_modes:['onoff']}],
  ['media_player.order_room','Z Musik',null,'paused',{supported_features:1|4096,group_members:['media_player.order_room']}],
  ['climate.order_thermo','Z Thermostat',null,'heat',{supported_features:1,temperature:22,min_temp:5,max_temp:30}],
  ['camera.order_room','B Kamera',null,'idle',{}],
 ];
 const flags={...directManagementFlags,directHabitusEngine:true,directPlan:true,directPartial:partial,
  directDevices:[physicalDevice(firstDevice,'A Messgerät'),physicalDevice(secondDevice,'M Leuchte')],
  directMembers:specs.map(([id,name,deviceId,state,attrs],i)=>({id,deviceId,state,
   registryId:String(i+10).padStart(32,'0'),platform:id.startsWith('media_player.')?'sonos':'fixture',attrs:{friendly_name:name,...attrs}}))};
 const j=await normalSettingsJourney(flags),{f,scope}=j;
 try{
  // The actual App markup loads this exact existing frozen presentation helper.
  f.document.defaultView.PilotSuiteNativeHabitusLayout=f.sandbox.window.PilotSuiteNativeHabitusLayout;
  await j.menu('native-settings');await j.menu('native-zones');await j.selectZone(anchor);
  assert.equal(j.directSelection(),anchor);const before=f.events.length,hist=j.historyRows.length;
  const publication=scope.readDirectStockPublication();assert.equal(publication.completeRoster,!partial);
  const ids=[entity,...specs.map(row=>row[0])],cards=new Map(ids.map(id=>[id,engineCard(j.nativeHost,id)]));
  for(const [id,card] of cards)assert(card,id);
  const row=cards.get('sensor.order_battery'),list=partial?row.parentNode.parentNode:row.parentNode.parentNode.parentNode.parentNode;
  assert.equal(list.tag,'ul');
  const flat=()=>list.children.flatMap(li=>{
   if(li.attrs['data-ps-stock-device-group']==='true'){
    return li.children[1].children.map(n=>n.children[0].children.find(c=>c.tag==='code').textContent);
   }
   return [li.children[0].children.find(c=>c.tag==='code').textContent];
  });
  const expected=partial?
   [entity,'light.order_group','light.order_single','media_player.order_room','climate.order_thermo',
    'sensor.order_battery','sensor.order_temperature','sensor.order_lux','camera.order_room','sensor.order_group_lux']:
   ['light.order_group','sensor.order_group_lux',entity,'light.order_single','media_player.order_room','climate.order_thermo',
    'sensor.order_battery','sensor.order_temperature','sensor.order_lux','camera.order_room'];
  // Rank ties preserve the original order of the already validated layout.
  // Every original member is still rendered exactly once.
  assert.deepEqual(flat(),expected);assert.equal(new Set(flat()).size,ids.length);
  const initialParents=new Map([...cards].map(([id,card])=>[id,card.parentNode.parentNode]));
  if(!partial){assert.equal(initialParents.get('light.order_group'),initialParents.get('sensor.order_group_lux'));
   assert.equal(initialParents.get('sensor.order_battery'),initialParents.get('sensor.order_temperature'));
   assert.notEqual(initialParents.get('sensor.order_battery'),list);
   assert.equal(initialParents.get('light.order_single'),list);}
  else for(const parent of initialParents.values())assert.equal(parent,list);
  const light=cards.get('light.order_single'),camera=cards.get('camera.order_room'),search=directFind(j.nativeHost,n=>n.tag==='input'&&n.type==='search');
  assert(search);assert(!light.open&&!camera.open);
  light.open=true;light.dispatchEvent(new Event('toggle'));
  search.value='Akku';search.oninput();assert(light.open&&!camera.open);
  assert.equal(cards.get('sensor.order_battery').parentNode.attrs['data-ps-stock-miss'],'false');
  assert.equal(light.parentNode.attrs['data-ps-stock-miss'],'true');
  f.root.hass.states['light.order_single']={entity_id:'light.order_single',state:'on',attributes:{friendly_name:'Z Licht',supported_color_modes:['onoff']}};
  f.tick();await turn();assert.equal(scope.readDirectStockPublication().current,publication.current);
  search.value='';search.oninput();assert.deepEqual(flat(),expected);assert(light.open&&!camera.open);
  for(const [id,card] of cards){assert.equal(engineCard(j.nativeHost,id),card);assert.equal(card.parentNode.parentNode,initialParents.get(id));}
  assert.equal(j.historyRows.length,hist);assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});

function directTypedFixture(flags={}){
 const xPromise=directOwnerFixture(flags);
 return xPromise.then(x=>{
  const {f}=x,make=f.sandbox.E;
  f.sandbox.E=(...args)=>{const node=make(...args),on=node.addEventListener.bind(node);node.sourceEvents=new Map();node.addEventListener=(kind,fn,...opts)=>{node.sourceEvents.set(kind,fn);on(kind,fn,...opts);};return node;};
  f.sandbox.B=(label,fn)=>Object.assign(f.sandbox.E('button',label),{click:fn});
  return x;
 });
}
const directFind=(root,predicate)=>predicate(root)?root:root.children.map(n=>directFind(n,predicate)).find(Boolean);
function directRange(control,label){const input=directFind(control,node=>node.tag==='input'&&node.attrs['aria-label']?.startsWith(label+':'));assert(input,label);return input;}
const directChange=(input,trusted=true)=>input.sourceEvents.get('change')({isTrusted:trusted,currentTarget:input});
const typedControl=(scope,id)=>{const member=directActionMember(scope,id);assert(member,id);const control=scope.mountDirectStockControl({anchor,entity:id,name:member.name,isCurrent:()=>true});assert(control,id);return control;};
for(const [unit,value,step] of [['°C',21,.25],['°F',68,2]])test('direct thermostat '+unit+' uses HA step and denies contradictory units without losing Original',async()=>{
 const id='climate.fixture',other=unit==='°C'?'°F':'°C';
 const spec={id,platform:'fixture',state:'heat',attrs:{supported_features:1,min_temp:5,max_temp:90,temperature:value,target_temp_step:step}};
 const j=await directOriginalSourceFixture({directMembers:[spec]},id),{f,watch,scope}=j;
 f.root.hass.config.unit_system.temperature=unit;
 const state=f.root.hass.states[id],control=typedControl(scope,id),[buttons,status]=control.children,[minus,target,plus]=buttons.children;
 assert.equal(target.textContent,'Soll '+value+' '+unit);assert(!minus.disabled&&!plus.disabled);
 const mark=f.events.length;
 state.attributes.unit_of_measurement=other;f.tick();clickSource(plus);clickSource(minus);await settle();
 assert.deepEqual(f.events.slice(mark),[]);assert(minus.disabled&&plus.disabled);
 assert.equal(target.textContent,'Sollwert nicht verfügbar');assert.equal(status.hidden,false);
 assert.equal(await j.ask(),'opened');assert.deepEqual(j.dialogs,[id]);j.close();assert.equal(j.focus.at(-1),'opener');
 for(const reported of [unit,undefined]){
  const attributes={...spec.attrs};if(reported)attributes.unit_of_measurement=reported;
  f.root.hass.states[id]={...state,attributes};f.tick();assert.equal(buttons.children[2],plus);
  assert(!minus.disabled&&!plus.disabled);assert.equal(status.hidden,!!reported);
  if(!reported)assert.equal(status.textContent,'Befehl an Home Assistant gesendet.');
  const before=f.events.length;clickSource(reported?plus:minus);await settle();
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','climate','set_temperature',{entity_id:id,temperature:value+(reported?step:-step)}]]);
 }
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});
test('direct thermostat unit conflict during attestation cancels held step through recovery',async()=>{
 let hold=false,release;const gate=new Promise(resolve=>release=resolve),id='climate.fixture';
 const {f,watch,run}=await directTypedFixture({directMembers:directActionSpecs,onAttest:()=>hold?gate:undefined});
 const scope=await finishDirectOwner(run(),watch),plus=typedControl(scope,id).children[0].children[2],mark=f.events.length;
 const attrs=f.root.hass.states[id].attributes;hold=true;clickSource(plus);await settle();
 attrs.unit_of_measurement='°F';f.tick();delete attrs.unit_of_measurement;f.tick();hold=false;release();await settle();
 assert.deepEqual(f.events.slice(mark),['attest']);assert(!plus.disabled);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});
for(const sonos of [true,false])test('direct focused media withdrawal keeps focus, blocks stale clicks and retains Original: '+(sonos?'Sonos':'Fire TV'),async()=>{
 const id=sonos?'media_player.sonos':'media_player.tv',peer='media_player.peer';
 const spec=sonos?{id,platform:'sonos',state:'playing',attrs:{supported_features:9,group_members:[id],is_volume_muted:false}}:
  {id,platform:'androidtv',state:'off',attrs:{device_class:'tv',supported_features:128}};
 const j=await directOriginalSourceFixture({directMembers:[spec]},id),{f,watch,scope}=j;
 const control=typedControl(scope,id),status=control.children[1],find=()=>directFind(control,n=>n.tag==='button'&&n.textContent===(sonos?'Stumm':'Einschalten'));
 const button=find(),mark=f.events.length;assert(button&&!button.disabled);f.document.activeElement=button;
 const states=f.root.hass.states;f.tick();assert.equal(button.attrs['aria-disabled'],undefined);assert(status.hidden);
 states[peer]={entity_id:peer,state:'playing',attributes:{group_members:[peer,id]}};f.tick();
 assert.equal(find(),button);assert.equal(f.document.activeElement,button);assert.equal(button.disabled,false);
 assert.equal(button.attrs['aria-disabled'],'true');assert.equal(status.hidden,false);assert.equal(status.textContent,'Bedienung derzeit nicht verfügbar.');
 clickSource(button);await settle();assert.equal(find(),button);
 delete states[peer];f.tick();clickSource(button);await settle();assert.equal(f.events.length,mark);
 assert.equal(find(),button);assert.equal(button.attrs['aria-disabled'],'true');
 f.document.activeElement=null;f.tick();assert(find()&&find()!==button);assert(status.hidden);
 const fresh=find();f.document.activeElement=fresh;states[id].attributes.supported_features=sonos?1:0;f.tick();
 assert.equal(fresh.attrs['aria-disabled'],'true');assert.equal(find(),fresh);assert(!status.hidden);
 clickSource(fresh);await settle();assert.equal(f.events.length,mark);
 f.document.activeElement=null;f.tick();assert(!find());if(sonos)assert(directFind(control,n=>n.textContent==='Pause'&&!n.disabled));
 assert.equal(await j.ask(),'opened');assert.deepEqual(j.dialogs,[id]);j.close();assert.equal(j.focus.at(-1),'opener');
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});
for(const loss of ['volume','source','level','invalid level','selected','options','order','single'])test('direct focused media retires stale Sonos edit: '+loss,async()=>{
 const id='media_player.sonos',source=!['volume','level','invalid level'].includes(loss),mask=1|4|2048;
 const attrs={supported_features:mask,group_members:[id],volume_level:.4,source:'TV',source_list:['TV','Radio']};
 const {f,watch,run}=await directTypedFixture({directMembers:[{id,platform:'sonos',state:'playing',attrs}]}),scope=await finishDirectOwner(run(),watch);
 const control=typedControl(scope,id),status=control.children[1],find=()=>source?directFind(control,n=>n.tag==='select'):directRange(control,'Lautstärke');
 const field=find(),pause=directFind(control,n=>n.textContent==='Pause'),a=f.root.hass.states[id].attributes,mark=f.events.length;
 const before={...a},target=source?'Radio':'60';f.document.activeElement=field;
 if(loss==='volume'||loss==='source')a.supported_features=mask&~(source?2048:4);
 if(loss==='level')a.volume_level=.41;
 if(loss==='invalid level')a.volume_level=null;
 if(loss==='selected')a.source='Radio';
 if(loss==='options')a.source_list=['TV','Radio','Line'];
 if(loss==='order')a.source_list=['Radio','TV'];
 if(loss==='single')a.source_list=['TV'];
 f.tick();assert.equal(find(),field);assert.equal(f.document.activeElement,field);
 assert.equal(field.attrs['aria-disabled'],'true');assert(!field.disabled);assert(!status.hidden);assert.equal(status.textContent,'Bedienung derzeit nicht verfügbar.');
 Object.assign(a,before);f.tick();assert.equal(find(),field);assert.equal(field.attrs['aria-disabled'],'true');
 field.value=target;directChange(field);await settle();assert.deepEqual(f.events.slice(mark),[]);
 f.document.activeElement=pause;f.tick();assert(!pause.disabled);assert.equal(pause.attrs['aria-disabled'],undefined);assert.equal(find(),field);
 directChange(field);await settle();assert.equal(f.events.length,mark);
 f.document.activeElement=null;f.tick();const fresh=find();assert.notEqual(fresh,field);assert(status.hidden);
 directChange(field);await settle();assert.equal(f.events.length,mark);
 f.document.activeElement=fresh;fresh.value=target;f.tick();assert.equal(find(),fresh);assert.equal(fresh.attrs['aria-disabled'],undefined);
 directChange(fresh);await settle();
 assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',['service','media_player',source?'select_source':'volume_set',source?{entity_id:id,source:target}:{entity_id:id,volume_level:.6}]]);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});
test('direct stock typed Kelvin and HS exact current values, trusted existing local service flight',async()=>{
 const {f,watch,run}=await directTypedFixture(),scope=await finishDirectOwner(run(),watch);assert(scope);
 f.root.hass.states[entity].attributes={brightness:128,supported_color_modes:['color_temp'],color_mode:'color_temp',min_color_temp_kelvin:2000,max_color_temp_kelvin:6500,color_temp_kelvin:3000};
 const control=typedControl(scope,entity),kelvin=directRange(control,'Farbtemperatur'),before=f.events.length;
 assert.equal(kelvin.value,'3000');kelvin.value='3400';directChange(kelvin,false);await settle();assert.equal(f.events.length,before);
 directChange(kelvin);await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','light','turn_on',{entity_id:entity,color_temp_kelvin:3400}]]);
 f.root.hass.states[entity]={...f.root.hass.states[entity],attributes:{brightness:128,supported_color_modes:['hs'],color_mode:'hs',hs_color:[120.2,55]}};f.tick();
 const hue=directRange(control,'Farbton'),sat=directRange(control,'Sättigung'),prior=f.events.length;assert.equal(sat.value,'55');hue.value='200.5';directChange(hue);await settle();
 assert.deepEqual(plain(f.events.slice(prior)),['attest','auth/current_user',['service','light','turn_on',{entity_id:entity,hs_color:[200.5,55]}]]);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});
test('direct stock focused typed color observed sample ABA cannot send stale gesture, fresh exact slider only',async()=>{
 const {f,watch,run}=await directTypedFixture(),scope=await finishDirectOwner(run(),watch);assert(scope);
 const state=f.root.hass.states[entity];state.attributes={brightness:128,supported_color_modes:['color_temp'],color_mode:'color_temp',min_color_temp_kelvin:2000,max_color_temp_kelvin:6500,color_temp_kelvin:3000};
 const control=typedControl(scope,entity),slider=directRange(control,'Farbtemperatur'),before=f.events.length;
 f.document.activeElement=slider;state.attributes.color_temp_kelvin=3200;f.tick();state.attributes.color_temp_kelvin=3000;f.tick();
 assert.equal(directRange(control,'Farbtemperatur'),slider);slider.value='3400';directChange(slider);await settle();assert.equal(f.events.length,before);
 f.document.activeElement=null;f.tick();const fresh=directRange(control,'Farbtemperatur');assert.notEqual(fresh,slider);fresh.value='3600';directChange(fresh);await settle();
 assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','light','turn_on',{entity_id:entity,color_temp_kelvin:3600}]]);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});
test('direct stock typed fan speed, Sonos singleton mute, exact Android TV power and vacuum stock service',async()=>{
 const specs=[
  {id:'fan.fixture',platform:'fixture',state:'on',attrs:{supported_features:1,percentage:40,percentage_step:20}},
  {id:'media_player.sonos',platform:'sonos',state:'playing',attrs:{supported_features:9,group_members:['media_player.sonos'],is_volume_muted:false}},
  {id:'media_player.tv',platform:'androidtv',state:'off',attrs:{device_class:'tv',supported_features:128}},
  {id:'vacuum.fixture',platform:'fixture',state:'docked',attrs:{supported_features:8192}},
 ];
 const {f,watch,run}=await directTypedFixture({directMembers:specs}),scope=await finishDirectOwner(run(),watch);assert(scope);
 const fan=typedControl(scope,specs[0].id),speed=directRange(fan,'Lüftergeschwindigkeit');
 const before=f.events.length;speed.value='60';directChange(speed);await settle();
 assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','fan','set_percentage',{entity_id:specs[0].id,percentage:60}]]);
 for(const [id,caption,service,body] of [[specs[1].id,'Stumm','volume_mute',{is_volume_muted:true}],[specs[2].id,'Einschalten','turn_on',{}],[specs[3].id,'Gerätereinigung starten · ohne Raumauswahl','start',{}]]){
  const control=typedControl(scope,id),button=directFind(control,n=>n.tag==='button'&&n.textContent===caption);assert(button,id);
  const mark=f.events.length;clickSource(button);await settle();assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',['service',id.split('.')[0],service,{entity_id:id,...body}]],id);
 }
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});

test('direct stock vacuum start is explicitly whole-device/no room selection; only area capability does not invent an action',async()=>{
 for(const mask of [8192|16384,16384]){
  const id='vacuum.area_fixture',spec={id,platform:'fixture',state:'docked',attrs:{supported_features:mask}};
  const {f,watch,run}=await directTypedFixture({directMembers:[spec]}),scope=await finishDirectOwner(run(),watch);assert(scope);
  const control=typedControl(scope,id),mark=f.events.length,start=directFind(control,node=>node.tag==='button'&&node.textContent==='Gerätereinigung starten · ohne Raumauswahl');
  assert.equal(!!start,!!(mask&8192));assert.equal(control.children[0].children.length,mask&8192?1:0);
  assert.equal(typeof scope.openDirectStockOriginal,'function');
  if(start){assert.match(start.attrs['aria-label'],/ohne Raumauswahl/);clickSource(start);await settle();
   assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',['service','vacuum','start',{entity_id:id}]]);
  }else{f.tick();assert.equal(f.events.length,mark);}
  scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
});


for(const domain of ['switch','fan','vacuum'])test('lane4 finite direct '+domain+' focused ordinary control observes capability loss before restore',async()=>{
 const id=domain+'.fixture_deferred',spec=domain==='switch'?{id,platform:'fixture',state:'off',attrs:{device_class:'switch'}}:
  domain==='fan'?{id,platform:'fixture',state:'on',attrs:{supported_features:1,percentage:40,percentage_step:20}}:
  {id,platform:'fixture',state:'docked',attrs:{supported_features:8192}};
 const j=await directTypedFixture({directMembers:[spec]}),{f,watch,run}=j,scope=await finishDirectOwner(run(),watch);assert(scope);
 const control=typedControl(scope,id),status=control.children[1],find=()=>domain==='fan'?directRange(control,'Lüftergeschwindigkeit'):
  directFind(control,n=>n.tag==='button'&&n.textContent===(domain==='switch'?'Einschalten':'Gerätereinigung starten · ohne Raumauswahl'));
 const old=find(),state=f.root.hass.states[id],before=f.events.length;assert(old);
 const gesture=node=>{if(domain==='fan'){node.value='60';directChange(node);}else clickSource(node);};
 f.document.activeElement=old;f.tick();
 if(domain==='switch')state.attributes.device_class='unknown';else state.attributes.supported_features=0;
 f.tick();const retained=find()===old,neutral=!status.hidden,aria=old.attrs['aria-disabled'];
 if(domain==='switch')state.attributes.device_class='switch';else state.attributes.supported_features=domain==='fan'?1:8192;
 f.tick();gesture(old);await settle();const wire=plain(f.events.slice(before));
 console.log('ORDINARY_DEFERRED '+JSON.stringify({domain,retained,neutral,aria,wire}));
 assert.equal(retained,true);assert.equal(neutral,true);assert.equal(aria,'true');assert.deepEqual(wire,[]);
 assert.equal(f.document.activeElement,old);assert.equal(find(),old);
 f.document.activeElement=null;f.tick();const fresh=find();assert(fresh&&fresh!==old);gesture(old);await settle();assert.equal(f.events.length,before);
 f.document.activeElement=fresh;f.tick();assert.equal(find(),fresh);assert.equal(fresh.attrs['aria-disabled'],undefined);assert(status.hidden);
 gesture(fresh);await settle();
 const service=domain==='switch'?['service','switch','turn_on',{entity_id:id}]:
  domain==='fan'?['service','fan','set_percentage',{entity_id:id,percentage:60}]:['service','vacuum','start',{entity_id:id}];
 assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',service]);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});

test('lane4 finite direct switch unfocused ordinary control observes capability loss during unrelated actor flight',async()=>{
 const id='switch.fixture_deferred_pending',spec={id,platform:'fixture',state:'off',attrs:{device_class:'switch'}};
 let hold=false,release;const gate=new Promise(ok=>release=ok);
 const {f,watch,run}=await directTypedFixture({directMembers:[spec],onAttest:()=>hold?gate:undefined}),scope=await finishDirectOwner(run(),watch);assert(scope);
 const control=typedControl(scope,id),status=control.children[1],find=()=>directFind(control,n=>n.tag==='button'&&n.textContent==='Einschalten');
 const old=find(),state=f.root.hass.states[id],light=typedControl(scope,entity),lightButton=directFind(light,n=>n.tag==='button'&&n.textContent==='Ausschalten');
 const before=f.events.length;assert(old&&lightButton);f.document.activeElement=null;hold=true;clickSource(lightButton);await settle();assert.deepEqual(f.events.slice(before),['attest']);
 state.attributes.device_class='unknown';f.tick();const retained=find()===old,neutral=!status.hidden,disabled=old.disabled;
 state.attributes.device_class='switch';f.tick();hold=false;release();await settle();
 const mark=f.events.length;assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','light','turn_off',{entity_id:entity}]]);
 clickSource(old);await settle();const wire=plain(f.events.slice(mark));
 console.log('ORDINARY_DEFERRED_PENDING '+JSON.stringify({retained,neutral,disabled,wire}));
 assert.equal(retained,true);assert.equal(neutral,true);assert.equal(disabled,true);assert.deepEqual(wire,[]);
 f.tick();const fresh=find();assert(fresh&&fresh!==old);clickSource(old);await settle();assert.equal(f.events.length,mark);
 clickSource(fresh);await settle();assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',['service','switch','turn_on',{entity_id:id}]]);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});

test('direct stock unproven Cast/other, grouped Sonos and Android peer group are Original-only; no generic command',async()=>{
 const specs=[
  {id:'media_player.cast_group',platform:'cast',state:'playing',attrs:{supported_features:2053,volume_level:.4}},
  {id:'media_player.sonos',platform:'sonos',state:'playing',attrs:{supported_features:9,group_members:['media_player.sonos','media_player.peer'],is_volume_muted:false}},
  {id:'media_player.tv',platform:'androidtv',state:'playing',attrs:{device_class:'tv',supported_features:4357,volume_level:.4}},
  {id:'media_player.peer',platform:'cast',state:'playing',attrs:{supported_features:4,group_members:['media_player.peer','media_player.tv']}},
 ];
 const {f,watch,run}=await directTypedFixture({directMembers:specs}),scope=await finishDirectOwner(run(),watch);assert(scope);const before=f.events.length;
 for(const {id} of specs.slice(0,3)){
  const control=typedControl(scope,id);assert.equal(control.children[0].children.length,0,id);assert.match(control.children[1].textContent,/nicht verfügbar/);
 }
 f.tick();assert.equal(f.events.length,before);scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});

test('QA direct current contradictory State-only media peer veto, including observed held ABA',async()=>{
 const id='media_player.tv',peer='media_player.unregistered',spec={id,platform:'androidtv',state:'off',attrs:{device_class:'tv',supported_features:128}};
 const results=[];
 for(const mode of ['initial','held']){
  let hold=false,release;const gate=new Promise(ok=>release=ok);
  const {f,watch,run}=await directTypedFixture({directMembers:[spec],onAttest:()=>hold?gate:undefined}),scope=await finishDirectOwner(run(),watch);assert(scope);
  const contradiction={entity_id:peer,state:'playing',attributes:{group_members:[peer,id]}};
  assert(!Object.hasOwn(f.root.hass.entities,peer));
  if(mode==='initial')f.root.hass.states[peer]=contradiction;
  const control=typedControl(scope,id),button=directFind(control,n=>n.tag==='button'&&n.textContent==='Einschalten'),before=f.events.length;
  if(button){
   hold=mode==='held';clickSource(button);await settle();
   if(hold){assert.deepEqual(f.events.slice(before),['attest']);f.root.hass.states[peer]=contradiction;f.tick();delete f.root.hass.states[peer];hold=false;release();await settle();}
  }
  results.push({mode,button:!!button,events:plain(f.events.slice(before))});
  scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
 assert.deepEqual(results,[{mode:'initial',button:false,events:[]},{mode:'held',button:true,events:['attest']}],JSON.stringify(results));
});

test('direct stock State-only exact peer contradiction retires Sonos shortcut but unrelated peer preserves deliberate singleton',async()=>{
 const id='media_player.sonos',peer='media_player.state_only',spec={id,platform:'sonos',state:'playing',attrs:{supported_features:9,group_members:[id],is_volume_muted:false}};
 const {f,watch,run}=await directTypedFixture({directMembers:[spec]}),scope=await finishDirectOwner(run(),watch);assert(scope);
 const state={entity_id:peer,state:'playing',attributes:{group_members:[peer,id]}};
 assert(!Object.hasOwn(f.root.hass.entities,peer));f.root.hass.states[peer]=state;
 const control=typedControl(scope,id),muted=()=>directFind(control,node=>node.tag==='button'&&node.textContent==='Stumm'),before=f.events.length;
 assert.equal(muted(),undefined);assert.equal(f.events.length,before);
 f.root.hass.states[peer]={...state,attributes:{group_members:[peer]}};f.tick();
 const valid=muted();assert(valid);clickSource(valid);await settle();
 assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','media_player','volume_mute',{entity_id:id,is_volume_muted:true}]]);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});

test('direct stock HS one deliberate slider preserves exact reported three-decimal untouched component',async()=>{
 const {f,watch,run}=await directTypedFixture(),scope=await finishDirectOwner(run(),watch);assert(scope);
 const prior=f.root.hass.states[entity],state=(hs)=>({...prior,attributes:{brightness:128,supported_color_modes:['hs'],color_mode:'hs',hs_color:hs}});
 f.root.hass.states[entity]=state([120.234,55.678]);
 const control=typedControl(scope,entity),before=f.events.length,hue=directRange(control,'Farbton'),saturation=directRange(control,'Sättigung');
 // DOM input sanitization / rounding can differ from the stock sample;
 // these inert inputs explicitly reproduce that discrepancy, not a browser.
 hue.value='200.321';saturation.value='55.7';directChange(hue);await settle();
 assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','light','turn_on',{entity_id:entity,hs_color:[200.321,55.678]}]]);
 assert.equal(hue.step,'0.001');assert.equal(saturation.step,'0.001');
 f.root.hass.states[entity]=state([200.321,55.678]);f.tick();
 const nextHue=directRange(control,'Farbton'),nextSat=directRange(control,'Sättigung'),mark=f.events.length;
 nextHue.value='200.3';nextSat.value='72.456';directChange(nextSat,false);await settle();assert.equal(f.events.length,mark);
 directChange(nextSat);await settle();
 assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',['service','light','turn_on',{entity_id:entity,hs_color:[200.321,72.456]}]]);
 f.root.hass.states[entity]=state([200.321,72.456]);f.tick();const invalid=directRange(control,'Farbton'),end=f.events.length;
 invalid.value='361';directChange(invalid);await settle();assert.equal(f.events.length,end);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});

test('direct stock explicit role refusal retires whole retained owner and all old authority',async()=>{
 let demoted=false;const j=await directOriginalSourceFixture({actorReply:user=>demoted?{...user,is_admin:false}:user}),{f,scope,watch}=j;
 const publication=scope.readDirectStockPublication();assert(publication.current());const before=f.events.length;
 let result;
 try{
  demoted=true;assert.equal(await j.ask(),'unavailable');await settle();
  result={cachedAdmin:f.root.hass.user.is_admin,globalConnected:scope.connection.connected,publicationCurrent:publication.current(),watchRemovals:watch.removals.length,dialogs:j.dialogs.length,actorProof:plain(f.events.slice(before))};
 }finally{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
 console.log('EXPLICIT_REFUSAL '+JSON.stringify(result));
 assert.deepEqual(result,{cachedAdmin:true,globalConnected:false,publicationCurrent:false,watchRemovals:4,dialogs:0,actorProof:['attest','auth/current_user']});
});

test('direct stock same-actor role refusal through deliberate control retires all old authority without repeated service',async()=>{
 let demoted=false;const {f,watch,run}=await directOwnerFixture({actorReply:user=>demoted?{...user,is_admin:false}:user}),scope=await finishDirectOwner(run(),watch);assert(scope);
 const publication=scope.readDirectStockPublication(),control=scope.mountDirectStockControl({anchor,entity,name:directActionMember(scope,entity).name,isCurrent:()=>true}),button=control.children[0].children[0];
 let disconnected=0;scope.connection.addEventListener('disconnected',()=>disconnected++);const before=f.events.length;
 try{
  demoted=true;clickSource(button);await settle();assert.equal(f.root.hass.user.is_admin,true);
  assert.equal(scope.connection.connected,false);assert.equal(publication.current(),false);assert.equal(watch.removals.length,4);assert.equal(disconnected,1);
  assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);
  demoted=false;f.tick();assert.equal(scope.readDirectStockPublication(),null);clickSource(button);await settle();assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);
 }finally{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
});
test('direct stock ordinary/malformed/foreign attestation refusal stays local; same fresh deliberate control may retry',async()=>{
 let replyMode=null;const options={actorReply:user=>{
  if(replyMode==='malformed')return {id:user.id,is_admin:'false'};
  if(replyMode==='inherited')return Object.create({id:user.id,is_admin:false});
  if(replyMode==='foreign')return {id:'c'.repeat(32),is_admin:false};
  if(replyMode==='getter')return {id:user.id,get is_admin(){return false;}};
  if(replyMode==='transport')throw Error('unavailable');
  return user;
 }};
 const {f,watch,run}=await directOwnerFixture(options),scope=await finishDirectOwner(run(),watch);assert(scope);
 const publication=scope.readDirectStockPublication(),control=scope.mountDirectStockControl({anchor,entity,name:directActionMember(scope,entity).name,isCurrent:()=>true});
 try{
  for(const mode of ['http','malformed','inherited','foreign','getter','transport']){
   replyMode=mode;options.attest=mode!=='http';const before=f.events.length;
   clickSource(control.children[0].children[0]);await settle();
   assert.deepEqual(f.events.slice(before),mode==='http'?['attest']:['attest','auth/current_user'],mode);
   assert.equal(scope.connection.connected,true,mode);assert.equal(publication.current(),true,mode);assert.equal(watch.removals.length,0,mode);
  }
  replyMode=null;options.attest=true;const before=f.events.length;
  clickSource(control.children[0].children[0]);await settle();assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','light','turn_off',{entity_id:entity}]]);
 }finally{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
});
test('direct stock role refusal delivered after observed local custody loss does not retire unrelated current owner',async()=>{
 let held=false,release,entered;const gate=new Promise(ok=>release=ok),atActor=new Promise(ok=>entered=ok);
 const {f,watch,run}=await directOwnerFixture({actorReply:async user=>{if(held){entered();await gate;return {...user,is_admin:false};}return user;}}),scope=await finishDirectOwner(run(),watch);assert(scope);
 const publication=scope.readDirectStockPublication();let live=true;const control=scope.mountDirectStockControl({anchor,entity,name:directActionMember(scope,entity).name,isCurrent:()=>live}),before=f.events.length;
 try{
  held=true;clickSource(control.children[0].children[0]);await atActor;live=false;f.tick();live=true;release();await settle();
  assert(scope.connection.connected&&publication.current());assert.equal(watch.removals.length,0);assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);
  held=false;const next=scope.mountDirectStockControl({anchor,entity,name:directActionMember(scope,entity).name,isCurrent:()=>true}),prior=f.events.length;clickSource(next.children[0].children[0]);await settle();
  assert.deepEqual(plain(f.events.slice(prior)),['attest','auth/current_user',['service','light','turn_off',{entity_id:entity}]]);
 }finally{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
});
test('direct stock expired actor read cannot retire a still-current owner, no delayed service',async()=>{
 let held=false,release,entered;const gate=new Promise(ok=>release=ok),atActor=new Promise(ok=>entered=ok);
 const {f,watch,run}=await directOwnerFixture({actorReply:async user=>{if(held){entered();await gate;return {...user,is_admin:false};}return user;}}),scope=await finishDirectOwner(run(),watch);assert(scope);
 const publication=scope.readDirectStockPublication(),control=scope.mountDirectStockControl({anchor,entity,name:directActionMember(scope,entity).name,isCurrent:()=>true}),before=f.events.length;
 let timer=null;
 f.sandbox.setTimeout=(fn,ms)=>{assert.equal(ms,7000);timer=fn;return 1;};f.sandbox.clearTimeout=()=>{};
 try{
  held=true;clickSource(control.children[0].children[0]);await atActor;assert.equal(typeof timer,'function');timer();release();await settle();
  assert(scope.connection.connected&&publication.current());assert.equal(watch.removals.length,0);assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);
 }finally{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
});

const metadataRule='automation.fixture_metadata',metadataScene='scene.fixture_metadata',metadataKey='fixture_metadata_id',metadataRunId='a'.repeat(32),metadataDiagnostic='b'.repeat(32);
const metaStart='2025-01-01T12:00:00.123456+00:00',metaFinish='2025-01-01T12:00:01.123456+00:00';
const metaConfig=()=>({id:metadataKey,alias:'Fixture rule',triggers:[{trigger:'state',entity_id:anchor,to:'on'}],actions:[{action:'light.turn_on',target:{entity_id:entity}}]});
const metaList=()=>[{domain:'automation',item_id:metadataKey,run_id:metadataRunId,state:'stopped',timestamp:{start:metaStart,finish:metaFinish}},
 {domain:'automation',item_id:metadataKey,run_id:metadataDiagnostic,state:'stopped',timestamp:{start:metaStart,finish:metaFinish},not_triggered:true}];
const metaTrace=()=>({domain:'automation',item_id:metadataKey,run_id:metadataRunId,state:'stopped',timestamp:{start:metaStart,finish:metaFinish},config:metaConfig(),trace:{},blueprint_inputs:null,script_execution:'finished'});
const metaRuleSpec=(extra={})=>({id:metadataRule,platform:'automation',metadataId:metadataKey,state:'on',attrs:{id:metadataKey,current:0,mode:'single'},...extra});
const metaSceneSpec=()=>({id:metadataScene,platform:'homeassistant',metadataId:'fixture_scene_id',state:'unknown',attrs:{id:'fixture_scene_id'}});
const summaryRequest=(entityId=metadataRule,kind='automation',zone=anchor)=>Object.freeze({anchor:zone,entity:entityId,kind});
const traceRequest=(facts,runId=metadataRunId,overrides={})=>Object.freeze({anchor:facts.anchor,entity:facts.entity,kind:'automation',runId,publicationCurrent:facts.publicationCurrent,factsCurrent:facts.current,...overrides});
function metadataClick(f,trusted=true){
 const doc=f.document,parent=f.sandbox.E('section'),button=f.sandbox.E('button','Konfiguration prüfen');
 parent.ownerDocument=doc;parent.parentNode=doc;button.ownerDocument=doc;button.parentNode=parent;button.tagName='BUTTON';
 parent.getAttribute=button.getAttribute=()=>null;button.disabled=true;
 let pending=true,receipt=true;
 const event={isTrusted:trusted,currentTarget:button,eventPhase:2,composedPath:()=>[button,parent,doc]};
 return {button,parent,event,custody:Object.freeze({opener:button,event,isCurrent:()=>pending,receiptCurrent:()=>receipt}),
  pendingDone(){pending=false;},loseReceipt(){receipt=false;},restoreReceipt(){receipt=true;},
  detach(){button.isConnected=false;button.parentNode=null;},restore(){button.isConnected=true;button.parentNode=parent;}};
}
const metadataCall=request=>{if(request.type==='automation/config')return {config:metaConfig()};if(request.type==='trace/list')return metaList();if(request.type==='trace/get')return metaTrace();assert.fail('fixed selected reads only');};
async function metadataFixture(flags={}){
 const x=await directOwnerFixture({directMembers:[metaRuleSpec(),metaSceneSpec()],metadataReply:metadataCall,...flags});
 const scope=await finishDirectOwner(x.run(),x.watch);assert(scope);return {...x,scope};
}
test('direct selected stock metadata exact trusted admin summary, retained scope, one selected trace, no arbitrary run or extra State query',async()=>{
 const rawConfig=metaConfig(),rawList=metaList(),rawTrace=metaTrace();
 const {f,watch,scope}=await metadataFixture({metadataReply:request=>request.type==='automation/config'?{config:rawConfig}:request.type==='trace/list'?rawList:rawTrace});
 const before=f.events.length,cust=metadataClick(f),publication=scope.readDirectStockPublication();
 assert(!Object.hasOwn(publication.zones[0].members.find(row=>row.id===metadataRule),'unique_id'));
 assert(!Object.hasOwn(f.root.hass.entities[metadataRule],'unique_id'));
 const facts=await scope.readDirectStockSelectedFacts(summaryRequest(),cust.custody);assert(facts);
 assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',{type:'automation/config',entity_id:metadataRule},{type:'trace/list',domain:'automation',item_id:metadataKey}]);
 assert.equal(facts.publicationCurrent,publication.current);assert.equal(facts.registry.unique_id,metadataKey);assert.equal(facts.state.attributes.id,metadataKey);assert(facts.current());
 assert(Object.isFrozen(facts.automationConfig.config)&&Object.isFrozen(facts.traceList)&&Object.isFrozen(facts.traceList[0]));
 rawConfig.id='mutated';rawList[0].item_id='foreign';assert.equal(facts.automationConfig.config.id,metadataKey);assert.equal(facts.traceList[0].item_id,metadataKey);
 cust.pendingDone();assert(facts.current());
 const mark=f.events.length,traceCust=metadataClick(f);
 for(const invalid of [traceRequest(facts,'f'.repeat(32)),traceRequest(facts,metadataDiagnostic),traceRequest(facts,metadataRunId,{factsCurrent:()=>true}),traceRequest(facts,metadataRunId,{publicationCurrent:()=>true}),{...traceRequest(facts)}]){
  assert.equal(await scope.readDirectStockSelectedTrace(invalid,traceCust.custody),null);
 }
 assert.equal(f.events.length,mark);
 const read=await scope.readDirectStockSelectedTrace(traceRequest(facts),traceCust.custody);assert(read);
 assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',{type:'trace/get',domain:'automation',item_id:metadataKey,run_id:metadataRunId}]);
 assert.equal(read.factsCurrent,facts.current);assert.equal(read.publicationCurrent,publication.current);assert.equal(read.ruleState.attributes.id,metadataKey);
 assert.equal(read.trace.run_id,metadataRunId);assert(Number.isFinite(read.receivedWall)&&Number.isFinite(read.receivedMono));assert(read.current());
 traceCust.pendingDone();assert(read.current());cust.loseReceipt();f.tick();cust.restoreReceipt();assert.equal(facts.current(),false);assert.equal(read.current(),false);
 const end=f.events.length;assert.equal(await scope.readDirectStockSelectedTrace(traceRequest(facts),metadataClick(f).custody),null);assert.equal(f.events.length,end);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});
test('direct selected stock metadata deny wrong trusted origin, foreign rule, duplicate saved ID and partial membership before any request',async()=>{
 for(const mode of ['untrusted','wrong-origin','foreign','duplicate','partial','missing-id']){
  const flags=mode==='duplicate'?{directMembers:[metaRuleSpec(),metaRuleSpec({id:'automation.duplicate_metadata'})]}:mode==='missing-id'?{directMembers:[metaRuleSpec({metadataId:'invalid/id'})]}:mode==='partial'?{directSecondZone:true}:{};
  const x=await directOwnerFixture({directMembers:[metaRuleSpec()],metadataReply:metadataCall,...flags});
  if(mode==='partial')delete x.f.root.hass.states['binary_sensor.fixture_b'];
  const scope=await finishDirectOwner(x.run(),x.watch);assert(scope,mode);const before=x.f.events.length,cust=metadataClick(x.f,mode!=='untrusted');
  if(mode==='wrong-origin')cust.event.currentTarget=cust.parent;
  assert.equal(await scope.readDirectStockSelectedFacts(summaryRequest(mode==='foreign'?'automation.foreign':metadataRule),cust.custody),null,mode);
  assert.equal(x.f.events.length,before,mode);scope.retireDirectStock();await finishDirectOff(x.watch,4);x.f.assertPassive();
 }
});
test('direct selected stock metadata mismatched loaded configuration denies trace list; malformed list leaves only at-read configuration',async()=>{
 for(const mode of ['foreign-config','invalid-list','diagnostic-list','over-limit']){
  const {f,watch,scope}=await metadataFixture({metadataReply:request=>{
   if(request.type==='automation/config')return {config:{...metaConfig(),id:mode==='foreign-config'?'foreign':metadataKey}};
   if(request.type==='trace/list'){
    if(mode==='invalid-list')return [{...metaList()[0],item_id:'foreign'}];
    if(mode==='over-limit')return Array.from({length:17},(_,i)=>({...metaList()[0],run_id:String(i).padStart(32,'0')}));
    return [{...metaList()[1]}];
   }
   assert.fail('no trace/get');
  }}),before=f.events.length;
  const facts=await scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody);
  if(mode==='foreign-config'){assert.equal(facts,null);assert.equal(f.events.slice(before).length,3);}
  else{assert(facts);assert.equal(f.events.slice(before).length,4);assert.equal(facts.automationConfig.config.id,metadataKey);
   if(mode==='diagnostic-list'){assert.equal(facts.traceList.length,1);assert.equal(await scope.readDirectStockSelectedTrace(traceRequest(facts,metadataDiagnostic),metadataClick(f).custody),null);}
   else assert.equal(facts.traceList,undefined);}
  scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
});
test('direct selected stock metadata observed physical loss/ABA and same socket held read fence deny remaining requests',async()=>{
 let release;const gate=new Promise(ok=>release=ok);
 const {f,watch,scope}=await metadataFixture({metadataReply:async request=>{if(request.type==='automation/config')await gate;return metadataCall(request);}});
 const before=f.events.length,cust=metadataClick(f),work=scope.readDirectStockSelectedFacts(summaryRequest(),cust.custody);
 await waitForCount(f.events,before+3);
 assert.equal(await scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody),null);
 cust.detach();f.tick();cust.restore();release();assert.equal(await work,null);
 assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',{type:'automation/config',entity_id:metadataRule}]);
 const fresh=await scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody);assert(fresh);
 scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});
test('direct selected stock trace held physical loss or wrong response identity never paints receipt; existing facts stay scoped',async()=>{
 for(const mode of ['held','foreign']){
  let release;const gate=new Promise(ok=>release=ok);
  const {f,watch,scope}=await metadataFixture({metadataReply:async request=>{
   if(request.type==='trace/get'){if(mode==='held')await gate;return {...metaTrace(),item_id:mode==='foreign'?'foreign':metadataKey};}
   return metadataCall(request);
  }}),facts=await scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody);assert(facts);
  const before=f.events.length,cust=metadataClick(f),work=scope.readDirectStockSelectedTrace(traceRequest(facts),cust.custody);
  if(mode==='held'){await waitForCount(f.events,before+3);cust.detach();f.tick();cust.restore();release();}
  assert.equal(await work,null,mode);assert(facts.current());assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',{type:'trace/get',domain:'automation',item_id:metadataKey,run_id:metadataRunId}]);
  scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
});
test('direct selected stock scene persisted admin GET exact same actor only, no trace or mutation',async()=>{
 const {f,watch,scope}=await metadataFixture({sceneMetadataReply:(method,path)=>{
  assert.equal(method,'GET');assert.equal(path,'config/scene/config/fixture_scene_id');return {id:'fixture_scene_id',name:'Fixture scene',entities:{[entity]:{state:'on'}}};
 }}),before=f.events.length,cust=metadataClick(f);
 const facts=await scope.readDirectStockSelectedFacts(summaryRequest(metadataScene,'scene'),cust.custody);assert(facts);
 assert.equal(facts.sceneConfig.id,'fixture_scene_id');assert.equal(facts.automationConfig,undefined);assert.equal(facts.traceList,undefined);
 assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['api','GET','config/scene/config/fixture_scene_id']]);
 cust.pendingDone();assert(facts.current());assert.equal(await scope.readDirectStockSelectedTrace(traceRequest(facts),metadataClick(f).custody),null);
 assert.equal(f.events.length,before+3);scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
});
test('direct selected metadata monotonic deadline cannot issue later trace list or free held physical read early',async()=>{
 for(const mode of ['clock','timer']){
  let release;const gate=new Promise(ok=>release=ok);
  const {f,watch,scope}=await metadataFixture({metadataReply:async request=>{if(request.type==='automation/config')await gate;return metadataCall(request);}});
  let mono=100,serial=0;const timers=new Map();
  f.sandbox.performance={now:()=>mono};f.sandbox.setTimeout=(fn,delay)=>{assert.equal(delay,12000);timers.set(++serial,fn);return serial;};f.sandbox.clearTimeout=id=>timers.delete(id);
  const before=f.events.length,work=scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody);
  await waitForCount(f.events,before+3);mono+=12001;
  if(mode==='timer'){for(const fn of timers.values())fn();assert.equal(await work,null);assert.equal(await scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody),null);}
  release();assert.equal(await work,null);await turn();
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',{type:'automation/config',entity_id:metadataRule}],mode);
  scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
});

test('direct selected stock metadata observed actor or socket loss during fresh attestation cannot reach stock configuration after ABA',async()=>{
 for(const mode of ['role','socket']){
  let ownHold=false,release;const gate=new Promise(ok=>release=ok);
  const {f,watch,scope}=await metadataFixture({onAttest:()=>ownHold?gate:undefined}),before=f.events.length,user=f.root.hass.user,socket=f.connection.socket;
  ownHold=true;const work=scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody);
  await waitForCount(f.events,before+1);
  if(mode==='role')f.root.hass.user={...user,is_admin:false};else f.connection.socket={readyState:1};
  f.tick();f.root.hass.user=user;f.connection.socket=socket;release();assert.equal(await work,null,mode);
  assert.deepEqual(f.events.slice(before),['attest'],mode);assert.equal(scope.connection.connected,false);await finishDirectOff(watch,4);f.assertPassive();
 }
});

test('independent selected metadata pending facts/trace retires observed parent URL ABA even without registry or actor change',async()=>{
 const outcomes=[];
 for(const mode of ['facts','trace']){
  let release;const gate=new Promise(ok=>release=ok);
  const {f,watch,scope}=await metadataFixture({metadataReply:async req=>{
    if(req.type===(mode==='facts'?'automation/config':'trace/get'))await gate;
    return metadataCall(req);
  }});
  let result,wire;
  f.parent.location=new URL(origin+'/'+slug);
  try{
   const facts=mode==='trace'?await scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody):null;
   if(mode==='trace')assert(facts);
   const before=f.events.length,cust=metadataClick(f);
   const pending=mode==='facts'?scope.readDirectStockSelectedFacts(summaryRequest(),cust.custody):scope.readDirectStockSelectedTrace(traceRequest(facts),cust.custody);
   await waitForCount(f.events,before+3);
   const url=f.parent.location;const changed=new URL(url.href);changed.searchParams.set('more-info-entity-id','light.foreign');
   f.parent.location=changed;f.tick();f.parent.location=url;release();result=await pending;wire=plain(f.events.slice(before));
   console.log('METADATA_PARENT_ABA '+JSON.stringify({mode,accepted:!!result,wireLength:wire.length}));
  }finally{release();scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
  outcomes.push({mode,accepted:!!result,wireLength:wire.length});
 }
 assert.deepEqual(outcomes,[{mode:'facts',accepted:false,wireLength:3},{mode:'trace',accepted:false,wireLength:3}]);
});

test('direct selected metadata pending scene exact callApi observed replacement ABA retires, physical lane stays held',async()=>{
 let release;const gate=new Promise(ok=>release=ok);
 const {f,watch,scope}=await metadataFixture({sceneMetadataReply:async(method,path)=>{
  assert.equal(method,'GET');assert.equal(path,'config/scene/config/fixture_scene_id');await gate;
  return {id:'fixture_scene_id',name:'Fixture scene',entities:{[entity]:{state:'on'}}};
 }});
 const before=f.events.length,cust=metadataClick(f),work=scope.readDirectStockSelectedFacts(summaryRequest(metadataScene,'scene'),cust.custody);
 try{
  await waitForCount(f.events,before+3);
  const api=f.root.hass.callApi;f.root.hass.callApi=()=>assert.fail('never invoke replacement transport');f.tick();f.root.hass.callApi=api;
  assert.equal(await scope.readDirectStockSelectedFacts(summaryRequest(metadataScene,'scene'),metadataClick(f).custody),null);
  release();assert.equal(await work,null);assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['api','GET','config/scene/config/fixture_scene_id']]);
  assert(scope.connection.connected);const fresh=await scope.readDirectStockSelectedFacts(summaryRequest(metadataScene,'scene'),metadataClick(f).custody);assert(fresh);
 }finally{release();scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
});
test('direct selected metadata accepted separate receipt custody survives deliberate detail-to-graph handoff without another read',async()=>{
 const {f,watch,scope}=await metadataFixture(),cust=metadataClick(f);
 try{
  const facts=await scope.readDirectStockSelectedFacts(summaryRequest(),cust.custody);assert(facts);
  cust.pendingDone();const before=f.events.length;
  const old=f.parent.location,changed=new URL(old.href);changed.searchParams.set('more-info-entity-id','light.foreign');
  f.parent.location=changed;f.tick();assert(facts.current());assert.equal(f.events.length,before);
  f.parent.location=old;const traceCust=metadataClick(f),trace=await scope.readDirectStockSelectedTrace(traceRequest(facts),traceCust.custody);assert(trace);
  traceCust.pendingDone();const after=f.events.length;f.parent.location=changed;f.tick();assert(trace.current());assert.equal(f.events.length,after);
  cust.loseReceipt();f.tick();cust.restoreReceipt();assert(!facts.current()&&!trace.current());
 }finally{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
});
test('direct selected metadata explicit current same-actor refusal retires the whole old direct owner for facts or trace',async()=>{
 for(const mode of ['facts','trace']){
  let demoted=false;const {f,watch,scope}=await metadataFixture({actorReply:user=>demoted?{...user,is_admin:false}:user}),publication=scope.readDirectStockPublication();
  try{
   const facts=mode==='trace'?await scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody):null;
   if(mode==='trace')assert(facts&&facts.current());const before=f.events.length;
   demoted=true;
   const result=mode==='facts'?await scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody):await scope.readDirectStockSelectedTrace(traceRequest(facts),metadataClick(f).custody);
   assert.equal(result,null);assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);assert.equal(f.root.hass.user.is_admin,true);
   assert.equal(scope.connection.connected,false);assert.equal(publication.current(),false);assert.equal(watch.removals.length,4);if(facts)assert(!facts.current());
   demoted=false;f.tick();assert.equal(scope.readDirectStockPublication(),null);assert.equal(await scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody),null);assert.equal(f.events.length,before+2);
  }finally{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
 }
});

for(const width of [320,393,1280])for(const change of ['same','actor','socket','frame','otherAnchor']){
 test('direct Brain B through Settings and history Back '+width+' '+change,async()=>{
  const j=await normalSettingsJourney({...directBrainFlags,mobile:width<=800}),{f,scope}=j;
  const owner=f.sandbox.borrowedHost(),old=scope.readDirectStockPublication();assert(owner&&old.current());
  await j.menu('native-brain');await turn();
  const first=j.brainMounts[0];first.opts.onDrill(BAnchor);
  assert.equal(j.directSelection(),BAnchor);assert(first.opts.selectionScopeCurrent(BAnchor));
  const n=f.events.length;
  await j.menu('config');await j.clear();
  assert.equal(f.sandbox.view,'config');assert.equal(first.disposed,1);assert(!old.current());
  const prior=j.historyRows.at(-2),events=j.routeEvents.length;
  assert.equal(prior.hash,'#ps-native-brain');assert.deepEqual(plain(prior.state),{psNativeSensor:{anchor:BAnchor}});
  assert.equal(f.events.length,n);
  if(change==='actor')f.root.hass.user={id:'c'.repeat(32),is_admin:true};
  if(change==='socket')f.connection.socket={readyState:1};
  if(change==='frame'){
   const other={...f.frame};f.sandbox.window.frameElement=other;f.panel.shadowRoot.querySelector=()=>other;
  }
  if(change==='otherAnchor')prior.state={psNativeSensor:{anchor}};
  const now=f.sandbox.borrowedHost();assert(now);
  assert.equal(Object.keys(owner).every(k=>now[k]===owner[k]),['same','otherAnchor'].includes(change));
  const back=j.pop(-1);await turn();
  const active=()=>f.sandbox.sidebar.querySelectorAll('a').filter(a=>a.attrs['aria-current']==='page').map(a=>a.href);
  assert.deepEqual(active(),['#ps-native-brain']);
  if(change!=='same'){
   assert.equal(f.events.length,n);assert.equal(j.watch.pending.length,4);await back;
   assert(j.denied()&&j.neutral());assert.equal(j.directSelection(),null);assert.equal(j.brainMounts.length,1);
  }else{
   assert(!j.denied(),'same confirmed Brain B was refused on Back');
   await waitForCount(j.watch.pending,8);
   assert.deepEqual(f.events.slice(n),['attest','auth/current_user']);
   j.watch.pending.slice(4).forEach(row=>row.resolve());await back;await turn();
   const fresh=f.sandbox.nativeFacade;assert(fresh&&fresh!==scope&&fresh.connection.connected&&!j.neutral());
   assert.equal(j.brainMounts.length,2);const restored=j.brainMounts[1];
   assert.equal(restored.drills.at(-1)[0],BAnchor);assert(restored.opts.selectionScopeCurrent(BAnchor));
   first.opts.onDrill(anchor);assert.equal(j.directSelection(),BAnchor);assert(!old.current());
   assert.deepEqual(active(),['#ps-native-brain']);assert.equal(j.watch.pending.length,8);
   directJourneyExpected(f.events.slice(n));await j.stop(fresh,4);
  }
  assert.equal(j.routeEvents.length,events);assert.equal(f.sandbox.location.hash,'#ps-native-brain');
  f.assertPassive();
 });
}

test('direct selected Brain Settings witness is Back-only, not utility admission or ordinary Brain/Zone route',async()=>{
 for(const next of ['native-brain','native-zones']){
  const j=await normalSettingsJourney(directBrainFlags),{f,scope}=j;
  await j.menu('native-brain');await turn();j.brainMounts[0].opts.onDrill(BAnchor);assert.equal(j.directSelection(),BAnchor);
  const old=scope.readDirectStockPublication();await j.menu('config');await j.clear();
  assert.equal(vm.runInNewContext('directSettingsReturnOwner("config")',f.sandbox),null,'navigation hint cannot become utility actor');
  const before=f.events.length;await j.menu(next);await turn();
  assert(j.denied()&&j.neutral());assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);assert(!old.current());assert.equal(j.brainMounts.length,1);f.assertPassive();
 }
});
test('direct Zone Settings origin cannot acquire Brain from History anchor alone',async()=>{
 const j=await normalSettingsJourney(directBrainFlags),{f,scope}=j;await j.selectZone(BAnchor);assert.equal(j.directSelection(),BAnchor);
 await j.menu('config');await j.clear();const before=f.events.length;
 const previous=j.historyRows.at(-2);previous.hash='#ps-native-brain';previous.state={psNativeSensor:{anchor:BAnchor}};
 await j.pop(-1);await turn();assert(j.denied()&&j.neutral());assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);assert.equal(j.brainMounts.length,0);assert(!scope.connection.connected);f.assertPassive();
});
test('direct Brain Settings return never accepts uncommitted History or overview as confirmed selected B',async()=>{
 for(const mode of ['uncommitted','overview']){
  const j=await normalSettingsJourney(directBrainFlags),{f,scope}=j;await j.menu('native-brain');await turn();
  if(mode==='uncommitted')j.brainMounts[0].opts.onDrill(BAnchor);
  const previous=j.historyRows.at(-1);previous.state={psNativeSensor:{anchor:mode==='uncommitted'?anchor:BAnchor}};f.sandbox.history.state=previous.state;
  await j.menu('config');await j.clear();const before=f.events.length;
  await j.pop(-1);await turn();assert(j.denied()&&j.neutral());assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);assert.equal(j.brainMounts.length,1);assert(!scope.connection.connected);f.assertPassive();
 }
});

test('direct selected Brain Settings hint cannot use matching stored anchor until actual Brain History hash is restored',async()=>{
 const j=await normalSettingsJourney(directBrainFlags),{f,scope}=j;await j.menu('native-brain');await turn();
 j.brainMounts[0].opts.onDrill(BAnchor);await j.menu('config');await j.clear();
 assert.equal(f.sandbox.location.hash,'#ps-config');f.sandbox.history.state={psNativeSensor:{anchor:BAnchor}};
 const before=f.events.length;assert(j.nav('native-brain',{restoreNative:true}));assert.equal(await j.finish(false),null);
 assert(j.denied()&&j.neutral());assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);assert(!scope.connection.connected);f.assertPassive();
});

test('direct stock maintenance marker exact own before src, current saved owner and ordinary close',async()=>{
 await directSettingsUtilityJourney('maintenance','marker-same');
});
test('direct stock maintenance marker unauthorized neutral, observed child replacement/movement/hidden loss sticky and exact utility closes',async()=>{
 for(const mode of ['marker-deny','marker-child','marker-moved','marker-hidden'])await directSettingsUtilityJourney('maintenance',mode);
});

test('direct stock maintenance retired history entry cannot reopen from a later utility or mutate a foreign current entry',async()=>{
 for(const mode of ['marker-later','marker-foreign-history'])await directSettingsUtilityJourney('maintenance',mode);
});

test('direct selected metadata passive eligibility exact private identity only, no request, no permission widening',async()=>{
 const {f,watch,scope}=await metadataFixture(),before=f.events.length;
 try{
  const can=(request,current=()=>true)=>scope.canReadDirectStockSelectedFacts(request,current);
  assert(can(summaryRequest()));assert(can(summaryRequest(metadataScene,'scene')));
  for(const request of [summaryRequest(metadataRule,'automation','binary_sensor.foreign'),summaryRequest('automation.foreign'),summaryRequest(metadataRule,'scene'),{...summaryRequest()}])assert.equal(can(request),false);
  assert.equal(can(summaryRequest(),()=>false),false);
  const old=f.root.hass.states[metadataRule],changed={...old,attributes:{...old.attributes,id:'foreign'}};
  f.root.hass.states[metadataRule]=changed;assert.equal(can(summaryRequest()),false);f.root.hass.states[metadataRule]=old;assert(can(summaryRequest()));
  assert.equal(f.events.length,before);
 }finally{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
});
test('direct selected metadata passive eligibility absent private registry identity, duplicate or incomplete roster no invitation basis',async()=>{
 for(const mode of ['missing','duplicate','partial']){
  const members=mode==='missing'?[{id:metadataRule,platform:'automation',state:'on',attrs:{id:metadataKey}}]:
   mode==='duplicate'?[metaRuleSpec(),metaRuleSpec({id:'automation.duplicate_metadata'})]:[metaRuleSpec()];
  const x=await directOwnerFixture({directMembers:members,metadataReply:metadataCall,directSecondZone:mode==='partial'});
  if(mode==='partial')delete x.f.root.hass.states['binary_sensor.fixture_b'];
  const scope=await finishDirectOwner(x.run(),x.watch);assert(scope);const before=x.f.events.length;
  try{assert.equal(scope.canReadDirectStockSelectedFacts(summaryRequest(),()=>true),false,mode);assert.equal(x.f.events.length,before);}
  finally{scope.retireDirectStock();await finishDirectOff(x.watch,4);x.f.assertPassive();}
 }
});

// A mismatched raw automation State ID withdraws only the optional
// reported-running count. The other published data and exact owner stay.
function withoutReportedAutomationCurrent(publication,entity){
 const expected=plain(publication);
 const rows=expected.zones.flatMap(zone=>zone.members).filter(member=>member.id===entity);
 assert.equal(rows.length,1);assert(Object.hasOwn(rows[0],'automationCurrent'));assert.equal(rows[0].automationCurrent,0);
 delete rows[0].automationCurrent;
 return expected;
}
test('direct selected metadata private identity-only observed loss refreshes existing local delivery without public raw fields or global retirement',async()=>{
 const {f,watch,scope}=await metadataFixture(),publication=scope.readDirectStockPublication(),prior=f.events.length;
 const originalProjection=plain(publication),withdrawnProjection=withoutReportedAutomationCurrent(publication,metadataRule);
 let expectedProjection=originalProjection,updates=0;const listener=scope.watchDirectStockPublication(value=>{updates++;assert.equal(value.current,publication.current);assert.deepEqual(plain(value),expectedProjection);return true;},()=>{});
 assert(listener);f.tick();let n=updates;assert(n>0);const timer=f.timers();assert.equal(timer.active,1);
 try{
  const raw=f.root.hass.states[metadataRule],live=f.root.hass.entities[metadataRule];
  expectedProjection=withdrawnProjection;f.root.hass.states[metadataRule]={...raw,attributes:{...raw.attributes,id:'foreign'}};
  assert.deepEqual(plain(scope.readDirectStockPublication()),withdrawnProjection);f.tick();assert.equal(updates,++n);assert.equal(scope.canReadDirectStockSelectedFacts(summaryRequest(),()=>true),false);
  expectedProjection=originalProjection;f.root.hass.states[metadataRule]=raw;assert.deepEqual(plain(scope.readDirectStockPublication()),originalProjection);
  f.tick();assert.equal(updates,++n);assert(scope.canReadDirectStockSelectedFacts(summaryRequest(),()=>true));
  live.unique_id='foreign';f.tick();assert.equal(updates,++n);assert.equal(scope.canReadDirectStockSelectedFacts(summaryRequest(),()=>true),false);
  delete live.unique_id;f.tick();assert.equal(updates,++n);assert(scope.canReadDirectStockSelectedFacts(summaryRequest(),()=>true));
  assert(publication.current()&&scope.connection.connected);assert.equal(watch.removals.length,0);assert.deepEqual(f.timers(),timer);assert.equal(f.events.length,prior);
 }finally{listener.stop();scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
});

const directMetadataFlags={directRouteMount:true,directSecondZone:true,directBrainMount:true,directMetadataMount:true,
 directMembers:[metaRuleSpec(),metaSceneSpec()],metadataReply:req=>req.type==='trace/list'?metaList().map((row,i)=>i===0?{...row,not_triggered:false}:row):metadataCall(req),
 sceneMetadataReply:(method,path)=>{assert.equal(method,'GET');assert.equal(path,'config/scene/config/fixture_scene_id');return {id:'fixture_scene_id',name:'Fixture scene',entities:{[entity]:{state:'on'}}};}};
function stockMetadataSubmit(button,{trusted=true,target=button,phase=2}={}){
 const route=[];for(let n=button;n;n=n.parentNode??n.host)route.push(n);
 const event={isTrusted:trusted,currentTarget:target,target:button,eventPhase:phase,composedPath:()=>route};
 assert.equal(typeof button.onclick,'function');button.onclick(event);
 // DOM currentTarget/phase expire when dispatch returns, even if the
 // selected owner read or pure local module import is still pending.
 event.currentTarget=null;event.eventPhase=0;
}
test('direct W exact selected stock Scene/Rule module custody and local eligibility, explicit reads only',async()=>{
 const j=await normalSettingsJourney(directMetadataFlags),{f,scope}=j;
 try{
  await j.selectZone(anchor);await j.menu('native-rules');assert.equal(j.directSelection(),anchor);
  const rule=routeButton(j.nativeHost,'Konfiguration prüfen'),ruleMount=j.metadataMounts.at(-1),before=f.events.length;
  assert(rule&&!rule.hidden&&!rule.disabled);assert(ruleMount.options.canReadSelectedFacts(summaryRequest(),()=>true));
  assert.equal(ruleMount.options.canReadSelectedFacts(summaryRequest(metadataRule,'automation',BAnchor),()=>true),false);
  const foreign=f.document.createElement('button');f.document.body.append(foreign);
  const foreignEvent={isTrusted:true,currentTarget:foreign,target:foreign,eventPhase:2,composedPath:()=>[foreign,f.document.body,f.document]};
  const foreignCustody=Object.freeze({opener:foreign,event:foreignEvent,isCurrent:()=>true,receiptCurrent:()=>true});
  assert.equal(await ruleMount.options.readSelectedFacts(summaryRequest(),foreignCustody),null,'foreign opener outside actual selected host');foreign.remove();
  stockMetadataSubmit(rule,{trusted:false});stockMetadataSubmit(rule,{target:{}});stockMetadataSubmit(rule,{phase:0});await turn();assert.equal(f.events.length,before);
  stockMetadataSubmit(rule);await waitForCount(f.events,before+4);await turn();
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',{type:'automation/config',entity_id:metadataRule},{type:'trace/list',domain:'automation',item_id:metadataKey}]);
  assert.match(routeText(j.nativeHost),/Konfigurationsidentität beim Lesen bestätigt/);
  await j.menu('native-scenes');assert.equal(j.directSelection(),anchor);assert(!rule.isConnected);
  assert.equal(ruleMount.options.canReadSelectedFacts(summaryRequest(),()=>true),false);
  const scene=routeButton(j.nativeHost,'Konfiguration prüfen'),mark=f.events.length;assert(scene&&!scene.hidden&&!scene.disabled);
  stockMetadataSubmit(scene);await waitForCount(f.events,mark+3);await turn();
  assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',['api','GET','config/scene/config/fixture_scene_id']]);
  assert.match(routeText(j.nativeHost),/Konfigurationsidentität beim Lesen bestätigt/);assert.equal(j.watch.pending.length,4);
 }finally{await j.stop(scope);}
});
for(const subject of [anchor,entity])for(const state of ['on','off'])test('direct W selected automation shows configured '+state+(subject===entity?' device condition':'')+' only until return or withdrawal',async()=>{
 const config={...metaConfig(),triggers:[{trigger:'state',entity_id:anchor,to:state}],conditions:[{condition:'state',entity_id:subject,state}],
  actions:[{action:'light.turn_'+state,target:{entity_id:entity}}]};
 const j=await normalSettingsJourney({...directMetadataFlags,metadataReply:req=>req.type==='automation/config'?{config}:
  subject===entity&&req.type==='trace/list'?[]:directMetadataFlags.metadataReply(req)}),{f,scope}=j;
 try{
  await j.selectZone(anchor);await j.menu('native-rules');const before=f.events.length;
  const rule=routeButton(j.nativeHost,'Konfiguration prüfen'),text=()=>routeText(j.nativeHost);
  assert(!text().includes('Auslöser:'));stockMetadataSubmit(rule);await waitForCount(f.events,before+4);await turn();
  const label=state==='on'?'Ein':'Aus';
  assert(text().includes('Auslöser: Zustand von '+anchor+' · Bedingungen: '+subject+' = '+label+' · Aktionen: '+entity+(state==='on'?' einschalten':' ausschalten')));
  assert.match(text(),/Kein aktuell laufender Pfad abgeleitet/);
  if(subject===entity)assert.match(text(),/0 Spuren beim Lesen\. Kein aktuell laufender Pfad abgeleitet/);
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',{type:'automation/config',entity_id:metadataRule},{type:'trace/list',domain:'automation',item_id:metadataKey}]);
  const raw=f.root.hass.states[metadataRule];
  if(state==='off'){
   f.root.hass.states[metadataRule]={...raw,attributes:{...raw.attributes,id:'foreign'}};f.tick();await turn();
   assert(!text().includes('Auslöser:'));f.root.hass.states[metadataRule]=raw;f.tick();await turn();assert(!text().includes('Auslöser:'));
  }
  await j.menu('native-scenes');assert.equal(j.directSelection(),anchor);assert(!rule.isConnected);
  await j.menu('native-rules');assert.equal(j.directSelection(),anchor);assert(!text().includes('Auslöser:'));assert.equal(f.events.length,before+4);
 }finally{await j.stop(scope);}
});

const sceneLeafA='light.fixture_scene_leaf_a',sceneLeafB='light.fixture_scene_leaf_b';
const sceneDeviceA='7'.repeat(32),sceneDeviceB='8'.repeat(32),sceneAckId='01KDN19AQ50Q1SJPVZCX0QTX4A';
const syntheticSceneLeaf=(id,device,state,extra={})=>({id,deviceId:device,platform:'hue',metadataId:'fixture_'+id,
 sceneLeaf:true,labels:['fixture'],state,attrs:{friendly_name:id,supported_color_modes:['onoff'],color_mode:'onoff'},...extra});
async function directSceneActivationFixture({loaded=[sceneLeafA,sceneLeafB],configured=[sceneLeafA,sceneLeafB],members=null,
 scenePatch={},noDevices=false,partial=false,onAttest,actorReply,onService,onSceneFacts,offOnly=false,devicesOverride=null,aftercheckReply=null,aftercheckTargets=null,ack={context:{id:sceneAckId,parent_id:null,user_id:actor}}}={}){
 const scene={...metaSceneSpec(),attrs:{id:'fixture_scene_id',entity_id:loaded},...scenePatch};
 const leaves=members??[syntheticSceneLeaf(sceneLeafA,sceneDeviceA,'off'),syntheticSceneLeaf(sceneLeafB,sceneDeviceB,'on')];
 const j=await normalSettingsJourney({directRouteMount:true,directSecondZone:true,directMetadataMount:true,directSceneActivation:true,directSceneAftercheck:typeof aftercheckReply==='function',directPartial:partial,
  directSceneDevices:noDevices?null:devicesOverride??[{id:sceneDeviceA,area_id:'x'},{id:sceneDeviceB,area_id:'x'}],
  directMembers:[scene,...leaves],onAttest,actorReply,onSceneFacts,
  sceneMetadataReply:(method,path)=>{assert.equal(method,'GET');assert.equal(path,'config/scene/config/fixture_scene_id');
   return {id:'fixture_scene_id',name:'Fixture scene',entities:aftercheckTargets??Object.fromEntries(configured.map((id,i)=>[id,{state:!offOnly&&i===0?'on':'off'}]))};}});
 const {f,scope}=j;
 f.document.defaultView.getComputedStyle=node=>({display:node.hidden?'none':'block',visibility:'visible'});
 if(aftercheckReply){
  const metadataApi=f.root.hass.callApi;
  f.root.hass.callApi=async function(method,path,parameters,headers){
   assert.equal(this,f.root.hass);
   if(path.startsWith('states/')){
    assert.equal(method,'GET');assert.equal(parameters,undefined);
    assert.deepEqual(plain(headers),{'Cache-Control':'no-cache, no-store'});
    f.events.push(['aftercheck',path]);return aftercheckReply(f,path);
   }
   return Reflect.apply(metadataApi,this,[method,path]);
  };
 }
 f.root.hass.callService=async function(...args){
  assert.equal(this,f.root.hass);f.events.push(['service',...args]);
  return onService?await onService(f,args):ack;
 };
 await j.selectZone(anchor);await j.menu('native-scenes');
 const start=()=>routeButton(j.nativeHost,'HA-Szene starten');
 const disclosure=()=>routeButton(j.nativeHost,'Konfiguration prüfen');
 const detail=async()=>{const button=disclosure();assert(button&&!button.hidden&&!button.disabled);const mark=f.events.length;
  stockMetadataSubmit(button);await waitForCount(f.events,mark+3);await turn();
  assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',['api','GET','config/scene/config/fixture_scene_id']]);
 };
 return {j,f,scope,start,detail,disclosure};
}
function sceneActivationClick(button,{trusted=true,target=button,phase=2,type='click',route=null}={}){
 const edges=[];for(let n=button;n;n=n.parentNode??n.host)edges.push(n);
 assert.equal(typeof button.click,'function');
 button.click({isTrusted:trusted,type,currentTarget:target,target:button,eventPhase:phase,composedPath:()=>route??edges});
}
test('direct selected scene activation exact current configured and loaded leaves, one ordinary HA service and ACK only',async()=>{
 const x=await directSceneActivationFixture({loaded:[sceneLeafB,sceneLeafA],onService:async(f,args)=>{
  assert.deepEqual(plain(args),['scene','turn_on',{entity_id:metadataScene}]);
  const old=f.root.hass.states[metadataScene];
  f.root.hass.states[metadataScene]={...old,state:'2026-12-27T09:00:00+00:00'};
  return {context:{id:sceneAckId,parent_id:null,user_id:actor}};
 }}),{j,f,scope}=x;
 try{
  assert(!x.start());const old=f.events.length;await x.detail();const button=x.start();assert(button&&!button.disabled);
  assert.match(routeText(j.nativeHost),/beim Lesen/);assert.match(routeText(j.nativeHost),/fixture_scene_leaf_a/);
  const mark=f.events.length;assert.equal(mark,old+3);
  for(const opt of [{trusted:false},{target:{}},{phase:0},{type:'keydown'},{route:[button]}])sceneActivationClick(button,opt);
  await turn();assert.equal(f.events.length,mark);
  sceneActivationClick(button);await waitForCount(f.events,mark+3);await turn();f.tick();
  assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',['service','scene','turn_on',{entity_id:metadataScene}]]);
  assert.match(routeText(j.nativeHost),/Auftrag an Home Assistant gesendet/);
  assert.match(routeText(j.nativeHost),/Wirkung nicht bestätigt/);
  assert.equal(f.root.hass.states[sceneLeafA].state,'off');assert.equal(f.root.hass.states[sceneLeafB].state,'on');
  sceneActivationClick(button);await turn();assert.equal(f.events.length,mark+3);
  assert(routeButton(j.nativeHost,'Original in Home Assistant'));assert(scope.connection.connected);
 }finally{await j.stop(scope);}
});
test('direct selected scene activation refuses configured/loaded disagreement, dense foreign group shared or unsupported target',async()=>{
 const leaf=syntheticSceneLeaf(sceneLeafA,sceneDeviceA,'off');
 const cases=[
  {loaded:[sceneLeafA],configured:[sceneLeafA,sceneLeafB]},
  {loaded:[sceneLeafA,sceneLeafA],configured:[sceneLeafA]},
  {loaded:[],configured:[sceneLeafA]},
  {loaded:['light.foreign'],configured:['light.foreign']},
  {loaded:['script.foreign'],configured:['script.foreign']},
  {loaded:[sceneLeafA],configured:[sceneLeafA],members:[{...leaf,labels:['fixture','fixture_b']}]},
  {loaded:[sceneLeafA],configured:[sceneLeafA],members:[{...leaf,platform:'group'}]},
  {loaded:[sceneLeafA],configured:[sceneLeafA],members:[{...leaf,translationKey:'hue_group'}]},
  {loaded:[sceneLeafA],configured:[sceneLeafA],members:[{...leaf,attrs:{...leaf.attrs,entity_id:['light.foreign']}}]},
  {loaded:[sceneLeafA],configured:[sceneLeafA],members:[{...leaf,state:'unavailable'}]},
  {loaded:[sceneLeafA],configured:[sceneLeafA],members:[{...leaf,hiddenBy:'user'}]},
  {loaded:[sceneLeafA],configured:[sceneLeafA],members:[{...leaf,attrs:{...leaf.attrs,restored:true}}]},
  {loaded:[sceneLeafA],configured:[sceneLeafA],scenePatch:{labels:['fixture','fixture_b']}},
  {loaded:[sceneLeafA],configured:[sceneLeafA],noDevices:true},
 ];
 for(const opts of cases){
  const x=await directSceneActivationFixture(opts);
  try{const before=x.f.events.length;await x.detail();assert(!x.start(),JSON.stringify(opts));assert.equal(x.f.events.length,before+3);
   assert(routeButton(x.j.nativeHost,'Original in Home Assistant'));}finally{await x.j.stop(x.scope);}
 }
});
test('direct selected scene activation held actor proof cannot revive observed loaded target/leaf/physical/actor loss',async()=>{
 for(const why of ['loaded','loaded-accessor','target-state','target-state-inplace','target-id','actor','admin','socket','parent-url','host-move','selected-route']){
  let held=false,entered,release;const ready=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok);
  const x=await directSceneActivationFixture({onAttest:async()=>{if(held){entered();await gate;}}}),{j,f,scope}=x;
  try{
   await x.detail();const button=x.start();assert(button,why);const before=f.events.length;
   held=true;sceneActivationClick(button);await ready;
   const scene=f.root.hass.states[metadataScene],leaf=f.root.hass.states[sceneLeafA],row=f.root.hass.entities[sceneLeafA],
    user=f.root.hass.user,socket=f.connection.socket,parentURL=f.parent.location.href,oldParent=button.parentNode;
   let foreign,reads=0,priorTargetState=leaf.state;
   if(why==='loaded')scene.attributes.entity_id=[sceneLeafA,'light.foreign'];
   if(why==='loaded-accessor')Object.defineProperty(scene.attributes,'entity_id',{configurable:true,enumerable:true,get(){reads++;throw Error('must not read');}});
   if(why==='target-state')f.root.hass.states[sceneLeafA]={...leaf,state:'unknown'};
   if(why==='target-state-inplace')leaf.state='unknown';
   if(why==='target-id')row.unique_id='foreign';
   if(why==='actor')f.root.hass.user={...user,id:'c'.repeat(32)};
   if(why==='admin')f.root.hass.user={...user,is_admin:false};
   if(why==='socket')f.connection.socket={readyState:1};
   if(why==='parent-url')f.parent.location.hash='#other';
   if(why==='host-move'){foreign=f.document.createElement('div');f.document.body.append(foreign);foreign.append(button);}
   if(why==='selected-route')await j.menu('native-rules');
   f.tick();
   assert.equal(reads,0);Object.defineProperty(scene.attributes,'entity_id',{configurable:true,enumerable:true,writable:true,value:[sceneLeafA,sceneLeafB]});leaf.state=priorTargetState;f.root.hass.states[sceneLeafA]=leaf;delete row.unique_id;
   f.root.hass.user=user;f.connection.socket=socket;f.parent.location.href=parentURL;
   if(why==='host-move')oldParent.append(button);
   release();await turn();await turn();assert(!f.events.slice(before).some(e=>Array.isArray(e)&&e[0]==='service'),why);
   sceneActivationClick(button);await turn();assert(!f.events.slice(before).some(e=>Array.isArray(e)&&e[0]==='service'),why+' restored');
  }finally{release();await j.stop(scope);}
 }
});
test('direct selected scene activation unknown stock ACK is not effect or retry; pending physical service holds shared lane',async()=>{
 for(const ack of [{context:{id:'',user_id:actor,parent_id:null}},{context:{id:sceneAckId,user_id:'c'.repeat(32),parent_id:null}},{context:{id:sceneAckId,user_id:actor,parent_id:sceneAckId}},{context:{id:sceneAckId,user_id:actor,parent_id:null},extra:true},undefined]){
  const x=await directSceneActivationFixture({onService:async()=>ack});
  try{await x.detail();const button=x.start();assert(button);const before=x.f.events.length;
   sceneActivationClick(button);await waitForCount(x.f.events,before+3);await turn();x.f.tick();
   assert.match(routeText(x.j.nativeHost),/Auftrag unklar/);assert.doesNotMatch(routeText(x.j.nativeHost),/Auftrag an Home Assistant gesendet/);
   sceneActivationClick(button);await turn();assert.equal(x.f.events.length,before+3);
  }finally{await x.j.stop(x.scope);}
 }
 let entered,release;const ready=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok);
 const x=await directSceneActivationFixture({onService:async()=>{entered();await gate;return {context:{id:sceneAckId,parent_id:null,user_id:actor}};}});
 try{
  await x.detail();const old=x.start();assert(old);sceneActivationClick(old);await ready;
  await x.j.menu('native-rules');await x.j.menu('native-scenes');await x.detail();
  const fresh=x.start();if(fresh){sceneActivationClick(fresh);await turn();}
  assert.equal(x.f.events.filter(e=>Array.isArray(e)&&e[0]==='service').length,1);
  release();await turn();await turn();
  if(fresh){sceneActivationClick(fresh);await turn();}
  assert.equal(x.f.events.filter(e=>Array.isArray(e)&&e[0]==='service').length,1);
 }finally{release();await x.j.stop(x.scope);}
});

test('direct selected scene activation exact accepted receipt and actual Details opener/card ownership are nontransferable',async()=>{
 let held=null;
 const x=await directSceneActivationFixture({onSceneFacts:(f,entry,request,custody,facts)=>{
  assert(facts&&custody?.opener);
  const scope=entry.options.facade,actual=custody.opener,host=actual.parentNode,foreign=f.document.createElement('div'),button=f.document.createElement('button');
  entry.host.append(foreign);foreign.append(button);
  const mount=(proof,owner,opener)=>scope.mountDirectStockSelectedSceneActivation(Object.freeze({anchor,entity:metadataScene,facts:proof,host:owner,detailOpener:opener,isCurrent:()=>true}));
  assert.equal(mount(facts,foreign,button),null);assert.equal(mount(facts,foreign,actual),null);
  assert.equal(mount(Object.freeze({...facts}),host,actual),null);
  foreign.remove();held={facts,host,actual};
 }});
 try{
  await x.detail();assert(x.start()&&held);
  assert.equal(x.scope.mountDirectStockSelectedSceneActivation(Object.freeze({anchor,entity:metadataScene,facts:held.facts,host:held.host,detailOpener:held.actual,isCurrent:()=>true})),null);
  const buttons=x.j.nativeHost.querySelectorAll('button').filter(node=>node.textContent==='HA-Szene starten');assert.equal(buttons.length,1);
 }finally{await x.j.stop(x.scope);}
});

test('direct selected scene activation refuses observed change between accepted config receipt and actual mount without auto reoffer',async()=>{
 let original;
 const x=await directSceneActivationFixture({onSceneFacts:(f,entry,request,custody,facts)=>{
  if(original===undefined){original=f.root.hass.states[metadataScene].attributes.entity_id;
   f.root.hass.states[metadataScene].attributes.entity_id=[sceneLeafA,'light.foreign'];}
 }});
 try{
  await x.detail();assert(!x.start());const before=x.f.events.length;
  x.f.root.hass.states[metadataScene].attributes.entity_id=original;x.f.tick();assert(!x.start());assert.equal(x.f.events.length,before);
  await x.detail();assert(x.start());assert.equal(x.f.events.length,before+3);
 }finally{await x.j.stop(x.scope);}
});

test('lane3 finite scene activation focused offer must retire on delivered target ABA before click',async()=>{
 const x=await directSceneActivationFixture(),{j,f,scope}=x;
 try{
  await x.detail();const button=x.start();assert(button&&!button.disabled);
  f.document.activeElement=button;
  const before=f.events.length,old=f.root.hass.states[sceneLeafA];
  f.root.hass.states[sceneLeafA]={...old,state:'unknown'};f.tick();
  f.root.hass.states[sceneLeafA]=old;f.tick();
  assert(scope.connection.connected);assert.equal(f.events.length,before);
  sceneActivationClick(button);await turn();await turn();await turn();
  const actual=f.events.slice(before);
  console.log('FOCUSED_SCENE_OBSERVED_ABA='+JSON.stringify(plain(actual)));
  assert(!actual.some(e=>Array.isArray(e)&&e[0]==='service'),'same old scene offer must not activate after observed target loss and restore');
  assert(!x.start()||x.start().disabled,'observed withdrawn receipt must not offer again');
 }finally{await j.stop(scope);}
});

test('lane3 finite scene activation retained button foreign physical edge must retire before restored click',async()=>{
 const x=await directSceneActivationFixture(),{j,f,scope}=x;
 try{
  await x.detail();const button=x.start();assert(button&&!button.disabled);
  const old=button.parentNode,foreign=f.document.createElement('div');f.document.body.append(foreign);
  const before=f.events.length;foreign.append(button);f.tick();old.append(button);f.tick();
  assert(scope.connection.connected);assert.equal(f.events.length,before);
  sceneActivationClick(button);await turn();await turn();await turn();
  const actual=f.events.slice(before);
  console.log('PHYSICAL_SCENE_OBSERVED_ABA='+JSON.stringify(plain(actual)));
  assert(!actual.some(e=>Array.isArray(e)&&e[0]==='service'),'same old scene button must not activate after observed physical relocation and restore');
  assert(!x.start()||x.start().disabled,'observed foreign button must not rearm the same receipt');
 }finally{await j.stop(scope);}
});


test('direct selected scene activation observes target while unrelated original or physical flight defers ordinary redraw',async()=>{
 for(const lane of ['directOriginalOperation','owningStockPhysicalFlight']){
  const x=await directSceneActivationFixture(),{j,f,scope}=x;
  try{
   await x.detail();const button=x.start();assert(button&&!button.disabled);
   const before=f.events.length,old=f.root.hass.states[sceneLeafA];
   vm.runInNewContext(lane+'={}',f.sandbox);
   f.root.hass.states[sceneLeafA]={...old,state:'unknown'};f.tick();
   f.root.hass.states[sceneLeafA]=old;f.tick();
   vm.runInNewContext(lane+'=null',f.sandbox);
   sceneActivationClick(button);await turn();await turn();await turn();
   assert(!f.events.slice(before).some(e=>Array.isArray(e)&&e[0]==='service'),lane);
   assert(!x.start()||x.start().disabled,lane);
  }finally{vm.runInNewContext(lane+'=null',f.sandbox);await j.stop(scope);}
 }
});
test('direct selected scene activation valid focused Start maintains exact button and one matching stock ACK',async()=>{
 const x=await directSceneActivationFixture(),{j,f,scope}=x;
 try{
  await x.detail();const button=x.start();assert(button&&!button.disabled);f.document.activeElement=button;
  const before=f.events.length;f.tick();f.tick();
  assert.equal(x.start(),button);assert(!button.disabled);assert.equal(f.events.length,before);
  sceneActivationClick(button);await waitForCount(f.events,before+3);await turn();f.tick();
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','scene','turn_on',{entity_id:metadataScene}]]);
  assert.match(routeText(j.nativeHost),/Auftrag an Home Assistant gesendet/);assert.match(routeText(j.nativeHost),/Wirkung nicht bestätigt/);
  sceneActivationClick(button);await turn();assert.equal(f.events.length,before+3);
 }finally{await j.stop(scope);}
});


test('direct selected scene activation denies same actual Hue device light peers including hidden gradient and foreign-zone siblings',async()=>{
 const base=[syntheticSceneLeaf(sceneLeafA,sceneDeviceA,'off'),syntheticSceneLeaf(sceneLeafB,sceneDeviceB,'on')];
 for(const peer of [
  syntheticSceneLeaf('light.fixture_gradient_segment',sceneDeviceA,'on',{translationKey:'gradient_segment',hiddenBy:'user',labels:['fixture_b']}),
  syntheticSceneLeaf('light.fixture_other_zone_same_device',sceneDeviceA,'off',{labels:['fixture_b']}),
  {...base[1],deviceId:sceneDeviceA}
 ]){
  const members=peer.id===sceneLeafB?[base[0],peer]:[...base,peer],x=await directSceneActivationFixture({members});
  try{const before=x.f.events.length;await x.detail();assert(!x.start(),'shared physical light device '+peer.id);assert.equal(x.f.events.length,before+3);assert(routeButton(x.j.nativeHost,'Original in Home Assistant'));}
  finally{await x.j.stop(x.scope);}
 }
 const unrelated=syntheticSceneLeaf('light.fixture_unrelated_peer','e'.repeat(32),'on',{translationKey:'gradient_segment',hiddenBy:'user',labels:['fixture_b']});
 const x=await directSceneActivationFixture({members:[...base,unrelated]});
 try{await x.detail();assert(x.start());const before=x.f.events.length;sceneActivationClick(x.start());await waitForCount(x.f.events,before+3);await turn();assert.deepEqual(plain(x.f.events.slice(before)),['attest','auth/current_user',['service','scene','turn_on',{entity_id:metadataScene}]]);}
 finally{await x.j.stop(x.scope);}
});
test('direct selected scene activation observes compact same-device peer in-place before registry event, no stale offer revival',async()=>{
 const x=await directSceneActivationFixture(),{j,f,scope}=x;
 try{
  await x.detail();const button=x.start();assert(button&&!button.disabled);f.document.activeElement=button;
  const peer=f.root.hass.entities['light.foreign'],before=f.events.length;
  assert(peer&&peer.entity_id==='light.foreign');peer.device_id=sceneDeviceA;f.tick();delete peer.device_id;f.tick();
  assert(scope.connection.connected);assert.equal(f.events.length,before);
  sceneActivationClick(button);await turn();await turn();await turn();
  const actual=f.events.slice(before);console.log('HUE_PEER_OBSERVED_ABA='+JSON.stringify(plain(actual)));
  assert(!actual.some(e=>Array.isArray(e)&&e[0]==='service'),'same physical device peer was observed and restored');
  assert(!x.start()||x.start().disabled);await x.detail();assert(x.start()&&x.start()!==button); // Fresh explicit configured read.
 }finally{await j.stop(scope);}
});


// Direct stock result check, never a native facade or action replay. These are
// inert transport/source tests; actual stock Core browser proof remains separate.
const checkState=(id,state,attributes={})=>({entity_id:id,state,attributes,last_changed:'2026-01-01T10:00:00+00:00',
 last_updated:'2026-01-01T10:00:01+00:00',last_reported:'2026-01-01T10:00:02+00:00',
 context:{id:sceneAckId,user_id:actor,parent_id:null}});
const aftercheckButton=x=>routeButton(x.j.nativeHost,'Ergebnis prüfen (Ein/Aus)');
const readPath=id=>'states/'+encodeURIComponent(id);
const beforeAftercheck=async x=>{
 await x.detail();const start=x.start();assert(start&&!aftercheckButton(x),'no check before exact service acknowledgement');
 const old=x.f.events.length;sceneActivationClick(start);await waitForCount(x.f.events,old+3);await turn();x.f.tick();
 assert.deepEqual(plain(x.f.events.slice(old)),['attest','auth/current_user',['service','scene','turn_on',{entity_id:metadataScene}]]);
 return x.f.events.length;
};
test('direct scene result aftercheck is one explicit stock per-leaf read after ACK, no causal or attribute claim',async()=>{
 const x=await directSceneActivationFixture({aftercheckReply:(_f,path)=>checkState(path.slice(7),path===readPath(sceneLeafA)?'on':'off'),
  onService:async(f)=>{const a=f.root.hass.states[sceneLeafA],b=f.root.hass.states[sceneLeafB],scene=f.root.hass.states[metadataScene];
   f.root.hass.states[sceneLeafA]={...a,state:'on'};f.root.hass.states[sceneLeafB]={...b,state:'off'};
   f.root.hass.states[metadataScene]={...scene,state:'2026-12-27T09:00:00+00:00'};
   return {context:{id:sceneAckId,parent_id:null,user_id:actor}};}});
 try{
  const before=await beforeAftercheck(x),button=aftercheckButton(x);assert(button&&!button.disabled,'explicit result check after ACK');
  assert.match(routeText(x.j.nativeHost),/Wirkung nicht bestätigt/);
  for(const opt of [{trusted:false},{phase:0},{type:'keydown'},{route:[button]}])sceneActivationClick(button,opt);
  await turn();assert.equal(x.f.events.length,before);
  sceneActivationClick(button);await waitForCount(x.f.events,before+5);await turn();await turn();x.f.tick();
  assert.deepEqual(plain(x.f.events.slice(before)),['attest','auth/current_user',['aftercheck',readPath(sceneLeafA)],['aftercheck',readPath(sceneLeafB)],'auth/current_user']);
  const text=routeText(x.j.nativeHost);assert.match(text,/2 von 2 Ein\/Aus-Zielen entsprechen/);
  assert.match(text,/Kein Nachweis einer physischen Wirkung oder Ursache/);assert.match(text,/Helligkeit und Farbe nicht geprüft/);
  assert.match(text,/Wirkung nicht bestätigt/);
  sceneActivationClick(button);await turn();assert.equal(x.f.events.length,before+5,'one check, no replay');
 }finally{await x.j.stop(x.scope);}
});
test('direct scene result aftercheck reports a real mismatch and unknown separately without calling a service',async()=>{
 const x=await directSceneActivationFixture({aftercheckReply:(_f,path)=>checkState(path.slice(7),path===readPath(sceneLeafA)?'off':'unavailable'),
  onService:async f=>{const b=f.root.hass.states[sceneLeafB];f.root.hass.states[sceneLeafB]={...b,state:'unavailable'};
   return {context:{id:sceneAckId,parent_id:null,user_id:actor}};}});
 try{const before=await beforeAftercheck(x),button=aftercheckButton(x);assert(button);sceneActivationClick(button);
  await waitForCount(x.f.events,before+5);await turn();await turn();x.f.tick();
  const text=routeText(x.j.nativeHost);assert.match(text,/0 von 2 Ein\/Aus-Zielen entsprechen/);assert.match(text,/1 abweichend/);assert.match(text,/1 nicht bestätigt/);
  assert.match(text,/fixture_scene_leaf_a/);assert.equal(x.f.events.filter(e=>Array.isArray(e)&&e[0]==='service').length,1);
 }finally{await x.j.stop(x.scope);}
});
test('direct scene result aftercheck refuses malformed ACK or unsupported saved binary comparison without reads',async()=>{
 for(const opt of [{ack:{context:{id:'wrong',parent_id:null,user_id:actor}}},{aftercheckTargets:{
  [sceneLeafA]:{state:'unknown'},[sceneLeafB]:{state:'off'}}}]){
  const x=await directSceneActivationFixture({...opt,aftercheckReply:()=>assert.fail('no aftercheck read')});
  try{const mark=await beforeAftercheck(x);assert(!aftercheckButton(x));x.f.tick();assert.equal(x.f.events.length,mark);}
  finally{await x.j.stop(x.scope);}
 }
});
test('direct scene result aftercheck rejects target identity loss, foreign state and held role loss without replay',async()=>{
 {
  const x=await directSceneActivationFixture({aftercheckReply:()=>assert.fail('no read after peer loss')});
  try{const mark=await beforeAftercheck(x),button=aftercheckButton(x);assert(button);
   x.f.root.hass.entities['light.foreign'].device_id=sceneDeviceA;x.f.tick();delete x.f.root.hass.entities['light.foreign'].device_id;x.f.tick();
   sceneActivationClick(button);await turn();assert.equal(x.f.events.length,mark);}
  finally{await x.j.stop(x.scope);}
 }
 {
  const x=await directSceneActivationFixture({aftercheckReply:()=>checkState('light.foreign','on')});
  try{const mark=await beforeAftercheck(x),button=aftercheckButton(x);assert(button);sceneActivationClick(button);await waitForCount(x.f.events,mark+3);await turn();await turn();
   assert.equal(x.f.events.length,mark+3);assert.doesNotMatch(routeText(x.j.nativeHost),/von 2 Ein\/Aus-Zielen entsprechen/);}
  finally{await x.j.stop(x.scope);}
 }
 {
  let entered,release;const gate=new Promise(ok=>release=ok),ready=new Promise(ok=>entered=ok);
  const x=await directSceneActivationFixture({aftercheckReply:async(_f,path)=>{entered();await gate;return checkState(path.slice(7),'on');}});
  try{const mark=await beforeAftercheck(x),button=aftercheckButton(x);assert(button);sceneActivationClick(button);await ready;
   x.f.root.hass.user.is_admin=false;x.f.tick();release();await turn();await turn();
   assert.equal(x.f.events.length,mark+3);assert.doesNotMatch(routeText(x.j.nativeHost),/von 2 Ein\/Aus-Zielen entsprechen/);}
  finally{release();await x.j.stop(x.scope);}
 }
});
test('direct scene result aftercheck erases displaced evidence and denies observed button ABA',async()=>{
 const make=()=>directSceneActivationFixture({aftercheckReply:(_f,path)=>checkState(path.slice(7),path===readPath(sceneLeafA)?'on':'off')});
 {
  const x=await make();try{
   const mark=await beforeAftercheck(x),button=aftercheckButton(x);assert(button);
   const parent=button.parentNode,foreign=x.f.document.createElement('div');x.f.document.body.append(foreign);foreign.append(button);parent.append(button);x.f.tick();
   sceneActivationClick(button);await turn();assert.equal(x.f.events.length,mark);
  }finally{await x.j.stop(x.scope);}
 }
 {
  const x=await make();try{
   const mark=await beforeAftercheck(x),button=aftercheckButton(x);assert(button);sceneActivationClick(button);await waitForCount(x.f.events,mark+5);await turn();await turn();x.f.tick();
   const box=button.parentNode,result=box.children.find(el=>el.attrs?.role==='status'),text=result?.children.find(n=>n.nodeType===3);
   assert(text&&text.textContent.includes('2 von 2'));const foreign=x.f.document.createElement('div'),sentinel=x.f.document.createElement('p');sentinel.textContent='keep me';x.f.document.body.append(foreign);foreign.append(sentinel,text);x.f.tick();
   assert.equal(text.textContent,'');assert.equal(sentinel.textContent,'keep me');assert(foreign.children.includes(sentinel));
   sceneActivationClick(button);await turn();assert.equal(x.f.events.length,mark+5);
  }finally{await x.j.stop(x.scope);}
 }
});
test('direct scene result aftercheck refuses stale stock role after exact read and malformed current state evidence',async()=>{
 let reads=0;
 const x=await directSceneActivationFixture({actorReply:user=>reads===2?{...user,is_admin:false}:user,
  aftercheckReply:(_f,path)=>{reads++;return checkState(path.slice(7),'on');}});
 try{
  const mark=await beforeAftercheck(x),button=aftercheckButton(x);assert(button);
  sceneActivationClick(button);await waitForCount(x.f.events,mark+5);await turn();await turn();x.f.tick();
  assert.equal(reads,2);assert.equal(x.scope.connection.connected,false);
  assert.doesNotMatch(routeText(x.j.nativeHost),/von 2 Ein\/Aus-Zielen entsprechen/);
  assert.equal(x.f.events.filter(e=>Array.isArray(e)&&e[0]==='service').length,1);
 }finally{await x.j.stop(x.scope);}
 for(const raw of [
  id=>checkState(id,'on',{restored:true}),
  id=>checkState(id,'on',{group_members:['light.foreign']}),
  id=>({...checkState(id,'on'),last_reported:'2026-01-01T09:00:00+00:00'}),
  id=>({...checkState(id,'on'),extra:'not a stock state'})
 ]){
  const y=await directSceneActivationFixture({aftercheckReply:(_f,path)=>raw(path.slice(7))});
  try{const mark=await beforeAftercheck(y),button=aftercheckButton(y);assert(button);
   sceneActivationClick(button);await waitForCount(y.f.events,mark+3);await turn();await turn();
   assert.equal(y.f.events.length,mark+3);assert.doesNotMatch(routeText(y.j.nativeHost),/von 2 Ein\/Aus-Zielen entsprechen/);
  }finally{await y.j.stop(y.scope);}
 }
});


const departureC='light.fixture_departure_c',departureD='light.fixture_departure_d',departureE='light.fixture_departure_e',
 departureDeviceC='9'.repeat(32),departureDeviceD='c'.repeat(32),departureDeviceE='d'.repeat(32);
const departureMembers=()=>[
 syntheticSceneLeaf(sceneLeafA,sceneDeviceA,'off'),
 syntheticSceneLeaf(sceneLeafB,sceneDeviceB,'on'),
 syntheticSceneLeaf(departureC,departureDeviceC,'off'),
 syntheticSceneLeaf(departureD,departureDeviceD,'unavailable'),
 syntheticSceneLeaf(departureE,departureDeviceE,'on',{translationKey:'hue_group'})
].map((row,i)=>({...row,registryId:(i+50).toString(16).padStart(32,'0')}));
const departureDevices=()=>[sceneDeviceA,sceneDeviceB,departureDeviceC,departureDeviceD,departureDeviceE].map(id=>({id,area_id:'x',entry_type:null,disabled_by:null}));
const departureFixture=(options={})=>directSceneActivationFixture({
 loaded:[sceneLeafA],configured:[sceneLeafA],offOnly:true,members:departureMembers(),devicesOverride:departureDevices(),...options
});
function departureSection(x){
 const walk=root=>[root,...root.children.flatMap(walk)],nodes=walk(x.j.nativeHost),heading=nodes.find(node=>node.tagName==='H3'&&node.textContent==='Beim Verlassen · Ausschalt-Abdeckung');
 return heading?.parentNode??null;
}
const omittedOn='Nicht als Ziel in dieser Szene gespeichert · beim Lesen gemeldet: An';
function departureRow(x,id){
 const box=departureSection(x);assert(box);
 const list=box.children.find(node=>node.tagName==='UL');assert(list);
 const item=list.children.find(row=>routeText(row).includes('('+id+')'));assert(item,id);
 const select=item.children[0].children.find(node=>node.tagName==='SELECT');assert(select);
 assert.equal(select.getAttribute('aria-label'),'Ausschalt-Vergleich · '+id+' ('+id+')');
 assert.equal(select.value,'');
 return {select,item,result:item.children[1]};
}
function departureChoice(x,id,value){
 const row=departureRow(x,id),{select}=row;
 select.value=value;select.onchange({isTrusted:true,currentTarget:select});
 return row;
}
test('direct selected scene departure compares explicitly chosen saved off, omitted on/off/unknown and exempt only at read, no extra wire',async()=>{
 const x=await departureFixture(),{j,f,scope}=x;
 try{
  assert(!departureSection(x));const mark=f.events.length;await x.detail();
  const box=departureSection(x);assert(box);assert.match(routeText(box),/4 einzeln zugeordnete Hue-Leuchten von 6 direkt registrierten Leuchten geprüft/);
  assert.match(routeText(box),/kein Nachweis der geladenen Werte oder einer Ausführung/);
  assert(!routeText(box).includes(departureE));
  assert.equal(departureRow(x,sceneLeafB).result.textContent,omittedOn);
  for(const id of [sceneLeafA,departureC,departureD])assert.equal(departureRow(x,id).result.textContent,'');
  assert.match(departureChoice(x,sceneLeafA,'required').result.textContent,/Soll aus · Gespeichert: Aus · beim Lesen gemeldet: Aus/);
  const b=departureChoice(x,sceneLeafB,'required');
  assert.equal(b.result.textContent,'Soll aus · '+omittedOn);
  b.select.value='exempt';b.select.onchange({isTrusted:true,currentTarget:b.select});
  assert.equal(b.result.textContent,'Bewusst ausgenommen (nur Vergleich) · '+omittedOn);
  b.select.value='';b.select.onchange({isTrusted:true,currentTarget:b.select});
  assert.equal(b.result.textContent,omittedOn);
  assert.match(departureChoice(x,departureC,'required').result.textContent,/Soll aus · Nicht als Ziel in dieser Szene gespeichert · beim Lesen gemeldet: Aus/);
  const unknown=departureChoice(x,departureD,'required');assert.match(unknown.result.textContent,/beim Lesen gemeldet: Unbekannt/);
  unknown.select.value='exempt';unknown.select.onchange({isTrusted:true,currentTarget:unknown.select});
  assert.match(unknown.result.textContent,/Bewusst ausgenommen \(nur Vergleich\) · Nicht als Ziel/);
  unknown.select.value='';unknown.select.onchange({isTrusted:true,currentTarget:unknown.select});assert.equal(unknown.result.textContent,'');
  assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',['api','GET','config/scene/config/fixture_scene_id']]);
  assert(x.start());assert(routeButton(j.nativeHost,'Original in Home Assistant'));assert(scope.connection.connected);assert.equal(j.watch.pending.length,4);
 }finally{await j.stop(scope);}
});
test('direct selected scene departure never labels a reported on target as omitted',async()=>{
 const x=await departureFixture({loaded:[sceneLeafB],configured:[sceneLeafB]});
 try{
  const mark=x.f.events.length;await x.detail();
  assert.equal(departureRow(x,sceneLeafB).result.textContent,'');
  assert(!routeText(departureSection(x)).includes('beim Lesen gemeldet:'));assert.equal(x.f.events.length,mark+3);
 }finally{await x.j.stop(x.scope);}
});
test('direct selected scene departure declines mixed, loaded mismatch, nonindividual, foreign, shared or ambiguous configured target',async()=>{
 const cases=[
  {offOnly:false},{loaded:[sceneLeafB]},{loaded:[sceneLeafA,sceneLeafA]},
  {loaded:[departureE],configured:[departureE]},
  {loaded:[sceneLeafA,'light.foreign'],configured:[sceneLeafA,'light.foreign']},
  {members:departureMembers().map(row=>row.id===sceneLeafA?{...row,labels:['fixture','fixture_b']}:row)},
  {members:departureMembers().map(row=>row.id===sceneLeafB?{...row,deviceId:sceneDeviceA}:row)},
  {scenePatch:{labels:['fixture','fixture_b']}},
  {devicesOverride:[{id:sceneDeviceA,entry_type:'service',disabled_by:null}]}
 ];
 for(const opts of cases){
  const x=await departureFixture(opts);
  try{const before=x.f.events.length;await x.detail();const box=departureSection(x);assert(box);assert.match(routeText(box),/nicht belegbar/);
   assert(!box.children.some(row=>row.tagName==='UL'));assert(routeButton(x.j.nativeHost,'Original in Home Assistant'));assert.equal(x.f.events.length,before+3);
  }finally{await x.j.stop(x.scope);}
 }
});
test('direct selected scene departure sticky observed omitted state or same-device peer loss before restore; only fresh Details can recompare',async()=>{
 for(const mode of ['omitted','peer','loaded','scene-state']){
  const x=await departureFixture(),{j,f,scope}=x;
  try{
   await x.detail();const box=departureSection(x),picked=departureChoice(x,sceneLeafB,'required');picked.select.focus();
   const mark=f.events.length,states=f.root.hass.states,foreign=f.root.hass.entities['light.foreign'],prior=states[sceneLeafB],scene=states[metadataScene];
   const loaded=scene.attributes.entity_id;
   if(mode==='omitted')states[sceneLeafB]={...prior,state:'off'};
   else if(mode==='peer')foreign.device_id=sceneDeviceA;
   else if(mode==='loaded')scene.attributes.entity_id=[sceneLeafB];
   else scene.state='2026-12-27T09:00:00+00:00';
   f.tick();
   if(mode==='omitted')states[sceneLeafB]=prior;
   else if(mode==='peer')delete foreign.device_id;
   else if(mode==='loaded')scene.attributes.entity_id=loaded;
   else scene.state='unknown';
   f.tick();assert.match(routeText(box),/nicht mehr aktuell/);assert(!box.children.some(row=>row.tagName==='UL'));
   picked.select.value='exempt';picked.select.onchange({isTrusted:true,currentTarget:picked.select});
   assert(!routeText(box).includes('Bewusst ausgenommen'));assert.equal(f.events.length,mark);assert(scope.connection.connected);
   assert(!routeText(box).includes(omittedOn));
   await x.detail();assert.notEqual(departureSection(x),box);assert(departureSection(x).children.some(row=>row.tagName==='UL'));assert.equal(f.events.length,mark+3);
   assert.equal(departureRow(x,sceneLeafB).result.textContent,omittedOn);
  }finally{await j.stop(scope);}
 }
});
test('direct selected scene departure receipt exact current owner Details only, no cloned facts or remount, observed physical retirement',async()=>{
 let held;
 const x=await departureFixture({onSceneFacts:(f,entry,_req,custody,facts)=>{
  const actual=custody.opener,host=actual.parentNode,facade=entry.options.facade,unowned=f.document.createElement('div');
  entry.host.append(unowned);
  const request=(proof,owner,opener)=>Object.freeze({anchor,entity:metadataScene,facts:proof,host:owner,detailOpener:opener,isCurrent:()=>true,onRetired:()=>{}});
  assert.equal(facade.readDirectStockSelectedSceneDeparture(request(Object.freeze({...facts}),host,actual)),null);
  assert.equal(facade.readDirectStockSelectedSceneDeparture(request(facts,unowned,actual)),null);unowned.remove();held=request(facts,host,actual);
 }}),{j,f,scope}=x;
 try{
  await x.detail();const box=departureSection(x),picked=departureChoice(x,sceneLeafA,'required');
  assert.equal(departureRow(x,sceneLeafB).result.textContent,omittedOn);
  assert.equal(scope.readDirectStockSelectedSceneDeparture(held),null);const before=f.events.length;
  const host=box.parentNode,foreign=f.document.createElement('div');f.document.body.append(foreign);foreign.append(box);f.tick();host.append(box);f.tick();
  assert.match(routeText(box),/nicht mehr aktuell/);assert(!box.children.some(row=>row.tagName==='UL'));
  picked.select.value='exempt';picked.select.onchange({isTrusted:true,currentTarget:picked.select});
  assert(!routeText(box).includes(omittedOn));
  assert(!routeText(box).includes('Bewusst ausgenommen'));assert.equal(scope.readDirectStockSelectedSceneDeparture(held),null);assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});


const departureSwitchA='switch.fixture_departure_a',departureSwitchB='switch.fixture_departure_b',
 departureSwitchC='switch.fixture_departure_c',departureSwitchD='switch.fixture_departure_d',departureSwitchE='switch.fixture_departure_excluded';
const switchDevice=(n)=>n.toString(16).padStart(32,'0');
const departureSwitchSpec=(id,index,state,extra={})=>({id,deviceId:switchDevice(index+120),platform:'zwave_js',metadataId:'1000000000.'+(index+40)+'-37-0-currentValue',
 registryId:(index+200).toString(16).padStart(32,'0'),departureBinarySwitch:true,labels:['fixture'],state,
 attrs:{friendly_name:id,...(index===1?{device_class:'outlet'}:{})},...extra});
const switchDepartureMembers=()=>[
 departureSwitchSpec(departureSwitchA,1,'off'),departureSwitchSpec(departureSwitchB,2,'on'),
 departureSwitchSpec(departureSwitchC,3,'off'),departureSwitchSpec(departureSwitchD,4,'unknown'),
 departureSwitchSpec(departureSwitchE,5,'on',{metadataId:'1000000000.45-112-0-1',attrs:{device_class:'switch',friendly_name:departureSwitchE}})
];
const switchDepartureDevices=()=>switchDepartureMembers().map(row=>({id:row.deviceId,area_id:'x',entry_type:null,disabled_by:null}));
const switchDepartureFixture=(options={})=>departureFixture({loaded:[departureSwitchA],configured:[departureSwitchA],members:switchDepartureMembers(),devicesOverride:switchDepartureDevices(),...options});
test('direct selected scene departure exact CC37 switch entity comparison with mixed Hue, omitted on/off/unknown and exempt; activation stays lights only',async()=>{
 const x=await switchDepartureFixture({loaded:[departureSwitchA,sceneLeafA],configured:[sceneLeafA,departureSwitchA],
  members:[...departureMembers(),...switchDepartureMembers()],devicesOverride:[...departureDevices(),...switchDepartureDevices()]}),{j,f,scope}=x;
 try{
  const before=f.events.length;await x.detail();const box=departureSection(x);assert(box);
  assert.match(routeText(box),/4 einzeln zugeordnete Hue-Leuchten von 6 direkt registrierten Leuchten geprüft/);
  assert.match(routeText(box),/4 Z-Wave-Binärschaltentitäten von 5 direkt registrierten Schaltentitäten geprüft/);
  assert.match(routeText(box),/keine elektrische oder physische Unabhängigkeit belegt/);
  assert(!routeText(box).includes(departureSwitchE));assert(!routeText(box).includes('1000000000.'));
  assert(!x.start());
  for(const id of [sceneLeafB,departureSwitchB])assert.equal(departureRow(x,id).result.textContent,omittedOn);
  for(const id of [sceneLeafA,departureC,departureD,departureSwitchA,departureSwitchC,departureSwitchD])assert.equal(departureRow(x,id).result.textContent,'');
  const storedSwitch=departureChoice(x,departureSwitchA,'required');assert.match(storedSwitch.result.textContent,/Gespeichert: Aus · beim Lesen gemeldet: Aus/);
  assert.match(departureChoice(x,departureSwitchB,'required').result.textContent,/Nicht als Ziel in dieser Szene gespeichert · beim Lesen gemeldet: An/);
  assert.match(departureChoice(x,departureSwitchC,'required').result.textContent,/beim Lesen gemeldet: Aus/);
  const unknown=departureChoice(x,departureSwitchD,'required');assert.match(unknown.result.textContent,/beim Lesen gemeldet: Unbekannt/);
  unknown.select.value='exempt';unknown.select.onchange({isTrusted:true,currentTarget:unknown.select});
  assert.match(unknown.result.textContent,/Bewusst ausgenommen \(nur Vergleich\)/);
  const storedLight=departureChoice(x,sceneLeafA,'required');assert.match(storedLight.result.textContent,/Gespeichert: Aus/);
  const summary=box.children.find(node=>node.getAttribute('data-ps-stock-departure-summary')==='true'),conflict=box.children.find(node=>node.getAttribute('data-ps-stock-departure-conflict')==='true');
  assert.match(summary.textContent,/4 Soll aus · 1 bewusst ausgenommen · 3 nicht gewählt/);assert.match(summary.textContent,/Gespeicherte Aus-Ziele: 2 · nicht als Ziel dieser Szene gespeichert: 2/);
  assert.match(summary.textContent,/außerhalb der Szene beim Lesen: 1 Ein · 1 Aus · 0 Unbekannt/);assert.match(summary.textContent,/HA meldete für Soll aus beim Lesen: 1 Ein · 3 Aus · 0 Unbekannt/);
  assert.match(summary.textContent,/3 weitere direkt deklarierte, nicht geprüfte Licht- oder Schaltentitäten/);assert(conflict.hidden);
  for(const stored of [storedSwitch,storedLight]){stored.select.value='exempt';stored.select.onchange({isTrusted:true,currentTarget:stored.select});}
  assert.match(summary.textContent,/2 Soll aus · 3 bewusst ausgenommen · 3 nicht gewählt/);assert(!conflict.hidden);
  assert.match(conflict.textContent,/2 bewusst ausgenommene Entitäten sind dennoch als Aus-Ziele gespeichert/);assert(!x.start());
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['api','GET','config/scene/config/fixture_scene_id']]);
  assert.equal(j.watch.pending.length,4);assert(routeButton(j.nativeHost,'Original in Home Assistant'));assert(scope.connection.connected);
 }finally{await j.stop(scope);}
});
test('direct selected scene departure CC37 switch denies generic platform, other classes/properties, malformed identity, unsupported current class',async()=>{
 const base=switchDepartureMembers(),wrong=[
  {platform:'fixture',attrs:{device_class:'outlet',friendly_name:departureSwitchA}},
  {metadataId:'1000000000.41-112-0-currentValue'},
  {metadataId:'1000000000.41-37-0-targetValue'},
  {metadataId:'1000000000.41-37-0-currentValue-1'},
  {metadataId:undefined},
  {attrs:{device_class:'bogus',friendly_name:departureSwitchA}}
 ];
 for(const patch of wrong){
  const x=await switchDepartureFixture({members:base.map(row=>row.id===departureSwitchA?{...row,...patch}:row)});
  try{const before=x.f.events.length;await x.detail();const box=departureSection(x);assert(box);assert.match(routeText(box),/nicht belegbar/);
   assert(!box.children.some(row=>row.tagName==='UL'));assert(!x.start());assert(routeButton(x.j.nativeHost,'Original in Home Assistant'));assert.equal(x.f.events.length,before+3);
  }finally{await x.j.stop(x.scope);}
 }
});
test('direct selected scene departure CC37 switch denies exact shared/foreign, duplicate UID/registry, same-node or physical-device peer and compact UID contradiction',async()=>{
 const base=switchDepartureMembers(),a=base[0],cases=[
  {members:base.map(row=>row.id===departureSwitchA?{...row,labels:['fixture','fixture_b']}:row)},
  {members:base.map(row=>row.id===departureSwitchA?{...row,labels:['fixture_b']}:row)},
  {members:base.map(row=>row.id===departureSwitchB?{...row,metadataId:a.metadataId,labels:['fixture_b']}:row)},
  {members:base.map(row=>row.id===departureSwitchB?{...row,registryId:a.registryId,labels:['fixture_b']}:row)},
  {members:base.map(row=>row.id===departureSwitchB?{...row,metadataId:'1000000000.41-37-1-currentValue',labels:['fixture_b']}:row)},
  {members:base.map(row=>row.id===departureSwitchB?{...row,deviceId:a.deviceId,labels:['fixture_b']}:row)},
  {onSceneFacts:f=>{f.root.hass.entities[departureSwitchA].unique_id='1000000000.99-37-0-currentValue';}}
 ];
 for(const options of cases){
  const x=await switchDepartureFixture(options);
  try{const before=x.f.events.length;await x.detail();const box=departureSection(x);assert(box);assert.match(routeText(box),/nicht belegbar/);
   assert(!box.children.some(row=>row.tagName==='UL'));assert(!x.start());assert.equal(x.f.events.length,before+3);
  }finally{await x.j.stop(x.scope);}
 }
});
test('direct selected scene departure CC37 switch observes omitted state, compact UID or foreign same-device peer loss before restore',async()=>{
 for(const mode of ['omitted','uid','peer']){
  const x=await switchDepartureFixture(),{j,f,scope}=x;
  try{
   await x.detail();const box=departureSection(x),picked=departureChoice(x,departureSwitchB,'required');picked.select.focus();
   const before=f.events.length,states=f.root.hass.states,old=states[departureSwitchB],live=f.root.hass.entities[departureSwitchA],foreign=f.root.hass.entities['light.foreign'];
   if(mode==='omitted')states[departureSwitchB]={...old,state:'off'};else if(mode==='uid')live.unique_id='1000000000.99-37-0-currentValue';else foreign.device_id=switchDevice(121);
   f.tick();
   if(mode==='omitted')states[departureSwitchB]=old;else if(mode==='uid')delete live.unique_id;else delete foreign.device_id;
   f.tick();assert.match(routeText(box),/nicht mehr aktuell/);assert(!box.children.some(row=>row.tagName==='UL'));
   picked.select.value='exempt';picked.select.onchange({isTrusted:true,currentTarget:picked.select});
   assert(!routeText(box).includes('Bewusst ausgenommen'));assert.equal(f.events.length,before);assert(scope.connection.connected);assert(!x.start());
   await x.detail();assert.notEqual(departureSection(x),box);assert(departureSection(x).children.some(row=>row.tagName==='UL'));assert.equal(f.events.length,before+3);
  }finally{await j.stop(scope);}
 }
});
test('direct selected scene departure keeps Hue subset and explicitly counts unproven omitted switch declarations without guessing',async()=>{
 const x=await departureFixture({members:[...departureMembers(),departureSwitchSpec(departureSwitchE,5,'on',{platform:'template'})],
  devicesOverride:[...departureDevices(),{id:switchDevice(125),area_id:'x',entry_type:null,disabled_by:null}]});
 try{
  const before=x.f.events.length;await x.detail();const box=departureSection(x);assert(box);
  assert.match(routeText(box),/4 einzeln zugeordnete Hue-Leuchten von 6 direkt registrierten Leuchten geprüft/);
  assert.match(routeText(box),/0 Z-Wave-Binärschaltentitäten von 1 direkt registrierten Schaltentitäten geprüft/);
  assert(!routeText(box).includes(departureSwitchE));assert(x.start());assert.equal(x.f.events.length,before+3);
 }finally{await x.j.stop(x.scope);}
});


for(const mode of ['initial','observed'])test('lane3 finite CC37 departure peer live same-node UID contradiction must deny '+mode,async()=>{
 const base=switchDepartureMembers(),members=base.map(row=>row.id===departureSwitchB?{...row,labels:['fixture_b']}:row);
 const opts={members};
 if(mode==='initial')opts.onSceneFacts=f=>{f.root.hass.entities[departureSwitchB].unique_id='1000000000.41-37-1-currentValue';};
 const x=await switchDepartureFixture(opts),{f,j,scope}=x;
 try{
  await x.detail();const box=departureSection(x),before=f.events.length;
  if(mode==='initial'){console.log('CC37_LIVE_PEER initial list='+box.children.some(row=>row.tagName==='UL'));assert(!box.children.some(row=>row.tagName==='UL'));return;}
  assert(box.children.some(row=>row.tagName==='UL'));
  const picked=departureChoice(x,departureSwitchA,'required');const live=f.root.hass.entities[departureSwitchB],old=live.unique_id;
  live.unique_id='1000000000.41-37-1-currentValue';f.tick();live.unique_id=old;f.tick();
  console.log('CC37_LIVE_PEER observed list='+box.children.some(row=>row.tagName==='UL')+' events='+String(f.events.length-before));
  assert(!box.children.some(row=>row.tagName==='UL'));assert.equal(f.events.length,before);
 } finally{await j.stop(scope);}
});

test('direct selected scene departure CC37 live node proof preserves genuinely absent/equal compact UID and unrelated parsed contradiction',async()=>{
 const base=switchDepartureMembers(),members=base.map(row=>row.id===departureSwitchB?{...row,labels:['fixture_b']}:row);
 for(const mode of ['absent','equal','other-node']){
  const opts={members,onSceneFacts:f=>{
   const live=f.root.hass.entities;
   if(mode==='absent'){delete live[departureSwitchA].unique_id;delete live[departureSwitchB].unique_id;}
   else{
    live[departureSwitchA].unique_id=base[0].metadataId;
    live[departureSwitchB].unique_id=mode==='equal'?base[1].metadataId:'1000000000.99-37-0-currentValue';
   }
  }};
  const x=await switchDepartureFixture(opts),{f,j,scope}=x;
  try{
   const before=f.events.length;await x.detail();const box=departureSection(x);
   assert(box.children.some(row=>row.tagName==='UL'),mode);
   assert.match(departureChoice(x,departureSwitchA,'required').result.textContent,/Gespeichert: Aus · beim Lesen gemeldet: Aus/);
   assert(!routeText(box).includes(departureSwitchB),mode);assert(!x.start());assert(scope.connection.connected);
   assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['api','GET','config/scene/config/fixture_scene_id']]);
  }finally{await j.stop(scope);}
 }
});
test('direct selected scene departure CC37 live node proof denies supplied malformed UID/accessor and a foreign light peer without reading it',async()=>{
 const base=switchDepartureMembers(),foreignLight='light.fixture_departure_peer';
 for(const mode of ['malformed','accessor','foreign-light','platform']){
  let touched=0;
  const members=base.map(row=>row.id===departureSwitchB?{...row,id:mode==='foreign-light'?foreignLight:row.id,labels:['fixture_b']}:row);
  const x=await switchDepartureFixture({members,onSceneFacts:f=>{
   const live=f.root.hass.entities[mode==='foreign-light'?foreignLight:departureSwitchB];
   if(mode==='accessor')Object.defineProperty(live,'unique_id',{configurable:true,enumerable:true,get(){touched++;return base[1].metadataId;}});
   else if(mode==='platform')Object.defineProperty(live,'platform',{configurable:true,enumerable:true,get(){touched++;return 'zwave_js';}});
   else live.unique_id=mode==='malformed'?'malformed private uid':'1000000000.41-37-1-currentValue';
  }}),{f,j,scope}=x;
  try{
   const before=f.events.length;await x.detail();const box=departureSection(x);
   if(mode==='platform'){
    // The existing owner withdraws the whole direct lease on this observed
    // platform descriptor contradiction, before any departure can mount.
    assert.equal(box,null);assert.equal(scope.connection.connected,false);
   }else{
    assert(box);assert(!box.children.some(row=>row.tagName==='UL'),mode);assert.match(routeText(box),/nicht belegbar/);
    assert(!routeText(box).includes('malformed private uid'));assert(scope.connection.connected);
   }
   assert.equal(touched,0,mode);assert(!x.start());
   assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['api','GET','config/scene/config/fixture_scene_id']]);
  }finally{await j.stop(scope);}
 }
});
test('direct selected scene departure CC37 live node proof leaves ordinary Hue-only subset when optional switch peer identity is ambiguous',async()=>{
 const base=switchDepartureMembers(),members=[...departureMembers(),...base.map(row=>row.id===departureSwitchB?{...row,labels:['fixture_b']}:row)];
 const x=await departureFixture({members,devicesOverride:[...departureDevices(),...switchDepartureDevices()],
  onSceneFacts:f=>{f.root.hass.entities[departureSwitchB].unique_id='ambiguous supplied uid';}}),{f,j,scope}=x;
 try{
  const before=f.events.length;await x.detail();const box=departureSection(x);
  assert(box.children.some(row=>row.tagName==='UL'));
  assert.match(routeText(box),/4 einzeln zugeordnete Hue-Leuchten von 6 direkt registrierten Leuchten geprüft/);
  assert.match(routeText(box),/0 Z-Wave-Binärschaltentitäten von 4 direkt registrierten Schaltentitäten geprüft/);
  assert(!routeText(box).includes(departureSwitchA));assert(x.start());assert(scope.connection.connected);
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['api','GET','config/scene/config/fixture_scene_id']]);
 }finally{await j.stop(scope);}
});


test('lane3 finite CC37 departure inherited compact peer UID is not genuine absence',async()=>{
 const base=switchDepartureMembers(),members=base.map(row=>row.id===departureSwitchB?{...row,labels:['fixture_b']}:row);
 const x=await switchDepartureFixture({members,onSceneFacts:f=>{
  const live=f.root.hass.entities[departureSwitchB];delete live.unique_id;
  Object.setPrototypeOf(live,{unique_id:'1000000000.41-37-1-currentValue'});
 }}),{j,f,scope}=x;
 try{
  const before=f.events.length;await x.detail();const box=departureSection(x);
  console.log('CC37_INHERITED_PEER list='+!!box?.children.some(row=>row.tagName==='UL')+' events='+String(f.events.length-before));
  assert(box);assert(!box.children.some(row=>row.tagName==='UL'));assert.equal(f.events.length,before+3);
 }finally{await j.stop(scope);}
});

test('direct W held selected rule read cannot send trace list or repaint after exact selected route departed',async()=>{
 let release;const gate=new Promise(ok=>release=ok);
 const j=await normalSettingsJourney({...directMetadataFlags,metadataReply:async req=>{if(req.type==='automation/config')await gate;return metadataCall(req);}}),{f,scope}=j;
 try{
  await j.selectZone(anchor);await j.menu('native-rules');const rule=routeButton(j.nativeHost,'Konfiguration prüfen'),prior=f.events.length;
  assert(rule&&!rule.hidden&&!rule.disabled);stockMetadataSubmit(rule);await waitForCount(f.events,prior+3);
  const oldMount=j.metadataMounts.at(-1);await j.menu('native-scenes');f.tick();release();await turn();await settle();
  assert(!rule.isConnected);assert.equal(oldMount.options.canReadSelectedFacts(summaryRequest(),()=>true),false);
  assert.deepEqual(plain(f.events.slice(prior)),['attest','auth/current_user',{type:'automation/config',entity_id:metadataRule}]);
  assert(!routeText(j.nativeHost).includes('Konfigurationsidentität beim Lesen bestätigt'));assert.equal(j.watch.pending.length,4);
 }finally{release();await j.stop(scope);}
});
test('direct W exact selected Brain graph and selected trace custody, no automatic metadata read or effect claim',async()=>{
 const j=await normalSettingsJourney(directMetadataFlags),{f,scope}=j;
 try{
  await j.selectZone(anchor);const before=f.events.length;await j.menu('native-brain');await turn();
  const entry=j.brainMounts[0];assert(entry&&entry.opts.selectionScopeCurrent(anchor));assert.equal(f.events.length,before);
  const opener=f.document.createElement('button');opener.dataset.brainKey=metadataRule;entry.view.append(opener);entry.opts.onEntityDetails(metadataRule,opener);
  const graph=routeButton(j.nativeHost,'Konfigurierten Regelpfad öffnen');assert(graph&&!graph.hidden&&!graph.disabled);assert.equal(f.events.length,before);
  stockMetadataSubmit(graph,{trusted:false});await turn();assert.equal(f.events.length,before);
  stockMetadataSubmit(graph);await waitForCount(entry.configured,1);await turn();
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',{type:'automation/config',entity_id:metadataRule},{type:'trace/list',domain:'automation',item_id:metadataKey}]);
  assert.deepEqual(entry.configured,[[anchor,metadataRule]]);assert.match(routeText(j.nativeHost),/Konfiguration allein belegt keine Ausführung/);
  const trace=j.nativeHost.querySelectorAll('button').find(button=>button.textContent.startsWith('Regelspur vom ')),prior=f.events.length;
  assert(trace&&!trace.hidden&&!trace.disabled);stockMetadataSubmit(trace);await waitForCount(f.events,prior+3);await turn();
  assert.deepEqual(plain(f.events.slice(prior)),['attest','auth/current_user',{type:'trace/get',domain:'automation',item_id:metadataKey,run_id:metadataRunId}]);
  // This deliberately incomplete trace body is neutral, never claimed as
  // an actual executed path or physical device effect.
  assert.equal(entry.runs.length,0);assert.equal(j.watch.pending.length,4);
 }finally{await j.stop(scope);}
});

test('direct W observed rule State id-only loss withdraws real Scene detail invitation without new wire or owner retirement',async()=>{
 const j=await normalSettingsJourney(directMetadataFlags),{f,scope}=j;
 try{
  await j.selectZone(anchor);await j.menu('native-rules');const button=routeButton(j.nativeHost,'Konfiguration prüfen'),before=f.events.length;
  assert(button&&!button.hidden&&!button.disabled);const raw=f.root.hass.states[metadataRule],publication=scope.readDirectStockPublication();
  // Prime the actual existing feed before changing only private identity,
  // so its initial always-dirty delivery cannot mask a stale invitation.
  f.tick();await turn();assert(button.isConnected&&!button.hidden&&!button.disabled);
  const withdrawnProjection=withoutReportedAutomationCurrent(publication,metadataRule);
  f.root.hass.states[metadataRule]={...raw,attributes:{...raw.attributes,id:'foreign'}};
  assert.deepEqual(plain(scope.readDirectStockPublication()),withdrawnProjection);f.tick();await turn();
  assert(scope.connection.connected&&publication.current());assert(!button.isConnected||button.hidden&&button.disabled);
  if(typeof button.onclick==='function')stockMetadataSubmit(button);await turn();assert.equal(f.events.length,before);
  f.root.hass.states[metadataRule]=raw;assert.deepEqual(plain(scope.readDirectStockPublication()),plain(publication));f.tick();await turn();
  const fresh=routeButton(j.nativeHost,'Konfiguration prüfen');assert(fresh&&!fresh.hidden&&!fresh.disabled);
  stockMetadataSubmit(fresh);await waitForCount(f.events,before+4);await turn();
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',{type:'automation/config',entity_id:metadataRule},{type:'trace/list',domain:'automation',item_id:metadataKey}]);
 }finally{await j.stop(scope);}
});
test('direct W observed rule State id-only loss withdraws real Brain graph invitation, stale opener cannot revive',async()=>{
 const j=await normalSettingsJourney(directMetadataFlags),{f,scope}=j;
 try{
  await j.selectZone(anchor);await j.menu('native-brain');await turn();
  const entry=j.brainMounts[0],opener=f.document.createElement('button');opener.dataset.brainKey=metadataRule;entry.view.append(opener);entry.opts.onEntityDetails(metadataRule,opener);
  const graph=routeButton(j.nativeHost,'Konfigurierten Regelpfad öffnen'),before=f.events.length,raw=f.root.hass.states[metadataRule];assert(graph&&!graph.hidden&&!graph.disabled);
  f.tick();await turn();assert(graph.isConnected&&!graph.hidden&&!graph.disabled);
  f.root.hass.states[metadataRule]={...raw,attributes:{...raw.attributes,id:'foreign'}};f.tick();await turn();
  assert(scope.connection.connected);assert(!graph.isConnected||graph.hidden&&graph.disabled);if(typeof graph.onclick==='function')stockMetadataSubmit(graph);await turn();assert.equal(f.events.length,before);
  f.root.hass.states[metadataRule]=raw;f.tick();await turn();if(typeof graph.onclick==='function')stockMetadataSubmit(graph);await turn();assert.equal(f.events.length,before);
  entry.opts.onEntityDetails(metadataRule,opener);const fresh=routeButton(j.nativeHost,'Konfigurierten Regelpfad öffnen');assert(fresh&&fresh!==graph&&!fresh.hidden&&!fresh.disabled);
  stockMetadataSubmit(fresh);await waitForCount(entry.configured,1);await turn();
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',{type:'automation/config',entity_id:metadataRule},{type:'trace/list',domain:'automation',item_id:metadataKey}]);
 }finally{await j.stop(scope);}
});

test('direct W observed rule State id-only loss retires accepted graph and historical trace of same exact owner without extra read',async()=>{
 // Reuse the exact existing finished literal-action trace fixture, not a
 // fabricated success or live device effect. Only the already-inert Brain
 // renderer records historical navigation; the real pure trace parser runs.
 const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/tests/stock_brain_trace_projection.test.cjs'),'utf8');
 const a=source.indexOf("const anchor='binary_sensor.room_a'"),b=source.indexOf('const waitConfig=',a);assert(a>=0&&b>a);
 const raw=new Function(source.slice(a,b)+'\nreturn {f:fixture(),entity,motion,guard,light,key,runId};')();
 const members=raw.f.publication.zones[0].members.map(member=>member.id===raw.entity?
  {id:member.id,platform:'automation',metadataId:raw.key,state:raw.f.state.state,attrs:raw.f.state.attributes}:
  {id:member.id,platform:'fixture',state:member.state,attrs:member.id===raw.motion?{device_class:'motion'}:{}});
 const j=await normalSettingsJourney({...directMetadataFlags,directMembers:members,metadataReply:req=>{
  if(req.type==='automation/config')return raw.f.facts.automationConfig;
  if(req.type==='trace/list')return raw.f.facts.traceList;
  if(req.type==='trace/get')return raw.f.trace;
  assert.fail('closed selected trace fixture');
 }}),{f,scope}=j;
 try{
  f.root.hass.states[raw.entity]=JSON.parse(JSON.stringify(raw.f.state));await j.selectZone(anchor);await j.menu('native-brain');await turn();
  const entry=j.brainMounts[0],opener=f.document.createElement('button');opener.dataset.brainKey=raw.entity;entry.view.append(opener);entry.opts.onEntityDetails(raw.entity,opener);
  const graph=routeButton(j.nativeHost,'Konfigurierten Regelpfad öffnen'),before=f.events.length;assert(graph&&!graph.hidden&&!graph.disabled);
  stockMetadataSubmit(graph);await waitForCount(entry.configured,1);await turn();
  assert.deepEqual(entry.configured,[[anchor,raw.entity]]);
  const trace=j.nativeHost.querySelectorAll('button').find(button=>button.textContent.startsWith('Regelspur vom '));assert(trace&&!trace.hidden&&!trace.disabled);
  stockMetadataSubmit(trace);await waitForCount(entry.runs,1);await turn();
  assert.deepEqual(entry.runs[0],[anchor,false,{input:raw.motion,rule:raw.entity,action_path:'action/0',started:raw.f.trace.timestamp.start,resolved_targets:[raw.light]}]);
  assert.match(routeText(j.nativeHost),/Historische Regelspur: erreichte Schritte, keine bestätigte Gerätewirkung/);
  assert(!routeText(j.nativeHost).includes('Never disclose private variables'));
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',{type:'automation/config',entity_id:raw.entity},{type:'trace/list',domain:'automation',item_id:raw.key},
   'attest','auth/current_user',{type:'trace/get',domain:'automation',item_id:raw.key,run_id:raw.runId}]);
  f.tick();await turn();const prior=f.events.length,clears=entry.cleared,original=f.root.hass.states[raw.entity],publication=scope.readDirectStockPublication();
  const withdrawnProjection=withoutReportedAutomationCurrent(publication,raw.entity);
  f.root.hass.states[raw.entity]={...original,attributes:{...original.attributes,id:'foreign'}};
  assert.deepEqual(plain(scope.readDirectStockPublication()),withdrawnProjection);f.tick();await turn();await settle();
  assert(entry.cleared>clears);assert.equal(entry.view.dataset.brainLevel,'zone');assert(!routeText(j.nativeHost).includes('Historische Regelspur: erreichte Schritte'));
  assert(scope.connection.connected&&publication.current());f.root.hass.states[raw.entity]=original;
  assert.deepEqual(plain(scope.readDirectStockPublication()),plain(publication));f.tick();await turn();
  assert.equal(entry.view.dataset.brainLevel,'zone');assert.equal(entry.runs.length,1);assert.equal(f.events.length,prior);
 }finally{await j.stop(scope);}
});

for(const kind of ['facts','trace'])test('direct selected metadata monotonic boundary crossed inside exact pre-send custody: '+kind,async()=>{
  const {f,watch,scope}=await metadataFixture();let now=1000,crossed=false;
  f.sandbox.performance={now:()=>now};
  try{
   const facts=kind==='trace'?await scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody):null;
   if(kind==='trace')assert(facts);
   const mark=f.events.length,cust=metadataClick(f),request=kind==='trace'?traceRequest(facts):summaryRequest();
   // Exact existing owner send closure: advance monotonic time only
   // while the first post-attestation selected send is evaluating its
   // synchronous physical custody. No timer task or stock reply motion.
   const guard=()=>{
    const stack=String(new Error().stack);
    if(!crossed&&f.events.length===mark+2&&stack.includes('at send (')&&!stack.includes('attestOwningActor')){crossed=true;now=13000;}
    return cust.custody.isCurrent();
   };
   const custody=Object.freeze({...cust.custody,isCurrent:guard});
   const read=kind==='trace'?scope.readDirectStockSelectedTrace:scope.readDirectStockSelectedFacts;
   assert.equal(await read(request,custody),null,kind);assert(crossed,kind+' exact pre-send guard crossed');
   assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user'],kind);
   assert.equal(scope.readDirectStockPublication()?.current(),true);assert.equal(watch.pending.length,4);
   const fresh=await scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody);assert(fresh,kind+' deliberate fresh succeeds');
   assert.deepEqual(plain(f.events.slice(mark+2)),['attest','auth/current_user',{type:'automation/config',entity_id:metadataRule},{type:'trace/list',domain:'automation',item_id:metadataKey}],kind);
  }finally{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
});

const selectedCamera='camera.fixture_camera';
const cameraSpec=(extra={})=>({id:selectedCamera,platform:'local_file',areaId:'x',state:'idle',attrs:{supported_features:2},...extra});
async function directCameraOwnerFixture({destroyResult=true,member=cameraSpec(),...flags}={}){
 const mounted=[],cameraModule={mountDirectStockCameraDetail(host,opts){
  assert(host.isConnected===true);const raw=opts.readCurrent();assert(raw&&opts.isCurrent());assert.equal(raw.entity,member.id);
  assert.equal(raw.anchor,anchor);assert.equal(raw.sample.entity_id,member.id);assert.equal(raw.registry.entity_id,member.id);
  assert.deepEqual(Object.keys(raw).sort(),['anchor','entity','lease','registry','sample']);
  const record={host,opts,snapshots:[],destroyed:0,syncs:0};
  function begin(){
   const controller=new AbortController(),signal=controller.signal;
   const args={path:'/api/camera_proxy/'+member.id,signal,method:'GET',redirect:'error',cache:'no-store',credentials:'same-origin'};
   const work=opts.fetchSnapshot(args);
   record.snapshots.push({signal,controller,work,settle:confirmed=>opts.onSnapshotSettled(Object.freeze({signal,confirmed}))});
   return true;
  }
  mounted.push(record);flags.onCameraMount?.(record);
  return Object.freeze({preview:begin,live(event,opener){return opts.allowLive({event,opener})===true&&begin();},
    sync(){record.syncs++;return opts.isCurrent();},
    destroy(){record.destroyed++;for(const row of record.snapshots)row.controller.abort();return destroyResult;}});
 }};
 const x=await directOwnerFixture({directCamera:true,directMembers:[member],cameraModule:flags.cameraModuleGate?flags.cameraModuleGate.then(()=>cameraModule):cameraModule,...flags});
 const scope=await finishDirectOwner(x.run(),x.watch);assert(scope);
 const parent=x.f.sandbox.E('section');parent.parent=x.f.document;
 const make=(request={})=>scope.mountDirectStockCamera({anchor,entity:member.id,name:member.id,isCurrent:()=>true,...request});
 const mount=async()=>{
  const life=make();assert(life);assert(Object.isFrozen(life));assert.deepEqual(Object.keys(life).sort(),['activate','dispose','node','sync']);
  assert.equal(life.node.isConnected,false);parent.append(life.node);assert.equal(life.activate(),true);await turn();return life;
 };
 const stop=async()=>{scope.retireDirectStock();await finishDirectOff(x.watch,4);x.f.assertPassive();};
 return {...x,scope,parent,make,mount,mounted,stop,member};
}
test('direct selected camera owner waits same exact terminal body receipt after locally confirmed disposal, never releases on false or foreign signal',async()=>{
 const x=await directCameraOwnerFixture(),{f,scope,mounted}=x;const mark=f.events.length;
 try{
  const detached=x.make();assert(detached&&!detached.node.isConnected);assert.equal(f.events.length,mark);assert.equal(mounted.length,0);
  assert.equal(detached.dispose(),true);
  const a=await x.mount();const first=mounted.at(-1),snap=first.snapshots[0];assert(await snap.work);
  assert.deepEqual(plain(f.events.slice(mark)),[['camera-snapshot','/api/camera_proxy/'+selectedCamera]]);
  assert.equal(a.dispose(),true);a.node.remove();assert.equal(first.destroyed,1);
  assert.equal(x.make(),null,'real local cleanup not physical terminal');
  first.opts.onSnapshotSettled(Object.freeze({signal:new AbortController().signal,confirmed:true}));assert.equal(x.make(),null);
  snap.settle(true);
  const b=await x.mount(),later=mounted.at(-1),next=later.snapshots[0];assert(await next.work);
  assert.equal(f.events.length,mark+2);
  snap.settle(true);assert.equal(b.dispose(),true);b.node.remove();assert.equal(x.make(),null,'old signal cannot release newer flight');
  next.settle(false);assert.equal(x.make(),null,'uncertain physical cancellation poisons this app camera lane');
  assert(scope.readDirectStockPublication()?.current());assert.equal(x.watch.pending.length,4);assert.equal(f.events.length,mark+2);
 }finally{await x.stop();}
});
test('direct selected camera owner exact fixed live capability and stream on trusted actual selected button only, no automatic live grant',async()=>{
 const x=await directCameraOwnerFixture(),{f,mounted}=x;const mark=f.events.length;
 try{
  const life=await x.mount(),record=mounted[0],initial=record.snapshots[0];assert(await initial.work);
  const button=life.node.children[1],event=(trusted=true,target=button)=>({isTrusted:trusted,currentTarget:target,eventPhase:2,type:'click',composedPath:()=>[button,life.node,x.parent,f.document]});
  button.onclick(event());assert.equal(record.snapshots.length,1);assert.equal(f.events.length,mark+1);
  initial.settle(true);assert.equal(button.hidden,false);
  button.onclick(event(false));button.onclick(event(true,life.node));assert.equal(record.snapshots.length,1);
  button.onclick(event());assert.equal(record.snapshots.length,2);
  const detail=record.snapshots[1];assert(await detail.work);
  assert.equal(await record.opts.readCapabilities({entity:selectedCamera,signal:detail.signal}),null,'no body settlement');
  assert.equal(await record.opts.requestStream({entity:selectedCamera,signal:detail.signal,format:'hls'}),null);
  detail.settle(true);
  assert.equal(await record.opts.readCapabilities({entity:selectedCamera,signal:initial.signal}),null);
  assert.equal(await record.opts.readCapabilities({entity:'camera.foreign',signal:detail.signal}),null);
  const caps=await record.opts.readCapabilities({entity:selectedCamera,signal:detail.signal});assert(caps);
  assert.equal(await record.opts.requestStream({entity:selectedCamera,format:'web_rtc',signal:detail.signal}),null);
  const grant=await record.opts.requestStream({entity:selectedCamera,format:'hls',signal:detail.signal});assert(grant);
  assert.equal(await record.opts.requestStream({entity:selectedCamera,format:'hls',signal:detail.signal}),null);
  assert.deepEqual(plain(f.events.slice(mark)),[['camera-snapshot','/api/camera_proxy/'+selectedCamera],['camera-snapshot','/api/camera_proxy/'+selectedCamera],
    {type:'camera/capabilities',entity_id:selectedCamera},{type:'camera/stream',entity_id:selectedCamera,format:'hls'}]);
  assert.equal(life.dispose(),true);
 }finally{await x.stop();}
});
test('direct selected camera owner direct exact effective HA area and own enabled device only, no read on foreign or shared',async()=>{
 const device='d'.repeat(32);
 for(const [member,flags,expected] of [
  [cameraSpec({areaId:'y'}),{directSecondZone:true},false],
  [cameraSpec({labels:['fixture','fixture_b']}),{directSecondZone:true},false],
  [cameraSpec({areaId:null}),{},false],
  [cameraSpec({areaId:null,deviceId:device}),{cameraDevices:[{id:device,area_id:'x',disabled_by:null,entry_type:null}]},true],
  [cameraSpec({areaId:null,deviceId:device}),{cameraDevices:[{id:device,area_id:'x',disabled_by:'user',entry_type:null}]},false],
  [cameraSpec({areaId:null,deviceId:device}),{cameraDevices:[{id:device,area_id:'x',disabled_by:null,entry_type:'service'}]},false],
  [cameraSpec({attrs:{supported_features:2,restored:true}}),{},false],
 ]){
  const x=await directCameraOwnerFixture({member,...flags});const mark=x.f.events.length;
  try{const life=x.make();assert.equal(!!life,expected,member.id+JSON.stringify(flags));if(life)assert.equal(life.dispose(),true);assert.equal(x.f.events.length,mark);}
  finally{await x.stop();}
 }
});
test('direct selected camera owner observed URL or local cleanup loss stays sticky across restored selected route; exact late settlement only',async()=>{
 for(const failure of ['url','cleanup']){
  const x=await directCameraOwnerFixture({destroyResult:failure!=='cleanup'}),{f,mounted}=x;
  try{
   const a=await x.mount(),record=mounted[0],snap=record.snapshots[0];await snap.work;
   const old=f.parent.location;
   if(failure==='url'){f.parent.location=new URL(origin+'/'+slug+'?modal=1');assert.equal(a.sync(),false);f.parent.location=old;assert.equal(a.sync(),false);}
   else assert.equal(a.dispose(),false);
   a.node.remove();assert.equal(x.make(),null);snap.settle(true);
   const fresh=x.make();assert.equal(!!fresh,failure==='url');if(fresh)assert(fresh.dispose());
  }finally{await x.stop();}
 }
});

test('direct selected camera owner held module import is inert after disposal and late acquired Response is retained for exact terminal cancellation',async()=>{
 let releaseModule,releaseResponse;
 const cameraModuleGate=new Promise(ok=>releaseModule=ok),heldResponse=new Promise(ok=>releaseResponse=ok);
 const x=await directCameraOwnerFixture({cameraModuleGate,cameraResponse:()=>heldResponse}),{f,mounted}=x;const mark=f.events.length;
 try{
  const a=x.make();x.parent.append(a.node);assert.equal(a.activate(),true);assert.equal(mounted.length,0);assert(a.dispose());a.node.remove();
  releaseModule();await turn();assert.equal(mounted.length,0);assert.equal(f.events.length,mark);
  const b=await x.mount(),record=mounted[0],snap=record.snapshots[0];assert.equal(f.events.length,mark+1);
  assert(b.dispose());b.node.remove();assert.equal(x.make(),null);
  const response=new Response(null);releaseResponse(response);assert.equal(await snap.work,response);
  assert.equal(x.make(),null);snap.settle(true);const fresh=x.make();assert(fresh);assert(fresh.dispose());
 }finally{releaseModule();releaseResponse(null);await x.stop();}
});
test('direct selected camera owner holds actual stock capability Promise until settlement after old disposal and denies unsupported native HLS invitation',async()=>{
 let release;const gate=new Promise(ok=>release=ok),x=await directCameraOwnerFixture({cameraReply:()=>gate}),{f,mounted}=x;
 try{
  const a=await x.mount(),record=mounted[0],still=record.snapshots[0];await still.work;still.settle(true);
  const button=a.node.children[1],event={isTrusted:true,currentTarget:button,eventPhase:2,type:'click',composedPath:()=>[button,a.node,x.parent,f.document]};
  button.onclick(event);const detail=record.snapshots[1];await detail.work;detail.settle(true);
  const mark=f.events.length,work=record.opts.readCapabilities({entity:selectedCamera,signal:detail.signal});assert.equal(f.events.length,mark+1);
  assert(a.dispose());a.node.remove();assert.equal(x.make(),null);release({frontend_stream_types:['hls'],two_way_audio:false});assert.equal(await work,null);
  assert.equal(await record.opts.requestStream({entity:selectedCamera,format:'hls',signal:detail.signal}),null);
  assert.equal(f.events.length,mark+1);const fresh=x.make();assert(fresh);assert(fresh.dispose());
 }finally{release(null);await x.stop();}
 const y=await directCameraOwnerFixture({cameraHls:false});
 try{const a=await y.mount(),record=y.mounted[0],still=record.snapshots[0];await still.work;still.settle(true);assert(a.node.children[1].hidden&&a.node.children[1].disabled);assert.equal(record.snapshots.length,1);assert(a.dispose());}finally{await y.stop();}
});
test('direct selected camera owner reentrant actual adapter constructor cannot falsely certify local destruction or attach a preview',async()=>{
 let life,observed=null;
 const x=await directCameraOwnerFixture({onCameraMount:()=>{observed=life.dispose();}}),mark=x.f.events.length;
 try{life=x.make();x.parent.append(life.node);assert(life.activate());await turn();assert.equal(observed,false);assert.equal(x.mounted[0].destroyed,1);
  assert.equal(x.mounted[0].snapshots.length,0);assert.equal(life.dispose(),false);assert.equal(x.make(),null);assert.equal(x.f.events.length,mark);
 }finally{await x.stop();}
});

for(const mode of ['duplicate','malformed'])test('direct selected camera owner same-signal terminal contract poison: '+mode,async()=>{
  const x=await directCameraOwnerFixture();const mark=x.f.events.length;
  try{
   const a=await x.mount(),record=x.mounted[0],snap=record.snapshots[0];assert(await snap.work instanceof Response);
   if(mode==='duplicate'){
    const repeated=await record.opts.fetchSnapshot({path:'/api/camera_proxy/'+selectedCamera,signal:snap.signal,method:'GET',redirect:'error',cache:'no-store',credentials:'same-origin'});
    assert.equal(repeated,null);
   }else record.opts.onSnapshotSettled(Object.freeze({signal:snap.signal,confirmed:true,foreign:'ambiguous'}));
   a.dispose();a.node.remove();snap.settle(true);assert.equal(x.make()===null,true,mode);assert.equal(x.f.events.length,mark+1);
  }finally{await x.stop();}
});
test('direct selected camera owner rejects substituted non-native stock Response without certifying terminal or touching raw body',async()=>{
 let bodyReads=0;const x=await directCameraOwnerFixture({cameraResponse:()=>({get body(){bodyReads++;return null;}})}),mark=x.f.events.length;
 try{const a=await x.mount(),record=x.mounted[0],snap=record.snapshots[0];assert.equal((await snap.work)===null,true);assert.equal(bodyReads,0);
  a.dispose();a.node.remove();snap.settle(true);assert.equal(x.make()===null,true);assert.equal(x.f.events.length,mark+1);
 }finally{await x.stop();}
});

const directEditorFlags={directRouteMount:true,directZoneEditor:true,directSecondZone:true,directMembers:[
 {id:'sensor.untagged',platform:'fixture',labels:[],state:'21',attrs:{friendly_name:'Untagged temperature'}},
 {id:'switch.other',platform:'fixture',labels:['fixture_b'],state:'off',attrs:{friendly_name:'Other zone'}},
 {id:'switch.shared',platform:'fixture',labels:['fixture','fixture_b'],state:'off',attrs:{friendly_name:'Shared switch'}},
 {id:'sensor.hidden',platform:'fixture',labels:[],state:'12',attrs:{friendly_name:'Hidden sensor'},hiddenBy:'user'}
 ]};
const editorNodes=node=>[node,...node.children.flatMap(editorNodes)];
test('direct label editor uses selected current HA label, searchable registered untagged and other-zone Original rows, no new read',async()=>{
 const j=await normalSettingsJourney(directEditorFlags),{f,scope}=j,before=f.events.length;
 assert.equal(scope.readDirectStockZoneAssignments(anchor,()=>true),null);
 await j.selectZone(anchor);await j.menu('native-editor');assert.equal(j.directSelection(),anchor);
 assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeEditor:{anchor}});
 const text=routeText(j.nativeHost);assert(text.includes('Zonenlabel in Home Assistant: fixture'));
 for(const name of ['Untagged temperature','Other zone','Shared switch','Dieser und weiteren Habitus-Zonen direkt zugeordnet'])assert(text.includes(name),name);
 assert(!text.includes('Hidden sensor'));assert.equal(f.events.length,before);
 const search=editorNodes(j.nativeHost).find(n=>n.tag==='input');assert(search);search.value='untagged';search.sourceEvents.get('input')();
 const buttons=j.nativeHost.querySelectorAll('button').filter(n=>n.textContent==='HA-Original · Labels verwalten');
 assert.equal(buttons.length,1);assert(buttons[0].attrs['aria-label'].includes('sensor.untagged'));
 assert.equal(f.events.length,before);await j.menu('native-zones');assert.equal(scope.readDirectStockZoneAssignments(anchor,()=>true),null);
 buttons[0].click({isTrusted:true,currentTarget:buttons[0]});await settle();assert.equal(f.events.length,before);
 await j.stop(scope);
});
test('direct label editor name-only change keeps selected title consistent with sidebar and search',async()=>{
 const j=await normalSettingsJourney(directEditorFlags),{f,scope}=j;
 try{
  const attrs=f.root.hass.states[anchor].attributes;attrs.friendly_name='Flur';
  await j.selectZone(anchor);await j.menu('native-editor');await turn();f.tick();
  const title=()=>editorNodes(j.nativeHost).find(n=>n.tag==='h3'&&n.textContent.includes('HA-Labelzuordnung'));
  const first=title();assert.equal(first.textContent,'Flur · HA-Labelzuordnung');
  const search=editorNodes(j.nativeHost).find(n=>n.tag==='input');
  search.value='untagged';search.sourceEvents.get('input')();search.focus();
  const button=()=>j.nativeHost.querySelectorAll('button').find(n=>n.attrs['aria-label']?.includes('sensor.untagged'));
  const original=button();assert(original);
  const before=f.events.length,count=j.historyRows.length;
  attrs.friendly_name='Fixture B';f.tick();await turn();
  const sidebar=j.zoneNavList.querySelectorAll('button').find(b=>b.dataset.zoneAnchor===anchor);
  const expected='Fixture B ('+anchor+')';
  assert.equal(sidebar.textContent,expected);
  assert.equal(title(),first);assert.equal(search.value,'untagged');assert.equal(f.document.activeElement,search);
  assert.equal(button(),original);assert(routeText(j.nativeHost).includes('Zonenlabel in Home Assistant: fixture'));
  assert.equal(j.directSelection(),anchor);assert.equal(j.historyRows.length,count);assert.equal(f.events.length,before);
  assert.equal(title().textContent,expected+' · HA-Labelzuordnung');
 }finally{await j.stop(scope);}
});
test('direct label editor name-only update cannot revive a withdrawn owner',async()=>{
 const j=await normalSettingsJourney(directEditorFlags),{f,scope}=j;
 try{
  const user=f.root.hass.user,attrs=f.root.hass.states[anchor].attributes;attrs.friendly_name='Flur';
  await j.selectZone(anchor);await j.menu('native-editor');await turn();f.tick();
  const first=editorNodes(j.nativeHost).find(n=>n.tag==='h3'&&n.textContent.includes('HA-Labelzuordnung'));
  assert.equal(first.textContent,'Flur · HA-Labelzuordnung');const before=f.events.length;
  f.root.hass.user={...user,is_admin:false};attrs.friendly_name='Fixture B';f.tick();await turn();
  assert(j.neutral());assert.equal(first.isConnected,false);assert.equal(scope.connection.connected,false);
  f.root.hass.user=user;attrs.friendly_name='Später';f.tick();await turn();
  assert(j.neutral());assert.equal(first.textContent,'Flur · HA-Labelzuordnung');assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});
test('direct label editor exact opaque offer, route, candidate identity and observed replacement sticky; no registry write',async()=>{
 for(const mode of ['clone','wrong anchor','wrong entity','row replaced','labels changed','state loss','new roster','route retired']){
  const j=await normalSettingsJourney(directEditorFlags),{f,scope}=j;await j.selectZone(anchor);await j.menu('native-editor');
  const data=scope.readDirectStockZoneAssignments(anchor,()=>true),offer=data.rows.find(row=>row.id==='sensor.untagged');
  assert(Object.isFrozen(data)&&Object.isFrozen(data.rows)&&Object.isFrozen(offer));
  assert.deepEqual(Object.keys(offer).sort(),['id','membership','name']);
  const button=j.nativeHost.querySelectorAll('button').find(n=>n.attrs['aria-label']?.includes('sensor.untagged'));assert(button);
  const old=f.root.hass.entities[offer.id],state=f.root.hass.states[offer.id],before=f.events.length;
  const ask=(argument=offer,a=anchor,e=offer.id)=>scope.openDirectStockAssignmentOriginal({anchor:a,entity:e,offer:argument,opener:button,event:{isTrusted:true,currentTarget:button},isCurrent:()=>true,onSettled(){}});
  if(mode==='row replaced')f.root.hass.entities[offer.id]={...old};
  if(mode==='labels changed')old.labels=['foreign'];
  if(mode==='state loss')delete f.root.hass.states[offer.id];
  if(mode==='new roster')assert(scope.readDirectStockZoneAssignments(anchor,()=>true));
  if(mode==='route retired')await j.menu('native-zones');
  assert.equal(await ask(mode==='clone'?{...offer}:offer,mode==='wrong anchor'?'binary_sensor.fixture_b':anchor,mode==='wrong entity'?entity:offer.id),'unavailable',mode);
  f.root.hass.entities[offer.id]=old;old.labels=[];f.root.hass.states[offer.id]=state;
  if(['row replaced','labels changed','state loss','new roster','route retired'].includes(mode))assert.equal(await ask(),'unavailable',mode);
  assert.equal(f.events.length,before,mode);await j.stop(scope);
 }
});
test('direct label editor genuine same-frame Original on untagged admitted registry entity, exactly one stock modal and focus, no mutation',async()=>{
 const j=await normalSettingsJourney(directEditorFlags),{f,scope}=j;await j.selectZone(anchor);await j.menu('native-editor');
 const entityId='sensor.untagged',before=f.events.length,dialogs=[],focus=[],base=origin+'/'+slug;
 const opener=j.nativeHost.querySelectorAll('button').find(n=>n.attrs['aria-label']?.includes(entityId));assert(opener);opener.focus=()=>focus.push('opener');
 f.parent.location=new URL(base);f.parent.history={state:null};f.sandbox.window.open=()=>assert.fail('never open another tab');
 let now=1000,serial=0,opened=false,modal=null;const timers=new Map(),setTimeoutLocal=(fn,ms)=>{const id=++serial;timers.set(id,{fn,at:now+ms});return id;},clearTimeoutLocal=id=>timers.delete(id);
 const advance=ms=>{const end=now+ms;while(true){const next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;const [id,t]=next;timers.delete(id);now=t.at;t.fn();}now=end;};
 class CE extends Event{constructor(type,options={}){super(type,options);this.detail=options.detail;}}
 f.parent.CustomEvent=CE;f.sandbox.window.focus=()=>focus.push('view');f.frame.focus=()=>focus.push('frame');
 const bound={_entityId:undefined,shadowRoot:{querySelector:q=>{assert.equal(q,'ha-adaptive-dialog[open]');return opened?{}:null;}}};
 f.root.shadowRoot.querySelector=selector=>{assert.equal(selector,'ha-more-info-dialog');return modal;};
 f.frame.dispatchEvent=event=>{assert.equal(event.type,'hass-more-info');assert.equal(event.detail.entityId,entityId);dialogs.push(entityId);f.parent.dispatchEvent(event);modal=bound;opened=true;bound._entityId=entityId;f.parent.location=new URL(base+'?more-info-entity-id='+entityId);f.parent.history.state={dialog:true};return true;};
 const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js'),'utf8'),a=source.indexOf('async function openAppOwnedOriginalHost('),b=source.indexOf('// New volume geometry',a);assert(a>=0&&b>a);
 const helper=vm.runInNewContext(source.slice(a,b)+';openAppOwnedOriginalHost',{URL,Date:{now:()=>now},setTimeout:setTimeoutLocal,clearTimeout:clearTimeoutLocal});
 const identity=directSourcePackageIdentity(source);
 const packageClass={loadedPackageIdentity(){return model.nativeBuild;},loadedAppPackageIdentity(){return identity.receipt;},openAppOwnedOriginalHost:helper};
 const customElements={get:tag=>{assert.equal(tag,'ps-zone-action');return packageClass;}},la=src.indexOf(' async function loadAppNativePanel('),lb=src.indexOf('\n }',la)+3;assert(la>=0&&lb>la);
 const load=vm.runInNewContext(src.slice(la,lb)+';loadAppNativePanel',{URL,nativeBase:origin+ingress,M:identity.model,customElements});
 f.sandbox.customElements=customElements;f.sandbox.loadAppNativePanel=(_,appOwned)=>load(()=>Promise.resolve(),appOwned);
 opener.click({isTrusted:false,currentTarget:opener});await settle();assert.equal(f.events.length,before);
 opener.click({isTrusted:true,currentTarget:opener});await settle();assert.deepEqual(dialogs,[entityId]);assert.deepEqual(f.events.slice(before),['attest','auth/current_user']);
 assert.equal(j.directSelection(),anchor);assert.equal(j.historyRows.at(-1).state.psNativeEditor.anchor,anchor);assert(opener.disabled);
 bound._entityId=undefined;const evt=new CE('dialog-closed',{detail:{dialog:'ha-more-info-dialog'}});evt.composedPath=()=>[bound];f.parent.dispatchEvent(evt);opened=false;f.parent.location=new URL(base);f.parent.history.state=null;f.parent.dispatchEvent(new Event('popstate'));advance(120);await settle();
 assert.deepEqual(focus,['view','frame','opener']);assert.equal(opener.disabled,false);assert.equal(timers.size,0);assert.equal(f.events.length,before+2);
 await j.stop(scope);
});
test('direct label editor registry event withdraws exact old offer and focus context, explicit same-zone fresh owner only',async()=>{
 const j=await normalSettingsJourney(directEditorFlags),{f,watch,scope}=j;await j.selectZone(anchor);await j.menu('native-editor');
 const roster=scope.readDirectStockZoneAssignments(anchor,()=>true),offer=roster.rows.find(row=>row.id==='sensor.untagged');
 const oldButton=j.nativeHost.querySelectorAll('button').find(n=>n.attrs['aria-label']?.includes(offer.id)),before=f.events.length;
 assert(oldButton);watch.pending[0].callback({});await j.clear();
 assert.equal(scope.connection.connected,false);assert(j.neutral());assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeEditor:{anchor}});
 oldButton.click({isTrusted:true,currentTarget:oldButton});await settle();assert.equal(f.events.length,before);
 j.retry();const fresh=await j.finish(true,4);await turn();assert(fresh?.connection.connected&&fresh!==scope);assert.equal(j.directSelection(),anchor);
 directJourneyExpected(f.events.slice(before));const current=fresh.readDirectStockZoneAssignments(anchor,()=>true),again=current.rows.find(row=>row.id===offer.id);assert(again&&again!==offer);
 const button=j.nativeHost.querySelectorAll('button').find(n=>n.attrs['aria-label']?.includes(offer.id)),n=f.events.length;
 assert.equal(await fresh.openDirectStockAssignmentOriginal({anchor,entity:offer.id,offer,opener:button,event:{isTrusted:true,currentTarget:button},isCurrent:()=>true,onSettled(){}}),'unavailable');
 assert.equal(f.events.length,n);await j.stop(fresh,4);
});
test('direct label editor menu is one genuine current route, historical Native menu unchanged and duplicate labels link absent',()=>{
 const a=src.indexOf(' const appScopedEditor='),b=src.indexOf(' let sceneEditorHandoff',a),c=src.indexOf(' function updateZoneEditorMenu('),d=src.indexOf(' function updateMaintenanceAttestation(',c);
 assert(a>=0&&b>a&&c>b&&d>c);
 const node=()=>({hidden:false,href:'',attrs:{},removeAttribute(k){delete this.attrs[k];if(k==='href')delete this.href;}}),zoneEditorMenuLink=node(),zoneLabelsMenuLink=node();
 const env={nativeFacade:{connection:{connected:true},user:{is_admin:true},panelContract:{mode:'stock',appDirect:true}},zoneEditorMenuLink,zoneLabelsMenuLink,ingressNative:true};
 vm.runInNewContext(src.slice(a,b)+src.slice(c,d),env);env.updateZoneEditorMenu();
 assert.equal(zoneEditorMenuLink.href,'#ps-native-editor');assert.equal(zoneEditorMenuLink.textContent,'Geräte und Labels verwalten');assert(zoneLabelsMenuLink.hidden&&!zoneLabelsMenuLink.href);
 env.nativeFacade={connection:{connected:true},user:{is_admin:true},panelContract:{mode:'native',legacy:true}};env.updateZoneEditorMenu();
 assert.equal(zoneEditorMenuLink.href,'#ps-native-editor');assert.equal(zoneEditorMenuLink.textContent,'Geräte verwalten');assert.equal(zoneLabelsMenuLink.hidden,false);assert.equal(zoneLabelsMenuLink.href,'#ps-native-editor');
});
const editorUidFlags=(saved='old_uid')=>({...directEditorFlags,directMembers:[...directEditorFlags.directMembers,
 {id:'switch.fixture_new',platform:'fixture',labels:[],state:'off',attrs:{friendly_name:'UID assignment candidate'},editorUid:saved}]});
test('direct label editor optional compact UID initial contradiction denied or exact saved UID admitted, compact id optional',async()=>{
 for(const idPresent of [true,false]){
  for(const sample of [{want:true},{editorLiveUID:'old_uid',want:true},{editorLiveUID:'replacement_uid',want:false},
      {editorLiveUID:null,want:false},{editorLiveUID:undefined,want:false},{editorLiveUID:'',want:false},{editorLiveUID:'bad\x01uid',want:false},
      {editorUIDAccessor:true,want:false},{editorLiveUID:'old_uid',saved:null,want:false},{saved:null,want:true}]){
   const {want,saved,...flags}=sample,opts={...editorUidFlags(Object.hasOwn(sample,'saved')?saved:'old_uid'),...flags,editorCompactId:idPresent};
   const j=await normalSettingsJourney(opts),{f,scope}=j,before=f.events.length;
   await j.selectZone(anchor);await j.menu('native-editor');
   const data=scope.readDirectStockZoneAssignments(anchor,()=>true),row=data?.rows.find(r=>r.id==='switch.fixture_new');
   assert.equal(!!row,want,JSON.stringify({idPresent,sample:Object.keys(sample),value:sample.editorLiveUID}));
   assert(scope.connection.connected);assert.equal(f.events.length,before);await j.stop(scope);
  }
 }
});
test('direct label editor retained offer optional compact UID in-place replacement or loss is sticky before any stock Original',async()=>{
 for(const idPresent of [true,false])for(const loss of ['replacement','absent','own-undefined']){
  const j=await normalSettingsJourney({...editorUidFlags(),editorCompactId:idPresent,editorLiveUID:'old_uid'}),{f,scope}=j;
  await j.selectZone(anchor);await j.menu('native-editor');
  const data=scope.readDirectStockZoneAssignments(anchor,()=>true),offer=data.rows.find(r=>r.id==='switch.fixture_new');assert(offer);
  const opener=j.nativeHost.querySelectorAll('button').find(n=>n.attrs['aria-label']?.includes(offer.id)),before=f.events.length;
  assert(opener);const live=f.root.hass.entities[offer.id];
  const ask=()=>scope.openDirectStockAssignmentOriginal({anchor,entity:offer.id,offer,opener,event:{isTrusted:true,currentTarget:opener},isCurrent:()=>true,onSettled(){}});
  if(loss==='replacement')live.unique_id='replacement_uid';else if(loss==='absent')delete live.unique_id;else live.unique_id=undefined;
  assert.equal(await ask(),'unavailable',idPresent+':'+loss);
  live.unique_id='old_uid';assert.equal(await ask(),'unavailable');
  assert(scope.connection.connected);assert.equal(f.events.length,before);
  const fresh=scope.readDirectStockZoneAssignments(anchor,()=>true).rows.find(row=>row.id===offer.id);assert(fresh&&fresh!==offer);
  assert.equal(await ask(),'unavailable');assert.equal(f.events.length,before);await j.stop(scope);
 }
});

function directCreationEvent(button,{trusted=true,currentTarget=button,phase=2,type='click',route=null}={}){
 const edges=[];for(let n=button;n;n=n.parentNode??n.host)edges.push(n);
 return {isTrusted:trusted,type,currentTarget,target:button,eventPhase:phase,composedPath:()=>route??edges};
}
async function directCreationFixture(kind,flags={}){
 const j=await normalSettingsJourney({directRouteMount:true,directSecondZone:true,...flags}),{f,scope}=j;
 f.parent.location.href=origin+'/'+slug;f.parent.history={state:null};
 f.document.defaultView.getComputedStyle=node=>({display:node.hidden?'none':'block',visibility:'visible'});
 if(flags.directSceneCapture){
  f.parentDoc.defaultView={getComputedStyle:node=>({display:node.cssHidden?'none':'block',visibility:node.cssInvisible?'hidden':'visible'})};
  for(const node of [f.panel,f.frame]){node.ownerDocument=f.parentDoc;node.hidden=false;node.getClientRects=()=>[{width:20,height:20}];}
 }
 const messages=[];
 f.parent.postMessage=function(message,targetOrigin){assert.equal(this,f.parent);messages.push([plain(message),targetOrigin]);if(flags.creationPostThrows)throw Error('parent navigation unavailable');};
 await j.selectZone(anchor);await j.menu(kind==='scene'?'native-scenes':'native-rules');
 const caption=kind==='scene'?'Szene in Home Assistant erstellen':'Automation in Home Assistant erstellen';
 const create=()=>routeButton(j.nativeHost,caption);
 return {j,f,scope,messages,create,kind,caption};
}
test('direct stock creation posts exactly one fixed same-parent navigation from each selected current route, no HA action',async()=>{
 for(const kind of ['scene','automation']){
  const {j,f,scope,messages,create}=await directCreationFixture(kind);
  try{
   assert.equal(j.directSelection(),anchor);const button=create();assert(button&&!button.hidden&&!button.disabled);
   const before=f.events.length,history=plain(j.historyRows),lease=scope.readDirectStockPublication().current;
   for(const event of [directCreationEvent(button,{trusted:false}),directCreationEvent(button,{currentTarget:{}}),
      directCreationEvent(button,{phase:0}),directCreationEvent(button,{type:'keydown'}),directCreationEvent(button,{route:[button]})]){
    button.click(event);assert.deepEqual(messages,[]);assert(!button.disabled);
   }
   button.click(directCreationEvent(button));button.click(directCreationEvent(button));assert(button.disabled);
   assert.deepEqual(messages,[[{type:'home-assistant/navigate',path:'/config/'+kind+'/edit/new'},origin]]);
   assert.equal(f.events.length,before);assert.deepEqual(plain(j.historyRows),history);assert.equal(scope.readDirectStockPublication().current,lease);
   assert.match(routeText(j.nativeHost),/Editor angefordert/);assert.match(routeText(j.nativeHost),/Zonenlabel.*fixture/);
  }finally{await j.stop(scope);}
 }
});
test('direct stock creation rejects stale physical owner, role, socket, origin and selected mount even if restored',async()=>{
 for(const why of ['actor','admin','socket','frame','parent-origin','parent-route','post-method','hidden','button-moved','parent-moved','selected-history']){
  const {j,f,scope,messages,create}=await directCreationFixture('scene');
  try{
   const button=create();assert(button,why);const before=f.events.length,owner=f.root.hass.user,socket=f.connection.socket,
    frame=f.frame.contentWindow,parentOrigin=f.parent.location.origin,parentRoute=f.parent.location.pathname,send=f.parent.postMessage,
    box=button.parentNode,chooser=box.parentNode,section=chooser.parentNode,history=f.sandbox.history.state;
   const foreign=f.document.createElement('div');f.document.body.append(foreign);
   if(why==='actor')f.root.hass.user={...owner,id:'c'.repeat(32)};
   if(why==='admin')f.root.hass.user={...owner,is_admin:false};
   if(why==='socket')f.connection.socket={readyState:1};
   if(why==='frame')f.frame.contentWindow={};
   if(why==='parent-origin')f.parent.location.origin='https://foreign.example.invalid';
   if(why==='parent-route')f.parent.location.pathname='/config/scene/dashboard';
   if(why==='post-method')f.parent.postMessage=()=>assert.fail('replacement sender');
   if(why==='hidden')chooser.hidden=true;
   if(why==='button-moved')foreign.append(button);
   if(why==='parent-moved')foreign.append(section);
   if(why==='selected-history')f.sandbox.history.state={psNativeRules:{anchor:BAnchor,section:'scenes'}};
   button.click(directCreationEvent(button));assert.deepEqual(messages,[],why);
   assert(button.disabled,why);
   f.root.hass.user=owner;f.connection.socket=socket;f.frame.contentWindow=frame;f.parent.location.origin=parentOrigin;
   f.parent.location.pathname=parentRoute;f.parent.postMessage=send;chooser.hidden=false;
   if(why==='button-moved')box.append(button);if(why==='parent-moved')j.nativeHost.append(section);
   f.sandbox.history.state=history;
   button.click(directCreationEvent(button));assert.deepEqual(messages,[],why+' restored');
   assert.equal(f.events.length,before,why);
  }finally{await j.stop(scope);}
 }
});
test('direct stock creation selected A/B/A retires old card; fresh explicit action only and partial roster neutral',async()=>{
 const {j,f,scope,messages,create}=await directCreationFixture('automation');
 try{
  const old=create();assert(old);const before=f.events.length;
  await j.selectZone(BAnchor);await j.menu('native-rules');const b=create();assert(b&&b!==old);
  await j.selectZone(anchor);await j.menu('native-rules');const fresh=create();assert(fresh&&fresh!==old&&fresh!==b);
  for(const stale of [old,b]){stale.click(directCreationEvent(stale));assert.deepEqual(messages,[]);}
  fresh.click(directCreationEvent(fresh));assert.deepEqual(messages,[[{type:'home-assistant/navigate',path:'/config/automation/edit/new'},origin]]);
  assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
 const partial=await directCreationFixture('scene',{directPartial:true});
 try{assert(!partial.scope.readDirectStockPublication().completeRoster);assert.equal(partial.create(),undefined);assert.deepEqual(partial.messages,[]);}
 finally{await partial.j.stop(partial.scope);}
});
test('direct stock creation removes old new-tab scene fallback only for appDirect and preserves old historical routes',()=>{
 const a=src.indexOf(' const sceneEditorHandoffAvailable='),b=src.indexOf(' function updateZoneEditorMenu(',a);assert(a>=0&&b>a);
 for(const [contract,available] of [[{mode:'stock',appDirect:true},false],[{mode:'stock'},true],
     [{mode:'native',legacy:true},true],[{mode:'native',legacy:false},false]]){
  const section={hidden:false},link={href:'',removeAttribute(name){delete this[name];}};
  const env={view:'native-scenes',nativeRulesSection:'scenes',nativeHost:{hidden:false},nativeLabelAdminAvailable:()=>true,
    nativeFacade:{panelContract:contract},sceneEditorHandoff:section,sceneEditorLink:link};
  vm.runInNewContext(src.slice(a,b)+'\nupdateSceneEditorHandoff()',env);
  assert.equal(section.hidden,!available);assert.equal(link.href,available?'/config/scene/dashboard':undefined);
 }
});

test('direct stock creation respects existing dirty/stock-dialog guard and unknown post is single-shot without a claimed open',async()=>{
 const good=await directCreationFixture('scene');
 try{
  const {j,f,scope,messages,create}=good,button=create(),before=f.events.length;assert(button);
  j.setDirty(true);button.click(directCreationEvent(button));assert.deepEqual(messages,[]);assert(!button.disabled);
  j.setDirty(false);f.parent.history.state={dialog:true};button.click(directCreationEvent(button));assert.deepEqual(messages,[]);assert(!button.disabled);
  f.parent.history.state=null;button.click(directCreationEvent(button));assert.equal(messages.length,1);assert.equal(f.events.length,before);
 }finally{await good.j.stop(good.scope);}
 const bad=await directCreationFixture('automation',{creationPostThrows:true});
 try{
  const {j,f,messages,create}=bad,button=create(),before=f.events.length;assert(button);
  button.click(directCreationEvent(button));button.click(directCreationEvent(button));assert.equal(messages.length,1);assert(button.disabled);
  assert.match(routeText(j.nativeHost),/Öffnen des Home-Assistant-Editors nicht bestätigt/);assert.equal(f.events.length,before);
 }finally{await bad.j.stop(bad.scope);}
});

const captureOff='light.fixture_capture_off',captureKelvin='light.fixture_capture_kelvin',captureXY='light.fixture_capture_xy';
const captureBaseAttrs=()=>({mode:'normal',dynamics:'none',supported_features:32,supported_color_modes:['brightness'],color_mode:'brightness',brightness:155});
const captureSpecs=()=>[
 {id:captureOff,registryId:'11'.repeat(16),deviceId:'21'.repeat(16),metadataId:'capture_off',platform:'hue',captureLeaf:true,state:'off',attrs:{...captureBaseAttrs(),friendly_name:'A Aus',color_mode:null,brightness:null}},
 {id:captureKelvin,registryId:'12'.repeat(16),deviceId:'22'.repeat(16),metadataId:'capture_kelvin',platform:'hue',captureLeaf:true,state:'on',
  attrs:{...captureBaseAttrs(),friendly_name:'B Kelvin',supported_color_modes:['xy','color_temp'],color_mode:'color_temp',min_color_temp_kelvin:2000,max_color_temp_kelvin:6500,color_temp_kelvin:4100}},
 {id:captureXY,registryId:'13'.repeat(16),deviceId:'23'.repeat(16),metadataId:'capture_xy',platform:'hue',captureLeaf:true,state:'on',
  attrs:{...captureBaseAttrs(),friendly_name:'C Farbe',supported_color_modes:['xy'],color_mode:'xy',xy_color:[.33,.44],supported_features:36,effect:'off'}}
];
const capturedValues=receipt=>Object.fromEntries(plain(receipt.rows).map(row=>[row.entity,row.state]));
async function localCaptureFixture(extra={}){
 const specs=extra.directMembers??captureSpecs(),devices=extra.directDevices??[...new Set(specs.map(row=>row.deviceId).filter(Boolean))].map(id=>physicalDevice(id));
 const x=await directCreationFixture('scene',{directSceneCapture:true,directMembers:specs,directDevices:devices,...extra});
 const capture=()=>routeButton(x.j.nativeHost,'So gefällt’s mir · Lichtzustände erfassen');
 return {...x,capture,open(){const button=capture();assert(button&&!button.disabled);button.click(directCreationEvent(button));},
  async mounted(n=1){await waitForCount(x.j.sceneCaptureMounts,n);return x.j.sceneCaptureMounts[n-1];}};
}
function captureDraftControls(m){
 const form=m.host.children.find(node=>node.tag==='fieldset'),draft=m.host.children.find(node=>node.tag==='details'),
  output=draft.children.find(node=>node.tag==='textarea'),copy=draft.children.find(node=>node.tag==='button'),
  checks=form.children.filter(node=>node.tag==='p').map(node=>node.children[0].children[0]);
 return {form,draft,output,copy,checks,open(){draft.open=true;draft.sourceEvents.get('toggle')({});},
  choose(n,value=true){checks[n].checked=value;form.sourceEvents.get('change')({});}};
}
test('selected stored light values distinguish edits after each deliberate scene disclosure with the same target and no extra wire',async()=>{
 const leaf={...captureSpecs()[1],sceneLeaf:true},scene={...metaSceneSpec(),attrs:{id:'fixture_scene_id',entity_id:[leaf.id]}};
 let target;
 const j=await normalSettingsJourney({directRouteMount:true,directSecondZone:true,directMetadataMount:true,directSceneActivation:true,
  directSceneDevices:[{id:leaf.deviceId,area_id:'x'}],directMembers:[scene,leaf],sceneMetadataReply:()=>({id:'fixture_scene_id',entities:{[leaf.id]:target}})});
 const {f,scope}=j;
 try{
  f.document.defaultView.getComputedStyle=node=>({display:node.hidden?'none':'block',visibility:'visible'});
  await j.selectZone(anchor);await j.menu('native-scenes');
  const text=()=>routeText(j.nativeHost),original=routeButton(j.nativeHost,'Original in Home Assistant'),button=routeButton(j.nativeHost,'Konfiguration prüfen');
  assert(original&&button);assert.doesNotMatch(text(),/Gespeichert:/);
  const read=async value=>{
   target=value;const mark=f.events.length;stockMetadataSubmit(button);assert.doesNotMatch(text(),/Gespeichert:/);
   await waitForCount(f.events,mark+3);await turn();
   assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',['api','GET','config/scene/config/fixture_scene_id']]);
   assert.equal(j.directSelection(),anchor);assert.equal(routeButton(j.nativeHost,'Original in Home Assistant'),original);
   assert.match(text(),/Keine Aussage zur Szenenausführung/);return text();
  };
  const first=await read({state:'on',color_mode:'color_temp',brightness:155,color_temp_kelvin:4100});
  const second=await read({state:'on',color_mode:'color_temp',brightness:80,color_temp_kelvin:2700});
  assert.notEqual(second,first);assert.match(first,/Gespeichert: B Kelvin.*61 % .*155\/255.*4100 K/);
  assert.match(second,/Gespeichert: B Kelvin.*31 % .*80\/255.*2700 K/);assert.doesNotMatch(second,/155\/255|4100 K/);
  assert.doesNotMatch(await read({state:'on'}),/\/255| K\b/);
  assert.match(await read({state:'on',brightness:80}),/80\/255/);
  const before=f.events.length;f.root.hass.user.is_admin=false;f.tick();await turn();
  assert.doesNotMatch(text(),/Gespeichert:|80\/255/);assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});
test('direct selected local scene capture exact owner snapshots current Hue individual states once, actual shared draft and stock creator retained without wire',async()=>{
 const x=await localCaptureFixture(),{j,f,scope,messages}=x;
 try{
  const before=f.events.length,timers=plain(f.timers()),history=plain(j.historyRows);
  assert(scope.readDirectStockPublication().completeRoster);assert.equal(j.sceneCaptureLoads.length,0);
  assert(x.create());const button=x.capture();assert(button);
  for(const event of [directCreationEvent(button,{trusted:false}),directCreationEvent(button,{currentTarget:{}}),
   directCreationEvent(button,{phase:0}),directCreationEvent(button,{type:'keydown'}),directCreationEvent(button,{route:[button]})])button.click(event);
  assert.equal(j.sceneCaptureLoads.length,0);
  x.open();const m=await x.mounted(),receipt=m.receipt,ui=captureDraftControls(m);
  assert(Object.isFrozen(receipt)&&Object.isFrozen(receipt.rows)&&receipt.rows.every(row=>Object.isFrozen(row)&&Object.isFrozen(row.state)));
  assert.deepEqual(capturedValues(receipt),{
   [captureOff]:{state:'off'},
   [captureKelvin]:{state:'on',color_mode:'color_temp',brightness:155,color_temp_kelvin:4100},
   [captureXY]:{state:'on',color_mode:'xy',brightness:155,xy_color:[.33,.44]}});
  assert.equal(receipt.declared,4);assert(!JSON.stringify(receipt).includes('unique_id')&&!JSON.stringify(receipt).includes('device_id')&&!JSON.stringify(receipt).includes('registryId'));
  assert(receipt.scopeCurrent());assert(ui.checks.every(check=>!check.checked));ui.open();assert.equal(ui.output.value,'');
  ui.choose(0);ui.choose(1);
  assert.deepEqual(JSON.parse(ui.output.value).entities,{[captureOff]:{state:'off'},[captureKelvin]:{state:'on',color_mode:'color_temp',brightness:155,color_temp_kelvin:4100}});
  assert.deepEqual(JSON.parse(ui.output.value).metadata,{[captureOff]:{entity_only:true},[captureKelvin]:{entity_only:true}});
  const old=ui.output.value,prior=f.root.hass.states[captureKelvin];
  f.root.hass.states[captureKelvin]={...prior,state:'off',attributes:{...prior.attributes,color_mode:null,brightness:null}};
  f.tick();assert(receipt.scopeCurrent());assert.equal(ui.output.value,old,'at-read draft is not silently rewritten by live State');
  x.open();const next=await x.mounted(2);assert.equal(receipt.scopeCurrent(),false);assert.equal(ui.output.value,'');
  assert.deepEqual(capturedValues(next.receipt)[captureKelvin],{state:'off'});
  assert.equal(f.events.length,before);assert.deepEqual(plain(f.timers()),timers);assert.deepEqual(plain(j.historyRows),history);
  assert.deepEqual(messages,[]);const create=x.create();create.click(directCreationEvent(create));
  assert.deepEqual(messages,[[{type:'home-assistant/navigate',path:'/config/scene/edit/new'},origin]]);assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});
// The separate genuine Core/stock-editor Save remains a future runtime
// test. This owner-source fixture uses actual Core's canonical Z-Wave
// primary UID and device identifier shape; never labels a generic light Hue.
const captureZWaveSpec=(node,cc,mode,state='on',attrs={})=>({id:'light.fixture_zwave_capture_'+node,
 registryId:(4000+node).toString(16).padStart(32,'0'),deviceId:(5000+node).toString(16).padStart(32,'0'),
 metadataId:'1234567890.'+node+'-'+cc+'-0-currentValue',platform:'zwave_js',captureZWaveLeaf:true,state,
 attrs:{friendly_name:'Z-Wave '+node,supported_features:mode==='onoff'?0:32,supported_color_modes:[mode],
  ...(state==='on'?{color_mode:mode,...(mode==='onoff'?{}:{brightness:155}),...(mode==='color_temp'?{min_color_temp_kelvin:2700,max_color_temp_kelvin:6500,color_temp_kelvin:4100}:{})}:{}),
  ...(state==='off'&&mode==='color_temp'?{min_color_temp_kelvin:2700,max_color_temp_kelvin:6500}:{}),...attrs}});
const captureZWaveDevice=(spec,node)=>({...physicalDevice(spec.deviceId),identifiers:[['zwave_js','1234567890-'+node]]});
test('direct selected local scene capture exact standard Z-Wave root primary light reports and existing Hue coexist in one no-write draft',async()=>{
 const zw=[captureZWaveSpec(41,37,'onoff','off'),captureZWaveSpec(42,38,'brightness'),captureZWaveSpec(43,38,'color_temp'),captureZWaveSpec(44,37,'onoff')],hue=captureSpecs()[0],
  unrelatedCover={...captureZWaveSpec(90,38,'brightness'),id:'cover.fixture_capture_unrelated_zwave',labels:['foreign']};
 const x=await localCaptureFixture({directMembers:[hue,...zw,unrelatedCover],directDevices:[physicalDevice(hue.deviceId),...zw.map((spec,i)=>captureZWaveDevice(spec,41+i)),captureZWaveDevice(unrelatedCover,90)]}),{j,f,scope}=x;
 try{
  const before=f.events.length,timers=plain(f.timers());x.open();const m=await x.mounted(),receipt=m.receipt,ui=captureDraftControls(m);
  assert.deepEqual(capturedValues(receipt),{[captureOff]:{state:'off'},[zw[0].id]:{state:'off'},[zw[1].id]:{state:'on',color_mode:'brightness',brightness:155},
   [zw[2].id]:{state:'on',color_mode:'color_temp',brightness:155,color_temp_kelvin:4100},[zw[3].id]:{state:'on',color_mode:'onoff'}});
  assert(!JSON.stringify(receipt).includes('1234567890.')&&!JSON.stringify(receipt).includes('unique_id'));
  assert(!JSON.stringify(scope.readDirectStockPublication()).includes('1234567890.')&&!JSON.stringify(scope.readDirectStockPublication()).includes('unique_id'));
  ui.open();for(let i=0;i<ui.checks.length;i++)ui.choose(i);assert.deepEqual(JSON.parse(ui.output.value).entities,capturedValues(receipt));
  assert(receipt.scopeCurrent());assert.deepEqual(plain(f.timers()),timers);assert.equal(f.events.length,before);
  assert(x.create());assert(scope.connection.connected);f.assertPassive();
  const dim=zw[1],row=f.root.hass.states[dim.id],device=f.root.hass.devices[dim.deviceId],oldIds=device.identifiers;
  const original=ui.output.value;f.root.hass.states[dim.id]={...row,attributes:{...row.attributes,brightness:30}};f.tick();
  assert(receipt.scopeCurrent());assert.equal(ui.output.value,original,'deliberate snapshot never rewrites after later report');
  device.identifiers=[['zwave_js','1234567890-99']];f.tick();assert.equal(receipt.scopeCurrent(),false);assert.equal(ui.output.value,'');
  device.identifiers=oldIds;f.tick();assert.equal(receipt.scopeCurrent(),false,'restored prior physical identity cannot revive receipt');assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});
test('direct selected local scene capture denies ambiguous or unsupported Z-Wave and generic light without expanding Hue proof',async()=>{
 const good=captureZWaveSpec(41,38,'brightness'),hue=captureSpecs()[0];
 const wrong=[
  [42,{metadataId:'1234567890.42-38-0-targetValue'}],
  [43,{metadataId:'1234567890.43-38-1-currentValue'}],
  [44,{attrs:{...captureZWaveSpec(44,38,'brightness').attrs,supported_color_modes:['brightness','color_temp']}}],
  [45,{attrs:{...captureZWaveSpec(45,38,'brightness').attrs,supported_features:36,effect:'off'}}],
  [46,{attrs:{...captureZWaveSpec(46,38,'brightness').attrs,entity_id:[captureOff]}}],
  [47,{labels:['fixture','fixture_b']}],
  [48,{attrs:{...captureZWaveSpec(48,38,'brightness').attrs,assumed_state:true}}],
  [49,{platform:'mqtt'}],
  [50,{}],
  [51,{}],
  [52,{}],
  [53,{attrs:{...captureZWaveSpec(53,38,'brightness').attrs,brightness:null}}],
  [54,{attrs:{...captureZWaveSpec(54,38,'brightness').attrs,supported_color_modes:['hs'],color_mode:'hs'}}],
  [55,{}],[56,{entityCategory:'diagnostic'}],[57,{omitEntityCategory:true}],
  [58,{attrs:{...captureZWaveSpec(58,38,'color_temp').attrs,color_temp_kelvin:null}}],
  [59,{metadataId:'1234567890.59-37-0-currentValue'}],[60,{}],
 ].map(([node,extra])=>({...captureZWaveSpec(node,38,'brightness'),...extra}));
 const sameNode={...captureZWaveSpec(80,37,'onoff'),id:'switch.fixture_zwave_capture_peer',metadataId:'1234567890.50-37-1-currentValue'},
  sameDevice={...captureZWaveSpec(81,37,'onoff'),id:'switch.fixture_capture_device_peer',platform:'fixture',deviceId:wrong.find(row=>row.id.endsWith('_51')).deviceId},
  sameCover={...captureZWaveSpec(82,38,'brightness'),id:'cover.fixture_capture_node_peer',metadataId:'1234567890.55-38-1-currentValue',labels:['foreign']};
 const devices=[captureZWaveDevice(good,41),physicalDevice(hue.deviceId),...wrong.map((row,i)=>captureZWaveDevice(row,42+i)),captureZWaveDevice(sameNode,80),captureZWaveDevice(sameCover,82)];
 devices.find(row=>row.id===wrong.find(row=>row.id.endsWith('_52')).deviceId).identifiers=[['zwave_js','1234567890-52-g1']];
 delete devices.find(row=>row.id===wrong.find(row=>row.id.endsWith('_60')).deviceId).identifiers;
 const x=await localCaptureFixture({directMembers:[hue,good,...wrong,sameNode,sameDevice,sameCover],directDevices:devices}),{j,f,scope}=x;
 try{const before=f.events.length;delete f.root.hass.entities[wrong.find(row=>row.id.endsWith('_56')).id].entity_category;
  x.open();const m=await x.mounted();assert.deepEqual(Object.keys(capturedValues(m.receipt)).sort(),[captureOff,good.id].sort());
  assert(m.receipt.scopeCurrent());assert.equal(f.events.length,before);f.assertPassive();
  const live=f.root.hass.entities[good.id];live.unique_id='1234567890.61-38-0-currentValue';f.tick();assert.equal(m.receipt.scopeCurrent(),false);delete live.unique_id;f.tick();assert.equal(m.receipt.scopeCurrent(),false);
  x.open();const next=await x.mounted(2);assert(next.receipt.scopeCurrent());
  const newPeer='cover.'+'x'.repeat(193);f.root.hass.entities[newPeer]={entity_id:newPeer,platform:'fixture',labels:['foreign'],device_id:good.deviceId};
  f.tick();assert.equal(next.receipt.scopeCurrent(),false,'new non-admissible compact foreign actuator peer invalidates before registry delivery');delete f.root.hass.entities[newPeer];f.tick();assert.equal(next.receipt.scopeCurrent(),false);assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});
test('direct selected local scene capture excludes unsupported peers, shared or malformed and unavailable State, never broadens or silently truncates',async()=>{
 const specs=captureSpecs(),off=specs[0],kelvin=specs[1],xy=specs[2];
 const peer={...kelvin,id:'light.fixture_gradient_peer',registryId:'14'.repeat(16),metadataId:'gradient_peer',translationKey:'gradient_segment',labels:['fixture_b']};
 const group={...xy,id:'light.fixture_group',registryId:'15'.repeat(16),deviceId:'25'.repeat(16),metadataId:'group',translationKey:'hue_group',attrs:{...xy.attrs,entity_id:[captureOff]}};
 const bad=[
  peer,group,
  {...off,id:'light.fixture_shared_capture',registryId:'16'.repeat(16),deviceId:'26'.repeat(16),metadataId:'shared_capture',labels:['fixture','fixture_b']},
  {...off,id:'light.fixture_generic_capture',registryId:'17'.repeat(16),deviceId:'27'.repeat(16),metadataId:'generic_capture',platform:'mqtt'},
  {...xy,id:'light.fixture_active_effect',registryId:'18'.repeat(16),deviceId:'28'.repeat(16),metadataId:'active_effect',attrs:{...xy.attrs,effect:'party'}},
  {...off,id:'light.fixture_streaming_mode',registryId:'19'.repeat(16),deviceId:'29'.repeat(16),metadataId:'streaming_mode',attrs:{...off.attrs,mode:'streaming'}},
  {...off,id:'light.fixture_unavailable_capture',registryId:'1a'.repeat(16),deviceId:'2a'.repeat(16),metadataId:'unavailable_capture',state:'unavailable'},
  {...xy,id:'light.fixture_bad_color',registryId:'1b'.repeat(16),deviceId:'2b'.repeat(16),metadataId:'bad_color',attrs:{...xy.attrs,xy_color:[.9,.9]}},
  {...off,id:'light.fixture_hidden_capture',registryId:'1c'.repeat(16),deviceId:'2c'.repeat(16),metadataId:'hidden_capture',hiddenBy:'user'}
 ];
 const x=await localCaptureFixture({directMembers:[...specs,...bad]}),{j,f,scope}=x;
 try{
  const before=f.events.length;x.open();const m=await x.mounted();
  assert.deepEqual(Object.keys(capturedValues(m.receipt)).sort(),[captureOff,captureXY].sort());
  assert.equal(m.receipt.scopeCurrent(),true);assert.equal(f.events.length,before);
  assert.equal(m.receipt.declared,4+bad.filter(row=>row.labels?.includes('fixture')||!row.labels).length);
 }finally{await j.stop(scope);}
 const over=await localCaptureFixture({directMembers:Array.from({length:129},(_,i)=>({...off,id:'light.capture_limit_'+i,
  registryId:(1000+i).toString(16).padStart(32,'0'),deviceId:(2000+i).toString(16).padStart(32,'0'),metadataId:'limit_'+i,attrs:{...off.attrs,friendly_name:'Limit '+i}}))});
 try{const before=over.f.events.length;over.open();await turn();assert.equal(over.j.sceneCaptureLoads.length,0);assert.equal(over.j.sceneCaptureMounts.length,0);assert.equal(over.f.events.length,before);}
 finally{await over.j.stop(over.scope);}
});
test('direct selected local scene capture observes exact selected owner and identity/capability loss, denies stale receipt after restore and no extra wire',async()=>{
 for(const why of ['uid','mode','capability','peer','physical-aba','role','label','state']){
  const x=await localCaptureFixture(),{j,f,scope}=x;
  try{
   const before=f.events.length;x.open();const m=await x.mounted(),receipt=m.receipt,ui=captureDraftControls(m);ui.open();ui.choose(0);assert(ui.output.value,why);
   const live=f.root.hass.entities[captureKelvin],sample=f.root.hass.states[captureKelvin],usr=f.root.hass.user,button=x.capture(),box=button.parentNode;
   let restore=()=>{};
   if(why==='uid'){live.unique_id='wrong';restore=()=>{delete live.unique_id;};}
   if(why==='mode'){sample.attributes.dynamics='dynamic_palette';restore=()=>{sample.attributes.dynamics='none';};}
   if(why==='capability'){sample.attributes.supported_features=0;restore=()=>{sample.attributes.supported_features=32;};}
   if(why==='peer'){
    f.root.hass.entities['light.foreign'].device_id='22'.repeat(16);restore=()=>{delete f.root.hass.entities['light.foreign'].device_id;};
   }
   if(why==='physical-aba'){const hostile=f.document.createElement('div');f.document.body.append(hostile);hostile.append(button);box.insertBefore(button,box.children[0]);}
   if(why==='role'){f.root.hass.user={...usr,is_admin:false};restore=()=>{f.root.hass.user=usr;};}
   if(why==='label'){const labels=live.labels;live.labels=['fixture_b'];restore=()=>{live.labels=labels;};}
   if(why==='state'){sample.state='unavailable';restore=()=>{sample.state='on';};}
   f.tick();assert.equal(receipt.scopeCurrent(),false,why);assert.equal(ui.output.value,'',why);
   restore();f.tick();assert.equal(receipt.scopeCurrent(),false,why+' restored');
   assert.equal(f.events.length,before,why);
   if(['uid','mode','capability','peer','state'].includes(why)&&scope.connection.connected&&x.capture()&&!x.capture().disabled){
    x.open();const fresh=await x.mounted(2);assert(fresh.receipt!==receipt);assert(fresh.receipt.scopeCurrent());
   }
  }finally{await j.stop(scope);}
 }
});
test('direct selected local scene capture rejects foreign custody and late renderer across A-B-A, partial/other routes neutral',async()=>{
 let release;const gate=new Promise(resolve=>{release=resolve;}),x=await localCaptureFixture({sceneCaptureGate:gate}),{j,f,scope}=x;
 try{
  const before=f.events.length,button=x.capture(),forged=f.document.createElement('button');f.document.body.append(forged);
  const event=directCreationEvent(forged);
  assert.equal(scope.captureDirectStockSceneSnapshot(Object.freeze({anchor}),Object.freeze({opener:forged,event,isCurrent:()=>true,receiptCurrent:()=>true})),null);
  assert.equal(j.sceneCaptureLoads.length,0);x.open();assert.equal(j.sceneCaptureLoads.length,1);
  await j.selectZone(BAnchor);await j.menu('native-scenes');await j.selectZone(anchor);await j.menu('native-scenes');
  const current=x.capture();assert(current&&current!==button);
  release();await turn();await settle();assert.equal(j.sceneCaptureMounts.length,0);
  button.click(directCreationEvent(button));assert.equal(j.sceneCaptureLoads.length,1);
  current.click(directCreationEvent(current));const m=await x.mounted();assert(m.receipt.scopeCurrent());assert.equal(j.sceneCaptureLoads.length,2);
  assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
 const partial=await localCaptureFixture({directPartial:true});
 try{assert.equal(partial.capture(),undefined);assert.equal(partial.j.sceneCaptureLoads.length,0);}finally{await partial.j.stop(partial.scope);}
 const rules=await directCreationFixture('automation',{directSceneCapture:true,directMembers:captureSpecs(),directDevices:captureSpecs().map(row=>physicalDevice(row.deviceId))});
 try{assert.equal(routeButton(rules.j.nativeHost,'So gefällt’s mir · Lichtzustände erfassen'),undefined);assert.equal(rules.j.sceneCaptureLoads.length,0);}finally{await rules.j.stop(rules.scope);}
});

const directStyxFlags={directRouteMount:true,directStyxMount:true,directSecondZone:true,directMembers:[
 {id:'sensor.fixture_styx_temperature',platform:'template',state:'18.75',attrs:{device_class:'temperature',unit_of_measurement:'°C'}}
]};
function styxForm(mount){
 const local=mount.parent.children[0],form=local.children[0],outcome=local.children[1];
 assert.equal(form.tagName,'FORM');const input=form.children[1],submit=form.children[4];
 const preset=caption=>form.querySelectorAll('button').find(b=>b.textContent===caption);
 const event=(extra={})=>({isTrusted:true,type:'submit',currentTarget:form,target:form,submitter:submit,eventPhase:2,defaultPrevented:false,
  composedPath:()=>[form,local,mount.parent],preventDefault(){this.defaultPrevented=true;},...extra});
 const ask=async caption=>{const b=preset(caption);assert(b);b.onclick({isTrusted:true,currentTarget:b});assert(input.value.includes('„'));const ev=event();form.onsubmit(ev);await turn();return ev;};
 const edit=()=>{const b=outcome.querySelectorAll('button').find(node=>node.textContent==='Neue Frage');assert(b);b.onclick();};
 return {local,form,outcome,input,submit,preset,event,ask,edit};
}
async function styxChoose(j,text){
 const button=routeButton(j.nativeHost,text);assert(button&&typeof button.click==='function'&&!button.disabled&&!button.hidden);
 button.click({isTrusted:true,currentTarget:button});const work=j.pending();if(work)await work;
}
test('direct selected Styx route is deliberate chooser then real shared typed form temperature lux presence with no HA/provider wire',async()=>{
 const j=await normalSettingsJourney(directStyxFlags),{f,scope}=j,mark=f.events.length;
 try{
  await j.menu('native-styx');assert.equal(j.directSelection(),null);assert.equal(j.styxMounts.length,0);assert.equal(f.events.length,mark);
  assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeStyx:{anchor:null}});
  // Actual current zone row label from the existing stock projection.
  const first=scope.readDirectStockPublication().zones.find(zone=>zone.id===anchor);
  const choice=routeButton(j.nativeHost,model.zoneNavigationName(first.name)||anchor);assert(choice);
  await styxChoose(j,choice.textContent);assert.equal(j.directSelection(),anchor);assert.equal(j.styxMounts.length,1);
  assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeStyx:{anchor}});
  const form=styxForm(j.styxMounts[0]);
  await form.ask('Temperatur');assert.match(routeText(form.outcome),/18,75 °C/);assert.match(routeText(form.outcome),/Kein Geräteauftrag/);assert(form.form.hidden);
  form.edit();await form.ask('Lux');assert.match(routeText(form.outcome),/Kein eindeutiger aktueller Messwert/);
  form.edit();await form.ask('Präsenzsignal');assert.match(routeText(form.outcome),/Präsenzsignal war beim Lesen aktiv/);assert.match(routeText(form.outcome),/kein sicherer Nachweis über Personen/);
  form.edit();form.preset('Temperatur').onclick({isTrusted:true,currentTarget:form.preset('Temperatur')});
  form.input.value+=' bitte';form.input.oninput();form.form.onsubmit(form.event());await turn();
  assert.equal(form.outcome.children.length,0);assert(form.input.reported);assert.equal(f.events.length,mark);assert.equal(j.watch.pending.length,4);
 }finally{await j.stop(scope);}
});
test('direct selected Styx route retains exact admitted anchor on sidebar and Back Forward, disposes old form and rechooses without owner reread',async()=>{
 const j=await normalSettingsJourney(directStyxFlags),{f,scope}=j,mark=f.events.length,lease=scope.readDirectStockPublication().current;
 try{
  await j.selectZone(anchor);await j.menu('native-styx');assert.equal(j.directSelection(),anchor);
  const old=j.styxMounts.at(-1),form=styxForm(old);
  await form.ask('Temperatur');assert.match(routeText(form.outcome),/18,75 °C/);
  await j.pop(-1);assert.equal(f.sandbox.view,'native-zones');assert.equal(j.directSelection(),anchor);assert(!form.local.isConnected);
  assert.equal(old.options.typed.read(Object.freeze({anchor,kind:'temperature'}),Object.freeze({preset:form.preset('Temperatur'),submitter:form.submit,event:form.event({defaultPrevented:true}),isCurrent:()=>true})),null);
  await j.pop(1);assert.equal(f.sandbox.view,'native-styx');assert.equal(j.directSelection(),anchor);assert(j.styxMounts.at(-1)!==old);
  assert.equal(scope.readDirectStockPublication().current,lease);
  await styxChoose(j,'Andere Habitus-Zone wählen');assert.equal(j.directSelection(),null);
  const B=scope.readDirectStockPublication().zones.find(zone=>zone.id===BAnchor);
  await styxChoose(j,model.zoneNavigationName(B.name)||BAnchor);assert.equal(j.directSelection(),BAnchor);
  assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeStyx:{anchor:BAnchor}});
  await j.pop(-1);assert.equal(j.directSelection(),null);await j.pop(1);assert.equal(j.directSelection(),BAnchor);
  const b=styxForm(j.styxMounts.at(-1));await b.ask('Temperatur');assert.match(routeText(b.outcome),/Kein eindeutiger aktueller Messwert/);
  assert.equal(f.events.length,mark);assert.equal(j.watch.pending.length,4);
 }finally{await j.stop(scope);}
});
test('direct selected Styx owner typed gate denies untrusted hidden foreign wrong preset and observed transient custody without any wire',async()=>{
 const j=await normalSettingsJourney(directStyxFlags),{f,scope}=j,mark=f.events.length;
 try{
  await j.selectZone(anchor);await j.menu('native-styx');const m=j.styxMounts.at(-1),form=styxForm(m),preset=form.preset('Temperatur');
  const request=Object.freeze({anchor,kind:'temperature'}),read=m.options.typed.read;
  const custody=(extra={})=>Object.freeze({preset,submitter:form.submit,event:form.event({defaultPrevented:true}),isCurrent:()=>true,...extra});
  for(const candidate of [custody({event:form.event({isTrusted:false,defaultPrevented:true})}),custody({event:form.event()}),
   custody({event:form.event({currentTarget:form.local,defaultPrevented:true})}),custody({preset:form.preset('Lux')})])assert.equal(read(request,candidate),null);
  assert.equal(read(Object.freeze({anchor:BAnchor,kind:'temperature'}),custody()),null);
  const foreign=f.document.createElement('button');foreign.type='button';foreign.textContent='Temperatur';f.document.body.append(foreign);
  assert.equal(read(request,custody({preset:foreign})),null);foreign.remove();
  form.form.hidden=true;assert.equal(read(request,custody()),null);form.form.hidden=false;
  let checks=0;assert.equal(read(request,custody({isCurrent:()=>++checks!==2})),null);assert(checks>=2);
  const ev=await form.ask('Temperatur');assert.match(routeText(form.outcome),/18,75 °C/);
  form.edit();assert.equal(read(request,custody({event:ev})),null);
  assert.equal(f.events.length,mark);
  f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));f.document.hidden=false;
  assert.equal(read(request,custody()),null);assert.equal(f.events.length,mark);
 }finally{await j.stop(scope);}
});
test('direct selected Styx humidity reuses same physical owner and typed publication, with trusted visible preset and no HA/provider wire',async()=>{
 const id='sensor.fixture_styx_humidity',j=await normalSettingsJourney({...directStyxFlags,directMembers:[...directStyxFlags.directMembers,
  {id,platform:'template',state:'42.5',attrs:{device_class:'humidity',unit_of_measurement:'%'}}]}),{f,scope}=j,mark=f.events.length;
 try{
  await j.selectZone(anchor);await j.menu('native-styx');const m=j.styxMounts.at(-1),form=styxForm(m),preset=form.preset('Luftfeuchtigkeit');assert(preset);
  const request=Object.freeze({anchor,kind:'humidity'}),read=m.options.typed.read;
  const custody=(extra={})=>Object.freeze({preset,submitter:form.submit,event:form.event({defaultPrevented:true}),isCurrent:()=>true,...extra});
  assert.equal(read(request,custody({preset:form.preset('Temperatur')})),null);
  assert.equal(read(Object.freeze({anchor:BAnchor,kind:'humidity'}),custody()),null);
  assert.equal(read(request,custody({event:form.event({isTrusted:false,defaultPrevented:true})})),null);
  const event=await form.ask('Luftfeuchtigkeit');assert.match(routeText(form.outcome),/Luftfeuchtigkeit 42,5 %/);assert.equal(f.events.length,mark);
  form.edit();assert.equal(read(request,custody({event})),null);
  f.root.hass.states[id].state='0';f.tick();await turn();await form.ask('Luftfeuchtigkeit');assert.match(routeText(form.outcome),/Luftfeuchtigkeit 0 %/);
  form.edit();f.root.hass.states[id].state='100.000000000000001';f.tick();await turn();await form.ask('Luftfeuchtigkeit');
  assert.match(routeText(form.outcome),/Kein eindeutiger aktueller Messwert/);assert.doesNotMatch(routeText(form.outcome),/100[,\.]0/);
  await j.menu('native-zones');assert.equal(read(request,custody()),null);assert.equal(f.events.length,mark);assert.equal(j.watch.pending.length,4);
 }finally{await j.stop(scope);}
});
test('direct selected Styx Settings return rejects changed anchor, no history-only owner remint or second login',async()=>{
 const j=await normalSettingsJourney(directStyxFlags),{f,scope}=j;
 await j.selectZone(anchor);await j.menu('native-styx');const mark=f.events.length,old=scope.readDirectStockPublication();
 await j.menu('config');await j.clear();assert.equal(old.current(),false);assert.equal(f.events.length,mark);
 j.historyRows.at(-2).state={psNativeStyx:{anchor:BAnchor}};
 await j.pop(-1);assert.equal(f.sandbox.view,'native-styx');assert(j.neutral());assert.equal(f.events.length,mark);assert.equal(j.watch.pending.length,4);f.assertPassive();
});

// Independently reported connected ancestry/ARIA controls run against the
// existing shared V3 form and actual local stock projection with no wire.
test('direct selected Styx V2 denies route wrapper host and section aria-hidden with deliberate visible recovery',async()=>{
 const j=await normalSettingsJourney(directStyxFlags),{f,scope}=j,mark=f.events.length;
 try{
  await j.selectZone(anchor);await j.menu('native-styx');const m=j.styxMounts.at(-1),form=styxForm(m),wrapper=m.parent,host=wrapper.parentNode,section=host.parentNode;
  assert.equal(section.parentNode,j.nativeHost);
  for(const [name,node] of [['wrapper',wrapper],['host',host],['section',section]]){
   const b=form.preset('Temperatur');b.onclick({isTrusted:true,currentTarget:b});
   node.setAttribute('aria-hidden','true');
   form.form.onsubmit(form.event());await turn();
   assert(!form.outcome.children.some(child=>child.dataset.verdict==='measurement'),name+' hidden no measurement');
   assert.doesNotMatch(routeText(form.outcome),/18,75 °C/);
   node.setAttribute('aria-hidden','false');assert.equal(m.options.isCurrent(),true);
   if(form.form.hidden){const retry=form.outcome.querySelectorAll('button').find(button=>button.textContent==='Frage bearbeiten');assert(retry);retry.onclick();}
   await form.ask('Temperatur');assert.match(routeText(form.outcome),/18,75 °C/,name+' deliberate fresh visible');
   form.edit();
  }
  assert.equal(f.events.length,mark);assert.equal(j.watch.pending.length,4);
 }finally{await j.stop(scope);}
});
test('direct selected Styx V2 observed physical route transplant denies and stays retired after restoration',async()=>{
 // Each exact connected foreign descendant substitution is observed while
 // the same route, actor, registry and document are current.
 for(const level of ['wrapper','host','section']){
  const j=await normalSettingsJourney(directStyxFlags),{f,scope}=j,mark=f.events.length,lease=scope.readDirectStockPublication().current;
  try{
   await j.selectZone(anchor);await j.menu('native-styx');const m=j.styxMounts.at(-1),form=styxForm(m);
   const wrapper=m.parent,host=wrapper.parentNode,section=host.parentNode;
   const node={wrapper,host,section}[level],parent=node.parentNode,foreign=f.document.createElement('div');parent.append(foreign);
   const b=form.preset('Temperatur');b.onclick({isTrusted:true,currentTarget:b});
   foreign.append(node);assert(node.isConnected);assert.equal(node.getRootNode(),f.document);
   form.form.onsubmit(form.event());await turn();
   assert.equal(form.outcome.children.length,0,level+' moved no answer');
   assert.equal(m.options.isCurrent(),false);
   parent.append(node);foreign.remove();
   assert.equal(m.options.isCurrent(),false,level+' observed physical loss remains sticky');
   const request=Object.freeze({anchor,kind:'temperature'}),custody=Object.freeze({preset:b,submitter:form.submit,event:form.event({defaultPrevented:true}),isCurrent:()=>true});
   assert.equal(m.options.typed.read(request,custody),null);
   await j.pop(-1);assert.equal(scope.readDirectStockPublication().current,lease);
   await j.pop(1);const fresh=j.styxMounts.at(-1);
   assert(fresh!==m,'fresh selected route mount');assert.equal(fresh.options.isCurrent(),true);
   const again=styxForm(fresh);await again.ask('Temperatur');assert.match(routeText(again.outcome),/18,75 °C/);
   assert.equal(f.events.length,mark);assert.equal(j.watch.pending.length,4);
  }finally{await j.stop(scope);}
 }
});

// Existing exact stock owner and actual settings route, not a native panel
// or App backend. Ordinary original callbacks remain the same physical seam.
const directEngineFlags={directRouteMount:true,directHabitusEngine:true,directSecondZone:true,directMembers:[
 {id:'input_boolean.fixture_dynamic',platform:'input_boolean',state:'on',attrs:{friendly_name:'Dynamik A'},labels:['fixture','pilotsuite_light_dynamic'],areaId:'x'},
 {id:'input_boolean.fixture_mood',platform:'input_boolean',state:'off',attrs:{friendly_name:'Stimmung A'},labels:['fixture','pilotsuite_light_mood'],areaId:'x'},
 {id:'timer.fixture_afterrun',platform:'timer',state:'paused',attrs:{friendly_name:'Timer A'},labels:['fixture'],areaId:'x'},
 {id:'input_number.fixture_b',platform:'input_number',state:'8',attrs:{friendly_name:'Helfer B'},labels:['fixture_b'],areaId:'y'},
 {id:'input_boolean.foreign_engine',platform:'input_boolean',state:'on',attrs:{friendly_name:'Never foreign'},labels:['foreign'],areaId:'y'}
]};
const engineCard=(root,id)=>{
 const walk=node=>[node,...node.children.flatMap(walk)];return walk(root).find(node=>node.tagName==='DETAILS'&&node.children.some(child=>child.tagName==='CODE'&&child.textContent===id));
};
test('direct Habitus Engine exact chooser selected zone helpers current state and same-owner history without extra wire',async()=>{
 const j=await normalSettingsJourney(directEngineFlags),{f,scope}=j,mark=f.events.length,lease=scope.readDirectStockPublication().current;
 try{
  await j.menu('native-settings');assert.equal(j.directSelection(),null);assert.match(routeText(j.nativeHost),/Wähle eine Habitus-Zone für ihre Einstellungen/);
  assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeSettings:{anchor:null,section:'habitus'}});
  const first=scope.readDirectStockPublication().zones.find(zone=>zone.id===anchor);
  await styxChoose(j,model.zoneNavigationName(first.name)||anchor);assert.equal(j.directSelection(),anchor);
  assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeSettings:{anchor,section:'habitus'}});
  let text=routeText(j.nativeHost);
  assert.match(text,/Dynamische Lichtregelung: Dynamik A · Ein/);assert.match(text,/Stimmungslicht: Stimmung A · Aus/);
  assert.match(text,/Timer A/);assert.match(text,/Historische Lernbeobachtung.*noch nicht verfügbar/);
  assert(!text.includes('Helfer B')&&!text.includes('Never foreign')&&!text.includes('Lernstatus prüfen'));
  const old=engineCard(j.nativeHost,'input_boolean.fixture_dynamic');assert(old);
  f.root.hass.states['input_boolean.fixture_dynamic']={entity_id:'input_boolean.fixture_dynamic',state:'off',attributes:{friendly_name:'Dynamik A'}};f.tick();await turn();
  assert.match(routeText(j.nativeHost),/Dynamische Lichtregelung: Dynamik A · Aus/);assert(engineCard(j.nativeHost,'input_boolean.fixture_dynamic')===old);
  await styxChoose(j,'Andere Habitus-Zone wählen');
  await styxChoose(j,'Fixture B');assert.equal(j.directSelection(),BAnchor);
  assert.match(routeText(j.nativeHost),/Helfer B/);assert(!routeText(j.nativeHost).includes('Dynamik A'));
  assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeSettings:{anchor:BAnchor,section:'habitus'}});
  await j.menu('native-rules');assert.equal(j.directSelection(),BAnchor);await j.menu('native-settings');assert.equal(j.directSelection(),BAnchor);
  await j.pop(-1);assert.equal(f.sandbox.view,'native-rules');await j.pop(1);assert.equal(j.directSelection(),BAnchor);
  assert.equal(scope.readDirectStockPublication().current,lease);assert.equal(f.events.length,mark);assert.equal(j.watch.pending.length,4);
 }finally{await j.stop(scope);}
});
test('direct Habitus Engine role labels neutral on hidden duplicate shared unread and partial scope; no helper mutation',async()=>{
 for(const mode of ['duplicate','shared','unread','partial']){
  const flags={...directEngineFlags,directMembers:directEngineFlags.directMembers.map(row=>({...row,labels:[...row.labels]}))};
  if(mode==='duplicate')flags.directMembers.push({id:'input_boolean.duplicate_dynamic',registryId:'e'.repeat(32),platform:'input_boolean',state:'on',attrs:{friendly_name:'Unseen'},labels:['fixture','pilotsuite_light_dynamic'],hiddenBy:'user'});
  if(mode==='shared')flags.directMembers[0].labels.push('fixture_b');
  if(mode==='unread')flags.directMembers[0].missingState=true;
  if(mode==='partial')flags.directPartial=true;
  const j=await normalSettingsJourney(flags),{f,scope}=j,mark=f.events.length;
  try{
   await j.selectZone(anchor);await j.menu('native-settings');
   if(mode==='partial'){assert.match(routeText(j.nativeHost),/nicht vollständig bestätigt/);assert(!engineCard(j.nativeHost,'input_boolean.fixture_dynamic'));}
   else{assert.match(routeText(j.nativeHost),/Dynamische Lichtregelung: Nicht eindeutig oder nicht verfügbar/,mode);assert.match(routeText(j.nativeHost),/Stimmungslicht: Stimmung A · Aus/);}
   assert(!routeText(j.nativeHost).includes('Unseen'));assert.equal(f.events.length,mark);assert.equal(j.watch.pending.length,4);
  }finally{await j.stop(scope);}
 }
});
test('direct Habitus Engine uses exact existing selected helper Original callback, no service call or stale click',async()=>{
 const j=await normalSettingsJourney(directEngineFlags),{f,scope}=j,mark=f.events.length,seen=[];
 try{
  f.parent.location=new URL(origin+'/'+slug);
  // Same actual owner and Original function, inert existing stock dialog
  // boundary only; the full stock modal lifecycle has its separate test.
  f.sandbox.loadAppNativePanel=()=>Promise.resolve();
  f.sandbox.customElements={get:tag=>{assert.equal(tag,'ps-zone-action');return {openAppOwnedOriginalHost:async options=>{assert(options.current());seen.push(options.entity);return 'unavailable';}};}};
  await j.selectZone(anchor);await j.menu('native-settings');const card=engineCard(j.nativeHost,'timer.fixture_afterrun');assert(card);
  card.open=true;card.sourceEvents.get('toggle')();
  const opener=card.children.find(node=>node.tagName==='BUTTON'&&node.textContent==='Original in Home Assistant öffnen');assert(opener&&!opener.disabled);
  await opener.onclick({isTrusted:false,currentTarget:opener});assert.equal(f.events.length,mark);
  const stale=opener.onclick;await stale({isTrusted:true,currentTarget:opener});assert.deepEqual(seen,['timer.fixture_afterrun']);
  assert.deepEqual(f.events.slice(mark),['attest','auth/current_user']);
  await j.pop(-1);assert(!card.isConnected);assert.equal(opener.onclick,null);await stale({isTrusted:true,currentTarget:opener});
  assert.deepEqual(f.events.slice(mark),['attest','auth/current_user']);assert.equal(j.watch.pending.length,4);
 }finally{await j.stop(scope);}
});
test('direct Habitus Engine global App Settings return only same admitted physical owner, no history-only grant',async()=>{
 for(const lose of [false,true]){
  const j=await normalSettingsJourney(directEngineFlags),{f,scope}=j,old=scope.readDirectStockPublication(),mark=f.events.length;
  await j.selectZone(anchor);await j.menu('native-settings');await j.menu('config');await j.clear();
  assert.equal(old.current(),false);assert.equal(f.events.length,mark);
  if(lose)f.root.hass.user={id:'d'.repeat(32),is_admin:true};
  assert(j.nav('native-settings',{nativeZone:{anchor,section:'habitus'}}));const fresh=await j.finish(!lose,4);
  if(lose){assert.equal(fresh,null);assert(j.denied());assert.equal(f.events.length,mark);f.assertPassive();}
  else{assert(fresh&&fresh!==scope);assert.equal(j.directSelection(),anchor);assert.match(routeText(j.nativeHost),/Dynamik A/);
   directJourneyExpected(f.events.slice(mark));assert.equal(j.watch.pending.length,8);await j.stop(fresh,4);}
 }
});

// Exact current App owner, real existing marker/utility route. Only the
// optional current stock update identity is synthesized in the fixture.
test('direct App-Info maintenance marker returns exact navigation and honest stock version only from exact own current update identity',async()=>{
 await directSettingsUtilityJourney('maintenance','marker-same',async({f,child,utility,before})=>{
  const frame=utility.frame,read=frame.psDirectUpdatesInfo;assert(Object.hasOwn(frame,'psDirectUpdatesInfo')&&typeof read==='function');
  f.document.getElementById=id=>id==='app-installed-version'?{textContent:'0.1.0-alpha.145'}:null;
  const actual=()=>plain(read(child));
  assert.deepEqual(actual(),{running:'0.1.0-alpha.145',installed:null,latest:null,status:'unknown',path:'/config/app/0d79c5e8_pilotsuite/info'});
  const id='update.fixture_renamed',row={entity_id:id,platform:'hassio'},sample={entity_id:id,state:'on',attributes:{installed_version:'0.1.0-alpha.145',latest_version:'0.1.0-alpha.146',in_progress:false}};
  f.root.hass.entities[id]=row;f.root.hass.states[id]=sample;
  assert.equal(actual().status,'unknown','no exact uid, even with HA update state');
  row.unique_id='other_version_latest';assert.equal(actual().status,'unknown');
  row.unique_id='0d79c5e8_pilotsuite_version_latest';
  assert.deepEqual(actual(),{running:'0.1.0-alpha.145',installed:'0.1.0-alpha.145',latest:'0.1.0-alpha.146',status:'available',path:'/config/app/0d79c5e8_pilotsuite/info'});
  sample.attributes.latest_version='0.1.0-alpha.144';assert.equal(actual().status,'other_offer');
  sample.attributes.latest_version='0.1.0-alpha.146';sample.attributes.restored=true;assert.equal(actual().status,'unknown');delete sample.attributes.restored;
  const duplicate='update.fixture_duplicate';f.root.hass.entities[duplicate]={...row,entity_id:duplicate,hidden:true};assert.equal(actual().status,'unknown');delete f.root.hass.entities[duplicate];
  sample.attributes.in_progress=true;assert.equal(actual().status,'installing');sample.attributes.in_progress=false;
  sample.attributes.skipped_version=sample.attributes.latest_version;assert.equal(actual().status,'skipped');delete sample.attributes.skipped_version;
  sample.state='off';sample.attributes.latest_version=sample.attributes.installed_version;assert.equal(actual().status,'current');
  assert.equal(f.events.length,before);
 });
});
test('direct App-Info cold unbound marker gives only installed Apps navigation, no stale owner elevation',async()=>{
 await directSettingsUtilityJourney('maintenance','marker-deny',async({f,child,utility,before})=>{
  const read=utility.frame.psDirectUpdatesInfo;assert.equal(typeof read,'function');
  f.document.getElementById=id=>id==='app-installed-version'?{textContent:'0.1.0-alpha.145'}:null;
  assert.deepEqual(plain(read(child)),{running:'0.1.0-alpha.145',installed:null,latest:null,status:'unknown',path:'/config/apps/installed'});
  assert.equal(utility.frame.psDirectUpdatesCurrent(child),false);assert.equal(f.events.length,before);
  utility.dialog.setAttribute('aria-hidden','true');assert.equal(read(child),null);utility.dialog.removeAttribute('aria-hidden');assert.equal(read(child),null);
 });
});
test('direct App-Info marker observed owner or child replacement retires old link without fallback or extra wire',async()=>{
 await directSettingsUtilityJourney('maintenance','marker-moved',async({f,child,utility,records,before})=>{
  const read=utility.frame.psDirectUpdatesInfo;assert.equal(read(child).path,'/config/app/0d79c5e8_pilotsuite/info');
  // The existing exact observed physical-removal fence retires both cues.
  records.push({type:'childList',removedNodes:[utility.frame]});assert.equal(read(child),null);assert.equal(read(child),null);
  assert.equal(f.events.length,before);
 });
});
test('direct App-Info exact current owner detail loses link on observed aria-hidden wrapper, never restores old capability',async()=>{
 await directSettingsUtilityJourney('maintenance','marker-moved',async({f,child,utility,before})=>{
  const read=utility.frame.psDirectUpdatesInfo;assert.equal(read(child).path,'/config/app/0d79c5e8_pilotsuite/info');
  utility.dialog.setAttribute('aria-hidden','true');assert.equal(read(child),null);utility.dialog.removeAttribute('aria-hidden');
  assert.equal(read(child),null);assert.equal(f.events.length,before);
 });
});


test('direct App-Info independent observed exact frame or owner source/panel zero rect must retire',async()=>{
 const outcomes=[];
 for(const level of ['inner-frame','owner-source','owner-panel']){
  await directSettingsUtilityJourney('maintenance','marker-moved',async({f,child,utility,before})=>{
   const read=utility.frame.psDirectUpdatesInfo;assert.equal(read(child).path,'/config/app/0d79c5e8_pilotsuite/info');
   const target={'inner-frame':utility.frame,'owner-source':f.frame,'owner-panel':f.panel}[level],old=target.getClientRects;
   // An actually connected CSS-zero element can expose a nonempty DOMRectList.
   target.getClientRects=()=>[{width:0,height:0}];const lost=read(child);
   target.getClientRects=old;const restored=read(child);
   outcomes.push({level,lost:lost?.path??null,restored:restored?.path??null});
   assert.equal(f.events.length,before);
  });
 }
 console.log('ZERO_RECT '+JSON.stringify(outcomes));
 assert(outcomes.every(row=>row.lost===null&&row.restored===null));
});

test('direct App-Info requires some finite positive rect and cold unbound marker never revives after observed collapse',async()=>{
 await directSettingsUtilityJourney('maintenance','marker-moved',async({f,child,utility,before})=>{
  const read=utility.frame.psDirectUpdatesInfo,original=utility.frame.getClientRects;
  utility.frame.getClientRects=()=>[{width:0,height:0},{width:18,height:10}];
  assert.equal(read(child).path,'/config/app/0d79c5e8_pilotsuite/info');
  utility.frame.getClientRects=()=>[{width:Infinity,height:10}];
  assert.equal(read(child),null);utility.frame.getClientRects=original;
  assert.equal(read(child),null);assert.equal(f.events.length,before);
 });
 await directSettingsUtilityJourney('maintenance','marker-deny',async({f,child,utility,before})=>{
  const read=utility.frame.psDirectUpdatesInfo,original=utility.frame.getClientRects;
  assert.equal(read(child).path,'/config/apps/installed');
  utility.frame.getClientRects=()=>[{width:18,height:0}];assert.equal(read(child),null);
  utility.frame.getClientRects=original;assert.equal(read(child),null);
  assert.equal(f.events.length,before);
 });
});

test('direct App-Info stock compact device binding resolves renamed current update without unique_id or extra wire',async()=>{
 await directSettingsUtilityJourney('maintenance','marker-same',async({f,child,utility,before})=>{
  const read=()=>plain(utility.frame.psDirectUpdatesInfo(child)),id='update.renamed_application',deviceId='a'.repeat(32);
  f.document.getElementById=key=>key==='app-installed-version'?{textContent:'0.1.0-alpha.145'}:null;
  // Actual HA compact display row has no unique_id; stock device registry
  // preserves the exact canonical hassio slug identifier.
  f.root.hass.devices={[deviceId]:{id:deviceId,identifiers:[['hassio',slug]],disabled_by:null,parent_device_id:null,name:'Renamed App'}};
  const row={entity_id:id,platform:'hassio',device_id:deviceId,translation_key:'update',hidden:undefined};
  const sample={entity_id:id,state:'on',attributes:{installed_version:'0.1.0-alpha.145',latest_version:'0.1.0-alpha.146',in_progress:false}};
  f.root.hass.entities[id]=row;f.root.hass.states[id]=sample;
  const path='/config/app/'+slug+'/info',base={running:'0.1.0-alpha.145',installed:'0.1.0-alpha.145',latest:'0.1.0-alpha.146',status:'available',path};
  assert.deepEqual(read(),base);
  sample.attributes.latest_version='0.1.0-alpha.144';assert.equal(read().status,'other_offer');
  sample.attributes.latest_version='0.1.0-alpha.146';sample.attributes.in_progress=true;assert.equal(read().status,'installing');
  sample.attributes.in_progress=false;sample.attributes.skipped_version=sample.attributes.latest_version;assert.equal(read().status,'skipped');
  delete sample.attributes.skipped_version;sample.state='off';sample.attributes.latest_version=sample.attributes.installed_version;assert.equal(read().status,'current');
  row.unique_id=slug+'_version_latest';assert.equal(read().status,'current');delete row.unique_id;
  assert.equal(f.events.length,before);
 });
});
test('direct App-Info compact device binding rejects ambiguous, foreign or mismatched identities without changing official link',async()=>{
 await directSettingsUtilityJourney('maintenance','marker-same',async({f,child,utility,before})=>{
  const read=()=>plain(utility.frame.psDirectUpdatesInfo(child)),id='update.renamed_application',deviceId='a'.repeat(32),foreign='b'.repeat(32),other='update.duplicate';
  const canonical={id:deviceId,identifiers:[['hassio',slug]],disabled_by:null,parent_device_id:null,name:'PilotSuite'};
  const foreignDevice={id:foreign,identifiers:[['hassio','other_app']],disabled_by:null,parent_device_id:null,name:'PilotSuite'};
  const row={entity_id:id,platform:'hassio',device_id:deviceId,translation_key:'update'};
  const sample={entity_id:id,state:'on',attributes:{installed_version:'0.1.0-alpha.145',latest_version:'0.1.0-alpha.146',in_progress:false}};
  f.root.hass.devices={[deviceId]:canonical,[foreign]:foreignDevice};f.root.hass.entities[id]=row;f.root.hass.states[id]=sample;
  const unknown=label=>{const report=read();assert.equal(report?.status,'unknown',label);assert.equal(report?.path,'/config/app/'+slug+'/info',label);assert.equal(report?.installed,null,label);assert.equal(report?.latest,null,label);};
  const field=(object,key,value,label)=>{const prior=Object.getOwnPropertyDescriptor(object,key);object[key]=value;unknown(label);if(prior)Object.defineProperty(object,key,prior);else delete object[key];};
  field(canonical,'identifiers',[['hassio','some_other_app']],'same name wrong device identity');
  field(canonical,'identifiers',[['hassio',slug],['hassio',slug]],'duplicated canonical identifier');
  field(canonical,'identifiers',[['hassio',slug],['hassio','other_app']],'competing addon identifier');
  field(foreignDevice,'identifiers',[['hassio',slug]],'second canonical device');
  field(canonical,'id',foreign,'wrong device row key');field(canonical,'disabled_by','user','disabled device');
  field(canonical,'parent_device_id',foreign,'child device');
  field(row,'device_id',foreign,'foreign linked device');
  field(row,'platform','fixture','foreign update platform');field(row,'translation_key','other','unknown update kind');
  field(row,'unique_id','other_version_latest','contradictory supplied uid');field(row,'hidden',true,'hidden update');
  field(row,'disabled_by','user','disabled update');field(sample,'entity_id',other,'wrong state source');
  field(sample.attributes,'restored',true,'restored state');
  f.root.hass.entities[other]={entity_id:other,device_id:deviceId,platform:'other',translation_key:'update',hidden:true};unknown('second linked update even if hidden and foreign');delete f.root.hass.entities[other];
  const long='update.'+'x'.repeat(129);f.root.hass.entities[long]={entity_id:long,device_id:deviceId,platform:'hassio',translation_key:'update'};unknown('second linked out-of-bound update');delete f.root.hass.entities[long];
  f.root.hass.entities[other]={entity_id:other,device_id:foreign,platform:'hassio',translation_key:'update',unique_id:slug+'_version_latest'};unknown('competing full uid on foreign device');delete f.root.hass.entities[other];
  field(row,'device_id',foreign,'same display name cannot bind');
  row.unique_id=slug+'_version_latest';field(row,'device_id',foreign,'full uid cannot override explicit foreign device');
  const boundDevices=f.root.hass.devices;f.root.hass.devices={[foreign]:foreignDevice};unknown('full uid cannot override loaded device absence');f.root.hass.devices=boundDevices;
  delete row.unique_id;
  const ids=canonical.identifiers;
  canonical.identifiers=new Array(1);unknown('sparse identifier roster');
  let getterCalls=0;canonical.identifiers=[['hassio',slug]];Object.defineProperty(canonical.identifiers[0],'1',{get(){getterCalls++;return slug;},enumerable:true});unknown('accessor identifier');assert.equal(getterCalls,0);canonical.identifiers=ids;
  const devices=f.root.hass.devices;f.root.hass.devices=null;unknown('not yet loaded stock devices');f.root.hass.devices=devices;
  delete f.root.hass.states[id];unknown('missing state');f.root.hass.states[id]=sample;
  assert.equal(read().status,'available','fresh exact current identity can still be read');
  assert.equal(f.events.length,before);
 });
});

async function selectedEffectFixture(change=()=>{},{overview=false}={}){
 // Reuse the exact pure current-effect source fixture shape, with a fresh
 // local test clock. All actor/State/wire here remain the established inert
 // owner harness, not a Core or household execution.
 const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/tests/stock_brain_trace_projection.test.cjs'),'utf8'),
  a=source.indexOf("const anchor='binary_sensor.room_a'"),b=source.indexOf('const waitConfig=',a),
  c=source.indexOf('function liveFixture(',b),d=source.indexOf('const exactLivePairs=',c);
 assert(a>=0&&b>a&&c>b&&d>c);
 const prefix=source.slice(a,b).replace("Date.parse('2026-12-27T00:00:10Z')","Math.floor(Date.now()/1000)*1000");
 assert.notEqual(prefix,source.slice(a,b));
 const raw=new Function('crossZone',prefix+source.slice(c,d)+'\nreturn liveFixture({wait:!crossZone,crossZone});')(overview),rule=raw.facts.entity,
  timer=raw.raw.timerState.entity_id,output=raw.raw.outputState.entity_id;
 const specs=raw.publication.zones[0].members.map(m=>m.id===rule?
  {id:rule,platform:'automation',metadataId:raw.facts.registry.unique_id,state:'on',attrs:raw.raw.ruleState.attributes}:
  m.id===timer?{id:timer,platform:'timer',metadataId:'exact_timer',state:'active',attrs:raw.raw.timerState.attributes}:
  m.id===output?{id:output,platform:'demo',metadataId:'exact_output',state:'on',attrs:raw.raw.outputState.attributes,...(overview?{labels:['fixture_b']}:{})}:
  {id:m.id,platform:'fixture',state:'on',attrs:{}});
 change({raw,specs,rule,timer,output});
 const x=await directOwnerFixture({directEffectFixture:true,directSecondZone:overview,directMembers:specs,metadataReply:req=>{
  if(req.type==='automation/config')return raw.facts.automationConfig;
  if(req.type==='trace/list')return raw.facts.traceList;
  if(req.type==='trace/get')return raw.trace;
  assert.fail('only the existing stock selected reads');
 }});
 // The actual owner and pure module share one App realm; only the inert VM
 // is separate. Use the same previously qualified Array realm boundary.
 x.f.sandbox.Array=Array;
 const scope=await finishDirectOwner(x.run(),x.watch);assert(scope);
 const {f,watch}=x;
 for(const [id,key] of [[rule,'ruleState'],[timer,'timerState'],[output,'outputState']])f.root.hass.states[id]=plain(raw.raw[key]);
 let overviewRoute=null;
 if(overview){
  const s=f.sandbox,doc=f.document,native=s.nativeHost,section=s.E('section');
  native.ownerDocument=doc;native.parentNode=doc;native.isConnected=true;
  section.ownerDocument=doc;section.parentNode=native;section.isConnected=true;
  overviewRoute={route:'native-brain',appDirect:true,anchor:null,section};s.stockView=overviewRoute;s.view='native-brain';s.nativeFacade=scope;
 }
 const click=(traceRead=false)=>{
  const c=metadataClick(f);
  if(overview){
   c.parent.parentNode=overviewRoute.section;c.parent.tagName='DETAILS';c.parent.open=true;
   c.parent.getAttribute=name=>name==='data-stock-overview-rule'?'':null;
   c.button.getAttribute=name=>({'data-stock-overview-rule-anchor':anchor,'data-stock-overview-rule-entity':rule,
    'data-stock-overview-rule-control':traceRead?'trace':'facts','data-stock-overview-rule-run':traceRead?raw.trace.run_id:null})[name]??null;
   c.event.type='click';c.event.composedPath=()=>[c.button,c.parent,overviewRoute.section,f.sandbox.nativeHost,f.document];}
  return c;
 };
 const factsCust=click(),before=f.events.length;
 if(overview){overviewRoute.anchor=anchor;assert.equal(await scope.readDirectStockOverviewFacts(summaryRequest(rule),factsCust.custody),null);overviewRoute.anchor=null;assert.equal(f.events.length,before);}
 const facts=await (overview?scope.readDirectStockOverviewFacts:scope.readDirectStockSelectedFacts)(summaryRequest(rule),factsCust.custody);assert(facts);
 factsCust.pendingDone();
 const traceCust=click(true);
 if(overview)assert.equal(await scope.readDirectStockSelectedTrace(traceRequest(facts,raw.trace.run_id),traceCust.custody),null,'selected alias must not consume overview facts');
 const receipt=await (overview?scope.readDirectStockOverviewTrace:scope.readDirectStockSelectedTrace)(traceRequest(facts,raw.trace.run_id),traceCust.custody);assert(receipt);
 traceCust.pendingDone();
 assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',{type:'automation/config',entity_id:rule},
  {type:'trace/list',domain:'automation',item_id:raw.trace.item_id},'attest','auth/current_user',
  {type:'trace/get',domain:'automation',item_id:raw.trace.item_id,run_id:raw.trace.run_id}]);
 const request=Object.freeze({anchor,entity:rule,runId:receipt.runId,publicationCurrent:facts.publicationCurrent,
  factsCurrent:facts.current,traceCurrent:receipt.current,timer,output,...(overview?{outputAnchor:BAnchor}:{})});
 return {f,watch,scope,raw,rule,timer,output,facts,receipt,request,factsCust,traceCust,overviewRoute,
  stop:async()=>{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}};
}
async function effectProjectionLib(){
 const uri=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
 const graph=uri(fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-brain-rule-projection.js'),'utf8')),
  trace=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-brain-trace-projection.js'),'utf8');
 return import(uri(trace.replace("'./stock-brain-rule-projection.js'",JSON.stringify(graph))));
}
test('direct selected finished trace local effect receipt exact scoped owner, same request and current stock sample only; zero new wire',async()=>{
 const x=await selectedEffectFixture(),{f,scope,receipt,request,timer,output}=x,wire=f.events.length;
 try{
  assert.equal(typeof receipt.readCurrentEffect,'function');
  assert.equal(scope.readCurrentEffect,undefined,'never a generic facade capability');
  for(const forged of [{...request},Object.freeze({...request,runId:'f'.repeat(32)}),Object.freeze({...request,anchor:'binary_sensor.foreign'}),
    Object.freeze({...request,output:'light.foreign'}),Object.freeze({...request,timer:'timer.foreign'}),
    Object.freeze({...request,traceCurrent:()=>true}),Object.freeze({...request,factsCurrent:()=>true}),
    Object.freeze({...request,publicationCurrent:()=>true}),Object.freeze({...request,anything:true})]){
   assert.equal(receipt.readCurrentEffect(forged),null);
  }
  const sample=receipt.readCurrentEffect(request);assert(sample&&sample.current()&&sample.leaseCurrent());
  assert.equal(sample.request,request);assert.equal(sample.timerState.entity_id,timer);assert.equal(sample.outputState.entity_id,output);
  assert.deepEqual(plain(sample.timerState.context),plain(f.root.hass.states[timer].context));assert.deepEqual(plain(sample.outputState.context),plain(f.root.hass.states[output].context));
  assert(Object.isFrozen(sample)&&Object.isFrozen(sample.timerState)&&Object.isFrozen(sample.outputState.context));
  assert.equal(receipt.readCurrentEffect(Object.freeze({...request})),null,'no same-ID replacement request');
  const next=receipt.readCurrentEffect(request);assert(next&&next.current()&&next.leaseCurrent===sample.leaseCurrent);
  assert(!JSON.stringify(scope.readDirectStockPublication()).includes('01AXYZ'));assert.equal(f.events.length,wire);assert.equal(f.timers().active,1);
 }finally{await x.stop();}
});
test('direct selected effect actual owner + actual pure projection, observed context-only loss refreshes one existing local feed and never revives',async()=>{
 const x=await selectedEffectFixture(),{f,scope,receipt,facts,rule,timer,output}=x,wire=f.events.length;
 let updates=0,stops=0,listener=null;
 try{
  const lib=await effectProjectionLib(),pub=scope.readDirectStockPublication(),bound=Object.freeze({...facts,traceRead:receipt});
  const historical=lib.projectDirectStockBrainTrace(pub,anchor,rule,bound,receipt.runId,()=>true,scope.readDirectStockPublication);assert.equal(historical?.status,'historical-finished');
  const proof=lib.projectDirectStockBrainLiveEffect(pub,anchor,rule,bound,receipt.runId,()=>true,scope.readDirectStockPublication,receipt.readCurrentEffect);
  assert(proof&&proof.current(),'actual W custody and exact conditional parser together');
  assert.deepEqual(proof.currentPairs().slice(-4),[[rule,'branch:action/1'],['branch:action/1',timer],[rule,'branch:action/2'],['branch:action/2',output]]);
  listener=scope.watchDirectStockPublication(v=>{assert.deepEqual(plain(v),plain(pub));updates++;return true;},()=>{stops++;});assert(listener);
  f.tick();const count=updates,timers=f.timers(),original=f.root.hass.states[output];
  f.root.hass.states[output]={...original,context:{...original.context,id:'foreign'}};
  assert.deepEqual(plain(scope.readDirectStockPublication()),plain(pub));f.tick();
  assert.equal(updates,count+1);assert.equal(proof.currentPairs(),null);assert(receipt.current(),'historical receipt independent of current effects');
  f.root.hass.states[output]=original;f.tick();assert.equal(updates,count+1);assert.equal(proof.currentPairs(),null);
  assert.deepEqual(f.timers(),timers);assert.equal(f.events.length,wire);assert.equal(stops,0);
 }finally{listener?.stop();await x.stop();}
});
test('direct selected local effects exact owner, target context, wrapper and observed sample loss cannot rearm same trace',async()=>{
 for(const mode of ['role','socket','custody','target-context','timer-expired','timer-restore-object','mono-expiry','wall-rollback','group-members','mqtt-template','missing-id','duplicate-uid-hidden','sample-pointer','initial-context']){
  const x=await selectedEffectFixture(({specs,output})=>{
   const row=specs.find(r=>r.id===output);
   if(mode==='mqtt-template')row.platform='mqtt_template';
   if(mode==='missing-id')delete row.metadataId;
   if(mode==='duplicate-uid-hidden')specs.push({id:'light.effect_hidden_peer',registryId:'e'.repeat(32),platform:'demo',metadataId:'exact_output',labels:['foreign'],hiddenBy:'user',state:'off',attrs:{}});
  }),
   {f,receipt,request,scope,output,timer}=x,wire=f.events.length;
  try{
   const original=f.root.hass.states[output],timerState=f.root.hass.states[timer];
   if(['mqtt-template','missing-id','duplicate-uid-hidden'].includes(mode)){assert.equal(receipt.readCurrentEffect(request),null);assert.equal(f.events.length,wire);continue;}
   if(mode==='initial-context'){
    f.root.hass.states[output]={...original,context:{...original.context,id:'foreign'}};assert.equal(receipt.readCurrentEffect(request),null);
    f.root.hass.states[output]=original;assert.equal(receipt.readCurrentEffect(request),null);assert.equal(f.events.length,wire);continue;
   }
   const sample=receipt.readCurrentEffect(request);assert(sample&&sample.current(),mode);
   if(mode==='role'){const old=f.root.hass.user;f.root.hass.user={...old,is_admin:false};f.tick();f.root.hass.user=old;}
   if(mode==='socket'){const old=f.connection.socket;f.connection.socket={readyState:1};f.tick();f.connection.socket=old;}
   if(mode==='custody'){x.traceCust.loseReceipt();f.tick();x.traceCust.restoreReceipt();}
   if(mode==='target-context'){f.root.hass.states[output]={...original,context:{...original.context,parent_id:'foreign'}};f.tick();f.root.hass.states[output]=original;}
   if(mode==='timer-expired'){f.root.hass.states[timer]={...timerState,attributes:{...timerState.attributes,finishes_at:new Date(0).toISOString()}};f.tick();f.root.hass.states[timer]=timerState;}
   if(mode==='timer-restore-object'){f.root.hass.states[timer]={...timerState,attributes:{...timerState.attributes,restore:{toJSON(){assert.fail('never invoke an unknown timer restore object');}}}};f.tick();f.root.hass.states[timer]=timerState;}
   if(mode==='mono-expiry'){const old=f.sandbox.performance;f.sandbox.performance={now:()=>receipt.receivedMono+20000};f.tick();f.sandbox.performance=old;}
   if(mode==='wall-rollback'){f.sandbox.Date=class extends Date{static now(){return receipt.receivedWall-1;}};f.tick();delete f.sandbox.Date;}
   if(mode==='group-members'){f.root.hass.states[output]={...original,attributes:{...original.attributes,group_members:['light.foreign']}};f.tick();f.root.hass.states[output]=original;}
   if(mode==='sample-pointer'){f.root.hass.states[output]={...original};assert.equal(sample.current(),false);f.root.hass.states[output]=original;}
   assert.equal(sample.current(),false,mode);assert.equal(sample.leaseCurrent(),false,mode);assert.equal(receipt.readCurrentEffect(request),null,mode);
   assert.equal(f.events.length,wire,mode);
  }finally{await x.stop();}
 }
});
test('direct selected historical only original trace does not disclose current effect owner callback',async()=>{
 const {f,watch,scope}=await metadataFixture();
 try{
  const facts=await scope.readDirectStockSelectedFacts(summaryRequest(),metadataClick(f).custody),receipt=await scope.readDirectStockSelectedTrace(traceRequest(facts),metadataClick(f).custody);
  assert(receipt);assert.equal(receipt.readCurrentEffect,undefined);
 }finally{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
});

 // One actual selected stock zone -> existing Chat utility -> same-owner
 // return/typed local route. Only transport, history and DOM are modeled.
async function zoneUtilitySetup({select=anchor,adopt=true,legacyMarker=false,mobile=false,brain=false,help=false}){
 const j=await normalSettingsJourney({...directStyxFlags,adopt,mobile,directBrainMount:brain,directSceneCapture:help}),{f,scope}=j,doc=f.document;
 if(select!==null&&scope)await j.selectZone(select);
 if(legacyMarker)f.root.hass.panels['pilotsuite-zone']=retiredNativeDescriptor();
 const oldMake=f.sandbox.E,make=(tag,text='',cls='')=>{
  const node=oldMake(tag,text,cls);node.showModal=()=>{node.open=true;};node.close=()=>{node.open=false;};return node;
 };
 f.sandbox.E=make;f.sandbox.B=(text,fn)=>Object.assign(make('button',text),{click:fn});
 f.sandbox.nativeBase=origin+ingress;f.sandbox.main=make('main');doc.body.append(f.sandbox.main);
 doc.defaultView.getComputedStyle=node=>({display:node.hidden?'none':'block',visibility:'visible'});
 f.parentDoc.defaultView={getComputedStyle:node=>({display:node.hidden?'none':'block',visibility:node.cssHidden?'hidden':'visible'})};
 for(const n of [f.panel,f.frame]){n.closest=()=>null;n.getClientRects=()=>[{width:20,height:20}];n.hidden=false;}
 const trace=[];
 Object.assign(f.sandbox,{queueMicrotask,updateSwaggerHandoff(){},updateMaintenanceAttestation(){},closeChatLocalStyx(){},returnFromChatLocalStyx:()=>false,syncNativeRender(){},openNativeSwagger(){},
  bindOwningStyxMeasurement:u=>{trace.push(['old-native-measurement',!!u.chatOwnerBasis]);assert(!u.chatOwnerBasis);},
  bindMaintenanceUpdate(){assert.fail('no native store diagnostics');},authReturnLocation:(_route,p)=>p});
 const part=(first,last)=>{const a=src.indexOf(first),b=src.indexOf(last,a+first.length);assert(a>=0&&b>a);return src.slice(a,b);};
 vm.runInNewContext(part(' const appUtilityRoutes=',' // Exact existing dialog receipt validation')+
  part(' function closeAppUtility(',' function bindHermesSetup(')+
  part(' function bindHermesSetup(',' function openAppUtility(')+
  part(' function openChatLocalStyx(',' const nativeSwaggerAvailable=')+
  part(' function openAppUtility(',' const toggle='),f.sandbox);
 return {j,f,scope,doc,trace};
}
// Actual stock sidebar, utility, popstate and owning callbacks. Only
// the iframe document, physical events and transport are synthetic.
async function stockHelpJourney(brain,href,mobile,loss=''){
 const {j,f,scope,doc}=await zoneUtilitySetup({select:BAnchor,mobile,brain,help:true});
 // In the real collapsed menu setMenu keeps this same toggle mounted in the top bar.
 if(mobile){const top=f.sandbox.E('header');doc.body.append(top);top.append(f.sandbox.toggle);}
 f.sandbox.main.classList={add(){},remove(){}};f.sandbox.window.MutationObserver=doc.defaultView.MutationObserver;
 if(brain){await j.menu('native-brain');await turn();j.brainMounts[0].opts.onDrill(BAnchor);}
 const before=j.historyRows.length,originalHash=f.sandbox.location.hash,old=scope.readDirectStockPublication(),mark=f.events.length;
 assert.equal(j.directSelection(),BAnchor);assert(old.current());
 const first=j.utilityMenu(href,{trusted:loss!=='untrusted'});assert(first&&first.route===href.split('#')[0]);
 assert.equal(doc.activeElement,first.back);if(mobile)assert.equal(first.opener,f.sandbox.toggle);
 await j.clear();assert.equal(old.current(),false);assert.equal(j.historyRows.length,before+1);
 const load=u=>{
  const click=new Map(),child=Object.assign(new EventTarget(),{URL:u.frame.src,location:new URL(u.frame.src),visibilityState:'visible',
   defaultView:new EventTarget(),getElementById:()=>null});
  child.defaultView.frameElement=u.frame;u.frame.contentWindow=child.defaultView;u.frame.contentDocument=child;
  const listen=child.addEventListener.bind(child);child.addEventListener=(type,fn,...args)=>{if(type==='click')click.set(type,fn);return listen(type,fn,...args);};
  if(loss!=='pending')u.frame.dispatchEvent(new Event('load'));
  return path=>{
   const a={href:new URL(path,child.URL).href,closest:()=>a};let prevented=false;
   click.get('click')({isTrusted:true,target:a,currentTarget:child,preventDefault(){prevented=true;}});
   assert(prevented);
  };
 };
 let u=first,follow=load(first);
 if(href==='dokumentation#aenderungsverlauf'&&!loss){
  follow('swagger');u=f.sandbox.appUtility;assert.equal(u.route,'swagger');assert.equal(u.opener,first.opener);follow=load(u);
  assert.equal(j.historyRows.length,before+1);
 }
 if(loss==='actor')f.root.hass.user={id:'c'.repeat(32),is_admin:true};
 if(loss==='socket')f.connection.socket={readyState:1};
 if(loss==='disconnect'){f.connection.dispatchEvent(new Event('disconnected'));f.connection.dispatchEvent(new Event('ready'));}
 if(loss==='anchor')j.historyRows.at(-2).state=brain?{psNativeSensor:{anchor}}:{psNativeZone:{anchor,room:null}};
 if(loss==='pagehide')u.frame.contentWindow.dispatchEvent(new Event('pagehide'));
 if(loss==='hidden'){f.frame.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));f.frame.hidden=false;}
 if(loss==='child')u.frame.contentDocument={URL:u.frame.src};
 if(loss==='moved'){u.frame.remove();u.dialog.append(u.frame);}
 if(loss==='pending')u.frame.contentDocument.URL='about:blank';
 assert.equal(f.events.length,mark);
 let pop;f.sandbox.history.back=()=>{assert(!pop);pop=j.pop(-1);};
 if(!loss&&u.route==='swagger')follow('./#ps-native-zones');
 else if(!loss&&u.route==='dokumentation')follow('./');
 else u.back.click();
 assert(pop);await turn();assert.equal(f.sandbox.appUtility,null);
 assert.equal(f.sandbox.location.hash,originalHash);assert.equal(j.historyRows.length,before+1);
 if(loss&&loss!=='pending'){
  await pop;assert(j.denied()&&j.neutral(),loss);assert.equal(f.events.length,mark);assert.equal(j.watch.pending.length,4);f.assertPassive();return;
 }
 assert(!j.denied(),'Back left the direct workspace empty for '+href);
 const fresh=await j.finish(true,4);await pop;await turn();
 assert(fresh&&fresh!==scope&&!old.current()&&!j.neutral());assert.equal(j.directSelection(),BAnchor);
 assert.equal(doc.activeElement,first.opener);assert.equal(j.watch.pending.length,8);directJourneyExpected(f.events.slice(mark));
 if(brain){assert.equal(j.brainMounts.length,2);assert(j.brainMounts[1].opts.selectionScopeCurrent(BAnchor));}
 await j.stop(fresh,4);
}
for(const brain of [false,true])for(const mobile of [false,true])test('direct utility Back restores '+(brain?'Brain':'Zone')+' B, mobile='+mobile,async()=>{
 for(const href of ['dokumentation','swagger','dokumentation#aenderungsverlauf','maintenance',...(brain?['maintenance#maintenance-updates']:[])])
  await stockHelpJourney(brain,href,mobile);
});
for(const brain of [false,true])test('direct utility Back rejects lost or unproven '+(brain?'Brain':'Zone')+' B',async()=>{
 for(const loss of ['untrusted','actor','socket','disconnect','anchor','child','moved','hidden','pagehide','pending'])await stockHelpJourney(brain,'dokumentation',false,loss);
});
async function directChatZoneJourney(options={}){
 const {j,f,scope,doc,trace}=await zoneUtilitySetup(options);
 const mark=f.events.length,old=scope?.readDirectStockPublication(),utility=j.utilityMenu('chat',{trusted:options.trusted});
 assert(utility&&utility.route==='chat');if(scope){await j.clear();assert.equal(old.current(),false);}
 const child=new EventTarget(),nodes=new Map(),handlers=new Map();
 Object.assign(child,{URL:utility.frame.src,location:new URL(utility.frame.src),visibilityState:'visible',body:null,defaultView:new EventTarget(),getElementById:id=>nodes.get(id)});
 child.defaultView.frameElement=utility.frame;child.defaultView.getComputedStyle=node=>({display:node.hidden?'none':'block',visibility:'visible'});
 const listen=child.addEventListener.bind(child);child.addEventListener=(type,fn,...args)=>{if(type==='click')handlers.set('document-click',fn);return listen(type,fn,...args);};
 const el=(id,tag,parent)=>{
  const n=new EventTarget();Object.assign(n,{id,tagName:tag.toUpperCase(),ownerDocument:child,parentNode:parent,isConnected:true,hidden:false,disabled:false,
   value:'',children:[],dataset:{},getRootNode:()=>child,getClientRects:()=>[{width:24,height:16}],getAttribute:()=>null,
   contains(other){return other===n||n.children.some(c=>c.contains(other));}});
  if(parent?.children)parent.children.push(n);nodes.set(id,n);
  const add=n.addEventListener.bind(n);n.addEventListener=(type,fn,...args)=>{if(type==='submit')handlers.set(id,fn);return add(type,fn,...args);};
  return n;
 };
 const body=child.body=el('body','body',child);body.dataset.chatProduct='true';
 const form=el('chat-form','form',body),input=el('chat-prompt','textarea',form),submit=el('chat-send','button',form);
 const log=el('chat-log','div',body),reply=el('reply','p',log),replyLink=el('reply-link','a',reply);
 Object.assign(replyLink,{href:origin+ingress+'#ps-native-styx',target:'',textContent:'Lokale Zonenauskunft öffnen',closest:s=>s==='a[href]'?replyLink:null});
 replyLink.dataset.psStyxLocal='true';
 const settings=el('styx-settings','section',body);settings.hidden=true;
 const legacy=el('styx-hermes-legacy','section',settings),apps=el('styx-hermes-apps','button',legacy);apps.hidden=apps.disabled=true;
 utility.frame.contentDocument=child;utility.frame.contentWindow=child.defaultView;
 utility.frame.dispatchEvent(new Event('load'));
 const control=utility.dialog.children[0].children.find(node=>node.textContent==='Lokale Zonenauskunft');
 const click=(extra={})=>control?.click({isTrusted:true,currentTarget:control,button:0,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...extra});
 const formSubmit=(text,extra={})=>{
  input.value=text;const event={isTrusted:true,currentTarget:form,target:form,submitter:submit,defaultPrevented:false,
   preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation(){this.stopped=true;},...extra};
  handlers.get('chat-form')?.(event);return event;
 };
 const clickReply=(extra={})=>{
  const event={isTrusted:true,currentTarget:child,target:replyLink,button:0,defaultPrevented:false,
   preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation(){this.stopped=true;},...extra};
  handlers.get('document-click')?.(event);return event;
 };
 const fresh=async()=>{const value=await j.finish(true,scope?4:0);assert(value?.connection.connected&&value!==scope);directJourneyExpected(f.events.slice(mark));return value;};
 const back=async(allow)=>{const work=j.pop(-1);if(allow){const value=await fresh();await work;return value;}await work;return null;};
 return {j,f,scope,old,utility,control,mark,trace,child,form,input,submit,click,formSubmit,fresh,back,clickReply,log,reply,replyLink};
}
for(const mobile of [true,false])for(const styx of [false,true])for(const change of ['same','socket','actor','frame','otherAnchor','revoked']){
 test('direct zone detour '+(styx?'Styx settings':'Updates')+' mobile='+mobile+' '+change,async()=>{
  const {j,f,scope,doc}=await zoneUtilitySetup({select:BAnchor,mobile,legacyMarker:true});
  const old=scope.readDirectStockPublication(),mark=f.events.length;
  f.sandbox.main.classList={add(){},remove(){}};f.sandbox.window.MutationObserver=doc.defaultView.MutationObserver;
  if(styx){await j.menu('native-styx');assert.equal(j.directSelection(),BAnchor);await j.menu('config');}
  const id='update.renamed';
  f.root.hass.entities[id]={entity_id:id,platform:'hassio',unique_id:slug+'_version_latest'};
  f.root.hass.states[id]={entity_id:id,state:'on',attributes:{installed_version:'0.1.0-alpha.145',latest_version:'0.1.0-alpha.146',in_progress:false}};
  const u=j.utilityMenu(styx?'chat#styx-settings':'maintenance#maintenance-updates',{intro:styx});
  await j.clear();assert(!old.current());assert.equal(f.events.length,mark);
  const frame=u.frame,settings=doc.createElement('section'),legacy=doc.createElement('div'),button=doc.createElement('button');
  button.hidden=button.disabled=true;doc.body.append(settings);settings.append(legacy);legacy.append(button);
  const nodes={'styx-settings':settings,'styx-hermes-legacy':legacy,'styx-hermes-apps':button};
  const child=Object.assign(new EventTarget(),{URL:frame.src,location:new URL(frame.src),visibilityState:'visible',
   defaultView:new EventTarget(),body:{dataset:{chatProduct:'true'}},getElementById:id=>nodes[id]});
  child.defaultView.frameElement=frame;frame.contentDocument=child;frame.contentWindow=child.defaultView;frame.dispatchEvent(new Event('load'));
  if(styx)assert(!button.hidden&&!button.disabled,'current Styx configuration link');
  else{const report=frame.psDirectUpdatesInfo(child);assert.equal(report.status,'available');assert.equal(report.path,'/config/app/'+slug+'/info');}
  if(change==='socket')f.connection.socket={readyState:1};
  if(change==='actor')f.root.hass.user={id:'c'.repeat(32),is_admin:true};
  if(change==='frame'){
   const other={...f.frame};f.sandbox.window.frameElement=other;f.panel.shadowRoot.querySelector=()=>other;
  }
  if(change==='revoked'){
   let backs=0;f.sandbox.history.back=()=>{backs++;};
   f.connection.dispatchEvent(new Event('disconnected'));f.connection.dispatchEvent(new Event('ready'));await turn();
   if(styx)assert(button.hidden&&button.disabled);
   else{assert.equal(backs,1);assert.equal(frame.psDirectUpdatesInfo(child),null);assert(j.neutral());}
  }
  if(styx){
   await j.pop(-1);assert.equal(f.sandbox.view,'config');assert(button.hidden&&button.disabled);
  }
  if(change==='otherAnchor')j.historyRows.at(styx?-3:-2).state=styx?{psNativeStyx:{anchor}}:{psNativeZone:{anchor,room:null}};
  assert.equal(f.events.length,mark);
  const back=j.pop(-1);await turn();
  assert.equal(f.sandbox.view,styx?'native-styx':'native-zones');assert(!f.sandbox.appUtility);
  if(change==='same'){
   assert(!j.denied());const fresh=await j.finish(true,4);await back;await turn();
   assert(fresh&&fresh!==scope&&fresh.connection.connected);assert.equal(j.directSelection(),BAnchor);
   directJourneyExpected(f.events.slice(mark));await j.stop(fresh,4);
  }else{
   await back;assert(j.denied()&&j.neutral());assert.equal(j.directSelection(),null);
   assert.equal(j.watch.pending.length,4);assert.equal(f.events.length,mark);f.assertPassive();
  }
 });
}
test('direct zone Updates Back during first frame load needs a trusted entry, never a History grant',async()=>{
 for(const trusted of [true,false]){
  const {j,f,scope,doc}=await zoneUtilitySetup({select:anchor});
  f.sandbox.main.classList={add(){},remove(){}};f.sandbox.window.MutationObserver=doc.defaultView.MutationObserver;
  const mark=f.events.length,u=j.utilityMenu('maintenance#maintenance-updates',{trusted});
  u.frame.contentWindow={frameElement:u.frame};u.frame.contentDocument={URL:'about:blank',defaultView:u.frame.contentWindow};await j.clear();assert.equal(f.events.length,mark);
  const back=j.pop(-1);await turn();
  if(trusted){
   assert(!j.denied());const fresh=await j.finish(true,4);await back;
   assert(fresh!==scope);assert.equal(j.directSelection(),anchor);directJourneyExpected(f.events.slice(mark));await j.stop(fresh,4);
  }else{await back;assert(j.denied()&&j.neutral());assert.equal(f.events.length,mark);f.assertPassive();}
 }
});
for(const blank of [true,false])test('Updates Back denies observed child removal during final owner lookup, blank='+blank,async()=>{
 const {j,f,scope,doc}=await zoneUtilitySetup({select:BAnchor});
 f.sandbox.main.classList={add(){},remove(){}};
 const records=[];f.sandbox.window.MutationObserver=class{observe(){}disconnect(){}takeRecords(){return records.splice(0);}};
 const mark=f.events.length,u=j.utilityMenu('maintenance#maintenance-updates',{trusted:true});
 if(blank){u.frame.contentWindow={frameElement:u.frame};u.frame.contentDocument={URL:'about:blank',defaultView:u.frame.contentWindow};}
 else{
  const child=Object.assign(new EventTarget(),{URL:u.frame.src,location:new URL(u.frame.src),visibilityState:'visible',defaultView:new EventTarget()});
  child.defaultView.frameElement=u.frame;u.frame.contentDocument=child;u.frame.contentWindow=child.defaultView;u.frame.dispatchEvent(new Event('load'));
  assert(u.frame.psDirectUpdatesCurrent(child));
 }
 await j.clear();assert.equal(f.events.length,mark);
 let mutated=false;const prior=f.parentDoc.querySelector;
 f.parentDoc.querySelector=(...args)=>{if(!mutated&&u.frame.isConnected){mutated=true;u.frame.remove();u.dialog.append(u.frame);records.push({type:'childList',removedNodes:[u.frame]});}return prior(...args);};
 const back=j.pop(-1);await turn();let reopened=false;
 if(!j.denied()){const fresh=await j.finish(true,4);await back;reopened=!!fresh&&fresh!==scope;await j.stop(fresh,4);}else await back;
 assert(mutated);assert.equal(reopened,false);assert(j.denied()&&j.neutral());assert.equal(f.events.length,mark);f.assertPassive();
});
test('direct migration marker Chat Back uses fresh same stock owner and never obtains legacy scope',async()=>{
 const x=await directChatZoneJourney({legacyMarker:true});assert(x.control&&!x.control.hidden);assert.equal(x.f.events.length,x.mark);
 assert.equal(vm.runInNewContext('borrowedHost()',x.f.sandbox),null);
 const fresh=await x.back(true);assert.equal(x.j.directSelection(),anchor);assert.equal(x.old.current(),false);
 assert.deepEqual(x.trace,[['old-native-measurement',false]]);assert.equal(x.f.retirementWatches.length,0);await x.j.stop(fresh,4);
});
test('direct Chat selected zone Back consumes one navigation-only witness, retires old data and opens fresh stock without native or model read',async()=>{
 for(const selected of [anchor,null]){
  const x=await directChatZoneJourney({select:selected});assert.equal(x.f.events.length,x.mark);
  const fresh=await x.back(true);assert.equal(x.j.directSelection(),selected);assert.equal(x.old.current(),false);assert.equal(x.j.historyRows.at(-1).state.psAppUtility,'chat');
  assert.deepEqual(x.trace,[['old-native-measurement',false]]);await x.j.stop(fresh,4);
 }
});
test('direct Chat explicit local button or recognized deliberate measurement enters real selected typed Styx route, never forwards the prompt',async()=>{
 for(const intent of ['button','measurement']){
  const x=await directChatZoneJourney();assert(x.control&&!x.control.hidden&&!x.control.disabled);
  x.click({isTrusted:false});assert.equal(x.f.sandbox.appUtility,x.utility);
  const ordinary=x.formSubmit('Wie funktioniert eine Automation?');assert(!ordinary.defaultPrevented);assert.equal(x.f.sandbox.appUtility,x.utility);
  const local=x.formSubmit('Wie warm ist es im Fixture?', {isTrusted:false});assert(!local.defaultPrevented);
  x.form.hidden=true;assert(!x.formSubmit('Wie warm ist es im Fixture?').defaultPrevented);x.form.hidden=false;
  const rect=x.submit.getClientRects;x.submit.getClientRects=()=>[{width:0,height:0}];assert(!x.formSubmit('Wie warm ist es im Fixture?').defaultPrevented);x.submit.getClientRects=rect;
  if(intent==='button')x.click();else{const ev=x.formSubmit('Wie warm ist es in der Habitus-Zone Fixture?');assert(ev.defaultPrevented&&ev.stopped);}
  assert.equal(x.f.sandbox.appUtility,null);const fresh=await x.fresh();
  assert.equal(x.f.sandbox.view,'native-styx');assert.equal(x.j.directSelection(),anchor);assert.deepEqual(plain(x.j.historyRows.at(-1).state),{psNativeStyx:{anchor}});
  const m=x.j.styxMounts.at(-1),form=styxForm(m);const before=x.f.events.length;
  await form.ask('Temperatur');assert.match(routeText(form.outcome),/18,75 °C/);assert.equal(x.f.events.length,before);
  await x.j.stop(fresh,4);
 }
});
test('direct Chat navigation witness denies missing admission, synthetic entry, observed socket/actor/physical loss and stale old local button',async()=>{
 for(const mode of ['untrusted','cold','socket','actor','hidden','frame','css','zero','transplant']){
  const x=await directChatZoneJourney({trusted:mode!=='untrusted',adopt:mode!=='cold'});
  if(mode==='untrusted'||mode==='cold')assert.equal(x.control,undefined);
  else{
   assert(x.control&&!x.control.hidden);
   if(mode==='socket'){const old=x.f.connection.socket;x.f.connection.socket={readyState:1};x.f.tick();x.f.connection.socket=old;}
   if(mode==='actor'){const old=x.f.root.hass.user;x.f.root.hass.user={...old,is_admin:false};x.f.tick();x.f.root.hass.user=old;}
   if(mode==='hidden'){x.f.document.hidden=true;x.f.document.dispatchEvent(new Event('visibilitychange'));x.f.document.hidden=false;}
   if(mode==='frame'){const old=x.utility.frame.contentDocument;x.utility.frame.contentDocument={};x.f.tick();x.utility.frame.contentDocument=old;}
   if(mode==='css'){x.f.panel.cssHidden=true;x.f.tick();x.f.panel.cssHidden=false;}
   if(mode==='zero'){const old=x.f.frame.getClientRects;x.f.frame.getClientRects=()=>[{width:0,height:0}];x.f.tick();x.f.frame.getClientRects=old;}
   if(mode==='transplant'){const parent=x.control.parentNode;x.utility.dialog.append(x.control);x.f.tick();parent.append(x.control);}
   assert(x.control.hidden&&x.control.disabled,mode);x.click();assert.equal(x.f.sandbox.appUtility,x.utility);
  }
  const ev=x.formSubmit('Wie warm ist es in der Habitus-Zone Fixture?');assert(!ev.defaultPrevented);
  await x.back(false);assert.equal(x.f.events.length,x.mark,mode);assert.equal(x.f.sandbox.appUtility,null);assert(x.j.neutral(),mode);x.f.assertPassive();
 }
});

test('direct Chat local entry uses fresh actual actor admission, not saved permission; denied new attestation shows neutral and never retries',async()=>{
 const x=await directChatZoneJourney();assert(x.control&&!x.control.hidden);x.j.options.attest=false;
 x.click();assert.equal(x.f.sandbox.appUtility,null);assert.equal(await x.j.finish(false),null);
 assert(x.j.neutral());assert.equal(x.old.current(),false);assert.deepEqual(x.f.events.slice(x.mark),['attest']);
 assert.equal(x.j.watch.pending.length,4);x.click();assert.deepEqual(x.f.events.slice(x.mark),['attest']);x.f.assertPassive();
});



function localRelevanceHarness({initialDecision='unreviewed',initialStatus='ready',replyHook=null,...options}={}){
 let revision=7,decision=initialDecision,status=initialStatus,writes=0;
 const reply=async body=>{
  assert.match(body.nonce,/^[a-f0-9]{32}$/);assert.equal(body.label_id,'fixture');
  const digest=require('node:crypto').createHash('sha256').update('PilotSuite motion candidate identity v1\0'+JSON.stringify([body.nonce,'binary_sensor','zwave_js','motion/private/'+motionA])).digest('hex');
  if(replyHook){const injected=await replyHook(body);if(injected)return injected;}
  if(body.operation==='inspect'){
   assert.deepEqual(body,{operation:'inspect',label_id:'fixture',nonce:body.nonce,anchor:body.anchor,candidates:[{entity:motionA,digest}]});
   return {status:200,body:{zone_id:'local-a',revision,label_id:'fixture',choices:{[motionA]:{decision,status}}}};
  }
  assert.equal(body.operation,'choose');
  assert.deepEqual(body,{operation:'choose',label_id:'fixture',nonce:body.nonce,anchor:body.anchor,zone_id:'local-a',revision,candidate:{entity:motionA,digest},decision:body.decision,confirm:body.confirm});
  revision++;writes++;decision=body.decision;status='bound';
  return {status:200,body:{zone_id:'local-a',revision,label_id:'fixture',entity:motionA,decision,status:body.confirm?'confirmed':'saved'}};
 };
 return motionOwnerHarness({...options,relevanceLocalReply:reply}).then(x=>{
  const s=x.f.sandbox,doc=x.f.document,native=s.nativeHost;
  const chooseButton=s.E('button');chooseButton.ownerDocument=doc;chooseButton.parentNode=x.section;chooseButton.tagName='BUTTON';
  const inspectControl=Object.freeze({operation:'inspect',anchor}),buttons=new WeakMap([[x.button,inspectControl]]);
  const choicesCurrent=()=>!buttons.has(chooseButton)||chooseButton.parentNode===x.section&&chooseButton.ownerDocument===doc&&chooseButton.isConnected===true;
  s.stockView={route:'native-editor',appDirect:true,anchor,section:x.section,relevanceControls:buttons,relevanceChoicesCurrent:choicesCurrent};s.view='native-editor';
  const inspect=(custody=x.make(),request=Object.freeze({anchor}))=>x.scope.inspectDirectStockRelevance(request,custody);
  const chooseCustody=()=>{const c=x.make();return Object.freeze({...c,opener:chooseButton,event:{isTrusted:true,type:'click',currentTarget:chooseButton,eventPhase:2,composedPath:()=>[chooseButton,x.section,native,doc]}});};
  const choose=(offer,decision='relevant',confirm=false,custody=chooseCustody())=>{
   buttons.set(chooseButton,Object.freeze({operation:'choose',anchor,offer,decision,confirm}));
   return x.scope.chooseDirectStockRelevance(Object.freeze({anchor,offer,decision,confirm}),custody);
  };
  return {...x,inspect,choose,chooseButton,chooseCustody,buttons,writes:()=>writes};
 });
}
test('direct relevance owner explicit current selected inspect and one changed choice, no raw UID or extra HA data',async()=>{
 const x=await localRelevanceHarness();try{
  assert.equal(x.events().length,0);
  const entered=x.make(),first=await x.inspect(entered);assert.equal(first.status,'current');assert(first.receipt.current());
  assert.deepEqual(plain(first.receipt.rows),[{entity:motionA,decision:'unreviewed',status:'ready'}]);
  x.pending(false);assert(first.receipt.current());x.pending(true);
  const offer=first.receipt.rows[0];assert.equal((await x.choose(Object.freeze({...offer}))).status,'unavailable');
  assert.equal((await x.choose(offer,'relevant',false,x.make())).status,'unavailable'); // inspect opener is not a choice control
  assert.equal((await x.inspect(entered)).status,'unavailable');
  const before=x.events().length;assert.equal(before,3);
  const saved=await x.choose(offer);assert.equal(saved.status,'current');assert(saved.receipt.current());
  assert(!first.receipt.current());assert.deepEqual(plain(saved.receipt.rows),[{entity:motionA,decision:'relevant',status:'bound'}]);assert.equal(x.writes(),1);
  assert.equal((await x.choose(offer)).status,'unavailable');assert.equal((await x.choose(saved.receipt.rows[0])).status,'unavailable');
  const events=x.events();assert.equal(events.length,6);
  assert.deepEqual(events.filter(e=>typeof e==='string'),['attest','auth/current_user','attest','auth/current_user']);
  assert.deepEqual(events.filter(Array.isArray).map(e=>[e[0],e[1].operation]),[['relevance-local','inspect'],['relevance-local','choose']]);
  assert.notEqual(events[2][1].nonce,events[5][1].nonce);assert(!JSON.stringify(events).includes('motion/private/'));
  assert(!JSON.stringify(saved).includes('local-a'));assert.equal(x.scope.callWS,undefined);x.f.assertPassive();
 }finally{await x.stop();}
});
test('direct relevance owner old plain same choice must explicitly confirm, no second approval on bound new choice',async()=>{
 const x=await localRelevanceHarness({initialDecision:'relevant',initialStatus:'confirmation_required'});try{
  const first=await x.inspect();assert.equal(first.status,'current');const row=first.receipt.rows[0];
  assert.equal(row.status,'confirmation_required');assert.equal((await x.choose(row,'relevant',false)).status,'unavailable');
  assert.equal((await x.choose(row,'ignored',true)).status,'unavailable');assert.equal(x.events().length,3);
  const next=await x.choose(row,'relevant',true);assert.equal(next.status,'current');assert.equal(next.receipt.rows[0].status,'bound');assert.equal(x.writes(),1);
  assert.equal((await x.choose(next.receipt.rows[0],'relevant',true)).status,'unavailable');assert.equal(x.events().length,6);
 }finally{await x.stop();}
});
test('direct relevance owner no automatic wire, stale or foreign route and raw UID-only loss sticky',async()=>{
 const x=await localRelevanceHarness();try{
  const bad=x.make();bad.event.isTrusted=false;
  assert.equal((await x.inspect(bad)).status,'unavailable');
  assert.equal((await x.inspect(x.make(),Object.freeze({anchor:motionAnchorB}))).status,'unavailable');
  x.f.sandbox.stockView.anchor=motionAnchorB;assert.equal((await x.inspect()).status,'unavailable');x.f.sandbox.stockView.anchor=anchor;
  assert.equal(x.events().length,0);const first=await x.inspect();assert(first.receipt.current());
  const live=x.f.root.hass.entities[motionA];live.unique_id='different';x.f.tick();
  assert(!first.receipt.current());delete live.unique_id;
  assert(!first.receipt.current());assert.equal((await x.choose(first.receipt.rows[0])).status,'unavailable');assert.equal(x.events().length,3);
  const fresh=await x.inspect();assert(fresh.receipt.current());assert.equal(x.events().length,6);
 }finally{await x.stop();}
});
test('direct relevance owner held physical choice does not release on route withdrawal, no stale repaint or retry',{timeout:15000},async()=>{
 let release,entered;const held=new Promise(resolve=>{release=resolve;}),received=new Promise(resolve=>{entered=resolve;});
 const x=await localRelevanceHarness({replyHook:body=>{if(body.operation!=='choose')return null;entered();return held;}});try{
  const first=await x.inspect();const pending=x.choose(first.receipt.rows[0]);
  await received;assert.equal(x.f.events.length,x.mark+6);assert.equal(x.events().length,6);
  x.receipt(false);x.f.tick();assert(!first.receipt.current());x.receipt(true);
  assert.equal((await x.inspect()).status,'unavailable');assert.equal(x.events().length,6);
  release({status:200,body:{zone_id:'local-a',revision:8,label_id:'fixture',entity:motionA,decision:'relevant',status:'saved'}});
  assert.equal((await pending).status,'uncertain');assert(!first.receipt.current());
  const fresh=await x.inspect();assert.equal(fresh.status,'current');assert.equal(x.events().length,9);
 }finally{release(null);await x.stop();}
});
test('direct relevance owner malformed or uncertain local response retires exact offer without implicit retry',async()=>{
 const x=await localRelevanceHarness({replyHook:body=>body.operation==='choose'?{status:200,body:{zone_id:'local-a',revision:9,label_id:'fixture',entity:motionA,decision:'relevant',status:'saved'}}:null});
 try{
  const first=await x.inspect(),result=await x.choose(first.receipt.rows[0]);assert.equal(result.status,'uncertain');
  assert(!first.receipt.current());assert.equal((await x.choose(first.receipt.rows[0])).status,'unavailable');assert.equal(x.events().length,6);
 }finally{await x.stop();}
});

test('direct relevance owner hard deadline before local inspect or choose wire, late terminal response uncertain',async()=>{
 for(const operation of ['inspect','choose']){
  let now=0;const x=await localRelevanceHarness();try{
   x.f.sandbox.performance={now:()=>now};
   const first=operation==='choose'?await x.inspect():null;
   const before=x.events().length,Genuine=x.f.sandbox.TextEncoder;
   x.f.sandbox.TextEncoder=class extends Genuine{encode(text){const bytes=super.encode(text);if(text.startsWith('{"operation":"'+operation+'"'))now=12000;return bytes;}};
   const result=operation==='choose'?await x.choose(first.receipt.rows[0]):await x.inspect();
   assert.equal(result.status,'unavailable');assert.deepEqual(x.events().slice(before),['attest','auth/current_user']);
  }finally{await x.stop();}
 }
 let now=0;
 const x=await localRelevanceHarness({replyHook:body=>{if(body.operation==='choose')now=12000;return null;}});
 try{
  x.f.sandbox.performance={now:()=>now};const first=await x.inspect();const result=await x.choose(first.receipt.rows[0]);
  assert.equal(result.status,'uncertain');assert(!first.receipt.current());assert.equal(x.writes(),1);
  assert.equal(x.events().length,6);
 }finally{await x.stop();}
});

test('direct relevance owner actual selected editor route joins the fixed local choice to the existing single list',{timeout:15000},async()=>{
 let revision=7,decision='unreviewed',writes=0;
 let inspectReceived,chooseReceived;
 const inspectReceipt=new Promise(resolve=>{inspectReceived=resolve;}),chooseReceipt=new Promise(resolve=>{chooseReceived=resolve;});
 const reply=body=>{
  const digest=require('node:crypto').createHash('sha256').update('PilotSuite motion candidate identity v1\0'+JSON.stringify([body.nonce,'binary_sensor','zwave_js','motion/private/'+motionA])).digest('hex');
  assert.equal(body.label_id,'fixture');
  if(body.operation==='inspect'){
   assert.deepEqual(body.candidates,[{entity:motionA,digest}]);
   inspectReceived();
   return {status:200,body:{zone_id:'local-a',revision,label_id:'fixture',choices:{[motionA]:{decision,status:writes?'bound':'ready'}}}};
  }
  assert.deepEqual(body,{operation:'choose',label_id:'fixture',nonce:body.nonce,anchor:body.anchor,zone_id:'local-a',revision,candidate:{entity:motionA,digest},decision:'relevant',confirm:false});
  revision++;writes++;decision='relevant';chooseReceived();
  return {status:200,body:{zone_id:'local-a',revision,label_id:'fixture',entity:motionA,decision,status:'saved'}};
 };
 const j=await normalSettingsJourney({directRouteMount:true,directZoneEditor:true,directMotion:true,directRelevanceJourney:true,directSecondZone:true,directMembers:[
  {id:motionA,platform:'zwave_js',metadataId:'motion/private/'+motionA,state:'on',attrs:{device_class:'motion',friendly_name:'Motion A'}}
 ],relevanceLocalReply:reply}),{f,scope}=j;
 try{
  const before=f.events.length;await j.selectZone(anchor);await j.menu('native-editor');
  assert.equal(f.events.length,before);
  const get=text=>j.nativeHost.querySelectorAll('button').find(row=>row.textContent===text);
  const click=button=>{const ancestors=[];for(let n=button;n;n=n.parentNode)ancestors.push(n);
   button.click({isTrusted:true,type:'click',currentTarget:button,eventPhase:2,composedPath:()=>ancestors});};
  const inspect=get('Relevanz anzeigen');assert(inspect);assert(!get('Für Auswertung verwenden'));
  click(inspect);await inspectReceipt;assert.equal(f.events.length,before+3);await settle();
  const choice=get('Für Auswertung verwenden');assert(choice,routeText(j.nativeHost));
  choice.focus();click(choice);await chooseReceipt;assert.equal(f.events.length,before+6);await settle();
  assert.equal(writes,1);assert(routeText(j.nativeHost).includes('Für Auswertung gespeichert.'));
  assert(routeText(j.nativeHost).includes('Für Auswertung markiert'));assert(!get('Aktuelle Zuordnung bestätigen'));assert(get('Nicht auswerten'));
  assert.equal(f.document.activeElement,get('Nicht auswerten'));
  assert(j.nativeHost.querySelectorAll('button').some(row=>row.textContent==='HA-Original · Labels verwalten'));
  assert.equal(f.events.slice(before).filter(row=>Array.isArray(row)&&row[0]==='relevance-local').length,2);
  click(choice);await settle();assert.equal(f.events.length,before+6);
  f.assertPassive();
 }finally{await j.stop(scope);}
});


test('lane3 finite relevance retained actual choose button foreign physical edge must retire before restored click',{timeout:15000},async()=>{
 let writes=0,revision=7,inspected;
 const received=new Promise(resolve=>{inspected=resolve;});
 const reply=body=>{
  if(body.operation==='inspect'){inspected();return {status:200,body:{zone_id:'local-a',revision,label_id:'fixture',choices:{[motionA]:{decision:'unreviewed',status:'ready'}}}};}
  writes++;return {status:200,body:{zone_id:'local-a',revision:++revision,label_id:'fixture',entity:motionA,decision:'relevant',status:'saved'}};
 };
 const j=await normalSettingsJourney({directRouteMount:true,directZoneEditor:true,directMotion:true,directRelevanceJourney:true,directSecondZone:true,directMembers:[
  {id:motionA,platform:'zwave_js',metadataId:'motion/private/'+motionA,state:'on',attrs:{device_class:'motion',friendly_name:'Motion A'}}
 ],relevanceLocalReply:reply}),{f,scope}=j;
 try{
  await j.selectZone(anchor);await j.menu('native-editor');
  const get=text=>j.nativeHost.querySelectorAll('button').find(row=>row.textContent===text);
  const click=button=>{const ancestors=[];for(let n=button;n;n=n.parentNode)ancestors.push(n);
   button.click({isTrusted:true,type:'click',currentTarget:button,eventPhase:2,composedPath:()=>ancestors});};
  let before=f.events.length;const inspect=get('Relevanz anzeigen');assert(inspect);click(inspect);await received;assert.equal(f.events.length,before+3);await settle();
  const choice=get('Für Auswertung verwenden');assert(choice&&!choice.disabled);const old=choice.parentNode,foreign=f.document.createElement('div');f.document.body.append(foreign);
  before=f.events.length;foreign.append(choice);f.tick();old.append(choice);f.tick();
  assert(scope.connection.connected);assert.equal(f.events.length,before);
  click(choice); for(let i=0;i<200&&(get('Relevanz erneut prüfen')??get('Relevanz anzeigen'))?.disabled;i++)await new Promise(ok=>setTimeout(ok,1));
  assert(!(get('Relevanz erneut prüfen')??get('Relevanz anzeigen'))?.disabled,'exact local operation settled');
  console.log('RELEVANCE_CHOICE_OBSERVED_ABA='+JSON.stringify(plain(f.events.slice(before).map(e=>Array.isArray(e)?[e[0],e[1]?.operation]:e))));
  assert.equal(writes,0,'observed foreign physical choice must not write after same old button restored');
  assert(!get('Für Auswertung verwenden')||get('Für Auswertung verwenden').disabled,'old receipt must not offer again');
 }finally{await j.stop(scope);}
});

test('direct relevance fresh deliberate inspect recovers after old choice physical receipt retires',{timeout:15000},async()=>{
 let writes=0,revision=7,inspections=0,initialInspect,freshInspect,chosen;
 const initialReceipt=new Promise(resolve=>{initialInspect=resolve;}),freshReceipt=new Promise(resolve=>{freshInspect=resolve;}),choiceReceipt=new Promise(resolve=>{chosen=resolve;});
 const reply=body=>{
  if(body.operation==='inspect'){assert(inspections<2);(inspections++===0?initialInspect:freshInspect)();return {status:200,body:{zone_id:'local-a',revision,label_id:'fixture',choices:{[motionA]:{decision:'unreviewed',status:'ready'}}}};}
  assert.equal(body.operation,'choose');writes++;chosen();return {status:200,body:{zone_id:'local-a',revision:++revision,label_id:'fixture',entity:motionA,decision:'relevant',status:'saved'}};
 };
 const j=await normalSettingsJourney({directRouteMount:true,directZoneEditor:true,directMotion:true,directRelevanceJourney:true,directSecondZone:true,directMembers:[
  {id:motionA,platform:'zwave_js',metadataId:'motion/private/'+motionA,state:'on',attrs:{device_class:'motion',friendly_name:'Motion A'}}
 ],relevanceLocalReply:reply}),{f,scope}=j;
 try{
  await j.selectZone(anchor);await j.menu('native-editor');
  const get=text=>j.nativeHost.querySelectorAll('button').find(row=>row.textContent===text);
  const click=button=>{const ancestors=[];for(let n=button;n;n=n.parentNode)ancestors.push(n);
   button.click({isTrusted:true,type:'click',currentTarget:button,eventPhase:2,composedPath:()=>ancestors});};
  let before=f.events.length;const inspect=get('Relevanz anzeigen');assert(inspect);click(inspect);await initialReceipt;assert.equal(f.events.length,before+3);await settle();
  const choice=get('Für Auswertung verwenden');assert(choice&&!choice.disabled);const old=choice.parentNode,foreign=f.document.createElement('div');f.document.body.append(foreign);
  before=f.events.length;foreign.append(choice);f.tick();old.append(choice);f.tick();
  assert(scope.connection.connected);assert.equal(f.events.length,before);
  click(choice); for(let i=0;i<200&&(get('Relevanz erneut prüfen')??get('Relevanz anzeigen'))?.disabled;i++)await new Promise(ok=>setTimeout(ok,1));
  assert(!(get('Relevanz erneut prüfen')??get('Relevanz anzeigen'))?.disabled,'exact local operation settled');
  console.log('RELEVANCE_CHOICE_OBSERVED_ABA='+JSON.stringify(plain(f.events.slice(before).map(e=>Array.isArray(e)?[e[0],e[1]?.operation]:e))));
  assert.equal(writes,0,'observed foreign physical choice must not write after same old button restored');
  assert(!get('Für Auswertung verwenden')||get('Für Auswertung verwenden').disabled,'old receipt must not offer again');
  const refresh=get('Relevanz erneut prüfen')??get('Relevanz anzeigen');assert(refresh&&!refresh.disabled);
  before=f.events.length;click(refresh);await freshReceipt;assert.equal(f.events.length,before+3);await settle();
  const fresh=get('Für Auswertung verwenden');assert(fresh&&fresh!==choice&&!fresh.disabled);
  click(choice);await settle();assert.equal(f.events.length,before+3);
  click(fresh);await choiceReceipt;assert.equal(f.events.length,before+6);await settle();
  assert.equal(writes,1);assert(routeText(j.nativeHost).includes('Für Auswertung gespeichert.'));
 }finally{await j.stop(scope);}
});


test('direct relevance V3 same private anchor root identity observed withdrawal retires receipt, no extra member choice',async()=>{
 const x=await localRelevanceHarness();try{
  const first=await x.inspect();assert.equal(first.status,'current');assert(first.receipt.current());
  const live=x.f.root.hass.entities[anchor],prior=x.events().length;
  live.unique_id='replaced-current-root';x.f.tick();
  assert(!first.receipt.current());delete live.unique_id;
  assert(!first.receipt.current());
  assert.equal((await x.choose(first.receipt.rows[0])).status,'unavailable');
  assert.equal(x.events().length,prior);
  const fresh=await x.inspect();assert(fresh.receipt.current());assert.equal(x.events().length,prior+3);
  assert.equal((await x.choose(fresh.receipt.rows[0])).status,'current');assert.equal(x.writes(),1);
  assert.equal(x.events().length,prior+6);
 }finally{await x.stop();}
});

const motionA='binary_sensor.motion_a',motionB='binary_sensor.motion_b',motionAnchorB='binary_sensor.fixture_b';
function motionLocalMapping(body){
 if(body.operation==='revalidate')return {current:true};
 assert.equal(body.operation,'prepare');assert.match(body.nonce,/^[a-f0-9]{32}$/);
 const expected=[['fixture',motionA],['fixture_b',motionB]],crypto=require('node:crypto'),matches={};
 assert.equal(body.zones.length,2);
 for(const [i,[label,entity]] of expected.entries()){
  const digest=crypto.createHash('sha256').update('PilotSuite motion candidate identity v1\0'+JSON.stringify([body.nonce,'binary_sensor','zwave_js','motion/private/'+entity])).digest('hex');
  assert.deepEqual(body.zones[i],{label_id:label,candidates:[{entity,digest}]});
  matches['local-'+i]={label_id:label,revision:7,retained:{[entity]:'relevant'}};
 }
 return {authority:'mapping_only',evidence:'conditional_local_identity_at_read',matches};
}
function stockMotionRows(request){
 const start=Date.parse(request.start_time)/1000,point=(at,s)=>({lu:at,lc:at,s,a:{device_class:'motion'}});
 assert.deepEqual(plain(request),{type:'history/history_during_period',entity_ids:[motionA,motionB],start_time:new Date(Date.parse(request.end_time)-21600000).toISOString(),
  end_time:request.end_time,include_start_time_state:true,minimal_response:false,no_attributes:false,significant_changes_only:false});
 return {[motionA]:[point(start,'off'),point(start+10,'on')],[motionB]:[point(start,'off'),point(start+20,'on')]};
}
async function motionOwnerHarness(overrides={}){
 const x=await directOwnerFixture({directMotion:true,directSecondZone:true,directMembers:[
  {id:motionA,platform:'zwave_js',metadataId:'motion/private/'+motionA,state:'on',attrs:{device_class:'motion'}},
  {id:motionB,platform:'zwave_js',metadataId:'motion/private/'+motionB,state:'off',attrs:{device_class:'motion'},labels:['fixture_b']}
 ],motionLocalReply:motionLocalMapping,motionReply:stockMotionRows,...overrides});
 const {f,watch,run}=x,scope=await finishDirectOwner(run(),watch);assert(scope);
 const s=f.sandbox,doc=f.document,native=s.nativeHost;
 native.ownerDocument=doc;native.parentNode=doc;native.isConnected=true;
 const section=s.E('section'),button=s.E('button');
 section.ownerDocument=doc;section.parentNode=native;button.ownerDocument=doc;button.parentNode=section;button.tagName='BUTTON';
 s.stockView={route:'native-brain',appDirect:true,anchor:null,section};s.view='native-brain';s.nativeFacade=scope;
 const mark=f.events.length;let pending=true,receipt=true,retired=0;
 const make=()=>Object.freeze({opener:button,event:{isTrusted:true,type:'click',currentTarget:button,eventPhase:2,composedPath:()=>[button,section,native,doc]},
  isCurrent:()=>pending,receiptCurrent:()=>receipt,onRetired:()=>{retired++;}});
 const request=Object.freeze({anchors:Object.freeze([anchor,motionAnchorB])});
 const read=(custody=make(),q=request)=>scope.readDirectStockMotionOverview(q,custody);
 return {f,scope,request,make,read,button,section,mark,pending:v=>{pending=v;},receipt:v=>{receipt=v;},
  retireCount:()=>retired,events:()=>f.events.slice(mark),stop:async()=>{scope.retireDirectStock();await finishDirectOff(watch,4);}};
}
test('direct motion owner exact trusted overview one fixed Recorder read and one local revalidation',async()=>{
 const x=await motionOwnerHarness(),{scope}=x;try{
  const c=x.make(),answer=await x.read(c);
  assert(answer,'expected admitted bounded read');assert(answer.current());x.pending(false);assert(answer.current());
  assert.equal(answer.summary.schema,'pilotsuite-motion-routes/1');assert.equal(answer.summary.window_hours,6);
  assert.deepEqual(plain(answer.summary.zones),[{a:anchor,b:motionAnchorB,confirmed:false,a_to_b:1,b_to_a:0}]);
  assert.equal(answer.summary.fullCoverage,false);assert.equal(answer.summary.assigned_inputs,2);
  assert(!JSON.stringify(answer).includes('motion/private/'));assert(!JSON.stringify(answer).includes(motionA));
  assert.equal(scope.callWS,undefined);assert.equal(scope.connection.sendMessagePromise,undefined);
  const events=x.events();assert.equal(events.length,5);assert.equal(events[0],'attest');assert.equal(events[1],'auth/current_user');
  assert.equal(events[2][0],'motion-local');assert.equal(events[2][1].operation,'prepare');
  stockMotionRows(events[3]);assert.deepEqual(events[4],['motion-local',{operation:'revalidate',zones:[
   {zone_id:'local-0',revision:7,label_id:'fixture',relevant:[motionA]},{zone_id:'local-1',revision:7,label_id:'fixture_b',relevant:[motionB]}
  ]}]);
  x.pending(true);assert.equal(await x.read(c),null);assert.equal(x.events().length,5);
  // Same physical selected owner may update values without retiring an at-read receipt.
  x.f.root.hass.states[motionA]={entity_id:motionA,state:'off',attributes:{device_class:'motion'}};
  x.f.tick();assert(answer.current());
  const live=x.f.root.hass.entities[motionA];live.unique_id='contradiction';x.f.tick();assert(!answer.current());delete live.unique_id;
  assert(!answer.current());
 }finally{await x.stop();}
});
test('direct motion owner denies untrusted selected anchor and partial/foreign local mapping before Recorder',async()=>{
 const x=await motionOwnerHarness();try{
  const c=x.make();c.event.isTrusted=false;assert.equal(await x.read(c),null);
  assert.equal(await x.read(x.make(),Object.freeze({anchors:Object.freeze([anchor,'binary_sensor.other'])})),null);
  x.f.sandbox.stockView.anchor=anchor;assert.equal(await x.read(),null);x.f.sandbox.stockView.anchor=null;
  assert.deepEqual(x.events(),[]);
 }finally{await x.stop();}
 const y=await motionOwnerHarness({motionLocalReply:body=>{const out=motionLocalMapping(body);out.matches['local-1'].retain='extra';return out;}});
 try{assert.equal(await y.read(),null);assert.equal(y.events().length,3);assert.equal(y.events()[2][1].operation,'prepare');}finally{await y.stop();}
 const z=await motionOwnerHarness({motionLocalReply:body=>{const out=motionLocalMapping(body);out.matches['local-1'].retained[motionB]='ignored';return out;}});
 try{assert.equal(await z.read(),null);assert.equal(z.events().length,3);}finally{await z.stop();}
 const p=await motionOwnerHarness({directPartial:true});try{assert.equal(await p.read(),null);assert.deepEqual(p.events(),[]);}finally{await p.stop();}
});
test('direct motion owner held actual Recorder fence survives observed withdrawal and restoration',async()=>{
 let resolve,called;const held=new Promise(r=>{resolve=r;}),sent=new Promise(r=>{called=r;});
 const x=await motionOwnerHarness({motionReply:packet=>{called(packet);return held;}});
 let work;try{
  work=x.read();const packet=await sent;assert.equal(x.events().length,4);
  const row=x.f.root.hass.entities[motionA];row.hidden=true;x.f.tick();row.hidden=undefined;
  assert.equal(await x.read(),null);assert.equal(x.events().length,4);
  resolve(stockMotionRows(packet));assert.equal(await work,null);assert.equal(x.events().length,4);
 }finally{resolve({});await x.stop();}
});
test('direct motion owner hard deadline checked after physical reply and local revision disagreement',async()=>{
 let now=0;
 const x=await motionOwnerHarness({motionReply:packet=>{now=12000;return stockMotionRows(packet);}});
 try{x.f.sandbox.performance={now:()=>now};assert.equal(await x.read(),null);assert.equal(x.events().length,4);}finally{await x.stop();}
 const y=await motionOwnerHarness({motionLocalReply:body=>body.operation==='revalidate'?{current:false}:motionLocalMapping(body)});
 try{assert.equal(await y.read(),null);assert.equal(y.events().length,5);}finally{await y.stop();}
 const z=await motionOwnerHarness({motionLocalReply:body=>{if(body.operation==='revalidate'){now=12000;return {current:true};}return motionLocalMapping(body);}});
 try{now=0;z.f.sandbox.performance={now:()=>now};assert.equal(await z.read(),null);assert.equal(z.events().length,5);}finally{await z.stop();}
});

test('direct motion owner rejects local prepare send after observed hard-deadline encoding crossing',async()=>{
 let now=0;
 const x=await motionOwnerHarness();
 try{
  x.f.sandbox.performance={now:()=>now};
  const Genuine=x.f.sandbox.TextEncoder;
  x.f.sandbox.TextEncoder=class extends Genuine{
   encode(text){const bytes=super.encode(text);if(text.startsWith('{"operation":"prepare"'))now=12000;return bytes;}
  };
  assert.equal(await x.read(),null);
  assert.deepEqual(x.events(),['attest','auth/current_user']);
 }finally{await x.stop();}
});

test('direct motion owner rejects local revalidate send after observed hard-deadline encoding crossing',async()=>{
 let now=0;
 const x=await motionOwnerHarness();
 try{
  x.f.sandbox.performance={now:()=>now};
  const Genuine=x.f.sandbox.TextEncoder;
  x.f.sandbox.TextEncoder=class extends Genuine{
   encode(text){const bytes=super.encode(text);if(text.startsWith('{"operation":"revalidate"'))now=12000;return bytes;}
  };
  assert.equal(await x.read(),null);
  const events=x.events();assert.equal(events[0],'attest');assert.equal(events[1],'auth/current_user');
  assert.equal(events[2][1].operation,'prepare');stockMotionRows(events[3]);assert.equal(events.length,4);
 }finally{await x.stop();}
});

test('direct motion owner exact once retirement notice on raw UID-only observed loss, fresh deliberate read',async()=>{
 const x=await motionOwnerHarness();try{
  const c=x.make();const bad=Object.freeze({...c,onRetired:null});
  assert.equal(await x.read(bad),null);assert.deepEqual(x.events(),[]);
  const first=await x.read(),publication=x.scope.readDirectStockPublication();
  assert(first?.current());assert.equal(x.retireCount(),0);x.pending(false);
  const live=x.f.root.hass.entities[motionA];live.unique_id='contradiction';
  // Same public membership/value; only the private batch witness notices.
  x.f.tick();assert.equal(x.retireCount(),1);assert(!first.current());
  assert.equal(x.scope.readDirectStockPublication().current,publication.current);
  delete live.unique_id;x.f.tick();assert.equal(x.retireCount(),1);assert(!first.current());
  x.pending(true);const second=await x.read();assert(second?.current());assert.equal(x.retireCount(),1);
  assert.equal(x.events().filter(row=>row?.type==='history/history_during_period').length,2);
  x.receipt(false);x.f.tick();assert.equal(x.retireCount(),2);assert(!second.current());
  x.receipt(true);assert(!second.current());assert.equal(x.retireCount(),2);
 }finally{await x.stop();}
});

test('direct W explicit overview named rule custody shares selected owner reads without opening selected route or foreign opener',async()=>{
 const output='light.overview_fixture_b',config={...metaConfig(),mode:'single',actions:[{action:'light.turn_on',target:{entity_id:output}}]};
 const j=await normalSettingsJourney({...directMetadataFlags,directMembers:[metaRuleSpec(),{id:output,platform:'fixture',state:'on',
  attrs:{friendly_name:'B Ziel'},labels:['fixture_b']}],metadataReply:req=>req.type==='automation/config'?{config}:
  req.type==='trace/list'?metaList().map((row,i)=>i===0?{...row,not_triggered:false}:row):{...metaTrace(),config}}),{f,scope}=j;
 try{
  await j.menu('native-brain');await turn();const entry=j.brainMounts.at(-1),mount=j.metadataMounts.at(-1);
  assert(entry&&mount);if(j.directSelection()!==null){entry.view.dataset.brainLevel='overview';entry.opts.onOverview();entry.opts.onLevelChange('overview');}
  assert.equal(j.directSelection(),null);
  const mark=f.events.length,button=routeButton(j.nativeHost,'Regelpfad prüfen'),box=button?.parentNode;
  assert(box&&!box.hidden);assert.equal(mount.options.canReadSelectedFacts(summaryRequest(),()=>true),false);
  box.open=true;box.ontoggle();const choice=box.children.find(row=>row.tag==='select');
  assert(choice&&button);choice.value=metadataRule;choice.onchange();
  assert(!button.disabled);assert.equal(f.events.length,mark);assert(mount.options.canReadOverviewFacts(summaryRequest(),()=>true));
  const submit=(opener,trust=true)=>{
   const path=[];for(let n=opener;n;n=n.parentNode??n.host)path.push(n);
   const event={type:'click',isTrusted:trust,currentTarget:opener,eventPhase:2,composedPath:()=>path};
   opener.onclick(event);event.currentTarget=null;event.eventPhase=0;
  };
  const foreign=f.document.createElement('button');f.document.body.append(foreign);
  foreign.setAttribute('data-stock-overview-rule-anchor',anchor);foreign.setAttribute('data-stock-overview-rule-entity',metadataRule);
  foreign.setAttribute('data-stock-overview-rule-control','facts');
  assert.equal(await mount.options.readOverviewFacts(summaryRequest(),Object.freeze({opener:foreign,
   event:{type:'click',isTrusted:true,currentTarget:foreign,eventPhase:2,composedPath:()=>[foreign,f.document.body,f.document]},
   isCurrent:()=>true,receiptCurrent:()=>true})),null);foreign.remove();
  const sibling=f.document.createElement('button');mount.host.children[0].append(sibling);
  sibling.setAttribute('data-stock-overview-rule-anchor',anchor);sibling.setAttribute('data-stock-overview-rule-entity',metadataRule);sibling.setAttribute('data-stock-overview-rule-control','facts');
  assert.equal(await mount.options.readOverviewFacts(summaryRequest(),Object.freeze({opener:sibling,
   event:{type:'click',isTrusted:true,currentTarget:sibling,eventPhase:2,composedPath:()=>[sibling,mount.host.children[0],mount.host,f.document]},
   isCurrent:()=>true,receiptCurrent:()=>true})),null);sibling.remove();
  submit(button,false);await turn();assert.equal(f.events.length,mark);
  submit(button);await waitForCount(f.events,mark+4);await turn();await settle();
  assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',{type:'automation/config',entity_id:metadataRule},
    {type:'trace/list',domain:'automation',item_id:metadataKey}]);
  assert.deepEqual(plain(entry.opts.readOverviewRulePair()),{from:anchor,to:BAnchor,rule:metadataRule,step:'action/0',kind:'configured'});
  assert.equal(entry.drills.length,0);assert.equal(entry.configured.length,0);assert.equal(j.directSelection(),null);
  const trace=box.querySelectorAll('button').find(row=>row.textContent.startsWith('Regelspur vom ')),prior=f.events.length;
  assert(trace);submit(trace);await waitForCount(f.events,prior+3);await turn();await settle();
  assert.deepEqual(plain(f.events.slice(prior)),['attest','auth/current_user',{type:'trace/get',domain:'automation',item_id:metadataKey,run_id:metadataRunId}]);
  assert.equal(entry.opts.readOverviewRulePair()?.kind,'configured','incomplete inert trace cannot upgrade an actual path');assert.equal(entry.runs.length,0);
  entry.opts.onDrill(anchor);assert.equal(j.directSelection(),anchor);assert.equal(mount.options.canReadOverviewFacts(summaryRequest(),()=>true),false);
  assert.equal(entry.opts.readOverviewRulePair(),null);assert(mount.options.canReadSelectedFacts(summaryRequest(),()=>true));assert.equal(j.watch.pending.length,4);
 }finally{await j.stop(scope);}
});

test('independent focused current media volume/source withdrawal while sibling remains',async()=>{
 for(const mode of ['volume','source']){
  const id='media_player.sonos',baseMask=1|4|2048;
  const spec={id,platform:'sonos',state:'playing',attrs:{supported_features:baseMask,group_members:[id],volume_level:.4,source:'Radio',source_list:['Radio','Line In']}};
  const {f,watch,run}=await directTypedFixture({directMembers:[spec]}),scope=await finishDirectOwner(run(),watch);assert(scope);
  const control=typedControl(scope,id),find=()=>mode==='volume'?directFind(control,n=>n.tag==='input'):directFind(control,n=>n.tag==='select');
  const node=find();assert(node&&!node.disabled);const attrs=f.root.hass.states[id].attributes,mark=f.events.length;
  const setValue=()=>{node.value=mode==='volume'?'50':'Line In';};
  f.document.activeElement=node;
  attrs.supported_features=baseMask-(mode==='volume'?4:2048);f.tick();
  const during={same:find()===node,disabled:node.disabled===true,aria:node.attrs['aria-disabled']??null};
  attrs.supported_features=baseMask;f.tick();setValue();directChange(node);await settle();
  const wire=plain(f.events.slice(mark));console.log('INDEPENDENT_FOCUSED_ABA '+JSON.stringify({mode,during,wire,focused:f.document.activeElement===node}));
  assert.equal(wire.length,0);assert(during.same&&during.aria==='true');
  scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
});

test('lane3 finite media stale unfocused slider observed loss during another physical flight',async()=>{
 const a='media_player.sonos_a',b='media_player.sonos_b',mask=1|4;
 let release,entered;const pending=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok);
 const specs=[a,b].map(id=>({id,platform:'sonos',state:'playing',attrs:{supported_features:mask,group_members:[id],volume_level:.4}}));
 const {f,watch,run}=await directTypedFixture({directMembers:specs,onService:async(_f,args)=>{if(args[2].entity_id===a){entered();await gate;}}});
 const scope=await finishDirectOwner(run(),watch);
 try{
  const cA=typedControl(scope,a),cB=typedControl(scope,b),pause=directFind(cA,n=>n.textContent==='Pause'),slider=directRange(cB,'Lautstärke');
  assert(pause&&!pause.disabled&&!slider.disabled);
  f.document.activeElement=pause;clickSource(pause);await pending;
  const before=f.events.length,attrs=f.root.hass.states[b].attributes;
  attrs.supported_features=1;f.tick();attrs.supported_features=mask;f.tick();
  assert(scope.connection.connected);assert.equal(f.events.length,before);
  release();for(let i=0;i<20;i++)await settle();
  slider.value='55';directChange(slider);for(let i=0;i<20;i++)await settle();
  const actual=plain(f.events.slice(before));console.log('MEDIA_UNFOCUSED_PENDING_OBSERVED_ABA='+JSON.stringify(actual));
  assert(!actual.some(e=>Array.isArray(e)&&e[0]==='service'),'observed old slider loss must remain sticky during unrelated pending flight');
 }finally{release();scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
});

test('direct media fresh render after unrelated physical flight preserves sticky old withdrawal',async()=>{
 const a='media_player.sonos_a',b='media_player.sonos_b',mask=1|4;
 let release,entered;const pending=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok);
 const specs=[a,b].map(id=>({id,platform:'sonos',state:'playing',attrs:{supported_features:mask,group_members:[id],volume_level:.4}}));
 const {f,watch,run}=await directTypedFixture({directMembers:specs,onService:async(_f,args)=>{if(args[2].entity_id===a){entered();await gate;}}});
 const scope=await finishDirectOwner(run(),watch);assert(scope);
 try{
  const cA=typedControl(scope,a),cB=typedControl(scope,b),pause=directFind(cA,n=>n.textContent==='Pause'),slider=directRange(cB,'Lautstärke'),initial=f.events.length;
  assert(pause&&!pause.disabled&&slider&&!slider.disabled);
  f.document.activeElement=pause;clickSource(pause);await pending;
  assert.deepEqual(plain(f.events.slice(initial)),['attest','auth/current_user',['service','media_player','media_pause',{entity_id:a}]]);
  const before=f.events.length,attrs=f.root.hass.states[b].attributes;
  attrs.supported_features=1;f.tick();assert.equal(directRange(cB,'Lautstärke'),slider);assert(slider.disabled);
  attrs.supported_features=mask;f.tick();assert.equal(directRange(cB,'Lautstärke'),slider);assert(slider.disabled);
  assert(scope.connection.connected);assert.equal(f.events.length,before);
  slider.value='55';directChange(slider);await settle();assert.equal(f.events.length,before);
  release();for(let i=0;i<20;i++)await settle();
  directChange(slider);for(let i=0;i<20;i++)await settle();assert.equal(f.events.length,before);
  f.document.activeElement=null;f.tick();
  const fresh=directRange(cB,'Lautstärke');assert(fresh&&fresh!==slider&&!fresh.disabled);
  directChange(slider);await settle();assert.equal(f.events.length,before);
  fresh.value='55';directChange(fresh);for(let i=0;i<20;i++)await settle();
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',['service','media_player','volume_set',{entity_id:b,volume_level:.55}]]);
 }finally{release();scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
});

test('direct overview actual extracted effect owner and pure cross-zone projector share only exact B target, context-only loss refreshes existing local delivery',async()=>{
 const x=await selectedEffectFixture(()=>{},{overview:true}),{f,scope,receipt,facts,rule,timer,output,request,overviewRoute}=x,wire=f.events.length;
 let updates=0,listener=null;
 try{
  assert.equal(typeof receipt.readCurrentEffect,'function');
  assert.equal(scope.readCurrentEffect,undefined);
  assert.equal(receipt.readCurrentEffect(Object.freeze({...request,outputAnchor:anchor})),null,'same-zone request under overview ticket denied');
  assert.equal(receipt.readCurrentEffect(Object.freeze({...request,outputAnchor:'binary_sensor.foreign'})),null);
  const missing={...request};delete missing.outputAnchor;assert.equal(receipt.readCurrentEffect(Object.freeze(missing)),null);
  const lib=await effectProjectionLib(),pub=scope.readDirectStockPublication(),bound=Object.freeze({...facts,traceRead:receipt});
  const historic=lib.projectDirectStockBrainTrace(pub,anchor,rule,bound,receipt.runId,()=>true,scope.readDirectStockPublication);assert.equal(historic?.status,'historical-finished');
  assert.equal(lib.projectDirectStockBrainLiveEffect(pub,anchor,rule,bound,receipt.runId,()=>true,scope.readDirectStockPublication,receipt.readCurrentEffect),null,'old selected export remains same-zone');
  const pair=Object.freeze({from:anchor,to:BAnchor,rule,step:historic.rendererHistorical.action_path,kind:'historical'});
  const effect=lib.projectDirectStockBrainOverviewEffect(pub,anchor,rule,bound,receipt.runId,()=>true,scope.readDirectStockPublication,receipt.readCurrentEffect,pair);
  assert(effect&&effect.current());assert.deepEqual(plain(effect.currentPair()),{...pair,kind:'current'});assert.equal(effect.currentPairs,undefined);
  listener=scope.watchDirectStockPublication(v=>{assert.deepEqual(plain(v),plain(pub));updates++;return true;},()=>{});assert(listener);
  f.tick();const count=updates,timers=f.timers(),original=f.root.hass.states[output];
  f.root.hass.states[output]={...original,context:{...original.context,id:'foreign'}};
  assert.deepEqual(plain(scope.readDirectStockPublication()),plain(pub));f.tick();
  assert.equal(updates,count+1);assert.equal(effect.currentPair(),null);assert(receipt.current());
  f.root.hass.states[output]=original;f.tick();assert.equal(updates,count+1);assert.equal(effect.currentPair(),null);
  assert.equal(f.events.length,wire);assert.deepEqual(f.timers(),timers);assert.equal(overviewRoute.anchor,null);
 }finally{listener?.stop();await x.stop();}
});
test('direct overview effect owner rejects shared B output and spends actual overview route after accepted receipt',async()=>{
 const shared=await selectedEffectFixture(({specs,output})=>{specs.find(row=>row.id===output).labels=['fixture','fixture_b'];},{overview:true});
 try{assert.equal(shared.receipt.readCurrentEffect(shared.request),null);}finally{await shared.stop();}
 const x=await selectedEffectFixture(()=>{},{overview:true}),wire=x.f.events.length;
 try{
  const sample=x.receipt.readCurrentEffect(x.request);assert(sample?.current()&&sample.leaseCurrent());
  x.overviewRoute.anchor=anchor;assert.equal(sample.current(),false);assert.equal(x.receipt.current(),false);
  x.overviewRoute.anchor=null;assert.equal(sample.current(),false);assert.equal(x.receipt.readCurrentEffect(x.request),null);
  assert.equal(x.f.events.length,wire);
 }finally{await x.stop();}
});

test('direct selected zone end role lives on exact current stock owner lease without new read or service',async()=>{
 const id='script.fixture_end',role='pilotsuite_zone_end',spec={id,platform:'script',state:'off',attrs:{friendly_name:'Original Abschaltung'},labels:['fixture',role]};
 const flags={directZoneEnd:true,directMembers:[spec],directSecondZone:true};
 const initial=await directOwnerFixture(flags),{f,watch,run}=initial,scope=await finishDirectOwner(run(),watch);assert(scope);
 const prior=scope.readDirectStockPublication(),zone=p=>p.zones.find(z=>z.id===anchor);
 assert.equal(zone(prior).endScript,id);assert.equal(prior.zones.filter(z=>z.endScript).length,1);const mark=f.events.length;
 assert.equal(mark,5);assert.equal(watch.pending.length,4);assert.equal(scope.mountDirectStockControl({anchor,entity:id,name:'Original Abschaltung',isCurrent:()=>true}),null);
 let delivered=[];const receipt=scope.watchDirectStockPublication(p=>{delivered.push(zone(p).endScript);return true;},()=>{});assert(receipt);
 f.root.hass.states[id]={...f.root.hass.states[id],state:'unknown'};f.tick();assert.equal(zone(scope.readDirectStockPublication()).endScript,undefined);
 assert(prior.current());assert.equal(delivered.at(-1),undefined);
 f.root.hass.states[id]={...f.root.hass.states[id],state:'off'};f.tick();assert.equal(zone(scope.readDirectStockPublication()).endScript,id);
 assert.equal(delivered.at(-1),id);assert.equal(f.events.length,mark);
 const row=f.root.hass.entities[id],labels=row.labels;row.labels=['fixture'];f.tick();assert.equal(prior.current(),false);
 row.labels=labels;assert.equal(scope.readDirectStockPublication(),null);assert.equal(f.events.length,mark);
 receipt.stop();await finishDirectOff(watch,4);f.assertPassive();
 for(const problem of ['hidden-duplicate','shared','unknown']){
  const rows=[{...spec,labels:[...spec.labels]}];
  if(problem==='hidden-duplicate')rows.push({...spec,id:'script.hidden_duplicate',hiddenBy:'user'});
  if(problem==='shared')rows[0].labels.push('fixture_b');
  if(problem==='unknown')rows[0].state='unknown';
  const j=await directOwnerFixture({...flags,directMembers:rows}),other=await finishDirectOwner(j.run(),j.watch);assert(other);
  assert.equal(zone(other.readDirectStockPublication()).endScript,undefined,problem);
  assert.equal(j.f.events.length,5);other.retireDirectStock();await finishDirectOff(j.watch,4);j.f.assertPassive();
 }
});

test('direct selected zone end category uses full source with optional compact absence; observed contradiction retires exact owner',async t=>{
 const id='script.fixture_end',flags={directZoneEnd:true,directMembers:[{id,platform:'script',state:'off',attrs:{friendly_name:'Original Abschaltung'},labels:['fixture','pilotsuite_zone_end']}]};
 for(const scenario of ['initial','accessor','observed'])await t.test(scenario,async()=>{
  const j=await directOwnerFixture(flags),{f,watch,run}=j,row=f.root.hass.entities[id];
  if(scenario==='initial')row.entity_category='diagnostic';
  if(scenario==='accessor')Object.defineProperty(row,'entity_category',{configurable:true,enumerable:true,get(){assert.fail('never invoke compact category getter');}});
  if(scenario==='observed')delete row.entity_category;
  const scope=await finishDirectOwner(run(),watch);assert.equal(f.events.length,5);
  try{if(scenario==='observed'){
   assert(scope);const first=scope.readDirectStockPublication();assert.equal(first.zones[0].endScript,id);assert(first.current());
   row.entity_category='diagnostic';f.tick();assert.equal(first.current(),false);delete row.entity_category;
   assert.equal(scope.readDirectStockPublication(),null);assert.equal(f.events.length,5);
  }else assert.equal(scope,null,scenario);
  }finally{scope?.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
 });
});


test('direct first-zone setup genuine stock owner is setup only, one fixed navigation, no second grant or wire',async()=>{
 for(const mode of ['missing_root_label','no_zone'])for(const [caption,path] of [['HA-Labels öffnen','/config/labels'],['HA-Bereiche öffnen','/config/areas'],['HA-Helfer öffnen','/config/helpers']]){
  const j=await normalSettingsJourney({directRouteMount:true,directSetup:mode,directZoneEditor:true}),{f,scope}=j;
  try{
   assert.deepEqual(plain(scope.panelContract),{mode:'stock-setup',appDirect:true});
   const receipt=scope.readDirectStockSetup();assert(receipt?.current());assert.equal(receipt.status,mode);assert.equal(scope.readDirectStockPublication(),null);
   for(const method of ['callWS','states','readDirectStockZoneAssignments','mountDirectStockControl','openDirectStockOriginal','readDirectStockSelectedFacts','readDirectStockMotionOverview'])assert.equal(scope[method],undefined);
   const button=routeButton(j.nativeHost,caption);assert(button&&!button.disabled);const before=f.events.length;
   directJourneyExpected(f.events);assert.equal(j.watch.pending.length,4);assert.deepEqual(f.setupMessages,[]);
   for(const event of [directCreationEvent(button,{trusted:false}),directCreationEvent(button,{currentTarget:{}}),directCreationEvent(button,{phase:0}),directCreationEvent(button,{type:'keydown'}),directCreationEvent(button,{route:[button]})]){
    button.click(event);assert.deepEqual(f.setupMessages,[]);assert(!button.disabled);
   }
   j.setDirty(true);button.click(directCreationEvent(button));assert.deepEqual(f.setupMessages,[]);j.setDirty(false);
   button.click(directCreationEvent(button));for(const control of j.nativeHost.querySelectorAll('button'))if(control.textContent.startsWith('HA-'))control.click(directCreationEvent(control));
   assert.deepEqual(f.setupMessages,[[{type:'home-assistant/navigate',path},origin]]);
   assert.equal(f.events.length,before);
  }finally{await j.stop(scope);}
 }
});
test('direct setup only when exact validated empty root declaration, no malformed or duplicate-roster fallback',async()=>{
 for(const mode of ['duplicate','dangling','malformed']){
  const {f,watch,run}=await directOwnerFixture({directSetup:mode}),scope=await finishDirectOwner(run(),watch);
  assert.equal(scope,null,mode);await finishDirectOff(watch,4);directJourneyExpected(f.events);assert.deepEqual(f.setupMessages,[]);
 }
});
test('direct setup observed current root-label declaration / actor / physical removal denial is sticky, ordinary existing selector keeps one complete owner',async()=>{
 for(const why of ['label','root','role','watch','physical','sender']){
  const j=await normalSettingsJourney({directRouteMount:true,directSetup:'missing_root_label',directZoneEditor:true}),{f,scope}=j;
  try{
   const button=routeButton(j.nativeHost,'HA-Labels öffnen'),receipt=scope.readDirectStockSetup(),before=f.events.length,root=f.root.hass.entities[anchor],user=f.root.hass.user,send=f.parent.postMessage,home=button.parentNode;
   assert(button&&receipt.current());const foreign=f.document.createElement('div');f.document.body.append(foreign);
   if(why==='label')f.root.hass.labels.habitus_zone={label_id:'habitus_zone'};
   if(why==='root')root.labels.push('habitus_zone');
   if(why==='role')f.root.hass.user={...user,is_admin:false};
   if(why==='watch')j.watch.pending[0].callback({});
   if(why==='physical')foreign.append(button);
   if(why==='sender')f.parent.postMessage=()=>assert.fail('foreign sender');
   button.click(directCreationEvent(button));assert.deepEqual(f.setupMessages,[],why);
   if(why==='label')delete f.root.hass.labels.habitus_zone;
   if(why==='root')root.labels.pop();
   f.root.hass.user=user;f.parent.postMessage=send;
   if(why==='physical')home.append(button);
   button.click(directCreationEvent(button));assert.deepEqual(f.setupMessages,[],why+' restored');
   assert.equal(f.events.length,before);
  }finally{await j.stop(scope);}
 }
 const j=await normalSettingsJourney({directRouteMount:true,directSetup:'available',directZoneEditor:true}),{f,scope}=j;
 try{
  const prior=scope.readDirectStockPublication(),before=f.events.length;assert(prior.completeRoster&&prior.zones.length===1);assert.equal(scope.panelContract.mode,'stock');
  assert.equal(routeButton(j.nativeHost,'HA-Labels öffnen'),undefined);
  await j.menu('native-editor');const button=routeButton(j.nativeHost,'HA-Labels öffnen');assert(button);assert.equal(scope.readDirectStockPublication().current,prior.current);
  button.click(directCreationEvent(button));assert.deepEqual(f.setupMessages,[[{type:'home-assistant/navigate',path:'/config/labels'},origin]]);
  assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});

test('lane3 finite own undefined compact zone-end category must fail closed, not absent',async t=>{
 const id='script.fixture_end',flags={directZoneEnd:true,directMembers:[{id,platform:'script',state:'off',attrs:{friendly_name:'Original Abschaltung'},labels:['fixture','pilotsuite_zone_end']}]},found={};
 for(const scenario of ['initial-own-undefined','absent-to-own-undefined']){
  const j=await directOwnerFixture(flags),{f,watch,run}=j,row=f.root.hass.entities[id];
  if(scenario==='initial-own-undefined')Object.defineProperty(row,'entity_category',{configurable:true,enumerable:true,writable:true,value:undefined});
  else delete row.entity_category;
  const scope=await finishDirectOwner(run(),watch);assert.equal(f.events.length,5);
  try{
   if(scenario==='initial-own-undefined'){found.initialAdmitted=!!scope;found.initialRole=scope?.readDirectStockPublication()?.zones[0]?.endScript===id;}
   else{
    assert(scope);const first=scope.readDirectStockPublication();assert.equal(first.zones[0].endScript,id);assert(first.current());
    Object.defineProperty(row,'entity_category',{configurable:true,enumerable:true,writable:true,value:undefined});f.tick();
    found.observedStillCurrent=first.current();found.observedRole=scope.readDirectStockPublication()?.zones[0]?.endScript===id;
    delete row.entity_category;found.restoredStillCurrent=first.current();found.restoredRole=scope.readDirectStockPublication()?.zones[0]?.endScript===id;
   }
   assert.equal(f.events.length,5);
  }finally{scope?.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}
 }
 console.log('ZONE-END-UNDEFINED='+JSON.stringify(found));assert.deepEqual(found,{initialAdmitted:false,initialRole:false,observedStillCurrent:false,observedRole:false,restoredStillCurrent:false,restoredRole:false});
});
const selectedNumericId='sensor.fixture_selected_history';
const selectedNumericSpec=(attrs={})=>({id:selectedNumericId,platform:'fixture',state:'18.75',attrs:{device_class:'temperature',unit_of_measurement:'°C',...attrs}});
function selectedNumericRows(req){
 assert.deepEqual(plain(req),{type:'history/history_during_period',entity_ids:[selectedNumericId],
  start_time:new Date(Date.parse(req.end_time)-7200000).toISOString(),end_time:req.end_time,
  include_start_time_state:false,minimal_response:false,no_attributes:false,significant_changes_only:false});
 const start=Date.parse(req.start_time)/1000;
 return {[selectedNumericId]:['0','12.5','unknown','14.25'].map((s,i)=>({s,lu:start+(i+1)*20,a:{device_class:'temperature',unit_of_measurement:'°C',state_class:'measurement'}}))};
}
async function numericOwnerHarness(options={}){
 const x=await directOwnerFixture({directNumericHistory:true,directMembers:[selectedNumericSpec()],sensorHistoryReply:selectedNumericRows,...options});
 const {f,watch,run}=x,scope=await finishDirectOwner(run(),watch);assert(scope);
 const s=f.sandbox,doc=f.document,native=s.nativeHost,section=s.E('section'),host=s.E('div');native.append(section);section.append(host);
 s.stockView={route:'native-zones',appDirect:true,anchor,section};s.view='native-zones';s.nativeFacade=scope;
 const mark=f.events.length;let active=true;
 const member=scope.readDirectStockPublication().zones.find(z=>z.id===anchor).members.find(m=>m.id===selectedNumericId);
 const mount=()=>{const node=scope.mountDirectStockControl({anchor,entity:selectedNumericId,name:member.name,isCurrent:()=>active});if(node)host.append(node);return node;};
 const control=mount();if(control)await settle();
 const button=control?.children.find(n=>n.tag==='button'),status=control?.children.find(n=>n.attrs.role==='status'),chart=control?.children.find(n=>n.attrs['data-ps-stock-sensor-history']==='');
 const event=()=>({isTrusted:true,type:'click',currentTarget:button,eventPhase:2,composedPath:()=>[button,control,host,section,native,doc]});
 const click=(e=event())=>button?.onclick?.(e);
 return {f,scope,section,host,control,button,status,chart,event,click,mount,mark,events:()=>f.events.slice(mark),active:v=>{active=v;},
  stop:async()=>{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}};
}
test('direct selected numeric card mounts locally, exact one trusted stock history and shared actual chart, ordinary current State is separate',async()=>{
 const x=await numericOwnerHarness();try{
  assert(x.control&&x.button&&x.chart);assert.equal(x.scope.directStockSensorHistory,true);assert.equal(x.button.disabled,false);assert.equal(x.chart.hidden,true);assert.deepEqual(x.events(),[]);
  const wrong=x.event();wrong.isTrusted=false;await x.click(wrong);assert.deepEqual(x.events(),[]);
  const e=x.event();await x.click(e);await settle();
  const events=x.events();assert.equal(events.length,3);assert.deepEqual(events.slice(0,2),['attest','auth/current_user']);selectedNumericRows(events[2]);
  assert.equal(x.chart.hidden,false);const [svg,stamp]=x.chart.children;
  assert.equal(svg.tag,'svg');assert.equal(svg.children.filter(n=>n.tag==='path').length,0);
  assert.match(stamp.textContent,/14,25 °C/);assert(!stamp.textContent.includes('18,75'));
  assert.equal(svg.children.find(n=>Object.hasOwn(n.attrs,'data-ps-history-end-point')).attrs['data-value'],'14.25');
  x.f.root.hass.states[selectedNumericId]={entity_id:selectedNumericId,state:'21.75',attributes:{device_class:'temperature',unit_of_measurement:'°C'}};
  x.f.tick();assert.equal(x.chart.children[0],svg);assert.match(stamp.textContent,/14,25/);assert.equal(x.events().length,3);
  assert.equal(x.scope.readDirectStockPublication().zones[0].members.find(m=>m.id===selectedNumericId).numeric,'21.75');
  await x.click(e);assert.equal(x.events().length,3,'same trusted event is one use');
 }finally{await x.stop();}
});
test('direct selected numeric history denies false scope, partial and malformed current class without inviting extra read',async()=>{
 for(const options of [{directPartial:true},{directMembers:[selectedNumericSpec({unit_of_measurement:'banana'})]},{directMembers:[selectedNumericSpec({device_class:'enum'})]}]){
  const x=await numericOwnerHarness(options);try{assert(!x.button||x.button.hidden||x.button.disabled);assert.deepEqual(x.events(),[]);}finally{await x.stop();}
 }
 const x=await numericOwnerHarness();try{
  x.f.sandbox.stockView.anchor='binary_sensor.other';await x.click();assert.deepEqual(x.events(),[]);
 }finally{await x.stop();}
});
test('direct selected numeric held actor and physical Recorder loss deny before/after, observed restore cannot revive, exact fence until settlement',async t=>{
 for(const loss of ['pre-unit','post-route','post-physical','post-modal','post-zero-section','post-zero-chart-host','post-uid'])await t.test(loss,async()=>{
  let hold=false,release,entered;const gate=new Promise(ok=>release=ok),begin=new Promise(ok=>entered=ok);
  const x=await numericOwnerHarness({onAttest:()=>{if(hold&&loss==='pre-unit'){entered();return gate;}},
   sensorHistoryReply:async req=>{const rows=selectedNumericRows(req);if(hold&&loss!=='pre-unit'){entered();await gate;}return rows;}});
  try{
   assert(x.button);hold=true;const pending=x.click();await begin;
   const state=x.f.root.hass.states[selectedNumericId],route=x.f.sandbox.stockView,oldParent=x.button.parent,oldUrl=x.f.parent.location,
    oldSectionRects=x.section.getClientRects,oldControlRects=x.control.getClientRects,live=x.f.root.hass.entities[selectedNumericId];
   if(loss==='pre-unit')state.attributes.unit_of_measurement='°F';
   if(loss==='post-route')route.anchor='binary_sensor.other';
   if(loss==='post-physical')x.button.parent=null;
   if(loss==='post-modal')x.f.parent.location=new URL(origin+'/'+slug+'?dialog=other');
   if(loss==='post-zero-section')x.section.getClientRects=()=>[{width:0,height:0}];
   if(loss==='post-zero-chart-host')x.control.getClientRects=()=>[{width:0,height:0}];
   if(loss==='post-uid')live.unique_id='contradiction';
   x.f.tick();assert(x.chart.hidden);assert.equal(x.chart.children.length,0);
   state.attributes.unit_of_measurement='°C';route.anchor=anchor;x.button.parent=oldParent;x.f.parent.location=oldUrl;
   x.section.getClientRects=oldSectionRects;x.control.getClientRects=oldControlRects;delete live.unique_id;
   x.f.tick();await x.click();assert.equal(x.events().length,loss==='pre-unit'?1:3,'held exact physical lane denies another packet');
   const fresh=x.mount();assert(fresh);await settle();const next=fresh.children.find(n=>n.tag==='button');assert(next.disabled,'fresh mount cannot overlap physical flight');
   const event={isTrusted:true,type:'click',currentTarget:next,eventPhase:2,composedPath:()=>[next,fresh,x.host,x.section,x.f.sandbox.nativeHost,x.f.document]};
   await next.onclick(event);assert.equal(x.events().length,loss==='pre-unit'?1:3);
   release();await pending;await settle();assert(x.chart.hidden);assert.equal(x.chart.children.length,0);
   assert.equal(x.events().length,loss==='pre-unit'?1:3);x.f.tick();assert.equal(next.disabled,false);
   hold=false;await next.onclick({...event});await settle();assert.equal(x.events().length,(loss==='pre-unit'?1:3)+3);
  }finally{release();await x.stop();}
 });
});
test('direct selected numeric actual explicit same current admin role withdrawal retires owner, not a local chart only',async()=>{
 let demoted=false;const x=await numericOwnerHarness({actorReply:user=>demoted?{...user,is_admin:false}:user});
 try{assert(x.button);demoted=true;await x.click();await settle();assert.deepEqual(x.events(),['attest','auth/current_user']);
  assert.equal(x.scope.connection.connected,false);assert(x.chart.hidden);assert.equal(x.chart.children.length,0);
 }finally{await x.stop();}
});

test('direct selected numeric absolute deadline denies after held attestation, and after actual held Recorder keeps physical lane',async t=>{
 for(const post of [false,true])await t.test(post?'after actual packet':'before actual packet',async()=>{
  let hold=false,clock=100,entered,release;const gate=new Promise(ok=>release=ok),begin=new Promise(ok=>entered=ok);
  const x=await numericOwnerHarness({onAttest:()=>{if(hold&&!post){entered();return gate;}},
   sensorHistoryReply:async req=>{const rows=selectedNumericRows(req);if(hold&&post){entered();await gate;}return rows;}});
  try{
   assert(x.button);x.f.sandbox.performance={now:()=>clock};hold=true;const pending=x.click();await begin;clock=12101;x.f.tick();
   assert(x.chart.hidden);assert.equal(x.chart.children.length,0);assert(x.button.disabled);
   await x.click();assert.equal(x.events().length,post?3:1);
   release();await pending;await settle();assert(x.chart.hidden);assert.equal(x.events().length,post?3:1);
  }finally{release();await x.stop();}
 });
});

test('lane3 finite selected numeric empty or gapped Recorder must not claim recorded measurement points',async()=>{
 const found=[];
 for(const mode of ['empty','all gaps']){
  const x=await numericOwnerHarness({sensorHistoryReply:req=>mode==='empty'?{}:{[selectedNumericId]:[{s:'unknown',lu:Date.parse(req.start_time)/1000+20,a:{device_class:'temperature',unit_of_measurement:'°C',state_class:'measurement'}}]}});
  try{
   assert(x.button&&!x.button.disabled);await x.click();await settle();
   const out={mode,status:x.status.textContent,chart:x.chart.textContent,children:x.chart.children.length,wire:x.events().length};
   console.log('NUMERIC_EMPTY_COPY='+JSON.stringify(out));
   assert.equal(out.wire,3);assert.equal(out.children,0);assert.match(out.chart,/Keine passenden Messwerte/);
   found.push(out);
  }finally{await x.stop();}
 }
 for(const out of found)assert.doesNotMatch(out.status,/^Aufgezeichnete Messpunkte/,'no actual numerical point justifies affirmative status: '+out.mode);
});

test('direct selected numeric at-read copy distinguishes exact recorded, empty, all-gaps and historical device identity',async()=>{
 for(const mode of ['recorded','empty','all gaps']){
  const x=await numericOwnerHarness({sensorHistoryReply:req=>mode==='recorded'?selectedNumericRows(req):mode==='empty'?{}:
   {[selectedNumericId]:[{s:'unknown',lu:Date.parse(req.start_time)/1000+20,a:{device_class:'temperature',unit_of_measurement:'°C'}}]}});
  try{
   assert(x.button&&!x.button.disabled);await x.click();await settle();
   const expected=mode==='recorded'?'Aufgezeichnete Messpunkte zur Entitäts-ID':mode==='empty'?
    'Keine Recorder-Meldungen im Zeitraum für diese Entitäts-ID zurückgegeben':'Recorder-Meldungen ohne passenden Messwert für diese Entitäts-ID';
   assert.equal(x.status.textContent,expected+' · Frühere Gerätezuordnung und durchgängige Abdeckung nicht belegt.');
   assert.equal(x.events().length,3);selectedNumericRows(x.events()[2]);
   assert.equal(x.chart.children.length,mode==='recorded'?2:0);
  }finally{await x.stop();}
 }
});
// The actual conversation reply should use the existing direct navigation
// witness, not resurrect the old Native-only chat-local pane.
for(const mobile of [true,false])test('direct Chat actual free reply link opens typed route and exact Back, mobile='+mobile,async()=>{
 const selected=mobile?BAnchor:anchor,x=await directChatZoneJourney({select:selected,mobile});
 const ordinary=x.formSubmit('Wie funktioniert eine Automation?');assert(!ordinary.defaultPrevented);
 x.input.value='Nicht an die lokale Auskunft weitergeben';
 const event=x.clickReply();assert(x.f.sandbox.appUtility===null,'direct reply must leave the Chat utility, not mount Native-only local pane');assert(event.defaultPrevented&&event.stopped);
 const fresh=await x.fresh();
 try{
  assert.equal(x.f.sandbox.view,'native-styx');assert.equal(x.j.directSelection(),selected);
  assert.deepEqual(plain(x.j.historyRows.at(-1).state),{psNativeStyx:{anchor:selected}});
  assert.equal(x.old.current(),false);assert.equal(x.f.retirementWatches.length,0);
  const mounted=x.j.styxMounts.at(-1),form=styxForm(mounted),wire=x.f.events.length;
  assert.equal(form.input.value,'');assert.equal(x.input.value,'Nicht an die lokale Auskunft weitergeben');
  if(!mobile){await form.ask('Temperatur');assert.match(routeText(form.outcome),/18,75 °C/);}
  await x.j.pop(-1);assert.equal(x.f.sandbox.view,'native-zones');assert.equal(x.j.directSelection(),selected);
  assert.equal(x.f.events.length,wire);assert.equal(x.f.sandbox.appUtility,null);
  assert(x.clickReply().defaultPrevented);assert.equal(x.f.sandbox.view,'native-zones');assert.equal(x.f.events.length,wire);
 }finally{await x.j.stop(fresh,4);}
});
for(const mode of ['untrusted','modified','target','secondary','prevented','wrong-document','hidden','zero','detached','log-replaced','transplant','socket','actor','frame','pagehide','cold','untrusted-entry'])test('direct Chat actual free reply link denies '+mode+' without old Native fallback',async()=>{
  const x=await directChatZoneJourney({trusted:mode!=='untrusted-entry',adopt:mode!=='cold'});
  let extra={};
  if(mode==='untrusted')extra={isTrusted:false};
  if(mode==='modified')extra={ctrlKey:true};
  if(mode==='target')x.replyLink.target='_blank';
  if(mode==='secondary')extra={button:1};
  if(mode==='prevented')extra={defaultPrevented:true};
  if(mode==='wrong-document')extra={currentTarget:new EventTarget()};
  if(mode==='hidden')x.reply.hidden=true;
  if(mode==='zero')x.replyLink.getClientRects=()=>[{width:0,height:0}];
  if(mode==='detached')x.replyLink.isConnected=false;
  if(mode==='log-replaced'){const get=x.child.getElementById;x.child.getElementById=id=>id==='chat-log'?{contains:()=>false}:get(id);}
  if(mode==='transplant'){
   x.reply.children=[];x.child.body.children.push(x.replyLink);x.replyLink.parentNode=x.child.body;
  }
  if(mode==='socket'){const prior=x.f.connection.socket;x.f.connection.socket={readyState:1};x.f.tick();x.f.connection.socket=prior;}
  if(mode==='actor'){const prior=x.f.root.hass.user;x.f.root.hass.user={...prior,is_admin:false};x.f.tick();x.f.root.hass.user=prior;}
  if(mode==='frame'){const prior=x.utility.frame.contentDocument;x.utility.frame.contentDocument={};x.f.tick();x.utility.frame.contentDocument=prior;}
  if(mode==='pagehide')x.child.defaultView.dispatchEvent(new Event('pagehide'));
  const event=x.clickReply(extra);assert(event.defaultPrevented&&!event.stopped,mode);
  assert(x.f.sandbox.appUtility===x.utility,mode);assert(x.utility.localStyx===null,mode);assert.equal(x.f.events.length,x.mark,mode);
  assert.equal(x.f.sandbox.view,'native-zones',mode);x.f.assertPassive();
  x.f.sandbox.closeAppUtility({switching:true});
});
test('direct Chat actual free reply rechecks exact reply parent after current owner lookup',async()=>{
 const x=await directChatZoneJourney();let moved=false;const old=x.f.parentDoc.querySelector;
 x.f.parentDoc.querySelector=(...args)=>{
  if(!moved){moved=true;x.reply.children=[];x.child.body.children.push(x.replyLink);x.replyLink.parentNode=x.child.body;}
  return old(...args);
 };
 const event=x.clickReply();assert(moved);assert(event.defaultPrevented&&!event.stopped);
 assert(x.f.sandbox.appUtility===x.utility);assert(x.utility.localStyx===null);assert.equal(x.f.events.length,x.mark);
 x.f.sandbox.closeAppUtility({switching:true});x.f.assertPassive();
});

// Real Engine route and exact private V3 stock owner. Only the local DB
// comparison reply and genuine-stock-shaped Recorder response are modeled.
const zoneObservationUnreviewed='binary_sensor.motion_a_unreviewed';
function selectedZoneHistoryRows(req){
 const start=Date.parse(req.start_time)/1000,point=(at,s)=>({s,lu:at,a:{device_class:'motion'}});
 assert.deepEqual(plain(req),{type:'history/history_during_period',entity_ids:[motionA],
  start_time:new Date(Date.parse(req.end_time)-21600000).toISOString(),end_time:req.end_time,
  include_start_time_state:true,minimal_response:false,no_attributes:false,significant_changes_only:false});
 return {[motionA]:[point(start,'off'),point(start+10,'on'),point(start+20,'off'),point(start+30,'unknown'),point(start+40,'on')]};
}
async function selectedZoneObservationHarness(options={}){
 let reads=0;
 const reply=body=>{
  reads++;assert.equal(body.operation,'inspect');assert.equal(body.label_id,'fixture');
  assert.match(body.nonce,/^[a-f0-9]{32}$/);assert.equal(body.anchor.entity,anchor);
  assert.deepEqual(body.candidates.map(row=>row.entity).sort(),[motionA,zoneObservationUnreviewed].sort());
  for(const row of body.candidates){
   const digest=require('node:crypto').createHash('sha256').update('PilotSuite motion candidate identity v1\0'+JSON.stringify([body.nonce,'binary_sensor','zwave_js','motion/private/'+row.entity])).digest('hex');
   assert.equal(row.digest,digest);
  }
  return options.localReply?.(body,reads)??{status:200,body:{zone_id:'local-a',revision:7,label_id:'fixture',
   choices:{[motionA]:{decision:'relevant',status:'bound'},[zoneObservationUnreviewed]:{decision:'unreviewed',status:'ready'}}}};
 };
 const j=await normalSettingsJourney({...directEngineFlags,directMotion:true,directZoneObservation:true,
  directMembers:[...directEngineFlags.directMembers,
   {id:motionA,registryId:'8'.repeat(32),platform:'zwave_js',metadataId:'motion/private/'+motionA,state:'on',attrs:{device_class:'motion'},labels:['fixture']},
   {id:zoneObservationUnreviewed,registryId:'9'.repeat(32),platform:'zwave_js',metadataId:'motion/private/'+zoneObservationUnreviewed,state:'off',attrs:{device_class:'motion'},labels:['fixture']},
   {id:motionB,registryId:'c'.repeat(32),platform:'zwave_js',metadataId:'motion/private/'+motionB,state:'off',attrs:{device_class:'motion'},labels:['fixture_b']},
   ...(options.excludedMembers??[])],
  relevanceLocalReply:reply,motionReply:options.motionReply??selectedZoneHistoryRows,...options.flags}),{f,scope}=j;
 const mark=f.events.length;await j.selectZone(anchor);await j.menu('native-settings');
 const find=()=>routeButton(j.nativeHost,'Bewegungsbeobachtung lesen (6 Std.)');
 const button=find(),eventFor=(b=button)=>{const ancestors=[];for(let n=b;n;n=n.parentNode)ancestors.push(n);
  return {isTrusted:true,type:'click',currentTarget:b,eventPhase:2,composedPath:()=>ancestors};};
 return {j,f,scope,mark,button,find,eventFor,events:()=>f.events.slice(mark),reads:()=>reads,
  click:(event=eventFor())=>button?.click(event),text:()=>routeText(j.nativeHost),stop:()=>j.stop(scope)};
}
test('direct selected zone Recorder observation uses existing anchor-bound relevance and one exact at-read stock history',async()=>{
 // These assigned entities are not eligible for this read. Hidden/disabled,
 // unconfirmed States or multiply assigned sources never inflate the cohort.
 const excluded=[['hidden',{hiddenBy:'user'}],['disabled',{disabledBy:'user'}],
  ['restored',{attrs:{device_class:'motion',restored:true}}],['unknown',{state:'unknown'}],
  ['shared',{labels:['fixture','fixture_b']}]].map(([kind,extra],i)=>({
   id:'binary_sensor.motion_excluded_'+kind,registryId:(410+i).toString(16).padStart(32,'0'),
   platform:'zwave_js',metadataId:'motion/private/excluded/'+kind,state:'off',attrs:{device_class:'motion'},labels:['fixture'],...extra
  }));
 const x=await selectedZoneObservationHarness({excludedMembers:excluded});try{
  assert(x.button&&!x.button.disabled);assert.equal(x.events().length,0);
  const event=x.eventFor();event.isTrusted=false;await x.click(event);assert.equal(x.events().length,0);
  const trusted=x.eventFor();assert.equal(await x.click(trusted),true);assert.equal(x.reads(),2);
  const events=x.events();assert.equal(events.length,5);assert.deepEqual(events.slice(0,2),['attest','auth/current_user']);
  assert.deepEqual(events[2],events[4]);assert.equal(events[2][0],'relevance-local');selectedZoneHistoryRows(events[3]);
  assert(!JSON.stringify(events).includes('motion/private/'));
  assert.match(x.text(),/Gemeldete Aktivierungen: 1 · Zusammengefasste Folgen mit mindestens 5 Minuten Abstand: 1/);assert.match(x.text(),/Lücken oder fehlende Ausgangslage/);
  assert.equal(routeButton(x.j.nativeHost,'Bestehende Automationen dieser Zone öffnen'),undefined);
  assert.match(x.text(),/Frühere Gerätezuordnung und durchgängige Abdeckung nicht belegt; beim Lesen geprüft, nichts gespeichert/);
  assert.match(x.text(),/Quellenauswahl beim Lesen: 1 von 2 aktuell zulässigen, eindeutig zugeordneten Bewegungseingängen für diese Abfrage bestätigt; 1 ohne bestätigte Relevanz nicht einbezogen\./);
  assert.match(x.text(),/Noch kein Prüfvorschlag: weniger als zwei getrennte beobachtete Bewegungsfolgen\./);
  assert(!x.text().includes(zoneObservationUnreviewed)&&!x.text().includes(motionB)&&!excluded.some(row=>x.text().includes(row.id)));
  assert(!excluded.some(row=>JSON.stringify(events).includes(row.id)));
  assert.equal(x.scope.callWS,undefined);await x.click(trusted);assert.equal(x.events().length,5);
  const root=x.f.root.hass.entities[anchor];root.unique_id='observed-other-root';x.f.tick();delete root.unique_id;x.f.tick();
  assert.doesNotMatch(x.text(),/Gemeldete Aktivierungen:|Quellenauswahl beim Lesen:|Noch kein Prüfvorschlag:/);assert.equal(x.events().length,5);
  await x.j.pop(-1);await x.click();assert.equal(x.events().length,5);
  x.f.assertPassive();
 }finally{await x.stop();}
});
test('direct selected zone Recorder observation never reads unbound/ignored/missing local profile or displays stale revision',async()=>{
 for(const mode of ['unconfirmed','ignored','missing','malformed-zone','foreign-row','wrong-label','revision','choice']){
  const x=await selectedZoneObservationHarness({localReply:(_body,n)=>{
   if(mode==='missing')return {status:409,body:{error:'local_binding_unavailable'}};
   const row=mode==='unconfirmed'?{decision:'relevant',status:'confirmation_required'}:mode==='ignored'||mode==='choice'&&n===2?{decision:'ignored',status:'bound'}:{decision:'relevant',status:'bound'};
   return {status:200,body:{zone_id:mode==='malformed-zone'?'local\x00a':'local-a',revision:mode==='revision'&&n===2?8:7,
    label_id:mode==='wrong-label'?'fixture_b':'fixture',choices:{[mode==='foreign-row'?motionB:motionA]:row}}};
  }});
  try{
   assert(x.button);await x.click();
   const inspected=mode==='revision'||mode==='choice'?2:1;
   assert.equal(x.reads(),inspected,mode);assert.equal(x.events().length,inspected===2?5:3,mode);
   assert.doesNotMatch(x.text(),/Gemeldete Aktivierungen:/);assert.match(x.text(),/nicht verfügbar|Keine mit dieser Zonen-Zuordnung/);
   if(['unconfirmed','ignored'].includes(mode))assert.match(x.text(),/Quellenauswahl beim Lesen: 0 von 2 aktuell zulässigen, eindeutig zugeordneten Bewegungseingängen für diese Abfrage bestätigt\. Keine Recorder-Abfrage\./);
   else assert.doesNotMatch(x.text(),/Quellenauswahl beim Lesen:/);
   x.f.assertPassive();
  }finally{await x.stop();}
 }
});
test('direct selected zone Recorder observation keeps held physical lane and sticky root or physical loss',async()=>{
 for(const mode of ['root','physical','deadline']){
  let entered,release,hold=true,clock=0;const waiting=new Promise(r=>{entered=r;}),gate=new Promise(r=>{release=r;});
  const x=await selectedZoneObservationHarness({motionReply:req=>{const rows=selectedZoneHistoryRows(req);if(!hold)return rows;entered();return gate.then(()=>rows);}});
  try{
   assert(x.button);if(mode==='deadline')x.f.sandbox.performance={now:()=>clock};
   const pending=x.click();await Promise.race([waiting,pending.then(value=>{throw Error('observation settled before actual History: '+String(value)+' '+JSON.stringify(x.events()));})]);assert.equal(x.events().length,4);
   if(mode==='root'){const root=x.f.root.hass.entities[anchor];root.unique_id='replaced-current-root';x.f.tick();delete root.unique_id;x.f.tick();}
   if(mode==='physical'){const original=x.button.getClientRects;x.button.getClientRects=()=>[{width:0,height:0}];x.f.tick();x.button.getClientRects=original;x.f.tick();}
   if(mode==='deadline'){clock=12000;x.f.tick();}
   assert(x.button.disabled);await x.click();assert.equal(x.events().length,4);
   hold=false;release();await pending;await settle();assert.equal(x.reads(),1);assert.equal(x.events().length,4);
   assert.doesNotMatch(x.text(),/Gemeldete Aktivierungen:/);
   x.f.tick();await settle();assert.equal(x.events().length,4);
   if(mode!=='deadline'){assert(!x.button.disabled);assert.equal(await x.click(),true);assert.equal(x.events().length,9);}
   x.f.assertPassive();
  }finally{release();await x.stop();}
 }
});
test('direct selected zone Recorder observation denies foreign and partial scope, ordinary Engine no added wire',async()=>{
 const x=await selectedZoneObservationHarness({flags:{directPartial:true}});
 try{assert(!x.button);assert.equal(x.events().length,0);x.f.assertPassive();}finally{await x.stop();}
 const y=await selectedZoneObservationHarness();try{
  assert(y.button);await y.j.menu('native-zones');await y.click();assert.equal(y.events().length,0);
  y.f.assertPassive();
 }finally{await y.stop();}
});

test('direct selected zone Recorder observation held local pre-read or explicit owner refusal never authorizes Recorder',async()=>{
 for(const mode of ['held-local','admin-refusal']){
  let entered,release,demote=false;const ready=new Promise(r=>{entered=r;}),gate=new Promise(r=>{release=r;});
  const response={status:200,body:{zone_id:'local-a',revision:7,label_id:'fixture',choices:{[motionA]:{decision:'relevant',status:'bound'}}}};
  const x=await selectedZoneObservationHarness({flags:{actorReply:user=>demote?{...user,is_admin:false}:user},
   localReply:()=>{if(mode==='held-local'){entered();return gate.then(()=>response);}return response;}});
  try{
   assert(x.button);
   if(mode==='admin-refusal'){demote=true;await x.click();assert.deepEqual(x.events(),['attest','auth/current_user']);assert.equal(x.scope.connection.connected,false);continue;}
   const pending=x.click();await Promise.race([ready,pending.then(value=>{throw Error('observation settled before local receipt: '+String(value));})]);
   assert.equal(x.events().length,3);const root=x.f.root.hass.entities[anchor];root.unique_id='different';x.f.tick();delete root.unique_id;x.f.tick();
   assert(x.button.disabled);await x.click();assert.equal(x.events().length,3);release();await pending;
   assert.equal(x.events().length,3);assert.doesNotMatch(x.text(),/Gemeldete Aktivierungen:/);x.f.assertPassive();
  }finally{release();await x.stop();}
 }
});

test('direct selected zone Recorder observation held post-local revalidation cannot publish after observed owner withdrawal',async()=>{
 let entered,release;const waiting=new Promise(r=>{entered=r;}),gate=new Promise(r=>{release=r;});
 const response={status:200,body:{zone_id:'local-a',revision:7,label_id:'fixture',choices:{[motionA]:{decision:'relevant',status:'bound'}}}};
 const x=await selectedZoneObservationHarness({localReply:(_body,n)=>{if(n===2){entered();return gate.then(()=>response);}return response;}});
 try{
  assert(x.button);const pending=x.click();await Promise.race([waiting,pending.then(value=>{throw Error('observation settled before post-local receipt: '+String(value));})]);
  assert.equal(x.events().length,5);const prior=x.f.root.hass.user;x.f.root.hass.user={...prior,is_admin:false};x.f.tick();x.f.root.hass.user=prior;
  assert(x.button.disabled);await x.click();assert.equal(x.events().length,5);release();await pending;
  assert.doesNotMatch(x.text(),/Gemeldete Aktivierungen:|Quellenauswahl beim Lesen:|Noch kein Prüfvorschlag:/);assert.equal(x.events().length,5);assert.equal(x.scope.connection.connected,false);x.f.assertPassive();
 }finally{release();await x.stop();}
});

test('direct selected zone Recorder observation hard deadline at local body encoding before initial or post-inspect send',async()=>{
 for(const phase of ['initial','post']){
  const x=await selectedZoneObservationHarness();let now=0,encodes=0;
  try{
   assert(x.button);x.f.sandbox.performance={now:()=>now};
   const Genuine=x.f.sandbox.TextEncoder;
   x.f.sandbox.TextEncoder=class extends Genuine{encode(text){const bytes=super.encode(text);
    if(text.startsWith('{"operation":"inspect"')&&++encodes===(phase==='initial'?1:2))now=12000;return bytes;}};
   await x.click();assert.equal(x.events().length,phase==='initial'?2:4,phase);assert.equal(x.reads(),phase==='initial'?0:1,phase);
   assert.doesNotMatch(x.text(),/Gemeldete Aktivierungen:/);x.f.assertPassive();
  }finally{await x.stop();}
 }
});

test('direct selected zone Recorder observation must not proceed with collapsed actual outer owner',async()=>{
 const x=await selectedZoneObservationHarness();try{
  assert(x.button);
  const old=x.f.frame.getClientRects;x.f.frame.getClientRects=()=>[{width:0,height:0}];
  const result=await x.click();console.log('SELECTED_ZONE_OUTER_ZERO='+JSON.stringify({result,wire:x.events().length}));
  x.f.frame.getClientRects=old;
  assert.equal(x.events().length,0);
 }finally{await x.stop();}
});

test('direct selected zone Recorder observation outer panel and iframe exact positive geometry and restored deliberate read',async()=>{
 for(const mode of ['frame-zero','panel-zero','panel-css','frame-hidden','panel-ancestor']){
  const x=await selectedZoneObservationHarness();try{
   assert(x.button);const node=mode.startsWith('frame')?x.f.frame:x.f.panel,original=node.getClientRects;
   if(mode.endsWith('-zero'))node.getClientRects=()=>[{width:0,height:0}];
   if(mode==='panel-css')node.cssHidden=true;if(mode==='frame-hidden')node.hidden=true;if(mode==='panel-ancestor')node.hiddenAncestor=true;
   await x.click();assert.equal(x.events().length,0,mode);
   node.getClientRects=original;node.cssHidden=node.hidden=node.hiddenAncestor=false;
   assert(!x.button.disabled);assert.equal(await x.click(),true,mode);assert.equal(x.events().length,5,mode);x.f.assertPassive();
  }finally{await x.stop();}
 }
});
test('direct selected zone Recorder observation observed outer collapse while held and accepted cannot revive old result',async()=>{
 for(const target of ['frame','panel']){
  let entered,release,hold=true;const waiting=new Promise(r=>{entered=r;}),gate=new Promise(r=>{release=r;});
  const x=await selectedZoneObservationHarness({motionReply:req=>{const rows=selectedZoneHistoryRows(req);if(!hold)return rows;entered();return gate.then(()=>rows);}});
  try{
   assert(x.button);const pending=x.click();await Promise.race([waiting,pending.then(value=>{throw Error('observation settled before actual History: '+String(value));})]);assert.equal(x.events().length,4);
   const node=x.f[target],old=node.getClientRects;node.getClientRects=()=>[{width:0,height:0}];x.f.tick();node.getClientRects=old;x.f.tick();
   assert(x.button.disabled);await x.click();assert.equal(x.events().length,4);
   hold=false;release();await pending;await settle();assert.equal(x.events().length,4,target);assert.equal(x.reads(),1);
   assert.doesNotMatch(x.text(),/Gemeldete Aktivierungen:/);
   assert(!x.button.disabled);assert.equal(await x.click(),true);assert.equal(x.events().length,9);
   node.cssInvisible=true;x.f.tick();node.cssInvisible=false;x.f.tick();
   assert.doesNotMatch(x.text(),/Gemeldete Aktivierungen:/);assert.equal(x.events().length,9);
   x.f.assertPassive();
  }finally{release();await x.stop();}
 }
});

const zoneToScenesCaption='Szenen dieser Zone · Lichtzustände erfassen',scenesToZoneCaption='Aktuelle Geräte dieser Zone ansehen';
async function zoneSceneCrosslinkJourney(extra={}){
 const j=await normalSettingsJourney({...directManagementFlags,directSceneCapture:true,...extra}),{f,scope}=j;
 f.parent.location.href=origin+'/'+slug;f.parent.history={state:null};
 f.parentDoc.defaultView={getComputedStyle:node=>({display:node.cssHidden?'none':'block',visibility:node.cssInvisible?'hidden':'visible'})};
 for(const node of [f.panel,f.frame]){node.ownerDocument=f.parentDoc;node.hidden=false;node.getClientRects=()=>[{width:20,height:20}];}
 f.document.defaultView.getComputedStyle=node=>({display:node.hidden||node.cssHidden?'none':'block',visibility:node.cssInvisible?'hidden':'visible'});
 const toScenes=()=>routeButton(j.nativeHost,zoneToScenesCaption),toZone=()=>routeButton(j.nativeHost,scenesToZoneCaption);
 return {j,f,scope,toScenes,toZone};
}
const roomPanel=()=>({component_name:'lovelace',url_path:'habitus-zonen',require_admin:true,config:{mode:'storage'}});
const roomLight='light.east',roomSensor='sensor.west';
function roomDashboard(){
 const back='/habitus-zonen/fixture_b',link=path=>({type:'button',tap_action:{action:'navigate',navigation_path:back+'-'+path}});
 return {title:'NEVER dashboard',views:[
  {path:'fixture_b',cards:[link('east'),link('west'),link('config'),link('foreign'),{type:'conditional',card:link('hidden')}]},
  {path:'fixture_b-east',title:'Ost',subview:true,back_path:back,sections:[{type:'grid',cards:[
   {type:'tile',entity:roomLight},{type:'tile',entity:'sensor.foreign'},{type:'tile',entity},
   {type:'button',tap_action:{action:'perform-action',target:{entity_id:roomSensor}}}]}]},
  {path:'fixture_b-west',title:'West',cards:[{type:'entities',entities:[{entity:roomSensor}]}]},
  ...['config','hidden','unlinked','foreign'].map(k=>({path:'fixture_b-'+k,title:'NEVER '+k,cards:[
   {type:'tile',entity:k==='foreign'?entity:roomSensor}]}))]};
}
async function roomJourney(reply=roomDashboard,extra={}){
 const x=await zoneSceneCrosslinkJourney({directHabitusEngine:true,subroomReply:reply,directMembers:[
  {id:roomLight,platform:'fixture',state:'on',attrs:{friendly_name:'Lampe Ost'},labels:['fixture_b']},
  {id:roomSensor,platform:'fixture',state:'0',attrs:{friendly_name:'Messung West'},labels:['fixture_b']}],...extra});
 const {j,f}=x,start=f.events.length,find=name=>routeButton(j.nativeHost,name);
 assert.equal(find('Teilräume anzeigen'),undefined);
 f.root.hass.panels['habitus-zonen']=roomPanel();
 const select=async()=>{await j.selectZone(BAnchor);return find('Teilräume anzeigen');};
 return {...x,select,find,wire:()=>f.events.slice(start)};
}
const roomRead={type:'lovelace/config',url_path:'habitus-zonen'};
for(const mobile of [true,false])test('direct subrooms one explicit panel read filters the same B cards, Original and focus '+mobile,async()=>{
 const {j,f,scope,select,find,wire}=await roomJourney(roomDashboard,{mobile});
 try{
  const go=await select();assert(go,'selected confirmed dashboard must have a deliberate read');
  const east=engineCard(j.nativeHost,roomLight),west=engineCard(j.nativeHost,roomSensor),open=routeButton(east,'Original in Home Assistant öffnen'),
   miss=node=>node.parentNode.attrs['data-ps-stock-miss']==='true',history=j.historyRows.length;
  assert(open);assert.match(routeText(j.nativeHost),/habitus-zonen/);
  for(const bad of [{trusted:false},{currentTarget:{}},{type:'keydown'},{route:[go]},{phase:0}])await go.onclick(directCreationEvent(go,bad));
  assert.deepEqual(wire(),[]);assert(!find('Teilraum: Ost'));
  go.focus();await go.onclick(directCreationEvent(go));assert.deepEqual(wire(),[roomRead]);
  assert(!routeText(j.nativeHost).includes('NEVER'));assert(find('Teilraum: Ost')&&find('Teilraum: West'));assert(!miss(east)&&!miss(west));
  const pick=find('Teilraum: Ost');pick.focus();pick.onclick(directCreationEvent(pick));
  assert.equal(f.document.activeElement,pick);assert.equal(pick.attrs['aria-pressed'],'true');
  assert(!miss(east)&&miss(west));assert.match(routeText(j.nativeHost),/1 von 2 Karten/);
  assert.equal(engineCard(j.nativeHost,roomLight),east);assert(!east.open);assert.equal(routeButton(east,open.textContent),open);
  const input=directFind(j.nativeHost,n=>n.tag==='input'&&n.type==='search');
  input.value='West';input.oninput();assert(miss(east)&&miss(west));input.value='';input.oninput();
  east.open=true;east.dispatchEvent(new Event('toggle'));open.focus();
  f.root.hass.states[roomLight]={entity_id:roomLight,state:'off',attributes:{friendly_name:'Lampe Ost'}};f.tick();await turn();
  assert.equal(f.document.activeElement,open);assert.equal(routeButton(east,open.textContent),open);assert(!open.disabled);
  assert(miss(west));assert.equal(pick.attrs['aria-pressed'],'true');
  const modal=await directOriginalSourceFixture({},roomLight,j);
  await open.onclick(directCreationEvent(open));assert.deepEqual(modal.dialogs,[roomLight]);f.tick();await turn();
  f.document.activeElement=null;modal.close();assert.equal(f.document.activeElement,open);
  assert.equal(pick.attrs['aria-pressed'],'true');assert(miss(west));
  const reset=find('Filter zurücksetzen');reset.onclick();assert.equal(f.document.activeElement,input);
  assert(!miss(west));assert.equal(pick.attrs['aria-pressed'],'false');assert.equal(j.directSelection(),BAnchor);
  assert.equal(j.historyRows.length,history);assert.deepEqual(wire(),[roomRead,'attest','auth/current_user']);assert.equal(j.watch.pending.length,4);
 }finally{await j.stop(scope);}
});
test('direct subrooms no guessed dashboard or panel fallback, incomplete and foreign views stay neutral',async()=>{
 const {j,f,scope,select,find,wire}=await roomJourney();try{
  for(const fake of [undefined,{...roomPanel(),component_name:'custom'},{...roomPanel(),url_path:'other'},{...roomPanel(),config:{}}]){
   f.root.hass.panels['habitus-zonen']=fake;assert(!await select());await j.selectZone(anchor);
  }
  assert.deepEqual(wire(),[]);
 }finally{await j.stop(scope);}
 for(const mode of ['denied','duplicate','no-parent','hidden','foreign','wrong-back','unlinked','wrong-path']){
  const x=await roomJourney(()=>{const data=roomDashboard(),[parent,child]=data.views;
   parent.cards=parent.cards.slice(0,1);
   if(mode==='denied')throw Error('NEVER raw');
   if(mode==='duplicate')data.views.push({...child});
   if(mode==='no-parent')parent.path='fixture';
   if(mode==='hidden')child.visible=[{user:'b'.repeat(32)}];
   if(mode==='foreign')child.sections[0].cards.shift();
   if(mode==='wrong-back')child.back_path='/habitus-zonen/fixture';
   if(mode==='unlinked')parent.cards=[];
   if(mode==='wrong-path')parent.cards[0].tap_action.navigation_path='/other/fixture_b-east';
   return data;});
  try{
   const go=await x.select();assert(go,mode);await go.onclick(directCreationEvent(go));
   assert(!x.find('Teilraum: Ost')&&!x.find('Teilraum: West'),mode);assert.match(routeText(x.j.nativeHost),/Keine eindeutigen Teilräume bestätigt/);
   assert(!routeText(x.j.nativeHost).includes('NEVER'));assert.deepEqual(x.wire(),[roomRead]);
  }finally{await x.j.stop(x.scope);}
 }
});
test('direct subrooms retire an observed panel withdrawal without another publication change, no stale filters or retries',async()=>{
 const {j,f,scope,select,find,wire}=await roomJourney();
 try{
  const go=await select(),panels=f.root.hass.panels,before=panels['habitus-zonen'];
  await go.onclick(directCreationEvent(go));const old=find('Teilraum: Ost');assert(old);
  old.onclick(directCreationEvent(old));f.tick();await turn();
  const west=engineCard(j.nativeHost,roomSensor);
  assert.equal(west.parentNode.attrs['data-ps-stock-miss'],'true');
  delete panels['habitus-zonen'];f.tick();await turn();
  assert(!find('Teilraum: Ost'));assert.equal(west.parentNode.attrs['data-ps-stock-miss'],'false');assert(go.disabled);
  panels['habitus-zonen']=before;f.tick();await turn();
  old.onclick(directCreationEvent(old));await go.onclick(directCreationEvent(go));
  assert.deepEqual(wire(),[roomRead]);assert(!find('Teilraum: Ost'));
 }finally{await j.stop(scope);}
});
test('direct subrooms require supported stock view containers at both ends',async()=>{
 for(const mode of ['stock','custom-parent','custom-child','unknown','strategy','mixed','cards-as-sections','sections-as-cards','grid-strategy']){
  const x=await roomJourney(()=>{
   const d=roomDashboard(),[parent,child]=d.views;parent.cards=parent.cards.slice(0,1);
   if(mode==='stock'){parent.type='masonry';child.type='sections';child.cards=[];}
   if(mode==='custom-parent')parent.type='custom:unknown-view-strategy';
   if(mode==='custom-child')child.type='custom:unknown-view-strategy';
   if(mode==='unknown')parent.type='unknown';
   if(mode==='strategy')child.strategy={type:'custom:test'};
   if(mode==='mixed'){child.type='sections';child.cards=[{type:'tile',entity:roomSensor}];}
   if(mode==='cards-as-sections')parent.type='sections';
   if(mode==='sections-as-cards')child.type='masonry';
   if(mode==='grid-strategy')child.sections[0].strategy={type:'custom:test'};
   return d;
  });
  try{
   const go=await x.select();await go.onclick(directCreationEvent(go));
   assert.equal(!!x.find('Teilraum: Ost'),mode==='stock',mode);assert.deepEqual(x.wire(),[roomRead]);
  }finally{await x.j.stop(x.scope);}
 }
});
test('direct subrooms require stock membership fields, never action targets or custom cards',async()=>{
 for(const card of [{type:'custom:action-only',entity_id:roomLight},{type:'button',entity_id:roomLight},
  {type:'custom:unknown',entity:roomLight,entities:[roomLight],cards:[{type:'tile',entity:roomLight}]},
  {type:'entities',entities:[{type:'custom:row',entity:roomLight}]},{type:'button',entities:[roomLight]}]){
  const x=await roomJourney(()=>{const data=roomDashboard();data.views[0].cards=data.views[0].cards.slice(0,1);
   data.views[1].sections[0].cards=[{...card,tap_action:{action:'perform-action',perform_action:'light.toggle',target:{entity_id:roomLight}}}];return data;});
  try{const go=await x.select();await go.onclick(directCreationEvent(go));
   assert(!x.find('Teilraum: Ost'),card.type);assert.deepEqual(x.wire(),[roomRead]);}finally{await x.j.stop(x.scope);}
 }
});
test('direct subrooms accepted option, tools and selected zone title retain their exact physical edges',async()=>{
 for(const mode of ['option','tools','zone','title','label','host']){
  const x=await roomJourney(),{j,f,scope,find,wire}=x;
  try{
   const go=await x.select();await go.onclick(directCreationEvent(go));
   const pick=find('Teilraum: Ost'),tools=pick.parentNode,label=directFind(j.nativeHost,n=>n.attrs?.['data-ps-stock-zone-title']==='true');
   const moved=({option:pick,tools,zone:label.parentNode.parentNode,title:label.parentNode,label,host:tools.parentNode.parentNode})[mode];
   const parent=moved.parentNode,foreign=f.document.createElement('div');f.document.body.append(foreign);
   foreign.append(moved);parent.append(moved);pick.onclick(directCreationEvent(pick));
   assert.equal(engineCard(j.nativeHost,roomSensor).parentNode.attrs['data-ps-stock-miss'],'false',mode);
   assert.equal(pick.isConnected,false,mode);assert.equal(pick.attrs['aria-pressed'],undefined);assert(go.disabled);
   pick.onclick(directCreationEvent(pick));assert(!find('Teilraum: Ost'));assert.deepEqual(wire(),[roomRead]);
  }finally{await j.stop(scope);}
 }
});
test('direct subrooms displaced option cleared on actor loss even with displaced status, preserving foreign UI',async()=>{
 const x=await roomJourney(),{j,f,scope,find,wire}=x;
 try{
  const go=await x.select();await go.onclick(directCreationEvent(go));
  const pick=find('Teilraum: Ost'),host=go.parentNode.parentNode.parentNode,status=host.children[0],foreign=f.document.createElement('div');
  const other=f.document.createElement('button');other.textContent='Fremd';f.document.body.append(foreign);foreign.append(other,status,pick);
  f.root.hass.user={...f.root.hass.user,id:'f'.repeat(32)};f.tick();await turn();
  assert.equal(pick.textContent,'');assert.equal(pick.attrs['aria-pressed'],undefined);assert.equal(pick.isConnected,false);
  assert.equal(other.textContent,'Fremd');assert.equal(other.parentNode,foreign);assert.deepEqual(wire(),[roomRead]);
 }finally{await j.stop(scope);}
});
test('direct subrooms held response rejects lost owner, panel, registry, route, physical mount and repeated click',async()=>{
 for(const mode of ['actor','socket','panel','registry','route','moved','outer','ABA','panel-back','route-late']){
  let resolve;const {j,f,scope,select,find,wire}=await roomJourney(()=>new Promise(done=>{resolve=done;}));
  try{
   const go=await select();assert(go,mode);const read=go.onclick(directCreationEvent(go));
   await go.onclick(directCreationEvent(go));assert.deepEqual(wire(),[roomRead]);
   if(mode==='actor')f.root.hass.user={...f.root.hass.user,id:'f'.repeat(32)};
   if(mode==='socket')f.connection.socket={readyState:1};
   if(mode==='panel')f.root.hass.panels['habitus-zonen']=roomPanel();
   if(mode==='registry')f.root.hass.entities[roomLight].labels=['fixture'];
   if(mode==='route')f.sandbox.history.state={psNativeZone:{anchor,room:null}};
   if(mode==='moved'){const prev=go.parentNode;f.document.body.append(go);prev.append(go);}
   if(mode==='outer')f.frame.getClientRects=()=>[];
   if(mode==='ABA'){await j.selectZone(anchor);await j.selectZone(BAnchor);}
   if(mode==='panel-back'){
    const panels=f.root.hass.panels,old=panels['habitus-zonen'];
    delete panels['habitus-zonen'];f.tick();await turn();panels['habitus-zonen']=old;
   }
   const data=roomDashboard();
   if(mode==='route-late')Object.defineProperty(data.views[1],'title',{get(){throw Error('no getter');}});
   resolve(data);
   if(mode==='route-late'){await Promise.resolve();await Promise.resolve();f.sandbox.history.state={psNativeZone:{anchor,room:null}};}
   await read;
   assert(!find('Teilraum: Ost')&&!find('Teilraum: West'),mode);assert.deepEqual(wire(),[roomRead]);
  }finally{await j.stop(scope);}
 }
});
test('direct selected Zone Scenes crosslinks preserve B and current owner without capture, action, read or extra history',async()=>{
 for(const mobile of [true,false]){
  const {j,f,scope,toScenes,toZone}=await zoneSceneCrosslinkJourney({mobile});
  try{
   assert.equal(toScenes(),undefined);assert.equal(toZone(),undefined);await j.menu('native-zones');const before=f.events.length,lease=scope.readDirectStockPublication().current;
   await j.selectZone(BAnchor);const go=toScenes();assert(go&&!go.disabled&&!go.hidden);
   assert.equal(toZone(),undefined);const n=j.historyRows.length;
   for(const event of [directCreationEvent(go,{trusted:false}),directCreationEvent(go,{currentTarget:{}}),
      directCreationEvent(go,{phase:0}),directCreationEvent(go,{type:'keydown'}),directCreationEvent(go,{route:[go]})])go.click(event);
   assert.equal(j.historyRows.length,n);assert(!go.disabled);
   j.setDirty(true);go.click(directCreationEvent(go));assert.equal(j.historyRows.length,n);j.setDirty(false);
   go.click(directCreationEvent(go));await j.pending();
   assert.equal(f.sandbox.view,'native-scenes');assert.equal(j.directSelection(),BAnchor);
   assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeRules:{anchor:BAnchor,section:'scenes'}});
   assert.equal(j.historyRows.length,n+1);assert(!go.isConnected);assert.match(routeText(j.nativeHost),/Scene B/);assert(!routeText(j.nativeHost).includes('Scene A'));
   assert.equal(toScenes(),undefined);const back=toZone();assert(back&&!back.disabled);
   assert.equal(j.sceneCaptureLoads.length,0);go.click(directCreationEvent(go));assert.equal(j.historyRows.length,n+1);
   back.click(directCreationEvent(back));await j.pending();assert.equal(f.sandbox.view,'native-zones');assert.equal(j.directSelection(),BAnchor);
   assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeZone:{anchor:BAnchor,room:null}});assert.equal(j.historyRows.length,n+2);
   assert(!back.isConnected);assert(toScenes()!==go);assert.equal(j.sceneCaptureLoads.length,0);
   back.click(directCreationEvent(back));assert.equal(j.historyRows.length,n+2);
   await j.pop(-1);assert.equal(f.sandbox.view,'native-scenes');assert.equal(j.directSelection(),BAnchor);assert(toZone()!==back);
   await j.pop(-1);assert.equal(f.sandbox.view,'native-zones');assert.equal(j.directSelection(),BAnchor);
   assert.equal(j.historyRows.length,n+2);assert.equal(scope.readDirectStockPublication().current,lease);
   assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);assert.equal(j.sceneCaptureLoads.length,0);
   const currentZones=j.zoneNavList.querySelectorAll('button').filter(b=>b.attrs['aria-current']==='location');
   assert.equal(currentZones.length,1);assert.equal(currentZones[0].dataset.zoneAnchor,BAnchor);assert(!j.overview.attrs['aria-current']);
  }finally{await j.stop(scope);}
 }
});
test('direct selected Zone Scenes crosslinks cannot move a current or old physical opener to another owner or route',async()=>{
 for(const route of ['native-zones','native-scenes'])for(const mode of ['outer-zero','hidden','button-moved','observed-transplant','history','actor','socket','stale-A-B-A']){
  const {j,f,scope,toScenes,toZone}=await zoneSceneCrosslinkJourney();
  try{
   await j.selectZone(anchor);if(route==='native-scenes')await j.menu('native-scenes');
   const find=route==='native-scenes'?toZone:toScenes,button=find();assert(button&&!button.disabled,mode+' '+route);
   const n=j.historyRows.length,before=f.events.length,home=button.parentNode,foreign=f.document.createElement('div'),actorBefore=f.root.hass.user,socketBefore=f.connection.socket,
    historyBefore=f.sandbox.history.state,rectBefore=f.frame.getClientRects;
   f.document.body.append(foreign);
   if(mode==='outer-zero')f.frame.getClientRects=()=>[{width:0,height:0}];
   if(mode==='hidden')home.attrs['aria-hidden']='true';
   if(mode==='button-moved')foreign.append(button);
   if(mode==='observed-transplant'){foreign.append(button);home.append(button);}
   if(mode==='history')f.sandbox.history.state=route==='native-scenes'?{psNativeRules:{anchor:BAnchor,section:'scenes'}}:{psNativeZone:{anchor:BAnchor,room:null}};
   if(mode==='actor')f.root.hass.user={...actorBefore,is_admin:false};
   if(mode==='socket')f.connection.socket={readyState:1};
   if(mode==='stale-A-B-A'){await j.selectZone(BAnchor);if(route==='native-scenes')await j.menu(route);await j.selectZone(anchor);if(route==='native-scenes')await j.menu(route);assert(find()&&find()!==button);}
   const mark=j.historyRows.length;
   button.click(directCreationEvent(button));assert.equal(j.historyRows.length,mark,mode);
   if(mode==='button-moved')home.append(button);
   f.frame.getClientRects=rectBefore;delete home.attrs['aria-hidden'];f.sandbox.history.state=historyBefore;f.root.hass.user=actorBefore;f.connection.socket=socketBefore;
   button.click(directCreationEvent(button));assert.equal(j.historyRows.length,mark,mode+' restored');
   console.log('CROSSLINK_NEGATIVE '+JSON.stringify({route,mode,selection:j.directSelection(),connected:scope.connection.connected,events:f.events.length-before}));
   assert.equal(f.sandbox.view,route);assert.equal(j.directSelection(),['actor','socket'].includes(mode)?null:anchor,mode+' '+route);assert.equal(f.events.length,before);assert.equal(j.sceneCaptureLoads.length,0);
   if(mode!=='stale-A-B-A')assert.equal(mark,n);
  }finally{await j.stop(scope);}
 }
});
test('direct selected Zone Scenes crosslinks retain explicit actual capture, neither overview nor partial grants route shortcut',async()=>{
 const specs=captureSpecs(),devices=[...new Set(specs.map(row=>row.deviceId).filter(Boolean))].map(id=>physicalDevice(id));
 const {j,f,scope,toScenes,toZone}=await zoneSceneCrosslinkJourney({directMembers:specs,directDevices:devices});
 try{
  const before=f.events.length;assert.equal(toScenes(),undefined);
  await j.selectZone(anchor);const go=toScenes();assert(go);go.click(directCreationEvent(go));await j.pending();
  assert(toZone());assert.equal(j.sceneCaptureLoads.length,0);
  const capture=routeButton(j.nativeHost,'So gefällt’s mir · Lichtzustände erfassen');assert(capture&&!capture.disabled);
  capture.click(directCreationEvent(capture));await waitForCount(j.sceneCaptureMounts,1);
  const receipt=j.sceneCaptureMounts[0].receipt;assert(receipt.scopeCurrent());assert.deepEqual(Object.keys(capturedValues(receipt)).sort(),[captureOff,captureKelvin,captureXY].sort());
  const back=toZone();back.click(directCreationEvent(back));await j.pending();
  assert.equal(receipt.scopeCurrent(),false);assert.equal(j.directSelection(),anchor);assert.equal(j.sceneCaptureLoads.length,1);assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
 const partial=await zoneSceneCrosslinkJourney({directPartial:true});
 try{
  await partial.j.selectZone(anchor);assert(!partial.scope.readDirectStockPublication().completeRoster);assert.equal(partial.toScenes(),undefined);
  await partial.j.menu('native-scenes');assert.equal(partial.toZone(),undefined);assert.equal(partial.j.sceneCaptureLoads.length,0);
 }finally{await partial.j.stop(partial.scope);}
});


const zoneToRulesCaption='Automationen dieser Zone öffnen',rulesToZoneCaption='Zu den Geräten dieser Zone';
async function zoneAutomationCrosslinkJourney(extra={}){
 const x=await zoneSceneCrosslinkJourney({...extra,directMembers:[
  ...directManagementFlags.directMembers,
  {id:'automation.fixture_rule_b',platform:'automation',state:'off',attrs:{friendly_name:'Rule B'},labels:['fixture_b']}
 ]});
 return {...x,toRules:()=>routeButton(x.j.nativeHost,zoneToRulesCaption),rulesBack:()=>routeButton(x.j.nativeHost,rulesToZoneCaption)};
}
test('direct selected Zone Automation crosslink both mobile and desktop exact B and no wire',async()=>{
 for(const mobile of [true,false]){
  const {j,f,scope,toRules,rulesBack,toScenes,toZone}=await zoneAutomationCrosslinkJourney({mobile});
  try{
   assert.equal(toRules(),undefined);assert.equal(rulesBack(),undefined);await j.menu('native-zones');
   const before=f.events.length,lease=scope.readDirectStockPublication().current;
   await j.selectZone(BAnchor);const go=toRules(),scene=toScenes();assert(go&&!go.disabled&&!go.hidden);
   assert(scene&&!scene.disabled&&scene!==go);assert.equal(rulesBack(),undefined);
   const n=j.historyRows.length;
   for(const event of [directCreationEvent(go,{trusted:false}),directCreationEvent(go,{currentTarget:{}}),
      directCreationEvent(go,{phase:0}),directCreationEvent(go,{type:'wheel'}),directCreationEvent(go,{route:[go]})])go.click(event);
   assert.equal(j.historyRows.length,n);assert(!go.disabled);
   j.setDirty(true);go.click(directCreationEvent(go));assert.equal(j.historyRows.length,n);j.setDirty(false);
   f.parent.history.state={dialog:true};go.click(directCreationEvent(go));assert.equal(j.historyRows.length,n);f.parent.history.state=null;
   go.click(directCreationEvent(go));await j.pending();
   assert.equal(f.sandbox.view,'native-rules');assert.equal(j.directSelection(),BAnchor);
   assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeRules:{anchor:BAnchor,section:'rules'}});
   assert.equal(j.historyRows.length,n+1);assert(!go.isConnected&&!scene.isConnected);
   assert.match(routeText(j.nativeHost),/Rule B/);assert.match(routeText(j.nativeHost),/Deaktiviert/);
   assert(!routeText(j.nativeHost).includes('Rule A'));assert(!routeText(j.nativeHost).includes('Scene B'));
   assert.equal(toRules(),undefined);assert.equal(toZone(),undefined);const back=rulesBack();assert(back&&!back.disabled);
   go.click(directCreationEvent(go));scene.click(directCreationEvent(scene));assert.equal(j.historyRows.length,n+1);
   back.click(directCreationEvent(back));await j.pending();assert.equal(f.sandbox.view,'native-zones');assert.equal(j.directSelection(),BAnchor);
   assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeZone:{anchor:BAnchor,room:null}});
   assert.equal(j.historyRows.length,n+2);assert(!back.isConnected);assert(toScenes()&&toRules()!==go);
   back.click(directCreationEvent(back));assert.equal(j.historyRows.length,n+2);
   await j.pop(-1);assert.equal(f.sandbox.view,'native-rules');assert.equal(j.directSelection(),BAnchor);assert(rulesBack()!==back);
   await j.pop(-1);assert.equal(f.sandbox.view,'native-zones');assert.equal(j.directSelection(),BAnchor);
   assert.equal(j.historyRows.length,n+2);assert.equal(scope.readDirectStockPublication().current,lease);
   assert.equal(f.events.length,before);assert.equal(j.watch.pending.length,4);assert.equal(j.sceneCaptureLoads.length,0);
   const selected=j.zoneNavList.querySelectorAll('button').filter(b=>b.attrs['aria-current']==='location');
   assert.equal(selected.length,1);assert.equal(selected[0].dataset.zoneAnchor,BAnchor);assert(!j.overview.attrs['aria-current']);
   f.assertPassive();
  }finally{await j.stop(scope);}
 }
});
test('direct selected Zone Automation crosslink exact stale physical owner remains retired both directions',async()=>{
 for(const route of ['native-zones','native-rules'])for(const mode of ['outer-zero','hidden','button-moved','observed-transplant','history','actor','socket','stale-A-B-A']){
  const {j,f,scope,toRules,rulesBack}=await zoneAutomationCrosslinkJourney();
  try{
   await j.selectZone(anchor);if(route==='native-rules')await j.menu('native-rules');
   const find=route==='native-rules'?rulesBack:toRules,button=find();assert(button&&!button.disabled,mode+' '+route);
   const n=j.historyRows.length,before=f.events.length,home=button.parentNode,foreign=f.document.createElement('div'),actorBefore=f.root.hass.user,socketBefore=f.connection.socket,
    historyBefore=f.sandbox.history.state,rectBefore=f.frame.getClientRects;
   f.document.body.append(foreign);
   if(mode==='outer-zero')f.frame.getClientRects=()=>[{width:0,height:0}];
   if(mode==='hidden')home.attrs['aria-hidden']='true';
   if(mode==='button-moved')foreign.append(button);
   if(mode==='observed-transplant'){foreign.append(button);home.append(button);}
   if(mode==='history')f.sandbox.history.state=route==='native-rules'?{psNativeRules:{anchor:BAnchor,section:'rules'}}:{psNativeZone:{anchor:BAnchor,room:null}};
   if(mode==='actor')f.root.hass.user={...actorBefore,is_admin:false};
   if(mode==='socket')f.connection.socket={readyState:1};
   if(mode==='stale-A-B-A'){await j.selectZone(BAnchor);if(route==='native-rules')await j.menu(route);await j.selectZone(anchor);if(route==='native-rules')await j.menu(route);assert(find()&&find()!==button);}
   const mark=j.historyRows.length;
   button.click(directCreationEvent(button));assert.equal(j.historyRows.length,mark,mode);
   if(mode==='button-moved')home.append(button);
   f.frame.getClientRects=rectBefore;delete home.attrs['aria-hidden'];f.sandbox.history.state=historyBefore;f.root.hass.user=actorBefore;f.connection.socket=socketBefore;
   button.click(directCreationEvent(button));assert.equal(j.historyRows.length,mark,mode+' restored');
   assert.equal(f.sandbox.view,route);assert.equal(j.directSelection(),['actor','socket'].includes(mode)?null:anchor,mode+' '+route);
   assert.equal(f.events.length,before);assert.equal(j.sceneCaptureLoads.length,0);if(mode!=='stale-A-B-A')assert.equal(mark,n);
  }finally{await j.stop(scope);}
 }
});
test('direct selected Zone Automation crosslink no overview or partial invitation and preserves existing scene link',async()=>{
 const p=await zoneAutomationCrosslinkJourney({directPartial:true});
 try{
  assert.equal(p.toRules(),undefined);assert.equal(p.rulesBack(),undefined);await p.j.selectZone(anchor);
  assert(!p.scope.readDirectStockPublication().completeRoster);assert.equal(p.toRules(),undefined);assert.equal(p.toScenes(),undefined);
  await p.j.menu('native-rules');assert.equal(p.rulesBack(),undefined);assert.equal(p.j.sceneCaptureLoads.length,0);
 }finally{await p.j.stop(p.scope);}
 const c=await zoneAutomationCrosslinkJourney();
 try{
  await c.j.selectZone(anchor);const go=c.toRules(),scenes=c.toScenes();assert(go&&scenes);
  const old=c.f.events.length;
  scenes.click(directCreationEvent(scenes));await c.j.pending();assert.equal(c.j.directSelection(),anchor);assert.equal(c.toRules(),undefined);assert.equal(c.rulesBack(),undefined);
  assert(c.toZone());assert.equal(c.j.sceneCaptureLoads.length,0);assert.equal(c.f.events.length,old);
 }finally{await c.j.stop(c.scope);}
});

const sceneToAfterrunCaption='Automationen dieser Zone · Nachlauf prüfen',ruleToDepartureCaption='Szenen dieser Zone · Ausschalt-Abdeckung prüfen';
const sceneAfterrunLink=j=>routeButton(j.nativeHost,sceneToAfterrunCaption);
const ruleDepartureLink=j=>routeButton(j.nativeHost,ruleToDepartureCaption);
test('direct selected Scene Afterrun crosslinks retain exact same-zone context, explicit navigation and zero wire',async()=>{
 for(const mobile of [true,false]){
  const {j,f,scope,toScenes}=await zoneAutomationCrosslinkJourney({mobile});
  try{
   assert(!sceneAfterrunLink(j)&&!ruleDepartureLink(j));
   await j.menu('native-scenes');assert(!sceneAfterrunLink(j));
   await j.menu('native-rules');assert(!ruleDepartureLink(j));
   await j.menu('native-zones');await j.selectZone(BAnchor);
   toScenes().click(directCreationEvent(toScenes()));await j.pending();
   const go=sceneAfterrunLink(j),n=j.historyRows.length,before=f.events.length,lease=scope.readDirectStockPublication().current;
   assert(go&&!go.disabled&&!go.hidden,'selected scenes needs direct same-zone Nachlauf link');
   assert(!ruleDepartureLink(j));assert.match(routeText(j.nativeHost),/Scene B/);
   for(const event of [directCreationEvent(go,{trusted:false}),directCreationEvent(go,{currentTarget:{}}),directCreationEvent(go,{phase:0}),directCreationEvent(go,{route:[go]})])go.click(event);
   j.setDirty(true);go.click(directCreationEvent(go));j.setDirty(false);
   f.parent.history.state={dialog:true};go.click(directCreationEvent(go));f.parent.history.state=null;
   assert.equal(j.historyRows.length,n);assert.equal(f.events.length,before);assert(!go.disabled);
   go.click(directCreationEvent(go));await j.pending();
   assert.equal(f.sandbox.view,'native-rules');assert.equal(j.directSelection(),BAnchor);
   assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeRules:{anchor:BAnchor,section:'rules'}});
   assert.equal(j.historyRows.length,n+1);assert(!go.isConnected);assert.match(routeText(j.nativeHost),/Rule B/);
   assert.doesNotMatch(routeText(j.nativeHost),/Rule A|Scene B/);
   assert(!sceneAfterrunLink(j));const back=ruleDepartureLink(j);assert(back&&!back.disabled);
   go.click(directCreationEvent(go));assert.equal(j.historyRows.length,n+1);
   back.click(directCreationEvent(back));await j.pending();assert.equal(f.sandbox.view,'native-scenes');assert.equal(j.directSelection(),BAnchor);
   assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeRules:{anchor:BAnchor,section:'scenes'}});
   assert.equal(j.historyRows.length,n+2);assert(!back.isConnected);assert(sceneAfterrunLink(j)!==go);
   back.click(directCreationEvent(back));assert.equal(j.historyRows.length,n+2);
   await j.pop(-1);assert.equal(f.sandbox.view,'native-rules');assert.equal(j.directSelection(),BAnchor);assert(ruleDepartureLink(j)!==back);
   await j.pop(-1);assert.equal(f.sandbox.view,'native-scenes');assert.equal(j.directSelection(),BAnchor);
   assert.equal(j.historyRows.length,n+2);assert.equal(scope.readDirectStockPublication().current,lease);
   assert.equal(f.events.length,before);assert.equal(j.sceneCaptureLoads.length,0);assert.equal(j.watch.pending.length,4);f.assertPassive();
  }finally{await j.stop(scope);}
 }
 const p=await zoneAutomationCrosslinkJourney({directPartial:true});
 try{
  await p.j.selectZone(anchor);await p.j.menu('native-scenes');assert(!sceneAfterrunLink(p.j));
  await p.j.menu('native-rules');assert(!ruleDepartureLink(p.j));assert.equal(p.j.sceneCaptureLoads.length,0);
 }finally{await p.j.stop(p.scope);}
});
test('direct selected Scene Afterrun crosslink preserves an actual unsaved scene capture until explicit reset, and does not replay a displaced opener',async()=>{
 const specs=captureSpecs(),devices=[...new Set(specs.map(row=>row.deviceId).filter(Boolean))].map(id=>physicalDevice(id));
 const {j,f,scope,toScenes}=await zoneSceneCrosslinkJourney({directMembers:specs,directDevices:devices});
 try{
  const before=f.events.length;await j.selectZone(anchor);toScenes().click(directCreationEvent(toScenes()));await j.pending();
  const capture=routeButton(j.nativeHost,'So gefällt’s mir · Lichtzustände erfassen');capture.click(directCreationEvent(capture));await waitForCount(j.sceneCaptureMounts,1);
  const m=j.sceneCaptureMounts[0],ui=captureDraftControls(m),go=sceneAfterrunLink(j),n=j.historyRows.length;
  assert(go&&!go.disabled,'same-zone Nachlauf link is present next to actual scene capture');ui.open();ui.choose(0);const draft=ui.output.value;assert(draft&&m.mounted.hasUnsavedChanges());
  go.click(directCreationEvent(go));await j.pending();assert.equal(j.historyRows.length,n);assert.equal(f.sandbox.view,'native-scenes');
  assert.match(routeText(go.parentNode),/Ungespeicherter Szenenentwurf/);assert.equal(f.document.activeElement,go);
  assert.equal(ui.output.value,draft);assert(m.receipt.scopeCurrent());
  const reset=routeButton(m.host,'Entwurf zurücksetzen');reset.onclick(directCreationEvent(reset,{trusted:false}));assert(m.mounted.hasUnsavedChanges());
  reset.onclick(directCreationEvent(reset));assert.equal(m.mounted.hasUnsavedChanges(),false);assert.equal(ui.output.value,'');
  go.click(directCreationEvent(go));await j.pending();assert.equal(f.sandbox.view,'native-rules');assert.equal(j.directSelection(),anchor);
  assert.equal(j.historyRows.length,n+1);assert(!m.receipt.scopeCurrent());
  const back=ruleDepartureLink(j),home=back.parentNode,foreign=f.document.createElement('div');assert(back&&!back.disabled);f.document.body.append(foreign);
  foreign.append(back);home.append(back);back.click(directCreationEvent(back));assert(back.disabled);assert.equal(j.historyRows.length,n+1);
  assert.equal(f.sandbox.view,'native-rules');assert.equal(f.events.length,before);assert.equal(j.sceneCaptureLoads.length,1);f.assertPassive();
 }finally{await j.stop(scope);}
});

test('direct selected Scene Afterrun crosslink retires actual local departure comparison and reopens only fresh deliberate detail',async()=>{
 const scene={...metaSceneSpec(),attrs:{id:'fixture_scene_id',entity_id:[sceneLeafA]}};
 const {j,f,scope,toScenes}=await zoneSceneCrosslinkJourney({directMetadataMount:true,directSceneActivation:true,directSceneDevices:departureDevices(),
  directDevices:departureDevices(),directMembers:[scene,...departureMembers(),metaRuleSpec()],
  sceneMetadataReply:(method,path)=>{assert.equal(method,'GET');assert.equal(path,'config/scene/config/fixture_scene_id');
   return {id:'fixture_scene_id',name:'Fixture scene',entities:{[sceneLeafA]:{state:'off'}}};},metadataReply:metadataCall});
 try{
  await j.selectZone(anchor);toScenes().click(directCreationEvent(toScenes()));await j.pending();const before=f.events.length;
  const detail=routeButton(j.nativeHost,'Konfiguration prüfen');assert(detail&&!detail.disabled);
  stockMetadataSubmit(detail);await waitForCount(f.events,before+3);await turn();
  const box=departureSection({j}),local=departureChoice({j},sceneLeafA,'exempt');assert(box&&local.select.value==='exempt');
  const summary=box.children.find(node=>node.getAttribute('data-ps-stock-departure-summary')==='true');assert.match(summary.textContent,/1 bewusst ausgenommen/);
  const toRule=sceneAfterrunLink(j);assert(toRule&&!toRule.disabled);toRule.click(directCreationEvent(toRule));await j.pending();
  assert.equal(f.sandbox.view,'native-rules');assert.equal(j.directSelection(),anchor);assert(!summary.isConnected);assert.equal(summary.textContent,'');
  assert(!detail.isConnected&&!local.select.isConnected);assert(!departureSection({j}));assert.equal(f.events.length,before+3);
  const rule=routeButton(j.nativeHost,'Konfiguration prüfen');assert(rule&&!rule.disabled&&!rule.hidden);const toScene=ruleDepartureLink(j);
  toScene.click(directCreationEvent(toScene));await j.pending();assert.equal(f.sandbox.view,'native-scenes');assert.equal(j.directSelection(),anchor);
  assert(!rule.isConnected);assert(!departureSection({j}));assert.equal(f.events.length,before+3);
  const fresh=routeButton(j.nativeHost,'Konfiguration prüfen');assert(fresh!==detail&&!fresh.disabled);
  stockMetadataSubmit(fresh);await waitForCount(f.events,before+6);await turn();
  assert.equal(departureRow({j},sceneLeafA).select.value,'');assert.match(routeText(departureSection({j})),/0 bewusst ausgenommen/);
  assert.deepEqual(plain(f.events.slice(before)),Array.from({length:2},()=>['attest','auth/current_user',['api','GET','config/scene/config/fixture_scene_id']]).flat());
  f.assertPassive();
 }finally{await j.stop(scope);}
});

// Exact current at-read review invitation. No rule is selected or altered
// by this test; the destination is only the existing same-zone Automation list.
const zoneReviewCaption='Bestehende Automationen dieser Zone öffnen';
function repeatedZoneHistoryRows(req){
 const rows=selectedZoneHistoryRows(req)[motionA],start=Date.parse(req.start_time)/1000;
 return {[motionA]:[...rows.slice(0,3),{s:'on',lu:start+310,a:{device_class:'motion'}}]};
}
async function selectedZoneReviewHarness(options={}){
 const x=await selectedZoneObservationHarness({...options,motionReply:options.motionReply??repeatedZoneHistoryRows,
  flags:{directSceneCapture:true,...options.flags}});
 x.f.parent.history={state:null};return {...x,review:()=>routeButton(x.j.nativeHost,zoneReviewCaption)};
}
test('direct selected at-read rule review opens only the same zone Automation list on a separate trusted click',async()=>{
 for(const mobile of [true,false]){
  const x=await selectedZoneReviewHarness({flags:{mobile}});try{
   const {j,f,scope}=x,lease=scope.readDirectStockPublication().current,n=j.historyRows.length;
   assert.equal(x.review(),undefined);assert.equal(x.events().length,0);
   assert.equal(await x.click(),true);assert.equal(x.reads(),2);assert.equal(x.events().length,5);
   assert.deepEqual(x.events()[2],x.events()[4]);repeatedZoneHistoryRows(x.events()[3]);
   assert.equal(j.historyRows.length,n);assert.equal(f.sandbox.view,'native-settings');
   const go=x.review();assert(go&&!go.disabled&&!go.hidden);
   assert.match(x.text(),/Gemeldete Aktivierungen: 2 · Zusammengefasste Folgen mit mindestens 5 Minuten Abstand: 2/);assert.match(x.text(),/Vorschlag zur Prüfung; keine gelernte Dauer oder Regeländerung/);
   for(const event of [directCreationEvent(go,{trusted:false}),directCreationEvent(go,{currentTarget:{}}),
      directCreationEvent(go,{phase:0}),directCreationEvent(go,{type:'keydown'}),directCreationEvent(go,{route:[go]}),
      {...directCreationEvent(go),defaultPrevented:true}])go.click(event);
   assert.equal(j.historyRows.length,n);assert.equal(x.events().length,5);
   j.setDirty(true);go.click(directCreationEvent(go));assert.equal(j.historyRows.length,n);j.setDirty(false);
   f.parent.history.state={dialog:'more-info'};go.click(directCreationEvent(go));assert.equal(j.historyRows.length,n);f.parent.history.state=null;
   go.click(directCreationEvent(go));await j.pending();
   assert.equal(f.sandbox.view,'native-rules');assert.equal(j.directSelection(),anchor);
   assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeRules:{anchor,section:'rules'}});
   assert.equal(j.historyRows.length,n+1);assert(!go.isConnected);assert.equal(x.review(),undefined);
   assert.equal(x.events().length,5);assert.equal(j.watch.pending.length,4);assert.equal(scope.readDirectStockPublication().current,lease);
   go.click(directCreationEvent(go));assert.equal(j.historyRows.length,n+1);
   await j.pop(-1);assert.equal(f.sandbox.view,'native-settings');assert.equal(j.directSelection(),anchor);
   assert.equal(x.review(),undefined);assert.equal(x.events().length,5);assert.equal(x.reads(),2);
   go.click(directCreationEvent(go));assert.equal(j.historyRows.length,n+1);f.assertPassive();
  }finally{await x.stop();}
 }
});
test('direct selected at-read rule review observed physical, route and current root withdrawal cannot revive old invitation',async()=>{
 for(const mode of ['move-tick','move-restore','holder-restore','hidden','outer-zero','history','root','other-route']){
  const x=await selectedZoneReviewHarness();try{
   const {j,f}=x;assert.equal(await x.click(),true);
   const go=x.review();assert(go&&!go.disabled,mode);
   const home=go.parentNode,outer=home.parentNode,foreign=f.document.createElement('div'),prior=f.sandbox.history.state,rect=f.frame.getClientRects;
   f.document.body.append(foreign);const mark=j.historyRows.length;
   if(mode==='move-tick'){foreign.append(go);f.tick();home.append(go);f.tick();}
   if(mode==='move-restore'){foreign.append(go);home.append(go);}
   if(mode==='holder-restore'){foreign.append(home);outer.append(home);}
   if(mode==='hidden'){go.hidden=true;f.tick();go.hidden=false;f.tick();}
   if(mode==='outer-zero'){f.frame.getClientRects=()=>[{width:0,height:0}];f.tick();f.frame.getClientRects=rect;f.tick();}
   if(mode==='history')f.sandbox.history.state={psNativeSettings:{anchor:BAnchor,section:'habitus'}};
   if(mode==='root'){const root=f.root.hass.entities[anchor];root.unique_id='withdrawn-review-root';f.tick();delete root.unique_id;f.tick();}
   if(mode==='other-route'){await j.menu('native-scenes');await j.pop(-1);assert.equal(j.directSelection(),anchor);}
   const before=j.historyRows.length;go.click(directCreationEvent(go));assert.equal(j.historyRows.length,before,mode);
   if(mode==='history')f.sandbox.history.state=prior;
   go.click(directCreationEvent(go));assert.equal(j.historyRows.length,before,mode+' restored');
   assert.equal(x.review(),undefined,mode);assert.equal(x.events().length,5,mode);assert.equal(x.reads(),2);
   if(mode!=='other-route')assert.equal(mark,before);
   f.assertPassive();
  }finally{await x.stop();}
 }
});
test('direct selected at-read rule review is not offered before the same post-inspect or without physical observer custody',async()=>{
 const x=await selectedZoneReviewHarness({localReply:(_body,n)=>({status:200,body:{zone_id:'local-a',revision:n===2?8:7,label_id:'fixture',
  choices:{[motionA]:{decision:'relevant',status:'bound'}}}})});
 try{await x.click();assert.equal(x.events().length,5);assert.equal(x.reads(),2);assert.equal(x.review(),undefined);
  assert.doesNotMatch(x.text(),/Gemeldete Aktivierungen:/);x.f.assertPassive();}finally{await x.stop();}
 const y=await selectedZoneReviewHarness();try{
  y.f.document.defaultView.MutationObserver=undefined;
  assert.equal(await y.click(),true);assert.match(y.text(),/Gemeldete Aktivierungen: 2/);assert.equal(y.review(),undefined);
  assert.match(y.text(),/Quellenauswahl beim Lesen: 1 von 2 aktuell zulässigen, eindeutig zugeordneten Bewegungseingängen/);
  assert.match(y.text(),/Noch kein Prüfvorschlag: sicherer Prüfwechsel zur Automationsübersicht nicht bestätigt\./);
  assert.doesNotMatch(y.text(),/weniger als zwei|Vorschlag zur Prüfung; keine gelernte Dauer/);
  assert.equal(y.events().length,5);y.f.assertPassive();
 }finally{await y.stop();}
});


const houseDirectFixtureFlags=(same=true)=>({directPlan:true,directSecondZone:true,directHabitusEngine:true,directDevices:[physicalDevice(firstDevice),physicalDevice(secondDevice)],directMembers:[
 {id:'switch.house_a',platform:'zha',state:'off',deviceId:firstDevice,labels:['fixture']},
 {id:'switch.house_b',platform:'zha',state:'on',deviceId:same?firstDevice:secondDevice,labels:['fixture_b']},
 {id:'switch.house_shared',platform:'fixture',state:'unknown',labels:['fixture','fixture_b']},
 {id:'light.house_missing',platform:'fixture',state:'off',labels:['fixture','fixture_b'],missingState:true},
 {id:'light.house_hidden',platform:'fixture',state:'on',labels:['fixture'],hiddenBy:'user'},
 {id:'switch.house_disabled',platform:'fixture',state:'off',labels:['fixture_b'],disabledBy:'user'},
 {id:'switch.house_foreign',platform:'fixture',state:'on',labels:['foreign']},
].map((row,i)=>({...row,attrs:{friendly_name:row.id,device_class:'outlet'},registryId:(i+20).toString(16).padStart(32,'0')}))});
test('direct house summary uses the existing exact owner device relation even for singletons across two zones, shared point counted once',async()=>{
 const {readDirectStockHouseSummary:summary}=await directStockModulePromise;
 for(const same of [true,false]){
  const {f,watch,run}=await directOwnerFixture(houseDirectFixtureFlags(same));
  f.root.hass.states['binary_sensor.fixture_b'].state='off';
  const scope=await finishDirectOwner(run(),watch);assert(scope);
  const old=scope.readDirectStockPublication(),witness=old.houseWitness;
  assert(old.completeRoster&&Object.isFrozen(witness)&&Object.isFrozen(witness.controls)&&Object.isFrozen(witness.omittedByZone));
  const a=old.zones.find(z=>z.id===anchor),b=old.zones.find(z=>z.id==='binary_sensor.fixture_b');
  assert.equal(a.devicePlan.devices.length,0);assert.equal(b.devicePlan.devices.length,0);
  assert(a.devicePlan.ungrouped.includes('switch.house_a'));assert(b.devicePlan.ungrouped.includes('switch.house_b'));
  const tokens=Object.fromEntries(witness.controls.map(row=>[row.entity,row.group]));
  assert(Number.isSafeInteger(tokens['switch.house_a'])&&Number.isSafeInteger(tokens['switch.house_b']));
  assert.equal(tokens['switch.house_a']===tokens['switch.house_b'],same);assert.equal(tokens['switch.house_shared'],null);
  assert.deepEqual(Object.keys(witness).sort(),['controls','omittedByZone','omittedUnion']);
  assert.doesNotMatch(JSON.stringify(witness),new RegExp([firstDevice,secondDevice,'house_missing','house_hidden','house_disabled','house_foreign','Tisch'].join('|')));
  const before=f.events.length,calls=()=>scope.readDirectStockPublication();
  let r=summary(old,()=>true,calls);assert(r&&Object.isFrozen(r)&&Object.isFrozen(r.union)&&Object.isFrozen(r.zones));
  assert.deepEqual(plain(r.presenceSignals),{on:1,off:1,unknown:0});
  assert.deepEqual(plain(r.union.controls),{total:4,on:2,off:1,unknown:1,unmapped:2,shared:1});
  assert.deepEqual(plain(r.union.registeredGroups),{total:same?1:2,withReportedOn:1,withOnlyReportedOff:same?0:1,withUnknownWithoutOn:0});
  assert.equal(r.union.omitted,3);assert.equal(r.union.incomplete,true);assert.equal(r.wholeHouseComplete,false);
  assert.deepEqual(plain(r.zones.map(z=>z.omitted)),[2,2]);assert.equal(before,5);
  f.root.hass.states={...f.root.hass.states,'switch.house_b':{...f.root.hass.states['switch.house_b'],state:'off'},'binary_sensor.fixture_b':{...f.root.hass.states['binary_sensor.fixture_b'],state:'unknown'}};
  f.tick();const next=calls();assert.equal(next.houseWitness,witness);assert.equal(next.current,old.current);
  r=summary(old,()=>true,calls);assert.equal(r.union.controls.on,1);assert.equal(r.union.controls.off,2);
  assert.equal(r.union.registeredGroups.withOnlyReportedOff,same?1:2);assert.equal(r.presenceSignals.unknown,1);assert.equal(f.events.length,before);
  f.root.hass.entities['switch.house_a'].device_id=secondDevice;
  f.tick();assert.equal(old.current(),false);f.root.hass.entities['switch.house_a'].device_id=firstDevice;
  assert.equal(summary(old,()=>true,calls),null);assert.equal(calls(),null);assert.equal(f.events.length,before);
  await finishDirectOff(watch,4);f.assertPassive();
 }
});
test('direct house summary optional identity never makes partial or unproved control/device grouping complete',async()=>{
 const {readDirectStockHouseSummary:summary}=await directStockModulePromise;
 for(const mode of ['partial','missing-device','duplicate-id','disabled-device']){
  const flags=houseDirectFixtureFlags();
  if(mode==='partial')flags.directPartial=true;
  if(mode==='missing-device')flags.directDevices.shift();
  if(mode==='duplicate-id')flags.directMembers[0].registryId=flags.directMembers[1].registryId;
  if(mode==='disabled-device')flags.directDevices[0].disabled_by='user';
  const {f,watch,run}=await directOwnerFixture(flags),scope=await finishDirectOwner(run(),watch);assert(scope,mode);
  const pub=scope.readDirectStockPublication(),r=summary(pub,()=>true,()=>scope.readDirectStockPublication());
  assert(r,mode);assert.equal(r.union.registeredGroups.total,0,mode);assert.equal(r.union.incomplete,true,mode);
  assert.equal(r.wholeHouseComplete,false);assert.equal(r.union.controls.unmapped,4);
  if(mode==='partial'){assert.equal(pub.houseWitness,undefined);assert.equal(r.rootRosterComplete,false);assert.equal(r.union.omitted,null);}
  else{assert.equal(r.union.omitted,3);assert.equal(r.rootRosterComplete,true);}
  assert.equal(f.events.length,5,mode);scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();
 }
});

for(const mobile of [true,false])test('direct selected scene dirty crosslink must keep exact mounted draft rather than drop it before returning '+mobile,async()=>{
  const specs=captureSpecs(),devices=[...new Set(specs.map(row=>row.deviceId).filter(Boolean))].map(id=>physicalDevice(id));
  const {j,f,scope,toScenes,toZone}=await zoneSceneCrosslinkJourney({mobile,directMembers:specs,directDevices:devices});
  try{
   const before=f.events.length;
   await j.selectZone(anchor);const go=toScenes();assert(go);go.click(directCreationEvent(go));await j.pending();
   const capture=routeButton(j.nativeHost,'So gefällt’s mir · Lichtzustände erfassen');assert(capture&&!capture.disabled);
   capture.click(directCreationEvent(capture));await waitForCount(j.sceneCaptureMounts,1);
   const m=j.sceneCaptureMounts[0],ui=captureDraftControls(m);ui.open();ui.choose(0);
   const draft=ui.output.value,n=j.historyRows.length,old=toZone();
   assert(draft);assert(m.receipt.scopeCurrent());assert(old&&!old.disabled);
   old.click(directCreationEvent(old));await j.pending();
   const observed={mobile,view:f.sandbox.view,historyBefore:n,historyAfter:j.historyRows.length,scopeCurrent:m.receipt.scopeCurrent(),draftRetained:ui.output.value===draft,sceneCaptureLoads:j.sceneCaptureLoads.length,wire:f.events.length-before};
   console.log('DIRTY_SCENE_CROSSLINK '+JSON.stringify(observed));
   assert.equal(observed.view,'native-scenes');assert.equal(observed.historyAfter,n);assert(observed.scopeCurrent);assert(observed.draftRetained);
   assert.equal(observed.sceneCaptureLoads,1);assert.equal(observed.wire,0);
  }finally{await j.stop(scope);}
});

for(const mobile of [true,false])test('direct selected scene dirty crosslink blocks collapsed or name-only draft, exact deliberate reset permits same route once '+mobile,async()=>{
 const specs=captureSpecs(),devices=[...new Set(specs.map(row=>row.deviceId).filter(Boolean))].map(id=>physicalDevice(id));
 const {j,f,scope,toScenes,toZone}=await zoneSceneCrosslinkJourney({mobile,directMembers:specs,directDevices:devices});
 try{
  const before=f.events.length;
  await j.selectZone(anchor);toScenes().click(directCreationEvent(toScenes()));await j.pending();
  const capture=routeButton(j.nativeHost,'So gefällt’s mir · Lichtzustände erfassen');capture.click(directCreationEvent(capture));await waitForCount(j.sceneCaptureMounts,1);
  const m=j.sceneCaptureMounts[0],ui=captureDraftControls(m),button=toZone(),n=j.historyRows.length,
   reset=routeButton(m.host,'Entwurf zurücksetzen'),name=ui.draft.children.find(node=>node.tag==='label').children[0];
  assert(reset&&reset.disabled);assert.equal(m.mounted.hasUnsavedChanges(),false);
  name.value=' ';name.sourceEvents.get('input')({});assert.equal(m.mounted.hasUnsavedChanges(),true);
  button.click(directCreationEvent(button));await j.pending();assert.equal(j.historyRows.length,n);assert.equal(f.sandbox.view,'native-scenes');
  assert.match(routeText(button.parentNode),/Ungespeicherter Szenenentwurf.*Entwurf zurücksetzen/);assert.equal(f.document.activeElement,button);
  name.value='Lichtszene';name.sourceEvents.get('input')({});assert.equal(m.mounted.hasUnsavedChanges(),false);
  ui.open();ui.choose(0);const draft=ui.output.value;assert(draft);
  ui.draft.open=false;ui.draft.sourceEvents.get('toggle')({});assert.equal(ui.output.value,'');assert.equal(m.mounted.hasUnsavedChanges(),true);
  button.click(directCreationEvent(button));await j.pending();assert.equal(j.historyRows.length,n);assert.equal(j.directSelection(),anchor);assert.equal(m.receipt.scopeCurrent(),true);
  assert.equal(f.document.activeElement,button);assert(m.mounted.hasUnsavedChanges());
  ui.open();assert.equal(ui.output.value,draft);
  reset.onclick(directCreationEvent(reset,{trusted:false}));assert(m.mounted.hasUnsavedChanges());assert.equal(ui.output.value,draft);
  reset.onclick(directCreationEvent(reset));assert.equal(m.mounted.hasUnsavedChanges(),false);assert.equal(ui.output.value,'');assert(ui.checks.every(x=>!x.checked));assert(reset.disabled);
  reset.onclick(directCreationEvent(reset));assert.equal(j.historyRows.length,n);assert.equal(f.events.length,before);
  button.click(directCreationEvent(button));await j.pending();assert.equal(f.sandbox.view,'native-zones');assert.equal(j.directSelection(),anchor);
  assert.equal(j.historyRows.length,n+1);assert.equal(m.receipt.scopeCurrent(),false);assert.equal(f.events.length,before);
  await j.pop(-1);assert.equal(f.sandbox.view,'native-scenes');assert.equal(j.directSelection(),anchor);
  assert.equal(j.sceneCaptureLoads.length,1);assert.equal(j.sceneCaptureMounts.length,1);assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});
test('direct selected scene dirty crosslink cannot retain a draft after observed owner withdrawal',async()=>{
 const specs=captureSpecs(),devices=[...new Set(specs.map(row=>row.deviceId).filter(Boolean))].map(id=>physicalDevice(id));
 const {j,f,scope,toScenes,toZone}=await zoneSceneCrosslinkJourney({directMembers:specs,directDevices:devices});
 try{
  await j.selectZone(anchor);toScenes().click(directCreationEvent(toScenes()));await j.pending();
  const capture=routeButton(j.nativeHost,'So gefällt’s mir · Lichtzustände erfassen');capture.click(directCreationEvent(capture));await waitForCount(j.sceneCaptureMounts,1);
  const m=j.sceneCaptureMounts[0],ui=captureDraftControls(m),button=toZone(),n=j.historyRows.length,before=f.events.length;
  ui.open();ui.choose(0);assert(m.mounted.hasUnsavedChanges());
  const reset=routeButton(m.host,'Entwurf zurücksetzen'),actor=f.root.hass.user;f.root.hass.user={...actor,is_admin:false};
  f.tick();button.click(directCreationEvent(button));await j.pending();
  assert.equal(m.receipt.scopeCurrent(),false);assert.equal(m.mounted.hasUnsavedChanges(),false);assert.equal(ui.output.value,'');assert(reset.disabled);assert(ui.checks.every(x=>!x.checked));
  f.root.hass.user=actor;button.click(directCreationEvent(button));reset.onclick(directCreationEvent(reset));await j.pending();
  assert.equal(j.historyRows.length,n);assert.equal(f.events.length,before);assert.equal(m.receipt.scopeCurrent(),false);assert.equal(j.sceneCaptureLoads.length,1);
 }finally{await j.stop(scope);}
});

test('direct selected at-read review card keeps the exact admitted source name, count, gap and window until deliberate opening in both viewports',async()=>{
 for(const mobile of [true,false]){
  const x=await selectedZoneReviewHarness({flags:{mobile},motionReply:req=>{
   const result=repeatedZoneHistoryRows(req);result[motionA].push({s:'unknown',lu:Date.parse(req.start_time)/1000+320,a:{device_class:'motion'}});return result;
  }});
  try{
   const {j,f,scope}=x,label='Büro Nord Bewegungsmelder',foreignLabel='Fremde Bewegungsquelle',ignoredLabel='Nicht bestätigte Bewegung';
   const states={...f.root.hass.states};
   for(const [id,name] of [[motionA,label],[motionB,foreignLabel],[zoneObservationUnreviewed,ignoredLabel]])states[id]={...states[id],attributes:{...states[id].attributes,friendly_name:name}};
   f.root.hass.states=states;f.tick();
   const lease=scope.readDirectStockPublication().current;
   assert.equal(scope.readDirectStockPublication().zones.find(z=>z.id===anchor).members.find(m=>m.id===motionA).name,label);
   const n=j.historyRows.length;assert.equal(x.events().length,0);
   assert.equal(await x.click(),true);assert.equal(x.events().length,5);assert.equal(x.reads(),2);
   const text=x.text(),req=x.events()[3];
   assert(text.includes(label+' ('+motionA+'): 2 beobachtete Aktivierungen · 4 auswertbare Meldungen · Lücken oder fehlende Ausgangslage'));
   assert(!text.includes(foreignLabel)&&!text.includes(ignoredLabel)&&!text.includes(motionB)&&!text.includes(zoneObservationUnreviewed));
   assert.match(text,/Gemeldete Aktivierungen: 2 · Zusammengefasste Folgen mit mindestens 5 Minuten Abstand: 2/);
   assert(text.includes(new Date(req.start_time).toLocaleString('de-DE'))&&text.includes(new Date(req.end_time).toLocaleString('de-DE')));
   assert.match(text,/Frühere Gerätezuordnung und durchgängige Abdeckung nicht belegt; beim Lesen geprüft, nichts gespeichert/);
   assert.match(text,/Quellenauswahl beim Lesen: 1 von 2 aktuell zulässigen, eindeutig zugeordneten Bewegungseingängen für diese Abfrage bestätigt; 1 ohne bestätigte Relevanz nicht einbezogen\./);
   assert.doesNotMatch(text,/Noch kein Prüfvorschlag:/);
   assert.match(text,/keine Regelzuordnung\. Beim Öffnen der Automationen endet diese Beobachtung/);
   const go=routeButton(j.nativeHost,'Bestehende Automationen dieser Zone öffnen');assert(go&&!go.disabled);
   const box=go.parentNode.parentNode,results=box.children.find(node=>node.tag==='ul');
   assert.equal(results.attrs['aria-label'],'Bewegungsquellen beim Lesen');assert.equal(results.children.length,1);
   assert.equal(j.historyRows.length,n);assert.equal(scope.readDirectStockPublication().current,lease);
   go.click(directCreationEvent(go));await j.pending();assert.equal(f.sandbox.view,'native-rules');assert.equal(j.directSelection(),anchor);
   assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeRules:{anchor,section:'rules'}});assert.equal(j.historyRows.length,n+1);
   assert(!x.text().includes(label)&&!go.isConnected);assert.equal(x.events().length,5);assert.equal(x.reads(),2);
   await j.pop(-1);assert.equal(f.sandbox.view,'native-settings');assert(!x.text().includes(label)&&!x.review());assert.equal(x.events().length,5);
   f.assertPassive();
  }finally{await x.stop();}
 }
});
test('direct selected at-read review card withdraws the source name and review on observed current root loss; malformed display name falls back to actual entity',async()=>{
 for(const malformed of [false,true]){
  const x=await selectedZoneReviewHarness();try{
   const {j,f,scope}=x,label=malformed?'Bad\u202eName':'Bewegung aktuell gelesen',prior=f.root.hass.states[motionA];
   f.root.hass.states={...f.root.hass.states,[motionA]:{...prior,attributes:{...prior.attributes,friendly_name:label}}};f.tick();
   assert.equal(await x.click(),true);assert.equal(x.events().length,5);
   assert(x.text().includes(malformed?motionA+': 2 beobachtete Aktivierungen':label+' ('+motionA+')'));
   if(malformed)assert(!x.text().includes(label));
   const go=routeButton(j.nativeHost,'Bestehende Automationen dieser Zone öffnen'),n=j.historyRows.length;assert(go);
   const root=f.root.hass.entities[anchor];root.unique_id='withdrawn-review-root';f.tick();delete root.unique_id;f.tick();
   assert(!x.text().includes(label)&&!x.text().includes(motionA+':')&&!x.review());
   go.click(directCreationEvent(go));assert.equal(j.historyRows.length,n);assert.equal(x.events().length,5);assert.equal(x.reads(),2);
   f.assertPassive();
  }finally{await x.stop();}
 }
});

test('direct same-anchor scene history must not retain old draft while actual outer stock owner has zero visible area',async()=>{
 const observations=[];
 for(const mobile of [true,false])for(const field of ['frame','panel']){
  const x=await localCaptureFixture({mobile}),{j,f,scope}=x;
  try{
   const pick=routeButton(j.nativeHost,'Andere Habitus-Zone wählen');
   pick.click({isTrusted:true,currentTarget:pick});await j.pending();assert.equal(j.directSelection(),null);
   const choice=routeButton(j.nativeHost,scope.readDirectStockPublication().zones.find(z=>z.id===anchor).name);
   choice.click({isTrusted:true,currentTarget:choice});await j.pending();assert.equal(j.directSelection(),anchor);
   x.open();const m=await x.mounted(),ui=captureDraftControls(m);ui.open();ui.choose(0);
   const yaml=ui.output.value,before=f.events.length,history=plain(j.historyRows),rect=f[field].getClientRects;
   assert(yaml&&m.receipt.scopeCurrent());assert.deepEqual(history.at(-1),history.at(-3));
   f[field].getClientRects=()=>[{width:0,height:0}];await j.pop(-2);
   const during={attached:m.host.isConnected===true,retained:ui.output.value===yaml,current:m.receipt.scopeCurrent()};
   f[field].getClientRects=rect;await j.pop(2);
   const restored={attached:m.host.isConnected===true,retained:ui.output.value===yaml,current:m.receipt.scopeCurrent()};
   console.log('SAME_ANCHOR_SCENE_OUTER '+JSON.stringify({mobile,field,during,restored,events:f.events.length-before}));
   assert.deepEqual(plain(j.historyRows),history);assert.equal(f.events.length,before);
   observations.push({mobile,field,during,restored});
  }finally{await j.stop(scope);}
 }
 for(const row of observations)assert.deepEqual([row.during,row.restored],[{attached:false,retained:false,current:false},{attached:false,retained:false,current:false}],row.field+' '+row.mobile);
});

test('direct selected scene capture observes outer zero area before restoration and same-anchor history cannot revive it',async()=>{
 for(const mobile of [true,false])for(const field of ['frame','panel']){
  const x=await localCaptureFixture({mobile}),{j,f,scope}=x;
  try{
   const pick=routeButton(j.nativeHost,'Andere Habitus-Zone wählen');
   pick.click({isTrusted:true,currentTarget:pick});await j.pending();assert.equal(j.directSelection(),null);
   const choice=routeButton(j.nativeHost,scope.readDirectStockPublication().zones.find(z=>z.id===anchor).name);
   choice.click({isTrusted:true,currentTarget:choice});await j.pending();assert.equal(j.directSelection(),anchor);
   x.open();const m=await x.mounted(),ui=captureDraftControls(m);ui.open();ui.choose(0);
   const before=f.events.length,history=plain(j.historyRows),rect=f[field].getClientRects;
   assert(ui.output.value&&m.receipt.scopeCurrent());assert.deepEqual(history.at(-1),history.at(-3));
   f[field].getClientRects=()=>[{width:0,height:0}];f.tick();
   assert.equal(ui.output.value,'');assert.equal(m.receipt.scopeCurrent(),false);
   f[field].getClientRects=rect;f.tick();assert.equal(m.receipt.scopeCurrent(),false);
   await j.pop(-2);await j.pop(2);
   assert.equal(m.host.isConnected,false);assert.equal(ui.output.value,'');assert.equal(m.receipt.scopeCurrent(),false);
   assert.deepEqual(plain(j.historyRows),history);assert.equal(f.events.length,before);
  }finally{await j.stop(scope);}
 }
});

test('direct House departure review reports affected absent B and opens same selected Zone then existing Scenes at both widths without wire',async()=>{
 for(const mobile of [true,false]){
  const flags=houseDirectFixtureFlags(),directMembers=[...directManagementFlags.directMembers,...flags.directMembers];
  const {j,f,scope,toScenes,toZone}=await zoneSceneCrosslinkJourney({...flags,mobile,directMembers});
  try{
   f.root.hass.states[BAnchor].state='off';f.tick();await j.menu('native-zones');
   const find=()=>j.nativeHost.querySelectorAll('button').find(n=>n.attrs['data-ps-stock-house-review-zone']===BAnchor);
   const button=find();assert(button&&!button.hidden&&!button.disabled);assert.match(button.textContent,/Zone prüfen: .* Ein gemeldet/);
   const before=f.events.length,n=j.historyRows.length,lease=scope.readDirectStockPublication().current;
   for(const event of [directCreationEvent(button,{trusted:false}),directCreationEvent(button,{phase:0}),directCreationEvent(button,{route:[button]})])button.onclick(event);
   j.setDirty(true);button.onclick(directCreationEvent(button));assert.equal(j.historyRows.length,n);j.setDirty(false);
   f.parent.history.state={dialog:true};button.onclick(directCreationEvent(button));assert.equal(j.historyRows.length,n);f.parent.history.state=null;
   button.onclick(directCreationEvent(button));await j.pending();
   assert.equal(f.sandbox.view,'native-zones');assert.equal(j.directSelection(),BAnchor);
   assert.deepEqual(plain(j.historyRows.at(-1).state),{psNativeZone:{anchor:BAnchor,room:null}});assert.equal(j.historyRows.length,n+1);
   assert.equal(find(),undefined);assert(!button.isConnected);assert(toScenes()&&!toScenes().disabled);button.onclick(directCreationEvent(button));assert.equal(j.historyRows.length,n+1);
   const scenes=toScenes();scenes.click(directCreationEvent(scenes));await j.pending();
   assert.equal(f.sandbox.view,'native-scenes');assert.equal(j.directSelection(),BAnchor);assert.match(routeText(j.nativeHost),/Scene B/);assert(!routeText(j.nativeHost).includes('Scene A'));
   const back=toZone();assert(back&&!back.disabled);back.click(directCreationEvent(back));await j.pending();
   assert.equal(j.directSelection(),BAnchor);assert.equal(j.historyRows.length,n+3);assert.equal(f.events.length,before);
   assert.equal(scope.readDirectStockPublication().current,lease);assert.equal(j.watch.pending.length,4);assert.equal(j.sceneCaptureLoads.length,0);f.assertPassive();
  }finally{await j.stop(scope);}
 }
});
test('direct House departure review outer zero or stale withdrawn exact button denies old navigation',async()=>{
 for(const mode of ['frame-zero','panel-zero','stale','state-off']){
  const flags=houseDirectFixtureFlags(),directMembers=[...directManagementFlags.directMembers,...flags.directMembers];
  const {j,f,scope}=await zoneSceneCrosslinkJourney({...flags,directMembers});
  try{
   await j.menu('native-zones');const button=j.nativeHost.querySelectorAll('button').find(n=>n.attrs['data-ps-stock-house-review-zone']===BAnchor);
   assert(button&&!button.disabled);const n=j.historyRows.length,before=f.events.length;
   if(mode==='stale'){await j.selectZone(anchor);const count=j.historyRows.length;button.onclick(directCreationEvent(button));assert.equal(j.historyRows.length,count);}
   else if(mode==='state-off'){f.root.hass.states['switch.house_b'].state='off';f.tick();assert(button.hidden&&button.disabled);button.onclick(directCreationEvent(button));assert.equal(j.historyRows.length,n);}
   else{
    const node=mode==='frame-zero'?f.frame:f.panel,normal=node.getClientRects;node.getClientRects=()=>[{width:0,height:0}];
    button.onclick(directCreationEvent(button));assert.equal(j.historyRows.length,n);node.getClientRects=normal;
    button.onclick(directCreationEvent(button));assert.equal(j.historyRows.length,n);assert(button.disabled||!button.isConnected);
   }
   assert.equal(f.events.length,before);f.assertPassive();
  }finally{await j.stop(scope);}
 }
});

const timelineLamp='light.fixture_timeline_lamp',timelineShared='light.fixture_timeline_shared',timelineGroup='light.fixture_timeline_group';
const timelineMembers=()=>[
 {id:timelineLamp,platform:'fixture',state:'off',attrs:{}},
 {id:timelineShared,platform:'fixture',state:'on',attrs:{},labels:['fixture','fixture_b']},
 {id:timelineGroup,platform:'group',state:'on',attrs:{entity_id:[entity,timelineLamp]}}
];
function timelineReply(req,mode='recorded'){
 assert.deepEqual(plain(req),{type:'history/history_during_period',entity_ids:[anchor,entity,timelineLamp],
  start_time:new Date(Date.parse(req.end_time)-7200000).toISOString(),end_time:req.end_time,
  include_start_time_state:true,minimal_response:false,no_attributes:false,significant_changes_only:false});
 if(mode==='empty')return {};
 if(mode==='foreign')return {[timelineShared]:[]};
 const start=Date.parse(req.start_time)/1000;
 const row=(s,offset,a={})=>({s,lu:start+offset,a});
 return {[anchor]:[row('off',0,{device_class:'occupancy'}),row('on',30,{device_class:'occupancy'}),
  row('off',60,{device_class:'occupancy',restored:true}),row('off',70,{device_class:'occupancy'}),row('on',75,{device_class:'occupancy'})],
  [entity]:[row('off',0),row('on',40),row('off',80,{group_members:[timelineLamp]}),row('on',100),row('off',120)],
  [timelineLamp]:[]};
}
async function timelineOwnerHarness(options={}){
 const x=await directOwnerFixture({directNumericHistory:true,directTimeline:true,directSecondZone:true,directMembers:timelineMembers(),
  sensorHistoryReply:timelineReply,...options});
 const {f,watch,run}=x,scope=await finishDirectOwner(run(),watch);assert(scope);
 const s=f.sandbox,doc=f.document,native=s.nativeHost,section=s.E('section'),host=s.E('div');native.append(section);section.append(host);
 s.stockView={route:'native-zones',appDirect:true,anchor,section,zoneTimelineHost:host};s.view='native-zones';s.nativeFacade=scope;
 s.location.hash='#ps-native-zones';s.nativeLocation=()=>({anchor:s.stockView.anchor,room:null});
 const mark=f.events.length;
 const control=scope.mountDirectStockZoneTimeline(Object.freeze({anchor,host}));
 const box=host.children[0],button=box?.children.find(n=>n.tag==='button'),status=box?.children.find(n=>n.attrs.role==='status'),rows=box?.children.find(n=>n.tag==='ol');
 const event=()=>({isTrusted:true,type:'click',currentTarget:button,eventPhase:2,composedPath:()=>[button,box,host,section,native,doc]});
 const click=(e=event())=>button?.onclick?.(e);
 return {f,scope,section,host,control,box,button,status,rows,event,click,mark,events:()=>f.events.slice(mark),
  stop:async()=>{control?.stop();scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}};
}
test('direct selected observed zone timeline one deliberate current two-hour read, exact lights only, no action and current values separate',async()=>{
 const x=await timelineOwnerHarness();try{
  assert(x.control&&x.button&&x.rows&&!x.button.disabled);assert.equal(x.rows.hidden,true);assert.deepEqual(x.events(),[]);
  assert.equal(x.scope.mountDirectStockZoneTimeline(Object.freeze({anchor,host:x.host})),null);
  const wrong=x.event();wrong.isTrusted=false;await x.click(wrong);assert.deepEqual(x.events(),[]);
  const event=x.event();assert.equal(await x.click(event),true);await settle();
  const events=x.events();assert.equal(events.length,3);assert.deepEqual(events.slice(0,2),['attest','auth/current_user']);timelineReply(events[2]);
  assert.equal(x.rows.hidden,false);assert.equal(x.rows.children.length,4);
  const text=x.rows.children.map(n=>n.textContent).join(' ');
  assert.match(text,/Anwesend/);assert.match(text,/light.fixture/);assert.match(text,/· Ein/);assert.match(text,/· Aus/);
  assert.doesNotMatch(text,/fixture_timeline_shared|fixture_timeline_group/);assert.match(x.status.textContent,/2 zugeordnete Lichtentitäten abgefragt; 2 nicht erfasst/);
  assert.match(x.status.textContent,/Lücken/);assert.match(x.status.textContent,/Frühere Gerätezuordnung und durchgängige Abdeckung nicht belegt/);
  const before=x.rows.children.slice();x.f.root.hass.states[entity]={entity_id:entity,state:'off',attributes:{brightness:128}};
  x.f.tick();assert.deepEqual(x.rows.children,before);await x.click(event);assert.equal(x.events().length,3);
  assert.equal(x.f.timers().starts,1);assert.equal(x.f.timers().active,1);
 }finally{await x.stop();}
});
test('direct selected observed zone timeline empty and foreign reply, wrong anchor, incomplete or hidden owner no extra read',async()=>{
 for(const mode of ['empty','foreign']){
  const x=await timelineOwnerHarness({sensorHistoryReply:req=>timelineReply(req,mode)});
  try{assert(x.button&&!x.button.disabled);await x.click();assert.equal(x.events().length,3);assert(x.rows.hidden);assert.equal(x.rows.children.length,0);
   assert.match(x.status.textContent,mode==='empty'?/Keine auswertbaren Zustandswechsel/:/nicht mehr aktuell oder nicht verfügbar/);
  }finally{await x.stop();}
 }
 const partial=await timelineOwnerHarness({directPartial:true});
 try{assert(!partial.control);assert.deepEqual(partial.events(),[]);}finally{await partial.stop();}
 const x=await timelineOwnerHarness();try{
  x.f.sandbox.stockView.anchor='binary_sensor.other';await x.click();assert.deepEqual(x.events(),[]);
 }finally{await x.stop();}
});
test('direct selected observed zone timeline held exact physical read rejects group or route loss and observed button ABA, no stale revival',async t=>{
 for(const loss of ['group','route','physical','admin'])await t.test(loss,async()=>{
  let held=true,entered,release;const waiting=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok);
  const x=await timelineOwnerHarness({sensorHistoryReply:async req=>{const value=timelineReply(req);if(held){entered();await gate;}return value;}});
  try{
   assert(x.button);const event=x.event(),pending=x.click(event);await waiting;
   const state=x.f.root.hass.states[entity],route=x.f.sandbox.stockView,parent=x.button.parent;
   if(loss==='group')state.attributes.group_members=[timelineLamp];
   if(loss==='route')route.anchor='binary_sensor.other';
   if(loss==='physical'){x.button.remove();parent.append(x.button);}
   if(loss==='admin')x.f.root.hass.user.is_admin=false;
   x.f.tick();delete state.attributes.group_members;route.anchor=anchor;x.f.root.hass.user.is_admin=true;
   x.f.tick();await x.click();assert.equal(x.events().length,3,'held physical lane cannot overlap');
   release();await pending;await settle();assert(x.rows.hidden);assert.equal(x.rows.children.length,0);
   assert.equal(x.events().length,3);await x.click(event);assert.equal(x.events().length,3);
   if(loss==='group'){held=false;await x.click();assert.equal(x.events().length,6);assert(!x.rows.hidden);}
   else assert(x.button.disabled);
  }finally{release();await x.stop();}
 });
});
test('direct selected observed zone timeline pure strict history normalizes observed only, no synthetic actions or foreign rows',async()=>{
 const j=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js'),'utf8')).toString('base64'));
 const start=1700000000000,end=start+7200000,scope=Object.freeze({anchor,anchorClass:'occupancy',
  lights:Object.freeze([entity]),names:Object.freeze({[anchor]:'Zone',[entity]:'Licht'})});
 const at=start/1000;const row=(s,o,a={},lc=at+o)=>({s,lu:at+o,lc,a});
 const valid={[anchor]:[row('off',0,{device_class:'occupancy'}),row('on',10,{device_class:'occupancy'})],
  [entity]:[row('off',0),row('on',20),row('on',25,{},at+20),row('off',40,{},at+30),row('off',50),row('on',60)]};
 const out=j.projectSelectedStockZoneTimeline(valid,scope,start,end);
 assert(out&&Object.isFrozen(out)&&out.actions.length===0);assert.equal(out.historicalIdentity,'not-established');assert.equal(out.fullCoverage,false);
 assert.equal(out.timeline.length,3);assert(out.gaps>0);assert(out.timeline.every(row=>row.kind==='Beobachtet'));
 const malformed=[{...valid,'light.foreign':[]},{...valid,[entity]:[{...valid[entity][0],ei:'light.foreign'}]},
  {...valid,[entity]:[...valid[entity]].reverse()},{...valid,[entity]:new Array(1501).fill(valid[entity][0])}];
 malformed.forEach(raw=>assert.equal(j.projectSelectedStockZoneTimeline(raw,scope,start,end),null));
 const gaps=j.projectSelectedStockZoneTimeline({[entity]:[row('off',0),row('on',10,{assumed_state:true}),row('on',20)]},scope,start,end);
 assert(gaps&&gaps.timeline.length===0&&gaps.gaps>0);assert.equal(j.projectSelectedStockZoneTimeline(valid,scope,start,end+1),null);
});

test('direct selected observed zone timeline accepted result moved to foreign physical host is scrubbed, old same-turn button ABA never reopens',async()=>{
 const x=await timelineOwnerHarness();try{
  assert(x.button);await x.click();assert.equal(x.events().length,3);assert.equal(x.rows.children.length,4);
  const old=x.rows.children[0],foreign=x.f.sandbox.E('div');x.section.append(foreign);old.remove();foreign.append(old);
  x.f.tick();assert.equal(old.textContent,'');assert.equal(old.parent,null);assert(x.rows.hidden);assert(x.button.disabled);
  await x.click();assert.equal(x.events().length,3);
 }finally{await x.stop();}
 const y=await timelineOwnerHarness();try{
  const owner=y.button.parent;y.button.remove();owner.append(y.button);
  await y.click();await y.click();assert.deepEqual(y.events(),[]);assert(y.button.disabled);
 }finally{await y.stop();}
});
test('direct selected observed zone timeline caps exact selected light identities at 32 and counts omitted, never opens a generic query',async()=>{
 const members=Array.from({length:34},(_,i)=>({id:'light.timeline_'+String(i).padStart(2,'0'),platform:'fixture',state:'off',attrs:{},registryId:(i+500).toString(16).padStart(32,'0')}));
 const expected=[entity,...members.map(x=>x.id)].sort().slice(0,32);
 const x=await timelineOwnerHarness({directMembers:members,sensorHistoryReply:req=>{
  assert.deepEqual(plain(req.entity_ids),[anchor,...expected]);return {};
 }});
 try{assert(x.button);await x.click();assert.equal(x.events().length,3);assert.match(x.status.textContent,/32 zugeordnete Lichtentitäten abgefragt; 3 nicht erfasst/);}
 finally{await x.stop();}
});
test('direct selected observed zone timeline and selected sensor chart serialize on the same existing Recorder lane',async()=>{
 let began,release;const waiting=new Promise(ok=>began=ok),gate=new Promise(ok=>release=ok);
 const x=await timelineOwnerHarness({directMembers:[...timelineMembers(),selectedNumericSpec()],sensorHistoryReply:async req=>{
  if(req.entity_ids.length===1)return selectedNumericRows(req);const value=timelineReply(req);began();await gate;return value;
 }});
 try{
  const {f,scope,section}=x,s=f.sandbox,member=scope.readDirectStockPublication().zones.find(z=>z.id===anchor).members.find(m=>m.id===selectedNumericId);
  const sensor=scope.mountDirectStockControl({anchor,entity:selectedNumericId,name:member.name,isCurrent:()=>true});assert(sensor);
  const host=s.E('div');section.append(host);host.append(sensor);await settle();
  const button=sensor.children.find(n=>n.tag==='button');assert(button&&!button.disabled);
  const sensorEvent=()=>({isTrusted:true,type:'click',currentTarget:button,eventPhase:2,composedPath:()=>[button,sensor,host,section,s.nativeHost,f.document]});
  const pending=x.click();await waiting;f.tick();assert(button.disabled);
  await button.onclick(sensorEvent());assert.equal(x.events().length,3);
  release();await pending;await settle();f.tick();assert(!button.disabled);
  await button.onclick(sensorEvent());await settle();assert.equal(x.events().length,6);
  assert(!x.rows.hidden);assert.equal(f.timers().starts,1);
 }finally{release();await x.stop();}
});

test('direct selected observed zone timeline exact microseconds preserve distinct stock ordering and end-exclusive boundary, legacy unchanged',async()=>{
 const j=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js'),'utf8')).toString('base64'));
 // Exact independent chronology witness: lexical label order is deliberately reversed.
 const start=1700000000000,end=start+7200000,a='binary_sensor.room',z='light.zone';
 const scope=Object.freeze({anchor:a,anchorClass:'occupancy',lights:Object.freeze([z]),names:Object.freeze({[a]:'A Zone',[z]:'Z Light'})});
 const t=start/1000;const rs=(s,lu,a={})=>({s,lu,a});
 const base={[a]:[rs('off',t,{device_class:'occupancy'})],[z]:[rs('off',t)]};
 const raw={[a]:[...base[a],rs('on',t+1.0001,{device_class:'occupancy'})],[z]:[...base[z],rs('on',t+1.0002)]};
 const out=j.projectSelectedStockZoneTimeline(raw,scope,start,end);
 assert(out&&out.gaps===0);assert.deepEqual(out.timeline.map(row=>[row.label,row.at]),[
  ['Z Light · Ein','2023-11-14T22:13:21.000200Z'],['A Zone · Anwesend','2023-11-14T22:13:21.000100Z']]);
 const edge={...base,[a]:[...base[a],rs('on',end/1000-0.000001,{device_class:'occupancy'})]};
 const boundary=j.projectSelectedStockZoneTimeline(edge,scope,start,end);
 assert.equal(boundary.gaps,0);assert.equal(boundary.timeline.length,1);assert.equal(boundary.timeline[0].at,'2023-11-15T00:13:19.999999Z');
 assert(Date.parse(boundary.timeline[0].at)<end);
 const excluded={...base,[a]:[...base[a],rs('on',end/1000,{device_class:'occupancy'})]};
 assert.deepEqual(j.projectSelectedStockZoneTimeline(excluded,scope,start,end).timeline,[]);
 // Full stock ISO input preserves the same exact six-digit sequence and
 // conflicting truly same-time samples still interrupt continuity.
 const full=(id,state,stamp,attributes={})=>({entity_id:id,state,last_updated:stamp,last_changed:stamp,attributes});
 const zero='2023-11-14T22:13:20.000000Z',s1='2023-11-14T22:13:21.000100Z',s2='2023-11-14T22:13:21.000200Z',s3='2023-11-14T22:13:21.000300Z';
 const rapid={[a]:[full(a,'off',zero,{device_class:'occupancy'})],[z]:[full(z,'off',zero),full(z,'on',s1),full(z,'off',s2),full(z,'on',s3)]};
 const distinct=j.projectSelectedStockZoneTimeline(rapid,scope,start,end);assert.equal(distinct.gaps,0);
 assert.deepEqual(distinct.timeline.map(row=>row.at),[s3,s2,s1]);assert.deepEqual(distinct.timeline.map(row=>row.label),['Z Light · Ein','Z Light · Aus','Z Light · Ein']);
 const conflicting={...rapid,[z]:[full(z,'off',zero),full(z,'on',s1),full(z,'off',s1),full(z,'on',s2),full(z,'off',s3)]};
 const gap=j.projectSelectedStockZoneTimeline(conflicting,scope,start,end);assert.equal(gap.gaps,1);assert.deepEqual(gap.timeline.map(row=>row.at),[s3]);
 assert(gap.actions.length===0&&gap.historicalIdentity==='not-established'&&!gap.fullCoverage);
 const options={anchor:a,lights:[z],names:scope.names,start,end,includeEntity:true};
 const legacy=j.normalizeLegacyZoneHistory(raw,options);
 assert.deepEqual(legacy.timeline.map(row=>[row.label,row.at]),[['A Zone · Anwesend','2023-11-14T22:13:21.000Z'],['Z Light · Ein','2023-11-14T22:13:21.000Z']]);
 assert.equal(j.normalizeLegacyZoneHistory(edge,options).timeline[0].at,'2023-11-15T00:13:20.000Z');
});


// Synthetic stock owner source fixture: no actual HA/provider or browser.
const afterrunHelper='input_number.fixture_afterrun',afterrunTimer='timer.fixture_afterrun',afterrunMotion='binary_sensor.fixture_motion';
const afterrunConfig=()=>({id:metadataKey,alias:'Fixture Nachlauf',mode:'restart',variables:{base:"{{ states('"+afterrunHelper+"') | int }}",seconds:"{{ base * 60 + (30 if is_state('"+afterrunMotion+"', 'on') else 0) }}"},
 triggers:[{trigger:'state',entity_id:anchor,to:'off',id:'away'},{trigger:'state',entity_id:afterrunMotion,to:'on',id:'pulse'},
 {trigger:'event',event_type:'timer.finished',event_data:{entity_id:afterrunTimer},id:'done'}],
 actions:[{choose:[{conditions:[{condition:'trigger',id:'away'}],sequence:[{action:'timer.start',target:{entity_id:afterrunTimer},data:{duration:{seconds:'{{ seconds }}'}}}]},
 {conditions:[{condition:'trigger',id:'done'}],sequence:[{stop:'done'}]}]},
 {if:[{condition:'trigger',id:'pulse'}],then:[{action:'timer.start',target:{entity_id:afterrunTimer},data:{duration:{seconds:'{{ seconds }}'}}}]}]});
const afterrunMembers=()=>[metaRuleSpec(),{id:afterrunHelper,platform:'input_number',state:'10.0',attrs:{min:5,max:30,step:5,unit_of_measurement:'min'}},
 {id:afterrunTimer,platform:'timer',state:'idle',attrs:{}},{id:afterrunMotion,platform:'fixture',state:'off',attrs:{device_class:'motion'}}];
function afterrunReply(req){
 assert.deepEqual(plain(req),{type:'history/history_during_period',entity_ids:[anchor],start_time:req.start_time,end_time:req.end_time,
  include_start_time_state:true,minimal_response:false,no_attributes:false,significant_changes_only:false});
 assert.equal(Date.parse(req.end_time)-Date.parse(req.start_time),7200000);
 const start=Date.parse(req.start_time)/1000,row=(s,offset)=>({s,lu:start+offset,a:{device_class:'occupancy'}});
 return {[anchor]:[row('on',0),row('off',60),row('on',660),row('off',900),row('on',2100)]};
}
async function afterrunOwnerHarness(options={}){
 const x=await directOwnerFixture({directNumericHistory:true,directTimeline:true,directAfterrun:true,directMembers:afterrunMembers(),
  metadataReply:req=>req.type==='automation/config'?{config:afterrunConfig()}:[],sensorHistoryReply:afterrunReply,...options});
 const {f,watch,run}=x;f.root.hass.states[afterrunHelper].last_updated='2026-01-01T10:00:00.000000+00:00';
 f.root.hass.states[metadataRule].last_updated='2026-01-01T10:00:00.000000+00:00';
 const scope=await finishDirectOwner(run(),watch);assert(scope);
 const s=f.sandbox,doc=f.document,native=s.nativeHost,section=s.E('section'),host=s.E('div'),detailOpener=s.E('button','Konfiguration prüfen');
 native.append(section);section.append(host);host.append(detailOpener);
 s.stockView={route:'native-rules',appDirect:true,anchor,section};s.view='native-rules';s.nativeFacade=scope;
 s.location.hash='#ps-native-rules';s.nativeLocation=()=>({anchor:s.stockView.anchor,section:'rules'});
 let selected=true;const scopeNow=()=>selected,detailEvent={type:'click',isTrusted:true,currentTarget:detailOpener,eventPhase:2,composedPath:()=>[detailOpener,host,section,native,doc]};
 const facts=await scope.readDirectStockSelectedFacts(summaryRequest(),Object.freeze({opener:detailOpener,event:detailEvent,isCurrent:scopeNow,receiptCurrent:scopeNow}));
 assert(facts,'exact deliberately accepted rule facts');
 const mark=f.events.length;
 const mount=()=>scope.mountDirectStockAfterrunComparison(Object.freeze({anchor,entity:metadataRule,facts,host,detailOpener,isCurrent:scopeNow}));
 return {f,scope,facts,section,host,detailOpener,mount,mark,events:()=>f.events.slice(mark),setSelected:value=>selected=value,
  async setup(){const control=await mount();if(!control)return {control};const box=control.node,label=box.children.find(n=>n.tag==='label'),select=label.children[0],button=box.children.find(n=>n.tag==='button'),status=box.children.find(n=>n.attrs.role==='status'),result=box.children.find(n=>n.tag==='div');
   const event=()=>({isTrusted:true,type:'click',currentTarget:button,eventPhase:2,composedPath:()=>[button,box,host,section,native,doc]});
   return {control,box,select,button,status,result,event,click:(e=event())=>button.onclick?.(e)};},
  stop:async()=>{scope.retireDirectStock();await finishDirectOff(watch,4);f.assertPassive();}};
}
test('direct selected configured afterrun explicit anchor-only observed comparison, exact grid and no effect, no automatic read',async()=>{
 const x=await afterrunOwnerHarness();try{
  const c=await x.setup();assert(c.control&&c.button&&!c.button.disabled,'owner admits actual closed selected rule');
  assert.deepEqual(c.select.children.map(n=>n.value),['5','10','15','20','25','30']);assert.deepEqual(x.events(),[]);
  assert.equal(await x.mount(),null,'cannot mount duplicate comparison');
  const wrong=c.event();wrong.isTrusted=false;await c.click(wrong);c.select.value='11';await c.click();assert.deepEqual(x.events(),[]);
  c.select.value='15';c.select.onchange();const event=c.event();assert.equal(await c.click(event),true);await settle();
  const events=x.events();assert.equal(events.length,3);assert.deepEqual(events.slice(0,2),['attest','auth/current_user']);afterrunReply(events[2]);
  assert.equal(c.result.children.length,1);const texts=(node)=>node.textContent+' '+node.children.map(texts).join(' ');
  assert.match(texts(c.box),/Geladene Regel, damalige Identität und lückenlose Erfassung nicht bestätigt/);
  assert.match(texts(c.result),/Geschlossene aufgezeichnete Intervalle: 2/);assert.match(texts(c.result),/1 von 2 innerhalb der Schwelle/);assert.match(texts(c.result),/Keine Qualitätsbewertung/);
  assert.match(c.status.textContent,/Kein Nachweis einer geladenen Regel oder Auswirkung/);assert(!c.button.disabled);
  await c.click(event);assert.equal(x.events().length,3,'same trusted event is not a second read');
  c.select.value='25';c.select.onchange();assert.equal(c.result.children.length,0);assert.equal(x.events().length,3,'changing a choice alone is not a read');
 }finally{await x.stop();}
});
test('direct selected configured afterrun denies foreign facts, host and non-closed saved configuration without read',async()=>{
 const x=await afterrunOwnerHarness();try{
  const make=extra=>Object.freeze({anchor,entity:metadataRule,facts:x.facts,host:x.host,detailOpener:x.detailOpener,isCurrent:()=>true,...extra});
  for(const extra of [{entity:'automation.foreign'},{anchor:'binary_sensor.foreign'},{facts:Object.freeze({...x.facts})},{host:x.section},{detailOpener:x.host}])assert.equal(await x.scope.mountDirectStockAfterrunComparison(make(extra)),null);
  assert.deepEqual(x.events(),[]);
 }finally{await x.stop();}
 const unrelated=await afterrunOwnerHarness({metadataReply:req=>req.type==='automation/config'?{config:metaConfig()}:[]});
 try{assert.equal((await unrelated.setup()).control,null);assert.deepEqual(unrelated.events(),[]);}finally{await unrelated.stop();}
});
test('direct selected configured afterrun held response loses grid, selected owner, route, actor or physical custody without stale result',async t=>{
 for(const loss of ['grid','timestamp','rule-revision','selected','route','actor','physical'])await t.test(loss,async()=>{
  let entered,release;const waiting=new Promise(ok=>entered=ok),gate=new Promise(ok=>release=ok);
  const x=await afterrunOwnerHarness({sensorHistoryReply:async req=>{const value=afterrunReply(req);entered();await gate;return value;}});
  try{const c=await x.setup();assert(c.control);const pending=c.click();await waiting;
   if(loss==='grid')x.f.root.hass.states[afterrunHelper].attributes.step=1;
   if(loss==='timestamp')x.f.root.hass.states[afterrunHelper].last_updated='2026-01-01T10:00:01.000000+00:00';
   if(loss==='rule-revision')x.f.root.hass.states[metadataRule].last_updated='2026-01-01T10:00:01.000000+00:00';
   if(loss==='selected')x.setSelected(false);
   if(loss==='route')x.f.sandbox.stockView.anchor='binary_sensor.other';
   if(loss==='actor')x.f.root.hass.user.is_admin=false;
   if(loss==='physical'){c.button.remove();c.box.append(c.button);}
   x.f.tick();release();assert.equal(await pending,null);await settle();assert.equal(c.result.children.length,0);assert(c.button.disabled);assert.equal(x.events().length,3);
  }finally{release();await x.stop();}
 });
});

test('direct selected configured afterrun rejects uncertain basis, observed revocation before Recorder, and foreign response',async t=>{
 for(const loss of ['bad-grid','unit','shared','before-send','foreign'])await t.test(loss,async()=>{
  let x,held=false,release,entered;const gate=new Promise(ok=>release=ok),waiting=new Promise(ok=>entered=ok);
  const options=loss==='shared'?{directSecondZone:true,directMembers:afterrunMembers().map(row=>row.id===afterrunHelper?{...row,labels:['fixture','fixture_b']}:row)}:
   loss==='before-send'?{actorReply:async user=>{if(held){entered();await gate;}return user;}}:
   loss==='foreign'?{sensorHistoryReply:()=>({'binary_sensor.foreign':[]})}:{};
  x=await afterrunOwnerHarness(options);try{
   if(loss==='bad-grid')x.f.root.hass.states[afterrunHelper].attributes.step=0;
   if(loss==='unit')x.f.root.hass.states[afterrunHelper].attributes.unit_of_measurement='s';
   const c=await x.setup();
   if(['bad-grid','unit','shared'].includes(loss)){assert.equal(c.control,null);assert.deepEqual(x.events(),[]);return;}
   assert(c.control);held=true;const pending=c.click();
   if(loss==='before-send'){await waiting;x.setSelected(false);x.f.tick();release();assert.equal(await pending,null);assert.deepEqual(x.events(),['attest','auth/current_user']);}
   else{assert.equal(await pending,null);assert.equal(x.events().length,3);}
   assert.equal(c.result.children.length,0);assert(c.button.disabled);
  }finally{release();await x.stop();}
 });
});

test('direct selected configured afterrun accepted evidence displacement or ABA scrubs exactly owned root and inner result rows, never foreign siblings',async t=>{
 for(const loss of ['report-foreign','report-detached','report-aba','row-foreign','row-detached','row-aba','row-actor'])await t.test(loss,async()=>{
  const x=await afterrunOwnerHarness();try{
   const c=await x.setup();assert(c.control);assert.equal(await c.click(),true);assert.equal(x.events().length,3);
   const report=c.result.children[0],list=report.children.find(n=>n.tag==='ul'),row=list.children.find(n=>n.textContent.includes('Aktueller Basiswert'));
   assert(report&&row);assert.match(row.textContent,/10 Min.*1 von 2 innerhalb der Schwelle/);
   const original=loss.startsWith('report')?report:row,home=original.parentNode;
   const foreign=x.f.sandbox.E('section'),sentinel=x.f.sandbox.E('p','Unrelated foreign content');x.f.sandbox.nativeHost.append(foreign);foreign.append(sentinel);
   const owned=(node)=>[node,...node.children.flatMap(owned)],captured=owned(report);
   original.remove();if(!loss.endsWith('detached'))foreign.append(original);
   if(loss.endsWith('aba')){original.remove();home.append(original);}
   if(loss==='row-actor')x.f.root.hass.user.is_admin=false;
   x.f.tick();await settle();
   assert(c.button.disabled,'lost result custody must retire this comparison');
   assert.equal(c.result.children.length,0);assert(captured.every(node=>!node.isConnected&&node.textContent===''),'all previously owned evidence must be scrubbed and detached even if displaced');
   assert.equal(foreign.children.length,1);assert.equal(foreign.children[0],sentinel);assert(sentinel.isConnected);assert.equal(sentinel.textContent,'Unrelated foreign content');
   await c.click();assert.equal(x.events().length,3,'no stale output, read or command after observed displacement');
  }finally{await x.stop();}
 });
});


test('direct selected configured afterrun exact owned Text displacement/characterData ABA and foreign result child scrub no unrelated evidence',async t=>{
 for(const loss of ['text-move','text-aba','foreign-child'])await t.test(loss,async()=>{
  const x=await afterrunOwnerHarness({afterrunTextNodes:true});try{
   const c=await x.setup();assert(c.control);assert.equal(await c.click(),true);
   const report=c.result.children[0],list=report.children.find(n=>n.tag==='ul'),row=list.children.find(n=>n.textContent.includes('Aktueller Basiswert')),
    leaf=row.childNodes.find(n=>n.nodeType===3),foreign=x.f.sandbox.E('p','Unrelated foreign content');
   assert(leaf);assert.match(leaf.data,/10 Min.*1 von 2 innerhalb der Schwelle/);
   if(loss==='text-move'){x.f.sandbox.nativeHost.append(foreign);leaf.remove();foreign.append(leaf);}
   if(loss==='text-aba'){const prior=leaf.data;leaf.data='adulterated';leaf.data=prior;x.f.sandbox.nativeHost.append(foreign);}
   if(loss==='foreign-child')c.result.append(foreign);
   x.f.tick();await settle();assert(c.button.disabled);assert(!report.isConnected&&!row.isConnected&&!leaf.isConnected);
   assert.equal(leaf.data,'');assert.equal(row.textContent,'');assert.equal(foreign.textContent,'Unrelated foreign content');assert(foreign.isConnected);
   assert.deepEqual(c.result.children,loss==='foreign-child'?[foreign]:[]);assert.equal(foreign.children.length,0);assert.equal(x.events().length,3);
  }finally{await x.stop();}
 });
});

test('direct selected configured afterrun initial private minute note and choice grid retire on observed displacement/ABA before any Recorder read',async t=>{
 for(const loss of ['note-foreign','note-actor','option-foreign','option-aba','option-value'])await t.test(loss,async()=>{
  const x=await afterrunOwnerHarness({afterrunTextNodes:true});try{
   const c=await x.setup();assert(c.control);assert.deepEqual(x.events(),[]);
   const note=c.box.children.find(n=>n.tag==='p'&&n.textContent.includes('gemeldeter Basiswert')),
    option=c.select.children.find(n=>n.value==='10'),original=loss.startsWith('note')?note:option,home=original.parentNode;
   assert(note&&option);assert.match(note.textContent,/10 Min\./);assert.equal(option.textContent,'10');
   const foreign=x.f.sandbox.E('div'),sentinel=x.f.sandbox.E('p','Unrelated foreign content');x.f.sandbox.nativeHost.append(foreign);foreign.append(sentinel);
   if(loss==='option-value')option.value='999';
   else{original.remove();foreign.append(original);if(loss==='option-aba'){original.remove();home.append(original);}}
   if(loss==='note-actor')x.f.root.hass.user.is_admin=false;
   x.f.tick();await settle();assert(c.button.disabled);assert(!note.isConnected&&!option.isConnected);assert.equal(note.textContent,'');assert.equal(option.textContent,'');assert.equal(option.value,'');assert.equal(c.select.value,'');
   assert.equal(foreign.children.length,1);assert.equal(foreign.children[0],sentinel);assert(sentinel.isConnected);assert.equal(sentinel.textContent,'Unrelated foreign content');
   await c.click();assert.deepEqual(x.events(),[]);
  }finally{await x.stop();}
 });
});

test('direct selected scene departure summary distinguishes explicit required, local exemptions, outside targets, unproven and unavailable at read',async()=>{
 const x=await departureFixture(),{j,f,scope}=x;
 try{
  const mark=f.events.length;await x.detail();const box=departureSection(x);assert(box);
  const summary=box.children.find(node=>node.getAttribute('data-ps-stock-departure-summary')==='true');
  const conflict=box.children.find(node=>node.getAttribute('data-ps-stock-departure-conflict')==='true');
  assert(summary&&conflict,'current selected comparison needs a single summary and separate saved-target exception warning');
  assert.match(summary.textContent,/0 Soll aus · 0 bewusst ausgenommen · 4 nicht gewählt/);
  assert.match(summary.textContent,/2 weitere direkt deklarierte, nicht geprüfte Licht- oder Schaltentitäten/);
  assert(conflict.hidden);assert.equal(conflict.textContent,'');
  const start=x.start();assert(start&&!start.disabled);
  const a=departureChoice(x,sceneLeafA,'exempt'),b=departureChoice(x,sceneLeafB,'required'),c=departureChoice(x,departureC,'required');
  const unknown=departureChoice(x,departureD,'required');
  assert.match(summary.textContent,/3 Soll aus · 1 bewusst ausgenommen · 0 nicht gewählt/);
  assert.match(summary.textContent,/Gespeicherte Aus-Ziele: 0 · nicht als Ziel dieser Szene gespeichert: 3/);
  assert.match(summary.textContent,/außerhalb der Szene beim Lesen: 1 Ein · 1 Aus · 1 Unbekannt/);
  assert.match(summary.textContent,/HA meldete für Soll aus beim Lesen: 1 Ein · 1 Aus · 1 Unbekannt/);
  assert(!conflict.hidden);assert.match(conflict.textContent,/1 bewusst ausgenommene Entität ist dennoch als Aus-Ziel gespeichert/);
  assert.match(conflict.textContent,/Diese Auswahl ändert oder blockiert eine Ausführung der vorhandenen Szene nicht/);
  assert.match(conflict.textContent,/Original in Home Assistant/);
  assert.equal(x.start(),start);assert(!start.disabled,'a local comparison is not a changed scene authorization');
  unknown.select.value='exempt';unknown.select.onchange({isTrusted:false,currentTarget:unknown.select});
  assert.equal(unknown.select.value,'required','untrusted DOM change cannot disagree with the actual comparison choice');
  assert.match(summary.textContent,/3 Soll aus · 1 bewusst ausgenommen · 0 nicht gewählt/);
  for(const [row,value] of [[a,'required'],[b,'exempt'],[c,'']]){row.select.value=value;row.select.onchange({isTrusted:true,currentTarget:row.select});}
  assert.match(summary.textContent,/2 Soll aus · 1 bewusst ausgenommen · 1 nicht gewählt/);
  assert.match(summary.textContent,/Gespeicherte Aus-Ziele: 1 · nicht als Ziel dieser Szene gespeichert: 1/);
  assert.match(summary.textContent,/außerhalb der Szene beim Lesen: 0 Ein · 0 Aus · 1 Unbekannt/);
  assert(conflict.hidden);assert.equal(conflict.textContent,'');
  assert(!routeText(box).includes(departureE));assert(!routeText(box).includes('light.foreign'));
  assert.match(routeText(box),/Aktuelle Geräte dieser Zone ansehen/);assert.match(routeText(box),/kein Nachweis der geladenen Werte oder einer Ausführung/);
  assert.deepEqual(plain(f.events.slice(mark)),['attest','auth/current_user',['api','GET','config/scene/config/fixture_scene_id']]);
  // Retire both summary and exception on a genuine observed state change.
  const previous=f.root.hass.states[sceneLeafB];f.root.hass.states[sceneLeafB]={...previous,state:'off'};f.tick();
  assert(!summary.isConnected&&!conflict.isConnected);assert.doesNotMatch(routeText(departureSection(x)),/Soll aus ·|bewusst ausgenommen ·/);
  assert.match(routeText(departureSection(x)),/Abdeckungsprüfung nicht mehr aktuell/);assert.equal(f.events.length,mark+3);
  f.root.hass.states[sceneLeafB]=previous;f.tick();unknown.select.onchange({isTrusted:true,currentTarget:unknown.select});
  assert(!summary.isConnected);assert.equal(f.events.length,mark+3);assert(scope.connection.connected);f.assertPassive();
 }finally{await j.stop(scope);}
});


test('direct selected scene departure summary and saved-target warning clear even after moved physical nodes, never foreign siblings',async t=>{
 for(const field of ['summary','conflict'])await t.test(field,async()=>{
  const x=await departureFixture(),{j,f,scope}=x;try{
   await x.detail();const box=departureSection(x);
   const summary=box.children.find(node=>node.getAttribute('data-ps-stock-departure-summary')==='true'),conflict=box.children.find(node=>node.getAttribute('data-ps-stock-departure-conflict')==='true');
   departureChoice(x,sceneLeafA,'exempt');assert(summary.textContent&&conflict.textContent&&!conflict.hidden);
   const remote=f.document.createElement('div'),sentinel=f.document.createElement('p');sentinel.textContent='Unrelated foreign content';f.document.body.append(remote);remote.append(sentinel,field==='summary'?summary:conflict);
   const mark=f.events.length;f.tick();await turn();assert.equal(summary.textContent,'');assert.equal(conflict.textContent,'');assert(!summary.isConnected&&!conflict.isConnected);
   assert.deepEqual(remote.children,[sentinel]);assert(sentinel.isConnected);assert.equal(sentinel.textContent,'Unrelated foreign content');assert.equal(f.events.length,mark);f.assertPassive();
  }finally{await j.stop(scope);}
 });
});

test('independent selected standard root capture same device other actuator siren should remain ambiguous',async()=>{
 const good=captureZWaveSpec(41,38,'brightness'),hue=captureSpecs()[0];
 const peer={...captureZWaveSpec(81,37,'onoff'),id:'siren.fixture_capture_other_actuator',metadataId:'1234567890.41-121-1-currentValue',deviceId:good.deviceId,labels:['foreign']};
 const x=await localCaptureFixture({directMembers:[hue,good,peer],directDevices:[physicalDevice(hue.deviceId),captureZWaveDevice(good,41)]}),{f,scope,j}=x;
 try{const before=f.events.length;x.open();const m=await x.mounted();const values=Object.keys(capturedValues(m.receipt)).sort();console.log('ZWave other actuator peer',JSON.stringify({values,wireDelta:f.events.length-before}));assert.deepEqual(values,[captureOff]);assert.equal(f.events.length,before);}finally{await j.stop(scope);}
});

// The dedicated peer census includes other genuine stock stateful actuator
// domains, both a distinct endpoint/device on the same Z-Wave node and a
// conflicting other-platform actuator on the exact candidate device. A valid
// unrelated peer must not poison an otherwise individually admitted light.
test('direct selected root capture excludes stateful actuator peers on same node or device without discarding unrelated lights',async()=>{
 const good=captureZWaveSpec(41,38,'brightness'),hue=captureSpecs()[0],nodePeers=[['siren',121],['lock',98],['climate',64],['humidifier',109]],
  devicePeers=['valve','water_heater','vacuum','media_player','alarm_control_panel','lawn_mower','remote'];
 const specs=[hue,good],devices=[physicalDevice(hue.deviceId),captureZWaveDevice(good,41)];
 let node=50;
 for(const [domain,cc] of nodePeers){
  const light=captureZWaveSpec(node,38,'brightness'),peer={...captureZWaveSpec(node+200,37,'onoff'),id:domain+'.fixture_capture_node_peer',
   metadataId:'1234567890.'+node+'-'+cc+'-1-currentValue',labels:['foreign']};
  const unrelated={...captureZWaveSpec(node+400,37,'onoff'),id:domain+'.fixture_capture_unrelated',
   metadataId:'1234567890.'+(node+400)+'-'+cc+'-0-currentValue',labels:['foreign']};
  specs.push(light,peer,unrelated);devices.push(captureZWaveDevice(light,node),captureZWaveDevice(peer,node+200),captureZWaveDevice(unrelated,node+400));node++;
 }
 for(const domain of devicePeers){
  const light=captureZWaveSpec(node,38,'brightness'),peer={...captureZWaveSpec(node+200,37,'onoff'),id:domain+'.fixture_capture_device_peer',
   platform:'fixture',deviceId:light.deviceId,labels:['foreign']};
  specs.push(light,peer);devices.push(captureZWaveDevice(light,node));node++;
 }
 const x=await localCaptureFixture({directMembers:specs,directDevices:devices}),{f,scope,j}=x;
 try{
  const before=f.events.length;x.open();const m=await x.mounted();assert.deepEqual(Object.keys(capturedValues(m.receipt)).sort(),[captureOff,good.id].sort());
  assert(m.receipt.scopeCurrent());assert(!JSON.stringify(scope.readDirectStockPublication()).includes('1234567890.'));assert.equal(f.events.length,before);
  // New foreign same-device declaration need not wait for the full registry
  // event, and removal cannot re-arm this old exact receipt.
  const id='siren.fixture_capture_new_peer';f.root.hass.entities[id]={entity_id:id,platform:'fixture',labels:['foreign'],device_id:good.deviceId};
  f.tick();assert.equal(m.receipt.scopeCurrent(),false);delete f.root.hass.entities[id];f.tick();assert.equal(m.receipt.scopeCurrent(),false);assert.equal(f.events.length,before);
 }finally{await j.stop(scope);}
});

for(const mode of ['restore-before-reply','restore-after-reply','route-replaced','actor-lost'])test('direct selected Brain trace pending lifecycle '+mode+' keeps the exact owner and does not leave a stale pending report',async()=>{
 let release;const gate=new Promise(ok=>release=ok);
 const j=await normalSettingsJourney({...directMetadataFlags,metadataReply:async req=>{if(req.type==='trace/get')await gate;return metadataCall(req);}}),{f,scope}=j;
 try{
  await j.selectZone(anchor);await j.menu('native-brain');await turn();
  const entry=j.brainMounts[0],opener=f.document.createElement('button');opener.dataset.brainKey=metadataRule;entry.view.append(opener);entry.opts.onEntityDetails(metadataRule,opener);
  const graph=routeButton(j.nativeHost,'Konfigurierten Regelpfad öffnen');assert(graph&&!graph.hidden&&!graph.disabled);stockMetadataSubmit(graph);await waitForCount(entry.configured,1);await turn();
  const trace=j.nativeHost.querySelectorAll('button').find(button=>button.textContent.startsWith('Regelspur vom ')),prior=f.events.length;
  assert(trace&&!trace.hidden&&!trace.disabled);stockMetadataSubmit(trace);await waitForCount(f.events,prior+3);await turn();
  assert(trace.disabled);assert.match(routeText(j.nativeHost),/Regelspur wird gelesen/);
  stockMetadataSubmit(trace);await turn();assert.equal(f.events.length,prior+3); // spent/in-flight gesture cannot duplicate
  let actor;
  if(mode==='restore-before-reply'){trace.hidden=true;f.tick();await turn();trace.hidden=false;}
  if(mode==='restore-after-reply')trace.hidden=true;
  if(mode==='route-replaced'){await j.menu('native-zones');await j.menu('native-brain');await turn();assert.notEqual(j.brainMounts.at(-1),entry);}
  if(mode==='actor-lost'){actor=f.root.hass.user;f.root.hass.user={...actor,id:'c'.repeat(32)};f.tick();await turn();assert.equal(scope.connection.connected,false);}
  release();await turn();await settle();
  if(mode==='restore-after-reply'){trace.hidden=false;await turn();}
  if(mode==='actor-lost'){f.root.hass.user=actor;f.tick();await turn();assert.equal(scope.connection.connected,false);}
  assert.equal(entry.runs.length,0);assert.equal(f.events.length,prior+3);assert.doesNotMatch(routeText(j.nativeHost),/Regelspur wird gelesen/);
  if(mode==='route-replaced'||mode==='actor-lost'){
   assert(!trace.isConnected||trace.hidden);
   stockMetadataSubmit(trace);await turn();assert.equal(f.events.length,prior+3);return;
  }
  assert(scope.connection.connected);assert(trace.isConnected&&!trace.hidden&&!trace.disabled);
  assert.match(routeText(j.nativeHost),/Regelspur nicht (?:mehr aktuell|bestätigt)/);
  const before=f.events.length;stockMetadataSubmit(trace,{trusted:false});await turn();assert.equal(f.events.length,before);
  stockMetadataSubmit(trace);await waitForCount(f.events,before+3);await turn();await settle();
  assert.deepEqual(plain(f.events.slice(before)),['attest','auth/current_user',{type:'trace/get',domain:'automation',item_id:metadataKey,run_id:metadataRunId}]);assert.equal(entry.runs.length,0);
 }finally{release();await j.stop(scope);}
});
