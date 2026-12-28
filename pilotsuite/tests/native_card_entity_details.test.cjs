'use strict';
// Actual card helper, inert button and two recording dialog adapters. No HA or browser.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const anchor='binary_sensor.zone',states={climate:'heat',vacuum:'docked',media_player:'playing'};
const text={native:'Details in Home Assistant',app:'Details in PilotSuite',unverified:'Originaldialog im App-Zugang nicht verfügbar'};
const document={createElement:tag=>({
 tag,isConnected:true,disabled:false,attrs:new Map(),setAttribute(k,v){this.attrs.set(k,v);},getAttribute(k){return this.attrs.get(k)??null;},
 click(){if(!this.disabled)this.onclick();},after(node){assert.equal(node.getAttribute('role'),'status');}
})};
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const src=fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
 const start=src.indexOf('  nativeCardEntityDetails('),end=src.indexOf('  workspaceSensorSample(',start);
 assert(start>=0&&end>start);
 const create=new Function('document','return ({'+src.slice(start,end)+'}).nativeCardEntityDetails;')(document);
 for(const [mode,action] of Object.entries(text))for(const [domain,state] of Object.entries(states)){
  const entity=domain+'.fixture';
  function fixture(){
   const opened=[],ha={user:{id:'actor'},connection:{connected:true},states:{[entity]:{entity_id:entity,state,attributes:{}}},callWS:assert.fail,callService:assert.fail};
   if(mode==='app')ha.verifyZoneDetails=assert.fail;
   const host={anchor,ha,dataset:{pilotAppShell:String(mode!=='native')},
    openNativeEntity(id,origin){opened.push(['native',id,origin]);},
    openAppEntityDetails(req){assert.equal(req.anchor,anchor);assert(req.current());assert.equal(typeof req.verify,'function');opened.push(['app',req.entity,req.origin]);}
   };
   const button=create.call(host,entity,'Fixture',()=>true);
   assert.equal(button.tag,'button');assert.equal(button.type,'button');assert.equal(button.hidden,true);
   return {button,ha,opened};
  }
  test(file+' '+mode+' '+domain+' visible action starts the accessible name before and after rename',()=>{
   const {button,ha,opened}=fixture();
   const label=name=>{assert.equal(button.textContent,action);assert.equal(button.getAttribute('aria-label'),action+': '+name);};
   label('Fixture');
   assert.equal(button.getAttribute('aria-description'),mode==='app'?'Integrierte PilotSuite-Details ohne neuen Tab':null);
   button.syncDetail(ha.states);label('Fixture');
   button.syncDetail(ha.states,'Raum 2');label('Raum 2');
   assert.equal(button.hidden,false);assert.equal(button.disabled,mode==='unverified');assert.equal(opened.length,0);
  });
  test(file+' '+mode+' '+domain+' rename retains exact target and existing denial',()=>{
   const {button,ha,opened}=fixture();
   button.syncDetail(ha.states,'Raum 2');button.click();
   const expected=mode==='unverified'?0:1;
   assert.equal(opened.length,expected);
   if(expected){assert.equal(opened[0][0],mode);assert.equal(opened[0][1],entity);assert.equal(opened[0][2],button);}
   ha.states[entity].state='unavailable';button.click();button.syncDetail(ha.states);assert(button.hidden);
   ha.states[entity].state=state;button.syncDetail(ha.states);assert(!button.hidden);
   ha.user.id='other';button.click();button.syncDetail(ha.states);assert(button.hidden);assert.equal(opened.length,expected);
  });
 }
}

for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const src=fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
 const start=src.indexOf('  nativeCardEntityDetails('),end=src.indexOf('  workspaceSensorSample(',start);
 const original=src.indexOf('  openNativeEntity(entity,origin=this,'),originalEnd=src.indexOf('  observeNativeOriginalPresentation(',original);
 assert(start>=0&&end>start&&original>=0&&originalEnd>original);
 const create=new Function('document','return ({'+src.slice(start,end)+'}).nativeCardEntityDetails;')(document);
 const nativeOpen=new Function('CustomEvent','return ({'+src.slice(original,originalEnd)+'}).openNativeEntity;')(
  class {constructor(type,options){this.type=type;Object.assign(this,options);}});
 for(const app of [false,true])test(file+' '+(app?'App':'Native')+' exact current State identity required for visible card Original and retained click',()=>{
  const results=[];
  for(const [domain,value] of Object.entries(states)){
   const entity=domain+'.fixture',good={entity_id:entity,state:value,attributes:{}};
   const malformed=[
    ['missingId',{state:value,attributes:{}}],
    ['otherId',{...good,entity_id:domain+'.foreign'}],
    ['inheritedId',Object.assign(Object.create({entity_id:entity}),{state:value,attributes:{}})],
    ['blankState',{...good,state:'  '}],
    ['arrayRow',Object.assign([],{...good})],
    ['missingAttributes',{entity_id:entity,state:value}],
    ['arrayAttributes',{...good,attributes:[]}],
    ['nullAttributes',{...good,attributes:null}],
    ['restoredFlag',{...good,attributes:{restored:0}}],
    ['assumedFlag',{...good,attributes:{assumed_state:null}}],
    ['restored',{...good,attributes:{restored:true}}],
    ['assumed',{...good,attributes:{assumed_state:true}}],
    ['unavailable',{...good,state:'unavailable'}],
    ['unknown',{...good,state:'unknown'}],
    ['absent',undefined]
   ];
   const opened=[],ha={user:{id:'actor'},connection:{connected:true},states:{[entity]:good},verifyZoneDetails:assert.fail,callWS:assert.fail,callService:assert.fail};
   const host={anchor,ha,dataset:{pilotAppShell:String(app)},offline:false,
    workspaceRetirementObserved:()=>false,nativeRetirementScopeCurrent:()=>true,
    openNativeEntity:nativeOpen,
    openAppEntityDetails(req){assert(req.current());assert.equal(req.entity,entity);opened.push(req.entity);}
   };
   const button=create.call(host,entity,'Fixture',()=>true);
   button.dispatchEvent=event=>{assert.equal(event.type,'hass-more-info');assert.equal(event.detail.entityId,entity);opened.push(event.detail.entityId);};
   for(const [label,sample] of malformed){
    // Establish a real valid prior button, then replace only HA State before
    // either a retained stale click or the next normal card state refresh.
    ha.states[entity]=good;button.syncDetail(ha.states);assert.equal(button.hidden,false);
    const before=opened.length;
    ha.states[entity]=sample;button.click();
    button.syncDetail(ha.states);const visible=!button.hidden;button.click();
    if(visible||opened.length!==before)results.push([domain,label,visible,opened.length-before]);
   }
   ha.states[entity]={...good,attributes:{restored:false,assumed_state:false}};
   button.syncDetail(ha.states);assert.equal(button.hidden,false);const before=opened.length;button.click();assert.equal(opened.length,before+1);
  }
  assert.deepEqual(results,[],'unreliable or wrong-identity sample cannot show or open Original');
 });
}

// A current, already-admitted Native configuration target is independent
// of live activity. This is not a new passive inventory, read or command.
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const src=fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
 const cut=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+1);assert(i>=0&&j>i);return src.slice(i,j);};
 const witness=new Function(cut('function psDepartureRegistryRow(','function psDeparturePool(')+'return psMountedNativeOriginalConfig;')();
 const ancestry=new Function(cut('function psMiniAtlasAncestry(','// Pin the actual full workspace read')+'return psMiniAtlasAncestry;')();
 const create=new Function('document','psMiniAtlasAncestry','return ({'+cut('  nativeCardEntityDetails(','  workspaceSensorSample(')+'}).nativeCardEntityDetails;')(document,ancestry);
 const nativeOpen=new Function('CustomEvent','return ({'+cut('  openNativeEntity(entity,origin=this,','  observeNativeOriginalPresentation(')+'}).openNativeEntity;')(
  class {constructor(type,options){this.type=type;Object.assign(this,options);}});
 function fixture(domain){
  const entity=domain+'.fixture',value=states[domain],tag='room_label',ownerId='a'.repeat(32),memberId='b'.repeat(32);
  const row={entity,name:'Fixture',...(domain==='media_player'?{}:{revision:'c'.repeat(64)})},member={entity,label_ids:[tag],relation:domain==='climate'?'assignment':'service_zone'};
  const data={visual_id:'registry:'+ownerId,label_membership:{truncated:false,items:[member]},
   original_inventory:{schema:'pilotsuite/workspace-originals/1',anchor,truncated:false,items:domain==='climate'?[]:[{entity,registry_id:memberId,name:'Fixture',relation:'service_zone'}]},
   thermostats:domain==='climate'?[row]:[],vacuums:domain==='vacuum'?[row]:[],members:domain==='media_player'?[row]:[]};
  const registry={[anchor]:{entity_id:anchor,id:ownerId,labels:['habitus_zone',tag],device_id:'owner-device',area_id:null},
   [entity]:{entity_id:entity,id:memberId,labels:[tag],device_id:'target-device',area_id:null}};
  const areas={area:{area_id:'area',labels:[tag]}},devices={
   'owner-device':{id:'owner-device',area_id:'area',disabled_by:null,labels:[]},
   'target-device':{id:'target-device',area_id:'area',disabled_by:null,labels:[]}};
  const context={live:true},opens=[],ha={user:{id:'actor'},connection:{connected:true},states:{},callWS:assert.fail,callService:assert.fail,verifyZoneDetails:assert.fail};
  const sample=(state=value,attributes={})=>({entity_id:entity,state,attributes});
  ha.states[entity]=sample();
  const win={getComputedStyle:node=>node.css??{display:'block',visibility:'visible',opacity:'1'}};win.parent=win;
  const ownerDocument={defaultView:win,hidden:false,visibilityState:'visible'};
  const host={anchor,ha,dataset:{pilotAppShell:'false'},offline:false,workspaceRetirementObserved:()=>false,nativeRetirementScopeCurrent:()=>true,
   isConnected:true,ownerDocument,getAttribute:()=>null,getRootNode:()=>({host:null}),
   openNativeEntity:nativeOpen,openAppEntityDetails:assert.fail};
  const mint=()=>witness(data,anchor,row,registry,areas,devices,()=>context.live);
  const mount=(proof=mint())=>{
   const button=create.call(host,entity,'Fixture',()=>true,proof);
   button.ownerDocument=ownerDocument;button.getRootNode=()=>({host});button.getClientRects=()=>[{}];
   button.dispatchEvent=event=>{assert.equal(event.type,'hass-more-info');assert.equal(event.detail.entityId,entity);opens.push(entity);};
   return button;
  };
  return {entity,value,tag,row,member,data,registry,areas,devices,context,opens,ha,host,sample,mint,mount};
 }
 for(const domain of Object.keys(states)){
  test(file+' '+domain+' exact already admitted Native config on unavailable/unknown; one existing Original event',()=>{
   const f=fixture(domain),proof=f.mint();assert.equal(proof?.(),true);const button=f.mount(proof);
   button.syncDetail(f.ha.states);assert.equal(button.hidden,false);
   for(const [state,attrs] of [['unknown',{}],['unavailable',{}],['unavailable',{restored:true}],
    ['unknown',{assumed_state:true}],['unavailable',{restored:true,assumed_state:true}]]){
    const before=f.opens.length;f.ha.states[f.entity]=f.sample(state,attrs);button.syncDetail(f.ha.states);
    assert.equal(button.hidden,false);assert.equal(button.textContent,'Details in Home Assistant');assert.equal(f.opens.length,before);
    button.click();assert.equal(f.opens.length,before+1);
   }
   for(const [state,attrs] of [[f.value,{restored:true}],[f.value,{assumed_state:true}],['unknown',{restored:true}],['unavailable',{restored:0}],['unavailable',{assumed_state:null}]]){
    const before=f.opens.length;f.ha.states[f.entity]=f.sample(state,attrs);button.click();button.syncDetail(f.ha.states);assert(button.hidden);assert.equal(f.opens.length,before);
   }
   f.ha.states[f.entity]=f.sample();button.syncDetail(f.ha.states);assert(!button.hidden);
  });
  test(file+' '+domain+' no proof, no App or retained mismatched State exception',()=>{
   const f=fixture(domain),b=f.mount(null),proof=f.mint(),valid=f.mount(proof);
   f.ha.states[f.entity]=f.sample('unavailable');b.syncDetail(f.ha.states);assert(b.hidden);
   valid.syncDetail(f.ha.states);assert(!valid.hidden);
   f.ha.states[f.entity]={...f.sample('unavailable'),entity_id:domain+'.foreign'};
   valid.click();valid.syncDetail(f.ha.states);assert(valid.hidden);assert.deepEqual(f.opens,[]);
   f.ha.states[f.entity]=f.sample('unavailable');f.host.dataset.pilotAppShell='true';const app=f.mount(proof);
   app.syncDetail(f.ha.states);assert(app.hidden);app.click();assert.deepEqual(f.opens,[]);
  });
  test(file+' '+domain+' new unavailable click refuses hidden or wrong composed owner, existing ordinary path unchanged',()=>{
   const f=fixture(domain),button=f.mount();f.ha.states[f.entity]=f.sample('unavailable');button.syncDetail(f.ha.states);
   assert(!button.hidden);
   f.host.css={display:'none',visibility:'visible',opacity:'1'};button.click();assert.deepEqual(f.opens,[]);
   f.host.css=undefined;button.getRootNode=()=>({host:null});button.click();assert.deepEqual(f.opens,[]);
   button.getRootNode=()=>({host:f.host});button.getClientRects=()=>[];button.click();assert.deepEqual(f.opens,[]);
   button.getClientRects=()=>[{}];button.click();assert.deepEqual(f.opens,[f.entity]);
   f.ha.states[f.entity]=f.sample();button.syncDetail(f.ha.states);
   f.host.css={display:'none',visibility:'visible',opacity:'1'};button.click();assert.deepEqual(f.opens,[f.entity,f.entity]);
  });
  test(file+' '+domain+' exact proof retirement is sticky even while live; no new query/dispatch',()=>{
   const losses=[
    f=>{f.context.live=false;return ()=>f.context.live=true;},
    f=>{const r=f.registry[f.entity];r.labels=['foreign'];return ()=>r.labels=[f.tag];},
    f=>{const r=f.registry[f.entity];r.hidden_by='user';return ()=>delete r.hidden_by;},
    f=>{const r=f.registry[f.entity];r.disabled_by='user';return ()=>delete r.disabled_by;},
    f=>{const r=f.registry[f.entity];r.id='c'.repeat(32);return ()=>r.id='b'.repeat(32);},
    f=>{const r=f.registry[f.entity];f.registry[f.entity]={...r};return ()=>f.registry[f.entity]=r;},
    f=>{const r=f.registry[anchor];r.labels=[f.tag];return ()=>r.labels=['habitus_zone',f.tag];},
    f=>{const r=f.areas.area;r.labels=['foreign'];return ()=>r.labels=[f.tag];},
    f=>{const r=f.devices['target-device'];r.disabled_by='user';return ()=>r.disabled_by=null;},
    f=>{const r=f.devices['owner-device'];r.area_id='other';return ()=>r.area_id='area';}
   ];
   for(const lose of losses){
    const f=fixture(domain),proof=f.mint(),button=f.mount(proof);assert(proof());button.syncDetail(f.ha.states);
    const restore=lose(f);button.syncDetail(f.ha.states);assert(!proof());restore();assert(!proof());
    f.ha.states[f.entity]=f.sample('unavailable');button.click();button.syncDetail(f.ha.states);assert(button.hidden);assert.deepEqual(f.opens,[]);
   }
  });
  test(file+' '+domain+' invalid initial selected membership never mints configuration proof',()=>{
   const wrong=[
    f=>f.data.label_membership.truncated=true,f=>f.data.label_membership.items.push({...f.member}),
    f=>f.member.relation='shared_service',f=>f.member.label_ids=['other'],f=>f.registry[f.entity].labels=['other'],
    f=>delete f.registry[f.entity],f=>f.registry[f.entity].hidden_by='user',f=>f.registry[f.entity].disabled_by='user',
    f=>f.registry[anchor].id='d'.repeat(32),f=>f.devices['target-device'].disabled_by='user',
    f=>delete f.areas.area,f=>f.areas.area.labels=['other'],f=>f.context.live=false,
    f=>{const rows=domain==='climate'?f.data.thermostats:domain==='vacuum'?f.data.vacuums:f.data.members;rows.splice(0,rows.length);},
    f=>{const rows=domain==='climate'?f.data.thermostats:domain==='vacuum'?f.data.vacuums:f.data.members;rows.push({...f.row});}
   ];
   if(domain!=='climate')wrong.push(f=>f.data.original_inventory.truncated=true,f=>f.data.original_inventory.items[0].registry_id='f'.repeat(32),
    f=>f.data.original_inventory.items.push({...f.data.original_inventory.items[0]}));
   if(domain!=='media_player')wrong.push(f=>f.row.revision='bad');
   for(const mutate of wrong){const f=fixture(domain);mutate(f);assert.equal(f.mint(),null);}
  });
 }
 // Current config-only Original must retain the own Native registry map
 // admitted before the ordinary workspace read; ordinary reports and
 // healthy Original access keep their existing looser independent path.
 const registryAuthority=new Function('return ({'+cut('  workspaceHistoryAuthority(seq){','  prepareBrainPassiveMediaOriginal(').replace(/}\n  brainOriginalAuthority/g,'},\n  brainOriginalAuthority')+'})')();
 const registryCapture=src.includes('    const mountedOriginalRegistryCurrent=')?
   cut('    const mountedOriginalRegistryCurrent=','    const habitusPreviewScope='):'';
 const captureRegistry=new Function('anchor','seq','doc','miniReadAuthority','psMountedNativeOriginalConfig',
  'let miniReadHidden=false;'+registryCapture+cut('    const reportAuthority=this.workspaceHistoryAuthority(seq),reportEntities=','    if(anchor){this.pendingSensorReportTimes=reportCurrent;')+
  cut('    const miniOriginalAuthority=()=>','    let shortcutReceipt=')+'return {reportEntities,reportCurrent,reportScope,reportTimesScope,miniOriginalAuthority,config:typeof mountedOriginalRegistryCurrent==="undefined"?null:mountedOriginalRegistryCurrent};');
 const mountRegistryProof=new Function('room','data','anchor','doc','reportEntities','reportTimesScope','reportScope','miniOriginalAuthority','psMountedNativeOriginalConfig','mountedOriginalRegistryCurrent',
  cut('      const unavailableOriginal=row=>{','      const thermostats=')+'return unavailableOriginal;');
 const observeGatewayEpoch=new Function('hass',cut('    // A native registry may disappear and return before an outstanding read.','    if(this.nativeUtility&&'));
 function pinRegistry(f){
  Object.assign(f.host,registryAuthority,{seq:7,workspace:true,embedded:false,nativeView:null,room:null,historyScopeGeneration:2,nativeZoneMenuRegistry:3});
  Object.assign(f.ha.user,{is_admin:true});Object.assign(f.ha,{areas:f.areas,devices:f.devices});
  observeGatewayEpoch.call(f.host,f.ha);
  const doc=f.host.ownerDocument;doc.defaultView.location={pathname:'/pilotsuite-zone'};
  const scope=captureRegistry.call(f.host,anchor,7,doc,f.host.brainOriginalAuthority(7),witness);
  return {scope,mint:()=>mountRegistryProof.call(f.host,null,f.data,anchor,doc,scope.reportEntities,scope.reportTimesScope,scope.reportScope,scope.miniOriginalAuthority,witness,scope.config)(f.row)};
 }
 const ownRegistry=(f,map=f.registry)=>Object.defineProperty(f.ha,'entities',{configurable:true,enumerable:true,writable:true,value:map});
 const loseRegistry=(f,kind)=>{
  if(kind==='inherited'){delete f.ha.entities;Object.setPrototypeOf(f.ha,{entities:f.registry});}
  else Object.defineProperty(f.ha,'entities',{configurable:true,enumerable:true,get:()=>{if(kind==='restoring-accessor')ownRegistry(f);return f.registry;}});
 };
 test(file+' config-only requires own plain pre-read entity map without changing ordinary report or healthy route',()=>{
  const results=[];
  for(const kind of ['inherited','accessor','nonplain']){
   const f=fixture('climate');
   if(kind==='nonplain')ownRegistry(f,Object.assign(Object.create({foreign:true}),f.registry));else loseRegistry(f,kind);
   const p=pinRegistry(f),proof=p.mint();assert(p.scope.reportCurrent(),'ordinary same-ref report remains independent');
   const button=f.mount(proof);f.ha.states[f.entity]=f.sample('unavailable');button.syncDetail(f.ha.states);button.click();
   results.push([kind,proof?.()===true,!button.hidden,f.opens.length]);
   f.ha.states[f.entity]=f.sample('heat');button.syncDetail(f.ha.states);assert(!button.hidden,'healthy Original remains available');button.click();
   assert.equal(f.opens.at(-1),f.entity);
  }
  assert.deepEqual(results,[['inherited',false,false,0],['accessor',false,false,0],['nonplain',false,false,0]]);
 });
 test(file+' observed same-reference local registry loss before read or while mounted cannot revive offline configuration',()=>{
  const results=[];
  for(const kind of ['inherited','accessor','restoring-accessor'])for(const phase of ['pending','mounted-report','mounted-sync']){
   const f=fixture('climate');ownRegistry(f);const p=pinRegistry(f);
   if(phase==='pending'){
    loseRegistry(f,kind);assert(p.scope.reportCurrent(),'no ordinary report withdrawal');
    ownRegistry(f);assert(p.scope.reportCurrent());const proof=p.mint();
    results.push([kind,phase,proof?.()===true,false,0]);
   }else{
    const proof=p.mint();assert(proof?.());const button=f.mount(proof);f.ha.states[f.entity]=f.sample('unavailable');button.syncDetail(f.ha.states);assert(!button.hidden);
    loseRegistry(f,kind);if(phase==='mounted-report')assert(p.scope.reportCurrent());
    button.syncDetail(f.ha.states);button.click();
    ownRegistry(f);assert(p.scope.reportCurrent());button.syncDetail(f.ha.states);button.click();
    results.push([kind,phase,proof(),!button.hidden,f.opens.length]);
    f.ha.states[f.entity]=f.sample('heat');button.syncDetail(f.ha.states);assert(!button.hidden);const count=f.opens.length;button.click();assert.equal(f.opens.length,count+1);
   }
  }
  assert.deepEqual(results,['inherited','accessor','restoring-accessor'].flatMap(kind=>['pending','mounted-report','mounted-sync'].map(phase=>[kind,phase,false,false,0])));
 });
 test(file+' exact own plain or null-prototype registry preserves existing valid offline Original',()=>{
  for(const mapKind of ['plain','null']){
   const f=fixture('climate');ownRegistry(f,mapKind==='plain'?f.registry:Object.assign(Object.create(null),f.registry));
   const p=pinRegistry(f);assert(p.scope.reportCurrent());const proof=p.mint();assert(proof?.());
   const button=f.mount(proof);f.ha.states[f.entity]=f.sample('unavailable');button.syncDetail(f.ha.states);assert(!button.hidden);button.click();
   assert.deepEqual(f.opens,[f.entity]);
  }
 });

 test(file+' actual Native hass setter observed map loss before legacy getter restores it retires only offline config',()=>{
  const f=fixture('climate');ownRegistry(f);const p=pinRegistry(f),proof=p.mint();assert(proof?.());
  const button=f.mount(proof);f.ha.states[f.entity]=f.sample('unavailable');button.syncDetail(f.ha.states);assert(!button.hidden);
  const setter=Object.getOwnPropertyDescriptor(new Function('return ({'+cut('  set hass(hass){','  nativeAppearanceScope(){')+'});')(),'hass').set;
  // Preserve the actual own-map observer, generic old-map getter and
  // mounted State delivery. Only unrelated presentation callbacks are inert.
  Object.assign(f.host,{start(){},syncNativeAppearance(){},observeWorkspaceRegistryLabels(){},syncDeviceTile(){},syncWorkspacePresence(){},
    shadowRoot:{querySelectorAll(sel){return sel==='[data-ps-climate-card]'?[{syncState:states=>button.syncDetail(states)}]:[];}}});
  const admitted=f.host.gatewayEpoch;assert(admitted?.entities.has(f.registry));setter.call(f.host,f.ha);
  assert.equal(f.host.gatewayEpoch,admitted);assert(proof());
  assert.equal(f.host.pendingSensorReportTimes,undefined,'ordinary pending read is finished');
  let getterCalls=0;Object.defineProperty(f.ha,'entities',{configurable:true,enumerable:true,get(){getterCalls++;ownRegistry(f);return f.registry;}});
  setter.call(f.host,f.ha);
  assert.equal(f.host.gatewayEpoch,null,'the real stock own-map observer saw loss');
  assert.equal(getterCalls,1);assert.equal(Object.getOwnPropertyDescriptor(f.ha,'entities').value,f.registry);
  const still=proof();button.click();assert.equal(still,false);assert(button.hidden);assert.deepEqual(f.opens,[]);
  setter.call(f.host,f.ha);assert(f.host.gatewayEpoch?.entities.has(f.registry));assert.notEqual(f.host.gatewayEpoch,admitted);
  assert.equal(proof(),false);assert(button.hidden);button.click();assert.deepEqual(f.opens,[]);
  f.ha.states[f.entity]=f.sample('heat');setter.call(f.host,f.ha);assert(!button.hidden);button.click();assert.deepEqual(f.opens,[f.entity]);
 });

}
