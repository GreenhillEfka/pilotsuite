'use strict';
// Exact House weather receipt lifetime only. No HA, browser or transport.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'..'),entity='weather.fixture',stamp='2026-12-23T12:34:56.123456Z';
const basis='explicit_native_house_weather_reference',observation={basis,status:'observed',entity,condition:'sunny'};
const sample=state=>({entity_id:entity,state,attributes:{},last_updated:stamp});
function node(){
 const attrs=new Map(),n={dataset:{},children:[],textContent:'',hidden:false,isConnected:true,className:'',parentNode:null,style:{},
  append(...items){for(const x of items)if(x&&typeof x==='object'){x.parentNode=this;this.children.push(x);}},
  setAttribute(k,v){attrs.set(k,v);},removeAttribute(k){attrs.delete(k);},hasAttribute(k){return attrs.has(k);},getAttribute(k){return attrs.get(k)??null;},
  querySelectorAll(sel){const selectors=sel.split(',').map(s=>s.trim());const match=e=>selectors.some(s=>s.startsWith('.')?e.className.split(' ').includes(s.slice(1)):s.startsWith('[data-')&&s.endsWith(']')?Object.hasOwn(e.dataset,s.slice(6,-1).replace(/-([a-z])/g,(_m,c)=>c.toUpperCase())):false);return this.children.flatMap(e=>[...(match(e)?[e]:[]),...e.querySelectorAll(sel)]);},
  querySelector(sel){return this.querySelectorAll(sel)[0]??null;}};
 Object.defineProperty(n,'dateTime',{get(){return attrs.get('datetime')??'';},set(v){attrs.set('datetime',v);}});return n;
}
const signals=props=>Object.assign(new EventTarget(),props);
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const code=fs.readFileSync(path.join(repo,file),'utf8');
 const cut=(a,b,start=0)=>{const x=code.indexOf(a,start),y=code.indexOf(b,x+a.length);assert(x>=start&&y>x,[a,b]);return code.slice(x,y);};
 const source=cut('  workspaceHistoryAuthority(seq){','  brainOriginalAuthority(seq){')+
  cut('  workspaceSensorSample(states,entity){','  mountWorkspaceReading(')+
  cut('  mountHouseWeather(','  workspaceZoneCards(')+
  cut('  captureAppHousePresence(seq){','  captureAppWorkspaceStateScope(')+
  cut('  syncWorkspacePresence(){','  brainDirectHelperIdentity(')+
  cut('  observeWorkspaceRegistryLabels(before,after){','  queueDeviceRefresh(){')+
  cut('  set hass(hass){','  nativeAppearanceScope(){');
 const capture=new Function('seq','anchor',cut('    const houseAuthority=!anchor?','    // The Habitus overview already has',code.indexOf('  async showWorkspace('))+
  '\nreturn {houseRead,appHousePresence,houseLightCurrent,houseLights,houseLightLifecycle,housePending};');
 const commit=new Function('houseRead','data','appHousePresence','houseLightCurrent','houseLights','houseLightLifecycle',
  cut('        const observationsCurrent=houseRead?.()===true;','        focusLocation();',code.indexOf('  async showWorkspace(')));
 async function mount({app=false,ready=true,configure=null,held=null}={}){
  const tree=node(),doc=signals({hidden:false,visibilityState:'visible',defaultView:signals(),createElement:node}),conn=signals({connected:true,...(!app?{socket:{readyState:1}}:{})});
  const oldRegistry={[entity]:{entity_id:entity,labels:['pilotsuite_wetterreferenz']}},states={[entity]:sample('sunny')};
  let invalidate=null,live=true,seenPresence=null;const events={joins:0,stops:0};
  const ha={user:{id:'fixture',is_admin:app},connection:conn,states,config:{time_zone:'UTC'},
   ...(app?{}:{entities:oldRegistry,areas:{},devices:{}}),
   ...(app?{panelContract:{mode:'native',legacy:false},watchNativeBrainScope:cb=>{events.joins++;invalidate=cb;return {ready:Promise.resolve(ready),current:()=>live,stop:()=>{events.stops++;live=false;}};}}:{})};
  configure?.(ha);
  const Fixture=new Function('document','return class Fixture{'+source+'}')(doc);
  const panel=Object.assign(new Fixture(),{ha,workspace:true,seq:7,offline:false,isConnected:true,anchor:null,nativeView:null,room:null,
   dataset:app?{pilotAppShell:'true'}:{},ownerDocument:doc,shadowRoot:tree,historyScopeGeneration:2,nativeZoneMenuRegistry:3,
   workspaceLabelScope:null,workspaceZoneCards(_rows,opts){seenPresence=opts.presenceObservation;return false;},
   workspaceRetirementObserved:()=>false,nativeRetirementScopeCurrent:()=>true,start(){},syncNativeAppearance(){},syncDeviceTile(){},
   call(){assert.fail('weather cue must not add a query or action');}});
  const scope=capture.call(panel,7,null);
  if(scope.appHousePresence)await scope.appHousePresence.ready;
  held?.(panel,oldRegistry);
  const presence={fixture:'ordinary House scope unchanged'};
  commit.call(panel,scope.houseRead,{zones:[],weather_observation:observation,presence_observation:presence},scope.appHousePresence,scope.houseLightCurrent,scope.houseLights,scope.houseLightLifecycle);
  if(scope.houseLightLifecycle&&!scope.houseLightLifecycle.taken())scope.houseLightLifecycle.dispose();
  if(panel.pendingHouseObservation===scope.housePending)panel.pendingHouseObservation=null;
  if(panel.pendingHousePresence===scope.appHousePresence)panel.pendingHousePresence=null;
  if(scope.appHousePresence&&!scope.appHousePresence.taken())scope.appHousePresence.dispose();
  const row=tree.querySelector('[data-ps-house-weather]');assert(row);
  const [condition,timeArea]=row.children,time=timeArea.children[0],value=condition.children[2];
  const positive=(text='Sonnig')=>{assert.equal(value.textContent,text);assert.equal(timeArea.hidden,false);assert.equal(time.dateTime,stamp);};
  const neutral=()=>{assert.equal(value.textContent,'Nicht verfügbar');assert.equal(timeArea.hidden,true);assert.equal(time.dateTime,'');assert.equal(time.textContent,'');};
  const update=state=>{const next={[entity]:sample(state)};if(app){panel.ha.states=next;panel.hass=panel.ha;}else panel.hass={...panel.ha,states:next};};
  const replaceMap=map=>{const next={...panel.ha};if(map===null)delete next.entities;else next.entities=map;panel.hass=next;};
  return {panel,scope,events,oldRegistry,states,positive,neutral,update,replaceMap,presence,seenPresence,withdraw:()=>{live=false;invalidate?.();}};
 }
 test(file+' exact native weather needs own plain pre-read map, not absent/inherited/accessor/array/nonplain',async()=>{
  for(const kind of ['absent','inherited','accessor','array','nonplain']){
   const f=await mount({configure:ha=>{const map=ha.entities;
    if(kind==='absent')delete ha.entities;else if(kind==='inherited'){delete ha.entities;Object.setPrototypeOf(ha,{entities:map});}
    else if(kind==='accessor')Object.defineProperty(ha,'entities',{configurable:true,get:()=>map});
    else ha.entities=kind==='array'?[]:Object.create({invalid:true});}});
   assert.equal(f.seenPresence,f.presence);f.neutral();f.update('rainy');f.neutral();
  }
  const exact=await mount({configure:ha=>{ha.entities=Object.assign(Object.create(null),ha.entities);}});exact.positive();exact.update('rainy');exact.positive('Regen');
 });
 test(file+' native weather held ownership loss/absence/ABA cannot adopt the returned old reference',async()=>{
  for(const kind of ['replacement','absent','aba','absent-aba']){
   const f=await mount({held:(panel,old)=>{const next={...panel.ha};if(kind.includes('absent'))delete next.entities;else next.entities={};panel.hass=next;
    if(kind.endsWith('aba'))panel.hass={...panel.ha,entities:old};}});
   f.neutral();f.update('rainy');f.neutral();
  }
  const retained=await mount({held:panel=>{const ha=panel.ha,map=ha.entities;delete ha.entities;Object.setPrototypeOf(ha,{entities:map});panel.hass=ha;Object.defineProperty(ha,'entities',{value:map,configurable:true,enumerable:true});panel.hass=ha;}});retained.neutral();
 });
 test(file+' native weather-only current survives unrelated light disposal, then same-State marker withdrawal never revives',async()=>{
  const f=await mount();f.positive();assert.equal(f.scope.houseLightLifecycle.taken(),false);
  f.update('rainy');f.positive('Regen');const same=f.panel.ha.states;
  f.replaceMap({[entity]:{entity_id:entity,labels:[]}});assert.equal(f.panel.ha.states,same);f.neutral();
  f.replaceMap(f.oldRegistry);f.neutral();f.update('sunny');f.neutral();
  const lost=await mount(),ha=lost.panel.ha,map=ha.entities;lost.positive();delete ha.entities;Object.setPrototypeOf(ha,{entities:map});lost.panel.hass=ha;lost.neutral();
  Object.defineProperty(ha,'entities',{value:map,configurable:true,enumerable:true});lost.panel.hass=ha;lost.neutral();
 });
 test(file+' owning App absent display map uses same already-confirmed watch, denied/withdrawn never revive',async()=>{
  const f=await mount({app:true});f.positive();f.update('rainy');f.positive('Regen');assert.deepEqual(f.events,{joins:1,stops:0});
  f.withdraw();f.neutral();f.update('sunny');f.neutral();assert.deepEqual(f.events,{joins:1,stops:1});
  const denied=await mount({app:true,ready:false});denied.neutral();assert.deepEqual(denied.events,{joins:1,stops:1});
 });
}
