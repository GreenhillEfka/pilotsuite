'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/web/app-panel/zone-v27.js']]){
 const source=fs.readFileSync(path.join(__dirname,file),'utf8'),context={HTMLElement:class{},customElements:{get(){},define(){}}};
 vm.runInNewContext(source+'\nthis.underTest=psZoneSensorReportTimes;this.binaryUnderTest=typeof psBinaryObservationRows==="function"?psBinaryObservationRows:()=>new Map();this.meterCurrent=typeof psWaterObservationCurrent==="function"?psWaterObservationCurrent:()=>false;',context);
 const validate=context.underTest,anchor='binary_sensor.anchor',owner='a'.repeat(32),entity='sensor.temp',id='b'.repeat(32);
 const t=n=>'2026-01-02T03:04:0'+n+'.123456+00:00';
 const row={entity,registry_id:id,state_status:'reported',time_status:'observed',last_changed:t(1),last_updated:t(2),last_reported:t(3)};
 const registry={[anchor]:{entity_id:anchor,id:owner,labels:['habitus_zone','z']},[entity]:{entity_id:entity,id,labels:['z']}};
 const data={visual_id:'registry:'+owner,sensors:{truncated:false,items:[{entity,unit:'°C',state:'21.5'}]},label_membership:{truncated:false,items:[{entity,relation:'assignment',label_ids:['z']}]},
  sensor_report_times:{schema:'pilotsuite/zone-sensor-report-times/1',basis:'ha_state_machine_timestamps_only',anchor,owner_registry_id:owner,evaluated_at:t(4),coverage:'complete_authorized_roster',truncated:false,items:[row]}};
 const value=(r=data.sensor_report_times,registryArg=registry,other={})=>validate({...data,...other,sensor_report_times:r},anchor,registryArg);
 test(surface+' exact closed report schema, owner, roster and current exposed identity',()=>{
  const checked=value();assert.equal(checked.items.get(entity).registry_id,id);assert.equal(checked.evaluated_at,t(4));
  // The actual stock display map may omit registry IDs; server remains sole source.
  assert(value(data.sensor_report_times,{[anchor]:{entity_id:anchor,labels:['habitus_zone','z']},[entity]:{entity_id:entity,labels:['z']}}));
  assert.equal(value(data.sensor_report_times,null),null);assert.equal(value(data.sensor_report_times,{[anchor]:registry[anchor]}),null);
  assert.equal(value(data.sensor_report_times,{...registry,[entity]:{...registry[entity],id:'c'.repeat(32)}}),null);
  assert.equal(value(data.sensor_report_times,{...registry,[entity]:{...registry[entity],labels:[]}}),null);
  assert.equal(value(data.sensor_report_times,registry,{visual_id:'registry:'+'c'.repeat(32)}),null);
  for(const bad of [{...data.sensor_report_times,extra:1},{...data.sensor_report_times,anchor:'binary_sensor.other'},
   {...data.sensor_report_times,owner_registry_id:'c'.repeat(32)},{...data.sensor_report_times,truncated:true},
   {...data.sensor_report_times,coverage:'partial_authorized_roster'},{...data.sensor_report_times,items:[{...row,registry_id:owner}]},
   {...data.sensor_report_times,items:[{...row,entity:'sensor.other'}]}])assert.equal(value(bad),null);
 });
 test(surface+' binary observations use only the exact existing complete report and current registry',()=>{
  const binary='binary_sensor.smoke',rowId='c'.repeat(32),raw={entity:binary,name:'Smoke',state:'on',unit:null,binary_observation:{kind:'smoke',state:'on'}},proof={...row,entity:binary,registry_id:rowId};
  const sourceData={...data,sensors:{truncated:false,items:[raw]},label_membership:{truncated:false,items:[{entity:binary,relation:'assignment',label_ids:['z']}]},sensor_report_times:{...data.sensor_report_times,items:[proof]}};
  const exposed={[anchor]:registry[anchor],[binary]:{entity_id:binary,id:rowId,labels:['z']}};
  const checked=validate(sourceData,anchor,exposed),observe=visible=>context.binaryUnderTest(visible,checked,anchor);assert(checked);
  assert.deepEqual(JSON.parse(JSON.stringify([...observe([raw])])),[[binary,{kind:'smoke',state:'on'}]]);
  assert.equal(observe([{...raw}]).size,0);assert.equal(observe([raw,raw]).size,0);
  raw.binary_observation={kind:'wrong',state:'on'};assert.equal(observe([raw]).size,0);
  raw.binary_observation={kind:'smoke',state:'off'};assert.equal(observe([raw]).size,0);
  raw.binary_observation={kind:'smoke',state:'unknown'};assert.equal(observe([raw]).get(binary).state,'unknown');
  let reads=0;const bad={state:'on'};Object.defineProperty(bad,'kind',{enumerable:true,get(){reads++;return 'smoke';}});raw.binary_observation=bad;assert.equal(observe([raw]).size,0);assert.equal(reads,0);
  raw.binary_observation={kind:'smoke',state:'on'};exposed[binary].labels=[];assert.equal(observe([raw]).size,0);
 });
 test(surface+' water and generic flow reuse exact existing report and own current sensor type',()=>{
  const meter={entity,state:'15.4',unit:'L',water_meter_observation:{kind:'water',unit:'L',state_class:'total_increasing'}};const checked=value(data.sensor_report_times,registry,{sensors:{truncated:false,items:[meter]}});assert(checked);
  const observe=(rows=[meter])=>context.binaryUnderTest(rows,checked,anchor).get(entity);const receipt=meter.water_meter_observation;
  assert.equal(observe()?.kind,'water');assert.equal(observe([{...meter}]),undefined);assert.equal(observe([meter,meter]),undefined);
  for(const bad of [{...receipt,extra:1},{...receipt,kind:'gas'},{...receipt,kind:['water']},{...receipt,unit:'m³'},{...receipt,state_class:'measurement'},Object.create(receipt)]){meter.water_meter_observation=bad;assert.equal(observe(),undefined);}
  let reads=0;Object.defineProperty(meter,'water_meter_observation',{enumerable:true,configurable:true,get(){reads++;return receipt;}});assert.equal(observe(),undefined);assert.equal(reads,0);Object.defineProperty(meter,'water_meter_observation',{enumerable:true,configurable:true,writable:true,value:receipt});
  const sample={entity_id:entity,state:meter.state,attributes:{device_class:'water',unit_of_measurement:'L',state_class:'total_increasing'}};assert(context.meterCurrent(meter,receipt,sample));
  for(const attrs of [{...sample.attributes,device_class:'gas'},{...sample.attributes,state_class:'total'},{...sample.attributes,restored:0},{...sample.attributes,assumed_state:true},Object.create(sample.attributes)])assert(!context.meterCurrent(meter,receipt,{...sample,attributes:attrs}));
  assert(!context.meterCurrent(meter,receipt,{...sample,state:'16'}));assert(!context.meterCurrent(meter,receipt,{...sample,entity_id:'sensor.foreign'}));
  registry[entity].labels=[];try{assert.equal(observe(),undefined);}finally{registry[entity].labels=['z'];}meter.state='-1';assert.equal(observe(),undefined);
  meter.unit='L/min';meter.water_meter_observation={kind:'volume_flow_rate',unit:'L/min',state_class:'measurement'};assert.equal(observe()?.kind,'volume_flow_rate');
 });
 test(surface+' shared observation witness rejects stale mount, retires only changed row and never revives',()=>{
  let Panel;vm.runInNewContext(source,{HTMLElement:class{},customElements:{get(){},define(_,element){Panel=element;}}});
  const anchor='binary_sensor.anchor',one='binary_sensor.one',two='binary_sensor.two',water='sensor.water',owner='1'.repeat(32),ts='2026-12-25T00:00:00.000000+00:00';
  const rows=[one,two].map((entity,i)=>({entity,state:'on',unit:null,binary_observation:{kind:i?'gas':'smoke',state:'on'}}));rows.push({entity:water,state:'15.4',unit:'L',water_meter_observation:{kind:'water',unit:'L',state_class:'total_increasing'}});
  const report=rows.map((r,i)=>({entity:r.entity,registry_id:String(i+2).repeat(32),state_status:'reported',time_status:'unknown',last_changed:null,last_updated:null,last_reported:null}));
  const data={visual_id:'registry:'+owner,sensors:{truncated:false,items:rows},label_membership:{truncated:false,items:rows.map(r=>({entity:r.entity,relation:'assignment',label_ids:['zone']}))},sensor_report_times:{schema:'pilotsuite/zone-sensor-report-times/1',basis:'ha_state_machine_timestamps_only',anchor,owner_registry_id:owner,evaluated_at:ts,coverage:'complete_authorized_roster',truncated:false,items:report}};
  const registry={[anchor]:{entity_id:anchor,id:owner,labels:['habitus_zone','zone']},...Object.fromEntries(report.map(r=>[r.entity,{entity_id:r.entity,id:r.registry_id,labels:['zone']}]))};
  const states=Object.fromEntries(rows.map(r=>[r.entity,{entity_id:r.entity,state:r.state,attributes:r.binary_observation?{device_class:r.binary_observation.kind}:{device_class:'water',unit_of_measurement:'L',state_class:'total_increasing'}}]));const el=()=>({dataset:{},children:[],append(...x){this.children.push(...x)},remove(){this.removed=true;}}),doc={hidden:false,visibilityState:'visible',createElement:el};
  const panel={dataset:{},ownerDocument:doc,anchor,room:null,nativeView:null,ha:{states},workspaceSensorSample(s,id){return s[id]}};
  const open=()=>Panel.prototype.mountWorkspaceReportTimes.call(panel,anchor,data,1,{entities:registry,current:()=>true},()=>{});
  const originalAttributes=states[one].attributes;states[one].attributes='malformed';let scope=open();assert.equal(scope.binaryRows(rows).size,2,'scalar reported attrs withheld without losing sibling');scope.dispose();states[one].attributes=originalAttributes;states[one].attributes.device_class='gas';scope=open();assert.equal(scope.binaryRows(rows).size,2,'mount class mismatch withheld');scope.dispose();states[one].attributes.device_class='smoke';states[one].state='off';scope=open();assert.equal(scope.binaryRows(rows).size,2,'mount state mismatch withheld');scope.dispose();states[one].state='on';scope=open();assert.equal(scope.binaryRows(rows).size,3);
  const events=[];scope.onBinaryWithdraw(id=>events.push(id));const cards=[el(),el(),el()];scope.append(cards[0],rows[0]);scope.append(cards[1],rows[1]);scope.append(cards[2],rows[2]);scope.finish();
  states[water].attributes.state_class='total';panel.syncSensorReportTimes();assert.deepEqual(events,[water]);assert.equal(cards[1].children[0].removed,undefined);
  states[water].attributes.state_class='total_increasing';panel.syncSensorReportTimes();assert.deepEqual(events,[water]);
  states[one].state='off';panel.syncSensorReportTimes();assert.deepEqual(events,[water,one],'one invalid observed row retires despite sibling report');assert.equal(cards[1].children[0].removed,undefined);states[one].state='on';panel.syncSensorReportTimes();assert.deepEqual(events,[water,one],'no resurrection or duplicate callback');assert.equal(scope.binaryRows(rows).size,0,'one-shot');registry[two].labels=[];panel.syncSensorReportTimes();assert.deepEqual(events,[water,one,two,undefined]);
 });
 test(surface+' exact ordered canonical server timestamps; missing remains missing',()=>{
  const partial={...row,time_status:'partial',last_reported:null};assert.equal(value({...data.sensor_report_times,items:[partial]}).items.get(entity).last_reported,null);
  for(const bad of [{...row,last_reported:t(5)},{...row,last_changed:t(3)},{...row,last_updated:'2026-02-31T03:04:02.123456+00:00'},
    {...row,last_changed:'2026-01-02T03:04:01.123Z'},{...row,last_changed:'2026-01-02T04:04:01.123456+01:00'},
    {...row,time_status:'partial'},{...row,state_status:'unknown'},{...row,raw:'unexpected'}])assert.equal(value({...data.sensor_report_times,items:[bad]}),null);
  const unknown={...row,state_status:'unknown',time_status:'unknown',last_changed:null,last_updated:null,last_reported:null};
  assert(value({...data.sensor_report_times,items:[unknown]},registry,{sensors:{...data.sensors,items:[{entity,unit:'°C',state:'unknown'}]}}));
 });
 async function withdrawMetric(change){
  Object.assign(context,{setTimeout,clearTimeout});
  const proto=vm.runInNewContext('PilotSuiteAction.prototype',context),calls=[],actor={id:'actor',is_admin:true};
  const doc={hidden:false,visibilityState:'visible',hasFocus:()=>true,createElement:element,addEventListener(){},removeEventListener(){}};
  function element(localName){return {localName,dataset:{},children:[],isConnected:true,offsetWidth:120,offsetHeight:44,ownerDocument:doc,
   append(...items){this.children=this.children.filter(x=>!items.includes(x));this.children.push(...items);for(const x of items)x.parentElement=this;},
   setAttribute(k,v){this[k]=v;},contains(x){return this.children.includes(x);},
   remove(){this.isConnected=false;if(this.contains(root.activeElement))root.activeElement=null;},
   closest(s){return this.hidden||this.blocked&&s.includes('aria-disabled')?this:null;},matches(){return !!this.disabled;},checkVisibility(){return !this.obscured;},
   getRootNode:()=>root,focus(){calls.push(this);root.activeElement=this;}};}
  const root=element('shadow-root');
  let live=true;const panel={anchor,seq:1,ownerDocument:doc,shadowRoot:root,isConnected:true,closest(){return this.hidden?this:null;},
   dataset:surface==='App'?{pilotAppShell:'true'}:{},workspaceSensorSample:proto.workspaceSensorSample,
   ha:{user:actor,connection:{connected:true},states:{},panelContract:{mode:'native'},
    watchNativeBrainScope:()=>({current:()=>live,ready:true,stop(){}})}};
  context.document=doc;proto.mountWorkspaceLocationNav.call(panel,anchor,data,null);
  const nav=root.children[0],holder=nav.children[0],back=holder.children[0];
  assert.equal(holder.children.length,1);assert.equal(back.textContent,'Alle Zonen');
  const selector='.'+nav.className+' > .'+holder.className+' > '+back.localName+':only-child';
  root.back=back;root.querySelector=s=>s===selector?root.back:s==='dialog[open]'?root.modal:null;
  const readings=[{entity,kind:'temperature',unit:'°C',value:21.5},{entity:'sensor.rh',kind:'humidity',unit:'%',value:48}];
  const input=structuredClone(data),entries=structuredClone(registry),second=readings[1].entity,otherId='c'.repeat(32);
  input.sensors.items.push({entity:second,state:'48',unit:'%'});
  input.label_membership.items.push({...input.label_membership.items[0],entity:second});
  input.sensor_report_times.items.push({...row,entity:second,registry_id:otherId});
  entries[second]={entity_id:second,id:otherId,labels:['z']};
  for(const r of readings)panel.ha.states[r.entity]={...row,entity_id:r.entity,state:String(r.value),attributes:{unit_of_measurement:r.unit}};
  const auth=proto.workspaceHistoryAuthority.call(panel,1),request={current:auth.current,entities:entries};
  if(surface==='App'){
   request.entities=null;request.appReport=proto.captureAppWorkspaceStateScope.call(panel,anchor,1,request,'report');
   assert.equal(await request.appReport.ready,true);
  }
  const scope=proto.mountWorkspaceReportTimes.call(panel,anchor,input,1,request,()=>{});
  const grid=element('dl');grid.before=note=>{grid.note=note;note.nextElementSibling=grid;};
  const cards=readings.map(r=>{
   const c=element('div');c.dataset.psMetricKind=r.kind;scope.append(c,r,{reference:true});
   const report=c.children[0];assert(report);c.querySelectorAll=s=>s==='*'?c.children:report.isConnected?[report]:[];
   c.querySelector=s=>s==='[data-ps-sensor-reading]'?{dataset:{psSensorReading:r.entity}}:s==='dt'?null:c.querySelectorAll(s)[0];return c;
  });
  grid.append(...cards);proto.mountWorkspaceMetricOrder.call(panel,grid,readings,scope);
  const pin=cards[1].children[1].children[0],reset=grid.note.children[0];pin.onclick();assert.equal(grid.children[0],cards[1]);
  root.activeElement=reset;change?.({panel,doc,root,back,grid,actor,reset,loseZone(){live=false;entries[anchor].labels=[];}});
  const sample=panel.ha.states[second];sample.state='unknown';panel.syncSensorReportTimes();
  assert.equal(grid.note.isConnected,false);const expected=grid.isConnected?cards:[cards[1],cards[0]];
  assert.deepEqual(grid.children,expected);
  sample.state='48';panel.syncSensorReportTimes?.();pin.onclick();assert.deepEqual(grid.children,expected);
  return {calls,back,root};
 }
 test(surface+' metric reset hands focus to the current zone return control on passive withdrawal once',async()=>{
  const {calls,back,root}=await withdrawMetric();assert.equal(calls.length,1);assert.equal(calls[0],back);assert.equal(root.activeElement,back);
 });
 test(surface+' metric withdrawal never borrows another focus, scope or unavailable return control',async()=>{
  for(const change of [f=>f.root.activeElement={},f=>f.panel.anchor='binary_sensor.other',f=>f.actor.id='other',
   f=>f.actor.is_admin=false,f=>f.panel.ha.connection.connected=false,f=>f.panel.seq++,f=>f.panel.room='part',
   f=>f.doc.hidden=true,f=>f.doc.hasFocus=()=>false,f=>f.panel.ownerDocument={},f=>f.loseZone(),
   f=>f.doc.visibilityState='hidden',f=>f.panel.nativeView='brain',f=>f.panel.offline=true,
   f=>f.panel.ha.connection={connected:true},f=>f.panel.historyScopeGeneration=1,f=>f.reset.isConnected=false,
   f=>f.panel.hidden=true,f=>f.reset.parentElement={},f=>f.back.blocked=true,f=>f.root.modal={},f=>f.grid.isConnected=false,
   f=>f.back.isConnected=false,f=>f.back.disabled=true,f=>f.back.hidden=true,f=>f.reset.obscured=true,f=>f.back.offsetWidth=0,
   f=>f.panel.nativeWorkspaceRetired=true,f=>f.panel.ha.panelContract.legacy=true,f=>f.panel.ha.panelContract.borrowedOriginalOnly=true,
   f=>f.grid.note.nextElementSibling=null,f=>f.back.checkVisibility=undefined,
   f=>f.back.obscured=true,f=>f.root.back={...f.back},f=>f.root.back=null]){
   assert.equal((await withdrawMetric(change)).calls.length,0,String(change));
  }
 });
}
