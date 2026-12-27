'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..');
const workspace=fs.readFileSync(path.join(repo,'pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const fa=workspace.indexOf('   facade={connection:conn,user,config,states:Object.fromEntries(items.map(row=>[row.entity_id,row])),callWS,panelContract,'),fb=workspace.indexOf('\n    readScopedCameraSnapshot,',fa);
assert(fa>=0&&fb>fa,'actual owning facade prefix');
const makeFacade=new Function('conn','user','config','items','callWS','panelContract','return '+workspace.slice(fa,fb).trim().replace('facade=','').replace(/,$/,'}')+';');

const A='binary_sensor.fixture_zone',L='light.fixture_lamp',B='light.other_zone',O='switch.fixture_outlet';
function node(){
 const x={dataset:{},children:[],isConnected:true,hidden:false,textContent:'',attrs:{},parentNode:null,
  append(...nodes){for(const v of nodes){v.parentNode=this;this.children.push(v);}},
  prepend(v){v.parentNode=this;this.children.unshift(v)},setAttribute(k,v){this.attrs[k]=v},focus(opts){this.focused=opts},
  contains(){return false},querySelector(c){return this.children.find(n=>'.'+n.className===c)??null}};
 return x;
}
const sample=(entity=L,state='on',attrs={})=>({entity_id:entity,state,attributes:attrs});
const outlet=(entity=O,state='on',attrs={})=>sample(entity,state,{device_class:'outlet',...attrs});
const cueClass=kind=>kind==='outlet'?'.ps-zone-outlet-status':'.ps-zone-light-status';
const cueNodes=(card,sel)=>{assert(['.ps-zone-light-status','.ps-zone-light-status,.ps-zone-outlet-status'].includes(sel));return card.children.filter(n=>sel.split(',').includes('.'+n.className));};
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/zone.js'],['App mirror','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']]){
 const s=fs.readFileSync(path.join(repo,file),'utf8');
 const cut=(a,b,start=0)=>{const x=s.indexOf(a,start),y=s.indexOf(b,x+a.length);assert.ok(x>=start&&y>x,[a,b]);return s.slice(x,y)};
 const buildAt=s.indexOf('  workspaceZoneCards(');
 // Actual pre-read source witness + authority method, not a local reimplementation.
 const auth=new Function('return ({'+cut('  workspaceHistoryAuthority(seq){','  brainOriginalAuthority(seq){')+'})')();
 const capture=new Function('seq','anchor',cut('    const houseAuthority=!anchor?', '    // The Habitus overview already has',s.indexOf('  async showWorkspace('))+'\nreturn {current:typeof houseLightCurrent==="function"?houseLightCurrent:null,scope:typeof houseLights==="object"?houseLights:null,lifecycle:typeof houseLightLifecycle==="object"?houseLightLifecycle:null,appHousePresence};');
 const render=new Function('row','overview','scopeSearchCurrent','borrowedOptical','overviewOptical','opticalItems','document','entry','card','list','devices','lightSourceCurrent','windowObservation',
    cut('      if(overview&&scopeSearchCurrent())for(','      if(overview&&Array.isArray(row.search_rooms)',buildAt));
 function mount({kind='light',borrowed=false,overview=true,items=[{entity:L,name:'Fixture Lamp'}],partial=false,states={[L]:sample()},mutate=null,scopeAllowed=true,exposeSocket=true,beforeCapture=null}={}){
  const conn=signalTarget({connected:true,...(exposeSocket?{socket:{readyState:1}}:{})}),owner=ownerSignals();
  const panel={...auth,...nativeScope,isConnected:true,ownerDocument:owner,seq:7,offline:false,anchor:null,nativeView:null,
   historyScopeGeneration:2,nativeZoneMenuRegistry:3,ha:{user:{id:'fixture-actor',is_admin:false},connection:conn,states,entities:{[kind==='outlet'?O:L]:{}},areas:{fixture:{labels:['fixture']}},devices:{fixture:{labels:['fixture']}},panelContract:{legacy:false,mode:'native',borrowedOriginalOnly:borrowed}},
   workspaceSearchKey(v){return v.toLowerCase();},call(){assert.fail('passive cue must not query or act');},selectWorkspaceLocation(){assert.fail('passive cue must not navigate');}};
  beforeCapture?.(panel);
  const {current,scope,lifecycle}=capture.call(panel,panel.seq,null);
  mutate?.(panel); // simulate loss while the existing workspace response is held
  const row={anchor:A,name:'Fixture',state:'off',[kind==='outlet'?'search_outlets':'search_lights']:items,search_cards_partial:partial},entry=node(),card=node(),list=node(),devices=[];
  entry.append(card);list.append(entry);
  panel.shadowRoot={querySelectorAll(sel){return cueNodes(card,sel);}};
  panel.mountHouseWeather=()=>false;
  panel.workspaceZoneCards=(rows,opts)=>{assert.deepEqual(rows,[row]);render.call(panel,row,overview,()=>scopeAllowed,borrowed,{current:()=>scopeAllowed,canSearch:()=>scopeAllowed},new Set(),{createElement:node},entry,card,list,devices,opts.lightSourceCurrent,opts.windowObservation);panel.syncWorkspacePresence();return false;};
  panel.syncWorkspacePresence=()=>{for(const n of card.children)n.syncState?.(panel.ha.states);};
  commit.call(panel,()=>true,{zones:[row],presence_observation:null},null,current,scope,lifecycle);
  finalize(lifecycle);
  const indicator=card.querySelector(cueClass(kind));
  const update=next=>{panel.ha.states=next;indicator?.syncState(panel.ha.states);return indicator?.hidden===false?indicator.textContent:'';};
  return {panel,row,indicator,update,devices,entry,card,list,owner,conn,scope,lifecycle};
 }
 test(surface+' live admitted light reports independently of absence, positive-only even with partial roster',()=>{
  const f=mount({partial:true});
  assert.equal(f.row.state,'off');assert.equal(f.update({[L]:sample()}),'Licht an gemeldet');
  assert.equal(f.update({[L]:sample(L,'off'),[B]:sample(B)}),'');
  assert.equal(f.update({[L]:sample(L,'unknown')}),'');assert.equal(f.update({[L]:sample(L,'unavailable')}),'');
  assert.equal(f.update({}),'');assert.equal(f.update({[L]:sample()}),'Licht an gemeldet');
  assert.ok(f.indicator?.syncState);
  const noSocket=mount({exposeSocket:false});assert.equal(noSocket.update({[L]:sample()}),'Licht an gemeldet');
  assert.match(s,/['"]\.ps-zone-media-status,\.ps-zone-window-status,\.ps-zone-light-status(?:,\.ps-zone-outlet-status)?['"]/);
  assert.match(s,/\.ps-zone-open :is\(\.ps-zone-media-status,\.ps-zone-light-status(?:,\.ps-zone-outlet-status)?\)\[hidden\]\{display:none!important\}/);
 });
 test(surface+' only direct admitted unique lightweight row; no borrowed/foreign/malformed state claim',()=>{
  for(const opts of [{borrowed:true},{overview:false},{scopeAllowed:false},{items:[]},{items:[{entity:B,name:'Other'}]},{items:[{entity:L,name:'Fixture'},{entity:L,name:'Duplicate'}]},{items:[{entity:'switch.foreign',name:'Wrong kind'}]}])
   assert.equal(mount(opts).update({[L]:sample()}),'',JSON.stringify(opts));
  const f=mount();
  for(const states of [Object.create({[L]:sample()}),{[L]:sample(B)},{[L]:sample(L,'on',{restored:true})},{[L]:sample(L,'on',{assumed_state:0})},{[L]:sample(L,'on',Object.create({restored:false}))},{[L]:{entity_id:L,state:'on'}},{[L]:sample(L,'on',[])},null])
   assert.equal(f.update(states),'');
  assert.equal(f.update({[L]:sample(L,'on',{restored:false,assumed_state:false})}),'Licht an gemeldet');
 });
 const changes=[
  ['actor',p=>p.ha.user={...p.ha.user,id:'different'}],['role',p=>p.ha.user={...p.ha.user,is_admin:true}],
  ['connection',p=>p.ha.connection={connected:true}],['disconnect',p=>p.ha.connection.connected=false],
  ['socket',p=>p.ha.connection.socket={readyState:1}],['socket closing',p=>p.ha.connection.socket.readyState=2],
  ['ownerDocument',p=>p.ownerDocument={hidden:false,visibilityState:'visible'}],
  ['hidden',p=>p.ownerDocument.hidden=true],['visibility',p=>p.ownerDocument.visibilityState='hidden'],
  ['generation',p=>p.historyScopeGeneration++],['registry',p=>p.nativeZoneMenuRegistry++],
  ['entities',p=>p.ha.entities={}],['legacy',p=>p.ha.panelContract.legacy=true],
  ['borrowed',p=>p.ha.panelContract.borrowedOriginalOnly=true],['route',p=>p.anchor=A],
  ['sequence',p=>p.seq++],['offline',p=>p.offline=true],['detached',p=>p.isConnected=false]];
 test(surface+' held read uses existing pre-read source, stale role/registry/socket/visibility never re-admit',()=>{
  for(const [name,mutate] of changes){const f=mount({mutate});assert.equal(f.update({[L]:sample()}),'',name);}
  const f=mount({exposeSocket:false,mutate:p=>p.ha.connection.socket={readyState:1}});assert.equal(f.update({[L]:sample()}),'');
  const old=mount({mutate:p=>{p.ha.user.is_admin=true;p.pendingHouseObservation?.();p.ha.user.is_admin=false;}});
  assert.equal(old.update({[L]:sample()}),'');
 });
 test(surface+' mounted cue retires on loss, never resumes from stale attached row',()=>{
  for(const [name,mutate] of changes){
   const f=mount();assert.equal(f.update({[L]:sample()}),'Licht an gemeldet',name);mutate(f.panel);
   assert.equal(f.update({[L]:sample()}),'',name);
  }
  for(const mutate of [f=>f.indicator.parentNode=node(),f=>f.entry.parentNode=node(),f=>f.row.search_lights=[...f.row.search_lights],f=>f.row.anchor='binary_sensor.other',f=>f.row.search_lights[0]={entity:L,name:'Replacement'}]){
   const f=mount();assert.equal(f.update({[L]:sample()}),'Licht an gemeldet');mutate(f);assert.equal(f.update({[L]:sample()}),'');
  }
  const f=mount();assert.equal(f.update({[L]:sample()}),'Licht an gemeldet');f.panel.offline=true;assert.equal(f.update({[L]:sample()}),'');f.panel.offline=false;assert.equal(f.update({[L]:sample()}),'');
 });
 const nativeLifecycleName=s.includes('  captureHouseLightStatus(scope){')?'captureHouseLightStatus':'mountHouseLightStatus';
 const appScopeSource=cut('  captureAppHousePresence(seq){','  '+(s.includes('  '+nativeLifecycleName+'(')?nativeLifecycleName:'withdrawHousePresence')+'(');
 const appScope=new Function('return ({'+appScopeSource+'})')();
 const nativeScope=s.includes('  '+nativeLifecycleName+'(')?new Function('return ({'+cut('  '+nativeLifecycleName+'(','  withdrawHousePresence(){')+'})')():{};
 const commit=new Function('houseRead','data','appHousePresence','houseLightCurrent','houseLights','houseLightLifecycle',
   cut('        const observationsCurrent=houseRead?.()===true;','        focusLocation();',s.indexOf('  async showWorkspace(')));
 const finalize=s.includes('      if(houseLightLifecycle&&!houseLightLifecycle.taken())')?
   new Function('houseLightLifecycle',cut('      if(houseLightLifecycle&&!houseLightLifecycle.taken())','      if(this.pendingHouseObservation===housePending)')):()=>{};
 function signalTarget(props={}){const target=Object.assign(new EventTarget(),props),added=target.addEventListener.bind(target),removed=target.removeEventListener.bind(target);target.added=[];target.removed=[];target.addEventListener=(name,fn,opts)=>{target.added.push([name,fn]);return added(name,fn,opts)};target.removeEventListener=(name,fn,opts)=>{target.removed.push([name,fn]);return removed(name,fn,opts)};return target;}
 function ownerSignals(){return signalTarget({hidden:false,visibilityState:'visible',defaultView:signalTarget()});}
 async function actualApp({kind='light',otherItems=[],ready=true,initial=[sample()],items=[{entity:L,name:'Fixture Lamp'}],mutate=null}={}){
  const events={watch:0,stop:0},doc=ownerSignals(),conn=Object.assign(new EventTarget(),{connected:true});
  // This is the actual owning facade expression, intentionally NO entities map
  // or exposed underlying socket. Only the existing already-authorized feed.
  const ha=makeFacade(conn,{id:'fixture-actor',is_admin:true},{},initial,()=>assert.fail('no new HA read or command'),{mode:'native',legacy:false,borrowedOriginalOnly:false});
  assert.equal(Object.hasOwn(ha,'entities'),false);assert.equal('socket' in conn,false);
  let live=true,invalidate=null;ha.watchNativeBrainScope=cb=>{events.watch++;invalidate=cb;return {ready:Promise.resolve(ready),current:()=>live,stop:()=>{events.stop++;live=false;}};};
  const list=node(),entry=node(),card=node(),row={anchor:A,state:'off',name:'Fixture',[kind==='outlet'?'search_outlets':'search_lights']:items,[kind==='outlet'?'search_lights':'search_outlets']:otherItems},devices=[];
  list.append(entry);entry.append(card);
  const panel={...auth,...appScope,...nativeScope,dataset:{pilotAppShell:'true'},isConnected:true,offline:false,seq:7,anchor:null,nativeView:null,
   ownerDocument:doc,historyScopeGeneration:2,nativeZoneMenuRegistry:3,ha,
   shadowRoot:{querySelectorAll(sel){return cueNodes(card,sel);}},
   workspaceSearchKey(v){return v.toLowerCase();},call(){assert.fail('no new business read');},selectWorkspaceLocation(){assert.fail('no navigation');},
   mountHouseWeather(){return false;},workspaceZoneCards(rows,opts){
    assert.deepEqual(rows,[row]);assert.equal(opts.presenceObservation,null);
    render.call(panel,row,true,()=>true,false,null,new Set(),{createElement:node},entry,card,list,devices,opts.lightSourceCurrent,opts.windowObservation);
    panel.syncWorkspacePresence();return false;
   },
   syncWorkspacePresence(){for(const n of card.children)n.syncState?.(panel.ha.states);}
  };
  const captured=capture.call(panel,panel.seq,null),{appHousePresence,current,scope}=captured;
  assert(appHousePresence);await appHousePresence.ready;mutate?.(panel,()=>{live=false;invalidate?.();});
  commit.call(panel,()=>true,{zones:[row],presence_observation:null},appHousePresence,current,scope,captured.lifecycle);
  // Same real existing finally: unclaimed readiness is disposed, never a second watch.
  if(!appHousePresence.taken())appHousePresence.dispose();
  const indicator=card.querySelector(cueClass(kind));
  const read=()=>indicator?.hidden===false?indicator.textContent:'';
  return {panel,events,scope,appHousePresence,indicator,read,doc,conn,card,withdraw:()=>{live=false;invalidate?.();},
   update(next){panel.ha.states=next;panel.syncWorkspacePresence();return read();}};
 }
 test(surface+' genuine owning facade absent entity registry, one already authorized House watch retained for light-only view',async()=>{
  const f=await actualApp();
  assert.equal(f.read(),'Licht an gemeldet');assert.equal(f.appHousePresence.taken(),true);assert.equal(f.events.watch,1);assert.equal(f.events.stop,0);
  assert.equal(f.update({[L]:sample(L,'off')}),'');assert.equal(f.update({[L]:sample()}),'Licht an gemeldet');
  f.withdraw();assert.equal(f.read(),'');assert.equal(f.events.stop,1);assert.equal(f.update({[L]:sample()}),'');
  const off=await actualApp({initial:[sample(L,'off')]});assert.equal(off.read(),'');assert.equal(off.appHousePresence.taken(),true);
  assert.equal(off.update({[L]:sample()}),'Licht an gemeldet');off.appHousePresence.dispose();
  for(const opts of [{ready:false},{initial:[sample(B)]},{initial:[]},{initial:[sample(B)],items:[{entity:L,name:'Fixture Lamp'}]},
     {mutate:(panel,withdraw)=>withdraw()},{mutate:p=>p.ha={...p.ha}},{mutate:p=>p.ownerDocument=ownerSignals()}]){
   const g=await actualApp(opts);assert.equal(g.read(),'');assert.equal(g.appHousePresence.taken(),false);assert.equal(g.events.watch,1);assert.equal(g.events.stop,1);
   assert.equal(g.update({[L]:sample()}),'');
  }
  for(const action of [f=>{f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));f.doc.hidden=false;f.doc.dispatchEvent(new Event('visibilitychange'));},f=>f.conn.dispatchEvent(new Event('disconnected')),f=>f.doc.defaultView.dispatchEvent(new Event('pagehide'))]){
   const g=await actualApp();assert.equal(g.read(),'Licht an gemeldet');action(g);assert.equal(g.read(),'');assert.equal(g.events.stop,1);assert.equal(g.update({[L]:sample()}),'');
  }
 });

 test(surface+' outlet-only existing House cue, exact live class, positive-only and no stale or foreign claim',()=>{
  const roster=[{entity:O,name:'Fixture Outlet'}],opts={kind:'outlet',items:roster,partial:true,states:{[O]:outlet()}};
  const f=mount(opts);assert.equal(f.row.state,'off');assert.equal(f.update({[O]:outlet()}),'Steckdose an gemeldet');
  assert.equal(f.lifecycle.taken(),true);assert.equal(f.panel.mountedHouseLight,f.lifecycle);
  for(const states of [{[O]:outlet(O,'off')},{[O]:outlet(O,'unknown')},{[O]:outlet(O,'unavailable')},{},
   {[O]:outlet('switch.foreign')},{[O]:sample(O,'on',{device_class:'switch'})},{[O]:sample(O,'on',{})},
   {[O]:sample(O,'on',Object.create({device_class:'outlet'}))},{[O]:outlet(O,'on',{restored:true})},{[O]:outlet(O,'on',{assumed_state:0})},
   Object.create({[O]:outlet()}),{[O]:{entity_id:O,state:'on'}},{[O]:sample(O,'on',[])}])
    assert.equal(f.update(states),'');
  assert.equal(f.update({[O]:outlet()}),'Steckdose an gemeldet');
  for(const options of [{borrowed:true},{overview:false},{scopeAllowed:false},{items:[]},
    {items:[{entity:O,name:'Fixture'},{entity:O,name:'Duplicate'}]},{items:[{entity:'switch.foreign',name:'Other'}]}])
   assert.equal(mount({...opts,...options}).update({[O]:outlet()}),'');
  for(const [name,mutate] of changes){const g=mount({...opts,mutate});assert.equal(g.update({[O]:outlet()}),'',name);}
  const stale=mount(opts);assert.equal(stale.update({[O]:outlet()}),'Steckdose an gemeldet');
  stale.row.search_outlets=[...roster];assert.equal(stale.update({[O]:outlet()}),'');
  stale.row.search_outlets=roster;assert.equal(stale.update({[O]:outlet()}),'');
  for(const kind of ['visibilitychange','pagehide','disconnected']){
   const g=mount(opts);assert.equal(g.update({[O]:outlet()}),'Steckdose an gemeldet');
   if(kind==='visibilitychange'){g.owner.hidden=true;g.owner.dispatchEvent(new Event(kind));g.owner.hidden=false;}
   else (kind==='pagehide'?g.owner.defaultView:g.conn).dispatchEvent(new Event(kind));
   assert.equal(g.indicator.textContent,'');assert.equal(g.indicator.hidden,true);assert.equal(g.update({[O]:outlet()}),'');
  }
  assert(s.includes('.ps-zone-media-status,.ps-zone-window-status,.ps-zone-light-status,.ps-zone-outlet-status'));
  assert(s.includes('.ps-zone-open :is(.ps-zone-media-status,.ps-zone-light-status,.ps-zone-outlet-status)[hidden]{display:none!important}'));
 });
 test(surface+' owning facade known outlet uses same single House watch, no borrowed or fresh read',async()=>{
  const opts={kind:'outlet',initial:[outlet()],items:[{entity:O,name:'Fixture Outlet'}]};
  const f=await actualApp(opts);assert.equal(f.read(),'Steckdose an gemeldet');
  assert.equal(f.appHousePresence.taken(),true);assert.deepEqual(f.events,{watch:1,stop:0});
  assert.equal(f.update({[O]:outlet(O,'off')}),'');
  assert.equal(f.update({[O]:sample(O,'on',{device_class:'switch'})}),'');
  assert.equal(f.update({[O]:outlet()}),'Steckdose an gemeldet');
  f.withdraw();assert.deepEqual(f.events,{watch:1,stop:1});assert.equal(f.read(),'');assert.equal(f.update({[O]:outlet()}),'');
  const both=await actualApp({...opts,initial:[outlet(),sample()],otherItems:[{entity:L,name:'Fixture Lamp'}]});
  const lamp=both.card.querySelector('.ps-zone-light-status');assert.equal(lamp.textContent,'Licht an gemeldet');assert.equal(both.read(),'Steckdose an gemeldet');
  assert.deepEqual(both.events,{watch:1,stop:0});both.withdraw();assert.deepEqual(both.events,{watch:1,stop:1});
  assert.equal(lamp.textContent,'');assert.equal(both.read(),'');
  for(const extra of [{ready:false},{initial:[]},{initial:[outlet('switch.foreign')]},
   {mutate:(p,withdraw)=>withdraw()}]){
   const g=await actualApp({...opts,...extra});assert.equal(g.read(),'');assert.equal(g.appHousePresence.taken(),false);
   assert.deepEqual(g.events,{watch:1,stop:1});assert.equal(g.update({[O]:outlet()}),'');
  }
 });
 test(surface+' Native mount clears on observed hidden/pagehide/disconnect without any hass delivery or old-cue replay',()=>{
  const events=['visibilitychange','pagehide','disconnected'];
  for(const kind of events){
   const f=mount(),n=f.indicator;
   assert.equal(f.update({[L]:sample()}),'Licht an gemeldet');
   if(kind==='visibilitychange'){f.owner.hidden=true;f.owner.dispatchEvent(new Event(kind));f.owner.hidden=false;f.owner.dispatchEvent(new Event(kind));}
   else (kind==='pagehide'?f.owner.defaultView:f.conn).dispatchEvent(new Event(kind));
   assert.equal(n.hidden,true,kind);assert.equal(n.textContent,'',kind);n.syncState(f.panel.ha.states);assert.equal(n.textContent,'',kind);
  }
  assert.match(s,/withdrawHousePresence\(\)\{(?:this\.pendingHouseLight\?\.dispose\(\);)?this\.mountedHouseLight\?\.dispose\(\)/);
  assert.match(s,/this\.mountedHouseLight\?\.dispose\(\);(?:this\.pendingHouseLight\?\.sync\(\);)?this\.mountedHousePresence\?\.dispose\(\);this\.pendingHousePresence\?\.sync\(\)/);
 });
 test(surface+' same single Native observed lifetime begins before held workspace read and retires even after visibility returns',()=>{
  const events=['visibilitychange','pagehide','disconnected'];
  const fail=[];
  for(const kind of events){
   const f=mount({mutate:p=>{
    if(kind==='visibilitychange'){p.ownerDocument.hidden=true;p.ownerDocument.dispatchEvent(new Event(kind));p.ownerDocument.hidden=false;p.ownerDocument.dispatchEvent(new Event(kind));}
    else (kind==='pagehide'?p.ownerDocument.defaultView:p.ha.connection).dispatchEvent(new Event(kind));
   }});
   if(f.update({[L]:sample()})!==''||f.indicator)fail.push(kind);
   if(f.lifecycle){assert.equal(f.panel.pendingHouseLight,null,kind);assert.equal(f.panel.mountedHouseLight??null,null,kind);
    for(const target of [f.owner,f.owner.defaultView,f.conn]){assert.equal(target.added.length,1,kind);assert.deepEqual(target.removed,target.added,kind);}
   }
  }
  assert.deepEqual(fail,[]);
  const held=mount({mutate:p=>{assert.equal(p.ownerDocument.added.length,1);assert.equal(p.ownerDocument.defaultView.added.length,1);assert.equal(p.ha.connection.added.length,1);assert.ok(p.pendingHouseLight);}});
  assert.equal(held.update({[L]:sample()}),'Licht an gemeldet');assert.equal(held.lifecycle.taken(),true);assert.equal(held.panel.pendingHouseLight,null);
  assert.equal(held.panel.mountedHouseLight,held.lifecycle);for(const target of [held.owner,held.owner.defaultView,held.conn]){assert.equal(target.added.length,1);assert.equal(target.removed.length,0);}
  held.owner.hidden=true;held.owner.dispatchEvent(new Event('visibilitychange'));held.owner.hidden=false;
  for(const target of [held.owner,held.owner.defaultView,held.conn])assert.deepEqual(target.removed,target.added);
  assert.equal(held.update({[L]:sample()}),'');
  const none=mount({items:[]});assert.equal(none.indicator,null);assert.equal(none.lifecycle.taken(),false);
  assert.equal(none.panel.pendingHouseLight,null);for(const target of [none.owner,none.owner.defaultView,none.conn])assert.deepEqual(target.removed,target.added);
 });
 const filterSource=cut('      const filter=()=>{','      current.onclick=',buildAt),resetSource=cut('      reset.onclick=()=>{','      if(overview)list.applyPresenceFilter=',buildAt);
 const apply=new Function('overview','mediaFilterAvailable','windowFilterAvailable','entries','rows','input','reset','clear','count','current','music','openWindows','presenceCurrent','renderPresence','scopeSearchCurrent','updateBadgeCounts','saveFilters',
   filterSource+resetSource+'\nfilter();return filter;');
 function filtering({allowed=true,hasPresence=false,hasMusic=false,hasWindow=false,presenceOnly=true,musicOnly=false,windowsOnly=false,query='pendel',partial=false,others=[]}={}){
  const entry=node(),link=node(),links=node(),presence={dataset:{state:hasPresence?'on':'off'}},count=node(),input=node(),reset=node(),clear=node(),current=node(),music=node(),opened=node(),rows=[{search_cards_partial:partial}];
  if(hasMusic)entry.append(Object.assign(node(),{className:'ps-zone-media-status'}));
  if(hasWindow)entry.append(Object.assign(node(),{className:'ps-zone-window-status'}));
  input.value=query;input.focus=opts=>{input.focused=opts};
  const devices=[[{link,links,name:'pendelleuchte',current:()=>allowed}]],entries=[{entry,presence,name:'fixture zone',rooms:[],devices}];
  for(const state of others)entries.push({entry:node(),presence:{dataset:{state}},name:'other',rooms:[],devices:[]});
  const panel={zonePresenceOnly:presenceOnly,zoneMediaOnly:musicOnly,zoneWindowsOnly:windowsOnly,workspaceSearchKey:v=>v,shadowRoot:{activeElement:null}};
  let saves=0;
  apply.call(panel,true,true,true,entries,rows,input,reset,clear,count,current,music,opened,()=>false,()=>assert.fail('unscoped'),()=>allowed,()=>{},()=>saves++);
  return {entry,link,links,input,count,reset,panel,current,music,opened,saves:()=>saves};
 }
 for(const n of [0,1])test(surface+' active presence filter shows '+n+' of 13 admitted zones',()=>{
  const f=filtering({query:'',hasPresence:!!n,others:['unknown',...Array(11).fill('off')]});
  assert.equal(f.count.textContent,'Filter aktiv · '+n+' von 13 Zonen mit bestätigter Anwesenheit · 1 mit unbekannter Anwesenheit');
  assert.equal(f.entry.hidden,!n);assert.equal(f.reset.hidden,false);assert.equal(f.saves(),0);
  f.reset.onclick();assert.equal(f.count.textContent,'13 Habitus-Zonen');assert.equal(f.entry.hidden,false);
  assert.equal(f.saves(),1);assert.deepEqual(f.input.focused,{preventScroll:true});
 });
 test(surface+' active presence counts the intersection while retaining the full roster size',()=>{
  const f=filtering({query:'fixture',hasPresence:true,musicOnly:true,others:['on','unknown']});
  assert.equal(f.count.textContent,'Filter aktiv · 0 von 3 Zonen mit bestätigter Anwesenheit und gemeldeter Wiedergabe');
  f.reset.onclick();assert.equal(f.input.value,'fixture');assert.equal(f.count.textContent,'1 von 3 Zonen');
 });
 test(surface+' stored filter explains genuinely hidden matching device and explicit existing reset preserves query',()=>{
  const f=filtering({partial:true});assert.equal(f.entry.hidden,true);assert.equal(f.reset.hidden,false);
  assert.match(f.count.textContent,/Weitere Gerätekarten findest du in den Zonen/);
  assert.match(f.count.textContent,/Passende Gerätekarten sind durch Filter ausgeblendet\. Filter zurücksetzen\./);
  assert.equal(f.saves(),0);f.reset.onclick();assert.equal(f.saves(),1);
  assert.equal(f.input.value,'pendel');assert.equal(f.panel.zoneSearchQuery,'pendel');assert.equal(f.entry.hidden,false);
  assert.equal(f.link.hidden,false);assert.equal(f.reset.hidden,true);assert.doesNotMatch(f.count.textContent,/durch Filter ausgeblendet/);
  assert.deepEqual(f.input.focused,{preventScroll:true});for(const button of [f.current,f.music,f.opened])assert.equal(button.attrs['aria-pressed'],'false');
  for(const opts of [{presenceOnly:false,musicOnly:true},{presenceOnly:false,windowsOnly:true}]){const g=filtering(opts);assert.match(g.count.textContent,/durch Filter ausgeblendet/);}
 });
 test(surface+' no reset hint for foreign, short, unmatched, zone-name-only or already-visible results',()=>{
  for(const opts of [{allowed:false},{query:'pe'},{query:'other'},{query:'fixture zone'},{presenceOnly:false},{hasPresence:true}]){
   const f=filtering(opts);assert.doesNotMatch(f.count.textContent,/durch Filter ausgeblendet/,JSON.stringify(opts));assert.equal(f.saves(),0);
  }
 });

 test(surface+' outlet direct current Native State rejects wrapper and recovers only exact direct report',()=>{
  const roster=[{entity:O,name:'Fixture Outlet'}],f=mount({kind:'outlet',items:roster,states:{[O]:outlet()}});
  assert.equal(f.update({[O]:outlet()}),'Steckdose an gemeldet');
  for(const attrs of [{device_class:'outlet',entity_id:['switch.member']},{device_class:'outlet',entity_id:null},
   Object.assign(Object.create({entity_id:['switch.member']}),{device_class:'outlet'})])
   assert.equal(f.update({[O]:sample(O,'on',attrs)}),'');
  assert.equal(f.update({[O]:outlet()}),'Steckdose an gemeldet');
 });
 test(surface+' outlet direct current owning App State rejects wrapper and recovers only exact direct report',async()=>{
  const f=await actualApp({kind:'outlet',initial:[outlet()],items:[{entity:O,name:'Fixture Outlet'}]});
  assert.equal(f.read(),'Steckdose an gemeldet');assert.deepEqual(f.events,{watch:1,stop:0});
  for(const attrs of [{device_class:'outlet',entity_id:['switch.member']},{device_class:'outlet',entity_id:null},
   Object.assign(Object.create({entity_id:['switch.member']}),{device_class:'outlet'})])
   assert.equal(f.update({[O]:sample(O,'on',attrs)}),'');
  assert.equal(f.update({[O]:outlet()}),'Steckdose an gemeldet');assert.deepEqual(f.events,{watch:1,stop:0});
 });

 test(surface+' outlet direct assignment requires same pre-read own area/device maps, sticky retirement',()=>{
  const opts={kind:'outlet',items:[{entity:O,name:'Fixture Outlet'}],states:{[O]:outlet()}};
  for(const key of ['areas','devices']){
   const f=mount(opts);assert.equal(f.update({[O]:outlet()}),'Steckdose an gemeldet');
   const old=f.panel.ha[key];f.panel.ha[key]={};
   assert.equal(f.update({[O]:outlet()}),'',key+' loss');
   f.panel.ha[key]=old;assert.equal(f.update({[O]:outlet()}),'',key+' restoration');
   const held=mount({...opts,mutate:p=>{const before=p.ha[key];p.ha[key]={};p.pendingHouseObservation?.();p.ha[key]=before;}});
   assert.equal(held.update({[O]:outlet()}),'',key+' held observed loss');
   const absent=mount({...opts,beforeCapture:p=>delete p.ha[key]});assert.equal(absent.update({[O]:outlet()}),'',key+' absent initial');
   const inherited=mount({...opts,beforeCapture:p=>{const before=p.ha[key];delete p.ha[key];Object.setPrototypeOf(p.ha,{[key]:before});}});
   assert.equal(inherited.update({[O]:outlet()}),'',key+' inherited initial');
   const light=mount();assert.equal(light.update({[L]:sample()}),'Licht an gemeldet');
   const original=light.panel.ha[key];light.panel.ha[key]={};assert.equal(light.update({[L]:sample()}),'Licht an gemeldet');
   light.panel.ha[key]=original;assert.equal(light.update({[L]:sample()}),'Licht an gemeldet');
  }
  const fresh=mount(opts);assert.equal(fresh.update({[O]:outlet()}),'Steckdose an gemeldet');
 });
}
