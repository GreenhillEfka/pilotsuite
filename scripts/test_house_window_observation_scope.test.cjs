'use strict';
// Exact House source/receipt lifetime and ordinary window/aggregate callbacks.
// Inert DOM only: no HA, browser, registry API or transport is invoked.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'..'),A='binary_sensor.zone_a',B='binary_sensor.zone_b',W='binary_sensor.window_a',L='sensor.zone_lux';
const state=(value='on')=>({entity_id:W,state:value,attributes:{device_class:'window'}});
const lux=(value='42')=>({entity_id:L,state:value,attributes:{device_class:'illuminance',unit_of_measurement:'lx'}});
function node(){
 const n={dataset:{},children:[],attrs:new Map(),hidden:false,textContent:'',style:{},value:'',className:'',parentNode:null,isConnected:true,
  append(...items){for(const item of items)if(item&&typeof item==='object'){if(item.parentNode)item.remove();item.parentNode=this;this.children.push(item);}},
  prepend(item){item.parentNode=this;this.children.unshift(item);},insertBefore(item,before){item.parentNode=this;const pos=this.children.indexOf(before);this.children.splice(pos<0?this.children.length:pos,0,item);},
  remove(){if(this.parentNode){this.parentNode.children=this.parentNode.children.filter(item=>item!==this);this.parentNode=null;}},
  setAttribute(k,v){this.attrs.set(k,v);},removeAttribute(k){this.attrs.delete(k);},getAttribute(k){return this.attrs.get(k)??null;},
  replaceChildren(...items){this.children=[];this.append(...items);},addEventListener(){},focus(){},contains(item){return this===item||this.children.some(child=>child.contains(item));},
  querySelectorAll(sel){const selectors=sel.split(',').map(s=>s.trim());const matches=item=>selectors.some(s=>s.startsWith('.')?item.className.split(' ').includes(s.slice(1)):s.startsWith('[data-')&&s.endsWith(']')?Object.hasOwn(item.dataset,s.slice(6,-1).replace(/-([a-z])/g,(_m,c)=>c.toUpperCase())):false);return this.children.flatMap(child=>[...(matches(child)?[child]:[]),...child.querySelectorAll(sel)]);},
  querySelector(sel){return this.querySelectorAll(sel)[0]??null;},get childElementCount(){return this.children.length;}};
 return n;
}
const signals=props=>Object.assign(new EventTarget(),props);
const readFixture=file=>fs.readFileSync(path.join(repo,file),'utf8');
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/zone.js'],['Owning App','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']]){
 const s=readFixture(file);
 const cut=(a,b,start=0)=>{const x=s.indexOf(a,start),y=s.indexOf(b,x+a.length);assert(x>=start&&y>x,[a,b]);return s.slice(x,y);};
 const source=cut('  workspaceHistoryAuthority(seq){','  brainOriginalAuthority(seq){')+
   cut('  workspaceSensorSample(','  workspaceSearchKey(')+
   cut('  captureAppHousePresence(seq){','  captureAppWorkspaceStateScope(')+
   cut('  syncWorkspacePresence(){','  brainDirectHelperIdentity(')+
   cut('  workspaceZoneCards(','  mountWorkspaceRooms(')+
   cut('  observeWorkspaceRegistryLabels(before,after){','  queueDeviceRefresh(){')+
   cut('  set hass(hass){','  nativeAppearanceScope(){');
 const capture=new Function('seq','anchor',cut('    const houseAuthority=!anchor?','    // The Habitus overview already has',s.indexOf('  async showWorkspace('))+
   '\nreturn {houseRead,appHousePresence,houseLightCurrent,houseLights,houseLightLifecycle,housePending};');
 const commit=new Function('houseRead','data','appHousePresence','houseLightCurrent','houseLights','houseLightLifecycle',
   cut('        const observationsCurrent=houseRead?.()===true;','        focusLocation();',s.indexOf('  async showWorkspace(')));
 function mount({app=false,ready=true,held=null,borrowed=false,beforeCapture=null,metricOnly=false}={}){
  const tree=node(),doc=signals({hidden:false,visibilityState:'visible',defaultView:signals(),createElement:node}),conn=signals({connected:true,...(!app?{socket:{readyState:1}}:{})});
  const oldRegistry={[A]:{labels:['habitus_zone','a']},[B]:{labels:['habitus_zone','b']},[W]:{labels:['a']}};
  const movedRegistry={...oldRegistry,[W]:{labels:['b']}};
  if(metricOnly)oldRegistry[L]={labels:['a']};
  const movedMetricRegistry={...oldRegistry,[L]:{labels:['b']}};
  const rows=[{anchor:A,name:'A',state:'off',windows:metricOnly?[]:[W],...(metricOnly?{light_summary:[{entity:L,kind:'illuminance',unit:'lx',reading_origin:'unique_assigned_light'}]}:{})},{anchor:B,name:'B',state:'off',windows:[]}];
  const states={[A]:{entity_id:A,state:'off',attributes:{}},[B]:{entity_id:B,state:'off',attributes:{}},[W]:state(),...(metricOnly?{[L]:lux()}:{})};
  const events={joins:0,stops:0};let invalidate=null,live=true;
  const ha={user:{id:'fixture',is_admin:app},connection:conn,states,
   ...(app?{}:{entities:oldRegistry,areas:{a:{labels:['a']},b:{labels:['b']}},devices:{}}),
   panelContract:{mode:'native',legacy:false,borrowedOriginalOnly:borrowed},
   ...(app?{watchNativeBrainScope:cb=>{events.joins++;invalidate=cb;return {ready:Promise.resolve(ready),current:()=>live,stop:()=>{events.stops++;live=false;}};}}:{})};
  const Fixture=new Function('document','psZoneGlyph','psSetEntityGlyph','psEntityGlyph','return class Fixture{'+source+'}')(doc,node,()=>{},()=>{});
  const panel=Object.assign(new Fixture(),{ha,workspace:true,seq:7,offline:false,isConnected:true,anchor:null,nativeView:null,room:null,
    dataset:app?{pilotAppShell:'true'}:{},ownerDocument:doc,shadowRoot:tree,historyScopeGeneration:2,nativeZoneMenuRegistry:3,
    workspaceLabelScope:new Set([A,B]),workspaceZoneFilterSession:()=>()=>{},workspaceFavorites:()=>null,
    workspaceZoneMenuName:v=>v,workspaceSearchKey:v=>v.toLowerCase(),mountHouseWeather:()=>false,
    workspaceRetirementObserved:()=>false,nativeRetirementScopeCurrent:()=>true,start(){},syncNativeAppearance(){},syncDeviceTile(){},
    call(){assert.fail('passive cue must not add a query or action');},selectWorkspaceLocation(){assert.fail('passive cue must not navigate');}});
  beforeCapture?.(panel.ha);
  const scope=capture.call(panel,7,null);
  const withdraw=()=>{live=false;invalidate?.();};
  const render=async()=>{
   if(scope.appHousePresence)await scope.appHousePresence.ready;
   held?.(panel,withdraw);
   commit.call(panel,scope.houseRead,{zones:rows},scope.appHousePresence,scope.houseLightCurrent,scope.houseLights,scope.houseLightLifecycle);
   if(scope.houseLightLifecycle&&!scope.houseLightLifecycle.taken())scope.houseLightLifecycle.dispose();
   if(panel.pendingHouseObservation===scope.housePending)panel.pendingHouseObservation=null;
   if(panel.pendingHousePresence===scope.appHousePresence)panel.pendingHousePresence=null;
   if(scope.appHousePresence&&!scope.appHousePresence.taken())scope.appHousePresence.dispose();
   return fixture;
  };
  const button=()=>tree.querySelectorAll('.ps-zone-filter-chips')[0]?.children.find(n=>n.textContent==='Nur offene Fenster');
  const badge=()=>tree.querySelector('.ps-zone-window-status');
  const entries=()=>tree.querySelector('[data-ps-zone-overview]').children;
  const positive=()=>{assert.equal(badge()?.hidden,false);assert.equal(badge().textContent,'Fenster offen');assert.equal(button()?.children[0]?.hidden,false);assert.equal(button().children[0].textContent,'1');assert.equal(button().getAttribute('aria-description'),'1 Zone hat offene Fenster');};
  const neutral=(filtered=true)=>{assert(badge()==null||badge().hidden);assert.equal(badge()?.textContent??'','');if(button()){assert.equal(button().children[0].hidden,true);assert.equal(button().getAttribute('aria-description'),null);}if(filtered){assert.equal(entries()[0].hidden,true);assert.equal(entries()[1].hidden,true);assert.equal(tree.querySelector('.ps-zone-search-status').children[0].textContent,'Keine passende Zone mit offenen Fenstern.');}};
  const update=value=>{const next={...panel.ha.states,[W]:state(value)};if(app){panel.ha.states=next;panel.hass=panel.ha;}else panel.hass={...panel.ha,states:next};};
  const move=()=>{panel.hass={...panel.ha,entities:movedRegistry};};
  const metric=()=>tree.querySelector('[data-ps-sensor-reading]');
  const metricPositive=value=>{const reading=metric();assert(reading&&reading.parentNode&&!reading.parentNode.hidden);assert.equal(reading.textContent,value);};
  const metricNeutral=()=>{const reading=metric();assert(!reading||reading.parentNode?.hidden===true,'old zone must not display reassigned Lux');};
  const updateMetric=value=>{const next={...panel.ha.states,[L]:lux(value)};if(app){panel.ha.states=next;panel.hass=panel.ha;}else panel.hass={...panel.ha,states:next};};
  const moveMetric=()=>{panel.hass={...panel.ha,entities:movedMetricRegistry};};
  const fixture={panel,scope,rows,doc,conn,events,oldRegistry,move,withdraw,update,positive,neutral,filter:()=>button().onclick(),entries,metricPositive,metricNeutral,updateMetric,moveMetric};
  return render();
 }
 test(surface+' window on from actual current roster; absent/off/unknown/unavailable are never reported closed',async()=>{
  for(const app of [false,true]){const f=await mount({app});f.positive();f.filter();assert.equal(f.entries()[0].hidden,false);assert.equal(f.entries()[1].hidden,true);
   for(const value of ['off','unknown','unavailable']){f.update(value);f.neutral();f.update('on');f.positive();assert.equal(f.entries()[0].hidden,false);}
   assert.deepEqual(f.events,{joins:app?1:0,stops:0});}
 });
 test(surface+' observed native entity label A→B while state remains on withdraws old badge/count/filter, not revived by old map',async()=>{
  const f=await mount();f.positive();f.filter();f.move();assert.equal(f.panel.ha.states[W].state,'on');f.neutral();
  f.panel.hass={...f.panel.ha,entities:f.oldRegistry};f.neutral();f.update('on');f.neutral();
 });
 test(surface+' native existing owner/socket/visibility/area/device/row loss neutralizes and cannot revive old cue',async()=>{
  const changes=[
   f=>{f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));f.doc.hidden=false;},
   f=>f.doc.defaultView.dispatchEvent(new Event('pagehide')),
   f=>f.conn.dispatchEvent(new Event('disconnected')),
   f=>{f.panel.hass={...f.panel.ha,user:{...f.panel.ha.user,is_admin:true}};},
   f=>{f.panel.hass={...f.panel.ha,connection:{connected:true,socket:{readyState:1}}};},
   f=>{f.panel.hass={...f.panel.ha,areas:{}};},
   f=>{f.panel.hass={...f.panel.ha,devices:{}};},
   f=>{f.rows[0].windows[0]='binary_sensor.other_window';f.update('on');}];
  for(const change of changes){const f=await mount();f.positive();f.filter();change(f);f.neutral();f.update('on');f.neutral();}
 });
 test(surface+' owning App exact existing confirmed watch retained for window-only overview and withdrawal is sticky',async()=>{
  const f=await mount({app:true});f.positive();f.filter();assert.equal(f.scope.appHousePresence.taken(),true);assert.deepEqual(f.events,{joins:1,stops:0});
  f.withdraw();f.neutral();f.update('on');f.neutral();assert.deepEqual(f.events,{joins:1,stops:1});
  const hidden=await mount({app:true});hidden.positive();hidden.filter();hidden.doc.hidden=true;hidden.doc.dispatchEvent(new Event('visibilitychange'));hidden.doc.hidden=false;hidden.neutral();hidden.update('on');hidden.neutral();
 });
 test(surface+' Native window scope requires every pre-read own plain registry map, not absent/inherited/accessor identities',async()=>{
  for(const keys of [['areas'],['devices'],['areas','devices'],['entities']]){
   const f=await mount({beforeCapture:ha=>{for(const key of keys)delete ha[key];}});f.neutral(false);
  }
  for(const key of ['entities','areas','devices']){
   for(const kind of ['inherited','accessor','array','nonplain']){
    const f=await mount({beforeCapture:ha=>{
      const value=ha[key];if(kind==='inherited'){delete ha[key];Object.setPrototypeOf(ha,{[key]:value});}
      else if(kind==='accessor')Object.defineProperty(ha,key,{configurable:true,get:()=>value});
      else ha[key]=kind==='array'?[]:Object.create({invalid:true});
    }});f.neutral(false);
   }
   const retained=await mount();retained.positive();retained.filter();
   const ha=retained.panel.ha,value=ha[key];delete ha[key];Object.setPrototypeOf(ha,{[key]:value});retained.panel.hass=ha;retained.neutral();
   Object.defineProperty(ha,key,{value,configurable:true,enumerable:true});retained.panel.hass=ha;retained.neutral();
  }
  const exact=await mount({beforeCapture:ha=>{for(const key of ['entities','areas','devices'])ha[key]=Object.assign(Object.create(null),ha[key]);}});exact.positive();
  const app=await mount({app:true});app.positive();assert.deepEqual(app.events,{joins:1,stops:0});
 });
 test(surface+' stale held read, denied App witness and unsupported borrowed window scope cannot produce positive',async()=>{
  const held=await mount({held:p=>{p.hass={...p.ha,entities:{}};}});held.neutral(false);
  const aba=await mount({held:p=>{const old=p.ha.entities;p.hass={...p.ha,entities:{}};p.hass={...p.ha,entities:old};}});aba.neutral(false);
  const area=await mount({held:p=>{const old=p.ha.areas;p.hass={...p.ha,areas:{}};p.hass={...p.ha,areas:old};}});area.neutral(false);
  const denied=await mount({app:true,ready:false});denied.neutral(false);assert.deepEqual(denied.events,{joins:1,stops:1});
  const withdrawn=await mount({app:true,held:(_p,revoke)=>revoke()});withdrawn.neutral(false);
  const borrowed=await mount({app:true,borrowed:true});borrowed.neutral(false);
 });

 test(surface+' metric-only House exact Native assignment stays current, relabel/area loss retires old Lux and fresh read alone recovers',async()=>{
  const f=await mount({metricOnly:true});f.metricPositive('42 lx');
  f.updateMetric('0');f.metricPositive('0 lx');
  f.updateMetric('42');f.metricPositive('42 lx');f.moveMetric();
  f.metricNeutral();f.updateMetric('77');f.metricNeutral();
  f.panel.hass={...f.panel.ha,entities:f.oldRegistry};f.metricNeutral();f.updateMetric('77');f.metricNeutral();
  const fresh=await mount({metricOnly:true});fresh.metricPositive('42 lx');fresh.updateMetric('77');fresh.metricPositive('77 lx');
  const area=await mount({metricOnly:true});area.metricPositive('42 lx');
  const old=area.panel.ha.areas;area.panel.hass={...area.panel.ha,areas:{}};area.metricNeutral();
  area.panel.hass={...area.panel.ha,areas:old};area.updateMetric('77');area.metricNeutral();
  for(const kind of ['visibilitychange','pagehide','disconnected']){
   const g=await mount({metricOnly:true});g.metricPositive('42 lx');
   if(kind==='visibilitychange'){g.doc.hidden=true;g.doc.dispatchEvent(new Event(kind));g.doc.hidden=false;}
   else (kind==='pagehide'?g.doc.defaultView:g.conn).dispatchEvent(new Event(kind));
   g.metricNeutral();g.updateMetric('77');g.metricNeutral();
  }
 });
 test(surface+' metric-only held stale reply and Native own entity/area map require fresh observation, not unrelated devices',async()=>{
  for(const key of ['entities','areas']){
   const held=await mount({metricOnly:true,held:p=>{const old=p.ha[key];p.hass={...p.ha,[key]:{}};p.hass={...p.ha,[key]:old};}});
   held.metricNeutral();held.updateMetric('77');held.metricNeutral();
   for(const kind of ['missing','inherited','accessor','array','nonplain']){
    const g=await mount({metricOnly:true,beforeCapture:ha=>{
      const value=ha[key];if(kind==='missing')delete ha[key];
      else if(kind==='inherited'){delete ha[key];Object.setPrototypeOf(ha,{[key]:value});}
      else if(kind==='accessor')Object.defineProperty(ha,key,{configurable:true,get:()=>value});
      else ha[key]=kind==='array'?[]:Object.create({invalid:true});
    }});g.metricNeutral();g.updateMetric('77');g.metricNeutral();
   }
  }
  const exact=await mount({metricOnly:true,beforeCapture:ha=>{delete ha.devices;for(const key of ['entities','areas'])ha[key]=Object.assign(Object.create(null),ha[key]);}});
  exact.metricPositive('42 lx');
 });
 test(surface+' metric-only owning App uses the existing confirmed House watch and sticky withdrawal',async()=>{
  const f=await mount({metricOnly:true,app:true});f.metricPositive('42 lx');assert.deepEqual(f.events,{joins:1,stops:0});
  assert.equal(f.scope.appHousePresence.taken(),true);f.updateMetric('77');f.metricPositive('77 lx');
  f.withdraw();f.metricNeutral();f.updateMetric('42');f.metricNeutral();assert.deepEqual(f.events,{joins:1,stops:1});
  const no=await mount({metricOnly:true,app:true,ready:false});no.metricNeutral();assert.deepEqual(no.events,{joins:1,stops:1});
  const held=await mount({metricOnly:true,app:true,held:(_p,revoke)=>revoke()});held.metricNeutral();
  const fresh=await mount({metricOnly:true,app:true});fresh.metricPositive('42 lx');assert.deepEqual(fresh.events,{joins:1,stops:0});
 });
}
