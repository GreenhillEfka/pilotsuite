'use strict';
// Exact Native pre-read shared report scope and existing typed renderer.
// Inert DOM and synthetic receipts only: no HA/browser/query/action.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const repo=path.resolve(__dirname,'..'),A='binary_sensor.anchor_a',B='binary_sensor.anchor_b',ownerA='a'.repeat(32),ownerB='b'.repeat(32),ts='2026-12-25T00:00:00.000000+00:00';
const ids=['smoke','carbon_monoxide','gas','moisture','tamper'].map(kind=>'binary_sensor.fixture_'+kind);
const water='sensor.fixture_water',battery='sensor.fixture_battery';
const values=['off','on','unavailable','unknown','on'];
const rows=ids.map((entity,i)=>({entity,name:entity,state:values[i],unit:null,binary_observation:{kind:entity.slice('binary_sensor.fixture_'.length),state:values[i]}}));
rows.push({entity:water,name:'Water',state:'15.4',unit:'L',water_meter_observation:{kind:'water',unit:'L',state_class:'total_increasing'}},{entity:battery,name:'Battery',state:'42',unit:'%'});
const witnesses=rows.map((r,i)=>({entity:r.entity,registry_id:String(i+1).repeat(32),state_status:['unknown','unavailable'].includes(r.state)?r.state:'reported',time_status:'unknown',last_changed:null,last_updated:null,last_reported:null}));
function element(tag){
 const el={tag,dataset:{},children:[],textContent:'',className:'',hidden:false,removed:false,isConnected:true,value:'',
  append(...items){this.children.push(...items);},prepend(...items){this.children.unshift(...items);},remove(){this.removed=true;},setAttribute(){},addEventListener(){},removeEventListener(){},
  querySelectorAll(){return [];}};
 return el;
}
const all=node=>[node,...node.children.filter(x=>x&&typeof x==='object').flatMap(all)];
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const code=fs.readFileSync(path.join(repo,file),'utf8');
 const cut=(a,b,start=0)=>{const x=code.indexOf(a,start),y=code.indexOf(b,x+a.length);assert(x>=start&&y>x,[a,b]);return code.slice(x,y);};
 const capture=new Function('seq','anchor','let miniReadHidden=false;'+cut('    const mountedOriginalRegistryCurrent=','    const habitusPreviewScope=',code.indexOf('  async showWorkspace('))+
   cut('    const reportAuthority=this.workspaceHistoryAuthority(seq),','    const hideMiniRead=',code.indexOf('  async showWorkspace('))+
   '\nreturn {reportScope,reportCurrent,reportTimesScope:typeof reportTimesScope==="undefined"?reportScope:reportTimesScope};');
 const mountLine=code.match(/^      if\(!room\)reportTimes=this\.mountWorkspaceReportTimes\(anchor,data,seq,(?:reportScope|reportTimesScope),\(\)=>doc\.removeEventListener\('visibilitychange',hideMiniRead\)\);$/m);
 assert(mountLine,'actual selected workspace report mount');
 const commit=new Function('room','anchor','data','seq','reportScope','reportTimesScope','doc','hideMiniRead','let reportTimes=null;'+mountLine[0]+';return reportTimes;');
 function fixture({areas={a:{labels:['a']},b:{labels:['b']}},areaKind='own',app=false}={}){
  const registry={[A]:{entity_id:A,id:ownerA,labels:['habitus_zone','a'],area_id:'a'},[B]:{entity_id:B,id:ownerB,labels:['habitus_zone','b'],area_id:'b'},
   ...Object.fromEntries(witnesses.map(r=>[r.entity,{entity_id:r.entity,id:r.registry_id,labels:r.entity===ids[0]?['a','b']:['a']}]))};
  const states=Object.fromEntries(rows.map(r=>[r.entity,{entity_id:r.entity,state:r.state,attributes:r.binary_observation?{device_class:r.binary_observation.kind}:r.entity===water?{device_class:'water',unit_of_measurement:'L',state_class:'total_increasing'}:{device_class:'battery',unit_of_measurement:'%'}}]));
  const doc={hidden:false,visibilityState:'visible',createElement:element,addEventListener(){},removeEventListener(){},defaultView:{addEventListener(){},removeEventListener(){}}};
  const tree=element('root'),connection=Object.assign(new EventTarget(),{connected:true}),ha={user:{id:'fixture',is_admin:true},connection,states,entities:registry,...(app?{}:{devices:{}})};
  if(areaKind==='inherited')Object.setPrototypeOf(ha,{areas});else if(areaKind==='accessor')Object.defineProperty(ha,'areas',{configurable:true,get:()=>areas});else if(areas!==null)ha.areas=areas;
  let Panel;vm.runInNewContext(code,{document:doc,HTMLElement:class{},customElements:{get(){},define(_,element){Panel=element;}}});assert(Panel);
  const panel={ha,ownerDocument:doc,shadowRoot:tree,dataset:app?{pilotAppShell:'true'}:{},workspace:true,anchor:A,room:null,nativeView:null,seq:7,isConnected:true,offline:false,
   workspaceHistoryAuthority:Panel.prototype.workspaceHistoryAuthority,workspaceSensorSample:Panel.prototype.workspaceSensorSample,
   mountWorkspaceReportTimes:Panel.prototype.mountWorkspaceReportTimes,mountWorkspaceSensors:Panel.prototype.mountWorkspaceSensors,
   captureWorkspaceScheduleScope:()=>null,captureNativeWorkspaceHealthScope:()=>null,captureAppWorkspaceStateScope:()=>null,
   brainOriginalAuthority:()=>()=>true,mountWorkspaceReading(){},workspaceHistoryButton(){return null;},historyDescriptor(){return null;},workspaceSearchKey:v=>v.toLowerCase(),workspaceRetirementObserved:()=>false,nativeRetirementScopeCurrent:()=>true,
   start(){},syncNativeAppearance(){},syncDeviceTile(){},syncWorkspacePresence(){},observeWorkspaceRegistryLabels(){},call(){assert.fail('report area scope must not query or act');}};
  Object.defineProperty(panel,'hass',Object.getOwnPropertyDescriptor(Panel.prototype,'hass'));
  const begin=anchor=>{
   panel.disposeSensorReportTimes?.();panel.anchor=anchor;panel.seq++;const seq=panel.seq,tag=anchor===A?'a':'b',owner=anchor===A?ownerA:ownerB;
   const roster=anchor===A?rows:[rows[0]],proof=anchor===A?witnesses:[witnesses[0]];
   const data={visual_id:'registry:'+owner,sensors:{truncated:false,items:roster},
    label_membership:{truncated:false,items:roster.map(r=>({entity:r.entity,relation:r.entity===ids[0]?'shared_assignment':'assignment',label_ids:[tag]}))},
    sensor_report_times:{schema:'pilotsuite/zone-sensor-report-times/1',basis:'ha_state_machine_timestamps_only',anchor,owner_registry_id:owner,evaluated_at:ts,coverage:'complete_authorized_roster',truncated:false,items:proof},
    ...(anchor===A?{battery_observation:{schema:'pilotsuite/zone-battery-observation/1',anchor,items:[{name:'Device',sources:[{entity:battery,kind:'percentage',status:'reported',value:'42',report_age_seconds:null}]}]}}:{})};
   const captured=capture.call(panel,seq,anchor);
   const finish=()=>{
    const report=commit.call(panel,null,anchor,data,seq,captured.reportScope,captured.reportTimesScope,doc,()=>{});
    if(panel.pendingSensorReportTimes===captured.reportCurrent)panel.pendingSensorReportTimes=null;
    panel.mountWorkspaceSensors(roster,{anchor,room:null,additional:false,truncated:false,reportTimes:report});report?.finish();
    const detail=tree.children.at(-1),nodes=all(detail),captions=nodes.filter(n=>n.dataset.psBinaryObservation||n.dataset.psWaterObservation||n.dataset.psObservationGroup),clocks=nodes.filter(n=>Object.hasOwn(n.dataset,'psSensorReportTimes')),note=detail.children.find(n=>n.tag==='p'&&n.textContent.includes('Melde-Kompass'));
    return {report,captions,clocks,note};
   };return {...captured,finish};
  };
  const replaceAreas=areas=>{const next={...panel.ha};if(areas===null)delete next.areas;else next.areas=areas;panel.hass=next;};
  const positive=r=>{
   assert(r.report);assert.equal(r.captions.length,7);assert.equal(r.clocks.length,7);
   const ordered=ids.map(id=>r.captions.find(n=>n.dataset.psBinaryObservation===id.slice('binary_sensor.fixture_'.length)));
   assert.deepEqual(ordered.map(n=>n.textContent),[
    'Schutzmeldung beim Abruf: Rauch · Nicht ausgelöst gemeldet','Schutzmeldung beim Abruf: Kohlenmonoxid · Ausgelöst gemeldet',
    'Schutzmeldung beim Abruf: Gas · Nicht verfügbar','Schutzmeldung beim Abruf: Feuchtigkeit · Unbekannt / nicht bestätigt',
    'Schutzmeldung beim Abruf: Manipulation · Ausgelöst gemeldet']);
   assert(r.captions.every(n=>!n.hidden));assert(r.note.textContent.includes('Keine Aussage über Sicherheit, Ursache oder aktuelle Erreichbarkeit.'));
   assert(r.note.textContent.includes('Wasser-Kompass'));assert(r.note.textContent.includes('Batterie-Wartungsrunde'));
  };
  const retired=r=>{assert(r.captions.every(n=>n.hidden===true));assert(r.clocks.every(n=>n.removed===true));assert.equal(r.report.current(),false);assert.equal(r.note.textContent,'Zuordnung der Meldungen nicht mehr bestätigt. Öffne die Zone erneut.');};
  const absent=r=>{assert.equal(r.report===null,true,'old report must not mount');assert.equal(r.clocks.length,0);assert.equal(r.captions.length,0);};
  return {panel,registry,states,begin,replaceAreas,positive,retired,absent};
 }
 test(file+' current exact shared Melde five classes, water and battery plus clocks preserve unknown and unavailable wording',()=>{
  const f=fixture(),a=f.begin(A).finish();f.positive(a);
 });
 test(file+' held Native area-only owner tag loss or absence/ABA with same entity+State never mounts old A report',()=>{
  for(const kind of ['lost','absent','area-aba','absence-aba']){
   const f=fixture(),old=f.panel.ha.areas,held=f.begin(A);
   f.replaceAreas(kind.includes('absence')||kind==='absent'?null:{...old,a:{labels:[]}});if(kind.endsWith('aba'))f.replaceAreas(old);
   assert.equal(f.panel.ha.entities,f.registry);assert.equal(f.panel.ha.states,f.states);assert.equal(held.reportScope.current(),true,'unrelated report-scope consumers unchanged');
   f.absent(held.finish());
  }
 });
 test(file+' mounted Native area-only tag loss withdraws all typed captions and clocks; old map restoration cannot revive, fresh B valid',()=>{
  const f=fixture(),old=f.panel.ha.areas,a=f.begin(A).finish();f.positive(a);f.replaceAreas({...old,a:{labels:[]}});
  assert.equal(f.panel.ha.entities,f.registry);assert.equal(f.panel.ha.states,f.states);f.retired(a);
  f.replaceAreas(old);f.retired(a);f.replaceAreas({...old,a:{labels:[]}});f.retired(a);
  const b=f.begin(B).finish();assert.equal(f.panel.ha.states,f.states);assert(b.report?.current());assert.equal(b.captions.length,1);assert.equal(b.clocks.length,1);assert.equal(b.captions[0].textContent,'Schutzmeldung beim Abruf: Rauch · Nicht ausgelöst gemeldet');
 });
 test(file+' initially absent/inherited/accessor/array/nonplain area map fails neutral; App ordinary report scope not altered',()=>{
  for(const cfg of [{areas:null},{areas:[]},{areas:Object.create({})},{areaKind:'inherited'},{areaKind:'accessor'}]){const f=fixture(cfg);f.absent(f.begin(A).finish());}
  const exact=fixture({areas:Object.assign(Object.create(null),{a:{labels:['a']},b:{labels:['b']}})});exact.positive(exact.begin(A).finish());
  const app=fixture({app:true,areas:null}),capture=app.begin(A);assert.equal(capture.reportTimesScope,capture.reportScope);assert.equal(capture.reportScope.current(),true);
 });
}
