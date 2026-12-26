'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const files=['../../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/web/app-panel/brain-v7.js'];
class Node {
 constructor(tag,cls='',text=''){Object.assign(this,{tag,cls,textContent:text,children:[],dataset:{},attrs:{},listeners:{},parent:null,open:false,hidden:false,disabled:false});}
 get isConnected(){return this.tag==='host'||!!this.parent?.isConnected;}
 append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
 replaceChildren(...nodes){for(const child of this.children)child.parent=null;this.children=[];this.append(...nodes);}
 addEventListener(name,fn){this.listeners[name]=fn;}
 setAttribute(name,value){this.attrs[name]=value;}
 focus(){this.focused=true;}
}
const all=n=>[n,...n.children.flatMap(all)],groups=n=>all(n).filter(row=>row.dataset.brainTargetZone),btn=(n,name)=>all(n).find(row=>row.tag==='button'&&row.textContent===name);
for(const file of files){
 const src=fs.readFileSync(path.resolve(__dirname,file),'utf8'),start=src.indexOf('    // Only the existing scoped rule→target→zone projection'),end=src.indexOf('    const fullZone=',start);assert(start>0&&end>start);
 const build=(count,selected=true)=>{
  const source={key:'binary_sensor.source',label:'Source'},targets=Array.from({length:count},(_,i)=>({key:'binary_sensor.z'+String(i+1).padStart(2,'0'),label:'Zone '+String(i+1).padStart(2,'0')}));
  const map=new Map(),assets=[];for(const [i,target] of targets.entries())for(let j=0;j<(i===12?18:1);j++){const id='light.z'+String(i+1).padStart(2,'0')+'_'+String(j+1).padStart(2,'0');map.set(id,target);assets.push(id);}
  const rule={entity:'automation.fixture',name:'Fixture',targets:assets},rules=[rule],host=new Node('host'),controls=new Node('div'),view=host,opened=[];host.append(controls);
  const elem=(...args)=>new Node(...args),button=(slot,label,fn)=>{const n=elem('button','',label);slot.append(n);n.onclick=fn;return n;};
  const context={zone:source,selected:selected?rule:null,rules,view,controls,elem,button,memberName:id=>id,destination:(r,e)=>r===rule?map.get(e):null,onDrill:key=>opened.push(key),selectionScopeCurrent:key=>key===source.key};
  vm.runInNewContext(src.slice(start,end),context);
  return {context,controls,targets,opened};
 };
 test(file+' all 25 admitted target zones reachable from one selected rule with bounded pages and stale jump inert',()=>{
  const {context,controls,targets,opened}=build(25),cross=controls.children[0];
  const visible=()=>groups(cross).map(row=>row.dataset.brainTargetZone);
  assert.deepEqual(visible(),targets.slice(0,12).map(row=>row.key));
  const next=btn(cross,'Weitere Zielzonen'),previous=btn(cross,'Vorige Zielzonen');assert(next&&previous,'target-zone group pager missing');
  assert(previous.disabled&&!next.disabled);
  const position=all(cross).find(n=>n.dataset.brainTargetZonePosition!==undefined);assert(position);assert.equal(position.attrs.role,'status');assert.equal(position.textContent,'1–12 von 25 Zielzonen');
  const first=groups(cross)[0];first.open=true;first.listeners.toggle();const oldJump=btn(first,'Zielzone Zone 01 öffnen');assert(oldJump);
  next.onclick();assert.deepEqual(visible(),targets.slice(12,24).map(row=>row.key));assert.equal(position.textContent,'13–24 von 25 Zielzonen');assert(!first.isConnected);oldJump.onclick();assert.deepEqual(opened,[]);
  const thirteenth=groups(cross)[0];thirteenth.open=true;thirteenth.listeners.toggle();assert.equal(all(thirteenth).filter(row=>row.dataset.brainTargetEntity).length,16);
  btn(thirteenth,'Weitere Regelziele').onclick();assert.equal(all(thirteenth).filter(row=>row.dataset.brainTargetEntity).length,2);assert.deepEqual(all(thirteenth).filter(row=>row.dataset.brainTargetEntity).map(row=>[row.dataset.brainTargetRule,row.dataset.brainTargetEntity]),[['automation.fixture','light.z13_17'],['automation.fixture','light.z13_18']]);
  btn(thirteenth,'Zielzone Zone 13 öffnen').onclick();assert.deepEqual(opened,[targets[12].key]);
  next.onclick();assert.deepEqual(visible(),[targets[24].key]);assert.equal(position.textContent,'25–25 von 25 Zielzonen');assert(next.disabled&&!previous.disabled);
  const last=groups(cross)[0];last.open=true;last.listeners.toggle();const stale=btn(last,'Zielzone Zone 25 öffnen');assert.deepEqual(all(last).filter(row=>row.dataset.brainTargetEntity).map(row=>[row.dataset.brainTargetRule,row.dataset.brainTargetEntity]),[['automation.fixture','light.z25_01']]);stale.onclick();assert.deepEqual(opened,[targets[12].key,targets[24].key]);
  previous.onclick();assert.deepEqual(visible(),targets.slice(12,24).map(row=>row.key));stale.onclick();assert.deepEqual(opened,[targets[12].key,targets[24].key]);
  previous.onclick();assert.deepEqual(visible(),targets.slice(0,12).map(row=>row.key));assert(previous.disabled);
  const current=groups(cross)[0];current.open=true;current.listeners.toggle();context.zone={key:'binary_sensor.foreign'};btn(current,'Zielzone Zone 01 öffnen').onclick();next.onclick();assert.deepEqual(opened,[targets[12].key,targets[24].key]);assert.deepEqual(visible(),targets.slice(0,12).map(row=>row.key));
  controls.replaceChildren();next.onclick();assert.deepEqual(visible(),targets.slice(0,12).map(row=>row.key));
 });
 test(file+' selected rule change leaves retained old page and jump inert',()=>{
  const {context,controls,targets,opened}=build(13),cross=controls.children[0],next=btn(cross,'Weitere Zielzonen');
  const first=groups(cross)[0];first.open=true;first.listeners.toggle();const jump=btn(first,'Zielzone Zone 01 öffnen');
  context.selected={entity:'automation.replaced',targets:[]};
  next.onclick();jump.onclick();assert.deepEqual(opened,[]);assert.deepEqual(groups(cross).map(row=>row.dataset.brainTargetZone),targets.slice(0,12).map(row=>row.key));
 });
 test(file+' live target identity change and revoked exact scope cannot reopen old target or page',()=>{
  const {context,controls,targets,opened}=build(13),cross=controls.children[0],next=btn(cross,'Weitere Zielzonen'),first=groups(cross)[0];first.open=true;first.listeners.toggle();const jump=btn(first,'Zielzone Zone 01 öffnen');
  context.destination=()=>({...targets[0]});jump.onclick();assert.deepEqual(opened,[]);
  context.destination=()=>targets[0];context.selectionScopeCurrent=()=>false;jump.onclick();next.onclick();assert.deepEqual(opened,[]);assert.deepEqual(groups(cross).map(row=>row.dataset.brainTargetZone),targets.slice(0,12).map(row=>row.key));
 });
 test(file+' retired/missing selected receipt cannot reopen a retained grouped target',()=>{
  const {context,controls,opened}=build(13),cross=controls.children[0],first=groups(cross)[0];first.open=true;first.listeners.toggle();const jump=btn(first,'Zielzone Zone 01 öffnen');
  context.selectionScopeCurrent=null;jump.onclick();assert.deepEqual(opened,[]);
 });
 test(file+' ordinary zone overview preserves all twelve boundary target groups and hides group pager',()=>{
  const {controls,targets,opened}=build(12,false),cross=controls.children[0];
  assert.deepEqual(groups(cross).map(row=>row.dataset.brainTargetZone),targets.map(row=>row.key));
  const group=groups(cross)[1];group.open=true;group.listeners.toggle();btn(group,'Zielzone Zone 02 öffnen').onclick();assert.deepEqual(opened,[targets[1].key]);
  const nav=all(cross).find(n=>n.attrs['aria-label']==='Zielzonen blättern');assert(!nav||nav.hidden);
 });
}
