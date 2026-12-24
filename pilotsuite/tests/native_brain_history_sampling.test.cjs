const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/native_brain.js'),'utf8');
const sandbox={module:{exports:{}}};
vm.runInNewContext(source.replace(/^import .*\n/,'').replaceAll('export function','function')+
 '\nmodule.exports={summarizeNativeHistory,drawNativeSensorHistory,summarizeNativeBinaryHistory,describeNativeHistory};',sandbox);
const {summarizeNativeHistory,drawNativeSensorHistory,summarizeNativeBinaryHistory,describeNativeHistory}=sandbox.module.exports;
const reading=(lu,s,unit='°C',attrs={})=>({lu,s:String(s),a:{unit_of_measurement:unit,...attrs}});

test('dense Recorder history preserves real extrema and run boundaries within a display budget',()=>{
 const rows=Array.from({length:10000},(_,i)=>reading(i,i===413?-5:i===8621?75:20));
 rows[3000]=reading(3000,'unavailable');
 rows[6000]=reading(6000,30,'°F');
 const history=summarizeNativeHistory(rows.reverse(),'°C',0,10000);
 assert.equal(history.count,9998);assert.ok(history.samples.length<=256);
 assert.deepEqual([history.lo,history.hi],[-5,75]);
 const seen=Array.from(history.samples,({t,value,run})=>[t,value,run]);
 assert.ok(seen.some(row=>row[0]===413&&row[1]===-5));
 assert.ok(seen.some(row=>row[0]===8621&&row[1]===75));
 assert.deepEqual([...new Set(seen.map(row=>row[2]))],[0,1,2]);
 assert.ok(seen.every(([t,,run],i)=>i===0||t>=seen[i-1][0]&&run>=seen[i-1][2]));
});

test('isolated readings stay isolated even when the display is compressed',()=>{
 const rows=Array.from({length:1000},(_,i)=>reading(i,i%2?25:'unavailable'));
 const {samples,count}=summarizeNativeHistory(rows,'°C',0,1000);
 assert.equal(count,500);assert.ok(samples.length<=256);
 assert.equal(new Set(samples.map(sample=>sample.run)).size,samples.length);
});

test('only compatible, confirmed finite values are plotted; sparse windows keep each sample',()=>{
 const rows=[reading(6,22),reading(4,23,'°C',{restored:true}),reading(1,21),reading(2,'  '),reading(3,27,'°C',{assumed_state:true}),reading(7,'bad')];
 const {samples,count}=summarizeNativeHistory(rows,'°C',0,10);
 assert.equal(count,2);assert.deepEqual(Array.from(samples,({t,value,run})=>[t,value,run]),[[1,21,0],[6,22,1]]);
 assert.equal(summarizeNativeHistory(rows,'°C',0,0),null);
 assert.equal(summarizeNativeHistory(Array(10001),'°C',0,10),null);
});

test('the chart reports compression and never draws zero-height NaN geometry at extreme scales',()=>{
 const node=tag=>({tag,props:{},children:[],setAttribute(key,value){this.props[key]=value},
  append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}});
 const host=node('host');host.ownerDocument={createElementNS:(_,tag)=>node(tag),createElement:node};
 const rows=Array.from({length:1000},(_,i)=>reading(i,i===15?-1e308:1e308));
 rows[500]=reading(500,'unknown');
 drawNativeSensorHistory(host,rows,{unit:'°C',name:'Sensor'},0,1000);
 const [last,svg,caption]=host.children;
 assert.equal(last.children[3].props.datetime,new Date(999000).toISOString());
 assert.ok(svg.children.filter(item=>item.tag==='circle').length<=256);
 const d=svg.children.find(item=>item.tag==='path').props.d;
 assert.equal((d.match(/M/g)||[]).length,2);
 assert.doesNotMatch(d,/NaN|Infinity/);
 assert.match(caption.textContent,/Verdichtet: \d+ von 999 Messpunkten angezeigt/);
});

test('readable summary uses the last recorded measurement, not a trailing unavailable event',()=>{
 const node=tag=>({tag,props:{},children:[],setAttribute(key,value){this.props[key]=value},
  append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}});
 const host=node('host');host.ownerDocument={createElementNS:(_,tag)=>node(tag),createElement:node};
 drawNativeSensorHistory(host,[reading(80,'unavailable'),reading(25,10.25),reading(55,10.75)],
  {unit:'°C',name:'Sensor'},0,100,6);
 const [last,svg,caption]=host.children;
 assert.equal(last.children[1].textContent,'10,75 °C');
 assert.equal(last.children[3].props.datetime,new Date(55000).toISOString());
 assert.match(caption.textContent,/10,25 °C bis 10,75 °C/);
 assert.match(svg.children.find(item=>item.tag==='desc').textContent,/2 passende Messwert-Aufzeichnungen.*10,25 °C bis 10,75 °C.*Weitere Aufzeichnungen im Zeitraum wurden nicht als passende Messwerte übernommen/);
 const dots=svg.children.filter(item=>item.tag==='circle');
 assert.match(dots.at(-1).children[0].textContent,/10,75 °C$/);
});

test('generic history descriptor accepts exact measurement units but no binary or malformed source',()=>{
 let Panel;
 const panelSource=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8');
 vm.runInNewContext(panelSource,{HTMLElement:class{},customElements:{get(){},define(_,value){Panel=value;}}});
 const p=Object.create(Panel.prototype);
 for(const unit of ['W','kWh','ppm','µg/m³','m/s','€/kWh','%','°C']){
  const row={entity:'sensor.valid',name:'Fixture',unit};
  assert.equal(p.historySource(row),true);
  assert.equal(p.nativeHistorySensor({...row,room:null}).unit,unit);
  assert.equal(p.historyInScope({history_sources:[row]},row),true);
  assert.equal(p.historyInScope({history_sources:[row,{...row,unit:'other'}]},row),false);
  const series=summarizeNativeHistory([reading(1,0,unit),reading(2,'unknown',unit),reading(3,14,'other'),reading(4,1.5,unit)],unit,0,10);
  assert.deepEqual(Array.from(series.samples,row=>[row.value,row.run]),[[0,0],[1.5,1]]);
 }
 for(const unit of [null,'',' W','W ','<script>','bad\nunit','x'.repeat(17)])assert.equal(p.historySource({entity:'sensor.valid',unit}),false);
 assert.equal(p.historySource({entity:'binary_sensor.valid',unit:'W'}),false);
 assert.equal(p.nativeHistorySensor({entity:'binary_sensor.valid',unit:null}).unit,null);
});

test('binary timeline keeps exact categorical reports, invalid classes and conflicts unknown without inferred intervals',()=>{
 const row=(lu,s,device_class='motion',extra={})=>({lu,s,a:{device_class,...extra}});
 const result=summarizeNativeBinaryHistory([row(10,'on'),row(20,'off'),row(30,'unknown'),row(40,'on','presence'),
  row(50,'on'),row(50,'off'),row(60,'off','motion',{restored:true}),row(70,'on'),
  row(-1,'off'),row(1000,'off')],'motion',0,100);
 assert.deepEqual(Array.from(result,x=>[x.t,x.state]),[[10,'on'],[20,'off'],[30,'unknown'],[40,'unknown'],[50,'unknown'],[60,'unknown'],[70,'on']]);
 assert.equal(summarizeNativeBinaryHistory(Array.from({length:513},(_,i)=>row(i,'on')),'motion',0,1000),null);
 assert.equal(summarizeNativeBinaryHistory([row(10,'on')],'door',0,100),null);
});
test('binary history requires exact current unitless HA class and scope',()=>{
 let Panel;const panelSource=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8');
 vm.runInNewContext(panelSource,{HTMLElement:class{},customElements:{get(){},define(_,value){Panel=value;}}});
 const p=Object.create(Panel.prototype),row={entity:'binary_sensor.valid',name:'Fixture',unit:null};
 const sample={entity_id:row.entity,state:'on',attributes:{device_class:'motion'}};
 p.ha={states:{[row.entity]:sample}};
 const descriptor=p.historyDescriptor(row);assert.equal(descriptor.binaryClass,'motion');
 assert.equal(p.historyInScope({history_sources:[row]},descriptor),true);
 assert.equal(p.historyInScope({history_sources:[row,row]},descriptor),false);
 p.ha.states[row.entity]={...sample,attributes:{device_class:'presence'}};
 assert.equal(p.historyInScope({history_sources:[row]},descriptor),false);
 p.ha.states[row.entity]={...sample,entity_id:'binary_sensor.other'};assert.equal(p.historySource(row),false);
 p.ha.states[row.entity]={...sample,state:'unavailable'};assert.equal(p.historySource(row),false);
 p.ha.states[row.entity]={...sample,attributes:{device_class:'door'}};assert.equal(p.historySource(row),false);
});


test('passive display history accepts shared exact zone source, never falls back from malformed present scope',()=>{
 let Panel;const panelSource=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8');
 vm.runInNewContext(panelSource,{HTMLElement:class{},customElements:{get(){},define(_,value){Panel=value;}}});
 const p=Object.create(Panel.prototype),anchor='binary_sensor.zone',row={entity:'sensor.shared',unit:'°C',name:'Shared'};
 const source={entity:row.entity,unit:row.unit},scope={schema:'pilotsuite/display-history-sources/1',anchor,items:[source]};
 const ok=(data,room=null,a=anchor)=>p.historyInScope(data,row,room,a);
 assert.equal(ok({history_sources:[],display_history_sources:scope}),true);
 assert.equal(ok({history_sources:[row]}),true,'old backend retains exclusive permission');
 assert.equal(ok({history_sources:[]}),false);
 assert.equal(ok(Object.assign(Object.create({display_history_sources:null}),{history_sources:[row]})),false);
 assert.equal(ok(Object.create({history_sources:[row]})),false);
 for(const invalid of [null,[],{...scope,anchor:'binary_sensor.foreign'},{...scope,schema:'other'},{...scope,items:[source,source]},
   {...scope,items:[{...source,unit:'W'}]},{...scope,items:[{entity:'sensor.foreign',unit:'°C'}]},
   {...scope,items:[source,{entity:'sensor.other'}]},{...scope,items:[source,{entity:'light.unassigned',unit:null}]},
   {...scope,items:Array.from({length:513},(_,i)=>({entity:'sensor.s'+i,unit:'°C'}))},Object.create(scope)])
   assert.equal(ok({history_sources:[row],display_history_sources:invalid}),false,'never fallback from explicit malformed/display denial');
 assert.equal(ok({display_history_sources:{...scope,items:[]},history_sources:[row]}),false);
 assert.equal(ok({display_history_sources:scope},null,'binary_sensor.foreign'),false);
 assert.equal(ok({display_history_sources:scope,subrooms:[{path:'room',entities:[row.entity]}]},'room'),true);
 assert.equal(ok({display_history_sources:scope,subrooms:[{path:'room',entities:['sensor.other']}]},'room'),false);
});

 test('summary counts only admitted reports; rejected marker only for finite in-window timestamps',()=>{
  const valid=[reading(1,21),reading(2,23)];
  let history=summarizeNativeHistory([...valid,reading(-1,'bad'),reading(11,'bad'),reading(NaN,'bad'),null], '°C',0,10);
  assert.equal(history.hasRejectedReports,false);
  assert.equal(describeNativeHistory(history,'°C'),'2 passende Messwert-Aufzeichnungen. Aufgezeichnete Spanne: 21 °C bis 23 °C. Durchgängige Abdeckung nicht belegt.');
  for(const row of [reading(5,'unknown'),reading(5,''),reading(5,99,'°F'),reading(5,9,'°C',{restored:true}),reading(5,9,'°C',{assumed_state:true}),reading(5,'1e400')]){
    history=summarizeNativeHistory([...valid,row],'°C',0,10);
    assert.equal(history.hasRejectedReports,true);assert.equal(history.count,2);
    assert.match(describeNativeHistory(history,'°C'),/2 passende Messwert-Aufzeichnungen.*Weitere Aufzeichnungen im Zeitraum wurden nicht als passende Messwerte übernommen/);
  }
  history=summarizeNativeHistory([reading(1,1e-8,'W'),reading(2,1e9,'W')],'W',0,10);
  assert.match(describeNativeHistory(history,'W'),/1e-8 W bis 1e\+9 W/);
  history=summarizeNativeHistory([reading(1,0,'ppm')],'ppm',0,10);
  assert.equal(describeNativeHistory(history,'ppm'),'Eine passende Messwert-Aufzeichnung. Aufgezeichneter Wert: 0 ppm. Durchgängige Abdeckung nicht belegt.');
  assert.equal(describeNativeHistory(summarizeNativeHistory([reading(5,'bad')],'°C',0,10),'°C'),'');
  history=summarizeNativeHistory(Array.from({length:1000},(_,i)=>reading(i,i)), '°C',0,1000);
  assert.equal(history.count,1000);assert(history.samples.length<=256);assert.match(describeNativeHistory(history,'°C'),/^1000 passende/);
 });
