'use strict';
// Exact selected-zone response capture and health lifecycle; inert DOM.
// No network, HA state action, new read, browser, or diagnosis is invoked.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'..'),A='binary_sensor.zone_a',B='binary_sensor.zone_b',S='sensor.shared',T='sensor.a_only';
const sample=(entity,state)=>({entity_id:entity,state,attributes:{unit_of_measurement:'W'}});
const registryA=()=>({[A]:{entity_id:A,labels:['habitus_zone','a']},[B]:{entity_id:B,labels:['habitus_zone','b']},[S]:{entity_id:S,labels:['a','b']},[T]:{entity_id:T,labels:['a']}});
function node(){
 const n={dataset:{},children:[],style:{},hidden:false,textContent:'',className:'',parentNode:null,isConnected:true,
  append(...items){for(const item of items){item.parentNode=this;this.children.push(item);}},
  insertBefore(item,before){item.parentNode=this;const pos=this.children.indexOf(before);this.children.splice(pos<0?this.children.length:pos,0,item);},
  setAttribute(){},getBoundingClientRect:()=>({height:42}),
  querySelectorAll(sel){const selectors=sel.split(',').map(s=>s.trim());const matches=item=>selectors.some(s=>s[0]==='.'?item.className.split(' ').includes(s.slice(1)):s.startsWith('[data-')&&s.endsWith(']')?Object.hasOwn(item.dataset,s.slice(6,-1).replace(/-([a-z])/g,(_m,c)=>c.toUpperCase())):false);return this.children.flatMap(child=>[...(matches(child)?[child]:[]),...child.querySelectorAll(sel)]);},
  querySelector(sel){return this.querySelectorAll(sel)[0]??null;}};
 return n;
}
const signals=props=>Object.assign(new EventTarget(),props);
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const code=fs.readFileSync(path.join(repo,file),'utf8');
 const cut=(a,b,start=0)=>{const x=code.indexOf(a,start),y=code.indexOf(b,x+a.length);assert(x>=start&&y>x,[a,b]);return code.slice(x,y);};
 const source=cut('  workspaceHistoryAuthority(seq){','  brainOriginalAuthority(seq){')+
   cut('  mountZoneSensorHealth(','  async workspaceRuns(')+
   cut('  syncWorkspacePresence(){','  brainDirectHelperIdentity(')+
   cut('  observeWorkspaceRegistryLabels(before,after){','  queueDeviceRefresh(){')+
   cut('  set hass(hass){','  nativeAppearanceScope(){')+
   (code.includes('  captureNativeWorkspaceHealthScope(')?cut('  captureNativeWorkspaceHealthScope(','  captureWorkspaceScheduleScope('):cut('  withdrawSensorHealth(){','  captureWorkspaceScheduleScope('));
 const capture=new Function('seq','anchor','let miniReadHidden=false;'+
   cut('    const mountedOriginalRegistryCurrent=','    const habitusPreviewScope=',code.indexOf('  async showWorkspace('))+
   cut('    const reportAuthority=this.workspaceHistoryAuthority(seq),','    const hideMiniRead=',code.indexOf('  async showWorkspace('))+
   '\nreturn {reportScope,reportCurrent};');
 const mountLine=code.match(/^      if\(!room\)this\.mountZoneSensorHealth\(anchor,data\.sensors,seq,overview\.context,overview\.evidence,\{scope:reportScope\.health,data\}\);$/m);
 assert(mountLine,'actual selected workspace health mount');
 const commit=new Function('room','anchor','data','seq','overview','reportScope',mountLine[0]);
 function make({map=registryA(),own=true,accessor=false,areaMap={a:{labels:['a']},b:{labels:['b']}},areaKind='own',stateRows=null}={}){
  const tree=node(),doc=signals({hidden:false,visibilityState:'visible',defaultView:signals(),createElement:node}),conn=signals({connected:true,socket:{readyState:1}}),
    states=stateRows??{[S]:sample(S,'unavailable'),[T]:sample(T,'0')},user={id:'fixture',is_admin:true};
  const ha=own?{user,connection:conn,states,...(map===null?{}:{entities:map})}:Object.assign(Object.create({entities:map}),{user,connection:conn,states});
  if(accessor)Object.defineProperty(ha,'entities',{configurable:true,get:()=>map});
  if(areaKind==='inherited')Object.setPrototypeOf(ha,{...Object.getPrototypeOf(ha),areas:areaMap});
  else if(areaKind==='accessor')Object.defineProperty(ha,'areas',{configurable:true,get:()=>areaMap});
  else if(areaMap!==null)ha.areas=areaMap;
  const Fixture=new Function('document','return class Fixture{'+source+'}')(doc);
  const panel=Object.assign(new Fixture(),{ha,workspace:true,seq:7,offline:false,isConnected:true,anchor:A,nativeView:null,room:null,dataset:{},ownerDocument:doc,shadowRoot:tree,
    historyScopeGeneration:2,nativeZoneMenuRegistry:3,workspaceLabelScope:null,workspaceRetirementObserved:()=>false,nativeRetirementScopeCurrent:()=>true,start(){},
    syncNativeAppearance(){},syncDeviceTile(){},captureWorkspaceScheduleScope:()=>null,historySource:()=>true,
    call(){assert.fail('sensor health must not add any read or command');}});
  function begin(zone,ids){
    panel.anchor=zone;panel.seq++;panel.workspaceLabelScope=null;
    const seq=panel.seq,context=node(),evidence=node();context.append(evidence);tree.append(context);
    const {reportScope,reportCurrent}=capture.call(panel,seq,zone);
    const data={sensors:{truncated:false,items:ids.map(entity=>({entity,name:entity,unit:'W',state:states[entity].state}))}};
    const finish=()=>{
      commit.call(panel,null,zone,data,seq,{context,evidence},reportScope);
      if(panel.pendingSensorReportTimes===reportCurrent)panel.pendingSensorReportTimes=null;
      if(panel.pendingHealthScope===reportScope.health)panel.pendingHealthScope=null;
      if(reportScope.health&&!reportScope.health.taken())reportScope.health.dispose();
      return context.querySelector('[data-ps-zone-sensor-health]');
    };
    return {reportScope,finish};
  }
  const replaceMap=map=>{const next={...panel.ha};if(map===null)delete next.entities;else next.entities=map;panel.hass=next;};
  const replaceAreas=map=>{const next={...panel.ha};if(map===null)delete next.areas;else next.areas=map;panel.hass=next;};
  const moved=()=>{const r=registryA();r[S]={entity_id:S,labels:['b']};return r;};
  const message=n=>n?.children[1]?.textContent??'';
  const withdraw=n=>{assert(n);assert.equal(n.children[0].textContent,'Sensorstatus nicht mehr aktuell.');assert.equal(message(n),'');assert.equal(n.children[2].textContent,'');};
  return {panel,states,doc,conn,begin,replaceMap,replaceAreas,moved,message,withdraw};
 }
 test(file+' ordinary unknown numeric browser fixture has the exact Native area witness for both counts and retained-scroll withdrawal',()=>{
   // Execute the actual browser setup excerpt rather than inventing a more
   // permissive owner. The two official cases use the same fixture.
   const driver=fs.readFileSync(path.join(repo,'scripts/test_unknown_numeric_inline_history_browser.cjs'),'utf8');
   const start=driver.indexOf("   const anchor='binary_sensor.demo',power="),end=driver.indexOf('   function assertFixture(',start);
   assert(start>=0&&end>start);
   const build=new Function('isApp','room','progressive','scroll','window','el',driver.slice(start,end)+'return {anchor,rows,hass:el.hass};');
   for(const progressive of [false,true]){
    const {anchor,rows,hass}=build(false,false,progressive,progressive,{},{});
    const makeExact=areas=>make({map:hass.entities,areaMap:areas??null,stateRows:hass.states});
    const ids=rows.map(row=>row.entity),m=makeExact(hass.areas),n=m.begin(anchor,ids).finish(),count=progressive?10:0;
    assert.equal(m.message(n),count+' gemeldet · 2 nicht verfügbar · 3 unbekannt ('+(5+count)+' zugeordnete Sensoren).');
    const changed={...hass.states,'sensor.unknown_power':{...hass.states['sensor.unknown_power'],state:'15'}};
    m.panel.hass={...m.panel.ha,states:changed};
    assert.equal(m.message(n),(count+1)+' gemeldet · 2 nicht verfügbar · 2 unbekannt ('+(5+count)+' zugeordnete Sensoren).');
    m.replaceMap({[anchor]:{labels:['habitus_zone','new']}});m.withdraw(n);
    assert.equal(m.panel.ha.states,changed);
    const denied=makeExact(null);assert.equal(denied.begin(anchor,ids).finish(),null,'absence of the Native area witness still denies health');
    const legacyApp=build(true,false,progressive,progressive,{},{});
    assert.equal(Object.hasOwn(legacyApp.hass,'areas'),false,'App reader still has no native area witness');
    assert.deepEqual(legacyApp.hass.entities,{[anchor]:{labels:['habitus_zone','old']}});
   }
 });
 test(file+' current Native exact A reports only admitted samples, valid fresh B remains independently counted',()=>{
   const f=make(),a=f.begin(A,[S,T]).finish();assert.equal(f.message(a),'1 gemeldet · 1 nicht verfügbar · 0 unbekannt (2 zugeordnete Sensoren).');
   f.panel.hass={...f.panel.ha,states:{...f.states,[S]:sample(S,'unknown')}};assert.equal(f.message(a),'1 gemeldet · 0 nicht verfügbar · 1 unbekannt (2 zugeordnete Sensoren).');
   f.replaceMap(f.moved());const pending=f.begin(B,[S]),b=pending.finish();
   assert.equal(f.message(b),'0 gemeldet · 0 nicht verfügbar · 1 unbekannt (1 zugeordnete Sensoren).');
 });
 test(file+' held Native A response after observed member A→B is not admitted; same actual State object stays readable in B',()=>{
  const f=make(),held=f.begin(A,[S,T]);const shared=f.panel.ha.states[S];
  f.replaceMap(f.moved());assert.equal(held.reportScope.current(),false);assert.equal(f.panel.ha.states[S],shared);
  assert.equal(held.finish()===null,true,'old A roster must not mount');
  const b=f.begin(B,[S]).finish();assert.equal(f.panel.ha.states[S],shared);assert.equal(f.message(b),'0 gemeldet · 1 nicht verfügbar · 0 unbekannt (1 zugeordnete Sensoren).');
 });
 test(file+' held Native absence and ABA of exact old registry are sticky, never recapture from response time',()=>{
  for(const kind of ['absent','aba','moved-aba']){const f=make(),old=f.panel.ha.entities,held=f.begin(A,[S,T]),shared=f.panel.ha.states[S];
   f.replaceMap(kind==='moved-aba'?f.moved():null);if(kind!=='absent')f.replaceMap(old);
   assert.equal(held.reportScope.current(),false);assert.equal(f.panel.ha.states[S],shared);assert.equal(held.finish()===null,true,kind);
  }
  for(const cfg of [{map:null},{map:[]},{map:Object.create({})},{own:false},{accessor:true}]){const f=make(cfg);assert.equal(f.begin(A,[S,T]).finish()===null,true,'no pre-read own plain registry witness');}
 });
 test(file+' mounted Native health loses old count and rule hint on map absence/replacement, no State change or ABA revival',()=>{
  for(const kind of ['absent','moved']){const f=make(),old=f.panel.ha.entities,shared=f.panel.ha.states[S],a=f.begin(A,[S,T]).finish();assert.match(f.message(a),/1 nicht verfügbar/);
   f.replaceMap(kind==='absent'?null:f.moved());assert.equal(f.panel.ha.states[S],shared);f.withdraw(a);f.replaceMap(old);f.withdraw(a);
  }
 });
 test(file+' exact native owner area roster witness is mandatory; held area-only loss/absence/ABA never admits old A',()=>{
  for(const kind of ['lost-label','absent','area-aba','absence-aba']){
   const f=make(),old=f.panel.ha.areas,entities=f.panel.ha.entities,states=f.panel.ha.states,held=f.begin(A,[S,T]);
   f.replaceAreas(kind.includes('absence')||kind==='absent'?null:{...old,a:{labels:[]}});
   if(kind.endsWith('aba'))f.replaceAreas(old);
   assert.equal(f.panel.ha.entities,entities);assert.equal(f.panel.ha.states,states);
   assert.equal(held.finish()===null,true,kind);
  }
  for(const cfg of [{areaMap:null},{areaMap:[]},{areaMap:Object.create({})},{areaKind:'inherited'},{areaKind:'accessor'}]){
   const f=make(cfg);assert.equal(f.begin(A,[S,T]).finish()===null,true,'no exact own plain area map');
  }
  const exact=make({areaMap:Object.assign(Object.create(null),{a:{labels:['a']},b:{labels:['b']}})});
  assert.match(exact.message(exact.begin(A,[S,T]).finish()),/1 nicht verfügbar/);
 });
 test(file+' mounted native same entities/State area-only removal withdraws counts/hint; fresh B retained',()=>{
  const f=make(),old=f.panel.ha.areas,entities=f.panel.ha.entities,states=f.panel.ha.states,a=f.begin(A,[S,T]).finish();
  assert.match(f.message(a),/1 nicht verfügbar/);f.replaceAreas({...old,a:{labels:[]}});f.withdraw(a);
  assert.equal(f.panel.ha.entities,entities);assert.equal(f.panel.ha.states,states);
  f.replaceAreas(old);f.withdraw(a);f.replaceAreas({...old,a:{labels:[]}});f.withdraw(a);
  const b=f.begin(B,[S]).finish();assert.match(f.message(b),/1 nicht verfügbar/);assert.equal(f.panel.ha.states,states);
 });
 test(file+' Native pending/mounted closed local owner lifetime, once retired cannot reuse same healthy snapshot',()=>{
  const notices=[
   f=>{f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));f.doc.hidden=false;},
   f=>f.doc.defaultView.dispatchEvent(new Event('pagehide')),
   f=>f.conn.dispatchEvent(new Event('disconnected')),
   f=>{f.panel.ha.connection.socket={readyState:1};f.panel.hass=f.panel.ha;},
   f=>{f.panel.hass={...f.panel.ha,user:{...f.panel.ha.user,is_admin:false}};},
   f=>{f.panel.ownerDocument=signals({hidden:false,visibilityState:'visible',defaultView:signals(),createElement:node});f.panel.hass=f.panel.ha;}];
  for(const lose of notices){const pending=make(),held=pending.begin(A,[S,T]);lose(pending);assert.equal(held.finish()===null,true);
   const mounted=make(),a=mounted.begin(A,[S,T]).finish();assert.match(mounted.message(a),/1 nicht verfügbar/);lose(mounted);mounted.withdraw(a);mounted.panel.syncWorkspacePresence();mounted.withdraw(a);
  }
 });
}
