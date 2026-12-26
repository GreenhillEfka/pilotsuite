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
}
