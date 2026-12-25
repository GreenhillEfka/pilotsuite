'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const files=['custom_components/pilotsuite_single_action/native_brain.js','pilotsuite/pilotsuite/web/app-panel/brain-v7.js'];
const makeHost=()=>{
 const node=tag=>({tag,props:{},children:[],setAttribute(key,value){this.props[key]=String(value);},
  append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;}});
 const host=node('host');host.ownerDocument={createElementNS:(_,tag)=>node(tag),createElement:node};return host;
};
const reading=(lu,s)=>({lu,s:String(s),a:{unit_of_measurement:'°C'}});
for(const file of files){
 const source=fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8'),sandbox={module:{exports:{}}};
 vm.runInNewContext(source.replace(/^import .*\n/,'').replaceAll('export function','function')+'\nmodule.exports={drawNativeSensorHistory};',sandbox);
 const {drawNativeSensorHistory}=sandbox.module.exports;
 test(file+' numeric detail highlights exactly last recorded point over curve, no interpolated gap/endpoint',()=>{
  const host=makeHost();
  drawNativeSensorHistory(host,[reading(25,10.25),reading(40,'unavailable'),reading(55,10.75),reading(80,'unavailable')],
   {unit:'°C',name:'Sensor'},0,100,6);
  const [last,chart,caption]=host.children;
  assert.equal(last.children[1].textContent,'10,75 °C');assert.equal(last.children[3].props.datetime,new Date(55000).toISOString());
  assert.match(caption.textContent,/10,25 °C bis 10,75 °C.*fehlende Werte bleiben offen/);
  const dots=chart.children.filter(item=>item.tag==='circle'),curve=chart.children.find(item=>item.tag==='path');
  assert.equal(dots.length,2);assert.equal((curve.props.d.match(/M/g)||[]).length,2);
  assert.equal(dots[0].props.fill,'currentColor');assert.equal(dots[0].props.r,'2.6');
  const markers=dots.filter(dot=>Object.hasOwn(dot.props,'data-ps-history-end-point'));
  assert.equal(markers.length,1,'exact single latest recorded marker');
  const marker=markers[0];assert.equal(marker,dots.at(-1));assert(chart.children.indexOf(marker)>chart.children.indexOf(curve));
  assert.equal(marker.props['data-time'],'55');assert.equal(marker.props['data-value'],'10.75');
  assert.equal(marker.props.fill,'var(--ps-brand-violet,#6747AE)');assert.equal(marker.props.stroke,'var(--secondary-background-color,var(--ps-soft,#eef4f7))');
  assert.equal(marker.props.r,'3.3');assert.equal(marker.props['stroke-width'],'1.3');
  assert.equal(Number(marker.props.cx),65+(308-65)*.55);
  assert(curve.props.d.endsWith('M'+marker.props.cx+' '+marker.props.cy+' '));
  assert.match(marker.children[0].textContent,/10,75 °C$/);
 });
 test(file+' empty and binary details preserve no numeric endpoint marker',()=>{
  const empty=makeHost();drawNativeSensorHistory(empty,[reading(20,'unavailable')],{unit:'°C',name:'Sensor'},0,100,6);
  assert.equal(empty.children.length,0);assert.match(empty.textContent,/Keine Messwerte/);
  const binary=makeHost();
  drawNativeSensorHistory(binary,[{lu:25,s:'on',a:{device_class:'motion'}},{lu:55,s:'off',a:{device_class:'motion'}}],{binaryClass:'motion',name:'Sensor'},0,100,6);
  const [chart]=binary.children,dots=chart.children.filter(item=>item.tag==='circle');
  assert.equal(dots.length,2);assert.deepEqual(dots.map(dot=>[dot.props['data-time'],dot.props['data-state']]),[['25','on'],['55','off']]);
  assert(dots.every(dot=>!Object.hasOwn(dot.props,'data-ps-history-end-point')));
 });
}
