'use strict';
// Newly reconstructed actual shared compact renderer: no Core/browser/query.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const repo=path.resolve(__dirname,'../..');
function fakeDocument(){
 const node=tag=>({tag,props:{},children:[],textContent:'',parent:null,setAttribute(k,v){this.props[k]=String(v)},getAttribute(k){return this.props[k]??null},append(...nodes){for(const x of nodes){x.remove();x.parent=this;this.children.push(x)}},remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;}},replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes)},closest(){return null}});
 const doc={createElement:node,createElementNS:(_,tag)=>node(tag)};return {doc,node};
}
function load(file){
 const s=fs.readFileSync(path.join(repo,file),'utf8'),sandbox={module:{exports:{}}};
 vm.runInNewContext(s.replace(/^import .*\n/,'').replaceAll('export function','function')+'\nmodule.exports={drawCompactSensorHistory};',sandbox);
 return sandbox.module.exports.drawCompactSensorHistory;
}
const row=(s,lu,u='W')=>({s:String(s),lu,a:{unit_of_measurement:u}});
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/native_brain.js'],['App mirror','pilotsuite/pilotsuite/web/app-panel/brain-v7.js']]){
 const draw=load(file);
 for(const [sample,expected] of [['12.3456789012345','12,3456789012345 W'],['0.0000000123456789012345','1,23456789012345e-8 W']])
 test(surface+' visible exact recorded stamp '+sample+' retains existing violet endpoint and trailing gap',()=>{
  const {doc,node}=fakeDocument(),host=Object.assign(node('div'),{ownerDocument:doc}),last=1500;
  const receipt=draw(host,[row('10',1001),row('unknown',1200),row(sample,last),row('unavailable',1900)],{unit:'W',name:'Fixture'},1000,2000);
  assert.equal(receipt,null,'trailing invalid never deduplicates current sample');const [chart,stamp]=host.children;
  assert.equal(stamp.className,'ps-inline-history-stamp');
  const label=chart.children.find(x=>Object.hasOwn(x.props,'data-ps-history-end-label')),dot=chart.children.find(x=>Object.hasOwn(x.props,'data-ps-history-end-point')),balloon=chart.children.find(x=>Object.hasOwn(x.props,'data-ps-history-end-balloon')),curve=chart.children.find(x=>x.tag==='path');
  assert.equal(dot.props['data-time'],String(last));assert.equal(dot.props['data-value'],String(Number(sample)));
  assert.equal(dot.props.fill,'var(--ps-brand-violet,#6747AE)');assert.equal(balloon.props.fill,dot.props.fill);assert.equal(label.props.fill,'var(--ps-accent-ink,#fff)');assert.equal(curve.props.stroke,'currentColor');assert.equal((curve.props.d.match(/M/g)||[]).length,2);
  assert(Number(balloon.props.x)+Number(balloon.props.width)<=240);assert.equal(chart.props.viewBox,'0 0 240 86');
  assert.equal(label.children.length?label.children.map(part=>part.textContent).join(' '):label.textContent,Math.abs(Number(sample))<.001?expected:new Intl.NumberFormat('de-DE',{maximumSignificantDigits:10}).format(Number(sample))+' W');
  assert(chart.props['aria-label'].includes(expected),'accessible exact measurement notation already retained');
  const stampTime=new Date(last*1000).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  assert.equal(stamp.textContent,'Letzte Aufzeichnung: '+expected+' · '+stampTime);
 });

 test(surface+' compact history separates the unchanged renderer limit from genuinely empty or rejected samples',()=>{
  const {doc,node}=fakeDocument(),host=Object.assign(node('div'),{ownerDocument:doc});
  const start=1000,end=start+21600,entry={unit:'W',name:'Fixture'};
  const rows=Array.from({length:10001},(_,i)=>row(String(i%100),start+1+i*2));
  assert(rows.at(-1).lu<end,'six-hour exact selected unit fits existing request size');
  const bounded=draw(host,rows.slice(0,10000),entry,start,end);
  assert.equal(bounded.t,rows[9999].lu);assert(host.children.some(n=>n.tag==='svg'));
  assert.equal(draw(host,rows,entry,start,end),undefined);
  assert.equal(host.textContent,'Verlauf nicht verfügbar oder zu viele Werte für diese Ansicht.');
  assert.equal(host.children.length,0,'no stale endpoint or historical paint');
  assert.equal(draw(host,[row('10',1100)],entry,start,start),undefined);
  assert.equal(host.textContent,'Verlauf nicht verfügbar oder zu viele Werte für diese Ansicht.');
  for(const sample of [[],[row('unavailable',1100)],[row('10',1100,'kW')]]){
   assert.equal(draw(host,sample,entry,start,end),undefined);
   assert.equal(host.textContent,'Keine passenden Messwerte');
   assert.equal(host.children.length,0);
  }
  const fresh=draw(host,[row('12',1200)],entry,start,end);
  assert.equal(fresh.t,1200);assert.equal(fresh.value,12);assert(host.children.some(n=>n.tag==='svg'));
 });
}

const selectedDraw=load('pilotsuite/pilotsuite/web/app-panel/brain-v7.js');
const selectedProjection=async(values,unit='°C',deviceClass='temperature')=>{
 const file='pilotsuite/pilotsuite/web/legacy-zone-history.js',entity='sensor.fixture_temperature';
 const {projectSelectedStockSensorHistory:project}=await import('data:text/javascript;base64,'+fs.readFileSync(path.join(repo,file)).toString('base64'));
 return project({[entity]:values.map(([s,lu])=>({s:String(s),lu,a:{unit_of_measurement:unit,device_class:deviceClass}}))},
  Object.freeze({entity,unit,deviceClass}),1000000,8200000);
};
test('direct selected shared chart plots only actual points; current number and trailing gap are not a Recorder endpoint',async()=>{
 const {doc,node}=fakeDocument(),host=Object.assign(node('div'),{ownerDocument:doc});
 const create=doc.createElement;doc.createElement=tag=>Object.assign(create(tag),{dataset:{}});
 const projection=await selectedProjection([[0,1001],[12.5,1200],['unknown',1400],[14.25,1500.000001],['unknown',1900]]);
 assert.equal(projection.lastRecorded.at_us,1500000001);assert.equal(projection.latestReported.status,'gap');
 let cursor=0;
 const receipt=selectedDraw(host,projection.rows,{unit:projection.unit,name:'Fixture',currentValue:18.75},1000,8200,()=>cursor++,true);
 assert.equal(receipt,null);assert.equal(cursor,0,'no cursor or live dedup path in direct mode');
 const [chart,stamp]=host.children;
 assert.equal(chart.children.filter(x=>x.tag==='path').length,0,'no interpolated connecting curve');
 const dots=chart.children.filter(x=>x.tag==='circle');
 assert.deepEqual(dots.map(x=>[x.props['data-time'],x.props['data-value']]),[['1001','0'],['1200','12.5'],['1500.000001','14.25']]);
 assert.equal(dots.at(-1).props.fill,'var(--ps-brand-violet,#6747AE)');
 assert.equal(stamp.props['data-time'],'1500.000001');
 assert.match(stamp.textContent,/Letzter gültiger Messwert: 14,25 °C/);
 assert.match(stamp.textContent,/Spätere Aufzeichnung nicht auswertbar/);
 assert.match(chart.props['aria-label'],/Nur aufgezeichnete Messpunkte/);
 assert(!JSON.stringify(chart.children.map(x=>x.props)).includes('18.75'));
});
test('direct selected no trailing gap still never returns a live-dedup receipt or invented endpoint',async()=>{
 const {doc,node}=fakeDocument(),host=Object.assign(node('div'),{ownerDocument:doc});
 const p=await selectedProjection([[0,1001],[-5,2000]]);
 assert.equal(selectedDraw(host,p.rows,{unit:p.unit},1000,8200,null,true),null);
 const [chart,stamp]=host.children;
 const dot=chart.children.find(x=>Object.hasOwn(x.props,'data-ps-history-end-point'));
 assert.equal(dot.props['data-time'],'2000');assert.equal(dot.props['data-value'],'-5');
 assert.equal(chart.children.filter(x=>x.tag==='path').length,0);
 assert.match(stamp.textContent,/Letzter gültiger Messwert: -5 °C/);
 assert.doesNotMatch(stamp.textContent,/Spätere Aufzeichnung nicht auswertbar/);
});
test('direct selected dense points label compression and preserve true extrema/last; empty or all unknown clears stale chart',async()=>{
 const {doc,node}=fakeDocument(),host=Object.assign(node('div'),{ownerDocument:doc});
 const p=await selectedProjection(Array.from({length:1000},(_,i)=>[i===413?-5:i===862?75:20,1001+i*3]));
 selectedDraw(host,p.rows,{unit:p.unit},1000,8200,null,true);
 const [chart,stamp]=host.children,dots=chart.children.filter(x=>x.tag==='circle');
 assert(dots.length<=256);assert(dots.some(x=>x.props['data-value']==='-5'));assert(dots.some(x=>x.props['data-value']==='75'));
 assert.equal(dots.at(-1).props['data-time'],'3998');assert.equal(chart.children.filter(x=>x.tag==='path').length,0);
 assert.match(stamp.textContent,/Ausgewählte Messpunkte: \d+ von 1000/);
 for(const values of [[],[['unknown',2000]]]){
  const empty=await selectedProjection(values);assert.equal(selectedDraw(host,empty.rows,{unit:empty.unit},1000,8200,null,true),undefined);
  assert.equal(host.textContent,'Keine passenden Messwerte');assert.equal(host.children.length,0);
 }
});
