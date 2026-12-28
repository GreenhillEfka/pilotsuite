'use strict';
// Exact current numeric renderers + existing live dedup callback; no HA/browser/query.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const files=[
 ['custom_components/pilotsuite_single_action/native_brain.js','custom_components/pilotsuite_single_action/zone.js'],
 ['pilotsuite/pilotsuite/web/app-panel/brain-v7.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']
];
const ambiguous='Letzter Messzeitpunkt nicht eindeutig',unit='W',entity='sensor.fixture_power';
const entry={entity,unit,name:'Fixture'};
const row=(lu,s,u=unit)=>({lu,s:String(s),a:{unit_of_measurement:u}});
const start=1000,end=2000,t=1800;
const point='data-ps-history-end-point';
function fixture(inButton=false){
 const doc={getElementById:()=>null};
 const node=tag=>({tag,props:{},children:[],textContent:'',dataset:{},parent:null,isConnected:true,
  setAttribute(k,v){this.props[k]=String(v)},getAttribute(k){return this.props[k]??null},removeAttribute(k){delete this.props[k]},
  append(...items){for(const x of items){if(typeof x==='object'){assert(x);x.remove();x.parent=this;}this.children.push(x)}},
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;}},
  replaceChildren(...items){for(const x of this.children)if(typeof x==='object')x.parent=null;this.children=[];this.append(...items)},
  querySelector(selector){const key=selector.slice(1,-1);return flatten(this).find(n=>Object.hasOwn(n.props,key))??null;},
  insertBefore(child,before){child.remove();child.parent=this;const i=before===null?this.children.length:this.children.indexOf(before);assert(i>=0);this.children.splice(i,0,child)},
  getRootNode(){return doc;},closest(selector){for(let n=this;n;n=n.parent)if(n.tag===selector)return n;return null;},
  get parentElement(){return this.parent;},ownerDocument:doc});
 doc.createElement=node;doc.createElementNS=(_,tag)=>node(tag);
 const host=node('div'),button=inButton?node('button'):null;
 if(button)button.append(host);
 return {host,button};
}
const flatten=n=>[n,...n.children.filter(x=>typeof x==='object').flatMap(flatten)];
const text=n=>[n.textContent,...n.children.map(x=>typeof x==='object'?text(x):x)].join('');
const chart=h=>h.children.find(n=>n.tag==='svg');
const markers=h=>flatten(h).filter(n=>Object.hasOwn(n.props,point));
const dots=h=>chart(h).children.filter(n=>n.tag==='circle');
function load(file,zone){
 const source=fs.readFileSync(path.join(root,file),'utf8'),sandbox={module:{exports:{}}};
 const start=source.indexOf('function nativeNumericHistoryValue(');assert(start>=0);
 vm.runInNewContext(source.slice(start).replaceAll('export function','function')+'\nmodule.exports={summarizeNativeHistory,describeNativeHistory,drawCompactSensorHistory,drawNativeSensorHistory};',sandbox);
 const z=fs.readFileSync(path.join(root,zone),'utf8'),a=z.indexOf('    const updateCurrent=(item,states)=>{'),b=z.indexOf('    const message=(item,text)=>',a);assert(a>=0&&b>a);
 const live=z.slice(a,b);
 const current=new Function('item','states',live+'\nupdateCurrent(item,states);');
 const real=new Function('states','entity',z.slice(z.indexOf('  workspaceSensorSample(states,entity){'),z.indexOf('  mountWorkspaceReading(',z.indexOf('  workspaceSensorSample(states,entity){'))).replace(/^  workspaceSensorSample\(states,entity\)\{/,'').replace(/\}\s*$/,''));
 const begin=z.indexOf('  workspaceSensorSample(states,entity){'),finish=z.indexOf('  workspaceSearchKey(',begin);assert(begin>=0&&finish>begin);
 const ReadingHost=Function('return class {\n'+z.slice(begin,finish)+'\n}')();
 return {...sandbox.module.exports,showCurrent(item,states){current.call({workspaceSensorSample:real},item,states);},
  mountReading(node,row,stampNode,states){const host=new ReadingHost();host.ha={states};host.mountWorkspaceReading(node,row,{metric:true,stampNode});}};
}
for(const [file,zone] of files){
 const ui=load(file,zone);
 test(file+' conflicting latest numeric records: either order neutral, actual points and description preserved',()=>{
  for(const latest of [[row(t,20),row(t,30)],[row(t,30),row(t,20)]]){
   const rows=[row(1100,10),...latest],{host:compact,button}=fixture(true),{host:full}=fixture();
   let cursor=null;const receipt=ui.drawCompactSensorHistory(compact,rows,entry,start,end,x=>{cursor=x;});
   ui.drawNativeSensorHistory(full,rows,entry,start,end,6);
   const report=ui.summarizeNativeHistory(rows,unit,start,end);
   assert.equal(report.count,3);assert.equal(report.lo,10);assert.equal(report.hi,30);
   assert.equal(report.samples.length,3);assert.deepEqual(Array.from(report.samples,q=>[q.t,q.value]),rows.map(r=>[r.lu,Number(r.s)]));
   assert.equal(receipt,null);assert.equal(markers(compact).length,0);assert.equal(markers(full).length,0);assert.equal(report.ambiguousEndpoint,true);
   assert(dots(compact).every(n=>n.props.fill==='currentColor'));assert(dots(full).every(n=>n.props.fill==='currentColor'));
   assert.equal(dots(compact).length,3);assert.equal(dots(full).length,3);
   assert(!flatten(compact).some(n=>Object.hasOwn(n.props,'data-ps-history-end-balloon')||Object.hasOwn(n.props,'data-ps-history-end-label')));
   assert.match(compact.children[1].textContent,new RegExp('^'+ambiguous));assert.match(text(full.children[0]),new RegExp('^'+ambiguous));
   assert.doesNotMatch(text(full.children[0]),/20 W|30 W|Zuletzt aufgezeichnet/);
   assert.match(ui.describeNativeHistory(report,unit),/3 passende Messwert-Aufzeichnungen.*10 W bis 30 W.*Letzter Messzeitpunkt nicht eindeutig/);
   const summary=button.children.find(n=>Object.hasOwn(n.dataset,'psHistorySummaryNote'));assert(summary?.hidden);assert.match(summary.textContent,new RegExp(ambiguous));assert(button.getAttribute('aria-describedby').split(' ').includes(summary.id));
   assert.match(chart(full).children.find(n=>n.tag==='desc').textContent,new RegExp(ambiguous));
   assert.deepEqual(Array.from(cursor.times),[1100]);cursor.setNoteId('cursor');cursor.paint(t);
   assert.equal(compact.querySelector('[data-ps-history-cursor-point]'),null);
   assert(compact.querySelector('[data-ps-history-cursor-line]'));assert.match(flatten(compact).find(n=>Object.hasOwn(n.dataset,'psHistoryCursorNote')).textContent,/Kein eindeutiger Messwert/);
   const reading={hidden:true,dataset:{psHistoryDistinct:''}},item={reading,row:entry,chart:compact,endpoint:receipt};
   for(const value of [20,30]){
    ui.showCurrent(item,{[entity]:{entity_id:entity,state:String(value),last_updated:new Date(t*1000).toISOString(),attributes:{unit_of_measurement:unit}}});
    assert.equal(reading.hidden,false,'independent live HA value remains visible');
   }
  }
 });
 test(file+' identical duplicate, earlier conflict, single and trailing nonnumeric reports keep existing historical-last behavior',()=>{
  for(const {rows,value,receiptExpected} of [
   {rows:[row(1100,10),row(t,20),row(t,'20.0')],value:20,receiptExpected:true},
   {rows:[row(1100,10),row(1100,30),row(t,20)],value:20,receiptExpected:true},
   {rows:[row(t,20)],value:20,receiptExpected:true},
   {rows:[row(1100,10),row(t,20),row(1900,'unknown')],value:20,receiptExpected:false},
   {rows:[row(1100,10),row(t,20),row(t,99,'kW')],value:20,receiptExpected:false}
  ]){
   const {host:compact}=fixture(),{host:full}=fixture(),receipt=ui.drawCompactSensorHistory(compact,rows,entry,start,end);
   ui.drawNativeSensorHistory(full,rows,entry,start,end,6);
   const report=ui.summarizeNativeHistory(rows,unit,start,end);assert.notEqual(report.ambiguousEndpoint,true);assert.doesNotMatch(ui.describeNativeHistory(report,unit),new RegExp(ambiguous));
   assert.equal(markers(compact).length,1);assert.equal(markers(full).length,1);
   for(const m of [...markers(compact),...markers(full)]){assert.equal(m.props['data-time'],String(t));assert.equal(m.props['data-value'],String(value));assert.equal(m.props.fill,'var(--ps-brand-violet,#6747AE)');}
   assert.match(compact.children[1].textContent,/^Letzte Aufzeichnung: 20 W/);assert.match(text(full.children[0]),/^Zuletzt aufgezeichnet: 20 W/);
   assert.equal(!!receipt,receiptExpected);
   const reading={hidden:false,dataset:{}};
   ui.showCurrent({reading,row:entry,chart:compact,endpoint:receipt},{[entity]:{entity_id:entity,state:'20',last_updated:new Date(t*1000).toISOString(),attributes:{unit_of_measurement:unit}}});
   assert.equal(reading.hidden,receiptExpected);
  }
 });
 test(file+' final conflict stays neutral after downsampling and through a later invalid report',()=>{
  for(const reverse of [false,true]){
   const equalTime=[row(t,20),row(t,30)];if(reverse)equalTime.reverse();
   const rows=[...Array.from({length:300},(_,i)=>row(1001+i,5)),...equalTime,row(1900,'unavailable')];
   const report=ui.summarizeNativeHistory(rows,unit,start,end);assert.equal(report.count,302);assert.equal(report.lo,5);assert.equal(report.hi,30);assert.equal(report.hasRejectedReports,true);assert(report.samples.length<=256);
   const {host:compact}=fixture(),{host:full}=fixture();assert.equal(ui.drawCompactSensorHistory(compact,rows,entry,start,end),null);ui.drawNativeSensorHistory(full,rows,entry,start,end,6);
   assert.equal(markers(compact).length,0);assert.equal(markers(full).length,0);assert.equal(report.ambiguousEndpoint,true);
   assert.equal(dots(compact).length,report.samples.length);assert.equal(dots(full).length,report.samples.length);
   assert.match(compact.children[1].textContent,new RegExp(ambiguous));assert.match(text(full.children[0]),new RegExp(ambiguous));
   assert.match(ui.describeNativeHistory(report,unit),/302 passende Messwert-Aufzeichnungen.*Weitere Aufzeichnungen.*Letzter Messzeitpunkt nicht eindeutig/);
  }
 });
 test(file+' thinned historical temperature endpoint stays separate from live value and attribute-only update',()=>{
  const temperature={entity:'sensor.fixture_temperature',unit:'°C',kind:'temperature',name:'Fixture temperature'};
  const since=Date.parse('2026-12-24T10:00:00.000Z')/1000,last=since+3000,until=since+3600;
  const rows=[...Array.from({length:600},(_,i)=>row(since+i*5,18+i%6,temperature.unit)),row(last,21.5,temperature.unit)];
  const report=ui.summarizeNativeHistory(rows,temperature.unit,since,until);
  assert.equal(report.count,601);assert(report.samples.length<report.count&&report.samples.length<=256);
  assert.equal(report.ambiguousEndpoint,false);assert.equal(report.hasRejectedReports,false);
  assert.deepEqual({...report.samples.at(-1)},{t:last,value:21.5,run:0});
  const {host:compact}=fixture(),{host:full}=fixture();
  const receipt=ui.drawCompactSensorHistory(compact,rows,temperature,since,until);
  ui.drawNativeSensorHistory(full,rows,temperature,since,until,6);
  assert.deepEqual({...receipt},{t:last,value:21.5,unit:temperature.unit});
  const historical=[compact,full].map(host=>{
   const [marker]=markers(host),curve=chart(host).children.find(n=>n.tag==='path'&&n.props.class==='brain-native-history-curve');
   assert.equal(markers(host).length,1);assert.equal(marker.props['data-time'],String(last));assert.equal(marker.props['data-value'],'21.5');
   assert(curve.props.d.trim().endsWith(marker.props.cx+' '+marker.props.cy));
   return {host,marker,curve,svg:chart(host),snapshot:flatten(host).map(n=>[n.tag,{...n.props},n.textContent])};
  });
  assert.match(compact.children[1].textContent,/^Letzte Aufzeichnung: 21,5 °C/);
  assert.equal(compact.querySelector('[data-ps-history-end-label]').textContent,'21,5 °C');
  assert.match(text(full.children[0]),/^Zuletzt aufgezeichnet: 21,5 °C/);
  assert.equal(full.children[0].children.find(n=>n.tag==='time').props.datetime,new Date(last*1000).toISOString());
  const reading={hidden:true,dataset:{},textContent:''},stamp={hidden:true,textContent:'',dateTime:'',removeAttribute(k){assert.equal(k,'datetime');this.dateTime='';}};
  const currentAt=new Date((last+120)*1000).toISOString(),attributeAt=new Date((last+240)*1000).toISOString();
  const sample={entity_id:temperature.entity,state:'22',last_changed:currentAt,last_updated:currentAt,last_reported:currentAt,attributes:{device_class:'temperature',unit_of_measurement:'°C',friendly_name:'Fixture A'}};
  const states=value=>({[temperature.entity]:value});
  ui.mountReading(reading,temperature,stamp,states(sample));
  const item={reading,row:temperature,chart:compact,endpoint:receipt};
  const verifyCurrent=(updated,label,value='22 °C')=>{
   ui.showCurrent(item,updated);assert.equal(reading.hidden,false);assert(Object.hasOwn(reading.dataset,'psHistoryDistinct'));
   assert.equal(reading.textContent,value);assert.equal(stamp.hidden,false);assert.equal(stamp.dateTime,label);
   assert.match(stamp.textContent,/· Letzte Datenaktualisierung: /);
   assert.strictEqual(item.endpoint,receipt);assert.deepEqual({...receipt},{t:last,value:21.5,unit:temperature.unit});
   for(const {host,marker,curve,svg,snapshot} of historical){
    assert.strictEqual(chart(host),svg);assert.strictEqual(markers(host)[0],marker);assert.strictEqual(chart(host).children.find(n=>n.tag==='path'&&n.props.class==='brain-native-history-curve'),curve);
    assert.deepEqual(flatten(host).map(n=>[n.tag,{...n.props},n.textContent]),snapshot);
   }
  };
  verifyCurrent(states(sample),currentAt);
  const initialStamp=stamp.textContent;
  // Same HA state and last_changed, new attribute payload and last_updated.
  const attributeOnly={...sample,last_updated:attributeAt,last_reported:attributeAt,attributes:{...sample.attributes,friendly_name:'Fixture B'}};
  const refreshed=states(attributeOnly);reading.syncReading(refreshed);
  assert.equal(attributeOnly.state,sample.state);assert.equal(attributeOnly.last_changed,sample.last_changed);assert.notEqual(attributeOnly.attributes.friendly_name,sample.attributes.friendly_name);
  verifyCurrent(refreshed,attributeAt);assert.notEqual(stamp.textContent,initialStamp);
  // A later current sample equal in value to the historical point is not the same report.
  const later=states({...attributeOnly,state:'21.5',last_changed:attributeAt});reading.syncReading(later);
  verifyCurrent(later,attributeAt,'21,5 °C');
 });
}
